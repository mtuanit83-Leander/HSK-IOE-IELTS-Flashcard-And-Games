// ============================================================================
// FILE 33/85: src/components/layout/ControlBar.jsx
// NGUỒN GỐC: Tầng 3 - Block 3.2 (Flashcard Learning Control Bar)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 03/12/2026 - 21:45 (GMT+7)
// NHIỆM VỤ: Thanh công cụ điều khiển thẻ học 3D và phát tự động (ControlBar).
//           Nâng cấp Ver 1.0 (Universal Background Auto-Play + Zero-TSC/Radar):
//           1. Tĩnh hóa 100% bảng màu Tailwind (`CONTROL_BAR_THEMES`) — xóa bỏ
//              chuỗi class nối động (`'bg-' + mainColor + '-100'`) chống JIT purge.
//           2. Hiển thị chỉ báo trạng thái Phát nền xuyên tắt màn hình (huy hiệu
//              nhỏ góc nút Auto-Play + tooltip rõ ràng cho Màn hình khóa & AirPods).
//           3. Làm nổi trạng thái đang bật của nút Rảnh tay (`isBatterySaverMode`)
//              kèm `aria-pressed` và bảo vệ an toàn toàn bộ props/callbacks.
//           4. Chuẩn hóa A11y (`type="button"`, `aria-label`, `aria-pressed`)
//              và JSDoc đầy đủ đạt `0` lỗi `tsc --noEmit` & `0/0/0/0` Radar.
// ============================================================================

import React from 'react';
import { Icons } from '../common/Icons';

/**
 * Bảng màu tĩnh 100% chống Tailwind JIT purge
 * @type {Record<string, { shuffleActive: string, playIdle: string, bgBadge: string }>}
 */
const CONTROL_BAR_THEMES = {
  sky: {
    shuffleActive: 'bg-sky-100 text-sky-600 border border-sky-200',
    playIdle: 'bg-white border-sky-200 text-sky-600 hover:bg-sky-50',
    bgBadge: 'bg-sky-500 text-white'
  },
  red: {
    shuffleActive: 'bg-red-100 text-red-600 border border-red-200',
    playIdle: 'bg-white border-red-200 text-red-600 hover:bg-red-50',
    bgBadge: 'bg-red-500 text-white'
  },
  indigo: {
    shuffleActive: 'bg-indigo-100 text-indigo-600 border border-indigo-200',
    playIdle: 'bg-white border-indigo-200 text-indigo-600 hover:bg-indigo-50',
    bgBadge: 'bg-indigo-500 text-white'
  },
  blue: {
    shuffleActive: 'bg-blue-100 text-blue-600 border border-blue-200',
    playIdle: 'bg-white border-blue-200 text-blue-600 hover:bg-blue-50',
    bgBadge: 'bg-blue-500 text-white'
  },
  emerald: {
    shuffleActive: 'bg-emerald-100 text-emerald-600 border border-emerald-200',
    playIdle: 'bg-white border-emerald-200 text-emerald-600 hover:bg-emerald-50',
    bgBadge: 'bg-emerald-500 text-white'
  },
  purple: {
    shuffleActive: 'bg-purple-100 text-purple-600 border border-purple-200',
    playIdle: 'bg-white border-purple-200 text-purple-600 hover:bg-purple-50',
    bgBadge: 'bg-purple-500 text-white'
  },
  orange: {
    shuffleActive: 'bg-orange-100 text-orange-600 border border-orange-200',
    playIdle: 'bg-white border-orange-200 text-orange-600 hover:bg-orange-50',
    bgBadge: 'bg-orange-500 text-white'
  },
  pink: {
    shuffleActive: 'bg-pink-100 text-pink-600 border border-pink-200',
    playIdle: 'bg-white border-pink-200 text-pink-600 hover:bg-pink-50',
    bgBadge: 'bg-pink-500 text-white'
  },
  cyan: {
    shuffleActive: 'bg-cyan-100 text-cyan-600 border border-cyan-200',
    playIdle: 'bg-white border-cyan-200 text-cyan-600 hover:bg-cyan-50',
    bgBadge: 'bg-cyan-500 text-white'
  },
  slate: {
    shuffleActive: 'bg-slate-100 text-slate-600 border border-slate-200',
    playIdle: 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
    bgBadge: 'bg-slate-600 text-white'
  }
};

