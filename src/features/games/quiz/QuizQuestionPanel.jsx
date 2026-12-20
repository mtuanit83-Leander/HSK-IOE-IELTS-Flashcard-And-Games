// ============================================================================
// FILE: src/features/games/quiz/QuizQuestionPanel.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 23:58 (GMT+7)
// NHIỆM VỤ: Khối cột câu hỏi của màn chơi Trắc Nghiệm (`QuizQuestionPanel`),
//           bọc `React.memo` để cô lập hoàn toàn khỏi nhịp re-render 10Hz
//           (`resultTimer`) và 1Hz (`timeLeft`), tối ưu cho 6 lớp thiết bị:
//           1. Thanh Badge khóa chặt 1 dòng (`flex-nowrap overflow-x-auto
//              no-scrollbar`) kết hợp `<DeckCycleBadge />` thích ứng 3 độ rộng
//              và rút gọn nhãn `"Nguồn: "` trên Mobile (< 640px).
//           2. Khung câu hỏi `.game-play-question-card` tương thích Split View
//              khi xoay ngang điện thoại (`.game-play-question-col`), kích hoạt
//              khóa trần `data-sentence-long="true"` (26dvh + cuộn nội bộ) cho
//              cả câu văn dài lẫn chế độ Đảo ngược Nghe dài (> 55 ký tự).
//           3. Dùng CSS Variables (`.game-play-q-text`) tôn trọng `settings`
//              trên Desktop, bảo vệ nét chữ Hán ngắn trên Mobile, chống tràn
//              chuỗi liền bằng duy nhất `[overflow-wrap:anywhere]` (sạch 0 cảnh
//              báo `cssConflict` TailwindCSS IntelliSense) và thu gọn vùng nút
//              Nghe trên màn hình thấp `<= 600px` (Sony XA1).
//           Tuân thủ Cycle-free DAG (`0` `export default` thừa — sạch `tsc` & `Knip`).
// ============================================================================

import React from 'react';
import { Icons } from '@/components/common/Icons';
import { Utils } from '@/utils/helpers';
import { DeckCycleBadge } from '../common/GameSharedUI';

/**
 * Khối Thanh Badge + Khung Câu hỏi Chính của màn chơi Trắc Nghiệm (được bọc `React.memo`).
 * @param {Object} props
 * @param {((key: string) => string) | undefined} [props.t=undefined]
 * @param {string} [props.mainColor='blue']
 * @param {Record<string, string>} [props.theme={}]
 * @param {{
 *   enabled?: boolean,
 *   round?: number,
 *   completedCount?: number,
 *   totalCards?: number,
 *   percent?: number,
 *   isRetryCard?: boolean,
 *   isRescuedCard?: boolean
 * } | null} [props.deckCycleInfo=null]
 * @param {boolean} [props.isRescued=false]
 * @param {boolean} [props.isAiGenerated=false]
 * @param {boolean} [props.showAmmoBadge=false]
 * @param {number} [props.aiAmmoCount=0]
 * @param {number} [props.aiWaitTime=0]
 * @param {boolean} [props.hardMode=false]
 * @param {boolean} [props.isLocked=false]
 * @param {string} [props.gameMode='read']
 * @param {boolean} [props.isChecking=false]
 * @param {boolean} [props.isReverse=false]
 * @param {boolean} [props.isReverseListen=false]
 * @param {boolean} [props.isGenerating=false]
 * @param {string} [props.questionText='...']
 * @param {string} [props.pronunciation='']
 * @param {boolean} [props.showPronunciation=false]
 * @param {Record<string, any>} [props.settings={}]
 * @param {boolean} [props.isLongSentence=false]
 * @param {number} [props.questionChars=0]
 * @param {string} [props.questionCardClass='p-4 sm:p-6 min-h-[82px] sm:min-h-[124px]']
 * @param {string} [props.questionTextAlignClass='text-center']
 * @param {boolean} [props.isAudioPlaying=false]
 * @param {boolean} [props.isLimitedListen=false]
 * @param {number} [props.remainingListens=2]
 * @param {boolean} [props.isListenExhausted=false]
 * @param {(() => void) | undefined} [props.playSequence=undefined]
 * @param {((e: React.MouseEvent<HTMLButtonElement>) => void) | undefined} [props.onGiveUpListen=undefined]
 */
