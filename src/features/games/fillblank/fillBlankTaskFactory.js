// ============================================================================
// FILE 60b/144: src/features/games/fillblank/fillBlankTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Đợt 4C-2 (Sóng 4 — Pure/Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 18:08 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ cho trò chơi Điền Từ (Fill in the Blank
//           — 0 React Hook, 0 DOM, 4/4 named exports, 0 export default thừa):
//           1. Dựng bộ bài sạch chuẩn EN/ZH cho Card Mode (`buildFillBlankCardDeck`)
//              có bù đắp tự động từ `FallbackDataEngine` & chốt chặn song ngữ.
//           2. Dựng câu đố đục lỗ Offline (`buildOfflineFillQuestion`) và cổng
//              cứu hộ tức thời khi Queue AI cạn đạn (`getJitFallbackFillQuestion`,
//              cam kết 0% trả về `null`).
//           3. Điều phối đường ống 6 tầng trong `fetchFillBlankTask`:
//              - Tầng 1: Đánh chặn 30% Túi Nháp (`pullRetryCardWithLock('fillblank')`).
//              - Tầng 2: AI Pure Mode qua `ExamEngine.hydrateQuestion` (`ioe_fill_blank`)
//                bọc `runWithTimeout` + ép kiểu `Record<string, any> | null`,
//                chuẩn hóa Array Armor (`normalizeLevelAndTopic(..., activeLang)`),
//                cộng token an toàn & thu hoạch 12 cột Excel qua `harvestSafe`.
//              - Tầng 3–4: Rút thẻ gốc từ `deckRef` & cứu hộ khẩn cấp song ngữ.
//              - Tầng 5: Hồi sinh 100% nhánh `GameAlgoEngine.ClozeEngine.ai_mask`
//                bọc `runWithTimeout` + cộng `_tokenUsage` (Vá Phát hiện #14) và
//                chuyển ngay sang `offline_mask` khi lỗi (không bao giờ trả `null`).
//              - Tầng 6: Chế độ Offline thuần túy (0% `null`, 0 Radar R05/R06A).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  toCanonicalHarvestLevelKey,
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  DEFAULT_BLANK,
  toSafeLang,
  normalizeCompareKey,
  safeAddTotalTokens,
  isSentenceLikeTerm,
  normalizeFillBlankQuestion,
  buildFillBlankHarvestPayload
} from './fillBlankUtils.js';

/**
 * @typedef {import('./fillBlankUtils.js').FillBlankQuestion} FillBlankQuestion
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   enrichedCardsRef: { current: Array<Record<string, any>> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   globalRetryBagRef: { current: Record<string, any> | null },
 *   historyQueueRef?: { current: string[] } | null,
 *   isInitializingRef?: { current: boolean } | null,
 *   showToast?: ((msg: string, type?: string) => void) | null,
 *   harvestSafe?: ((params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean) | null
 * }} FillBlankTaskFactoryContext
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
 * Tạo thẻ câu dự phòng song ngữ EN/ZH bất tử (chốt chặn cuối cùng 0% null).
 *
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} [markFallbackLabel=false]
 * @returns {{ term: string, definition: string }}
 */
const createHardDefaultSentenceCard = (safeLang, markFallbackLabel = false) => {
  const suffix = markFallbackLabel ? ' (Dự phòng)' : '';
  if (safeLang === 'zh') {
    return {
      term: '我喜欢学习汉语。',
      definition: 'Tôi thích học tiếng Trung.' + suffix
    };
  }
  return {
    term: 'Learning languages is very fun.',
    definition: 'Học ngôn ngữ rất thú vị.' + suffix
  };
};

// ============================================================================
// 1. DỰNG BỘ BÀI CARD MODE & TẠO CÂU ĐỐ OFFLINE / JIT FALLBACK (0% NULL)
// ============================================================================

