// ============================================================================
// FILE: src/engines/bank/crossGameAdapter.js
// NGUỒN GỐC: Tầng 3 (Engines/Bank) — Phase 2A (Động cơ Biến hình Đa hình 0ms)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 21:37 (GMT+7)
// NHIỆM VỤ: Động cơ Biến hình Đa hình 0ms · 0 Token (`CrossGameAdapter`) rút
//           đề từ 6 Kho Đề Chuẩn (`QuestionBankStore`) và chuyển đổi trực tiếp
//           khớp 1:1 hợp đồng Schema `examNormalizer.js` cho đủ 10/10 Mini-Games:
//           1. Kho `sentence` -> `FillBlank` (cả Hell Mode `openClozeSafe`),
//              `SpotMistake` (bóc ngoặc Open-Cloze + Casing Parity đầu câu),
//              `Scramble` (bóc ngoặc `"went (go)"` + tách `parts[]` & `noiseWords`),
//              `Quiz (Câu)` (khóa `askMode`/`optionsLang` & `includeFillBlankAsGrammarMcq`),
//              `Match (Câu)` (gom cặp + `shuffleNoAdjacent`).
//           2. Kho `vocab` -> `Quiz (Từ)` (bọc `{ question, options, origin }`),
//              `Match (Từ)` (`playableRounds`/`canPlay` + `shuffleNoAdjacent`),
//              `ImageQuiz` (chặn từ khóa ảnh CJK/VI/URL rác), `OddOneOut`,
//              `Pronunciation` (hỗ trợ cả đường `words[4]` lẫn đường `autoVault`).
//           3. Kho `cocoon` -> Liên thông 2 chiều `Listening` (`listeningEligible`,
//              `type: 'listening'`, giữ thứ tự `TFNG`) <-> `Reading` (100% bài nghe).
//           4. Đồng bộ 100% giữa `countAvailable()` và `adaptFromBank()`, hỗ trợ
//              `excludeIds` + `excludeHashes` + `findBankItemByHash()` (chống dội
//              Auto-Vault D1), 1 named export duy nhất (`Knip = 0`), R05=0/R06=0.
// ============================================================================

import {
  shuffleArray,
  buildSmartImageUrl,
  detectSentence
} from '../../utils/helpers.js';
import { hasPositionLockedOption } from '../../utils/aiRuntimeUtils.js';
import { normalizeContentTiers } from '../pedagogy/grammarSyllabusEngine.js';
import { InstantDedupLedger } from './instantDedupLedger.js';
import { QuestionBankStore } from './questionBankStore.js';

// ============================================================================
// 1. HẰNG SỐ CHUẨN HÓA, TỪ ĐIỂN LỌC ẢNH SẠCH & BIỂU THỨC OPEN-CLOZE
// ============================================================================

const BLANK_TOKEN_REGEX = /\[_{2,}\]/;
const BLANK_PAREN_HINT_REGEX = /(\[_{2,}\])\s*\([^()]{1,32}\)/g;
const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07]/g;
const CJK_CHAR_REGEX = /[\u4e00-\u9fff]/g;
const VI_DIACRITIC_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;
const URL_LIKE_REGEX = /^(?:https?:\/\/|www\.|data:)/i;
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

/**
 * Chuẩn hóa ngôn ngữ học tuyệt đối về `'en'` hoặc `'zh'` (`R06A = 0`).
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
const normalizeLang = (rawLang) => {
  const s = String(rawLang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  return s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('hsk')
    ? 'zh'
    : 'en';
};

/**
 * Chuẩn hóa tên trò chơi về 1 trong 10 mã chuẩn của `CrossGameAdapter`.
 * @param {any} rawGameType
 * @returns {string}
 */
const normalizeGameType = (rawGameType) => {
  const s = String(rawGameType || '')
    .trim()
    .toLowerCase();
  if (s.includes('fill_blank') || s.includes('fillblank')) return 'fillblank';
  if (s.includes('spot_mistake') || s.includes('spotmistake')) return 'spotmistake';
  if (s.includes('scramble')) return 'scramble';
  if (s.includes('image_quiz') || s.includes('imagequiz')) return 'imagequiz';
  if (s.includes('odd_one_out') || s.includes('oddoneout')) return 'oddoneout';
  if (s.includes('pronunciation')) return 'pronunciation';
  if (s.includes('listening')) return 'listening';
  if (s.includes('reading')) return 'reading';
  if (s.includes('match')) return 'match';
  return 'quiz';
};

/**
 * Định tuyến loại kho (`vocab` / `sentence` / `cocoon`) theo tên game & chế độ Từ/Câu.
 * @param {any} gameType
 * @param {any} [dataMode='vocab']
 * @returns {'vocab' | 'sentence' | 'cocoon'}
 */
const resolveBankTypeInternal = (gameType, dataMode = 'vocab') => {
  const g = normalizeGameType(gameType);
  if (g === 'listening' || g === 'reading') return 'cocoon';
  if (g === 'fillblank' || g === 'spotmistake' || g === 'scramble') {
    return 'sentence';
  }
  if (g === 'oddoneout' || g === 'pronunciation' || g === 'imagequiz') {
    return 'vocab';
  }
  return String(dataMode || '').trim().toLowerCase() === 'sentence'
    ? 'sentence'
    : 'vocab';
};

/**
 * Chuẩn hóa chuỗi so sánh Unicode NFC (bỏ dấu gạch chân kết hợp `\u0332`).
 * @param {any} value
 * @returns {string}
 */
const normalizeCompareKey = (value) => {
  const raw = String(value ?? '').replace(/\u0332/g, '');
  if (!raw.trim()) return '';
  let s = raw;
  try {
    s = raw.normalize('NFC');
  } catch {
    // Giữ nguyên nếu môi trường không hỗ trợ NFC
  }
  return s.replace(CURLY_APOSTROPHE_REGEX, "'").trim().toLowerCase();
};

/**
 * Escape ký tự đặc biệt trước khi dựng RegExp động.
 * @param {string} str
 * @returns {string}
 */
