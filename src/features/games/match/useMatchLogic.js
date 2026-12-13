// ============================================================================
// FILE 54c/144: src/features/games/match/useMatchLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Match) — Đợt 4C-2 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:23 (GMT+7)
// NHIỆM VỤ: Sub-Hook điều khiển toàn bộ vòng đời trò chơi Nối Ô (Match Game):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A:
//              - `useGameQueueCoordinator({ mode: 'batch' })` (1 điểm khởi tạo
//                duy nhất, khiên StrictMode 50ms chống ZombieKiller).
//              - `useGameTimer({ stepMs: 1000, isPaused })` (đồng hồ làm bài,
//                đồng hồ kết quả 1s & đồng hồ phanh AI wall-clock).
//              - `useMiniGameSession({ exitDisciplineMode: 'none',
//                enableBeforeUnload: false })` + cài đặt luật phạt đa cặp
//                (`!item.isTrap`) & chốt chặn `beforeunload` chuyên biệt.
//           2. Đối khớp 1:1 chữ ký `matchTaskFactory.js` (`langRef`, `apiKeyRef`,
//              `buildInitialMatchCardDeck(rawCards, cfg, safeLang, opts)`,
//              `buildHardFallbackMatchRound(cfg, safeLang)`) và `matchUtils.js`
//              (`resolveMatchFinalStatsOverride(statsOverride, fallbackStats)`).
//           3. Vá Phát hiện #11 (Stale Ref Race khi nối dây nhanh): Cập nhật
//              đồng bộ `matchStateRef.current = nextState` 0ms và kích hoạt
//              `scheduleAutoSave({}, 250)` ngay trong `handleMatchClick`.
//           4. Vá Phát hiện #12 (Đồng bộ `MatchPlayScreen`): Chiếu
//              `projectedMatchState` (`timer`, `isResultPaused`) từ `useGameTimer`
//              khớp 100% hợp đồng `MatchUI.jsx` (0 sửa UI).
//           5. Lưu tức thời `persistNow()` 0ms ngay khi chốt `checkMatch`,
//              tắt phanh AI về 0s khi không có API Key hoạt động, sạch 0/0/0
//              Radar · 0 lỗi tsc · 0 cảnh báo Knip.
// ============================================================================

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Utils } from '../../../utils/helpers.js';
import { readAiCoreConfig } from '../../../utils/aiRuntimeUtils.js';
import {
  resolveActiveApiKey,
  getConfiguredUiCooldown,
  playGameSFX
} from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  DEFAULT_MATCH_STATE,
  toSafeLang,
  extractCleanOriginCard,
  buildMatchRetryPayload,
  buildMatchMistakeCard,
  normalizeMatchRoundData,
  evaluateMatchConnections,
  resolveMatchFinalStatsOverride
} from './matchUtils.js';
import {
  buildInitialMatchCardDeck,
  buildHardFallbackMatchRound,
  fetchMatchRoundTask
} from './matchTaskFactory.js';

/**
 * @typedef {import('./matchUtils.js').MatchState} MatchState
 * @typedef {import('./matchUtils.js').MatchLine} MatchLine
 * @typedef {import('./matchUtils.js').MatchRoundData} MatchRoundData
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
 * Tạo bản sao an toàn cho `savedState.matchState` khi phục hồi vòng đang dở.
 *
 * @param {any} rawMatchState
 * @returns {MatchState}
 */
const cloneRestoredMatchState = (rawMatchState) => {
  if (!rawMatchState || typeof rawMatchState !== 'object') {
    return { ...DEFAULT_MATCH_STATE };
  }
  try {
    const cloned = JSON.parse(JSON.stringify(rawMatchState));
    return {
      ...DEFAULT_MATCH_STATE,
      ...(cloned && typeof cloned === 'object' ? cloned : {})
    };
  } catch {
    return {
      ...DEFAULT_MATCH_STATE,
      ...rawMatchState
    };
  }
};