/**
 * Nạp đầy bộ bài thẻ hợp lệ cho Card Mode (khử trùng NFC + bù đắp từ FallbackDataEngine).
 *
 * @param {Array<Record<string, any>>} sourceCards
 * @param {Record<string, any>} [cfg={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildFillBlankCardDeck = (sourceCards, cfg = {}) => {
  /** @type {'en' | 'zh'} */
  const currentLang = toSafeLang(cfg?.safeLang || cfg?.lang);
  const mode = cfg?.dataMode === 'sentence' ? 'sentence' : 'vocab';
  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    cfg?.level ?? cfg?.safeLevelString,
    cfg?.topic,
    currentLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;

  /** @type {Array<Record<string, any>>} */
  const validCards = [];
  /** @type {Set<string>} */
  const seenKeys = new Set();

  if (Array.isArray(sourceCards)) {
    for (let i = 0; i < sourceCards.length; i += 1) {
      const c = sourceCards[i];
      if (!c || typeof c !== 'object' || typeof c.term !== 'string') continue;
      const key = normalizeCompareKey(c.term);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        validCards.push(c);
      }
    }
  }

  if (
    validCards.length < 2 &&
    typeof FallbackDataEngine?.getFallbackData === 'function'
  ) {
    try {
      const fbItems = FallbackDataEngine.getFallbackData(
        currentLang,
        mode,
        activeLevelStr,
        20
      );
      if (Array.isArray(fbItems)) {
        for (let i = 0; i < fbItems.length; i += 1) {
          const item = fbItems[i];
          if (!item || typeof item.term !== 'string') continue;
          const key = normalizeCompareKey(item.term);
          if (key && !seenKeys.has(key)) {
            seenKeys.add(key);
            validCards.push(item);
          }
        }
      }
    } catch (err) {
      console.warn('[fillBlankTaskFactory] getFallbackData warning:', err);
    }
  }

  if (validCards.length < 2) {
    const defaults =
      currentLang === 'zh'
        ? [
            { term: '我喜欢学习汉语。', definition: 'Tôi thích học tiếng Trung.' },
            { term: '今天天气很好。', definition: 'Thời tiết hôm nay rất đẹp.' }
          ]
        : [
            {
              term: 'Learning languages is very fun.',
              definition: 'Học ngôn ngữ rất thú vị.'
            },
            {
              term: 'I practice English every day.',
              definition: 'Tôi thực hành tiếng Anh mỗi ngày.'
            }
          ];
    for (let i = 0; i < defaults.length; i += 1) {
      const d = defaults[i];
      const key = normalizeCompareKey(d.term);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        validCards.push(d);
      }
    }
  }

  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(validCards)
    : [...validCards];
};

/**
 * Tạo 1 câu đố Điền Từ Offline từ 1 thẻ gốc qua `GameAlgoEngine.ClozeEngine.offline_mask`.
 * Cam kết luôn trả về 1 `FillBlankQuestion` hợp lệ (0% `null`).
 *
 * @param {Record<string, any> | null} baseCard
 * @param {Record<string, any>} [cfg={}]
 * @param {boolean} [isRescued=false]
 * @param {Array<Record<string, any>>} [allCards=[]]
 * @returns {FillBlankQuestion}
 */