const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Bóc ngoặc gợi ý Open-Cloze ngay sau lỗ trống `[__________] (for)` -> `[__________]` (E1).
 * @param {string} blankSentence
 * @returns {string}
 */
const stripBlankParentheticalHint = (blankSentence) =>
  String(blankSentence || '')
    .replace(BLANK_PAREN_HINT_REGEX, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

/**
 * Bóc ngoặc gợi ý Open-Cloze còn sót trong câu đã tái tạo `"She went (go) home."` -> `"She went home."` (D4/E2).
 * @param {string} fullSentence
 * @param {string} [targetWord='']
 * @returns {string}
 */
const stripReconstructedOpenClozeHint = (fullSentence, targetWord = '') => {
  let text = String(fullSentence || '').trim();
  if (!text) return '';
  const target = String(targetWord || '').trim();
  if (target) {
    const re = new RegExp(`(${escapeRegExp(target)})\\s*\\([^()]{1,32}\\)`, 'gi');
    text = text.replace(re, '$1');
  }
  return text.replace(/\s{2,}/g, ' ').replace(/\s+([.,?!;:])/g, '$1').trim();
};

/**
 * Áp Casing Parity cho từ thế vào đầu câu Tiếng Anh (E3).
 * @param {string} word
 * @param {boolean} atStart
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const applyStartCasing = (word, atStart, lang) => {
  const clean = String(word || '').trim();
  if (!clean || !atStart || lang !== 'en') return clean;
  if (/^[a-z]/.test(clean)) {
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  return clean;
};

/**
 * Kiểm định từ khóa ảnh Tiếng Anh sạch (chặn CJK, dấu Tiếng Việt, URL, rác) (E9).
 * @param {any} rawKeyword
 * @returns {boolean}
 */
const isCleanEnglishImageKeyword = (rawKeyword) => {
  if (typeof rawKeyword !== 'string') return false;
  const kw = rawKeyword.trim();
  if (kw.length < 2) return false;
  if (INVALID_IMAGE_KEYWORDS.has(kw.toLowerCase())) return false;
  if (URL_LIKE_REGEX.test(kw)) return false;
  CJK_CHAR_REGEX.lastIndex = 0;
  if (CJK_CHAR_REGEX.test(kw)) return false;
  if (VI_DIACRITIC_REGEX.test(kw)) return false;
  return /[a-zA-Z]{2,}/.test(kw);
};

/**
 * Trộn mảng phương án Fisher-Yates nhưng tôn trọng `hasPositionLockedOption` (SSoT).
 * @template T
 * @param {T[]} options
 * @returns {T[]}
 */
const shuffleOptionsSafe = (options) => {
  if (!Array.isArray(options) || options.length <= 1) return options || [];
  if (hasPositionLockedOption(options)) return options.slice();
  return shuffleArray(options.slice());
};

/**
 * Trộn mảng ô Match bảo đảm không có 2 ô bẫy `isTrap` đứng cạnh nhau (khớp 1:1 `examNormalizer.js`).
 * @param {any[]} arr
 * @returns {any[]}
 */
const shuffleNoAdjacentTraps = (arr) => {
  let res = arr.slice();
  let tries = 0;
  while (tries < 50) {
    res = shuffleArray(res);
    let hasAdj = false;
    for (let i = 0; i < res.length - 1; i += 1) {
      if (res[i]?.isTrap && res[i + 1]?.isTrap) {
        hasAdj = true;
        break;
      }
    }
    if (!hasAdj) return res;
    tries += 1;
  }
  return res;
};

/**
 * Làm sạch 1 danh sách distractors loại rỗng & bản trùng NFC với đáp án đúng.
 * @param {any} rawList
 * @param {string} correctText
 * @param {number} [maxCount=3]
 * @returns {string[]}
 */
const cleanDistractors = (rawList, correctText, maxCount = 3) => {
  if (!Array.isArray(rawList)) return [];
  const normCorr = normalizeCompareKey(correctText);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const val = rawList[i];
    const txt =
      typeof val === 'string'
        ? val.trim()
        : val && typeof val === 'object' && typeof val.text === 'string'
          ? val.text.trim()
          : '';
    const key = normalizeCompareKey(txt);
    if (!key || key === normCorr || seen.has(key)) continue;
    seen.add(key);
    out.push(txt);
    if (out.length >= maxCount) break;
  }
  return out;
};

/**
 * Gắn bộ cờ nhận diện nguồn Kho Đề thống nhất cho mọi câu sau khi biến hình.
 * @param {Record<string, any>} item
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {'en' | 'zh'} lang
 * @returns {Record<string, any>}
 */
const buildBankMetaFlags = (item, bankType, lang) => ({
  _fromQuestionBank: true,
  _bankItemId: String(item.id || ''),
  _bankType: bankType,
  _bankLang: lang,
  _bankSource: String(item.source || 'ai'),
  _bankExactHash: String(item.exactHash || ''),
  _isRescued: false,
  isAiGenerated: item.source === 'ai'
});

/**
 * Tính lại câu sạch hoàn chỉnh từ bản ghi Kho `sentence` (bóc ngoặc Open-Cloze nếu có).
 * @param {Record<string, any>} item
 * @returns {string}
 */
const resolveCleanSentence = (item) => {
  const target = String(item.targetWord || '').trim();
  let full = String(item.fullSentence || '').trim();
  if (!full && item.blankSentence) {
    const cleanBlank = stripBlankParentheticalHint(item.blankSentence);
    full = target ? cleanBlank.replace(BLANK_TOKEN_REGEX, target) : cleanBlank;
  }
  return stripReconstructedOpenClozeHint(full, target);
};

/**
 * Lấy danh sách distractor sạch cho biến hình `FillBlank -> SpotMistake` (bỏ ký tự `/` hoặc ngoặc).
 * @param {Record<string, any>} item
 * @returns {string[]}
 */
const getCleanSpotMistakeDistractors = (item) =>
  cleanDistractors(item.distractors, String(item.targetWord || ''), 3).filter(
    (d) => !/[()/\\]/.test(d)
  );

