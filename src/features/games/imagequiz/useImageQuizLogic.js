// ============================================================================
// FILE 66c/132: src/features/games/imagequiz/useImageQuizLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/ImageQuiz) — Đợt 4C-1 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:48 (GMT+7)
// NHIỆM VỤ: Động cơ Sub-Hook quản lý toàn bộ vòng đời trò chơi Đoán Hình Ảnh
//           (Image Quiz — 1/1 named export, 0 export default thừa):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A: `useGameTimer` (đếm
//              ngược câu hỏi, đếm tăng `time`, đồng hồ kết quả & phanh AI
//              wall-clock), `useGameQueueCoordinator` (1 điểm `mountCoordinator`
//              duy nhất chuẩn StrictMode 50ms, diệt 2 điểm gọi trùng & lỗi
//              Dependency Re-boot) và `useMiniGameSession` (`hasExitedRef`,
//              `beforeunload`, `persistNow`, `harvestSafe`).
//           2. Hóa giải xung đột khóa `'imagequiz'` vs `'image_quiz'`: truyền
//              `gameType: 'imagequiz'` cho `useMiniGameSession` (ghi chuẩn
//              `fc_game_sessions['imagequiz']` khớp `GameView.jsx`), đồng thời
//              bọc adapter `'image_quiz'` cho `addToRetryBag`/`removeFromRetryBag`
//              bảo toàn 100% dữ liệu Túi Nháp cũ.
//           3. Nâng cấp trộn đáp án lên Phương án A (`applyAntiStreak` W=8,
//              alpha=0.28, cấm X-X-X) tại 1 cổng Consumer duy nhất `presentQuestion`
//              kèm lưu/khôi phục `answerPosHistory` (8 câu) qua Resume.
//           4. Vá đồng bộ toàn bộ lỗi pháp y của bản gốc Ver 1.1:
//              - Vá Soft-Lock + chống bấm đúp đốt lượt trong trạng thái
//                `'wrong_retry'` (`sanitizeImageQuizStatusForSave`).
//              - Vá bẫy `SyntheticEvent` xóa trắng điểm tại `handleEndGameInternal`.
//              - Vá Ghost Resume 0/0 khi thoát lúc đang tải câu đầu (`onBack(null)`).
//              - Giữ nguyên `checkStatus = 'wrong'` khớp 100% `ImageQuizUI.jsx`,
//                `persistNow()` 0ms khi chốt câu & bảo toàn 100% 25 thuộc tính trả về.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  readAiCoreConfig,
  readFreshAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic,
  applyAntiStreak,
  getConfiguredUiCooldown
} from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  toSafeLang,
  normalizeImageQuizQuestion,
  extractCleanBaseCardsFromQueue,
  mergeCleanDecks,
  buildHardFallbackQuestion,
  sanitizeImageQuizStatusForSave,
  resolveFinalStatsOverride
} from './imageQuizUtils.js';
import {
  buildInitialImageQuizDeck,
  fetchImageQuizTask
} from './imageQuizTaskFactory.js';

/**
 * @typedef {import('./imageQuizUtils.js').ImageQuizQuestion} ImageQuizQuestion
 */

/**
 * Ghi log sự kiện vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
 *
 * @param {string} title
 * @param {any} detail
 */
const emitSystemLog = (title, detail) => {
  if (
    typeof window !== 'undefined' &&
    typeof window.logSystemEvent === 'function'
  ) {
    window.logSystemEvent(title, detail);
  }
};

/**
 * Đọc timeout tải AI động từ `readAiCoreConfig()` (kẹp an toàn 8s..45s).
 *
 * @returns {number}
 */
const getImageQuizTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(8000, Math.round(loadingTime * 1000)));
};

