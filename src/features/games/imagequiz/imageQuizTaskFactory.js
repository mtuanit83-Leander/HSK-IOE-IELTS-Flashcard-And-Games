// ============================================================================
// FILE 66b/132: src/features/games/imagequiz/imageQuizTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/ImageQuiz) — Đợt 4C-1 (Sóng 4 — Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:18 (GMT+7)
// NHIỆM VỤ: Mô-đun nhà máy nạp đạn bất đồng bộ cho Đoán Hình Ảnh (Image Quiz —
//           Producer sạch Phương án A: 0 React Hook, 0 DOM, 0 lời gọi
//           `applyAntiStreak`, 0 export default thừa):
//           1. Xuất `buildInitialImageQuizDeck` lọc thẻ trực quan hợp lệ &
//              tự bù dự phòng song ngữ EN/ZH đủ >= 4 thẻ.
//           2. Xuất `fetchImageQuizTask` điều phối trọn vẹn 4 luồng dữ liệu:
//              (a) Đánh chặn 30% rút từ Túi Nháp với khóa chuẩn `'image_quiz'`
//                  (`pullRetryCardWithLock('image_quiz', ...)`).
//              (b) AI Pure Mode (`ExamEngine.hydrateQuestion` bọc `runWithTimeout`
//                  + đọc chuẩn `{ pickedLevel, pickedTopic }` + `harvestSafe` 12 cột).
//              (c) Card Mode: rút thẻ + JIT `fillCardWithAi` (đủ 7 tham số,
//                  bọc `runWithTimeout`, bóc `_tokenUsage` & cập nhật bất biến
//                  toàn bộ `cardsRef` — diệt lỗi xóa sạch bộ thẻ).
//              (d) Sinh 3 đáp án nhiễu trực quan 4 tầng ưu tiên:
//                  AI `ai_generateOptions(..., isReverse = true)` (8 tham số +
//                  `runWithTimeout` + vá `String(d).trim()` Ver 1.1) -> Thẻ trực
//                  quan trong bộ thẻ -> FallbackDataEngine -> Dự phòng song ngữ.
//           3. Ép kiểu tường minh `Record<string, any> | null` chống `ts(2339)`
//              tại `_tokenUsage`, sạch 0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { fillCardWithAi } from '../../../services/geminiApi.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  toSafeLang,
  normalizeImageQuizKey,
  safeAddTotalTokens,
  getDefaultVisualFallbackCards,
  hasValidImageUrl,
  buildCleanOptionImageUrl,
  filterVisualCards,
  normalizeImageQuizQuestion,
  buildHardFallbackQuestion,
  buildImageQuizHarvestPayload
} from './imageQuizUtils.js';

/**
 * @typedef {import('./imageQuizUtils.js').ImageQuizQuestion} ImageQuizQuestion
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   cardsRef: { current: Array<Record<string, any>> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   globalRetryBagRef: { current: Record<string, any> },
 *   historyQueueRef: { current: string[] },
 *   isMountedRef: { current: boolean },
 *   hasExitedRef: { current: boolean },
 *   isInitializingRef: { current: boolean },
 *   aiGeneratedCountRef: { current: number },
 *   fallbackCursorRef: { current: number },
 *   onUpdateCards?: (cards: Array<Record<string, any>>) => void,
 *   showToast?: (msg: string, type?: string) => void,
 *   harvestSafe?: (params: {
 *     rawLevel: any,
 *     safeLang?: string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean
 * }} ImageQuizTaskFactoryContext
 */

/**
 * Ghi log sự kiện vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
 *
 * @param {string} title
 * @param {any} detail
 */
const emitSystemLog = (title, detail) => {
  if (
    typeof window !== 'undefined' &&
    typeof window.logSystemEvent === 'function'
  ) {
    window.logSystemEvent(title, detail);
  }
};

/**
 * Đọc timeout tải AI động từ `readAiCoreConfig()` (kẹp an toàn 8s..45s).
 *
 * @returns {number}
 */
const getImageQuizAiTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(8000, Math.round(loadingTime * 1000)));
};

/**
 * Cập nhật bất biến 1 thẻ vừa được JIT Enrich vào toàn bộ danh sách `cardsRef`
 * rồi báo lên `onUpdateCards` (diệt tuyệt đối lỗi truyền `[card]` làm xóa sạch bộ thẻ).
 *
 * @param {Record<string, any>} updatedCard
 * @param {ImageQuizTaskFactoryContext} ctx
 */
