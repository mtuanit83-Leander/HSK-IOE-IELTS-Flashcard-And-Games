// ============================================================================
// FILE: src/engines/bank/questionBankExcelUtils.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phase 3 (Excel, Google Sheets/Drive & GitHub)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 16:33 (GMT+7)
// NHIỆM VỤ: Động cơ I/O cho 6 Kho Đề Chuẩn (`QuestionBankExcelUtils` — 1 named
//           export duy nhất, 0 export default thừa -> Knip = 0, Cycle-free DAG
//           Tầng 4 không import ngược Tầng 5 `hooks/dataio` P3-1):
//           1. Xuất & Tải Mẫu `.xlsx` chuẩn AutoFilter động (`!autofilter` +
//              `!cols`) cho đủ 6 biến thể (EN/ZH x Vocab/Sentence/Cocoon) bằng
//              helper tải Blob nội bộ trì hoãn `URL.revokeObjectURL` 1000ms.
//           2. Smart Multi-Tab Parser: đọc mọi Tab `.xlsx`/`.xls`, CSV & JSON
//              (GitHub Static `/banks/*.json`), kiểm định Magic Bytes ZIP `PK`,
//              hỗ trợ **Cross-Realm `ArrayBuffer` / `ArrayBufferView`** qua
//              `toUint8ArraySafe` (`Ver 1.1` — an toàn tuyệt đối trên Browser,
//              Iframe, Web Worker & Vitest/jsdom) và **HTML Login Wall Detector
//              (`P3-6`)** bắt trang đăng nhập Google Sheets/Drive.
//           3. Bộ chuẩn hóa 5 biến thể URL (`resolveRemoteBankUrl`): Google
//              Sheets (`edit#gid` -> XLSX + hạ cấp GViz CSV), Google Sheets Pub
//              (`2PACX`), Google Drive (`/file/d/` & `open?id=`), GitHub `/blob/`
//              -> `raw.githubusercontent.com` (`directFirst`) và Static URL.
//           4. Cổng nhập khép kín `importBankFromFile` & `importBankFromUrl`
//              bảo đảm Hydrate cả `QuestionBankStore` & `InstantDedupLedger`,
//              gọi `saveBatch` O(N) kèm Authoritative Override Merge (`P3-8`).
// ============================================================================

import * as XLSX from 'xlsx';
import { fetchWithFallback } from '../../services/gemini/proxyFetch.js';
import { normalizeLang, normalizeBankType } from './questionBankNormalizer.js';
import {
  getBankColumns,
  itemsToExportMatrix,
  buildTemplateMatrix,
  parseSheetRowsToBankItems
} from './questionBankSchemas.js';
import { InstantDedupLedger } from './instantDedupLedger.js';
import { QuestionBankStore } from './questionBankStore.js';

// ============================================================================
// 1. HẰNG SỐ, HELPER LẤY XLSX, CROSS-REALM BYTES & TẢI BLOB TẦNG 4 (1000ms)
// ============================================================================

const REMOTE_FETCH_TIMEOUT_MS = 15000;
const BLOB_REVOKE_DELAY_MS = 1000;

/** @type {Record<'vocab' | 'sentence' | 'cocoon', string>} */
const FILE_PREFIX_BY_TYPE = {
  vocab: 'ExamBank_Vocab',
  sentence: 'ExamBank_Sentence',
  cocoon: 'ExamBank_Cocoon'
};

/**
 * Lấy thực thể thư viện SheetJS (`xlsx`) an toàn trên cả Vite Bundle & jsdom.
 * @returns {any}
 */
const getXlsxLib = () => {
  if (XLSX && XLSX.utils) return XLSX;
  if (typeof window !== 'undefined' && /** @type {any} */ (window).XLSX) {
    return /** @type {any} */ (window).XLSX;
  }
  return null;
};

