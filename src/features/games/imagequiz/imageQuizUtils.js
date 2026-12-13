// ============================================================================
// FILE 66a/132: src/features/games/imagequiz/imageQuizUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/ImageQuiz) — Đợt 4C-1 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:16 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích Pure JS chuyên biệt cho trò chơi Đoán Hình Ảnh
//           (Image Quiz — 0 React, 0 DOM, 0 vòng lặp DAG, 0 export default):
//           1. Khai báo @typedef tường minh (`ImageQuizOption`,
//              `ImageQuizQuestion`, `ResolvedImageQuizConfig`) đảm bảo 0 lỗi
//              tsc / checkJs.
//           2. Bảo toàn 100% luồng ảnh sạch & lọc thẻ trực quan Ver 1.1:
//              `hasValidImageUrl`, `buildCleanOptionImageUrl`, `filterVisualCards`,
//              `normalizeImageQuizQuestion`, `extractCleanBaseCardsFromQueue`,
//              `mergeCleanDecks` và nâng cấp phao dự phòng song ngữ EN/ZH
//              (`getDefaultVisualFallbackCards`, `buildHardFallbackQuestion`).
//           3. Hợp nhất cấu hình `resolveImageQuizConfig` qua
//              `normalizeLevelAndTopic(..., safeLang)` (Array Armor, đọc đúng
//              `{ pickedLevel, pickedTopic, safeLevelString }`), đóng gói thu
//              hoạch AI đủ 12 cột chuẩn `harvestSafe`.
//           4. Bổ sung khiên vá Soft-Lock `wrong_retry` (`sanitizeImageQuizStatusForSave`,
//              bảo toàn `'wrong'` khớp `ImageQuizUI.jsx`) và khiên chống
//              `SyntheticEvent` (`resolveFinalStatsOverride`).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   text: string,
 *   image: string,
 *   imageKeyword: string,
 *   isCorrect: boolean
 * }} ImageQuizOption
 *
 * @typedef {{
 *   term: string,
 *   definition: string,
 *   pronunciation?: string,
 *   options: ImageQuizOption[],
 *   origin: Record<string, any> | null,
 *   isAiGenerated: boolean,
 *   _isRescued: boolean,
 *   correctIndex?: number
 * }} ImageQuizQuestion
 *
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   askMode: string,
 *   level: any,
 *   topic: any,
 *   safeLevelString: string,
 *   safeTopicStr: string
 * }} ResolvedImageQuizConfig
 */

// ============================================================================
// 1. HẰNG SỐ NỘI BỘ & KHO DỰ PHÒNG TRỰC QUAN SONG NGỮ (EN & ZH)
// ============================================================================

const POS_BLACKLIST_REGEX =
  /(giới từ|liên từ|phó từ|trợ từ|đại từ|lượng từ|preposition|conjunction|adverb|particle|pronoun|measure word|介词|连词|副词|助词|代词|量词)/i;

const VIET_OR_CJK_REGEX = /[\u00C0-\u1EF9\u3400-\u9FFF\uF900-\uFAFF]/;

const EN_DEFAULT_FALLBACK_CARDS = [
  {
    term: 'Apple',
    definition: 'Quả táo',
    image_keyword: 'red apple fruit'
  },
  {
    term: 'Banana',
    definition: 'Quả chuối',
    image_keyword: 'yellow banana fruit'
  },
  {
    term: 'Cat',
    definition: 'Con mèo',
    image_keyword: 'cute cat animal'
  },
  {
    term: 'Dog',
    definition: 'Con chó',
    image_keyword: 'friendly dog animal'
  }
];

const ZH_DEFAULT_FALLBACK_CARDS = [
  {
    term: '苹果',
    pronunciation: 'píngguǒ',
    definition: 'Quả táo',
    image_keyword: 'red apple fruit'
  },
  {
    term: '香蕉',
    pronunciation: 'xiāngjiāo',
    definition: 'Quả chuối',
    image_keyword: 'yellow banana fruit'
  },
  {
    term: '猫',
    pronunciation: 'māo',
    definition: 'Con mèo',
    image_keyword: 'cute cat animal'
  },
  {
    term: '狗',
    pronunciation: 'gǒu',
    definition: 'Con chó',
    image_keyword: 'friendly dog animal'
  }
];

// ============================================================================
// 2. HÀM TIỆN ÍCH THUẦN: NGÔN NGỮ · KHÓA NFC · TOKEN · ẢNH SẠCH · LỌC THẺ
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
 * Chuẩn hóa chuỗi khóa từ vựng theo Unicode NFC để đối khớp chính xác.
 *
 * @param {any} raw
 * @returns {string}
 */
