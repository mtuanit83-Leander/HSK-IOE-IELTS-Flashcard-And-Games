// ============================================================================
// FILE 72c/154: src/features/games/reading/useReadingLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Reading) — Đợt 4C-3 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:35 (GMT+7)
// NHIỆM VỤ: Sub-Hook điều khiển toàn bộ vòng đời trò chơi Thám Tử Đọc Hiểu
//           (Reading Comprehension — Tổ kén: 1/1 named export, 0 export
//           default thừa, 0/0/0 Radar, 0 lỗi tsc, 0 cảnh báo Knip):
//           1. Lắp ráp trọn vẹn Bộ 3 Hook Lõi Sóng 4A:
//              - `useMiniGameSession`: vòng đời StrictMode (`isMountedRef` /
//                `hasExitedRef`), Auto-Save định kỳ 5s + `persistNow()` 0ms
//                ngay khi chốt câu (Chốt #3) và `harvestSafe` 2 tham số 12 cột.
//              - `useGameQueueCoordinator` (`maxAmmo: 1` + `scheduleBoot(50)`):
//                xóa polling `setInterval(500)`, đếm trung thực `queueLength`
//                chỉ tính Tổ kén AI thật qua `useEffect([queue.ammoCount])` (#10).
//              - `useGameTimer` (`trackElapsed: true`, `stepMs: 1000`, `isPaused`,
//                **`isAiPowered: Boolean(isLastSubQuestion)`** — Vá Chốt #9:
//                chỉ chờ Phanh AI ở câu cuối của Tổ kén, câu 1..N-1 tự chuyển
//                mượt mà!), tắt Phanh AI 0s khi Offline / `_isRescued` (#4).
//           2. Khóa chặt 6 chốt bảo vệ phiên & dữ liệu:
//              - `buildReadingRetryPayload` gắn khóa `term` top-level đồng nhất
//                ở cả 4 cổng (`handleFailure`, `handlePassageTimeUp`,
//                `handleSaveAndBack`, `beforeunload` — Chốt #7).
//              - `beforeunload` chuyên biệt thu hồi Tổ kén & chống Ghost Resume
//                khi đang Loading hoặc đã kết thúc (Chốt #11).
//              - `resolveInitialReadingResumePlan` chống cày điểm & vá `timeLeft = 0`
//                khi Resume (Chốt #12).
//              - `handleEndGameInternal` dọn sạch tài nguyên & lọc `SyntheticEvent`
//                qua `resolveFinalStatsOverride` (Chốt #8).
//              - Chú thích `@type {() => ReadingCheckStatus}` diệt lỗi narrowing
//                `checkJs` và trả đủ 34 thuộc tính khớp `ReadingPlayScreen`.
// ============================================================================

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Utils } from '../../../utils/helpers.js';
import { resolveActiveApiKey } from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  toSafeLang,
  normalizeNfcKey,
  readSafeMockDelay,
  readSafeAiTimings,
  resolveReadingConfig,
  resolveInitialReadingResumePlan,
  evaluateReadingFillAnswer,
  buildReadingRetryPayload,
  buildReadingMistakeCard,
  resolveFinalStatsOverride
} from './readingUtils.js';
import {
  buildEmergencyReadingCocoon,
  fetchReadingCocoonTask
} from './readingTaskFactory.js';

/**
 * @typedef {import('./readingUtils.js').ReadingCheckStatus} ReadingCheckStatus
 * @typedef {import('./readingUtils.js').ReadingCocoon} ReadingCocoon
 * @typedef {import('./readingUtils.js').ReadingSubQuestion} ReadingSubQuestion
 * @typedef {import('./readingUtils.js').ResolvedReadingConfig} ResolvedReadingConfig
 */

/**
 * Sub-Hook quản lý toàn bộ trạng thái, đồng hồ, hàng đợi Tổ kén & tương tác
 * cho trò chơi Thám Tử Đọc Hiểu (`ReadingGame`).
 *
 * @param {{
 *   config?: Record<string, any>,
 *   lang?: string,
 *   level?: any,
 *   currentLevel?: any,
 *   topic?: any,
 *   currentTopic?: any,
 *   apiKey?: string,
 *   isPaused?: boolean,
 *   onBack?: (sessionData?: any) => void,
 *   onEndGame?: (stats: { correct: number, score?: number, time?: number, wrong: number }) => void,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onSaveToNotebook?: (payload: any) => void,
 *   onBookmark?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   showToast?: (msg: any, type?: string) => void,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   globalRetryBag?: Record<string, any> | null,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, key: string, item?: any) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void
 * }} [params={}]
 */