// ============================================================================
// 2. BỘ LỌC ỨNG VIÊN ĐỒNG BỘ 1:1 GIỮA `countAvailable()` & `adaptFromBank()`
// ============================================================================

/**
 * Kiểm tra 1 bản ghi Kho Đề có đủ điều kiện biến hình sang `gameType` mục tiêu hay không.
 * @param {Record<string, any>} item
 * @param {string} gameType
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {'en' | 'zh'} lang
 * @param {Record<string, any>} filter
 * @returns {boolean}
 */
const isEligibleForGame = (item, gameType, bankType, lang, filter) => {
  if (!item || typeof item !== 'object') return false;

  const askMode =
    filter.askMode === 'def' || filter.isReverse ? 'def' : 'term';
  const expectedOptLang = askMode === 'def' ? lang : 'vi';
  const isHellMode = String(filter.difficulty || '').toLowerCase() === 'hell';

  if (gameType === 'fillblank') {
    if (item.originType !== 'fill_blank') return false;
    const blank = String(item.blankSentence || '').trim();
    const target = String(item.targetWord || '').trim();
    if (!blank || !target || !BLANK_TOKEN_REGEX.test(blank)) return false;
    if ((isHellMode || filter.openClozeSafeOnly) && item.openClozeSafe !== true) {
      return false;
    }
    return true;
  }

  if (gameType === 'spotmistake') {
    if (item.originType === 'spot_mistake') {
      const ws = String(item.wrongSentence || '').trim();
      const ww = String(item.wrongWord || '').trim();
      const corr = String(item.targetWord || '').trim();
      return Boolean(ws && ww && corr && ws.includes(ww));
    }
    if (item.originType === 'fill_blank' && item.pedagogyVerified === true) {
      const blank = String(item.blankSentence || '').trim();
      const target = String(item.targetWord || '').trim();
      return Boolean(
        blank &&
          target &&
          BLANK_TOKEN_REGEX.test(blank) &&
          getCleanSpotMistakeDistractors(item).length > 0
      );
    }
    return false;
  }

  if (gameType === 'scramble') {
    const cleanFull = resolveCleanSentence(item);
    if (!cleanFull) return false;
    if (lang === 'zh') {
      const cjk = cleanFull.match(CJK_CHAR_REGEX);
      return Boolean(cjk && cjk.length >= 4);
    }
    return cleanFull.split(/\s+/).filter(Boolean).length >= 3;
  }

  if (gameType === 'quiz') {
    if (bankType === 'vocab') {
      if (item.subType !== 'vocab_mcq') return false;
      if (!String(item.target || '').trim() || !String(item.definition || '').trim()) {
        return false;
      }
      if (item.askMode !== askMode || item.optionsLang !== expectedOptLang) {
        return false;
      }
      const correctTxt = askMode === 'def' ? item.target : item.definition;
      return cleanDistractors(item.distractors, correctTxt, 3).length >= 3;
    }

    // Kho sentence -> Quiz (Câu)
    if (item.originType === 'sentence_mcq') {
      const full = resolveCleanSentence(item);
      const trans = String(item.translation || '').trim();
      if (!full || !trans) return false;
      if (item.askMode !== askMode || item.optionsLang !== expectedOptLang) {
        return false;
      }
      const correctTxt = askMode === 'def' ? full : trans;
      return cleanDistractors(item.distractors, correctTxt, 3).length >= 3;
    }

    // Biến hình FillBlank -> Grammar Cloze MCQ kiểm soát chặt theo D7
    const allowFillBlankAsMcq =
      filter.includeFillBlankAsGrammarMcq === true ||
      (filter.includeFillBlankAsGrammarMcq !== false && askMode !== 'def');
    if (
      allowFillBlankAsMcq &&
      item.originType === 'fill_blank' &&
      item.pedagogyVerified === true
    ) {
      const blank = String(item.blankSentence || '').trim();
      const target = String(item.targetWord || '').trim();
      return Boolean(
        blank &&
          target &&
          BLANK_TOKEN_REGEX.test(blank) &&
          cleanDistractors(item.distractors, target, 3).length >= 3
      );
    }
    return false;
  }

  if (gameType === 'match') {
    if (bankType === 'sentence') {
      return Boolean(resolveCleanSentence(item) && String(item.translation || '').trim());
    }
    return Boolean(
      String(item.target || '').trim() && String(item.definition || '').trim()
    );
  }

  if (gameType === 'oddoneout') {
    if (item.subType !== 'odd_one_out') return false;
    const words = Array.isArray(item.words) ? item.words : [];
    const targetKey = normalizeCompareKey(item.target);
    return (
      words.length === 4 &&
      Boolean(targetKey) &&
      words.some((w) => normalizeCompareKey(w) === targetKey)
    );
  }

  if (gameType === 'pronunciation') {
    if (item.subType !== 'pronunciation') return false;
    const targetKey = normalizeCompareKey(item.target);
    if (!targetKey) return false;
    const words = Array.isArray(item.words) ? item.words : [];
    const hasWordsPath =
      words.length === 4 && words.some((w) => normalizeCompareKey(w) === targetKey);
    const hasAutoVaultPath =
      cleanDistractors(item.distractors, String(item.target || ''), 3).length >= 3;
    return hasWordsPath || hasAutoVaultPath;
  }

  if (gameType === 'imagequiz') {
    const target = String(item.target || '').trim();
    if (!target || !isCleanEnglishImageKeyword(item.imageKeyword)) return false;
    if (item.optionsLang && item.optionsLang !== lang && item.subType !== 'image_quiz') {
      return false;
    }
    return cleanDistractors(item.distractors, target, 3).length >= 3;
  }

  if (gameType === 'listening') {
    if (item.listeningEligible !== true) return false;
    if (!String(item.passageText || '').trim()) return false;
    const qs = Array.isArray(item.questions) ? item.questions : [];
    return qs.some(
      (q) =>
        q &&
        (q.type === 'mcq' || q.type === 'tfng') &&
        String(q.prompt || '').trim() &&
        String(q.answer || '').trim()
    );
  }

  if (gameType === 'reading') {
    if (!String(item.passageText || '').trim()) return false;
    const qs = Array.isArray(item.questions) ? item.questions : [];
    return qs.some(
      (q) => q && String(q.prompt || '').trim() && String(q.answer || '').trim()
    );
  }

  return false;
};