/**
 * Thanh công cụ điều khiển thẻ học và phát tự động (ControlBar)
 * @param {Object} props
 * @param {boolean} [props.isShuffle]
 * @param {((nextVal?: boolean) => void) | undefined} [props.setIsShuffle]
 * @param {(() => void) | undefined} [props.handlePrev]
 * @param {(() => void) | undefined} [props.handleNext]
 * @param {boolean} [props.isAutoPlaying]
 * @param {(() => void) | undefined} [props.toggleAutoPlay]
 * @param {boolean} [props.isAutoMode]
 * @param {(() => void) | undefined} [props.handleStopAutoPlay]
 * @param {boolean} [props.isFlipLocked]
 * @param {((nextVal: boolean) => void) | undefined} [props.setIsFlipLocked]
 * @param {((payload?: any) => void) | undefined} [props.handleOpenWordSelector]
 * @param {(() => void) | undefined} [props.handleMarkMastered]
 * @param {((key: string) => string) | undefined} [props.t]
 * @param {string} [props.mainColor]
 * @param {boolean} [props.isCurrentCardInNotebook]
 * @param {(() => void) | undefined} [props.onToggleBatterySaver]
 * @param {boolean} [props.isBatterySaverMode]
 * @param {boolean} [props.isBackgroundAudioActive]
 */
