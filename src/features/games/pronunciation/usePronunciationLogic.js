// ============================================================================
// FILE 67c/132: src/features/games/pronunciation/usePronunciationLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Pronunciation) — Đợt 4C-1 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:12 (GMT+7)
// NHIỆM VỤ: Động cơ Sub-Hook quản lý toàn bộ vòng đời trò chơi Vua Ngữ Âm
//           (Pronunciation — 1/1 named export, 0 export default thừa):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A: `useGameTimer` (đếm
//              ngược câu hỏi, đếm tăng `time`, đồng hồ kết quả & phanh AI
//              wall-clock), `useGameQueueCoordinator` (1 điểm `mountCoordinator`
//              duy nhất chuẩn StrictMode 50ms, diệt 2 điểm gọi trùng & lỗi
//              Dependency Re-boot) và `useMiniGameSession` (`hasExitedRef`,
//              `beforeunload`, `persistNow`, `harvestSafe`).
//           2. Nâng cấp trộn đáp án lên Phương án A (`applyAntiStreak` W=8,
//              alpha=0.28, cấm X-X-X) tại 1 cổng Consumer duy nhất `presentQuestion`
//              kèm lưu/khôi phục `answerPosHistory` (8 câu) qua Resume.
//           3. Vá đồng bộ toàn bộ lỗi pháp y của bản gốc Ver 1.1:
//              - Vá Soft-Lock `wrong_retry` & `_needsNextOnResume` khi Resume.
//              - Vá bẫy `SyntheticEvent` xóa trắng điểm tại `handleEndGameInternal`.
//              - Vá Ghost Resume 0/0 khi thoát giữa lúc đang tải câu đầu.
//              - Vá mất Chủ đề Topic (đọc đúng `{ pickedLevel, pickedTopic }`).
//              - Gỡ sạch dấu `*...*` / `<u>` trước khi ghi Sổ tay lỗi sai nhưng
//                giữ nguyên dấu cho Túi Nháp (`retryPayload`) khi hỏi lại.
//           4. Bảo toàn 100% 25 thuộc tính trả về cho `PronunciationPlayScreen`,
//              luật 2 lượt thử (900ms) & `stopAudioSafely`.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { Utils } from '../../../utils/helpers.js';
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
  stripPronunciationMarkers,
  sanitizePronunciationDeck,
  extractCleanBaseCardsFromQueue,
  normalizePronunciationQuestion,
  getPronunciationFallbackQuestion,
  buildPronunciationMistakeTarget,
  sanitizePronunciationStatusForSave,
  resolveFinalStatsOverride
} from './pronunciationUtils.js';
import {
  getSeedCardsForCardMode,
  fetchPronunciationTask
} from './pronunciationTaskFactory.js';

