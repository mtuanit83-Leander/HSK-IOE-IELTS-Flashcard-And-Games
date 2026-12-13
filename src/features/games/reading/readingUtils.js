// ============================================================================
// FILE 72a/154: src/features/games/reading/readingUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Reading) — Đợt 4C-3 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:20 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích Pure JS chuyên biệt cho trò chơi Thám Tử Đọc Hiểu
//           (Reading Comprehension — Tổ kén: 0 React, 0 DOM, 13/13 named
//           exports có caller thật, 0 export default thừa, sạch Knip/tsc/Radar):
//           1. Chuẩn hóa ngôn ngữ EN/ZH (`toSafeLang`, R06A = 0), khóa NFC O(1)
//              (`normalizeNfcKey`), cộng dồn Token an toàn (`safeAddTotalTokens`,
//              R05 = 0), đọc thời gian chờ giải thích (`readSafeMockDelay`) &
//              thông số thời gian AI (`readSafeAiTimings`).
//           2. Chuẩn hóa Tổ kén Đọc Hiểu từ mọi nguồn (`normalizeReadingCocoon`),
//              hợp nhất cấu hình ưu tiên `savedState.config` + Array Armor
//              (`resolveReadingConfig` — Chốt #4 & #12) và khôi phục kế hoạch
//              Resume chống cày điểm & vá `timeLeft === 0`
//              (`resolveInitialReadingResumePlan` — Chốt #12).
//           3. Chấm điểm câu Điền từ nội bộ (`evaluateReadingFillAnswer`),
//              đóng gói payload Túi Nháp gắn khóa `term` top-level đồng nhất cho
//              cả 4 cổng (`buildReadingRetryPayload` — Chốt #7), đóng gói thẻ
//              Sổ Lỗi Sai (`buildReadingMistakeCard`), đóng gói đủ 12 cột Excel
//              cho `harvestSafe` (`buildReadingHarvestPayload` — Chốt #1) và
//              khiên chống `SyntheticEvent` (`resolveFinalStatsOverride` — #8).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import {
  normalizeLevelAndTopic,
  getConfiguredUiCooldown
} from '../common/gameHelpers.js';

/**
 * @typedef {'idle' | 'wrong_retry' | 'correct' | 'failed'} ReadingCheckStatus
 *
 * @typedef {{
 *   type: 'mcq' | 'tfng' | 'fill_blank',
 *   questionText: string,
 *   options: string[],
 *   correctAnswer: string,
 *   explanation: string
 * }} ReadingSubQuestion
 *
 * @typedef {{
 *   title: string,
 *   passage: string,
 *   questions: ReadingSubQuestion[],
 *   isAiGenerated: boolean,
 *   _isRescued: boolean
 * }} ReadingCocoon
 *
 * @typedef {{
 *   sourceMode: 'ai_pure' | 'card',
 *   aiMode: boolean,
 *   isAiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   lang: 'en' | 'zh',
 *   safeLang: 'en' | 'zh',
 *   level: any,
 *   topic: any,
 *   pickedLevel: string,
 *   pickedTopic: string,
 *   safeLevelString: string,
 *   canonicalHarvestLevel: string
 * }} ResolvedReadingConfig
 *
 * @typedef {{
 *   hasSavedPassage: boolean,
 *   passageData: ReadingCocoon | null,
 *   subIndex: number,
 *   playedCount: number,
 *   initialTimeLeft: number
 * }} ReadingResumePlan
 */

// ============================================================================
// 1. CHUẨN HÓA NGÔN NGỮ / NFC, CỘNG TOKEN AN TOÀN & THÔNG SỐ THỜI GIAN
// ============================================================================

/**
 * Chuẩn hóa ngôn ngữ học chỉ chấp nhận `'en' | 'zh'` (R06A = 0).
 *
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
export const toSafeLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa chuỗi khóa đối khớp Unicode NFC (trim + lowercase + gộp khoảng trắng).
 *
 * @param {any} val
 * @returns {string}
 */