/**
 * Truy vấn tập ứng viên hợp lệ đã xếp theo LRP từ `QuestionBankStore.query`
 * và lọc bỏ `excludeIds`, `excludeHashes`, `onlyUnplayed` & điều kiện từng game.
 * @param {Record<string, any>} filter
 * @returns {{ gameType: string, bankType: 'vocab' | 'sentence' | 'cocoon', lang: 'en' | 'zh', items: any[] }}
 */
const getEligibleBankItems = (filter = {}) => {
  const safeFilter = filter && typeof filter === 'object' ? filter : {};
  const lang = normalizeLang(safeFilter.lang);
  const gameType = normalizeGameType(safeFilter.gameType);
  const bankType = resolveBankTypeInternal(gameType, safeFilter.dataMode);
  const isHellMode = String(safeFilter.difficulty || '').toLowerCase() === 'hell';

  const queried = QuestionBankStore.query({
    lang,
    bankType,
    levels: safeFilter.levels ?? safeFilter.level,
    contentTiers:
      safeFilter.contentTiers !== undefined && safeFilter.contentTiers !== null
        ? normalizeContentTiers(safeFilter.contentTiers)
        : safeFilter.contentTier
          ? normalizeContentTiers(safeFilter.contentTier)
          : undefined,
    grammarFocusId: safeFilter.grammarFocusId,
    excludeIds: Array.isArray(safeFilter.excludeIds)
      ? safeFilter.excludeIds
      : undefined,
    listeningEligibleOnly: gameType === 'listening',
    openClozeSafeOnly:
      gameType === 'fillblank' && (isHellMode || Boolean(safeFilter.openClozeSafeOnly))
  });

  const excludeHashSet =
    Array.isArray(safeFilter.excludeHashes) && safeFilter.excludeHashes.length > 0
      ? new Set(safeFilter.excludeHashes.map((h) => String(h)))
      : null;

  const eligible = queried.filter((item) => {
    if (!item) return false;
    if (safeFilter.onlyUnplayed && (Number(item.playCount) || 0) > 0) return false;
    if (excludeHashSet && item.exactHash && excludeHashSet.has(String(item.exactHash))) {
      return false;
    }
    return isEligibleForGame(item, gameType, bankType, lang, safeFilter);
  });

  return { gameType, bankType, lang, items: eligible };
};

// ============================================================================
// 3. CÁC BỘ BIẾN HÌNH NGUYÊN MẪU 0ms CHO 10/10 MINI-GAMES (KHỚP 1:1 NORMALIZER)
// ============================================================================

/**
 * Biến hình bản ghi Kho `sentence` -> `FillBlank`.
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptFillBlank = (item, lang) => {
  const fullSentence = resolveCleanSentence(item);
  const distractors = cleanDistractors(item.distractors, String(item.targetWord || ''), 3);
  const origin = {
    term: fullSentence || String(item.targetWord || ''),
    definition: String(item.translation || ''),
    analysis: String(item.explanation || ''),
    level: item.level,
    topic: item.topic || 'General',
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || ''
  };
  return {
    ...buildBankMetaFlags(item, 'sentence', lang),
    displaySentence: String(item.blankSentence || ''),
    fullSentence,
    targetWord: String(item.targetWord || ''),
    distractors,
    hint: String(item.translation || ''),
    explanation: String(item.explanation || ''),
    level: item.level,
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || '',
    grammarCategory: item.grammarCategory || '',
    sentenceForm: item.sentenceForm || '',
    openClozeSafe: Boolean(item.openClozeSafe),
    type: 'sentence',
    origin
  };
};

/**
 * Biến hình bản ghi Kho `sentence` (`spot_mistake` hoặc `fill_blank` đạt chuẩn) -> `SpotMistake`.
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptSpotMistake = (item, lang) => {
  const fullSentence = resolveCleanSentence(item);
  let wrongSentence = String(item.wrongSentence || '').trim();
  let wrongWord = String(item.wrongWord || '').trim();
  const correction = String(item.targetWord || '').trim();

  if (item.originType !== 'spot_mistake' || !wrongSentence || !wrongWord) {
    const cleanBlank = stripBlankParentheticalHint(String(item.blankSentence || ''));
    const matchBlank = cleanBlank.match(BLANK_TOKEN_REGEX);
    const blankAtStart = Boolean(matchBlank && matchBlank.index === 0);
    const pool = getCleanSpotMistakeDistractors(item);
    const picked = shuffleArray(pool)[0] || pool[0] || '';
    wrongWord = applyStartCasing(picked, blankAtStart, lang);
    wrongSentence = cleanBlank.replace(BLANK_TOKEN_REGEX, wrongWord);
  }

  const origin = {
    term: fullSentence || wrongSentence,
    definition: String(item.translation || ''),
    analysis: String(item.explanation || ''),
    level: item.level,
    topic: item.topic || 'General',
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || ''
  };
  return {
    ...buildBankMetaFlags(item, 'sentence', lang),
    wrongSentence,
    wrongWord,
    correction,
    targetWord: correction,
    fullSentence,
    translation: String(item.translation || ''),
    explanation: String(item.explanation || ''),
    level: item.level,
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || '',
    origin
  };
};

/**
 * Biến hình bản ghi Kho `sentence` -> `Scramble` (bóc ngoặc Open-Cloze + xuất `parts[]` chuẩn `examNormalizer`).
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 * @param {Record<string, any>} filter
 */
