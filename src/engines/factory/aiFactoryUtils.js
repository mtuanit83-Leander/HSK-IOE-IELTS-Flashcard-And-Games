// ============================================================================
// FILE: src/engines/factory/aiFactoryUtils.js
// NGUỒN GỐC: Tầng 3 (Engines/Factory) — Giải phẫu & Nâng cấp src/engines/aiFactory.js
// PHIÊN BẢN: Ver 1.3
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 13:09 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích lõi cho cụm Nhà máy AI (`src/engines/factory/*`):
//           1. Chuẩn hóa ngôn ngữ (`en`/`zh`), quy đổi cấp độ CEFR/HSK đa chọn,
//              tính ngưỡng từ loại động (`10%`/`20%`) và Array Armor chủ đề.
//           2. Tính timeout động khớp chuỗi timeout vật lý `geminiApi <= aiFactory`
//              và ghi nhận `fc_total_tokens` an toàn qua `safeLocalStorageSet` (R05 = 0).
//           3. Ma trận Chuyển hóa Thị giác EN/ZH, lọc từ khóa ảnh rác/chữ Hán,
//              dựng URL ảnh sạch qua `buildSmartImageUrl`.
//           4. Bảo toàn 100% `buildHistoryPrompt` (Ver 1.2: giữ dấu `'`, khử
//              trùng toàn cục, lọc mảnh chức năng, trần `20` mục gần nhất).
//           5. Nâng cấp Ver 1.3 (Phase 1 — Lượt 3/6): Bổ sung named export
//              `buildScopedAvoidancePrompt({ recentExamples, overusedEntities,
//              lang, isCocoon })` bơm tối đa `12` ví dụ gần nhất đúng chuyên đề
//              và tối đa `8` thực thể đang bão hòa, bảo toàn dấu nháy đơn `'`,
//              cô lập tuyệt đối đường ống ngôn ngữ EN / ZH (`R06A = 0`).
//           - Tổng 12 named exports, 0 export default thừa (`Knip = 0`, `tsc = 0`).
// ============================================================================

import {
  safeJsonParse,
  safeLocalStorageSet,
  buildSmartImageUrl
} from '../../utils/helpers.js';
import { ExamProfiles } from '../examProfiles.js';

/** @type {any} */
const SafeExamProfiles = ExamProfiles;

// ============================================================================
// 1. HẰNG SỐ CẤP ĐỘ CEFR / HSK (ĐỒNG BỘ 1:1), ẢNH & BỘ LỌC LỊCH SỬ CHỐNG LẶP
// ============================================================================

/** @type {Record<string, string>} */
const DEFAULT_CEFR_MAP = {
  en_level_1: 'Pre-A1 (Kiddie / Lớp 1-2)',
  en_level_2: 'A1 (Junior / Lớp 3-4)',
  en_level_3: 'A1+ (Junior+ / Lớp 5)',
  en_level_4: 'A2 (Discovery / Lớp 6-7)',
  en_level_5: 'A2+ (Discovery+ / Lớp 8-9)',
  en_level_6: 'B1 (Pre-IELTS / Lớp 10 - IELTS 4.0)',
  en_level_7: 'B1+ (Breakthrough / Lớp 11-12 - IELTS 5.0)',
  en_level_8: 'B2 (Academic / IELTS 5.5-6.5)',
  en_level_9: 'C1-C2 (Expert / IELTS 7.0+)',
  zh_level_1: 'HSK 1 (A1 - Beginner)',
  zh_level_2: 'HSK 2 (A2 - Elementary)',
  zh_level_3: 'HSK 3 (B1 - Intermediate)',
  zh_level_4: 'HSK 4 (B2 - Upper-Intermediate)',
  zh_level_5: 'HSK 5 (C1 - Advanced)',
  zh_level_6: 'HSK 6 (C2 - Proficiency)',
  zh_level_7: 'HSK 7 (Expert/Academic)',
  zh_level_8: 'HSK 8 (Mastery/Academic)',
  zh_level_9: 'HSK 9 (Native-like/Academic)',
  level_1_kiddie: 'Pre-A1 (Kiddie / Lớp 1-2)',
  level_2_junior_basic: 'A1 (Junior / Lớp 3-4)',
  level_3_junior_advanced: 'A1+ (Junior+ / Lớp 5)',
  level_4_discovery_basic: 'A2 (Discovery / Lớp 6-7)',
  level_5_discovery_advanced: 'A2+ (Discovery+ / Lớp 8-9)',
  level_6_pre_ielts: 'B1 (Pre-IELTS / Lớp 10 - IELTS 4.0)',
  level_7_breakthrough: 'B1+ (Breakthrough / Lớp 11-12 - IELTS 5.0)',
  level_8_academic: 'B2 (Academic / IELTS 5.5-6.5)',
  level_9_expert: 'C1-C2 (Expert / IELTS 7.0+)'
};

