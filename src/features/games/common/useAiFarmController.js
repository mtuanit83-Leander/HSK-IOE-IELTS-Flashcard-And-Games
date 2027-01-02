// ============================================================================
// FILE: src/features/games/common/useAiFarmController.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Động cơ Auto-Farm AI Dùng chung
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:44 (GMT+7)
// NHIỆM VỤ: Hook điều khiển chế độ tự động cày & thu hoạch dữ liệu AI (`Auto-Farm AI`)
//           đóng gói tập trung cho toàn hệ sinh thái 10/10 Mini-Games (Phase 2B):
//           1. Máy Trạng thái 4 Pha (`off` -> `reading` -> `waiting_delay` ->
//              `waiting_ammo`) chạy đồng bộ theo đồng hồ Wall-Clock (`Date.now()`).
//           2. Idempotency tuyệt đối qua `Atomic roundSeq`:
//              - `onAutoSolveCurrent()` chỉ chạy tối đa 1 lần / câu sau `0.8s–1.5s`.
//              - `onAdvanceNext()` chỉ chạy tối đa 1 lần / câu sau jitter `5s–10s`
//                VÀ chỉ khi `ammoCount > 0` (tuyệt đối không kéo Fallback).
//              - Hỗ trợ Human Override: người dùng tự giải hoặc bấm Tiếp theo lúc
//                nào cũng mượt mà, không bao giờ nhảy cóc 2 câu.
//           3. Cold-Start Auto-Bootstrap: nếu lúc khởi động `ammo === 0`, giữ pha
//              `waiting_ammo` và tự kéo Viên #1 lên sân ngay khi băng đạn có đạn.
//           4. Ổn định treo máy vô hạn: WakeLock + `visibilitychange` kháng Tab
//              Background Throttling, đếm thực `+X vào Kho` qua `fc:qbank-updated`,
//              Van Trần Kho (5.000 / 1.500 câu), Fatal Key Circuit Breaker 1/1 và
//              xả cứng `flushNow()` xuống IndexedDB mỗi khi Dừng Farm / Unmount.
//           5. Nâng cấp Ver 1.1: Lưu `hudTimerId` cục bộ và gọi tường minh
//              `clearInterval(hudTimerId)` ngay trong hàm dọn dẹp của `useEffect`
//              nhịp HUD (chốt sạch Radar `R08_EFFECT_LEAK_INTERVAL = 0`, 0 export
//              default thừa -> `Knip = 0`, sạch `tsc` & bảo toàn 100% Ver 1.0).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { requestWakeLock, releaseWakeLock } from '../../../utils/helpers.js';
import { QuestionBankStore } from '../../../engines/bank/questionBankStore.js';
import { InstantDedupLedger } from '../../../engines/bank/instantDedupLedger.js';

/**
 * @typedef {'off' | 'reading' | 'waiting_delay' | 'waiting_ammo'} AiFarmPhase
 * @typedef {'vocab' | 'sentence' | 'cocoon'} AiFarmBankType
 * @typedef {'user_stopped' | 'bank_cap_reached' | 'fatal_api_key' | null} AiFarmStopReason
 *
 * @typedef {Object} AiFarmStats
 * @property {AiFarmPhase} phase
 * @property {number} nextActionCountdownSec
 * @property {number} farmedRounds
 * @property {number} vaultedCount
 * @property {number} currentBankCount
 * @property {number} bankCap
 * @property {number} elapsedFarmSec
 * @property {number} backoffSec
 * @property {string | null} fatalError
 * @property {AiFarmStopReason} stopReason
 *
 * @typedef {Object} UseAiFarmControllerOptions
 * @property {boolean} enabled
 * @property {'en' | 'zh' | string} lang
 * @property {AiFarmBankType} [bankType='sentence']
 * @property {number} roundSeq
 * @property {boolean} hasQuestion
 * @property {boolean} isAnswered
 * @property {boolean} [isGenerating=false]
 * @property {boolean} [isPaused=false]
 * @property {number} ammoCount
 * @property {number} [queueBackoffSec=0]
 * @property {string | null} [queueFatalError=null]
 * @property {() => boolean | void} onAutoSolveCurrent
 * @property {() => void} onAdvanceNext
 * @property {(() => void) | null} [onColdStartReady=null]
 * @property {((reason: AiFarmStopReason) => void) | null} [onDisableFarm=null]
 * @property {((msg: string, type?: string) => void) | null} [onNotify=null]
 */

