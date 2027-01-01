// ============================================================================
// FILE: src/features/games/fillblank/useFillBlankLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Sub-Hook Điều phối Điền Từ
// PHIÊN BẢN: Ver 1.6
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 22:12 (GMT+7)
// NHIỆM VỤ: Sub-Hook điều khiển toàn bộ vòng đời trò chơi Điền Từ (Fill in the
//           Blank — 1/1 named export, 0 export default thừa, sạch Knip/tsc/Radar):
//           1. Nâng cấp Ver 1.6 (Phase 2A — 4 Chế độ Nguồn & Thư viện Đề):
//              - Bổ sung `sessionBankServedIdsRef` & `sessionBankServedHashesRef`
//                (truyền vào `createFactoryContext` chống trùng prefetch 4 viên &
//                dội ngược Auto-Vault D1; tự nạp lại ID/Hash câu đang mở khi Resume).
//              - Vá đếm băng đạn trung thực `syncHonestAiAmmoCount` & `validatePoppedQuestion`
//                chấp nhận câu `_fromQuestionBank` từ Excel/Sheet (`isAiGenerated: false`, D3/E12).
//              - Khóa cứng Phanh AI động `0s` cho `bank_only` & mọi câu rút từ Kho Đề
//                (`_fromQuestionBank === true`, E13); chỉ bật Phanh `Option A` cho câu AI thật.
//              - Gọi `CrossGameAdapter.markPlayed` đúng 1 lần tại Consumer sau khi chốt
//                câu (gắn cờ `_bankPlayedMarked` chống cộng đúp khi Resume, E14).
//              - Bổ sung `isCurrentBlacklisted` & `handleBlacklistCurrentQuestion`:
//                gọi `CrossGameAdapter.removeAndBlacklist` + `localRemoveFromRetryBag`
//                (kèm lưới an toàn `InstantDedupLedger.addToBlacklist`) chặn hồi sinh 30% (D2/D12).
//              - Bảo toàn trọn vẹn 4 chế độ `sourceMode` (`card`/`ai_pure`/`bank_only`/
//                `bank_hybrid`) khi khởi động, tắt cảnh báo thiếu thẻ ở `bank_*` và Resume sạch.
//           2. Bảo toàn 100% Luật 2/2/1 (Sudden Death Địa Ngục), Multi-Select
//              `contentTiers[]`, xoay vòng `cardMaskTierCursorRef`, cách ly `_isRescued`
//              khỏi `RetryBag`, Anti-Cheat 4 cổng và trọn 26+ thuộc tính đầu ra.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  readAiCoreConfig,
  readFreshAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { InstantDedupLedger } from '../../../engines/bank/instantDedupLedger.js';
