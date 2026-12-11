// ============================================================================
// FILE 58a/109: src/features/games/quiz/quizPayloadNormalizer.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Quiz) — Đợt 4A (Sóng 4 — Giải phẫu QuizGame)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 23:12 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM, 0 Side-Effect) chuyên trách cho QuizGame:
//           1. Hằng số nhịp đếm décigiây (1.5s / 1.0s / 0.3s), cửa sổ lịch sử 8 câu
//              và kho chốt chặn cứng song ngữ EN/ZH bất tử (HARD_FALLBACK_CARDS).
//           2. Bộ kiểm định 3 tín hiệu ngôn ngữ (isSentenceText, hasEnglishMorphology,
//              isNormalModeWrongLanguage, looksLikeForeignOption) chống 4 đáp án
//              ngoại ngữ lọt vào chiều Normal & bảo vệ Tiếng Việt không dấu.
//           3. Bộ chuẩn hóa payload ExamEngine/RetryBag (normalizeExamQuizPayload),
//              trích xuất chuỗi ngoại ngữ chuẩn câu văn (getQuestionForeignSpeechText),
//              đóng gói thẻ lỗi sai (buildNormalizedMistakeTarget), Túi nháp
//              (buildRetryBagPayload) và kiểm tra né câu vừa thoát (matchesSkippedTerm).
//           4. Hợp nhất cấu hình phiên chơi (resolveQuizConfig) theo thứ tự ưu tiên
//              chuẩn: savedState.config > propConfig > props > fc_quiz_config.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { normalizeGameTermKey } from '../common/gameHelpers.js';

// ============================================================================
// 1. BIỂU THỨC NGÔN NGỮ & HẰNG SỐ VẬN HÀNH QUIZ
// ============================================================================

export const VIETNAMESE_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
export const HANZI_REGEX = /[\u4e00-\u9fff]/;

const CJK_SENTENCE_PUNCT_REGEX = /[。？！，；]/;
const CLOZE_BLANK_REGEX = /(?:_{2,}|\[[\s_]+\]|\(\s*\)|（\s*）)/;
const ENGLISH_SPECIFIC_LETTER_REGEX = /[fjwz]/i;
const ENGLISH_MORPHOLOGY_REGEX =
  /(?:tion|sion|ment|ness|able|ible|ious|eous|ally|ing|ed|ly|th|sh|ch|ck|wh|gh|ph|qu|str|spr|thr)\b/i;
const ENGLISH_FUNCTION_WORD_REGEX =
  /\b(?:the|an|is|are|was|were|be|been|being|to|of|with|from|for|in|on|at|by|about|this|that|these|those|very|someone|something|having|making|taking|without|between|through)\b/i;

// Hằng số nhịp đếm décigiây (1 tenth = 100ms) loại bỏ 100% sai số dấu phẩy động
export const OFFLINE_COUNTDOWN_TENTHS = 15; // 1.5s
export const POST_READ_COUNTDOWN_TENTHS = 10; // 1.0s
export const OFFLINE_SKIP_GUARD_MS = 300; // 0.3s
export const ANSWER_POS_HISTORY_LIMIT = 8;

// Kho chốt chặn cứng cuối cùng (0% trả null khi cả mạng lẫn kho dự phòng đều trục trặc)
/** @type {Record<'en' | 'zh', Array<{ term: string, definition: string, pronunciation: string }>>} */
export const HARD_FALLBACK_CARDS = {
  en: [
    { term: 'Apple', definition: 'Quả táo', pronunciation: '/ˈæp.əl/' },
    { term: 'Book', definition: 'Quyển sách', pronunciation: '/bʊk/' },
    { term: 'Water', definition: 'Nước uống', pronunciation: '/ˈwɔː.tər/' },
    { term: 'House', definition: 'Ngôi nhà', pronunciation: '/haʊs/' },
    { term: 'School', definition: 'Trường học', pronunciation: '/skuːl/' },
    { term: 'Friend', definition: 'Người bạn', pronunciation: '/frend/' }
  ],
  zh: [
    { term: '苹果', definition: 'Quả táo', pronunciation: 'píngguǒ' },
    { term: '书本', definition: 'Quyển sách', pronunciation: 'shūběn' },
    { term: '喝水', definition: 'Uống nước', pronunciation: 'hē shuǐ' },
    { term: '学校', definition: 'Trường học', pronunciation: 'xuéxiào' },
    { term: '朋友', definition: 'Người bạn', pronunciation: 'péngyou' },
    { term: '老师', definition: 'Giáo viên', pronunciation: 'lǎoshī' }
  ]
};