/**
 * Hằng số chuẩn dùng chung cho chế độ Auto-Farm AI trên toàn bộ 10/10 Mini-Games.
 */
export const AI_FARM_DEFAULTS = Object.freeze({
  MAX_AMMO: 2,
  READ_DELAY_RANGE_MS: /** @type {[number, number]} */ ([800, 1500]),
  NEXT_DELAY_RANGE_MS: /** @type {[number, number]} */ ([5000, 10000]),
  INTER_FETCH_GAP_RANGE_MS: /** @type {[number, number]} */ ([5000, 10000]),
  ADAPTIVE_RECOVERY_STEPS_MS: /** @type {number[]} */ ([15000, 30000, 60000, 120000]),
  AMMO_READY_BUFFER_MS: 300,
  HUD_TICK_MS: 500,
  BANK_CAPS: Object.freeze({
    vocab: 5000,
    sentence: 5000,
    cocoon: 1500
  })
});

/**
 * Tạo gói tùy chọn `QueueRuntimeOptions` cho `QueueEngine Ver 1.2` / `useGameQueueCoordinator`
 * tương ứng với trạng thái bật/tắt `Auto-Farm AI` (dùng cho cả `mountCoordinator` & Hot-Toggle).
 *
 * @param {boolean} isFarmActive
 * @param {{ strictAiOnly?: boolean }} [extra={}]
 * @returns {{
 *   strictAiOnly: boolean,
 *   maxSizeOverride: number | null,
 *   interFetchGapRangeMs: [number, number] | null,
 *   earlyResolveOnFirstItem: boolean,
 *   adaptiveRecoveryStepsMs: number[] | null
 * }}
 */
export const buildAiFarmQueueOptions = (isFarmActive, extra = {}) => {
  const strictAiOnly =
    extra && extra.strictAiOnly !== undefined ? Boolean(extra.strictAiOnly) : true;

  if (isFarmActive) {
    return {
      strictAiOnly: true,
      maxSizeOverride: AI_FARM_DEFAULTS.MAX_AMMO,
      interFetchGapRangeMs: [...AI_FARM_DEFAULTS.INTER_FETCH_GAP_RANGE_MS],
      earlyResolveOnFirstItem: true,
      adaptiveRecoveryStepsMs: [...AI_FARM_DEFAULTS.ADAPTIVE_RECOVERY_STEPS_MS]
    };
  }

  return {
    strictAiOnly,
    maxSizeOverride: null,
    interFetchGapRangeMs: null,
    earlyResolveOnFirstItem: false,
    adaptiveRecoveryStepsMs: null
  };
};

/**
 * Chuẩn hóa ngôn ngữ học chỉ nhận `'en' | 'zh'` (R06A = 0).
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
const normalizeFarmLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa loại kho đề hợp lệ (`vocab` | `sentence` | `cocoon`).
 * @param {any} bankType
 * @returns {AiFarmBankType}
 */
const normalizeFarmBankType = (bankType) => {
  if (bankType === 'vocab' || bankType === 'cocoon') return bankType;
  return 'sentence';
};

/**
 * Rút ngẫu nhiên thời gian chờ trong đoạn `[minMs, maxMs]`.
 * @param {[number, number]} range
 * @returns {number}
 */
const pickRandomMs = ([minMs, maxMs]) => {
  const safeMin = Math.max(0, Number(minMs) || 0);
  const safeMax = Math.max(safeMin, Number(maxMs) || safeMin);
  if (safeMax <= safeMin) return safeMin;
  return Math.round(safeMin + Math.random() * (safeMax - safeMin));
};

/**
 * Đọc tổng số câu hiện có trong Kho Đề tương ứng từ RAM Mirror (0ms).
 * @param {'en' | 'zh'} lang
 * @param {AiFarmBankType} bankType
 * @returns {number}
 */
