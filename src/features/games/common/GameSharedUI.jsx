// ============================================================================
// FILE: src/features/games/common/GameSharedUI.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Thin Facade UI dùng chung 10 Games
// PHIÊN BẢN: Ver 1.4
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 21:46 (GMT+7)
// NHIỆM VỤ: Vỏ Thin Facade UI dùng chung cho 10/10 Mini-Games (< 600 dòng, bảo
//           toàn 100% hợp đồng Exports/Props cũ — Zero Breaking Changes):
//           1. Giải phẫu Thin Facade Phase 2A (`quy_uoc.md` Mục 7.1): tách
//              `SourceModeSelector` (4 chế độ nguồn), `GrammarTrapSelector` và
//              `BankQuestionActionButton` ("Xóa & Cấm" 2 nhịp) sang mô-đun con
//              `./GameSourceControls` và re-export nguyên vẹn tại đây.
//           2. Nâng cấp `SourceAndAmmoBadges`: bổ sung props `isFromBank` &
//              `bankSource` hiển thị badge xanh ngọc `Nguồn: Thư viện Đề` (ưu
//              tiên sau `isRescued`, trước `isAiGenerated`), giữ nguyên `isQueueFetching`
//              & `rescueSource` (`'deck'` vs `'fallback_bank'`).
//           3. Bảo toàn 100% `DeckCycleBadge` (3 bậc độ rộng), `ConfirmExitModal`,
//              `GameResultFooter` chuẩn Phanh AI Option A, `GameSummaryScreen`,
//              `ResumeSessionBanner` và `GameTopHUD` (sạch tsc, Knip, Radar 0/0/0).
// ============================================================================

import React from 'react';
import { Icons } from '../../../components/common/Icons';
import {
  GrammarTrapSelector,
  SourceModeSelector,
  BankQuestionActionButton
} from './GameSourceControls';

// Re-export nguyên vẹn các điều khiển nguồn dữ liệu & Kho Đề (Zero Breaking Changes)
export {
  GrammarTrapSelector,
  SourceModeSelector,
  BankQuestionActionButton
};

// Bảng màu tĩnh chống Tailwind JIT purge dành riêng cho DeckCycleBadge
/** @type {Record<string, { wrapper: string, icon: string, roundText: string, countText: string, barTrack: string, barFill: string }>} */
const DECK_CYCLE_THEMES = {
  blue: {
    wrapper: 'bg-blue-50/90 border-blue-200 text-blue-700',
    icon: 'text-blue-500',
    roundText: 'text-blue-800',
    countText: 'text-blue-600',
    barTrack: 'bg-blue-200/70',
    barFill: 'bg-blue-500'
  },
  sky: {
    wrapper: 'bg-sky-50/90 border-sky-200 text-sky-700',
    icon: 'text-sky-500',
    roundText: 'text-sky-800',
    countText: 'text-sky-600',
    barTrack: 'bg-sky-200/70',
    barFill: 'bg-sky-500'
  },
  red: {
    wrapper: 'bg-red-50/90 border-red-200 text-red-700',
    icon: 'text-red-500',
    roundText: 'text-red-800',
    countText: 'text-red-600',
    barTrack: 'bg-red-200/70',
    barFill: 'bg-red-500'
  },
  indigo: {
    wrapper: 'bg-indigo-50/90 border-indigo-200 text-indigo-700',
    icon: 'text-indigo-500',
    roundText: 'text-indigo-800',
    countText: 'text-indigo-600',
    barTrack: 'bg-indigo-200/70',
    barFill: 'bg-indigo-500'
  },
  emerald: {
    wrapper: 'bg-emerald-50/90 border-emerald-200 text-emerald-700',
    icon: 'text-emerald-500',
    roundText: 'text-emerald-800',
    countText: 'text-emerald-600',
    barTrack: 'bg-emerald-200/70',
    barFill: 'bg-emerald-500'
  },
  purple: {
    wrapper: 'bg-purple-50/90 border-purple-200 text-purple-700',
    icon: 'text-purple-500',
    roundText: 'text-purple-800',
    countText: 'text-purple-600',
    barTrack: 'bg-purple-200/70',
    barFill: 'bg-purple-500'
  },
  orange: {
    wrapper: 'bg-orange-50/90 border-orange-200 text-orange-700',
    icon: 'text-orange-500',
    roundText: 'text-orange-800',
    countText: 'text-orange-600',
    barTrack: 'bg-orange-200/70',
    barFill: 'bg-orange-500'
  },
  cyan: {
    wrapper: 'bg-cyan-50/90 border-cyan-200 text-cyan-700',
    icon: 'text-cyan-500',
    roundText: 'text-cyan-800',
    countText: 'text-cyan-600',
    barTrack: 'bg-cyan-200/70',
    barFill: 'bg-cyan-500'
  },
  slate: {
    wrapper: 'bg-slate-100/90 border-slate-200 text-slate-700',
    icon: 'text-slate-500',
    roundText: 'text-slate-800',
    countText: 'text-slate-600',
    barTrack: 'bg-slate-200/80',
    barFill: 'bg-slate-500'
  }
};

