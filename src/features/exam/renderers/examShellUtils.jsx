// ============================================================================
// FILE 73a/120: src/features/exam/renderers/examShellUtils.jsx
// NGUỒN GỐC: Tầng 5 - Sóng 4B-2 (Tách từ ExamUIShell.jsx Ver 1.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 22:09 (GMT+7)
// NHIỆM VỤ: Mô-đun lá tiện ích & hàm render định dạng JSX dùng chung cho cụm
//           Phòng thi Khảo thí (`ExamUIShell` & 4 mô-đun renderers). Cung cấp
//           bảng màu tĩnh Tailwind JIT, nhãn dạng bài, chuẩn hóa khóa NFC,
//           định dạng đồng hồ MM:SS, đọc độ trễ an toàn, phân giải ngôn ngữ &
//           dạng bài chuẩn, gạch chân Vua Ngữ Âm, câu đục lỗ và tách/trộn token
//           Ghép câu Anh–Trung (đặt đuôi .jsx vì chứa JSX trả về).
// ============================================================================

import React from 'react';
import { Utils } from '@/utils/helpers';

/**
 * Bảng màu tĩnh an toàn tuyệt đối với Tailwind JIT Compiler
 * @type {Record<string, { badge: string, accentBtn: string, progress: string }>}
 */
export const EXAM_COLOR_THEMES = {
  indigo: {
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    accentBtn: 'bg-indigo-600 hover:bg-indigo-700',
    progress: 'from-indigo-500 to-blue-600'
  },
  sky: {
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    accentBtn: 'bg-sky-600 hover:bg-sky-700',
    progress: 'from-sky-500 to-blue-600'
  },
  red: {
    badge: 'bg-red-50 text-red-700 border-red-200',
    accentBtn: 'bg-red-600 hover:bg-red-700',
    progress: 'from-red-500 to-rose-600'
  },
  emerald: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    accentBtn: 'bg-emerald-600 hover:bg-emerald-700',
    progress: 'from-emerald-500 to-teal-600'
  },
  slate: {
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    accentBtn: 'bg-slate-700 hover:bg-slate-800',
    progress: 'from-slate-600 to-slate-800'
  }
};

/**
 * Nhãn tiếng Việt thân thiện cho từng dạng câu hỏi khảo thí
 * @type {Record<string, string>}
 */
export const QUESTION_TYPE_LABELS = {
  reading: 'Đọc hiểu',
  listening: 'Nghe hiểu',
  image_quiz: 'Đoán hình ảnh',
  pronunciation: 'Vua Ngữ âm',
  odd_one_out: 'Từ khác loại',
  fill_blank: 'Điền từ khuyết',
  spot_mistake: 'Tìm lỗi sai',
  scramble: 'Ghép câu',
  match: 'Nối từ & nghĩa',
  quiz: 'Trắc nghiệm'
};

export const CJK_REGEX = /[\u4e00-\u9fff]/;

