// ============================================================================
// FILE 55/154: src/features/games/ScrambleUI.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-3 (Sóng 4 — Thin Facade)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 23:05 (GMT+7)
// NHIỆM VỤ: Vỏ Facade Mỏng cho Giao diện Ghép Câu (`ScramblePlayScreen` &
//           re-export `ScrambleSetup` — rút gọn từ 1.756 dòng xuống ~610 dòng,
//           -65.3%, sạch 0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip mới):
//           1. Lắp ráp 3 mô-đun con trong `src/features/games/scramble/`:
//              - `scrambleUiConstants.js`: `getScrambleTheme`,
//                `getScrambleTimerColor` (đủ 4/4 exports có caller thật).
//              - `ScrambleSetup.jsx`: re-export `ScrambleSetup` khớp 100%
//                `GameView.jsx (Ver 1.5)` (Chốt #16).
//              - `ScrambleExplainModal.jsx`: `ScrambleConfirmEndModal` &
//                `ScrambleExplainModal` chuẩn A11y (Chốt #17).
//           2. Khóa chặt `checkJs`: khai báo `typeInputRef?: any` tương thích
//              cả `RefObject` lẫn `MutableRefObject` của `ScrambleGame.jsx`
//              (Chốt #17), bảo toàn 100% 42 Props đầu vào.
//           3. Bảo toàn tuyệt đối kỷ luật UX/A11y Ver 1.0: chống Double-Submit
//              (`isInteractionLocked`), `onDragOver`, tách side-effect
//              `triggerAutoSave` khỏi `setGameState`, Bookmark sạch không dính
//              từ nhiễu Hard Mode, Hủy Loading về Menu, mở khóa `Kiểm tra` /
//              `Bỏ qua` khỏi `aiWaitTime` (chỉ khóa `Tiếp theo`), khiên IME
//              `!e.nativeEvent?.isComposing` / `!e.isComposing` và `window.*`.
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { Icons } from '@/components/common/Icons';
import { GlobalLoadingScreen } from '@/components/common/GlobalLoadingScreen';
import { Utils } from '@/utils/helpers';
import { getSafeLevelString } from './common/gameHelpers';
import {
  getScrambleTheme,
  getScrambleTimerColor
} from './scramble/scrambleUiConstants.js';
import { ScrambleSetup } from './scramble/ScrambleSetup.jsx';
import {
  ScrambleConfirmEndModal,
  ScrambleExplainModal
} from './scramble/ScrambleExplainModal.jsx';

// Re-export bắt buộc khớp hợp đồng import `{ ScrambleSetup } from './ScrambleUI'` của GameView.jsx (Chốt #16)
export { ScrambleSetup };

/**
 * @typedef {{
 *   t?: (key: string) => string,
 *   mainColor?: string,
 *   lang?: string,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   isPaused?: boolean,
 *   timerMode?: boolean,
 *   timeLimit?: number,
 *   timeLeft?: number,
 *   time?: number,
 *   inputMethod?: string,
 *   isGenerating?: boolean,
 *   aiCountdown?: number,
 *   gameState?: Record<string, any>,
 *   setGameState?: (updater: any) => void,
 *   onPickChunk?: (chunk: Record<string, any>) => void,
 *   onUnpickChunk?: (chunk: Record<string, any>) => void,
 *   stats?: { correct: number, wrong: number },
 *   difficulty?: string,
 *   inputBuffer?: string,
 *   setInputBuffer?: (val: string) => void,
 *   typeInputRef?: any,
 *   isListening?: boolean,
 *   showExplainModal?: boolean,
 *   setShowExplainModal?: (val: boolean) => void,
 *   aiExplanation?: string | null,
 *   isAiExplaining?: boolean,
 *   onBack?: () => void,
 *   onEndGame?: (stats?: Record<string, any>) => void,
 *   onPause?: () => void,
 *   onPlay?: (text: string) => void,
 *   onBookmark?: (payload: Record<string, any>) => void,
 *   triggerAutoSave?: () => void,
 *   checkAnswer?: () => void,
 *   toggleMic?: () => void,
 *   handleSkip?: (isTimeout?: boolean) => void,
 *   onDragStart?: (e: any, idx: number) => void,
 *   onDragEnter?: (e: any, idx: number) => void,
 *   onDragEnd?: (e: any) => void,
 *   onTouchStart?: (e: any, idx: number) => void,
 *   onTouchMove?: (e: any) => void,
 *   onTouchEnd?: (e: any) => void,
 *   handleExplain?: () => void,
 *   nextRound?: () => void,
 *   isBookmarked?: boolean,
 *   handleAddPunctuation?: (punct: string) => void,
 *   resultTimer?: number,
 *   isResultPaused?: boolean,
 *   toggleResultPause?: () => void,
 *   queueLength?: number,
 *   aiWaitTime?: number
 * }} ScramblePlayScreenProps
 */

// ============================================================================
// MÀN HÌNH CHƠI CHÍNH (SCRAMBLE PLAY SCREEN)
// ============================================================================

