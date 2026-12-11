// ============================================================================
// FILE 27b/114: src/engines/exam/examLanguageGuard.js
// NGUỒN GỐC: Tầng 3 - Sóng 4B-1 (Giải phẫu src/engines/exam/index.js Ver 1.4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 05:54 (GMT+7)
// NHIỆM VỤ: Mô-đun kiểm định ngôn ngữ, Array Armor (Level/Topic), gộp lịch sử
//           chống lặp, ghi nhận Token an toàn (R05 = 0), dựng ảnh sạch EN/ZH,
//           đục lỗ Cloze đa ngôn ngữ, Trạm Kiểm định & Tự phục hồi Chiều Đáp án
//           3 Tín hiệu (Normal/Reverse), Trạm Kiểm định Cấu trúc thống nhất và
//           tạo biến dạng an toàn SpotMistake ngoại tuyến.
// ============================================================================

import { AiMemoryManager } from '../../utils/memoryManager.js';
import {
  safeLocalStorageSet,
  shuffleArray,
  buildSmartImageUrl
} from '../../utils/helpers.js';
import { OfflineDistractorEngine } from '../../utils/offlineDistractor.js';
import { hasPositionLockedOption } from '../../utils/aiRuntimeUtils.js';
import { GameAlgoEngine } from '../gameOfflineEngine.js';
import {
  getErrorMessage,
  normalizeCompare,
  escapeRegExp,
  selectUpToFourPreservingCorrect
} from './examChoiceShuffler.js';

// ============================================================================
// 1. HẰNG SỐ NHẬN DIỆN NGÔN NGỮ & DẤU VÂN TAY HÌNH THÁI (PRIVATE)
// ============================================================================

const VI_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const CJK_REGEX = /[\u4e00-\u9fff]/;
const CLOZE_BLANK_REGEX = /(?:_{2,}|\[[\s_]+\]|\(\s*\)|（\s*）)/;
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
 * Kiểm tra chuỗi có dấu Tiếng Việt rõ ràng và không chứa ký tự Hán.
 * @param {any} text
 * @returns {boolean}
 */
const isVietnameseText = (text) => {
  const str = String(text || '').trim();
  if (!str) return false;
  return VI_DIACRITIC_REGEX.test(str) && !CJK_REGEX.test(str);
};

/**
 * Nhận diện dấu vân tay hình thái Tiếng Anh trên chuỗi không dấu Tiếng Việt.
 * Bảo toàn 100% từ/cụm Tiếng Việt không dấu (VD: "Con voi", "Hoa sen", "Xanh lam", "Con ong").
 * @param {any} text
 * @returns {boolean}
 */
const hasEnglishMorphologyFingerprint = (text) => {
  const str = String(text || '').trim();
  if (!str) return false;
  if (VI_DIACRITIC_REGEX.test(str) || CJK_REGEX.test(str)) return false;

  const tokens = str.match(/[A-Za-z]+/g);
  if (!tokens || tokens.length === 0) return false;

  for (let i = 0; i < tokens.length; i++) {
    const rawTok = tokens[i];
    const lower = rawTok.toLowerCase();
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

// ============================================================================
// 2. NỘI SUY NGÔN NGỮ, ARRAY ARMOR, LỊCH SỬ CHỐNG LẶP & GHI NHẬN TOKEN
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

  const track = String(metadata?.track || '')
    .toLowerCase()
    .trim();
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
    const cleaned = [
      ...new Set(topic.map((t) => String(t || '').trim()).filter((t) => !isWildcard(t)))
    ];
    return cleaned;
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
    return String(topic || '')
      .trim()
      .toUpperCase() === 'ANY'
      ? 'ANY'
      : '';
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
  const fromManager =
    safeMemMgr && typeof safeMemMgr.get === 'function' ? safeMemMgr.get() : [];
  /** @type {string[]} */
  const merged = [];
  const seen = new Set();

  /** @param {any} arr */
  const pushUnique = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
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
// 3. ẢNH SẠCH IMAGE QUIZ, ĐỤC LỖ CLOZE & BÙ NHIỄU FILL-BLANK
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
    if (VI_DIACRITIC_REGEX.test(trimmed)) return '';
    if (CJK_REGEX.test(trimmed)) return '';
    return trimmed;
  };

  let query = '';
  if (opt?.isCorrect) {
    query = pickCleanKeyword(data?.image_keyword);
  }
  if (!query) {
    query = pickCleanKeyword(opt?.image_keyword);
  }
  if (!query && targetLang !== 'zh') {
    query = pickCleanKeyword(opt?.text);
  }

  if (query && typeof buildSmartImageUrl === 'function') {
    const smartUrl = buildSmartImageUrl(query, '', 'vocab');
    if (smartUrl) return smartUrl;
  }

  // [S15] Tuyệt đối không bắn chuỗi CJK / Tiếng Việt chưa lọc lên Bing ở fallbackQuery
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

  // Chuẩn hóa mọi biến thể gạch dưới AI hay tự chèn ([____], _____, ___) về đúng 1 token chuẩn
  sentence = sentence.replace(/\[\s*_{2,}\s*\]/g, '[__________]');
  if (!sentence.includes('[__________]') && /_{3,}/.test(sentence)) {
    sentence = sentence.replace(/_{3,}/, '[__________]');
  }

  if (sentence.includes('[__________]') || !targetWord) {
    return sentence;
  }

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

  if (!replaced.includes('[__________]')) {
    replaced = `${sentence} [__________]`;
  }

  return replaced;
};

