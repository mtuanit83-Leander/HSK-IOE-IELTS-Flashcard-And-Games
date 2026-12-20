// ============================================================================
// FILE: src/features/games/quiz/QuizPlayChrome.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 23:48 (GMT+7)
// NHIỆM VỤ: Chứa 3 khối khung viền & lớp phủ của màn chơi Trắc Nghiệm:
//           1. `QuizPlayOverlays`: Dialog A11y xác nhận thoát sớm (cảnh báo
//              án phạt +1 sai khi câu đã lộ đề), Toast Cơ hội thứ 2, Toast
//              Hết giờ và Lớp phủ Tạm dừng.
//           2. `QuizPlayHeader`: Thanh HUD đỉnh Height-Aware (`.game-play-header-bar`),
//              cô lập hoàn toàn nhịp đếm ngược `timeLeft` (1 lần/giây).
//           3. `QuizPlayFooter`: Thanh điều khiển đáy Flex chống đè trên 360px
//              (`.game-play-footer`, `.game-play-footer-btn`, `.pb-safe`), cô lập
//              hoàn toàn nhịp `resultTimer` (10 lần/giây) & `isResultPaused` khỏi
//              khung câu hỏi và lưới đáp án (bảo vệ mượt khung hình Sony XA1).
//           Tuân thủ Cycle-free DAG (`0` `export default` thừa — sạch `tsc` & `Knip`).
// ============================================================================

import React from 'react';
import { Icons } from '@/components/common/Icons';
import { getTimerColor } from '../common/gameHelpers';
import { formatResultCountdown } from './quizUiHelpers';

// ============================================================================
// 1. LỚP PHỦ DIALOG THOÁT SỚM, TOAST THÔNG BÁO & TẠM DỪNG (QUIZ PLAY OVERLAYS)
// ============================================================================

/**
 * Hiển thị các lớp phủ nổi trên màn chơi Trắc Nghiệm (Modal thoát sớm, Toast, Pause).
 * @param {Object} props
 * @param {boolean} [props.showConfirmEnd=false]
 * @param {boolean} [props.isCurrentExposedUnanswered=false]
 * @param {(() => void) | undefined} [props.onCancelEnd=undefined]
 * @param {(() => void) | undefined} [props.onConfirmEnd=undefined]
 * @param {boolean} [props.showChanceToast=false]
 * @param {string | null} [props.feedbackType=null]
 * @param {boolean} [props.isPaused=false]
 * @param {(() => void) | undefined} [props.onPause=undefined]
 * @param {((key: string) => string) | undefined} [props.t=undefined]
 * @param {Record<string, string>} [props.theme={}]
 */
