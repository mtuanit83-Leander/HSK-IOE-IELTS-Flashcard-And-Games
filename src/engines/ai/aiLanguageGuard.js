// ============================================================================
// FILE: src/engines/ai/aiLanguageGuard.js
// NGUỒN GỐC: Tầng 3 (Engines/AI) — Giải phẫu src/engines/gameAiEngine.js
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 22:06 (GMT+7)
// NHIỆM VỤ: Mô-đun lõi kiểm định ngôn ngữ 2 chiều (EN / ZH / VI), nhận diện
//           ngôn ngữ gốc 4 tầng, chuẩn hóa cấp độ/chủ đề (Array Armor),
//           đo hình thái ngoại ngữ & dấu câu kết thúc, định tuyến Micro-Prompt
//           mờ khóa ngôn ngữ và giải mã phản hồi JSON an toàn cho cụm
//           `src/engines/ai/*`. (0 export default thừa, Cycle-free DAG).
//           Vá Ver 1.1: Tách `PINYIN_EXCLUSIVE_REGEX` (thanh 1, thanh 3 caron,
//           `ü`) và bộ lọc `hasMultiPinyinToneToken` trong `hasVietnameseMeaningLeak`
//           để chấm dứt 100% báo lỗi oan trên từ Tiếng Việt mang dấu sắc/huyền
//           (`á à é è í ì ó ò ú ù`), đồng thời vẫn chặn triệt để Pinyin rò rỉ.
// ============================================================================

import { parseAiJson } from '../../utils/helpers.js';
import { IoeDataEngine } from '../pedagogyEngine.js';
import { MICRO_PROMPTS } from '../microPrompts.js';

/** @type {any} */
const SafeIoeDataEngine = IoeDataEngine;

/** @type {any} */
const SafeMicroPrompts = MICRO_PROMPTS;

// ============================================================================
// 1. BẢNG ÁNH XẠ & BIỂU THỨC CHÍNH QUY TƯỜNG LỬA NGÔN NGỮ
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

// Các ký tự dấu Tiếng Việt độc quyền (không bao giờ xuất hiện trong Pinyin)
const VI_EXCLUSIVE_DIACRITIC_REGEX =
  /[ạảãâầấậẩẫăằắặẳẵẹẻẽêềếệểễịỉĩọỏõôồốộổỗơờớợởỡụủũưừứựửữỳýỵỷỹđ]/i;

// Trọn bộ nguyên âm Pinyin có dấu thanh điệu (dùng cho tường lửa EN & ZH — cấm mọi dấu Latin)
const PINYIN_TONE_REGEX =
  /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ]/;

// Nhóm nguyên âm Pinyin ĐỘC QUYỀN (thanh 1 ngang, thanh 3 caron khác 'ă' breve Việt, và nhóm ü)
const PINYIN_EXCLUSIVE_REGEX = /[āǎēěīǐōǒūǔǖǘǚǜüĀǍĒĚĪǏŌǑŪǓǕǗǙǛÜ]/;

// Nhóm 10 nguyên âm thanh 2/4 (sắc/huyền) dùng chung giữa Pinyin và Tiếng Việt
const PINYIN_SHARED_TONE_GLOBAL_REGEX = /[áàéèíìóòúùÁÀÉÈÍÌÓÒÚÙ]/g;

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

// Ký tự dấu câu ở 2 đầu token dùng khi so sánh khử trùng lặp (export cho aiWordGamesEngine)
export const EDGE_PUNCTUATION_REGEX = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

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

