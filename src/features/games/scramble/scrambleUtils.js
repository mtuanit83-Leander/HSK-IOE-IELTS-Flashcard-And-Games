// ============================================================================
// FILE 56a/132: src/features/games/scramble/scrambleUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-1 (Sóng 4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:20 (GMT+7)
// NHIỆM VỤ: Mô-đun Pure JS (0 React, 0 DOM, 0 vòng lặp DAG) cho trò chơi
//           Ghép Câu (Scramble Game):
//           1. Định nghĩa @typedef tường minh cho ScrambleGameState,
//              ScrambleChunk, ScrambleTaskData & ResolvedScrambleConfig
//              (sạch 0 lỗi tsc / checkJs khi spread state).
//           2. Chuẩn hóa cấu hình qua normalizeLevelAndTopic(level, topic, lang),
//              bảng màu viền kéo thả tĩnh SCRAMBLE_RING_CLASS & lọc SyntheticEvent
//              tại resolveFinalStatsOverride chống xóa trắng điểm về 0/0/0.
//           3. Tách mảnh từ/chữ đồng nhất EN/ZH, chuẩn hóa payload câu đố,
//              xáo trộn chunks, lọc sạch thẻ gốc deck (chặn _isRescued),
//              cứu hộ tĩnh song ngữ & đóng gói 12 cột chuẩn AI Harvest.
//           4. Vá Soft-Lock đóng băng vĩnh viễn khi Resume thông qua
//              sanitizeScrambleStateForSave (tự hồi phục trạng thái nháy sai
//              isCorrect === false && attempts < 3 về isCorrect: null).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { readAiCoreConfig } from '../../../utils/aiRuntimeUtils.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {Object} ScrambleChunk
 * @property {string} id
 * @property {string} text
 * @property {boolean} [isPunct]
 */

/**
 * @typedef {Object} ScrambleTaskData
 * @property {Record<string, any>} origin
 * @property {string[]} parts
 * @property {boolean} isAiGenerated
 * @property {boolean} _isRescued
 */

/**
 * @typedef {Object} ScrambleGameState
 * @property {Record<string, any> | null} origin
 * @property {ScrambleChunk[]} chunks
 * @property {ScrambleChunk[]} userAnswer
 * @property {boolean | null} isCorrect
 * @property {number} attempts
 * @property {boolean} isAiGenerated
 * @property {boolean} _isRescued
 */

/**
 * @typedef {Object} ResolvedScrambleConfig
 * @property {'card' | 'ai_pure'} sourceMode
 * @property {'tap' | 'type' | 'voice'} inputMethod
 * @property {boolean} hardMode
 * @property {boolean} aiMode
 * @property {boolean} autoReadAnswer
 * @property {boolean} suddenDeath
 * @property {boolean} timerMode
 * @property {number} timeLimit
 * @property {'vocab' | 'sentence'} dataMode
 * @property {'en' | 'zh'} lang
 * @property {any} level
 * @property {any} topic
 * @property {string} safeLevelStr
 * @property {string} safeTopicStr
 */

/**
 * Bảng màu viền kéo thả tĩnh chống Tailwind JIT purge.
 * @type {Record<string, string>}
 */
export const SCRAMBLE_RING_CLASS = {
  orange: 'ring-orange-400',
  sky: 'ring-sky-400',
  red: 'ring-red-400',
  indigo: 'ring-indigo-400',
  emerald: 'ring-emerald-400',
  purple: 'ring-purple-400',
  pink: 'ring-pink-400',
  cyan: 'ring-cyan-400',
  blue: 'ring-blue-400',
  slate: 'ring-slate-400'
};

/**
 * Đọc an toàn một khóa chuỗi từ localStorage.
 *
 * @param {string} key
 * @param {string} [fallback='']
 * @returns {string}
 */
