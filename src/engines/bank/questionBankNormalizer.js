// ============================================================================
// FILE: src/engines/bank/questionBankNormalizer.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phase 3 (Tách từ questionBankStore.js)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 16:31 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 State, 0 React, 0 DOM, 0 export default thừa ->
//           Knip = 0) chuẩn hóa 3 Schema Kho Đề (`vocab`, `sentence`, `cocoon`)
//           và hợp nhất bản ghi cho Thin Store `questionBankStore.js (Ver 1.2)`:
//           1. Chuẩn hóa ngôn ngữ EN/ZH (`R06A = 0`), khóa lưu trữ 6 Kho Đề,
//              bất biến cấp độ đơn `Item.single` & mảng truy vấn `levels[]`.
//           2. Lossless Round-Trip (`P3-4`) + Chốt D5/E5 (`Ver 1.1`):
//              - Tự dựng `words[4]` từ `[target, ...distractors]` cho
//                `odd_one_out`, và cho `pronunciation` CHỈ KHI không có
//                `raw.options` & `phonetics.length < 4` (bản nhập Excel/Sheet
//                kèm chuỗi `p0 | p1 | p2 | p3`), bảo toàn tuyệt đối nhánh
//                `autoVault` (`words: []`) tránh lệch pha `words`/`phonetics`.
//           3. Authoritative Override Merge (`P3-8`): cho phép nguồn quản trị
//              (`sheet`/`excel` hoặc sửa cùng `id` phi-AI) ghi đè cập nhật nội
//              dung lên bản ghi trùng `exactHash` mà vẫn bảo toàn `playCount`,
//              `lastPlayedAt`, `createdAt` và giữ ổn định `id`.
//           4. Cắt tỉa trần dung lượng `trimBankToCap` bảo vệ 100% nguồn
//              `sheet`/`excel` và hợp nhất `mergeBankArrays` Merge-Safe.
// ============================================================================

import { normalizeContentTiers } from '../pedagogy/grammarSyllabusEngine.js';
import { InstantDedupLedger } from './instantDedupLedger.js';

// ============================================================================
// 1. HẰNG SỐ 6 KHO ĐỀ, TRẦN DUNG LƯỢNG & BIỂU THỨC CHUẨN HÓA
// ============================================================================

export const VALID_BANK_TYPES = /** @type {const} */ ([
  'vocab',
  'sentence',
  'cocoon'
]);

/** @type {Record<'vocab' | 'sentence' | 'cocoon', number>} */
const MAX_ITEMS_BY_TYPE = {
  vocab: 5000,
  sentence: 5000,
  cocoon: 1500
};

const EN_LISTENING_MAX_WORDS = 130;
const ZH_LISTENING_MAX_CHARS = 220;

const CJK_CHAR_REGEX = /[\u4e00-\u9fff]/g;
const BLANK_TOKEN_REGEX = /\[_{2,}\]/g;
const PHONETIC_MARK_REGEX = /[*]|<\/?u>/gi;
const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07]/g;
const OPEN_CLOZE_HINT_REGEX = /\([^()]{1,32}\)/;

/** @type {Record<string, number>} */
const LEGACY_LEVEL_NUM_MAP = {
  kiddie: 1,
  junior_basic: 2,
  junior_advanced: 3,
  discovery_basic: 4,
  discovery_advanced: 5,
  pre_ielts: 6,
  breakthrough: 7,
  academic: 8,
  expert: 9
};

// ============================================================================
// 2. HÀM CHUẨN HÓA NGÔN NGỮ, CẤP ĐỘ, BĂM FNV-1A & CẮT TỈA TRẦN DUNG LƯỢNG
// ============================================================================

/**
 * Chuẩn hóa ngôn ngữ học tuyệt đối về `'en'` hoặc `'zh'` (`R06A = 0`).
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
export const normalizeLang = (rawLang) => {
  const s = String(rawLang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  return s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('hsk')
    ? 'zh'
    : 'en';
};

/**
 * Chuẩn hóa loại kho về `'vocab' | 'sentence' | 'cocoon'`.
 * @param {any} rawBankType
 * @returns {'vocab' | 'sentence' | 'cocoon'}
 */
export const normalizeBankType = (rawBankType) => {
  const s = String(rawBankType || '')
    .trim()
    .toLowerCase();
  if (s === 'sentence' || s === 'cocoon') return s;
  return 'vocab';
};

/**
 * Tạo khóa IndexedDB chuẩn cho 1 trong 6 kho: `fc_qbank_{en|zh}_{vocab|sentence|cocoon}`.
 * @param {any} lang
 * @param {any} bankType
 * @returns {string}
 */
export const buildStorageKey = (lang, bankType) =>
  `fc_qbank_${normalizeLang(lang)}_${normalizeBankType(bankType)}`;

