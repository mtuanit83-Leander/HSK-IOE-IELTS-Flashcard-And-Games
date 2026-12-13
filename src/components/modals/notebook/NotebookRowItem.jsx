// ============================================================================
// FILE 38d/154: src/components/modals/notebook/NotebookRowItem.jsx
// NGUỒN GỐC: Tầng 4 (Components/Modals/Notebook) — Đợt 4C-3 (Sóng 4 — Sub-Module)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:55 (GMT+7)
// NHIỆM VỤ: Component 1 dòng soạn thảo thẻ của Sổ Tay Từ Vựng (`NotebookRowItem`
//           — 1/1 named export, 0 export default thừa, sạch 0/0/0 Radar ·
//           0 lỗi tsc · 0 cảnh báo Knip):
//           1. Bọc `React.memo` kết hợp callback ổn định theo định danh `rowId`
//              (`_tempId`: `onFieldChange`, `onDeleteRow`, `onAiFillRow`) và
//              props nguyên thủy (`playBtnClass`, `removeLabel`, `isLastRow`,
//              `isRowFilling`) giúp gõ 1 phím trên sổ tay hàng trăm từ chỉ
//              re-render đúng 1 dòng duy nhất (Chốt #13).
//           2. Bảo toàn 100% giao diện 6 cột (`term`, `partOfSpeech`,
//              `pronunciation`, `definition`, `topic`, nút Xóa), thanh hành động
//              nhanh (Nghe phát âm, AI Smart Fill, Tập viết chữ Hán khi `zh`,
//              huy hiệu trạng thái ảnh hợp lệ cho chế độ Từ vựng).
//           3. Ép kiểu `Icons` sạch `TS7053` (Chốt #15) và kiểm định ảnh qua
//              `checkIsValidImage` từ `notebookUtils.js` (không trùng mã).
// ============================================================================

import React from 'react';
import { Icons } from '../../common/Icons';
import { checkIsValidImage } from './notebookUtils.js';

/**
 * @typedef {{
 *   rowId: string,
 *   item: Record<string, any>,
 *   isLastRow?: boolean,
 *   isRowFilling?: boolean,
 *   isAutoFillingAll?: boolean,
 *   isSentenceMode?: boolean,
 *   lang?: string,
 *   playBtnClass?: string,
 *   removeLabel?: string,
 *   onFieldChange?: (rowId: string, field: string, value: string) => void,
 *   onDeleteRow?: (rowId: string) => void,
 *   onAiFillRow?: (rowId: string) => void,
 *   onPlay?: (term: string) => void,
 *   onOpenHanzi?: (term: string) => void
 * }} NotebookRowItemProps
 */

/**
 * Thành phần hiển thị và chỉnh sửa 1 dòng thẻ trong bảng Sổ tay.
 *
 * @param {NotebookRowItemProps} props
 */
