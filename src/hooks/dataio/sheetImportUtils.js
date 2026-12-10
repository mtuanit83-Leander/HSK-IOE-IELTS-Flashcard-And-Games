// ============================================================================
// FILE 78a/100: src/hooks/dataio/sheetImportUtils.js
// NGUỒN GỐC: Tầng 6 - Block 6.3a (Data I/O — Sheet, Excel, CSV & Key Import)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:55 (GMT+7)
// NHIỆM VỤ: Trích xuất toàn bộ tiện ích chuẩn hóa dùng chung & động cơ tải dữ
//           liệu từ Google Sheets / Excel / CSV / API Key Sheet ra khỏi
//           `src/hooks/useDataIO.js` (Ver 1.3):
//           1. Bộ chuẩn hóa an toàn (`getErrorMessage`, `normalizeLang`,
//              `normalizeDataMode`, `normalizeTermKey`, `isValidMasterDataObject`,
//              `getXLSX`) phục vụ 1 chiều (DAG) cho cả cụm `src/hooks/dataio/`.
//           2. Động cơ tải 7-Proxy XLSX (`safeFetchExcel`, timeout 15s, kiểm
//              tra chữ ký ZIP `PK`) & GViz quét Batch 3x ngắt sớm chống nhân
//              bản Tab 1 (`fetchDirectGvizTabs`).
//           3. Cổng tải hợp nhất cho Master Data (`fetchMasterDataFromUrl`),
//              Sổ tay (`fetchNotebookItemsFromUrl`) & Kho API Key hỗ trợ trọn
//              vẹn `AIza*` lẫn `AQ.*` (`fetchApiKeysFromSheetUrl`).
//           Bảo toàn 100% chuẩn 0/0/0/0 Radar, 0 lỗi tsc & 0 export thừa Knip.
// ============================================================================

import * as XLSXNamespace from 'xlsx';
import { Utils } from '@/utils/helpers';
import { fetchWithFallback as serviceFetchWithFallback } from '@/services/geminiApi';

// ============================================================================
// 1. CÁC HÀM CHUẨN HÓA & TIỆN ÍCH NỀN TẢNG DÙNG CHUNG CỤM DATA I/O
// ============================================================================

/**
 * Trích xuất thông điệp lỗi an toàn từ unknown (tránh ts(18046)).
 * @param {unknown} err
 * @returns {string}
 */
export const getErrorMessage = (err) => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || String(err);
  if (
    typeof err === 'object' &&
    'message' in err &&
    typeof /** @type {any} */ (err).message === 'string'
  ) {
    return /** @type {any} */ (err).message;
  }
  return String(err);
};

/**
 * Chuẩn hóa ngôn ngữ học (chỉ hỗ trợ en | zh)
 * @param {any} val
 * @returns {'en' | 'zh'}
 */
