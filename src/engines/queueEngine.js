// ============================================================================
// FILE: src/engines/queueEngine.js
// NGUỒN GỐC: Tầng 3 (Engines) — Block 2.5 (Queue Engine)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 22:41 (GMT+7)
// NHIỆM VỤ: Động cơ nạp đạn ngầm bất đồng bộ (Sequential Early Resolve,
//           Batch Queue Coordinator & Mock Test Chunking), tự động cắt tiến
//           trình treo (_triggerZombieKiller / _disarmZombieKiller) và quản lý
//           an toàn vòng đời AbortController + Timer.
//           Nâng cấp Ver 1.1 (Băng đạn AI Tinh khiết & Tự hồi sinh Backoff):
//           1. Bổ sung tùy chọn `strictAiOnly` (+ `setStrictAiOnly(bool)`):
//              tuyệt đối từ chối đẩy đạn cứu hộ (`_isRescued === true` hoặc
//              `isAiGenerated === false`) vào băng đạn AI tinh khiết.
//           2. Thay thế trạng thái "tắt vĩnh viễn sau 4 lỗi" bằng cơ chế tự
//              hồi sinh ngầm sau `RECOVERY_BACKOFF_MS = 15000ms` (tự dọn sạch
//              khi `destroy()`), kết hợp backoff tăng dần `2.5s -> 5s -> 8s`
//              nhanh hơn và ổn định hơn mức treo cứng `10s` cũ.
//           3. Xuất `isQueueFetching()` phục vụ UI báo trạng thái đang nạp khi
//              `ammo === 0`, và hỗ trợ `pop({ skipMaintain: true })` giúp
//              `useGameQueueCoordinator` xóa triệt để lỗi gọi đúp `maintain()`.
//           4. Bảo toàn 100% hợp đồng Exports & tương thích ngược mọi caller.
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
 * Chỉ abort và kích hoạt Zombie Killer nếu controller này vẫn là phiên đang chạy
 * (tránh game cũ unmount muộn bắn chết game mới vừa khởi tạo).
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
        // Đã có Coordinator mới thay thế — tuyệt đối không phá phiên mới
        isStillOwner = false;
      }
    }
  }

  if (isStillOwner && typeof onTriggerKiller === 'function') {
    onTriggerKiller();
  }
};