/**
 * Chuẩn hóa khóa so khớp Unicode NFC nội bộ.
 * @param {any} val
 * @returns {string}
 */
const normalizeKey = (val) => normalizeGameTermKey(val);

// ============================================================================
// 2. BỘ KIỂM ĐỊNH 3 TÍN HIỆU NGÔN NGỮ (NORMAL & REVERSE)
// ============================================================================

/**
 * Nhận diện câu văn nội bộ chuẩn song ngữ EN & CJK.
 *
 * @param {any} text
 * @returns {boolean}
 */
export const isSentenceText = (text) => {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (HANZI_REGEX.test(clean)) {
    const hanziCount = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
    return hanziCount >= 5 || CJK_SENTENCE_PUNCT_REGEX.test(clean);
  }
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  return wordCount >= 4 || (wordCount >= 2 && /[.?!]$/.test(clean));
};

/**
 * Kiểm tra chuỗi có dấu vân tay hình thái Tiếng Anh
 * (tránh bắt nhầm Tiếng Việt không dấu như "Con voi", "Hoa sen").
 *
 * @param {any} text
 * @returns {boolean}
 */
export const hasEnglishMorphology = (text) => {
  const clean = String(text || '').trim();
  if (!clean || VIETNAMESE_DIACRITIC_REGEX.test(clean) || HANZI_REGEX.test(clean)) {
    return false;
  }
  if (!/[a-zA-Z]/.test(clean)) return false;
  return (
    ENGLISH_SPECIFIC_LETTER_REGEX.test(clean) ||
    ENGLISH_MORPHOLOGY_REGEX.test(clean) ||
    ENGLISH_FUNCTION_WORD_REGEX.test(clean)
  );
};

/**
 * Kiểm định 3 tín hiệu phát hiện tập phương án ngoại ngữ lọt vào chiều Normal
 * (Hỏi Từ/Câu -> Chọn Nghĩa Tiếng Việt).
 *
 * @param {Array<{ text?: string, isCorrect?: boolean }>} options
 * @param {Record<string, any>} question
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} isSentenceMode
 * @returns {boolean}
 */
export const isNormalModeWrongLanguage = (options, question, safeLang, isSentenceMode) => {
  if (!Array.isArray(options) || options.length === 0 || !question) return false;

  // Miễn trừ duy nhất cho câu Cloze Ngữ pháp thực sự có lỗ trống trên đề bài
  const hasRealBlank =
    CLOZE_BLANK_REGEX.test(String(question.term || '')) ||
    CLOZE_BLANK_REGEX.test(String(question.displaySentence || ''));
  if (hasRealBlank) return false;

  const foreignAnswer = isSentenceMode
    ? String(question.displaySentence || question.term || '').trim()
    : String(question.term || '').trim();
  const vietnameseAnswer = String(question.definition || '').trim();
  const foreignKey = normalizeKey(foreignAnswer);
  const vietnameseKey = normalizeKey(vietnameseAnswer);
  const correctOpt = options.find((o) => o && o.isCorrect);

  // Tín hiệu 1: Đáp án đúng trùng hệt Ngoại ngữ gốc thay vì Nghĩa Tiếng Việt
  if (
    correctOpt &&
    foreignKey &&
    vietnameseKey &&
    foreignKey !== vietnameseKey &&
    normalizeKey(correctOpt.text) === foreignKey
  ) {
    return true;
  }

  // Nhánh Tiếng Trung: bất kỳ đáp án đúng (hoặc >= 2 phương án) chứa chữ Hán là sai chiều
  if (safeLang === 'zh') {
    if (correctOpt && HANZI_REGEX.test(String(correctOpt.text || ''))) return true;
    const hanziCount = options.filter((o) => HANZI_REGEX.test(String(o?.text || ''))).length;
    if (hanziCount >= 2) return true;
    return false;
  }

  // Nhánh Tiếng Anh: Tín hiệu 2 — Nghĩa chuẩn có dấu Tiếng Việt nhưng đáp án đúng lại không dấu & lệch nghĩa
  if (
    correctOpt &&
    vietnameseAnswer &&
    VIETNAMESE_DIACRITIC_REGEX.test(vietnameseAnswer) &&
    !VIETNAMESE_DIACRITIC_REGEX.test(String(correctOpt.text || '')) &&
    normalizeKey(correctOpt.text) !== vietnameseKey
  ) {
    return true;
  }

  // Tín hiệu 3 — Đánh giá tập thể 4 phương án + dấu vân tay hình thái Tiếng Anh (bảo toàn Tiếng Việt không dấu)
  const noDiacriticCount = options.filter((o) => {
    const txt = String(o?.text || '').trim();
    return Boolean(txt) && /[a-zA-Z]/.test(txt) && !VIETNAMESE_DIACRITIC_REGEX.test(txt);
  }).length;
  const englishMorphCount = options.filter((o) => hasEnglishMorphology(o?.text)).length;

  if (noDiacriticCount >= Math.max(3, options.length - 1)) {
    if (englishMorphCount >= 2) return true;
    if (isSentenceMode && noDiacriticCount === options.length) return true;
    if (noDiacriticCount === options.length && englishMorphCount >= 1) return true;
  }

  return false;
};

