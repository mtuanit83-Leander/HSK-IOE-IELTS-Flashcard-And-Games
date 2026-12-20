// ============================================================================
// FILE: src/features/games/quiz/quizQuestionFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz) — Nhà máy sinh & tự phục hồi câu hỏi Quiz
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 11:37 (GMT+7)
// NHIỆM VỤ: Nhà máy sinh, chuẩn hóa & tự phục hồi câu hỏi Trắc Nghiệm thuần
//           Async/Pure (0 React Hook, 0 DOM, 0 vòng lặp DAG):
//           Nâng cấp Ver 1.2 (Đồng bộ Trắc Nghiệm AI Kết hợp & AI Thuần):
//           1. Truyền trọn vẹn `Boolean(cfg.hardMode)` xuống `ai_generateOptions`
//              ở chế độ Kết hợp AI (khớp 1:1 `src/engines/ai/aiQuizOptionsEngine.js`).
//           2. Mở rộng Trạm gác Độc bản 3 lớp sang `Meaning-Atom` 2 chiều
//              (`createDistractorGuard`): chặn trùng chuỗi hiển thị 2 nghĩa,
//              chặn giao nghĩa đơn với đáp án đúng ở CẢ chiều xuôi (Normal)
//              lẫn chiều đảo ngược (Reverse — diệt bẫy "2 đáp án đều đúng").
//           3. Bổ sung chiến lược Phẫu thuật Thay thế Tại chỗ
//              (`repairDistractorsInPlace`) trong `repairAndNormalizeExamQuizPayload`:
//              giữ nguyên các đáp án nhiễu AI tốt, chỉ cắt bỏ & bù tại chỗ từng
//              nhiễu vi phạm ngôn ngữ/trùng lặp/Meaning-Atom trên nhánh `ai_pure`
//              và `RetryBag` mà không bao giờ làm sập đề `< 4` đáp án.
//           4. Bảo toàn 100% hợp đồng xuất duy nhất `fetchNextQuizQuestionTask`
//              (0 Knip, 0 `tsc`, 0 `applyAntiStreak` ở tầng Producer).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  pushTermToAiMemory,
  runWithTimeout,
  sanitizeCardDeck
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { fillCardWithAi } from '../../../services/geminiApi.js';
import { GameAlgoEngine, splitVocabMeanings } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  normalizeGameTermKey,
  normalizeLevelAndTopic,
  avoidImmediateTermInDeck,
  resolveActiveApiKey
} from '../common/gameHelpers.js';
import {
  VIETNAMESE_DIACRITIC_REGEX,
  HANZI_REGEX,
  HARD_FALLBACK_CARDS,
  isSentenceText,
  hasEnglishMorphology,
  isNormalModeWrongLanguage,
  looksLikeForeignOption,
  getQuestionForeignSpeechText,
  matchesSkippedTerm,
  normalizeExamQuizPayload
} from './quizPayloadNormalizer.js';

/** @type {any} */
const SafeAlgoEngine = GameAlgoEngine;

/**
 * @typedef {Object} QuizFactoryContext
 * @property {{ current: Record<string, any> }} configRef
 * @property {{ current: any[] }} cardsRef
 * @property {{ current: any[] }} deckRef
 * @property {{ current: Record<string, any> }} globalRetryBagRef
 * @property {{ current: string[] }} historyQueueRef
 * @property {{ current: string }} skipTermOnceRef
 * @property {{ current: number }} fallbackIndexRef
 * @property {'en' | 'zh'} safeLang
 * @property {string} [apiKey]
 * @property {((nextCards: any[]) => void) | undefined} [onUpdateCards]
 * @property {((params: {
 *   rawLevel: any,
 *   safeLang: 'en' | 'zh',
 *   data: Record<string, any>,
 *   isRescued?: boolean,
 *   isAiGenerated?: boolean
 * }) => boolean) | undefined} [harvestSafe]
 */

/**
 * Chuẩn hóa khóa so khớp Unicode NFC nội bộ.
 * @param {any} val
 * @returns {string}
 */
const normalizeKey = (val) => normalizeGameTermKey(val);

/**
 * Kiểm tra danh sách nghĩa đơn có giao nhau với tập nghĩa cần chặn hay không.
 * @param {string[]} atoms
 * @param {Set<string>} blockedSet
 * @returns {boolean}
 */
const hasAnyAtomCollision = (atoms, blockedSet) => {
  if (!Array.isArray(atoms) || atoms.length === 0 || !blockedSet || blockedSet.size === 0) {
    return false;
  }
  for (const atom of atoms) {
    if (atom && blockedSet.has(atom)) return true;
  }
  return false;
};

/**
 * Trích xuất chuỗi thông điệp lỗi an toàn cho log cảnh báo.
 * @param {any} err
 * @returns {string}
 */
const getErrorText = (err) => {
  if (!err) return 'Unknown error';
  if (err instanceof Error) return err.message || String(err);
  if (typeof err === 'object' && typeof err.message === 'string') return err.message;
  return String(err);
};

// ============================================================================
// 1. TRA CỨU METADATA ĐA NGUỒN, TRẠM GÁC 2 CHIỀU & BỘ BÙ NHIỄU 3 TẦNG
// ============================================================================

/**
 * Tra cứu thẻ gốc theo chuỗi ngoại ngữ hoặc nghĩa Tiếng Việt trên 4 kho dự phòng.
 *
 * @param {any} textVal
 * @param {boolean} isForeignText
 * @param {QuizFactoryContext} ctx
 * @returns {Record<string, any> | null}
 */
const lookupCardMetadata = (textVal, isForeignText, ctx) => {
  const targetKey = normalizeKey(textVal);
  if (!targetKey) return null;

  const { safeLang, cardsRef, configRef } = ctx;
  const searchPools = [Array.isArray(cardsRef.current) ? cardsRef.current : []];

  try {
    const masterPool = Utils.safeJsonParse(`fc_data_${safeLang}`, []);
    if (Array.isArray(masterPool) && masterPool.length > 0) {
      searchPools.push(masterPool);
    }
  } catch {
    // Bỏ qua an toàn
  }

  for (const pool of searchPools) {
    const found = pool.find((c) => {
      if (!c) return false;
      const field = isForeignText ? c.term : c.definition;
      return normalizeKey(field) === targetKey;
    });
    if (found) return found;
  }

  try {
    if (FallbackDataEngine && typeof FallbackDataEngine.getFallbackData === 'function') {
      const fallbackLevel = safeLang === 'zh' ? 'zh_level_1' : 'en_level_1';
      const fbItems = FallbackDataEngine.getFallbackData(
        safeLang,
        configRef.current?.dataMode === 'sentence' ? 'sentence' : 'vocab',
        fallbackLevel,
        25
      );
      if (Array.isArray(fbItems)) {
        const foundFb = fbItems.find((c) => {
          if (!c) return false;
          const field = isForeignText ? c.term : c.definition;
          return normalizeKey(field) === targetKey;
        });
        if (foundFb) return foundFb;
      }
    }
  } catch {
    // Bỏ qua an toàn
  }

  const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
  return (
    hardList.find((c) => normalizeKey(isForeignText ? c.term : c.definition) === targetKey) ||
    null
  );
};