const QuizQuestionPanelBase = ({
  t = undefined,
  mainColor = 'blue',
  theme = {},
  deckCycleInfo = null,
  isRescued = false,
  isAiGenerated = false,
  showAmmoBadge = false,
  aiAmmoCount = 0,
  aiWaitTime = 0,
  hardMode = false,
  isLocked = false,
  gameMode = 'read',
  isChecking = false,
  isReverse = false,
  isReverseListen = false,
  isGenerating = false,
  questionText = '...',
  pronunciation = '',
  showPronunciation = false,
  settings = {},
  isLongSentence = false,
  questionChars = 0,
  questionCardClass = 'p-4 sm:p-6 min-h-[82px] sm:min-h-[124px]',
  questionTextAlignClass = 'text-center',
  isAudioPlaying = false,
  isLimitedListen = false,
  remainingListens = 2,
  isListenExhausted = false,
  playSequence = undefined,
  onGiveUpListen = undefined
}) => {
  // Khóa trần hộp câu hỏi (26dvh + cuộn nội bộ) cho câu văn dài hoặc Đảo ngược Nghe dài (> 55 ký tự)
  const shouldClampQuestionCard = Boolean(
    isLongSentence || (isReverseListen && !isChecking && questionChars > 55)
  );

  const listenBtnTheme =
    theme.listenBtn || 'bg-white border-blue-100 hover:bg-blue-50 text-blue-600';

  return (
    <div className="game-play-question-col flex flex-col gap-1.5 sm:gap-2 min-w-0">
      {/* 1. THANH TIẾN ĐỘ VÒNG THẺ (TRÁI) & HUY HIỆU NGUỒN / ĐỘ KHÓ (PHẢI) — KHÓA 1 DÒNG */}
      <div className="w-full flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar shrink-0 py-0.5">
        <div className="flex items-center shrink-0">
          <DeckCycleBadge cycleInfo={deckCycleInfo} mainColor={mainColor} />
        </div>

        <div className="flex items-center shrink-0 gap-1 sm:gap-1.5 ml-auto">
          {isRescued ? (
            <span
              className="shrink-0 whitespace-nowrap text-[9px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 bg-orange-100 text-orange-700 border border-orange-200 shadow-sm"
              title="Sử dụng dữ liệu dự phòng do mất kết nối"
            >
              <Icons.AlertCircle size={11} className="text-orange-500 shrink-0" />
              <span className="hidden sm:inline">Nguồn: </span>Dự phòng
            </span>
          ) : isAiGenerated ? (
            <span
              className="shrink-0 whitespace-nowrap text-[9px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-sm"
              title="Câu hỏi hoặc đáp án được tạo bởi AI"
            >
              <Icons.Sparkles size={11} className="text-indigo-500 shrink-0" />
              <span className="hidden sm:inline">Nguồn: </span>AI
            </span>
          ) : (
            <span
              className="shrink-0 whitespace-nowrap text-[9px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 bg-slate-100 text-slate-600 border border-slate-200 shadow-sm"
              title="Trích xuất từ Bộ thẻ của bạn"
            >
              <Icons.Layers size={11} className="text-slate-400 shrink-0" />
              <span className="hidden sm:inline">Nguồn: </span>Thẻ gốc
            </span>
          )}

          {showAmmoBadge && aiAmmoCount > 0 && (
            <span
              className="shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-blue-50 text-blue-600 border border-blue-200 tabular-nums"
              title={`Đã nạp sẵn ${aiAmmoCount} câu AI`}
            >
              <Icons.Database size={11} className="text-blue-500 shrink-0" />
              <span className="hidden sm:inline">Đã nạp: </span>
              {aiAmmoCount}
            </span>
          )}

          {aiWaitTime > 0 && (
            <span
              className="shrink-0 whitespace-nowrap text-[9px] sm:text-[10px] px-2 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm bg-indigo-50 text-indigo-600 border border-indigo-200 animate-pulse tabular-nums"
              title="Thời gian chờ an toàn theo cài đặt lõi AI"
            >
              <Icons.Clock size={11} className="text-indigo-500 shrink-0" /> {aiWaitTime}s
            </span>
          )}

          <span
            className={`shrink-0 whitespace-nowrap text-[9px] sm:text-[10px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold uppercase tracking-wider cursor-default ${
              hardMode
                ? 'bg-red-100 text-red-700 border border-red-200'
                : 'bg-green-100 text-green-700 border border-green-200'
            }`}
          >
            {hardMode ? 'Khó' : 'Cơ bản'}
          </span>
        </div>
      </div>

      {/* 2. KHUNG CÂU HỎI CHÍNH (THÍCH ỨNG HEIGHT-AWARE, CHỮ HÁN & SPLIT VIEW) */}
      <div
        data-sentence-long={shouldClampQuestionCard ? 'true' : undefined}
        className={`game-play-question-card custom-scrollbar w-full bg-white rounded-2xl shadow-sm border border-gray-100 relative flex items-center justify-center animate-in transition-all duration-300 ${questionCardClass} ${
          isLocked ? 'blur-md pointer-events-none select-none' : ''
        }`}
      >
        <div className={`w-full px-1 sm:px-4 ${questionTextAlignClass}`}>
          {gameMode === 'read' || isChecking || isReverseListen ? (
            <div className="flex flex-col gap-1.5 sm:gap-2 animate-in fade-in items-center">
              <div
                className="game-play-q-text w-full text-gray-800 [overflow-wrap:anywhere]"
                style={{
                  fontWeight: settings?.fontWeight || 'bold',
                  fontFamily: isReverse ? 'inherit' : Utils.getFontFamily(settings)
                }}
              >
                {questionText}
              </div>

              {showPronunciation && pronunciation && (
                <div className="text-sm sm:text-base text-gray-500 font-medium [overflow-wrap:anywhere]">
                  {pronunciation}
                </div>
              )}

              {/* Thanh điều khiển nghe & đếm lượt cho chế độ Đảo ngược + Luyện Nghe */}
              {isReverseListen && !isChecking && (
                <div className="flex flex-col items-center gap-1 sm:gap-1.5 mt-1.5 pt-1.5 [@media(max-height:600px)]:mt-1 [@media(max-height:600px)]:pt-1 border-t border-gray-100 w-full max-w-sm">
                  <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => !isLocked && playSequence && playSequence()}
                      disabled={isAudioPlaying || isListenExhausted || isLocked}
                      className={`flex items-center gap-1.5 px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-full border text-[11px] sm:text-xs font-bold shadow-sm transition-all ${
                        isListenExhausted || isLocked
                          ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                          : isAudioPlaying
                          ? 'opacity-60 cursor-not-allowed bg-blue-50 border-blue-200 text-blue-600'
                          : `${listenBtnTheme} hover:scale-105 active:scale-95`
                      }`}
                    >
                      <Icons.Volume2
                        size={15}
                        className={isAudioPlaying ? 'animate-pulse' : ''}
                      />
                      <span>{isAudioPlaying ? 'Đang phát...' : 'Nghe tất cả đáp án'}</span>
                    </button>

                    {isLimitedListen && (
                      <span className="text-[11px] sm:text-xs text-gray-500 font-bold bg-gray-100 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full whitespace-nowrap">
                        Lượt nghe: {remainingListens}/2
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onGiveUpListen}
                    className="text-[10px] sm:text-xs text-gray-400 hover:text-red-500 underline font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    disabled={isLocked || isChecking || isGenerating}
                  >
                    Không nghe được? (Chấp nhận sai để xem chữ)
                  </button>
                </div>
              )}

              {gameMode === 'listen' && isChecking && (
                <div className="text-[11px] sm:text-xs text-gray-400 italic mt-0.5">
                  (Đáp án của âm thanh vừa nghe)
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 sm:gap-3 [@media(max-height:600px)]:gap-1.5 animate-in fade-in">
              <button
                type="button"
                onClick={() => !isLocked && playSequence && playSequence()}
                disabled={isAudioPlaying || isListenExhausted || isLocked}
                className={`game-play-listen-btn flex flex-col items-center gap-1 p-4 sm:p-5 rounded-full border-4 shadow-md transition-all ${
                  isListenExhausted || isLocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                    : isAudioPlaying
                    ? 'opacity-50 cursor-not-allowed bg-blue-50 border-blue-200 text-blue-500'
                    : `${listenBtnTheme} hover:scale-105 active:scale-95`
                }`}
              >
                <Icons.Volume2
                  size={32}
                  className={`sm:w-10 sm:h-10 [@media(max-height:600px)]:w-7 [@media(max-height:600px)]:h-7 ${
                    isAudioPlaying ? 'animate-pulse' : ''
                  }`}
                />
                <span className="text-[11px] sm:text-xs font-bold uppercase">
                  {t ? t('startListen') : 'Nghe'}
                </span>
              </button>

              {isLimitedListen && (
                <div className="text-[11px] sm:text-xs text-gray-500 font-bold">
                  Lượt nghe: {remainingListens}/2
                </div>
              )}

              <button
                type="button"
                onClick={onGiveUpListen}
                className="text-[10px] sm:text-xs text-gray-400 hover:text-red-500 underline font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={isLocked || isChecking || isGenerating}
              >
                Không nghe được? (Chấp nhận sai để xem chữ)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const QuizQuestionPanel = React.memo(QuizQuestionPanelBase);
QuizQuestionPanel.displayName = 'QuizQuestionPanel';