/**
 * Nhận diện và chuyển đổi dữ liệu nhị phân (`ArrayBuffer` / `SharedArrayBuffer` /
 * mọi `ArrayBufferView` như `Uint8Array`, `DataView`) an toàn xuyên Realm (Ver 1.1).
 * - Trình duyệt bình thường (cùng realm): zero-copy O(1).
 * - Cross-realm (Vitest/jsdom, Iframe, Web Worker): sao chép về `Uint8Array` chuẩn
 *   của realm hiện tại để `TextDecoder`, `XLSX.read` và `Blob` không bao giờ lỗi.
 * @param {any} input
 * @returns {Uint8Array | null}
 */
const toUint8ArraySafe = (input) => {
  if (!input || typeof input !== 'object') return null;

  /** @type {Uint8Array | null} */
  let view = null;
  if (ArrayBuffer.isView(input)) {
    view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    const tag = Object.prototype.toString.call(input);
    if (tag === '[object ArrayBuffer]' || tag === '[object SharedArrayBuffer]') {
      view = new Uint8Array(input);
    }
  }

  if (!view) return null;

  if (!(view.buffer instanceof ArrayBuffer)) {
    const localCopy = new Uint8Array(view.byteLength);
    localCopy.set(view);
    return localCopy;
  }
  return view;
};

/**
 * Tạo dấu thời gian `YYYYMMDD_HHMM` cho tên file Excel xuất ra.
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
const buildExportStamp = (now = new Date()) => {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${min}`;
};

/**
 * Helper tải Blob nội bộ Tầng 4 (trì hoãn `revokeObjectURL` 1000ms cho Safari/iOS,
 * không import ngược Tầng 5 `hooks/dataio` nhằm bảo toàn DAG 1 chiều P3-1).
 * @param {Blob} blob
 * @param {string} fileName
 * @param {number} [revokeDelayMs=BLOB_REVOKE_DELAY_MS]
 * @returns {boolean}
 */
const downloadBlobSafe = (blob, fileName, revokeDelayMs = BLOB_REVOKE_DELAY_MS) => {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Bỏ qua nếu môi trường đã giải phóng sẵn URL
    }
  }, Math.max(0, Number(revokeDelayMs) || BLOB_REVOKE_DELAY_MS));
  return true;
};

// ============================================================================
// 2. BỘ CHUẨN HÓA 5 BIẾN THỂ URL (SHEETS, SHEETS PUB, DRIVE, GITHUB, STATIC)
// ============================================================================

/**
 * Phân tích và chuẩn hóa 5 biến thể đường dẫn nguồn Kho Đề từ xa (P3-6):
 * 1. Google Sheets chuẩn (`/spreadsheets/d/{ID}`): ưu tiên XLSX, dự phòng GViz CSV.
 * 2. Google Sheets Pub (`/spreadsheets/d/e/2PACX-.../pub`): ép `output=csv`.
 * 3. Google Drive (`/file/d/{ID}` hoặc `open?id={ID}`): `uc?export=download&id={ID}`.
 * 4. GitHub (`/blob/` hoặc `raw.githubusercontent.com`): tải thẳng `directFirst: true`.
 * 5. Static / Relative URL (`/banks/*.json`, `https://...`): tải thẳng `directFirst: true`.
 *
 * @param {any} rawUrl
 * @returns {{
 *   provider: 'google_sheets' | 'google_sheets_pub' | 'google_drive' | 'github_raw' | 'static_url' | 'invalid',
 *   label: string,
 *   source: 'sheet' | 'excel',
 *   urls: string[],
 *   directFirst: boolean,
 *   cleanUrl: string
 * }}
 */