/**
 * Kiểm tra chuỗi có mang hình thái Ngoại ngữ mục tiêu hay không (hỗ trợ tự phục hồi Đảo ngược).
 *
 * @param {any} text
 * @param {string} targetLang
 * @returns {boolean}
 */
export const looksLikeForeignOption = (text, targetLang) => {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (VIETNAMESE_DIACRITIC_REGEX.test(clean)) return false;
  if (targetLang === 'zh') return HANZI_REGEX.test(clean);
  return /[a-zA-Z]/.test(clean);
};

// ============================================================================
// 3. CHUẨN HÓA VĂN BẢN, LỖI SAI, TÚI NHÁP & CẤU HÌNH PHIÊN QUIZ
// ============================================================================

/**
 * Lấy chuỗi ngoại ngữ chuẩn để phát âm / lưu Sổ tay / lưu Lỗi sai
 * (ưu tiên displaySentence ở chế độ Câu văn).
 *
 * @param {any} questionData
 * @param {string} dataMode
 * @returns {string}
 */
export const getQuestionForeignSpeechText = (questionData, dataMode) => {
  const q = questionData?.question || questionData?.origin || questionData;
  if (!q || typeof q !== 'object') return '';
  if (dataMode === 'sentence' && q.displaySentence && String(q.displaySentence).trim()) {
    return String(q.displaySentence).trim();
  }
  return String(q.term || q.displaySentence || '').trim();
};

/**
 * Chuẩn hóa đối tượng câu hỏi trước khi đưa vào `createMistakePayload` / `handleExitDiscipline`
 * để chế độ Câu văn lưu trọn vẹn `displaySentence` thay vì chỉ 1 từ khóa rút gọn.
 *
 * @param {any} questionData
 * @param {string} dataMode
 * @returns {any}
 */
export const buildNormalizedMistakeTarget = (questionData, dataMode) => {
  if (!questionData || typeof questionData !== 'object') return questionData;
  const primaryText = getQuestionForeignSpeechText(questionData, dataMode);
  if (!primaryText) return questionData;

  if (questionData.question && typeof questionData.question === 'object') {
    return {
      ...questionData,
      question: {
        ...questionData.question,
        term: primaryText
      }
    };
  }

  return {
    ...questionData,
    term: primaryText
  };
};

/**
 * Đóng gói payload chuẩn cho Túi Nháp (kèm dấu chế độ _savedDataMode & _savedAskMode chống nhiễm chéo).
 *
 * @param {any} questionData
 * @param {Record<string, any>} [cfg={}]
 * @returns {Record<string, any> | null}
 */
export const buildRetryBagPayload = (questionData, cfg = {}) => {
  if (!questionData || typeof questionData !== 'object') return null;
  const qObj =
    questionData.question && typeof questionData.question === 'object'
      ? questionData.question
      : questionData.origin || questionData;
  const primaryForeign = getQuestionForeignSpeechText(questionData, cfg?.dataMode || 'vocab');
  const term = primaryForeign || (qObj?.term ? String(qObj.term).trim() : '');
  if (!term) return null;

  return {
    ...questionData,
    term,
    origin: qObj ? { ...qObj, term } : qObj,
    _savedDataMode: cfg?.dataMode || 'vocab',
    _savedAskMode: cfg?.askMode || 'term'
  };
};

/**
 * Kiểm tra xem 1 câu hỏi (hoặc thẻ) có trùng với khóa cần né ở lượt đầu sau khi Resume hay không.
 *
 * @param {any} candidate
 * @param {string} skipKeyNormalized
 * @param {string} dataMode
 * @returns {boolean}
 */