const safeStorageRead = (key, fallback = '') => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const val = window.localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Đọc cấu hình Scramble đã lưu từ localStorage an toàn.
 *
 * @returns {Record<string, any>}
 */
const readStoredScrambleConfig = () => {
  const raw =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse('fc_scramble_config', {})
      : {};
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
};

/**
 * Tạo đối tượng ScrambleGameState khởi tạo chuẩn (kiểu tường minh sạch checkJs).
 *
 * @returns {ScrambleGameState}
 */
export const createInitialScrambleGameState = () => ({
  origin: null,
  chunks: [],
  userAnswer: [],
  isCorrect: null,
  attempts: 0,
  isAiGenerated: false,
  _isRescued: false
});

/**
 * Chuẩn hóa khóa đối khớp thẻ theo Unicode NFC + bỏ dấu gạch chân kết hợp + lowercase.
 *
 * @param {any} text
 * @returns {string}
 */
export const normalizeTermKey = (text) => {
  if (typeof text !== 'string') return '';
  const cleaned = text.replace(/\u0332/g, '').trim().toLowerCase();
  return typeof cleaned.normalize === 'function' ? cleaned.normalize('NFC') : cleaned;
};

/**
 * Cộng dồn Token tiêu thụ an toàn qua Utils.safeLocalStorageSet (chống NaN & Radar R05).
 *
 * @param {any} tokenUsage
 */
export const safeAddTotalTokens = (tokenUsage) => {
  const used =
    typeof tokenUsage === 'number'
      ? tokenUsage
      : Number(tokenUsage?.totalTokenCount);
  if (!Number.isFinite(used) || used <= 0) return;

  const prevRaw = parseInt(safeStorageRead('fc_total_tokens', '0'), 10);
  const prevSafe = Number.isFinite(prevRaw) && prevRaw > 0 ? prevRaw : 0;
  const nextTotal = prevSafe + Math.floor(used);

  if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
    Utils.safeLocalStorageSet('fc_total_tokens', String(nextTotal));
  }
};

/**
 * Đọc timeout gọi AI động từ cấu hình Lõi AI (`fc_ai_config`, mặc định 22000ms).
 *
 * @returns {number}
 */
export const getScrambleAiTimeoutMs = () => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.max(5000, Math.min(60000, Math.round(loadingTime * 1000)));
};

/**
 * Hợp nhất cấu hình Scramble ưu tiên `config` truyền từ GameView trước `fc_scramble_config`,
 * đồng thời chuẩn hóa Level & Topic bằng `normalizeLevelAndTopic(..., safeLang)`.
 *
 * @param {Object} [params={}]
 * @param {Record<string, any> | undefined} [params.config]
 * @param {string} [params.lang='en']
 * @param {boolean | undefined} [params.timerMode]
 * @param {number | undefined} [params.timeLimit]
 * @param {string | undefined} [params.initialDifficulty]
 * @param {any} [params.level]
 * @param {any} [params.currentLevel]
 * @param {any} [params.currentTopic]
 * @param {string | undefined} [params.dataMode]
 * @returns {ResolvedScrambleConfig}
 */