export const normalizeImageQuizKey = (raw) => {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\u0332/g, '').trim().toLowerCase();
  return typeof cleaned.normalize === 'function'
    ? cleaned.normalize('NFC')
    : cleaned;
};

/**
 * Cộng dồn tổng token tiêu thụ an toàn qua `Utils.safeLocalStorageSet`
 * (0 Radar R05, chống NaN, chấp nhận số hoặc object `{ totalTokenCount }`).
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

/**
 * Lấy danh sách 4 thẻ dự phòng trực quan song ngữ EN/ZH (luôn mang `image_keyword`
 * tiếng Anh để bảo đảm URL ảnh sạch 100%).
 *
 * @param {'en' | 'zh'} safeLang
 * @returns {Array<Record<string, any>>}
 */
export const getDefaultVisualFallbackCards = (safeLang) => {
  const source =
    safeLang === 'zh' ? ZH_DEFAULT_FALLBACK_CARDS : EN_DEFAULT_FALLBACK_CARDS;
  return source.map((item) => ({ ...item }));
};

/**
 * Kiểm tra xem URL ảnh có hợp lệ hay không.
 *
 * @param {any} url
 * @returns {boolean}
 */
export const hasValidImageUrl = (url) => {
  if (typeof url !== 'string' || !url.trim()) return false;
  if (Utils && typeof Utils.isValidImageUrl === 'function') {
    return Utils.isValidImageUrl(url.trim());
  }
  return /^(https?:\/\/|data:image\/)/i.test(url.trim());
};

/**
 * Giải mã URL ảnh sạch nhất quán cho 1 thẻ/đáp án:
 * 1. URL ảnh có sẵn hợp lệ.
 * 2. `image_keyword` / `imageKeyword` qua `Utils.buildSmartImageUrl`.
 * 3. Từ tiếng Anh trực quan (không chứa TV/CJK) qua `Utils.buildSmartImageUrl`.
 * 4. `Utils.resolveSmartImageUrl` & chốt dự phòng Bing illustration.
 *
 * @param {Record<string, any> | null | undefined} item
 * @param {'en' | 'zh'} safeLang
 * @returns {string}
 */
export const buildCleanOptionImageUrl = (item, safeLang) => {
  if (!item || typeof item !== 'object') return '';

  if (hasValidImageUrl(item.image)) {
    return String(item.image).trim();
  }

  const rawKeyword = String(
    item.image_keyword || item.imageKeyword || ''
  ).trim();
  if (rawKeyword && Utils && typeof Utils.buildSmartImageUrl === 'function') {
    const builtFromKw = Utils.buildSmartImageUrl(rawKeyword);
    if (builtFromKw) return builtFromKw;
  }

  const candidateTerm = String(item.term || item.text || '').trim();
  if (candidateTerm) {
    if (
      (safeLang === 'en' || !VIET_OR_CJK_REGEX.test(candidateTerm)) &&
      Utils &&
      typeof Utils.buildSmartImageUrl === 'function'
    ) {
      const built = Utils.buildSmartImageUrl(candidateTerm);
      if (built) return built;
    }

    if (Utils && typeof Utils.resolveSmartImageUrl === 'function') {
      const resolved = Utils.resolveSmartImageUrl(item);
      if (resolved) return resolved;
    }

    return (
      'https://tse4.mm.bing.net/th?q=' +
      encodeURIComponent(candidateTerm + ' illustration clipart') +
      '&w=400&h=300&c=7&rs=1&p=0'
    );
  }

  return '';
};

/**
 * Lọc danh sách thẻ trực quan hợp lệ cho Image Quiz (chặn hư từ trừu tượng
 * không có ảnh hay từ khóa hình ảnh).
 *
 * @param {any} sourceCards
 * @returns {Array<Record<string, any>>}
 */
export const filterVisualCards = (sourceCards) => {
  if (!Array.isArray(sourceCards)) return [];
  /** @type {Array<Record<string, any>>} */
  const result = [];

  for (let i = 0; i < sourceCards.length; i += 1) {
    const c = sourceCards[i];
    if (!c || typeof c !== 'object') continue;
    if (typeof c.term !== 'string' || !c.term.trim()) continue;

    const hasVisualHint =
      hasValidImageUrl(c.image) ||
      (typeof c.image_keyword === 'string' && c.image_keyword.trim() !== '') ||
      (typeof c.imageKeyword === 'string' && c.imageKeyword.trim() !== '');

    if (hasVisualHint) {
      result.push(c);
      continue;
    }

    if (c.partOfSpeech && POS_BLACKLIST_REGEX.test(String(c.partOfSpeech))) {
      continue;
    }

    result.push(c);
  }

  return result;
};

