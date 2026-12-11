// ============================================================================
// FILE 58c/109: src/features/games/quiz/useQuizAudioFlow.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz) — Đợt 4A (Sóng 4 — Giải phẫu QuizGame)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 23:06 (GMT+7)
// NHIỆM VỤ: Hook chuyên trách toàn bộ Luồng Âm thanh & Phím tắt Space của
//           Trắc Nghiệm (QuizGame):
//           1. Quản lý phiên phát âm thanh an toàn (audioSessionIdRef, giải
//              phóng 0ms toàn bộ guardTimers & pending speak resolvers khi ngắt).
//           2. Phát âm câu hỏi (triggerAudio): hỗ trợ cả chiều xuôi, câu văn
//              (displaySentence), chế độ Nghe Đảo ngược xướng tuần tự A/B/C/D
//              và giới hạn 2 lượt nghe ở Hard Mode (không Timer).
//           3. Phát âm từng đáp án lẻ (handlePlayOption): đếm gộp 4 lần bấm =
//              1 lượt ở Nghe Đảo ngược Hard Mode; tự bảo vệ khi cắt ngang pha
//              "Đọc lại đáp án" (resultTimer === -1) và bàn giao lại cho bộ đếm
//              ngược sau khi đọc xong (afterRead).
//           4. Quản lý tập trung safetyFallbackRef (8000ms) cho autoReadAnswer
//              qua cổng `playAutoReadAndSchedule` — bắt tay 1 chiều sạch với
//              `useGameTimer` (0 vòng lặp phụ thuộc, 0 chia cắt ref).
//           5. Lắng nghe phím tắt Space (`capture: true`, Lựa chọn A: giữ/nhả
//              màn hình kết quả), tự miễn trừ Input/Textarea/IME/Modal đang mở
//              và chặn Focus Hijack.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { getQuestionForeignSpeechText } from './quizPayloadNormalizer.js';

/**
 * @typedef {Object} UseQuizAudioFlowOptions
 * @property {boolean} [initialListenMode=false]
 * @property {number} [initialListenPlayCount=0]
 * @property {{ current: Record<string, any> }} configRef
 * @property {{ current: Record<string, any> | null }} currentQuestionDataRef
 * @property {{ current: boolean }} isMountedRef
 * @property {{ current: boolean }} hasExitedRef
 * @property {{ current: boolean }} isCheckingRef
 * @property {{ current: number }} resultTimerValRef
 * @property {((text: string, ...args: any[]) => any) | undefined} [effectivePlayFn]
 * @property {(() => void) | undefined} [stopSpeaking]
 * @property {(() => void) | undefined} [onResumeAfterAutoReadInterrupt]
 * @property {(() => boolean) | undefined} [canToggleResultPause]
 * @property {(() => void) | undefined} [onToggleResultPause]
 */

/**
 * Hook quản lý luồng âm thanh, đếm lượt nghe, autoReadAnswer và phím tắt Space
 * dành riêng cho `QuizGame`.
 *
 * @param {UseQuizAudioFlowOptions} options
 */
