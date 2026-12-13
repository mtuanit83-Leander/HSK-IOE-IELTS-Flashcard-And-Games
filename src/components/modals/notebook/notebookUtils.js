// ============================================================================
// FILE 38a/154: src/components/modals/notebook/notebookUtils.js
// NGUỒN GỐC: Tầng 4 (Components/Modals/Notebook) — Đợt 4C-3 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:42 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích Pure JS chuyên biệt cho Sổ Tay Từ Vựng (`NotebookModal`
//           — 0 React, 0 DOM, 16/16 named exports có caller thật, 0 export
//           default thừa, sạch 0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip):
//           1. Bảng ánh xạ 12 tông màu Tailwind tĩnh (`getColorTheme`) chống
//              Tailwind JIT purge, trích xuất lỗi an toàn (`getErrorMessage`),
//              thông báo Toast (`notifyNotebookToast`) & cộng Token an toàn
//              (`safeAddTotalTokens`, R05 = 0).
//           2. Sao chép sâu & cấp mã `_tempId` duy nhất (`cloneCardRowsSafe`,
//              `createBlankNotebookRow`) và làm sạch metadata trước khi lưu
//              (`sanitizeCardForStorage`).
//           3. Đọc ngữ cảnh cấp độ (`getDirectLevelContext`), quét API Key 5
//              tầng tương thích kép (`resolveActiveApiKey`), đọc khoảng nghỉ
//              Batch động (`getDynamicBatchDelayMs`), kiểm định & dựng ảnh sạch
//              (`checkIsValidImage`, `resolveSafeNotebookImage` chặn CJK/file).
//           4. Hợp nhất tiêu chí thiếu trường lõi chống bẫy Token `grammar_type: []`
//              (`getCoreMissingFieldsForRow`, `getMissingFieldsForRow`) và
//              Global Local-First Lookup 6 nguồn chuẩn NFC (`findCardInLocalPools`).
// ============================================================================

import { STORAGE_KEYS } from '../../../config/constants.js';
import {
  Utils,
  isValidImageUrl,
  buildSmartImageUrl
} from '../../../utils/helpers.js';

/**
 * @typedef {{
 *   btnBg: string,
 *   itemHover: string,
 *   iconText: string,
 *   headerBg: string,
 *   headerText: string,
 *   playBtn: string
 * }} NotebookColorTheme
 */

// Giới hạn số lần tạm nghỉ GLOBAL_PAUSE (429) liên tiếp để tránh treo vòng lặp vô hạn
export const MAX_GLOBAL_PAUSE_RETRIES = 4;

// Danh sách chuỗi rác không được phép dùng làm từ khóa tìm ảnh (giữ nội bộ)
const INVALID_IMAGE_KEYWORDS = new Set([
  'null',
  'undefined',
  'none',
  'n/a',
  'na',
  'false',
  'true',
  'empty',
  'no image',
  '-'
]);

/**
 * Bảng ánh xạ 12 lớp Tailwind tĩnh theo `mainColor` (chống bị Tailwind JIT purge)
 * @type {Record<string, NotebookColorTheme>}
 */