// ============================================================================
// 3. CHUẨN HÓA CÂU HỎI · THU HỒI DECK SẠCH · CỨU HỘ · CẤU HÌNH · KHIÊN
// ============================================================================

/**
 * Chuẩn hóa đối tượng câu hỏi Image Quiz:
 * - Chống spread string nếu `raw.question` là chuỗi.
 * - Đảm bảo luôn có 2..4 `options` hợp lệ có URL ảnh sạch và đúng 1 `isCorrect: true`.
 * - Đồng bộ `correctIndex` tương thích Phương án A (`applyAntiStreak`).
 *
 * @param {any} raw
 * @param {Record<string, any> | null} fallbackOrigin
 * @param {'en' | 'zh'} safeLang
 * @returns {ImageQuizQuestion | null}
 */
export const normalizeImageQuizQuestion = (raw, fallbackOrigin, safeLang) => {
  if (!raw || typeof raw !== 'object') return null;

  const qObj =
    raw.question &&
    typeof raw.question === 'object' &&
    !Array.isArray(raw.question)
      ? raw.question
      : null;

  const resolvedTerm = String(
    raw.term ||
      qObj?.term ||
      (typeof raw.question === 'string' ? raw.question : '') ||
      fallbackOrigin?.term ||
      ''
  ).trim();

  if (!resolvedTerm) return null;

  const resolvedDef = String(
    raw.definition ||
      qObj?.definition ||
      raw.meaning ||
      raw.hint ||
      fallbackOrigin?.definition ||
      ''
  ).trim();

  const resolvedPronun = String(
    raw.pronunciation ||
      qObj?.pronunciation ||
      fallbackOrigin?.pronunciation ||
      ''
  ).trim();

  const rawOptions = Array.isArray(raw.options)
    ? raw.options
    : Array.isArray(qObj?.options)
      ? qObj.options
      : [];

  if (rawOptions.length < 2) return null;

  /** @type {ImageQuizOption[]} */
  const normalizedOptions = [];

  for (let idx = 0; idx < rawOptions.length; idx += 1) {
    const opt = rawOptions[idx];
    if (typeof opt === 'string') {
      const cleanStr = opt.trim();
      normalizedOptions.push({
        text: cleanStr || 'Option ' + String(idx + 1),
        image: buildCleanOptionImageUrl({ term: cleanStr }, safeLang),
        imageKeyword: '',
        isCorrect: false
      });
      continue;
    }

    if (!opt || typeof opt !== 'object') continue;

    const optText = String(
      opt.text ||
        opt.label ||
        opt.term ||
        opt.imageKeyword ||
        opt.image_keyword ||
        ''
    ).trim();
    const optKw = String(opt.imageKeyword || opt.image_keyword || '').trim();
    const isCorrectFlag =
      opt.isCorrect === true ||
      String(opt.isCorrect).toLowerCase() === 'true';

    const imgUrl = buildCleanOptionImageUrl(
      {
        image: opt.image,
        image_keyword: optKw,
        term: opt.term || optKw || optText
      },
      safeLang
    );

    normalizedOptions.push({
      text: optText || optKw || 'Option ' + String(idx + 1),
      imageKeyword: optKw,
      image: imgUrl,
      isCorrect: isCorrectFlag
    });
  }

  const slicedOptions = normalizedOptions.slice(0, 4);
  if (slicedOptions.length < 2) return null;

  // Bảo đảm có đúng 1 đáp án isCorrect: true
  let correctIdx = slicedOptions.findIndex((o) => o.isCorrect);
  if (correctIdx < 0) {
    const matchIdx = slicedOptions.findIndex(
      (o) =>
        normalizeImageQuizKey(o.text) === normalizeImageQuizKey(resolvedTerm) ||
        (Boolean(resolvedDef) &&
          normalizeImageQuizKey(o.text) === normalizeImageQuizKey(resolvedDef))
    );
    correctIdx = matchIdx >= 0 ? matchIdx : 0;
  }

  for (let i = 0; i < slicedOptions.length; i += 1) {
    slicedOptions[i] = { ...slicedOptions[i], isCorrect: i === correctIdx };
  }

  const isRescued = Boolean(raw._isRescued || raw.origin?._isRescued);
  const isAiGenerated = !isRescued && Boolean(raw.isAiGenerated);

  return {
    term: resolvedTerm,
    definition: resolvedDef,
    pronunciation: resolvedPronun,
    options: slicedOptions,
    origin: raw.origin || fallbackOrigin || null,
    isAiGenerated,
    _isRescued: isRescued,
    correctIndex: correctIdx
  };
};

