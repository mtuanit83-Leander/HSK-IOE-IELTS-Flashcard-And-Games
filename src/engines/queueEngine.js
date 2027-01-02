// ============================================================================
// FILE: src/engines/queueEngine.js
// NGUỒN GỐC: Tầng 3 (Engines) — Block 2.5 (Queue Engine)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 06:49 (GMT+7)
// NHIỆM VỤ: Động cơ nạp đạn ngầm bất đồng bộ (Sequential Early Resolve,
//           Batch Queue Coordinator & Mock Test Chunking), tự động cắt tiến
//           trình treo (_triggerZombieKiller / _disarmZombieKiller) và quản lý
//           an toàn vòng đời AbortController + Timer.
//           Nâng cấp Ver 1.2 (Hạ tầng Auto-Farm AI Vô Hạn & Hot-Toggle):
//           1. Thuộc tính động `maxSize` + `maxSizeOverride` (ưu tiên cao hơn
//              `fc_ai_config.maxAmmo`) & `updateRuntimeOptions(opts)` đổi nóng
//              giữa ván không làm mất đạn AI đang có trong băng.
//           2. Cổng Giãn Nhịp Chéo Producer (`interFetchGapRangeMs: [min, max]`):
//              Viên #1 bắn 0ms, từ Viên #2 giãn nhịp ngẫu nhiên chống burst và
//              tự bỏ qua `aiConfig.delayMs` cố định tránh cộng dồn độ trễ kép,
//              kèm Cancellable Gap Sleep hủy 0ms khi Hot-Toggle tắt Farm.
//           3. `earlyResolveOnFirstItem`: đặt `enforcedWaitMs = 0` và nhả Viên #1
//              ngay khi đúc xong thay vì chờ oan hết `loadingTime` (22s).
//           4. Adaptive Backoff lũy tiến (`adaptiveRecoveryStepsMs` -> 15/30/60/120s,
//              xuất `getBackoffRemainingSec()`) & Fatal Key Circuit Breaker 1/1
//              (`isFatalApiKeyError` -> `isBankrupt = true`, xuất `getFatalError()`).
//           5. Bảo toàn 100% hợp đồng Exports & tương thích ngược mọi caller Ver 1.1.
// ============================================================================

import { safeJsonParse } from '../utils/helpers.js';
import { AiFactoryEngine } from './aiFactory.js';

const MAX_CONSECUTIVE_ERRORS = 4;
const ERROR_RETRY_DELAYS_MS = [2500, 5000, 8000];
const GLOBAL_PAUSE_RETRY_DELAY_MS = 5000;
const RECOVERY_BACKOFF_MS = 15000;
const MOCK_ERROR_RETRY_DELAY_MS = 10000;
const ZOMBIE_KILLER_DURATION_MS = 1500;

/**
 * @typedef {Object} QueueCoordinatorOptions
 * @property {boolean} [strictAiOnly=false]
 * @property {number | null} [maxSizeOverride=null]
 * @property {[number, number] | null} [interFetchGapRangeMs=null]
 * @property {boolean} [earlyResolveOnFirstItem=false]
 * @property {number[] | null} [adaptiveRecoveryStepsMs=null]
 */

/**
 * @typedef {Object} QueuePopOptions
 * @property {boolean} [skipMaintain=false]
 * @property {number} [timeoutMs=22000]
 * @property {boolean | null} [isOfflineFastTrack=null]
 */

/**
 * Đọc cấu hình lõi AI (fc_ai_config) an toàn kèm biên hợp lệ.
 * @param {number} defaultMaxConcurrent
 * @returns {{ loadingTime: number, delayMs: number, maxAmmo: number }}
 */
const readQueueAiConfig = (defaultMaxConcurrent) => {
  const fallbackAmmo = Math.max(1, Number(defaultMaxConcurrent) || 4);
  const aiConfig = {
    loadingTime: 22,
    delayMs: 2500,
    maxAmmo: fallbackAmmo
  };

  try {
    const cfg = safeJsonParse('fc_ai_config', null);
    if (cfg && typeof cfg === 'object') {
      const loadingTime = Number(cfg.loadingTime);
      const delayMs = Number(cfg.delayMs);
      const maxAmmo = Number(cfg.maxAmmo);

      if (Number.isFinite(loadingTime) && loadingTime >= 0) {
        aiConfig.loadingTime = loadingTime;
      }
      if (Number.isFinite(delayMs) && delayMs >= 0) {
        aiConfig.delayMs = delayMs;
      }
      if (Number.isFinite(maxAmmo) && maxAmmo >= 1) {
        aiConfig.maxAmmo = Math.floor(maxAmmo);
      }
    }
  } catch (e) {
    console.warn('[QueueEngine] Lỗi đọc fc_ai_config:', e);
  }

  return aiConfig;
};

