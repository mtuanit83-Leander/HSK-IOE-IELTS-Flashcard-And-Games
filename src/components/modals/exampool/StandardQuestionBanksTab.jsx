// ============================================================================
// FILE: src/components/modals/exampool/StandardQuestionBanksTab.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals/ExamPool) — Phương án 2 (Giải phẫu Modal)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:15 (GMT+7)
// NHIỆM VỤ: Giao diện Tab 1 (`6 Kho Đề Chuẩn & Sổ Đen Blacklist`) tách từ
//           `ExamPoolManagerModal.jsx` (0 export default thừa -> Knip = 0):
//           1. Chuyển nhanh `EN` / `ZH`, nút Di cư 1-chạm từ Kho Khảo thí cũ
//              và 3 thẻ kho (`vocab` / `sentence` / `cocoon`).
//           2. Dải thao tác Excel/Link/Làm rỗng 2 nhịp + nút mới Phương án 2:
//              `Xuất Thẻ Từ / Thẻ Câu (12 cột)` chuẩn Master File 9 Tabs (chỉ
//              hiển thị cho `vocab` và `sentence`, tự ẩn ở `cocoon`).
//           3. Ma trận 9 Cấp × 3 Bậc (Low/Mid/High), bộ lọc + tìm kiếm + phân
//              trang 50 mục (`Xem thêm +50`) có nút `Xóa` / `Xóa & Cấm`, và
//              khu vực quản trị Sổ Đen Blacklist (`Khôi phục` & `Xóa sạch`).
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { SafeIcon } from '../../common/Icons';
import {
  PAGE_SIZE,
  BANK_TYPE_CARDS,
  TIER_PILL_CLASSES,
  SOURCE_LABELS,
  getStandardItemPreview,
  formatShortTime
} from './examPoolModalUtils';

/**
 * Tab 1: Quản trị 6 Kho Đề Chuẩn (`EN`/`ZH` × `vocab`/`sentence`/`cocoon`) & Sổ Đen.
 * @param {{
 *   selectedLang: 'en' | 'zh',
 *   onChangeLang: (lang: 'en' | 'zh') => void,
 *   selectedBankType: 'vocab' | 'sentence' | 'cocoon',
 *   onChangeBankType: (bankType: 'vocab' | 'sentence' | 'cocoon') => void,
 *   matrixData: {
 *     lang: string,
 *     total: number,
 *     byType: Record<string, number>,
 *     bySource?: Record<string, number>,
 *     matrix: Array<Record<string, any>>
 *   },
 *   rawBankItems: Array<Record<string, any>>,
 *   blacklistEntries: Array<{ exactHash: string, ts: number, reason: string }>,
 *   legacyTotal: number,
 *   confirmKey: string | null,
 *   runTwoStepConfirm: (actionId: string, onConfirmed: () => void) => void,
 *   onDownloadBankTemplate?: (lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon') => void,
 *   onExportStandardBank?: (lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon') => Promise<any> | void,
 *   onExportBankAsFlashcards12Cols?: (lang: 'en' | 'zh', bankType: 'vocab' | 'sentence') => Promise<any> | void,
 *   onImportBankFile?: (file: File, lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon') => Promise<any> | void,
 *   onImportBankUrl?: (url: string, lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon') => Promise<any> | void,
 *   onRemoveBankItem?: (lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon', itemId: string, withBlacklist: boolean) => any,
 *   onClearStandardBank?: (lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon') => any,
 *   onRestoreBlacklistHash?: (lang: 'en' | 'zh', exactHash: string) => any,
 *   onClearBlacklist?: (lang: 'en' | 'zh') => any,
 *   onMigrateLegacyPool?: () => Promise<any> | void
 * }} props
 */
