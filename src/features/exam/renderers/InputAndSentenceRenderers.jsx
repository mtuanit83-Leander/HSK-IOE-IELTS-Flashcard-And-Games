// ============================================================================
// FILE 73c/120: src/features/exam/renderers/InputAndSentenceRenderers.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Tách từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:16 (GMT+7)
// NHIỆM VỤ: Cụm Renderer nguyên tử cho 4 dạng câu hỏi nhập liệu & tương tác
//           cấu trúc câu trong Phòng thi Khảo thí:
//           1. FillBlankQuestionBody (Điền từ khuyết + Word Bank + Khiên IME)
//           2. SpotMistakeQuestionBody (Tìm lỗi sai 2 bước + Khiên IME)
//           3. ScrambleQuestionBody (Ghép câu tương tác 2 khay từ)
//           4. MatchQuestionBody (Nối từ & nghĩa 2 cột + đếm lỗi sai)
// ============================================================================

import React from 'react';
import { renderClozeSentence } from './examShellUtils';

// ============================================================================
// 1. DẠNG ĐIỀN TỪ KHUYẾT (FILL BLANK)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   localStatus?: string,
 *   textInput?: string,
 *   onTextInputChange?: (value: string) => void,
 *   onCheckFillBlank?: (customVal?: string | null) => void
 * }} props
 */
