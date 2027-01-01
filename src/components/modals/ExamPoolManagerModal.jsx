// ============================================================================
// FILE: src/components/modals/ExamPoolManagerModal.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals) — Phase 3 (Trung tâm 6 Kho & Kho Cũ)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 16:12 (GMT+7)
// NHIỆM VỤ: Trung tâm Quản trị Đề thi 2 Tab không sửa `App.jsx`:
//           1. Tab 1 (`6 Kho Đề Chuẩn`): Chuyển nhanh `EN`/`ZH`, 3 thẻ kho
//              (`vocab`/`sentence`/`cocoon`), nút Di cư 1-chạm từ Kho cũ,
//              dải 5 thao tác (`Tải Mẫu`, `Nhập File`, `Xuất Excel`, `Nhập từ
//              Link`, `Làm rỗng kho` 2 nhịp), Ma trận 9 Cấp x Low/Mid/High,
//              lọc + tìm kiếm + phân trang 50 mục/lượt (`Xem thêm +50`) có nút
//              `Xóa` & `Xóa & Cấm`, và bảng Sổ Đen Blacklist (`Khôi phục` từng
//              mã băm & `Xóa sạch Sổ Đen` 2 nhịp).
//           2. Tab 2 (`Kho Khảo thí Cũ & Tỉ lệ Lai`): Bảo toàn 100% Dashboard,
//              thanh trượt `hybridRatio`, Thu mua từ Game, Nhập/Xuất Excel cũ,
//              Xem trước & nút `Reset Kho cũ` xác nhận 2 nhịp.
//           3. Diệt 100% lớp màu động `bg-${mainColor}-*` bằng bảng màu tĩnh
//              `EXAM_POOL_THEMES` (P3-15), A11y `role="dialog"` + `Escape` có
//              khiên IME `!e.isComposing`, sạch `tsc`, `Knip` & Radar `0/0/0`.
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { SafeIcon } from '../common/Icons';

// ============================================================================
// 1. BẢNG MÀU TĨNH JIT-SAFE & HẰNG SỐ PHÂN TRANG / XÁC NHẬN 2 NHỊP (P3-15)
// ============================================================================

const PAGE_SIZE = 50;
const CONFIRM_TIMEOUT_MS = 3500;

/** @type {Record<string, { headerBg: string, iconBox: string, titleText: string, spinnerRing: string, spinnerText: string, heroGrad: string, badgeSoft: string, badgeText: string, ratioPill: string, sliderAccent: string, activeTab: string }>} */
const EXAM_POOL_THEMES = {
  blue: {
    headerBg: 'bg-blue-50',
    iconBox: 'bg-blue-100 text-blue-600',
    titleText: 'text-blue-800',
    spinnerRing: 'border-blue-200 border-t-blue-600',
    spinnerText: 'text-blue-700',
    heroGrad: 'from-blue-500 to-blue-700',
    badgeSoft: 'bg-blue-50 border-blue-100',
    badgeText: 'text-blue-600',
    ratioPill: 'bg-blue-100 text-blue-700',
    sliderAccent: 'accent-blue-600',
    activeTab: 'bg-white text-blue-700 border-blue-200 shadow-sm'
  },
  sky: {
    headerBg: 'bg-sky-50',
    iconBox: 'bg-sky-100 text-sky-600',
    titleText: 'text-sky-800',
    spinnerRing: 'border-sky-200 border-t-sky-600',
    spinnerText: 'text-sky-700',
    heroGrad: 'from-sky-500 to-blue-700',
    badgeSoft: 'bg-sky-50 border-sky-100',
    badgeText: 'text-sky-600',
    ratioPill: 'bg-sky-100 text-sky-700',
    sliderAccent: 'accent-sky-600',
    activeTab: 'bg-white text-sky-700 border-sky-200 shadow-sm'
  },
  red: {
    headerBg: 'bg-red-50',
    iconBox: 'bg-red-100 text-red-600',
    titleText: 'text-red-800',
    spinnerRing: 'border-red-200 border-t-red-600',
    spinnerText: 'text-red-700',
    heroGrad: 'from-red-500 to-rose-700',
    badgeSoft: 'bg-red-50 border-red-100',
    badgeText: 'text-red-600',
    ratioPill: 'bg-red-100 text-red-700',
    sliderAccent: 'accent-red-600',
    activeTab: 'bg-white text-red-700 border-red-200 shadow-sm'
  },
  emerald: {
    headerBg: 'bg-emerald-50',
    iconBox: 'bg-emerald-100 text-emerald-600',
    titleText: 'text-emerald-800',
    spinnerRing: 'border-emerald-200 border-t-emerald-600',
    spinnerText: 'text-emerald-700',
    heroGrad: 'from-emerald-500 to-teal-700',
    badgeSoft: 'bg-emerald-50 border-emerald-100',
    badgeText: 'text-emerald-600',
    ratioPill: 'bg-emerald-100 text-emerald-700',
    sliderAccent: 'accent-emerald-600',
    activeTab: 'bg-white text-emerald-700 border-emerald-200 shadow-sm'
  },
  indigo: {
    headerBg: 'bg-indigo-50',
    iconBox: 'bg-indigo-100 text-indigo-600',
    titleText: 'text-indigo-800',
    spinnerRing: 'border-indigo-200 border-t-indigo-600',
    spinnerText: 'text-indigo-700',
    heroGrad: 'from-indigo-500 to-purple-700',
    badgeSoft: 'bg-indigo-50 border-indigo-100',
    badgeText: 'text-indigo-600',
    ratioPill: 'bg-indigo-100 text-indigo-700',
    sliderAccent: 'accent-indigo-600',
    activeTab: 'bg-white text-indigo-700 border-indigo-200 shadow-sm'
  }
};