const resolveRemoteBankUrl = (rawUrl) => {
  const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!cleanUrl) {
    return {
      provider: 'invalid',
      label: 'Chưa có đường dẫn',
      source: 'sheet',
      urls: [],
      directFirst: false,
      cleanUrl: ''
    };
  }

  // 1. Google Sheets Publish-to-Web (2PACX-...)
  if (/docs\.google\.com\/spreadsheets\/d\/e\/2PACX-[a-zA-Z0-9_-]+/i.test(cleanUrl)) {
    const basePub = cleanUrl.split('#')[0];
    let csvUrl = basePub;
    if (/\/pubhtml/i.test(csvUrl)) {
      csvUrl = csvUrl.replace(/\/pubhtml/i, '/pub');
    }
    if (/[?&]output=/i.test(csvUrl)) {
      csvUrl = csvUrl.replace(/([?&]output=)[^&]+/i, '$1csv');
    } else {
      csvUrl += (csvUrl.includes('?') ? '&' : '?') + 'output=csv';
    }
    return {
      provider: 'google_sheets_pub',
      label: 'Google Sheets (Pub)',
      source: 'sheet',
      urls: [csvUrl],
      directFirst: false,
      cleanUrl
    };
  }

  // 2. Google Sheets chuẩn (/spreadsheets/d/{ID}/...)
  const sheetIdMatch = cleanUrl.match(
    /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{12,})/i
  );
  if (sheetIdMatch) {
    const sheetId = sheetIdMatch[1];
    const gidMatch = cleanUrl.match(/(?:[#?&]gid=)(\d+)/i);
    const gidQuery = gidMatch ? `&gid=${gidMatch[1]}` : '';
    const xlsxUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
    const gvizCsvUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${gidQuery}`;
    return {
      provider: 'google_sheets',
      label: 'Google Sheets',
      source: 'sheet',
      urls: [xlsxUrl, gvizCsvUrl],
      directFirst: false,
      cleanUrl
    };
  }

  // 3. Google Drive (/file/d/{ID} hoặc open?id={ID} hoặc uc?id={ID})
  const driveIdMatch =
    cleanUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{12,})/i) ||
    cleanUrl.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]{12,})/i);
  if (driveIdMatch) {
    const fileId = driveIdMatch[1];
    const dlUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
    return {
      provider: 'google_drive',
      label: 'Google Drive',
      source: 'sheet',
      urls: [dlUrl],
      directFirst: false,
      cleanUrl
    };
  }

  // 4. GitHub (/blob/ -> raw.githubusercontent.com hoặc link raw sẵn có)
  const ghBlobMatch = cleanUrl.match(
    /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/blob\/([^/\s]+)\/(.+)$/i
  );
  if (ghBlobMatch) {
    const [, owner, repo, branch, filePath] = ghBlobMatch;
    const rawGhUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
    return {
      provider: 'github_raw',
      label: 'GitHub Raw',
      source: 'sheet',
      urls: [rawGhUrl],
      directFirst: true,
      cleanUrl
    };
  }
  if (/^https?:\/\/raw\.githubusercontent\.com\/.+/i.test(cleanUrl)) {
    return {
      provider: 'github_raw',
      label: 'GitHub Raw',
      source: 'sheet',
      urls: [cleanUrl],
      directFirst: true,
      cleanUrl
    };
  }

  // 5. Đường dẫn Static URL hợp lệ (`https://...`, `http://...`, hoặc tương đối `/banks/...`)
  if (/^(?:https?:\/\/|\/)[^\s]+$/i.test(cleanUrl)) {
    return {
      provider: 'static_url',
      label: 'Static URL',
      source: 'sheet',
      urls: [cleanUrl],
      directFirst: true,
      cleanUrl
    };
  }

  return {
    provider: 'invalid',
    label: 'Link không hợp lệ',
    source: 'sheet',
    urls: [],
    directFirst: false,
    cleanUrl
  };
};

// ============================================================================
// 3. TRÌNH ĐỌC ĐA ĐỊNH DẠNG (ZIP PK / MULTI-TAB / CSV / JSON) & HTML WALL DETECTOR
// ============================================================================

/**
 * Kiểm tra Magic Bytes nhị phân của tệp Excel `.xlsx` (ZIP `PK`) hoặc `.xls` (OLE2).
 * @param {Uint8Array} bytes
 * @returns {boolean}
 */
const isBinaryExcelBytes = (bytes) => {
  if (!bytes || bytes.length < 4) return false;
  const isZipPk = bytes[0] === 0x50 && bytes[1] === 0x4b; // 'P','K'
  const isOle2Xls =
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  return isZipPk || isOle2Xls;
};

/**
 * Bộ phát hiện trang HTML đăng nhập / cảnh báo quyền Google Sheets/Drive (P3-6).
 * @param {string} text
 * @returns {boolean}
 */
const isHtmlLoginOrErrorPage = (text) => {
  const head = String(text || '')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .slice(0, 600)
    .toLowerCase();
  if (!head) return false;
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    (head.includes('<html') &&
      (head.includes('accounts.google.com') ||
        head.includes('servicelogin') ||
        head.includes('google drive') ||
        head.includes('<body')))
  );
};

/**
 * Giải mã mảng byte sang chuỗi UTF-8 an toàn (tương thích Browser & Node/jsdom).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
const decodeUtf8Bytes = (bytes) => {
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      // Dự phòng nếu môi trường giới hạn cross-realm TextDecoder
    }
  }
  let str = '';
  for (let i = 0; i < bytes.length; i += 1) {
    str += String.fromCharCode(bytes[i]);
  }
  return str;
};

/**
 * Đọc toàn bộ các Tab có dữ liệu trong 1 SheetJS Workbook (Smart Multi-Tab Parser).
 * Truyền `sheetName` vào `parseSheetRowsToBankItems` để suy luận `level` khi ô trống.
 * @param {any} workbook
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {'en' | 'zh'} lang
 * @returns {Record<string, any>[]}
 */
const extractItemsFromWorkbook = (workbook, bankType, lang) => {
  const xlsxLib = getXlsxLib();
  if (!xlsxLib || !workbook || !Array.isArray(workbook.SheetNames)) return [];

  /** @type {Record<string, any>[]} */
  const collected = [];
  for (let i = 0; i < workbook.SheetNames.length; i += 1) {
    const sheetName = workbook.SheetNames[i];
    const ws = workbook.Sheets?.[sheetName];
    if (!ws) continue;
    const rawRows = xlsxLib.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      raw: true
    });
    const parsed = parseSheetRowsToBankItems(rawRows, bankType, lang, sheetName);
    if (parsed.length > 0) {
      collected.push(...parsed);
    }
  }
  return collected;
};