/**
 * Kiểm định vệ sinh ngôn ngữ trên từng đáp án nhiễu đơn lẻ (Normal = Tiếng Việt; Reverse = Ngoại ngữ).
 *
 * @param {string} textVal
 * @param {string} meaningVal
 * @param {{ isReverse: boolean, safeLang: 'en' | 'zh', isValidVietCorrect: boolean }} opts
 * @returns {boolean}
 */
const isSingleDistractorLanguageValid = (
  textVal,
  meaningVal,
  { isReverse, safeLang, isValidVietCorrect }
) => {
  const dText = String(textVal || '').trim();
  const dMean = String(meaningVal || '').trim();
  if (!dText) return false;

  if (!isReverse) {
    if (!isValidVietCorrect) return true;
    if (dMean && normalizeKey(dText) === normalizeKey(dMean)) return false;
    if (safeLang === 'zh' && HANZI_REGEX.test(dText)) return false;
    if (
      safeLang === 'en' &&
      !VIETNAMESE_DIACRITIC_REGEX.test(dText) &&
      hasEnglishMorphology(dText)
    ) {
      return false;
    }
    return true;
  }

  return looksLikeForeignOption(dText, safeLang);
};

/**
 * Khởi tạo Trạm gác Độc bản 3 lớp + Meaning-Atom 2 chiều (Normal & Reverse).
 * Luôn giữ nguyên bản `cleanVal` cho `opt.text` để bảo toàn `lookupCardMetadata` & Sổ tay.
 *
 * @param {{
 *   correctText: string,
 *   correctMeaning: string,
 *   correctVietnameseDef: string,
 *   reverseMode: boolean,
 *   isVocabItem: boolean,
 *   ctx: QuizFactoryContext
 * }} params
 */
const createDistractorGuard = ({
  correctText,
  correctMeaning,
  correctVietnameseDef,
  reverseMode,
  isVocabItem,
  ctx
}) => {
  /** @type {Set<string>} */
  const existingTextKeys = new Set([normalizeKey(correctText)].filter(Boolean));
  /** @type {Set<string>} */
  const existingMeaningKeys = new Set([normalizeKey(correctMeaning)].filter(Boolean));
  /** @type {Set<string>} */
  const existingDisplayTextKeys = new Set();
  /** @type {Set<string>} */
  const correctAtomSet = new Set();
  /** @type {Set<string>} */
  const selectedDistractorAtomSet = new Set();

  if (isVocabItem && correctVietnameseDef) {
    const correctMeta = splitVocabMeanings(correctVietnameseDef, 2);
    if (!reverseMode) {
      const correctDisplayKey = normalizeKey(correctMeta.mainText);
      if (correctDisplayKey) existingDisplayTextKeys.add(correctDisplayKey);
    }
    for (const atom of correctMeta.allAtomKeys) {
      if (atom) correctAtomSet.add(atom);
    }
  }

  /**
   * Thử duyệt 1 ứng viên nhiễu; trả về `{ text, meaning }` nếu hợp lệ hoặc `null` nếu bị loại.
   *
   * @param {any} textVal
   * @param {string} [explicitMeaning='']
   * @param {{ allowOverlapBetweenDistractors?: boolean, ignoreAtomGuard?: boolean }} [guardOpts={}]
   * @returns {{ text: string, meaning: string } | null}
   */
  const tryAccept = (
    textVal,
    explicitMeaning = '',
    { allowOverlapBetweenDistractors = false, ignoreAtomGuard = false } = {}
  ) => {
    const cleanVal = String(textVal || '').trim();
    const valKey = normalizeKey(cleanVal);
    if (!valKey || existingTextKeys.has(valKey)) return null;

    let candDisplayKey = '';
    /** @type {string[]} */
    let candDisplayAtomKeys = [];

    if (!reverseMode && isVocabItem) {
      const candMeta = splitVocabMeanings(cleanVal, 2);
      candDisplayKey = normalizeKey(candMeta.mainText);
      candDisplayAtomKeys = candMeta.atomKeys;

      if (!candDisplayKey || existingDisplayTextKeys.has(candDisplayKey)) return null;
      if (!ignoreAtomGuard && hasAnyAtomCollision(candMeta.allAtomKeys, correctAtomSet)) {
        return null;
      }
      if (
        !ignoreAtomGuard &&
        !allowOverlapBetweenDistractors &&
        hasAnyAtomCollision(candDisplayAtomKeys, selectedDistractorAtomSet)
      ) {
        return null;
      }
    }

    let pairMeaning = String(explicitMeaning || '').trim();
    if (!pairMeaning) {
      const matchedCard = lookupCardMetadata(cleanVal, reverseMode, ctx);
      pairMeaning = matchedCard
        ? reverseMode
          ? String(matchedCard.definition || '').trim()
          : String(matchedCard.term || '').trim()
        : '';
    }

    const meaningKey = normalizeKey(pairMeaning);
    if (meaningKey && existingMeaningKeys.has(meaningKey)) return null;

    // Chiều Đảo ngược (Reverse): chặn từ ngoại ngữ đồng nghĩa có nghĩa Việt giao với đáp án gốc
    /** @type {string[]} */
    let reverseDisplayAtomKeys = [];
    if (reverseMode && isVocabItem && pairMeaning && !ignoreAtomGuard) {
      const pairMeta = splitVocabMeanings(pairMeaning, 2);
      reverseDisplayAtomKeys = pairMeta.atomKeys;
      if (hasAnyAtomCollision(pairMeta.allAtomKeys, correctAtomSet)) {
        return null;
      }
      if (
        !allowOverlapBetweenDistractors &&
        hasAnyAtomCollision(reverseDisplayAtomKeys, selectedDistractorAtomSet)
      ) {
        return null;
      }
    }

    existingTextKeys.add(valKey);
    if (meaningKey) existingMeaningKeys.add(meaningKey);
    if (!reverseMode && isVocabItem) {
      if (candDisplayKey) existingDisplayTextKeys.add(candDisplayKey);
      for (const atom of candDisplayAtomKeys) {
        if (atom) selectedDistractorAtomSet.add(atom);
      }
    } else if (reverseMode && isVocabItem) {
      for (const atom of reverseDisplayAtomKeys) {
        if (atom) selectedDistractorAtomSet.add(atom);
      }
    }

    return { text: cleanVal, meaning: pairMeaning };
  };

  return { tryAccept };
};

