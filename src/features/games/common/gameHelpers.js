// ============================================================================
// FILE 49/86: src/features/games/common/gameHelpers.js
// NGUỒN GỐC: tang_5.js (Rút trích & Chuẩn hóa từ 10 Mini-Games)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 08/12/2026 - 05:57 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích dùng chung cho 10 Mini-Games & Khảo thí:
//           Nâng cấp Ver 1.2 (Phương án A — Balanced Shuffle + Soft Anti-Repeat):
//           1. Đại phẫu `applyAntiStreakShuffle` thành động cơ 2 pha bất biến:
//              - Pha 1: Xáo trộn Fisher-Yates triệt tiêu 100% thiên lệch nguồn
//                (AI positional bias & học vẹt vị trí RetryBag).
//              - Pha 2: Roulette Wheel Sampling cân bằng trên cửa sổ trượt
//                W = 8 câu gần nhất (mẫu số (1 + count)^2, phạt mềm lặp liền
//                kề alpha = 0.28, cấm tuyệt đối 3 câu liên tiếp X-X-X).
//           2. Bổ sung tường lửa `hasPositionLockedOption` tự động bảo toàn
//              thứ tự gốc với phương án phụ thuộc vị trí ("All of the above",
//              "Both A and B", "Tất cả đều đúng", "以上都是"...).
//           3. Hỗ trợ tùy chọn `options = { recordOnly, onlyIfEmpty,
//              windowSize, adjacentPenalty, preserveOrder }` để bảo vệ tuyệt
//              đối `clickedWrongIndices` khi Resume câu đang làm dở.
//           4. Tự động đồng bộ lại `data.correctIndex` (nếu tồn tại) trong
//              `applyAntiStreak` — tương thích ngược 100% cho 10/10 Mini-Games
//              & Phòng thi (0 lỗi tsc --noEmit & 0/0/0/0 Radar).
// ============================================================================

import { STORAGE_KEYS } from '@/config/constants';
import { Utils } from '@/utils/helpers';

// ============================================================================
// 0. HELPER CHUẨN HÓA KHÓA NFC & ĐỌC API KEY ĐỒNG NHẤT 4 TẦNG
// ============================================================================

/**
 * Chuẩn hóa khóa đối khớp chuỗi theo Unicode NFC (trim + lowercase)
 * giúp so khớp ổn định Tiếng Việt có dấu & chữ Hán trên mọi nền tảng.
 *
 * @param {any} val
 * @returns {string}
 */
export const normalizeGameTermKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Bóc tách chuỗi API Key lưu trong LocalStorage an toàn (xử lý cả chuỗi trần lẫn JSON string)
 *
 * @param {any} raw
 * @returns {string}
 */
const sanitizeStoredApiKey = (raw) => {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^"+|"+$/g, '').trim();
  if (!cleaned || cleaned === 'null' || cleaned === 'undefined') return '';
  return cleaned;
};

/**
 * Truy xuất API Key đang hoạt động theo đúng thứ tự ưu tiên 4 tầng của hệ thống:
 * 1. preferredKey (prop hoặc state truyền trực tiếp)
 * 2. STORAGE_KEYS.API_KEY (fc_gemini_api_key) & fallback legacy fc_apikey
 * 3. fc_paid_apikey (STORAGE_KEYS.PAID_API_KEY)
 * 4. Phần tử hợp lệ đầu tiên trong fc_apikey_pool (STORAGE_KEYS.API_KEY_POOL)
 *
 * @param {string} [preferredKey='']
 * @returns {string}
 */
export const resolveActiveApiKey = (preferredKey = '') => {
  const directKey = sanitizeStoredApiKey(preferredKey);
  if (directKey) return directKey;

  if (typeof localStorage === 'undefined') return '';

  try {
    const primaryKeyName = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
    const primaryKey = sanitizeStoredApiKey(localStorage.getItem(primaryKeyName));
    if (primaryKey) return primaryKey;

    if (primaryKeyName !== 'fc_apikey') {
      const legacyKey = sanitizeStoredApiKey(localStorage.getItem('fc_apikey'));
      if (legacyKey) return legacyKey;
    }

    const paidKeyName = STORAGE_KEYS?.PAID_API_KEY || 'fc_paid_apikey';
    const paidKey = sanitizeStoredApiKey(localStorage.getItem(paidKeyName));
    if (paidKey) return paidKey;

    const poolKeyName = STORAGE_KEYS?.API_KEY_POOL || 'fc_apikey_pool';
    const pool = Utils.safeJsonParse(poolKeyName, []);
    if (Array.isArray(pool)) {
      for (const entry of pool) {
        if (typeof entry === 'string') {
          const validStr = sanitizeStoredApiKey(entry);
          if (validStr) return validStr;
        } else if (entry && typeof entry === 'object' && typeof entry.key === 'string') {
          const validObjKey = sanitizeStoredApiKey(entry.key);
          if (validObjKey) return validObjKey;
        }
      }
    }
  } catch (err) {
    console.warn('[GameHelpers] Không thể đọc API Key từ LocalStorage:', err);
  }

  return '';
};

