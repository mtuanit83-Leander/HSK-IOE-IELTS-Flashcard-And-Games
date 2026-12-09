// ============================================================================
// FILE 1/5 (SÓNG 1 - AI SUBMODULE): src/hooks/ai/cardEnrichUtils.js
// NGUỒN GỐC: Tách từ src/hooks/useAiLogic.js (Tầng 6 - Block 6.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:33 (GMT+7)
// NHIỆM VỤ: Tầng Pure JS (0 React) chứa toàn bộ hằng số vận hành Động cơ Làm
//           giàu Đơn luồng 2 Công tắc (V6.0), bộ chuẩn hóa Unicode NFC,
//           bộ định vị thẻ trùng `term` (Vá treo Chrome HSK 2 Lớp 1),
//           Field-Level Merge bảo toàn `analysis`, đọc API Key 4 tầng,
//           chọn giọng phát nền/hệ thống EN-ZH (Ver 2.0) và cầu nối ES Module
//           gọi `fillCardWithAi` đủ 8 tham số.
// ============================================================================

import { STORAGE_KEYS } from '@/config/constants';
import {
  Utils,
  isValidImageUrl,
  buildSmartImageUrl
} from '@/utils/helpers';
import { fillCardWithAi } from '@/services/geminiApi';
import { DEFAULT_BG_VOICE_BY_LANG } from '@/services/backgroundAudioEngine';

// ============================================================================
// HẰNG SỐ VẬN HÀNH ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG (V6.0)
// ============================================================================

/** Giới hạn số lần ngủ đông GLOBAL_PAUSE liên tiếp cho hàng đợi Sổ tay */
export const MAX_GLOBAL_PAUSE_RETRIES = 4;

/** Thời gian nghỉ làm nguội sau mỗi kết quả AI (1.5s) */
export const ENRICH_COOLDOWN_MS = 1500;

/** Trần chờ tối đa hủy cứng cho mỗi request làm giàu ngầm (20s, không retry ngay) */
export const ENRICH_HARD_TIMEOUT_MS = 20000;

/** Độ trễ dừng chân (Dwell Debounce) cho Công tắc 1 (PA 1) khi chuyển thẻ liên tục */
export const SMART_DWELL_MS = 900;

/** Lịch giãn nhịp chuyển vòng khi gặp vòng trắng tay (0 thẻ thành công — Anti-Burn RPD) */
export const STAGNANT_BACKOFF_SCHEDULE_MS = [5000, 15000, 30000, 60000];

/** Ngưỡng thử tối đa khi AI trả về 200 OK nhưng không cải thiện thêm trường nào (F13) */
export const MAX_ZERO_DELTA_ATTEMPTS = 2;

/** Thời gian nghỉ chờ khi đụng cầu dao GLOBAL_PAUSE 429 */
export const GLOBAL_PAUSE_WAIT_MS = 15500;

/** Nhịp nhả luồng UI tối thiểu (Macrotask) chống Microtask Starvation khi bỏ qua thẻ không gọi API */
export const ZERO_FREEZE_YIELD_MS = 50;

/**
 * @typedef {'idle' | 'dwell' | 'enriching' | 'cooldown' | 'paused' | 'backoff' | 'standby'} EnrichWorkerStateName
 */

/**
 * @typedef {Object} EnrichWorkerStatus
 * @property {EnrichWorkerStateName} status
 * @property {'none' | 'smart' | 'all'} mode
 * @property {number} passNumber
 * @property {number} completedCount
 * @property {number} totalCount
 * @property {number} skippedInPassCount
 * @property {string} currentTerm
 * @property {number} waitSec
 * @property {string} pauseReason
 */

/**
 * @typedef {Object} CardMatchHint
 * @property {number | null} [preferredIndex]
 * @property {Record<string, any> | null} [referenceCard]
 * @property {'en' | 'zh'} [lang]
 * @property {'vocab' | 'sentence'} [dataMode]
 * @property {boolean} [preferMissing]
 */

/** @type {EnrichWorkerStatus} */
export const IDLE_WORKER_STATUS = {
  status: 'idle',
  mode: 'none',
  passNumber: 1,
  completedCount: 0,
  totalCount: 0,
  skippedInPassCount: 0,
  currentTerm: '',
  waitSec: 0,
  pauseReason: ''
};

