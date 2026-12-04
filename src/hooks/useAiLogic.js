// ============================================================================
// FILE 77/86: src/hooks/useAiLogic.js
// NGUỒN GỐC: Tầng 6 - Block 6.2 (AI Logic - Version 1.23)
// PHIÊN BẢN: Ver 1.8
// NGÀY GIỜ NÂNG CẤP: 04/12/2026 - 23:30 (GMT+7)
// NHIỆM VỤ: Cung cấp hook useAiLogic xử lý tự động phát (Auto-Play đa nền tảng
//           xuyên tắt màn hình & chuyển tab), hàng đợi tự động điền Sổ tay và
//           Động cơ Làm giàu Thẻ Đơn luồng 2 Công tắc (V6.0):
//           - Công tắc 1 (`isAiModeLearn`): PA 1 (Dwell 900ms khi đổi thẻ,
//             chạy ngay 0ms khi vừa bật, Finish-In-Flight trần 20s, cửa sổ [0,+1,+2]).
//           - Công tắc 2 (`isAiEnrichAll`): Làm giàu Ngầm Độc lập Hoàn toàn +
//             Vòng lặp Vô hạn (`Continuous Pass Loop`) tự thử lại thẻ nghẽn ở
//             vòng mới, Standby 0% CPU khi đủ 100%, giãn nhịp thông minh
//             `5s -> 15s -> 30s -> 60s` khi gặp vòng trắng tay.
//           Nâng cấp Ver 1.8 (Đại phẫu Ver 2.0 — Vòng lặp Tự hành & Sticky Voice):
//           1. Diệt "Hố đen React `useEffect`" trên Safari iOS khi khóa màn hình:
//              chuyển `runAutoPlay` (nhánh phát nền) sang vòng lặp `while` tự hành
//              chuyển thẻ 0ms ngay trong phiên `BackgroundAudioEngine Ver 2.0`
//              (`currentLoopIndexRef` đồng bộ không hủy phiên khi React commit).
//           2. Hỗ trợ trọn vẹn Phương án 1 (`bgVoice_en` / `bgVoice_zh` khóa cứng
//              1 giọng duy nhất + nhánh `'system'` theo giọng Hệ thống tách riêng
//              `selectedVoice_en` / `selectedVoice_zh`).
//           3. Tích hợp Pre-fetch Blob RAM 0ms (`prefetchText`) cho câu ví dụ
//              mặt sau & thẻ kế tiếp khi cấu hình `bgTtsWorkerUrl` có CORS.
//           4. Thuần ngoại ngữ ('en' | 'zh', KHÔNG đọc tiếng Việt, R06A = 0),
//              theo dõi `localFlipped` cục bộ chống trễ React lúc khóa màn hình.
//           5. Bảo toàn 100% Ver 1.6/1.7 (V6.0 + Vá treo cứng HSK 2 Lớp 1 & Lớp 2):
//              Radar 0/0/0/0, 0 lỗi `tsc --noEmit`, StrictMode-safe và tương thích
//              100% Vitest (`aiEnrichWorker.test.js`) & Playwright (`ai_enrich.spec.js`).
// ============================================================================

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { STORAGE_KEYS, CONFIG_SAMPLES } from '@/config/constants';
import {
  Utils,
  isValidImageUrl,
  buildSmartImageUrl,
  getMasterDataCache,
  setMasterDataCache
} from '@/utils/helpers';
import { FcDB } from '@/services/db';
import { fillCardWithAi } from '@/services/geminiApi';
import {
  BackgroundAudioEngine,
  DEFAULT_BG_VOICE_BY_LANG
} from '@/services/backgroundAudioEngine';

// ============================================================================
// HẰNG SỐ VẬN HÀNH ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG (V6.0)
// ============================================================================
// Giới hạn số lần ngủ đông GLOBAL_PAUSE liên tiếp cho hàng đợi Sổ tay
const MAX_GLOBAL_PAUSE_RETRIES = 4;

// Thời gian nghỉ làm nguội sau mỗi kết quả AI (1.5s)
const ENRICH_COOLDOWN_MS = 1500;

// Trần chờ tối đa hủy cứng cho mỗi request làm giàu ngầm (20s, không retry ngay)
const ENRICH_HARD_TIMEOUT_MS = 20000;

// Độ trễ dừng chân (Dwell Debounce) cho Công tắc 1 (PA 1) khi chuyển thẻ liên tục
const SMART_DWELL_MS = 900;

// Lịch giãn nhịp chuyển vòng khi gặp vòng trắng tay (0 thẻ thành công — Anti-Burn RPD)
const STAGNANT_BACKOFF_SCHEDULE_MS = [5000, 15000, 30000, 60000];

// Ngưỡng thử tối đa khi AI trả về 200 OK nhưng không cải thiện thêm trường nào (F13)
const MAX_ZERO_DELTA_ATTEMPTS = 2;

// Thời gian nghỉ chờ khi đụng cầu dao GLOBAL_PAUSE 429
const GLOBAL_PAUSE_WAIT_MS = 15500;

