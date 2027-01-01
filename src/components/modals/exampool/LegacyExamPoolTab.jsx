// ============================================================================
// FILE: src/components/modals/exampool/LegacyExamPoolTab.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals/ExamPool) — Phương án 2 (Giải phẫu Modal)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:20 (GMT+7)
// NHIỆM VỤ: Giao diện Tab 2 (`Kho Khảo thí Cũ & Tỉ lệ Lai`) tách từ
//           `ExamPoolManagerModal.jsx` (0 export default thừa -> Knip = 0):
//           1. Dashboard thống kê tổng số câu & phân bổ cấp độ `fc_exam_pool`.
//           2. Thanh trượt điều chỉnh tỉ lệ lai `hybridRatio` (AI vs Kho Offline)
//              cho Phòng thi Khảo thí.
//           3. Dải 4 thao tác luồng dữ liệu Kho cũ: `Thu mua từ Game`,
//              `Nhập Excel Kho`, `Xuất Excel Kho` và `Reset Kho cũ` xác nhận
//              2 nhịp tại chỗ (3.5s, không dùng `window.confirm`).
//           4. Ngăn Xem trước nội dung Kho cũ giới hạn `PAGE_SIZE` (50 mục/nhóm)
//              và tự thu gọn khi Modal đóng.
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { SafeIcon } from '../../common/Icons';
import { PAGE_SIZE } from './examPoolModalUtils';

/**
 * Tab 2: Quản trị Kho Khảo thí Cũ (`fc_exam_pool`) & Cấu hình Tỉ lệ Lai Phòng thi.
 * @param {{
 *   isOpen?: boolean,
 *   theme: import('./examPoolModalUtils').ExamPoolTheme,
 *   examPool: Record<string, any>,
 *   legacyStats: { total: number, byLevel: Record<string, number> },
 *   hybridRatio: number,
 *   confirmKey: string | null,
 *   runTwoStepConfirm: (actionId: string, onConfirmed: () => void) => void,
 *   onRatioChange?: (newRatio: number | string) => void,
 *   onImportFromMiniGame?: (file: File) => void,
 *   onImportFromExcel?: (file: File) => void,
 *   onExportExamPoolToExcel?: () => void,
 *   onClearPool?: () => void
 * }} props
 */
