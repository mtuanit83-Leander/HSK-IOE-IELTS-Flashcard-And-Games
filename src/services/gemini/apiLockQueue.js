// ============================================================================
// FILE 14b/100: src/services/gemini/apiLockQueue.js
// NGUỒN GỐC: Tầng 2 - Tách từ src/services/geminiApi.js (Ver 1.3)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:35 (GMT+7)
// NHIỆM VỤ: Quản lý Hàng đợi Mutex Ưu tiên 2 mức (`withApiLock`: 'high' >
//           'background', đơn luồng `maxConcurrent === 1`, rút hàng 0ms theo
//           AbortSignal), Hệ thống Án phạt API Key & Cầu dao Toàn cục
//           (`GLOBAL_PAUSE`), Tách bạch Kho Key (`freeKeys` vs `paidKey`),
//           Danh sách Model Cascade động và các tiện ích phòng thủ Storage,
//           AbortError, RequestTimeout & Cancellable Delay (0/0/0/0 Radar & 0 tsc).
// ============================================================================

import { STORAGE_KEYS, AI_MODELS } from '../../config/constants.js';
import { safeJsonParse, safeLocalStorageSet } from '../../utils/helpers.js';

// ============================================================================
// 1. CÁC HÀM PHÒNG THỦ STORAGE, CHUẨN HÓA KEY, LỖI HỦY, TIMEOUT & DELAY
// ============================================================================

/**
 * Đọc localStorage an toàn (không crash ở Safari ẩn danh / SSR / Vitest)
 * @param {string} key
 * @param {string} [fallback='']
 * @returns {string}
 */
export const safeStorageGet = (key, fallback = '') => {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const val = localStorage.getItem(key);
    return val !== null && val !== undefined ? val : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Làm sạch chuỗi API Key (loại bỏ dấu nháy, khoảng trắng; giữ nguyên dấu '.' cho Key AQ.*)
 * @param {any} rawKey
 * @returns {string}
 */
export const cleanApiKey = (rawKey) => {
  if (typeof rawKey !== 'string') return '';
  return rawKey.replace(/["'\s]/g, '').trim();
};

/**
 * Tạo lỗi AbortError chuẩn tương thích cả Trình duyệt lẫn jsdom/Vitest
 * @param {string} [message='Người dùng đã hủy thao tác']
 * @returns {Error}
 */
export const createAbortError = (message = 'Người dùng đã hủy thao tác') => {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
};

/**
 * Tạo lỗi quá hạn trần mạng chuẩn có mã `REQUEST_TIMEOUT` (F3)
 * @param {number} timeoutMs
 * @returns {Error & { code?: string, isTimeout?: boolean }}
 */
export const createRequestTimeoutError = (timeoutMs) => {
  /** @type {Error & { code?: string, isTimeout?: boolean }} */
  const err = new Error(
    `Hết thời gian chờ ${Math.round(timeoutMs / 1000)}s (Bị treo ở tầng Network).`
  );
  err.code = 'REQUEST_TIMEOUT';
  err.isTimeout = true;
  return err;
};

/**
 * Hàm ngủ ngắn có thể hủy tức thì `0ms` theo AbortSignal (không rò rỉ listener)
 * @param {number} ms
 * @param {AbortSignal | null} [signal=null]
 * @returns {Promise<void>}
 */
export const cancellableAbortableDelay = (ms, signal = null) => {
  if (signal && signal.aborted) {
    return Promise.reject(createAbortError());
  }
  if (!Number.isFinite(ms) || ms <= 0) {
    return Promise.resolve(undefined);
  }
  return /** @type {Promise<void>} */ (
    new Promise((resolve, reject) => {
      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timerId = null;

      const cleanup = () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(createAbortError());
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(undefined);
      }, ms);
    })
  );
};

/**
 * Kiểm tra phản hồi lỗi 400 có phải do API Key không hợp lệ / hết hạn (S2)
 * @param {any} errObj
 * @param {string} msgLower
 * @returns {boolean}
 */
export const isInvalidApiKeyError = (errObj, msgLower) => {
  if (
    msgLower.includes('api key') ||
    msgLower.includes('api_key_invalid') ||
    msgLower.includes('key not valid') ||
    msgLower.includes('invalid key')
  ) {
    return true;
  }
  const details = Array.isArray(errObj?.details) ? errObj.details : [];
  return details.some(
    (d) =>
      d &&
      (String(d.reason || '').toUpperCase() === 'API_KEY_INVALID' ||
        String(d.reason || '').toUpperCase() === 'API_KEY_EXPIRED')
  );
};

// ============================================================================
// 2. KHÓA ĐA LUỒNG ƯU TIÊN 2 MỨC (PRIORITY MUTEX LOCK — F4 + F7)
// - 'high' (mặc định cho mọi tương tác người dùng / Modal / Game) luôn chen
//   lên đầu trước 'background' (Worker làm giàu ngầm).
// - Hỗ trợ rút khỏi hàng đợi tức thì 0ms khi AbortSignal kích hoạt.
// ============================================================================

/** @type {Array<{ run: () => void }>} */
const highPriorityQueue = [];
/** @type {Array<{ run: () => void }>} */
const backgroundPriorityQueue = [];
let isApiLockActive = false;

/**
 * Rút tác vụ tiếp theo từ hàng đợi ưu tiên (high trước, background sau)
 */
const drainApiLockQueue = () => {
  if (isApiLockActive) return;
  const nextEntry = highPriorityQueue.shift() || backgroundPriorityQueue.shift();
  if (!nextEntry) return;
  isApiLockActive = true;
  nextEntry.run();
};

/**
 * Thực thi tác vụ API dưới khóa đơn luồng có 2 mức ưu tiên và hủy 0ms theo AbortSignal
 * @template T
 * @param {() => Promise<T>} taskFn
 * @param {{ priority?: 'high' | 'background', signal?: AbortSignal | null } | null} [options=null]
 * @returns {Promise<T>}
 */
export const withApiLock = (taskFn, options = null) => {
  const priority = options?.priority === 'background' ? 'background' : 'high';
  const signal = options?.signal || null;

  if (signal && signal.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let started = false;
    const targetQueue =
      priority === 'background' ? backgroundPriorityQueue : highPriorityQueue;

    /** @type {{ run: () => void }} */
    const entry = {
      run: () => {
        if (signal) {
          signal.removeEventListener('abort', onQueueAbort);
        }
        if (settled) {
          isApiLockActive = false;
          drainApiLockQueue();
          return;
        }
        if (signal && signal.aborted) {
          settled = true;
          isApiLockActive = false;
          reject(createAbortError());
          drainApiLockQueue();
          return;
        }

        started = true;
        Promise.resolve()
          .then(() => taskFn())
          .then((result) => {
            if (!settled) {
              settled = true;
              resolve(result);
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          })
          .finally(() => {
            isApiLockActive = false;
            drainApiLockQueue();
          });
      }
    };

    const onQueueAbort = () => {
      if (started || settled) return;
      settled = true;
      const idx = targetQueue.indexOf(entry);
      if (idx !== -1) {
        targetQueue.splice(idx, 1);
      }
      if (signal) {
        signal.removeEventListener('abort', onQueueAbort);
      }
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onQueueAbort, { once: true });
    }

    targetQueue.push(entry);
    drainApiLockQueue();
  });
};