const adaptScramble = (item, lang, filter) => {
  const cleanFull = resolveCleanSentence(item);
  const isZh = lang === 'zh';
  const isSentence = detectSentence ? detectSentence(cleanFull) : cleanFull.includes(' ');
  const isHardMode = Boolean(
    filter.hardMode || String(filter.difficulty || '').toLowerCase() === 'hard'
  );

  /** @param {string[]} arr */
  const cleanTokens = (arr) =>
    arr
      .map((p) => {
        let cleaned = String(p || '').replace(
          /^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu,
          ''
        );
        if (!isZh) cleaned = cleaned.toLowerCase();
        return cleaned;
      })
      .filter((p) => p.trim() !== '');

  const rawParts = isZh
    ? cleanFull.split('')
    : isSentence
      ? cleanFull.split(/\s+/)
      : cleanFull.split('');
  const baseParts = cleanTokens(rawParts);
  const baseKeySet = new Set(baseParts.map((p) => normalizeCompareKey(p)));

  /** @type {string[]} */
  let noiseWords = [];
  if (isHardMode && Array.isArray(item.distractors) && item.distractors.length > 0) {
    const rawNoise = isZh
      ? item.distractors.flatMap((d) => String(d || '').replace(/\s/g, '').split(''))
      : item.distractors;
    noiseWords = shuffleArray(cleanTokens(rawNoise))
      .filter((tok) => !baseKeySet.has(normalizeCompareKey(tok)))
      .slice(0, 2);
  }

  const parts = shuffleArray([...baseParts, ...noiseWords]);
  const originObj = {
    term: cleanFull,
    definition: String(item.translation || ''),
    analysis: String(item.explanation || ''),
    level: item.level,
    topic: item.topic || 'General',
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || ''
  };

  return {
    ...buildBankMetaFlags(item, 'sentence', lang),
    ...originObj,
    origin: originObj,
    parts,
    noiseWords
  };
};

/**
 * Biến hình Kho `vocab` hoặc Kho `sentence` -> `Quiz` (bọc `{ question, options, origin }` chuẩn `examNormalizer`).
 * @param {Record<string, any>} item
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {'en' | 'zh'} lang
 * @param {Record<string, any>} filter
 */
const adaptQuiz = (item, bankType, lang, filter) => {
  const askMode = filter.askMode === 'def' || filter.isReverse ? 'def' : 'term';

  if (bankType === 'vocab') {
    const correctText =
      askMode === 'def' ? String(item.target || '') : String(item.definition || '');
    const wrongs = cleanDistractors(item.distractors, correctText, 3);
    const options = shuffleOptionsSafe([
      { text: correctText, isCorrect: true },
      ...wrongs.map((w) => ({ text: w, isCorrect: false }))
    ]);
    const correctIndex = options.findIndex((o) => o.isCorrect);
    const baseObj = {
      term: String(item.target || ''),
      definition: String(item.definition || ''),
      pronunciation: String(item.pronunciation || ''),
      analysis: String(item.explanation || ''),
      explanation: String(item.explanation || ''),
      example: String(item.example || ''),
      partOfSpeech: String(item.partOfSpeech || ''),
      topic: item.topic || 'General',
      level: item.level,
      contentTier: item.contentTier
    };
    return {
      ...buildBankMetaFlags(item, 'vocab', lang),
      ...baseObj,
      question: baseObj,
      options,
      correctIndex,
      origin: baseObj,
      askMode,
      optionsLang: item.optionsLang || (askMode === 'def' ? lang : 'vi'),
      questionStyle: 'vocab_mcq'
    };
  }

  // Sentence -> FillBlank biến hình sang Grammar Cloze MCQ
  if (item.originType === 'fill_blank') {
    const cleanBlank = stripBlankParentheticalHint(String(item.blankSentence || ''));
    const fullSentence = resolveCleanSentence(item);
    const targetWord = String(item.targetWord || '');
    const wrongs = cleanDistractors(item.distractors, targetWord, 3);
    const options = shuffleOptionsSafe([
      { text: targetWord, isCorrect: true },
      ...wrongs.map((w) => ({ text: w, isCorrect: false }))
    ]);
    const correctIndex = options.findIndex((o) => o.isCorrect);
    const baseObj = {
      term: cleanBlank,
      displaySentence: cleanBlank,
      fullSentence,
      targetWord,
      definition: String(item.translation || ''),
      analysis: String(item.explanation || ''),
      explanation: String(item.explanation || ''),
      topic: item.topic || 'General',
      level: item.level,
      contentTier: item.contentTier,
      grammarTopicId: item.grammarTopicId || '',
      grammarLabel: item.grammarLabel || ''
    };
    return {
      ...buildBankMetaFlags(item, 'sentence', lang),
      ...baseObj,
      question: baseObj,
      options,
      correctIndex,
      origin: baseObj,
      askMode: 'term',
      optionsLang: lang,
      questionStyle: 'grammar_cloze_mcq'
    };
  }

  // Sentence -> Sentence MCQ gốc
  const fullSentence = resolveCleanSentence(item);
  const translation = String(item.translation || '');
  const correctText = askMode === 'def' ? fullSentence : translation;
  const wrongs = cleanDistractors(item.distractors, correctText, 3);
  const options = shuffleOptionsSafe([
    { text: correctText, isCorrect: true },
    ...wrongs.map((w) => ({ text: w, isCorrect: false }))
  ]);
  const correctIndex = options.findIndex((o) => o.isCorrect);
  const baseObj = {
    term: fullSentence,
    fullSentence,
    definition: translation,
    analysis: String(item.explanation || ''),
    explanation: String(item.explanation || ''),
    topic: item.topic || 'General',
    level: item.level,
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || ''
  };
  return {
    ...buildBankMetaFlags(item, 'sentence', lang),
    ...baseObj,
    question: baseObj,
    options,
    correctIndex,
    origin: baseObj,
    askMode,
    optionsLang: item.optionsLang || (askMode === 'def' ? lang : 'vi'),
    questionStyle: 'sentence_mcq'
  };
};