/**
 * Chuẩn hóa khoảng giãn nhịp chéo Producer `[minMs, maxMs]`.
 * @param {any} rawRange
 * @returns {[number, number] | null}
 */
const normalizeGapRangeMs = (rawRange) => {
  if (!Array.isArray(rawRange) || rawRange.length < 2) return null;
  const minVal = Math.max(0, Math.round(Number(rawRange[0]) || 0));
  const maxVal = Math.max(minVal, Math.round(Number(rawRange[1]) || minVal));
  if (maxVal <= 0) return null;
  return [minVal, maxVal];
};

/**
 * Chuẩn hóa mảng bước ngủ Adaptive Backoff lũy tiến.
 * @param {any} rawSteps
 * @returns {number[] | null}
 */
const normalizeRecoveryStepsMs = (rawSteps) => {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return null;
  const clean = rawSteps
    .map((v) => Math.round(Number(v)))
    .filter((v) => Number.isFinite(v) && v >= 1000);
  return clean.length > 0 ? clean : null;
};

/**
 * Tính trần băng đạn hiệu lực (ưu tiên `maxSizeOverride` nếu hợp lệ).
 * @param {number} baseMaxAmmo
 * @param {any} overrideVal
 * @returns {number}
 */
const resolveEffectiveMaxSize = (baseMaxAmmo, overrideVal) => {
  const num = Number(overrideVal);
  if (Number.isFinite(num) && num >= 1) {
    return Math.floor(num);
  }
  return Math.max(1, Math.floor(Number(baseMaxAmmo) || 4));
};

/**
 * Rút ngẫu nhiên thời gian giãn nhịp trong đoạn `[minMs, maxMs]`.
 * @param {[number, number]} range
 * @returns {number}
 */
const pickRandomInRangeMs = ([minMs, maxMs]) => {
  if (maxMs <= minMs) return minMs;
  return Math.round(minMs + Math.random() * (maxMs - minMs));
};

/**
 * Trích xuất thông điệp lỗi an toàn từ unknown.
 * @param {any} err
 * @returns {string}
 */
const getErrorMessage = (err) => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || String(err);
  if (typeof err === 'object' && typeof err.message === 'string') return err.message;
  return String(err);
};

/**
 * Kiểm tra lỗi có phải do hủy chủ động (AbortError / User exited) hay không.
 * @param {any} err
 * @returns {boolean}
 */
const isAbortLikeError = (err) => {
  if (!err) return false;
  const name = typeof err === 'object' ? String(err.name || '') : '';
  const msg = getErrorMessage(err);
  return (
    name === 'AbortError' ||
    msg.includes('User exited') ||
    msg.includes('Zombies Terminated') ||
    msg.includes('Người dùng đã hủy')
  );
};

/**
 * Nhận diện lỗi Fatal API Key (không thể tự hồi phục bằng retry -> ngắt mạch 1/1).
 * @param {any} err
 * @returns {boolean}
 */
const isFatalApiKeyError = (err) => {
  if (!err) return false;
  const msg = getErrorMessage(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('chưa cấu hình api key') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid_api_key') ||
    lower.includes('api key not valid') ||
    lower.includes('api key is invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('missing api key')
  );
};

/**
 * Tính thời gian ngủ backoff thông minh theo số lỗi liên tiếp & loại lỗi.
 * @param {number} consecutiveErrors
 * @param {any} err
 * @returns {number}
 */
const resolveErrorRetryDelayMs = (consecutiveErrors, err) => {
  const msg = getErrorMessage(err);
  if (msg.includes('[GLOBAL_PAUSE]')) {
    return GLOBAL_PAUSE_RETRY_DELAY_MS;
  }
  const idx = Math.max(
    0,
    Math.min(ERROR_RETRY_DELAYS_MS.length - 1, consecutiveErrors - 1)
  );
  return ERROR_RETRY_DELAYS_MS[idx];
};

/**
 * Kiểm định phần tử có phải đạn cứu hộ/giả bị lọt vào băng đạn AI tinh khiết hay không.
 * @param {any} item
 * @returns {boolean}
 */
const isRescuedOrNonAiItem = (item) => {
  if (!item || typeof item !== 'object') return true;
  if (item._isRescued === true || item.isFallback === true) return true;
  if (item.origin && typeof item.origin === 'object' && item.origin._isRescued === true) {
    return true;
  }
  if (item.question && typeof item.question === 'object' && item.question._isRescued === true) {
    return true;
  }
  if (item.passageData && typeof item.passageData === 'object') {
    if (
      item.passageData._isRescued === true ||
      item.passageData.isAiGenerated === false
    ) {
      return true;
    }
  }
  if (item.isAiGenerated === false) return true;
  return false;
};

/**
 * Tạo đối tượng AbortError chuẩn (tương thích mọi môi trường trình duyệt & jsdom).
 * @returns {Error | DOMException}
 */
const createZombieAbortError = () => {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Zombies Terminated', 'AbortError');
  }
  const err = new Error('Zombies Terminated');
  err.name = 'AbortError';
  return err;
};