/**
 * Phân tích dữ liệu thô (`ArrayBuffer` / `Uint8Array` / `string`) từ file nội bộ
 * hoặc URL từ xa (XLSX, XLS, CSV, JSON) thành danh sách bản ghi Kho Đề chuẩn.
 * Hỗ trợ Cross-Realm qua `toUint8ArraySafe` (Ver 1.1) & HTML Login Wall Detector (P3-6).
 *
 * @param {ArrayBuffer | Uint8Array | string} input
 * @param {any} bankType
 * @param {any} lang
 * @returns {Record<string, any>[]}
 */
const parseBankBufferOrText = (input, bankType, lang) => {
  const safeType = normalizeBankType(bankType);
  const safeLang = normalizeLang(lang);
  const xlsxLib = getXlsxLib();

  // 1. Nhánh dữ liệu nhị phân xuyên Realm (ArrayBuffer / Uint8Array / DataView)
  const bytes = toUint8ArraySafe(input);
  if (bytes) {
    if (bytes.length === 0) return [];

    if (isBinaryExcelBytes(bytes)) {
      if (!xlsxLib) throw new Error('Thư viện đọc Excel (XLSX) chưa sẵn sàng.');
      const wb = xlsxLib.read(bytes, { type: 'array' });
      return extractItemsFromWorkbook(wb, safeType, safeLang);
    }

    return parseBankBufferOrText(decodeUtf8Bytes(bytes), safeType, safeLang);
  }

  // 2. Nhánh văn bản (JSON / CSV / phát hiện HTML Login Wall)
  const cleanText = String(input ?? '')
    .replace(/^\uFEFF/, '')
    .trim();
  if (!cleanText) return [];

  if (isHtmlLoginOrErrorPage(cleanText)) {
    throw new Error(
      'Link trả về trang đăng nhập HTML! Hãy bật quyền chia sẻ công khai ("Bất kỳ ai có đường liên kết đều có thể xem") trên Google Sheets / Drive.'
    );
  }

  // 2a. GitHub Static JSON (`Array` hoặc `{ items: [...] }` hoặc `{ data: [...] }`)
  if (cleanText.startsWith('[') || cleanText.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(cleanText);
      const list = Array.isArray(parsedJson)
        ? parsedJson
        : Array.isArray(parsedJson?.items)
          ? parsedJson.items
          : Array.isArray(parsedJson?.data)
            ? parsedJson.data
            : [];
      return list.filter((it) => it && typeof it === 'object');
    } catch {
      throw new Error('Nội dung JSON Kho Đề không hợp lệ.');
    }
  }

  // 2b. CSV / TSV (qua SheetJS để bảo toàn dấu phẩy trong ngoặc kép & tiếng Việt/Hán)
  if (!xlsxLib) throw new Error('Thư viện đọc CSV/Excel (XLSX) chưa sẵn sàng.');
  const wb = xlsxLib.read(cleanText, { type: 'string' });
  return extractItemsFromWorkbook(wb, safeType, safeLang);
};