export const FillBlankQuestionBody = ({
  content = {},
  localStatus = 'idle',
  textInput = '',
  onTextInputChange = undefined,
  onCheckFillBlank = undefined
}) => {
  const wordBank = Array.isArray(content?.wordBank) ? content.wordBank : [];
  const displaySentence =
    content?.displaySentence ||
    content?.term ||
    content?.question?.term ||
    '';
  const hintText = content?.hint || content?.definition || '';

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-5">
      <div className="w-full p-5 bg-blue-50/50 border-2 border-blue-100 rounded-2xl text-center">
        <p className="text-lg sm:text-xl font-black text-gray-800 leading-relaxed">
          {renderClozeSentence(displaySentence)}
        </p>
        {hintText && (
          <p className="text-xs sm:text-sm text-gray-500 font-medium mt-2 italic">
            💡 {hintText}
          </p>
        )}
      </div>

      {wordBank.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 w-full">
          {wordBank.map((wb, idx) => {
            const wbText =
              typeof wb === 'object' && wb !== null
                ? String(wb.text || '')
                : String(wb || '');
            return (
              <button
                key={idx}
                type="button"
                disabled={localStatus !== 'idle'}
                onClick={() => {
                  if (typeof onCheckFillBlank === 'function') {
                    onCheckFillBlank(wbText);
                  }
                }}
                className="px-4 py-2 bg-white hover:bg-blue-50 border-2 border-blue-200 rounded-xl font-bold text-sm text-blue-700 shadow-sm active:scale-95 transition-all"
              >
                {wbText}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex gap-2 w-full">
        <input
          type="text"
          value={textInput}
          disabled={localStatus !== 'idle'}
          onChange={(e) => {
            if (typeof onTextInputChange === 'function') {
              onTextInputChange(e.target.value);
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent?.isComposing &&
              typeof onCheckFillBlank === 'function'
            ) {
              onCheckFillBlank();
            }
          }}
          placeholder="Gõ từ còn thiếu vào đây..."
          autoComplete="off"
          spellCheck="false"
          className="flex-1 p-3.5 rounded-xl border-2 border-gray-200 focus:border-blue-500 outline-none font-bold text-gray-800"
        />
        {localStatus === 'idle' && (
          <button
            type="button"
            disabled={!textInput.trim()}
            onClick={() => {
              if (typeof onCheckFillBlank === 'function') {
                onCheckFillBlank();
              }
            }}
            className="px-6 py-3.5 bg-blue-600 disabled:bg-gray-300 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md transition-all"
          >
            Kiểm tra
          </button>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. DẠNG TÌM LỖI SAI (SPOT MISTAKE - 2 STEPS)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   mistakeChunks?: string[],
 *   selectedChunks?: number[],
 *   mistakeStep?: number,
 *   textInput?: string,
 *   localStatus?: string,
 *   onToggleChunk?: (idx: number) => void,
 *   onVerifyMistakeChunk?: () => void,
 *   onTextInputChange?: (value: string) => void,
 *   onBackToStep1?: () => void,
 *   onCheckMistakeCorrection?: () => void
 * }} props
 */
export const SpotMistakeQuestionBody = ({
  content = {},
  mistakeChunks = [],
  selectedChunks = [],
  mistakeStep = 1,
  textInput = '',
  localStatus = 'idle',
  onToggleChunk = undefined,
  onVerifyMistakeChunk = undefined,
  onTextInputChange = undefined,
  onBackToStep1 = undefined,
  onCheckMistakeCorrection = undefined
}) => {
  const safeChunks = Array.isArray(mistakeChunks) ? mistakeChunks : [];
  const safeSelectedChunks = Array.isArray(selectedChunks) ? selectedChunks : [];
  const sentenceHint =
    content?.definition ||
    content?.origin?.definition ||
    content?.origin?.meaning ||
    '';

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-5">
      <div className="text-center">
        <span className="text-xs font-bold text-red-600 uppercase tracking-wider">
          Bước 1: Chạm vào từ bị sai trong câu ➔ Bước 2: Gõ từ sửa lại cho đúng
        </span>
        {sentenceHint && (
          <p className="text-xs sm:text-sm text-gray-500 mt-1 italic">
            Nghĩa câu: {sentenceHint}
          </p>
        )}
      </div>

      <div className="w-full p-5 bg-red-50/40 border-2 border-red-100 rounded-2xl flex flex-wrap justify-center gap-2">
        {safeChunks.map((chunk, idx) => {
          const isSelected = safeSelectedChunks.includes(idx);
          return (
            <button
              key={idx}
              type="button"
              disabled={localStatus !== 'idle'}
              onClick={() => {
                if (typeof onToggleChunk === 'function') {
                  onToggleChunk(idx);
                }
              }}
              className={`px-3 py-1.5 rounded-xl font-bold text-base sm:text-lg border-2 transition-all ${
                isSelected
                  ? 'bg-red-600 text-white border-red-600 shadow-md scale-105'
                  : 'bg-white text-gray-800 border-gray-200 hover:border-red-300'
              }`}
            >
              {chunk}
            </button>
          );
        })}
      </div>

      {mistakeStep === 1 && localStatus === 'idle' && (
        <button
          type="button"
          disabled={safeSelectedChunks.length === 0}
          onClick={() => {
            if (typeof onVerifyMistakeChunk === 'function') {
              onVerifyMistakeChunk();
            }
          }}
          className="px-6 py-3 bg-red-600 disabled:bg-gray-300 text-white font-bold rounded-xl shadow-md transition-all"
        >
          Xác nhận vị trí sai ➔ Sửa lỗi
        </button>
      )}

      {mistakeStep === 2 && (
        <div className="flex flex-col sm:flex-row gap-2 w-full animate-in fade-in">
          <input
            type="text"
            value={textInput}
            disabled={localStatus !== 'idle'}
            onChange={(e) => {
              if (typeof onTextInputChange === 'function') {
                onTextInputChange(e.target.value);
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent?.isComposing &&
                typeof onCheckMistakeCorrection === 'function'
              ) {
                onCheckMistakeCorrection();
              }
            }}
            placeholder="Gõ từ đúng để thay thế cho từ sai..."
            autoComplete="off"
            spellCheck="false"
            className="flex-1 p-3.5 rounded-xl border-2 border-red-300 focus:border-red-500 outline-none font-bold text-gray-800"
          />
          {localStatus === 'idle' && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (typeof onBackToStep1 === 'function') {
                    onBackToStep1();
                  }
                }}
                className="px-4 py-3.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-sm"
              >
                Chọn lại
              </button>
              <button
                type="button"
                disabled={!textInput.trim()}
                onClick={() => {
                  if (typeof onCheckMistakeCorrection === 'function') {
                    onCheckMistakeCorrection();
                  }
                }}
                className="px-6 py-3.5 bg-red-600 disabled:bg-gray-300 hover:bg-red-700 text-white font-bold rounded-xl shadow-md transition-all"
              >
                Chốt sửa lỗi
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. DẠNG GHÉP CÂU (SCRAMBLE)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   scramblePool?: Array<{ id: string, text: string }>,
 *   scrambleSelected?: Array<{ id: string, text: string }>,
 *   localStatus?: string,
 *   onSelectToken?: (item: { id: string, text: string }) => void,
 *   onRemoveToken?: (id: string) => void,
 *   onCheckScramble?: () => void
 * }} props
 */
export const ScrambleQuestionBody = ({
  content = {},
  scramblePool = [],
  scrambleSelected = [],
  localStatus = 'idle',
  onSelectToken = undefined,
  onRemoveToken = undefined,
  onCheckScramble = undefined
}) => {
  const safePool = Array.isArray(scramblePool) ? scramblePool : [];
  const safeSelected = Array.isArray(scrambleSelected) ? scrambleSelected : [];
  const remainingPool = safePool.filter(
    (item) => !safeSelected.some((s) => s.id === item.id)
  );
  const meaningHint =
    content?.definition ||
    content?.origin?.definition ||
    content?.origin?.meaning ||
    '';

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-4">
      {meaningHint && (
        <div className="w-full p-3.5 bg-orange-50 border border-orange-200 rounded-xl text-center text-sm font-bold text-orange-900">
          💡 Nghĩa: {meaningHint}
        </div>
      )}

      {/* Khung câu đang ghép */}
      <div className="w-full min-h-[76px] p-4 bg-gray-50 border-2 border-dashed border-gray-300 rounded-2xl flex flex-wrap items-center gap-2">
        {safeSelected.length === 0 ? (
          <span className="text-xs text-gray-400 font-medium mx-auto">
            Chạm vào các thẻ từ bên dưới theo đúng thứ tự để ghép thành câu...
          </span>
        ) : (
          safeSelected.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={localStatus !== 'idle'}
              onClick={() => {
                if (typeof onRemoveToken === 'function') {
                  onRemoveToken(item.id);
                }
              }}
              className="px-3.5 py-2 bg-orange-600 text-white font-bold text-sm rounded-xl shadow-sm hover:bg-orange-700 transition-all"
            >
              {item.text}
            </button>
          ))
        )}
      </div>

      {/* Kho thẻ từ bên dưới */}
      <div className="w-full p-4 bg-white border border-gray-200 rounded-2xl flex flex-wrap justify-center gap-2">
        {remainingPool.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={localStatus !== 'idle'}
            onClick={() => {
              if (typeof onSelectToken === 'function') {
                onSelectToken(item);
              }
            }}
            className="px-3.5 py-2 bg-gray-100 hover:bg-orange-50 text-gray-800 border border-gray-300 font-bold text-sm rounded-xl transition-all active:scale-95"
          >
            {item.text}
          </button>
        ))}
      </div>

      {localStatus === 'idle' && (
        <button
          type="button"
          disabled={safeSelected.length === 0}
          onClick={() => {
            if (typeof onCheckScramble === 'function') {
              onCheckScramble();
            }
          }}
          className="w-full py-3.5 bg-orange-600 disabled:bg-gray-300 hover:bg-orange-700 text-white font-bold rounded-xl shadow-md transition-all"
        >
          Kiểm tra câu ghép
        </button>
      )}
    </div>
  );
};

// ============================================================================
// 4. DẠNG NỐI TỪ & NGHĨA (MATCH 2 CỘT)
// ============================================================================
/**
 * @param {{
 *   matchColumns?: {
 *     left?: Array<{ id: string, text: string, pairId: string }>,
 *     right?: Array<{ id: string, text: string, pairId: string, isTrap?: boolean }>
 *   },
 *   matchLeftSelected?: { id: string, text: string, pairId: string } | null,
 *   matchedPairIds?: string[],
 *   matchMistakes?: number,
 *   localStatus?: string,
 *   onSelectLeft?: (item: { id: string, text: string, pairId: string }) => void,
 *   onClickRight?: (item: { id: string, text: string, pairId: string, isTrap?: boolean }) => void
 * }} props
 */
export const MatchQuestionBody = ({
  matchColumns = { left: [], right: [] },
  matchLeftSelected = null,
  matchedPairIds = [],
  matchMistakes = 0,
  localStatus = 'idle',
  onSelectLeft = undefined,
  onClickRight = undefined
}) => {
  const leftItems = Array.isArray(matchColumns?.left) ? matchColumns.left : [];
  const rightItems = Array.isArray(matchColumns?.right) ? matchColumns.right : [];
  const safeMatchedIds = Array.isArray(matchedPairIds) ? matchedPairIds : [];

  return (
    <div className="w-full max-w-3xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-center gap-2 text-center">
        <span className="text-xs font-bold text-purple-700 uppercase">
          Chọn 1 ô bên Trái rồi chạm vào ô tương ứng bên Phải ({safeMatchedIds.length}/
          {leftItems.length} cặp)
        </span>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
            matchMistakes > 0
              ? 'bg-red-50 text-red-600 border-red-200 animate-pulse'
              : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}
        >
          Sai: {matchMistakes}/2
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {/* Cột Trái */}
        <div className="space-y-2.5">
          {leftItems.map((item) => {
            const isMatched = safeMatchedIds.includes(item.pairId);
            const isSelected = matchLeftSelected?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={isMatched || localStatus !== 'idle'}
                onClick={() => {
                  if (typeof onSelectLeft === 'function') {
                    onSelectLeft(item);
                  }
                }}
                className={`w-full p-3.5 rounded-xl border-2 font-bold text-sm text-left transition-all ${
                  isMatched
                    ? 'bg-green-50 border-green-300 text-green-700 opacity-50'
                    : isSelected
                    ? 'bg-purple-600 text-white border-purple-600 shadow-md'
                    : 'bg-white hover:bg-purple-50 border-gray-200 text-gray-800'
                }`}
              >
                {item.text}
              </button>
            );
          })}
        </div>

        {/* Cột Phải */}
        <div className="space-y-2.5">
          {rightItems.map((item) => {
            const isMatched = safeMatchedIds.includes(item.pairId);
            return (
              <button
                key={item.id}
                type="button"
                disabled={isMatched || localStatus !== 'idle'}
                onClick={() => {
                  if (typeof onClickRight === 'function') {
                    onClickRight(item);
                  }
                }}
                className={`w-full p-3.5 rounded-xl border-2 font-bold text-sm text-left transition-all ${
                  isMatched
                    ? 'bg-green-50 border-green-300 text-green-700 opacity-50'
                    : 'bg-white hover:bg-indigo-50 border-gray-200 text-gray-700'
                }`}
              >
                {item.text}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};