export const IMAGE_KEYWORD_SCHEMA_DESC =
  'A concrete 3 to 6 word ENGLISH visual scene description for clean illustration search (NO Chinese characters, NO Vietnamese, NO URLs, NO single abstract word).';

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

const ADVANCED_LEVEL_KEYWORDS = [
  'level_5',
  'level_6',
  'level_7',
  'level_8',
  'level_9',
  'hsk5',
  'hsk6',
  'hsk7',
  'hsk8',
  'hsk9',
  'hsk 5',
  'hsk 6',
  'hsk 7',
  'hsk 8',
  'hsk 9',
  'c1',
  'c2'
];

const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07]/g;
const CJK_REGEX = /[\u4e00-\u9fff]/;
const MAX_HISTORY_SCAN = 100;
const MAX_HISTORY_ITEMS = 20;
const MAX_SCOPED_HISTORY = 12;
const MAX_OVERUSED_ENTITIES = 8;
const MAX_EN_KEYWORDS = 6;
const MAX_EN_COCOON_KEYWORDS = 10;
const MAX_CJK_CHARS = 28;
const MAX_CJK_COCOON_CHARS = 36;

// Từ chức năng được lược bỏ khi nén câu dài > 30 ký tự và dựng chữ ký khử trùng `dedupSig`
// (giữ nguyên đại từ nhân xưng he/she/they/we/you để phân biệt các câu khác chủ ngữ)
const HISTORY_STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'is',
  'am',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'in',
  'on',
  'at',
  'to',
  'of',
  'by',
  'as',
  'for',
  'my',
  'that',
  'this',
  'these',
  'those',
  'have',
  'has',
  'had',
  'what',
  'when',
  'where',
  'who',
  'whom',
  'whose',
  'how',
  'why',
  'then',
  'there',
  'their',
  'them',
  'with',
  'from',
  'about',
  'into',
  'onto',
  'upon'
]);

// Tập từ chức năng, cụm ngắn & mảnh vỡ phủ định không được phép đứng độc lập (1-2 từ)
// trong HISTORY để tránh khóa nhầm chuyên đề ngữ pháp đang hỏi (VD: over there, is, are, aren)
const HISTORY_NOISE_WORDS = new Set([
  ...HISTORY_STOP_WORDS,
  'here',
  'over',
  'under',
  'near',
  'next',
  'some',
  'any',
  'more',
  'most',
  'very',
  'much',
  'many',
  'also',
  'too',
  'just',
  'only',
  'still',
  'already',
  'yet',
  'now',
  'not',
  'no',
  'yes',
  'well',
  'before',
  'after',
  'than',
  'can',
  'will',
  'may',
  'might',
  'must',
  'shall',
  'should',
  'would',
  'could',
  'do',
  'does',
  'did',
  'they',
  'he',
  'she',
  'we',
  'you',
  'it',
  'i',
  'me',
  'him',
  'her',
  'us',
  'his',
  'our',
  'your',
  'its',
  'but',
  'or',
  'so',
  'if',
  // Mảnh rác cắt cụt từ bản cũ (localStorage legacy)
  'aren',
  'don',
  'isn',
  'wasn',
  'weren',
  'hasn',
  'haven',
  'hadn',
  'doesn',
  'didn',
  'couldn',
  'wouldn',
  'shouldn',
  'mustn',
  'shan',
  'ain',
  // Viết tắt phủ định / rút gọn không dấu & có dấu
  'isnt',
  'arent',
  'dont',
  'doesnt',
  'didnt',
  'cant',
  'wont',
  'wasnt',
  'werent',
  'hasnt',
  'havent',
  'hadnt',
  'couldnt',
  'wouldnt',
  'shouldnt',
  'mustnt',
  'im',
  'ive',
  'ill',
  'id',
  'youre',
  'hes',
  'shes',
  'theyre',
  "isn't",
  "aren't",
  "don't",
  "doesn't",
  "didn't",
  "can't",
  'cannot',
  "won't",
  "wasn't",
  "weren't",
  "hasn't",
  "haven't",
  "hadn't",
  "couldn't",
  "wouldn't",
  "shouldn't",
  "mustn't",
  "i'm",
  "i've",
  "i'll",
  "i'd",
  "you're",
  "he's",
  "she's",
  "it's",
  "we're",
  "they're"
]);

