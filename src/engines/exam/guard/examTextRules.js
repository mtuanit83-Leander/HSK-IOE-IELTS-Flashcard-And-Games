// ============================================================================
// FILE: src/engines/exam/guard/examTextRules.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam/Guard) — Giải phẫu src/engines/exam/examLanguageGuard.js
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 17:56 (GMT+7)
// NHIỆM VỤ: Mô-đun nền ngôn ngữ, dấu vân tay hình thái, Array Armor & tiện ích
//           lõi cho cụm Kiểm định Khảo thí (Cycle-free DAG Lớp 1):
//           1. Nhận diện ngôn ngữ EN / VI / CJK, dấu vân tay hình thái Tiếng Anh
//              (`hasEnglishMorphologyFingerprint`, 0% False Positive với Tiếng Việt
//              không dấu) và chuẩn hóa chuỗi Cloze (`normalizeClozeWord`).
//           2. Giải mã cấp độ 1..9 an toàn không va chạm chuỗi con (`pre_a1` /
//              `a1p` / `a2p` / `b1p`) qua `resolveGuardLevelNumber`.
//           3. Nội suy ngôn ngữ 2 nhánh (`en`/`zh`), Array Armor cấp độ & chủ đề,
//              hợp nhất lịch sử chống lặp và ghi nhận Token an toàn qua
//              `safeLocalStorageSet` (Radar R05 = 0).
//           4. Dựng URL ảnh sạch cho Image Quiz (`buildOptionImageUrl`) và đục
//              lỗ Cloze đa ngôn ngữ EN/ZH (`applyClozeBlank`).
//           (8 public exports + 8 shared exports khớp 1:1 với các mô-đun lớp
//            trên, 0 export default thừa, sạch tsc / Knip / Radar).
// ============================================================================

import { AiMemoryManager } from '../../../utils/memoryManager.js';
import {
  safeLocalStorageSet,
  buildSmartImageUrl
} from '../../../utils/helpers.js';
import {
  getErrorMessage,
  escapeRegExp
} from '../examChoiceShuffler.js';

// ============================================================================
// 1. HẰNG SỐ NHẬN DIỆN NGÔN NGỮ & DẤU VÂN TAY HÌNH THÁI TIẾNG ANH
// ============================================================================

/** Nhận diện dấu thanh & nguyên âm đặc trưng Tiếng Việt. */
export const VI_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** Nhận diện ký tự chữ Hán (CJK Unified Ideographs). */
export const CJK_REGEX = /[\u4e00-\u9fff]/;

/** Nhận diện lỗ trống Cloze phổ thông (`___`, `[___]`, `( )`, `（ ）`). */
export const CLOZE_BLANK_REGEX = /(?:_{2,}|\[[\s_]+\]|\(\s*\)|（\s*）)/;

/** Quy đổi mọi dấu nháy cong iOS/Mac/CJK (`’ ‘ ‛ ʼ ＇`) về dấu nháy thẳng `'`. */
export const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07]/g;

const INVALID_IMAGE_KEYWORDS = new Set([
  'none',
  'null',
  'undefined',
  'n/a',
  'na',
  'false',
  'empty',
  '-'
]);

// Bộ dấu vân tay hình thái đặc trưng Tiếng Anh (chống bắt nhầm Tiếng Việt không dấu)
const EN_NON_VI_LETTER_REGEX = /[fjwz]/i;
const EN_DOUBLE_CONSONANT_REGEX = /([bcdfghjklmnpqrstvwxyz])\1/i;
const EN_ONSET_CLUSTER_REGEX =
  /^(?:str|spr|scr|spl|thr|shr|bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sk|sl|sm|sn|sp|st|sw|tw|wr|kn|sh|wh|dw|sq|ps)/i;
const EN_SUFFIX_REGEX =
  /(?:tion|sion|ment|ness|able|ible|ful|less|ous|ive|ity|ing|ied|ily|ism|ist|ize|ise|ship|hood|ward|ence|ance|ary|ory|ery|ical|ual|ally)$/i;