export const normalizeNfcKey = (val) => {
  const raw = String(val ?? '');
  if (!raw.trim()) return '';
  try {
    return raw.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  } catch {
    return raw.toLowerCase().replace(/\s+/g, ' ').trim();
  }
};

/**
 * Cộng dồn tổng Token AI đã tiêu thụ an toàn qua `Utils.safeLocalStorageSet` (R05 = 0).
 *
 * @param {any} usageOrCount
 */
export const safeAddTotalTokens = (usageOrCount) => {
  const delta =
    typeof usageOrCount === 'number'
      ? usageOrCount
      : Number(usageOrCount?.totalTokenCount);
  if (!Number.isFinite(delta) || delta <= 0) return;

  try {
    const rawPrev =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsedPrev = parseInt(String(rawPrev || '0'), 10);
    const prevSafe =
      Number.isFinite(parsedPrev) && parsedPrev >= 0 ? parsedPrev : 0;
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(
        'fc_total_tokens',
        String(prevSafe + Math.round(delta))
      );
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

/**
 * Đọc an toàn thời gian chờ đọc giải thích từ `fc_mock_delay` (mặc định 4s, kẹp 0..30s).
 *
 * @returns {number}
 */
export const readSafeMockDelay = () => {
  try {
    if (typeof localStorage === 'undefined') return 4;
    const raw = localStorage.getItem('fc_mock_delay');
    if (raw === null || raw === '') return 4;
    let parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      parsed = Number(JSON.parse(raw));
    }
    if (!Number.isFinite(parsed) || parsed < 0) return 4;
    return Math.min(30, Math.floor(parsed));
  } catch {
    return 4;
  }
};

/**
 * Đọc an toàn tham số thời gian chờ AI (`initWait`, `uiCooldown`) từ `fc_ai_config`.
 *
 * @returns {{ initWait: number, uiCooldown: number }}
 */
export const readSafeAiTimings = () => {
  const aiConfig =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse('fc_ai_config', {})
      : {};
  const safeCfg =
    aiConfig && typeof aiConfig === 'object' && !Array.isArray(aiConfig)
      ? aiConfig
      : {};

  const rawInit = Number(safeCfg.loadingTime ?? safeCfg.initWait);
  const initWait =
    Number.isFinite(rawInit) && rawInit >= 0
      ? Math.min(60, Math.floor(rawInit))
      : 22;

  const rawCooldown =
    typeof getConfiguredUiCooldown === 'function'
      ? Number(getConfiguredUiCooldown(9))
      : Number(safeCfg.uiCooldown);
  const uiCooldown =
    Number.isFinite(rawCooldown) && rawCooldown >= 0
      ? Math.min(60, Math.floor(rawCooldown))
      : 9;

  return { initWait, uiCooldown };
};

// ============================================================================
// 2. CHUẨN HÓA TỔ KÉN ĐỌC HIỂU, CẤU HÌNH (ARRAY ARMOR) & KẾ HOẠCH RESUME
// ============================================================================

/**
 * Chuẩn hóa Tổ kén Đọc Hiểu từ mọi nguồn (`ExamEngine` / `FallbackDataEngine` / `RetryBag` / `savedState`).
 *
 * @param {any} raw
 * @param {{ isAiGenerated?: boolean, _isRescued?: boolean }} [overrides={}]
 * @returns {ReadingCocoon | null}
 */
export const normalizeReadingCocoon = (raw, overrides = {}) => {
  if (!raw || typeof raw !== 'object') return null;

  const src =
    raw.content && typeof raw.content === 'object'
      ? raw.content
      : raw.passageData && typeof raw.passageData === 'object'
        ? raw.passageData
        : raw;

  const passage = String(src.passage || src.text || '').trim();
  const rawList = Array.isArray(src.questions)
    ? src.questions
    : Array.isArray(src.subQuestions)
      ? src.subQuestions
      : [];

  if (!passage || rawList.length === 0) return null;

  /** @type {ReadingSubQuestion[]} */
  const questions = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const sq = rawList[i];
    if (!sq || typeof sq !== 'object') continue;

    const rawType = String(sq.type || sq.subType || 'mcq')
      .toLowerCase()
      .trim();

    /** @type {'mcq' | 'tfng' | 'fill_blank'} */
    let type = 'mcq';
    if (rawType.includes('fill')) {
      type = 'fill_blank';
    } else if (rawType.includes('tfng') || rawType.includes('true_false')) {
      type = 'tfng';
    }

    const questionText = String(
      sq.questionText || sq.question || sq.displaySentence || sq.term || ''
    ).trim();
    const correctAnswer = String(
      sq.correctAnswer || sq.answer || sq.targetWord || ''
    ).trim();

    if (!questionText || !correctAnswer) continue;

    /** @type {string[]} */
    let options = [];
    if (type === 'tfng') {
      options = ['True', 'False', 'Not Given'];
    } else if (Array.isArray(sq.options) && sq.options.length > 0) {
      options = sq.options
        .map((/** @type {any} */ opt) =>
          typeof opt === 'object' && opt !== null
            ? String(opt.text || opt.term || '').trim()
            : String(opt || '').trim()
        )
        .filter(Boolean);
    }

    if (type === 'mcq' && options.length < 2) {
      continue;
    }

    questions.push({
      type,
      questionText,
      options,
      correctAnswer,
      explanation: String(sq.explanation || sq.analysis || '').trim()
    });
  }

  if (questions.length === 0) return null;

  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const isRescued =
    safeOverrides._isRescued !== undefined
      ? Boolean(safeOverrides._isRescued)
      : Boolean(src._isRescued || src._isFallback || raw._isRescued || raw.isFallback);

  const isAiGenerated =
    safeOverrides.isAiGenerated !== undefined
      ? Boolean(safeOverrides.isAiGenerated)
      : src.isAiGenerated !== undefined
        ? Boolean(src.isAiGenerated)
        : !isRescued;

  return {
    title: String(src.title || '').trim(),
    passage,
    questions,
    isAiGenerated,
    _isRescued: isRescued
  };
};