/**
 * Hook quản lý toàn bộ state, hàng đợi AI/Card, Phương án A, đồng hồ & tự lưu
 * cho trò chơi Đoán Hình Ảnh (Image Quiz).
 *
 * @param {Array<Record<string, any>>} [cards=[]]
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useImageQuizLogic = (
  cards = [],
  config = {},
  callbacks = {}
) => {
  /** @type {Record<string, any>} */
  const safeCfg = config && typeof config === 'object' ? config : {};
  /** @type {Record<string, any>} */
  const safeCallbacks =
    callbacks && typeof callbacks === 'object' ? callbacks : {};

  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(safeCfg.lang);
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = safeCfg.sourceMode === 'card' ? 'card' : 'ai_pure';
  const isAiMode = Boolean(
    sourceMode === 'ai_pure' || safeCfg.isAiMode || safeCfg.aiMode
  );
  const timerMode = Boolean(safeCfg.timerMode);
  const parsedLimit = Number(safeCfg.timeLimit);
  const safeTimeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 5 ? parsedLimit : 15;

  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    safeCfg.level,
    safeCfg.topic,
    safeLang
  );
  const resolvedLevelStr =
    String(safeCfg.safeLevelString || '').trim() ||
    pickedLevel ||
    safeLevelString;

  const savedState = safeCfg.savedState || null;
  const savedImgState = savedState?.imageQuizState || null;

  const isSavedSettled =
    savedImgState?.checkStatus === 'correct' ||
    savedImgState?.checkStatus === 'wrong' ||
    savedImgState?.checkStatus === 'failed';

  const hasRestoredQuestion = Boolean(
    savedImgState &&
      !savedImgState._needsNextOnResume &&
      !isSavedSettled &&
      savedImgState.currentQuestion &&
      Array.isArray(savedImgState.currentQuestion.options) &&
      savedImgState.currentQuestion.options.length >= 2
  );

  // ==========================================================================
  // 1. STATE CHƠI GAME (KHÔI PHỤC AN TOÀN + TỰ CHỮA LÀNH SOFT-LOCK)
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => ImageQuizQuestion | null} */ (() => {
      if (!hasRestoredQuestion) return null;
      return normalizeImageQuizQuestion(
        savedImgState.currentQuestion,
        savedImgState.currentQuestion?.origin || null,
        safeLang
      );
    })
  );

  const [selectedIndex, setSelectedIndex] = useState(
    /** @type {() => number | null} */ (() => {
      if (!hasRestoredQuestion) return null;
      if (savedImgState.checkStatus === 'wrong_retry') return null;
      const idx = savedImgState.selectedIndex;
      return typeof idx === 'number' && Number.isInteger(idx) ? idx : null;
    })
  );

  const [checkStatus, setCheckStatus] = useState(() =>
    hasRestoredQuestion
      ? sanitizeImageQuizStatusForSave(savedImgState.checkStatus)
      : 'idle'
  );

  const [attempts, setAttempts] = useState(() =>
    hasRestoredQuestion ? Math.max(0, Number(savedImgState.attempts) || 0) : 0
  );
  const [score, setScore] = useState(() =>
    Math.max(0, Number(savedImgState?.score) || 0)
  );
  const [combo, setCombo] = useState(() =>
    Math.max(1, Number(savedImgState?.combo) || 1)
  );
  const [playedCount, setPlayedCount] = useState(() =>
    Math.max(0, Number(savedImgState?.playedCount) || 0)
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(() =>
    Math.max(0, Number(savedImgState?.correctCount) || 0)
  );
  const [wrongCount, setWrongCount] = useState(() =>
    Math.max(0, Number(savedImgState?.wrongCount) || 0)
  );
  const [isGenerating, setIsGenerating] = useState(() => !hasRestoredQuestion);

  // ==========================================================================
  // 2. REFS ĐỒNG BỘ 0ms (DIỆT DEPENDENCY RE-BOOT & STALE CLOSURE)
  // ==========================================================================
  /** @type {Record<string, any>} */
  const resolvedHookConfig = {
    ...safeCfg,
    lang: safeLang,
    sourceMode,
    isAiMode,
    aiMode: isAiMode,
    timerMode,
    timeLimit: safeTimeLimit,
    askMode: safeCfg.askMode || 'term',
    level: safeCfg.level,
    topic: safeCfg.topic,
    safeLevelString: resolvedLevelStr,
    apiKey: safeCfg.apiKey || ''
  };

  const configRef = useRef(resolvedHookConfig);
  configRef.current = resolvedHookConfig;

  const callbacksRef = useRef(safeCallbacks);
  callbacksRef.current = safeCallbacks;

  const cardsRef = useRef(Array.isArray(cards) ? cards : []);
  cardsRef.current = Array.isArray(cards) ? cards : [];

  const globalRetryBagRef = useRef(safeCfg.globalRetryBag || {});
  globalRetryBagRef.current = safeCfg.globalRetryBag || {};

  const historyQueueRef = useRef(
    /** @type {string[]} */ (readFreshAiMemory())
  );

  const deckRef = useRef(/** @type {Array<Record<string, any>>} */ ([]));

  // Lịch sử vị trí đáp án đúng Phương án A (W = 8, mới nhất ở index 0)
  const streakTrackerRef = useRef(
    /** @type {number[]} */ (
      Array.isArray(savedImgState?.answerPosHistory)
        ? savedImgState.answerPosHistory
            .map((/** @type {any} */ v) => Number(v))
            .filter((/** @type {number} */ v) => Number.isInteger(v) && v >= 0)
            .slice(0, 8)
        : []
    )
  );

  const isInitializingRef = useRef(false);
  const isTransitioningRoundRef = useRef(false);
  const isTimeoutHandledRef = useRef(false);
  const aiGeneratedCountRef = useRef(0);
  const fallbackCursorRef = useRef(0);

  const retryResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const onTimeUpRef = useRef(/** @type {(() => void) | null} */ (null));
  const nextRoundRef = useRef(/** @type {() => void} */ (() => {}));

  const latestStateRef = useRef(/** @type {Record<string, any>} */ ({}));
  const coordinatorRefProxy = useRef(/** @type {any} */ (null));

  // Toast an toàn: ưu tiên prop showToast từ GameView (0 lệ thuộc window.globalShowToast)
  const safeShowToast = useCallback((msg, type = 'success') => {
    const text =
      typeof msg === 'string'
        ? msg
        : msg && typeof msg.text === 'string'
          ? msg.text
          : '';
    if (!text) return;
    const cb = callbacksRef.current?.showToast;
    if (typeof cb === 'function') {
      cb(text, type);
    }
  }, []);

  const stopAudioSafely = useCallback(() => {
    try {
      if (typeof callbacksRef.current?.stopSpeaking === 'function') {
        callbacksRef.current.stopSpeaking();
      } else if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Bỏ qua lỗi dừng loa
    }
  }, []);

  const clearRetryResetTimer = useCallback(() => {
    if (retryResetTimerRef.current !== null) {
      clearTimeout(retryResetTimerRef.current);
      retryResetTimerRef.current = null;
    }
  }, []);

  // ==========================================================================
  // 3. BỘ 3 HOOK LÕI SÓNG 4A (SESSION · QUEUE · TIMER)
  //    CHỐT KHÓA: gameType = 'imagequiz' (khớp GameView/fc_game_sessions) +
  //               adapter 'image_quiz' cho addToRetryBag/removeFromRetryBag!
  // ==========================================================================
  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [overrides={}] */
    (overrides = {}) => {
      const cur = latestStateRef.current;
      const isPure = configRef.current.sourceMode === 'ai_pure';
      const pendingCards = extractCleanBaseCardsFromQueue(
        coordinatorRefProxy.current,
        isPure
      );
      const mergedDeck = isPure
        ? []
        : mergeCleanDecks(pendingCards, deckRef.current);

      const isSettled =
        cur.checkStatus === 'correct' ||
        cur.checkStatus === 'wrong' ||
        cur.checkStatus === 'failed';
      const needsNext =
        overrides._needsNextOnResume !== undefined
          ? Boolean(overrides._needsNextOnResume)
          : Boolean(
              overrides.penalizedOnExit || cur._penalizedOnExit || isSettled
            );

      const safeStatus = sanitizeImageQuizStatusForSave(cur.checkStatus);
      const safeSelectedIdx =
        cur.checkStatus === 'wrong_retry' ? null : cur.selectedIndex;

      return {
        imageQuizState: {
          currentQuestion: needsNext ? null : cur.currentQuestion,
          selectedIndex: needsNext ? null : safeSelectedIdx,
          checkStatus: needsNext ? 'idle' : safeStatus,
          attempts: needsNext ? 0 : cur.attempts || 0,
          score: cur.score || 0,
          combo: Math.max(1, cur.combo || 1),
          playedCount: cur.playedCount || 0,
          time: cur.time || 0,
          correctCount: cur.correctCount || 0,
          wrongCount: cur.wrongCount || 0,
          timeLeft: needsNext ? configRef.current.timeLimit : cur.timeLeft,
          aiWaitTime: needsNext ? 0 : cur.aiWaitTime || 0,
          deck: mergedDeck,
          answerPosHistory: Array.isArray(streakTrackerRef.current)
            ? streakTrackerRef.current.slice(0, 8)
            : [],
          _needsNextOnResume: needsNext,
          ...overrides
        },
        config: {
          sourceMode: configRef.current.sourceMode,
          isAiMode: configRef.current.isAiMode,
          aiMode: configRef.current.aiMode,
          timerMode: configRef.current.timerMode,
          timeLimit: configRef.current.timeLimit,
          askMode: configRef.current.askMode || 'term',
          level: configRef.current.level,
          topic: configRef.current.topic
        }
      };
    },
    []
  );

  const session = useMiniGameSession({
    gameType: 'imagequiz',
    configRef,
    historyRef: historyQueueRef,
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
    // Adapter khóa 'image_quiz' bảo toàn 100% Túi Nháp cũ & pullRetryCardWithLock('image_quiz')
    addToRetryBag: (_gType, payload) => {
      if (typeof callbacksRef.current?.addToRetryBag === 'function') {
        callbacksRef.current.addToRetryBag('image_quiz', payload);
      }
    },
    removeFromRetryBag: (_gType, term) => {
      if (typeof callbacksRef.current?.removeFromRetryBag === 'function') {
        callbacksRef.current.removeFromRetryBag('image_quiz', term);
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
    isQuestionExposed: () => Boolean(latestStateRef.current?.currentQuestion),
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'correct' || st === 'wrong' || st === 'failed';
    },
    canPeriodicAutoSave: () => Boolean(latestStateRef.current?.currentQuestion),
    getExitPenaltyContext: () => {
      const cur = latestStateRef.current;
      if (!cur.currentQuestion) return null;
      const cfg = configRef.current;
      const q = cur.currentQuestion;
      return {
        currentCard: q,
        rawQuestionData: {
          ...q,
          term: q.term || q.origin?.term || ''
        },
        extraTags: [cfg.safeLevelString, cfg.sourceMode],
        skippedTerm: String(q.term || '').trim()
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
    coordinatorRef,
    ammoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    scheduleBoot,
    cancelBoot
  } = queue;

  coordinatorRefProxy.current = coordinatorRef.current;

  const isRoundActive = Boolean(
    !isGenerating &&
      currentQuestion &&
      checkStatus !== 'correct' &&
      checkStatus !== 'wrong' &&
      checkStatus !== 'failed'
  );
  const isElapsedActive = Boolean(!isGenerating && currentQuestion);

  const timer = useGameTimer({
    initialTimeLeft:
      hasRestoredQuestion &&
      Number.isFinite(Number(savedImgState?.timeLeft)) &&
      Number(savedImgState?.timeLeft) > 0
        ? Number(savedImgState.timeLeft)
        : safeTimeLimit,
    timerMode,
    isRoundActive,
    isPaused: false,
    trackElapsed: true,
    isElapsedActive,
    initialElapsed: Math.max(0, Number(savedImgState?.time) || 0),
    stepMs: 1000,
    isAiPowered: sourceMode === 'ai_pure' || isAiMode,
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
    selectedIndex,
    checkStatus,
    attempts,
    score,
    combo,
    playedCount,
    time: elapsedTimeRef.current,
    correctCount,
    wrongCount,
    timeLeft: timeLeftRef.current,
    deck: sourceMode === 'card' ? deckRef.current : [],
    aiWaitTime: aiWaitTimeRef.current,
    _penalizedOnExit: Boolean(latestStateRef.current?._penalizedOnExit)
  };

  // Dọn dẹp timer phụ & dừng loa khi unmount
  useEffect(() => {
    return () => {
      clearRetryResetTimer();
      stopAudioSafely();
    };
  }, [clearRetryResetTimer, stopAudioSafely]);

  // ==========================================================================
  // 4. CỔNG HIỂN THỊ PHƯƠNG ÁN A, CỨU HỘ & NHÀ MÁY NẠP ĐẠN
  // ==========================================================================
  const getFallbackQuestion = useCallback(() => {
    const cfg = configRef.current;
    const curLang = toSafeLang(cfg.lang);
    const cursor = fallbackCursorRef.current;
    fallbackCursorRef.current += 1;
    return buildHardFallbackQuestion(curLang, cfg.safeLevelString, cfg, cursor);
  }, []);

  /**
   * Cổng Consumer duy nhất cho Đoán Hình Ảnh (Phương án A: Balanced Shuffle + Soft Anti-Repeat).
   */
  const presentQuestion = useCallback(
    /**
     * @param {any} rawQuestion
     */
    (rawQuestion) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const cfg = configRef.current;
      const curLang = toSafeLang(cfg.lang);
      const isPure = cfg.sourceMode === 'ai_pure';

      const normalized =
        normalizeImageQuizQuestion(
          rawQuestion,
          rawQuestion?.origin || null,
          curLang
        ) || getFallbackQuestion();

      /** @type {ImageQuizQuestion} */
      const balancedQuestion = applyAntiStreak(normalized, streakTrackerRef);
      const nextTimeLimit = cfg.timeLimit;
      const nextCooldown =
        isPure || cfg.isAiMode ? getConfiguredUiCooldown(9) : 0;

      clearRetryResetTimer();
      stopResultCountdown({ resetPause: true });
      isTimeoutHandledRef.current = false;

      setCurrentQuestion(balancedQuestion);
      setSelectedIndex(null);
      setCheckStatus('idle');
      setAttempts(0);
      setIsGenerating(false);
      resetTimeLeft(nextTimeLimit);

      if (nextCooldown > 0) {
        startAiWaitCooldown(nextCooldown);
      } else {
        clearAiWaitTimer();
      }

      latestStateRef.current = {
        ...latestStateRef.current,
        currentQuestion: balancedQuestion,
        selectedIndex: null,
        checkStatus: 'idle',
        attempts: 0,
        timeLeft: nextTimeLimit,
        aiWaitTime: nextCooldown,
        _penalizedOnExit: false
      };

      scheduleAutoSave({}, 150);
    },
    [
      clearAiWaitTimer,
      clearRetryResetTimer,
      getFallbackQuestion,
      hasExitedRef,
      isMountedRef,
      resetTimeLeft,
      scheduleAutoSave,
      startAiWaitCooldown,
      stopResultCountdown
    ]
  );

  const fetchTask = useCallback(
    () =>
      fetchImageQuizTask({
        configRef,
        cardsRef,
        deckRef,
        globalRetryBagRef,
        historyQueueRef,
        isMountedRef,
        hasExitedRef,
        isInitializingRef,
        aiGeneratedCountRef,
        fallbackCursorRef,
        onUpdateCards: (nextCards) => {
          if (typeof callbacksRef.current?.onUpdateCards === 'function') {
            callbacksRef.current.onUpdateCards(nextCards);
          }
        },
        showToast: safeShowToast,
        harvestSafe
      }),
    [harvestSafe, hasExitedRef, isMountedRef, safeShowToast]
  );

  const fetchTaskRef = useRef(fetchTask);
  fetchTaskRef.current = fetchTask;

  // ==========================================================================
  // 5. GHI LỖI SAI & QUẢN LÝ TÚI NHÁP (ĐÚNG KHÓA 'image_quiz')
  // ==========================================================================
  const recordImageQuizFailure = useCallback(
    /** @param {ImageQuizQuestion | null | undefined} question */
    (question) => {
      if (!question) return;
      const cfg = configRef.current;
      recordMistakeAndRetry({
        mistakeTarget: {
          ...(question.origin && typeof question.origin === 'object'
            ? question.origin
            : {}),
          term: question.term,
          definition: question.definition || 'Nhận diện hình ảnh',
          example: 'Bạn đã chọn sai hình ảnh cho từ này.'
        },
        retryPayload: {
          ...question,
          term: question.term || question.origin?.term || ''
        },
        extraTags: [cfg.safeLevelString, cfg.sourceMode]
      });
    },
    [recordMistakeAndRetry]
  );

  // ==========================================================================
  // 6. KẾT THÚC VÁN, CHUYỂN VÒNG & KHỞI TẠO STRICTMODE 50ms
  // ==========================================================================
  const proceedToNext = useCallback(
    /** @param {number} defaultDelaySec */
    (defaultDelaySec) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      let delaySec = Number(defaultDelaySec) || 5;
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
      isInitializingRef.current = false;
      stopAudioSafely();
      clearRetryResetTimer();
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
      clearRetryResetTimer,
      destroyCoordinator,
      elapsedTimeRef,
      hasExitedRef,
      markExited,
      stopAudioSafely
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

    stopAudioSafely();
    clearRetryResetTimer();
    stopResultCountdown({ resetPause: true });
    setPlayedCount((prev) => prev + 1);

    try {
      const cfg = configRef.current;
      const isPure = cfg.sourceMode === 'ai_pure';
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const timeoutMs = getImageQuizTimeoutMs();
      const isOfflineFastTrack = !activeKey || (!isPure && !cfg.isAiMode);

      const poppedFast = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (poppedFast && isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(poppedFast);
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
        emitSystemLog(
          'Queue cạn đạn lúc chuyển vòng Game Đoán Hình',
          'Kích hoạt Hard Fallback'
        );
        safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        data = getFallbackQuestion();
      }

      if (isMountedRef.current && !hasExitedRef.current && data) {
        presentQuestion(data);
      } else if (isMountedRef.current && !hasExitedRef.current) {
        safeShowToast('Lỗi tải dữ liệu vòng mới. Buộc kết thúc.', 'error');
        setIsGenerating(false);
        handleEndGameInternal();
      }
    } finally {
      isTransitioningRoundRef.current = false;
    }
  }, [
    clearRetryResetTimer,
    getFallbackQuestion,
    handleEndGameInternal,
    hasExitedRef,
    isMountedRef,
    maintainQueue,
    popAndMaintain,
    presentQuestion,
    safeShowToast,
    stopAudioSafely,
    stopResultCountdown
  ]);

  nextRoundRef.current = () => {
    void nextRound();
  };

  // Khởi tạo phiên chơi duy nhất 1 lần (chuẩn React 18 StrictMode 50ms, 0 Dependency Re-boot)
  useEffect(() => {
    return scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const cfg = configRef.current;
      const curLang = toSafeLang(cfg.lang);
      const isPure = cfg.sourceMode === 'ai_pure';
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const { maxAmmo } = readAiCoreConfig({ defaultMaxAmmo: 4 });
      const timeoutMs = getImageQuizTimeoutMs();
      const isOfflineFastTrack = !activeKey || (!isPure && !cfg.isAiMode);

      // Dựng hoặc khôi phục bộ bài trực quan cho Card Mode
      if (!isPure) {
        if (savedImgState && Array.isArray(savedImgState.deck)) {
          if (
            savedImgState.deck.length > 0 &&
            typeof savedImgState.deck[0] === 'number'
          ) {
            deckRef.current = savedImgState.deck
              .map((/** @type {number} */ idx) => cardsRef.current[idx])
              .filter(Boolean);
          } else {
            deckRef.current = mergeCleanDecks([], savedImgState.deck);
          }
          if (deckRef.current.length === 0) {
            deckRef.current = buildInitialImageQuizDeck(
              cardsRef.current,
              curLang,
              cfg.safeLevelString
            );
          }
        } else {
          deckRef.current = buildInitialImageQuizDeck(
            cardsRef.current,
            curLang,
            cfg.safeLevelString,
            { notifyOnLowDeck: true, showToast: safeShowToast }
          );
        }
      } else {
        deckRef.current = [];
      }

      // Điểm khởi tạo QueueEngine duy nhất (tự hủy bản cũ chống rò rỉ)
      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);
      coordinatorRefProxy.current = coordinatorRef.current;

      // Nhánh 1: Resume câu đang làm dở (ghi nhận lịch sử Phương án A không xáo lại option)
      if (hasRestoredQuestion && savedImgState?.currentQuestion) {
        applyAntiStreak(savedImgState.currentQuestion, streakTrackerRef, {
          recordOnly: true,
          onlyIfEmpty: true
        });
        setIsGenerating(false);

        const savedWait = Number(savedImgState.aiWaitTime) || 0;
        if (savedWait > 0) {
          startAiWaitCooldown(savedWait);
        } else {
          clearAiWaitTimer();
        }

        maintainQueue({
          isInitial: false,
          timeoutMs,
          isOfflineFastTrack
        }).catch(() => {});
        return;
      }

      // Nhánh 2: Ván mới hoặc Resume sau khi câu trước đã chốt / thoát ngang
      isInitializingRef.current = !savedImgState;
      aiGeneratedCountRef.current = 0;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: !savedImgState,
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
        emitSystemLog(
          savedImgState
            ? 'Queue cạn đạn lúc Resume Game Đoán Hình'
            : 'Queue cạn đạn lúc khởi tạo Game Đoán Hình',
          'Kích hoạt Hard Fallback'
        );
        safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        firstData = getFallbackQuestion();
      }

      isInitializingRef.current = false;
      if (isCancelled() || hasExitedRef.current) return;

      if (firstData) {
        presentQuestion(firstData);
        if (!savedImgState) {
          safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
        }
      } else {
        safeShowToast(
          'Lỗi nghiêm trọng khi tải dữ liệu AI. Buộc kết thúc.',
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
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (CHỌN ẢNH · BỎ QUA · HẾT GIỜ · THOÁT)
  // ==========================================================================
  const handleOptionClick = useCallback(
    /** @param {number} idx */
    (idx) => {
      // Vá lỗi bấm đúp: khóa luôn checkStatus === 'wrong_retry' chống đốt lượt thứ 2
      if (
        !currentQuestion ||
        !Array.isArray(currentQuestion.options) ||
        checkStatus === 'correct' ||
        checkStatus === 'wrong' ||
        checkStatus === 'failed' ||
        checkStatus === 'wrong_retry' ||
        isGenerating
      ) {
        return;
      }

      const clickedOpt = currentQuestion.options[idx];
      if (!clickedOpt) return;

      clearRetryResetTimer();
      setSelectedIndex(idx);

      const isCorrect =
        clickedOpt.isCorrect === true ||
        String(clickedOpt.isCorrect).toLowerCase() === 'true';

      if (isCorrect) {
        if (attempts === 0) {
          removeRetryTerm(currentQuestion.term);
        }
        setCheckStatus('correct');
        setCorrectCount((p) => p + 1);
        setScore((p) => p + 15 * combo);
        setCombo((p) => p + 1);
        latestStateRef.current = {
          ...latestStateRef.current,
          selectedIndex: idx,
          checkStatus: 'correct',
          correctCount: (latestStateRef.current.correctCount || 0) + 1,
          score: (latestStateRef.current.score || 0) + 15 * combo,
          combo: combo + 1
        };
        safeShowToast('Xuất sắc!', 'success');
        proceedToNext(5);
        // Lưu tức thời 0ms ngay khi chốt câu chống mất _needsNextOnResume nếu F5 sớm
        persistNow();
      } else {
        const newAttempts = attempts + 1;
        setAttempts(newAttempts);
        setCombo(1);
        setScore((p) => Math.max(0, p - 5));

        if (newAttempts >= 2) {
          recordImageQuizFailure(currentQuestion);
          // Giữ nguyên checkStatus = 'wrong' khớp 100% hợp đồng hiển thị của ImageQuizUI.jsx
          setCheckStatus('wrong');
          setWrongCount((p) => p + 1);
          latestStateRef.current = {
            ...latestStateRef.current,
            selectedIndex: idx,
            checkStatus: 'wrong',
            attempts: newAttempts,
            combo: 1,
            wrongCount: (latestStateRef.current.wrongCount || 0) + 1
          };
          safeShowToast('Đã hết lượt!', 'error');
          proceedToNext(6);
          persistNow();
        } else {
          setCheckStatus('wrong_retry');
          safeShowToast(
            'Chưa đúng! Còn ' + String(2 - newAttempts) + ' lượt.',
            'warning'
          );
          retryResetTimerRef.current = setTimeout(() => {
            retryResetTimerRef.current = null;
            if (!isMountedRef.current || hasExitedRef.current) return;
            setCheckStatus((p) => (p === 'wrong_retry' ? 'idle' : p));
            setSelectedIndex(null);
          }, 1000);
          scheduleAutoSave({}, 150);
        }
      }
    },
    [
      attempts,
      checkStatus,
      clearRetryResetTimer,
      combo,
      currentQuestion,
      hasExitedRef,
      isGenerating,
      isMountedRef,
      persistNow,
      proceedToNext,
      recordImageQuizFailure,
      removeRetryTerm,
      safeShowToast,
      scheduleAutoSave
    ]
  );

  const handleSkip = useCallback(() => {
    if (
      !currentQuestion ||
      checkStatus === 'correct' ||
      checkStatus === 'wrong' ||
      checkStatus === 'failed' ||
      isGenerating
    ) {
      return;
    }

    clearRetryResetTimer();
    recordImageQuizFailure(currentQuestion);
    setCombo(1);
    setCheckStatus('wrong');
    setWrongCount((p) => p + 1);
    setAttempts(2);
    latestStateRef.current = {
      ...latestStateRef.current,
      checkStatus: 'wrong',
      combo: 1,
      attempts: 2,
      wrongCount: (latestStateRef.current.wrongCount || 0) + 1
    };
    safeShowToast('Đã bỏ qua!', 'error');
    proceedToNext(6);
    persistNow();
  }, [
    checkStatus,
    clearRetryResetTimer,
    currentQuestion,
    isGenerating,
    persistNow,
    proceedToNext,
    recordImageQuizFailure,
    safeShowToast
  ]);

  // Xử lý hết giờ đấu trực tiếp vào onTimeUpRef của useGameTimer (0 TDZ, StrictMode-safe)
  const handleQuestionTimeUp = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      !isMountedRef.current ||
      hasExitedRef.current ||
      isTimeoutHandledRef.current ||
      !cur.currentQuestion ||
      cur.checkStatus === 'correct' ||
      cur.checkStatus === 'wrong' ||
      cur.checkStatus === 'failed'
    ) {
      return;
    }
    isTimeoutHandledRef.current = true;
    clearRetryResetTimer();
    recordImageQuizFailure(cur.currentQuestion);
    setCombo(1);
    setAttempts(2);
    setCheckStatus('wrong');
    setWrongCount((p) => p + 1);
    latestStateRef.current = {
      ...cur,
      checkStatus: 'wrong',
      combo: 1,
      attempts: 2,
      wrongCount: (cur.wrongCount || 0) + 1
    };
    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    proceedToNext(6);
    persistNow();
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordImageQuizFailure,
    safeShowToast
  ]);

  onTimeUpRef.current = handleQuestionTimeUp;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (st === 'correct' || st === 'wrong' || st === 'failed') {
        nextRoundRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Thoát về Menu kèm kỷ luật thoát ngang, khóa hasExitedRef & diệt Ghost Resume 0/0
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    const cur = latestStateRef.current;
    const totalAnswered = (cur.correctCount || 0) + (cur.wrongCount || 0);

    // Vá Ghost Resume 0/0: hủy Loading khi chưa có câu hỏi -> onBack(null)
    if (!cur.currentQuestion && totalAnswered === 0) {
      markExited();
      isInitializingRef.current = false;
      stopAudioSafely();
      clearRetryResetTimer();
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
    isInitializingRef.current = false;
    stopAudioSafely();
    clearRetryResetTimer();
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
    clearRetryResetTimer,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    safeShowToast,
    stopAudioSafely
  ]);

  return {
    currentQuestion,
    selectedIndex,
    checkStatus,
    attempts,
    score,
    combo,
    playedCount,
    time: elapsedTime,
    isFinished,
    isGenerating,
    aiCountdown: 0,
    correctCount,
    wrongCount,
    resultTimer,
    isResultPaused,
    toggleResultPause,
    timeLeft,
    queueLength: ammoCount,
    handleOptionClick,
    handleSkip,
    nextRound,
    handleNext: nextRound,
    handleSaveAndBack,
    handleEndGameInternal,
    aiWaitTime
  };
};