// ============================================================================
// FILE: src/components/modals/ExamPoolManagerModal.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals — Vỏ Facade) — Phương án 2 (Giải phẫu Modal)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:25 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (< 250 dòng, đóng dứt điểm nợ 1.285 dòng) điều phối
//           Trung tâm Quản trị Ngân hàng Đề thi 2 Tab mà 0 sửa `App.jsx`:
//           1. Lắp ráp 3 mô-đun con Cycle-free DAG trong `./exampool/*`:
//              - `examPoolModalUtils.js` (Hằng số, bảng màu tĩnh JIT-safe, thống kê)
//              - `StandardQuestionBanksTab.jsx` (Tab 1: 6 Kho Đề Chuẩn, Xuất Thẻ
//                Flashcard 12 Cột chuẩn Master File 9 Tabs & Sổ Đen Blacklist)
//              - `LegacyExamPoolTab.jsx` (Tab 2: Kho Khảo thí Cũ & Tỉ lệ Lai)
//           2. Quản lý vòng đời Modal tập trung: Hydrate 6 Kho + 2 Sổ Tay khi mở,
//              phản ứng tức thì theo `bankRevision`, cơ chế xác nhận 2 nhịp tại
//              chỗ (3.5s, không dùng `window.confirm`) và phím `Escape` có khiên
//              IME `!e.isComposing`.
//           3. Bảo toàn 100% hợp đồng Props (`isOpen`, `onClose`, `mainColor`,
//              `examPoolData`) & Exports (`ExamPoolManagerModal`, `default`).
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { SafeIcon } from '../common/Icons';
import {
  CONFIRM_TIMEOUT_MS,
  getExamPoolTheme,
  computeLegacyStats
} from './exampool/examPoolModalUtils';
import { StandardQuestionBanksTab } from './exampool/StandardQuestionBanksTab';
import { LegacyExamPoolTab } from './exampool/LegacyExamPoolTab';

/**
 * Vỏ Facade Trung tâm Quản trị Ngân hàng Đề thi (`6 Kho Đề Chuẩn` & `Kho Khảo thí Cũ`).
 * @param {{
 *   isOpen?: boolean,
 *   onClose?: () => void,
 *   mainColor?: string,
 *   examPoolData?: Record<string, any>
 * }} props
 */