// Bảng màu tĩnh cho nút `Tiếp theo` trong GameResultFooter (chống Tailwind JIT purge)
/** @type {Record<string, string>} */
const FOOTER_NEXT_BTN_THEMES = {
  blue: 'bg-blue-600 hover:bg-blue-700',
  sky: 'bg-sky-600 hover:bg-sky-700',
  red: 'bg-red-600 hover:bg-red-700',
  indigo: 'bg-indigo-600 hover:bg-indigo-700',
  emerald: 'bg-emerald-600 hover:bg-emerald-700',
  purple: 'bg-purple-600 hover:bg-purple-700',
  orange: 'bg-orange-600 hover:bg-orange-700',
  cyan: 'bg-cyan-600 hover:bg-cyan-700',
  teal: 'bg-teal-600 hover:bg-teal-700',
  pink: 'bg-pink-600 hover:bg-pink-700',
  slate: 'bg-slate-600 hover:bg-slate-700'
};

/**
 * Lấy bảng lớp Tailwind tĩnh cho DeckCycleBadge.
 * @param {string} color
 */
const getDeckCycleTheme = (color) =>
  DECK_CYCLE_THEMES[color] || DECK_CYCLE_THEMES.blue;

/**
 * Lấy màu nền tĩnh cho nút Tiếp theo khi không đúng.
 * @param {string} color
 */
const getFooterNextBtnTheme = (color) =>
  FOOTER_NEXT_BTN_THEMES[color] || FOOTER_NEXT_BTN_THEMES.blue;

/**
 * Tạo mô tả tooltip chuẩn cho câu rút từ Thư viện Đề theo nguồn gốc bản ghi.
 * @param {string | null | undefined} bankSource
 * @returns {string}
 */
const formatBankSourceTooltip = (bankSource) => {
  const src = String(bankSource || '').trim().toLowerCase();
  if (src === 'sheet') return 'Rút 0ms từ Thư viện Đề (Nguồn Google Sheets)';
  if (src === 'excel') return 'Rút 0ms từ Thư viện Đề (Nguồn Excel)';
  if (src === 'legacy') return 'Rút 0ms từ Thư viện Đề (Ngân hàng Đề thi)';
  return 'Rút 0ms từ Thư viện Đề (Offline • 0 Token)';
};

// ============================================================================
// 0. ĐỒNG HỒ THEO DÕI TIẾN ĐỘ VÒNG THẺ (DECK CYCLE BADGE - THÍCH ỨNG 3 ĐỘ RỘNG)
// ============================================================================

/**
 * Hiển thị tiến độ hoàn thành vòng hiện tại trong bộ thẻ gốc trên đúng 1 dòng gọn.
 *
 * @param {Object} props
 * @param {{
 *   enabled?: boolean,
 *   round?: number,
 *   completedCount?: number,
 *   totalCards?: number,
 *   percent?: number,
 *   isRetryCard?: boolean,
 *   isRescuedCard?: boolean
 * } | null | undefined} [props.cycleInfo=null]
 * @param {string} [props.mainColor='blue']
 * @param {boolean} [props.compact=false]
 */