/**
 * Bù & làm sạch mảng `distractors` cho FillBlank (khử trùng NFC, loại bỏ `targetWord`, luôn đủ 3 nhiễu).
 * @param {any} rawDistractors
 * @param {string} targetWord
 * @param {'en' | 'zh'} targetLang
 * @param {any[]} [localDeck=[]]
 * @returns {string[]}
 */
export const ensureFillBlankDistractors = (
  rawDistractors,
  targetWord,
  targetLang,
  localDeck = []
) => {
  const targetKey = normalizeCompare(targetWord);
  const seen = new Set(targetKey ? [targetKey] : []);
  /** @type {string[]} */
  const cleanList = [];
  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);

  /** @param {any} cand */
  const pushCandidate = (cand) => {
    const text =
      typeof cand === 'object' && cand !== null
        ? String(cand.text || '').trim()
        : String(cand || '').trim();
    if (!text) return;
    const key = normalizeCompare(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    cleanList.push(text);
  };

  if (Array.isArray(rawDistractors)) {
    rawDistractors.forEach(pushCandidate);
  }

  if (cleanList.length < 3 && targetWord) {
    /** @type {any[]} */
    let extra = [];
    if (safeAlgo?.OptionsEngine?.offline_generateOptions) {
      try {
        extra = safeAlgo.OptionsEngine.offline_generateOptions(
          targetWord,
          localDeck,
          targetLang,
          'word',
          5,
          true
        );
      } catch {
        // Bỏ qua lỗi sinh nhiễu offline
      }
    }
    if (Array.isArray(extra)) extra.forEach(pushCandidate);
  }

  if (cleanList.length < 3 && safeOfflineDist?.generate && targetWord) {
    try {
      const extra2 = safeOfflineDist.generate(targetWord, localDeck, targetLang, 'def');
      if (Array.isArray(extra2)) extra2.forEach(pushCandidate);
    } catch {
      // Bỏ qua lỗi fallback distractor
    }
  }

  const emergency =
    targetLang === 'zh' ? ['但是', '因为', '虽然'] : ['however', 'because', 'although'];
  for (let i = 0; i < emergency.length && cleanList.length < 3; i++) {
    pushCandidate(emergency[i]);
  }

  return cleanList.slice(0, 3);
};

// ============================================================================
// 4. TRẠM KIỂM ĐỊNH & TỰ PHỤC HỒI CHIỀU ĐÁP ÁN 3 TÍN HIỆU (NORMAL / REVERSE)
// ============================================================================

/**
 * Kiểm định và tự phục hồi chiều ngôn ngữ phương án cho câu MCQ / Image Quiz.
 * Chặn triệt để lỗi 4 đáp án Tiếng Anh ở chiều Normal và giữ 0% False Positive với Tiếng Việt không dấu.
 * @param {any} data
 * @param {{ targetLang: 'en' | 'zh', isReverse: boolean, isImageQuiz: boolean, isSentenceMode: boolean, isGrammarContext?: boolean, localDeck?: any[] }} opts
 * @returns {any}
 */