/** @type {Array<{ id: 'vocab' | 'sentence' | 'cocoon', label: string, shortSub: string, activeClass: string, countClass: string }>} */
const BANK_TYPE_CARDS = [
  {
    id: 'vocab',
    label: 'Từ Vựng (Vocab)',
    shortSub: 'Quiz · Match · Image · Odd · Pron',
    activeClass: 'bg-blue-50 border-blue-400 ring-2 ring-blue-100',
    countClass: 'text-blue-700'
  },
  {
    id: 'sentence',
    label: 'Câu Văn (Sentence)',
    shortSub: 'FillBlank · Spot · Scramble · MCQ',
    activeClass: 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-100',
    countClass: 'text-emerald-700'
  },
  {
    id: 'cocoon',
    label: 'Tổ Kén (Cocoon)',
    shortSub: 'Listening <-> Reading (1 - N)',
    activeClass: 'bg-amber-50 border-amber-400 ring-2 ring-amber-100',
    countClass: 'text-amber-700'
  }
];

/** @type {Record<string, string>} */
const TIER_PILL_CLASSES = {
  low: 'bg-sky-100 text-sky-700',
  middle: 'bg-emerald-100 text-emerald-700',
  high: 'bg-purple-100 text-purple-700'
};

/** @type {Record<string, string>} */
const SOURCE_LABELS = {
  ai: 'AI',
  excel: 'Excel',
  sheet: 'Sheet',
  legacy: 'Di cư'
};

// ============================================================================
// 2. HELPER THUẦN HIỂN THỊ BẢN GHI & TÍNH THỐNG KÊ KHO CŨ
// ============================================================================

/**
 * Lấy tiêu đề chính & đáp án tóm tắt cho 1 bản ghi trong 6 Kho Đề Chuẩn.
 * @param {Record<string, any>} item
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {{ primary: string, secondary: string, searchBlob: string }}
 */