export const ControlBar = ({
  isShuffle = false,
  setIsShuffle = undefined,
  handlePrev = undefined,
  handleNext = undefined,
  isAutoPlaying = false,
  toggleAutoPlay = undefined,
  isAutoMode = false,
  handleStopAutoPlay = undefined,
  isFlipLocked = false,
  setIsFlipLocked = undefined,
  handleOpenWordSelector = undefined,
  handleMarkMastered = undefined,
  t = (k) => k,
  mainColor = 'sky',
  isCurrentCardInNotebook = false,
  onToggleBatterySaver = undefined,
  isBatterySaverMode = false,
  isBackgroundAudioActive = true
}) => {
  const theme = CONTROL_BAR_THEMES[mainColor] || CONTROL_BAR_THEMES.sky;
  const safeT = typeof t === 'function' ? t : (/** @type {string} */ k) => k;
  const HeadphonesIcon = /** @type {any} */ (Icons)?.Headphones || null;

  const btnClass =
    'w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center rounded-full shadow transition-all active:scale-95';

  const autoPlayTooltip = isAutoPlaying
    ? isBackgroundAudioActive
      ? 'Tạm dừng tự động phát (Đang hỗ trợ nghe xuyên tắt màn hình & Màn hình khóa)'
      : 'Tạm dừng tự động phát'
    : isBackgroundAudioActive
    ? `${safeT('ttAutoPlay')} (Hỗ trợ tắt màn hình)`
    : safeT('ttAutoPlay');

  return (
    <div className="py-2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-3 shrink-0">
      {/* Nút Trộn thẻ ngẫu nhiên (Shuffle) */}
      <button
        type="button"
        aria-pressed={Boolean(isShuffle)}
        aria-label={safeT('ttShuffle') || 'Trộn thẻ ngẫu nhiên'}
        onClick={() => {
          if (typeof setIsShuffle === 'function') setIsShuffle(!isShuffle);
        }}
        className={`${btnClass} ${
          isShuffle
            ? theme.shuffleActive
            : 'bg-white text-gray-400 border border-gray-200 hover:text-gray-600'
        }`}
        title={safeT('ttShuffle')}
      >
        <Icons.Shuffle size={18} className="sm:w-5 sm:h-5" />
      </button>

      {/* Nút Thẻ trước đó (Previous) */}
      <button
        type="button"
        aria-label={safeT('ttPrev') || 'Thẻ trước'}
        onClick={() => {
          if (typeof handlePrev === 'function') handlePrev();
        }}
        className={`${btnClass} bg-white text-gray-400 border border-gray-200 hover:text-gray-600`}
        title={safeT('ttPrev')}
      >
        <Icons.ChevronLeft size={18} className="sm:w-5 sm:h-5" />
      </button>

      {/* Nút Phát / Tạm dừng tự động (Auto-Play / Pause — Hỗ trợ tắt màn hình đa nền tảng) */}
      <button
        type="button"
        aria-pressed={Boolean(isAutoPlaying)}
        aria-label={autoPlayTooltip}
        onClick={() => {
          if (typeof toggleAutoPlay === 'function') toggleAutoPlay();
        }}
        className={`relative w-11 h-11 sm:w-14 sm:h-14 flex items-center justify-center rounded-full shadow-lg border-2 transition-all transform hover:scale-105 active:scale-95 ${
          isAutoPlaying
            ? 'bg-orange-100 border-orange-400 text-orange-600 animate-pulse'
            : theme.playIdle
        }`}
        title={autoPlayTooltip}
      >
        {isAutoPlaying ? (
          <Icons.Pause size={24} fill="currentColor" className="sm:w-7 sm:h-7" />
        ) : (
          <Icons.Play size={24} fill="currentColor" className="sm:w-7 sm:h-7" />
        )}

        {/* Huy hiệu chỉ báo chế độ Nghe nền xuyên tắt màn hình */}
        {isBackgroundAudioActive && (
          <span
            aria-hidden="true"
            className={`absolute -top-1 -right-1 w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center shadow border border-white ${
              isAutoPlaying ? 'bg-emerald-500 text-white' : theme.bgBadge
            }`}
          >
            {HeadphonesIcon ? (
              <HeadphonesIcon size={10} className="sm:w-3 sm:h-3" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
            )}
          </span>
        )}
      </button>

      {/* Nút Khóa lật thẻ khi đang chạy Auto-Play */}
      {isAutoMode && (
        <button
          type="button"
          aria-pressed={Boolean(isFlipLocked)}
          aria-label={safeT('ttFlipLock') || 'Khóa lật thẻ'}
          onClick={() => {
            if (typeof setIsFlipLocked === 'function') {
              setIsFlipLocked(!isFlipLocked);
            }
          }}
          className={`${btnClass} ${
            isFlipLocked
              ? 'bg-red-100 text-red-600 border border-red-400'
              : 'bg-white text-gray-400 border border-gray-200 hover:text-red-400'
          }`}
          title={safeT('ttFlipLock')}
        >
          {isFlipLocked ? (
            <Icons.Lock size={18} className="sm:w-5 sm:h-5" />
          ) : (
            <Icons.Unlock size={18} className="sm:w-5 sm:h-5" />
          )}
        </button>
      )}

      {/* Nút Chế độ Rảnh tay (Lớp phủ đen tiết kiệm pin OLED + WakeLock) */}
      {isAutoMode && (
        <button
          type="button"
          aria-pressed={Boolean(isBatterySaverMode)}
          aria-label="Chế độ Rảnh tay (Màn hình tối tiết kiệm pin)"
          onClick={() => {
            if (typeof onToggleBatterySaver === 'function') {
              onToggleBatterySaver();
            }
          }}
          className={`${btnClass} ${
            isBatterySaverMode
              ? 'bg-black text-yellow-300 border-2 border-yellow-400 ring-2 ring-yellow-300/60'
              : 'bg-gray-800 text-yellow-400 border border-gray-600 hover:bg-black hover:text-yellow-300'
          }`}
          title={
            isBatterySaverMode
              ? 'Đang bật Chế độ Rảnh tay (Nhấn để tắt)'
              : 'Chế độ Rảnh tay (Màn hình tối tiết kiệm pin)'
          }
        >
          <Icons.Moon size={18} fill="currentColor" className="sm:w-5 sm:h-5" />
        </button>
      )}

      {/* Nút Dừng hẳn Auto-Play và quay về thẻ đầu */}
      {isAutoMode && (
        <button
          type="button"
          aria-label={safeT('ttStop') || 'Dừng tự động phát'}
          onClick={() => {
            if (typeof handleStopAutoPlay === 'function') handleStopAutoPlay();
          }}
          className={`${btnClass} bg-white border border-gray-200 text-red-500 hover:bg-red-50 hover:text-red-700`}
          title={safeT('ttStop')}
        >
          <Icons.Square size={18} fill="currentColor" className="sm:w-5 sm:h-5" />
        </button>
      )}

      {/* Nút Lưu từ vựng vào Sổ tay (Bookmark) */}
      <button
        type="button"
        aria-pressed={Boolean(isCurrentCardInNotebook)}
        aria-label={safeT('ttBookmark') || 'Lưu vào sổ tay'}
        onClick={() => {
          if (typeof handleOpenWordSelector === 'function') {
            handleOpenWordSelector();
          }
        }}
        className={`${btnClass} ${
          isCurrentCardInNotebook
            ? 'bg-yellow-100 text-yellow-600 border border-yellow-400 scale-110 hover:scale-100'
            : 'bg-white text-gray-400 border border-gray-200 hover:text-yellow-400'
        }`}
        data-tooltip={safeT('ttBookmark')}
        title={safeT('ttBookmark')}
      >
        <Icons.Bookmark
          size={18}
          fill={isCurrentCardInNotebook ? 'currentColor' : 'none'}
          className="sm:w-5 sm:h-5"
        />
      </button>

      {/* Nút Thẻ tiếp theo (Next) */}
      <button
        type="button"
        aria-label={safeT('ttNext') || 'Thẻ tiếp theo'}
        onClick={() => {
          if (typeof handleNext === 'function') handleNext();
        }}
        className={`${btnClass} bg-white text-gray-400 border border-gray-200 hover:text-gray-600`}
        title={safeT('ttNext')}
      >
        <Icons.ChevronRight size={18} className="sm:w-5 sm:h-5" />
      </button>

      {/* Nút Đánh dấu Đã thuộc (Mastered) */}
      <button
        type="button"
        aria-label="Đánh dấu đã thuộc"
        onClick={() => {
          if (typeof handleMarkMastered === 'function') handleMarkMastered();
        }}
        className={`${btnClass} bg-white border border-gray-200 text-green-500 hover:bg-green-50 hover:text-green-700`}
        data-tooltip="Đánh dấu đã thuộc"
        title="Đánh dấu đã thuộc"
      >
        <Icons.CheckCircle size={18} className="sm:w-5 sm:h-5" />
      </button>
    </div>
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).ControlBar = ControlBar;
}

export default ControlBar;