export const DeckCycleBadge = ({
  cycleInfo = null,
  mainColor = 'blue',
  compact = false
}) => {
  if (!cycleInfo || !cycleInfo.enabled) return null;

  const safeTotal = Math.max(0, Math.floor(Number(cycleInfo.totalCards) || 0));
  if (safeTotal <= 0) return null;

  const safeRound = Math.max(1, Math.floor(Number(cycleInfo.round) || 1));
  const safeCompleted = Math.min(
    safeTotal,
    Math.max(0, Math.floor(Number(cycleInfo.completedCount) || 0))
  );
  const safePercent =
    typeof cycleInfo.percent === 'number' && Number.isFinite(cycleInfo.percent)
      ? Math.min(100, Math.max(0, Math.round(cycleInfo.percent)))
      : Math.min(100, Math.round((safeCompleted / safeTotal) * 100));

  const theme = getDeckCycleTheme(mainColor);
  const isRetry = Boolean(cycleInfo.isRetryCard);
  const isRescued = !isRetry && Boolean(cycleInfo.isRescuedCard);

  return (
    <div
      className={`inline-flex items-center shrink-0 gap-1 sm:gap-1.5 rounded-full border shadow-sm font-bold leading-none select-none ${
        compact
          ? 'px-2 py-0.5 text-[10px]'
          : 'px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-[11px]'
      } ${theme.wrapper}`}
      title={`Vòng ${safeRound}: đã hoàn thành ${safeCompleted}/${safeTotal} thẻ gốc (${safePercent}%). Các câu lặp lại 30% từ Túi Nháp không tính vào tiến độ vòng.`}
    >
      <Icons.RefreshCw
        size={10}
        className={`shrink-0 sm:w-[11px] sm:h-[11px] ${theme.icon}`}
      />
      <span className={`whitespace-nowrap ${theme.roundText}`}>
        {compact ? (
          <>V{safeRound}</>
        ) : (
          <>
            <span className="[@media(min-width:380px)]:hidden">V{safeRound}</span>
            <span className="hidden [@media(min-width:380px)]:inline">
              Vòng {safeRound}
            </span>
          </>
        )}
      </span>
      <span className="opacity-40" aria-hidden="true">
        •
      </span>
      <span className={`whitespace-nowrap tabular-nums ${theme.countText}`}>
        {safeCompleted}/{safeTotal}
        {!compact && <span className="hidden sm:inline"> thẻ</span>}
      </span>

      {!compact && (
        <span
          className={`hidden sm:inline-block w-12 h-1.5 rounded-full overflow-hidden shrink-0 ${theme.barTrack}`}
          aria-hidden="true"
        >
          <span
            className={`block h-full rounded-full transition-all duration-300 ${theme.barFill}`}
            style={{ width: `${safePercent}%` }}
          />
        </span>
      )}

      {isRetry && (
        <span
          className="ml-0.5 px-1.5 py-0.5 rounded-full text-[8px] sm:text-[9px] font-extrabold uppercase tracking-wide bg-amber-100 text-amber-700 border border-amber-200 whitespace-nowrap"
          title="Câu lặp lại từ Túi Nháp (không cộng vào tiến độ vòng)"
        >
          Ôn lại
        </span>
      )}

      {isRescued && (
        <span
          className="ml-0.5 px-1.5 py-0.5 rounded-full text-[8px] sm:text-[9px] font-extrabold uppercase tracking-wide bg-orange-100 text-orange-700 border border-orange-200 whitespace-nowrap"
          title="Thẻ dự phòng (không cộng vào tiến độ vòng)"
        >
          Dự phòng
        </span>
      )}
    </div>
  );
};

// ============================================================================
// 1. POPUP XÁC NHẬN THOÁT SỚM (CONFIRM EXIT MODAL)
// ============================================================================

/**
 * @param {{
 *   isOpen?: boolean,
 *   onCancel?: () => void,
 *   onConfirm?: () => void,
 *   title?: string,
 *   message?: string,
 *   cancelText?: string,
 *   confirmText?: string
 * }} props
 */
