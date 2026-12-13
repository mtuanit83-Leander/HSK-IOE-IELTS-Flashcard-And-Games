// ============================================================================
// FILE 61c/132: src/features/games/spotmistake/useSpotMistakeLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/SpotMistake) — Đợt 4C-1 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:59 (GMT+7)
// NHIỆM VỤ: Động cơ Sub-Hook quản lý toàn bộ vòng đời trò chơi Tìm Lỗi Sai
//           (Spot Mistake — 1/1 named export, 0 export default thừa):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A: `useGameTimer` (đếm
//              ngược câu hỏi, đếm tăng `time`, đồng hồ kết quả & phanh AI
//              wall-clock), `useGameQueueCoordinator` (1 điểm `mountCoordinator`
//              duy nhất chuẩn StrictMode 50ms) và `useMiniGameSession` (khóa
//              `hasExitedRef`, `beforeunload`, `persistNow`, `harvestSafe`).
//           2. Vá đồng bộ toàn bộ lỗi pháp y của bản gốc Ver 1.1:
//              - Bổ sung `hasExitedRef` & `beforeunload` bảo vệ kỷ luật thoát
//                ngang (bảo toàn luật không phạt khi thoát ở 0/0 chưa chạm câu 1).
//              - Bổ sung `aiAuxRunIdRef` + `runWithTimeout` chống Race Condition
//                ghi đè lời giải AI giữa 2 câu tại `handleRequestHint` &
//                `handleExplain`.
//              - Vá bẫy `SyntheticEvent` xóa trắng điểm tại `handleEndGameInternal`
//                bằng `resolveFinalStatsOverride`.
//           3. Bảo toàn 100% 34 trường trả về cho `SpotMistakePlayScreen` cùng
//              Smart Overlap & Chấm điểm Thẩm thấu Toàn câu (F14).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { readAiCoreConfig, runWithTimeout } from '../../../utils/aiRuntimeUtils.js';
import { callGeminiApi, explainSentenceGrammar } from '../../../services/geminiApi.js';
import {
  normalizeLevelAndTopic,
  getConfiguredUiCooldown,
  resolveActiveApiKey,
  playGameSFX
} from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  safeAddTotalTokens,
  resolveFinalStatsOverride,
  buildQuestionChunks,
  reconstructCorrectText,
  normalizeSpotMistakeData,
  buildSpotRetryPayload,
  buildSpotHintPrompt,
  buildSpotExplainPrompt,
  evaluateSpotOverlap,
  evaluateSpotCorrection
} from './spotMistakeUtils.js';
import {
  buildInitialSpotCardDeck,
  buildHardFallbackSpotData,
  fetchSpotMistakeTask
} from './spotMistakeTaskFactory.js';

/**
 * @typedef {import('./spotMistakeUtils.js').SpotChunk} SpotChunk
 * @typedef {import('./spotMistakeUtils.js').SpotQuestionData} SpotQuestionData
 */

