// ============================================================================
// FILE: src/components/modals/exampool/examPoolModalUtils.js
// NGUỒN GỐC: Tầng 6 (Components/Modals/ExamPool) — Phương án 2 (Giải phẫu Modal)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:12 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM, 0 export default thừa -> Knip = 0)
//           cung cấp hằng số phân trang/xác nhận 2 nhịp, bảng màu tĩnh JIT-safe
//           (`getExamPoolTheme`), cấu hình 3 thẻ Kho Đề và các helper thuần
//           hiển thị bản ghi / tính thống kê cho cụm `ExamPoolManagerModal`:
//           - `ExamPoolManagerModal.jsx` (Vỏ Facade)
//           - `StandardQuestionBanksTab.jsx` (Tab 1: 6 Kho Đề Chuẩn & Sổ Đen)
//           - `LegacyExamPoolTab.jsx` (Tab 2: Kho Khảo thí Cũ & Tỉ lệ Lai)
// ============================================================================

/**
 * @typedef {Object} ExamPoolTheme
 * @property {string} headerBg
 * @property {string} iconBox
 * @property {string} titleText
 * @property {string} spinnerRing
 * @property {string} spinnerText
 * @property {string} heroGrad
 * @property {string} badgeSoft
 * @property {string} badgeText
 * @property {string} ratioPill
 * @property {string} sliderAccent
 * @property {string} activeTab
 */

/**
 * @typedef {Object} BankTypeCard
 * @property {'vocab' | 'sentence' | 'cocoon'} id
 * @property {string} label
 * @property {string} shortSub
 * @property {string} activeClass
 * @property {string} countClass
 */

// ============================================================================
// 1. HẰNG SỐ PHÂN TRANG, XÁC NHẬN 2 NHỊP & BẢNG MÀU TĨNH JIT-SAFE
// ============================================================================

export const PAGE_SIZE = 50;
export const CONFIRM_TIMEOUT_MS = 3500;

/** @type {Record<string, ExamPoolTheme>} */
const EXAM_POOL_THEMES = {
  blue: {
    headerBg: 'bg-blue-50',
    iconBox: 'bg-blue-100 text-blue-600',
    titleText: 'text-blue-800',
    spinnerRing: 'border-blue-200 border-t-blue-600',
    spinnerText: 'text-blue-700',
    heroGrad: 'from-blue-500 to-blue-700',
    badgeSoft: 'bg-blue-50 border-blue-100',
    badgeText: 'text-blue-600',
    ratioPill: 'bg-blue-100 text-blue-700',
    sliderAccent: 'accent-blue-600',
    activeTab: 'bg-white text-blue-700 border-blue-200 shadow-sm'
  },
  sky: {
    headerBg: 'bg-sky-50',
    iconBox: 'bg-sky-100 text-sky-600',
    titleText: 'text-sky-800',
    spinnerRing: 'border-sky-200 border-t-sky-600',
    spinnerText: 'text-sky-700',
    heroGrad: 'from-sky-500 to-blue-700',
    badgeSoft: 'bg-sky-50 border-sky-100',
    badgeText: 'text-sky-600',
    ratioPill: 'bg-sky-100 text-sky-700',
    sliderAccent: 'accent-sky-600',
    activeTab: 'bg-white text-sky-700 border-sky-200 shadow-sm'
  },
  red: {
    headerBg: 'bg-red-50',
    iconBox: 'bg-red-100 text-red-600',
    titleText: 'text-red-800',
    spinnerRing: 'border-red-200 border-t-red-600',
    spinnerText: 'text-red-700',
    heroGrad: 'from-red-500 to-rose-700',
    badgeSoft: 'bg-red-50 border-red-100',
    badgeText: 'text-red-600',
    ratioPill: 'bg-red-100 text-red-700',
    sliderAccent: 'accent-red-600',
    activeTab: 'bg-white text-red-700 border-red-200 shadow-sm'
  },
  emerald: {
    headerBg: 'bg-emerald-50',
    iconBox: 'bg-emerald-100 text-emerald-600',
    titleText: 'text-emerald-800',
    spinnerRing: 'border-emerald-200 border-t-emerald-600',
    spinnerText: 'text-emerald-700',
    heroGrad: 'from-emerald-500 to-teal-700',
    badgeSoft: 'bg-emerald-50 border-emerald-100',
    badgeText: 'text-emerald-600',
    ratioPill: 'bg-emerald-100 text-emerald-700',
    sliderAccent: 'accent-emerald-600',
    activeTab: 'bg-white text-emerald-700 border-emerald-200 shadow-sm'
  },
  indigo: {
    headerBg: 'bg-indigo-50',
    iconBox: 'bg-indigo-100 text-indigo-600',
    titleText: 'text-indigo-800',
    spinnerRing: 'border-indigo-200 border-t-indigo-600',
    spinnerText: 'text-indigo-700',
    heroGrad: 'from-indigo-500 to-purple-700',
    badgeSoft: 'bg-indigo-50 border-indigo-100',
    badgeText: 'text-indigo-600',
    ratioPill: 'bg-indigo-100 text-indigo-700',
    sliderAccent: 'accent-indigo-600',
    activeTab: 'bg-white text-indigo-700 border-indigo-200 shadow-sm'
  }
};

/**
 * Lấy bảng lớp màu Tailwind tĩnh (JIT-safe) theo tông `mainColor`.
 * @param {string} [mainColor='blue']
 * @returns {ExamPoolTheme}
 */
