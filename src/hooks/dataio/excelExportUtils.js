// ============================================================================
// FILE 78b/100: src/hooks/dataio/excelExportUtils.js
// NGUỒN GỐC: Tầng 6 - Block 6.3b (Data I/O — Excel, CSV Reader, TSV & Export)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:58 (GMT+7)
// NHIỆM VỤ: Trích xuất toàn bộ tiện ích đọc/xuất tệp cục bộ, sao chép Clipboard
//           TSV, mở bảng tính mẫu & tải Blob an toàn ra khỏi `useDataIO.js`:
//           1. Đọc tệp cục bộ (.xlsx / .xls / .csv / .tsv / .txt) bằng
//              `FileReader` thành cấu trúc Master Data 9 Levels (`readLocalCardsFile`).
//           2. Xuất danh sách thẻ ra tệp Excel `.xlsx` (`exportCardsToExcel`).
//           3. Sao chép văn bản & TSV vào Clipboard có fallback `execCommand`
//              an toàn (`secureCopyText`, `copyCardsAsTsv`).
//           4. Mở Google Sheet mẫu cô lập tab ngoài (`openTemplateSheetWindow`)
//              và tải Blob trì hoãn `URL.revokeObjectURL` 1000ms cho Safari/iOS
//              (`triggerBlobDownload` dùng chung với `backupRestoreUtils.js`).
//           Bảo toàn 100% chuẩn 0/0/0/0 Radar, 0 lỗi tsc & 0 export thừa Knip.
// ============================================================================

import { DEFAULT_API_KEY_SHEET } from '@/config/constants';
import { Utils } from '@/utils/helpers';
import {
  getErrorMessage,
  normalizeLang,
  getXLSX,
  extractMasterDataFromWorkbook
} from './sheetImportUtils';

/**
 * @typedef {Object} DataIoFeedbackCallbacks
 * @property {(key: string) => string} [t]
 * @property {(msg: string, type?: string) => void} [showToast]
 */

// ============================================================================
// 1. SAO CHÉP CLIPBOARD & XUẤT TSV AN TOÀN
// ============================================================================

/**
 * Fallback sao chép vào Clipboard bằng `<textarea>` ẩn khi trình duyệt không hỗ trợ Clipboard API
 * @param {string} text
 * @param {DataIoFeedbackCallbacks} [callbacks={}]
 * @returns {boolean}
 */
const fallbackCopyText = (text, callbacks = {}) => {
  const { showToast, t } = callbacks;
  if (typeof document === 'undefined' || !document.body) {
    if (typeof showToast === 'function') {
      showToast('Trình duyệt chặn copy. Hãy copy thủ công.', 'error');
    }
    return false;
  }

  /** @type {HTMLTextAreaElement | null} */
  let textArea = null;
  try {
    textArea = document.createElement('textarea');
    textArea.value = String(text ?? '');
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    textArea.style.top = '0';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    if (successful) {
      if (typeof showToast === 'function') {
        showToast(
          typeof t === 'function' ? t('syncSuccess') : 'Đã sao chép!'
        );
      }
      return true;
    }
    if (typeof showToast === 'function') {
      showToast('Trình duyệt chặn copy. Hãy copy thủ công.', 'error');
    }
    return false;
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('Lỗi copy: ' + getErrorMessage(err), 'error');
    }
    return false;
  } finally {
    if (textArea && textArea.parentNode) {
      textArea.parentNode.removeChild(textArea);
    }
  }
};

/**
 * Sao chép chuỗi văn bản vào Clipboard (ưu tiên `navigator.clipboard` trong Secure Context)
 * @param {string} text
 * @param {DataIoFeedbackCallbacks} [callbacks={}]
 */
export const secureCopyText = (text, callbacks = {}) => {
  const { showToast, t } = callbacks;
  const safeText = String(text ?? '');

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof window !== 'undefined' &&
    window.isSecureContext
  ) {
    navigator.clipboard
      .writeText(safeText)
      .then(() => {
        if (typeof showToast === 'function') {
          showToast(
            typeof t === 'function' ? t('syncSuccess') : 'Đã sao chép!'
          );
        }
      })
      .catch(() => fallbackCopyText(safeText, callbacks));
  } else {
    fallbackCopyText(safeText, callbacks);
  }
};

/**
 * Chuyển danh sách thẻ sang định dạng TSV 10 cột sạch xuống dòng rồi sao chép vào Clipboard
 * @param {any[]} dataToCopy
 * @param {string} [emptyMessage='Không có dữ liệu!']
 * @param {DataIoFeedbackCallbacks} [callbacks={}]
 * @returns {boolean}
 */
export const copyCardsAsTsv = (
  dataToCopy,
  emptyMessage = 'Không có dữ liệu!',
  callbacks = {}
) => {
  const { showToast } = callbacks;
  const tsv = Utils.jsonToTsv(dataToCopy);
  if (!tsv) {
    if (typeof showToast === 'function') {
      showToast(emptyMessage, 'warning');
    }
    return false;
  }
  secureCopyText(tsv, callbacks);
  return true;
};

