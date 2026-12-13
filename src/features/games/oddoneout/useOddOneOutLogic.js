// ============================================================================
// FILE 64c/144: src/features/games/oddoneout/useOddOneOutLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/OddOneOut) — Đợt 4C-2 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 14:44 (GMT+7)
// NHIỆM VỤ: Động cơ Sub-Hook quản lý toàn bộ vòng đời trò chơi Tìm Từ Khác Loại
//           (Odd One Out — 1/1 named export, 0 export default thừa):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A: `useGameTimer` (đếm
//              ngược câu hỏi, đếm tăng `time`, đồng hồ kết quả & phanh AI
//              wall-clock), `useGameQueueCoordinator` (1 điểm `mountCoordinator`
//              duy nhất chuẩn StrictMode 50ms) và `useMiniGameSession`
//              (`hasExitedRef`, `beforeunload`, `persistNow`, `harvestSafe`).
//           2. Nâng cấp trộn từ lên Phương án A (`applyAntiStreak` W=8,
//              alpha=0.28, cấm X-X-X) tại 1 cổng Consumer duy nhất `presentQuestion`
//              kèm lưu/khôi phục `answerPosHistory` (8 câu) qua Resume.
//           3. Vá đồng bộ toàn bộ lỗi pháp y từ Kiểm toán Vòng 1 & Vòng 2:
//              - Vá Phát hiện #9: đóng gói `buildOddOneOutRetryPayload` có `term`
//                top-level cho cả 3 cổng (sai/hết giờ, Back & beforeunload).
//              - Vá chống bấm đúp & Soft-Lock `wrong_retry`, ghi tức thời
//                `persistNow()` 0ms khi chốt câu.
//              - Giữ chuẩn `checkStatus: 'success' | 'failed'` khớp `OddOneOutUI`
//                và gọi `removeFromRetryBag` đủ 3 tham số `(gameType, oddWord, words)`.
//              - Vá bẫy `SyntheticEvent`, Ghost Resume `0/0` & Phanh AI Offline.
//           4. Bảo toàn 100% 24 thuộc tính trả về cho `OddOneOutPlayScreen`.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  toCanonicalHarvestLevelKey,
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
  normalizeOddWordKey,
  normalizeOddOneOutQuestion,
  sanitizeOddCardDeck,
  extractCleanBaseCardsFromQueue,
  buildOddOneOutRetryPayload,
  buildOddOneOutMistakeCard,
  sanitizeOddOneOutStatusForSave,
  resolveFinalStatsOverride
} from './oddOneOutUtils.js';
import {
  buildInitialOddCardDeck,
  getRescuedOddQuestion,
  fetchOddOneOutTask
} from './oddOneOutTaskFactory.js';

/**
 * @typedef {import('./oddOneOutUtils.js').OddOneOutQuestion} OddOneOutQuestion
 */

/**
 * Đọc giới hạn timeout AI động từ `fc_ai_config` (kẹp an toàn 10s..45s).
 *
 * @returns {number}
 */
const getOddTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(45000, Math.max(10000, Math.round(loadingTime * 1000)));
};

