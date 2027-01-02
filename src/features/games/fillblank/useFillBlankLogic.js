// ============================================================================
// FILE: src/features/games/fillblank/useFillBlankLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Vỏ Facade Mỏng Điều phối Điền Từ
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:12 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~400 dòng < 650 — đóng nợ 1.371 dòng theo quy_uoc.md
//           Mục 7.1, 1/1 named export, 0 export default thừa -> Knip = 0, sạch
//           tsc & Radar R05/R06A/R06B = 0, Zero Breaking Changes với FillBlankGame):
//           1. Lắp ráp 2 Sub-Hook chuyên trách vừa giải phẫu:
//              - `useFillBlankRoundEngine` (`Ver 1.0`): Hàng đợi QueueEngine,
//                Boot/Resume StrictMode 50ms, Cold-Start Auto-Bootstrap, `roundSeq`.
//              - `useFillBlankInteractions` (`Ver 1.0`): Chấm điểm 2/2/1, BOT tự
//                điền đúng 100%, khóa `markPlayed` (F1), "Xóa & Cấm" & xả IDB.
//           2. Tích hợp động cơ `useAiFarmController` (`Ver 1.0`) dùng chung cho
//              chế độ `Auto-Farm AI` vô hạn (băng đạn 2 viên, giãn nhịp 5–10s,
//              Hot-Toggle `handleToggleFarmMode` / `handleStopFarm` không mất đạn,
//              tự tắt `timerMode`/AutoSave/Anti-Cheat khi Farm — F12).
//           3. Bảo toàn 100% toàn bộ 28 thuộc tính đầu ra Ver 1.6 và bổ sung
//              `isFarmMode`, `canToggleFarmMode`, `farmStats`, `handleToggleFarmMode`,
//              `handleStopFarm` cho `FillBlankPlayScreen (Ver 1.5)`.
// ============================================================================

import { useState, useRef, useCallback } from 'react';
import { readFreshAiMemory } from '../../../utils/aiRuntimeUtils.js';
import { resolveActiveApiKey } from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import { useAiFarmController } from '../common/useAiFarmController.js';
import {
  toSafeLang,
  normalizeFillBlankQuestion,
  buildFillBlankRetryPayload,
  resolveFillBlankConfig,
  sanitizeFillBlankStatusForSave
} from './fillBlankUtils.js';
import { useFillBlankRoundEngine } from './useFillBlankRoundEngine.js';
import { useFillBlankInteractions } from './useFillBlankInteractions.js';

/**
 * @typedef {import('./fillBlankUtils.js').FillBlankQuestion} FillBlankQuestion
 * @typedef {import('./fillBlankUtils.js').FillBlankCheckStatus} FillBlankCheckStatus
 */

