// ============================================================================
// FILE 64a/144: src/features/games/oddoneout/oddOneOutUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/OddOneOut) — Đợt 4C-2 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 14:34 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích Pure JS chuyên biệt cho trò chơi Tìm Từ Khác Loại
//           (Odd One Out — 0 React, 0 DOM, 0 vòng lặp DAG, 0 export default):
//           1. Khai báo @typedef tường minh (`OddOneOutQuestion`,
//              `ResolvedOddOneOutConfig`) đảm bảo 0 lỗi tsc / checkJs.
//           2. Chuẩn hóa ngôn ngữ EN/ZH, khóa Unicode NFC, cộng token an toàn
//              (`Utils.safeLocalStorageSet`, 0 Radar R05), chuẩn hóa câu hỏi
//              đồng bộ `correctIndex` tương thích Phương án A (`applyAntiStreak`),
//              lọc deck sạch & cứu hộ khẩn cấp song ngữ EN/ZH.
//           3. Vá Phát hiện #9 (đóng gói `buildOddOneOutRetryPayload` có `term`
//              top-level dùng chung cho cả sai/hết giờ/Back/beforeunload),
//              chuẩn hóa `buildOddOneOutMistakeCard` & `buildOddOneOutHarvestPayload`
//              đủ 12 cột Excel cho `harvestSafe`.
//           4. Hợp nhất cấu hình `resolveOddOneOutConfig` theo Array Armor
//              (`normalizeLevelAndTopic` đủ 3 tham số — Phát hiện #15), vá
//              Soft-Lock `wrong_retry` (giữ `'success' | 'failed'` khớp
//              `OddOneOutUI.jsx`) & khiên `resolveFinalStatsOverride` chống
//              `SyntheticEvent`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   words: string[],
 *   oddWord: string,
 *   explanation: string,
 *   originCards: Array<Record<string, any>>,
 *   isAiGenerated: boolean,
 *   _isRescued: boolean,
 *   correctIndex: number,
 *   [key: string]: any
 * }} OddOneOutQuestion
 *
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   dataMode: 'vocab' | 'sentence',
 *   level: any,
 *   topic: any,
 *   canonicalLevel: string,
 *   safeLevelString: string,
 *   safeTopicStr: string
 * }} ResolvedOddOneOutConfig
 */

// ============================================================================
// 1. HÀM TIỆN ÍCH THUẦN: NGÔN NGỮ · KHÓA NFC · CỘNG TOKEN AN TOÀN
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học (`'en' | 'zh'`, xóa sổ nhánh `'vi'`).
 *
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
export const toSafeLang = (rawLang) => {
  return String(rawLang || '').toLowerCase().trim() === 'zh' ? 'zh' : 'en';
};

/**
 * Chuẩn hóa chuỗi khóa từ vựng / từ khác loại theo Unicode NFC (bỏ dấu gạch chân \u0332).
 *
 * @param {any} raw
 * @returns {string}
 */
export const normalizeOddWordKey = (raw) => {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\u0332/g, '').trim().toLowerCase();
  return typeof cleaned.normalize === 'function'
    ? cleaned.normalize('NFC')
    : cleaned;
};

/**
 * Cộng dồn tổng token tiêu thụ an toàn qua `Utils.safeLocalStorageSet`
 * (0 Radar R05, chống NaN, hỗ trợ truyền số hoặc object `{ totalTokenCount }`).
 *
 * @param {any} deltaOrUsage
 */
export const safeAddTotalTokens = (deltaOrUsage) => {
  const used =
    deltaOrUsage && typeof deltaOrUsage === 'object'
      ? Number(deltaOrUsage.totalTokenCount)
      : Number(deltaOrUsage);
  if (!Number.isFinite(used) || used <= 0) return;

  let prev = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('fc_total_tokens');
      const parsed = parseInt(String(raw || '0'), 10);
      if (Number.isFinite(parsed) && parsed >= 0) prev = parsed;
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }

  if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
    Utils.safeLocalStorageSet('fc_total_tokens', String(prev + Math.floor(used)));
  }
};

