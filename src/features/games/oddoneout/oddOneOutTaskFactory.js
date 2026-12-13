// ============================================================================
// FILE 64b/144: src/features/games/oddoneout/oddOneOutTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/OddOneOut) — Đợt 4C-2 (Sóng 4 — Pure/Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 14:37 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ (Producer sạch Phương án A — 0 React
//           Hook, 0 lời gọi `applyAntiStreak`, 0 export default thừa):
//           1. Dựng & làm sạch bộ thẻ hạt giống `buildInitialOddCardDeck` và
//              cứu hộ song ngữ EN/ZH `getRescuedOddQuestion` (cam kết 0% null).
//           2. Điều phối 4 tầng dữ liệu trong `fetchOddOneOutTask`:
//              - Tầng 1: Rút 30% Túi Nháp nguyên tử (`pullRetryCardWithLock`).
//              - Tầng 2: AI Pure (`ExamEngine.hydrateQuestion` bọc `runWithTimeout`
//                + thu hoạch 12 cột qua `harvestSafe` chặn `_isRescued`).
//              - Tầng 2.5: Hybrid AI với JIT `fillCardWithAi` (7 tham số, bọc
//                `runWithTimeout`, Vá Phát hiện #10: bóc sạch `_tokenUsage`
//                trước khi cập nhật bất biến toàn bộ `cardsRef`) + `forgeMatrix`
//                (Vá Phát hiện #15: truyền `safeTopicStr` chuẩn Array Armor;
//                giữ `deckRef.unshift(poppedCard)` khi lỗi).
//              - Tầng 3–4: Offline Engine & Hard Fallback song ngữ EN/ZH.
//           3. Ép kiểu tường minh `Record<string, any> | null` cho mọi kết quả
//              `runWithTimeout` diệt sạch `ts(2339)` tại `_tokenUsage` (Phát hiện #16).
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
import { fillCardWithAi } from '../../../services/geminiApi.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { AiFactoryEngine } from '../../../engines/aiFactory.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  toSafeLang,
  normalizeOddWordKey,
  safeAddTotalTokens,
  normalizeOddOneOutQuestion,
  sanitizeOddCardDeck,
  createHardEmergencyOddQuestion,
  buildOddOneOutHarvestPayload
} from './oddOneOutUtils.js';

/**
 * @typedef {import('./oddOneOutUtils.js').OddOneOutQuestion} OddOneOutQuestion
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
 *   onUpdateCardsRef: { current: ((cards: Array<Record<string, any>>) => void) | undefined },
 *   showToast?: (msg: string, type?: string) => void,
 *   harvestSafe?: (params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean
 * }} OddOneOutTaskFactoryContext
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
 * Đọc giới hạn timeout AI động từ `fc_ai_config` (kẹp an toàn 15s..45s).
 *
 * @returns {number}
 */
const getOddOneOutTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(15000, Math.round(loadingTime * 1000)));
};

/**
 * Dựng bộ thẻ hạt giống sạch cho chế độ Thẻ cá nhân (`sourceMode === 'card'`).
 * Tự động bù đắp từ `FallbackDataEngine` và chốt chặn cứng EN/ZH nếu `< 4` thẻ.
 *
 * @param {Array<Record<string, any>>} rawCards
 * @param {'en' | 'zh'} safeLang
 * @param {any} rawLevel
 * @param {{ notifyOnLowDeck?: boolean, showToast?: (msg: string, type?: string) => void }} [opts={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildInitialOddCardDeck = (
  rawCards,
  safeLang,
  rawLevel,
  opts = {}
) => {
  const activeLang = toSafeLang(safeLang);
  const canonicalLevel = toCanonicalHarvestLevelKey(rawLevel, activeLang);
  let validCards = sanitizeOddCardDeck(rawCards);

  if (validCards.length < 4) {
    if (opts.notifyOnLowDeck && typeof opts.showToast === 'function') {
      opts.showToast(
        'Bộ thẻ không đủ 4 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
        'warning'
      );
    }

    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getFallbackData === 'function'
    ) {
      try {
        const fbItems = FallbackDataEngine.getFallbackData(
          activeLang,
          'vocab',
          canonicalLevel,
          20
        );
        if (Array.isArray(fbItems) && fbItems.length > 0) {
          validCards = sanitizeOddCardDeck([...validCards, ...fbItems]);
        }
      } catch (err) {
        console.warn('[oddOneOutTaskFactory] FallbackDataEngine warning:', err);
      }
    }

    if (validCards.length < 4) {
      const defaults =
        activeLang === 'zh'
          ? [
              { term: '苹果', definition: 'Quả táo', partOfSpeech: 'Noun' },
              { term: '香蕉', definition: 'Quả chuối', partOfSpeech: 'Noun' },
              { term: '橙子', definition: 'Quả cam', partOfSpeech: 'Noun' },
              { term: '小猫', definition: 'Con mèo', partOfSpeech: 'Animal' }
            ]
          : [
              { term: 'Apple', definition: 'Quả táo', partOfSpeech: 'Noun' },
              { term: 'Banana', definition: 'Quả chuối', partOfSpeech: 'Noun' },
              { term: 'Orange', definition: 'Quả cam', partOfSpeech: 'Noun' },
              { term: 'Cat', definition: 'Con mèo', partOfSpeech: 'Animal' }
            ];
      validCards = sanitizeOddCardDeck([...validCards, ...defaults]);
    }
  }

  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray([...validCards])
    : [...validCards];
};

/**
 * Xây dựng câu hỏi cứu hộ song ngữ EN/ZH khi hàng đợi cạn đạn (cam kết 0% trả `null`).
 *
 * @param {'en' | 'zh'} safeLang
 * @param {any} rawLevel
 * @param {Record<string, any>} [cfg={}]
 * @param {string} [contextLabel='']
 * @param {(msg: string, type?: string) => void} [showToast]
 * @returns {OddOneOutQuestion}
 */