/**
 * Gắn AbortController mới cho phiên chơi hiện tại, hủy controller cũ nếu còn.
 * @param {string} reason
 * @returns {AbortController}
 */
const registerActiveAbortController = (reason) => {
  if (typeof window !== 'undefined') {
    const win = /** @type {any} */ (window);
    if (win.__currentGameAbortController) {
      try {
        win.__currentGameAbortController.abort(reason);
      } catch {
        // Bỏ qua lỗi abort controller cũ
      }
    }
  }

  const abortCtrl = new AbortController();
  if (typeof window !== 'undefined') {
    /** @type {any} */ (window).__currentGameAbortController = abortCtrl;
  }
  return abortCtrl;
};

/**
 * Chỉ abort và kích hoạt Zombie Killer nếu controller này vẫn là phiên đang chạy.
 * @param {AbortController | null} ownAbortCtrl
 * @param {() => void} onTriggerKiller
 */
const releaseOwnedAbortController = (ownAbortCtrl, onTriggerKiller) => {
  let isStillOwner = true;

  if (ownAbortCtrl) {
    try {
      ownAbortCtrl.abort('User exited');
    } catch {
      // Bỏ qua lỗi abort
    }
  }

  if (typeof window !== 'undefined') {
    const win = /** @type {any} */ (window);
    if (win.__currentGameAbortController) {
      if (win.__currentGameAbortController === ownAbortCtrl) {
        try {
          win.__currentGameAbortController.abort('User exited');
        } catch {
          // Bỏ qua lỗi abort
        }
        win.__currentGameAbortController = null;
        isStillOwner = true;
      } else {
        isStillOwner = false;
      }
    }
  }

  if (isStillOwner && typeof onTriggerKiller === 'function') {
    onTriggerKiller();
  }
};

/**
 * Tạo bộ quản lý Timer cục bộ cho mỗi Coordinator (dọn sạch 100% khi destroy()
 * và hỗ trợ hủy riêng Cancellable Gap Sleep trong 0ms khi Hot-Toggle).
 */
const createTimerRegistry = () => {
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const timers = new Set();
  /** @type {Set<() => void>} */
  const sleepResolvers = new Set();

  /**
   * @param {() => void} fn
   * @param {number} ms
   * @returns {ReturnType<typeof setTimeout>}
   */
  const schedule = (fn, ms) => {
    const safeMs = Math.max(0, Number(ms) || 0);
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, safeMs);
    timers.add(id);
    return id;
  };

  /** @param {ReturnType<typeof setTimeout> | null | undefined} id */
  const cancel = (id) => {
    if (id !== null && id !== undefined) {
      clearTimeout(id);
      timers.delete(id);
    }
  };

  /**
   * Tạo giấc ngủ có thể bị đánh thức tức thì bằng hàm `cancel()` riêng lẻ hoặc `clearAll()`.
   * @param {number} ms
   * @returns {{ promise: Promise<void>, cancel: () => void }}
   */
  const sleepInterruptible = (ms) => {
    const safeMs = Math.max(0, Number(ms) || 0);
    if (safeMs === 0) {
      return { promise: Promise.resolve(), cancel: () => {} };
    }
    /** @type {() => void} */
    let cancelFn = () => {};
    const promise = new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timerId = null;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timers.delete(timerId);
          timerId = null;
        }
        sleepResolvers.delete(done);
        resolve(undefined);
      };
      cancelFn = done;
      sleepResolvers.add(done);
      timerId = setTimeout(done, safeMs);
      timers.add(timerId);
    });
    return { promise, cancel: cancelFn };
  };

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   */
  const sleep = (ms) => sleepInterruptible(ms).promise;

  const clearAll = () => {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    const pendingResolvers = Array.from(sleepResolvers);
    sleepResolvers.clear();
    pendingResolvers.forEach((fn) => {
      try {
        fn();
      } catch {
        // Bỏ qua lỗi giải phóng sleep
      }
    });
  };

  return { schedule, cancel, sleep, sleepInterruptible, clearAll };
};

