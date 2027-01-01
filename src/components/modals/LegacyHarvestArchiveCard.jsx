// ============================================================================
// FILE: src/components/modals/LegacyHarvestArchiveCard.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals) — Phương án 2 (Hợp nhất Kho AI)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:32 (GMT+7)
// NHIỆM VỤ: Component chuyên trách thay thế Khối 5 cũ trong `LinkManagerModal.jsx`
//           (0 export default thừa -> Knip = 0, tuân thủ DAG Tầng 6 -> Tầng 4):
//           1. Dải điều hướng & Xuất Thẻ Flashcard 12 Cột chuẩn Master File 9
//              Tabs trực tiếp từ 6 Kho Đề Chuẩn (`vocab` / `sentence` theo `lang`,
//              đồng bộ live qua `CustomEvent('fc:qbank-updated')`): tách rạch ròi
//              2 nút `Xuất Thẻ Từ (12 cột)` & `Xuất Thẻ Câu (12 cột)` và nút
//              chuyển nhanh sang Tab 2 `Kho Đề Thi (3 Kho)`.
//           2. Khung Lưu trữ Lịch sử cho Kho AI cũ (`fc_ai_harvest_pool`, tự ẩn
//              hoàn toàn khi `totalRaw === 0`): hiển thị rõ phân bổ `Tổng · EN · ZH`,
//              khóa chống double-click + `isMountedRef` khi bấm `Di cư sang 6 Kho Đề`,
//              bộ lọc Xem trước thông minh (`EN` / `ZH` / `Tất cả`, tự fallback khi
//              ngôn ngữ hiện hành = 0), `Xuất file cũ` và `Dọn sạch Kho cũ` xác nhận
//              2 nhịp tại chỗ (3.5s, không dùng `window.confirm`), lọc sạch `[S17]`.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Icons } from '../common/Icons';
import { InstantDedupLedger } from '../../engines/bank/instantDedupLedger';
import { QuestionBankStore } from '../../engines/bank/questionBankStore';
import { QuestionBankExcelUtils } from '../../engines/bank/questionBankExcelUtils';
import { migrateLegacyHarvestPoolData } from '../../engines/bank/questionBankLegacyMigrator';

const QBANK_UPDATED_EVENT = 'fc:qbank-updated';
const CONFIRM_TIMEOUT_MS = 3500;
const PREVIEW_PAGE_SIZE = 50;

/**
 * Phân loại khóa cấp độ của Kho AI cũ về `'en' | 'zh' | 'vi'`.
 * @param {string} rawKey
 * @returns {'en' | 'zh' | 'vi'}
 */
const classifyLegacyLevelLang = (rawKey) => {
  const s = String(rawKey || '')
    .trim()
    .toLowerCase();
  if (s === 'vi' || s.startsWith('vi_') || s.startsWith('vi-')) return 'vi';
  if (s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('cn_') || s.startsWith('hsk')) {
    return 'zh';
  }
  return 'en';
};

/**
 * Lấy thông điệp lỗi chuỗi an toàn.
 * @param {any} err
 * @returns {string}
 */
const getErrMessage = (err) =>
  err instanceof Error ? err.message : String(err || 'Lỗi không xác định');

/**
 * Card Hợp nhất Xuất Thẻ 12 Cột (từ 6 Kho Đề) & Lưu trữ Lịch sử Kho AI cũ (`fc_ai_harvest_pool`).
 * @param {{
 *   isOpen?: boolean,
 *   lang?: string,
 *   aiHarvestPool?: Record<string, any>,
 *   onExportHarvestToExcel?: () => void,
 *   onClearHarvestPool?: () => void,
 *   onOpenQuestionBankTab?: () => void,
 *   onNotify?: (msg: string, type?: string) => void
 * }} props
 */