// Dấu câu cần loại bỏ khi tách từng chữ Hán cho dạng bài Ghép câu (giữ nội bộ)
const SCRAMBLE_PUNCT_REGEX = /^[，。！？、；：“”‘’（）《》【】「」『』,.!?;:"'()]$/;

/**
 * Làm sạch ký tự đánh dấu gạch chân *...* của dạng Vua Ngữ Âm trước khi so sánh/hiển thị
 * @param {any} val
 * @returns {string}
 */
export const stripPhoneticStars = (val) => String(val || '').replace(/\*/g, '');

/**
 * Chuẩn hóa khóa chuỗi NFC để đối chiếu Bookmark không lệch dấu
 * @param {any} val
 * @returns {string}
 */
export const normalizeNfcKey = (val) =>
  String(val || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Định dạng đồng hồ phòng thi (MM:SS)
 * @param {any} seconds
 * @returns {string}
 */
export const formatExamClock = (seconds) => {
  const safeSec = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
};

/**
 * Đọc an toàn độ trễ đọc giải thích từ fc_mock_delay (chống NaN & đa định dạng)
 * @returns {number}
 */
export const readSafeReviewDelay = () => {
  try {
    if (typeof localStorage === 'undefined') return 3;
    const raw = localStorage.getItem('fc_mock_delay');
    if (raw === null || raw === '') return 3;
    let parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      const jsonVal = JSON.parse(raw);
      parsed = Number(jsonVal);
    }
    if (!Number.isFinite(parsed) || parsed < 0) return 3;
    // Giữ thời gian xem lời giải gọn (1..5s) để tránh đếm đúp với examCooldown ở useExamLogic
    return Math.min(5, Math.max(1, Math.floor(parsed)));
  } catch {
    return 3;
  }
};

/**
 * Nội suy ngôn ngữ hiệu lực từ metadata câu hỏi + lang hiện tại (2 nhánh 'en' | 'zh')
 * @param {Record<string, any> | null | undefined} meta
 * @param {string} [fallbackLang='en']
 * @returns {'en' | 'zh'}
 */
export const resolveQuestionLang = (meta, fallbackLang = 'en') => {
  const metaLang = String(meta?.lang || meta?.language || '').toLowerCase().trim();
  if (metaLang === 'zh' || metaLang === 'cn') return 'zh';
  if (metaLang === 'en') return 'en';

  const track = String(meta?.track || '').toLowerCase().trim();
  if (track === 'hsk') return 'zh';

  const lvl = Array.isArray(meta?.level)
    ? meta.level.join(',').toLowerCase()
    : String(meta?.level || '').toLowerCase();
  if (lvl.includes('zh') || lvl.includes('hsk')) return 'zh';
  if (track === 'ioe' || track === 'ielts' || lvl.includes('en_level')) return 'en';

  return fallbackLang === 'zh' ? 'zh' : 'en';
};

/**
 * Chuẩn hóa mã dạng câu hỏi từ { metadata, content } về 1 trong 10 loại chuẩn
 * @param {Record<string, any> | null | undefined} meta
 * @param {Record<string, any> | null | undefined} content
 * @param {Record<string, any> | null | undefined} rawQuestion
 * @returns {string}
 */
export const resolveCanonicalQuestionType = (meta, content, rawQuestion) => {
  const hasPassage = Boolean(
    String(content?.passage || content?.passageData?.passage || '').trim()
  );
  if (hasPassage) return 'reading';

  const rawType = String(
    meta?.type || rawQuestion?.type || content?.type || 'quiz'
  )
    .toLowerCase()
    .trim();

  if (rawType.includes('reading')) return 'reading';
  if (rawType.includes('listening')) return 'listening';
  if (rawType.includes('image_quiz') || rawType.includes('imagequiz')) return 'image_quiz';
  if (rawType.includes('pronunciation')) return 'pronunciation';
  if (rawType.includes('odd_one_out') || rawType.includes('oddoneout')) return 'odd_one_out';
  if (rawType.includes('fill_blank') || rawType.includes('fillblank')) return 'fill_blank';
  if (rawType.includes('spot_mistake') || rawType.includes('spotmistake')) return 'spot_mistake';
  if (rawType.includes('scramble')) return 'scramble';
  if (rawType.includes('match')) {
    // Theo exam/index.js: ioe_match trong Mock Test là MCQ 4 đáp án, chỉ render nối cột khi có pairs
    if (Array.isArray(content?.pairs) && content.pairs.length > 0) return 'match';
    return 'quiz';
  }
  return 'quiz';
};

/**
 * Render nổi bật ký tự gạch chân trong câu hỏi Vua Ngữ Âm (VD: c*a*t -> gạch chân a)
 * @param {any} rawText
 * @returns {React.ReactNode}
 */
export const renderHighlightedPhoneticText = (rawText) => {
  const str = String(rawText || '');
  if (!str.includes('*')) return str;
  const parts = str.split(/(\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <u
          key={idx}
          className="decoration-2 underline-offset-4 text-indigo-700 font-black"
        >
          {part.slice(1, -1)}
        </u>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

/**
 * Render câu đục lỗ với khoảng trống trực quan
 * @param {any} rawSentence
 * @returns {React.ReactNode}
 */
export const renderClozeSentence = (rawSentence) => {
  const str = String(rawSentence || '');
  const parts = str.split(/(?:\[[\s_]+\]|_{3,})/g);
  if (parts.length <= 1) return str;
  return parts.map((part, idx) => (
    <React.Fragment key={idx}>
      {part}
      {idx < parts.length - 1 && (
        <span className="inline-block min-w-[76px] border-b-4 border-blue-400 mx-1.5 align-baseline" />
      )}
    </React.Fragment>
  ));
};

/**
 * Tự tách câu thành mảng token cho Scramble (hỗ trợ cả Tiếng Anh lẫn Tiếng Trung)
 * @param {Record<string, any> | null | undefined} content
 * @param {string} [effectiveLang='en']
 * @returns {Array<{ id: string, text: string }>}
 */
export const buildScrambledTokens = (content, effectiveLang = 'en') => {
  const existingPool =
    content?.scrambledWords || content?.parts || content?.words || null;
  if (Array.isArray(existingPool) && existingPool.length > 0) {
    return existingPool
      .map((w, idx) => ({
        id:
          'scr_' +
          idx +
          '_' +
          (typeof w === 'object' && w !== null ? w.text || idx : w),
        text:
          typeof w === 'object' && w !== null
            ? String(w.text || '')
            : String(w || '')
      }))
      .filter((item) => item.text.trim().length > 0);
  }

  const rawSentence = String(
    content?.term || content?.origin?.term || content?.targetSentence || ''
  ).trim();
  if (!rawSentence) return [];

  const isZh = effectiveLang === 'zh' || CJK_REGEX.test(rawSentence);
  let tokens = isZh
    ? Array.from(rawSentence).filter(
        (ch) => ch.trim().length > 0 && !SCRAMBLE_PUNCT_REGEX.test(ch)
      )
    : rawSentence
        .split(/\s+/)
        .map((tok) => tok.trim())
        .filter(Boolean);

  if (tokens.length === 0) {
    tokens = Array.from(rawSentence).filter((ch) => ch.trim().length > 0);
  }

  // Xáo trộn chắc chắn khác thứ tự ban đầu nếu có >= 2 từ khác nhau
  let shuffled =
    typeof Utils?.shuffleArray === 'function'
      ? Utils.shuffleArray([...tokens])
      : [...tokens];
  const hasDistinct = new Set(tokens).size > 1;
  if (hasDistinct && shuffled.join('|') === tokens.join('|')) {
    shuffled = [...shuffled.slice(1), shuffled[0]];
  }

  return shuffled.map((text, idx) => ({
    id: 'scr_' + idx + '_' + text,
    text
  }));
};