// ============================================================================
// FILE: src/features/games/common/SyllabusControls.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Bộ điều khiển Giáo trình Dùng chung
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:39 (GMT+7)
// NHIỆM VỤ: Cung cấp 2 Component giao diện dùng chung cho 10/10 Mini-Games &
//           màn hình Setup Khảo thí (Cycle-free DAG, 0 localStorage trực tiếp,
//           bảng màu tĩnh chống Tailwind JIT purge, 0 export default thừa,
//           sạch tsc / Knip / Radar):
//           1. `ContentTierSelector`: Chọn 3 bậc độ sâu kiến thức `Low / Middle / High`
//              kèm phụ đề Tiếng Việt động & dải độ dài câu mục tiêu (hỗ trợ cả
//              đơn cấp lẫn Multi-select nhiều cấp độ).
//           2. `SyllabusFocusSelector`: Mặc định `Tự động xoay vòng (N chuyên đề)`
//              phủ 100% Shuffle-Bag, kèm Dropdown phân nhóm `optgroup` để ghim
//              1 chuyên đề luyện sâu 5 góc độ & nút `Đặt lại xoay vòng`.
// ============================================================================

import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import {
  getContentTierOptions,
  getSyllabusTopics,
  resetSyllabusRotation
} from '@/engines/pedagogy/grammarSyllabusEngine';

/**
 * Bảng màu tĩnh cho 3 bậc độ sâu (`low` / `middle` / `high`) chống Tailwind JIT purge.
 * @type {Record<'low' | 'middle' | 'high', {
 *   activeCard: string,
 *   badge: string,
 *   dot: string
 * }>}
 */
const TIER_BUTTON_STYLES = {
  low: {
    activeCard: 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-sm',
    badge: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500'
  },
  middle: {
    activeCard: 'border-indigo-500 bg-indigo-50 text-indigo-800 shadow-sm',
    badge: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    dot: 'bg-indigo-500'
  },
  high: {
    activeCard: 'border-purple-600 bg-purple-50 text-purple-900 shadow-sm',
    badge: 'bg-purple-100 text-purple-700 border-purple-200',
    dot: 'bg-purple-600'
  }
};

/**
 * Chuẩn hóa mã bậc độ sâu về `'low' | 'middle' | 'high'`.
 *
 * @param {any} rawTier
 * @returns {'low' | 'middle' | 'high'}
 */
const normalizeTierKey = (rawTier) => {
  const clean = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (clean === 'low' || clean === 'high') return clean;
  return 'middle';
};

// ============================================================================
// 1. COMPONENT CHỌN BẬC ĐỘ SÂU KIẾN THỨC: LOW / MIDDLE / HIGH
// ============================================================================

/**
 * Bộ chọn 3 bậc độ sâu kiến thức (`Low / Middle / High`) kèm phụ đề Tiếng Việt động
 * theo cấp độ & ngôn ngữ hiện tại.
 *
 * @param {{
 *   value?: 'low' | 'middle' | 'high' | string,
 *   onChange?: (tier: 'low' | 'middle' | 'high') => void,
 *   level?: any,
 *   lang?: string,
 *   title?: string,
 *   compact?: boolean,
 *   disabled?: boolean
 * }} props
 */