/**
 * Hợp nhất cấu hình Đọc Hiểu theo thứ tự ưu tiên chuẩn:
 * `savedState.config` -> `config` -> props phẳng -> mặc định an toàn (`300s`).
 * Chuẩn hóa Multi-select Array Armor qua `normalizeLevelAndTopic(..., safeLang)`.
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   lang?: any,
 *   level?: any,
 *   currentLevel?: any,
 *   topic?: any,
 *   currentTopic?: any
 * }} [params={}]
 * @returns {ResolvedReadingConfig}
 */
export const resolveReadingConfig = (params = {}) => {
  const safeParams = params && typeof params === 'object' ? params : {};
  const resumeCfg =
    safeParams.savedState?.config &&
    typeof safeParams.savedState.config === 'object'
      ? safeParams.savedState.config
      : {};
  const incomingCfg =
    safeParams.config && typeof safeParams.config === 'object'
      ? safeParams.config
      : {};

  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(
    resumeCfg.lang ?? incomingCfg.lang ?? safeParams.lang
  );
  const defaultReadingLevel = safeLang === 'zh' ? 'zh_level_4' : 'en_level_8';

  const rawLevel =
    resumeCfg.level ??
    incomingCfg.level ??
    safeParams.level ??
    safeParams.currentLevel ??
    defaultReadingLevel;

  const rawTopic =
    resumeCfg.topic ??
    incomingCfg.topic ??
    safeParams.topic ??
    safeParams.currentTopic ??
    'general';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    rawLevel,
    rawTopic,
    safeLang
  );
  const effectivePickedLevel = pickedLevel || safeLevelString || defaultReadingLevel;
  const canonicalHarvestLevel = toCanonicalHarvestLevelKey(
    effectivePickedLevel,
    safeLang
  );

  const rawSourceMode =
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'ai_pure';
  /** @type {'ai_pure' | 'card'} */
  const sourceMode = rawSourceMode === 'card' ? 'card' : 'ai_pure';

  const aiMode = Boolean(
    resumeCfg.aiMode ??
      resumeCfg.isAiMode ??
      incomingCfg.aiMode ??
      incomingCfg.isAiMode ??
      true
  );

  const timerMode =
    resumeCfg.timerMode !== undefined
      ? Boolean(resumeCfg.timerMode)
      : incomingCfg.timerMode !== undefined
        ? Boolean(incomingCfg.timerMode)
        : true;

  const rawLimit = Number(resumeCfg.timeLimit ?? incomingCfg.timeLimit);
  const timeLimit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 300;

  return {
    sourceMode,
    aiMode,
    isAiMode: aiMode,
    timerMode,
    timeLimit,
    lang: safeLang,
    safeLang,
    level: rawLevel,
    topic: rawTopic,
    pickedLevel: effectivePickedLevel,
    pickedTopic: String(pickedTopic || '').trim() || 'general',
    safeLevelString: safeLevelString || defaultReadingLevel,
    canonicalHarvestLevel
  };
};