// Hư từ / trợ từ chữ Hán 1 ký tự không được đưa độc lập vào HISTORY
const CJK_NOISE_CHARS = new Set([
  '的', '得', '地', '了', '着', '过', '吗', '呢', '吧', '啊', '呀', '嘛',
  '是', '有', '在', '不', '没', '别', '很', '太', '也', '都', '就', '才',
  '和', '跟', '与', '把', '被', '让', '叫', '给', '对', '从', '向', '往',
  '到', '之', '而', '于', '以', '其', '所', '者', '乃', '亦', '矣'
]);

// ============================================================================
// 2. CHUẨN HÓA NGÔN NGỮ, CẤP ĐỘ, CHỦ ĐỀ (ARRAY ARMOR) & TIMEOUT / TOKEN
// ============================================================================

/**
 * Trích xuất thông điệp lỗi an toàn từ giá trị unknown.
 * @param {any} err
 * @returns {string}
 */
const getErrorMessage = (err) => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || String(err);
  if (typeof err === 'object' && typeof err.message === 'string') return err.message;
  return String(err);
};

/**
 * Chuẩn hóa ngôn ngữ học chỉ về `'en'` hoặc `'zh'` (Cách ly tuyệt đối `'vi'`).
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
export const normalizeForgeLang = (lang) => {
  const clean = String(lang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  return clean === 'zh' || clean === 'cn' ? 'zh' : 'en';
};

/**
 * Quy đổi mã cấp độ đơn hoặc mảng Multi-select sang nhãn CEFR / HSK 3.0 tương đương.
 * @param {any} level
 * @param {'en' | 'zh'} [lang='en']
 * @returns {string}
 */
export const resolveCefrLevel = (level, lang = 'en') => {
  const fallbackLabel =
    lang === 'zh' ? 'HSK 3 (B1 - Intermediate)' : 'A2 (Discovery / Lớp 6-7)';

  /** @param {any} lvlKey */
  const resolveSingle = (lvlKey) => {
    const keyStr = String(lvlKey || '').trim();
    if (!keyStr) return fallbackLabel;

    if (
      SafeExamProfiles &&
      typeof SafeExamProfiles.getCefrLevel === 'function'
    ) {
      const fromProfile = SafeExamProfiles.getCefrLevel(keyStr);
      if (fromProfile) return String(fromProfile);
    }

    if (DEFAULT_CEFR_MAP[keyStr]) return DEFAULT_CEFR_MAP[keyStr];
    const lowerKey = keyStr.toLowerCase();
    if (DEFAULT_CEFR_MAP[lowerKey]) return DEFAULT_CEFR_MAP[lowerKey];

    return lowerKey.includes('zh') || lowerKey.includes('hsk')
      ? 'HSK 3 (B1 - Intermediate)'
      : fallbackLabel;
  };

  if (Array.isArray(level) && level.length > 0) {
    const mapped = [
      ...new Set(
        level
          .map((lvl) => resolveSingle(lvl))
          .filter((val) => typeof val === 'string' && val.trim().length > 0)
      )
    ];
    return mapped.length > 0 ? mapped.join(' / ') : fallbackLabel;
  }
  return resolveSingle(level);
};

/**
 * Tính Ngưỡng Từ loại Động cho đủ 9 cấp độ (`en_level_1..9` & `zh_level_1..9`).
 * @param {any} level
 * @returns {'10%' | '20%'}
 */
export const resolvePosThreshold = (level) => {
  const levelCheckStr = Array.isArray(level)
    ? level.join(',').toLowerCase()
    : String(level || '').toLowerCase();
  if (!levelCheckStr) return '20%';
  const isAdvancedLevel = ADVANCED_LEVEL_KEYWORDS.some((kw) =>
    levelCheckStr.includes(kw)
  );
  return isAdvancedLevel ? '10%' : '20%';
};

/**
 * Đọc động Timeout khớp biên vật lý (`geminiApi` = `outer - 2.5s` <= `aiFactory` = `loadingTime + 3s`).
 * @param {number} [defaultMs=25000]
 * @param {number} [extraMs=0]
 * @returns {number}
 */
export const resolveDynamicTimeout = (defaultMs = 25000, extraMs = 0) => {
  const safeExtra = Math.max(0, Number(extraMs) || 0);
  try {
    const aiCfg = safeJsonParse('fc_ai_config', null);
    const loadingSec = parseInt(String(aiCfg?.loadingTime ?? ''), 10);
    if (!Number.isNaN(loadingSec) && loadingSec > 0) {
      return Math.max(10000, loadingSec * 1000 + 3000 + safeExtra);
    }
  } catch {
    // Bỏ qua lỗi đọc cấu hình
  }
  return Math.max(10000, (Number(defaultMs) || 25000) + safeExtra);
};

/**
 * Ghi nhận Token an toàn tuyệt đối (chống QuotaExceededError & NaN) qua `safeLocalStorageSet`.
 * @param {any} tokenMetadata
 */