// Trạng thái nội bộ của bộ tiêu diệt tiến trình treo (Zombie Killer)
/** @type {{ active: boolean, timerId: ReturnType<typeof setTimeout> | null, origContext: any, origMatrix: any, origBase: any }} */
const zombieKillerState = {
  active: false,
  timerId: null,
  origContext: null,
  origMatrix: null,
  origBase: null
};

/**
 * Tạo lõi điều phối dùng chung cho cả Single (`createQueueCoordinator`) và
 * Batch (`createBatchQueueCoordinator`).
 * @param {(...args: any[]) => Promise<any>} fetchDataFn
 * @param {number} defaultMaxConcurrent
 * @param {boolean} isBatchMode
 * @param {QueueCoordinatorOptions | null} [options=null]
 */
const buildQueueCoordinator = (
  fetchDataFn,
  defaultMaxConcurrent,
  isBatchMode,
  options = null
) => {
  QueueEngine._disarmZombieKiller();
  const aiConfig = readQueueAiConfig(defaultMaxConcurrent);
  const baseMaxAmmo = aiConfig.maxAmmo;
  const abortCtrl = registerActiveAbortController('New coordinator initialized');
  const timerReg = createTimerRegistry();

  const coordinator = {
    /** @type {any[]} */
    queue: [],
    isFetching: false,
    isActive: true,
    isBankrupt: false,
    maxSize: resolveEffectiveMaxSize(baseMaxAmmo, options?.maxSizeOverride),
    strictAiOnly: Boolean(options && options.strictAiOnly),
    interFetchGapRangeMs: normalizeGapRangeMs(options?.interFetchGapRangeMs),
    earlyResolveOnFirstItem: Boolean(options && options.earlyResolveOnFirstItem),
    adaptiveRecoveryStepsMs: normalizeRecoveryStepsMs(options?.adaptiveRecoveryStepsMs),
    /** @type {Promise<void> | null} */
    _currentPromise: null,
    _isResolved: false,
    _isRearmed: false,
    /** @type {(() => void) | null} */
    _resolveEarly: null,
    _lastOfflineFastTrack: false,
    /** @type {ReturnType<typeof setTimeout> | null} */
    _recoveryTimerId: null,
    _recoveryStepIndex: 0,
    _backoffUntilMs: 0,
    _nextAllowedFetchAt: 0,
    /** @type {(() => void) | null} */
    _cancelGapSleep: null,
    /** @type {string | null} */
    _fatalError: null,
    _abortCtrl: abortCtrl,

    /**
     * Bật/tắt chế độ Băng đạn AI Tinh khiết.
     * @param {boolean} enabled
     */
    setStrictAiOnly: function (enabled) {
      this.strictAiOnly = Boolean(enabled);
    },

    /**
     * Cập nhật nóng tham số vận hành giữa ván (Hot-Toggle Auto-Farm AI) mà
     * tuyệt đối không làm mất đạn AI đang có trong băng.
     * @param {QueueCoordinatorOptions | null} [nextOptions=null]
     */
    updateRuntimeOptions: function (nextOptions = null) {
      if (!nextOptions || typeof nextOptions !== 'object') return;

      if (nextOptions.strictAiOnly !== undefined) {
        this.strictAiOnly = Boolean(nextOptions.strictAiOnly);
      }
      if (nextOptions.maxSizeOverride !== undefined) {
        this.maxSize = resolveEffectiveMaxSize(
          baseMaxAmmo,
          nextOptions.maxSizeOverride
        );
      }
      if (nextOptions.earlyResolveOnFirstItem !== undefined) {
        this.earlyResolveOnFirstItem = Boolean(nextOptions.earlyResolveOnFirstItem);
      }
      if (nextOptions.adaptiveRecoveryStepsMs !== undefined) {
        this.adaptiveRecoveryStepsMs = normalizeRecoveryStepsMs(
          nextOptions.adaptiveRecoveryStepsMs
        );
        this._recoveryStepIndex = 0;
      }
      if (nextOptions.interFetchGapRangeMs !== undefined) {
        const nextRange = normalizeGapRangeMs(nextOptions.interFetchGapRangeMs);
        this.interFetchGapRangeMs = nextRange;
        if (!nextRange) {
          // Tắt Pacing Farm -> hủy ngay giấc ngủ gap đang chờ trong 0ms
          this._nextAllowedFetchAt = 0;
          if (typeof this._cancelGapSleep === 'function') {
            const cancel = this._cancelGapSleep;
            this._cancelGapSleep = null;
            cancel();
          }
        }
      }

      if (
        this.isActive &&
        !this.isBankrupt &&
        !this.isFetching &&
        this._recoveryTimerId === null &&
        this.queue.length < this.maxSize
      ) {
        this.maintain(false, 22000, this._lastOfflineFastTrack).catch(() => {});
      }
    },

    /** @returns {boolean} */
    isQueueFetching: function () {
      return Boolean(this.isFetching);
    },

    /**
     * Số giây còn lại của chu kỳ Adaptive Backoff (0 nếu không trong thời gian chờ hồi).
     * @returns {number}
     */
    getBackoffRemainingSec: function () {
      if (!this._backoffUntilMs) return 0;
      const remainMs = this._backoffUntilMs - Date.now();
      return remainMs > 0 ? Math.ceil(remainMs / 1000) : 0;
    },

    /**
     * Trả về thông điệp lỗi Fatal API Key nếu Circuit Breaker đã ngắt mạch.
     * @returns {string | null}
     */
    getFatalError: function () {
      return this._fatalError;
    },

    /**
     * Lên lịch tự hồi sinh ngầm theo bậc lũy tiến (15s -> 30s -> 60s -> 120s hoặc 15s mặc định).
     */
    _scheduleRecovery: function () {
      if (
        !this.isActive ||
        this.isBankrupt ||
        this.queue.length >= this.maxSize ||
        this._recoveryTimerId !== null
      ) {
        return;
      }
      const steps =
        Array.isArray(this.adaptiveRecoveryStepsMs) &&
        this.adaptiveRecoveryStepsMs.length > 0
          ? this.adaptiveRecoveryStepsMs
          : [RECOVERY_BACKOFF_MS];
      const stepIdx = Math.min(this._recoveryStepIndex, steps.length - 1);
      const delayMs = steps[stepIdx];
      this._recoveryStepIndex = Math.min(this._recoveryStepIndex + 1, steps.length - 1);
      this._backoffUntilMs = Date.now() + delayMs;

      this._recoveryTimerId = timerReg.schedule(() => {
        this._recoveryTimerId = null;
        this._backoffUntilMs = 0;
        if (
          this.isActive &&
          !this.isBankrupt &&
          !this.isFetching &&
          this.queue.length < this.maxSize
        ) {
          this.maintain(false, 22000, this._lastOfflineFastTrack).catch(() => {});
        }
      }, delayMs);
    },

    /**
     * @param {boolean} [isInitial=false]
     * @param {number} [timeoutMs=22000]
     * @param {boolean} [isOfflineFastTrack=false]
     * @returns {Promise<void>}
     */
    maintain: function (
      isInitial = false,
      timeoutMs = 22000,
      isOfflineFastTrack = false
    ) {
      if (!this.isActive || this.isBankrupt) return Promise.resolve();
      if (this.queue.length >= this.maxSize) return Promise.resolve();

      if (this._recoveryTimerId !== null) {
        timerReg.cancel(this._recoveryTimerId);
        this._recoveryTimerId = null;
        this._backoffUntilMs = 0;
      }

      if (isInitial || isOfflineFastTrack) {
        this._lastOfflineFastTrack = Boolean(isOfflineFastTrack);
      }

      const safeTimeoutMs = Math.max(1000, Number(timeoutMs) || 22000);
      const isQueueEmptyStart = this.queue.length === 0;

      if (this.isFetching) {
        if (this.queue.length === 0 && this._isResolved) {
          this._isResolved = false;
          this._isRearmed = true;
          this._currentPromise = new Promise((resolve) => {
            /** @type {ReturnType<typeof setTimeout> | null} */
            let rearmTimer = null;
            this._resolveEarly = () => {
              if (!this._isResolved) {
                this._isResolved = true;
                this._isRearmed = false;
                timerReg.cancel(rearmTimer);
                rearmTimer = null;
                resolve(undefined);
              }
            };
            rearmTimer = timerReg.schedule(() => {
              if (this._resolveEarly) this._resolveEarly();
            }, safeTimeoutMs);
          });
        }
        return this._currentPromise || Promise.resolve();
      }

      this.isFetching = true;
      this._isResolved = false;
      this._isRearmed = false;

      this._currentPromise = new Promise((resolveOuter) => {
        /** @type {ReturnType<typeof setTimeout> | null} */
        let hardTimeoutId = null;

        this._resolveEarly = () => {
          if (!this._isResolved) {
            this._isResolved = true;
            this._isRearmed = false;
            timerReg.cancel(hardTimeoutId);
            hardTimeoutId = null;
            resolveOuter(undefined);
          }
        };

        const runBackground = async () => {
          let consecutiveErrors = 0;
          let hitErrorLimit = false;
          try {
            while (
              this.queue.length < this.maxSize &&
              this.isActive &&
              !this.isBankrupt
            ) {
              // Cổng Giãn Nhịp Chéo Producer (0ms cho Viên #1; ngẫu nhiên 5-10s từ Viên #2)
              if (this.interFetchGapRangeMs && this._nextAllowedFetchAt > 0) {
                const gapWaitMs = this._nextAllowedFetchAt - Date.now();
                if (gapWaitMs > 0) {
                  const sleepHandle = timerReg.sleepInterruptible(gapWaitMs);
                  this._cancelGapSleep = sleepHandle.cancel;
                  await sleepHandle.promise;
                  if (this._cancelGapSleep === sleepHandle.cancel) {
                    this._cancelGapSleep = null;
                  }
                  if (
                    !this.isActive ||
                    this.isBankrupt ||
                    this.queue.length >= this.maxSize
                  ) {
                    break;
                  }
                }
              }

              try {
                const data = isBatchMode
                  ? await fetchDataFn()
                  : await fetchDataFn(1);
                if (!this.isActive) break;

                /** @type {any[]} */
                let acceptedItems = [];
                if (data) {
                  const incoming =
                    !isBatchMode && Array.isArray(data) ? data : [data];
                  acceptedItems = this.strictAiOnly
                    ? incoming.filter((item) => !isRescuedOrNonAiItem(item))
                    : incoming.filter(Boolean);
                }

                if (acceptedItems.length > 0) {
                  consecutiveErrors = 0;
                  this._recoveryStepIndex = 0;
                  this._backoffUntilMs = 0;
                  this.queue.push(...acceptedItems);

                  // Đánh thức ngay khi có Viên #1 (giữa ván / re-arm / earlyResolveOnFirstItem)
                  if (
                    (!isInitial || this._isRearmed || this.earlyResolveOnFirstItem) &&
                    this.queue.length >= 1 &&
                    !this._isResolved &&
                    this._resolveEarly
                  ) {
                    this._resolveEarly();
                  }

                  if (this.interFetchGapRangeMs) {
                    // Không sleep aiConfig.delayMs cố định để tránh cộng dồn độ trễ kép
                    this._nextAllowedFetchAt =
                      Date.now() + pickRandomInRangeMs(this.interFetchGapRangeMs);
                  } else if (
                    this.queue.length < this.maxSize &&
                    this.isActive &&
                    !this.isBankrupt
                  ) {
                    await timerReg.sleep(aiConfig.delayMs);
                  }
                } else {
                  consecutiveErrors += 1;
                  if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                    hitErrorLimit = true;
                    break;
                  }
                  await timerReg.sleep(
                    resolveErrorRetryDelayMs(consecutiveErrors, null)
                  );
                }
              } catch (e) {
                if (isAbortLikeError(e) || !this.isActive) break;

                // Fatal API Key Circuit Breaker 1/1 -> dừng ngay không retry vô ích
                if (isFatalApiKeyError(e)) {
                  this.isBankrupt = true;
                  this._fatalError = getErrorMessage(e);
                  this._backoffUntilMs = 0;
                  console.warn(
                    '[QueueEngine] Fatal API Key Circuit Breaker kích hoạt:',
                    this._fatalError
                  );
                  break;
                }

                consecutiveErrors += 1;
                const retryDelayMs = resolveErrorRetryDelayMs(
                  consecutiveErrors,
                  e
                );
                console.warn(
                  `[QueueEngine]${isBatchMode ? ' Batch' : ''} tạm nghỉ ${Math.round(
                    retryDelayMs / 1000
                  )}s do API lỗi (${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}):`,
                  getErrorMessage(e)
                );
                if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                  hitErrorLimit = true;
                  break;
                }
                await timerReg.sleep(retryDelayMs);
              }
            }
          } finally {
            this.isFetching = false;
            this._cancelGapSleep = null;
            if (
              !this._isResolved &&
              this._resolveEarly &&
              (!this.isActive ||
                this.isBankrupt ||
                !isInitial ||
                this._isRearmed ||
                this.earlyResolveOnFirstItem ||
                hitErrorLimit)
            ) {
              this._resolveEarly();
            }
            if (hitErrorLimit && this.isActive && !this.isBankrupt) {
              this._scheduleRecovery();
            }
          }
        };

        runBackground();

        const ammoPromise = new Promise((resolveAmmo) => {
          const checkAmmo = () => {
            if (
              !this.isActive ||
              this._isResolved ||
              this.queue.length >= 1 ||
              !this.isFetching ||
              this.isBankrupt
            ) {
              resolveAmmo(undefined);
            } else {
              timerReg.schedule(checkAmmo, 200);
            }
          };
          checkAmmo();
        });

        const enforcedWaitMs =
          Boolean(isInitial) &&
          isQueueEmptyStart &&
          !isOfflineFastTrack &&
          !this.earlyResolveOnFirstItem
            ? aiConfig.loadingTime * 1000
            : 0;
        const timerPromise = timerReg.sleep(enforcedWaitMs);

        Promise.all([ammoPromise, timerPromise]).then(() => {
          if (this._resolveEarly) this._resolveEarly();
        });

        hardTimeoutId = timerReg.schedule(() => {
          if (this._resolveEarly) this._resolveEarly();
        }, enforcedWaitMs + safeTimeoutMs);
      });

      return this._currentPromise;
    },

    /**
     * Rút phần tử đầu hàng đợi; hỗ trợ `{ skipMaintain: true }` để caller chủ động gọi 1 lần `maintain`.
     * @param {QueuePopOptions | null} [popOptions=null]
     * @returns {any}
     */
    pop: function (popOptions = null) {
      const item = this.queue.shift();
      const skipMaintain = Boolean(popOptions && popOptions.skipMaintain);
      if (!skipMaintain) {
        const timeoutMs =
          popOptions && typeof popOptions.timeoutMs === 'number'
            ? popOptions.timeoutMs
            : 22000;
        const fastTrack =
          popOptions && typeof popOptions.isOfflineFastTrack === 'boolean'
            ? popOptions.isOfflineFastTrack
            : this._lastOfflineFastTrack;
        this.maintain(false, timeoutMs, fastTrack);
      }
      return item;
    },

    peek: function () {
      return this.queue.length > 0 ? this.queue[0] : null;
    },

    destroy: function () {
      this.isActive = false;
      this.isFetching = false;
      this.queue = [];
      this._recoveryTimerId = null;
      this._backoffUntilMs = 0;
      this._nextAllowedFetchAt = 0;
      this._cancelGapSleep = null;
      timerReg.clearAll();
      if (this._resolveEarly) {
        this._resolveEarly();
      }
      releaseOwnedAbortController(this._abortCtrl, () => {
        QueueEngine._triggerZombieKiller();
      });
    },

    length: function () {
      return this.queue.length;
    },

    getPendingItems: function () {
      return [...this.queue];
    }
  };

  return coordinator;
};