export const normalizeLang = (val) => {
  const clean =
    typeof val === 'string'
      ? val.replace(/^["'\s]+|["'\s]+$/g, '').toLowerCase()
      : '';
  return clean === 'zh' ? 'zh' : 'en';
};

/**
 * Chuẩn hóa chế độ dữ liệu (chỉ hỗ trợ vocab | sentence)
 * @param {any} val
 * @returns {'vocab' | 'sentence'}
 */
export const normalizeDataMode = (val) => {
  const clean =
    typeof val === 'string' ? val.replace(/"/g, '').trim().toLowerCase() : '';
  return clean === 'sentence' ? 'sentence' : 'vocab';
};

/**
 * Chuẩn hóa chuỗi so khớp từ vựng (Unicode NFC, bỏ khoảng trắng thừa, chữ thường)
 * @param {any} val
 * @returns {string}
 */
export const normalizeTermKey = (val) =>
  String(val || '')
    .normalize('NFC')
    .trim()
    .toLowerCase();

/**
 * Kiểm tra đối tượng Master Data hợp lệ (Plain Object chứa ít nhất 1 mảng thẻ)
 * @param {any} obj
 * @returns {boolean}
 */
export const isValidMasterDataObject = (obj) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return Object.values(obj).some((arr) => Array.isArray(arr) && arr.length > 0);
};

/**
 * Trình lấy thư viện XLSX an toàn (Hỗ trợ cả ES Module lẫn Global Window, 0 lỗi tsc)
 * @returns {any}
 */
export const getXLSX = () => {
  const ns = /** @type {any} */ (XLSXNamespace);
  if (ns && typeof ns.read === 'function') return ns;
  if (ns?.default && typeof ns.default.read === 'function') {
    return ns.default;
  }
  if (typeof window !== 'undefined' && /** @type {any} */ (window).XLSX) {
    return /** @type {any} */ (window).XLSX;
  }
  return null;
};

// ============================================================================
// 2. BỘ NHẬN DIỆN URL, LỌC API KEY (AIza* / AQ.*) & TRÍCH XUẤT WORKBOOK
// ============================================================================

/**
 * Trình gọi fetchWithFallback an toàn (dùng ES Module trực tiếp)
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
const callFetchWithFallback = async (url, options = undefined) => {
  if (typeof serviceFetchWithFallback === 'function') {
    return options !== undefined
      ? await /** @type {any} */ (serviceFetchWithFallback)(url, options)
      : await /** @type {any} */ (serviceFetchWithFallback)(url);
  }
  return options !== undefined ? await fetch(url, options) : await fetch(url);
};

/**
 * Kiểm tra URL Google Sheets dạng xuất bản Web (/d/e/2PACX-.../pub?output=csv)
 * @param {any} rawUrl
 * @returns {boolean}
 */
const isPublishedSheetCsvUrl = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim();
  return (
    /\/d\/e\//i.test(trimmed) ||
    trimmed.includes('/pub') ||
    trimmed.includes('output=csv')
  );
};

/**
 * Trích xuất Spreadsheet ID an toàn (chặn bắt nhầm chữ "e" từ link /d/e/2PACX-...)
 * @param {any} rawUrl
 * @returns {string | null}
 */
const extractGoogleSheetId = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !trimmed.includes('docs.google.com')) return null;
  if (isPublishedSheetCsvUrl(trimmed)) return null;
  const match = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1] && match[1].length > 10) {
    return match[1];
  }
  return null;
};

/**
 * [KEY-2] Chuẩn hóa URL lấy API Key (gọt ngoặc kép rác, hỗ trợ Sheet chuẩn, Publish CSV & bảo toàn gid)
 * @param {any} rawUrl
 * @returns {string}
 */
