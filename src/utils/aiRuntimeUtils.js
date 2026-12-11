// ============================================================================
// FILE 10a/109: src/utils/aiRuntimeUtils.js
// NGUỒN GỐC: Tầng 2 (Utils) — Đợt 4A (Sóng 4 — Đúc Lõi Dùng Chung Xuyên Tầng)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 22:45 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích Pure JS dùng chung xuyên tầng (Engines, Modals, Hooks
//           và 10 Mini-Games — 0 React, 0 DOM, 0 vòng lặp DAG):
//           1. Chuẩn hóa khóa cấp độ Kho Thu hoạch AI (`toCanonicalHarvestLevelKey`).
//           2. Đọc cấu hình Lõi AI (`readAiCoreConfig`: maxAmmo, loadingTime,
//              delayMs, uiCooldown) an toàn kèm biên kẹp.
//           3. Bọc tác vụ bất đồng bộ có giới hạn thời gian (`runWithTimeout`)
//              luôn dọn sạch `clearTimeout` trong `finally` (0 timer leak).
//           4. Đồng bộ Bộ nhớ Chống lặp 400 từ (`readFreshAiMemory`,
//              `pushTermToAiMemory` hỗ trợ cả đơn từ & mảng từ, 0 Radar R05).
//           5. Single Source of Truth cho tường lửa khóa vị trí phương án
//              (`hasPositionLockedOption`) dùng chung giữa `gameHelpers.js` &
//              `ExamEngine` (Phương án A).
//           6. Làm sạch & khử trùng bộ bài thẻ (`sanitizeCardDeck`) theo NFC.
// ============================================================================

import { Utils } from './helpers.js';
import { AiMemoryManager } from './memoryManager.js';

const AI_MEMORY_LIMIT = 400;

// Nhận diện phương án phụ thuộc vị trí (All of the above, Both A and B, Tất cả đều đúng, 以上都是...)
const POSITION_LOCKED_OPTION_REGEX =
  /(?:\b(?:all|none|both)\s+of\s+(?:the\s+above|these|those)\b|\b(?:both|either|neither)\s+[a-d]\s+(?:and|or|nor)\s+[a-d]\b|\b[a-d]\s*,\s*[a-d]\s*,?\s*and\s+[a-d]\b|\b(?:all|none)\s+(?:are|of\s+them\s+are)\s+(?:correct|true|wrong|false)\b|\btất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý|câu)?\s*(?:trên|này)?\s*(?:đều\s+)?(?:đúng|sai)\b|\btất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý)\s+trên\b|\bcả\s+(?:[a-d]\s*(?:,|và)\s*[a-d]|hai|2|ba|3)\s*(?:đáp\s+án|phương\s+án|ý|câu)?\s*(?:trên|đều\s+đúng)?\b|\bkhông\s+(?:có\s+)?(?:đáp\s+án|phương\s+án|câu)\s+nào\s+(?:trên\s+)?đúng\b|以上(?:都是|皆是|都对|都不对|均正确|皆非|选项都正确|全对|全错)|全部(?:正确|都对|错误)|[a-d]\s*和\s*[a-d]\s*(?:都对|都正确|皆对))/i;

/**
 * Chuẩn hóa khóa đối khớp chuỗi theo Unicode NFC nội bộ (trim + lowercase).
 *
 * @param {any} val
 * @returns {string}
 */
const normalizeNfcKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Trích xuất văn bản đại diện của một phần tử option hoặc word.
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
 * Chuẩn hóa khóa cấp độ cho Kho AI Harvest (luôn có tiền tố `en_` hoặc `zh_`).
 * Hỗ trợ cả giá trị chuỗi đơn lẫn mảng multi-select `currentLevel[]`.
 *
 * @param {any} rawLevel
 * @param {string} [safeLang='en']
 * @returns {string}
 */
