// ============================================================================
// FILE: src/services/geminiApi.js
// NGUỒN GỐC: Tầng 2 - Block 2.1c (Gemini API Service — Sóng 3C Facade)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 22:35 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng + Động cơ lõi gọi mạng `executeGeminiRequest` và
//           `callGeminiApi`, lắp ráp trọn vẹn 4 mô-đun con trong
//           `src/services/gemini/`:
//           1. `apiLockQueue.js`: Priority Mutex Lock 2 mức, Án phạt/Cầu dao,
//              Kho Key (Free Pool tách bạch Paid Key) & Model Cascade.
//           2. `rpdTracker.js`: Bộ đếm RPD Ma trận 2 chiều.
//           3. `proxyFetch.js`: 7 tầng Proxy Timeout 8s & Radar `pingGeminiKey`.
//           4. `cardPrompts.js`: Dynamic Schema SmartFill, Distractors & Grammar.
//           Nâng cấp Ver 2.1 (Diệt xung đột khóa oan kho Key & Request Thây ma):
//           - Khi 1 Key gặp 429 RPM: chỉ phạt riêng Key đó (5 phút) và lập tức
//             xoay sang Key khỏe kế tiếp; CHỈ kích hoạt `triggerGlobalPause(15s)`
//             khi toàn bộ Key khả dụng đều bị chặn/dính RPM (0 khóa oan 5-6 Key).
//           - Khóa trần tổng `requestDeadline` cho mọi yêu cầu (diệt bão 8 models
//             x N keys ôm cứng khóa đơn luồng `withApiLock`).
//           - Giới hạn tối đa `MAX_TRANSIENT_ERRORS_PER_KEY = 3` (503/500/mạng)
//             trên mỗi Key để xoay sang Key khỏe nhanh hơn.
//           - Thay `setTimeout` trần ở `postDelay` bằng `cancellableAbortableDelay`
//             nhả khóa 0ms khi người chơi thoát game.
//           - Bảo toàn 100% hợp đồng Exports & tương thích ngược Suite A Vitest.
// ============================================================================

import { STORAGE_KEYS } from '../config/constants.js';
import { safeLocalStorageSet } from '../utils/helpers.js';
import {
  safeStorageGet,
  createAbortError,
  createRequestTimeoutError,
  cancellableAbortableDelay,
  isInvalidApiKeyError,
  withApiLock,
  getPersistentCooldowns,
  setKeyCooldown,
  cleanExpiredCooldowns,
  isGlobalPaused,
  triggerGlobalPause,
  getCooldown429Ms,
  getConfiguredTimeoutMs,
  getConfiguredDelayMs,
  resolveEffectiveKeyPool,
  resolveCascadeModels
} from './gemini/apiLockQueue.js';
import { RPDTracker } from './gemini/rpdTracker.js';
import { fetchWithFallback, pingGeminiKey } from './gemini/proxyFetch.js';
import {
  executeFillCardWithAi,
  executeFetchAiDistractors,
  executeFetchAiDistractorsBatch,
  executeExplainSentenceGrammar
} from './gemini/cardPrompts.js';

/**
 * Số lỗi máy chủ tạm thời (503/500/mạng) tối đa trên 1 Key trước khi xoay sang Key khỏe kế tiếp.
 */
const MAX_TRANSIENT_ERRORS_PER_KEY = 3;

/**
 * @typedef {Object} GeminiRequestOptions
 * @property {'high' | 'background'} [priority='high']
 * @property {AbortSignal | null} [signal=null]
 * @property {number | null} [timeoutMs=null]
 * @property {boolean} [skipRetryOnTimeout=false]
 * @property {boolean} [skipPostDelay=false]
 */

// Re-export nguyên vẹn toàn bộ API từ các mô-đun con (Zero Breaking Changes)
export {
  withApiLock,
  getPersistentCooldowns,
  setKeyCooldown,
  cleanExpiredCooldowns,
  isGlobalPaused,
  triggerGlobalPause,
  getCooldown429Ms,
  RPDTracker,
  fetchWithFallback,
  pingGeminiKey
};