/**
 * Bù phần khuyết thiếu đáp án nhiễu theo chuỗi 3 tầng quyết định:
 * `GameOfflineEngine` (`Deck-First` + `Same-Arity`) -> `FallbackDataEngine` -> `HARD_FALLBACK_CARDS`.
 *
 * @param {Array<{ text: string, meaning: string }>} distractors
 * @param {(textVal: any, explicitMeaning?: string, guardOpts?: { allowOverlapBetweenDistractors?: boolean, ignoreAtomGuard?: boolean }) => boolean} pushCandidateDistractor
 * @param {{
 *   correctText: string,
 *   reverseMode: boolean,
 *   itemType: 'word' | 'sentence',
 *   pickedLevel: string,
 *   hardMode: boolean,
 *   ctx: QuizFactoryContext
 * }} params
 */
const fillDistractorsFromOfflineAndFallback = (
  distractors,
  pushCandidateDistractor,
  { correctText, reverseMode, itemType, pickedLevel, hardMode, ctx }
) => {
  const { safeLang, cardsRef } = ctx;

  // Nhánh 2: Bù đắp bằng GameOfflineEngine (`Deck-First` + `Same-Arity-First`)
  if (distractors.length < 3 && SafeAlgoEngine?.OptionsEngine?.offline_generateOptions) {
    const needed = 3 - distractors.length;
    const offlineRaw = SafeAlgoEngine.OptionsEngine.offline_generateOptions(
      correctText,
      cardsRef.current,
      safeLang,
      itemType,
      needed + 4,
      reverseMode,
      hardMode
    );

    const offlineList = Array.isArray(offlineRaw) ? offlineRaw : [];
    for (const textVal of offlineList) {
      if (distractors.length >= 3) break;
      pushCandidateDistractor(textVal, '', { allowOverlapBetweenDistractors: false });
    }
    if (distractors.length < 3) {
      for (const textVal of offlineList) {
        if (distractors.length >= 3) break;
        pushCandidateDistractor(textVal, '', { allowOverlapBetweenDistractors: true });
      }
    }
  }

  // Nhánh 3: Bù đáp án nhiễu từ FallbackDataEngine nếu bộ thẻ < 4 thẻ
  if (distractors.length < 3 && FallbackDataEngine?.getFallbackData) {
    try {
      const fbMode = itemType === 'sentence' ? 'sentence' : 'vocab';
      const fbItems = Utils.shuffleArray(
        FallbackDataEngine.getFallbackData(safeLang, fbMode, pickedLevel, 16) || []
      );
      for (const item of fbItems) {
        if (distractors.length >= 3) break;
        if (!item || !item.term || !item.definition) continue;
        const dText = reverseMode ? item.term : item.definition;
        const dMean = reverseMode ? item.definition : item.term;
        pushCandidateDistractor(dText, dMean, { allowOverlapBetweenDistractors: false });
      }
      if (distractors.length < 3) {
        for (const item of fbItems) {
          if (distractors.length >= 3) break;
          if (!item || !item.term || !item.definition) continue;
          const dText = reverseMode ? item.term : item.definition;
          const dMean = reverseMode ? item.definition : item.term;
          pushCandidateDistractor(dText, dMean, { allowOverlapBetweenDistractors: true });
        }
      }
    } catch {
      // Chuyển sang chốt chặn cứng cuối cùng
    }
  }

  // Nhánh 4: Chốt chặn cứng bất tử (luôn đủ 4 đáp án A/B/C/D)
  if (distractors.length < 3) {
    const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
    for (const item of hardList) {
      if (distractors.length >= 3) break;
      const dText = reverseMode ? item.term : item.definition;
      const dMean = reverseMode ? item.definition : item.term;
      pushCandidateDistractor(dText, dMean, { allowOverlapBetweenDistractors: true });
    }
    if (distractors.length < 3) {
      for (const item of hardList) {
        if (distractors.length >= 3) break;
        const dText = reverseMode ? item.term : item.definition;
        const dMean = reverseMode ? item.definition : item.term;
        pushCandidateDistractor(dText, dMean, {
          allowOverlapBetweenDistractors: true,
          ignoreAtomGuard: true
        });
      }
    }
  }
};

// ============================================================================
// 2. DỰNG CÂU HỎI HOÀN CHỈNH TỪ 1 THẺ GỐC (PRODUCER SẠCH — 0 ANTI-STREAK)
// ============================================================================

/**
 * Dựng câu hỏi Trắc Nghiệm hoàn chỉnh từ 1 thẻ gốc (Online AI + Offline Fallback + Bù nhiễu).
 * Không đụng `streakTrackerRef` để đảm bảo Phương án A chỉ chạy đúng 1 lần tại Consumer.
 *
 * @param {any} rawCard
 * @param {QuizFactoryContext} ctx
 * @param {{ skipMemoryPush?: boolean, forceOffline?: boolean }} [opts={}]
 * @returns {Promise<Record<string, any> | null>}
 */
