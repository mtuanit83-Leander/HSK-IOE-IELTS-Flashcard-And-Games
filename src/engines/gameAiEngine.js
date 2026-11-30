// ============================================================================
// FILE 17/85: src/engines/gameAiEngine.js
// NGUỒN GỐC: tang_2.js (Block 2.3A - Game AI Engine V2.13)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 30/11/2026 - 23:42 (GMT+7)
// NHIỆM VỤ: Chuyên trách giao tiếp API sinh dữ liệu nhiễu bằng AI cho Mini-Games
//           (Spot Mistake, Quiz Options, Scramble Noise, Cloze Mask) kèm nhận diện
//           song ngữ 4 tầng đồng bộ cả 4 động cơ, Trạm gác Độc bản 2 chiều (NFC),
//           Tường lửa ký tự nâng cao và lớp Hậu kiểm toàn diện (Gatekeeper).
//           Nâng cấp Ver 1.2 (Diệt triệt để lỗi 4 đáp án Tiếng Anh ở Normal):
//           1. Bổ sung Gatekeeper 2 chiều cho `ai_generateOptions`:
//              - `hasEnglishLanguageLeak`: chặn rò rỉ Tiếng Việt có dấu, chữ Hán,
//                Pinyin & IPA lọt vào trường ngoại ngữ Tiếng Anh (`foreignText`).
//              - `hasVietnameseMeaningLeak`: chặn rò rỉ chữ Hán, Pinyin, IPA,
//                sao chép nguyên `foreignText` và chuỗi Tiếng Anh thuần lọt vào
//                trường nghĩa Tiếng Việt (`vietnameseText`) nhờ thuật toán Dấu vân
//                tay Hình thái Tiếng Anh (0% False Positive Tiếng Việt không dấu).
//           2. Siết chặt Prompt & JSON Schema trong `ai_generateOptions`: khóa
//              cứng ngôn ngữ đầu ra cho `vietnameseText` (Tiếng Việt có dấu) và
//              cấm tuyệt đối tráo đổi 2 cột `foreignText` <-> `vietnameseText`.
//           3. Đồng bộ `hasEnglishLanguageLeak` cho cả `ai_distort`, `ai_getNoise`
//              và `ai_mask`; hoàn thiện JSDoc chuẩn 0 lỗi `tsc --noEmit` & 0 Radar.
// ============================================================================

import { parseAiJson } from '../utils/helpers.js';
import { callGeminiApi } from '../services/geminiApi.js';
import { IoeDataEngine } from './pedagogyEngine.js';
import { MICRO_PROMPTS } from './microPrompts.js';

/** @type {any} */
const SafeIoeDataEngine = IoeDataEngine;

/** @type {any} */
const SafeMicroPrompts = MICRO_PROMPTS;

// ============================================================================
// HẰNG SỐ & HÀM PHỤ TRỢ NỘI BỘ (CHUẨN HÓA NGÔN NGỮ, CẤP ĐỘ, UNICODE & TƯỜNG LỬA)
// ============================================================================

// Bảng ánh xạ mã cấp độ cũ (legacy) sang mã cấp độ 9 tầng hiện hành
/** @type {Record<string, string>} */
const OLD_TO_NEW_LEVEL_MAP = {
  level_1_kiddie: 'en_level_1',
  level_2_junior_basic: 'en_level_2',
  level_3_junior_advanced: 'en_level_3',
  level_4_discovery_basic: 'en_level_4',
  level_5_discovery_advanced: 'en_level_5',
  level_6_pre_ielts: 'en_level_6',
  level_7_breakthrough: 'en_level_7',
  level_8_academic: 'en_level_8',
  level_9_expert: 'en_level_9'
};

// Phát hiện ký tự chữ Hán (CJK Unified Ideographs)
const HANZI_REGEX = /[\u4e00-\u9fff]/;

// Phát hiện dấu tiếng Việt đặc trưng
const VI_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

// Nguyên âm Pinyin có dấu thanh điệu (luôn cấm trong đáp án Tiếng Trung & Tiếng Việt)
const PINYIN_TONE_REGEX = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ]/;

// Cặp ngoặc đơn (ASCII hoặc Fullwidth) chứa chữ Latin/Pinyin dạng chú thích (VD: "T恤 (T xù)")
const CHINESE_PAREN_LATIN_REGEX =
  /[（(][^）)]*[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ][^）)]*[）)]/;

// Chữ Latin ASCII thông thường
const ASCII_LATIN_REGEX = /[a-zA-Z]/;

// Tường lửa Tiếng Anh: chặn ký tự IPA chuẩn, dấu trọng âm/trường âm IPA và ký tự backslash
const ENGLISH_IPA_CHAR_REGEX = /[\\əæθʃʒðŋɑɔʊʌɛɪˈˌː]/;
const ENGLISH_BRACKET_REGEX = /\[[^\]]*\]/;

// Chặn cụm phiên âm nằm giữa 2 dấu gạch chéo /.../ (bao gồm "/in time/", "(/buk/)")
// nhưng KHÔNG chặn oan "and/or", "he/she", "24/7", "in / on / at"
const ENGLISH_SLASH_PHONETIC_REGEX =
  /(?:^|[\s(])\/[^\s/](?:[^/]{0,38}[^\s/])?\/(?:[\s).,;!?]|$)/;

// Ký tự dấu câu ở 2 đầu token dùng khi so sánh khử trùng lặp
const EDGE_PUNCTUATION_REGEX = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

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
  'the',
  'this',
  'that',
  'these',
  'those',
  'are',
  'was',
  'were',
  'been',
  'being',
  'have',
  'has',
  'had',
  'does',
  'did',
  'will',
  'would',
  'shall',
  'should',
  'could',
  'might',
  'must',
  'for',
  'with',
  'from',
  'about',
  'into',
  'over',
  'after',
  'under',
  'between',
  'through',
  'without',
  'because',
  'although',
  'however',
  'someone',
  'something',
  'anything',
  'everything',
  'nothing',
  'very',
  'really',
  'often',
  'always',
  'never',
  'usually',
  'sometimes',
  'here',
  'there',
  'where',
  'when',
  'what',
  'which',
  'who',
  'whom',
  'whose',
  'why',
  'how',
  'and',
  'but',
  'not',
  'she',
  'they',
  'his',
  'her',
  'its',
  'their',
  'our',
  'your',
  'him',
  'them',
  'out',
  'off',
  'down',
  'onto',
  'upon',
  'before',
  'during',
  'while',
  'since',
  'until',
  'every',
  'each',
  'many',
  'much',
  'more',
  'most',
  'some',
  'any',
  'few',
  'other',
  'another',
  'such',
  'only',
  'just',
  'also',
  'too',
  'still',
  'already',
  'yet'
]);
const VI_LOAN_EXEMPTIONS = new Set([
  'cafe',
  'piano',
  'video',
  'radio',
  'karaoke',
  'taxi',
  'internet',
  'camera',
  'sofa',
  'pizza',
  'bus',
  'bar',
  'club',
  'film',
  'game',
  'golf',
  'hotel',
  'menu',
  'metro',
  'moto',
  'oto',
  'pate',
  'salad',
  'show',
  'spa',
  'stress',
  'tennis',
  'tv',
  'usb',
  'visa',
  'wifi',
  'yoga'
]);

/**
 * Chuẩn hóa chuỗi để so sánh độc bản chuẩn xác (Unicode NFC + gom khoảng trắng + thường hóa)
 * @param {any} str
 * @returns {string}
 */