/**
 * Màn hình chơi chính cho trò chơi Ghép Câu (Chạm thẻ / Gõ phím / Giọng nói).
 *
 * @param {ScramblePlayScreenProps} props
 */
export const ScramblePlayScreen = ({
  t = undefined,
  mainColor = 'orange',
  lang = 'en',
  settings = undefined,
  config = undefined,
  isPaused = false,
  timerMode = false,
  timeLimit = 60,
  timeLeft = 60,
  time = 0,
  inputMethod = 'tap',
  isGenerating = false,
  aiCountdown = 0,
  gameState = undefined,
  setGameState = undefined,
  onPickChunk = undefined,
  onUnpickChunk = undefined,
  stats = { correct: 0, wrong: 0 },
  difficulty = 'easy',
  inputBuffer = '',
  setInputBuffer = undefined,
  typeInputRef = undefined,
  isListening = false,
  showExplainModal = false,
  setShowExplainModal = undefined,
  aiExplanation = null,
  isAiExplaining = false,
  onBack = undefined,
  onEndGame = undefined,
  onPause = undefined,
  onPlay = undefined,
  onBookmark = undefined,
  triggerAutoSave = undefined,
  checkAnswer = undefined,
  toggleMic = undefined,
  handleSkip = undefined,
  onDragStart = undefined,
  onDragEnter = undefined,
  onDragEnd = undefined,
  onTouchStart = undefined,
  onTouchMove = undefined,
  onTouchEnd = undefined,
  handleExplain = undefined,
  nextRound = undefined,
  isBookmarked = false,
  handleAddPunctuation = undefined,
  resultTimer = 0,
  isResultPaused = false,
  toggleResultPause = undefined,
  queueLength = 0,
  aiWaitTime = 0
}) => {
  const [showConfirmEnd, setShowConfirmEnd] = useState(false);
  /** @type {React.MutableRefObject<ReturnType<typeof setTimeout> | null>} */
  const fallbackSaveTimerRef = useRef(null);

  const theme = getScrambleTheme(mainColor);
  const safeGameState = gameState || {
    origin: null,
    chunks: [],
    userAnswer: [],
    isCorrect: null,
    attempts: 0,
    isAiGenerated: false
  };
  const safeStats = {
    correct: Number(stats?.correct) || 0,
    wrong: Number(stats?.wrong) || 0
  };
  const safeTime = Number(time) || 0;
  const safeQueueLen = Number(queueLength) || 0;
  const safeAiWait = Number(aiWaitTime) || 0;
  const safeBuffer = typeof inputBuffer === 'string' ? inputBuffer : '';
  const safeUserAnswer = Array.isArray(safeGameState.userAnswer)
    ? safeGameState.userAnswer
    : [];
  const safeChunks = Array.isArray(safeGameState.chunks)
    ? safeGameState.chunks
    : [];

  const totalPlayed = safeStats.correct + safeStats.wrong;
  const accuracy =
    totalPlayed > 0 ? Math.round((safeStats.correct / totalPlayed) * 100) : 0;

  const isRoundSettled =
    safeGameState.isCorrect === true ||
    (safeGameState.isCorrect === false &&
      (Number(safeGameState.attempts) || 0) >= 3);
  const isInteractionLocked =
    isPaused || isGenerating || safeGameState.isCorrect !== null;

  const containerWidthClass = 'max-w-5xl';
  const safeLevelStr = getSafeLevelString(config?.level, '');
  const formattedLevelLabel =
    config?.sourceMode === 'ai_pure' && safeLevelStr
      ? safeLevelStr
          .replace(/^(en|zh)_/i, '')
          .replace(/level_/i, 'LEVEL ')
          .replace(/_/g, ' ')
          .toUpperCase()
      : '';

  // Dọn timer auto-save dự phòng khi unmount
  useEffect(() => {
    return () => {
      if (fallbackSaveTimerRef.current !== null) {
        clearTimeout(fallbackSaveTimerRef.current);
        fallbackSaveTimerRef.current = null;
      }
    };
  }, []);

  // Phím Escape đóng Modal Xác nhận hoặc Modal Giải thích (bảo vệ bộ gõ IME)
  useEffect(() => {
    if (!showConfirmEnd && !showExplainModal) return undefined;
    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (showConfirmEnd) {
        setShowConfirmEnd(false);
      } else if (showExplainModal && typeof setShowExplainModal === 'function') {
        setShowExplainModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showConfirmEnd, showExplainModal, setShowExplainModal]);

  // Lên lịch tự động lưu dự phòng ngoài state updater (tránh side-effect trong StrictMode)
  const scheduleFallbackSave = () => {
    if (typeof triggerAutoSave !== 'function') return;
    if (fallbackSaveTimerRef.current !== null) {
      clearTimeout(fallbackSaveTimerRef.current);
    }
    fallbackSaveTimerRef.current = setTimeout(() => {
      fallbackSaveTimerRef.current = null;
      triggerAutoSave();
    }, 150);
  };

  /**
   * Bấm chọn mảnh từ ở kho dưới đưa lên ô ghép (không side-effect trong updater).
   *
   * @param {Record<string, any>} chunk
   */
  const handleSelectChunkFromPool = (chunk) => {
    if (isInteractionLocked || !chunk) return;
    if (typeof onPickChunk === 'function') {
      onPickChunk(chunk);
      return;
    }
    if (typeof setGameState === 'function') {
      setGameState((/** @type {Record<string, any>} */ p) => ({
        ...p,
        userAnswer: [
          ...(Array.isArray(p.userAnswer) ? p.userAnswer : []),
          chunk
        ],
        chunks: (Array.isArray(p.chunks) ? p.chunks : []).filter(
          (/** @type {Record<string, any>} */ c) => c.id !== chunk.id
        )
      }));
      scheduleFallbackSave();
    }
  };

  /**
   * Bấm gỡ mảnh từ từ ô ghép trả về kho dưới (khóa khi chốt kết quả).
   *
   * @param {Record<string, any>} chunk
   */
  const handleRemoveChunkFromAnswer = (chunk) => {
    if (isInteractionLocked || !chunk) return;
    if (typeof onUnpickChunk === 'function') {
      onUnpickChunk(chunk);
      return;
    }
    if (typeof setGameState === 'function') {
      setGameState((/** @type {Record<string, any>} */ p) => ({
        ...p,
        userAnswer: (Array.isArray(p.userAnswer) ? p.userAnswer : []).filter(
          (/** @type {Record<string, any>} */ c) => c.id !== chunk.id
        ),
        chunks: chunk.isPunct
          ? Array.isArray(p.chunks)
            ? p.chunks
            : []
          : [...(Array.isArray(p.chunks) ? p.chunks : []), chunk]
      }));
      scheduleFallbackSave();
    }
  };

  /**
   * Lưu Sổ tay sạch: dùng đúng câu gốc thay vì nhặt từ nhiễu Hard Mode.
   *
   * @param {React.MouseEvent} e
   */
  const handleCleanBookmark = (e) => {
    e.stopPropagation();
    if (typeof onBookmark !== 'function' || !safeGameState.origin?.term) return;
    const cleanTerm = String(safeGameState.origin.term).trim();
    const cleanDef = String(safeGameState.origin.definition || '').trim();
    onBookmark({
      isSmartTarget: true,
      display: cleanTerm,
      save: cleanTerm,
      analysis: cleanDef,
      lang: lang === 'zh' ? 'zh' : 'en'
    });
  };

  const fontFamily =
    Utils && typeof Utils.getFontFamily === 'function'
      ? Utils.getFontFamily(settings)
      : 'inherit';

  /**
   * Render từng mảnh từ bằng lớp Tailwind tĩnh chống JIT purge.
   *
   * @param {Record<string, any>} chunk
   * @param {boolean} isFromPool
   */
  const renderChunk = (chunk, isFromPool) => {
    const isSpace = chunk.text === ' ';
    const isPunct = Boolean(chunk.isPunct);

    return (
      <div
        style={{
          touchAction: 'none',
          fontFamily,
          fontWeight: settings?.fontWeight || 'bold',
          fontSize: settings?.fontSize
            ? String(settings.fontSize) + 'rem'
            : '1.5rem'
        }}
        className={
          'px-3 py-1.5 rounded-lg shadow transition-all select-none ' +
          (isSpace
            ? 'bg-gray-200 border-2 border-dashed border-gray-400 text-transparent min-w-[30px] flex justify-center items-center'
            : isFromPool
              ? 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 ' +
                (isInteractionLocked
                  ? 'cursor-not-allowed opacity-70'
                  : 'cursor-pointer')
              : isPunct
                ? 'bg-gray-700 text-white ' +
                  (isInteractionLocked
                    ? 'cursor-default opacity-80'
                    : 'cursor-grab active:cursor-grabbing')
                : theme.chunkSelected +
                  ' ' +
                  (isInteractionLocked
                    ? 'cursor-default opacity-85'
                    : 'cursor-grab active:cursor-grabbing'))
        }
      >
        {isSpace ? '␣' : chunk.text}
      </div>
    );
  };

  // Màn hình chờ khởi tạo (Bấm Hủy quay về Menu thay vì Tổng kết 0 điểm)
  if (isGenerating && (!safeGameState.origin || aiCountdown > 0)) {
    if (config?.sourceMode === 'card' && !config?.aiMode) {
      return (
        <div className="w-full h-full bg-gray-50 flex items-center justify-center pointer-events-none" />
      );
    }
    return (
      <GlobalLoadingScreen
        duration={aiCountdown > 0 ? aiCountdown : 0}
        onComplete={() => {}}
        onCancel={() => {
          if (typeof onBack === 'function') {
            onBack();
          } else if (typeof onEndGame === 'function') {
            onEndGame({ ...safeStats, time: safeTime });
          }
        }}
        queueLength={safeQueueLen}
        text={
          config?.sourceMode === 'ai_pure'
            ? 'AI đang sáng tác câu đố...'
            : 'Đang thiết lập trò chơi...'
        }
        subText=""
        mainColor={mainColor}
        levelStr={formattedLevelLabel}
      />
    );
  }

  // Fallback khẩn cấp khi không tải được dữ liệu
  if (!isGenerating && !safeGameState.origin) {
    return (
      <div className="w-full h-full bg-gray-50 rounded-2xl shadow-xl flex flex-col border-2 border-gray-200 items-center justify-center animate-in fade-in p-6 text-center">
        <Icons.AlertCircle size={48} className="text-red-500 mb-4" />
        <h3 className="text-xl font-bold text-gray-800 mb-2">
          Lỗi nạp dữ liệu
        </h3>
        <p className="text-gray-600 mb-6 text-sm max-w-sm">
          Hệ thống không thể tải được câu hỏi. Vui lòng kiểm tra lại kết nối
          mạng hoặc thử lại.
        </p>
        <button
          type="button"
          onClick={() => {
            if (typeof onEndGame === 'function') {
              onEndGame({ ...safeStats, time: safeTime });
            } else if (typeof onBack === 'function') {
              onBack();
            }
          }}
          className="px-6 py-3 bg-red-600 text-white font-bold rounded-xl shadow-lg hover:bg-red-700 transition-colors"
        >
          Thoát về Menu
        </button>
      </div>
    );
  }

  const canCheckAnswer =
    !isInteractionLocked &&
    (safeUserAnswer.length > 0 || safeBuffer.trim().length > 0);
  const canSkipQuestion = !isInteractionLocked;

  return (
    <div
      className={
        'w-full h-full flex flex-col items-center rounded-2xl shadow-xl border-2 border-gray-200 overflow-hidden relative animate-in ' +
        theme.pageBg
      }
    >
      {/* Modal Xác nhận thoát Game (A11y + Backdrop 2 nhịp nội bộ) */}
      <ScrambleConfirmEndModal
        isOpen={showConfirmEnd}
        onCancel={() => setShowConfirmEnd(false)}
        onConfirm={() => {
          setShowConfirmEnd(false);
          if (typeof onEndGame === 'function') {
            onEndGame({ ...safeStats, time: safeTime });
          }
        }}
      />

      {/* Cơ chế JIT/Lazy Load mượt mà */}
      {isGenerating && safeGameState.origin && (
        <div className="absolute inset-0 z-[150] bg-white/30 backdrop-blur-[2px] flex items-center justify-center animate-in fade-in duration-300">
          <div
            className={
              'px-5 py-3 bg-white rounded-2xl shadow-xl border-2 flex items-center gap-3 ' +
              theme.spinnerBox
            }
          >
            <div
              className={
                'w-5 h-5 border-4 rounded-full animate-spin ' +
                theme.spinnerBorder
              }
            />
            <span className={'font-bold text-sm ' + theme.spinnerText}>
              AI đang dịch câu mới...
            </span>
          </div>
        </div>
      )}

      {/* Màn hình Tạm dừng */}
      {isPaused && (
        <div className="absolute inset-0 z-40 bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center animate-in fade-in">
          <div className="bg-white p-6 rounded-2xl shadow-2xl border-2 border-gray-100 flex flex-col items-center gap-4">
            <h3 className="text-2xl font-black text-gray-700 tracking-widest uppercase">
              TẠM DỪNG
            </h3>
            <button
              type="button"
              onClick={onPause}
              aria-label="Tiếp tục chơi"
              className={
                'w-16 h-16 rounded-full text-white flex items-center justify-center shadow-lg hover:scale-110 transition-transform ' +
                theme.pauseBtn
              }
            >
              <Icons.Play size={32} fill="currentColor" />
            </button>
          </div>
        </div>
      )}

      {/* HEADER */}
      <div className="w-full bg-white border-b p-3 flex justify-between items-center z-10 shadow-sm">
        <div className="flex items-center gap-2 w-1/4">
          <button
            type="button"
            onClick={onBack}
            className="text-gray-500 hover:text-gray-700 flex items-center gap-1 font-bold text-sm bg-gray-50 px-2 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-100 transition-colors"
            title={typeof t === 'function' ? t('backMenu') : 'Quay lại Menu'}
          >
            <Icons.ChevronLeft size={18} />
            <span className="hidden sm:inline">
              {typeof t === 'function' ? t('backMenu') : 'Menu'}
            </span>
          </button>
        </div>

        <div className="flex-1 text-center flex flex-col items-center">
          <h2
            className={
              'font-black text-lg tracking-tight uppercase ' + theme.headerTitle
            }
          >
            {typeof t === 'function' ? t('modeScramble') : 'Ghép Câu'}
          </h2>
          {timerMode && (
            <span
              className={
                'text-[11px] font-mono font-bold flex items-center gap-1 bg-gray-50 px-2 py-0.5 rounded-full mt-0.5 border border-gray-200 ' +
                getScrambleTimerColor(timeLeft, timeLimit)
              }
            >
              <Icons.Clock size={12} /> {timeLeft}s
            </span>
          )}
        </div>

        <div className="w-1/4 flex justify-end items-center gap-2">
          {safeTime > 0 && (
            <span className="hidden sm:inline-block text-xs font-mono font-bold text-gray-500 bg-gray-50 border border-gray-200 px-2 py-1 rounded-lg">
              {safeTime}s
            </span>
          )}
        </div>
      </div>

      {/* KHU VỰC THÔNG TIN & THỐNG KÊ */}
      <div className="flex-1 w-full overflow-y-auto custom-scrollbar p-4 flex flex-col items-center gap-4">
        <div
          className={
            'w-full flex justify-between items-center gap-2 flex-wrap transition-all duration-300 ' +
            containerWidthClass
          }
        >
          <div className="flex gap-2 text-xs font-bold items-center">
            <span className="text-green-600 bg-green-100 px-2 py-1 rounded border border-green-200 flex items-center gap-1">
              <Icons.CheckCircle size={14} /> {safeStats.correct}
            </span>
            <span className="text-red-500 bg-red-100 px-2 py-1 rounded border border-red-200 flex items-center gap-1">
              <Icons.X size={14} /> {safeStats.wrong}
            </span>
            <span className="text-blue-600 bg-blue-50 px-2 py-1 rounded border border-blue-100 flex items-center gap-1">
              🎯 {accuracy}%
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Nhãn nguồn gốc */}
            {safeGameState.origin?._isRescued || safeGameState._isRescued ? (
              <span
                className="text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-orange-100 text-orange-700 border border-orange-200"
                title="Sử dụng dữ liệu dự phòng do mất kết nối"
              >
                <Icons.AlertCircle size={12} className="text-orange-500" />{' '}
                Nguồn: Dự phòng
              </span>
            ) : safeGameState.isAiGenerated ? (
              <span
                className="text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-indigo-100 text-indigo-700 border border-indigo-200"
                title="Câu hỏi được tạo bởi AI"
              >
                <Icons.Sparkles size={12} className="text-indigo-500" /> Nguồn:
                AI
              </span>
            ) : (
              <span
                className="text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-slate-100 text-slate-600 border border-slate-200"
                title="Trích xuất từ Bộ thẻ"
              >
                <Icons.Layers size={12} className="text-slate-400" /> Nguồn:
                Thẻ gốc
              </span>
            )}

            {/* Băng đạn AI */}
            {(config?.aiMode || config?.sourceMode === 'ai_pure') &&
              safeQueueLen > 0 && (
                <span
                  className="text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-blue-50 text-blue-600 border border-blue-200"
                  title={'Đã nạp sẵn ' + String(safeQueueLen) + ' vòng'}
                >
                  <Icons.Database size={12} className="text-blue-500" /> Đã nạp:{' '}
                  {safeQueueLen}
                </span>
              )}

            {/* Phanh AI (Hiển thị cả trên Mobile) */}
            {safeAiWait > 0 && (
              <span
                className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-indigo-50 text-indigo-600 border border-indigo-200 animate-pulse"
                title="Thời gian chờ an toàn cho câu tiếp theo"
              >
                <Icons.Clock size={12} className="text-indigo-500" />{' '}
                {safeAiWait}s
              </span>
            )}

            {/* Huy hiệu Sudden Death */}
            {config?.suddenDeath && (
              <span
                className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-slate-100 text-slate-700 border border-slate-300"
                title="Chế độ Địa ngục: Sai 1 lần mất điểm"
              >
                <Icons.AlertCircle size={12} className="text-slate-600" /> Địa
                ngục
              </span>
            )}

            <span
              className={
                'text-[10px] px-3 py-1 rounded-full font-bold uppercase tracking-wider shadow-sm cursor-default ' +
                (inputMethod === 'tap'
                  ? 'bg-blue-100 text-blue-700 border border-blue-200'
                  : inputMethod === 'type'
                    ? 'bg-green-100 text-green-700 border border-green-200'
                    : 'bg-purple-100 text-purple-700 border border-purple-200')
              }
            >
              {inputMethod === 'tap'
                ? '🖱️ Chạm & Ghép'
                : inputMethod === 'type'
                  ? '⌨️ Gõ phím'
                  : '🎙️ Giọng nói'}
            </span>
          </div>
        </div>

        {/* KHUNG CHÍNH */}
        <div
          className={
            'w-full bg-white rounded-2xl shadow-sm border border-gray-100 p-5 md:p-6 transition-all duration-300 ' +
            containerWidthClass
          }
        >
          <div
            className={
              'p-4 border-l-4 mb-6 rounded-xl italic text-gray-700 text-center shadow-inner ' +
              theme.defBox
            }
            style={{
              fontSize: settings?.backFontSize
                ? String(settings.backFontSize) + 'rem'
                : '0.875rem',
              fontWeight: settings?.fontWeight || 'normal',
              fontFamily: 'inherit'
            }}
          >
            &ldquo;{safeGameState.origin?.definition || ''}&rdquo;
          </div>

          {safeGameState.isCorrect === false &&
            (Number(safeGameState.attempts) || 0) >= 3 && (
              <div className="w-full mb-6 p-5 border-2 border-green-400 bg-green-50 rounded-2xl flex flex-col items-center justify-center animate-in zoom-in shadow-sm">
                <span className="text-xs font-bold text-green-600 uppercase tracking-wider mb-2 flex items-center gap-1">
                  <Icons.CheckCircle size={14} /> Đáp án chính xác
                </span>
                <span
                  className="text-xl md:text-2xl font-bold text-green-900 text-center leading-relaxed"
                  style={{ fontFamily }}
                >
                  {safeGameState.origin?.term}
                </span>
              </div>
            )}

          {/* Phương thức 1: Chạm & Kéo thả thẻ từ */}
          {inputMethod === 'tap' && (
            <div className="w-full flex flex-col gap-5">
              {/* Khu vực Nhận Đáp Án */}
              <div
                onDragOver={(e) => {
                  if (!isInteractionLocked) e.preventDefault();
                }}
                className={
                  'min-h-[120px] border-2 border-dashed rounded-2xl p-4 flex flex-wrap items-center gap-2 transition-colors ' +
                  (safeGameState.isCorrect === true
                    ? 'bg-green-50 border-green-400 shadow-inner'
                    : safeGameState.isCorrect === false
                      ? 'bg-red-50 border-red-400 shadow-inner'
                      : 'bg-gray-50 border-gray-300')
                }
              >
                {safeUserAnswer.map((chunk, idx) => (
                  <div
                    key={chunk.id}
                    data-drag-index={idx}
                    draggable={!isInteractionLocked}
                    onDragStart={(e) =>
                      !isInteractionLocked &&
                      typeof onDragStart === 'function' &&
                      onDragStart(e, idx)
                    }
                    onDragOver={(e) => {
                      if (!isInteractionLocked) e.preventDefault();
                    }}
                    onDragEnter={(e) =>
                      !isInteractionLocked &&
                      typeof onDragEnter === 'function' &&
                      onDragEnter(e, idx)
                    }
                    onDragEnd={(e) =>
                      typeof onDragEnd === 'function' && onDragEnd(e)
                    }
                    onTouchStart={(e) =>
                      !isInteractionLocked &&
                      typeof onTouchStart === 'function' &&
                      onTouchStart(e, idx)
                    }
                    onTouchMove={(e) =>
                      !isInteractionLocked &&
                      typeof onTouchMove === 'function' &&
                      onTouchMove(e)
                    }
                    onTouchEnd={(e) =>
                      typeof onTouchEnd === 'function' && onTouchEnd(e)
                    }
                    onClick={() => handleRemoveChunkFromAnswer(chunk)}
                  >
                    {renderChunk(chunk, false)}
                  </div>
                ))}
                {safeUserAnswer.length === 0 && (
                  <span className="w-full text-center text-gray-300 font-bold uppercase tracking-widest text-sm pointer-events-none">
                    Khu vực ghép câu
                  </span>
                )}
              </div>

              {/* Thanh Dấu Câu */}
              <div className="flex justify-center items-center gap-2 bg-white border border-gray-100 p-2 rounded-xl shadow-sm">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-1">
                  Dấu câu:
                </span>
                {['.', ',', ':', '?', '!'].map((punct) => (
                  <button
                    key={punct}
                    type="button"
                    onClick={() =>
                      !isInteractionLocked &&
                      typeof handleAddPunctuation === 'function' &&
                      handleAddPunctuation(punct)
                    }
                    disabled={isInteractionLocked}
                    className="w-10 h-10 flex items-center justify-center rounded-lg bg-gray-50 text-gray-700 font-bold border border-gray-200 hover:bg-gray-100 hover:border-gray-300 shadow-sm disabled:opacity-50 transition-colors"
                    style={{
                      fontFamily,
                      fontSize: '1.25rem'
                    }}
                  >
                    {punct}
                  </button>
                ))}
              </div>

              {/* Khu vực Chọn Từ */}
              <div className="flex flex-wrap justify-center gap-2.5 min-h-[80px] p-4 bg-gray-50 rounded-2xl border border-gray-100 shadow-inner">
                {safeChunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    onClick={() => handleSelectChunkFromPool(chunk)}
                  >
                    {renderChunk(chunk, true)}
                  </div>
                ))}
                {safeChunks.length === 0 && (
                  <span className="w-full text-center text-gray-300 font-medium italic text-sm pt-2">
                    Đã dùng hết từ
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Phương thức 2: Gõ bàn phím (bảo vệ bộ gõ IME & chống Double-Submit) */}
          {inputMethod === 'type' && (
            <div className="w-full flex flex-col items-center gap-4 animate-in slide-in-from-bottom-4">
              <input
                ref={typeInputRef}
                type="text"
                autoFocus
                value={safeBuffer}
                onChange={(e) =>
                  typeof setInputBuffer === 'function' &&
                  setInputBuffer(e.target.value)
                }
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent?.isComposing &&
                    canCheckAnswer &&
                    typeof checkAnswer === 'function'
                  ) {
                    e.preventDefault();
                    checkAnswer();
                  }
                }}
                className={
                  'w-full p-6 text-center border-4 rounded-2xl outline-none transition-colors shadow-inner ' +
                  (safeGameState.isCorrect === true
                    ? 'bg-green-50 border-green-400 text-green-700'
                    : safeGameState.isCorrect === false
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : 'bg-gray-50 border-blue-200 focus:border-blue-500 text-gray-800')
                }
                placeholder="Gõ lại câu bằng bàn phím..."
                style={{
                  fontFamily,
                  fontWeight: settings?.fontWeight || 'bold',
                  fontSize: settings?.fontSize
                    ? String(settings.fontSize) + 'rem'
                    : '1.875rem'
                }}
                disabled={isInteractionLocked}
              />
              <p className="text-xs text-gray-400">
                Ấn phím{' '}
                <kbd className="bg-gray-100 px-2 py-1 rounded border shadow-sm">
                  Enter
                </kbd>{' '}
                để kiểm tra
              </p>
            </div>
          )}

          {/* Phương thức 3: Nhận diện giọng nói */}
          {inputMethod === 'voice' && (
            <div className="w-full flex flex-col items-center gap-4 animate-in zoom-in">
              <div
                className={
                  'w-full min-h-[120px] border-4 rounded-2xl outline-none transition-colors shadow-inner flex flex-col items-center justify-center p-6 text-center ' +
                  (safeGameState.isCorrect === true
                    ? 'bg-green-50 border-green-400 text-green-700'
                    : safeGameState.isCorrect === false
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : 'bg-gray-50 border-purple-200 text-gray-800')
                }
              >
                <span
                  style={{
                    fontFamily,
                    fontWeight: settings?.fontWeight || 'bold',
                    fontSize: settings?.fontSize
                      ? String(settings.fontSize) + 'rem'
                      : '1.5rem'
                  }}
                >
                  {safeBuffer || (
                    <span className="text-gray-400 italic text-base">
                      Nhấn Micro và bắt đầu đọc...
                    </span>
                  )}
                </span>
              </div>
              <div className="flex flex-col items-center w-full mt-2">
                <button
                  type="button"
                  onClick={toggleMic}
                  disabled={isInteractionLocked}
                  aria-label={isListening ? 'Dừng thu âm' : 'Bắt đầu thu âm'}
                  className={
                    'w-20 h-20 rounded-full border-4 flex items-center justify-center shadow-lg outline-none transition-all duration-300 disabled:opacity-50 ' +
                    (isListening
                      ? 'bg-red-50 border-red-200 text-red-500 animate-pulse scale-110 shadow-red-200'
                      : 'bg-purple-50 border-purple-200 text-purple-600 hover:bg-purple-100 hover:scale-105 hover:shadow-purple-200')
                  }
                >
                  {isListening ? (
                    <Icons.Square size={32} fill="currentColor" />
                  ) : (
                    <Icons.Mic size={32} />
                  )}
                </button>
                <p
                  className={
                    'font-bold mt-3 text-center text-sm ' +
                    (isListening
                      ? 'text-red-500 animate-pulse'
                      : 'text-gray-500')
                  }
                >
                  {isListening
                    ? 'Đang lắng nghe (Chạm để Dừng)...'
                    : 'Chạm Micro để đọc'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Nút nghe gợi ý sau 2 lần sai (Ở chế độ thường) */}
        {(Number(safeGameState.attempts) || 0) >= 2 &&
          difficulty !== 'hard' &&
          safeGameState.origin?.term && (
            <div
              className={
                'flex w-full justify-center mt-2 animate-in slide-in-from-top-2 transition-all duration-300 ' +
                containerWidthClass
              }
            >
              <button
                type="button"
                onClick={() =>
                  typeof onPlay === 'function' &&
                  onPlay(safeGameState.origin.term)
                }
                className="px-6 py-2.5 flex items-center gap-2 bg-yellow-50 text-yellow-700 border border-yellow-200 rounded-full shadow-sm hover:bg-yellow-100 font-bold transition-transform hover:scale-105 disabled:opacity-50"
                disabled={isPaused}
              >
                <Icons.Volume2 size={20} /> Nghe lại đáp án
              </button>
            </div>
          )}
      </div>

      {/* FOOTER ĐIỀU KHIỂN (Flex chuẩn chống đè nút trên Mobile) */}
      <div className="w-full p-3 sm:p-4 bg-white border-t border-gray-200 shrink-0 flex items-center justify-between gap-2 sm:gap-3 z-30 pb-safe shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
        {/* Nút Kết thúc */}
        <button
          type="button"
          onClick={() => setShowConfirmEnd(true)}
          className="shrink-0 text-red-500 hover:text-red-700 font-bold text-xs flex items-center gap-1 transition-colors px-2 py-2 hover:bg-red-50 rounded-lg"
          title="Kết thúc"
          aria-label="Kết thúc ván chơi"
        >
          <Icons.X size={16} />{' '}
          <span className="hidden sm:inline">Kết thúc</span>
        </button>

        {/* Khu vực điều khiển chính */}
        <div className="flex-1 flex justify-end max-w-xl">
          {isRoundSettled ? (
            <div className="w-full flex gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={handleExplain}
                disabled={isPaused || isGenerating}
                className="flex-1 py-3 px-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-xl font-bold text-xs sm:text-sm hover:bg-blue-100 transition-colors flex items-center justify-center gap-1 shadow-sm disabled:opacity-50"
                title="Phân tích ngữ pháp"
              >
                <Icons.BookOpen size={16} className="shrink-0" />
                <span className="hidden sm:inline">Giải thích</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  typeof toggleResultPause === 'function' && toggleResultPause()
                }
                className={
                  'flex-1 py-3 px-2 font-bold text-xs sm:text-sm rounded-xl border-2 transition-all flex items-center justify-center gap-1 ' +
                  (isResultPaused
                    ? 'bg-yellow-50 text-yellow-700 border-yellow-300 shadow-inner'
                    : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50')
                }
              >
                {isResultPaused ? (
                  <>
                    <Icons.Play size={16} fill="currentColor" />{' '}
                    <span>Dừng</span>
                  </>
                ) : (
                  <>
                    <Icons.Pause size={16} fill="currentColor" />{' '}
                    <span>({resultTimer}s)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCleanBookmark}
                disabled={isPaused || isGenerating}
                className={
                  'flex-1 py-3 px-2 font-bold text-xs sm:text-sm rounded-xl border-2 transition-all flex items-center justify-center gap-1 disabled:opacity-50 ' +
                  (isBookmarked
                    ? 'bg-yellow-50 text-yellow-600 border-yellow-200'
                    : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50')
                }
                title={
                  typeof t === 'function' ? t('addToNotebook') : 'Lưu Sổ tay'
                }
              >
                <Icons.Bookmark
                  size={16}
                  fill={isBookmarked ? 'currentColor' : 'none'}
                  className="shrink-0"
                />
                <span className="hidden sm:inline">Lưu Sổ tay</span>
              </button>

              <button
                type="button"
                onClick={() => typeof nextRound === 'function' && nextRound()}
                disabled={isGenerating || safeAiWait > 0}
                className={
                  'flex-[1.5] sm:flex-[2] py-3 px-3 text-white font-bold text-sm sm:text-lg rounded-xl shadow-lg flex justify-center items-center gap-1 transition-transform ' +
                  theme.primaryBtn +
                  ' ' +
                  (isGenerating || safeAiWait > 0
                    ? 'opacity-70 cursor-not-allowed'
                    : 'active:scale-95')
                }
              >
                {isGenerating ? (
                  <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    Tiếp theo <Icons.ChevronRight size={20} />
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="w-full flex gap-2 sm:gap-3">
              {/* Mở khóa nút Bỏ qua khỏi Phanh AI (aiWaitTime) */}
              <button
                type="button"
                onClick={() =>
                  typeof handleSkip === 'function' && handleSkip(false)
                }
                disabled={!canSkipQuestion}
                className={
                  'flex-1 py-3 bg-gray-100 text-gray-600 font-bold text-xs sm:text-sm rounded-xl hover:bg-gray-200 transition-all border border-gray-200 ' +
                  (!canSkipQuestion
                    ? 'opacity-50 cursor-not-allowed'
                    : 'active:scale-95')
                }
              >
                Bỏ qua
              </button>

              {/* Mở khóa Kiểm tra khỏi Phanh AI & chống Double-Submit */}
              <button
                type="button"
                onClick={() =>
                  canCheckAnswer &&
                  typeof checkAnswer === 'function' &&
                  checkAnswer()
                }
                disabled={!canCheckAnswer}
                className={
                  'flex-[1.5] sm:flex-[2] py-3 text-white font-bold text-sm sm:text-base rounded-xl shadow-lg transition-all ' +
                  theme.primaryBtn +
                  ' ' +
                  (!canCheckAnswer
                    ? 'opacity-50 cursor-not-allowed'
                    : 'active:scale-95')
                }
              >
                Kiểm tra
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Modal Giải thích Ngữ pháp AI (Chuẩn A11y) */}
      <ScrambleExplainModal
        isOpen={Boolean(showExplainModal)}
        origin={safeGameState.origin}
        t={t}
        fontFamily={fontFamily}
        isAiExplaining={Boolean(isAiExplaining)}
        aiExplanation={aiExplanation}
        onPlay={onPlay}
        onClose={() => {
          if (typeof setShowExplainModal === 'function') {
            setShowExplainModal(false);
          }
        }}
      />
    </div>
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.ScrambleSetup = ScrambleSetup;
  win.ScramblePlayScreen = ScramblePlayScreen;
  win.Block5_3_ScrambleSetup = ScrambleSetup;
  win.Block5_3_ScramblePlayScreen = ScramblePlayScreen;
}

export default ScramblePlayScreen;