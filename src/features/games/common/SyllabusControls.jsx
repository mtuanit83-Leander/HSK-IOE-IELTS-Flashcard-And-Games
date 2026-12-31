// ============================================================================
// FILE: src/features/games/common/SyllabusControls.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Bộ điều khiển Giáo trình Dùng chung
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 22:28 (GMT+7)
// NHIỆM VỤ: Cung cấp 2 Component giao diện dùng chung cho 10/10 Mini-Games &
//           màn hình Setup Khảo thí (Cycle-free DAG, 0 localStorage trực tiếp,
//           bảng màu tĩnh chống Tailwind JIT purge, 0 export default thừa,
//           sạch tsc / Knip / Radar):
//           1. `ContentTierSelector` (Nâng cấp Ver 1.1 — Multi-Select Checkbox):
//              - Cho phép tích chọn 1, 2 hoặc cả 3 bậc `Low / Middle / High`
//                (mảng chính tắc `contentTiers[]` qua `normalizeContentTiers`,
//                tương thích ngược 100% với chuỗi đơn `value`).
//              - Kèm `Minimum-1 Guard` (không cho bỏ tích bậc cuối cùng, hiện
//                gợi ý inline 2s có dọn timer khi unmount), nút bấm nhanh 1 chạm
//                `"Chọn cả 3"` / `"Chỉ Chuẩn"` và dòng tóm tắt độ phủ trực tiếp
//                nhân tự động theo số Level ở Header.
//           2. `SyllabusFocusSelector` (Nâng cấp Ver 1.1 — Multi-Tier & Pinned Guard):
//              - Nhận cả `contentTiers[]` lẫn `contentTier`, tự nhóm `optgroup`
//                theo 4 trạng thái từ `grammarSyllabusEngine.js (Ver 1.3)`.
//              - Áp dụng `reconcileGrammarFocus` bảo vệ Dropdown khỏi giữ ID "ma"
//                khi người học bỏ tích bậc chứa chuyên đề đang ghim.
// ============================================================================

import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { Icons } from '@/components/common/Icons';
import {
  normalizeContentTiers,
  reconcileGrammarFocus,
  getContentTierOptions,
  getSyllabusTopics,
  resetSyllabusRotation
} from '@/engines/pedagogy/grammarSyllabusEngine';

/**
 * @typedef {'low' | 'middle' | 'high'} SyllabusTierKey
 */

/**
 * Bảng màu tĩnh cho 3 bậc độ sâu (`low` / `middle` / `high`) chống Tailwind JIT purge.
 * @type {Record<SyllabusTierKey, {
 *   activeCard: string,
 *   badge: string,
 *   checkActive: string,
 *   shortLabel: string
 * }>}
 */
const TIER_BUTTON_STYLES = {
  low: {
    activeCard: 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-sm',
    badge: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    checkActive: 'bg-emerald-500 border-emerald-500 text-white',
    shortLabel: 'Low'
  },
  middle: {
    activeCard: 'border-indigo-500 bg-indigo-50 text-indigo-800 shadow-sm',
    badge: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    checkActive: 'bg-indigo-500 border-indigo-500 text-white',
    shortLabel: 'Mid'
  },
  high: {
    activeCard: 'border-purple-600 bg-purple-50 text-purple-900 shadow-sm',
    badge: 'bg-purple-100 text-purple-700 border-purple-200',
    checkActive: 'bg-purple-600 border-purple-600 text-white',
    shortLabel: 'High'
  }
};

/** @type {SyllabusTierKey[]} */
const ALL_TIERS = ['low', 'middle', 'high'];

/**
 * Tạo chuỗi tóm tắt các bậc đang tích chọn (VD: `Low`, `Low + High`, `Low + Mid + High`).
 *
 * @param {SyllabusTierKey[]} activeTiers
 * @returns {string}
 */
const formatActiveTiersLabel = (activeTiers) =>
  activeTiers
    .map((tier) => TIER_BUTTON_STYLES[tier]?.shortLabel || tier)
    .join(' + ');

// ============================================================================
// 1. COMPONENT CHỌN MULTI-SELECT BẬC ĐỘ SÂU KIẾN THỨC: LOW / MIDDLE / HIGH
// ============================================================================

/**
 * Bộ chọn Multi-Select Checkbox cho 3 bậc độ sâu kiến thức (`Low / Middle / High`)
 * kèm phụ đề Tiếng Việt động, `Minimum-1 Guard`, nút chọn nhanh `"Chọn cả 3"` /
 * `"Chỉ Chuẩn"` và dòng tóm tắt độ phủ chuyên đề theo cấp độ hiện hành.
 *
 * @param {{
 *   value?: SyllabusTierKey[] | SyllabusTierKey | string,
 *   onChange?: (tiers: SyllabusTierKey[]) => void,
 *   level?: any,
 *   lang?: string,
 *   title?: string,
 *   compact?: boolean,
 *   disabled?: boolean
 * }} props
 */
