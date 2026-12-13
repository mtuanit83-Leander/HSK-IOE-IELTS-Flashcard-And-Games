// ============================================================================
// FILE 55a/154: src/features/games/scramble/scrambleUiConstants.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-3 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:52 (GMT+7)
// NHIỆM VỤ: Bộ hằng số giao diện & tiện ích Pure JS cho cụm Scramble UI
//           (`ScrambleSetup.jsx` & `ScrambleUI.jsx` — 0 React, 0 DOM, 4/4
//           named exports có caller thật, 0 export default thừa, sạch
//           0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip):
//           1. Giữ nội bộ bảng màu Tailwind tĩnh `SCRAMBLE_COLOR_THEMES`
//              (10 tông màu hệ thống chống Tailwind JIT purge) và xuất cổng
//              tra cứu an toàn `getScrambleTheme(mainColor)`.
//           2. Xuất danh sách mốc thời gian hợp lệ `VALID_TIME_LIMITS` và
//              bộ đọc + kiểm duyệt whitelist cấu hình `fc_scramble_config`
//              qua `Utils.safeJsonParse` (`getSavedScrambleConfig`).
//           3. Xuất bộ tính màu đồng hồ đếm ngược `getScrambleTimerColor`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';

/**
 * @typedef {{
 *   activeCard: string,
 *   activeIcon: string,
 *   primaryBtn: string,
 *   chunkSelected: string,
 *   pageBg: string,
 *   headerTitle: string,
 *   defBox: string,
 *   spinnerBorder: string,
 *   spinnerBox: string,
 *   spinnerText: string,
 *   pauseBtn: string
 * }} ScrambleColorTheme
 */

/**
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   timerMode: boolean,
 *   hardMode: boolean,
 *   aiMode: boolean,
 *   timeLimit: number,
 *   inputMethod: 'tap' | 'type' | 'voice',
 *   autoReadAnswer: boolean,
 *   suddenDeath: boolean
 * }} SavedScrambleConfig
 */

// ============================================================================
// 1. BẢNG MÀU TĨNH CHỐNG TAILWIND JIT PURGE (10 TÔNG MÀU HỆ THỐNG — NỘI BỘ)
// ============================================================================

