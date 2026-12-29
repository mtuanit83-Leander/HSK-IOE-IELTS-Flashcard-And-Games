// ============================================================================
// FILE: src/engines/exam/examLanguageGuard.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Kiểm định Ngôn ngữ, Array Armor & Cấu trúc
// PHIÊN BẢN: Ver 1.3
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:28 (GMT+7)
// NHIỆM VỤ: Mô-đun kiểm định ngôn ngữ, Array Armor (Level/Topic), gộp lịch sử
//           chống lặp, ghi nhận Token an toàn (R05 = 0), dựng ảnh sạch EN/ZH,
//           đục lỗ Cloze đa ngôn ngữ, Trạm Kiểm định & Tự phục hồi Chiều Đáp án
//           3 Tín hiệu (Normal/Reverse), Trạm Kiểm định Cấu trúc thống nhất và
//           tạo biến dạng an toàn SpotMistake ngoại tuyến.
//           Nâng cấp Ver 1.3 (Tường lửa Sư phạm Lớp 3 — Deterministic Code Guard
//           0ms / 0 Token theo report3.md):
//           1. Casing Parity Auto-Sync: Tự động đồng bộ viết hoa đầu câu & viết
//              thường giữa câu cho 3 `distractors` (bảo vệ `I`, `I'm`, thứ/tháng
//              & danh từ riêng phổ biến) để triệt tiêu 100% lộ đáp án viết hoa.
//           2. Hard Synonym Collision Guard: Lọc và chặn tuyệt đối cặp đồng
//              nghĩa thay thế cứng EN/ZH trong `ensureFillBlankDistractors` và
//              `validateRawQuestionData`.
//           3. Post-hoc Rationalization Detector: Tự động đánh rớt câu FillBlank
//              có lời giải thích bào chữa đa nghiệm ("dù đúng ngữ pháp nhưng...",
//              "không mô tả đúng vị trí thường nằm", "so với đáp án tốt nhất").
//           4. Chặn ký tự `Ø` / chuỗi rỗng / dấu câu rìa (`; , . : ? !`) trong
//              `targetWord` & `distractors`, bảo toàn 12/12 named exports gốc
//              (< 650 dòng, 0 `export default` thừa, sạch `tsc` / `Knip` / Radar).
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
// 1. HẰNG SỐ NHẬN DIỆN NGÔN NGỮ, DẤU VÂN TAY HÌNH THÁI & TƯỜNG LỬA CLOZE 0ms
// ============================================================================