export const safeAddTotalTokens = (tokenMetadata) => {
  if (!tokenMetadata || typeof localStorage === 'undefined') return;
  const used = Number(tokenMetadata.totalTokenCount || 0);
  if (!Number.isFinite(used) || used <= 0) return;
  try {
    const prevRaw = parseInt(localStorage.getItem('fc_total_tokens') || '0', 10);
    const prevSafe = Number.isFinite(prevRaw) && prevRaw >= 0 ? prevRaw : 0;
    safeLocalStorageSet('fc_total_tokens', String(prevSafe + used));
  } catch (e) {
    console.warn(
      '[AiFactoryEngine] Không thể cập nhật fc_total_tokens:',
      getErrorMessage(e)
    );
  }
};

/**
 * Chuẩn hóa chủ đề hỗ trợ Multi-select Array Armor (lọc bỏ `'any'`, `'all'`, `'tất cả'`).
 * @param {any} topic
 * @returns {string}
 */
export const normalizeTopicInput = (topic) => {
  /** @param {any} val */
  const isWildcard = (val) => {
    const low = String(val || '').trim().toLowerCase();
    return !low || low === 'any' || low === 'all' || low === 'tất cả';
  };
  if (Array.isArray(topic)) {
    const cleaned = [
      ...new Set(
        topic
          .map((t) => String(t || '').trim())
          .filter((t) => !isWildcard(t))
      )
    ];
    return cleaned.join(', ');
  }
  const single = String(topic || '').trim();
  return isWildcard(single) ? '' : single;
};

// ============================================================================
// 3. MA TRẬN CHUYỂN HÓA THỊ GIÁC EN/ZH & DỰNG ẢNH SẠCH
// ============================================================================

/**
 * Dựng chỉ dẫn Ma trận Chuyển hóa Thị giác tách nhánh theo ngôn ngữ (`en` vs `zh`) và chế độ.
 * @param {'en' | 'zh'} lang
 * @param {string} [dataMode='vocab']
 * @returns {string}
 */
export const buildVisualImageRule = (lang, dataMode = 'vocab') => {
  if (dataMode === 'sentence') {
    return (
      `QUY TẮC ẢNH MINH HỌA ('image_keyword'): Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 khung cảnh/hành động hữu hình minh họa cho câu văn ` +
      `(VD: "student studying books at wooden desk"). TUYỆT ĐỐI CẤM xuất chữ Hán, Pinyin, tiếng Việt, URL hoặc chuỗi "none"/"null".\n`
    );
  }

  if (lang === 'zh') {
    return (
      `QUY TẮC ẢNH MINH HỌA ('image_keyword'): Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 KHUNG CẢNH HOẶC VẬT THỂ HỮU HÌNH (concrete visual scene) minh họa trực tiếp cho nghĩa chính của từ Tiếng Trung.\n` +
      `  1. TUYỆT ĐỐI CẤM xuất chữ Hán, Pinyin, tiếng Việt, URL, chuỗi "none"/"null", hoặc 1 từ đơn trừu tượng.\n` +
      `  2. CHUYỂN HÓA THỊ GIÁC THEO TỪ LOẠI TIẾNG TRUNG:\n` +
      `     • Danh từ cụ thể: [Đặc tính] + [Vật thể/Sinh vật chính] + [Bối cảnh sạch] (VD: 苹果 -> "fresh red apple on white plate").\n` +
      `     • Danh từ trừu tượng: Chuyển thành biểu tượng hoặc hiện trường thực tế đại diện (VD: 压力 -> "tired office worker holding head at desk").\n` +
      `     • Động từ / Động từ ly hợp (离合词): [Chủ thể người rõ ràng] + [Hành động có tư thế nhìn thấy được] (VD: 散步 -> "couple walking peacefully in green park").\n` +
      `     • Tính từ / Trạng từ: [Nhân vật có biểu cảm rõ] HOẶC [Vật thể mang đặc tính điển hình] (VD: 脆弱 -> "cracked glass vase on wooden table").\n` +
      `     • Lượng từ (量词) & Hư từ: BẮT BUỘC ghép vào 1-2 vật thể đại diện điển hình nhất (VD: 条 -> "long winding river and swimming fish"; 双 -> "pair of red sneakers and wooden chopsticks").\n` +
      `     • Thành ngữ (成语): Vẽ hình tượng nghĩa đen tạo hình hoặc tình huống hành vi thực tế (VD: 井底之蛙 -> "green frog sitting inside deep stone well").\n`
    );
  }

  return (
    `QUY TẮC ẢNH MINH HỌA ('image_keyword'): Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 KHUNG CẢNH HOẶC VẬT THỂ HỮU HÌNH (concrete visual scene) minh họa trực tiếp cho nghĩa chính của từ Tiếng Anh.\n` +
    `  1. TUYỆT ĐỐI CẤM xuất tiếng Việt, URL, ký tự đặc biệt, chuỗi "none"/"null", hoặc chỉ lặp lại 1 từ đơn trừu tượng.\n` +
    `  2. CHUYỂN HÓA THỊ GIÁC THEO TỪ LOẠI TIẾNG ANH:\n` +
    `     • Concrete Noun: [Color/Feature] + [Main Object] + [Clean Setting] (e.g., apple -> "fresh red apple on white plate").\n` +
    `     • Abstract Noun: Visual metaphor or concrete real-world scene (e.g., inflation -> "shopping cart with rising price tags").\n` +
    `     • Verb / Phrasal Verb: [Clear Subject] + [Visible Gesture/Action] (e.g., negotiate -> "two business people shaking hands across table").\n` +
    `     • Adjective / Adverb: [Expressive Person] OR [Iconic Object showing trait] (e.g., fragile -> "cracked glass vase on wooden table").\n` +
    `     • Preposition / Function Word: Spatial diagram with simple objects (e.g., between -> "red ball sitting between two blue boxes").\n` +
    `     • Idiom: Concrete visual scene representing the meaning (e.g., break the ice -> "friendly coworkers smiling shaking hands at party").\n`
  );
};

