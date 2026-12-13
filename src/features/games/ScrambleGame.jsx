// ============================================================================
// FILE 56/132: src/features/games/ScrambleGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-1 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:42 (GMT+7)
// NHIỆM VỤ: Vỏ Facade Mỏng điều phối trò chơi Ghép Câu (ScrambleGame — rút gọn
//           từ 2.517 dòng xuống ~510 dòng, -80%), lắp ráp trọn vẹn:
//           1. Bản vá Ver 2.1 (Diệt sạch 2/2 lỗi tsc & 0 cảnh báo Knip):
//              - Truyền đủ 9 tham số vào `resolveScrambleConfig` của
//                `scrambleUtils.js` để lấy trực tiếp `dataMode`, `level`,
//                `topic`, `safeLevelStr`, `safeTopicStr` (gỡ import sai
//                `getSafeTopicString`, diệt `ts(2305)`).
//              - Khớp chính xác 15/15 thuộc tính `ScrambleTaskFactoryContext`
//                (`dataMode: effectiveDataMode` thay vì `effectiveDataMode`,
//                diệt `ts(2353)` & bảo vệ runtime chế độ Câu văn `'sentence'`).
//              - Tái sử dụng `createInitialScrambleGameState` từ
//                `scrambleUtils.js` & tùy chọn `{ notifyOnLowDeck, showToast }`
//                của `buildInitialScrambleCardDeck` (17/17 exports sạch Knip).
//           2. Bộ 3 Hook Lõi Sóng 4A (`useMiniGameSession`, `useGameTimer`,
//              `useGameQueueCoordinator`) + 3 mô-đun `src/features/games/scramble/`
//              cùng toàn bộ chốt vá pháp y 4C-1 (Soft-Lock Resume, SyntheticEvent,
//              `beforeunload`, `persistNow()`, 51 Props `ScramblePlayScreen`).
// ============================================================================

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Utils } from '../../utils/helpers.js';
import {
  readAiCoreConfig,
  readFreshAiMemory
} from '../../utils/aiRuntimeUtils.js';
import { getConfiguredUiCooldown } from './common/gameHelpers.js';
import { useGameTimer } from './common/useGameTimer.js';
import { useGameQueueCoordinator } from './common/useGameQueueCoordinator.js';
import { useMiniGameSession } from './common/useMiniGameSession.js';
import { ScramblePlayScreen } from './ScrambleUI.jsx';
import {
  createInitialScrambleGameState,
  normalizeTermKey,
  getScrambleAiTimeoutMs,
  resolveScrambleConfig,
  resolveFinalStatsOverride,
  isWordLevelSplit,
  normalizeScrambleTask,
  buildShuffledChunks,
  sanitizeScrambleDeck,
  extractCleanBaseCardsFromQueue,
  sanitizeScrambleStateForSave,
  buildEmergencyScrambleFallback
} from './scramble/scrambleUtils.js';
import {
  buildInitialScrambleCardDeck,
  fetchScrambleTask
} from './scramble/scrambleTaskFactory.js';
import { useScrambleInteractions } from './scramble/useScrambleInteractions.js';

/**
 * @typedef {import('./scramble/scrambleUtils.js').ScrambleGameState} ScrambleGameState
 */

/**
 * Kiểm tra một vòng chơi Scramble đã chốt kết quả hay chưa (đúng hoặc hết 3 lượt sai).
 * @param {ScrambleGameState | null | undefined} gs
 * @returns {boolean}
 */
const isScrambleRoundSettled = (gs) =>
  Boolean(
    gs &&
      (gs.isCorrect === true ||
        (gs.isCorrect === false && (Number(gs.attempts) || 0) >= 3))
  );

// ============================================================================
// COMPONENT CHÍNH: SCRAMBLE GAME (THIN FACADE VER 2.1)
// ============================================================================
/**
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: (key: string) => string,
 *   onBack?: (sessionData?: any) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onEndGame?: (stats?: Record<string, any>) => void,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onPause?: () => void,
 *   mainColor?: string,
 *   lang?: string,
 *   onPlay?: (text: string, rate?: any, voice?: any, onEnd?: any) => void,
 *   speak?: (text: string, rate?: any, voice?: any, onEnd?: any) => void,
 *   stopSpeaking?: () => void,
 *   apiKey?: string,
 *   onBookmark?: (payload: Record<string, any>) => void,
 *   onSaveToNotebook?: (payload: Record<string, any>) => void,
 *   notebook?: Array<Record<string, any>>,
 *   isPaused?: boolean,
 *   showToast?: (msg: string, type?: string) => void,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   settings?: Record<string, any>,
 *   timerMode?: boolean,
 *   timeLimit?: number,
 *   initialDifficulty?: string,
 *   onAutoSave?: (sessionData: Record<string, any>) => void,
 *   level?: any,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   config?: Record<string, any>,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, data: Record<string, any>) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void,
 *   onUpdateCards?: (cards: Array<Record<string, any>>) => void
 * }} props
 */