// ============================================================================
// 4. DỰNG WORKBOOK `.xlsx` CHUẨN AUTOFILTER & ĐỌC FILE / TẢI LINK TỪ XA
// ============================================================================

/**
 * Dựng SheetJS Workbook 1 Sheet chuẩn có `!cols` độ rộng và `!autofilter` động.
 * @param {string[]} columns
 * @param {string[][]} rows
 * @param {number[]} colWidths
 * @param {string} sheetName
 * @returns {{ workbook: any, sheetName: string, rowCount: number, colCount: number, autoFilterRef: string }}
 */
const buildStyledWorkbook = (columns, rows, colWidths, sheetName) => {
  const xlsxLib = getXlsxLib();
  if (!xlsxLib) {
    throw new Error('Thư viện xuất Excel (XLSX) chưa sẵn sàng.');
  }
  const aoa = [columns, ...rows];
  const ws = xlsxLib.utils.aoa_to_sheet(aoa);
  ws['!cols'] = colWidths.map((wch) => ({ wch }));

  const lastColIdx = Math.max(0, columns.length - 1);
  const autoFilterRef = xlsxLib.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: rows.length, c: lastColIdx }
  });
  ws['!autofilter'] = { ref: autoFilterRef };

  const wb = xlsxLib.utils.book_new();
  xlsxLib.utils.book_append_sheet(wb, ws, sheetName);
  return {
    workbook: wb,
    sheetName,
    rowCount: rows.length,
    colCount: columns.length,
    autoFilterRef
  };
};

/**
 * Đọc nội dung nhị phân của đối tượng `File` / `Blob` (an toàn Cross-Realm trên jsdom).
 * @param {File | Blob} file
 * @returns {Promise<Uint8Array>}
 */
const readFileAsBytes = async (file) => {
  if (file && typeof file.arrayBuffer === 'function') {
    const rawBuf = await file.arrayBuffer();
    const bytes = toUint8ArraySafe(rawBuf);
    if (bytes) return bytes;
  }
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ đọc tệp cục bộ.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const bytes = toUint8ArraySafe(reader.result);
      if (bytes) {
        resolve(bytes);
      } else {
        reject(new Error('Không thể đọc dữ liệu nhị phân từ tệp.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Lỗi đọc tệp cục bộ.'));
    reader.readAsArrayBuffer(file);
  });
};