const resolveApiKeySheetFetchUrl = (rawUrl) => {
  const trimmed = String(rawUrl || '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .trim();
  if (!trimmed) return '';
  if (trimmed.includes('/gviz/tq') || isPublishedSheetCsvUrl(trimmed)) {
    return trimmed;
  }
  const sheetId = extractGoogleSheetId(trimmed);
  if (sheetId) {
    const gidMatch = trimmed.match(/[?#&]gid=(\d+)/i);
    const gidParam = gidMatch && gidMatch[1] ? `&gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${gidParam}`;
  }
  return trimmed;
};

/**
 * [KEY-1] Kiểm tra chuỗi ứng viên có phải API Key Google/Gemini hợp lệ (hỗ trợ cả AIza* & AQ.*)
 * @param {string} token
 * @returns {boolean}
 */
const isValidApiKeyCandidate = (token) => {
  if (!token || typeof token !== 'string') return false;
  // 1. Độ dài 20..256 ký tự, chỉ gồm chữ, số, dấu chấm '.', gạch dưới '_', gạch nối '-'
  if (!/^[A-Za-z0-9._-]{20,256}$/.test(token)) return false;
  // 2. Chặn dấu chấm ở đầu/cuối hoặc dấu chấm kép ".."
  if (token.startsWith('.') || token.endsWith('.') || token.includes('..')) {
    return false;
  }
  // 3. Bắt buộc có cả chữ cái và chữ số (loại tiêu đề cột thuần chữ & chuỗi ngày giờ thuần số)
  if (!/[A-Za-z]/.test(token) || !/\d/.test(token)) return false;
  // 4. Loại bỏ tên miền / tên tệp phổ biến lỡ ghi trong Sheet
  if (
    /\.(?:com|net|org|vn|io|dev|app|gov|edu|google|csv|tsv|xlsx|xls|json|txt|html|htm|pdf|doc|docx)$/i.test(
      token
    )
  ) {
    return false;
  }
  return true;
};

/**
 * [KEY-1 + KEY-4] Bóc tách và khử trùng lặp danh sách API Key từ văn bản CSV/TSV/Text
 * @param {string} rawText
 * @returns {string[]}
 */
const extractApiKeysFromText = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return [];
  const rawTokens = rawText
    .replace(/^\uFEFF/, '')
    .split(/[\r\n,;\t\s"'()[\]{}<>]+/);

  /** @type {Set<string>} */
  const uniqueKeys = new Set();

  for (const rawToken of rawTokens) {
    const token = rawToken.trim();
    if (!token || token.includes('/')) continue;

    if (token.includes(':') || token.includes('=')) {
      const subParts = token.split(/[:=]+/);
      for (const part of subParts) {
        const cleanPart = part.trim();
        if (isValidApiKeyCandidate(cleanPart)) {
          uniqueKeys.add(cleanPart);
        }
      }
    } else if (isValidApiKeyCandidate(token)) {
      uniqueKeys.add(token);
    }
  }

  return Array.from(uniqueKeys);
};

/**
 * Kiểm tra đường dẫn trỏ tới tệp Excel (.xlsx / .xls) kể cả khi có query string
 * @param {any} rawUrl
 * @returns {boolean}
 */
const isExcelUrl = (rawUrl) =>
  /\.xlsx?(?:$|[?#])/i.test(String(rawUrl || '').trim());

/**
 * Tạo chữ ký nội dung đặc trưng cho danh sách thẻ để phát hiện GViz trả trùng Tab 1
 * @param {any} cards
 * @returns {string}
 */
const buildCardsSignature = (cards) => {
  if (!Array.isArray(cards) || cards.length === 0) return '';
  const sampleIndices = [
    0,
    1,
    2,
    Math.floor(cards.length / 2),
    cards.length - 1
  ];
  /** @type {string[]} */
  const parts = [];
  const seenIdx = new Set();
  sampleIndices.forEach((idx) => {
    if (idx >= 0 && idx < cards.length && !seenIdx.has(idx)) {
      seenIdx.add(idx);
      const c = cards[idx] || {};
      parts.push(
        `${String(c.term || '').trim()}|${String(c.definition || '').trim()}`
      );
    }
  });
  return `${cards.length}::${parts.join('||')}`;
};

/**
 * Xác định chỉ số cấp độ chuẩn (1..9) cho 1 tab trong Workbook Excel, tránh đè khóa
 * @param {string} sheetName
 * @param {number} tabIndex
 * @param {string} levelPrefix
 * @param {Record<string, any>} masterData
 * @returns {string}
 */
const resolveWorkbookLevelKey = (
  sheetName,
  tabIndex,
  levelPrefix,
  masterData
) => {
  const matchLvl = String(sheetName || '').match(/\d+/);
  if (matchLvl) {
    const parsedNum = parseInt(matchLvl[0], 10);
    if (parsedNum >= 1 && parsedNum <= 9) {
      const preferredKey = `${levelPrefix}${parsedNum}`;
      if (!masterData[preferredKey]) return preferredKey;
    }
  }
  const indexKey = `${levelPrefix}${Math.min(tabIndex + 1, 9)}`;
  if (!masterData[indexKey]) return indexKey;
  for (let slot = 1; slot <= 9; slot++) {
    const candidate = `${levelPrefix}${slot}`;
    if (!masterData[candidate]) return candidate;
  }
  return indexKey;
};

/**
 * Trích xuất tối đa 9 Tabs từ Workbook Excel thành Master Data phân theo Level
 * @param {any} workbook
 * @param {any} XLSXLib
 * @param {'en' | 'zh'} targetLang
 * @returns {{ masterData: Record<string, any>, totalCards: number, numTabs: number }}
 */
export const extractMasterDataFromWorkbook = (workbook, XLSXLib, targetLang) => {
  /** @type {Record<string, any>} */
  const masterData = {};
  let totalCards = 0;
  const levelPrefix = targetLang === 'zh' ? 'zh_level_' : 'en_level_';
  const sheetNames = Array.isArray(workbook?.SheetNames)
    ? workbook.SheetNames
    : [];
  const numTabs = Math.min(sheetNames.length, 9);

  for (let i = 0; i < numTabs; i++) {
    const sheetName = sheetNames[i];
    const sheet = workbook.Sheets?.[sheetName];
    if (!sheet) continue;
    const rows = XLSXLib.utils.sheet_to_json(sheet, { header: 1 });
    const parsedCards = Utils.convertRawRowsToCards(rows);
    if (parsedCards.length > 0) {
      const levelKey = resolveWorkbookLevelKey(
        sheetName,
        i,
        levelPrefix,
        masterData
      );
      masterData[levelKey] = parsedCards;
      totalCards += parsedCards.length;
    }
  }

  return { masterData, totalCards, numTabs };
};

/**
 * Fetch kèm timeout an toàn giúp các Proxy Node chết không treo tiến trình
 * @param {string} url
 * @param {number} [timeoutMs=15000]
 * @returns {Promise<Response>}
 */
const fetchWithTimeout = async (url, timeoutMs = 15000) => {
  if (typeof AbortController === 'undefined') {
    return await fetch(url);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

// ============================================================================
// 3. ĐỘNG CƠ TẢI DỮ LIỆU GOOGLE SHEETS (7-PROXY XLSX & GVIZ CHỐNG NHÂN BẢN TAB 1)
// ============================================================================

/**
 * Cách 1: Tải qua 7 Node Proxy (Lấy file Excel nguyên khối giữ nguyên tên & số lượng Tab)
 * @param {string} url
 * @returns {Promise<ArrayBuffer>}
 */
const safeFetchExcel = async (url) => {
  const cleanUrl = String(url || '').trim();
  const sheetId = extractGoogleSheetId(cleanUrl);
  if (!sheetId) {
    throw new Error('Link không hợp lệ. Không tìm thấy ID của Google Sheet.');
  }
  const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
  const cacheBuster = `&cb=${Date.now()}`;

  // Mạng lưới 7 Node Proxy bọc thép xuyên thủng CORS
  const proxies = [
    { name: 'Direct', url: exportUrl },
    {
      name: 'AllOrigins',
      url: `https://api.allorigins.win/raw?url=${encodeURIComponent(
        exportUrl + cacheBuster
      )}`
    },
    {
      name: 'CorsProxyIO',
      url: `https://corsproxy.io/?${encodeURIComponent(
        exportUrl + cacheBuster
      )}`
    },
    {
      name: 'ThingProxy',
      url: `https://thingproxy.freeboard.io/fetch/${exportUrl}`
    },
    {
      name: 'CodeTabs',
      url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(
        exportUrl
      )}`
    },
    {
      name: 'CorsAnywhere',
      url: `https://cors-anywhere.herokuapp.com/${exportUrl}`
    },
    { name: 'CorsSH', url: `https://proxy.cors.sh/${exportUrl}` }
  ];

  for (const proxy of proxies) {
    try {
      const res = await fetchWithTimeout(proxy.url, 15000);
      if (!res || !res.ok) throw new Error(`HTTP ${res?.status || 'ERR'}`);
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength < 100) {
        throw new Error('File quá nhỏ, lỗi chặn kết nối.');
      }
      const header = new Uint8Array(buffer).subarray(0, 2);
      // Kiểm tra chữ ký ZIP (PK) của định dạng .xlsx
      if (header[0] !== 0x50 || header[1] !== 0x4b) {
        throw new Error(
          "LỖI QUYỀN TRUY CẬP: Hãy chắc chắn Link Google Sheet của bạn đã bật quyền 'Bất kỳ ai có liên kết' (Anyone with the link)."
        );
      }
      return buffer;
    } catch (e) {
      const errMsg = getErrorMessage(e);
      console.warn(
        `[Excel Proxy Fallback] ${proxy.name} thất bại, thử node tiếp theo...`
      );
      if (errMsg.includes('LỖI QUYỀN TRUY CẬP')) throw e;
    }
  }
  throw new Error('Mạng bị chặn Proxy. Sẽ tự động chuyển sang GViz...');
};

/**
 * Cách 2: Quét từng Tab trực tiếp bằng Google GViz có Bộ lọc Chữ ký, Batch 3x & Ngắt sớm
 * @param {string} sheetId
 * @param {any} targetLang
 * @returns {Promise<{ masterData: Record<string, any>, totalCards: number, flatItems: any[] }>}
 */
const fetchDirectGvizTabs = async (sheetId, targetLang) => {
  /** @type {any[]} */
  let allNewItems = [];
  /** @type {Record<string, any>} */
  const masterDataObj = {};
  let total = 0;
  const safeLang = normalizeLang(targetLang);
  const levelPrefix = safeLang === 'zh' ? 'zh_level_' : 'en_level_';

  /**
   * Trả về 3 trạng thái rõ ràng để phân biệt Tab trống vs Sheet bị khóa Private (HTML/HTTP error)
   * @param {string} gvizUrl
   * @returns {Promise<{ status: 'ok' | 'empty_csv' | 'blocked', cards: any[] | null }>}
   */
  const fetchTabDetailedByUrl = async (gvizUrl) => {
    try {
      const res = await callFetchWithFallback(gvizUrl);
      if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
        return { status: 'blocked', cards: null };
      }
      const text = await res.text();
      const trimmedText = String(text || '').trim();
      if (!trimmedText || trimmedText.startsWith('<')) {
        return { status: 'blocked', cards: null };
      }
      const parsed = Utils.parseAndMapCSV(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { status: 'ok', cards: parsed };
      }
      return { status: 'empty_csv', cards: [] };
    } catch {
      return { status: 'blocked', cards: null };
    }
  };

  /**
   * @param {string} sheetName
   */
  const fetchTabDetailed = async (sheetName) => {
    const encodedName = encodeURIComponent(sheetName);
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodedName}`;
    return await fetchTabDetailedByUrl(gvizUrl);
  };

  // Bước 0: Thăm dò Tab mặc định — nếu bị khóa quyền (Private/HTML), ngắt tức thì với 0 request thừa
  const defaultUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv`;
  const defaultRes = await fetchTabDetailedByUrl(defaultUrl);
  if (defaultRes.status === 'blocked') {
    return { masterData: masterDataObj, totalCards: 0, flatItems: [] };
  }
  /** @type {any[] | null} */
  const defaultCards = defaultRes.status === 'ok' ? defaultRes.cards : null;
  const defaultSig = buildCardsSignature(defaultCards);

  /**
   * Mẫu đặt tên Tab phổ biến theo ngôn ngữ
   * @param {number} idx
   * @returns {Array<{ id: string, name: string }>}
   */
  const getCandidatePatterns = (idx) => {
    const pad = idx < 10 ? `0${idx}` : `${idx}`;
    if (safeLang === 'zh') {
      return [
        { id: 'hsk_space', name: `HSK ${idx}` },
        { id: 'hsk_tight', name: `HSK${idx}` },
        { id: 'hsk_pad', name: `HSK${pad}` },
        { id: 'level_pad', name: `Level${pad}` },
        { id: 'level_space', name: `Level ${idx}` },
        { id: 'level_tight', name: `Level${idx}` },
        { id: 'sheet_tight', name: `Sheet${idx}` },
        { id: 'sheet_space', name: `Sheet ${idx}` }
      ];
    }
    return [
      { id: 'level_pad', name: `Level${pad}` },
      { id: 'level_space', name: `Level ${idx}` },
      { id: 'level_tight', name: `Level${idx}` },
      { id: 'lop_space', name: `Lớp ${idx}` },
      { id: 'grade_space', name: `Grade ${idx}` },
      { id: 'sheet_tight', name: `Sheet${idx}` },
      { id: 'sheet_space', name: `Sheet ${idx}` }
    ];
  };

  const seenSignatures = new Set();
  /** @type {string | null} */
  let matchedPatternId = null;
  let consecutiveMisses = 0;
  const BATCH_SIZE = 3;

  /**
   * @param {number} levelIdx
   * @param {any[] | null} cards
   * @returns {string | null}
   */
  const isAcceptedForLevel = (levelIdx, cards) => {
    if (!Array.isArray(cards) || cards.length === 0) return null;
    const sig = buildCardsSignature(cards);
    if (
      levelIdx > 1 &&
      (seenSignatures.has(sig) || (defaultSig && sig === defaultSig))
    ) {
      return null;
    }
    return sig;
  };

  for (let i = 1; i <= 9; i++) {
    const candidates = getCandidatePatterns(i);
    /** @type {{ candidate: { id: string, name: string }, cards: any[], sig: string } | null} */
    let foundEntry = null;

    // Ưu tiên bắn 1 request duy nhất cho mẫu tên tab vừa khớp ở vòng trước
    let remainingCandidates = candidates;
    if (matchedPatternId) {
      const preferred = candidates.find((c) => c.id === matchedPatternId);
      if (preferred) {
        const prefRes = await fetchTabDetailed(preferred.name);
        if (prefRes.status === 'ok' && prefRes.cards) {
          const acceptedSig = isAcceptedForLevel(i, prefRes.cards);
          if (acceptedSig) {
            foundEntry = {
              candidate: preferred,
              cards: prefRes.cards,
              sig: acceptedSig
            };
          }
        }
        remainingCandidates = candidates.filter(
          (c) => c.id !== matchedPatternId
        );
      }
    }

    // Quét các mẫu còn lại theo batch nhỏ 3 request song song (tăng tốc 3-5x, tránh rate-limit 429)
    if (!foundEntry) {
      for (let b = 0; b < remainingCandidates.length; b += BATCH_SIZE) {
        const batch = remainingCandidates.slice(b, b + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (candidate) => ({
            candidate,
            res: await fetchTabDetailed(candidate.name)
          }))
        );

        for (const item of batchResults) {
          if (item.res.status !== 'ok' || !item.res.cards) continue;
          const acceptedSig = isAcceptedForLevel(i, item.res.cards);
          if (acceptedSig) {
            foundEntry = {
              candidate: item.candidate,
              cards: item.res.cards,
              sig: acceptedSig
            };
            break;
          }
        }

        if (foundEntry) break;
      }
    }

    if (foundEntry) {
      consecutiveMisses = 0;
      seenSignatures.add(foundEntry.sig);
      if (i > 1) {
        matchedPatternId = foundEntry.candidate.id;
      }
      masterDataObj[`${levelPrefix}${i}`] = foundEntry.cards;
      total += foundEntry.cards.length;
      allNewItems = allNewItems.concat(foundEntry.cards);
    } else if (i >= 2) {
      consecutiveMisses += 1;
      // Dừng sớm nếu 2 cấp độ liên tiếp không có tab mới khác Tab 1
      if (consecutiveMisses >= 2) {
        break;
      }
    }
  }

  // Fallback cuối cùng nếu Sheet chỉ có 1 tab tên tùy chỉnh (VD: "Trang tính 1", "Data")
  if (total === 0 && defaultCards && defaultCards.length > 0) {
    masterDataObj[`${levelPrefix}1`] = defaultCards;
    total = defaultCards.length;
    allNewItems = [...defaultCards];
  }

  return {
    masterData: masterDataObj,
    totalCards: total,
    flatItems: allNewItems
  };
};

// ============================================================================
// 4. CỔNG TẢI HỢP NHẤT CHO MASTER DATA, SỔ TAY & KHO API KEY
// ============================================================================

/**
 * Tải Master Data 9 Levels từ đường dẫn Google Sheets, tệp Excel hoặc CSV/Publish CSV
 * @param {string} cleanUrl
 * @param {'en' | 'zh'} importLang
 * @param {() => void} [onProxyFallbackInfo]
 * @returns {Promise<{ masterData: Record<string, any>, totalCards: number }>}
 */
export const fetchMasterDataFromUrl = async (
  cleanUrl,
  importLang,
  onProxyFallbackInfo = undefined
) => {
  const levelPrefix = importLang === 'zh' ? 'zh_level_' : 'en_level_';
  /** @type {Record<string, any>} */
  let masterData = {};
  let totalCards = 0;
  const XLSXLib = getXLSX();
  const sheetId = extractGoogleSheetId(cleanUrl);

  if (sheetId) {
    let useGvizFallback = false;

    try {
      const buffer = await safeFetchExcel(cleanUrl);
      if (!XLSXLib) throw new Error('Thư viện XLSX chưa được tải');
      const workbook = XLSXLib.read(buffer, { type: 'array' });
      const extracted = extractMasterDataFromWorkbook(
        workbook,
        XLSXLib,
        importLang
      );
      masterData = extracted.masterData;
      totalCards = extracted.totalCards;
    } catch (err) {
      const errMsg = getErrorMessage(err);
      if (errMsg.includes('LỖI QUYỀN TRUY CẬP')) {
        throw err;
      }
      console.warn('Proxy XLSX Failed, fallback to GViz:', errMsg);
      useGvizFallback = true;
    }

    if (useGvizFallback) {
      if (typeof onProxyFallbackInfo === 'function') {
        onProxyFallbackInfo();
      }
      const { masterData: gvizData, totalCards: gvizTotal } =
        await fetchDirectGvizTabs(sheetId, importLang);
      if (gvizTotal > 0) {
        masterData = gvizData;
        totalCards = gvizTotal;
      } else {
        throw new Error(
          'Không thể tải file (File chưa được chia sẻ Public).'
        );
      }
    }
  } else if (isExcelUrl(cleanUrl)) {
    const res = await callFetchWithFallback(cleanUrl);
    if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
      throw new Error(
        `Không thể tải tệp Excel (HTTP ${res?.status || 'ERR'})`
      );
    }
    const arrayBuffer = await res.arrayBuffer();
    if (!XLSXLib) throw new Error('Thư viện XLSX chưa được tải');
    const workbook = XLSXLib.read(arrayBuffer, { type: 'array' });
    const extracted = extractMasterDataFromWorkbook(
      workbook,
      XLSXLib,
      importLang
    );
    masterData = extracted.masterData;
    totalCards = extracted.totalCards;
  } else {
    // Hỗ trợ link CSV trực tiếp và link Google Sheets Publish-to-Web (/d/e/2PACX-.../pub?output=csv)
    const res = await callFetchWithFallback(cleanUrl);
    if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
      throw new Error(`Không thể tải tệp CSV (HTTP ${res?.status || 'ERR'})`);
    }
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) {
      throw new Error(
        'Đường dẫn trả về HTML thay vì dữ liệu CSV (Kiểm tra lại quyền chia sẻ Public).'
      );
    }
    const parsedCards = Utils.parseAndMapCSV(text);
    if (parsedCards.length > 0) {
      masterData[`${levelPrefix}1`] = parsedCards;
      totalCards = parsedCards.length;
    }
  }

  return { masterData, totalCards };
};

/**
 * Tải danh sách thẻ phẳng từ Google Sheets / Excel / CSV để gộp vào Sổ tay
 * @param {string} cleanUrl
 * @param {'en' | 'zh'} targetLang
 * @returns {Promise<any[]>}
 */
export const fetchNotebookItemsFromUrl = async (cleanUrl, targetLang) => {
  /** @type {any[]} */
  let allNewItems = [];
  const XLSXLib = getXLSX();
  const sheetId = extractGoogleSheetId(cleanUrl);

  if (sheetId) {
    let useGvizFallback = false;

    try {
      const buffer = await safeFetchExcel(cleanUrl);
      if (!XLSXLib) throw new Error('Thư viện XLSX chưa được tải');
      const workbook = XLSXLib.read(buffer, { type: 'array' });
      for (let i = 0; i < workbook.SheetNames.length; i++) {
        const sheetName = workbook.SheetNames[i];
        const rows = XLSXLib.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1
        });
        const parsedCards = Utils.convertRawRowsToCards(rows);
        allNewItems = allNewItems.concat(parsedCards);
      }
    } catch (err) {
      const errMsg = getErrorMessage(err);
      if (errMsg.includes('LỖI QUYỀN TRUY CẬP')) {
        throw err;
      }
      useGvizFallback = true;
    }

    if (useGvizFallback) {
      const { flatItems } = await fetchDirectGvizTabs(sheetId, targetLang);
      if (flatItems.length > 0) {
        allNewItems = flatItems;
      } else {
        throw new Error(
          'Không thể tải file (File chưa được chia sẻ Public).'
        );
      }
    }
  } else if (isExcelUrl(cleanUrl)) {
    // Hỗ trợ tải trực tiếp link .xlsx ngoài (không qua safeFetchExcel vốn chỉ dành cho Google Sheet ID)
    const res = await callFetchWithFallback(cleanUrl);
    if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
      throw new Error(`HTTP ${res?.status || 'ERR'}`);
    }
    const buffer = await res.arrayBuffer();
    if (!XLSXLib) throw new Error('Thư viện XLSX chưa được tải');
    const workbook = XLSXLib.read(buffer, { type: 'array' });
    for (let i = 0; i < workbook.SheetNames.length; i++) {
      const sheetName = workbook.SheetNames[i];
      const rows = XLSXLib.utils.sheet_to_json(workbook.Sheets[sheetName], {
        header: 1
      });
      const parsedCards = Utils.convertRawRowsToCards(rows);
      allNewItems = allNewItems.concat(parsedCards);
    }
  } else {
    const res = await callFetchWithFallback(cleanUrl);
    if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
      throw new Error(`HTTP ${res?.status || 'ERR'}`);
    }
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) {
      throw new Error('Dữ liệu trả về không phải CSV hợp lệ.');
    }
    allNewItems = Utils.parseAndMapCSV(text);
  }

  return allNewItems;
};