/**
 * Sub-Hook quản lý toàn bộ state, Batch Queue, đồng hồ, chấm điểm nối dây,
 * kỷ luật thoát ngang đa cặp và lưu trữ tự động của Game Nối Ô.
 *
 * @param {Array<Record<string, any>>} cards
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useMatchLogic = (cards, config = {}, callbacks = {}) => {
  /** @type {Record<string, any>} */
  const safeCfg = config && typeof config === 'object' ? config : {};
  /** @type {Record<string, any>} */
  const safeCbs = callbacks && typeof callbacks === 'object' ? callbacks : {};

  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(safeCfg.lang);
  const safeApiKey = String(safeCfg.apiKey || '');
  const sourceMode = safeCfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  const isAiMode = Boolean(
    safeCfg.isAiMode || safeCfg.aiMode || sourceMode === 'ai_pure'
  );
  const isAiPowered = sourceMode === 'ai_pure' || isAiMode;
  const difficulty = safeCfg.difficulty === 'hard' ? 'hard' : 'easy';
  const effectiveTimerMode = Boolean(safeCfg.timerMode);
  const rawLimit = Number(safeCfg.timeLimit);
  const effectiveTimeLimit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 60;
  const propIsPaused = Boolean(safeCfg.isPaused);
  const effectiveMuted = Boolean(safeCfg.isMuted);
  const savedState =
    safeCfg.savedState && typeof safeCfg.savedState === 'object'
      ? safeCfg.savedState
      : null;

  const hasRestoredActiveRound = Boolean(
    savedState?.matchState &&
      !savedState._needsNextOnResume &&
      !savedState.matchState.isChecked &&
      Array.isArray(savedState.matchState.leftItems) &&
      savedState.matchState.leftItems.length > 0
  );

  // ==========================================================================
  // 1. STATE CHÍNH & REFS ĐỒNG BỘ 0ms (CHỐNG STALE CLOSURE)
  // ==========================================================================
  const [matchState, setMatchState] = useState(
    /** @type {() => MatchState} */ (() => {
      if (hasRestoredActiveRound && savedState?.matchState) {
        return cloneRestoredMatchState(savedState.matchState);
      }
      return { ...DEFAULT_MATCH_STATE };
    })
  );

  const [gameStats, setGameStats] = useState(() => ({
    correct: Number(savedState?.gameStats?.correct) || 0,
    wrong: Number(savedState?.gameStats?.wrong) || 0
  }));

  const [internalPaused, setInternalPaused] = useState(false);
  const effectivePaused = Boolean(propIsPaused || internalPaused);

  const [isLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(() => !hasRestoredActiveRound);

  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const configRef = useRef({});
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const callbacksRef = useRef({});
  /** @type {import('react').MutableRefObject<Array<Record<string, any>>>} */
  const cardsRef = useRef(Array.isArray(cards) ? cards : []);
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const globalRetryBagRef = useRef(safeCfg.globalRetryBag || {});
  /** @type {import('react').MutableRefObject<Array<Record<string, any>>>} */
  const deckRef = useRef(
    Array.isArray(savedState?.deck) ? [...savedState.deck] : []
  );
  /** @type {import('react').MutableRefObject<'en' | 'zh'>} */
  const langRef = useRef(safeLang);
  /** @type {import('react').MutableRefObject<string>} */
  const apiKeyRef = useRef(safeApiKey);

  const matchStateRef = useRef(matchState);
  const gameStatsRef = useRef(gameStats);
  const effectivePausedRef = useRef(effectivePaused);
  const effectiveMutedRef = useRef(effectiveMuted);
  const isGeneratingRef = useRef(isGenerating);
  const onUpdateCardsRef = useRef(
    /** @type {((nextCards: Array<Record<string, any>>) => void) | undefined} */ (
      safeCbs.onUpdateCards
    )
  );

  const isCheckingLockRef = useRef(false);
  const isTransitioningRoundRef = useRef(false);

  // Đồng bộ Refs tức thời 0ms trong thân render
  configRef.current = {
    ...safeCfg,
    lang: safeLang,
    apiKey: safeApiKey,
    sourceMode,
    isAiMode,
    aiMode: isAiMode,
    difficulty,
    hardMode: difficulty === 'hard',
    timerMode: effectiveTimerMode,
    timeLimit: effectiveTimeLimit
  };
  callbacksRef.current = safeCbs;
  cardsRef.current = Array.isArray(cards) ? cards : [];
  globalRetryBagRef.current = safeCfg.globalRetryBag || {};
  langRef.current = safeLang;
  apiKeyRef.current = safeApiKey;
  onUpdateCardsRef.current = safeCbs.onUpdateCards;
  matchStateRef.current = matchState;
  gameStatsRef.current = gameStats;
  effectivePausedRef.current = effectivePaused;
  effectiveMutedRef.current = effectiveMuted;
  isGeneratingRef.current = isGenerating;

  // Refs trỏ về các hàm cần truy cập chéo không gây TDZ
  /** @type {import('react').MutableRefObject<(overrides?: Record<string, any>) => Record<string, any>>} */
  const buildSnapshotRef = useRef(() => ({}));
  /** @type {import('react').MutableRefObject<(isTimeout?: boolean) => void>} */
  const checkMatchRef = useRef(() => {});
  /** @type {import('react').MutableRefObject<() => Promise<void>>} */
  const generateMatchRef = useRef(async () => {});
  /** @type {import('react').MutableRefObject<() => Promise<MatchRoundData>>} */
  const fetchTaskRef = useRef(async () =>
    buildHardFallbackMatchRound(configRef.current, langRef.current)
  );
  const onTimeUpRef = useRef(
    /** @type {(() => void) | null} */ (() => {
      checkMatchRef.current(true);
    })
  );

  // ==========================================================================
  // 2. LẮP RÁP BỘ 3 HOOK LÕI SÓNG 4A
  // ==========================================================================
  const session = useMiniGameSession({
    gameType: 'match',
    configRef,
    onAutoSave: safeCbs.onAutoSave,
    onLogWrong: safeCbs.onLogWrong,
    addToRetryBag: safeCbs.addToRetryBag,
    removeFromRetryBag: safeCbs.removeFromRetryBag,
    onSaveToHarvest: safeCbs.onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    // MatchGame sử dụng luật phạt đa cặp (!item.isTrap) & beforeunload chuyên biệt
    exitDisciplineMode: 'none',
    enableBeforeUnload: false,
    canPeriodicAutoSave: () =>
      Boolean(
        !isGeneratingRef.current &&
          Array.isArray(matchStateRef.current?.leftItems) &&
          matchStateRef.current.leftItems.length > 0
      ),
    buildSnapshot: (opts) => buildSnapshotRef.current(opts)
  });

  const {
    isMountedRef,
    hasExitedRef,
    markExited,
    persistNow,
    scheduleAutoSave,
    cancelScheduledAutoSave,
    harvestSafe
  } = session;

  const queue = useGameQueueCoordinator({
    mode: 'batch',
    isMountedRef
  });

  const {
    ammoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    drainPendingToDeck,
    scheduleBoot
  } = queue;

  const initialTimeLeftValue = (() => {
    const savedT = Number(savedState?.timeLeft);
    if (hasRestoredActiveRound && Number.isFinite(savedT) && savedT > 0) {
      return savedT;
    }
    return effectiveTimeLimit;
  })();

  const timer = useGameTimer({
    initialTimeLeft: initialTimeLeftValue,
    timerMode: effectiveTimerMode,
    isRoundActive:
      !matchState.isChecked &&
      !isGenerating &&
      Array.isArray(matchState.leftItems) &&
      matchState.leftItems.length > 0,
    isPaused: effectivePaused,
    trackElapsed: false,
    stepMs: 1000,
    isAiPowered,
    aiCooldownDefaultSec: 9,
    isMountedRef,
    hasExitedRef,
    onTimeUpRef
  });

  const {
    timeLeft,
    timeLeftRef,
    resetTimeLeft,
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

  // ==========================================================================
  // 3. TIỆN ÍCH TOAST, TÚI NHÁP, SỔ LỖI SAI & BẢN CHỤP PHIÊN CHƠI
  // ==========================================================================
  const safeShowToast = useCallback(
    /**
     * @param {any} msg
     * @param {string} [type='success']
     */
    (msg, type = 'success') => {
      const text =
        typeof msg === 'string'
          ? msg
          : msg && typeof msg === 'object'
            ? String(msg.text || '')
            : '';
      if (!text) return;
      if (typeof callbacksRef.current?.showToast === 'function') {
        callbacksRef.current.showToast(text, type);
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
    /** @param {any} cardOrItem */
    (cardOrItem) => {
      if (
        typeof callbacksRef.current?.addToRetryBag !== 'function' ||
        !cardOrItem
      ) {
        return;
      }
      const cleanCard =
        cardOrItem.origin || cardOrItem.isTrap !== undefined
          ? extractCleanOriginCard(cardOrItem)
          : cardOrItem;
      const payload = buildMatchRetryPayload(cleanCard);
      if (payload) {
        try {
          callbacksRef.current.addToRetryBag('match', payload);
        } catch (err) {
          console.warn('[useMatchLogic] addToRetryBag warning:', err);
        }
      }
    },
    []
  );

  const localRemoveFromRetryBag = useCallback(
    /** @param {any} termToCheck */
    (termToCheck) => {
      if (
        typeof callbacksRef.current?.removeFromRetryBag !== 'function' ||
        !termToCheck
      ) {
        return;
      }
      const cleanTerm = String(termToCheck).trim();
      if (!cleanTerm) return;
      try {
        callbacksRef.current.removeFromRetryBag('match', cleanTerm);
      } catch (err) {
        console.warn('[useMatchLogic] removeFromRetryBag warning:', err);
      }
    },
    []
  );

  const logMistake = useCallback(
    /** @param {any} cardOrItem */
    (cardOrItem) => {
      if (
        typeof callbacksRef.current?.onLogWrong !== 'function' ||
        !cardOrItem
      ) {
        return;
      }
      const mistakeCard = buildMatchMistakeCard(cardOrItem, {
        difficulty: configRef.current.difficulty,
        sourceMode: configRef.current.sourceMode
      });
      if (!mistakeCard) return;
      try {
        callbacksRef.current.onLogWrong(mistakeCard);
      } catch (err) {
        console.warn('[useMatchLogic] onLogWrong warning:', err);
      }
    },
    []
  );

  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [overrides={}] */
    (overrides = {}) => {
      const curMatch = matchStateRef.current;
      const curStats = overrides.gameStats || gameStatsRef.current;
      const mergedDeck = drainPendingToDeck(deckRef.current);
      const needsNext =
        overrides._needsNextOnResume !== undefined
          ? Boolean(overrides._needsNextOnResume)
          : Boolean(curMatch?.isChecked);

      return {
        matchState: needsNext
          ? { ...DEFAULT_MATCH_STATE }
          : {
              ...curMatch,
              timer: 10,
              isResultPaused: false
            },
        gameStats: {
          correct: Number(curStats?.correct) || 0,
          wrong: Number(curStats?.wrong) || 0
        },
        difficulty: configRef.current.difficulty,
        deck: mergedDeck,
        timeLeft: needsNext
          ? configRef.current.timeLimit
          : Number(timeLeftRef.current) || 0,
        aiWaitTime: needsNext ? 0 : Number(aiWaitTimeRef.current) || 0,
        _needsNextOnResume: needsNext,
        config: {
          sourceMode: configRef.current.sourceMode,
          isAiMode: configRef.current.isAiMode,
          aiMode: configRef.current.aiMode,
          difficulty: configRef.current.difficulty,
          hardMode: configRef.current.hardMode,
          timerMode: configRef.current.timerMode,
          timeLimit: configRef.current.timeLimit,
          dataMode: configRef.current.dataMode,
          level: configRef.current.level,
          topic: configRef.current.topic
        }
      };
    },
    [aiWaitTimeRef, drainPendingToDeck, timeLeftRef]
  );

  buildSnapshotRef.current = buildSessionSnapshot;

  // Cập nhật wrapper gọi nhà máy nạp đạn Batch Queue (đủ 10/10 trường MatchTaskFactoryContext)
  fetchTaskRef.current = () =>
    fetchMatchRoundTask({
      configRef,
      cardsRef,
      deckRef,
      globalRetryBagRef,
      langRef,
      apiKeyRef,
      isMountedRef,
      hasExitedRef,
      onUpdateCardsRef,
      harvestSafe
    });

  // ==========================================================================
  // 4. ÁP DỤNG VÒNG CHƠI MỚI, CHUYỂN VÒNG & CHẤM ĐIỂM NỐI DÂY
  // ==========================================================================
  const applyMatchData = useCallback(
    /** @param {any} rawData */
    (rawData) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const cfg = configRef.current;
      const curLang = toSafeLang(langRef.current || cfg.lang);
      const data =
        normalizeMatchRoundData(rawData) ||
        buildHardFallbackMatchRound(cfg, curLang);

      stopResultCountdown({ resetPause: true });
      isCheckingLockRef.current = false;

      /** @type {MatchState} */
      const nextMatchState = {
        pairs: Array.isArray(data.pairs) ? data.pairs : [],
        leftItems: Array.isArray(data.leftItems) ? data.leftItems : [],
        rightItems: Array.isArray(data.rightItems) ? data.rightItems : [],
        connections: {},
        selectedLeft: null,
        isChecked: false,
        score: 0,
        correctLines: [],
        wrongLines: [],
        missingLines: [],
        timer: 10,
        isAiGenerated: Boolean(data.isAiGenerated),
        isResultPaused: false,
        _isRescued: Boolean(data._isRescued)
      };

      matchStateRef.current = nextMatchState;
      setMatchState(nextMatchState);

      resetTimeLeft(cfg.timeLimit);
      isGeneratingRef.current = false;
      setIsGenerating(false);

      // Chỉ bật phanh AI khi thực sự dùng AI & có API Key hoạt động (0s nếu Offline)
      const hasActiveKey = Boolean(
        resolveActiveApiKey(apiKeyRef.current || cfg.apiKey)
      );
      const currentCooldown =
        (cfg.sourceMode === 'ai_pure' || cfg.isAiMode) && hasActiveKey
          ? getConfiguredUiCooldown(9)
          : 0;
      if (currentCooldown > 0) {
        startAiWaitCooldown(currentCooldown);
      } else {
        clearAiWaitTimer();
      }

      scheduleAutoSave({}, 150);
    },
    [
      clearAiWaitTimer,
      hasExitedRef,
      isMountedRef,
      resetTimeLeft,
      scheduleAutoSave,
      startAiWaitCooldown,
      stopResultCountdown
    ]
  );

  // Chuyển sang vòng nối ô tiếp theo (có khóa chống bấm đúp)
  const generateMatch = useCallback(async () => {
    if (
      !isMountedRef.current ||
      hasExitedRef.current ||
      isTransitioningRoundRef.current
    ) {
      return;
    }
    isTransitioningRoundRef.current = true;
    stopResultCountdown({ resetPause: true });

    try {
      const cfg = configRef.current;
      const curLang = toSafeLang(langRef.current || cfg.lang);
      const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;

      const poppedReady = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (poppedReady && isMountedRef.current && !hasExitedRef.current) {
        applyMatchData(poppedReady);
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

      let fresh = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });

      if (!fresh) {
        emitSystemLog(
          'Queue cạn đạn lúc chuyển vòng Game Nối Ô',
          'Kích hoạt Hard Fallback'
        );
        safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        fresh = buildHardFallbackMatchRound(cfg, curLang);
      }

      if (isMountedRef.current && !hasExitedRef.current && fresh) {
        applyMatchData(fresh);
      } else if (isMountedRef.current) {
        isGeneratingRef.current = false;
        setIsGenerating(false);
      }
    } finally {
      isTransitioningRoundRef.current = false;
    }
  }, [
    applyMatchData,
    hasExitedRef,
    isMountedRef,
    maintainQueue,
    popAndMaintain,
    safeShowToast,
    stopResultCountdown
  ]);

  generateMatchRef.current = generateMatch;

  // Chấm điểm kết quả nối dây (Pure evaluator + khóa chống double-check + persistNow 0ms)
  const checkMatch = useCallback(
    /** @param {boolean} [isTimeout=false] */
    (isTimeout = false) => {
      const curState = matchStateRef.current;
      if (
        !isMountedRef.current ||
        hasExitedRef.current ||
        !curState ||
        curState.isChecked ||
        isCheckingLockRef.current ||
        !Array.isArray(curState.leftItems) ||
        curState.leftItems.length === 0
      ) {
        return;
      }

      isCheckingLockRef.current = true;
      stopResultCountdown({ resetPause: true });

      /** @type {Record<string, any>} */
      const evalRes =
        evaluateMatchConnections(
          curState.leftItems,
          curState.rightItems,
          curState.connections
        ) || {};

      const roundScore = Number(evalRes.roundScore) || 0;
      const totalItems =
        Number(evalRes.totalItems) || curState.leftItems.length;
      const isPerfectRound =
        evalRes.isPerfectRound !== undefined
          ? Boolean(evalRes.isPerfectRound)
          : totalItems > 0 && roundScore === totalItems;

      /** @type {MatchLine[]} */
      const correctLines = Array.isArray(evalRes.correctLines)
        ? evalRes.correctLines
        : [];
      /** @type {MatchLine[]} */
      const wrongLines = Array.isArray(evalRes.wrongLines)
        ? evalRes.wrongLines
        : [];
      /** @type {MatchLine[]} */
      const missingLines = Array.isArray(evalRes.missingLines)
        ? evalRes.missingLines
        : [];

      const mistakeItems = Array.isArray(evalRes.mistakeItems)
        ? evalRes.mistakeItems
        : Array.isArray(evalRes.mistakes)
          ? evalRes.mistakes
          : [];
      const retryItems = Array.isArray(evalRes.retryItems)
        ? evalRes.retryItems
        : Array.isArray(evalRes.retryPushItems)
          ? evalRes.retryPushItems
          : [];
      const clearedTerms = Array.isArray(evalRes.clearedTerms)
        ? evalRes.clearedTerms
        : Array.isArray(evalRes.removedTerms)
          ? evalRes.removedTerms
          : Array.isArray(evalRes.retryRemoveTerms)
            ? evalRes.retryRemoveTerms
            : Array.isArray(evalRes.correctTerms)
              ? evalRes.correctTerms
              : [];

      for (let i = 0; i < clearedTerms.length; i += 1) {
        localRemoveFromRetryBag(clearedTerms[i]);
      }
      for (let i = 0; i < mistakeItems.length; i += 1) {
        logMistake(mistakeItems[i]);
      }
      for (let i = 0; i < retryItems.length; i += 1) {
        localPushToRetryBag(retryItems[i]);
      }

      playGameSFX(
        isPerfectRound ? 'correct' : 'wrong',
        effectiveMutedRef.current
      );

      const delaySec = Math.max(10, Number(aiWaitTimeRef.current) || 0);
      const nextStats = {
        correct: (Number(gameStatsRef.current.correct) || 0) + roundScore,
        wrong:
          (Number(gameStatsRef.current.wrong) || 0) +
          Math.max(0, totalItems - roundScore)
      };
      gameStatsRef.current = nextStats;
      setGameStats(nextStats);

      /** @type {MatchState} */
      const checkedState = {
        ...curState,
        isChecked: true,
        score: roundScore,
        correctLines,
        wrongLines,
        missingLines,
        timer: delaySec,
        isResultPaused: false
      };
      matchStateRef.current = checkedState;
      setMatchState(checkedState);

      const curDiff = configRef.current.difficulty;
      if (curDiff === 'hard' && isPerfectRound) {
        safeShowToast('Xuất sắc! Bạn không sập bẫy!', 'success');
      } else if (curDiff === 'hard' && !isPerfectRound) {
        safeShowToast(
          isTimeout
            ? 'Hết giờ! Cẩn thận sập bẫy nhé!'
            : 'Có lỗi sai rồi, cẩn thận sập bẫy nhé!',
          'warning'
        );
      } else if (isTimeout) {
        safeShowToast('Hết giờ! Đã tự động kiểm tra.', 'warning');
      }

      // Lưu tức thời 0ms sau khi chốt vòng (chống cày điểm khi F5/Resume)
      persistNow();

      // Kích hoạt đồng hồ đếm ngược 1s chuyển vòng tự động
      startResultCountdown(
        () => {
          generateMatchRef.current();
        },
        { durationSec: delaySec }
      );
    },
    [
      aiWaitTimeRef,
      hasExitedRef,
      isMountedRef,
      localPushToRetryBag,
      localRemoveFromRetryBag,
      logMistake,
      persistNow,
      safeShowToast,
      startResultCountdown,
      stopResultCountdown
    ]
  );

  checkMatchRef.current = checkMatch;
  onTimeUpRef.current = () => {
    checkMatchRef.current(true);
  };

  // ==========================================================================
  // 5. KỶ LUẬT THOÁT NGANG ĐA CẶP (!item.isTrap) & CHỐT CHẶN BEFOREUNLOAD
  // ==========================================================================
  const penalizeMatchRoundOnExit = useCallback(() => {
    const curMatch = matchStateRef.current;
    const finalStats = {
      correct: Number(gameStatsRef.current?.correct) || 0,
      wrong: Number(gameStatsRef.current?.wrong) || 0
    };
    let needsNext = Boolean(curMatch?.isChecked);
    let penalized = false;
    const totalAnswered = finalStats.correct + finalStats.wrong;
    const connCount = Object.keys(curMatch?.connections || {}).length;

    // Giữ nguyên luật phạt đa cặp của MatchGame (không phạt khi ở 0/0 chưa nối dây nào)
    if (
      curMatch &&
      !curMatch.isChecked &&
      Array.isArray(curMatch.leftItems) &&
      curMatch.leftItems.length > 0 &&
      (totalAnswered > 0 || connCount > 0)
    ) {
      let realCount = 0;
      for (let i = 0; i < curMatch.leftItems.length; i += 1) {
        const item = curMatch.leftItems[i];
        if (item && !item.isTrap) {
          realCount += 1;
          localPushToRetryBag(item);
          logMistake(item);
        }
      }
      finalStats.wrong += realCount || curMatch.pairs?.length || 4;
      needsNext = true;
      penalized = true;
    }

    return {
      finalStats,
      needsNext,
      penalized,
      hasSessionProgress: Boolean(
        curMatch?.leftItems?.length > 0 || totalAnswered > 0
      )
    };
  }, [localPushToRetryBag, logMistake]);

  // Chốt chặn F5 / Đóng Tab ghi đồng bộ vào `fc_game_sessions.match` (0 Radar R05)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBeforeUnload = () => {
      if (hasExitedRef.current) return;
      const curMatch = matchStateRef.current;
      const totalAnswered =
        (Number(gameStatsRef.current?.correct) || 0) +
        (Number(gameStatsRef.current?.wrong) || 0);
      const connCount = Object.keys(curMatch?.connections || {}).length;

      // Chỉ xử lý khi đang có vòng dở cần áp kỷ luật đa cặp
      if (
        !curMatch ||
        curMatch.isChecked ||
        !Array.isArray(curMatch.leftItems) ||
        curMatch.leftItems.length === 0 ||
        (totalAnswered === 0 && connCount === 0)
      ) {
        return;
      }

      markExited();
      const { finalStats, needsNext, penalized } = penalizeMatchRoundOnExit();
      if (!penalized) return;

      const snapshot = buildSessionSnapshot({
        gameStats: finalStats,
        _needsNextOnResume: needsNext
      });

      try {
        const existing = Utils.safeJsonParse('fc_game_sessions', {});
        const safeMap =
          existing && typeof existing === 'object' && !Array.isArray(existing)
            ? existing
            : {};
        Utils.safeLocalStorageSet('fc_game_sessions', {
          ...safeMap,
          match: {
            type: 'match',
            timestamp: Date.now(),
            ...snapshot
          }
        });
      } catch {
        // Không chặn trình duyệt đóng tab
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [
    buildSessionSnapshot,
    hasExitedRef,
    markExited,
    penalizeMatchRoundOnExit
  ]);

  // ==========================================================================
  // 6. VÒNG ĐỜI KHỞI TẠO / PHỤC HỒI (CHUẨN REACT 18 STRICTMODE 50ms)
  // ==========================================================================
  useEffect(() => {
    const cancelBoot = scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const cfg = configRef.current;
      const curLang = toSafeLang(langRef.current || cfg.lang);
      const { maxAmmo, loadingTime } = readAiCoreConfig({
        defaultMaxAmmo: 4,
        defaultLoadingTime: 22
      });
      const timeoutMs = loadingTime * 1000;
      const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;

      // Cảnh báo nếu AI Pure mà thiếu API Key 4 tầng
      if (
        cfg.sourceMode === 'ai_pure' &&
        !resolveActiveApiKey(apiKeyRef.current || cfg.apiKey) &&
        typeof callbacksRef.current?.onMissingKey === 'function'
      ) {
        callbacksRef.current.onMissingKey();
      }

      // Chuẩn bị bộ bài hạt giống cho Card Mode nếu chưa có deck khôi phục
      if (cfg.sourceMode === 'card' && deckRef.current.length === 0) {
        deckRef.current = buildInitialMatchCardDeck(
          cardsRef.current,
          cfg,
          curLang,
          {
            notifyOnLowDeck: true,
            showToast: safeShowToast
          }
        );
      }

      // 1 điểm khởi tạo BatchQueueCoordinator duy nhất
      mountCoordinator(() => fetchTaskRef.current(), maxAmmo);

      // Trường hợp 1: Resume vòng đang chơi dở (chưa kiểm tra)
      if (hasRestoredActiveRound) {
        isGeneratingRef.current = false;
        setIsGenerating(false);

        const savedWait = Number(savedState?.aiWaitTime);
        if (Number.isFinite(savedWait) && savedWait > 0) {
          startAiWaitCooldown(savedWait);
        }

        maintainQueue({
          isInitial: false,
          timeoutMs,
          isOfflineFastTrack
        }).catch(() => {});
        return;
      }

      // Trường hợp 2: Ván mới hoặc Resume sau khi vòng trước đã chốt / thoát ngang
      isGeneratingRef.current = true;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: true,
        timeoutMs,
        isOfflineFastTrack
      });
      if (isCancelled() || hasExitedRef.current) return;

      let firstData = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });

      if (!firstData) {
        emitSystemLog(
          'Queue cạn đạn lúc khởi tạo Game Nối Ô',
          'Kích hoạt Hard Fallback'
        );
        safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        firstData = buildHardFallbackMatchRound(cfg, curLang);
      }

      if (isCancelled() || hasExitedRef.current) return;

      if (firstData) {
        applyMatchData(firstData);
        if (!savedState) {
          safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
        }
      } else {
        isGeneratingRef.current = false;
        setIsGenerating(false);
      }
    }, 50);

    return () => {
      cancelBoot();
      cleanupTimers();
      destroyCoordinator({ silent: true });
    };
    // Chạy đúng 1 lần cho mỗi phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (TẠM DỪNG, NỐI DÂY 0ms, THOÁT MENU, KẾT THÚC)
  // ==========================================================================
  const handleTogglePause = useCallback(() => {
    setInternalPaused((prev) => {
      const next = !prev;
      effectivePausedRef.current = Boolean(propIsPaused || next);
      if (next) {
        try {
          if (typeof callbacksRef.current?.stopSpeaking === 'function') {
            callbacksRef.current.stopSpeaking();
          } else if (typeof callbacksRef.current?.onPause === 'function') {
            callbacksRef.current.onPause();
          }
        } catch {
          // Bỏ qua an toàn
        }
      }
      return next;
    });
  }, [propIsPaused]);

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      if (matchStateRef.current?.isChecked) {
        generateMatchRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Xử lý click nối ô Trái - Phải (cập nhật ref 0ms diệt Stale Ref Race + AutoSave)
  const handleMatchClick = useCallback(
    /**
     * @param {'left' | 'right'} side
     * @param {string} id
     */
    (side, id) => {
      const cur = matchStateRef.current;
      if (
        !cur ||
        cur.isChecked ||
        effectivePausedRef.current ||
        hasExitedRef.current
      ) {
        return;
      }

      playGameSFX('click', effectiveMutedRef.current);

      /** @type {MatchState | null} */
      let nextState = null;

      if (side === 'left') {
        const existingRight = cur.connections[id];
        if (existingRight !== undefined) {
          const newConn = { ...cur.connections };
          delete newConn[id];
          nextState = { ...cur, connections: newConn, selectedLeft: id };
        } else {
          nextState = { ...cur, selectedLeft: id };
        }
      } else if (cur.selectedLeft !== null) {
        const currentLeft = Object.keys(cur.connections).find(
          (key) => String(cur.connections[key]) === String(id)
        );
        const newConn = { ...cur.connections };
        if (currentLeft) delete newConn[currentLeft];
        newConn[cur.selectedLeft] = id;
        nextState = { ...cur, connections: newConn, selectedLeft: null };
      }

      if (nextState) {
        matchStateRef.current = nextState;
        setMatchState(nextState);
        scheduleAutoSave({}, 250);
      }
    },
    [hasExitedRef, scheduleAutoSave]
  );

  // Thoát về Menu kèm kỷ luật thoát ngang đa cặp & dọn sạch tài nguyên
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    markExited();
    cancelScheduledAutoSave();
    cleanupTimers();

    const { finalStats, needsNext, penalized, hasSessionProgress } =
      penalizeMatchRoundOnExit();

    if (penalized) {
      safeShowToast('Thoát ngang bị tính lỗi sai!', 'warning');
    }

    const snapshot = hasSessionProgress
      ? buildSessionSnapshot({
          gameStats: finalStats,
          _needsNextOnResume: needsNext
        })
      : null;

    destroyCoordinator({ silent: true });

    if (typeof callbacksRef.current?.onBack === 'function') {
      callbacksRef.current.onBack(snapshot);
    }
  }, [
    buildSessionSnapshot,
    cancelScheduledAutoSave,
    cleanupTimers,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    penalizeMatchRoundOnExit,
    safeShowToast
  ]);

  // Kết thúc ván chơi: chặn bẫy SyntheticEvent (đủ 2 tham số) & dọn sạch timer + Batch Queue
  const handleEndGameInternal = useCallback(
    /** @param {any} [statsOverride] */
    (statsOverride = undefined) => {
      if (hasExitedRef.current) return;
      markExited();
      cancelScheduledAutoSave();
      cleanupTimers();
      destroyCoordinator({ silent: true });

      const fallbackStats = {
        correct: Number(gameStatsRef.current?.correct) || 0,
        wrong: Number(gameStatsRef.current?.wrong) || 0
      };
      const finalStats = resolveMatchFinalStatsOverride(
        statsOverride,
        fallbackStats
      );

      if (typeof callbacksRef.current?.onEndGame === 'function') {
        callbacksRef.current.onEndGame(finalStats);
      }
    },
    [
      cancelScheduledAutoSave,
      cleanupTimers,
      destroyCoordinator,
      hasExitedRef,
      markExited
    ]
  );

  // ==========================================================================
  // 8. CHIẾU `projectedMatchState` KHỚP 100% `MatchPlayScreen` (PHÁT HIỆN #12)
  // ==========================================================================
  const projectedMatchState = useMemo(
    () => ({
      ...matchState,
      timer: matchState.isChecked ? resultTimer : 10,
      isResultPaused
    }),
    [matchState, resultTimer, isResultPaused]
  );

  const totalPlayed = gameStats.correct + gameStats.wrong;
  const accuracy =
    totalPlayed > 0 ? Math.round((gameStats.correct / totalPlayed) * 100) : 0;

  return {
    isLoading,
    isPaused: effectivePaused,
    onPause: handleTogglePause,
    handleSaveAndBack,
    handleEndGameInternal,
    timerMode: effectiveTimerMode,
    timeLeft,
    timeLimit: effectiveTimeLimit,
    gameStats,
    accuracy,
    difficulty,
    isAiMode,
    matchState: projectedMatchState,
    handleMatchClick,
    checkMatch,
    generateMatch,
    toggleResultPause,
    isGenerating,
    queueLength: ammoCount,
    aiWaitTime
  };
};