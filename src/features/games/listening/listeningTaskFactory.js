// ============================================================================
// FILE 70b/144: src/features/games/listening/listeningTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Listening) — Đợt 4C-2 (Sóng 4 — Pure/Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:34 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ cho trò chơi Đôi Tai Vàng (Listening
//           Comprehension — 0 React Hook, 0 DOM, 0 export default thừa, sạch Knip):
//           1. Producer sạch Phương án A (0 lời gọi `applyAntiStreak` — nhường
//              trọn quyền trộn cân bằng cho 1 cổng Consumer duy nhất trong
//              `useListeningLogic.js`).
//           2. Điều phối đường ống 3 tầng trong `fetchListeningTask`:
//              - Tầng 1: Đánh chặn 30% Túi Nháp (`pullRetryCardWithLock('listening')`).
//              - Tầng 2: Quét API Key 4 tầng (`resolveActiveApiKey`), chuẩn hóa
//                Array Armor (`normalizeLevelAndTopic(..., activeLang)` — Phát
//                hiện #15), gọi `ExamEngine.hydrateQuestion` (`ioe_listening`)
//                bọc `runWithTimeout` + ép kiểu `Record<string, any> | null`,
//                cộng token an toàn (R05 = 0), ghi nhận `pushTermToAiMemory`
//                (60 ký tự đầu kịch bản) và thu hoạch đủ 12 cột Excel qua
//                `harvestSafe` (chặn tuyệt đối bản ghi cứu hộ `_isRescued`).
//              - Tầng 3: Fallback song ngữ bất tử EN/ZH (`getDefaultFallbackListening`,
//                cam kết 0% trả về `null`).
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
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  toSafeLang,
  normalizeListeningQuestion,
  getDefaultFallbackListening,
  buildListeningHarvestPayload
} from './listeningUtils.js';

/**
 * @typedef {import('./listeningUtils.js').ListeningQuestion} ListeningQuestion
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   globalRetryBagRef: { current: Record<string, any> | null },
 *   historyQueueRef?: { current: string[] } | null,
 *   fallbackIndexRef?: { current: number } | null,
 *   isInitializingRef?: { current: boolean } | null,
 *   aiGeneratedCountRef?: { current: number } | null,
 *   showToast?: ((msg: string, type?: string) => void) | null,
 *   harvestSafe?: ((params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean) | null
 * }} ListeningTaskFactoryContext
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
 * Cộng dồn token AI an toàn qua `Utils.safeLocalStorageSet` (0 Radar R05, chống NaN).
 *
 * @param {any} usageOrCount
 */
