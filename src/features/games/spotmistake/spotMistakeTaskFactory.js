// ============================================================================
// FILE 61b/132: src/features/games/spotmistake/spotMistakeTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/SpotMistake) — Đợt 4C-1 (Sóng 4 — Async)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:56 (GMT+7)
// NHIỆM VỤ: Mô-đun nhà máy nạp đạn bất đồng bộ cho trò chơi Tìm Lỗi Sai
//           (Spot Mistake — 0 React Hook, 0 DOM, 0 vòng lặp DAG, 0 export default):
//           Nâng cấp Ver 1.1 (Zero-TSC Polish):
//           1. Bổ sung chú thích kiểu tường minh `/** @type {Record<string, any> | null} */`
//              cho `parsedResult` trả về từ `runWithTimeout(ai_distort(...))`, diệt
//              sạch 2/2 lỗi `ts(2339)` tại `_tokenUsage` mà không sửa tệp Tầng 3.
//           2. Bảo toàn 100% Ver 1.0: dựng bộ bài NFC (`buildInitialSpotCardDeck`),
//              động cơ cứu hộ 3 tầng song ngữ EN/ZH (`buildHardFallbackSpotData`,
//              cam kết 0% trả null) và đường ống `fetchSpotMistakeTask` (30% RetryBag
//              -> AI Pure `ExamEngine` bọc `runWithTimeout` + `harvestSafe` 12 cột
//              -> Card Mode Hybrid `ai_distort` 6 tham số -> `offline_distort`).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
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
  normalizeLevelAndTopic,
  resolveActiveApiKey
} from '../common/gameHelpers.js';
import {
  HARD_SPOT_FALLBACK,
  nextSpotUid,
  normalizeCompareKey,
  safeAddTotalTokens,
  normalizeSpotMistakeData,
  buildSpotHarvestPayload
} from './spotMistakeUtils.js';

/**
 * @typedef {import('./spotMistakeUtils.js').SpotQuestionData} SpotQuestionData
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   enrichedCardsRef: { current: Array<Record<string, any>> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   globalRetryBagRef: { current: Record<string, any> },
 *   isInitializingRef: { current: boolean },
 *   showToast?: (msg: string, type?: string) => void,
 *   harvestSafe?: (params: {
 *     rawLevel: any,
 *     safeLang?: string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean
 * }} SpotTaskFactoryContext
 */

/**
 * Ghi log lỗi vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
 *
 * @param {string} title
 * @param {any} detail
 */
const emitSystemLog = (title, detail) => {
  if (typeof window !== 'undefined' && typeof window.logSystemEvent === 'function') {
    window.logSystemEvent(title, detail);
  }
};

/**
 * Tính thời gian timeout động cho tác vụ AI (tối thiểu 15s, cộng đệm 5s so với loadingTime).
 *
 * @returns {number}
 */
const getDynamicSpotAiTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig();
  return Math.max(15000, loadingTime * 1000 + 5000);
};

/**
 * Dựng & xáo trộn bộ bài thẻ gốc hợp lệ cho chế độ Card Mode,
 * tự khử trùng theo Unicode NFC và bù dữ liệu từ `FallbackDataEngine` khi dưới 2 thẻ.
 *
 * @param {Array<Record<string, any>>} rawCards
 * @param {{
 *   safeLang: 'en' | 'zh',
 *   dataMode: 'vocab' | 'sentence',
 *   pickedLevel: string,
 *   notifyOnLowDeck?: boolean,
 *   showToast?: (msg: string, type?: string) => void
 * }} opts
 * @returns {Array<Record<string, any>>}
 */