const normalizeCompareKey = (str) => {
  if (str === null || str === undefined) return '';
  const compact = String(str).trim().replace(/\s+/g, ' ');
  const normalized = typeof compact.normalize === 'function' ? compact.normalize('NFC') : compact;
  return normalized.toLowerCase();
};

/**
 * Trích xuất chuỗi cấp độ đầu tiên hợp lệ từ chuỗi hoặc mảng Multi-select
 * @param {any} level
 * @returns {string}
 */
const extractRawLevel = (level) => {
  if (Array.isArray(level)) {
    const firstValid = level.find(
      (item) => item !== null && item !== undefined && String(item).trim() !== ''
    );
    return firstValid !== undefined ? String(firstValid).trim() : '';
  }
  return level !== null && level !== undefined ? String(level).trim() : '';
};

/**
 * Chuẩn hóa mã cấp độ (hỗ trợ cả Array từ bộ chọn Multi-select và mã legacy)
 * @param {any} level
 * @param {'en' | 'zh'} [fallbackLang='en']
 * @returns {string}
 */
const normalizeLevelKey = (level, fallbackLang = 'en') => {
  const rawLevel = extractRawLevel(level);
  if (!rawLevel) {
    return fallbackLang === 'zh' ? 'zh_level_4' : 'en_level_4';
  }

  const mapped = OLD_TO_NEW_LEVEL_MAP[rawLevel] || rawLevel;
  if (!mapped.includes('level_')) {
    return fallbackLang === 'zh' ? 'zh_level_4' : 'en_level_4';
  }
  return mapped;
};

/**
 * Chuẩn hóa tham số chủ đề (Vắc-xin Đa nhiệm Array Armor)
 * @param {any} topic
 * @returns {string}
 */
const normalizeTopic = (topic) => {
  if (Array.isArray(topic)) {
    const valid = topic
      .map((item) => (item !== null && item !== undefined ? String(item).trim() : ''))
      .filter(Boolean);
    return valid.length > 0 ? valid.join(', ') : '';
  }
  return topic !== null && topic !== undefined ? String(topic).trim() : '';
};

/**
 * Nhận diện chính xác ngôn ngữ ngoại ngữ gốc của thẻ (4 tầng ưu tiên):
 * 1. Tham số `explicitLang` nếu là 'zh' hoặc 'en'
 * 2. Trường `language` trên đối tượng thẻ (`cardOrText.language`)
 * 3. Chuỗi cấp độ (`level`) chứa 'zh' hoặc 'hsk'
 * 4. Tự động phát hiện ký tự Hán trong `term` (cứu hộ khi caller truyền '' + level cũ)
 *
 * @param {any} cardOrText
 * @param {any} explicitLang
 * @param {any} level
 * @returns {'en' | 'zh'}
 */
const resolveForeignLang = (cardOrText, explicitLang, level) => {
  const cleanExplicit = String(explicitLang || '').trim().toLowerCase();
  if (cleanExplicit === 'zh' || cleanExplicit === 'en') {
    return cleanExplicit;
  }

  if (cardOrText && typeof cardOrText === 'object') {
    const cardLang = String(cardOrText.language || '').trim().toLowerCase();
    if (cardLang === 'zh' || cardLang === 'en') {
      return cardLang;
    }
  }

  const levelStr = (Array.isArray(level) ? level.join(',') : String(level || '')).toLowerCase();
  if (levelStr.includes('zh') || levelStr.includes('hsk')) {
    return 'zh';
  }

  const rawTerm = typeof cardOrText === 'string' ? cardOrText : String(cardOrText?.term || '');
  if (HANZI_REGEX.test(rawTerm)) {
    return 'zh';
  }

  return 'en';
};

/**
 * Kiểm tra rò rỉ ký tự phiên âm IPA cho Tiếng Anh
 * (Chặn IPA, [...], /.../, (/.../) nhưng bảo toàn "and/or", "he/she", "24/7", "in / on / at")
 * @param {string} text
 * @returns {boolean}
 */
const hasEnglishPhoneticLeak = (text) => {
  if (!text) return false;
  return (
    ENGLISH_IPA_CHAR_REGEX.test(text) ||
    ENGLISH_BRACKET_REGEX.test(text) ||
    ENGLISH_SLASH_PHONETIC_REGEX.test(text)
  );
};

/**
 * Kiểm tra rò rỉ ngôn ngữ trong trường Tiếng Anh (`foreignText` / `wrongWord` / `targetWord`):
 * Chặn IPA, dấu Tiếng Việt, chữ Hán và dấu thanh điệu Pinyin.
 * @param {string} text
 * @returns {boolean}
 */
const hasEnglishLanguageLeak = (text) => {
  if (!text) return true;
  if (hasEnglishPhoneticLeak(text)) return true;
  if (VI_DIACRITIC_REGEX.test(text)) return true;
  if (HANZI_REGEX.test(text)) return true;
  if (PINYIN_TONE_REGEX.test(text)) return true;
  return false;
};

/**
 * Kiểm tra rò rỉ Pinyin/Tiếng Anh trong đáp án Tiếng Trung:
 * - Bắt buộc có ít nhất 1 chữ Hán.
 * - Luôn chặn nguyên âm Pinyin có dấu thanh điệu và chú thích ngoặc chứa chữ Latin
 *   ngay cả khi từ gốc là từ vay mượn chứa chữ Latin (VD: "T恤", "KTV").
 * - Nếu từ gốc không chứa chữ Latin, cấm tuyệt đối mọi ký tự ASCII a-z/A-Z.
 *
 * @param {string} text
 * @param {string} [sourceTerm='']
 * @returns {boolean}
 */
const hasChineseLeak = (text, sourceTerm = '') => {
  if (!text) return true;
  if (!HANZI_REGEX.test(text)) return true;
  if (PINYIN_TONE_REGEX.test(text) || CHINESE_PAREN_LATIN_REGEX.test(text)) {
    return true;
  }
  const sourceHasLatin = ASCII_LATIN_REGEX.test(sourceTerm);
  if (!sourceHasLatin && ASCII_LATIN_REGEX.test(text)) {
    return true;
  }
  return false;
};

/**
 * Nhận diện dấu vân tay hình thái Tiếng Anh trên chuỗi không dấu Tiếng Việt.
 * Bảo toàn 100% từ/cụm Tiếng Việt không dấu (VD: "Con voi", "Hoa sen", "Xanh lam", "Con ong").
 * @param {string} text
 * @returns {boolean}
 */
const hasEnglishMorphologyFingerprint = (text) => {
  const str = String(text || '').trim();
  if (!str) return false;
  if (VI_DIACRITIC_REGEX.test(str) || HANZI_REGEX.test(str)) return false;

  const tokens = str.match(/[A-Za-z]+/g);
  if (!tokens || tokens.length === 0) return false;

  for (let i = 0; i < tokens.length; i++) {
    const lower = tokens[i].toLowerCase();
    if (VI_LOAN_EXEMPTIONS.has(lower)) continue;

    if (EN_FUNCTION_WORDS.has(lower)) return true;
    if (EN_NON_VI_LETTER_REGEX.test(lower)) return true;
    if (EN_DOUBLE_CONSONANT_REGEX.test(lower)) return true;
    if (lower.length >= 3 && EN_ONSET_CLUSTER_REGEX.test(lower)) return true;
    if (lower.length >= 4 && EN_SUFFIX_REGEX.test(lower)) return true;
    if (lower.length >= 2 && EN_NON_VI_CODA_REGEX.test(lower)) return true;
    if (lower.length >= 4 && EN_MULTI_SYLLABLE_REGEX.test(lower)) return true;
  }

  return false;
};

