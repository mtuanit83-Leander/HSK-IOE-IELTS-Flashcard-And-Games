// ============================================================================
// FILE 83c/93: src/hooks/app/useLearnNavigation.js
// NGUỒN GỐC: Tách Sóng 2 từ src/hooks/useAppLogic.js (Block 6.4 - Ver 1.6)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:41 (GMT+7)
// NHIỆM VỤ: Chuyên trách toàn bộ cơ chế Điều hướng & Điều khiển Học Thẻ 3D:
//           1. Điều hướng nền 0ms `advanceCardForBackground(delta, { bumpSession,
//              fromIndex })` bọc thép chốt neo `fromIndex` (diệt triệt để lỗi
//              cộng đúp nhảy số lẻ 1 -> 3 -> 5... của Auto-Play Ver 2.0).
//           2. Điều hướng thẻ thủ công (`handleNext`, `handlePrev`,
//              `handleJumpToCard`) quản lý sạch timer 150ms chống stale snapshot.
//           3. Điều khiển Auto-Play (`toggleAutoPlay`, `handleStopAutoPlay`,
//              `resetLearnPlaybackState`), tự dừng sạch khi rời Learn Mode & tắt
//              Công tắc 2 (`isAiEnrichAll`) theo kỷ luật V6.0.
//           4. Đồng bộ Màn hình khóa / Tai nghe Bluetooth (`MediaSession`),
//              Chế độ Rảnh tay OLED (`toggleBatterySaver` + tự khôi phục
//              `WakeLock` qua `visibilitychange`), `handleToggleMute`,
//              `handleToggleShuffle` (bảo toàn Công tắc 2) và Phím tắt bàn phím
//              Learn Mode có bảo vệ bộ gõ IME (`!e.isComposing`), sạch 0/0/0/0
//              Radar & 0 lỗi `tsc -p jsconfig.json --noEmit`.
// ============================================================================

import { useRef, useEffect, useCallback } from 'react';
import { Utils } from '@/utils/helpers';
import { BackgroundAudioEngine } from '@/services/backgroundAudioEngine';
import { playTing, stopShieldImmediately } from './useSpeechController';

/**
 * @typedef {Object} LearnNavigationParams
 * @property {string} viewMode
 * @property {import('react').MutableRefObject<Record<string, any>>} latestStateRef
 * @property {import('react').MutableRefObject<boolean>} isAnyModalOpenRef
 * @property {(text: any, rate?: any, voice?: any, onEnd?: any) => void} speak
 * @property {() => void} stopSpeaking
 * @property {(message: any, type?: string) => void} showToast
 * @property {import('react').Dispatch<import('react').SetStateAction<any>>} setCards
 * @property {import('react').Dispatch<import('react').SetStateAction<number>>} setCurrentCardIndex
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsFlipped
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsContentHidden
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsAutoPlaying
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsAutoMode
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsBatterySaverMode
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsMuted
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsShuffle
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setIsFlipLocked
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>> | undefined} [setIsAiEnrichAll]
 */

/**
 * Hook chuyên trách Điều hướng thẻ, Auto-Play Controls, MediaSession, WakeLock,
 * Mute/Shuffle và Phím tắt cho chế độ Học Thẻ (`viewMode === 'learn'`)
 * @param {LearnNavigationParams} params
 */
