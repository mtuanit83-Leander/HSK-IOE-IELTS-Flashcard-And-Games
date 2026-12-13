// ============================================================================
// FILE 67b/132: src/features/games/pronunciation/pronunciationTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Pronunciation) — Đợt 4C-1 (Sóng 4 — Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 10:16 (GMT+7)
// NHIỆM VỤ: Mô-đun nhà máy nạp đạn bất đồng bộ (Producer sạch Phương án A —
//           0 React Hook, 0 DOM, 0 lời gọi applyAntiStreak, 0 export default):
//           1. Xuất `getSeedCardsForCardMode` lọc thẻ sạch NFC & bổ sung hạt
//              giống song ngữ EN/ZH cho chế độ Card Hybrid Mode.
//           2. Xuất `fetchPronunciationTask` điều phối 4 tầng dữ liệu:
//              (a) Đánh chặn 30% rút từ Túi Nháp (`pullRetryCardWithLock`).
//              (b) Dự phòng mượt song ngữ EN/ZH nếu cả 4 tầng thiếu API Key.
//              (c) AI Pure Mode (`ExamEngine.hydrateQuestion` bọc `runWithTimeout`
//                  + đọc đúng `{ pickedLevel, pickedTopic }` + `harvestSafe` 12 cột).
//              (d) Card Hybrid Mode (`AiFactoryEngine.forgeMatrix` bọc `runWithTimeout`
//                  + bảo toàn `originCards` + `deckRef.unshift` khi AI lỗi).
//           3. Ép kiểu tường minh `Record<string, any> | null` cho phản hồi AI
//              chống lỗi `ts(2339)` tại `_tokenUsage`, sạch 0/0/0 Radar & 0 Knip.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { AiFactoryEngine } from '../../../engines/aiFactory.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  EN_SEED_FALLBACK_CARDS,
  ZH_SEED_FALLBACK_CARDS,
  safeAddTotalTokens,
  stripPronunciationMarkers,
  sanitizePronunciationDeck,
  normalizePronunciationQuestion,
  getPronunciationFallbackQuestion,
  buildPronunciationHarvestPayload
} from './pronunciationUtils.js';

/**
 * @typedef {import('./pronunciationUtils.js').PronunciationQuestion} PronunciationQuestion
 *
 * @typedef {{
 *   safeLang: 'en' | 'zh',
 *   sourceMode: 'card' | 'ai_pure',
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
 *   missingKeyNotifiedRef: { current: boolean },
 *   showToast?: (msg: string, type?: string) => void,
 *   harvestSafe?: (params: {
 *     rawLevel: any,
 *     safeLang?: string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean
 * }} PronunciationTaskFactoryContext
 */

/**
 * Ghi log lỗi vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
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
 * Đọc timeout gọi AI động từ `readAiCoreConfig()` (kẹp an toàn 8s..45s).
 *
 * @returns {number}
 */
const getPronunciationAiTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(8000, Math.round(loadingTime * 1000)));
};

/**
 * Đồng bộ danh sách từ trong 4 phương án vào Bộ nhớ Chống lặp 400 từ (đã gỡ dấu `*...*`).
 *
 * @param {PronunciationQuestion} question
 * @param {{ current: string[] }} historyQueueRef
 */
const recordPronunciationOptionsToMemory = (question, historyQueueRef) => {
  if (!question || !Array.isArray(question.options)) return;
  const cleanWords = question.options
    .map((o) => stripPronunciationMarkers(o?.text || ''))
    .filter(Boolean);
  if (cleanWords.length > 0) {
    pushTermToAiMemory(cleanWords, historyQueueRef);
  }
};

/**
 * Lấy danh sách thẻ hạt giống sạch NFC cho chế độ Card Hybrid Mode:
 * 1. Ưu tiên bộ thẻ hiện tại của người dùng (đã lọc sạch Flashcard gốc).
 * 2. Fallback sang `FallbackDataEngine.getFallbackData(safeLang, 'vocab')`.
 * 3. Chốt cứng `EN_SEED_FALLBACK_CARDS` / `ZH_SEED_FALLBACK_CARDS`.
 *
 * @param {Array<Record<string, any>>} rawCards
 * @param {'en' | 'zh'} safeLang
 * @returns {Array<Record<string, any>>}
 */
