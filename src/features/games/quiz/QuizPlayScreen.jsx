// ============================================================================
// FILE: src/features/games/quiz/QuizPlayScreen.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 21/12/2026 - 00:14 (GMT+7)
// NHIỆM VỤ: Bộ điều phối mỏng (Thin Orchestrator) cho màn chơi Trắc Nghiệm
//           (`GamePlayScreen`), lắp ráp 3 mô-đun giao diện siêu gọn:
//           - `QuizPlayChrome.jsx` (`QuizPlayOverlays`, `QuizPlayHeader`,
//             `QuizPlayFooter` — cô lập nhịp `timeLeft` 1Hz & `resultTimer` 10Hz).
//           - `QuizQuestionPanel.jsx` (`React.memo` — 0 re-render thừa khi đếm ngược).
//           - `QuizOptionsGrid.jsx` (`React.memo` — 0 re-render thừa khi đếm ngược).
//           Tối ưu Kiến trúc Hiển thị Đa Thiết bị (6 lớp thiết bị):
//           1. Kết nối `computeQuizLayoutDensity` (`quizUiHelpers.js`) và bộ lớp
//              `.game-play-*` (`src/index.css Ver 1.1`) + gắn `shrink-0 my-auto`
//              lên `.game-play-stage` chống Safari iOS bóp chiều cao vùng cuộn.
//           2. Full-bleed không viền thừa trên Mobile & Phone Landscape; bo góc
//              sắc nét trên Tablet & Desktop trong vỏ trần `max-w-5xl`.
//           3. Bảo toàn 100% hợp đồng 49 Props từ `QuizGame.jsx`, Trắc Nghiệm
//              2 nghĩa (`splitVocabMeanings`), đồng bộ `isSentenceQuestion`,
//              Rules of Hooks, bảo vệ IME, Cycle-free DAG (`0` `export default`
//              thừa — sạch `tsc` & `Knip`).
// ============================================================================

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';
import { splitVocabMeanings } from '@/engines/gameOfflineEngine';
import { isSentenceText } from './quizPayloadNormalizer';
import {
  getQuizThemeStyle,
  normalizeNotebookKey,
  formatLevelBadge,
  computeQuizLayoutDensity
} from './quizUiHelpers';
import { QuizPlayOverlays, QuizPlayHeader, QuizPlayFooter } from './QuizPlayChrome';
import { QuizQuestionPanel } from './QuizQuestionPanel';
import { QuizOptionsGrid } from './QuizOptionsGrid';

/**
 * Màn hình chơi Trắc Nghiệm đa thiết bị (bảo toàn đủ 49 Props từ `QuizGame.jsx`).
 * @param {Object} props
 */