/**
 * Vỏ Facade mỏng quản lý toàn bộ trạng thái, hàng đợi 4 chế độ nguồn,
 * chế độ `Auto-Farm AI` vô hạn (Hot-Toggle mượt mà), phanh AI `Option A` động,
 * đánh dấu LRP `markPlayed`, "Xóa & Cấm" và tự lưu cho trò chơi Điền Từ.
 *
 * @param {Array<Record<string, any>>} [cards=[]]
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useFillBlankLogic = (cards = [], config = {}, callbacks = {}) => {
  /** @type {Record<string, any>} */
  const cfg = config && typeof config === 'object' ? config : {};
  /** @type {Record<string, any>} */
  const cbs = callbacks && typeof callbacks === 'object' ? callbacks : {};

  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(cfg.safeLang || cfg.lang);
  const savedState =
    cfg.savedState && typeof cfg.savedState === 'object' ? cfg.savedState : null;
  const savedFillBlank =
    savedState?.fillBlankState && typeof savedState.fillBlankState === 'object'
      ? savedState.fillBlankState
      : null;

  const resolved = resolveFillBlankConfig({
    savedState,
    config: cfg,
    currentLevel: cfg.level,
    currentTopic: cfg.topic,
    dataMode: cfg.dataMode,
    isAiMode: Boolean(cfg.effectiveAiMode ?? cfg.isAiMode ?? cfg.aiMode),
    safeLang
  });

  const {
    sourceMode,
    isBankOnly,
    isBankHybrid,
    effectiveAiMode,
    timerMode,
    effectiveTimeLimit
  } = resolved;
  const resolvedMaxAttempts =
    Number(resolved.maxAttempts) || (resolved.isHellMode ? 1 : 2);
  const isPaused = Boolean(cfg.isPaused);
  const globalRetryBag = cfg.globalRetryBag || null;
  const canToggleFarmMode = sourceMode === 'ai_pure';

  // Kiểm tra phiên lưu có câu hỏi đang làm dở hợp lệ để khôi phục ngay
  const initialRestoredQuestion = (() => {
    if (!savedFillBlank) return null;
    const savedStatus = sanitizeFillBlankStatusForSave(savedFillBlank.checkStatus);
    const savedNeedsNext = Boolean(
      savedFillBlank._needsNextOnResume ||
        savedStatus === 'correct' ||
        savedStatus === 'wrong' ||
        !savedFillBlank.currentQuestion
    );
    if (savedNeedsNext) return null;
    return normalizeFillBlankQuestion(
      savedFillBlank.currentQuestion,
      savedFillBlank.currentQuestion?.origin || null,
      safeLang
    );
  })();
  const hasRestorableActiveQuestion = Boolean(initialRestoredQuestion);

  // ==========================================================================
  // 1. STATE CHÍNH & REFS ĐỒNG BỘ 0ms
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => FillBlankQuestion | null} */ (() => initialRestoredQuestion)
  );
  const [inputBuffer, setInputBuffer] = useState(() =>
    hasRestorableActiveQuestion ? String(savedFillBlank?.inputBuffer || '') : ''
  );
  const [checkStatus, setCheckStatus] = useState(
    /** @type {() => FillBlankCheckStatus} */ (() =>
      hasRestorableActiveQuestion
        ? sanitizeFillBlankStatusForSave(savedFillBlank?.checkStatus)
        : 'idle')
  );
  const [attempts, setAttempts] = useState(() => {
    if (!hasRestorableActiveQuestion) return 0;
    const rawSavedAttempts = Math.max(0, Number(savedFillBlank?.attempts) || 0);
    return Math.min(rawSavedAttempts, Math.max(0, resolvedMaxAttempts - 1));
  });
  const [score, setScore] = useState(() =>
    savedFillBlank ? Number(savedFillBlank.score) || 0 : 0
  );
  const [combo, setCombo] = useState(() =>
    savedFillBlank ? Math.max(1, Number(savedFillBlank.combo) || 1) : 1
  );
  const [playedCount, setPlayedCount] = useState(() =>
    savedFillBlank ? Number(savedFillBlank.playedCount) || 0 : 0
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(() =>
    savedFillBlank ? Number(savedFillBlank.correctCount) || 0 : 0
  );
  const [wrongCount, setWrongCount] = useState(() =>
    savedFillBlank ? Number(savedFillBlank.wrongCount) || 0 : 0
  );
  const [isGenerating, setIsGenerating] = useState(() => !hasRestorableActiveQuestion);
  const [isCurrentBlacklisted, setIsCurrentBlacklisted] = useState(false);
  const [isFarmMode, setIsFarmMode] = useState(() =>
    Boolean(canToggleFarmMode && resolved.farmMode)
  );
  const [roundSeq, setRoundSeq] = useState(() => (hasRestorableActiveQuestion ? 1 : 0));

  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const configRef = useRef({});
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const callbacksRef = useRef({});
  /** @type {import('react').MutableRefObject<Array<Record<string, any>>>} */
  const enrichedCardsRef = useRef(Array.isArray(cards) ? cards : []);
  /** @type {import('react').MutableRefObject<Array<Record<string, any>>>} */
  const deckRef = useRef([]);
  /** @type {import('react').MutableRefObject<Record<string, any> | null>} */
  const globalRetryBagRef = useRef(globalRetryBag);
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const sessionBankServedIdsRef = useRef(new Set());
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const sessionBankServedHashesRef = useRef(new Set());
  /** @type {import('react').MutableRefObject<number>} */
  const cardMaskTierCursorRef = useRef(0);
  /** @type {import('react').MutableRefObject<string[]>} */
  const historyQueueRef = useRef(readFreshAiMemory());
  const isInitializingRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const isGeneratingRef = useRef(isGenerating);
  const isPausedRef = useRef(isPaused);
  const isCurrentBlacklistedRef = useRef(isCurrentBlacklisted);
  const isFarmModeRef = useRef(isFarmMode);
  const needsNextOnExitRef = useRef(false);
  const roundSeqRef = useRef(roundSeq);
  const retryResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const latestStateRef = useRef({});

  // Đồng bộ Refs tức thời 0ms trong thân render
  configRef.current = {
    ...cfg,
    ...resolved,
    farmMode: isFarmMode,
    maxAttempts: resolvedMaxAttempts,
    lang: safeLang,
    safeLang,
    apiKey: String(cfg.apiKey || ''),
    isPaused
  };
  callbacksRef.current = cbs;
  enrichedCardsRef.current = Array.isArray(cards) ? cards : [];
  globalRetryBagRef.current = globalRetryBag;
  isGeneratingRef.current = isGenerating;
  isPausedRef.current = isPaused;
  isCurrentBlacklistedRef.current = isCurrentBlacklisted;
  isFarmModeRef.current = isFarmMode;
  roundSeqRef.current = roundSeq;

  /** @type {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} */
  const buildSnapshotRef = useRef(() => null);
  /** @type {import('react').MutableRefObject<() => void>} */
  const nextRoundRef = useRef(() => {});
  /** @type {import('react').MutableRefObject<() => void>} */
  const handleTimeoutRef = useRef(() => {});
  /** @type {import('react').MutableRefObject<() => void>} */
  const flushFarmNowRef = useRef(() => {});
  const onTimeUpRef = useRef(
    /** @type {(() => void) | null} */ (() => {
      handleTimeoutRef.current();
    })
  );

  const clearRetryResetTimer = useCallback(() => {
    if (retryResetTimerRef.current !== null) {
      clearTimeout(retryResetTimerRef.current);
      retryResetTimerRef.current = null;
    }
  }, []);

  const safeShowToast = useCallback(
    /** @param {any} msg @param {string} [type='success'] */
    (msg, type = 'success') => {
      const text =
        typeof msg === 'string'
          ? msg
          : msg && typeof msg.text === 'string'
            ? msg.text
            : '';
      if (!text) return;

      const cbShowToast = callbacksRef.current?.showToast;
      if (typeof cbShowToast === 'function') {
        cbShowToast(text, type);
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(text, type);
      }
    },
    []
  );

  // Chốt chặn tuyệt đối không đẩy thẻ cứu hộ (`_isRescued`), câu Blacklist hoặc lúc Farm vào `RetryBag`
  const safeAddToRetryBag = useCallback(
    /** @param {string} gameType @param {any} payload */
    (gameType, payload) => {
      if (
        isFarmModeRef.current ||
        !payload ||
        payload._isRescued ||
        payload.origin?._isRescued ||
        isCurrentBlacklistedRef.current
      ) {
        return;
      }
      const addFn = callbacksRef.current?.addToRetryBag;
      if (typeof addFn !== 'function') return;
      try {
        addFn(gameType, payload);
      } catch (err) {
        console.warn('[useFillBlankLogic] addToRetryBag warning:', err);
      }
    },
    []
  );

  // ==========================================================================
  // 2. LẮP RÁP BỘ HOOK LÕI (SESSION ANTI-CHEAT 4 CỔNG + TIMER PHANH OPTION A)
  // ==========================================================================
  const session = useMiniGameSession({
    gameType: 'fillblank',
    configRef,
    onAutoSave: cbs.onAutoSave,
    onLogWrong: cbs.onLogWrong,
    addToRetryBag: safeAddToRetryBag,
    removeFromRetryBag: cbs.removeFromRetryBag,
    onSaveToHarvest: cbs.onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    exitDisciplineMode: 'standard',
    enableBeforeUnload: true,
    historyRef: historyQueueRef,
    // Chốt F12: Tắt Anti-Cheat 4 cổng & AutoSave định kỳ khi đang Auto-Farm AI
    isQuestionExposed: () =>
      Boolean(
        !isFarmModeRef.current &&
          !isGeneratingRef.current &&
          latestStateRef.current?.currentQuestion
      ),
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'correct' || st === 'wrong';
    },
    canPeriodicAutoSave: () =>
      Boolean(
        !isFarmModeRef.current &&
          !isGeneratingRef.current &&
          latestStateRef.current?.currentQuestion
      ),
    getExitPenaltyContext: () => {
      if (isFarmModeRef.current) return null;
      const curQ = latestStateRef.current?.currentQuestion;
      if (!curQ) return null;
      const retryPayload = buildFillBlankRetryPayload(curQ) || curQ;
      return {
        currentCard: curQ,
        rawQuestionData: retryPayload,
        extraTags: [configRef.current.safeLevelString, configRef.current.sourceMode],
        skippedTerm: String(curQ.origin?.term || curQ.targetWord || '')
      };
    },
    onExitPenalized: () => {
      const cur = latestStateRef.current;
      cur.wrongCount = (Number(cur.wrongCount) || 0) + 1;
      cur.combo = 1;
      needsNextOnExitRef.current = true;
    },
    buildSnapshot: (opts) => buildSnapshotRef.current(opts)
  });

  const {
    isMountedRef,
    hasExitedRef,
    markExited,
    persistNow,
    scheduleAutoSave,
    cancelScheduledAutoSave,
    applyExitPenalty,
    harvestSafe
  } = session;

  const hasActiveApiKeyNow = Boolean(resolveActiveApiKey(cfg.apiKey));
  const initialTimeLeftValue = (() => {
    const savedTl = Number(savedFillBlank?.timeLeft);
    if (hasRestorableActiveQuestion && Number.isFinite(savedTl) && savedTl > 0) {
      return Math.min(savedTl, effectiveTimeLimit);
    }
    return effectiveTimeLimit;
  })();

  // Phanh AI động: tắt cho `bank_only`, câu rút từ Kho Đề và khi đang Auto-Farm AI (F3)
  const isCurrentAiThrottled = Boolean(
    !isBankOnly &&
      !isFarmMode &&
      effectiveAiMode &&
      hasActiveApiKeyNow &&
      !currentQuestion?._fromQuestionBank
  );

  const timer = useGameTimer({
    initialTimeLeft: initialTimeLeftValue,
    // Chốt F12: Đóng băng đồng hồ đếm ngược 15s/30s khi đang Auto-Farm AI
    timerMode: Boolean(timerMode && !isFarmMode),
    isRoundActive:
      !isGenerating &&
      Boolean(currentQuestion) &&
      (checkStatus === 'idle' || checkStatus === 'wrong_retry'),
    isPaused,
    trackElapsed: true,
    isElapsedActive: !isGenerating,
    initialElapsed: savedFillBlank ? Number(savedFillBlank.time) || 0 : 0,
    stepMs: 1000,
    isAiPowered: isCurrentAiThrottled,
    aiCooldownDefaultSec: 9,
    isMountedRef,
    hasExitedRef,
    onTimeUpRef
  });

  const {
    timeLeft,
    timeLeftRef,
    resetTimeLeft,
    elapsedTime,
    elapsedTimeRef,
    resetElapsedTime,
    resultTimer,
    isResultPaused,
    startResultCountdown,
    stopResultCountdown,
    toggleResultPause: rawToggleResultPause,
    aiWaitTime,
    aiWaitTimeRef,
    aiCooldownUntilRef,
    startAiWaitCooldown,
    clearAiWaitTimer,
    cleanupTimers
  } = timer;

  latestStateRef.current = {
    currentQuestion,
    inputBuffer,
    checkStatus,
    attempts,
    score,
    combo,
    playedCount,
    time: elapsedTimeRef.current,
    correctCount,
    wrongCount,
    deck: deckRef.current,
    timeLeft: timeLeftRef.current,
    aiWaitTime: aiWaitTimeRef.current
  };

  const isAiCooldownLocked = useCallback(() => {
    return (
      aiCooldownUntilRef.current > Date.now() ||
      (aiCooldownUntilRef.current === 0 && Number(aiWaitTimeRef.current) > 0)
    );
  }, [aiCooldownUntilRef, aiWaitTimeRef]);

  // ==========================================================================
  // 3. LẮP RÁP 2 SUB-HOOK CHUYÊN TRÁCH (ROUND ENGINE + INTERACTIONS)
  // ==========================================================================
  const roundEngine = useFillBlankRoundEngine({
    sourceMode,
    isBankHybrid,
    savedFillBlank,
    initialRestoredQuestion,
    hasRestorableActiveQuestion,
    configRef,
    enrichedCardsRef,
    deckRef,
    globalRetryBagRef,
    sessionBankServedIdsRef,
    sessionBankServedHashesRef,
    cardMaskTierCursorRef,
    historyQueueRef,
    isInitializingRef,
    isTransitioningRef,
    isGeneratingRef,
    isCurrentBlacklistedRef,
    isFarmModeRef,
    needsNextOnExitRef,
    roundSeqRef,
    latestStateRef,
    isMountedRef,
    hasExitedRef,
    buildSnapshotRef,
    nextRoundRef,
    setCurrentQuestion,
    setInputBuffer,
    setCheckStatus,
    setAttempts,
    setScore,
    setCombo,
    setPlayedCount,
    setCorrectCount,
    setWrongCount,
    setIsGenerating,
    setIsCurrentBlacklisted,
    setRoundSeq,
    isAiCooldownLocked,
    resetTimeLeft,
    resetElapsedTime,
    timeLeftRef,
    elapsedTimeRef,
    aiWaitTimeRef,
    stopResultCountdown,
    startAiWaitCooldown,
    clearAiWaitTimer,
    cleanupTimers,
    clearRetryResetTimer,
    scheduleAutoSave,
    harvestSafe,
    safeShowToast
  });

  const {
    aiAmmoCount,
    isQueueFetching,
    queueBackoffSec,
    queueFatalError,
    applyFarmQueueOptions,
    nextRound,
    pullColdStartFirstQuestion,
    destroyCoordinator
  } = roundEngine;

  const interactions = useFillBlankInteractions({
    configRef,
    callbacksRef,
    sessionBankServedIdsRef,
    sessionBankServedHashesRef,
    isGeneratingRef,
    isPausedRef,
    isCurrentBlacklistedRef,
    isFarmModeRef,
    latestStateRef,
    isMountedRef,
    hasExitedRef,
    retryResetTimerRef,
    buildSnapshotRef,
    nextRoundRef,
    handleTimeoutRef,
    flushFarmNowRef,
    elapsedTimeRef,
    aiWaitTimeRef,
    aiCooldownUntilRef,
    setInputBuffer,
    setCheckStatus,
    setAttempts,
    setScore,
    setCombo,
    setCorrectCount,
    setWrongCount,
    setIsCurrentBlacklisted,
    isAiCooldownLocked,
    safeAddToRetryBag,
    safeShowToast,
    clearRetryResetTimer,
    startResultCountdown,
    rawToggleResultPause,
    cleanupTimers,
    markExited,
    persistNow,
    scheduleAutoSave,
    cancelScheduledAutoSave,
    applyExitPenalty,
    destroyCoordinator
  });

  const {
    handleBlacklistCurrentQuestion,
    handleAutoSolveForFarm,
    checkAnswer,
    handleSkip,
    toggleResultPause,
    handleSaveAndBack,
    handleEndGameInternal
  } = interactions;

  // ==========================================================================
  // 4. HOT-TOGGLE & BỘ NÃO `useAiFarmController` DÙNG CHUNG (KHÔNG MẤT ĐẠN AI)
  // ==========================================================================
  const handleToggleFarmMode = useCallback(
    /** @param {boolean} nextEnabled */
    (nextEnabled) => {
      if (!canToggleFarmMode || hasExitedRef.current) return;
      const targetActive = Boolean(nextEnabled);

      if (targetActive && !resolveActiveApiKey(configRef.current.apiKey)) {
        safeShowToast(
          'Chưa cấu hình API Key — vui lòng nạp Key trước khi bật Farm AI!',
          'error'
        );
        return;
      }

      isFarmModeRef.current = targetActive;
      configRef.current.farmMode = targetActive;
      setIsFarmMode(targetActive);
      applyFarmQueueOptions(targetActive);

      // Nếu bật Farm trên câu đã hồi sinh từ Resume mà roundSeq = 0 -> đẩy lên 1
      if (targetActive && latestStateRef.current.currentQuestion && roundSeqRef.current === 0) {
        roundSeqRef.current = 1;
        setRoundSeq(1);
      }
    },
    [applyFarmQueueOptions, canToggleFarmMode, hasExitedRef, safeShowToast]
  );

  const handleFarmDisabledByController = useCallback(
    /** @param {import('../common/useAiFarmController.js').AiFarmStopReason} reason */
    (reason) => {
      if (isFarmModeRef.current) {
        isFarmModeRef.current = false;
        configRef.current.farmMode = false;
        setIsFarmMode(false);
        applyFarmQueueOptions(false);
      }
      // Nếu dừng Farm chủ động khi đang ở màn Cold-Start chưa có câu -> kéo câu đầu để chơi tay mượt
      if (
        reason === 'user_stopped' &&
        !latestStateRef.current.currentQuestion &&
        !isGeneratingRef.current &&
        !hasExitedRef.current
      ) {
        nextRoundRef.current();
      }
    },
    [applyFarmQueueOptions, hasExitedRef]
  );

  const farm = useAiFarmController({
    enabled: isFarmMode && canToggleFarmMode,
    lang: safeLang,
    bankType: 'sentence',
    roundSeq,
    hasQuestion: Boolean(currentQuestion),
    isAnswered: checkStatus === 'correct' || checkStatus === 'wrong',
    isGenerating,
    isPaused,
    ammoCount: aiAmmoCount,
    queueBackoffSec,
    queueFatalError,
    onAutoSolveCurrent: handleAutoSolveForFarm,
    onAdvanceNext: nextRound,
    onColdStartReady: pullColdStartFirstQuestion,
    onDisableFarm: handleFarmDisabledByController,
    onNotify: safeShowToast
  });

  flushFarmNowRef.current = farm.flushNow;

  const handleStopFarm = useCallback(() => {
    farm.stopFarm('user_stopped');
    safeShowToast('Đã dừng Auto-Farm AI và lưu an toàn Kho Đề xuống đĩa.', 'info');
  }, [farm, safeShowToast]);

  // Bảo toàn đủ 28 thuộc tính Ver 1.6 + bổ sung 5 thuộc tính Auto-Farm AI
  return {
    currentQuestion,
    inputBuffer,
    setInputBuffer,
    checkStatus,
    attempts,
    time: elapsedTime,
    score,
    combo,
    playedCount,
    isFinished,
    isGenerating,
    aiCountdown: 0,
    correctCount,
    wrongCount,
    resultTimer,
    isResultPaused,
    toggleResultPause,
    timeLeft,
    aiAmmoCount,
    aiWaitTime,
    isQueueFetching,
    isCurrentBlacklisted,
    handleBlacklistCurrentQuestion,
    isFarmMode,
    canToggleFarmMode,
    farmStats: farm.farmStats,
    handleToggleFarmMode,
    handleStopFarm,
    checkAnswer,
    handleNext: nextRound,
    handleSkip,
    handleSaveAndBack,
    handleEndGameInternal
  };
};