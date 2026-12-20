// ============================================================================
// FILE: src/features/games/quiz/QuizOptionsGrid.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 21/12/2026 - 00:02 (GMT+7)
// NHIỆM VỤ: Lưới 4 đáp án của màn chơi Trắc Nghiệm (`QuizOptionsGrid`), bọc
//           `React.memo` để cách ly hoàn toàn khỏi nhịp re-render `10Hz`
//           (`resultTimer`) và `1Hz` (`timeLeft`), tối ưu cho 6 lớp thiết bị:
//           1. Lưới 2 chiều thông minh (`grid-cols-1 sm:grid-cols-2` /
//              `grid-cols-1 lg:grid-cols-2` / `grid-cols-1`) kết hợp thuộc tính
//              `data-landscape-single` cho Phone Landscape Split-Column và lớp
//              `shrink-0` chống Safari iOS bóp chiều cao vùng cuộn.
//           2. Hiển thị tối đa 2 nghĩa (`mainText`) + dòng phụ nghĩa 3+ (`subText`)
//              và giải thích (`opt.meaning`) sau chốt; giữ nguyên 100% `opt.text`
//              gốc khi gọi Loa hoặc lưu Sổ tay (`onBookmark`).
//           3. Mở rộng nút Loa lên `w-10 h-10` (`40×40px`) kèm chặn nổi bọt
//              `onClick`/`onPointerDown`/`onKeyDown` khi `isReverseListen && !isChecking`
//              để chống bấm chọn nhầm đáp án trên màn hình nhỏ `360px` (Sony XA1).
//           4. Dùng duy nhất `[overflow-wrap:anywhere]` (0 cảnh báo `cssConflict`),
//              bảo vệ bộ gõ IME (`!e.isComposing`), Cycle-free DAG (`0` `export default`).
// ============================================================================

import React from 'react';
import { Icons } from '@/components/common/Icons';
import { Utils } from '@/utils/helpers';
import { hasWrongIndex, normalizeNotebookKey } from './quizUiHelpers';

/**
 * @typedef {Object} PreparedQuizOption
 * @property {Record<string, any>} opt
 * @property {number} index
 * @property {string} labelChar
 * @property {string} mainText
 * @property {string} subText
 * @property {string} textToSpeak
 * @property {string} foreignWord
 * @property {string} vietnameseMeaning
 */

/**
 * Xác định lớp `col-span-2` khớp đúng breakpoint cột của `optionsGridClass` khi số đáp án lẻ.
 * @param {string} optionsGridClass
 * @param {boolean} isLastAndOdd
 * @returns {string}
 */
const resolveOddSpanClass = (optionsGridClass, isLastAndOdd) => {
  if (!isLastAndOdd) return '';
  if (optionsGridClass.includes('lg:grid-cols-2')) return 'lg:col-span-2';
  if (optionsGridClass.includes('sm:grid-cols-2')) return 'sm:col-span-2';
  return '';
};

/**
 * Lưới đáp án Trắc Nghiệm đa thiết bị (bọc `React.memo`).
 * @param {Object} props
 * @param {PreparedQuizOption[]} [props.preparedOptions=[]]
 * @param {Record<string, string>} [props.theme={}]
 * @param {string} [props.contentBlurClass='']
 * @param {string} [props.optionsGridClass='grid-cols-1 sm:grid-cols-2']
 * @param {boolean} [props.isLandscapeSingleCol=false]
 * @param {string} [props.optionButtonClass='px-3 py-2.5 sm:px-4 sm:py-3.5 min-h-[48px] sm:min-h-[58px]']
 * @param {string} [props.optionRowAlignClass='items-center']
 * @param {string} [props.optionLabelClass='w-7 h-7 sm:w-8 sm:h-8 text-xs sm:text-sm mr-2.5 sm:mr-3']
 * @param {Record<string, any>} [props.settings={}]
 * @param {string} [props.gameMode='read']
 * @param {boolean} [props.isReverse=false]
 * @param {boolean} [props.isReverseListen=false]
 * @param {boolean} [props.isChecking=false]
 * @param {boolean} [props.isLocked=false]
 * @param {boolean} [props.isGenerating=false]
 * @param {boolean} [props.hasStartedListening=true]
 * @param {boolean} [props.isListenExhausted=false]
 * @param {number | null} [props.selectedOptionIndex=null]
 * @param {Set<number> | number[]} [props.clickedWrongIndices=new Set()]
 * @param {Set<string>} [props.notebookKeySet=new Set()]
 * @param {((idx: number, isCorrect: boolean) => void) | undefined} [props.handleAnswer=undefined]
 * @param {((e: React.MouseEvent<HTMLButtonElement>, textToSpeak: string, optIndex: number) => void) | undefined} [props.onOptionSpeak=undefined]
 * @param {((payload: Record<string, any>) => void) | undefined} [props.onBookmark=undefined]
 */
