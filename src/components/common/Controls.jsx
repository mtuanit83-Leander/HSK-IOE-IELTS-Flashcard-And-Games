// ============================================================================
// FILE 29/85: src/components/common/Controls.jsx
// NGUỒN GỐC: tang_3.js (Block 3.1)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 29/11/2026 - 13:06 (GMT+7)
// NHIỆM VỤ: Cung cấp các Component điều khiển dùng chung:
//           - AiModeSwitch (Công tắc 1: Làm giàu thông minh PA 1 / AI Mode Game)
//           - AiEnrichAllSwitch (Công tắc 2: Làm giàu ngầm vòng lặp vô hạn V6.0)
//           - MenuToggle (Nút gạt cấu hình dùng chung cho Mini-Games)
//           - LevelSelector (Bộ chọn Cấp độ Multi-select)
//           - TopicSelectorDropdown / TopicSelector (Bộ chọn Chủ đề Multi-select)
//           Nâng cấp Ver 1.0 (Chốt V6.0 + Chuẩn Radar 0/0/0/0 & 0 lỗi tsc):
//           1. Bổ sung `AiEnrichAllSwitch` đồng bộ kích thước & thẩm mỹ với
//              `AiModeSwitch`, phản ánh trực tiếp trạng thái `enrichWorkerStatus`
//              (enriching / paused / standby / backoff) & kiểm tra API Key 4 tầng.
//           2. Nâng cấp `hasStoredApiKey()` cho cả 2 công tắc AI (quét đủ 4 tầng
//              `fc_gemini_api_key` -> `fc_apikey` -> `fc_paid_apikey` -> `fc_apikey_pool`
//              thay vì đọc đơn lẻ `localStorage.getItem` không bọc `try/catch`).
//           3. Tĩnh hóa 100% bảng màu qua `CONTROL_COLOR_THEMES` cho `MenuToggle`,
//              `LevelSelector`, `TopicSelectorDropdown` (chống Tailwind JIT purge).
//           4. Gỡ sạch đọc `window.IoeDataEngine` (R06B = 0), bổ sung `type="button"`,
//              `role="switch"`, `aria-checked`, đóng Dropdown bằng `Escape` có
//              bảo vệ bộ gõ IME (`!e.isComposing`) và JSDoc đầy đủ 0 lỗi `tsc`.
// ============================================================================

import React, { useState, useEffect } from 'react';
import { Icons } from './Icons';
import { STORAGE_KEYS } from '@/config/constants';
import { Utils } from '@/utils/helpers';
import { IoeDataEngine } from '@/engines/pedagogyEngine';

/**
 * Bảng màu tĩnh cho MenuToggle, LevelSelector và TopicSelectorDropdown
 * (Chống tuyệt đối Tailwind CSS JIT purge class động ở bản build Production)
 * @type {Record<string, { boxActive: string, iconActive: string, titleActive: string, trackActive: string, labelText: string, itemActive: string, checkIcon: string, checkboxActive: string }>}
 */
