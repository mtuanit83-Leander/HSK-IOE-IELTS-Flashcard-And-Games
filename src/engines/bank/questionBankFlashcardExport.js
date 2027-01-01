// ============================================================================
// FILE: src/engines/bank/questionBankFlashcardExport.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phương án 2 (Hợp nhất Kho AI & Kho Cũ)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 18:12 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM, 0 xlsx, 0 export default -> Knip = 0)
//           chuyển đổi dữ liệu từ 6 Kho Đề Chuẩn (`vocab` / `sentence`) sang
//           định dạng Thẻ Flashcard 12 Cột chuẩn Master File 9 Tabs:
//           1. Tối ưu 100% cho TTS & HanziWriter: dùng `fullSentence` hoàn chỉnh
//              cho `fill_blank` / `spot_mistake`, gỡ dấu `*...*` & `<u>` trên
//              `pronunciation`, tách từ gốc sạch cho `odd_one_out` và đẩy bộ 4 từ
//              cùng chi tiết đục lỗ/sửa lỗi xuống cột `example`.
//           2. Cô lập ngôn ngữ EN/ZH (`[S17]`), lọc bỏ từ khóa ảnh bẩn chứa CJK
//              hoặc dấu Tiếng Việt để tránh bắn rác lên Bing Image Proxy.
//           3. Chia Tab tăng dần `1 -> 9`, bỏ Tab rỗng và khử trùng theo khóa
//              Unicode NFC giữ lại bản ghi có điểm độ giàu thông tin cao nhất.
// ============================================================================

import { normalizeBankType } from './questionBankNormalizer.js';

const MAX_EXCEL_CELL_CHARS = 32700;
const DEFAULT_BLANK = '[__________]';
const CJK_REGEX = /[\u4e00-\u9fff]/;
const VI_DIACRITIC_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

/**
 * 12 cột chuẩn Master File Flashcard 3D (khớp 1:1 với `excelExportUtils` & Google Sheets).
 */
export const FLASHCARD_12_COLUMNS = [
  'term',
  'pronunciation',
  'definition',
  'analysis',
  'sinoViet',
  'example',
  'image',
  'partOfSpeech',
  'topic',
  'grammar_type',
  'level',
  'language'
];

const FLASHCARD_12_COL_WIDTHS = [34, 22, 28, 42, 16, 44, 20, 15, 18, 28, 13, 10];

// ============================================================================
// 1. TIỆN ÍCH THUẦN LÀM SẠCH Ô, NGÔN NGỮ, NGỮ ÂM, ẢNH & ĐỘ GIÀU THÔNG TIN
// ============================================================================

/**
 * Chuẩn hóa chuỗi ô Excel sạch & cắt an toàn dưới giới hạn 32.767 ký tự.
 * @param {any} val
 * @returns {string}
 */
const safeCell = (val) => {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/^\uFEFF/, '').trim();
  return str.length > MAX_EXCEL_CELL_CHARS ? str.slice(0, MAX_EXCEL_CELL_CHARS) : str;
};

/**
 * Kiểm tra dấu hiệu ngôn ngữ tiếng Việt cũ cần chặn theo luật [S17].
 * @param {any} rawVal
 * @returns {boolean}
 */
const isDeprecatedVi = (rawVal) => {
  const s = String(rawVal || '')
    .trim()
    .toLowerCase();
  return s === 'vi' || s.startsWith('vi_') || s.startsWith('vi-');
};

/**
 * Chuẩn hóa ngôn ngữ xuất hợp lệ (`'en'` | `'zh'`; trả `null` nếu là `'vi'`).
 * @param {any} rawLang
 * @returns {'en' | 'zh' | null}
 */
const resolveStrictLang = (rawLang) => {
  const s = String(rawLang || '')
    .trim()
    .toLowerCase();
  if (!s || isDeprecatedVi(s)) return null;
  if (s === 'en' || s.startsWith('en_') || s.startsWith('en-')) return 'en';
  if (
    s === 'zh' ||
    s === 'cn' ||
    s.startsWith('zh_') ||
    s.startsWith('zh-') ||
    s.startsWith('hsk')
  ) {
    return 'zh';
  }
  return null;
};

/**
 * Trích xuất số cấp độ (1..9) để đặt đúng mã Tab `${lang}_level_N`.
 * @param {any} rawLevel
 * @returns {number}
 */
const extractLevelNumber = (rawLevel) => {
  const m = String(rawLevel || '').match(/([1-9])/);
  if (!m) return 4;
  const n = Number(m[1]);
  return n >= 1 && n <= 9 ? n : 4;
};