const NotebookRowItemBase = ({
  rowId,
  item,
  isLastRow = false,
  isRowFilling = false,
  isAutoFillingAll = false,
  isSentenceMode = false,
  lang = 'en',
  playBtnClass = 'text-sky-500 hover:bg-sky-50',
  removeLabel = 'Xóa khỏi sổ tay',
  onFieldChange = undefined,
  onDeleteRow = undefined,
  onAiFillRow = undefined,
  onPlay = undefined,
  onOpenHanzi = undefined
}) => {
  const safeItem = item && typeof item === 'object' ? item : {};
  const termValue = String(safeItem.term || '');
  const hasTerm = Boolean(termValue);
  const hasValidImg = checkIsValidImage(safeItem.image);

  const iconsRecord = /** @type {Record<string, any>} */ (Icons);
  const ImageIcon = iconsRecord.Image || null;

  return (
    <div
      className={`grid grid-cols-12 gap-2 bg-white p-2 rounded-lg shadow-sm items-start transition-all ${
        !hasTerm
          ? 'opacity-70 border-2 border-dashed border-gray-200 hover:opacity-100 hover:border-blue-200'
          : ''
      }`}
    >
      {/* Cột 1: Thuật ngữ / Câu + Thanh thao tác nhanh */}
      <div className="col-span-3">
        <textarea
          className="w-full p-2 border rounded text-sm font-medium focus:ring-2 focus:ring-blue-200 outline-none resize-none placeholder-gray-300"
          rows={2}
          value={termValue}
          onChange={(e) => {
            if (typeof onFieldChange === 'function') {
              onFieldChange(rowId, 'term', e.target.value);
            }
          }}
          placeholder={isLastRow ? '+ Thêm từ mới...' : ''}
        />
        <div className="flex items-center gap-2 mt-1">
          {hasTerm && (
            <button
              type="button"
              onClick={() => {
                if (typeof onPlay === 'function') {
                  onPlay(termValue);
                }
              }}
              className={`${playBtnClass} p-1 rounded transition-colors`}
              title="Nghe phát âm"
              aria-label="Nghe phát âm"
            >
              <Icons.Volume2 size={16} />
            </button>
          )}

          {hasTerm && (
            <button
              type="button"
              onClick={() => {
                if (typeof onAiFillRow === 'function') {
                  onAiFillRow(rowId);
                }
              }}
              disabled={isRowFilling || isAutoFillingAll}
              className={`text-purple-500 hover:bg-purple-50 p-1 rounded transition-colors ${
                isRowFilling ? 'animate-spin' : ''
              } disabled:opacity-50`}
              title={
                !isSentenceMode && !hasValidImg
                  ? 'AI tự điền thông tin & ảnh minh họa'
                  : 'Tự động điền thông minh (Smart Fill)'
              }
              aria-label="Tự động điền thông minh"
            >
              <Icons.Sparkles size={16} />
            </button>
          )}

          {hasTerm && lang === 'zh' && (
            <button
              type="button"
              onClick={() => {
                if (typeof onOpenHanzi === 'function') {
                  onOpenHanzi(termValue);
                }
              }}
              className="text-red-500 hover:bg-red-50 p-1 rounded transition-colors"
              title="Tập viết chữ Hán"
              aria-label="Tập viết chữ Hán"
            >
              <Icons.Brush size={16} />
            </button>
          )}

          {hasTerm && !isSentenceMode && ImageIcon && (
            <span
              className={`p-1 rounded inline-flex items-center ${
                hasValidImg
                  ? 'text-emerald-500 bg-emerald-50'
                  : 'text-amber-400 bg-amber-50/70'
              }`}
              title={
                hasValidImg
                  ? 'Thẻ đã có ảnh minh họa hợp lệ'
                  : 'Chưa có ảnh minh họa — bấm biểu tượng AI để bổ sung'
              }
            >
              <ImageIcon size={15} />
            </span>
          )}
        </div>
      </div>

      {/* Cột 2: Từ loại */}
      <div className="col-span-1">
        <textarea
          className="w-full p-2 border rounded text-sm text-gray-600 focus:ring-2 focus:ring-blue-200 outline-none resize-none placeholder-gray-300"
          rows={2}
          value={safeItem.partOfSpeech || ''}
          onChange={(e) => {
            if (typeof onFieldChange === 'function') {
              onFieldChange(rowId, 'partOfSpeech', e.target.value);
            }
          }}
          placeholder="Từ loại..."
        />
      </div>

      {/* Cột 3: Phiên âm */}
      <div className="col-span-2">
        <textarea
          className="w-full p-2 border rounded text-sm text-gray-600 focus:ring-2 focus:ring-blue-200 outline-none resize-none"
          rows={2}
          value={safeItem.pronunciation || ''}
          onChange={(e) => {
            if (typeof onFieldChange === 'function') {
              onFieldChange(rowId, 'pronunciation', e.target.value);
            }
          }}
        />
      </div>

      {/* Cột 4: Nghĩa tiếng Việt */}
      <div className="col-span-3">
        <textarea
          className="w-full p-2 border rounded text-sm text-gray-700 focus:ring-2 focus:ring-blue-200 outline-none resize-none"
          rows={3}
          value={safeItem.definition || ''}
          onChange={(e) => {
            if (typeof onFieldChange === 'function') {
              onFieldChange(rowId, 'definition', e.target.value);
            }
          }}
        />
      </div>

      {/* Cột 5: Chủ đề */}
      <div className="col-span-2">
        <textarea
          className="w-full p-2 border rounded text-sm text-gray-600 focus:ring-2 focus:ring-blue-200 outline-none resize-none placeholder-gray-300"
          rows={3}
          value={safeItem.topic || ''}
          onChange={(e) => {
            if (typeof onFieldChange === 'function') {
              onFieldChange(rowId, 'topic', e.target.value);
            }
          }}
          placeholder="Chủ đề..."
        />
      </div>

      {/* Cột 6: Xóa dòng */}
      <div className="col-span-1 flex justify-center items-center h-full">
        {(!isLastRow || hasTerm) && (
          <button
            type="button"
            onClick={() => {
              if (typeof onDeleteRow === 'function') {
                onDeleteRow(rowId);
              }
            }}
            disabled={isAutoFillingAll}
            className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-full disabled:opacity-40"
            title={removeLabel}
            aria-label={removeLabel || 'Xóa dòng'}
          >
            <Icons.Trash2 size={18} />
          </button>
        )}
      </div>
    </div>
  );
};

export const NotebookRowItem = React.memo(NotebookRowItemBase);
NotebookRowItem.displayName = 'NotebookRowItem';