const CONTROL_COLOR_THEMES = {
  blue: {
    boxActive: 'bg-blue-50 border-blue-200',
    iconActive: 'bg-blue-100 text-blue-600',
    titleActive: 'text-blue-800',
    trackActive: 'bg-blue-500',
    labelText: 'text-blue-700',
    itemActive: 'bg-blue-50 text-blue-700',
    checkIcon: 'text-blue-500',
    checkboxActive: 'bg-blue-500 border-blue-500 text-white'
  },
  sky: {
    boxActive: 'bg-sky-50 border-sky-200',
    iconActive: 'bg-sky-100 text-sky-600',
    titleActive: 'text-sky-800',
    trackActive: 'bg-sky-500',
    labelText: 'text-sky-700',
    itemActive: 'bg-sky-50 text-sky-700',
    checkIcon: 'text-sky-500',
    checkboxActive: 'bg-sky-500 border-sky-500 text-white'
  },
  red: {
    boxActive: 'bg-red-50 border-red-200',
    iconActive: 'bg-red-100 text-red-600',
    titleActive: 'text-red-800',
    trackActive: 'bg-red-500',
    labelText: 'text-red-700',
    itemActive: 'bg-red-50 text-red-700',
    checkIcon: 'text-red-500',
    checkboxActive: 'bg-red-500 border-red-500 text-white'
  },
  indigo: {
    boxActive: 'bg-indigo-50 border-indigo-200',
    iconActive: 'bg-indigo-100 text-indigo-600',
    titleActive: 'text-indigo-800',
    trackActive: 'bg-indigo-500',
    labelText: 'text-indigo-700',
    itemActive: 'bg-indigo-50 text-indigo-700',
    checkIcon: 'text-indigo-500',
    checkboxActive: 'bg-indigo-500 border-indigo-500 text-white'
  },
  purple: {
    boxActive: 'bg-purple-50 border-purple-200',
    iconActive: 'bg-purple-100 text-purple-600',
    titleActive: 'text-purple-800',
    trackActive: 'bg-purple-500',
    labelText: 'text-purple-700',
    itemActive: 'bg-purple-50 text-purple-700',
    checkIcon: 'text-purple-500',
    checkboxActive: 'bg-purple-500 border-purple-500 text-white'
  },
  violet: {
    boxActive: 'bg-violet-50 border-violet-200',
    iconActive: 'bg-violet-100 text-violet-600',
    titleActive: 'text-violet-800',
    trackActive: 'bg-violet-500',
    labelText: 'text-violet-700',
    itemActive: 'bg-violet-50 text-violet-700',
    checkIcon: 'text-violet-500',
    checkboxActive: 'bg-violet-500 border-violet-500 text-white'
  },
  emerald: {
    boxActive: 'bg-emerald-50 border-emerald-200',
    iconActive: 'bg-emerald-100 text-emerald-600',
    titleActive: 'text-emerald-800',
    trackActive: 'bg-emerald-500',
    labelText: 'text-emerald-700',
    itemActive: 'bg-emerald-50 text-emerald-700',
    checkIcon: 'text-emerald-500',
    checkboxActive: 'bg-emerald-500 border-emerald-500 text-white'
  },
  green: {
    boxActive: 'bg-green-50 border-green-200',
    iconActive: 'bg-green-100 text-green-600',
    titleActive: 'text-green-800',
    trackActive: 'bg-green-500',
    labelText: 'text-green-700',
    itemActive: 'bg-green-50 text-green-700',
    checkIcon: 'text-green-500',
    checkboxActive: 'bg-green-500 border-green-500 text-white'
  },
  teal: {
    boxActive: 'bg-teal-50 border-teal-200',
    iconActive: 'bg-teal-100 text-teal-600',
    titleActive: 'text-teal-800',
    trackActive: 'bg-teal-500',
    labelText: 'text-teal-700',
    itemActive: 'bg-teal-50 text-teal-700',
    checkIcon: 'text-teal-500',
    checkboxActive: 'bg-teal-500 border-teal-500 text-white'
  },
  cyan: {
    boxActive: 'bg-cyan-50 border-cyan-200',
    iconActive: 'bg-cyan-100 text-cyan-600',
    titleActive: 'text-cyan-800',
    trackActive: 'bg-cyan-500',
    labelText: 'text-cyan-700',
    itemActive: 'bg-cyan-50 text-cyan-700',
    checkIcon: 'text-cyan-500',
    checkboxActive: 'bg-cyan-500 border-cyan-500 text-white'
  },
  orange: {
    boxActive: 'bg-orange-50 border-orange-200',
    iconActive: 'bg-orange-100 text-orange-600',
    titleActive: 'text-orange-800',
    trackActive: 'bg-orange-500',
    labelText: 'text-orange-700',
    itemActive: 'bg-orange-50 text-orange-700',
    checkIcon: 'text-orange-500',
    checkboxActive: 'bg-orange-500 border-orange-500 text-white'
  },
  amber: {
    boxActive: 'bg-amber-50 border-amber-200',
    iconActive: 'bg-amber-100 text-amber-600',
    titleActive: 'text-amber-800',
    trackActive: 'bg-amber-500',
    labelText: 'text-amber-700',
    itemActive: 'bg-amber-50 text-amber-700',
    checkIcon: 'text-amber-500',
    checkboxActive: 'bg-amber-500 border-amber-500 text-white'
  },
  yellow: {
    boxActive: 'bg-yellow-50 border-yellow-200',
    iconActive: 'bg-yellow-100 text-yellow-600',
    titleActive: 'text-yellow-800',
    trackActive: 'bg-yellow-500',
    labelText: 'text-yellow-700',
    itemActive: 'bg-yellow-50 text-yellow-700',
    checkIcon: 'text-yellow-500',
    checkboxActive: 'bg-yellow-500 border-yellow-500 text-white'
  },
  pink: {
    boxActive: 'bg-pink-50 border-pink-200',
    iconActive: 'bg-pink-100 text-pink-600',
    titleActive: 'text-pink-800',
    trackActive: 'bg-pink-500',
    labelText: 'text-pink-700',
    itemActive: 'bg-pink-50 text-pink-700',
    checkIcon: 'text-pink-500',
    checkboxActive: 'bg-pink-500 border-pink-500 text-white'
  },
  rose: {
    boxActive: 'bg-rose-50 border-rose-200',
    iconActive: 'bg-rose-100 text-rose-600',
    titleActive: 'text-rose-800',
    trackActive: 'bg-rose-500',
    labelText: 'text-rose-700',
    itemActive: 'bg-rose-50 text-rose-700',
    checkIcon: 'text-rose-500',
    checkboxActive: 'bg-rose-500 border-rose-500 text-white'
  },
  slate: {
    boxActive: 'bg-slate-50 border-slate-200',
    iconActive: 'bg-slate-100 text-slate-600',
    titleActive: 'text-slate-800',
    trackActive: 'bg-slate-500',
    labelText: 'text-slate-700',
    itemActive: 'bg-slate-50 text-slate-700',
    checkIcon: 'text-slate-500',
    checkboxActive: 'bg-slate-500 border-slate-500 text-white'
  },
  gray: {
    boxActive: 'bg-gray-50 border-gray-200',
    iconActive: 'bg-gray-100 text-gray-600',
    titleActive: 'text-gray-800',
    trackActive: 'bg-gray-500',
    labelText: 'text-gray-700',
    itemActive: 'bg-gray-50 text-gray-700',
    checkIcon: 'text-gray-500',
    checkboxActive: 'bg-gray-500 border-gray-500 text-white'
  }
};