export const ConfirmExitModal = ({
  isOpen = false,
  onCancel = undefined,
  onConfirm = undefined,
  title = 'Kết thúc sớm?',
  message = 'Tiến trình của câu hỏi hiện tại sẽ không được lưu lại. Bạn có chắc chắn muốn thoát?',
  cancelText = 'Chơi tiếp',
  confirmText = 'Thoát ngay'
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/40 backdrop-blur-sm flex items-center justify-center animate-in fade-in p-4"
      onClick={onCancel}
    >
      <div
        className="bg-white p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border-2 border-red-100 flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mb-4">
          <Icons.AlertCircle size={32} />
        </div>
        <h3 className="text-xl font-black text-gray-800 mb-2">{title}</h3>
        <p className="text-gray-600 text-sm mb-6">{message}</p>
        <div className="flex w-full gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. HUY HIỆU NGUỒN CÂU HỎI (THƯ VIỆN ĐỀ / AI / THẺ / CỨU HỘ), BĂNG ĐẠN & PHANH UI
// ============================================================================

/**
 * @param {{
 *   isRescued?: boolean,
 *   rescueSource?: string | null,
 *   isFromBank?: boolean,
 *   bankSource?: string | null,
 *   isAiGenerated?: boolean,
 *   showAmmo?: boolean,
 *   queueLength?: number,
 *   isQueueFetching?: boolean,
 *   ammoLabel?: string,
 *   aiWaitTime?: number,
 *   hideOnMobile?: boolean
 * }} props
 */
export const SourceAndAmmoBadges = ({
  isRescued = false,
  rescueSource = null,
  isFromBank = false,
  bankSource = null,
  isAiGenerated = false,
  showAmmo = false,
  queueLength = 0,
  isQueueFetching = false,
  ammoLabel = 'Đã nạp',
  aiWaitTime = 0,
  hideOnMobile = false
}) => {
  const displayClass = hideOnMobile ? 'hidden sm:flex' : 'flex';
  const safeQueueLen = Math.max(0, Math.floor(Number(queueLength) || 0));
  const safeAiWait = Math.max(0, Math.ceil(Number(aiWaitTime) || 0));
  const isDeckRescue = isRescued && rescueSource === 'deck';

  return (
    <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap justify-end">
      {isRescued ? (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 shadow-sm ${
            isDeckRescue
              ? 'bg-amber-100 text-amber-800 border border-amber-200'
              : 'bg-orange-100 text-orange-700 border border-orange-200'
          }`}
          title={
            isDeckRescue
              ? 'Băng đạn AI tạm cạn (0) — dùng tạm Bộ thẻ của bạn'
              : 'Băng đạn AI tạm cạn (0) — sử dụng Kho dự phòng'
          }
        >
          {isDeckRescue ? (
            <Icons.Layers size={11} className="text-amber-600 shrink-0" />
          ) : (
            <Icons.AlertCircle size={11} className="text-orange-500 shrink-0" />
          )}
          <span className="hidden sm:inline">Nguồn: </span>
          {isDeckRescue ? 'Bộ thẻ (Tạm)' : 'Kho dự phòng'}
        </span>
      ) : isFromBank ? (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 bg-emerald-100 text-emerald-700 border border-emerald-200 shadow-sm`}
          title={formatBankSourceTooltip(bankSource)}
        >
          <Icons.Database size={11} className="text-emerald-600 shrink-0" />
          <span className="hidden sm:inline">Nguồn: </span>Thư viện Đề
        </span>
      ) : isAiGenerated ? (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-sm`}
          title="Câu hỏi được tạo bởi AI"
        >
          <Icons.Sparkles size={11} className="text-indigo-500 shrink-0" />
          <span className="hidden sm:inline">Nguồn: </span>AI
        </span>
      ) : (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 bg-slate-100 text-slate-600 border border-slate-200 shadow-sm`}
          title="Trích xuất từ Bộ thẻ"
        >
          <Icons.Layers size={11} className="text-slate-400 shrink-0" />
          <span className="hidden sm:inline">Nguồn: </span>Thẻ gốc
        </span>
      )}

      {showAmmo && safeQueueLen > 0 && (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 shadow-sm bg-blue-50 text-blue-600 border border-blue-200 tabular-nums`}
          title={`Đã nạp sẵn ${safeQueueLen} câu`}
        >
          <Icons.Database size={11} className="text-blue-500 shrink-0" />
          <span className="hidden sm:inline">{ammoLabel}: </span>
          {safeQueueLen}
        </span>
      )}

      {showAmmo && safeQueueLen === 0 && isQueueFetching && (
        <span
          className={`${displayClass} shrink-0 whitespace-nowrap text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 shadow-sm bg-indigo-50 text-indigo-600 border border-indigo-200`}
          title="Băng đạn AI đang trống — hệ thống đang tạo câu mới ngầm"
        >
          <span className="w-2.5 h-2.5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin shrink-0" />
          <span>Đang nạp AI...</span>
        </span>
      )}

      {safeAiWait > 0 && (
        <span
          className="flex shrink-0 whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider items-center gap-1 shadow-sm bg-indigo-50 text-indigo-600 border border-indigo-200 animate-pulse tabular-nums"
          title="Thời gian làm nguội AI an toàn"
        >
          <Icons.Clock size={11} className="text-indigo-500 shrink-0" />{' '}
          {safeAiWait}s
        </span>
      )}
    </div>
  );
};

// ============================================================================
// 3. FOOTER ĐIỀU KHIỂN KẾT QUẢ & CHUYỂN CÂU (GAME RESULT FOOTER - CHUẨN OPTION A)
// ============================================================================

/**
 * @param {{
 *   isFinishedState?: boolean,
 *   isCorrect?: boolean,
 *   isGenerating?: boolean,
 *   aiWaitTime?: number,
 *   isAiMode?: boolean,
 *   aiAmmoCount?: number | null,
 *   isQueueFetching?: boolean,
 *   lockWhenAmmoEmpty?: boolean,
 *   resultTimer?: number,
 *   isResultPaused?: boolean,
 *   onToggleResultPause?: () => void,
 *   onNext?: () => void,
 *   onSkip?: () => void,
 *   onRequestEnd?: () => void,
 *   nextLabel?: string,
 *   skipLabel?: string,
 *   pauseLabel?: string,
 *   mainColor?: string,
 *   extraResultButtons?: React.ReactNode,
 *   customActionContent?: React.ReactNode
 * }} props
 */
export const GameResultFooter = ({
  isFinishedState = false,
  isCorrect = false,
  isGenerating = false,
  aiWaitTime = 0,
  isAiMode = false,
  aiAmmoCount = null,
  isQueueFetching = false,
  lockWhenAmmoEmpty = false,
  resultTimer = 0,
  isResultPaused = false,
  onToggleResultPause = undefined,
  onNext = undefined,
  onSkip = undefined,
  onRequestEnd = undefined,
  nextLabel = 'Tiếp theo',
  skipLabel = 'Bỏ qua câu này',
  pauseLabel = 'Xem',
  mainColor = 'blue',
  extraResultButtons = null,
  customActionContent = null
}) => {
  const safeAiWait = Math.max(0, Math.ceil(Number(aiWaitTime) || 0));
  const isCoolingDown = safeAiWait > 0;
  const isAmmoZeroFetching = Boolean(
    isAiMode &&
      isQueueFetching &&
      typeof aiAmmoCount === 'number' &&
      aiAmmoCount <= 0
  );

  const isNextDisabled = Boolean(
    isGenerating || isCoolingDown || (lockWhenAmmoEmpty && isAmmoZeroFetching)
  );
  const isSkipDisabled = Boolean(isGenerating || isCoolingDown);

  const nextBtnBg = isCorrect
    ? 'bg-green-500 hover:bg-green-600'
    : getFooterNextBtnTheme(mainColor);

  const handleSafeNext = () => {
    if (isNextDisabled) return;
    if (typeof onNext === 'function') onNext();
  };

  const handleSafeSkip = () => {
    if (isSkipDisabled) return;
    if (typeof onSkip === 'function') onSkip();
  };

  return (
    <div className="game-play-footer w-full p-3 sm:p-4 bg-white border-t border-gray-200 shrink-0 flex items-center justify-between gap-2 sm:gap-3 z-40 pb-safe shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
      {onRequestEnd && (
        <button
          type="button"
          onClick={onRequestEnd}
          className="shrink-0 text-red-500 hover:text-red-700 font-bold text-xs flex items-center gap-1 transition-colors px-2 py-2 hover:bg-red-50 rounded-lg"
          title="Kết thúc"
        >
          <Icons.X size={16} /> <span className="hidden sm:inline">Kết thúc</span>
        </button>
      )}

      <div className="flex-1 min-w-0 flex justify-center sm:justify-end max-w-md ml-auto">
        {customActionContent ? (
          customActionContent
        ) : isFinishedState ? (
          <div className="w-full flex gap-2 sm:gap-3">
            {extraResultButtons}
            {onToggleResultPause && (
              <button
                type="button"
                onClick={onToggleResultPause}
                className={`game-play-footer-btn flex-1 py-3 sm:py-3.5 px-2 font-bold text-xs sm:text-sm rounded-xl border-2 transition-all flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap tabular-nums ${
                  isResultPaused
                    ? 'bg-yellow-50 text-yellow-700 border-yellow-300 shadow-inner'
                    : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {isResultPaused ? (
                  <>
                    <Icons.Play size={16} fill="currentColor" /> Đã dừng
                  </>
                ) : (
                  <>
                    <Icons.Pause size={16} fill="currentColor" /> {pauseLabel} (
                    {resultTimer}s)
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleSafeNext}
              disabled={isNextDisabled}
              aria-disabled={isNextDisabled}
              className={`game-play-footer-btn flex-[2] py-3 sm:py-3.5 px-3 font-bold text-sm sm:text-base rounded-xl flex justify-center items-center gap-1.5 sm:gap-2 transition-all tabular-nums ${
                isNextDisabled
                  ? 'bg-gray-200 text-gray-400 border border-gray-300 shadow-none cursor-not-allowed'
                  : isAmmoZeroFetching
                    ? 'bg-indigo-100 text-indigo-700 border border-indigo-300 hover:bg-indigo-200 shadow-sm active:scale-95'
                    : `text-white shadow-lg active:scale-95 ${nextBtnBg}`
              }`}
              title={
                isCoolingDown
                  ? `Đang làm nguội AI (${safeAiWait}s)`
                  : isAmmoZeroFetching
                    ? 'Băng đạn AI đang trống — hệ thống đang tạo đạn mới'
                    : nextLabel
              }
            >
              {isGenerating ? (
                <>
                  <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>Đang tải...</span>
                </>
              ) : isCoolingDown ? (
                <>
                  <Icons.Clock size={17} className="shrink-0" />
                  <span>Chờ AI ({safeAiWait}s)</span>
                </>
              ) : isAmmoZeroFetching ? (
                <>
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>Đang tạo đạn AI...</span>
                </>
              ) : (
                <>
                  <span>{nextLabel}</span>
                  <Icons.ChevronRight
                    size={20}
                    className="sm:w-5 sm:h-5 shrink-0"
                  />
                </>
              )}
            </button>
          </div>
        ) : (
          onSkip && (
            <button
              type="button"
              onClick={handleSafeSkip}
              disabled={isSkipDisabled}
              aria-disabled={isSkipDisabled}
              className={`game-play-footer-btn w-full py-3 sm:py-3.5 font-bold text-xs sm:text-sm rounded-xl border transition-all flex items-center justify-center gap-2 tabular-nums ${
                isSkipDisabled
                  ? 'bg-gray-200 text-gray-400 border-gray-300 cursor-not-allowed'
                  : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200 active:scale-95'
              }`}
              title={
                isCoolingDown ? `Đang làm nguội AI (${safeAiWait}s)` : skipLabel
              }
            >
              {isCoolingDown ? (
                <>
                  <Icons.Clock size={16} className="shrink-0" />
                  <span>Chờ AI ({safeAiWait}s)</span>
                </>
              ) : (
                <>
                  <span>{skipLabel}</span>
                  <Icons.SkipForward
                    size={18}
                    className="sm:w-5 sm:h-5 shrink-0"
                  />
                </>
              )}
            </button>
          )
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. MÀN HÌNH TỔNG KẾT ĐIỂM DÙNG CHUNG (GAME SUMMARY SCREEN)
// ============================================================================

/**
 * @param {{
 *   score?: number,
 *   correctCount?: number,
 *   totalQuestions?: number,
 *   onRestart?: () => void,
 *   onBack?: () => void,
 *   mainColor?: string,
 *   t?: ((key: string) => string) | null,
 *   title?: string | null,
 *   subtitle?: string | null
 * }} props
 */
export const GameSummaryScreen = ({
  score = 0,
  correctCount = 0,
  totalQuestions = 0,
  onRestart = undefined,
  onBack = undefined,
  mainColor = 'blue',
  t = null,
  title = null,
  subtitle = null
}) => {
  const safeTotal = Math.max(1, totalQuestions || 1);
  const accuracy = Math.round((correctCount / safeTotal) * 100);

  let badgeColor = 'yellow';
  let rankLabel = 'Hoàn thành xuất sắc!';
  if (accuracy < 50) {
    badgeColor = 'orange';
    rankLabel = 'Cần cố gắng thêm!';
  } else if (accuracy < 80) {
    badgeColor = 'blue';
    rankLabel = 'Làm tốt lắm!';
  }

  return (
    <div className="w-full h-full bg-white rounded-2xl shadow-xl p-6 flex flex-col items-center justify-center text-center animate-in zoom-in border-2 border-gray-100 overflow-y-auto custom-scrollbar">
      <div
        className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-${badgeColor}-100 text-${badgeColor}-500 flex items-center justify-center mb-4 shadow-inner border-4 border-${badgeColor}-200 animate-bounce shrink-0`}
      >
        <Icons.Award size={44} />
      </div>

      <h2 className="text-2xl sm:text-3xl font-black text-gray-800 mb-1">
        {title || (t ? t('finishTitle') : 'Hoàn thành!')}
      </h2>
      <p className="text-sm font-bold text-gray-500 mb-6">
        {subtitle || rankLabel}
      </p>

      <div className="grid grid-cols-2 gap-4 w-full max-w-sm mb-8">
        <div
          className={`p-4 rounded-2xl bg-${mainColor}-50 border border-${mainColor}-100 flex flex-col items-center`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
            {t ? t('score') : 'Tổng Điểm'}
          </span>
          <span className={`text-3xl font-black text-${mainColor}-600 font-mono`}>
            {score}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-green-50 border border-green-100 flex flex-col items-center">
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
            Độ chính xác
          </span>
          <span className="text-3xl font-black text-green-600 font-mono">
            {correctCount}/{totalQuestions}
          </span>
          <span className="text-[10px] font-bold text-green-500 mt-0.5">
            ({accuracy}%)
          </span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 w-full max-w-sm">
        {onRestart && (
          <button
            type="button"
            onClick={onRestart}
            className={`flex-1 py-3.5 px-6 bg-${mainColor}-600 text-white font-bold rounded-xl shadow-lg hover:bg-${mainColor}-700 transition-all active:scale-95 flex items-center justify-center gap-2`}
          >
            <Icons.RotateCcw size={18} /> Chơi lại
          </button>
        )}
        <button
          type="button"
          onClick={onBack}
          className="flex-1 py-3.5 px-6 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-all active:scale-95 flex items-center justify-center gap-2"
        >
          <Icons.ChevronLeft size={18} /> {t ? t('backMenu') : 'Về Menu'}
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 5. BANNER KHÔI PHỤC PHIÊN CHƠI ĐANG DANG DỞ (RESUME SESSION BANNER)
// ============================================================================

/**
 * @param {{
 *   savedSession?: Record<string, any> | null,
 *   onResume?: () => void,
 *   onClear?: () => void,
 *   mainColor?: string
 * }} props
 */
export const ResumeSessionBanner = ({
  savedSession = null,
  onResume = undefined,
  onClear = undefined,
  mainColor = 'blue'
}) => {
  if (!savedSession) return null;

  const currentStep = (savedSession.currentIndex || savedSession.round || 0) + 1;
  const totalStep = savedSession.totalQuestions || savedSession.maxRounds || '∞';
  const savedScore = savedSession.score || savedSession.stats?.correct || 0;

  return (
    <div
      className={`w-full p-3.5 mb-4 rounded-xl bg-gradient-to-r from-${mainColor}-50 to-indigo-50 border-2 border-${mainColor}-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 animate-in slide-in-from-top-2`}
    >
      <div className="flex items-center gap-3">
        <div
          className={`p-2.5 rounded-full bg-${mainColor}-600 text-white shadow`}
        >
          <Icons.Clock size={20} />
        </div>
        <div className="text-left">
          <div
            className={`text-xs font-black uppercase tracking-wider text-${mainColor}-800`}
          >
            Phát hiện phiên chơi đang dở!
          </div>
          <div className="text-xs text-gray-600 font-medium mt-0.5">
            Tiến trình:{' '}
            <b className="text-gray-800">
              Câu {currentStep}/{totalStep}
            </b>{' '}
            • Điểm: <b className="text-orange-600">{savedScore}</b>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 w-full sm:w-auto">
        <button
          type="button"
          onClick={onResume}
          className={`flex-1 sm:flex-initial px-4 py-2 bg-${mainColor}-600 text-white text-xs font-bold rounded-lg shadow hover:bg-${mainColor}-700 transition-all active:scale-95 flex items-center justify-center gap-1`}
        >
          <Icons.Play size={14} fill="currentColor" /> Tiếp tục
        </button>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
            title="Xóa phiên chơi cũ"
          >
            <Icons.Trash2 size={16} />
          </button>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 6. THANH TRẠNG THÁI ĐỈNH TRONG GAME (IN-GAME TOP HUD BAR)
// ============================================================================

/**
 * @param {{
 *   onExit?: () => void,
 *   currentRound?: number,
 *   maxRounds?: number,
 *   isEndless?: boolean,
 *   score?: number,
 *   streak?: number,
 *   timeLeft?: number | null,
 *   ammoCount?: number,
 *   isAiSource?: boolean,
 *   onSaveWord?: (() => void) | null,
 *   onOpenHanzi?: (() => void) | null,
 *   lang?: string,
 *   mainColor?: string
 * }} props
 */
export const GameTopHUD = ({
  onExit = undefined,
  currentRound = 1,
  maxRounds = 20,
  isEndless = false,
  score = 0,
  streak = 0,
  timeLeft = null,
  ammoCount = 0,
  isAiSource = false,
  onSaveWord = null,
  onOpenHanzi = null,
  lang = 'en',
  mainColor = 'blue'
}) => {
  return (
    <div className="w-full flex items-center justify-between gap-2 pb-3 mb-3 border-b border-gray-100 shrink-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onExit}
          className="p-2 bg-gray-100 text-gray-600 hover:bg-red-50 hover:text-red-600 rounded-xl transition-colors active:scale-95"
          title="Thoát màn chơi"
        >
          <Icons.X size={18} />
        </button>

        <div className="px-3 py-1.5 bg-gray-100 rounded-xl font-bold text-xs text-gray-700 flex items-center gap-1">
          <span>Câu</span>
          <span className={`text-${mainColor}-600 font-black`}>
            {currentRound}
          </span>
          <span>/</span>
          <span>{isEndless ? '∞' : maxRounds}</span>
        </div>

        {isAiSource && (
          <div
            className="hidden sm:flex items-center gap-1 px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-full text-[10px] font-bold"
            title="Số câu hỏi AI đã nạp sẵn trong băng đạn"
          >
            <Icons.Database size={12} />
            <span>Đạn: {ammoCount}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        {timeLeft !== null && (
          <div
            className={`px-2.5 py-1 rounded-xl font-mono font-bold text-xs flex items-center gap-1 border ${
              timeLeft <= 5
                ? 'bg-red-50 text-red-600 border-red-200 animate-pulse'
                : 'bg-gray-50 text-gray-700 border-gray-200'
            }`}
          >
            <Icons.Clock size={13} />
            <span>{timeLeft}s</span>
          </div>
        )}

        {streak > 1 && (
          <div className="px-2.5 py-1 bg-orange-100 text-orange-600 border border-orange-200 rounded-xl font-black text-xs flex items-center gap-0.5 animate-bounce">
            <Icons.Zap size={13} fill="currentColor" />
            <span>x{streak}</span>
          </div>
        )}

        <div
          className={`px-3 py-1.5 bg-${mainColor}-50 text-${mainColor}-700 border border-${mainColor}-200 rounded-xl font-mono font-black text-xs sm:text-sm`}
        >
          {score} đ
        </div>

        {onSaveWord && (
          <button
            type="button"
            onClick={onSaveWord}
            className="p-2 bg-yellow-50 text-yellow-600 border border-yellow-200 rounded-xl hover:bg-yellow-100 transition-colors"
            title="Lưu từ vào Sổ tay"
          >
            <Icons.Bookmark size={16} />
          </button>
        )}

        {lang === 'zh' && onOpenHanzi && (
          <button
            type="button"
            onClick={onOpenHanzi}
            className="p-2 bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 transition-colors"
            title="Tập viết chữ Hán"
          >
            <Icons.Brush size={16} />
          </button>
        )}
      </div>
    </div>
  );
};

export const GameSharedUI = {
  DeckCycleBadge,
  ConfirmExitModal,
  SourceAndAmmoBadges,
  GameResultFooter,
  GameSummaryScreen,
  ResumeSessionBanner,
  GrammarTrapSelector,
  SourceModeSelector,
  BankQuestionActionButton,
  GameTopHUD
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).GameSharedUI = GameSharedUI;
}

export default GameSharedUI;