/**
 * Chuẩn hóa 1 mã cấp độ đơn về đúng định dạng `${lang}_level_1..9` (`Item.single`).
 * @param {any} rawLevel
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const normalizeSingleLevel = (rawLevel, lang) => {
  const first = Array.isArray(rawLevel) ? rawLevel[0] : rawLevel;
  const str = String(first || '')
    .trim()
    .toLowerCase();
  const numMatch = str.match(/(?:level_|hsk\s*|_)([1-9])\b|^([1-9])$/);
  if (numMatch) {
    const n = Number(numMatch[1] || numMatch[2]);
    if (n >= 1 && n <= 9) return `${lang}_level_${n}`;
  }
  for (const [kw, num] of Object.entries(LEGACY_LEVEL_NUM_MAP)) {
    if (str.includes(kw)) return `${lang}_level_${num}`;
  }
  return `${lang}_level_4`;
};

/**
 * Chuẩn hóa mảng `levels[]` truy vấn về Set khóa hợp lệ cùng ngôn ngữ.
 * @param {any} rawLevels
 * @param {'en' | 'zh'} lang
 * @returns {Set<string>}
 */
export const normalizeQueryLevelSet = (rawLevels, lang) => {
  /** @type {Set<string>} */
  const out = new Set();
  if (rawLevels === null || rawLevels === undefined) return out;
  const arr = Array.isArray(rawLevels) ? rawLevels : [rawLevels];
  for (let i = 0; i < arr.length; i += 1) {
    const item = arr[i];
    if (item === null || item === undefined) continue;
    const raw = String(item).trim().toLowerCase();
    if (!raw || raw === 'all' || raw === 'any') continue;
    out.add(normalizeSingleLevel(raw, lang));
  }
  return out;
};

/**
 * Chuẩn hóa 1 bậc độ sâu đơn (`'low' | 'middle' | 'high'`).
 * @param {any} rawTier
 * @returns {'low' | 'middle' | 'high'}
 */
const normalizeSingleTier = (rawTier) => normalizeContentTiers(rawTier)[0] || 'middle';

/**
 * Chuẩn hóa chuỗi phục vụ so sánh & băm exactHash đồng nhất với `InstantDedupLedger`.
 * @param {any} text
 * @returns {string}
 */