export const toCanonicalHarvestLevelKey = (rawLevel, safeLang = 'en') => {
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
 * Đọc cấu hình Lõi AI (`fc_ai_config`) an toàn kèm giá trị biên hợp lệ.
 *
 * @param {Object} [overrides={}]
 * @param {number} [overrides.defaultMaxAmmo=4]
 * @param {number} [overrides.defaultLoadingTime=22]
 * @param {number} [overrides.defaultDelayMs=2500]
 * @param {number} [overrides.defaultUiCooldown=9]
 * @returns {{ maxAmmo: number, loadingTime: number, delayMs: number, uiCooldown: number }}
 */
export const readAiCoreConfig = (overrides = {}) => {
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const defaultMaxAmmo = Math.max(1, Math.min(10, Number(safeOverrides.defaultMaxAmmo) || 4));
  const defaultLoadingTime = Math.max(
    5,
    Math.min(60, Number(safeOverrides.defaultLoadingTime) || 22)
  );
  const rawDefaultDelay = Number(safeOverrides.defaultDelayMs);
  const defaultDelayMs =
    Number.isFinite(rawDefaultDelay) && rawDefaultDelay >= 0 ? rawDefaultDelay : 2500;
  const rawDefaultCooldown = Number(safeOverrides.defaultUiCooldown);
  const defaultUiCooldown =
    Number.isFinite(rawDefaultCooldown) && rawDefaultCooldown >= 0 ? rawDefaultCooldown : 9;

  try {
    const cfg = Utils.safeJsonParse('fc_ai_config', {});
    const safeCfg = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};

    const rawAmmo = Number(safeCfg.maxAmmo);
    const maxAmmo =
      Number.isFinite(rawAmmo) && rawAmmo >= 1
        ? Math.max(1, Math.min(10, Math.floor(rawAmmo)))
        : defaultMaxAmmo;

    const rawLoading = Number(safeCfg.loadingTime);
    const loadingTime =
      Number.isFinite(rawLoading) && rawLoading > 0
        ? Math.max(5, Math.min(60, rawLoading))
        : defaultLoadingTime;

    const rawDelay = Number(safeCfg.delayMs);
    const delayMs = Number.isFinite(rawDelay) && rawDelay >= 0 ? rawDelay : defaultDelayMs;

    let uiCooldown = defaultUiCooldown;
    if (
      safeCfg.uiCooldown !== undefined &&
      safeCfg.uiCooldown !== null &&
      String(safeCfg.uiCooldown).trim() !== ''
    ) {
      const parsedCooldown = parseInt(String(safeCfg.uiCooldown), 10);
      if (Number.isFinite(parsedCooldown)) {
        uiCooldown = Math.max(0, parsedCooldown);
      }
    }

    return { maxAmmo, loadingTime, delayMs, uiCooldown };
  } catch {
    return {
      maxAmmo: defaultMaxAmmo,
      loadingTime: defaultLoadingTime,
      delayMs: defaultDelayMs,
      uiCooldown: defaultUiCooldown
    };
  }
};

/**
 * Bọc một Promise bất kỳ với giới hạn thời gian `timeoutMs`.
 * Luôn gọi `clearTimeout` trong nhánh `finally` để đảm bảo 0 timer leak.
 *
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {string} [label='TIMEOUT']
 * @returns {Promise<T>}
 */
export const runWithTimeout = async (promise, timeoutMs, label = 'TIMEOUT') => {
  const safeTimeout = Number(timeoutMs);
  if (!Number.isFinite(safeTimeout) || safeTimeout <= 0) {
    return promise;
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timeoutId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(String(label || 'TIMEOUT')));
    }, safeTimeout);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  }
};

/**
 * Đọc bản sao mới nhất của Bộ nhớ Chống lặp 400 từ
 * (ưu tiên `AiMemoryManager.get()` -> fallback `fc_ai_memory`).
 *
 * @returns {string[]}
 */
export const readFreshAiMemory = () => {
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
    // Fallback sang localStorage qua Utils.safeJsonParse
  }

  try {
    const savedMem = Utils.safeJsonParse('fc_ai_memory', []);
    return Array.isArray(savedMem) ? [...savedMem] : [];
  } catch {
    return [];
  }
};