export const useQuizAudioFlow = (options) => {
  const initialListenMode = Boolean(options?.initialListenMode);
  const initialListenPlayCount = Math.max(0, Number(options?.initialListenPlayCount) || 0);

  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [hasStartedListening, setHasStartedListening] = useState(() => !initialListenMode);
  const [listenPlayCount, setListenPlayCount] = useState(() => initialListenPlayCount);

  // Ref phản chiếu tức thời 0ms chống Stale Closure
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const listenPlayCountRef = useRef(listenPlayCount);
  listenPlayCountRef.current = listenPlayCount;

  const isOptionSpeakingRef = useRef(false);
  const singleOptionPlaysRef = useRef(0);

  // Toàn bộ tài nguyên timer & resolver âm thanh (dọn sạch 0ms khi ngắt hoặc unmount)
  const safetyFallbackRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const audioStepTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const audioStepResolveRef = useRef(/** @type {(() => void) | null} */ (null));
  const activeGuardTimersRef = useRef(
    /** @type {Set<ReturnType<typeof setTimeout>>} */ (new Set())
  );
  const activeSpeakResolversRef = useRef(/** @type {Set<() => void>} */ (new Set()));
  const audioSessionIdRef = useRef(0);

  // ==========================================================================
  // 1. QUẢN LÝ PHIÊN ÂM THANH & DỌN DẸP TÀI NGUYÊN (0ms RELEASE)
  // ==========================================================================

  const clearAutoReadFallback = useCallback(() => {
    if (safetyFallbackRef.current) {
      clearTimeout(safetyFallbackRef.current);
      safetyFallbackRef.current = null;
    }
  }, []);

  const bumpAudioSession = useCallback(() => {
    audioSessionIdRef.current += 1;
    isOptionSpeakingRef.current = false;

    if (audioStepTimerRef.current) {
      clearTimeout(audioStepTimerRef.current);
      audioStepTimerRef.current = null;
    }
    if (audioStepResolveRef.current) {
      const resolveWait = audioStepResolveRef.current;
      audioStepResolveRef.current = null;
      resolveWait();
    }

    // Giải phóng tức thì 0ms mọi guardTimer & Promise của speakOnce cũ
    activeGuardTimersRef.current.forEach((id) => clearTimeout(id));
    activeGuardTimersRef.current.clear();
    const pendingResolvers = Array.from(activeSpeakResolversRef.current);
    activeSpeakResolversRef.current.clear();
    pendingResolvers.forEach((fn) => fn());

    return audioSessionIdRef.current;
  }, []);

  const stopAllAudio = useCallback(() => {
    clearAutoReadFallback();
    bumpAudioSession();
    try {
      const stopFn = optionsRef.current?.stopSpeaking;
      if (typeof stopFn === 'function') {
        stopFn();
      } else if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Bỏ qua an toàn
    }
    if (optionsRef.current?.isMountedRef?.current) {
      setIsAudioPlaying(false);
    }
  }, [bumpAudioSession, clearAutoReadFallback]);

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   */
  const waitAudioStep = useCallback((ms) => {
    return new Promise((resolve) => {
      audioStepResolveRef.current = () => resolve(undefined);
      audioStepTimerRef.current = setTimeout(() => {
        audioStepTimerRef.current = null;
        audioStepResolveRef.current = null;
        resolve(undefined);
      }, ms);
    });
  }, []);

  /**
   * Phát âm thanh 1 chuỗi — chuẩn 4 tham số `onPlay(text, null, null, done)`
   * kèm guard timeout chống treo và 0 rò rỉ bộ nhớ.
   *
   * @param {string} textToSpeak
   * @param {number} sessionId
   * @returns {Promise<void>}
   */
  const speakOnce = useCallback((textToSpeak, sessionId) => {
    return new Promise((resolve) => {
      const isMounted = Boolean(optionsRef.current?.isMountedRef?.current);
      if (!textToSpeak || sessionId !== audioSessionIdRef.current || !isMounted) {
        resolve(undefined);
        return;
      }

      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let guardTimer = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (guardTimer) {
          clearTimeout(guardTimer);
          activeGuardTimersRef.current.delete(guardTimer);
          guardTimer = null;
        }
        activeSpeakResolversRef.current.delete(finish);
        resolve(undefined);
      };

      activeSpeakResolversRef.current.add(finish);
      const guardMs = Math.max(2500, Math.min(9000, String(textToSpeak).length * 140 + 1800));
      guardTimer = setTimeout(finish, guardMs);
      activeGuardTimersRef.current.add(guardTimer);

      try {
        const playFn = optionsRef.current?.effectivePlayFn;
        if (typeof playFn === 'function') {
          const ret = playFn(String(textToSpeak), null, null, finish);
          if (ret && typeof ret.then === 'function') {
            ret.then(finish).catch(finish);
          }
        } else {
          finish();
        }
      } catch {
        finish();
      }
    });
  }, []);

  // ==========================================================================
  // 2. PHÁT ÂM CÂU HỎI, ĐÁP ÁN LẺ & ĐỌC LẠI ĐÁP ÁN (AUTO READ ANSWER)
  // ==========================================================================

  /**
   * Phát âm thanh cho câu hỏi hiện tại (hỗ trợ chiều xuôi, câu văn displaySentence
   * và Đảo ngược xướng tuần tự A/B/C/D).
   *
   * @param {Record<string, any> | null} [questionData]
   * @param {{ countAsPlay?: boolean }} [opts={}]
   */
  const triggerAudio = useCallback(
    async (questionData = undefined, { countAsPlay = true } = {}) => {
      const { configRef, currentQuestionDataRef, isMountedRef } = optionsRef.current;
      const targetQuestion =
        questionData !== undefined ? questionData : currentQuestionDataRef?.current;
      if (!targetQuestion || !isMountedRef?.current) return;

      const cfg = configRef?.current || {};
      const isLimited = Boolean(cfg.listenMode && cfg.hardMode && !cfg.timerMode);
      if (countAsPlay && isLimited && listenPlayCountRef.current >= 2) {
        return;
      }

      const mySessionId = bumpAudioSession();

      if (countAsPlay && cfg.listenMode) {
        const nextCount = listenPlayCountRef.current + 1;
        listenPlayCountRef.current = nextCount;
        setListenPlayCount(nextCount);
      }

      setHasStartedListening(true);
      setIsAudioPlaying(true);

      try {
        if (cfg.askMode === 'def') {
          const opts = Array.isArray(targetQuestion.options) ? targetQuestion.options : [];
          const optionLabels = ['A', 'B', 'C', 'D'];
          for (let idx = 0; idx < opts.length; idx++) {
            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            const optText = opts[idx]?.text;
            if (!optText) continue;

            const label = optionLabels[idx];
            if (label) {
              await speakOnce(label, mySessionId);
              if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
              await waitAudioStep(250);
            }

            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            await speakOnce(String(optText), mySessionId);

            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            if (idx < opts.length - 1) {
              await waitAudioStep(800);
            }
          }
        } else {
          const qText = getQuestionForeignSpeechText(targetQuestion, cfg.dataMode || 'vocab');
          if (qText) {
            await speakOnce(qText, mySessionId);
          }
        }
      } finally {
        if (mySessionId === audioSessionIdRef.current && isMountedRef.current) {
          setIsAudioPlaying(false);
        }
      }
    },
    [bumpAudioSession, speakOnce, waitAudioStep]
  );

  /**
   * Phát âm thanh trên từng đáp án (giữ kỷ luật giới hạn lượt nghe Hard Mode và
   * bảo vệ pha "Đọc lại đáp án" `-1` không bị cắt sớm bộ đếm ngược).
   *
   * @param {string} textToSpeak
   * @param {number} _optIndex
   * @param {Record<string, any>} [meta={}]
   */
  const handlePlayOption = useCallback(
    (textToSpeak, _optIndex, meta = {}) => {
      const { configRef, isMountedRef, isCheckingRef, resultTimerValRef } = optionsRef.current;
      if (!textToSpeak || !isMountedRef?.current) return;

      const cfg = configRef?.current || {};
      const isReverseListenActive = Boolean(meta?.isReverseListen && !meta?.isChecking);
      const isLimited = Boolean(cfg.listenMode && cfg.hardMode && !cfg.timerMode);

      if (isReverseListenActive && isLimited) {
        if (listenPlayCountRef.current >= 2) return;
        singleOptionPlaysRef.current += 1;
        if (singleOptionPlaysRef.current >= 4) {
          singleOptionPlaysRef.current = 0;
          const nextCount = listenPlayCountRef.current + 1;
          listenPlayCountRef.current = nextCount;
          setListenPlayCount(nextCount);
        }
      }

      const wasWaitingAutoRead = Boolean(
        isCheckingRef?.current && resultTimerValRef?.current === -1
      );
      if (wasWaitingAutoRead) {
        clearAutoReadFallback();
      }

      const mySessionId = bumpAudioSession();
      if (isCheckingRef?.current) {
        isOptionSpeakingRef.current = true;
      }
      setHasStartedListening(true);
      setIsAudioPlaying(true);

      speakOnce(String(textToSpeak), mySessionId).finally(() => {
        const latestOpts = optionsRef.current;
        if (mySessionId !== audioSessionIdRef.current || !latestOpts?.isMountedRef?.current) {
          return;
        }
        isOptionSpeakingRef.current = false;
        setIsAudioPlaying(false);

        // Nếu vừa cắt ngang pha Đọc lại đáp án (-1), chỉ bắt đầu đếm ngược afterRead SAU KHI đọc xong!
        if (
          wasWaitingAutoRead &&
          latestOpts.isCheckingRef?.current &&
          latestOpts.resultTimerValRef?.current === -1 &&
          typeof latestOpts.onResumeAfterAutoReadInterrupt === 'function'
        ) {
          latestOpts.onResumeAfterAutoReadInterrupt();
        }
      });
    },
    [bumpAudioSession, clearAutoReadFallback, speakOnce]
  );

  /**
   * Thực thi pha "Đọc lại đáp án" (`autoReadAnswer`) với chốt bảo vệ 8000ms.
   * Caller cần đặt trạng thái đồng hồ kết quả sang `-1` (`setResultTimerReading()`)
   * trước khi gọi hàm này.
   *
   * @param {string} autoReadText
   * @param {() => void} onReadyForCountdown
   */
  const playAutoReadAndSchedule = useCallback(
    (autoReadText, onReadyForCountdown) => {
      clearAutoReadFallback();
      const mySessionId = bumpAudioSession();
      let movedToCountdown = false;

      const beginCountdown = () => {
        const latestOpts = optionsRef.current;
        if (
          movedToCountdown ||
          !latestOpts?.isMountedRef?.current ||
          !latestOpts?.isCheckingRef?.current ||
          latestOpts?.resultTimerValRef?.current !== -1
        ) {
          return;
        }
        movedToCountdown = true;
        clearAutoReadFallback();
        if (typeof onReadyForCountdown === 'function') {
          onReadyForCountdown();
        }
      };

      safetyFallbackRef.current = setTimeout(beginCountdown, 8000);
      speakOnce(String(autoReadText), mySessionId).then(beginCountdown);
    },
    [bumpAudioSession, clearAutoReadFallback, speakOnce]
  );

  /**
   * Đặt lại trạng thái đếm lượt nghe & khóa nghe khi chuyển sang câu hỏi mới.
   *
   * @param {boolean} isListenMode
   */
  const resetForNewQuestion = useCallback(
    (isListenMode) => {
      clearAutoReadFallback();
      listenPlayCountRef.current = 0;
      singleOptionPlaysRef.current = 0;
      isOptionSpeakingRef.current = false;
      if (optionsRef.current?.isMountedRef?.current) {
        setListenPlayCount(0);
        setHasStartedListening(!isListenMode);
      }
    },
    [clearAutoReadFallback]
  );

  // ==========================================================================
  // 3. PHÍM TẮT SPACE (LỰA CHỌN A: GIỮ / NHẢ MÀN HÌNH KẾT QUẢ) & CLEANUP
  // ==========================================================================
  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const handleSpaceKeyDown = (e) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;

      const latestOpts = optionsRef.current;
      if (
        !latestOpts?.isMountedRef?.current ||
        latestOpts?.hasExitedRef?.current ||
        !latestOpts?.isCheckingRef?.current
      ) {
        return;
      }

      if (
        typeof latestOpts.canToggleResultPause === 'function' &&
        !latestOpts.canToggleResultPause()
      ) {
        return;
      }

      const target = /** @type {HTMLElement | null} */ (e.target);
      const tagName = target?.tagName;
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      // Chặn rò rỉ phím Space xuyên nền khi bất kỳ Modal nào đang mở
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }

      // Chặn Focus Hijack (ngăn trình duyệt kích hoạt nút Loa/Kết thúc/Đợi vừa focus trước đó)
      e.preventDefault();
      e.stopPropagation();

      if (typeof latestOpts.onToggleResultPause === 'function') {
        latestOpts.onToggleResultPause();
      }
    };

    window.addEventListener('keydown', handleSpaceKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleSpaceKeyDown, { capture: true });
    };
  }, []);

  // Dọn sạch 100% âm thanh, guard timers & safety fallback khi unmount
  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, [stopAllAudio]);

  return {
    isAudioPlaying,
    hasStartedListening,
    listenPlayCount,
    listenPlayCountRef,
    isOptionSpeakingRef,
    bumpAudioSession,
    stopAllAudio,
    clearAutoReadFallback,
    resetForNewQuestion,
    triggerAudio,
    handlePlayOption,
    playAutoReadAndSchedule
  };
};