export const useReadingLogic = ({
  config = undefined,
  lang = 'en',
  level = undefined,
  currentLevel = undefined,
  topic = undefined,
  currentTopic = undefined,
  apiKey = '',
  isPaused = false,
  onBack = undefined,
  onEndGame = undefined,
  onFinish = undefined,
  onAutoSave = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onSaveToNotebook = undefined,
  onBookmark = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  showToast = undefined,
  onLogWrong = undefined,
  globalRetryBag = /** @type {Record<string, any> | null} */ (null),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined,
  onSaveToHarvest = undefined
} = {}) => {
  const { initWait: configuredInitWait, uiCooldown: configuredCooldown } =
    useMemo(() => readSafeAiTimings(), []);

  // Hợp nhất cấu hình ưu tiên `savedState.config` + Array Armor (Chốt #4 & #12)
  /** @type {ResolvedReadingConfig} */
  const resolvedConfig = useMemo(
    () =>
      resolveReadingConfig({
        savedState,
        config,
        lang,
        level,
        currentLevel,
        topic,
        currentTopic
      }),
    [savedState, config, lang, level, currentLevel, topic, currentTopic]
  );

  // Phục hồi an toàn phiên đang dở + Chống cày điểm + Vá `timeLeft === 0` (Chốt #12)
  const initialResumePlan = useMemo(
    () => resolveInitialReadingResumePlan(savedState, resolvedConfig.timeLimit),
    [savedState, resolvedConfig.timeLimit]
  );

  const hasSavedPassage = initialResumePlan.hasSavedPassage;
  const saveNotebookFn = onSaveToNotebook || onBookmark;

  // ==========================================================================
  // 1. STATE CHÍNH CỦA TỔ KÉN, CÂU HỎI CON & THỐNG KÊ
  // ==========================================================================
  const [passageData, setPassageData] = useState(
    /** @type {() => ReadingCocoon | null} */ (() => initialResumePlan.passageData)
  );
  const [subIndex, setSubIndex] = useState(() => initialResumePlan.subIndex);

  const [inputBuffer, setInputBuffer] = useState('');
  const [selectedOptionIndex, setSelectedOptionIndex] = useState(
    /** @type {number | null} */ (null)
  );
  // Gắn kiểu tường minh ReadingCheckStatus chống TS narrowing (Zero Patch Round)
  const [checkStatus, setCheckStatus] = useState(
    /** @type {() => ReadingCheckStatus} */ (() => 'idle')
  );
  const [attempts, setAttempts] = useState(0);

  const [score, setScore] = useState(() => Math.max(0, Number(savedState?.score) || 0));
  const [combo, setCombo] = useState(() =>
    Math.max(1, Number(savedState?.readingState?.combo) || 1)
  );
  const [playedCount, setPlayedCount] = useState(() => initialResumePlan.playedCount);
  const [correctCount, setCorrectCount] = useState(() =>
    Math.max(0, Number(savedState?.readingState?.correctCount) || 0)
  );
  const [wrongCount, setWrongCount] = useState(() =>
    Math.max(0, Number(savedState?.readingState?.wrongCount) || 0)
  );
  const [isFinished, setIsFinished] = useState(false);

  const [isGenerating, setIsGenerating] = useState(() => !hasSavedPassage);
  const [aiCountdown, setAiCountdown] = useState(() =>
    !hasSavedPassage ? configuredInitWait : 0
  );
  const [queueLength, setQueueLength] = useState(0);

  // Trích xuất câu hỏi con hiện tại từ Tổ kén
  /** @type {ReadingSubQuestion | null} */
  const currentSubQuestion = useMemo(() => {
    return passageData && Array.isArray(passageData.questions)
      ? passageData.questions[subIndex] || null
      : null;
  }, [passageData, subIndex]);

  const totalSubQuestions = useMemo(() => {
    return passageData && Array.isArray(passageData.questions)
      ? passageData.questions.length
      : 0;
  }, [passageData]);

  const isLastSubQuestion =
    totalSubQuestions > 0 && subIndex >= totalSubQuestions - 1;

  // Kiểm tra trạng thái đã lưu Sổ tay O(1) chuẩn Unicode NFC (hỗ trợ cả MCQ/FillBlank lẫn TFNG)
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      for (let i = 0; i < notebook.length; i += 1) {
        const key = normalizeNfcKey(notebook[i]?.term);
        if (key) set.add(key);
      }
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    if (!currentSubQuestion || notebookKeySet.size === 0) return false;
    const isTfng = currentSubQuestion.type === 'tfng';
    const primaryTarget = normalizeNfcKey(currentSubQuestion.correctAnswer);
    const tfngTarget = isTfng
      ? normalizeNfcKey(
          `[TFNG] ${currentSubQuestion.questionText || ''} (${
            currentSubQuestion.correctAnswer || ''
          })`
        )
      : '';
    return Boolean(
      (primaryTarget && notebookKeySet.has(primaryTarget)) ||
        (tfngTarget && notebookKeySet.has(tfngTarget))
    );
  }, [currentSubQuestion, notebookKeySet]);

  // ==========================================================================
  // 2. REFS ĐỒNG BỘ 0ms (CHỐNG STALE CLOSURE & BẢO VỆ VÒNG ĐỜI STRICTMODE)
  // ==========================================================================
  const isSubmittingRef = useRef(false);
  const timeUpHandledRef = useRef(false);
  const typeInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const seenSignaturesRef = useRef(/** @type {Set<string>} */ (new Set()));
  const historyRef = useRef(/** @type {string[]} */ ([]));
  const timeoutIdsRef = useRef(
    /** @type {ReturnType<typeof setTimeout>[]} */ ([])
  );

  const configRef = useRef(/** @type {ResolvedReadingConfig} */ (resolvedConfig));
  configRef.current = resolvedConfig;

  const apiKeyRef = useRef(apiKey || '');
  apiKeyRef.current = apiKey || '';

  const retryBagRef = useRef(globalRetryBag);
  retryBagRef.current = globalRetryBag;

  const removeRetryRef = useRef(removeFromRetryBag);
  removeRetryRef.current = removeFromRetryBag;

  const addRetryRef = useRef(addToRetryBag);
  addRetryRef.current = addToRetryBag;

  const onLogWrongRef = useRef(onLogWrong);
  onLogWrongRef.current = onLogWrong;

  const toastRef = useRef(showToast);
  toastRef.current = showToast;

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const onEndGameRef = useRef(onEndGame);
  onEndGameRef.current = onEndGame;

  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const isGeneratingRef = useRef(isGenerating);
  isGeneratingRef.current = isGenerating;

  const isLastSubQuestionRef = useRef(isLastSubQuestion);
  isLastSubQuestionRef.current = isLastSubQuestion;

  const nextRoundRef = useRef(/** @type {(() => void) | null} */ (null));
  const buildSnapshotRef = useRef(
    /** @type {(() => Record<string, any> | null) | null} */ (null)
  );

  // Ref lưu snapshot đồng bộ 0ms cho AutoSave, Back, EndGame & beforeunload
  const latestStateRef = useRef(
    /** @type {{
     *   score: number,
     *   time: number,
     *   isFinished: boolean,
     *   isGenerating: boolean,
     *   passageData: ReadingCocoon | null,
     *   subIndex: number,
     *   totalSubQuestions: number,
     *   currentSubQuestion: ReadingSubQuestion | null,
     *   combo: number,
     *   playedCount: number,
     *   timeLeft: number,
     *   correctCount: number,
     *   wrongCount: number,
     *   checkStatus: ReadingCheckStatus,
     *   needsNextOnResume: boolean
     * }} */ ({
      score,
      time: Math.max(0, Number(savedState?.time) || 0),
      isFinished,
      isGenerating,
      passageData,
      subIndex,
      totalSubQuestions,
      currentSubQuestion,
      combo,
      playedCount,
      timeLeft: initialResumePlan.initialTimeLeft,
      correctCount,
      wrongCount,
      checkStatus,
      needsNextOnResume: checkStatus === 'correct' || checkStatus === 'failed'
    })
  );

  // ==========================================================================
  // 3. LẮP RÁP BỘ 3 HOOK LÕI SÓNG 4A (SESSION · QUEUE · TIMER)
  // ==========================================================================
  const session = useMiniGameSession({
    gameType: 'reading',
    configRef,
    onAutoSave,
    onLogWrong,
    addToRetryBag,
    removeFromRetryBag,
    onSaveToHarvest,
    autoSaveIntervalMs: 5000,
    // `ReadingGame` có chốt chặn `beforeunload` chuyên biệt (thu hồi tổ kén & chống Ghost Resume #11)
    enableBeforeUnload: false,
    exitDisciplineMode: 'none',
    canPeriodicAutoSave: () => {
      const st = latestStateRef.current;
      return Boolean(!st.isFinished && st.passageData && !st.isGenerating);
    },
    buildSnapshot: () =>
      typeof buildSnapshotRef.current === 'function'
        ? buildSnapshotRef.current()
        : null,
    historyRef
  });

  const queue = useGameQueueCoordinator({
    mode: 'single',
    isMountedRef: session.isMountedRef
  });

  // Vá Chốt #9 (Bẫy tử thần useGameTimer): truyền động `isAiPowered: Boolean(isLastSubQuestion)`
  // để các câu con 1..N-1 tự chuyển sau `readSafeMockDelay()` giây, chỉ câu cuối mới chờ Phanh AI!
  const timer = useGameTimer({
    initialTimeLeft: initialResumePlan.initialTimeLeft,
    timerMode: Boolean(resolvedConfig.timerMode),
    isRoundActive: Boolean(!isFinished && passageData && !isGenerating),
    isPaused: Boolean(isPaused),
    trackElapsed: true,
    isElapsedActive: Boolean(!isFinished && passageData && !isGenerating),
    initialElapsed: Math.max(0, Number(savedState?.time) || 0),
    stepMs: 1000,
    isAiPowered: Boolean(isLastSubQuestion),
    aiCooldownDefaultSec: Math.max(1, configuredCooldown || 9),
    isMountedRef: session.isMountedRef,
    hasExitedRef: session.hasExitedRef
  });

  // Đồng bộ `latestStateRef.current` mỗi nhịp render (0ms)
  latestStateRef.current = {
    score,
    time: timer.elapsedTimeRef.current,
    isFinished,
    isGenerating,
    passageData,
    subIndex,
    totalSubQuestions,
    currentSubQuestion,
    combo,
    playedCount,
    timeLeft: timer.timeLeftRef.current,
    correctCount,
    wrongCount,
    checkStatus,
    needsNextOnResume: checkStatus === 'correct' || checkStatus === 'failed'
  };

  // ==========================================================================
  // 4. TIỆN ÍCH NỘI BỘ: TOAST, TIMEOUT, SNAPSHOT & THU HỒI TỔ KÉN QUEUE
  // ==========================================================================
  const notifyToast = useCallback(
    /**
     * @param {any} msg
     * @param {string} [type='info']
     */
    (msg, type = 'info') => {
      const fn = toastRef.current;
      if (typeof fn === 'function') {
        fn(msg, type);
      }
    },
    []
  );

  const safeSetTimeout = useCallback(
    /**
     * @param {() => void} fn
     * @param {number} delay
     */
    (fn, delay) => {
      const id = setTimeout(() => {
        timeoutIdsRef.current = timeoutIdsRef.current.filter((tId) => tId !== id);
        if (session.isMountedRef.current && !session.hasExitedRef.current) {
          fn();
        }
      }, delay);
      timeoutIdsRef.current.push(id);
      return id;
    },
    [session.hasExitedRef, session.isMountedRef]
  );

  const clearAllTimeouts = useCallback(() => {
    timeoutIdsRef.current.forEach(clearTimeout);
    timeoutIdsRef.current = [];
  }, []);

  /**
   * Đếm trung thực số Tổ kén AI thật đang nằm trong hàng đợi (Vá Chốt #10 — xóa setInterval(500)).
   */
  const syncRealAiQueueLength = useCallback(() => {
    if (!session.isMountedRef.current) return 0;
    const coord = queue.coordinatorRef.current;
    const pending =
      coord && typeof coord.getPendingItems === 'function'
        ? coord.getPendingItems()
        : Array.isArray(coord?.queue)
          ? coord.queue
          : [];
    const realAiCount = Array.isArray(pending)
      ? pending.filter(
          (item) =>
            item &&
            item.passageData &&
            !item.passageData._isRescued &&
            item.passageData.isAiGenerated
        ).length
      : 0;
    setQueueLength(realAiCount);
    return realAiCount;
  }, [queue.coordinatorRef, session.isMountedRef]);

  useEffect(() => {
    syncRealAiQueueLength();
  }, [queue.ammoCount, syncRealAiQueueLength]);

  /**
   * Đóng gói snapshot chuẩn phiên Đọc Hiểu (ưu tiên đọc từ Refs 0ms).
   */
  const buildReadingSnapshot = useCallback(() => {
    const st = latestStateRef.current;
    if (st.isFinished || !st.passageData) return null;
    const curCfg = configRef.current;
    const liveTimeLeft = Math.max(0, Number(timer.timeLeftRef.current) || 0);
    const liveElapsed = Math.max(0, Number(timer.elapsedTimeRef.current) || 0);

    return {
      gameType: 'reading',
      score: st.score,
      time: liveElapsed,
      config: {
        sourceMode: curCfg.sourceMode,
        aiMode: curCfg.aiMode,
        isAiMode: curCfg.isAiMode,
        timerMode: curCfg.timerMode,
        timeLimit: curCfg.timeLimit,
        lang: curCfg.safeLang,
        level: curCfg.level,
        topic: curCfg.topic
      },
      readingState: {
        passageData: st.passageData,
        subIndex: st.subIndex,
        combo: st.combo,
        playedCount: st.playedCount,
        timeLeft: liveTimeLeft,
        correctCount: st.correctCount,
        wrongCount: st.wrongCount,
        needsNextOnResume: st.needsNextOnResume
      }
    };
  }, [timer.elapsedTimeRef, timer.timeLeftRef]);

  buildSnapshotRef.current = buildReadingSnapshot;

  /**
   * Thu hồi toàn bộ Tổ kén AI thật chưa bắn nằm trong `QueueEngine` về Túi nháp
   * với khóa `term` top-level thống nhất (Vá Chốt #7).
   */
  const drainPendingCocoonsToRetryBag = useCallback(() => {
    const addFn = addRetryRef.current;
    const coord = queue.coordinatorRef.current;
    if (!coord || typeof addFn !== 'function') return;

    const remainingItems =
      typeof coord.getPendingItems === 'function'
        ? coord.getPendingItems()
        : Array.isArray(coord.queue)
          ? [...coord.queue]
          : [];

    if (!Array.isArray(remainingItems)) return;

    remainingItems.forEach((item) => {
      if (item && item.passageData && !item.passageData._isRescued) {
        const retryPayload = buildReadingRetryPayload(item.passageData);
        if (retryPayload) {
          addFn('reading', retryPayload);
        }
      }
    });
  }, [queue.coordinatorRef]);

  // Đồng hồ đếm ngược chờ AI khởi tạo lần đầu (tự dừng khi `isPaused`)
  useEffect(() => {
    if (!isGenerating || aiCountdown <= 0 || isPaused) return undefined;
    const id = setInterval(() => {
      setAiCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [isGenerating, aiCountdown, isPaused]);

  // ==========================================================================
  // 5. NHÀ MÁY NẠP ĐẠN & CHUYỂN TỔ KÉN ĐOẠN VĂN MỚI
  // ==========================================================================
  const fetchTask = useCallback(async () => {
    return fetchReadingCocoonTask({
      configRef,
      apiKeyRef,
      retryBagRef,
      removeRetryRef,
      seenSignaturesRef,
      historyRef,
      isMountedRef: session.isMountedRef,
      coordinatorRef: queue.coordinatorRef,
      harvestSafe: session.harvestSafe
    });
  }, [queue.coordinatorRef, session.harvestSafe, session.isMountedRef]);

  /**
   * Áp dụng Tổ kén mới lên màn chơi + kích hoạt Phanh AI thông minh (0s khi Offline / `_isRescued` — Chốt #4).
   */
  const presentPassageCocoon = useCallback(
    /** @param {ReadingCocoon} cocoon */
    (cocoon) => {
      setPassageData(cocoon);
      setSubIndex(0);
      setCheckStatus('idle');
      setSelectedOptionIndex(null);
      setInputBuffer('');
      setAttempts(0);
      isSubmittingRef.current = false;
      timeUpHandledRef.current = false;

      timer.stopResultCountdown({ resetPause: true });

      const nextLimit = Number(configRef.current?.timeLimit) || 300;
      timer.resetTimeLeft(nextLimit);

      latestStateRef.current = {
        ...latestStateRef.current,
        passageData: cocoon,
        subIndex: 0,
        totalSubQuestions: cocoon.questions.length,
        currentSubQuestion: cocoon.questions[0] || null,
        checkStatus: 'idle',
        needsNextOnResume: false,
        timeLeft: nextLimit
      };

      // Vá Chốt #4: Tắt Phanh AI về 0s khi ngoại tuyến hoặc đang dùng Tổ kén cứu hộ
      const hasActiveKey = Boolean(resolveActiveApiKey(apiKeyRef.current));
      if (hasActiveKey && cocoon.isAiGenerated && !cocoon._isRescued && configuredCooldown > 0) {
        timer.startAiWaitCooldown(configuredCooldown);
      } else {
        timer.clearAiWaitTimer();
      }

      // Tự động focus ô nhập nếu câu đầu tiên của đoạn văn là Điền từ
      if (cocoon.questions?.[0]?.type === 'fill_blank') {
        safeSetTimeout(() => {
          if (typeInputRef.current) typeInputRef.current.focus();
        }, 100);
      }
    },
    [configuredCooldown, safeSetTimeout, timer]
  );

  const loadNextPassage = useCallback(
    /** @param {boolean} [isFirst=false] */
    async (isFirst = false) => {
      if (!queue.coordinatorRef.current || session.hasExitedRef.current) return;

      clearAllTimeouts();
      timer.stopResultCountdown({ resetPause: true });
      isGeneratingRef.current = true;
      setIsGenerating(true);
      setAiCountdown(isFirst ? configuredInitWait : 0);

      try {
        const coord = queue.coordinatorRef.current;
        if (coord && typeof coord.length === 'function' && coord.length() === 0) {
          const waitTimeout = isFirst
            ? Math.max(25000, configuredInitWait * 1000)
            : 20000;
          await queue.maintainQueue({
            isInitial: isFirst,
            timeoutMs: waitTimeout,
            isOfflineFastTrack: !isFirst
          });
        }

        if (!session.isMountedRef.current || session.hasExitedRef.current) return;

        /** @type {{ passageData?: ReadingCocoon } | null} */
        let nextData = queue.popAndMaintain({
          timeoutMs: 25000,
          isOfflineFastTrack: true,
          autoMaintain: true
        });
        syncRealAiQueueLength();

        if (!nextData || !nextData.passageData) {
          nextData = buildEmergencyReadingCocoon({ configRef });
        }

        if (!session.isMountedRef.current || session.hasExitedRef.current) return;

        if (!nextData || !nextData.passageData) {
          if (isFirst) {
            notifyToast(
              'Hệ thống AI đang quá tải! Vui lòng kiểm tra API Key hoặc mạng.',
              'error'
            );
            setPassageData(null);
          } else {
            setIsFinished(true);
          }
        } else {
          presentPassageCocoon(nextData.passageData);
          session.scheduleAutoSave({}, 200);
        }
      } catch (err) {
        console.error('[useReadingLogic] Load passage error:', err);
        if (!session.isMountedRef.current || session.hasExitedRef.current) return;

        const rescue = buildEmergencyReadingCocoon({ configRef });
        if (rescue && rescue.passageData) {
          presentPassageCocoon(rescue.passageData);
          session.scheduleAutoSave({}, 200);
        } else {
          notifyToast('Hệ thống AI đang quá tải! Vui lòng thử lại sau.', 'error');
          setPassageData(null);
        }
      } finally {
        if (session.isMountedRef.current) {
          isGeneratingRef.current = false;
          setIsGenerating(false);
        }
      }
    },
    [
      clearAllTimeouts,
      configuredInitWait,
      notifyToast,
      presentPassageCocoon,
      queue,
      session,
      syncRealAiQueueLength,
      timer
    ]
  );

  // Khởi tạo QueueCoordinator qua khiên 50ms StrictMode (`scheduleBoot`) đúng 1 lần
  useEffect(() => {
    const cancelBoot = queue.scheduleBoot(async (isCancelled) => {
      if (isCancelled() || session.hasExitedRef.current) return;

      queue.mountCoordinator(fetchTask, 1);

      if (hasSavedPassage) {
        const curPassage = latestStateRef.current.passageData;
        if (curPassage?.passage) {
          const sig = curPassage.passage.substring(0, 40).trim();
          if (sig) seenSignaturesRef.current.add(sig);
        }
        await queue.maintainQueue({
          isInitial: false,
          timeoutMs: 25000,
          isOfflineFastTrack: true
        });
        if (!isCancelled()) {
          syncRealAiQueueLength();
        }
      } else {
        await loadNextPassage(true);
      }
    }, 50);

    return () => {
      cancelBoot();
      clearAllTimeouts();
    };
  }, [
    clearAllTimeouts,
    fetchTask,
    hasSavedPassage,
    loadNextPassage,
    queue,
    session.hasExitedRef,
    syncRealAiQueueLength
  ]);

  // ==========================================================================
  // 6. CHUYỂN CÂU HỎI CON / ĐOẠN VĂN MỚI & ĐỒNG HỒ KẾT QUẢ
  // ==========================================================================
  const nextRound = useCallback(() => {
    if (isGeneratingRef.current || session.hasExitedRef.current) return;
    if (isLastSubQuestionRef.current && timer.aiWaitTimeRef.current > 0) return;

    clearAllTimeouts();
    timer.stopResultCountdown({ resetPause: true });

    const st = latestStateRef.current;
    const curPassage = st.passageData;
    const curTotal = curPassage?.questions?.length || 0;

    if (st.subIndex + 1 < curTotal && curPassage) {
      const nextIdx = st.subIndex + 1;
      const nextSubQ = curPassage.questions[nextIdx] || null;

      setSubIndex(nextIdx);
      setCheckStatus('idle');
      setSelectedOptionIndex(null);
      setInputBuffer('');
      setAttempts(0);
      isSubmittingRef.current = false;

      latestStateRef.current = {
        ...latestStateRef.current,
        subIndex: nextIdx,
        currentSubQuestion: nextSubQ,
        checkStatus: 'idle',
        needsNextOnResume: false
      };

      session.scheduleAutoSave({}, 150);

      if (nextSubQ?.type === 'fill_blank') {
        safeSetTimeout(() => {
          if (typeInputRef.current) typeInputRef.current.focus();
        }, 100);
      }
    } else {
      const nextPlayed = st.playedCount + 1;
      setPlayedCount(nextPlayed);
      latestStateRef.current = {
        ...latestStateRef.current,
        playedCount: nextPlayed
      };
      loadNextPassage(false);
    }
  }, [clearAllTimeouts, loadNextPassage, safeSetTimeout, session, timer]);

  nextRoundRef.current = nextRound;

  /**
   * Khởi động đồng hồ đếm ngược chuyển câu sau khi chốt đáp án (tương thích 100% `fc_mock_delay`).
   */
  const scheduleAutoNextAfterSettle = useCallback(() => {
    const delaySec = readSafeMockDelay();
    timer.setResultPausedState(false);

    if (delaySec > 0) {
      timer.startResultCountdown(
        () => {
          if (typeof nextRoundRef.current === 'function') {
            nextRoundRef.current();
          }
        },
        { durationSec: delaySec }
      );
      return;
    }

    // `delaySec === 0`: nếu là câu cuối và Phanh AI vẫn còn giây -> chờ hết Phanh AI
    if (isLastSubQuestionRef.current && timer.aiWaitTimeRef.current > 0) {
      timer.startResultCountdown(
        () => {
          if (typeof nextRoundRef.current === 'function') {
            nextRoundRef.current();
          }
        },
        { durationSec: Math.max(1, timer.aiWaitTimeRef.current) }
      );
      return;
    }

    safeSetTimeout(() => {
      if (!timer.isResultPausedRef.current && typeof nextRoundRef.current === 'function') {
        nextRoundRef.current();
      }
    }, 0);
  }, [safeSetTimeout, timer]);

  const toggleResultPause = useCallback(() => {
    timer.toggleResultPause(() => {
      const st = latestStateRef.current;
      const settled = st.checkStatus === 'correct' || st.checkStatus === 'failed';
      if (
        settled &&
        !isGeneratingRef.current &&
        (!isLastSubQuestionRef.current || timer.aiWaitTimeRef.current <= 0) &&
        typeof nextRoundRef.current === 'function'
      ) {
        nextRoundRef.current();
      }
    });
  }, [timer]);

  // ==========================================================================
  // 7. XỬ LÝ HẾT GIỜ ĐOẠN VĂN & CHẤM ĐIỂM CÂU HỎI CON (MCQ / TFNG / FILL)
  // ==========================================================================
  const handlePassageTimeUp = useCallback(() => {
    if (
      isSubmittingRef.current ||
      timeUpHandledRef.current ||
      session.hasExitedRef.current
    ) {
      return;
    }

    isSubmittingRef.current = true;
    timeUpHandledRef.current = true;
    clearAllTimeouts();
    timer.stopResultCountdown({ resetPause: true });

    const st = latestStateRef.current;
    const remainingQuestions = Math.max(1, st.totalSubQuestions - st.subIndex);
    const nextWrong = st.wrongCount + remainingQuestions;

    setWrongCount(nextWrong);
    setCombo(1);
    setCheckStatus('failed');

    latestStateRef.current = {
      ...st,
      wrongCount: nextWrong,
      combo: 1,
      checkStatus: 'failed',
      needsNextOnResume: true,
      timeLeft: 0
    };

    const curCfg = configRef.current;
    const logFn = onLogWrongRef.current;
    if (typeof logFn === 'function' && st.currentSubQuestion) {
      const mistakeCard = buildReadingMistakeCard(st.currentSubQuestion, {
        safeLang: curCfg.safeLang,
        subIndex: st.subIndex,
        reason: 'timeout',
        safeLevelString: curCfg.safeLevelString
      });
      if (mistakeCard) {
        logFn(mistakeCard);
      }
    }

    // Vá Chốt #7: Đóng gói khóa `term` top-level chuẩn cho Túi Nháp
    const addFn = addRetryRef.current;
    if (typeof addFn === 'function' && st.passageData) {
      const retryPayload = buildReadingRetryPayload(st.passageData);
      if (retryPayload) {
        addFn('reading', retryPayload);
      }
    }

    // Lưu tức thời 0ms chống cày điểm nếu thoát trong 3s chuyển bài (Chốt #3)
    session.persistNow();

    notifyToast('Hết giờ đọc bài! Đang chuyển sang đoạn văn mới...', 'error');

    safeSetTimeout(() => {
      if (session.isMountedRef.current && !session.hasExitedRef.current) {
        const nextPlayed = latestStateRef.current.playedCount + 1;
        setPlayedCount(nextPlayed);
        latestStateRef.current = {
          ...latestStateRef.current,
          playedCount: nextPlayed
        };
        loadNextPassage(false);
      }
    }, 3000);
  }, [clearAllTimeouts, loadNextPassage, notifyToast, safeSetTimeout, session, timer]);

  // Đấu `handlePassageTimeUp` vào `useGameTimer.onTimeUpRef` (0 TDZ & 100% Pure Updater)
  timer.onTimeUpRef.current = handlePassageTimeUp;

  const handleSuccess = useCallback(() => {
    clearAllTimeouts();
    const st = latestStateRef.current;
    const nextCorrect = st.correctCount + 1;
    const nextScore = st.score + 15 * st.combo;
    const nextCombo = st.combo + 1;

    setCheckStatus('correct');
    setCorrectCount(nextCorrect);
    setScore(nextScore);
    setCombo(nextCombo);

    latestStateRef.current = {
      ...st,
      checkStatus: 'correct',
      correctCount: nextCorrect,
      score: nextScore,
      combo: nextCombo,
      needsNextOnResume: true
    };

    // Vá Chốt #3: Lưu tức thời 0ms ngay khi chốt câu
    session.persistNow();
    scheduleAutoNextAfterSettle();

    safeSetTimeout(() => {
      isSubmittingRef.current = false;
    }, 200);
  }, [clearAllTimeouts, safeSetTimeout, scheduleAutoNextAfterSettle, session]);

  const handleFailure = useCallback(() => {
    clearAllTimeouts();
    const st = latestStateRef.current;
    const nextWrong = st.wrongCount + 1;

    setCheckStatus('failed');
    setWrongCount(nextWrong);
    setCombo(1);

    latestStateRef.current = {
      ...st,
      checkStatus: 'failed',
      wrongCount: nextWrong,
      combo: 1,
      needsNextOnResume: true
    };

    const curCfg = configRef.current;
    const logFn = onLogWrongRef.current;
    if (typeof logFn === 'function' && st.currentSubQuestion) {
      const mistakeCard = buildReadingMistakeCard(st.currentSubQuestion, {
        safeLang: curCfg.safeLang,
        subIndex: st.subIndex,
        reason: 'wrong',
        safeLevelString: curCfg.safeLevelString
      });
      if (mistakeCard) {
        logFn(mistakeCard);
      }
    }

    // Vá Chốt #7: Đóng gói khóa `term` top-level chuẩn cho Túi Nháp
    const addFn = addRetryRef.current;
    if (typeof addFn === 'function' && st.passageData) {
      const retryPayload = buildReadingRetryPayload(st.passageData);
      if (retryPayload) {
        addFn('reading', retryPayload);
      }
    }

    // Vá Chốt #3: Lưu tức thời 0ms ngay khi chốt câu
    session.persistNow();
    scheduleAutoNextAfterSettle();

    safeSetTimeout(() => {
      isSubmittingRef.current = false;
    }, 200);
  }, [clearAllTimeouts, safeSetTimeout, scheduleAutoNextAfterSettle, session]);

  const handleOptionClick = useCallback(
    /**
     * @param {number} index
     * @param {boolean} isCorrect
     */
    (index, isCorrect) => {
      if (
        checkStatus === 'correct' ||
        checkStatus === 'failed' ||
        isGenerating ||
        isPaused ||
        isSubmittingRef.current
      ) {
        return;
      }
      isSubmittingRef.current = true;
      setSelectedOptionIndex(index);

      if (isCorrect) {
        handleSuccess();
      } else if (attempts === 0) {
        setCheckStatus('wrong_retry');
        setAttempts(1);
        setCombo(1);
        notifyToast('Chưa đúng! Đọc kỹ lại bài xem sao.', 'warning');
        safeSetTimeout(() => {
          if (session.isMountedRef.current) {
            setSelectedOptionIndex(null);
            setCheckStatus('idle');
          }
          isSubmittingRef.current = false;
        }, 800);
      } else {
        handleFailure();
      }
    },
    [
      attempts,
      checkStatus,
      handleFailure,
      handleSuccess,
      isGenerating,
      isPaused,
      notifyToast,
      safeSetTimeout,
      session.isMountedRef
    ]
  );

  const handleFillSubmit = useCallback(() => {
    if (
      !inputBuffer.trim() ||
      checkStatus === 'correct' ||
      checkStatus === 'failed' ||
      isGenerating ||
      isPaused ||
      isSubmittingRef.current ||
      !currentSubQuestion
    ) {
      return;
    }
    isSubmittingRef.current = true;

    const activeLang = toSafeLang(configRef.current?.safeLang || configRef.current?.lang);
    const isMatched = evaluateReadingFillAnswer(
      inputBuffer,
      currentSubQuestion.correctAnswer,
      activeLang
    );

    if (isMatched) {
      handleSuccess();
    } else if (attempts < 2) {
      setCheckStatus('wrong_retry');
      setAttempts((a) => a + 1);
      setCombo(1);
      notifyToast(`Sai rồi! Còn ${2 - attempts} lượt thử.`, 'warning');
      safeSetTimeout(() => {
        if (session.isMountedRef.current) {
          setCheckStatus('idle');
          if (typeInputRef.current) typeInputRef.current.focus();
        }
        isSubmittingRef.current = false;
      }, 500);
    } else {
      handleFailure();
    }
  }, [
    attempts,
    checkStatus,
    currentSubQuestion,
    handleFailure,
    handleSuccess,
    inputBuffer,
    isGenerating,
    isPaused,
    notifyToast,
    safeSetTimeout,
    session.isMountedRef
  ]);

  const handleSkip = useCallback(() => {
    if (
      checkStatus === 'correct' ||
      checkStatus === 'failed' ||
      isGenerating ||
      isPaused ||
      isSubmittingRef.current
    ) {
      return;
    }
    isSubmittingRef.current = true;
    handleFailure();
  }, [checkStatus, handleFailure, isGenerating, isPaused]);

  // ==========================================================================
  // 8. CHỐT CHẶN `beforeunload` CHUYÊN BIỆT, `handleSaveAndBack` & `handleEndGameInternal`
  // ==========================================================================
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBeforeUnload = () => {
      if (session.hasExitedRef.current) return;
      const st = latestStateRef.current;

      // Vá Chốt #11: Chống Ghost Resume 0/0 khi đang Loading hoặc đã kết thúc ván
      if (st.isFinished || !st.passageData || st.isGenerating) return;

      session.markExited();
      drainPendingCocoonsToRetryBag();

      const snapshot = buildReadingSnapshot();
      if (!snapshot) return;

      try {
        const existing = Utils.safeJsonParse('fc_game_sessions', {});
        const safeMap =
          existing && typeof existing === 'object' && !Array.isArray(existing)
            ? existing
            : {};
        Utils.safeLocalStorageSet('fc_game_sessions', {
          ...safeMap,
          reading: {
            type: 'reading',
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
  }, [buildReadingSnapshot, drainPendingCocoonsToRetryBag, session]);

  const handleSaveAndBack = useCallback(() => {
    if (session.hasExitedRef.current) return;
    session.markExited();
    clearAllTimeouts();
    timer.cleanupTimers();

    // Thu hồi toàn bộ Tổ kén chưa dùng trong hàng đợi trước khi hủy Coordinator
    drainPendingCocoonsToRetryBag();
    queue.destroyCoordinator({ silent: true });

    const st = latestStateRef.current;
    const backFn = onBackRef.current;
    if (typeof backFn !== 'function') return;

    if (!st.isFinished && st.passageData && !st.isGenerating) {
      const snapshot = buildReadingSnapshot();
      backFn(snapshot);
    } else {
      backFn(null);
    }
  }, [
    buildReadingSnapshot,
    clearAllTimeouts,
    drainPendingCocoonsToRetryBag,
    queue,
    session,
    timer
  ]);

  // Vá Chốt #8: Khiên chống `SyntheticEvent` + dọn sạch tài nguyên trước khi tổng kết
  const handleEndGameInternal = useCallback(
    /** @param {any} [statsOverride] */
    (statsOverride = undefined) => {
      if (session.hasExitedRef.current) return;
      session.markExited();
      clearAllTimeouts();
      timer.cleanupTimers();

      drainPendingCocoonsToRetryBag();
      queue.destroyCoordinator({ silent: true });

      const st = latestStateRef.current;
      const finalStats = resolveFinalStatsOverride(statsOverride, {
        correct: st.correctCount,
        score: st.score,
        time: timer.elapsedTimeRef.current,
        wrong: st.wrongCount
      });

      if (typeof onEndGameRef.current === 'function') {
        onEndGameRef.current(finalStats);
      } else if (typeof onFinishRef.current === 'function') {
        onFinishRef.current(
          finalStats.correct,
          finalStats.time,
          finalStats.wrong
        );
      }
    },
    [clearAllTimeouts, drainPendingCocoonsToRetryBag, queue, session, timer]
  );

  return {
    passageData,
    currentSubQuestion,
    subIndex,
    totalSubQuestions,
    inputBuffer,
    setInputBuffer,
    typeInputRef,
    checkStatus,
    selectedOptionIndex,
    attempts,
    score,
    combo,
    playedCount,
    time: timer.elapsedTime,
    timeLeft: timer.timeLeft,
    isFinished,
    isGenerating,
    aiCountdown,
    queueLength,
    correctCount,
    wrongCount,
    resultTimer: timer.resultTimer,
    isResultPaused: timer.isResultPaused,
    aiWaitTime: timer.aiWaitTime,
    handleOptionClick,
    handleFillSubmit,
    handleSkip,
    nextRound,
    handleNext: nextRound,
    handleSaveAndBack,
    handleEndGameInternal,
    onSaveToNotebook: saveNotebookFn,
    isBookmarked,
    toggleResultPause
  };
};