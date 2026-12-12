// ============================================================================
// FILE 73b/120: src/features/exam/renderers/ChoiceRenderers.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Tách từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:10 (GMT+7)
// NHIỆM VỤ: Cụm Renderer nguyên tử cho các dạng câu hỏi trắc nghiệm lựa chọn
//           trong Phòng thi Khảo thí:
//           1. OddOneOutQuestionBody (Từ khác loại - 4 thẻ từ)
//           2. DefaultMcqQuestionBody (Trắc nghiệm chuẩn, Vua Ngữ Âm gạch chân
//              và dạng Match dạng MCQ trong Mock Test).
// ============================================================================

import React from 'react';
import { Utils } from '@/utils/helpers';
import {
  stripPhoneticStars,
  renderHighlightedPhoneticText,
  renderClozeSentence
} from './examShellUtils';

// ============================================================================
// 1. DẠNG TỪ KHÁC LOẠI (ODD ONE OUT)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   effectiveLang?: string,
 *   localStatus?: string,
 *   selectedIdx?: number | null,
 *   onSelectOddWord?: (word: string, idx: number) => void
 * }} props
 */
export const OddOneOutQuestionBody = ({
  content = {},
  effectiveLang = 'en',
  localStatus = 'idle',
  selectedIdx = null,
  onSelectOddWord = undefined
}) => {
  const words = Array.isArray(content?.words) ? content.words : [];
  const expectedOddNorm = Utils.advancedNormalize(
    content?.oddWord || '',
    effectiveLang
  );

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col items-center space-y-5">
      <div className="text-center">
        <span className="text-xs font-bold text-pink-600 uppercase tracking-wider">
          Tìm từ không cùng nhóm với 3 từ còn lại:
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3.5 w-full">
        {words.map((w, idx) => {
          const wordStr =
            typeof w === 'object' && w !== null
              ? String(w.text || w.term || '')
              : String(w || '');
          const isPicked = selectedIdx === idx;
          const isCorrectWord =
            localStatus !== 'idle' &&
            Utils.advancedNormalize(wordStr, effectiveLang) === expectedOddNorm;

          return (
            <button
              key={idx}
              type="button"
              disabled={localStatus !== 'idle'}
              onClick={() => {
                if (typeof onSelectOddWord === 'function') {
                  onSelectOddWord(wordStr, idx);
                }
              }}
              className={`p-5 rounded-2xl border-2 font-black text-base sm:text-lg transition-all ${
                localStatus !== 'idle' && isCorrectWord
                  ? 'bg-green-50 border-green-500 text-green-800'
                  : isPicked && localStatus === 'wrong'
                  ? 'bg-red-50 border-red-500 text-red-800'
                  : 'bg-white hover:bg-pink-50/40 border-gray-200 text-gray-800'
              }`}
            >
              {wordStr}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 2. DẠNG MẶC ĐỊNH: TRẮC NGHIỆM CHUẨN & VUA NGỮ ÂM (QUIZ / PRONUNCIATION / MOCK MATCH)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   qType?: string,
 *   effectiveLang?: string,
 *   localStatus?: string,
 *   selectedIdx?: number | null,
 *   isOptionCorrect?: (opt: any, fallbackCorrectAnswer?: string) => boolean,
 *   onSelectOption?: (opt: any, idx: number, fallbackCorrectAnswer?: string) => void
 * }} props
 */
export const DefaultMcqQuestionBody = ({
  content = {},
  qType = 'quiz',
  effectiveLang = 'en',
  localStatus = 'idle',
  selectedIdx = null,
  isOptionCorrect = undefined,
  onSelectOption = undefined
}) => {
  const promptText =
    content?.term ||
    content?.question?.term ||
    content?.questionText ||
    content?.prompt ||
    (qType === 'pronunciation'
      ? 'Chọn từ có phần gạch chân phát âm khác với các từ còn lại:'
      : 'Chọn đáp án đúng nhất:');
  const promptPhonetic =
    content?.pronunciation || content?.question?.phonetic || '';

  const options = Array.isArray(content?.options)
    ? content.options
    : Array.isArray(content?.words)
    ? content.words.map((w) => ({
        text: String(w || ''),
        isCorrect:
          Utils.advancedNormalize(stripPhoneticStars(w), effectiveLang) ===
          Utils.advancedNormalize(
            stripPhoneticStars(content?.oddWord || content?.correctAnswer || ''),
            effectiveLang
          )
      }))
    : [];

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-5">
      <div className="w-full p-5 bg-indigo-50/50 border-2 border-indigo-100 rounded-2xl text-center">
        {qType === 'pronunciation' && (
          <span className="inline-block px-3 py-1 rounded-full bg-indigo-100 text-indigo-700 text-xs font-black uppercase mb-2">
            Vua Ngữ Âm • Phân biệt phát âm
          </span>
        )}
        <h3 className="text-lg sm:text-2xl font-black text-gray-800 leading-snug">
          {renderClozeSentence(promptText)}
        </h3>
        {promptPhonetic && (
          <p className="text-sm font-mono text-indigo-600 mt-1">
            {promptPhonetic}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
        {options.map((opt, idx) => {
          const text =
            typeof opt === 'object' && opt !== null
              ? String(opt.text || opt.term || '')
              : String(opt || '');
          const isPicked = selectedIdx === idx;
          const isCorrectOpt =
            localStatus !== 'idle' &&
            typeof isOptionCorrect === 'function' &&
            isOptionCorrect(opt);

          return (
            <button
              key={idx}
              type="button"
              disabled={localStatus !== 'idle'}
              onClick={() => {
                if (typeof onSelectOption === 'function') {
                  onSelectOption(opt, idx);
                }
              }}
              className={`p-4 rounded-2xl border-2 text-left font-bold text-sm sm:text-base transition-all flex items-center gap-3 ${
                localStatus !== 'idle' && isCorrectOpt
                  ? 'bg-green-50 border-green-500 text-green-800 shadow-sm'
                  : isPicked && localStatus === 'wrong'
                  ? 'bg-red-50 border-red-500 text-red-800 shadow-sm'
                  : 'bg-white hover:bg-indigo-50/40 border-gray-200 text-gray-800'
              }`}
            >
              <span className="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center text-xs font-black shrink-0">
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="flex-1">
                {qType === 'pronunciation'
                  ? renderHighlightedPhoneticText(text)
                  : text}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};