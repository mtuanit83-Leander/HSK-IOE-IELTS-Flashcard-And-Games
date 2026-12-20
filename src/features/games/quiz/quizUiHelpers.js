// ============================================================================
// FILE: src/features/games/quiz/quizUiHelpers.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz — Giải phẫu từ QuizUI.jsx)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 23:26 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM) phục vụ giao diện Game Trắc Nghiệm:
//           1. Hằng số thời gian, bảng ánh xạ màu Tailwind tĩnh (9 tông chống
//              JIT purge), chuẩn hóa Unicode NFC, định dạng đếm ngược & Level.
//           2. Bộ đọc/lưu cấu hình an toàn qua `Utils.safeJsonParse` và
//              `Utils.safeLocalStorageSet` (tuân thủ R05 = 0).
//           3. Động cơ `computeQuizLayoutDensity` phục vụ Kiến trúc Hiển thị
//              Đa Thiết bị (6 lớp thiết bị: Sony XA1 -> iPhone 13 -> Phone
//              Landscape -> Tablet -> Laptop 1366x768 -> Desktop 4K):
//              - Phân loại 4 mức mật độ: `compact_vocab`, `vocab_extended`,
//                `sentence_medium`, `sentence_long`.
//              - Lưới đáp án 2 chiều thông minh (`1` cột trên Tablet dọc &
//                Phone Landscape cho câu văn dài, `1` cột mọi màn hình cho câu
//                siêu dài > 125 ký tự).
//              - Cỡ chữ CSS Variables tôn trọng `settings` trên Desktop, bảo vệ
//                sắc nét chữ Hán ngắn trên Mobile và khóa sàn đọc >= 13px
//                (`0.8125rem`) tuyệt đối không cắt chữ (`0 line-clamp`).
// ============================================================================

import { Utils } from '@/utils/helpers';
import { getSafeLevelString } from '../common/gameHelpers';

export const VALID_TIME_LIMITS = [15, 30, 45, 60];

const HANZI_CHAR_REGEX = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const HANZI_GLOBAL_REGEX = /[\u3400-\u9FFF\uF900-\uFAFF]/g;

// Sàn cỡ chữ dễ chịu trên di động (13px = 0.8125rem)
const MIN_READABLE_OPTION_REM = 0.8125;

