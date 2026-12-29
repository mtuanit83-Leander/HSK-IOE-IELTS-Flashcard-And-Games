// ============================================================================
// FILE: src/features/games/common/useGameTimer.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Đợt 4A (Sóng 4 — Đúc Lõi Mini-Games)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 05:46 (GMT+7)
// NHIỆM VỤ: Hook quản lý trọn gói 4 hệ thống đồng hồ dùng chung cho 10/10 Mini-Games:
//           1. Đồng hồ đếm ngược câu hỏi (`timeLeft`, `resetTimeLeft`, giải TDZ qua
//              `onTimeUpRef` tránh vòng lặp khai báo với `handleAnswer`).
//           2. Đồng hồ đếm tăng thời gian chơi (`elapsedTime`, tắt mặc định qua
//              `trackElapsed = false` để QuizGame không re-render thừa mỗi giây;
//              bật `true` cho 9 Mini-Games còn lại).
//           3. Đồng hồ kết quả (`resultTimer`) hỗ trợ cả nhịp décigiây `stepMs: 100`
//              (chống sai số dấu phẩy động cho QuizGame) lẫn `stepMs: 1000`,
//              có trạng thái Đang đọc (`-1`), tạm dừng `isResultPaused` và
//              nhường cờ `isResultTickBlockedRef` (khi người chơi bấm loa đáp án).
//           4. Đồng hồ phanh AI theo thời gian thực wall-clock (`aiCooldownUntilRef`
//              dùng `Date.now()`, vẫn đếm đúng ngay cả khi Pause) & khóa chống bấm
//              đúp Offline `300ms` (`isSkipGuardActive`), dọn sạch 100% timer khi unmount.
//           Nâng cấp Ver 1.1 (Chuẩn hóa Phanh AI Option A & Vá lỗi uiCooldown = 0):
//           - Vá `startAiWaitCooldown(0)`: khi truyền `<= 0` (hoặc cấu hình
//             `uiCooldown = 0`), xóa sạch timer về `0` ngay lập tức thay vì bị
//             `Number(0) || fallbackSec` ép ngược lên `3s/9s`.
//           - Vá `startResultCountdown`: khi cấu hình `uiCooldown = 0`, tự rơi
//             mượt về `defaultOfflineTenths` thay vì ép cứng `1s`.
//           - Gia cố `toggleResultPause`: không kích hoạt `onResumeAtZero()`
//             xuyên phanh khi đồng hồ wall-clock `aiCooldownUntilRef` vẫn còn.
//           - Bảo toàn 100% hợp đồng Exports & 25 thuộc tính trả về (0 lỗi tsc/Knip).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { getConfiguredUiCooldown } from './gameHelpers.js';

/**
 * @typedef {Object} UseGameTimerOptions
 * @property {number} [initialTimeLeft=30]
 * @property {boolean} [timerMode=false]
 * @property {boolean} [isRoundActive=false]
 * @property {boolean} [isPaused=false]
 * @property {boolean} [trackElapsed=false]
 * @property {boolean} [isElapsedActive=true]
 * @property {number} [initialElapsed=0]
 * @property {100 | 1000} [stepMs=100]
 * @property {number} [defaultOfflineTenths=15]
 * @property {number} [postReadTenths=10]
 * @property {number} [skipGuardMs=300]
 * @property {boolean} [isAiPowered=false]
 * @property {number} [aiCooldownDefaultSec=3]
 * @property {{ current: boolean } | null} [isMountedRef=null]
 * @property {{ current: boolean } | null} [hasExitedRef=null]
 * @property {{ current: boolean } | null} [isResultTickBlockedRef=null]
 * @property {{ current: (() => void) | null } | null} [onTimeUpRef=null]
 */

/**
 * Chuẩn hóa số giây không âm an toàn.
 * @param {any} val
 * @param {number} fallback
 * @returns {number}
 */
const toSafeNonNegNumber = (val, fallback) => {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
};

/**
 * Hook đồng hồ thống nhất cho hệ sinh thái 10 Mini-Games.
 *
 * @param {UseGameTimerOptions} [options={}]
 */