export const StandardQuestionBanksTab = ({
  selectedLang,
  onChangeLang,
  selectedBankType,
  onChangeBankType,
  matrixData,
  rawBankItems,
  blacklistEntries,
  legacyTotal,
  confirmKey,
  runTwoStepConfirm,
  onDownloadBankTemplate,
  onExportStandardBank,
  onExportBankAsFlashcards12Cols,
  onImportBankFile,
  onImportBankUrl,
  onRemoveBankItem,
  onClearStandardBank,
  onRestoreBlacklistHash,
  onClearBlacklist,
  onMigrateLegacyPool
}) => {
  const [filterLevel, setFilterLevel] = useState('all');
  const [filterTier, setFilterTier] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [showMatrix, setShowMatrix] = useState(true);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState('');

  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const bankFileInputRef = useRef(null);

  // Đặt lại bộ lọc cấp độ khi đổi ngôn ngữ học EN / ZH
  useEffect(() => {
    setFilterLevel('all');
  }, [selectedLang]);

  // Đặt lại phân trang về 50 mục khi đổi kho hoặc tiêu chí lọc
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [selectedLang, selectedBankType, filterLevel, filterTier, searchQuery]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (Array.isArray(rawBankItems) ? rawBankItems : []).filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (filterLevel !== 'all' && item.level !== filterLevel) return false;
      if (filterTier !== 'all' && item.contentTier !== filterTier) return false;
      if (q) {
        const preview = getStandardItemPreview(item, selectedBankType);
        if (!preview.searchBlob.includes(q)) return false;
      }
      return true;
    });
  }, [rawBankItems, filterLevel, filterTier, searchQuery, selectedBankType]);

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onStandardBankFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (file && typeof onImportBankFile === 'function') {
      await onImportBankFile(file, selectedLang, selectedBankType);
    }
    if (bankFileInputRef.current) bankFileInputRef.current.value = '';
  };

  const onSubmitRemoteUrl = async () => {
    const clean = remoteUrl.trim();
    if (!clean || typeof onImportBankUrl !== 'function') return;
    const res = await onImportBankUrl(clean, selectedLang, selectedBankType);
    if (res) {
      setRemoteUrl('');
      setShowLinkInput(false);
    }
  };

  const displayedItems = filteredItems.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredItems.length - displayedItems.length);
  const activeBankCount = matrixData?.byType?.[selectedBankType] || 0;
  const canExportFlashcards12Cols =
    selectedBankType === 'vocab' || selectedBankType === 'sentence';
  const clearBankConfirmId = `clear_bank_${selectedLang}_${selectedBankType}`;
  const clearBlacklistConfirmId = `clear_bl_${selectedLang}`;

  return (
    <>
      {/* 1. Thanh chọn ngôn ngữ EN / ZH & Nút Di cư 1-chạm từ Kho Khảo thí cũ */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-gray-200 shadow-sm">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeLang('en')}
            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-all ${
              selectedLang === 'en'
                ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
            }`}
          >
            EN · Tiếng Anh
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('zh')}
            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-all ${
              selectedLang === 'zh'
                ? 'bg-red-600 text-white border-red-600 shadow-sm'
                : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
            }`}
          >
            ZH · Tiếng Trung
          </button>
        </div>

        {legacyTotal > 0 && typeof onMigrateLegacyPool === 'function' && (
          <button
            type="button"
            onClick={() => onMigrateLegacyPool()}
            className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
            title="Chuyển toàn bộ câu hợp lệ từ Kho Khảo thí cũ sang 6 Kho Đề mới (không trùng lặp)"
          >
            <SafeIcon name="Sparkles" size={14} /> Di cư Kho cũ (+{legacyTotal})
          </button>
        )}
      </div>

      {/* 2. Ba Thẻ chọn Kho: Vocab / Sentence / Cocoon */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {BANK_TYPE_CARDS.map((card) => {
          const isSelected = selectedBankType === card.id;
          const count = matrixData?.byType?.[card.id] || 0;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onChangeBankType(card.id)}
              className={`p-3 rounded-xl border text-left transition-all ${
                isSelected
                  ? card.activeClass
                  : 'bg-white border-gray-200 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-gray-800">{card.label}</span>
                <span className={`text-lg font-black ${card.countClass}`}>{count}</span>
              </div>
              <p className="text-[10px] text-gray-500 mt-0.5 truncate">{card.shortSub}</p>
            </button>
          );
        })}
      </div>

      {/* 3. Dải thao tác Kho Đề (5 nút chuẩn + Xuất Thẻ Flashcard 12 Cột cho Vocab/Sentence) */}
      <div className="bg-white p-3.5 rounded-xl border border-gray-200 shadow-sm space-y-2.5">
        <input
          ref={bankFileInputRef}
          type="file"
          accept=".xlsx, .xls, .csv, .json"
          onChange={onStandardBankFileChange}
          className="hidden"
        />
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() =>
              onDownloadBankTemplate && onDownloadBankTemplate(selectedLang, selectedBankType)
            }
            className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <SafeIcon name="Download" size={14} /> Tải Mẫu
          </button>
          <button
            type="button"
            onClick={() => {
              if (bankFileInputRef.current) {
                bankFileInputRef.current.value = '';
                bankFileInputRef.current.click();
              }
            }}
            className="py-2 px-2.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <SafeIcon name="Upload" size={14} /> Nhập File
          </button>
          <button
            type="button"
            disabled={activeBankCount === 0}
            onClick={() =>
              onExportStandardBank && onExportStandardBank(selectedLang, selectedBankType)
            }
            className="py-2 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <SafeIcon name="Download" size={14} /> Xuất Excel
          </button>
          <button
            type="button"
            onClick={() => setShowLinkInput((v) => !v)}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
              showLinkInput
                ? 'bg-sky-100 text-sky-800 border-sky-300'
                : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
            }`}
          >
            <SafeIcon name="Link" size={14} /> Nhập Link
          </button>
          <button
            type="button"
            disabled={activeBankCount === 0}
            onClick={() =>
              runTwoStepConfirm(clearBankConfirmId, () => {
                if (typeof onClearStandardBank === 'function') {
                  onClearStandardBank(selectedLang, selectedBankType);
                }
              })
            }
            className={`col-span-2 sm:col-span-1 py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              confirmKey === clearBankConfirmId
                ? 'bg-red-600 text-white border-red-700 animate-pulse'
                : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
            }`}
          >
            <SafeIcon name="Trash2" size={14} />
            {confirmKey === clearBankConfirmId ? 'Bấm lại để xóa!' : 'Làm rỗng'}
          </button>
        </div>

        {/* Nút Xuất Thẻ Flashcard 12 Cột (Chuẩn Master File 9 Tabs — chỉ hiện ở Vocab/Sentence) */}
        {canExportFlashcards12Cols && typeof onExportBankAsFlashcards12Cols === 'function' && (
          <div className="pt-2 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] text-gray-500 leading-tight">
              Xuất sạch sang chuẩn{' '}
              <strong className="text-gray-700">Master File Thẻ 12 cột (9 Tabs)</strong> để nạp
              trực tiếp vào Flashcard 3D (đã lọc Sổ Đen &amp; khử trùng NFC).
            </span>
            <button
              type="button"
              disabled={activeBankCount === 0}
              onClick={() => onExportBankAsFlashcards12Cols(selectedLang, selectedBankType)}
              className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title="Xuất sang file Excel 12 cột chuẩn Master File Flashcard 3D"
            >
              <SafeIcon name="BookOpen" size={14} />
              {selectedBankType === 'vocab'
                ? 'Xuất Thẻ Từ (12 cột)'
                : 'Xuất Thẻ Câu (12 cột)'}
            </button>
          </div>
        )}

        {/* Ngăn nhập trực tiếp từ Link Google Sheets / Drive / GitHub */}
        {showLinkInput && (
          <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-gray-100">
            <input
              type="text"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder="Dán link Google Sheets / Drive / GitHub Raw / .json..."
              className="flex-1 p-2 border border-gray-300 rounded-lg text-xs font-mono bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-sky-200"
            />
            <button
              type="button"
              disabled={!remoteUrl.trim()}
              onClick={onSubmitRemoteUrl}
              className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 shrink-0"
            >
              <SafeIcon name="RefreshCw" size={14} /> Tải &amp; Gộp ngay
            </button>
          </div>
        )}
      </div>

      {/* 4. Ma trận 9 Cấp × 3 Bậc (Low / Middle / High) */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowMatrix((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between bg-gray-50/80 hover:bg-gray-100/80 transition-colors"
        >
          <span className="text-xs font-extrabold text-gray-700 uppercase tracking-wide">
            Ma trận 9 Cấp × 3 Bậc ({selectedLang.toUpperCase()})
          </span>
          <SafeIcon
            name="ChevronDown"
            size={16}
            className={`text-gray-400 transition-transform ${showMatrix ? 'rotate-180' : ''}`}
          />
        </button>
        {showMatrix && (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-center border-t border-gray-100">
              <thead className="bg-gray-50 text-gray-500 font-bold">
                <tr>
                  <th className="py-1.5 px-2 text-left">Cấp độ</th>
                  <th className="py-1.5 px-1.5 text-sky-700">LOW</th>
                  <th className="py-1.5 px-1.5 text-emerald-700">MID</th>
                  <th className="py-1.5 px-1.5 text-purple-700">HIGH</th>
                  <th className="py-1.5 px-1.5">Từ</th>
                  <th className="py-1.5 px-1.5">Câu</th>
                  <th className="py-1.5 px-1.5">Kén</th>
                  <th className="py-1.5 px-2 text-gray-800">Tổng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(matrixData?.matrix || []).map((row) => {
                  const isRowActive = filterLevel === row.level;
                  return (
                    <tr
                      key={row.level}
                      onClick={() =>
                        setFilterLevel((prev) => (prev === row.level ? 'all' : row.level))
                      }
                      className={`cursor-pointer transition-colors ${
                        isRowActive ? 'bg-blue-50 font-bold' : 'hover:bg-gray-50'
                      }`}
                      title="Bấm để lọc nhanh theo cấp độ này"
                    >
                      <td className="py-1.5 px-2 text-left font-bold text-gray-700">
                        {selectedLang === 'zh'
                          ? `HSK / Lv ${row.levelNum}`
                          : `Level ${row.levelNum}`}
                      </td>
                      <td className="py-1.5 px-1.5 text-sky-700">{row.low}</td>
                      <td className="py-1.5 px-1.5 text-emerald-700">{row.middle}</td>
                      <td className="py-1.5 px-1.5 text-purple-700">{row.high}</td>
                      <td className="py-1.5 px-1.5 text-gray-500">{row.vocab}</td>
                      <td className="py-1.5 px-1.5 text-gray-500">{row.sentence}</td>
                      <td className="py-1.5 px-1.5 text-gray-500">{row.cocoon}</td>
                      <td className="py-1.5 px-2 font-black text-gray-800">{row.total}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Bộ lọc & Danh sách câu hỏi phân trang 50 mục/lượt */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterLevel}
            onChange={(e) => setFilterLevel(e.target.value)}
            aria-label="Lọc theo cấp độ"
            className="p-1.5 border border-gray-200 rounded-lg text-xs font-semibold bg-gray-50"
          >
            <option value="all">Tất cả 9 Cấp</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <option key={n} value={`${selectedLang}_level_${n}`}>
                Level {n}
              </option>
            ))}
          </select>
          <select
            value={filterTier}
            onChange={(e) => setFilterTier(e.target.value)}
            aria-label="Lọc theo bậc độ sâu"
            className="p-1.5 border border-gray-200 rounded-lg text-xs font-semibold bg-gray-50"
          >
            <option value="all">Cả 3 Bậc</option>
            <option value="low">LOW (Nền tảng)</option>
            <option value="middle">MID (Chuẩn)</option>
            <option value="high">HIGH (Nâng cao)</option>
          </select>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm từ khóa, câu, chuyên đề..."
            className="flex-1 min-w-[160px] p-1.5 border border-gray-200 rounded-lg text-xs bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-blue-100"
          />
          <span className="text-[11px] font-bold text-gray-500">
            {filteredItems.length} câu khớp
          </span>
        </div>

        {displayedItems.length === 0 ? (
          <div className="text-center text-xs text-gray-400 py-6 italic">
            Chưa có câu hỏi nào khớp bộ lọc trong kho này.
          </div>
        ) : (
          <div className="space-y-2 max-h-[320px] overflow-y-auto custom-scrollbar pr-1">
            {displayedItems.map((item) => {
              const preview = getStandardItemPreview(item, selectedBankType);
              const tierClass =
                TIER_PILL_CLASSES[item.contentTier] || TIER_PILL_CLASSES.middle;
              const srcLabel = SOURCE_LABELS[item.source] || 'AI';
              return (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg border border-gray-100 bg-gray-50/80 hover:bg-gray-50 flex items-start justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-[10px] font-bold uppercase">
                        {String(item.level || '').replace(`${selectedLang}_level_`, 'Lv')}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${tierClass}`}
                      >
                        {item.contentTier === 'middle'
                          ? 'MID'
                          : String(item.contentTier || 'MID').toUpperCase()}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-600 text-[10px] font-semibold">
                        {srcLabel}
                      </span>
                      <span className="text-[10px] text-gray-400 font-medium">
                        Đã chơi: {Number(item.playCount) || 0}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-gray-800 line-clamp-2">
                      {preview.primary}
                    </div>
                    {preview.secondary && (
                      <div className="text-[11px] text-emerald-700 mt-0.5 line-clamp-1">
                        {preview.secondary}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onRemoveBankItem &&
                        onRemoveBankItem(selectedLang, selectedBankType, item.id, false)
                      }
                      className="px-2 py-1 bg-white hover:bg-gray-100 text-gray-600 border border-gray-200 rounded text-[10px] font-bold transition-colors"
                      title="Xóa khỏi Kho (vẫn cho phép nhập lại sau)"
                    >
                      Xóa
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRemoveBankItem &&
                        onRemoveBankItem(selectedLang, selectedBankType, item.id, true)
                      }
                      className="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded text-[10px] font-bold transition-colors"
                      title="Xóa vĩnh viễn và ghi vào Sổ Đen Blacklist"
                    >
                      Xóa &amp; Cấm
                    </button>
                  </div>
                </div>
              );
            })}

            {remainingCount > 0 && (
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition-colors"
              >
                Xem thêm +{Math.min(PAGE_SIZE, remainingCount)} (còn {remainingCount} câu)
              </button>
            )}
          </div>
        )}
      </div>

      {/* 6. Khu vực quản trị Sổ Đen Blacklist + Khôi phục */}
      <div className="bg-white rounded-xl border border-red-200/80 shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 bg-red-50/60 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowBlacklist((v) => !v)}
            className="flex items-center gap-2 text-xs font-extrabold text-red-700 uppercase tracking-wide"
          >
            <SafeIcon name="Trash2" size={14} /> Sổ Đen Blacklist ({blacklistEntries.length})
            <SafeIcon
              name="ChevronDown"
              size={15}
              className={`transition-transform ${showBlacklist ? 'rotate-180' : ''}`}
            />
          </button>
          {blacklistEntries.length > 0 && (
            <button
              type="button"
              onClick={() =>
                runTwoStepConfirm(clearBlacklistConfirmId, () => {
                  if (typeof onClearBlacklist === 'function') {
                    onClearBlacklist(selectedLang);
                  }
                })
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                confirmKey === clearBlacklistConfirmId
                  ? 'bg-red-600 text-white border-red-700 animate-pulse'
                  : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
              }`}
            >
              {confirmKey === clearBlacklistConfirmId
                ? 'Bấm lại để xóa sạch!'
                : 'Xóa sạch Sổ Đen'}
            </button>
          )}
        </div>

        {showBlacklist && (
          <div className="p-3 border-t border-red-100 max-h-[200px] overflow-y-auto custom-scrollbar space-y-1.5">
            {blacklistEntries.length === 0 ? (
              <div className="text-center text-xs text-gray-400 italic py-2">
                Sổ Đen ({selectedLang.toUpperCase()}) hiện đang trống.
              </div>
            ) : (
              blacklistEntries.slice(0, PAGE_SIZE).map((entry) => (
                <div
                  key={entry.exactHash}
                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-gray-50 border border-gray-100 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-gray-700">
                      #{entry.exactHash}
                    </span>
                    <span className="text-gray-400 ml-2">
                      {entry.reason} · {formatShortTime(entry.ts)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRestoreBlacklistHash &&
                      onRestoreBlacklistHash(selectedLang, entry.exactHash)
                    }
                    className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded font-bold shrink-0 transition-colors"
                  >
                    Khôi phục
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </>
  );
};