const getStandardItemPreview = (item, bankType) => {
  if (!item || typeof item !== 'object') {
    return { primary: 'Bản ghi trống', secondary: '', searchBlob: '' };
  }
  if (bankType === 'cocoon') {
    const title = item.passageTitle ? `[${item.passageTitle}] ` : '';
    const primary = `${title}${String(item.passageText || '').trim()}`;
    const qCount = Array.isArray(item.questions) ? item.questions.length : 0;
    const secondary = `${qCount} câu con · ${item.wordCount || 0} đơn vị${
      item.listeningEligible ? ' · Đủ chuẩn Nghe' : ''
    }`;
    return {
      primary,
      secondary,
      searchBlob: `${primary} ${item.topic || ''} ${item.passageTranslation || ''}`.toLowerCase()
    };
  }
  if (bankType === 'sentence') {
    const primary = String(
      item.blankSentence || item.wrongSentence || item.fullSentence || ''
    ).trim();
    const ans = item.targetWord ? `Đáp án: ${item.targetWord}` : '';
    const trans = item.translation ? ` · ${item.translation}` : '';
    const secondary = `${ans}${trans}`.trim() || String(item.explanation || '');
    return {
      primary,
      secondary,
      searchBlob: `${primary} ${item.fullSentence || ''} ${item.targetWord || ''} ${
        item.grammarLabel || ''
      } ${item.translation || ''}`.toLowerCase()
    };
  }
  const primary =
    Array.isArray(item.words) && item.words.length >= 4
      ? item.words.join(' • ')
      : String(item.target || '').trim();
  const secondary = [item.pronunciation, item.definition, item.explanation]
    .filter(Boolean)
    .join(' · ');
  return {
    primary,
    secondary,
    searchBlob: `${primary} ${item.target || ''} ${item.definition || ''} ${
      item.topic || ''
    }`.toLowerCase()
  };
};

/**
 * Định dạng thời gian ngắn cho mục Sổ Đen Blacklist.
 * @param {number} ts
 * @returns {string}
 */
const formatShortTime = (ts) => {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
};

/**
 * Đếm tổng số câu & phân bổ cấp độ của Kho Khảo thí cũ (`fc_exam_pool`).
 * @param {Record<string, any>} examPool
 * @returns {{ total: number, byLevel: Record<string, number> }}
 */
const computeLegacyStats = (examPool) => {
  let total = 0;
  /** @type {Record<string, number>} */
  const byLevel = {};

  if (examPool && typeof examPool === 'object') {
    Object.keys(examPool).forEach((langKey) => {
      const langObj = examPool[langKey];
      if (!langObj || typeof langObj !== 'object') return;
      Object.keys(langObj).forEach((level) => {
        if (!byLevel[level]) byLevel[level] = 0;
        const levelObj = langObj[level];
        if (!levelObj || typeof levelObj !== 'object') return;
        Object.keys(levelObj).forEach((topic) => {
          const topicObj = levelObj[topic];
          if (!topicObj || typeof topicObj !== 'object') return;
          Object.keys(topicObj).forEach((type) => {
            const items = topicObj[type];
            const count = Array.isArray(items) ? items.length : 0;
            total += count;
            byLevel[level] += count;
          });
        });
      });
    });
  }
  return { total, byLevel };
};

// ============================================================================
// 3. COMPONENT TRUNG TÂM QUẢN TRỊ NGÂN HÀNG ĐỀ THI (`ExamPoolManagerModal`)
// ============================================================================