/**
 * Đọc chuỗi an toàn từ localStorage (chống lỗi Private Mode / môi trường test)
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
 * Kiểm tra xem người dùng có ít nhất 1 API Key hợp lệ trong 4 tầng kho lưu trữ hay không:
 * fc_gemini_api_key (STORAGE_KEYS.API_KEY) -> fc_apikey -> fc_paid_apikey -> fc_apikey_pool
 * @returns {boolean}
 */
const hasStoredApiKey = () => {
  /** @param {any} val */
  const cleanKey = (val) =>
    typeof val === 'string' ? val.replace(/["'\s]/g, '').trim() : '';

  const primaryKeyName = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
  if (cleanKey(safeStorageGet(primaryKeyName)).length >= 10) return true;

  if (primaryKeyName !== 'fc_apikey') {
    if (cleanKey(safeStorageGet('fc_apikey')).length >= 10) return true;
  }

  if (cleanKey(safeStorageGet('fc_paid_apikey')).length >= 10) return true;

  try {
    const pool = Utils?.safeJsonParse
      ? Utils.safeJsonParse('fc_apikey_pool', [])
      : [];
    if (Array.isArray(pool) && pool.some((k) => cleanKey(k).length >= 10)) {
      return true;
    }
  } catch {
    // Bỏ qua lỗi phân tích pool
  }

  return false;
};

/**
 * Công tắc 1: Bật/tắt chế độ AI tự động làm giàu thông minh (PA 1) hoặc AI Mode trong Game
 * @param {Record<string, any>} props
 */
export const AiModeSwitch = ({
  isAiMode = false,
  setAiMode = undefined,
  t: _t = undefined,
  onMissingKey = undefined,
  isLoading = false,
  className = '',
  disabled = false
}) => {
  /** @param {React.MouseEvent} e */
  const handleToggle = (e) => {
    e.stopPropagation();
    if (disabled) return;
    if (!isAiMode && !hasStoredApiKey()) {
      if (typeof onMissingKey === 'function') onMissingKey();
      return;
    }
    if (typeof setAiMode === 'function') {
      setAiMode(!isAiMode);
    }
  };

  const label = isLoading
    ? 'AI đang xử lý...'
    : isAiMode
    ? 'Chế độ AI thông minh: Tự động bổ sung thẻ đang học (Đang BẬT)'
    : 'Chế độ AI thông minh: Tự động bổ sung thẻ đang học (Đang TẮT)';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(isAiMode)}
      aria-label={label}
      disabled={Boolean(disabled)}
      className={`flex items-center gap-1 cursor-pointer p-1 rounded-lg hover:bg-gray-50/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      onClick={handleToggle}
      title={label}
    >
      <span className="relative flex items-center justify-center p-0.5">
        <Icons.Sparkles
          size={18}
          className={
            isLoading
              ? 'text-purple-600 animate-spin'
              : isAiMode
              ? 'text-purple-600 fill-purple-100'
              : 'text-gray-300'
          }
        />
      </span>
      <span
        className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-300 flex-none border shadow-sm flex items-center ${
          isAiMode
            ? 'bg-purple-500 border-purple-500'
            : 'bg-gray-200 border-gray-300'
        }`}
      >
        <span
          className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-300 block ${
            isAiMode ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};

/**
 * Công tắc 2 (V6.0): Bật/tắt chế độ Làm giàu Ngầm Toàn bộ Bộ thẻ (Vòng lặp Vô hạn Độc lập)
 * - Độc lập hoàn toàn với việc chuyển thẻ / lật thẻ / Shuffle.
 * - Phản ánh trực tiếp trạng thái `workerStatus` (đang chạy / tạm dừng nhường AI / đủ 100%).
 * @param {Record<string, any>} props
 */
export const AiEnrichAllSwitch = ({
  isEnrichAll = false,
  setIsEnrichAll = undefined,
  onMissingKey = undefined,
  workerStatus = null,
  className = '',
  disabled = false
}) => {
  const iconBag = /** @type {Record<string, any>} */ (Icons || {});
  const LoopIcon =
    iconBag.InfinityIcon ||
    iconBag.Layers ||
    iconBag.RefreshCw ||
    iconBag.Sparkles;

  const isWorkerAll = Boolean(isEnrichAll && workerStatus?.mode === 'all');
  const statusName = isWorkerAll ? String(workerStatus?.status || '') : '';
  const isEnrichingNow = statusName === 'enriching';
  const isPausedNow = statusName === 'paused';
  const isStandbyNow = statusName === 'standby';
  const isBackoffNow = statusName === 'backoff';

  /** @param {React.MouseEvent} e */
  const handleToggle = (e) => {
    e.stopPropagation();
    if (disabled) return;
    if (!isEnrichAll && !hasStoredApiKey()) {
      if (typeof onMissingKey === 'function') onMissingKey();
      return;
    }
    if (typeof setIsEnrichAll === 'function') {
      setIsEnrichAll(!isEnrichAll);
    }
  };

  let tooltipText =
    'Làm giàu ngầm toàn bộ bộ thẻ (Vòng lặp vô hạn — Đang TẮT)';
  if (isEnrichAll) {
    const passNum = Number(workerStatus?.passNumber) || 1;
    const doneCnt = Number(workerStatus?.completedCount) || 0;
    const totalCnt = Number(workerStatus?.totalCount) || 0;
    const skippedCnt = Number(workerStatus?.skippedInPassCount) || 0;

    if (isPausedNow) {
      tooltipText =
        'Làm giàu ngầm đang TẠM DỪNG nhường AI tương tác / Hộp thoại (Tự chạy tiếp khi đóng — Bấm để TẮT)';
    } else if (isStandbyNow) {
      tooltipText = `Làm giàu ngầm: Đã đủ ${doneCnt}/${totalCnt} thẻ — Đang chờ thẻ mới (Bấm để TẮT)`;
    } else if (isBackoffNow) {
      tooltipText = `Làm giàu ngầm: Chờ ${Number(workerStatus?.waitSec) || 0}s trước vòng V${passNum} (${doneCnt}/${totalCnt}) — Bấm để TẮT`;
    } else if (isEnrichingNow && workerStatus?.currentTerm) {
      tooltipText = `Làm giàu ngầm V${passNum} (${doneCnt}/${totalCnt}${
        skippedCnt > 0 ? `, tạm bỏ qua ${skippedCnt}` : ''
      }): Đang xử lý "${workerStatus.currentTerm}" (Bấm để TẮT)`;
    } else {
      tooltipText = `Làm giàu ngầm toàn bộ bộ thẻ V${passNum} (${doneCnt}/${totalCnt}) — Đang BẬT (Bấm để TẮT)`;
    }
  }

  const iconColorClass = !isEnrichAll
    ? 'text-gray-300'
    : isPausedNow
    ? 'text-amber-500'
    : isEnrichingNow
    ? 'text-emerald-600 animate-pulse'
    : 'text-emerald-600';

  const trackColorClass = !isEnrichAll
    ? 'bg-gray-200 border-gray-300'
    : isPausedNow
    ? 'bg-amber-500 border-amber-500'
    : 'bg-emerald-500 border-emerald-500';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(isEnrichAll)}
      aria-label={tooltipText}
      disabled={Boolean(disabled)}
      className={`flex items-center gap-1 cursor-pointer p-1 rounded-lg hover:bg-gray-50/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      onClick={handleToggle}
      title={tooltipText}
    >
      <span className="relative flex items-center justify-center p-0.5">
        {LoopIcon && <LoopIcon size={18} className={iconColorClass} />}
      </span>
      <span
        className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-300 flex-none border shadow-sm flex items-center ${trackColorClass}`}
      >
        <span
          className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-300 block ${
            isEnrichAll ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};

/**
 * Nút gạt cấu hình dùng chung trong các màn hình Setup của Mini-Games
 * @param {Record<string, any>} props
 */
export const MenuToggle = ({
  active = false,
  setActive = undefined,
  icon: Icon = undefined,
  color = 'blue',
  title = '',
  subtitle = '',
  extra = undefined,
  disabled = false
}) => {
  const theme = CONTROL_COLOR_THEMES[color] || CONTROL_COLOR_THEMES.blue;
  const activeClass = active ? theme.boxActive : 'bg-white border-gray-200';
  const disabledClass = disabled ? 'opacity-50 grayscale cursor-not-allowed' : '';

  const handleToggle = () => {
    if (!disabled && typeof setActive === 'function') {
      setActive(!active);
    }
  };

  /** @param {React.KeyboardEvent} e */
  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleToggle();
    }
  };

  return (
    <div
      className={`px-4 py-3 rounded-xl border transition-all ${activeClass} ${disabledClass}`}
    >
      <div
        role="switch"
        tabIndex={disabled ? -1 : 0}
        aria-checked={Boolean(active)}
        aria-disabled={Boolean(disabled)}
        className={`flex items-center justify-between outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-lg ${
          !disabled ? 'cursor-pointer' : ''
        }`}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3">
          {Icon && (
            <div
              className={`p-2 rounded-full ${
                active ? theme.iconActive : 'bg-gray-100 text-gray-400'
              }`}
            >
              <Icon size={18} />
            </div>
          )}
          <div className="text-left">
            <div
              className={`text-sm font-bold ${
                active ? theme.titleActive : 'text-gray-600'
              }`}
            >
              {title}
            </div>
            <div className="text-xs text-gray-500">{subtitle}</div>
          </div>
        </div>
        <div
          className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-300 flex-none ${
            active ? theme.trackActive : 'bg-gray-300'
          }`}
        >
          <div
            className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-300 ${
              active ? 'translate-x-5' : ''
            }`}
          />
        </div>
      </div>
      {active && extra && !disabled && extra}
    </div>
  );
};