export const ensureMcqOrientation = (
  data,
  { targetLang, isReverse, isImageQuiz, isSentenceMode, isGrammarContext = false, localDeck = [] }
) => {
  if (!data || typeof data !== 'object') return data;

  // Xóa cờ hỏng chiều cũ (nếu có) trước khi đánh giá lại
  if ('_orientationCorrupted' in data) {
    delete data._orientationCorrupted;
  }

  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);
  const expectForeign = Boolean(isReverse || isImageQuiz);
  const foreignAnswer = isSentenceMode
    ? String(data.displaySentence || data.term || '').trim()
    : String(data.term || '').trim();
  const vietnameseAnswer = String(data.definition || '').trim();

  // Chuẩn hóa & khử trùng mảng options hiện có theo NFC
  const rawOptions = Array.isArray(data.options) ? data.options : [];
  /** @type {any[]} */
  const normalizedOptions = [];
  const seenKeys = new Set();

  for (let i = 0; i < rawOptions.length; i++) {
    const rawOpt = rawOptions[i];
    const text =
      typeof rawOpt === 'object' && rawOpt !== null
        ? String(rawOpt.text || '').trim()
        : String(rawOpt || '').trim();
    if (!text) continue;
    const key = normalizeCompare(text);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    const isCorrectFlag =
      typeof rawOpt === 'object' && rawOpt !== null
        ? rawOpt.isCorrect === true || String(rawOpt.isCorrect).toLowerCase() === 'true'
        : false;

    normalizedOptions.push({
      ...(typeof rawOpt === 'object' && rawOpt !== null ? rawOpt : {}),
      text,
      isCorrect: isCorrectFlag
    });
  }

  /** @param {any} optText */
  const isForeignOptionText = (optText) => {
    const text = String(optText || '').trim();
    if (!text) return false;
    if (targetLang === 'zh') {
      return CJK_REGEX.test(text) && !VI_DIACRITIC_REGEX.test(text);
    }
    return !VI_DIACRITIC_REGEX.test(text) && !CJK_REGEX.test(text);
  };

  // TÍN HIỆU 1 (Khóa Cloze thật): Chỉ miễn trừ isClozeGrammarMcq khi câu hỏi THỰC SỰ có lỗ trống
  const hasBlankInPrompt =
    CLOZE_BLANK_REGEX.test(String(data.term || '')) ||
    CLOZE_BLANK_REGEX.test(String(data.displaySentence || ''));
  const correctOpt = normalizedOptions.find((o) => o.isCorrect);

  const isClozeGrammarMcq =
    !isReverse &&
    !isImageQuiz &&
    hasBlankInPrompt &&
    Boolean(isGrammarContext || normalizedOptions.length >= 3);

  if (isClozeGrammarMcq) {
    let correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
    if (correctIdx === -1 && data.correctAnswer) {
      const ansKey = normalizeCompare(data.correctAnswer);
      correctIdx = normalizedOptions.findIndex((o) => normalizeCompare(o.text) === ansKey);
    }
    data.options = selectUpToFourPreservingCorrect(normalizedOptions, correctIdx);
    return data;
  }

  // Ở chiều Normal (!expectForeign): kiểm tra xem chính vietnameseAnswer có bị AI trả nhầm sang ngoại ngữ không
  const isDefCorruptedToForeign =
    !expectForeign &&
    Boolean(vietnameseAnswer) &&
    ((targetLang === 'zh' &&
      CJK_REGEX.test(vietnameseAnswer) &&
      !isVietnameseText(vietnameseAnswer)) ||
      (targetLang === 'en' &&
        !isVietnameseText(vietnameseAnswer) &&
        (hasEnglishMorphologyFingerprint(vietnameseAnswer) ||
          (Boolean(foreignAnswer) &&
            normalizeCompare(vietnameseAnswer) === normalizeCompare(foreignAnswer)))));

  const expectedCorrectText = expectForeign
    ? foreignAnswer || vietnameseAnswer
    : vietnameseAnswer || foreignAnswer;

  if (!expectedCorrectText) return data;

  /** @param {any} optText */
  const isOptionLangCompatible = (optText) => {
    const text = String(optText || '').trim();
    if (!text) return false;
    if (expectForeign) return isForeignOptionText(text);
    // Kỳ vọng Tiếng Việt (Normal): chặn chữ Hán & chặn dấu vân tay Tiếng Anh thuần
    if (CJK_REGEX.test(text)) return false;
    if (targetLang === 'en' && !isVietnameseText(text) && hasEnglishMorphologyFingerprint(text)) {
      return false;
    }
    return true;
  };

  // Phát hiện sai chiều ngôn ngữ bằng THUẬT TOÁN 3 TÍN HIỆU
  let isWrongOrientation = false;

  if (normalizedOptions.length > 0) {
    if (expectForeign) {
      const viCount = normalizedOptions.filter((o) => isVietnameseText(o.text)).length;
      const nonZhCount =
        targetLang === 'zh'
          ? normalizedOptions.filter((o) => !CJK_REGEX.test(o.text)).length
          : 0;
      const matchesDefInsteadOfTerm =
        Boolean(correctOpt && vietnameseAnswer && foreignAnswer) &&
        normalizeCompare(vietnameseAnswer) !== normalizeCompare(foreignAnswer) &&
        normalizeCompare(correctOpt.text) === normalizeCompare(vietnameseAnswer);

      if (
        viCount >= 2 ||
        (targetLang === 'zh' && nonZhCount >= 2) ||
        matchesDefInsteadOfTerm ||
        (correctOpt && !isOptionLangCompatible(correctOpt.text))
      ) {
        isWrongOrientation = true;
      }
    } else {
      const matchesTermInsteadOfDef =
        Boolean(correctOpt && vietnameseAnswer && foreignAnswer) &&
        normalizeCompare(vietnameseAnswer) !== normalizeCompare(foreignAnswer) &&
        normalizeCompare(correctOpt.text) === normalizeCompare(foreignAnswer);
      const hasCjkCorrect =
        targetLang === 'zh' && Boolean(correctOpt && CJK_REGEX.test(correctOpt.text));
      const cjkOptionCount = normalizedOptions.filter((o) => CJK_REGEX.test(o.text)).length;

      // TÍN HIỆU 2: Đối chiếu đáp án đúng với vietnameseAnswer (chặn AI giải nghĩa Anh-Anh hoặc ngược chiều)
      const defIsCleanVi = isVietnameseText(vietnameseAnswer);
      const correctMismatchesViDef =
        Boolean(correctOpt && defIsCleanVi) &&
        !isVietnameseText(correctOpt.text) &&
        normalizeCompare(correctOpt.text) !== normalizeCompare(vietnameseAnswer);

      // TÍN HIỆU 3: Đánh giá tập thể 4 phương án + Dấu vân tay hình thái Tiếng Anh (0% False Positive TV không dấu)
      const noViDiacriticCount = normalizedOptions.filter((o) => !isVietnameseText(o.text)).length;
      const enFingerprintCount = normalizedOptions.filter((o) =>
        hasEnglishMorphologyFingerprint(o.text)
      ).length;
      const collectiveEnglishLeak =
        targetLang === 'en' &&
        ((noViDiacriticCount >= Math.max(3, normalizedOptions.length - 1) &&
          enFingerprintCount >= 2) ||
          (isSentenceMode &&
            noViDiacriticCount === normalizedOptions.length &&
            enFingerprintCount >= 1) ||
          (Boolean(correctOpt) && hasEnglishMorphologyFingerprint(correctOpt.text)));

      if (
        matchesTermInsteadOfDef ||
        hasCjkCorrect ||
        cjkOptionCount >= 2 ||
        correctMismatchesViDef ||
        collectiveEnglishLeak ||
        isDefCorruptedToForeign
      ) {
        isWrongOrientation = true;
      }
    }
  }

  // Nếu ở chế độ Normal mà chính `definition` bị AI trả bằng ngoại ngữ (không có nghĩa Tiếng Việt gốc để tái tạo)
  // -> Đánh dấu hỏng chiều để validateRawQuestionData từ chối đạn hỏng và buộc đúc lại sạch
  if (!expectForeign && isDefCorruptedToForeign) {
    data._orientationCorrupted = true;
    return data;
  }

  const expectedKey = normalizeCompare(expectedCorrectText);
  /** @type {any[]} */
  let finalOptions = [];

  if (isWrongOrientation || normalizedOptions.length < 3) {
    /** @type {any[]} */
    const keptWrongs = [];
    const usedKeys = new Set([expectedKey]);

    if (!isWrongOrientation) {
      for (let i = 0; i < normalizedOptions.length; i++) {
        const opt = normalizedOptions[i];
        const key = normalizeCompare(opt.text);
        if (!key || usedKeys.has(key)) continue;
        if (!isOptionLangCompatible(opt.text)) continue;
        usedKeys.add(key);
        keptWrongs.push({ ...opt, isCorrect: false });
      }
    }

    const needed = Math.max(0, 3 - keptWrongs.length);
    if (needed > 0) {
      /** @type {any[]} */
      let generatedDists = [];
      const dataType = isSentenceMode ? 'sentence' : 'word';
      if (safeAlgo?.OptionsEngine?.offline_generateOptions) {
        try {
          generatedDists = safeAlgo.OptionsEngine.offline_generateOptions(
            expectedCorrectText,
            localDeck,
            targetLang,
            dataType,
            needed + 4,
            expectForeign
          );
        } catch {
          // Bỏ qua lỗi sinh nhiễu offline
        }
      }

      if ((!generatedDists || generatedDists.length < needed) && safeOfflineDist?.generate) {
        try {
          const more = safeOfflineDist.generate(
            expectedCorrectText,
            localDeck,
            targetLang,
            expectForeign ? 'def' : 'term'
          );
          if (Array.isArray(more)) generatedDists = [...(generatedDists || []), ...more];
        } catch {
          // Bỏ qua lỗi fallback distractor
        }
      }

      if (Array.isArray(generatedDists)) {
        for (let i = 0; i < generatedDists.length && keptWrongs.length < 3; i++) {
          const d = generatedDists[i];
          const text =
            typeof d === 'object' && d !== null
              ? String(d.text || '').trim()
              : String(d || '').trim();
          const key = normalizeCompare(text);
          if (!key || usedKeys.has(key)) continue;
          if (!isOptionLangCompatible(text)) continue;
          usedKeys.add(key);
          keptWrongs.push({
            text,
            meaning: typeof d === 'object' && d !== null ? d.meaning : undefined,
            isCorrect: false
          });
        }
      }
    }

    // Nếu không gom đủ phương án nhiễu đúng ngôn ngữ sau khi sửa chiều -> đánh dấu hỏng để AI đúc lại
    if (keptWrongs.length < 2) {
      data._orientationCorrupted = true;
      return data;
    }

    const rebuiltOptions = [
      ...keptWrongs.slice(0, 3),
      { text: expectedCorrectText, isCorrect: true }
    ];
    finalOptions = hasPositionLockedOption(rebuiltOptions)
      ? rebuiltOptions
      : shuffleArray(rebuiltOptions);
  } else {
    let correctIdx = normalizedOptions.findIndex((o) => normalizeCompare(o.text) === expectedKey);
    if (correctIdx === -1) {
      correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
    }
    if (correctIdx === -1) {
      normalizedOptions[normalizedOptions.length - 1] = {
        text: expectedCorrectText,
        isCorrect: true
      };
      correctIdx = normalizedOptions.length - 1;
    }

    finalOptions = selectUpToFourPreservingCorrect(normalizedOptions, correctIdx);
  }

  if (isImageQuiz) {
    finalOptions = finalOptions.map((opt) => ({
      ...opt,
      image: buildOptionImageUrl(opt, data, targetLang)
    }));
  }

  data.options = finalOptions;
  return data;
};