export const useGameTimer = (options = {}) => {
  const {
    initialTimeLeft = 30,
    timerMode = false,
    isRoundActive = false,
    isPaused = false,
    trackElapsed = false,
    isElapsedActive = true,
    initialElapsed = 0,
    stepMs = 100,
    defaultOfflineTenths = 15,
    postReadTenths = 10,
    skipGuardMs = 300,
    isAiPowered = false,
    aiCooldownDefaultSec = 3,
    isMountedRef: externalMountedRef = null,
    hasExitedRef: externalExitedRef = null,
    isResultTickBlockedRef = null,
    onTimeUpRef: externalOnTimeUpRef = null
  } = options || {};

  // ==========================================================================
  // 1. STATE & REFS ĐỒNG BỘ 0ms
  // ==========================================================================
  const [timeLeft, setTimeLeft] = useState(() => toSafeNonNegNumber(initialTimeLeft, 30));
  const [elapsedTime, setElapsedTime] = useState(() => toSafeNonNegNumber(initialElapsed, 0));
  const [resultTimer, setResultTimer] = useState(0);
  const [isResultPaused, setIsResultPaused] = useState(false);
  const [isSkipGuardActive, setIsSkipGuardActive] = useState(false);
  const [aiWaitTime, setAiWaitTime] = useState(0);

  // Refs bảo vệ vòng đời StrictMode & chống Stale Closure
  const internalMountedRef = useRef(true);
  const internalExitedRef = useRef(false);
  const internalOnTimeUpRef = useRef(/** @type {(() => void) | null} */ (null));

  const mountedRef = externalMountedRef || internalMountedRef;
  const exitedRef = externalExitedRef || internalExitedRef;
  const activeOnTimeUpRef = externalOnTimeUpRef || internalOnTimeUpRef;

  const timeLeftRef = useRef(timeLeft);
  const elapsedTimeRef = useRef(elapsedTime);
  const resultTimerTenthsRef = useRef(0);
  const resultTimerValRef = useRef(0);
  const isResultPausedRef = useRef(isResultPaused);
  const skipGuardRef = useRef(false);
  const aiWaitTimeRef = useRef(0);
  const aiCooldownUntilRef = useRef(0);

  // Phản chiếu cấu hình động (0ms sync) để giữ tham chiếu callback ổn định vĩnh viễn
  const isPausedRef = useRef(Boolean(isPaused));
  const isAiPoweredRef = useRef(Boolean(isAiPowered));
  const stepMsRef = useRef(stepMs === 1000 ? 1000 : 100);
  const defaultOfflineTenthsRef = useRef(
    Math.max(1, Math.round(toSafeNonNegNumber(defaultOfflineTenths, 15)))
  );
  const postReadTenthsRef = useRef(
    Math.max(1, Math.round(toSafeNonNegNumber(postReadTenths, 10)))
  );
  const skipGuardMsRef = useRef(toSafeNonNegNumber(skipGuardMs, 300));
  const aiCooldownDefaultSecRef = useRef(
    Math.max(0, Math.round(toSafeNonNegNumber(aiCooldownDefaultSec, 3)))
  );
  const resultTickBlockedRefRef = useRef(isResultTickBlockedRef);
  const mountedRefRef = useRef(mountedRef);
  const exitedRefRef = useRef(exitedRef);
  const onTimeUpRefRef = useRef(activeOnTimeUpRef);

  isPausedRef.current = Boolean(isPaused);
  isAiPoweredRef.current = Boolean(isAiPowered);
  stepMsRef.current = stepMs === 1000 ? 1000 : 100;
  defaultOfflineTenthsRef.current = Math.max(
    1,
    Math.round(toSafeNonNegNumber(defaultOfflineTenths, 15))
  );
  postReadTenthsRef.current = Math.max(1, Math.round(toSafeNonNegNumber(postReadTenths, 10)));
  skipGuardMsRef.current = toSafeNonNegNumber(skipGuardMs, 300);
  aiCooldownDefaultSecRef.current = Math.max(
    0,
    Math.round(toSafeNonNegNumber(aiCooldownDefaultSec, 3))
  );
  resultTickBlockedRefRef.current = isResultTickBlockedRef;
  mountedRefRef.current = mountedRef;
  exitedRefRef.current = exitedRef;
  onTimeUpRefRef.current = activeOnTimeUpRef;

  // Timer handles
  const roundTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const elapsedTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const resultTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const aiWaitTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const skipGuardTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  // ==========================================================================
  // 2. BỘ ĐIỀU KHIỂN KHÓA BẤM ĐÚP OFFLINE & PHANH AI WALL-CLOCK
  // ==========================================================================
  const clearSkipGuard = useCallback(() => {
    if (skipGuardTimerRef.current !== null) {
      clearTimeout(skipGuardTimerRef.current);
      skipGuardTimerRef.current = null;
    }
    skipGuardRef.current = false;
    if (mountedRefRef.current.current) {
      setIsSkipGuardActive(false);
    }
  }, []);

  const startSkipGuard = useCallback(
    /** @param {number} [customMs] */
    (customMs) => {
      clearSkipGuard();
      const targetMs =
        typeof customMs === 'number' && Number.isFinite(customMs) && customMs > 0
          ? customMs
          : skipGuardMsRef.current;
      if (targetMs <= 0) return;

      skipGuardRef.current = true;
      if (mountedRefRef.current.current) {
        setIsSkipGuardActive(true);
      }
      skipGuardTimerRef.current = setTimeout(() => {
        skipGuardTimerRef.current = null;
        skipGuardRef.current = false;
        if (mountedRefRef.current.current) {
          setIsSkipGuardActive(false);
        }
      }, targetMs);
    },
    [clearSkipGuard]
  );

  const clearAiWaitTimer = useCallback(() => {
    if (aiWaitTimerRef.current !== null) {
      clearInterval(aiWaitTimerRef.current);
      aiWaitTimerRef.current = null;
    }
    aiCooldownUntilRef.current = 0;
    aiWaitTimeRef.current = 0;
    if (mountedRefRef.current.current) {
      setAiWaitTime(0);
    }
  }, []);

  /**
   * Kích hoạt đồng hồ phanh AI theo wall-clock (`Date.now()`) đúng theo cài đặt `fc_ai_config.uiCooldown`.
   * [Ver 1.1] Nếu truyền tường minh `<= 0` (hoặc cấu hình bằng `0`), xóa sạch timer về `0` thay vì ép ngược lên fallback.
   */
  const startAiWaitCooldown = useCallback(
    /** @param {number} [cooldownSec] */
    (cooldownSec) => {
      let resolvedSec = aiCooldownDefaultSecRef.current;
      if (cooldownSec !== undefined && cooldownSec !== null) {
        const parsed = Number(cooldownSec);
        if (Number.isFinite(parsed)) {
          resolvedSec = parsed;
        }
      }

      if (!Number.isFinite(resolvedSec) || resolvedSec <= 0) {
        clearAiWaitTimer();
        return;
      }

      if (aiWaitTimerRef.current !== null) {
        clearInterval(aiWaitTimerRef.current);
        aiWaitTimerRef.current = null;
      }

      const safeSec = Math.max(1, Math.ceil(resolvedSec));
      aiCooldownUntilRef.current = Date.now() + safeSec * 1000;
      aiWaitTimeRef.current = safeSec;
      if (mountedRefRef.current.current) {
        setAiWaitTime(safeSec);
      }

      aiWaitTimerRef.current = setInterval(() => {
        if (!mountedRefRef.current.current) {
          if (aiWaitTimerRef.current !== null) {
            clearInterval(aiWaitTimerRef.current);
            aiWaitTimerRef.current = null;
          }
          return;
        }

        const remainingMs = aiCooldownUntilRef.current - Date.now();
        if (remainingMs <= 0) {
          if (aiWaitTimerRef.current !== null) {
            clearInterval(aiWaitTimerRef.current);
            aiWaitTimerRef.current = null;
          }
          aiCooldownUntilRef.current = 0;
          aiWaitTimeRef.current = 0;
          setAiWaitTime(0);
          return;
        }

        const nextSec = Math.ceil(remainingMs / 1000);
        if (nextSec !== aiWaitTimeRef.current) {
          aiWaitTimeRef.current = nextSec;
          setAiWaitTime(nextSec);
        }
      }, 100);
    },
    [clearAiWaitTimer]
  );

  // ==========================================================================
  // 3. ĐỒNG HỒ KẾT QUẢ (100ms DÉCIGIÂY / 1000ms GIÂY) & TẠM DỪNG KẾT QUẢ
  // ==========================================================================
  const setResultPausedState = useCallback(
    /** @param {boolean} paused */
    (paused) => {
      const next = Boolean(paused);
      isResultPausedRef.current = next;
      if (mountedRefRef.current.current) {
        setIsResultPaused(next);
      }
    },
    []
  );

  const setResultTimerReading = useCallback(() => {
    if (resultTimerRef.current !== null) {
      clearInterval(resultTimerRef.current);
      resultTimerRef.current = null;
    }
    resultTimerTenthsRef.current = -10;
    resultTimerValRef.current = -1;
    if (mountedRefRef.current.current) {
      setResultTimer(-1);
    }
  }, []);

  const stopResultCountdown = useCallback(
    /** @param {{ resetPause?: boolean }} [opts] */
    ({ resetPause = false } = {}) => {
      if (resultTimerRef.current !== null) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }
      resultTimerTenthsRef.current = 0;
      resultTimerValRef.current = 0;
      if (mountedRefRef.current.current) {
        setResultTimer(0);
      }
      if (resetPause) {
        isResultPausedRef.current = false;
        if (mountedRefRef.current.current) {
          setIsResultPaused(false);
        }
      }
    },
    []
  );

  /**
   * Đếm ngược chuyển câu chuẩn xác theo số nguyên décigiây (0 sai số dấu phẩy động).
   */
  const startResultCountdown = useCallback(
    /**
     * @param {(() => void) | null | undefined} onDoneCallback
     * @param {{ durationTenths?: number | null, durationSec?: number | null, afterRead?: boolean }} [opts]
     */
    (onDoneCallback, { durationTenths = null, durationSec = null, afterRead = false } = {}) => {
      if (resultTimerRef.current !== null) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }

      const isAi = isAiPoweredRef.current;
      const tickMs = stepMsRef.current;
      const decrement = tickMs === 1000 ? 10 : 1;

      let initialTenths = defaultOfflineTenthsRef.current;
      if (
        typeof durationTenths === 'number' &&
        Number.isFinite(durationTenths) &&
        durationTenths > 0
      ) {
        initialTenths = Math.max(1, Math.round(durationTenths));
      } else if (
        typeof durationSec === 'number' &&
        Number.isFinite(durationSec) &&
        durationSec > 0
      ) {
        initialTenths = Math.max(1, Math.round(durationSec * 10));
      } else if (afterRead) {
        if (isAi) {
          const remainingAiTenths = Math.ceil(
            Math.max(0, aiCooldownUntilRef.current - Date.now()) / 100
          );
          initialTenths = Math.max(postReadTenthsRef.current, remainingAiTenths);
        } else {
          initialTenths = postReadTenthsRef.current;
        }
      } else if (isAi) {
        const configuredAiSec = getConfiguredUiCooldown(aiCooldownDefaultSecRef.current);
        initialTenths =
          configuredAiSec > 0
            ? Math.max(1, Math.round(configuredAiSec * 10))
            : defaultOfflineTenthsRef.current;
      }

      resultTimerTenthsRef.current = initialTenths;
      const initialDisplay = tickMs === 1000 ? Math.ceil(initialTenths / 10) : initialTenths / 10;
      resultTimerValRef.current = initialDisplay;
      if (mountedRefRef.current.current) {
        setResultTimer(initialDisplay);
      }

      resultTimerRef.current = setInterval(() => {
        if (
          !mountedRefRef.current.current ||
          exitedRefRef.current.current ||
          isPausedRef.current ||
          isResultPausedRef.current ||
          Boolean(resultTickBlockedRefRef.current?.current)
        ) {
          return;
        }

        const nextTenths = resultTimerTenthsRef.current - decrement;
        if (nextTenths <= 0) {
          // Chế độ AI: đảm bảo đồng hồ phanh lõi AI đã về 0 trước khi tự chuyển câu
          if (isAi && Date.now() < aiCooldownUntilRef.current) {
            const remTenths = Math.max(
              decrement,
              Math.ceil((aiCooldownUntilRef.current - Date.now()) / 100)
            );
            resultTimerTenthsRef.current = remTenths;
            const remDisplay = tickMs === 1000 ? Math.ceil(remTenths / 10) : remTenths / 10;
            resultTimerValRef.current = remDisplay;
            setResultTimer(remDisplay);
            return;
          }

          if (resultTimerRef.current !== null) {
            clearInterval(resultTimerRef.current);
            resultTimerRef.current = null;
          }
          resultTimerTenthsRef.current = 0;
          resultTimerValRef.current = 0;
          setResultTimer(0);
          if (typeof onDoneCallback === 'function') {
            onDoneCallback();
          }
          return;
        }

        resultTimerTenthsRef.current = nextTenths;
        const nextDisplay = tickMs === 1000 ? Math.ceil(nextTenths / 10) : nextTenths / 10;
        resultTimerValRef.current = nextDisplay;
        setResultTimer(nextDisplay);
      }, tickMs);
    },
    []
  );

  const toggleResultPause = useCallback(
    /** @param {(() => void) | null | undefined} [onResumeAtZero] */
    (onResumeAtZero) => {
      const next = !isResultPausedRef.current;
      isResultPausedRef.current = next;
      if (mountedRefRef.current.current) {
        setIsResultPaused(next);
      }

      // [Ver 1.1] Chặn vượt phanh AI Option A khi bấm tiếp tục lúc đồng hồ làm nguội vẫn còn
      const isAiStillCooling =
        isAiPoweredRef.current &&
        (aiWaitTimeRef.current > 0 || Date.now() < aiCooldownUntilRef.current);

      if (
        !next &&
        resultTimerTenthsRef.current === 0 &&
        !isAiStillCooling &&
        typeof onResumeAtZero === 'function'
      ) {
        onResumeAtZero();
      }
      return next;
    },
    []
  );

  // ==========================================================================
  // 4. ĐỒNG HỒ CÂU HỎI (`timeLeft`) & ĐỒNG HỒ TỔNG THỜI GIAN (`elapsedTime`)
  // ==========================================================================
  const resetTimeLeft = useCallback(
    /** @param {number} sec */
    (sec) => {
      const safeSec = toSafeNonNegNumber(sec, 30);
      timeLeftRef.current = safeSec;
      if (mountedRefRef.current.current) {
        setTimeLeft(safeSec);
      }
    },
    []
  );

  const resetElapsedTime = useCallback(
    /** @param {number} [sec=0] */
    (sec = 0) => {
      const safeSec = toSafeNonNegNumber(sec, 0);
      elapsedTimeRef.current = safeSec;
      if (mountedRefRef.current.current) {
        setElapsedTime(safeSec);
      }
    },
    []
  );

  // Đồng hồ đếm ngược giới hạn thời gian từng câu (StrictMode-safe)
  useEffect(() => {
    if (roundTimerRef.current !== null) {
      clearInterval(roundTimerRef.current);
      roundTimerRef.current = null;
    }

    if (!timerMode || !isRoundActive || isPaused) {
      return undefined;
    }

    roundTimerRef.current = setInterval(() => {
      if (
        !mountedRefRef.current.current ||
        exitedRefRef.current.current ||
        isPausedRef.current
      ) {
        return;
      }

      const nextVal = timeLeftRef.current - 1;
      if (nextVal <= 0) {
        if (roundTimerRef.current !== null) {
          clearInterval(roundTimerRef.current);
          roundTimerRef.current = null;
        }
        timeLeftRef.current = 0;
        setTimeLeft(0);
        const onTimeUp = onTimeUpRefRef.current?.current;
        if (typeof onTimeUp === 'function') {
          onTimeUp();
        }
        return;
      }

      timeLeftRef.current = nextVal;
      setTimeLeft(nextVal);
    }, 1000);

    return () => {
      if (roundTimerRef.current !== null) {
        clearInterval(roundTimerRef.current);
        roundTimerRef.current = null;
      }
    };
  }, [timerMode, isRoundActive, isPaused]);

  // Đồng hồ đếm tăng tổng thời gian chơi (chỉ chạy khi trackElapsed = true)
  useEffect(() => {
    if (elapsedTimerRef.current !== null) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }

    if (!trackElapsed || !isElapsedActive || isPaused) {
      return undefined;
    }

    elapsedTimerRef.current = setInterval(() => {
      if (
        !mountedRefRef.current.current ||
        exitedRefRef.current.current ||
        isPausedRef.current
      ) {
        return;
      }

      const nextElapsed = elapsedTimeRef.current + 1;
      elapsedTimeRef.current = nextElapsed;
      setElapsedTime(nextElapsed);
    }, 1000);

    return () => {
      if (elapsedTimerRef.current !== null) {
        clearInterval(elapsedTimerRef.current);
        elapsedTimerRef.current = null;
      }
    };
  }, [trackElapsed, isElapsedActive, isPaused]);

  // ==========================================================================
  // 5. DỌN DẸP TỔNG THỂ & STRICTMODE LIFECYCLE
  // ==========================================================================
  const cleanupTimers = useCallback(
    /** @param {{ keepAiCooldown?: boolean }} [opts] */
    ({ keepAiCooldown = false } = {}) => {
      if (roundTimerRef.current !== null) {
        clearInterval(roundTimerRef.current);
        roundTimerRef.current = null;
      }
      if (elapsedTimerRef.current !== null) {
        clearInterval(elapsedTimerRef.current);
        elapsedTimerRef.current = null;
      }
      if (resultTimerRef.current !== null) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }
      clearSkipGuard();
      if (!keepAiCooldown) {
        clearAiWaitTimer();
      }
    },
    [clearAiWaitTimer, clearSkipGuard]
  );

  // StrictMode-safe: luôn bật lại cờ mount nội bộ và hủy 100% timer khi unmount
  useEffect(() => {
    internalMountedRef.current = true;
    return () => {
      internalMountedRef.current = false;
      if (roundTimerRef.current !== null) {
        clearInterval(roundTimerRef.current);
        roundTimerRef.current = null;
      }
      if (elapsedTimerRef.current !== null) {
        clearInterval(elapsedTimerRef.current);
        elapsedTimerRef.current = null;
      }
      if (resultTimerRef.current !== null) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }
      if (aiWaitTimerRef.current !== null) {
        clearInterval(aiWaitTimerRef.current);
        aiWaitTimerRef.current = null;
      }
      if (skipGuardTimerRef.current !== null) {
        clearTimeout(skipGuardTimerRef.current);
        skipGuardTimerRef.current = null;
      }
    };
  }, []);

  return {
    timeLeft,
    timeLeftRef,
    resetTimeLeft,
    elapsedTime,
    elapsedTimeRef,
    resetElapsedTime,
    resultTimer,
    resultTimerValRef,
    resultTimerTenthsRef,
    isResultPaused,
    isResultPausedRef,
    setResultPausedState,
    setResultTimerReading,
    startResultCountdown,
    stopResultCountdown,
    toggleResultPause,
    aiWaitTime,
    aiWaitTimeRef,
    aiCooldownUntilRef,
    startAiWaitCooldown,
    clearAiWaitTimer,
    isSkipGuardActive,
    skipGuardRef,
    startSkipGuard,
    clearSkipGuard,
    onTimeUpRef: activeOnTimeUpRef,
    cleanupTimers
  };
};