export const resolveScrambleConfig = ({
  config = undefined,
  lang = 'en',
  timerMode = undefined,
  timeLimit = undefined,
  initialDifficulty = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode = undefined
} = {}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const savedCfg = readStoredScrambleConfig();
  const incoming = config && typeof config === 'object' ? config : {};

  /** @type {'card' | 'ai_pure'} */
  const sourceMode =
    incoming.sourceMode === 'ai_pure' || incoming.sourceMode === 'card'
      ? incoming.sourceMode
      : savedCfg.sourceMode === 'ai_pure'
        ? 'ai_pure'
        : 'card';

  const rawMethod = incoming.inputMethod || savedCfg.inputMethod || 'tap';
  /** @type {'tap' | 'type' | 'voice'} */
  const inputMethod =
    sourceMode === 'ai_pure'
      ? 'tap'
      : rawMethod === 'type' || rawMethod === 'voice'
        ? rawMethod
        : 'tap';

  const hardMode =
    incoming.hardMode !== undefined
      ? Boolean(incoming.hardMode)
      : initialDifficulty === 'hard'
        ? true
        : Boolean(savedCfg.hardMode);

  const aiMode =
    sourceMode === 'card' && hardMode && inputMethod === 'tap'
      ? incoming.aiMode !== undefined
        ? Boolean(incoming.aiMode)
        : Boolean(savedCfg.aiMode)
      : false;

  const autoReadAnswer =
    incoming.autoReadAnswer !== undefined
      ? Boolean(incoming.autoReadAnswer)
      : Boolean(savedCfg.autoReadAnswer);

  const suddenDeath =
    incoming.suddenDeath !== undefined
      ? Boolean(incoming.suddenDeath)
      : Boolean(savedCfg.suddenDeath);

  const resolvedTimerMode =
    incoming.timerMode !== undefined
      ? Boolean(incoming.timerMode)
      : timerMode !== undefined
        ? Boolean(timerMode)
        : Boolean(savedCfg.timerMode);

  const parsedLimit = Number(
    incoming.timeLimit ?? timeLimit ?? savedCfg.timeLimit ?? 60
  );
  const resolvedTimeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 10 ? parsedLimit : 60;

  /** @type {'vocab' | 'sentence'} */
  const resolvedDataMode =
    incoming.dataMode === 'sentence' || dataMode === 'sentence'
      ? 'sentence'
      : 'vocab';

  const rawLevel =
    incoming.level !== undefined
      ? incoming.level
      : level !== undefined
        ? level
        : currentLevel;
  const rawTopic =
    incoming.topic !== undefined ? incoming.topic : currentTopic || '';

  const normalizedMeta = normalizeLevelAndTopic(rawLevel, rawTopic, safeLang);
  const safeLevelStr = normalizedMeta.safeLevelString;
  const safeTopicStr = normalizedMeta.topicArr.join(', ');

  return {
    sourceMode,
    inputMethod,
    hardMode,
    aiMode,
    autoReadAnswer,
    suddenDeath,
    timerMode: resolvedTimerMode,
    timeLimit: resolvedTimeLimit,
    dataMode: resolvedDataMode,
    lang: safeLang,
    level: rawLevel,
    topic: rawTopic,
    safeLevelStr,
    safeTopicStr
  };
};

/**
 * Lọc an toàn tham số `overrideStats` cho `handleEndGameInternal`:
 * Chặn triệt để React SyntheticEvent (khi nút UI truyền `onClick={onEndGame}`)
 * để không bao giờ xóa trắng điểm số về 0/0/0.
 *
 * @param {any} overrideStats
 * @param {{ correct?: number, wrong?: number, time?: number }} [fallbackStats={}]
 * @returns {{ correct: number, wrong: number, time: number }}
 */
export const resolveFinalStatsOverride = (overrideStats, fallbackStats = {}) => {
  const isPlainStats =
    Boolean(overrideStats) &&
    typeof overrideStats === 'object' &&
    !Array.isArray(overrideStats) &&
    !('nativeEvent' in overrideStats) &&
    !('currentTarget' in overrideStats);

  const src = isPlainStats ? overrideStats : {};
  const fb = fallbackStats && typeof fallbackStats === 'object' ? fallbackStats : {};

  const correctVal = Number(src.correct ?? fb.correct ?? 0);
  const wrongVal = Number(src.wrong ?? fb.wrong ?? 0);
  const timeVal = Number(src.time ?? fb.time ?? 0);

  return {
    correct: Number.isFinite(correctVal) && correctVal >= 0 ? correctVal : 0,
    wrong: Number.isFinite(wrongVal) && wrongVal >= 0 ? wrongVal : 0,
    time: Number.isFinite(timeVal) && timeVal >= 0 ? timeVal : 0
  };
};