export const QueueEngine = {
  _disarmZombieKiller: function () {
    if (zombieKillerState.timerId !== null) {
      clearTimeout(zombieKillerState.timerId);
      zombieKillerState.timerId = null;
    }

    const factory = /** @type {any} */ (AiFactoryEngine);
    if (zombieKillerState.active && factory) {
      if (typeof zombieKillerState.origContext === 'function') {
        factory.forgeContext = zombieKillerState.origContext;
      }
      if (typeof zombieKillerState.origMatrix === 'function') {
        factory.forgeMatrix = zombieKillerState.origMatrix;
      }
      if (typeof zombieKillerState.origBase === 'function') {
        factory.forgeBaseCard = zombieKillerState.origBase;
      }
    }

    zombieKillerState.active = false;
    zombieKillerState.origContext = null;
    zombieKillerState.origMatrix = null;
    zombieKillerState.origBase = null;

    if (typeof window !== 'undefined') {
      /** @type {any} */ (window).__zombieKillerActive = false;
    }
  },

  _triggerZombieKiller: function () {
    const factory = /** @type {any} */ (AiFactoryEngine);
    if (!factory || zombieKillerState.active) return;

    zombieKillerState.active = true;
    zombieKillerState.origContext = factory.forgeContext;
    zombieKillerState.origMatrix = factory.forgeMatrix;
    zombieKillerState.origBase = factory.forgeBaseCard;

    if (typeof window !== 'undefined') {
      /** @type {any} */ (window).__zombieKillerActive = true;
    }

    /** @type {any} */
    const killSwitch = async () => {
      throw createZombieAbortError();
    };

    factory.forgeContext = killSwitch;
    factory.forgeMatrix = killSwitch;
    factory.forgeBaseCard = killSwitch;

    zombieKillerState.timerId = setTimeout(() => {
      QueueEngine._disarmZombieKiller();
    }, ZOMBIE_KILLER_DURATION_MS);
  },

  /**
   * @param {(count: number) => Promise<any>} fetchDataFn
   * @param {number} [defaultMaxConcurrent=4]
   * @param {QueueCoordinatorOptions | null} [options=null]
   */
  createQueueCoordinator: function (
    fetchDataFn,
    defaultMaxConcurrent = 4,
    options = null
  ) {
    return buildQueueCoordinator(fetchDataFn, defaultMaxConcurrent, false, options);
  },

  /**
   * @param {() => Promise<any>} fetchDataFn
   * @param {number} [defaultMaxConcurrent=2]
   * @param {QueueCoordinatorOptions | null} [options=null]
   */
  createBatchQueueCoordinator: function (
    fetchDataFn,
    defaultMaxConcurrent = 2,
    options = null
  ) {
    return buildQueueCoordinator(fetchDataFn, defaultMaxConcurrent, true, options);
  },

  /**
   * @param {(chunkSize: number) => Promise<any[]>} fetchChunkFn
   * @param {number} [chunkSize=10]
   * @param {number} [prefetchThreshold=3]
   */
  createMockTestCoordinator: function (
    fetchChunkFn,
    chunkSize = 10,
    prefetchThreshold = 3
  ) {
    QueueEngine._disarmZombieKiller();
    const abortCtrl = registerActiveAbortController('New mock test initialized');
    const timerReg = createTimerRegistry();

    const coordinator = {
      /** @type {any[]} */
      queue: [],
      isFetching: false,
      isActive: true,
      isBankrupt: false,
      /** @type {Promise<void> | null} */
      _currentPromise: null,
      /** @type {(() => void) | null} */
      _resolveEarly: null,
      totalLoaded: 0,
      _abortCtrl: abortCtrl,

      isQueueFetching: function () {
        return Boolean(this.isFetching);
      },

      getBackoffRemainingSec: function () {
        return 0;
      },

      getFatalError: function () {
        return null;
      },

      maintain: function () {
        if (!this.isActive || this.isBankrupt) return Promise.resolve();
        if (this.queue.length > prefetchThreshold) return Promise.resolve();
        if (this.isFetching && this._currentPromise) return this._currentPromise;

        this.isFetching = true;
        this._currentPromise = new Promise((resolveOuter) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolveOuter(undefined);
            }
          };
          this._resolveEarly = finish;

          const runBackground = async () => {
            try {
              const chunkData = await fetchChunkFn(chunkSize);
              if (chunkData && Array.isArray(chunkData) && this.isActive) {
                this.queue.push(...chunkData);
                this.totalLoaded += chunkData.length;
              }
            } catch (e) {
              if (!isAbortLikeError(e) && this.isActive) {
                console.warn(
                  '[QueueEngine] MockTest tạm ngưng 10s do API lỗi:',
                  getErrorMessage(e)
                );
                await timerReg.sleep(MOCK_ERROR_RETRY_DELAY_MS);
              }
            } finally {
              this.isFetching = false;
              finish();
            }
          };

          runBackground();
        }).finally(() => {
          this._currentPromise = null;
          this._resolveEarly = null;
        });

        return this._currentPromise;
      },

      pop: function () {
        const item = this.queue.shift();
        this.maintain();
        return item;
      },

      peek: function () {
        return this.queue.length > 0 ? this.queue[0] : null;
      },

      destroy: function () {
        this.isActive = false;
        this.isFetching = false;
        this.queue = [];
        timerReg.clearAll();
        if (this._resolveEarly) {
          this._resolveEarly();
        }
        releaseOwnedAbortController(this._abortCtrl, () => {
          QueueEngine._triggerZombieKiller();
        });
      },

      length: function () {
        return this.queue.length;
      },

      getTotalLoaded: function () {
        return this.totalLoaded;
      },

      getPendingItems: function () {
        return [...this.queue];
      }
    };

    return coordinator;
  }
};