/**
 * Hook quản lý toàn bộ state, hàng đợi AI/Hybrid/Offline, Phương án A,
 * đồng hồ & tự lưu phiên cho trò chơi Tìm Từ Khác Loại (Odd One Out).
 *
 * @param {Array<Record<string, any>>} [cards=[]]
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useOddOneOutLogic = (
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
  const sourceMode = safeCfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  const isAiMode = Boolean(
    safeCfg.isAiMode || safeCfg.aiMode || sourceMode === 'ai_pure'
  );
  const timerMode = Boolean(safeCfg.timerMode);
  const parsedTimeLimit = Number(safeCfg.timeLimit);
  const safeTimeLimit =
    Number.isFinite(parsedTimeLimit) && parsedTimeLimit >= 5
      ? parsedTimeLimit
      : 15;
  const canonicalLevel = toCanonicalHarvestLevelKey(safeCfg.level, safeLang);

  const savedState = safeCfg.savedState || null;
  /** @type {Record<string, any> | null} */
  const savedSt =
    savedState?.oddOneOutState && typeof savedState.oddOneOutState === 'object'
      ? savedState.oddOneOutState
      : null;

  const hasRestoredQuestion = Boolean(
    savedSt &&
      !savedSt._needsNextOnResume &&
      savedSt.checkStatus !== 'success' &&
      savedSt.checkStatus !== 'failed' &&
      savedSt.currentQuestion &&
      Array.isArray(savedSt.currentQuestion.words) &&
      savedSt.currentQuestion.words.length >= 2
  );

  // ==========================================================================
  // 1. STATE CHƠI GAME (KHÔI PHỤC AN TOÀN + TỰ CHỮA LÀNH SOFT-LOCK)
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => OddOneOutQuestion | null} */ (() => {
      if (!hasRestoredQuestion || !savedSt) return null;
      return normalizeOddOneOutQuestion(savedSt.currentQuestion);
    })
  );

  const [selectedIndex, setSelectedIndex] = useState(
    /** @type {() => number | null} */ (() => {
      if (!hasRestoredQuestion || !savedSt) return null;
      if (savedSt.checkStatus === 'wrong_retry') return null;
      const idx = savedSt.selectedIndex;
      return typeof idx === 'number' && Number.isInteger(idx) ? idx : null;
    })
  );

  const [checkStatus, setCheckStatus] = useState(() =>
    hasRestoredQuestion && savedSt
      ? sanitizeOddOneOutStatusForSave(savedSt.checkStatus)
      : 'idle'
  );

  const [attempts, setAttempts] = useState(() =>
    hasRestoredQuestion && savedSt
      ? Math.max(0, Number(savedSt.attempts) || 0)
      : 0
  );
  const [score, setScore] = useState(() =>
    Math.max(0, Number(savedSt?.score) || 0)
  );
  const [combo, setCombo] = useState(() =>
    Math.max(1, Number(savedSt?.combo) || 1)
  );
  const [playedCount, setPlayedCount] = useState(() =>
    Math.max(0, Number(savedSt?.playedCount) || 0)
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(() =>
    Math.max(0, Number(savedSt?.correctCount) || 0)
  );
  const [wrongCount, setWrongCount] = useState(() =>
    Math.max(0, Number(savedSt?.wrongCount) || 0)
  );
  const [isGenerating, setIsGenerating] = useState(() => !hasRestoredQuestion);

  // ==========================================================================
  // 2. REFS ĐỒNG BỘ 0ms (CHỐNG DEPENDENCY RE-BOOT & STALE CLOSURE)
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
    dataMode: safeCfg.dataMode === 'sentence' ? 'sentence' : 'vocab',
    level: safeCfg.level,
    topic: safeCfg.topic,
    canonicalLevel,
    apiKey: safeCfg.apiKey || ''
  };

  const configRef = useRef(resolvedHookConfig);
  configRef.current = resolvedHookConfig;

  const callbacksRef = useRef(safeCallbacks);
  callbacksRef.current = safeCallbacks;

  const onUpdateCardsRef = useRef(
    /** @type {((cards: Array<Record<string, any>>) => void) | undefined} */ (
      safeCallbacks.onUpdateCards
    )
  );
  onUpdateCardsRef.current = safeCallbacks.onUpdateCards;

  const cardsRef = useRef(Array.isArray(cards) ? cards : []);
  cardsRef.current = Array.isArray(cards) ? cards : [];

  const globalRetryBagRef = useRef(safeCfg.globalRetryBag || {});
  globalRetryBagRef.current = safeCfg.globalRetryBag || {};

  const historyQueueRef = useRef(
    /** @type {string[]} */ (readFreshAiMemory())
  );

  // Phục hồi deck sạch cho Card Mode (hỗ trợ cả phiên cũ lưu mảng chỉ số số nguyên)
  const deckRef = useRef(
    /** @type {Array<Record<string, any>>} */ (
      (() => {
        if (sourceMode !== 'card' || !Array.isArray(savedSt?.deck)) return [];
        const rawSavedDeck = savedSt.deck;
        if (rawSavedDeck.length > 0 && typeof rawSavedDeck[0] === 'number') {
          const sourceList = Array.isArray(cards) ? cards : [];
          return sanitizeOddCardDeck(
            rawSavedDeck
              .map((/** @type {number} */ idx) => sourceList[idx])
              .filter(Boolean)
          );
        }
        return sanitizeOddCardDeck(rawSavedDeck);
      })()
    )
  );

  // Lịch sử vị trí từ khác loại Phương án A (W = 8, mới nhất ở index 0)
  const streakTrackerRef = useRef(
    /** @type {number[]} */ (
      Array.isArray(savedSt?.answerPosHistory)
        ? savedSt.answerPosHistory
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

  const retryResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const onTimeUpRef = useRef(/** @type {(() => void) | null} */ (null));
  const nextRoundRef = useRef(/** @type {() => void} */ (() => {}));

  const latestStateRef = useRef(/** @type {Record<string, any>} */ ({}));
  const coordinatorRefProxy = useRef(/** @type {any} */ (null));

  // Toast an toàn chuẩn 2 tham số (text, type) khớp GameView Ver 1.5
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
      return;
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.globalShowToast === 'function'
    ) {
      window.globalShowToast(text, type);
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
      const cfg = configRef.current;
      const isCardMode = cfg.sourceMode === 'card';
      const cleanDeck = isCardMode
        ? sanitizeOddCardDeck([
            ...extractCleanBaseCardsFromQueue(coordinatorRefProxy.current),
            ...(Array.isArray(deckRef.current) ? deckRef.current : [])
          ])
        : [];

      const isSettled =
        cur.checkStatus === 'success' || cur.checkStatus === 'failed';
      const needsNext =
        overrides._needsNextOnResume !== undefined
          ? Boolean(overrides._needsNextOnResume)
          : Boolean(
              overrides.penalizedOnExit || cur._penalizedOnExit || isSettled
            );

      const safeStatus = sanitizeOddOneOutStatusForSave(cur.checkStatus);
      const safeSelectedIdx =
        cur.checkStatus === 'wrong_retry' ? null : cur.selectedIndex;

      return {
        oddOneOutState: {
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
          timeLeft: needsNext ? cfg.timeLimit : cur.timeLeft,
          aiWaitTime: needsNext ? 0 : cur.aiWaitTime || 0,
          deck: cleanDeck,
          answerPosHistory: Array.isArray(streakTrackerRef.current)
            ? streakTrackerRef.current.slice(0, 8)
            : [],
          _needsNextOnResume: needsNext,
          ...overrides
        },
        config: {
          sourceMode: cfg.sourceMode,
          isAiMode: cfg.isAiMode,
          aiMode: cfg.aiMode,
          timerMode: cfg.timerMode,
          timeLimit: cfg.timeLimit,
          dataMode: cfg.dataMode || 'vocab',
          level: cfg.level,
          topic: cfg.topic
        }
      };
    },
    []
  );

  const session = useMiniGameSession({
    gameType: 'oddoneout',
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
      const levelTag = toCanonicalHarvestLevelKey(
        pickedLevel || safeLevelString,
        cfg.lang
      );
      const mistakeTarget = buildOddOneOutMistakeCard(cur.currentQuestion);
      // Vá Phát hiện #9: luôn gắn `term` top-level cho RetryBag ở cả Back & beforeunload
      const retryPayload = buildOddOneOutRetryPayload(cur.currentQuestion);
      return {
        currentCard: mistakeTarget || cur.currentQuestion,
        rawQuestionData: retryPayload || cur.currentQuestion,
        extraTags: [levelTag, cfg.sourceMode],
        skippedTerm: String(cur.currentQuestion.oddWord || '').trim()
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
      checkStatus !== 'success' &&
      checkStatus !== 'failed'
  );
  const isElapsedActive = Boolean(!isGenerating && currentQuestion);

  const timer = useGameTimer({
    initialTimeLeft:
      hasRestoredQuestion &&
      savedSt &&
      Number.isFinite(Number(savedSt.timeLeft)) &&
      Number(savedSt.timeLeft) > 0
        ? Number(savedSt.timeLeft)
        : safeTimeLimit,
    timerMode,
    isRoundActive,
    isPaused: false,
    trackElapsed: true,
    isElapsedActive,
    initialElapsed: Math.max(0, Number(savedSt?.time) || 0),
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

  useEffect(() => {
    return () => {
      clearRetryResetTimer();
    };
  }, [clearRetryResetTimer]);

  // ==========================================================================
  // 4. CỔNG HIỂN THỊ PHƯƠNG ÁN A, CỨU HỘ & NHÀ MÁY NẠP ĐẠN
  // ==========================================================================
  const getFallbackQuestion = useCallback(
    /** @param {string} [contextLabel=''] */
    (contextLabel = '') => {
      const cfg = configRef.current;
      /** @type {'en' | 'zh'} */
      const curLang = toSafeLang(cfg.lang);
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        curLang
      );
      return getRescuedOddQuestion(
        curLang,
        pickedLevel || safeLevelString,
        cfg,
        contextLabel,
        contextLabel ? safeShowToast : undefined
      );
    },
    [safeShowToast]
  );

  /**
   * Cổng Consumer duy nhất cho OddOneOut (Phương án A: Balanced Shuffle + Soft Anti-Repeat).
   */
  const presentQuestion = useCallback(
    /**
     * @param {any} rawQuestion
     * @param {{ hasActiveKey?: boolean }} [opts={}]
     */
    (rawQuestion, { hasActiveKey = false } = {}) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const cfg = configRef.current;

      const normalized =
        normalizeOddOneOutQuestion(rawQuestion) || getFallbackQuestion();

      /** @type {OddOneOutQuestion} */
      const balancedQuestion = applyAntiStreak(normalized, streakTrackerRef);
      const nextTimeLimit = cfg.timeLimit;
      const shouldUseCooldown =
        (cfg.sourceMode === 'ai_pure' || cfg.isAiMode) && hasActiveKey;
      const nextCooldown = shouldUseCooldown ? getConfiguredUiCooldown(9) : 0;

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
      fetchOddOneOutTask({
        configRef,
        cardsRef,
        deckRef,
        globalRetryBagRef,
        historyQueueRef,
        isMountedRef,
        hasExitedRef,
        isInitializingRef,
        aiGeneratedCountRef,
        onUpdateCardsRef,
        showToast: safeShowToast,
        harvestSafe
      }),
    [harvestSafe, hasExitedRef, isMountedRef, safeShowToast]
  );

  const fetchTaskRef = useRef(fetchTask);
  fetchTaskRef.current = fetchTask;

  // ==========================================================================
  // 5. GHI LỖI SAI & QUẢN LÝ TÚI NHÁP (ĐỦ `term` TOP-LEVEL + 3 THAM SỐ XÓA)
  // ==========================================================================
  const recordOddFailure = useCallback(
    /** @param {OddOneOutQuestion | null | undefined} question */
    (question) => {
      if (!question) return;
      const cfg = configRef.current;
      const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
        cfg.level,
        cfg.topic,
        cfg.lang
      );
      const levelTag = toCanonicalHarvestLevelKey(
        pickedLevel || safeLevelString,
        cfg.lang
      );
      const mistakeTarget = buildOddOneOutMistakeCard(question);
      const retryPayload = buildOddOneOutRetryPayload(question);

      recordMistakeAndRetry({
        mistakeTarget: mistakeTarget || question,
        retryPayload: retryPayload || question,
        extraTags: [levelTag, cfg.sourceMode]
      });
    },
    [recordMistakeAndRetry]
  );

  // Giữ nguyên chữ ký 3 tham số `(gameType, oddWord, wordsArray)` khớp useRetryBagManager
  const removeOddFromRetryBag = useCallback(
    /** @param {OddOneOutQuestion | null | undefined} question */
    (question) => {
      if (!question) return;
      const removeFn = callbacksRef.current?.removeFromRetryBag;
      if (typeof removeFn !== 'function') return;
      const oddTerm = String(question.oddWord || '').trim();
      const wordsArray = Array.isArray(question.words) ? question.words : [];
      if (oddTerm) {
        try {
          removeFn('oddoneout', oddTerm, wordsArray);
        } catch {
          // Bỏ qua an toàn
        }
      }
    },
    []
  );

  // ==========================================================================
  // 6. KẾT THÚC VÁN, CHUYỂN VÒNG & KHỞI TẠO STRICTMODE 50ms
  // ==========================================================================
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
    /** @param {any} [customStats] */
    (customStats = undefined) => {
      if (hasExitedRef.current) return;
      const cur = latestStateRef.current;
      // Khiên chống SyntheticEvent khi gắn trực tiếp onClick={handleEndGameInternal}
      const finalStats = resolveFinalStatsOverride(customStats, {
        correct: cur.correctCount || 0,
        wrong: cur.wrongCount || 0,
        time: elapsedTimeRef.current || cur.time || 0
      });

      markExited();
      isInitializingRef.current = false;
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

    clearRetryResetTimer();
    stopResultCountdown({ resetPause: true });
    setPlayedCount((prev) => prev + 1);

    try {
      const cfg = configRef.current;
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const aiTimeoutMs = getOddTimeoutMs();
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
        data = getFallbackQuestion(
          'Queue cạn đạn lúc chuyển vòng Game Từ Khác Loại'
        );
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
      const curLang = toSafeLang(cfg.lang);
      const activeKey = resolveActiveApiKey(cfg.apiKey);
      const { maxAmmo } = readAiCoreConfig({ defaultMaxAmmo: 4 });
      const aiTimeoutMs = getOddTimeoutMs();
      const isOfflineFastTrack =
        !activeKey || (cfg.sourceMode === 'card' && !cfg.isAiMode);

      // Dựng hoặc khôi phục bộ thẻ gốc sạch cho Card Mode
      if (cfg.sourceMode === 'card') {
        if (!savedSt || deckRef.current.length === 0) {
          deckRef.current = buildInitialOddCardDeck(
            cardsRef.current,
            curLang,
            cfg.canonicalLevel,
            {
              notifyOnLowDeck: !savedSt,
              showToast: safeShowToast
            }
          );
        }
      } else {
        deckRef.current = [];
      }

      // 1 điểm khởi tạo QueueEngine duy nhất (tự hủy bản cũ chống rò rỉ)
      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);
      coordinatorRefProxy.current = coordinatorRef.current;

      // Nhánh 1: Resume câu đang chơi dở (ghi nhận lịch sử Phương án A không xáo lại từ)
      if (hasRestoredQuestion && savedSt?.currentQuestion) {
        applyAntiStreak(savedSt.currentQuestion, streakTrackerRef, {
          recordOnly: true,
          onlyIfEmpty: true
        });
        setIsGenerating(false);

        const savedWait = Number(savedSt.aiWaitTime) || 0;
        if (savedWait > 0 && (cfg.sourceMode === 'ai_pure' || cfg.isAiMode)) {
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
      isInitializingRef.current = !savedSt;
      aiGeneratedCountRef.current = 0;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: !savedSt,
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
        firstData = getFallbackQuestion(
          savedSt
            ? 'Queue cạn đạn lúc Resume Game Từ Khác Loại'
            : 'Queue cạn đạn lúc khởi tạo Game Từ Khác Loại'
        );
      }

      isInitializingRef.current = false;
      if (isCancelled() || hasExitedRef.current) return;

      if (firstData) {
        presentQuestion(firstData, { hasActiveKey: Boolean(activeKey) });
        if (!savedSt) {
          safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
        }
      } else {
        setIsGenerating(false);
        handleEndGameInternal({ correct: 0, time: 0, wrong: 0 });
      }
    }, 50);
    // Chạy đúng 1 lần cho mỗi phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (CHỌN TỪ · BỎ QUA · HẾT GIỜ · THOÁT KỶ LUẬT)
  // ==========================================================================
  const handleOptionClick = useCallback(
    /** @param {number} idx */
    (idx) => {
      if (
        checkStatus === 'success' ||
        checkStatus === 'failed' ||
        checkStatus === 'wrong_retry' ||
        isGenerating ||
        !currentQuestion ||
        !Array.isArray(currentQuestion.words) ||
        idx < 0 ||
        idx >= currentQuestion.words.length
      ) {
        return;
      }

      clearRetryResetTimer();
      const clickedWord = currentQuestion.words[idx];
      setSelectedIndex(idx);

      const isCorrect =
        normalizeOddWordKey(clickedWord) !== '' &&
        normalizeOddWordKey(clickedWord) ===
          normalizeOddWordKey(currentQuestion.oddWord);

      if (isCorrect) {
        if (attempts === 0) {
          removeOddFromRetryBag(currentQuestion);
        }
        const nextCorrect = (latestStateRef.current.correctCount || 0) + 1;
        const nextScore = (latestStateRef.current.score || 0) + 15 * combo;
        const nextCombo = combo + 1;

        setCheckStatus('success');
        setCorrectCount(nextCorrect);
        setScore(nextScore);
        setCombo(nextCombo);
        latestStateRef.current = {
          ...latestStateRef.current,
          selectedIndex: idx,
          checkStatus: 'success',
          correctCount: nextCorrect,
          score: nextScore,
          combo: nextCombo
        };
        safeShowToast('Xuất sắc!', 'success');
        proceedToNext(6);
        // Lưu tức thời 0ms ngay khi chốt câu chống mất _needsNextOnResume nếu F5 sớm
        persistNow();
      } else {
        const newAttempts = attempts + 1;
        const nextScore = Math.max(0, (latestStateRef.current.score || 0) - 5);
        setAttempts(newAttempts);
        setCombo(1);
        setScore(nextScore);

        if (newAttempts >= 2) {
          const nextWrong = (latestStateRef.current.wrongCount || 0) + 1;
          recordOddFailure(currentQuestion);
          setCheckStatus('failed');
          setWrongCount(nextWrong);
          latestStateRef.current = {
            ...latestStateRef.current,
            selectedIndex: idx,
            checkStatus: 'failed',
            attempts: newAttempts,
            score: nextScore,
            combo: 1,
            wrongCount: nextWrong
          };
          safeShowToast('Đã hết lượt!', 'error');
          proceedToNext(8);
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
      recordOddFailure,
      removeOddFromRetryBag,
      safeShowToast,
      scheduleAutoSave
    ]
  );

  const handleSkip = useCallback(() => {
    if (
      checkStatus === 'success' ||
      checkStatus === 'failed' ||
      isGenerating ||
      !currentQuestion
    ) {
      return;
    }

    clearRetryResetTimer();
    recordOddFailure(currentQuestion);
    const nextWrong = (latestStateRef.current.wrongCount || 0) + 1;

    setCombo(1);
    setCheckStatus('failed');
    setWrongCount(nextWrong);
    setAttempts(2);
    latestStateRef.current = {
      ...latestStateRef.current,
      checkStatus: 'failed',
      combo: 1,
      attempts: 2,
      wrongCount: nextWrong
    };
    safeShowToast('Đã bỏ qua!', 'error');
    proceedToNext(8);
    persistNow();
  }, [
    checkStatus,
    clearRetryResetTimer,
    currentQuestion,
    isGenerating,
    persistNow,
    proceedToNext,
    recordOddFailure,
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
      cur.checkStatus === 'success' ||
      cur.checkStatus === 'failed'
    ) {
      return;
    }
    isTimeoutHandledRef.current = true;
    clearRetryResetTimer();
    recordOddFailure(cur.currentQuestion);
    const nextWrong = (cur.wrongCount || 0) + 1;

    setCombo(1);
    setAttempts(2);
    setCheckStatus('failed');
    setWrongCount(nextWrong);
    latestStateRef.current = {
      ...cur,
      checkStatus: 'failed',
      combo: 1,
      attempts: 2,
      wrongCount: nextWrong
    };
    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    proceedToNext(8);
    persistNow();
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    persistNow,
    proceedToNext,
    recordOddFailure,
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

    // Nếu hủy Loading ở 0/0 chưa hiện câu hỏi -> quay thẳng về Menu không phạt, không tạo Resume rỗng
    if (!cur.currentQuestion && totalAnswered === 0) {
      markExited();
      isInitializingRef.current = false;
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
    safeShowToast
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
    handleSaveAndBack,
    handleEndGameInternal,
    aiWaitTime
  };
};