import { CrossGameAdapter } from '../../../engines/bank/crossGameAdapter.js';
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
 * Sub-Hook quản lý toàn bộ state, hàng đợi 4 chế độ nguồn (`card`/`ai_pure`/
 * `bank_only`/`bank_hybrid`), phanh làm nguội AI động Option A, đánh dấu LRP
 * `markPlayed` đúng 1 lần tại Consumer, thao tác "Xóa & Cấm" (`removeAndBlacklist`),
 * chấm điểm EN/ZH + Pinyin 1-1, luật 2/2/1 và tự lưu cho trò chơi Điền Từ.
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

  // Hợp nhất cấu hình ưu tiên `savedState.config` bảo toàn đủ 4 mã sourceMode,
  // Hell Mode (2/2/1), Multi-Select `contentTiers[]` + `contentTier`, `grammarFocusId`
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
  const [aiAmmoCount, setAiAmmoCount] = useState(0);
  const [isCurrentBlacklisted, setIsCurrentBlacklisted] = useState(false);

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

  /** @type {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} */
  const buildSnapshotRef = useRef(() => null);
  /** @type {import('react').MutableRefObject<() => Promise<FillBlankQuestion>>} */
  const fetchTaskRef = useRef(async () =>
    buildOfflineFillQuestion(null, configRef.current, true, enrichedCardsRef.current)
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

  // Chốt chặn tuyệt đối không đẩy thẻ cứu hộ (`_isRescued`) hoặc câu vừa Blacklist vào `globalRetryBag`
  const safeAddToRetryBag = useCallback(
    /** @param {string} gameType @param {any} payload */
    (gameType, payload) => {
      if (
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
  // 2. LẮP RÁP BỘ 3 HOOK LÕI (QUEUE + PHANH OPTION A ĐỘNG + ANTI-CHEAT 4 CỔNG)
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
    isQuestionExposed: () =>
      Boolean(!isGeneratingRef.current && latestStateRef.current?.currentQuestion),
    isAnswered: () => {
      const st = latestStateRef.current?.checkStatus;
      return st === 'correct' || st === 'wrong';
    },
    canPeriodicAutoSave: () =>
      Boolean(!isGeneratingRef.current && latestStateRef.current?.currentQuestion),
    getExitPenaltyContext: () => {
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

  // Chỉ bật strictAiOnly cho `ai_pure` (cho phép câu Kho Đề Excel/Sheet ở `bank_only`/`bank_hybrid`)
  const queue = useGameQueueCoordinator({
    mode: 'single',
    strictAiOnly: sourceMode === 'ai_pure',
    isMountedRef
  });

  const {
    coordinatorRef,
    ammoCount,
    isQueueFetching,
    mountCoordinator,
    maintainQueue,
    popNextValidItem,
    destroyCoordinator,
    scheduleBoot
  } = queue;

  const hasActiveApiKeyNow = Boolean(resolveActiveApiKey(cfg.apiKey));
  const initialTimeLeftValue = (() => {
    const savedTl = Number(savedFillBlank?.timeLeft);
    if (hasRestorableActiveQuestion && Number.isFinite(savedTl) && savedTl > 0) {
      return Math.min(savedTl, effectiveTimeLimit);
    }
    return effectiveTimeLimit;
  })();

  // Phanh AI động: tắt sạch cho `bank_only` và các câu đang chơi rút từ Thư viện Đề (E13)
  const isCurrentAiThrottled = Boolean(
    !isBankOnly &&
      effectiveAiMode &&
      hasActiveApiKeyNow &&
      !currentQuestion?._fromQuestionBank
  );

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

  /**
   * Kiểm tra phanh làm nguội AI `Option A` chính xác theo wall-clock (ms).
   * @returns {boolean}
   */
  const isAiCooldownLocked = useCallback(() => {
    return (
      aiCooldownUntilRef.current > Date.now() ||
      (aiCooldownUntilRef.current === 0 && Number(aiWaitTimeRef.current) > 0)
    );
  }, [aiCooldownUntilRef, aiWaitTimeRef]);

  // ==========================================================================
  // 3. ĐẾM TRUNG THỰC `aiAmmoCount` (D3), MARK PLAYED & BLACKLIST (D2/D12)
  // ==========================================================================
  const syncHonestAiAmmoCount = useCallback(() => {
    if (!isMountedRef.current) return;
    const coord = coordinatorRef.current;
    if (coord && typeof coord.getPendingItems === 'function') {
      const pending = coord.getPendingItems();
      const honestCount = Array.isArray(pending)
        ? pending.filter((item) =>
            Boolean(
              item &&
                (item.isAiGenerated || item._fromQuestionBank) &&
                !item._isRescued
            )
          ).length
        : 0;
      setAiAmmoCount(honestCount);
    } else {
      setAiAmmoCount(0);
    }
  }, [coordinatorRef, isMountedRef]);

  useEffect(() => {
    syncHonestAiAmmoCount();
  }, [ammoCount, isQueueFetching, syncHonestAiAmmoCount]);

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

  const localPushToRetryBag = useCallback(
    /** @param {FillBlankQuestion | Record<string, any> | null} questionData */
    (questionData) => {
      if (
        !questionData ||
        questionData._isRescued ||
        questionData.origin?._isRescued ||
        isCurrentBlacklistedRef.current
      ) {
        return;
      }
      const payload = buildFillBlankRetryPayload(questionData);
      if (payload) safeAddToRetryBag('fillblank', payload);
    },
    [safeAddToRetryBag]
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
   * Đánh dấu câu hỏi đã chơi xong đúng 1 lần duy nhất tại Consumer (chống cộng đúp
   * khi Resume E14, cập nhật thứ tự Least-Recently-Played cho cả câu Kho Đề lẫn AI Auto-Vault).
   * @param {FillBlankQuestion | Record<string, any> | null} question
   */
  const markCurrentQuestionPlayedOnce = useCallback((question) => {
    if (
      !question ||
      question._isRescued ||
      question._bankPlayedMarked ||
      !question._bankItemId
    ) {
      return;
    }
    question._bankPlayedMarked = true;
    const targetLang = question._bankLang || configRef.current.safeLang;
    const targetBankType = question._bankType || 'sentence';
    try {
      CrossGameAdapter.markPlayed(targetLang, targetBankType, question._bankItemId);
    } catch (err) {
      console.warn('[useFillBlankLogic] CrossGameAdapter.markPlayed warning:', err);
    }
  }, []);

  /**
   * Xóa câu hỏi hiện tại khỏi Thư viện Đề & ghi Sổ Đen Blacklist vĩnh viễn,
   * đồng thời dọn sạch khỏi `RetryBag` chống hồi sinh 30% (D2/D12/E11).
   * @returns {boolean}
   */
  const handleBlacklistCurrentQuestion = useCallback(() => {
    const curQ = latestStateRef.current?.currentQuestion;
    if (!curQ || !curQ._bankItemId || isCurrentBlacklistedRef.current) {
      return false;
    }

    const curCfg = configRef.current;
    const targetLang = curQ._bankLang || curCfg.safeLang;
    const targetBankType = curQ._bankType || 'sentence';

    let removed = false;
    try {
      removed = CrossGameAdapter.removeAndBlacklist(
        targetLang,
        targetBankType,
        curQ._bankItemId,
        'user_deleted_in_game'
      );
    } catch (err) {
      console.warn('[useFillBlankLogic] removeAndBlacklist warning:', err);
    }

    // Lưới an toàn: bảo đảm mã băm luôn được ghi vào Sổ Đen dù bản ghi đã xóa trước đó
    if (!removed && curQ._bankExactHash) {
      try {
        InstantDedupLedger.addToBlacklist(
          targetLang,
          curQ._bankExactHash,
          'user_deleted_in_game'
        );
      } catch (err) {
        console.warn('[useFillBlankLogic] addToBlacklist warning:', err);
      }
    }

    // Dọn sạch khỏi Túi Nháp 30% chống hồi sinh câu lỗi (D2/E11)
    if (curQ.origin?.term) localRemoveFromRetryBag(curQ.origin.term);
    if (curQ.targetWord) localRemoveFromRetryBag(curQ.targetWord);

    sessionBankServedIdsRef.current.add(String(curQ._bankItemId));
    if (curQ._bankExactHash) {
      sessionBankServedHashesRef.current.add(String(curQ._bankExactHash));
    }

    isCurrentBlacklistedRef.current = true;
    setIsCurrentBlacklisted(true);
    safeShowToast(
      removed
        ? 'Đã xóa câu khỏi Thư viện Đề & ghi vào Sổ Đen vĩnh viễn!'
        : 'Đã ghi câu vào Sổ Đen Blacklist vĩnh viễn!',
      'warning'
    );
    return true;
  }, [localRemoveFromRetryBag, safeShowToast]);

  /** @returns {FillBlankTaskFactoryContext} */
  const createFactoryContext = useCallback(
    () => ({
      configRef,
      enrichedCardsRef,
      deckRef,
      globalRetryBagRef,
      sessionBankServedIdsRef,
      sessionBankServedHashesRef,
      cardMaskTierCursorRef,
      historyQueueRef,
      isInitializingRef,
      showToast: safeShowToast,
      harvestSafe
    }),
    [harvestSafe, safeShowToast]
  );

  /**
   * Bộ kiểm định rút đạn cho `popNextValidItem`: bảo đảm `ai_pure` chỉ nhả câu AI
   * sạch 100%, đồng thời chấp nhận đầy đủ câu `_fromQuestionBank` ở `bank_only`/`bank_hybrid`.
   * @param {any} rawItem
   * @returns {FillBlankQuestion | null}
   */
  const validatePoppedQuestion = useCallback((rawItem) => {
    const curCfg = configRef.current;
    const normalized = normalizeFillBlankQuestion(
      rawItem,
      rawItem?.origin || null,
      curCfg.safeLang
    );
    if (!normalized) return null;
    if (
      curCfg.sourceMode === 'ai_pure' &&
      !normalized._fromQuestionBank &&
      (normalized._isRescued || normalized.isAiGenerated === false)
    ) {
      return null;
    }
    return normalized;
  }, []);

  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [opts={}] @returns {Record<string, any> | null} */
    (opts = {}) => {
      const cur = latestStateRef.current || {};
      const curQ = cur.currentQuestion || null;
      const sanitizedStatus = sanitizeFillBlankStatusForSave(cur.checkStatus);
      const isSettled = sanitizedStatus === 'correct' || sanitizedStatus === 'wrong';
      const needsNext = Boolean(
        opts?.penalizedOnExit ||
          opts?._needsNextOnResume ||
          needsNextOnExitRef.current ||
          isSettled ||
          !curQ
      );

      const totalProgress =
        (Number(cur.correctCount) || 0) +
        (Number(cur.wrongCount) || 0) +
        (Number(cur.playedCount) || 0);
      if (!curQ && totalProgress === 0 && !opts?.penalizedOnExit) {
        return null;
      }

      const curCfg = configRef.current;
      const modeNow = String(curCfg.sourceMode || 'card');
      const isCardDeckMode = modeNow === 'card';
      const pendingBaseCards = extractCleanBaseCardsFromQueue(
        coordinatorRef.current,
        modeNow
      );
      const mergedDeck = !isCardDeckMode
        ? []
        : sanitizeFillBlankDeck(
            [
              ...pendingBaseCards,
              ...(Array.isArray(deckRef.current) ? deckRef.current : [])
            ],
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
        config: {
          level: curCfg.level,
          topic: curCfg.topic,
          dataMode: curCfg.dataMode,
          sourceMode: curCfg.sourceMode,
          difficulty: curCfg.difficulty,
          contentTiers: curCfg.contentTiers,
          contentTier: curCfg.contentTier,
          grammarFocusId: curCfg.grammarFocusId,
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
  // 4. HIỂN THỊ CÂU HỎI & CHUYỂN VÒNG (PHANH ĐỘNG 0s KHO ĐỀ + CỨU HỘ KHI AMMO=0)
  // ==========================================================================
  const presentQuestion = useCallback(
    /** @param {any} rawQuestion @param {{ showStartToast?: boolean }} [opts={}] */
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

      isCurrentBlacklistedRef.current = false;
      setIsCurrentBlacklisted(false);
      setCurrentQuestion(prepared);
      setInputBuffer('');
      setCheckStatus('idle');
      setAttempts(0);

      isGeneratingRef.current = false;
      setIsGenerating(false);
      isInitializingRef.current = false;

      resetTimeLeft(Number(curCfg.effectiveTimeLimit) || 30);

      // Phanh AI động (E13): 0s cho `bank_only` & mọi câu rút từ Thư viện Đề (`_fromQuestionBank`)
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const shouldApplyAiCooldown = Boolean(
        hasKey &&
          !curCfg.isBankOnly &&
          !prepared._fromQuestionBank &&
          prepared.isAiGenerated &&
          (curCfg.sourceMode === 'ai_pure' ||
            curCfg.sourceMode === 'bank_hybrid' ||
            curCfg.effectiveAiMode)
      );
      const cooldownSec = shouldApplyAiCooldown ? getConfiguredUiCooldown(9) : 0;
      if (cooldownSec > 0) {
        startAiWaitCooldown(cooldownSec);
      } else {
        clearAiWaitTimer();
      }

      if (showStartToast && !prepared._isRescued) {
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
      const wallWaitSec =
        aiCooldownUntilRef.current > Date.now()
          ? Math.ceil((aiCooldownUntilRef.current - Date.now()) / 1000)
          : Number(aiWaitTimeRef.current) || 0;
      const delaySec = Math.max(minDelay, wallWaitSec);

      startResultCountdown(
        () => {
          nextRoundRef.current();
        },
        { durationSec: delaySec }
      );
    },
    [aiCooldownUntilRef, aiWaitTimeRef, hasExitedRef, isMountedRef, startResultCountdown]
  );

  const nextRound = useCallback(async () => {
    // Khóa cứng Phanh AI Option A + chặn re-entrancy
    if (
      isAiCooldownLocked() ||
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
        curCfg.sourceMode === 'bank_only' ||
        (curCfg.sourceMode === 'card' && (!curCfg.effectiveAiMode || !hasKey));
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;

      // 1. Rút tuần tự viên đạn hợp lệ còn trong băng (0% chạm Fallback khi ammo > 0)
      const readyItem = popNextValidItem(validatePoppedQuestion, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (readyItem && isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(readyItem);
        return;
      }

      // 2. Băng đạn thực sự về 0 -> chờ nạp ngầm 1 nhịp trước khi kích hoạt Cứu hộ 2 Tầng
      isGeneratingRef.current = true;
      setIsGenerating(true);

      await maintainQueue({
        isInitial: false,
        timeoutMs,
        isOfflineFastTrack
      });
      if (!isMountedRef.current || hasExitedRef.current) return;

      const poppedAfterWait = popNextValidItem(validatePoppedQuestion, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(poppedAfterWait);
      }
    } finally {
      isTransitioningRef.current = false;
    }
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isAiCooldownLocked,
    isMountedRef,
    maintainQueue,
    popNextValidItem,
    presentQuestion,
    stopResultCountdown,
    validatePoppedQuestion
  ]);

  nextRoundRef.current = () => {
    nextRound();
  };

  // ==========================================================================
  // 5. VÒNG ĐỜI KHỞI ĐỘNG / KHÔI PHỤC (CHUẨN REACT 18 STRICTMODE 50ms)
  // ==========================================================================
  useEffect(() => {
    const cancelBoot = scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const curCfg = configRef.current;
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isCardMode = curCfg.sourceMode === 'card';
      const isPureAi = curCfg.sourceMode === 'ai_pure';
      const isOfflineFastTrack =
        curCfg.sourceMode === 'bank_only' ||
        (isCardMode && (!curCfg.effectiveAiMode || !hasKey));
      const { maxAmmo, loadingTime } = readAiCoreConfig({
        defaultMaxAmmo: 4,
        defaultLoadingTime: 22
      });
      const timeoutMs = loadingTime * 1000;

      // Trường hợp 1: Resume phiên chơi đã lưu (bảo toàn trọn 4 chế độ nguồn E14)
      if (savedFillBlank) {
        sessionBankServedIdsRef.current.clear();
        sessionBankServedHashesRef.current.clear();

        if (isCardMode) {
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

        if (initialRestoredQuestion) {
          if (initialRestoredQuestion._bankItemId) {
            sessionBankServedIdsRef.current.add(
              String(initialRestoredQuestion._bankItemId)
            );
          }
          if (initialRestoredQuestion._bankExactHash) {
            sessionBankServedHashesRef.current.add(
              String(initialRestoredQuestion._bankExactHash)
            );
          }
        }

        mountCoordinator(() => fetchTaskRef.current(), maxAmmo, {
          strictAiOnly: isPureAi
        });

        if (hasRestorableActiveQuestion && initialRestoredQuestion) {
          isInitializingRef.current = false;
          isGeneratingRef.current = false;
          setIsGenerating(false);

          const savedWait = Number(savedFillBlank.aiWaitTime);
          const allowRestoredCooldown = Boolean(
            hasKey &&
              !curCfg.isBankOnly &&
              !initialRestoredQuestion._fromQuestionBank &&
              (isPureAi || isBankHybrid || curCfg.effectiveAiMode) &&
              Number.isFinite(savedWait) &&
              savedWait > 0
          );
          if (allowRestoredCooldown) {
            startAiWaitCooldown(savedWait);
          } else {
            clearAiWaitTimer();
          }

          maintainQueue({ isInitial: false, timeoutMs, isOfflineFastTrack })
            .then(() => syncHonestAiAmmoCount())
            .catch(() => {});
          return;
        }

        isGeneratingRef.current = true;
        setIsGenerating(true);

        await maintainQueue({ isInitial: false, timeoutMs, isOfflineFastTrack });
        if (isCancelled() || hasExitedRef.current) return;

        const popped = popNextValidItem(validatePoppedQuestion, {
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
      cardMaskTierCursorRef.current = 0;
      sessionBankServedIdsRef.current.clear();
      sessionBankServedHashesRef.current.clear();
      isCurrentBlacklistedRef.current = false;
      setIsCurrentBlacklisted(false);

      isGeneratingRef.current = true;
      setIsGenerating(true);
      setPlayedCount(0);
      setScore(0);
      setCombo(1);
      resetElapsedTime(0);
      setCorrectCount(0);
      setWrongCount(0);
      isInitializingRef.current = true;

      if (isCardMode) {
        const rawValidCount = (enrichedCardsRef.current || []).filter(
          (c) => c && typeof c.term === 'string' && c.term.trim() !== ''
        ).length;
        if (rawValidCount < 2) {
          safeShowToast(
            'Bộ thẻ không đủ 2 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
            'warning'
          );
        }
        deckRef.current = buildFillBlankCardDeck(enrichedCardsRef.current, curCfg);
      } else {
        deckRef.current = [];
      }

      mountCoordinator(() => fetchTaskRef.current(), maxAmmo, {
        strictAiOnly: isPureAi
      });

      await maintainQueue({ isInitial: true, timeoutMs, isOfflineFastTrack });
      if (isCancelled() || hasExitedRef.current) return;

      const firstData = popNextValidItem(validatePoppedQuestion, {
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
  // 6. TƯƠNG TÁC NGƯỜI DÙNG (CHẤM ĐIỂM 2/2/1, MARK PLAYED, BỎ QUA, THOÁT)
  // ==========================================================================
  const settleQuestionAsWrong = useCallback(
    /** @param {string} toastMsg */
    (toastMsg) => {
      const cur = latestStateRef.current;
      const curQ = cur?.currentQuestion;
      if (!curQ) return;

      const curCfg = configRef.current;
      const maxAttempts =
        Number(curCfg?.maxAttempts) || (curCfg?.isHellMode ? 1 : 2);

      clearRetryResetTimer();
      markCurrentQuestionPlayedOnce(curQ);
      localPushToRetryBag(curQ);
      const nextWrong = (Number(cur.wrongCount) || 0) + 1;

      cur.combo = 1;
      cur.attempts = maxAttempts;
      cur.checkStatus = 'wrong';
      cur.wrongCount = nextWrong;

      setCombo(1);
      setAttempts(maxAttempts);
      setCheckStatus('wrong');
      setWrongCount(nextWrong);

      safeShowToast(toastMsg, 'error');
      logMistake(curQ);
      persistNow();
      scheduleNextCountdown(5);
    },
    [
      clearRetryResetTimer,
      localPushToRetryBag,
      logMistake,
      markCurrentQuestionPlayedOnce,
      persistNow,
      safeShowToast,
      scheduleNextCountdown
    ]
  );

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
    const maxAttempts =
      Number(curCfg?.maxAttempts) || (curCfg?.isHellMode ? 1 : 2);
    const evaluation = evaluateFillBlankAnswer(trimmedInput, curQ, curCfg.safeLang);
    const curAttempts = Number(cur.attempts) || 0;
    const curCombo = Math.max(1, Number(cur.combo) || 1);
    const curScore = Number(cur.score) || 0;

    if (evaluation.isCorrect) {
      clearRetryResetTimer();
      markCurrentQuestionPlayedOnce(curQ);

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

    const hasApostropheMismatch = Boolean(evaluation.apostropheMismatch);

    if (newAttempts >= maxAttempts) {
      const finalWrongMsg = curCfg.isHellMode
        ? hasApostropheMismatch
          ? "Sai rồi (thiếu/sai dấu nháy đơn ')! Địa Ngục chỉ có 1 lượt thử (-15 điểm)."
          : 'Sai rồi! Địa Ngục chỉ có 1 lượt thử (-15 điểm).'
        : hasApostropheMismatch
          ? "Đã hết lượt (chú ý dấu nháy đơn ')! Xem đáp án nhé."
          : 'Đã hết lượt! Xem đáp án nhé.';
      settleQuestionAsWrong(finalWrongMsg);
      return;
    }

    clearRetryResetTimer();
    cur.checkStatus = 'wrong_retry';
    setCheckStatus('wrong_retry');
    const remainAttempts = Math.max(1, maxAttempts - newAttempts);
    safeShowToast(
      hasApostropheMismatch
        ? `Chú ý dấu nháy đơn (')! Bạn còn ${remainAttempts} lượt thử.`
        : `Chưa đúng! Bạn còn ${remainAttempts} lượt thử.`,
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
  }, [
    clearRetryResetTimer,
    hasExitedRef,
    isMountedRef,
    localRemoveFromRetryBag,
    markCurrentQuestionPlayedOnce,
    persistNow,
    safeShowToast,
    scheduleAutoSave,
    scheduleNextCountdown,
    settleQuestionAsWrong
  ]);

  const handleSkip = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      isAiCooldownLocked() ||
      !cur?.currentQuestion ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }
    settleQuestionAsWrong('Đã bỏ qua!');
  }, [hasExitedRef, isAiCooldownLocked, settleQuestionAsWrong]);

  const handleTimeout = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      !cur?.currentQuestion ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      !isMountedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }
    settleQuestionAsWrong('Hết giờ! Xem đáp án nhé.');
  }, [hasExitedRef, isMountedRef, settleQuestionAsWrong]);

  handleTimeoutRef.current = handleTimeout;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (!isAiCooldownLocked() && (st === 'correct' || st === 'wrong')) {
        nextRoundRef.current();
      }
    });
  }, [isAiCooldownLocked, rawToggleResultPause]);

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

  // Bảo toàn đủ 26 thuộc tính gốc + bổ sung `isCurrentBlacklisted` & `handleBlacklistCurrentQuestion`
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
    checkAnswer,
    handleNext: nextRound,
    handleSkip,
    handleSaveAndBack,
    handleEndGameInternal
  };
};