/** @type {Record<string, ScrambleColorTheme>} */
const SCRAMBLE_COLOR_THEMES = {
  orange: {
    activeCard: 'border-orange-500 bg-orange-50 shadow-sm',
    activeIcon: 'text-orange-600',
    primaryBtn: 'bg-orange-600 hover:bg-orange-700',
    chunkSelected: 'bg-orange-500 text-white',
    pageBg: 'bg-orange-50',
    headerTitle: 'text-orange-700',
    defBox: 'bg-orange-50 border-orange-400',
    spinnerBorder: 'border-orange-200 border-t-orange-600',
    spinnerBox: 'border-orange-100',
    spinnerText: 'text-orange-700',
    pauseBtn: 'bg-orange-600'
  },
  sky: {
    activeCard: 'border-sky-500 bg-sky-50 shadow-sm',
    activeIcon: 'text-sky-600',
    primaryBtn: 'bg-sky-600 hover:bg-sky-700',
    chunkSelected: 'bg-sky-500 text-white',
    pageBg: 'bg-sky-50',
    headerTitle: 'text-sky-700',
    defBox: 'bg-sky-50 border-sky-400',
    spinnerBorder: 'border-sky-200 border-t-sky-600',
    spinnerBox: 'border-sky-100',
    spinnerText: 'text-sky-700',
    pauseBtn: 'bg-sky-600'
  },
  red: {
    activeCard: 'border-red-500 bg-red-50 shadow-sm',
    activeIcon: 'text-red-600',
    primaryBtn: 'bg-red-600 hover:bg-red-700',
    chunkSelected: 'bg-red-500 text-white',
    pageBg: 'bg-red-50',
    headerTitle: 'text-red-700',
    defBox: 'bg-red-50 border-red-400',
    spinnerBorder: 'border-red-200 border-t-red-600',
    spinnerBox: 'border-red-100',
    spinnerText: 'text-red-700',
    pauseBtn: 'bg-red-600'
  },
  indigo: {
    activeCard: 'border-indigo-500 bg-indigo-50 shadow-sm',
    activeIcon: 'text-indigo-600',
    primaryBtn: 'bg-indigo-600 hover:bg-indigo-700',
    chunkSelected: 'bg-indigo-500 text-white',
    pageBg: 'bg-indigo-50',
    headerTitle: 'text-indigo-700',
    defBox: 'bg-indigo-50 border-indigo-400',
    spinnerBorder: 'border-indigo-200 border-t-indigo-600',
    spinnerBox: 'border-indigo-100',
    spinnerText: 'text-indigo-700',
    pauseBtn: 'bg-indigo-600'
  },
  emerald: {
    activeCard: 'border-emerald-500 bg-emerald-50 shadow-sm',
    activeIcon: 'text-emerald-600',
    primaryBtn: 'bg-emerald-600 hover:bg-emerald-700',
    chunkSelected: 'bg-emerald-500 text-white',
    pageBg: 'bg-emerald-50',
    headerTitle: 'text-emerald-700',
    defBox: 'bg-emerald-50 border-emerald-400',
    spinnerBorder: 'border-emerald-200 border-t-emerald-600',
    spinnerBox: 'border-emerald-100',
    spinnerText: 'text-emerald-700',
    pauseBtn: 'bg-emerald-600'
  },
  purple: {
    activeCard: 'border-purple-500 bg-purple-50 shadow-sm',
    activeIcon: 'text-purple-600',
    primaryBtn: 'bg-purple-600 hover:bg-purple-700',
    chunkSelected: 'bg-purple-500 text-white',
    pageBg: 'bg-purple-50',
    headerTitle: 'text-purple-700',
    defBox: 'bg-purple-50 border-purple-400',
    spinnerBorder: 'border-purple-200 border-t-purple-600',
    spinnerBox: 'border-purple-100',
    spinnerText: 'text-purple-700',
    pauseBtn: 'bg-purple-600'
  },
  pink: {
    activeCard: 'border-pink-500 bg-pink-50 shadow-sm',
    activeIcon: 'text-pink-600',
    primaryBtn: 'bg-pink-600 hover:bg-pink-700',
    chunkSelected: 'bg-pink-500 text-white',
    pageBg: 'bg-pink-50',
    headerTitle: 'text-pink-700',
    defBox: 'bg-pink-50 border-pink-400',
    spinnerBorder: 'border-pink-200 border-t-pink-600',
    spinnerBox: 'border-pink-100',
    spinnerText: 'text-pink-700',
    pauseBtn: 'bg-pink-600'
  },
  cyan: {
    activeCard: 'border-cyan-500 bg-cyan-50 shadow-sm',
    activeIcon: 'text-cyan-600',
    primaryBtn: 'bg-cyan-600 hover:bg-cyan-700',
    chunkSelected: 'bg-cyan-500 text-white',
    pageBg: 'bg-cyan-50',
    headerTitle: 'text-cyan-700',
    defBox: 'bg-cyan-50 border-cyan-400',
    spinnerBorder: 'border-cyan-200 border-t-cyan-600',
    spinnerBox: 'border-cyan-100',
    spinnerText: 'text-cyan-700',
    pauseBtn: 'bg-cyan-600'
  },
  blue: {
    activeCard: 'border-blue-500 bg-blue-50 shadow-sm',
    activeIcon: 'text-blue-600',
    primaryBtn: 'bg-blue-600 hover:bg-blue-700',
    chunkSelected: 'bg-blue-500 text-white',
    pageBg: 'bg-blue-50',
    headerTitle: 'text-blue-700',
    defBox: 'bg-blue-50 border-blue-400',
    spinnerBorder: 'border-blue-200 border-t-blue-600',
    spinnerBox: 'border-blue-100',
    spinnerText: 'text-blue-700',
    pauseBtn: 'bg-blue-600'
  },
  slate: {
    activeCard: 'border-slate-500 bg-slate-50 shadow-sm',
    activeIcon: 'text-slate-600',
    primaryBtn: 'bg-slate-700 hover:bg-slate-800',
    chunkSelected: 'bg-slate-600 text-white',
    pageBg: 'bg-slate-50',
    headerTitle: 'text-slate-700',
    defBox: 'bg-slate-50 border-slate-400',
    spinnerBorder: 'border-slate-200 border-t-slate-600',
    spinnerBox: 'border-slate-100',
    spinnerText: 'text-slate-700',
    pauseBtn: 'bg-slate-700'
  }
};

