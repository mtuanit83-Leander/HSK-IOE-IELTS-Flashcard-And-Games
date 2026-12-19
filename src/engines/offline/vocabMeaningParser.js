// ============================================================================
// FILE: src/engines/offline/vocabMeaningParser.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lớp 2 DAG)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:20 (GMT+7)
// NHIỆM VỤ: Single Source of Truth (Pure JS — 0 React, 0 DOM, 0 Side-Effect)
//           chuyên trách tách nghĩa Từ Vựng (tối đa 2 nghĩa hiển thị) với trọn
//           bộ 7 ca biên ngôn ngữ Việt/CJK (bảo vệ ngoặc (), （）, [], 【】,
//           đủ dấu phân cách chuẩn & CJK, bảo vệ số/đơn vị 1,000 · 1/2 · km/h,
//           dọn tiền tố đánh số mục, khử trùng Unicode NFC, chuẩn hóa nối ", "
//           và viết hoa chữ cái đầu bảo toàn camelCase), kèm thang đo độ dài
//           mượt (`computeSmoothLengthScore`) và tiện ích Trạm gác Meaning-Atom
//           dùng chung cho `offlineOptionsEngine.js`, `quizQuestionFactory.js`
//           và `QuizUI.jsx` (qua Vỏ Facade `gameOfflineEngine.js`).
// ============================================================================

import { normalizeCompareKey } from './offlineTextUtils.js';

/**
 * @typedef {Object} VocabMeaningParseResult
 * @property {string[]} meanings Toàn bộ nghĩa con sạch đã khử trùng NFC
 * @property {string[]} mainMeanings Tối đa `maxMeanings` nghĩa chính để hiển thị
 * @property {string[]} extraMeanings Các nghĩa phụ còn lại (từ nghĩa thứ 3 trở đi)
 * @property {number} meaningCount Tổng số nghĩa hợp lệ sau khử trùng
 * @property {number} shownCount Số nghĩa được hiển thị (`mainMeanings.length`)
 * @property {string} mainText Chuỗi hiển thị chính nối chuẩn `", "`
 * @property {string} subText Chuỗi nghĩa phụ nối chuẩn `", "` (rỗng nếu không có)
 * @property {string[]} atomKeys Danh sách khóa NFC của các nghĩa chính (`mainMeanings`)
 * @property {string[]} allAtomKeys Danh sách khóa NFC của toàn bộ nghĩa (`meanings`)
 */

// ============================================================================
// 1. BẢNG HẰNG SỐ PHÂN TÁCH & BẢO VỆ CA BIÊN NGÔN NGỮ VIỆT / CJK
// ============================================================================

/** Ký tự mở/đóng ngoặc cần theo dõi độ sâu để không cắt nhầm dấu bên trong */
const OPEN_BRACKET_CHARS = new Set(['(', '（', '[', '【']);
const CLOSE_BRACKET_CHARS = new Set([')', '）', ']', '】']);

/** Tập dấu phân cách nghĩa chuẩn & CJK full-width */
const MEANING_DELIMITERS = new Set([',', ';', '/', '|', '\n', '\r', '，', '、', '；', '／']);

/** Cụm đơn vị đo/tỷ lệ hợp lệ quanh dấu `/` (VD: "km/h", "m/s", "VNĐ/kg", "lần/ngày") */
const UNIT_LEFT_TOKENS = new Set([
  'km',
  'm',
  'cm',
  'mm',
  'kg',
  'g',
  'mg',
  'l',
  'ml',
  'gb',
  'mb',
  'kb',
  'tb',
  'usd',
  'vnd',
  'vnđ',
  'đ',
  'đồng',
  'tệ',
  'lần',
  'giờ',
  'ngày',
  'cái',
  'chiếc',
  'người'
]);

const UNIT_RIGHT_TOKENS = new Set([
  'h',
  's',
  'min',
  'm',
  'cm',
  'l',
  'ml',
  'kg',
  'g',
  'ngày',
  'tuần',
  'tháng',
  'năm',
  'giờ',
  'phút',
  'giây',
  'cái',
  'chiếc',
  'người',
  'lần'
]);

/** Tiền tố đánh số mục ở đầu từng nghĩa (VD: "1. Vé", "2) Phiếu", "• Hóa đơn") */
const LEADING_ITEM_PREFIX_REGEX = /^(?:\d{1,2}\s*[.)]|[-•·])\s+/;

/** Nhận diện chữ cái đầu thường theo sau bởi chữ in hoa (camelCase: "iPhone", "eBay") */
const CAMEL_CASE_HEAD_REGEX = /^[\p{Ll}][\p{Lu}]/u;