/**
 * Tạo bộ quản lý Timer cục bộ cho mỗi Coordinator để dọn sạch 100% khi destroy().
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

  /**
   * @param {ReturnType<typeof setTimeout> | null | undefined} id
   */
  const cancel = (id) => {
    if (id !== null && id !== undefined) {
      clearTimeout(id);
      timers.delete(id);
    }
  };

  /**
   * Ngủ có thể bị hủy tức thì khi clearAll() chạy.
   * @param {number} ms
   * @returns {Promise<void>}
   */
  const sleep = (ms) => {
    const safeMs = Math.max(0, Number(ms) || 0);
    if (safeMs === 0) return Promise.resolve();
    return new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timerId = null;
      const done = () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          timers.delete(timerId);
          timerId = null;
        }
        sleepResolvers.delete(done);
        resolve(undefined);
      };
      sleepResolvers.add(done);
      timerId = setTimeout(done, safeMs);
      timers.add(timerId);
    });
  };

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

  return { schedule, cancel, sleep, clearAll };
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
 * Batch (`createBatchQueueCoordinator`) để tránh trùng lặp mã nguồn.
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
  const maxConcurrent = aiConfig.maxAmmo;
  const abortCtrl = registerActiveAbortController('New coordinator initialized');
  const timerReg = createTimerRegistry();

  const coordinator = {
    /** @type {any[]} */
    queue: [],
    isFetching: false,
    isActive: true,
    isBankrupt: false,
    strictAiOnly: Boolean(options && options.strictAiOnly),
    /** @type {Promise<void> | null} */
    _currentPromise: null,
    _isResolved: false,
    _isRearmed: false,
    /** @type {(() => void) | null} */
    _resolveEarly: null,
    _lastOfflineFastTrack: false,
    /** @type {ReturnType<typeof setTimeout> | null} */
    _recoveryTimerId: null,
    _abortCtrl: abortCtrl,

    /**
     * Bật/tắt chế độ Băng đạn AI Tinh khiết (từ chối đẩy đạn `_isRescued` / non-AI vào băng).
     * @param {boolean} enabled
     */
    setStrictAiOnly: function (enabled) {
      this.strictAiOnly = Boolean(enabled);
    },

    /**
     * Kiểm tra bộ điều phối có đang chạy vòng đúc đạn ngầm hay không.
     * @returns {boolean}
     */
    isQueueFetching: function () {
      return Boolean(this.isFetching);
    },

    /**
     * Lên lịch tự hồi sinh ngầm sau 15s nếu vòng đúc bị ngắt vì đạt ngưỡng lỗi liên tiếp.
     */
    _scheduleRecovery: function () {
      if (
        !this.isActive ||
        this.isBankrupt ||
        this.queue.length >= maxConcurrent ||
        this._recoveryTimerId !== null
      ) {
        return;
      }
      this._recoveryTimerId = timerReg.schedule(() => {
        this._recoveryTimerId = null;
        if (
          this.isActive &&
          !this.isBankrupt &&
          !this.isFetching &&
          this.queue.length < maxConcurrent
        ) {
          this.maintain(false, 22000, this._lastOfflineFastTrack).catch(() => {});
        }
      }, RECOVERY_BACKOFF_MS);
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
      if (this.queue.length >= maxConcurrent) return Promise.resolve();

      // Đã có tín hiệu duy trì mới -> hủy timer hồi sinh cũ để tránh chồng lấn
      if (this._recoveryTimerId !== null) {
        timerReg.cancel(this._recoveryTimerId);
        this._recoveryTimerId = null;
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
              this.queue.length < maxConcurrent &&
              this.isActive &&
              !this.isBankrupt
            ) {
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
                  this.queue.push(...acceptedItems);
                  // Đánh thức ngay nhánh chờ giữa ván hoặc re-arm (không chờ 22s)
                  if (
                    (!isInitial || this._isRearmed) &&
                    this.queue.length >= 1 &&
                    !this._isResolved &&
                    this._resolveEarly
                  ) {
                    this._resolveEarly();
                  }
                  if (
                    this.queue.length < maxConcurrent &&
                    this.isActive &&
                    !this.isBankrupt
                  ) {
                    await timerReg.sleep(aiConfig.delayMs);
                  }
                } else {
                  // Từ chối đạn rỗng hoặc đạn Dự phòng lọt vào băng AI tinh khiết
                  consecutiveErrors += 1;
                  if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                    hitErrorLimit = true;
                    break;
                  }
                  const emptyRetryDelay = resolveErrorRetryDelayMs(
                    consecutiveErrors,
                    null
                  );
                  await timerReg.sleep(emptyRetryDelay);
                }
              } catch (e) {
                if (isAbortLikeError(e) || !this.isActive) break;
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
            if (
              !this._isResolved &&
              this._resolveEarly &&
              (!this.isActive ||
                this.isBankrupt ||
                !isInitial ||
                this._isRearmed ||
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

        // Chỉ ép thời gian chờ loadingTime ở lượt khởi tạo ban đầu (isInitial === true)
        const enforcedWaitMs =
          Boolean(isInitial) && isQueueEmptyStart && !isOfflineFastTrack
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
  // GỠ PHONG ẤN NGAY LẬP TỨC KHI MỞ PHIÊN CHƠI MỚI (Chống StrictMode / mở lại game trong 1.5s)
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

  // ĐỘNG CƠ TIÊU DIỆT THÂY MA NGẦM (ZOMBIE KILLER INJECTION - ES Module thuần, 0x R06B)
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

    // Thuốc độc bóp chết mọi nỗ lực gọi AI của vòng lặp Retry cũ
    /** @type {any} */
    const killSwitch = async () => {
      throw createZombieAbortError();
    };

    factory.forgeContext = killSwitch;
    factory.forgeMatrix = killSwitch;
    factory.forgeBaseCard = killSwitch;

    // Giải phóng phong ấn sau 1.5 giây (hoặc sớm hơn khi _disarmZombieKiller được gọi)
    zombieKillerState.timerId = setTimeout(() => {
      QueueEngine._disarmZombieKiller();
    }, ZOMBIE_KILLER_DURATION_MS);
  },

  // ĐỘNG CƠ ĐA LUỒNG (Kiến trúc Sequential Early Resolve - Boomerang Principle)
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

  // ĐỘNG CƠ BATCH COORDINATOR (Dành cho Match Game)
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

  // ĐỘNG CƠ NẠP ĐỢT CHO BÀI THI TỔNG HỢP (MOCK TEST CHUNKING)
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

// Named Exports chuẩn ES Module theo Mapping.md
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