const buildQuestionFromCard = async (
  rawCard,
  ctx,
  { skipMemoryPush = false, forceOffline = false } = {}
) => {
  if (!rawCard || (!rawCard.term && !rawCard.displaySentence)) return null;

  const { configRef, cardsRef, historyQueueRef, safeLang, apiKey, onUpdateCards } = ctx;
  const cfg = configRef.current || {};
  const card = { ...rawCard };
  if (!card.term && card.displaySentence) {
    card.term = card.displaySentence;
  }

  const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
  const currentApiKey = resolveActiveApiKey(apiKey);
  const isSentenceMode = cfg.dataMode === 'sentence';
  const primaryForeign =
    isSentenceMode && card.displaySentence ? card.displaySentence : card.term;
  /** @type {'word' | 'sentence'} */
  const itemType = isSentenceMode || isSentenceText(primaryForeign) ? 'sentence' : 'word';

  // Tự động điền nghĩa nếu thẻ khuyết definition — clone bất biến toàn bộ cardsRef
  if (!card.definition || !String(card.definition).trim()) {
    if (!forceOffline && currentApiKey && typeof fillCardWithAi === 'function') {
      try {
        const enriched = await fillCardWithAi(
          primaryForeign,
          safeLang,
          currentApiKey,
          ['definition'],
          cfg.dataMode,
          pickedLevel ? [pickedLevel] : [],
          card
        );
        if (enriched && enriched.definition) {
          const filledDef = String(enriched.definition).trim();
          card.definition = filledDef;
          if (typeof onUpdateCards === 'function' && Array.isArray(cardsRef.current)) {
            const targetTermKey = normalizeKey(card.term);
            let matched = false;
            const nextFullCards = cardsRef.current.map((existing) => {
              if (!existing) return existing;
              const sameId =
                card.id !== undefined && existing.id !== undefined && existing.id === card.id;
              const sameTerm = normalizeKey(existing.term) === targetTermKey;
              if (!matched && (sameId || sameTerm)) {
                matched = true;
                return { ...existing, definition: filledDef };
              }
              return existing;
            });
            if (matched) {
              cardsRef.current = nextFullCards;
              onUpdateCards(nextFullCards);
            }
          }
        }
      } catch (e) {
        console.warn('[QuizQuestionFactory] Auto-fill definition failed:', e);
      }
    }
  }

  // Chặn "thuốc độc tự nhiễm": KHÔNG ép card.definition = card.term trước khi gửi sang AI
  const hasRealDefinition = Boolean(card.definition && String(card.definition).trim());
  const cardForAi = hasRealDefinition
    ? { ...card, term: primaryForeign }
    : { ...card, term: primaryForeign, definition: '' };

  if (!hasRealDefinition) {
    card.definition = primaryForeign;
  }

  if (!skipMemoryPush) {
    pushTermToAiMemory(primaryForeign, historyQueueRef);
  }

  const reverseMode = cfg.askMode === 'def';
  const isVocabItem = itemType !== 'sentence';
  const isHardMode = Boolean(cfg.hardMode);
  const correctText = reverseMode ? primaryForeign : card.definition;
  const correctMeaning = reverseMode ? card.definition : primaryForeign;
  const correctVietnameseDef = hasRealDefinition ? String(card.definition || '').trim() : '';
  const isValidVietCorrect =
    !reverseMode &&
    hasRealDefinition &&
    normalizeKey(correctText) !== normalizeKey(primaryForeign);

  /** @type {Array<{ text: string, meaning: string }>} */
  const distractors = [];
  let isAiGenerated = false;

  const guard = createDistractorGuard({
    correctText,
    correctMeaning,
    correctVietnameseDef,
    reverseMode,
    isVocabItem,
    ctx
  });

  /**
   * @param {any} textVal
   * @param {string} [explicitMeaning='']
   * @param {{ allowOverlapBetweenDistractors?: boolean, ignoreAtomGuard?: boolean }} [guardOpts={}]
   * @returns {boolean}
   */
  const pushCandidateDistractor = (textVal, explicitMeaning = '', guardOpts = {}) => {
    if (distractors.length >= 3) return false;
    const accepted = guard.tryAccept(textVal, explicitMeaning, guardOpts);
    if (!accepted) return false;
    distractors.push(accepted);
    return true;
  };

  // Nhánh 1: Tạo đáp án nhiễu bằng AI (khi bật isAiMode và có API Key — truyền đủ hardMode)
  if (
    !forceOffline &&
    cfg.isAiMode &&
    currentApiKey &&
    SafeAlgoEngine?.OptionsEngine?.ai_generateOptions
  ) {
    try {
      const aiCallPromise = SafeAlgoEngine.OptionsEngine.ai_generateOptions(
        cardForAi,
        safeLang,
        itemType,
        currentApiKey,
        3,
        pickedLevel,
        pickedTopic,
        reverseMode,
        isHardMode
      );

      const aiResult = await runWithTimeout(aiCallPromise, 20000, 'AI_OPTIONS_TIMEOUT');
      if (Array.isArray(aiResult) && aiResult.length > 0) {
        const validAiItems = aiResult.filter((d) => {
          if (!d || !d.text) return false;
          const dText = String(d.text).trim();
          const dMean = String(d.meaning || '').trim();
          if (!dText || normalizeKey(dText) === normalizeKey(correctText)) return false;
          return isSingleDistractorLanguageValid(dText, dMean, {
            isReverse: reverseMode,
            safeLang,
            isValidVietCorrect
          });
        });

        // Pass 1 nghiêm ngặt (chặn trùng nghĩa đơn 2 chiều & giữa các nhiễu)
        for (const d of validAiItems) {
          if (distractors.length >= 3) break;
          pushCandidateDistractor(d.text, d.meaning, { allowOverlapBetweenDistractors: false });
        }
        // Pass 2 mềm (nới lỏng trùng giữa các nhiễu nếu AI trả ít, vẫn cấm trùng với đáp án đúng)
        if (distractors.length < 3) {
          for (const d of validAiItems) {
            if (distractors.length >= 3) break;
            pushCandidateDistractor(d.text, d.meaning, { allowOverlapBetweenDistractors: true });
          }
        }

        if (distractors.length > 0) {
          isAiGenerated = true;
        }
      }
    } catch (err) {
      console.warn('[QuizQuestionFactory] AI distractors fallback to offline:', getErrorText(err));
    }
  }

  // Nhánh 2 -> 4: Bù phần khuyết thiếu bằng Offline Deck-First -> FallbackData -> HardCards
  fillDistractorsFromOfflineAndFallback(distractors, pushCandidateDistractor, {
    correctText,
    reverseMode,
    itemType,
    pickedLevel,
    hardMode: isHardMode,
    ctx
  });

  const rawOptions = [
    { text: correctText, meaning: correctMeaning, isCorrect: true },
    ...distractors.slice(0, 3).map((d) => ({
      text: String(d.text || '').trim(),
      meaning: String(d.meaning || '').trim(),
      isCorrect: false
    }))
  ];

  return {
    question: card,
    options: Utils.shuffleArray(rawOptions),
    isAiGenerated,
    _isRescued: Boolean(card._isRescued)
  };
};