/**
 * Kiểm tra ký tự tại vị trí `idx` có phải dấu phân cách nghĩa hợp lệ hay không
 * (đã loại trừ số học `1,000`, phân số `1/2` và cụm đơn vị đo `km/h`, `m/s`).
 *
 * @param {string} text
 * @param {number} idx
 * @returns {boolean}
 */
const isValidMeaningDelimiterAt = (text, idx) => {
  const ch = text[idx];
  if (!MEANING_DELIMITERS.has(ch)) return false;

  const prevChar = idx > 0 ? text[idx - 1] : '';
  const nextChar = idx + 1 < text.length ? text[idx + 1] : '';

  // Ca biên 3a: Bảo vệ dấu phẩy ngăn hàng nghìn hoặc thập phân giữa 2 chữ số (VD: "1,000 đồng")
  if (ch === ',' && /\d/.test(prevChar) && /\d/.test(nextChar)) {
    return false;
  }

  // Ca biên 3b: Bảo vệ phân số ("1/2", "3/4") và cụm đơn vị đo ("km/h", "m/s", "VNĐ/kg")
  if (ch === '/') {
    if (/\d/.test(prevChar) && /\d/.test(nextChar)) {
      return false;
    }

    if (prevChar && nextChar && !/\s/.test(prevChar) && !/\s/.test(nextChar)) {
      const leftSlice = text.slice(Math.max(0, idx - 12), idx);
      const rightSlice = text.slice(idx + 1, Math.min(text.length, idx + 13));
      const leftMatch = leftSlice.match(/([\p{L}]+)$/u);
      const rightMatch = rightSlice.match(/^([\p{L}]+)/u);

      if (leftMatch && rightMatch) {
        const leftToken = normalizeCompareKey(leftMatch[1]);
        const rightToken = normalizeCompareKey(rightMatch[1]);
        if (UNIT_LEFT_TOKENS.has(leftToken) && UNIT_RIGHT_TOKENS.has(rightToken)) {
          return false;
        }
      }
    }
  }

  return true;
};

/**
 * Làm sạch 1 mảnh nghĩa con sau khi tách (gom khoảng trắng thừa, bỏ tiền tố đánh số mục).
 *
 * @param {string} rawSegment
 * @returns {string}
 */