export const buildInitialSpotCardDeck = (
  rawCards,
  {
    safeLang,
    dataMode,
    pickedLevel,
    notifyOnLowDeck = false,
    showToast = undefined
  }
) => {
  const sourceList = Array.isArray(rawCards) ? rawCards : [];
  /** @type {Set<string>} */
  const seenKeys = new Set();
  /** @type {Array<Record<string, any>>} */
  const validCards = [];

  for (let i = 0; i < sourceList.length; i += 1) {
    const card = sourceList[i];
    if (!card || typeof card !== 'object') continue;
    const termStr = card.term ? String(card.term).trim() : '';
    if (termStr.length < 2) continue;
    const key = normalizeCompareKey(termStr);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    validCards.push({ ...card, term: termStr });
  }

  if (validCards.length < 2) {
    if (notifyOnLowDeck && typeof showToast === 'function') {
      showToast(
        'Bộ thẻ không đủ 2 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
        'warning'
      );
    }
    if (FallbackDataEngine && typeof FallbackDataEngine.getFallbackData === 'function') {
      try {
        const fbItems = FallbackDataEngine.getFallbackData(
          safeLang,
          dataMode,
          pickedLevel,
          20
        );
        if (Array.isArray(fbItems)) {
          for (let i = 0; i < fbItems.length; i += 1) {
            const fb = fbItems[i];
            const termStr = fb?.term ? String(fb.term).trim() : '';
            if (termStr.length < 2) continue;
            const key = normalizeCompareKey(termStr);
            if (!key || seenKeys.has(key)) continue;
            seenKeys.add(key);
            validCards.push({ ...fb, term: termStr });
          }
        }
      } catch (err) {
        console.warn('[spotMistakeTaskFactory] FallbackDataEngine deck fill error:', err);
      }
    }
  }

  if (validCards.length <= 1) return validCards;
  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(validCards)
    : [...validCards];
};

/**
 * Động cơ cứu hộ khẩn cấp 3 tầng song ngữ EN/ZH bất tử (cam kết 0% trả null):
 * - Tầng 1: Bóp méo offline trực tiếp 1 thẻ từ `deckRef` nếu đang bật AI.
 * - Tầng 2: `FallbackDataEngine.getGameReadyFallback('spotmistake', ...)`.
 * - Tầng 3: Kho chốt cứng `HARD_SPOT_FALLBACK[curLang]`.
 *
 * @param {{
 *   configRef: { current: Record<string, any> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   showToast?: (msg: string, type?: string) => void
 * }} ctx
 * @returns {SpotQuestionData}
 */
export const buildHardFallbackSpotData = (ctx) => {
  const cfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const curLang = cfg.lang === 'zh' ? 'zh' : 'en';
  const curEffectiveAi = Boolean(cfg.effectiveAiMode ?? cfg.isAiMode ?? cfg.aiMode);
  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    curLang
  );
  const resolvedLevel = pickedLevel || safeLevelString;
  const type = cfg.dataMode === 'vocab' ? 'word' : 'sentence';

  // Tầng 1: Bóp méo offline trực tiếp 1 thẻ từ deck người dùng nếu đang ở chế độ AI
  if (
    curEffectiveAi &&
    Array.isArray(ctx?.deckRef?.current) &&
    ctx.deckRef.current.length > 0 &&
    GameAlgoEngine?.DistortionEngine?.offline_distort
  ) {
    const fallbackCard = ctx.deckRef.current.shift();
    if (fallbackCard && fallbackCard.term) {
      const offRes = GameAlgoEngine.DistortionEngine.offline_distort(
        fallbackCard.term,
        curLang,
        type
      );
      const normalized = normalizeSpotMistakeData(offRes, {
        origin: fallbackCard,
        fallbackIsAi: false,
        isRescued: true
      });
      if (normalized) {
        if (typeof ctx.showToast === 'function') {
          ctx.showToast(
            'AI quá tải, đã kích hoạt thuật toán bóp méo nội bộ!',
            'warning'
          );
        }
        return normalized;
      }
    }
  }

  // Tầng 2: FallbackDataEngine.getGameReadyFallback('spotmistake', ...)
  try {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getGameReadyFallback === 'function'
    ) {
      const fbRaw = FallbackDataEngine.getGameReadyFallback(
        'spotmistake',
        curLang,
        resolvedLevel,
        cfg
      );
      const normalized = normalizeSpotMistakeData(fbRaw, {
        fallbackIsAi: false,
        isRescued: true
      });
      if (normalized) {
        emitSystemLog(
          'Queue cạn đạn Game Tìm Lỗi Sai',
          'Kích hoạt FallbackDataEngine'
        );
        if (typeof ctx?.showToast === 'function') {
          ctx.showToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        }
        return normalized;
      }
    }
  } catch (err) {
    console.warn('[spotMistakeTaskFactory] FallbackDataEngine error:', err);
  }

  // Tầng 3: Kho chốt cứng song ngữ EN/ZH bất tử
  const hardList = HARD_SPOT_FALLBACK[curLang] || HARD_SPOT_FALLBACK.en;
  const picked =
    hardList[Math.floor(Math.random() * hardList.length)] || hardList[0];
  const normalizedHard = normalizeSpotMistakeData(picked, {
    fallbackIsAi: false,
    isRescued: true
  });

  if (normalizedHard) {
    return normalizedHard;
  }

  // Chốt chặn kiểu tĩnh tuyệt đối (không bao giờ đạt tới nhưng đảm bảo non-null cho tsc)
  return {
    wrongSentence: picked.wrongSentence,
    wrongWord: picked.wrongWord,
    correction: picked.correction,
    explanation: picked.explanation,
    hint: picked.hint,
    origin: { ...picked.origin },
    isAiGenerated: false,
    _isRescued: true
  };
};