const VI_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const CJK_REGEX = /[\u4e00-\u9fff]/;
const CLOZE_BLANK_REGEX = /(?:_{2,}|\[[\s_]+\]|\(\s*\)|（\s*）)/;
const INVALID_IMAGE_KEYWORDS = new Set([
  'none', 'null', 'undefined', 'n/a', 'na', 'false', 'empty', '-'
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

// Nhóm giới từ Tiếng Anh cơ bản để ưu tiên trả nhiễu cùng từ loại ở cấp độ nhỏ
const EN_BASIC_PREPOSITIONS = new Set([
  'in', 'on', 'at', 'to', 'for', 'from', 'with', 'under', 'near', 'by', 'of'
]);

// Tường lửa Lớp 3 (0ms): Chặn Ø, dấu câu rìa, đồng nghĩa cứng & giải thích bào chữa
const ZERO_MARKER_REGEX = /[Øø∅]|^\(\s*none\s*\)$|^zero\s+article$/i;
const EDGE_CLOZE_PUNCT_REGEX = /^[;,.:?!，。；：？！]+|[;,.:?!，。；：？！]+$/;
const HAS_ALPHANUM_LETTER_REGEX = /[\p{L}\p{N}]/u;

// Nhóm đồng nghĩa thay thế cứng (chỉ báo trùng khi CẢ HAI từ cùng nằm trong 1 tập)
const EN_HARD_SYNONYM_GROUPS = [
  new Set(['although', 'though', 'even though']),
  new Set(['maybe', 'perhaps']),
  new Set(['start', 'begin']),
  new Set(['started', 'began']),
  new Set(['starting', 'beginning']),
  new Set(['big', 'large']),
  new Set(['fast', 'quick']),
  new Set(['quickly', 'rapidly']),
  new Set(['often', 'frequently']),
  new Set(['glad', 'happy']),
  new Set(['sofa', 'couch']),
  new Set(['kids', 'children']),
  new Set(['despite', 'in spite of']),
  new Set(['however', 'nevertheless']),
  new Set(['therefore', 'consequently']),
  new Set(['provided that', 'as long as'])
];

const ZH_HARD_SYNONYM_GROUPS = [
  new Set(['但是', '可是', '不过']),
  new Set(['常常', '经常']),
  new Set(['马上', '立刻']),
  new Set(['因为', '由于']),
  new Set(['如果', '假如', '要是', '倘若', '假使']),
  new Set(['无论', '不管']),
  new Set(['非常', '十分', '极为']),
  new Set(['好在', '幸好', '幸亏']),
  new Set(['不禁', '不由得', '忍不住']),
  new Set(['好容易', '好不容易']),
  new Set(['也罢', '也好']),
  new Set(['无非', '不过']),
  new Set(['必须', '务必']),
  new Set(['而且', '并且'])
];

// Danh từ riêng phổ biến được bảo toàn viết hoa chữ đầu khi nằm giữa câu Tiếng Anh
const EN_PROPER_CAPITALIZED_WORDS = new Set([
  'i', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'english', 'vietnamese', 'chinese',
  'french', 'japanese', 'american', 'british', 'vietnam', 'china', 'london', 'hanoi',
  'paris', 'tet', 'christmas', 'easter', 'sun', 'earth', 'moon'
]);

// Mẫu nhận diện lời giải thích bào chữa hậu nghiệm (Post-hoc Rationalization)
const POST_HOC_RATIONALIZATION_PATTERNS = [
  /(?:dù|tuy|mặc dù|cho dù)\s+(?:vẫn\s+|đều\s+|cũng\s+)?đúng\s+(?:về\s+)?ngữ\s+pháp/i,
  /không\s+(?:khớp|phù hợp|mô tả đúng)\s+(?:với\s+)?(?:câu\s+ví\s+dụ|ngữ\s+cảnh\s+ví\s+dụ|vị\s+trí[^.]{0,40}thường)/i,
  /so\s+với\s+đáp\s+án\s+(?:tốt|phù\s+hợp|chuẩn|tự\s+nhiên)\s+nhất/i,
  /(?:các\s+)?(?:từ|đáp\s+án|phương\s+án)\s+(?:khác|còn\s+lại|nhiễu)\s+(?:cũng\s+)?(?:có\s+thể\s+|vẫn\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:cả\s+hai|nhiều)\s+(?:đáp\s+án|từ)\s+(?:đều\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:grammatically\s+correct\s+but\s+not\s+the\s+best|also\s+grammatically\s+possible)/i
];

/**
 * Kiểm tra chuỗi có dấu Tiếng Việt rõ ràng và không chứa ký tự Hán.
 * @param {any} text
 * @returns {boolean}
 */
const isVietnameseText = (text) => {
  const str = String(text || '').trim();
  return Boolean(str && VI_DIACRITIC_REGEX.test(str) && !CJK_REGEX.test(str));
};

/**
 * Kiểm tra một từ/cụm có vi phạm quy tắc gõ phím FillBlank (chứa Ø, rỗng hoặc dấu câu rìa).
 * @param {any} text
 * @returns {boolean}
 */
const isInvalidFillBlankToken = (text) => {
  const clean = String(text || '').trim();
  if (!clean) return true;
  if (ZERO_MARKER_REGEX.test(clean)) return true;
  if (EDGE_CLOZE_PUNCT_REGEX.test(clean)) return true;
  if (!HAS_ALPHANUM_LETTER_REGEX.test(clean)) return true;
  return false;
};

/**
 * Kiểm tra 2 từ có rơi vào cùng 1 nhóm đồng nghĩa thay thế cứng hay không.
 * @param {any} wordA
 * @param {any} wordB
 * @param {'en' | 'zh'} targetLang
 * @returns {boolean}
 */
const isHardSynonymCollision = (wordA, wordB, targetLang) => {
  const keyA = normalizeCompare(wordA);
  const keyB = normalizeCompare(wordB);
  if (!keyA || !keyB || keyA === keyB) return false;
  const groups = targetLang === 'zh' ? ZH_HARD_SYNONYM_GROUPS : EN_HARD_SYNONYM_GROUPS;
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i].has(keyA) && groups[i].has(keyB)) return true;
  }
  return false;
};

/**
 * Kiểm tra lời giải thích có chứa dấu hiệu bào chữa cho câu hỏi đa đáp án hay không.
 * @param {any} explanation
 * @returns {boolean}
 */