const persistEnrichedCardImmutably = (updatedCard, ctx) => {
  if (
    typeof ctx.onUpdateCards !== 'function' ||
    !updatedCard ||
    !updatedCard.term
  ) {
    return;
  }

  const baseList = Array.isArray(ctx.cardsRef?.current)
    ? ctx.cardsRef.current
    : [];
  if (baseList.length === 0) return;

  const targetNorm = normalizeImageQuizKey(updatedCard.term);
  let matched = false;

  const nextCards = baseList.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const sameId =
      updatedCard.id !== undefined &&
      item.id !== undefined &&
      item.id === updatedCard.id;
    const sameTerm =
      !sameId && normalizeImageQuizKey(item.term) === targetNorm;
    if (sameId || sameTerm) {
      matched = true;
      return { ...item, ...updatedCard };
    }
    return item;
  });

  if (matched) {
    ctx.cardsRef.current = nextCards;
    ctx.onUpdateCards(nextCards);
  }
};

/**
 * Dựng bộ bài thẻ trực quan ban đầu (hoặc tái nạp khi deck cạn) cho chế độ Card Mode:
 * - Lọc thẻ trực quan hợp lệ qua `filterVisualCards`.
 * - Nếu `< 4` thẻ -> tự bù từ `FallbackDataEngine.getFallbackData` đồng cấp.
 * - Nếu vẫn `< 4` thẻ -> tự bù từ bộ dự phòng trực quan song ngữ EN/ZH.
 *
 * @param {any} rawCards
 * @param {'en' | 'zh'} safeLang
 * @param {string} safeLevelString
 * @param {{ notifyOnLowDeck?: boolean, showToast?: (msg: string, type?: string) => void }} [opts={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildInitialImageQuizDeck = (
  rawCards,
  safeLang,
  safeLevelString,
  opts = {}
) => {
  const curLang = toSafeLang(safeLang);
  let validCards = filterVisualCards(rawCards);

  if (validCards.length < 4) {
    if (opts.notifyOnLowDeck && typeof opts.showToast === 'function') {
      opts.showToast(
        'Bộ thẻ ít từ vựng trực quan. Đang bù thêm dự phòng...',
        'warning'
      );
    }

    try {
      if (
        FallbackDataEngine &&
        typeof FallbackDataEngine.getFallbackData === 'function'
      ) {
        const fbItems = FallbackDataEngine.getFallbackData(
          curLang,
          'vocab',
          safeLevelString,
          20
        );
        if (Array.isArray(fbItems) && fbItems.length > 0) {
          const existingKeys = new Set(
            validCards.map((c) => normalizeImageQuizKey(c.term))
          );
          const newFbs = fbItems.filter(
            (f) =>
              f && f.term && !existingKeys.has(normalizeImageQuizKey(f.term))
          );
          validCards = [...validCards, ...newFbs];
        }
      }
    } catch {
      // Rơi xuống bộ dự phòng song ngữ tĩnh bên dưới
    }

    if (validCards.length < 4) {
      const existingKeys = new Set(
        validCards.map((c) => normalizeImageQuizKey(c.term))
      );
      const extraDefaults = getDefaultVisualFallbackCards(curLang).filter(
        (f) => !existingKeys.has(normalizeImageQuizKey(f.term))
      );
      validCards = [...validCards, ...extraDefaults];
    }
  }

  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(validCards)
    : [...validCards];
};

/**
 * Đường ống nạp đạn thống nhất cho trò chơi Đoán Hình Ảnh (Producer sạch —
 * KHÔNG gọi `applyAntiStreak`, dành trọn quyền trộn cân bằng cho Consumer):
 * 1. Đánh chặn 30% rút từ Túi Nháp (`pullRetryCardWithLock('image_quiz', ...)`).
 * 2. AI Pure Mode (`ExamEngine.hydrateQuestion` + `runWithTimeout` + `harvestSafe`).
 * 3. Card Mode: rút thẻ + JIT `fillCardWithAi` (7 tham số + bất biến `cardsRef`) +
 *    4 tầng sinh 3 đáp án nhiễu trực quan + URL ảnh sạch đồng nhất.
 *
 * @param {ImageQuizTaskFactoryContext} ctx
 * @returns {Promise<ImageQuizQuestion | null>}
 */