/**
 * Lập kế hoạch khôi phục phiên Đọc Hiểu an toàn:
 * - Chống cày điểm vô hạn qua `needsNextOnResume` (tự nhảy câu con kế hoặc nạp đoạn văn mới).
 * - Vá Chốt #12 (`timeLeft === 0` khi Resume): nếu `savedTimeLeft <= 0`, cấp lại
 *   `Math.min(30, effectiveTimeLimit)` để không kích nổ xử thua oan ngay `0ms`.
 *
 * @param {Record<string, any> | null | undefined} savedState
 * @param {number} [effectiveTimeLimit=300]
 * @returns {ReadingResumePlan}
 */
export const resolveInitialReadingResumePlan = (
  savedState,
  effectiveTimeLimit = 300
) => {
  const safeLimit =
    Number.isFinite(Number(effectiveTimeLimit)) && Number(effectiveTimeLimit) > 0
      ? Math.floor(Number(effectiveTimeLimit))
      : 300;

  const rs = savedState?.readingState;
  const restoredPassage = normalizeReadingCocoon(rs?.passageData);
  const basePlayedCount = Math.max(0, Number(rs?.playedCount) || 0);

  if (!restoredPassage) {
    return {
      hasSavedPassage: false,
      passageData: null,
      subIndex: 0,
      playedCount: basePlayedCount,
      initialTimeLeft: safeLimit
    };
  }

  const savedSubIdx = Math.max(0, Math.floor(Number(rs?.subIndex) || 0));
  const needsNext = Boolean(rs?.needsNextOnResume);

  // Tính thời gian còn lại an toàn (Chốt #12: chặn 0s gây thua oan ngay lúc Resume)
  const hasSavedTime =
    rs?.timeLeft !== undefined && rs?.timeLeft !== null && rs?.timeLeft !== '';
  const parsedSavedTime = hasSavedTime ? Math.floor(Number(rs.timeLeft)) : safeLimit;
  const safeRestoredTimeLeft =
    Number.isFinite(parsedSavedTime) && parsedSavedTime > 0
      ? parsedSavedTime
      : Math.min(30, safeLimit);

  if (needsNext) {
    if (savedSubIdx + 1 < restoredPassage.questions.length) {
      return {
        hasSavedPassage: true,
        passageData: restoredPassage,
        subIndex: savedSubIdx + 1,
        playedCount: basePlayedCount,
        initialTimeLeft: safeRestoredTimeLeft
      };
    }
    // Câu cuối của đoạn văn đã chấm xong trước khi thoát -> Nạp đoạn văn mới
    return {
      hasSavedPassage: false,
      passageData: null,
      subIndex: 0,
      playedCount: basePlayedCount + 1,
      initialTimeLeft: safeLimit
    };
  }

  return {
    hasSavedPassage: true,
    passageData: restoredPassage,
    subIndex: Math.min(savedSubIdx, restoredPassage.questions.length - 1),
    playedCount: basePlayedCount,
    initialTimeLeft: safeRestoredTimeLeft
  };
};