/**
 * [KEY-2 + KEY-3 + KEY-4] Tải và bóc tách danh sách API Key (AIza* & AQ.*) từ Google Sheet
 * @param {string} cleanUrl
 * @returns {Promise<{ fetchedValidCsv: boolean, sawBlockedHtml: boolean, keys: string[] }>}
 */
export const fetchApiKeysFromSheetUrl = async (cleanUrl) => {
  let text = '';
  let fetchedValidCsv = false;
  let sawBlockedHtml = false;
  /** @type {string[]} */
  const candidateUrls = [];

  const resolvedUrl = resolveApiKeySheetFetchUrl(cleanUrl);
  if (resolvedUrl) candidateUrls.push(resolvedUrl);
  if (cleanUrl && cleanUrl !== resolvedUrl) candidateUrls.push(cleanUrl);

  for (const targetUrl of candidateUrls) {
    try {
      const res = await callFetchWithFallback(targetUrl);
      if (!res || (typeof res.ok === 'boolean' && !res.ok)) {
        continue;
      }
      const fetchedText = await res.text();
      const trimmedText = String(fetchedText || '').trim();
      if (!trimmedText) continue;
      if (trimmedText.startsWith('<')) {
        sawBlockedHtml = true;
        continue;
      }
      text = fetchedText;
      fetchedValidCsv = true;
      break;
    } catch (e) {
      console.warn('API Key Sheet Fetch failed:', getErrorMessage(e));
    }
  }

  return {
    fetchedValidCsv,
    sawBlockedHtml,
    keys: fetchedValidCsv ? extractApiKeysFromText(text) : []
  };
};