/**
 * Đồng bộ thêm 1 từ hoặc danh sách từ vào Bộ nhớ Chống lặp 400 từ.
 * Hỗ trợ cập nhật đồng thời `historyRef.current` (nếu có) và chỉ fallback
 * `Utils.safeLocalStorageSet('fc_ai_memory', ...)` khi `AiMemoryManager` không có method.
 *
 * @param {any} termOrTerms
 * @param {{ current?: string[] } | null} [historyRef=null]
 * @returns {string[]}
 */
export const pushTermToAiMemory = (termOrTerms, historyRef = null) => {
  const rawList = Array.isArray(termOrTerms) ? termOrTerms : [termOrTerms];
  const cleanTerms = rawList
    .map((item) => (item !== undefined && item !== null ? String(item).trim() : ''))
    .filter(Boolean);

  if (cleanTerms.length === 0) {
    return Array.isArray(historyRef?.current) ? historyRef.current : readFreshAiMemory();
  }

  let syncedViaManager = false;
  try {
    if (AiMemoryManager) {
      const mgr = /** @type {any} */ (AiMemoryManager);
      if (typeof mgr.add === 'function') {
        cleanTerms.forEach((term) => mgr.add(term));
        syncedViaManager = true;
      } else if (typeof mgr.push === 'function') {
        cleanTerms.forEach((term) => mgr.push(term));
        syncedViaManager = true;
      } else if (typeof mgr.addTerm === 'function') {
        cleanTerms.forEach((term) => mgr.addTerm(term));
        syncedViaManager = true;
      }
    }
  } catch {
    syncedViaManager = false;
  }

  let workingList =
    Array.isArray(historyRef?.current) && historyRef.current.length > 0
      ? [...historyRef.current]
      : readFreshAiMemory();

  for (const cleanTerm of cleanTerms) {
    const cleanKey = normalizeNfcKey(cleanTerm);
    workingList = workingList.filter((item) => normalizeNfcKey(item) !== cleanKey);
    workingList.push(cleanTerm);
  }

  const nextList = workingList.slice(-AI_MEMORY_LIMIT);
  if (historyRef && typeof historyRef === 'object') {
    historyRef.current = nextList;
  }

  if (!syncedViaManager) {
    Utils.safeLocalStorageSet('fc_ai_memory', nextList);
  }

  return nextList;
};

/**
 * Tường lửa nhận diện mảng phương án có chứa đáp án phụ thuộc vị trí
 * ("All of the above", "Both A and B", "Tất cả đều đúng", "以上都是"...).
 * Single Source of Truth dùng chung giữa `gameHelpers.js` & `ExamEngine`.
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
 * Làm sạch bộ bài thẻ học trước khi đưa vào `deckRef`:
 * - Loại bỏ phần tử null/undefined/không phải object hoặc thiếu cả `term` và `displaySentence`.
 * - Clone nông bất biến và khử trùng theo khóa chuẩn hóa Unicode NFC (giữ nguyên thứ tự gốc).
 *
 * @param {any} rawDeck
 * @returns {Array<Record<string, any>>}
 */
export const sanitizeCardDeck = (rawDeck) => {
  if (!Array.isArray(rawDeck) || rawDeck.length === 0) return [];

  /** @type {Set<string>} */
  const seenKeys = new Set();
  /** @type {Array<Record<string, any>>} */
  const cleanDeck = [];

  for (let i = 0; i < rawDeck.length; i++) {
    const item = rawDeck[i];
    if (!item || typeof item !== 'object') continue;

    const termStr = item.term !== undefined && item.term !== null ? String(item.term).trim() : '';
    const displayStr =
      item.displaySentence !== undefined && item.displaySentence !== null
        ? String(item.displaySentence).trim()
        : '';

    const primaryText = displayStr || termStr;
    if (!primaryText) continue;

    const dedupeKey = normalizeNfcKey(primaryText);
    if (!dedupeKey || seenKeys.has(dedupeKey)) continue;

    seenKeys.add(dedupeKey);
    cleanDeck.push(termStr ? { ...item } : { ...item, term: displayStr });
  }

  return cleanDeck;
};