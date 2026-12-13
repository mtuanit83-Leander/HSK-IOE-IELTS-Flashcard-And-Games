// ============================================================================
// FILE 56c/132: src/features/games/scramble/useScrambleInteractions.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-1 (Sóng 4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:28 (GMT+7)
// NHIỆM VỤ: Sub-Hook chuyên trách 3 nhóm tương tác đa phương thức cho trò chơi
//           Ghép Câu (ScrambleGame):
//           1. Nhận diện giọng nói Micro (`SpeechRecognition` chỉ dùng `en-US`
//              hoặc `zh-CN`, xóa sổ nhánh `'vi-VN'`, tự ngắt sau 5s im lặng /
//              15s tối đa và dọn sạch toàn bộ handler + timer khi dừng/unmount).
//           2. Kéo thả Chuột & Cảm ứng (`onDragStart/Enter/End`,
//              `onTouchStart/Move/End`) dùng bảng màu tĩnh `SCRAMBLE_RING_CLASS`,
//              bổ sung cơ chế `resetActiveDragElement` tự giải phóng style khi
//              `touchcancel`, `blur`, `isPaused`, đổi câu và unmount (vá lỗi kẹt
//              thẻ kéo thả trên màn hình cảm ứng).
//           3. Giải thích Ngữ pháp AI On-Demand (`handleExplain`) đọc API Key
//              4 tầng qua `resolveActiveApiKey`, bọc `runWithTimeout`, khóa
//              `explainRunIdRef` chống Race Condition khi chuyển câu nhanh và
//              cộng dồn Token an toàn qua `safeAddTotalTokens`.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { explainSentenceGrammar } from '../../../services/geminiApi.js';
import { runWithTimeout } from '../../../utils/aiRuntimeUtils.js';
import { resolveActiveApiKey } from '../common/gameHelpers.js';
import {
  SCRAMBLE_RING_CLASS,
  safeAddTotalTokens,
  getScrambleAiTimeoutMs
} from './scrambleUtils.js';

/**
 * @typedef {import('./scrambleUtils.js').ScrambleGameState} ScrambleGameState
 */

/**
 * @typedef {Object} UseScrambleInteractionsOptions
 * @property {'en' | 'zh'} safeLang
 * @property {string} mainColor
 * @property {string} apiKey
 * @property {boolean} isPaused
 * @property {boolean} isGenerating
 * @property {ScrambleGameState} gameState
 * @property {import('react').Dispatch<import('react').SetStateAction<ScrambleGameState>>} setGameState
 * @property {import('react').Dispatch<import('react').SetStateAction<string>>} setInputBuffer
 * @property {(msg: string, type?: string) => void} showToast
 * @property {() => void} scheduleAutoSave
 * @property {{ current: boolean }} isMountedRef
 * @property {{ current: boolean }} hasExitedRef
 */

/**
 * Sub-Hook quản lý Micro, Kéo thả Chuột/Cảm ứng và Giải thích Ngữ pháp AI cho ScrambleGame.
 *
 * @param {UseScrambleInteractionsOptions} options
 */