/**
 * Quyết định đồng nhất tách theo TỪ hay theo CHỮ CÁI:
 * - Tiếng Trung ('zh'): luôn tách từng chữ Hán (false).
 * - Tiếng Anh ('en'): tách theo TỪ (true) khi dataMode === 'sentence' HOẶC có khoảng trắng;
 *   chỉ tách theo chữ cái khi là từ đơn 1 từ.
 *
 * @param {string} term
 * @param {'en' | 'zh'} activeLang
 * @param {string} mode
 * @returns {boolean}
 */
export const isWordLevelSplit = (term, activeLang, mode) => {
  if (activeLang === 'zh') return false;
  if (mode === 'sentence') return true;
  const trimmed = String(term || '').trim();
  return /\s+/.test(trimmed);
};

/**
 * Làm sạch danh sách mảnh từ/chữ cái (gỡ dấu câu ở 2 đầu, chuyển lowercase với EN).
 *
 * @param {any[]} textArr
 * @param {'en' | 'zh'} activeLang
 * @returns {string[]}
 */
export const cleanPartsArray = (textArr, activeLang) => {
  const isChinese = activeLang === 'zh';
  return (Array.isArray(textArr) ? textArr : [])
    .map((p) => {
      let cleaned = String(p ?? '').replace(
        /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,
        ''
      );
      if (!isChinese) cleaned = cleaned.toLowerCase();
      return cleaned;
    })
    .filter((p) => p.trim() !== '');
};

/**
 * Tách câu/từ gốc thành mảng mảnh sạch theo đúng luật ngôn ngữ EN/ZH.
 *
 * @param {string} term
 * @param {'en' | 'zh'} activeLang
 * @param {string} mode
 * @returns {string[]}
 */
export const splitTermIntoParts = (term, activeLang, mode) => {
  const trimmed = String(term || '').trim();
  if (!trimmed) return [];
  if (activeLang === 'zh') {
    return cleanPartsArray(Array.from(trimmed), 'zh');
  }
  const rawArr = isWordLevelSplit(trimmed, activeLang, mode)
    ? trimmed.split(/\s+/)
    : trimmed.split('');
  return cleanPartsArray(rawArr, 'en');
};

/**
 * Chuẩn hóa đối tượng câu đố Ghép Câu (đảm bảo luôn có origin & parts hợp lệ).
 *
 * @param {any} rawTask
 * @param {'en' | 'zh'} activeLang
 * @param {string} mode
 * @param {string} method
 * @returns {ScrambleTaskData | null}
 */
export const normalizeScrambleTask = (rawTask, activeLang, mode, method) => {
  if (!rawTask || typeof rawTask !== 'object') return null;

  const rawOrigin =
    rawTask.origin && typeof rawTask.origin === 'object'
      ? rawTask.origin
      : rawTask.term
        ? rawTask
        : null;
  const cleanTerm = String(rawOrigin?.term || '').trim();
  if (!cleanTerm) return null;

  const cleanDef = String(
    rawOrigin?.definition || rawTask.definition || rawTask.hint || ''
  ).trim();

  let parts = Array.isArray(rawTask.parts)
    ? cleanPartsArray(rawTask.parts, activeLang)
    : [];
  if (method === 'tap' && parts.length === 0) {
    parts = splitTermIntoParts(cleanTerm, activeLang, mode);
  }

  const isRescued = Boolean(rawTask._isRescued || rawOrigin?._isRescued);
  return {
    origin: {
      ...rawOrigin,
      term: cleanTerm,
      definition: cleanDef || 'Bấm Giải thích để xem phân tích chi tiết'
    },
    parts,
    isAiGenerated: Boolean(rawTask.isAiGenerated) && !isRescued,
    _isRescued: isRescued
  };
};

