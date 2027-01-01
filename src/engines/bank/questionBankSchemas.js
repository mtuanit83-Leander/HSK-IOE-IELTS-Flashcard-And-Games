// ============================================================================
// FILE: src/engines/bank/questionBankSchemas.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phase 3 (Pure JS Schema & Row Mapper)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 09:05 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM, 0 xlsx, 0 I/O, 0 export default
//           thừa -> Knip = 0) định nghĩa hợp đồng 3 file Excel Mẫu (1 Sheet
//           có cột `level`) và chuyển đổi 2 chiều chuẩn hóa cho Tầng 4
//           `./questionBankExcelUtils.js`:
//           1. 3 bảng cột chính tắc: `vocab` (15 cột gồm `ask_mode`), `sentence`
//              (18 cột: 15 lõi + 3 mở rộng tương thích file tay 15 cột) &
//              `cocoon` (16 cột gom nhóm 1 - N theo `cocoon_id`).
//           2. Bản đồ đồng nghĩa Header Anh/Việt, phân giải cấp độ linh hoạt
//              (`en_level_4`, `Level 4`, `A2`, `Lớp 6`, `HSK 3` + suy từ tên Tab
//              cho Smart Multi-Tab Parser) và cắt an toàn ô Excel <= 32.700 ký tự.
//           3. Lossless Round-Trip (`P3-4`, `P3-5`): suy luận `ask_mode` /
//              `options_lang` khi bỏ trống, nối/tách `phonetics[4]` qua `|` cho
//              `pronunciation`, chuẩn hóa boolean `TFNG`, quy đổi `_____` sang
//              `[__________]`, tự tái tạo `full_sentence` <-> `blank_sentence`,
//              kế thừa metadata đoạn văn trong `Cocoon 1 - N` và sắp xếp xuất
//              theo `level (1 -> 9) -> content_tier (low -> high)`.
//           4. Bộ dữ liệu mẫu chuẩn sư phạm cho đủ 6 biến thể (EN/ZH x 3 kho).
// ============================================================================

import { normalizeContentTiers } from '../pedagogy/grammarSyllabusEngine.js';
import { normalizeLang, normalizeBankType } from './questionBankNormalizer.js';

// ============================================================================
// 1. HẰNG SỐ CỘT EXCEL, ĐỘ RỘNG CỘT, BẢN ĐỒ ĐỒNG NGHĨA HEADER & REGEX
// ============================================================================

const MAX_EXCEL_CELL_CHARS = 32700;
const DEFAULT_BLANK = '[__________]';
const FLEXIBLE_BLANK_REGEX = /\[\s*_{2,}\s*\]|_{3,}/g;
const CJK_REGEX = /[\u4e00-\u9fff]/;
const VI_DIACRITIC_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

const VOCAB_COLUMNS = [
  'id',
  'level',
  'content_tier',
  'sub_type',
  'ask_mode',
  'topic',
  'target',
  'definition',
  'pronunciation',
  'distractor_1',
  'distractor_2',
  'distractor_3',
  'explanation',
  'image_keyword',
  'part_of_speech'
];

const SENTENCE_COLUMNS = [
  'id',
  'level',
  'content_tier',
  'origin_type',
  'grammar_topic_id',
  'grammar_label',
  'sentence_form',
  'full_sentence',
  'blank_sentence',
  'target_word',
  'distractor_1',
  'distractor_2',
  'distractor_3',
  'translation',
  'explanation',
  'wrong_sentence',
  'wrong_word',
  'ask_mode'
];

const COCOON_COLUMNS = [
  'cocoon_id',
  'level',
  'content_tier',
  'origin_game',
  'format',
  'topic',
  'passage_title',
  'passage_text',
  'passage_translation',
  'q_type',
  'q_prompt',
  'q_answer',
  'q_distractor_1',
  'q_distractor_2',
  'q_distractor_3',
  'q_explanation'
];

/** @type {Record<'vocab' | 'sentence' | 'cocoon', number[]>} */
const COLUMN_WIDTHS_BY_TYPE = {
  vocab: [18, 12, 12, 14, 10, 16, 20, 24, 24, 18, 18, 18, 36, 18, 14],
  sentence: [18, 12, 12, 14, 22, 24, 14, 42, 42, 16, 16, 16, 16, 36, 40, 38, 16, 10],
  cocoon: [18, 12, 12, 12, 12, 16, 24, 52, 44, 12, 34, 20, 20, 20, 20, 36]
};

/** @type {Record<'vocab' | 'sentence' | 'cocoon', string>} */
const DEFAULT_SHEET_NAMES = {
  vocab: 'Vocab_Bank',
  sentence: 'Sentence_Bank',
  cocoon: 'Cocoon_Bank'
};

/** @type {Record<string, number>} */
const TIER_SORT_ORDER = { low: 1, middle: 2, high: 3 };

