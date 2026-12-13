// ============================================================================
// FILE 70c/144: src/features/games/listening/useListeningLogic.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Listening) — Đợt 4C-2 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:52 (GMT+7)
// NHIỆM VỤ: Sub-Hook điều khiển toàn bộ vòng đời trò chơi Đôi Tai Vàng
//           (Listening Comprehension — 1/1 named export, 0 export default thừa):
//           Nâng cấp Ver 1.1 (Vá Phương án 1 — Diệt sạch 2/2 lỗi checkJs):
//           - Khai báo tường minh `@typedef {'idle' | 'wrong_retry' | 'correct' | 'failed'} ListeningCheckStatus`
//             và gắn `@type {() => ListeningCheckStatus}` cho `useState` của `checkStatus`,
//             diệt triệt để `ts(2345)` & `ts(2367)` mà vẫn giữ chặt hợp đồng
//             `'idle' | 'correct' | 'failed'` của `sanitizeListeningStatusForSave`.
//           - Siết kiểu an toàn khi khôi phục `selectedOptionIndex` từ `savedListening`.
//           - Bảo toàn 100% kiến trúc Ver 1.0:
//             1. Bộ 3 Hook Lõi Sóng 4A (`useGameQueueCoordinator` `maxAmmo: 3`,
//                `useGameTimer` đấu `isResultTickBlockedRef: isAudioPlayingRef`,
//                `useMiniGameSession` + `beforeunload` + `persistNow()` 0ms).
//             2. Phương án A (`applyAntiStreak`, W=8, alpha=0.28, cấm X-X-X)
//                tại cổng Consumer duy nhất `presentQuestion` + lưu/khôi phục
//                `answerPosHistory` (8 câu).
//             3. Vá Phát hiện #13 (không cắt ngang băng nghe Transcript ở màn
//                kết quả & tự `stopAudio()` khi `isPaused`), vá `_needsNextOnResume`,
//                `SyntheticEvent`, phanh AI 0s khi Offline, diệt Ghost Resume 0/0,
//                giữ chữ ký `onPlayFn(script, 0.85, null, finishPlay)` &
//                `removeFromRetryBag` 3 tham số, trả đủ 30/30 thuộc tính.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  readAiCoreConfig,
  readFreshAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import {
  resolveActiveApiKey,
  applyAntiStreak,
  getConfiguredUiCooldown
} from '../common/gameHelpers.js';
import { useGameTimer } from '../common/useGameTimer.js';
import { useGameQueueCoordinator } from '../common/useGameQueueCoordinator.js';
import { useMiniGameSession } from '../common/useMiniGameSession.js';
import {
  toSafeLang,
  normalizeListeningQuestion,
  getDefaultFallbackListening,
  buildListeningMistakeCard,
  sanitizeListeningStatusForSave,
  resolveFinalStatsOverride
} from './listeningUtils.js';
import { fetchListeningTask } from './listeningTaskFactory.js';

/**
 * @typedef {import('./listeningUtils.js').ListeningQuestion} ListeningQuestion
 * @typedef {'idle' | 'wrong_retry' | 'correct' | 'failed'} ListeningCheckStatus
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
 * Chuẩn hóa lịch sử vị trí đáp án đúng (`answerPosHistory`, tối đa 8 phần tử).
 *
 * @param {any} rawHistory
 * @returns {number[]}
 */
const sanitizeAnswerPosHistory = (rawHistory) => {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v >= 0 && v < 8)
    .slice(0, 8);
};

/**
 * Sub-Hook quản lý toàn bộ state, hàng đợi AI, bộ điều khiển âm thanh TTS,
 * Phương án A, đồng hồ và tự lưu cho trò chơi Đôi Tai Vàng (Listening).
 *
 * @param {Record<string, any>} [config={}]
 * @param {Record<string, any>} [callbacks={}]
 */