const COLOR_THEMES = {
  sky: {
    btnBg: 'bg-sky-600 hover:bg-sky-700',
    itemHover: 'hover:bg-sky-50 hover:text-sky-700',
    iconText: 'text-sky-500',
    headerBg: 'bg-sky-50',
    headerText: 'text-sky-700',
    playBtn: 'text-sky-500 hover:bg-sky-50'
  },
  red: {
    btnBg: 'bg-red-600 hover:bg-red-700',
    itemHover: 'hover:bg-red-50 hover:text-red-700',
    iconText: 'text-red-500',
    headerBg: 'bg-red-50',
    headerText: 'text-red-700',
    playBtn: 'text-red-500 hover:bg-red-50'
  },
  blue: {
    btnBg: 'bg-blue-600 hover:bg-blue-700',
    itemHover: 'hover:bg-blue-50 hover:text-blue-700',
    iconText: 'text-blue-500',
    headerBg: 'bg-blue-50',
    headerText: 'text-blue-700',
    playBtn: 'text-blue-500 hover:bg-blue-50'
  },
  indigo: {
    btnBg: 'bg-indigo-600 hover:bg-indigo-700',
    itemHover: 'hover:bg-indigo-50 hover:text-indigo-700',
    iconText: 'text-indigo-500',
    headerBg: 'bg-indigo-50',
    headerText: 'text-indigo-700',
    playBtn: 'text-indigo-500 hover:bg-indigo-50'
  },
  emerald: {
    btnBg: 'bg-emerald-600 hover:bg-emerald-700',
    itemHover: 'hover:bg-emerald-50 hover:text-emerald-700',
    iconText: 'text-emerald-500',
    headerBg: 'bg-emerald-50',
    headerText: 'text-emerald-700',
    playBtn: 'text-emerald-500 hover:bg-emerald-50'
  },
  green: {
    btnBg: 'bg-green-600 hover:bg-green-700',
    itemHover: 'hover:bg-green-50 hover:text-green-700',
    iconText: 'text-green-500',
    headerBg: 'bg-green-50',
    headerText: 'text-green-700',
    playBtn: 'text-green-500 hover:bg-green-50'
  },
  purple: {
    btnBg: 'bg-purple-600 hover:bg-purple-700',
    itemHover: 'hover:bg-purple-50 hover:text-purple-700',
    iconText: 'text-purple-500',
    headerBg: 'bg-purple-50',
    headerText: 'text-purple-700',
    playBtn: 'text-purple-500 hover:bg-purple-50'
  },
  orange: {
    btnBg: 'bg-orange-600 hover:bg-orange-700',
    itemHover: 'hover:bg-orange-50 hover:text-orange-700',
    iconText: 'text-orange-500',
    headerBg: 'bg-orange-50',
    headerText: 'text-orange-700',
    playBtn: 'text-orange-500 hover:bg-orange-50'
  },
  teal: {
    btnBg: 'bg-teal-600 hover:bg-teal-700',
    itemHover: 'hover:bg-teal-50 hover:text-teal-700',
    iconText: 'text-teal-500',
    headerBg: 'bg-teal-50',
    headerText: 'text-teal-700',
    playBtn: 'text-teal-500 hover:bg-teal-50'
  },
  pink: {
    btnBg: 'bg-pink-600 hover:bg-pink-700',
    itemHover: 'hover:bg-pink-50 hover:text-pink-700',
    iconText: 'text-pink-500',
    headerBg: 'bg-pink-50',
    headerText: 'text-pink-700',
    playBtn: 'text-pink-500 hover:bg-pink-50'
  },
  cyan: {
    btnBg: 'bg-cyan-600 hover:bg-cyan-700',
    itemHover: 'hover:bg-cyan-50 hover:text-cyan-700',
    iconText: 'text-cyan-500',
    headerBg: 'bg-cyan-50',
    headerText: 'text-cyan-700',
    playBtn: 'text-cyan-500 hover:bg-cyan-50'
  },
  slate: {
    btnBg: 'bg-slate-600 hover:bg-slate-700',
    itemHover: 'hover:bg-slate-50 hover:text-slate-700',
    iconText: 'text-slate-500',
    headerBg: 'bg-slate-50',
    headerText: 'text-slate-700',
    playBtn: 'text-slate-500 hover:bg-slate-50'
  }
};

// Bộ đếm sinh mã định danh dòng tạm duy nhất trong phiên soạn thảo
let notebookRowUidCounter = 1;

// ============================================================================
// 1. HELPER NỘI BỘ (ĐỌC STORAGE, CHUẨN HÓA NFC & LỌC TỪ KHÓA ẢNH)
// ============================================================================

/**
 * Đọc an toàn chuỗi từ localStorage (chống lỗi khi trình duyệt chặn Storage).
 *
 * @param {string} key
 * @param {string} [fallback='']
 * @returns {string}
 */