/**
 * @param {(count: number) => Promise<any>} fetchDataFn
 * @param {number} [defaultMaxConcurrent=4]
 * @param {QueueCoordinatorOptions | null} [options=null]
 */
export const createQueueCoordinator = (
  fetchDataFn,
  defaultMaxConcurrent = 4,
  options = null
) => QueueEngine.createQueueCoordinator(fetchDataFn, defaultMaxConcurrent, options);

/**
 * @param {() => Promise<any>} fetchDataFn
 * @param {number} [defaultMaxConcurrent=2]
 * @param {QueueCoordinatorOptions | null} [options=null]
 */
export const createBatchQueueCoordinator = (
  fetchDataFn,
  defaultMaxConcurrent = 2,
  options = null
) =>
  QueueEngine.createBatchQueueCoordinator(
    fetchDataFn,
    defaultMaxConcurrent,
    options
  );

/**
 * @param {(chunkSize: number) => Promise<any[]>} fetchChunkFn
 * @param {number} [chunkSize=10]
 * @param {number} [prefetchThreshold=3]
 */
export const createMockTestCoordinator = (
  fetchChunkFn,
  chunkSize = 10,
  prefetchThreshold = 3
) =>
  QueueEngine.createMockTestCoordinator(
    fetchChunkFn,
    chunkSize,
    prefetchThreshold
  );

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).QueueEngine = QueueEngine;
}

export default QueueEngine;