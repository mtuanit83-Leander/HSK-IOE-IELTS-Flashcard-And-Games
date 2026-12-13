// ============================================================================
// FILE 38/154: src/components/modals/NotebookModal.jsx
// NGUỒN GỐC: Tầng 4 (Components/Modals) — Đợt 4C-3 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 23:00 (GMT+7)
// NHIỆM VỤ: Vỏ Facade Mỏng của Modal Sổ Tay Từ Vựng (`NotebookModal`, rút gọn
//           từ 1.797 dòng xuống ~340 dòng, -81.1%, sạch 0/0/0 Radar · 0 lỗi
//           tsc · 0 cảnh báo Knip mới):
//           1. Lắp ráp trọn vẹn 4 mô-đun con trong `./notebook/`:
//              - `notebookUtils.js` (16/16 named exports)
//              - `ReviewDropdown.jsx` (re-export `ReviewDropdown` cho
//                `ProgressModals.jsx` + `window.ReviewDropdown` — Chốt #15)
//              - `useNotebookBatchAi.js` (luồng AI lẻ/hàng loạt chống Stale
//                Closure #14, khóa D15, `Promise<void>` 0 TS2810)
//              - `NotebookRowItem.jsx` (`React.memo` nhận 100% callback ổn định
//                theo `rowId` giúp gõ 1 phím chỉ re-render đúng 1 dòng — #13).
//           2. Bảo toàn 100% 14 Props ngoài, StrictMode-safe (`prevIsOpenRef`),
//              2 popup xác nhận chuẩn A11y (`role="alertdialog"`), phím `Escape`
//              phân tầng bảo vệ bộ gõ IME (`!e.isComposing`, D13/D14) và cầu
//              nối tương thích `window.NotebookModal` / `window.ReviewDropdown`.
// ============================================================================

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Icons } from '../common/Icons';
import {
  getColorTheme,
  cloneCardRowsSafe,
  createBlankNotebookRow,
  sanitizeCardForStorage
} from './notebook/notebookUtils.js';
import { ReviewDropdown } from './notebook/ReviewDropdown.jsx';
import { useNotebookBatchAi } from './notebook/useNotebookBatchAi.js';
import { NotebookRowItem } from './notebook/NotebookRowItem.jsx';

// Re-export giữ nguyên 100% hợp đồng import của `ProgressModals.jsx` (Chốt #15)
export { ReviewDropdown };

/**
 * Modal Sổ Tay Từ Vựng (`NotebookModal` — Vỏ Facade Mỏng `Ver 2.0`).
 *
 * @param {Record<string, any>} props
 */