/**
 * Gom 3–6 bản ghi độc nhất không trùng NFC thành 1 bàn `Match` khớp 1:1 `examNormalizer.js`
 * (kèm `leftItems`, `rightItems` trộn `shuffleNoAdjacentTraps`).
 * @param {any[]} eligibleItems
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {'en' | 'zh'} lang
 * @param {Record<string, any>} filter
 * @returns {any[]}
 */
const adaptMatchBoard = (eligibleItems, bankType, lang, filter) => {
  const minPairs = Math.max(2, Number(filter.minPairs) || 3);
  const pairsCount = Math.max(minPairs, Number(filter.pairsCount) || 5);
  const isHardMode = Boolean(
    filter.hardMode || String(filter.difficulty || '').toLowerCase() === 'hard'
  );

  /** @type {Set<string>} */
  const usedLeft = new Set();
  /** @type {Set<string>} */
  const usedRight = new Set();
  /** @type {any[]} */
  const picked = [];

  for (let i = 0; i < eligibleItems.length && picked.length < pairsCount; i += 1) {
    const it = eligibleItems[i];
    const leftText =
      bankType === 'sentence' ? resolveCleanSentence(it) : String(it.target || '').trim();
    const rightText =
      bankType === 'sentence'
        ? String(it.translation || '').trim()
        : String(it.definition || '').trim();
    const lk = normalizeCompareKey(leftText);
    const rk = normalizeCompareKey(rightText);
    if (!lk || !rk || usedLeft.has(lk) || usedRight.has(rk)) continue;
    usedLeft.add(lk);
    usedRight.add(rk);
    picked.push({ item: it, term: leftText, definition: rightText });
  }

  if (picked.length < minPairs) return [];

  const now = Date.now();
  const pairs = picked.map((p) => ({
    term: p.term,
    definition: p.definition,
    pronunciation: p.item.pronunciation || '',
    level: p.item.level,
    _bankItemId: p.item.id
  }));

  /** @type {Array<{ term: string, distortedTerm: string, definition: string, explanation: string, originalTerm: string }>} */
  const traps = [];
  if (isHardMode) {
    for (let i = 0; i < picked.length && traps.length < 2; i += 1) {
      const dists = Array.isArray(picked[i].item.distractors)
        ? picked[i].item.distractors
        : [];
      for (let j = 0; j < dists.length && traps.length < 2; j += 1) {
        const cand = String(dists[j] || '').trim();
        const ck = normalizeCompareKey(cand);
        if (!ck || usedLeft.has(ck) || usedRight.has(ck)) continue;
        usedLeft.add(ck);
        traps.push({
          term: cand,
          distortedTerm: cand,
          definition: '',
          explanation: picked[i].item.explanation || 'Ô bẫy nhiễu từ Thư viện Đề.',
          originalTerm: picked[i].term
        });
      }
    }
  }

  const leftItems = pairs.map((c, idx) => ({
    id: `left_${idx}_${now}`,
    term: c.term,
    definition: c.definition,
    isTrap: false,
    origin: c
  }));

  const rightItems = [
    ...pairs.map((c, idx) => ({
      id: `right_real_${idx}_${now}`,
      term: c.term,
      definition: c.definition,
      isTrap: false
    })),
    ...traps.map((t, idx) => ({
      id: `right_trap_${idx}_${now}`,
      term: t.distortedTerm,
      isTrap: true,
      originalTerm: t.originalTerm,
      explanation: t.explanation
    }))
  ];

  const primary = picked[0].item;
  return [
    {
      ...buildBankMetaFlags(primary, bankType, lang),
      _bankItemIds: picked.map((p) => String(p.item.id)),
      _bankExactHashes: picked.map((p) => String(p.item.exactHash || '')),
      pairs,
      traps,
      leftItems: shuffleNoAdjacentTraps(leftItems),
      rightItems: shuffleNoAdjacentTraps(rightItems)
    }
  ];
};

/**
 * Biến hình Kho `vocab` -> `OddOneOut`.
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptOddOneOut = (item, lang) => {
  const targetKey = normalizeCompareKey(item.target);
  const shuffledWords = shuffleArray(item.words.slice(0, 4));
  const correctIndex = shuffledWords.findIndex(
    (w) => normalizeCompareKey(w) === targetKey
  );
  return {
    ...buildBankMetaFlags(item, 'vocab', lang),
    words: shuffledWords,
    oddWord: String(item.target || ''),
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    explanation: String(item.explanation || ''),
    topic: item.topic || 'General',
    level: item.level,
    contentTier: item.contentTier
  };
};

/**
 * Biến hình Kho `vocab` -> `Pronunciation` (hỗ trợ kép đường `words[4]` & đường `autoVault` D5).
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptPronunciation = (item, lang) => {
  const targetKey = normalizeCompareKey(item.target);
  const words = Array.isArray(item.words) ? item.words : [];
  const phonetics = Array.isArray(item.phonetics) ? item.phonetics : [];
  const hasWordsPath =
    words.length === 4 && words.some((w) => normalizeCompareKey(w) === targetKey);

  /** @type {Array<{ text: string, phonetic: string, isCorrect: boolean }>} */
  const rawOptions = hasWordsPath
    ? words.map((w, idx) => ({
        text: String(w || '').trim(),
        phonetic: String(phonetics[idx] || '').trim(),
        isCorrect: normalizeCompareKey(w) === targetKey
      }))
    : [
        { text: String(item.target || '').trim(), phonetic: '', isCorrect: true },
        ...cleanDistractors(item.distractors, String(item.target || ''), 3).map((d) => ({
          text: d,
          phonetic: '',
          isCorrect: false
        }))
      ];

  const options = shuffleArray(rawOptions);
  const correctIndex = options.findIndex((o) => o.isCorrect);

  return {
    ...buildBankMetaFlags(item, 'vocab', lang),
    options,
    words: options.map((o) => o.text),
    phonetics: options.map((o) => o.phonetic),
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    explanation: String(item.explanation || ''),
    level: item.level,
    contentTier: item.contentTier
  };
};

