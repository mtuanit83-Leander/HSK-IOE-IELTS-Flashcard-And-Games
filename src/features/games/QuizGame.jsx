// ============================================================================
// FILE 58/86: src/features/games/QuizGame.jsx
// NGUỒN GỐC: tang_5.js (Block 5.6 - Quiz Game Logic V1.45)
// PHIÊN BẢN: Ver 1.6
// NGÀY GIỜ NÂNG CẤP: 08/12/2026 - 06:08 (GMT+7)
// NHIỆM VỤ: Động cơ Logic trung tâm cho trò chơi Trắc Nghiệm (Multiple Choice).
//           Nâng cấp Ver 1.6 (Phương án A — Cổng Consumer Trộn Cân Bằng Duy Nhất):
//           1. Xóa sạch 100% các lời gọi `applyAntiStreak` rải rác ở tầng Producer
//              (`buildQuestionFromCard`, `getEmergencyQuizFallback`,
//              `fetchNextQuizQuestion`) — triệt tiêu hoàn toàn lỗi gọi đúp 2 lần
//              cho cùng 1 câu & lỗi `QueueEngine` nạp trước làm lệch lịch sử vị trí.
//           2. Hợp nhất về 1 cổng Consumer duy nhất `prepareQuestionForDisplay`
//              chạy đúng 1 lần ngay trước khi hiện câu hỏi lên màn hình:
//              - Câu mới (cả `card`, `ai_pure`, `RetryBag`, `Fallback`): chạy trọn
//                Phương án A (`Fisher-Yates` + Cân bằng cửa sổ 8 câu + Phạt mềm
//                liền kề 0.28 + Cấm tuyệt đối 3 câu liên tiếp `X-X-X`).
//              - Câu Resume đang làm dở (`isResumedActive: true`): gọi chế độ
//                `{ recordOnly: true, onlyIfEmpty: true }` giữ nguyên thứ tự đáp án
//                cũ để bảo vệ 100% `clickedWrongIndices` (chế độ 2 cơ hội).
//           3. Lưu & khôi phục `answerPosHistory` (tối đa 8 vị trí) qua
//              `buildSessionSnapshot()` & `savedState` để không đứt mạch phân bố
//              A/B/C/D sau khi thoát ra và bấm Resume.
//           4. Bảo toàn 100% Ver 1.5 (Kỷ luật thoát ngang 3 cổng, chống hồi sinh
//              câu vừa thoát kép, Offline 1.5s/1.0s/0.3s, Space Lựa chọn A, kiểm
//              định 3 tín hiệu ngôn ngữ, 0/0/0/0 Radar & 0 lỗi tsc --noEmit).
// ============================================================================

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Utils } from '@/utils/helpers';
import { AiMemoryManager } from '@/utils/memoryManager';
import { pullRetryCardWithLock } from '@/services/db';
import { fillCardWithAi } from '@/services/geminiApi';
import { GameAlgoEngine } from '@/engines/gameOfflineEngine';
import { FallbackDataEngine } from '@/engines/fallbackData';
import { QueueEngine } from '@/engines/queueEngine';
import { ExamEngine } from '@/engines/exam';
import { GamePlayScreen } from './QuizUI';
import {
  normalizeGameTermKey,
  normalizeLevelAndTopic,
  applyAntiStreak,
  createMistakePayload,
  handleExitDiscipline,
  mergePendingAmmoToDeck,
  avoidImmediateTermInDeck,
  playGameSFX,
  getConfiguredUiCooldown,
  resolveActiveApiKey
} from './common/gameHelpers';

const VIETNAMESE_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const HANZI_REGEX = /[\u4e00-\u9fff]/;
const CJK_SENTENCE_PUNCT_REGEX = /[。？！，；]/;
const CLOZE_BLANK_REGEX = /(?:_{2,}|\[[\s_]+\]|\(\s*\)|（\s*）)/;
const ENGLISH_SPECIFIC_LETTER_REGEX = /[fjwz]/i;
const ENGLISH_MORPHOLOGY_REGEX =
  /(?:tion|sion|ment|ness|able|ible|ious|eous|ally|ing|ed|ly|th|sh|ch|ck|wh|gh|ph|qu|str|spr|thr)\b/i;
const ENGLISH_FUNCTION_WORD_REGEX =
  /\b(?:the|an|is|are|was|were|be|been|being|to|of|with|from|for|in|on|at|by|about|this|that|these|those|very|someone|something|having|making|taking|without|between|through)\b/i;

// Hằng số nhịp đếm décigiây (1 tenth = 100ms) loại bỏ 100% sai số dấu phẩy động
const OFFLINE_COUNTDOWN_TENTHS = 15; // 1.5s
const POST_READ_COUNTDOWN_TENTHS = 10; // 1.0s
const OFFLINE_SKIP_GUARD_MS = 300; // 0.3s
const ANSWER_POS_HISTORY_LIMIT = 8;