/**
 * Trích xuất danh sách thẻ gốc sạch từ hàng đợi đang nạp của QueueCoordinator
 * (chống ô nhiễm deck thẻ gốc khi Auto-Save / Resume).
 *
 * @param {any} coordinator
 * @param {boolean} isPureMode
 * @returns {Array<Record<string, any>>}
 */
export const extractCleanBaseCardsFromQueue = (coordinator, isPureMode) => {
  if (isPureMode || !coordinator) return [];

  /** @type {any[]} */
  let rawItems = [];
  if (typeof coordinator.getPendingItems === 'function') {
    const items = coordinator.getPendingItems();
    if (Array.isArray(items)) rawItems = items;
  } else if (Array.isArray(coordinator.queue)) {
    rawItems = coordinator.queue;
  }

  if (rawItems.length === 0) return [];

  /** @type {Array<Record<string, any>>} */
  const cleanCards = [];
  /** @type {Set<string>} */
  const seenKeys = new Set();

  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') continue;

    const base =
      item.origin && typeof item.origin === 'object' && item.origin.term
        ? item.origin
        : item.term
          ? {
              term: item.term,
              definition: item.definition || '',
              pronunciation: item.pronunciation || '',
              image: item.image || '',
              image_keyword: item.image_keyword || item.imageKeyword || '',
              partOfSpeech: item.partOfSpeech || ''
            }
          : null;

    if (!base || typeof base.term !== 'string' || !base.term.trim()) continue;
    const key = normalizeImageQuizKey(base.term);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    cleanCards.push({ ...base, term: base.term.trim() });
  }

  return cleanCards;
};

/**
 * Gộp 2 danh sách thẻ gốc sạch và khử trùng theo chuẩn Unicode NFC.
 *
 * @param {Array<Record<string, any>>} pendingCards
 * @param {Array<Record<string, any>>} existingDeck
 * @returns {Array<Record<string, any>>}
 */
export const mergeCleanDecks = (pendingCards, existingDeck) => {
  /** @type {Array<Record<string, any>>} */
  const merged = [];
  /** @type {Set<string>} */
  const seen = new Set();
  const combined = [
    ...(Array.isArray(pendingCards) ? pendingCards : []),
    ...(Array.isArray(existingDeck) ? existingDeck : [])
  ];

  for (let i = 0; i < combined.length; i += 1) {
    const c = combined[i];
    if (
      !c ||
      typeof c !== 'object' ||
      typeof c.term !== 'string' ||
      !c.term.trim()
    ) {
      continue;
    }
    const k = normalizeImageQuizKey(c.term);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    merged.push({ ...c, term: c.term.trim() });
  }

  return merged;
};

/**
 * Tạo phao cứu sinh khẩn cấp song ngữ EN/ZH bất tử cho Image Quiz (cam kết 0% trả null).
 *
 * @param {'en' | 'zh'} safeLang
 * @param {string} safeLevelString
 * @param {Record<string, any>} cfg
 * @param {number} [cursorIndex=0]
 * @returns {ImageQuizQuestion}
 */
export const buildHardFallbackQuestion = (
  safeLang,
  safeLevelString,
  cfg,
  cursorIndex = 0
) => {
  try {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getGameReadyFallback === 'function'
    ) {
      const fb = FallbackDataEngine.getGameReadyFallback(
        'imagequiz',
        safeLang,
        safeLevelString,
        cfg
      );
      const normalized = normalizeImageQuizQuestion(
        fb,
        fb?.origin || null,
        safeLang
      );
      if (normalized) {
        return { ...normalized, isAiGenerated: false, _isRescued: true };
      }
    }
  } catch {
    // Rơi xuống bộ dự phòng song ngữ tĩnh
  }

  const fallbackCards = getDefaultVisualFallbackCards(safeLang);
  const pickedIdx =
    Math.abs(Math.floor(Number(cursorIndex) || 0)) % fallbackCards.length;
  const seed = fallbackCards[pickedIdx] || fallbackCards[0];

  return {
    term: String(seed.term || 'Apple'),
    definition: String(seed.definition || 'Quả táo'),
    pronunciation: String(seed.pronunciation || ''),
    options: fallbackCards.map((item, idx) => ({
      text: String(item.definition || item.term),
      imageKeyword: String(item.image_keyword || ''),
      image: buildCleanOptionImageUrl(item, safeLang),
      isCorrect: idx === pickedIdx
    })),
    origin: seed,
    isAiGenerated: false,
    _isRescued: true,
    correctIndex: pickedIdx
  };
};