// ============================================================================
// 5. TRẠM KIỂM ĐỊNH CẤU TRÚC THỐNG NHẤT & BIẾN DẠNG SPOT-MISTAKE NGOẠI TUYẾN
// ============================================================================

/**
 * Trạm Kiểm định Cấu trúc Thống nhất (chạy trước `_syncMemory` & `_normalizeForMinigame`
 * cho cả Mock Test lẫn 10 Mini-Games).
 * @param {any} data
 * @param {any} rawType
 * @param {boolean} isMinigame
 * @returns {{ valid: boolean, reason?: string }}
 */
export const validateRawQuestionData = (data, rawType, isMinigame) => {
  if (!data || typeof data !== 'object') {
    return { valid: false, reason: 'Dữ liệu câu hỏi bị rỗng hoặc không phải Object.' };
  }

  if (data._orientationCorrupted) {
    return {
      valid: false,
      reason: 'Ảo giác AI: Đáp án và/hoặc định nghĩa sai chiều ngôn ngữ yêu cầu.'
    };
  }

  const tType = String(rawType || '')
    .toLowerCase()
    .trim();
  const isImageQuiz = tType.includes('image_quiz') || tType.includes('imagequiz');
  const isListening = tType.includes('listening');
  const isPronunciation = tType.includes('pronunciation');
  const isSpotMistake = tType.includes('spot_mistake') || tType.includes('spotmistake');
  const isFillBlank = tType.includes('fill_blank') || tType.includes('fillblank');
  const isOddOneOut = tType.includes('odd_one_out') || tType.includes('oddoneout');
  const isScramble = tType.includes('scramble');
  const isMatchMinigame =
    isMinigame && (tType === 'match' || tType === 'match_hard' || tType === 'ioe_match');
  const isOptionsBased =
    !isMatchMinigame &&
    (tType.includes('multiple_choice') ||
      tType.includes('quiz') ||
      tType === 'ioe_match' ||
      isImageQuiz ||
      isPronunciation ||
      isListening);

  if (isMatchMinigame) {
    const pairs = Array.isArray(data.correctPairs)
      ? data.correctPairs
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.pairs)
          ? data.pairs
          : [];
    const validPairs = pairs.filter(
      (/** @type {any} */ p) =>
        p && String(p.term || '').trim() && String(p.definition || '').trim()
    );
    if (validPairs.length < 2) {
      return {
        valid: false,
        reason: 'Ảo giác AI: Dữ liệu Nối ô (Match) có ít hơn 2 cặp hợp lệ.'
      };
    }
    if (
      !Array.isArray(data.correctPairs) &&
      !Array.isArray(data.items) &&
      Array.isArray(data.pairs)
    ) {
      data.items = validPairs;
    }
    return { valid: true };
  }

  if (isOptionsBased) {
    if (isListening) {
      if (!String(data.audioScript || '').trim()) {
        return { valid: false, reason: "Ảo giác AI: Thiếu kịch bản âm thanh 'audioScript'." };
      }
      if (!String(data.term || data.question || '').trim()) {
        return { valid: false, reason: "Ảo giác AI: Thiếu câu hỏi nghe hiểu 'term/question'." };
      }
    } else if (!String(data.term || data.displaySentence || '').trim()) {
      return { valid: false, reason: "Ảo giác AI: Thiếu trường 'term' cho câu trắc nghiệm." };
    }

    if (!Array.isArray(data.options) || data.options.length < 3) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'options' rỗng hoặc có ít hơn 3 phương án."
      };
    }
    const cleanOpts = data.options.filter(
      (/** @type {any} */ o) => o && String(o.text || '').trim() !== ''
    );
    if (cleanOpts.length < 3) {
      return {
        valid: false,
        reason: "Ảo giác AI: Nhiều phương án trong 'options' bị trống chữ."
      };
    }
    const uniqueOptKeys = new Set(
      cleanOpts.map((/** @type {any} */ o) => normalizeCompare(o.text)).filter(Boolean)
    );
    if (uniqueOptKeys.size < 3) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'options' bị trùng lặp, có ít hơn 3 phương án khác nhau."
      };
    }
    const correctCount = cleanOpts.filter(
      (/** @type {any} */ o) =>
        o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true'
    ).length;
    if (correctCount === 0) {
      return { valid: false, reason: "Ảo giác AI: Không có phương án nào mang 'isCorrect: true'." };
    }
    if (correctCount > 1) {
      return {
        valid: false,
        reason: `Ảo giác AI: Có ${correctCount} phương án cùng mang 'isCorrect: true' (chỉ cho phép duy nhất 1).`
      };
    }
    return { valid: true };
  }

  if (isSpotMistake) {
    const ws = String(data.wrongSentence || '').trim();
    const ww = String(data.wrongWord || '').trim();
    const corr = String(data.correction || '').trim();
    if (!ws || !ww || !corr) {
      return {
        valid: false,
        reason: "Ảo giác AI: Thiếu 'wrongSentence', 'wrongWord' hoặc 'correction'."
      };
    }
    if (normalizeCompare(ww) === normalizeCompare(corr)) {
      return { valid: false, reason: "Ảo giác AI: 'wrongWord' trùng hệt 'correction'." };
    }
    if (!normalizeCompare(ws).includes(normalizeCompare(ww))) {
      return {
        valid: false,
        reason: "Ảo giác AI: 'wrongWord' không tồn tại bên trong 'wrongSentence'."
      };
    }
    return { valid: true };
  }

  if (isFillBlank) {
    const ds = String(data.displaySentence || '').trim();
    const tw = String(data.targetWord || '').trim();
    if (!ds || !tw || !ds.includes('[__________]')) {
      return {
        valid: false,
        reason: "Ảo giác AI: Thiếu 'displaySentence' (chứa lỗ trống) hoặc 'targetWord'."
      };
    }
    return { valid: true };
  }

  if (isOddOneOut) {
    if (!Array.isArray(data.words) || data.words.length < 4 || !String(data.oddWord || '').trim()) {
      return {
        valid: false,
        reason: "Ảo giác AI: 'words' có ít hơn 4 từ hoặc thiếu 'oddWord'."
      };
    }
    const uniqueWords = new Set(
      data.words.map((/** @type {any} */ w) => normalizeCompare(w)).filter(Boolean)
    );
    if (uniqueWords.size < 4) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'words' có từ rỗng hoặc bị trùng lặp (cần đủ 4 từ khác nhau)."
      };
    }
    const oddNorm = normalizeCompare(data.oddWord);
    const matchedWord = data.words.find(
      (/** @type {any} */ w) => normalizeCompare(w) === oddNorm
    );
    if (!matchedWord) {
      return { valid: false, reason: "Ảo giác AI: 'oddWord' không nằm trong mảng 'words'." };
    }
    data.oddWord = matchedWord;
    return { valid: true };
  }

  if (isScramble) {
    if (!String(data.term || '').trim()) {
      return { valid: false, reason: "Ảo giác AI: Thiếu trường 'term' cho game Ghép câu." };
    }
    return { valid: true };
  }

  return { valid: true };
};