// ============================================================================
// 1. ĐỘNG CƠ LÕI GỌI MẠNG GEMINI (HỢP NHẤT DRY: FREE POOL -> PAID FALLBACK)
// - Hỗ trợ Priority Mutex Lock 2 mức, Tổng đồng hồ trần `requestDeadline` bấm
//   giờ sau khi giành khóa, xoay Key khỏe tức thì khi 1 Key dính RPM, giới hạn
//   3 lỗi tạm thời/Key và `skipPostDelay`.
// ============================================================================
/**
 * Thực thi 1 request Gemini hoàn chỉnh qua Hàng đợi Ưu tiên 2 mức & Key/Model Cascade
 * @param {Record<string, any>} payload
 * @param {string | null} [apiKeyOverride=null]
 * @param {string} [contextTag='API']
 * @param {GeminiRequestOptions | null} [requestOptions=null]
 * @returns {Promise<{ data: any, text: string, tokenMetadata: any, usedModelId: string, usedApiKey: string }>}
 */
const executeGeminiRequest = async (
  payload,
  apiKeyOverride = null,
  contextTag = 'API',
  requestOptions = null
) => {
  const opts =
    requestOptions && typeof requestOptions === 'object' ? requestOptions : {};
  const priority = opts.priority === 'background' ? 'background' : 'high';
  const hasExplicitSignal = Boolean(opts.signal);
  /** @type {AbortSignal | null} */
  const effectiveSignal = hasExplicitSignal
    ? opts.signal || null
    : typeof window !== 'undefined' && window.__currentGameAbortController
      ? window.__currentGameAbortController.signal
      : null;

  const hasCustomTimeout =
    typeof opts.timeoutMs === 'number' &&
    Number.isFinite(opts.timeoutMs) &&
    opts.timeoutMs > 0;
  const skipRetryOnTimeout = Boolean(
    opts.skipRetryOnTimeout || hasCustomTimeout
  );
  const skipPostDelay = Boolean(opts.skipPostDelay);

  return withApiLock(
    async () => {
      if (effectiveSignal && effectiveSignal.aborted) {
        throw createAbortError();
      }

      if (isGlobalPaused()) {
        throw new Error(
          '[GLOBAL_PAUSE] Mạng đang tạm nghỉ 15s để chống bộ lọc IP Spam.'
        );
      }

      const { freeKeys, paidKey } = resolveEffectiveKeyPool(apiKeyOverride);
      const freeCount = freeKeys.length;
      if (freeCount === 0 && !paidKey) {
        throw new Error('Chưa nhập API Key (Vui lòng cấu hình trong Settings)');
      }

      // Tổng đồng hồ trần CHỈ bắt đầu bấm giờ SAU KHI giành được khóa withApiLock
      // Áp trần tổng cho cả request thường lẫn custom timeout (diệt bão 8 models x N keys)
      const configuredTimeoutMs = getConfiguredTimeoutMs();
      const totalTimeoutMs = hasCustomTimeout
        ? Number(opts.timeoutMs)
        : configuredTimeoutMs;
      const requestDeadline = Date.now() + totalTimeoutMs;

      const rawPointer = parseInt(safeStorageGet('fc_key_pointer', '0'), 10);
      const safePointer =
        Number.isFinite(rawPointer) && rawPointer >= 0 && freeCount > 0
          ? rawPointer % freeCount
          : 0;

      const isAuto = safeStorageGet('fc_is_auto_cascade', 'true') !== 'false';
      const isPremium = safeStorageGet('fc_is_premium_key', 'false') === 'true';
      const cascadeModels = resolveCascadeModels();

      // Xây dựng danh sách ứng viên: xoay tròn Free Keys trước, Paid Key ở cuối tuyệt đối
      /** @type {Array<{ key: string, isPaid: boolean, freeIndex: number }>} */
      const keyCandidates = [];
      for (let i = 0; i < freeCount; i++) {
        const idx = (safePointer + i) % freeCount;
        keyCandidates.push({
          key: freeKeys[idx],
          isPaid: false,
          freeIndex: idx
        });
      }
      if (paidKey) {
        keyCandidates.push({ key: paidKey, isPaid: true, freeIndex: -1 });
      }

      /** @type {any} */
      let finalData = null;
      /** @type {string | null} */
      let usedModelId = null;
      /** @type {string | null} */
      let usedApiKey = null;
      let usedIsPaid = false;
      /** @type {any} */
      let lastError = null;
      let shortestWaitMs = Infinity;
      let rpmHitKeysCount = 0;
      let attemptedKeysCount = 0;
      let fatalBadRequest = false;
      let fatalTimeout = false;

      // Cho phép tự chờ tối đa 1 nhịp cooldown xoay vòng ngắn <= 5500ms
      for (let cooldownAttempt = 0; cooldownAttempt <= 1; cooldownAttempt++) {
        if (effectiveSignal && effectiveSignal.aborted) {
          throw createAbortError();
        }
        if (requestDeadline - Date.now() <= 0) {
          fatalTimeout = true;
          lastError = createRequestTimeoutError(totalTimeoutMs);
          break;
        }

        shortestWaitMs = Infinity;
        rpmHitKeysCount = 0;
        attemptedKeysCount = 0;
        cleanExpiredCooldowns();
        const activeCooldowns = getPersistentCooldowns();

        for (const candidate of keyCandidates) {
          if (effectiveSignal && effectiveSignal.aborted) {
            throw createAbortError();
          }
          if (requestDeadline - Date.now() <= 0) {
            fatalTimeout = true;
            lastError = createRequestTimeoutError(totalTimeoutMs);
            break;
          }

          const cleanK = candidate.key;
          if (!cleanK || cleanK.length < 10) continue;

          const cdData = activeCooldowns[cleanK];
          const cooldownUntil = cdData ? cdData.expireAt : 0;
          const waitMs = cooldownUntil - Date.now();

          if (waitMs > 0) {
            if (waitMs < shortestWaitMs) shortestWaitMs = waitMs;
            continue;
          }

          attemptedKeysCount += 1;
          const effectiveIsPremium = isPremium || candidate.isPaid;
          const modelsToTry = isAuto ? cascadeModels : [cascadeModels[0]];
          let transientErrorsOnKey = 0;

          for (const model of modelsToTry) {
            if (effectiveSignal && effectiveSignal.aborted) {
              throw createAbortError();
            }

            const attemptTimeoutMs = requestDeadline - Date.now();
            if (attemptTimeoutMs <= 0) {
              fatalTimeout = true;
              lastError = createRequestTimeoutError(totalTimeoutMs);
              break;
            }

            const currentRpd =
              Number(RPDTracker.getUsage(cleanK, model.id)) || 0;
            if (!effectiveIsPremium && currentRpd >= model.rpdLimit) {
              lastError = new Error(
                `[Cạn Quota] Mô hình ${model.id} của Key ...${cleanK.slice(-4)}`
              );
              continue;
            }

            const controller = new AbortController();
            const onAbort = () => controller.abort();
            let isTimedOut = false;
            /** @type {ReturnType<typeof setTimeout> | null} */
            let timeoutId = null;

            if (effectiveSignal) {
              if (effectiveSignal.aborted) {
                throw createAbortError();
              }
              effectiveSignal.addEventListener('abort', onAbort, {
                once: true
              });
            }

            try {
              timeoutId = setTimeout(() => {
                isTimedOut = true;
                controller.abort();
              }, Math.max(1, attemptTimeoutMs));

              const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                  model.id
                )}:generateContent?key=${encodeURIComponent(cleanK)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                  signal: controller.signal
                }
              );

              // Đọc thân phản hồi JSON TRƯỚC khi phân nhánh để bảo toàn logic chống Spam 429
              const contentType = (
                res.headers.get('content-type') || ''
              ).toLowerCase();
              /** @type {any} */
              let data = null;
              try {
                data = await res.json();
              } catch {
                data = null;
              }

              if (!res.ok || data?.error) {
                const errObj = data?.error || {};
                const errCode = errObj.code || res.status;
                const errStatus = String(errObj.status || '').toUpperCase();
                const errMsg = String(errObj.message || '');
                const msgLower = errMsg.toLowerCase();

                // 1. Nhánh 429 / Cạn Quota / Spam RPM
                // [Ver 2.1] 1 Key dính RPM chỉ phạt riêng Key đó và xoay ngay sang Key khỏe kế tiếp
                if (
                  res.status === 429 ||
                  errCode === 429 ||
                  errStatus === 'RESOURCE_EXHAUSTED' ||
                  msgLower.includes('quota') ||
                  msgLower.includes('rate limit')
                ) {
                  if (
                    msgLower.includes('per minute') ||
                    msgLower.includes('rate limit') ||
                    msgLower.includes('load balancer') ||
                    msgLower.includes('rpm')
                  ) {
                    setKeyCooldown(cleanK, 5 * 60 * 1000);
                    rpmHitKeysCount += 1;
                    lastError = new Error(
                      `[GLOBAL_PAUSE] [Spam 429] Key ...${cleanK.slice(
                        -4
                      )} gọi quá nhanh (RPM).`
                    );
                    // Chỉ break vòng modelsToTry của riêng Key này để xoay sang Key khỏe tiếp theo
                    break;
                  } else {
                    if (!effectiveIsPremium) {
                      RPDTracker.markExhausted(
                        cleanK,
                        model.id,
                        model.rpdLimit
                      );
                    }
                    lastError = new Error(`429: Cạn Quota mô hình ${model.id}`);
                    continue;
                  }
                }

                // 2. Nhánh 404 (Model không tồn tại / đã ngừng hỗ trợ)
                if (
                  res.status === 404 ||
                  errCode === 404 ||
                  errStatus === 'NOT_FOUND'
                ) {
                  lastError = new Error(
                    `404: Mô hình ${model.id} không khả dụng.`
                  );
                  continue;
                }

                // 3. Nhánh 503 / 500 (Quá tải máy chủ Google)
                // Giới hạn tối đa 3 lần lỗi tạm thời trên 1 Key để xoay sang Key tiếp theo nhanh hơn
                if (
                  res.status === 503 ||
                  res.status === 500 ||
                  errCode === 503 ||
                  errCode === 500 ||
                  msgLower.includes('overloaded') ||
                  msgLower.includes('unavailable')
                ) {
                  transientErrorsOnKey += 1;
                  lastError = new Error(
                    `${errCode}: Nghẽn mô hình ${model.id}`
                  );
                  if (transientErrorsOnKey >= MAX_TRANSIENT_ERRORS_PER_KEY) {
                    break;
                  }
                  continue;
                }

                // 4. Nhánh 403 (API Key bị vô hiệu hóa / sai quyền)
                if (
                  res.status === 403 ||
                  errCode === 403 ||
                  msgLower.includes('unregistered') ||
                  msgLower.includes('permission')
                ) {
                  setKeyCooldown(cleanK, 24 * 60 * 60 * 1000);
                  lastError = new Error(
                    `403: Key ...${cleanK.slice(-4)} bị vô hiệu hóa.`
                  );
                  break;
                }

                // 5. Nhánh 400 — Phân tách rõ API_KEY_INVALID vs Bad Request cú pháp
                if (res.status === 400 || errCode === 400) {
                  if (isInvalidApiKeyError(errObj, msgLower)) {
                    setKeyCooldown(cleanK, 24 * 60 * 60 * 1000);
                    lastError = new Error(
                      `400: Key ...${cleanK.slice(-4)} không hợp lệ.`
                    );
                    break;
                  }
                  fatalBadRequest = true;
                  lastError = new Error(
                    `400: Lỗi cú pháp - ${errMsg || 'Bad Request'}`
                  );
                  break;
                }

                // 6. Các lỗi HTTP không phải JSON hoặc lỗi khác
                if (!data && !contentType.includes('application/json')) {
                  throw new Error(
                    `HTTP ${res.status}: Lỗi mạng không xác định (Non-JSON)`
                  );
                }
                throw new Error(
                  errMsg || `HTTP ${res.status}: Lỗi phản hồi từ Gemini API`
                );
              }

              if (!data?.candidates?.[0]?.content?.parts?.[0]?.text) {
                throw new Error('AI không trả về nội dung (Response rỗng)');
              }

              finalData = data;
              usedModelId = model.id;
              usedApiKey = cleanK;
              usedIsPaid = candidate.isPaid;

              if (!candidate.isPaid && freeCount > 0) {
                safeLocalStorageSet(
                  'fc_key_pointer',
                  String((candidate.freeIndex + 1) % freeCount)
                );
              }
              break;
            } catch (e) {
              if (isTimedOut) {
                const timeoutErr = createRequestTimeoutError(totalTimeoutMs);
                if (skipRetryOnTimeout || requestDeadline - Date.now() <= 0) {
                  fatalTimeout = true;
                  lastError = timeoutErr;
                  break;
                }
                throw timeoutErr;
              }
              const errName =
                e && typeof e === 'object' && 'name' in e ? String(e.name) : '';
              const errMsg = e instanceof Error ? e.message : String(e || '');
              if (
                (effectiveSignal && effectiveSignal.aborted) ||
                errName === 'AbortError' ||
                errMsg.includes('Người dùng đã hủy')
              ) {
                throw e;
              }
              transientErrorsOnKey += 1;
              lastError = e;
              if (transientErrorsOnKey >= MAX_TRANSIENT_ERRORS_PER_KEY) {
                break;
              }
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
              if (effectiveSignal) {
                effectiveSignal.removeEventListener('abort', onAbort);
              }
            }
          }

          if (finalData || fatalBadRequest || fatalTimeout) {
            break;
          }
        }

        if (finalData || fatalBadRequest || fatalTimeout) {
          break;
        }

        // [Ver 2.1] Chỉ bật cầu dao GLOBAL_PAUSE (15s) khi toàn bộ Key khả dụng
        // đã thử trong lượt này đều bị dính RPM và không có Key khỏe nào cứu được
        const allAttemptedHitRpm =
          rpmHitKeysCount > 0 && rpmHitKeysCount >= attemptedKeysCount;
        if (allAttemptedHitRpm) {
          triggerGlobalPause(15000);
          break;
        }

        // Tự chờ ngắn khi cả kho Key chỉ đang bị cooldown xoay vòng ngắn <= 5.5s
        const canWaitShortCooldown =
          cooldownAttempt === 0 &&
          shortestWaitMs > 0 &&
          shortestWaitMs <= 5500 &&
          requestDeadline - Date.now() > shortestWaitMs + 1500;

        if (canWaitShortCooldown) {
          await cancellableAbortableDelay(shortestWaitMs + 60, effectiveSignal);
          continue;
        }

        break;
      }

      if (!finalData || !usedApiKey || !usedModelId) {
        if (fatalTimeout && lastError) {
          throw lastError;
        }
        const hitGlobalRpmPause =
          rpmHitKeysCount > 0 && rpmHitKeysCount >= attemptedKeysCount;
        if (
          shortestWaitMs !== Infinity &&
          shortestWaitMs > 0 &&
          !hitGlobalRpmPause &&
          !fatalBadRequest
        ) {
          throw new Error(
            `[API_COOLDOWN] ${contextTag}: Toàn bộ kho Key đang đóng băng. Thử lại sau ${Math.ceil(
              shortestWaitMs / 60000
            )} phút.`
          );
        }
        if (lastError) throw lastError;
        throw new Error('Không có Key & Mô hình AI nào khả dụng.');
      }

      RPDTracker.incrementUsage(usedApiKey, usedModelId);

      // Cooldown xoay vòng nhẹ giữa nhiều Free Keys (2500ms) để phân bổ đều tải
      if (!usedIsPaid && freeCount > 1) {
        setKeyCooldown(usedApiKey, 2500);
      }

      // Tuyệt đối KHÔNG ghi đè Paid Key lên slot API Key chính `fc_gemini_api_key`
      if (!usedIsPaid) {
        const activeStorageKey = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
        if (usedApiKey !== safeStorageGet(activeStorageKey, '')) {
          safeLocalStorageSet(activeStorageKey, usedApiKey);
        }
      }

      // Bỏ qua ngủ cứng trong khóa khi caller tự quản lý nhịp (Worker làm giàu / AiFactory)
      // Nếu có ngủ postDelay, hỗ trợ hủy tức thì 0ms theo effectiveSignal khi user thoát game
      if (!skipPostDelay) {
        const delayMs = getConfiguredDelayMs();
        if (delayMs > 0) {
          await cancellableAbortableDelay(delayMs, effectiveSignal);
        }
      }

      return {
        data: finalData,
        text: finalData.candidates[0].content.parts[0].text,
        tokenMetadata: finalData.usageMetadata || null,
        usedModelId,
        usedApiKey
      };
    },
    { priority, signal: effectiveSignal }
  );
};