export const getSeedCardsForCardMode = (rawCards, safeLang) => {
  const cleanUserCards = sanitizePronunciationDeck(rawCards);
  if (cleanUserCards.length > 0) return cleanUserCards;

  try {
    /** @type {any} */
    const fbEngine = FallbackDataEngine;
    if (typeof fbEngine?.getFallbackData === 'function') {
      const fbList = fbEngine.getFallbackData(safeLang, 'vocab');
      const cleanFb = sanitizePronunciationDeck(fbList);
      if (cleanFb.length > 0) return cleanFb;
    }
  } catch {
    // Rơi xuống bộ hạt giống tĩnh song ngữ bên dưới
  }

  return safeLang === 'zh'
    ? ZH_SEED_FALLBACK_CARDS.map((c) => ({ ...c }))
    : EN_SEED_FALLBACK_CARDS.map((c) => ({ ...c }));
};

/**
 * Đường ống nạp đạn thống nhất cho Vua Ngữ Âm (Producer sạch — không trộn Anti-Streak):
 * 1. Đánh chặn 30% rút từ Túi Nháp (`pullRetryCardWithLock`).
 * 2. Fallback song ngữ EN/ZH mượt nếu cả 4 tầng đều thiếu API Key.
 * 3. AI Pure Mode (`ExamEngine.hydrateQuestion` + `runWithTimeout` + `harvestSafe`).
 * 4. Card Hybrid Mode (`AiFactoryEngine.forgeMatrix` + `runWithTimeout` + `originCards`).
 *
 * @param {PronunciationTaskFactoryContext} ctx
 * @returns {Promise<PronunciationQuestion | null>}
 */