export const ContentTierSelector = ({
  value = ['middle'],
  onChange = undefined,
  level = undefined,
  lang = 'en',
  title = 'Độ sâu kiến thức',
  compact = false,
  disabled = false
}) => {
  const [minOneHint, setMinOneHint] = useState(false);
  const minOneTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );

  useEffect(() => {
    return () => {
      if (minOneTimerRef.current !== null) {
        clearTimeout(minOneTimerRef.current);
        minOneTimerRef.current = null;
      }
    };
  }, []);

  const activeTiers = useMemo(() => normalizeContentTiers(value), [value]);
  const isAllSelected = activeTiers.length === ALL_TIERS.length;

  const tierOptions = useMemo(
    () => getContentTierOptions(level, lang),
    [level, lang]
  );

  const coverageInfo = useMemo(() => {
    const activeSet = new Set(activeTiers);
    let totalTopics = 0;
    /** @type {string} */
    let singleUnitRange = '';

    for (let i = 0; i < tierOptions.length; i += 1) {
      const opt = tierOptions[i];
      if (!activeSet.has(opt.id)) continue;
      totalTopics += Number(opt.topicCount) || 0;
      if (activeTiers.length === 1 && opt.unitRange) {
        singleUnitRange = opt.unitRange;
      }
    }

    return {
      totalTopics,
      singleUnitRange,
      tiersLabel: formatActiveTiersLabel(activeTiers)
    };
  }, [tierOptions, activeTiers]);

  const triggerMinOneHint = useCallback(() => {
    setMinOneHint(true);
    if (minOneTimerRef.current !== null) {
      clearTimeout(minOneTimerRef.current);
    }
    minOneTimerRef.current = setTimeout(() => {
      minOneTimerRef.current = null;
      setMinOneHint(false);
    }, 2000);
  }, []);

  const handleToggleTier = useCallback(
    /** @param {SyllabusTierKey} tierId */
    (tierId) => {
      if (disabled) return;
      const isCurrentlySelected = activeTiers.includes(tierId);

      // Minimum-1 Guard: không cho bỏ tích bậc cuối cùng đang được chọn
      if (isCurrentlySelected && activeTiers.length <= 1) {
        triggerMinOneHint();
        return;
      }

      if (minOneTimerRef.current !== null) {
        clearTimeout(minOneTimerRef.current);
        minOneTimerRef.current = null;
      }
      setMinOneHint(false);

      const rawNext = isCurrentlySelected
        ? activeTiers.filter((t) => t !== tierId)
        : [...activeTiers, tierId];
      const nextTiers = normalizeContentTiers(rawNext);

      if (typeof onChange === 'function') {
        onChange(nextTiers);
      }
    },
    [activeTiers, disabled, onChange, triggerMinOneHint]
  );

  const handleQuickSelect = useCallback(() => {
    if (disabled || typeof onChange !== 'function') return;
    if (minOneTimerRef.current !== null) {
      clearTimeout(minOneTimerRef.current);
      minOneTimerRef.current = null;
    }
    setMinOneHint(false);
    onChange(isAllSelected ? ['middle'] : [...ALL_TIERS]);
  }, [disabled, isAllSelected, onChange]);

  const primarySingleStyle =
    activeTiers.length === 1
      ? TIER_BUTTON_STYLES[activeTiers[0]] || TIER_BUTTON_STYLES.middle
      : null;

  return (
    <div className="w-full rounded-2xl border border-gray-200 bg-gray-50/70 p-3 sm:p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <Icons.Layers size={15} className="text-indigo-500 shrink-0" />
          <span className="text-xs font-extrabold text-gray-700 uppercase tracking-wide truncate">
            {title}
          </span>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={handleQuickSelect}
          className={
            'text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition-colors whitespace-nowrap ' +
            (disabled ? 'opacity-50 cursor-not-allowed ' : 'active:scale-95 ') +
            (isAllSelected
              ? 'bg-indigo-100 text-indigo-700 border-indigo-200 hover:bg-indigo-200/70'
              : 'bg-white text-indigo-600 border-indigo-200 hover:bg-indigo-50')
          }
          title={
            isAllSelected
              ? 'Thu gọn về bậc Chuẩn trọng tâm (Middle)'
              : 'Tích chọn cả 3 bậc Low + Middle + High để phủ rộng tối đa'
          }
        >
          {isAllSelected ? 'Chỉ Chuẩn' : 'Chọn cả 3'}
        </button>
      </div>

      <div
        className="grid grid-cols-3 gap-2"
        role="group"
        aria-label={title}
      >
        {tierOptions.map((opt) => {
          const isSelected = activeTiers.includes(opt.id);
          const tierStyle =
            TIER_BUTTON_STYLES[opt.id] || TIER_BUTTON_STYLES.middle;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => handleToggleTier(opt.id)}
              className={
                'relative rounded-xl border-2 flex flex-col items-center justify-center text-center transition-all ' +
                (compact ? 'py-2 px-1.5 ' : 'py-2.5 px-2 ') +
                (disabled ? 'opacity-50 cursor-not-allowed ' : 'active:scale-95 ') +
                (isSelected
                  ? tierStyle.activeCard
                  : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')
              }
            >
              {/* Ô tích Checkbox góc trên phải */}
              <span
                aria-hidden="true"
                className={
                  'absolute top-1.5 right-1.5 w-4 h-4 rounded-md border flex items-center justify-center transition-colors ' +
                  (isSelected
                    ? tierStyle.checkActive
                    : 'bg-white border-gray-300 text-transparent')
                }
              >
                <svg
                  viewBox="0 0 12 12"
                  width="10"
                  height="10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="2.2 6.2 4.8 8.8 9.8 3.2" />
                </svg>
              </span>

              <span className="font-extrabold text-xs sm:text-sm leading-tight pr-3">
                {opt.label}
              </span>
              <span className="text-[10px] leading-tight opacity-80 mt-0.5 line-clamp-2">
                {opt.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Thanh tóm tắt tổng độ phủ / cảnh báo Minimum-1 Guard */}
      <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
        {minOneHint ? (
          <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg animate-in fade-in">
            Cần giữ ít nhất 1 bậc kiến thức.
          </span>
        ) : (
          <span className="text-[11px] text-gray-600 font-medium leading-snug">
            Độ phủ:{' '}
            <strong className="text-gray-800">
              {isAllSelected
                ? 'Cả 3 bậc'
                : activeTiers.length + ' bậc'}
            </strong>{' '}
            ({coverageInfo.tiersLabel}) •{' '}
            <strong className="text-indigo-700">
              {coverageInfo.totalTopics} chuyên đề
            </strong>
          </span>
        )}

        {primarySingleStyle && coverageInfo.singleUnitRange && !minOneHint && (
          <span
            className={
              'text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ' +
              primarySingleStyle.badge
            }
          >
            {coverageInfo.singleUnitRange}
          </span>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. COMPONENT CHỌN CHUYÊN ĐỀ NGỮ PHÁP (AUTO INTERLEAVED HOẶC GHIM CỐ ĐỊNH)
// ============================================================================

/**
 * Dropdown chọn chuyên đề ngữ pháp theo đúng tích Đề-các
 * `(lang, levels[], contentTiers[])` (tương thích ngược `contentTier` đơn):
 * - Mặc định `'auto'`: Tự động xoay vòng phủ 100% chuyên đề (Interleaved Shuffle-Bag).
 * - Ghim 1 chuyên đề cụ thể: AI tự xoay 5 góc độ x 8 bối cảnh đời sống.
 *
 * @param {{
 *   value?: string,
 *   onChange?: (focusId: string) => void,
 *   lang?: string,
 *   level?: any,
 *   contentTiers?: SyllabusTierKey[] | SyllabusTierKey | string,
 *   contentTier?: SyllabusTierKey | string,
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
  contentTiers = undefined,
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

  const activeTiers = useMemo(
    () => normalizeContentTiers(contentTiers ?? contentTier),
    [contentTiers, contentTier]
  );
  const activeTiersLabel = useMemo(
    () => formatActiveTiersLabel(activeTiers),
    [activeTiers]
  );

  const topics = useMemo(
    () =>
      getSyllabusTopics({
        lang,
        level,
        contentTiers: activeTiers,
        gameType
      }),
    [lang, level, activeTiers, gameType]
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

  // Pinned Guard: tự quy về 'auto' nếu chuyên đề đang ghim không còn nằm trong danh sách hợp lệ
  const effectiveValue = useMemo(
    () => reconcileGrammarFocus(value, topics),
    [value, topics]
  );
  const selectedTopic = useMemo(
    () =>
      effectiveValue !== 'auto'
        ? topics.find((item) => item.id === effectiveValue) || null
        : null,
    [topics, effectiveValue]
  );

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

  const autoOptionLabel =
    activeTiers.length > 1
      ? '🎲 Tự động phủ đều 100% (' +
        topics.length +
        ' chuyên đề • ' +
        activeTiersLabel +
        ')'
      : '🎲 Tự động xoay vòng (' + topics.length + ' chuyên đề)';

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
        <option value="auto">{autoOptionLabel}</option>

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
        ) : activeTiers.length > 1 ? (
          <span>
            AI đan xen cân bằng giữa {activeTiers.length} bậc ({activeTiersLabel}) và phủ đủ 100% ({topics.length} chuyên đề) không lặp.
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