export const ScrambleGame = ({
  cards = [],
  t = undefined,
  onBack = undefined,
  onQuit = undefined,
  onEndGame = undefined,
  onFinish = undefined,
  onPause = undefined,
  mainColor = 'orange',
  lang = 'en',
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  apiKey = '',
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = [],
  isPaused = false,
  showToast = undefined,
  onLogWrong = undefined,
  savedState = null,
  settings = undefined,
  timerMode = undefined,
  timeLimit = undefined,
  initialDifficulty = undefined,
  onAutoSave = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode = undefined,
  onSaveToHarvest = undefined,
  config = undefined,
  globalRetryBag = undefined,
  addToRetryBag = undefined,
  removeFromRetryBag = undefined,
  onUpdateCards = undefined
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const effectivePlay = onPlay || speak;
  const effectiveBookmark = onBookmark || onSaveToNotebook;
  const effectiveBack = onBack || onQuit;

  // ==========================================================================
  // 1. CHUẨN HÓA CẤU HÌNH & NGỮ CẢNH PHIÊN CHƠI (IMMUTABLE SNAPSHOT)
  // ==========================================================================
  const [resolvedConfig] = useState(() =>
    resolveScrambleConfig({
      config,
      lang: safeLang,
      timerMode,
      timeLimit,
      initialDifficulty,
      level,
      currentLevel,
      currentTopic,
      dataMode
    })
  );

  const {
    sourceMode,
    inputMethod,
    hardMode,
    aiMode: isAiMode,
    autoReadAnswer,
    suddenDeath,
    timerMode: effectiveTimerMode,
    timeLimit: effectiveTimeLimit,
    dataMode: effectiveDataMode,
    level: effectiveLevelInput,
    topic: effectiveTopicInput,
    safeLevelStr,
    safeTopicStr
  } = resolvedConfig;

  const isAiPowered = sourceMode === 'ai_pure' || isAiMode;

  const [difficulty] = useState(
    () =>
      savedState?.difficulty ||
      initialDifficulty ||
      (hardMode ? 'hard' : 'easy')
  );

  // Phát hiện trạng thái Resume hợp lệ + Self-Healing chống Soft-Lock từ dữ liệu lưu cũ
  const [resumeBootstrap] = useState(() => {
    const rawSavedGs = savedState?.gameState;
    if (
      !rawSavedGs ||
      savedState?._needsNextOnResume ||
      !rawSavedGs.origin?.term
    ) {
      return {
        canRestoreCurrent: false,
        initialGameState: createInitialScrambleGameState(),
        needsNextFetch: Boolean(savedState)
      };
    }

    if (isScrambleRoundSettled(rawSavedGs)) {
      return {
        canRestoreCurrent: false,
        initialGameState: createInitialScrambleGameState(),
        needsNextFetch: true
      };
    }

    try {
      const cloned = JSON.parse(JSON.stringify(rawSavedGs));
      const healed = sanitizeScrambleStateForSave(cloned, inputMethod);
      return {
        canRestoreCurrent: Boolean(healed.origin?.term),
        initialGameState: healed,
        needsNextFetch: !healed.origin?.term
      };
    } catch {
      return {
        canRestoreCurrent: false,
        initialGameState: createInitialScrambleGameState(),
        needsNextFetch: true
      };
    }
  });

  // ==========================================================================
  // 2. STATE CHÍNH & REFS ĐỒNG BỘ 0ms
  // ==========================================================================
  const [gameState, setGameState] = useState(
    () => resumeBootstrap.initialGameState
  );
  const [stats, setStats] = useState(() => ({
    correct: Number(savedState?.stats?.correct) || 0,
    wrong: Number(savedState?.stats?.wrong) || 0
  }));
  const [inputBuffer, setInputBuffer] = useState('');
  const [isGenerating, setIsGenerating] = useState(
    () => !resumeBootstrap.canRestoreCurrent
  );

  // Refs dữ liệu & callbacks ổn định
  const cardsRef = useRef(Array.isArray(cards) ? cards : []);
  const deckRef = useRef(
    sourceMode === 'card' ? sanitizeScrambleDeck(savedState?.deck || []) : []
  );
  const historyQueueRef = useRef(readFreshAiMemory());
  const globalRetryBagRef = useRef(globalRetryBag);
  const onUpdateCardsRef = useRef(onUpdateCards);
  const onEndGameRef = useRef(onEndGame);
  const onFinishRef = useRef(onFinish);
  const stopSpeakingRef = useRef(stopSpeaking);
  const showToastRef = useRef(showToast);
  const effectiveBackRef = useRef(effectiveBack);
  const isGeneratingRef = useRef(isGenerating);
  const roundSeqRef = useRef(1);
  const isTransitioningRoundRef = useRef(false);

  const retryResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const focusTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const typeInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  cardsRef.current = Array.isArray(cards) ? cards : [];
  globalRetryBagRef.current = globalRetryBag;
  onUpdateCardsRef.current = onUpdateCards;
  onEndGameRef.current = onEndGame;
  onFinishRef.current = onFinish;
  stopSpeakingRef.current = stopSpeaking;
  showToastRef.current = showToast;
  effectiveBackRef.current = effectiveBack;
  isGeneratingRef.current = isGenerating;

  const sessionConfigSnapshot = useMemo(
    () => ({
      ...(config && typeof config === 'object' ? config : {}),
      sourceMode,
      inputMethod,
      hardMode,
      aiMode: isAiMode,
      autoReadAnswer,
      suddenDeath,
      timerMode: effectiveTimerMode,
      timeLimit: effectiveTimeLimit,
      dataMode: effectiveDataMode,
      level: effectiveLevelInput,
      topic: effectiveTopicInput
    }),
    [
      autoReadAnswer,
      config,
      effectiveDataMode,
      effectiveLevelInput,
      effectiveTimeLimit,
      effectiveTimerMode,
      effectiveTopicInput,
      hardMode,
      inputMethod,
      isAiMode,
      sourceMode,
      suddenDeath
    ]
  );
  const configRef = useRef(sessionConfigSnapshot);
  configRef.current = sessionConfigSnapshot;

  const latestStateRef = useRef({
    gameState,
    stats,
    difficulty
  });
  latestStateRef.current = {
    gameState,
    stats,
    difficulty
  };

  // Ref cầu nối để buildSnapshot đọc được giá trị đồng hồ & coordinator 0ms không TDZ
  const timerSnapshotBridgeRef = useRef({
    getElapsed: () => Number(savedState?.time) || 0,
    getTimeLeft: () => effectiveTimeLimit,
    getAiWaitTime: () => Number(savedState?.aiWaitTime) || 0
  });
  const coordinatorSnapshotBridgeRef = useRef({
    getCoordinator: () => /** @type {any} */ (null)
  });

  const safeShowToast = useCallback((msg, type = 'success') => {
    const text =
      typeof msg === 'string' ? msg : String(msg?.text || msg || '');
    if (!text) return;
    if (typeof showToastRef.current === 'function') {
      showToastRef.current(text, type);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.globalShowToast === 'function'
    ) {
      window.globalShowToast(text, type);
    }
  }, []);

  const clearLocalTransientTimers = useCallback(() => {
    if (retryResetTimerRef.current !== null) {
      clearTimeout(retryResetTimerRef.current);
      retryResetTimerRef.current = null;
    }
    if (focusTimerRef.current !== null) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  }, []);

  // ==========================================================================
  // 3. BẢN CHỤP PHIÊN CHƠI (VÁ SOFT-LOCK RESUME + THU HỒI ĐẠN SẠCH)
  // ==========================================================================
  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [snapshotOpts] */
    (snapshotOpts = {}) => {
      const cur = latestStateRef.current;
      if (!cur?.gameState?.origin) return null;

      const settled = isScrambleRoundSettled(cur.gameState);
      const needsNext = Boolean(
        snapshotOpts?.penalizedOnExit ||
          snapshotOpts?._needsNextOnResume ||
          settled
      );
      const sanitizedGameState = sanitizeScrambleStateForSave(
        cur.gameState,
        inputMethod
      );
      const activeCoord = coordinatorSnapshotBridgeRef.current.getCoordinator();
      const mergedDeck =
        sourceMode === 'card'
          ? sanitizeScrambleDeck([
              ...extractCleanBaseCardsFromQueue(activeCoord),
              ...(Array.isArray(deckRef.current) ? deckRef.current : [])
            ])
          : [];

      const rawSnapshot = {
        gameState: sanitizedGameState,
        stats: {
          correct: Number(cur.stats?.correct) || 0,
          wrong: Number(cur.stats?.wrong) || 0
        },
        time: timerSnapshotBridgeRef.current.getElapsed(),
        difficulty: cur.difficulty || difficulty,
        deck: mergedDeck,
        timeLeft: timerSnapshotBridgeRef.current.getTimeLeft(),
        aiWaitTime: timerSnapshotBridgeRef.current.getAiWaitTime(),
        _needsNextOnResume: needsNext
      };

      try {
        return JSON.parse(JSON.stringify(rawSnapshot));
      } catch {
        return rawSnapshot;
      }
    },
    [difficulty, inputMethod, sourceMode]
  );

  // ==========================================================================
  // 4. LẮP RÁP BỘ 3 HOOK LÕI SÓNG 4A + SUB-HOOK TƯƠNG TÁC
  // ==========================================================================
  const {
    isMountedRef,
    hasExitedRef,
    markExited,
    persistNow,
    scheduleAutoSave,
    applyExitPenalty,
    recordMistakeAndRetry,
    removeRetryTerm,
    harvestSafe
  } = useMiniGameSession({
    gameType: 'scramble',
    configRef,
    onAutoSave,
    onLogWrong,
    addToRetryBag,
    removeFromRetryBag,
    onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    enableBeforeUnload: true,
    exitDisciplineMode: 'standard',
    isQuestionExposed: () => Boolean(latestStateRef.current?.gameState?.origin),
    isAnswered: () => isScrambleRoundSettled(latestStateRef.current?.gameState),
    canPeriodicAutoSave: () =>
      Boolean(
        !isGeneratingRef.current && latestStateRef.current?.gameState?.origin
      ),
    getExitPenaltyContext: () => {
      const origin = latestStateRef.current?.gameState?.origin;
      if (!origin) return null;
      return {
        currentCard: origin,
        rawQuestionData: origin,
        extraTags: [difficulty, sourceMode],
        skippedTerm: String(origin.term || '')
      };
    },
    onExitPenalized: () => {
      const cur = latestStateRef.current;
      if (!cur) return;
      latestStateRef.current = {
        ...cur,
        stats: {
          correct: Number(cur.stats?.correct) || 0,
          wrong: (Number(cur.stats?.wrong) || 0) + 1
        }
      };
    },
    buildSnapshot: buildSessionSnapshot,
    historyRef: historyQueueRef
  });

  const initialRestoredTimeLeft = useMemo(() => {
    const savedTL = Number(savedState?.timeLeft);
    return resumeBootstrap.canRestoreCurrent &&
      Number.isFinite(savedTL) &&
      savedTL > 0
      ? savedTL
      : effectiveTimeLimit;
  }, [
    effectiveTimeLimit,
    resumeBootstrap.canRestoreCurrent,
    savedState?.timeLeft
  ]);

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
    toggleResultPause,
    aiWaitTime,
    aiWaitTimeRef,
    startAiWaitCooldown,
    clearAiWaitTimer,
    onTimeUpRef,
    cleanupTimers
  } = useGameTimer({
    initialTimeLeft: initialRestoredTimeLeft,
    timerMode: effectiveTimerMode,
    isRoundActive: Boolean(
      !isGenerating && gameState.origin && gameState.isCorrect === null
    ),
    isPaused,
    trackElapsed: true,
    isElapsedActive: Boolean(!isGenerating && gameState.origin),
    initialElapsed: Number(savedState?.time) || 0,
    stepMs: 1000,
    isAiPowered,
    aiCooldownDefaultSec: 9,
    isMountedRef,
    hasExitedRef
  });

  timerSnapshotBridgeRef.current = {
    getElapsed: () => elapsedTimeRef.current,
    getTimeLeft: () => timeLeftRef.current,
    getAiWaitTime: () => aiWaitTimeRef.current
  };

  const {
    coordinatorRef,
    ammoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    scheduleBoot,
    cancelBoot
  } = useGameQueueCoordinator({
    mode: 'single',
    isMountedRef
  });

  coordinatorSnapshotBridgeRef.current = {
    getCoordinator: () => coordinatorRef.current
  };

  const scheduleAutoSaveFast = useCallback(() => {
    scheduleAutoSave({}, 150);
  }, [scheduleAutoSave]);

  const {
    isListening,
    toggleMic,
    stopRecognitionSafely,
    showExplainModal,
    setShowExplainModal,
    aiExplanation,
    isAiExplaining,
    handleExplain,
    onDragStart,
    onDragEnter,
    onDragEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    resetInteractionsForRound,
    cleanupInteractions
  } = useScrambleInteractions({
    safeLang,
    mainColor,
    apiKey,
    isPaused,
    isGenerating,
    gameState,
    setGameState,
    setInputBuffer,
    showToast: safeShowToast,
    scheduleAutoSave: scheduleAutoSaveFast,
    isMountedRef,
    hasExitedRef
  });

  // ==========================================================================
  // 5. NHÀ MÁY NẠP ĐẠN & NẠP VÒNG CHƠI (KHỚP 15/15 ScrambleTaskFactoryContext)
  // ==========================================================================
  const fetchTask = useCallback(
    () =>
      fetchScrambleTask({
        sourceMode,
        inputMethod,
        difficulty,
        isAiMode,
        dataMode: effectiveDataMode,
        safeLang,
        safeLevelStr,
        safeTopicStr,
        apiKey,
        cardsRef,
        deckRef,
        globalRetryBagRef,
        historyQueueRef,
        onUpdateCardsRef,
        harvestSafe
      }),
    [
      apiKey,
      difficulty,
      effectiveDataMode,
      harvestSafe,
      inputMethod,
      isAiMode,
      safeLang,
      safeLevelStr,
      safeTopicStr,
      sourceMode
    ]
  );

  const fetchTaskRef = useRef(fetchTask);
  fetchTaskRef.current = fetchTask;

  const applyRoundData = useCallback(
    /** @param {any} rawTask */
    (rawTask) => {
      const normalized = normalizeScrambleTask(
        rawTask,
        safeLang,
        effectiveDataMode,
        inputMethod
      );
      if (!normalized) return false;

      roundSeqRef.current += 1;
      const finalChunks =
        inputMethod === 'tap'
          ? buildShuffledChunks(normalized.parts, roundSeqRef.current)
          : [];

      /** @type {ScrambleGameState} */
      const nextGs = {
        origin: normalized.origin,
        chunks: finalChunks,
        userAnswer: [],
        isCorrect: null,
        attempts: 0,
        isAiGenerated: normalized.isAiGenerated,
        _isRescued: normalized._isRescued
      };

      latestStateRef.current = {
        ...latestStateRef.current,
        gameState: nextGs
      };
      setGameState(nextGs);
      setIsGenerating(false);
      isGeneratingRef.current = false;
      resetTimeLeft(effectiveTimeLimit);

      const currentCooldown = isAiPowered ? getConfiguredUiCooldown(9) : 0;
      if (currentCooldown > 0) {
        startAiWaitCooldown(currentCooldown);
      } else {
        clearAiWaitTimer();
      }
      return true;
    },
    [
      clearAiWaitTimer,
      effectiveDataMode,
      effectiveTimeLimit,
      inputMethod,
      isAiPowered,
      resetTimeLeft,
      safeLang,
      startAiWaitCooldown
    ]
  );

  // ==========================================================================
  // 6. KẾT THÚC VÁN (VÁ SYNTHETICEVENT) & CHUYỂN VÒNG
  // ==========================================================================
  const handleEndGameInternal = useCallback(
    /** @param {any} [overrideStats] */
    (overrideStats = null) => {
      if (hasExitedRef.current) return;
      markExited();
      cancelBoot();
      clearLocalTransientTimers();
      cleanupInteractions();
      cleanupTimers();
      destroyCoordinator({ silent: true });

      if (typeof stopSpeakingRef.current === 'function') {
        stopSpeakingRef.current();
      }

      const finalStats = resolveFinalStatsOverride(overrideStats, {
        correct: Number(latestStateRef.current?.stats?.correct) || 0,
        wrong: Number(latestStateRef.current?.stats?.wrong) || 0,
        time: elapsedTimeRef.current
      });

      if (typeof onFinishRef.current === 'function') {
        onFinishRef.current(
          finalStats.correct,
          finalStats.time,
          finalStats.wrong
        );
      } else if (typeof onEndGameRef.current === 'function') {
        onEndGameRef.current(finalStats);
      }
    },
    [
      cancelBoot,
      cleanupInteractions,
      cleanupTimers,
      clearLocalTransientTimers,
      destroyCoordinator,
      elapsedTimeRef,
      hasExitedRef,
      markExited
    ]
  );

  const nextRound = useCallback(async () => {
    if (
      isGeneratingRef.current ||
      isTransitioningRoundRef.current ||
      !isMountedRef.current ||
      hasExitedRef.current
    ) {
      return;
    }

    isTransitioningRoundRef.current = true;
    clearLocalTransientTimers();
    stopResultCountdown({ resetPause: true });
    resetInteractionsForRound();
    setInputBuffer('');
    resetTimeLeft(effectiveTimeLimit);

    if (inputMethod === 'type') {
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        typeInputRef.current?.focus();
      }, 100);
    }

    try {
      const isOfflineFastTrack = sourceMode === 'card' && !isAiMode;
      const aiTimeoutMs = getScrambleAiTimeoutMs();

      if (!coordinatorRef.current) {
        const { maxAmmo } = readAiCoreConfig({ defaultMaxAmmo: 4 });
        mountCoordinator(() => fetchTaskRef.current(), maxAmmo);
      }

      const immediateData = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });

      if (immediateData && applyRoundData(immediateData)) {
        scheduleAutoSaveFast();
        return;
      }

      setIsGenerating(true);
      isGeneratingRef.current = true;
      await maintainQueue({
        isInitial: false,
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });

      if (!isMountedRef.current || hasExitedRef.current) return;

      let fetchedData = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });

      if (!fetchedData) {
        fetchedData = buildEmergencyScrambleFallback(
          safeLang,
          safeLevelStr,
          difficulty,
          inputMethod,
          effectiveDataMode
        );
      }

      if (applyRoundData(fetchedData)) {
        scheduleAutoSaveFast();
      } else {
        safeShowToast('Lỗi tải vòng mới. Buộc kết thúc.', 'error');
        setIsGenerating(false);
        isGeneratingRef.current = false;
        handleEndGameInternal();
      }
    } finally {
      isTransitioningRoundRef.current = false;
    }
  }, [
    applyRoundData,
    clearLocalTransientTimers,
    coordinatorRef,
    difficulty,
    effectiveDataMode,
    effectiveTimeLimit,
    handleEndGameInternal,
    hasExitedRef,
    inputMethod,
    isAiMode,
    isMountedRef,
    maintainQueue,
    mountCoordinator,
    popAndMaintain,
    resetInteractionsForRound,
    resetTimeLeft,
    safeLang,
    safeLevelStr,
    safeShowToast,
    scheduleAutoSaveFast,
    sourceMode,
    stopResultCountdown
  ]);

  const nextRoundRef = useRef(nextRound);
  nextRoundRef.current = nextRound;

  const proceedToNext = useCallback(
    /** @param {number} defaultDelayMs */
    (defaultDelayMs) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      let delaySec = Math.max(1, Math.ceil(defaultDelayMs / 1000));
      if (aiWaitTimeRef.current > delaySec) {
        delaySec = aiWaitTimeRef.current;
      }
      startResultCountdown(() => {
        nextRoundRef.current();
      }, { durationSec: delaySec });
    },
    [aiWaitTimeRef, hasExitedRef, isMountedRef, startResultCountdown]
  );

  // ==========================================================================
  // 7. VÒNG ĐỜI KHỞI ĐỘNG & PHỤC HỒI (CHUẨN REACT 18 STRICTMODE — 0 RE-BOOT)
  // ==========================================================================
  useEffect(() => {
    const cancelScheduledBoot = scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const { maxAmmo } = readAiCoreConfig({ defaultMaxAmmo: 4 });
      const aiTimeoutMs = getScrambleAiTimeoutMs();
      const isOfflineFastTrack = sourceMode === 'card' && !isAiMode;

      // Nhánh 1: Phục hồi từ savedState
      if (savedState && savedState.gameState) {
        if (sourceMode === 'card') {
          const restoredDeck = sanitizeScrambleDeck(savedState.deck || []);
          deckRef.current =
            restoredDeck.length > 0
              ? restoredDeck
              : buildInitialScrambleCardDeck(
                  cardsRef.current,
                  safeLang,
                  effectiveDataMode,
                  safeLevelStr
                );
        } else {
          deckRef.current = [];
        }

        mountCoordinator(() => fetchTaskRef.current(), maxAmmo);

        const savedWaitSec = Number(savedState.aiWaitTime) || 0;
        if (resumeBootstrap.canRestoreCurrent && savedWaitSec > 0) {
          startAiWaitCooldown(savedWaitSec);
        }

        if (resumeBootstrap.needsNextFetch) {
          setIsGenerating(true);
          isGeneratingRef.current = true;
          await maintainQueue({
            isInitial: false,
            timeoutMs: aiTimeoutMs,
            isOfflineFastTrack
          });
          if (isCancelled() || hasExitedRef.current) return;

          let data = popAndMaintain({
            timeoutMs: aiTimeoutMs,
            isOfflineFastTrack
          });
          if (!data) {
            data = buildEmergencyScrambleFallback(
              safeLang,
              safeLevelStr,
              difficulty,
              inputMethod,
              effectiveDataMode
            );
          }

          if (applyRoundData(data)) {
            scheduleAutoSaveFast();
          } else {
            setIsGenerating(false);
            isGeneratingRef.current = false;
            handleEndGameInternal({
              correct: Number(savedState?.stats?.correct) || 0,
              wrong: Number(savedState?.stats?.wrong) || 0,
              time: Number(savedState?.time) || 0
            });
          }
        } else {
          // Đã khôi phục sẵn câu hiện tại -> chỉ nạp đạn ngầm cho vòng sau
          maintainQueue({
            isInitial: false,
            timeoutMs: aiTimeoutMs,
            isOfflineFastTrack
          }).catch(() => {});
        }
        return;
      }

      // Nhánh 2: Khởi tạo ván mới
      setIsGenerating(true);
      isGeneratingRef.current = true;
      setStats({ correct: 0, wrong: 0 });
      resetElapsedTime(0);

      if (sourceMode === 'card') {
        deckRef.current = buildInitialScrambleCardDeck(
          cardsRef.current,
          safeLang,
          effectiveDataMode,
          safeLevelStr,
          { notifyOnLowDeck: true, showToast: safeShowToast }
        );
      } else {
        deckRef.current = [];
      }

      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);
      await maintainQueue({
        isInitial: true,
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });

      if (isCancelled() || hasExitedRef.current) return;

      let firstData = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });

      if (!firstData) {
        safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        firstData = buildEmergencyScrambleFallback(
          safeLang,
          safeLevelStr,
          difficulty,
          inputMethod,
          effectiveDataMode
        );
      }

      if (applyRoundData(firstData)) {
        scheduleAutoSaveFast();
      } else {
        safeShowToast('Lỗi tải dữ liệu ban đầu. Buộc kết thúc.', 'error');
        setIsGenerating(false);
        isGeneratingRef.current = false;
        handleEndGameInternal({ correct: 0, wrong: 0, time: 0 });
      }
    }, 50);

    return () => {
      cancelScheduledBoot();
      clearLocalTransientTimers();
    };
    // Khởi tạo đúng 1 lần theo vòng đời phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 8. XỬ LÝ BỎ QUA, CHẤM ĐIỂM, CHỌN/GỠ THẺ & THOÁT VỀ MENU
  // ==========================================================================
  const handleSkip = useCallback(
    (isTimeout = false) => {
      if (isGenerating || isPaused || gameState.isCorrect !== null) return;
      if (!gameState.origin) return;

      clearLocalTransientTimers();
      stopRecognitionSafely(true);

      recordMistakeAndRetry({
        mistakeTarget: gameState.origin,
        retryPayload: gameState.origin,
        extraTags: [difficulty, sourceMode]
      });

      const nextStats = {
        correct: Number(latestStateRef.current?.stats?.correct) || 0,
        wrong: (Number(latestStateRef.current?.stats?.wrong) || 0) + 1
      };
      /** @type {ScrambleGameState} */
      const nextGs = {
        ...gameState,
        isCorrect: false,
        attempts: 3
      };

      latestStateRef.current = {
        ...latestStateRef.current,
        gameState: nextGs,
        stats: nextStats
      };
      setStats(nextStats);
      setGameState(nextGs);

      if (isTimeout) safeShowToast('Hết giờ! (+1 Sai)', 'error');
      else safeShowToast('Đã bỏ qua (+1 Sai)', 'error');

      proceedToNext(5000);
      if (typeof effectivePlay === 'function' && gameState.origin?.term) {
        effectivePlay(gameState.origin.term);
      }
      persistNow({ _needsNextOnResume: true });
    },
    [
      clearLocalTransientTimers,
      difficulty,
      effectivePlay,
      gameState,
      isGenerating,
      isPaused,
      persistNow,
      proceedToNext,
      recordMistakeAndRetry,
      safeShowToast,
      sourceMode,
      stopRecognitionSafely
    ]
  );

  // Nối đồng hồ hết giờ 0-TDZ cho `useGameTimer`
  onTimeUpRef.current = () => {
    handleSkip(true);
  };

  const handleToggleResultPause = useCallback(() => {
    toggleResultPause(() => {
      if (isScrambleRoundSettled(latestStateRef.current?.gameState)) {
        nextRoundRef.current();
      }
    });
  }, [toggleResultPause]);

  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    cancelBoot();
    clearLocalTransientTimers();
    cleanupInteractions();

    if (typeof stopSpeakingRef.current === 'function') {
      stopSpeakingRef.current();
    }

    // Nếu thoát khi đang tải câu đầu tiên (chưa có origin) -> thoát sạch không phạt, không lưu ghost session
    if (!latestStateRef.current?.gameState?.origin) {
      markExited();
      cleanupTimers();
      destroyCoordinator({ silent: true });
      if (typeof effectiveBackRef.current === 'function') {
        effectiveBackRef.current(null);
      }
      return;
    }

    const { penalized } = applyExitPenalty('early_exit');
    if (penalized) {
      safeShowToast('Thoát ngang bị tính 1 lỗi sai!', 'warning');
    }

    // Chụp snapshot TRƯỚC khi destroyCoordinator để thu hồi toàn bộ thẻ sạch còn trong hàng đợi
    const sessionData = buildSessionSnapshot({ penalizedOnExit: penalized });

    markExited();
    cleanupTimers();
    destroyCoordinator({ silent: true });

    if (typeof effectiveBackRef.current === 'function') {
      effectiveBackRef.current(sessionData);
    }
  }, [
    applyExitPenalty,
    buildSessionSnapshot,
    cancelBoot,
    cleanupInteractions,
    cleanupTimers,
    clearLocalTransientTimers,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    safeShowToast
  ]);

  const handlePickChunk = useCallback(
    /** @param {any} chunk */
    (chunk) => {
      if (!chunk || isPaused || isGenerating || gameState.isCorrect !== null) {
        return;
      }
      setGameState((prev) => {
        if (prev.isCorrect !== null) return prev;
        return {
          ...prev,
          userAnswer: [
            ...(Array.isArray(prev.userAnswer) ? prev.userAnswer : []),
            chunk
          ],
          chunks: (Array.isArray(prev.chunks) ? prev.chunks : []).filter(
            (c) => c.id !== chunk.id
          )
        };
      });
      scheduleAutoSaveFast();
    },
    [gameState.isCorrect, isGenerating, isPaused, scheduleAutoSaveFast]
  );

  const handleUnpickChunk = useCallback(
    /** @param {any} chunk */
    (chunk) => {
      if (!chunk || isPaused || isGenerating || gameState.isCorrect !== null) {
        return;
      }
      setGameState((prev) => {
        if (prev.isCorrect !== null) return prev;
        return {
          ...prev,
          userAnswer: (Array.isArray(prev.userAnswer)
            ? prev.userAnswer
            : []
          ).filter((c) => c.id !== chunk.id),
          chunks: chunk.isPunct
            ? Array.isArray(prev.chunks)
              ? prev.chunks
              : []
            : [...(Array.isArray(prev.chunks) ? prev.chunks : []), chunk]
        };
      });
      scheduleAutoSaveFast();
    },
    [gameState.isCorrect, isGenerating, isPaused, scheduleAutoSaveFast]
  );

  const handleAddPunctuation = useCallback(
    /** @param {string} punct */
    (punct) => {
      if (
        !gameState.origin ||
        isPaused ||
        isGenerating ||
        gameState.isCorrect !== null
      ) {
        return;
      }
      setGameState((prev) => {
        if (prev.isCorrect !== null) return prev;
        return {
          ...prev,
          userAnswer: [
            ...(Array.isArray(prev.userAnswer) ? prev.userAnswer : []),
            {
              id:
                'punct-' +
                String(Date.now()) +
                '-' +
                Math.random().toString(36).slice(2, 8),
              text: punct,
              isPunct: true
            }
          ]
        };
      });
      scheduleAutoSaveFast();
    },
    [
      gameState.isCorrect,
      gameState.origin,
      isGenerating,
      isPaused,
      scheduleAutoSaveFast
    ]
  );

  const checkAnswer = useCallback(() => {
    if (
      !gameState.origin ||
      isPaused ||
      isGenerating ||
      gameState.isCorrect !== null
    ) {
      return;
    }

    stopRecognitionSafely(true);

    const normFn =
      Utils && typeof Utils.advancedNormalize === 'function'
        ? Utils.advancedNormalize
        : /** @param {string} s */ (s) => normalizeTermKey(s);

    let isCorrect = false;
    if (inputMethod === 'type' || inputMethod === 'voice') {
      isCorrect =
        normFn(inputBuffer, safeLang) ===
        normFn(gameState.origin.term, safeLang);
    } else if (inputMethod === 'tap') {
      const wordLevel = isWordLevelSplit(
        gameState.origin.term,
        safeLang,
        effectiveDataMode
      );
      const separator = wordLevel ? ' ' : '';
      const userString = (Array.isArray(gameState.userAnswer)
        ? gameState.userAnswer
        : []
      )
        .map((c) => c.text)
        .join(separator);
      isCorrect =
        normFn(userString, safeLang) ===
        normFn(gameState.origin.term, safeLang);
    }

    if (isCorrect) {
      if ((Number(gameState.attempts) || 0) === 0) {
        removeRetryTerm(String(gameState.origin.term || ''));
      }
      const nextStats = {
        correct: (Number(latestStateRef.current?.stats?.correct) || 0) + 1,
        wrong: Number(latestStateRef.current?.stats?.wrong) || 0
      };
      /** @type {ScrambleGameState} */
      const nextGs = { ...gameState, isCorrect: true };

      latestStateRef.current = {
        ...latestStateRef.current,
        gameState: nextGs,
        stats: nextStats
      };
      setGameState(nextGs);
      setStats(nextStats);
      proceedToNext(3000);
      if (autoReadAnswer && typeof effectivePlay === 'function') {
        effectivePlay(gameState.origin.term);
      }
      persistNow({ _needsNextOnResume: true });
      return;
    }

    // Sai: áp dụng Sudden Death ép lên 3 lượt sai nếu đang bật
    const newAttempts = suddenDeath
      ? 3
      : (Number(gameState.attempts) || 0) + 1;
    /** @type {ScrambleGameState} */
    const nextGs = {
      ...gameState,
      isCorrect: false,
      attempts: newAttempts
    };

    if (newAttempts >= 3) {
      recordMistakeAndRetry({
        mistakeTarget: gameState.origin,
        retryPayload: gameState.origin,
        extraTags: [difficulty, sourceMode]
      });
      const nextStats = {
        correct: Number(latestStateRef.current?.stats?.correct) || 0,
        wrong: (Number(latestStateRef.current?.stats?.wrong) || 0) + 1
      };
      latestStateRef.current = {
        ...latestStateRef.current,
        gameState: nextGs,
        stats: nextStats
      };
      setGameState(nextGs);
      setStats(nextStats);
      proceedToNext(5000);
      if (typeof effectivePlay === 'function') {
        effectivePlay(gameState.origin.term);
      }
      persistNow({ _needsNextOnResume: true });
      return;
    }

    latestStateRef.current = {
      ...latestStateRef.current,
      gameState: nextGs
    };
    setGameState(nextGs);

    if (newAttempts === 2) {
      if (difficulty !== 'hard' && typeof effectivePlay === 'function') {
        effectivePlay(gameState.origin.term);
        safeShowToast('Sai rồi, nghe lại và thử lại nhé!', 'warning');
      } else {
        safeShowToast('Sai rồi, hãy thử lại!', 'warning');
      }
    } else {
      safeShowToast('Sai rồi, hãy thử lại!', 'warning');
    }

    if (retryResetTimerRef.current !== null) {
      clearTimeout(retryResetTimerRef.current);
    }
    retryResetTimerRef.current = setTimeout(() => {
      retryResetTimerRef.current = null;
      if (!isMountedRef.current || hasExitedRef.current) return;
      setGameState((prev) => {
        if (prev.isCorrect === true || (Number(prev.attempts) || 0) >= 3) {
          return prev;
        }
        const combinedChunks = [
          ...(Array.isArray(prev.chunks) ? prev.chunks : []),
          ...(Array.isArray(prev.userAnswer) ? prev.userAnswer : []).filter(
            (c) => !c.isPunct
          )
        ];
        return {
          ...prev,
          isCorrect: null,
          userAnswer: inputMethod === 'tap' ? [] : prev.userAnswer,
          chunks:
            inputMethod === 'tap'
              ? Utils && typeof Utils.shuffleArray === 'function'
                ? Utils.shuffleArray(combinedChunks)
                : combinedChunks
              : prev.chunks
        };
      });
      if (inputMethod === 'type' || inputMethod === 'voice') {
        setInputBuffer('');
      }
      if (inputMethod === 'type') {
        if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current);
        focusTimerRef.current = setTimeout(() => {
          focusTimerRef.current = null;
          typeInputRef.current?.focus();
        }, 50);
      }
    }, 1200);

    scheduleAutoSaveFast();
  }, [
    autoReadAnswer,
    difficulty,
    effectiveDataMode,
    effectivePlay,
    gameState,
    hasExitedRef,
    inputBuffer,
    inputMethod,
    isGenerating,
    isMountedRef,
    isPaused,
    persistNow,
    proceedToNext,
    recordMistakeAndRetry,
    removeRetryTerm,
    safeLang,
    safeShowToast,
    scheduleAutoSaveFast,
    sourceMode,
    stopRecognitionSafely,
    suddenDeath
  ]);

  // Đối khớp Bookmark chuẩn Unicode NFC O(1)
  const notebookKeySet = useMemo(() => {
    const set = new Set();
    if (Array.isArray(notebook)) {
      notebook.forEach((item) => {
        const key = normalizeTermKey(item?.term);
        if (key) set.add(key);
      });
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    const key = normalizeTermKey(gameState.origin?.term);
    return Boolean(key && notebookKeySet.has(key));
  }, [gameState.origin?.term, notebookKeySet]);

  const triggerAutoSaveNow = useCallback(() => {
    persistNow();
  }, [persistNow]);

  return (
    <ScramblePlayScreen
      t={t}
      mainColor={mainColor}
      lang={safeLang}
      settings={settings}
      config={sessionConfigSnapshot}
      isPaused={isPaused}
      timerMode={effectiveTimerMode}
      timeLimit={effectiveTimeLimit}
      timeLeft={timeLeft}
      time={elapsedTime}
      inputMethod={inputMethod}
      isGenerating={isGenerating}
      aiCountdown={0}
      gameState={gameState}
      setGameState={setGameState}
      onPickChunk={handlePickChunk}
      onUnpickChunk={handleUnpickChunk}
      stats={stats}
      difficulty={difficulty}
      inputBuffer={inputBuffer}
      setInputBuffer={setInputBuffer}
      typeInputRef={typeInputRef}
      isListening={isListening}
      showExplainModal={showExplainModal}
      setShowExplainModal={setShowExplainModal}
      aiExplanation={aiExplanation}
      isAiExplaining={isAiExplaining}
      onBack={handleSaveAndBack}
      onEndGame={handleEndGameInternal}
      onPause={onPause}
      onPlay={effectivePlay}
      onBookmark={effectiveBookmark}
      triggerAutoSave={triggerAutoSaveNow}
      checkAnswer={checkAnswer}
      toggleMic={toggleMic}
      handleSkip={handleSkip}
      onDragStart={onDragStart}
      onDragEnter={onDragEnter}
      onDragEnd={onDragEnd}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      handleExplain={handleExplain}
      nextRound={nextRound}
      isBookmarked={isBookmarked}
      handleAddPunctuation={handleAddPunctuation}
      resultTimer={resultTimer}
      isResultPaused={isResultPaused}
      toggleResultPause={handleToggleResultPause}
      queueLength={ammoCount}
      aiWaitTime={aiWaitTime}
    />
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).ScrambleGame = ScrambleGame;
  /** @type {any} */ (window).Block5_4_ScrambleGame = ScrambleGame;
}

export default ScrambleGame;