/**
 * Đóng gói payload chuẩn 12 cột Excel cho `useMiniGameSession.harvestSafe`.
 *
 * @param {ImageQuizQuestion} normalizedContent
 * @param {{ safeLang: 'en' | 'zh', safeLevelStr: string, safeTopicStr: string }} meta
 * @returns {Record<string, any>}
 */
export const buildImageQuizHarvestPayload = (normalizedContent, meta) => {
  const canonicalLevel = toCanonicalHarvestLevelKey(
    meta.safeLevelStr,
    meta.safeLang
  );
  const correctOpt = Array.isArray(normalizedContent.options)
    ? normalizedContent.options.find((o) => o && o.isCorrect)
    : null;
  const origin = normalizedContent.origin || {};

  return {
    term: String(normalizedContent.term || '').trim(),
    pronunciation: String(
      normalizedContent.pronunciation || origin.pronunciation || ''
    ).trim(),
    definition: String(
      normalizedContent.definition || origin.definition || ''
    ).trim(),
    analysis: String(origin.analysis || '').trim(),
    sinoViet: String(origin.sinoViet || '').trim(),
    example: String(origin.example || '').trim(),
    image: String(correctOpt?.image || origin.image || '').trim(),
    partOfSpeech: String(origin.partOfSpeech || 'Noun').trim(),
    topic: String(meta.safeTopicStr || origin.topic || 'Image Quiz').trim(),
    grammar_type: Array.isArray(origin.grammar_type)
      ? origin.grammar_type
      : ['Visual Vocab'],
    level: canonicalLevel,
    language: meta.safeLang,
    gameType: 'ioe_image_quiz'
  };
};

/**
 * Hợp nhất & chuẩn hóa cấu hình Image Quiz (ưu tiên `savedState.config` -> `config`
 * -> props, đọc chuẩn `{ pickedLevel, pickedTopic, safeLevelString }` qua Array Armor).
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   isAiMode?: boolean,
 *   safeLang: 'en' | 'zh'
 * }} params
 * @returns {ResolvedImageQuizConfig}
 */
export const resolveImageQuizConfig = ({
  savedState = null,
  config = null,
  currentLevel = undefined,
  currentTopic = undefined,
  isAiMode = false,
  safeLang
}) => {
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object'
      ? savedState.config
      : {};
  const incomingCfg = config && typeof config === 'object' ? config : {};

  const rawSource = resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'ai_pure';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSource === 'card' ? 'card' : 'ai_pure';

  const effectiveAiMode =
    sourceMode === 'ai_pure' ||
    Boolean(
      resumeCfg.isAiMode ??
        incomingCfg.isAiMode ??
        resumeCfg.aiMode ??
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

  const askMode = String(resumeCfg.askMode || incomingCfg.askMode || 'term');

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

  return {
    sourceMode,
    isAiMode: effectiveAiMode,
    aiMode: effectiveAiMode,
    timerMode,
    timeLimit,
    askMode,
    level: resolvedLevel,
    topic: resolvedTopic,
    safeLevelString: pickedLevel || safeLevelString,
    safeTopicStr: String(pickedTopic || '').trim()
  };
};

/**
 * Làm sạch trạng thái chuyển tiếp `'wrong_retry'` khi lưu/khôi phục phiên
 * (vá dứt điểm Soft-Lock đóng băng nút chọn sau Resume; giữ nguyên `'wrong'`
 * khớp 100% hợp đồng hiển thị của `ImageQuizUI.jsx`).
 *
 * @param {any} status
 * @returns {string}
 */
export const sanitizeImageQuizStatusForSave = (status) => {
  if (status === 'wrong_retry') return 'idle';
  if (status === 'correct' || status === 'wrong' || status === 'failed') {
    return status;
  }
  return 'idle';
};

/**
 * Bảo vệ điểm tổng kết khỏi bẫy `SyntheticEvent` (khi `onClick={handleEndGameInternal}`
 * truyền MouseEvent thay vì stats override).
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