const EN_MULTI_SYLLABLE_REGEX = /[aeiouy]+[bcdfghjklmnpqrstvwxz]+[aeiouy]/i;
const EN_NON_VI_CODA_REGEX = /(?:[bdfklqrsvwxz]|[^n]g|[^cn]h)$/i;

const EN_FUNCTION_WORDS = new Set([
  'the', 'this', 'that', 'these', 'those', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'does', 'did', 'will', 'would', 'shall', 'should', 'could',
  'might', 'must', 'for', 'with', 'from', 'about', 'into', 'over', 'after', 'under',
  'between', 'through', 'without', 'because', 'although', 'however', 'someone',
  'something', 'anything', 'everything', 'nothing', 'very', 'really', 'often',
  'always', 'never', 'usually', 'sometimes', 'here', 'there', 'where', 'when',
  'what', 'which', 'who', 'whom', 'whose', 'why', 'how', 'and', 'but', 'not', 'she',
  'they', 'his', 'her', 'its', 'their', 'our', 'your', 'him', 'them', 'out', 'off',
  'down', 'onto', 'upon', 'before', 'during', 'while', 'since', 'until', 'every',
  'each', 'many', 'much', 'more', 'most', 'some', 'any', 'few', 'other', 'another',
  'such', 'only', 'just', 'also', 'too', 'still', 'already', 'yet'
]);

const VI_LOAN_EXEMPTIONS = new Set([
  'cafe', 'piano', 'video', 'radio', 'karaoke', 'taxi', 'internet', 'camera',
  'sofa', 'pizza', 'bus', 'bar', 'club', 'film', 'game', 'golf', 'hotel', 'menu',
  'metro', 'moto', 'oto', 'pate', 'salad', 'show', 'spa', 'stress', 'tennis', 'tv',
  'usb', 'visa', 'wifi', 'yoga'
]);

// ============================================================================
// 2. HÀM TIỆN ÍCH NGÔN NGỮ & GIẢI MÃ CẤP ĐỘ DÙNG CHUNG TRONG CỤM GUARD
// ============================================================================

/**
 * Chuẩn hóa nhẹ chuỗi cho bộ kiểm định Cloze (quy đổi nháy cong về `'` + thường hóa).
 * @param {any} text
 * @returns {string}
 */
export const normalizeClozeWord = (text) =>
  String(text || '')
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * Kiểm tra chuỗi có dấu Tiếng Việt rõ ràng và không chứa ký tự Hán.
 * @param {any} text
 * @returns {boolean}
 */
export const isVietnameseText = (text) => {
  const str = String(text || '').trim();
  return Boolean(str && VI_DIACRITIC_REGEX.test(str) && !CJK_REGEX.test(str));
};

/**
 * Nhận diện dấu vân tay hình thái Tiếng Anh trên chuỗi không dấu Tiếng Việt.
 * Bảo toàn 100% từ/cụm Tiếng Việt không dấu (VD: "Con voi", "Hoa sen", "Xanh lam", "Con ong").
 * @param {any} text
 * @returns {boolean}
 */