const safeAddTotalTokens = (usageOrCount) => {
  const delta =
    typeof usageOrCount === 'number'
      ? usageOrCount
      : Number(usageOrCount?.totalTokenCount);
  if (!Number.isFinite(delta) || delta <= 0) return;

  try {
    const rawPrev =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsedPrev = parseInt(String(rawPrev || '0'), 10);
    const prevSafe =
      Number.isFinite(parsedPrev) && parsedPrev >= 0 ? parsedPrev : 0;
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(
        'fc_total_tokens',
        String(prevSafe + Math.round(delta))
      );
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

// ============================================================================
// ĐƯỜNG ỐNG NẠP ĐẠN BẤT ĐỒNG BỘ DUY NHẤT (`fetchListeningTask` — PRODUCER SẠCH)
// ============================================================================

/**
 * Tải & chế biến 1 kịch bản nghe hiểu hoàn chỉnh cho `QueueEngine`.
 * Cam kết luôn trả về 1 `ListeningQuestion` hợp lệ (0% `null`).
 *
 * @param {ListeningTaskFactoryContext} ctx
 * @returns {Promise<ListeningQuestion>}
 */
export const fetchListeningTask = async (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp bằng khóa nguyên tử ('listening')
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx?.globalRetryBagRef?.current
    ) {
      const pulledCard = pullRetryCardWithLock(
        'listening',
        ctx.globalRetryBagRef.current,
        activeLang
      );
      const validPulled = normalizeListeningQuestion(
        pulledCard,
        Boolean(pulledCard?.isAiGenerated)
      );
      if (validPulled) {
        return validPulled;
      }
    }
  } catch (err) {
    console.warn('[listeningTaskFactory] RetryBag pull warning:', err);
  }

  // 2. Quét API Key 4 tầng (props/state -> fc_gemini_api_key -> fc_paid_apikey -> pool)
  const currentApiKey = resolveActiveApiKey(curCfg.apiKey);

  if (currentApiKey && typeof ExamEngine?.hydrateQuestion === 'function') {
    try {
      // Chuẩn hóa Array Armor cho Level & Topic (Phát hiện #15)
      const { pickedLevel, pickedTopic, safeLevelString } =
        normalizeLevelAndTopic(
          curCfg.level ?? curCfg.safeLevelString,
          curCfg.topic,
          activeLang
        );
      const activeLevelStr = pickedLevel || safeLevelString;
      const canonicalLevel = toCanonicalHarvestLevelKey(
        activeLevelStr,
        activeLang
      );
      const safeTopicStr = String(pickedTopic || '').trim();

      const meta = {
        id: 'listening_' + String(Date.now()),
        type: 'ioe_listening',
        level: activeLevelStr,
        topic: safeTopicStr,
        dataMode: 'vocab',
        mode: 'minigame',
        lang: activeLang
      };

      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const dynamicTimeoutMs = Math.max(15000, Math.round(loadingTime * 1000));
      const freshHistory = readFreshAiMemory();

      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        dynamicTimeoutMs,
        'Timeout tải kịch bản Listening AI'
      );

      if (qData?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(qData._tokenUsage);
      }

      if (qData && qData.content && typeof qData.content === 'object') {
        const parsed = qData.content;
        const isRescued = Boolean(
          qData._isRescued || parsed._isRescued || qData.isFallback
        );

        const result = normalizeListeningQuestion(
          {
            audioScript: parsed.audioScript,
            term: parsed.question || parsed.term,
            options: parsed.options,
            explanation: parsed.explanation,
            isAiGenerated: !isRescued,
            _isRescued: isRescued,
            topic: safeTopicStr
          },
          !isRescued
        );

        if (result) {
          // Đồng bộ trí nhớ chống lặp 400 từ (60 ký tự đầu của kịch bản nghe)
          if (result.audioScript) {
            pushTermToAiMemory(
              result.audioScript.substring(0, 60),
              ctx?.historyQueueRef || null
            );
          }

          // Thu hoạch AI chuẩn 2 tham số & 12 cột Excel qua harvestSafe (chặn _isRescued)
          if (
            typeof ctx?.harvestSafe === 'function' &&
            result.isAiGenerated &&
            !result._isRescued
          ) {
            const harvestData = buildListeningHarvestPayload(result, {
              safeLang: activeLang,
              level: canonicalLevel,
              topic: safeTopicStr
            });
            if (harvestData) {
              ctx.harvestSafe({
                rawLevel: canonicalLevel,
                safeLang: activeLang,
                data: harvestData,
                isRescued: result._isRescued,
                isAiGenerated: result.isAiGenerated
              });
            }
          }

          if (ctx?.isInitializingRef?.current && ctx?.aiGeneratedCountRef) {
            ctx.aiGeneratedCountRef.current += 1;
            if (typeof ctx.showToast === 'function') {
              ctx.showToast(
                'Đã nạp xong kịch bản ' +
                  String(ctx.aiGeneratedCountRef.current) +
                  '...',
                'success'
              );
            }
          }

          return result;
        }
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : String(err || 'Unknown error');
      console.warn('[listeningTaskFactory] AI Listening Fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề Listening AI', err);
    }
  }

  // 3. Fallback khẩn cấp song ngữ EN/ZH bất tử (0% null)
  return getDefaultFallbackListening(curCfg, ctx?.fallbackIndexRef || null);
};