/**
 * Gỡ bỏ ký hiệu gạch chân ngữ âm (`*...*`, `<u>...</u>`) giúp TTS và HanziWriter đọc sạch.
 * @param {string} rawText
 * @returns {string}
 */
const stripPhoneticStars = (rawText) =>
  safeCell(rawText)
    .replace(/<\/?u>/gi, '')
    .replace(/\*/g, '')
    .trim();

/**
 * Lọc sạch cột `image` cho thẻ Flashcard 3D:
 * - Giữ nguyên URL `http(s)://...` hợp lệ.
 * - Với từ khóa tìm ảnh, loại bỏ nếu chứa ký tự CJK hoặc dấu Tiếng Việt để không bắn rác lên Bing.
 * @param {any} rawImage
 * @returns {string}
 */
const sanitizeFlashcardImage = (rawImage) => {
  const clean = safeCell(rawImage);
  if (!clean) return '';
  if (/^https?:\/\/.+/i.test(clean)) return clean;
  if (CJK_REGEX.test(clean) || VI_DIACRITIC_REGEX.test(clean)) return '';
  return clean;
};

/**
 * Chuẩn hóa nhãn `grammar_type` gồm tên chuyên đề & bậc `Tier: LOW/MIDDLE/HIGH`.
 * @param {Record<string, any>} item
 * @returns {string}
 */
const formatGrammarTypeCell = (item) => {
  const tierRaw = String(item?.contentTier || 'middle')
    .trim()
    .toLowerCase();
  const tierUpper =
    tierRaw === 'low' ? 'LOW' : tierRaw === 'high' ? 'HIGH' : 'MIDDLE';
  const parts = [];
  const label = safeCell(item?.grammarLabel);
  if (label) parts.push(label);
  parts.push(`Tier: ${tierUpper}`);
  return parts.join(', ');
};

/**
 * Tính điểm độ giàu thông tin của 1 thẻ 12 cột để chọn bản tốt nhất khi khử trùng NFC.
 * @param {Record<string, string>} card
 * @returns {number}
 */
const computeCardRichnessScore = (card) => {
  let score = 0;
  if (card.definition) score += 2;
  if (card.analysis) score += 2;
  if (card.pronunciation) score += 1;
  if (card.example) score += 1;
  if (card.image) score += 1;
  return score;
};

/**
 * Chuẩn hóa khóa khử trùng Unicode NFC (không phân biệt hoa/thường & khoảng trắng rìa).
 * @param {string} term
 * @returns {string}
 */
const buildNfcTermKey = (term) => {
  const str = String(term || '').trim();
  const normalized = typeof str.normalize === 'function' ? str.normalize('NFC') : str;
  return normalized.replace(/\s+/g, ' ').toLowerCase();
};

// ============================================================================
// 2. CHUYỂN ĐỔI 1 BẢN GHI KHO ĐỀ (`vocab` / `sentence`) -> THẺ 12 CỘT CHUẨN
// ============================================================================

/**
 * Chuyển đổi 1 bản ghi từ Kho Đề `vocab` hoặc `sentence` sang đối tượng Thẻ Flashcard
 * 12 cột chuẩn Master File (`null` nếu là `cocoon`, bản ghi rỗng hoặc vi phạm `[S17]`).
 *
 * @param {Record<string, any>} item
 * @param {any} bankType
 * @param {any} lang
 * @returns {Record<string, string> | null}
 */