export const GamePlayScreen = ({
  t = undefined,
  mainColor = 'blue',
  currentQuestionData = /** @type {Record<string, any> | null} */ (null),
  streak = 0,
  gameMode = 'read',
  // Giữ prop setGameMode để tương thích ngược chữ ký (không gọi tắt vĩnh viễn chế độ Luyện nghe)
  setGameMode: _setGameMode = undefined,
  isAudioPlaying = false,
  playSequence = undefined,
  onBookmark = undefined,
  isInNotebook = false,
  onPlay = undefined,
  onPlayOption = undefined,
  selectedOptionIndex = /** @type {number | null} */ (null),
  isChecking = false,
  clickedWrongIndices = /** @type {Set<number>} */ (new Set()),
  hasStartedListening = true,
  handleAnswer = undefined,
  isAiMode = false,
  showChanceToast = false,
  isGenerating = false,
  timerMode = false,
  timeLeft = 30,
  totalTime = 30,
  isRoundStarted = true,
  onStartRound = undefined,
  onEndGame = undefined,
  onPause = undefined,
  onBack = undefined,
  feedbackType = /** @type {string | null} */ (null),
  isPaused = false,
  correctCount = 0,
  wrongCount = 0,
  onSkip = undefined,
  settings = /** @type {Record<string, any>} */ ({}),
  askMode = 'term',
  showPronun = false,
  hardMode = false,
  listenPlayCount = 0,
  sourceMode = undefined,
  config = /** @type {Record<string, any>} */ ({}),
  aiWaitTime = 0,
  resultTimer = 0,
  isResultPaused = false,
  toggleResultPause = undefined,
  isSkipGuardActive = false,
  onNext = undefined,
  aiAmmoCount = 0,
  notebook = /** @type {any[]} */ ([]),
  deckCycleInfo = /** @type {{
    enabled?: boolean,
    round?: number,
    completedCount?: number,
    totalCards?: number,
    percent?: number,
    isRetryCard?: boolean,
    isRescuedCard?: boolean
  } | null} */ (null)
}) => {
  const theme = getQuizThemeStyle(mainColor);
  const [showConfirmEnd, setShowConfirmEnd] = useState(false);

  // Đóng Modal xác nhận thoát bằng phím Escape (bảo vệ bộ gõ IME trên DOM KeyboardEvent)
  useEffect(() => {
    if (!showConfirmEnd) return undefined;
    /** @param {KeyboardEvent} e */
    const handleEscape = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setShowConfirmEnd(false);
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [showConfirmEnd]);

  // Thống nhất nguồn sourceMode dùng xuyên suốt màn hình chơi
  const effectiveSourceMode = sourceMode || config?.sourceMode || 'card';

  // Tập chỉ mục Sổ tay chuẩn hóa Unicode NFC giúp tra cứu O(1) chính xác
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      notebook.forEach((n) => {
        const key = normalizeNotebookKey(n?.term);
        if (key) set.add(key);
      });
    }
    return set;
  }, [notebook]);

  const isLocked = (timerMode && !isRoundStarted) || isPaused;
  const isReverse = askMode === 'def';
  const isReverseListen = gameMode === 'listen' && isReverse;
  const isSentenceMode = config?.dataMode === 'sentence';

  const isLimitedListen = gameMode === 'listen' && hardMode && !timerMode;
  const remainingListens = Math.max(0, 2 - (Number(listenPlayCount) || 0));
  const isListenExhausted = isLimitedListen && remainingListens <= 0;

  // Chuỗi ngoại ngữ chính dùng đồng nhất cho hiển thị, Bookmark & tra cứu Sổ tay
  const primaryForeignText =
    isSentenceMode && currentQuestionData?.question?.displaySentence
      ? String(currentQuestionData.question.displaySentence).trim()
      : String(currentQuestionData?.question?.term || '').trim();

  // Đồng bộ nhận diện Câu văn khớp 1:1 với quizQuestionFactory.js
  const isSentenceQuestion = isSentenceMode || isSentenceText(primaryForeignText);
  const shouldFormatVocabMeanings = !isReverse && !isSentenceQuestion && !isReverseListen;

  const questionText = isReverse
    ? String(currentQuestionData?.question?.definition || primaryForeignText || '...')
    : primaryForeignText || '...';

  // Tiền xử lý danh sách phương án (tối đa 2 nghĩa cho Từ Vựng chiều xuôi + bảo toàn opt.text gốc)
  const preparedOptions = useMemo(() => {
    const rawList = Array.isArray(currentQuestionData?.options)
      ? currentQuestionData.options
      : [];

    return rawList.map((opt, index) => {
      const labelChar = String.fromCharCode(65 + index);
      const optionDisplayText =
        isReverseListen && !isChecking ? `Đáp án ${labelChar}` : String(opt?.text || '');

      let mainText = optionDisplayText;
      let subText = '';
      if (shouldFormatVocabMeanings && optionDisplayText) {
        const parsedMeanings = splitVocabMeanings(optionDisplayText, 2, {
          capitalizeFirst: true
        });
        if (parsedMeanings.mainText) {
          mainText = parsedMeanings.mainText;
        }
        if (parsedMeanings.subText) {
          subText = `+ ${parsedMeanings.subText}`;
        }
      }

      const foreignWord = String((isReverse ? opt?.text : opt?.meaning) || '');
      const vietnameseMeaning = String((isReverse ? opt?.meaning : opt?.text) || '');

      return {
        opt: opt || {},
        index,
        labelChar,
        mainText,
        subText,
        textToSpeak: foreignWord,
        foreignWord,
        vietnameseMeaning
      };
    });
  }, [
    currentQuestionData?.options,
    isReverse,
    isReverseListen,
    isChecking,
    shouldFormatVocabMeanings
  ]);

  // Tính toán mật độ nội dung, lưới 2 chiều & CSS Variables Typography cho 6 lớp thiết bị
  const layoutDensity = useMemo(
    () =>
      computeQuizLayoutDensity({
        questionText,
        optionDisplayTexts: preparedOptions.map((item) => item.mainText),
        isSentenceQuestion,
        isReverse,
        isReverseListen,
        isChecking,
        gameMode,
        settings
      }),
    [
      questionText,
      preparedOptions,
      isSentenceQuestion,
      isReverse,
      isReverseListen,
      isChecking,
      gameMode,
      settings
    ]
  );

  // Các callback ổn định (`useCallback`) giữ sạch `React.memo` của `QuizQuestionPanel` & `QuizOptionsGrid`
  const stopBrowserSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Bỏ qua an toàn
    }
  }, []);

  const handleExitOrAbort = useCallback(() => {
    stopBrowserSpeech();
    if (typeof onBack === 'function') {
      onBack();
      return;
    }
    if (typeof onEndGame === 'function') {
      onEndGame();
    }
  }, [stopBrowserSpeech, onBack, onEndGame]);

  const handleOpenConfirmEnd = useCallback(() => {
    setShowConfirmEnd(true);
  }, []);

  const handleCloseConfirmEnd = useCallback(() => {
    setShowConfirmEnd(false);
  }, []);

  // Xác nhận kết thúc ván chơi: KHÔNG truyền statsOverride cũ để QuizGame.jsx tự áp án phạt +1 sai
  const handleConfirmExit = useCallback(() => {
    setShowConfirmEnd(false);
    stopBrowserSpeech();
    if (typeof onEndGame === 'function') {
      onEndGame();
    }
  }, [stopBrowserSpeech, onEndGame]);

  const handleBookmarkQuestion = useCallback(() => {
    if (currentQuestionData?.question && primaryForeignText && typeof onBookmark === 'function') {
      onBookmark({
        isSmartTarget: true,
        display: primaryForeignText,
        save: primaryForeignText,
        analysis: currentQuestionData.question.definition
      });
    }
  }, [currentQuestionData?.question, primaryForeignText, onBookmark]);

  const handleOptionSpeak = useCallback(
    /**
     * @param {React.MouseEvent<HTMLButtonElement>} e
     * @param {string} textToSpeak
     * @param {number} optIndex
     */
    (e, textToSpeak, optIndex) => {
      e.stopPropagation();
      if (isLocked || !textToSpeak) return;
      if (isReverseListen && !isChecking && isListenExhausted) return;

      if (typeof onPlayOption === 'function') {
        onPlayOption(textToSpeak, optIndex, { isChecking, isReverseListen });
      } else if (typeof onPlay === 'function') {
        onPlay(textToSpeak);
      }
    },
    [isLocked, isReverseListen, isChecking, isListenExhausted, onPlayOption, onPlay]
  );

  // Chấp nhận sai để xem chữ (KHÔNG tắt vĩnh viễn chế độ Luyện nghe)
  const handleGiveUpListen = useCallback(
    /** @param {React.MouseEvent<HTMLButtonElement>} e */
    (e) => {
      e.stopPropagation();
      if (isLocked || isChecking || isGenerating) return;
      if (typeof handleAnswer === 'function') {
        handleAnswer(999, false, false, true);
      }
    },
    [isLocked, isChecking, isGenerating, handleAnswer]
  );

  // ==========================================================================
  // EARLY RETURNS: ĐANG NẠP / LỖI NẠP DỮ LIỆU (SAU TOÀN BỘ HOOKS)
  // ==========================================================================
  if (isGenerating && !currentQuestionData) {
    if (effectiveSourceMode === 'card' && !isAiMode) {
      return (
        <div className="w-full h-full bg-gray-50 flex items-center justify-center pointer-events-none"></div>
      );
    }

    return (
      <GlobalLoadingScreen
        duration={22}
        onComplete={undefined}
        onCancel={handleExitOrAbort}
        queueLength={aiAmmoCount}
        text={
          effectiveSourceMode === 'ai_pure'
            ? 'AI đang sáng tác câu đố...'
            : 'Đang thiết lập trò chơi...'
        }
        subText={
          effectiveSourceMode === 'ai_pure'
            ? 'Đang nạp câu hỏi từ động cơ AI...'
            : 'Vui lòng chờ trong giây lát...'
        }
        mainColor={mainColor}
        levelStr={effectiveSourceMode === 'ai_pure' ? formatLevelBadge(config?.level) : ''}
      />
    );
  }

  if (!isGenerating && !currentQuestionData) {
    return (
      <div className="w-full h-full bg-gray-50 sm:rounded-2xl sm:shadow-xl flex flex-col sm:border-2 sm:border-gray-200 items-center justify-center animate-in fade-in p-6 text-center">
        <Icons.AlertCircle size={48} className="text-red-500 mb-4" />
        <h3 className="text-xl font-bold text-gray-800 mb-2">Lỗi nạp dữ liệu</h3>
        <p className="text-gray-600 mb-6 text-sm max-w-sm">
          Hệ thống không thể tải được câu hỏi. Vui lòng kiểm tra lại kết nối mạng hoặc thử lại.
        </p>
        <button
          type="button"
          onClick={handleExitOrAbort}
          className="px-6 py-3 bg-red-600 text-white font-bold rounded-xl shadow-lg hover:bg-red-700 transition-colors"
        >
          Thoát về Menu
        </button>
      </div>
    );
  }

  // ==========================================================================
  // TÍNH TOÁN CỜ HIỂN THỊ CHO MÀN CHƠI HIỆN HÀNH
  // ==========================================================================
  const contentBlurClass = isLocked ? 'blur-sm opacity-50 pointer-events-none select-none' : '';
  const isCurrentExposedUnanswered = Boolean(
    currentQuestionData && (!timerMode || isRoundStarted) && !isChecking
  );
  const isBookmarkLocked = !isChecking && (askMode === 'def' || gameMode === 'listen');
  const isQuestionInNotebook = Boolean(
    isInNotebook ||
      notebookKeySet.has(normalizeNotebookKey(primaryForeignText)) ||
      notebookKeySet.has(normalizeNotebookKey(currentQuestionData?.question?.term))
  );
  const pronunciationText = String(currentQuestionData?.question?.pronunciation || '');
  const showPronunciation = Boolean(!isReverse && showPronun && pronunciationText);
  const isRescued = Boolean(
    currentQuestionData?.question?._isRescued || currentQuestionData?._isRescued
  );
  const isAiGenerated = Boolean(currentQuestionData?.isAiGenerated);
  const showAmmoBadge = Boolean(isAiMode || effectiveSourceMode === 'ai_pure');

  return (
    <div className="game-play-shell w-full h-full bg-gray-50 rounded-none border-0 shadow-none sm:rounded-2xl sm:shadow-xl sm:border-2 sm:border-gray-200 [@media(orientation:landscape)_and_(max-height:500px)]:rounded-none [@media(orientation:landscape)_and_(max-height:500px)]:border-0 [@media(orientation:landscape)_and_(max-height:500px)]:shadow-none flex flex-col animate-in overflow-hidden relative">
      {/* 1. LỚP PHỦ OVERLAYS (DIALOG THOÁT, TOAST CƠ HỘI 2, HẾT GIỜ, TẠM DỪNG) */}
      <QuizPlayOverlays
        showConfirmEnd={showConfirmEnd}
        isCurrentExposedUnanswered={isCurrentExposedUnanswered}
        onCancelEnd={handleCloseConfirmEnd}
        onConfirmEnd={handleConfirmExit}
        showChanceToast={showChanceToast}
        feedbackType={feedbackType}
        isPaused={isPaused}
        onPause={onPause}
        t={t}
        theme={theme}
      />

      {/* 2. THANH HUD ĐỈNH (CÔ LẬP `timeLeft` 1HZ) */}
      <QuizPlayHeader
        t={t}
        onBack={onBack}
        onPause={onPause}
        isPaused={isPaused}
        streak={streak}
        correctCount={correctCount}
        wrongCount={wrongCount}
        timerMode={timerMode}
        timeLeft={timeLeft}
        totalTime={totalTime}
        isBookmarkLocked={isBookmarkLocked}
        isQuestionInNotebook={isQuestionInNotebook}
        gameMode={gameMode}
        onBookmarkQuestion={handleBookmarkQuestion}
      />

      {/* 3. KHU VỰC SÂN KHẤU CHÍNH (HEIGHT-AWARE · SPLIT VIEW LANDSCAPE · SAFE-CENTERING) */}
      <div className="game-play-body flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col p-3 sm:p-5 relative">
        {isLocked && !isPaused && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-white/10 backdrop-blur-[2px]">
            <button
              type="button"
              onClick={onStartRound}
              className={`group relative flex items-center justify-center w-24 h-24 text-white rounded-full shadow-2xl hover:scale-110 active:scale-95 transition-all duration-300 border-4 border-white ring-4 animate-in zoom-in ${theme.startRing}`}
            >
              <Icons.Play size={40} fill="currentColor" className="ml-1" />
              <span className="absolute -bottom-8 font-bold text-gray-600 bg-white px-3 py-1 rounded-full shadow text-sm">
                BẮT ĐẦU
              </span>
            </button>
          </div>
        )}

        <div
          className={`game-play-stage shrink-0 w-full mx-auto my-auto flex flex-col gap-2.5 sm:gap-3.5 ${layoutDensity.stageMaxWidthClass}`}
          style={/** @type {React.CSSProperties} */ (layoutDensity.cssVars)}
        >
          <QuizQuestionPanel
            t={t}
            mainColor={mainColor}
            theme={theme}
            deckCycleInfo={deckCycleInfo}
            isRescued={isRescued}
            isAiGenerated={isAiGenerated}
            showAmmoBadge={showAmmoBadge}
            aiAmmoCount={aiAmmoCount}
            aiWaitTime={aiWaitTime}
            hardMode={hardMode}
            isLocked={isLocked}
            gameMode={gameMode}
            isChecking={isChecking}
            isReverse={isReverse}
            isReverseListen={isReverseListen}
            isGenerating={isGenerating}
            questionText={questionText}
            pronunciation={pronunciationText}
            showPronunciation={showPronunciation}
            settings={settings}
            isLongSentence={layoutDensity.isLongSentence}
            questionChars={layoutDensity.metrics.questionChars}
            questionCardClass={layoutDensity.questionCardClass}
            questionTextAlignClass={layoutDensity.questionTextAlignClass}
            isAudioPlaying={isAudioPlaying}
            isLimitedListen={isLimitedListen}
            remainingListens={remainingListens}
            isListenExhausted={isListenExhausted}
            playSequence={playSequence}
            onGiveUpListen={handleGiveUpListen}
          />

          <QuizOptionsGrid
            preparedOptions={preparedOptions}
            theme={theme}
            contentBlurClass={contentBlurClass}
            optionsGridClass={layoutDensity.optionsGridClass}
            isLandscapeSingleCol={layoutDensity.isLandscapeSingleCol}
            optionButtonClass={layoutDensity.optionButtonClass}
            optionRowAlignClass={layoutDensity.optionRowAlignClass}
            optionLabelClass={layoutDensity.optionLabelClass}
            settings={settings}
            gameMode={gameMode}
            isReverse={isReverse}
            isReverseListen={isReverseListen}
            isChecking={isChecking}
            isLocked={isLocked}
            isGenerating={isGenerating}
            hasStartedListening={hasStartedListening}
            isListenExhausted={isListenExhausted}
            selectedOptionIndex={selectedOptionIndex}
            clickedWrongIndices={clickedWrongIndices}
            notebookKeySet={notebookKeySet}
            handleAnswer={handleAnswer}
            onOptionSpeak={handleOptionSpeak}
            onBookmark={onBookmark}
          />
        </div>
      </div>

      {/* 4. THANH ĐIỀU KHIỂN ĐÁY (CÔ LẬP `resultTimer` 10HZ & `isResultPaused`) */}
      <QuizPlayFooter
        onRequestEnd={handleOpenConfirmEnd}
        isChecking={isChecking}
        isResultPaused={isResultPaused}
        toggleResultPause={toggleResultPause}
        resultTimer={resultTimer}
        onNext={onNext}
        isSkipGuardActive={isSkipGuardActive}
        isGenerating={isGenerating}
        aiWaitTime={aiWaitTime}
        feedbackType={feedbackType}
        theme={theme}
        onSkip={onSkip}
        isLocked={isLocked}
      />
    </div>
  );
};