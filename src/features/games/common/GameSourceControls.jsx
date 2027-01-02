// ============================================================================
// FILE: src/features/games/common/GameSourceControls.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Tách từ GameSharedUI.jsx (Phase 2A)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 02/01/2027 - 06:55 (GMT+7)
// NHIỆM VỤ: Mô-đun UI điều khiển nguồn dữ liệu & phản hồi Kho Đề dùng chung cho
//           toàn hệ sinh thái 10/10 Mini-Games (3 named exports, 0 export
//           default thừa -> Knip = 0, sạch tsc & Radar R05/R06A/R06B = 0):
//           1. `GrammarTrapSelector`: Bộ chọn chuyên đề bẫy ngữ pháp legacy
//              (giữ nguyên 100% hợp đồng Props từ `GameSharedUI.jsx Ver 1.3`).
//           2. `SourceModeSelector`: Bộ chọn nguồn dữ liệu hỗ trợ cả bố cục 2
//              nguồn tương thích ngược (`card` / `ai_pure`) lẫn lưới 2x2 đủ 4
//              nguồn (`card` / `ai_pure` / `bank_only` / `bank_hybrid`), hiển
//              thị số lượng đề thật khớp bộ lọc & bảng màu tĩnh chống JIT purge.
//              - Nâng cấp Ver 1.1: Bổ sung khe cắm `aiPureSlot` hợp lệ HTML5
//                (không lồng `<button>` trong `<button>`), tự động trượt mở
//                ngay bên dưới lưới nguồn khi người dùng click `AI Tự Sinh`
//                để gắn nút kích hoạt chế độ `Auto-Farm AI` cho 10/10 Mini-Games.
//           3. `BankQuestionActionButton`: Nút "Xóa & Cấm" xác nhận 2 nhịp tại
//              chỗ (tự hủy sau 3.5s, không dùng confirm/alert, D12) cho phép
//              loại vĩnh viễn câu lỗi khỏi Kho Đề và ghi Sổ Đen Blacklist.
// ============================================================================

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Icons } from '../../../components/common/Icons';
import {
  LevelSelector,
  TopicSelectorDropdown
} from '../../../components/common/Controls';
import { getGrammarTopics } from '../../../engines/microPrompts';

// Bảng màu tĩnh cho nút nguồn đang chọn (chống Tailwind JIT purge khi build)
/** @type {Record<string, { borderBg: string, icon: string }>} */
const SOURCE_CARD_THEMES = {
  blue: { borderBg: 'border-blue-500 bg-blue-50 shadow-sm', icon: 'text-blue-600' },
  sky: { borderBg: 'border-sky-500 bg-sky-50 shadow-sm', icon: 'text-sky-600' },
  red: { borderBg: 'border-red-500 bg-red-50 shadow-sm', icon: 'text-red-600' },
  indigo: { borderBg: 'border-indigo-500 bg-indigo-50 shadow-sm', icon: 'text-indigo-600' },
  emerald: { borderBg: 'border-emerald-500 bg-emerald-50 shadow-sm', icon: 'text-emerald-600' },
  purple: { borderBg: 'border-purple-500 bg-purple-50 shadow-sm', icon: 'text-purple-600' },
  orange: { borderBg: 'border-orange-500 bg-orange-50 shadow-sm', icon: 'text-orange-600' },
  cyan: { borderBg: 'border-cyan-500 bg-cyan-50 shadow-sm', icon: 'text-cyan-600' },
  teal: { borderBg: 'border-teal-500 bg-teal-50 shadow-sm', icon: 'text-teal-600' },
  pink: { borderBg: 'border-pink-500 bg-pink-50 shadow-sm', icon: 'text-pink-600' },
  slate: { borderBg: 'border-slate-500 bg-slate-50 shadow-sm', icon: 'text-slate-700' }
};

/**
 * Lấy bảng lớp tĩnh cho nút nguồn `card` theo `mainColor`.
 * @param {string} color
 */
const getSourceCardTheme = (color) =>
  SOURCE_CARD_THEMES[color] || SOURCE_CARD_THEMES.blue;

/**
 * Kiểm tra xem người dùng đã cấu hình ít nhất 1 API Key hay chưa (4 tầng chuẩn).
 * @returns {boolean}
 */