// ============================================================================
// 3. PHẪU THUẬT THAY THẾ TẠI CHỖ (IN-PLACE REPAIR) & TỰ PHỤC HỒI 2 CHIỀU
// ============================================================================

/**
 * Phẫu thuật Thay thế Tại chỗ cho đáp án `ai_pure` / `RetryBag`:
 * Giữ lại toàn bộ các đáp án nhiễu AI đạt chuẩn, chỉ cắt bỏ & vá tại chỗ những nhiễu
 * vi phạm ngôn ngữ, trùng chuỗi 2 nghĩa hoặc giao `Meaning-Atom` 2 chiều để không làm
 * sập câu hỏi hoặc làm giảm số phương án xuống `< 4`.
 *
 * @param {Array<{ text: string, meaning?: string, isCorrect: boolean }>} enrichedOptions
 * @param {Record<string, any>} question
 * @param {{ isReverse: boolean, isSentenceMode: boolean, ctx: QuizFactoryContext }} params
 * @returns {Array<{ text: string, meaning: string, isCorrect: boolean }>}
 */
const repairDistractorsInPlace = (
  enrichedOptions,
  question,
  { isReverse, isSentenceMode, ctx }
) => {
  const correctOpt = enrichedOptions.find((o) => o && o.isCorrect && o.text);
  if (!correctOpt) {
    return enrichedOptions.map((o) => ({
      ...o,
      meaning: String(o.meaning || '')
    }));
  }

  const cfg = ctx.configRef.current || {};
  const { safeLang } = ctx;
  const { pickedLevel } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
  const finalForeign =
    isSentenceMode && question.displaySentence ? question.displaySentence : question.term || '';
  /** @type {'word' | 'sentence'} */
  const itemType =
    isSentenceMode || isSentenceText(finalForeign) || isSentenceText(correctOpt.text)
      ? 'sentence'
      : 'word';
  const isVocabItem = itemType !== 'sentence';
  const correctVietnameseDef = isReverse
    ? String(question.definition || correctOpt.meaning || '').trim()
    : String(correctOpt.text || question.definition || '').trim();
  const isValidVietCorrect =
    !isReverse &&
    Boolean(correctVietnameseDef) &&
    normalizeKey(correctOpt.text) !== normalizeKey(finalForeign);

  const guard = createDistractorGuard({
    correctText: String(correctOpt.text || '').trim(),
    correctMeaning: String(
      correctOpt.meaning || (isReverse ? correctVietnameseDef : finalForeign)
    ).trim(),
    correctVietnameseDef,
    reverseMode: isReverse,
    isVocabItem,
    ctx
  });

  const rawWrongOpts = enrichedOptions.filter((o) => o && !o.isCorrect && o.text);
  /** @type {Array<{ text: string, meaning: string }>} */
  const keptDistractors = [];
  let excisedCount = 0;

  // Pass 1 nghiêm ngặt trên các nhiễu sẵn có của AI
  /** @type {typeof rawWrongOpts} */
  const deferredWrongOpts = [];
  for (const opt of rawWrongOpts) {
    if (keptDistractors.length >= 3) break;
    const oText = String(opt.text || '').trim();
    const oMean = String(opt.meaning || '').trim();

    if (
      !isSingleDistractorLanguageValid(oText, oMean, {
        isReverse,
        safeLang,
        isValidVietCorrect
      })
    ) {
      excisedCount += 1;
      continue;
    }

    const accepted = guard.tryAccept(oText, oMean, { allowOverlapBetweenDistractors: false });
    if (accepted) {
      keptDistractors.push(accepted);
    } else {
      deferredWrongOpts.push(opt);
    }
  }

  // Pass 2 mềm: thử nhận lại nhiễu AI chỉ trùng nghĩa đơn nhẹ với nhiễu khác (vẫn cấm trùng đáp án đúng)
  if (keptDistractors.length < 3 && deferredWrongOpts.length > 0) {
    for (const opt of deferredWrongOpts) {
      if (keptDistractors.length >= 3) break;
      const accepted = guard.tryAccept(opt.text, String(opt.meaning || ''), {
        allowOverlapBetweenDistractors: true
      });
      if (accepted) {
        keptDistractors.push(accepted);
      } else {
        excisedCount += 1;
      }
    }
  }

  // Nếu cả 3 nhiễu AI đều sạch & đủ 4 đáp án -> giữ nguyên vẹn không xáo lại
  if (excisedCount === 0 && keptDistractors.length === 3 && rawWrongOpts.length === 3) {
    return enrichedOptions.map((o) => ({
      ...o,
      text: String(o.text || '').trim(),
      meaning: String(o.meaning || '').trim()
    }));
  }

  /**
   * @param {any} textVal
   * @param {string} [explicitMeaning='']
   * @param {{ allowOverlapBetweenDistractors?: boolean, ignoreAtomGuard?: boolean }} [guardOpts={}]
   * @returns {boolean}
   */
  const pushReplacement = (textVal, explicitMeaning = '', guardOpts = {}) => {
    if (keptDistractors.length >= 3) return false;
    const accepted = guard.tryAccept(textVal, explicitMeaning, guardOpts);
    if (!accepted) return false;
    keptDistractors.push(accepted);
    return true;
  };

  fillDistractorsFromOfflineAndFallback(keptDistractors, pushReplacement, {
    correctText: String(correctOpt.text || '').trim(),
    reverseMode: isReverse,
    itemType,
    pickedLevel,
    hardMode: Boolean(cfg.hardMode),
    ctx
  });

  const repairedList = [
    {
      ...correctOpt,
      text: String(correctOpt.text || '').trim(),
      meaning: String(
        correctOpt.meaning || (isReverse ? correctVietnameseDef : finalForeign)
      ).trim(),
      isCorrect: true
    },
    ...keptDistractors.slice(0, 3).map((d) => ({
      text: d.text,
      meaning: d.meaning,
      isCorrect: false
    }))
  ];

  return Utils.shuffleArray(repairedList);
};

/**
 * Chuẩn hóa & tự sửa lỗi payload từ ExamEngine / RetryBag cho cả 2 chiều Normal & Reverse.
 *
 * @param {any} rawPayload
 * @param {QuizFactoryContext} ctx
 * @param {{ isReverse?: boolean, isRescued?: boolean }} [opts={}]
 * @returns {Promise<Record<string, any> | null>}
 */
