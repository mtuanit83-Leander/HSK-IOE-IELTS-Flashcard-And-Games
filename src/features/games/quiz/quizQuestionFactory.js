// ============================================================================
// FILE 58b/109: src/features/games/quiz/quizQuestionFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz) — Đợt 4A (Sóng 4 — Giải phẫu QuizGame)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 23:20 (GMT+7)
// NHIỆM VỤ: Nhà máy sinh, chuẩn hóa & tự phục hồi câu hỏi Trắc Nghiệm thuần
//           Async/Pure (0 React Hook, 0 DOM, 0 vòng lặp DAG):
//           1. Tra cứu metadata thẻ gốc đa nguồn (cards -> fc_data -> Fallback).
//           2. Dựng câu hỏi từ thẻ (buildQuestionFromCard): JIT tự điền nghĩa
//              (clone bất biến cardsRef), chặn "thuốc độc tự nhiễm", tạo nhiễu AI
//              có timeout an toàn (runWithTimeout 20s) + phòng thủ kép lọc rò rỉ
//              ngôn ngữ + 3 tầng bù nhiễu Offline/Fallback/Cứng bất tử.
//           3. Tầng tự phục hồi 2 chiều (repairAndNormalizeExamQuizPayload) cho
//              cả Reverse (Đảo ngược) & Normal (Kiểm định 3 tín hiệu chống 4 đáp
//              án ngoại ngữ lọt vào chiều chọn Nghĩa Tiếng Việt).
//           4. Cứu hộ khẩn cấp 4 tầng bất tử (0% trả null, tự né câu vừa thoát).
//           5. Xuất 1 cổng duy nhất `fetchNextQuizQuestionTask(ctx)` (0 cảnh báo
//              Knip) — Bất biến Phương án A: tuyệt đối KHÔNG gọi `applyAntiStreak`
//              ở tầng Producer (để Consumer `prepareQuestionForDisplay` trộn đúng
//              1 lần duy nhất trước khi hiển thị).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  pushTermToAiMemory,
  runWithTimeout,
  sanitizeCardDeck
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { fillCardWithAi } from '../../../services/geminiApi.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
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
// 1. TRA CỨU METADATA THẺ GỐC ĐA NGUỒN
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
  const correctText = reverseMode ? primaryForeign : card.definition;
  const correctMeaning = reverseMode ? card.definition : primaryForeign;

  /** @type {Array<{ text: string, meaning: string }>} */
  let distractors = [];
  let isAiGenerated = false;

  // Nhánh 1: Tạo đáp án nhiễu bằng AI (khi bật isAiMode và có API Key)
  if (
    !forceOffline &&
    cfg.isAiMode &&
    currentApiKey &&
    GameAlgoEngine?.OptionsEngine?.ai_generateOptions
  ) {
    try {
      const aiCallPromise = GameAlgoEngine.OptionsEngine.ai_generateOptions(
        cardForAi,
        safeLang,
        itemType,
        currentApiKey,
        3,
        pickedLevel,
        pickedTopic,
        reverseMode
      );

      const aiResult = await runWithTimeout(aiCallPromise, 20000, 'AI_OPTIONS_TIMEOUT');
      if (Array.isArray(aiResult) && aiResult.length > 0) {
        distractors = aiResult
          .filter((d) => {
            if (!d || !d.text) return false;
            const dText = String(d.text).trim();
            const dMean = String(d.meaning || '').trim();
            if (!dText || normalizeKey(dText) === normalizeKey(correctText)) return false;

            // Phòng thủ kép ngay tại tầng Quiz: lọc bẫy rò rỉ ngôn ngữ ngược chiều
            if (!reverseMode) {
              if (dMean && normalizeKey(dText) === normalizeKey(dMean)) return false;
              if (safeLang === 'zh' && HANZI_REGEX.test(dText)) return false;
              if (
                safeLang === 'en' &&
                !VIETNAMESE_DIACRITIC_REGEX.test(dText) &&
                hasEnglishMorphology(dText)
              ) {
                return false;
              }
            } else if (!looksLikeForeignOption(dText, safeLang)) {
              return false;
            }
            return true;
          })
          .slice(0, 3)
          .map((d) => ({
            text: String(d.text || '').trim(),
            meaning: String(d.meaning || '').trim()
          }));
        if (distractors.length > 0) {
          isAiGenerated = true;
        }
      }
    } catch (err) {
      console.warn('[QuizQuestionFactory] AI distractors fallback to offline:', getErrorText(err));
    }
  }

  const existingTextKeys = new Set([
    normalizeKey(correctText),
    ...distractors.map((d) => normalizeKey(d.text))
  ]);
  const existingMeaningKeys = new Set(
    [normalizeKey(correctMeaning), ...distractors.map((d) => normalizeKey(d.meaning))].filter(
      Boolean
    )
  );

  /**
   * @param {any} textVal
   * @param {string} [explicitMeaning='']
   */
  const pushCandidateDistractor = (textVal, explicitMeaning = '') => {
    if (distractors.length >= 3) return;
    const cleanVal = String(textVal || '').trim();
    const valKey = normalizeKey(cleanVal);
    if (!valKey || existingTextKeys.has(valKey)) return;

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
    if (meaningKey && existingMeaningKeys.has(meaningKey)) return;

    existingTextKeys.add(valKey);
    if (meaningKey) existingMeaningKeys.add(meaningKey);
    distractors.push({ text: cleanVal, meaning: pairMeaning });
  };

  // Nhánh 2: Bù đắp phần khuyết thiếu bằng GameOfflineEngine
  if (distractors.length < 3 && GameAlgoEngine?.OptionsEngine?.offline_generateOptions) {
    const needed = 3 - distractors.length;
    const offlineRaw = GameAlgoEngine.OptionsEngine.offline_generateOptions(
      correctText,
      cardsRef.current,
      safeLang,
      itemType,
      needed + 4,
      reverseMode,
      cfg.hardMode
    );

    for (const textVal of offlineRaw || []) {
      if (distractors.length >= 3) break;
      pushCandidateDistractor(textVal);
    }
  }

  // Nhánh 3: Bù đáp án nhiễu từ FallbackDataEngine nếu bộ thẻ < 4 thẻ
  if (distractors.length < 3 && FallbackDataEngine?.getFallbackData) {
    try {
      const fbMode = itemType === 'sentence' ? 'sentence' : 'vocab';
      const fbItems = FallbackDataEngine.getFallbackData(safeLang, fbMode, pickedLevel, 16);
      for (const item of Utils.shuffleArray(fbItems || [])) {
        if (distractors.length >= 3) break;
        if (!item || !item.term || !item.definition) continue;
        const dText = reverseMode ? item.term : item.definition;
        const dMean = reverseMode ? item.definition : item.term;
        pushCandidateDistractor(dText, dMean);
      }
    } catch {
      // Chuyển sang nhánh cứng cuối cùng
    }
  }

  // Nhánh 4: Chốt chặn cứng bất tử (luôn đủ 4 đáp án A/B/C/D)
  if (distractors.length < 3) {
    const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
    for (const item of hardList) {
      if (distractors.length >= 3) break;
      const dText = reverseMode ? item.term : item.definition;
      const dMean = reverseMode ? item.definition : item.term;
      pushCandidateDistractor(dText, dMean);
    }
  }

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
// 3. TẦNG TỰ PHỤC HỒI 2 CHIỀU (NORMAL & REVERSE) CHO EXAM ENGINE / RETRY BAG
// ============================================================================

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

  // LỚP 3: Bổ sung meaning cho đáp án cứu hộ còn trống & kiểm duyệt tối thiểu 2 đáp án hợp lệ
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

  return {
    ...normalized,
    question,
    options: enrichedOptions,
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
 * 2. Nhánh AI Tự Sinh (`ai_pure`): gọi `ExamEngine.hydrateQuestion` + kiểm định 3 tín hiệu + Thu hoạch 12 cột.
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