const safeReadStorage = (key, fallback = '') => {
  if (!key || typeof localStorage === 'undefined') return fallback;
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Chuẩn hóa khóa so khớp thuật ngữ theo chuẩn Unicode NFC (đồng bộ 1:1 toàn dự án).
 *
 * @param {any} val
 * @returns {string}
 */
const normalizeTermKey = (val) => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  try {
    return str.normalize('NFC').trim().toLowerCase();
  } catch {
    return str.trim().toLowerCase();
  }
};

/**
 * Lọc sạch ứng viên từ khóa ảnh:
 * Chặn chuỗi rác, đường dẫn file tương đối, đuôi tệp ảnh, tiền tố URL gãy và chữ Hán.
 *
 * @param {any} raw
 * @returns {string}
 */
const sanitizeImageKeywordCandidate = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (INVALID_IMAGE_KEYWORDS.has(lower)) return '';

  // Chặn chữ Hán (tránh bẫy ảnh meme chữ Hán)
  if (/[\u4e00-\u9fa5]/.test(trimmed)) return '';

  // Chặn đường dẫn tương đối, đường dẫn ổ đĩa, URL hỏng hoặc tên tệp ảnh
  if (/(^\/|^\.\.?\/|:\\|:\/\/|\bwww\.)/i.test(trimmed)) return '';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)(\?.*|#.*)?$/i.test(trimmed)) {
    return '';
  }

  // Phải chứa ít nhất 1 cụm từ Latinh có nghĩa (>= 2 ký tự chữ cái)
  if (!/[a-zA-Z]{2,}/.test(trimmed)) return '';

  return trimmed;
};

// ============================================================================
// 2. THEME, THÔNG BÁO, LỖI & CỘNG TOKEN AN TOÀN
// ============================================================================

/**
 * Lấy bảng lớp Tailwind tĩnh theo màu chủ đạo.
 *
 * @param {string} mainColor
 * @param {string} [fallbackKey='sky']
 * @returns {NotebookColorTheme}
 */
export const getColorTheme = (mainColor, fallbackKey = 'sky') => {
  return COLOR_THEMES[mainColor] || COLOR_THEMES[fallbackKey] || COLOR_THEMES.sky;
};

/**
 * Trích xuất thông điệp lỗi an toàn cho `tsc`/`checkJs`.
 *
 * @param {unknown} err
 * @returns {string}
 */
export const getErrorMessage = (err) => {
  if (err instanceof Error) return err.message || 'Không xác định';
  if (err && typeof err === 'object' && 'message' in err) {
    return String(/** @type {{ message?: any }} */ (err).message || 'Không xác định');
  }
  return String(err || 'Không xác định');
};

/**
 * Hiển thị thông báo an toàn qua hệ thống Toast toàn cục.
 *
 * @param {string} msg
 * @param {string} [type='info']
 */
export const notifyNotebookToast = (msg, type = 'info') => {
  if (typeof window !== 'undefined') {
    const win = /** @type {any} */ (window);
    if (typeof win.globalShowToast === 'function') {
      win.globalShowToast(msg, type);
      return;
    }
  }
  console.log(`[Toast - ${type}]:`, msg);
};

/**
 * Cộng dồn tổng Token đã tiêu thụ an toàn qua `Utils.safeLocalStorageSet` (R05 = 0).
 *
 * @param {any} usedTokens
 */
export const safeAddTotalTokens = (usedTokens) => {
  const used = Number(usedTokens);
  if (!Number.isFinite(used) || used <= 0) return;

  const rawTotal = safeReadStorage('fc_total_tokens', '0');
  const parsedTotal = parseInt(String(rawTotal || '0'), 10);
  const safeCurrent =
    Number.isFinite(parsedTotal) && parsedTotal >= 0 ? parsedTotal : 0;

  if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
    Utils.safeLocalStorageSet(
      'fc_total_tokens',
      String(safeCurrent + Math.round(used))
    );
  }
};

// ============================================================================
// 3. QUẢN LÝ BẢN NHÁP DÒNG SỔ TAY & LÀM SẠCH LƯU TRỮ
// ============================================================================

