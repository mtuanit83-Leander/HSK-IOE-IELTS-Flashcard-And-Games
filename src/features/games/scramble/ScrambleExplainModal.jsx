// ============================================================================
// FILE 55c/154: src/features/games/scramble/ScrambleExplainModal.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-3 (Sóng 4 — Sub-Module)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 23:02 (GMT+7)
// NHIỆM VỤ: Bộ 2 Modal A11y cho màn hình chơi Ghép Câu (`ScramblePlayScreen`
//           — 2/2 named exports có caller thật, 0 export default thừa, sạch
//           0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip):
//           1. `ScrambleConfirmEndModal`: Popup xác nhận kết thúc sớm chuẩn
//              A11y (`role="dialog"`, `aria-modal="true"`) tự quản lý
//              `backdropMouseDownRef` nội bộ 2 nhịp chống đóng nhầm khi kéo
//              chuột từ trong ra ngoài (Chốt #17).
//           2. `ScrambleExplainModal`: Modal phân tích ngữ pháp AI chi tiết
//              chuẩn A11y (`role="dialog"`, `aria-modal="true"`), hiển thị câu
//              văn, nghĩa tiếng Việt, trạng thái đang phân tích, nội dung phân
//              tích theo dòng và nút Nghe lại đáp án an toàn.
// ============================================================================

import React, { useRef } from 'react';
import { Icons } from '../../../components/common/Icons';

/**
 * @typedef {{
 *   isOpen?: boolean,
 *   onCancel?: () => void,
 *   onConfirm?: () => void
 * }} ScrambleConfirmEndModalProps
 */

/**
 * @typedef {{
 *   isOpen?: boolean,
 *   origin?: Record<string, any> | null,
 *   t?: (key: string) => string,
 *   fontFamily?: string,
 *   isAiExplaining?: boolean,
 *   aiExplanation?: string | null,
 *   onPlay?: (text: string) => void,
 *   onClose?: () => void
 * }} ScrambleExplainModalProps
 */

// ============================================================================
// 1. MODAL XÁC NHẬN KẾT THÚC SỚM (A11Y + BACKDROP 2 NHỊP NỘI BỘ — CHỐT #17)
// ============================================================================

/**
 * Popup xác nhận kết thúc ván chơi Ghép Câu sớm.
 *
 * @param {ScrambleConfirmEndModalProps} props
 */
export const ScrambleConfirmEndModal = ({
  isOpen = false,
  onCancel = undefined,
  onConfirm = undefined
}) => {
  // Quản lý nội bộ cử chỉ nhấn-thả chuột trên nền tối chống đóng nhầm khi bôi đen/kéo chuột
  const backdropMouseDownRef = useRef(false);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scramble-confirm-end-title"
      onMouseDown={(e) => {
        backdropMouseDownRef.current =
          e.button === 0 && e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget) {
          if (typeof onCancel === 'function') onCancel();
        }
        backdropMouseDownRef.current = false;
      }}
      className="absolute inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center animate-in fade-in p-4"
    >
      <div className="bg-white p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border-2 border-red-100 flex flex-col items-center">
        <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mb-4">
          <Icons.AlertCircle size={32} />
        </div>
        <h3
          id="scramble-confirm-end-title"
          className="text-xl font-black text-gray-800 mb-2"
        >
          Kết thúc sớm?
        </h3>
        <p className="text-gray-600 text-sm mb-6">
          Tiến trình của câu hỏi hiện tại sẽ không được lưu lại. Bạn có chắc
          chắn muốn thoát?
        </p>
        <div className="flex w-full gap-3">
          <button
            type="button"
            onClick={() => {
              if (typeof onCancel === 'function') onCancel();
            }}
            className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
          >
            Chơi tiếp
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof onConfirm === 'function') onConfirm();
            }}
            className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
          >
            Thoát ngay
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. MODAL PHÂN TÍCH NGỮ PHÁP AI (CHUẨN A11Y)
// ============================================================================

