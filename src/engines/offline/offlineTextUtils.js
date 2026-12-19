// ============================================================================
// FILE: src/engines/offline/offlineTextUtils.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lá DAG)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:11 (GMT+7)
// NHIỆM VỤ: Mô-đun lá Pure JS (0 import, 0 React, 0 DOM, 0 Side-Effect) cung cấp
//           các hằng số biểu thức chính quy EN/ZH, chuẩn hóa Unicode NFC,
//           Multi-Select Array Armor (topic/level), thay thế từ an toàn chống lỗi
//           Regex, bảo toàn chữ hoa/thường tiếng Anh và chuẩn hóa từ loại (POS)
//           đa ngôn ngữ Anh/Việt/Trung dùng chung cho toàn cụm src/engines/offline/.
// ============================================================================

// ============================================================================
// 1. HẰNG SỐ BIỂU THỨC NGÔN NGỮ & NHÃN TỪ LOẠI
// ============================================================================

/** Nhận diện có chứa ít nhất 1 ký tự chữ Hán (CJK Unified Ideographs) */
export const HANZI_REGEX = /[\u4e00-\u9fff]/;

/** Nhận diện chuỗi thuần chữ Hán (không pha tạp chữ Latin, số hoặc dấu câu) */
export const PURE_HANZI_REGEX = /^[\u4e00-\u9fff]+$/;

/** Loại bỏ dấu câu / ký tự đặc biệt ở đầu và cuối từ (hỗ trợ Unicode đầy đủ) */
export const EDGE_PUNCT_REGEX = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Nhận diện ký tự chữ cái hoặc chữ số hợp lệ (hỗ trợ Unicode đầy đủ) */
export const VALID_CHAR_REGEX = /[\p{L}\p{N}]/u;

/** Nhãn hiển thị Tiếng Việt mặc định khi thẻ gốc chỉ ghi ký hiệu từ loại viết tắt */
/** @type {Record<string, string>} */
export const POS_DISPLAY_LABELS = {
  noun: 'Danh từ',
  verb: 'Động từ',
  adj: 'Tính từ',
  adv: 'Trạng từ',
  pron: 'Đại từ',
  prep: 'Giới từ',
  conj: 'Liên từ',
  measure: 'Lượng từ'
};

// ============================================================================
// 2. CHUẨN HÓA CHUỖI, NGÔN NGỮ & TẬP GIÁ TRỊ (UNICODE NFC + ARRAY ARMOR)
// ============================================================================

/**
 * Chuẩn hóa chuỗi để so sánh độc bản chuẩn xác (Unicode NFC + gom khoảng trắng + thường hóa).
 *
 * @param {any} str
 * @returns {string}
 */
export const normalizeCompareKey = (str) => {
  if (str === null || str === undefined) return '';
  const compact = String(str).trim().replace(/\s+/g, ' ');
  const normalized = typeof compact.normalize === 'function' ? compact.normalize('NFC') : compact;
  return normalized.toLowerCase();
};

/**
 * Làm sạch 1 từ/token (chỉ giữ chữ cái và chữ số Unicode, chuẩn hóa NFC + thường hóa).
 * Dùng chung cho `GameOfflineEngine._cleanWord` và các bộ tách token Scramble/Cloze.
 *
 * @param {any} word
 * @returns {string}
 */
export const cleanOfflineWord = (word) => {
  if (word === null || word === undefined || word === '') return '';
  const cleaned = String(word).replace(/[^\p{L}\p{N}]/gu, '');
  return normalizeCompareKey(cleaned);
};

/**
 * Thoát toàn bộ ký tự đặc biệt Regex để chống SyntaxError (VD: "C++", "$100", "(approx)").
 * Giữ phạm vi nội bộ (chỉ phục vụ `safeReplaceWord`) để đảm bảo 0 export thừa trên Knip.
 *
 * @param {string} str
 * @returns {string}
 */
const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Thay thế 1 từ trong câu Tiếng Anh an toàn (không crash với ký tự đặc biệt Regex).
 *
 * @param {string} sentence
 * @param {string} targetWord
 * @param {string} replacement
 * @returns {string}
 */
export const safeReplaceWord = (sentence, targetWord, replacement) => {
  if (!sentence || !targetWord) return sentence;
  const escaped = escapeRegex(targetWord);
  const startBoundary = /^\w/.test(targetWord) ? '\\b' : '';
  const endBoundary = /\w$/.test(targetWord) ? '\\b' : '';
  try {
    return sentence.replace(new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'i'), replacement);
  } catch {
    return sentence.replace(targetWord, replacement);
  }
};

/**
 * Nhận diện ngôn ngữ học an toàn (chỉ vận hành đúng 2 ngôn ngữ 'en' | 'zh', R06A = 0).
 *
 * @param {any} lang
 * @param {string} [sampleText='']
 * @returns {'en' | 'zh'}
 */
export const resolveSafeLang = (lang, sampleText = '') => {
  const cleanLang = String(lang || '').trim().toLowerCase();
  if (cleanLang === 'zh' || cleanLang === 'en') return cleanLang;
  if (HANZI_REGEX.test(String(sampleText || ''))) return 'zh';
  return 'en';
};

/**
 * Hợp nhất Array Armor: chuyển đổi trường đa trị (topic, level dạng String hoặc Array)
 * thành tập hợp `Set<string>` đã chuẩn hóa Unicode NFC.
 *
 * @param {any} value
 * @returns {Set<string>}
 */
