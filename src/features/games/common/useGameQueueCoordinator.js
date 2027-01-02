// ============================================================================
// FILE: src/features/games/common/useGameQueueCoordinator.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Đợt 4A (Sóng 4 — Đúc Lõi Mini-Games)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 06:53 (GMT+7)
// NHIỆM VỤ: Hook điều phối duy nhất vòng đời `QueueEngine` dùng chung cho 10/10 Mini-Games:
//           1. Điểm khởi tạo tập trung `mountCoordinator(fetchFn, maxAmmo, opts)` luôn tự hủy
//              Coordinator cũ trước khi tạo mới (diệt sạch rò rỉ QueueEngine).
//           2. Hỗ trợ song song cả 2 chế độ: `mode: 'single'` (9 game đơn câu / tổ kén)
//              và `mode: 'batch'` (`MatchGame`), cùng cờ `strictAiOnly` chặn tuyệt đối đạn
//              cứu hộ (`_isRescued` / non-AI) lọt vào băng đạn AI tinh khiết.
//           3. Nâng cấp Ver 1.2 (Hạ tầng Auto-Farm AI Vô Hạn & Hot-Toggle):
//              - Nối thông trọn bộ tùy chọn vận hành của `QueueEngine Ver 1.2`
//                (`maxSizeOverride`, `interFetchGapRangeMs`, `earlyResolveOnFirstItem`,
//                `adaptiveRecoveryStepsMs`) qua cả `mountCoordinator` lẫn hàm mới
//                `updateQueueOptions(nextOptions)` (đổi nóng giữa ván không mất đạn AI).
//              - Dùng chung bộ quét `400ms` sẵn có (`syncQueueState`) để đồng bộ thêm
//                `queueBackoffSec` / `queueBackoffSecRef` (đếm ngược Adaptive Backoff
//                15s -> 30s -> 60s -> 120s) và `queueFatalError` / `queueFatalErrorRef`
//                (lỗi Fatal API Key 1/1), 0 re-render thừa khi giá trị không đổi.
//           4. Bảo toàn 100% hợp đồng Ver 1.1 (`popAndMaintain`, `popNextValidItem`,
//              `scheduleBoot(50ms)` chuẩn StrictMode, 0 lỗi tsc/Knip, 0 export default thừa).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { QueueEngine } from '../../../engines/queueEngine.js';
import { readAiCoreConfig } from '../../../utils/aiRuntimeUtils.js';
import {
  extractPendingCardsFromQueue,
  mergePendingAmmoToDeck
} from './gameHelpers.js';

const QUEUE_SYNC_INTERVAL_MS = 400;
const MAX_POP_SCAN_STEPS = 64;

/**
 * @typedef {Object} QueueRuntimeOptions
 * @property {boolean} [strictAiOnly]
 * @property {number | null} [maxSizeOverride]
 * @property {[number, number] | null} [interFetchGapRangeMs]
 * @property {boolean} [earlyResolveOnFirstItem]
 * @property {number[] | null} [adaptiveRecoveryStepsMs]
 */

/**
 * @typedef {Object} UseGameQueueCoordinatorOptions
 * @property {'single' | 'batch'} [mode='single']
 * @property {boolean} [strictAiOnly]
 * @property {{ current: boolean } | null} [isMountedRef=null]
 */

/**
 * @typedef {QueueRuntimeOptions} MountCoordinatorOptions
 */

/**
 * @typedef {Object} PopAndMaintainOptions
 * @property {number | null} [timeoutMs=22000]
 * @property {boolean} [isOfflineFastTrack=false]
 * @property {boolean} [autoMaintain=true]
 */

/**
 * Đọc trạng thái `isFetching` an toàn từ Coordinator (tương thích cả QueueEngine Ver 1.0–1.2).
 * @param {any} coord
 * @returns {boolean}
 */
const readCoordinatorFetching = (coord) => {
  if (!coord || typeof coord !== 'object') return false;
  if (typeof coord.isQueueFetching === 'function') {
    return Boolean(coord.isQueueFetching());
  }
  return Boolean(coord.isFetching);
};

/**
 * Đọc độ dài hiện hành của hàng đợi an toàn.
 * @param {any} coord
 * @returns {number}
 */
