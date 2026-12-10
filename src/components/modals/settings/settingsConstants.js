// ============================================================================
// FILE 37a/95: src/components/modals/settings/settingsConstants.js
// NGUỒN GỐC: Tầng 4 - SettingsModal Sub-Module (Sóng 3B — Pure JS Utilities)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 22:19 (GMT+7)
// NHIỆM VỤ: Gom toàn bộ hằng số màu tĩnh chống Tailwind JIT purge, tùy chọn
//           giao diện/phông chữ, tiện ích đọc/xóa Storage an toàn, phân giải
//           giọng Hệ thống tách riêng EN/ZH & giọng Phát nền Phương án 1,
//           parser chuỗi thời lượng SRS, thống kê API Key Pool 3 tầng và
//           định dạng nhãn kết quả Diagnostic Probe (Pure JS, 0 React).
//           Nâng cấp Ver 1.1 (Phương án B — Sạch Tầng 5 Knip):
//           - Gỡ `export` nội bộ thừa trên `SETTINGS_COLOR_THEMES`,
//             `getDefaultBgVoiceId` và dọn hàm thừa `getSrsRowTheme`.
//           - Giữ nguyên vẹn 18/18 named exports đang được 4 mô-đun cài đặt
//             sử dụng, bảo toàn 0/0/0/0 Radar Audit & 0 lỗi tsc.
// ============================================================================

import { STORAGE_KEYS } from '../../../config/constants';
import { Utils } from '../../../utils/helpers';
import {
  BG_VOICE_PRESETS,
  DEFAULT_BG_VOICE_BY_LANG
} from '../../../services/backgroundAudioEngine';

/**
 * @typedef {Object} BgVoicePresetItem
 * @property {string} id
 * @property {string} label
 * @property {string} [desc]
 */

/**
 * @typedef {Object} BgAudioProbeResult
 * @property {boolean} ok
 * @property {'worker' | 'mp3' | 'system' | 'failed' | 'muted'} mode
 * @property {string} providerLabel
 * @property {number} durationMs
 * @property {string} errorReason
 * @property {boolean} canRunLocked
 */

/**
 * @typedef {Object} SettingsColorTheme
 * @property {string} optionActive
 * @property {string} accent
 * @property {string} voiceBtn
 * @property {string} tokenText
 * @property {string} aiResetBtn
 * @property {string} primaryBtn
 * @property {string} bgBox
 * @property {string} bgTitle
 */

/**
 * @typedef {Object} SrsRowTheme
 * @property {string} border
 * @property {string} text
 */

/**
 * @typedef {Object} SrsDurationParts
 * @property {number} d
 * @property {number} h
 * @property {number} m
 */

/**
 * Danh sách giọng phát nền dự phòng phòng thủ nếu nguồn import bị mock thiếu trong kiểm thử
 * @type {{ en: BgVoicePresetItem[], zh: BgVoicePresetItem[] }}
 */
const FALLBACK_BG_VOICE_PRESETS = {
  en: [
    { id: 'google_en_us', label: 'Google US English (Anh - Mỹ · Mặc định)' },
    { id: 'google_en_gb', label: 'Google UK English (Anh - Anh)' },
    { id: 'google_en_au', label: 'Google AU English (Anh - Úc)' },
    { id: 'baidu_en', label: 'Baidu English (Nữ chuẩn)' },
    {
      id: 'system',
      label: 'Theo giọng Hệ thống ở trên (Chỉ khi mở màn hình / PC)'
    }
  ],
  zh: [
    {
      id: 'google_zh_cn',
      label: 'Google 普通话 (Trung Quốc Đại lục · Mặc định)'
    },
    { id: 'google_zh_tw', label: 'Google 國語 (Đài Loan)' },
    { id: 'google_zh_hk', label: 'Google 粵語 (Quảng Đông)' },
    { id: 'baidu_zh', label: 'Baidu 中文 (Nữ Bắc Kinh)' },
    {
      id: 'system',
      label: 'Theo giọng Hệ thống ở trên (Chỉ khi mở màn hình / PC)'
    }
  ]
};

/**
 * Bảng màu tĩnh 100% chống Tailwind JIT purge (Diệt F22) — chỉ dùng qua getSettingsTheme
 * @type {Record<string, SettingsColorTheme>}
 */