// ============================================================================
// 3. HỆ THỐNG QUẢN LÝ ÁN PHẠT API, CẤU HÌNH ĐỘNG & CẦU DAO TOÀN CỤC
// ============================================================================

/**
 * Đọc bảng thời gian đóng băng (cooldown) từng API Key từ storage
 * @returns {Record<string, { startedAt: number, expireAt: number }>}
 */
export const getPersistentCooldowns = () => {
  const parsed = safeJsonParse('fc_api_cooldowns', {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
};

/**
 * Gán án phạt tạm nghỉ (cooldown) cho 1 API Key cụ thể
 * @param {string} key
 * @param {number} durationMs
 */
export const setKeyCooldown = (key, durationMs) => {
  const cleanK = cleanApiKey(key);
  if (!cleanK) return;
  const safeDuration = Number.isFinite(Number(durationMs))
    ? Math.max(0, Number(durationMs))
    : 0;
  const cooldowns = getPersistentCooldowns();
  const now = Date.now();
  cooldowns[cleanK] = { startedAt: now, expireAt: now + safeDuration };
  safeLocalStorageSet('fc_api_cooldowns', cooldowns);
};

/**
 * Dọn sạch các mục cooldown đã hết hạn và trả về bảng hiện hành
 * @returns {Record<string, { startedAt: number, expireAt: number }>}
 */
export const cleanExpiredCooldowns = () => {
  const cooldowns = getPersistentCooldowns();
  let changed = false;
  const now = Date.now();
  for (const k of Object.keys(cooldowns)) {
    const entry = cooldowns[k];
    if (
      !entry ||
      typeof entry.expireAt !== 'number' ||
      !Number.isFinite(entry.expireAt) ||
      now > entry.expireAt
    ) {
      delete cooldowns[k];
      changed = true;
    }
  }
  if (changed) {
    safeLocalStorageSet('fc_api_cooldowns', cooldowns);
  }
  return cooldowns;
};

/**
 * Kiểm tra cầu dao toàn cục chống bộ lọc IP Spam có đang bật không
 * @returns {boolean}
 */
export const isGlobalPaused = () => {
  const pauseUntil = parseInt(safeStorageGet('fc_global_api_pause', '0'), 10);
  return Number.isFinite(pauseUntil) && Date.now() < pauseUntil;
};

/**
 * Kích hoạt cầu dao tạm nghỉ toàn cục (mặc định 15s)
 * @param {number} [durationMs=15000]
 */
export const triggerGlobalPause = (durationMs = 15000) => {
  const safeMs = Number.isFinite(Number(durationMs))
    ? Math.max(1000, Number(durationMs))
    : 15000;
  safeLocalStorageSet('fc_global_api_pause', String(Date.now() + safeMs));
};

/**
 * Đọc thời gian cooldown khi dính 429 từ `fc_ai_config` (mặc định 120 phút)
 * @returns {number}
 */
export const getCooldown429Ms = () => {
  const config = safeJsonParse('fc_ai_config', {});
  const minutes = Number(config?.cooldown429);
  const safeMinutes = Number.isFinite(minutes) && minutes > 0 ? minutes : 120;
  return safeMinutes * 60 * 1000;
};

/**
 * Đọc động thời gian chờ timeout mạng từ `fc_ai_config` (mặc định 25s)
 * @returns {number}
 */
export const getConfiguredTimeoutMs = () => {
  try {
    const aiCfg = safeJsonParse('fc_ai_config', {});
    const loadingTimeSec = parseInt(String(aiCfg?.loadingTime ?? ''), 10);
    if (Number.isFinite(loadingTimeSec) && loadingTimeSec > 0) {
      return loadingTimeSec * 1000 + 5000;
    }
  } catch {
    // Bỏ qua lỗi cấu hình, dùng mặc định
  }
  return 25000;
};

/**
 * Đọc động thời gian nghỉ giữa 2 lượt gọi API từ `fc_ai_config` (mặc định 2500ms)
 * @returns {number}
 */
export const getConfiguredDelayMs = () => {
  try {
    const aiCfg = safeJsonParse('fc_ai_config', {});
    const delay = parseInt(String(aiCfg?.delayMs ?? ''), 10);
    if (Number.isFinite(delay) && delay >= 0) {
      return delay;
    }
  } catch {
    // Bỏ qua lỗi cấu hình, dùng mặc định
  }
  return 2500;
};

/**
 * [DIỆT S1] Tập hợp kho Key chuẩn hóa:
 * - Khử sạch dấu nháy/khoảng trắng & khử trùng tuyệt đối bằng Set.
 * - Tách bạch `freeKeys` (xoay vòng) và `paidKey` (chốt chặn cuối — chỉ chạy khi
 *   toàn bộ Free Keys cạn quota/cooldown, tuyệt đối không bị trộn vào vòng xoay).
 * @param {string | null} [apiKeyOverride=null]
 * @returns {{ freeKeys: string[], paidKey: string }}
 */
export const resolveEffectiveKeyPool = (apiKeyOverride = null) => {
  const paidKeyCandidate = cleanApiKey(safeStorageGet('fc_paid_apikey', ''));
  const paidKey = paidKeyCandidate.length >= 10 ? paidKeyCandidate : '';

  /** @type {Set<string>} */
  const freeSet = new Set();

  /** @param {any} rawK */
  const addFreeKey = (rawK) => {
    const cleaned = cleanApiKey(rawK);
    if (cleaned.length >= 10 && cleaned !== paidKey) {
      freeSet.add(cleaned);
    }
  };

  const rawPool = safeJsonParse('fc_apikey_pool', []);
  if (Array.isArray(rawPool)) {
    rawPool.forEach(addFreeKey);
  }

  if (apiKeyOverride) addFreeKey(apiKeyOverride);

  const primaryStorageKey = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
  addFreeKey(safeStorageGet(primaryStorageKey, ''));
  addFreeKey(safeStorageGet('fc_apikey', ''));
  addFreeKey(safeStorageGet('fc_gemini_api_key', ''));

  return {
    freeKeys: Array.from(freeSet),
    paidKey
  };
};

/**
 * Dựng danh sách Model Cascade ưu tiên model chính lên đầu
 * @returns {Array<{ id: string, rpdLimit: number, name?: string }>}
 */
export const resolveCascadeModels = () => {
  const primaryModelId =
    safeStorageGet(STORAGE_KEYS?.AI_MODEL || 'fc_ai_model', '') ||
    'gemini-3.5-flash-lite';

  const modelsPool =
    Array.isArray(AI_MODELS) && AI_MODELS.length > 0
      ? [...AI_MODELS]
      : [
          { id: 'gemini-3.5-flash-lite', rpdLimit: 500 },
          { id: 'gemini-3.1-flash-lite', rpdLimit: 500 },
          { id: 'gemini-2.5-flash-lite', rpdLimit: 20 },
          { id: 'gemini-3.0-flash', rpdLimit: 20 },
          { id: 'gemini-3.5-flash', rpdLimit: 20 },
          { id: 'gemini-3.6-flash', rpdLimit: 20 },
          { id: 'gemini-3.7-flash', rpdLimit: 20 },
          { id: 'gemini-2.5-flash', rpdLimit: 20 }
        ];

  /** @type {Array<{ id: string, rpdLimit: number, name?: string }>} */
  const cascadeModels = [];
  const primaryObj = modelsPool.find((m) => m.id === primaryModelId);
  if (primaryObj) cascadeModels.push(primaryObj);
  modelsPool.forEach((m) => {
    if (m.id !== primaryModelId) cascadeModels.push(m);
  });
  return cascadeModels;
};