export const fetchImageQuizTask = async (ctx) => {
  if (!ctx?.isMountedRef?.current || ctx?.hasExitedRef?.current) return null;

  const cfg = ctx.configRef?.current || {};
  const curLang = toSafeLang(cfg.lang);
  const isPureMode = cfg.sourceMode !== 'card';
  const canUseAi = Boolean(cfg.isAiMode || isPureMode);

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    curLang
  );
  const resolvedLevel = pickedLevel || safeLevelString;
  const safeTopicStr = String(pickedTopic || '').trim();
  const currentApiKey = resolveActiveApiKey(cfg.apiKey);
  const aiTimeoutMs = getImageQuizAiTimeoutMs();

  /** @type {Record<string, any> | null} */
  let card = null;

  // 1. ĐÁNH CHẶN 30%: Bốc từ Túi Nháp bằng Khóa Nguyên Tử (giữ khóa chuẩn 'image_quiz')
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx.globalRetryBagRef?.current
    ) {
      card = pullRetryCardWithLock(
        'image_quiz',
        ctx.globalRetryBagRef.current,
        curLang
      );
    }
  } catch (err) {
    console.warn('[imageQuizTaskFactory] Retry bag pull warning:', err);
  }

  // 2. LUỒNG 1: AI PURE MODE (ExamEngine.hydrateQuestion bọc runWithTimeout)
  if (
    isPureMode &&
    canUseAi &&
    currentApiKey &&
    !card &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: 'imagequiz_' + String(Date.now()),
        type: 'ioe_image_quiz',
        level: resolvedLevel,
        topic: safeTopicStr,
        dataMode: 'vocab',
        mode: 'minigame',
        askMode: cfg.askMode || 'term',
        lang: curLang
      };
      const freshHistory = readFreshAiMemory();
      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        aiTimeoutMs,
        'ExamEngine.hydrateQuestion(imagequiz)'
      );

      if (qData && qData.content) {
        const isRescued = Boolean(qData.content._isRescued || qData._isRescued);
        const normalizedContent = normalizeImageQuizQuestion(
          {
            ...qData.content,
            isAiGenerated:
              qData.content.isAiGenerated !== undefined
                ? Boolean(qData.content.isAiGenerated)
                : !isRescued,
            _isRescued: isRescued
          },
          null,
          curLang
        );

        if (normalizedContent) {
          pushTermToAiMemory(normalizedContent.term, ctx.historyQueueRef);

          if (typeof ctx.harvestSafe === 'function') {
            ctx.harvestSafe({
              rawLevel: resolvedLevel,
              safeLang: curLang,
              data: buildImageQuizHarvestPayload(normalizedContent, {
                safeLang: curLang,
                safeLevelStr: resolvedLevel,
                safeTopicStr
              }),
              isRescued: normalizedContent._isRescued,
              isAiGenerated: normalizedContent.isAiGenerated
            });
          }

          if (
            ctx.isInitializingRef?.current &&
            ctx.isMountedRef?.current &&
            !ctx.hasExitedRef?.current &&
            typeof ctx.showToast === 'function'
          ) {
            ctx.aiGeneratedCountRef.current += 1;
            ctx.showToast(
              'Đã nạp xong câu ' +
                String(ctx.aiGeneratedCountRef.current) +
                ' bằng AI...',
              'success'
            );
          }

          return normalizedContent;
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[imageQuizTaskFactory] AI ImageQuiz Pure Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Lò đúc ImageQuiz AI', err);
    }
  }

  // 3. LUỒNG 2: THẺ CÁ NHÂN HOẶC CỨU HỘ KHẨN CẤP
  if (!card) {
    if (
      (!Array.isArray(ctx.deckRef.current) ||
        ctx.deckRef.current.length === 0) &&
      !isPureMode
    ) {
      ctx.deckRef.current = buildInitialImageQuizDeck(
        ctx.cardsRef.current,
        curLang,
        resolvedLevel
      );
    }

    card = Array.isArray(ctx.deckRef.current)
      ? ctx.deckRef.current.shift() || null
      : null;

    // JIT Enrichment: Nạp ngầm nghĩa & hình ảnh nếu thẻ gốc khuyết (đủ 7 tham số + bất biến cardsRef)
    if (
      card &&
      !isPureMode &&
      canUseAi &&
      currentApiKey &&
      typeof fillCardWithAi === 'function'
    ) {
      /** @type {string[]} */
      const missingFields = [];
      if (!card.definition || !String(card.definition).trim()) {
        missingFields.push('definition');
      }
      if (
        !hasValidImageUrl(card.image) &&
        (!card.image_keyword || !String(card.image_keyword).trim()) &&
        (!card.imageKeyword || !String(card.imageKeyword).trim())
      ) {
        missingFields.push('image');
      }

      if (missingFields.length > 0) {
        try {
          const levelContextArr = Array.isArray(cfg.level)
            ? cfg.level
            : [resolvedLevel];
          /** @type {Record<string, any> | null} */
          const enriched = await runWithTimeout(
            fillCardWithAi(
              card.term,
              curLang,
              currentApiKey,
              missingFields,
              'vocab',
              levelContextArr,
              card
            ),
            aiTimeoutMs,
            'fillCardWithAi(imagequiz)'
          );

          if (enriched && typeof enriched === 'object') {
            const tokenUsage = enriched._tokenUsage;
            const { _tokenUsage: _ignoredUsage, ...cleanEnriched } = enriched;
            card = {
              ...card,
              ...cleanEnriched,
              is_enriched: true
            };
            persistEnrichedCardImmutably(card, ctx);
            if (tokenUsage && tokenUsage.totalTokenCount) {
              safeAddTotalTokens(tokenUsage);
            }
          }
        } catch (err) {
          console.warn('[imageQuizTaskFactory] JIT Enrich failed:', err);
        }
      }
    }

    if (card && card.term) {
      pushTermToAiMemory(card.term, ctx.historyQueueRef);
    }
  }

  // Phao cứu sinh khẩn cấp song ngữ nếu không có thẻ
  if (!card) {
    const cursor = ctx.fallbackCursorRef ? ctx.fallbackCursorRef.current : 0;
    if (ctx.fallbackCursorRef) ctx.fallbackCursorRef.current += 1;
    return buildHardFallbackQuestion(curLang, resolvedLevel, cfg, cursor);
  }

  // Nếu thẻ lấy từ Retry Bag đã có sẵn mảng options hợp lệ -> chuẩn hóa & trả ngay
  if (Array.isArray(card.options) && card.options.length >= 2) {
    const normalizedRetry = normalizeImageQuizQuestion(
      card,
      card.origin || null,
      curLang
    );
    if (normalizedRetry) return normalizedRetry;
  }

  // 4. NHỊP 2 CARD MODE: SINH 3 ĐÁP ÁN NHIỄU TRỰC QUAN & BƠM ẢNH SẠCH ĐỒNG NHẤT
  const numOptions = 4;
  let isAiGenerated = Boolean(card.isAiGenerated);
  const cardNormKey = normalizeImageQuizKey(card.term);

  const correctOpt = {
    text: String(card.definition || card.term || '').trim(),
    imageKeyword: String(card.image_keyword || card.imageKeyword || '').trim(),
    image: buildCleanOptionImageUrl(card, curLang),
    isCorrect: true
  };

  /** @type {Array<Record<string, any>>} */
  const distractors = [];
  /** @type {Set<string>} */
  const usedKeys = new Set([cardNormKey]);
  if (card.definition) {
    const defKey = normalizeImageQuizKey(card.definition);
    if (defKey) usedKeys.add(defKey);
  }

  // Ưu tiên 1: Nếu bật AI & ngôn ngữ Anh -> sinh từ Tiếng Anh trực quan (isReverse = true)
  if (
    canUseAi &&
    currentApiKey &&
    curLang === 'en' &&
    GameAlgoEngine?.OptionsEngine?.ai_generateOptions
  ) {
    try {
      /** @type {any} */
      const dists = await runWithTimeout(
        GameAlgoEngine.OptionsEngine.ai_generateOptions(
          card,
          curLang,
          'word',
          currentApiKey,
          numOptions - 1,
          resolvedLevel,
          safeTopicStr,
          true
        ),
        aiTimeoutMs,
        'OptionsEngine.ai_generateOptions(imagequiz)'
      );

      if (Array.isArray(dists) && dists.length > 0) {
        for (const rawItem of dists) {
          /** @type {any} */
          const d = rawItem;
          const rawText =
            typeof d === 'object' && d !== null && d.text
              ? String(d.text).trim()
              : typeof d === 'string'
                ? String(d).trim()
                : '';
          const norm = normalizeImageQuizKey(rawText);
          if (!norm || usedKeys.has(norm)) continue;
          usedKeys.add(norm);
          distractors.push({
            text: rawText,
            imageKeyword: rawText,
            image: buildCleanOptionImageUrl(
              { term: rawText, image_keyword: rawText },
              curLang
            ),
            isCorrect: false
          });
        }
        if (distractors.length > 0) {
          isAiGenerated = true;
          safeAddTotalTokens(150);
        }
      }
    } catch (aiError) {
      const errMsg =
        aiError instanceof Error ? aiError.message : String(aiError || '');
      console.warn('[imageQuizTaskFactory] AI Image Distractor Fallback:', errMsg);
      emitSystemLog('Lỗi API tạo nhiễu ImageQuiz', aiError);
    }
  }

  // Ưu tiên 2: Rút thẻ trực quan thật từ bộ thẻ hiện tại
  if (distractors.length < numOptions - 1) {
    const visualPool = filterVisualCards(ctx.cardsRef.current).filter(
      (c) => !usedKeys.has(normalizeImageQuizKey(c.term))
    );
    const shuffledVisual =
      Utils && typeof Utils.shuffleArray === 'function'
        ? Utils.shuffleArray(visualPool)
        : visualPool;

    for (const candidate of shuffledVisual) {
      if (distractors.length >= numOptions - 1) break;
      const norm = normalizeImageQuizKey(candidate.term);
      if (!norm || usedKeys.has(norm)) continue;
      usedKeys.add(norm);
      distractors.push({
        text: String(candidate.definition || candidate.term).trim(),
        imageKeyword: String(
          candidate.image_keyword || candidate.imageKeyword || ''
        ).trim(),
        image: buildCleanOptionImageUrl(candidate, curLang),
        isCorrect: false
      });
    }
  }

  // Ưu tiên 3: Bổ sung từ FallbackDataEngine đồng cấp
  if (
    distractors.length < numOptions - 1 &&
    FallbackDataEngine &&
    typeof FallbackDataEngine.getFallbackData === 'function'
  ) {
    try {
      const fbItems = FallbackDataEngine.getFallbackData(
        curLang,
        'vocab',
        resolvedLevel,
        20
      );
      const shuffledFb =
        Array.isArray(fbItems) &&
        Utils &&
        typeof Utils.shuffleArray === 'function'
          ? Utils.shuffleArray(fbItems)
          : Array.isArray(fbItems)
            ? fbItems
            : [];

      for (const fb of shuffledFb) {
        if (distractors.length >= numOptions - 1) break;
        if (!fb || !fb.term) continue;
        const norm = normalizeImageQuizKey(fb.term);
        if (!norm || usedKeys.has(norm)) continue;
        usedKeys.add(norm);
        distractors.push({
          text: String(fb.definition || fb.term).trim(),
          imageKeyword: String(fb.image_keyword || fb.imageKeyword || '').trim(),
          image: buildCleanOptionImageUrl(fb, curLang),
          isCorrect: false
        });
      }
    } catch {
      // Rơi xuống ưu tiên 4
    }
  }

  // Ưu tiên 4: Phao cuối song ngữ EN/ZH bảo đảm luôn đủ 4 ảnh sạch
  const fallbackPool = getDefaultVisualFallbackCards(curLang);
  for (const defItem of fallbackPool) {
    if (distractors.length >= numOptions - 1) break;
    const norm = normalizeImageQuizKey(defItem.term);
    if (!norm || usedKeys.has(norm)) continue;
    usedKeys.add(norm);
    distractors.push({
      text: String(defItem.definition || defItem.term).trim(),
      imageKeyword: String(defItem.image_keyword || '').trim(),
      image: buildCleanOptionImageUrl(defItem, curLang),
      isCorrect: false
    });
  }

  const pickedDistractors =
    Utils && typeof Utils.shuffleArray === 'function'
      ? Utils.shuffleArray(distractors.slice(0, numOptions - 1))
      : distractors.slice(0, numOptions - 1);

  const correctPos = Math.floor(
    Math.random() * (pickedDistractors.length + 1)
  );
  const finalOptions = [...pickedDistractors];
  finalOptions.splice(correctPos, 0, correctOpt);

  const assembled = normalizeImageQuizQuestion(
    {
      ...card,
      term: String(card.term).trim(),
      definition: String(card.definition || '').trim(),
      options: finalOptions,
      origin: card,
      isAiGenerated,
      _isRescued: Boolean(card._isRescued)
    },
    card,
    curLang
  );

  if (assembled) return assembled;

  const cursor = ctx.fallbackCursorRef ? ctx.fallbackCursorRef.current : 0;
  if (ctx.fallbackCursorRef) ctx.fallbackCursorRef.current += 1;
  return buildHardFallbackQuestion(curLang, resolvedLevel, cfg, cursor);
};