/**
 * Tải 1 URL bằng chiến lược `directFirst` (GitHub Raw / Static) hoặc 7 tầng Proxy
 * (`fetchWithFallback(url)` — chỉ truyền đúng 1 tham số `url` theo chữ ký `proxyFetch.js`).
 * @param {string} url
 * @param {boolean} directFirst
 * @param {(url: string, opts?: Record<string, any>) => Promise<Response>} [customFetcher]
 * @returns {Promise<ArrayBuffer>}
 */
const fetchRemotePayload = async (url, directFirst, customFetcher) => {
  if (typeof customFetcher === 'function') {
    const res = await customFetcher(url, { timeoutMs: REMOTE_FETCH_TIMEOUT_MS });
    if (!res || !res.ok) {
      throw new Error(`HTTP ${res ? res.status : 'Error'} khi tải nguồn Kho Đề.`);
    }
    return res.arrayBuffer();
  }

  /** @param {string} targetUrl */
  const fetchDirect = async (targetUrl) => {
    if (typeof fetch !== 'function') {
      throw new Error('Môi trường không hỗ trợ fetch.');
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), REMOTE_FETCH_TIMEOUT_MS) : null;
    try {
      const resp = await fetch(targetUrl, ctrl ? { signal: ctrl.signal } : undefined);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.arrayBuffer();
    } finally {
      if (tid) clearTimeout(tid);
    }
  };

  if (directFirst) {
    try {
      return await fetchDirect(url);
    } catch {
      const proxied = await fetchWithFallback(url);
      return proxied.arrayBuffer();
    }
  }

  const res = await fetchWithFallback(url);
  return res.arrayBuffer();
};

// ============================================================================
// 5. ĐỘNG CƠ I/O EXCEL & REMOTE THỐNG NHẤT (SINGLE NAMED EXPORT — KNIP = 0)
// ============================================================================