// ============================================================================
// 3. CHẤM ĐIỂM ĐIỀN TỪ, ĐÓNG GÓI TÚI NHÁP / LỖI SAI / THU HOẠCH 12 CỘT & KHIÊN
// ============================================================================

/**
 * Chấm điểm câu hỏi con dạng Điền từ (`fill_blank`) thuần túy bằng `Utils.advancedNormalize`.
 *
 * @param {string} inputText
 * @param {string} correctAnswer
 * @param {'en' | 'zh' | string} [safeLang='en']
 * @returns {boolean}
 */
export const evaluateReadingFillAnswer = (
  inputText,
  correctAnswer,
  safeLang = 'en'
) => {
  const activeLang = toSafeLang(safeLang);
  const rawInput = String(inputText || '').trim();
  const rawTarget = String(correctAnswer || '').trim();
  if (!rawInput || !rawTarget) return false;

  const normalize = (/** @type {string} */ str) => {
    if (Utils && typeof Utils.advancedNormalize === 'function') {
      return String(Utils.advancedNormalize(str, activeLang) || '').trim();
    }
    return str.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '').trim();
  };

  const cleanUser = normalize(rawInput);
  const cleanTarget = normalize(rawTarget);
  return Boolean(cleanTarget && cleanUser === cleanTarget);
};

/**
 * Đóng gói payload chuẩn cho Túi Nháp (`addToRetryBag('reading', ...)`),
 * luôn gắn khóa `term` top-level (`passage.substring(0, 40)`) đồng nhất cho cả 4 cổng:
 * `handleFailure`, `handlePassageTimeUp`, `handleSaveAndBack` & `beforeunload` (Chốt #7).
 *
 * @param {ReadingCocoon | Record<string, any> | null} passageData
 * @returns {{ term: string, passage: string, passageData: ReadingCocoon } | null}
 */
export const buildReadingRetryPayload = (passageData) => {
  const normalized = normalizeReadingCocoon(passageData);
  if (!normalized || !normalized.passage) return null;

  const sig = normalized.passage.substring(0, 40).trim();
  if (!sig) return null;

  return {
    term: sig,
    passage: normalized.passage,
    passageData: normalized
  };
};