// ============================================================================
// 2. CHUẨN HÓA CÂU HỎI · LỌC DECK SẠCH · THU HỒI HÀNG ĐỢI · CỨU HỘ KHẨN CẤP
// ============================================================================

/**
 * Kiểm tra & chuẩn hóa cấu trúc câu hỏi OddOneOut:
 * - Bảo toàn bất biến, vá lệch hoa/thường cho `oddWord`.
 * - Đồng bộ `correctIndex` tương thích Phương án A (`applyAntiStreak`).
 *
 * @param {any} rawData
 * @returns {OddOneOutQuestion | null}
 */
export const normalizeOddOneOutQuestion = (rawData) => {
  if (!rawData || typeof rawData !== 'object') return null;

  const rawWords = Array.isArray(rawData.words)
    ? rawData.words
    : Array.isArray(rawData.options)
      ? rawData.options
      : [];

  /** @type {string[]} */
  const cleanWords = rawWords
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        return String(item.term || item.word || item.text || '').trim();
      }
      return '';
    })
    .filter(Boolean);

  if (cleanWords.length < 2) return null;

  const rawOdd = String(
    rawData.oddWord || rawData.odd_word || rawData.answer || ''
  ).trim();
  const oddNorm = normalizeOddWordKey(rawOdd);

  let matchedOddWord = '';
  if (oddNorm) {
    const found = cleanWords.find((w) => normalizeOddWordKey(w) === oddNorm);
    if (found) matchedOddWord = found;
  }

  // Fallback an toàn nếu AI trả oddWord lệch chính tả nhẹ hoặc chỉ số đáp án
  if (!matchedOddWord) {
    const idxNum = Number(rawData.oddIndex ?? rawData.correctIndex);
    if (
      Number.isInteger(idxNum) &&
      idxNum >= 0 &&
      idxNum < cleanWords.length
    ) {
      matchedOddWord = cleanWords[idxNum];
    } else if (rawOdd) {
      matchedOddWord = rawOdd;
      if (cleanWords.length < 4) {
        cleanWords.push(rawOdd);
      } else {
        cleanWords[cleanWords.length - 1] = rawOdd;
      }
    } else {
      matchedOddWord = cleanWords[cleanWords.length - 1];
    }
  }

  const resolvedCorrectIdx = cleanWords.findIndex(
    (w) => normalizeOddWordKey(w) === normalizeOddWordKey(matchedOddWord)
  );
  const isRescued = Boolean(rawData._isRescued || rawData.origin?._isRescued);
  const isAiGenerated = !isRescued && Boolean(rawData.isAiGenerated);

  return {
    ...rawData,
    words: cleanWords,
    oddWord: matchedOddWord,
    explanation: String(
      rawData.explanation || rawData.hint || rawData.reason || ''
    ).trim(),
    originCards: Array.isArray(rawData.originCards) ? rawData.originCards : [],
    isAiGenerated,
    _isRescued: isRescued,
    correctIndex: resolvedCorrectIdx >= 0 ? resolvedCorrectIdx : cleanWords.length - 1
  };
};

/**
 * Lọc bộ thẻ đầu vào thành danh sách thẻ gốc sạch, khử trùng NFC
 * (loại bỏ câu hỏi đã chế biến `Array.isArray(c.words)` chống ô nhiễm deck Resume).
 *
 * @param {any} rawList
 * @returns {Array<Record<string, any>>}
 */