const repairAndNormalizeExamQuizPayload = async (
  rawPayload,
  ctx,
  { isReverse = false, isRescued = false } = {}
) => {
  const normalized = normalizeExamQuizPayload(rawPayload, { isReverse, isRescued });
  if (!normalized) return null;

  const { configRef, safeLang } = ctx;
  const isSentenceMode = configRef.current?.dataMode === 'sentence';
  let question = { ...normalized.question };
  let options = normalized.options.map((opt) => ({ ...opt }));
  let isAiGenerated = normalized.isAiGenerated;
  const primaryForeign =
    isSentenceMode && question.displaySentence ? question.displaySentence : question.term;

  if (isReverse) {
    // LỚP 1 (Reverse): Khôi phục question.term nếu fallback ghi đè Tiếng Việt vào .term
    const termStr = String(primaryForeign || '');
    const defStr = String(question.definition || '');
    const correctOpt = options.find((o) => o.isCorrect);

    if (
      correctOpt &&
      correctOpt.text &&
      (normalizeKey(termStr) === normalizeKey(defStr) ||
        termStr.includes('(Thẻ khuyết nghĩa)') ||
        !termStr.trim())
    ) {
      if (normalizeKey(correctOpt.text) !== normalizeKey(defStr)) {
        question.term = correctOpt.text;
        if (isSentenceMode) question.displaySentence = correctOpt.text;
        if (!defStr.trim() || normalizeKey(defStr) === normalizeKey(correctOpt.text)) {
          question.definition = question.questionText || termStr || defStr;
        }
      }
    }

    // LỚP 2 (Reverse): Tự tái tạo 4 đáp án Ngoại ngữ khi payload trả nhầm chiều Tiếng Việt
    const resolvedForeign =
      isSentenceMode && question.displaySentence ? question.displaySentence : question.term;
    const termKey = normalizeKey(resolvedForeign);
    const defKey = normalizeKey(question.definition);
    const currentCorrect = options.find((o) => o.isCorrect);
    const correctMatchesDef = Boolean(
      currentCorrect &&
        defKey &&
        termKey &&
        termKey !== defKey &&
        normalizeKey(currentCorrect.text) === defKey
    );
    const missingForeignAnswer = Boolean(
      termKey &&
        !options.some((o) => normalizeKey(o.text) === termKey) &&
        looksLikeForeignOption(resolvedForeign, safeLang) &&
        currentCorrect &&
        !looksLikeForeignOption(currentCorrect.text, safeLang)
    );

    if (correctMatchesDef || missingForeignAnswer) {
      const wrongOpts = options.filter((o) => !o.isCorrect);
      const wrongOptsAreValidForeign =
        wrongOpts.length >= 2 &&
        wrongOpts.every((o) => looksLikeForeignOption(o.text, safeLang)) &&
        !wrongOpts.some((o) => normalizeKey(o.text) === termKey);

      if (wrongOptsAreValidForeign) {
        options = options.map((opt) =>
          opt.isCorrect
            ? { ...opt, text: resolvedForeign, meaning: question.definition || '' }
            : opt
        );
      } else {
        const rebuilt = await buildQuestionFromCard(question, ctx, {
          skipMemoryPush: true,
          forceOffline: Boolean(isRescued)
        });
        if (rebuilt && Array.isArray(rebuilt.options) && rebuilt.options.length >= 2) {
          question = { ...question, ...rebuilt.question, _isRescued: Boolean(isRescued) };
          options = rebuilt.options;
          isAiGenerated = Boolean(!isRescued && (isAiGenerated || rebuilt.isAiGenerated));
        }
      }
    }
  } else {
    // LỚP 2B (Normal): Kiểm định 3 tín hiệu phát hiện 4 đáp án Ngoại ngữ lọt vào chiều Normal!
    const wrongNormalLang = isNormalModeWrongLanguage(
      options,
      question,
      safeLang,
      isSentenceMode
    );

    if (wrongNormalLang) {
      const defStr = String(question.definition || '').trim();
      const defIsBrokenEnglish =
        safeLang === 'en' &&
        (!defStr ||
          normalizeKey(defStr) === normalizeKey(primaryForeign) ||
          (!VIETNAMESE_DIACRITIC_REGEX.test(defStr) && hasEnglishMorphology(defStr)));
      const sanitizedCard = defIsBrokenEnglish ? { ...question, definition: '' } : question;

      const rebuilt = await buildQuestionFromCard(sanitizedCard, ctx, {
        skipMemoryPush: true,
        forceOffline: Boolean(isRescued)
      });
      if (rebuilt && Array.isArray(rebuilt.options) && rebuilt.options.length >= 2) {
        question = { ...question, ...rebuilt.question, _isRescued: Boolean(isRescued) };
        options = rebuilt.options;
        isAiGenerated = Boolean(!isRescued && (isAiGenerated || rebuilt.isAiGenerated));
      }
    }
  }

  // LỚP 3: Bổ sung meaning cho đáp án cứu hộ còn trống
  const finalForeign =
    isSentenceMode && question.displaySentence ? question.displaySentence : question.term;
  const enrichedOptions = options
    .filter((opt) => opt && opt.text)
    .map((opt) => {
      if (opt.meaning) return opt;
      if (opt.isCorrect) {
        return {
          ...opt,
          meaning: isReverse ? question.definition || '' : finalForeign || ''
        };
      }
      const matched = lookupCardMetadata(opt.text, isReverse, ctx);
      const inferredMeaning = matched
        ? isReverse
          ? matched.definition || ''
          : matched.term || ''
        : '';
      return { ...opt, meaning: inferredMeaning };
    });

  if (enrichedOptions.length < 2) return null;

  // LỚP 4: Phẫu thuật Thay thế Tại chỗ (lọc trùng Meaning-Atom 2 chiều & rò rỉ lẻ mà không làm sập đề)
  const repairedOptions = repairDistractorsInPlace(enrichedOptions, question, {
    isReverse,
    isSentenceMode,
    ctx
  });

  if (repairedOptions.length < 2) return null;

  return {
    ...normalized,
    question,
    options: repairedOptions,
    isAiGenerated: Boolean(isAiGenerated),
    _isRescued: Boolean(isRescued || normalized._isRescued || question._isRescued),
    _rawExamId: normalized._rawExamId ?? null
  };
};