// Kho chốt chặn cứng cuối cùng (0% trả null khi cả mạng lẫn kho dự phòng đều trục trặc)
const HARD_FALLBACK_CARDS = {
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
 * Chuẩn hóa khóa so khớp Unicode NFC (không phân biệt hoa/thường & khoảng trắng)
 * @param {any} val
 * @returns {string}
 */
const normalizeKey = (val) => normalizeGameTermKey(val);

/**
 * Nhận diện câu văn nội bộ chuẩn song ngữ EN & CJK
 * @param {any} text
 * @returns {boolean}
 */
const isSentenceText = (text) => {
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
 * Kiểm tra chuỗi có dấu vân tay hình thái Tiếng Anh (tránh bắt nhầm Tiếng Việt không dấu như "Con voi", "Hoa sen")
 * @param {any} text
 * @returns {boolean}
 */
const hasEnglishMorphology = (text) => {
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
 * Kiểm định 3 tín hiệu phát hiện tập phương án Tiếng Anh lọt vào chiều Normal (Hỏi Từ/Câu -> Chọn Nghĩa Tiếng Việt)
 * @param {Array<{ text: string, isCorrect?: boolean }>} options
 * @param {Record<string, any>} question
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} isSentenceMode
 * @returns {boolean}
 */
const isNormalModeWrongLanguage = (options, question, safeLang, isSentenceMode) => {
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
 * Lấy chuỗi ngoại ngữ chuẩn để phát âm / lưu Sổ tay / lưu Lỗi sai (ưu tiên displaySentence ở chế độ Câu văn)
 * @param {any} questionData
 * @param {string} dataMode
 * @returns {string}
 */
const getQuestionForeignSpeechText = (questionData, dataMode) => {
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
const buildNormalizedMistakeTarget = (questionData, dataMode) => {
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
 * Chuẩn hóa khóa cấp độ cho Kho AI Harvest (luôn có tiền tố `${safeLang}_`)
 * @param {any} rawLevel
 * @param {'en' | 'zh'} safeLang
 * @returns {string}
 */
const toCanonicalHarvestLevelKey = (rawLevel, safeLang) => {
  const prefix = safeLang === 'zh' ? 'zh' : 'en';
  const fallbackKey = `${prefix}_level_4`;
  const picked = Array.isArray(rawLevel) ? rawLevel.find(Boolean) : rawLevel;
  const rawStr = String(picked || '').trim().toLowerCase();
  if (!rawStr) return fallbackKey;

  if (/^(en|zh)_level_\d+$/.test(rawStr)) {
    return rawStr.replace(/^(en|zh)_/, `${prefix}_`);
  }
  const numMatch = rawStr.match(/\d+/);
  if (numMatch) {
    const levelNum = Math.max(1, Math.min(9, parseInt(numMatch[0], 10)));
    return `${prefix}_level_${levelNum}`;
  }
  if (rawStr.startsWith(`${prefix}_`)) return rawStr;
  return `${prefix}_${rawStr.replace(/^(en|zh)_/, '')}`;
};

/**
 * Kiểm tra chuỗi có mang hình thái Ngoại ngữ mục tiêu hay không (hỗ trợ tự phục hồi Đảo ngược)
 * @param {any} text
 * @param {string} targetLang
 * @returns {boolean}
 */
const looksLikeForeignOption = (text, targetLang) => {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (VIETNAMESE_DIACRITIC_REGEX.test(clean)) return false;
  if (targetLang === 'zh') return HANZI_REGEX.test(clean);
  return /[a-zA-Z]/.test(clean);
};

/**
 * Đọc cấu hình lưu trữ an toàn qua Utils.safeJsonParse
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
 * Đọc cấu hình Lõi AI (maxAmmo, loadingTime...)
 * @returns {{ maxAmmo: number, loadingTime: number }}
 */
const getAiCoreConfig = () => {
  try {
    const cfg = Utils.safeJsonParse('fc_ai_config', {});
    return {
      maxAmmo: Math.max(1, Math.min(10, Number(cfg?.maxAmmo) || 4)),
      loadingTime: Math.max(5, Math.min(60, Number(cfg?.loadingTime) || 22))
    };
  } catch {
    return { maxAmmo: 4, loadingTime: 22 };
  }
};

/**
 * Khởi tạo bộ nhớ chống lặp 400 từ (đọc chuẩn AiMemoryManager.get() -> fallback)
 * @returns {string[]}
 */
const readInitialAiMemory = () => {
  try {
    if (AiMemoryManager) {
      if (typeof AiMemoryManager.get === 'function') {
        const mem = AiMemoryManager.get();
        if (Array.isArray(mem) && mem.length > 0) return [...mem];
      }
      if (typeof (/** @type {any} */ (AiMemoryManager).getMemory) === 'function') {
        const mem = /** @type {any} */ (AiMemoryManager).getMemory();
        if (Array.isArray(mem) && mem.length > 0) return [...mem];
      }
    }
  } catch {
    // Fallback sang localStorage
  }
  const savedMem = Utils.safeJsonParse('fc_ai_memory', []);
  return Array.isArray(savedMem) ? savedMem : [];
};

/**
 * Đồng bộ thêm từ vào bộ nhớ chống lặp 400 từ (dùng Utils.safeLocalStorageSet — 0 Radar R05)
 * @param {any} term
 * @param {{ current: string[] }} historyRef
 */
const pushTermToAiMemory = (term, historyRef) => {
  const cleanTerm = term ? String(term).trim() : '';
  if (!cleanTerm) return;

  let syncedViaManager = false;
  try {
    if (AiMemoryManager) {
      const mgr = /** @type {any} */ (AiMemoryManager);
      if (typeof mgr.add === 'function') {
        mgr.add(cleanTerm);
        syncedViaManager = true;
      } else if (typeof mgr.push === 'function') {
        mgr.push(cleanTerm);
        syncedViaManager = true;
      } else if (typeof mgr.addTerm === 'function') {
        mgr.addTerm(cleanTerm);
        syncedViaManager = true;
      }
    }
  } catch {
    syncedViaManager = false;
  }

  const baseList =
    Array.isArray(historyRef.current) && historyRef.current.length > 0
      ? historyRef.current
      : readInitialAiMemory();
  const cleanKey = normalizeKey(cleanTerm);
  const filtered = baseList.filter((item) => normalizeKey(item) !== cleanKey);
  filtered.push(cleanTerm);
  const nextList = filtered.slice(-400);
  historyRef.current = nextList;

  if (!syncedViaManager) {
    Utils.safeLocalStorageSet('fc_ai_memory', nextList);
  }
};

/**
 * Đóng gói payload chuẩn cho Túi Nháp (kèm dấu chế độ _savedDataMode & _savedAskMode chống nhiễm chéo)
 * @param {any} questionData
 * @param {Record<string, any>} [cfg]
 * @returns {Record<string, any> | null}
 */
const buildRetryBagPayload = (questionData, cfg = {}) => {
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
 * Kiểm tra xem 1 câu hỏi (hoặc thẻ) có trùng với khóa cần né ở lượt đầu sau khi Resume hay không
 * @param {any} candidate
 * @param {string} skipKeyNormalized
 * @param {string} dataMode
 * @returns {boolean}
 */
const matchesSkippedTerm = (candidate, skipKeyNormalized, dataMode) => {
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
 * Chuẩn hóa cấu trúc dữ liệu câu hỏi từ ExamEngine (chống lồng 2 lớp question.question)
 * @param {any} rawPayload
 * @param {{ isReverse?: boolean, isRescued?: boolean }} [opts]
 * @returns {Record<string, any> | null}
 */
const normalizeExamQuizPayload = (rawPayload, { isReverse = false, isRescued = false } = {}) => {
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

  const normalizedOptions = rawOptions
    .filter((opt) => opt !== null && opt !== undefined)
    .map((opt) => {
      if (typeof opt === 'string') {
        const expected = isReverse ? questionObj.term : questionObj.definition;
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
    const expectedText = isReverse ? questionObj.term : questionObj.definition;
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
      ...questionObj,
      _isRescued: Boolean(isRescued || questionObj._isRescued || rawPayload._isRescued)
    },
    options: normalizedOptions,
    isAiGenerated: Boolean(rawPayload.isAiGenerated ?? content.isAiGenerated ?? !isRescued),
    _isRescued: Boolean(isRescued || content._isRescued || rawPayload._isRescued),
    _rawExamId: rawPayload.id || content.id || null
  };
};

// ============================================================================
// COMPONENT CHÍNH: QUIZ GAME
// ============================================================================
export const QuizGame = ({
  cards = /** @type {any[]} */ ([]),
  t = undefined,
  mainColor = 'blue',
  lang = 'en',
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode: propDataMode = undefined,
  apiKey = '',
  timerMode: propTimerMode = undefined,
  listenMode: propListenMode = undefined,
  isAiMode: propIsAiMode = undefined,
  timeLimit: propTimeLimit = undefined,
  hardMode: propHardMode = undefined,
  config: propConfig = /** @type {Record<string, any>} */ ({}),
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  onPause = undefined,
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {any[]} */ ([]),
  showToast = undefined,
  onLogWrong = undefined,
  onMissingKey = undefined,
  onBack = undefined,
  onEndGame = undefined,
  onAutoSave = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  settings = /** @type {Record<string, any>} */ ({}),
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined
}) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const effectivePlayFn = onPlay || speak;
  const effectiveBookmarkFn = onBookmark || onSaveToNotebook;

  // ==========================================================================
  // 1. HỢP NHẤT CẤU HÌNH THEO THỨ TỰ ƯU TIÊN CHUẨN (CHỐNG GHI ĐÈ KHI RESUME)
  // ==========================================================================
  const resolvedConfig = useMemo(() => {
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
  }, [
    savedState,
    propConfig,
    propTimerMode,
    propListenMode,
    propIsAiMode,
    propTimeLimit,
    propHardMode,
    propDataMode,
    level,
    currentLevel,
    currentTopic,
    safeLang
  ]);

  const {
    sourceMode,
    askMode,
    hardMode,
    listenMode,
    timerMode,
    timeLimit,
    showPronun,
    isAiMode
  } = resolvedConfig;

  // ==========================================================================
  // 2. STATE & REFS QUẢN LÝ VÒNG ĐỜI VÁN CHƠI
  // ==========================================================================
  const [currentQuestionData, setCurrentQuestionData] = useState(
    /** @type {Record<string, any> | null} */ (
      savedState?.currentQuestionData && !savedState?._needsNextOnResume
        ? savedState.currentQuestionData
        : null
    )
  );
  const [streak, setStreak] = useState(
    () => Number(savedState?.streak ?? savedState?.stats?.streak) || 0
  );
  const [correctCount, setCorrectCount] = useState(
    () => Number(savedState?.correctCount ?? savedState?.stats?.correct) || 0
  );
  const [wrongCount, setWrongCount] = useState(
    () => Number(savedState?.wrongCount ?? savedState?.stats?.wrong) || 0
  );

  const [gameMode, setGameMode] = useState(() => (listenMode ? 'listen' : 'read'));
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [hasStartedListening, setHasStartedListening] = useState(() => !listenMode);
  const [listenPlayCount, setListenPlayCount] = useState(
    () => (savedState?._needsNextOnResume ? 0 : Number(savedState?.listenPlayCount) || 0)
  );

  const [selectedOptionIndex, setSelectedOptionIndex] = useState(
    /** @type {number | null} */ (null)
  );
  const [isChecking, setIsChecking] = useState(false);
  const [clickedWrongIndices, setClickedWrongIndices] = useState(
    /** @type {() => Set<number>} */ (() => {
      if (savedState?._needsNextOnResume) return new Set();
      const savedWrong = savedState?.clickedWrongIndices;
      if (savedWrong instanceof Set) {
        return new Set(Array.from(savedWrong, (v) => Number(v)));
      }
      if (Array.isArray(savedWrong)) {
        return new Set(savedWrong.map((v) => Number(v)));
      }
      return new Set();
    })
  );
  const [feedbackType, setFeedbackType] = useState(/** @type {string | null} */ (null));
  const [showChanceToast, setShowChanceToast] = useState(false);

  const [isGenerating, setIsGenerating] = useState(
    () => !savedState?.currentQuestionData || Boolean(savedState?._needsNextOnResume)
  );
  const [timeLeft, setTimeLeft] = useState(() => {
    if (savedState?._needsNextOnResume) return timeLimit;
    const savedT = Number(savedState?.timeLeft);
    return Number.isFinite(savedT) && savedT > 0 ? savedT : timeLimit;
  });
  const [isRoundStarted, setIsRoundStarted] = useState(() => !timerMode);
  const [isPaused, setIsPaused] = useState(false);

  const [resultTimer, setResultTimer] = useState(0);
  const [isResultPaused, setIsResultPaused] = useState(false);
  const [isSkipGuardActive, setIsSkipGuardActive] = useState(false);
  const [aiWaitTime, setAiWaitTime] = useState(0);
  const [aiAmmoCount, setAiAmmoCount] = useState(0);

  // Refs ổn định chống Stale Closure & khóa kỷ luật thoát ngang
  const isMountedRef = useRef(true);
  const hasExitedRef = useRef(false);
  const skipTermOnceRef = useRef(
    savedState?._skipTermOnceOnResume ? normalizeKey(savedState._skipTermOnceOnResume) : ''
  );
  const configRef = useRef(resolvedConfig);
  const cardsRef = useRef(cards);
  const globalRetryBagRef = useRef(globalRetryBag);
  const effectivePlayFnRef = useRef(effectivePlayFn);
  const stopSpeakingRef = useRef(stopSpeaking);
  const onPauseRef = useRef(onPause);
  const onAutoSaveRef = useRef(onAutoSave);
  const deckRef = useRef(/** @type {any[]} */ ([]));
  const coordinatorRef = useRef(/** @type {any} */ (null));

  // Khôi phục lịch sử 8 vị trí đáp án đúng gần nhất từ snapshot Resume (chống đứt mạch Phương án A)
  const streakTrackerRef = useRef(
    /** @type {number[]} */ (
      Array.isArray(savedState?.answerPosHistory)
        ? savedState.answerPosHistory
            .map((v) => Number(v))
            .filter((v) => Number.isInteger(v) && v >= 0 && v < 10)
            .slice(0, ANSWER_POS_HISTORY_LIMIT)
        : []
    )
  );
  const fallbackIndexRef = useRef(0);
  const isNextTransitioningRef = useRef(false);

  // Bộ nhớ chống lặp 400 từ
  const historyQueueRef = useRef(readInitialAiMemory());

  // Refs phản chiếu state mới nhất (0ms sync)
  const currentQuestionDataRef = useRef(currentQuestionData);
  const isCheckingRef = useRef(isChecking);
  const isGeneratingRef = useRef(isGenerating);
  const isRoundStartedRef = useRef(isRoundStarted);
  const isPausedRef = useRef(isPaused);
  const isResultPausedRef = useRef(isResultPaused);
  const isOptionSpeakingRef = useRef(false);
  const skipGuardRef = useRef(false);
  const correctCountRef = useRef(correctCount);
  const wrongCountRef = useRef(wrongCount);
  const streakRef = useRef(streak);
  const timeLeftRef = useRef(timeLeft);
  const resultTimerTenthsRef = useRef(0);
  const resultTimerValRef = useRef(0);
  const aiWaitTimeRef = useRef(0);
  const aiCooldownUntilRef = useRef(0);
  const listenPlayCountRef = useRef(listenPlayCount);
  const clickedWrongIndicesRef = useRef(clickedWrongIndices);
  const singleOptionPlaysRef = useRef(0);

  // Refs quản lý toàn bộ Timers & Phiên âm thanh (dọn sạch 0ms, 0 leak)
  const timerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const resultTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const aiWaitTimerRef = useRef(/** @type {ReturnType<typeof setInterval> | null} */ (null));
  const skipGuardTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const safetyFallbackRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const chanceToastTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const audioStepTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const audioStepResolveRef = useRef(/** @type {(() => void) | null} */ (null));
  const activeGuardTimersRef = useRef(
    /** @type {Set<ReturnType<typeof setTimeout>>} */ (new Set())
  );
  const activeSpeakResolversRef = useRef(/** @type {Set<() => void>} */ (new Set()));
  const audioSessionIdRef = useRef(0);

  // Đồng bộ tức thời (0ms) trong thân render
  configRef.current = resolvedConfig;
  cardsRef.current = cards;
  globalRetryBagRef.current = globalRetryBag;
  effectivePlayFnRef.current = effectivePlayFn;
  stopSpeakingRef.current = stopSpeaking;
  onPauseRef.current = onPause;
  onAutoSaveRef.current = onAutoSave;
  currentQuestionDataRef.current = currentQuestionData;
  isCheckingRef.current = isChecking;
  isGeneratingRef.current = isGenerating;
  isRoundStartedRef.current = isRoundStarted;
  isPausedRef.current = isPaused;
  isResultPausedRef.current = isResultPaused;
  correctCountRef.current = correctCount;
  wrongCountRef.current = wrongCount;
  streakRef.current = streak;
  listenPlayCountRef.current = listenPlayCount;
  clickedWrongIndicesRef.current = clickedWrongIndices;

  // ==========================================================================
  // 2.4. CỔNG CONSUMER DUY NHẤT ÁP DỤNG PHƯƠNG ÁN A (ĐÚNG 1 LẦN TRƯỚC KHI HIỂN THỊ)
  // ==========================================================================

  /**
   * Chuẩn bị câu hỏi ngay trước khi hiển thị lên màn hình (Cổng Consumer duy nhất):
   * - Câu mới (`isResumedActive === false`): chạy Phương án A (Fisher-Yates xóa bias nguồn
   *   + Cân bằng cửa sổ 8 câu + Phạt mềm liền kề 0.28 + Cấm 3 câu liên tiếp).
   * - Câu Resume đang làm dở (`isResumedActive === true`): KHÔNG xáo trộn lại vị trí đáp án
   *   để bảo vệ 100% `clickedWrongIndices`, chỉ ghi nhận vị trí đúng nếu lịch sử đang rỗng.
   *
   * @param {any} questionData
   * @param {{ isResumedActive?: boolean }} [opts]
   * @returns {any}
   */
  const prepareQuestionForDisplay = useCallback(
    (questionData, { isResumedActive = false } = {}) => {
      if (!questionData || typeof questionData !== 'object') return questionData;
      if (isResumedActive) {
        return applyAntiStreak(questionData, streakTrackerRef, {
          recordOnly: true,
          onlyIfEmpty: true
        });
      }
      return applyAntiStreak(questionData, streakTrackerRef);
    },
    []
  );

  // ==========================================================================
  // 2.5. BỘ NÃO KỶ LUẬT THOÁT NGANG & SNAPSHOT PHIÊN CHƠI (CHUẨN 9 TRƯỜNG HỢP BIÊN)
  // ==========================================================================

  /**
   * Công thức duy nhất xác định câu hiện tại ĐÃ LỘ ĐỀ cho người chơi hay chưa:
   * - Đã nạp xong currentQuestionData VÀ (không bật hẹn giờ HOẶC đã bấm BẮT ĐẦU).
   * - Bấm Tạm dừng (Pause) KHÔNG xóa isRoundStarted -> chống lách luật 100%.
   * - Resume Hẹn giờ chưa bấm BẮT ĐẦU -> trả về false -> không phạt oan lần 2.
   */
  const isCurrentQuestionExposed = useCallback(() => {
    return Boolean(
      currentQuestionDataRef.current &&
        (!configRef.current.timerMode || isRoundStartedRef.current)
    );
  }, []);

  /**
   * Đóng gói snapshot an toàn (chống phình localStorage ở ai_pure, chống phiên rác 0/0 ở Hẹn giờ,
   * lưu kèm `answerPosHistory` 8 câu và tự xoay vòng deckRef tránh câu vừa thoát xuất hiện lại ở deck[0] lúc Resume).
   *
   * @param {{ penalizedOnExit?: boolean, skippedTerm?: string, forceNeedsNext?: boolean }} [opts]
   * @returns {Record<string, any> | null}
   */
  const buildSessionSnapshot = useCallback(
    ({ penalizedOnExit = false, skippedTerm = '', forceNeedsNext = false } = {}) => {
      const cfg = configRef.current;
      const exposed = isCurrentQuestionExposed();
      const totalAnswered = correctCountRef.current + wrongCountRef.current;

      // Chặn đẻ phiên rác 0/0 khi câu 1 chưa hề lộ đề (Loading hoặc Hẹn giờ chưa bấm BẮT ĐẦU)
      if (!penalizedOnExit && !forceNeedsNext && !exposed && totalAnswered === 0) {
        return null;
      }

      const needsNext = Boolean(isCheckingRef.current || penalizedOnExit || forceNeedsNext);
      const currentTerm = currentQuestionDataRef.current
        ? getQuestionForeignSpeechText(currentQuestionDataRef.current, cfg.dataMode)
        : '';
      const resolvedSkipTerm = needsNext ? skippedTerm || currentTerm || '' : '';
      const answerPosHistory = Array.isArray(streakTrackerRef.current)
        ? streakTrackerRef.current.slice(0, ANSWER_POS_HISTORY_LIMIT)
        : [];

      // Chế độ ai_pure không cần lưu deck (tránh phình localStorage)
      /** @type {any[]} */
      let nextDeck = [];
      if (cfg.sourceMode !== 'ai_pure') {
        nextDeck = mergePendingAmmoToDeck(coordinatorRef.current, deckRef.current);
        if (resolvedSkipTerm) {
          nextDeck = avoidImmediateTermInDeck(nextDeck, resolvedSkipTerm);
        }
      }

      if (needsNext) {
        return {
          currentQuestionData: null,
          _needsNextOnResume: true,
          _skipTermOnceOnResume: resolvedSkipTerm,
          deck: nextDeck,
          streak: streakRef.current,
          correctCount: correctCountRef.current,
          wrongCount: wrongCountRef.current,
          timeLeft: cfg.timeLimit,
          listenPlayCount: 0,
          clickedWrongIndices: [],
          answerPosHistory,
          config: cfg
        };
      }

      return {
        currentQuestionData: currentQuestionDataRef.current,
        _needsNextOnResume: false,
        _skipTermOnceOnResume: '',
        deck: nextDeck,
        streak: streakRef.current,
        correctCount: correctCountRef.current,
        wrongCount: wrongCountRef.current,
        timeLeft: exposed ? timeLeftRef.current : cfg.timeLimit,
        listenPlayCount: exposed ? listenPlayCountRef.current : 0,
        clickedWrongIndices: exposed ? Array.from(clickedWrongIndicesRef.current || []) : [],
        answerPosHistory,
        config: cfg
      };
    },
    [isCurrentQuestionExposed]
  );

  // Event-Driven Auto-Save tức thời (giảm điểm mù 5s, chặn tuyệt đối ghi đè sau khi đã thoát)
  const persistLiveSnapshot = useCallback(
    (opts = {}) => {
      if (hasExitedRef.current || !isMountedRef.current) return;
      const autoSaveFn = onAutoSaveRef.current;
      if (typeof autoSaveFn !== 'function') return;
      const snapshot = buildSessionSnapshot(opts);
      if (snapshot) {
        autoSaveFn(snapshot);
      }
    },
    [buildSessionSnapshot]
  );

  /**
   * Kỷ luật thoát ngang dùng chung cho cả 3 cổng: Quay lại, Kết thúc, F5/Đóng Tab.
   * Nếu câu đã lộ đề và chưa trả lời -> +1 sai, reset streak = 0, ghi Sổ tay lỗi sai + RetryBag.
   *
   * @param {string} exitTag
   * @returns {{ penalized: boolean, skippedTerm: string }}
   */
  const applyExitPenaltyIfNeeded = useCallback(
    (exitTag = 'early_exit') => {
      if (!isCurrentQuestionExposed() || isCheckingRef.current || !currentQuestionDataRef.current) {
        return { penalized: false, skippedTerm: '' };
      }

      const cfg = configRef.current;
      const qData = currentQuestionDataRef.current;
      const mistakeTarget = buildNormalizedMistakeTarget(qData, cfg.dataMode);
      const retryPayload = buildRetryBagPayload(qData, cfg);
      const skippedTerm =
        getQuestionForeignSpeechText(qData, cfg.dataMode) || String(qData.question?.term || '');

      const penalized = handleExitDiscipline({
        isPlaying: true,
        isAnswered: false,
        currentCard: mistakeTarget,
        rawQuestionData: retryPayload || mistakeTarget,
        gameType: 'quiz',
        extraTags: [exitTag, cfg.hardMode ? 'hard' : 'normal', cfg.listenMode ? 'listen' : 'read'],
        onLogWrong,
        addToRetryBag
      });

      if (!penalized) {
        return { penalized: false, skippedTerm: '' };
      }

      const nextWrong = wrongCountRef.current + 1;
      wrongCountRef.current = nextWrong;
      streakRef.current = 0;

      if (isMountedRef.current) {
        setWrongCount(nextWrong);
        setStreak(0);
      }

      if (skippedTerm) {
        pushTermToAiMemory(skippedTerm, historyQueueRef);
      }

      return { penalized: true, skippedTerm };
    },
    [addToRetryBag, isCurrentQuestionExposed, onLogWrong]
  );

  // ==========================================================================
  // 3. QUẢN LÝ TIMERS, PHANH AI & ÂM THANH AN TOÀN (CHỐNG RÒ RỈ 100%)
  // ==========================================================================
  const bumpAudioSession = useCallback(() => {
    audioSessionIdRef.current += 1;
    isOptionSpeakingRef.current = false;

    if (audioStepTimerRef.current) {
      clearTimeout(audioStepTimerRef.current);
      audioStepTimerRef.current = null;
    }
    if (audioStepResolveRef.current) {
      const resolveWait = audioStepResolveRef.current;
      audioStepResolveRef.current = null;
      resolveWait();
    }

    // Giải phóng tức thì 0ms mọi guardTimer & Promise của speakOnce cũ
    activeGuardTimersRef.current.forEach((id) => clearTimeout(id));
    activeGuardTimersRef.current.clear();
    const pendingResolvers = Array.from(activeSpeakResolversRef.current);
    activeSpeakResolversRef.current.clear();
    pendingResolvers.forEach((fn) => fn());

    return audioSessionIdRef.current;
  }, []);

  const stopAllAudio = useCallback(() => {
    bumpAudioSession();
    try {
      if (typeof stopSpeakingRef.current === 'function') {
        stopSpeakingRef.current();
      } else if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Bỏ qua an toàn
    }
    if (isMountedRef.current) {
      setIsAudioPlaying(false);
    }
  }, [bumpAudioSession]);

  const waitAudioStep = useCallback((ms) => {
    return new Promise((resolve) => {
      audioStepResolveRef.current = () => resolve(undefined);
      audioStepTimerRef.current = setTimeout(() => {
        audioStepTimerRef.current = null;
        audioStepResolveRef.current = null;
        resolve(undefined);
      }, ms);
    });
  }, []);

  const clearSkipGuard = useCallback(() => {
    if (skipGuardTimerRef.current) {
      clearTimeout(skipGuardTimerRef.current);
      skipGuardTimerRef.current = null;
    }
    skipGuardRef.current = false;
    if (isMountedRef.current) {
      setIsSkipGuardActive(false);
    }
  }, []);

  const clearAiWaitTimer = useCallback(() => {
    if (aiWaitTimerRef.current) {
      clearInterval(aiWaitTimerRef.current);
      aiWaitTimerRef.current = null;
    }
    aiCooldownUntilRef.current = 0;
    aiWaitTimeRef.current = 0;
    if (isMountedRef.current) {
      setAiWaitTime(0);
    }
  }, []);

  const cleanupTimers = useCallback(
    ({ keepAiCooldown = false } = {}) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (resultTimerRef.current) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }
      if (safetyFallbackRef.current) {
        clearTimeout(safetyFallbackRef.current);
        safetyFallbackRef.current = null;
      }
      if (chanceToastTimerRef.current) {
        clearTimeout(chanceToastTimerRef.current);
        chanceToastTimerRef.current = null;
      }
      clearSkipGuard();
      if (!keepAiCooldown) {
        clearAiWaitTimer();
      }
    },
    [clearAiWaitTimer, clearSkipGuard]
  );

  // Ref trỏ tới handleNext để dùng an toàn trong mọi callback
  const handleNextRef = useRef(/** @type {(() => Promise<void>) | null} */ (null));

  // Kích hoạt phanh Cooldown AI đúng 100% theo cài đặt lõi fc_ai_config.uiCooldown
  const startAiWaitCooldown = useCallback((cooldownSec) => {
    if (aiWaitTimerRef.current) {
      clearInterval(aiWaitTimerRef.current);
      aiWaitTimerRef.current = null;
    }

    const safeSec = Math.max(1, Math.ceil(Number(cooldownSec) || 3));
    aiCooldownUntilRef.current = Date.now() + safeSec * 1000;
    aiWaitTimeRef.current = safeSec;
    setAiWaitTime(safeSec);

    aiWaitTimerRef.current = setInterval(() => {
      if (!isMountedRef.current) return;
      const remainingMs = aiCooldownUntilRef.current - Date.now();
      if (remainingMs <= 0) {
        if (aiWaitTimerRef.current) {
          clearInterval(aiWaitTimerRef.current);
          aiWaitTimerRef.current = null;
        }
        aiCooldownUntilRef.current = 0;
        aiWaitTimeRef.current = 0;
        setAiWaitTime(0);
        return;
      }
      const nextSec = Math.ceil(remainingMs / 1000);
      if (nextSec !== aiWaitTimeRef.current) {
        aiWaitTimeRef.current = nextSec;
        setAiWaitTime(nextSec);
      }
    }, 100);
  }, []);

  // Kích hoạt khóa chống bấm đúp 0.3s (300ms) cho nút "Tiếp theo" ở chế độ Offline
  const startOfflineSkipGuard = useCallback(() => {
    clearSkipGuard();
    skipGuardRef.current = true;
    setIsSkipGuardActive(true);
    skipGuardTimerRef.current = setTimeout(() => {
      skipGuardTimerRef.current = null;
      skipGuardRef.current = false;
      if (isMountedRef.current) {
        setIsSkipGuardActive(false);
      }
    }, OFFLINE_SKIP_GUARD_MS);
  }, [clearSkipGuard]);

  // Đếm ngược chuyển câu chính xác theo số nguyên décigiây (100ms/nhịp, 0 sai số số thực)
  const startResultCountdown = useCallback(
    (onDoneCallback, { durationTenths = null, afterRead = false } = {}) => {
      if (resultTimerRef.current) {
        clearInterval(resultTimerRef.current);
        resultTimerRef.current = null;
      }

      const cfg = configRef.current;
      const isAiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');

      let initialTenths = OFFLINE_COUNTDOWN_TENTHS;
      if (
        typeof durationTenths === 'number' &&
        Number.isFinite(durationTenths) &&
        durationTenths > 0
      ) {
        initialTenths = Math.max(1, Math.round(durationTenths));
      } else if (afterRead) {
        if (isAiPowered) {
          const remainingAiTenths = Math.ceil(
            Math.max(0, aiCooldownUntilRef.current - Date.now()) / 100
          );
          initialTenths = Math.max(POST_READ_COUNTDOWN_TENTHS, remainingAiTenths);
        } else {
          initialTenths = POST_READ_COUNTDOWN_TENTHS;
        }
      } else if (isAiPowered) {
        const aiCooldownSec = Math.max(1, getConfiguredUiCooldown(3));
        initialTenths = Math.round(aiCooldownSec * 10);
      } else {
        initialTenths = OFFLINE_COUNTDOWN_TENTHS;
      }

      resultTimerTenthsRef.current = initialTenths;
      const initialDisplay = initialTenths / 10;
      resultTimerValRef.current = initialDisplay;
      setResultTimer(initialDisplay);

      resultTimerRef.current = setInterval(() => {
        if (
          !isMountedRef.current ||
          isPausedRef.current ||
          isResultPausedRef.current ||
          isOptionSpeakingRef.current
        ) {
          return;
        }

        const nextTenths = resultTimerTenthsRef.current - 1;
        if (nextTenths <= 0) {
          // Chế độ AI: đảm bảo tuyệt đối đồng hồ phanh lõi AI đã về 0 trước khi tự chuyển câu
          if (isAiPowered && Date.now() < aiCooldownUntilRef.current) {
            const remTenths = Math.max(
              1,
              Math.ceil((aiCooldownUntilRef.current - Date.now()) / 100)
            );
            resultTimerTenthsRef.current = remTenths;
            const remDisplay = remTenths / 10;
            resultTimerValRef.current = remDisplay;
            setResultTimer(remDisplay);
            return;
          }

          if (resultTimerRef.current) {
            clearInterval(resultTimerRef.current);
            resultTimerRef.current = null;
          }
          resultTimerTenthsRef.current = 0;
          resultTimerValRef.current = 0;
          setResultTimer(0);
          if (typeof onDoneCallback === 'function') {
            onDoneCallback();
          }
          return;
        }

        resultTimerTenthsRef.current = nextTenths;
        const nextDisplay = nextTenths / 10;
        resultTimerValRef.current = nextDisplay;
        setResultTimer(nextDisplay);
      }, 100);
    },
    []
  );

  // Hàm phát âm thanh 1 chuỗi — chuẩn 4 tham số onPlay(text, null, null, done) & 0 rò rỉ guardTimer
  const speakOnce = useCallback((textToSpeak, sessionId) => {
    return new Promise((resolve) => {
      if (!textToSpeak || sessionId !== audioSessionIdRef.current || !isMountedRef.current) {
        resolve(undefined);
        return;
      }

      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let guardTimer = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (guardTimer) {
          clearTimeout(guardTimer);
          activeGuardTimersRef.current.delete(guardTimer);
          guardTimer = null;
        }
        activeSpeakResolversRef.current.delete(finish);
        resolve(undefined);
      };

      activeSpeakResolversRef.current.add(finish);
      const guardMs = Math.max(2500, Math.min(9000, String(textToSpeak).length * 140 + 1800));
      guardTimer = setTimeout(finish, guardMs);
      activeGuardTimersRef.current.add(guardTimer);

      try {
        const playFn = effectivePlayFnRef.current;
        if (typeof playFn === 'function') {
          const ret = playFn(String(textToSpeak), null, null, finish);
          if (ret && typeof ret.then === 'function') {
            ret.then(finish).catch(finish);
          }
        } else {
          finish();
        }
      } catch {
        finish();
      }
    });
  }, []);

  // Phát âm thanh cho câu hỏi hiện tại (hỗ trợ cả xuôi, câu văn displaySentence & Đảo ngược xướng A/B/C/D)
  const triggerAudio = useCallback(
    async (questionData = currentQuestionDataRef.current, { countAsPlay = true } = {}) => {
      if (!questionData || !isMountedRef.current) return;

      const cfg = configRef.current;
      const isLimited = cfg.listenMode && cfg.hardMode && !cfg.timerMode;
      if (countAsPlay && isLimited && listenPlayCountRef.current >= 2) {
        return;
      }

      const mySessionId = bumpAudioSession();

      if (countAsPlay && cfg.listenMode) {
        const nextCount = listenPlayCountRef.current + 1;
        listenPlayCountRef.current = nextCount;
        setListenPlayCount(nextCount);
      }

      setHasStartedListening(true);
      setIsAudioPlaying(true);

      try {
        if (cfg.askMode === 'def') {
          const opts = Array.isArray(questionData.options) ? questionData.options : [];
          const optionLabels = ['A', 'B', 'C', 'D'];
          for (let idx = 0; idx < opts.length; idx++) {
            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            const optText = opts[idx]?.text;
            if (!optText) continue;

            const label = optionLabels[idx];
            if (label) {
              await speakOnce(label, mySessionId);
              if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
              await waitAudioStep(250);
            }

            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            await speakOnce(optText, mySessionId);

            if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
            if (idx < opts.length - 1) {
              await waitAudioStep(800);
            }
          }
        } else {
          const qText = getQuestionForeignSpeechText(questionData, cfg.dataMode);
          if (qText) {
            await speakOnce(qText, mySessionId);
          }
        }
      } finally {
        if (mySessionId === audioSessionIdRef.current && isMountedRef.current) {
          setIsAudioPlaying(false);
        }
      }
    },
    [bumpAudioSession, speakOnce, waitAudioStep]
  );

  // Phát âm thanh trên từng đáp án (bảo vệ không cắt ngang âm thanh khi đang chốt kết quả)
  const handlePlayOption = useCallback(
    (textToSpeak, _optIndex, meta = /** @type {Record<string, any>} */ ({})) => {
      if (!textToSpeak || !isMountedRef.current) return;

      const cfg = configRef.current;
      const isReverseListenActive = Boolean(meta.isReverseListen && !meta.isChecking);
      const isLimited = cfg.listenMode && cfg.hardMode && !cfg.timerMode;

      if (isReverseListenActive && isLimited) {
        if (listenPlayCountRef.current >= 2) return;
        singleOptionPlaysRef.current += 1;
        if (singleOptionPlaysRef.current >= 4) {
          singleOptionPlaysRef.current = 0;
          const nextCount = listenPlayCountRef.current + 1;
          listenPlayCountRef.current = nextCount;
          setListenPlayCount(nextCount);
        }
      }

      const wasWaitingAutoRead = isCheckingRef.current && resultTimerValRef.current === -1;
      if (wasWaitingAutoRead && safetyFallbackRef.current) {
        clearTimeout(safetyFallbackRef.current);
        safetyFallbackRef.current = null;
      }

      const mySessionId = bumpAudioSession();
      if (isCheckingRef.current) {
        isOptionSpeakingRef.current = true;
      }
      setHasStartedListening(true);
      setIsAudioPlaying(true);

      speakOnce(textToSpeak, mySessionId).finally(() => {
        if (mySessionId !== audioSessionIdRef.current || !isMountedRef.current) return;
        isOptionSpeakingRef.current = false;
        setIsAudioPlaying(false);

        // Nếu vừa cắt ngang pha Đọc lại đáp án (-1), chỉ bắt đầu đếm 1.0s (hoặc cooldown AI còn lại) SAU KHI đọc xong!
        if (wasWaitingAutoRead && isCheckingRef.current && resultTimerValRef.current === -1) {
          startResultCountdown(
            () => {
              if (isMountedRef.current && handleNextRef.current) {
                handleNextRef.current();
              }
            },
            { afterRead: true }
          );
        }
      });
    },
    [bumpAudioSession, speakOnce, startResultCountdown]
  );

  // ==========================================================================
  // 4. TRA CỨU NGHĨA GỐC & DỰNG CÂU HỎI TỪ THẺ (PRODUCER SẠCH — KHÔNG ĐỤNG STREAK REF)
  // ==========================================================================
  const lookupCardMetadata = useCallback(
    (textVal, isForeignText) => {
      const targetKey = normalizeKey(textVal);
      if (!targetKey) return null;

      const searchPools = [cardsRef.current || []];
      try {
        const masterPool = Utils.safeJsonParse(`fc_data_${safeLang}`, []);
        if (Array.isArray(masterPool) && masterPool.length > 0) {
          searchPools.push(masterPool);
        }
      } catch {
        // Bỏ qua an toàn
      }

      for (const pool of searchPools) {
        const found = pool.find((c) => {
          if (!c) return false;
          const field = isForeignText ? c.term : c.definition;
          return normalizeKey(field) === targetKey;
        });
        if (found) return found;
      }

      try {
        if (FallbackDataEngine && typeof FallbackDataEngine.getFallbackData === 'function') {
          const fallbackLevel = safeLang === 'zh' ? 'zh_level_1' : 'en_level_1';
          const fbItems = FallbackDataEngine.getFallbackData(
            safeLang,
            configRef.current.dataMode === 'sentence' ? 'sentence' : 'vocab',
            fallbackLevel,
            25
          );
          if (Array.isArray(fbItems)) {
            const foundFb = fbItems.find((c) => {
              if (!c) return false;
              const field = isForeignText ? c.term : c.definition;
              return normalizeKey(field) === targetKey;
            });
            if (foundFb) return foundFb;
          }
        }
      } catch {
        // Bỏ qua an toàn
      }

      const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
      return (
        hardList.find((c) => normalizeKey(isForeignText ? c.term : c.definition) === targetKey) ||
        null
      );
    },
    [safeLang]
  );

  // Dựng câu hỏi hoàn chỉnh từ 1 thẻ gốc (Online AI + Offline Fallback + Bù nhiễu — Anti-Streak chạy ở cổng Consumer)
  const buildQuestionFromCard = useCallback(
    async (rawCard, { skipMemoryPush = false, forceOffline = false } = {}) => {
      if (!rawCard || (!rawCard.term && !rawCard.displaySentence)) return null;

      const cfg = configRef.current;
      const card = { ...rawCard };
      if (!card.term && card.displaySentence) {
        card.term = card.displaySentence;
      }
      const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
      const currentApiKey = resolveActiveApiKey(apiKey);
      const isSentenceMode = cfg.dataMode === 'sentence';
      const primaryForeign =
        isSentenceMode && card.displaySentence ? card.displaySentence : card.term;
      const itemType = isSentenceMode || isSentenceText(primaryForeign) ? 'sentence' : 'word';

      // Tự động điền nghĩa nếu thẻ khuyết definition — clone bất biến toàn bộ cardsRef
      if (!card.definition || !String(card.definition).trim()) {
        if (!forceOffline && currentApiKey && typeof fillCardWithAi === 'function') {
          try {
            const enriched = await fillCardWithAi(
              primaryForeign,
              safeLang,
              currentApiKey,
              ['definition'],
              cfg.dataMode,
              pickedLevel ? [pickedLevel] : [],
              card
            );
            if (enriched && enriched.definition) {
              const filledDef = String(enriched.definition).trim();
              card.definition = filledDef;
              if (typeof onUpdateCards === 'function' && Array.isArray(cardsRef.current)) {
                const targetTermKey = normalizeKey(card.term);
                let matched = false;
                const nextFullCards = cardsRef.current.map((existing) => {
                  if (!existing) return existing;
                  const sameId =
                    card.id !== undefined && existing.id !== undefined && existing.id === card.id;
                  const sameTerm = normalizeKey(existing.term) === targetTermKey;
                  if (!matched && (sameId || sameTerm)) {
                    matched = true;
                    return { ...existing, definition: filledDef };
                  }
                  return existing;
                });
                if (matched) {
                  cardsRef.current = nextFullCards;
                  onUpdateCards(nextFullCards);
                }
              }
            }
          } catch (e) {
            console.warn('[QuizGame] Auto-fill definition failed:', e);
          }
        }
      }

      // Chặn "thuốc độc tự nhiễm": KHÔNG ép card.definition = card.term trước khi gửi sang AI
      const hasRealDefinition = Boolean(card.definition && String(card.definition).trim());
      const cardForAi = hasRealDefinition
        ? { ...card, term: primaryForeign }
        : { ...card, term: primaryForeign, definition: '' };

      if (!hasRealDefinition) {
        card.definition = primaryForeign;
      }

      if (!skipMemoryPush) {
        pushTermToAiMemory(primaryForeign, historyQueueRef);
      }

      const reverseMode = cfg.askMode === 'def';
      const correctText = reverseMode ? primaryForeign : card.definition;
      const correctMeaning = reverseMode ? card.definition : primaryForeign;

      /** @type {Array<{ text: string, meaning: string }>} */
      let distractors = [];
      let isAiGenerated = false;

      // Nhánh 1: Tạo đáp án nhiễu bằng AI (khi bật isAiMode và có API Key)
      if (
        !forceOffline &&
        cfg.isAiMode &&
        currentApiKey &&
        GameAlgoEngine?.OptionsEngine?.ai_generateOptions
      ) {
        /** @type {ReturnType<typeof setTimeout> | null} */
        let timeoutId = null;
        try {
          const aiCallPromise = GameAlgoEngine.OptionsEngine.ai_generateOptions(
            cardForAi,
            safeLang,
            itemType,
            currentApiKey,
            3,
            pickedLevel,
            pickedTopic,
            reverseMode
          );
          const timeoutPromise = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('AI_OPTIONS_TIMEOUT')), 20000);
          });

          const aiResult = await Promise.race([aiCallPromise, timeoutPromise]);
          if (Array.isArray(aiResult) && aiResult.length > 0) {
            distractors = aiResult
              .filter((d) => {
                if (!d || !d.text) return false;
                const dText = String(d.text).trim();
                const dMean = String(d.meaning || '').trim();
                if (!dText || normalizeKey(dText) === normalizeKey(correctText)) return false;

                // Phòng thủ kép ngay tại tầng QuizGame: lọc bẫy rò rỉ ngôn ngữ ngược chiều
                if (!reverseMode) {
                  if (dMean && normalizeKey(dText) === normalizeKey(dMean)) return false;
                  if (safeLang === 'zh' && HANZI_REGEX.test(dText)) return false;
                  if (
                    safeLang === 'en' &&
                    !VIETNAMESE_DIACRITIC_REGEX.test(dText) &&
                    hasEnglishMorphology(dText)
                  ) {
                    return false;
                  }
                } else if (!looksLikeForeignOption(dText, safeLang)) {
                  return false;
                }
                return true;
              })
              .slice(0, 3)
              .map((d) => ({
                text: String(d.text || '').trim(),
                meaning: String(d.meaning || '').trim()
              }));
            if (distractors.length > 0) {
              isAiGenerated = true;
            }
          }
        } catch (err) {
          console.warn('[QuizGame] AI distractors fallback to offline:', err?.message || err);
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      }

      const existingTextKeys = new Set([
        normalizeKey(correctText),
        ...distractors.map((d) => normalizeKey(d.text))
      ]);
      const existingMeaningKeys = new Set(
        [normalizeKey(correctMeaning), ...distractors.map((d) => normalizeKey(d.meaning))].filter(
          Boolean
        )
      );

      const pushCandidateDistractor = (textVal, explicitMeaning = '') => {
        if (distractors.length >= 3) return;
        const cleanVal = String(textVal || '').trim();
        const valKey = normalizeKey(cleanVal);
        if (!valKey || existingTextKeys.has(valKey)) return;

        let pairMeaning = String(explicitMeaning || '').trim();
        if (!pairMeaning) {
          const matchedCard = lookupCardMetadata(cleanVal, reverseMode);
          pairMeaning = matchedCard
            ? reverseMode
              ? String(matchedCard.definition || '').trim()
              : String(matchedCard.term || '').trim()
            : '';
        }

        const meaningKey = normalizeKey(pairMeaning);
        if (meaningKey && existingMeaningKeys.has(meaningKey)) return;

        existingTextKeys.add(valKey);
        if (meaningKey) existingMeaningKeys.add(meaningKey);
        distractors.push({ text: cleanVal, meaning: pairMeaning });
      };

      // Nhánh 2: Bù đắp phần khuyết thiếu bằng GameOfflineEngine
      if (distractors.length < 3 && GameAlgoEngine?.OptionsEngine?.offline_generateOptions) {
        const needed = 3 - distractors.length;
        const offlineRaw = GameAlgoEngine.OptionsEngine.offline_generateOptions(
          correctText,
          cardsRef.current,
          safeLang,
          itemType,
          needed + 4,
          reverseMode,
          cfg.hardMode
        );

        for (const textVal of offlineRaw || []) {
          if (distractors.length >= 3) break;
          pushCandidateDistractor(textVal);
        }
      }

      // Nhánh 3: Bù đáp án nhiễu từ FallbackDataEngine nếu bộ thẻ < 4 thẻ
      if (distractors.length < 3 && FallbackDataEngine?.getFallbackData) {
        try {
          const fbMode = itemType === 'sentence' ? 'sentence' : 'vocab';
          const fbItems = FallbackDataEngine.getFallbackData(safeLang, fbMode, pickedLevel, 16);
          for (const item of Utils.shuffleArray(fbItems || [])) {
            if (distractors.length >= 3) break;
            if (!item || !item.term || !item.definition) continue;
            const dText = reverseMode ? item.term : item.definition;
            const dMean = reverseMode ? item.definition : item.term;
            pushCandidateDistractor(dText, dMean);
          }
        } catch {
          // Chuyển sang nhánh cứng cuối cùng
        }
      }

      // Nhánh 4: Chốt chặn cứng bất tử (luôn đủ 4 đáp án A/B/C/D)
      if (distractors.length < 3) {
        const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
        for (const item of hardList) {
          if (distractors.length >= 3) break;
          const dText = reverseMode ? item.term : item.definition;
          const dMean = reverseMode ? item.definition : item.term;
          pushCandidateDistractor(dText, dMean);
        }
      }

      const rawOptions = [
        { text: correctText, meaning: correctMeaning, isCorrect: true },
        ...distractors.slice(0, 3).map((d) => ({
          text: String(d.text || '').trim(),
          meaning: String(d.meaning || '').trim(),
          isCorrect: false
        }))
      ];

      return {
        question: card,
        options: Utils.shuffleArray(rawOptions),
        isAiGenerated,
        _isRescued: Boolean(card._isRescued)
      };
    },
    [apiKey, lookupCardMetadata, onUpdateCards, safeLang]
  );

  // ==========================================================================
  // 4.5. TẦNG TỰ PHỤC HỒI 2 CHIỀU (NORMAL & REVERSE) CHO DỮ LIỆU EXAM ENGINE / RETRY BAG
  // ==========================================================================
  const repairAndNormalizeExamQuizPayload = useCallback(
    async (rawPayload, { isReverse = false, isRescued = false } = {}) => {
      const normalized = normalizeExamQuizPayload(rawPayload, { isReverse, isRescued });
      if (!normalized) return null;

      const isSentenceMode = configRef.current.dataMode === 'sentence';
      let question = { ...normalized.question };
      let options = normalized.options.map((opt) => ({ ...opt }));
      let isAiGenerated = normalized.isAiGenerated;
      const primaryForeign =
        isSentenceMode && question.displaySentence ? question.displaySentence : question.term;

      if (isReverse) {
        // LỚP 1 (Reverse): Khôi phục question.term nếu fallback ghi đè Tiếng Việt vào .term
        const termStr = String(primaryForeign || '');
        const defStr = String(question.definition || '');
        const correctOpt = options.find((o) => o.isCorrect);

        if (
          correctOpt &&
          correctOpt.text &&
          (normalizeKey(termStr) === normalizeKey(defStr) ||
            termStr.includes('(Thẻ khuyết nghĩa)') ||
            !termStr.trim())
        ) {
          if (normalizeKey(correctOpt.text) !== normalizeKey(defStr)) {
            question.term = correctOpt.text;
            if (isSentenceMode) question.displaySentence = correctOpt.text;
            if (!defStr.trim() || normalizeKey(defStr) === normalizeKey(correctOpt.text)) {
              question.definition = question.questionText || termStr || defStr;
            }
          }
        }

        // LỚP 2 (Reverse): Tự tái tạo 4 đáp án Ngoại ngữ khi payload trả nhầm chiều Tiếng Việt
        const resolvedForeign =
          isSentenceMode && question.displaySentence ? question.displaySentence : question.term;
        const termKey = normalizeKey(resolvedForeign);
        const defKey = normalizeKey(question.definition);
        const currentCorrect = options.find((o) => o.isCorrect);
        const correctMatchesDef = Boolean(
          currentCorrect &&
            defKey &&
            termKey &&
            termKey !== defKey &&
            normalizeKey(currentCorrect.text) === defKey
        );
        const missingForeignAnswer = Boolean(
          termKey &&
            !options.some((o) => normalizeKey(o.text) === termKey) &&
            looksLikeForeignOption(resolvedForeign, safeLang) &&
            currentCorrect &&
            !looksLikeForeignOption(currentCorrect.text, safeLang)
        );

        if (correctMatchesDef || missingForeignAnswer) {
          const wrongOpts = options.filter((o) => !o.isCorrect);
          const wrongOptsAreValidForeign =
            wrongOpts.length >= 2 &&
            wrongOpts.every((o) => looksLikeForeignOption(o.text, safeLang)) &&
            !wrongOpts.some((o) => normalizeKey(o.text) === termKey);

          if (wrongOptsAreValidForeign) {
            options = options.map((opt) =>
              opt.isCorrect
                ? { ...opt, text: resolvedForeign, meaning: question.definition || '' }
                : opt
            );
          } else {
            const rebuilt = await buildQuestionFromCard(question, {
              skipMemoryPush: true,
              forceOffline: Boolean(isRescued)
            });
            if (rebuilt && Array.isArray(rebuilt.options) && rebuilt.options.length >= 2) {
              question = { ...question, ...rebuilt.question, _isRescued: Boolean(isRescued) };
              options = rebuilt.options;
              isAiGenerated = Boolean(!isRescued && (isAiGenerated || rebuilt.isAiGenerated));
            }
          }
        }
      } else {
        // LỚP 2B (Normal): Kiểm định 3 tín hiệu phát hiện 4 đáp án Ngoại ngữ lọt vào chiều Normal!
        const wrongNormalLang = isNormalModeWrongLanguage(
          options,
          question,
          safeLang,
          isSentenceMode
        );

        if (wrongNormalLang) {
          const defStr = String(question.definition || '').trim();
          const defIsBrokenEnglish =
            safeLang === 'en' &&
            (!defStr ||
              normalizeKey(defStr) === normalizeKey(primaryForeign) ||
              (!VIETNAMESE_DIACRITIC_REGEX.test(defStr) && hasEnglishMorphology(defStr)));
          const sanitizedCard = defIsBrokenEnglish ? { ...question, definition: '' } : question;

          const rebuilt = await buildQuestionFromCard(sanitizedCard, {
            skipMemoryPush: true,
            forceOffline: Boolean(isRescued)
          });
          if (rebuilt && Array.isArray(rebuilt.options) && rebuilt.options.length >= 2) {
            question = { ...question, ...rebuilt.question, _isRescued: Boolean(isRescued) };
            options = rebuilt.options;
            isAiGenerated = Boolean(!isRescued && (isAiGenerated || rebuilt.isAiGenerated));
          }
        }
      }

      // LỚP 3: Bổ sung meaning cho đáp án cứu hộ còn trống & kiểm duyệt tối thiểu 2 đáp án hợp lệ
      const finalForeign =
        isSentenceMode && question.displaySentence ? question.displaySentence : question.term;
      const enrichedOptions = options
        .filter((opt) => opt && opt.text)
        .map((opt) => {
          if (opt.meaning) return opt;
          if (opt.isCorrect) {
            return {
              ...opt,
              meaning: isReverse ? question.definition || '' : finalForeign || ''
            };
          }
          const matched = lookupCardMetadata(opt.text, isReverse);
          const inferredMeaning = matched
            ? isReverse
              ? matched.definition || ''
              : matched.term || ''
            : '';
          return { ...opt, meaning: inferredMeaning };
        });

      if (enrichedOptions.length < 2) return null;

      return {
        ...normalized,
        question,
        options: enrichedOptions,
        isAiGenerated: Boolean(isAiGenerated),
        _isRescued: Boolean(isRescued || normalized._isRescued || question._isRescued),
        _rawExamId: normalized._rawExamId ?? null
      };
    },
    [buildQuestionFromCard, lookupCardMetadata, safeLang]
  );

  // Dựng câu hỏi cứu hộ khẩn cấp 4 tầng bất tử (0% trả null, tự né câu vừa thoát nếu có — không đụng streakTrackerRef)
  const getEmergencyQuizFallback = useCallback(async () => {
    const cfg = configRef.current;
    const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
    const reverseMode = cfg.askMode === 'def';
    const skipKey = skipTermOnceRef.current;

    // Tầng 1: Xin cứu hộ đồng cấp từ ExamEngine
    try {
      if (ExamEngine && typeof ExamEngine.getEmergencyFallback === 'function') {
        const fbMeta = {
          id: `quiz_rescue_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          mode: 'minigame',
          type: 'quiz',
          lang: safeLang,
          level: pickedLevel,
          topic: pickedTopic,
          dataMode: cfg.dataMode,
          askMode: cfg.askMode,
          hardMode: cfg.hardMode,
          difficulty: cfg.hardMode ? 'hard' : 'easy'
        };
        const fbRaw = ExamEngine.getEmergencyFallback(
          fbMeta,
          cardsRef.current,
          fallbackIndexRef.current++
        );
        const repaired = await repairAndNormalizeExamQuizPayload(fbRaw, {
          isReverse: reverseMode,
          isRescued: true
        });
        if (repaired && !matchesSkippedTerm(repaired, skipKey, cfg.dataMode)) {
          return repaired;
        }
      }
    } catch (e) {
      console.warn('[QuizGame] ExamEngine emergency fallback error:', e);
    }

    // Tầng 2: Xin trực tiếp câu hỏi sẵn sàng từ FallbackDataEngine.getGameReadyFallback
    try {
      if (FallbackDataEngine && typeof FallbackDataEngine.getGameReadyFallback === 'function') {
        const readyFb = FallbackDataEngine.getGameReadyFallback('quiz', safeLang, pickedLevel, {
          askMode: cfg.askMode,
          isReverse: reverseMode,
          hardMode: cfg.hardMode,
          dataMode: cfg.dataMode
        });
        const repairedReady = await repairAndNormalizeExamQuizPayload(readyFb, {
          isReverse: reverseMode,
          isRescued: true
        });
        if (repairedReady && !matchesSkippedTerm(repairedReady, skipKey, cfg.dataMode)) {
          return repairedReady;
        }
      }
    } catch (e) {
      console.warn('[QuizGame] FallbackDataEngine.getGameReadyFallback error:', e);
    }

    // Tầng 3: Rút thẻ dự phòng từ FallbackDataEngine.getFallbackData & tự build offline
    try {
      if (FallbackDataEngine && typeof FallbackDataEngine.getFallbackData === 'function') {
        const fbCards = FallbackDataEngine.getFallbackData(
          safeLang,
          cfg.dataMode === 'sentence' ? 'sentence' : 'vocab',
          pickedLevel,
          12
        );
        if (Array.isArray(fbCards) && fbCards.length > 0) {
          const orderedFb = skipKey ? avoidImmediateTermInDeck(fbCards, skipKey) : fbCards;
          const picked = {
            ...orderedFb[fallbackIndexRef.current++ % orderedFb.length],
            _isRescued: true
          };
          const built = await buildQuestionFromCard(picked, { forceOffline: true });
          if (built) return { ...built, isAiGenerated: false, _isRescued: true };
        }
      }
    } catch (e) {
      console.warn('[QuizGame] FallbackDataEngine rescue error:', e);
    }

    // Tầng 4: Chốt chặn cứng song ngữ bất tử (0% trả null)
    const hardList = HARD_FALLBACK_CARDS[safeLang] || HARD_FALLBACK_CARDS.en;
    let baseIdx = fallbackIndexRef.current++ % hardList.length;
    if (skipKey && normalizeKey(hardList[baseIdx].term) === skipKey) {
      baseIdx = (baseIdx + 1) % hardList.length;
    }
    const baseCard = { ...hardList[baseIdx], _isRescued: true };
    const others = hardList.filter((_, i) => i !== baseIdx).slice(0, 3);
    const hardOptions = Utils.shuffleArray([
      {
        text: reverseMode ? baseCard.term : baseCard.definition,
        meaning: reverseMode ? baseCard.definition : baseCard.term,
        isCorrect: true
      },
      ...others.map((o) => ({
        text: reverseMode ? o.term : o.definition,
        meaning: reverseMode ? o.definition : o.term,
        isCorrect: false
      }))
    ]);

    return {
      question: baseCard,
      options: hardOptions,
      isAiGenerated: false,
      _isRescued: true
    };
  }, [buildQuestionFromCard, repairAndNormalizeExamQuizPayload, safeLang]);

  // ==========================================================================
  // 5. HÀM TÁC VỤ NẠP ĐẠN CHO QUEUE ENGINE (PRODUCER SẠCH — CHỐNG HỒI SINH KÉP)
  // ==========================================================================
  const fetchNextQuizQuestion = useCallback(async () => {
    const cfg = configRef.current;
    const { pickedLevel, pickedTopic } = normalizeLevelAndTopic(cfg.level, cfg.topic, safeLang);
    const currentApiKey = resolveActiveApiKey(apiKey);
    const reverseMode = cfg.askMode === 'def';
    const activeSkipKey = skipTermOnceRef.current;

    const finalizeAndClearSkipGuard = (builtQuestion) => {
      if (builtQuestion && skipTermOnceRef.current) {
        // Ngay khi đã rút thành công câu đầu tiên khác câu vừa thoát, nhả cờ để các câu sau dùng RetryBag bình thường
        if (!matchesSkippedTerm(builtQuestion, skipTermOnceRef.current, cfg.dataMode)) {
          skipTermOnceRef.current = '';
        }
      }
      return builtQuestion;
    };

    // 1. Ưu tiên bốc 30% thẻ từ Túi Nháp (lọc chéo vocab/sentence, askMode & né câu vừa thoát ngang)
    try {
      const latestRetryBag = globalRetryBagRef.current;
      if (typeof pullRetryCardWithLock === 'function' && latestRetryBag) {
        const retryItem = pullRetryCardWithLock('quiz', latestRetryBag, safeLang);
        if (retryItem && !matchesSkippedTerm(retryItem, activeSkipKey, cfg.dataMode)) {
          const retryCard = retryItem.question || retryItem.origin || retryItem;
          const retryForeign =
            cfg.dataMode === 'sentence' && retryCard?.displaySentence
              ? retryCard.displaySentence
              : retryCard?.term || '';

          const savedMode = retryItem._savedDataMode;
          const isModeCompatible = savedMode
            ? savedMode === cfg.dataMode
            : cfg.dataMode === 'sentence'
            ? isSentenceText(retryForeign)
            : !isSentenceText(retryForeign);

          if (isModeCompatible) {
            const isAskModeMismatch = Boolean(
              retryItem._savedAskMode && retryItem._savedAskMode !== cfg.askMode
            );
            if (!isAskModeMismatch) {
              const readyQuiz = await repairAndNormalizeExamQuizPayload(retryItem, {
                isReverse: reverseMode,
                isRescued: Boolean(retryItem._isRescued)
              });
              if (readyQuiz && readyQuiz.options.length >= 2) {
                return finalizeAndClearSkipGuard({ ...readyQuiz, _fromRetryBag: true });
              }
            }
            if (retryCard && retryCard.term) {
              const builtRetry = await buildQuestionFromCard(retryCard);
              if (builtRetry) {
                return finalizeAndClearSkipGuard({ ...builtRetry, _fromRetryBag: true });
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn('[QuizGame] Retry bag pull warning:', e);
    }

    // 2. Nhánh AI Tự Sinh (ai_pure) thông qua ExamEngine
    if (cfg.sourceMode === 'ai_pure') {
      if (currentApiKey && ExamEngine && typeof ExamEngine.hydrateQuestion === 'function') {
        try {
          const meta = {
            id: `quiz_pure_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            mode: 'minigame',
            type: 'quiz',
            lang: safeLang,
            level: pickedLevel,
            topic: pickedTopic,
            dataMode: cfg.dataMode,
            askMode: cfg.askMode,
            hardMode: cfg.hardMode,
            difficulty: cfg.hardMode ? 'hard' : 'easy',
            grammarId:
              cfg.grammarFocus && cfg.grammarFocus !== 'random' ? cfg.grammarFocus : null
          };

          const qData = await ExamEngine.hydrateQuestion(
            meta,
            currentApiKey,
            historyQueueRef.current
          );
          const repaired = await repairAndNormalizeExamQuizPayload(qData, {
            isReverse: reverseMode,
            isRescued: Boolean(qData?.content?._isRescued)
          });

          if (repaired) {
            pushTermToAiMemory(
              getQuestionForeignSpeechText(repaired, cfg.dataMode) || repaired.question?.term,
              historyQueueRef
            );

            // KHÓA HỢP ĐỒNG useAiCurator.js: Đúng 2 tham số (harvestLevelKey, harvestData)
            if (
              !repaired._isRescued &&
              repaired.isAiGenerated !== false &&
              typeof onSaveToHarvest === 'function' &&
              repaired.question?.term
            ) {
              try {
                const harvestLevelKey = toCanonicalHarvestLevelKey(
                  repaired.question.level || pickedLevel,
                  safeLang
                );
                const resolvedTopic =
                  repaired.question.topic ||
                  (Array.isArray(pickedTopic) ? pickedTopic[0] : pickedTopic) ||
                  'AI Harvested';
                const harvestData = {
                  term: repaired.question.term,
                  pronunciation: repaired.question.pronunciation || '',
                  definition: repaired.question.definition || '',
                  analysis: repaired.question.analysis || repaired.question.explanation || '',
                  sinoViet: repaired.question.sinoViet || '',
                  example: repaired.question.example || '',
                  image: repaired.question.image || '',
                  topic: resolvedTopic,
                  grammar_type: repaired.question.grammar_type || '',
                  options: repaired.options,
                  type: 'quiz'
                };
                onSaveToHarvest(harvestLevelKey, harvestData);
              } catch {
                // Không chặn luồng game nếu harvest lỗi
              }
            }
            return finalizeAndClearSkipGuard(repaired);
          }
        } catch (err) {
          console.warn(
            '[QuizGame] ExamEngine.hydrateQuestion failed, rescuing:',
            err?.message || err
          );
        }
      }
      return finalizeAndClearSkipGuard(await getEmergencyQuizFallback());
    }

    // 3. Nhánh Thẻ của tôi (card) — bảo vệ kép tránh hồi sinh câu vừa thoát ở đầu deckRef
    if (!Array.isArray(deckRef.current) || deckRef.current.length === 0) {
      const sourceCards = Array.isArray(cardsRef.current) ? cardsRef.current : [];
      if (sourceCards.length === 0) {
        return finalizeAndClearSkipGuard(await getEmergencyQuizFallback());
      }
      deckRef.current = Utils.shuffleArray([...sourceCards]);
    }

    if (activeSkipKey && deckRef.current.length > 1) {
      deckRef.current = avoidImmediateTermInDeck(deckRef.current, activeSkipKey);
    }

    const nextCard = deckRef.current.shift();
    if (!nextCard) {
      return finalizeAndClearSkipGuard(await getEmergencyQuizFallback());
    }

    const built = await buildQuestionFromCard(nextCard);
    return finalizeAndClearSkipGuard(built || (await getEmergencyQuizFallback()));
  }, [
    apiKey,
    buildQuestionFromCard,
    getEmergencyQuizFallback,
    onSaveToHarvest,
    repairAndNormalizeExamQuizPayload,
    safeLang
  ]);

  const fetchNextQuizQuestionRef = useRef(fetchNextQuizQuestion);
  fetchNextQuizQuestionRef.current = fetchNextQuizQuestion;

  // ==========================================================================
  // 6. CƠ CHẾ CHUYỂN CÂU & CHẤM ĐIỂM (CHỐNG CÀY ĐIỂM VÔ HẠN & KHÓA 0.3s)
  // ==========================================================================
  const syncAmmoCount = useCallback(() => {
    if (!isMountedRef.current) return;
    const len =
      coordinatorRef.current && typeof coordinatorRef.current.length === 'function'
        ? coordinatorRef.current.length()
        : 0;
    setAiAmmoCount(len);
  }, []);

  // Chuyển sang câu hỏi tiếp theo (giữ nguyên khóa câu cũ nếu băng đạn cạn đang nạp AI)
  const handleNext = useCallback(
    async ({ fromAuto = false, fromSkip = false } = {}) => {
      if (!isMountedRef.current || isNextTransitioningRef.current || hasExitedRef.current) return;

      const cfg = configRef.current;
      const isAiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');

      // Chặn nhảy sớm trong 0.3s ở chế độ Offline (chỉ áp dụng khi người dùng chủ động bấm Nhảy luôn)
      if (!fromAuto && !fromSkip && !isAiPowered && skipGuardRef.current) {
        return;
      }

      // Chế độ Có AI: luôn tôn trọng đồng hồ phanh lõi AI
      if (!fromSkip && isAiPowered && Date.now() < aiCooldownUntilRef.current) {
        return;
      }

      isNextTransitioningRef.current = true;
      cleanupTimers({ keepAiCooldown: fromSkip && isAiPowered });
      stopAllAudio();

      try {
        let nextQ = null;
        const coord = coordinatorRef.current;

        if (coord && typeof coord.pop === 'function') {
          nextQ = coord.pop();
          syncAmmoCount();
        }

        if (!nextQ) {
          // Giữ nguyên isChecking hiện tại + bật isGenerating để CHẶN TUYỆT ĐỐI mở khóa câu cũ cày điểm
          isGeneratingRef.current = true;
          setIsGenerating(true);
          const { loadingTime } = getAiCoreConfig();
          const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;

          if (coord && typeof coord.maintain === 'function') {
            await coord.maintain(false, loadingTime * 1000, isOfflineFastTrack);
            nextQ = coord.pop();
            syncAmmoCount();
          }
          if (!nextQ) {
            nextQ = await fetchNextQuizQuestionRef.current();
          }
        } else if (coord && typeof coord.maintain === 'function') {
          const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;
          coord
            .maintain(false, 22000, isOfflineFastTrack)
            .then(syncAmmoCount)
            .catch(() => {});
        }

        if (!isMountedRef.current || hasExitedRef.current) return;

        // CỔNG CONSUMER DUY NHẤT: Áp Phương án A đúng 1 lần ngay trước khi hiển thị lên màn hình
        const displayQ = nextQ
          ? prepareQuestionForDisplay(nextQ, { isResumedActive: false })
          : null;

        // CHỈ mở khóa & reset trạng thái trả lời SAU KHI đã có câu hỏi mới trong tay
        isCheckingRef.current = false;
        setIsChecking(false);
        setSelectedOptionIndex(null);
        const emptyWrong = /** @type {Set<number>} */ (new Set());
        clickedWrongIndicesRef.current = emptyWrong;
        setClickedWrongIndices(emptyWrong);
        setFeedbackType(null);
        setShowChanceToast(false);
        isResultPausedRef.current = false;
        setIsResultPaused(false);
        resultTimerTenthsRef.current = 0;
        resultTimerValRef.current = 0;
        setResultTimer(0);
        listenPlayCountRef.current = 0;
        setListenPlayCount(0);
        singleOptionPlaysRef.current = 0;

        timeLeftRef.current = cfg.timeLimit;
        setTimeLeft(cfg.timeLimit);
        setHasStartedListening(!cfg.listenMode);

        currentQuestionDataRef.current = displayQ;
        setCurrentQuestionData(displayQ);
        isGeneratingRef.current = false;
        setIsGenerating(false);

        // Event-Driven Auto-Save ngay khi câu hỏi mới sẵn sàng trên màn hình
        persistLiveSnapshot();

        if (displayQ && cfg.listenMode && (!cfg.timerMode || isRoundStartedRef.current)) {
          triggerAudio(displayQ, { countAsPlay: false });
        }
      } catch (err) {
        console.error('[QuizGame] handleNext failed:', err);
        if (isMountedRef.current) {
          isGeneratingRef.current = false;
          setIsGenerating(false);
        }
      } finally {
        isNextTransitioningRef.current = false;
      }
    },
    [
      cleanupTimers,
      persistLiveSnapshot,
      prepareQuestionForDisplay,
      stopAllAudio,
      syncAmmoCount,
      triggerAudio
    ]
  );

  handleNextRef.current = () => handleNext({ fromAuto: true });

  // Ghi nhận lỗi sai chuẩn hóa bằng createMistakePayload & Túi Nháp (hỗ trợ displaySentence Câu văn)
  const recordMistake = useCallback(
    (questionData, extraCustomTags = /** @type {string[]} */ ([])) => {
      if (!questionData) return;
      try {
        const cfg = configRef.current;
        const mistakeTarget = buildNormalizedMistakeTarget(questionData, cfg.dataMode);
        if (typeof onLogWrong === 'function') {
          const extraTags = [
            ...(Array.isArray(extraCustomTags) ? extraCustomTags : []),
            cfg.hardMode ? 'hard' : 'normal',
            cfg.listenMode ? 'listen' : 'read'
          ];
          const mistakeCard = createMistakePayload(mistakeTarget, 'quiz', extraTags);
          if (mistakeCard && mistakeCard.term) {
            onLogWrong(mistakeCard);
          }
        }
        if (typeof addToRetryBag === 'function') {
          const retryPayload = buildRetryBagPayload(questionData, cfg);
          if (retryPayload) {
            addToRetryBag('quiz', retryPayload);
          }
        }
      } catch (e) {
        console.warn('[QuizGame] recordMistake error:', e);
      }
    },
    [addToRetryBag, onLogWrong]
  );

  // Xử lý người dùng chọn đáp án / Hết giờ / Bỏ cuộc nghe
  const handleAnswer = useCallback(
    (index, isCorrect, isTimeout = false, isGiveUp = false) => {
      // Khóa chặt chống cày điểm vô hạn khi đang nạp câu mới hoặc đã thoát
      if (
        hasExitedRef.current ||
        isCheckingRef.current ||
        isGeneratingRef.current ||
        isNextTransitioningRef.current ||
        !currentQuestionDataRef.current ||
        isPausedRef.current
      ) {
        return;
      }

      const cfg = configRef.current;
      const questionData = currentQuestionDataRef.current;
      const isAiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');

      // Trường hợp SAI LẦN 1 ở chế độ Cơ hội thứ 2 (!suddenDeath)
      if (
        !isCorrect &&
        !isTimeout &&
        !isGiveUp &&
        !cfg.suddenDeath &&
        clickedWrongIndicesRef.current.size === 0
      ) {
        playGameSFX('wrong', settings?.isMuted);
        const nextWrong = new Set(clickedWrongIndicesRef.current);
        nextWrong.add(index);
        clickedWrongIndicesRef.current = nextWrong;
        setClickedWrongIndices(nextWrong);
        setShowChanceToast(true);
        persistLiveSnapshot();

        if (chanceToastTimerRef.current) clearTimeout(chanceToastTimerRef.current);
        chanceToastTimerRef.current = setTimeout(() => {
          chanceToastTimerRef.current = null;
          if (isMountedRef.current) setShowChanceToast(false);
        }, 1600);
        return;
      }

      // ĐÃ CHỐT KẾT QUẢ CÂU HỎI -> Dọn sạch đồng hồ câu hỏi
      cleanupTimers();
      const autoReadText = getQuestionForeignSpeechText(questionData, cfg.dataMode);
      const willAutoRead = Boolean(cfg.autoReadAnswer && autoReadText);
      if (!willAutoRead) {
        stopAllAudio();
      }

      setSelectedOptionIndex(index);
      isCheckingRef.current = true;
      setIsChecking(true);
      setShowChanceToast(false);

      // Áp dụng cơ chế phanh tương ứng: Có AI -> Cooldown lõi AI | Offline -> Khóa nhảy 0.3s
      if (isAiPowered) {
        const aiCooldownSec = Math.max(1, getConfiguredUiCooldown(3));
        startAiWaitCooldown(aiCooldownSec);
      } else {
        startOfflineSkipGuard();
      }

      if (isCorrect) {
        playGameSFX('correct', settings?.isMuted);
        setFeedbackType('correct');
        const nextCorrect = correctCountRef.current + 1;
        correctCountRef.current = nextCorrect;
        setCorrectCount(nextCorrect);
        const nextStreak = streakRef.current + 1;
        streakRef.current = nextStreak;
        setStreak(nextStreak);

        if (typeof removeFromRetryBag === 'function') {
          const cleanTerm = autoReadText || questionData.question?.term;
          if (cleanTerm) {
            try {
              removeFromRetryBag('quiz', cleanTerm);
            } catch {
              // Bỏ qua an toàn
            }
          }
        }
      } else {
        playGameSFX('wrong', settings?.isMuted);
        setFeedbackType(isTimeout ? 'timeout' : 'wrong');
        const nextWrongCount = wrongCountRef.current + 1;
        wrongCountRef.current = nextWrongCount;
        setWrongCount(nextWrongCount);
        streakRef.current = 0;
        setStreak(0);
        recordMistake(questionData);
      }

      // Event-Driven Auto-Save tức thời (0ms sau chấm điểm, diệt điểm mù 5s khi F5!)
      persistLiveSnapshot();

      const proceedNext = () => {
        if (isMountedRef.current && handleNextRef.current) {
          handleNextRef.current();
        }
      };

      // Chế độ "Đọc lại đáp án" -> đọc xong chờ 1.0s (Offline) hoặc max(1.0s, cooldown AI còn lại)
      if (willAutoRead) {
        resultTimerTenthsRef.current = -10;
        resultTimerValRef.current = -1;
        setResultTimer(-1);
        const mySessionId = bumpAudioSession();

        let movedToCountdown = false;
        const beginCountdown = () => {
          if (
            movedToCountdown ||
            !isMountedRef.current ||
            !isCheckingRef.current ||
            resultTimerValRef.current !== -1
          ) {
            return;
          }
          movedToCountdown = true;
          if (safetyFallbackRef.current) {
            clearTimeout(safetyFallbackRef.current);
            safetyFallbackRef.current = null;
          }
          startResultCountdown(proceedNext, { afterRead: true });
        };

        safetyFallbackRef.current = setTimeout(beginCountdown, 8000);
        speakOnce(autoReadText, mySessionId).then(beginCountdown);
      } else {
        startResultCountdown(proceedNext, { afterRead: false });
      }
    },
    [
      bumpAudioSession,
      cleanupTimers,
      persistLiveSnapshot,
      recordMistake,
      removeFromRetryBag,
      settings?.isMuted,
      speakOnce,
      startAiWaitCooldown,
      startOfflineSkipGuard,
      startResultCountdown,
      stopAllAudio
    ]
  );

  // ==========================================================================
  // 7. PHÍM TẮT SPACE (LỰA CHỌN A: LẦN 1 GIỮ MÀN HÌNH KẾT QUẢ, LẦN 2 ĐẾM TIẾP)
  // ==========================================================================
  const handleToggleResultPause = useCallback(() => {
    const next = !isResultPausedRef.current;
    isResultPausedRef.current = next;
    setIsResultPaused(next);

    // Phòng trường hợp hi hữu đồng hồ đã chạm 0 lúc bấm nhả Pause
    if (!next && isCheckingRef.current && resultTimerTenthsRef.current === 0) {
      if (handleNextRef.current) {
        handleNextRef.current();
      }
    }
  }, []);

  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const handleSpaceKeyDown = (e) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (
        !isMountedRef.current ||
        hasExitedRef.current ||
        !isCheckingRef.current ||
        isPausedRef.current ||
        isGeneratingRef.current ||
        isNextTransitioningRef.current
      ) {
        return;
      }

      const target = /** @type {HTMLElement | null} */ (e.target);
      const tagName = target?.tagName;
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      // Chặn rò rỉ phím Space xuyên nền khi bất kỳ Modal nào đang mở
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }

      // Chặn Focus Hijack (ngăn trình duyệt kích hoạt nút Loa/Kết thúc/Đợi vừa focus trước đó)
      e.preventDefault();
      e.stopPropagation();
      handleToggleResultPause();
    };

    window.addEventListener('keydown', handleSpaceKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleSpaceKeyDown, { capture: true });
    };
  }, [handleToggleResultPause]);

  // ==========================================================================
  // 8. ĐỒNG HỒ ĐẾM NGƯỢC GIỚI HẠN THỜI GIAN (REACT 18 STRICTMODE SAFE)
  // ==========================================================================
  useEffect(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (
      !timerMode ||
      !isRoundStarted ||
      isPaused ||
      isChecking ||
      isGenerating ||
      !currentQuestionData
    ) {
      return undefined;
    }

    timerRef.current = setInterval(() => {
      if (
        !isMountedRef.current ||
        hasExitedRef.current ||
        isPausedRef.current ||
        isCheckingRef.current
      ) {
        return;
      }
      const nextVal = timeLeftRef.current - 1;
      if (nextVal <= 0) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        timeLeftRef.current = 0;
        setTimeLeft(0);
        handleAnswer(999, false, true, false);
        return;
      }
      timeLeftRef.current = nextVal;
      setTimeLeft(nextVal);
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [
    timerMode,
    isRoundStarted,
    isPaused,
    isChecking,
    isGenerating,
    currentQuestionData,
    handleAnswer
  ]);

  // ==========================================================================
  // 9. KHỞI TẠO & KHÔI PHỤC PHIÊN CHƠI (KHIÊN 50ms CHỐNG ZOMBIEKILLER)
  // ==========================================================================
  useEffect(() => {
    isMountedRef.current = true;
    hasExitedRef.current = false;
    let cancelled = false;

    const initGameSession = async () => {
      if (cancelled || !isMountedRef.current) return;
      const cfg = configRef.current;

      if (
        cfg.sourceMode === 'card' &&
        (!Array.isArray(cardsRef.current) || cardsRef.current.length < 2)
      ) {
        isGeneratingRef.current = false;
        setIsGenerating(false);
        if (typeof showToast === 'function') {
          const msg = t ? t('needMoreCards', { n: 2 }) : 'Cần ít nhất 2 thẻ để chơi Trắc Nghiệm';
          showToast(String(msg), 'error');
        }
        if (typeof onBack === 'function') onBack(null);
        return;
      }

      if (cfg.sourceMode === 'ai_pure' && !resolveActiveApiKey(apiKey)) {
        if (typeof onMissingKey === 'function') onMissingKey();
      }

      // Nạp bộ thẻ và né câu vừa thoát ngang ở vị trí deck[0] khi Resume
      if (cfg.sourceMode !== 'ai_pure') {
        const baseDeck =
          Array.isArray(savedState?.deck) && savedState.deck.length > 0
            ? [...savedState.deck]
            : Utils.shuffleArray([...(cardsRef.current || [])]);
        deckRef.current = skipTermOnceRef.current
          ? avoidImmediateTermInDeck(baseDeck, skipTermOnceRef.current)
          : baseDeck;
      } else {
        deckRef.current = [];
      }

      const { maxAmmo, loadingTime } = getAiCoreConfig();
      const coord =
        QueueEngine && typeof QueueEngine.createQueueCoordinator === 'function'
          ? QueueEngine.createQueueCoordinator(() => fetchNextQuizQuestionRef.current(), maxAmmo)
          : null;
      coordinatorRef.current = coord;

      const isOfflineFastTrack = cfg.sourceMode === 'card' && !cfg.isAiMode;

      // Trường hợp 1: Resume câu đã nạp sẵn mà trước đó CHƯA lộ đề hoặc đang làm dở
      // (KHÔNG xáo trộn lại đáp án để bảo vệ 100% clickedWrongIndices)
      if (savedState?.currentQuestionData && !savedState?._needsNextOnResume) {
        skipTermOnceRef.current = '';
        const resumedQ = prepareQuestionForDisplay(savedState.currentQuestionData, {
          isResumedActive: true
        });
        currentQuestionDataRef.current = resumedQ;
        setCurrentQuestionData(resumedQ);
        isGeneratingRef.current = false;
        setIsGenerating(false);

        if (coord && typeof coord.maintain === 'function') {
          coord
            .maintain(false, loadingTime * 1000, isOfflineFastTrack)
            .then(syncAmmoCount)
            .catch(() => {});
        }

        if (cfg.listenMode && !cfg.timerMode) {
          triggerAudio(resumedQ, { countAsPlay: false });
        }
        return;
      }

      // Trường hợp 2: Ván mới hoặc Resume sau khi câu trước đã trả lời / thoát ngang bị phạt
      isGeneratingRef.current = true;
      setIsGenerating(true);
      let firstQuestion = null;

      if (coord && typeof coord.maintain === 'function') {
        await coord.maintain(true, loadingTime * 1000, isOfflineFastTrack);
        if (cancelled) return;
        firstQuestion = coord.pop();
        syncAmmoCount();
        coord
          .maintain(false, loadingTime * 1000, isOfflineFastTrack)
          .then(syncAmmoCount)
          .catch(() => {});
      }

      if (!firstQuestion && !cancelled) {
        firstQuestion = await fetchNextQuizQuestionRef.current();
      }

      if (cancelled || !isMountedRef.current) return;

      // Xóa cờ né lượt đầu sau khi câu mới đã sẵn sàng
      skipTermOnceRef.current = '';

      // CỔNG CONSUMER DUY NHẤT: Áp Phương án A đúng 1 lần trước khi hiển thị câu đầu tiên
      const displayFirstQ = firstQuestion
        ? prepareQuestionForDisplay(firstQuestion, { isResumedActive: false })
        : null;

      currentQuestionDataRef.current = displayFirstQ;
      setCurrentQuestionData(displayFirstQ);
      isGeneratingRef.current = false;
      setIsGenerating(false);

      // Lưu snapshot ngay nếu câu đã lộ đề hoặc đã có lịch sử điểm từ trước (tránh phiên rác 0/0)
      persistLiveSnapshot();

      if (displayFirstQ && cfg.listenMode && !cfg.timerMode) {
        triggerAudio(displayFirstQ, { countAsPlay: false });
      }
    };

    const bootTimer = setTimeout(() => {
      if (!cancelled) {
        initGameSession();
      }
    }, 50);

    return () => {
      cancelled = true;
      clearTimeout(bootTimer);
      isMountedRef.current = false;
      cleanupTimers();
      stopAllAudio();
      if (coordinatorRef.current && typeof coordinatorRef.current.destroy === 'function') {
        coordinatorRef.current.destroy();
        coordinatorRef.current = null;
      }
    };
    // Chạy đúng 1 lần khi mount mỗi phiên
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================================
  // 10. AUTO-SAVE ĐỊNH KỲ, CHỐT CHẶN F5 (BEFOREUNLOAD) & 2 CỔNG THOÁT CHỦ ĐỘNG
  // ==========================================================================

  // Auto-Save định kỳ 5s (cập nhật timeLeft, chặn đẻ phiên rác 0/0 & chặn chạy sau khi thoát)
  useEffect(() => {
    if (typeof onAutoSave !== 'function') return undefined;

    const autoSaveTimer = setInterval(() => {
      if (!isMountedRef.current || hasExitedRef.current || !currentQuestionDataRef.current) return;
      persistLiveSnapshot();
    }, 5000);

    return () => clearInterval(autoSaveTimer);
  }, [onAutoSave, persistLiveSnapshot]);

  // Chốt chặn chống lách luật bằng F5 / Đóng Tab (Chỉ kích hoạt khi trình duyệt thật sự unload, 0 ảnh hưởng StrictMode)
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (hasExitedRef.current) return;
      if (!isCurrentQuestionExposed() || isCheckingRef.current) return;

      hasExitedRef.current = true;
      const { penalized, skippedTerm } = applyExitPenaltyIfNeeded('tab_close_exit');
      if (!penalized) return;

      const snapshot = buildSessionSnapshot({ penalizedOnExit: true, skippedTerm });
      if (!snapshot) return;

      // Ghi đồng bộ trực tiếp vào fc_game_sessions vì React state không kịp flush trước khi tab đóng
      try {
        const existing = Utils.safeJsonParse('fc_game_sessions', {});
        const safeMap =
          existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
        Utils.safeLocalStorageSet('fc_game_sessions', {
          ...safeMap,
          quiz: {
            type: 'quiz',
            timestamp: Date.now(),
            config: configRef.current,
            ...snapshot
          }
        });
      } catch {
        // Không chặn đóng tab
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [applyExitPenaltyIfNeeded, buildSessionSnapshot, isCurrentQuestionExposed]);

  // Cổng thoát 1: Nút Quay lại (hoặc Hủy màn Loading)
  const handleSaveAndBack = useCallback(() => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    cleanupTimers();
    stopAllAudio();

    // Nếu đang Loading (chưa có câu hỏi) -> truyền null để GameView quay về Menu & giữ nguyên phiên cũ (nếu Resume)
    /** @type {Record<string, any> | null} */
    let snapshot = null;
    if (currentQuestionDataRef.current) {
      const { penalized, skippedTerm } = applyExitPenaltyIfNeeded('early_back');
      snapshot = buildSessionSnapshot({ penalizedOnExit: penalized, skippedTerm });
    }

    if (coordinatorRef.current && typeof coordinatorRef.current.destroy === 'function') {
      coordinatorRef.current.destroy();
      coordinatorRef.current = null;
    }

    if (typeof onBack === 'function') {
      onBack(snapshot);
    }
  }, [applyExitPenaltyIfNeeded, buildSessionSnapshot, cleanupTimers, onBack, stopAllAudio]);

  // Cổng thoát 2: Nút Kết thúc -> Hiện màn hình Tổng kết (đồng nhất án phạt +1 sai kể cả câu 1)
  const handleEndGameInternal = useCallback(
    (statsOverride = undefined) => {
      if (hasExitedRef.current) return;
      hasExitedRef.current = true;
      cleanupTimers();
      stopAllAudio();

      const { penalized } = applyExitPenaltyIfNeeded('early_exit');

      if (coordinatorRef.current && typeof coordinatorRef.current.destroy === 'function') {
        coordinatorRef.current.destroy();
        coordinatorRef.current = null;
      }

      if (typeof onEndGame === 'function') {
        const hasValidOverride =
          statsOverride && typeof statsOverride === 'object' && !statsOverride.nativeEvent;
        const finalCorrect = hasValidOverride
          ? Math.max(correctCountRef.current, Number(statsOverride.correct) || 0)
          : correctCountRef.current;
        const finalWrong = penalized
          ? wrongCountRef.current
          : hasValidOverride
          ? Math.max(wrongCountRef.current, Number(statsOverride.wrong) || 0)
          : wrongCountRef.current;

        onEndGame({
          correct: finalCorrect,
          wrong: finalWrong
        });
      }
    },
    [applyExitPenaltyIfNeeded, cleanupTimers, onEndGame, stopAllAudio]
  );

  const handleStartRound = useCallback(() => {
    isRoundStartedRef.current = true;
    setIsRoundStarted(true);
    persistLiveSnapshot();
    if (configRef.current.listenMode && currentQuestionDataRef.current) {
      triggerAudio(currentQuestionDataRef.current, { countAsPlay: false });
    }
  }, [persistLiveSnapshot, triggerAudio]);

  const handleTogglePause = useCallback(() => {
    const next = !isPausedRef.current;
    isPausedRef.current = next;
    setIsPaused(next);
    if (next) {
      stopAllAudio();
      if (
        typeof onPauseRef.current === 'function' &&
        onPauseRef.current !== stopSpeakingRef.current
      ) {
        onPauseRef.current();
      }
    }
  }, [stopAllAudio]);

  // Nút Bỏ qua câu này (đồng bộ ghi đủ Sổ tay lỗi sai onLogWrong + RetryBag + Event-Driven Save)
  const handleSkip = useCallback(() => {
    if (
      hasExitedRef.current ||
      isCheckingRef.current ||
      isGeneratingRef.current ||
      isNextTransitioningRef.current ||
      isPausedRef.current ||
      aiWaitTimeRef.current > 0
    ) {
      return;
    }

    const cfg = configRef.current;
    const isAiPowered = Boolean(cfg.isAiMode || cfg.sourceMode === 'ai_pure');
    if (isAiPowered) {
      const aiCooldownSec = Math.max(1, getConfiguredUiCooldown(3));
      startAiWaitCooldown(aiCooldownSec);
    }

    const skippedTerm = currentQuestionDataRef.current
      ? getQuestionForeignSpeechText(currentQuestionDataRef.current, cfg.dataMode)
      : '';
    if (currentQuestionDataRef.current) {
      recordMistake(currentQuestionDataRef.current, ['skipped']);
    }

    const nextWrong = wrongCountRef.current + 1;
    wrongCountRef.current = nextWrong;
    setWrongCount(nextWrong);
    streakRef.current = 0;
    setStreak(0);

    // Chốt snapshot ngay trước khi nạp câu mới (phòng trường hợp F5 lúc loading AI)
    persistLiveSnapshot({ forceNeedsNext: true, skippedTerm });
    handleNext({ fromSkip: true });
  }, [handleNext, persistLiveSnapshot, recordMistake, startAiWaitCooldown]);

  // Kiểm tra câu hỏi hiện tại đã có trong Sổ tay chưa (chuẩn hóa Unicode NFC, hỗ trợ cả câu văn displaySentence)
  const isCurrentQuestionInNotebook = useMemo(() => {
    if (!Array.isArray(notebook) || !currentQuestionData?.question) return false;
    const primaryKey = normalizeKey(
      getQuestionForeignSpeechText(currentQuestionData, resolvedConfig.dataMode)
    );
    const termKey = normalizeKey(currentQuestionData.question.term);
    if (!primaryKey && !termKey) return false;
    return notebook.some((n) => {
      const nKey = normalizeKey(n?.term);
      return Boolean(nKey) && (nKey === primaryKey || nKey === termKey);
    });
  }, [currentQuestionData, notebook, resolvedConfig.dataMode]);

  // ==========================================================================
  // 11. RENDER GIAO DIỆN CHƠI (GAME PLAY SCREEN)
  // ==========================================================================
  return (
    <GamePlayScreen
      t={t}
      mainColor={mainColor}
      currentQuestionData={currentQuestionData}
      streak={streak}
      gameMode={gameMode}
      setGameMode={setGameMode}
      isAudioPlaying={isAudioPlaying}
      playSequence={() => triggerAudio(currentQuestionDataRef.current, { countAsPlay: true })}
      onBookmark={effectiveBookmarkFn}
      isInNotebook={isCurrentQuestionInNotebook}
      onPlay={effectivePlayFn}
      onPlayOption={handlePlayOption}
      selectedOptionIndex={selectedOptionIndex}
      isChecking={isChecking}
      clickedWrongIndices={clickedWrongIndices}
      hasStartedListening={hasStartedListening}
      handleAnswer={handleAnswer}
      isAiMode={isAiMode}
      showChanceToast={showChanceToast}
      isGenerating={isGenerating}
      timerMode={timerMode}
      timeLeft={timeLeft}
      totalTime={timeLimit}
      isRoundStarted={isRoundStarted}
      onStartRound={handleStartRound}
      onEndGame={handleEndGameInternal}
      onPause={handleTogglePause}
      onBack={handleSaveAndBack}
      feedbackType={feedbackType}
      isPaused={isPaused}
      correctCount={correctCount}
      wrongCount={wrongCount}
      onSkip={handleSkip}
      settings={settings}
      askMode={askMode}
      showPronun={showPronun}
      hardMode={hardMode}
      listenPlayCount={listenPlayCount}
      sourceMode={sourceMode}
      config={resolvedConfig}
      aiWaitTime={aiWaitTime}
      resultTimer={resultTimer}
      isResultPaused={isResultPaused}
      toggleResultPause={handleToggleResultPause}
      isSkipGuardActive={isSkipGuardActive}
      onNext={() => handleNext({ fromAuto: false })}
      aiAmmoCount={aiAmmoCount}
      notebook={notebook}
    />
  );
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).QuizGame = QuizGame;
  /** @type {any} */ (window).Block5_6_QuizGame = QuizGame;
}

export default QuizGame;