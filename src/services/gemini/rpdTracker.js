// ============================================================================
// FILE 14a/100: src/services/gemini/rpdTracker.js
// NGUỒN GỐC: Tầng 2 - Tách từ src/services/geminiApi.js (Ver 1.3)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:43 (GMT+7)
// NHIỆM VỤ: Bộ đếm RPD (Requests Per Day) Thông minh — Ma trận 2 chiều
//           (API Key x Model AI) tự động reset hạn mức theo mốc 15:00 giờ VN
//           (00:00 PST), hỗ trợ đánh dấu cạn hạn mức (`markExhausted`), kiểm tra
//           ngưỡng (`isExhausted`) và xuất ma trận (`getMatrix`) cho ApiKeyModal
//           (100% qua safeLocalStorageSet, 0/0/0/0 Radar, 0 tsc & sạch Knip).
// ============================================================================

import { STORAGE_KEYS, AI_MODELS } from '../../config/constants.js';
import { safeJsonParse, safeLocalStorageSet } from '../../utils/helpers.js';
import { cleanApiKey } from './apiLockQueue.js';

/**
 * @typedef {Object} RpdTrackerState
 * @property {string} quotaDay
 * @property {Record<string, Record<string, number>>} usage
 */

// ============================================================================
// BỘ ĐẾM RPD (REQUESTS PER DAY) THÔNG MINH - MA TRẬN 2 CHIỀU
// ============================================================================
export const RPDTracker = {
  /**
   * Tính ngày Quota hiện hành theo múi giờ Việt Nam (GMT+7).
   * Google reset hạn mức lúc 00:00 giờ Thái Bình Dương (~15:00 giờ Việt Nam),
   * nên trước 15:00 giờ VN vẫn tính vào ngày Quota hôm trước.
   * @returns {string}
   */
  _getQuotaDay: function () {
    const now = new Date();
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    const vnTime = new Date(utc + 3600000 * 7);
    const qDate = new Date(vnTime);
    if (vnTime.getHours() < 15) {
      qDate.setDate(qDate.getDate() - 1);
    }
    const yyyy = qDate.getFullYear();
    const mm = String(qDate.getMonth() + 1).padStart(2, '0');
    const dd = String(qDate.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },

  /**
   * Nạp trạng thái RPD từ storage và tự reset khi sang ngày Quota mới
   * @returns {RpdTrackerState}
   */
  _load: function () {
    const key = STORAGE_KEYS?.QUOTA_TRACKER || 'fc_quota_tracker';
    /** @type {any} */
    let data = safeJsonParse(key, null);
    const currentQuotaDay = this._getQuotaDay();
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      data.quotaDay !== currentQuotaDay ||
      !data.usage ||
      typeof data.usage !== 'object' ||
      Array.isArray(data.usage)
    ) {
      data = { quotaDay: currentQuotaDay, usage: {} };
      safeLocalStorageSet(key, data);
    }
    return /** @type {RpdTrackerState} */ (data);
  },

  /**
   * Ghi trạng thái RPD an toàn xuống storage (0 localStorage trần)
   * @param {RpdTrackerState} data
   */
  _save: function (data) {
    const key = STORAGE_KEYS?.QUOTA_TRACKER || 'fc_quota_tracker';
    safeLocalStorageSet(key, data);
  },

  /**
   * Lấy số lượt đã dùng của 1 cặp (Key, Model) hoặc toàn bộ bản đồ usage nếu bỏ trống tham số
   * @param {string} [key]
   * @param {string} [modelId]
   * @returns {any}
   */
  getUsage: function (key, modelId) {
    const data = this._load();
    if (!key && !modelId) return data.usage || {};
    if (!key || !modelId) return 0;
    const cleanK = cleanApiKey(String(key));
    return data.usage[cleanK]?.[modelId] || data.usage[key]?.[modelId] || 0;
  },

  /**
   * Tăng bộ đếm lên +1 sau mỗi lượt gọi thành công cho cặp (Key, Model)
   * @param {string} key
   * @param {string} modelId
   */
  incrementUsage: function (key, modelId) {
    if (!key || !modelId) return;
    const cleanK = cleanApiKey(String(key));
    if (!cleanK) return;
    const data = this._load();
    if (!data.usage[cleanK]) data.usage[cleanK] = {};
    data.usage[cleanK][modelId] = (data.usage[cleanK][modelId] || 0) + 1;
    this._save(data);
  },

  /**
   * Alias tương thích hợp đồng Mapping.md
   * @param {string} key
   * @param {string} modelId
   */
  increment: function (key, modelId) {
    return this.incrementUsage(key, modelId);
  },

  /**
   * Đánh dấu cạn hạn ngạch ngày cho cặp (Key, Model) khi Google báo 429 Quota
   * @param {string} key
   * @param {string} modelId
   * @param {number | null} [limitOverride=null]
   */
  markExhausted: function (key, modelId, limitOverride = null) {
    if (!key || !modelId) return;
    const cleanK = cleanApiKey(String(key));
    if (!cleanK) return;
    const modelObj = Array.isArray(AI_MODELS)
      ? AI_MODELS.find((m) => m.id === modelId)
      : null;
    const limit =
      limitOverride !== null && Number.isFinite(Number(limitOverride))
        ? Number(limitOverride)
        : modelObj?.rpdLimit || 500;
    const data = this._load();
    if (!data.usage[cleanK]) data.usage[cleanK] = {};
    const current = data.usage[cleanK][modelId] || 0;
    if (current < limit) {
      data.usage[cleanK][modelId] = limit;
      this._save(data);
    }
  },

  /**
   * Kiểm tra cặp (Key, Model) đã chạm trần RPD ngày chưa
   * @param {string} key
   * @param {string} modelId
   * @param {number | null} [limitOverride=null]
   * @returns {boolean}
   */
  isExhausted: function (key, modelId, limitOverride = null) {
    if (!key || !modelId) return false;
    const used = Number(this.getUsage(key, modelId)) || 0;
    if (limitOverride !== null && Number.isFinite(Number(limitOverride))) {
      return used >= Number(limitOverride);
    }
    const modelObj = Array.isArray(AI_MODELS)
      ? AI_MODELS.find((m) => m.id === modelId)
      : null;
    const limit = modelObj?.rpdLimit || 500;
    return used >= limit;
  },

  /**
   * Xuất ma trận 2 chiều (Key x Model) phục vụ Radar hiển thị trên ApiKeyModal
   * @param {string[]} [keys=[]]
   * @param {Array<string | { id: string }>} [models=AI_MODELS]
   * @returns {Record<string, Record<string, number>>}
   */
  getMatrix: function (keys = [], models = AI_MODELS || []) {
    /** @type {Record<string, Record<string, number>>} */
    const matrix = {};
    const keyList = Array.isArray(keys) ? keys : [];
    const modelList = Array.isArray(models) ? models : [];
    keyList.forEach((k) => {
      const cleanK = cleanApiKey(String(k));
      if (!cleanK) return;
      matrix[cleanK] = {};
      modelList.forEach((m) => {
        const mId = typeof m === 'string' ? m : m.id;
        matrix[cleanK][mId] = Number(this.getUsage(cleanK, mId)) || 0;
      });
    });
    return matrix;
  }
};