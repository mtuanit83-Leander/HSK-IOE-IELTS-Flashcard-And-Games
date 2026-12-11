// ============================================================================
// FILE 49b/109: src/features/games/common/useGameQueueCoordinator.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Đợt 4A (Sóng 4 — Đúc Lõi Mini-Games)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 23:00 (GMT+7)
// NHIỆM VỤ: Hook điều phối duy nhất vòng đời `QueueEngine` dùng chung cho 10/10 Mini-Games:
//           1. Điểm khởi tạo tập trung `mountCoordinator(fetchFn, maxAmmo)` luôn tự hủy
//              Coordinator cũ trước khi tạo mới (diệt sạch 12 điểm rò rỉ QueueEngine).
//           2. Hỗ trợ song song cả 2 chế độ: `mode: 'single'` (9 game đơn câu / tổ kén)
//              và `mode: 'batch'` (`MatchGame`).
//           3. `popAndMaintain()` rút đạn 0ms và nối tự động `.then(syncAmmoCount)` sau
//              nhánh nạp bù ngầm của `QueueEngine.pop()` để huy hiệu băng đạn luôn chuẩn xác.
//           4. `scheduleBoot(initFn, 50)` tích hợp khiên 50ms chống StrictMode ZombieKiller,
//              tự reset cờ mount khi StrictMode re-mount và dọn sạch 100% khi unmount.
//           5. Cổng thu hồi đạn thống nhất `drainPendingToDeck` & `getPendingCards`.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { QueueEngine } from '../../../engines/queueEngine.js';
import { readAiCoreConfig } from '../../../utils/aiRuntimeUtils.js';
import {
  extractPendingCardsFromQueue,
  mergePendingAmmoToDeck
} from './gameHelpers.js';

/**
 * @typedef {Object} UseGameQueueCoordinatorOptions
 * @property {'single' | 'batch'} [mode='single']
 * @property {{ current: boolean } | null} [isMountedRef=null]
 */

/**
 * Hook quản lý vòng đời bộ điều phối hàng đợi nạp đạn `QueueEngine`.
 *
 * @param {UseGameQueueCoordinatorOptions} [options={}]
 */
export const useGameQueueCoordinator = (options = {}) => {
  const { mode = 'single', isMountedRef: externalMountedRef = null } = options || {};

  // ==========================================================================
  // 1. STATE & REFS ĐỒNG BỘ 0ms (CHUẨN REACT 18 STRICTMODE)
  // ==========================================================================
  const [ammoCount, setAmmoCount] = useState(0);

  const ammoCountRef = useRef(0);
  const coordinatorRef = useRef(/** @type {any} */ (null));
  const internalMountedRef = useRef(true);
  const bootTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const bootCancelledRef = useRef(false);

  const modeRef = useRef(mode === 'batch' ? 'batch' : 'single');
  const mountedRefRef = useRef(externalMountedRef || internalMountedRef);

  modeRef.current = mode === 'batch' ? 'batch' : 'single';
  mountedRefRef.current = externalMountedRef || internalMountedRef;

  // ==========================================================================
  // 2. ĐỒNG BỘ SỐ ĐẠN & HỦY COORDINATOR AN TOÀN
  // ==========================================================================
  const syncAmmoCount = useCallback(() => {
    const coord = coordinatorRef.current;
    const len =
      coord && typeof coord.length === 'function' ? Math.max(0, Number(coord.length()) || 0) : 0;
    ammoCountRef.current = len;
    if (mountedRefRef.current.current) {
      setAmmoCount(len);
    }
    return len;
  }, []);

  const destroyCoordinator = useCallback(
    /** @param {{ silent?: boolean }} [opts] */
    ({ silent = false } = {}) => {
      const coord = coordinatorRef.current;
      coordinatorRef.current = null;

      if (coord && typeof coord.destroy === 'function') {
        try {
          coord.destroy();
        } catch (err) {
          console.warn('[useGameQueueCoordinator] Coordinator destroy warning:', err);
        }
      }

      ammoCountRef.current = 0;
      if (!silent && mountedRefRef.current.current) {
        setAmmoCount(0);
      }
    },
    []
  );

  // ==========================================================================
  // 3. KHỞI TẠO, DUY TRÌ & RÚT ĐẠN TỪ QUEUE ENGINE
  // ==========================================================================

  /**
   * Điểm khởi tạo duy nhất: luôn dọn sạch bản Coordinator cũ trước khi cấp phát bản mới.
   */
  const mountCoordinator = useCallback(
    /**
     * @param {(...args: any[]) => Promise<any>} fetchFn
     * @param {number | null} [maxAmmo=null]
     * @returns {any}
     */
    (fetchFn, maxAmmo = null) => {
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

      let coord = null;
      if (isBatch && typeof QueueEngine.createBatchQueueCoordinator === 'function') {
        coord = QueueEngine.createBatchQueueCoordinator(() => fetchFn(), resolvedMaxAmmo);
      } else if (typeof QueueEngine.createQueueCoordinator === 'function') {
        coord = QueueEngine.createQueueCoordinator(() => fetchFn(), resolvedMaxAmmo);
      }

      coordinatorRef.current = coord;
      syncAmmoCount();
      return coord;
    },
    [destroyCoordinator, syncAmmoCount]
  );

  /**
   * Kích hoạt hoặc chờ nạp đạn ngầm và luôn đồng bộ lại huy hiệu `ammoCount`.
   */
  const maintainQueue = useCallback(
    /**
     * @param {{ isInitial?: boolean, timeoutMs?: number | null, isOfflineFastTrack?: boolean }} [opts]
     * @returns {Promise<number>}
     */
    async ({ isInitial = false, timeoutMs = null, isOfflineFastTrack = false } = {}) => {
      const coord = coordinatorRef.current;
      if (!coord || typeof coord.maintain !== 'function') {
        return syncAmmoCount();
      }

      const defaultTimeoutMs = readAiCoreConfig().loadingTime * 1000;
      const safeTimeoutMs =
        typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 1000
          ? timeoutMs
          : defaultTimeoutMs;

      try {
        await coord.maintain(Boolean(isInitial), safeTimeoutMs, Boolean(isOfflineFastTrack));
      } catch {
        // Không làm gãy luồng gọi nếu Coordinator đã hủy giữa chừng
      }

      return syncAmmoCount();
    },
    [syncAmmoCount]
  );

  /**
   * Rút 1 viên đạn 0ms và tự nối `.then(syncAmmoCount)` vào nhịp nạp bù ngầm của QueueEngine.
   */
  const popAndMaintain = useCallback(
    /**
     * @param {{ timeoutMs?: number | null, isOfflineFastTrack?: boolean, autoMaintain?: boolean }} [opts]
     * @returns {any}
     */
    ({ timeoutMs = 22000, isOfflineFastTrack = false, autoMaintain = true } = {}) => {
      const coord = coordinatorRef.current;
      if (!coord || typeof coord.pop !== 'function') {
        return null;
      }

      const item = coord.pop();
      syncAmmoCount();

      if (autoMaintain && typeof coord.maintain === 'function') {
        const safeTimeoutMs =
          typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 1000
            ? timeoutMs
            : 22000;
        Promise.resolve(coord.maintain(false, safeTimeoutMs, Boolean(isOfflineFastTrack)))
          .then(() => {
            syncAmmoCount();
          })
          .catch(() => {});
      }

      return item ?? null;
    },
    [syncAmmoCount]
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
    syncAmmoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    drainPendingToDeck,
    getPendingCards,
    scheduleBoot,
    cancelBoot
  };
};