/**
 * Lọc từ khóa ảnh rác (`"none"`, `"null"`, `"n/a"`) và chặn ký tự chữ Hán.
 * @param {any} raw
 * @returns {string}
 */
const sanitizeImageKeyword = (raw) => {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || INVALID_IMAGE_KEYWORDS.has(trimmed.toLowerCase())) return '';
  if (/[\u4e00-\u9fa5]/.test(trimmed)) return '';
  return trimmed;
};

/**
 * Dựng URL ảnh sạch qua `buildSmartImageUrl`, không lưu từ khóa rác và không fallback chữ Hán.
 * @param {any} rawKeyword
 * @param {any} fallbackTerm
 * @param {'en' | 'zh'} lang
 * @param {string} [dataMode='vocab']
 * @returns {{ image_keyword: string, image: string }}
 */
export const buildSafeFactoryImage = (
  rawKeyword,
  fallbackTerm,
  lang,
  dataMode = 'vocab'
) => {
  const cleanKeyword = sanitizeImageKeyword(rawKeyword);
  const safeFallback =
    lang === 'zh' || dataMode === 'sentence'
      ? ''
      : sanitizeImageKeyword(fallbackTerm);
  const effectiveKeyword = cleanKeyword || safeFallback;
  const imageUrl = effectiveKeyword
    ? buildSmartImageUrl(effectiveKeyword, '', dataMode)
    : '';
  return {
    image_keyword: imageUrl ? effectiveKeyword : '',
    image: imageUrl || ''
  };
};

// ============================================================================
// 4. LỊCH SỬ CHỐNG LẶP TOÀN CỤC & THEO CHUYÊN ĐỀ (SCOPED AVOIDANCE)
// ============================================================================

/**
 * Làm sạch 1 token ngoại ngữ: bỏ dấu nháy đơn bao ngoài (`'word'` -> `word`)
 * nhưng giữ nguyên dấu nháy nội tại (`aren't`, `don't`, `Tom's`) và sở hữu cách số nhiều (`parents'`).
 *
 * @param {string} rawToken
 * @returns {string}
 */