export const sanitizeOddCardDeck = (rawList) => {
  if (!Array.isArray(rawList)) return [];
  /** @type {Array<Record<string, any>>} */
  const result = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (let i = 0; i < rawList.length; i += 1) {
    const c = rawList[i];
    if (
      !c ||
      typeof c !== 'object' ||
      typeof c.term !== 'string' ||
      c.term.trim() === '' ||
      Array.isArray(c.words)
    ) {
      continue;
    }
    const key = normalizeOddWordKey(c.term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({ ...c, term: c.term.trim() });
  }

  return result;
};

/**
 * Trích xuất danh sách thẻ gốc sạch từ hàng đợi đang nạp của `QueueCoordinator`
 * để không trộn câu hỏi đã chế biến vào deck thẻ gốc khi Auto-Save / Resume.
 *
 * @param {any} coordinator
 * @returns {Array<Record<string, any>>}
 */
export const extractCleanBaseCardsFromQueue = (coordinator) => {
  if (!coordinator) return [];

  /** @type {any[]} */
  let pendingItems = [];
  if (typeof coordinator.getPendingItems === 'function') {
    const items = coordinator.getPendingItems();
    if (Array.isArray(items)) pendingItems = items;
  } else if (Array.isArray(coordinator.queue)) {
    pendingItems = coordinator.queue;
  }

  if (pendingItems.length === 0) return [];

  /** @type {Array<Record<string, any>>} */
  const cleanCards = [];
  /** @type {Set<string>} */
  const seenTerms = new Set();

  for (let i = 0; i < pendingItems.length; i += 1) {
    const item = pendingItems[i];
    if (!item || typeof item !== 'object') continue;

    const candidate =
      (Array.isArray(item.originCards) && item.originCards[0]) ||
      (item.origin && typeof item.origin === 'object' ? item.origin : null) ||
      (typeof item.term === 'string' && !Array.isArray(item.words) ? item : null);

    if (
      candidate &&
      typeof candidate.term === 'string' &&
      candidate.term.trim() !== ''
    ) {
      const key = normalizeOddWordKey(candidate.term);
      if (key && !seenTerms.has(key)) {
        seenTerms.add(key);
        cleanCards.push({ ...candidate, term: candidate.term.trim() });
      }
    }
  }

  return cleanCards;
};

/**
 * Xây dựng dữ liệu dự phòng tuyệt đối song ngữ EN/ZH (cam kết 0% trắng màn hình).
 *
 * @param {'en' | 'zh'} safeLang
 * @returns {OddOneOutQuestion}
 */
export const createHardEmergencyOddQuestion = (safeLang) => {
  if (safeLang === 'zh') {
    return {
      words: ['苹果', '香蕉', '橙子', '小猫'],
      oddWord: '小猫',
      explanation: '小猫 (con mèo) là động vật, 3 từ còn lại đều là trái cây.',
      originCards: [],
      isAiGenerated: false,
      _isRescued: true,
      correctIndex: 3
    };
  }
  return {
    words: ['apple', 'banana', 'orange', 'cat'],
    oddWord: 'cat',
    explanation: 'Cat (con mèo) là động vật, 3 từ còn lại đều là trái cây.',
    originCards: [],
    isAiGenerated: false,
    _isRescued: true,
    correctIndex: 3
  };
};

// ============================================================================
// 3. ĐÓNG GÓI TÚI NHÁP · SỔ LỖI SAI · THU HOẠCH AI 12 CỘT · CẤU HÌNH · KHIÊN
// ============================================================================

/**
 * Đóng gói payload chuẩn cho Túi Nháp (`globalRetryBag`) có đủ trường `term` top-level
 * (Vá Phát hiện #9: thống nhất khóa Push/Remove cho cả sai, hết giờ, Back và beforeunload).
 *
 * @param {OddOneOutQuestion | Record<string, any> | null | undefined} questionData
 * @returns {Record<string, any> | null}
 */
export const buildOddOneOutRetryPayload = (questionData) => {
  if (!questionData || typeof questionData !== 'object') return null;
  const primaryTerm = String(
    questionData.oddWord ||
      (Array.isArray(questionData.words)
        ? questionData.words.join(' • ')
        : questionData.term || '')
  ).trim();
  if (!primaryTerm) return null;

  return {
    ...questionData,
    term: primaryTerm
  };
};

/**
 * Đóng gói đối tượng mục tiêu sạch để ghi Sổ tay Lỗi sai qua `createMistakePayload('oddoneout')`.
 * Bảo toàn đủ `words`, `oddWord`, `explanation`, `originCards` và `term`.
 *
 * @param {OddOneOutQuestion | Record<string, any> | null | undefined} question
 * @returns {Record<string, any> | null}
 */
export const buildOddOneOutMistakeCard = (question) => {
  if (!question || typeof question !== 'object') return null;
  const wordsArr = Array.isArray(question.words)
    ? question.words.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const oddWordStr = String(question.oddWord || '').trim();
  if (wordsArr.length === 0 && !oddWordStr) return null;

  const originCards = Array.isArray(question.originCards)
    ? question.originCards
    : [];
  const baseOrigin = originCards[0] || question.origin || null;

  return {
    words: wordsArr,
    oddWord: oddWordStr,
    explanation: String(question.explanation || '').trim(),
    originCards,
    origin: baseOrigin,
    term: wordsArr.length > 0 ? wordsArr.join(' • ') : oddWordStr,
    definition: 'Từ khác loại: ' + oddWordStr
  };
};

/**
 * Đóng gói payload thu hoạch AI đủ 12 cột Excel cho `useMiniGameSession.harvestSafe`.
 *
 * @param {OddOneOutQuestion} normalizedQuestion
 * @param {{ safeLang: 'en' | 'zh', safeLevelStr: string, safeTopicStr: string }} meta
 * @returns {Record<string, any>}
 */
export const buildOddOneOutHarvestPayload = (normalizedQuestion, meta) => {
  const canonicalLevel = toCanonicalHarvestLevelKey(
    meta.safeLevelStr,
    meta.safeLang
  );
  const origin =
    (Array.isArray(normalizedQuestion.originCards) &&
      normalizedQuestion.originCards[0]) ||
    {};
  const wordsJoined = Array.isArray(normalizedQuestion.words)
    ? normalizedQuestion.words.join(' • ')
    : String(normalizedQuestion.oddWord || '');

  return {
    term: String(normalizedQuestion.oddWord || '').trim(),
    pronunciation: String(origin.pronunciation || '').trim(),
    definition: String(
      normalizedQuestion.explanation || origin.definition || ''
    ).trim(),
    analysis: String(
      normalizedQuestion.explanation || origin.analysis || ''
    ).trim(),
    sinoViet: String(origin.sinoViet || '').trim(),
    example: wordsJoined,
    image: String(origin.image || '').trim(),
    partOfSpeech: 'OddOneOut',
    topic: String(meta.safeTopicStr || origin.topic || 'General').trim(),
    grammar_type: Array.isArray(origin.grammar_type)
      ? origin.grammar_type
      : ['Odd One Out'],
    level: canonicalLevel,
    language: meta.safeLang,
    // Giữ các trường legacy tương thích ngược với bộ chuyển đổi Excel cũ
    displaySentence: wordsJoined,
    targetWord: String(normalizedQuestion.oddWord || '').trim(),
    hint: String(normalizedQuestion.explanation || '').trim()
  };
};

/**
 * Hợp nhất & chuẩn hóa cấu hình OddOneOut theo thứ tự ưu tiên
 * `savedState.config` -> `config` -> props, áp dụng Array Armor qua
 * `normalizeLevelAndTopic(..., safeLang)` (Phát hiện #15).
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   isAiMode?: boolean,
 *   safeLang: 'en' | 'zh'
 * }} params
 * @returns {ResolvedOddOneOutConfig}
 */
export const resolveOddOneOutConfig = ({
  savedState = null,
  config = null,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode = 'vocab',
  isAiMode = false,
  safeLang
}) => {
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object'
      ? savedState.config
      : {};
  const incomingCfg = config && typeof config === 'object' ? config : {};

  const rawSource = resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'card';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSource === 'ai_pure' ? 'ai_pure' : 'card';

  const effectiveAiMode =
    sourceMode === 'ai_pure' ||
    Boolean(
      resumeCfg.isAiMode ??
        resumeCfg.aiMode ??
        incomingCfg.isAiMode ??
        incomingCfg.aiMode ??
        isAiMode
    );

  const timerMode = Boolean(
    resumeCfg.timerMode ?? incomingCfg.timerMode ?? false
  );

  const parsedLimit = Number(
    resumeCfg.timeLimit ?? incomingCfg.timeLimit ?? 15
  );
  const timeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 5 ? parsedLimit : 15;

  const rawDataMode =
    resumeCfg.dataMode ?? incomingCfg.dataMode ?? dataMode ?? 'vocab';
  /** @type {'vocab' | 'sentence'} */
  const resolvedDataMode = rawDataMode === 'sentence' ? 'sentence' : 'vocab';

  const resolvedLevel =
    resumeCfg.level !== undefined &&
    resumeCfg.level !== null &&
    resumeCfg.level !== ''
      ? resumeCfg.level
      : incomingCfg.level !== undefined &&
          incomingCfg.level !== null &&
          incomingCfg.level !== ''
        ? incomingCfg.level
        : currentLevel || (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4');

  const resolvedTopic =
    resumeCfg.topic !== undefined && resumeCfg.topic !== null
      ? resumeCfg.topic
      : incomingCfg.topic !== undefined && incomingCfg.topic !== null
        ? incomingCfg.topic
        : currentTopic || '';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    resolvedLevel,
    resolvedTopic,
    safeLang
  );
  const canonicalLevel = toCanonicalHarvestLevelKey(
    pickedLevel || safeLevelString,
    safeLang
  );

  return {
    sourceMode,
    isAiMode: effectiveAiMode,
    aiMode: effectiveAiMode,
    timerMode,
    timeLimit,
    dataMode: resolvedDataMode,
    level: resolvedLevel,
    topic: resolvedTopic,
    canonicalLevel,
    safeLevelString: pickedLevel || safeLevelString,
    safeTopicStr: String(pickedTopic || '').trim()
  };
};

/**
 * Làm sạch trạng thái chuyển tiếp `'wrong_retry'` khi lưu/khôi phục phiên
 * (vá dứt điểm Soft-Lock đóng băng nút chọn sau Resume; giữ nguyên `'success' | 'failed'`
 * khớp 100% hợp đồng hiển thị của `OddOneOutUI.jsx`).
 *
 * @param {any} status
 * @returns {string}
 */
export const sanitizeOddOneOutStatusForSave = (status) => {
  if (status === 'wrong_retry') return 'idle';
  if (status === 'success' || status === 'failed') return status;
  return 'idle';
};

/**
 * Bảo vệ điểm tổng kết khỏi bẫy `SyntheticEvent` (khi `onClick={handleEndGameInternal}`
 * truyền MouseEvent thay vì đối tượng stats override).
 *
 * @param {any} customStats
 * @param {{ correct: number, wrong: number, time: number }} fallbackStats
 * @returns {{ correct: number, wrong: number, time: number }}
 */
export const resolveFinalStatsOverride = (customStats, fallbackStats) => {
  const safeFallback = {
    correct: Math.max(0, Number(fallbackStats?.correct) || 0),
    wrong: Math.max(0, Number(fallbackStats?.wrong) || 0),
    time: Math.max(0, Number(fallbackStats?.time) || 0)
  };

  if (
    !customStats ||
    typeof customStats !== 'object' ||
    'nativeEvent' in customStats ||
    typeof customStats.preventDefault === 'function'
  ) {
    return safeFallback;
  }

  const hasStatField =
    customStats.correct !== undefined ||
    customStats.wrong !== undefined ||
    customStats.time !== undefined;
  if (!hasStatField) {
    return safeFallback;
  }

  return {
    correct: Math.max(
      0,
      Number(customStats.correct ?? safeFallback.correct) || 0
    ),
    wrong: Math.max(0, Number(customStats.wrong ?? safeFallback.wrong) || 0),
    time: Math.max(0, Number(customStats.time ?? safeFallback.time) || 0)
  };
};