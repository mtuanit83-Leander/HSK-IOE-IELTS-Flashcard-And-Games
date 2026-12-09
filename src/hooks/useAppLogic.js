// ============================================================================
// FILE 83/93: src/hooks/useAppLogic.js
// NGUỒN GỐC: Tầng 6 - Block 6.4 (Thin Facade Switchboard — Sóng 2)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:43 (GMT+7)
// NHIỆM VỤ: Vỏ Facade Tổng đài điều phối toàn cục ("Switchboard"), lắp ráp
//           3 mô-đun lõi vừa tách Sóng 2 trong `src/hooks/app/`:
//           - `useSpeechController` (83a): Giọng Hệ thống tách EN/ZH, Khiên WAV
//             10Hz 15s, `speak()`, `stopSpeaking()` & `handleTestBackgroundAudio`.
//           - `useRetryBagManager` (83b): Túi Nháp Toàn Cục 10/10 Mini-Games
//             khớp 1:1 với `db.js`, hàng đợi ghi StrictMode đa phân vùng ngôn ngữ.
//           - `useLearnNavigation` (83c): Điều hướng nền 0ms bọc thép `fromIndex`
//             (diệt triệt để lỗi nhảy số lẻ 1 -> 3 -> 5...), Auto-Play Controls,
//             MediaSession, WakeLock, Mute/Shuffle & Phím tắt Learn Mode.
//           Đồng thời hợp nhất trọn vẹn 6 Sub-Hooks chuyên trách (`useAiLogic
//           Ver 2.0`, `useDataIO`, `useStudyProgress`, `useAiCurator`,
//           `useExamLogic`, `useExamPoolLogic`) và Universal Review Router,
//           giữ nguyên 100% hợp đồng API cho `AppContext` & 89 tệp còn lại,
//           sạch 0/0/0/0 Radar & 0 lỗi `tsc -p jsconfig.json --noEmit`.
// ============================================================================

import { useRef, useCallback, useMemo } from 'react';
import { UI_TEXT } from '@/config/i18n';
import { STORAGE_KEYS } from '@/config/constants';
import { Utils } from '@/utils/helpers';
import { FcDB } from '@/services/db';
import { useSpeechController } from './app/useSpeechController';
import { useRetryBagManager } from './app/useRetryBagManager';
import { useLearnNavigation } from './app/useLearnNavigation';
import { useAiLogic } from './useAiLogic';
import { useDataIO } from './useDataIO';
import { useStudyProgress } from './useStudyProgress';
import { useAiCurator } from './useAiCurator';
import { useExamLogic } from './useExamLogic';
import { useExamPoolLogic } from './useExamPoolLogic';

/**
 * Chuẩn hóa khóa văn bản theo Unicode NFC + trim + lowercase (phục vụ đối chiếu Sổ tay)
 * @param {any} val
 * @returns {string}
 */
const normalizeTermKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

// ============================================================================
// MAIN FACADE HOOK: useAppLogic (Ver 2.0)
// ============================================================================
/**
 * Tổng đài điều phối toàn cục (Switchboard) kết nối CoreState, 3 App Controllers & 6 Sub-Hooks
 * @param {Record<string, any>} core
 */