export const fetchPronunciationTask = async (ctx) => {
  if (!ctx?.isMountedRef?.current || ctx?.hasExitedRef?.current) return null;

  const safeLang = ctx.safeLang === 'zh' ? 'zh' : 'en';
  const cfg = ctx.configRef?.current || {};
  const isPureMode = ctx.sourceMode !== 'card';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    safeLang
  );
  const resolvedLevel = pickedLevel || safeLevelString;
  const safeTopicStr = String(pickedTopic || '').trim();

  // 1. ĐÁNH CHẶN 30%: Bốc từ Túi Nháp bằng Khóa Nguyên Tử
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx.globalRetryBagRef?.current
    ) {
      const pulledCard = pullRetryCardWithLock(
        'pronunciation',
        ctx.globalRetryBagRef.current,
        safeLang
      );
      if (pulledCard) {
        const normalizedPulled = normalizePronunciationQuestion(
          pulledCard,
          safeLang,
          Boolean(pulledCard.isAiGenerated),
          Boolean(pulledCard._isRescued)
        );
        if (normalizedPulled) return normalizedPulled;
      }
    }
  } catch (err) {
    console.warn('[pronunciationTaskFactory] Retry bag pull warning:', err);
  }

  const currentApiKey = resolveActiveApiKey(cfg.apiKey);
  const aiTimeoutMs = getPronunciationAiTimeoutMs();

  // Nếu cả 4 tầng đều không có API Key -> cung cấp mượt bộ dự phòng song ngữ EN/ZH
  if (!currentApiKey) {
    if (ctx.missingKeyNotifiedRef && !ctx.missingKeyNotifiedRef.current) {
      ctx.missingKeyNotifiedRef.current = true;
      if (typeof ctx.showToast === 'function') {
        ctx.showToast(
          'Chưa có API Key — đang dùng bộ câu đố Ngữ Âm dự phòng!',
          'warning'
        );
      }
    }
    const cursor = ctx.fallbackCursorRef ? ctx.fallbackCursorRef.current : 0;
    if (ctx.fallbackCursorRef) ctx.fallbackCursorRef.current += 1;
    return getPronunciationFallbackQuestion(safeLang, resolvedLevel, cfg, cursor);
  }

  // 2. AI PURE MODE: Tự động sinh thử thách Ngữ Âm qua ExamEngine
  if (
    isPureMode &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: 'pronunciation_' + String(Date.now()),
        type: 'ioe_pronunciation',
        lang: safeLang,
        level: resolvedLevel,
        topic: safeTopicStr,
        dataMode: 'vocab',
        mode: 'minigame'
      };
      const freshHistory = readFreshAiMemory();
      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        aiTimeoutMs,
        'ExamEngine.hydrateQuestion(pronunciation)'
      );

      if (qData && qData.content) {
        const isRescued = Boolean(qData.content._isRescued || qData._isRescued);
        const normalizedQ = normalizePronunciationQuestion(
          qData.content,
          safeLang,
          !isRescued,
          isRescued
        );

        if (normalizedQ) {
          recordPronunciationOptionsToMemory(normalizedQ, ctx.historyQueueRef);

          if (typeof ctx.harvestSafe === 'function') {
            ctx.harvestSafe({
              rawLevel: resolvedLevel,
              safeLang,
              data: buildPronunciationHarvestPayload(normalizedQ, {
                safeLang,
                safeLevelStr: resolvedLevel,
                safeTopicStr
              }),
              isRescued: normalizedQ._isRescued,
              isAiGenerated: normalizedQ.isAiGenerated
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

          return normalizedQ;
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[pronunciationTaskFactory] AI Pure Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề Pronunciation AI', err);
    }
  }

  // 3. HYBRID AI MODE: Dùng thẻ gốc làm hạt giống gọi AiFactoryEngine.forgeMatrix
  if (
    !isPureMode &&
    AiFactoryEngine &&
    typeof AiFactoryEngine.forgeMatrix === 'function'
  ) {
    /** @type {Record<string, any> | null} */
    let poppedCard = null;
    try {
      if (!Array.isArray(ctx.deckRef.current) || ctx.deckRef.current.length === 0) {
        const seedCards = getSeedCardsForCardMode(ctx.cardsRef.current, safeLang);
        ctx.deckRef.current =
          Utils && typeof Utils.shuffleArray === 'function'
            ? Utils.shuffleArray([...seedCards])
            : [...seedCards];
      }
      poppedCard = ctx.deckRef.current.shift() || null;

      if (poppedCard) {
        const historyPrompt =
          typeof AiFactoryEngine.getHistoryPrompt === 'function'
            ? AiFactoryEngine.getHistoryPrompt(ctx.historyQueueRef.current)
            : '';
        const cleanSeedTerm = stripPronunciationMarkers(poppedCard.term);
        const hybridPrompt =
          historyPrompt +
          '\nCRITICAL REQUIREMENT: You MUST include the exact word "' +
          cleanSeedTerm +
          '" as one of the 4 items. Mark the tested sound/syllable using *...* (e.g., c*a*t) and provide IPA/Pinyin for every option.';

        /** @type {Record<string, any> | null} */
        const parsed = await runWithTimeout(
          AiFactoryEngine.forgeMatrix(
            'pronunciation',
            resolvedLevel,
            safeLang,
            currentApiKey,
            safeTopicStr,
            hybridPrompt,
            'vocab'
          ),
          aiTimeoutMs,
          'AiFactoryEngine.forgeMatrix(pronunciation)'
        );

        if (parsed?._tokenUsage?.totalTokenCount) {
          safeAddTotalTokens(parsed._tokenUsage);
        }

        if (
          parsed &&
          Array.isArray(parsed.options) &&
          parsed.options.length >= 2
        ) {
          const normalizedQ = normalizePronunciationQuestion(
            parsed,
            safeLang,
            true,
            false
          );

          if (normalizedQ) {
            recordPronunciationOptionsToMemory(normalizedQ, ctx.historyQueueRef);

            if (typeof ctx.harvestSafe === 'function') {
              ctx.harvestSafe({
                rawLevel: resolvedLevel,
                safeLang,
                data: buildPronunciationHarvestPayload(normalizedQ, {
                  safeLang,
                  safeLevelStr: resolvedLevel,
                  safeTopicStr
                }),
                isRescued: normalizedQ._isRescued,
                isAiGenerated: normalizedQ.isAiGenerated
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

            return {
              ...normalizedQ,
              originCards: [poppedCard]
            };
          }
        }

        // Nếu AI trả cấu trúc lỗi -> hoàn trả thẻ về đầu deck để không mất thẻ
        ctx.deckRef.current.unshift(poppedCard);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[pronunciationTaskFactory] Hybrid AI Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Lò đúc Pronunciation Hybrid AI', err);
      if (poppedCard && Array.isArray(ctx.deckRef.current)) {
        ctx.deckRef.current.unshift(poppedCard);
      }
    }
  }

  // Trả về null để QueueEngine tiếp tục thử hoặc kích hoạt Hard Fallback khi pop
  return null;
};