/**
 * Chuyển mảng parts thành danh sách thẻ chunk đã xáo trộn có id duy nhất.
 *
 * @param {string[]} parts
 * @param {number} roundSeq
 * @returns {ScrambleChunk[]}
 */
export const buildShuffledChunks = (parts, roundSeq) => {
  const safeParts = Array.isArray(parts) ? parts : [];
  const mapped = safeParts.map((text, idx) => ({
    id:
      'chunk-' +
      String(roundSeq) +
      '-' +
      String(idx) +
      '-' +
      String(Date.now()),
    text: String(text)
  }));
  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(mapped)
    : mapped;
};

/**
 * Lọc danh sách thẻ gốc sạch (bỏ thẻ cứu hộ `_isRescued`, khử trùng theo NFC)
 * để chống ô nhiễm deck khi Auto-Save / Resume.
 *
 * @param {any} rawDeck
 * @returns {Array<Record<string, any>>}
 */
export const sanitizeScrambleDeck = (rawDeck) => {
  if (!Array.isArray(rawDeck)) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Array<Record<string, any>>} */
  const cleanList = [];

  for (let i = 0; i < rawDeck.length; i += 1) {
    const item = rawDeck[i];
    if (!item || typeof item !== 'object') continue;
    const candidate =
      item.origin && typeof item.origin === 'object' ? item.origin : item;
    if (candidate._isRescued || item._isRescued) continue;
    const term = String(candidate.term || '').trim();
    if (!term) continue;
    const norm = normalizeTermKey(term);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    cleanList.push({ ...candidate, term });
  }
  return cleanList;
};

/**
 * Trích xuất riêng thẻ gốc sạch còn tồn trong QueueCoordinator để hoàn trả vào deck.
 *
 * @param {any} coordinator
 * @returns {Array<Record<string, any>>}
 */
export const extractCleanBaseCardsFromQueue = (coordinator) => {
  if (!coordinator) return [];
  const rawItems =
    typeof coordinator.getPendingItems === 'function'
      ? coordinator.getPendingItems()
      : Array.isArray(coordinator.queue)
        ? coordinator.queue
        : [];
  return sanitizeScrambleDeck(rawItems);
};

/**
 * Làm sạch trạng thái Scramble trước khi lưu hoặc lúc khôi phục (Self-Healing Resume):
 * Vá triệt để bẫy Soft-Lock đóng băng vĩnh viễn khi người chơi thoát/F5 trong cửa sổ
 * 1200ms nháy sai (`isCorrect === false && attempts < 3`).
 *
 * @param {any} rawState
 * @param {'tap' | 'type' | 'voice' | string} [inputMethod='tap']
 * @returns {ScrambleGameState}
 */
export const sanitizeScrambleStateForSave = (rawState, inputMethod = 'tap') => {
  if (!rawState || typeof rawState !== 'object') {
    return createInitialScrambleGameState();
  }

  const attempts = Math.max(0, Number(rawState.attempts) || 0);
  const baseChunks = Array.isArray(rawState.chunks)
    ? rawState.chunks.map((c) => (c && typeof c === 'object' ? { ...c } : c)).filter(Boolean)
    : [];
  const baseAnswer = Array.isArray(rawState.userAnswer)
    ? rawState.userAnswer
        .map((c) => (c && typeof c === 'object' ? { ...c } : c))
        .filter(Boolean)
    : [];

  /** @type {ScrambleGameState} */
  const cloned = {
    origin:
      rawState.origin && typeof rawState.origin === 'object'
        ? { ...rawState.origin }
        : null,
    chunks: baseChunks,
    userAnswer: baseAnswer,
    isCorrect:
      rawState.isCorrect === true
        ? true
        : rawState.isCorrect === false
          ? false
          : null,
    attempts,
    isAiGenerated: Boolean(rawState.isAiGenerated),
    _isRescued: Boolean(rawState._isRescued)
  };

  // Trạng thái chuyển tiếp nháy sai chưa hết 3 lượt -> hồi phục ngay về trạng thái sẵn sàng trả lời
  if (cloned.isCorrect === false && cloned.attempts < 3) {
    if (inputMethod === 'tap') {
      const combined = [
        ...cloned.chunks,
        ...cloned.userAnswer.filter((c) => !c.isPunct)
      ];
      cloned.chunks =
        Utils && typeof Utils.shuffleArray === 'function'
          ? Utils.shuffleArray(combined)
          : combined;
      cloned.userAnswer = [];
    }
    cloned.isCorrect = null;
  }

  return cloned;
};

