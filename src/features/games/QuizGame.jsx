// ============================================================================
// FILE: src/features/games/QuizGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Sóng 4A + Cải tạo Bộ đếm Vòng Thẻ & Chống Gian lận
// PHIÊN BẢN: Ver 2.2
// NGÀY GIỜ NÂNG CẤP: 16/12/2026 - 22:07 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng của trò chơi Trắc Nghiệm (Multiple Choice), lắp ráp
//           trọn vẹn 8 mô-đun chuyên trách theo đồ thị không vòng lặp (Cycle-free DAG):
//           Nâng cấp Ver 2.2 (Bộ đếm Vòng Thẻ & Khôi phục 100% Chống Gian lận):
//           1. Vá dứt điểm Thủ phạm #1 trong `getExitPenaltyContext`: trả về khóa
//              chuẩn `currentCard: mistakeTarget` khớp 1:1 `useMiniGameSession (Ver 1.1)`
//              để cả 4 cổng thoát (Back / Kết thúc / F5 / Unmount chuyển tab SPA) đều
//              đánh sai +1, đặt lại chuỗi, ghi Lỗi sai + Túi nháp và buộc nhảy sang
//              câu tiếp theo khi bấm Tiếp tục (Resume).
//           2. Đấu nối lõi dùng chung `useDeckCycleTracker (Ver 1.0)`: theo dõi
//              tiến độ vòng `Vòng X · Y/N thẻ`, chặn 3 lớp (lượt lặp 30% RetryBag,
//              thẻ cứu hộ `_isRescued`, chế độ `ai_pure`), tự bắn Toast chúc mừng &
//              nâng số vòng +1 khi hoàn thành N/N thẻ, đồng bộ lưu/khôi phục `deckCycle`.
//           3. Đồng bộ bộ thẻ sạch qua `sanitizeCardDeck` và dùng `appendCardToDeckEndSafe`
//              đẩy thẻ gốc bị thoát ngang xuống cuối `nextDeck` (khi còn thẻ khác),
//              vừa không hồi sinh câu vừa thoát khi Resume vừa không kẹt ở (N-1)/N.
//           4. Bảo toàn 100% hợp đồng API Ver 2.1 với `GameView.jsx`, `QuizUI.jsx`,
//              Cổng Consumer Phương án A duy nhất và bảo vệ `clickedWrongIndices`.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Utils } from '@/utils/helpers';
import {
  readAiCoreConfig,
  readFreshAiMemory,
  pushTermToAiMemory,
  sanitizeCardDeck
} from '@/utils/aiRuntimeUtils';
import { GamePlayScreen } from './QuizUI';
import {
  normalizeGameTermKey,
  applyAntiStreak,
  avoidImmediateTermInDeck,
  playGameSFX,
  getConfiguredUiCooldown,
  resolveActiveApiKey
} from './common/gameHelpers';
import { useGameTimer } from './common/useGameTimer';
import { useGameQueueCoordinator } from './common/useGameQueueCoordinator';
import { useMiniGameSession } from './common/useMiniGameSession';
import { useDeckCycleTracker } from './common/useDeckCycleTracker';
import {
  OFFLINE_COUNTDOWN_TENTHS,
  POST_READ_COUNTDOWN_TENTHS,
  OFFLINE_SKIP_GUARD_MS,
  ANSWER_POS_HISTORY_LIMIT,
  getQuestionForeignSpeechText,
  buildNormalizedMistakeTarget,
  buildRetryBagPayload,
  matchesSkippedTerm,
  appendCardToDeckEndSafe,
  resolveQuizConfig
} from './quiz/quizPayloadNormalizer';
import { fetchNextQuizQuestionTask } from './quiz/quizQuestionFactory';
import { useQuizAudioFlow } from './quiz/useQuizAudioFlow';