export const LegacyExamPoolTab = ({
  isOpen = true,
  theme,
  examPool,
  legacyStats,
  hybridRatio,
  confirmKey,
  runTwoStepConfirm,
  onRatioChange,
  onImportFromMiniGame,
  onImportFromExcel,
  onExportExamPoolToExcel,
  onClearPool
}) => {
  const [showLegacyPreview, setShowLegacyPreview] = useState(false);

  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const miniGameInputRef = useRef(null);
  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const legacyExcelInputRef = useRef(null);

  // Thu gọn ngăn xem trước khi đóng Modal
  useEffect(() => {
    if (!isOpen) {
      setShowLegacyPreview(false);
    }
  }, [isOpen]);

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onMiniGameFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file && typeof onImportFromMiniGame === 'function') {
      onImportFromMiniGame(file);
    }
    if (miniGameInputRef.current) miniGameInputRef.current.value = '';
  };

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onLegacyExcelChange = (e) => {
    const file = e.target.files?.[0];
    if (file && typeof onImportFromExcel === 'function') {
      onImportFromExcel(file);
    }
    if (legacyExcelInputRef.current) legacyExcelInputRef.current.value = '';
  };

  const safePool = examPool && typeof examPool === 'object' ? examPool : {};
  const safeTotal = Number(legacyStats?.total) || 0;
  const safeByLevel =
    legacyStats?.byLevel && typeof legacyStats.byLevel === 'object' ? legacyStats.byLevel : {};
  const safeRatio = Number.isFinite(Number(hybridRatio)) ? Number(hybridRatio) : 70;
  const clearLegacyConfirmId = 'clear_legacy_pool';

  return (
    <>
      {/* 1. Dashboard thống kê Kho Khảo thí cũ */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          className={`md:col-span-1 bg-gradient-to-br rounded-2xl p-5 text-white shadow-md relative overflow-hidden flex flex-col items-center justify-center ${theme.heroGrad}`}
        >
          <SafeIcon
            name="Layers"
            size={64}
            className="absolute -right-4 -bottom-4 opacity-10"
          />
          <span className="text-xs font-bold uppercase tracking-wider opacity-80 mb-1">
            Tổng Số Câu Cũ
          </span>
          <span className="text-5xl font-black tracking-tight">{safeTotal}</span>
        </div>

        <div className="md:col-span-2 bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col justify-center">
          <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 border-b pb-2">
            Phân bổ theo Cấp độ
          </span>
          {Object.keys(safeByLevel).length === 0 ? (
            <div className="text-sm text-gray-400 italic text-center py-2">
              Kho Khảo thí cũ đang trống.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {Object.entries(safeByLevel).map(([lvl, count]) => (
                <div
                  key={lvl}
                  className={`px-3 py-1.5 border rounded-lg flex items-center gap-2 ${theme.badgeSoft}`}
                >
                  <span className={`text-[10px] font-bold uppercase ${theme.badgeText}`}>
                    {lvl.replace('level_', '').replace(/_/g, ' ')}
                  </span>
                  <span className="text-sm font-black text-gray-700 bg-white px-2 rounded shadow-sm">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. Thanh trượt cấu hình Tỉ lệ Lai (Phòng thi Khảo thí) */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-3">
          <div className="flex items-center gap-2">
            <SafeIcon name="Settings" size={18} className={theme.badgeText} />
            <h4 className="font-bold text-gray-800 text-base">
              Cấu hình Thuật toán Lai (Phòng thi)
            </h4>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-black shadow-sm ${theme.ratioPill}`}
          >
            AI: {safeRatio}% / Kho: {100 - safeRatio}%
          </span>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Điều chỉnh tỉ lệ bốc câu hỏi giữa Kho Dữ liệu Offline và Máy chủ AI trong bài thi Khảo
          thí.
        </p>
        <div className="w-full px-1">
          <input
            type="range"
            min="0"
            max="100"
            step="10"
            value={safeRatio}
            onChange={(e) => onRatioChange && onRatioChange(e.target.value)}
            aria-label="Tỉ lệ AI và Kho Offline trong Phòng thi"
            className={`w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer ${theme.sliderAccent}`}
          />
          <div className="flex justify-between mt-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            <span>0% Offline</span>
            <span className="text-blue-500">50% Cân bằng</span>
            <span className="text-purple-500">100% AI</span>
          </div>
        </div>
      </div>

      {/* 3. Quản lý Luồng Dữ liệu Kho Cũ */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
        <h4 className="font-bold text-gray-800 text-base mb-3 flex items-center gap-2">
          <SafeIcon name="RefreshCw" size={18} className="text-green-500" /> Quản lý Luồng Dữ liệu
          Kho Cũ
        </h4>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <input
              type="file"
              ref={miniGameInputRef}
              onChange={onMiniGameFileChange}
              accept=".xlsx, .xls, .csv"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (miniGameInputRef.current) {
                  miniGameInputRef.current.value = '';
                  miniGameInputRef.current.click();
                }
              }}
              className="w-full h-full py-3 px-2 bg-green-50 text-green-700 border border-green-200 rounded-xl hover:bg-green-100 transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm active:scale-95"
            >
              <SafeIcon name="Upload" size={20} /> Thu mua từ Game
            </button>
          </div>

          <div>
            <input
              type="file"
              ref={legacyExcelInputRef}
              onChange={onLegacyExcelChange}
              accept=".xlsx, .xls, .csv"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (legacyExcelInputRef.current) {
                  legacyExcelInputRef.current.value = '';
                  legacyExcelInputRef.current.click();
                }
              }}
              className="w-full h-full py-3 px-2 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl hover:bg-indigo-100 transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm active:scale-95"
            >
              <SafeIcon name="Database" size={20} /> Nhập Excel Kho
            </button>
          </div>

          <button
            type="button"
            onClick={() => onExportExamPoolToExcel && onExportExamPoolToExcel()}
            disabled={safeTotal === 0}
            className="w-full py-3 px-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-xl hover:bg-blue-100 transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm disabled:opacity-40 active:scale-95"
          >
            <SafeIcon name="Download" size={20} /> Xuất Excel Kho
          </button>

          <button
            type="button"
            disabled={safeTotal === 0}
            onClick={() =>
              runTwoStepConfirm(clearLegacyConfirmId, () => {
                if (typeof onClearPool === 'function') onClearPool();
              })
            }
            className={`w-full py-3 px-2 border rounded-xl transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm disabled:opacity-40 active:scale-95 ${
              confirmKey === clearLegacyConfirmId
                ? 'bg-red-600 text-white border-red-700 animate-pulse'
                : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
            }`}
          >
            <SafeIcon name="Trash2" size={20} />
            {confirmKey === clearLegacyConfirmId ? 'Bấm lại để Reset!' : 'Reset Kho cũ'}
          </button>
        </div>
      </div>

      {/* 4. Xem trước nội dung Kho cũ (giới hạn 50 mục/cấp độ) */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLegacyPreview((v) => !v)}
          className="w-full p-4 flex justify-between items-center hover:bg-gray-50 transition-colors"
        >
          <span className="font-bold text-sm text-gray-800 flex items-center gap-2">
            <SafeIcon name="Eye" size={18} className="text-gray-400" /> Xem trước nội dung Kho cũ
          </span>
          <SafeIcon
            name="ChevronDown"
            size={18}
            className={`text-gray-400 transition-transform ${
              showLegacyPreview ? 'rotate-180' : ''
            }`}
          />
        </button>
        {showLegacyPreview && (
          <div className="p-4 border-t border-gray-100 bg-gray-50/50 max-h-[260px] overflow-y-auto custom-scrollbar space-y-3">
            {safeTotal === 0 ? (
              <div className="text-center text-xs text-gray-400 py-3 italic">
                Kho hiện tại đang trống rỗng.
              </div>
            ) : (
              Object.keys(safePool).map((langKey) =>
                Object.keys(safePool[langKey] || {}).map((lvlKey) => {
                  const lvlData = safePool[langKey][lvlKey] || {};
                  /** @type {any[]} */
                  let flatItems = [];
                  Object.values(lvlData).forEach((topicObj) => {
                    if (!topicObj || typeof topicObj !== 'object') return;
                    Object.values(topicObj).forEach((typeArr) => {
                      if (Array.isArray(typeArr)) flatItems = flatItems.concat(typeArr);
                    });
                  });
                  return (
                    <div
                      key={`${langKey}-${lvlKey}`}
                      className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm"
                    >
                      <div
                        className={`text-xs font-black uppercase tracking-wider border-b pb-1.5 mb-2 ${theme.badgeText}`}
                      >
                        [{langKey.toUpperCase()}]{' '}
                        {lvlKey.replace('level_', '').replace(/_/g, ' ')} ({flatItems.length} câu)
                      </div>
                      <div className="space-y-1.5 max-h-[140px] overflow-y-auto custom-scrollbar pr-1">
                        {flatItems.slice(0, PAGE_SIZE).map((item, idx) => {
                          const c = item?.content || {};
                          const qText =
                            c.term ||
                            c.displaySentence ||
                            c.wrongSentence ||
                            (Array.isArray(c.words) ? c.words.join(' • ') : '') ||
                            c.audioScript ||
                            c.passage ||
                            'Chưa rõ';
                          const aText =
                            c.definition ||
                            c.targetWord ||
                            c.correction ||
                            c.oddWord ||
                            c.correctAnswer ||
                            (c.passage && !c.term ? 'Đoạn văn gốc' : '');
                          return (
                            <div
                              key={item.id || idx}
                              className="text-[11px] bg-gray-50 p-2 rounded border border-gray-100"
                            >
                              <div className="font-bold text-gray-700 line-clamp-1">{qText}</div>
                              {aText && (
                                <div className="text-green-600 font-medium line-clamp-1">
                                  ➔ {aText}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )
            )}
          </div>
        )}
      </div>
    </>
  );
};