const QuizOptionsGridBase = ({
  preparedOptions = [],
  theme = {},
  contentBlurClass = '',
  optionsGridClass = 'grid-cols-1 sm:grid-cols-2',
  isLandscapeSingleCol = false,
  optionButtonClass = 'px-3 py-2.5 sm:px-4 sm:py-3.5 min-h-[48px] sm:min-h-[58px]',
  optionRowAlignClass = 'items-center',
  optionLabelClass = 'w-7 h-7 sm:w-8 sm:h-8 text-xs sm:text-sm mr-2.5 sm:mr-3',
  settings = {},
  gameMode = 'read',
  isReverse = false,
  isReverseListen = false,
  isChecking = false,
  isLocked = false,
  isGenerating = false,
  hasStartedListening = true,
  isListenExhausted = false,
  selectedOptionIndex = null,
  clickedWrongIndices = new Set(),
  notebookKeySet = new Set(),
  handleAnswer = undefined,
  onOptionSpeak = undefined,
  onBookmark = undefined
}) => {
  const totalOptions = Array.isArray(preparedOptions) ? preparedOptions.length : 0;
  const isOddOptions = totalOptions % 2 !== 0;
  const isListenLocked = gameMode === 'listen' && !hasStartedListening && !isReverseListen;
  const focusRingClass = theme.focusRing || 'focus:ring-blue-300';
  const defaultSpeakerClass =
    theme.speaker || 'text-blue-600 bg-blue-50 hover:bg-blue-100 border-blue-200';

  /**
   * Tính bộ lớp màu nền / viền / con trỏ cho từng nút đáp án.
   * @param {Record<string, any>} opt
   * @param {number} idx
   * @returns {string}
   */
  const getOptionClass = (opt, idx) => {
    if (isListenLocked) {
      return 'bg-gray-50 border-gray-200 text-gray-400 opacity-80 cursor-not-allowed select-none';
    }
    if (isChecking) {
      if (opt.isCorrect) {
        return 'bg-green-100 border-green-500 text-green-900 shadow-md sm:scale-[1.01] font-bold cursor-default';
      }
      if (idx === selectedOptionIndex && !opt.isCorrect) {
        return 'bg-red-100 border-red-500 text-red-900 font-bold cursor-default';
      }
      return 'bg-gray-50 border-gray-100 text-gray-300 opacity-60 cursor-default';
    }
    if (isGenerating) {
      return 'bg-gray-50 border-gray-200 text-gray-400 opacity-70 cursor-not-allowed select-none';
    }
    if (hasWrongIndex(clickedWrongIndices, idx)) {
      return 'bg-red-50 border-red-200 text-red-300 opacity-80 cursor-not-allowed';
    }
    return 'bg-white border-gray-200 text-gray-700 hover:bg-blue-50 hover:border-blue-200 hover:shadow-md active:scale-[0.98] cursor-pointer';
  };

  /**
   * Tính lớp màu nhãn chữ cái A/B/C/D.
   * @param {Record<string, any>} opt
   * @param {number} idx
   * @returns {string}
   */
  const getLabelClass = (opt, idx) => {
    if (isChecking && opt.isCorrect) return 'bg-green-200 text-green-800';
    if (isChecking && idx === selectedOptionIndex && !opt.isCorrect) {
      return 'bg-red-200 text-red-800';
    }
    return 'bg-gray-50 text-gray-500 border border-gray-100';
  };

  return (
    <div
      className={`game-play-options-col custom-scrollbar flex flex-col w-full min-w-0 transition-all duration-300 ${contentBlurClass}`}
    >
      <div
        data-landscape-single={isLandscapeSingleCol ? 'true' : undefined}
        className={`game-play-options-grid shrink-0 grid gap-2 sm:gap-3 w-full ${optionsGridClass}`}
      >
        {preparedOptions.map((item) => {
          const {
            opt,
            index: i,
            labelChar,
            mainText,
            subText,
            textToSpeak,
            foreignWord,
            vietnameseMeaning
          } = item;

          const isClickedWrong = hasWrongIndex(clickedWrongIndices, i);
          const btnClass = getOptionClass(opt, i);
          const oddSpanClass = resolveOddSpanClass(
            optionsGridClass,
            isOddOptions && i === totalOptions - 1
          );

          const statusIcon =
            isChecking && opt.isCorrect ? (
              <Icons.CheckCircle size={19} className="text-green-700 shrink-0" />
            ) : (isChecking && i === selectedOptionIndex && !opt.isCorrect) || isClickedWrong ? (
              <Icons.X
                size={19}
                className={`shrink-0 ${isClickedWrong ? 'text-red-300' : 'text-red-700'}`}
              />
            ) : null;

          const showOptionSpeaker =
            Boolean(textToSpeak) && ((isReverseListen && !isChecking) || isChecking);
          const isOptionSpeakerDisabled =
            isLocked || (isReverseListen && !isChecking && isListenExhausted);
          const isLargeTouchSpeaker = isReverseListen && !isChecking;

          let speakerColorClass = defaultSpeakerClass;
          if (isOptionSpeakerDisabled) {
            speakerColorClass =
              'text-gray-400 bg-gray-100 border-gray-200 opacity-50 cursor-not-allowed';
          } else if (isChecking) {
            if (opt.isCorrect) {
              speakerColorClass =
                'text-green-700 bg-green-200 hover:bg-green-300 border-green-300';
            } else if (i === selectedOptionIndex && !opt.isCorrect) {
              speakerColorClass = 'text-red-700 bg-red-200 hover:bg-red-300 border-red-300';
            } else {
              speakerColorClass =
                'text-gray-500 bg-gray-100 hover:bg-gray-200 border-gray-200 opacity-80';
            }
          }

          const isOptInNotebook =
            Boolean(foreignWord) && notebookKeySet.has(normalizeNotebookKey(foreignWord));
          const isDisabled =
            isChecking || isClickedWrong || isListenLocked || isLocked || isGenerating;

          const mainTextToneClass =
            isReverseListen && !isChecking
              ? 'italic text-gray-500'
              : isReverse
              ? 'text-gray-800'
              : '';

          return (
            <div
              key={i}
              role="button"
              tabIndex={isDisabled ? -1 : 0}
              aria-disabled={isDisabled}
              onClick={() => {
                if (!isDisabled && handleAnswer) {
                  handleAnswer(i, Boolean(opt.isCorrect));
                }
              }}
              onKeyDown={(e) => {
                // Chặn nổi bọt từ nút con (Loa / Bookmark) & bảo vệ bộ gõ IME
                if (e.target !== e.currentTarget || e.nativeEvent?.isComposing) return;
                if (!isDisabled && handleAnswer && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  handleAnswer(i, Boolean(opt.isCorrect));
                }
              }}
              className={`game-play-option-btn w-full border-2 rounded-xl shadow-sm transition-all text-left flex justify-between gap-2 outline-none focus:ring-2 ${focusRingClass} ${optionButtonClass} ${optionRowAlignClass} ${btnClass} ${oddSpanClass}`}
            >
              <div className={`flex w-full min-w-0 ${optionRowAlignClass}`}>
                <span
                  className={`rounded-lg flex items-center justify-center font-bold flex-none shadow-inner ${optionLabelClass} ${getLabelClass(
                    opt,
                    i
                  )}`}
                >
                  {labelChar}
                </span>

                <div className="flex flex-col flex-1 min-w-0">
                  <span
                    className={`game-play-opt-text [overflow-wrap:anywhere] ${
                      isClickedWrong ? 'line-through' : ''
                    } ${mainTextToneClass}`}
                    style={{
                      fontWeight: settings?.fontWeight || 'normal',
                      fontFamily:
                        isReverse && !isReverseListen ? Utils.getFontFamily(settings) : 'inherit'
                    }}
                  >
                    {mainText}
                  </span>

                  {subText && isChecking && (
                    <span
                      className={`text-[11px] sm:text-xs mt-0.5 font-medium opacity-70 animate-in fade-in slide-in-from-top-1 [overflow-wrap:anywhere] ${
                        isClickedWrong ? 'line-through' : ''
                      }`}
                    >
                      {subText}
                    </span>
                  )}

                  {isChecking && opt.meaning && (
                    <span className="text-xs sm:text-sm text-gray-500 italic mt-0.5 animate-in fade-in slide-in-from-top-1 font-medium [overflow-wrap:anywhere]">
                      {opt.meaning}
                    </span>
                  )}
                </div>
              </div>

              {(showOptionSpeaker || (isChecking && foreignWord) || statusIcon) && (
                <div className="flex items-center shrink-0 gap-1 sm:gap-1.5 ml-1">
                  {showOptionSpeaker && (
                    <button
                      type="button"
                      disabled={isOptionSpeakerDisabled}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => onOptionSpeak && onOptionSpeak(e, textToSpeak, i)}
                      onKeyDown={(e) => e.stopPropagation()}
                      className={`rounded-full flex-none flex items-center justify-center transition-transform border shadow-sm ${
                        isLargeTouchSpeaker ? 'w-10 h-10 ml-1' : 'w-8 h-8 sm:w-9 sm:h-9'
                      } ${isOptionSpeakerDisabled ? '' : 'active:scale-90 cursor-pointer'} ${speakerColorClass}`}
                      title={
                        isOptionSpeakerDisabled
                          ? 'Đã hết lượt nghe ở Chế độ Khó'
                          : 'Nghe phát âm'
                      }
                    >
                      <Icons.Volume2 size={isLargeTouchSpeaker ? 19 : 17} />
                    </button>
                  )}

                  {isChecking && foreignWord && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onBookmark) {
                          onBookmark({
                            isSmartTarget: true,
                            display: foreignWord,
                            save: foreignWord,
                            analysis: vietnameseMeaning
                          });
                        }
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex-none flex items-center justify-center transition-transform active:scale-90 border shadow-sm cursor-pointer ${
                        isOptInNotebook
                          ? 'text-yellow-600 bg-yellow-100 hover:bg-yellow-200 border-yellow-300'
                          : 'text-gray-400 bg-gray-50 hover:bg-gray-100 border-gray-200 hover:text-yellow-500'
                      }`}
                      title={isOptInNotebook ? 'Đã lưu trong Sổ tay' : 'Lưu vào Sổ tay'}
                    >
                      <Icons.Bookmark
                        size={17}
                        fill={isOptInNotebook ? 'currentColor' : 'none'}
                      />
                    </button>
                  )}

                  {statusIcon && <div className="flex-none">{statusIcon}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const QuizOptionsGrid = React.memo(QuizOptionsGridBase);
QuizOptionsGrid.displayName = 'QuizOptionsGrid';