// ============================================================================
// 2. GỌI API GEMINI VẠN NĂNG (HỖ TRỢ ĐẦY ĐỦ OPTIONS & ĐỒNG BỘ _tokenUsage)
// ============================================================================
/**
 * Gọi Gemini API với prompt, JSON Schema và tùy chọn nâng cao
 * @param {string} prompt
 * @param {Record<string, any> | null} [schema=null]
 * @param {string | null} [apiKeyOverride=null]
 * @param {Record<string, any> | null} [options=null]
 * @returns {Promise<{ text: string, tokenMetadata: any, _tokenUsage: any }>}
 */
export const callGeminiApi = async (
  prompt,
  schema = null,
  apiKeyOverride = null,
  options = null
) => {
  /** @type {Record<string, any>} */
  const payload = { contents: [{ parts: [{ text: prompt }] }] };
  /** @type {Record<string, any>} */
  const genConfig = {};
  /** @type {GeminiRequestOptions | null} */
  let requestOptions = null;

  if (schema) {
    genConfig.responseMimeType = 'application/json';
    genConfig.responseSchema = schema;
  }

  if (options && typeof options === 'object') {
    if (options.systemInstruction) {
      payload.systemInstruction =
        typeof options.systemInstruction === 'string'
          ? { parts: [{ text: options.systemInstruction }] }
          : options.systemInstruction;
    }
    if (
      options.generationConfig &&
      typeof options.generationConfig === 'object'
    ) {
      Object.assign(genConfig, options.generationConfig);
    }
    if (typeof options.temperature === 'number') {
      genConfig.temperature = options.temperature;
    }
    if (typeof options.maxOutputTokens === 'number') {
      genConfig.maxOutputTokens = options.maxOutputTokens;
    }

    if (
      options.priority !== undefined ||
      options.signal !== undefined ||
      options.timeoutMs !== undefined ||
      options.skipRetryOnTimeout !== undefined ||
      options.skipPostDelay !== undefined
    ) {
      requestOptions = {
        priority: options.priority,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        skipRetryOnTimeout: options.skipRetryOnTimeout,
        skipPostDelay: options.skipPostDelay
      };
    }
  }

  if (Object.keys(genConfig).length > 0) {
    payload.generationConfig = genConfig;
  }

  const { text, tokenMetadata } = await executeGeminiRequest(
    payload,
    apiKeyOverride,
    'CallAPI',
    requestOptions
  );
  // Trả về đồng thời `tokenMetadata` và `_tokenUsage` để khớp 100% mọi caller
  return { text, tokenMetadata, _tokenUsage: tokenMetadata };
};

