// ============================================================================
// FILE 38b/154: src/components/modals/notebook/ReviewDropdown.jsx
// NGUỒN GỐC: Tầng 4 (Components/Modals/Notebook) — Đợt 4C-3 (Sóng 4 — Sub-Module)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:46 (GMT+7)
// NHIỆM VỤ: Component Menu Ôn Tập Vạn Năng (`ReviewDropdown` — dùng chung cho
//           cả Sổ Tay Từ Vựng `NotebookModal` và Sổ Tay Cần Nhớ `IncorrectModal`,
//           1/1 named export, 0 export default thừa, sạch 0/0/0 Radar · 0 lỗi
//           tsc · 0 cảnh báo Knip):
//           1. Giữ nguyên 11 chế độ ôn tập (Học Thẻ Lật + 10 Mini-Games) kèm
//              ngưỡng số từ tối thiểu (`min`) bảo vệ người dùng khỏi mở game rỗng.
//           2. Bảo vệ phím `Escape` ở pha capture (`true`) kèm khiên bộ gõ IME
//              (`!e.isComposing`) để chỉ đóng dropdown mà không đóng nhầm Modal cha.
//           3. Dùng bảng lớp Tailwind tĩnh từ `getColorTheme` (chống JIT purge),
//              chuẩn A11y (`aria-expanded`, `aria-haspopup`, `role="menu"`,
//              `role="menuitem"`) và ép kiểu `Icons` sạch `TS7053`.
// ============================================================================

import React, { useState, useEffect } from 'react';
import { Icons } from '../../common/Icons';
import { getColorTheme } from './notebookUtils.js';

/**
 * Danh sách cố định 11 chế độ ôn tập (khai báo ngoài Component tránh cấp phát lại mỗi render).
 * @type {ReadonlyArray<{ id: string, name: string, min: number, icon: string }>}
 */
const REVIEW_GAME_MODES = [
  { id: 'flashcard', name: 'Học Thẻ Lật', min: 1, icon: 'BookOpen' },
  { id: 'quiz', name: 'Trắc Nghiệm', min: 2, icon: 'Layers' },
  { id: 'match', name: 'Nối Ô', min: 2, icon: 'Link' },
  { id: 'scramble', name: 'Ghép Câu', min: 1, icon: 'Shuffle' },
  { id: 'fillblank', name: 'Điền Từ', min: 1, icon: 'Keyboard' },
  { id: 'spotmistake', name: 'Tìm Lỗi Sai', min: 1, icon: 'Brain' },
  { id: 'oddoneout', name: 'Từ Khác Loại', min: 4, icon: 'Eye' },
  { id: 'imagequiz', name: 'Đoán Hình', min: 2, icon: 'Image' },
  { id: 'pronunciation', name: 'Vua Ngữ Âm', min: 1, icon: 'Mic' },
  { id: 'listening', name: 'Đôi Tai Vàng', min: 1, icon: 'Headphones' },
  { id: 'reading', name: 'Đọc Hiểu', min: 1, icon: 'BookOpen' }
];

/**
 * Component Menu Ôn Tập Vạn Năng (`ReviewDropdown`).
 * Được re-export tại `NotebookModal.jsx (Ver 2.0)` để bảo toàn 100% hợp đồng
 * import của `ProgressModals.jsx` và tương thích ngược `window.ReviewDropdown`.
 *
 * @param {{
 *   onSelect?: (gameId: string) => void,
 *   dataLength?: number,
 *   mainColor?: string
 * }} props
 */
export const ReviewDropdown = ({
  onSelect = undefined,
  dataLength = 0,
  mainColor = 'blue'
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const safeDataLength = Math.max(0, Number(dataLength) || 0);
  const theme = getColorTheme(mainColor, 'blue');
  const iconsMap = /** @type {Record<string, any>} */ (Icons);

  // Tự đóng dropdown nếu danh sách thẻ trở về 0 khi menu đang mở
  useEffect(() => {
    if (safeDataLength === 0 && isOpen) {
      setIsOpen(false);
    }
  }, [safeDataLength, isOpen]);

  // Cho phép đóng menu bằng phím Escape (bảo vệ bộ gõ IME & không đóng nhầm Modal cha)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;

    /** @param {KeyboardEvent} e */
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.stopPropagation();
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [isOpen]);

  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={safeDataLength === 0}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        className={`px-3 sm:px-4 py-2 ${theme.btnBg} text-white font-bold rounded-lg shadow-md flex items-center justify-center gap-2 disabled:opacity-50 text-xs sm:text-base transition-all active:scale-95 h-full`}
      >
        <Icons.Gamepad2 size={16} className="sm:w-[18px] sm:h-[18px]" />
        <span>Ôn tập lại</span>
        <Icons.ChevronDown
          size={14}
          className={`transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}

      {isOpen && (
        <div
          role="menu"
          className="absolute bottom-full right-0 sm:left-0 sm:right-auto mb-2 w-[220px] bg-white border border-gray-100 rounded-xl shadow-2xl z-50 py-2 animate-in fade-in slide-in-from-bottom-2 max-h-[50vh] overflow-y-auto custom-scrollbar"
        >
          <div className="px-3 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-widest border-b border-gray-100 mb-1 sticky top-0 bg-white/90 backdrop-blur-sm z-10">
            Chọn chế độ ôn tập
          </div>

          {REVIEW_GAME_MODES.map((game) => {
            const IconComp = iconsMap[game.icon] || Icons.Gamepad2;
            const isDisabled = safeDataLength < game.min;
            return (
              <button
                key={game.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!isDisabled) {
                    if (typeof onSelect === 'function') {
                      onSelect(game.id);
                    }
                    setIsOpen(false);
                  }
                }}
                disabled={isDisabled}
                className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors ${
                  isDisabled
                    ? 'opacity-50 cursor-not-allowed bg-gray-50 text-gray-400'
                    : `text-gray-700 ${theme.itemHover}`
                }`}
                title={isDisabled ? `Cần ít nhất ${game.min} từ để chơi` : ''}
              >
                <IconComp
                  size={16}
                  className={isDisabled ? 'text-gray-400' : theme.iconText}
                />
                <div className="flex flex-col">
                  <span className="font-bold text-sm leading-tight">
                    {game.name}
                  </span>
                  {isDisabled && (
                    <span className="text-[9px] text-red-400 font-medium leading-tight mt-0.5">
                      Cần {game.min} từ
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};