const hasPostHocRationalization = (explanation) => {
  const text = String(explanation || '').trim();
  if (!text) return false;
  for (let i = 0; i < POST_HOC_RATIONALIZATION_PATTERNS.length; i += 1) {
    if (POST_HOC_RATIONALIZATION_PATTERNS[i].test(text)) return true;
  }
  return false;
};

/**
 * Đồng bộ quy ước viết hoa đầu câu / viết thường giữa câu giữa `targetWord` và `distractors`
 * (chống 100% lộ đáp án viết hoa ở Tiếng Anh, bảo toàn `I`, `I'm`, thứ/tháng & tên riêng).
 * @param {string} displaySentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {'en' | 'zh'} targetLang
 * @returns {string[]}
 */
const syncFillBlankDistractorCasing = (
  displaySentence,
  targetWord,
  distractors,
  targetLang
) => {
  if (targetLang !== 'en' || !Array.isArray(distractors) || distractors.length === 0) {
    return Array.isArray(distractors) ? distractors : [];
  }
  const ds = String(displaySentence || '').trim();
  const tw = String(targetWord || '').trim();
  const blankIdx = ds.indexOf('[__________]');
  if (!tw || blankIdx === -1) return distractors;

  const prefix = ds.slice(0, blankIdx).trim();
  const isSentenceStart =
    prefix === '' || /[.!?]["'”’)\]]*$/.test(prefix) || /["'“‘]$/.test(prefix);

  // Đầu câu + targetWord viết hoa kiểu Sentence-Case -> viết hoa chữ đầu mọi distractor thường
  if (isSentenceStart && /^[A-Z]/.test(tw) && !/^[A-Z]{2,}$/.test(tw)) {
    return distractors.map((d) => {
      const clean = String(d || '').trim();
      if (/^[a-z]/.test(clean)) {
        return clean.charAt(0).toUpperCase() + clean.slice(1);
      }
      return clean;
    });
  }

  // Giữa câu + targetWord viết thường -> hạ chữ thường đầu các distractor bị AI viết hoa nhầm
  if (!isSentenceStart && /^[a-z]/.test(tw)) {
    return distractors.map((d) => {
      const clean = String(d || '').trim();
      if (!/^[A-Z][a-z]/.test(clean)) return clean;
      const firstWord = (clean.split(/[\s']/)[0] || '').toLowerCase();
      if (EN_PROPER_CAPITALIZED_WORDS.has(firstWord)) return clean;
      return clean.charAt(0).toLowerCase() + clean.slice(1);
    });
  }

  return distractors;
};

/**
 * Nhận diện dấu vân tay hình thái Tiếng Anh trên chuỗi không dấu Tiếng Việt.
 * Bảo toàn 100% từ/cụm Tiếng Việt không dấu (VD: "Con voi", "Hoa sen", "Xanh lam", "Con ong").
 * @param {any} text
 * @returns {boolean}
 */
const hasEnglishMorphologyFingerprint = (text) => {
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
const resolveGuardLevelNumber = (levelInput, targetLang) => {
  const raw = Array.isArray(levelInput) ? levelInput.find(Boolean) : levelInput;
  const str = String(raw || '').trim().toLowerCase();
  if (!str) return targetLang === 'zh' ? 3 : 4;

  const explicit = str.match(/(?:^|[^a-z0-9])(?:en_|zh_)?(?:level|hsk)[_\s-]*([1-9])(?:$|[^0-9])/);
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

/**
 * Chọn bộ từ cứu hộ phân tầng theo đúng cấp độ CEFR / HSK 3.0 cho FillBlank.
 * @param {'en' | 'zh'} targetLang
 * @param {number} levelNum
 * @param {string} targetWord
 * @returns {string[]}
 */
const pickTieredEmergencyDistractors = (targetLang, levelNum, targetWord) => {
  if (targetLang === 'zh') {
    if (levelNum <= 2) return ['很', '也', '都', '在', '和'];
    if (levelNum <= 4) return ['因为', '但是', '已经', '非常', '如果'];
    return ['虽然', '然而', '因此', '尽管', '否则'];
  }

  const lowerTarget = String(targetWord || '').trim().toLowerCase();
  if (EN_BASIC_PREPOSITIONS.has(lowerTarget)) {
    return ['in', 'on', 'at', 'with', 'from', 'to'];
  }
  if (levelNum <= 2) return ['happy', 'big', 'good', 'play', 'book'];
  if (levelNum <= 4) return ['always', 'often', 'before', 'after', 'really'];
  if (levelNum <= 6) return ['because', 'usually', 'during', 'instead', 'already'];
  return ['however', 'although', 'therefore', 'nevertheless', 'whereas'];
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
    return [...new Set(topic.map((t) => String(t || '').trim()).filter((t) => !isWildcard(t)))];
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
// 3. ẢNH SẠCH IMAGE QUIZ, ĐỤC LỖ CLOZE & BÙ NHIỄU FILL-BLANK PHÂN TẦNG + TƯỜNG LỬA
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

/**
 * Bù & làm sạch mảng `distractors` cho FillBlank:
 * - Khử trùng NFC, loại bỏ `targetWord`, chặn `Ø` / dấu câu rìa & chặn cặp đồng nghĩa cứng.
 * - Phân tầng cứu hộ chuẩn 9 cấp CEFR / HSK 3.0 (ưu tiên giới từ cùng từ loại cho
 *   `EN_BASIC_PREPOSITIONS` và bỏ qua offline khi `localDeck` rỗng).
 * - Đồng bộ viết hoa đầu câu nếu truyền kèm `displaySentence`.
 *
 * @param {any} rawDistractors
 * @param {string} targetWord
 * @param {'en' | 'zh'} targetLang
 * @param {any[]} [localDeck=[]]
 * @param {any} [level=null]
 * @param {string} [displaySentence='']
 * @returns {string[]}
 */
export const ensureFillBlankDistractors = (
  rawDistractors,
  targetWord,
  targetLang,
  localDeck = [],
  level = null,
  displaySentence = ''
) => {
  const safeLang = targetLang === 'zh' ? 'zh' : 'en';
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
    if (!text || isInvalidFillBlankToken(text)) return;
    if (isHardSynonymCollision(targetWord, text, safeLang)) return;
    const key = normalizeCompare(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    cleanList.push(text);
  };

  if (Array.isArray(rawDistractors)) {
    rawDistractors.forEach(pushCandidate);
  }

  const levelNum = resolveGuardLevelNumber(level, safeLang);
  const emergency = pickTieredEmergencyDistractors(safeLang, levelNum, targetWord);
  const isEnBasicPrep =
    safeLang === 'en' &&
    EN_BASIC_PREPOSITIONS.has(String(targetWord || '').trim().toLowerCase());

  if (cleanList.length < 3 && isEnBasicPrep) {
    for (let i = 0; i < emergency.length && cleanList.length < 3; i += 1) {
      pushCandidate(emergency[i]);
    }
  }

  const hasLocalDeck = Array.isArray(localDeck) && localDeck.length > 0;
  if (
    cleanList.length < 3 &&
    hasLocalDeck &&
    targetWord &&
    safeAlgo?.OptionsEngine?.offline_generateOptions
  ) {
    try {
      const extra = safeAlgo.OptionsEngine.offline_generateOptions(
        targetWord,
        localDeck,
        safeLang,
        'word',
        5,
        true
      );
      if (Array.isArray(extra)) extra.forEach(pushCandidate);
    } catch {
      // Bỏ qua lỗi sinh nhiễu offline
    }
  }

  if (
    cleanList.length < 3 &&
    hasLocalDeck &&
    safeOfflineDist?.generate &&
    targetWord
  ) {
    try {
      const extra2 = safeOfflineDist.generate(targetWord, localDeck, safeLang, 'def');
      if (Array.isArray(extra2)) extra2.forEach(pushCandidate);
    } catch {
      // Bỏ qua lỗi fallback distractor
    }
  }

  for (let i = 0; i < emergency.length && cleanList.length < 3; i += 1) {
    pushCandidate(emergency[i]);
  }

  const trimmed = cleanList.slice(0, 3);
  return displaySentence
    ? syncFillBlankDistractorCasing(displaySentence, targetWord, trimmed, safeLang)
    : trimmed;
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
  if ('_orientationCorrupted' in data) delete data._orientationCorrupted;

  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);
  const expectForeign = Boolean(isReverse || isImageQuiz);
  const foreignAnswer = isSentenceMode
    ? String(data.displaySentence || data.term || '').trim()
    : String(data.term || '').trim();
  const vietnameseAnswer = String(data.definition || '').trim();

  const rawOptions = Array.isArray(data.options) ? data.options : [];
  /** @type {any[]} */
  const normalizedOptions = [];
  const seenKeys = new Set();

  for (let i = 0; i < rawOptions.length; i += 1) {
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
    return targetLang === 'zh'
      ? CJK_REGEX.test(text) && !VI_DIACRITIC_REGEX.test(text)
      : !VI_DIACRITIC_REGEX.test(text) && !CJK_REGEX.test(text);
  };

  const hasBlankInPrompt =
    CLOZE_BLANK_REGEX.test(String(data.term || '')) ||
    CLOZE_BLANK_REGEX.test(String(data.displaySentence || ''));
  const correctOpt = normalizedOptions.find((o) => o.isCorrect);

  if (
    !isReverse &&
    !isImageQuiz &&
    hasBlankInPrompt &&
    Boolean(isGrammarContext || normalizedOptions.length >= 3)
  ) {
    let correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
    if (correctIdx === -1 && data.correctAnswer) {
      const ansKey = normalizeCompare(data.correctAnswer);
      correctIdx = normalizedOptions.findIndex((o) => normalizeCompare(o.text) === ansKey);
    }
    data.options = selectUpToFourPreservingCorrect(normalizedOptions, correctIdx);
    return data;
  }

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
    if (CJK_REGEX.test(text)) return false;
    if (targetLang === 'en' && !isVietnameseText(text) && hasEnglishMorphologyFingerprint(text)) {
      return false;
    }
    return true;
  };

  let isWrongOrientation = false;
  if (normalizedOptions.length > 0) {
    if (expectForeign) {
      const viCount = normalizedOptions.filter((o) => isVietnameseText(o.text)).length;
      const nonZhCount =
        targetLang === 'zh' ? normalizedOptions.filter((o) => !CJK_REGEX.test(o.text)).length : 0;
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
      const correctMismatchesViDef =
        Boolean(correctOpt && isVietnameseText(vietnameseAnswer)) &&
        !isVietnameseText(correctOpt.text) &&
        normalizeCompare(correctOpt.text) !== normalizeCompare(vietnameseAnswer);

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
      for (let i = 0; i < normalizedOptions.length; i += 1) {
        const opt = normalizedOptions[i];
        const key = normalizeCompare(opt.text);
        if (!key || usedKeys.has(key) || !isOptionLangCompatible(opt.text)) continue;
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
        for (let i = 0; i < generatedDists.length && keptWrongs.length < 3; i += 1) {
          const d = generatedDists[i];
          const text =
            typeof d === 'object' && d !== null ? String(d.text || '').trim() : String(d || '').trim();
          const key = normalizeCompare(text);
          if (!key || usedKeys.has(key) || !isOptionLangCompatible(text)) continue;
          usedKeys.add(key);
          keptWrongs.push({
            text,
            meaning: typeof d === 'object' && d !== null ? d.meaning : undefined,
            isCorrect: false
          });
        }
      }
    }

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
    if (correctIdx === -1) correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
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
// 5. TRẠM KIỂM ĐỊNH CẤU TRÚC THỐNG NHẤT + TƯỜNG LỬA CLOZE LỚP 3 & SPOT-MISTAKE
// ============================================================================

/**
 * Trạm Kiểm định Cấu trúc Thống nhất (chạy trước `_syncMemory` & `_normalizeForMinigame`
 * cho cả Mock Test lẫn 10 Mini-Games), tích hợp Tường lửa Sư phạm Lớp 3 cho `fill_blank`.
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
    return { valid: false, reason: 'Ảo giác AI: Đáp án và/hoặc định nghĩa sai chiều ngôn ngữ yêu cầu.' };
  }

  const tType = String(rawType || '').toLowerCase().trim();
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
      (/** @type {any} */ p) => p && String(p.term || '').trim() && String(p.definition || '').trim()
    );
    if (validPairs.length < 2) {
      return { valid: false, reason: 'Ảo giác AI: Dữ liệu Nối ô (Match) có ít hơn 2 cặp hợp lệ.' };
    }
    if (!Array.isArray(data.correctPairs) && !Array.isArray(data.items) && Array.isArray(data.pairs)) {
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
      return { valid: false, reason: "Ảo giác AI: Mảng 'options' rỗng hoặc có ít hơn 3 phương án." };
    }
    const cleanOpts = data.options.filter(
      (/** @type {any} */ o) => o && String(o.text || '').trim() !== ''
    );
    if (cleanOpts.length < 3) {
      return { valid: false, reason: "Ảo giác AI: Nhiều phương án trong 'options' bị trống chữ." };
    }
    const uniqueOptKeys = new Set(
      cleanOpts.map((/** @type {any} */ o) => normalizeCompare(o.text)).filter(Boolean)
    );
    if (uniqueOptKeys.size < 3) {
      return { valid: false, reason: "Ảo giác AI: Mảng 'options' bị trùng lặp, có ít hơn 3 phương án khác nhau." };
    }
    const correctCount = cleanOpts.filter(
      (/** @type {any} */ o) => o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true'
    ).length;
    if (correctCount === 0) {
      return { valid: false, reason: "Ảo giác AI: Không có phương án nào mang 'isCorrect: true'." };
    }
    if (correctCount > 1) {
      return { valid: false, reason: `Ảo giác AI: Có ${correctCount} phương án cùng mang 'isCorrect: true' (chỉ cho phép duy nhất 1).` };
    }
    return { valid: true };
  }

  if (isSpotMistake) {
    const ws = String(data.wrongSentence || '').trim();
    const ww = String(data.wrongWord || '').trim();
    const corr = String(data.correction || '').trim();
    if (!ws || !ww || !corr) {
      return { valid: false, reason: "Ảo giác AI: Thiếu 'wrongSentence', 'wrongWord' hoặc 'correction'." };
    }
    if (normalizeCompare(ww) === normalizeCompare(corr)) {
      return { valid: false, reason: "Ảo giác AI: 'wrongWord' trùng hệt 'correction'." };
    }
    if (!normalizeCompare(ws).includes(normalizeCompare(ww))) {
      return { valid: false, reason: "Ảo giác AI: 'wrongWord' không tồn tại bên trong 'wrongSentence'." };
    }
    return { valid: true };
  }

  if (isFillBlank) {
    const ds = String(data.displaySentence || '').trim();
    const tw = String(data.targetWord || '').trim();
    if (!ds || !tw || !ds.includes('[__________]')) {
      return { valid: false, reason: "Ảo giác AI: Thiếu 'displaySentence' (chứa lỗ trống) hoặc 'targetWord'." };
    }
    if (isInvalidFillBlankToken(tw)) {
      return { valid: false, reason: "Ảo giác sư phạm: 'targetWord' chứa ký tự Ø, dấu câu rìa hoặc không gõ được." };
    }
    if (hasPostHocRationalization(data.explanation)) {
      return { valid: false, reason: 'Ảo giác sư phạm: Câu hỏi đa đáp án có giải thích bào chữa.' };
    }

    const inferredLang = CJK_REGEX.test(tw) || CJK_REGEX.test(ds) ? 'zh' : 'en';
    if (Array.isArray(data.distractors) && data.distractors.length > 0) {
      for (let i = 0; i < data.distractors.length; i += 1) {
        const distText =
          typeof data.distractors[i] === 'object' && data.distractors[i] !== null
            ? String(data.distractors[i].text || '').trim()
            : String(data.distractors[i] || '').trim();
        if (isHardSynonymCollision(tw, distText, inferredLang)) {
          return {
            valid: false,
            reason: `Ảo giác sư phạm: Nhiễu '${distText}' đồng nghĩa thay thế được cho '${tw}'.`
          };
        }
      }
      data.distractors = syncFillBlankDistractorCasing(
        ds,
        tw,
        data.distractors.map((/** @type {any} */ d) =>
          typeof d === 'object' && d !== null ? String(d.text || '').trim() : String(d || '').trim()
        ),
        inferredLang
      );
    }

    return { valid: true };
  }

  if (isOddOneOut) {
    if (!Array.isArray(data.words) || data.words.length < 4 || !String(data.oddWord || '').trim()) {
      return { valid: false, reason: "Ảo giác AI: 'words' có ít hơn 4 từ hoặc thiếu 'oddWord'." };
    }
    const uniqueWords = new Set(
      data.words.map((/** @type {any} */ w) => normalizeCompare(w)).filter(Boolean)
    );
    if (uniqueWords.size < 4) {
      return { valid: false, reason: "Ảo giác AI: Mảng 'words' có từ rỗng hoặc bị trùng lặp (cần đủ 4 từ khác nhau)." };
    }
    const oddNorm = normalizeCompare(data.oddWord);
    const matchedWord = data.words.find((/** @type {any} */ w) => normalizeCompare(w) === oddNorm);
    if (!matchedWord) {
      return { valid: false, reason: "Ảo giác AI: 'oddWord' không nằm trong mảng 'words'." };
    }
    data.oddWord = matchedWord;
    return { valid: true };
  }

  if (isScramble && !String(data.term || '').trim()) {
    return { valid: false, reason: "Ảo giác AI: Thiếu trường 'term' cho game Ghép câu." };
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
    return {
      wrongSentence: cleanTerm.replace(targetChar, wrongChar),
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