export const convertBankItemToFlashcard12Col = (item, bankType, lang) => {
  if (!item || typeof item !== 'object') return null;

  const safeType = normalizeBankType(bankType);
  if (safeType === 'cocoon') return null;

  if (isDeprecatedVi(lang) || isDeprecatedVi(item.lang) || isDeprecatedVi(item.level)) {
    return null;
  }

  const safeLang = resolveStrictLang(lang) || resolveStrictLang(item.lang || item.level);
  if (!safeLang) return null;

  const levelNum = extractLevelNumber(item.level);
  const canonicalLevel = `${safeLang}_level_${levelNum}`;
  const topic = safeCell(item.topic) || 'General';
  const grammarType = formatGrammarTypeCell(item);

  let term = '';
  let pronunciation = '';
  let definition = '';
  let analysis = '';
  let sinoViet = '';
  let example = '';
  let image = '';
  let partOfSpeech = '';

  if (safeType === 'vocab') {
    const subType = String(item.subType || 'vocab_mcq')
      .trim()
      .toLowerCase();

    if (subType === 'odd_one_out') {
      const words =
        Array.isArray(item.words) && item.words.length > 0
          ? item.words.map(safeCell).filter(Boolean)
          : [safeCell(item.target), ...(Array.isArray(item.distractors) ? item.distractors.map(safeCell) : [])].filter(Boolean);

      term = safeCell(item.target);
      pronunciation = safeCell(item.pronunciation);
      definition = safeCell(item.definition) || 'Từ khác loại';
      analysis = safeCell(item.explanation);
      example = words.length > 0 ? `Bộ 4 từ: ${words.join(' • ')}` : '';
      partOfSpeech = 'Odd One Out';
    } else if (subType === 'pronunciation') {
      const rawTarget = safeCell(item.target);
      const words =
        Array.isArray(item.words) && item.words.length > 0
          ? item.words.map(safeCell).filter(Boolean)
          : [rawTarget, ...(Array.isArray(item.distractors) ? item.distractors.map(safeCell) : [])].filter(Boolean);
      const phonetics = Array.isArray(item.phonetics)
        ? item.phonetics.map(safeCell).filter(Boolean)
        : safeCell(item.pronunciation).includes('|')
          ? safeCell(item.pronunciation)
              .split('|')
              .map(safeCell)
              .filter(Boolean)
          : [];

      let targetPhonetic = '';
      if (words.length > 0 && phonetics.length === words.length) {
        const matchIdx = words.findIndex(
          (w) =>
            w.toLowerCase() === rawTarget.toLowerCase() ||
            stripPhoneticStars(w).toLowerCase() === stripPhoneticStars(rawTarget).toLowerCase()
        );
        if (matchIdx >= 0) targetPhonetic = phonetics[matchIdx];
      }
      if (!targetPhonetic) {
        targetPhonetic = phonetics[0] || safeCell(item.pronunciation);
      }

      term = stripPhoneticStars(rawTarget);
      pronunciation = targetPhonetic;
      definition = safeCell(item.definition) || 'Từ khác phát âm';
      analysis = safeCell(item.explanation);

      const exParts = [];
      if (words.length > 0) exParts.push(`Bộ 4 từ: ${words.join(' • ')}`);
      if (phonetics.length > 0) exParts.push(`Phiên âm: ${phonetics.join(' | ')}`);
      example = exParts.join(' | ');
      partOfSpeech = 'Pronunciation';
    } else {
      term = safeCell(item.target);
      pronunciation = safeCell(item.pronunciation);
      definition = safeCell(item.definition);
      analysis = safeCell(item.explanation);
      sinoViet = safeCell(item.sinoViet);
      example = safeCell(item.example);
      image = sanitizeFlashcardImage(item.imageKeyword || item.image);
      partOfSpeech =
        safeCell(item.partOfSpeech) || (subType === 'image_quiz' ? 'Image Quiz' : 'Vocab');
    }
  } else {
    // ---- KHO CÂU VĂN (`sentence`) ----
    const originType = String(item.originType || 'fill_blank')
      .trim()
      .toLowerCase();
    const blankSentence = safeCell(item.blankSentence);
    const wrongSentence = safeCell(item.wrongSentence);
    const wrongWord = safeCell(item.wrongWord);
    const targetWord = safeCell(item.targetWord);

    let fullSentence = safeCell(item.fullSentence);
    if (!fullSentence && blankSentence && targetWord) {
      fullSentence = blankSentence.replace(DEFAULT_BLANK, targetWord);
    } else if (!fullSentence && wrongSentence && wrongWord && targetWord) {
      fullSentence = wrongSentence.includes(wrongWord)
        ? wrongSentence.replace(wrongWord, targetWord)
        : wrongSentence;
    }

    term = fullSentence || wrongSentence || blankSentence;
    analysis = safeCell(item.explanation);

    if (originType === 'fill_blank') {
      definition = safeCell(item.translation) || targetWord;
      const exParts = [];
      if (blankSentence) exParts.push(`Đục lỗ: ${blankSentence}`);
      if (targetWord) exParts.push(`Đáp án: ${targetWord}`);
      example = exParts.join(' | ');
      partOfSpeech = 'Fill Blank';
    } else if (originType === 'spot_mistake') {
      const fixPair = wrongWord && targetWord ? `${wrongWord} → ${targetWord}` : targetWord;
      definition = safeCell(item.translation) || (fixPair ? `Sửa: ${fixPair}` : '');
      const exParts = [];
      if (wrongSentence) exParts.push(`Câu sai: ${wrongSentence}`);
      if (fixPair) exParts.push(`Sửa: ${fixPair}`);
      example = exParts.join(' | ');
      partOfSpeech = 'Spot Mistake';
    } else {
      definition = safeCell(item.translation) || targetWord;
      partOfSpeech = originType === 'scramble' ? 'Scramble' : 'Sentence';
    }
  }

  if (!term) return null;

  return {
    term: safeCell(term),
    pronunciation: safeCell(pronunciation),
    definition: safeCell(definition),
    analysis: safeCell(analysis),
    sinoViet: safeCell(sinoViet),
    example: safeCell(example),
    image: safeCell(image),
    partOfSpeech: safeCell(partOfSpeech),
    topic: safeCell(topic),
    grammar_type: safeCell(grammarType),
    level: canonicalLevel,
    language: safeLang
  };
};