/**
 * Tạo dữ liệu cứu hộ tĩnh an toàn theo đúng ngôn ngữ EN/ZH (0% trắng màn hình).
 *
 * @param {'en' | 'zh'} activeLang
 * @param {string} levelStr
 * @param {string} difficulty
 * @param {string} inputMethod
 * @param {string} mode
 * @returns {ScrambleTaskData}
 */
export const buildEmergencyScrambleFallback = (
  activeLang,
  levelStr,
  difficulty,
  inputMethod,
  mode
) => {
  const fromEngine =
    FallbackDataEngine &&
    typeof FallbackDataEngine.getGameReadyFallback === 'function'
      ? FallbackDataEngine.getGameReadyFallback('scramble', activeLang, levelStr, {
          difficulty,
          inputMethod,
          dataMode: mode
        })
      : null;

  const normalized = normalizeScrambleTask(
    fromEngine,
    activeLang,
    mode,
    inputMethod
  );
  if (normalized) {
    return { ...normalized, isAiGenerated: false, _isRescued: true };
  }

  const fallbackOrigin =
    activeLang === 'zh'
      ? {
          term: '我喜欢学习汉语',
          definition: 'Tôi thích học tiếng Hán',
          _isRescued: true
        }
      : {
          term: 'Learning languages is very fun',
          definition: 'Học ngôn ngữ rất thú vị',
          _isRescued: true
        };

  return {
    origin: fallbackOrigin,
    parts:
      inputMethod === 'tap'
        ? splitTermIntoParts(fallbackOrigin.term, activeLang, mode)
        : [],
    isAiGenerated: false,
    _isRescued: true
  };
};

/**
 * Đóng gói đầy đủ 12 cột chuẩn `Mapping.md` cho Kho Thu Hoạch AI (`harvestSafe`).
 *
 * @param {ScrambleTaskData} normalized
 * @param {string} canonicalLevel
 * @param {'en' | 'zh'} safeLang
 * @param {'vocab' | 'sentence' | string} dataMode
 * @param {string} safeTopicStr
 * @returns {Record<string, any>}
 */
export const buildScrambleHarvestPayload = (
  normalized,
  canonicalLevel,
  safeLang,
  dataMode,
  safeTopicStr
) => {
  const origin = normalized?.origin || {};
  const cleanTerm = String(origin.term || '').trim();
  const cleanDef = String(origin.definition || '').trim();

  return {
    term: cleanTerm,
    pronunciation: String(origin.pronunciation || ''),
    definition: cleanDef,
    analysis: String(origin.analysis || ''),
    sinoViet: String(origin.sinoViet || ''),
    example: String(origin.example || cleanTerm),
    image: String(origin.image || ''),
    partOfSpeech:
      String(origin.partOfSpeech || '').trim() ||
      (dataMode === 'sentence' ? 'Sentence' : 'Vocab'),
    topic: String(origin.topic || safeTopicStr || '').trim(),
    grammar_type: Array.isArray(origin.grammar_type)
      ? origin.grammar_type
      : origin.grammar_type
        ? [String(origin.grammar_type)]
        : [],
    level: canonicalLevel,
    language: safeLang,
    displaySentence: cleanTerm,
    targetWord: cleanTerm,
    hint: cleanDef,
    gameType: 'scramble'
  };
};