/**
 * Modal hiển thị câu gốc, ý nghĩa và phân tích ngữ pháp chi tiết từ AI.
 *
 * @param {ScrambleExplainModalProps} props
 */
export const ScrambleExplainModal = ({
  isOpen = false,
  origin = null,
  t = undefined,
  fontFamily = 'inherit',
  isAiExplaining = false,
  aiExplanation = null,
  onPlay = undefined,
  onClose = undefined
}) => {
  if (!isOpen || !origin) return null;

  const termText = String(origin.term || '');
  const definitionText = String(origin.definition || '');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scramble-explain-title"
      className="absolute inset-0 z-[60] bg-white flex flex-col animate-in slide-in-from-bottom-10 duration-300"
    >
      {/* Header Modal Giải thích */}
      <div className="bg-blue-600 p-4 flex justify-between items-center text-white shadow-md shrink-0">
        <h3
          id="scramble-explain-title"
          className="font-bold flex items-center gap-2 text-lg"
        >
          <Icons.BookOpen size={24} />{' '}
          {typeof t === 'function' ? t('explainTitle') : 'Phân tích Ngữ pháp'}
        </h3>
        <button
          type="button"
          onClick={() => {
            if (typeof onClose === 'function') onClose();
          }}
          aria-label="Đóng phân tích"
          className="hover:bg-blue-700 p-2 rounded-full transition-colors"
        >
          <Icons.X size={24} />
        </button>
      </div>

      {/* Nội dung phân tích cuộn độc lập */}
      <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-gray-50">
        <div className="bg-white p-5 rounded-xl shadow-sm border border-blue-100 mb-6 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 h-full bg-blue-500" />
          <label className="text-xs font-bold text-blue-500 uppercase tracking-wider block mb-2">
            {typeof t === 'function' ? t('sentence') : 'Câu văn'}
          </label>
          <p
            className="text-xl sm:text-2xl font-medium text-gray-800 leading-relaxed"
            style={{ fontFamily }}
          >
            {termText}
          </p>
        </div>

        <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200 mb-6 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 h-full bg-gray-400" />
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">
            {typeof t === 'function' ? t('meaning') : 'Ý nghĩa'}
          </label>
          <p className="text-lg text-gray-600 italic">{definitionText}</p>
        </div>

        {isAiExplaining ? (
          <div className="flex flex-col items-center justify-center py-10 bg-white rounded-xl border border-gray-100 shadow-sm">
            <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mb-4" />
            <span className="text-sm text-blue-600 font-bold animate-pulse">
              AI đang phân tích ngữ pháp...
            </span>
          </div>
        ) : (
          <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 prose prose-sm max-w-none">
            <h4 className="font-bold text-gray-700 mb-4 flex items-center gap-2 text-lg border-b pb-2">
              <Icons.Sparkles size={20} className="text-purple-500" /> Phân tích
              chi tiết:
            </h4>
            <div className="text-gray-700 whitespace-pre-wrap leading-relaxed text-sm sm:text-base">
              {aiExplanation ? (
                String(aiExplanation)
                  .split('\n')
                  .map((line, i) => (
                    <p key={i} className="mb-2">
                      {line}
                    </p>
                  ))
              ) : (
                <span className="text-gray-400 italic">
                  Chưa có dữ liệu phân tích.
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer hành động cố định dưới đáy */}
      <div className="p-4 bg-white border-t flex gap-3 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] shrink-0">
        <button
          type="button"
          onClick={() => {
            if (typeof onPlay === 'function' && termText) {
              onPlay(termText);
            }
          }}
          className="flex-1 py-3 bg-blue-50 text-blue-700 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-blue-100 transition-colors shadow-sm active:scale-95"
        >
          <Icons.Volume2 size={20} />{' '}
          {typeof t === 'function' ? t('listenAgain') : 'Nghe lại'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (typeof onClose === 'function') onClose();
          }}
          className="flex-1 py-3 bg-gray-800 text-white rounded-xl font-bold hover:bg-gray-900 transition-colors shadow-md active:scale-95"
        >
          Đóng
        </button>
      </div>
    </div>
  );
};