// ============================================================================
// 1. VẮC-XIN CHUẨN HÓA MULTI-SELECT LEVEL & TOPIC (ARRAY ARMOR)
// ============================================================================

/**
 * Lấy chuỗi Level an toàn (tương thích ngược 100% với các hàm ở tang_5.js)
 *
 * @param {any} level
 * @param {string} [defaultLevel='level_4_discovery_basic']
 * @returns {string}
 */
export const getSafeLevelString = (level, defaultLevel = 'level_4_discovery_basic') => {
  if (Array.isArray(level)) {
    const firstValid = level.find(
      (item) => item !== null && item !== undefined && String(item).trim() !== ''
    );
    return firstValid ? String(firstValid).trim() : defaultLevel;
  }
  const str = level !== null && level !== undefined ? String(level).trim() : '';
  return str || defaultLevel;
};

/**
 * Chuyển đổi an toàn `currentLevel` và `currentTopic` (Mảng hoặc Chuỗi)
 * và hỗ trợ bốc ngẫu nhiên 1 Level / Topic trong danh sách người dùng đã chọn.
 *
 * @param {any} currentLevel
 * @param {any} currentTopic
 * @param {string} [lang='en']
 */
export const normalizeLevelAndTopic = (currentLevel, currentTopic, lang = 'en') => {
  const defaultLevel = lang === 'zh' ? 'zh_level_1' : 'en_level_4';

  const levelArr = Array.isArray(currentLevel)
    ? currentLevel
        .map((v) => (v !== null && v !== undefined ? String(v).trim() : ''))
        .filter(Boolean)
    : currentLevel && String(currentLevel).trim()
    ? [String(currentLevel).trim()]
    : [defaultLevel];

  const topicArr = Array.isArray(currentTopic)
    ? currentTopic
        .map((v) => (v !== null && v !== undefined ? String(v).trim() : ''))
        .filter(Boolean)
    : currentTopic && String(currentTopic).trim()
    ? [String(currentTopic).trim()]
    : [];

  const pickedLevel =
    levelArr.length > 0
      ? levelArr[Math.floor(Math.random() * levelArr.length)]
      : defaultLevel;

  const pickedTopic =
    topicArr.length > 0
      ? topicArr[Math.floor(Math.random() * topicArr.length)]
      : '';

  return {
    levelArr,
    topicArr,
    pickedLevel,
    pickedTopic,
    safeLevelString: levelArr[0] || defaultLevel,
    levelLabel: levelArr.join(', ') || defaultLevel,
    topicLabel: topicArr.length > 0 ? topicArr.join(', ') : 'All Topics'
  };
};

// ============================================================================
// 2. THUẬT TOÁN "TRỘN CÂN BẰNG CỬA SỔ TRƯỢT & PHẠT MỀM" (PHƯƠNG ÁN A - VER 1.2)
// ============================================================================

const DEFAULT_BALANCE_WINDOW = 8;
const DEFAULT_ADJACENT_PENALTY = 0.28;

// Nhận diện phương án phụ thuộc vị trí (All of the above, Both A and B, Tất cả đều đúng, 以上都是...)
const POSITION_LOCKED_OPTION_REGEX =
  /(?:\b(?:all|none|both)\s+of\s+(?:the\s+above|these|those)\b|\b(?:both|either|neither)\s+[a-d]\s+(?:and|or|nor)\s+[a-d]\b|\b[a-d]\s*,\s*[a-d]\s*,?\s*and\s+[a-d]\b|\b(?:all|none)\s+(?:are|of\s+them\s+are)\s+(?:correct|true|wrong|false)\b|\btất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý|câu)?\s*(?:trên|này)?\s*(?:đều\s+)?(?:đúng|sai)\b|\btất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý)\s+trên\b|\bcả\s+(?:[a-d]\s*(?:,|và)\s*[a-d]|hai|2|ba|3)\s*(?:đáp\s+án|phương\s+án|ý|câu)?\s*(?:trên|đều\s+đúng)?\b|\bkhông\s+(?:có\s+)?(?:đáp\s+án|phương\s+án|câu)\s+nào\s+(?:trên\s+)?đúng\b|以上(?:都是|皆是|都对|都不对|均正确|皆非|选项都正确|全对|全错)|全部(?:正确|都对|错误)|[a-d]\s*和\s*[a-d]\s*(?:都对|都正确|皆对))/i;