const cleanMeaningSegment = (rawSegment) => {
  let clean = String(rawSegment || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';

  const stripped = clean.replace(LEADING_ITEM_PREFIX_REGEX, '').trim();
  if (stripped) {
    clean = stripped;
  }
  return clean;
};

/**
 * Viết hoa chữ cái đầu tiên ở tầng hiển thị (chống lộ đáp án lệch hoa/thường như "vé" vs "Tàu hỏa"),
 * đồng thời bảo toàn tuyệt đối từ viết kiểu camelCase (VD: "iPhone", "eBay").
 *
 * @param {string} text
 * @returns {string}
 */
const capitalizeDisplayLeadingChar = (text) => {
  if (!text) return '';
  if (CAMEL_CASE_HEAD_REGEX.test(text)) {
    return text;
  }

  const chars = Array.from(text);
  if (chars.length === 0) return '';
  const first = chars[0];
  const upperFirst =
    typeof first.toLocaleUpperCase === 'function'
      ? first.toLocaleUpperCase('vi-VN')
      : first.toUpperCase();
  if (upperFirst === first) return text;

  chars[0] = upperFirst;
  return chars.join('');
};

// ============================================================================
// 2. SINGLE SOURCE OF TRUTH: TÁCH NGHĨA TỪ VỰNG (TỐI ĐA 2 NGHĨA)
// ============================================================================

/**
 * Tách cột `definition` Tiếng Việt thành danh sách nghĩa sạch (tối đa `maxMeanings = 2`
 * nghĩa chính hiển thị) xử lý trọn vẹn 7 ca biên ngôn ngữ Việt/CJK.
 *
 * @param {any} rawText
 * @param {number} [maxMeanings=2]
 * @param {{ capitalizeFirst?: boolean }} [options={}]
 * @returns {VocabMeaningParseResult}
 */
export const splitVocabMeanings = (rawText, maxMeanings = 2, options = {}) => {
  const input = String(rawText ?? '').trim();
  if (!input) {
    return {
      meanings: [],
      mainMeanings: [],
      extraMeanings: [],
      meaningCount: 0,
      shownCount: 0,
      mainText: '',
      subText: '',
      atomKeys: [],
      allAtomKeys: []
    };
  }

  const safeLimit = Math.max(1, Math.floor(Number(maxMeanings) || 2));
  const shouldCapitalize = Boolean(options?.capitalizeFirst);

  /** @type {string[]} */
  const rawSegments = [];
  let bracketDepth = 0;
  let segmentStart = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (OPEN_BRACKET_CHARS.has(ch)) {
      bracketDepth += 1;
      continue;
    }
    if (CLOSE_BRACKET_CHARS.has(ch)) {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (bracketDepth === 0 && isValidMeaningDelimiterAt(input, i)) {
      rawSegments.push(input.slice(segmentStart, i));
      segmentStart = i + 1;
    }
  }
  rawSegments.push(input.slice(segmentStart));

  // Khử trùng nghĩa con theo chuẩn Unicode NFC + lowercase (giữ nguyên thứ tự xuất hiện đầu tiên)
  /** @type {string[]} */
  const meanings = [];
  /** @type {string[]} */
  const allAtomKeys = [];
  /** @type {Set<string>} */
  const seenAtomSet = new Set();

  for (const seg of rawSegments) {
    const cleaned = cleanMeaningSegment(seg);
    if (!cleaned) continue;
    const atomKey = normalizeCompareKey(cleaned);
    if (!atomKey || seenAtomSet.has(atomKey)) continue;
    seenAtomSet.add(atomKey);
    meanings.push(cleaned);
    allAtomKeys.push(atomKey);
  }

  // Trường hợp biên chuỗi chỉ toàn dấu phân cách/ký tự lạ -> giữ nguyên input sạch
  if (meanings.length === 0) {
    const fallbackClean = input.replace(/\s+/g, ' ').trim();
    const fallbackKey = normalizeCompareKey(fallbackClean);
    if (fallbackClean && fallbackKey) {
      meanings.push(fallbackClean);
      allAtomKeys.push(fallbackKey);
    }
  }

  const mainMeanings = meanings.slice(0, safeLimit);
  const extraMeanings = meanings.slice(safeLimit);
  const atomKeys = allAtomKeys.slice(0, safeLimit);

  const joinedMain = mainMeanings.join(', ');
  const mainText = shouldCapitalize ? capitalizeDisplayLeadingChar(joinedMain) : joinedMain;
  const subText = extraMeanings.join(', ');

  return {
    meanings,
    mainMeanings,
    extraMeanings,
    meaningCount: meanings.length,
    shownCount: mainMeanings.length,
    mainText,
    subText,
    atomKeys,
    allAtomKeys
  };
};

// ============================================================================
// 3. TIỆN ÍCH CHẤM ĐIỂM ĐỘ DÀI MƯỢT & TRẠM GÁC MEANING-ATOM
// ============================================================================

/**
 * Đếm số từ/tiếng hiển thị trong chuỗi nghĩa (dùng kết hợp với số ký tự để chống lệch nhịp).
 *
 * @param {any} text
 * @returns {number}
 */
export const countDisplayWords = (text) => {
  const clean = String(text ?? '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
};

/**
 * Kiểm tra danh sách khóa nghĩa đơn (`atomKeys`) có giao nhau với tập bị chặn hay không.
 *
 * @param {string[]} keys
 * @param {Set<string>} blockedSet
 * @returns {boolean}
 */
export const hasAnyKeyInSet = (keys, blockedSet) => {
  if (!Array.isArray(keys) || keys.length === 0 || !blockedSet || blockedSet.size === 0) {
    return false;
  }
  for (const key of keys) {
    if (key && blockedSet.has(key)) return true;
  }
  return false;
};

/**
 * Tính điểm tương đồng độ dài mượt (Continuous Length & Word-Count Score) trên chuỗi `mainText`
 * đã rút gọn tối đa 2 nghĩa (tối đa `+3.5` điểm, phạt `-1.5` nếu lệch độ dài cực đoan).
 *
 * @param {string} correctMainText
 * @param {string} candidateMainText
 * @returns {number}
 */
export const computeSmoothLengthScore = (correctMainText, candidateMainText) => {
  const target = String(correctMainText || '').trim();
  const cand = String(candidateMainText || '').trim();
  if (!target || !cand) return 0;

  const lenTarget = target.length;
  const lenCand = cand.length;
  const diff = Math.abs(lenCand - lenTarget);
  const maxLen = Math.max(lenTarget, lenCand);
  const ratio = maxLen > 0 ? Math.min(lenTarget, lenCand) / maxLen : 0;

  let score = 0;
  if (diff <= 3 || ratio >= 0.82) {
    score = 3.0;
  } else if (diff <= 6 || ratio >= 0.68) {
    score = 2.0;
  } else if (diff <= 10 || ratio >= 0.52) {
    score = 1.0;
  } else if (diff > 18 && ratio < 0.4) {
    score = -1.5;
  }

  const wordDiff = Math.abs(countDisplayWords(target) - countDisplayWords(cand));
  if (wordDiff <= 1) {
    score += 0.5;
  }

  return score;
};