export const useAppLogic = (core) => {
  // 1. LẤY CORE STATE & STABLE SETTERS
  const {
    viewMode,
    lang,
    uiLang,
    cards,
    notebook,
    apiKey,
    currentCardIndex,
    isFlipped,
    isAutoPlaying,
    isShuffle,
    isAutoMode,
    isFlipLocked,
    settings,
    voices,
    globalRetryBag,
    aiHarvestPool,
    isDbReady,
    // Setters ổn định từ useState (không bao giờ đổi tham chiếu khi re-render)
    setToast,
    setIsFlipped,
    setIsContentHidden,
    setCards,
    setCurrentCardIndex,
    setIsAutoPlaying,
    setIsAutoMode,
    setIsBatterySaverMode,
    setIsMuted,
    setIsShuffle,
    setIsAiEnrichAll,
    setGlobalRetryBag,
    setIncorrectList,
    setShowIncorrectModal,
    setIsStudyingNotebook,
    setShowNotebook,
    setStudySourceName,
    setViewMode,
    setShowHelp,
    setWordSelectTarget,
    setShowHanziSelector,
    setCurrentHanziChar,
    setShowHanziWriter,
    setIsFlipLocked,
    setShowSettings,
    setShowAiConfigModal,
    setShowApiKeyModal,
    setShowWordSelect,
    setShowSaveLoadModal,
    setShowExamPoolManager,
    setIsGamePlaying,
    // Refs ổn định
    audioTimeoutRef,
    autoPlayTimeoutRef
  } = core;

  // Derived State
  const mainColor = lang === 'zh' ? 'red' : 'sky';
  const isCurrentCardInNotebookDerived = useMemo(() => {
    const currentTermKey = normalizeTermKey(cards?.[currentCardIndex]?.term);
    if (!currentTermKey || !Array.isArray(notebook)) return false;
    return notebook.some((n) => normalizeTermKey(n?.term) === currentTermKey);
  }, [cards, currentCardIndex, notebook]);

  // Theo dõi trạng thái mở Modal qua Ref để không phải gỡ/gắn lại keydown listener liên tục
  const isAnyModalOpenRef = useRef(false);
  isAnyModalOpenRef.current = Boolean(
    core.showSettings ||
      core.showApiKeyModal ||
      core.showNotebook ||
      core.showManual ||
      core.showLinkManager ||
      core.showWordSelect ||
      core.showMastered ||
      core.showIncorrectModal ||
      core.showHelp ||
      core.showHanziSelector ||
      core.showHanziWriter ||
      core.showSaveLoadModal ||
      core.showAiChat ||
      core.showExamPoolManager ||
      core.showAiConfigModal
  );

  // [VÁ LỖI ĐỨT CÁP THU HOẠCH] Proxy Pattern truyền hàm thu hoạch vào useExamLogic
  const handleAutoHarvestToPoolRef = useRef(
    /** @type {((item: any, targetLang?: any, level?: any, topic?: any, typeToHarvest?: any) => void) | null} */ (
      null
    )
  );
  const harvestProxy = useCallback(
    /**
     * @param {any} item
     * @param {any} targetLang
     * @param {any} level
     * @param {any} topic
     * @param {any} typeToHarvest
     */
    (item, targetLang, level, topic, typeToHarvest) => {
      if (handleAutoHarvestToPoolRef.current) {
        handleAutoHarvestToPoolRef.current(
          item,
          targetLang,
          level,
          topic,
          typeToHarvest
        );
      }
    },
    []
  );

  // [MOCK TEST ERA] Khởi tạo ExamLogic tại cấp cao nhất để giữ State khi chuyển Tab
  const examLogic = useExamLogic(apiKey, harvestProxy);

  // Ref Isolation Pattern: Phong ấn State để dùng trong các hàm Async (Đồng bộ tức thời 0ms)
  const latestStateRef = useRef({
    cards,
    currentCardIndex,
    isFlipped,
    settings,
    isAutoPlaying,
    isFlipLocked,
    isAutoMode,
    notebook,
    incorrectList: core.incorrectList,
    mastered: core.mastered,
    isStudyingNotebook: core.isStudyingNotebook,
    studySourceName: core.studySourceName,
    isMuted: core.isMuted,
    isShuffle,
    isBatterySaverMode: core.isBatterySaverMode,
    aiHarvestPool,
    globalRetryBag,
    isDbReady,
    lang,
    dataMode: core.dataMode,
    currentLevel: core.currentLevel,
    currentTopic: core.currentTopic,
    viewMode,
    apiKey,
    aiConfig: core.aiConfig,
    isAiModeLearn: Boolean(core.isAiModeLearn),
    isAiEnrichAll: Boolean(core.isAiEnrichAll)
  });

  latestStateRef.current = {
    cards,
    currentCardIndex,
    isFlipped,
    settings,
    isAutoPlaying,
    isFlipLocked,
    isAutoMode,
    notebook,
    incorrectList: core.incorrectList,
    mastered: core.mastered,
    isStudyingNotebook: core.isStudyingNotebook,
    studySourceName: core.studySourceName,
    isMuted: core.isMuted,
    isShuffle,
    isBatterySaverMode: core.isBatterySaverMode,
    aiHarvestPool,
    globalRetryBag,
    isDbReady,
    lang,
    dataMode: core.dataMode,
    currentLevel: core.currentLevel,
    currentTopic: core.currentTopic,
    viewMode,
    apiKey,
    aiConfig: core.aiConfig,
    isAiModeLearn: Boolean(core.isAiModeLearn),
    isAiEnrichAll: Boolean(core.isAiEnrichAll)
  };

  // ==========================================================================
  // 2. UTILITY FUNCTIONS (t, showToast, getCardStyle)
  // ==========================================================================
  const t = useCallback(
    /**
     * @param {string} key
     * @param {Record<string, any>} [params={}]
     * @returns {string}
     */
    (key, params = {}) => {
      const textDict = /** @type {Record<string, any>} */ (UI_TEXT || {});
      const dict = textDict[uiLang] || textDict.en || {};
      let text = dict[key] || key;
      if (typeof text === 'string' && params && typeof params === 'object') {
        Object.keys(params).forEach((p) => {
          text = text.split(`{${p}}`).join(String(params[p] ?? ''));
        });
      }
      return text;
    },
    [uiLang]
  );

  // Chuẩn hóa Toast: luôn đảm bảo `text` là String thuần (diệt 100% bẫy Object crash React)
  const showToast = useCallback(
    /**
     * @param {any} message
     * @param {string} [type='success']
     */
    (message, type = 'success') => {
      let normalizedText = 'Thông báo';
      let normalizedType =
        typeof type === 'string' && type.trim() ? type : 'success';

      if (typeof message === 'string') {
        normalizedText = message;
      } else if (message && typeof message === 'object') {
        normalizedText = String(message.text ?? message.message ?? 'Thông báo');
        if (typeof message.type === 'string' && message.type.trim()) {
          normalizedType = message.type;
        }
      } else if (message !== null && message !== undefined) {
        normalizedText = String(message);
      }

      setToast({ text: normalizedText, type: normalizedType, id: Date.now() });
    },
    [setToast]
  );

  const getCardStyle = useCallback(
    /**
     * @param {boolean} [isBack=false]
     * @returns {Record<string, any>}
     */
    (isBack = false) => {
      const fallbackSize = isBack ? 1.25 : 3;
      const rawSize = Number(
        isBack ? settings?.backFontSize : settings?.fontSize
      );
      // Chốt chặn an toàn chống NaN, số âm hoặc cỡ chữ lệch 26rem/36rem
      const size =
        Number.isFinite(rawSize) && rawSize > 0 && rawSize <= 10
          ? rawSize
          : fallbackSize;

      /** @type {Record<string, any>} */
      const style = {
        fontSize: `${size}rem`,
        fontWeight: settings?.fontWeight || 'bold'
      };
      switch (settings?.fontFamily) {
        case 'serif':
          style.fontFamily = '"Noto Serif SC", serif';
          break;
        case 'kaiti':
          style.fontFamily =
            '"KaiTi", "STKaiti", "楷体", "LXGW WenKai Lite", serif';
          break;
        case 'callig':
          style.fontFamily = '"Long Cang", cursive';
          break;
        default:
          style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
      }
      return style;
    },
    [settings]
  );

  // ==========================================================================
  // 3. LẮP RÁP 3 BỘ ĐIỀU KHIỂN LÕI TÁCH SÓNG 2 (`src/hooks/app/*`)
  // ==========================================================================
  const { speak, stopSpeaking, handleTestBackgroundAudio } =
    useSpeechController({
      voices,
      latestStateRef,
      audioTimeoutRef,
      autoPlayTimeoutRef
    });

  const {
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
  } = useLearnNavigation({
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
  });

  const { addToRetryBag, removeFromRetryBag } = useRetryBagManager({
    globalRetryBag,
    isDbReady,
    latestStateRef,
    setGlobalRetryBag
  });

  // ==========================================================================
  // 4. LẮP RÁP 5 SUB-HOOKS CHUYÊN TRÁCH (AI, DATA I/O, PROGRESS, CURATOR, POOL)
  // ==========================================================================
  const aiLogic = useAiLogic(core, latestStateRef, {
    speak,
    handleNext,
    advanceCardForBackground,
    showToast,
    stopSpeaking
  });

  const sharedCallbacks = {
    t,
    showToast,
    handleNext,
    processAiQueue: aiLogic.processAiQueue
  };

  const dataIO = useDataIO(core, latestStateRef, { t, showToast });
  const studyProgress = useStudyProgress(core, latestStateRef, sharedCallbacks);
  const aiCurator = useAiCurator(core, latestStateRef, { t, showToast });
  const examPoolLogic = useExamPoolLogic(core, sharedCallbacks);

  // Đồng bộ hàm thu hoạch vào Ref Proxy cho useExamLogic
  handleAutoHarvestToPoolRef.current = examPoolLogic.handleAutoHarvestToPool;

  // ==========================================================================
  // 5. UI ORCHESTRATION & UNIVERSAL REVIEW ROUTER (MEMOIZED)
  // ==========================================================================
  const handleOpenSettings = useCallback(
    () => setShowSettings(true),
    [setShowSettings]
  );
  const handleCloseSettings = useCallback(
    () => setShowSettings(false),
    [setShowSettings]
  );
  const handleOpenAiConfig = useCallback(
    () => setShowAiConfigModal(true),
    [setShowAiConfigModal]
  );

  const onMissingKey = useCallback(() => {
    showToast('Cần Google Gemini API Key', 'warning');
    setShowApiKeyModal(true);
  }, [setShowApiKeyModal, showToast]);

  const handleOpenWordSelector = useCallback(
    /** @param {any} [payload] */
    (payload = undefined) => {
      let targetData;
      if (payload && typeof payload === 'object' && payload.isSmartTarget) {
        targetData = payload;
      } else if (typeof payload === 'string' && payload.trim() !== '') {
        targetData = payload;
      } else {
        const s = latestStateRef.current;
        targetData = s.cards?.[s.currentCardIndex]?.term || '';
      }
      setWordSelectTarget(targetData);
      setShowWordSelect(true);
    },
    [setShowWordSelect, setWordSelectTarget]
  );

  const handleOpenIncorrect = useCallback(
    () => setShowIncorrectModal(true),
    [setShowIncorrectModal]
  );
  const handleCloseIncorrect = useCallback(
    () => setShowIncorrectModal(false),
    [setShowIncorrectModal]
  );

  const handleRemoveAllIncorrect = useCallback(() => {
    const safeLang = latestStateRef.current.lang === 'zh' ? 'zh' : 'en';
    setIncorrectList([]);
    const incorrectKey =
      (STORAGE_KEYS?.INCORRECT_LIST || 'fc_incorrect_list') + '_' + safeLang;
    if (FcDB && typeof FcDB.set === 'function') {
      FcDB.set(incorrectKey, []).catch(() => {});
    }
    showToast('Đã xóa toàn bộ danh sách cần nhớ', 'success');
    setShowIncorrectModal(false);
  }, [setIncorrectList, setShowIncorrectModal, showToast]);

  // ROUTER ÔN TẬP VẠN NĂNG (UNIVERSAL REVIEW ROUTER — ĐỒNG BỘ GameView Ver 1.5)
  const handleReviewWithGame = useCallback(
    /**
     * @param {string} gameType
     * @param {Array<any>} sourceData
     * @param {string} sourceName
     */
    (gameType, sourceData, sourceName) => {
      if (!Array.isArray(sourceData) || sourceData.length === 0) {
        showToast('Không có dữ liệu để ôn tập!', 'warning');
        return;
      }

      resetLearnPlaybackState();
      // Đổi ngữ cảnh sang Sổ tay/Lỗi sai hoặc Tab Game -> dừng ngay Công tắc 2 (V6.0)
      if (typeof setIsAiEnrichAll === 'function') {
        setIsAiEnrichAll(false);
      }

      const currentShuffle = latestStateRef.current.isShuffle;
      let targetList = [...sourceData];
      if (currentShuffle) targetList = Utils.shuffleArray(targetList);
      setCards(targetList);
      setIsStudyingNotebook(true);

      setShowNotebook(false);
      setShowIncorrectModal(false);

      if (gameType === 'flashcard') {
        setStudySourceName(sourceName);
        setViewMode('learn');
        setCurrentCardIndex(0);
        showToast(
          currentShuffle
            ? `Đã trộn ngẫu nhiên ${sourceName}!`
            : `Đang học ${sourceName}!`
        );
      } else {
        /** @type {Record<string, string>} */
        const gameNames = {
          match: 'Nối Ô',
          scramble: 'Ghép Câu',
          quiz: 'Trắc Nghiệm',
          fillblank: 'Điền Từ',
          spotmistake: 'Tìm Lỗi Sai',
          oddoneout: 'Từ Khác Loại',
          imagequiz: 'Đoán Hình',
          pronunciation: 'Ngữ Âm',
          listening: 'Nghe Hiểu',
          reading: 'Đọc Hiểu'
        };
        const suffix = gameNames[gameType] || gameType;
        setStudySourceName(`${sourceName} (${suffix})`);
        setViewMode('game');

        if (typeof window !== 'undefined') {
          const route = `${gameType}_setup`;
          /** @type {any} */ (window).__pendingGameRoute = route;
          try {
            window.dispatchEvent(
              new CustomEvent('fc-pending-game-route', { detail: route })
            );
          } catch {
            // Fallback an toàn cho trình duyệt cũ
          }
        }
        showToast(`Chuyển sang Game để ôn tập ${sourceName}!`);
      }
    },
    [
      resetLearnPlaybackState,
      setCards,
      setCurrentCardIndex,
      setIsAiEnrichAll,
      setIsStudyingNotebook,
      setShowIncorrectModal,
      setShowNotebook,
      setStudySourceName,
      setViewMode,
      showToast
    ]
  );

  const handleExitStudyMode = useCallback(() => {
    resetLearnPlaybackState();
    // Thoát chế độ ôn tập Sổ tay về danh sách gốc -> dừng ngay Công tắc 2 (V6.0)
    if (typeof setIsAiEnrichAll === 'function') {
      setIsAiEnrichAll(false);
    }
    const s = latestStateRef.current;
    const safeLang = s.lang === 'zh' ? 'zh' : 'en';
    const savedData = Utils?.safeJsonParse('fc_data_' + safeLang, []);
    let targetList = Array.isArray(savedData) ? savedData : [];
    if (s.isShuffle) targetList = Utils.shuffleArray([...targetList]);
    setCards(targetList);
    setStudySourceName(null);
    setIsStudyingNotebook(false);
    setCurrentCardIndex(0);
    showToast('Đã thoát chế độ ôn tập, quay lại danh sách gốc', 'info');
  }, [
    resetLearnPlaybackState,
    setCards,
    setCurrentCardIndex,
    setIsAiEnrichAll,
    setIsStudyingNotebook,
    setStudySourceName,
    showToast
  ]);

  const handleOpenHelp = useCallback(() => setShowHelp(true), [setShowHelp]);
  const handleCloseHelp = useCallback(() => setShowHelp(false), [setShowHelp]);
  const handleOpenSaveLoad = useCallback(
    () => setShowSaveLoadModal(true),
    [setShowSaveLoadModal]
  );
  const handleCloseSaveLoad = useCallback(
    () => setShowSaveLoadModal(false),
    [setShowSaveLoadModal]
  );

  const handleOpenHanziStudy = useCallback(
    /** @param {any} [textOrEvent] */
    (textOrEvent = undefined) => {
      const s = latestStateRef.current;
      const text =
        typeof textOrEvent === 'string'
          ? textOrEvent
          : s.cards?.[s.currentCardIndex]?.term || '';
      setWordSelectTarget(text);
      setShowHanziSelector(true);
    },
    [setShowHanziSelector, setWordSelectTarget]
  );

  const handleCloseHanziSelector = useCallback(
    () => setShowHanziSelector(false),
    [setShowHanziSelector]
  );
  const handleStartWriting = useCallback(
    /** @param {string} char */
    (char) => {
      setCurrentHanziChar(char);
      setShowHanziSelector(false);
      setShowHanziWriter(true);
    },
    [setCurrentHanziChar, setShowHanziSelector, setShowHanziWriter]
  );
  const handleCloseHanziWriter = useCallback(
    () => setShowHanziWriter(false),
    [setShowHanziWriter]
  );

  const handleOpenExamPoolManager = useCallback(
    () => setShowExamPoolManager(true),
    [setShowExamPoolManager]
  );
  const handleCloseExamPoolManager = useCallback(
    () => setShowExamPoolManager(false),
    [setShowExamPoolManager]
  );

  // ==========================================================================
  // 6. RETURN MERGED ACTIONS (BẢO TOÀN 100% HỢP ĐỒNG API CHO TẦNG 7)
  // ==========================================================================
  return {
    state: {
      ...core,
      mainColor,
      isCurrentCardInNotebook: isCurrentCardInNotebookDerived,
      incorrectCount: core.incorrectList?.length || 0,
      enrichWorkerStatus: aiLogic.enrichWorkerStatus,
      examLogic
    },
    setters: { ...core, setIsShuffle: handleToggleShuffle },
    actions: {
      t,
      showToast,
      getCardStyle,
      speak,
      stopSpeaking,
      handleTestBackgroundAudio,
      advanceCardForBackground,
      handleNext,
      handlePrev,
      toggleAutoPlay,
      handleStopAutoPlay,
      handleJumpToCard,
      handleOpenSettings,
      handleCloseSettings,
      handleCancelSettings: handleCloseSettings,
      handleOpenAiConfig,
      onMissingKey,
      handleOpenWordSelector,
      handleNextWithToast: handleNext,
      ...aiLogic,
      toggleBatterySaver,
      handleToggleMute,
      handleOpenIncorrect,
      handleCloseIncorrect,
      handleRemoveAllIncorrect,
      handleReviewWithGame,
      handleExitStudyMode,
      handleOpenHelp,
      handleCloseHelp,
      handleOpenSaveLoad,
      handleCloseSaveLoad,
      handleOpenHanziStudy,
      handleCloseHanziSelector,
      handleStartWriting,
      handleCloseHanziWriter,
      handleOpenExamPoolManager,
      handleCloseExamPoolManager,
      setIsGamePlaying,
      addToRetryBag,
      removeFromRetryBag,
      ...dataIO,
      ...studyProgress,
      ...aiCurator,
      ...examPoolLogic
    },
    examPoolData: examPoolLogic,
    refs: { audioTimeoutRef }
  };
};

export const Block6_4_useAppLogic = useAppLogic;

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block6_4_useAppLogic = useAppLogic;
  /** @type {any} */ (window).useAppLogic = useAppLogic;
}

export default useAppLogic;