export const extractTokenSet = (value) => {
  /** @type {Set<string>} */
  const set = new Set();
  if (Array.isArray(value)) {
    value.forEach((item) => {
      const key = normalizeCompareKey(item);
      if (key) set.add(key);
    });
  } else if (typeof value === 'string' && value.trim()) {
    value.split(/[,;|]/).forEach((part) => {
      const key = normalizeCompareKey(part);
      if (key) set.add(key);
    });
  }
  return set;
};

/**
 * Kiểm tra 2 tập giá trị (topic hoặc level) có ít nhất 1 phần tử giao nhau hay không.
 *
 * @param {Set<string>} originSet
 * @param {any} candidateValue
 * @returns {boolean}
 */
export const hasSetIntersection = (originSet, candidateValue) => {
  if (!originSet || originSet.size === 0 || !candidateValue) return false;
  const candSet = extractTokenSet(candidateValue);
  for (const token of candSet) {
    if (originSet.has(token)) return true;
  }
  return false;
};

/**
 * Bảo toàn kiểu chữ hoa/thường khi thay thế 1 từ trong câu Tiếng Anh
 * (ALL CAPS -> ALL CAPS, Title Case -> Title Case, còn lại giữ nguyên).
 *
 * @param {string} originalWord
 * @param {string} replacementWord
 * @returns {string}
 */
export const matchEnglishCasing = (originalWord, replacementWord) => {
  if (!originalWord || !replacementWord) return replacementWord;
  const isAllCaps =
    originalWord.length > 1 &&
    originalWord === originalWord.toUpperCase() &&
    /[A-Z]/.test(originalWord);
  if (isAllCaps) return replacementWord.toUpperCase();
  if (/^[A-Z]/.test(originalWord)) {
    return replacementWord.charAt(0).toUpperCase() + replacementWord.slice(1);
  }
  return replacementWord;
};

// ============================================================================
// 3. CHUẨN HÓA TỪ LOẠI (POS) ĐA NGÔN NGỮ ANH / VIỆT / TRUNG
// ============================================================================

/**
 * Chuẩn hóa từ loại (POS) hỗ trợ Anh / Việt / Trung, chống dính chuỗi con
 * ("adverb" != "verb", "pronoun" != "noun", "代名词" != "名词") và loại bỏ
 * thẻ đa từ loại (VD: "n/v", "adj, adv") để tránh sinh câu hỏi OddOneOut mơ hồ.
 *
 * @param {any} rawPos
 * @returns {string}
 */
export const normalizePartOfSpeech = (rawPos) => {
  const pos = normalizeCompareKey(rawPos);
  if (!pos) return '';

  /** @type {Set<string>} */
  const matched = new Set();

  // Xử lý riêng cụm '代名词' trước khi kiểm tra '名词' để không bị tính nhầm sang 'noun'
  const posForNounCheck = pos.replace(/代名词/g, '');

  // 1. Trạng từ / Phó từ (đặt tách biệt bằng ranh giới từ để không bị nuốt vào 'verb')
  if (
    pos.includes('trạng từ') ||
    pos.includes('phó từ') ||
    pos.includes('副词') ||
    /\badverb\b/.test(pos) ||
    /(?:^|[\s(,/;])adv\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('adv');
  }

  // 2. Đại từ (đặt tách biệt bằng ranh giới từ để không bị nuốt vào 'noun')
  if (
    pos.includes('đại từ') ||
    pos.includes('代词') ||
    pos.includes('代名词') ||
    /\bpronoun\b/.test(pos) ||
    /(?:^|[\s(,/;])pron\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('pron');
  }

  // 3. Danh từ
  if (
    posForNounCheck.includes('danh từ') ||
    posForNounCheck.includes('名词') ||
    /\bnoun\b/.test(posForNounCheck) ||
    /(?:^|[\s(,/;])n\.?(?:$|[\s),/;])/.test(posForNounCheck)
  ) {
    matched.add('noun');
  }

  // 4. Động từ
  if (
    pos.includes('động từ') ||
    pos.includes('动词') ||
    /\bverb\b/.test(pos) ||
    /(?:^|[\s(,/;])v[ti]?\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('verb');
  }

  // 5. Tính từ
  if (
    pos.includes('tính từ') ||
    pos.includes('形容词') ||
    /\badjective\b/.test(pos) ||
    /(?:^|[\s(,/;])adj\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('adj');
  }

  // 6. Giới từ
  if (
    pos.includes('giới từ') ||
    pos.includes('介词') ||
    /\bpreposition\b/.test(pos) ||
    /(?:^|[\s(,/;])prep\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('prep');
  }

  // 7. Liên từ
  if (
    pos.includes('liên từ') ||
    pos.includes('连词') ||
    /\bconjunction\b/.test(pos) ||
    /(?:^|[\s(,/;])conj\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('conj');
  }

  // 8. Lượng từ (đặc thù Tiếng Trung)
  if (
    pos.includes('lượng từ') ||
    pos.includes('量词') ||
    /\bmeasure\s*word\b/.test(pos) ||
    /\bclassifier\b/.test(pos) ||
    /(?:^|[\s(,/;])mw\.?(?:$|[\s),/;])/.test(pos)
  ) {
    matched.add('measure');
  }

  // Bỏ qua thẻ đa từ loại (VD: "n/v", "adj, adv") tránh sinh câu hỏi gây tranh cãi
  if (matched.size > 1) return '';
  if (matched.size === 1) return Array.from(matched)[0];

  // Nếu là nhãn từ loại tùy chỉnh đơn lẻ (không chứa dấu ngăn đa từ loại) thì giữ lại
  if (!/[,/;&]/.test(pos)) return pos;
  return '';
};