// Từ vay mượn hợp lệ trong Tiếng Việt (miễn trừ khỏi kiểm định sao chép nguyên bản)
export const VI_LOAN_EXEMPTIONS = new Set([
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

// ============================================================================
// 2. CHUẨN HÓA UNICODE, HÌNH THÁI NGOẠI NGỮ & DẤU CÂU
// ============================================================================

/**
 * Chuẩn hóa chuỗi để so sánh độc bản chuẩn xác (Unicode NFC + gom khoảng trắng + thường hóa).
 * @param {any} str
 * @returns {string}
 */
export const normalizeCompareKey = (str) => {
  if (str === null || str === undefined) return '';
  const compact = String(str).trim().replace(/\s+/g, ' ');
  const normalized =
    typeof compact.normalize === 'function' ? compact.normalize('NFC') : compact;
  return normalized.toLowerCase();
};

/**
 * Đếm đơn vị hình thái ngoại ngữ (số chữ Hán cho ZH, số từ cho EN) dùng cân bằng chiều Ngược & Câu.
 * @param {string} text
 * @param {'en' | 'zh'} foreignLang
 * @returns {number}
 */
export const countForeignUnits = (text, foreignLang) => {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  if (foreignLang === 'zh') {
    const hanziMatches = clean.match(/[\u4e00-\u9fff]/g);
    if (hanziMatches && hanziMatches.length > 0) return hanziMatches.length;
    return Array.from(clean.replace(/\s+/g, '')).length;
  }
  const tokens = clean.split(/\s+/).filter(Boolean);
  return tokens.length;
};

/**
 * Nhận diện quy ước viết hoa/thường cho từ/cụm Tiếng Anh (chống lộ đáp án chiều Đảo ngược).
 * @param {string} text
 * @returns {'upper' | 'capitalized' | 'lower' | 'other'}
 */
export const detectEnglishCasingStyle = (text) => {
  const clean = String(text || '').trim();
  if (!clean) return 'other';
  const letters = clean.match(/[A-Za-z]/g);
  if (!letters || letters.length === 0) return 'other';
  const joined = letters.join('');
  if (joined.length > 1 && joined === joined.toUpperCase()) return 'upper';
  const firstLetter = letters[0];
  if (firstLetter === firstLetter.toUpperCase()) return 'capitalized';
  if (joined === joined.toLowerCase()) return 'lower';
  return 'other';
};

/**
 * Trích xuất dấu câu kết thúc câu văn (`?`, `!`, `.`), chuẩn hóa cả dấu CJK fullwidth.
 * @param {string} text
 * @returns {'?' | '!' | '.' | ''}
 */
export const extractEndingPunctuation = (text) => {
  const clean = String(text || '')
    .trim()
    .replace(/["'”’»)\]]+$/g, '')
    .trim();
  if (!clean) return '';
  const lastChar = clean.charAt(clean.length - 1);
  if (lastChar === '?' || lastChar === '？') return '?';
  if (lastChar === '!' || lastChar === '！') return '!';
  if (lastChar === '.' || lastChar === '。') return '.';
  return '';
};

// ============================================================================
// 3. CHUẨN HÓA CẤP ĐỘ, CHỦ ĐỀ (ARRAY ARMOR) & NHẬN DIỆN SONG NGỮ 4 TẦNG
// ============================================================================

/**
 * Trích xuất chuỗi cấp độ đầu tiên hợp lệ từ chuỗi hoặc mảng Multi-select.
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
 * Chuẩn hóa mã cấp độ (hỗ trợ cả Array từ bộ chọn Multi-select và mã legacy).
 * @param {any} level
 * @param {'en' | 'zh'} [fallbackLang='en']
 * @returns {string}
 */
export const normalizeLevelKey = (level, fallbackLang = 'en') => {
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
 * Chuẩn hóa tham số chủ đề (Vắc-xin Đa nhiệm Array Armor).
 * @param {any} topic
 * @returns {string}
 */
export const normalizeTopic = (topic) => {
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
 * @param {any} [explicitLang='']
 * @param {any} [level='']
 * @returns {'en' | 'zh'}
 */
export const resolveForeignLang = (cardOrText, explicitLang = '', level = '') => {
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

// ============================================================================
// 4. TƯỜNG LỬA KIỂM ĐỊNH RÒ RỈ NGÔN NGỮ 2 CHIỀU (EN / ZH / VI)
// ============================================================================

/**
 * Kiểm tra rò rỉ ký tự phiên âm IPA cho Tiếng Anh
 * (Chặn IPA, [...], /.../, (/.../) nhưng bảo toàn "and/or", "he/she", "24/7", "in / on / at").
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
export const hasEnglishLanguageLeak = (text) => {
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
export const hasChineseLeak = (text, sourceTerm = '') => {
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
 * Phát hiện từ Pinyin ghép dính nhiều âm tiết chỉ gồm thanh 2/4 trong cùng 1 token
 * (VD: "xuéxí", "shìjiè", "zàijiàn"). Trong Tiếng Việt, mỗi âm tiết tách rời tối đa
 * chỉ mang 1 dấu thanh nên bộ lọc này đạt 0% dương tính giả trên từ Tiếng Việt hợp lệ.
 *
 * @param {string} text
 * @returns {boolean}
 */
const hasMultiPinyinToneToken = (text) => {
  if (!text) return false;
  const tokens = text.split(/[\s,.;:!?()[\]{}"'“”‘’/\\|–—-]+/);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok || tok.length < 3) continue;
    if (VI_EXCLUSIVE_DIACRITIC_REGEX.test(tok)) continue;
    const matches = tok.match(PINYIN_SHARED_TONE_GLOBAL_REGEX);
    if (matches && matches.length >= 2) {
      return true;
    }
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
 * - Chặn chữ Hán, Pinyin độc quyền (thanh 1/3/`ü`), Pinyin ghép dính thanh 2/4 và IPA.
 * - Bảo toàn 100% các nguyên âm mang dấu sắc/huyền Tiếng Việt (`quả táo`, `con mèo`, `bàn học`).
 * - Chặn AI sao chép nguyên `foreignText` sang `vietnameseText` (trừ từ vay mượn hợp lệ).
 * - Chặn chuỗi Tiếng Anh thuần hoặc câu văn không có dấu Tiếng Việt.
 *
 * @param {string} vText
 * @param {string} fText
 * @param {'en' | 'zh'} foreignLang
 * @param {string} [dataType='word']
 * @returns {boolean}
 */
export const hasVietnameseMeaningLeak = (vText, fText, foreignLang, dataType = 'word') => {
  const cleanV = String(vText || '').trim();
  if (!cleanV) return true;
  if (
    HANZI_REGEX.test(cleanV) ||
    PINYIN_EXCLUSIVE_REGEX.test(cleanV) ||
    hasMultiPinyinToneToken(cleanV)
  ) {
    return true;
  }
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

// ============================================================================
// 5. GIẢI MÃ JSON AN TOÀN, NGỮ CẢNH TRÌNH ĐỘ & BỘ ĐỊNH TUYẾN MICRO-PROMPT MỜ
// ============================================================================

/**
 * Phân tích phản hồi JSON từ Gemini an toàn, không bao giờ ném lỗi null-reference.
 * @param {any} res
 * @returns {Record<string, any> | null}
 */
export const safeParseGeminiResult = (res) => {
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

/**
 * Dựng chỉ dẫn ngữ cảnh trình độ (CEFR / HSK 3.0) kèm quy tắc mở rộng khi sinh bẫy.
 * @param {any} level
 * @param {boolean} [isForDistractor=false]
 * @param {string} [forcedLang='']
 * @returns {string}
 */
export const getLevelContext = (level, isForDistractor = false, forcedLang = '') => {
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
    instruction +=
      ' [QUY TẮC MỞ RỘNG]: Được phép dùng từ vựng vượt cấp để tạo bẫy. TUYỆT ĐỐI KHÔNG lặp lại từ gốc khi bí ý tưởng!';
  } else {
    instruction += ' Ưu tiên từ vựng/ngữ pháp chuẩn cấp độ này.';
  }
  return instruction;
};

/**
 * Bộ định tuyến Micro-Prompt mờ xuyên cấp độ nhưng khóa cứng ngôn ngữ nguồn (EN vs ZH).
 * @param {any} card
 * @param {string} gameType
 * @returns {string}
 */
export const getFuzzyMicroPrompt = (card, gameType) => {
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
};