const SETTINGS_COLOR_THEMES = {
  sky: {
    optionActive: 'bg-white text-sky-600 shadow',
    accent: 'accent-sky-500',
    voiceBtn: 'bg-sky-100 text-sky-600 hover:bg-sky-200',
    tokenText: 'text-sky-600',
    aiResetBtn: 'text-sky-600 border border-sky-200 hover:bg-sky-50',
    primaryBtn: 'bg-sky-600 hover:bg-sky-700',
    bgBox: 'bg-sky-50 border-sky-200',
    bgTitle: 'text-sky-800'
  },
  blue: {
    optionActive: 'bg-white text-blue-600 shadow',
    accent: 'accent-blue-500',
    voiceBtn: 'bg-blue-100 text-blue-600 hover:bg-blue-200',
    tokenText: 'text-blue-600',
    aiResetBtn: 'text-blue-600 border border-blue-200 hover:bg-blue-50',
    primaryBtn: 'bg-blue-600 hover:bg-blue-700',
    bgBox: 'bg-blue-50 border-blue-200',
    bgTitle: 'text-blue-800'
  },
  red: {
    optionActive: 'bg-white text-red-600 shadow',
    accent: 'accent-red-500',
    voiceBtn: 'bg-red-100 text-red-600 hover:bg-red-200',
    tokenText: 'text-red-600',
    aiResetBtn: 'text-red-600 border border-red-200 hover:bg-red-50',
    primaryBtn: 'bg-red-600 hover:bg-red-700',
    bgBox: 'bg-red-50 border-red-200',
    bgTitle: 'text-red-800'
  },
  indigo: {
    optionActive: 'bg-white text-indigo-600 shadow',
    accent: 'accent-indigo-500',
    voiceBtn: 'bg-indigo-100 text-indigo-600 hover:bg-indigo-200',
    tokenText: 'text-indigo-600',
    aiResetBtn: 'text-indigo-600 border border-indigo-200 hover:bg-indigo-50',
    primaryBtn: 'bg-indigo-600 hover:bg-indigo-700',
    bgBox: 'bg-indigo-50 border-indigo-200',
    bgTitle: 'text-indigo-800'
  },
  emerald: {
    optionActive: 'bg-white text-emerald-600 shadow',
    accent: 'accent-emerald-500',
    voiceBtn: 'bg-emerald-100 text-emerald-600 hover:bg-emerald-200',
    tokenText: 'text-emerald-600',
    aiResetBtn: 'text-emerald-600 border border-emerald-200 hover:bg-emerald-50',
    primaryBtn: 'bg-emerald-600 hover:bg-emerald-700',
    bgBox: 'bg-emerald-50 border-emerald-200',
    bgTitle: 'text-emerald-800'
  },
  purple: {
    optionActive: 'bg-white text-purple-600 shadow',
    accent: 'accent-purple-500',
    voiceBtn: 'bg-purple-100 text-purple-600 hover:bg-purple-200',
    tokenText: 'text-purple-600',
    aiResetBtn: 'text-purple-600 border border-purple-200 hover:bg-purple-50',
    primaryBtn: 'bg-purple-600 hover:bg-purple-700',
    bgBox: 'bg-purple-50 border-purple-200',
    bgTitle: 'text-purple-800'
  },
  orange: {
    optionActive: 'bg-white text-orange-600 shadow',
    accent: 'accent-orange-500',
    voiceBtn: 'bg-orange-100 text-orange-600 hover:bg-orange-200',
    tokenText: 'text-orange-600',
    aiResetBtn: 'text-orange-600 border border-orange-200 hover:bg-orange-50',
    primaryBtn: 'bg-orange-600 hover:bg-orange-700',
    bgBox: 'bg-orange-50 border-orange-200',
    bgTitle: 'text-orange-800'
  },
  pink: {
    optionActive: 'bg-white text-pink-600 shadow',
    accent: 'accent-pink-500',
    voiceBtn: 'bg-pink-100 text-pink-600 hover:bg-pink-200',
    tokenText: 'text-pink-600',
    aiResetBtn: 'text-pink-600 border border-pink-200 hover:bg-pink-50',
    primaryBtn: 'bg-pink-600 hover:bg-pink-700',
    bgBox: 'bg-pink-50 border-pink-200',
    bgTitle: 'text-pink-800'
  },
  cyan: {
    optionActive: 'bg-white text-cyan-600 shadow',
    accent: 'accent-cyan-500',
    voiceBtn: 'bg-cyan-100 text-cyan-600 hover:bg-cyan-200',
    tokenText: 'text-cyan-600',
    aiResetBtn: 'text-cyan-600 border border-cyan-200 hover:bg-cyan-50',
    primaryBtn: 'bg-cyan-600 hover:bg-cyan-700',
    bgBox: 'bg-cyan-50 border-cyan-200',
    bgTitle: 'text-cyan-800'
  },
  slate: {
    optionActive: 'bg-white text-slate-600 shadow',
    accent: 'accent-slate-500',
    voiceBtn: 'bg-slate-100 text-slate-600 hover:bg-slate-200',
    tokenText: 'text-slate-600',
    aiResetBtn: 'text-slate-600 border border-slate-200 hover:bg-slate-50',
    primaryBtn: 'bg-slate-600 hover:bg-slate-700',
    bgBox: 'bg-slate-50 border-slate-200',
    bgTitle: 'text-slate-800'
  }
};