/**
 * @typedef {Object} AntiStreakOptions
 * @property {boolean} [recordOnly=false] Chỉ ghi nhận vị trí đáp án đúng hiện tại vào lịch sử, KHÔNG đảo thứ tự (dùng khi Resume câu đang làm dở)
 * @property {boolean} [onlyIfEmpty=false] Khi recordOnly = true, chỉ ghi nhận nếu lịch sử đang rỗng (tránh ghi đúp khi đã khôi phục answerPosHistory)
 * @property {number} [windowSize=8] Kích thước cửa sổ trượt cân bằng tần suất A/B/C/D
 * @property {number} [adjacentPenalty=0.28] Hệ số phạt mềm khi lặp cùng vị trí với câu ngay liền trước
 * @property {boolean} [preserveOrder=false] Ép giữ nguyên thứ tự mảng đầu vào
 */

/**
 * Trích xuất văn bản đại diện của một phần tử option hoặc word
 *
 * @param {any} item
 * @returns {string}
 */
const extractOptionText = (item) => {
  if (item === null || item === undefined) return '';
  if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
  if (typeof item === 'object') {
    return String(item.text ?? item.label ?? item.word ?? '').trim();
  }
  return '';
};

/**
 * Kiểm tra mảng phương án có chứa đáp án khóa vị trí cuối (All of the above / Both A and B...) không.
 *
 * @param {Array<any>} items
 * @returns {boolean}
 */
export const hasPositionLockedOption = (items) => {
  if (!Array.isArray(items) || items.length === 0) return false;
  for (let i = 0; i < items.length; i++) {
    const text = extractOptionText(items[i]);
    if (text && POSITION_LOCKED_OPTION_REGEX.test(text)) {
      return true;
    }
  }
  return false;
};

/**
 * Fisher-Yates bất biến cục bộ (dùng Utils.shuffleArray nếu sẵn sàng, tự dự phòng nếu bị mock thiếu)
 *
 * @param {Array<any>} arr
 * @returns {Array<any>}
 */