export const useListeningLogic = (config = {}, callbacks = {}) => {
  /** @type {Record<string, any>} */
  const cfg = config && typeof config === 'object' ? config : {};
  /** @type {Record<string, any>} */
  const cbs = callbacks && typeof callbacks === 'object' ? callbacks : {};

  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(cfg.safeLang || cfg.lang);
  const sourceMode = String(cfg.sourceMode || 'ai_pure');
  const isAiMode = Boolean(cfg.isAiMode || cfg.aiMode || sourceMode === 'ai_pure');
  const timerMode = Boolean(cfg.timerMode);
  const rawLimit = Number(cfg.timeLimit);
  const timeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 45;
  const rawMaxPlays = Number(cfg.maxPlays);
  const maxPlays =
    Number.isFinite(rawMaxPlays) && rawMaxPlays > 0 ? rawMaxPlays : 3;
  const isPaused = Boolean(cfg.isPaused);
  const savedState =
    cfg.savedState && typeof cfg.savedState === 'object'
      ? cfg.savedState
      : null;
  const savedListening =
    savedState?.listeningState && typeof savedState.listeningState === 'object'
      ? savedState.listeningState
      : null;
  const globalRetryBag = cfg.globalRetryBag || null;

  const safeLevelString = String(
    cfg.safeLevelString ||
      (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4')
  );
  const canonicalHarvestLevel = String(
    cfg.canonicalHarvestLevel || safeLevelString
  );

  // Kiểm tra phiên lưu có câu hỏi đang làm dở hợp lệ để khôi phục ngay hay không
  const initialRestoredQuestion = (() => {
    if (!savedListening) return null;
    const savedStatus = sanitizeListeningStatusForSave(
      savedListening.checkStatus
    );
    const savedNeedsNext = Boolean(
      savedListening._needsNextOnResume ||
        savedStatus === 'correct' ||
        savedStatus === 'failed' ||
        !savedListening.currentQuestion
    );
    if (savedNeedsNext) return null;
    return normalizeListeningQuestion(
      savedListening.currentQuestion,
      Boolean(savedListening.currentQuestion?.isAiGenerated)
    );
  })();

  const hasRestorableActiveQuestion = Boolean(initialRestoredQuestion);

  // ==========================================================================
  // 1. STATE CHÍNH & REFS ĐỒNG BỘ 0ms (CHỐNG STALE CLOSURE & TRỄ COMMIT)
  // ==========================================================================
  const [currentQuestion, setCurrentQuestion] = useState(
    /** @type {() => ListeningQuestion | null} */ (() => initialRestoredQuestion)
  );
  const [selectedOptionIndex, setSelectedOptionIndex] = useState(
    /** @type {() => number | null} */ (() => {
      if (!hasRestorableActiveQuestion) return null;
      const savedStatus = sanitizeListeningStatusForSave(
        savedListening?.checkStatus
      );
      if (savedStatus === 'idle') return null;
      const rawIdx = savedListening?.selectedOptionIndex;
      return typeof rawIdx === 'number' && Number.isInteger(rawIdx) && rawIdx >= 0
        ? rawIdx
        : null;
    })
  );
  const [checkStatus, setCheckStatus] = useState(
    /** @type {() => ListeningCheckStatus} */ (() =>
      hasRestorableActiveQuestion
        ? sanitizeListeningStatusForSave(savedListening?.checkStatus)
        : 'idle')
  );
  const [attempts, setAttempts] = useState(() =>
    hasRestorableActiveQuestion ? Number(savedListening?.attempts) || 0 : 0
  );
  const [score, setScore] = useState(() =>
    savedListening ? Number(savedListening.score) || 0 : 0
  );
  const [combo, setCombo] = useState(() =>
    savedListening ? Math.max(1, Number(savedListening.combo) || 1) : 1
  );
  const [playedCount, setPlayedCount] = useState(() =>
    savedListening ? Number(savedListening.playedCount) || 0 : 0
  );
  const [isFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(() =>
    savedListening ? Number(savedListening.correctCount) || 0 : 0
  );
  const [wrongCount, setWrongCount] = useState(() =>
    savedListening ? Number(savedListening.wrongCount) || 0 : 0
  );
  const [isGenerating, setIsGenerating] = useState(
    () => !hasRestorableActiveQuestion
  );

  // State âm thanh đặc thù của Đôi Tai Vàng
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [playCount, setPlayCount] = useState(() =>
    hasRestorableActiveQuestion ? Number(savedListening?.playCount) || 0 : 0
  );

  // Refs đồng bộ cấu hình, callbacks, âm thanh & lịch sử Phương án A
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const configRef = useRef({});
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const callbacksRef = useRef({});
  /** @type {import('react').MutableRefObject<Record<string, any> | null>} */
  const globalRetryBagRef = useRef(globalRetryBag);
  /** @type {import('react').MutableRefObject<string[]>} */
  const historyQueueRef = useRef(readFreshAiMemory());
  /** @type {import('react').MutableRefObject<number[]>} */
  const answerPosHistoryRef = useRef(
    sanitizeAnswerPosHistory(savedListening?.answerPosHistory)
  );
  const fallbackIndexRef = useRef(0);
  const isInitializingRef = useRef(false);
  const aiGeneratedCountRef = useRef(0);
  const isAudioPlayingRef = useRef(false);
  const audioSessionIdRef = useRef(0);
  const audioTimeoutRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const retryTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const isTransitioningRef = useRef(false);
  const isGeneratingRef = useRef(isGenerating);
  const isPausedRef = useRef(isPaused);
  const needsNextOnExitRef = useRef(false);

  // Ảnh chụp state mới nhất — đồng bộ 0ms trong thân render (Vá Phát hiện #13)
  /** @type {import('react').MutableRefObject<Record<string, any>>} */
  const latestStateRef = useRef({});

  // Đồng bộ Refs tức thời 0ms
  configRef.current = {
    ...cfg,
    lang: safeLang,
    safeLang,
    apiKey: String(cfg.apiKey || ''),
    sourceMode,
    isAiMode,
    aiMode: isAiMode,
    timerMode,
    timeLimit,
    maxPlays,
    isPaused,
    safeLevelString,
    canonicalHarvestLevel,
    level: cfg.level ?? safeLevelString,
    topic: cfg.topic ?? ''
  };
  callbacksRef.current = cbs;
  globalRetryBagRef.current = globalRetryBag;
  isGeneratingRef.current = isGenerating;
  isPausedRef.current = isPaused;
  isAudioPlayingRef.current = isAudioPlaying;

  // Refs trỏ về các hàm truy cập chéo (0 TDZ, chữ ký tường minh sạch tsc)
  /** @type {import('react').MutableRefObject<(opts?: Record<string, any>) => Record<string, any> | null>} */
  const buildSnapshotRef = useRef(() => null);
  /** @type {import('react').MutableRefObject<() => Promise<ListeningQuestion>>} */
  const fetchTaskRef = useRef(async () =>
    getDefaultFallbackListening(configRef.current, fallbackIndexRef)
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
    gameType: 'listening',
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
      return st === 'correct' || st === 'failed';
    },
    canPeriodicAutoSave: () =>
      Boolean(
        !isGeneratingRef.current && latestStateRef.current?.currentQuestion
      ),
    getExitPenaltyContext: () => {
      const curQ = latestStateRef.current?.currentQuestion;
      if (!curQ) return null;
      return {
        currentCard: curQ,
        rawQuestionData: curQ,
        extraTags: [
          configRef.current.safeLevelString,
          configRef.current.sourceMode
        ],
        skippedTerm: String(curQ.audioScript || '').substring(0, 60)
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
    ammoCount,
    mountCoordinator,
    maintainQueue,
    popAndMaintain,
    destroyCoordinator,
    scheduleBoot
  } = queue;

  const hasActiveApiKeyNow = Boolean(resolveActiveApiKey(cfg.apiKey));
  const initialTimeLeftValue = (() => {
    const savedTl = Number(savedListening?.timeLeft);
    if (
      hasRestorableActiveQuestion &&
      Number.isFinite(savedTl) &&
      savedTl > 0
    ) {
      return savedTl;
    }
    return timeLimit;
  })();

  const timer = useGameTimer({
    initialTimeLeft: initialTimeLeftValue,
    timerMode,
    isRoundActive:
      !isGenerating &&
      Boolean(currentQuestion) &&
      checkStatus !== 'correct' &&
      checkStatus !== 'failed',
    isPaused,
    trackElapsed: true,
    isElapsedActive: !isGenerating,
    initialElapsed: savedListening ? Number(savedListening.time) || 0 : 0,
    stepMs: 1000,
    isAiPowered: Boolean(isAiMode && hasActiveApiKeyNow),
    aiCooldownDefaultSec: 9,
    isMountedRef,
    hasExitedRef,
    // Đấu isAudioPlayingRef: không cắt ngang băng nghe Transcript ở màn kết quả (Phát hiện #13)
    isResultTickBlockedRef: isAudioPlayingRef,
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
    selectedOptionIndex,
    checkStatus,
    attempts,
    score,
    combo,
    playedCount,
    time: elapsedTimeRef.current,
    correctCount,
    wrongCount,
    timeLeft: timeLeftRef.current,
    playCount,
    aiWaitTime: aiWaitTimeRef.current
  };

  // ==========================================================================
  // 3. TIỆN ÍCH TOAST, DỌN TIMER, TÚI NHÁP (3 THAM SỐ), SỔ LỖI SAI & SNAPSHOT
  // ==========================================================================
  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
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
          : msg && typeof msg === 'object'
            ? String(msg.text || '')
            : '';
      if (!text) return;

      const showToastFn = callbacksRef.current?.showToast;
      if (typeof showToastFn === 'function') {
        showToastFn(text, type);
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
    /** @param {ListeningQuestion | Record<string, any> | null} questionData */
    (questionData) => {
      const fn = callbacksRef.current?.addToRetryBag;
      if (typeof fn === 'function' && questionData) {
        try {
          fn('listening', questionData);
        } catch (err) {
          console.warn('[useListeningLogic] addToRetryBag warning:', err);
        }
      }
    },
    []
  );

  // Giữ nguyên hợp đồng 3 tham số: ('listening', primaryKey, { term, audioScript })
  const localRemoveFromRetryBag = useCallback(
    /** @param {ListeningQuestion | Record<string, any> | null} questionData */
    (questionData) => {
      const fn = callbacksRef.current?.removeFromRetryBag;
      if (typeof fn === 'function' && questionData) {
        const primaryKey =
          String(questionData.term || '').trim() ||
          String(questionData.audioScript || '').trim();
        if (primaryKey) {
          try {
            fn('listening', primaryKey, {
              term: questionData.term,
              audioScript: questionData.audioScript
            });
          } catch (err) {
            console.warn('[useListeningLogic] removeFromRetryBag warning:', err);
          }
        }
      }
    },
    []
  );

  const logMistake = useCallback(
    /** @param {ListeningQuestion | Record<string, any> | null} question */
    (question) => {
      const onLogWrongFn = callbacksRef.current?.onLogWrong;
      if (typeof onLogWrongFn !== 'function' || !question) return;
      const curCfg = configRef.current;
      const mistakeCard = buildListeningMistakeCard(question, {
        safeLevelString: curCfg.safeLevelString,
        sourceMode: curCfg.sourceMode
      });
      if (!mistakeCard) return;
      try {
        onLogWrongFn(mistakeCard);
      } catch (err) {
        console.warn('[useListeningLogic] onLogWrong warning:', err);
      }
    },
    []
  );

  const buildSessionSnapshot = useCallback(
    /**
     * @param {Record<string, any>} [opts={}]
     * @returns {Record<string, any> | null}
     */
    (opts = {}) => {
      const cur = latestStateRef.current || {};
      const curQ = cur.currentQuestion || null;
      const sanitizedStatus = sanitizeListeningStatusForSave(cur.checkStatus);
      const isSettled =
        sanitizedStatus === 'correct' || sanitizedStatus === 'failed';
      const needsNext = Boolean(
        opts?.penalizedOnExit ||
          opts?._needsNextOnResume ||
          needsNextOnExitRef.current ||
          isSettled ||
          !curQ
      );

      // Chống Ghost Resume 0/0 khi thoát lúc chưa có câu hỏi & chưa có điểm số
      const totalProgress =
        (Number(cur.correctCount) || 0) +
        (Number(cur.wrongCount) || 0) +
        (Number(cur.playedCount) || 0);
      if (!curQ && totalProgress === 0 && !opts?.penalizedOnExit) {
        return null;
      }

      const safeSelectedIdx =
        sanitizedStatus === 'idle' ? null : (cur.selectedOptionIndex ?? null);
      const curCfg = configRef.current;

      return {
        listeningState: {
          currentQuestion: needsNext ? null : curQ,
          selectedOptionIndex: needsNext ? null : safeSelectedIdx,
          checkStatus: needsNext ? 'idle' : sanitizedStatus,
          attempts: needsNext ? 0 : Number(cur.attempts) || 0,
          score: Number(cur.score) || 0,
          combo: Math.max(1, Number(cur.combo) || 1),
          playedCount: Number(cur.playedCount) || 0,
          time: Number(elapsedTimeRef.current) || 0,
          correctCount: Number(cur.correctCount) || 0,
          wrongCount: Number(cur.wrongCount) || 0,
          timeLeft: needsNext
            ? Number(curCfg.timeLimit) || 45
            : Number(timeLeftRef.current) || 0,
          playCount: needsNext ? 0 : Number(cur.playCount) || 0,
          aiWaitTime: needsNext ? 0 : Number(aiWaitTimeRef.current) || 0,
          answerPosHistory: answerPosHistoryRef.current.slice(0, 8),
          deck: [],
          _needsNextOnResume: needsNext
        },
        config: {
          level: curCfg.level,
          topic: curCfg.topic,
          sourceMode: curCfg.sourceMode,
          isAiMode: curCfg.isAiMode,
          aiMode: curCfg.aiMode,
          timerMode: curCfg.timerMode,
          timeLimit: curCfg.timeLimit,
          maxPlays: curCfg.maxPlays
        }
      };
    },
    [aiWaitTimeRef, elapsedTimeRef, timeLeftRef]
  );

  buildSnapshotRef.current = buildSessionSnapshot;

  // Cập nhật wrapper nhà máy nạp đạn Producer sạch (khớp 1:1 ListeningTaskFactoryContext)
  fetchTaskRef.current = () =>
    fetchListeningTask({
      configRef,
      globalRetryBagRef,
      historyQueueRef,
      fallbackIndexRef,
      isInitializingRef,
      aiGeneratedCountRef,
      showToast: safeShowToast,
      harvestSafe
    });

  // ==========================================================================
  // 4. AUDIO CONTROLLER (TẮT LOA THẬT + audioSessionIdRef + PAUSE TẮT LOA)
  // ==========================================================================
  const stopAudio = useCallback(() => {
    audioSessionIdRef.current += 1;
    if (audioTimeoutRef.current !== null) {
      clearTimeout(audioTimeoutRef.current);
      audioTimeoutRef.current = null;
    }
    isAudioPlayingRef.current = false;
    if (isMountedRef.current) {
      setIsAudioPlaying(false);
    }

    const stopSpeakingFn = callbacksRef.current?.stopSpeaking;
    if (typeof stopSpeakingFn === 'function') {
      try {
        stopSpeakingFn();
      } catch {
        // Bỏ qua lỗi từ trình phát ngoài
      }
    }

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Bỏ qua trên trình duyệt chặn SpeechSynthesis
      }
    }
  }, [isMountedRef]);

  // Vá Phát hiện #13: Tắt loa ngay lập tức khi prop `isPaused` chuyển sang `true`
  useEffect(() => {
    if (isPaused) {
      stopAudio();
    }
  }, [isPaused, stopAudio]);

  const handlePlayAudio = useCallback(() => {
    const curQ = latestStateRef.current?.currentQuestion;
    if (!curQ?.audioScript || isPausedRef.current || hasExitedRef.current) {
      return;
    }

    // Nếu đang phát -> bấm lại để dừng phát tức thì
    if (isAudioPlayingRef.current) {
      stopAudio();
      return;
    }

    const curStatus = latestStateRef.current?.checkStatus;
    const isFinishedRound = curStatus === 'correct' || curStatus === 'failed';
    const curPlayCount = Number(latestStateRef.current?.playCount) || 0;
    const limitPlays = Number(configRef.current?.maxPlays) || 3;

    if (!isFinishedRound && curPlayCount >= limitPlays) {
      return;
    }

    // Hủy mọi luồng đọc cũ và mở phiên âm thanh mới
    stopAudio();
    const mySessionId = audioSessionIdRef.current + 1;
    audioSessionIdRef.current = mySessionId;

    isAudioPlayingRef.current = true;
    setIsAudioPlaying(true);

    if (!isFinishedRound) {
      const nextCount = curPlayCount + 1;
      latestStateRef.current.playCount = nextCount;
      setPlayCount(nextCount);
      scheduleAutoSave({}, 200);
    }

    let isDone = false;
    const finishPlay = () => {
      if (isDone) return;
      if (mySessionId !== audioSessionIdRef.current) return;
      isDone = true;
      if (audioTimeoutRef.current !== null) {
        clearTimeout(audioTimeoutRef.current);
        audioTimeoutRef.current = null;
      }
      isAudioPlayingRef.current = false;
      if (isMountedRef.current) {
        setIsAudioPlaying(false);
      }
    };

    const script = String(curQ.audioScript || '').trim();
    const activeLang = configRef.current.safeLang;
    const msPerChar = activeLang === 'zh' ? 420 : 140;
    const durationMs = Math.min(
      90000,
      Math.max(12000, script.length * msPerChar)
    );

    audioTimeoutRef.current = setTimeout(() => {
      finishPlay();
    }, durationMs);

    // Giữ nguyên hợp đồng 4 tham số của ListeningGame: onPlay(script, 0.85, null, finishPlay)
    const onPlayFn = callbacksRef.current?.onPlay;
    if (typeof onPlayFn === 'function') {
      try {
        onPlayFn(script, 0.85, null, finishPlay);
      } catch (err) {
        console.warn('[useListeningLogic] onPlay error:', err);
        finishPlay();
      }
    } else if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(script);
        u.lang = activeLang === 'zh' ? 'zh-CN' : 'en-US';
        u.rate = 0.85;
        u.onend = finishPlay;
        u.onerror = finishPlay;
        window.speechSynthesis.speak(u);
      } catch (err) {
        console.warn('[useListeningLogic] Fallback TTS error:', err);
        finishPlay();
      }
    } else {
      finishPlay();
    }
  }, [hasExitedRef, isMountedRef, scheduleAutoSave, stopAudio]);

  // ==========================================================================
  // 5. CỔNG CONSUMER PHƯƠNG ÁN A DUY NHẤT (`presentQuestion`) & CHUYỂN CÂU
  // ==========================================================================
  const presentQuestion = useCallback(
    /**
     * @param {any} rawData
     * @param {{ toastMessage?: string }} [opts={}]
     */
    (rawData, { toastMessage = '' } = {}) => {
      if (!isMountedRef.current || hasExitedRef.current) return;

      const curCfg = configRef.current;
      const normalized =
        normalizeListeningQuestion(rawData, Boolean(rawData?.isAiGenerated)) ||
        getDefaultFallbackListening(curCfg, fallbackIndexRef);

      /** @type {ListeningQuestion} */
      const prepared =
        applyAntiStreak(normalized, answerPosHistoryRef) || normalized;

      stopAudio();
      clearRetryTimer();
      stopResultCountdown({ resetPause: true });
      needsNextOnExitRef.current = false;

      latestStateRef.current.currentQuestion = prepared;
      latestStateRef.current.selectedOptionIndex = null;
      latestStateRef.current.checkStatus = 'idle';
      latestStateRef.current.attempts = 0;
      latestStateRef.current.playCount = 0;

      setCurrentQuestion(prepared);
      setSelectedOptionIndex(null);
      setCheckStatus('idle');
      setAttempts(0);
      setPlayCount(0);

      isGeneratingRef.current = false;
      setIsGenerating(false);
      isInitializingRef.current = false;

      resetTimeLeft(Number(curCfg.timeLimit) || 45);

      // Tắt phanh AI về 0s khi chạy Offline không có API Key
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const cooldownSec =
        hasKey && (curCfg.isAiMode || curCfg.sourceMode === 'ai_pure')
          ? getConfiguredUiCooldown(9)
          : 0;
      if (cooldownSec > 0) {
        startAiWaitCooldown(cooldownSec);
      } else {
        clearAiWaitTimer();
      }

      if (toastMessage) {
        safeShowToast(toastMessage, 'success');
      }
      scheduleAutoSave({}, 150);
    },
    [
      clearAiWaitTimer,
      clearRetryTimer,
      hasExitedRef,
      isMountedRef,
      resetTimeLeft,
      safeShowToast,
      scheduleAutoSave,
      startAiWaitCooldown,
      stopAudio,
      stopResultCountdown
    ]
  );

  const scheduleNextCountdown = useCallback(
    /** @param {number} defaultDelaySec */
    (defaultDelaySec) => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const minDelay = Math.max(1, Number(defaultDelaySec) || 8);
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
    stopAudio();
    clearRetryTimer();
    stopResultCountdown({ resetPause: true });

    try {
      const nextPlayed = (Number(latestStateRef.current.playedCount) || 0) + 1;
      latestStateRef.current.playedCount = nextPlayed;
      setPlayedCount(nextPlayed);

      const curCfg = configRef.current;
      const hasKey = Boolean(resolveActiveApiKey(curCfg.apiKey));
      const isOfflineFastTrack = !hasKey;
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

      let data = popAndMaintain({
        timeoutMs,
        isOfflineFastTrack,
        autoMaintain: true
      });
      if (!data) {
        emitSystemLog(
          'Queue cạn đạn lúc chuyển vòng Game Đôi Tai Vàng',
          'Kích hoạt Hard Fallback'
        );
        if (hasKey) {
          safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        }
        data = getDefaultFallbackListening(curCfg, fallbackIndexRef);
      }

      if (isMountedRef.current && !hasExitedRef.current) {
        presentQuestion(data);
      }
    } finally {
      isTransitioningRef.current = false;
    }
  }, [
    clearRetryTimer,
    hasExitedRef,
    isMountedRef,
    maintainQueue,
    popAndMaintain,
    presentQuestion,
    safeShowToast,
    stopAudio,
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
      const currentApiKey = resolveActiveApiKey(curCfg.apiKey);
      const hasKey = Boolean(currentApiKey);
      const isOfflineFastTrack = !hasKey;
      const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
      const timeoutMs = loadingTime * 1000;

      if (
        typeof window !== 'undefined' &&
        window.fc_audioCtx &&
        window.fc_audioCtx.state === 'suspended'
      ) {
        Promise.resolve(window.fc_audioCtx.resume()).catch(() => {});
      }

      // 1 điểm mount Coordinator duy nhất (`maxAmmo: 3`, diệt 2 điểm gọi trùng)
      mountCoordinator(() => fetchTaskRef.current(), 3);

      // Trường hợp 1: Resume phiên đã lưu
      if (savedListening) {
        if (hasRestorableActiveQuestion && initialRestoredQuestion) {
          // Ghi nhận vị trí câu đang làm dở mà KHÔNG đảo thứ tự phương án
          applyAntiStreak(initialRestoredQuestion, answerPosHistoryRef, {
            recordOnly: true,
            onlyIfEmpty: true
          });

          isGeneratingRef.current = false;
          setIsGenerating(false);

          const savedWait = Number(savedListening.aiWaitTime);
          if (hasKey && Number.isFinite(savedWait) && savedWait > 0) {
            startAiWaitCooldown(savedWait);
          }

          maintainQueue({
            isInitial: false,
            timeoutMs,
            isOfflineFastTrack
          }).catch(() => {});
          return;
        }

        // Resume sau khi câu trước đã chốt hoặc thoát ngang -> kéo ngay câu mới
        isGeneratingRef.current = true;
        setIsGenerating(true);

        await maintainQueue({
          isInitial: false,
          timeoutMs,
          isOfflineFastTrack
        });
        if (isCancelled() || hasExitedRef.current) return;

        let resumeData = popAndMaintain({
          timeoutMs,
          isOfflineFastTrack,
          autoMaintain: true
        });
        if (!resumeData) {
          emitSystemLog(
            'Queue cạn đạn lúc Resume Game Đôi Tai Vàng',
            'Kích hoạt Hard Fallback'
          );
          if (hasKey) {
            safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
          }
          resumeData = getDefaultFallbackListening(curCfg, fallbackIndexRef);
        }

        if (!isCancelled() && !hasExitedRef.current) {
          presentQuestion(resumeData);
        }
        return;
      }

      // Trường hợp 2: Bắt đầu ván mới hoàn toàn
      if (!hasKey) {
        safeShowToast(
          'Chưa có API Key — đang chạy bộ kịch bản nghe mẫu dự phòng!',
          'warning'
        );
      }

      isGeneratingRef.current = true;
      setIsGenerating(true);
      setPlayedCount(0);
      setScore(0);
      setCombo(1);
      resetElapsedTime(0);
      setCorrectCount(0);
      setWrongCount(0);
      isInitializingRef.current = true;
      aiGeneratedCountRef.current = 0;
      answerPosHistoryRef.current = [];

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
          'Queue cạn đạn lúc khởi tạo Game Đôi Tai Vàng',
          'Kích hoạt Hard Fallback'
        );
        if (hasKey) {
          safeShowToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
        }
        firstData = getDefaultFallbackListening(curCfg, fallbackIndexRef);
      }

      if (!isCancelled() && !hasExitedRef.current) {
        presentQuestion(firstData, { toastMessage: 'Sẵn sàng! Hãy bấm nghe.' });
      }
    }, 50);

    return () => {
      cancelBoot();
      stopAudio();
      clearRetryTimer();
      cleanupTimers();
      destroyCoordinator({ silent: true });
    };
    // Chạy đúng 1 lần theo vòng đời phiên chơi (GameView cấp key={gameSessionId} riêng mỗi ván)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 7. TƯƠNG TÁC NGƯỜI DÙNG (CHỌN ĐÁP ÁN, BỎ QUA, HẾT GIỜ, THOÁT, KẾT THÚC)
  // ==========================================================================
  const handleOptionClick = useCallback(
    /** @param {number} idx */
    (idx) => {
      const cur = latestStateRef.current;
      const curQ = cur?.currentQuestion;
      if (
        !curQ ||
        cur.checkStatus === 'correct' ||
        cur.checkStatus === 'failed' ||
        cur.checkStatus === 'wrong_retry' ||
        isGeneratingRef.current ||
        isPausedRef.current ||
        hasExitedRef.current
      ) {
        return;
      }

      stopAudio();
      clearRetryTimer();

      const clickedOpt = Array.isArray(curQ.options) ? curQ.options[idx] : null;
      if (!clickedOpt) return;

      cur.selectedOptionIndex = idx;
      setSelectedOptionIndex(idx);

      const isCorrect =
        clickedOpt.isCorrect === true ||
        String(clickedOpt.isCorrect || '').toLowerCase() === 'true';

      const curAttempts = Number(cur.attempts) || 0;
      const curCombo = Math.max(1, Number(cur.combo) || 1);
      const curScore = Number(cur.score) || 0;

      if (isCorrect) {
        if (curAttempts === 0) {
          localRemoveFromRetryBag(curQ);
        }
        const nextCorrect = (Number(cur.correctCount) || 0) + 1;
        const nextScore = curScore + 20 * curCombo;
        const nextCombo = curCombo + 1;

        cur.checkStatus = 'correct';
        cur.correctCount = nextCorrect;
        cur.score = nextScore;
        cur.combo = nextCombo;

        setCheckStatus('correct');
        setCorrectCount(nextCorrect);
        setScore(nextScore);
        setCombo(nextCombo);

        safeShowToast('Chính xác!', 'success');
        // Lưu tức thời 0ms ngay khi chốt câu (chống cày điểm khi F5/Resume)
        persistNow();
        scheduleNextCountdown(8);
        return;
      }

      const newAttempts = curAttempts + 1;
      const nextScore = Math.max(0, curScore - 5);

      cur.attempts = newAttempts;
      cur.combo = 1;
      cur.score = nextScore;

      setAttempts(newAttempts);
      setCombo(1);
      setScore(nextScore);

      if (newAttempts >= 2) {
        localPushToRetryBag(curQ);
        const nextWrong = (Number(cur.wrongCount) || 0) + 1;

        cur.checkStatus = 'failed';
        cur.wrongCount = nextWrong;

        setCheckStatus('failed');
        setWrongCount(nextWrong);
        safeShowToast('Đã hết lượt!', 'error');
        logMistake(curQ);
        persistNow();
        scheduleNextCountdown(10);
      } else {
        cur.checkStatus = 'wrong_retry';
        setCheckStatus('wrong_retry');
        safeShowToast(
          'Chưa đúng! Còn ' + String(2 - newAttempts) + ' lượt.',
          'warning'
        );
        scheduleAutoSave({}, 150);

        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (!isMountedRef.current || hasExitedRef.current) return;
          if (latestStateRef.current.checkStatus === 'wrong_retry') {
            latestStateRef.current.checkStatus = 'idle';
            latestStateRef.current.selectedOptionIndex = null;
          }
          setCheckStatus((p) => (p === 'wrong_retry' ? 'idle' : p));
          setSelectedOptionIndex(null);
        }, 1000);
      }
    },
    [
      clearRetryTimer,
      hasExitedRef,
      isMountedRef,
      localPushToRetryBag,
      localRemoveFromRetryBag,
      logMistake,
      persistNow,
      safeShowToast,
      scheduleAutoSave,
      scheduleNextCountdown,
      stopAudio
    ]
  );

  const handleSkip = useCallback(() => {
    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (
      !curQ ||
      cur.checkStatus === 'correct' ||
      cur.checkStatus === 'failed' ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current
    ) {
      return;
    }

    stopAudio();
    clearRetryTimer();

    localPushToRetryBag(curQ);
    const nextWrong = (Number(cur.wrongCount) || 0) + 1;

    cur.combo = 1;
    cur.attempts = 2;
    cur.checkStatus = 'failed';
    cur.wrongCount = nextWrong;

    setCombo(1);
    setAttempts(2);
    setCheckStatus('failed');
    setWrongCount(nextWrong);

    safeShowToast('Đã bỏ qua!', 'error');
    logMistake(curQ);
    persistNow();
    scheduleNextCountdown(10);
  }, [
    clearRetryTimer,
    hasExitedRef,
    localPushToRetryBag,
    logMistake,
    persistNow,
    safeShowToast,
    scheduleNextCountdown,
    stopAudio
  ]);

  const handleTimeout = useCallback(() => {
    const cur = latestStateRef.current;
    const curQ = cur?.currentQuestion;
    if (
      !curQ ||
      cur.checkStatus === 'correct' ||
      cur.checkStatus === 'failed' ||
      isGeneratingRef.current ||
      isPausedRef.current ||
      hasExitedRef.current ||
      !isMountedRef.current
    ) {
      return;
    }

    stopAudio();
    clearRetryTimer();

    localPushToRetryBag(curQ);
    const nextWrong = (Number(cur.wrongCount) || 0) + 1;

    cur.combo = 1;
    cur.attempts = 2;
    cur.checkStatus = 'failed';
    cur.wrongCount = nextWrong;

    setCombo(1);
    setAttempts(2);
    setCheckStatus('failed');
    setWrongCount(nextWrong);

    safeShowToast('Hết giờ! Xem đáp án nhé.', 'error');
    logMistake(curQ);
    persistNow();
    scheduleNextCountdown(10);
  }, [
    clearRetryTimer,
    hasExitedRef,
    isMountedRef,
    localPushToRetryBag,
    logMistake,
    persistNow,
    safeShowToast,
    scheduleNextCountdown,
    stopAudio
  ]);

  handleTimeoutRef.current = handleTimeout;

  const toggleResultPause = useCallback(() => {
    rawToggleResultPause(() => {
      const st = latestStateRef.current?.checkStatus;
      if (st === 'correct' || st === 'failed') {
        nextRoundRef.current();
      }
    });
  }, [rawToggleResultPause]);

  // Thoát về Menu kèm Kỷ luật thoát ngang chuẩn & diệt Ghost Resume 0/0
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    markExited();
    cancelScheduledAutoSave();
    stopAudio();
    clearRetryTimer();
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
    clearRetryTimer,
    destroyCoordinator,
    hasExitedRef,
    markExited,
    safeShowToast,
    stopAudio
  ]);

  // Kết thúc ván chơi: chặn bẫy SyntheticEvent & dọn sạch toàn bộ tài nguyên
  const handleEndGameInternal = useCallback(
    /** @param {any} [overrideStats] */
    (overrideStats = undefined) => {
      if (hasExitedRef.current) return;
      markExited();
      cancelScheduledAutoSave();
      stopAudio();
      clearRetryTimer();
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
      clearRetryTimer,
      destroyCoordinator,
      elapsedTimeRef,
      hasExitedRef,
      markExited,
      stopAudio
    ]
  );

  // Bảo toàn đủ 30/30 thuộc tính trả về khớp 100% ListeningGame & ListeningPlayScreen
  return {
    currentQuestion,
    selectedOptionIndex,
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
    isAudioPlaying,
    playCount,
    handlePlayAudio,
    stopAudio,
    maxPlays,
    aiWaitTime
  };
};