// ============================================================================
// FILE: src/components/modals/QuestionBankLinksPanel.jsx
// NGUỒN GỐC: Tầng 6 (Components/Modals) — Phase 3 (Panel 3 Kho Đề trong LinkManager)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 09:26 (GMT+7)
// NHIỆM VỤ: Giao diện quản lý nguồn 3 Kho Đề Chuẩn (`vocab`, `sentence`, `cocoon`)
//           theo ngôn ngữ hiện hành (`en` / `zh` — R06A = 0) nhúng trực tiếp vào
//           Tab 2 của `LinkManagerModal.jsx (Ver 1.1)` mà không cần sửa `App.jsx`:
//           1. Hiển thị số câu thực tế từng kho từ `QuestionBankStore`, tự động
//              Hydrate khi mở và lắng nghe sự kiện chuẩn `fc:qbank-updated` (P3-14).
//           2. Ô dán Link hỗ trợ đủ 5 kênh (Google Sheets, Google Sheets Pub,
//              Google Drive, GitHub Raw/Blob, Static URL) kèm Badge nhận diện kênh
//              tức thì qua `QuestionBankExcelUtils.resolveRemoteBankUrl`.
//           3. Đủ 6 nút thao tác trên mỗi kho: Lưu · Mở · Tải & Gộp · Nhập File ·
//              Xuất Excel · Tải Mẫu (100% ghi storage qua `Utils.safeLocalStorageSet`
//              R05 = 0, bảng màu tĩnh JIT-safe, 1 named export duy nhất Knip = 0).
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Icons } from '../common/Icons';
import { Utils } from '../../utils/helpers';
import { QuestionBankStore } from '../../engines/bank/questionBankStore';
import { QuestionBankExcelUtils } from '../../engines/bank/questionBankExcelUtils';

const QBANK_UPDATED_EVENT = 'fc:qbank-updated';

/**
 * Chuẩn hóa ngôn ngữ học tuyệt đối về `'en'` hoặc `'zh'` (`R06A = 0`).
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
const normalizeLang = (rawLang) => {
  const s = String(rawLang || '')
    .trim()
    .toLowerCase();
  return s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('hsk')
    ? 'zh'
    : 'en';
};

/**
 * Tạo khóa lưu đường dẫn trong `localStorage` (`fc_qbank_url_{lang}_{bankType}`).
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {string}
 */
const buildBankUrlKey = (lang, bankType) => `fc_qbank_url_${lang}_${bankType}`;

/**
 * Đọc an toàn chuỗi URL đã lưu từ `localStorage` (gỡ dấu ngoặc kép JSON nếu có).
 * @param {string} key
 * @returns {string}
 */
const readStoredUrl = (key) => {
  if (!key || typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return '';
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed = JSON.parse(trimmed);
        return typeof parsed === 'string' ? parsed.trim() : '';
      } catch {
        return trimmed.replace(/^"+|"+$/g, '').trim();
      }
    }
    return trimmed;
  } catch {
    return '';
  }
};

/**
 * Gửi thông báo Toast an toàn qua callback hoặc hệ thống Toast toàn cục.
 * @param {string} msg
 * @param {string} [type='info']
 * @param {((msg: string, type?: string) => void) | undefined} [onNotify]
 */
const emitToast = (msg, type = 'info', onNotify = undefined) => {
  if (typeof onNotify === 'function') {
    onNotify(msg, type);
  } else if (
    typeof window !== 'undefined' &&
    typeof window.globalShowToast === 'function'
  ) {
    window.globalShowToast(msg, type);
  }
};

/**
 * Mở liên kết ngoài an toàn (chỉ chấp nhận `http://` hoặc `https://` + khóa tabnabbing).
 * @param {string} rawUrl
 * @param {((msg: string, type?: string) => void) | undefined} [onNotify]
 */