/**
 * Hook quản lý toàn bộ state, hàng đợi AI/Offline, chấm điểm, đồng hồ và tự lưu
 * cho trò chơi Tìm Lỗi Sai (Spot Mistake).
 *
 * @param {Array<Record<string, any>>} [cards=[]]
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useSpotMistakeLogic = (cards = [], config = {}, callbacks = {}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = config?.lang === 'zh' ? 'zh' : 'en';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = config?.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  /** @type {'easy' | 'hard'} */
  const difficulty = config?.difficulty === 'hard' ? 'hard' : 'easy';
  const isHardMode = difficulty === 'hard';
  const effectiveAiMode = Boolean(
    sourceMode === 'ai_pure' ||
      (sourceMode === 'card' && isHardMode) ||
      config?.isAiMode ||
      config?.aiMode
  );
  const timerMode = Boolean(config?.timerMode);
  const effectiveTimeLimit =
    Number.isFinite(Number(config?.timeLimit)) && Number(config?.timeLimit) > 0
      ? Number(config?.timeLimit)
      : 30;
  const savedState = config?.savedState || null;
  const savedSM = savedState?.spotMistakeState || null;

  const hasRestoredQuestion = Boolean(
    savedSM &&
      !savedSM._needsNextOnResume &&
      savedSM.checkStatus !== 'success' &&
      savedSM.checkStatus !== 'failed' &&
      savedSM.currentQuestion &&
      savedSM.currentQuestion.wrongSentence
  );

  // ==========================================================================
  // 1. STATE CHƠI GAME (KHÔI PHỤC AN TOÀN TỪ SAVED STATE)
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => SpotQuestionData | null} */ (() => {
      if (!hasRestoredQuestion) return null;
      return (
        normalizeSpotMistakeData(savedSM.currentQuestion) ||
        savedSM.currentQuestion
      );
    })
  );

  const [chunks, setChunks] = useState(
    /** @type {() => SpotChunk[]} */ (() => {
      if (!hasRestoredQuestion) return [];
      if (Array.isArray(savedSM.chunks) && savedSM.chunks.length > 0) {
        return savedSM.chunks;
      }
      return buildQuestionChunks(savedSM.currentQuestion);
    })
  );

  const [stage, setStage] = useState(() =>
    hasRestoredQuestion ? savedSM.stage || 'spot' : 'spot'
  );
  const [selectedIndices, setSelectedIndices] = useState(
    /** @type {() => number[]} */ (() =>
      hasRestoredQuestion && Array.isArray(savedSM.selectedIndices)
        ? savedSM.selectedIndices
        : [])
  );
  const [inputBuffer, setInputBuffer] = useState(() =>
    hasRestoredQuestion ? String(savedSM.inputBuffer || '') : ''
  );
  const [checkStatus, setCheckStatus] = useState(() => {
    if (!hasRestoredQuestion) return 'idle';
    // Làm sạch trạng thái nháy sai tạm thời nếu người chơi đóng giữa chừng
    if (savedSM.checkStatus === 'wrong_spot') return 'idle';
    if (savedSM.checkStatus === 'wrong_correct') return 'correct_spot';
    return savedSM.checkStatus || 'idle';
  });
  const [attempts, setAttempts] = useState(() =>
    hasRestoredQuestion ? Number(savedSM.attempts) || 0 : 0
  );
  const [score, setScore] = useState(() => Number(savedSM?.score) || 0);
  const [combo, setCombo] = useState(() =>
    Math.max(1, Number(savedSM?.combo) || 1)
  );
  const [playedCount, setPlayedCount] = useState(
    () => Number(savedSM?.playedCount) || 0
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(
    () => Number(savedSM?.correctCount) || 0
  );
  const [wrongCount, setWrongCount] = useState(
    () => Number(savedSM?.wrongCount) || 0
  );
  const [isGenerating, setIsGenerating] = useState(() => !hasRestoredQuestion);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isAiExplaining, setIsAiExplaining] = useState(false);

  // ==========================================================================
  // 2. REFS ĐỒNG BỘ 0ms (CHỐNG STALE CLOSURE & KHÔNG TÁI TẠO FETCHTASK)
  // ==========================================================================
  /** @type {Record<string, any>} */
  const resolvedHookConfig = {
    ...config,
    lang: safeLang,
    sourceMode,
    difficulty,
    isHardMode,
    effectiveAiMode,
    timerMode,
    timeLimit: effectiveTimeLimit,
    dataMode: config?.dataMode === 'vocab' ? 'vocab' : 'sentence',
    level: config?.level,
    topic: config?.topic,
    apiKey: config?.apiKey || ''
  };

  const configRef = useRef(resolvedHookConfig);
  configRef.current = resolvedHookConfig;

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const enrichedCardsRef = useRef(Array.isArray(cards) ? cards : []);
  enrichedCardsRef.current = Array.isArray(cards) ? cards : [];

  const globalRetryBagRef = useRef(config?.globalRetryBag || {});
  globalRetryBagRef.current = config?.globalRetryBag || {};

  const isMutedRef = useRef(Boolean(config?.isMuted));
  isMutedRef.current = Boolean(config?.isMuted);

  const deckRef = useRef(/** @type {Array<Record<string, any>>} */ ([]));
  const isInitializingRef = useRef(false);
  const isTransitioningRoundRef = useRef(false);
  const isTimeoutHandledRef = useRef(false);
  const aiAuxRunIdRef = useRef(0);
  const feedbackTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const onTimeUpRef = useRef(/** @type {(() => void) | null} */ (null));
  const nextRoundRef = useRef(/** @type {() => void} */ (() => {}));

  const latestStateRef = useRef(/** @type {Record<string, any>} */ ({}));
  const drainPendingToDeckRef = useRef(
    /** @type {(deck: Array<Record<string, any>>) => Array<Record<string, any>>} */ (
      (d) => d
    )
  );

  // Toast an toàn: ưu tiên prop showToast từ GameView (0 lệ thuộc window.globalShowToast)
  const safeShowToast = useCallback((msg, type = 'success') => {
    const text = typeof msg === 'string' ? msg : String(msg?.text || '');
    if (!text) return;
    const fn = callbacksRef.current?.showToast;
    if (typeof fn === 'function') {
      fn(text, type);
    }
  }, []);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  // ==========================================================================
  // 3. BỘ 3 HOOK LÕI SÓNG 4A (SESSION · QUEUE · TIMER)
  // ==========================================================================
  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [overrides={}] */
    (overrides = {}) => {
      const cur = latestStateRef.current;
      const mergedDeck = drainPendingToDeckRef.current(deckRef.current);
      const isResolved =
        cur.checkStatus === 'success' || cur.checkStatus === 'failed';
      const needsNext =
        overrides._needsNextOnResume !== undefined
          ? Boolean(overrides._needsNextOnResume)
          : Boolean(
              overrides.penalizedOnExit || cur._penalizedOnExit || isResolved
            );

      const safeStatus =
        cur.checkStatus === 'wrong_spot'
          ? 'idle'
          : cur.checkStatus === 'wrong_correct'
            ? 'correct_spot'
            : cur.checkStatus || 'idle';

      return {
        spotMistakeState: {
          currentQuestion: needsNext ? null : cur.currentQuestion,
          chunks: needsNext ? [] : cur.chunks,
          stage: needsNext ? 'spot' : cur.stage,
          selectedIndices: needsNext ? [] : cur.selectedIndices,
          inputBuffer: needsNext ? '' : cur.inputBuffer,
          checkStatus: needsNext ? 'idle' : safeStatus,
          attempts: needsNext ? 0 : cur.attempts,
          score: cur.score || 0,
          combo: Math.max(1, cur.combo || 1),
          playedCount: cur.playedCount || 0,
          time: cur.time || 0,
          correctCount: cur.correctCount || 0,
          wrongCount: cur.wrongCount || 0,
          timeLeft: needsNext ? configRef.current.timeLimit : cur.timeLeft,
          aiWaitTime: needsNext ? 0 : cur.aiWaitTime,
          deck: mergedDeck,
          _needsNextOnResume: needsNext,
          ...overrides
        },
        config: {
          sourceMode: configRef.current.sourceMode,
          difficulty: configRef.current.difficulty,
          timerMode: configRef.current.timerMode,
          timeLimit: configRef.current.timeLimit,
          dataMode: configRef.current.dataMode || 'sentence',
          level: configRef.current.level,
          topic: configRef.current.topic,
          aiMode: configRef.current.effectiveAiMode
        }
      };
    },
    []
  );

  const session = useMiniGameSession({
    gameType: 'spotmistake',
    configRef,
    onAutoSave: (snapshot) => {
      if (typeof callbacksRef.current?.onAutoSave === 'function') {
        callbacksRef.current.onAutoSave(snapshot);
      }
    },
    onLogWrong: (mistakeCard) => {
      if (typeof callbacksRef.current?.onLogWrong === 'function') {
        callbacksRef.current.onLogWrong(mistakeCard);
      }
    },
    addToRetryBag: (gType, payload) => {
      if (typeof callbacksRef.current?.addToRetryBag === 'function') {
        callbacksRef.current.addToRetryBag(gType, payload);
      }
    },
    removeFromRetryBag: (gType, term) => {
      if (typeof callbacksRef.current?.removeFromRetryBag === 'function') {
        callbacksRef.current.removeFromRetryBag(gType, term);
      }
    },
    onSaveToHarvest: (levelKey, data) => {
      if (typeof callbacksRef.current?.onSaveToHarvest === 'function') {
        callbacksRef.current.onSaveToHarvest(levelKey, data);
      }
    },
    autoSaveIntervalMs: 5000,
    enableBeforeUnload: true,
    exitDisciplineMode: 'standard',
    // Bảo toàn 100% luật cũ SpotMistake: chưa chạm gì ở câu đầu 0/0 thì không phạt thoát ngang
    isQuestionExposed: () => {
      const cur = latestStateRef.current;
      const totalAnswered = (cur.correctCount || 0) + (cur.wrongCount || 0);
      return Boolean(
        cur.currentQuestion &&
          (totalAnswered > 0 ||
            (Array.isArray(cur.selectedIndices) &&
              cur.selectedIndices.length > 0) ||
            cur.stage === 'correct')
      );
    },
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'success' || st === 'failed';
    },
    canPeriodicAutoSave: () => Boolean(latestStateRef.current?.currentQuestion),
    getExitPenaltyContext: () => {
      const cur = latestStateRef.current;
      if (!cur.currentQuestion) return null;
      const cfg = configRef.current;
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        cfg.lang
      );
      const retryPayload = buildSpotRetryPayload(cur.currentQuestion, cur.chunks);
      return {
        currentCard: cur.currentQuestion,
        rawQuestionData: retryPayload || cur.currentQuestion,
        extraTags: [pickedLevel || safeLevelString, cfg.sourceMode],
        skippedTerm:
          reconstructCorrectText(cur.currentQuestion, cur.chunks, false) ||
          cur.currentQuestion.wrongSentence
      };
    },
    onExitPenalized: () => {
      const cur = latestStateRef.current;
      latestStateRef.current = {
        ...cur,
        wrongCount: (cur.wrongCount || 0) + 1,
        combo: 1,
        _penalizedOnExit: true
      };
    },
    buildSnapshot: (snapshotOpts) => buildSessionSnapshot(snapshotOpts || {})
  });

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
  } = session;

  const queue = useGameQueueCoordinator({
    mode: 'single',
    isMountedRef
  });

  const {
    ammoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    drainPendingToDeck,
    scheduleBoot,
    cancelBoot
  } = queue;

  drainPendingToDeckRef.current = drainPendingToDeck;

  const isRoundActive = Boolean(
    !isGenerating &&
      currentQuestion &&
      checkStatus !== 'success' &&
      checkStatus !== 'failed'
  );
  const isElapsedActive = Boolean(!isGenerating && currentQuestion);

  const timer = useGameTimer({
    initialTimeLeft:
      hasRestoredQuestion &&
      Number.isFinite(Number(savedSM?.timeLeft)) &&
      Number(savedSM?.timeLeft) > 0
        ? Number(savedSM.timeLeft)
        : effectiveTimeLimit,
    timerMode,
    isRoundActive,
    isPaused: false,
    trackElapsed: true,
    isElapsedActive,
    initialElapsed: Number(savedSM?.time) || 0,
    stepMs: 1000,
    isAiPowered: sourceMode === 'ai_pure' || effectiveAiMode,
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
    resultTimer,
    isResultPaused,
    startResultCountdown,
    stopResultCountdown,
    toggleResultPause: rawToggleResultPause,
    aiWaitTime,
    aiWaitTimeRef,
    startAiWaitCooldown,
    clearAiWaitTimer,
    cleanupTimers
  } = timer;

  // Đồng bộ 0ms bảng chiếu mới nhất cho Auto-Save, Timeout, Exit & EndGame
  latestStateRef.current = {
    currentQuestion,
    chunks,
    stage,
    selectedIndices,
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
    aiWaitTime: aiWaitTimeRef.current,
    _penalizedOnExit: Boolean(latestStateRef.current?._penalizedOnExit)
  };

  // Dọn dẹp feedbackTimer & hủy request AI phụ khi unmount
  useEffect(() => {
    return () => {
      aiAuxRunIdRef.current += 1;
      clearFeedbackTimer();
    };
  }, [clearFeedbackTimer]);

  // ==========================================================================
  // 4. ĐƯỜNG ỐNG NẠP ĐẠN & CỨU HỘ (ỦY THÁC CHO spotMistakeTaskFactory.js)
  // ==========================================================================
  const getHardFallback = useCallback(
    () =>
      buildHardFallbackSpotData({
        configRef,
        deckRef,
        showToast: safeShowToast
      }),
    [safeShowToast]
  );

  const fetchTask = useCallback(
    () =>
      fetchSpotMistakeTask({
        configRef,
        enrichedCardsRef,
        deckRef,
        globalRetryBagRef,
        isInitializingRef,
        showToast: safeShowToast,
        harvestSafe
      }),
    [harvestSafe, safeShowToast]
  );

  const fetchTaskRef = useRef(fetchTask);
  fetchTaskRef.current = fetchTask;

  // ==========================================================================
  // 5. GHI LỖI SAI & TÚI NHÁP THỐNG NHẤT (CHUẨN EN/CJK)
  // ==========================================================================
  const recordSpotFailure = useCallback(
    /**
     * @param {SpotQuestionData | null | undefined} question
     * @param {SpotChunk[]} currentChunks
     */
    (question, currentChunks) => {
      if (!question) return;
      const cfg = configRef.current;
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        cfg.lang
      );
      const retryPayload = buildSpotRetryPayload(question, currentChunks);
      // Gắn bản tái dựng câu chuẩn gạch chân để không lệ thuộc String.replace đơn thuần
      const underlinedSentence = reconstructCorrectText(
        question,
        currentChunks,
        true
      );
      const mistakeTarget = {
        ...question,
        wrongSentence: underlinedSentence || question.wrongSentence,
        wrongWord: ''
      };

      recordMistakeAndRetry({
        mistakeTarget,
        retryPayload: retryPayload || question,
        extraTags: [pickedLevel || safeLevelString, cfg.sourceMode]
      });
    },
    [recordMistakeAndRetry]
  );

  // ==========================================================================
  // 6. NẠP CÂU HỎI MỚI, KẾT THÚC VÁN & CHUYỂN VÒNG
  // ==========================================================================
  const setupQuestion = useCallback(
    /** @param {any} rawData */
    (rawData) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const data = normalizeSpotMistakeData(rawData) || getHardFallback();
      if (!data) return;

      clearFeedbackTimer();
      stopResultCountdown({ resetPause: true });
      aiAuxRunIdRef.current += 1;
      isTimeoutHandledRef.current = false;

      const nextChunks = buildQuestionChunks(data);
      const nextTimeLimit = configRef.current.timeLimit;

      setCurrentQuestion(data);
      setChunks(nextChunks);
      setStage('spot');
      setSelectedIndices([]);
      setInputBuffer('');
      setCheckStatus('idle');
      setAttempts(0);
      setIsTranslating(false);
      setIsAiExplaining(false);
      resetTimeLeft(nextTimeLimit);
      setIsGenerating(false);

      const currentCooldown =
        configRef.current.sourceMode === 'ai_pure' ||
        configRef.current.effectiveAiMode
          ? getConfiguredUiCooldown(9)
          : 0;
      if (currentCooldown > 0) {
        startAiWaitCooldown(currentCooldown);
      } else {
        clearAiWaitTimer();
      }

      latestStateRef.current = {
        ...latestStateRef.current,
        currentQuestion: data,
        chunks: nextChunks,
        stage: 'spot',
        selectedIndices: [],
        inputBuffer: '',
        checkStatus: 'idle',
        attempts: 0,
        timeLeft: nextTimeLimit,
        aiWaitTime: currentCooldown,
        _penalizedOnExit: false
      };

      scheduleAutoSave({}, 150);
    },
    [
      clearAiWaitTimer,
      clearFeedbackTimer,
      getHardFallback,
      hasExitedRef,
      isMountedRef,
      resetTimeLeft,
      scheduleAutoSave,
      startAiWaitCooldown,
      stopResultCountdown
    ]
  );

  const proceedToNext = useCallback(
    /** @param {number} defaultDelaySec */
    (defaultDelaySec) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      let delaySec = Number(defaultDelaySec) || 6;
      if (aiWaitTimeRef.current > delaySec) {
        delaySec = aiWaitTimeRef.current;
      }
      if (delaySec < 1) delaySec = 1;
      startResultCountdown(
        () => {
          nextRoundRef.current();
        },
        { durationSec: delaySec }
      );
    },
    [aiWaitTimeRef, hasExitedRef, isMountedRef, startResultCountdown]
  );

  const handleEndGameInternal = useCallback(
    /** @param {any} [statsOverride] */
    (statsOverride = undefined) => {
      if (hasExitedRef.current) return;
      const cur = latestStateRef.current;
      // Khiên chống SyntheticEvent khi gắn trực tiếp onClick={handleEndGameInternal}
      const finalStats = resolveFinalStatsOverride(statsOverride, {
        correct: cur.correctCount || 0,
        wrong: cur.wrongCount || 0,
        time: elapsedTimeRef.current || cur.time || 0
      });

      markExited();
      aiAuxRunIdRef.current += 1;
      clearFeedbackTimer();
      cancelBoot();
      cleanupTimers();
      destroyCoordinator({ silent: true });

      const endFn = callbacksRef.current?.onEndGame;
      if (typeof endFn === 'function') {
        endFn(finalStats);
      }
    },
    [
      cancelBoot,
      cleanupTimers,
      clearFeedbackTimer,
      destroyCoordinator,
      elapsedTimeRef,
      hasExitedRef,
      markExited
    ]
  );

  const nextRound = useCallback(async () => {
    if (
      !isMountedRef.current ||
      hasExitedRef.current ||
      isTransitioningRoundRef.current
    ) {
      return;
    }
    isTransitioningRoundRef.current = true;

    clearFeedbackTimer();
    stopResultCountdown({ resetPause: true });
    setPlayedCount((prev) => prev + 1);

    try {
      const { loadingTime } = readAiCoreConfig();
      const timeoutMs = loadingTime * 1000;
      const isOfflineFastTrack =
        configRef.current.sourceMode === 'card' &&
        !configRef.current.effectiveAiMode;

      const poppedFast = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (poppedFast && isMountedRef.current && !hasExitedRef.current) {
        setupQuestion(poppedFast);
        return;
      }

      setIsGenerating(true);
      await maintainQueue({
        isInitial: false,
        timeoutMs,
        isOfflineFastTrack
      });
      if (!isMountedRef.current || hasExitedRef.current) return;

      let data = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!data) {
        data = getHardFallback();
      }

      if (isMountedRef.current && !hasExitedRef.current && data) {
        setupQuestion(data);
      } else if (isMountedRef.current && !hasExitedRef.current) {
        safeShowToast('Lỗi tải dữ liệu vòng mới. Buộc kết thúc.', 'error');
        setIsGenerating(false);
        handleEndGameInternal();
      }
    } finally {
      isTransitioningRoundRef.current = false;
    }
  }, [
    clearFeedbackTimer,
    getHardFallback,
    handleEndGameInternal,
    hasExitedRef,
    isMountedRef,
    maintainQueue,
    popAndMaintain,
    safeShowToast,
    setupQuestion,
    stopResultCountdown
  ]);

  nextRoundRef.current = () => {
    void nextRound();
  };

  // ==========================================================================
  // 7. KHỞI TẠO VÒNG ĐỜI GAME (CHUẨN REACT 18 STRICTMODE 50ms)
  // ==========================================================================
  useEffect(() => {
    return scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const cfg = configRef.current;
      /** @type {'en' | 'zh'} */
      const curLang = cfg.lang === 'zh' ? 'zh' : 'en';
      /** @type {'vocab' | 'sentence'} */
      const curDataMode = cfg.dataMode === 'vocab' ? 'vocab' : 'sentence';
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        curLang
      );
      const resolvedLevel = pickedLevel || safeLevelString;
      const { maxAmmo, loadingTime } = readAiCoreConfig();
      const timeoutMs = loadingTime * 1000;
      const isOfflineFastTrack =
        cfg.sourceMode === 'card' && !cfg.effectiveAiMode;

      // Cảnh báo thiếu API Key nếu vào chế độ AI Pure
      if (cfg.sourceMode === 'ai_pure' && !resolveActiveApiKey(cfg.apiKey)) {
        if (typeof callbacksRef.current?.onMissingKey === 'function') {
          callbacksRef.current.onMissingKey();
        }
      }

      // Khôi phục hoặc dựng bộ bài ban đầu
      if (savedSM && Array.isArray(savedSM.deck) && savedSM.deck.length > 0) {
        if (typeof savedSM.deck[0] === 'number') {
          deckRef.current = savedSM.deck
            .map((/** @type {number} */ idx) => (enrichedCardsRef.current || [])[idx])
            .filter(Boolean);
        } else {
          deckRef.current = [...savedSM.deck];
        }
      } else if (cfg.sourceMode === 'card') {
        deckRef.current = buildInitialSpotCardDeck(enrichedCardsRef.current, {
          safeLang: curLang,
          dataMode: curDataMode,
          pickedLevel: resolvedLevel,
          notifyOnLowDeck: true,
          showToast: safeShowToast
        });
      } else {
        deckRef.current = [];
      }

      // Điểm khởi tạo QueueEngine duy nhất (tự hủy bản cũ chống rò rỉ)
      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);

      // Nhánh 1: Resume câu đang làm dở
      if (hasRestoredQuestion) {
        setIsGenerating(false);
        const savedWait = Number(savedSM?.aiWaitTime) || 0;
        if (savedWait > 0) {
          startAiWaitCooldown(savedWait);
        }
        maintainQueue({
          isInitial: false,
          timeoutMs,
          isOfflineFastTrack
        }).catch(() => {});
        return;
      }

      // Nhánh 2: Ván mới hoặc Resume sau khi câu trước đã chốt / thoát ngang
      isInitializingRef.current = true;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: !savedSM,
        timeoutMs,
        isOfflineFastTrack
      });
      if (isCancelled() || hasExitedRef.current) {
        isInitializingRef.current = false;
        return;
      }

      let firstData = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!firstData) {
        firstData = getHardFallback();
      }

      isInitializingRef.current = false;
      if (isCancelled() || hasExitedRef.current) return;

      if (firstData) {
        setupQuestion(firstData);
        if (!savedSM) {
          safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
        }
      } else {
        safeShowToast(
          'Lỗi nghiêm trọng khi tải dữ liệu. Buộc kết thúc.',
          'error'
        );
        setIsGenerating(false);
        handleEndGameInternal({ correct: 0, time: 0, wrong: 0 });
      }
    }, 50);
    // Chạy đúng 1 lần cho mỗi phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 8. TƯƠNG TÁC NGƯỜI DÙNG (CHỌN LỖI · SỬA LỖI · AI ON-DEMAND · BỎ QUA · THOÁT)
  // ==========================================================================
  const handleSpotClick = useCallback(
    /** @param {number} idx */
    (idx) => {
      if (
        stage !== 'spot' ||
        checkStatus === 'failed' ||
        checkStatus === 'success'
      ) {
        return;
      }
      playGameSFX('click', isMutedRef.current);
      setSelectedIndices((prev) =>
        prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
      );
    },
    [checkStatus, stage]
  );

  const handleCheckSpot = useCallback(() => {
    if (
      stage !== 'spot' ||
      checkStatus === 'failed' ||
      checkStatus === 'success' ||
      selectedIndices.length === 0 ||
      !currentQuestion
    ) {
      return;
    }

    const isCorrect = evaluateSpotOverlap(selectedIndices, chunks);

    if (isCorrect) {
      playGameSFX('correct', isMutedRef.current);
      setStage('correct');
      setCheckStatus('correct_spot');
      setScore((p) => p + 10 * combo);
      setAttempts(0);
      safeShowToast('Phát hiện chuẩn xác! Hãy sửa lại cho đúng.', 'success');
      scheduleAutoSave({}, 150);
    } else {
      playGameSFX('wrong', isMutedRef.current);
      const newAttempts = attempts + 1;
      setAttempts(newAttempts);
      setCombo(1);
      setScore((p) => Math.max(0, p - 5));
      if (newAttempts >= 3) {
        recordSpotFailure(currentQuestion, chunks);
        setCheckStatus('failed');
        setWrongCount((p) => p + 1);
        latestStateRef.current = {
          ...latestStateRef.current,
          checkStatus: 'failed',
          attempts: newAttempts,
          combo: 1,
          wrongCount: (latestStateRef.current.wrongCount || 0) + 1
        };
        safeShowToast('Đã hết lượt tìm lỗi!', 'error');
        proceedToNext(10);
        // Lưu tức thời 0ms ngay khi chốt câu chống mất _needsNextOnResume nếu F5 sớm
        persistNow();
      } else {
        setCheckStatus('wrong_spot');
        safeShowToast(
          'Chưa đúng! Còn ' + String(3 - newAttempts) + ' lượt.',
          'warning'
        );
        clearFeedbackTimer();
        feedbackTimerRef.current = setTimeout(() => {
          feedbackTimerRef.current = null;
          if (!isMountedRef.current || hasExitedRef.current) return;
          setCheckStatus((p) => (p === 'wrong_spot' ? 'idle' : p));
        }, 1000);
        scheduleAutoSave({}, 150);
      }
    }
  }, [
    attempts,
    checkStatus,
    chunks,
    clearFeedbackTimer,
    combo,
    currentQuestion,
    hasExitedRef,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordSpotFailure,
    safeShowToast,
    scheduleAutoSave,
    selectedIndices,
    stage
  ]);

  // LAZY LOADING: GỌI AI DỊCH NGHĨA ON-DEMAND (VÁ RACE CONDITION + TIMEOUT + TOKEN)
  const handleRequestHint = useCallback(async () => {
    const currentApiKey = resolveActiveApiKey(configRef.current.apiKey);
    if (isTranslating || isAiExplaining || isGenerating || !currentQuestion) {
      return;
    }
    if (!currentApiKey) {
      safeShowToast('Cần cấu hình API Key để gọi AI!', 'warning');
      if (typeof callbacksRef.current?.onMissingKey === 'function') {
        callbacksRef.current.onMissingKey();
      }
      return;
    }

    const textToTranslate =
      reconstructCorrectText(currentQuestion, chunks, false) ||
      currentQuestion.wrongSentence;
    if (!textToTranslate) return;

    aiAuxRunIdRef.current += 1;
    const runId = aiAuxRunIdRef.current;
    const { loadingTime } = readAiCoreConfig();
    const timeoutMs = Math.max(15000, loadingTime * 1000 + 5000);

    setIsTranslating(true);
    setIsAiExplaining(true);
    try {
      const prompt = buildSpotHintPrompt(textToTranslate);
      /** @type {Record<string, any> | null} */
      const res = await runWithTimeout(
        callGeminiApi(prompt, null, currentApiKey),
        timeoutMs,
        'AI Spot Hint Timeout'
      );
      if (res?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(res._tokenUsage);
      }
      if (
        !isMountedRef.current ||
        hasExitedRef.current ||
        aiAuxRunIdRef.current !== runId
      ) {
        return;
      }
      if (res && res.text) {
        const translatedText = String(res.text)
          .replace(/^["']|["']$/g, '')
          .trim();
        setCurrentQuestion((prev) =>
          prev
            ? {
                ...prev,
                hint: translatedText,
                origin: { ...(prev.origin || {}), definition: translatedText }
              }
            : prev
        );
      }
    } catch (error) {
      if (
        isMountedRef.current &&
        !hasExitedRef.current &&
        aiAuxRunIdRef.current === runId
      ) {
        console.warn('[useSpotMistakeLogic] Lỗi dịch tự động:', error);
        safeShowToast(
          'Mạng yếu hoặc lỗi AI. Không thể tải gợi ý lúc này.',
          'error'
        );
      }
    } finally {
      if (
        isMountedRef.current &&
        !hasExitedRef.current &&
        aiAuxRunIdRef.current === runId
      ) {
        setIsTranslating(false);
        setIsAiExplaining(false);
      }
    }
  }, [
    chunks,
    currentQuestion,
    hasExitedRef,
    isAiExplaining,
    isGenerating,
    isMountedRef,
    isTranslating,
    safeShowToast
  ]);

  // LAZY LOADING: GỌI AI GIẢI THÍCH NGỮ PHÁP ON-DEMAND (VÁ RACE CONDITION + TIMEOUT)
  const handleExplain = useCallback(async () => {
    const currentApiKey = resolveActiveApiKey(configRef.current.apiKey);
    if (isGenerating || isAiExplaining || !currentQuestion) return;
    if (!currentApiKey) {
      safeShowToast('Cần cấu hình API Key để gọi AI!', 'warning');
      if (typeof callbacksRef.current?.onMissingKey === 'function') {
        callbacksRef.current.onMissingKey();
      }
      return;
    }

    aiAuxRunIdRef.current += 1;
    const runId = aiAuxRunIdRef.current;
    const { loadingTime } = readAiCoreConfig();
    const timeoutMs = Math.max(15000, loadingTime * 1000 + 5000);

    setIsAiExplaining(true);
    try {
      const contextToExplain = buildSpotExplainPrompt(currentQuestion);
      /** @type {Record<string, any> | null} */
      const result = await runWithTimeout(
        explainSentenceGrammar(
          contextToExplain,
          configRef.current.lang,
          currentApiKey
        ),
        timeoutMs,
        'AI Spot Explain Timeout'
      );
      if (result?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(result._tokenUsage);
      }
      if (
        !isMountedRef.current ||
        hasExitedRef.current ||
        aiAuxRunIdRef.current !== runId
      ) {
        return;
      }
      if (result && result.text) {
        setCurrentQuestion((prev) =>
          prev ? { ...prev, explanation: String(result.text) } : prev
        );
      }
    } catch (err) {
      if (
        isMountedRef.current &&
        !hasExitedRef.current &&
        aiAuxRunIdRef.current === runId
      ) {
        const errMsg = err instanceof Error ? err.message : String(err || '');
        safeShowToast(
          'Lỗi kết nối AI: ' + (errMsg || 'Không xác định'),
          'error'
        );
      }
    } finally {
      if (
        isMountedRef.current &&
        !hasExitedRef.current &&
        aiAuxRunIdRef.current === runId
      ) {
        setIsAiExplaining(false);
      }
    }
  }, [
    currentQuestion,
    hasExitedRef,
    isAiExplaining,
    isGenerating,
    isMountedRef,
    safeShowToast
  ]);

  // CHẤM ĐIỂM THẨM THẤU TOÀN CÂU (PHA 2)
  const handleCorrectionSubmit = useCallback(() => {
    if (
      stage !== 'correct' ||
      checkStatus === 'success' ||
      checkStatus === 'failed' ||
      !inputBuffer.trim() ||
      !currentQuestion
    ) {
      return;
    }

    const { isCorrect, aiCorrectSentence } = evaluateSpotCorrection({
      inputBuffer,
      selectedIndices,
      chunks,
      currentQuestion
    });

    if (isCorrect) {
      playGameSFX('correct', isMutedRef.current);
      if (attempts === 0) {
        removeRetryTerm(aiCorrectSentence || currentQuestion.wrongSentence);
      }
      setCheckStatus('success');
      setCorrectCount((p) => p + 1);
      setScore((p) => p + 20 * combo);
      setCombo((p) => p + 1);
      latestStateRef.current = {
        ...latestStateRef.current,
        checkStatus: 'success',
        correctCount: (latestStateRef.current.correctCount || 0) + 1,
        score: (latestStateRef.current.score || 0) + 20 * combo,
        combo: combo + 1
      };
      safeShowToast('Tuyệt vời! Bạn đã sửa đúng.', 'success');
      proceedToNext(6);
      persistNow();
    } else {
      playGameSFX('wrong', isMutedRef.current);
      const newAttempts = attempts + 1;
      setAttempts(newAttempts);
      setCombo(1);
      setScore((p) => Math.max(0, p - 5));
      if (newAttempts >= 3) {
        recordSpotFailure(currentQuestion, chunks);
        setCheckStatus('failed');
        setWrongCount((p) => p + 1);
        latestStateRef.current = {
          ...latestStateRef.current,
          checkStatus: 'failed',
          attempts: newAttempts,
          combo: 1,
          wrongCount: (latestStateRef.current.wrongCount || 0) + 1
        };
        safeShowToast('Sai quá 3 lần. Xem đáp án nhé!', 'error');
        proceedToNext(10);
        persistNow();
      } else {
        setCheckStatus('wrong_correct');
        safeShowToast(
          'Sai rồi! Còn ' + String(3 - newAttempts) + ' lượt.',
          'warning'
        );
        clearFeedbackTimer();
        feedbackTimerRef.current = setTimeout(() => {
          feedbackTimerRef.current = null;
          if (!isMountedRef.current || hasExitedRef.current) return;
          setCheckStatus((p) => (p === 'wrong_correct' ? 'correct_spot' : p));
        }, 1000);
        scheduleAutoSave({}, 150);
      }
    }
  }, [
    attempts,
    checkStatus,
    chunks,
    clearFeedbackTimer,
    combo,
    currentQuestion,
    hasExitedRef,
    inputBuffer,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordSpotFailure,
    removeRetryTerm,
    safeShowToast,
    scheduleAutoSave,
    selectedIndices,
    stage
  ]);

  const handleSkip = useCallback(() => {
    if (
      checkStatus === 'success' ||
      checkStatus === 'failed' ||
      !currentQuestion
    ) {
      return;
    }
    clearFeedbackTimer();
    playGameSFX('wrong', isMutedRef.current);
    recordSpotFailure(currentQuestion, chunks);
    setCombo(1);
    setCheckStatus('failed');
    setWrongCount((p) => p + 1);
    latestStateRef.current = {
      ...latestStateRef.current,
      checkStatus: 'failed',
      combo: 1,
      wrongCount: (latestStateRef.current.wrongCount || 0) + 1
    };
    safeShowToast('Đã bỏ qua!', 'error');
    proceedToNext(10);
    persistNow();
  }, [
    checkStatus,
    chunks,
    clearFeedbackTimer,
    currentQuestion,
    persistNow,
    proceedToNext,
    recordSpotFailure,
    safeShowToast
  ]);

  // Xử lý hết giờ (đấu vào onTimeUpRef của useGameTimer — 0 TDZ, 100% Pure StrictMode)
  const handleQuestionTimeUp = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      !isMountedRef.current ||
      hasExitedRef.current ||
      isTimeoutHandledRef.current ||
      !cur.currentQuestion ||
      cur.checkStatus === 'success' ||
      cur.checkStatus === 'failed'
    ) {
      return;
    }
    isTimeoutHandledRef.current = true;
    clearFeedbackTimer();
    playGameSFX('wrong', isMutedRef.current);
    recordSpotFailure(cur.currentQuestion, cur.chunks);
    setCombo(1);
    setAttempts(3);
    setCheckStatus('failed');
    setWrongCount((p) => p + 1);
    latestStateRef.current = {
      ...cur,
      checkStatus: 'failed',
      attempts: 3,
      combo: 1,
      wrongCount: (cur.wrongCount || 0) + 1
    };
    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    proceedToNext(10);
    persistNow();
  }, [
    clearFeedbackTimer,
    hasExitedRef,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordSpotFailure,
    safeShowToast
  ]);

  onTimeUpRef.current = handleQuestionTimeUp;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (st === 'success' || st === 'failed') {
        nextRoundRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Thoát về Menu kèm kỷ luật thoát ngang, khóa hasExitedRef & diệt Ghost Resume 0/0
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    const cur = latestStateRef.current;
    const totalAnswered = (cur.correctCount || 0) + (cur.wrongCount || 0);

    // Nếu hủy Loading ở 0/0 chưa có câu hỏi -> quay thẳng về Menu không phạt, không lưu rỗng
    if (!cur.currentQuestion && totalAnswered === 0) {
      markExited();
      aiAuxRunIdRef.current += 1;
      clearFeedbackTimer();
      cancelBoot();
      cleanupTimers();
      destroyCoordinator({ silent: true });
      if (typeof callbacksRef.current?.onBack === 'function') {
        callbacksRef.current.onBack(null);
      }
      return;
    }

    const { penalized } = applyExitPenalty('early_exit');
    if (penalized) {
      safeShowToast('Thoát ngang bị tính 1 lỗi sai!', 'warning');
    }

    const snapshot = buildSessionSnapshot({ penalizedOnExit: penalized });

    markExited();
    aiAuxRunIdRef.current += 1;
    clearFeedbackTimer();
    cancelBoot();
    cleanupTimers();
    destroyCoordinator({ silent: true });

    if (typeof callbacksRef.current?.onBack === 'function') {
      callbacksRef.current.onBack(snapshot);
    }
  }, [
    applyExitPenalty,
    buildSessionSnapshot,
    cancelBoot,
    cleanupTimers,
    clearFeedbackTimer,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    safeShowToast
  ]);

  return {
    currentQuestion,
    chunks,
    stage,
    selectedIndices,
    inputBuffer,
    setInputBuffer,
    checkStatus,
    attempts,
    score,
    combo,
    playedCount,
    time: elapsedTime,
    isFinished,
    isGenerating,
    correctCount,
    wrongCount,
    resultTimer,
    isResultPaused,
    toggleResultPause,
    timeLeft,
    queueLength: ammoCount,
    aiWaitTime,
    handleSpotClick,
    handleCheckSpot,
    handleCorrectionSubmit,
    handleSkip,
    nextRound,
    handleSaveAndBack,
    handleEndGameInternal,
    onRequestExplanation: handleExplain,
    handleRequestHint,
    isExplaining: isAiExplaining,
    isTranslating,
    isHardMode
  };
};