/**
 * Biến hình Kho `vocab` -> `ImageQuiz` (khớp 1:1 `examNormalizer.js`, lọc sạch từ khóa ảnh E9).
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptImageQuiz = (item, lang) => {
  const target = String(item.target || '').trim();
  const imageKeyword = String(item.imageKeyword || '').trim();
  const image = buildSmartImageUrl(imageKeyword, '', 'vocab');
  const wrongs = cleanDistractors(item.distractors, target, 3);
  const options = shuffleOptionsSafe([
    { text: target, isCorrect: true },
    ...wrongs.map((w) => ({ text: w, isCorrect: false }))
  ]);
  const correctIndex = options.findIndex((o) => o.isCorrect);
  const baseObj = {
    term: target,
    definition: String(item.definition || ''),
    image,
    imageKeyword,
    pronunciation: String(item.pronunciation || ''),
    analysis: String(item.explanation || ''),
    explanation: String(item.explanation || ''),
    level: item.level,
    contentTier: item.contentTier
  };

  return {
    ...buildBankMetaFlags(item, 'vocab', lang),
    ...baseObj,
    question: baseObj,
    options,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    origin: baseObj
  };
};

/**
 * Biến hình Kho `cocoon` (`listeningEligible === true`) -> `Listening` (khớp `examNormalizer.js` & giữ thứ tự `TFNG`).
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptListening = (item, lang) => {
  const qs = Array.isArray(item.questions) ? item.questions : [];
  const child =
    qs.find(
      (q) =>
        q &&
        (q.type === 'mcq' || q.type === 'tfng') &&
        String(q.prompt || '').trim() &&
        String(q.answer || '').trim()
    ) || qs[0];

  const isTfng = child?.type === 'tfng';
  /** @type {Array<{ text: string, isCorrect: boolean }>} */
  let options = [];

  if (isTfng) {
    const cleanAns = normalizeCompareKey(child.answer);
    const isTrue = cleanAns === 'true' || cleanAns === 't';
    const isFalse = cleanAns === 'false' || cleanAns === 'f';
    const isNg =
      cleanAns === 'not given' || cleanAns === 'ng' || cleanAns === 'notgiven';
    options = [
      { text: 'True', isCorrect: isTrue },
      { text: 'False', isCorrect: isFalse },
      { text: 'Not Given', isCorrect: isNg }
    ];
    if (!options.some((o) => o.isCorrect)) options[0].isCorrect = true;
  } else {
    const ans = String(child?.answer || '').trim();
    const rawPool =
      Array.isArray(child?.distractors) && child.distractors.length > 0
        ? child.distractors
        : Array.isArray(child?.options)
          ? child.options
          : [];
    const wrongs = cleanDistractors(rawPool, ans, 3);
    options = shuffleOptionsSafe([
      { text: ans, isCorrect: true },
      ...wrongs.map((w) => ({ text: w, isCorrect: false }))
    ]);
  }

  const correctIndex = options.findIndex((o) => o.isCorrect);
  return {
    ...buildBankMetaFlags(item, 'cocoon', lang),
    type: 'listening',
    audioScript: String(item.passageText || ''),
    translation: String(item.passageTranslation || ''),
    title: String(item.passageTitle || ''),
    question: String(child?.prompt || ''),
    term: String(child?.prompt || ''),
    options,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    explanation: String(child?.explanation || ''),
    subType: isTfng ? 'tfng' : 'mcq',
    originGame: item.originGame || 'listening',
    level: item.level,
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || ''
  };
};

/**
 * Biến hình Kho `cocoon` (100% bài `reading` + `listening` + `dual`) -> Tổ Kén `ReadingGame` (E7).
 * @param {Record<string, any>} item
 * @param {'en' | 'zh'} lang
 */
const adaptReading = (item, lang) => {
  const qs = Array.isArray(item.questions) ? item.questions : [];
  const formattedQuestions = qs
    .filter((q) => q && String(q.prompt || '').trim() && String(q.answer || '').trim())
    .map((q) => {
      const qType = q.type === 'tfng' || q.type === 'fill_blank' ? q.type : 'mcq';
      const ans = String(q.answer || '').trim();
      /** @type {string[]} */
      let opts = [];
      if (qType === 'tfng') {
        opts = ['True', 'False', 'Not Given'];
      } else if (qType === 'mcq') {
        const rawPool =
          Array.isArray(q.distractors) && q.distractors.length > 0
            ? q.distractors
            : Array.isArray(q.options)
              ? q.options
              : [];
        const wrongs = cleanDistractors(rawPool, ans, 3);
        const mapped = shuffleOptionsSafe([
          { text: ans, isCorrect: true },
          ...wrongs.map((w) => ({ text: w, isCorrect: false }))
        ]);
        opts = mapped.map((o) => o.text);
      }
      return {
        type: qType,
        questionText: String(q.prompt || '').trim(),
        options: opts,
        correctAnswer: ans,
        explanation: String(q.explanation || '').trim()
      };
    });

  return {
    ...buildBankMetaFlags(item, 'cocoon', lang),
    passage: String(item.passageText || ''),
    title: String(item.passageTitle || ''),
    translation: String(item.passageTranslation || ''),
    originGame: item.originGame || 'reading',
    format: item.format || 'monologue',
    topic: item.topic || 'General',
    level: item.level,
    contentTier: item.contentTier,
    grammarTopicId: item.grammarTopicId || '',
    grammarLabel: item.grammarLabel || '',
    questions: formattedQuestions
  };
};

// ============================================================================
// 4. ĐỘNG CƠ ĐA HÌNH THỐNG NHẤT (SINGLE NAMED EXPORT — KNIP = 0)
// ============================================================================