export const getRescuedOddQuestion = (
  safeLang,
  rawLevel,
  cfg = {},
  contextLabel = '',
  showToast = undefined
) => {
  const activeLang = toSafeLang(safeLang);
  const canonicalLevel = toCanonicalHarvestLevelKey(rawLevel, activeLang);

  if (contextLabel) {
    emitSystemLog(contextLabel, 'Kích hoạt Hard Fallback');
  }
  if (typeof showToast === 'function') {
    showToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
  }

  if (
    FallbackDataEngine &&
    typeof FallbackDataEngine.getGameReadyFallback === 'function'
  ) {
    try {
      const fbRaw = FallbackDataEngine.getGameReadyFallback(
        'oddoneout',
        activeLang,
        canonicalLevel,
        cfg
      );
      const normalizedFb = normalizeOddOneOutQuestion(
        fbRaw ? { ...fbRaw, isAiGenerated: false, _isRescued: true } : null
      );
      if (normalizedFb) {
        return { ...normalizedFb, isAiGenerated: false, _isRescued: true };
      }
    } catch (err) {
      console.warn('[oddOneOutTaskFactory] Rescue fallback warning:', err);
    }
  }

  return createHardEmergencyOddQuestion(activeLang);
};

/**
 * Đường ống nạp đạn thống nhất cho `QueueEngine` (Producer sạch Phương án A).
 * KHÔNG gọi `applyAntiStreak` tại đây — vị trí đáp án được cân bằng duy nhất
 * tại cổng Consumer `presentQuestion` trong `useOddOneOutLogic.js`.
 *
 * @param {OddOneOutTaskFactoryContext} ctx
 * @returns {Promise<OddOneOutQuestion>}
 */
