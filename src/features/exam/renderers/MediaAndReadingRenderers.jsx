// ============================================================================
// FILE 73d/120: src/features/exam/renderers/MediaAndReadingRenderers.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Tách từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:23 (GMT+7)
// NHIỆM VỤ: Cụm Renderer nguyên tử cho các dạng bài Media, Đọc hiểu và
//           Màn hình Nghỉ chuyển chặng 20s trong Phòng thi Khảo thí:
//           1. ReadingQuestionBody (Đọc hiểu Split View: MCQ / TFNG / FillBlank + Khiên IME)
//           2. ListeningQuestionBody (Nghe hiểu + Đếm lượt phát băng)
//           3. ImageQuizQuestionBody (Đoán hình ảnh + Lọc CJK/Việt chống URL hỏng)
//           4. PhaseIntermissionScreen (Nghỉ chuyển chặng 20s + Đóng băng đồng hồ)
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { Icons } from '@/components/common/Icons';
import { Utils } from '@/utils/helpers';
import { CJK_REGEX, renderClozeSentence } from './examShellUtils';

// Nhận diện dấu tiếng Việt để chặn đẩy từ khóa phi-Latin lên URL Bing dự phòng
const VIET_DIACRITICS_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Kiểm tra từ khóa có an toàn để gửi lên công cụ tìm ảnh tiếng Anh (không CJK, không dấu Việt)
 * @param {any} rawVal
 * @returns {string}
 */
const pickSafeAsciiImageKeyword = (rawVal) => {
  const cleaned = String(rawVal || '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (CJK_REGEX.test(cleaned) || VIET_DIACRITICS_REGEX.test(cleaned)) {
    return '';
  }
  if (!/[a-zA-Z]/.test(cleaned)) return '';
  return cleaned;
};

/**
 * Phân giải URL ảnh an toàn cho 1 phương án trong ImageQuiz (chặn bắn CJK/Việt lên Bing)
 * @param {any} opt
 * @returns {{ imgUrl: string, altText: string }}
 */
const resolveSafeOptionImage = (opt) => {
  const isObj = typeof opt === 'object' && opt !== null;
  const labelText = isObj ? String(opt.text || opt.term || '') : String(opt || '');

  // 1. Ưu tiên URL ảnh đã gắn sẵn
  const directImage = isObj && opt.image ? String(opt.image).trim() : '';
  if (directImage) {
    return { imgUrl: directImage, altText: labelText || 'illustration' };
  }

  // 2. Tìm từ khóa Latin/tiếng Anh an toàn nhất từ các trường mô tả
  const candidates = isObj
    ? [opt.image_keyword, opt.english_keyword, opt.term, opt.text, opt.definition]
    : [opt];
  let safeKeyword = '';
  for (let i = 0; i < candidates.length; i++) {
    const candidate = pickSafeAsciiImageKeyword(candidates[i]);
    if (candidate) {
      safeKeyword = candidate;
      break;
    }
  }

  // 3. Ưu tiên bộ tạo ảnh thông minh từ helpers.js
  if (safeKeyword && typeof Utils?.buildSmartImageUrl === 'function') {
    const smartUrl = Utils.buildSmartImageUrl(safeKeyword, '', 'vocab') || '';
    if (smartUrl) {
      return { imgUrl: smartUrl, altText: labelText || safeKeyword };
    }
  }

  // 4. Fallback Bing CHỈ khi đã có từ khóa tiếng Anh sạch (tuyệt đối không bắn CJK/Việt)
  if (safeKeyword) {
    const bingUrl =
      'https://tse2.mm.bing.net/th?q=' +
      encodeURIComponent(safeKeyword + ' clipart cartoon vector') +
      '&w=300&h=300&c=7&rs=1&p=0';
    return { imgUrl: bingUrl, altText: labelText || safeKeyword };
  }

  // Không có từ khóa an toàn -> trả chuỗi rỗng để render khung thẻ dự phòng sạch
  return { imgUrl: '', altText: labelText || 'illustration' };
};

// ============================================================================
// 1. DẠNG ĐỌC HIỂU (READING - SPLIT VIEW: MCQ / TFNG / FILL BLANK)
// ============================================================================
/**
 * @param {{
 *   readingDescriptor?: {
 *     passageText: string,
 *     subType: string,
 *     questionText: string,
 *     correctAnswer: string,
 *     options: any[]
 *   } | null,
 *   localStatus?: string,
 *   selectedIdx?: number | null,
 *   textInput?: string,
 *   isOptionCorrect?: (opt: any, fallbackCorrectAnswer?: string) => boolean,
 *   onTextInputChange?: (value: string) => void,
 *   onCheckFillBlank?: (customVal?: string | null) => void,
 *   onSelectOption?: (opt: any, idx: number, fallbackCorrectAnswer?: string) => void
 * }} props
 */