// ============================================================================
// 2. ĐỌC TỆP EXCEL / CSV CỤC BỘ & XUẤT TỆP EXCEL
// ============================================================================

/**
 * Đọc tệp cục bộ (.xlsx / .xls / .csv / .tsv / .txt) thành Master Data phân theo Level
 * @param {File} file
 * @param {'en' | 'zh'} importLang
 * @returns {Promise<{ masterData: Record<string, any>, totalCards: number, numTabs: number, isCsvFile: boolean }>}
 */
export const readLocalCardsFile = (file, importLang) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Không tìm thấy tệp để đọc'));
      return;
    }
    if (typeof FileReader === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ đọc tệp cục bộ'));
      return;
    }

    const safeLang = normalizeLang(importLang);
    const isCsvFile = /\.(?:csv|tsv|txt)$/i.test(file.name || '');
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        /** @type {Record<string, any>} */
        let masterData = {};
        let totalCards = 0;
        let numTabs = 1;
        const resultData = evt?.target?.result;

        if (isCsvFile) {
          const text = typeof resultData === 'string' ? resultData : '';
          const parsedCards = Utils.parseAndMapCSV(text);
          if (parsedCards.length > 0) {
            const levelPrefix = safeLang === 'zh' ? 'zh_level_' : 'en_level_';
            masterData[`${levelPrefix}1`] = parsedCards;
            totalCards = parsedCards.length;
          }
        } else {
          const XLSXLib = getXLSX();
          if (!XLSXLib) throw new Error('Thư viện XLSX chưa được tải');
          if (!resultData) throw new Error('Nội dung tệp Excel bị trống');
          const wb = XLSXLib.read(resultData, { type: 'array' });
          const extracted = extractMasterDataFromWorkbook(
            wb,
            XLSXLib,
            safeLang
          );
          masterData = extracted.masterData;
          totalCards = extracted.totalCards;
          numTabs = extracted.numTabs;
        }

        resolve({ masterData, totalCards, numTabs, isCsvFile });
      } catch (err) {
        reject(new Error('Lỗi đọc file: ' + getErrorMessage(err)));
      }
    };

    reader.onerror = () => {
      reject(new Error('Lỗi đọc tệp từ thiết bị!'));
    };

    try {
      if (isCsvFile) {
        reader.readAsText(file);
      } else {
        reader.readAsArrayBuffer(file);
      }
    } catch (syncErr) {
      reject(
        new Error('Không thể khởi tạo trình đọc tệp: ' + getErrorMessage(syncErr))
      );
    }
  });
};

/**
 * Xuất danh sách thẻ hiện tại ra tệp Excel (.xlsx)
 * @param {any[]} dataToExport
 * @param {any} activeLang
 * @returns {{ ok: boolean, reason?: 'missing_xlsx' | 'empty_data', message?: string, fileName?: string, count?: number }}
 */
export const exportCardsToExcel = (dataToExport, activeLang) => {
  const safeLang = normalizeLang(activeLang);
  const XLSXLib = getXLSX();
  if (!XLSXLib) {
    return {
      ok: false,
      reason: 'missing_xlsx',
      message: 'Thư viện Excel chưa sẵn sàng!'
    };
  }
  if (!Array.isArray(dataToExport) || dataToExport.length === 0) {
    return {
      ok: false,
      reason: 'empty_data',
      message: 'Không có dữ liệu để xuất Excel!'
    };
  }

  const fileName = `flashcards_${safeLang}_${Date.now()}.xlsx`;
  const ws = XLSXLib.utils.json_to_sheet(dataToExport);
  const wb = XLSXLib.utils.book_new();
  XLSXLib.utils.book_append_sheet(wb, ws, 'Flashcards');
  XLSXLib.writeFile(wb, fileName);

  return {
    ok: true,
    fileName,
    count: dataToExport.length
  };
};

// ============================================================================
// 3. MỞ MẪU BẢNG TÍNH & TẢI TỆP BLOB AN TOÀN TRÊN SAFARI / iOS
// ============================================================================

/**
 * [S18] Mở Google Sheet mẫu trong tab mới cô lập bằng 'noopener,noreferrer'
 * @returns {boolean}
 */
export const openTemplateSheetWindow = () => {
  const templateUrl = String(DEFAULT_API_KEY_SHEET || '').trim();
  if (templateUrl && typeof window !== 'undefined') {
    window.open(templateUrl, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
};

/**
 * [S16] Kích hoạt tải xuống tệp Blob và trì hoãn giải phóng URL 1000ms cho Safari/iOS
 * @param {Blob} blob
 * @param {string} fileName
 * @param {number} [revokeDelayMs=1000]
 * @returns {boolean}
 */
export const triggerBlobDownload = (blob, fileName, revokeDelayMs = 1000) => {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  const safeDelay =
    Number.isFinite(Number(revokeDelayMs)) && Number(revokeDelayMs) >= 0
      ? Number(revokeDelayMs)
      : 1000;

  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Bỏ qua lỗi giải phóng ObjectURL
    }
  }, safeDelay);

  return true;
};