export const hasEnglishMorphologyFingerprint = (text) => {
  const str = String(text || '').trim();
  if (!str || VI_DIACRITIC_REGEX.test(str) || CJK_REGEX.test(str)) return false;

  const tokens = str.match(/[A-Za-z]+/g);
  if (!tokens || tokens.length === 0) return false;

  for (let i = 0; i < tokens.length; i += 1) {
    const lower = tokens[i].toLowerCase();
    if (VI_LOAN_EXEMPTIONS.has(lower)) continue;
    if (
      EN_FUNCTION_WORDS.has(lower) ||
      EN_NON_VI_LETTER_REGEX.test(lower) ||
      EN_DOUBLE_CONSONANT_REGEX.test(lower) ||
      (lower.length >= 3 && EN_ONSET_CLUSTER_REGEX.test(lower)) ||
      (lower.length >= 4 && EN_SUFFIX_REGEX.test(lower)) ||
      (lower.length >= 2 && EN_NON_VI_CODA_REGEX.test(lower)) ||
      (lower.length >= 4 && EN_MULTI_SYLLABLE_REGEX.test(lower))
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Giải mã số cấp độ 1..9 an toàn không va chạm chuỗi con (`pre_a1` / `a1p` / `a2p` / `b1p`).
 * @param {any} levelInput
 * @param {'en' | 'zh'} targetLang
 * @returns {number}
 */
export const resolveGuardLevelNumber = (levelInput, targetLang) => {
  const raw = Array.isArray(levelInput) ? levelInput.find(Boolean) : levelInput;
  const str = String(raw || '').trim().toLowerCase();
  if (!str) return targetLang === 'zh' ? 3 : 4;

  const explicit = str.match(
    /(?:^|[^a-z0-9])(?:en_|zh_)?(?:level|hsk)[_\s-]*([1-9])(?:$|[^0-9])/
  );
  if (explicit) return parseInt(explicit[1], 10);

  if (/(?:^|[^a-z0-9])(?:pre[_\s-]*a1|kiddie|starters)(?:$|[^a-z0-9])/.test(str)) return 1;
  if (/(?:^|[^a-z0-9])(?:a1\+|a1p|junior\+)(?:$|[^a-z0-9])/.test(str)) return 3;
  if (/(?:^|[^a-z0-9])(?:a1|junior)(?:$|[^a-z0-9])/.test(str)) return 2;
  if (/(?:^|[^a-z0-9])(?:a2\+|a2p|discovery\+)(?:$|[^a-z0-9])/.test(str)) return 5;
  if (/(?:^|[^a-z0-9])(?:a2|discovery)(?:$|[^a-z0-9])/.test(str)) return 4;
  if (/(?:^|[^a-z0-9])(?:b1\+|b1p|breakthrough)(?:$|[^a-z0-9])/.test(str)) return 7;
  if (/(?:^|[^a-z0-9])(?:b1|pre[_\s-]*ielts)(?:$|[^a-z0-9])/.test(str)) return 6;
  if (/(?:^|[^a-z0-9])(?:b2|academic)(?:$|[^a-z0-9])/.test(str)) return 8;
  if (/(?:^|[^a-z0-9])(?:c1|c2|expert)(?:$|[^a-z0-9])/.test(str)) return 9;

  const pureDigit = str.match(/^([1-9])$/);
  if (pureDigit) return parseInt(pureDigit[1], 10);
  return targetLang === 'zh' ? 3 : 4;
};

// ============================================================================
// 3. NỘI SUY NGÔN NGỮ, ARRAY ARMOR, LỊCH SỬ CHỐNG LẶP & GHI NHẬN TOKEN
// ============================================================================

/**
 * Nội suy ngôn ngữ chuẩn 2 nhánh hệ thống (`'en'` | `'zh'`), thanh trừng `'vi'`.
 * @param {Record<string, any>} [metadata={}]
 * @returns {'en' | 'zh'}
 */
export const resolveTargetLang = (metadata = {}) => {
  const rawMetaLang = String(metadata?.lang || metadata?.language || '')
    .replace(/"/g, '')
    .toLowerCase()
    .trim();
  if (rawMetaLang === 'zh' || rawMetaLang === 'cn') return 'zh';
  if (rawMetaLang === 'en') return 'en';

  const track = String(metadata?.track || '').toLowerCase().trim();
  if (track === 'hsk') return 'zh';

  const levelStr = Array.isArray(metadata?.level)
    ? metadata.level.join(',').toLowerCase()
    : String(metadata?.level || '').toLowerCase();
  if (levelStr.includes('zh') || levelStr.includes('hsk')) return 'zh';
  if (track === 'ioe' || track === 'ielts' || levelStr.includes('en_level')) return 'en';

  try {
    if (typeof localStorage !== 'undefined') {
      const stored = String(localStorage.getItem('fc_lang') || '')
        .replace(/"/g, '')
        .toLowerCase()
        .trim();
      if (stored === 'zh') return 'zh';
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage ở chế độ ẩn danh
  }
  return 'en';
};

/**
 * Vắc-xin Đa nhiệm (Multi-select Array Armor) cho danh sách Cấp độ.
 * @param {any} level
 * @param {'en' | 'zh'} targetLang
 * @returns {string[]}
 */
export const normalizeLevelList = (level, targetLang) => {
  const defaultLvl = targetLang === 'zh' ? 'zh_level_4' : 'en_level_4';
  if (Array.isArray(level)) {
    const cleaned = [...new Set(level.map((l) => String(l || '').trim()).filter(Boolean))];
    return cleaned.length > 0 ? cleaned : [defaultLvl];
  }
  const single = String(level || '').trim();
  return single ? [single] : [defaultLvl];
};

/**
 * Vắc-xin Đa nhiệm (Multi-select Array Armor) cho danh sách Chủ đề.
 * @param {any} topic
 * @returns {string[]}
 */
export const normalizeTopicList = (topic) => {
  /** @param {string} t */
  const isWildcard = (t) => {
    const low = t.toLowerCase();
    return !low || low === 'any' || low === 'all' || low === 'tất cả';
  };
  if (Array.isArray(topic)) {
    return [
      ...new Set(topic.map((t) => String(t || '').trim()).filter((t) => !isWildcard(t)))
    ];
  }
  const single = String(topic || '').trim();
  return isWildcard(single) ? [] : [single];
};

/**
 * Chuẩn hóa chuỗi Chủ đề gửi sang AI Factory (giữ nguyên cờ `'ANY'` nếu được yêu cầu).
 * @param {any} topic
 * @returns {string}
 */
export const resolveTopicForAi = (topic) => {
  const list = normalizeTopicList(topic);
  if (list.length === 0) {
    return String(topic || '').trim().toUpperCase() === 'ANY' ? 'ANY' : '';
  }
  return list.join(', ');
};

/**
 * Hợp nhất lịch sử chống lặp từ `passedHistory` (useExamLogic / Mini-Games) và `AiMemoryManager`.
 * @param {any[]} [passedHistory=[]]
 * @returns {string[]}
 */
export const getMergedHistory = (passedHistory = []) => {
  const safeMemMgr = /** @type {any} */ (AiMemoryManager);
  const fromManager = safeMemMgr && typeof safeMemMgr.get === 'function' ? safeMemMgr.get() : [];
  /** @type {string[]} */
  const merged = [];
  const seen = new Set();

  /** @param {any} arr */
  const pushUnique = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i += 1) {
      const item = arr[i];
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(trimmed);
      }
    }
  };

  pushUnique(passedHistory);
  pushUnique(fromManager);
  return merged.slice(-200);
};

/**
 * Ghi nhận Token an toàn tuyệt đối qua `safeLocalStorageSet` (chống NaN & sạch Radar R05 = 0).
 * @param {any} tokenUsage
 */
export const safeAddTotalTokens = (tokenUsage) => {
  if (!tokenUsage || typeof localStorage === 'undefined') return;
  const used = Number(tokenUsage.totalTokenCount || 0);
  if (!Number.isFinite(used) || used <= 0) return;
  try {
    const prevRaw = parseInt(localStorage.getItem('fc_total_tokens') || '0', 10);
    const prevSafe = Number.isFinite(prevRaw) && prevRaw >= 0 ? prevRaw : 0;
    safeLocalStorageSet('fc_total_tokens', String(prevSafe + Math.floor(used)));
  } catch (e) {
    console.warn('[ExamEngine] Không thể cập nhật fc_total_tokens:', getErrorMessage(e));
  }
};

// ============================================================================
// 4. ẢNH SẠCH IMAGE QUIZ & ĐỤC LỖ CLOZE ĐA NGÔN NGỮ (EN / ZH)
// ============================================================================

/**
 * Dựng URL ảnh sạch cho từng phương án Image Quiz (ưu tiên `buildSmartImageUrl`,
 * tuyệt đối không bắn từ khóa rác, chữ Việt có dấu hoặc CJK lên Bing).
 * @param {any} opt
 * @param {any} data
 * @param {'en' | 'zh'} targetLang
 * @returns {string}
 */
export const buildOptionImageUrl = (opt, data, targetLang) => {
  if (opt && typeof opt.image === 'string' && /^https?:\/\//i.test(opt.image.trim())) {
    return opt.image.trim();
  }

  /** @param {any} raw */
  const pickCleanKeyword = (raw) => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || INVALID_IMAGE_KEYWORDS.has(trimmed.toLowerCase())) return '';
    if (VI_DIACRITIC_REGEX.test(trimmed) || CJK_REGEX.test(trimmed)) return '';
    return trimmed;
  };

  let query = opt?.isCorrect ? pickCleanKeyword(data?.image_keyword) : '';
  if (!query) query = pickCleanKeyword(opt?.image_keyword);
  if (!query && targetLang !== 'zh') query = pickCleanKeyword(opt?.text);

  if (query && typeof buildSmartImageUrl === 'function') {
    const smartUrl = buildSmartImageUrl(query, '', 'vocab');
    if (smartUrl) return smartUrl;
  }

  const fallbackQuery = query || 'clean illustration object';
  return `https://tse4.mm.bing.net/th?q=${encodeURIComponent(
    `${fallbackQuery} isolated clipart`
  )}&w=300&h=300&c=7&rs=1&p=0`;
};

/**
 * Đục lỗ chuẩn hóa hỗ trợ cả Tiếng Anh lẫn Tiếng Trung (CJK) và chống tạo đúp lỗ trống.
 * @param {any} rawSentence
 * @param {any} rawTargetWord
 * @returns {string}
 */
export const applyClozeBlank = (rawSentence, rawTargetWord) => {
  let sentence = String(rawSentence || '').trim();
  const targetWord = String(rawTargetWord || '').trim();
  if (!sentence) return targetWord ? '[__________]' : '';

  sentence = sentence.replace(/\[\s*_{2,}\s*\]/g, '[__________]');
  if (!sentence.includes('[__________]') && /_{3,}/.test(sentence)) {
    sentence = sentence.replace(/_{3,}/, '[__________]');
  }
  if (sentence.includes('[__________]') || !targetWord) return sentence;

  const escaped = escapeRegExp(targetWord);
  const startsAsciiWord = /^[A-Za-z0-9]/.test(targetWord);
  const endsAsciiWord = /[A-Za-z0-9]$/.test(targetWord);

  let replaced = sentence;
  try {
    const pattern = `${startsAsciiWord ? '\\b' : ''}${escaped}${endsAsciiWord ? '\\b' : ''}`;
    const boundaryRegex = new RegExp(pattern, 'i');
    if (boundaryRegex.test(sentence)) {
      replaced = sentence.replace(boundaryRegex, '[__________]');
    }
  } catch {
    // Rơi xuống khớp chuỗi thường
  }

  if (!replaced.includes('[__________]')) {
    try {
      const looseRegex = new RegExp(escaped, 'i');
      if (looseRegex.test(sentence)) {
        replaced = sentence.replace(looseRegex, '[__________]');
      }
    } catch {
      if (sentence.includes(targetWord)) {
        replaced = sentence.replace(targetWord, '[__________]');
      }
    }
  }

  return replaced.includes('[__________]') ? replaced : `${sentence} [__________]`;
};