export const ReadingQuestionBody = ({
  readingDescriptor = null,
  localStatus = 'idle',
  selectedIdx = null,
  textInput = '',
  isOptionCorrect = undefined,
  onTextInputChange = undefined,
  onCheckFillBlank = undefined,
  onSelectOption = undefined
}) => {
  if (!readingDescriptor) return null;

  const {
    passageText = '',
    subType = 'mcq',
    questionText = '',
    correctAnswer = '',
    options = []
  } = readingDescriptor;
  const safeOptions = Array.isArray(options) ? options : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 w-full">
      {/* Cột Trái: Bài đọc học thuật */}
      <div className="bg-amber-50/50 border-2 border-amber-100 rounded-2xl p-4 sm:p-5 max-h-[320px] lg:max-h-[440px] overflow-y-auto custom-scrollbar text-left shadow-inner">
        <div className="flex items-center gap-2 text-xs font-black text-amber-800 uppercase tracking-wider mb-3 pb-2 border-b border-amber-200/60">
          <Icons.BookOpen size={16} /> Văn bản Đọc hiểu
        </div>
        <div className="text-sm sm:text-base text-gray-800 leading-relaxed whitespace-pre-line font-serif">
          {passageText}
        </div>
      </div>

      {/* Cột Phải: Câu hỏi & Lựa chọn */}
      <div className="flex flex-col justify-between bg-white border-2 border-gray-100 rounded-2xl p-4 sm:p-5 text-left">
        <div>
          <span className="inline-block px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-black uppercase mb-2">
            {subType === 'tfng'
              ? 'True / False / Not Given'
              : subType === 'fill_blank'
              ? 'Điền từ vào chỗ trống'
              : 'Trắc nghiệm Đọc hiểu'}
          </span>
          <h3 className="text-base sm:text-lg font-extrabold text-gray-800 mb-4 leading-snug">
            {subType === 'fill_blank'
              ? renderClozeSentence(questionText)
              : questionText}
          </h3>

          {subType === 'fill_blank' ? (
            <div className="space-y-3">
              <input
                type="text"
                value={textInput}
                onChange={(e) => {
                  if (typeof onTextInputChange === 'function') {
                    onTextInputChange(e.target.value);
                  }
                }}
                disabled={localStatus !== 'idle'}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent?.isComposing &&
                    typeof onCheckFillBlank === 'function'
                  ) {
                    onCheckFillBlank();
                  }
                }}
                placeholder="Gõ từ cần điền vào đây..."
                autoComplete="off"
                spellCheck="false"
                className="w-full p-3.5 rounded-xl border-2 border-gray-200 focus:border-indigo-500 outline-none font-bold text-gray-800"
              />
              {localStatus === 'idle' && (
                <button
                  type="button"
                  onClick={() => {
                    if (typeof onCheckFillBlank === 'function') {
                      onCheckFillBlank();
                    }
                  }}
                  disabled={!textInput.trim()}
                  className="w-full py-3 bg-indigo-600 disabled:bg-gray-300 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md transition-all"
                >
                  Chốt đáp án
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {safeOptions.map((opt, idx) => {
                const text =
                  typeof opt === 'object' && opt !== null
                    ? String(opt.text || opt.term || '')
                    : String(opt || '');
                const isPicked = selectedIdx === idx;
                const isCorrectOpt =
                  localStatus !== 'idle' &&
                  typeof isOptionCorrect === 'function' &&
                  isOptionCorrect(opt, correctAnswer);

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={localStatus !== 'idle'}
                    onClick={() => {
                      if (typeof onSelectOption === 'function') {
                        onSelectOption(opt, idx, correctAnswer);
                      }
                    }}
                    className={`w-full p-3.5 rounded-xl border-2 text-left font-bold text-sm transition-all flex items-center gap-3 ${
                      localStatus !== 'idle' && isCorrectOpt
                        ? 'bg-green-50 border-green-500 text-green-800'
                        : isPicked && localStatus === 'wrong'
                        ? 'bg-red-50 border-red-500 text-red-800'
                        : 'bg-gray-50 hover:bg-indigo-50/50 border-gray-200 text-gray-700'
                    }`}
                  >
                    <span className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-xs font-black shrink-0">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="flex-1">{text}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. DẠNG ĐÔI TAI VÀNG (LISTENING)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   listenPlays?: number,
 *   isPlayingAudio?: boolean,
 *   localStatus?: string,
 *   selectedIdx?: number | null,
 *   isOptionCorrect?: (opt: any, fallbackCorrectAnswer?: string) => boolean,
 *   onPlayListeningScript?: () => void,
 *   onSelectOption?: (opt: any, idx: number, fallbackCorrectAnswer?: string) => void
 * }} props
 */
export const ListeningQuestionBody = ({
  content = {},
  listenPlays = 0,
  isPlayingAudio = false,
  localStatus = 'idle',
  selectedIdx = null,
  isOptionCorrect = undefined,
  onPlayListeningScript = undefined,
  onSelectOption = undefined
}) => {
  const maxPlays = Number(content?.maxPlays) > 0 ? Number(content.maxPlays) : 2;
  const isOutOfPlays = listenPlays >= maxPlays;
  const options = Array.isArray(content?.options) ? content.options : [];
  const promptText =
    content?.term ||
    content?.questionText ||
    content?.question?.meaning ||
    'Nghe đoạn băng và chọn đáp án đúng nhất:';

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-5">
      <div className="flex flex-col items-center p-5 bg-cyan-50/70 border-2 border-cyan-100 rounded-2xl w-full">
        <button
          type="button"
          onClick={() => {
            if (typeof onPlayListeningScript === 'function') {
              onPlayListeningScript();
            }
          }}
          disabled={isPlayingAudio}
          aria-disabled={isOutOfPlays || isPlayingAudio}
          className={`w-20 h-20 rounded-full flex items-center justify-center shadow-lg transition-all ${
            isPlayingAudio
              ? 'bg-cyan-600 text-white ring-8 ring-cyan-200 animate-pulse'
              : isOutOfPlays
              ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
              : 'bg-cyan-600 hover:bg-cyan-700 text-white active:scale-95'
          }`}
          aria-label="Phát đoạn băng nghe hiểu"
        >
          <Icons.Headphones size={34} />
        </button>
        <span className="mt-2.5 text-xs font-bold text-cyan-800">
          {isPlayingAudio
            ? 'Đang phát băng âm thanh...'
            : isOutOfPlays
            ? 'Đã hết lượt nghe (' + listenPlays + '/' + maxPlays + ' lần)'
            : 'Lượt nghe: ' + listenPlays + '/' + maxPlays + ' lần'}
        </span>
      </div>

      <h3 className="text-base sm:text-xl font-black text-gray-800 text-center">
        {promptText}
      </h3>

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
              className={`p-4 rounded-xl border-2 text-left font-bold text-sm transition-all flex items-center gap-3 ${
                localStatus !== 'idle' && isCorrectOpt
                  ? 'bg-green-50 border-green-500 text-green-800'
                  : isPicked && localStatus === 'wrong'
                  ? 'bg-red-50 border-red-500 text-red-800'
                  : 'bg-white hover:bg-cyan-50/40 border-gray-200 text-gray-700'
              }`}
            >
              <span className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center text-xs font-black shrink-0">
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="flex-1">{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 3. DẠNG ĐOÁN HÌNH ẢNH (IMAGE QUIZ)
// ============================================================================
/**
 * @param {{
 *   content?: Record<string, any> | null,
 *   localStatus?: string,
 *   selectedIdx?: number | null,
 *   failedImgIndices?: Record<number, boolean>,
 *   isOptionCorrect?: (opt: any, fallbackCorrectAnswer?: string) => boolean,
 *   onSelectOption?: (opt: any, idx: number, fallbackCorrectAnswer?: string) => void,
 *   onImageError?: (idx: number) => void
 * }} props
 */
export const ImageQuizQuestionBody = ({
  content = {},
  localStatus = 'idle',
  selectedIdx = null,
  failedImgIndices = {},
  isOptionCorrect = undefined,
  onSelectOption = undefined,
  onImageError = undefined
}) => {
  const options = Array.isArray(content?.options) ? content.options : [];
  const targetTerm =
    content?.term ||
    content?.question?.term ||
    content?.targetWord ||
    content?.questionText ||
    '';
  const targetPhonetic =
    content?.pronunciation || content?.question?.phonetic || '';

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center space-y-5">
      <div className="text-center">
        <span className="text-xs font-bold text-emerald-600 uppercase tracking-wider">
          Chọn hình ảnh minh họa đúng cho từ:
        </span>
        <h3 className="text-2xl sm:text-3xl font-black text-gray-800 mt-1">
          {targetTerm}
        </h3>
        {targetPhonetic && (
          <p className="text-sm font-mono text-gray-500 mt-0.5">
            {targetPhonetic}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3.5 w-full">
        {options.map((opt, idx) => {
          const labelText =
            typeof opt === 'object' && opt !== null
              ? String(opt.text || opt.term || '')
              : String(opt || '');
          const { imgUrl, altText } = resolveSafeOptionImage(opt);
          const isPicked = selectedIdx === idx;
          const isCorrectOpt =
            localStatus !== 'idle' &&
            typeof isOptionCorrect === 'function' &&
            isOptionCorrect(opt);
          const showFallbackCard = !imgUrl || Boolean(failedImgIndices?.[idx]);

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
              className={`p-3 rounded-2xl border-2 flex flex-col items-center justify-center gap-2 transition-all bg-white ${
                localStatus !== 'idle' && isCorrectOpt
                  ? 'border-green-500 ring-4 ring-green-100'
                  : isPicked && localStatus === 'wrong'
                  ? 'border-red-500 ring-4 ring-red-100'
                  : 'border-gray-200 hover:border-emerald-400'
              }`}
            >
              {showFallbackCard ? (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-xl bg-emerald-50 border border-emerald-100 flex flex-col items-center justify-center p-2 text-center">
                  <Icons.Image size={26} className="text-emerald-400 mb-1" />
                  <span className="text-xs font-bold text-emerald-800 line-clamp-2">
                    {labelText}
                  </span>
                </div>
              ) : (
                <img
                  src={imgUrl}
                  alt={altText}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (typeof onImageError === 'function') {
                      onImageError(idx);
                    }
                  }}
                  className="w-28 h-28 sm:w-32 sm:h-32 object-contain rounded-xl"
                  loading="lazy"
                />
              )}
              {localStatus !== 'idle' && (
                <span className="text-xs font-bold text-gray-700">
                  {labelText}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 4. MÀN HÌNH NGHỈ CHUYỂN CHẶNG 20 GIÂY (OPTIMISTIC INTERMISSION)
// Chủ động đóng băng đồng hồ phòng thi qua setTransitionState(true/false)
// ============================================================================
/**
 * @param {{
 *   phaseName?: string,
 *   initialSeconds?: number,
 *   cachedCount?: number,
 *   isHydrating?: boolean,
 *   setTransitionState?: ((isTrans: boolean) => void) | undefined,
 *   onSkip?: (() => void) | undefined
 * }} props
 */
export const PhaseIntermissionScreen = ({
  phaseName = '',
  initialSeconds = 20,
  cachedCount = 0,
  isHydrating = false,
  setTransitionState = undefined,
  onSkip = undefined
}) => {
  const [countdown, setCountdown] = useState(() =>
    Math.max(0, Number(initialSeconds) || 20)
  );

  // Khóa ref để tránh kích hoạt lại unmount cleanup khi cha truyền hàm mới
  const setTransitionStateRef = useRef(setTransitionState);
  useEffect(() => {
    setTransitionStateRef.current = setTransitionState;
  }, [setTransitionState]);

  // Đóng băng đồng hồ phòng thi suốt thời gian nghỉ chuyển chặng 20s
  useEffect(() => {
    if (typeof setTransitionStateRef.current === 'function') {
      setTransitionStateRef.current(true);
    }
    return () => {
      if (typeof setTransitionStateRef.current === 'function') {
        setTransitionStateRef.current(false);
      }
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setTimeout(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-indigo-900 via-blue-900 to-slate-900 text-white rounded-3xl p-6 text-center shadow-2xl animate-in fade-in">
      <div className="w-20 h-20 rounded-full bg-white/10 border-2 border-white/20 flex items-center justify-center mb-5 animate-bounce">
        <Icons.Award size={40} className="text-yellow-400" />
      </div>
      <span className="px-3 py-1 rounded-full bg-white/10 text-indigo-200 text-xs font-bold uppercase tracking-widest mb-2">
        Nghỉ chuyển chặng kỹ năng
      </span>
      <h2 className="text-2xl sm:text-3xl font-black mb-2">
        {phaseName || 'Chặng tiếp theo'}
      </h2>
      <p className="text-sm text-indigo-200 max-w-md mb-6">
        Hệ thống đang đồng bộ ngữ cảnh và nạp sẵn câu hỏi cho chặng thi mới. Đạn đã nạp sẵn:{' '}
        <b className="text-yellow-300">{cachedCount} câu</b>
        {isHydrating ? ' (Đang nạp thêm...)' : ''}.
      </p>

      <div className="text-5xl font-mono font-black text-yellow-400 mb-8">
        {countdown}s
      </div>

      {typeof onSkip === 'function' ? (
        <button
          type="button"
          onClick={onSkip}
          className="px-8 py-3.5 bg-white text-indigo-900 hover:bg-indigo-50 font-black rounded-2xl shadow-xl transition-all active:scale-95 flex items-center gap-2"
        >
          <Icons.Play size={18} fill="currentColor" /> Vào chặng mới ngay
        </button>
      ) : (
        <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-indigo-100">
          <span className="w-3 h-3 rounded-full bg-yellow-400 animate-ping" />
          Tự động mở chặng mới ngay khi nạp xong...
        </div>
      )}
    </div>
  );
};