/**
 * Kiểm tra rò rỉ ngôn ngữ trong trường nghĩa Tiếng Việt (`vietnameseText`):
 * - Chặn chữ Hán, Pinyin, IPA.
 * - Chặn AI sao chép nguyên `foreignText` sang `vietnameseText` (trừ từ vay mượn hợp lệ).
 * - Chặn chuỗi Tiếng Anh thuần hoặc câu văn không có dấu Tiếng Việt.
 *
 * @param {string} vText
 * @param {string} fText
 * @param {'en' | 'zh'} foreignLang
 * @param {string} [dataType='word']
 * @returns {boolean}
 */
const hasVietnameseMeaningLeak = (vText, fText, foreignLang, dataType = 'word') => {
  const cleanV = String(vText || '').trim();
  if (!cleanV) return true;
  if (HANZI_REGEX.test(cleanV) || PINYIN_TONE_REGEX.test(cleanV)) return true;
  if (hasEnglishPhoneticLeak(cleanV)) return true;

  const vKey = normalizeCompareKey(cleanV);
  const fKey = normalizeCompareKey(fText);
  if (vKey && fKey && vKey === fKey && !VI_LOAN_EXEMPTIONS.has(vKey)) {
    return true;
  }

  // Nếu chuỗi không mang bất kỳ dấu thanh/mũ Tiếng Việt nào -> kiểm định hình thái Tiếng Anh
  if (!VI_DIACRITIC_REGEX.test(cleanV)) {
    if (hasEnglishMorphologyFingerprint(cleanV)) {
      return true;
    }
    const latinTokens = cleanV.match(/[A-Za-z]+/g) || [];
    if (dataType === 'sentence' && latinTokens.length >= 3) {
      return true;
    }
    if (foreignLang === 'zh' && latinTokens.length >= 2) {
      const nonLoanCount = latinTokens.filter(
        (tok) => !VI_LOAN_EXEMPTIONS.has(tok.toLowerCase())
      ).length;
      if (nonLoanCount >= 2 && hasEnglishMorphologyFingerprint(cleanV)) {
        return true;
      }
    }
  }

  return false;
};

/**
 * Phân tích phản hồi JSON từ Gemini an toàn, không bao giờ ném lỗi null-reference
 * @param {any} res
 * @returns {Record<string, any> | null}
 */
const safeParseGeminiResult = (res) => {
  if (!res || typeof res.text !== 'string' || !res.text.trim()) {
    return null;
  }
  try {
    const parsed = /** @type {any} */ (parseAiJson(res.text));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    console.warn('[GameAiEngine] Lỗi giải mã JSON từ AI:', err);
    return null;
  }
};

