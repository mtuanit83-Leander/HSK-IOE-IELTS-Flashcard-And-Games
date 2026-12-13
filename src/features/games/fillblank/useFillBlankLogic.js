// ============================================================================
// FILE 60c/144: src/features/games/fillblank/useFillBlankLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Đợt 4C-2 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 18:10 (GMT+7)
// NHIỆM VỤ: Sub-Hook điều khiển toàn bộ vòng đời trò chơi Điền Từ (Fill in the
//           Blank — 1/1 named export, 0 export default thừa, sạch Knip/tsc/Radar):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A:
//              - `useGameQueueCoordinator` (`mode: 'single'`, 1 điểm mount duy
//                nhất, diệt 3 điểm gọi trùng `QueueEngine`, boot 50ms StrictMode).
//              - `useGameTimer` (`stepMs: 1000`, `trackElapsed: true`, vá lỗi
//                `timeLeft = 0` khi Resume, tắt phanh AI 0s khi Offline).
//              - `useMiniGameSession` (`gameType: 'fillblank'`, `beforeunload`,
//                `persistNow()` 0ms khi chốt câu, `harvestSafe` 2 tham số).
//           2. Vá Phát hiện #9: Dùng `buildFillBlankRetryPayload` gắn khóa
//              `term` top-level thống nhất cho cả 3 cổng (sai/skip/timeout,
//              thoát ngang Back và `beforeunload`).
//           3. Vá Phát hiện #14: Đếm trung thực `aiAmmoCount` từ các câu
//              `item.isAiGenerated === true` trong hàng đợi (không báo láo đạn AI
//              khi chạy Offline), bảo toàn Hell Mode (`<= 15s`, `x3` điểm, `-15đ`)
//              và lưu kèm `config` trong snapshot Resume.
//           4. Áp dụng Checklist `checkJs`: Gắn tường minh `@type {() => FillBlankCheckStatus}`
//              cho `checkStatus`, chấm điểm Pinyin 1-1 qua `evaluateFillBlankAnswer`,
//              giữ đúng 3 lượt thử + `'idle' | 'wrong_retry' | 'correct' | 'wrong'`,
//              khiên `SyntheticEvent`, diệt Ghost Resume 0/0, trả đủ 25/25 thuộc tính.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  readAiCoreConfig,
  readFreshAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import {
  resolveActiveApiKey,
  getConfiguredUiCooldown
} from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  toSafeLang,
  normalizeFillBlankQuestion,
  extractCleanBaseCardsFromQueue,
  sanitizeFillBlankDeck,
  evaluateFillBlankAnswer,
  buildFillBlankRetryPayload,
  buildFillBlankMistakeCard,
  resolveFillBlankConfig,
  sanitizeFillBlankStatusForSave,
  resolveFinalStatsOverride
} from './fillBlankUtils.js';
import {
  buildFillBlankCardDeck,
  buildOfflineFillQuestion,
  getJitFallbackFillQuestion,
  fetchFillBlankTask
} from './fillBlankTaskFactory.js';

/**
 * @typedef {import('./fillBlankUtils.js').FillBlankQuestion} FillBlankQuestion
 * @typedef {import('./fillBlankUtils.js').FillBlankCheckStatus} FillBlankCheckStatus
 * @typedef {import('./fillBlankTaskFactory.js').FillBlankTaskFactoryContext} FillBlankTaskFactoryContext
 */