/** @type {Record<string, string>} */
const HEADER_ALIAS_MAP = {
  // Chung
  id: 'id',
  uid: 'id',
  ma_cau: 'id',
  level: 'level',
  cap_do: 'level',
  trinh_do: 'level',
  grade: 'level',
  content_tier: 'content_tier',
  tier: 'content_tier',
  bac: 'content_tier',
  do_sau: 'content_tier',
  topic: 'topic',
  chu_de: 'topic',
  explanation: 'explanation',
  giai_thich: 'explanation',
  analysis: 'explanation',
  ask_mode: 'ask_mode',
  chieu_hoi: 'ask_mode',
  // Distractors
  distractor_1: 'distractor_1',
  distractor1: 'distractor_1',
  nhieu_1: 'distractor_1',
  d1: 'distractor_1',
  distractor_2: 'distractor_2',
  distractor2: 'distractor_2',
  nhieu_2: 'distractor_2',
  d2: 'distractor_2',
  distractor_3: 'distractor_3',
  distractor3: 'distractor_3',
  nhieu_3: 'distractor_3',
  d3: 'distractor_3',
  // Vocab
  sub_type: 'sub_type',
  subtype: 'sub_type',
  loai: 'sub_type',
  target: 'target',
  term: 'target',
  word: 'target',
  tu_vung: 'target',
  definition: 'definition',
  meaning: 'definition',
  nghia: 'definition',
  pronunciation: 'pronunciation',
  phien_am: 'pronunciation',
  ipa: 'pronunciation',
  pinyin: 'pronunciation',
  image_keyword: 'image_keyword',
  tu_khoa_anh: 'image_keyword',
  image: 'image_keyword',
  part_of_speech: 'part_of_speech',
  pos: 'part_of_speech',
  tu_loai: 'part_of_speech',
  // Sentence
  origin_type: 'origin_type',
  origintype: 'origin_type',
  dang_bai: 'origin_type',
  grammar_topic_id: 'grammar_topic_id',
  ma_chuyen_de: 'grammar_topic_id',
  grammar_label: 'grammar_label',
  chuyen_de: 'grammar_label',
  sentence_form: 'sentence_form',
  dang_cau: 'sentence_form',
  full_sentence: 'full_sentence',
  cau_day_du: 'full_sentence',
  sentence: 'full_sentence',
  blank_sentence: 'blank_sentence',
  display_sentence: 'blank_sentence',
  cau_duc_lo: 'blank_sentence',
  target_word: 'target_word',
  dap_an: 'target_word',
  answer: 'target_word',
  translation: 'translation',
  dich_nghia: 'translation',
  hint: 'translation',
  wrong_sentence: 'wrong_sentence',
  cau_sai: 'wrong_sentence',
  wrong_word: 'wrong_word',
  tu_sai: 'wrong_word',
  // Cocoon
  cocoon_id: 'cocoon_id',
  passage_id: 'cocoon_id',
  ma_doan: 'cocoon_id',
  origin_game: 'origin_game',
  kenh_goc: 'origin_game',
  format: 'format',
  hinh_thuc: 'format',
  passage_title: 'passage_title',
  tieu_de: 'passage_title',
  title: 'passage_title',
  passage_text: 'passage_text',
  passage: 'passage_text',
  audio_script: 'passage_text',
  doan_van: 'passage_text',
  passage_translation: 'passage_translation',
  dich_doan_van: 'passage_translation',
  q_type: 'q_type',
  loai_cau_hoi: 'q_type',
  q_prompt: 'q_prompt',
  cau_hoi: 'q_prompt',
  prompt: 'q_prompt',
  q_answer: 'q_answer',
  dap_an_con: 'q_answer',
  q_distractor_1: 'q_distractor_1',
  q_nhieu_1: 'q_distractor_1',
  q_distractor_2: 'q_distractor_2',
  q_nhieu_2: 'q_distractor_2',
  q_distractor_3: 'q_distractor_3',
  q_nhieu_3: 'q_distractor_3',
  q_explanation: 'q_explanation',
  giai_thich_con: 'q_explanation'
};

/** @type {Record<string, number>} */
const CEFR_LEVEL_MAP = {
  'pre-a1': 1,
  pre_a1: 1,
  starters: 1,
  a1: 2,
  movers: 2,
  'a1+': 3,
  a1p: 3,
  flyers: 3,
  a2: 4,
  ket: 4,
  'a2+': 5,
  a2p: 5,
  b1: 6,
  pet: 6,
  'b1+': 7,
  b1p: 7,
  b2: 8,
  fce: 8,
  c1: 9,
  c2: 9,
  ielts: 8
};

// ============================================================================
// 2. HÀM CHUẨN HÓA Ô, HEADER, CẤP ĐỘ, LỖ TRỐNG, TFNG & SUY LUẬN ASK_MODE
// ============================================================================

/**
 * Chuẩn hóa giá trị ô về chuỗi sạch & cắt an toàn dưới giới hạn Excel 32.767 ký tự.
 * @param {any} val
 * @returns {string}
 */
const safeExcelCell = (val) => {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/^\uFEFF/, '').trim();
  return str.length > MAX_EXCEL_CELL_CHARS ? str.slice(0, MAX_EXCEL_CELL_CHARS) : str;
};

/**
 * Chuẩn hóa tên tiêu đề cột về mã cột chính tắc (hỗ trợ đồng nghĩa Anh/Việt & bỏ BOM).
 * @param {any} rawHeader
 * @returns {string}
 */
const normalizeHeaderKey = (rawHeader) => {
  const cleaned = String(rawHeader ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-./]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  return HEADER_ALIAS_MAP[cleaned] || cleaned;
};

/**
 * Băm nhanh chuỗi ngắn FNV-1a 32-bit để sinh `cocoon_id` dự phòng khi giáo viên bỏ trống.
 * @param {string} text
 * @returns {string}
 */
const shortTextHash = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

/**
 * Giải mã cấp độ linh hoạt từ ô Excel hoặc tên Tab (`en_level_4`, `Level 4`, `4`,
 * `A2`, `Lớp 6`, `HSK 3`...) về đúng mã chính tắc `${lang}_level_1..9`.
 * @param {any} rawCell
 * @param {'en' | 'zh'} lang
 * @param {string} [fallbackSheetName='']
 * @returns {string}
 */