const openExternalBankUrl = (rawUrl, onNotify) => {
  const url = String(rawUrl || '').trim();
  if (!url) {
    emitToast('Chưa có đường dẫn để mở!', 'warning', onNotify);
    return;
  }
  if (!/^https?:\/\/.+/i.test(url)) {
    emitToast(
      'Chỉ mở được liên kết bắt đầu bằng http:// hoặc https://!',
      'warning',
      onNotify
    );
    return;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (win) {
      try {
        win.opener = null;
      } catch {
        // Cross-origin opener đã được trình duyệt cô lập
      }
    }
  }
};

/**
 * Lấy thông điệp lỗi chuỗi sạch.
 * @param {any} err
 * @returns {string}
 */
const getErrMessage = (err) =>
  err instanceof Error ? err.message : String(err || 'Lỗi không xác định');

/**
 * Cấu hình tĩnh 3 Kho Đề (100% lớp màu Tailwind tĩnh chống JIT purge).
 * @type {Array<{
 *   type: 'vocab' | 'sentence' | 'cocoon',
 *   title: string,
 *   subtitle: string,
 *   cardClass: string,
 *   titleClass: string,
 *   subClass: string,
 *   countBadgeClass: string,
 *   primaryBtnClass: string,
 *   ringClass: string
 * }>}
 */
const BANK_CARDS_META = [
  {
    type: 'vocab',
    title: 'Kho 1: Từ Vựng (Vocab)',
    subtitle: 'Quiz Từ · Match · ImageQuiz · OddOneOut · Pronunciation (15 cột)',
    cardClass: 'bg-blue-50/90 border-blue-200',
    titleClass: 'text-blue-800',
    subClass: 'text-blue-600',
    countBadgeClass: 'bg-blue-100 text-blue-700 border-blue-200',
    primaryBtnClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    ringClass: 'focus:ring-blue-200'
  },
  {
    type: 'sentence',
    title: 'Kho 2: Câu Văn & Ngữ Pháp (Sentence)',
    subtitle: 'FillBlank · SpotMistake · Scramble · Quiz Câu · Match Câu (18 cột)',
    cardClass: 'bg-emerald-50/90 border-emerald-200',
    titleClass: 'text-emerald-800',
    subClass: 'text-emerald-600',
    countBadgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    primaryBtnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    ringClass: 'focus:ring-emerald-200'
  },
  {
    type: 'cocoon',
    title: 'Kho 3: Tổ Kén Nghe–Đọc (Cocoon)',
    subtitle: 'Liên thông 2 chiều Listening <-> Reading, gom nhóm 1-N (16 cột)',
    cardClass: 'bg-amber-50/90 border-amber-200',
    titleClass: 'text-amber-800',
    subClass: 'text-amber-700',
    countBadgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    primaryBtnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    ringClass: 'focus:ring-amber-200'
  }
];

/** @type {Record<string, string>} */
const PROVIDER_BADGE_CLASSES = {
  google_sheets: 'bg-green-100 text-green-700 border-green-200',
  google_sheets_pub: 'bg-green-100 text-green-700 border-green-200',
  google_drive: 'bg-sky-100 text-sky-700 border-sky-200',
  github_raw: 'bg-slate-800 text-white border-slate-700',
  static_url: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  invalid: 'bg-red-100 text-red-700 border-red-200'
};

/**
 * Panel quản trị 3 Kho Đề Thi theo ngôn ngữ hiện hành (`en` / `zh`) đặt trong `LinkManagerModal`.
 * @param {{
 *   lang?: string,
 *   isActive?: boolean,
 *   onNotify?: (msg: string, type?: string) => void
 * }} props
 */