const hasStoredApiKey = () => {
  try {
    if (typeof localStorage === 'undefined') return false;
    const key =
      localStorage.getItem('fc_gemini_api_key') ||
      localStorage.getItem('fc_apikey') ||
      localStorage.getItem('fc_paid_apikey') ||
      localStorage.getItem('fc_apikey_pool') ||
      '';
    return Boolean(String(key).trim());
  } catch {
    return false;
  }
};

// ============================================================================
// 1. BỘ CHỌN CHUYÊN ĐỀ BẪY NGỮ PHÁP (GRAMMAR TRAP SELECTOR)
// ============================================================================

/**
 * Bộ chọn chuyên đề bẫy ngữ pháp theo cấp độ (tương thích 100% `GameSharedUI`).
 *
 * @param {{
 *   gameType?: string,
 *   lang?: string,
 *   currentLevel?: any,
 *   selectedTrap?: string,
 *   onSelectTrap?: (trapId: string) => void,
 *   disabled?: boolean
 * }} props
 */
export const GrammarTrapSelector = ({
  gameType = 'quiz',
  lang = 'en',
  currentLevel = undefined,
  selectedTrap = 'random',
  onSelectTrap = undefined,
  disabled = false
}) => {
  const topics = useMemo(() => {
    const repLevel = Array.isArray(currentLevel) ? currentLevel[0] : currentLevel;
    return getGrammarTopics(gameType, lang, repLevel);
  }, [gameType, lang, currentLevel]);

  const groupedTopics = useMemo(() => {
    /** @type {Record<string, any[]>} */
    const groups = {};
    topics.forEach((item) => {
      const g = item.group || 'Chuyên đề Khác';
      if (!groups[g]) groups[g] = [];
      groups[g].push(item);
    });
    return groups;
  }, [topics]);

  if (!topics || topics.length === 0) return null;

  return (
    <div className="w-full bg-indigo-50 p-3.5 rounded-2xl border border-indigo-100 text-left space-y-2 animate-in fade-in">
      <div className="flex items-center justify-between">
        <label className="text-xs sm:text-sm font-bold text-indigo-800 flex items-center gap-1.5">
          <Icons.Target size={16} className="text-indigo-600" />
          Chuyên đề Ngữ pháp (Bẫy AI)
        </label>
        {selectedTrap && selectedTrap !== 'random' && !disabled && (
          <button
            type="button"
            onClick={() => typeof onSelectTrap === 'function' && onSelectTrap('random')}
            className="text-[10px] font-bold text-indigo-600 hover:text-red-500 underline"
          >
            Đặt lại ngẫu nhiên
          </button>
        )}
      </div>

      <select
        value={selectedTrap || 'random'}
        onChange={(e) =>
          typeof onSelectTrap === 'function' && onSelectTrap(e.target.value)
        }
        disabled={disabled}
        className={`w-full p-2.5 border rounded-xl text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm transition-all ${
          disabled
            ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-70 cursor-not-allowed'
            : 'bg-white border-indigo-200 text-gray-700'
        }`}
      >
        <option value="random">🎲 Trộn ngẫu nhiên toàn bộ</option>
        {Object.entries(groupedTopics).map(([groupName, items]) => (
          <optgroup key={groupName} label={`--- ${groupName} ---`}>
            {items.map((tItem) => (
              <option key={tItem.id} value={tItem.id}>
                {tItem.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
};

// ============================================================================
// 2. BỘ CHỌN NGUỒN DỮ LIỆU 4 CHẾ ĐỘ (SOURCE MODE SELECTOR)
// ============================================================================

/**
 * Bộ chọn nguồn dữ liệu dùng chung cho 10/10 Mini-Games:
 * - Tương thích ngược 100% chế độ 2 nút (`card` / `ai_pure`) cho các game cũ.
 * - Mở khóa lưới 2x2 đủ 4 chế độ (`card`, `ai_pure`, `bank_only`, `bank_hybrid`)
 *   khi truyền `enableQuestionBank={true}` hoặc cung cấp `bankStats`.
 * - Hỗ trợ khe cắm `aiPureSlot` trượt mở ngay dưới lưới khi đang chọn `ai_pure`
 *   (hợp lệ HTML5, không lồng button trong button — dùng cho công tắc Auto-Farm AI).
 *
 * @param {{
 *   sourceMode?: string,
 *   setSourceMode?: (mode: string) => void,
 *   cardsCount?: number,
 *   minCards?: number,
 *   lang?: string,
 *   currentLevel?: any,
 *   setCurrentLevel?: (lv: any) => void,
 *   currentTopic?: any,
 *   setCurrentTopic?: (tp: any) => void,
 *   dataMode?: string,
 *   setDataMode?: (dm: string) => void,
 *   mainColor?: string,
 *   onMissingKey?: () => void,
 *   hideDataModeToggle?: boolean,
 *   cardSubtitle?: string,
 *   aiSubtitle?: string,
 *   enableQuestionBank?: boolean,
 *   bankStats?: { total?: number, unplayed?: number, played?: number, canPlay?: boolean } | null,
 *   isBankLoading?: boolean,
 *   bankSubtitle?: string,
 *   hybridSubtitle?: string,
 *   aiPureSlot?: import('react').ReactNode
 * }} props
 */
export const SourceModeSelector = ({
  sourceMode = 'card',
  setSourceMode = undefined,
  cardsCount = 0,
  minCards = 2,
  lang = 'en',
  currentLevel = undefined,
  setCurrentLevel = undefined,
  currentTopic = undefined,
  setCurrentTopic = undefined,
  dataMode = undefined,
  setDataMode = undefined,
  mainColor = 'blue',
  onMissingKey = undefined,
  hideDataModeToggle = false,
  cardSubtitle = 'Ôn tập trong Flashcard',
  aiSubtitle = 'Tạo thử thách mới vô tận',
  enableQuestionBank = false,
  bankStats = null,
  isBankLoading = false,
  bankSubtitle = 'Offline 0ms • 0 Token',
  hybridSubtitle = 'Đề mới trước • Tự gọi AI',
  aiPureSlot = null
}) => {
  const cardTheme = getSourceCardTheme(mainColor);
  const isCardSource = sourceMode === 'card' || sourceMode === 'local';
  const isAiPureSource = sourceMode === 'ai_pure' || sourceMode === 'ai';
  const isBankOnlySource = sourceMode === 'bank_only';
  const isBankHybridSource = sourceMode === 'bank_hybrid';
  const showBankModes = Boolean(
    enableQuestionBank || bankStats || isBankOnlySource || isBankHybridSource
  );
  const hasEnoughLocalCards = cardsCount >= minCards;

  const bankTotal = Math.max(0, Math.floor(Number(bankStats?.total) || 0));
  const bankUnplayed = Math.max(0, Math.floor(Number(bankStats?.unplayed) || 0));
  const showFiltersBox =
    (isAiPureSource || isBankOnlySource || isBankHybridSource) &&
    Boolean(setCurrentLevel || setCurrentTopic || setDataMode);

  const handleSelectMode = (/** @type {string} */ nextMode) => {
    if (nextMode === 'ai_pure' && !hasStoredApiKey() && typeof onMissingKey === 'function') {
      onMissingKey();
      return;
    }
    if (typeof setSourceMode === 'function') {
      setSourceMode(nextMode);
    }
  };

  return (
    <div className="w-full space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {/* 1. Bộ thẻ cá nhân */}
        <button
          type="button"
          onClick={() => handleSelectMode('card')}
          aria-pressed={isCardSource}
          className={`p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
            isCardSource
              ? cardTheme.borderBg
              : 'border-gray-100 bg-white opacity-65 hover:opacity-100'
          } hover:scale-[1.02]`}
        >
          <Icons.Layers
            size={22}
            className={isCardSource ? cardTheme.icon : 'text-gray-400'}
          />
          <div className="text-center">
            <div className="font-bold text-gray-800 text-xs sm:text-sm">
              Thẻ của tôi
            </div>
            <div
              className={`text-[10px] leading-tight ${
                hasEnoughLocalCards
                  ? 'text-gray-500'
                  : 'text-orange-500 font-medium'
              }`}
            >
              {cardsCount > 0 ? `${cardSubtitle} (${cardsCount})` : cardSubtitle}
            </div>
          </div>
        </button>

        {/* 2. AI Tự Sinh */}
        <button
          type="button"
          onClick={() => handleSelectMode('ai_pure')}
          aria-pressed={isAiPureSource}
          className={`p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
            isAiPureSource
              ? 'border-blue-500 bg-blue-50 shadow-sm'
              : 'border-gray-100 bg-white opacity-65 hover:opacity-100'
          } hover:scale-[1.02]`}
        >
          <Icons.Sparkles
            size={22}
            className={isAiPureSource ? 'text-blue-600' : 'text-gray-400'}
          />
          <div className="text-center">
            <div className="font-bold text-gray-800 text-xs sm:text-sm">
              AI Tự Sinh
            </div>
            <div className="text-[10px] text-gray-500 leading-tight">
              {aiSubtitle}
            </div>
          </div>
        </button>

        {/* 3. Thư viện Đề (Offline 0ms · 0 Token) */}
        {showBankModes && (
          <button
            type="button"
            onClick={() => handleSelectMode('bank_only')}
            aria-pressed={isBankOnlySource}
            className={`p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
              isBankOnlySource
                ? 'border-emerald-500 bg-emerald-50 shadow-sm'
                : 'border-gray-100 bg-white opacity-65 hover:opacity-100'
            } hover:scale-[1.02]`}
          >
            <Icons.Database
              size={22}
              className={isBankOnlySource ? 'text-emerald-600' : 'text-gray-400'}
            />
            <div className="text-center">
              <div className="font-bold text-gray-800 text-xs sm:text-sm">
                Thư viện Đề
              </div>
              <div
                className={`text-[10px] leading-tight tabular-nums ${
                  !isBankLoading && bankTotal === 0
                    ? 'text-orange-500 font-medium'
                    : 'text-emerald-700 font-medium'
                }`}
              >
                {isBankLoading
                  ? 'Đang kiểm tra kho...'
                  : bankStats
                    ? `${bankTotal} đề (${bankUnplayed} mới)`
                    : bankSubtitle}
              </div>
            </div>
          </button>
        )}

        {/* 4. Lai Thông minh (Đề mới 0ms -> AI -> LRP) */}
        {showBankModes && (
          <button
            type="button"
            onClick={() => handleSelectMode('bank_hybrid')}
            aria-pressed={isBankHybridSource}
            className={`p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1 transition-all ${
              isBankHybridSource
                ? 'border-purple-500 bg-purple-50 shadow-sm'
                : 'border-gray-100 bg-white opacity-65 hover:opacity-100'
            } hover:scale-[1.02]`}
          >
            <Icons.Zap
              size={22}
              className={isBankHybridSource ? 'text-purple-600' : 'text-gray-400'}
            />
            <div className="text-center">
              <div className="font-bold text-gray-800 text-xs sm:text-sm">
                Lai Thông minh
              </div>
              <div className="text-[10px] text-gray-500 leading-tight">
                {hybridSubtitle}
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Khe cắm mở rộng hợp lệ HTML5 dành riêng cho chế độ AI Tự Sinh (VD: Công tắc Auto-Farm AI) */}
      {isAiPureSource && aiPureSlot && (
        <div className="w-full animate-in fade-in slide-in-from-top-1 duration-200">
          {aiPureSlot}
        </div>
      )}

      {/* Cảnh báo gọn khi chọn Thư viện Đề nhưng bộ lọc hiện tại có 0 câu */}
      {showBankModes && isBankOnlySource && !isBankLoading && bankStats && bankTotal === 0 && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-left animate-in fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <Icons.AlertCircle size={16} className="text-amber-600 shrink-0" />
            <span className="text-[11px] font-medium text-amber-900 leading-snug">
              Chưa có đề khớp bộ lọc hiện tại. Hãy chuyển sang <b>Lai Thông minh</b> để tự động tích lũy đề mới!
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSelectMode('bank_hybrid')}
            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-bold transition-colors"
          >
            Dùng Lai
          </button>
        </div>
      )}

      {/* Bộ lọc Cấp độ, Chủ đề & Chế độ Từ/Câu */}
      {showFiltersBox && (
        <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-100 space-y-2.5 animate-in fade-in">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-indigo-800 uppercase tracking-wider flex items-center gap-1">
              {isBankOnlySource ? (
                <>
                  <Icons.Database size={13} className="text-emerald-600" /> Bộ lọc Thư viện Đề
                </>
              ) : isBankHybridSource ? (
                <>
                  <Icons.Zap size={13} className="text-purple-600" /> Bộ lọc Lai (Kho + AI)
                </>
              ) : (
                <>
                  <Icons.Sparkles size={13} className="text-indigo-600" /> Cấu hình Lò đúc AI
                </>
              )}
            </span>
            {!hideDataModeToggle && setDataMode && (
              <div className="flex bg-white p-0.5 rounded-lg border border-indigo-200 shadow-sm">
                <button
                  type="button"
                  onClick={() => setDataMode('vocab')}
                  className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-colors ${
                    dataMode === 'vocab' ? 'bg-indigo-600 text-white' : 'text-gray-500'
                  }`}
                >
                  Từ vựng
                </button>
                <button
                  type="button"
                  onClick={() => setDataMode('sentence')}
                  className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-colors ${
                    dataMode === 'sentence' ? 'bg-indigo-600 text-white' : 'text-gray-500'
                  }`}
                >
                  Câu văn
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {setCurrentLevel && (
              <div className="h-[42px]">
                <LevelSelector
                  lang={lang}
                  currentLevel={currentLevel}
                  onSelectLevel={setCurrentLevel}
                  mainColor="indigo"
                />
              </div>
            )}
            {setCurrentTopic && (
              <div className="h-[42px]">
                <TopicSelectorDropdown
                  currentLevel={currentLevel}
                  currentTopic={currentTopic}
                  onSelectTopic={setCurrentTopic}
                  mainColor="indigo"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. NÚT "XÓA & CẤM" XÁC NHẬN 2 NHỊP TẠI CHỖ CHO CÂU HỎI KHO ĐỀ (D12)
// ============================================================================

/**
 * Nút hành động loại bỏ vĩnh viễn 1 câu lỗi khỏi Kho Đề và ghi Sổ Đen Blacklist.
 * Thiết kế xác nhận 2 nhịp tại chỗ (tự hủy sau `confirmWindowMs`, không mở popup
 * làm gián đoạn và tuyệt đối không dùng `confirm()`/`alert()`).
 *
 * @param {{
 *   itemId?: string | null,
 *   isBlacklisted?: boolean,
 *   onConfirmBlacklist?: () => void,
 *   disabled?: boolean,
 *   compact?: boolean,
 *   confirmWindowMs?: number
 * }} props
 */
export const BankQuestionActionButton = ({
  itemId = null,
  isBlacklisted = false,
  onConfirmBlacklist = undefined,
  disabled = false,
  compact = false,
  confirmWindowMs = 3500
}) => {
  const [isConfirming, setIsConfirming] = useState(false);
  const timerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  // Dọn trạng thái xác nhận mỗi khi chuyển sang câu hỏi khác hoặc unmount
  useEffect(() => {
    setIsConfirming(false);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [itemId]);

  if (!itemId) return null;

  if (isBlacklisted) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-100 text-gray-500 font-bold select-none whitespace-nowrap ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
        }`}
        title="Câu hỏi này đã được xóa khỏi Kho Đề và ghi vào Sổ Đen vĩnh viễn"
      >
        <Icons.CheckCircle size={13} className="text-gray-400 shrink-0" />
        <span>Đã xóa &amp; cấm</span>
      </span>
    );
  }

  const handleClick = (/** @type {React.MouseEvent} */ e) => {
    e.stopPropagation();
    if (disabled) return;

    if (!isConfirming) {
      setIsConfirming(true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      const safeMs = Math.max(1500, Number(confirmWindowMs) || 3500);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setIsConfirming(false);
      }, safeMs);
      return;
    }

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsConfirming(false);
    if (typeof onConfirmBlacklist === 'function') {
      onConfirmBlacklist();
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-xl border font-bold transition-all active:scale-95 whitespace-nowrap ${
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
      } ${
        isConfirming
          ? 'bg-red-600 text-white border-red-700 shadow-sm animate-pulse'
          : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100 hover:border-red-300'
      } disabled:opacity-50 disabled:cursor-not-allowed`}
      title={
        isConfirming
          ? 'Bấm thêm lần nữa để xóa vĩnh viễn câu này khỏi Thư viện Đề và chặn AI đúc lại'
          : 'Xóa câu hỏi lỗi khỏi Thư viện Đề và ghi vào Sổ Đen Blacklist'
      }
    >
      {isConfirming ? (
        <>
          <Icons.AlertCircle size={13} className="shrink-0" />
          <span>Xác nhận xóa vĩnh viễn?</span>
        </>
      ) : (
        <>
          <Icons.Trash2 size={13} className="shrink-0" />
          <span>Xóa &amp; Cấm</span>
        </>
      )}
    </button>
  );
};