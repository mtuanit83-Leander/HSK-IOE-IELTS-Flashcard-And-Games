// ============================================================================
// FILE: src/features/games/fillblank/useFillBlankInteractions.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Sub-Hook Tương tác & Chấm điểm
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 07:10 (GMT+7)
// NHIỆM VỤ: Sub-Hook chuyên trách toàn bộ tương tác người chơi & BOT Auto-Farm
//           AI cho trò chơi Điền Từ (tách từ `useFillBlankLogic.js` đạt chuẩn
//           < 650 dòng, 1/1 named export, 0 export default thừa -> Knip = 0):
//           1. `handleAutoSolveForFarm()`: Tự điền đáp án ĐÚNG 100% qua
//              `resolveFillBlankFarmAnswer` cho BOT Auto-Farm AI, đồng thời
//              cô lập tuyệt đối các tác dụng phụ:
//              - Chốt F1: KHÔNG gọi `CrossGameAdapter.markPlayed` (100% câu AI
//                vừa Farm giữ nguyên `playCount = 0` "Mới tinh").
//              - Chốt F4: KHÔNG gọi `scheduleNextCountdown` (nhường nhịp chuyển
//                câu ngẫu nhiên 5–10s cho `useAiFarmController`).
//              - Chốt F12: KHÔNG ghi `fc_game_sessions`, KHÔNG chạm `RetryBag`
//                / Sổ tay Lỗi sai và KHÔNG spam Toast 'Chính xác!'.
//           2. Bảo toàn 100% luồng chơi tay: chấm chặt dấu nháy đơn `'` +
//              Pinyin 1-1 (`evaluateFillBlankAnswer`), luật `2/2/1` (Địa Ngục),
//              `markPlayed` đúng 1 lần tại Consumer (`_bankPlayedMarked`),
//              `handleBlacklistCurrentQuestion` ("Xóa & Cấm" + dọn `RetryBag`),
//              `handleSkip`, `handleTimeout`, `toggleResultPause`, thoát/kết
//              thúc an toàn (xả cứng IndexedDB & miễn phạt thoát ngang khi Farm).
// ============================================================================

import { useCallback } from 'react';
import { InstantDedupLedger } from '../../../engines/bank/instantDedupLedger.js';
import { CrossGameAdapter } from '../../../engines/bank/crossGameAdapter.js';
import {
  evaluateFillBlankAnswer,
  resolveFillBlankFarmAnswer,
  buildFillBlankRetryPayload,
  buildFillBlankMistakeCard,
  resolveFinalStatsOverride
} from './fillBlankUtils.js';

/**
 * @typedef {import('./fillBlankUtils.js').FillBlankQuestion} FillBlankQuestion
 * @typedef {import('./fillBlankUtils.js').FillBlankCheckStatus} FillBlankCheckStatus
 *
 * @typedef {Object} FillBlankInteractionsDeps
 * @property {import('react').MutableRefObject<Record<string, any>>} configRef
 * @property {import('react').MutableRefObject<Record<string, any>>} callbacksRef
 * @property {import('react').MutableRefObject<Set<string>>} sessionBankServedIdsRef
 * @property {import('react').MutableRefObject<Set<string>>} sessionBankServedHashesRef
 * @property {import('react').MutableRefObject<boolean>} isGeneratingRef
 * @property {import('react').MutableRefObject<boolean>} isPausedRef
 * @property {import('react').MutableRefObject<boolean>} isCurrentBlacklistedRef
 * @property {import('react').MutableRefObject<boolean>} isFarmModeRef
 * @property {import('react').MutableRefObject<Record<string, any>>} latestStateRef
 * @property {import('react').MutableRefObject<boolean>} isMountedRef
 * @property {import('react').MutableRefObject<boolean>} hasExitedRef
 * @property {import('react').MutableRefObject<ReturnType<typeof setTimeout> | null>} retryResetTimerRef
 * @property {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} buildSnapshotRef
 * @property {import('react').MutableRefObject<() => void>} nextRoundRef
 * @property {import('react').MutableRefObject<() => void>} handleTimeoutRef
 * @property {import('react').MutableRefObject<() => void>} flushFarmNowRef
 * @property {import('react').MutableRefObject<number>} elapsedTimeRef
 * @property {import('react').MutableRefObject<number>} aiWaitTimeRef
 * @property {import('react').MutableRefObject<number>} aiCooldownUntilRef
 * @property {(val: string) => void} setInputBuffer
 * @property {import('react').Dispatch<import('react').SetStateAction<FillBlankCheckStatus>>} setCheckStatus
 * @property {(n: number) => void} setAttempts
 * @property {(n: number) => void} setScore
 * @property {(n: number) => void} setCombo
 * @property {(n: number) => void} setCorrectCount
 * @property {(n: number) => void} setWrongCount
 * @property {(b: boolean) => void} setIsCurrentBlacklisted
 * @property {() => boolean} isAiCooldownLocked
 * @property {(gameType: string, payload: any) => void} safeAddToRetryBag
 * @property {(msg: any, type?: string) => void} safeShowToast
 * @property {() => void} clearRetryResetTimer
 * @property {(onDone: () => void, opts?: { durationSec?: number }) => void} startResultCountdown
 * @property {(onResumeDone?: () => void) => void} rawToggleResultPause
 * @property {() => void} cleanupTimers
 * @property {() => void} markExited
 * @property {() => void} persistNow
 * @property {(opts?: Record<string, any>, delayMs?: number) => void} scheduleAutoSave
 * @property {() => void} cancelScheduledAutoSave
 * @property {(reason?: string) => { penalized: boolean }} applyExitPenalty
 * @property {(opts?: { silent?: boolean }) => void} destroyCoordinator
 */