// ============================================================================
// BỘ CHUẨN HÓA NGÔN NGỮ, CHẾ ĐỘ & KHÓA UNICODE NFC
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học về 'en' | 'zh' (R06A = 0)
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
export const normalizeLearningLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa chế độ dữ liệu về 'vocab' | 'sentence'
 * @param {any} mode
 * @returns {'vocab' | 'sentence'}
 */
export const normalizeDataMode = (mode) =>
  mode === 'sentence' || mode === 'sentences' ? 'sentence' : 'vocab';

/**
 * Chuẩn hóa khóa từ vựng theo Unicode NFC + loại bỏ ký tự gạch chân \u0332
 * @param {any} val
 * @returns {string}
 */
export const normalizeTermKey = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .normalize('NFC')
    .replace(/\u0332/g, '')
    .trim()
    .toLowerCase();
};

/**
 * Chuẩn hóa chuỗi trường phụ (definition / pronunciation / partOfSpeech / sinoViet)
 * dùng để phân biệt các thẻ trùng `term` (từ đa âm / đa nghĩa trong HSK 2+)
 * @param {any} val
 * @returns {string}
 */
export const normalizeSubKey = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

// ============================================================================
// BỘ CHỌN GIỌNG PHÁT NỀN & GIỌNG HỆ THỐNG TÁCH RIÊNG EN / ZH (VER 2.0)
// ============================================================================

/**
 * Đọc mã giọng phát nền cố định (`bgVoice_en` / `bgVoice_zh`) từ cấu hình
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
export const resolveBgVoiceIdFromSettings = (settingsObj, lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const key = safeLang === 'zh' ? 'bgVoice_zh' : 'bgVoice_en';
  const raw = settingsObj?.[key];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return DEFAULT_BG_VOICE_BY_LANG[safeLang];
};

/**
 * Đọc tên giọng Hệ thống tách riêng theo ngôn ngữ (`selectedVoice_en` / `selectedVoice_zh`)
 * có tương thích ngược với khóa `selectedVoice` cũ.
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
export const resolveSystemVoiceNameFromSettings = (settingsObj, lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const perLangKey = safeLang === 'zh' ? 'selectedVoice_zh' : 'selectedVoice_en';
  const perLangVal = settingsObj?.[perLangKey];
  if (typeof perLangVal === 'string' && perLangVal.trim()) {
    return perLangVal.trim();
  }
  const legacyVal = settingsObj?.selectedVoice;
  return typeof legacyVal === 'string' ? legacyVal.trim() : '';
};

/**
 * Chọn giọng đọc cục bộ dự phòng (cho nhánh 'system' hoặc Tầng 2 Offline khi màn hình đang bật)
 * @param {any[]} voices
 * @param {'en' | 'zh'} lang
 * @param {string} [selectedVoiceName='']
 * @returns {SpeechSynthesisVoice | null}
 */
export const resolveFallbackVoice = (voices, lang, selectedVoiceName = '') => {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const prefix = lang === 'zh' ? 'zh' : 'en';
  if (selectedVoiceName) {
    const exact = voices.find(
      (v) =>
        v &&
        v.name === selectedVoiceName &&
        typeof v.lang === 'string' &&
        (lang === 'zh'
          ? v.lang.toLowerCase().startsWith('zh') ||
            v.lang.toLowerCase().startsWith('cmn')
          : v.lang.toLowerCase().startsWith(prefix))
    );
    if (exact) return exact;
  }
  const exactLocale = lang === 'zh' ? 'zh-cn' : 'en-us';
  return (
    voices.find(
      (v) =>
        v &&
        typeof v.lang === 'string' &&
        v.lang.replace('_', '-').toLowerCase() === exactLocale
    ) ||
    voices.find(
      (v) =>
        v &&
        typeof v.lang === 'string' &&
        (lang === 'zh'
          ? v.lang.toLowerCase().startsWith('zh') ||
            v.lang.toLowerCase().startsWith('cmn')
          : v.lang.toLowerCase().startsWith(prefix))
    ) ||
    null
  );
};