/**
 * Đóng gói thẻ Lỗi sai chuẩn cho Sổ tay Lỗi sai (`onLogWrong`) khớp cả `TFNG`, `MCQ`, `fill_blank` & `timeout`.
 *
 * @param {ReadingSubQuestion | Record<string, any> | null} subQuestion
 * @param {{
 *   safeLang?: 'en' | 'zh' | string,
 *   subIndex?: number,
 *   reason?: 'wrong' | 'timeout',
 *   safeLevelString?: string
 * }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildReadingMistakeCard = (subQuestion, ctx = {}) => {
  if (!subQuestion || typeof subQuestion !== 'object') return null;

  const activeLang = toSafeLang(ctx.safeLang);
  const isTimeout = ctx.reason === 'timeout';
  const safeSubIdx = Math.max(0, Number(ctx.subIndex) || 0);
  const safeLevel = String(
    ctx.safeLevelString || (activeLang === 'zh' ? 'zh_level_4' : 'en_level_8')
  );

  const qText = String(subQuestion.questionText || '').trim();
  const ansText = String(subQuestion.correctAnswer || '').trim();
  const expText = String(subQuestion.explanation || '').trim();

  if (isTimeout) {
    const def = qText || 'Hết giờ đọc bài';
    return {
      id: `reading_timeout_${Date.now()}_${safeSubIdx}`,
      type: 'mistake',
      term: ansText || 'Reading Timeout',
      definition: def,
      meaning: def,
      example: qText,
      analysis: expText,
      language: activeLang,
      tags: ['reading', 'timeout', safeLevel],
      timestamp: Date.now()
    };
  }

  const def = `${qText} -> Giải thích: ${expText}`;
  const term =
    subQuestion.type === 'tfng'
      ? `[TFNG] ${qText} (${ansText})`
      : ansText || 'Reading';

  return {
    id: `reading_${Date.now()}_${safeSubIdx}`,
    type: 'mistake',
    term,
    definition: def,
    meaning: def,
    example: qText,
    analysis: expText,
    language: activeLang,
    tags: ['reading', String(subQuestion.type || 'mcq'), safeLevel],
    timestamp: Date.now()
  };
};

/**
 * Đóng gói Tổ kén Đọc Hiểu đủ 12 cột chuẩn Excel cho `harvestSafe` (Vá Chốt #1).
 * Chặn tuyệt đối dữ liệu cứu hộ (`_isRescued`) hoặc không phải do AI sinh.
 *
 * @param {ReadingCocoon | Record<string, any> | null} cocoon
 * @param {{ safeLang?: 'en' | 'zh' | string, level?: any, topic?: string }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildReadingHarvestPayload = (cocoon, ctx = {}) => {
  if (!cocoon || typeof cocoon !== 'object') return null;
  if (cocoon._isRescued || cocoon.isAiGenerated === false) return null;

  const passage = String(cocoon.passage || '').trim();
  const questions = Array.isArray(cocoon.questions) ? cocoon.questions : [];
  if (!passage || questions.length === 0) return null;

  const safeLang = toSafeLang(ctx.safeLang);
  const canonicalLevel = toCanonicalHarvestLevelKey(ctx.level, safeLang);
  const topicText = String(ctx.topic || '').trim() || 'General';

  const subQStr = questions
    .map(
      (sq, idx) =>
        `Q${idx + 1}: ${String(sq?.questionText || '').trim()} (Ans: ${String(
          sq?.correctAnswer || ''
        ).trim()})`
    )
    .join(' | ');

  const snippetTitle =
    String(cocoon.title || '').trim() || `${passage.substring(0, 60)}...`;

  return {
    term: `[Reading] ${snippetTitle}`,
    definition: subQStr,
    meaning: subQStr,
    pronunciation: '',
    analysis: passage.substring(0, 300),
    sinoViet: '',
    example: passage,
    image: '',
    partOfSpeech: 'Reading Passage',
    topic: topicText,
    grammar_type: ['Reading Comprehension'],
    level: canonicalLevel,
    language: safeLang,
    lang: safeLang,
    note: 'Trò chơi: Đọc Hiểu (Tổ kén)'
  };
};

/**
 * Khiên chống bẫy React `SyntheticEvent` khi nút UI gọi `onClick={onEndGame}` (Chốt #8):
 * Chỉ chấp nhận object thống kê hợp lệ, ngược lại trả về `fallbackStats`.
 *
 * @param {any} statsOverride
 * @param {{ correct?: number, score?: number, time?: number, wrong?: number }} [fallbackStats={}]
 * @returns {{ correct: number, score: number, time: number, wrong: number }}
 */
export const resolveFinalStatsOverride = (
  statsOverride,
  fallbackStats = {}
) => {
  const safeFallback =
    fallbackStats && typeof fallbackStats === 'object' ? fallbackStats : {};
  const isPlainStatsObj = Boolean(
    statsOverride &&
      typeof statsOverride === 'object' &&
      !statsOverride.nativeEvent &&
      typeof statsOverride.preventDefault !== 'function' &&
      (statsOverride.correct !== undefined ||
        statsOverride.wrong !== undefined ||
        statsOverride.score !== undefined ||
        statsOverride.time !== undefined)
  );

  const source = isPlainStatsObj ? statsOverride : safeFallback;
  return {
    correct: Math.max(0, Number(source.correct) || 0),
    score: Math.max(0, Number(source.score) || 0),
    time: Math.max(0, Number(source.time) || 0),
    wrong: Math.max(0, Number(source.wrong) || 0)
  };
};