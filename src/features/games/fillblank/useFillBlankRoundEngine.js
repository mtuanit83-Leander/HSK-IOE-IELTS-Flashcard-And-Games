// ============================================================================
// FILE: src/features/games/fillblank/useFillBlankRoundEngine.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Sub-Hook Vòng Đời & Hàng Đợi Điền Từ
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:08 (GMT+7)
// NHIỆM VỤ: Sub-Hook chuyên trách vòng đời nạp đề, hàng đợi `QueueEngine`,
//           khởi động/khôi phục StrictMode 50ms, trình chiếu câu hỏi & chuyển
//           vòng cho trò chơi Điền Từ (tách từ `useFillBlankLogic.js` đạt chuẩn
//           < 650 dòng, 1 named export, 0 export default thừa -> Knip = 0):
//           1. Điều phối `useGameQueueCoordinator (Ver 1.2)` hỗ trợ trọn 4 chế
//              độ nguồn (`card` / `ai_pure` / `bank_only` / `bank_hybrid`) kèm
//              Hot-Toggle `applyFarmQueueOptions` đổi nóng băng đạn `2` viên &
//              giãn nhịp Producer 5–10s không làm mất đạn AI đang nạp (F2).
//           2. Quản lý `Atomic roundSeq` tăng đơn điệu mỗi khi lên câu mới để
//              `useAiFarmController` giải & chuyển câu chính xác 1 lần/câu.
//           3. Khóa thép chế độ Auto-Farm AI:
//              - Tắt Phanh 9s (`clearAiWaitTimer`) & tắt Toast lặp khi Farm (F3/F12).
//              - Cấm tuyệt đối 0% rơi về `getJitFallbackFillQuestion` khi `ammo=0`
//                (F5); giữ câu hiện tại chờ đạn nền.
//              - Cold-Start Auto-Bootstrap (`pullColdStartFirstQuestion`, F14):
//                nếu lúc khởi động Farm chưa có đạn -> giữ `currentQuestion=null`
//                trên `<AiFarmColdStartScreen />` và tự kéo Viên #1 lên sân ngay
//                khoảnh khắc băng đạn có đạn.
//           4. Đóng gói `buildSessionSnapshot` (tuyệt đối không lưu `farmMode`
//              vào `fc_game_sessions` F8/F12) và đếm băng đạn trung thực (D3).
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { readAiCoreConfig } from '../../../utils/aiRuntimeUtils.js';
import {
  resolveActiveApiKey,
  getConfiguredUiCooldown
} from '../common/gameHelpers.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { buildAiFarmQueueOptions } from '../common/useAiFarmController.js';
import {
  normalizeFillBlankQuestion,
  extractCleanBaseCardsFromQueue,
  sanitizeFillBlankDeck,
  sanitizeFillBlankStatusForSave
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
 *
 * @typedef {Object} FillBlankRoundEngineDeps
 * @property {string} sourceMode
 * @property {boolean} isBankHybrid
 * @property {Record<string, any> | null} savedFillBlank
 * @property {FillBlankQuestion | null} initialRestoredQuestion
 * @property {boolean} hasRestorableActiveQuestion
 * @property {import('react').MutableRefObject<Record<string, any>>} configRef
 * @property {import('react').MutableRefObject<Array<Record<string, any>>>} enrichedCardsRef
 * @property {import('react').MutableRefObject<Array<Record<string, any>>>} deckRef
 * @property {import('react').MutableRefObject<Record<string, any> | null>} globalRetryBagRef
 * @property {import('react').MutableRefObject<Set<string>>} sessionBankServedIdsRef
 * @property {import('react').MutableRefObject<Set<string>>} sessionBankServedHashesRef
 * @property {import('react').MutableRefObject<number>} cardMaskTierCursorRef
 * @property {import('react').MutableRefObject<string[]>} historyQueueRef
 * @property {import('react').MutableRefObject<boolean>} isInitializingRef
 * @property {import('react').MutableRefObject<boolean>} isTransitioningRef
 * @property {import('react').MutableRefObject<boolean>} isGeneratingRef
 * @property {import('react').MutableRefObject<boolean>} isCurrentBlacklistedRef
 * @property {import('react').MutableRefObject<boolean>} isFarmModeRef
 * @property {import('react').MutableRefObject<boolean>} needsNextOnExitRef
 * @property {import('react').MutableRefObject<number>} roundSeqRef
 * @property {import('react').MutableRefObject<Record<string, any>>} latestStateRef
 * @property {import('react').MutableRefObject<boolean>} isMountedRef
 * @property {import('react').MutableRefObject<boolean>} hasExitedRef
 * @property {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} buildSnapshotRef
 * @property {import('react').MutableRefObject<() => void>} nextRoundRef
 * @property {(q: FillBlankQuestion | null) => void} setCurrentQuestion
 * @property {(val: string) => void} setInputBuffer
 * @property {(st: FillBlankCheckStatus) => void} setCheckStatus
 * @property {(n: number) => void} setAttempts
 * @property {(n: number) => void} setScore
 * @property {(n: number) => void} setCombo
 * @property {(n: number) => void} setPlayedCount
 * @property {(n: number) => void} setCorrectCount
 * @property {(n: number) => void} setWrongCount
 * @property {(b: boolean) => void} setIsGenerating
 * @property {(b: boolean) => void} setIsCurrentBlacklisted
 * @property {(n: number) => void} setRoundSeq
 * @property {() => boolean} isAiCooldownLocked
 * @property {(limitSec: number) => void} resetTimeLeft
 * @property {(sec: number) => void} resetElapsedTime
 * @property {import('react').MutableRefObject<number>} timeLeftRef
 * @property {import('react').MutableRefObject<number>} elapsedTimeRef
 * @property {import('react').MutableRefObject<number>} aiWaitTimeRef
 * @property {(opts?: { resetPause?: boolean }) => void} stopResultCountdown
 * @property {(sec: number) => void} startAiWaitCooldown
 * @property {() => void} clearAiWaitTimer
 * @property {() => void} cleanupTimers
 * @property {() => void} clearRetryResetTimer
 * @property {(opts?: Record<string, any>, delayMs?: number) => void} scheduleAutoSave
 * @property {(params: {
 *   rawLevel: any,
 *   safeLang?: 'en' | 'zh' | string,
 *   data: Record<string, any> | null,
 *   isRescued?: boolean,
 *   isAiGenerated?: boolean
 * }) => boolean} harvestSafe
 * @property {(msg: any, type?: string) => void} safeShowToast
 */

/**
 * Sub-Hook quản lý trọn bộ hàng đợi `QueueEngine`, vòng khởi động/khôi phục
 * StrictMode `50ms`, Cold-Start Auto-Bootstrap và chuyển vòng cho Điền Từ.
 *
 * @param {FillBlankRoundEngineDeps} deps
 */
export const useFillBlankRoundEngine = (deps) => {
  const {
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
  } = deps;

  const [aiAmmoCount, setAiAmmoCount] = useState(0);

  // ==========================================================================
  // 1. GẮN BỘ ĐIỀU PHỐI HÀNG ĐỢI `QueueEngine Ver 1.2` & ĐẾM ĐẠN TRUNG THỰC
  // ==========================================================================
  const queue = useGameQueueCoordinator({
    mode: 'single',
    strictAiOnly: sourceMode === 'ai_pure',
    isMountedRef
  });

  const {
    coordinatorRef,
    ammoCount,
    isQueueFetching,
    queueBackoffSec,
    queueFatalError,
    mountCoordinator,
    updateQueueOptions,
    maintainQueue,
    popNextValidItem,
    destroyCoordinator,
    scheduleBoot
  } = queue;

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
    [
      cardMaskTierCursorRef,
      configRef,
      deckRef,
      enrichedCardsRef,
      globalRetryBagRef,
      harvestSafe,
      historyQueueRef,
      isInitializingRef,
      safeShowToast,
      sessionBankServedHashesRef,
      sessionBankServedIdsRef
    ]
  );

  /** @type {import('react').MutableRefObject<() => Promise<FillBlankQuestion>>} */
  const fetchTaskRef = useRef(async () =>
    buildOfflineFillQuestion(null, configRef.current, true, enrichedCardsRef.current)
  );
  fetchTaskRef.current = () => fetchFillBlankTask(createFactoryContext());

  /**
   * Kiểm định phần tử rút ra từ băng đạn:
   * - `ai_pure` (bao gồm Auto-Farm AI) chỉ chấp nhận câu AI thật (`!_isRescued && isAiGenerated`).
   * - `bank_only` / `bank_hybrid` chấp nhận câu `_fromQuestionBank` từ Excel/Sheet.
   * @param {any} rawItem
   * @returns {FillBlankQuestion | null}
   */
  const validatePoppedQuestion = useCallback(
    (rawItem) => {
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
    },
    [configRef]
  );

  /**
   * Cập nhật nóng tham số QueueEngine khi Hot-Toggle bật/tắt `Auto-Farm AI`
   * (không làm mất đạn AI đang nạp trong băng, đồng thời tắt Phanh 9s & resultTimer khi bật).
   * @param {boolean} nextFarmActive
   */
  const applyFarmQueueOptions = useCallback(
    (nextFarmActive) => {
      const enable = Boolean(nextFarmActive);
      const curCfg = configRef.current;
      const strictAiOnly = curCfg.sourceMode === 'ai_pure';

      updateQueueOptions(buildAiFarmQueueOptions(enable, { strictAiOnly }));
      if (enable) {
        clearAiWaitTimer();
        stopResultCountdown({ resetPause: true });
      }
      syncHonestAiAmmoCount();
    },
    [
      clearAiWaitTimer,
      configRef,
      stopResultCountdown,
      syncHonestAiAmmoCount,
      updateQueueOptions
    ]
  );

  // ==========================================================================
  // 2. ĐÓNG GÓI SNAPSHOT RESUME (CHỐT F8 & F12: KHÔNG LƯU `farmMode` XUỐNG LS)
  // ==========================================================================
  const buildSessionSnapshot = useCallback(
    /** @param {Record<string, any>} [opts={}] @returns {Record<string, any> | null} */
    (opts = {}) => {
      // Đang chạy Auto-Farm AI: tuyệt đối không tạo rác `fc_game_sessions`
      if (isFarmModeRef.current) {
        return null;
      }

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
    [
      aiWaitTimeRef,
      configRef,
      coordinatorRef,
      deckRef,
      elapsedTimeRef,
      enrichedCardsRef,
      isFarmModeRef,
      latestStateRef,
      needsNextOnExitRef,
      timeLeftRef
    ]
  );

  buildSnapshotRef.current = buildSessionSnapshot;

  // ==========================================================================
  // 3. TRÌNH CHIẾU CÂU HỎI, CHUYỂN VÒNG & COLD-START AUTO-BOOTSTRAP (F3/F5/F14)
  // ==========================================================================
  const presentQuestion = useCallback(
    /**
     * @param {any} rawQuestion
     * @param {{ showStartToast?: boolean }} [opts={}]
     * @returns {boolean}
     */
    (rawQuestion, { showStartToast = false } = {}) => {
      if (!isMountedRef.current || hasExitedRef.current) return false;

      const curCfg = configRef.current;
      const isFarmNow = Boolean(
        isFarmModeRef.current && curCfg.sourceMode === 'ai_pure'
      );

      const normalized = normalizeFillBlankQuestion(
        rawQuestion,
        rawQuestion?.origin || null,
        curCfg.safeLang
      );

      // Chốt F5: Tuyệt đối 0% rơi về Fallback 2 Tầng khi đang Auto-Farm AI
      if (isFarmNow) {
        if (!normalized || normalized._isRescued || normalized.isAiGenerated === false) {
          return false;
        }
      }

      const prepared =
        normalized || getJitFallbackFillQuestion(createFactoryContext());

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

      // Tăng Atomic `roundSeq` đơn điệu mỗi câu mới cho Máy Trạng thái Farm
      const nextSeq = (Number(roundSeqRef.current) || 0) + 1;
      roundSeqRef.current = nextSeq;
      setRoundSeq(nextSeq);

      resetTimeLeft(Number(curCfg.effectiveTimeLimit) || 30);

      // Chốt F3: Tắt Phanh AI 9s khi đang Auto-Farm (nhịp do Producer + Consumer 5-10s giữ)
      if (isFarmNow) {
        clearAiWaitTimer();
      } else {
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
      }

      if (showStartToast && !prepared._isRescued && !isFarmNow) {
        safeShowToast('Hoàn tất! Bắt đầu trò chơi.', 'success');
      }

      syncHonestAiAmmoCount();
      if (!isFarmNow) {
        scheduleAutoSave({}, 150);
      }
      return true;
    },
    [
      clearAiWaitTimer,
      clearRetryResetTimer,
      configRef,
      createFactoryContext,
      hasExitedRef,
      isCurrentBlacklistedRef,
      isFarmModeRef,
      isGeneratingRef,
      isInitializingRef,
      isMountedRef,
      latestStateRef,
      needsNextOnExitRef,
      resetTimeLeft,
      roundSeqRef,
      safeShowToast,
      scheduleAutoSave,
      setAttempts,
      setCheckStatus,
      setCurrentQuestion,
      setInputBuffer,
      setIsCurrentBlacklisted,
      setIsGenerating,
      setRoundSeq,
      startAiWaitCooldown,
      stopResultCountdown,
      syncHonestAiAmmoCount
    ]
  );

  /**
   * Chuyển sang câu kế tiếp:
   * - Khi đang Auto-Farm AI: CHỈ chuyển khi băng đạn có viên AI hợp lệ (`ammo > 0`);
   *   nếu trống giữ nguyên câu hiện tại & kích `maintainQueue` nền (0% Fallback).
   * - Khi chơi tay: bảo toàn 100% Phanh `Option A` và Cứu hộ 2 Tầng khi `ammo === 0`.
   */
  const nextRound = useCallback(async () => {
    const curCfg = configRef.current;
    const isFarmNow = Boolean(
      isFarmModeRef.current && curCfg.sourceMode === 'ai_pure'
    );

    if (
      (!isFarmNow && isAiCooldownLocked()) ||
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
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isOfflineFastTrack =
        curCfg.sourceMode === 'bank_only' ||
        (curCfg.sourceMode === 'card' && (!curCfg.effectiveAiMode || !hasKey));
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;

      // Nhánh Auto-Farm AI (F5): chỉ chuyển khi băng đạn có đạn AI thật
      if (isFarmNow) {
        const readyFarmItem = popNextValidItem(validatePoppedQuestion, {
          timeoutMs,
          isOfflineFastTrack: false,
          autoMaintain: true
        });
        if (readyFarmItem && isMountedRef.current && !hasExitedRef.current) {
          const nextPlayed = (Number(latestStateRef.current.playedCount) || 0) + 1;
          latestStateRef.current.playedCount = nextPlayed;
          setPlayedCount(nextPlayed);
          presentQuestion(readyFarmItem);
        } else {
          // Băng đạn rỗng -> kích nạp nền, tuyệt đối không gọi Fallback
          maintainQueue({
            isInitial: false,
            timeoutMs,
            isOfflineFastTrack: false
          })
            .then(() => syncHonestAiAmmoCount())
            .catch(() => {});
        }
        return;
      }

      // Nhánh Chơi tay bình thường (bảo toàn 100% Ver 1.6)
      const nextPlayed = (Number(latestStateRef.current.playedCount) || 0) + 1;
      latestStateRef.current.playedCount = nextPlayed;
      setPlayedCount(nextPlayed);

      const readyItem = popNextValidItem(validatePoppedQuestion, {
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

      const poppedAfterWait = popNextValidItem(validatePoppedQuestion, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (isMountedRef.current && !hasExitedRef.current) {
        if (!poppedAfterWait && isFarmModeRef.current) {
          isGeneratingRef.current = false;
          setIsGenerating(false);
          return;
        }
        presentQuestion(poppedAfterWait);
      }
    } finally {
      isTransitioningRef.current = false;
    }
  }, [
    clearRetryResetTimer,
    configRef,
    hasExitedRef,
    isAiCooldownLocked,
    isFarmModeRef,
    isGeneratingRef,
    isMountedRef,
    isTransitioningRef,
    latestStateRef,
    maintainQueue,
    popNextValidItem,
    presentQuestion,
    setIsGenerating,
    setPlayedCount,
    stopResultCountdown,
    syncHonestAiAmmoCount,
    validatePoppedQuestion
  ]);

  nextRoundRef.current = () => {
    nextRound();
  };

  /**
   * Chốt F14 (Cold-Start Auto-Bootstrap): Khi đang Farm ở màn chờ chưa có câu #1,
   * ngay lúc băng đạn vừa đúc xong Viên #1 thì rút lên màn chơi tức thì (0% Fallback).
   * @returns {boolean}
   */
  const pullColdStartFirstQuestion = useCallback(() => {
    if (
      !isMountedRef.current ||
      hasExitedRef.current ||
      isTransitioningRef.current ||
      latestStateRef.current.currentQuestion
    ) {
      return false;
    }

    isTransitioningRef.current = true;
    try {
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;
      const firstItem = popNextValidItem(validatePoppedQuestion, {
        timeoutMs,
        isOfflineFastTrack: false,
        autoMaintain: true
      });
      if (firstItem) {
        return presentQuestion(firstItem, { showStartToast: false });
      }
      return false;
    } finally {
      isTransitioningRef.current = false;
    }
  }, [
    hasExitedRef,
    isMountedRef,
    isTransitioningRef,
    latestStateRef,
    popNextValidItem,
    presentQuestion,
    validatePoppedQuestion
  ]);

  // ==========================================================================
  // 4. VÒNG ĐỜI KHỞI ĐỘNG / KHÔI PHỤC (CHUẨN REACT 18 STRICTMODE 50ms)
  // ==========================================================================
  useEffect(() => {
    const cancelBoot = scheduleBoot(async (isCancelled) => {
      if (isCancelled() || hasExitedRef.current) return;

      const curCfg = configRef.current;
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isCardMode = curCfg.sourceMode === 'card';
      const isPureAi = curCfg.sourceMode === 'ai_pure';
      const isFarmAtBoot = Boolean(isPureAi && isFarmModeRef.current);
      const isOfflineFastTrack =
        curCfg.sourceMode === 'bank_only' ||
        (isCardMode && (!curCfg.effectiveAiMode || !hasKey));
      const { maxAmmo, loadingTime } = readAiCoreConfig({
        defaultMaxAmmo: 4,
        defaultLoadingTime: 22
      });
      const timeoutMs = loadingTime * 1000;

      // Trường hợp 1: Resume phiên chơi đã lưu (luôn chơi tay, không bao giờ tự chạy Farm F8)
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

      // Trường hợp 2: Bắt đầu ván mới hoàn toàn (hỗ trợ cả Chơi tay lẫn Auto-Farm AI)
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

      const mountOpts = isFarmAtBoot
        ? buildAiFarmQueueOptions(true, { strictAiOnly: true })
        : { strictAiOnly: isPureAi };

      mountCoordinator(() => fetchTaskRef.current(), maxAmmo, mountOpts);

      await maintainQueue({ isInitial: true, timeoutMs, isOfflineFastTrack });
      if (isCancelled() || hasExitedRef.current) return;

      const firstData = popNextValidItem(validatePoppedQuestion, {
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!isCancelled() && !hasExitedRef.current) {
        if (isFarmModeRef.current && !firstData) {
          // Chốt F14: Cold-Start chưa có đạn -> mở màn chờ Farm (0% Fallback), chờ Bootstrap tự kéo
          isInitializingRef.current = false;
          isGeneratingRef.current = false;
          setIsGenerating(false);
          syncHonestAiAmmoCount();
          return;
        }
        presentQuestion(firstData, { showStartToast: !isFarmModeRef.current });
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

  return {
    coordinatorRef,
    ammoCount,
    aiAmmoCount,
    isQueueFetching,
    queueBackoffSec,
    queueFatalError,
    syncHonestAiAmmoCount,
    applyFarmQueueOptions,
    presentQuestion,
    nextRound,
    pullColdStartFirstQuestion,
    destroyCoordinator
  };
};