export const ExamPoolManagerModal = ({
  isOpen,
  onClose,
  mainColor = 'blue',
  examPoolData
}) => {
  const theme = getExamPoolTheme(mainColor);

  // Rã API từ `useExamPoolLogic (Ver 2.0)` với fallback an toàn (Zero Breaking Changes)
  const {
    examPool = {},
    hybridRatio = 70,
    isPoolLoading = false,
    handleRatioChange,
    handleClearPool,
    handleImportFromMiniGame,
    handleExportExamPoolToExcel,
    handleImportFromExcel,
    bankRevision = 0,
    refreshQuestionBanks,
    getBankMatrix,
    getBankItems,
    getBlacklistEntries,
    handleDownloadBankTemplate,
    handleExportStandardBank,
    handleExportBankAsFlashcards12Cols,
    handleImportBankFile,
    handleImportBankUrl,
    handleRemoveBankItem,
    handleClearStandardBank,
    handleRestoreBlacklistHash,
    handleClearBlacklist,
    handleMigrateLegacyPool
  } = examPoolData || {};

  // State điều hướng 2 Tab & ngữ cảnh ngôn ngữ / loại kho đang quản trị
  const [activeTab, setActiveTab] = useState(/** @type {'standard' | 'legacy'} */ ('standard'));
  const [selectedLang, setSelectedLang] = useState(
    /** @type {'en' | 'zh'} */ (mainColor === 'red' ? 'zh' : 'en')
  );
  const [selectedBankType, setSelectedBankType] = useState(
    /** @type {'vocab' | 'sentence' | 'cocoon'} */ ('sentence')
  );

  // State xác nhận 2 nhịp tại chỗ (3.5s tự hủy nếu không bấm nhịp 2)
  const [confirmKey, setConfirmKey] = useState(/** @type {string | null} */ (null));
  /** @type {import('react').MutableRefObject<ReturnType<typeof setTimeout> | null>} */
  const confirmTimerRef = useRef(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const clearConfirmState = useCallback(() => {
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmKey(null);
  }, []);

  // Đồng bộ ngôn ngữ mặc định & Hydrate 6 Kho Đề + 2 Sổ Tay mỗi khi mở Modal
  useEffect(() => {
    if (!isOpen) {
      clearConfirmState();
      return;
    }
    setSelectedLang(mainColor === 'red' ? 'zh' : 'en');
    if (typeof refreshQuestionBanks === 'function') {
      refreshQuestionBanks();
    }
  }, [isOpen, mainColor, refreshQuestionBanks, clearConfirmState]);

  // Phím tắt Escape đóng Modal có khiên IME `!e.isComposing`
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        clearConfirmState();
        if (typeof onCloseRef.current === 'function') onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, clearConfirmState]);

  // Dọn sạch timer xác nhận khi unmount
  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, []);

  /**
   * Cơ chế xác nhận 2 nhịp tại chỗ (không dùng `window.confirm`).
   * @param {string} actionId
   * @param {() => void} onConfirmed
   */
  const runTwoStepConfirm = useCallback(
    (actionId, onConfirmed) => {
      if (confirmKey === actionId) {
        clearConfirmState();
        onConfirmed();
        return;
      }
      setConfirmKey(actionId);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => {
        setConfirmKey(null);
        confirmTimerRef.current = null;
      }, CONFIRM_TIMEOUT_MS);
    },
    [confirmKey, clearConfirmState]
  );

  // Dữ liệu thống kê 6 Kho Đề, danh sách bản ghi & Sổ Đen (đồng bộ theo `bankRevision`)
  const matrixData = useMemo(() => {
    void bankRevision;
    if (typeof getBankMatrix === 'function') {
      return getBankMatrix(selectedLang);
    }
    return {
      lang: selectedLang,
      total: 0,
      byType: { vocab: 0, sentence: 0, cocoon: 0 },
      bySource: {},
      matrix: []
    };
  }, [getBankMatrix, selectedLang, bankRevision]);

  const rawBankItems = useMemo(() => {
    void bankRevision;
    if (typeof getBankItems === 'function') {
      const list = getBankItems(selectedLang, selectedBankType);
      return Array.isArray(list) ? list : [];
    }
    return [];
  }, [getBankItems, selectedLang, selectedBankType, bankRevision]);

  const blacklistEntries = useMemo(() => {
    void bankRevision;
    if (typeof getBlacklistEntries === 'function') {
      const list = getBlacklistEntries(selectedLang);
      return Array.isArray(list) ? list : [];
    }
    return [];
  }, [getBlacklistEntries, selectedLang, bankRevision]);

  const legacyStats = useMemo(() => computeLegacyStats(examPool), [examPool]);

  const handleCloseModal = () => {
    clearConfirmState();
    if (typeof onClose === 'function') onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-pool-modal-title"
      onClick={handleCloseModal}
      className="fixed inset-0 z-[250] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl flex flex-col overflow-hidden max-h-[92vh] border border-gray-200 relative"
      >
        {/* Lớp Loading toàn modal */}
        {isPoolLoading && (
          <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center animate-in fade-in">
            <div
              className={`w-14 h-14 border-4 rounded-full animate-spin mb-3 ${theme.spinnerRing}`}
            />
            <p className={`font-bold animate-pulse text-base ${theme.spinnerText}`}>
              Đang xử lý dữ liệu Kho Đề...
            </p>
          </div>
        )}

        {/* Header */}
        <div
          className={`p-3.5 sm:p-4 border-b flex justify-between items-center shrink-0 shadow-sm ${theme.headerBg}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shadow-inner shrink-0 ${theme.iconBox}`}
            >
              <SafeIcon name="Database" size={20} />
            </div>
            <div className="min-w-0">
              <h3
                id="exam-pool-modal-title"
                className={`font-bold text-base sm:text-lg leading-tight uppercase tracking-wide truncate ${theme.titleText}`}
              >
                Trung Tâm Ngân Hàng Đề Thi
              </h3>
              <p className="text-[11px] font-semibold text-gray-500 truncate">
                6 Kho Đề Chuẩn (EN/ZH) · Xuất Thẻ 12 Cột · Sổ Đen · Khảo thí
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Đóng"
            className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-colors active:scale-95 shrink-0"
            title="Đóng"
          >
            <SafeIcon name="X" size={22} />
          </button>
        </div>

        {/* Thanh chuyển 2 Tab chính */}
        <div
          role="tablist"
          aria-label="Chọn khu vực quản trị Kho Đề"
          className="grid grid-cols-2 gap-1.5 p-2 bg-gray-100/80 border-b border-gray-200 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'standard'}
            onClick={() => setActiveTab('standard')}
            className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border transition-all ${
              activeTab === 'standard'
                ? theme.activeTab
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-white/60'
            }`}
          >
            <SafeIcon name="Layers" size={15} /> 6 Kho Đề Chuẩn ({matrixData.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'legacy'}
            onClick={() => setActiveTab('legacy')}
            className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border transition-all ${
              activeTab === 'legacy'
                ? theme.activeTab
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-white/60'
            }`}
          >
            <SafeIcon name="Settings" size={15} /> Kho Khảo thí Cũ ({legacyStats.total})
          </button>
        </div>

        {/* Nội dung chính điều phối 2 Tab con */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 bg-gray-50/50 space-y-4">
          {activeTab === 'standard' ? (
            <StandardQuestionBanksTab
              selectedLang={selectedLang}
              onChangeLang={setSelectedLang}
              selectedBankType={selectedBankType}
              onChangeBankType={setSelectedBankType}
              matrixData={matrixData}
              rawBankItems={rawBankItems}
              blacklistEntries={blacklistEntries}
              legacyTotal={legacyStats.total}
              confirmKey={confirmKey}
              runTwoStepConfirm={runTwoStepConfirm}
              onDownloadBankTemplate={handleDownloadBankTemplate}
              onExportStandardBank={handleExportStandardBank}
              onExportBankAsFlashcards12Cols={handleExportBankAsFlashcards12Cols}
              onImportBankFile={handleImportBankFile}
              onImportBankUrl={handleImportBankUrl}
              onRemoveBankItem={handleRemoveBankItem}
              onClearStandardBank={handleClearStandardBank}
              onRestoreBlacklistHash={handleRestoreBlacklistHash}
              onClearBlacklist={handleClearBlacklist}
              onMigrateLegacyPool={handleMigrateLegacyPool}
            />
          ) : (
            <LegacyExamPoolTab
              isOpen={isOpen}
              theme={theme}
              examPool={examPool}
              legacyStats={legacyStats}
              hybridRatio={hybridRatio}
              confirmKey={confirmKey}
              runTwoStepConfirm={runTwoStepConfirm}
              onRatioChange={handleRatioChange}
              onImportFromMiniGame={handleImportFromMiniGame}
              onImportFromExcel={handleImportFromExcel}
              onExportExamPoolToExcel={handleExportExamPoolToExcel}
              onClearPool={handleClearPool}
            />
          )}
        </div>
      </div>
    </div>
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).ExamPoolManagerModal = ExamPoolManagerModal;
}

export default ExamPoolManagerModal;