const readCoordinatorLength = (coord) => {
  if (!coord || typeof coord !== 'object') return 0;
  if (typeof coord.length === 'function') {
    return Math.max(0, Number(coord.length()) || 0);
  }
  return Array.isArray(coord.queue) ? coord.queue.length : 0;
};

/**
 * Đọc số giây còn lại của chu kỳ Adaptive Backoff an toàn từ Coordinator.
 * @param {any} coord
 * @returns {number}
 */
const readCoordinatorBackoffSec = (coord) => {
  if (!coord || typeof coord !== 'object') return 0;
  if (typeof coord.getBackoffRemainingSec === 'function') {
    const val = Number(coord.getBackoffRemainingSec());
    return Number.isFinite(val) && val > 0 ? Math.ceil(val) : 0;
  }
  return 0;
};

/**
 * Đọc thông điệp lỗi Fatal API Key từ Circuit Breaker của Coordinator (nếu có).
 * @param {any} coord
 * @returns {string | null}
 */
const readCoordinatorFatalError = (coord) => {
  if (!coord || typeof coord !== 'object') return null;
  if (typeof coord.getFatalError === 'function') {
    const msg = coord.getFatalError();
    return typeof msg === 'string' && msg.trim() ? msg.trim() : null;
  }
  return null;
};

/**
 * Trích xuất đối tượng `QueueRuntimeOptions` sạch để truyền xuống `QueueEngine`.
 * @param {QueueRuntimeOptions | null | undefined} sourceOpts
 * @param {boolean | undefined} [resolvedStrictAi=undefined]
 * @returns {QueueRuntimeOptions}
 */
const buildForwardQueueOptions = (sourceOpts, resolvedStrictAi = undefined) => {
  /** @type {QueueRuntimeOptions} */
  const out = {};

  if (resolvedStrictAi !== undefined) {
    out.strictAiOnly = Boolean(resolvedStrictAi);
  } else if (
    sourceOpts &&
    typeof sourceOpts === 'object' &&
    sourceOpts.strictAiOnly !== undefined
  ) {
    out.strictAiOnly = Boolean(sourceOpts.strictAiOnly);
  }

  if (sourceOpts && typeof sourceOpts === 'object') {
    if (sourceOpts.maxSizeOverride !== undefined) {
      out.maxSizeOverride = sourceOpts.maxSizeOverride;
    }
    if (sourceOpts.interFetchGapRangeMs !== undefined) {
      out.interFetchGapRangeMs = sourceOpts.interFetchGapRangeMs;
    }
    if (sourceOpts.earlyResolveOnFirstItem !== undefined) {
      out.earlyResolveOnFirstItem = Boolean(sourceOpts.earlyResolveOnFirstItem);
    }
    if (sourceOpts.adaptiveRecoveryStepsMs !== undefined) {
      out.adaptiveRecoveryStepsMs = sourceOpts.adaptiveRecoveryStepsMs;
    }
  }

  return out;
};

/**
 * Hook quản lý vòng đời bộ điều phối hàng đợi nạp đạn `QueueEngine`.
 *
 * @param {UseGameQueueCoordinatorOptions} [options={}]
 */
