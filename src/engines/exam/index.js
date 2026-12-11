// ============================================================================
// FILE 27/114: src/engines/exam/index.js
// NGUỒN GỐC: Tầng 3 - Sóng 4B-1 (Vỏ Facade Mỏng — Giải phẫu Ver 1.4)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 06:10 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng của Tổng công trình sư khảo thí (`ExamEngine`),
//           hợp nhất 3 mô-đun nền (`ExamMemory`, `ExamFallback`,
//           `ExamNormalizer`) cùng 2 đường ống lõi vừa tách
//           (`examAiHydrator.js` & `examEmergencyRescue.js`), quản lý tập trung
//           bộ khóa Tổ kén `_passageLocks` / `_passageLockTimers` & đồng bộ
//           `clearVolatileMemory`, đồng thời bảo toàn 100% 7 exports gốc
//           (`ExamEngine`, 5 named exports & `default`) không phá bất kỳ caller nào.
// ============================================================================

import { ExamMemory } from './examMemory.js';
import { ExamFallback } from './examFallback.js';
import { ExamNormalizer } from './examNormalizer.js';
import { executeHydrateQuestion } from './examAiHydrator.js';
import { executeEmergencyFallback } from './examEmergencyRescue.js';

// ============================================================================
// TỔNG CÔNG TRÌNH SƯ KHẢO THÍ (EXAM ENGINE — THIN FACADE VER 2.0)
// ============================================================================
export const ExamEngine = {
  ...ExamMemory,
  ...ExamFallback,
  ...ExamNormalizer,

  /** @type {Record<string, Promise<any>>} */
  _passageLocks: {},
  /** @type {Record<string, ReturnType<typeof setTimeout>>} */
  _passageLockTimers: {},

  /**
   * Dọn dẹp RAM triệt để: đồng bộ xóa tại chỗ `_volatileMemory` với `ExamMemory`
   * và hủy sạch mọi timer khóa Tổ kén (5 phút) chống rò rỉ bộ nhớ giữa các phiên thi.
   */
  clearVolatileMemory: function () {
    const self = /** @type {any} */ (this || ExamEngine);
    const safeExamMem = /** @type {any} */ (ExamMemory);

    if (safeExamMem && typeof safeExamMem.clearVolatileMemory === 'function') {
      safeExamMem.clearVolatileMemory.call(self);
    }
    if (Array.isArray(self._volatileMemory)) {
      self._volatileMemory.length = 0;
    } else {
      self._volatileMemory = [];
    }
    if (safeExamMem) {
      if (Array.isArray(safeExamMem._volatileMemory)) {
        safeExamMem._volatileMemory.length = 0;
      } else {
        safeExamMem._volatileMemory = [];
      }
    }

    if (self._passageLockTimers && typeof self._passageLockTimers === 'object') {
      Object.keys(self._passageLockTimers).forEach((k) => {
        if (self._passageLockTimers[k]) {
          clearTimeout(self._passageLockTimers[k]);
        }
      });
    }
    self._passageLockTimers = {};
    self._passageLocks = {};
    if (safeExamMem) safeExamMem._passageLocks = {};
  },

  /**
   * Cỗ máy nạp đạn nguyên tử tối thượng (ủy thác đường ống bất đồng bộ `examAiHydrator.js`).
   * @param {Record<string, any>} metadata
   * @param {string} apiKey
   * @param {any[]} [passedHistory=[]]
   * @returns {Promise<Record<string, any>>}
   */
  hydrateQuestion: async function (metadata, apiKey, passedHistory = []) {
    const self = /** @type {any} */ (this || ExamEngine);
    return executeHydrateQuestion(self, metadata, apiKey, passedHistory);
  },

  /**
   * Bộ máy cứu hộ toàn cục tức thời 0ms (ủy thác đường ống đồng bộ `examEmergencyRescue.js`).
   * @param {Record<string, any>} metadata
   * @param {any[] | null} [passedLocalDeck=null]
   * @param {number | null} [passedIndex=null]
   * @returns {Record<string, any> | null}
   */
  getEmergencyFallback: function (metadata, passedLocalDeck = null, passedIndex = null) {
    const self = /** @type {any} */ (this || ExamEngine);
    return executeEmergencyFallback(self, metadata, passedLocalDeck, passedIndex);
  }
};

// ============================================================================
// KHÓA CHUẨN 5 NAMED EXPORTS THEO MAPPING.MD (BẢO TOÀN `this` & 0 LỖI TSC)
// ============================================================================

/** @param {...any} args */
export const hydrateQuestion = (...args) =>
  typeof ExamEngine.hydrateQuestion === 'function'
    ? /** @type {any} */ (ExamEngine).hydrateQuestion.apply(ExamEngine, args)
    : Promise.reject(new Error('ExamEngine.hydrateQuestion is unavailable'));

/** @param {...any} args */
export const getEmergencyFallback = (...args) =>
  typeof ExamEngine.getEmergencyFallback === 'function'
    ? /** @type {any} */ (ExamEngine).getEmergencyFallback.apply(ExamEngine, args)
    : null;

/** @param {...any} args */
export const clearVolatileMemory = (...args) =>
  typeof ExamEngine.clearVolatileMemory === 'function'
    ? /** @type {any} */ (ExamEngine).clearVolatileMemory.apply(ExamEngine, args)
    : undefined;

/** @param {...any} args */
export const _generateFallbackData = (...args) =>
  typeof /** @type {any} */ (ExamEngine)._generateFallbackData === 'function'
    ? /** @type {any} */ (ExamEngine)._generateFallbackData.apply(ExamEngine, args)
    : null;

/** @param {...any} args */
export const _normalizeForMinigame = (...args) =>
  typeof /** @type {any} */ (ExamEngine)._normalizeForMinigame === 'function'
    ? /** @type {any} */ (ExamEngine)._normalizeForMinigame.apply(ExamEngine, args)
    : Promise.resolve(null);

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).ExamEngine = ExamEngine;
}

export default ExamEngine;