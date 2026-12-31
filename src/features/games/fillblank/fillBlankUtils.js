// ============================================================================
// FILE: src/features/games/fillblank/fillBlankUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Pure JS Utilities
// PHIÊN BẢN: Ver 1.4
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 22:30 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích Pure JS chuyên biệt cho trò chơi Điền Từ (Fill in the
//           Blank — 0 React, 0 DOM, 0 export default thừa, sạch Knip/tsc/Radar):
//           1. Chuẩn hóa ngôn ngữ EN/ZH (`toSafeLang`), khóa NFC O(1) bỏ dấu
//              gạch chân (`normalizeCompareKey`), cộng dồn token an toàn
//              (`safeAddTotalTokens`, R05 = 0), thay thế mẫu đục lỗ đa độ dài
//              (`DEFAULT_BLANK`, `replaceBlankTokens`) và nhận diện câu/từ
//              (`isSentenceLikeTerm`).
//           2. Kiểm duyệt & chuẩn hóa câu hỏi Điền Từ (`normalizeFillBlankQuestion`),
//              lọc deck sạch chống ô nhiễm khi Resume (`extractCleanBaseCardsFromQueue`,
//              `sanitizeFillBlankDeck`) và chấm điểm EN/ZH + Pinyin 1-1 chuẩn xác
//              (`evaluateFillBlankAnswer` phân biệt chặt dấu `'`, quy đổi nháy cong
//              iOS/Mac & trả cờ `apostropheMismatch`).
//           3. Đóng gói payload Túi Nháp gắn khóa `term` top-level cho cả 3 cổng
//              (`buildFillBlankRetryPayload`), thẻ Sổ Lỗi Sai
//              (`buildFillBlankMistakeCard`) và dữ liệu Thu hoạch AI đủ 12 cột
//              Excel (`buildFillBlankHarvestPayload`).
//           4. Nâng cấp Ver 1.4 (Phase 0A — Multi-Select `contentTiers[]`):
//              - Hợp nhất cấu hình qua `normalizeContentTiers` trong
//                `resolveFillBlankConfig`, trả song song `contentTiers[]` và
//                `contentTier` (`contentTiers[0]`) bảo toàn tương thích ngược
//                100% cho phiên Resume cũ & toàn bộ Unit Tests hiện hành.
//              - Nâng `normalizeFillBlankQuestion` & `buildFillBlankHarvestPayload`
//                ưu tiên bảo toàn và ghi đúng `question.level` thật của từng câu
//                khi trộn nhiều Level × Tier.
//              - Bổ sung `formatFillBlankTierBadge` (bảng màu tĩnh chống JIT purge)
//                cho HUD 1 dòng trên Mobile `360px` (hiện `LOW / MID / HIGH` cho
//                câu AI hoặc `L+M / L+H / M+H / 3 BẬC` cho câu cứu hộ).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { normalizeContentTiers } from '../../../engines/pedagogy/grammarSyllabusEngine.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {'idle' | 'wrong_retry' | 'correct' | 'wrong'} FillBlankCheckStatus
 * @typedef {'low' | 'middle' | 'high'} FillBlankContentTier
 *
 * @typedef {{
 *   targetWord: string,
 *   displaySentence: string,
 *   distractors: string[],
 *   hint: string,
 *   explanation: string,
 *   targetPinyin: string,
 *   origin: Record<string, any> | null,
 *   type?: string,
 *   level?: string,
 *   grammar_type?: string[],
 *   grammarTopicId?: string,
 *   grammarLabel?: string,
 *   contentTier?: FillBlankContentTier | '',
 *   contentTierLabel?: string,
 *   sentenceForm?: string,
 *   isAiGenerated: boolean,
 *   _isRescued: boolean,
 *   [key: string]: any
 * }} FillBlankQuestion
 *
 * @typedef {{
 *   isCorrect: boolean,
 *   matchedViaPinyin: boolean,
 *   apostropheMismatch: boolean,
 *   normTarget: string,
 *   normInput: string
 * }} FillBlankAnswerEvaluation
 *
 * @typedef {{
 *   shortLabel: string,
 *   tooltip: string,
 *   className: string
 * }} FillBlankTierBadge
 *
 * @typedef {{
 *   level: any,
 *   topic: any,
 *   pickedLevel: string,
 *   pickedTopic: string,
 *   safeLevelString: string,
 *   canonicalHarvestLevel: string,
 *   dataMode: 'vocab' | 'sentence',
 *   sourceMode: 'card' | 'ai_pure',
 *   difficulty: string,
 *   isHellMode: boolean,
 *   maxAttempts: number,
 *   contentTiers: FillBlankContentTier[],
 *   contentTier: FillBlankContentTier,
 *   grammarFocusId: string,
 *   aiChallenge: boolean,
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   effectiveAiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   effectiveTimeLimit: number
 * }} ResolvedFillBlankConfig
 */

// ============================================================================
// 1. HẰNG SỐ ĐỤC LỖ, BẢNG MÀU TĨNH BADGE BẬC KIẾN THỨC & CHUẨN HÓA NỀN TẢNG
// ============================================================================

export const DEFAULT_BLANK = '[__________]';

const BLANK_TOKEN_REGEX = /\[_{2,}\]/g;
const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
const LATIN_ONLY_REGEX = /^[a-zA-Z\s']+$/;
const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07`´]/g;
const UNICODE_HYPHEN_REGEX = /[\u2010-\u2015\u2212]/g;
const EN_NON_ANSWER_CHAR_REGEX = /[^\p{L}\p{N}'\-\s]/gu;

/**
 * Bảng màu tĩnh cho pill đơn bậc (`low` / `middle` / `high`) chống Tailwind JIT purge.
 * @type {Record<FillBlankContentTier, FillBlankTierBadge>}
 */
const SINGLE_TIER_BADGE_MAP = {
  low: {
    shortLabel: 'LOW',
    tooltip: 'Độ sâu kiến thức: Low (Nền tảng)',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  middle: {
    shortLabel: 'MID',
    tooltip: 'Độ sâu kiến thức: Middle (Chuẩn trọng tâm)',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  high: {
    shortLabel: 'HIGH',
    tooltip: 'Độ sâu kiến thức: High (Nâng cao)',
    className: 'bg-purple-50 text-purple-700 border-purple-200'
  }
};

/**
 * Bảng màu tĩnh cho pill tóm tắt đa bậc (khi câu cứu hộ không có bậc đơn cụ thể).
 * @type {Record<string, FillBlankTierBadge>}
 */
const MULTI_TIER_BADGE_MAP = {
  'low+middle': {
    shortLabel: 'L+M',
    tooltip: 'Độ sâu kiến thức: Low + Middle',
    className: 'bg-teal-50 text-teal-700 border-teal-200'
  },
  'low+high': {
    shortLabel: 'L+H',
    tooltip: 'Độ sâu kiến thức: Low + High',
    className: 'bg-violet-50 text-violet-700 border-violet-200'
  },
  'middle+high': {
    shortLabel: 'M+H',
    tooltip: 'Độ sâu kiến thức: Middle + High',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  'low+middle+high': {
    shortLabel: '3 BẬC',
    tooltip: 'Độ sâu kiến thức: Cả 3 bậc (Low + Middle + High)',
    className: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200'
  }
};

/**
 * Chuẩn hóa bậc độ sâu tùy chọn gắn trên đối tượng câu hỏi (giữ `''` nếu không có).
 *
 * @param {any} rawTier
 * @returns {FillBlankContentTier | ''}
 */
const normalizeOptionalContentTier = (rawTier) => {
  const clean = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (clean === 'low' || clean === 'middle' || clean === 'high') {
    return clean;
  }
  return '';
};

/**
 * Chuẩn hóa mã chuyên đề ngữ pháp cố định (`'auto'` cho xoay vòng tự động).
 *
 * @param {any} rawFocusId
 * @returns {string}
 */
const normalizeGrammarFocusId = (rawFocusId) => {
  const clean = String(rawFocusId || '').trim();
  if (!clean) return 'auto';
  const lower = clean.toLowerCase();
  if (lower === 'auto' || lower === 'random' || lower === 'all') {
    return 'auto';
  }
  return clean;
};

/**
 * Chuẩn hóa ngôn ngữ học chỉ chấp nhận `'en' | 'zh'` (R06A = 0).
 *
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
export const toSafeLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa chuỗi phục vụ so sánh khử trùng Unicode NFC (loại bỏ dấu gạch chân kết hợp `\u0332`).
 *
 * @param {any} value
 * @returns {string}
 */
export const normalizeCompareKey = (value) => {
  const raw = String(value ?? '').replace(/\u0332/g, '');
  if (!raw.trim()) return '';
  try {
    return raw.normalize('NFC').trim().toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
};

/**
 * Cộng dồn token AI an toàn qua `Utils.safeLocalStorageSet` (chống NaN, 0 Radar R05).
 *
 * @param {any} usageOrCount
 */
export const safeAddTotalTokens = (usageOrCount) => {
  const delta =
    typeof usageOrCount === 'number'
      ? usageOrCount
      : Number(usageOrCount?.totalTokenCount);
  if (!Number.isFinite(delta) || delta <= 0) return;

  try {
    const rawPrev =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsedPrev = parseInt(String(rawPrev || '0'), 10);
    const prevSafe =
      Number.isFinite(parsedPrev) && parsedPrev >= 0 ? parsedPrev : 0;
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(
        'fc_total_tokens',
        String(prevSafe + Math.round(delta))
      );
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

/**
 * Thay thế mọi mẫu đục lỗ `[________]` / `[__________]` bằng chuỗi đích an toàn.
 *
 * @param {string} sentence
 * @param {string} replacement
 * @returns {string}
 */
export const replaceBlankTokens = (sentence, replacement) => {
  const safeSentence = typeof sentence === 'string' ? sentence : '';
  const safeReplacement = typeof replacement === 'string' ? replacement : '';
  if (!safeSentence) return safeReplacement;

  BLANK_TOKEN_REGEX.lastIndex = 0;
  if (!BLANK_TOKEN_REGEX.test(safeSentence)) {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    return safeSentence;
  }
  BLANK_TOKEN_REGEX.lastIndex = 0;
  const replaced = safeSentence.replace(
    BLANK_TOKEN_REGEX,
    () => safeReplacement
  );
  BLANK_TOKEN_REGEX.lastIndex = 0;
  return replaced;
};

/**
 * Nhận diện thẻ có dạng câu/cụm dài phù hợp cho AI đục lỗ (Cloze).
 *
 * @param {string} term
 * @param {'en' | 'zh' | string} safeLang
 * @returns {boolean}
 */
export const isSentenceLikeTerm = (term, safeLang) => {
  const clean = String(term || '').trim();
  if (!clean) return false;
  if (toSafeLang(safeLang) === 'zh') {
    const cjkMatches = clean.match(CJK_CHAR_REGEX);
    return Boolean((cjkMatches && cjkMatches.length >= 4) || clean.length >= 6);
  }
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length >= 3;
};

/**
 * Tính nhãn pill bậc độ sâu kiến thức gọn 1 dòng cho thanh HUD `FillBlankPlayScreen`:
 * - Câu AI hợp lệ có `question.contentTier`: hiển thị đúng bậc đơn của chính câu
 *   đang hiển thị (`LOW` / `MID` / `HIGH`) kèm tooltip chi tiết.
 * - Câu cứu hộ hoặc câu chưa gắn bậc đơn: hiển thị tóm tắt ngắn gọn theo cấu hình
 *   Multi-Select (`LOW`, `MID`, `HIGH`, `L+M`, `L+H`, `M+H`, `3 BẬC`).
 *
 * @param {Record<string, any> | null | undefined} question
 * @param {any} configuredTiers
 * @param {boolean} [isRescued=false]
 * @returns {FillBlankTierBadge}
 */
export const formatFillBlankTierBadge = (
  question,
  configuredTiers,
  isRescued = false
) => {
  const rescuedFlag = Boolean(
    isRescued || question?._isRescued || question?.origin?._isRescued
  );
  const questionTier = !rescuedFlag
    ? normalizeOptionalContentTier(
        question?.contentTier ?? question?.origin?.contentTier
      )
    : '';

  if (questionTier) {
    const base = SINGLE_TIER_BADGE_MAP[questionTier];
    const customLabel = String(
      question?.contentTierLabel || question?.origin?.contentTierLabel || ''
    ).trim();
    return {
      shortLabel: base.shortLabel,
      tooltip: customLabel || base.tooltip,
      className: base.className
    };
  }

  const activeTiers = normalizeContentTiers(configuredTiers);
  if (activeTiers.length === 1) {
    return SINGLE_TIER_BADGE_MAP[activeTiers[0]] || SINGLE_TIER_BADGE_MAP.middle;
  }

  const sig = activeTiers.join('+');
  return MULTI_TIER_BADGE_MAP[sig] || MULTI_TIER_BADGE_MAP['low+middle+high'];
};

// ============================================================================
// 2. CHUẨN HÓA CÂU HỎI, LỌC DECK SẠCH & CHẤM ĐIỂM EN/ZH + PINYIN 1-1
// ============================================================================

/**
 * Chuẩn hóa đối tượng câu hỏi Điền Từ (bọc thép chống rỗng, đồng bộ lỗ trống,
 * Pinyin mục tiêu và bảo toàn trọn vẹn metadata giáo trình ngữ pháp & cấp độ gốc).
 *
 * @param {any} raw
 * @param {Record<string, any> | null} [baseCard=null]
 * @param {'en' | 'zh' | string} [safeLang='en']
 * @returns {FillBlankQuestion | null}
 */
export const normalizeFillBlankQuestion = (
  raw,
  baseCard = null,
  safeLang = 'en'
) => {
  if (!raw || typeof raw !== 'object') return null;

  const activeLang = toSafeLang(safeLang);
  const origin =
    raw.origin && typeof raw.origin === 'object' ? raw.origin : baseCard || null;

  const targetWord = String(
    raw.targetWord || raw.answer || raw.missingWord || origin?.term || ''
  ).trim();
  if (!targetWord) return null;

  let displaySentence = String(
    raw.displaySentence || raw.sentence || raw.question || ''
  ).trim();

  if (!displaySentence) {
    displaySentence = DEFAULT_BLANK;
  } else {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    const hasBlank = BLANK_TOKEN_REGEX.test(displaySentence);
    BLANK_TOKEN_REGEX.lastIndex = 0;

    if (!hasBlank) {
      const lowerSent = displaySentence.toLowerCase();
      const lowerTarget = targetWord.toLowerCase();
      const idx = lowerSent.indexOf(lowerTarget);
      if (idx >= 0) {
        displaySentence =
          displaySentence.slice(0, idx) +
          DEFAULT_BLANK +
          displaySentence.slice(idx + targetWord.length);
      } else {
        displaySentence = DEFAULT_BLANK;
      }
    }
  }

  const rawDistractors = Array.isArray(raw.distractors)
    ? raw.distractors
    : Array.isArray(raw.options)
      ? raw.options
      : [];

  /** @type {string[]} */
  const cleanDistractors = [];
  /** @type {Set<string>} */
  const seen = new Set([normalizeCompareKey(targetWord)]);
  for (let i = 0; i < rawDistractors.length; i += 1) {
    const item = rawDistractors[i];
    const txt =
      typeof item === 'string'
        ? item.trim()
        : item && typeof item === 'object' && typeof item.text === 'string'
          ? item.text.trim()
          : '';
    const key = normalizeCompareKey(txt);
    if (key && !seen.has(key)) {
      seen.add(key);
      cleanDistractors.push(txt);
    }
    if (cleanDistractors.length >= 3) break;
  }

  const hint = String(raw.hint || origin?.definition || '').trim();
  const explanation = String(raw.explanation || origin?.analysis || '').trim();

  // Chỉ lấy Pinyin riêng của targetWord (không lấy bừa Pinyin cả câu dài gây gian lận)
  let targetPinyin = String(
    raw.targetPinyin || raw.wordPinyin || raw.pinyin || ''
  ).trim();
  if (
    !targetPinyin &&
    activeLang === 'zh' &&
    origin?.pronunciation &&
    normalizeCompareKey(origin.term) === normalizeCompareKey(targetWord)
  ) {
    targetPinyin = String(origin.pronunciation).trim();
  }

  // Bảo toàn metadata sư phạm (Chuyên đề Ngữ pháp, Bậc độ sâu & Cấp độ gốc của câu)
  const grammarTopicId = String(
    raw.grammarTopicId || origin?.grammarTopicId || ''
  ).trim();
  const grammarLabel = String(
    raw.grammarLabel || origin?.grammarLabel || ''
  ).trim();
  const contentTier = normalizeOptionalContentTier(
    raw.contentTier ?? raw._contentTier ?? origin?.contentTier ?? origin?._contentTier
  );
  const contentTierLabel = String(
    raw.contentTierLabel || origin?.contentTierLabel || ''
  ).trim();
  const sentenceForm = String(
    raw.sentenceForm || origin?.sentenceForm || ''
  ).trim();
  const resolvedLevel = String(raw.level || origin?.level || '').trim();

  return {
    ...raw,
    targetWord,
    displaySentence,
    distractors: cleanDistractors,
    hint,
    explanation,
    targetPinyin,
    origin,
    ...(resolvedLevel ? { level: resolvedLevel } : {}),
    grammarTopicId,
    grammarLabel,
    contentTier,
    contentTierLabel,
    sentenceForm,
    isAiGenerated: Boolean(raw.isAiGenerated),
    _isRescued: Boolean(raw._isRescued || origin?._isRescued)
  };
};

/**
 * Rút trích duy nhất các thẻ gốc sạch từ băng đạn chưa dùng (tránh trộn câu đã đục lỗ vào deck).
 *
 * @param {any} coordinator
 * @param {string} sourceMode
 * @returns {Array<Record<string, any>>}
 */
export const extractCleanBaseCardsFromQueue = (coordinator, sourceMode) => {
  if (sourceMode === 'ai_pure') return [];
  if (!coordinator || typeof coordinator.getPendingItems !== 'function') {
    return [];
  }
  const pending = coordinator.getPendingItems();
  if (!Array.isArray(pending) || pending.length === 0) return [];

  /** @type {Array<Record<string, any>>} */
  const cleanCards = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (let i = 0; i < pending.length; i += 1) {
    const item = pending[i];
    if (!item || typeof item !== 'object') continue;
    const candidate =
      item.origin && typeof item.origin === 'object' && item.origin.term
        ? item.origin
        : item.term && !item.displaySentence
          ? item
          : null;
    if (!candidate || typeof candidate.term !== 'string') continue;
    const key = normalizeCompareKey(candidate.term);
    if (key && !seen.has(key)) {
      seen.add(key);
      cleanCards.push(candidate);
    }
  }
  return cleanCards;
};

/**
 * Lọc danh sách deck sạch, loại bỏ phần tử hỏng hoặc câu đã đục lỗ bị lưu nhầm từ phiên cũ.
 *
 * @param {any[]} rawList
 * @param {Array<Record<string, any>>} [fallbackCards=[]]
 * @returns {Array<Record<string, any>>}
 */
export const sanitizeFillBlankDeck = (rawList, fallbackCards = []) => {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  /** @type {Array<Record<string, any>>} */
  const result = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (let i = 0; i < rawList.length; i += 1) {
    const entry = rawList[i];
    /** @type {Record<string, any> | null} */
    let card = null;
    if (typeof entry === 'number') {
      card = Array.isArray(fallbackCards) ? fallbackCards[entry] || null : null;
    } else if (entry && typeof entry === 'object') {
      card =
        entry.origin && typeof entry.origin === 'object' && entry.origin.term
          ? entry.origin
          : entry.term
            ? entry
            : null;
    }
    if (!card || typeof card.term !== 'string' || !card.term.trim()) continue;
    const key = normalizeCompareKey(card.term);
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(card);
    }
  }
  return result;
};

/**
 * Chuẩn hóa chuỗi nội bộ để đối khớp đáp án Điền Từ:
 * - Với Tiếng Anh (`en`): bảo toàn dấu nháy đơn `'`, dấu gạch nối `-` và ranh giới
 *   khoảng trắng (phân biệt chặt `Tom's` vs `Toms`, `parents'` vs `parents`,
 *   `it's` vs `its`, `isn't` vs `isnt`, `had left` vs `hadleft`); tự quy đổi mọi
 *   biến thể nháy cong iOS/Mac/fullwidth (`’ ‘ ʼ ＇`) về `'` và bỏ dấu câu rìa.
 * - Với Tiếng Trung (`zh`): giữ nguyên chuẩn đối khớp chữ Hán sạch dấu câu qua
 *   `Utils.advancedNormalize`.
 *
 * @param {string} str
 * @param {'en' | 'zh'} safeLang
 * @returns {string}
 */
const normalizeFillAnswer = (str, safeLang) => {
  const raw = String(str || '');
  if (safeLang === 'en') {
    let normalized = raw;
    try {
      normalized = raw.normalize('NFC');
    } catch {
      normalized = raw;
    }
    return normalized
      .toLowerCase()
      .replace(CURLY_APOSTROPHE_REGEX, "'")
      .replace(UNICODE_HYPHEN_REGEX, '-')
      .replace(EN_NON_ANSWER_CHAR_REGEX, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  let s = raw.toLowerCase();
  if (Utils && typeof Utils.advancedNormalize === 'function') {
    s = Utils.advancedNormalize(s, safeLang);
  } else {
    s = s.replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
  }
  return s.trim();
};

/**
 * Chấm đáp án Điền Từ thuần túy (phân biệt chuẩn dấu nháy đơn `'` cho Tiếng Anh,
 * hỗ trợ đối khớp Pinyin 1-1 qua `Utils.comparePinyin` cho Tiếng Trung và trả cờ
 * `apostropheMismatch` để hướng dẫn người chơi sửa chính xác lỗi dấu `'`).
 *
 * @param {string} inputText
 * @param {FillBlankQuestion | Record<string, any> | null} question
 * @param {'en' | 'zh' | string} [safeLang='en']
 * @returns {FillBlankAnswerEvaluation}
 */
export const evaluateFillBlankAnswer = (
  inputText,
  question,
  safeLang = 'en'
) => {
  const activeLang = toSafeLang(safeLang);
  const trimmedInput = String(inputText || '').trim();
  const targetWord = String(question?.targetWord || '').trim();

  if (!trimmedInput || !targetWord) {
    return {
      isCorrect: false,
      matchedViaPinyin: false,
      apostropheMismatch: false,
      normTarget: '',
      normInput: ''
    };
  }

  const normTarget = normalizeFillAnswer(targetWord, activeLang);
  const normInput = normalizeFillAnswer(trimmedInput, activeLang);

  if (normTarget && normTarget === normInput) {
    return {
      isCorrect: true,
      matchedViaPinyin: false,
      apostropheMismatch: false,
      normTarget,
      normInput
    };
  }

  if (
    activeLang === 'zh' &&
    LATIN_ONLY_REGEX.test(trimmedInput) &&
    question?.targetPinyin &&
    Utils &&
    typeof Utils.comparePinyin === 'function'
  ) {
    const matchedPinyin = Boolean(
      Utils.comparePinyin(trimmedInput, String(question.targetPinyin))
    );
    if (matchedPinyin) {
      return {
        isCorrect: true,
        matchedViaPinyin: true,
        apostropheMismatch: false,
        normTarget,
        normInput
      };
    }
  }

  // Phát hiện sai riêng dấu nháy đơn (') ở Tiếng Anh (VD: toms vs Tom's, isnt vs isn't, parents vs parents')
  const apostropheMismatch = Boolean(
    activeLang === 'en' &&
      normTarget &&
      normInput &&
      (normTarget.includes("'") || normInput.includes("'")) &&
      normTarget.replace(/'/g, '') === normInput.replace(/'/g, '')
  );

  return {
    isCorrect: false,
    matchedViaPinyin: false,
    apostropheMismatch,
    normTarget,
    normInput
  };
};

// ============================================================================
// 3. ĐÓNG GÓI TÚI NHÁP (TERM TOP-LEVEL), SỔ LỖI SAI & KHO THU HOẠCH 12 CỘT
// ============================================================================

/**
 * Đóng gói payload chuẩn cho Túi Nháp (`addToRetryBag('fillblank', ...)`),
 * luôn gắn khóa `term` ở top-level đồng nhất cho cả 3 cổng: sai/skip/timeout, Back & `beforeunload`.
 *
 * @param {FillBlankQuestion | Record<string, any> | null} questionData
 * @returns {Record<string, any> | null}
 */
export const buildFillBlankRetryPayload = (questionData) => {
  if (!questionData || typeof questionData !== 'object') return null;

  const anchorTerm = String(
    questionData.origin?.term ||
      questionData.targetWord ||
      questionData.displaySentence ||
      ''
  ).trim();
  if (!anchorTerm) return null;

  return {
    ...questionData,
    term: anchorTerm
  };
};

/**
 * Đóng gói thẻ Lỗi sai chuẩn cho Sổ tay Lỗi sai (`onLogWrong`) với từ đích được gạch chân `\u0332`.
 *
 * @param {FillBlankQuestion | Record<string, any> | null} question
 * @param {{ safeLevelString?: string, sourceMode?: string }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildFillBlankMistakeCard = (question, ctx = {}) => {
  if (!question || typeof question !== 'object') return null;

  const baseData =
    question.origin && typeof question.origin === 'object'
      ? question.origin
      : {};
  const targetWordStr = String(question.targetWord || '').trim();
  const underlinedTarget = targetWordStr
    ? targetWordStr
        .split('')
        .map((char) => char + '\u0332')
        .join('')
    : '';
  const displayStr = String(question.displaySentence || DEFAULT_BLANK);
  const sentenceWithUnderline = replaceBlankTokens(displayStr, underlinedTarget);
  const fullSentence = replaceBlankTokens(displayStr, targetWordStr);
  const safeLevel = String(
    question.level || baseData.level || ctx.safeLevelString || 'en_level_4'
  );
  const safeSource = String(ctx.sourceMode || 'card');
  const grammarLabel = String(
    question.grammarLabel || baseData.grammarLabel || ''
  ).trim();
  const tags = ['fillblank', safeLevel, safeSource];
  if (grammarLabel) {
    tags.push(grammarLabel);
  }

  return {
    ...baseData,
    id:
      'mistake_' +
      String(Date.now()) +
      '_' +
      Math.random().toString(36).substring(2, 11),
    type: 'mistake',
    term: sentenceWithUnderline || targetWordStr,
    definition:
      baseData.definition ||
      question.hint ||
      'Thử thách Điền Từ (Fill in the Blank)',
    analysis: String(question.explanation || baseData.analysis || ''),
    example: fullSentence,
    tags,
    timestamp: Date.now()
  };
};

/**
 * Xây dựng mảng `grammar_type` sạch cho cột J Excel khi thu hoạch câu Điền Từ AI:
 * ưu tiên `grammarLabel` (kèm bậc `Tier: LOW/MIDDLE/HIGH` nếu có) thay vì nhãn chung.
 *
 * @param {Record<string, any>} question
 * @param {Record<string, any>} origin
 * @returns {string[]}
 */
const buildHarvestGrammarTypes = (question, origin) => {
  /** @type {string[]} */
  const tags = [];
  /** @type {Set<string>} */
  const seen = new Set();

  /** @param {any} rawTag */
  const pushTag = (rawTag) => {
    const clean = String(rawTag || '').trim();
    const key = normalizeCompareKey(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    tags.push(clean);
  };

  const grammarLabel = String(
    question.grammarLabel || origin.grammarLabel || ''
  ).trim();
  const contentTier = normalizeOptionalContentTier(
    question.contentTier ?? origin.contentTier
  );

  if (grammarLabel) {
    pushTag(grammarLabel);
  }
  if (contentTier) {
    pushTag('Tier: ' + contentTier.toUpperCase());
  }

  const rawExisting = Array.isArray(question.grammar_type)
    ? question.grammar_type
    : Array.isArray(origin.grammar_type)
      ? origin.grammar_type
      : [];

  for (let i = 0; i < rawExisting.length; i += 1) {
    const entry = String(rawExisting[i] || '').trim();
    if (!entry) continue;
    // Bỏ nhãn chung chung nếu đã có tên chuyên đề ngữ pháp cụ thể
    if (grammarLabel && normalizeCompareKey(entry) === 'fill in the blank') {
      continue;
    }
    pushTag(entry);
  }

  return tags.length > 0 ? tags : ['Fill in the Blank'];
};

/**
 * Đóng gói dữ liệu thu hoạch AI đủ 12 cột chuẩn Excel cho `harvestSafe`
 * (ưu tiên `question.level` thật khi chơi Multi-Level × Multi-Tier, bổ sung
 * `pronunciation`, `sinoViet`, `image`, ghi `grammarLabel` + bậc `Tier` vào
 * cột `grammar_type` và chặn tuyệt đối `_isRescued`).
 *
 * @param {FillBlankQuestion | Record<string, any> | null} question
 * @param {{ safeLang?: 'en' | 'zh' | string, level?: any, topic?: string }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildFillBlankHarvestPayload = (question, ctx = {}) => {
  if (!question || typeof question !== 'object') return null;
  if (question._isRescued || question.isAiGenerated === false) return null;

  const safeLang = toSafeLang(ctx.safeLang);
  const origin =
    question.origin && typeof question.origin === 'object'
      ? question.origin
      : {};
  const rawLevelForHarvest =
    question.level || origin.level || ctx.level || `${safeLang}_level_4`;
  const canonicalLevel = toCanonicalHarvestLevelKey(rawLevelForHarvest, safeLang);
  const targetWord = String(question.targetWord || '').trim();
  const displaySentence = String(
    question.displaySentence || DEFAULT_BLANK
  ).trim();
  const fullSentence = replaceBlankTokens(displaySentence, targetWord).trim();
  if (!fullSentence || !targetWord) return null;

  const topicText =
    String(ctx.topic || origin.topic || '').trim() || 'General';
  const grammarType = buildHarvestGrammarTypes(question, origin);

  return {
    term: fullSentence,
    definition: String(question.hint || origin.definition || '').trim(),
    pronunciation: String(
      question.targetPinyin || origin.pronunciation || ''
    ).trim(),
    analysis: String(question.explanation || origin.analysis || '').trim(),
    sinoViet: String(origin.sinoViet || '').trim(),
    example: displaySentence,
    image: String(origin.image || '').trim(),
    partOfSpeech: 'Sentence',
    topic: topicText,
    grammar_type: grammarType,
    level: canonicalLevel,
    language: safeLang,
    displaySentence,
    targetWord,
    hint: String(question.hint || '').trim()
  };
};

// ============================================================================
// 4. HỢP NHẤT CẤU HÌNH (MULTI-SELECT TIERS + HELL MODE 2/2/1 + RESUME FALLBACK)
// ============================================================================

/**
 * Hợp nhất cấu hình Điền Từ theo thứ tự ưu tiên chuẩn:
 * `savedState.config` -> `config` -> props phẳng -> mặc định an toàn.
 * - Hỗ trợ đầy đủ mảng Multi-Select `contentTiers[]` qua `normalizeContentTiers`,
 *   đồng thời trả song song `contentTier: contentTiers[0]` và đọc fallback khóa
 *   cũ `contentTier` để tương thích ngược 100% với phiên Resume cũ & Unit Tests.
 * - Bảo toàn chế độ Địa ngục (`difficulty === 'hell'` -> `<= 15s`, `x3` điểm,
 *   `maxAttempts = 1` Sudden Death; `easy`/`hard` -> `maxAttempts = 2`).
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   isAiMode?: boolean,
 *   safeLang?: 'en' | 'zh' | string
 * }} [params={}]
 * @returns {ResolvedFillBlankConfig}
 */
export const resolveFillBlankConfig = (params = {}) => {
  const safeLang = toSafeLang(params.safeLang);
  const resumeCfg =
    params.savedState?.config && typeof params.savedState.config === 'object'
      ? params.savedState.config
      : {};
  const incomingCfg =
    params.config && typeof params.config === 'object' ? params.config : {};

  const rawLevel =
    resumeCfg.level ??
    incomingCfg.level ??
    params.currentLevel ??
    (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4');

  const rawTopic =
    resumeCfg.topic ?? incomingCfg.topic ?? params.currentTopic ?? '';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    rawLevel,
    rawTopic,
    safeLang
  );

  const canonicalHarvestLevel = toCanonicalHarvestLevelKey(
    pickedLevel || safeLevelString,
    safeLang
  );

  const rawSourceMode =
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'card';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSourceMode === 'ai_pure' ? 'ai_pure' : 'card';

  const rawDataMode =
    resumeCfg.dataMode ?? incomingCfg.dataMode ?? params.dataMode ?? 'vocab';
  /** @type {'vocab' | 'sentence'} */
  const dataMode = rawDataMode === 'sentence' ? 'sentence' : 'vocab';

  const difficulty =
    String(resumeCfg.difficulty ?? incomingCfg.difficulty ?? 'normal')
      .trim()
      .toLowerCase() || 'normal';
  const isHellMode = difficulty === 'hell';
  const maxAttempts = isHellMode ? 1 : 2;

  // Chuẩn hóa Multi-Select `contentTiers[]` ưu tiên savedState.config (tương thích ngược `contentTier`)
  const rawTiersInput =
    resumeCfg.contentTiers ??
    resumeCfg.contentTier ??
    incomingCfg.contentTiers ??
    incomingCfg.contentTier;
  const contentTiers = normalizeContentTiers(rawTiersInput);
  const contentTier = contentTiers[0] || 'middle';

  const grammarFocusId = normalizeGrammarFocusId(
    resumeCfg.grammarFocusId ?? incomingCfg.grammarFocusId
  );

  const aiChallenge = Boolean(
    resumeCfg.aiChallenge ?? incomingCfg.aiChallenge ?? false
  );

  const rawExplicitAi =
    resumeCfg.effectiveAiMode ??
    resumeCfg.isAiMode ??
    resumeCfg.aiMode ??
    incomingCfg.effectiveAiMode ??
    incomingCfg.isAiMode ??
    incomingCfg.aiMode ??
    params.isAiMode;

  const effectiveAiMode = Boolean(
    sourceMode === 'ai_pure' ||
      (sourceMode === 'card' && aiChallenge) ||
      rawExplicitAi
  );

  const timerMode = Boolean(
    resumeCfg.timerMode ?? incomingCfg.timerMode ?? false
  );

  const rawLimit = Number(resumeCfg.timeLimit ?? incomingCfg.timeLimit);
  const safeBaseLimit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 30;
  const effectiveTimeLimit = isHellMode
    ? Math.min(15, safeBaseLimit)
    : safeBaseLimit;

  return {
    level: rawLevel,
    topic: rawTopic,
    pickedLevel,
    pickedTopic,
    safeLevelString,
    canonicalHarvestLevel,
    dataMode,
    sourceMode,
    difficulty,
    isHellMode,
    maxAttempts,
    contentTiers,
    contentTier,
    grammarFocusId,
    aiChallenge,
    isAiMode: effectiveAiMode,
    aiMode: effectiveAiMode,
    effectiveAiMode,
    timerMode,
    timeLimit: safeBaseLimit,
    effectiveTimeLimit
  };
};

/**
 * Làm sạch `checkStatus` trước khi lưu/khôi phục phiên chơi:
 * - Diệt Soft-Lock `wrong_retry` khi lưu giữa nhịp 1000ms rung báo sai.
 * - Giữ nguyên bộ giá trị `'idle' | 'correct' | 'wrong'` khớp 100% `FillBlankUI.jsx`.
 *
 * @param {any} rawStatus
 * @returns {'idle' | 'correct' | 'wrong'}
 */
export const sanitizeFillBlankStatusForSave = (rawStatus) => {
  if (rawStatus === 'correct') return 'correct';
  if (rawStatus === 'wrong') return 'wrong';
  return 'idle';
};

/**
 * Khiên chống bẫy React `SyntheticEvent` khi nút UI gọi `onClick={onEndGame}`:
 * Chỉ chấp nhận object thống kê hợp lệ, ngược lại trả về `fallbackStats`.
 *
 * @param {any} statsOverride
 * @param {{ correct?: number, score?: number, time?: number, wrong?: number }} [fallbackStats={}]
 * @returns {{ correct: number, score: number, time: number, wrong: number }}
 */
export const resolveFinalStatsOverride = (
  statsOverride,
  fallbackStats = {}
) => {
  const safeFallback =
    fallbackStats && typeof fallbackStats === 'object' ? fallbackStats : {};
  const isPlainStatsObj = Boolean(
    statsOverride &&
      typeof statsOverride === 'object' &&
      !statsOverride.nativeEvent &&
      typeof statsOverride.preventDefault !== 'function' &&
      (statsOverride.correct !== undefined ||
        statsOverride.wrong !== undefined ||
        statsOverride.score !== undefined ||
        statsOverride.time !== undefined)
  );

  const source = isPlainStatsObj ? statsOverride : safeFallback;
  return {
    correct: Math.max(0, Number(source.correct) || 0),
    score: Math.max(0, Number(source.score) || 0),
    time: Math.max(0, Number(source.time) || 0),
    wrong: Math.max(0, Number(source.wrong) || 0)
  };
};