const normalizeHashText = (text) => {
  if (typeof text !== 'string') return '';
  let s = text;
  try {
    s = s.normalize('NFC');
  } catch {
    // Bỏ qua nếu môi trường không hỗ trợ NFC
  }
  return s
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .replace(PHONETIC_MARK_REGEX, '')
    .toLowerCase()
    .replace(/[.,?!;:"“”()【】《》。，？！；：、]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Băm FNV-1a 64-bit đồng nhất 1:1 với `InstantDedupLedger`.
 * @param {string} rawText
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const computeExactHashSafe = (rawText, lang) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  if (safeLedger && typeof safeLedger.computeExactHash === 'function') {
    const h = safeLedger.computeExactHash(rawText, lang);
    if (typeof h === 'string' && h.length > 0) return h;
  }
  const clean = normalizeHashText(rawText);
  if (!clean) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

/**
 * Trộn Fisher-Yates tạo bản sao mới (không đột biến mảng gốc).
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export const shuffleCopy = (arr) => {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

/**
 * Tạo ID duy nhất cho bản ghi Kho Đề.
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {string}
 */
const generateBankItemId = (lang, bankType) =>
  `qb_${lang}_${bankType.slice(0, 3)}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;

/**
 * Kiểm tra xem 1 bản ghi có thuộc nguồn ưu tiên bảo vệ (Excel / Google Sheets) hay không.
 * @param {any} item
 * @returns {boolean}
 */
const isProtectedSource = (item) =>
  item?.source === 'sheet' || item?.source === 'excel';

/**
 * Cắt tỉa kho khi vượt ngưỡng trần: bảo vệ 100% bản ghi `sheet`/`excel`,
 * chỉ cắt bản ghi `ai`/`legacy` có `playCount` cao nhất & cũ nhất.
 * @param {any[]} items
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {any[]}
 */
export const trimBankToCap = (items, bankType) => {
  const cap = MAX_ITEMS_BY_TYPE[bankType] || 5000;
  if (!Array.isArray(items) || items.length <= cap) return items;

  const protectedItems = items.filter((it) => isProtectedSource(it));
  const otherItems = items.filter((it) => !isProtectedSource(it));
  const budget = Math.max(0, cap - protectedItems.length);

  if (otherItems.length <= budget) {
    return [...protectedItems, ...otherItems];
  }

  otherItems.sort((a, b) => {
    const pcDiff = (Number(a?.playCount) || 0) - (Number(b?.playCount) || 0);
    if (pcDiff !== 0) return pcDiff;
    return (
      (Number(b?.updatedAt || b?.createdAt) || 0) -
      (Number(a?.updatedAt || a?.createdAt) || 0)
    );
  });

  return [...protectedItems, ...otherItems.slice(0, budget)];
};

// ============================================================================
// 3. CHUẨN HÓA SCHEMA 3 LOẠI KHO (VOCAB / SENTENCE / COCOON) — LOSSLESS P3-4
// ============================================================================

/**
 * Khử trùng và làm sạch mảng `distractors` (loại bỏ chuỗi rỗng & bản trùng đáp án đúng).
 * @param {any} rawList
 * @param {string} correctText
 * @param {number} [maxCount=3]
 * @returns {string[]}
 */
const cleanDistractorList = (rawList, correctText, maxCount = 3) => {
  if (!Array.isArray(rawList)) return [];
  const normCorrect = normalizeHashText(correctText);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const result = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const val = rawList[i];
    const txt =
      typeof val === 'string'
        ? val.trim()
        : val && typeof val === 'object' && typeof val.text === 'string'
          ? val.text.trim()
          : '';
    if (!txt) continue;
    const key = normalizeHashText(txt);
    if (!key || key === normCorrect || seen.has(key)) continue;
    seen.add(key);
    result.push(txt);
    if (result.length >= maxCount) break;
  }
  return result;
};

/**
 * Trích xuất đáp án đúng & 3 phương án nhiễu từ mảng `options[]` chuẩn MCQ.
 * @param {any[]} options
 * @returns {{ correctText: string, distractors: string[] }}
 */
const splitMcqOptions = (options) => {
  if (!Array.isArray(options) || options.length === 0) {
    return { correctText: '', distractors: [] };
  }
  let correctText = '';
  /** @type {string[]} */
  const rawWrongs = [];
  for (let i = 0; i < options.length; i += 1) {
    const opt = options[i];
    if (!opt) continue;
    const text =
      typeof opt === 'string' ? opt.trim() : String(opt.text || '').trim();
    if (!text) continue;
    const isCorr =
      typeof opt === 'object' &&
      (opt.isCorrect === true ||
        String(opt.isCorrect || '').trim().toLowerCase() === 'true');
    if (isCorr && !correctText) {
      correctText = text;
    } else {
      rawWrongs.push(text);
    }
  }
  return {
    correctText,
    distractors: cleanDistractorList(rawWrongs, correctText, 3)
  };
};

/**
 * Tái tạo câu hoàn chỉnh từ `displaySentence` (có `[__________]`) và `targetWord`.
 * @param {string} displaySentence
 * @param {string} targetWord
 * @returns {string}
 */
const reconstructFullSentence = (displaySentence, targetWord) => {
  const disp = String(displaySentence || '').trim();
  const target = String(targetWord || '').trim();
  if (!disp) return target;
  if (!target) return disp;
  BLANK_TOKEN_REGEX.lastIndex = 0;
  if (BLANK_TOKEN_REGEX.test(disp)) {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    return disp.replace(BLANK_TOKEN_REGEX, target);
  }
  return disp;
};

/**
 * Đếm số từ (EN) hoặc số chữ Hán (ZH) phục vụ xác định cờ `listeningEligible`.
 * @param {string} text
 * @param {'en' | 'zh'} lang
 * @returns {number}
 */
const countPassageUnits = (text, lang) => {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  if (lang === 'zh') {
    const cjk = clean.match(CJK_CHAR_REGEX);
    return cjk ? cjk.length : clean.replace(/\s+/g, '').length;
  }
  return clean.split(/\s+/).filter(Boolean).length;
};

/**
 * Kiểm định chứng chỉ `pedagogyVerified` cho bản ghi Kho `sentence`.
 * @param {string} blankSentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {string} explanation
 * @returns {boolean}
 */
const computePedagogyVerified = (
  blankSentence,
  targetWord,
  distractors,
  explanation
) => {
  if (!targetWord || !blankSentence) return false;
  BLANK_TOKEN_REGEX.lastIndex = 0;
  if (!BLANK_TOKEN_REGEX.test(blankSentence)) return false;
  if (!Array.isArray(distractors) || distractors.length !== 3) return false;
  return String(explanation || '').trim().length >= 8;
};

/**
 * Xác định loại kho đích (`vocab` / `sentence` / `cocoon`) từ loại câu hỏi & cấu trúc thô.
 * @param {Record<string, any>} rawItem
 * @param {Record<string, any>} ctx
 * @returns {'vocab' | 'sentence' | 'cocoon'}
 */
export const resolveTargetBankType = (rawItem, ctx) => {
  if (
    ctx?.bankType === 'vocab' ||
    ctx?.bankType === 'sentence' ||
    ctx?.bankType === 'cocoon'
  ) {
    return ctx.bankType;
  }
  const t = String(ctx?.type || rawItem?.originType || rawItem?.subType || '')
    .trim()
    .toLowerCase();

  if (
    t.includes('reading') ||
    t.includes('listening') ||
    typeof rawItem?.passage === 'string' ||
    typeof rawItem?.passageText === 'string' ||
    typeof rawItem?.audioScript === 'string'
  ) {
    return 'cocoon';
  }
  if (
    t.includes('fill_blank') ||
    t.includes('fillblank') ||
    t.includes('spot_mistake') ||
    t.includes('spotmistake') ||
    t.includes('scramble') ||
    t.includes('grammar_mcq') ||
    t.includes('sentence_mcq')
  ) {
    return 'sentence';
  }
  if (
    t.includes('odd_one_out') ||
    t.includes('oddoneout') ||
    t.includes('pronunciation') ||
    t.includes('image_quiz') ||
    t.includes('imagequiz') ||
    t.includes('vocab_mcq')
  ) {
    return 'vocab';
  }
  return ctx?.dataMode === 'sentence' ? 'sentence' : 'vocab';
};

/**
 * Dựng bản ghi chuẩn cho Kho `vocab` (`fc_qbank_{en|zh}_vocab`) có hỗ trợ Lossless
 * Round-Trip cho `odd_one_out` & `pronunciation` (Excel/Sheet) đồng thời bảo toàn
 * tuyệt đối nhánh `autoVault` (`words: []`) khi `raw.options` có sẵn `phonetics[4]` (D5/E5).
 * @param {Record<string, any>} raw
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @returns {Record<string, any> | null}
 */
export const buildVocabRecord = (raw, ctx, lang) => {
  const t = String(ctx?.type || raw.subType || '')
    .trim()
    .toLowerCase();
  /** @type {'vocab_mcq' | 'odd_one_out' | 'pronunciation' | 'image_quiz' | 'match'} */
  let subType = 'vocab_mcq';
  if (t.includes('odd_one_out') || t.includes('oddoneout')) subType = 'odd_one_out';
  else if (t.includes('pronunciation')) subType = 'pronunciation';
  else if (t.includes('image_quiz') || t.includes('imagequiz')) subType = 'image_quiz';
  else if (t.includes('match')) subType = 'match';

  const askMode =
    raw.askMode === 'def' ||
    ctx?.askMode === 'def' ||
    ctx?.isReverse ||
    subType === 'image_quiz'
      ? 'def'
      : 'term';
  /** @type {'vi' | 'en' | 'zh'} */
  const optionsLang =
    raw.optionsLang === 'en' || raw.optionsLang === 'zh' || raw.optionsLang === 'vi'
      ? raw.optionsLang
      : subType === 'odd_one_out' ||
          subType === 'pronunciation' ||
          subType === 'image_quiz'
        ? lang
        : askMode === 'def'
          ? lang
          : 'vi';

  const hasRawOptions = Array.isArray(raw.options) && raw.options.length > 0;
  const { correctText, distractors: optDistractors } = splitMcqOptions(raw.options);
  let words = Array.isArray(raw.words)
    ? raw.words.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  let phonetics = Array.isArray(raw.phonetics)
    ? raw.phonetics.map((p) => String(p || '').trim())
    : hasRawOptions && subType === 'pronunciation'
      ? raw.options.map((o) => String(o?.phonetic || o?.ipa || o?.pinyin || '').trim())
      : [];

  let target = String(raw.target || raw.term || raw.oddWord || '').trim();
  if (!target && subType === 'pronunciation' && correctText) target = correctText;
  if (!target && words.length > 0) target = words[0];
  if (!target) return null;

  const definition = String(
    raw.definition ||
      (askMode === 'term' && subType === 'vocab_mcq' ? correctText : '') ||
      ''
  ).trim();
  const distractors = cleanDistractorList(
    Array.isArray(raw.distractors) && raw.distractors.length > 0
      ? raw.distractors
      : optDistractors,
    askMode === 'def' || subType === 'odd_one_out' || subType === 'pronunciation'
      ? target
      : definition || target,
    3
  );

  // Lossless Round-Trip P3-4 + Chốt D5/E5:
  // - `odd_one_out`: luôn tự dựng words[4] từ [target, ...distractors] khi nhập Excel.
  // - `pronunciation`: CHỈ tự dựng words[4] khi không đến từ `raw.options` & chưa có
  //   phonetics[4] (tức luồng Excel/Sheet có chuỗi `p0 | p1 | p2 | p3` căn theo [target, d1..d3]);
  //   luồng `autoVault` từ AI (có `raw.options` nhưng không có `raw.words`) giữ nguyên `words: []`
  //   để `CrossGameAdapter` đi vào nhánh an toàn tránh lệch pha phiên âm.
  if (subType === 'odd_one_out' && words.length < 4 && distractors.length === 3) {
    words = [target, ...distractors];
  } else if (
    subType === 'pronunciation' &&
    !hasRawOptions &&
    words.length < 4 &&
    phonetics.length < 4 &&
    distractors.length === 3
  ) {
    words = [target, ...distractors];
  }

  const rawPronStr = String(raw.pronunciation || raw.ipa || raw.pinyin || '').trim();
  if (
    subType === 'pronunciation' &&
    phonetics.length < 4 &&
    rawPronStr.includes('|')
  ) {
    const splitPh = rawPronStr.split('|').map((p) => p.trim());
    if (splitPh.length >= 4) {
      phonetics = splitPh.slice(0, 4);
    }
  }

  // Văn bản đại diện băm đồng nhất 1:1 với InstantDedupLedger
  let canonicalForHash = target;
  if (subType === 'odd_one_out' && words.length > 0) {
    canonicalForHash = [...words].map((w) => normalizeHashText(w)).filter(Boolean).sort().join('|');
  } else if (subType === 'pronunciation') {
    if (hasRawOptions) {
      canonicalForHash = raw.options
        .map((o) => normalizeHashText(typeof o === 'string' ? o : o?.text || ''))
        .filter(Boolean)
        .sort()
        .join('|');
    } else if (words.length > 0) {
      canonicalForHash = [...words].map((w) => normalizeHashText(w)).filter(Boolean).sort().join('|');
    }
  }

  const exactHash = raw.exactHash || computeExactHashSafe(canonicalForHash, lang);
  if (!exactHash) return null;

  const now = Date.now();
  return {
    id: String(raw.id || generateBankItemId(lang, 'vocab')),
    lang,
    bankType: 'vocab',
    level: normalizeSingleLevel(raw.level || ctx?.level, lang),
    contentTier: normalizeSingleTier(raw.contentTier || ctx?.contentTier),
    source: raw.source || ctx?.source || 'ai',
    exactHash,
    subType,
    askMode,
    optionsLang,
    topic: String(raw.topic || ctx?.topic || 'General').trim() || 'General',
    target,
    definition,
    pronunciation: rawPronStr,
    distractors,
    explanation: String(raw.explanation || raw.analysis || '').trim(),
    imageKeyword: String(raw.imageKeyword || raw.image_keyword || '').trim(),
    partOfSpeech: String(raw.partOfSpeech || '').trim(),
    words,
    phonetics,
    example: String(raw.example || raw.displaySentence || '').trim(),
    playCount: Math.max(0, Number(raw.playCount) || 0),
    lastPlayedAt: Math.max(0, Number(raw.lastPlayedAt) || 0),
    createdAt: Number(raw.createdAt) || now,
    updatedAt: now
  };
};

/**
 * Dựng bản ghi chuẩn cho Kho `sentence` (`fc_qbank_{en|zh}_sentence`).
 * @param {Record<string, any>} raw
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @returns {Record<string, any> | null}
 */
export const buildSentenceRecord = (raw, ctx, lang) => {
  const t = String(ctx?.type || raw.originType || '')
    .trim()
    .toLowerCase();
  /** @type {'fill_blank' | 'spot_mistake' | 'scramble' | 'sentence_mcq' | 'match'} */
  let originType = 'sentence_mcq';
  if (t.includes('fill_blank') || t.includes('fillblank')) originType = 'fill_blank';
  else if (t.includes('spot_mistake') || t.includes('spotmistake')) originType = 'spot_mistake';
  else if (t.includes('scramble')) originType = 'scramble';
  else if (t.includes('match')) originType = 'match';

  const askMode =
    raw.askMode === 'def' || ctx?.askMode === 'def' || ctx?.isReverse ? 'def' : 'term';
  /** @type {'vi' | 'en' | 'zh'} */
  const optionsLang =
    raw.optionsLang === 'en' || raw.optionsLang === 'zh' || raw.optionsLang === 'vi'
      ? raw.optionsLang
      : originType === 'sentence_mcq'
        ? askMode === 'def'
          ? lang
          : 'vi'
        : lang;

  const targetWord = String(raw.targetWord || raw.correction || '').trim();
  const wrongSentence = String(raw.wrongSentence || '').trim();
  const wrongWord = String(raw.wrongWord || '').trim();
  let blankSentence = String(raw.blankSentence || raw.displaySentence || '').trim();
  let fullSentence = String(raw.fullSentence || '').trim();

  if (!fullSentence) {
    if (originType === 'fill_blank') {
      fullSentence = reconstructFullSentence(blankSentence, targetWord);
    } else if (originType === 'spot_mistake' && wrongSentence) {
      if (wrongWord && targetWord && wrongSentence.includes(wrongWord)) {
        fullSentence = wrongSentence.replace(wrongWord, targetWord);
      } else {
        fullSentence = wrongSentence;
      }
    } else {
      fullSentence = String(raw.displaySentence || raw.term || '').trim();
    }
  }

  if (originType !== 'fill_blank') {
    blankSentence = String(raw.blankSentence || '').trim();
  }
  if (!fullSentence && !blankSentence) return null;

  const { correctText, distractors: optDistractors } = splitMcqOptions(raw.options);
  const distractors = cleanDistractorList(
    Array.isArray(raw.distractors) && raw.distractors.length > 0
      ? raw.distractors
      : optDistractors,
    originType === 'sentence_mcq'
      ? askMode === 'def'
        ? fullSentence
        : String(raw.translation || raw.definition || correctText || '')
      : targetWord || fullSentence,
    3
  );

  const explanation = String(raw.explanation || raw.analysis || '').trim();
  const translation = String(
    raw.translation ||
      raw.hint ||
      raw.definition ||
      (askMode === 'term' ? correctText : '') ||
      ''
  ).trim();

  const pedagogyVerified =
    originType === 'fill_blank' &&
    computePedagogyVerified(blankSentence, targetWord, distractors, explanation);
  const openClozeSafe = Boolean(
    raw.openClozeSafe === true ||
      String(ctx?.difficulty || '').toLowerCase() === 'hell' ||
      OPEN_CLOZE_HINT_REGEX.test(blankSentence)
  );

  const exactHash =
    raw.exactHash || computeExactHashSafe(fullSentence || blankSentence, lang);
  if (!exactHash) return null;

  const now = Date.now();
  return {
    id: String(raw.id || generateBankItemId(lang, 'sentence')),
    lang,
    bankType: 'sentence',
    level: normalizeSingleLevel(raw.level || ctx?.level, lang),
    contentTier: normalizeSingleTier(raw.contentTier || ctx?.contentTier),
    source: raw.source || ctx?.source || 'ai',
    exactHash,
    originType,
    askMode,
    optionsLang,
    topic: String(raw.topic || ctx?.topic || 'General').trim() || 'General',
    grammarTopicId: String(raw.grammarTopicId || ctx?.grammarTopicId || '').trim(),
    grammarLabel: String(raw.grammarLabel || ctx?.grammarLabel || '').trim(),
    grammarCategory: String(raw.grammarCategory || ctx?.grammarCategory || '').trim(),
    sentenceForm: String(raw.sentenceForm || ctx?.sentenceForm || '').trim(),
    fullSentence,
    blankSentence,
    targetWord,
    wrongSentence,
    wrongWord,
    distractors,
    translation,
    explanation,
    pedagogyVerified,
    openClozeSafe,
    playCount: Math.max(0, Number(raw.playCount) || 0),
    lastPlayedAt: Math.max(0, Number(raw.lastPlayedAt) || 0),
    createdAt: Number(raw.createdAt) || now,
    updatedAt: now
  };
};

/**
 * Chuẩn hóa 1 câu hỏi con trong Tổ Kén Đọc/Nghe Hiểu.
 * @param {Record<string, any>} q
 * @returns {Record<string, any> | null}
 */
const normalizeCocoonChildQuestion = (q) => {
  if (!q || typeof q !== 'object') return null;
  const rawType = String(q.type || 'mcq')
    .trim()
    .toLowerCase();
  /** @type {'mcq' | 'tfng' | 'fill_blank'} */
  const qType =
    rawType === 'tfng' ? 'tfng' : rawType.includes('fill') ? 'fill_blank' : 'mcq';

  const prompt = String(q.prompt || q.questionText || q.question || q.term || '').trim();
  if (!prompt) return null;

  let answer = String(q.answer || q.correctAnswer || q.targetWord || '').trim();
  /** @type {string[]} */
  let options = [];
  /** @type {string[]} */
  let distractors = [];

  if (Array.isArray(q.options) && q.options.length > 0) {
    if (typeof q.options[0] === 'object' && q.options[0] !== null) {
      const split = splitMcqOptions(q.options);
      if (!answer) answer = split.correctText;
      distractors = split.distractors;
      options = q.options.map((o) => String(o?.text || '').trim()).filter(Boolean);
    } else {
      options = q.options.map((o) => String(o || '').trim()).filter(Boolean);
      distractors = cleanDistractorList(options, answer, 3);
    }
  } else if (Array.isArray(q.distractors)) {
    distractors = cleanDistractorList(q.distractors, answer, 3);
  }

  if (!answer) return null;

  return {
    type: qType,
    prompt,
    answer,
    distractors,
    ...(options.length > 0 ? { options } : {}),
    explanation: String(q.explanation || '').trim()
  };
};

/**
 * Dựng bản ghi chuẩn cho Kho `cocoon` (`fc_qbank_{en|zh}_cocoon`).
 * @param {Record<string, any>} raw
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @returns {Record<string, any> | null}
 */
export const buildCocoonRecord = (raw, ctx, lang) => {
  const t = String(ctx?.type || raw.originGame || '')
    .trim()
    .toLowerCase();
  const isListeningOrigin = t.includes('listening') || Boolean(raw.audioScript);
  /** @type {'listening' | 'reading' | 'dual'} */
  const originGame =
    raw.originGame === 'dual'
      ? 'dual'
      : isListeningOrigin
        ? 'listening'
        : 'reading';

  const passageText = String(
    raw.passageText || raw.passage || raw.audioScript || ''
  ).trim();
  if (!passageText) return null;

  /** @type {any[]} */
  let questions = [];
  if (Array.isArray(raw.questions) && raw.questions.length > 0) {
    questions = raw.questions
      .map((q) => normalizeCocoonChildQuestion(q))
      .filter(Boolean);
  } else if (isListeningOrigin && Array.isArray(raw.options) && raw.options.length > 0) {
    const child = normalizeCocoonChildQuestion({
      type: 'mcq',
      prompt: raw.question || raw.term || '',
      options: raw.options,
      explanation: raw.explanation || ''
    });
    if (child) questions = [child];
  }

  if (questions.length === 0) return null;

  const wordCount = countPassageUnits(passageText, lang);
  const mcqCount = questions.filter((q) => q.type === 'mcq' || q.type === 'tfng').length;
  const maxListeningUnits =
    lang === 'zh' ? ZH_LISTENING_MAX_CHARS : EN_LISTENING_MAX_WORDS;
  const listeningEligible = wordCount > 0 && wordCount <= maxListeningUnits && mcqCount > 0;

  const exactHash = raw.exactHash || computeExactHashSafe(passageText, lang);
  if (!exactHash) return null;

  const now = Date.now();
  return {
    id: String(raw.id || generateBankItemId(lang, 'cocoon')),
    lang,
    bankType: 'cocoon',
    level: normalizeSingleLevel(raw.level || ctx?.level, lang),
    contentTier: normalizeSingleTier(raw.contentTier || ctx?.contentTier),
    source: raw.source || ctx?.source || 'ai',
    exactHash,
    originGame,
    format:
      raw.format === 'dialogue' || /(?:^|\n)\s*[A-Z][a-zA-Z]{0,12}\s*:/.test(passageText)
        ? 'dialogue'
        : 'monologue',
    topic: String(raw.topic || ctx?.topic || 'General').trim() || 'General',
    grammarTopicId: String(raw.grammarTopicId || ctx?.grammarTopicId || '').trim(),
    grammarLabel: String(raw.grammarLabel || ctx?.grammarLabel || '').trim(),
    passageTitle: String(raw.passageTitle || raw.title || '').trim(),
    passageText,
    passageTranslation: String(raw.passageTranslation || raw.translation || '').trim(),
    wordCount,
    questions,
    mcqCount,
    listeningEligible,
    playCount: Math.max(0, Number(raw.playCount) || 0),
    lastPlayedAt: Math.max(0, Number(raw.lastPlayedAt) || 0),
    createdAt: Number(raw.createdAt) || now,
    updatedAt: now
  };
};

// ============================================================================
// 4. HỢP NHẤT BẢN GHI TRÙNG (AUTHORITATIVE OVERRIDE P3-8) & MERGE HYDRATION
// ============================================================================

const FILL_IF_EMPTY_KEYS = [
  'definition',
  'pronunciation',
  'explanation',
  'imageKeyword',
  'partOfSpeech',
  'example',
  'translation',
  'grammarTopicId',
  'grammarLabel',
  'grammarCategory',
  'sentenceForm',
  'passageTitle',
  'passageTranslation'
];

const ADMIN_OVERRIDE_SCALAR_KEYS = [
  ...FILL_IF_EMPTY_KEYS,
  'level',
  'contentTier',
  'topic',
  'subType',
  'originType',
  'askMode',
  'optionsLang',
  'target',
  'fullSentence',
  'blankSentence',
  'targetWord',
  'wrongSentence',
  'wrongWord',
  'passageText',
  'format',
  'originGame'
];

/**
 * Hợp nhất bản ghi trùng `exactHash` / `id`:
 * - **Authoritative Override Merge (`P3-8`):** khi nguồn mới là `sheet`/`excel`
 *   (hoặc cập nhật khớp `id` từ file quản trị phi-AI), cho phép ghi đè mọi trường
 *   nội dung không rỗng để bản sửa tay của giáo viên có hiệu lực ngay lập tức,
 *   nhưng vẫn bảo toàn tuyệt đối `playCount`, `lastPlayedAt`, `createdAt` & `id`.
 * - Ngược lại (AI đúc trùng): chỉ điền bổ sung các trường còn thiếu.
 * @param {Record<string, any>} existing
 * @param {Record<string, any>} incoming
 * @returns {Record<string, any>}
 */
export const mergeDuplicateRecord = (existing, incoming) => {
  const merged = { ...existing };
  const isAdminOverride = Boolean(
    isProtectedSource(incoming) ||
      (existing.id &&
        incoming.id &&
        String(existing.id) === String(incoming.id) &&
        incoming.source !== 'ai')
  );

  if (isProtectedSource(incoming) && !isProtectedSource(existing)) {
    merged.source = incoming.source;
  }

  if (isAdminOverride) {
    for (let i = 0; i < ADMIN_OVERRIDE_SCALAR_KEYS.length; i += 1) {
      const k = ADMIN_OVERRIDE_SCALAR_KEYS[i];
      if (incoming[k] !== undefined && String(incoming[k]).trim() !== '') {
        merged[k] = incoming[k];
      }
    }
    if (Array.isArray(incoming.distractors) && incoming.distractors.length > 0) {
      merged.distractors = incoming.distractors;
    }
    if (Array.isArray(incoming.words) && incoming.words.length > 0) {
      merged.words = incoming.words;
    }
    if (Array.isArray(incoming.phonetics) && incoming.phonetics.length > 0) {
      merged.phonetics = incoming.phonetics;
    }
    if (Array.isArray(incoming.questions) && incoming.questions.length > 0) {
      merged.questions = incoming.questions;
      merged.wordCount = incoming.wordCount ?? merged.wordCount;
      merged.mcqCount = incoming.mcqCount ?? merged.mcqCount;
      merged.listeningEligible = Boolean(incoming.listeningEligible);
    }
    if (merged.bankType === 'sentence') {
      merged.pedagogyVerified =
        merged.originType === 'fill_blank' &&
        computePedagogyVerified(
          String(merged.blankSentence || ''),
          String(merged.targetWord || ''),
          Array.isArray(merged.distractors) ? merged.distractors : [],
          String(merged.explanation || '')
        );
      merged.openClozeSafe = Boolean(
        incoming.openClozeSafe === true ||
          OPEN_CLOZE_HINT_REGEX.test(String(merged.blankSentence || ''))
      );
    }
  } else {
    for (let i = 0; i < FILL_IF_EMPTY_KEYS.length; i += 1) {
      const k = FILL_IF_EMPTY_KEYS[i];
      if ((!merged[k] || String(merged[k]).trim() === '') && incoming[k]) {
        merged[k] = incoming[k];
      }
    }
    if (
      (!Array.isArray(merged.distractors) || merged.distractors.length < 3) &&
      Array.isArray(incoming.distractors) &&
      incoming.distractors.length > (merged.distractors?.length || 0)
    ) {
      merged.distractors = incoming.distractors;
    }
    if (
      (!Array.isArray(merged.words) || merged.words.length < 4) &&
      Array.isArray(incoming.words) &&
      incoming.words.length > (merged.words?.length || 0)
    ) {
      merged.words = incoming.words;
    }
    if (
      (!Array.isArray(merged.phonetics) || merged.phonetics.length < 4) &&
      Array.isArray(incoming.phonetics) &&
      incoming.phonetics.length > (merged.phonetics?.length || 0)
    ) {
      merged.phonetics = incoming.phonetics;
    }
    if (incoming.pedagogyVerified === true) merged.pedagogyVerified = true;
    if (incoming.openClozeSafe === true) merged.openClozeSafe = true;
    if (incoming.listeningEligible === true) merged.listeningEligible = true;
  }

  // Luôn bảo toàn ID ổn định & lịch sử chơi LRP của người học
  merged.id = existing.id || incoming.id;
  merged.exactHash = existing.exactHash || incoming.exactHash;
  merged.createdAt = Math.min(
    Number(existing.createdAt) || Date.now(),
    Number(incoming.createdAt) || Date.now()
  );
  merged.playCount = Math.max(
    Number(existing.playCount) || 0,
    Number(incoming.playCount) || 0
  );
  merged.lastPlayedAt = Math.max(
    Number(existing.lastPlayedAt) || 0,
    Number(incoming.lastPlayedAt) || 0
  );
  merged.updatedAt = Math.max(
    Number(existing.updatedAt) || 0,
    Number(incoming.updatedAt) || 0,
    Date.now()
  );
  return merged;
};

/**
 * Merge-Safe hợp nhất mảng từ IndexedDB với mảng RAM mới phát sinh trước khi hydrate xong.
 * @param {any[]} diskItems
 * @param {any[]} ramItems
 * @param {Set<string> | undefined} deletedIdSet
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {any[]}
 */
export const mergeBankArrays = (diskItems, ramItems, deletedIdSet, bankType) => {
  /** @type {Map<string, any>} */
  const byHash = new Map();
  const safeDisk = Array.isArray(diskItems) ? diskItems : [];
  const safeRam = Array.isArray(ramItems) ? ramItems : [];

  for (let i = 0; i < safeDisk.length; i += 1) {
    const it = safeDisk[i];
    if (!it || typeof it !== 'object') continue;
    if (deletedIdSet && it.id && deletedIdSet.has(String(it.id))) continue;
    const key = String(it.exactHash || it.id || '');
    if (!key) continue;
    byHash.set(key, it);
  }

  for (let i = 0; i < safeRam.length; i += 1) {
    const it = safeRam[i];
    if (!it || typeof it !== 'object') continue;
    if (deletedIdSet && it.id && deletedIdSet.has(String(it.id))) continue;
    const key = String(it.exactHash || it.id || '');
    if (!key) continue;
    const prev = byHash.get(key);
    byHash.set(key, prev ? mergeDuplicateRecord(prev, it) : it);
  }

  return trimBankToCap(Array.from(byHash.values()), bankType);
};