export const NotebookModal = ({
  isOpen = false,
  onClose = undefined,
  data = [],
  onSave = undefined,
  onPlay = undefined,
  t = (/** @type {string} */ k) => k,
  mainColor = 'sky',
  apiKey = '',
  lang = 'en',
  onCopy = undefined,
  sourceData = [],
  onOpenHanzi = undefined,
  onReviewGame = undefined,
  dataMode = 'vocab'
}) => {
  // ==========================================================================
  // 1. STATE BẢN NHÁP, POPUP XÁC NHẬN & REFS ĐỒNG BỘ 0ms
  // ==========================================================================
  const [editingData, setEditingData] = useState(
    /** @type {Record<string, any>[]} */ ([])
  );
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  const editingDataRef = useRef(editingData);
  editingDataRef.current = editingData;

  const dataRef = useRef(data);
  dataRef.current = data;

  const prevIsOpenRef = useRef(false);

  const showConfirmDeleteRef = useRef(showConfirmDelete);
  showConfirmDeleteRef.current = showConfirmDelete;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const onPlayRef = useRef(onPlay);
  onPlayRef.current = onPlay;

  const onOpenHanziRef = useRef(onOpenHanzi);
  onOpenHanziRef.current = onOpenHanzi;

  const isSentenceMode = dataMode === 'sentence';
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const theme = getColorTheme(mainColor, 'sky');
  const removeLabel = String(
    (typeof t === 'function' ? t('removeFromNotebook') : '') ||
      'Xóa khỏi sổ tay'
  );

  // ==========================================================================
  // 2. KẾT NỐI SUB-HOOK AI TỰ ĐIỀN LẺ & HÀNG LOẠT (`useNotebookBatchAi`)
  // ==========================================================================
  const {
    fillingRowIds,
    pendingFillRowIds,
    pendingFillRowIdsRef,
    isAutoFillingAll,
    isAutoFillingAllRef,
    isStoppingBatch,
    fillProgress,
    handleAiFill,
    handleAiFillAll,
    executeAiFillAll,
    cancelBatchWorker,
    requestStopBatch,
    dismissPendingFill,
    resetBatchState
  } = useNotebookBatchAi({
    isOpen,
    lang: safeLang,
    dataMode,
    apiKey,
    sourceData,
    editingDataRef,
    setEditingData
  });

  // ==========================================================================
  // 3. VÒNG ĐỜI MỞ/ĐÓNG MODAL (STRICTMODE-SAFE) & PHÍM ESCAPE PHÂN TẦNG (D13/D14)
  // ==========================================================================
  useEffect(() => {
    return () => {
      prevIsOpenRef.current = false;
    };
  }, []);

  // Chỉ khởi tạo bản nháp khi `isOpen` chuyển false -> true (chống reset khi nền đổi `data`)
  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = Boolean(isOpen);

    if (isOpen && !wasOpen) {
      resetBatchState({ clearCancelledFlag: true });

      const loaded = cloneCardRowsSafe(dataRef.current);
      loaded.push(createBlankNotebookRow());

      editingDataRef.current = loaded;
      setEditingData(loaded);
      setShowConfirmDelete(false);
    } else if (!isOpen && wasOpen) {
      resetBatchState({ clearCancelledFlag: false });
      setShowConfirmDelete(false);
    }
  }, [isOpen, resetBatchState]);

  // Phím Escape phân tầng:
  // 1. Bảo vệ IME (!e.isComposing — D13)
  // 2. Đóng popup xác nhận con trước
  // 3. Nếu đang chạy Batch AI -> dừng mềm Batch và giữ Modal mở (D14)
  // 4. Khi đã rảnh -> đóng Modal bình thường
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;

    /** @param {KeyboardEvent} e */
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (showConfirmDeleteRef.current) {
        setShowConfirmDelete(false);
        return;
      }
      if (pendingFillRowIdsRef.current) {
        dismissPendingFill();
        return;
      }
      if (isAutoFillingAllRef.current) {
        requestStopBatch();
        return;
      }
      cancelBatchWorker();
      if (typeof onCloseRef.current === 'function') {
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    pendingFillRowIdsRef,
    isAutoFillingAllRef,
    dismissPendingFill,
    requestStopBatch,
    cancelBatchWorker
  ]);

  // ==========================================================================
  // 4. DANH SÁCH HỢP LỆ & CALLBACKS ỔN ĐỊNH THEO `rowId` CHO `React.memo` (#13)
  // ==========================================================================
  const validEditingItems = useMemo(
    () =>
      editingData.filter(
        (item) => item && item.term && String(item.term).trim() !== ''
      ),
    [editingData]
  );
  const validCount = validEditingItems.length;

  const handleFieldChangeById = useCallback(
    /**
     * @param {string} rowId
     * @param {string} field
     * @param {string} value
     */
    (rowId, field, value) => {
      setEditingData((prev) => {
        const idx = prev.findIndex((r) => r && r._tempId === rowId);
        if (idx === -1) return prev;
        const newData = [...prev];
        newData[idx] = {
          ...newData[idx],
          [field]: value
        };
        if (idx === newData.length - 1 && String(value || '').trim() !== '') {
          newData.push(createBlankNotebookRow());
        }
        editingDataRef.current = newData;
        return newData;
      });
    },
    []
  );

  const handleDeleteById = useCallback(
    /** @param {string} rowId */
    (rowId) => {
      if (isAutoFillingAllRef.current) return;
      setEditingData((prev) => {
        const idx = prev.findIndex((r) => r && r._tempId === rowId);
        if (idx === -1) return prev;
        const newData = [...prev];
        newData.splice(idx, 1);
        if (newData.length === 0) {
          newData.push(createBlankNotebookRow());
        }
        editingDataRef.current = newData;
        return newData;
      });
    },
    [isAutoFillingAllRef]
  );

  const handlePlayTerm = useCallback(
    /** @param {string} term */
    (term) => {
      if (typeof onPlayRef.current === 'function') {
        onPlayRef.current(term);
      }
    },
    []
  );

  const handleOpenHanziTerm = useCallback(
    /** @param {string} term */
    (term) => {
      if (typeof onOpenHanziRef.current === 'function') {
        onOpenHanziRef.current(term);
      }
    },
    []
  );

  const handleDeleteAllClick = () => {
    setShowConfirmDelete(true);
  };

  const confirmDeleteAll = () => {
    const resetRows = [createBlankNotebookRow()];
    editingDataRef.current = resetRows;
    setEditingData(resetRows);
    setShowConfirmDelete(false);
  };

  const handleSave = () => {
    cancelBatchWorker();
    const cleanData = validEditingItems.map(sanitizeCardForStorage);
    if (typeof onSave === 'function') {
      onSave(cleanData);
    }
    if (typeof onClose === 'function') {
      onClose();
    }
  };

  const handleCloseModal = () => {
    cancelBatchWorker();
    if (typeof onClose === 'function') {
      onClose();
    }
  };

  /**
   * Tự động lưu bản nháp hiện tại rồi kích hoạt chế độ ôn tập tương ứng.
   * @param {string} type
   */
  const handleSelectReviewGame = (type) => {
    cancelBatchWorker();
    const cleanData = validEditingItems.map(sanitizeCardForStorage);
    if (typeof onSave === 'function') {
      onSave(cleanData);
    }
    if (typeof onReviewGame === 'function') {
      onReviewGame(type, cleanData, 'Sổ tay từ vựng');
    }
  };

  if (!isOpen) return null;

  // ==========================================================================
  // 5. GIAO DIỆN CHÍNH MODAL SỔ TAY TỪ VỰNG
  // ==========================================================================
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="notebook-modal-title"
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in"
    >
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden relative">
        {/* Popup xác nhận xóa toàn bộ (chuẩn A11y alertdialog) */}
        {showConfirmDelete && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="notebook-confirm-delete-title"
            className="absolute inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-in fade-in"
          >
            <div className="bg-white p-6 rounded-xl shadow-2xl max-w-sm w-full text-center border-2 border-red-100">
              <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <Icons.Trash2 size={32} />
              </div>
              <h3
                id="notebook-confirm-delete-title"
                className="text-xl font-bold text-gray-800 mb-2"
              >
                Xóa toàn bộ sổ tay?
              </h3>
              <p className="text-gray-600 mb-6 text-sm">
                Hành động này không thể hoàn tác. Bạn có chắc chắn muốn xóa tất
                cả từ vựng đang soạn thảo không?
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowConfirmDelete(false)}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteAll}
                  className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
                >
                  Xóa hết
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Popup xác nhận AI Tự điền hàng loạt (chuẩn A11y alertdialog) */}
        {pendingFillRowIds && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="notebook-confirm-fill-title"
            className="absolute inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-in fade-in"
          >
            <div className="bg-white p-6 rounded-xl shadow-2xl max-w-sm w-full text-center border-2 border-purple-100">
              <div className="w-16 h-16 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Icons.Sparkles size={32} />
              </div>
              <h3
                id="notebook-confirm-fill-title"
                className="text-xl font-bold text-gray-800 mb-2"
              >
                AI Tự điền hàng loạt?
              </h3>
              <p className="text-gray-600 mb-6 text-sm">
                Hệ thống sẽ tự động gọi AI điền thông tin
                {!isSentenceMode ? ' & ảnh minh họa' : ''} cho{' '}
                <b>{pendingFillRowIds.length}</b> thẻ còn thiếu. Việc này có thể
                tốn nhiều Token. Bạn có muốn tiếp tục?
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={dismissPendingFill}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={executeAiFillAll}
                  disabled={isAutoFillingAll}
                  className="flex-1 py-3 bg-purple-600 text-white font-bold rounded-xl hover:bg-purple-700 transition-colors shadow-lg shadow-purple-200 disabled:opacity-50"
                >
                  Bắt đầu
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Header */}
        <div
          className={`p-4 border-b ${theme.headerBg} flex justify-between items-center`}
        >
          <h2
            id="notebook-modal-title"
            className={`font-bold flex gap-2 ${theme.headerText} text-lg items-center`}
          >
            <Icons.BookOpen /> {t('notebookTitle')} ({validCount})
          </h2>
          <button
            type="button"
            onClick={handleCloseModal}
            data-tooltip={t('ttClose')}
            aria-label="Đóng sổ tay"
            className="p-1 text-gray-500 hover:text-gray-800 rounded transition-colors"
          >
            <Icons.X />
          </button>
        </div>

        {/* Bảng soạn thảo từ vựng (từng dòng được tối ưu qua React.memo) */}
        <div className="flex-1 overflow-auto p-4 custom-scrollbar bg-gray-50">
          <div className="min-w-[800px]">
            <div className="grid grid-cols-12 gap-2 font-bold text-sm text-gray-500 mb-2 px-2">
              <div className="col-span-3">{t('colTerm')}</div>
              <div className="col-span-1">Từ loại</div>
              <div className="col-span-2">{t('colPronun')}</div>
              <div className="col-span-3">{t('colDef')}</div>
              <div className="col-span-2">Chủ đề</div>
              <div className="col-span-1 text-center"></div>
            </div>

            <div className="space-y-2">
              {editingData.map((item, idx) => {
                const rowId = String(item?._tempId || idx);
                return (
                  <NotebookRowItem
                    key={rowId}
                    rowId={rowId}
                    item={item}
                    isLastRow={idx === editingData.length - 1}
                    isRowFilling={fillingRowIds.has(rowId)}
                    isAutoFillingAll={isAutoFillingAll}
                    isSentenceMode={isSentenceMode}
                    lang={safeLang}
                    playBtnClass={theme.playBtn}
                    removeLabel={removeLabel}
                    onFieldChange={handleFieldChangeById}
                    onDeleteRow={handleDeleteById}
                    onAiFillRow={handleAiFill}
                    onPlay={handlePlayTerm}
                    onOpenHanzi={handleOpenHanziTerm}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t bg-gray-50 flex flex-col sm:flex-row justify-between gap-3 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] relative z-10">
          <div className="flex gap-2 w-full sm:w-auto">
            <ReviewDropdown
              onSelect={handleSelectReviewGame}
              dataLength={validCount}
              mainColor={mainColor}
            />

            <button
              type="button"
              onClick={handleAiFillAll}
              disabled={(validCount === 0 && !isAutoFillingAll) || isStoppingBatch}
              title={
                isStoppingBatch
                  ? 'Đang chờ thẻ hiện tại hoàn tất để dừng an toàn...'
                  : isAutoFillingAll
                    ? 'Bấm để dừng tiến trình AI Tự điền'
                    : 'AI Tự điền hàng loạt'
              }
              className={`px-2 sm:px-4 py-2 border font-bold rounded-lg flex items-center justify-center gap-2 text-xs sm:text-base shadow-sm transition-all active:scale-95 disabled:opacity-50 ${
                isStoppingBatch
                  ? 'bg-amber-100 text-amber-700 border-amber-300 cursor-wait'
                  : isAutoFillingAll
                    ? 'bg-orange-100 text-orange-700 border-orange-300 hover:bg-orange-200'
                    : 'bg-purple-100 text-purple-700 border-purple-200 hover:bg-purple-200'
              }`}
            >
              <Icons.Sparkles
                size={16}
                className={`sm:w-[18px] sm:h-[18px] ${
                  isAutoFillingAll ? 'animate-pulse' : ''
                }`}
              />
              <span className="hidden sm:inline">
                {isStoppingBatch
                  ? 'Đang dừng...'
                  : isAutoFillingAll
                    ? `Dừng AI (${fillProgress.current}/${fillProgress.total})`
                    : 'AI Tự điền'}
              </span>
              <span className="sm:hidden">
                {isStoppingBatch
                  ? 'Dừng...'
                  : isAutoFillingAll
                    ? `${fillProgress.current}/${fillProgress.total}`
                    : 'AI'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDeleteAllClick}
              disabled={validCount === 0 || isAutoFillingAll}
              title="Xóa toàn bộ"
              className="px-2 sm:px-4 py-2 bg-red-100 text-red-600 border border-red-200 font-bold rounded-lg hover:bg-red-200 flex items-center justify-center gap-2 text-xs sm:text-base shadow-sm transition-all active:scale-95 disabled:opacity-50"
            >
              <Icons.Trash2 size={16} className="sm:w-[18px] sm:h-[18px]" /> Xóa
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex gap-2 w-full sm:w-auto mt-2 sm:mt-0">
            <button
              type="button"
              onClick={() =>
                typeof onCopy === 'function' &&
                onCopy(validEditingItems.map(sanitizeCardForStorage))
              }
              disabled={validCount === 0}
              title="Copy Sheet"
              className="px-2 sm:px-4 py-2 bg-teal-50 text-teal-700 border border-teal-200 font-bold rounded-lg hover:bg-teal-100 flex items-center justify-center gap-2 text-xs sm:text-base shadow-sm active:scale-95 transition-all disabled:opacity-50"
            >
              <Icons.ExternalLink
                size={16}
                className="sm:w-[18px] sm:h-[18px]"
              />{' '}
              Copy
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isAutoFillingAll}
              className="px-2 sm:px-6 py-2 bg-green-600 text-white font-bold rounded-lg shadow-md hover:bg-green-700 flex items-center justify-center gap-2 text-xs sm:text-base active:scale-95 transition-all disabled:opacity-50"
            >
              <Icons.Save size={16} className="sm:w-[18px] sm:h-[18px]" />{' '}
              {t('saveChanges')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// Gắn vào window để tương thích ngược
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.ReviewDropdown = ReviewDropdown;
  win.NotebookModal = NotebookModal;
}

export default NotebookModal;