/**
 * @typedef {import('./pronunciationUtils.js').PronunciationQuestion} PronunciationQuestion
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
const getPronunciationTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(8000, Math.round(loadingTime * 1000)));
};

/**
 * Hook quản lý toàn bộ state, hàng đợi AI/Hybrid, Phương án A, đồng hồ & tự lưu
 * cho trò chơi Vua Ngữ Âm (Pronunciation).
 *
 * @param {Array<Record<string, any>>} [cards=[]]
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const usePronunciationLogic = (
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
  const safeLang = safeCfg.lang === 'zh' ? 'zh' : 'en';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = safeCfg.sourceMode === 'card' ? 'card' : 'ai_pure';
  const isAiMode =
    sourceMode === 'ai_pure'
      ? true
      : Boolean(safeCfg.isAiMode ?? safeCfg.aiMode ?? true);
  const timerMode = Boolean(safeCfg.timerMode);
  const parsedTimeLimit = Number(safeCfg.timeLimit);
  const safeTimeLimit =
    Number.isFinite(parsedTimeLimit) && parsedTimeLimit >= 5
      ? parsedTimeLimit
      : 20;

  const savedState = safeCfg.savedState || null;
  const savedPronun = savedState?.pronunciationState || null;

  const hasRestoredQuestion = Boolean(
    savedPronun &&
      !savedPronun._needsNextOnResume &&
      savedPronun.checkStatus !== 'correct' &&
      savedPronun.checkStatus !== 'failed' &&
      savedPronun.currentQuestion &&
      Array.isArray(savedPronun.currentQuestion.options) &&
      savedPronun.currentQuestion.options.length >= 2
  );

  // ==========================================================================
  // 1. STATE CHƠI GAME (KHÔI PHỤC AN TOÀN + TỰ CHỮA LÀNH SOFT-LOCK)
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => PronunciationQuestion | null} */ (() => {
      if (!hasRestoredQuestion) return null;
      return normalizePronunciationQuestion(
        savedPronun.currentQuestion,
        safeLang,
        Boolean(savedPronun.currentQuestion?.isAiGenerated),
        Boolean(savedPronun.currentQuestion?._isRescued)
      );
    })
  );

  const [selectedIndex, setSelectedIndex] = useState(
    /** @type {() => number | null} */ (() => {
      if (!hasRestoredQuestion) return null;
      if (savedPronun.checkStatus === 'wrong_retry') return null;
      const idx = savedPronun.selectedIndex;
      return typeof idx === 'number' && Number.isInteger(idx) ? idx : null;
    })
  );

  const [checkStatus, setCheckStatus] = useState(() =>
    hasRestoredQuestion
      ? sanitizePronunciationStatusForSave(savedPronun.checkStatus)
      : 'idle'
  );

  const [attempts, setAttempts] = useState(() =>
    hasRestoredQuestion ? Math.max(0, Number(savedPronun.attempts) || 0) : 0
  );
  const [score, setScore] = useState(() =>
    Math.max(0, Number(savedPronun?.score) || 0)
  );
  const [combo, setCombo] = useState(() =>
    Math.max(1, Number(savedPronun?.combo) || 1)
  );
  const [playedCount, setPlayedCount] = useState(() =>
    Math.max(0, Number(savedPronun?.playedCount) || 0)
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(() =>
    Math.max(0, Number(savedPronun?.correctCount) || 0)
  );
  const [wrongCount, setWrongCount] = useState(() =>
    Math.max(0, Number(savedPronun?.wrongCount) || 0)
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
    dataMode: safeCfg.dataMode || 'vocab',
    level: safeCfg.level,
    topic: safeCfg.topic,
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

  const deckRef = useRef(
    /** @type {Array<Record<string, any>>} */ (
      sourceMode === 'card' && Array.isArray(savedPronun?.deck)
        ? sanitizePronunciationDeck(savedPronun.deck)
        : []
    )
  );

  // Lịch sử vị trí đáp án đúng Phương án A (W = 8, mới nhất ở index 0)
  const streakTrackerRef = useRef(
    /** @type {number[]} */ (
      Array.isArray(savedPronun?.answerPosHistory)
        ? savedPronun.answerPosHistory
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
  const missingKeyNotifiedRef = useRef(false);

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
    const cbToast = callbacksRef.current?.showToast;
    if (typeof cbToast === 'function') {
      cbToast(text, type);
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
  // ==========================================================================
  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [overrides={}] */
    (overrides = {}) => {
      const cur = latestStateRef.current;
      const isCardMode = configRef.current.sourceMode === 'card';
      const mergedDeck = isCardMode
        ? sanitizePronunciationDeck([
            ...extractCleanBaseCardsFromQueue(coordinatorRefProxy.current),
            ...(Array.isArray(deckRef.current) ? deckRef.current : [])
          ])
        : [];

      const isResolved =
        cur.checkStatus === 'correct' || cur.checkStatus === 'failed';
      const needsNext =
        overrides._needsNextOnResume !== undefined
          ? Boolean(overrides._needsNextOnResume)
          : Boolean(
              overrides.penalizedOnExit || cur._penalizedOnExit || isResolved
            );

      const safeStatus = sanitizePronunciationStatusForSave(cur.checkStatus);
      const safeSelectedIdx =
        cur.checkStatus === 'wrong_retry' ? null : cur.selectedIndex;

      return {
        pronunciationState: {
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
          dataMode: configRef.current.dataMode || 'vocab',
          level: configRef.current.level,
          topic: configRef.current.topic
        }
      };
    },
    []
  );

  const session = useMiniGameSession({
    gameType: 'pronunciation',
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
    isQuestionExposed: () => Boolean(latestStateRef.current?.currentQuestion),
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'correct' || st === 'failed';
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
      const cleanMistakeTarget = buildPronunciationMistakeTarget(
        cur.currentQuestion
      );
      return {
        currentCard: cleanMistakeTarget || cur.currentQuestion,
        rawQuestionData: cur.currentQuestion,
        extraTags: [pickedLevel || safeLevelString, cfg.sourceMode],
        skippedTerm: stripPronunciationMarkers(cur.currentQuestion.term || '')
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
      checkStatus !== 'failed'
  );
  const isElapsedActive = Boolean(!isGenerating && currentQuestion);

  const timer = useGameTimer({
    initialTimeLeft:
      hasRestoredQuestion &&
      Number.isFinite(Number(savedPronun?.timeLeft)) &&
      Number(savedPronun?.timeLeft) > 0
        ? Number(savedPronun.timeLeft)
        : safeTimeLimit,
    timerMode,
    isRoundActive,
    isPaused: false,
    trackElapsed: true,
    isElapsedActive,
    initialElapsed: Math.max(0, Number(savedPronun?.time) || 0),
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
    /** @type {'en' | 'zh'} */
    const curLang = cfg.lang === 'zh' ? 'zh' : 'en';
    const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
      cfg.level,
      cfg.topic,
      curLang
    );
    const cursor = fallbackCursorRef.current;
    fallbackCursorRef.current += 1;
    return getPronunciationFallbackQuestion(
      curLang,
      pickedLevel || safeLevelString,
      cfg,
      cursor
    );
  }, []);

  /**
   * Cổng Consumer duy nhất cho Vua Ngữ Âm (Phương án A: Balanced Shuffle + Soft Anti-Repeat).
   */
  const presentQuestion = useCallback(
    /**
     * @param {any} rawQuestion
     * @param {{ hasActiveKey?: boolean }} [opts={}]
     */
    (rawQuestion, { hasActiveKey = true } = {}) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const cfg = configRef.current;
      /** @type {'en' | 'zh'} */
      const curLang = cfg.lang === 'zh' ? 'zh' : 'en';

      const normalized =
        normalizePronunciationQuestion(
          rawQuestion,
          curLang,
          Boolean(rawQuestion?.isAiGenerated),
          Boolean(rawQuestion?._isRescued)
        ) || getFallbackQuestion();

      /** @type {PronunciationQuestion} */
      const balancedQuestion = applyAntiStreak(normalized, streakTrackerRef);
      const nextTimeLimit = cfg.timeLimit;
      const nextCooldown = hasActiveKey ? getConfiguredUiCooldown(9) : 0;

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
      fetchPronunciationTask({
        safeLang: configRef.current.lang === 'zh' ? 'zh' : 'en',
        sourceMode:
          configRef.current.sourceMode === 'card' ? 'card' : 'ai_pure',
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
        missingKeyNotifiedRef,
        showToast: safeShowToast,
        harvestSafe
      }),
    [harvestSafe, hasExitedRef, isMountedRef, safeShowToast]
  );

  const fetchTaskRef = useRef(fetchTask);
  fetchTaskRef.current = fetchTask;

  // ==========================================================================
  // 5. GHI LỖI SAI & QUẢN LÝ TÚI NHÁP (GỠ DẤU CHO SỔ TAY, GIỮ DẤU CHO RETRYBAG)
  // ==========================================================================
  const recordPronunciationFailure = useCallback(
    /** @param {PronunciationQuestion | null | undefined} question */
    (question) => {
      if (!question) return;
      const cfg = configRef.current;
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        cfg.lang
      );
      const cleanMistakeTarget = buildPronunciationMistakeTarget(question);

      recordMistakeAndRetry({
        mistakeTarget: cleanMistakeTarget || question,
        retryPayload: question,
        extraTags: [pickedLevel || safeLevelString, cfg.sourceMode]
      });
    },
    [recordMistakeAndRetry]
  );

  const removePronunciationFromRetry = useCallback(
    /** @param {PronunciationQuestion | null | undefined} question */
    (question) => {
      if (!question) return;
      const termKey = stripPronunciationMarkers(question.term || '');
      const correctOpt = Array.isArray(question.options)
        ? question.options.find((o) => o && o.isCorrect)
        : null;
      const altKey = correctOpt
        ? stripPronunciationMarkers(correctOpt.text || '')
        : '';

      if (termKey) {
        removeRetryTerm(termKey);
      }
      if (altKey && altKey !== termKey) {
        removeRetryTerm(altKey);
      }
    },
    [removeRetryTerm]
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
    /** @param {any} [customStats] */
    (customStats = undefined) => {
      if (hasExitedRef.current) return;
      const cur = latestStateRef.current;
      // Khiên chống SyntheticEvent khi gắn trực tiếp onClick={handleEndGameInternal}
      const finalStats = resolveFinalStatsOverride(customStats, {
        correct: cur.correctCount || 0,
        wrong: cur.wrongCount || 0,
        time: elapsedTimeRef.current || cur.time || 0,
        score: cur.score || 0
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
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const aiTimeoutMs = getPronunciationTimeoutMs();
      const isOfflineFastTrack =
        !activeKey || (cfg.sourceMode === 'card' && !cfg.isAiMode);

      const poppedFast = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (poppedFast && isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(poppedFast, { hasActiveKey: Boolean(activeKey) });
        return;
      }

      setIsGenerating(true);
      await maintainQueue({
        isInitial: false,
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });
      if (!isMountedRef.current || hasExitedRef.current) return;

      let data = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!data) {
        emitSystemLog(
          'Queue cạn đạn lúc chuyển vòng Game Ngữ Âm',
          'Kích hoạt Hard Fallback'
        );
        if (activeKey) {
          safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        }
        data = getFallbackQuestion();
      }

      if (isMountedRef.current && !hasExitedRef.current && data) {
        presentQuestion(data, { hasActiveKey: Boolean(activeKey) });
      } else if (isMountedRef.current && !hasExitedRef.current) {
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
      /** @type {'en' | 'zh'} */
      const curLang = cfg.lang === 'zh' ? 'zh' : 'en';
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const { maxAmmo } = readAiCoreConfig({ defaultMaxAmmo: 4 });
      const aiTimeoutMs = getPronunciationTimeoutMs();
      const isOfflineFastTrack =
        !activeKey || (cfg.sourceMode === 'card' && !cfg.isAiMode);

      missingKeyNotifiedRef.current = false;

      // Dựng hoặc khôi phục bộ bài hạt giống cho Card Mode
      if (cfg.sourceMode === 'card') {
        const restoredDeck =
          savedPronun && Array.isArray(savedPronun.deck)
            ? sanitizePronunciationDeck(savedPronun.deck)
            : [];
        if (restoredDeck.length > 0) {
          deckRef.current = restoredDeck;
        } else {
          const seedCards = getSeedCardsForCardMode(cardsRef.current, curLang);
          deckRef.current =
            Utils && typeof Utils.shuffleArray === 'function'
              ? Utils.shuffleArray([...seedCards])
              : [...seedCards];
        }
      } else {
        deckRef.current = [];
      }

      // Điểm khởi tạo QueueEngine duy nhất (tự hủy bản cũ chống rò rỉ)
      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);
      coordinatorRefProxy.current = coordinatorRef.current;

      // Nhánh 1: Resume câu đang làm dở (ghi nhận lịch sử Phương án A không xáo lại option)
      if (hasRestoredQuestion && savedPronun?.currentQuestion) {
        applyAntiStreak(savedPronun.currentQuestion, streakTrackerRef, {
          recordOnly: true,
          onlyIfEmpty: true
        });
        setIsGenerating(false);

        const savedWait = Number(savedPronun.aiWaitTime) || 0;
        if (savedWait > 0) {
          startAiWaitCooldown(savedWait);
        } else {
          clearAiWaitTimer();
        }

        maintainQueue({
          isInitial: false,
          timeoutMs: aiTimeoutMs,
          isOfflineFastTrack
        }).catch(() => {});
        return;
      }

      // Nhánh 2: Ván mới hoặc Resume sau khi câu trước đã chốt / thoát ngang
      isInitializingRef.current = !savedPronun;
      aiGeneratedCountRef.current = 0;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: !savedPronun,
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack
      });
      if (isCancelled() || hasExitedRef.current) {
        isInitializingRef.current = false;
        return;
      }

      let firstData = popAndMaintain({
        timeoutMs: aiTimeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!firstData) {
        emitSystemLog(
          savedPronun
            ? 'Queue cạn đạn lúc Resume Game Ngữ Âm'
            : 'Queue cạn đạn lúc khởi tạo Game Ngữ Âm',
          'Kích hoạt Hard Fallback'
        );
        if (activeKey) {
          safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        }
        firstData = getFallbackQuestion();
      }

      isInitializingRef.current = false;
      if (isCancelled() || hasExitedRef.current) return;

      if (firstData) {
        presentQuestion(firstData, { hasActiveKey: Boolean(activeKey) });
        if (!savedPronun && activeKey) {
          safeShowToast('Hoàn tất! Bắt đầu luyện phát âm.', 'success');
        }
      } else {
        setIsGenerating(false);
        handleEndGameInternal({ correct: 0, time: 0, wrong: 0, score: 0 });
      }
    }, 50);
    // Chạy đúng 1 lần cho mỗi phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (CHỌN ĐÁP ÁN · BỎ QUA · HẾT GIỜ · THOÁT)
  // ==========================================================================
  const handleOptionClick = useCallback(
    /** @param {number} idx */
    (idx) => {
      if (
        checkStatus === 'correct' ||
        checkStatus === 'failed' ||
        checkStatus === 'wrong_retry' ||
        isGenerating ||
        !currentQuestion ||
        !Array.isArray(currentQuestion.options)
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
          removePronunciationFromRetry(currentQuestion);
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
          recordPronunciationFailure(currentQuestion);
          setCheckStatus('failed');
          setWrongCount((p) => p + 1);
          latestStateRef.current = {
            ...latestStateRef.current,
            selectedIndex: idx,
            checkStatus: 'failed',
            attempts: newAttempts,
            combo: 1,
            wrongCount: (latestStateRef.current.wrongCount || 0) + 1
          };
          safeShowToast('Đã hết lượt!', 'error');
          proceedToNext(7);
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
          }, 900);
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
      recordPronunciationFailure,
      removePronunciationFromRetry,
      safeShowToast,
      scheduleAutoSave
    ]
  );

  const handleSkip = useCallback(() => {
    if (
      checkStatus === 'correct' ||
      checkStatus === 'failed' ||
      isGenerating ||
      !currentQuestion
    ) {
      return;
    }

    clearRetryResetTimer();
    recordPronunciationFailure(currentQuestion);
    setCombo(1);
    setCheckStatus('failed');
    setWrongCount((p) => p + 1);
    setAttempts(2);
    latestStateRef.current = {
      ...latestStateRef.current,
      checkStatus: 'failed',
      combo: 1,
      attempts: 2,
      wrongCount: (latestStateRef.current.wrongCount || 0) + 1
    };
    safeShowToast('Đã bỏ qua!', 'error');
    proceedToNext(7);
    persistNow();
  }, [
    checkStatus,
    clearRetryResetTimer,
    currentQuestion,
    isGenerating,
    persistNow,
    proceedToNext,
    recordPronunciationFailure,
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
      cur.checkStatus === 'failed'
    ) {
      return;
    }
    isTimeoutHandledRef.current = true;
    clearRetryResetTimer();
    recordPronunciationFailure(cur.currentQuestion);
    setCombo(1);
    setAttempts(2);
    setCheckStatus('failed');
    setWrongCount((p) => p + 1);
    latestStateRef.current = {
      ...cur,
      checkStatus: 'failed',
      combo: 1,
      attempts: 2,
      wrongCount: (cur.wrongCount || 0) + 1
    };
    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    proceedToNext(7);
    persistNow();
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordPronunciationFailure,
    safeShowToast
  ]);

  onTimeUpRef.current = handleQuestionTimeUp;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (st === 'correct' || st === 'failed') {
        nextRoundRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Thoát về Menu kèm kỷ luật thoát ngang, khóa hasExitedRef & diệt Ghost Resume 0/0
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    const cur = latestStateRef.current;
    const totalAnswered = (cur.correctCount || 0) + (cur.wrongCount || 0);

    // Nếu hủy Loading ở 0/0 chưa có câu hỏi -> quay thẳng về Menu không phạt, không tạo Resume rỗng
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