/**
 * Sinh biến dạng an toàn tối thiểu cho SpotMistake ngoại tuyến nếu `DistortionEngine` trượt.
 * @param {any} term
 * @param {'en' | 'zh'} targetLang
 * @returns {{ wrongSentence: string, wrongWord: string, correction: string, explanation: string }}
 */
export const buildSafeOfflineDistortion = (term, targetLang) => {
  const cleanTerm = String(term || '').trim();
  if (!cleanTerm) {
    return {
      wrongSentence: 'He go to school every day.',
      wrongWord: 'go',
      correction: 'goes',
      explanation: 'Dữ liệu ngoại tuyến (Máy chủ AI quá tải).'
    };
  }

  if (targetLang === 'zh') {
    const chars = Array.from(cleanTerm);
    const targetChar = chars.find((ch) => CJK_REGEX.test(ch)) || chars[0];
    const zhCandidates = ['的', '得', '地', '在', '再', '了', '吗', '吧'];
    const wrongChar =
      zhCandidates.find((ch) => ch !== targetChar && !cleanTerm.includes(ch)) ||
      (targetChar === '的' ? '得' : '的');
    const wrongSentence = cleanTerm.replace(targetChar, wrongChar);
    return {
      wrongSentence,
      wrongWord: wrongChar,
      correction: targetChar,
      explanation: `Lỗi chữ Hán ngoại tuyến: "${wrongChar}" cần sửa thành "${targetChar}".`
    };
  }

  const tokens = cleanTerm.split(/\s+/).filter(Boolean);
  const pickIdx = tokens.findIndex((tok) => /^[A-Za-z]{3,}$/.test(tok.replace(/[^A-Za-z]/g, '')));
  const idx = pickIdx !== -1 ? pickIdx : 0;
  const origToken = tokens[idx];
  const core = origToken.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const mutatedCore = core.endsWith('s') ? core.slice(0, -1) : `${core}s`;
  const wrongToken = core ? origToken.replace(core, mutatedCore) : `${origToken}s`;
  const mutatedTokens = [...tokens];
  mutatedTokens[idx] = wrongToken;

  return {
    wrongSentence: mutatedTokens.join(' '),
    wrongWord: mutatedCore || wrongToken,
    correction: core || origToken,
    explanation: `Lỗi hình thái từ ngoại tuyến: "${mutatedCore || wrongToken}" cần sửa thành "${
      core || origToken
    }".`
  };
};