/**
 * Sub-Hook quản lý trọn bộ tương tác chấm điểm, BOT Auto-Farm AI, đánh dấu
 * LRP `markPlayed`, nút "Xóa & Cấm" Blacklist và vòng đời thoát/kết thúc Điền Từ.
 *
 * @param {FillBlankInteractionsDeps} deps
 */
export const useFillBlankInteractions = (deps) => {
  const {
    configRef,
    callbacksRef,
    sessionBankServedIdsRef,
    sessionBankServedHashesRef,
    isGeneratingRef,
    isPausedRef,
    isCurrentBlacklistedRef,
    isFarmModeRef,
    latestStateRef,
    isMountedRef,
    hasExitedRef,
    retryResetTimerRef,
    buildSnapshotRef,
    nextRoundRef,
    handleTimeoutRef,
    flushFarmNowRef,
    elapsedTimeRef,
    aiWaitTimeRef,
    aiCooldownUntilRef,
    setInputBuffer,
    setCheckStatus,
    setAttempts,
    setScore,
    setCombo,
    setCorrectCount,
    setWrongCount,
    setIsCurrentBlacklisted,
    isAiCooldownLocked,
    safeAddToRetryBag,
    safeShowToast,
    clearRetryResetTimer,
    startResultCountdown,
    rawToggleResultPause,
    cleanupTimers,
    markExited,
    persistNow,
    scheduleAutoSave,
    cancelScheduledAutoSave,
    applyExitPenalty,
    destroyCoordinator
  } = deps;

  // ==========================================================================
  // 1. TÚI NHÁP, SỔ LỖI SAI, MARK PLAYED (F1) & XÓA-CẤM BLACKLIST (D2/D12)
  // ==========================================================================
  const localPushToRetryBag = useCallback(
    /** @param {FillBlankQuestion | Record<string, any> | null} questionData */
    (questionData) => {
      if (
        isFarmModeRef.current ||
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
    [isCurrentBlacklistedRef, isFarmModeRef, safeAddToRetryBag]
  );

  const localRemoveFromRetryBag = useCallback(
    /** @param {string} termToCheck @param {boolean} [bypassFarmGuard=false] */
    (termToCheck, bypassFarmGuard = false) => {
      if (isFarmModeRef.current && !bypassFarmGuard) return;
      const removeFn = callbacksRef.current?.removeFromRetryBag;
      const cleanTerm = String(termToCheck || '').trim();
      if (typeof removeFn !== 'function' || !cleanTerm) return;
      try {
        removeFn('fillblank', cleanTerm);
      } catch (err) {
        console.warn('[useFillBlankInteractions] removeFromRetryBag warning:', err);
      }
    },
    [callbacksRef, isFarmModeRef]
  );

  const logMistake = useCallback(
    /** @param {FillBlankQuestion | Record<string, any> | null} question */
    (question) => {
      if (isFarmModeRef.current) return;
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
        console.warn('[useFillBlankInteractions] onLogWrong warning:', err);
      }
    },
    [callbacksRef, configRef, isFarmModeRef]
  );

  /**
   * Đánh dấu câu hỏi đã chơi xong đúng 1 lần tại Consumer (Chốt F1: TẮT 100% khi
   * đang Auto-Farm AI để toàn bộ câu vừa đúc luôn giữ trạng thái `playCount = 0`).
   * @param {FillBlankQuestion | Record<string, any> | null} question
   */
  const markCurrentQuestionPlayedOnce = useCallback(
    (question) => {
      if (
        isFarmModeRef.current ||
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
        console.warn(
          '[useFillBlankInteractions] CrossGameAdapter.markPlayed warning:',
          err
        );
      }
    },
    [configRef, isFarmModeRef]
  );

  /**
   * Xóa câu hỏi hiện tại khỏi Thư viện Đề & ghi Sổ Đen Blacklist vĩnh viễn,
   * đồng thời dọn sạch khỏi `RetryBag` chống hồi sinh 30% (D2/D12).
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
      console.warn('[useFillBlankInteractions] removeAndBlacklist warning:', err);
    }

    if (!removed && curQ._bankExactHash) {
      try {
        InstantDedupLedger.addToBlacklist(
          targetLang,
          curQ._bankExactHash,
          'user_deleted_in_game'
        );
      } catch (err) {
        console.warn('[useFillBlankInteractions] addToBlacklist warning:', err);
      }
    }

    // Bypass farm guard để chắc chắn câu bị người dùng xóa & cấm không hồi sinh từ RetryBag
    if (curQ.origin?.term) localRemoveFromRetryBag(curQ.origin.term, true);
    if (curQ.targetWord) localRemoveFromRetryBag(curQ.targetWord, true);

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
  }, [
    configRef,
    isCurrentBlacklistedRef,
    latestStateRef,
    localRemoveFromRetryBag,
    safeShowToast,
    sessionBankServedHashesRef,
    sessionBankServedIdsRef,
    setIsCurrentBlacklisted
  ]);

  // ==========================================================================
  // 2. ĐẾM NGƯỢC CHUYỂN CÂU (TẮT KHI FARM F4) & TỰ GIẢI ĐÚNG 100% CHO BOT
  // ==========================================================================
  const scheduleNextCountdown = useCallback(
    /** @param {number} defaultDelaySec */
    (defaultDelaySec) => {
      if (isFarmModeRef.current || !isMountedRef.current || hasExitedRef.current) {
        return;
      }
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
    [
      aiCooldownUntilRef,
      aiWaitTimeRef,
      hasExitedRef,
      isFarmModeRef,
      isMountedRef,
      nextRoundRef,
      startResultCountdown
    ]
  );

  /**
   * Hành động tự giải ĐÚNG 100% dành riêng cho BOT `Auto-Farm AI`:
   * - Điền trực tiếp `targetWord` hợp lệ, chốt trạng thái `'correct'` để người
   *   dùng nhìn thấy tiến trình chạy thật trên giao diện.
   * - Cô lập tuyệt đối: 0 `markPlayed` (giữ Mới tinh), 0 `RetryBag`, 0 `onLogWrong`,
   *   0 `persistNow`, 0 `scheduleNextCountdown`, 0 spam Toast.
   * @returns {boolean}
   */
  const handleAutoSolveForFarm = useCallback(() => {
    if (
      !isFarmModeRef.current ||
      !isMountedRef.current ||
      hasExitedRef.current ||
      isGeneratingRef.current ||
      isPausedRef.current
    ) {
      return false;
    }

    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (!curQ || (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')) {
      return false;
    }

    const farmAnswer = resolveFillBlankFarmAnswer(curQ);
    if (!farmAnswer) return false;

    clearRetryResetTimer();

    const curCfg = configRef.current;
    const curCombo = Math.max(1, Number(cur.combo) || 1);
    const curScore = Number(cur.score) || 0;
    const nextCorrect = (Number(cur.correctCount) || 0) + 1;
    const scoreMultiplier = curCfg.isHellMode ? 3 : 1;
    const nextScore = curScore + 15 * curCombo * scoreMultiplier;
    const nextCombo = curCombo + 1;

    cur.inputBuffer = farmAnswer;
    cur.checkStatus = 'correct';
    cur.correctCount = nextCorrect;
    cur.score = nextScore;
    cur.combo = nextCombo;

    setInputBuffer(farmAnswer);
    setCheckStatus('correct');
    setCorrectCount(nextCorrect);
    setScore(nextScore);
    setCombo(nextCombo);

    return true;
  }, [
    clearRetryResetTimer,
    configRef,
    hasExitedRef,
    isFarmModeRef,
    isGeneratingRef,
    isMountedRef,
    isPausedRef,
    latestStateRef,
    setCheckStatus,
    setCombo,
    setCorrectCount,
    setInputBuffer,
    setScore
  ]);

  // ==========================================================================
  // 3. CHẤM ĐIỂM CHƠI TAY (2/2/1 + DẤU NHÁY ĐƠN + PINYIN 1-1), BỎ QUA & HẾT GIỜ
  // ==========================================================================
  const settleQuestionAsWrong = useCallback(
    /** @param {string} toastMsg */
    (toastMsg) => {
      const cur = latestStateRef.current;
      const curQ = cur?.currentQuestion;
      if (!curQ) return;

      const curCfg = configRef.current;
      const isFarmNow = Boolean(isFarmModeRef.current);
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

      if (!isFarmNow) {
        safeShowToast(toastMsg, 'error');
        logMistake(curQ);
        persistNow();
        scheduleNextCountdown(5);
      }
    },
    [
      clearRetryResetTimer,
      configRef,
      isFarmModeRef,
      latestStateRef,
      localPushToRetryBag,
      logMistake,
      markCurrentQuestionPlayedOnce,
      persistNow,
      safeShowToast,
      scheduleNextCountdown,
      setAttempts,
      setCheckStatus,
      setCombo,
      setWrongCount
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
    const isFarmNow = Boolean(isFarmModeRef.current);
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

      if (!isFarmNow) {
        safeShowToast(
          curCfg.isHellMode ? 'Xuất sắc! (Địa ngục x3)' : 'Chính xác!',
          'success'
        );
        persistNow();
        scheduleNextCountdown(5);
      }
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
    if (!isFarmNow) {
      scheduleAutoSave({}, 150);
    }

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
    configRef,
    hasExitedRef,
    isFarmModeRef,
    isGeneratingRef,
    isMountedRef,
    isPausedRef,
    latestStateRef,
    localRemoveFromRetryBag,
    markCurrentQuestionPlayedOnce,
    persistNow,
    retryResetTimerRef,
    safeShowToast,
    scheduleAutoSave,
    scheduleNextCountdown,
    setAttempts,
    setCheckStatus,
    setCombo,
    setCorrectCount,
    setInputBuffer,
    setScore,
    settleQuestionAsWrong
  ]);

  const handleSkip = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      (!isFarmModeRef.current && isAiCooldownLocked()) ||
      !cur?.currentQuestion ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      (cur.checkStatus !== 'idle' && cur.checkStatus !== 'wrong_retry')
    ) {
      return;
    }
    settleQuestionAsWrong('Đã bỏ qua!');
  }, [
    hasExitedRef,
    isAiCooldownLocked,
    isFarmModeRef,
    isGeneratingRef,
    isPausedRef,
    latestStateRef,
    settleQuestionAsWrong
  ]);

  const handleTimeout = useCallback(() => {
    const cur = latestStateRef.current;
    if (
      isFarmModeRef.current ||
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
  }, [
    hasExitedRef,
    isFarmModeRef,
    isGeneratingRef,
    isMountedRef,
    isPausedRef,
    latestStateRef,
    settleQuestionAsWrong
  ]);

  handleTimeoutRef.current = handleTimeout;

  // ==========================================================================
  // 4. TẠM DỪNG KẾT QUẢ, QUAY LẠI & KẾT THÚC (XẢ CỨNG INDEXEDDB KHI FARM)
  // ==========================================================================
  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (!isAiCooldownLocked() && (st === 'correct' || st === 'wrong')) {
        nextRoundRef.current();
      }
    });
  }, [isAiCooldownLocked, latestStateRef, nextRoundRef, rawToggleResultPause]);

  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    markExited();
    cancelScheduledAutoSave();
    clearRetryResetTimer();
    cleanupTimers();

    const wasFarmMode = Boolean(isFarmModeRef.current);
    if (wasFarmMode) {
      // Chốt F9 & F12: Xả cứng Kho Đề xuống IndexedDB, miễn phạt thoát ngang & không lưu Resume giả
      if (typeof flushFarmNowRef.current === 'function') {
        flushFarmNowRef.current();
      }
      destroyCoordinator({ silent: true });
      const onBackFn = callbacksRef.current?.onBack;
      if (typeof onBackFn === 'function') {
        onBackFn(null);
      }
      return;
    }

    const { penalized } = applyExitPenalty('early_exit');
    if (penalized) {
      safeShowToast('Thoát ngang bị tính 1 lỗi sai!', 'warning');
    }

    const snapshot = buildSnapshotRef.current({ penalizedOnExit: penalized });
    destroyCoordinator({ silent: true });

    const onBackFn = callbacksRef.current?.onBack;
    if (typeof onBackFn === 'function') {
      onBackFn(snapshot);
    }
  }, [
    applyExitPenalty,
    buildSnapshotRef,
    callbacksRef,
    cancelScheduledAutoSave,
    cleanupTimers,
    clearRetryResetTimer,
    destroyCoordinator,
    flushFarmNowRef,
    hasExitedRef,
    isFarmModeRef,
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

      if (isFarmModeRef.current && typeof flushFarmNowRef.current === 'function') {
        flushFarmNowRef.current();
      }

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
      callbacksRef,
      cancelScheduledAutoSave,
      cleanupTimers,
      clearRetryResetTimer,
      destroyCoordinator,
      elapsedTimeRef,
      flushFarmNowRef,
      hasExitedRef,
      isFarmModeRef,
      latestStateRef,
      markExited
    ]
  );

  return {
    handleBlacklistCurrentQuestion,
    handleAutoSolveForFarm,
    checkAnswer,
    handleSkip,
    toggleResultPause,
    handleSaveAndBack,
    handleEndGameInternal
  };
};