// ============================================================================
// 4. CỨU HỘ KHẨN CẤP 4 TẦNG BẤT TỬ (0% TRẢ NULL, TỰ NÉ CÂU VỪA THOÁT)
// ============================================================================

/**
 * Dựng câu hỏi cứu hộ khẩn cấp 4 tầng bất tử (không đụng `streakTrackerRef`).
 *
 * @param {QuizFactoryContext} ctx
 * @returns {Promise<Record<string, any>>}
 */
const getEmergencyQuizFallback = async (ctx) => {
  const { configRef, cardsRef, skipTermOnceRef, fallbackIndexRef, safeLang } = ctx;
  const cfg = configRef.current || {};
  const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
  const reverseMode = cfg.askMode === 'def';
  const skipKey = skipTermOnceRef.current;

  // Tầng 1: Xin cứu hộ đồng cấp từ ExamEngine
  try {
    if (ExamEngine && typeof ExamEngine.getEmergencyFallback === 'function') {
      const fbMeta = {
        id: `quiz_rescue_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mode: 'minigame',
        type: 'quiz',
        lang: safeLang,
        level: pickedLevel,
        topic: pickedTopic,
        dataMode: cfg.dataMode,
        askMode: cfg.askMode,
        hardMode: cfg.hardMode,
        difficulty: cfg.hardMode ? 'hard' : 'easy'
      };
      const fbRaw = ExamEngine.getEmergencyFallback(
        fbMeta,
        cardsRef.current,
        fallbackIndexRef.current++
      );
      const repaired = await repairAndNormalizeExamQuizPayload(fbRaw, ctx, {
        isReverse: reverseMode,
        isRescued: true
      });
      if (repaired && !matchesSkippedTerm(repaired, skipKey, cfg.dataMode)) {
        return repaired;
      }
    }
  } catch (e) {
    console.warn('[QuizQuestionFactory] ExamEngine emergency fallback error:', e);
  }

  // Tầng 2: Xin trực tiếp câu hỏi sẵn sàng từ FallbackDataEngine.getGameReadyFallback
  try {
    if (FallbackDataEngine && typeof FallbackDataEngine.getGameReadyFallback === 'function') {
      const readyFb = FallbackDataEngine.getGameReadyFallback('quiz', safeLang, pickedLevel, {
        askMode: cfg.askMode,
        isReverse: reverseMode,
        hardMode: cfg.hardMode,
        dataMode: cfg.dataMode
      });
      const repairedReady = await repairAndNormalizeExamQuizPayload(readyFb, ctx, {
        isReverse: reverseMode,
        isRescued: true
      });
      if (repairedReady && !matchesSkippedTerm(repairedReady, skipKey, cfg.dataMode)) {
        return repairedReady;
      }
    }
  } catch (e) {
    console.warn('[QuizQuestionFactory] FallbackDataEngine.getGameReadyFallback error:', e);
  }

  // Tầng 3: Rút thẻ dự phòng từ FallbackDataEngine.getFallbackData & tự build offline
  try {
    if (FallbackDataEngine && typeof FallbackDataEngine.getFallbackData === 'function') {
      const fbCards = FallbackDataEngine.getFallbackData(
        safeLang,
        cfg.dataMode === 'sentence' ? 'sentence' : 'vocab',
        pickedLevel,
        12
      );
      if (Array.isArray(fbCards) && fbCards.length > 0) {
        const orderedFb = skipKey ? avoidImmediateTermInDeck(fbCards, skipKey) : fbCards;
        const picked = {
          ...orderedFb[fallbackIndexRef.current++ % orderedFb.length],
          _isRescued: true
        };
        const built = await buildQuestionFromCard(picked, ctx, { forceOffline: true });
        if (built) return { ...built, isAiGenerated: false, _isRescued: true };
      }
    }
  } catch (e) {
    console.warn('[QuizQuestionFactory] FallbackDataEngine rescue error:', e);
  }

  // Tầng 4: Chốt chặn cứng song ngữ bất tử (0% trả null)
  const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
  let baseIdx = fallbackIndexRef.current++ % hardList.length;
  if (skipKey && normalizeKey(hardList[baseIdx].term) === skipKey) {
    baseIdx = (baseIdx + 1) % hardList.length;
  }
  const baseCard = { ...hardList[baseIdx], _isRescued: true };
  const others = hardList.filter((_, i) => i !== baseIdx).slice(0, 3);
  const hardOptions = Utils.shuffleArray([
    {
      text: reverseMode ? baseCard.term : baseCard.definition,
      meaning: reverseMode ? baseCard.definition : baseCard.term,
      isCorrect: true
    },
    ...others.map((o) => ({
      text: reverseMode ? o.term : o.definition,
      meaning: reverseMode ? o.definition : o.term,
      isCorrect: false
    }))
  ]);

  return {
    question: baseCard,
    options: hardOptions,
    isAiGenerated: false,
    _isRescued: true
  };
};

// ============================================================================
// 5. CỔNG TÁC VỤ NẠP ĐẠN DUY NHẤT CHO QUEUE ENGINE (PRODUCER SẠCH PHƯƠNG ÁN A)
// ============================================================================

/**
 * Tác vụ nạp 1 câu hỏi Trắc Nghiệm kế tiếp cho `QueueEngine` (Stateless Producer):
 * 1. Ưu tiên bốc 30% thẻ từ Túi Nháp (lọc chéo `vocab`/`sentence`, `askMode` & né câu vừa thoát).
 * 2. Nhánh AI Tự Sinh (`ai_pure`): gọi `ExamEngine.hydrateQuestion` + kiểm định 3 tín hiệu + Phẫu thuật Tại chỗ + Thu hoạch 12 cột.
 * 3. Nhánh Thẻ của tôi (`card`): rút thẻ từ `deckRef` (tự refill sạch qua `sanitizeCardDeck` & né `skipTermOnceRef`).
 * 4. Luôn tự cứu bằng chuỗi 4 tầng bất tử khi lỗi/đứt mạng.
 *
 * @param {QuizFactoryContext} ctx
 * @returns {Promise<Record<string, any>>}
 */
export const fetchNextQuizQuestionTask = async (ctx) => {
  const {
    configRef,
    cardsRef,
    deckRef,
    globalRetryBagRef,
    historyQueueRef,
    skipTermOnceRef,
    safeLang,
    apiKey,
    harvestSafe
  } = ctx;

  const cfg = configRef.current || {};
  const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
  const currentApiKey = resolveActiveApiKey(apiKey);
  const reverseMode = cfg.askMode === 'def';
  const activeSkipKey = skipTermOnceRef.current;

  /** @param {Record<string, any>} builtQuestion */
  const finalizeAndClearSkipGuard = (builtQuestion) => {
    if (builtQuestion && skipTermOnceRef.current) {
      // Ngay khi đã rút thành công câu đầu tiên khác câu vừa thoát, nhả cờ để các câu sau dùng RetryBag bình thường
      if (!matchesSkippedTerm(builtQuestion, skipTermOnceRef.current, cfg.dataMode)) {
        skipTermOnceRef.current = '';
      }
    }
    return builtQuestion;
  };

  // 1. Ưu tiên bốc 30% thẻ từ Túi Nháp (lọc chéo vocab/sentence, askMode & né câu vừa thoát ngang)
  try {
    const latestRetryBag = globalRetryBagRef.current;
    if (typeof pullRetryCardWithLock === 'function' && latestRetryBag) {
      const retryItem = pullRetryCardWithLock('quiz', latestRetryBag, safeLang);
      if (retryItem && !matchesSkippedTerm(retryItem, activeSkipKey, cfg.dataMode)) {
        const retryCard = retryItem.question || retryItem.origin || retryItem;
        const retryForeign =
          cfg.dataMode === 'sentence' && retryCard?.displaySentence
            ? retryCard.displaySentence
            : retryCard?.term || '';

        const savedMode = retryItem._savedDataMode;
        const isModeCompatible = savedMode
          ? savedMode === cfg.dataMode
          : cfg.dataMode === 'sentence'
            ? isSentenceText(retryForeign)
            : !isSentenceText(retryForeign);

        if (isModeCompatible) {
          const isAskModeMismatch = Boolean(
            retryItem._savedAskMode && retryItem._savedAskMode !== cfg.askMode
          );
          if (!isAskModeMismatch) {
            const readyQuiz = await repairAndNormalizeExamQuizPayload(retryItem, ctx, {
              isReverse: reverseMode,
              isRescued: Boolean(retryItem._isRescued)
            });
            if (readyQuiz && readyQuiz.options.length >= 2) {
              return finalizeAndClearSkipGuard({ ...readyQuiz, _fromRetryBag: true });
            }
          }
          if (retryCard && retryCard.term) {
            const builtRetry = await buildQuestionFromCard(retryCard, ctx);
            if (builtRetry) {
              return finalizeAndClearSkipGuard({ ...builtRetry, _fromRetryBag: true });
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn('[QuizQuestionFactory] Retry bag pull warning:', e);
  }

  // 2. Nhánh AI Tự Sinh (ai_pure) thông qua ExamEngine
  if (cfg.sourceMode === 'ai_pure') {
    if (currentApiKey && ExamEngine && typeof ExamEngine.hydrateQuestion === 'function') {
      try {
        const meta = {
          id: `quiz_pure_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          mode: 'minigame',
          type: 'quiz',
          lang: safeLang,
          level: pickedLevel,
          topic: pickedTopic,
          dataMode: cfg.dataMode,
          askMode: cfg.askMode,
          hardMode: cfg.hardMode,
          difficulty: cfg.hardMode ? 'hard' : 'easy',
          grammarId:
            cfg.grammarFocus && cfg.grammarFocus !== 'random' ? cfg.grammarFocus : null
        };

        const qData = await ExamEngine.hydrateQuestion(
          meta,
          currentApiKey,
          historyQueueRef.current
        );
        const repaired = await repairAndNormalizeExamQuizPayload(qData, ctx, {
          isReverse: reverseMode,
          isRescued: Boolean(qData?.content?._isRescued)
        });

        if (repaired) {
          pushTermToAiMemory(
            getQuestionForeignSpeechText(repaired, cfg.dataMode) || repaired.question?.term,
            historyQueueRef
          );

          // Thu hoạch chuẩn 2 tham số thông qua cầu nối `harvestSafe` của `useMiniGameSession`
          if (typeof harvestSafe === 'function' && repaired.question?.term) {
            const resolvedTopic =
              repaired.question.topic ||
              (Array.isArray(pickedTopic) ? pickedTopic[0] : pickedTopic) ||
              'AI Harvested';
            harvestSafe({
              rawLevel: repaired.question.level || pickedLevel,
              safeLang,
              isRescued: Boolean(repaired._isRescued),
              isAiGenerated: repaired.isAiGenerated !== false,
              data: {
                term: repaired.question.term,
                pronunciation: repaired.question.pronunciation || '',
                definition: repaired.question.definition || '',
                analysis: repaired.question.analysis || repaired.question.explanation || '',
                sinoViet: repaired.question.sinoViet || '',
                example: repaired.question.example || '',
                image: repaired.question.image || '',
                topic: resolvedTopic,
                grammar_type: repaired.question.grammar_type || '',
                options: repaired.options,
                type: 'quiz'
              }
            });
          }
          return finalizeAndClearSkipGuard(repaired);
        }
      } catch (err) {
        console.warn(
          '[QuizQuestionFactory] ExamEngine.hydrateQuestion failed, rescuing:',
          getErrorText(err)
        );
      }
    }
    return finalizeAndClearSkipGuard(await getEmergencyQuizFallback(ctx));
  }

  // 3. Nhánh Thẻ của tôi (card) — làm sạch bộ thẻ & bảo vệ kép tránh hồi sinh câu vừa thoát ở đầu deckRef
  if (!Array.isArray(deckRef.current) || deckRef.current.length === 0) {
    const cleanCards = sanitizeCardDeck(cardsRef.current);
    if (cleanCards.length === 0) {
      return finalizeAndClearSkipGuard(await getEmergencyQuizFallback(ctx));
    }
    deckRef.current = Utils.shuffleArray([...cleanCards]);
  }

  if (activeSkipKey && deckRef.current.length > 1) {
    deckRef.current = avoidImmediateTermInDeck(deckRef.current, activeSkipKey);
  }

  const nextCard = deckRef.current.shift();
  if (!nextCard) {
    return finalizeAndClearSkipGuard(await getEmergencyQuizFallback(ctx));
  }

  const built = await buildQuestionFromCard(nextCard, ctx);
  return finalizeAndClearSkipGuard(built || (await getEmergencyQuizFallback(ctx)));
};