const sanitizeHistoryToken = (rawToken) => {
  const raw = String(rawToken || '');
  if (!raw) return '';
  const hadLeadingQuote = raw.startsWith("'");
  let tok = raw.replace(/^'+/, '');
  if (!tok) return '';
  if (hadLeadingQuote || !/^[a-z]+s'$/i.test(tok)) {
    tok = tok.replace(/'+$/, '');
  } else {
    tok = tok.replace(/'{2,}$/, "'");
  }
  return tok;
};

/**
 * Tách mảng token chữ thường giữ nguyên dấu nháy đơn nội tại (chống cắt `aren't` -> `aren`).
 *
 * @param {string} rawText
 * @returns {string[]}
 */
const extractCleanTokens = (rawText) =>
  rawText
    .toLowerCase()
    .replace(/[^\p{L}\p{N}']/gu, ' ')
    .split(/\s+/)
    .map(sanitizeHistoryToken)
    .filter(Boolean);

/**
 * Kiểm tra 1 mục lịch sử có phải là từ chức năng, mảnh cắt phủ định hay cụm quá ngắn
 * dễ gây khóa nhầm chuyên đề ngữ pháp đang kiểm tra hay không.
 *
 * @param {string} rawText
 * @param {string[]} tokens
 * @param {boolean} isCjk
 * @returns {boolean}
 */
const isNoiseHistoryEntry = (rawText, tokens, isCjk) => {
  if (!rawText) return true;

  if (isCjk) {
    const cleanCjk = rawText.replace(/[^\u4e00-\u9fff]/g, '');
    if (cleanCjk.length <= 1) {
      return !cleanCjk || CJK_NOISE_CHARS.has(cleanCjk);
    }
    return false;
  }

  if (tokens.length === 0) return true;

  if (tokens.length === 1) {
    const single = tokens[0];
    if (single.length < 3) return true;
    return HISTORY_NOISE_WORDS.has(single);
  }

  // Cụm ngắn 2 từ gồm toàn từ chức năng / chỉ định (VD: "over there", "in here", "are there")
  if (tokens.length === 2 && tokens.every((tok) => HISTORY_NOISE_WORDS.has(tok))) {
    return true;
  }

  return false;
};

/**
 * Dựng chuỗi hiển thị sạch (bảo toàn dấu `'`) và chữ ký khử trùng toàn cục (`dedupSig`)
 * để gộp trọn bản thô lẫn bản `examMemory` đã tước dấu nháy.
 *
 * @param {string} rawText
 * @param {string[]} tokens
 * @param {boolean} isCjk
 * @param {{ isCocoon?: boolean }} [opts={}]
 * @returns {{ display: string, dedupSig: string, sigTokenCount: number, isCjk: boolean, hasApostrophe: boolean }}
 */
const buildHistoryEntry = (rawText, tokens, isCjk, opts = {}) => {
  const isCocoon = Boolean(opts.isCocoon);

  if (isCjk) {
    const cleanCjk = rawText.replace(/[^\p{L}\p{N}]/gu, '');
    const maxLen = isCocoon ? MAX_CJK_COCOON_CHARS : MAX_CJK_CHARS;
    const display =
      rawText.length > maxLen ? cleanCjk.slice(0, maxLen) : rawText;
    return {
      display,
      dedupSig: cleanCjk.toLowerCase(),
      sigTokenCount: cleanCjk.length,
      isCjk: true,
      hasApostrophe: false
    };
  }

  const maxKeywords = isCocoon ? MAX_EN_COCOON_KEYWORDS : MAX_EN_KEYWORDS;
  // Lọc stop words giữ nguyên dấu nháy đơn cho chuỗi hiển thị nén
  const displayKeywords = [
    ...new Set(
      tokens.filter((w) => w.length > 1 && !HISTORY_STOP_WORDS.has(w))
    )
  ].slice(0, maxKeywords);

  const compressThreshold = isCocoon ? 65 : 30;
  const display =
    rawText.length > compressThreshold
      ? displayKeywords.join(' ') || tokens.slice(0, maxKeywords).join(' ')
      : rawText;

  // Chữ ký khử trùng tước toàn bộ dấu `'` để gộp "He isn't a nurse." và "he isnt a nurse" về 1
  const sigTokens = [
    ...new Set(
      tokens
        .map((w) => w.replace(/'/g, ''))
        .filter((w) => w.length > 1 && !HISTORY_STOP_WORDS.has(w))
    )
  ];
  const fallbackSigTokens = tokens
    .map((w) => w.replace(/'/g, ''))
    .filter(Boolean);
  const finalSigTokens = sigTokens.length > 0 ? sigTokens : fallbackSigTokens;

  return {
    display,
    dedupSig: finalSigTokens.join(' '),
    sigTokenCount: finalSigTokens.length,
    isCjk: false,
    hasApostrophe: display.includes("'")
  };
};

/**
 * Kiểm tra mục ngắn `shortEntry` đã bị bao trùm hoàn toàn bởi câu dài `longerEntry`
 * (loại sạch bản sao `targetWord` như `"toms"`, `"open"`, `"arent sleeping"`).
 *
 * @param {{ dedupSig: string, sigTokenCount: number, isCjk: boolean }} shortEntry
 * @param {{ dedupSig: string, sigTokenCount: number, isCjk: boolean }} longerEntry
 * @returns {boolean}
 */
const isSubsumedHistoryEntry = (shortEntry, longerEntry) => {
  if (shortEntry.isCjk !== longerEntry.isCjk) return false;
  if (!shortEntry.dedupSig || !longerEntry.dedupSig) return false;
  if (shortEntry.dedupSig === longerEntry.dedupSig) return false;
  if (longerEntry.sigTokenCount <= shortEntry.sigTokenCount) return false;

  if (shortEntry.isCjk) {
    return (
      shortEntry.dedupSig.length <= 4 &&
      longerEntry.dedupSig.includes(shortEntry.dedupSig)
    );
  }

  return (
    shortEntry.sigTokenCount <= 3 &&
    ` ${longerEntry.dedupSig} `.includes(` ${shortEntry.dedupSig} `)
  );
};

/**
 * Lọc sạch, khử trùng theo chữ ký `dedupSig`, loại mảnh bị bao trùm và giới hạn
 * trần mục lịch sử (dùng chung cho `buildHistoryPrompt` & `buildScopedAvoidancePrompt`).
 *
 * @param {any[]} rawList
 * @param {{ maxItems: number, maxScan: number, langFilter?: 'en' | 'zh' | null, isCocoon?: boolean }} opts
 * @returns {string[]}
 */
const sanitizeAndDedupeHistoryList = (rawList, opts) => {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  const recentRaw = rawList.slice(-opts.maxScan);
  /** @type {Map<string, { display: string, dedupSig: string, sigTokenCount: number, isCjk: boolean, hasApostrophe: boolean }>} */
  const dedupMap = new Map();

  // Duyệt từ mới -> cũ để bảo toàn thứ tự ưu tiên các câu gần nhất
  for (let i = recentRaw.length - 1; i >= 0; i -= 1) {
    const item = recentRaw[i];
    if (typeof item !== 'string') continue;

    const rawText = item.replace(CURLY_APOSTROPHE_REGEX, "'").trim();
    if (!rawText) continue;

    const isCjk = CJK_REGEX.test(rawText);
    // Cô lập tuyệt đối ngôn ngữ EN / ZH khi có langFilter (R06A = 0)
    if (opts.langFilter === 'en' && isCjk) continue;
    if (opts.langFilter === 'zh' && !isCjk) continue;

    const tokens = isCjk ? [] : extractCleanTokens(rawText);
    if (isNoiseHistoryEntry(rawText, tokens, isCjk)) continue;

    const entry = buildHistoryEntry(rawText, tokens, isCjk, {
      isCocoon: Boolean(opts.isCocoon)
    });
    if (!entry.display || !entry.dedupSig) continue;

    const existing = dedupMap.get(entry.dedupSig);
    if (!existing) {
      dedupMap.set(entry.dedupSig, entry);
    } else if (entry.hasApostrophe && !existing.hasApostrophe) {
      // Ưu tiên hiển thị bản gốc giữ dấu nháy đơn khi 2 bản trùng cùng 1 chữ ký
      existing.display = entry.display;
      existing.hasApostrophe = true;
    }
  }

  if (dedupMap.size === 0) return [];

  const uniqueEntries = Array.from(dedupMap.values());
  /** @type {string[]} */
  const keptDisplays = [];

  for (let i = 0; i < uniqueEntries.length; i += 1) {
    const cand = uniqueEntries[i];
    let subsumed = false;
    for (let j = 0; j < uniqueEntries.length; j += 1) {
      if (i === j) continue;
      if (isSubsumedHistoryEntry(cand, uniqueEntries[j])) {
        subsumed = true;
        break;
      }
    }
    if (!subsumed) {
      keptDisplays.push(cand.display);
    }
  }

  return keptDisplays.slice(0, opts.maxItems).reverse();
};

/**
 * Làm sạch, khử trùng và cô lập ngôn ngữ cho danh sách thực thể bão hòa (`<= 8` thực thể).
 *
 * @param {any[]} rawEntities
 * @param {'en' | 'zh'} safeLang
 * @returns {string[]}
 */
const sanitizeOverusedEntities = (rawEntities, safeLang) => {
  if (!Array.isArray(rawEntities) || rawEntities.length === 0) return [];

  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const cleaned = [];

  for (let i = 0; i < rawEntities.length; i += 1) {
    const raw = rawEntities[i];
    if (typeof raw !== 'string') continue;

    const normalized = raw.replace(CURLY_APOSTROPHE_REGEX, "'").trim();
    if (!normalized) continue;

    const isCjk = CJK_REGEX.test(normalized);
    if (safeLang === 'en' && isCjk) continue;
    if (safeLang === 'zh' && !isCjk) continue;

    if (isCjk) {
      const cleanCjk = normalized.replace(/[^\u4e00-\u9fff]/g, '');
      if (cleanCjk.length < 2 || CJK_NOISE_CHARS.has(cleanCjk)) continue;
      if (seen.has(cleanCjk)) continue;
      seen.add(cleanCjk);
      cleaned.push(cleanCjk);
    } else {
      const tokens = extractCleanTokens(normalized);
      if (tokens.length === 0) continue;
      const joined = tokens.join(' ');
      if (tokens.length === 1 && (joined.length < 2 || HISTORY_NOISE_WORDS.has(joined))) {
        continue;
      }
      if (seen.has(joined)) continue;
      seen.add(joined);
      cleaned.push(normalized);
    }

    if (cleaned.length >= MAX_OVERUSED_ENTITIES) break;
  }

  return cleaned;
};

/**
 * Tạo khối chỉ dẫn lịch sử chống lặp gọn sạch từ mảng từ/câu đã học gần đây:
 * - Bảo toàn dấu nháy đơn `'` (diệt rác `aren`, `don`, `isn`).
 * - Khử trùng toàn cục (gộp 3 bản sao về 1, ưu tiên giữ bản có dấu `'`).
 * - Lọc mảnh ngắn chức năng & loại từ đơn bị lồng trong câu dài.
 * - Kẹp trần tối đa `20` khái niệm gần nhất để tiết kiệm Input Token.
 *
 * @param {any[]} historyArray
 * @returns {string}
 */
export const buildHistoryPrompt = (historyArray) => {
  const finalHistory = sanitizeAndDedupeHistoryList(historyArray, {
    maxItems: MAX_HISTORY_ITEMS,
    maxScan: MAX_HISTORY_SCAN,
    langFilter: null,
    isCocoon: false
  });
  if (finalHistory.length === 0) return '';

  return (
    '\n\nHISTORY (LỊCH SỬ): Vui lòng cố gắng tránh lặp lại các khái niệm gần đây sau đây để nội dung luôn mới mẻ: [' +
    finalHistory.join(' | ') +
    '].\n'
  );
};

/**
 * Tạo khối chỉ dẫn chống lặp theo đúng chuyên đề & đa dạng hóa thực thể (Phase 1):
 * - Bơm tối đa `12` ví dụ gần nhất của RIÊNG phân vùng chuyên đề (`recentExamples`).
 * - Bơm tối đa `8` thực thể đang bão hòa (`overusedEntities`) buộc AI đổi nhân vật/bối cảnh.
 * - Bảo toàn dấu nháy đơn `'`, khử trùng sạch và cô lập tuyệt đối ngôn ngữ EN / ZH (`R06A = 0`).
 *
 * @param {{
 *   recentExamples?: any[],
 *   overusedEntities?: any[],
 *   lang?: any,
 *   isCocoon?: boolean
 * }} [params={}]
 * @returns {string}
 */
export const buildScopedAvoidancePrompt = (params = {}) => {
  const safeParams = params && typeof params === 'object' ? params : {};
  const safeLang = normalizeForgeLang(safeParams.lang);
  const isCocoon = Boolean(safeParams.isCocoon);

  const cleanedExamples = sanitizeAndDedupeHistoryList(
    Array.isArray(safeParams.recentExamples) ? safeParams.recentExamples : [],
    {
      maxItems: MAX_SCOPED_HISTORY,
      maxScan: MAX_SCOPED_HISTORY * 3,
      langFilter: safeLang,
      isCocoon
    }
  );

  const cleanedEntities = sanitizeOverusedEntities(
    Array.isArray(safeParams.overusedEntities) ? safeParams.overusedEntities : [],
    safeLang
  );

  if (cleanedExamples.length === 0 && cleanedEntities.length === 0) {
    return '';
  }

  let block = '';
  if (cleanedExamples.length > 0) {
    const scopeHeader = isCocoon
      ? '[TRÁNH LẶP CÙNG CHỦ ĐỀ — ĐOẠN VĂN GẦN ĐÂY]: Tuyệt đối KHÔNG lặp lại cốt truyện, bối cảnh hoặc câu mở đầu của các đoạn văn vừa tạo sau'
      : '[TRÁNH LẶP CÙNG CHUYÊN ĐỀ]: Tuyệt đối KHÔNG lặp lại khung câu, cách diễn đạt hoặc biến thể na ná các câu vừa tạo sau';
    block += `\n\n${scopeHeader}: [${cleanedExamples.join(' | ')}].`;
  }

  if (cleanedEntities.length > 0) {
    block +=
      `\n[ĐA DẠNG HÓA NHÂN VẬT & BỐI CẢNH]: Các tên riêng/thực thể sau đã xuất hiện nhiều lần trong chuyên đề này, hãy đổi sang nhân vật, đồ vật và bối cảnh hoàn toàn mới: [${cleanedEntities.join(', ')}].`;
  }

  return `${block}\n`;
};

/**
 * Đẩy thông báo sự cố Lò đúc lên Hộp đen hệ thống nếu có đăng ký.
 * @param {string} label
 * @param {any} error
 */
export const logFactoryEvent = (label, error) => {
  if (
    typeof window !== 'undefined' &&
    typeof (/** @type {any} */ (window).logSystemEvent) === 'function'
  ) {
    /** @type {any} */ (window).logSystemEvent(label, error);
  }
};