// ============================================================================
// BỘ ĐỊNH DANH THẺ & XỬ LÝ THẺ TRÙNG `term` (VÁ TREO CHROME HSK 2 LỚP 1)
// ============================================================================

/**
 * Tạo định danh ngữ cảnh duy nhất cho thẻ (lang + mode + term NFC + chữ ký nghĩa/phiên âm + số thứ tự trùng)
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} mode
 * @param {any} cardOrTerm
 * @param {number} [occurrenceIndex=0]
 * @returns {string}
 */
export const buildCardProcessingKey = (
  lang,
  mode,
  cardOrTerm,
  occurrenceIndex = 0
) => {
  const isObj = Boolean(cardOrTerm && typeof cardOrTerm === 'object');
  const rawTerm = isObj ? cardOrTerm.term : cardOrTerm;
  const termPart = normalizeTermKey(rawTerm) || String(rawTerm || '');
  const baseKey = `${lang}:${mode}:${termPart}`;
  if (!isObj) {
    return occurrenceIndex > 0 ? `${baseKey}#${occurrenceIndex}` : baseKey;
  }

  const pronPart = normalizeSubKey(cardOrTerm.pronunciation);
  const defPart = normalizeSubKey(cardOrTerm.definition);
  const posPart = normalizeSubKey(cardOrTerm.partOfSpeech);
  const disambiguator =
    pronPart || defPart || posPart ? `|${pronPart}|${defPart}|${posPart}` : '';
  const occSuffix = occurrenceIndex > 0 ? `#${occurrenceIndex}` : '';
  return `${baseKey}${disambiguator}${occSuffix}`;
};

/**
 * Tính chỉ số thứ tự trùng lặp (0, 1, 2...) của 1 thẻ tại vị trí `targetIndex` trong mảng
 * (Chỉ tăng khi có thẻ đứng trước trùng hệt chữ ký cơ sở)
 * @param {any[]} list
 * @param {number} targetIndex
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} mode
 * @returns {number}
 */
export const computeCardOccurrenceIndex = (list, targetIndex, lang, mode) => {
  if (
    !Array.isArray(list) ||
    targetIndex <= 0 ||
    targetIndex >= list.length ||
    !list[targetIndex]
  ) {
    return 0;
  }
  const targetSig = buildCardProcessingKey(lang, mode, list[targetIndex], 0);
  let occ = 0;
  for (let i = 0; i < targetIndex; i++) {
    const item = list[i];
    if (!item?.term) continue;
    if (buildCardProcessingKey(lang, mode, item, 0) === targetSig) {
      occ += 1;
    }
  }
  return occ;
};

// ============================================================================
// ĐỌC CẤU HÌNH, LEVEL CONTEXT & API KEY 4 TẦNG AN TOÀN
// ============================================================================

/**
 * Đọc an toàn chuỗi từ localStorage
 * @param {string} key
 * @returns {string}
 */
export const safeStorageGet = (key) => {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};

/**
 * Đọc Level trực tiếp từ LocalStorage qua Utils.safeJsonParse (Multi-select Array Armor)
 * @param {any} lang
 * @returns {string[]}
 */