const readBankCountSafe = (lang, bankType) => {
  try {
    if (typeof QuestionBankStore?.getStats === 'function') {
      const stats = QuestionBankStore.getStats(lang);
      const count = Number(stats?.byType?.[bankType]);
      if (Number.isFinite(count) && count >= 0) return Math.floor(count);
    }
    if (typeof QuestionBankStore?.getBankItems === 'function') {
      const items = QuestionBankStore.getBankItems(lang, bankType);
      return Array.isArray(items) ? items.length : 0;
    }
  } catch {
    // Bỏ qua lỗi đọc thống kê kho
  }
  return 0;
};

/**
 * Xả cứng tức thì toàn bộ dữ liệu RAM của Kho Đề & Sổ Tay Chống Trùng xuống IndexedDB.
 * @param {'en' | 'zh'} lang
 * @param {AiFarmBankType} bankType
 */
const flushBankAndLedgerSafe = (lang, bankType) => {
  try {
    if (typeof QuestionBankStore?.flushNow === 'function') {
      Promise.resolve(QuestionBankStore.flushNow(lang, bankType)).catch(() => {});
    }
  } catch {
    // Bỏ qua lỗi xả kho
  }
  try {
    if (typeof InstantDedupLedger?.flushNow === 'function') {
      Promise.resolve(InstantDedupLedger.flushNow(lang)).catch(() => {});
    }
  } catch {
    // Bỏ qua lỗi xả sổ tay
  }
};

/**
 * Hook điều phối vòng đời `Auto-Farm AI` chuẩn đa hình cho 10/10 Mini-Games.
 *
 * @param {UseAiFarmControllerOptions} options
 */