/**
 * Tạo dòng trống mặc định ở cuối bảng Sổ tay với mã `_tempId` duy nhất.
 *
 * @returns {Record<string, any>}
 */
export const createBlankNotebookRow = () => ({
  term: '',
  pronunciation: '',
  definition: '',
  partOfSpeech: '',
  topic: '',
  analysis: '',
  example: '',
  sinoViet: '',
  image: '',
  grammar_type: [],
  _tempId: `nb_${Date.now()}_${notebookRowUidCounter++}`
});

/**
 * Sao chép sâu danh sách thẻ an toàn, lọc bỏ phần tử hỏng/null và cấp `_tempId` duy nhất.
 *
 * @param {any} rows
 * @returns {Record<string, any>[]}
 */
export const cloneCardRowsSafe = (rows) => {
  if (!Array.isArray(rows)) return [];
  /** @type {Record<string, any>[]} */
  const cloned = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    try {
      cloned.push({
        ...JSON.parse(JSON.stringify(item)),
        _tempId: `nb_${Date.now()}_${notebookRowUidCounter++}`
      });
    } catch {
      cloned.push({
        ...item,
        grammar_type: Array.isArray(item.grammar_type)
          ? [...item.grammar_type]
          : [],
        _tempId: `nb_${Date.now()}_${notebookRowUidCounter++}`
      });
    }
  }
  return cloned;
};

/**
 * Lọc bỏ các trường nháp/metadata trước khi lưu thẻ vào Sổ tay.
 *
 * @param {Record<string, any>} card
 * @returns {Record<string, any>}
 */
export const sanitizeCardForStorage = (card) => {
  if (!card || typeof card !== 'object') return card;
  const {
    _tempId: _tid,
    _tokenUsage: _tu,
    posAnalysis: _pa,
    image_keyword: _ik,
    ...cleanCard
  } = card;
  return cleanCard;
};

// ============================================================================
// 4. NGỮ CẢNH CẤP ĐỘ, API KEY 5 TẦNG, DELAY BATCH & DỰNG ẢNH AN TOÀN
// ============================================================================

/**
 * Đọc trực tiếp ngữ cảnh cấp độ hiện tại từ LocalStorage (chỉ EN/ZH, an toàn try/catch).
 *
 * @param {string} lang
 * @returns {string[]}
 */