export const matchesSkippedTerm = (candidate, skipKeyNormalized, dataMode) => {
  if (!skipKeyNormalized || !candidate) return false;
  const qObj = candidate.question || candidate.origin || candidate;
  const primaryKey = normalizeKey(getQuestionForeignSpeechText(candidate, dataMode));
  const rawTermKey = normalizeKey(qObj?.term);
  const rawDisplayKey = normalizeKey(qObj?.displaySentence);
  return (
    (Boolean(primaryKey) && primaryKey === skipKeyNormalized) ||
    (Boolean(rawTermKey) && rawTermKey === skipKeyNormalized) ||
    (Boolean(rawDisplayKey) && rawDisplayKey === skipKeyNormalized)
  );
};

/**
 * Đọc cấu hình Quiz lưu trữ an toàn qua Utils.safeJsonParse.
 *
 * @returns {Record<string, any>}
 */
const readStoredQuizConfig = () => {
  try {
    const parsed = Utils.safeJsonParse('fc_quiz_config', {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Hợp nhất cấu hình Quiz theo thứ tự ưu tiên chuẩn (chống ghi đè khi Resume):
 * `savedState.config > propConfig > props lẻ > fc_quiz_config > default`.
 *
 * @param {Object} params
 * @param {Record<string, any> | null} [params.savedState=null]
 * @param {Record<string, any>} [params.propConfig={}]
 * @param {boolean | undefined} [params.propTimerMode=undefined]
 * @param {boolean | undefined} [params.propListenMode=undefined]
 * @param {boolean | undefined} [params.propIsAiMode=undefined]
 * @param {number | undefined} [params.propTimeLimit=undefined]
 * @param {boolean | undefined} [params.propHardMode=undefined]
 * @param {string | undefined} [params.propDataMode=undefined]
 * @param {any} [params.level=undefined]
 * @param {any} [params.currentLevel=undefined]
 * @param {any} [params.currentTopic=undefined]
 * @param {'en' | 'zh'} [params.safeLang='en']
 */
export const resolveQuizConfig = ({
  savedState = null,
  propConfig = {},
  propTimerMode = undefined,
  propListenMode = undefined,
  propIsAiMode = undefined,
  propTimeLimit = undefined,
  propHardMode = undefined,
  propDataMode = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  safeLang = 'en'
} = {}) => {
  const stored = readStoredQuizConfig();
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object' ? savedState.config : {};
  const incomingCfg = propConfig && typeof propConfig === 'object' ? propConfig : {};

  const sourceMode =
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? stored.sourceMode ?? 'card';
  const askMode = resumeCfg.askMode ?? incomingCfg.askMode ?? stored.askMode ?? 'term';
  const hardMode = Boolean(
    resumeCfg.hardMode ?? incomingCfg.hardMode ?? propHardMode ?? stored.hardMode ?? false
  );
  const listenMode = Boolean(
    resumeCfg.listenMode ?? incomingCfg.listenMode ?? propListenMode ?? stored.listenMode ?? false
  );
  const timerMode = Boolean(
    resumeCfg.timerMode ?? incomingCfg.timerMode ?? propTimerMode ?? stored.timerMode ?? false
  );
  const rawTimeLimit = Number(
    resumeCfg.timeLimit ?? incomingCfg.timeLimit ?? propTimeLimit ?? stored.timeLimit ?? 30
  );
  const timeLimit = Number.isFinite(rawTimeLimit) && rawTimeLimit > 0 ? rawTimeLimit : 30;
  const showPronun = Boolean(
    resumeCfg.showPronun ?? incomingCfg.showPronun ?? stored.showPronun ?? false
  );
  const autoReadAnswer = Boolean(
    resumeCfg.autoReadAnswer ?? incomingCfg.autoReadAnswer ?? stored.autoReadAnswer ?? false
  );
  const suddenDeath = Boolean(
    resumeCfg.suddenDeath ?? incomingCfg.suddenDeath ?? stored.suddenDeath ?? false
  );
  const dataMode =
    resumeCfg.dataMode ?? incomingCfg.dataMode ?? propDataMode ?? stored.dataMode ?? 'vocab';
  const grammarFocus =
    sourceMode === 'ai_pure' && askMode === 'def'
      ? resumeCfg.grammarFocus ?? incomingCfg.grammarFocus ?? 'random'
      : 'random';

  const rawAiFlag =
    resumeCfg.isAiMode ??
    resumeCfg.aiMode ??
    incomingCfg.isAiMode ??
    incomingCfg.aiMode ??
    propIsAiMode ??
    stored.aiMode ??
    false;

  const isAiMode =
    sourceMode === 'ai_pure'
      ? true
      : hardMode && askMode === 'term' && sourceMode === 'card'
      ? true
      : Boolean(rawAiFlag);

  const rawLevel =
    resumeCfg.level ??
    incomingCfg.level ??
    level ??
    currentLevel ??
    (safeLang === 'zh' ? 'zh_level_4' : 'en_level_4');

  const rawTopic = resumeCfg.topic ?? incomingCfg.topic ?? currentTopic ?? [];

  return {
    sourceMode,
    askMode,
    hardMode,
    listenMode,
    timerMode,
    timeLimit,
    showPronun,
    autoReadAnswer,
    suddenDeath,
    dataMode,
    grammarFocus,
    isAiMode,
    aiMode: isAiMode,
    level: rawLevel,
    topic: rawTopic
  };
};

// ============================================================================
// 4. CHUẨN HÓA PAYLOAD EXAM ENGINE (CHỐNG LỒNG 2 LỚP question.question)
// ============================================================================

/**
 * Chuẩn hóa cấu trúc dữ liệu câu hỏi từ ExamEngine / RetryBag thành định dạng Quiz thống nhất.
 *
 * @param {any} rawPayload
 * @param {{ isReverse?: boolean, isRescued?: boolean }} [opts={}]
 * @returns {Record<string, any> | null}
 */
export const normalizeExamQuizPayload = (
  rawPayload,
  { isReverse = false, isRescued = false } = {}
) => {
  if (!rawPayload || typeof rawPayload !== 'object') return null;

  const content =
    rawPayload.content && typeof rawPayload.content === 'object' ? rawPayload.content : rawPayload;
  /** @type {Record<string, any> | null} */
  let questionObj = null;
  /** @type {any[]} */
  let rawOptions = [];

  if (content.question && typeof content.question === 'object') {
    questionObj = { ...content.question };
    rawOptions = Array.isArray(content.options)
      ? content.options
      : Array.isArray(content.question.options)
      ? content.question.options
      : [];
  } else if (content.term || content.definition || content.displaySentence) {
    questionObj = {
      term: content.term || content.displaySentence || '',
      definition: content.definition || content.meaning || '',
      pronunciation: content.pronunciation || '',
      analysis: content.analysis || content.explanation || '',
      sinoViet: content.sinoViet || '',
      example: content.example || '',
      image: content.image || '',
      displaySentence: content.displaySentence || content.term || '',
      level: content.level || rawPayload.level || '',
      topic: content.topic || rawPayload.topic || '',
      grammar_type: content.grammar_type || rawPayload.grammar_type || '',
      partOfSpeech: content.partOfSpeech || '',
      language: content.language || rawPayload.lang || '',
      questionText: content.questionText || '',
      _isRescued: Boolean(isRescued || content._isRescued || rawPayload._isRescued)
    };
    rawOptions = Array.isArray(content.options) ? content.options : [];
  }

  if (!questionObj || (!questionObj.term && !questionObj.definition)) return null;

  const safeQuestionObj = questionObj;

  const normalizedOptions = rawOptions
    .filter((opt) => opt !== null && opt !== undefined)
    .map((opt) => {
      if (typeof opt === 'string') {
        const expected = isReverse ? safeQuestionObj.term : safeQuestionObj.definition;
        return {
          text: opt.trim(),
          meaning: '',
          isCorrect: normalizeKey(opt) === normalizeKey(expected)
        };
      }
      return {
        text: String(opt.text ?? opt.label ?? '').trim(),
        meaning: String(opt.meaning ?? opt.subText ?? '').trim(),
        isCorrect: Boolean(
          opt.isCorrect === true || String(opt.isCorrect).toLowerCase() === 'true'
        )
      };
    })
    .filter((opt) => opt.text);

  if (normalizedOptions.length < 2) return null;

  if (!normalizedOptions.some((o) => o.isCorrect)) {
    const expectedText = isReverse ? safeQuestionObj.term : safeQuestionObj.definition;
    const matchIdx = normalizedOptions.findIndex(
      (o) => normalizeKey(o.text) === normalizeKey(expectedText)
    );
    if (matchIdx >= 0) {
      normalizedOptions[matchIdx].isCorrect = true;
    } else {
      normalizedOptions[0].isCorrect = true;
    }
  }

  return {
    question: {
      ...safeQuestionObj,
      _isRescued: Boolean(isRescued || safeQuestionObj._isRescued || rawPayload._isRescued)
    },
    options: normalizedOptions,
    isAiGenerated: Boolean(rawPayload.isAiGenerated ?? content.isAiGenerated ?? !isRescued),
    _isRescued: Boolean(isRescued || content._isRescued || rawPayload._isRescued),
    _rawExamId: rawPayload.id || content.id || null
  };
};