export const fetchOddOneOutTask = async (ctx) => {
  const cfg = ctx.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(cfg.lang);
  const activeSource = cfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  const activeAiMode = Boolean(
    cfg.isAiMode || cfg.aiMode || activeSource === 'ai_pure'
  );
  const dataMode = cfg.dataMode === 'sentence' ? 'sentence' : 'vocab';

  // Chuẩn hóa Array Armor cho cả Level & Topic (Vá Phát hiện #15)
  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    activeLang
  );
  const activeLevelKey = toCanonicalHarvestLevelKey(
    pickedLevel || safeLevelString,
    activeLang
  );
  const safeTopicStr = String(pickedTopic || '').trim();
  const dynamicTimeoutMs = getOddOneOutTimeoutMs();

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp (Khóa Nguyên Tử Tầng 2)
  if (typeof pullRetryCardWithLock === 'function') {
    try {
      const pulledCard = pullRetryCardWithLock(
        'oddoneout',
        ctx.globalRetryBagRef?.current,
        activeLang
      );
      const normalizedRetry = normalizeOddOneOutQuestion(pulledCard);
      if (normalizedRetry) return normalizedRetry;
    } catch (err) {
      console.warn('[oddOneOutTaskFactory] RetryBag pull warning:', err);
    }
  }

  const isPureMode = activeSource === 'ai_pure';
  const currentApiKey = resolveActiveApiKey(cfg.apiKey);
  const canCallAi = activeAiMode && Boolean(currentApiKey);

  // 2. AI PURE MODE: Tự động sinh 4 từ (1 từ khác loại) qua ExamEngine (bọc runWithTimeout)
  if (
    isPureMode &&
    canCallAi &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: 'oddoneout_' + String(Date.now()),
        type: 'ioe_odd_one_out',
        lang: activeLang,
        level: activeLevelKey,
        topic: safeTopicStr,
        dataMode,
        mode: 'minigame'
      };
      const freshHistory = readFreshAiMemory();

      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        dynamicTimeoutMs,
        'AI OddOneOut Pure Timeout'
      );

      if (qData?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(qData._tokenUsage);
      }

      const rawContent = qData?.content;
      const isRescued = Boolean(
        qData?._isRescued ||
          qData?.isFallback ||
          rawContent?._isRescued ||
          rawContent?.origin?._isRescued
      );

      const normalizedPure = normalizeOddOneOutQuestion(
        rawContent
          ? {
              ...rawContent,
              isAiGenerated: !isRescued,
              _isRescued: isRescued
            }
          : null
      );

      if (normalizedPure) {
        pushTermToAiMemory(normalizedPure.words, ctx.historyQueueRef);

        if (typeof ctx.harvestSafe === 'function') {
          ctx.harvestSafe({
            rawLevel: activeLevelKey,
            safeLang: activeLang,
            data: buildOddOneOutHarvestPayload(normalizedPure, {
              safeLang: activeLang,
              safeLevelStr: activeLevelKey,
              safeTopicStr
            }),
            isRescued: normalizedPure._isRescued,
            isAiGenerated: normalizedPure.isAiGenerated
          });
        }

        if (
          ctx.isInitializingRef?.current &&
          ctx.isMountedRef?.current &&
          !ctx.hasExitedRef?.current &&
          typeof ctx.showToast === 'function'
        ) {
          ctx.showToast('Đang nạp đạn AI...', 'info');
        }

        return normalizedPure;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[oddOneOutTaskFactory] AI Pure Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề OddOneOut AI', err);
    }
  }

  // 2.5. HYBRID AI MODE (Thẻ cá nhân làm hạt giống + JIT Enrich sạch _tokenUsage)
  if (!isPureMode && activeAiMode && currentApiKey && AiFactoryEngine) {
    /** @type {Record<string, any> | null} */
    let poppedCard = null;
    try {
      if (!Array.isArray(ctx.deckRef.current) || ctx.deckRef.current.length === 0) {
        ctx.deckRef.current = buildInitialOddCardDeck(
          ctx.cardsRef?.current || [],
          activeLang,
          activeLevelKey,
          { notifyOnLowDeck: false }
        );
      }

      poppedCard = ctx.deckRef.current.shift() || null;
      if (poppedCard && poppedCard.term) {
        // [CƠ CHẾ JIT ENRICHMENT] Gọi đủ 7 tham số, bọc runWithTimeout & bóc sạch _tokenUsage (Phát hiện #10)
        if (
          !poppedCard.definition ||
          String(poppedCard.definition).trim() === ''
        ) {
          try {
            if (typeof fillCardWithAi === 'function') {
              /** @type {Record<string, any> | null} */
              const enriched = await runWithTimeout(
                fillCardWithAi(
                  poppedCard.term,
                  activeLang,
                  currentApiKey,
                  ['definition', 'pronunciation'],
                  'vocab',
                  [activeLevelKey],
                  poppedCard
                ),
                dynamicTimeoutMs,
                'JIT Enrich Timeout'
              );

              if (enriched && typeof enriched === 'object') {
                const { _tokenUsage, ...cleanEnriched } = enriched;
                if (_tokenUsage?.totalTokenCount) {
                  safeAddTotalTokens(_tokenUsage);
                }
                /** @type {Record<string, any>} */ 

                const updatedCard = {
                  ...poppedCard,
                  ...cleanEnriched,
                  is_enriched: true
                };
                poppedCard = updatedCard;

                // Cập nhật bất biến toàn bộ cardsRef (TUYỆT ĐỐI KHÔNG gửi mảng 1 thẻ & không dính _tokenUsage)
                const prevList = Array.isArray(ctx.cardsRef?.current)
                  ? ctx.cardsRef.current
                  : [];
                const targetNorm = normalizeOddWordKey(updatedCard.term);
                let foundMatch = false;
                const nextCards = prevList.map((item) => {
                  if (!item || typeof item !== 'object') return item;
                  const isSameId =
                    updatedCard.id !== undefined &&
                    item.id !== undefined &&
                    item.id === updatedCard.id;
                  const isSameTerm =
                    targetNorm !== '' &&
                    normalizeOddWordKey(item.term) === targetNorm;
                  if (isSameId || isSameTerm) {
                    foundMatch = true;
                    return { ...item, ...updatedCard };
                  }
                  return item;
                });

                if (
                  foundMatch &&
                  ctx.isMountedRef?.current &&
                  !ctx.hasExitedRef?.current &&
                  typeof ctx.onUpdateCardsRef?.current === 'function'
                ) {
                  ctx.cardsRef.current = nextCards;
                  ctx.onUpdateCardsRef.current(nextCards);
                }
              }
            }
          } catch (err) {
            console.warn(
              '[oddOneOutTaskFactory] JIT Enrich failed for Hybrid:',
              err
            );
            poppedCard = {
              ...poppedCard,
              definition: poppedCard.definition || 'Từ vựng ngẫu nhiên'
            };
          }
        }

        const historyPrompt =
          typeof AiFactoryEngine.getHistoryPrompt === 'function'
            ? AiFactoryEngine.getHistoryPrompt(ctx.historyQueueRef?.current || [])
            : '';
        const hybridPrompt =
          String(historyPrompt || '') +
          '\nCRITICAL REQUIREMENT: You MUST include the exact word/phrase "' +
          String(poppedCard.term) +
          '" (Meaning: ' +
          String(poppedCard.definition || 'Unknown') +
          ') as one of the 4 items in your array. It can be the odd one out, or one of the 3 similar items.';

        /** @type {Record<string, any> | null} */
        const parsedResult = await runWithTimeout(
          AiFactoryEngine.forgeMatrix(
            'odd_one_out',
            activeLevelKey,
            activeLang,
            currentApiKey,
            safeTopicStr,
            hybridPrompt,
            dataMode
          ),
          dynamicTimeoutMs,
          'AI Hybrid Timeout'
        );

        if (parsedResult?._tokenUsage?.totalTokenCount) {
          safeAddTotalTokens(parsedResult._tokenUsage);
        }

        const normalizedHybrid = normalizeOddOneOutQuestion(
          parsedResult
            ? {
                ...parsedResult,
                originCards: [poppedCard],
                isAiGenerated: !parsedResult._isRescued,
                _isRescued: Boolean(parsedResult._isRescued)
              }
            : null
        );

        if (normalizedHybrid) {
          pushTermToAiMemory(normalizedHybrid.words, ctx.historyQueueRef);

          if (typeof ctx.harvestSafe === 'function') {
            ctx.harvestSafe({
              rawLevel: activeLevelKey,
              safeLang: activeLang,
              data: buildOddOneOutHarvestPayload(normalizedHybrid, {
                safeLang: activeLang,
                safeLevelStr: activeLevelKey,
                safeTopicStr
              }),
              isRescued: normalizedHybrid._isRescued,
              isAiGenerated: normalizedHybrid.isAiGenerated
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

          return normalizedHybrid;
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[oddOneOutTaskFactory] Hybrid AI Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse OddOneOut Hybrid AI', err);
      if (poppedCard) {
        ctx.deckRef.current.unshift(poppedCard);
      }
    }
  }

  // 3. THẺ GỐC HOẶC KHO TỔNG OFFLINE (Khi không bật AI hoặc AI mất kết nối)
  if (GameAlgoEngine?.OddOneOutEngine?.offline_generate) {
    try {
      const cleanDeck = sanitizeOddCardDeck(ctx.cardsRef?.current || []).filter(
        (c) => typeof c.definition === 'string' && c.definition.trim() !== ''
      );
      const offlineResult = GameAlgoEngine.OddOneOutEngine.offline_generate(
        cleanDeck,
        activeLang
      );
      const normalizedOffline = normalizeOddOneOutQuestion(
        offlineResult
          ? { ...offlineResult, isAiGenerated: false, _isRescued: false }
          : null
      );
      if (normalizedOffline) {
        pushTermToAiMemory(normalizedOffline.words, ctx.historyQueueRef);
        return { ...normalizedOffline, isAiGenerated: false };
      }
    } catch (err) {
      console.warn('[oddOneOutTaskFactory] Offline engine warning:', err);
    }
  }

  // 4. CỨU HỘ KHẨN CẤP SONG NGỮ EN/ZH (CAM KẾT 0% TRẢ NULL)
  return getRescuedOddQuestion(activeLang, activeLevelKey, cfg);
};