/**
 * Bảng màu tĩnh cho các hàng cấu hình SRS (Diệt F22)
 * @type {Record<string, SrsRowTheme>}
 */
export const SRS_ROW_THEMES = {
  orange: { border: 'border-orange-500', text: 'text-orange-600' },
  blue: { border: 'border-blue-500', text: 'text-blue-600' },
  green: { border: 'border-green-500', text: 'text-green-600' }
};

/**
 * Danh sách lựa chọn ngôn ngữ giao diện
 * @type {Array<{ val: string, label: string }>}
 */
export const UI_LANG_OPTIONS = [
  { val: 'en', label: 'EN' },
  { val: 'zh', label: 'CN' }
];

/**
 * Danh sách lựa chọn phông chữ mặt thẻ
 * @type {Array<{ val: string, label: string, style?: Record<string, string> }>}
 */
export const FONT_FAMILY_OPTIONS = [
  { val: 'sans', label: 'Sans' },
  { val: 'serif', label: 'Serif' },
  {
    val: 'kaiti',
    label: 'Ma Shan',
    style: { fontFamily: '"Ma Shan Zheng", cursive' }
  },
  {
    val: 'cn_kaiti',
    label: '楷体',
    style: {
      fontFamily: '"KaiTi", "STKaiti", "楷体", "Ma Shan Zheng", serif'
    }
  },
  {
    val: 'callig',
    label: 'Thư pháp',
    style: { fontFamily: '"Long Cang", cursive' }
  }
];

/**
 * Lấy bộ lớp màu tĩnh cho SettingsModal theo mainColor
 * @param {string} [mainColor='sky']
 * @returns {SettingsColorTheme}
 */
export const getSettingsTheme = (mainColor = 'sky') =>
  SETTINGS_COLOR_THEMES[mainColor] || SETTINGS_COLOR_THEMES.sky;

/**
 * Đọc an toàn một khóa chuỗi từ localStorage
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
 * Xóa an toàn một khóa khỏi localStorage
 * @param {string} key
 */
export const safeStorageRemove = (key) => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // Bỏ qua an toàn khi Private Mode hoặc trình duyệt khóa Storage
  }
};

/**
 * Làm sạch chuỗi API Key khỏi dấu nháy & khoảng trắng thừa
 * @param {any} raw
 * @returns {string}
 */