export const getExamPoolTheme = (mainColor = 'blue') =>
  EXAM_POOL_THEMES[mainColor] || EXAM_POOL_THEMES.blue;

/** @type {BankTypeCard[]} */
export const BANK_TYPE_CARDS = [
  {
    id: 'vocab',
    label: 'Từ Vựng (Vocab)',
    shortSub: 'Quiz · Match · Image · Odd · Pron',
    activeClass: 'bg-blue-50 border-blue-400 ring-2 ring-blue-100',
    countClass: 'text-blue-700'
  },
  {
    id: 'sentence',
    label: 'Câu Văn (Sentence)',
    shortSub: 'FillBlank · Spot · Scramble · MCQ',
    activeClass: 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-100',
    countClass: 'text-emerald-700'
  },
  {
    id: 'cocoon',
    label: 'Tổ Kén (Cocoon)',
    shortSub: 'Listening <-> Reading (1 - N)',
    activeClass: 'bg-amber-50 border-amber-400 ring-2 ring-amber-100',
    countClass: 'text-amber-700'
  }
];

/** @type {Record<string, string>} */
export const TIER_PILL_CLASSES = {
  low: 'bg-sky-100 text-sky-700',
  middle: 'bg-emerald-100 text-emerald-700',
  high: 'bg-purple-100 text-purple-700'
};

/** @type {Record<string, string>} */
export const SOURCE_LABELS = {
  ai: 'AI',
  excel: 'Excel',
  sheet: 'Sheet',
  legacy: 'Di cư'
};

// ============================================================================
// 2. HELPER THUẦN HIỂN THỊ BẢN GHI, ĐỊNH DẠNG THỜI GIAN & THỐNG KÊ KHO CŨ
// ============================================================================

/**
 * Lấy tiêu đề chính, dòng phụ & chuỗi tìm kiếm cho 1 bản ghi trong 6 Kho Đề Chuẩn.
 * @param {Record<string, any>} item
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {{ primary: string, secondary: string, searchBlob: string }}
 */
export const getStandardItemPreview = (item, bankType) => {
  if (!item || typeof item !== 'object') {
    return { primary: 'Bản ghi trống', secondary: '', searchBlob: '' };
  }
  if (bankType === 'cocoon') {
    const title = item.passageTitle ? `[${item.passageTitle}] ` : '';
    const primary = `${title}${String(item.passageText || '').trim()}`;
    const qCount = Array.isArray(item.questions) ? item.questions.length : 0;
    const secondary = `${qCount} câu con · ${item.wordCount || 0} đơn vị${
      item.listeningEligible ? ' · Đủ chuẩn Nghe' : ''
    }`;
    return {
      primary,
      secondary,
      searchBlob: `${primary} ${item.topic || ''} ${item.passageTranslation || ''}`.toLowerCase()
    };
  }
  if (bankType === 'sentence') {
    const primary = String(
      item.blankSentence || item.wrongSentence || item.fullSentence || ''
    ).trim();
    const ans = item.targetWord ? `Đáp án: ${item.targetWord}` : '';
    const trans = item.translation ? ` · ${item.translation}` : '';
    const secondary = `${ans}${trans}`.trim() || String(item.explanation || '');
    return {
      primary,
      secondary,
      searchBlob: `${primary} ${item.fullSentence || ''} ${item.targetWord || ''} ${
        item.grammarLabel || ''
      } ${item.translation || ''}`.toLowerCase()
    };
  }
  const primary =
    Array.isArray(item.words) && item.words.length >= 4
      ? item.words.join(' • ')
      : String(item.target || '').trim();
  const secondary = [item.pronunciation, item.definition, item.explanation]
    .filter(Boolean)
    .join(' · ');
  return {
    primary,
    secondary,
    searchBlob: `${primary} ${item.target || ''} ${item.definition || ''} ${
      item.topic || ''
    }`.toLowerCase()
  };
};

/**
 * Định dạng thời gian ngắn cho mục Sổ Đen Blacklist.
 * @param {number} ts
 * @returns {string}
 */
export const formatShortTime = (ts) => {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
};

/**
 * Đếm tổng số câu & phân bổ cấp độ của Kho Khảo thí cũ (`fc_exam_pool`).
 * @param {Record<string, any>} examPool
 * @returns {{ total: number, byLevel: Record<string, number> }}
 */
export const computeLegacyStats = (examPool) => {
  let total = 0;
  /** @type {Record<string, number>} */
  const byLevel = {};

  if (examPool && typeof examPool === 'object') {
    Object.keys(examPool).forEach((langKey) => {
      const langObj = examPool[langKey];
      if (!langObj || typeof langObj !== 'object') return;
      Object.keys(langObj).forEach((level) => {
        if (!byLevel[level]) byLevel[level] = 0;
        const levelObj = langObj[level];
        if (!levelObj || typeof levelObj !== 'object') return;
        Object.keys(levelObj).forEach((topic) => {
          const topicObj = levelObj[topic];
          if (!topicObj || typeof topicObj !== 'object') return;
          Object.keys(topicObj).forEach((type) => {
            const items = topicObj[type];
            const count = Array.isArray(items) ? items.length : 0;
            total += count;
            byLevel[level] += count;
          });
        });
      });
    });
  }
  return { total, byLevel };
};