// Nhịp nhả luồng UI tối thiểu (Macrotask) chống Microtask Starvation khi bỏ qua thẻ không gọi API
const ZERO_FREEZE_YIELD_MS = 50;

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
const IDLE_WORKER_STATUS = {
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

/**
 * Chuẩn hóa mã ngôn ngữ học về 'en' | 'zh'
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
const normalizeLearningLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa chế độ dữ liệu về 'vocab' | 'sentence'
 * @param {any} mode
 * @returns {'vocab' | 'sentence'}
 */
const normalizeDataMode = (mode) =>
  mode === 'sentence' || mode === 'sentences' ? 'sentence' : 'vocab';

/**
 * Chuẩn hóa khóa từ vựng theo Unicode NFC + loại bỏ ký tự gạch chân \u0332
 * @param {any} val
 * @returns {string}
 */
const normalizeTermKey = (val) => {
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
const normalizeSubKey = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

/**
 * Đọc mã giọng phát nền cố định (bgVoice_en / bgVoice_zh) từ cấu hình
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const resolveBgVoiceIdFromSettings = (settingsObj, lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const key = safeLang === 'zh' ? 'bgVoice_zh' : 'bgVoice_en';
  const raw = settingsObj?.[key];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return DEFAULT_BG_VOICE_BY_LANG[safeLang];
};

/**
 * Đọc tên giọng Hệ thống tách riêng theo ngôn ngữ (selectedVoice_en / selectedVoice_zh)
 * có tương thích ngược với khóa `selectedVoice` cũ.
 * @param {Record<string, any> | null | undefined} settingsObj
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const resolveSystemVoiceNameFromSettings = (settingsObj, lang) => {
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
const resolveFallbackVoice = (voices, lang, selectedVoiceName = '') => {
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

/**
 * Tạo định danh ngữ cảnh duy nhất cho thẻ (lang + mode + term NFC + chữ ký nghĩa/phiên âm + số thứ tự trùng)
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} mode
 * @param {any} cardOrTerm
 * @param {number} [occurrenceIndex=0]
 * @returns {string}
 */
const buildCardProcessingKey = (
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
const computeCardOccurrenceIndex = (list, targetIndex, lang, mode) => {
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

/**
 * Đọc an toàn chuỗi từ localStorage
 * @param {string} key
 * @returns {string}
 */
const safeStorageGet = (key) => {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};

/**
 * [V1.23 + F13] Đọc Level trực tiếp từ LocalStorage qua Utils.safeJsonParse
 * @param {any} lang
 * @returns {string[]}
 */
const getDirectLevelContext = (lang) => {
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
const getDynamicQueueDelayMs = (defaultMs = 5000) => {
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
 * [DIỆT F11] Đọc API Key khả dụng 4 tầng tương thích kép:
 * State -> STORAGE_KEYS.API_KEY (fc_gemini_api_key) -> fc_apikey (legacy) -> fc_paid_apikey -> fc_apikey_pool
 * @param {string} [stateApiKey='']
 * @returns {string}
 */
const resolveActiveApiKey = (stateApiKey = '') => {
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

/**
 * Kiểm tra đường dẫn ảnh hợp lệ qua helpers (hỗ trợ http/https/data:image và chặn chuỗi rác)
 * @param {any} val
 * @returns {boolean}
 */
const checkIsValidImage = (val) => {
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
const buildRequiredFields = (lang, dataMode) => {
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
 * [VER 1.5 - DIỆT F1] Tính chính xác các trường còn thiếu của 1 thẻ:
 * - Chặn vòng lặp vô hạn đốt Token trên Câu văn có `grammar_type: []` (AI cố tình trả [] cho câu bình thường).
 * - Nếu thẻ Câu văn đã đủ toàn bộ trường cốt lõi và `grammar_type` là Array (kể cả `[]`), coi như ĐỦ.
 * - Nếu thẻ Câu văn còn thiếu bất kỳ trường cốt lõi nào khác mà `grammar_type` đang rỗng, vẫn xin AI
 *   điền luôn `grammar_type` trong cùng 1 request để không lãng phí Token.
 * @param {Record<string, any> | null | undefined} card
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence'} dataMode
 * @returns {string[]}
 */
const computeMissingFields = (card, lang, dataMode) => {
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
        // Kèm grammar_type vào chung request khi vẫn đang phải gọi AI cho trường cốt lõi khác
        missingCore.push('grammar_type');
      } else if (!isExplicitArray && card.is_enriched !== true) {
        // Chỉ yêu cầu riêng grammar_type khi chưa có mảng [] hợp lệ và chưa từng qua AI làm giàu
        missingCore.push('grammar_type');
      }
    }
  }

  return missingCore;
};

/**
 * [VER 1.6 - LỚP 1] Tìm chỉ mục thẻ chính xác kể cả khi bộ thẻ có nhiều thẻ trùng `term`
 * (từ đa âm / đa nghĩa trong HSK 2+ hoặc 2 dòng trùng tên trong Excel):
 * 1. Ưu tiên tuyệt đối `matchHint.preferredIndex` nếu thẻ tại đó khớp `term` (và không lệch `definition` khi Shuffle).
 * 2. Nếu chỉ có 1 thẻ khớp `term` trong mảng -> trả ngay chỉ mục đó (nhanh tương đương cũ).
 * 3. Nếu có nhiều thẻ trùng `term` -> chấm điểm đối khớp đa trường (`definition`, `pronunciation`, `partOfSpeech`, `sinoViet`)
 *    và ưu tiên thẻ đang thiếu trường (`preferMissing`) để không bao giờ bốc nhầm thẻ đã đủ ở đầu mảng.
 * @param {any[]} list
 * @param {string} cardTerm
 * @param {CardMatchHint | null} [matchHint=null]
 * @returns {number}
 */
const findCardIndex = (list, cardTerm, matchHint = null) => {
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
const resolveSafeImageFallback = (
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
const stripTransientAiFields = (payload) => {
  if (!payload || typeof payload !== 'object') return {};
  const { _tokenUsage: _tu, posAnalysis: _pa, image_keyword: _ik, ...cleanData } =
    payload;
  return cleanData;
};

/**
 * [VER 1.5 - V6.0 FIELD-LEVEL MERGE] Hợp nhất bản vá theo từng trường lên thẻ mới nhất:
 * - Tuyệt đối không ghi đè mất `analysis` hoặc các trường người dùng đã có bằng chuỗi rỗng/null.
 * - Luôn giữ nguyên dữ liệu SRS (`srs_interval`, `srs_due`, `srs_ease`, `srs_rep`).
 * @param {Record<string, any>} prevCard
 * @param {Record<string, any>} patchData
 * @returns {Record<string, any>}
 */
const mergeCardFieldsSafely = (prevCard, patchData) => {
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
 * [DIỆT BUG-2] Xác định chính xác danh sách thẻ đang hiển thị trên màn hình
 * Ưu tiên tuyệt đối `state.cards` (đã đồng bộ sẵn Shuffle & nguồn ôn tập Sổ tay/Lỗi sai từ useAppLogic)
 * @param {any} state
 * @returns {any[]}
 */
const getActiveCardsArray = (state) => {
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

/**
 * Cộng dồn tổng số Token an toàn qua Utils.safeLocalStorageSet + chống NaN
 * @param {any} tokenUsage
 * @param {((val: number) => void) | undefined} setTotalTokens
 */
const safeAddTotalTokens = (tokenUsage, setTotalTokens) => {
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
const callFillCardWithAi = async (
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
const getErrorMessage = (err) => {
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
const isRequestTimeoutError = (err) => {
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
const isAbortError = (err) => {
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
const buildDeckContextKey = (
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

/**
 * Hook quản lý Auto-Play (xuyên tắt màn hình đa nền tảng Ver 2.0) và các tác vụ AI Gemini
 * (Làm giàu thẻ đơn luồng 2 công tắc, Giải thích ngữ pháp, Hàng đợi Sổ tay)
 * @param {Record<string, any>} core
 * @param {import('react').MutableRefObject<any>} latestStateRef
 * @param {Record<string, any>} [callbacks={}]
 */
export const useAiLogic = (core, latestStateRef, callbacks = {}) => {
  const {
    isAutoPlaying,
    currentCardIndex,
    setIsFlipped,
    setIsContentHidden,
    autoPlayTimeoutRef,
    apiKey,
    setIsAiLoading,
    setCards,
    setTotalTokens,
    setNotebook,
    setMastered,
    setIncorrectList,
    aiQueueRef,
    isAiQueueProcessing,
    processingCardsRef,
    lang: coreLang,
    dataMode: coreDataMode,
    currentLevel: coreCurrentLevel,
    currentTopic: coreCurrentTopic,
    viewMode: coreViewMode,
    isAiModeLearn: coreIsAiModeLearn,
    isAiEnrichAll: coreIsAiEnrichAll = false,
    isStudyingNotebook: coreIsStudyingNotebook,
    studySourceName: coreStudySourceName,
    showNotebook: coreShowNotebook = false,
    showManual: coreShowManual = false,
    showApiKeyModal: coreShowApiKeyModal = false,
    showSaveLoadModal: coreShowSaveLoadModal = false,
    showLinkManager: coreShowLinkManager = false
  } = core;

  // Giữ tham chiếu core mới nhất trong Ref (0ms, không bị điểm mù state)
  const coreRef = useRef(core);
  coreRef.current = core;

  // Phong ấn callbacks vào Ref để tránh làm đổi tham chiếu runAutoPlay khi render lại
  const callbacksRef = useRef(callbacks);
  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  // Theo dõi vòng đời mount (StrictMode-safe) & quản lý dọn sạch timer ngủ đông theo kênh
  const isMountedRef = useRef(true);
  /** @type {import('react').MutableRefObject<Set<{ id: ReturnType<typeof setTimeout>, resolve: () => void, channel: 'ai' | 'enrich' | 'dwell' }>>} */
  const activeSleepTimersRef = useRef(new Set());

  // Ref giải phóng Promise treo của wait() & speak() khi dừng/chuyển thẻ
  /** @type {import('react').MutableRefObject<(() => void) | null>} */
  const autoPlayWaitResolveRef = useRef(null);
  /** @type {import('react').MutableRefObject<(() => void) | null>} */
  const autoPlaySpeakResolveRef = useRef(null);

  // Hàng đợi persist sau commit chuẩn React 18 StrictMode (Map khử trùng idempotent)
  /** @type {import('react').MutableRefObject<Map<string, { kind: 'db' | 'ls', key: string, data: any }>>} */
  const pendingPersistMapRef = useRef(new Map());
  const [persistSeq, setPersistSeq] = useState(0);

  // Cờ Auto-Play & Đồng bộ vòng lặp tự hành Ver 2.0 (không chờ React useEffect khi khóa màn hình)
  const isLoopRunning = useRef(false);
  const autoPlaySessionRef = useRef(0);
  const bgLoopActiveRef = useRef(false);
  const currentLoopIndexRef = useRef(-1);

  // ============================================================================
  // STATE & REFS ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG 2 CÔNG TẮC (V6.0)
  // ============================================================================
  const [enrichWorkerStatus, setEnrichWorkerStatus] = useState(
    /** @type {EnrichWorkerStatus} */ (IDLE_WORKER_STATUS)
  );
  const [interactiveBusySeq, setInteractiveBusySeq] = useState(0);

  // Bộ đếm tác vụ AI tương tác (Giải thích ngữ pháp, làm giàu bấm tay, nhập tay, hàng đợi Sổ tay)
  const interactiveAiCountRef = useRef(0);
  const needsResumeCooldownRef = useRef(false);

  // Cổng Tạm dừng mềm (Soft-Pause Gate): Modal nhập liệu/Sổ tay/API Key mở hoặc đang có AI bấm tay
  const isModalBlockingWorker = Boolean(
    coreShowNotebook ||
      coreShowManual ||
      coreShowApiKeyModal ||
      coreShowSaveLoadModal ||
      coreShowLinkManager
  );
  const isModalBlockingRef = useRef(isModalBlockingWorker);
  isModalBlockingRef.current = isModalBlockingWorker;

  const isSoftPausedNow = () =>
    Boolean(isModalBlockingRef.current || interactiveAiCountRef.current > 0);

  const getPauseReasonNow = () => {
    if (coreRef.current?.showNotebook) return 'notebook';
    if (isModalBlockingRef.current) return 'modal';
    if (interactiveAiCountRef.current > 0) return 'interactive';
    return '';
  };

  // Trạng thái nội bộ Worker Đơn luồng
  const isWorkerRunningRef = useRef(false);
  const workerSessionRef = useRef(0);
  /** @type {import('react').MutableRefObject<AbortController | null>} */
  const bgAbortControllerRef = useRef(null);
  /** @type {import('react').MutableRefObject<string | null>} */
  const inFlightEnrichKeyRef = useRef(null);
  /** @type {import('react').MutableRefObject<Promise<boolean> | null>} */
  const inFlightEnrichPromiseRef = useRef(null);

  // Bộ nhớ theo vòng cho Công tắc 2 (Vòng lặp Vô hạn) & Công tắc 1 (PA 1)
  const passNumberRef = useRef(1);
  const passSuccessCountRef = useRef(0);
  const stagnantPassCountRef = useRef(0);
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const passSkippedRef = useRef(new Set());
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const smartSkippedRef = useRef(new Set());

  // [F13] Chống cháy Token cho trường không thể sinh (VD: sinoViet cho "KTV")
  /** @type {import('react').MutableRefObject<Map<string, number>>} */
  const zeroDeltaAttemptsRef = useRef(new Map());
  /** @type {import('react').MutableRefObject<Map<string, string>>} */
  const unfillableSignatureRef = useRef(new Map());

  // [PA 1] Quản lý Dwell 900ms khi đổi thẻ (0ms khi vừa bật Công tắc 1)
  const smartDwellUntilRef = useRef(0);
  const prevSmartModeRef = useRef(false);
  const prevSmartIndexRef = useRef(currentCardIndex);

  // Phát hiện đổi ngữ cảnh để Auto-Stop Công tắc 2 (không tính isShuffle)
  const deckContextKey = buildDeckContextKey(
    coreLang,
    coreDataMode,
    coreCurrentLevel,
    coreCurrentTopic,
    coreIsStudyingNotebook,
    coreStudySourceName
  );
  const prevDeckContextKeyRef = useRef(deckContextKey);
  const prevSoftPausedRef = useRef(false);

  // Helper cập nhật status nhẹ (bỏ qua re-render thừa nếu mọi trường giống hệt)
  const updateWorkerStatus = useCallback(
    /** @param {Partial<EnrichWorkerStatus>} patch */
    (patch) => {
      if (!isMountedRef.current) return;
      setEnrichWorkerStatus((prev) => {
        const next = { ...prev, ...patch };
        if (
          prev.status === next.status &&
          prev.mode === next.mode &&
          prev.passNumber === next.passNumber &&
          prev.completedCount === next.completedCount &&
          prev.totalCount === next.totalCount &&
          prev.skippedInPassCount === next.skippedInPassCount &&
          prev.currentTerm === next.currentTerm &&
          prev.waitSec === next.waitSec &&
          prev.pauseReason === next.pauseReason
        ) {
          return prev;
        }
        return next;
      });
    },
    []
  );

  // Hủy tức thì các timer ngủ đông theo kênh ('ai' | 'enrich' | 'dwell' | 'all')
  const cancelSleepTimersByChannel = useCallback(
    /** @param {'ai' | 'enrich' | 'dwell' | 'all'} channel */
    (channel) => {
      const entries = Array.from(activeSleepTimersRef.current);
      entries.forEach((entry) => {
        if (channel === 'all' || entry.channel === channel) {
          clearTimeout(entry.id);
          activeSleepTimersRef.current.delete(entry);
          entry.resolve();
        }
      });
    },
    []
  );

  // Hủy toàn bộ timer & giải phóng tức thì mọi Promise đang chờ của Auto-Play nhánh cổ điển
  const cancelPendingAutoPlayWait = useCallback(() => {
    if (autoPlayTimeoutRef?.current) {
      clearTimeout(autoPlayTimeoutRef.current);
      autoPlayTimeoutRef.current = null;
    }
    if (autoPlayWaitResolveRef.current) {
      const resolveWait = autoPlayWaitResolveRef.current;
      autoPlayWaitResolveRef.current = null;
      resolveWait();
    }
    if (autoPlaySpeakResolveRef.current) {
      const resolveSpeak = autoPlaySpeakResolveRef.current;
      autoPlaySpeakResolveRef.current = null;
      resolveSpeak();
    }
  }, [autoPlayTimeoutRef]);

  // Hàm ngủ có thể hủy tức thì theo kênh hoặc khi Unmount (0 TS2810)
  const cancellableQueueDelay = useCallback(
    /**
     * @param {number} ms
     * @param {'ai' | 'enrich' | 'dwell'} [channel='ai']
     * @returns {Promise<void>}
     */
    (ms, channel = 'ai') => {
      if (!isMountedRef.current || ms <= 0) return Promise.resolve();
      return /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          /** @type {{ id: ReturnType<typeof setTimeout>, resolve: () => void, channel: 'ai' | 'enrich' | 'dwell' }} */
          const entry = {
            id: /** @type {any} */ (null),
            resolve: () => {},
            channel
          };
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(entry.id);
            activeSleepTimersRef.current.delete(entry);
            resolve(undefined);
          };
          entry.resolve = done;
          entry.id = setTimeout(done, ms);
          activeSleepTimersRef.current.add(entry);
        })
      );
    },
    []
  );

  // Khai báo bắt đầu / kết thúc tác vụ AI tương tác (báo Soft-Pause ngay 0ms cho Worker ngầm)
  const beginInteractiveAi = useCallback(() => {
    interactiveAiCountRef.current += 1;
    needsResumeCooldownRef.current = true;
    cancelSleepTimersByChannel('dwell');
    cancelSleepTimersByChannel('enrich');
    setInteractiveBusySeq((n) => n + 1);
  }, [cancelSleepTimersByChannel]);

  const endInteractiveAi = useCallback(() => {
    interactiveAiCountRef.current = Math.max(0, interactiveAiCountRef.current - 1);
    setInteractiveBusySeq((n) => n + 1);
  }, []);

  // Kiểm tra 1 thẻ có đang bị khóa unfillable (F13) với đúng tập trường thiếu hiện tại hay không
  const isCardUnfillableNow = useCallback(
    /**
     * @param {string} cardKey
     * @param {string[]} missingFields
     * @returns {boolean}
     */
    (cardKey, missingFields) => {
      const savedSig = unfillableSignatureRef.current.get(cardKey);
      if (!savedSig) return false;
      const currentSig = missingFields.join(',');
      if (savedSig !== currentSig) {
        // Người dùng vừa xóa thêm trường khác -> tự động mở khóa để làm giàu lại!
        unfillableSignatureRef.current.delete(cardKey);
        zeroDeltaAttemptsRef.current.delete(cardKey);
        return false;
      }
      return true;
    },
    []
  );

  // Dọn dẹp toàn bộ timers, AbortController, Audio nền & Promise đang chờ khi unmount (StrictMode-safe)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      workerSessionRef.current += 1;
      autoPlaySessionRef.current += 1;
      bgLoopActiveRef.current = false;
      currentLoopIndexRef.current = -1;
      cancelPendingAutoPlayWait();
      BackgroundAudioEngine.stop();
      if (bgAbortControllerRef.current) {
        try {
          bgAbortControllerRef.current.abort('Component unmounted');
        } catch {
          // Bỏ qua lỗi abort an toàn
        }
        bgAbortControllerRef.current = null;
      }
      cancelSleepTimersByChannel('all');
    };
  }, [cancelPendingAutoPlayWait, cancelSleepTimersByChannel]);

  // Thực thi ghi FcDB / Utils.safeLocalStorageSet sau khi React commit xong (StrictMode-safe)
  useEffect(() => {
    if (pendingPersistMapRef.current.size === 0) return;
    const tasks = Array.from(pendingPersistMapRef.current.values());
    pendingPersistMapRef.current.clear();

    tasks.forEach((task) => {
      if (task.kind === 'db') {
        FcDB.set(task.key, task.data).catch((err) => {
          console.warn(`[useAiLogic] Lỗi ghi FcDB (${task.key}):`, err);
        });
      } else if (task.kind === 'ls') {
        Utils?.safeLocalStorageSet?.(task.key, task.data);
      }
    });
  }, [persistSeq]);

  // [VER 1.6 - FIELD-LEVEL MERGE & ZERO BUMP MASTER VERSION & DUPLICATE-TERM SAFE]
  // Đồng bộ dữ liệu thẻ bất biến xuyên 5 kho + Kho Master Lai (RAM Mirror <-> FcDB)
  // TUYỆT ĐỐI KHÔNG gọi `bumpMasterDataVersion()` khi vá thẻ tại chỗ
  const syncCardAcrossPools = useCallback(
    /**
     * @param {string} cardTerm
     * @param {Record<string, any>} patchData
     * @param {string | null} [targetLang=null]
     * @param {string | null} [targetMode=null]
     * @param {CardMatchHint | null} [matchHint=null]
     */
    (
      cardTerm,
      patchData,
      targetLang = null,
      targetMode = null,
      matchHint = null
    ) => {
      if (!cardTerm || !patchData || typeof patchData !== 'object') return;

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const activeLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const activeMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );
      const resolvedLang = targetLang
        ? normalizeLearningLang(targetLang)
        : activeLang;
      const resolvedMode = targetMode
        ? normalizeDataMode(targetMode)
        : activeMode;
      const isSameActiveLang = activeLang === resolvedLang;
      const isSameActiveMode = activeMode === resolvedMode;
      const isReviewMode = Boolean(
        liveCore.isStudyingNotebook ||
          liveState.isStudyingNotebook ||
          liveCore.studySourceName ||
          liveState.studySourceName
      );
      const isShuffleNow = Boolean(liveCore.isShuffle ?? liveState.isShuffle);

      const canOverwriteMainCardsLs =
        isSameActiveLang && isSameActiveMode && !isReviewMode && !isShuffleNow;

      const sampleCfg =
        resolvedLang === 'zh' ? CONFIG_SAMPLES?.zh : CONFIG_SAMPLES?.en;
      const dataStorageKey = sampleCfg?.dataKey || `fc_data_${resolvedLang}`;
      const notebookDbKey = `fc_notebook_${resolvedLang}`;
      const masteredDbKey = `fc_mastered_${resolvedLang}`;
      const incorrectDbKey = `${
        STORAGE_KEYS?.INCORRECT_LIST || 'fc_incorrect_list'
      }_${resolvedLang}`;

      /** @type {CardMatchHint} */
      const activeListHint = {
        preferredIndex:
          typeof matchHint?.preferredIndex === 'number'
            ? matchHint.preferredIndex
            : null,
        referenceCard: matchHint?.referenceCard || null,
        lang: resolvedLang,
        dataMode: resolvedMode,
        preferMissing: Boolean(matchHint?.preferMissing)
      };

      /** @type {CardMatchHint} */
      const crossPoolHint = {
        preferredIndex: null,
        referenceCard: matchHint?.referenceCard || null,
        lang: resolvedLang,
        dataMode: resolvedMode,
        preferMissing: Boolean(matchHint?.preferMissing)
      };

      /**
       * Đẩy tác vụ ghi sau commit vào Map (idempotent dưới StrictMode)
       * @param {'db' | 'ls'} kind
       * @param {string} key
       * @param {any} data
       */
      const enqueuePersist = (kind, key, data) => {
        if (!key) return;
        pendingPersistMapRef.current.set(`${kind}:${key}`, { kind, key, data });
      };

      /**
       * Pure updater dùng Field-Level Merge (không thực thi I/O trực tiếp trong updater)
       * @param {any[]} prev
       * @param {string | null} [dbKey=null]
       * @param {string | null} [lsKey=null]
       * @param {CardMatchHint | null} [listHint=null]
       */
      const updateList = (
        prev,
        dbKey = null,
        lsKey = null,
        listHint = crossPoolHint
      ) => {
        if (!Array.isArray(prev)) return prev;
        const idx = findCardIndex(prev, cardTerm, listHint);
        if (idx === -1) return prev;
        const next = [...prev];
        next[idx] = mergeCardFieldsSafely(next[idx], patchData);
        if (dbKey) enqueuePersist('db', dbKey, next);
        if (lsKey) enqueuePersist('ls', lsKey, next);
        return next;
      };

      if (isSameActiveLang && isMountedRef.current) {
        if (
          (isSameActiveMode || isReviewMode) &&
          typeof setCards === 'function'
        ) {
          setCards((/** @type {any[]} */ prev) =>
            updateList(
              prev,
              null,
              canOverwriteMainCardsLs ? dataStorageKey : null,
              activeListHint
            )
          );
        }
        if (typeof setNotebook === 'function') {
          setNotebook((/** @type {any[]} */ prev) =>
            updateList(prev, notebookDbKey, null, crossPoolHint)
          );
        }
        if (typeof setMastered === 'function') {
          setMastered((/** @type {any[]} */ prev) =>
            updateList(prev, masteredDbKey, null, crossPoolHint)
          );
        }
        if (typeof setIncorrectList === 'function') {
          setIncorrectList((/** @type {any[]} */ prev) =>
            updateList(prev, incorrectDbKey, null, crossPoolHint)
          );
        }
        setPersistSeq((n) => n + 1);
      } else {
        const dbKeysToPatch = [notebookDbKey, masteredDbKey, incorrectDbKey];
        Promise.all(
          dbKeysToPatch.map(async (dbKey) => {
            try {
              const stored = await FcDB.get(dbKey);
              if (!Array.isArray(stored)) return;
              const idx = findCardIndex(stored, cardTerm, crossPoolHint);
              if (idx === -1) return;
              const next = [...stored];
              next[idx] = mergeCardFieldsSafely(next[idx], patchData);
              await FcDB.set(dbKey, next);
            } catch (err) {
              console.warn(
                `[useAiLogic] Lỗi đồng bộ chéo ngôn ngữ (${dbKey}):`,
                err
              );
            }
          })
        ).catch(() => {});
      }

      if (
        !canOverwriteMainCardsLs &&
        Utils?.safeJsonParse &&
        Utils?.safeLocalStorageSet
      ) {
        try {
          const savedFlat = Utils.safeJsonParse(dataStorageKey, null);
          if (Array.isArray(savedFlat) && savedFlat.length > 0) {
            const flatIdx = findCardIndex(savedFlat, cardTerm, crossPoolHint);
            if (flatIdx !== -1) {
              const nextFlat = [...savedFlat];
              nextFlat[flatIdx] = mergeCardFieldsSafely(
                nextFlat[flatIdx],
                patchData
              );
              Utils.safeLocalStorageSet(dataStorageKey, nextFlat);
            }
          }
        } catch (err) {
          console.warn(`[useAiLogic] Lỗi vá cục bộ ${dataStorageKey}:`, err);
        }
      }

      // Đồng bộ bất biến Kho Master Lai (RAM Mirror 0ms <-> IndexedDB) — KHÔNG gọi bumpMasterDataVersion()
      /** @type {'vocab' | 'sentence'} */
      const otherMode = resolvedMode === 'sentence' ? 'vocab' : 'sentence';
      /** @type {Array<'vocab' | 'sentence'>} */
      const modesToSync = isReviewMode
        ? [resolvedMode, otherMode]
        : [resolvedMode];

      (async () => {
        for (const mode of modesToSync) {
          const masterDataKey = `fc_master_data_${resolvedLang}_${mode}`;
          try {
            let masterData = getMasterDataCache(masterDataKey);
            if (
              !masterData ||
              typeof masterData !== 'object' ||
              Array.isArray(masterData)
            ) {
              masterData = await FcDB.get(masterDataKey);
            }
            if (
              !masterData ||
              typeof masterData !== 'object' ||
              Array.isArray(masterData)
            ) {
              continue;
            }

            /** @type {Record<string, any>} */
            const nextMaster = { ...masterData };
            let updatedMaster = false;

            Object.keys(masterData).forEach((levelKey) => {
              const levelArr = masterData[levelKey];
              if (!Array.isArray(levelArr)) return;
              const mIdx = findCardIndex(levelArr, cardTerm, {
                ...crossPoolHint,
                dataMode: mode
              });
              if (mIdx !== -1) {
                const nextLevelArr = [...levelArr];
                nextLevelArr[mIdx] = mergeCardFieldsSafely(
                  nextLevelArr[mIdx],
                  patchData
                );
                nextMaster[levelKey] = nextLevelArr;
                updatedMaster = true;
              }
            });

            if (updatedMaster) {
              setMasterDataCache(masterDataKey, nextMaster);
              await FcDB.set(masterDataKey, nextMaster);
            }
          } catch (err) {
            console.warn(
              `[useAiLogic] Lỗi đồng bộ Kho Master Lai (${masterDataKey}):`,
              err
            );
          }
        }
      })();
    },
    [
      coreDataMode,
      coreLang,
      latestStateRef,
      setCards,
      setIncorrectList,
      setMastered,
      setNotebook
    ]
  );

  // ==================================================================================
  // 1. CÁC HÀM TRÌ HOÃN CHO AUTO-PLAY NHÁNH CỔ ĐIỂN (CHỐNG RÒ RỈ PROMISE TREO)
  // ==================================================================================
  const wait = useCallback(
    /**
     * Hàm đợi an toàn dùng cho AutoPlay nhánh cổ điển (có thể bị ngắt & resolve tức thì)
     * @param {number} ms
     * @returns {Promise<void>}
     */
    (ms) =>
      /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          if (autoPlayTimeoutRef?.current) {
            clearTimeout(autoPlayTimeoutRef.current);
            autoPlayTimeoutRef.current = null;
          }
          if (autoPlayWaitResolveRef.current) {
            const prevResolve = autoPlayWaitResolveRef.current;
            autoPlayWaitResolveRef.current = null;
            prevResolve();
          }

          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            if (autoPlayWaitResolveRef.current === done) {
              autoPlayWaitResolveRef.current = null;
            }
            if (autoPlayTimeoutRef?.current) {
              clearTimeout(autoPlayTimeoutRef.current);
              autoPlayTimeoutRef.current = null;
            }
            resolve(undefined);
          };

          autoPlayWaitResolveRef.current = done;
          const timerId = setTimeout(done, ms);
          if (autoPlayTimeoutRef) {
            autoPlayTimeoutRef.current = timerId;
          }
        })
      ),
    [autoPlayTimeoutRef]
  );

  // ==================================================================================
  // 2. LOGIC AUTO-PLAY ĐA NỀN TẢNG VER 2.0 (VÒNG LẶP `while` TỰ HÀNH + STICKY VOICE)
  // ==================================================================================
  const runAutoPlay = useCallback(async () => {
    if (isLoopRunning.current) return;
    if (!latestStateRef?.current?.isAutoPlaying) return;

    isLoopRunning.current = true;
    const sessionId = ++autoPlaySessionRef.current;

    const liveAtStart = latestStateRef.current;
    const useBackgroundEngine = Boolean(
      liveAtStart?.settings?.backgroundAudioMode !== false &&
        BackgroundAudioEngine.isSupported()
    );
    bgLoopActiveRef.current = useBackgroundEngine;

    const bgToken = useBackgroundEngine
      ? BackgroundAudioEngine.bumpSession()
      : 0;

    const isSessionValid = () =>
      Boolean(
        isMountedRef.current &&
          latestStateRef?.current?.isAutoPlaying &&
          autoPlaySessionRef.current === sessionId &&
          (!useBackgroundEngine ||
            BackgroundAudioEngine.getSessionToken() === bgToken)
      );

    /**
     * Đồng hồ chờ thông minh:
     * - Khi bật Nghe nền: dùng 1 file WAV 60s duy nhất (180Hz, loop=true) chạy bằng timeupdate phần cứng
     * - Khi tắt Nghe nền: dùng wait() cổ điển
     * @param {number} ms
     * @returns {Promise<boolean>}
     */
    const smartWait = async (ms) => {
      if (!isSessionValid()) return false;
      const safeMs = Math.max(0, Number(ms) || 0);
      if (safeMs <= 0) return true;
      if (useBackgroundEngine) {
        const ok = await BackgroundAudioEngine.waitMs(safeMs, bgToken);
        return Boolean(ok && isSessionValid());
      }
      await wait(safeMs);
      return isSessionValid();
    };

    /**
     * Đọc văn bản ngoại ngữ ('en' | 'zh') xuyên tắt màn hình bằng Sticky Single-Voice
     * hoặc qua TTS cổ điển (tuyệt đối KHÔNG đọc tiếng Việt ở mặt sau).
     * @param {string} text
     * @param {'en' | 'zh'} activeLang
     * @param {Record<string, any>} settingsObj
     * @returns {Promise<boolean>}
     */
    const smartSpeakForeign = async (text, activeLang, settingsObj) => {
      if (!isSessionValid()) return false;
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) return true;

      const safeRate =
        typeof settingsObj?.rate === 'number' &&
        Number.isFinite(settingsObj.rate)
          ? settingsObj.rate
          : 0.9;

      if (useBackgroundEngine) {
        const availableVoices = Array.isArray(coreRef.current?.voices)
          ? coreRef.current.voices
          : [];
        const activeBgVoiceId = resolveBgVoiceIdFromSettings(
          settingsObj,
          activeLang
        );
        const selectedSysVoiceName = resolveSystemVoiceNameFromSettings(
          settingsObj,
          activeLang
        );
        const fallbackVoice = resolveFallbackVoice(
          availableVoices,
          activeLang,
          selectedSysVoiceName
        );
        const startTs = Date.now();
        const ok = await BackgroundAudioEngine.speakText(cleanText, {
          lang: activeLang,
          rate: safeRate,
          voiceId: activeBgVoiceId,
          workerUrl: settingsObj?.bgTtsWorkerUrl || '',
          isMuted: Boolean(latestStateRef.current?.isMuted),
          sessionToken: bgToken,
          fallbackVoice,
          keepSessionAlive: true
        });
        if (!ok || !isSessionValid()) return false;

        // Giữ nhịp tối thiểu 1100ms cho các từ rất ngắn để người học kịp nghe rõ
        const elapsed = Date.now() - startTs;
        if (elapsed < 1100) {
          return await smartWait(1100 - elapsed);
        }
        return isSessionValid();
      }

      // Nhánh cổ điển (khi người dùng chủ động tắt backgroundAudioMode)
      const minTimePromise = wait(1500);
      const speakPromise = new Promise((resolve) => {
        let settled = false;
        const finishSpeak = () => {
          if (settled) return;
          settled = true;
          if (autoPlaySpeakResolveRef.current === finishSpeak) {
            autoPlaySpeakResolveRef.current = null;
          }
          resolve('done');
        };
        autoPlaySpeakResolveRef.current = finishSpeak;

        if (typeof callbacksRef.current?.speak === 'function') {
          callbacksRef.current.speak(cleanText, null, null, finishSpeak);
        } else {
          finishSpeak();
        }
      });

      const dynamicTimeoutMs = Math.max(10000, cleanText.length * 150);
      /** @type {ReturnType<typeof setTimeout> | null} */
      let speakTimeoutId = null;
      const timeoutPromise = new Promise((resolve) => {
        speakTimeoutId = setTimeout(() => resolve('timeout'), dynamicTimeoutMs);
      });

      try {
        await Promise.all([
          Promise.race([speakPromise, timeoutPromise]),
          minTimePromise
        ]);
      } finally {
        if (speakTimeoutId) clearTimeout(speakTimeoutId);
        autoPlaySpeakResolveRef.current = null;
      }

      return isSessionValid();
    };

    try {
      let loopIndex =
        typeof liveAtStart?.currentCardIndex === 'number' &&
        liveAtStart.currentCardIndex >= 0
          ? liveAtStart.currentCardIndex
          : 0;
      let localFlipped = Boolean(liveAtStart?.isFlipped);

      const syncFlipState = (nextFlipped) => {
        localFlipped = Boolean(nextFlipped);
        if (latestStateRef?.current) {
          latestStateRef.current.isFlipped = localFlipped;
        }
        setIsFlipped(localFlipped);
      };

      // Vòng lặp tự hành cho nhánh phát nền (KHÔNG chờ React useEffect khi Safari khóa màn hình!)
      // Nhánh cổ điển chạy đúng 1 vòng rồi thoát để nhường useEffect như cũ.
      while (isSessionValid()) {
        const live = latestStateRef.current;
        const settings = live.settings || {};
        const activeDeck = getActiveCardsArray(live);
        const totalCards = activeDeck.length;

        if (totalCards === 0) {
          break;
        }

        if (loopIndex < 0 || loopIndex >= totalCards) {
          loopIndex = 0;
        }
        currentLoopIndexRef.current = loopIndex;

        const card = activeDeck[loopIndex];
        if (!card) break;

        const activeLang = BackgroundAudioEngine.resolveForeignAudioLang(
          live.lang ?? coreRef.current?.lang,
          card.term || ''
        );
        const activeBgVoiceId = resolveBgVoiceIdFromSettings(
          settings,
          activeLang
        );
        const cleanWorkerUrl =
          typeof settings?.bgTtsWorkerUrl === 'string'
            ? settings.bgTtsWorkerUrl.trim()
            : '';

        // Cập nhật thông tin Màn hình khóa / Notification / Tai nghe Bluetooth
        if (useBackgroundEngine) {
          const artistParts = [];
          if (card.pronunciation) artistParts.push(String(card.pronunciation));
          if (card.definition) artistParts.push(String(card.definition));
          const sourceLabel = live.studySourceName
            ? String(live.studySourceName)
            : activeLang === 'zh'
            ? 'Tiếng Trung'
            : 'Tiếng Anh';

          BackgroundAudioEngine.updateMediaMetadata({
            title: String(card.term || 'Flashcard 3D'),
            artist: artistParts.join(' • ') || sourceLabel,
            album: `Thẻ ${loopIndex + 1}/${totalCards} • ${sourceLabel}`,
            artworkUrl: checkIsValidImage(card.image) ? String(card.image) : '',
            lang: activeLang
          });
        }

        // Helper tính bước chuyển sang thẻ tiếp theo (tự hành trong vòng lặp while)
        const advanceToNextCard = () => {
          const nextIdx = totalCards > 0 ? (loopIndex + 1) % totalCards : 0;

          if (useBackgroundEngine) {
            currentLoopIndexRef.current = nextIdx;
            if (latestStateRef?.current) {
              latestStateRef.current.currentCardIndex = nextIdx;
            }
            if (
              typeof callbacksRef.current?.advanceCardForBackground ===
              'function'
            ) {
              const returnedIdx =
                callbacksRef.current.advanceCardForBackground(1);
              if (
                typeof returnedIdx === 'number' &&
                Number.isInteger(returnedIdx) &&
                returnedIdx >= 0
              ) {
                currentLoopIndexRef.current = returnedIdx;
                if (latestStateRef?.current) {
                  latestStateRef.current.currentCardIndex = returnedIdx;
                }
                loopIndex = returnedIdx;
                return;
              }
            } else if (
              typeof coreRef.current?.setCurrentCardIndex === 'function'
            ) {
              coreRef.current.setCurrentCardIndex(nextIdx);
            }
            loopIndex = nextIdx;
          } else {
            isLoopRunning.current = false;
            if (typeof callbacksRef.current?.handleNext === 'function') {
              callbacksRef.current.handleNext();
            }
          }
        };

        // --- KIỂM TRA SRS ---
        if (
          settings?.srsEnabled !== false &&
          card.srs_due &&
          card.srs_due > Date.now()
        ) {
          const nowTs = Date.now();
          const hasAnyDueCard = activeDeck.some(
            (c) => !c?.srs_due || c.srs_due <= nowTs
          );
          const skipDelayMs =
            useBackgroundEngine && hasAnyDueCard ? 200 : 2000;
          const waited = await smartWait(skipDelayMs);
          if (!waited || !isSessionValid()) break;

          advanceToNextCard();
          if (!useBackgroundEngine) return;
          continue;
        }

        const textToSpeak = String(card.term || '').trim();
        const repeatCount = Math.max(1, Number(settings?.repeatCount) || 1);
        const isDefFirst = settings?.startSide === 'def';
        const shouldReadBackExample = Boolean(settings?.autoReadBackExample);
        const foreignExampleText = shouldReadBackExample
          ? BackgroundAudioEngine.extractForeignExampleText(
              card.example,
              activeLang,
              textToSpeak
            )
          : '';

        // Pre-fetch Blob RAM 0ms cho câu ví dụ mặt sau & thẻ kế tiếp (khi có Worker CORS)
        if (
          useBackgroundEngine &&
          cleanWorkerUrl &&
          activeBgVoiceId !== 'system'
        ) {
          if (foreignExampleText) {
            BackgroundAudioEngine.prefetchText(foreignExampleText, {
              lang: activeLang,
              voiceId: activeBgVoiceId,
              workerUrl: cleanWorkerUrl
            }).catch(() => {});
          }
          if (totalCards > 1) {
            const upcomingCard = activeDeck[(loopIndex + 1) % totalCards];
            if (upcomingCard?.term) {
              const nextLang = BackgroundAudioEngine.resolveForeignAudioLang(
                live.lang ?? coreRef.current?.lang,
                upcomingCard.term
              );
              const nextBgVoiceId = resolveBgVoiceIdFromSettings(
                settings,
                nextLang
              );
              if (nextBgVoiceId !== 'system') {
                BackgroundAudioEngine.prefetchText(String(upcomingCard.term), {
                  lang: nextLang,
                  voiceId: nextBgVoiceId,
                  workerUrl: cleanWorkerUrl
                }).catch(() => {});
              }
            }
          }
        }

        // --- VÒNG LẶP LẠI CỦA 1 THẺ ---
        for (let i = 0; i < repeatCount; i++) {
          if (!isSessionValid()) break;

          // 1. Reset về mặt trước
          setIsContentHidden(false);
          if (localFlipped || latestStateRef.current.isFlipped) {
            syncFlipState(false);
            if (!(await smartWait(600))) break;
          }

          if (!isSessionValid()) break;

          if (isDefFirst) {
            // Chế độ "Nghĩa trước -> Từ sau" (KHÔNG đọc tiếng Việt)
            if (!(await smartWait(settings?.delayAfterRead || 1000))) break;

            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(true);
              if (!(await smartWait(600))) break;
            }

            if (!(await smartSpeakForeign(textToSpeak, activeLang, settings))) {
              break;
            }

            if (foreignExampleText) {
              if (!(await smartWait(350))) break;
              if (
                !(await smartSpeakForeign(
                  foreignExampleText,
                  activeLang,
                  settings
                ))
              ) {
                break;
              }
            }

            if (!(await smartWait(settings?.delayFlip || 2000))) break;
          } else {
            // Chế độ mặc định "Từ trước -> Nghĩa sau"
            if (!(await smartSpeakForeign(textToSpeak, activeLang, settings))) {
              break;
            }

            if (!(await smartWait(settings?.delayAfterRead || 1000))) break;

            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(true);
              if (!(await smartWait(600))) break;

              if (foreignExampleText) {
                if (
                  !(await smartSpeakForeign(
                    foreignExampleText,
                    activeLang,
                    settings
                  ))
                ) {
                  break;
                }
              }

              if (!(await smartWait(settings?.delayFlip || 2000))) break;
            } else {
              if (foreignExampleText) {
                if (
                  !(await smartSpeakForeign(
                    foreignExampleText,
                    activeLang,
                    settings
                  ))
                ) {
                  break;
                }
              }
              if (!(await smartWait(settings?.delayFlip || 2000))) break;
            }
          }

          // 4. Nghỉ giữa các lần lặp
          if (i < repeatCount - 1) {
            if (!isSessionValid()) break;
            if (!latestStateRef.current.isFlipLocked) {
              syncFlipState(false);
              if (!(await smartWait(600))) break;
            }
            if (!(await smartWait(800))) break;
          }
        }

        // --- CHUYỂN THẺ ---
        if (!isSessionValid()) break;

        if (localFlipped || latestStateRef.current.isFlipped) {
          syncFlipState(false);
          if (!(await smartWait(600))) break;
        }
        if (!(await smartWait(settings?.delayNext || 1500))) break;
        if (!isSessionValid()) break;

        advanceToNextCard();
        if (!useBackgroundEngine) {
          return;
        }
      }
    } catch (e) {
      console.error('AutoPlay Error:', e);
    } finally {
      if (autoPlaySessionRef.current === sessionId) {
        isLoopRunning.current = false;
        bgLoopActiveRef.current = false;
      }
    }
  }, [latestStateRef, setIsFlipped, setIsContentHidden, wait]);

  // [EFFECT MASTER] - Đồng bộ chuẩn với vòng lặp tự hành Ver 2.0 (không cắt phiên khi tự chuyển thẻ)
  useEffect(() => {
    if (isAutoPlaying) {
      // Nếu vòng lặp nền tự hành ĐANG CHẠY và React vừa commit đúng chỉ số thẻ nội bộ -> GIỮ NGUYÊN PHIÊN!
      if (
        isLoopRunning.current &&
        bgLoopActiveRef.current &&
        currentCardIndex === currentLoopIndexRef.current
      ) {
        return undefined;
      }

      // Người dùng vừa bấm Play hoặc chủ động bấm Next/Prev/Jump/Màn hình khóa -> chuyển ngay sang thẻ mới
      cancelPendingAutoPlayWait();
      autoPlaySessionRef.current += 1;
      isLoopRunning.current = false;
      bgLoopActiveRef.current = false;
      currentLoopIndexRef.current = currentCardIndex;
      runAutoPlay();
      return undefined;
    }

    cancelPendingAutoPlayWait();
    autoPlaySessionRef.current += 1;
    isLoopRunning.current = false;
    bgLoopActiveRef.current = false;
    currentLoopIndexRef.current = -1;
    setIsContentHidden(false);
    BackgroundAudioEngine.stop();
    if (typeof callbacksRef.current?.stopSpeaking === 'function') {
      callbacksRef.current.stopSpeaking();
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAutoPlaying, currentCardIndex]);

  // ==================================================================================
  // 3. HÀNG ĐỢI AI CHO SỔ TAY (PRIORITY: 'high')
  // ==================================================================================
  const processAiQueue = useCallback(async () => {
    if (!isAiQueueProcessing || !aiQueueRef) return;
    if (isAiQueueProcessing.current) return;
    isAiQueueProcessing.current = true;

    let consecutiveFailures = 0;
    let globalPauseRetries = 0;
    let abortRetries = 0;

    beginInteractiveAi();
    try {
      while (isMountedRef.current && aiQueueRef.current.length > 0) {
        const term = aiQueueRef.current[0];
        const currentApiKey = resolveActiveApiKey(apiKey);
        const liveCore = coreRef.current || {};
        const liveState = latestStateRef?.current || {};
        const reqLang = normalizeLearningLang(
          liveCore.lang ?? liveState.lang ?? coreLang
        );
        const reqMode = normalizeDataMode(
          liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
        );

        let shouldDelay = false;
        let shouldRemove = true;
        let customDelayMs = 0;

        try {
          if (!currentApiKey) {
            continue;
          }
          const currentNotebook = Array.isArray(liveState?.notebook)
            ? liveState.notebook
            : Array.isArray(liveCore?.notebook)
            ? liveCore.notebook
            : [];
          const noteIdx = findCardIndex(currentNotebook, term, {
            lang: reqLang,
            dataMode: reqMode,
            preferMissing: true
          });
          const noteCard = noteIdx !== -1 ? currentNotebook[noteIdx] : null;

          const missingFields = computeMissingFields(
            noteCard,
            reqLang,
            reqMode
          );

          if (missingFields.length === 0) {
            continue;
          }

          shouldDelay = true;
          const levelContext = getDirectLevelContext(reqLang);

          const res = await callFillCardWithAi(
            term,
            reqLang,
            currentApiKey,
            missingFields,
            reqMode,
            levelContext,
            noteCard || null,
            { priority: 'high' }
          );

          if (!isMountedRef.current) break;

          if (res && typeof res === 'object') {
            safeAddTotalTokens(res._tokenUsage, setTotalTokens);
            const cleanRes = stripTransientAiFields(res);

            if (missingFields.includes('image')) {
              const safeImg = resolveSafeImageFallback(
                cleanRes.image,
                noteCard?.image,
                term,
                reqLang,
                reqMode
              );
              if (safeImg) {
                cleanRes.image = safeImg;
              } else {
                delete cleanRes.image;
              }
            }

            if (
              reqMode === 'sentence' &&
              !Array.isArray(cleanRes.grammar_type)
            ) {
              cleanRes.grammar_type = Array.isArray(noteCard?.grammar_type)
                ? noteCard.grammar_type
                : [];
            }

            syncCardAcrossPools(
              term,
              {
                ...cleanRes,
                ai_explanation:
                  cleanRes.example || noteCard?.example || 'Enriched',
                is_enriched: true
              },
              reqLang,
              reqMode,
              {
                referenceCard: noteCard || null,
                preferMissing: true
              }
            );
          }

          consecutiveFailures = 0;
          globalPauseRetries = 0;
          abortRetries = 0;
        } catch (e) {
          const errMsg = getErrorMessage(e);
          if (isAbortError(e)) {
            abortRetries++;
            if (abortRetries <= 2) {
              shouldRemove = false;
              customDelayMs = 1200;
            } else {
              shouldDelay = false;
            }
          } else if (errMsg.includes('GLOBAL_PAUSE')) {
            globalPauseRetries++;
            if (globalPauseRetries >= MAX_GLOBAL_PAUSE_RETRIES) {
              if (typeof callbacksRef.current?.showToast === 'function') {
                callbacksRef.current.showToast(
                  'Máy chủ AI đang giới hạn tần suất (429) kéo dài. Đã tạm dừng tự động điền sổ tay!',
                  'error'
                );
              }
              aiQueueRef.current = [];
              break;
            }
            shouldRemove = false;
            customDelayMs = GLOBAL_PAUSE_WAIT_MS;
          } else {
            shouldDelay = true;
            console.warn(`Auto-fill skipped for ${term}:`, e);
            consecutiveFailures++;
            if (consecutiveFailures >= 3) {
              if (typeof callbacksRef.current?.showToast === 'function') {
                callbacksRef.current.showToast(
                  'Máy chủ AI quá tải. Đã dừng tự động điền sổ tay!',
                  'error'
                );
              }
              aiQueueRef.current = [];
              break;
            }
          }
        } finally {
          if (shouldRemove) {
            const idxInQueue = aiQueueRef.current.indexOf(term);
            if (idxInQueue !== -1) {
              aiQueueRef.current.splice(idxInQueue, 1);
            }
          }
          if (isMountedRef.current && aiQueueRef.current.length > 0) {
            if (customDelayMs > 0) {
              await cancellableQueueDelay(customDelayMs, 'ai');
            } else if (shouldDelay) {
              await cancellableQueueDelay(getDynamicQueueDelayMs(5000), 'ai');
            }
          }
        }
      }
    } finally {
      isAiQueueProcessing.current = false;
      endInteractiveAi();
    }
  }, [
    aiQueueRef,
    apiKey,
    beginInteractiveAi,
    cancellableQueueDelay,
    coreDataMode,
    coreLang,
    endInteractiveAi,
    isAiQueueProcessing,
    latestStateRef,
    setTotalTokens,
    syncCardAcrossPools
  ]);

  // ==================================================================================
  // 4. LOGIC LÀM GIÀU THẺ & GIẢI THÍCH NGỮ PHÁP (HỖ TRỢ PRIORITY, DEDUPE & DELTA)
  // ==================================================================================
  /**
   * Làm giàu 1 thẻ đơn lẻ (dùng chung cho bấm thủ công `priority: 'high'` & Worker ngầm `priority: 'background'`)
   * @param {any} indexOrCardOrEvent
   * @param {boolean} [silent=false]
   * @param {Record<string, any> | undefined} [workerOptions=undefined]
   * @returns {Promise<boolean>}
   */
  const handleAiEnrichCard = useCallback(
    async (indexOrCardOrEvent, silent = false, workerOptions = undefined) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (!silent && typeof notify === 'function') {
          notify('Chưa có API Key!', 'error');
        }
        return false;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const state = { ...liveCore, ...liveState };
      const reqLang = normalizeLearningLang(
        workerOptions?.lang ?? liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        workerOptions?.dataMode ??
          liveCore.dataMode ??
          liveState.dataMode ??
          coreDataMode
      );
      const activeArr = getActiveCardsArray(state);

      /** @type {string | null} */
      let cardTerm = null;
      /** @type {number | null} */
      let preferredIndex =
        typeof workerOptions?.cardIndex === 'number' &&
        Number.isInteger(workerOptions.cardIndex)
          ? workerOptions.cardIndex
          : null;
      /** @type {Record<string, any> | null} */
      let referenceCard =
        workerOptions?.targetCard &&
        typeof workerOptions.targetCard === 'object'
          ? workerOptions.targetCard
          : null;

      if (typeof indexOrCardOrEvent === 'number') {
        preferredIndex = indexOrCardOrEvent;
        const atIdx = activeArr[indexOrCardOrEvent] || null;
        if (!referenceCard && atIdx) referenceCard = atIdx;
        cardTerm = atIdx?.term || null;
      } else if (
        indexOrCardOrEvent &&
        typeof indexOrCardOrEvent === 'object' &&
        indexOrCardOrEvent.term
      ) {
        cardTerm = String(indexOrCardOrEvent.term);
        if (!referenceCard) referenceCard = indexOrCardOrEvent;
      } else {
        const idx =
          typeof state.currentCardIndex === 'number'
            ? state.currentCardIndex
            : 0;
        if (preferredIndex === null) preferredIndex = idx;
        const atIdx = activeArr[idx] || null;
        if (!referenceCard && atIdx) referenceCard = atIdx;
        cardTerm = atIdx?.term || null;
      }

      if (!cardTerm) {
        if (!silent && typeof notify === 'function') {
          notify('Không xác định được từ vựng!', 'error');
        }
        return false;
      }

      const initialMatchIdx = findCardIndex(activeArr, cardTerm, {
        preferredIndex,
        referenceCard,
        lang: reqLang,
        dataMode: reqMode,
        preferMissing: true
      });
      const resolvedCardObj =
        initialMatchIdx !== -1 ? activeArr[initialMatchIdx] : referenceCard;
      const occIdx =
        initialMatchIdx !== -1
          ? computeCardOccurrenceIndex(
              activeArr,
              initialMatchIdx,
              reqLang,
              reqMode
            )
          : 0;

      const processingKey =
        typeof workerOptions?.cardKey === 'string' && workerOptions.cardKey
          ? workerOptions.cardKey
          : buildCardProcessingKey(
              reqLang,
              reqMode,
              resolvedCardObj || cardTerm,
              occIdx
            );

      // [V6.0 DEDUPLICATE] Nếu bấm làm giàu thủ công ĐÚNG thẻ Worker ngầm đang bay -> gộp chờ, 0 tốn đúp Token!
      if (
        !silent &&
        inFlightEnrichKeyRef.current === processingKey &&
        inFlightEnrichPromiseRef.current
      ) {
        if (isMountedRef.current) setIsAiLoading(true);
        try {
          const hit = await inFlightEnrichPromiseRef.current;
          if (typeof notify === 'function') {
            notify(
              hit ? 'Đã bổ sung thông tin cơ bản!' : 'Thẻ đã đầy đủ!',
              'success'
            );
          }
          return hit;
        } catch (err) {
          if (typeof notify === 'function') {
            notify('Lỗi AI: ' + getErrorMessage(err), 'error');
          }
          return false;
        } finally {
          if (isMountedRef.current) setIsAiLoading(false);
        }
      }

      if (processingCardsRef?.current?.has(processingKey)) {
        if (!silent && typeof notify === 'function') {
          notify('Đang xử lý từ này...', 'info');
        }
        return false;
      }

      processingCardsRef?.current?.add(processingKey);
      if (!silent) {
        beginInteractiveAi();
        if (isMountedRef.current) setIsAiLoading(true);
      }

      const executeTask = async () => {
        const freshCore = coreRef.current || {};
        const freshState = { ...freshCore, ...(latestStateRef?.current || {}) };
        const freshArr = getActiveCardsArray(freshState);
        const matchIdx = findCardIndex(freshArr, cardTerm, {
          preferredIndex:
            initialMatchIdx !== -1 ? initialMatchIdx : preferredIndex,
          referenceCard: resolvedCardObj || referenceCard,
          lang: reqLang,
          dataMode: reqMode,
          preferMissing: true
        });
        const currentCard =
          matchIdx !== -1 ? freshArr[matchIdx] : resolvedCardObj || null;
        const missingFields = computeMissingFields(
          currentCard,
          reqLang,
          reqMode
        );

        // Trả về false nếu thẻ đã đầy đủ -> Worker ngầm lướt qua, 0 Token
        if (missingFields.length === 0) {
          if (!silent && typeof notify === 'function') {
            notify('Thẻ đã đầy đủ!', 'success');
          }
          return false;
        }

        const levelContext = getDirectLevelContext(reqLang);

        const requestOptions = silent
          ? {
              priority: 'background',
              signal: workerOptions?.signal,
              timeoutMs: workerOptions?.timeoutMs ?? ENRICH_HARD_TIMEOUT_MS,
              skipRetryOnTimeout: true,
              skipPostDelay: true
            }
          : {
              priority: 'high',
              skipPostDelay: false
            };

        const enriched = await callFillCardWithAi(
          cardTerm,
          reqLang,
          effectiveKey,
          missingFields,
          reqMode,
          levelContext,
          currentCard || null,
          requestOptions
        );

        if (!enriched || typeof enriched !== 'object') {
          throw new Error('AI trả về dữ liệu rỗng.');
        }

        safeAddTotalTokens(enriched._tokenUsage, setTotalTokens);
        const cleanEnriched = stripTransientAiFields(enriched);

        if (missingFields.includes('image')) {
          const safeImg = resolveSafeImageFallback(
            cleanEnriched.image,
            currentCard?.image,
            cardTerm,
            reqLang,
            reqMode
          );
          if (safeImg) {
            cleanEnriched.image = safeImg;
          } else {
            delete cleanEnriched.image;
          }
        }

        if (reqMode === 'sentence') {
          if (!Array.isArray(cleanEnriched.grammar_type)) {
            if (
              typeof cleanEnriched.grammar_type === 'string' &&
              cleanEnriched.grammar_type.trim() !== ''
            ) {
              cleanEnriched.grammar_type = [cleanEnriched.grammar_type.trim()];
            } else {
              cleanEnriched.grammar_type = Array.isArray(
                currentCard?.grammar_type
              )
                ? currentCard.grammar_type
                : [];
            }
          }
        }

        const enrichedData = {
          ...cleanEnriched,
          ai_explanation:
            cleanEnriched.example || currentCard?.example || 'Enriched',
          is_enriched: true
        };

        // [F13] Đo tiến triển Delta sau khi hợp nhất để chống cháy Token trên trường không tồn tại
        const simulatedMerged = mergeCardFieldsSafely(
          currentCard || { term: cardTerm },
          enrichedData
        );
        const remainingAfter = computeMissingFields(
          simulatedMerged,
          reqLang,
          reqMode
        );
        if (typeof workerOptions?.onDeltaEvaluated === 'function') {
          workerOptions.onDeltaEvaluated({
            beforeMissing: missingFields,
            afterMissing: remainingAfter
          });
        }

        syncCardAcrossPools(cardTerm, enrichedData, reqLang, reqMode, {
          preferredIndex: matchIdx !== -1 ? matchIdx : preferredIndex,
          referenceCard: currentCard || resolvedCardObj || referenceCard,
          preferMissing: true
        });

        if (!silent && typeof notify === 'function') {
          notify('Đã bổ sung thông tin cơ bản!', 'success');
        }
        return true;
      };

      const taskPromise = executeTask();
      if (silent) {
        inFlightEnrichKeyRef.current = processingKey;
        inFlightEnrichPromiseRef.current = taskPromise;
      }

      try {
        return await taskPromise;
      } catch (e) {
        if (!silent && typeof notify === 'function') {
          notify('Lỗi AI: ' + getErrorMessage(e), 'error');
        }
        if (silent) {
          throw e;
        }
        return false;
      } finally {
        processingCardsRef?.current?.delete(processingKey);
        if (silent && inFlightEnrichKeyRef.current === processingKey) {
          inFlightEnrichKeyRef.current = null;
          inFlightEnrichPromiseRef.current = null;
        }
        if (!silent) {
          if (isMountedRef.current) setIsAiLoading(false);
          endInteractiveAi();
        }
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      processingCardsRef,
      setIsAiLoading,
      setTotalTokens,
      syncCardAcrossPools
    ]
  );

  /**
   * Giải thích ngữ pháp mặt sau thẻ (luôn mang priority: 'high' chen đầu hàng đợi & báo Soft-Pause)
   * @param {number} [index]
   */
  const handleExplainGrammar = useCallback(
    async (index) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (typeof notify === 'function') notify('Cần API Key!', 'warning');
        return;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const state = { ...liveCore, ...liveState };
      const reqLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );
      const activeArr = getActiveCardsArray(state);
      const targetIdx =
        typeof index === 'number' ? index : state.currentCardIndex;
      const targetCard = activeArr[targetIdx];
      const cardTerm = targetCard?.term;

      if (!cardTerm) return;

      beginInteractiveAi();
      if (isMountedRef.current) setIsAiLoading(true);
      try {
        const levelContext = getDirectLevelContext(reqLang);

        const result = await callFillCardWithAi(
          cardTerm,
          reqLang,
          effectiveKey,
          ['analysis'],
          reqMode,
          levelContext,
          targetCard || null,
          { priority: 'high' }
        );

        if (result?.analysis) {
          safeAddTotalTokens(result._tokenUsage, setTotalTokens);
          syncCardAcrossPools(
            cardTerm,
            { analysis: result.analysis },
            reqLang,
            reqMode,
            {
              preferredIndex: targetIdx,
              referenceCard: targetCard || null,
              preferMissing: false
            }
          );
          if (typeof notify === 'function') notify('Phân tích xong!', 'success');
        }
      } catch (e) {
        if (typeof notify === 'function') {
          notify('Lỗi AI: ' + getErrorMessage(e), 'error');
        }
      } finally {
        if (isMountedRef.current) setIsAiLoading(false);
        endInteractiveAi();
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      setIsAiLoading,
      setTotalTokens,
      syncCardAcrossPools
    ]
  );

  /**
   * AI tự điền trong hộp thoại Nhập thủ công (priority: 'high')
   * @param {string} term
   * @param {Record<string, any> | null} [existingData=null]
   * @returns {Promise<Record<string, any> | null>}
   */
  const handleManualAiFill = useCallback(
    async (term, existingData = null) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (typeof notify === 'function') notify('Cần API Key!', 'warning');
        return null;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const reqLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );

      beginInteractiveAi();
      if (isMountedRef.current) setIsAiLoading(true);
      try {
        const levelContext = getDirectLevelContext(reqLang);

        const res = await callFillCardWithAi(
          term,
          reqLang,
          effectiveKey,
          null,
          reqMode,
          levelContext,
          existingData,
          { priority: 'high' }
        );

        if (res && typeof res === 'object') {
          safeAddTotalTokens(res._tokenUsage, setTotalTokens);
          const cleanRes = stripTransientAiFields(res);
          const safeImg = resolveSafeImageFallback(
            cleanRes.image,
            existingData?.image,
            term,
            reqLang,
            reqMode
          );
          if (safeImg) {
            cleanRes.image = safeImg;
          } else {
            delete cleanRes.image;
          }
          return cleanRes;
        }
        return null;
      } catch (e) {
        if (typeof notify === 'function') notify(getErrorMessage(e), 'error');
        return null;
      } finally {
        if (isMountedRef.current) setIsAiLoading(false);
        endInteractiveAi();
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      setIsAiLoading,
      setTotalTokens
    ]
  );

  // ==================================================================================
  // 5. ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG 2 CÔNG TẮC (V6.0 CONTINUOUS PASS + PA 1 + SOFT-PAUSE)
  // ==================================================================================

  // Helper thống kê nhanh tiến độ bộ thẻ hiện tại (O(N), < 0.5ms, hỗ trợ thẻ trùng `term`)
  const inspectDeckProgress = useCallback(() => {
    const liveCore = coreRef.current || {};
    const liveState = { ...liveCore, ...(latestStateRef?.current || {}) };
    const activeCards = getActiveCardsArray(liveState);
    const reqLang = normalizeLearningLang(liveCore.lang ?? liveState.lang);
    const reqMode = normalizeDataMode(liveCore.dataMode ?? liveState.dataMode);

    let missingCount = 0;
    let enrichableCount = 0;
    /** @type {{ card: any, cardIndex: number, cardKey: string, missing: string[] } | null} */
    let firstUnskippedMissingCard = null;
    /** @type {Map<string, number>} */
    const seenBaseSigCounts = new Map();

    for (let i = 0; i < activeCards.length; i++) {
      const card = activeCards[i];
      if (!card?.term) continue;

      const baseSig = buildCardProcessingKey(reqLang, reqMode, card, 0);
      const occIdx = seenBaseSigCounts.get(baseSig) || 0;
      seenBaseSigCounts.set(baseSig, occIdx + 1);

      const missing = computeMissingFields(card, reqLang, reqMode);
      if (missing.length === 0) continue;

      const cardKey = buildCardProcessingKey(reqLang, reqMode, card, occIdx);
      if (isCardUnfillableNow(cardKey, missing)) continue;

      missingCount += 1;
      enrichableCount += 1;
      if (!firstUnskippedMissingCard && !passSkippedRef.current.has(cardKey)) {
        firstUnskippedMissingCard = { card, cardIndex: i, cardKey, missing };
      }
    }

    const totalCount = activeCards.length;
    const completedCount = Math.max(0, totalCount - missingCount);

    return {
      activeCards,
      reqLang,
      reqMode,
      totalCount,
      completedCount,
      missingCount,
      enrichableCount,
      firstUnskippedMissingCard
    };
  }, [isCardUnfillableNow, latestStateRef]);

  // Chữ ký tổng hợp số thẻ & số trường thiếu để đánh thức Standby ngay khi thêm/sửa thẻ (F16)
  const activeDeckList = getActiveCardsArray(core);
  const deckMissingFingerprint = useMemo(() => {
    const safeLang = normalizeLearningLang(coreLang);
    const safeMode = normalizeDataMode(coreDataMode);
    let missingCards = 0;
    let totalMissingFields = 0;
    let firstMissingTerm = '';

    for (let i = 0; i < activeDeckList.length; i++) {
      const card = activeDeckList[i];
      if (!card?.term) continue;
      const missing = computeMissingFields(card, safeLang, safeMode);
      if (missing.length > 0) {
        missingCards += 1;
        totalMissingFields += missing.length;
        if (!firstMissingTerm) {
          firstMissingTerm = `${i}:${normalizeTermKey(card.term)}`;
        }
      }
    }

    return `${activeDeckList.length}|${missingCards}|${totalMissingFields}|${firstMissingTerm}`;
  }, [activeDeckList, coreDataMode, coreLang]);

  // Helper đếm ngược từng giây cho pha Backoff (5s -> 15s -> 30s -> 60s), hủy tức thì 0ms
  const waitWithCountdown = useCallback(
    /**
     * @param {number} totalMs
     * @param {number} sessionId
     * @param {'all' | 'smart'} mode
     * @param {number} completedCount
     * @param {number} totalCount
     */
    async (totalMs, sessionId, mode, completedCount, totalCount) => {
      const deadline = Date.now() + totalMs;
      while (
        isMountedRef.current &&
        workerSessionRef.current === sessionId &&
        !isSoftPausedNow()
      ) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const sec = Math.max(1, Math.ceil(remaining / 1000));
        updateWorkerStatus({
          status: 'backoff',
          mode,
          passNumber: passNumberRef.current,
          completedCount,
          totalCount,
          skippedInPassCount: passSkippedRef.current.size,
          currentTerm: '',
          waitSec: sec,
          pauseReason: ''
        });
        const stepMs = Math.min(1000, remaining);
        await cancellableQueueDelay(stepMs, 'enrich');
      }
    },
    [cancellableQueueDelay, updateWorkerStatus]
  );

  // Vòng lặp Worker Đơn luồng Duy nhất (phục vụ cả Công tắc 2 `all` lẫn Công tắc 1 `smart`)
  const runEnrichWorker = useCallback(async () => {
    if (isWorkerRunningRef.current) return;
    isWorkerRunningRef.current = true;
    const sessionId = ++workerSessionRef.current;

    const getActiveWorkerMode = () => {
      const liveCore = coreRef.current || {};
      if (liveCore.viewMode !== 'learn') return 'none';
      if (!resolveActiveApiKey(liveCore.apiKey ?? apiKey)) return 'none';
      if (liveCore.isAiEnrichAll) return 'all';
      if (liveCore.isAiModeLearn) return 'smart';
      return 'none';
    };

    try {
      while (isMountedRef.current && workerSessionRef.current === sessionId) {
        const mode = getActiveWorkerMode();
        if (mode === 'none') {
          updateWorkerStatus(IDLE_WORKER_STATUS);
          break;
        }

        // BƯỚC 0: KIỂM TRA CỔNG SOFT-PAUSE (Modal chắn mở hoặc đang có AI bấm tay)
        if (isSoftPausedNow()) {
          const snap = inspectDeckProgress();
          updateWorkerStatus({
            status: 'paused',
            mode,
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: '',
            waitSec: 0,
            pauseReason: getPauseReasonNow()
          });
          break;
        }

        // Nếu vừa kết thúc tác vụ tương tác / đóng Modal chắn -> nghỉ 1.5s làm nguội trước khi chạy tiếp
        if (needsResumeCooldownRef.current) {
          needsResumeCooldownRef.current = false;
          const snap = inspectDeckProgress();
          updateWorkerStatus({
            status: 'cooldown',
            mode,
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: '',
            waitSec: ENRICH_COOLDOWN_MS / 1000,
            pauseReason: ''
          });
          await cancellableQueueDelay(ENRICH_COOLDOWN_MS, 'enrich');
          continue;
        }

        // ====================================================================
        // NHÁNH A: CÔNG TẮC 2 (`all`) — LÀM GIÀU NGẦM VÒNG LẶP VÔ HẠN (V6.0)
        // ====================================================================
        if (mode === 'all') {
          const snap = inspectDeckProgress();
          if (snap.totalCount === 0) {
            updateWorkerStatus({
              status: 'standby',
              mode: 'all',
              passNumber: passNumberRef.current,
              completedCount: 0,
              totalCount: 0,
              skippedInPassCount: 0,
              currentTerm: '',
              waitSec: 0,
              pauseReason: ''
            });
            break;
          }

          const target = snap.firstUnskippedMissingCard;

          if (!target) {
            if (snap.enrichableCount === 0) {
              passSkippedRef.current.clear();
              stagnantPassCountRef.current = 0;
              passSuccessCountRef.current = 0;
              updateWorkerStatus({
                status: 'standby',
                mode: 'all',
                passNumber: passNumberRef.current,
                completedCount: snap.totalCount,
                totalCount: snap.totalCount,
                skippedInPassCount: 0,
                currentTerm: '',
                waitSec: 0,
                pauseReason: ''
              });
              break;
            }

            const hadProgressInPass = passSuccessCountRef.current > 0;
            passSkippedRef.current.clear();
            passNumberRef.current += 1;
            passSuccessCountRef.current = 0;

            if (hadProgressInPass) {
              stagnantPassCountRef.current = 0;
              updateWorkerStatus({
                status: 'cooldown',
                mode: 'all',
                passNumber: passNumberRef.current,
                completedCount: snap.completedCount,
                totalCount: snap.totalCount,
                skippedInPassCount: 0,
                currentTerm: '',
                waitSec: ENRICH_COOLDOWN_MS / 1000,
                pauseReason: ''
              });
              await cancellableQueueDelay(ENRICH_COOLDOWN_MS, 'enrich');
            } else {
              const backoffIdx = Math.min(
                stagnantPassCountRef.current,
                STAGNANT_BACKOFF_SCHEDULE_MS.length - 1
              );
              const backoffMs = STAGNANT_BACKOFF_SCHEDULE_MS[backoffIdx];
              stagnantPassCountRef.current += 1;
              await waitWithCountdown(
                backoffMs,
                sessionId,
                'all',
                snap.completedCount,
                snap.totalCount
              );
            }
            continue;
          }

          updateWorkerStatus({
            status: 'enriching',
            mode: 'all',
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: target.card.term,
            waitSec: 0,
            pauseReason: ''
          });

          const controller = new AbortController();
          bgAbortControllerRef.current = controller;
          let deltaImproved = false;
          let remainingAfterCount = target.missing.length;
          let shouldCooldownAfter = false;
          let hitGlobalPause = false;
          let yieldedInIteration = false;

          try {
            const apiHit = await handleAiEnrichCard(target.card, true, {
              lang: snap.reqLang,
              dataMode: snap.reqMode,
              cardIndex: target.cardIndex,
              targetCard: target.card,
              cardKey: target.cardKey,
              signal: controller.signal,
              timeoutMs: ENRICH_HARD_TIMEOUT_MS,
              onDeltaEvaluated: ({ beforeMissing, afterMissing }) => {
                remainingAfterCount = Array.isArray(afterMissing)
                  ? afterMissing.length
                  : 0;
                deltaImproved =
                  remainingAfterCount <
                  (Array.isArray(beforeMissing) ? beforeMissing.length : 0);
              }
            });

            if (apiHit) {
              shouldCooldownAfter = true;
              if (remainingAfterCount === 0 || deltaImproved) {
                passSuccessCountRef.current += 1;
                stagnantPassCountRef.current = 0;
                zeroDeltaAttemptsRef.current.delete(target.cardKey);
              } else {
                const attempts =
                  (zeroDeltaAttemptsRef.current.get(target.cardKey) || 0) + 1;
                zeroDeltaAttemptsRef.current.set(target.cardKey, attempts);
                passSkippedRef.current.add(target.cardKey);
                if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                  unfillableSignatureRef.current.set(
                    target.cardKey,
                    target.missing.join(',')
                  );
                }
              }
            } else {
              passSkippedRef.current.add(target.cardKey);
              if (!processingCardsRef?.current?.has(target.cardKey)) {
                const attempts =
                  (zeroDeltaAttemptsRef.current.get(target.cardKey) || 0) + 1;
                zeroDeltaAttemptsRef.current.set(target.cardKey, attempts);
                if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                  unfillableSignatureRef.current.set(
                    target.cardKey,
                    target.missing.join(',')
                  );
                }
              }
              await cancellableQueueDelay(ZERO_FREEZE_YIELD_MS, 'enrich');
              yieldedInIteration = true;
            }
          } catch (err) {
            if (
              isAbortError(err) ||
              workerSessionRef.current !== sessionId ||
              getActiveWorkerMode() !== 'all'
            ) {
              break;
            }

            const errMsg = getErrorMessage(err);
            if (errMsg.includes('GLOBAL_PAUSE')) {
              hitGlobalPause = true;
            } else {
              passSkippedRef.current.add(target.cardKey);
              shouldCooldownAfter = true;
              console.warn(
                `[Enrich All V${passNumberRef.current}] Bỏ qua tạm thẻ "${target.card.term}" (${
                  isRequestTimeoutError(err) ? 'Timeout > 20s' : errMsg
                }) — sẽ thử lại ở vòng sau.`
              );
            }
          } finally {
            if (bgAbortControllerRef.current === controller) {
              bgAbortControllerRef.current = null;
            }
          }

          if (
            !isMountedRef.current ||
            workerSessionRef.current !== sessionId ||
            getActiveWorkerMode() !== 'all'
          ) {
            break;
          }

          if (isSoftPausedNow()) {
            continue;
          }

          if (hitGlobalPause) {
            const afterSnap = inspectDeckProgress();
            await waitWithCountdown(
              GLOBAL_PAUSE_WAIT_MS,
              sessionId,
              'all',
              afterSnap.completedCount,
              afterSnap.totalCount
            );
            continue;
          }

          if (shouldCooldownAfter) {
            const afterSnap = inspectDeckProgress();
            updateWorkerStatus({
              status: 'cooldown',
              mode: 'all',
              passNumber: passNumberRef.current,
              completedCount: afterSnap.completedCount,
              totalCount: afterSnap.totalCount,
              skippedInPassCount: passSkippedRef.current.size,
              currentTerm: '',
              waitSec: ENRICH_COOLDOWN_MS / 1000,
              pauseReason: ''
            });
            await cancellableQueueDelay(ENRICH_COOLDOWN_MS, 'enrich');
          } else if (!yieldedInIteration) {
            await cancellableQueueDelay(ZERO_FREEZE_YIELD_MS, 'enrich');
          }
          continue;
        }

        // ====================================================================
        // NHÁNH B: CHỈ CÔNG TẮC 1 (`smart`) — PA 1 (DWELL 900ms + FINISH-IN-FLIGHT)
        // ====================================================================
        const liveCore = coreRef.current || {};
        const liveState = { ...liveCore, ...(latestStateRef?.current || {}) };
        const activeCards = getActiveCardsArray(liveState);
        if (activeCards.length === 0) {
          updateWorkerStatus({
            ...IDLE_WORKER_STATUS,
            mode: 'smart',
            status: 'idle'
          });
          break;
        }

        const remainingDwellMs = smartDwellUntilRef.current - Date.now();
        if (remainingDwellMs > 0) {
          updateWorkerStatus({
            status: 'dwell',
            mode: 'smart',
            passNumber: 1,
            completedCount: 0,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: 0,
            pauseReason: ''
          });
          await cancellableQueueDelay(remainingDwellMs, 'dwell');
          continue;
        }

        const reqLang = normalizeLearningLang(liveCore.lang ?? liveState.lang);
        const reqMode = normalizeDataMode(
          liveCore.dataMode ?? liveState.dataMode
        );
        const liveIndex =
          typeof liveState.currentCardIndex === 'number' &&
          liveState.currentCardIndex >= 0 &&
          liveState.currentCardIndex < activeCards.length
            ? liveState.currentCardIndex
            : 0;

        /** @type {{ card: any, cardIndex: number, cardKey: string, missing: string[] } | null} */
        let smartTarget = null;
        const lookahead = Math.min(2, activeCards.length - 1);
        for (let offset = 0; offset <= lookahead; offset++) {
          const candidateIdx = (liveIndex + offset) % activeCards.length;
          const candidateCard = activeCards[candidateIdx];
          if (!candidateCard?.term) continue;

          const missing = computeMissingFields(candidateCard, reqLang, reqMode);
          if (missing.length === 0) continue;

          const occIdx = computeCardOccurrenceIndex(
            activeCards,
            candidateIdx,
            reqLang,
            reqMode
          );
          const cardKey = buildCardProcessingKey(
            reqLang,
            reqMode,
            candidateCard,
            occIdx
          );
          if (smartSkippedRef.current.has(cardKey)) continue;
          if (isCardUnfillableNow(cardKey, missing)) continue;

          smartTarget = {
            card: candidateCard,
            cardIndex: candidateIdx,
            cardKey,
            missing
          };
          break;
        }

        if (!smartTarget) {
          updateWorkerStatus({
            status: 'idle',
            mode: 'smart',
            passNumber: 1,
            completedCount: activeCards.length,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: 0,
            pauseReason: ''
          });
          break;
        }

        updateWorkerStatus({
          status: 'enriching',
          mode: 'smart',
          passNumber: 1,
          completedCount: 0,
          totalCount: activeCards.length,
          skippedInPassCount: 0,
          currentTerm: smartTarget.card.term,
          waitSec: 0,
          pauseReason: ''
        });

        const smartController = new AbortController();
        bgAbortControllerRef.current = smartController;
        let smartShouldCooldown = false;
        let smartHitGlobalPause = false;
        let smartDeltaImproved = false;
        let smartRemainingAfter = smartTarget.missing.length;
        let smartYieldedInIteration = false;

        try {
          const apiHit = await handleAiEnrichCard(smartTarget.card, true, {
            lang: reqLang,
            dataMode: reqMode,
            cardIndex: smartTarget.cardIndex,
            targetCard: smartTarget.card,
            cardKey: smartTarget.cardKey,
            signal: smartController.signal,
            timeoutMs: ENRICH_HARD_TIMEOUT_MS,
            onDeltaEvaluated: ({ beforeMissing, afterMissing }) => {
              smartRemainingAfter = Array.isArray(afterMissing)
                ? afterMissing.length
                : 0;
              smartDeltaImproved =
                smartRemainingAfter <
                (Array.isArray(beforeMissing) ? beforeMissing.length : 0);
            }
          });

          if (apiHit) {
            smartShouldCooldown = true;
            if (smartRemainingAfter === 0 || smartDeltaImproved) {
              zeroDeltaAttemptsRef.current.delete(smartTarget.cardKey);
            } else {
              const attempts =
                (zeroDeltaAttemptsRef.current.get(smartTarget.cardKey) || 0) +
                1;
              zeroDeltaAttemptsRef.current.set(smartTarget.cardKey, attempts);
              smartSkippedRef.current.add(smartTarget.cardKey);
              if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                unfillableSignatureRef.current.set(
                  smartTarget.cardKey,
                  smartTarget.missing.join(',')
                );
              }
            }
          } else {
            smartSkippedRef.current.add(smartTarget.cardKey);
            if (!processingCardsRef?.current?.has(smartTarget.cardKey)) {
              const attempts =
                (zeroDeltaAttemptsRef.current.get(smartTarget.cardKey) || 0) +
                1;
              zeroDeltaAttemptsRef.current.set(smartTarget.cardKey, attempts);
              if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                unfillableSignatureRef.current.set(
                  smartTarget.cardKey,
                  smartTarget.missing.join(',')
                );
              }
            }
            await cancellableQueueDelay(ZERO_FREEZE_YIELD_MS, 'enrich');
            smartYieldedInIteration = true;
          }
        } catch (err) {
          if (
            isAbortError(err) ||
            workerSessionRef.current !== sessionId ||
            getActiveWorkerMode() !== 'smart'
          ) {
            break;
          }

          const errMsg = getErrorMessage(err);
          if (errMsg.includes('GLOBAL_PAUSE')) {
            smartHitGlobalPause = true;
          } else {
            smartSkippedRef.current.add(smartTarget.cardKey);
            smartShouldCooldown = true;
            console.warn(
              `[Enrich Smart] Bỏ qua thẻ "${smartTarget.card.term}" (${
                isRequestTimeoutError(err) ? 'Timeout > 20s' : errMsg
              }).`
            );
          }
        } finally {
          if (bgAbortControllerRef.current === smartController) {
            bgAbortControllerRef.current = null;
          }
        }

        if (
          !isMountedRef.current ||
          workerSessionRef.current !== sessionId ||
          getActiveWorkerMode() !== 'smart'
        ) {
          break;
        }

        if (isSoftPausedNow()) continue;

        if (smartHitGlobalPause) {
          await waitWithCountdown(
            GLOBAL_PAUSE_WAIT_MS,
            sessionId,
            'smart',
            0,
            activeCards.length
          );
          continue;
        }

        if (smartShouldCooldown) {
          updateWorkerStatus({
            status: 'cooldown',
            mode: 'smart',
            passNumber: 1,
            completedCount: 0,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: ENRICH_COOLDOWN_MS / 1000,
            pauseReason: ''
          });
          await cancellableQueueDelay(ENRICH_COOLDOWN_MS, 'enrich');
        } else if (!smartYieldedInIteration) {
          await cancellableQueueDelay(ZERO_FREEZE_YIELD_MS, 'enrich');
        }
      }
    } finally {
      isWorkerRunningRef.current = false;
    }
  }, [
    apiKey,
    cancellableQueueDelay,
    handleAiEnrichCard,
    inspectDeckProgress,
    isCardUnfillableNow,
    latestStateRef,
    processingCardsRef,
    updateWorkerStatus,
    waitWithCountdown
  ]);

  // Helper dừng sạch Worker ngầm & xóa bộ đếm vòng (khi tắt công tắc hoặc đổi ngữ cảnh)
  const stopEnrichWorkerNow = useCallback(
    /** @param {string} reason */
    (reason) => {
      workerSessionRef.current += 1;
      if (bgAbortControllerRef.current) {
        try {
          bgAbortControllerRef.current.abort(reason);
        } catch {
          // Bỏ qua lỗi abort an toàn
        }
        bgAbortControllerRef.current = null;
      }
      cancelSleepTimersByChannel('dwell');
      cancelSleepTimersByChannel('enrich');
      passNumberRef.current = 1;
      passSuccessCountRef.current = 0;
      stagnantPassCountRef.current = 0;
      passSkippedRef.current.clear();
      smartSkippedRef.current.clear();
      needsResumeCooldownRef.current = false;
      updateWorkerStatus(IDLE_WORKER_STATUS);
    },
    [cancelSleepTimersByChannel, updateWorkerStatus]
  );

  // [V6.0 AUTO-STOP] Tự động tắt Công tắc 2 & làm sạch bộ nhớ vòng khi đổi ngữ cảnh / rời tab Learn / hết Key
  const hasEffectiveApiKey = Boolean(resolveActiveApiKey(apiKey));
  useEffect(() => {
    const contextChanged = prevDeckContextKeyRef.current !== deckContextKey;
    prevDeckContextKeyRef.current = deckContextKey;

    if (contextChanged) {
      zeroDeltaAttemptsRef.current.clear();
      unfillableSignatureRef.current.clear();
      stopEnrichWorkerNow('Deck context changed');
      if (
        coreRef.current?.isAiEnrichAll &&
        typeof coreRef.current?.setIsAiEnrichAll === 'function'
      ) {
        coreRef.current.setIsAiEnrichAll(false);
      }
      return;
    }

    if (
      coreIsAiEnrichAll &&
      (coreViewMode !== 'learn' || !hasEffectiveApiKey)
    ) {
      stopEnrichWorkerNow('Left learn view or missing API key');
      if (typeof coreRef.current?.setIsAiEnrichAll === 'function') {
        coreRef.current.setIsAiEnrichAll(false);
      }
    }
  }, [
    coreIsAiEnrichAll,
    coreViewMode,
    deckContextKey,
    hasEffectiveApiKey,
    stopEnrichWorkerNow
  ]);

  // [V6.0 SOFT-PAUSE GATE] Theo dõi đóng/mở Modal chắn (Notebook, Manual, ApiKey, SaveLoad, LinkManager)
  useEffect(() => {
    const wasPaused = prevSoftPausedRef.current;
    const nowPaused = isModalBlockingWorker || interactiveAiCountRef.current > 0;
    prevSoftPausedRef.current = nowPaused;

    if (nowPaused && !wasPaused) {
      cancelSleepTimersByChannel('dwell');
      cancelSleepTimersByChannel('enrich');
      const liveCore = coreRef.current || {};
      const activeMode = liveCore.isAiEnrichAll
        ? 'all'
        : liveCore.isAiModeLearn
        ? 'smart'
        : 'none';
      if (activeMode !== 'none' && !inFlightEnrichKeyRef.current) {
        const snap = inspectDeckProgress();
        updateWorkerStatus({
          status: 'paused',
          mode: activeMode,
          passNumber: passNumberRef.current,
          completedCount: snap.completedCount,
          totalCount: snap.totalCount,
          skippedInPassCount: passSkippedRef.current.size,
          currentTerm: '',
          waitSec: 0,
          pauseReason: getPauseReasonNow()
        });
      }
    } else if (!nowPaused && wasPaused) {
      needsResumeCooldownRef.current = true;
    }
  }, [
    cancelSleepTimersByChannel,
    inspectDeckProgress,
    interactiveBusySeq,
    isModalBlockingWorker,
    updateWorkerStatus
  ]);

  // [V6.0 EFFECT ĐIỀU PHỐI TRUNG TÂM] Khởi động / Đánh thức / Dừng Worker Đơn luồng
  useEffect(() => {
    const isAllActive = Boolean(
      coreViewMode === 'learn' && coreIsAiEnrichAll && hasEffectiveApiKey
    );
    const isSmartActive = Boolean(
      coreViewMode === 'learn' &&
        !isAllActive &&
        coreIsAiModeLearn &&
        hasEffectiveApiKey
    );

    if (!isAllActive && !isSmartActive) {
      prevSmartModeRef.current = false;
      prevSmartIndexRef.current = currentCardIndex;
      stopEnrichWorkerNow('User toggled off AI enrich');
      return undefined;
    }

    if (isSmartActive) {
      const justTurnedOnSmart = !prevSmartModeRef.current;
      const indexChanged = prevSmartIndexRef.current !== currentCardIndex;

      if (justTurnedOnSmart) {
        smartDwellUntilRef.current = 0;
        smartSkippedRef.current.clear();
      } else if (indexChanged) {
        smartDwellUntilRef.current = Date.now() + SMART_DWELL_MS;
        cancelSleepTimersByChannel('dwell');
      }
      prevSmartModeRef.current = true;
      prevSmartIndexRef.current = currentCardIndex;
    } else {
      prevSmartModeRef.current = false;
      prevSmartIndexRef.current = currentCardIndex;
    }

    if (isModalBlockingWorker || interactiveAiCountRef.current > 0) {
      return undefined;
    }

    const bootTimer = setTimeout(() => {
      if (!isMountedRef.current) return;
      if (isSoftPausedNow()) return;
      runEnrichWorker();
    }, 0);

    return () => clearTimeout(bootTimer);
  }, [
    cancelSleepTimersByChannel,
    coreIsAiEnrichAll,
    coreIsAiModeLearn,
    coreViewMode,
    currentCardIndex,
    deckMissingFingerprint,
    hasEffectiveApiKey,
    interactiveBusySeq,
    isModalBlockingWorker,
    runEnrichWorker,
    stopEnrichWorkerNow
  ]);

  return {
    runAutoPlay,
    processAiQueue,
    handleAiEnrichCard,
    handleExplainGrammar,
    handleManualAiFill,
    enrichWorkerStatus
  };
};

export const Block6_2_useAiLogic = useAiLogic;

if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block6_2_useAiLogic = useAiLogic;
  win.Block14_useAiLogic = useAiLogic;
  win.useAiLogic = useAiLogic;
}

export default useAiLogic;