export const QuestionBankLinksPanel = ({
  lang = 'en',
  isActive = true,
  onNotify
}) => {
  const safeLang = normalizeLang(lang);
  const [counts, setCounts] = useState({ vocab: 0, sentence: 0, cocoon: 0 });
  const [urls, setUrls] = useState({ vocab: '', sentence: '', cocoon: '' });
  const [busyType, setBusyType] = useState(
    /** @type {'vocab' | 'sentence' | 'cocoon' | null} */ (null)
  );
  const [activeFileType, setActiveFileType] = useState(
    /** @type {'vocab' | 'sentence' | 'cocoon'} */ ('vocab')
  );

  /** @type {import('react').MutableRefObject<HTMLInputElement | null>} */
  const fileInputRef = useRef(null);

  const syncCountsFromStore = useCallback(() => {
    const stats = QuestionBankStore.getStats(safeLang);
    setCounts({
      vocab: Number(stats?.byType?.vocab) || 0,
      sentence: Number(stats?.byType?.sentence) || 0,
      cocoon: Number(stats?.byType?.cocoon) || 0
    });
  }, [safeLang]);

  // Đọc URL đã lưu & Hydrate 3 Kho của ngôn ngữ hiện hành khi mở Panel hoặc đổi lang
  useEffect(() => {
    if (!isActive) return undefined;

    setUrls({
      vocab: readStoredUrl(buildBankUrlKey(safeLang, 'vocab')),
      sentence: readStoredUrl(buildBankUrlKey(safeLang, 'sentence')),
      cocoon: readStoredUrl(buildBankUrlKey(safeLang, 'cocoon'))
    });

    let cancelled = false;
    QuestionBankStore.ensureAllHydrated(safeLang)
      .then(() => {
        if (!cancelled) syncCountsFromStore();
      })
      .catch(() => {
        if (!cancelled) syncCountsFromStore();
      });

    return () => {
      cancelled = true;
    };
  }, [isActive, safeLang, syncCountsFromStore]);

  // Tự đồng bộ khi có thay đổi từ Game / ExamPoolManagerModal (P3-14)
  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return undefined;
    const onBankUpdated = () => syncCountsFromStore();
    window.addEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
    return () => window.removeEventListener(QBANK_UPDATED_EVENT, onBankUpdated);
  }, [isActive, syncCountsFromStore]);

  /**
   * Lưu link của 1 Kho Đề vào `localStorage` qua `Utils.safeLocalStorageSet` (R05 = 0).
   * @param {'vocab' | 'sentence' | 'cocoon'} bankType
   */
  const handleSaveUrl = (bankType) => {
    const clean = String(urls[bankType] || '').trim();
    const key = buildBankUrlKey(safeLang, bankType);
    const saved = Utils.safeLocalStorageSet(key, clean || null);
    if (saved) {
      setUrls((prev) => ({ ...prev, [bankType]: clean }));
      emitToast(
        clean ? 'Đã lưu đường dẫn nguồn Kho Đề!' : 'Đã xóa đường dẫn đã lưu!',
        'success',
        onNotify
      );
    } else {
      emitToast('Không thể lưu đường dẫn (bộ nhớ trình duyệt bị chặn).', 'error', onNotify);
    }
  };

  /**
   * Tải & gộp Kho Đề từ Google Sheets / Google Drive / GitHub Raw / Static URL.
   * @param {'vocab' | 'sentence' | 'cocoon'} bankType
   */
  const handleSyncFromUrl = async (bankType) => {
    const targetUrl = String(urls[bankType] || '').trim();
    if (!targetUrl) {
      emitToast('Vui lòng dán link Google Sheets, Drive hoặc GitHub trước!', 'warning', onNotify);
      return;
    }
    setBusyType(bankType);
    try {
      const res = await QuestionBankExcelUtils.importBankFromUrl(
        targetUrl,
        safeLang,
        bankType
      );
      Utils.safeLocalStorageSet(buildBankUrlKey(safeLang, bankType), targetUrl);
      syncCountsFromStore();
      emitToast(
        `${res.providerLabel}: +${res.added} mới, ${res.merged} cập nhật, ${res.skipped} bỏ qua (Tổng: ${res.totalAfter}).`,
        res.added > 0 || res.merged > 0 ? 'success' : 'warning',
        onNotify
      );
    } catch (err) {
      emitToast('Lỗi tải Kho Đề: ' + getErrMessage(err), 'error', onNotify);
    } finally {
      setBusyType(null);
    }
  };

  /**
   * Kích hoạt chọn tệp Excel / CSV / JSON cục bộ cho đúng Kho Đề đang bấm.
   * @param {'vocab' | 'sentence' | 'cocoon'} bankType
   */
  const handleTriggerImportFile = (bankType) => {
    setActiveFileType(bankType);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  /**
   * Xử lý tệp cục bộ người dùng vừa chọn.
   * @param {import('react').ChangeEvent<HTMLInputElement>} e
   */
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const bankType = activeFileType;
    setBusyType(bankType);
    try {
      const res = await QuestionBankExcelUtils.importBankFromFile(
        file,
        safeLang,
        bankType
      );
      syncCountsFromStore();
      emitToast(
        `Đã nhập ${res.fileName}: +${res.added} mới, ${res.merged} cập nhật, ${res.skipped} bỏ qua.`,
        res.added > 0 || res.merged > 0 ? 'success' : 'warning',
        onNotify
      );
    } catch (err) {
      emitToast('Lỗi nhập tệp Kho Đề: ' + getErrMessage(err), 'error', onNotify);
    } finally {
      setBusyType(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /**
   * Xuất 1 Kho Đề ra tệp `.xlsx` chuẩn AutoFilter.
   * @param {'vocab' | 'sentence' | 'cocoon'} bankType
   */
  const handleExportExcel = async (bankType) => {
    setBusyType(bankType);
    try {
      const res = await QuestionBankExcelUtils.exportBankToExcel(safeLang, bankType);
      emitToast(`Đã xuất ${res.fileName} (${res.count} dòng)!`, 'success', onNotify);
    } catch (err) {
      emitToast('Lỗi xuất Excel: ' + getErrMessage(err), 'error', onNotify);
    } finally {
      setBusyType(null);
    }
  };

  /**
   * Tải tệp Excel Mẫu Offline (1 Sheet chuẩn) cho đúng ngôn ngữ & loại kho.
   * @param {'vocab' | 'sentence' | 'cocoon'} bankType
   */
  const handleDownloadTemplate = (bankType) => {
    try {
      const res = QuestionBankExcelUtils.downloadBankTemplate(safeLang, bankType);
      emitToast(`Đã tải mẫu ${res.fileName} (${res.count} dòng mẫu)!`, 'success', onNotify);
    } catch (err) {
      emitToast('Lỗi tải mẫu Excel: ' + getErrMessage(err), 'error', onNotify);
    }
  };

  const totalBankCount = counts.vocab + counts.sentence + counts.cocoon;

  return (
    <div className="space-y-4">
      {/* Thẻ thông tin tóm tắt 3 Kho Đề theo ngôn ngữ hiện hành */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
            Thư viện Đề {safeLang === 'zh' ? 'Tiếng Trung (ZH)' : 'Tiếng Anh (EN)'}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
            Hỗ trợ Google Sheets, Google Drive, GitHub Raw/Blob &amp; tệp Excel 1 Sheet có cột{' '}
            <code className="font-mono bg-white px-1 rounded border border-slate-200">
              level
            </code>
            .
          </p>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-black text-emerald-700 leading-none">
            {totalBankCount}
          </div>
          <div className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">
            Tổng câu
          </div>
        </div>
      </div>

      {/* Input file ẩn dùng chung cho cả 3 Kho */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx, .xls, .csv, .json"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Danh sách 3 Thẻ Kho Đề */}
      {BANK_CARDS_META.map((card) => {
        const currentUrl = urls[card.type] || '';
        const trimmedUrl = currentUrl.trim();
        const urlMeta = trimmedUrl
          ? QuestionBankExcelUtils.resolveRemoteBankUrl(trimmedUrl)
          : null;
        const providerBadgeClass = urlMeta
          ? PROVIDER_BADGE_CLASSES[urlMeta.provider] || PROVIDER_BADGE_CLASSES.static_url
          : '';
        const isBusy = busyType === card.type;
        const isAnyBusy = busyType !== null;
        const itemCount = counts[card.type] || 0;
        const canOpenExternal = /^https?:\/\/.+/i.test(trimmedUrl);

        return (
          <div
            key={card.type}
            className={`p-3.5 rounded-xl border shadow-sm space-y-2.5 ${card.cardClass}`}
          >
            {/* Dòng tiêu đề + Số câu thật */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className={`text-sm font-bold leading-tight ${card.titleClass}`}>
                  {card.title}
                </div>
                <p className={`text-[11px] mt-0.5 leading-snug ${card.subClass}`}>
                  {card.subtitle}
                </p>
              </div>
              <span
                className={`shrink-0 px-2 py-0.5 text-xs font-black rounded-full border ${card.countBadgeClass}`}
              >
                {itemCount} câu
              </span>
            </div>

            {/* Ô dán Link + Badge nhận diện 5 kênh URL tức thì */}
            <div className="space-y-1.5">
              <input
                type="text"
                value={currentUrl}
                onChange={(e) =>
                  setUrls((prev) => ({ ...prev, [card.type]: e.target.value }))
                }
                disabled={isBusy}
                placeholder="Dán link Google Sheets / Drive / GitHub / .json..."
                className={`w-full p-2 border border-gray-200 rounded-lg text-xs font-mono bg-white outline-none focus:ring-2 ${card.ringClass}`}
              />
              {urlMeta && (
                <div className="flex items-center justify-between text-[10px]">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full font-bold border ${providerBadgeClass}`}
                  >
                    Kênh: {urlMeta.label}
                  </span>
                  {urlMeta.directFirst && urlMeta.provider !== 'invalid' && (
                    <span className="text-slate-500 font-medium">
                      Tải thẳng (0 Proxy)
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Dải 6 nút thao tác chuẩn */}
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => handleSaveUrl(card.type)}
                disabled={isAnyBusy}
                className="px-2 py-1.5 bg-white text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-100 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                title="Lưu đường dẫn làm mặc định"
              >
                <Icons.Save size={13} /> Lưu
              </button>

              <button
                type="button"
                onClick={() => openExternalBankUrl(currentUrl, onNotify)}
                disabled={!canOpenExternal || isAnyBusy}
                className="px-2 py-1.5 bg-orange-100 text-orange-700 border border-orange-200 rounded-lg hover:bg-orange-200 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title="Mở liên kết trong tab mới"
              >
                <Icons.ExternalLink size={13} /> Mở
              </button>

              <button
                type="button"
                onClick={() => handleSyncFromUrl(card.type)}
                disabled={!trimmedUrl || isAnyBusy}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${card.primaryBtnClass}`}
                title="Tải dữ liệu từ Link và gộp vào Kho Đề"
              >
                <Icons.RefreshCw
                  size={13}
                  className={isBusy ? 'animate-spin' : ''}
                />{' '}
                {isBusy ? 'Đang tải...' : 'Tải & Gộp'}
              </button>

              <button
                type="button"
                onClick={() => handleTriggerImportFile(card.type)}
                disabled={isAnyBusy}
                className="px-2 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                title="Nhập tệp .xlsx / .xls / .csv / .json từ máy"
              >
                <Icons.Upload size={13} /> Nhập File
              </button>

              <button
                type="button"
                onClick={() => handleExportExcel(card.type)}
                disabled={itemCount === 0 || isAnyBusy}
                className="px-2 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title="Xuất toàn bộ kho này ra tệp Excel 1 Sheet có AutoFilter"
              >
                <Icons.Download size={13} /> Xuất Excel
              </button>

              <button
                type="button"
                onClick={() => handleDownloadTemplate(card.type)}
                disabled={isAnyBusy}
                className="px-2 py-1.5 bg-slate-600 text-white rounded-lg hover:bg-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                title="Tải tệp Excel Mẫu Offline chuẩn cột cho kho này"
              >
                <Icons.Download size={13} /> Tải Mẫu
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};