// Bảng ánh xạ lớp Tailwind tĩnh (chống Tailwind JIT bỏ sót khi ghép chuỗi động)
/** @type {Record<string, Record<string, string>>} */
const MAIN_COLOR_STYLES = {
  blue: {
    btn: 'bg-blue-600 hover:bg-blue-700',
    iconBtn: 'hover:bg-blue-50 text-blue-600 border-blue-100',
    cardActive: 'border-blue-500 bg-blue-50 shadow-sm',
    iconActive: 'text-blue-600',
    startRing: 'bg-blue-600 ring-blue-200',
    speaker: 'text-blue-600 bg-blue-50 hover:bg-blue-100 border-blue-200',
    listenBtn: 'bg-white border-blue-100 hover:bg-blue-50 text-blue-600',
    focusRing: 'focus:ring-blue-300'
  },
  sky: {
    btn: 'bg-sky-600 hover:bg-sky-700',
    iconBtn: 'hover:bg-sky-50 text-sky-600 border-sky-100',
    cardActive: 'border-sky-500 bg-sky-50 shadow-sm',
    iconActive: 'text-sky-600',
    startRing: 'bg-sky-600 ring-sky-200',
    speaker: 'text-sky-600 bg-sky-50 hover:bg-sky-100 border-sky-200',
    listenBtn: 'bg-white border-sky-100 hover:bg-sky-50 text-sky-600',
    focusRing: 'focus:ring-sky-300'
  },
  red: {
    btn: 'bg-red-600 hover:bg-red-700',
    iconBtn: 'hover:bg-red-50 text-red-600 border-red-100',
    cardActive: 'border-red-500 bg-red-50 shadow-sm',
    iconActive: 'text-red-600',
    startRing: 'bg-red-600 ring-red-200',
    speaker: 'text-red-600 bg-red-50 hover:bg-red-100 border-red-200',
    listenBtn: 'bg-white border-red-100 hover:bg-red-50 text-red-600',
    focusRing: 'focus:ring-red-300'
  },
  indigo: {
    btn: 'bg-indigo-600 hover:bg-indigo-700',
    iconBtn: 'hover:bg-indigo-50 text-indigo-600 border-indigo-100',
    cardActive: 'border-indigo-500 bg-indigo-50 shadow-sm',
    iconActive: 'text-indigo-600',
    startRing: 'bg-indigo-600 ring-indigo-200',
    speaker: 'text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border-indigo-200',
    listenBtn: 'bg-white border-indigo-100 hover:bg-indigo-50 text-indigo-600',
    focusRing: 'focus:ring-indigo-300'
  },
  emerald: {
    btn: 'bg-emerald-600 hover:bg-emerald-700',
    iconBtn: 'hover:bg-emerald-50 text-emerald-600 border-emerald-100',
    cardActive: 'border-emerald-500 bg-emerald-50 shadow-sm',
    iconActive: 'text-emerald-600',
    startRing: 'bg-emerald-600 ring-emerald-200',
    speaker: 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100 border-emerald-200',
    listenBtn: 'bg-white border-emerald-100 hover:bg-emerald-50 text-emerald-600',
    focusRing: 'focus:ring-emerald-300'
  },
  purple: {
    btn: 'bg-purple-600 hover:bg-purple-700',
    iconBtn: 'hover:bg-purple-50 text-purple-600 border-purple-100',
    cardActive: 'border-purple-500 bg-purple-50 shadow-sm',
    iconActive: 'text-purple-600',
    startRing: 'bg-purple-600 ring-purple-200',
    speaker: 'text-purple-600 bg-purple-50 hover:bg-purple-100 border-purple-200',
    listenBtn: 'bg-white border-purple-100 hover:bg-purple-50 text-purple-600',
    focusRing: 'focus:ring-purple-300'
  },
  orange: {
    btn: 'bg-orange-600 hover:bg-orange-700',
    iconBtn: 'hover:bg-orange-50 text-orange-600 border-orange-100',
    cardActive: 'border-orange-500 bg-orange-50 shadow-sm',
    iconActive: 'text-orange-600',
    startRing: 'bg-orange-600 ring-orange-200',
    speaker: 'text-orange-600 bg-orange-50 hover:bg-orange-100 border-orange-200',
    listenBtn: 'bg-white border-orange-100 hover:bg-orange-50 text-orange-600',
    focusRing: 'focus:ring-orange-300'
  },
  cyan: {
    btn: 'bg-cyan-600 hover:bg-cyan-700',
    iconBtn: 'hover:bg-cyan-50 text-cyan-600 border-cyan-100',
    cardActive: 'border-cyan-500 bg-cyan-50 shadow-sm',
    iconActive: 'text-cyan-600',
    startRing: 'bg-cyan-600 ring-cyan-200',
    speaker: 'text-cyan-600 bg-cyan-50 hover:bg-cyan-100 border-cyan-200',
    listenBtn: 'bg-white border-cyan-100 hover:bg-cyan-50 text-cyan-600',
    focusRing: 'focus:ring-cyan-300'
  },
  slate: {
    btn: 'bg-slate-600 hover:bg-slate-700',
    iconBtn: 'hover:bg-slate-50 text-slate-600 border-slate-100',
    cardActive: 'border-slate-500 bg-slate-50 shadow-sm',
    iconActive: 'text-slate-600',
    startRing: 'bg-slate-600 ring-slate-200',
    speaker: 'text-slate-600 bg-slate-50 hover:bg-slate-100 border-slate-200',
    listenBtn: 'bg-white border-slate-100 hover:bg-slate-50 text-slate-600',
    focusRing: 'focus:ring-slate-300'
  }
};

/**
 * Lấy bảng lớp Tailwind tĩnh cho Trắc Nghiệm.
 * @param {string} color
 * @returns {Record<string, string>}
 */
export const getQuizThemeStyle = (color) =>
  MAIN_COLOR_STYLES[color] || MAIN_COLOR_STYLES.blue;