export const CrossGameAdapter = {
  /**
   * Định tuyến loại kho (`vocab` / `sentence` / `cocoon`) tương ứng trò chơi.
   * @param {any} gameType
   * @param {any} [dataMode='vocab']
   * @returns {'vocab' | 'sentence' | 'cocoon'}
   */
  resolveBankType: (gameType, dataMode = 'vocab') =>
    resolveBankTypeInternal(gameType, dataMode),

  /**
   * Đảm bảo Kho Đề mục tiêu & Sổ Tay Chống Trùng đã được Merge-Safe Hydrate (Singleton Promise).
   * @param {any} gameType
   * @param {any} lang
   * @param {any} [dataMode='vocab']
   * @returns {Promise<any[]>}
   */
  ensureReady: (gameType, lang, dataMode = 'vocab') => {
    const safeLang = normalizeLang(lang);
    const bankType = resolveBankTypeInternal(gameType, dataMode);
    if (typeof InstantDedupLedger?.ensureHydrated === 'function') {
      InstantDedupLedger.ensureHydrated(safeLang).catch(() => {});
    }
    return QuestionBankStore.ensureHydrated(safeLang, bankType);
  },

  /**
   * Tra cứu đồng bộ 0ms trên RAM Mirror để lấy bản ghi Kho Đề khớp `exactHash`
   * (phục vụ chốt D1: gắn sẵn `_bankItemId` cho câu AI vừa Auto-Vault & chặn dội lặp).
   * @param {any} lang
   * @param {any} bankType
   * @param {string} exactHash
   * @returns {Record<string, any> | null}
   */
  findBankItemByHash: (lang, bankType, exactHash) => {
    if (!exactHash) return null;
    const safeLang = normalizeLang(lang);
    const items = QuestionBankStore.getBankItems(safeLang, bankType);
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i] && items[i].exactHash === exactHash) {
        return items[i];
      }
    }
    return null;
  },

  /**
   * Đếm chính xác số câu khả dụng khớp 1:1 với `adaptFromBank` (kèm `playableRounds` & `canPlay` cho Match D6).
   * @param {Record<string, any>} [filter={}]
   * @returns {{ total: number, unplayed: number, played: number, bankType: 'vocab' | 'sentence' | 'cocoon', playableRounds: number, canPlay: boolean }}
   */
  countAvailable: (filter = {}) => {
    const { gameType, bankType, items } = getEligibleBankItems(filter);
    const total = items.length;
    let unplayed = 0;
    for (let i = 0; i < total; i += 1) {
      if ((Number(items[i]?.playCount) || 0) === 0) unplayed += 1;
    }
    const played = total - unplayed;

    if (gameType === 'match') {
      const minPairs = Math.max(2, Number(filter?.minPairs) || 3);
      const pairsCount = Math.max(minPairs, Number(filter?.pairsCount) || 5);
      const canPlay = total >= minPairs;
      const playableRounds = canPlay ? Math.max(1, Math.floor(total / pairsCount)) : 0;
      return { total, unplayed, played, bankType, playableRounds, canPlay };
    }

    return {
      total,
      unplayed,
      played,
      bankType,
      playableRounds: total,
      canPlay: total > 0
    };
  },

  /**
   * Rút đề theo thứ tự Least-Recently-Played & biến hình 0ms sang cấu trúc chuẩn của 10/10 Mini-Games.
   * @param {Record<string, any>} [filter={}]
   * @returns {any[]}
   */
  adaptFromBank: (filter = {}) => {
    const safeFilter = filter && typeof filter === 'object' ? filter : {};
    const { gameType, bankType, lang, items } = getEligibleBankItems(safeFilter);
    if (items.length === 0) return [];

    if (gameType === 'match') {
      return adaptMatchBoard(items, bankType, lang, safeFilter);
    }

    const limit = Math.max(0, Number(safeFilter.limit) || 0);
    const slice = limit > 0 ? items.slice(0, limit) : items;

    /** @type {any[]} */
    const adapted = [];
    for (let i = 0; i < slice.length; i += 1) {
      const it = slice[i];
      if (gameType === 'fillblank') adapted.push(adaptFillBlank(it, lang));
      else if (gameType === 'spotmistake') adapted.push(adaptSpotMistake(it, lang));
      else if (gameType === 'scramble') adapted.push(adaptScramble(it, lang, safeFilter));
      else if (gameType === 'quiz') adapted.push(adaptQuiz(it, bankType, lang, safeFilter));
      else if (gameType === 'oddoneout') adapted.push(adaptOddOneOut(it, lang));
      else if (gameType === 'pronunciation') adapted.push(adaptPronunciation(it, lang));
      else if (gameType === 'imagequiz') adapted.push(adaptImageQuiz(it, lang));
      else if (gameType === 'listening') adapted.push(adaptListening(it, lang));
      else if (gameType === 'reading') adapted.push(adaptReading(it, lang));
    }
    return adapted;
  },

  /**
   * Rút và biến hình đúng 1 đề tối ưu nhất (Least-Recently-Played) hoặc trả về `null`.
   * @param {Record<string, any>} [filter={}]
   * @returns {any | null}
   */
  adaptOne: (filter = {}) => {
    const safeFilter = filter && typeof filter === 'object' ? filter : {};
    const gameType = normalizeGameType(safeFilter.gameType);
    const list = CrossGameAdapter.adaptFromBank(
      gameType === 'match' ? safeFilter : { ...safeFilter, limit: 1 }
    );
    return list.length > 0 ? list[0] : null;
  },

  /**
   * Đánh dấu câu hỏi đã hoàn thành tại Consumer để xoay vòng Least-Recently-Played.
   * @param {any} lang
   * @param {any} bankType
   * @param {string | string[]} ids
   * @returns {number}
   */
  markPlayed: (lang, bankType, ids) =>
    QuestionBankStore.markPlayed(normalizeLang(lang), bankType, ids),

  /**
   * Xóa câu lỗi khỏi Kho Đề và ghi vĩnh viễn vào Sổ Đen Blacklist của `InstantDedupLedger`.
   * @param {any} lang
   * @param {any} bankType
   * @param {string} itemId
   * @param {string} [reason='user_deleted']
   * @returns {boolean}
   */
  removeAndBlacklist: (lang, bankType, itemId, reason = 'user_deleted') =>
    QuestionBankStore.removeAndBlacklist(
      normalizeLang(lang),
      bankType,
      itemId,
      reason
    )
};