export const getDirectLevelContext = (lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const defaultLvl = safeLang === 'zh' ? 'zh_level_1' : 'en_level_4';
  const saved = safeReadStorage('fc_current_level_' + safeLang, '');
  if (!saved) return [defaultLvl];

  try {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed.map((v) => String(v || '').trim()).filter(Boolean);
      if (cleaned.length > 0) return cleaned;
    }
    if (typeof parsed === 'string' && parsed.trim() !== '') {
      return [parsed.trim()];
    }
  } catch {
    const clean = saved.replace(/["[\]]/g, '').trim();
    if (clean) return [clean];
  }
  return [defaultLvl];
};

/**
 * Đọc API Key khả dụng đồng nhất 5 tầng tương thích kép:
 * Props -> `STORAGE_KEYS.API_KEY` (`fc_gemini_api_key`) -> `fc_apikey` ->
 * `fc_paid_apikey` -> `fc_apikey_pool`.
 *
 * @param {string} [propApiKey='']
 * @returns {string}
 */
export const resolveActiveApiKey = (propApiKey = '') => {
  /** @param {any} val */
  const cleanKey = (val) =>
    typeof val === 'string' ? val.replace(/["'\s]/g, '').trim() : '';

  const fromProp = cleanKey(propApiKey);
  if (fromProp.length >= 10) return fromProp;

  const primaryStorageKey = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
  const fromPrimary = cleanKey(safeReadStorage(primaryStorageKey, ''));
  if (fromPrimary.length >= 10) return fromPrimary;

  if (primaryStorageKey !== 'fc_apikey') {
    const fromLegacy = cleanKey(safeReadStorage('fc_apikey', ''));
    if (fromLegacy.length >= 10) return fromLegacy;
  }

  const fromPaid = cleanKey(safeReadStorage('fc_paid_apikey', ''));
  if (fromPaid.length >= 10) return fromPaid;

  const pool =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse('fc_apikey_pool', [])
      : [];
  if (Array.isArray(pool)) {
    for (const entry of pool) {
      const candidate =
        typeof entry === 'string'
          ? cleanKey(entry)
          : entry && typeof entry === 'object'
            ? cleanKey(entry.key)
            : '';
      if (candidate.length >= 10) return candidate;
    }
  }

  return '';
};

/**
 * Đọc động khoảng nghỉ giữa các thẻ từ `fc_ai_config` (luôn chặn sàn nhất quán ở 3000ms).
 *
 * @param {number} [defaultMs=4000]
 * @returns {number}
 */
export const getDynamicBatchDelayMs = (defaultMs = 4000) => {
  try {
    const aiCfg =
      Utils && typeof Utils.safeJsonParse === 'function'
        ? Utils.safeJsonParse('fc_ai_config', null)
        : null;
    const configured = parseInt(String(aiCfg?.delayMs ?? ''), 10);
    if (Number.isFinite(configured) && configured >= 0) {
      return Math.max(3000, configured);
    }
  } catch {
    // Bỏ qua lỗi đọc cấu hình
  }
  return defaultMs;
};

/**
 * Kiểm tra đường dẫn ảnh hợp lệ (hỗ trợ `http`/`https`/`data:image` và loại bỏ chuỗi rác).
 *
 * @param {any} val
 * @returns {boolean}
 */
export const checkIsValidImage = (val) => {
  if (typeof isValidImageUrl === 'function') return isValidImageUrl(val);
  if (Utils && typeof Utils.isValidImageUrl === 'function') {
    return Utils.isValidImageUrl(val);
  }
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    /^https?:\/\/.+/i.test(trimmed) ||
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)
  );
};

/**
 * Dựng URL ảnh sạch qua `buildSmartImageUrl`, chặn tuyệt đối fallback bằng chữ Hán,
 * đường dẫn hỏng hoặc câu văn dài.
 *
 * @param {any} aiImage
 * @param {any} existingImage
 * @param {string} fallbackTerm
 * @param {string} lang
 * @param {string} dataMode
 * @returns {string}
 */
export const resolveSafeNotebookImage = (
  aiImage,
  existingImage,
  fallbackTerm,
  lang,
  dataMode
) => {
  if (checkIsValidImage(aiImage)) return String(aiImage).trim();
  if (checkIsValidImage(existingImage)) return String(existingImage).trim();

  const smartBuilder =
    typeof buildSmartImageUrl === 'function'
      ? buildSmartImageUrl
      : Utils && typeof Utils.buildSmartImageUrl === 'function'
        ? Utils.buildSmartImageUrl
        : null;

  if (!smartBuilder) return '';

  // 1. Ưu tiên ứng viên từ khóa tiếng Anh sạch từ AI trước, rồi mới tới dữ liệu cũ
  const candidateKeyword =
    sanitizeImageKeywordCandidate(aiImage) ||
    sanitizeImageKeywordCandidate(existingImage);

  if (candidateKeyword) {
    const builtFromKeyword = smartBuilder(candidateKeyword, '', dataMode);
    if (builtFromKeyword) return builtFromKeyword;
  }

  // 2. Chỉ fallback bằng term ở chế độ Từ vựng Tiếng Anh (cấm tuyệt đối chữ Hán & Câu văn)
  if (lang !== 'zh' && dataMode !== 'sentence') {
    const safeFallbackTerm = sanitizeImageKeywordCandidate(fallbackTerm);
    if (safeFallbackTerm) {
      return smartBuilder('', safeFallbackTerm, dataMode) || '';
    }
  }

  return '';
};

// ============================================================================
// 5. KIỂM ĐỊNH THIẾU TRƯỜNG LÕI & GLOBAL LOCAL-FIRST LOOKUP CHUẨN NFC
// ============================================================================

/**
 * Bộ kiểm tra trường lõi còn thiếu dùng chung cho cả điền lẻ & điền hàng loạt.
 * KHÔNG đưa `grammar_type.length === 0` vào cổng kích hoạt để tránh lặp gọi AI vô hạn
 * trên các câu giao tiếp bình thường (vốn hợp lệ với `grammar_type: []`).
 *
 * @param {Record<string, any>} item
 * @param {string} lang
 * @param {string} dataMode
 * @returns {string[]}
 */
export const getCoreMissingFieldsForRow = (item, lang, dataMode) => {
  const isSentenceMode = dataMode === 'sentence';
  const coreFields = [
    'pronunciation',
    'definition',
    'partOfSpeech',
    'topic',
    'example',
    'analysis'
  ];

  if (!isSentenceMode) {
    coreFields.push('image');
    if (lang === 'zh') {
      coreFields.push('sinoViet');
    }
  }

  return coreFields.filter((field) => {
    const val = item?.[field];
    if (field === 'image') {
      return !checkIsValidImage(val);
    }
    return !val || String(val).trim() === '';
  });
};

/**
 * Xây dựng danh sách đầy đủ các trường gửi lên AI khi đã qua cổng kích hoạt.
 * Tự động đính kèm `'grammar_type'` ở chế độ câu văn để AI điền kèm trong cùng 1 lượt gọi.
 *
 * @param {Record<string, any>} item
 * @param {string} lang
 * @param {string} dataMode
 * @returns {string[]}
 */
export const getMissingFieldsForRow = (item, lang, dataMode) => {
  const missing = getCoreMissingFieldsForRow(item, lang, dataMode);
  if (dataMode === 'sentence') {
    const gt = item?.grammar_type;
    if (!Array.isArray(gt) || gt.length === 0) {
      missing.push('grammar_type');
    }
  }
  return missing;
};

/**
 * Tra cứu thẻ trong toàn bộ các kho dữ liệu cục bộ (Local-First Lookup chuẩn NFC).
 * Sử dụng trực tiếp ES Module `Utils.safeJsonParse` (đọc 0ms từ RAM Mirror cho Master Data).
 *
 * @param {string} term
 * @param {string} lang
 * @param {any[]} [sourceData=[]]
 * @returns {Record<string, any> | null}
 */
export const findCardInLocalPools = (term, lang, sourceData = []) => {
  const target = normalizeTermKey(term);
  if (!target) return null;

  const safeLang = lang === 'zh' ? 'zh' : 'en';

  // 1. Tìm trong sourceData (danh sách thẻ đang hiển thị) và fc_data_${safeLang}
  const activeDeck =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse('fc_data_' + safeLang, [])
      : [];
  const primaryList = [
    ...(Array.isArray(sourceData) ? sourceData : []),
    ...(Array.isArray(activeDeck) ? activeDeck : [])
  ];

  const directMatch = primaryList.find(
    (c) =>
      c &&
      c.term &&
      normalizeTermKey(c.term) === target &&
      c.definition &&
      String(c.definition).trim() !== ''
  );
  if (directMatch) return directMatch;

  // 2. Quét sâu vào Kho Master Data 9 cấp độ (Từ vựng & Câu văn qua RAM Mirror 0ms)
  const masterKeys = [
    `fc_master_data_${safeLang}_vocab`,
    `fc_master_data_${safeLang}_sentence`
  ];
  for (const key of masterKeys) {
    const pool =
      Utils && typeof Utils.safeJsonParse === 'function'
        ? Utils.safeJsonParse(key, null)
        : null;
    if (pool && typeof pool === 'object') {
      for (const levelArr of Object.values(pool)) {
        if (Array.isArray(levelArr)) {
          const found = levelArr.find(
            (c) =>
              c &&
              c.term &&
              normalizeTermKey(c.term) === target &&
              c.definition &&
              String(c.definition).trim() !== ''
          );
          if (found) return found;
        }
      }
    }
  }

  return null;
};