const parseFlexibleLevel = (rawCell, lang, fallbackSheetName = '') => {
  /** @param {any} input @returns {number | null} */
  const extractNum = (input) => {
    const raw = String(input ?? '')
      .trim()
      .toLowerCase();
    if (!raw) return null;

    // 1. Dạng chuẩn level_k, HSK k, L4, Lv 4, hoặc số đơn 1..9
    const directMatch = raw.match(
      /(?:(?:en|zh)_level_|level\s*|lv\.?\s*|hsk\s*|^l)([1-9])\b|^([1-9])$/i
    );
    if (directMatch) {
      const n = Number(directMatch[1] || directMatch[2]);
      if (n >= 1 && n <= 9) return n;
    }

    // 2. Lớp học Việt Nam (Lớp 1..12 -> quy đổi chuẩn GDPT 2018)
    const gradeMatch = raw.match(/(?:lớp|lop|grade)\s*([1-9]|1[0-2])\b/i);
    if (gradeMatch) {
      const g = Number(gradeMatch[1]);
      if (g <= 2) return 1;
      if (g === 3) return 2;
      if (g <= 5) return 3;
      if (g <= 7) return 4;
      if (g <= 9) return 5;
      return 6;
    }

    // 3. Khung CEFR (ưu tiên khớp chuỗi dài trước như a1+, a2+, b1+, pre-a1)
    if (CEFR_LEVEL_MAP[raw] !== undefined) return CEFR_LEVEL_MAP[raw];
    const cefrKeys = ['pre-a1', 'pre_a1', 'a1+', 'a2+', 'b1+', 'starters', 'movers', 'flyers', 'ket', 'pet', 'fce', 'a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
    for (let i = 0; i < cefrKeys.length; i += 1) {
      const k = cefrKeys[i];
      if (new RegExp(`(?:^|\\b)${k.replace('+', '\\+')}(?:\\b|$)`).test(raw)) {
        return CEFR_LEVEL_MAP[k];
      }
    }
    return null;
  };

  const fromCell = extractNum(rawCell);
  if (fromCell !== null) return `${lang}_level_${fromCell}`;

  const fromSheet = extractNum(fallbackSheetName);
  if (fromSheet !== null) return `${lang}_level_${fromSheet}`;

  return `${lang}_level_4`;
};

/**
 * Chuẩn hóa bậc độ sâu đơn từ ô Excel (`low` / `middle` / `high`).
 * @param {any} rawTier
 * @returns {'low' | 'middle' | 'high'}
 */
const parseFlexibleTier = (rawTier) => {
  const s = String(rawTier ?? '')
    .trim()
    .toLowerCase();
  if (s === 'low' || s === 'l' || s.includes('nền') || s.includes('cơ bản')) return 'low';
  if (s === 'high' || s === 'h' || s.includes('nâng cao') || s.includes('khó')) return 'high';
  return normalizeContentTiers(s)[0] || 'middle';
};

/**
 * Chuẩn hóa mọi dạng lỗ trống (`_____`, `[___]`, `[ _____ ]`) sang chuẩn `[__________]`.
 * @param {string} sentence
 * @returns {string}
 */
const normalizeBlankPlaceholders = (sentence) => {
  const clean = safeExcelCell(sentence);
  if (!clean) return '';
  return clean.replace(FLEXIBLE_BLANK_REGEX, DEFAULT_BLANK);
};

/**
 * Tự đục lỗ vị trí đầu tiên khớp `targetWord` trong `fullSentence` nếu giáo viên bỏ trống `blank_sentence`.
 * @param {string} fullSentence
 * @param {string} targetWord
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const autoPunchBlankFromFull = (fullSentence, targetWord, lang) => {
  const full = safeExcelCell(fullSentence);
  const target = safeExcelCell(targetWord);
  if (!full || !target) return '';

  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (lang === 'en') {
    const wordBoundaryRe = new RegExp(`(?<![a-zA-Z0-9'])${escaped}(?![a-zA-Z0-9'])`, 'i');
    if (wordBoundaryRe.test(full)) {
      return full.replace(wordBoundaryRe, DEFAULT_BLANK);
    }
  }
  const idx = full.toLowerCase().indexOf(target.toLowerCase());
  if (idx >= 0) {
    return full.slice(0, idx) + DEFAULT_BLANK + full.slice(idx + target.length);
  }
  return '';
};

/**
 * Chuẩn hóa giá trị boolean/chuỗi của câu hỏi `TFNG` trong Excel về `'True' | 'False' | 'Not Given'`.
 * @param {any} rawVal
 * @returns {string}
 */
const normalizeTfngAnswer = (rawVal) => {
  if (rawVal === true) return 'True';
  if (rawVal === false) return 'False';
  const s = safeExcelCell(rawVal).toLowerCase();
  if (s === 'true' || s === 't' || s === 'đúng' || s === 'dung' || s === 'yes') {
    return 'True';
  }
  if (s === 'false' || s === 'f' || s === 'sai' || s === 'no') {
    return 'False';
  }
  if (
    s === 'not given' ||
    s === 'not_given' ||
    s === 'notgiven' ||
    s === 'ng' ||
    s.includes('không đề cập') ||
    s.includes('khong de cap')
  ) {
    return 'Not Given';
  }
  return safeExcelCell(rawVal);
};

/**
 * Suy luận chính xác `askMode` (`'term' | 'def'`) và `optionsLang` (`'vi' | 'en' | 'zh'`)
 * khi tệp Excel viết tay bỏ trống cột `ask_mode` (P3-4).
 * @param {any} rawAskMode
 * @param {string[]} distractors
 * @param {'en' | 'zh'} lang
 * @param {string} [subOrOriginType='vocab_mcq']
 * @returns {{ askMode: 'term' | 'def', optionsLang: 'vi' | 'en' | 'zh' }}
 */
const inferAskModeAndOptionsLang = (
  rawAskMode,
  distractors,
  lang,
  subOrOriginType = 'vocab_mcq'
) => {
  const t = String(subOrOriginType || '').toLowerCase();
  if (t === 'odd_one_out' || t === 'pronunciation') {
    return { askMode: 'term', optionsLang: lang };
  }
  if (t === 'image_quiz') {
    return { askMode: 'def', optionsLang: lang };
  }

  const explicit = safeExcelCell(rawAskMode).toLowerCase();
  if (
    explicit === 'def' ||
    explicit === 'reverse' ||
    explicit === 'vi_to_en' ||
    explicit === 'vi_to_zh'
  ) {
    return { askMode: 'def', optionsLang: lang };
  }
  if (
    explicit === 'term' ||
    explicit === 'normal' ||
    explicit === 'en_to_vi' ||
    explicit === 'zh_to_vi'
  ) {
    return { askMode: 'term', optionsLang: 'vi' };
  }

  const nonEmpty = (Array.isArray(distractors) ? distractors : [])
    .map((d) => safeExcelCell(d))
    .filter(Boolean);

  if (nonEmpty.length > 0) {
    if (lang === 'zh') {
      const hasCjk = nonEmpty.some((d) => CJK_REGEX.test(d));
      const hasVi = nonEmpty.some((d) => VI_DIACRITIC_REGEX.test(d));
      if (hasCjk && !hasVi) return { askMode: 'def', optionsLang: 'zh' };
      return { askMode: 'term', optionsLang: 'vi' };
    }

    const hasVi = nonEmpty.some((d) => VI_DIACRITIC_REGEX.test(d));
    if (hasVi) return { askMode: 'term', optionsLang: 'vi' };
    const allLatin = nonEmpty.every(
      (d) => !VI_DIACRITIC_REGEX.test(d) && !CJK_REGEX.test(d) && /[a-zA-Z]/.test(d)
    );
    if (allLatin) return { askMode: 'def', optionsLang: 'en' };
  }

  return { askMode: 'term', optionsLang: 'vi' };
};

/**
 * Lấy số thứ tự cấp độ (1..9) để sắp xếp xuất Excel tăng dần.
 * @param {any} levelStr
 * @returns {number}
 */
const extractLevelRank = (levelStr) => {
  const m = String(levelStr || '').match(/(\d+)/);
  return m ? Number(m[1]) : 99;
};

/**
 * Sắp xếp bản ghi Kho Đề trước khi xuất Excel:
 * `level (1 -> 9)` -> `contentTier (low -> middle -> high)` -> `grammarTopicId / topic` -> `id`.
 * @param {any[]} items
 * @returns {any[]}
 */
const sortBankItemsForExport = (items) => {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items : [];
  return items.slice().sort((a, b) => {
    const lvlDiff = extractLevelRank(a?.level) - extractLevelRank(b?.level);
    if (lvlDiff !== 0) return lvlDiff;
    const tierDiff =
      (TIER_SORT_ORDER[a?.contentTier] || 2) - (TIER_SORT_ORDER[b?.contentTier] || 2);
    if (tierDiff !== 0) return tierDiff;
    const grpA = String(a?.grammarTopicId || a?.topic || '').toLowerCase();
    const grpB = String(b?.grammarTopicId || b?.topic || '').toLowerCase();
    if (grpA !== grpB) return grpA.localeCompare(grpB);
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  });
};

// ============================================================================
// 3. CHUYỂN ĐỔI XUẤT EXCEL (ITEMS -> MATRIX) & DỮ LIỆU MẪU EN / ZH
// ============================================================================

/**
 * Trả về danh sách tên cột chính tắc cho từng loại kho (`vocab` / `sentence` / `cocoon`).
 * @param {any} bankType
 * @returns {string[]}
 */
export const getBankColumns = (bankType) => {
  const safeType = normalizeBankType(bankType);
  if (safeType === 'sentence') return SENTENCE_COLUMNS.slice();
  if (safeType === 'cocoon') return COCOON_COLUMNS.slice();
  return VOCAB_COLUMNS.slice();
};

/**
 * Chuyển đổi mảng bản ghi Kho Đề sang ma trận 2 chiều sẵn sàng tạo Sheet `.xlsx`
 * (đã sắp xếp chuẩn, Lossless Round-Trip cho `OddOneOut`/`Pronunciation`/`SpotMistake`/`Cocoon 1-N`).
 * @param {any[]} items
 * @param {any} bankType
 * @param {any} _lang
 * @returns {{ columns: string[], rows: string[][], colWidths: number[], sheetName: string }}
 */
export const itemsToExportMatrix = (items, bankType, _lang) => {
  const safeType = normalizeBankType(bankType);
  const columns = getBankColumns(safeType);
  const colWidths = COLUMN_WIDTHS_BY_TYPE[safeType].slice();
  const sheetName = DEFAULT_SHEET_NAMES[safeType];
  const sorted = sortBankItemsForExport(items);

  /** @type {string[][]} */
  const rows = [];

  if (safeType === 'vocab') {
    for (let i = 0; i < sorted.length; i += 1) {
      const it = sorted[i];
      if (!it || typeof it !== 'object') continue;
      const target = safeExcelCell(it.target);
      let dList = Array.isArray(it.distractors) ? it.distractors.slice(0, 3) : [];
      const words = Array.isArray(it.words) ? it.words : [];
      const phonetics = Array.isArray(it.phonetics) ? it.phonetics : [];

      if (
        (it.subType === 'odd_one_out' || it.subType === 'pronunciation') &&
        dList.length < 3 &&
        words.length >= 4
      ) {
        dList = words
          .filter((w) => safeExcelCell(w).toLowerCase() !== target.toLowerCase())
          .slice(0, 3);
      }

      // Lossless Round-Trip P3-4: xuất phonetics[4] theo đúng thứ tự [target, d1, d2, d3] nối bằng `|`
      let pronOut = safeExcelCell(it.pronunciation);
      if (it.subType === 'pronunciation' && words.length === 4 && phonetics.length === 4) {
        const orderedWords = [target, dList[0] || '', dList[1] || '', dList[2] || ''];
        const alignedPh = orderedWords.map((w) => {
          const idx = words.findIndex(
            (orig) => safeExcelCell(orig).toLowerCase() === safeExcelCell(w).toLowerCase()
          );
          return idx >= 0 ? safeExcelCell(phonetics[idx]) : '';
        });
        if (alignedPh.some(Boolean)) {
          pronOut = alignedPh.join(' | ');
        }
      }

      rows.push([
        safeExcelCell(it.id),
        safeExcelCell(it.level),
        safeExcelCell(it.contentTier || 'middle'),
        safeExcelCell(it.subType || 'vocab_mcq'),
        safeExcelCell(it.askMode || 'term'),
        safeExcelCell(it.topic || 'General'),
        target,
        safeExcelCell(it.definition),
        pronOut,
        safeExcelCell(dList[0]),
        safeExcelCell(dList[1]),
        safeExcelCell(dList[2]),
        safeExcelCell(it.explanation),
        safeExcelCell(it.imageKeyword),
        safeExcelCell(it.partOfSpeech)
      ]);
    }
  } else if (safeType === 'sentence') {
    for (let i = 0; i < sorted.length; i += 1) {
      const it = sorted[i];
      if (!it || typeof it !== 'object') continue;
      const dList = Array.isArray(it.distractors) ? it.distractors : [];
      rows.push([
        safeExcelCell(it.id),
        safeExcelCell(it.level),
        safeExcelCell(it.contentTier || 'middle'),
        safeExcelCell(it.originType || 'fill_blank'),
        safeExcelCell(it.grammarTopicId),
        safeExcelCell(it.grammarLabel),
        safeExcelCell(it.sentenceForm),
        safeExcelCell(it.fullSentence),
        safeExcelCell(it.blankSentence),
        safeExcelCell(it.targetWord),
        safeExcelCell(dList[0]),
        safeExcelCell(dList[1]),
        safeExcelCell(dList[2]),
        safeExcelCell(it.translation),
        safeExcelCell(it.explanation),
        safeExcelCell(it.wrongSentence),
        safeExcelCell(it.wrongWord),
        safeExcelCell(it.askMode || 'term')
      ]);
    }
  } else {
    for (let i = 0; i < sorted.length; i += 1) {
      const it = sorted[i];
      if (!it || typeof it !== 'object') continue;
      const qs = Array.isArray(it.questions) ? it.questions : [];
      for (let qIdx = 0; qIdx < qs.length; qIdx += 1) {
        const q = qs[qIdx];
        if (!q || typeof q !== 'object') continue;
        const dList = Array.isArray(q.distractors) ? q.distractors : [];
        rows.push([
          safeExcelCell(it.id),
          safeExcelCell(it.level),
          safeExcelCell(it.contentTier || 'middle'),
          safeExcelCell(it.originGame || 'reading'),
          safeExcelCell(it.format || 'monologue'),
          safeExcelCell(it.topic || 'General'),
          safeExcelCell(it.passageTitle),
          safeExcelCell(it.passageText),
          safeExcelCell(it.passageTranslation),
          safeExcelCell(q.type || 'mcq'),
          safeExcelCell(q.prompt),
          safeExcelCell(q.answer),
          safeExcelCell(dList[0]),
          safeExcelCell(dList[1]),
          safeExcelCell(dList[2]),
          safeExcelCell(q.explanation)
        ]);
      }
    }
  }

  return { columns, rows, colWidths, sheetName };
};

/**
 * Tạo ma trận File Excel Mẫu Offline (1 Sheet chuẩn) cho đủ 6 biến thể (EN/ZH x 3 Kho).
 * @param {any} bankType
 * @param {any} lang
 * @returns {{ columns: string[], rows: string[][], colWidths: number[], sheetName: string }}
 */
export const buildTemplateMatrix = (bankType, lang) => {
  const safeType = normalizeBankType(bankType);
  const safeLang = normalizeLang(lang);
  const columns = getBankColumns(safeType);
  const colWidths = COLUMN_WIDTHS_BY_TYPE[safeType].slice();
  const sheetName = DEFAULT_SHEET_NAMES[safeType];

  /** @type {string[][]} */
  let rows = [];

  if (safeType === 'vocab') {
    rows =
      safeLang === 'zh'
        ? [
            ['zh_v_001', 'zh_level_1', 'middle', 'vocab_mcq', 'term', 'Daily Life', '图书馆', 'thư viện', 'túshūguǎn', 'bệnh viện', 'công viên', 'nhà ăn', '图书馆 (đồ thư quán) nghĩa là thư viện.', 'library books', 'Noun'],
            ['zh_v_002', 'zh_level_2', 'middle', 'vocab_mcq', 'def', 'Transport', '火车站', 'nhà ga tàu hỏa', 'huǒchēzhàn', '飞机场', '电影院', '博物馆', '火车站 là nhà ga tàu hỏa.', 'train station', 'Noun'],
            ['zh_v_003', 'zh_level_2', 'low', 'odd_one_out', 'term', 'Food', '桌子', 'cái bàn', 'zhuōzi', '苹果', '香蕉', '西瓜', 'Ba từ còn lại đều là trái cây, 桌子 là đồ vật.', 'wooden table', 'Noun']
          ]
        : [
            ['en_v_001', 'en_level_4', 'middle', 'vocab_mcq', 'term', 'School', 'library', 'thư viện', '/ˈlaɪbrəri/', 'bệnh viện', 'sân bay', 'nhà bếp', 'library là thư viện nơi đọc và mượn sách.', 'school library', 'Noun'],
            ['en_v_002', 'en_level_4', 'middle', 'vocab_mcq', 'def', 'Transport', 'bicycle', 'xe đạp', '/ˈbaɪsɪkl/', 'airport', 'hospital', 'umbrella', 'bicycle nghĩa là xe đạp.', 'red bicycle', 'Noun'],
            ['en_v_003', 'en_level_5', 'middle', 'pronunciation', 'term', 'Phonetics', 'h*ou*r', 'giờ đồng hồ', '/aʊər/ | /haʊs/ | /maʊs/ | /klaʊd/', 'h*ou*se', 'm*ou*se', 'cl*ou*d', 'hour có âm h câm nên phần gạch chân phát âm khác.', '', 'Noun']
          ];
  } else if (safeType === 'sentence') {
    rows =
      safeLang === 'zh'
        ? [
            ['zh_s_001', 'zh_level_2', 'middle', 'fill_blank', 'zh2_m_measure', 'Lượng từ cơ bản', 'affirmative', '桌子上放着两本中文书。', '桌子上放着两[__________]中文书。', '本', '张', '条', '件', 'Trên bàn đang đặt hai quyển sách tiếng Trung.', 'Lượng từ chuẩn dùng cho sách vở (书) là 本.', '', '', 'term'],
            ['zh_s_002', 'zh_level_3', 'high', 'fill_blank', 'zh3_h_yinwei_suoyi', 'Liên từ 因为...所以', 'affirmative', '因为下雨了，所以我们没有去公园。', '因为下雨了，[__________]我们没有去公园。', '所以', '但是', '虽然', '或者', 'Vì trời mưa rồi nên chúng tôi không đi công viên.', 'Cặp liên từ nguyên nhân - kết quả cố định là 因为...所以.', '', '', 'term']
          ]
        : [
            ['en_s_001', 'en_level_4', 'middle', 'fill_blank', 'en4_m_past_simple', 'Thì Quá khứ đơn', 'affirmative', 'She visited her grandparents last weekend.', 'She [__________] her grandparents last weekend.', 'visited', 'visit', 'visiting', 'visits', 'Cô ấy đã thăm ông bà vào cuối tuần trước.', 'Dấu hiệu quá khứ last weekend nên chia động từ quá khứ đơn visited.', '', '', 'term'],
            ['en_s_002', 'en_level_4', 'high', 'spot_mistake', 'en4_h_prepositions', 'Giới từ đi với tính từ', 'affirmative', 'My brother is very good at playing chess.', '', 'at', 'in', 'on', 'for', 'Anh trai tôi rất giỏi chơi cờ vua.', 'Cụm cố định be good at + V-ing diễn tả giỏi lĩnh vực nào đó.', 'My brother is very good in playing chess.', 'in', 'term']
          ];
  } else {
    rows =
      safeLang === 'zh'
        ? [
            ['zh_c_001', 'zh_level_2', 'middle', 'listening', 'dialogue', 'Weekend', '周末计划', '小美：明天是星期六，你想去哪儿？大卫：我想去公园跑步，然后去图书馆看书。', 'Tiểu Mỹ: Mai là thứ Bảy, bạn muốn đi đâu? David: Mình muốn ra công viên chạy bộ rồi đến thư viện đọc sách.', 'mcq', '大卫明天想先去哪儿？', '公园', '医院', '学校', '超市', 'David nói muốn đi công viên chạy bộ trước rồi mới đến thư viện.'],
            ['zh_c_001', 'zh_level_2', 'middle', 'listening', 'dialogue', 'Weekend', '周末计划', '小美：明天是星期六，你想去哪儿？大卫：我想去公园跑步，然后去图书馆看书。', 'Tiểu Mỹ: Mai là thứ Bảy, bạn muốn đi đâu? David: Mình muốn ra công viên chạy bộ rồi đến thư viện đọc sách.', 'tfng', '大卫明天打算去图书馆看书。', 'True', '', '', '', 'Đoạn hội thoại nêu rõ 然后去图书馆看书.']
          ]
        : [
            ['en_c_001', 'en_level_4', 'middle', 'listening', 'monologue', 'School', 'Library Hours', 'The school library opens at eight every Monday morning and closes at five in the afternoon. Students can borrow up to three books each week.', 'Thư viện trường mở lúc 8 giờ mỗi sáng thứ Hai và đóng lúc 5 giờ chiều. Học sinh có thể mượn tối đa 3 quyển sách mỗi tuần.', 'mcq', 'How many books can a student borrow each week?', 'Three books', 'Two books', 'Five books', 'Eight books', 'Đoạn văn nêu rõ borrow up to three books each week.'],
            ['en_c_001', 'en_level_4', 'middle', 'listening', 'monologue', 'School', 'Library Hours', 'The school library opens at eight every Monday morning and closes at five in the afternoon. Students can borrow up to three books each week.', 'Thư viện trường mở lúc 8 giờ mỗi sáng thứ Hai và đóng lúc 5 giờ chiều. Học sinh có thể mượn tối đa 3 quyển sách mỗi tuần.', 'tfng', 'The library closes at 5 PM.', 'True', '', '', '', 'Đoạn văn nêu closes at five in the afternoon.']
          ];
  }

  return { columns, rows, colWidths, sheetName };
};

// ============================================================================
// 4. BỘ PHÂN TÍCH DÒNG EXCEL / CSV -> BẢN GHI CHUẨN (`VOCAB` / `SENTENCE` / `COCOON`)
// ============================================================================

/**
 * Đọc mảng 2 chiều thô từ 1 Sheet Excel/CSV và chuyển đổi thành danh sách đối tượng
 * sẵn sàng truyền vào `QuestionBankStore.saveBatch(lang, bankType, items, { source })`.
 * Hỗ trợ: đồng nghĩa header Anh/Việt, Smart Multi-Tab fallback `sheetName` -> `level`,
 * suy luận `ask_mode`, tự tái tạo `full_sentence` <-> `blank_sentence` và gom nhóm
 * `Cocoon 1 - N` kế thừa metadata đoạn văn (P3-4, P3-5).
 *
 * @param {any[][]} rawRows
 * @param {any} bankType
 * @param {any} lang
 * @param {string} [sheetName='']
 * @returns {Record<string, any>[]}
 */
export const parseSheetRowsToBankItems = (rawRows, bankType, lang, sheetName = '') => {
  if (!Array.isArray(rawRows) || rawRows.length < 2) return [];
  const safeType = normalizeBankType(bankType);
  const safeLang = normalizeLang(lang);

  // Tìm dòng tiêu đề hợp lệ đầu tiên (trong 5 dòng đầu đề phòng có dòng tiêu đề phụ)
  let headerRowIdx = -1;
  /** @type {Record<string, number>} */
  let colMap = {};

  const requiredMarkers =
    safeType === 'cocoon'
      ? ['passage_text', 'q_prompt', 'cocoon_id']
      : safeType === 'sentence'
        ? ['full_sentence', 'blank_sentence', 'wrong_sentence', 'target_word']
        : ['target', 'definition'];

  const scanLimit = Math.min(5, rawRows.length);
  for (let r = 0; r < scanLimit; r += 1) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;
    /** @type {Record<string, number>} */
    const candidateMap = {};
    for (let c = 0; c < row.length; c += 1) {
      const k = normalizeHeaderKey(row[c]);
      if (k && candidateMap[k] === undefined) candidateMap[k] = c;
    }
    if (requiredMarkers.some((m) => candidateMap[m] !== undefined)) {
      headerRowIdx = r;
      colMap = candidateMap;
      break;
    }
  }

  if (headerRowIdx < 0) return [];

  /** @param {any[]} row @param {string} key @returns {any} */
  const rawCell = (row, key) => {
    const idx = colMap[key];
    return idx !== undefined ? row[idx] : undefined;
  };
  /** @param {any[]} row @param {string} key @returns {string} */
  const strCell = (row, key) => safeExcelCell(rawCell(row, key));

  // ---- NHÁNH 1: VOCAB ----
  if (safeType === 'vocab') {
    /** @type {Record<string, any>[]} */
    const out = [];
    for (let r = headerRowIdx + 1; r < rawRows.length; r += 1) {
      const row = rawRows[r];
      if (!Array.isArray(row) || row.length === 0) continue;

      const target = strCell(row, 'target');
      if (!target) continue;

      const subTypeRaw = strCell(row, 'sub_type').toLowerCase();
      const subType =
        subTypeRaw.includes('odd')
          ? 'odd_one_out'
          : subTypeRaw.includes('pron')
            ? 'pronunciation'
            : subTypeRaw.includes('image')
              ? 'image_quiz'
              : subTypeRaw.includes('match')
                ? 'match'
                : 'vocab_mcq';

      const distractors = [
        strCell(row, 'distractor_1'),
        strCell(row, 'distractor_2'),
        strCell(row, 'distractor_3')
      ].filter(Boolean);

      const { askMode, optionsLang } = inferAskModeAndOptionsLang(
        strCell(row, 'ask_mode'),
        distractors,
        safeLang,
        subType
      );

      out.push({
        ...(strCell(row, 'id') ? { id: strCell(row, 'id') } : {}),
        level: parseFlexibleLevel(rawCell(row, 'level'), safeLang, sheetName),
        contentTier: parseFlexibleTier(rawCell(row, 'content_tier')),
        subType,
        askMode,
        optionsLang,
        topic: strCell(row, 'topic') || 'General',
        target,
        definition: strCell(row, 'definition'),
        pronunciation: strCell(row, 'pronunciation'),
        distractors,
        explanation: strCell(row, 'explanation'),
        imageKeyword: strCell(row, 'image_keyword'),
        partOfSpeech: strCell(row, 'part_of_speech')
      });
    }
    return out;
  }

  // ---- NHÁNH 2: SENTENCE ----
  if (safeType === 'sentence') {
    /** @type {Record<string, any>[]} */
    const out = [];
    for (let r = headerRowIdx + 1; r < rawRows.length; r += 1) {
      const row = rawRows[r];
      if (!Array.isArray(row) || row.length === 0) continue;

      let fullSentence = strCell(row, 'full_sentence');
      let blankSentence = normalizeBlankPlaceholders(strCell(row, 'blank_sentence'));
      const targetWord = strCell(row, 'target_word');
      const wrongSentence = strCell(row, 'wrong_sentence');
      const wrongWord = strCell(row, 'wrong_word');

      if (!fullSentence && !blankSentence && !wrongSentence) continue;

      const originRaw = strCell(row, 'origin_type').toLowerCase();
      const originType =
        originRaw.includes('spot')
          ? 'spot_mistake'
          : originRaw.includes('scramble')
            ? 'scramble'
            : originRaw.includes('match')
              ? 'match'
              : originRaw.includes('mcq')
                ? 'sentence_mcq'
                : originRaw.includes('fill')
                  ? 'fill_blank'
                  : wrongSentence && wrongWord
                    ? 'spot_mistake'
                    : blankSentence || targetWord
                      ? 'fill_blank'
                      : 'sentence_mcq';

      // Tự tái tạo 2 chiều full_sentence <-> blank_sentence (P3-5)
      if (!fullSentence && blankSentence && targetWord) {
        fullSentence = blankSentence.replace(DEFAULT_BLANK, targetWord);
      } else if (!fullSentence && wrongSentence && wrongWord && targetWord) {
        fullSentence = wrongSentence.includes(wrongWord)
          ? wrongSentence.replace(wrongWord, targetWord)
          : wrongSentence;
      }

      if (originType === 'fill_blank' && !blankSentence && fullSentence && targetWord) {
        blankSentence = autoPunchBlankFromFull(fullSentence, targetWord, safeLang);
      }

      const distractors = [
        strCell(row, 'distractor_1'),
        strCell(row, 'distractor_2'),
        strCell(row, 'distractor_3')
      ].filter(Boolean);

      const { askMode, optionsLang } =
        originType === 'sentence_mcq'
          ? inferAskModeAndOptionsLang(
              strCell(row, 'ask_mode'),
              distractors,
              safeLang,
              'sentence_mcq'
            )
          : { askMode: 'term', optionsLang: safeLang };

      out.push({
        ...(strCell(row, 'id') ? { id: strCell(row, 'id') } : {}),
        level: parseFlexibleLevel(rawCell(row, 'level'), safeLang, sheetName),
        contentTier: parseFlexibleTier(rawCell(row, 'content_tier')),
        originType,
        askMode,
        optionsLang,
        topic: strCell(row, 'topic') || 'General',
        grammarTopicId: strCell(row, 'grammar_topic_id'),
        grammarLabel: strCell(row, 'grammar_label'),
        sentenceForm: strCell(row, 'sentence_form'),
        fullSentence,
        blankSentence,
        targetWord,
        wrongSentence,
        wrongWord,
        distractors,
        translation: strCell(row, 'translation'),
        explanation: strCell(row, 'explanation')
      });
    }
    return out;
  }

  // ---- NHÁNH 3: COCOON (GOM NHÓM 1 - N THEO COCOON_ID + KẾ THỪA METADATA P3-5) ----
  /** @type {Map<string, Record<string, any>>} */
  const groups = new Map();
  let lastGroupKey = '';

  for (let r = headerRowIdx + 1; r < rawRows.length; r += 1) {
    const row = rawRows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    const rawId = strCell(row, 'cocoon_id');
    const passageText = strCell(row, 'passage_text');
    const qPrompt = strCell(row, 'q_prompt');
    const qRawAnswer = rawCell(row, 'q_answer');
    const hasAnswer = qRawAnswer !== undefined && qRawAnswer !== null && String(qRawAnswer).trim() !== '';

    if (!rawId && !passageText && !qPrompt) continue;

    let groupKey = rawId;
    if (!groupKey) {
      groupKey = passageText ? `coc_${shortTextHash(passageText)}` : lastGroupKey;
    }
    if (!groupKey) continue;
    lastGroupKey = groupKey;

    let group = groups.get(groupKey);
    if (!group) {
      const originRaw = strCell(row, 'origin_game').toLowerCase();
      const originGame =
        originRaw === 'dual'
          ? 'dual'
          : originRaw.includes('listen')
            ? 'listening'
            : 'reading';
      const fmtRaw = strCell(row, 'format').toLowerCase();
      group = {
        id: rawId || groupKey,
        level: parseFlexibleLevel(rawCell(row, 'level'), safeLang, sheetName),
        contentTier: parseFlexibleTier(rawCell(row, 'content_tier')),
        originGame,
        format: fmtRaw === 'dialogue' ? 'dialogue' : 'monologue',
        topic: strCell(row, 'topic') || 'General',
        passageTitle: strCell(row, 'passage_title'),
        passageText,
        passageTranslation: strCell(row, 'passage_translation'),
        questions: []
      };
      groups.set(groupKey, group);
    } else {
      // Kế thừa bổ sung nếu dòng sau mới điền metadata đoạn văn
      if (!group.passageText && passageText) group.passageText = passageText;
      if (!group.passageTitle && strCell(row, 'passage_title')) {
        group.passageTitle = strCell(row, 'passage_title');
      }
      if (!group.passageTranslation && strCell(row, 'passage_translation')) {
        group.passageTranslation = strCell(row, 'passage_translation');
      }
    }

    if (qPrompt && hasAnswer) {
      const rawQType = strCell(row, 'q_type').toLowerCase();
      const qType =
        rawQType === 'tfng' || rawQType.includes('true')
          ? 'tfng'
          : rawQType.includes('fill')
            ? 'fill_blank'
            : 'mcq';

      const qAnswer =
        qType === 'tfng' ? normalizeTfngAnswer(qRawAnswer) : safeExcelCell(qRawAnswer);
      const qDistractors =
        qType === 'mcq'
          ? [
              strCell(row, 'q_distractor_1'),
              strCell(row, 'q_distractor_2'),
              strCell(row, 'q_distractor_3')
            ].filter(Boolean)
          : [];

      group.questions.push({
        type: qType,
        prompt: qPrompt,
        answer: qAnswer,
        distractors: qDistractors,
        explanation: strCell(row, 'q_explanation')
      });
    }
  }

  return Array.from(groups.values()).filter(
    (g) => Boolean(g.passageText) && Array.isArray(g.questions) && g.questions.length > 0
  );
};