/**
 * Sub-Hook quản lý toàn bộ state, hàng đợi AI, chấm điểm EN/ZH + Pinyin 1-1,
 * chế độ Địa ngục (Hell Mode), đồng hồ và tự lưu cho trò chơi Điền Từ.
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
    cfg.savedState && typeof cfg.savedState === 'object'
      ? cfg.savedState
      : null;
  const savedFillBlank =
    savedState?.fillBlankState && typeof savedState.fillBlankState === 'object'
      ? savedState.fillBlankState
      : null;

  // Chuẩn hóa cấu hình bảo toàn Hell Mode (`<= 15s`, `x3` điểm) & Array Armor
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
    dataMode,
    difficulty,
    isHellMode,
    aiChallenge,
    effectiveAiMode,
    timerMode,
    timeLimit,
    effectiveTimeLimit,
    safeLevelString,
    canonicalHarvestLevel
  } = resolved;

  const isPaused = Boolean(cfg.isPaused);
  const globalRetryBag = cfg.globalRetryBag || null;

  // Kiểm tra phiên lưu có câu hỏi đang làm dở hợp lệ để khôi phục ngay hay không
  const initialRestoredQuestion = (() => {
    if (!savedFillBlank) return null;
    const savedStatus = sanitizeFillBlankStatusForSave(
      savedFillBlank.checkStatus
    );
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
  // 1. STATE CHÍNH & REFS ĐỒNG BỘ 0ms (CHUẨN CHECKLIST CHECKJS)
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
  const [attempts, setAttempts] = useState(() =>
    hasRestorableActiveQuestion ? Number(savedFillBlank?.attempts) || 0 : 0
  );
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
  const [isGenerating, setIsGenerating] = useState(
    () => !hasRestorableActiveQuestion
  );
  const [aiAmmoCount, setAiAmmoCount] = useState(0);

  // Refs đồng bộ cấu hình, callbacks, thẻ bài & hàng đợi (0ms sync)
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
  /** @type {import('react').MutableRefObject<string[]>} */
  const historyQueueRef = useRef(readFreshAiMemory());
  const isInitializingRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const isGeneratingRef = useRef(isGenerating);
  const isPausedRef = useRef(isPaused);
  const needsNextOnExitRef = useRef(false);
  const retryResetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const latestStateRef = useRef({});

  // Đồng bộ Refs tức thời 0ms trong thân render
  configRef.current = {
    ...cfg,
    ...resolved,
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

  // Refs truy cập chéo (0 TDZ, chữ ký tường minh sạch tsc)
  /** @type {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} */
  const buildSnapshotRef = useRef(() => null);
  /** @type {import('react').MutableRefObject<() => Promise<FillBlankQuestion>>} */
  const fetchTaskRef = useRef(async () =>
    buildOfflineFillQuestion(
      null,
      configRef.current,
      true,
      enrichedCardsRef.current
    )
  );
  /** @type {import('react').MutableRefObject<() => void>} */
  const nextRoundRef = useRef(() => {});
  /** @type {import('react').MutableRefObject<() => void>} */
  const handleTimeoutRef = useRef(() => {});
  const onTimeUpRef = useRef(
    /** @type {(() => void) | null} */ (() => {
      handleTimeoutRef.current();
    })
  );

  // ==========================================================================
  // 2. LẮP RÁP BỘ 3 HOOK LÕI SÓNG 4A
  // ==========================================================================
  const session = useMiniGameSession({
    gameType: 'fillblank',
    configRef,
    onAutoSave: cbs.onAutoSave,
    onLogWrong: cbs.onLogWrong,
    addToRetryBag: cbs.addToRetryBag,
    removeFromRetryBag: cbs.removeFromRetryBag,
    onSaveToHarvest: cbs.onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    exitDisciplineMode: 'standard',
    enableBeforeUnload: true,
    historyRef: historyQueueRef,
    isQuestionExposed: () =>
      Boolean(
        !isGeneratingRef.current && latestStateRef.current?.currentQuestion
      ),
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'correct' || st === 'wrong';
    },
    canPeriodicAutoSave: () =>
      Boolean(
        !isGeneratingRef.current && latestStateRef.current?.currentQuestion
      ),
    getExitPenaltyContext: () => {
      const curQ = latestStateRef.current?.currentQuestion;
      if (!curQ) return null;
      // Vá Phát hiện #9: luôn gắn khóa `term` top-level cho RetryBag ở cả Back & beforeunload
      const retryPayload = buildFillBlankRetryPayload(curQ) || curQ;
      return {
        currentCard: curQ,
        rawQuestionData: retryPayload,
        extraTags: [
          configRef.current.safeLevelString,
          configRef.current.sourceMode
        ],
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
    scheduleBoot
  } = queue;

  const hasActiveApiKeyNow = Boolean(resolveActiveApiKey(cfg.apiKey));

  // Vá lỗi Resume timeLeft = 0 gây kích nổ hết giờ tức thì
  const initialTimeLeftValue = (() => {
    const savedTl = Number(savedFillBlank?.timeLeft);
    if (
      hasRestorableActiveQuestion &&
      Number.isFinite(savedTl) &&
      savedTl > 0
    ) {
      return Math.min(savedTl, effectiveTimeLimit);
    }
    return effectiveTimeLimit;
  })();

  const timer = useGameTimer({
    initialTimeLeft: initialTimeLeftValue,
    timerMode,
    isRoundActive:
      !isGenerating &&
      Boolean(currentQuestion) &&
      (checkStatus === 'idle' || checkStatus === 'wrong_retry'),
    isPaused,
    trackElapsed: true,
    isElapsedActive: !isGenerating,
    initialElapsed: savedFillBlank ? Number(savedFillBlank.time) || 0 : 0,
    stepMs: 1000,
    isAiPowered: Boolean(effectiveAiMode && hasActiveApiKeyNow),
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
    startAiWaitCooldown,
    clearAiWaitTimer,
    cleanupTimers
  } = timer;

  // Đồng bộ ảnh chụp state mới nhất 0ms trong thân render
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

  // ==========================================================================
  // 3. ĐẾM TRUNG THỰC `aiAmmoCount` (VÁ PHÁT HIỆN #14 — CHỈ ĐẾM ĐẠN AI THẬT)
  // ==========================================================================
  const syncHonestAiAmmoCount = useCallback(() => {
    if (!isMountedRef.current) return;
    const coord = coordinatorRef.current;
    if (coord && typeof coord.getPendingItems === 'function') {
      const pending = coord.getPendingItems();
      const honestAiCount = Array.isArray(pending)
        ? pending.filter((item) => Boolean(item && item.isAiGenerated)).length
        : 0;
      setAiAmmoCount(honestAiCount);
    } else {
      setAiAmmoCount(0);
    }
  }, [coordinatorRef, isMountedRef]);

  useEffect(() => {
    syncHonestAiAmmoCount();
  }, [ammoCount, syncHonestAiAmmoCount]);

  useEffect(() => {
    const scanner = setInterval(() => {
      syncHonestAiAmmoCount();
    }, 500);
    return () => clearInterval(scanner);
  }, [syncHonestAiAmmoCount]);

  // ==========================================================================
  // 4. TIỆN ÍCH TOAST, DỌN TIMER, TÚI NHÁP, SỔ LỖI SAI & SNAPSHOT RESUME
  // ==========================================================================
  const clearRetryResetTimer = useCallback(() => {
    if (retryResetTimerRef.current !== null) {
      clearTimeout(retryResetTimerRef.current);
      retryResetTimerRef.current = null;
    }
  }, []);

  const safeShowToast = useCallback(
    /**
     * @param {any} msg
     * @param {string} [type='success']
     */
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
      if (
        typeof window !== 'undefined' &&
        typeof window.globalShowToast === 'function'
      ) {
        window.globalShowToast(text, type);
      }
    },
    []
  );

  const localPushToRetryBag = useCallback(
    /** @param {FillBlankQuestion | Record<string, any> | null} questionData */
    (questionData) => {
      const addFn = callbacksRef.current?.addToRetryBag;
      if (typeof addFn !== 'function' || !questionData) return;
      const payload = buildFillBlankRetryPayload(questionData);
      if (!payload) return;
      try {
        addFn('fillblank', payload);
      } catch (err) {
        console.warn('[useFillBlankLogic] addToRetryBag warning:', err);
      }
    },
    []
  );

  const localRemoveFromRetryBag = useCallback(
    /** @param {string} termToCheck */
    (termToCheck) => {
      const removeFn = callbacksRef.current?.removeFromRetryBag;
      const cleanTerm = String(termToCheck || '').trim();
      if (typeof removeFn !== 'function' || !cleanTerm) return;
      try {
        removeFn('fillblank', cleanTerm);
      } catch (err) {
        console.warn('[useFillBlankLogic] removeFromRetryBag warning:', err);
      }
    },
    []
  );

  const logMistake = useCallback(
    /** @param {FillBlankQuestion | Record<string, any> | null} question */
    (question) => {
      const onLogWrongFn = callbacksRef.current?.onLogWrong;
      if (typeof onLogWrongFn !== 'function' || !question) return;
      const curCfg = configRef.current;
      const mistakeCard = buildFillBlankMistakeCard(question, {
        safeLevelString: curCfg.safeLevelString,
        sourceMode: curCfg.sourceMode
      });
      if (!mistakeCard) return;
      try {
        onLogWrongFn(mistakeCard);
      } catch (err) {
        console.warn('[useFillBlankLogic] onLogWrong warning:', err);
      }
    },
    []
  );

  /**
   * Tạo context khớp 1:1 với `FillBlankTaskFactoryContext`.
   *
   * @returns {FillBlankTaskFactoryContext}
   */
  const createFactoryContext = useCallback(
    () => ({
      configRef,
      enrichedCardsRef,
      deckRef,
      globalRetryBagRef,
      historyQueueRef,
      isInitializingRef,
      showToast: safeShowToast,
      harvestSafe
    }),
    [harvestSafe, safeShowToast]
  );

  const buildSessionSnapshot = useCallback(
    /**
     * @param {Record<string, any>} [opts={}]
     * @returns {Record<string, any> | null}
     */
    (opts = {}) => {
      const cur = latestStateRef.current || {};
      const curQ = cur.currentQuestion || null;
      const sanitizedStatus = sanitizeFillBlankStatusForSave(cur.checkStatus);
      const isSettled =
        sanitizedStatus === 'correct' || sanitizedStatus === 'wrong';
      const needsNext = Boolean(
        opts?.penalizedOnExit ||
          opts?._needsNextOnResume ||
          needsNextOnExitRef.current ||
          isSettled ||
          !curQ
      );

      // Chống Ghost Resume 0/0 khi thoát lúc chưa lộ câu & chưa có tiến độ
      const totalProgress =
        (Number(cur.correctCount) || 0) +
        (Number(cur.wrongCount) || 0) +
        (Number(cur.playedCount) || 0);
      if (!curQ && totalProgress === 0 && !opts?.penalizedOnExit) {
        return null;
      }

      const curCfg = configRef.current;
      const modeNow = curCfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
      const pendingBaseCards = extractCleanBaseCardsFromQueue(
        coordinatorRef.current,
        modeNow
      );
      const mergedDeck =
        modeNow === 'ai_pure'
          ? []
          : sanitizeFillBlankDeck(
              [...pendingBaseCards, ...(Array.isArray(deckRef.current) ? deckRef.current : [])],
              enrichedCardsRef.current
            );

      return {
        fillBlankState: {
          currentQuestion: needsNext ? null : curQ,
          inputBuffer: needsNext ? '' : String(cur.inputBuffer || ''),
          checkStatus: needsNext ? 'idle' : sanitizedStatus,
          attempts: needsNext ? 0 : Number(cur.attempts) || 0,
          score: Number(cur.score) || 0,
          combo: Math.max(1, Number(cur.combo) || 1),
          playedCount: Number(cur.playedCount) || 0,
          time: Number(elapsedTimeRef.current) || 0,
          correctCount: Number(cur.correctCount) || 0,
          wrongCount: Number(cur.wrongCount) || 0,
          deck: mergedDeck,
          timeLeft: needsNext
            ? Number(curCfg.effectiveTimeLimit) || 30
            : Number(timeLeftRef.current) || 0,
          aiWaitTime: needsNext ? 0 : Number(aiWaitTimeRef.current) || 0,
          _needsNextOnResume: needsNext
        },
        // Bảo toàn cấu hình (bao gồm Hell Mode & Array Armor) khi Resume (Phát hiện #14)
        config: {
          level: curCfg.level,
          topic: curCfg.topic,
          dataMode: curCfg.dataMode,
          sourceMode: curCfg.sourceMode,
          difficulty: curCfg.difficulty,
          aiChallenge: curCfg.aiChallenge,
          isAiMode: curCfg.effectiveAiMode,
          aiMode: curCfg.effectiveAiMode,
          effectiveAiMode: curCfg.effectiveAiMode,
          timerMode: curCfg.timerMode,
          timeLimit: curCfg.timeLimit
        }
      };
    },
    [aiWaitTimeRef, coordinatorRef, elapsedTimeRef, timeLeftRef]
  );

  buildSnapshotRef.current = buildSessionSnapshot;
  fetchTaskRef.current = () => fetchFillBlankTask(createFactoryContext());

  // ==========================================================================
  // 5. HIỂN THỊ CÂU HỎI MỚI & CHUYỂN VÒNG
  // ==========================================================================
  const presentQuestion = useCallback(
    /**
     * @param {any} rawQuestion
     * @param {{ showStartToast?: boolean }} [opts={}]
     */
    (rawQuestion, { showStartToast = false } = {}) => {
      if (!isMountedRef.current || hasExitedRef.current) return;

      const curCfg = configRef.current;
      const prepared =
        normalizeFillBlankQuestion(
          rawQuestion,
          rawQuestion?.origin || null,
          curCfg.safeLang
        ) || getJitFallbackFillQuestion(createFactoryContext());

      clearRetryResetTimer();
      stopResultCountdown({ resetPause: true });
      needsNextOnExitRef.current = false;

      latestStateRef.current.currentQuestion = prepared;
      latestStateRef.current.inputBuffer = '';
      latestStateRef.current.checkStatus = 'idle';
      latestStateRef.current.attempts = 0;

      setCurrentQuestion(prepared);
      setInputBuffer('');
      setCheckStatus('idle');
      setAttempts(0);

      isGeneratingRef.current = false;
      setIsGenerating(false);
      isInitializingRef.current = false;

      resetTimeLeft(Number(curCfg.effectiveTimeLimit) || 30);

      // Tắt phanh AI về 0s khi chạy Offline không có API Key
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const cooldownSec =
        hasKey && (curCfg.sourceMode === 'ai_pure' || curCfg.effectiveAiMode)
          ? getConfiguredUiCooldown(9)
          : 0;
      if (cooldownSec > 0) {
        startAiWaitCooldown(cooldownSec);
      } else {
        clearAiWaitTimer();
      }

      if (showStartToast) {
        safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
      }

      syncHonestAiAmmoCount();
      scheduleAutoSave({}, 150);
    },
    [
      clearAiWaitTimer,
      clearRetryResetTimer,
      createFactoryContext,
      hasExitedRef,
      isMountedRef,
      resetTimeLeft,
      safeShowToast,
      scheduleAutoSave,
      startAiWaitCooldown,
      stopResultCountdown,
      syncHonestAiAmmoCount
    ]
  );

  const scheduleNextCountdown = useCallback(
    /** @param {number} defaultDelaySec */
    (defaultDelaySec) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const minDelay = Math.max(1, Number(defaultDelaySec) || 5);
      const waitFloor = Number(aiWaitTimeRef.current) || 0;
      const delaySec = Math.max(minDelay, waitFloor);

      startResultCountdown(
        () => {
          nextRoundRef.current();
        },
        { durationSec: delaySec }
      );
    },
    [aiWaitTimeRef, hasExitedRef, isMountedRef, startResultCountdown]
  );

  const nextRound = useCallback(async () => {
    if (
      isGeneratingRef.current ||
      isTransitioningRef.current ||
      !isMountedRef.current ||
      hasExitedRef.current
    ) {
      return;
    }

    isTransitioningRef.current = true;
    clearRetryResetTimer();
    stopResultCountdown({ resetPause: true });

    try {
      const nextPlayed = (Number(latestStateRef.current.playedCount) || 0) + 1;
      latestStateRef.current.playedCount = nextPlayed;
      setPlayedCount(nextPlayed);

      const curCfg = configRef.current;
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isOfflineFastTrack =
        curCfg.sourceMode === 'card' && (!curCfg.effectiveAiMode || !hasKey);
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;

      const readyItem = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (readyItem && isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(readyItem);
        return;
      }

      isGeneratingRef.current = true;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: false,
        timeoutMs,
        isOfflineFastTrack
      });
      if (!isMountedRef.current || hasExitedRef.current) return;

      const popped = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(popped);
      }
    } finally {
      isTransitioningRef.current = false;
    }
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    maintainQueue,
    popAndMaintain,
    presentQuestion,
    stopResultCountdown
  ]);

  nextRoundRef.current = () => {
    nextRound();
  };

  // ==========================================================================
  // 6. VÒNG ĐỜI KHỞI ĐỘNG / KHÔI PHỤC (CHUẨN REACT 18 STRICTMODE 50ms)
  // ==========================================================================
  useEffect(() => {
    const cancelBoot = scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const curCfg = configRef.current;
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isOfflineFastTrack =
        curCfg.sourceMode === 'card' && (!curCfg.effectiveAiMode || !hasKey);
      const { maxAmmo, loadingTime } = readAiCoreConfig({
        defaultMaxAmmo: 4,
        defaultLoadingTime: 22
      });
      const timeoutMs = loadingTime * 1000;

      // Trường hợp 1: Resume phiên chơi đã lưu
      if (savedFillBlank) {
        if (curCfg.sourceMode === 'card') {
          const cleanRestored = sanitizeFillBlankDeck(
            savedFillBlank.deck,
            enrichedCardsRef.current
          );
          deckRef.current =
            cleanRestored.length > 0
              ? cleanRestored
              : buildFillBlankCardDeck(enrichedCardsRef.current, curCfg);
        } else {
          deckRef.current = [];
        }

        // 1 điểm mount duy nhất (diệt 3 điểm gọi trùng QueueEngine)
        mountCoordinator(() => fetchTaskRef.current(), maxAmmo);

        if (hasRestorableActiveQuestion && initialRestoredQuestion) {
          isInitializingRef.current = false;
          isGeneratingRef.current = false;
          setIsGenerating(false);

          const savedWait = Number(savedFillBlank.aiWaitTime);
          if (
            hasKey &&
            (curCfg.sourceMode === 'ai_pure' || curCfg.effectiveAiMode) &&
            Number.isFinite(savedWait) &&
            savedWait > 0
          ) {
            startAiWaitCooldown(savedWait);
          }

          maintainQueue({
            isInitial: false,
            timeoutMs,
            isOfflineFastTrack
          })
            .then(() => syncHonestAiAmmoCount())
            .catch(() => {});
          return;
        }

        // Resume sau khi câu trước đã chốt hoặc thoát ngang -> tải câu mới ngay
        isGeneratingRef.current = true;
        setIsGenerating(true);

        await maintainQueue({
          isInitial: false,
          timeoutMs,
          isOfflineFastTrack
        });
        if (isCancelled() || hasExitedRef.current) return;

        const popped = popAndMaintain({
          timeoutMs,
          isOfflineFastTrack,
          autoMaintain: true
        });
        if (!isCancelled() && !hasExitedRef.current) {
          presentQuestion(popped, { showStartToast: false });
        }
        return;
      }

      // Trường hợp 2: Bắt đầu ván mới hoàn toàn
      isGeneratingRef.current = true;
      setIsGenerating(true);
      setPlayedCount(0);
      setScore(0);
      setCombo(1);
      resetElapsedTime(0);
      setCorrectCount(0);
      setWrongCount(0);
      isInitializingRef.current = true;

      if (curCfg.sourceMode === 'card') {
        const rawValidCount = (enrichedCardsRef.current || []).filter(
          (c) => c && typeof c.term === 'string' && c.term.trim() !== ''
        ).length;
        if (rawValidCount < 2) {
          safeShowToast(
            'Bộ thẻ không đủ 2 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
            'warning'
          );
        }
        deckRef.current = buildFillBlankCardDeck(
          enrichedCardsRef.current,
          curCfg
        );
      } else {
        deckRef.current = [];
      }

      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);

      await maintainQueue({
        isInitial: true,
        timeoutMs,
        isOfflineFastTrack
      });
      if (isCancelled() || hasExitedRef.current) return;

      const firstData = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!isCancelled() && !hasExitedRef.current) {
        presentQuestion(firstData, { showStartToast: true });
      }
    }, 50);

    return () => {
      cancelBoot();
      clearRetryResetTimer();
      cleanupTimers();
      destroyCoordinator({ silent: true });
    };
    // Chạy đúng 1 lần theo vòng đời phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (CHẤM ĐIỂM, BỎ QUA, HẾT GIỜ, THOÁT, KẾT THÚC)
  // ==========================================================================
  const checkAnswer = useCallback(() => {
    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (
      !curQ ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }

    const trimmedInput = String(cur.inputBuffer || '').trim();
    if (!trimmedInput) return;

    const curCfg = configRef.current;
    const evaluation = evaluateFillBlankAnswer(
      trimmedInput,
      curQ,
      curCfg.safeLang
    );

    const curAttempts = Number(cur.attempts) || 0;
    const curCombo = Math.max(1, Number(cur.combo) || 1);
    const curScore = Number(cur.score) || 0;

    if (evaluation.isCorrect) {
      clearRetryResetTimer();
      if (evaluation.normTarget !== evaluation.normInput) {
        cur.inputBuffer = curQ.targetWord;
        setInputBuffer(curQ.targetWord);
      }
      if (curAttempts === 0) {
        localRemoveFromRetryBag(curQ.origin?.term || curQ.targetWord);
      }

      const nextCorrect = (Number(cur.correctCount) || 0) + 1;
      const scoreMultiplier = curCfg.isHellMode ? 3 : 1;
      const nextScore = curScore + 15 * curCombo * scoreMultiplier;
      const nextCombo = curCombo + 1;

      cur.checkStatus = 'correct';
      cur.correctCount = nextCorrect;
      cur.score = nextScore;
      cur.combo = nextCombo;

      setCheckStatus('correct');
      setCorrectCount(nextCorrect);
      setScore(nextScore);
      setCombo(nextCombo);

      safeShowToast(
        curCfg.isHellMode ? 'Xuất sắc! (Địa ngục x3)' : 'Chính xác!',
        'success'
      );
      // Lưu tức thời 0ms ngay khi chốt câu (chống cày điểm khi F5/Resume)
      persistNow();
      scheduleNextCountdown(5);
      return;
    }

    const newAttempts = curAttempts + 1;
    const penalty = curCfg.isHellMode ? 15 : 5;
    const nextScore = Math.max(0, curScore - penalty);

    cur.attempts = newAttempts;
    cur.combo = 1;
    cur.score = nextScore;

    setAttempts(newAttempts);
    setCombo(1);
    setScore(nextScore);

    if (newAttempts >= 3) {
      clearRetryResetTimer();
      localPushToRetryBag(curQ);
      const nextWrong = (Number(cur.wrongCount) || 0) + 1;

      cur.checkStatus = 'wrong';
      cur.wrongCount = nextWrong;

      setCheckStatus('wrong');
      setWrongCount(nextWrong);
      safeShowToast('Đã hết lượt! Xem đáp án nhé.', 'error');
      logMistake(curQ);
      persistNow();
      scheduleNextCountdown(5);
    } else {
      clearRetryResetTimer();
      cur.checkStatus = 'wrong_retry';
      setCheckStatus('wrong_retry');
      safeShowToast(
        curCfg.isHellMode
          ? 'Sai rồi! Trừ 15 điểm!'
          : 'Chưa đúng, hãy thử lại!',
        'warning'
      );
      scheduleAutoSave({}, 150);

      retryResetTimerRef.current = setTimeout(() => {
        retryResetTimerRef.current = null;
        if (!isMountedRef.current || hasExitedRef.current) return;
        if (latestStateRef.current.checkStatus === 'wrong_retry') {
          latestStateRef.current.checkStatus = 'idle';
        }
        setCheckStatus((p) => (p === 'wrong_retry' ? 'idle' : p));
      }, 1000);
    }
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    localPushToRetryBag,
    localRemoveFromRetryBag,
    logMistake,
    persistNow,
    safeShowToast,
    scheduleAutoSave,
    scheduleNextCountdown
  ]);

  const handleSkip = useCallback(() => {
    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (
      !curQ ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }

    clearRetryResetTimer();
    localPushToRetryBag(curQ);
    const nextWrong = (Number(cur.wrongCount) || 0) + 1;

    cur.combo = 1;
    cur.attempts = 3;
    cur.checkStatus = 'wrong';
    cur.wrongCount = nextWrong;

    setCombo(1);
    setAttempts(3);
    setCheckStatus('wrong');
    setWrongCount(nextWrong);

    safeShowToast('Đã bỏ qua!', 'error');
    logMistake(curQ);
    persistNow();
    scheduleNextCountdown(5);
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    localPushToRetryBag,
    logMistake,
    persistNow,
    safeShowToast,
    scheduleNextCountdown
  ]);

  const handleTimeout = useCallback(() => {
    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (
      !curQ ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      !isMountedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }

    clearRetryResetTimer();
    localPushToRetryBag(curQ);
    const nextWrong = (Number(cur.wrongCount) || 0) + 1;

    cur.combo = 1;
    cur.attempts = 3;
    cur.checkStatus = 'wrong';
    cur.wrongCount = nextWrong;

    setCombo(1);
    setAttempts(3);
    setCheckStatus('wrong');
    setWrongCount(nextWrong);

    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    logMistake(curQ);
    persistNow();
    scheduleNextCountdown(5);
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    localPushToRetryBag,
    logMistake,
    persistNow,
    safeShowToast,
    scheduleNextCountdown
  ]);

  handleTimeoutRef.current = handleTimeout;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (st === 'correct' || st === 'wrong') {
        nextRoundRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Thoát về Menu kèm Kỷ luật thoát ngang chuẩn & diệt Ghost Resume 0/0
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    markExited();
    cancelScheduledAutoSave();
    clearRetryResetTimer();
    cleanupTimers();

    const { penalized } = applyExitPenalty('early_exit');
    if (penalized) {
      safeShowToast('Thoát ngang bị tính 1 lỗi sai!', 'warning');
    }

    const snapshot = buildSessionSnapshot({ penalizedOnExit: penalized });
    destroyCoordinator({ silent: true });

    const onBackFn = callbacksRef.current?.onBack;
    if (typeof onBackFn === 'function') {
      onBackFn(snapshot);
    }
  }, [
    applyExitPenalty,
    buildSessionSnapshot,
    cancelScheduledAutoSave,
    cleanupTimers,
    clearRetryResetTimer,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    safeShowToast
  ]);

  // Kết thúc ván chơi: chặn bẫy SyntheticEvent & dọn sạch toàn bộ tài nguyên
  const handleEndGameInternal = useCallback(
    /** @param {any} [overrideStats] */
    (overrideStats = undefined) => {
      if (hasExitedRef.current) return;
      markExited();
      cancelScheduledAutoSave();
      clearRetryResetTimer();
      cleanupTimers();
      destroyCoordinator({ silent: true });

      const cur = latestStateRef.current || {};
      const fallbackStats = {
        correct: Number(cur.correctCount) || 0,
        score: Number(cur.score) || 0,
        time: Number(elapsedTimeRef.current) || 0,
        wrong: Number(cur.wrongCount) || 0
      };
      const finalStats = resolveFinalStatsOverride(overrideStats, fallbackStats);

      const onEndGameFn = callbacksRef.current?.onEndGame;
      if (typeof onEndGameFn === 'function') {
        onEndGameFn(finalStats);
      }
    },
    [
      cancelScheduledAutoSave,
      cleanupTimers,
      clearRetryResetTimer,
      destroyCoordinator,
      elapsedTimeRef,
      hasExitedRef,
      markExited
    ]
  );

  // Bảo toàn đủ 25/25 thuộc tính trả về khớp 100% FillBlankGame & FillBlankPlayScreen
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
    checkAnswer,
    handleNext: nextRound,
    handleSkip,
    handleSaveAndBack,
    handleEndGameInternal
  };
};