export const useAiFarmController = (options) => {
  const {
    enabled = false,
    lang = 'en',
    bankType = 'sentence',
    roundSeq = 0,
    hasQuestion = false,
    isAnswered = false,
    isGenerating = false,
    isPaused = false,
    ammoCount = 0,
    queueBackoffSec = 0,
    queueFatalError = null,
    onAutoSolveCurrent,
    onAdvanceNext,
    onColdStartReady = null,
    onDisableFarm = null,
    onNotify = null
  } = options || {};

  const safeLang = normalizeFarmLang(lang);
  const safeBankType = normalizeFarmBankType(bankType);
  const bankCap = AI_FARM_DEFAULTS.BANK_CAPS[safeBankType] || 5000;
  const isFarmActive = Boolean(enabled);

  // ==========================================================================
  // 1. STATE & REFS ĐỒNG BỘ 0ms
  // ==========================================================================
  const [phase, setPhase] = useState(/** @type {AiFarmPhase} */ ('off'));
  const [nextActionCountdownSec, setNextActionCountdownSec] = useState(0);
  const [farmedRounds, setFarmedRounds] = useState(0);
  const [vaultedCount, setVaultedCount] = useState(0);
  const [currentBankCount, setCurrentBankCount] = useState(() =>
    readBankCountSafe(safeLang, safeBankType)
  );
  const [elapsedFarmSec, setElapsedFarmSec] = useState(0);
  const [stopReason, setStopReason] = useState(/** @type {AiFarmStopReason} */ (null));

  const isFarmActiveRef = useRef(isFarmActive);
  const isPausedRef = useRef(Boolean(isPaused));
  const roundSeqRef = useRef(Number(roundSeq) || 0);
  const hasQuestionRef = useRef(Boolean(hasQuestion));
  const isAnsweredRef = useRef(Boolean(isAnswered));
  const isGeneratingRef = useRef(Boolean(isGenerating));
  const ammoCountRef = useRef(Math.max(0, Number(ammoCount) || 0));
  const langRef = useRef(safeLang);
  const bankTypeRef = useRef(safeBankType);
  const bankCapRef = useRef(bankCap);

  const onAutoSolveRef = useRef(onAutoSolveCurrent);
  const onAdvanceNextRef = useRef(onAdvanceNext);
  const onColdStartReadyRef = useRef(onColdStartReady);
  const onDisableFarmRef = useRef(onDisableFarm);
  const onNotifyRef = useRef(onNotify);

  // Refs máy trạng thái & chống double-trigger
  const phaseRef = useRef(/** @type {AiFarmPhase} */ ('off'));
  const actionTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const hudTickerRef = useRef(
    /** @type {ReturnType<typeof setInterval> | null} */ (null)
  );
  const deadlineMsRef = useRef(0);
  const pendingActionKindRef = useRef(
    /** @type {'solve' | 'delay_done' | 'ammo_advance' | 'cold_start' | null} */ (null)
  );
  const solvedSeqRef = useRef(0);
  const advancedSeqRef = useRef(0);
  const coldStartTriggeredRef = useRef(false);
  const baselineBankCountRef = useRef(0);
  const baselineLockedByVaultRef = useRef(false);
  const farmStartedAtRef = useRef(0);
  const wasActiveRef = useRef(false);
  const isMountedRef = useRef(true);

  isFarmActiveRef.current = isFarmActive;
  isPausedRef.current = Boolean(isPaused);
  roundSeqRef.current = Number(roundSeq) || 0;
  hasQuestionRef.current = Boolean(hasQuestion);
  isAnsweredRef.current = Boolean(isAnswered);
  isGeneratingRef.current = Boolean(isGenerating);
  ammoCountRef.current = Math.max(0, Number(ammoCount) || 0);
  langRef.current = safeLang;
  bankTypeRef.current = safeBankType;
  bankCapRef.current = bankCap;

  onAutoSolveRef.current = onAutoSolveCurrent;
  onAdvanceNextRef.current = onAdvanceNext;
  onColdStartReadyRef.current = onColdStartReady;
  onDisableFarmRef.current = onDisableFarm;
  onNotifyRef.current = onNotify;

  // ==========================================================================
  // 2. QUẢN LÝ TIMER, XẢ KHO & DỪNG FARM AN TOÀN
  // ==========================================================================
  const clearActionTimer = useCallback(() => {
    if (actionTimerRef.current !== null) {
      clearTimeout(actionTimerRef.current);
      actionTimerRef.current = null;
    }
    deadlineMsRef.current = 0;
    pendingActionKindRef.current = null;
  }, []);

  const clearHudTicker = useCallback(() => {
    if (hudTickerRef.current !== null) {
      clearInterval(hudTickerRef.current);
      hudTickerRef.current = null;
    }
  }, []);

  const updatePhaseSafe = useCallback((/** @type {AiFarmPhase} */ nextPhase) => {
    phaseRef.current = nextPhase;
    if (isMountedRef.current) {
      setPhase((prev) => (prev === nextPhase ? prev : nextPhase));
    }
  }, []);

  const flushNow = useCallback(() => {
    flushBankAndLedgerSafe(langRef.current, bankTypeRef.current);
  }, []);

  /**
   * Dừng Farm tức thì, dọn sạch Timer, trả WakeLock, xả cứng IndexedDB và đồng bộ cha.
   */
  const stopFarm = useCallback(
    /** @param {AiFarmStopReason} [reason='user_stopped'] */
    (reason = 'user_stopped') => {
      clearActionTimer();
      clearHudTicker();
      updatePhaseSafe('off');
      if (isMountedRef.current) {
        setNextActionCountdownSec(0);
        setStopReason(reason);
      }

      try {
        releaseWakeLock();
      } catch {
        // Bỏ qua nếu trình duyệt không hỗ trợ WakeLock
      }

      flushBankAndLedgerSafe(langRef.current, bankTypeRef.current);

      if (typeof onDisableFarmRef.current === 'function') {
        onDisableFarmRef.current(reason);
      }
    },
    [clearActionTimer, clearHudTicker, updatePhaseSafe]
  );

  // ==========================================================================
  // 3. THỰC THI CÁC HÀNH ĐỘNG CỦA MÁY TRẠNG THÁI (ATOMIC & IDEMPOTENT)
  // ==========================================================================
  const executePendingAction = useCallback(() => {
    const kind = pendingActionKindRef.current;
    clearActionTimer();

    if (!isFarmActiveRef.current || isPausedRef.current || !isMountedRef.current) {
      return;
    }

    const seq = roundSeqRef.current;

    if (kind === 'solve') {
      if (
        seq > 0 &&
        hasQuestionRef.current &&
        !isAnsweredRef.current &&
        solvedSeqRef.current !== seq
      ) {
        solvedSeqRef.current = seq;
        if (typeof onAutoSolveRef.current === 'function') {
          const solvedOk = onAutoSolveRef.current();
          if (solvedOk !== false && isMountedRef.current) {
            setFarmedRounds((n) => n + 1);
          }
        }
      }
      return;
    }

    if (kind === 'delay_done') {
      if (isMountedRef.current) {
        setNextActionCountdownSec(0);
      }
      if (seq > 0 && hasQuestionRef.current && isAnsweredRef.current) {
        if (ammoCountRef.current > 0 && advancedSeqRef.current !== seq) {
          advancedSeqRef.current = seq;
          if (typeof onAdvanceNextRef.current === 'function') {
            onAdvanceNextRef.current();
          }
        } else if (ammoCountRef.current <= 0) {
          // Chốt thép: hết delay nhưng băng đạn trống -> giữ câu hiện tại chờ đạn (0% Fallback)
          updatePhaseSafe('waiting_ammo');
        }
      }
      return;
    }

    if (kind === 'ammo_advance') {
      if (
        seq > 0 &&
        hasQuestionRef.current &&
        isAnsweredRef.current &&
        ammoCountRef.current > 0 &&
        advancedSeqRef.current !== seq
      ) {
        advancedSeqRef.current = seq;
        if (typeof onAdvanceNextRef.current === 'function') {
          onAdvanceNextRef.current();
        }
      }
      return;
    }

    if (kind === 'cold_start') {
      if (
        !hasQuestionRef.current &&
        ammoCountRef.current > 0 &&
        !coldStartTriggeredRef.current
      ) {
        coldStartTriggeredRef.current = true;
        const cb = onColdStartReadyRef.current || onAdvanceNextRef.current;
        if (typeof cb === 'function') {
          cb();
        }
      }
    }
  }, [clearActionTimer, updatePhaseSafe]);

  const scheduleAction = useCallback(
    /**
     * @param {'solve' | 'delay_done' | 'ammo_advance' | 'cold_start'} kind
     * @param {number} delayMs
     */
    (kind, delayMs) => {
      clearActionTimer();
      const safeMs = Math.max(0, Math.round(Number(delayMs) || 0));
      pendingActionKindRef.current = kind;
      deadlineMsRef.current = Date.now() + safeMs;

      if (kind === 'delay_done' && isMountedRef.current) {
        setNextActionCountdownSec(Math.max(1, Math.ceil(safeMs / 1000)));
      }

      actionTimerRef.current = setTimeout(() => {
        executePendingAction();
      }, safeMs);
    },
    [clearActionTimer, executePendingAction]
  );

  // ==========================================================================
  // 4. VÒNG ĐỜI BẬT/TẮT FARM (WAKELOCK · BASELINE · FC:QBANK-UPDATED · VAN TRẦN)
  // ==========================================================================
  useEffect(() => {
    if (!isFarmActive) {
      if (wasActiveRef.current) {
        wasActiveRef.current = false;
        clearActionTimer();
        clearHudTicker();
        updatePhaseSafe('off');
        setNextActionCountdownSec(0);
        try {
          releaseWakeLock();
        } catch {
          // Bỏ qua lỗi releaseWakeLock
        }
        flushBankAndLedgerSafe(safeLang, safeBankType);
      }
      return undefined;
    }

    wasActiveRef.current = true;
    coldStartTriggeredRef.current = false;
    setStopReason(null);

    const initialCount = readBankCountSafe(safeLang, safeBankType);
    baselineBankCountRef.current = initialCount;
    baselineLockedByVaultRef.current = false;
    farmStartedAtRef.current = Date.now();
    setCurrentBankCount(initialCount);
    setVaultedCount(0);
    setElapsedFarmSec(0);

    // Đảm bảo Kho Đề đã Hydrate để baseline khớp đĩa thật & kiểm tra ngay Van Trần Kho
    let cancelled = false;
    if (typeof QuestionBankStore?.ensureHydrated === 'function') {
      Promise.resolve(QuestionBankStore.ensureHydrated(safeLang, safeBankType))
        .then(() => {
          if (cancelled || !isFarmActiveRef.current || !isMountedRef.current) return;
          const hydratedCount = readBankCountSafe(safeLang, safeBankType);
          setCurrentBankCount(hydratedCount);
          if (!baselineLockedByVaultRef.current) {
            baselineBankCountRef.current = hydratedCount;
          }
          if (hydratedCount >= bankCapRef.current) {
            if (typeof onNotifyRef.current === 'function') {
              onNotifyRef.current(
                `Kho Đề đã chạm trần ${bankCapRef.current.toLocaleString()} câu! Auto-Farm tự dừng để bảo vệ dữ liệu cũ.`,
                'warning'
              );
            }
            stopFarm('bank_cap_reached');
          }
        })
        .catch(() => {});
    } else if (initialCount >= bankCapRef.current) {
      if (typeof onNotifyRef.current === 'function') {
        onNotifyRef.current(
          `Kho Đề đã chạm trần ${bankCapRef.current.toLocaleString()} câu! Auto-Farm tự dừng để bảo vệ dữ liệu cũ.`,
          'warning'
        );
      }
      stopFarm('bank_cap_reached');
      return undefined;
    }

    // Giữ màn hình tỉnh khi treo máy Farm
    try {
      Promise.resolve(requestWakeLock()).catch(() => {});
    } catch {
      // Bỏ qua lỗi WakeLock
    }

    // Lắng nghe sự kiện `fc:qbank-updated` đo chính xác số câu thực sự vào Kho Đề
    const handleBankUpdated = () => {
      if (!isFarmActiveRef.current || !isMountedRef.current) return;
      const latestCount = readBankCountSafe(langRef.current, bankTypeRef.current);
      setCurrentBankCount(latestCount);

      if (latestCount > baselineBankCountRef.current) {
        baselineLockedByVaultRef.current = true;
      }
      const delta = Math.max(0, latestCount - baselineBankCountRef.current);
      setVaultedCount((prev) => (prev === delta ? prev : delta));

      if (latestCount >= bankCapRef.current) {
        if (typeof onNotifyRef.current === 'function') {
          onNotifyRef.current(
            `Kho Đề đã đạt trần ${bankCapRef.current.toLocaleString()} câu! Auto-Farm tự dừng để tránh ghi đè dữ liệu cũ.`,
            'warning'
          );
        }
        stopFarm('bank_cap_reached');
      }
    };

    // Kháng Tab Background Throttling + tự xin lại WakeLock khi quay lại tab
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible' && isFarmActiveRef.current) {
        try {
          Promise.resolve(requestWakeLock()).catch(() => {});
        } catch {
          // Bỏ qua lỗi WakeLock
        }
        if (
          pendingActionKindRef.current !== null &&
          deadlineMsRef.current > 0 &&
          Date.now() >= deadlineMsRef.current
        ) {
          executePendingAction();
        }
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('fc:qbank-updated', handleBankUpdated);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Nhịp đồng hồ HUD 500ms (chỉ setState khi giây thay đổi -> 0 re-render thừa)
    clearHudTicker();
    const hudTimerId = setInterval(() => {
      if (!isFarmActiveRef.current || !isMountedRef.current) return;
      const now = Date.now();
      const nextElapsed = Math.max(
        0,
        Math.floor((now - farmStartedAtRef.current) / 1000)
      );
      setElapsedFarmSec((prev) => (prev === nextElapsed ? prev : nextElapsed));

      if (
        phaseRef.current === 'waiting_delay' &&
        pendingActionKindRef.current === 'delay_done' &&
        deadlineMsRef.current > 0
      ) {
        const remainSec = Math.max(0, Math.ceil((deadlineMsRef.current - now) / 1000));
        setNextActionCountdownSec((prev) => (prev === remainSec ? prev : remainSec));
      }
    }, AI_FARM_DEFAULTS.HUD_TICK_MS);
    hudTickerRef.current = hudTimerId;

    return () => {
      cancelled = true;
      clearInterval(hudTimerId);
      if (hudTickerRef.current === hudTimerId) {
        hudTickerRef.current = null;
      }
      clearHudTicker();
      if (typeof window !== 'undefined') {
        window.removeEventListener('fc:qbank-updated', handleBankUpdated);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [
    isFarmActive,
    safeLang,
    safeBankType,
    clearActionTimer,
    clearHudTicker,
    executePendingAction,
    stopFarm,
    updatePhaseSafe
  ]);

  // ==========================================================================
  // 5. FATAL API KEY CIRCUIT BREAKER (1/1 -> AUTO-STOP TỨC THÌ)
  // ==========================================================================
  useEffect(() => {
    if (!isFarmActive || !queueFatalError) return;
    if (typeof onNotifyRef.current === 'function') {
      onNotifyRef.current(
        `Auto-Farm đã tự dừng do lỗi API Key: ${queueFatalError}`,
        'error'
      );
    }
    stopFarm('fatal_api_key');
  }, [isFarmActive, queueFatalError, stopFarm]);

  // ==========================================================================
  // 6. ĐIỀU PHỐI MÁY TRẠNG THÁI 4 PHA THEO `roundSeq` / `isAnswered` / `ammoCount`
  // ==========================================================================
  useEffect(() => {
    if (!isFarmActive) return;

    if (isPaused) {
      clearActionTimer();
      setNextActionCountdownSec(0);
      return;
    }

    // Pha Cold Start: chưa có câu hỏi nào trên sân
    if (!hasQuestion) {
      if (ammoCount > 0 && !coldStartTriggeredRef.current) {
        updatePhaseSafe('waiting_ammo');
        if (pendingActionKindRef.current !== 'cold_start') {
          scheduleAction('cold_start', AI_FARM_DEFAULTS.AMMO_READY_BUFFER_MS);
        }
      } else {
        clearActionTimer();
        setNextActionCountdownSec(0);
        updatePhaseSafe('waiting_ammo');
      }
      return;
    }

    // Đã có câu lên sân -> mở lại cờ Cold Start cho tương lai
    coldStartTriggeredRef.current = false;

    if (isGenerating) {
      clearActionTimer();
      setNextActionCountdownSec(0);
      return;
    }

    // Pha 1 (`reading`): Câu mới chưa chốt -> đọc giả lập 0.8s–1.5s rồi tự điền ĐÚNG 100%
    if (!isAnswered) {
      if (roundSeq > 0 && solvedSeqRef.current !== roundSeq) {
        updatePhaseSafe('reading');
        setNextActionCountdownSec(0);
        if (pendingActionKindRef.current !== 'solve') {
          scheduleAction('solve', pickRandomMs(AI_FARM_DEFAULTS.READ_DELAY_RANGE_MS));
        }
      }
      return;
    }

    // Pha 2 & 3 (`waiting_delay` / `waiting_ammo`): Câu đã chốt -> chờ 5s–10s ngẫu nhiên
    if (roundSeq > 0 && advancedSeqRef.current !== roundSeq) {
      if (phaseRef.current === 'waiting_ammo') {
        // Đã hết giờ chờ 5–10s trước đó -> ngay khi có đạn thì đệm 300ms rồi chuyển câu
        if (ammoCount > 0 && pendingActionKindRef.current !== 'ammo_advance') {
          scheduleAction('ammo_advance', AI_FARM_DEFAULTS.AMMO_READY_BUFFER_MS);
        }
        return;
      }

      if (
        phaseRef.current !== 'waiting_delay' ||
        pendingActionKindRef.current !== 'delay_done'
      ) {
        updatePhaseSafe('waiting_delay');
        scheduleAction('delay_done', pickRandomMs(AI_FARM_DEFAULTS.NEXT_DELAY_RANGE_MS));
      }
    }
  }, [
    isFarmActive,
    isPaused,
    hasQuestion,
    isGenerating,
    isAnswered,
    roundSeq,
    ammoCount,
    clearActionTimer,
    scheduleAction,
    updatePhaseSafe
  ]);

  // StrictMode-safe unmount cleanup: dọn sạch 100% timer, trả WakeLock & xả IndexedDB
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearActionTimer();
      clearHudTicker();
      if (wasActiveRef.current) {
        wasActiveRef.current = false;
        try {
          releaseWakeLock();
        } catch {
          // Bỏ qua lỗi releaseWakeLock
        }
        flushBankAndLedgerSafe(langRef.current, bankTypeRef.current);
      }
    };
  }, [clearActionTimer, clearHudTicker]);

  /** @type {AiFarmStats} */
  const farmStats = {
    phase,
    nextActionCountdownSec,
    farmedRounds,
    vaultedCount,
    currentBankCount,
    bankCap,
    elapsedFarmSec,
    backoffSec: Math.max(0, Number(queueBackoffSec) || 0),
    fatalError: queueFatalError || null,
    stopReason
  };

  return {
    isFarmActive,
    phase,
    farmStats,
    stopFarm,
    flushNow
  };
};