// ============================================================================
// 3. GOM NHÓM 9 TABS & KHỬ TRÙNG NFC THEO ĐỘ GIÀU THÔNG TIN
// ============================================================================

/**
 * Chuyển đổi danh sách bản ghi Kho Đề (`vocab` hoặc `sentence`) thành tập cấu trúc
 * nhiều Tab Master File (`en_level_1..9` / `zh_level_1..9`), khử trùng NFC trong từng
 * Tab bằng điểm độ giàu thông tin và loại bỏ Tab rỗng.
 *
 * @param {any[]} items
 * @param {any} bankType
 * @param {any} lang
 * @returns {{
 *   lang: 'en' | 'zh' | null,
 *   bankType: 'vocab' | 'sentence' | 'cocoon',
 *   columns: string[],
 *   colWidths: number[],
 *   sheets: Array<{
 *     sheetName: string,
 *     levelKey: string,
 *     levelNum: number,
 *     columns: string[],
 *     colWidths: number[],
 *     rows: string[][],
 *     cards: Record<string, string>[]
 *   }>,
 *   totalRows: number,
 *   skipped: number,
 *   duplicatesRemoved: number
 * }}
 */
export const buildFlashcard12ColSheets = (items, bankType, lang) => {
  const safeType = normalizeBankType(bankType);
  const safeLang = resolveStrictLang(lang);

  const emptyResult = {
    lang: safeLang,
    bankType: safeType,
    columns: FLASHCARD_12_COLUMNS.slice(),
    colWidths: FLASHCARD_12_COL_WIDTHS.slice(),
    sheets: [],
    totalRows: 0,
    skipped: 0,
    duplicatesRemoved: 0
  };

  if (!safeLang || safeType === 'cocoon' || !Array.isArray(items) || items.length === 0) {
    return emptyResult;
  }

  /** @type {Map<number, Map<string, { card: Record<string, string>, score: number }>>} */
  const levelBuckets = new Map();
  let skipped = 0;
  let duplicatesRemoved = 0;

  for (let i = 0; i < items.length; i += 1) {
    const card = convertBankItemToFlashcard12Col(items[i], safeType, safeLang);
    if (!card) {
      skipped += 1;
      continue;
    }

    const levelNum = extractLevelNumber(card.level);
    let termMap = levelBuckets.get(levelNum);
    if (!termMap) {
      termMap = new Map();
      levelBuckets.set(levelNum, termMap);
    }

    const nfcKey = buildNfcTermKey(card.term);
    if (!nfcKey) {
      skipped += 1;
      continue;
    }

    const score = computeCardRichnessScore(card);
    const existing = termMap.get(nfcKey);
    if (!existing) {
      termMap.set(nfcKey, { card, score });
    } else {
      duplicatesRemoved += 1;
      if (score > existing.score) {
        termMap.set(nfcKey, { card, score });
      }
    }
  }

  const sortedLevels = Array.from(levelBuckets.keys()).sort((a, b) => a - b);
  /** @type {Array<{ sheetName: string, levelKey: string, levelNum: number, columns: string[], colWidths: number[], rows: string[][], cards: Record<string, string>[] }>} */
  const sheets = [];
  let totalRows = 0;

  for (let i = 0; i < sortedLevels.length; i += 1) {
    const levelNum = sortedLevels[i];
    const termMap = levelBuckets.get(levelNum);
    if (!termMap || termMap.size === 0) continue;

    const levelKey = `${safeLang}_level_${levelNum}`;
    const cards = Array.from(termMap.values()).map((entry) => entry.card);
    const rows = cards.map((card) =>
      FLASHCARD_12_COLUMNS.map((col) => safeCell(card[col]))
    );
    totalRows += rows.length;

    sheets.push({
      sheetName: levelKey.slice(0, 31),
      levelKey,
      levelNum,
      columns: FLASHCARD_12_COLUMNS.slice(),
      colWidths: FLASHCARD_12_COL_WIDTHS.slice(),
      rows,
      cards
    });
  }

  return {
    lang: safeLang,
    bankType: safeType,
    columns: FLASHCARD_12_COLUMNS.slice(),
    colWidths: FLASHCARD_12_COL_WIDTHS.slice(),
    sheets,
    totalRows,
    skipped,
    duplicatesRemoved
  };
};