/**
 * Chuẩn hóa khóa so khớp Unicode NFC (không phân biệt hoa/thường và khoảng trắng thừa).
 * @param {any} val
 * @returns {string}
 */
export const normalizeNotebookKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Định dạng mượt số giây đếm ngược thập phân (`1.5s -> 0.1s`), chống sai số dấu phẩy động.
 * @param {number} val
 * @returns {string}
 */
export const formatResultCountdown = (val) => {
  const safeVal = Math.max(0, Number(val) || 0);
  const rounded = Math.round(safeVal * 10) / 10;
  return `${rounded.toFixed(1)}s`;
};

/**
 * Kiểm tra an toàn chỉ số đáp án sai (hỗ trợ cả Set lẫn Array khi khôi phục phiên).
 * @param {Set<number> | number[] | null | undefined} wrongCollection
 * @param {number} idx
 * @returns {boolean}
 */
export const hasWrongIndex = (wrongCollection, idx) => {
  if (!wrongCollection) return false;
  if (
    wrongCollection instanceof Set ||
    typeof (/** @type {any} */ (wrongCollection).has) === 'function'
  ) {
    return /** @type {Set<number>} */ (wrongCollection).has(idx);
  }
  if (Array.isArray(wrongCollection)) {
    return wrongCollection.includes(idx);
  }
  return false;
};

/**
 * Chuẩn hóa giá trị thời gian giới hạn từ LocalStorage.
 * @param {any} val
 * @returns {number}
 */
export const sanitizeTimeLimit = (val) => {
  const num = Number(val);
  return VALID_TIME_LIMITS.includes(num) ? num : 30;
};

/**
 * Đọc cấu hình đã lưu từ LocalStorage qua `Utils.safeJsonParse`.
 * @returns {Record<string, any>}
 */