export const QuizGame = ({
  cards = /** @type {any[]} */ ([]),
  t = undefined,
  mainColor = 'blue',
  lang = 'en',
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode: propDataMode = undefined,
  apiKey = '',
  timerMode: propTimerMode = undefined,
  listenMode: propListenMode = undefined,
  isAiMode: propIsAiMode = undefined,
  timeLimit: propTimeLimit = undefined,
  hardMode: propHardMode = undefined,
  config: propConfig = /** @type {Record<string, any>} */ ({}),
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  onPause = undefined,
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {any[]} */ ([]),
  showToast = undefined,
  onLogWrong = undefined,
  onMissingKey = undefined,
  onBack = undefined,
  onEndGame = undefined,
  onAutoSave = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  settings = /** @type {Record<string, any>} */ ({}),
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined
}) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const effectivePlayFn = onPlay || speak;
  const effectiveBookmarkFn = onBookmark || onSaveToNotebook;

  // ==========================================================================
  // 1. HỢP NHẤT CẤU HÌNH ƯU TIÊN CHUẨN (CHỐNG GHI ĐÈ KHI RESUME)
  // ==========================================================================
  const resolvedConfig = useMemo(
    () =>
      resolveQuizConfig({
        savedState,
        propConfig,
        propTimerMode,
        propListenMode,
        propIsAiMode,
        propTimeLimit,
        propHardMode,
        propDataMode,
        level,
        currentLevel,
        currentTopic,
        safeLang
      }),
    [
      savedState,
      propConfig,
      propTimerMode,
      propListenMode,
      propIsAiMode,
      propTimeLimit,
      propHardMode,
      propDataMode,
      level,
      currentLevel,
      currentTopic,
      safeLang
    ]
  );

  const {
    sourceMode,
    askMode,
    hardMode,
    listenMode,
    timerMode,
    timeLimit,
    showPronun,
    isAiMode
  } = resolvedConfig;
  const isAiPowered = Boolean(isAiMode || sourceMode === 'ai_pure');

  // ==========================================================================
  // 2. STATE & REFS VÒNG ĐỜI VÁN CHƠI (GỌN NHẸ — ĐỒNG BỘ 0ms)
  // ==========================================================================
  const [currentQuestionData, setCurrentQuestionData] = useState(
    /** @type {Record<string, any> | null} */ (
      savedState?.currentQuestionData && !savedState?._needsNextOnResume
        ? savedState.currentQuestionData
        : null
    )
  );
  const [streak, setStreak] = useState(
    () => Number(savedState?.streak ?? savedState?.stats?.streak) || 0
  );
  const [correctCount, setCorrectCount] = useState(
    () => Number(savedState?.correctCount ?? savedState?.stats?.correct) || 0
  );
  const [wrongCount, setWrongCount] = useState(
    () => Number(savedState?.wrongCount ?? savedState?.stats?.wrong) || 0
  );
  const [gameMode, setGameMode] = useState(() => (listenMode ? 'listen' : 'read'));
  const [selectedOptionIndex, setSelectedOptionIndex] = useState(
    /** @type {number | null} */ (null)
  );
  const [isChecking, setIsChecking] = useState(false);
  const [clickedWrongIndices, setClickedWrongIndices] = useState(
    /** @type {() => Set<number>} */ (() => {
      if (savedState?._needsNextOnResume) return new Set();
      const savedWrong = savedState?.clickedWrongIndices;
      if (savedWrong instanceof Set) {
        return new Set(Array.from(savedWrong, (v) => Number(v)));
      }
      if (Array.isArray(savedWrong)) {
        return new Set(savedWrong.map((v) => Number(v)));
      }
      return new Set();
    })
  );
  const [feedbackType, setFeedbackType] = useState(/** @type {string | null} */ (null));
  const [showChanceToast, setShowChanceToast] = useState(false);
  const [isGenerating, setIsGenerating] = useState(
    () => !savedState?.currentQuestionData || Boolean(savedState?._needsNextOnResume)
  );
  const [isRoundStarted, setIsRoundStarted] = useState(() => !timerMode);
  const [isPaused, setIsPaused] = useState(false);

  const initialTimeLeft = useMemo(() => {
    if (savedState?._needsNextOnResume) return timeLimit;
    const savedT = Number(savedState?.timeLeft);
    return Number.isFinite(savedT) && savedT > 0 ? savedT : timeLimit;
  }, [savedState, timeLimit]);

  const configRef = useRef(resolvedConfig);
  const cardsRef = useRef(cards);
  const globalRetryBagRef = useRef(globalRetryBag);
  const stopSpeakingRef = useRef(stopSpeaking);
  const onPauseRef = useRef(onPause);
  const deckRef = useRef(/** @type {any[]} */ ([]));
  const historyQueueRef = useRef(readFreshAiMemory());
  const skipTermOnceRef = useRef(
    savedState?._skipTermOnceOnResume
      ? normalizeGameTermKey(savedState._skipTermOnceOnResume)
      : ''
  );
  const streakTrackerRef = useRef(
    /** @type {number[]} */ (
      Array.isArray(savedState?.answerPosHistory)
        ? savedState.answerPosHistory
            .map((v) => Number(v))
            .filter((v) => Number.isInteger(v) && v >= 0 && v < 10)
            .slice(0, ANSWER_POS_HISTORY_LIMIT)
        : []
    )
  );
  const fallbackIndexRef = useRef(0);
  const isNextTransitioningRef = useRef(false);
  const chanceToastTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  // Refs phản chiếu state tức thời 0ms chống Stale Closure
  const currentQuestionDataRef = useRef(currentQuestionData);
  const isCheckingRef = useRef(isChecking);
  const isGeneratingRef = useRef(isGenerating);
  const isRoundStartedRef = useRef(isRoundStarted);
  const isPausedRef = useRef(isPaused);
  const correctCountRef = useRef(correctCount);
  const wrongCountRef = useRef(wrongCount);
  const streakRef = useRef(streak);
  const clickedWrongIndicesRef = useRef(clickedWrongIndices);

  configRef.current = resolvedConfig;
  cardsRef.current = cards;
  globalRetryBagRef.current = globalRetryBag;
  stopSpeakingRef.current = stopSpeaking;
  onPauseRef.current = onPause;
  currentQuestionDataRef.current = currentQuestionData;
  isCheckingRef.current = isChecking;
  isGeneratingRef.current = isGenerating;
  isRoundStartedRef.current = isRoundStarted;
  isPausedRef.current = isPaused;
  correctCountRef.current = correctCount;
  wrongCountRef.current = wrongCount;
  streakRef.current = streak;
  clickedWrongIndicesRef.current = clickedWrongIndices;

  // Cầu nối ref 0-TDZ giữa các Hook lõi (cập nhật 0ms ngay sau khi Hook tương ứng khởi tạo)
  const handleNextRef = useRef(/** @type {(() => Promise<void>) | null} */ (null));
  const onTimeUpRef = useRef(/** @type {(() => void) | null} */ (null));
  const queueDrainRef = useRef(/** @type {(deck: any[]) => any[]} */ ((d) => [...d]));
  const timeLeftValRefBridge = useRef(/** @type {{ current: number }} */ ({ current: timeLimit }));
  const listenCountRefBridge = useRef(/** @type {{ current: number }} */ ({ current: 0 }));
  const resultTimerRefBridge = useRef(/** @type {{ current: number }} */ ({ current: 0 }));
  const toggleResultPauseRef = useRef(/** @type {(() => void) | null} */ (null));
  const resumeAfterAutoReadRef = useRef(/** @type {(() => void) | null} */ (null));

  const resultTimerValProxy = useMemo(
    () => ({
      get current() {
        return resultTimerRefBridge.current.current;
      }
    }),
    []
  );

  // ==========================================================================
  // 2.5. BỘ ĐẾM VÒNG THẺ DÙNG CHUNG (CHẶN 3 LỚP: RETRY 30% · RESCUED · AI PURE)
  // ==========================================================================
  const {
    cycleInfo: deckCycleInfo,
    recordCompletedEntries: recordDeckCycleEntries,
    getCycleSnapshot: getDeckCycleSnapshot
  } = useDeckCycleTracker({
    cards,
    sourceMode,
    dataMode: resolvedConfig.dataMode,
    savedCycle: savedState?.deckCycle || null,
    enabled: sourceMode !== 'ai_pure',
    showToast,
    isCurrentFromRetryBag: Boolean(currentQuestionData?._fromRetryBag),
    isCurrentRescued: Boolean(
      currentQuestionData?._isRescued || currentQuestionData?.question?._isRescued
    )
  });

  const recordCurrentCardInCycle = useCallback(
    /** @param {Record<string, any> | null} questionData */
    (questionData) => {
      if (!questionData || configRef.current.sourceMode === 'ai_pure') return;
      const cfg = configRef.current;
      const primaryTerm =
        getQuestionForeignSpeechText(questionData, cfg.dataMode) ||
        String(questionData.question?.term || '').trim();
      if (!primaryTerm) return;

      recordDeckCycleEntries(primaryTerm, {
        isFromRetryBag: Boolean(questionData._fromRetryBag),
        isRescued: Boolean(questionData._isRescued || questionData.question?._isRescued)
      });
    },
    [recordDeckCycleEntries]
  );

  // ==========================================================================
  // 3. CỔNG CONSUMER PHƯƠNG ÁN A DUY NHẤT & SNAPSHOT / KỶ LUẬT PHIÊN CHƠI
  // ==========================================================================
  const prepareQuestionForDisplay = useCallback(
    (questionData, { isResumedActive = false } = {}) => {
      if (!questionData || typeof questionData !== 'object') return questionData;
      if (isResumedActive) {
        return applyAntiStreak(questionData, streakTrackerRef, {
          recordOnly: true,
          onlyIfEmpty: true
        });
      }
      return applyAntiStreak(questionData, streakTrackerRef);
    },
    []
  );

  const isCurrentQuestionExposed = useCallback(() => {
    return Boolean(
      currentQuestionDataRef.current &&
        (!configRef.current.timerMode || isRoundStartedRef.current)
    );
  }, []);

  const buildSessionSnapshot = useCallback(
    ({ penalizedOnExit = false, skippedTerm = '', forceNeedsNext = false } = {}) => {
      const cfg = configRef.current;
      const exposed = isCurrentQuestionExposed();
      const totalAnswered = correctCountRef.current + wrongCountRef.current;

      // Chặn đẻ phiên rác 0/0 khi câu 1 chưa hề lộ đề
      if (!penalizedOnExit && !forceNeedsNext && !exposed && totalAnswered === 0) {
        return null;
      }

      const needsNext = Boolean(isCheckingRef.current || penalizedOnExit || forceNeedsNext);
      const currentTerm = currentQuestionDataRef.current
        ? getQuestionForeignSpeechText(currentQuestionDataRef.current, cfg.dataMode)
        : '';
      const resolvedSkipTerm = needsNext ? skippedTerm || currentTerm || '' : '';
      const resolvedSkipKey = normalizeGameTermKey(resolvedSkipTerm);
      const answerPosHistory = Array.isArray(streakTrackerRef.current)
        ? streakTrackerRef.current.slice(0, ANSWER_POS_HISTORY_LIMIT)
        : [];
      const deckCycleSnapshot = getDeckCycleSnapshot();

      /** @type {any[]} */
      let nextDeck = [];
      if (cfg.sourceMode !== 'ai_pure') {
        nextDeck = queueDrainRef.current(deckRef.current);
        if (resolvedSkipTerm) {
          nextDeck = avoidImmediateTermInDeck(nextDeck, resolvedSkipTerm);
        }

        // [Ver 2.2] Khi thoát ngang bị phạt:
        // - Nếu còn lá bài khác trong vòng hiện tại -> đẩy thẻ gốc vừa thoát xuống CUỐI deck
        //   để vừa nhảy ngay sang câu khác khi Resume, vừa khép đủ N/N thẻ cuối vòng.
        // - Nếu deck rỗng hoặc chỉ còn đúng thẻ vừa thoát -> để trống để Resume xào lại bộ thẻ
        //   và né thẻ đó ở đầu deck (không bao giờ hồi sinh câu vừa thoát ngang).
        if (penalizedOnExit && currentQuestionDataRef.current) {
          const hasDifferentFirstCard =
            nextDeck.length > 0 &&
            (!resolvedSkipKey || !matchesSkippedTerm(nextDeck[0], resolvedSkipKey, cfg.dataMode));

          if (hasDifferentFirstCard) {
            nextDeck = appendCardToDeckEndSafe(
              nextDeck,
              currentQuestionDataRef.current,
              cfg.dataMode
            );
          } else {
            nextDeck = [];
          }
        }
      }

      if (needsNext) {
        return {
          currentQuestionData: null,
          _needsNextOnResume: true,
          _skipTermOnceOnResume: resolvedSkipTerm,
          deck: nextDeck,
          deckCycle: deckCycleSnapshot,
          streak: streakRef.current,
          correctCount: correctCountRef.current,
          wrongCount: wrongCountRef.current,
          timeLeft: cfg.timeLimit,
          listenPlayCount: 0,
          clickedWrongIndices: [],
          answerPosHistory,
          config: cfg
        };
      }

      return {
        currentQuestionData: currentQuestionDataRef.current,
        _needsNextOnResume: false,
        _skipTermOnceOnResume: '',
        deck: nextDeck,
        deckCycle: deckCycleSnapshot,
        streak: streakRef.current,
        correctCount: correctCountRef.current,
        wrongCount: wrongCountRef.current,
        timeLeft: exposed ? timeLeftValRefBridge.current.current : cfg.timeLimit,
        listenPlayCount: exposed ? listenCountRefBridge.current.current : 0,
        clickedWrongIndices: exposed ? Array.from(clickedWrongIndicesRef.current || []) : [],
        answerPosHistory,
        config: cfg
      };
    },
    [getDeckCycleSnapshot, isCurrentQuestionExposed]
  );

  // ==========================================================================
  // 4. LẮP RÁP 4 HOOK LÕI CHUYÊN TRÁCH (SESSION · QUEUE · AUDIO · TIMER)
  // ==========================================================================
  const session = useMiniGameSession({
    gameType: 'quiz',
    configRef,
    onAutoSave,
    onLogWrong,
    addToRetryBag,
    removeFromRetryBag,
    onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    enableUnmountPenalty: true,
    exitDisciplineMode: 'standard',
    isQuestionExposed: isCurrentQuestionExposed,
    isAnswered: () => isCheckingRef.current,
    getExitPenaltyContext: () => {
      const cfg = configRef.current;
      const qData = currentQuestionDataRef.current;
      if (!qData) return null;
      const mistakeTarget = buildNormalizedMistakeTarget(qData, cfg.dataMode);
      const retryPayload = buildRetryBagPayload(qData, cfg);
      const skippedTerm =
        getQuestionForeignSpeechText(qData, cfg.dataMode) || String(qData.question?.term || '');
      return {
        // [Ver 2.2] Chuẩn hóa khóa `currentCard` khớp 1:1 với useMiniGameSession (Ver 1.1)
        currentCard: mistakeTarget,
        rawQuestionData: retryPayload || mistakeTarget,
        skippedTerm,
        extraTags: [cfg.hardMode ? 'hard' : 'normal', cfg.listenMode ? 'listen' : 'read']
      };
    },
    onExitPenalized: ({ skippedTerm }) => {
      const nextWrong = wrongCountRef.current + 1;
      wrongCountRef.current = nextWrong;
      streakRef.current = 0;
      if (session.isMountedRef.current) {
        setWrongCount(nextWrong);
        setStreak(0);
      }
      if (skippedTerm) {
        pushTermToAiMemory(skippedTerm, historyQueueRef);
      }
    },
    buildSnapshot: buildSessionSnapshot
  });

  const queueCoord = useGameQueueCoordinator({
    mode: 'single',
    isMountedRef: session.isMountedRef
  });
  queueDrainRef.current = queueCoord.drainPendingToDeck;

  const audioFlow = useQuizAudioFlow({
    initialListenMode: listenMode,
    initialListenPlayCount: savedState?._needsNextOnResume
      ? 0
      : Number(savedState?.listenPlayCount) || 0,
    configRef,
    currentQuestionDataRef,
    isMountedRef: session.isMountedRef,
    hasExitedRef: session.hasExitedRef,
    isCheckingRef,
    resultTimerValRef: resultTimerValProxy,
    effectivePlayFn,
    stopSpeaking,
    onResumeAfterAutoReadInterrupt: () => {
      if (typeof resumeAfterAutoReadRef.current === 'function') {
        resumeAfterAutoReadRef.current();
      }
    },
    canToggleResultPause: () =>
      !isPausedRef.current && !isGeneratingRef.current && !isNextTransitioningRef.current,
    onToggleResultPause: () => {
      if (typeof toggleResultPauseRef.current === 'function') {
        toggleResultPauseRef.current();
      }
    }
  });
  listenCountRefBridge.current = audioFlow.listenPlayCountRef;

  const gameTimer = useGameTimer({
    initialTimeLeft,
    timerMode,
    isRoundActive: Boolean(
      isRoundStarted && !isChecking && !isGenerating && currentQuestionData
    ),
    isPaused,
    trackElapsed: false,
    stepMs: 100,
    defaultOfflineTenths: OFFLINE_COUNTDOWN_TENTHS,
    postReadTenths: POST_READ_COUNTDOWN_TENTHS,
    skipGuardMs: OFFLINE_SKIP_GUARD_MS,
    isAiPowered,
    isMountedRef: session.isMountedRef,
    hasExitedRef: session.hasExitedRef,
    isResultTickBlockedRef: audioFlow.isOptionSpeakingRef,
    onTimeUpRef
  });
  timeLeftValRefBridge.current = gameTimer.timeLeftRef;
  resultTimerRefBridge.current = gameTimer.resultTimerValRef;

  const cleanupTransientTimers = useCallback(
    ({ keepAiCooldown = false } = {}) => {
      gameTimer.cleanupTimers({ keepAiCooldown });
      audioFlow.clearAutoReadFallback();
      if (chanceToastTimerRef.current) {
        clearTimeout(chanceToastTimerRef.current);
        chanceToastTimerRef.current = null;
      }
    },
    [audioFlow, gameTimer]
  );

  // ==========================================================================
  // 5. NHÀ MÁY NẠP ĐẠN PRODUCER SẠCH (ỦY THÁC `quizQuestionFactory.js`)
  // ==========================================================================
  const fetchNextQuizQuestion = useCallback(
    () =>
      fetchNextQuizQuestionTask({
        configRef,
        cardsRef,
        deckRef,
        globalRetryBagRef,
        historyQueueRef,
        skipTermOnceRef,
        fallbackIndexRef,
        safeLang,
        apiKey,
        onUpdateCards,
        harvestSafe: session.harvestSafe
      }),
    [apiKey, onUpdateCards, safeLang, session.harvestSafe]
  );

  const fetchNextQuizQuestionRef = useRef(fetchNextQuizQuestion);
  fetchNextQuizQuestionRef.current = fetchNextQuizQuestion;

  // ==========================================================================
  // 6. CHUYỂN CÂU, CHẤM ĐIỂM & BỎ QUA (CHỐNG CÀY ĐIỂM & KHÓA 0.3s)
  // ==========================================================================
  const handleNext = useCallback(
    async ({ fromAuto = false, fromSkip = false } = {}) => {
      if (
        !session.isMountedRef.current ||
        isNextTransitioningRef.current ||
        session.hasExitedRef.current
      ) {
        return;
      }

      const cfg = configRef.current;
      const aiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');

      if (!fromAuto && !fromSkip && !aiPowered && gameTimer.skipGuardRef.current) {
        return;
      }
      if (!fromSkip && aiPowered && Date.now() < gameTimer.aiCooldownUntilRef.current) {
        return;
      }

      isNextTransitioningRef.current = true;
      cleanupTransientTimers({ keepAiCooldown: fromSkip && aiPowered });
      audioFlow.stopAllAudio();

      try {
        const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;
        let nextQ = queueCoord.popAndMaintain({
          timeoutMs: 22000,
          isOfflineFastTrack
        });

        if (!nextQ) {
          // Giữ nguyên isCheckingRef hiện tại để chặn tuyệt đối cày điểm lúc nạp câu mới
          isGeneratingRef.current = true;
          setIsGenerating(true);
          const { loadingTime } = readAiCoreConfig();
          await queueCoord.maintainQueue({
            isInitial: false,
            timeoutMs: loadingTime * 1000,
            isOfflineFastTrack
          });
          nextQ = queueCoord.popAndMaintain({
            timeoutMs: loadingTime * 1000,
            isOfflineFastTrack
          });
          if (!nextQ) {
            nextQ = await fetchNextQuizQuestionRef.current();
          }
        }

        if (!session.isMountedRef.current || session.hasExitedRef.current) return;

        // CỔNG CONSUMER DUY NHẤT: Áp Phương án A đúng 1 lần ngay trước khi hiển thị
        const displayQ = nextQ
          ? prepareQuestionForDisplay(nextQ, { isResumedActive: false })
          : null;

        isCheckingRef.current = false;
        setIsChecking(false);
        setSelectedOptionIndex(null);
        const emptyWrong = /** @type {Set<number>} */ (new Set());
        clickedWrongIndicesRef.current = emptyWrong;
        setClickedWrongIndices(emptyWrong);
        setFeedbackType(null);
        setShowChanceToast(false);

        gameTimer.stopResultCountdown();
        gameTimer.resetTimeLeft(cfg.timeLimit);
        audioFlow.resetForNewQuestion(cfg.listenMode);

        currentQuestionDataRef.current = displayQ;
        setCurrentQuestionData(displayQ);
        isGeneratingRef.current = false;
        setIsGenerating(false);

        session.persistNow();

        if (displayQ && cfg.listenMode && (!cfg.timerMode || isRoundStartedRef.current)) {
          audioFlow.triggerAudio(displayQ, { countAsPlay: false });
        }
      } catch (err) {
        console.error('[QuizGame] handleNext failed:', err);
        if (session.isMountedRef.current) {
          isGeneratingRef.current = false;
          setIsGenerating(false);
        }
      } finally {
        isNextTransitioningRef.current = false;
      }
    },
    [
      audioFlow,
      cleanupTransientTimers,
      gameTimer,
      prepareQuestionForDisplay,
      queueCoord,
      session
    ]
  );

  handleNextRef.current = () => handleNext({ fromAuto: true });

  resumeAfterAutoReadRef.current = () => {
    gameTimer.startResultCountdown(
      () => {
        if (session.isMountedRef.current && handleNextRef.current) {
          handleNextRef.current();
        }
      },
      { afterRead: true }
    );
  };

  const handleToggleResultPause = useCallback(() => {
    gameTimer.toggleResultPause(() => {
      if (isCheckingRef.current && handleNextRef.current) {
        handleNextRef.current();
      }
    });
  }, [gameTimer]);

  toggleResultPauseRef.current = handleToggleResultPause;

  const recordMistake = useCallback(
    (questionData, extraCustomTags = /** @type {string[]} */ ([])) => {
      if (!questionData) return;
      const cfg = configRef.current;
      session.recordMistakeAndRetry({
        mistakeTarget: buildNormalizedMistakeTarget(questionData, cfg.dataMode),
        retryPayload: buildRetryBagPayload(questionData, cfg),
        extraTags: [
          ...(Array.isArray(extraCustomTags) ? extraCustomTags : []),
          cfg.hardMode ? 'hard' : 'normal',
          cfg.listenMode ? 'listen' : 'read'
        ]
      });
    },
    [session]
  );

  const handleAnswer = useCallback(
    (index, isCorrect, isTimeout = false, isGiveUp = false) => {
      if (
        session.hasExitedRef.current ||
        isCheckingRef.current ||
        isGeneratingRef.current ||
        isNextTransitioningRef.current ||
        !currentQuestionDataRef.current ||
        isPausedRef.current
      ) {
        return;
      }

      const cfg = configRef.current;
      const questionData = currentQuestionDataRef.current;
      const aiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');

      // Trường hợp SAI LẦN 1 ở chế độ Cơ hội thứ 2 (!suddenDeath)
      if (
        !isCorrect &&
        !isTimeout &&
        !isGiveUp &&
        !cfg.suddenDeath &&
        clickedWrongIndicesRef.current.size === 0
      ) {
        playGameSFX('wrong', settings?.isMuted);
        const nextWrong = new Set(clickedWrongIndicesRef.current);
        nextWrong.add(index);
        clickedWrongIndicesRef.current = nextWrong;
        setClickedWrongIndices(nextWrong);
        setShowChanceToast(true);
        session.persistNow();

        if (chanceToastTimerRef.current) clearTimeout(chanceToastTimerRef.current);
        chanceToastTimerRef.current = setTimeout(() => {
          chanceToastTimerRef.current = null;
          if (session.isMountedRef.current) setShowChanceToast(false);
        }, 1600);
        return;
      }

      // ĐÃ CHỐT KẾT QUẢ CÂU HỎI
      cleanupTransientTimers();
      const autoReadText = getQuestionForeignSpeechText(questionData, cfg.dataMode);
      const willAutoRead = Boolean(cfg.autoReadAnswer && autoReadText);
      if (!willAutoRead) {
        audioFlow.stopAllAudio();
      }

      setSelectedOptionIndex(index);
      isCheckingRef.current = true;
      setIsChecking(true);
      setShowChanceToast(false);

      if (aiPowered) {
        const aiCooldownSec = Math.max(1, getConfiguredUiCooldown(3));
        gameTimer.startAiWaitCooldown(aiCooldownSec);
      } else {
        gameTimer.startSkipGuard();
      }

      if (isCorrect) {
        playGameSFX('correct', settings?.isMuted);
        setFeedbackType('correct');
        const nextCorrect = correctCountRef.current + 1;
        correctCountRef.current = nextCorrect;
        setCorrectCount(nextCorrect);
        const nextStreak = streakRef.current + 1;
        streakRef.current = nextStreak;
        setStreak(nextStreak);

        const cleanTerm = autoReadText || questionData.question?.term;
        if (cleanTerm) {
          session.removeRetryTerm(cleanTerm);
        }
      } else {
        playGameSFX('wrong', settings?.isMuted);
        setFeedbackType(isTimeout ? 'timeout' : 'wrong');
        const nextWrongCount = wrongCountRef.current + 1;
        wrongCountRef.current = nextWrongCount;
        setWrongCount(nextWrongCount);
        streakRef.current = 0;
        setStreak(0);
        recordMistake(questionData);
      }

      // [Ver 2.2] Ghi nhận tiến độ vòng (chặn 3 lớp lượt lặp 30% RetryBag / thẻ dự phòng / ai_pure)
      // Chạy đồng bộ 0ms trước persistNow() để bản chụp lưu đúng tiến độ vòng mới nhất
      recordCurrentCardInCycle(questionData);

      // Event-Driven Auto-Save tức thời 0ms sau khi chấm điểm
      session.persistNow();

      const proceedNext = () => {
        if (session.isMountedRef.current && handleNextRef.current) {
          handleNextRef.current();
        }
      };

      if (willAutoRead) {
        gameTimer.setResultTimerReading();
        audioFlow.playAutoReadAndSchedule(autoReadText, () => {
          gameTimer.startResultCountdown(proceedNext, { afterRead: true });
        });
      } else {
        gameTimer.startResultCountdown(proceedNext, { afterRead: false });
      }
    },
    [
      audioFlow,
      cleanupTransientTimers,
      gameTimer,
      recordCurrentCardInCycle,
      recordMistake,
      session,
      settings?.isMuted
    ]
  );

  onTimeUpRef.current = () => handleAnswer(999, false, true, false);

  // ==========================================================================
  // 7. KHỞI TẠO / KHÔI PHỤC PHIÊN CHƠI (KHIÊN 50ms STRICTMODE)
  // ==========================================================================
  useEffect(() => {
    const initGameSession = async (
      /** @type {() => boolean} */ isCancelled
    ) => {
      if (isCancelled() || !session.isMountedRef.current) return;
      const cfg = configRef.current;
      const cleanSourceCards = sanitizeCardDeck(cardsRef.current);

      if (cfg.sourceMode === 'card' && cleanSourceCards.length < 2) {
        isGeneratingRef.current = false;
        setIsGenerating(false);
        if (typeof showToast === 'function') {
          const msg = t ? t('needMoreCards', { n: 2 }) : 'Cần ít nhất 2 thẻ để chơi Trắc Nghiệm';
          showToast(String(msg), 'error');
        }
        if (typeof onBack === 'function') onBack(null);
        return;
      }

      if (cfg.sourceMode === 'ai_pure' && !resolveActiveApiKey(apiKey)) {
        if (typeof onMissingKey === 'function') onMissingKey();
      }

      if (cfg.sourceMode !== 'ai_pure') {
        const savedCleanDeck =
          Array.isArray(savedState?.deck) && savedState.deck.length > 0
            ? sanitizeCardDeck(savedState.deck)
            : [];
        const baseDeck =
          savedCleanDeck.length > 0 ? savedCleanDeck : Utils.shuffleArray([...cleanSourceCards]);
        deckRef.current = skipTermOnceRef.current
          ? avoidImmediateTermInDeck(baseDeck, skipTermOnceRef.current)
          : baseDeck;
      } else {
        deckRef.current = [];
      }

      const { maxAmmo, loadingTime } = readAiCoreConfig();
      queueCoord.mountCoordinator(() => fetchNextQuizQuestionRef.current(), maxAmmo);
      const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;

      // Trường hợp 1: Resume câu đã nạp sẵn đang làm dở (KHÔNG xáo trộn lại đáp án)
      if (savedState?.currentQuestionData && !savedState?._needsNextOnResume) {
        skipTermOnceRef.current = '';
        const resumedQ = prepareQuestionForDisplay(savedState.currentQuestionData, {
          isResumedActive: true
        });
        currentQuestionDataRef.current = resumedQ;
        setCurrentQuestionData(resumedQ);
        isGeneratingRef.current = false;
        setIsGenerating(false);

        queueCoord
          .maintainQueue({
            isInitial: false,
            timeoutMs: loadingTime * 1000,
            isOfflineFastTrack
          })
          .catch(() => {});

        if (cfg.listenMode && !cfg.timerMode) {
          audioFlow.triggerAudio(resumedQ, { countAsPlay: false });
        }
        return;
      }

      // Trường hợp 2: Ván mới hoặc Resume sau khi câu trước đã hoàn thành / thoát ngang bị phạt
      isGeneratingRef.current = true;
      setIsGenerating(true);

      await queueCoord.maintainQueue({
        isInitial: true,
        timeoutMs: loadingTime * 1000,
        isOfflineFastTrack
      });
      if (isCancelled() || !session.isMountedRef.current) return;

      let firstQuestion = queueCoord.popAndMaintain({
        timeoutMs: loadingTime * 1000,
        isOfflineFastTrack
      });
      if (!firstQuestion && !isCancelled()) {
        firstQuestion = await fetchNextQuizQuestionRef.current();
      }
      if (isCancelled() || !session.isMountedRef.current) return;

      skipTermOnceRef.current = '';
      const displayFirstQ = firstQuestion
        ? prepareQuestionForDisplay(firstQuestion, { isResumedActive: false })
        : null;

      currentQuestionDataRef.current = displayFirstQ;
      setCurrentQuestionData(displayFirstQ);
      isGeneratingRef.current = false;
      setIsGenerating(false);

      session.persistNow();

      if (displayFirstQ && cfg.listenMode && !cfg.timerMode) {
        audioFlow.triggerAudio(displayFirstQ, { countAsPlay: false });
      }
    };

    const cancelBoot = queueCoord.scheduleBoot(initGameSession, 50);

    return () => {
      cancelBoot();
      cleanupTransientTimers();
      audioFlow.stopAllAudio();
      queueCoord.destroyCoordinator();
    };
    // Chạy đúng 1 lần cho mỗi phiên chơi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 8. 2 CỔNG THOÁT CHỦ ĐỘNG, BẮT ĐẦU VÒNG, TẠM DỪNG & BỎ QUA
  // ==========================================================================
  const handleSaveAndBack = useCallback(() => {
    if (session.hasExitedRef.current) return;
    session.hasExitedRef.current = true;
    cleanupTransientTimers();
    audioFlow.stopAllAudio();

    /** @type {Record<string, any> | null} */
    let snapshot = null;
    if (currentQuestionDataRef.current) {
      const { penalized, skippedTerm } = session.applyExitPenalty('early_back');
      // Thu hồi đạn chưa bắn vào snapshot TRƯỚC KHI hủy coordinator
      snapshot = buildSessionSnapshot({ penalizedOnExit: penalized, skippedTerm });
    }

    queueCoord.destroyCoordinator();
    if (typeof onBack === 'function') {
      onBack(snapshot);
    }
  }, [
    audioFlow,
    buildSessionSnapshot,
    cleanupTransientTimers,
    onBack,
    queueCoord,
    session
  ]);

  const handleEndGameInternal = useCallback(
    (statsOverride = undefined) => {
      if (session.hasExitedRef.current) return;
      session.hasExitedRef.current = true;
      cleanupTransientTimers();
      audioFlow.stopAllAudio();

      const { penalized } = session.applyExitPenalty('early_exit');
      queueCoord.destroyCoordinator();

      if (typeof onEndGame === 'function') {
        const hasValidOverride =
          statsOverride && typeof statsOverride === 'object' && !statsOverride.nativeEvent;
        const finalCorrect = hasValidOverride
          ? Math.max(correctCountRef.current, Number(statsOverride.correct) || 0)
          : correctCountRef.current;
        const finalWrong = penalized
          ? wrongCountRef.current
          : hasValidOverride
          ? Math.max(wrongCountRef.current, Number(statsOverride.wrong) || 0)
          : wrongCountRef.current;

        onEndGame({
          correct: finalCorrect,
          wrong: finalWrong
        });
      }
    },
    [audioFlow, cleanupTransientTimers, onEndGame, queueCoord, session]
  );

  const handleStartRound = useCallback(() => {
    isRoundStartedRef.current = true;
    setIsRoundStarted(true);
    session.persistNow();
    if (configRef.current.listenMode && currentQuestionDataRef.current) {
      audioFlow.triggerAudio(currentQuestionDataRef.current, { countAsPlay: false });
    }
  }, [audioFlow, session]);

  const handleTogglePause = useCallback(() => {
    const next = !isPausedRef.current;
    isPausedRef.current = next;
    setIsPaused(next);
    if (next) {
      audioFlow.stopAllAudio();
      if (
        typeof onPauseRef.current === 'function' &&
        onPauseRef.current !== stopSpeakingRef.current
      ) {
        onPauseRef.current();
      }
    }
  }, [audioFlow]);

  const handleSkip = useCallback(() => {
    if (
      session.hasExitedRef.current ||
      isCheckingRef.current ||
      isGeneratingRef.current ||
      isNextTransitioningRef.current ||
      isPausedRef.current ||
      gameTimer.aiWaitTimeRef.current > 0
    ) {
      return;
    }

    const cfg = configRef.current;
    const aiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');
    if (aiPowered) {
      const aiCooldownSec = Math.max(1, getConfiguredUiCooldown(3));
      gameTimer.startAiWaitCooldown(aiCooldownSec);
    }

    const currentQ = currentQuestionDataRef.current;
    const skippedTerm = currentQ ? getQuestionForeignSpeechText(currentQ, cfg.dataMode) : '';
    if (currentQ) {
      recordMistake(currentQ, ['skipped']);
      // Tính thẻ gốc vừa bỏ qua vào tiến độ vòng để vòng chơi không bị kẹt (lượt lặp 30% tự động loại trừ)
      recordCurrentCardInCycle(currentQ);
    }

    const nextWrong = wrongCountRef.current + 1;
    wrongCountRef.current = nextWrong;
    setWrongCount(nextWrong);
    streakRef.current = 0;
    setStreak(0);

    session.persistNow({ forceNeedsNext: true, skippedTerm });
    handleNext({ fromSkip: true });
  }, [gameTimer, handleNext, recordCurrentCardInCycle, recordMistake, session]);

  const isCurrentQuestionInNotebook = useMemo(() => {
    if (!Array.isArray(notebook) || !currentQuestionData?.question) return false;
    const primaryKey = normalizeGameTermKey(
      getQuestionForeignSpeechText(currentQuestionData, resolvedConfig.dataMode)
    );
    const termKey = normalizeGameTermKey(currentQuestionData.question.term);
    if (!primaryKey && !termKey) return false;
    return notebook.some((n) => {
      const nKey = normalizeGameTermKey(n?.term);
      return Boolean(nKey) && (nKey === primaryKey || nKey === termKey);
    });
  }, [currentQuestionData, notebook, resolvedConfig.dataMode]);

  // ==========================================================================
  // 9. RENDER GIAO DIỆN CHƠI (GAME PLAY SCREEN — ĐỦ 49 PROPS KÈM deckCycleInfo)
  // ==========================================================================
  return (
    <GamePlayScreen
      t={t}
      mainColor={mainColor}
      currentQuestionData={currentQuestionData}
      streak={streak}
      gameMode={gameMode}
      setGameMode={setGameMode}
      isAudioPlaying={audioFlow.isAudioPlaying}
      playSequence={() =>
        audioFlow.triggerAudio(currentQuestionDataRef.current, { countAsPlay: true })
      }
      onBookmark={effectiveBookmarkFn}
      isInNotebook={isCurrentQuestionInNotebook}
      onPlay={effectivePlayFn}
      onPlayOption={audioFlow.handlePlayOption}
      selectedOptionIndex={selectedOptionIndex}
      isChecking={isChecking}
      clickedWrongIndices={clickedWrongIndices}
      hasStartedListening={audioFlow.hasStartedListening}
      handleAnswer={handleAnswer}
      isAiMode={isAiMode}
      showChanceToast={showChanceToast}
      isGenerating={isGenerating}
      timerMode={timerMode}
      timeLeft={gameTimer.timeLeft}
      totalTime={timeLimit}
      isRoundStarted={isRoundStarted}
      onStartRound={handleStartRound}
      onEndGame={handleEndGameInternal}
      onPause={handleTogglePause}
      onBack={handleSaveAndBack}
      feedbackType={feedbackType}
      isPaused={isPaused}
      correctCount={correctCount}
      wrongCount={wrongCount}
      onSkip={handleSkip}
      settings={settings}
      askMode={askMode}
      showPronun={showPronun}
      hardMode={hardMode}
      listenPlayCount={audioFlow.listenPlayCount}
      sourceMode={sourceMode}
      config={resolvedConfig}
      aiWaitTime={gameTimer.aiWaitTime}
      resultTimer={gameTimer.resultTimer}
      isResultPaused={gameTimer.isResultPaused}
      toggleResultPause={handleToggleResultPause}
      isSkipGuardActive={gameTimer.isSkipGuardActive}
      onNext={() => handleNext({ fromAuto: false })}
      aiAmmoCount={queueCoord.ammoCount}
      notebook={notebook}
      deckCycleInfo={deckCycleInfo}
    />
  );
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).QuizGame = QuizGame;
  /** @type {any} */ (window).Block5_6_QuizGame = QuizGame;
}

export default QuizGame;