// ============================================================================
// 3. CÁC CỔNG NGHIỆP VỤ AI ỦY QUYỀN SANG `src/services/gemini/cardPrompts.js`
// ============================================================================

/**
 * Làm giàu thẻ tự động với Dynamic Schema & Ma trận Thị giác Song ngữ Anh–Trung
 * @param {string} term
 * @param {string} lang
 * @param {string | null} apiKey
 * @param {string[] | null} [targetFields=null]
 * @param {string} [dataMode='vocab']
 * @param {string[] | string} [levelContext=[]]
 * @param {Record<string, any> | null} [existingData=null]
 * @param {GeminiRequestOptions | null} [requestOptions=null]
 * @returns {Promise<Record<string, any>>}
 */
export const fillCardWithAi = (
  term,
  lang,
  apiKey,
  targetFields = null,
  dataMode = 'vocab',
  levelContext = [],
  existingData = null,
  requestOptions = null
) =>
  executeFillCardWithAi(
    executeGeminiRequest,
    term,
    lang,
    apiKey,
    targetFields,
    dataMode,
    levelContext,
    existingData,
    requestOptions
  );

/**
 * Sinh 3 đáp án nhiễu cho Trắc Nghiệm (giữ tương thích ngược kiểu Array + _tokenUsage)
 * @param {string} baseText
 * @param {string} targetText
 * @returns {Promise<any[]>}
 */