export const QuestionBankExcelUtils = {
  /**
   * Trả về danh sách tên cột chính tắc cho từng loại kho (`vocab` / `sentence` / `cocoon`).
   * @param {any} bankType
   * @returns {string[]}
   */
  getBankColumns: (bankType) => getBankColumns(bankType),

  /**
   * Phân tích và chuẩn hóa 5 biến thể đường dẫn (Google Sheets / Pub / Drive / GitHub / Static).
   * @param {any} rawUrl
   */
  resolveRemoteBankUrl: (rawUrl) => resolveRemoteBankUrl(rawUrl),

  /**
   * Đọc và phân tích dữ liệu thô (`ArrayBuffer` / `Uint8Array` / `string`) sang bản ghi chuẩn.
   * @param {ArrayBuffer | Uint8Array | string} input
   * @param {any} bankType
   * @param {any} lang
   * @returns {Record<string, any>[]}
   */
  parseBankBufferOrText: (input, bankType, lang) =>
    parseBankBufferOrText(input, bankType, lang),

  /**
   * Dựng Workbook xuất `.xlsx` chuẩn AutoFilter từ danh sách bản ghi Kho Đề.
   * @param {any[]} items
   * @param {any} bankType
   * @param {any} lang
   */
  buildExportWorkbook: (items, bankType, lang) => {
    const safeType = normalizeBankType(bankType);
    const safeLang = normalizeLang(lang);
    const { columns, rows, colWidths, sheetName } = itemsToExportMatrix(
      items,
      safeType,
      safeLang
    );
    return buildStyledWorkbook(columns, rows, colWidths, sheetName);
  },

  /**
   * Dựng Workbook mẫu Offline 1 Sheet chuẩn AutoFilter cho đủ 6 biến thể (EN/ZH x 3 Kho).
   * @param {any} bankType
   * @param {any} lang
   */
  buildTemplateWorkbook: (bankType, lang) => {
    const safeType = normalizeBankType(bankType);
    const safeLang = normalizeLang(lang);
    const { columns, rows, colWidths, sheetName } = buildTemplateMatrix(
      safeType,
      safeLang
    );
    return buildStyledWorkbook(columns, rows, colWidths, sheetName);
  },

  /**
   * Chuyển Workbook sang mảng byte `.xlsx` (`Uint8Array`) dùng cho tải xuống & Unit Test.
   * @param {any} workbook
   * @returns {Uint8Array}
   */
  workbookToUint8Array: (workbook) => {
    const xlsxLib = getXlsxLib();
    if (!xlsxLib) throw new Error('Thư viện xuất Excel (XLSX) chưa sẵn sàng.');
    const out = xlsxLib.write(workbook, { bookType: 'xlsx', type: 'array' });
    return toUint8ArraySafe(out) || new Uint8Array(out);
  },

  /**
   * Xuất 1 trong 6 Kho Đề ra file `.xlsx` (1 Sheet có cột `level` + AutoFilter) và tải xuống.
   * @param {any} lang
   * @param {any} bankType
   * @param {any[]} [customItems]
   * @returns {Promise<{ fileName: string, count: number }>}
   */
  exportBankToExcel: async (lang, bankType, customItems) => {
    const safeLang = normalizeLang(lang);
    const safeType = normalizeBankType(bankType);

    let items = Array.isArray(customItems) ? customItems : null;
    if (!items) {
      await QuestionBankStore.ensureHydrated(safeLang, safeType);
      items = QuestionBankStore.getBankItems(safeLang, safeType);
    }

    const { workbook, rowCount } = QuestionBankExcelUtils.buildExportWorkbook(
      items,
      safeType,
      safeLang
    );
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(workbook);
    const blob = new Blob([/** @type {any} */ (bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const fileName = `${FILE_PREFIX_BY_TYPE[safeType]}_${safeLang.toUpperCase()}_${buildExportStamp()}.xlsx`;

    const ok = downloadBlobSafe(blob, fileName, BLOB_REVOKE_DELAY_MS);
    if (!ok) {
      throw new Error('Trình duyệt không hỗ trợ tải xuống tệp Excel.');
    }
    return { fileName, count: rowCount };
  },

  /**
   * Tải xuống File Excel Mẫu Offline (1 Sheet chuẩn AutoFilter) cho đủ 6 biến thể.
   * @param {any} lang
   * @param {any} bankType
   * @returns {{ fileName: string, count: number }}
   */
  downloadBankTemplate: (lang, bankType) => {
    const safeLang = normalizeLang(lang);
    const safeType = normalizeBankType(bankType);
    const { workbook, rowCount } = QuestionBankExcelUtils.buildTemplateWorkbook(
      safeType,
      safeLang
    );
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(workbook);
    const blob = new Blob([/** @type {any} */ (bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const fileName = `Mau_${FILE_PREFIX_BY_TYPE[safeType]}_${safeLang.toUpperCase()}.xlsx`;

    const ok = downloadBlobSafe(blob, fileName, BLOB_REVOKE_DELAY_MS);
    if (!ok) {
      throw new Error('Trình duyệt không hỗ trợ tải xuống tệp mẫu Excel.');
    }
    return { fileName, count: rowCount };
  },

  /**
   * Nhập tệp Excel / CSV / JSON cục bộ vào đúng 1 trong 6 Kho Đề & Seed sang Sổ Tay Chống Trùng.
   * @param {File | Blob} file
   * @param {any} lang
   * @param {any} bankType
   * @param {{ source?: 'excel' | 'sheet' | 'legacy', replaceExisting?: boolean }} [options={}]
   * @returns {Promise<{ parsed: number, added: number, merged: number, skipped: number, totalAfter: number, fileName: string }>}
   */
  importBankFromFile: async (file, lang, bankType, options = {}) => {
    if (!file) throw new Error('Chưa chọn tệp dữ liệu Kho Đề.');
    const safeLang = normalizeLang(lang);
    const safeType = normalizeBankType(bankType);

    await Promise.all([
      QuestionBankStore.ensureHydrated(safeLang, safeType),
      InstantDedupLedger.ensureHydrated(safeLang)
    ]);

    const bytes = await readFileAsBytes(file);
    const parsedItems = parseBankBufferOrText(bytes, safeType, safeLang);

    if (options.replaceExisting && parsedItems.length > 0) {
      QuestionBankStore.clearBank(safeLang, safeType);
    }

    const res = QuestionBankStore.saveBatch(safeLang, safeType, parsedItems, {
      source: options.source || 'excel'
    });

    return {
      parsed: parsedItems.length,
      added: res.added,
      merged: res.merged,
      skipped: res.skipped,
      totalAfter: QuestionBankStore.getBankItems(safeLang, safeType).length,
      fileName: /** @type {any} */ (file).name || 'local_file'
    };
  },

  /**
   * Tải và gộp Kho Đề từ Link Google Sheets, Google Drive, GitHub Static hoặc Static URL.
   * Tự động hạ cấp mượt Google Sheets XLSX -> GViz CSV nếu kênh đầu lỗi/HTML Wall.
   * @param {string} rawUrl
   * @param {any} lang
   * @param {any} bankType
   * @param {{
   *   source?: 'sheet' | 'excel' | 'legacy',
   *   replaceExisting?: boolean,
   *   fetcher?: (url: string, opts?: Record<string, any>) => Promise<Response>
   * }} [options={}]
   * @returns {Promise<{
   *   parsed: number,
   *   added: number,
   *   merged: number,
   *   skipped: number,
   *   totalAfter: number,
   *   provider: string,
   *   providerLabel: string,
   *   resolvedUrl: string
   * }>}
   */
  importBankFromUrl: async (rawUrl, lang, bankType, options = {}) => {
    const safeLang = normalizeLang(lang);
    const safeType = normalizeBankType(bankType);
    const resolved = resolveRemoteBankUrl(rawUrl);

    if (resolved.provider === 'invalid' || resolved.urls.length === 0) {
      throw new Error(
        'Đường dẫn không hợp lệ! Hỗ trợ link Google Sheets, Google Drive, GitHub hoặc tệp JSON/CSV/XLSX.'
      );
    }

    await Promise.all([
      QuestionBankStore.ensureHydrated(safeLang, safeType),
      InstantDedupLedger.ensureHydrated(safeLang)
    ]);

    /** @type {Record<string, any>[] | null} */
    let parsedItems = null;
    let usedUrl = resolved.urls[0];
    /** @type {Error | null} */
    let lastError = null;

    for (let i = 0; i < resolved.urls.length; i += 1) {
      const candidateUrl = resolved.urls[i];
      try {
        const buffer = await fetchRemotePayload(
          candidateUrl,
          resolved.directFirst,
          options.fetcher
        );
        const items = parseBankBufferOrText(buffer, safeType, safeLang);
        parsedItems = items;
        usedUrl = candidateUrl;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err || 'Lỗi tải dữ liệu'));
      }
    }

    if (parsedItems === null) {
      throw lastError || new Error('Không thể tải hoặc giải mã dữ liệu từ đường dẫn.');
    }

    if (options.replaceExisting && parsedItems.length > 0) {
      QuestionBankStore.clearBank(safeLang, safeType);
    }

    const res = QuestionBankStore.saveBatch(safeLang, safeType, parsedItems, {
      source: options.source || resolved.source
    });

    return {
      parsed: parsedItems.length,
      added: res.added,
      merged: res.merged,
      skipped: res.skipped,
      totalAfter: QuestionBankStore.getBankItems(safeLang, safeType).length,
      provider: resolved.provider,
      providerLabel: resolved.label,
      resolvedUrl: usedUrl
    };
  }
};