const cleanApiKey = (raw) =>
  typeof raw === 'string' ? raw.replace(/['"\s]/g, '').trim() : '';

/**
 * Kẹp số nguyên an toàn trong khoảng [min, max] (Diệt S18)
 * @param {any} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export const clampInt = (val, min, max) => {
  const num = parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
};

/**
 * Trích xuất tọa độ con trỏ an toàn cho cả chuột và cảm ứng (Diệt S19)
 * @param {MouseEvent | TouchEvent | import('react').MouseEvent | import('react').TouchEvent} ev
 * @returns {{ x: number, y: number } | null}
 */
export const getPointerCoords = (ev) => {
  if ('touches' in ev) {
    const touch = ev.touches?.[0] || ev.changedTouches?.[0];
    if (!touch) return null;
    return { x: touch.clientX, y: touch.clientY };
  }
  return { x: ev.clientX, y: ev.clientY };
};

/**
 * Kiểm tra 1 giọng Hệ thống có khớp ngôn ngữ học ('en' | 'zh') không
 * @param {any} voice
 * @param {'en' | 'zh'} lang
 * @returns {boolean}
 */
export const isVoiceForForeignLang = (voice, lang) => {
  const voiceLang = String(voice?.lang || '')
    .replace('_', '-')
    .toLowerCase();
  if (lang === 'zh') {
    return (
      voiceLang.startsWith('zh') ||
      voiceLang.startsWith('cmn') ||
      voiceLang.includes('cn') ||
      voiceLang.includes('tw') ||
      voiceLang.includes('hk')
    );
  }
  return voiceLang.startsWith('en');
};

/**
 * Lọc danh sách giọng Hệ thống phù hợp ngôn ngữ đang học (fallback đủ danh sách nếu trống)
 * @param {any[]} voices
 * @param {'en' | 'zh'} lang
 * @returns {any[]}
 */
export const getVoiceOptionsForLang = (voices, lang) => {
  const safeVoices = Array.isArray(voices) ? voices : [];
  const filteredVoices = safeVoices.filter((v) =>
    isVoiceForForeignLang(v, lang)
  );
  return filteredVoices.length > 0 ? filteredVoices : safeVoices;
};

/**
 * Xác định tên giọng Hệ thống đang chọn cho ngôn ngữ hiện tại
 * (tách riêng `selectedVoice_en` / `selectedVoice_zh`, tương thích ngược `selectedVoice`)
 * @param {Record<string, any>} settings
 * @param {'en' | 'zh'} lang
 * @param {any[]} voiceOptions
 * @returns {string}
 */
export const resolveActiveSystemVoiceName = (settings, lang, voiceOptions) => {
  const sysVoiceKey = lang === 'zh' ? 'selectedVoice_zh' : 'selectedVoice_en';
  const perLang = settings?.[sysVoiceKey];
  if (typeof perLang === 'string') {
    return perLang;
  }
  const legacy = settings?.selectedVoice;
  if (
    typeof legacy === 'string' &&
    legacy.trim() &&
    Array.isArray(voiceOptions) &&
    voiceOptions.some((v) => v?.name === legacy)
  ) {
    return legacy;
  }
  return '';
};

/**
 * Lấy danh sách giọng phát nền cố định theo ngôn ngữ đang học
 * @param {'en' | 'zh'} lang
 * @returns {BgVoicePresetItem[]}
 */
export const getBgVoicePresetsForLang = (lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const importedPresets = /** @type {Record<string, BgVoicePresetItem[]>} */ (
    BG_VOICE_PRESETS || {}
  );
  const list = importedPresets[safeLang];
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }
  return FALLBACK_BG_VOICE_PRESETS[safeLang];
};

/**
 * Lấy mã giọng phát nền mặc định cho ngôn ngữ đang học (nội bộ)
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const getDefaultBgVoiceId = (lang) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const map = /** @type {Record<string, string>} */ (
    DEFAULT_BG_VOICE_BY_LANG || {}
  );
  if (typeof map[safeLang] === 'string' && map[safeLang]) {
    return map[safeLang];
  }
  return safeLang === 'zh' ? 'google_zh_cn' : 'google_en_us';
};

/**
 * Xác định mã giọng phát nền cố định đang kích hoạt (Phương án 1)
 * @param {Record<string, any>} settings
 * @param {'en' | 'zh'} lang
 * @param {BgVoicePresetItem[]} bgVoicePresets
 * @returns {string}
 */
export const resolveActiveBgVoiceId = (settings, lang, bgVoicePresets) => {
  const bgVoiceKey = lang === 'zh' ? 'bgVoice_zh' : 'bgVoice_en';
  const saved = settings?.[bgVoiceKey];
  if (
    typeof saved === 'string' &&
    saved.trim() &&
    Array.isArray(bgVoicePresets) &&
    bgVoicePresets.some((p) => p.id === saved.trim())
  ) {
    return saved.trim();
  }
  return getDefaultBgVoiceId(lang);
};