export const GameAiEngine = {
  // ============================================================================
  // 0A. RADAR NHẬN DIỆN TRÌNH ĐỘ - Hỗ trợ Mở trần Từ vựng & HSK 3.0
  // ============================================================================
  /**
   * @param {any} level
   * @param {boolean} [isForDistractor=false]
   * @param {string} [forcedLang='']
   * @returns {string}
   */
  _getLevelContext: function (level, isForDistractor = false, forcedLang = '') {
    if (!level) return '';
    const rawLevel = extractRawLevel(level);
    if (!rawLevel) return '';

    const mappedKey = OLD_TO_NEW_LEVEL_MAP[rawLevel] || rawLevel;
    const isZh =
      forcedLang === 'zh' ||
      mappedKey.toLowerCase().includes('zh') ||
      mappedKey.toLowerCase().includes('hsk');

    // Ghi đè ngữ cảnh hệ thống, ép chuẩn HSK 3.0 cho Tiếng Trung
    let contextDesc = '';
    if (isZh) {
      contextDesc = 'Chuẩn HSK 3.0 mới';
    } else {
      contextDesc =
        SafeIoeDataEngine && SafeIoeDataEngine.GRADE_CONTEXTS
          ? SafeIoeDataEngine.GRADE_CONTEXTS[mappedKey] || 'CEFR Standard'
          : 'CEFR Standard';
    }

    let instruction = `\n[TRÌNH ĐỘ]: ${mappedKey} (${contextDesc}).`;

    // Cởi trói cho AI khi tạo bẫy
    if (isForDistractor) {
      instruction += ` [QUY TẮC MỞ RỘNG]: Được phép dùng từ vựng vượt cấp để tạo bẫy. TUYỆT ĐỐI KHÔNG lặp lại từ gốc khi bí ý tưởng!`;
    } else {
      instruction += ` Ưu tiên từ vựng/ngữ pháp chuẩn cấp độ này.`;
    }
    return instruction;
  },

  // ============================================================================
  // 0B. LÕI ĐỊNH TUYẾN MỜ - Chắp vá Micro-prompts xuyên cấp độ nhưng khóa ngôn ngữ
  // ============================================================================
  /**
   * @param {any} card
   * @param {string} gameType
   * @returns {string}
   */
  _getFuzzyMicroPrompt: function (card, gameType) {
    const pool = SafeMicroPrompts?.[gameType] || SafeIoeDataEngine?.MICRO_PROMPTS?.[gameType];
    if (!pool) return '';

    /** @param {any} item */
    const extractPrompt = (item) => {
      if (!item) return '';
      return typeof item === 'object' ? item.prompt || '' : String(item);
    };

    /** @type {Record<string, string>} */
    const fallbacks = {
      quiz: 'general_trap',
      spot_mistake: 'general_mistake',
      fill_blank: 'general_blank',
      scramble: 'general_noise'
    };
    const defaultFallback = pool[fallbacks[gameType]] || '';

    if (!card || !card.grammar_type) return extractPrompt(defaultFallback);

    let tags = card.grammar_type;
    if (typeof tags === 'string') {
      tags = tags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (!Array.isArray(tags) || tags.length === 0) return extractPrompt(defaultFallback);

    const targetTag = String(tags[Math.floor(Math.random() * tags.length)] || '').trim();
    if (!targetTag) return extractPrompt(defaultFallback);

    // BƯỚC 1: EXACT MATCH
    if (pool[targetTag]) return extractPrompt(pool[targetTag]);

    // BƯỚC 2: LANGUAGE-AWARE FUZZY MATCH
    const isChinese = targetTag.startsWith('zh_');
    const isEnglish = targetTag.startsWith('eng_') || targetTag.startsWith('pre_a1_');
    const coreTrap = targetTag.replace(/^(zh_hsk\d*_|eng_a\d+p?_|pre_a1_)/, '');

    if (coreTrap) {
      const possibleKeys = Object.keys(pool).filter((key) => {
        const isCorrectLang = isChinese
          ? key.startsWith('zh_')
          : isEnglish
            ? key.startsWith('eng_') || key.startsWith('pre_')
            : true;
        return isCorrectLang && key.includes(coreTrap);
      });

      if (possibleKeys.length > 0) {
        return extractPrompt(pool[possibleKeys[Math.floor(Math.random() * possibleKeys.length)]]);
      }
    }

    // BƯỚC 3: LƯỚI CỨU HỘ CUỐI CÙNG
    return extractPrompt(defaultFallback);
  },

  // ============================================================================
  // 1. ĐỘNG CƠ TẠO LỖI SAI TRỰC TUYẾN (Spot Mistake) + GATEKEEPER HẬU KIỂM
  // ============================================================================
  /**
   * @param {string} text
   * @param {string} lang
   * @param {string} type
   * @param {string} apiKey
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   */
  ai_distort: async function (text, lang, type, apiKey, level = '', topic = '', card = null) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return null;

    const safeLang = resolveForeignLang(
      { language: card?.language, term: cleanText || card?.term },
      lang,
      level
    );
    const safeTopic = normalizeTopic(topic);
    const mappedLevel = normalizeLevelKey(level, safeLang);
    const levelContext = GameAiEngine._getLevelContext(mappedLevel, false, safeLang);
    const langStr = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';

    let prompt = '';
    /** @type {Record<string, any>} */
    let schema = {};

    let microPrompt = '';
    if (card) {
      if (card.grammar_type) {
        const mp = GameAiEngine._getFuzzyMicroPrompt(card, 'spot_mistake');
        if (mp) microPrompt = '\n[MỤC TIÊU NGỮ PHÁP ĐẶC BIỆT]: ' + mp + '\n';
      } else {
        microPrompt =
          '\n[CHẨN ĐOÁN NGỮ PHÁP]: Phân tích cấu trúc cốt lõi (liên từ, giới từ, trật tự từ). Bẻ gãy chính cấu trúc đó thay vì chỉ sai từ vựng.\n';
      }
    }

    let injectedRule = '';
    if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierDistortionRule === 'function') {
      const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
      const dataMode = type === 'word' ? 'vocab' : 'sentence';
      const ruleStr = SafeIoeDataEngine.getMicroTierDistortionRule(
        targetLang,
        dataMode,
        mappedLevel,
        safeTopic
      );
      if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG BÓP MÉO]: ' + ruleStr;
    }

    if (type === 'word') {
      prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
      prompt += `[NHIỆM VỤ]: Tạo 1 lỗi chính tả/hình thái từ tự nhiên.` + microPrompt + injectedRule;
      prompt +=
        `\n[CẤU TRÚC]: Trả về 1 từ duy nhất khác từ gốc. Phần giải thích (explanation) viết bằng Tiếng Việt.` +
        levelContext;
      schema = {
        type: 'OBJECT',
        properties: {
          wrongWord: { type: 'STRING', description: 'THE SINGLE INCORRECT WORD.' },
          explanation: { type: 'STRING', description: 'Brief explanation in Vietnamese.' }
        },
        required: ['wrongWord', 'explanation']
      };
    } else {
      const examples =
        safeLang === 'zh'
          ? `[Ý TƯỞNG BẺ GÃY]: Sai đại từ/giới tính/thì, Đổi tính từ trái nghĩa, Sai trợ từ (的/得/地)/lượng từ, Thay cụm từ biểu cảm, Nhét chữ rác.`
          : `[Ý TƯỞNG BẺ GÃY]: Sai thì/đại từ, Tính từ trái nghĩa, Đảo lộn trật tự cụm cố định, Thêm mạo từ/giới từ thừa.`;

      prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
      prompt += `[NHIỆM VỤ]: Tạo 1 lỗi sai tinh vi (ngữ pháp/ngữ cảnh) trong câu bằng cách THAY THẾ hoặc THÊM TỪ.\n`;
      prompt += `${examples}\n`;
      prompt +=
        `[TRẢ VỀ]: 'wrongWord' phải là sub-string tồn tại vật lý trong 'wrongSentence'. 'explanation' viết bằng Tiếng Việt.` +
        microPrompt +
        injectedRule +
        levelContext;
      schema = {
        type: 'OBJECT',
        properties: {
          wrongSentence: {
            type: 'STRING',
            description: 'THE FULL SENTENCE CONTAINING THE MISTAKE.'
          },
          wrongWord: {
            type: 'STRING',
            description:
              'THE EXACT SUBSTRING THAT IS WRONG (Must physically exist in wrongSentence).'
          },
          correction: {
            type: 'STRING',
            description: 'THE CORRECT WORD OR PHRASE TO REPLACE THE MISTAKE.'
          },
          explanation: { type: 'STRING', description: 'Explanation in Vietnamese.' }
        },
        required: ['wrongSentence', 'wrongWord', 'correction', 'explanation']
      };
    }

    // Giữ nguyên lan truyền lỗi mạng / GLOBAL_PAUSE lên tầng gọi
    const res = await callGeminiApi(prompt, schema, apiKey);
    const parsed = safeParseGeminiResult(res);
    if (!parsed) return null;

    // GATEKEEPER HẬU KIỂM CHO AI_DISTORT
    if (type === 'word') {
      const wrongWord = String(parsed.wrongWord || '').trim();
      const explanation = String(parsed.explanation || '').trim();

      if (!wrongWord || normalizeCompareKey(wrongWord) === normalizeCompareKey(cleanText)) {
        console.warn('[Gatekeeper:ai_distort] Từ bóp méo rỗng hoặc trùng từ gốc:', wrongWord);
        return null;
      }
      if (safeLang === 'zh' && hasChineseLeak(wrongWord, cleanText)) {
        console.warn('[Gatekeeper:ai_distort] Rò rỉ Pinyin/Latin ở chế độ từ:', wrongWord);
        return null;
      }
      if (safeLang === 'en' && hasEnglishLanguageLeak(wrongWord)) {
        console.warn('[Gatekeeper:ai_distort] Rò rỉ IPA/ngôn ngữ ở chế độ từ:', wrongWord);
        return null;
      }

      return {
        ...parsed,
        wrongWord,
        explanation: explanation || 'Lỗi chính tả/hình thái từ.'
      };
    }

    const wrongSentence = String(parsed.wrongSentence || '').trim();
    const rawWrongWord = String(parsed.wrongWord || '').trim();
    const correction = String(parsed.correction || '').trim();
    const explanation = String(parsed.explanation || '').trim();

    if (!wrongSentence || !rawWrongWord) {
      console.warn('[Gatekeeper:ai_distort] Thiếu wrongSentence hoặc wrongWord.');
      return null;
    }

    if (normalizeCompareKey(wrongSentence) === normalizeCompareKey(cleanText)) {
      console.warn('[Gatekeeper:ai_distort] Câu trả về không có thay đổi so với câu gốc.');
      return null;
    }

    // Tự phục hồi độ khớp hoa/thường để đảm bảo wrongWord luôn tồn tại vật lý trong wrongSentence
    let exactWrongWord = rawWrongWord;
    if (!wrongSentence.includes(exactWrongWord)) {
      const lowerIdx = wrongSentence.toLowerCase().indexOf(exactWrongWord.toLowerCase());
      if (lowerIdx !== -1) {
        exactWrongWord = wrongSentence.slice(lowerIdx, lowerIdx + exactWrongWord.length);
      } else {
        console.warn(
          '[Gatekeeper:ai_distort] wrongWord không tồn tại vật lý trong wrongSentence:',
          rawWrongWord
        );
        return null;
      }
    }

    if (correction && normalizeCompareKey(exactWrongWord) === normalizeCompareKey(correction)) {
      console.warn('[Gatekeeper:ai_distort] wrongWord trùng khớp với correction:', exactWrongWord);
      return null;
    }

    if (safeLang === 'zh' && hasChineseLeak(wrongSentence, cleanText)) {
      console.warn('[Gatekeeper:ai_distort] Rò rỉ Pinyin/Latin trong câu sai:', wrongSentence);
      return null;
    }
    if (safeLang === 'en' && hasEnglishLanguageLeak(wrongSentence)) {
      console.warn('[Gatekeeper:ai_distort] Rò rỉ IPA/ngôn ngữ trong câu sai:', wrongSentence);
      return null;
    }

    return {
      ...parsed,
      wrongSentence,
      wrongWord: exactWrongWord,
      correction,
      explanation: explanation || 'Lỗi ngữ pháp hoặc ngữ cảnh trong câu.'
    };
  },

  // ============================================================================
  // 2. ĐỘNG CƠ TẠO ĐÁP ÁN NHIỄU (Quiz Options) — KỶ LUẬT THÉP & GATEKEEPER 2 CHIỀU
  // ============================================================================
  /**
   * @param {any} cardOrText
   * @param {string} distractorLang
   * @param {string} type
   * @param {string} apiKey
   * @param {number} [count=3]
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {boolean} [isReverse=false]
   */
  ai_generateOptions: async function (
    cardOrText,
    distractorLang,
    type,
    apiKey,
    count = 3,
    level = '',
    topic = '',
    isReverse = false
  ) {
    let term = '';
    let definition = '';
    if (typeof cardOrText === 'string') {
      term = cardOrText.trim();
      definition = '';
    } else if (cardOrText && typeof cardOrText === 'object') {
      term = String(cardOrText.term || '').trim();
      definition = String(cardOrText.definition || '').trim();
    }

    if (!term) return [];

    const safeCount = Math.max(1, Number(count) || 3);

    // Nhận diện song ngữ 4 tầng, tuyệt đối không nhận nhầm Tiếng Trung thành Tiếng Anh
    const foreignLang = resolveForeignLang(cardOrText, distractorLang, level);
    const mappedLevel = normalizeLevelKey(level, foreignLang);
    const safeTopic = normalizeTopic(topic);
    const foreignLangName = foreignLang === 'zh' ? 'TIẾNG TRUNG' : 'TIẾNG ANH';
    const foreignLangEngName = foreignLang === 'zh' ? 'CHINESE' : 'ENGLISH';

    // Nếu definition trùng hệt term (do thẻ nguồn bị khuyết nghĩa) -> coi như không có definition để tránh few-shot mimicry
    if (definition && normalizeCompareKey(definition) === normalizeCompareKey(term)) {
      definition = '';
    }

    // LẮP RÁP PROMPT: CHỈ THỊ TRỰC DIỆN & KHÓA CỨNG NGÔN NGỮ 2 CỘT
    let prompt = `[SYSTEM]: QUIZ GENERATOR ENGINE.\n`;
    prompt += `[SOURCE]:\n`;
    prompt += `- Original (${foreignLangName}): "${term}"\n`;
    if (definition) {
      prompt += `- Meaning (Vietnamese): "${definition}"\n`;
    }
    if (safeTopic) {
      prompt += `- Topic: "${safeTopic}"\n`;
    }
    prompt += `\n[TASK]:\n`;
    prompt += `STEP 1: Generate ${safeCount} traps ('foreignText') in ${foreignLangName} based on Original.\n`;
    prompt += `STEP 2: Translate the exact meaning of those ${safeCount} traps into NATURAL VIETNAMESE WITH DIACRITICS ('vietnameseText'). DO NOT copy English/Chinese into 'vietnameseText'. DO NOT swap 'foreignText' and 'vietnameseText'.\n\n`;

    // KỶ LUẬT THÉP (FIREWALL 2 CHIỀU + EQUALITY CHECK)
    prompt += `[STRICT CONSTRAINTS - MUST OBEY]:\n`;
    if (foreignLang === 'zh') {
      prompt += `1. NO SEMANTIC BLEEDING: 'foreignText' MUST ONLY contain REAL CHINESE (Hanzi) words. NO ENGLISH or Vietnamese inside 'foreignText'.\n`;
    } else {
      prompt += `1. NO SEMANTIC BLEEDING: 'foreignText' MUST ONLY contain REAL ENGLISH words. NO Vietnamese or Chinese inside 'foreignText'.\n`;
    }
    if (definition) {
      prompt += `2. 2D UNIQUENESS: All ${safeCount} 'foreignText' MUST NOT EQUAL "${term}". All ${safeCount} 'vietnameseText' MUST NOT EQUAL "${definition}". No typo bypassing.\n`;
    } else {
      prompt += `2. 2D UNIQUENESS: All ${safeCount} 'foreignText' MUST NOT EQUAL "${term}". All ${safeCount} 'vietnameseText' MUST translate the trap into VIETNAMESE, NOT "${term}". No typo bypassing.\n`;
    }
    prompt += `3. DICTIONARY WORDS ONLY: Must use REAL, EXISTING ${foreignLangEngName} words in 'foreignText'.\n`;
    prompt += `4. VIETNAMESE LOCK: 'vietnameseText' MUST BE 100% VIETNAMESE WITH ACCENTS (Tiếng Việt có dấu). STRICTLY PROHIBITED to output English definitions, English words, Chinese characters, or Pinyin in 'vietnameseText'.\n`;
    prompt += `5. ENCODING: Return raw UTF-8 characters. NO \\uXXXX escaping.\n`;
    if (foreignLang === 'zh') {
      prompt += `6. CHARACTER FIREWALL: 'foreignText' MUST BE 100% AUTHENTIC CHINESE CHARACTERS (Hanzi). STRICTLY PROHIBITED to output Pinyin or Romanized spellings. Any output containing a-z letters in 'foreignText' will cause system failure.\n`;
    } else {
      prompt += `6. CHARACTER FIREWALL: 'foreignText' MUST BE STANDARD ENGLISH WORDS. STRICTLY PROHIBITED to output phonetic transcriptions (IPA) or pronunciation guides (like /.../ or [...]).\n`;
    }
    if (definition) {
      prompt += `7. ASSERTION: ASSERT(foreignText !== "${term}" && vietnameseText !== "${definition}" && vietnameseText !== foreignText). IF MATCH, REGENERATE.\n\n`;
    } else {
      prompt += `7. ASSERTION: ASSERT(foreignText !== "${term}" && vietnameseText !== foreignText). IF MATCH, REGENERATE.\n\n`;
    }

    // DYNAMIC MIMICRY: Bắt chước cấu trúc dấu phân tách của nghĩa gốc để tránh lộ đáp án
    if (type !== 'sentence' && definition) {
      /** @type {string[]} */
      const detectedSeparators = [];
      if (definition.includes(',')) detectedSeparators.push('comma (,)');
      if (definition.includes('/')) detectedSeparators.push('slash (/)');
      if (definition.includes(';')) detectedSeparators.push('semicolon (;)');
      if (detectedSeparators.length > 0) {
        prompt += `[STRUCTURAL MIMICRY]: Original translation contains ${detectedSeparators.join(
          ' and '
        )}. 'vietnameseText' MUST precisely mimic this format.\n\n`;
      }
    }

    if (type === 'sentence') {
      prompt += `[TẠO BẪY CÂU]: Giữ nguyên 70-80% từ vựng gốc. Đổi 1-2 tiểu tiết cốt lõi (chủ thể, hành động, từ trái nghĩa).\n`;
    } else {
      prompt += `[ROUTING]:\n`;
      let primaryTrap = null;
      let fallbackTraps = '';
      if (foreignLang === 'zh') {
        const termLen = Array.from(term).length;
        const traps =
          termLen === 1
            ? [
                { name: 'Đồng âm/Pinyin', desc: 'Đọc giống nhưng viết khác, nghĩa khác.' },
                { name: 'Chung gốc/Bán đồng hình', desc: 'Chung 1 nét/bộ thủ nhưng khác nghĩa.' },
                { name: 'Trái nghĩa', desc: 'Nghĩa đối lập hoàn toàn.' },
                { name: 'Cùng Chủ đề', desc: 'Cùng loại sự vật nhưng sai đối tượng.' }
              ]
            : [
                {
                  name: 'Từ ghép chung gốc (Shared Morpheme)',
                  desc: 'Tìm từ ghép khác chung 1 chữ Hán. BẮT BUỘC CHỮ CÒN LẠI KHÁC NHAU. (Gốc AB -> Bẫy AC/CB. CẤM trả về AB).'
                },
                { name: 'Trái nghĩa', desc: 'Nghĩa đối lập hoàn toàn.' },
                {
                  name: 'Cùng Chủ đề',
                  desc: 'Cùng loại sự vật/hành động nhưng sai đối tượng.'
                }
              ];

        const selectedIdx = Math.floor(Math.random() * traps.length);
        primaryTrap = traps[selectedIdx];
        const fallbacks = traps.filter((_, idx) => idx !== selectedIdx);
        fallbackTraps = fallbacks.map((item) => `- ${item.name}: ${item.desc}`).join('\n');
        prompt += `> BƯỚC 1 (ƯU TIÊN): Dùng bẫy [${primaryTrap.name}] (${primaryTrap.desc}).\n`;
        prompt += `> BƯỚC 2 (ANTI-BLOCK): Nếu bí, lập tức chuyển sang các bẫy dự phòng:\n${fallbackTraps}\n`;
        prompt += `> BƯỚC 3: Được phép trộn nhiều loại bẫy, miễn là CÓ THẬT và KHÁC TỪ GỐC.\n`;
      } else {
        const traps = [
          { name: 'Lookalikes', desc: 'Sai 1-2 ký tự hoặc phát âm giống.' },
          { name: 'Morphology', desc: 'Cùng gốc nhưng sai tiền/hậu tố.' },
          { name: 'Logic', desc: 'Trái nghĩa hoặc cùng chủ đề.' }
        ];
        const selectedIdx = Math.floor(Math.random() * traps.length);
        primaryTrap = traps[selectedIdx];
        const fallbacks = traps.filter((_, idx) => idx !== selectedIdx);
        fallbackTraps = fallbacks.map((item) => `- ${item.name}: ${item.desc}`).join('\n');
        prompt += `> BƯỚC 1 (ƯU TIÊN): Dùng bẫy [${primaryTrap.name}] (${primaryTrap.desc}).\n`;
        prompt += `> BƯỚC 2: Nếu bí, dùng bẫy dự phòng:\n${fallbackTraps}\n`;
      }
    }

    prompt += `\n[THOUGHT PROCESS]: Điền trường 'reasoning' TRƯỚC TIÊN (Ghi 1 câu ngắn gọn logic tạo bẫy).\n`;

    if (cardOrText && typeof cardOrText === 'object' && cardOrText.grammar_type) {
      const mp = GameAiEngine._getFuzzyMicroPrompt(cardOrText, 'quiz');
      if (mp) prompt += `\n[TARGET GRAMMAR]: ${mp}\n`;
    }
    prompt += GameAiEngine._getLevelContext(mappedLevel, true, foreignLang);

    // Tách riêng mô tả Schema theo ngôn ngữ để khóa cứng đầu ra 2 cột
    const foreignFieldDesc =
      foreignLang === 'zh'
        ? `Trap in CHINESE (Hanzi only). MUST NOT BE "${term}". STRICTLY NO PINYIN, NO ENGLISH, NO VIETNAMESE. STRICTLY NO UNICODE ESCAPING.`
        : `Trap in ENGLISH only. MUST NOT BE "${term}". STRICTLY NO VIETNAMESE, NO CHINESE, NO IPA OR PHONETIC GUIDES.`;

    const vietnameseFieldDesc = definition
      ? `Natural VIETNAMESE translation (Tiếng Việt có dấu) of foreignText. MUST NOT BE "${definition}". STRICTLY NO ENGLISH OR CHINESE.`
      : `Natural VIETNAMESE translation (Tiếng Việt có dấu) of foreignText (NOT "${term}"). STRICTLY NO ENGLISH OR CHINESE.`;

    const itemsSchema = {
      type: 'OBJECT',
      properties: {
        foreignText: { type: 'STRING', description: foreignFieldDesc },
        vietnameseText: { type: 'STRING', description: vietnameseFieldDesc }
      },
      required: ['foreignText', 'vietnameseText']
    };

    const schema = {
      type: 'OBJECT',
      properties: {
        reasoning: { type: 'STRING', description: 'Short reasoning logic.' },
        distractors: { type: 'ARRAY', items: itemsSchema }
      },
      required: ['reasoning', 'distractors']
    };

    const res = await callGeminiApi(prompt, schema, apiKey);
    const parsed = safeParseGeminiResult(res);
    const dists = Array.isArray(parsed?.distractors) ? parsed.distractors : [];

    // ============================================================================
    // TRẠM GÁC HẬU KỲ & BỘ LỌC ĐỘC BẢN 2 CHIỀU (GATEKEEPER 2 CHIỀU - VER 1.2)
    // ============================================================================
    /** @type {Array<{ foreignText: string, vietnameseText: string }>} */
    const validDistractors = [];
    const termKey = normalizeCompareKey(term);
    const textSet = new Set([termKey]);
    const meaningSet = new Set(definition ? [normalizeCompareKey(definition)] : []);

    for (const d of dists) {
      if (!d || typeof d !== 'object') continue;
      const fText = String(d.foreignText || '').trim();
      const vText = String(d.vietnameseText || '').trim();
      if (!fText || !vText) continue;

      // 1A. Kiểm tra rò rỉ ngôn ngữ & phiên âm ở cột NGOẠI NGỮ (`foreignText`)
      if (foreignLang === 'zh' && hasChineseLeak(fText, term)) {
        console.warn('[Gatekeeper] Rò rỉ Pinyin/Latin/Việt trong foreignText (ZH). Chém bỏ:', fText);
        continue;
      }
      if (foreignLang === 'en' && hasEnglishLanguageLeak(fText)) {
        console.warn('[Gatekeeper] Rò rỉ Việt/CJK/IPA trong foreignText (EN). Chém bỏ:', fText);
        continue;
      }

      // 1B. Kiểm tra rò rỉ ngôn ngữ ở cột NGHĨA TIẾNG VIỆT (`vietnameseText`)
      if (hasVietnameseMeaningLeak(vText, fText, foreignLang, type)) {
        console.warn(
          '[Gatekeeper] Rò rỉ Tiếng Anh/CJK/trùng lặp trong vietnameseText. Chém bỏ:',
          fText,
          '|',
          vText
        );
        continue;
      }

      // 2. Kiểm tra Độc bản 2 chiều chuẩn Unicode NFC (2D Uniqueness Check)
      const fKey = normalizeCompareKey(fText);
      const vKey = normalizeCompareKey(vText);
      if (
        !fKey ||
        !vKey ||
        textSet.has(fKey) ||
        meaningSet.has(vKey) ||
        (vKey === termKey && !VI_LOAN_EXEMPTIONS.has(vKey))
      ) {
        console.warn(
          '[Gatekeeper] Phát hiện trùng lặp Cột mốc/Nội bộ. Chém bỏ bẫy:',
          fText,
          '|',
          vText
        );
        continue;
      }

      // Vượt qua trạm gác 2 chiều -> Lưu vào danh sách an toàn và cập nhật Set
      textSet.add(fKey);
      meaningSet.add(vKey);
      validDistractors.push({ foreignText: fText, vietnameseText: vText });
    }

    // 3. Ánh xạ đầu ra theo chiều hỏi (Sự khuyết thiếu sẽ được GameOfflineEngine bù đắp)
    return validDistractors
      .map((d) => {
        if (!isReverse) {
          return { text: d.vietnameseText, meaning: d.foreignText };
        }
        return { text: d.foreignText, meaning: d.vietnameseText };
      })
      .slice(0, safeCount);
  },

  // ============================================================================
  // 3. ĐỘNG CƠ SINH RÁC TRỰC TUYẾN (Scramble Noise) + GATEKEEPER HẬU KIỂM
  // ============================================================================
  /**
   * @param {string} correctText
   * @param {string} lang
   * @param {string} type
   * @param {string} apiKey
   * @param {number} [count=2]
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   */
  ai_getNoise: async function (
    correctText,
    lang,
    type,
    apiKey,
    count = 2,
    level = '',
    topic = '',
    card = null
  ) {
    const cleanText = String(correctText || '').trim();
    if (!cleanText) return [];

    const safeCount = Math.max(1, Number(count) || 2);
    const safeLang = resolveForeignLang(
      { language: card?.language, term: cleanText || card?.term },
      lang,
      level
    );
    const safeTopic = normalizeTopic(topic);
    const mappedLevel = normalizeLevelKey(level, safeLang);

    let prompt = '';
    let microPrompt = '';
    if (card) {
      if (card.grammar_type) {
        const mp = GameAiEngine._getFuzzyMicroPrompt(card, 'scramble');
        if (mp) microPrompt = '\n[TARGET GRAMMAR]: ' + mp + '\n';
      } else {
        microPrompt =
          '\n[CHẨN ĐOÁN NGỮ PHÁP]: Phân tích cấu trúc cốt lõi. Sinh từ rác có thể phá vỡ cấu trúc đó (VD: thừa giới từ, sai liên từ).\n';
      }
    }

    if (type === 'word') {
      if (safeLang === 'zh') {
        prompt = `[NHIỆM VỤ]: Tạo ${safeCount} chữ Hán đơn ngẫu nhiên (cùng bộ thủ hoặc đồng âm, KHÔNG nằm trong từ gốc) với từ gốc: "${cleanText}" để làm nhiễu. CHỈ TRẢ VỀ CHỮ HÁN. BẮT BUỘC Raw UTF-8.`;
      } else {
        prompt = `[NHIỆM VỤ]: Tạo ${safeCount} chữ cái in thường (a-z) ngẫu nhiên làm nhiễu cho từ gốc: "${cleanText}".`;
      }
    } else {
      const langStr = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
      prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
      prompt += `[NHIỆM VỤ]: Tạo ${safeCount} từ vựng rác làm nhiễu (KHÔNG trùng với các từ đã có trong câu gốc).\n`;
      prompt += `[CHIẾN LƯỢC]: CÙNG TỪ LOẠI với các từ trong câu nhưng sai ngữ cảnh, để khi ghép vào sẽ tạo lỗi ngữ pháp.\n\n`;
      if (safeLang === 'zh') prompt += `BẮT BUỘC Raw UTF-8, không dùng \\uXXXX.\n`;
    }

    let injectedRule = '';
    if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierNoiseRule === 'function') {
      const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
      const dataMode = type === 'sentence' ? 'sentence' : 'vocab';
      const ruleStr = SafeIoeDataEngine.getMicroTierNoiseRule(
        targetLang,
        dataMode,
        mappedLevel,
        safeTopic
      );
      if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG RÁC]: ' + ruleStr;
    }

    prompt += microPrompt;
    prompt += injectedRule;
    prompt += GameAiEngine._getLevelContext(mappedLevel, false, safeLang);

    const schema = {
      type: 'OBJECT',
      properties: {
        noise: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'ARRAY OF RANDOM OR MISLEADING WORDS/CHARACTERS.'
        }
      },
      required: ['noise']
    };

    const res = await callGeminiApi(prompt, schema, apiKey);
    const parsed = safeParseGeminiResult(res);
    const rawNoise = Array.isArray(parsed?.noise) ? parsed.noise : [];

    // GATEKEEPER HẬU KIỂM CHO AI_GETNOISE
    const normalizedSource = normalizeCompareKey(cleanText);
    const existingTokenSet = new Set();

    if (safeLang === 'zh') {
      Array.from(cleanText).forEach((ch) => {
        const cleaned = normalizeCompareKey(ch.replace(EDGE_PUNCTUATION_REGEX, ''));
        if (cleaned) existingTokenSet.add(cleaned);
      });
      cleanText.split(/\s+/).forEach((seg) => {
        const cleaned = normalizeCompareKey(seg.replace(EDGE_PUNCTUATION_REGEX, ''));
        if (cleaned) existingTokenSet.add(cleaned);
      });
    } else if (type === 'word') {
      Array.from(cleanText).forEach((ch) => {
        const cleaned = normalizeCompareKey(ch);
        if (cleaned) existingTokenSet.add(cleaned);
      });
    } else {
      cleanText.split(/\s+/).forEach((word) => {
        const cleaned = normalizeCompareKey(word.replace(EDGE_PUNCTUATION_REGEX, ''));
        if (cleaned) existingTokenSet.add(cleaned);
      });
    }

    const seenNoise = new Set();
    /** @type {string[]} */
    const validNoise = [];

    for (const item of rawNoise) {
      if (validNoise.length >= safeCount) break;
      let token = item !== null && item !== undefined ? String(item).trim() : '';
      if (!token) continue;

      if (safeLang === 'zh') {
        if (hasChineseLeak(token, cleanText)) continue;
        if (type === 'word' && Array.from(token).length !== 1) continue;
      } else if (type === 'word') {
        token = token.toLowerCase();
        if (!/^[a-z]$/.test(token)) continue;
      } else if (hasEnglishLanguageLeak(token)) {
        continue;
      }

      const stripped = token.replace(EDGE_PUNCTUATION_REGEX, '') || token;
      const tokenKey = normalizeCompareKey(stripped);
      if (!tokenKey) continue;

      if (existingTokenSet.has(tokenKey) || seenNoise.has(tokenKey)) continue;
      if (safeLang === 'zh' && type !== 'word' && normalizedSource.includes(tokenKey)) {
        continue;
      }

      seenNoise.add(tokenKey);
      validNoise.push(token);
    }

    return validNoise.slice(0, safeCount);
  },

  // ============================================================================
  // 4. ĐỘNG CƠ ĐỤC LỖ TRỰC TUYẾN (Cloze Mask) + TỰ PHỤC HỒI & GATEKEEPER HẬU KIỂM
  // ============================================================================
  /**
   * @param {string} text
   * @param {string} hintFallback
   * @param {string} lang
   * @param {string} apiKey
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   */
  ai_mask: async function (
    text,
    hintFallback,
    lang,
    apiKey,
    level = '',
    topic = '',
    card = null
  ) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return null;

    const safeLang = resolveForeignLang(
      { language: card?.language, term: cleanText || card?.term },
      lang,
      level
    );
    const safeTopic = normalizeTopic(topic);
    const mappedLevel = normalizeLevelKey(level, safeLang);
    const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
    const langName = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';

    const rand = Math.floor(Math.random() * 100);
    let strategy = 1;
    if (rand >= 35 && rand < 70) strategy = 2;
    else if (rand >= 70) strategy = 3;

    let microPrompt = '';
    if (card) {
      if (card.grammar_type) {
        const mp = GameAiEngine._getFuzzyMicroPrompt(card, 'fill_blank');
        if (mp) {
          microPrompt = '\n[TARGET GRAMMAR]: ' + mp + '\n';
          strategy = 2;
        }
      } else {
        microPrompt =
          '\n[CHẨN ĐOÁN NGỮ PHÁP]: Ưu tiên đục lỗ vị trí ngữ pháp then chốt (liên từ, giới từ, bổ ngữ) thay vì đục lỗ danh/động từ thông thường.\n';
      }
    }

    let prompt = `[SYSTEM]: CLOZE TEST GENERATOR.\n`;
    prompt += `[NHIỆM VỤ]: Tạo câu hỏi ĐIỀN TỪ VÀO CHỖ TRỐNG từ gốc: "${cleanText}". Nghĩa tham khảo: "${
      hintFallback || ''
    }". Ngôn ngữ đích: ${langName}.\n\n`;

    if (strategy === 1) {
      prompt += `[CHIẾN LƯỢC 1: COLLOCATIONS]\n`;
      prompt += `- Chỉ thị: Đục lỗ MỘT TỪ DUY NHẤT cấu thành nên một cụm từ cố định.\n`;
      prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI mà học viên dễ nhầm do thói quen dịch word-by-word.\n`;
      prompt += `- Gợi ý (hint): Dịch nghĩa ngắn gọn của TỪ BỊ ĐỤC LỖ sang tiếng Việt.\n`;
    } else if (strategy === 2) {
      prompt += `[CHIẾN LƯỢC 2: GRAMMAR & COHESION]\n`;
      prompt += `- Chỉ thị: Đục lỗ vị trí ngữ pháp (Giới từ, Mạo từ, Đại từ, Từ nối, Chia thì).\n`;
      prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI nhưng sai logic/cấu trúc.\n`;
      prompt += `- Gợi ý (hint): Giải thích ngắn gọn bằng Tiếng Việt tại sao dùng từ này (VD: "Đi với danh từ X").\n`;
    } else {
      prompt += `[CHIẾN LƯỢC 3: PARAPHRASING]\n`;
      prompt += `- Chỉ thị: Đục lỗ Tính từ, Động từ, hoặc Danh từ cốt lõi.\n`;
      prompt += `- Nhiễu: 3 từ hợp lệ ngữ pháp nhưng sai ý nghĩa ngữ cảnh.\n`;
      prompt += `- Gợi ý (hint): KHÔNG DỊCH TIẾNG VIỆT. Viết lại (paraphrase) từ bị đục bằng từ đồng nghĩa (synonyms) BẰNG CHÍNH NGÔN NGỮ ĐÍCH (${langName}).\n`;
    }

    prompt += `\n[QUY TẮC ĐỤC LỖ]:\n`;
    prompt += `- Thay thế từ bị đục bằng CHÍNH XÁC: "[__________]" (10 dấu gạch dưới).\n`;
    prompt += `- Giữ nguyên dấu câu xung quanh.\n`;
    if (safeLang === 'zh') prompt += `- ABSOLUTELY NO UNICODE ESCAPING. Return raw UTF-8.\n`;

    let injectedRule = '';
    if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierClozeRule === 'function') {
      const dataMode = 'sentence';
      const ruleStr = SafeIoeDataEngine.getMicroTierClozeRule(
        targetLang,
        dataMode,
        mappedLevel,
        safeTopic
      );
      if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG BỔ SUNG]: ' + ruleStr;
    }

    prompt += microPrompt;
    prompt += injectedRule;
    prompt += GameAiEngine._getLevelContext(mappedLevel, false, safeLang);

    const schema = {
      type: 'OBJECT',
      properties: {
        displaySentence: {
          type: 'STRING',
          description:
            'THE SENTENCE WITH EXACTLY 10 UNDERSCORES [__________] REPLACING THE TARGET WORD.'
        },
        targetWord: {
          type: 'STRING',
          description: 'THE EXACT CORRECT WORD REMOVED FROM THE SENTENCE.'
        },
        distractors: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'ARRAY OF 3 WRONG OPTIONS. MUST BE REAL WORDS.'
        },
        hint: { type: 'STRING', description: 'Hint in Vietnamese or paraphrased target language.' }
      },
      required: ['displaySentence', 'targetWord', 'distractors', 'hint']
    };

    const res = await callGeminiApi(prompt, schema, apiKey);
    const parsed = safeParseGeminiResult(res);
    if (!parsed) return null;

    // TỰ PHỤC HỒI & GATEKEEPER HẬU KIỂM CHO AI_MASK
    let displaySentence = String(parsed.displaySentence || '').trim();
    displaySentence = displaySentence.replace(/\[[\s_]{3,}\]/g, '[__________]');
    if (!displaySentence.includes('[__________]') && /_{4,}/.test(displaySentence)) {
      displaySentence = displaySentence.replace(/_{4,}/, '[__________]');
    }

    const targetWord = String(parsed.targetWord || '').trim();
    const hint = String(parsed.hint || '').trim() || String(hintFallback || '').trim();

    if (!displaySentence || !displaySentence.includes('[__________]') || !targetWord) {
      console.warn(
        '[Gatekeeper:ai_mask] Câu đục lỗ thiếu [__________] hoặc rỗng targetWord:',
        displaySentence
      );
      return null;
    }

    if (safeLang === 'zh' && hasChineseLeak(targetWord, cleanText)) {
      console.warn('[Gatekeeper:ai_mask] targetWord Tiếng Trung rò rỉ Pinyin/Latin:', targetWord);
      return null;
    }
    if (safeLang === 'en' && hasEnglishLanguageLeak(targetWord)) {
      console.warn('[Gatekeeper:ai_mask] targetWord Tiếng Anh rò rỉ IPA/ngôn ngữ:', targetWord);
      return null;
    }

    const rawDistractors = Array.isArray(parsed.distractors) ? parsed.distractors : [];
    const seenKeys = new Set([normalizeCompareKey(targetWord)]);
    /** @type {string[]} */
    const validDistractors = [];

    for (const item of rawDistractors) {
      if (validDistractors.length >= 3) break;
      const dist = item !== null && item !== undefined ? String(item).trim() : '';
      if (!dist) continue;

      if (safeLang === 'zh' && hasChineseLeak(dist, cleanText)) continue;
      if (safeLang === 'en' && hasEnglishLanguageLeak(dist)) continue;

      const distKey = normalizeCompareKey(dist);
      if (!distKey || seenKeys.has(distKey)) continue;

      seenKeys.add(distKey);
      validDistractors.push(dist);
    }

    return {
      ...parsed,
      displaySentence,
      targetWord,
      distractors: validDistractors,
      hint
    };
  }
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).GameAiEngine = GameAiEngine;
}

export default GameAiEngine;