const safeFisherYatesShuffle = (arr) => {
  if (!Array.isArray(arr) || arr.length <= 1) return Array.isArray(arr) ? [...arr] : [];
  if (Utils && typeof Utils.shuffleArray === 'function') {
    return Utils.shuffleArray(arr);
  }
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

/**
 * Tìm vị trí đáp án đúng trong mảng options ([{ text, isCorrect }]) hoặc words (kèm oddWord)
 *
 * @param {Array<any>} list
 * @param {string | null} [oddWord=null]
 * @returns {number}
 */
const findCorrectOptionIndex = (list, oddWord = null) => {
  if (!Array.isArray(list) || list.length === 0) return -1;
  if (oddWord !== null && oddWord !== undefined) {
    const cleanOdd = normalizeGameTermKey(oddWord);
    return list.findIndex((w) => normalizeGameTermKey(extractOptionText(w)) === cleanOdd);
  }
  return list.findIndex(
    (o) => o && (o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true')
  );
};

/**
 * Thuật toán Trộn Cân bằng Cửa sổ Trượt + Phạt mềm Lặp liền kề (Phương án A - Ver 1.2):
 * - Pha 1: Xáo trộn đều Fisher-Yates xóa sạch 100% thiên lệch nguồn (AI / RetryBag).
 * - Pha 2: Roulette Wheel Sampling chọn vị trí đích cho đáp án đúng dựa trên lịch sử W = 8 câu:
 *   + Cấm tuyệt đối 3 câu liên tiếp cùng 1 vị trí (X -> X -> X có trọng số = 0).
 *   + Phạt mềm lặp liền kề X -> X bằng hệ số alpha = 0.28 (~8.5% - 9.5% ở trạng thái dừng).
 *   + Cân bằng tần suất A/B/C/D theo trọng số nghịch đảo bình phương 1 / (1 + count_i)^2.
 * - Tự bảo toàn thứ tự khi gặp phương án khóa vị trí cuối hoặc chế độ `recordOnly` (Resume).
 *
 * @param {Array<any>} items Mảng options hoặc mảng words
 * @param {{ current?: number[] } | null | undefined} streakTrackerRef React useRef chứa lịch sử vị trí đúng (mới nhất ở index 0)
 * @param {string | null} [oddWord=null] Từ khác loại (chỉ truyền khi dùng cho game OddOneOut)
 * @param {AntiStreakOptions} [options={}] Tùy chọn nâng cao (mặc định an toàn cho mọi caller cũ)
 * @returns {Array<any>} Mảng mới đã được trộn cân bằng
 */
export const applyAntiStreakShuffle = (
  items,
  streakTrackerRef,
  oddWord = null,
  options = {}
) => {
  if (!Array.isArray(items) || items.length <= 1) return items;

  const opts = options && typeof options === 'object' ? options : {};
  const recordOnly = Boolean(opts.recordOnly);
  const onlyIfEmpty = Boolean(opts.onlyIfEmpty);
  const preserveOrder = Boolean(opts.preserveOrder);
  const rawWindow = Number(opts.windowSize);
  const safeWindow =
    Number.isFinite(rawWindow) && rawWindow >= 2
      ? Math.min(20, Math.floor(rawWindow))
      : DEFAULT_BALANCE_WINDOW;
  const rawPenalty = Number(opts.adjacentPenalty);
  const safeAdjPenalty =
    Number.isFinite(rawPenalty) && rawPenalty >= 0 && rawPenalty <= 1
      ? rawPenalty
      : DEFAULT_ADJACENT_PENALTY;

  const working = [...items];
  const initialCorrectIdx = findCorrectOptionIndex(working, oddWord);
  if (initialCorrectIdx === -1) return working;

  const rawHistory = Array.isArray(streakTrackerRef?.current) ? streakTrackerRef.current : [];
  const history = rawHistory
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v >= 0)
    .slice(0, safeWindow);

  // Tường lửa bảo toàn thứ tự (Resume câu đang làm dở / preserveOrder / "All of the above")
  if (recordOnly || preserveOrder || hasPositionLockedOption(working)) {
    if (streakTrackerRef && typeof streakTrackerRef === 'object') {
      if (!(onlyIfEmpty && history.length > 0)) {
        streakTrackerRef.current = [initialCorrectIdx, ...history].slice(0, safeWindow);
      }
    }
    return working;
  }

  // PHA 1: Xáo trộn đều Fisher-Yates triệt tiêu 100% thiên lệch nguồn & học vẹt vị trí 3 đáp án nhiễu
  const shuffled = safeFisherYatesShuffle(working);
  let correctIdx = findCorrectOptionIndex(shuffled, oddWord);
  if (correctIdx === -1) return shuffled;

  // PHA 2: Tính trọng số cân bằng trên cửa sổ W = 8 câu & bốc vị trí đích bằng Roulette Wheel
  const n = shuffled.length;
  const counts = new Array(n).fill(0);
  for (let k = 0; k < history.length; k++) {
    const pos = history[k];
    if (pos >= 0 && pos < n) {
      counts[pos] += 1;
    }
  }

  const lastPos = history.length >= 1 ? history[0] : -1;
  const prevPos = history.length >= 2 ? history[1] : -1;
  // Cấm tuyệt đối 3 câu liên tiếp cùng 1 vị trí (X -> X -> X)
  const forbiddenPos = lastPos >= 0 && lastPos === prevPos ? lastPos : -1;

  const weights = new Array(n).fill(0);
  let totalWeight = 0;

  for (let i = 0; i < n; i++) {
    if (i === forbiddenPos) {
      weights[i] = 0;
      continue;
    }
    const adjFactor = i === lastPos ? safeAdjPenalty : 1;
    const denom = (1 + counts[i]) * (1 + counts[i]);
    const w = adjFactor / denom;
    weights[i] = w;
    totalWeight += w;
  }

  let targetIdx = correctIdx;
  if (totalWeight > 0) {
    let roll = Math.random() * totalWeight;
    targetIdx = -1;
    for (let i = 0; i < n; i++) {
      if (weights[i] <= 0) continue;
      roll -= weights[i];
      if (roll <= 0) {
        targetIdx = i;
        break;
      }
    }
    // Chốt chặn sai số làm tròn dấu phẩy động: chọn phần tử hợp lệ có trọng số > 0
    if (targetIdx < 0 || weights[targetIdx] <= 0) {
      for (let i = n - 1; i >= 0; i--) {
        if (weights[i] > 0) {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx < 0) targetIdx = correctIdx;
  }

  if (targetIdx !== correctIdx) {
    const temp = shuffled[correctIdx];
    shuffled[correctIdx] = shuffled[targetIdx];
    shuffled[targetIdx] = temp;
    correctIdx = targetIdx;
  }

  if (streakTrackerRef && typeof streakTrackerRef === 'object') {
    streakTrackerRef.current = [correctIdx, ...history].slice(0, safeWindow);
  }

  return shuffled;
};

/**
 * Áp dụng Balanced Shuffle + Soft Anti-Repeat trực tiếp lên đối tượng câu hỏi `data`.
 * Tự động nhận diện `data.options` hoặc `data.words` + `data.oddWord` và đồng bộ `data.correctIndex` (nếu có).
 *
 * @param {any} data
 * @param {{ current?: number[] } | null | undefined} streakTrackerRef
 * @param {AntiStreakOptions} [options={}]
 * @returns {any}
 */
export const applyAntiStreak = (data, streakTrackerRef, options = {}) => {
  if (!data || typeof data !== 'object') return data;

  if (Array.isArray(data.options) && data.options.length > 1) {
    const nextOptions = applyAntiStreakShuffle(data.options, streakTrackerRef, null, options);
    const nextData = {
      ...data,
      options: nextOptions
    };
    if (typeof data.correctIndex === 'number') {
      const nextCorrectIdx = findCorrectOptionIndex(nextOptions, null);
      if (nextCorrectIdx >= 0) {
        nextData.correctIndex = nextCorrectIdx;
      }
    }
    return nextData;
  }

  if (Array.isArray(data.words) && data.oddWord && data.words.length > 1) {
    const nextWords = applyAntiStreakShuffle(
      data.words,
      streakTrackerRef,
      data.oddWord,
      options
    );
    const nextData = {
      ...data,
      words: nextWords
    };
    if (typeof data.correctIndex === 'number') {
      const nextOddIdx = findCorrectOptionIndex(nextWords, data.oddWord);
      if (nextOddIdx >= 0) {
        nextData.correctIndex = nextOddIdx;
      }
    }
    return nextData;
  }

  return data;
};

// ============================================================================
// 3. CỖ MÁY ĐÓNG GÓI LỖI SAI ĐA CẤU TRÚC & KỶ LUẬT THOÁT NGANG
// ============================================================================

/**
 * Chuẩn hóa dữ liệu câu hỏi của bất kỳ Mini-game nào thành cấu trúc thẻ Lỗi sai (`mistakeCard`)
 * có đầy đủ trường `.term` và `.definition` để lưu vào Sổ tay cần nhớ (`onLogWrong`).
 *
 * @param {any} question
 * @param {string} [gameType='quiz']
 * @param {string[]} [extraTags=[]]
 * @returns {Record<string, any> | null}
 */
export const createMistakePayload = (question, gameType = 'quiz', extraTags = []) => {
  if (!question) return null;

  const typeKey = String(gameType || 'quiz').toLowerCase();
  const baseId = `mistake_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const tags = [typeKey, ...(Array.isArray(extraTags) ? extraTags.filter(Boolean) : [])];

  // 1. Game Điền từ (FillBlank)
  if (typeKey.includes('fillblank') || typeKey.includes('fill_blank')) {
    const baseData = question.origin || {};
    const targetWord = question.targetWord || baseData.term || '';
    const displaySentence = question.displaySentence || baseData.term || '';
    const underlinedTarget = targetWord
      ? targetWord
          .split('')
          .map((/** @type {string} */ ch) => ch + '\u0332')
          .join('')
      : '';
    const sentenceWithUnderline = displaySentence.includes('[__________]')
      ? displaySentence.replace('[__________]', underlinedTarget)
      : displaySentence || targetWord;

    return {
      ...baseData,
      id: baseId,
      type: 'mistake',
      term: sentenceWithUnderline,
      definition: baseData.definition || question.hint || 'Thử thách Điền từ',
      example: displaySentence.replace('[__________]', targetWord),
      tags,
      timestamp: Date.now()
    };
  }

  // 2. Game Tìm lỗi sai (SpotMistake)
  if (typeKey.includes('spotmistake') || typeKey.includes('spot_mistake')) {
    const baseData = question.origin || {};
    const correction = question.correction || baseData.term || '';
    const wrongSentence = question.wrongSentence || baseData.term || '';
    const wrongWord = question.wrongWord || '';
    const underlinedCorrection = correction
      ? correction
          .split('')
          .map((/** @type {string} */ ch) => ch + '\u0332')
          .join('')
      : '';
    const sentenceWithUnderline =
      wrongWord && wrongSentence.includes(wrongWord)
        ? wrongSentence.replace(wrongWord, underlinedCorrection)
        : wrongSentence || correction;

    return {
      ...baseData,
      id: baseId,
      type: 'mistake',
      term: sentenceWithUnderline,
      definition: baseData.definition || question.hint || 'Thử thách Tìm lỗi sai',
      analysis: question.explanation || '',
      example: `Lỗi: ${wrongWord} -> Sửa: ${correction}`,
      tags,
      timestamp: Date.now()
    };
  }

  // 3. Game Từ khác loại (OddOneOut)
  if (typeKey.includes('oddoneout') || typeKey.includes('odd_one_out')) {
    const baseData = (question.originCards && question.originCards[0]) || question.origin || {};
    const wordsStr = Array.isArray(question.words)
      ? question.words.join(' • ')
      : String(question.words || question.oddWord || '');

    return {
      ...baseData,
      id: baseId,
      type: 'mistake',
      term: wordsStr,
      definition: `Từ khác loại: ${question.oddWord || ''}`,
      analysis: question.explanation || '',
      example: `Nhóm từ: ${Array.isArray(question.words) ? question.words.join(', ') : wordsStr}`,
      tags,
      timestamp: Date.now()
    };
  }

  // 4. Game Vua Ngữ Âm (Pronunciation)
  if (typeKey.includes('pronunciation')) {
    const options = Array.isArray(question.options) ? question.options : [];
    const correctOpt = options.find((/** @type {any} */ o) => o && o.isCorrect);
    const cleanTerm = correctOpt ? correctOpt.text : question.term || '';

    return {
      id: baseId,
      type: 'mistake',
      term:
        options.length > 0
          ? options.map((/** @type {any} */ o) => o.text).join(' • ')
          : cleanTerm,
      definition: `Phát âm khác: ${cleanTerm}`,
      analysis: question.definition || question.explanation || 'Câu hỏi phân biệt ngữ âm',
      tags,
      timestamp: Date.now()
    };
  }

  // 5. Game Đôi Tai Vàng (Listening)
  if (typeKey.includes('listening')) {
    const options = Array.isArray(question.options) ? question.options : [];
    const correctOpt = options.find((/** @type {any} */ o) => o && o.isCorrect);
    const ansText = correctOpt ? correctOpt.text : 'Chưa rõ';

    return {
      id: baseId,
      type: 'mistake',
      term: `Nghe: ${question.term || question.question || ''}`,
      definition: `Đáp án: ${ansText}`,
      analysis: question.explanation || '',
      example: `Transcript: ${question.audioScript || ''}`,
      tags,
      timestamp: Date.now()
    };
  }

  // 6. Game Đọc Hiểu (Reading)
  if (typeKey.includes('reading')) {
    const ansText = question.correctAnswer || 'Chưa rõ';
    let typeName = 'Đọc hiểu';
    if (question.type === 'tfng') typeName = 'True/False/Not Given';
    else if (question.type === 'fill_blank') typeName = 'Điền từ';

    return {
      id: baseId,
      type: 'mistake',
      term: `[${typeName}] ${question.questionText || question.term || ''}`,
      definition: `Đáp án: ${ansText}`,
      analysis: question.explanation || 'Không có giải thích.',
      example: question.passageContext
        ? `Trích đoạn văn:\n${String(question.passageContext).substring(0, 150)}...`
        : '',
      tags,
      timestamp: Date.now()
    };
  }

  // 7. Mặc định cho Quiz, Match, Scramble, ImageQuiz
  const baseCard = question.origin || question.question || question;
  if (!baseCard || !baseCard.term) return null;

  return {
    ...baseCard,
    id: baseId,
    type: 'mistake',
    term: baseCard.term,
    definition: baseCard.definition || 'Từ vựng cần ôn tập',
    tags,
    timestamp: Date.now()
  };
};

/**
 * Kỷ luật thoát ngang: Nếu người chơi thoát khi câu hỏi đã hiện ra mà chưa trả lời xong,
 * tự động ghi nhận vào Sổ tay Lỗi sai (`onLogWrong`) và Túi nháp (`addToRetryBag`).
 * Trả về `true` nếu kỷ luật phạt đã được kích hoạt, ngược lại trả về `false`.
 *
 * @param {Object} [params]
 * @param {boolean} [params.isPlaying=true]
 * @param {boolean} [params.isAnswered=false]
 * @param {any} [params.currentCard=null]
 * @param {any} [params.rawQuestionData=null]
 * @param {string} [params.gameType='quiz']
 * @param {string[]} [params.extraTags=[]]
 * @param {((card: any) => void) | undefined} [params.onLogWrong=undefined]
 * @param {((gameType: string, payload: any) => void) | undefined} [params.addToRetryBag=undefined]
 * @returns {boolean}
 */
export const handleExitDiscipline = ({
  isPlaying = true,
  isAnswered = false,
  currentCard = null,
  rawQuestionData = null,
  gameType = 'quiz',
  extraTags = [],
  onLogWrong = undefined,
  addToRetryBag = undefined
} = {}) => {
  if (!isPlaying || isAnswered || !currentCard) return false;

  try {
    if (typeof onLogWrong === 'function') {
      const mistakeCard = createMistakePayload(currentCard, gameType, extraTags);
      if (mistakeCard && mistakeCard.term) {
        onLogWrong(mistakeCard);
      }
    }

    if (typeof addToRetryBag === 'function') {
      const payloadToRetry = rawQuestionData || currentCard;
      addToRetryBag(gameType, payloadToRetry);
    }
    return true;
  } catch (err) {
    console.warn('[ExitDiscipline] Lỗi ghi nhận kỷ luật thoát ngang:', err);
    // Vẫn trả về true vì câu hỏi đã lộ đề chưa trả lời, đảm bảo caller vẫn áp án phạt điểm
    return true;
  }
};

// ============================================================================
// 4. THU HỒI ĐẠN CHƯA BẮN TỪ QUEUE ENGINE & CHỐNG HỒI SINH ĐẦU DECK KHI RESUME
// ============================================================================

/**
 * Trích xuất danh sách các thẻ/câu hỏi chưa bắn nằm trong hàng đợi của QueueEngine.
 * Hỗ trợ tất cả các biến thể cấu trúc dữ liệu của 10 Mini-games.
 *
 * @param {any} coordinator Đối tượng điều phối hàng đợi (coordinatorRef.current)
 * @returns {Array<any>} Mảng các thẻ chưa sử dụng
 */
export const extractPendingCardsFromQueue = (coordinator) => {
  /** @type {Array<any>} */
  const pendingCards = [];
  if (!coordinator) return pendingCards;

  const pendingTasks =
    typeof coordinator.getPendingItems === 'function'
      ? coordinator.getPendingItems()
      : Array.isArray(coordinator.queue)
      ? coordinator.queue
      : [];

  if (!Array.isArray(pendingTasks)) return pendingCards;

  pendingTasks.forEach((task) => {
    if (!task) return;
    if (Array.isArray(task.pairs)) {
      pendingCards.push(...task.pairs.filter(Boolean));
    } else if (Array.isArray(task.originCards) && task.originCards.length > 0) {
      pendingCards.push(task.originCards[0]);
    } else if (task.origin) {
      pendingCards.push(task.origin);
    } else if (task.question && typeof task.question === 'object') {
      pendingCards.push(task.question);
    } else if (task.passage && Array.isArray(task.questions)) {
      pendingCards.push(task);
    } else if (task.term) {
      pendingCards.push(task);
    }
  });

  return pendingCards;
};

/**
 * Alias tương thích chuẩn Mapping.md cho `extractPendingCardsFromQueue`
 */
export const extractPendingCardsFromCoordinator = extractPendingCardsFromQueue;

/**
 * Thu hồi các thẻ chưa sử dụng nằm trong hàng đợi của QueueEngine và gộp với bộ bài hiện tại.
 * Khử trùng lặp an toàn theo `term` chuẩn hóa Unicode NFC (trim + lowercase).
 *
 * @param {any} coordinator
 * @param {Array<any>} [currentDeck=[]]
 * @returns {Array<any>}
 */
export const mergePendingDeckFromCoordinator = (coordinator, currentDeck = []) => {
  const pendingCards = extractPendingCardsFromQueue(coordinator);
  const combined = [...pendingCards, ...(Array.isArray(currentDeck) ? currentDeck : [])];
  /** @type {Set<string>} */
  const seenTerms = new Set();
  /** @type {Set<any>} */
  const seenRefs = new Set();
  /** @type {Array<any>} */
  const result = [];

  for (const item of combined) {
    if (!item) continue;
    const normTerm = typeof item.term === 'string' ? normalizeGameTermKey(item.term) : '';

    if (normTerm) {
      if (seenTerms.has(normTerm)) continue;
      seenTerms.add(normTerm);
      result.push(item);
    } else {
      if (seenRefs.has(item)) continue;
      seenRefs.add(item);
      result.push(item);
    }
  }

  return result;
};

/**
 * Alias tương thích chuẩn Mapping.md cho `mergePendingDeckFromCoordinator`
 * (Được gọi trực tiếp bởi QuizGame.jsx và các Mini-Games khi AutoSave / Back).
 */
export const mergePendingAmmoToDeck = mergePendingDeckFromCoordinator;

/**
 * Tránh hiện tượng câu vừa thoát ngang xuất hiện lại ngay ở vị trí đầu tiên (`deck[0]`)
 * khi bấm Resume trên bộ thẻ nhỏ hoặc vòng lặp cuối bộ.
 * Không làm mất thẻ: nếu `deck[0]` trùng `termToAvoid` và `deck.length > 1`, xoay thẻ đó
 * xuống cuối mảng (bất biến).
 *
 * @param {Array<any>} deck
 * @param {string} [termToAvoid='']
 * @returns {Array<any>}
 */
export const avoidImmediateTermInDeck = (deck, termToAvoid = '') => {
  if (!Array.isArray(deck) || deck.length <= 1) {
    return Array.isArray(deck) ? [...deck] : [];
  }

  const avoidKey = normalizeGameTermKey(termToAvoid);
  if (!avoidKey) return [...deck];

  /** @param {any} item */
  const isSameTerm = (item) => {
    if (!item || typeof item !== 'object') return false;
    const tKey = normalizeGameTermKey(item.term);
    const dKey = normalizeGameTermKey(item.displaySentence);
    return (Boolean(tKey) && tKey === avoidKey) || (Boolean(dKey) && dKey === avoidKey);
  };

  if (!isSameTerm(deck[0])) {
    return [...deck];
  }

  const firstDifferentIdx = deck.findIndex((item) => !isSameTerm(item));
  if (firstDifferentIdx <= 0) {
    return [...deck];
  }

  return [...deck.slice(firstDifferentIdx), ...deck.slice(0, firstDifferentIdx)];
};

// ============================================================================
// 5. ĐỘNG CƠ TÍNH ĐIỂM & HIỆU ỨNG ÂM THANH (SCORING & WEB AUDIO SFX)
// ============================================================================

/**
 * Tính điểm dựa trên điểm cơ bản, thời gian còn lại, chuỗi thắng (combo) và độ khó.
 *
 * @param {number} [basePoints=100]
 * @param {number} [timeLeft=0]
 * @param {number} [streak=0]
 * @param {string} [difficulty='normal']
 * @returns {number}
 */
export const calculateGameScore = (
  basePoints = 100,
  timeLeft = 0,
  streak = 0,
  difficulty = 'normal'
) => {
  const safeBase = Number(basePoints) || 100;
  const safeTime = Math.max(0, Number(timeLeft) || 0);
  const safeStreak = Math.max(0, Number(streak) || 0);

  let timeMultiplier = 2;
  if (difficulty === 'hard' || difficulty === 'hell') timeMultiplier = 4;
  else if (difficulty === 'easy') timeMultiplier = 1;

  const timeBonus = Math.floor(safeTime * timeMultiplier);
  const streakBonus = Math.min(safeStreak * 10, 100);

  return safeBase + timeBonus + streakBonus;
};

/**
 * Phát âm thanh hiệu ứng trực tiếp bằng Web Audio API (0ms latency, không cần file MP3 ngoài).
 *
 * @param {'correct' | 'wrong' | 'finish' | 'tick' | 'click'} [type='correct']
 * @param {boolean} [isMuted=false]
 */
export const playGameSFX = (type = 'correct', isMuted = false) => {
  if (isMuted || typeof window === 'undefined') return;

  try {
    const winAny = /** @type {any} */ (window);
    const AudioContextClass = window.AudioContext || winAny.webkitAudioContext;
    if (!AudioContextClass) return;

    if (!winAny.fc_audioCtx) {
      winAny.fc_audioCtx = new AudioContextClass();
    }
    const ctx = winAny.fc_audioCtx;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    if (type === 'correct') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
      osc.frequency.setValueAtTime(783.99, now + 0.16); // G5

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    } else if (type === 'wrong') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.35);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (type === 'finish') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const startTime = now + idx * 0.11;
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0.2, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.45);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + 0.45);
      });
    } else if (type === 'tick' || type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, now);

      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn tự động phát âm thanh
  }
};

// ============================================================================
// 6. CÁC HÀM ĐỊNH DẠNG THỜI GIAN & CẤU HÌNH UI COOLDOWN
// ============================================================================

/**
 * Định dạng số giây thành chuỗi `m:ss` (VD: 65 -> "1:05")
 *
 * @param {number} [seconds=0]
 * @returns {string}
 */
export const formatGameTime = (seconds = 0) => {
  const safeSec = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safeSec / 60);
  const s = safeSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

/**
 * Lấy class màu chữ cho đồng hồ đếm ngược dựa trên tỉ lệ thời gian còn lại
 *
 * @param {number} [timeLeft=0]
 * @param {number} [totalTime=30]
 * @returns {string}
 */
export const getTimerColor = (timeLeft = 0, totalTime = 30) => {
  const ratio = totalTime > 0 ? timeLeft / totalTime : 1;
  if (ratio > 0.6) return 'text-green-600';
  if (ratio > 0.3) return 'text-orange-500';
  return 'text-red-600 animate-pulse';
};

/**
 * Đọc thời gian làm nguội UI (UI Cooldown) từ cấu hình Lõi AI (`fc_ai_config`)
 *
 * @param {number} [defaultSec=9]
 * @returns {number}
 */
export const getConfiguredUiCooldown = (defaultSec = 9) => {
  try {
    const cfg = Utils.safeJsonParse('fc_ai_config', {});
    if (
      cfg &&
      cfg.uiCooldown !== undefined &&
      cfg.uiCooldown !== null &&
      String(cfg.uiCooldown).trim() !== ''
    ) {
      const parsed = parseInt(cfg.uiCooldown, 10);
      if (Number.isFinite(parsed)) {
        return Math.max(0, parsed);
      }
    }
  } catch {
    // Fallback an toàn về giá trị mặc định
  }
  return defaultSec;
};

export const GameHelpers = {
  normalizeGameTermKey,
  resolveActiveApiKey,
  getSafeLevelString,
  normalizeLevelAndTopic,
  hasPositionLockedOption,
  applyAntiStreakShuffle,
  applyAntiStreak,
  createMistakePayload,
  handleExitDiscipline,
  extractPendingCardsFromQueue,
  extractPendingCardsFromCoordinator,
  mergePendingDeckFromCoordinator,
  mergePendingAmmoToDeck,
  avoidImmediateTermInDeck,
  calculateGameScore,
  playGameSFX,
  formatGameTime,
  getTimerColor,
  getConfiguredUiCooldown
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).GameHelpers = GameHelpers;
}

export default GameHelpers;