/**
 * Bộ chọn Cấp độ (Level Selector) - Hỗ trợ Multi-select (Chọn nhiều cấp độ cùng lúc)
 * @param {Record<string, any>} props
 */
export const LevelSelector = ({
  lang = 'en',
  currentLevel = [],
  onSelectLevel = undefined,
  mainColor = 'blue'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const theme = CONTROL_COLOR_THEMES[mainColor] || CONTROL_COLOR_THEMES.blue;

  // Đóng Dropdown bằng phím Escape (có bảo vệ bộ gõ IME)
  useEffect(() => {
    if (!isOpen) return undefined;
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const enLevels = [
    { id: 'en_level_1', label: 'Kiddie', sub: 'Lớp 1-2' },
    { id: 'en_level_2', label: 'Junior', sub: 'Lớp 3-4' },
    { id: 'en_level_3', label: 'Junior+', sub: 'Lớp 5' },
    { id: 'en_level_4', label: 'Discovery', sub: 'Lớp 6-7' },
    { id: 'en_level_5', label: 'Discovery+', sub: 'Lớp 8-9' },
    { id: 'en_level_6', label: 'Pre-IELTS', sub: 'IELTS 4.0' },
    { id: 'en_level_7', label: 'Breakthrough', sub: 'IELTS 5.0' },
    { id: 'en_level_8', label: 'Academic', sub: 'IELTS 6.5' },
    { id: 'en_level_9', label: 'Expert', sub: 'IELTS 7.5+' }
  ];

  const zhLevels = [
    { id: 'zh_level_1', label: 'HSK 1', sub: 'Sơ cấp' },
    { id: 'zh_level_2', label: 'HSK 2', sub: 'Sơ cấp' },
    { id: 'zh_level_3', label: 'HSK 3', sub: 'Sơ cấp' },
    { id: 'zh_level_4', label: 'HSK 4', sub: 'Trung cấp' },
    { id: 'zh_level_5', label: 'HSK 5', sub: 'Trung cấp' },
    { id: 'zh_level_6', label: 'HSK 6', sub: 'Trung cấp' },
    { id: 'zh_level_7', label: 'HSK 7', sub: 'Cao cấp' },
    { id: 'zh_level_8', label: 'HSK 8', sub: 'Cao cấp' },
    { id: 'zh_level_9', label: 'HSK 9', sub: 'Cao cấp' }
  ];

  const levels = lang === 'zh' ? zhLevels : enLevels;

  // Tự động chuẩn hóa String (legacy) sang Array
  /** @type {string[]} */
  const currentArr = Array.isArray(currentLevel)
    ? currentLevel
    : currentLevel
    ? [String(currentLevel)]
    : [];

  /** @param {string} id */
  const handleToggle = (id) => {
    if (typeof onSelectLevel !== 'function') return;
    if (currentArr.includes(id)) {
      onSelectLevel(currentArr.filter((x) => x !== id));
    } else {
      onSelectLevel([...currentArr, id]);
    }
  };

  // Tính toán nhãn hiển thị bên ngoài Dropdown
  let displayMain = 'Tất cả';
  let displaySub = 'Cấp độ';
  if (currentArr.length === 1) {
    const obj = levels.find((l) => l.id === currentArr[0]);
    if (obj) {
      displayMain = obj.label;
      displaySub = obj.sub;
    }
  } else if (currentArr.length > 1) {
    displayMain = `Đã chọn ${currentArr.length}`;
    displaySub = 'Nhiều cấp độ';
  }

  return (
    <div className="relative inline-block text-left w-full h-full">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between w-full h-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 transition-colors"
      >
        <div className="flex flex-col items-start overflow-hidden">
          <span
            className={`text-[10px] sm:text-[11px] font-bold ${theme.labelText} leading-none truncate`}
          >
            {displayMain}
          </span>
          <span className="text-[8px] sm:text-[9px] text-gray-400 font-medium leading-none mt-1 truncate">
            {displaySub}
          </span>
        </div>
        <Icons.ChevronDown
          size={14}
          className={`text-gray-400 transition-transform duration-200 shrink-0 ml-1 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
      )}

      {isOpen && (
        <div
          role="listbox"
          className="absolute right-0 left-0 mt-1 min-w-[160px] bg-white border border-gray-100 rounded-xl shadow-lg z-50 py-1 animate-in fade-in slide-in-from-top-1 max-h-[60vh] overflow-y-auto custom-scrollbar"
        >
          {/* Nút Reset chọn tất cả */}
          <button
            type="button"
            onClick={() => {
              if (typeof onSelectLevel === 'function') onSelectLevel([]);
              setIsOpen(false);
            }}
            className={`w-full text-left px-3 py-2 flex items-center justify-between border-b border-gray-100 transition-colors ${
              currentArr.length === 0
                ? theme.itemActive
                : 'text-gray-700 hover:bg-gray-50'
            }`}
          >
            <span className="font-bold text-sm">Tất cả cấp độ</span>
            {currentArr.length === 0 && (
              <Icons.Check size={16} className={theme.checkIcon} />
            )}
          </button>

          {/* Danh sách các Cấp độ với Checkbox */}
          {levels.map((lv) => {
            const isSelected = currentArr.includes(lv.id);
            return (
              <button
                type="button"
                key={lv.id}
                onClick={() => handleToggle(lv.id)}
                className="w-full text-left px-3 py-2.5 flex items-center gap-3 transition-colors hover:bg-gray-50"
              >
                <div
                  className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                    isSelected
                      ? theme.checkboxActive
                      : 'border-gray-300 bg-white'
                  }`}
                >
                  {isSelected && <Icons.Check size={12} strokeWidth={3} />}
                </div>
                <div className="flex flex-col flex-1">
                  <span
                    className={`font-bold text-sm ${
                      isSelected ? theme.labelText : 'text-gray-700'
                    }`}
                  >
                    {lv.label}
                  </span>
                  <span className="text-[10px] text-gray-400">{lv.sub}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/**
 * Bộ chọn Chủ đề (Topic Selector) - Hỗ trợ Multi-select kèm xử lý chuỗi an toàn
 * @param {Record<string, any>} props
 */
export const TopicSelectorDropdown = ({
  currentLevel = [],
  currentTopic = [],
  onSelectTopic = undefined,
  mainColor = 'blue'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const theme = CONTROL_COLOR_THEMES[mainColor] || CONTROL_COLOR_THEMES.blue;

  // Đóng Dropdown bằng phím Escape (có bảo vệ bộ gõ IME)
  useEffect(() => {
    if (!isOpen) return undefined;
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Mảng hóa state cho tương thích ngược (chống TypeError)
  /** @type {string[]} */
  const levelArr = Array.isArray(currentLevel)
    ? currentLevel
    : currentLevel
    ? [String(currentLevel)]
    : [];
  /** @type {string[]} */
  const topicArr = Array.isArray(currentTopic)
    ? currentTopic
    : currentTopic
    ? [String(currentTopic)]
    : [];

  const fallbackTopics = [
    'Self & Body',
    'Social Connections',
    'Living Spaces',
    'The Natural World',
    'Food & Health',
    'Daily Life & Leisure',
    'School & Career',
    'Travel & Exploration',
    'Other'
  ];

  // Hợp nhất Chủ đề trực tiếp từ ES Module IoeDataEngine (0 phụ thuộc window.*)
  /** @type {string[]} */
  let topics = fallbackTopics;
  const rawTopics = /** @type {any} */ (IoeDataEngine)?.TOPICS || null;

  if (Array.isArray(rawTopics) && rawTopics.length > 0) {
    topics = rawTopics;
  } else if (
    rawTopics &&
    typeof rawTopics === 'object' &&
    !Array.isArray(rawTopics)
  ) {
    /** @type {Set<string>} */
    const merged = new Set();
    if (levelArr.length > 0) {
      levelArr.forEach((lv) => {
        if (rawTopics[lv] && Array.isArray(rawTopics[lv])) {
          rawTopics[lv].forEach((/** @type {string} */ item) => merged.add(item));
        }
      });
      if (merged.size > 0) topics = Array.from(merged);
    } else {
      Object.values(rawTopics).forEach((arr) => {
        if (Array.isArray(arr)) {
          arr.forEach((/** @type {string} */ item) => merged.add(item));
        }
      });
      if (merged.size > 0) topics = Array.from(merged);
    }
  }

  /** @param {string} topic */
  const handleToggle = (topic) => {
    if (typeof onSelectTopic !== 'function') return;
    if (topicArr.includes(topic)) {
      onSelectTopic(topicArr.filter((x) => x !== topic));
    } else {
      onSelectTopic([...topicArr, topic]);
    }
  };

  // Tính toán nhãn hiển thị an toàn tuyệt đối (không dùng .split)
  let displayLabel = 'Tất cả chủ đề';
  if (topicArr.length === 1) {
    const firstTopic = topicArr[0];
    if (typeof firstTopic === 'string') {
      const braceIndex = firstTopic.indexOf(' (');
      const cleanTopic =
        braceIndex !== -1 ? firstTopic.substring(0, braceIndex) : firstTopic;
      displayLabel =
        cleanTopic.length > 15
          ? cleanTopic.substring(0, 15) + '...'
          : cleanTopic;
    } else {
      displayLabel = '1 chủ đề';
    }
  } else if (topicArr.length > 1) {
    displayLabel = `Đã chọn ${topicArr.length} chủ đề`;
  }

  return (
    <div className="relative inline-block text-left w-full h-full">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between w-full h-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 transition-colors"
      >
        <div className="flex flex-col items-start overflow-hidden w-full">
          <span
            className={`text-[10px] sm:text-[11px] font-bold ${theme.labelText} leading-none truncate`}
          >
            Chủ đề
          </span>
          <span className="text-[8px] sm:text-[9px] text-gray-500 font-medium leading-none mt-1 truncate w-full text-left">
            {displayLabel}
          </span>
        </div>
        <Icons.ChevronDown
          size={14}
          className={`text-gray-400 transition-transform duration-200 shrink-0 ml-1 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
      )}

      {isOpen && (
        <div
          role="listbox"
          className="absolute right-0 left-0 mt-1 min-w-[200px] bg-white border border-gray-100 rounded-xl shadow-lg z-50 py-1 animate-in fade-in slide-in-from-top-1 max-h-[60vh] overflow-y-auto custom-scrollbar"
        >
          {/* Nút Reset chọn tất cả */}
          <button
            type="button"
            onClick={() => {
              if (typeof onSelectTopic === 'function') onSelectTopic([]);
              setIsOpen(false);
            }}
            className={`w-full text-left px-3 py-2 flex items-center justify-between border-b border-gray-100 transition-colors ${
              topicArr.length === 0
                ? theme.itemActive
                : 'text-gray-700 hover:bg-gray-50'
            }`}
          >
            <span className="font-bold text-sm">Tất cả chủ đề</span>
            {topicArr.length === 0 && (
              <Icons.Check size={16} className={theme.checkIcon} />
            )}
          </button>

          {/* Danh sách Chủ đề với Checkbox */}
          {topics.map((topic, idx) => {
            const isSelected = topicArr.includes(topic);
            return (
              <button
                type="button"
                key={idx}
                onClick={() => handleToggle(topic)}
                className="w-full text-left px-3 py-2.5 flex items-start gap-3 transition-colors hover:bg-gray-50"
              >
                <div
                  className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                    isSelected
                      ? theme.checkboxActive
                      : 'border-gray-300 bg-white'
                  }`}
                >
                  {isSelected && <Icons.Check size={12} strokeWidth={3} />}
                </div>
                <span
                  className={`font-bold text-xs w-full leading-snug ${
                    isSelected ? theme.labelText : 'text-gray-700'
                  }`}
                >
                  {topic}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const TopicSelector = TopicSelectorDropdown;

// Gắn vào window để tương thích ngược với các module đang chuyển đổi
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.AiModeSwitch = AiModeSwitch;
  win.AiEnrichAllSwitch = AiEnrichAllSwitch;
  win.MenuToggle = MenuToggle;
  win.LevelSelector = LevelSelector;
  win.TopicSelectorDropdown = TopicSelectorDropdown;
  win.TopicSelector = TopicSelectorDropdown;
}