export const getSavedQuizConfig = () => {
  try {
    const parsed = Utils.safeJsonParse('fc_quiz_config', {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    console.warn('[quizUiHelpers] Load quiz config failed:', e);
    return {};
  }
};

/**
 * Lưu cấu hình an toàn qua `Utils.safeLocalStorageSet` (tuân thủ R05 = 0).
 * @param {Record<string, any>} config
 */
export const saveQuizConfig = (config) => {
  try {
    Utils.safeLocalStorageSet('fc_quiz_config', config);
  } catch (e) {
    console.warn('[quizUiHelpers] Save quiz config failed:', e);
  }
};

/**
 * Định dạng nhãn Level thân thiện cho GlobalLoadingScreen (hỗ trợ cả mảng nhiều cấp độ).
 * @param {any} rawLevel
 * @returns {string}
 */
export const formatLevelBadge = (rawLevel) => {
  const safeLevelStr = getSafeLevelString(rawLevel, '');
  if (!safeLevelStr) return '';
  const baseLabel = safeLevelStr
    .replace(/^(?:(?:en|zh)_)?level_/i, 'LEVEL ')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
  if (Array.isArray(rawLevel)) {
    const validCount = rawLevel.filter(Boolean).length;
    if (validCount > 1) return `${baseLabel} (+${validCount - 1})`;
  }
  return baseLabel;
};

/**
 * Kẹp giá trị số trong khoảng `[min, max]` và làm tròn 4 chữ số thập phân sạch cho `rem`.
 * @param {number} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const clampRem = (val, min, max) => {
  const bounded = Math.min(max, Math.max(min, val));
  return Math.round(bounded * 10000) / 10000;
};

/**
 * Tính trọng lượng hiển thị quy đổi sang đơn vị ký tự Latin (1 chữ Hán ~ 1.85 ký tự Latin).
 * @param {string} text
 * @returns {{ chars: number, hanziCount: number, hasHanzi: boolean, effectiveUnits: number }}
 */
const measureVisualUnits = (text) => {
  const clean = String(text || '').trim();
  const chars = clean.length;
  if (chars === 0) {
    return { chars: 0, hanziCount: 0, hasHanzi: false, effectiveUnits: 0 };
  }
  const hasHanzi = HANZI_CHAR_REGEX.test(clean);
  if (!hasHanzi) {
    return { chars, hanziCount: 0, hasHanzi: false, effectiveUnits: chars };
  }
  const matches = clean.match(HANZI_GLOBAL_REGEX);
  const hanziCount = matches ? matches.length : 0;
  return {
    chars,
    hanziCount,
    hasHanzi: true,
    effectiveUnits: Math.round(chars + hanziCount * 0.85)
  };
};

/**
 * Động cơ phân tích mật độ nội dung & bố cục đa thiết bị (Pure JS — 0 React, 0 DOM).
 * Tự động phân loại 4 mức mật độ (`compact_vocab`, `vocab_extended`, `sentence_medium`,
 * `sentence_long`), chọn lưới đáp án 2 chiều tối ưu cho 6 lớp thiết bị và xuất CSS Variables
 * tôn trọng `settings` trên Desktop, bảo vệ nét chữ Hán ngắn trên Mobile và khóa sàn đọc `>= 13px`.
 *
 * @param {Object} [params]
 * @param {string} [params.questionText='']
 * @param {string[]} [params.optionDisplayTexts=[]]
 * @param {boolean} [params.isSentenceQuestion=false]
 * @param {boolean} [params.isReverse=false]
 * @param {boolean} [params.isReverseListen=false]
 * @param {boolean} [params.isChecking=false]
 * @param {string} [params.gameMode='read']
 * @param {Record<string, any>} [params.settings={}]
 */
export const computeQuizLayoutDensity = ({
  questionText = '',
  optionDisplayTexts = [],
  isSentenceQuestion = false,
  isReverse = false,
  isReverseListen = false,
  isChecking = false,
  gameMode = 'read',
  settings = {}
} = {}) => {
  const qMetrics = measureVisualUnits(questionText);
  const safeOptions = Array.isArray(optionDisplayTexts) ? optionDisplayTexts : [];

  let maxOptionChars = 0;
  let maxOptionUnits = 0;
  let totalOptionChars = 0;
  let anyOptionHasHanzi = false;

  for (let i = 0; i < safeOptions.length; i += 1) {
    const m = measureVisualUnits(safeOptions[i]);
    if (m.chars > maxOptionChars) maxOptionChars = m.chars;
    if (m.effectiveUnits > maxOptionUnits) maxOptionUnits = m.effectiveUnits;
    totalOptionChars += m.chars;
    if (m.hasHanzi) anyOptionHasHanzi = true;
  }

  const avgOptionChars =
    safeOptions.length > 0 ? Math.round(totalOptionChars / safeOptions.length) : 0;

  // 1. Phân loại 4 mức mật độ nội dung
  /** @type {'compact_vocab' | 'vocab_extended' | 'sentence_medium' | 'sentence_long'} */
  let densityMode = 'compact_vocab';
  if (
    maxOptionChars > 80 ||
    maxOptionUnits > 82 ||
    qMetrics.chars > 90 ||
    qMetrics.effectiveUnits > 95 ||
    (isSentenceQuestion && (maxOptionChars > 68 || totalOptionChars > 240))
  ) {
    densityMode = 'sentence_long';
  } else if (
    isSentenceQuestion ||
    maxOptionChars > 55 ||
    maxOptionUnits > 58 ||
    qMetrics.chars > 45 ||
    qMetrics.effectiveUnits > 48
  ) {
    densityMode = 'sentence_medium';
  } else if (
    maxOptionChars > 28 ||
    maxOptionUnits > 30 ||
    qMetrics.chars > 20 ||
    qMetrics.effectiveUnits > 22
  ) {
    densityMode = 'vocab_extended';
  }

  const isSentenceLayout =
    densityMode === 'sentence_medium' || densityMode === 'sentence_long';
  const isLongSentence = densityMode === 'sentence_long';

  // 2. Lưới đáp án 2 chiều thông minh & trần chiều rộng sân khấu Desktop/4K
  let optionsGridClass = 'grid-cols-1 sm:grid-cols-2';
  let gridColumnsDesktop = 2;
  let isLandscapeSingleCol = false;
  let stageMaxWidthClass = 'max-w-3xl';

  if (densityMode === 'sentence_long') {
    stageMaxWidthClass = 'max-w-4xl';
    isLandscapeSingleCol = true;
    if (maxOptionChars > 125 || maxOptionUnits > 130) {
      // Câu siêu dài (IELTS/TOEIC): 1 cột xuyên suốt mọi màn hình để đọc liền mạch
      optionsGridClass = 'grid-cols-1';
      gridColumnsDesktop = 1;
    } else {
      // Câu dài 81–125 ký tự: 1 cột thoáng trên Phone & Tablet dọc, 2 cột trên Laptop/Desktop
      optionsGridClass = 'grid-cols-1 lg:grid-cols-2';
      gridColumnsDesktop = 2;
    }
  } else if (densityMode === 'sentence_medium') {
    stageMaxWidthClass = 'max-w-4xl';
    optionsGridClass = 'grid-cols-1 sm:grid-cols-2';
    isLandscapeSingleCol = maxOptionChars > 48 || maxOptionUnits > 50;
  } else if (densityMode === 'vocab_extended') {
    stageMaxWidthClass = 'max-w-4xl';
    optionsGridClass = 'grid-cols-1 sm:grid-cols-2';
    isLandscapeSingleCol = false;
  }

  // 3. Kiểu chữ thích ứng: tôn trọng Settings trên Desktop, bảo vệ nét chữ Hán & sàn đọc >= 13px
  const rawFront = Number(settings?.fontSize);
  const userFrontRem =
    Number.isFinite(rawFront) && rawFront > 0 ? clampRem(rawFront, 1.0, 4.0) : 1.875;

  const rawBack = Number(settings?.backFontSize);
  const userBackRem =
    Number.isFinite(rawBack) && rawBack > 0 ? clampRem(rawBack, 0.85, 2.5) : 1.125;

  let qSizeDesktopRem = userFrontRem;
  let qSizeMobileRem = 1.5;

  if (densityMode === 'compact_vocab') {
    const isShortHanziVocab = qMetrics.hasHanzi && qMetrics.chars <= 6;
    qSizeDesktopRem = clampRem(userFrontRem, 1.5, isShortHanziVocab ? 3.25 : 2.75);
    if (isShortHanziVocab) {
      // Giữ chữ Hán ngắn (như 顾客) sắc nét từng nét mà vẫn vừa gọn 1 dòng
      qSizeMobileRem = clampRem(userFrontRem * 0.95, 1.75, 2.5);
    } else if (qMetrics.hasHanzi && qMetrics.chars <= 12) {
      qSizeMobileRem = clampRem(userFrontRem * 0.85, 1.4, 1.95);
    } else {
      qSizeMobileRem = clampRem(userFrontRem * 0.85, 1.3, 1.9);
    }
  } else if (densityMode === 'vocab_extended') {
    qSizeDesktopRem = clampRem(userFrontRem * 0.9, 1.25, 2.25);
    qSizeMobileRem = qMetrics.hasHanzi
      ? clampRem(userFrontRem * 0.82, 1.2, 1.7)
      : clampRem(userFrontRem * 0.78, 1.1, 1.55);
  } else if (densityMode === 'sentence_medium') {
    qSizeDesktopRem = clampRem(userFrontRem * 0.78, 1.05, 1.5);
    qSizeMobileRem = clampRem(userFrontRem * 0.72, 0.95, 1.25);
  } else {
    qSizeDesktopRem = clampRem(userFrontRem * 0.7, 0.95, 1.35);
    qSizeMobileRem = clampRem(userFrontRem * 0.65, 0.875, 1.125);
  }

  let optSizeDesktopRem = userBackRem;
  let optSizeMobileRem = 0.95;

  if (densityMode === 'compact_vocab') {
    const isHanziOptionVocab = isReverse && anyOptionHasHanzi && !isReverseListen;
    optSizeDesktopRem = clampRem(
      userBackRem,
      isHanziOptionVocab ? 1.125 : 0.95,
      isHanziOptionVocab ? 1.75 : 1.5
    );
    optSizeMobileRem = isHanziOptionVocab
      ? clampRem(userBackRem * 0.95, 1.05, 1.35)
      : clampRem(userBackRem * 0.9, 0.92, 1.125);
  } else if (densityMode === 'vocab_extended') {
    optSizeDesktopRem = clampRem(userBackRem * 0.95, 0.95, 1.3);
    optSizeMobileRem = clampRem(userBackRem * 0.85, 0.875, 1.02);
  } else if (densityMode === 'sentence_medium') {
    optSizeDesktopRem = clampRem(userBackRem * 0.9, 0.92, 1.125);
    optSizeMobileRem = clampRem(userBackRem * 0.82, 0.84, 0.95);
  } else {
    optSizeDesktopRem = clampRem(userBackRem * 0.85, 0.875, 1.05);
    optSizeMobileRem = clampRem(userBackRem * 0.78, MIN_READABLE_OPTION_REM, 0.9);
  }

  // Khóa bảo chứng tuyệt đối: không bao giờ tụt dưới sàn đọc 13px (0.8125rem)
  optSizeMobileRem = Math.max(MIN_READABLE_OPTION_REM, optSizeMobileRem);
  optSizeDesktopRem = Math.max(MIN_READABLE_OPTION_REM, optSizeDesktopRem);

  // 4. Lớp padding & căn hàng tối ưu theo mật độ (kết hợp lớp Height-Aware từ src/index.css)
  let questionCardClass = 'p-4 sm:p-6 min-h-[82px] sm:min-h-[124px]';
  let optionButtonClass = 'px-3 py-2.5 sm:px-4 sm:py-3.5 min-h-[48px] sm:min-h-[58px]';

  if (densityMode === 'vocab_extended') {
    questionCardClass = 'p-3.5 sm:p-5 min-h-[76px] sm:min-h-[112px]';
    optionButtonClass = 'px-3 py-2.5 sm:px-3.5 sm:py-3 min-h-[48px] sm:min-h-[56px]';
  } else if (densityMode === 'sentence_medium') {
    questionCardClass = 'p-3 sm:p-5 min-h-[74px] sm:min-h-[104px]';
    optionButtonClass = 'px-2.5 py-2 sm:px-3.5 sm:py-3 min-h-[46px] sm:min-h-[54px]';
  } else if (densityMode === 'sentence_long') {
    questionCardClass = 'p-3 sm:p-4 min-h-[72px] sm:min-h-[96px]';
    optionButtonClass = 'px-2.5 py-2 sm:px-3.5 sm:py-2.5 min-h-[46px] sm:min-h-[52px]';
  }

  const optionRowAlignClass =
    isSentenceLayout || isChecking ? 'items-start' : 'items-center';
  const optionLabelClass = isSentenceLayout
    ? 'w-6 h-6 sm:w-7 sm:h-7 text-xs sm:text-sm mr-2.5 mt-0.5'
    : 'w-7 h-7 sm:w-8 sm:h-8 text-xs sm:text-sm mr-2.5 sm:mr-3';
  const questionTextAlignClass =
    isLongSentence && gameMode !== 'listen' ? 'text-left sm:text-center' : 'text-center';

  /** @type {Record<string, string>} */
  const cssVars = {
    '--game-q-size-mobile': `${qSizeMobileRem}rem`,
    '--game-q-size-desktop': `${qSizeDesktopRem}rem`,
    '--game-opt-size-mobile': `${optSizeMobileRem}rem`,
    '--game-opt-size-desktop': `${optSizeDesktopRem}rem`
  };

  return {
    densityMode,
    isSentenceLayout,
    isLongSentence,
    optionsGridClass,
    gridColumnsDesktop,
    isLandscapeSingleCol,
    stageMaxWidthClass,
    questionCardClass,
    questionTextAlignClass,
    optionButtonClass,
    optionRowAlignClass,
    optionLabelClass,
    fontSizes: {
      qSizeMobileRem,
      qSizeDesktopRem,
      optSizeMobileRem,
      optSizeDesktopRem
    },
    cssVars,
    metrics: {
      questionChars: qMetrics.chars,
      questionHasHanzi: qMetrics.hasHanzi,
      maxOptionChars,
      avgOptionChars,
      totalOptionChars,
      anyOptionHasHanzi
    }
  };
};