// Danh sách phương thức nhập hợp lệ (giữ nội bộ sạch Knip)
const VALID_INPUT_METHODS = ['tap', 'type', 'voice'];

// Danh sách mốc giới hạn thời gian hợp lệ cho màn hình Setup (giây / câu)
export const VALID_TIME_LIMITS = [20, 30, 60, 90, 120];

// ============================================================================
// 2. HÀM TIỆN ÍCH THEME, WHITELIST CẤU HÌNH & MÀU ĐỒNG HỒ
// ============================================================================

/**
 * Lấy bảng lớp Tailwind tĩnh an toàn theo `mainColor` (fallback về `'orange'`).
 *
 * @param {string} mainColor
 * @returns {ScrambleColorTheme}
 */
export const getScrambleTheme = (mainColor) => {
  return SCRAMBLE_COLOR_THEMES[mainColor] || SCRAMBLE_COLOR_THEMES.orange;
};

/**
 * Đọc và kiểm duyệt whitelist cấu hình Ghép Câu (`fc_scramble_config`) an toàn từ LocalStorage.
 *
 * @returns {SavedScrambleConfig}
 */
export const getSavedScrambleConfig = () => {
  const raw =
    Utils && typeof Utils.safeJsonParse === 'function'
      ? Utils.safeJsonParse('fc_scramble_config', {})
      : {};
  const safeObj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  /** @type {'card' | 'ai_pure'} */
  const sourceMode = safeObj.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';

  /** @type {'tap' | 'type' | 'voice'} */
  const rawInput = VALID_INPUT_METHODS.includes(safeObj.inputMethod)
    ? safeObj.inputMethod
    : 'tap';
  const inputMethod = sourceMode === 'ai_pure' ? 'tap' : rawInput;

  const hardMode = Boolean(safeObj.hardMode);
  const aiMode =
    sourceMode === 'card' && hardMode && inputMethod === 'tap'
      ? Boolean(safeObj.aiMode)
      : false;

  const parsedTime = Number(safeObj.timeLimit);
  const timeLimit = VALID_TIME_LIMITS.includes(parsedTime) ? parsedTime : 60;

  return {
    sourceMode,
    timerMode: Boolean(safeObj.timerMode),
    hardMode,
    aiMode,
    timeLimit,
    inputMethod,
    autoReadAnswer: Boolean(safeObj.autoReadAnswer),
    suddenDeath: Boolean(safeObj.suddenDeath)
  };
};

/**
 * Tính lớp màu đồng hồ đếm ngược câu hỏi dựa trên tỷ lệ thời gian còn lại.
 *
 * @param {number} timeLeft
 * @param {number} totalLimit
 * @returns {string}
 */
export const getScrambleTimerColor = (timeLeft, totalLimit) => {
  const safeTotal = Number(totalLimit) > 0 ? Number(totalLimit) : 60;
  const safeTime = Number(timeLeft) >= 0 ? Number(timeLeft) : 0;
  const ratio = safeTime / safeTotal;
  if (ratio > 0.6) return 'text-green-600';
  if (ratio > 0.3) return 'text-orange-500';
  return 'text-red-600 animate-pulse';
};