export const buildOfflineFillQuestion = (
  baseCard,
  cfg = {},
  isRescued = false,
  allCards = []
) => {
  /** @type {'en' | 'zh'} */
  const currentLang = toSafeLang(cfg?.safeLang || cfg?.lang);
  /** @type {Record<string, any>} */
  const safeBaseCard =
    baseCard &&
    typeof baseCard === 'object' &&
    typeof baseCard.term === 'string' &&
    baseCard.term.trim() !== ''
      ? baseCard
      : createHardDefaultSentenceCard(currentLang, true);

  const isSentence =
    cfg?.dataMode === 'sentence' ||
    isSentenceLikeTerm(safeBaseCard.term, currentLang);
  const maskType = isSentence ? 'sentence' : 'word';

  /** @type {Record<string, any> | null} */
  let offRes = null;
  if (typeof GameAlgoEngine?.ClozeEngine?.offline_mask === 'function') {
    try {
      offRes = GameAlgoEngine.ClozeEngine.offline_mask(
        safeBaseCard.term,
        currentLang,
        maskType,
        Array.isArray(allCards) ? allCards : []
      );
    } catch (err) {
      console.warn('[fillBlankTaskFactory] offline_mask warning:', err);
    }
  }

  const fallbackPayload = offRes || {
    targetWord: safeBaseCard.term,
    displaySentence: DEFAULT_BLANK,
    hint: safeBaseCard.definition || '',
    distractors: []
  };

  const normalized = normalizeFillBlankQuestion(
    {
      ...fallbackPayload,
      origin: safeBaseCard,
      hint: safeBaseCard.definition || fallbackPayload.hint || '',
      type: maskType,
      isAiGenerated: false,
      _isRescued: Boolean(isRescued)
    },
    safeBaseCard,
    currentLang
  );

  if (normalized) return normalized;

  // Chốt chặn tuyệt đối chống trả về null
  const emergencyWord = String(safeBaseCard.term || 'Apple').trim() || 'Apple';
  return {
    targetWord: emergencyWord,
    displaySentence: DEFAULT_BLANK,
    distractors: [],
    hint: String(safeBaseCard.definition || '').trim(),
    explanation: String(safeBaseCard.analysis || '').trim(),
    targetPinyin:
      currentLang === 'zh' ? String(safeBaseCard.pronunciation || '').trim() : '',
    origin: safeBaseCard,
    type: maskType,
    isAiGenerated: false,
    _isRescued: true
  };
};

/**
 * Cổng cứu hộ tức thời (JIT Offline Fallback) khi hàng đợi Queue AI cạn đạn.
 * Cam kết luôn trả về 1 `FillBlankQuestion` hợp lệ (0% `null`).
 *
 * @param {FillBlankTaskFactoryContext} ctx
 * @returns {FillBlankQuestion}
 */
export const getJitFallbackFillQuestion = (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);
  const allCards = Array.isArray(ctx?.enrichedCardsRef?.current)
    ? ctx.enrichedCardsRef.current
    : [];

  if (
    curCfg.effectiveAiMode &&
    Array.isArray(ctx?.deckRef?.current) &&
    ctx.deckRef.current.length > 0
  ) {
    const fallbackCard = ctx.deckRef.current.shift() || null;
    if (fallbackCard) {
      const rescued = buildOfflineFillQuestion(
        fallbackCard,
        curCfg,
        true,
        allCards
      );
      if (typeof ctx?.showToast === 'function') {
        ctx.showToast(
          'AI quá tải, đã kích hoạt thuật toán nội bộ!',
          'warning'
        );
      }
      return rescued;
    }
  }

  emitSystemLog('Queue cạn đạn Game Điền Từ', 'Kích hoạt Hard Fallback');
  if (typeof ctx?.showToast === 'function') {
    ctx.showToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
  }

  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    curCfg.level ?? curCfg.safeLevelString,
    curCfg.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;

  if (typeof FallbackDataEngine?.getGameReadyFallback === 'function') {
    try {
      /** @type {Record<string, any> | null} */
      const fbRaw = FallbackDataEngine.getGameReadyFallback(
        'fillblank',
        activeLang,
        activeLevelStr,
        curCfg
      );
      const normalizedFb = normalizeFillBlankQuestion(
        fbRaw ? { ...fbRaw, isAiGenerated: false, _isRescued: true } : null,
        null,
        activeLang
      );
      if (normalizedFb) return normalizedFb;
    } catch (err) {
      console.warn('[fillBlankTaskFactory] getGameReadyFallback warning:', err);
    }
  }

  return buildOfflineFillQuestion(
    createHardDefaultSentenceCard(activeLang, false),
    curCfg,
    true,
    allCards
  );
};

// ============================================================================
// 2. ĐƯỜNG ỐNG NẠP ĐẠN BẤT ĐỒNG BỘ 6 TẦNG (`fetchFillBlankTask`)
// ============================================================================