export const useLearnNavigation = ({
  viewMode,
  latestStateRef,
  isAnyModalOpenRef,
  speak,
  stopSpeaking,
  showToast,
  setCards,
  setCurrentCardIndex,
  setIsFlipped,
  setIsContentHidden,
  setIsAutoPlaying,
  setIsAutoMode,
  setIsBatterySaverMode,
  setIsMuted,
  setIsShuffle,
  setIsFlipLocked,
  setIsAiEnrichAll
}) => {
  const navTimeoutsRef = useRef(
    /** @type {Set<ReturnType<typeof setTimeout>>} */ (new Set())
  );
  const prevViewModeRef = useRef(viewMode);

  // ==========================================================================
  // 1. QUẢN LÝ TIMER ĐIỀU HƯỚNG & DỌN DẸP PHIÊN PHÁT LEARN MODE
  // ==========================================================================
  const clearPendingNavTimeouts = useCallback(() => {
    navTimeoutsRef.current.forEach((id) => clearTimeout(id));
    navTimeoutsRef.current.clear();
  }, []);

  const scheduleNavTimeout = useCallback(
    /**
     * @param {() => void} fn
     * @param {number} [delay=150]
     */
    (fn, delay = 150) => {
      const id = setTimeout(() => {
        navTimeoutsRef.current.delete(id);
        fn();
      }, delay);
      navTimeoutsRef.current.add(id);
      return id;
    },
    []
  );

  // Dọn đồng bộ toàn bộ trạng thái Auto-Play / Lật thẻ / TTS của màn hình Học Thẻ
  const resetLearnPlaybackState = useCallback(() => {
    clearPendingNavTimeouts();
    setIsAutoPlaying(false);
    setIsAutoMode(false);
    setIsFlipped(false);
    setIsContentHidden(false);
    BackgroundAudioEngine.stop();
    stopSpeaking();
  }, [
    clearPendingNavTimeouts,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    setIsFlipped,
    stopSpeaking
  ]);

  // Tự động dừng Auto-Play, TTS & Công tắc 2 (V6.0) khi người dùng rời màn hình Học Thẻ
  useEffect(() => {
    if (prevViewModeRef.current === 'learn' && viewMode !== 'learn') {
      resetLearnPlaybackState();
      if (typeof setIsAiEnrichAll === 'function') {
        setIsAiEnrichAll(false);
      }
    }
    prevViewModeRef.current = viewMode;
  }, [viewMode, resetLearnPlaybackState, setIsAiEnrichAll]);

  // Tự động xin lại WakeLock khi quay lại màn hình (nếu đang bật Chế độ Rảnh tay OLED)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        latestStateRef.current?.isBatterySaverMode
      ) {
        Utils.requestWakeLock().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [latestStateRef]);

  // Cleanup toàn bộ timer, Audio nền & Khiên âm thanh khi unmount
  useEffect(() => {
    return () => {
      clearPendingNavTimeouts();
      BackgroundAudioEngine.stop();
      stopSpeaking();
    };
  }, [clearPendingNavTimeouts, stopSpeaking]);

  // ==========================================================================
  // 2. ĐIỀU HƯỚNG THẺ NỀN 0ms (BỌC THÉP `fromIndex`) & THỦ CÔNG
  // ==========================================================================
  // Chuyển thẻ 0ms KHÔNG gọi stop()/stopSpeaking() để giữ phiên <audio> nền sống liên tục:
  // - Khi vòng lặp `while` tự hành của `useAutoPlayEngine.js` gọi:
  //   `advanceCardForBackground(1, { bumpSession: false, fromIndex: loopIndex })`
  //   -> luôn tính bước nhảy từ đúng chốt neo `fromIndex` vừa phát xong (khóa cứng
  //   nhịp tiến từng thẻ 1 -> 2 -> 3 -> 4 -> 5, triệt tiêu 100% lỗi cộng đúp +2).
  // - Khi người dùng bấm Next/Prev thủ công hoặc nút |<< >>| trên Màn hình khóa:
  //   `bumpSession: true` -> ngắt ngay thẻ đang phát để nhảy tức thì sang thẻ mới.
  const advanceCardForBackground = useCallback(
    /**
     * @param {number} [delta=1]
     * @param {{ bumpSession?: boolean, fromIndex?: number | null }} [options={}]
     * @returns {number | null}
     */
    (delta = 1, options = {}) => {
      clearPendingNavTimeouts();
      if (options?.bumpSession) {
        BackgroundAudioEngine.bumpSession();
      }
      setIsFlipped(false);
      setIsContentHidden(false);
      if (latestStateRef.current) {
        latestStateRef.current.isFlipped = false;
      }

      const {
        cards: currentCards,
        isShuffle: currentShuffle,
        currentCardIndex: idx
      } = latestStateRef.current || {};

      if (!Array.isArray(currentCards) || currentCards.length === 0) {
        return null;
      }

      const len = currentCards.length;
      const hasExplicitFromIndex =
        typeof options?.fromIndex === 'number' &&
        Number.isInteger(options.fromIndex) &&
        options.fromIndex >= 0 &&
        options.fromIndex < len;

      const safeIdx = hasExplicitFromIndex
        ? /** @type {number} */ (options.fromIndex)
        : typeof idx === 'number' &&
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < len
        ? idx
        : 0;

      /** @type {number} */
      let nextIdx = 0;

      if (delta < 0) {
        nextIdx = (((safeIdx - 1) % len) + len) % len;
        if (latestStateRef.current) {
          latestStateRef.current.currentCardIndex = nextIdx;
        }
        setCurrentCardIndex(nextIdx);
        return nextIdx;
      }

      if (currentShuffle) {
        if (safeIdx >= len - 1) {
          const reshuffled = Utils.shuffleArray([...currentCards]);
          if (latestStateRef.current) {
            latestStateRef.current.cards = reshuffled;
            latestStateRef.current.currentCardIndex = 0;
          }
          setCards(reshuffled);
          setCurrentCardIndex(0);
          showToast('Đã đi hết 1 vòng! Đang xáo trộn lại bộ bài.', 'info');
          return 0;
        }
        nextIdx = Math.min(safeIdx + 1, len - 1);
        if (latestStateRef.current) {
          latestStateRef.current.currentCardIndex = nextIdx;
        }
        setCurrentCardIndex(nextIdx);
        return nextIdx;
      }

      nextIdx = (safeIdx + 1) % len;
      if (latestStateRef.current) {
        latestStateRef.current.currentCardIndex = nextIdx;
      }
      setCurrentCardIndex(nextIdx);
      return nextIdx;
    },
    [
      clearPendingNavTimeouts,
      latestStateRef,
      setCards,
      setCurrentCardIndex,
      setIsContentHidden,
      setIsFlipped,
      showToast
    ]
  );

  const handleNext = useCallback(() => {
    const s = latestStateRef.current || {};
    if (
      s.isAutoPlaying &&
      s.settings?.backgroundAudioMode !== false &&
      BackgroundAudioEngine.isSupported()
    ) {
      advanceCardForBackground(1, { bumpSession: true });
      return;
    }

    clearPendingNavTimeouts();
    setIsFlipped(false);
    setIsContentHidden(false);
    stopSpeaking();

    scheduleNavTimeout(() => {
      const {
        cards: currentCards,
        isShuffle: currentShuffle,
        currentCardIndex: idx
      } = latestStateRef.current || {};

      if (!Array.isArray(currentCards) || currentCards.length === 0) return;

      if (currentShuffle) {
        if (idx >= currentCards.length - 1) {
          const reshuffled = Utils.shuffleArray([...currentCards]);
          setCards(reshuffled);
          setCurrentCardIndex(0);
          showToast('Đã đi hết 1 vòng! Đang xáo trộn lại bộ bài.', 'info');
        } else {
          setCurrentCardIndex((/** @type {number} */ prev) =>
            Math.min(prev + 1, currentCards.length - 1)
          );
        }
      } else {
        setCurrentCardIndex(
          (/** @type {number} */ prev) => (prev + 1) % currentCards.length
        );
      }
    }, 150);
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    latestStateRef,
    scheduleNavTimeout,
    setCards,
    setCurrentCardIndex,
    setIsContentHidden,
    setIsFlipped,
    showToast,
    stopSpeaking
  ]);

  const handlePrev = useCallback(() => {
    const s = latestStateRef.current || {};
    if (
      s.isAutoPlaying &&
      s.settings?.backgroundAudioMode !== false &&
      BackgroundAudioEngine.isSupported()
    ) {
      advanceCardForBackground(-1, { bumpSession: true });
      return;
    }

    clearPendingNavTimeouts();
    setIsFlipped(false);
    setIsContentHidden(false);
    stopSpeaking();

    scheduleNavTimeout(() => {
      const { cards: currentCards } = latestStateRef.current || {};
      if (!Array.isArray(currentCards) || currentCards.length === 0) return;
      const len = currentCards.length;
      setCurrentCardIndex(
        (/** @type {number} */ prev) => (((prev - 1) % len) + len) % len
      );
    }, 150);
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    latestStateRef,
    scheduleNavTimeout,
    setCurrentCardIndex,
    setIsContentHidden,
    setIsFlipped,
    stopSpeaking
  ]);

  const handleJumpToCard = useCallback(
    /** @param {string | number} inputNumber */
    (inputNumber) => {
      clearPendingNavTimeouts();
      const s = latestStateRef.current || {};
      const currentCards = s.cards;
      if (!Array.isArray(currentCards) || currentCards.length === 0) return;
      const targetIndex = parseInt(String(inputNumber), 10) - 1;
      if (
        !Number.isNaN(targetIndex) &&
        targetIndex >= 0 &&
        targetIndex < currentCards.length
      ) {
        if (
          s.isAutoPlaying &&
          s.settings?.backgroundAudioMode !== false &&
          BackgroundAudioEngine.isSupported()
        ) {
          BackgroundAudioEngine.bumpSession();
        } else {
          stopSpeaking();
        }
        if (latestStateRef.current) {
          latestStateRef.current.currentCardIndex = targetIndex;
          latestStateRef.current.isFlipped = false;
        }
        setCurrentCardIndex(targetIndex);
        setIsFlipped(false);
        setIsContentHidden(false);
      }
    },
    [
      clearPendingNavTimeouts,
      latestStateRef,
      setCurrentCardIndex,
      setIsContentHidden,
      setIsFlipped,
      stopSpeaking
    ]
  );

  // ==========================================================================
  // 3. AUTO-PLAY CONTROLS, MEDIASESSION, WAKELOCK, MUTE & SHUFFLE
  // ==========================================================================
  const toggleAutoPlay = useCallback(() => {
    const s = latestStateRef.current || {};
    if (s.isAutoPlaying) {
      clearPendingNavTimeouts();
      setIsAutoPlaying(false);
      setIsContentHidden(false);
      BackgroundAudioEngine.stop();
      stopSpeaking();
    } else {
      const useBgAudio = Boolean(
        s.settings?.backgroundAudioMode !== false &&
          BackgroundAudioEngine.isSupported()
      );
      if (useBgAudio) {
        // Tắt fc_tingAudio cũ & mở khóa thẻ <audio> bất tử ngay trong cú chạm Play (iOS/Android/Desktop)
        stopShieldImmediately();
        BackgroundAudioEngine.unlockFromUserGesture();
      } else if (!s.isMuted) {
        playTing();
      }
      setIsAutoMode(true);
      setIsAutoPlaying(true);
      setIsContentHidden(false);
      showToast(
        useBgAudio
          ? 'Bắt đầu tự động phát (Hỗ trợ tắt màn hình)'
          : 'Bắt đầu tự động phát',
        'success'
      );
    }
  }, [
    clearPendingNavTimeouts,
    latestStateRef,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    showToast,
    stopSpeaking
  ]);

  const handleStopAutoPlay = useCallback(() => {
    resetLearnPlaybackState();
    setCurrentCardIndex(0);
    showToast('Đã dừng và quay về đầu!', 'info');
  }, [resetLearnPlaybackState, setCurrentCardIndex, showToast]);

  // Đăng ký nút điều khiển Màn hình khóa, Tai nghe Bluetooth, Media Keys & bắt OS Pause
  useEffect(() => {
    BackgroundAudioEngine.setMediaHandlers({
      onPlay: () => {
        const s = latestStateRef.current || {};
        if (s.viewMode !== 'learn') return;
        if (!s.isAutoPlaying) {
          stopShieldImmediately();
          BackgroundAudioEngine.unlockFromUserGesture();
          setIsAutoMode(true);
          setIsAutoPlaying(true);
          setIsContentHidden(false);
        }
      },
      onPause: () => {
        if (latestStateRef.current?.isAutoPlaying) {
          clearPendingNavTimeouts();
          setIsAutoPlaying(false);
          setIsContentHidden(false);
          BackgroundAudioEngine.stop();
          stopSpeaking();
        }
      },
      onStop: () => {
        handleStopAutoPlay();
      },
      onNext: () => {
        const s = latestStateRef.current || {};
        if (s.viewMode !== 'learn') return;
        if (s.isAutoPlaying) {
          advanceCardForBackground(1, { bumpSession: true });
        } else {
          handleNext();
        }
      },
      onPrev: () => {
        const s = latestStateRef.current || {};
        if (s.viewMode !== 'learn') return;
        if (s.isAutoPlaying) {
          advanceCardForBackground(-1, { bumpSession: true });
        } else {
          handlePrev();
        }
      },
      onExternalPause: () => {
        // Hệ điều hành xác thực đã ngắt âm thanh (cuộc gọi đến, tháo tai nghe, app nhạc khác) -> đồng bộ UI
        if (latestStateRef.current?.isAutoPlaying) {
          clearPendingNavTimeouts();
          setIsAutoPlaying(false);
          setIsContentHidden(false);
          BackgroundAudioEngine.stop();
        }
      }
    });

    return () => {
      BackgroundAudioEngine.setMediaHandlers({
        onPlay: null,
        onPause: null,
        onStop: null,
        onNext: null,
        onPrev: null,
        onExternalPause: null
      });
    };
  }, [
    advanceCardForBackground,
    clearPendingNavTimeouts,
    handleNext,
    handlePrev,
    handleStopAutoPlay,
    latestStateRef,
    setIsAutoMode,
    setIsAutoPlaying,
    setIsContentHidden,
    stopSpeaking
  ]);

  const toggleBatterySaver = useCallback(async () => {
    if (!latestStateRef.current?.isBatterySaverMode) {
      setIsBatterySaverMode(true);
      try {
        await Utils.requestWakeLock();
        showToast(
          'Đã bật Chế độ Rảnh tay (Màn hình tối tiết kiệm pin)',
          'success'
        );
      } catch (err) {
        console.warn('[useLearnNavigation] WakeLock fallback:', err);
        showToast('Đã bật lớp phủ Rảnh tay tiết kiệm pin', 'info');
      }
    } else {
      setIsBatterySaverMode(false);
      try {
        await Utils.releaseWakeLock();
      } catch (err) {
        console.warn('[useLearnNavigation] Release WakeLock error:', err);
      }
    }
  }, [latestStateRef, setIsBatterySaverMode, showToast]);

  // Loại bỏ 100% side-effect khỏi React state updater & cắt Khiên âm thanh đầy đủ khi Mute
  const handleToggleMute = useCallback(() => {
    const s = latestStateRef.current || {};
    const newState = !s.isMuted;
    setIsMuted(newState);
    if (newState) {
      stopSpeaking();
      if (!s.isAutoPlaying) {
        BackgroundAudioEngine.stop();
      }
    }
    showToast(
      newState ? 'Đã tắt tiếng (Giả lập thời gian đọc)' : 'Đã bật tiếng',
      'info'
    );
  }, [latestStateRef, setIsMuted, showToast, stopSpeaking]);

  // Bảo toàn 100% Công tắc 2 đang chạy ngầm khi bật/tắt Shuffle (V6.0)
  const handleToggleShuffle = useCallback(() => {
    const s = latestStateRef.current || {};
    const nextState = !s.isShuffle;
    setIsShuffle(nextState);

    if (nextState) {
      showToast('Đã bật trộn bài', 'info');
    } else {
      resetLearnPlaybackState();
      const safeLang = s.lang === 'zh' ? 'zh' : 'en';
      /** @type {Array<any>} */
      let originalData = [];
      if (s.studySourceName && s.studySourceName.includes('Sổ tay cần nhớ')) {
        originalData = Array.isArray(s.incorrectList) ? s.incorrectList : [];
      } else if (
        (s.studySourceName && s.studySourceName.includes('Sổ tay từ vựng')) ||
        s.isStudyingNotebook
      ) {
        originalData = Array.isArray(s.notebook) ? s.notebook : [];
      } else {
        const savedList = Utils?.safeJsonParse('fc_data_' + safeLang, []);
        originalData = Array.isArray(savedList) ? savedList : [];
      }
      setCards(originalData);
      setCurrentCardIndex(0);
      showToast('Đã tắt trộn bài (Về thứ tự gốc)', 'info');
    }
  }, [
    latestStateRef,
    resetLearnPlaybackState,
    setCards,
    setCurrentCardIndex,
    setIsShuffle,
    showToast
  ]);

  // ==========================================================================
  // 4. PHÍM TẮT LEARN MODE (CHẶN CƯỚP PHÍM HỆ THỐNG, CHỐNG LẶP & BẢO VỆ IME)
  // ==========================================================================
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (viewMode !== 'learn') return;
      if (isAnyModalOpenRef.current) return;
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;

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

      switch (e.key) {
        case 'ArrowRight':
        case 'd':
        case 'D':
          handleNext();
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          handlePrev();
          break;
        case ' ':
          // Luôn preventDefault trước khi chặn e.repeat để chống cuộn trang khi giữ phím Space
          e.preventDefault();
          if (e.repeat) break;
          setIsFlipped((/** @type {boolean} */ prev) => !prev);
          break;
        case 's':
        case 'S': {
          if (e.repeat) break;
          const s = latestStateRef.current || {};
          const card = s.cards?.[s.currentCardIndex];
          if (card?.term) speak(card.term);
          break;
        }
        case 'p':
        case 'P':
          if (e.repeat) break;
          toggleAutoPlay();
          break;
        case 'm':
        case 'M':
          if (e.repeat) break;
          handleToggleMute();
          break;
        case 'r':
        case 'R':
          if (e.repeat) break;
          handleToggleShuffle();
          break;
        case 'Escape':
        case 'x':
        case 'X':
          if (e.repeat) break;
          if (
            latestStateRef.current?.isAutoPlaying ||
            latestStateRef.current?.isAutoMode
          ) {
            handleStopAutoPlay();
          }
          break;
        case 'l':
        case 'L':
          if (e.repeat) break;
          if (latestStateRef.current?.isAutoMode) {
            const nextLocked = !latestStateRef.current.isFlipLocked;
            setIsFlipLocked(nextLocked);
            showToast(
              nextLocked ? 'Đã khóa lật' : 'Đã mở khóa lật',
              'info'
            );
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    viewMode,
    isAnyModalOpenRef,
    latestStateRef,
    handleNext,
    handlePrev,
    speak,
    toggleAutoPlay,
    handleStopAutoPlay,
    handleToggleMute,
    handleToggleShuffle,
    setIsFlipped,
    setIsFlipLocked,
    showToast
  ]);

  return {
    clearPendingNavTimeouts,
    resetLearnPlaybackState,
    advanceCardForBackground,
    handleNext,
    handlePrev,
    handleJumpToCard,
    toggleAutoPlay,
    handleStopAutoPlay,
    toggleBatterySaver,
    handleToggleMute,
    handleToggleShuffle
  };
};

export default useLearnNavigation;