/**
 * Modal Quản trị Trung tâm Ngân hàng Đề thi (`6 Kho Đề Chuẩn` & `Kho Khảo thí Cũ`).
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
  const theme = EXAM_POOL_THEMES[mainColor] || EXAM_POOL_THEMES.blue;

  // Rã API từ `useExamPoolLogic (Ver 1.1)` với fallback an toàn
  const {
    examPool = {},
    hybridRatio = 70,
    isPoolLoading = false,
    handleRatioChange = () => {},
    handleClearPool = () => {},
    handleImportFromMiniGame = () => {},
    handleExportExamPoolToExcel = () => {},
    handleImportFromExcel = () => {},
    bankRevision = 0,
    refreshQuestionBanks,
    getBankMatrix,
    getBankItems,
    getBlacklistEntries,
    handleDownloadBankTemplate,
    handleExportStandardBank,
    handleImportBankFile,
    handleImportBankUrl,
    handleRemoveBankItem,
    handleClearStandardBank,
    handleRestoreBlacklistHash,
    handleClearBlacklist,
    handleMigrateLegacyPool
  } = examPoolData || {};

  // Tabs & ngữ cảnh quản trị 6 Kho Đề
  const [activeTab, setActiveTab] = useState(/** @type {'standard' | 'legacy'} */ ('standard'));
  const [selectedLang, setSelectedLang] = useState(
    /** @type {'en' | 'zh'} */ (mainColor === 'red' ? 'zh' : 'en')
  );
  const [selectedBankType, setSelectedBankType] = useState(
    /** @type {'vocab' | 'sentence' | 'cocoon'} */ ('sentence')
  );

  // Bộ lọc, tìm kiếm, phân trang 50 mục & các ngăn mở rộng
  const [filterLevel, setFilterLevel] = useState('all');
  const [filterTier, setFilterTier] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [showMatrix, setShowMatrix] = useState(true);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [showLegacyPreview, setShowLegacyPreview] = useState(false);

  // State xác nhận 2 nhịp tại chỗ (`3.5s`, cấm `window.confirm`)
  const [confirmKey, setConfirmKey] = useState(/** @type {string | null} */ (null));
  /** @type {import('react').MutableRefObject<ReturnType<typeof setTimeout> | null>} */
  const confirmTimerRef = useRef(null);

  // Refs input file ẩn
  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const bankFileInputRef = useRef(null);
  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const miniGameInputRef = useRef(null);
  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const legacyExcelInputRef = useRef(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Đồng bộ ngôn ngữ mặc định & nạp Hydrate 6 Kho + 2 Sổ Tay mỗi khi mở Modal
  useEffect(() => {
    if (!isOpen) return;
    setSelectedLang(mainColor === 'red' ? 'zh' : 'en');
    if (typeof refreshQuestionBanks === 'function') {
      refreshQuestionBanks();
    }
  }, [isOpen, mainColor, refreshQuestionBanks]);

  // Đặt lại phân trang về 50 mục khi đổi kho hoặc bộ lọc
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [selectedLang, selectedBankType, filterLevel, filterTier, searchQuery]);

  // Phím tắt Escape đóng Modal có khiên IME `!e.isComposing`
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;
    /** @param {KeyboardEvent} e */
    const onKeyDown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (typeof onCloseRef.current === 'function') onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Dọn sạch timer xác nhận 2 nhịp khi unmount hoặc đóng Modal
  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  /**
   * Cơ chế xác nhận 2 nhịp tại chỗ (`3.5s` tự hủy nếu không bấm nhịp 2).
   * @param {string} actionId
   * @param {() => void} onConfirmed
   */
  const runTwoStepConfirm = (actionId, onConfirmed) => {
    if (confirmKey === actionId) {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
      setConfirmKey(null);
      onConfirmed();
      return;
    }
    setConfirmKey(actionId);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmKey(null);
      confirmTimerRef.current = null;
    }, CONFIRM_TIMEOUT_MS);
  };

  // Dữ liệu thống kê 6 Kho Đề & Sổ Đen (phản ứng tức thì theo `bankRevision`)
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

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawBankItems.filter((item) => {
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

  const legacyStats = useMemo(() => computeLegacyStats(examPool), [examPool]);

  const handleCloseModal = () => {
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmKey(null);
    setShowLegacyPreview(false);
    if (onClose) onClose();
  };

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onStandardBankFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (file && typeof handleImportBankFile === 'function') {
      await handleImportBankFile(file, selectedLang, selectedBankType);
    }
    if (bankFileInputRef.current) bankFileInputRef.current.value = '';
  };

  const onSubmitRemoteUrl = async () => {
    const clean = remoteUrl.trim();
    if (!clean || typeof handleImportBankUrl !== 'function') return;
    const res = await handleImportBankUrl(clean, selectedLang, selectedBankType);
    if (res) {
      setRemoteUrl('');
      setShowLinkInput(false);
    }
  };

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onMiniGameFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file && handleImportFromMiniGame) {
      handleImportFromMiniGame(file);
      if (miniGameInputRef.current) miniGameInputRef.current.value = '';
    }
  };

  /** @param {import('react').ChangeEvent<HTMLInputElement>} e */
  const onLegacyExcelChange = (e) => {
    const file = e.target.files?.[0];
    if (file && handleImportFromExcel) {
      handleImportFromExcel(file);
      if (legacyExcelInputRef.current) legacyExcelInputRef.current.value = '';
    }
  };

  if (!isOpen) return null;

  const displayedItems = filteredItems.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredItems.length - displayedItems.length);
  const activeBankCount = matrixData.byType?.[selectedBankType] || 0;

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
                6 Kho Đề Chuẩn (EN/ZH) · Excel 1 Sheet · Sổ Đen · Khảo thí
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

        {/* Nội dung chính */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 bg-gray-50/50 space-y-4">
          {activeTab === 'standard' ? (
            <>
              {/* Thanh chọn ngôn ngữ EN / ZH & Nút Di cư 1-chạm */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-gray-200 shadow-sm">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLang('en');
                      setFilterLevel('all');
                    }}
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
                    onClick={() => {
                      setSelectedLang('zh');
                      setFilterLevel('all');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-all ${
                      selectedLang === 'zh'
                        ? 'bg-red-600 text-white border-red-600 shadow-sm'
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    ZH · Tiếng Trung
                  </button>
                </div>

                {legacyStats.total > 0 && typeof handleMigrateLegacyPool === 'function' && (
                  <button
                    type="button"
                    onClick={() => handleMigrateLegacyPool()}
                    className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
                    title="Chuyển toàn bộ câu hợp lệ từ Kho Khảo thí cũ sang 6 Kho Đề mới (không trùng lặp)"
                  >
                    <SafeIcon name="Sparkles" size={14} /> Di cư Kho cũ (+{legacyStats.total})
                  </button>
                )}
              </div>

              {/* 3 Thẻ chọn Kho: Vocab / Sentence / Cocoon */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {BANK_TYPE_CARDS.map((card) => {
                  const isSelected = selectedBankType === card.id;
                  const count = matrixData.byType?.[card.id] || 0;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setSelectedBankType(card.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? card.activeClass
                          : 'bg-white border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-gray-800">
                          {card.label}
                        </span>
                        <span className={`text-lg font-black ${card.countClass}`}>
                          {count}
                        </span>
                      </div>
                      <p className="text-[10px] text-gray-500 mt-0.5 truncate">
                        {card.shortSub}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Dải 5 nút thao tác cho Kho đang chọn */}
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
                      handleDownloadBankTemplate &&
                      handleDownloadBankTemplate(selectedLang, selectedBankType)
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
                      handleExportStandardBank &&
                      handleExportStandardBank(selectedLang, selectedBankType)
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
                      runTwoStepConfirm(`clear_bank_${selectedLang}_${selectedBankType}`, () => {
                        if (typeof handleClearStandardBank === 'function') {
                          handleClearStandardBank(selectedLang, selectedBankType);
                        }
                      })
                    }
                    className={`col-span-2 sm:col-span-1 py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      confirmKey === `clear_bank_${selectedLang}_${selectedBankType}`
                        ? 'bg-red-600 text-white border-red-700 animate-pulse'
                        : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                    }`}
                  >
                    <SafeIcon name="Trash2" size={14} />
                    {confirmKey === `clear_bank_${selectedLang}_${selectedBankType}`
                      ? 'Bấm lại để xóa!'
                      : 'Làm rỗng'}
                  </button>
                </div>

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

              {/* Ma trận 9 Cấp x 3 Bậc (Low / Middle / High) */}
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
                        {(matrixData.matrix || []).map((row) => {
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

              {/* Bộ lọc & Danh sách câu hỏi phân trang 50 mục/lượt (P3-15) */}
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
                                handleRemoveBankItem &&
                                handleRemoveBankItem(selectedLang, selectedBankType, item.id, false)
                              }
                              className="px-2 py-1 bg-white hover:bg-gray-100 text-gray-600 border border-gray-200 rounded text-[10px] font-bold transition-colors"
                              title="Xóa khỏi Kho (vẫn cho phép nhập lại sau)"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveBankItem &&
                                handleRemoveBankItem(selectedLang, selectedBankType, item.id, true)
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

              {/* Khu vực quản trị Sổ Đen Blacklist + Khôi phục */}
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
                        runTwoStepConfirm(`clear_bl_${selectedLang}`, () => {
                          if (typeof handleClearBlacklist === 'function') {
                            handleClearBlacklist(selectedLang);
                          }
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                        confirmKey === `clear_bl_${selectedLang}`
                          ? 'bg-red-600 text-white border-red-700 animate-pulse'
                          : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
                      }`}
                    >
                      {confirmKey === `clear_bl_${selectedLang}`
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
                              handleRestoreBlacklistHash &&
                              handleRestoreBlacklistHash(selectedLang, entry.exactHash)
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
          ) : (
            /* ==================== TAB 2: KHO KHẢO THÍ CŨ & TỈ LỆ LAI ==================== */
            <>
              {/* Dashboard thống kê Kho cũ */}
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
                  <span className="text-5xl font-black tracking-tight">
                    {legacyStats.total}
                  </span>
                </div>

                <div className="md:col-span-2 bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col justify-center">
                  <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 border-b pb-2">
                    Phân bổ theo Cấp độ
                  </span>
                  {Object.keys(legacyStats.byLevel).length === 0 ? (
                    <div className="text-sm text-gray-400 italic text-center py-2">
                      Kho Khảo thí cũ đang trống.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(legacyStats.byLevel).map(([lvl, count]) => (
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

              {/* Thanh trượt Tỉ lệ Lai */}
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
                    AI: {hybridRatio}% / Kho: {100 - hybridRatio}%
                  </span>
                </div>
                <p className="text-xs text-gray-500 mb-4">
                  Điều chỉnh tỉ lệ bốc câu hỏi giữa Kho Dữ liệu Offline và Máy chủ AI trong bài thi Khảo thí.
                </p>
                <div className="w-full px-1">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="10"
                    value={hybridRatio}
                    onChange={(e) => handleRatioChange(e.target.value)}
                    className={`w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer ${theme.sliderAccent}`}
                  />
                  <div className="flex justify-between mt-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                    <span>0% Offline</span>
                    <span className="text-blue-500">50% Cân bằng</span>
                    <span className="text-purple-500">100% AI</span>
                  </div>
                </div>
              </div>

              {/* Quản lý luồng dữ liệu Kho cũ */}
              <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <h4 className="font-bold text-gray-800 text-base mb-3 flex items-center gap-2">
                  <SafeIcon name="RefreshCw" size={18} className="text-green-500" /> Quản lý Luồng Dữ liệu Kho Cũ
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
                      onClick={() => miniGameInputRef.current?.click()}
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
                      onClick={() => legacyExcelInputRef.current?.click()}
                      className="w-full h-full py-3 px-2 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl hover:bg-indigo-100 transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <SafeIcon name="Database" size={20} /> Nhập Excel Kho
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportExamPoolToExcel}
                    disabled={legacyStats.total === 0}
                    className="w-full py-3 px-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-xl hover:bg-blue-100 transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm disabled:opacity-40 active:scale-95"
                  >
                    <SafeIcon name="Download" size={20} /> Xuất Excel Kho
                  </button>

                  <button
                    type="button"
                    disabled={legacyStats.total === 0}
                    onClick={() =>
                      runTwoStepConfirm('clear_legacy_pool', () => {
                        if (handleClearPool) handleClearPool();
                      })
                    }
                    className={`w-full py-3 px-2 border rounded-xl transition-all font-bold text-xs flex flex-col items-center justify-center gap-1.5 shadow-sm disabled:opacity-40 active:scale-95 ${
                      confirmKey === 'clear_legacy_pool'
                        ? 'bg-red-600 text-white border-red-700 animate-pulse'
                        : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                    }`}
                  >
                    <SafeIcon name="Trash2" size={20} />
                    {confirmKey === 'clear_legacy_pool' ? 'Bấm lại để Reset!' : 'Reset Kho cũ'}
                  </button>
                </div>
              </div>

              {/* Xem trước nội dung Kho cũ */}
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
                    className={`text-gray-400 transition-transform ${showLegacyPreview ? 'rotate-180' : ''}`}
                  />
                </button>
                {showLegacyPreview && (
                  <div className="p-4 border-t border-gray-100 bg-gray-50/50 max-h-[260px] overflow-y-auto custom-scrollbar space-y-3">
                    {legacyStats.total === 0 ? (
                      <div className="text-center text-xs text-gray-400 py-3 italic">
                        Kho hiện tại đang trống rỗng.
                      </div>
                    ) : (
                      Object.keys(examPool).map((langKey) =>
                        Object.keys(examPool[langKey] || {}).map((lvlKey) => {
                          const lvlData = examPool[langKey][lvlKey] || {};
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
                                      <div className="font-bold text-gray-700 line-clamp-1">
                                        {qText}
                                      </div>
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