export const fetchAiDistractors = (baseText, targetText) =>
  executeFetchAiDistractors(callGeminiApi, baseText, targetText);

/**
 * Sinh hàng loạt đáp án nhiễu cho Nối Ô (giữ tương thích ngược kiểu Array + _tokenUsage)
 * @param {Array<{ term?: string, definition?: string }>} items
 * @param {string} lang
 * @returns {Promise<any[]>}
 */
export const fetchAiDistractorsBatch = (items, lang) =>
  executeFetchAiDistractorsBatch(callGeminiApi, items, lang);

/**
 * Giải thích cấu trúc ngữ pháp của 1 câu văn bằng Tiếng Việt
 * @param {string} sentence
 * @param {string} lang
 * @param {string | null} apiKey
 * @param {GeminiRequestOptions | null} [requestOptions=null]
 * @returns {Promise<{ text: string, _tokenUsage: any }>}
 */
export const explainSentenceGrammar = (
  sentence,
  lang,
  apiKey,
  requestOptions = null
) =>
  executeExplainSentenceGrammar(
    callGeminiApi,
    sentence,
    lang,
    apiKey,
    requestOptions
  );

// ============================================================================
// 4. HỢP NHẤT FACADE SERVICE & CẦU NỐI TƯƠNG THÍCH NGƯỢC
// ============================================================================
export const GeminiApiService = {
  withApiLock,
  getPersistentCooldowns,
  setKeyCooldown,
  cleanExpiredCooldowns,
  isGlobalPaused,
  triggerGlobalPause,
  getCooldown429Ms,
  RPDTracker,
  fetchWithFallback,
  pingGeminiKey,
  callGeminiApi,
  fillCardWithAi,
  fetchAiDistractors,
  fetchAiDistractorsBatch,
  explainSentenceGrammar
};

if (typeof window !== 'undefined') {
  window.GeminiApiService = GeminiApiService;
  window.RPDTracker = RPDTracker;
  window.Utils = Object.assign(window.Utils || {}, GeminiApiService);
}

export default GeminiApiService;