/**
 * Phân giải chuỗi thời lượng SRS (VD: "2d 4h 15m") thành bộ { d, h, m } an toàn
 * @param {any} str
 * @returns {SrsDurationParts}
 */
export const parseSrsDurationStr = (str) => {
  let d = 0;
  let h = 0;
  let m = 0;
  if (typeof str !== 'string' || !str.trim()) return { d, h, m };
  const matchD = str.match(/(\d+)d/);
  if (matchD) d = clampInt(matchD[1], 0, 365);
  const matchH = str.match(/(\d+)h/);
  if (matchH) h = clampInt(matchH[1], 0, 23);
  const matchM = str.match(/(\d+)m/);
  if (matchM) m = clampInt(matchM[1], 0, 59);
  return { d, h, m };
};

/**
 * Định dạng bộ { d, h, m } thành chuỗi thời lượng SRS chuẩn
 * @param {SrsDurationParts} obj
 * @returns {string}
 */
export const formatSrsDurationObj = (obj) => {
  const parts = [];
  if (obj.d > 0) parts.push(`${obj.d}d`);
  if (obj.h > 0) parts.push(`${obj.h}h`);
  if (obj.m > 0) parts.push(`${obj.m}m`);
  return parts.join(' ') || '0m';
};

/**
 * Đọc thống kê API Key Pool & Key đang kích hoạt theo 3 tầng tương thích kép (Diệt F21)
 * @returns {{ count: number, active: string }}
 */
export const readKeyPoolStats = () => {
  const rawPool = Utils?.safeJsonParse
    ? Utils.safeJsonParse('fc_apikey_pool', [])
    : [];
  const validPoolCount = Array.isArray(rawPool)
    ? rawPool.filter((k) => cleanApiKey(k).length >= 10).length
    : 0;

  const primaryKey = cleanApiKey(
    safeStorageGet(STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key')
  );
  const legacyKey = cleanApiKey(safeStorageGet('fc_apikey'));
  const paidKey = cleanApiKey(safeStorageGet('fc_paid_apikey'));
  const activeKey = primaryKey || legacyKey || paidKey;

  return {
    count: validPoolCount,
    active: activeKey
      ? activeKey.length >= 5
        ? `...${activeKey.slice(-5)}`
        : `...${activeKey}`
      : 'Chưa có'
  };
};

/**
 * Đọc tổng Token đã dùng từ localStorage (chống NaN, fallback về prop totalTokens)
 * @param {number} [fallbackTotalTokens=0]
 * @returns {number}
 */
export const readSavedTotalTokens = (fallbackTotalTokens = 0) => {
  const rawSavedTokens = safeStorageGet('fc_total_tokens');
  if (rawSavedTokens !== '') {
    const parsedTokens = Number(rawSavedTokens);
    return Number.isFinite(parsedTokens) && parsedTokens >= 0
      ? Math.floor(parsedTokens)
      : 0;
  }
  const safePropTokens = Number(fallbackTotalTokens);
  return Number.isFinite(safePropTokens) && safePropTokens > 0
    ? Math.floor(safePropTokens)
    : 0;
};

/**
 * Định dạng thời gian phản hồi Diagnostic Probe thành nhãn dễ đọc ("420ms" / "1.2s")
 * @param {number | undefined} durationMs
 * @returns {string}
 */
export const formatProbeDurationLabel = (durationMs) => {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) {
    return '';
  }
  return durationMs >= 1000
    ? `${(durationMs / 1000).toFixed(1)}s`
    : `${Math.round(durationMs)}ms`;
};

/**
 * Chuyển đổi mã chế độ nguồn phát nền thành nhãn tiếng Việt ngắn gọn
 * @param {BgAudioProbeResult['mode'] | undefined} mode
 * @returns {string}
 */
export const getProbeModeLabel = (mode) => {
  if (mode === 'worker') return 'TTS Worker';
  if (mode === 'mp3') return 'MP3 Online';
  if (mode === 'system') return 'Giọng Hệ thống';
  if (mode === 'muted') return 'Tắt tiếng';
  return 'Thất bại';
};