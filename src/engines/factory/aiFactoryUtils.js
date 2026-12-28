// ============================================================================
// FILE: src/engines/factory/aiFactoryUtils.js
// NGUỒN GỐC: Tầng 3 (Engines/Factory) — Giải phẫu src/engines/aiFactory.js
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 22:48 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích lõi cho cụm Nhà máy AI (`src/engines/factory/*`):
//           1. Chuẩn hóa ngôn ngữ (`en`/`zh`), quy đổi cấp độ CEFR/HSK đa chọn,
//              tính ngưỡng từ loại động (`10%`/`20%`) và Array Armor chủ đề.
//           2. Tính timeout động khớp chuỗi timeout vật lý `geminiApi <= aiFactory`
//              và ghi nhận `fc_total_tokens` an toàn qua `safeLocalStorageSet` (R05 = 0).
//           3. Ma trận Chuyển hóa Thị giác EN/ZH, lọc từ khóa ảnh rác/chữ Hán,
//              dựng URL ảnh sạch qua `buildSmartImageUrl` và dựng khối lịch sử
//              chống lặp (`buildHistoryPrompt`).
//           Nâng cấp Ver 1.1 (Đồng bộ CEFR 9 cấp & Biên Timeout Vật lý):
//           - Đồng bộ 1:1 `DEFAULT_CEFR_MAP` & fallback `resolveCefrLevel` với
//             `ExamProfiles (Ver 1.1)` và `pedagogyEngine.js` (khóa cứng
//             `en_level_4 = 'A2 (Discovery / Lớp 6-7)'`, diệt lỗi lệch +1..+2 bậc).
//           - Cân chỉnh `resolveDynamicTimeout` từ `+12000ms` về `+3000ms`
//             (default `25000ms`, kẹp sàn `>= 10000ms`) để khớp tuyệt đối với
//             `innerApiTimeout = outerTimeout - 2500ms` của `aiFactory.js (Ver 2.1)`.
//           - Bảo toàn 100% 11 named exports sạch Knip & tsc, 0 export default thừa.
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
// 1. HẰNG SỐ CẤP ĐỘ CEFR / HSK (ĐỒNG BỘ 1:1) & BỘ LỌC TỪ KHÓA ẢNH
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

const HISTORY_STOP_WORDS = new Set([
  'the',
  'and',
  'are',
  'was',
  'were',
  'that',
  'this',
  'have',
  'has',
  'had',
  'what',
  'when',
  'where',
  'who',
  'how',
  'why',
  'then',
  'there',
  'their',
  'they',
  'them',
  'with',
  'from',
  'about'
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
// 4. LỊCH SỬ CHỐNG LẶP & GHI NHẬT KÝ SỰ CỐ HỘP ĐEN
// ============================================================================

/**
 * Tạo khối chỉ dẫn lịch sử chống lặp từ mảng từ/câu đã học gần đây (tối đa 80 mục cuối).
 * @param {any[]} historyArray
 * @returns {string}
 */
export const buildHistoryPrompt = (historyArray) => {
  if (!Array.isArray(historyArray) || historyArray.length === 0) return '';
  /** @type {string[]} */
  const processedHistory = [];

  historyArray.slice(-80).forEach((item) => {
    if (typeof item !== 'string') return;
    if (item.length > 30) {
      const words = item
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, ' ')
        .split(/\s+/);
      const validWords = words.filter(
        (w) => w.length > 1 && !HISTORY_STOP_WORDS.has(w)
      );
      const keywords = [...new Set(validWords)].slice(0, 5).join(' ');
      if (keywords) processedHistory.push(keywords);
    } else if (item.trim()) {
      processedHistory.push(item.trim());
    }
  });

  if (processedHistory.length === 0) return '';

  return (
    '\n\nHISTORY (LỊCH SỬ): Vui lòng cố gắng tránh lặp lại các khái niệm gần đây sau đây để nội dung luôn mới mẻ: [' +
    processedHistory.join(' | ') +
    '].\n'
  );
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