export const ContentTierSelector = ({
  value = 'middle',
  onChange = undefined,
  level = undefined,
  lang = 'en',
  title = 'Độ sâu kiến thức',
  compact = false,
  disabled = false
}) => {
  const activeTier = normalizeTierKey(value);

  const tierOptions = useMemo(
    () => getContentTierOptions(level, lang),
    [level, lang]
  );

  const selectedOption = useMemo(
    () => tierOptions.find((opt) => opt.id === activeTier) || tierOptions[1] || null,
    [tierOptions, activeTier]
  );

  const activeStyle = TIER_BUTTON_STYLES[activeTier];

  return (
    <div className="w-full rounded-2xl border border-gray-200 bg-gray-50/70 p-3 sm:p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <Icons.Layers size={15} className="text-indigo-500 shrink-0" />
          <span className="text-xs font-extrabold text-gray-700 uppercase tracking-wide truncate">
            {title}
          </span>
        </div>

        {selectedOption?.unitRange && (
          <span
            className={
              'text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ' +
              activeStyle.badge
            }
          >
            {selectedOption.unitRange}
          </span>
        )}
      </div>

      <div
        className="grid grid-cols-3 gap-2"
        role="group"
        aria-label={title}
      >
        {tierOptions.map((opt) => {
          const isSelected = opt.id === activeTier;
          const tierStyle = TIER_BUTTON_STYLES[opt.id] || TIER_BUTTON_STYLES.middle;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => {
                if (!disabled && typeof onChange === 'function') {
                  onChange(opt.id);
                }
              }}
              className={
                'rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all ' +
                (compact ? 'py-2 px-1.5 ' : 'py-2.5 px-2 ') +
                (disabled ? 'opacity-50 cursor-not-allowed ' : 'active:scale-95 ') +
                (isSelected
                  ? tierStyle.activeCard
                  : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')
              }
            >
              <span className="flex items-center gap-1 font-extrabold text-xs sm:text-sm leading-tight">
                <span
                  className={
                    'w-1.5 h-1.5 rounded-full shrink-0 ' +
                    (isSelected ? tierStyle.dot : 'bg-gray-300')
                  }
                />
                {opt.label}
              </span>
              <span className="text-[10px] leading-tight opacity-80 mt-0.5 line-clamp-2">
                {opt.subtitle}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 2. COMPONENT CHỌN CHUYÊN ĐỀ NGỮ PHÁP (AUTO SHUFFLE-BAG HOẶC GHIM CỐ ĐỊNH)
// ============================================================================

/**
 * Dropdown chọn chuyên đề ngữ pháp theo đúng `(lang, level, contentTier)`:
 * - Mặc định `'auto'`: Tự động xoay vòng phủ 100% chuyên đề (Shuffle-Bag).
 * - Ghim 1 chuyên đề cụ thể: AI tự xoay 5 góc độ x 8 bối cảnh đời sống.
 *
 * @param {{
 *   value?: string,
 *   onChange?: (focusId: string) => void,
 *   lang?: string,
 *   level?: any,
 *   contentTier?: 'low' | 'middle' | 'high' | string,
 *   gameType?: string,
 *   title?: string,
 *   disabled?: boolean,
 *   showResetButton?: boolean
 * }} props
 */
export const SyllabusFocusSelector = ({
  value = 'auto',
  onChange = undefined,
  lang = 'en',
  level = undefined,
  contentTier = 'middle',
  gameType = 'fill_blank',
  title = 'Chuyên đề ngữ pháp',
  disabled = false,
  showResetButton = true
}) => {
  const [justReset, setJustReset] = useState(false);
  const resetTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  const safeTier = normalizeTierKey(contentTier);

  const topics = useMemo(
    () =>
      getSyllabusTopics({
        lang,
        level,
        contentTier: safeTier,
        gameType
      }),
    [lang, level, safeTier, gameType]
  );

  const groupedTopics = useMemo(() => {
    /** @type {Map<string, typeof topics>} */
    const groupMap = new Map();
    for (let i = 0; i < topics.length; i += 1) {
      const topic = topics[i];
      const groupName = topic.groupLabel || topic.category || 'Chuyên đề';
      const existing = groupMap.get(groupName);
      if (existing) {
        existing.push(topic);
      } else {
        groupMap.set(groupName, [topic]);
      }
    }
    return Array.from(groupMap.entries());
  }, [topics]);

  const requestedValue = String(value || 'auto').trim() || 'auto';
  const selectedTopic = useMemo(
    () =>
      requestedValue !== 'auto'
        ? topics.find((item) => item.id === requestedValue) || null
        : null,
    [topics, requestedValue]
  );
  const effectiveValue = selectedTopic ? selectedTopic.id : 'auto';

  const handleResetRotation = useCallback(() => {
    if (disabled) return;
    resetSyllabusRotation(null);
    setJustReset(true);
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = setTimeout(() => {
      resetTimerRef.current = null;
      setJustReset(false);
    }, 1800);
  }, [disabled]);

  return (
    <div className="w-full rounded-2xl border border-gray-200 bg-gray-50/70 p-3 sm:p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={'syllabus-focus-select-' + gameType}
          className="flex items-center gap-1.5 text-xs font-extrabold text-gray-700 uppercase tracking-wide"
        >
          <Icons.Sparkles size={14} className="text-indigo-500 shrink-0" />
          <span>{title}</span>
        </label>

        {showResetButton && (
          <button
            type="button"
            disabled={disabled}
            onClick={handleResetRotation}
            className={
              'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border transition-colors ' +
              (justReset
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-white text-gray-500 border-gray-200 hover:text-indigo-600 hover:border-indigo-200')
            }
            title="Xáo trộn lại vòng xoay chuyên đề ngữ pháp"
          >
            <svg
              viewBox="0 0 24 24"
              width="11"
              height="11"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
            <span>{justReset ? 'Đã làm mới' : 'Đặt lại xoay vòng'}</span>
          </button>
        )}
      </div>

      <select
        id={'syllabus-focus-select-' + gameType}
        value={effectiveValue}
        disabled={disabled}
        onChange={(e) => {
          if (typeof onChange === 'function') {
            onChange(e.target.value || 'auto');
          }
        }}
        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs sm:text-sm font-semibold text-gray-700 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-50"
      >
        <option value="auto">
          {'🎲 Tự động xoay vòng (' + topics.length + ' chuyên đề)'}
        </option>

        {groupedTopics.map(([groupLabel, groupItems]) => (
          <optgroup key={groupLabel} label={groupLabel}>
            {groupItems.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {'🎯 ' + topic.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="flex items-start gap-1.5 text-[11px] text-gray-500 leading-snug">
        <Icons.Info size={13} className="text-indigo-400 shrink-0 mt-0.5" />
        {selectedTopic ? (
          <span>
            <strong className="text-indigo-700">[{selectedTopic.category}]</strong>{' '}
            Đang ghim chuyên đề — AI tự biến hóa qua 5 góc độ &amp; 8 bối cảnh đời sống.
          </span>
        ) : (
          <span>
            AI tự xoay vòng phủ đủ 100% ({topics.length} chuyên đề), không lặp lại đến hết vòng.
          </span>
        )}
      </div>
    </div>
  );
};