export const useScrambleInteractions = ({
  safeLang,
  mainColor,
  apiKey,
  isPaused,
  isGenerating,
  gameState,
  setGameState,
  setInputBuffer,
  showToast,
  scheduleAutoSave,
  isMountedRef,
  hasExitedRef
}) => {
  // ==========================================================================
  // 1. STATE & REFS CHO MICRO, KÉO THẢ & GIẢI THÍCH NGỮ PHÁP AI
  // ==========================================================================
  const [isListening, setIsListening] = useState(false);
  const [showExplainModal, setShowExplainModal] = useState(false);
  const [aiExplanation, setAiExplanation] = useState(
    /** @type {string | null} */ (null)
  );
  const [isAiExplaining, setIsAiExplaining] = useState(false);

  // Refs cho Micro SpeechRecognition
  const recognitionRef = useRef(/** @type {any} */ (null));
  const silenceTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const hardTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  // Refs cho Kéo thả Chuột & Cảm ứng
  const dragItemRef = useRef(/** @type {number | null} */ (null));
  const dragOverItemRef = useRef(/** @type {number | null} */ (null));
  const touchStartPosRef = useRef({ x: 0, y: 0 });
  const activeDragElementRef = useRef(/** @type {HTMLElement | null} */ (null));
  const activeDragRingClassRef = useRef('ring-orange-400');

  // Ref chống Race Condition cho Giải thích Ngữ pháp AI
  const explainRunIdRef = useRef(0);

  // Đồng bộ Ref 0ms cho các tham số động để callback cleanup luôn ổn định tham chiếu
  const isMountedRefRef = useRef(isMountedRef);
  const hasExitedRefRef = useRef(hasExitedRef);
  const showToastRef = useRef(showToast);

  isMountedRefRef.current = isMountedRef;
  hasExitedRefRef.current = hasExitedRef;
  showToastRef.current = showToast;

  const ringMap = /** @type {Record<string, string>} */ (SCRAMBLE_RING_CLASS);
  const activeRingClass =
    ringMap[mainColor] || ringMap.orange || 'ring-orange-400';

  // ==========================================================================
  // 2. DỌN SẠCH MICRO & STYLE THẺ KÉO THẢ AN TOÀN
  // ==========================================================================
  const stopRecognitionSafely = useCallback((shouldAbort = true) => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (hardTimerRef.current !== null) {
      clearTimeout(hardTimerRef.current);
      hardTimerRef.current = null;
    }

    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onend = null;
        rec.onerror = null;
        rec.onresult = null;
        if (shouldAbort && typeof rec.abort === 'function') {
          rec.abort();
        } else if (typeof rec.stop === 'function') {
          rec.stop();
        }
      } catch {
        // Bỏ qua lỗi khi đối tượng SpeechRecognition đã dừng trước đó
      }
    }

    if (isMountedRefRef.current?.current) {
      setIsListening(false);
    }
  }, []);

  /**
   * Chỉ gỡ bỏ style cảm ứng tạm thời trên DOM (giữ nguyên dragItemRef/dragOverItemRef
   * để `onTouchEnd` còn kịp chuyển giao tọa độ cho `onDragEnd`).
   */
  const clearActiveDragStyles = useCallback(() => {
    const el = activeDragElementRef.current;
    if (!el) return;
    el.style.transform = '';
    el.style.zIndex = '';
    el.style.position = '';
    el.style.transition = '';
    el.classList.remove(
      'opacity-80',
      'scale-110',
      'shadow-2xl',
      'ring-2',
      activeDragRingClassRef.current
    );
    activeDragElementRef.current = null;
  }, []);

  /**
   * Dọn sạch toàn bộ trạng thái kéo thả (DOM style + chỉ mục kéo) khi hủy/tạm dừng/đổi câu.
   */
  const resetActiveDragElement = useCallback(() => {
    clearActiveDragStyles();
    dragItemRef.current = null;
    dragOverItemRef.current = null;
  }, [clearActiveDragStyles]);

  // ==========================================================================
  // 3. ĐỘNG CƠ NHẬN DIỆN GIỌNG NÓI (CHỈ DÙNG en-US / zh-CN — R06A = 0)
  // ==========================================================================
  const toggleMic = useCallback(() => {
    if (isPaused || isGenerating || gameState.isCorrect !== null) return;

    /** @type {any} */
    const win = typeof window !== 'undefined' ? window : null;
    const SpeechRecognitionCtor = win
      ? win.SpeechRecognition || win.webkitSpeechRecognition
      : null;

    if (!SpeechRecognitionCtor) {
      showToastRef.current(
        'Trình duyệt không hỗ trợ nhận diện giọng nói!',
        'error'
      );
      return;
    }

    if (isListening) {
      stopRecognitionSafely(false);
      return;
    }

    stopRecognitionSafely(true);
    setInputBuffer('');

    try {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = safeLang === 'zh' ? 'zh-CN' : 'en-US';

      const resetSilenceTimer = () => {
        if (silenceTimerRef.current !== null) {
          clearTimeout(silenceTimerRef.current);
        }
        silenceTimerRef.current = setTimeout(() => {
          silenceTimerRef.current = null;
          if (recognitionRef.current === recognition) {
            stopRecognitionSafely(false);
            showToastRef.current(
              'Đã tự ngắt vì không có âm thanh (5s)',
              'info'
            );
          }
        }, 5000);
      };

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return;
        if (isMountedRefRef.current?.current) {
          setIsListening(true);
        }
        resetSilenceTimer();
        if (hardTimerRef.current !== null) {
          clearTimeout(hardTimerRef.current);
        }
        hardTimerRef.current = setTimeout(() => {
          hardTimerRef.current = null;
          if (recognitionRef.current === recognition) {
            stopRecognitionSafely(false);
            showToastRef.current(
              'Đã tự ngắt (Giới hạn tối đa 15s)',
              'warning'
            );
          }
        }, 15000);
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          stopRecognitionSafely(false);
        }
      };

      /** @param {any} event */
      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition) return;
        const errCode = event?.error || '';
        stopRecognitionSafely(true);
        if (errCode === 'not-allowed') {
          showToastRef.current('Bạn cần cấp quyền Micro.', 'error');
        }
      };

      /** @param {any} event */
      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition || !event?.results) return;
        let currentTranscript = '';
        let hasValidText = false;
        for (let i = 0; i < event.results.length; i += 1) {
          const text = String(event.results[i]?.[0]?.transcript || '');
          currentTranscript += text;
          if (text.trim().length > 0) hasValidText = true;
        }
        if (hasValidText) resetSilenceTimer();
        if (isMountedRefRef.current?.current) {
          setInputBuffer(currentTranscript);
        }
      };

      recognition.start();
    } catch (err) {
      console.error('[useScrambleInteractions] Mic start error:', err);
      stopRecognitionSafely(true);
      showToastRef.current('Không thể khởi động Micro.', 'error');
    }
  }, [
    gameState.isCorrect,
    isGenerating,
    isListening,
    isPaused,
    safeLang,
    setInputBuffer,
    stopRecognitionSafely
  ]);

  // ==========================================================================
  // 4. KÉO THẢ CHUỘT & CẢM ỨNG (DRAG & DROP + TOUCH DRAG)
  // ==========================================================================

  /**
   * @param {any} e
   * @param {number} index
   */
  const onDragStart = useCallback(
    (e, index) => {
      if (isPaused || isGenerating || gameState.isCorrect !== null) return;
      dragItemRef.current = index;
      if (e?.currentTarget) {
        e.currentTarget.classList.add('opacity-50');
      }
    },
    [gameState.isCorrect, isGenerating, isPaused]
  );

  /**
   * @param {any} _e
   * @param {number} index
   */
  const onDragEnter = useCallback(
    (_e, index) => {
      if (isPaused || isGenerating || gameState.isCorrect !== null) return;
      dragOverItemRef.current = index;
    },
    [gameState.isCorrect, isGenerating, isPaused]
  );

  /** @param {any} e */
  const onDragEnd = useCallback(
    (e) => {
      if (e?.currentTarget) {
        e.currentTarget.classList.remove('opacity-50');
      }
      const draggedIdx = dragItemRef.current;
      const overIdx = dragOverItemRef.current;
      dragItemRef.current = null;
      dragOverItemRef.current = null;

      if (
        draggedIdx === null ||
        overIdx === null ||
        draggedIdx === overIdx ||
        isPaused ||
        isGenerating ||
        gameState.isCorrect !== null
      ) {
        return;
      }

      setGameState((prev) => {
        if (prev.isCorrect !== null || !Array.isArray(prev.userAnswer)) {
          return prev;
        }
        if (
          draggedIdx < 0 ||
          draggedIdx >= prev.userAnswer.length ||
          overIdx < 0 ||
          overIdx >= prev.userAnswer.length
        ) {
          return prev;
        }
        const newList = [...prev.userAnswer];
        const [draggedItem] = newList.splice(draggedIdx, 1);
        newList.splice(overIdx, 0, draggedItem);
        return { ...prev, userAnswer: newList };
      });
      scheduleAutoSave();
    },
    [gameState.isCorrect, isGenerating, isPaused, scheduleAutoSave, setGameState]
  );

  /**
   * @param {any} e
   * @param {number} index
   */
  const onTouchStart = useCallback(
    (e, index) => {
      if (isPaused || isGenerating || gameState.isCorrect !== null) return;
      const touch = e?.touches?.[0];
      const target = e?.currentTarget;
      if (!touch || !target) return;

      clearActiveDragStyles();
      dragItemRef.current = index;
      dragOverItemRef.current = null;

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        navigator.vibrate(20);
      }

      activeDragElementRef.current = target;
      activeDragRingClassRef.current = activeRingClass;
      touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };

      target.style.transition = 'none';
      target.style.zIndex = '1000';
      target.style.position = 'relative';
      target.classList.add(
        'opacity-80',
        'scale-110',
        'shadow-2xl',
        'ring-2',
        activeRingClass
      );
    },
    [
      activeRingClass,
      clearActiveDragStyles,
      gameState.isCorrect,
      isGenerating,
      isPaused
    ]
  );

  /** @param {any} e */
  const onTouchMove = useCallback(
    (e) => {
      const el = activeDragElementRef.current;
      const touch = e?.touches?.[0];
      if (isPaused || isGenerating || !el || !touch) return;

      const dx = touch.clientX - touchStartPosRef.current.x;
      const dy = touch.clientY - touchStartPosRef.current.y;
      el.style.transform =
        'translate(' + String(dx) + 'px, ' + String(dy) + 'px)';

      if (typeof document === 'undefined') return;
      const prevDisplay = el.style.display;
      el.style.display = 'none';
      const targetUnderFinger = document.elementFromPoint(
        touch.clientX,
        touch.clientY
      );
      el.style.display = prevDisplay;

      if (targetUnderFinger) {
        const item = targetUnderFinger.closest('[data-drag-index]');
        if (item) {
          const index = parseInt(
            item.getAttribute('data-drag-index') || '',
            10
          );
          if (!Number.isNaN(index) && index !== dragItemRef.current) {
            dragOverItemRef.current = index;
          }
        }
      }
    },
    [isGenerating, isPaused]
  );

  /** @param {any} e */
  const onTouchEnd = useCallback(
    (e) => {
      clearActiveDragStyles();
      onDragEnd(e);
    },
    [clearActiveDragStyles, onDragEnd]
  );

  // ==========================================================================
  // 5. GIẢI THÍCH NGỮ PHÁP AI ON-DEMAND (CHỐNG RACE CONDITION & TOKEN AN TOÀN)
  // ==========================================================================
  const handleExplain = useCallback(async () => {
    const originTerm = String(gameState.origin?.term || '').trim();
    if (isGenerating || !originTerm) return;

    setShowExplainModal(true);
    if (aiExplanation || isAiExplaining) return;

    const currentApiKey = resolveActiveApiKey(apiKey);
    if (!currentApiKey) {
      setAiExplanation(
        'Chưa cấu hình API Key. Vui lòng thêm API Key để dùng tính năng Phân tích Ngữ pháp.'
      );
      return;
    }

    explainRunIdRef.current += 1;
    const runId = explainRunIdRef.current;
    setIsAiExplaining(true);

    try {
      const result = await runWithTimeout(
        explainSentenceGrammar(originTerm, safeLang, currentApiKey),
        getScrambleAiTimeoutMs(),
        'Scramble explainSentenceGrammar'
      );

      if (result && typeof result === 'object' && result._tokenUsage) {
        safeAddTotalTokens(result._tokenUsage);
      }

      if (
        !isMountedRefRef.current?.current ||
        hasExitedRefRef.current?.current ||
        explainRunIdRef.current !== runId
      ) {
        return;
      }

      const text =
        typeof result === 'string'
          ? result
          : String(result?.text || 'Không có dữ liệu phân tích.');
      setAiExplanation(text);
    } catch (err) {
      if (
        !isMountedRefRef.current?.current ||
        hasExitedRefRef.current?.current ||
        explainRunIdRef.current !== runId
      ) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err || '');
      setAiExplanation('Lỗi kết nối AI: ' + errMsg);
    } finally {
      if (
        isMountedRefRef.current?.current &&
        explainRunIdRef.current === runId
      ) {
        setIsAiExplaining(false);
      }
    }
  }, [
    aiExplanation,
    apiKey,
    gameState.origin?.term,
    isAiExplaining,
    isGenerating,
    safeLang
  ]);

  // ==========================================================================
  // 6. VÒNG ĐỜI CHUYỂN VÒNG, TẠM DỪNG, TOUCHCANCEL & UNMOUNT CLEANUP
  // ==========================================================================
  const resetInteractionsForRound = useCallback(() => {
    explainRunIdRef.current += 1;
    stopRecognitionSafely(true);
    resetActiveDragElement();
    if (isMountedRefRef.current?.current) {
      setShowExplainModal(false);
      setAiExplanation(null);
      setIsAiExplaining(false);
    }
  }, [resetActiveDragElement, stopRecognitionSafely]);

  const cleanupInteractions = useCallback(() => {
    explainRunIdRef.current += 1;
    stopRecognitionSafely(true);
    resetActiveDragElement();
  }, [resetActiveDragElement, stopRecognitionSafely]);

  // Tự động dừng Micro và gỡ thẻ đang kéo nếu người chơi tạm dừng game
  useEffect(() => {
    if (!isPaused) return;
    if (isListening || recognitionRef.current) {
      stopRecognitionSafely(false);
    }
    resetActiveDragElement();
  }, [isPaused, isListening, resetActiveDragElement, stopRecognitionSafely]);

  // Bắt sự kiện hệ thống `touchcancel` / `blur` để chống kẹt thẻ kéo cảm ứng
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleCancelDrag = () => {
      if (activeDragElementRef.current) {
        resetActiveDragElement();
      }
    };
    window.addEventListener('touchcancel', handleCancelDrag);
    window.addEventListener('blur', handleCancelDrag);
    return () => {
      window.removeEventListener('touchcancel', handleCancelDrag);
      window.removeEventListener('blur', handleCancelDrag);
    };
  }, [resetActiveDragElement]);

  // Dọn sạch tuyệt đối tài nguyên Micro / Drag / Explain khi unmount
  useEffect(() => {
    return () => {
      cleanupInteractions();
    };
  }, [cleanupInteractions]);

  return {
    isListening,
    toggleMic,
    stopRecognitionSafely,
    showExplainModal,
    setShowExplainModal,
    aiExplanation,
    isAiExplaining,
    handleExplain,
    onDragStart,
    onDragEnter,
    onDragEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    resetInteractionsForRound,
    cleanupInteractions
  };
};