/**
 * Tải & chế biến 1 câu hỏi Điền Từ hoàn chỉnh cho `QueueEngine`.
 * Cam kết luôn trả về 1 `FillBlankQuestion` hợp lệ (0% `null`).
 *
 * @param {FillBlankTaskFactoryContext} ctx
 * @returns {Promise<FillBlankQuestion>}
 */
export const fetchFillBlankTask = async (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);
  const isPureMode = curCfg.sourceMode === 'ai_pure';
  const allCards = Array.isArray(ctx?.enrichedCardsRef?.current)
    ? ctx.enrichedCardsRef.current
    : [];

  // Chuẩn hóa Array Armor cho Level & Topic (Phát hiện #15)
  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    curCfg.level ?? curCfg.safeLevelString,
    curCfg.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;
  const canonicalLevel = toCanonicalHarvestLevelKey(activeLevelStr, activeLang);
  const safeTopicStr = String(pickedTopic || '').trim();

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp bằng khóa nguyên tử ('fillblank')
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx?.globalRetryBagRef?.current
    ) {
      /** @type {Record<string, any> | null} */
      const pulledCard = pullRetryCardWithLock(
        'fillblank',
        ctx.globalRetryBagRef.current,
        activeLang
      );
      if (pulledCard) {
        const normalizedRetry = normalizeFillBlankQuestion(
          pulledCard,
          pulledCard.origin || null,
          activeLang
        );
        if (normalizedRetry) return normalizedRetry;
      }
    }
  } catch (err) {
    console.warn('[fillBlankTaskFactory] RetryBag pull warning:', err);
  }

  // Quét API Key 4 tầng & đọc timeout AI động
  const currentApiKey = resolveActiveApiKey(curCfg.apiKey);
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  const dynamicTimeoutMs = Math.max(15000, Math.round(loadingTime * 1000) + 5000);

  // 2. AI PURE MODE: Sinh câu mới hoàn toàn qua ExamEngine (bọc runWithTimeout)
  if (
    isPureMode &&
    curCfg.effectiveAiMode &&
    currentApiKey &&
    typeof ExamEngine?.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: 'fillblank_' + String(Date.now()),
        type: 'ioe_fill_blank',
        level: activeLevelStr,
        topic: safeTopicStr,
        dataMode: 'sentence',
        lang: activeLang,
        mode: 'minigame'
      };
      const freshHistory = readFreshAiMemory();

      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        dynamicTimeoutMs,
        'Timeout tải câu hỏi Điền Từ AI'
      );

      if (qData?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(qData._tokenUsage);
      }

      if (qData && qData.content && typeof qData.content === 'object') {
        const isRescued = Boolean(
          qData._isRescued || qData.content._isRescued || qData.isFallback
        );
        const normalized = normalizeFillBlankQuestion(
          {
            ...qData.content,
            isAiGenerated:
              qData.content.isAiGenerated !== false && !isRescued,
            _isRescued: isRescued
          },
          qData.content.origin || null,
          activeLang
        );

        if (normalized) {
          // Thu hoạch AI chuẩn 2 tham số & 12 cột Excel qua harvestSafe (Vá Phát hiện #14)
          if (
            typeof ctx?.harvestSafe === 'function' &&
            normalized.isAiGenerated &&
            !normalized._isRescued
          ) {
            const harvestData = buildFillBlankHarvestPayload(normalized, {
              safeLang: activeLang,
              level: canonicalLevel,
              topic: safeTopicStr
            });
            if (harvestData) {
              ctx.harvestSafe({
                rawLevel: canonicalLevel,
                safeLang: activeLang,
                data: harvestData,
                isRescued: normalized._isRescued,
                isAiGenerated: normalized.isAiGenerated
              });
            }
          }

          pushTermToAiMemory(
            normalized.targetWord,
            ctx?.historyQueueRef || null
          );

          if (ctx?.isInitializingRef?.current && typeof ctx?.showToast === 'function') {
            ctx.showToast('Đang nạp đạn AI...', 'info');
          }
          return normalized;
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[fillBlankTaskFactory] AI FillBlank PureMode Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề FillBlank', err);
    }
  }

  // 3. Rút thẻ gốc từ deckRef cho Card Mode (hoặc Fallback khi AI Pure thất bại)
  /** @type {Record<string, any> | null} */
  let baseCard = null;
  if (
    !isPureMode ||
    (Array.isArray(ctx?.deckRef?.current) && ctx.deckRef.current.length > 0)
  ) {
    if (
      !isPureMode &&
      (!Array.isArray(ctx?.deckRef?.current) || ctx.deckRef.current.length === 0)
    ) {
      if (ctx?.deckRef) {
        ctx.deckRef.current = buildFillBlankCardDeck(allCards, curCfg);
      }
    }
    if (Array.isArray(ctx?.deckRef?.current) && ctx.deckRef.current.length > 0) {
      baseCard = ctx.deckRef.current.shift() || null;
    }
  }

  // 4. Cứu hộ khẩn cấp nếu không có thẻ
  if (!baseCard) {
    if (typeof FallbackDataEngine?.getGameReadyFallback === 'function') {
      try {
        /** @type {Record<string, any> | null} */
        const fbResult = FallbackDataEngine.getGameReadyFallback(
          'fillblank',
          activeLang,
          activeLevelStr,
          curCfg
        );
        const normalizedFb = normalizeFillBlankQuestion(
          fbResult
            ? { ...fbResult, isAiGenerated: false, _isRescued: true }
            : null,
          null,
          activeLang
        );
        if (normalizedFb) return normalizedFb;
      } catch (err) {
        console.warn('[fillBlankTaskFactory] FallbackDataEngine warning:', err);
      }
    }
    baseCard = createHardDefaultSentenceCard(activeLang, true);
  }

  pushTermToAiMemory(baseCard.term, ctx?.historyQueueRef || null);

  const isSentenceCard =
    curCfg.dataMode === 'sentence' ||
    isSentenceLikeTerm(baseCard.term, activeLang);
  const maskType = isSentenceCard ? 'sentence' : 'word';

  // 5. Động cơ đục lỗ AI (`ai_mask` — bọc `runWithTimeout` + cộng `_tokenUsage` + fallback offline)
  if (
    curCfg.effectiveAiMode &&
    currentApiKey &&
    isSentenceCard &&
    typeof GameAlgoEngine?.ClozeEngine?.ai_mask === 'function'
  ) {
    try {
      /** @type {Record<string, any> | null} */
      const res = await runWithTimeout(
        GameAlgoEngine.ClozeEngine.ai_mask(
          baseCard.term,
          baseCard.definition || '',
          activeLang,
          currentApiKey,
          activeLevelStr,
          safeTopicStr
        ),
        dynamicTimeoutMs,
        'AI Mask Timeout'
      );

      // Vá Phát hiện #14: Ghi nhận token cho nhánh ai_mask
      if (res?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(res._tokenUsage);
      }

      const normalizedAiMask = normalizeFillBlankQuestion(
        {
          ...(res && typeof res === 'object' ? res : {}),
          origin: baseCard,
          hint: res?.hint || baseCard.definition || '',
          type: maskType,
          isAiGenerated: true,
          _isRescued: false
        },
        baseCard,
        activeLang
      );

      if (normalizedAiMask) {
        return normalizedAiMask;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn(
        '[fillBlankTaskFactory] AI Masking failed, fallback to offline mask:',
        errMsg
      );
      emitSystemLog('Lỗi AI ClozeEngine (Đục lỗ)', err);
      // Không bao giờ return null gây vỡ Queue: chuyển ngay sang offline_mask gắn cờ cứu hộ
      return buildOfflineFillQuestion(baseCard, curCfg, true, allCards);
    }
  }

  // 6. Chế độ Offline thuần túy (0% null)
  return buildOfflineFillQuestion(baseCard, curCfg, false, allCards);
};