export const QuizPlayOverlays = ({
  showConfirmEnd = false,
  isCurrentExposedUnanswered = false,
  onCancelEnd = undefined,
  onConfirmEnd = undefined,
  showChanceToast = false,
  feedbackType = null,
  isPaused = false,
  onPause = undefined,
  t = undefined,
  theme = {}
}) => {
  return (
    <>
      {/* POPUP XÁC NHẬN THOÁT GAME (A11y Dialog + Backdrop + Cảnh báo kỷ luật +1 sai) */}
      {showConfirmEnd && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quiz-confirm-end-title"
          onClick={onCancelEnd}
          className="absolute inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center animate-in fade-in p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white p-5 sm:p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border-2 border-red-100 flex flex-col items-center"
          >
            <div className="w-14 h-14 sm:w-16 sm:h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mb-3 sm:mb-4">
              <Icons.AlertCircle size={30} />
            </div>
            <h3
              id="quiz-confirm-end-title"
              className="text-lg sm:text-xl font-black text-gray-800 mb-2"
            >
              Kết thúc sớm?
            </h3>
            <p className="text-gray-600 text-xs sm:text-sm mb-5 sm:mb-6">
              {isCurrentExposedUnanswered ? (
                <>
                  Câu hỏi hiện tại chưa trả lời xong sẽ bị tính là{' '}
                  <span className="font-bold text-red-600">trả lời sai (+1)</span> và đặt lại chuỗi
                  đúng. Bạn có chắc chắn muốn kết thúc?
                </>
              ) : (
                'Kết quả các câu hỏi đã hoàn thành sẽ được tổng kết ngay bây giờ. Bạn có chắc chắn muốn kết thúc?'
              )}
            </p>
            <div className="flex w-full gap-3">
              <button
                type="button"
                onClick={onCancelEnd}
                className="flex-1 py-2.5 sm:py-3 bg-gray-100 text-gray-700 font-bold text-sm rounded-xl hover:bg-gray-200 transition-colors"
              >
                Chơi tiếp
              </button>
              <button
                type="button"
                onClick={onConfirmEnd}
                className="flex-1 py-2.5 sm:py-3 bg-red-600 text-white font-bold text-sm rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Thoát ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST CƠ HỘI THỨ 2 */}
      {showChanceToast && (
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 animate-in fade-in pointer-events-none">
          <div className="bg-orange-500 text-white px-5 py-2.5 rounded-full shadow-2xl font-bold text-sm flex items-center gap-2 border-2 border-white whitespace-nowrap">
            <Icons.AlertCircle size={18} /> {t ? t('secondChance') : 'Cơ hội thứ 2!'}
          </div>
        </div>
      )}

      {/* TOAST HẾT GIỜ */}
      {feedbackType === 'timeout' && (
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 animate-in fade-in pointer-events-none">
          <div className="bg-red-500 text-white px-5 py-2.5 rounded-full shadow-2xl font-bold text-sm flex items-center gap-2 border-2 border-white whitespace-nowrap">
            <Icons.Clock size={18} /> HẾT GIỜ!
          </div>
        </div>
      )}

      {/* MÀN HÌNH TẠM DỪNG */}
      {isPaused && (
        <div className="absolute inset-0 z-40 bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center animate-in fade-in">
          <div className="bg-white p-6 rounded-2xl shadow-2xl border-2 border-gray-100 flex flex-col items-center gap-4">
            <h3 className="text-xl sm:text-2xl font-black text-gray-700 tracking-widest uppercase">
              TẠM DỪNG
            </h3>
            <button
              type="button"
              onClick={onPause}
              className={`w-16 h-16 rounded-full text-white flex items-center justify-center shadow-lg hover:scale-110 transition-transform ${
                theme.btn || 'bg-blue-600 hover:bg-blue-700'
              }`}
              title="Tiếp tục"
            >
              <Icons.Play size={32} fill="currentColor" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

// ============================================================================
// 2. THANH TIÊU ĐỀ HUD ĐỈNH (QUIZ PLAY HEADER — HEIGHT-AWARE & CÔ LẬP TIMER)
// ============================================================================

/**
 * Thanh HUD đỉnh gọn nhẹ thích ứng chiều cao màn hình (`<= 740px`, `<= 600px`, Landscape).
 * @param {Object} props
 * @param {((key: string) => string) | undefined} [props.t=undefined]
 * @param {(() => void) | undefined} [props.onBack=undefined]
 * @param {(() => void) | undefined} [props.onPause=undefined]
 * @param {boolean} [props.isPaused=false]
 * @param {number} [props.streak=0]
 * @param {number} [props.correctCount=0]
 * @param {number} [props.wrongCount=0]
 * @param {boolean} [props.timerMode=false]
 * @param {number} [props.timeLeft=30]
 * @param {number} [props.totalTime=30]
 * @param {boolean} [props.isBookmarkLocked=false]
 * @param {boolean} [props.isQuestionInNotebook=false]
 * @param {string} [props.gameMode='read']
 * @param {(() => void) | undefined} [props.onBookmarkQuestion=undefined]
 */
export const QuizPlayHeader = ({
  t = undefined,
  onBack = undefined,
  onPause = undefined,
  isPaused = false,
  streak = 0,
  correctCount = 0,
  wrongCount = 0,
  timerMode = false,
  timeLeft = 30,
  totalTime = 30,
  isBookmarkLocked = false,
  isQuestionInNotebook = false,
  gameMode = 'read',
  onBookmarkQuestion = undefined
}) => {
  return (
    <div className="flex flex-col bg-white border-b border-gray-200/80 shadow-sm z-10 shrink-0">
      <div className="game-play-header-bar flex justify-between items-center px-2.5 sm:px-3.5 py-2 sm:py-2.5 gap-2">
        {/* Cụm trái: Quay lại & Tạm dừng */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="text-gray-500 hover:text-gray-700 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
            title={t ? t('backMenu') : 'Quay lại'}
          >
            <Icons.ChevronLeft size={22} className="sm:w-6 sm:h-6" />
          </button>
          <button
            type="button"
            onClick={onPause}
            className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
              isPaused
                ? 'bg-green-100 text-green-600'
                : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
            }`}
            title={isPaused ? 'Tiếp tục' : 'Tạm dừng'}
          >
            {isPaused ? <Icons.Play size={15} fill="currentColor" /> : <Icons.Pause size={15} />}
          </button>
        </div>

        {/* Cụm giữa: Streak, Đúng/Sai & Đồng hồ đếm ngược */}
        <div className="flex items-center gap-2 sm:gap-3 bg-gray-100 px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full shadow-inner text-xs sm:text-sm tabular-nums min-w-0">
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-orange-500 font-bold">🔥 {streak}</span>
          </div>
          <span className="text-gray-300 text-xs" aria-hidden="true">
            |
          </span>
          <div className="flex items-center gap-1.5 font-bold whitespace-nowrap">
            <span className="text-green-600">{correctCount}</span>
            <span className="text-gray-300">/</span>
            <span className="text-red-500">{wrongCount}</span>
          </div>
          {timerMode && (
            <>
              <span className="text-gray-300 text-xs" aria-hidden="true">
                |
              </span>
              <div
                className={`flex items-center gap-1 font-mono font-bold whitespace-nowrap ${getTimerColor(
                  timeLeft,
                  totalTime
                )}`}
              >
                <Icons.Clock size={14} className="sm:w-4 sm:h-4" /> {timeLeft}s
              </div>
            </>
          )}
        </div>

        {/* Cụm phải: Bookmark duy nhất cho câu hỏi chính */}
        <div className="flex items-center gap-1 shrink-0">
          {!isBookmarkLocked ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (typeof onBookmarkQuestion === 'function') {
                  onBookmarkQuestion();
                }
              }}
              className={`p-1.5 sm:p-2 rounded-lg transition-colors ${
                isQuestionInNotebook
                  ? 'text-yellow-500 bg-yellow-50 hover:bg-yellow-100'
                  : 'text-gray-400 hover:text-yellow-500 hover:bg-gray-100'
              }`}
              title={
                isQuestionInNotebook
                  ? 'Đã lưu trong Sổ tay'
                  : t
                  ? t('addToNotebook')
                  : 'Lưu vào Sổ tay'
              }
            >
              <Icons.Bookmark size={19} fill={isQuestionInNotebook ? 'currentColor' : 'none'} />
            </button>
          ) : (
            <div
              className="p-1.5 sm:p-2 text-gray-300 opacity-50 cursor-not-allowed"
              title={
                gameMode === 'listen'
                  ? 'Đang ở chế độ Nghe. Trả lời xong mới được lưu!'
                  : 'Đang ở chế độ hỏi Nghĩa. Trả lời xong mới được lưu!'
              }
            >
              <Icons.Bookmark size={19} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. THANH ĐIỀU KHIỂN ĐÁY (QUIZ PLAY FOOTER — CÔ LẬP RESULT TIMER 10HZ)
// ============================================================================

/**
 * Thanh điều khiển cố định đáy (Kết thúc / Bỏ qua / Đợi Space / Tiếp theo).
 * @param {Object} props
 * @param {(() => void) | undefined} [props.onRequestEnd=undefined]
 * @param {boolean} [props.isChecking=false]
 * @param {boolean} [props.isResultPaused=false]
 * @param {(() => void) | undefined} [props.toggleResultPause=undefined]
 * @param {number} [props.resultTimer=0]
 * @param {(() => void) | undefined} [props.onNext=undefined]
 * @param {boolean} [props.isSkipGuardActive=false]
 * @param {boolean} [props.isGenerating=false]
 * @param {number} [props.aiWaitTime=0]
 * @param {string | null} [props.feedbackType=null]
 * @param {Record<string, string>} [props.theme={}]
 * @param {(() => void) | undefined} [props.onSkip=undefined]
 * @param {boolean} [props.isLocked=false]
 */
export const QuizPlayFooter = ({
  onRequestEnd = undefined,
  isChecking = false,
  isResultPaused = false,
  toggleResultPause = undefined,
  resultTimer = 0,
  onNext = undefined,
  isSkipGuardActive = false,
  isGenerating = false,
  aiWaitTime = 0,
  feedbackType = null,
  theme = {},
  onSkip = undefined,
  isLocked = false
}) => {
  const nextBtnColorClass =
    feedbackType === 'correct'
      ? 'bg-green-500 hover:bg-green-600'
      : theme.btn || 'bg-blue-600 hover:bg-blue-700';
  const isNextHardDisabled = isGenerating || aiWaitTime > 0;
  const isNextDisabled = isNextHardDisabled || isSkipGuardActive;

  return (
    <div className="game-play-footer w-full p-2.5 sm:p-3.5 bg-white border-t border-gray-200 shrink-0 flex items-center justify-between gap-2 sm:gap-3 z-10 pb-safe shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
      <button
        type="button"
        onClick={onRequestEnd}
        className="shrink-0 text-red-500 hover:text-red-700 font-bold text-xs flex items-center gap-1 transition-colors px-2 py-2 hover:bg-red-50 rounded-lg"
        title="Kết thúc"
      >
        <Icons.X size={16} /> <span className="hidden sm:inline">Kết thúc</span>
      </button>

      <div className="flex-1 min-w-0 flex justify-center sm:justify-end max-w-md ml-auto">
        {isChecking ? (
          <div className="w-full flex gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => toggleResultPause && toggleResultPause()}
              title={
                isResultPaused
                  ? 'Nhấn Space để tiếp tục đếm ngược'
                  : 'Nhấn Space để tạm giữ màn hình kết quả'
              }
              className={`game-play-footer-btn flex-1 py-2.5 sm:py-3.5 px-2 font-bold text-xs sm:text-sm rounded-xl border-2 transition-all flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap tabular-nums ${
                isResultPaused
                  ? 'bg-yellow-50 text-yellow-700 border-yellow-300 shadow-inner'
                  : 'bg-white text-gray-500 hover:bg-gray-50 border-gray-200'
              }`}
            >
              {isResultPaused ? (
                <>
                  <Icons.Play size={15} fill="currentColor" /> Đã dừng
                </>
              ) : resultTimer < 0 ? (
                <>
                  <Icons.Volume2 size={15} className="animate-pulse text-blue-500" /> Đang đọc...
                </>
              ) : (
                <>
                  <Icons.Pause size={15} fill="currentColor" /> Đợi (
                  {formatResultCountdown(resultTimer)})
                </>
              )}
              <kbd
                className={`hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border leading-none ${
                  isResultPaused
                    ? 'bg-yellow-100 text-yellow-800 border-yellow-300'
                    : 'bg-gray-100 text-gray-500 border-gray-200'
                }`}
              >
                Space
              </kbd>
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={isNextDisabled}
              title={
                aiWaitTime > 0
                  ? `Đang chờ cooldown lõi AI (${aiWaitTime}s)`
                  : isSkipGuardActive
                  ? 'Khóa chống bấm đúp 0.3s'
                  : 'Chuyển sang câu tiếp theo ngay'
              }
              className={`game-play-footer-btn flex-[2] py-2.5 sm:py-3.5 px-3 text-white font-bold text-sm sm:text-base rounded-xl shadow-lg flex justify-center items-center gap-1.5 sm:gap-2 transition-transform ${nextBtnColorClass} ${
                isNextHardDisabled
                  ? 'opacity-70 cursor-not-allowed'
                  : isSkipGuardActive
                  ? 'opacity-90 cursor-not-allowed'
                  : 'active:scale-95'
              }`}
            >
              {isGenerating ? (
                <>
                  <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>{' '}
                  Đang tải...
                </>
              ) : (
                <>
                  Tiếp theo <Icons.ChevronRight size={19} className="sm:w-5 sm:h-5" />
                </>
              )}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSkip}
            disabled={aiWaitTime > 0 || isGenerating || isLocked}
            className={`game-play-footer-btn w-full py-2.5 sm:py-3.5 bg-gray-100 text-gray-600 font-bold text-xs sm:text-sm rounded-xl hover:bg-gray-200 transition-all border border-gray-200 flex items-center justify-center gap-2 ${
              aiWaitTime > 0 || isGenerating || isLocked
                ? 'opacity-50 cursor-not-allowed'
                : 'active:scale-95'
            }`}
          >
            Bỏ qua câu này <Icons.SkipForward size={17} className="sm:w-5 sm:h-5" />
          </button>
        )}
      </div>
    </div>
  );
};