export const LegacyHarvestArchiveCard = ({
  isOpen = false,
  lang = 'en',
  aiHarvestPool = {},
  onExportHarvestToExcel,
  onClearHarvestPool,
  onOpenQuestionBankTab,
  onNotify
}) => {
  const safeLang = /** @type {'en' | 'zh'} */ (lang === 'zh' ? 'zh' : 'en');

  // State đếm live của 6 Kho Đề & khóa tác vụ bất đồng bộ
  const [bankRevision, setBankRevision] = useState(0);
  const [isExportingType, setIsExportingType] = useState(
    /** @type {'vocab' | 'sentence' | null} */ (null)
  );
  const [isMigratingHarvest, setIsMigratingHarvest] = useState(false);
  const [migrationResult, setMigrationResult] = useState(
    /** @type {{ added: number, merged: number, skipped: number } | null} */ (null)
  );

  // State Xem trước Kho cũ & xác nhận 2 nhịp dọn sạch
  const [showPreview, setShowPreview] = useState(false);
  const [previewLangFilter, setPreviewLangFilter] = useState(
    /** @type {'en' | 'zh' | 'all'} */ (safeLang)
  );
  const [previewLimit, setPreviewLimit] = useState(PREVIEW_PAGE_SIZE);
  const [confirmClearPending, setConfirmClearPending] = useState(false);

  const isMountedRef = useRef(true);
  /** @type {import('react').MutableRefObject<ReturnType<typeof setTimeout> | null>} */
  const confirmTimerRef = useRef(null);

  const notify = useCallback(
    /** @param {string} msg @param {string} [type='info'] */
    (msg, type = 'info') => {
      if (typeof onNotify === 'function') {
        onNotify(msg, type);
      } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(msg, type);
      }
    },
    [onNotify]
  );

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmClearPending(false);
  }, []);

  // Bảo vệ vòng đời StrictMode & dọn timer khi unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, []);

  // Hydrate 6 Kho Đề cho ngôn ngữ hiện hành & đặt lại UI tạm khi mở/đóng Modal
  useEffect(() => {
    if (!isOpen) {
      clearConfirmTimer();
      setShowPreview(false);
      setPreviewLimit(PREVIEW_PAGE_SIZE);
      return;
    }

    let cancelled = false;
    Promise.all([
      InstantDedupLedger.ensureHydrated(safeLang),
      QuestionBankStore.ensureAllHydrated(safeLang)
    ])
      .then(() => {
        if (!cancelled && isMountedRef.current) {
          setBankRevision((v) => v + 1);
        }
      })
      .catch(() => {
        // Giữ nguyên số liệu RAM Mirror nếu IndexedDB bận
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, safeLang, clearConfirmTimer]);

  // Lắng nghe sự kiện chuẩn `fc:qbank-updated` để cập nhật tức thì số lượng Từ/Câu
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;
    const onBankUpdated = () => {
      if (isMountedRef.current) setBankRevision((v) => v + 1);
    };
    window.addEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
    return () => window.removeEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
  }, [isOpen]);

  // Đọc thống kê tức thì Từ Vựng / Câu Văn từ 6 Kho Đề Chuẩn
  const standardCounts = useMemo(() => {
    void bankRevision;
    const vocabList = QuestionBankStore.getBankItems(safeLang, 'vocab');
    const sentenceList = QuestionBankStore.getBankItems(safeLang, 'sentence');
    return {
      vocab: Array.isArray(vocabList) ? vocabList.length : 0,
      sentence: Array.isArray(sentenceList) ? sentenceList.length : 0
    };
  }, [safeLang, bankRevision]);

  // Phân tích cấu trúc Kho AI cũ (`fc_ai_harvest_pool`) theo ngôn ngữ EN / ZH (lọc sạch [S17])
  const legacySummary = useMemo(() => {
    const safePool =
      aiHarvestPool && typeof aiHarvestPool === 'object' && !Array.isArray(aiHarvestPool)
        ? aiHarvestPool
        : {};

    let totalRaw = 0;
    let enCount = 0;
    let zhCount = 0;
    /** @type {Array<{ levelKey: string, groupLang: 'en' | 'zh', cleanLabel: string, items: any[] }>} */
    const groups = [];

    Object.entries(safePool).forEach(([levelKey, rawArr]) => {
      if (!Array.isArray(rawArr) || rawArr.length === 0) return;
      totalRaw += rawArr.length;

      const groupLang = classifyLegacyLevelLang(levelKey);
      if (groupLang === 'vi') return;

      const validItems = rawArr.filter((it) => {
        if (!it || typeof it !== 'object') return false;
        const itemLang = String(it.language || '')
          .trim()
          .toLowerCase();
        return itemLang !== 'vi' && !itemLang.startsWith('vi_');
      });
      if (validItems.length === 0) return;

      if (groupLang === 'zh') {
        zhCount += validItems.length;
      } else {
        enCount += validItems.length;
      }

      groups.push({
        levelKey,
        groupLang,
        cleanLabel: String(levelKey).replace('level_', '').replace(/_/g, ' ').toUpperCase(),
        items: validItems
      });
    });

    return {
      totalRaw,
      enCount,
      zhCount,
      validTotal: enCount + zhCount,
      groups
    };
  }, [aiHarvestPool]);

  // Tự động chọn bộ lọc Xem trước thông minh (chống Dead-End khi đang ở CN nhưng kho cũ chỉ có EN)
  useEffect(() => {
    const currentLangCount = safeLang === 'zh' ? legacySummary.zhCount : legacySummary.enCount;
    setPreviewLangFilter(currentLangCount > 0 ? safeLang : 'all');
    setPreviewLimit(PREVIEW_PAGE_SIZE);
  }, [safeLang, legacySummary.enCount, legacySummary.zhCount]);

  // Dựng danh sách phẳng đã lọc cho ngăn Xem trước (phân trang 50 mục)
  const previewGroups = useMemo(() => {
    if (previewLangFilter === 'all') return legacySummary.groups;
    return legacySummary.groups.filter((g) => g.groupLang === previewLangFilter);
  }, [legacySummary.groups, previewLangFilter]);

  const totalFilteredPreviewItems = useMemo(
    () => previewGroups.reduce((sum, g) => sum + g.items.length, 0),
    [previewGroups]
  );

  // Xuất Thẻ Flashcard 12 Cột chuẩn Master File 9 Tabs trực tiếp từ 6 Kho Đề Chuẩn
  const handleExport12ColsClick = async (/** @type {'vocab' | 'sentence'} */ bankType) => {
    if (isExportingType) return;
    setIsExportingType(bankType);
    try {
      const res = await QuestionBankExcelUtils.exportBankAsFlashcards12Cols(safeLang, bankType);
      const dupText =
        res.duplicatesRemoved > 0 ? `, lọc ${res.duplicatesRemoved} trùng` : '';
      notify(
        `Đã xuất ${res.fileName} (${res.count} thẻ · ${res.sheetCount} Tab${dupText})!`,
        'success'
      );
    } catch (err) {
      notify('Lỗi xuất Thẻ Flashcard 12 cột: ' + getErrMessage(err), 'error');
    } finally {
      if (isMountedRef.current) {
        setIsExportingType(null);
      }
    }
  };

  // Di cư 1-chạm Non-Destructive từ Kho AI cũ sang 6 Kho Đề Chuẩn (có khóa chống double-click)
  const handleMigrateLegacyClick = async () => {
    if (isMigratingHarvest || legacySummary.totalRaw === 0) return;
    setIsMigratingHarvest(true);
    try {
      await Promise.all([
        InstantDedupLedger.ensureHydrated('en'),
        InstantDedupLedger.ensureHydrated('zh'),
        QuestionBankStore.ensureAllHydrated('en'),
        QuestionBankStore.ensureAllHydrated('zh')
      ]);

      const res = migrateLegacyHarvestPoolData(aiHarvestPool);
      if (!isMountedRef.current) return;

      setMigrationResult({
        added: res.added,
        merged: res.merged,
        skipped: res.skipped
      });
      setBankRevision((v) => v + 1);
      notify(
        `Di cư Kho AI cũ xong: +${res.added} mới, ${res.merged} đồng bộ, ${res.skipped} bỏ qua.`,
        res.added > 0 ? 'success' : 'info'
      );
    } catch (err) {
      notify('Lỗi di cư Kho AI cũ: ' + getErrMessage(err), 'error');
    } finally {
      if (isMountedRef.current) {
        setIsMigratingHarvest(false);
      }
    }
  };

  // Dọn sạch Kho cũ với xác nhận 2 nhịp tại chỗ (3.5s, không dùng window.confirm)
  const handleTwoStepClearLegacy = () => {
    if (confirmClearPending) {
      clearConfirmTimer();
      setShowPreview(false);
      setMigrationResult(null);
      if (typeof onClearHarvestPool === 'function') {
        onClearHarvestPool();
      }
      return;
    }

    setConfirmClearPending(true);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setConfirmClearPending(false);
      }
      confirmTimerRef.current = null;
    }, CONFIRM_TIMEOUT_MS);
  };

  const currentLangLegacyCount = safeLang === 'zh' ? legacySummary.zhCount : legacySummary.enCount;
  let renderedPreviewCount = 0;

  return (
    <div className="mb-4 space-y-3">
      {/* 1. DẢI HỢP NHẤT: XUẤT THẺ 12 CỘT CHUẨN MASTER FILE TỪ 6 KHO ĐỀ CHUẨN */}
      <div className="bg-emerald-50 p-3 rounded-lg border border-emerald-200 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
            <Icons.Database size={15} /> Xuất Thẻ 12 Cột từ 6 Kho Đề ({safeLang.toUpperCase()})
          </div>
          <span className="text-[11px] font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-100">
            Từ: {standardCounts.vocab} · Câu: {standardCounts.sentence}
          </span>
        </div>
        <p className="text-[11px] text-emerald-700/90 mb-2.5 leading-tight">
          100% câu hỏi AI tự sinh đã hợp nhất tự động vào <strong>6 Kho Đề Chuẩn</strong> (đã lọc
          Sổ Đen &amp; tách riêng EN/ZH). Xuất trực tiếp sang file Excel 12 cột để nạp vào Master
          File:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <button
            type="button"
            disabled={standardCounts.vocab === 0 || isExportingType !== null}
            onClick={() => handleExport12ColsClick('vocab')}
            className="py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Icons.Layers size={14} />
            {isExportingType === 'vocab'
              ? 'Đang xuất...'
              : `Xuất Thẻ Từ 12 cột (${standardCounts.vocab})`}
          </button>
          <button
            type="button"
            disabled={standardCounts.sentence === 0 || isExportingType !== null}
            onClick={() => handleExport12ColsClick('sentence')}
            className="py-2 px-3 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Icons.BookOpen size={14} />
            {isExportingType === 'sentence'
              ? 'Đang xuất...'
              : `Xuất Thẻ Câu 12 cột (${standardCounts.sentence})`}
          </button>
        </div>

        {typeof onOpenQuestionBankTab === 'function' && (
          <button
            type="button"
            onClick={onOpenQuestionBankTab}
            className="w-full py-1.5 px-3 bg-white hover:bg-emerald-100/70 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-xs flex items-center justify-center gap-1 transition-colors"
          >
            Mở Tab Kho Đề Thi (3 Kho) <Icons.ChevronRight size={13} />
          </button>
        )}
      </div>

      {/* 2. KHUNG LƯU TRỮ LỊCH SỬ KHO AI CŨ (TỰ ẨN HOÀN TOÀN KHI ĐÃ DỌN SẠCH = 0) */}
      {legacySummary.totalRaw > 0 && (
        <div className="bg-amber-50 p-3 rounded-lg border border-amber-200 shadow-sm relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 pointer-events-none text-amber-600">
            <Icons.Sparkles size={64} />
          </div>

          <div className="text-sm font-bold text-amber-900 mb-1 flex items-center gap-2 relative z-10">
            <Icons.Sparkles size={16} /> Lưu trữ Lịch sử: Kho AI Cũ
          </div>
          <p className="text-[11px] text-amber-800/90 mb-2.5 leading-tight relative z-10">
            Kho cũ đã ngừng ghi mới để chống lưu kép. Hãy bấm <strong>Di cư sang 6 Kho Đề</strong>{' '}
            để hợp nhất an toàn (tự lọc trùng &amp; giữ Sổ Đen), sau đó dọn sạch khung này.
          </p>

          {/* Dải đếm phân bổ Tổng · EN · ZH */}
          <div className="flex flex-wrap justify-between items-center gap-1.5 bg-white p-2 rounded border border-amber-100 mb-2.5 relative z-10">
            <span className="text-xs font-bold text-gray-700">
              Tổng lịch sử: <strong className="text-amber-700">{legacySummary.totalRaw}</strong>
            </span>
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100">
                EN: {legacySummary.enCount}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-100">
                ZH: {legacySummary.zhCount}
              </span>
            </div>
          </div>

          {/* Dải kết quả Non-Destructive sau khi di cư */}
          {migrationResult && (
            <div className="mb-2.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 relative z-10">
              ✓ Đã di cư: <strong>+{migrationResult.added}</strong> mới,{' '}
              <strong>{migrationResult.merged}</strong> đồng bộ,{' '}
              <strong>{migrationResult.skipped}</strong> bỏ qua — Bạn có thể bấm{' '}
              <strong>Dọn sạch Kho cũ</strong> ngay bên dưới.
            </div>
          )}

          {/* Nút chính: Di cư sang 6 Kho Đề (có khóa chống double-click) */}
          <button
            type="button"
            disabled={isMigratingHarvest || legacySummary.validTotal === 0}
            onClick={handleMigrateLegacyClick}
            className="w-full mb-2 py-2.5 px-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-lg font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed relative z-10"
          >
            <Icons.RefreshCw size={15} className={isMigratingHarvest ? 'animate-spin' : ''} />
            {isMigratingHarvest ? 'Đang di cư sang 6 Kho Đề...' : 'Di cư sang 6 Kho Đề'}
          </button>

          {/* 3 nút phụ: Xem trước · Xuất file cũ · Dọn sạch Kho cũ (2 nhịp 3.5s) */}
          <div className="grid grid-cols-3 gap-1.5 relative z-10">
            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              disabled={legacySummary.validTotal === 0}
              className={`py-2 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 border transition-colors disabled:opacity-50 ${
                showPreview
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Icons.Eye size={13} /> {showPreview ? 'Đóng' : 'Xem trước'}
            </button>

            <button
              type="button"
              onClick={() => onExportHarvestToExcel && onExportHarvestToExcel()}
              disabled={legacySummary.validTotal === 0}
              className="py-2 px-2 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
            >
              <Icons.Download size={13} /> Xuất cũ
            </button>

            <button
              type="button"
              onClick={handleTwoStepClearLegacy}
              className={`py-2 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 border transition-colors ${
                confirmClearPending
                  ? 'bg-red-600 text-white border-red-700 animate-pulse'
                  : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
              }`}
            >
              <Icons.Trash2 size={13} />
              {confirmClearPending ? 'Bấm lại!' : 'Dọn sạch'}
            </button>
          </div>

          {/* Ngăn Xem trước có bộ lọc EN / ZH / Tất cả (tự fallback chống Dead-End) */}
          {showPreview && legacySummary.validTotal > 0 && (
            <div className="mt-3 bg-white border border-amber-200 rounded-lg p-2.5 relative z-10 animate-in slide-in-from-top-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-amber-100">
                <div className="flex items-center gap-1">
                  {/** @type {Array<{ id: 'en' | 'zh' | 'all', label: string }>} */ ([
                    { id: 'en', label: `EN (${legacySummary.enCount})` },
                    { id: 'zh', label: `ZH (${legacySummary.zhCount})` },
                    { id: 'all', label: `Tất cả (${legacySummary.validTotal})` }
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setPreviewLangFilter(opt.id);
                        setPreviewLimit(PREVIEW_PAGE_SIZE);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                        previewLangFilter === opt.id
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {currentLangLegacyCount === 0 && previewLangFilter === 'all' && (
                  <span className="text-[10px] italic text-amber-700">
                    Ngôn ngữ {safeLang.toUpperCase()} trống, đang hiện Tất cả
                  </span>
                )}
              </div>

              {totalFilteredPreviewItems === 0 ? (
                <div className="text-center text-[11px] text-gray-400 italic py-3">
                  Không có câu hỏi lịch sử nào ở ngôn ngữ đã chọn.
                </div>
              ) : (
                <div className="max-h-[240px] overflow-y-auto custom-scrollbar space-y-2.5 pr-1">
                  {previewGroups.map((group) => {
                    if (renderedPreviewCount >= previewLimit) return null;
                    const sliceCount = Math.min(
                      group.items.length,
                      previewLimit - renderedPreviewCount
                    );
                    const visibleSlice = group.items.slice(0, sliceCount);
                    renderedPreviewCount += visibleSlice.length;

                    return (
                      <div key={group.levelKey}>
                        <div className="text-[10px] font-bold text-amber-700 uppercase tracking-wider mb-1 border-b border-amber-50 pb-0.5 sticky top-0 bg-white/95 z-10">
                          {group.cleanLabel} ({group.items.length})
                        </div>
                        <div className="space-y-1.5">
                          {visibleSlice.map((item, idx) => {
                            const isWordsArray =
                              Array.isArray(item.words) && item.words.length > 0;
                            const displayQ = isWordsArray
                              ? item.words.filter(Boolean).join(' • ')
                              : item.wrongSentence ||
                                item.displaySentence ||
                                item.term ||
                                'Chưa rõ';
                            const displayA =
                              item.correction ||
                              item.targetWord ||
                              item.oddWord ||
                              item.definition ||
                              'Chưa rõ';

                            return (
                              <div
                                key={`${group.levelKey}_${idx}`}
                                className="bg-gray-50 p-2 rounded border border-gray-100 text-[10px]"
                              >
                                <div className="font-bold text-gray-700 mb-0.5 line-clamp-2">
                                  {displayQ}
                                </div>
                                <div className="flex items-center gap-1 text-emerald-700 font-bold">
                                  <Icons.ChevronRight size={10} className="shrink-0" />
                                  <span className="line-clamp-1">{displayA}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {totalFilteredPreviewItems > previewLimit && (
                    <button
                      type="button"
                      onClick={() => setPreviewLimit((prev) => prev + PREVIEW_PAGE_SIZE)}
                      className="w-full py-1.5 bg-amber-100/70 hover:bg-amber-100 text-amber-800 rounded text-[11px] font-bold transition-colors"
                    >
                      Xem thêm +
                      {Math.min(PREVIEW_PAGE_SIZE, totalFilteredPreviewItems - previewLimit)} (còn{' '}
                      {totalFilteredPreviewItems - previewLimit} câu)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};