/**
 * Đường ống nạp đạn thống nhất của Spot Mistake:
 * 1. Đánh chặn 30% rút từ Túi Nháp (`pullRetryCardWithLock`).
 * 2. Nhánh AI Pure (`ExamEngine.hydrateQuestion` bọc `runWithTimeout` + `harvestSafe`).
 * 3. Nhánh Thẻ cá nhân (`deckRef` + tự nạp lại qua `buildInitialSpotCardDeck`).
 * 4. Hybrid Hard Mode (`GameAlgoEngine.DistortionEngine.ai_distort` 6 tham số bọc `runWithTimeout`).
 * 5. Offline (`GameAlgoEngine.DistortionEngine.offline_distort`) -> Cứu hộ 3 tầng.
 *
 * @param {SpotTaskFactoryContext} ctx
 * @returns {Promise<SpotQuestionData>}
 */
export const fetchSpotMistakeTask = async (ctx) => {
  const cfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const curLang = cfg.lang === 'zh' ? 'zh' : 'en';
  const curSourceMode = cfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  const curEffectiveAi = Boolean(cfg.effectiveAiMode ?? cfg.isAiMode ?? cfg.aiMode);
  /** @type {'vocab' | 'sentence'} */
  const curDataMode = cfg.dataMode === 'vocab' ? 'vocab' : 'sentence';
  const type = curDataMode === 'vocab' ? 'word' : 'sentence';
  const currentApiKey = resolveActiveApiKey(cfg.apiKey);

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    curLang
  );
  const resolvedLevel = pickedLevel || safeLevelString;
  const safeTopicStr = String(pickedTopic || '').trim();
  const dynamicTimeoutMs = getDynamicSpotAiTimeoutMs();

  // 1. ĐÁNH CHẶN 30%: Bốc từ Túi Nháp (Atomic Lock)
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx?.globalRetryBagRef?.current
    ) {
      const pulledCard = pullRetryCardWithLock(
        'spotmistake',
        ctx.globalRetryBagRef.current,
        curLang
      );
      if (pulledCard) {
        const normalizedRetry = normalizeSpotMistakeData(pulledCard);
        if (normalizedRetry) return normalizedRetry;
      }
    }
  } catch (err) {
    console.warn('[spotMistakeTaskFactory] Retry bag pull warning:', err);
  }

  // 2. AI PURE MODE (`ExamEngine.hydrateQuestion` bọc `runWithTimeout`)
  if (
    curSourceMode === 'ai_pure' &&
    curEffectiveAi &&
    currentApiKey &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: nextSpotUid('spot_pure'),
        type: 'ioe_spot_mistake',
        level: resolvedLevel,
        topic: safeTopicStr,
        dataMode: curDataMode,
        lang: curLang,
        mode: 'minigame'
      };
      const freshHistory = readFreshAiMemory();
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        dynamicTimeoutMs,
        'AI SpotMistake Pure Timeout'
      );

      const normalized = normalizeSpotMistakeData(qData, {
        fallbackIsAi: true,
        isRescued: Boolean(qData?.content?._isRescued || qData?._isRescued)
      });

      if (normalized) {
        pushTermToAiMemory(normalized.origin?.term || normalized.wrongSentence);

        // Thu hoạch chuẩn 12 cột qua cổng harvestSafe 2 tham số (tự chặn _isRescued)
        if (typeof ctx.harvestSafe === 'function') {
          ctx.harvestSafe({
            rawLevel: resolvedLevel,
            safeLang: curLang,
            data: buildSpotHarvestPayload(normalized, {
              safeLang: curLang,
              safeTopicStr,
              dataMode: curDataMode
            }),
            isRescued: normalized._isRescued,
            isAiGenerated: normalized.isAiGenerated
          });
        }

        if (ctx.isInitializingRef?.current && typeof ctx.showToast === 'function') {
          ctx.showToast('Đang nạp đạn AI...', 'info');
        }
        return normalized;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[spotMistakeTaskFactory] AI SpotMistake Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Lò đúc SpotMistake AI', err);
    }
  }

  // 3. THẺ GỐC HOẶC KHO CỨU HỘ (CARD MODE)
  /** @type {Record<string, any> | null} */
  let baseCard = null;
  if (
    curSourceMode !== 'ai_pure' ||
    (Array.isArray(ctx?.deckRef?.current) && ctx.deckRef.current.length > 0)
  ) {
    if (
      Array.isArray(ctx?.deckRef?.current) &&
      ctx.deckRef.current.length === 0 &&
      curSourceMode !== 'ai_pure'
    ) {
      ctx.deckRef.current = buildInitialSpotCardDeck(
        ctx.enrichedCardsRef?.current || [],
        {
          safeLang: curLang,
          dataMode: curDataMode,
          pickedLevel: resolvedLevel,
          notifyOnLowDeck: false
        }
      );
    }
    baseCard = Array.isArray(ctx?.deckRef?.current)
      ? ctx.deckRef.current.shift() || null
      : null;
  }

  // 4. CỨU HỘ KHẨN CẤP NẾU KHÔNG CÓ THẺ GỐC
  if (!baseCard || !baseCard.term) {
    return buildHardFallbackSpotData(ctx);
  }

  // Đồng bộ bộ nhớ chống lặp 400 từ (0 Radar R05)
  pushTermToAiMemory(baseCard.term);

  // 5. CHẾ BIẾN LỖI SAI BẰNG AI (HYBRID HARD MODE — ĐÚNG 6 THAM SỐ + runWithTimeout)
  if (
    curEffectiveAi &&
    currentApiKey &&
    GameAlgoEngine?.DistortionEngine?.ai_distort
  ) {
    try {
      /** @type {Record<string, any> | null} */
      const parsedResult = await runWithTimeout(
        GameAlgoEngine.DistortionEngine.ai_distort(
          baseCard.term,
          curLang,
          type,
          currentApiKey,
          resolvedLevel,
          safeTopicStr
        ),
        dynamicTimeoutMs,
        'AI Distort Timeout'
      );

      const normalizedAi = normalizeSpotMistakeData(parsedResult, {
        origin: baseCard,
        fallbackIsAi: true,
        isRescued: false
      });
      if (normalizedAi) {
        if (parsedResult?._tokenUsage?.totalTokenCount) {
          safeAddTotalTokens(parsedResult._tokenUsage);
        }
        return normalizedAi;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[spotMistakeTaskFactory] AI Distortion fallback:', errMsg);
      emitSystemLog('Lỗi AI DistortionEngine (Bóp méo)', err);
    }
  }

  // 6. CHẾ ĐỘ OFFLINE (CHẾ ĐỘ DỄ HOẶC FALLBACK KHI AI BÓP MÉO THẤT BẠI)
  if (GameAlgoEngine?.DistortionEngine?.offline_distort) {
    const offlineResult = GameAlgoEngine.DistortionEngine.offline_distort(
      baseCard.term,
      curLang,
      type
    );
    const normalizedOffline = normalizeSpotMistakeData(offlineResult, {
      origin: baseCard,
      fallbackIsAi: false,
      isRescued: false
    });
    if (normalizedOffline) return normalizedOffline;
  }

  return buildHardFallbackSpotData(ctx);
};