export const useGameQueueCoordinator = (options = {}) => {
  const {
    mode = 'single',
    strictAiOnly: optionStrictAiOnly = undefined,
    isMountedRef: externalMountedRef = null
  } = options || {};

  // ==========================================================================
  // 1. STATE & REFS ĐỒNG BỘ 0ms (CHUẨN REACT 18 STRICTMODE)
  // ==========================================================================
  const [ammoCount, setAmmoCount] = useState(0);
  const [isQueueFetching, setIsQueueFetching] = useState(false);
  const [queueBackoffSec, setQueueBackoffSec] = useState(0);
  const [queueFatalError, setQueueFatalError] = useState(
    /** @type {string | null} */ (null)
  );

  const ammoCountRef = useRef(0);
  const isQueueFetchingRef = useRef(false);
  const queueBackoffSecRef = useRef(0);
  const queueFatalErrorRef = useRef(/** @type {string | null} */ (null));
  const coordinatorRef = useRef(/** @type {any} */ (null));
  const internalMountedRef = useRef(true);
  const bootTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const syncPollerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const bootCancelledRef = useRef(false);
  const mountStrictOverrideRef = useRef(/** @type {boolean | null} */ (null));

  const modeRef = useRef(mode === 'batch' ? 'batch' : 'single');
  const optionStrictAiRef = useRef(Boolean(optionStrictAiOnly));
  const mountedRefRef = useRef(externalMountedRef || internalMountedRef);

  modeRef.current = mode === 'batch' ? 'batch' : 'single';
  optionStrictAiRef.current = Boolean(optionStrictAiOnly);
  mountedRefRef.current = externalMountedRef || internalMountedRef;

  // ==========================================================================
  // 2. ĐỒNG BỘ TRẠNG THÁI HÀNG ĐỢI & DỌN DẸP COORDINATOR AN TOÀN
  // ==========================================================================
  const stopSyncPoller = useCallback(() => {
    if (syncPollerRef.current !== null) {
      clearInterval(syncPollerRef.current);
      syncPollerRef.current = null;
    }
  }, []);

  /**
   * Đồng bộ đồng thời `ammoCount`, `isQueueFetching`, `queueBackoffSec` và `queueFatalError`
   * (chỉ gọi setState khi giá trị thay đổi -> 0 re-render thừa).
   * @returns {{
   *   ammoCount: number,
   *   isQueueFetching: boolean,
   *   queueBackoffSec: number,
   *   queueFatalError: string | null
   * }}
   */
  const syncQueueState = useCallback(() => {
    const coord = coordinatorRef.current;
    const nextLen = readCoordinatorLength(coord);
    const nextFetching = readCoordinatorFetching(coord);
    const nextBackoffSec = readCoordinatorBackoffSec(coord);
    const nextFatalError = readCoordinatorFatalError(coord);

    const lenChanged = nextLen !== ammoCountRef.current;
    const fetchingChanged = nextFetching !== isQueueFetchingRef.current;
    const backoffChanged = nextBackoffSec !== queueBackoffSecRef.current;
    const fatalChanged = nextFatalError !== queueFatalErrorRef.current;

    ammoCountRef.current = nextLen;
    isQueueFetchingRef.current = nextFetching;
    queueBackoffSecRef.current = nextBackoffSec;
    queueFatalErrorRef.current = nextFatalError;

    if (mountedRefRef.current.current) {
      if (lenChanged) {
        setAmmoCount(nextLen);
      }
      if (fetchingChanged) {
        setIsQueueFetching(nextFetching);
      }
      if (backoffChanged) {
        setQueueBackoffSec(nextBackoffSec);
      }
      if (fatalChanged) {
        setQueueFatalError(nextFatalError);
      }
    }

    return {
      ammoCount: nextLen,
      isQueueFetching: nextFetching,
      queueBackoffSec: nextBackoffSec,
      queueFatalError: nextFatalError
    };
  }, []);

  /**
   * Đồng bộ số đạn và trả về độ dài hàng đợi (giữ nguyên hợp đồng Ver 1.0/1.1).
   * @returns {number}
   */
  const syncAmmoCount = useCallback(() => {
    return syncQueueState().ammoCount;
  }, [syncQueueState]);

  const startSyncPoller = useCallback(() => {
    stopSyncPoller();
    syncPollerRef.current = setInterval(() => {
      if (!mountedRefRef.current.current || !coordinatorRef.current) {
        stopSyncPoller();
        return;
      }
      syncQueueState();
    }, QUEUE_SYNC_INTERVAL_MS);
  }, [stopSyncPoller, syncQueueState]);

  const destroyCoordinator = useCallback(
    /** @param {{ silent?: boolean }} [opts] */
    ({ silent = false } = {}) => {
      stopSyncPoller();
      const coord = coordinatorRef.current;
      coordinatorRef.current = null;
      mountStrictOverrideRef.current = null;

      if (coord && typeof coord.destroy === 'function') {
        try {
          coord.destroy();
        } catch (err) {
          console.warn('[useGameQueueCoordinator] Coordinator destroy warning:', err);
        }
      }

      const hadAmmo = ammoCountRef.current !== 0;
      const wasFetching = isQueueFetchingRef.current !== false;
      const hadBackoff = queueBackoffSecRef.current !== 0;
      const hadFatal = queueFatalErrorRef.current !== null;

      ammoCountRef.current = 0;
      isQueueFetchingRef.current = false;
      queueBackoffSecRef.current = 0;
      queueFatalErrorRef.current = null;

      if (!silent && mountedRefRef.current.current) {
        if (hadAmmo) setAmmoCount(0);
        if (wasFetching) setIsQueueFetching(false);
        if (hadBackoff) setQueueBackoffSec(0);
        if (hadFatal) setQueueFatalError(null);
      }
    },
    [stopSyncPoller]
  );

  // Đồng bộ động cờ `strictAiOnly` nếu caller truyền trực tiếp qua options của hook
  useEffect(() => {
    if (optionStrictAiOnly === undefined) return;
    const coord = coordinatorRef.current;
    if (
      coord &&
      mountStrictOverrideRef.current === null &&
      typeof coord.setStrictAiOnly === 'function'
    ) {
      coord.setStrictAiOnly(Boolean(optionStrictAiOnly));
    }
  }, [optionStrictAiOnly]);

  // ==========================================================================
  // 3. KHỞI TẠO, CẬP NHẬT NÓNG (HOT-TOGGLE), DUY TRÌ & RÚT ĐẠN
  // ==========================================================================

  /**
   * Điểm khởi tạo duy nhất: luôn dọn sạch bản Coordinator cũ trước khi cấp phát bản mới.
   */
  const mountCoordinator = useCallback(
    /**
     * @param {(...args: any[]) => Promise<any>} fetchFn
     * @param {number | null} [maxAmmo=null]
     * @param {MountCoordinatorOptions | null} [mountOptions=null]
     * @returns {any}
     */
    (fetchFn, maxAmmo = null, mountOptions = null) => {
      destroyCoordinator({ silent: true });

      if (typeof fetchFn !== 'function' || !QueueEngine) {
        return null;
      }

      const isBatch = modeRef.current === 'batch';
      const fallbackAmmo = isBatch ? 2 : readAiCoreConfig().maxAmmo;
      const resolvedMaxAmmo =
        typeof maxAmmo === 'number' && Number.isFinite(maxAmmo) && maxAmmo >= 1
          ? Math.floor(maxAmmo)
          : fallbackAmmo;

      const hasExplicitStrict = Boolean(
        mountOptions &&
          typeof mountOptions === 'object' &&
          mountOptions.strictAiOnly !== undefined
      );
      const effectiveStrictAi = hasExplicitStrict
        ? Boolean(mountOptions?.strictAiOnly)
        : optionStrictAiRef.current;
      mountStrictOverrideRef.current = hasExplicitStrict ? effectiveStrictAi : null;

      const queueOpts = buildForwardQueueOptions(mountOptions, effectiveStrictAi);

      let coord = null;
      if (isBatch && typeof QueueEngine.createBatchQueueCoordinator === 'function') {
        coord = QueueEngine.createBatchQueueCoordinator(
          () => fetchFn(),
          resolvedMaxAmmo,
          queueOpts
        );
      } else if (typeof QueueEngine.createQueueCoordinator === 'function') {
        coord = QueueEngine.createQueueCoordinator(
          () => fetchFn(),
          resolvedMaxAmmo,
          queueOpts
        );
      }

      coordinatorRef.current = coord;
      if (coord) {
        if (typeof coord.setStrictAiOnly === 'function') {
          coord.setStrictAiOnly(effectiveStrictAi);
        }
        startSyncPoller();
      }
      syncQueueState();
      return coord;
    },
    [destroyCoordinator, startSyncPoller, syncQueueState]
  );

  /**
   * Cập nhật nóng tùy chọn vận hành giữa ván (Hot-Toggle Auto-Farm AI: đổi `maxSizeOverride`,
   * `interFetchGapRangeMs`, `earlyResolveOnFirstItem`, `adaptiveRecoveryStepsMs`, `strictAiOnly`)
   * mà tuyệt đối không làm mất đạn AI đang có trong băng.
   */
  const updateQueueOptions = useCallback(
    /**
     * @param {QueueRuntimeOptions | null} [nextOptions=null]
     * @returns {boolean}
     */
    (nextOptions = null) => {
      const coord = coordinatorRef.current;
      if (!coord || !nextOptions || typeof nextOptions !== 'object') {
        return false;
      }

      const cleanOpts = buildForwardQueueOptions(nextOptions);
      if (cleanOpts.strictAiOnly !== undefined) {
        mountStrictOverrideRef.current = cleanOpts.strictAiOnly;
      }

      if (typeof coord.updateRuntimeOptions === 'function') {
        coord.updateRuntimeOptions(cleanOpts);
      } else if (
        cleanOpts.strictAiOnly !== undefined &&
        typeof coord.setStrictAiOnly === 'function'
      ) {
        coord.setStrictAiOnly(cleanOpts.strictAiOnly);
      }

      syncQueueState();
      return true;
    },
    [syncQueueState]
  );

  /**
   * Kích hoạt hoặc chờ nạp đạn ngầm và luôn đồng bộ lại trạng thái hàng đợi.
   */
  const maintainQueue = useCallback(
    /**
     * @param {{ isInitial?: boolean, timeoutMs?: number | null, isOfflineFastTrack?: boolean }} [opts]
     * @returns {Promise<number>}
     */
    async ({ isInitial = false, timeoutMs = null, isOfflineFastTrack = false } = {}) => {
      const coord = coordinatorRef.current;
      if (!coord || typeof coord.maintain !== 'function') {
        return syncQueueState().ammoCount;
      }

      const defaultTimeoutMs = readAiCoreConfig().loadingTime * 1000;
      const safeTimeoutMs =
        typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 1000
          ? timeoutMs
          : defaultTimeoutMs;

      try {
        const maintainPromise = coord.maintain(
          Boolean(isInitial),
          safeTimeoutMs,
          Boolean(isOfflineFastTrack)
        );
        syncQueueState();
        await maintainPromise;
      } catch {
        // Không làm gãy luồng gọi nếu Coordinator đã hủy giữa chừng
      }

      return syncQueueState().ammoCount;
    },
    [syncQueueState]
  );

  /**
   * Kích hoạt đúng 1 nhịp `maintain()` bù đạn sau khi rút và đồng bộ lại UI khi hoàn tất.
   * @param {any} coord
   * @param {PopAndMaintainOptions} opts
   */
  const triggerSingleMaintain = useCallback(
    (coord, { timeoutMs = 22000, isOfflineFastTrack = false, autoMaintain = true } = {}) => {
      if (!autoMaintain || !coord || typeof coord.maintain !== 'function') {
        syncQueueState();
        return;
      }

      const safeTimeoutMs =
        typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 1000
          ? timeoutMs
          : 22000;

      const maintainPromise = Promise.resolve(
        coord.maintain(false, safeTimeoutMs, Boolean(isOfflineFastTrack))
      );
      syncQueueState();
      maintainPromise
        .then(() => {
          syncQueueState();
        })
        .catch(() => {
          syncQueueState();
        });
    },
    [syncQueueState]
  );

  /**
   * Rút 1 viên đạn 0ms (dùng `skipMaintain: true` xóa lỗi gọi đúp `maintain()`)
   * và chỉ chạy 1 nhịp nạp bù ngầm duy nhất khi `autoMaintain === true`.
   */
  const popAndMaintain = useCallback(
    /**
     * @param {PopAndMaintainOptions} [opts]
     * @returns {any}
     */
    ({ timeoutMs = 22000, isOfflineFastTrack = false, autoMaintain = true } = {}) => {
      const coord = coordinatorRef.current;
      if (!coord || typeof coord.pop !== 'function') {
        syncQueueState();
        return null;
      }

      const item = coord.pop({ skipMaintain: true });
      triggerSingleMaintain(coord, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain
      });

      return item ?? null;
    },
    [syncQueueState, triggerSingleMaintain]
  );

  /**
   * Rút tuần tự các phần tử đang có trong băng đạn cho đến khi gặp viên hợp lệ đầu tiên
   * (bảo đảm luật chỉ kích hoạt kho dự phòng khi băng đạn AI thực sự bằng 0).
   */
  const popNextValidItem = useCallback(
    /**
     * @param {((rawItem: any) => any) | null} [validateOrTransformFn=null]
     * @param {PopAndMaintainOptions} [opts]
     * @returns {any}
     */
    (
      validateOrTransformFn = null,
      { timeoutMs = 22000, isOfflineFastTrack = false, autoMaintain = true } = {}
    ) => {
      const coord = coordinatorRef.current;
      if (!coord || typeof coord.pop !== 'function') {
        syncQueueState();
        return null;
      }

      /** @type {any} */
      let validResult = null;
      let steps = 0;

      while (readCoordinatorLength(coord) > 0 && steps < MAX_POP_SCAN_STEPS) {
        steps += 1;
        const rawItem = coord.pop({ skipMaintain: true });
        if (rawItem === undefined || rawItem === null) {
          break;
        }

        if (typeof validateOrTransformFn !== 'function') {
          validResult = rawItem;
          break;
        }

        /** @type {any} */
        let outcome = null;
        try {
          outcome = validateOrTransformFn(rawItem);
        } catch {
          outcome = null;
        }

        if (outcome === true) {
          validResult = rawItem;
          break;
        }
        if (outcome !== false && outcome !== null && outcome !== undefined) {
          validResult = outcome;
          break;
        }
      }

      triggerSingleMaintain(coord, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain
      });

      return validResult;
    },
    [syncQueueState, triggerSingleMaintain]
  );

  // ==========================================================================
  // 4. THU HỒI ĐẠN CHƯA BẮN & KHIÊN KHỞI TẠO 50ms CHỐNG ZOMBIEKILLER
  // ==========================================================================
  const drainPendingToDeck = useCallback(
    /**
     * @param {Array<any>} [currentDeck=[]]
     * @returns {Array<any>}
     */
    (currentDeck = []) => mergePendingAmmoToDeck(coordinatorRef.current, currentDeck),
    []
  );

  const getPendingCards = useCallback(
    /** @returns {Array<any>} */
    () => extractPendingCardsFromQueue(coordinatorRef.current),
    []
  );

  const cancelBoot = useCallback(() => {
    bootCancelledRef.current = true;
    if (bootTimerRef.current !== null) {
      clearTimeout(bootTimerRef.current);
      bootTimerRef.current = null;
    }
  }, []);

  /**
   * Lên lịch khởi tạo phiên chơi sau khiên 50ms chuẩn React 18 StrictMode.
   * Truyền hàm kiểm tra `isCancelled()` vào `initFn` để dừng tức thì khi unmount giữa chừng.
   */
  const scheduleBoot = useCallback(
    /**
     * @param {(isCancelled: () => boolean) => (void | Promise<void>)} initFn
     * @param {number} [delayMs=50]
     * @returns {() => void}
     */
    (initFn, delayMs = 50) => {
      if (bootTimerRef.current !== null) {
        clearTimeout(bootTimerRef.current);
        bootTimerRef.current = null;
      }

      let localCancelled = false;
      bootCancelledRef.current = false;

      const isCancelled = () =>
        localCancelled || bootCancelledRef.current || !mountedRefRef.current.current;

      const safeDelay =
        typeof delayMs === 'number' && Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 50;

      bootTimerRef.current = setTimeout(() => {
        bootTimerRef.current = null;
        if (!isCancelled() && typeof initFn === 'function') {
          Promise.resolve(initFn(isCancelled)).catch((err) => {
            if (!isCancelled()) {
              console.error('[useGameQueueCoordinator] Boot initialization failed:', err);
            }
          });
        }
      }, safeDelay);

      return () => {
        localCancelled = true;
        if (bootTimerRef.current !== null) {
          clearTimeout(bootTimerRef.current);
          bootTimerRef.current = null;
        }
      };
    },
    []
  );

  // StrictMode-safe: luôn bật lại cờ mount khi re-mount & dọn sạch tuyệt đối khi unmount
  useEffect(() => {
    internalMountedRef.current = true;
    bootCancelledRef.current = false;

    return () => {
      internalMountedRef.current = false;
      bootCancelledRef.current = true;
      if (bootTimerRef.current !== null) {
        clearTimeout(bootTimerRef.current);
        bootTimerRef.current = null;
      }
      destroyCoordinator({ silent: true });
    };
  }, [destroyCoordinator]);

  return {
    coordinatorRef,
    ammoCount,
    ammoCountRef,
    isQueueFetching,
    isQueueFetchingRef,
    queueBackoffSec,
    queueBackoffSecRef,
    queueFatalError,
    queueFatalErrorRef,
    syncAmmoCount,
    syncQueueState,
    mountCoordinator,
    updateQueueOptions,
    maintainQueue,
    popAndMaintain,
    popNextValidItem,
    destroyCoordinator,
    drainPendingToDeck,
    getPendingCards,
    scheduleBoot,
    cancelBoot
  };
};