export const getDirectLevelContext = (lang) => {
  const safeLang = normalizeLearningLang(lang);
  const storageKey = `fc_current_level_${safeLang}`;
  /** @type {string[]} */
  let result = [];

  try {
    const parsed = Utils?.safeJsonParse
      ? Utils.safeJsonParse(storageKey, null)
      : null;
    if (Array.isArray(parsed) && parsed.length > 0) {
      result = parsed.map((item) => String(item || '').trim()).filter(Boolean);
    } else if (typeof parsed === 'string' && parsed.trim() !== '') {
      result = [parsed.trim()];
    } else {
      const rawLevel = safeStorageGet(storageKey);
      if (rawLevel) {
        const cleanRaw = rawLevel.replace(/["[\]]/g, '').trim();
        if (cleanRaw) result = [cleanRaw];
      }
    }
  } catch {
    // Bỏ qua lỗi đọc cấp độ trực tiếp
  }

  // Quét dự phòng trong settings cũ nếu vẫn rỗng
  if (result.length === 0) {
    try {
      const settings = Utils?.safeJsonParse
        ? Utils.safeJsonParse('fc_settings', null)
        : null;
      if (settings && typeof settings === 'object' && settings.currentLevel) {
        result = Array.isArray(settings.currentLevel)
          ? settings.currentLevel
              .map((item) => String(item || '').trim())
              .filter(Boolean)
          : [String(settings.currentLevel).trim()].filter(Boolean);
      }
    } catch {
      // Bỏ qua lỗi đọc settings cũ
    }
  }

  return result;
};

/**
 * Đọc động khoảng nghỉ giữa các thẻ cho hàng đợi Sổ tay từ fc_ai_config
 * @param {number} [defaultMs=5000]
 * @returns {number}
 */
export const getDynamicQueueDelayMs = (defaultMs = 5000) => {
  try {
    const aiCfg = Utils?.safeJsonParse
      ? Utils.safeJsonParse('fc_ai_config', null)
      : null;
    const configured = parseInt(String(aiCfg?.delayMs ?? ''), 10);
    if (Number.isFinite(configured) && configured >= 0) {
      return Math.max(3000, configured);
    }
  } catch {
    // Bỏ qua lỗi đọc cấu hình
  }
  return defaultMs;
};

/**
 * Đọc API Key khả dụng 4 tầng tương thích kép:
 * State -> STORAGE_KEYS.API_KEY (fc_gemini_api_key) -> fc_apikey (legacy) -> fc_paid_apikey -> fc_apikey_pool
 * @param {string} [stateApiKey='']
 * @returns {string}
 */
export const resolveActiveApiKey = (stateApiKey = '') => {
  /** @param {any} val */
  const cleanKey = (val) =>
    typeof val === 'string' ? val.replace(/["'\s]/g, '').trim() : '';

  const fromState = cleanKey(stateApiKey);
  if (fromState.length >= 10) return fromState;

  try {
    const primaryKeyName = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
    const fromPrimary = cleanKey(safeStorageGet(primaryKeyName));
    if (fromPrimary.length >= 10) return fromPrimary;

    if (primaryKeyName !== 'fc_apikey') {
      const fromLegacy = cleanKey(safeStorageGet('fc_apikey'));
      if (fromLegacy.length >= 10) return fromLegacy;
    }

    const fromPaid = cleanKey(safeStorageGet('fc_paid_apikey'));
    if (fromPaid.length >= 10) return fromPaid;

    const pool = Utils?.safeJsonParse
      ? Utils.safeJsonParse('fc_apikey_pool', [])
      : [];
    if (Array.isArray(pool)) {
      const firstValid = pool.find((k) => cleanKey(k).length >= 10);
      if (firstValid) return cleanKey(firstValid);
    }
  } catch {
    // Bỏ qua lỗi truy cập storage
  }

  return '';
};

// ============================================================================
// KIỂM ĐỊNH ẢNH, TRƯỜNG THIẾU, TÌM THẺ & FIELD-LEVEL MERGE
// ============================================================================

/**
 * Kiểm tra đường dẫn ảnh hợp lệ qua helpers (hỗ trợ http/https/data:image và chặn chuỗi rác)
 * @param {any} val
 * @returns {boolean}
 */
export const checkIsValidImage = (val) => {
  if (typeof isValidImageUrl === 'function') return isValidImageUrl(val);
  if (typeof Utils?.isValidImageUrl === 'function') {
    return Utils.isValidImageUrl(val);
  }
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    /^https?:\/\/.+/i.test(trimmed) ||
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)
  );
};

/**
 * Xây dựng danh sách trường bắt buộc theo chế độ (chỉ bắt buộc ảnh ở chế độ Từ vựng)
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} dataMode
 * @returns {string[]}
 */
export const buildRequiredFields = (lang, dataMode) => {
  const isSentence = dataMode === 'sentence';
  const fields = ['pronunciation', 'definition', 'partOfSpeech', 'topic', 'example'];
  if (isSentence) {
    fields.push('grammar_type');
  } else {
    fields.push('image');
    if (lang === 'zh') {
      fields.push('sinoViet');
    }
  }
  return fields;
};

/**
 * Tính chính xác các trường còn thiếu của 1 thẻ (chặn vòng lặp vô hạn đốt Token trên Câu văn có `grammar_type: []`):
 * - Nếu thẻ Câu văn đã đủ toàn bộ trường cốt lõi và `grammar_type` là Array (kể cả `[]`), coi như ĐỦ.
 * - Nếu thẻ Câu văn còn thiếu bất kỳ trường cốt lõi nào khác mà `grammar_type` đang rỗng, vẫn xin AI
 *   điền luôn `grammar_type` trong cùng 1 request để không lãng phí Token.
 * @param {Record<string, any> | null | undefined} card
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} dataMode
 * @returns {string[]}
 */
export const computeMissingFields = (card, lang, dataMode) => {
  const requiredFields = buildRequiredFields(lang, dataMode);
  if (!card || typeof card !== 'object') return requiredFields;

  /** @type {string[]} */
  const missingCore = [];
  for (const field of requiredFields) {
    if (field === 'grammar_type') continue;
    const val = card[field];
    if (field === 'image') {
      if (!checkIsValidImage(val)) missingCore.push(field);
      continue;
    }
    if (val === undefined || val === null || String(val).trim() === '') {
      missingCore.push(field);
    }
  }

  if (dataMode === 'sentence') {
    const gVal = card.grammar_type;
    const isExplicitArray = Array.isArray(gVal);
    const hasNonEmptyGrammar =
      (isExplicitArray && gVal.length > 0) ||
      (typeof gVal === 'string' && gVal.trim() !== '');

    if (!hasNonEmptyGrammar) {
      if (missingCore.length > 0) {
        missingCore.push('grammar_type');
      } else if (!isExplicitArray && card.is_enriched !== true) {
        missingCore.push('grammar_type');
      }
    }
  }

  return missingCore;
};

/**
 * Tìm chỉ mục thẻ chính xác kể cả khi bộ thẻ có nhiều thẻ trùng `term`
 * (từ đa âm / đa nghĩa trong HSK 2+ hoặc 2 dòng trùng tên trong Excel):
 * 1. Ưu tiên tuyệt đối `matchHint.preferredIndex` nếu thẻ tại đó khớp `term` (và không lệch `definition` khi Shuffle).
 * 2. Nếu chỉ có 1 thẻ khớp `term` trong mảng -> trả ngay chỉ mục đó.
 * 3. Nếu có nhiều thẻ trùng `term` -> chấm điểm đối khớp đa trường (`definition`, `pronunciation`, `partOfSpeech`, `sinoViet`)
 *    và ưu tiên thẻ đang thiếu trường (`preferMissing`).
 * @param {any[]} list
 * @param {string} cardTerm
 * @param {CardMatchHint | null} [matchHint=null]
 * @returns {number}
 */
export const findCardIndex = (list, cardTerm, matchHint = null) => {
  if (!Array.isArray(list) || !cardTerm) return -1;
  const normTarget = normalizeTermKey(cardTerm);

  /** @param {any} c */
  const isTermMatched = (c) =>
    Boolean(
      c &&
        (c.term === cardTerm ||
          (normTarget !== '' && normalizeTermKey(c.term) === normTarget))
    );

  const refCard = matchHint?.referenceCard || null;
  const refDef = refCard ? normalizeSubKey(refCard.definition) : '';
  const refPron = refCard ? normalizeSubKey(refCard.pronunciation) : '';
  const refPos = refCard ? normalizeSubKey(refCard.partOfSpeech) : '';
  const refSino = refCard ? normalizeSubKey(refCard.sinoViet) : '';

  // Ưu tiên 1: Khớp đúng vị trí đích (preferredIndex) khi không bị lệch thẻ do Shuffle
  if (
    matchHint &&
    typeof matchHint.preferredIndex === 'number' &&
    Number.isInteger(matchHint.preferredIndex) &&
    matchHint.preferredIndex >= 0 &&
    matchHint.preferredIndex < list.length
  ) {
    const prefCard = list[matchHint.preferredIndex];
    if (isTermMatched(prefCard)) {
      if (!refCard || prefCard === refCard) {
        return matchHint.preferredIndex;
      }
      const prefDef = normalizeSubKey(prefCard.definition);
      const prefPron = normalizeSubKey(prefCard.pronunciation);
      const defConflict = Boolean(refDef && prefDef && refDef !== prefDef);
      const pronConflict = Boolean(refPron && prefPron && refPron !== prefPron);
      if (!defConflict && !pronConflict) {
        return matchHint.preferredIndex;
      }
    }
  }

  // Gom toàn bộ ứng viên khớp `term` (exact hoặc NFC)
  /** @type {number[]} */
  const matchedIndices = [];
  for (let i = 0; i < list.length; i++) {
    if (isTermMatched(list[i])) {
      matchedIndices.push(i);
    }
  }

  if (matchedIndices.length === 0) return -1;
  if (matchedIndices.length === 1) return matchedIndices[0];

  // Khi có nhiều thẻ trùng `term`: chấm điểm đối khớp đa trường để chọn đúng bản thể thẻ
  let bestIdx = matchedIndices[0];
  let bestScore = -1;

  for (let i = 0; i < matchedIndices.length; i++) {
    const idx = matchedIndices[i];
    const candidate = list[idx];
    let score = candidate.term === cardTerm ? 1 : 0;

    if (refCard) {
      if (candidate === refCard) score += 20;
      if (refDef && normalizeSubKey(candidate.definition) === refDef) {
        score += 4;
      }
      if (refPron && normalizeSubKey(candidate.pronunciation) === refPron) {
        score += 3;
      }
      if (refPos && normalizeSubKey(candidate.partOfSpeech) === refPos) {
        score += 2;
      }
      if (refSino && normalizeSubKey(candidate.sinoViet) === refSino) {
        score += 1;
      }
    }

    if (matchHint?.preferMissing && matchHint.lang && matchHint.dataMode) {
      if (
        computeMissingFields(candidate, matchHint.lang, matchHint.dataMode)
          .length > 0
      ) {
        score += 5;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
};

/**
 * Dựng URL ảnh sạch qua buildSmartImageUrl, tuyệt đối chặn fallback bằng chữ Hán hoặc câu dài
 * @param {any} aiImage
 * @param {any} existingImage
 * @param {string} fallbackTerm
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} dataMode
 * @returns {string}
 */
export const resolveSafeImageFallback = (
  aiImage,
  existingImage,
  fallbackTerm,
  lang,
  dataMode
) => {
  if (checkIsValidImage(aiImage)) return String(aiImage).trim();

  const smartBuilder =
    typeof buildSmartImageUrl === 'function'
      ? buildSmartImageUrl
      : typeof Utils?.buildSmartImageUrl === 'function'
      ? Utils.buildSmartImageUrl
      : null;

  if (!smartBuilder) return '';

  // 1. Ưu tiên chuyển đổi nếu AI hoặc thẻ cũ lưu từ khóa tiếng Anh sạch (không chứa chữ Hán)
  const candidateKeyword =
    (typeof aiImage === 'string' && aiImage.trim()) ||
    (typeof existingImage === 'string' && existingImage.trim()) ||
    '';

  if (candidateKeyword && !/[\u4e00-\u9fa5]/.test(candidateKeyword)) {
    const builtFromKeyword = smartBuilder(candidateKeyword, '', dataMode);
    if (builtFromKeyword) return builtFromKeyword;
  }

  // 2. Chỉ cho phép fallback bằng term ở chế độ Từ vựng Tiếng Anh (cấm tuyệt đối chữ Hán & Câu văn)
  if (
    lang !== 'zh' &&
    dataMode !== 'sentence' &&
    typeof fallbackTerm === 'string' &&
    fallbackTerm.trim() !== '' &&
    !/[\u4e00-\u9fa5]/.test(fallbackTerm)
  ) {
    return smartBuilder('', fallbackTerm, dataMode) || '';
  }

  return '';
};

/**
 * Lọc bỏ các trường nháp/metadata trước khi lưu vào thẻ (chống phình LocalStorage & IndexedDB)
 * @param {any} payload
 * @returns {Record<string, any>}
 */
export const stripTransientAiFields = (payload) => {
  if (!payload || typeof payload !== 'object') return {};
  const { _tokenUsage: _tu, posAnalysis: _pa, image_keyword: _ik, ...cleanData } =
    payload;
  return cleanData;
};

/**
 * Hợp nhất bản vá theo từng trường lên thẻ mới nhất (Field-Level Merge):
 * - Tuyệt đối không ghi đè mất `analysis` hoặc các trường người dùng đã có bằng chuỗi rỗng/null.
 * - Luôn giữ nguyên dữ liệu SRS (`srs_interval`, `srs_due`, `srs_ease`, `srs_rep`).
 * @param {Record<string, any>} prevCard
 * @param {Record<string, any>} patchData
 * @returns {Record<string, any>}
 */
export const mergeCardFieldsSafely = (prevCard, patchData) => {
  if (!prevCard || typeof prevCard !== 'object') return { ...patchData };
  if (!patchData || typeof patchData !== 'object') return prevCard;

  /** @type {Record<string, any>} */
  const merged = { ...prevCard };

  Object.keys(patchData).forEach((key) => {
    const incoming = patchData[key];
    if (incoming === undefined || incoming === null) return;

    // Bảo toàn trường metadata cờ hiệu
    if (key === 'is_enriched') {
      merged.is_enriched = Boolean(prevCard.is_enriched || incoming);
      return;
    }

    // Trường `analysis`: chỉ cập nhật nếu giá trị mới không rỗng (chống mất phân tích ngữ pháp)
    if (key === 'analysis') {
      if (typeof incoming === 'string' && incoming.trim() !== '') {
        merged.analysis = incoming;
      }
      return;
    }

    // Trường `grammar_type`: chấp nhận mảng [] nếu thẻ cũ chưa có mảng hợp lệ; không xóa mảng đã có dữ liệu
    if (key === 'grammar_type') {
      const prevArr = Array.isArray(prevCard.grammar_type)
        ? prevCard.grammar_type
        : [];
      if (Array.isArray(incoming)) {
        if (incoming.length > 0 || prevArr.length === 0) {
          merged.grammar_type = incoming;
        }
      } else if (typeof incoming === 'string' && incoming.trim() !== '') {
        merged.grammar_type = [incoming.trim()];
      }
      return;
    }

    // Trường `image`: chỉ ghi khi URL mới hợp lệ hoặc thẻ cũ chưa có ảnh hợp lệ
    if (key === 'image') {
      if (checkIsValidImage(incoming)) {
        merged.image = String(incoming).trim();
      }
      return;
    }

    // Các trường văn bản khác: không ghi đè dữ liệu hiện có bằng chuỗi rỗng
    if (typeof incoming === 'string') {
      const trimmed = incoming.trim();
      if (trimmed !== '') {
        merged[key] = incoming;
      }
      return;
    }

    merged[key] = incoming;
  });

  return merged;
};

/**
 * Xác định chính xác danh sách thẻ đang hiển thị trên màn hình
 * Ưu tiên tuyệt đối `state.cards` (đã đồng bộ sẵn Shuffle & nguồn ôn tập Sổ tay/Lỗi sai từ useAppLogic)
 * @param {any} state
 * @returns {any[]}
 */
export const getActiveCardsArray = (state) => {
  if (!state) return [];
  if (Array.isArray(state.cards) && state.cards.length > 0) {
    return state.cards;
  }
  const sourceName =
    typeof state.studySourceName === 'string'
      ? state.studySourceName.toLowerCase()
      : '';
  if (sourceName === 'mastered' || sourceName.includes('đã thuộc')) {
    return Array.isArray(state.mastered) ? state.mastered : [];
  }
  if (sourceName === 'incorrect' || sourceName.includes('cần nhớ')) {
    return Array.isArray(state.incorrectList) ? state.incorrectList : [];
  }
  if (state.isStudyingNotebook) {
    return Array.isArray(state.notebook) ? state.notebook : [];
  }
  return Array.isArray(state.cards) ? state.cards : [];
};

// ============================================================================
// TOKEN TRACKER, CẦU NỐI GEMINI API & PHÂN LOẠI LỖI / NGỮ CẢNH
// ============================================================================

/**
 * Cộng dồn tổng số Token an toàn qua Utils.safeLocalStorageSet + chống NaN
 * @param {any} tokenUsage
 * @param {((val: number) => void) | undefined} setTotalTokens
 */
export const safeAddTotalTokens = (tokenUsage, setTotalTokens) => {
  const used = Number(tokenUsage?.totalTokenCount);
  if (!Number.isFinite(used) || used <= 0) return;

  const rawPrev = Number(safeStorageGet('fc_total_tokens'));
  const prevSafe =
    Number.isFinite(rawPrev) && rawPrev > 0 ? Math.floor(rawPrev) : 0;
  const newTotal = prevSafe + Math.floor(used);

  Utils?.safeLocalStorageSet?.('fc_total_tokens', String(newTotal));
  if (typeof setTotalTokens === 'function') {
    setTotalTokens(newTotal);
  }
};

/**
 * Cầu nối gọi trực tiếp ES Module fillCardWithAi đủ 8 tham số (có requestOptions cho Ver 1.3)
 * @param {string} term
 * @param {'en' | 'zh'} lang
 * @param {string} apiKey
 * @param {string[] | null} missingFields
 * @param {'vocab' | 'sentence'} dataMode
 * @param {string[]} levelContext
 * @param {Record<string, any> | null} [existingData=null]
 * @param {Record<string, any> | undefined} [requestOptions=undefined]
 */
export const callFillCardWithAi = async (
  term,
  lang,
  apiKey,
  missingFields,
  dataMode,
  levelContext,
  existingData = null,
  requestOptions = undefined
) => {
  if (typeof fillCardWithAi !== 'function') {
    throw new Error('Không tìm thấy hàm fillCardWithAi trong hệ thống.');
  }
  return await fillCardWithAi(
    term,
    lang,
    apiKey,
    missingFields,
    dataMode,
    levelContext,
    existingData,
    requestOptions
  );
};

/**
 * Helper trích xuất thông điệp lỗi an toàn cho tsc/checkJs
 * @param {unknown} err
 * @returns {string}
 */
export const getErrorMessage = (err) => {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String(
      /** @type {{ message?: any }} */ (err).message || 'Lỗi không xác định'
    );
  }
  return String(err || 'Lỗi không xác định');
};

/**
 * Nhận diện lỗi quá hạn trần 20s từ geminiApi Ver 1.3
 * @param {unknown} err
 * @returns {boolean}
 */
export const isRequestTimeoutError = (err) => {
  if (!err) return false;
  if (
    typeof err === 'object' &&
    'code' in err &&
    /** @type {{ code?: any }} */ (err).code === 'REQUEST_TIMEOUT'
  ) {
    return true;
  }
  const msg = getErrorMessage(err);
  return msg.includes('REQUEST_TIMEOUT');
};

/**
 * Nhận diện lỗi hủy chủ động (AbortController / tắt công tắc / đổi ngữ cảnh)
 * @param {unknown} err
 * @returns {boolean}
 */
export const isAbortError = (err) => {
  if (!err || isRequestTimeoutError(err)) return false;
  if (
    typeof err === 'object' &&
    'name' in err &&
    /** @type {{ name?: any }} */ (err).name === 'AbortError'
  ) {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes('abort') ||
    msg.includes('user toggled off ai') ||
    msg.includes('user stopped enrich')
  );
};

/**
 * Chuẩn hóa khóa ngữ cảnh dùng để phát hiện đổi bộ thẻ / bộ lọc (KHÔNG chứa isShuffle)
 * @param {any} lang
 * @param {any} dataMode
 * @param {any} currentLevel
 * @param {any} currentTopic
 * @param {any} isStudyingNotebook
 * @param {any} studySourceName
 * @returns {string}
 */
export const buildDeckContextKey = (
  lang,
  dataMode,
  currentLevel,
  currentTopic,
  isStudyingNotebook,
  studySourceName
) => {
  const lvlKey = Array.isArray(currentLevel)
    ? [...currentLevel].sort().join(',')
    : String(currentLevel || '');
  const topicKey = Array.isArray(currentTopic)
    ? [...currentTopic].sort().join(',')
    : String(currentTopic || '');
  return [
    normalizeLearningLang(lang),
    normalizeDataMode(dataMode),
    lvlKey,
    topicKey,
    isStudyingNotebook ? '1' : '0',
    String(studySourceName || '')
  ].join('|');
};