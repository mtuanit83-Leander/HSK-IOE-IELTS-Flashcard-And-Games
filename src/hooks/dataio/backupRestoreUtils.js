// ============================================================================
// FILE: src/hooks/dataio/backupRestoreUtils.js
// NGUỒN GỐC: Tầng 5 (Hooks/DataIO) — Phase 3 (GC, Full Backup & Restore 25 Khóa)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 09:18 (GMT+7)
// NHIỆM VỤ: Hệ thống Dọn rác Bộ nhớ, Sao lưu & Phục hồi Toàn hệ thống gồm
//           25 khóa IndexedDB + RAM Mirror 0ms + LocalStorage (giữ nguyên 3/3
//           named exports, 0 export default thừa -> Knip = 0, sạch tsc & Radar):
//           1. Mở rộng `INDEXED_DB_KEYS` từ 17 lên 25 khóa (+6 Kho Đề
//              `fc_qbank_{en|zh}_{vocab|sentence|cocoon}` & +2 Sổ Tay Chống
//              Trùng `fc_instant_dedup_{en|zh}`), tự động bao gồm 6 khóa link
//              `fc_qbank_url_*` trong LocalStorage.
//           2. Chốt P3-2 (`exportFullBackupFile`): xả đồng bộ
//              `QuestionBankStore.flushNow()` & `InstantDedupLedger.flushNow()`
//              trước khi đọc 25 khóa IndexedDB + dự phòng đọc trực tiếp từ RAM
//              Mirror cho cả 4 Kho Master, 6 Kho Đề & 2 Sổ Tay Chống Trùng.
//           3. Chốt P3-3 & P3-13 (`restoreFullBackupFile`): gọi `resetMemory()`
//              hủy sạch timer debounce cũ trước khi phục hồi; nạp 2 Sổ Tay
//              (`hydrateFromSnapshot`) TRƯỚC 6 Kho Đề để bảo toàn 100% Sổ Đen
//              Blacklist và đồng bộ tức thì RAM Mirror trên cả Browser lẫn jsdom.
//           4. Bảo toàn tuyệt đối chốt [S17] (ngăn tái sinh `fc_lang = 'vi'` &
//              lọc sạch khóa `_vi`), trì hoãn `revokeObjectURL` 1000ms Safari/iOS.
// ============================================================================

import {
  Utils,
  setMasterDataCache,
  getMasterDataCache
} from '@/utils/helpers';
import { FcDB } from '@/services/db';
import { InstantDedupLedger } from '@/engines/bank/instantDedupLedger';
import { QuestionBankStore } from '@/engines/bank/questionBankStore';
import {
  getErrorMessage,
  isValidMasterDataObject
} from './sheetImportUtils';
import { triggerBlobDownload } from './excelExportUtils';

// ============================================================================
// 0. DANH MỤC 25 KHÓA LƯU TRỮ INDEXEDDB (4 MASTER + 13 CŨ + 6 KHO + 2 SỔ TAY)
// ============================================================================

const MASTER_DATA_KEYS = [
  'fc_master_data_en_vocab',
  'fc_master_data_en_sentence',
  'fc_master_data_zh_vocab',
  'fc_master_data_zh_sentence'
];

/** @type {Record<string, { lang: 'en' | 'zh', bankType: 'vocab' | 'sentence' | 'cocoon' }>} */
const QBANK_KEY_META = {
  fc_qbank_en_vocab: { lang: 'en', bankType: 'vocab' },
  fc_qbank_en_sentence: { lang: 'en', bankType: 'sentence' },
  fc_qbank_en_cocoon: { lang: 'en', bankType: 'cocoon' },
  fc_qbank_zh_vocab: { lang: 'zh', bankType: 'vocab' },
  fc_qbank_zh_sentence: { lang: 'zh', bankType: 'sentence' },
  fc_qbank_zh_cocoon: { lang: 'zh', bankType: 'cocoon' }
};

/** @type {Record<string, { lang: 'en' | 'zh' }>} */
const DEDUP_KEY_META = {
  fc_instant_dedup_en: { lang: 'en' },
  fc_instant_dedup_zh: { lang: 'zh' }
};

const QBANK_KEYS = Object.keys(QBANK_KEY_META);
const DEDUP_KEYS = Object.keys(DEDUP_KEY_META);
const MASTER_DATA_KEY_SET = new Set(MASTER_DATA_KEYS);

// Đủ 25 khóa dữ liệu nặng lưu trên IndexedDB (FlashcardLiteDB -> keyvaluepairs)
const INDEXED_DB_KEYS = [
  ...MASTER_DATA_KEYS,
  'fc_ai_harvest_pool',
  'fc_global_retry_bag',
  'fc_global_retry_bag_en',
  'fc_global_retry_bag_zh',
  'fc_notebook_en',
  'fc_notebook_zh',
  'fc_mastered_en',
  'fc_mastered_zh',
  'fc_incorrect_list_en',
  'fc_incorrect_list_zh',
  'fc_exam_pool',
  'fc_exam_ratio',
  'fc_user_exam_history',
  ...QBANK_KEYS,
  ...DEDUP_KEYS
];

const INDEXED_DB_KEY_SET = new Set(INDEXED_DB_KEYS);

// Các khóa tiếng Việt cũ đã khai tử (bỏ qua tuyệt đối khi sao lưu & phục hồi — [S17])
const DEPRECATED_VI_KEY_REGEX =
  /^fc_(?:data|current_level|current_topic|master_data|notebook|mastered|incorrect_list|global_retry_bag|ai_memory|qbank|qbank_url|instant_dedup)_vi(?:$|_)/;

/**
 * Lấy thực thể FcDB trực tiếp từ ES Module khi môi trường hỗ trợ IndexedDB.
 * @returns {Promise<any>}
 */
const getReadyDbInstance = async () => {
  if (typeof indexedDB === 'undefined' || !FcDB) return null;
  try {
    if (typeof FcDB.init === 'function') {
      await FcDB.init();
    }
    return FcDB;
  } catch (err) {
    console.warn('[DataIO] IndexedDB không sẵn sàng:', getErrorMessage(err));
    return null;
  }
};

/**
 * [S17] Chuẩn hóa giá trị khóa `fc_lang` để ngăn tái sinh ngôn ngữ `'vi'` đã khai tử.
 * @param {any} rawVal
 * @returns {any}
 */
const sanitizeLegacyLangValue = (rawVal) => {
  const cleanLang = String(rawVal || '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .toLowerCase();
  if (cleanLang === 'vi') {
    return JSON.stringify('en');
  }
  return rawVal;
};

/**
 * Tạo dấu thời gian `YYYYMMDD_HHMM` cho tên tệp sao lưu.
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
const buildBackupTimestamp = (now = new Date()) => {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${min}`;
};

/**
 * Kiểm tra đối tượng Plain Object hợp lệ (không phải null, không phải Array).
 * @param {any} val
 * @returns {boolean}
 */
const isPlainObject = (val) =>
  Boolean(val && typeof val === 'object' && !Array.isArray(val));

/**
 * Parse an toàn giá trị có thể ở dạng JSON string hoặc object sẵn.
 * @param {any} rawVal
 * @returns {any}
 */
const parseStoredValueSafe = (rawVal) => {
  if (typeof rawVal !== 'string') return rawVal;
  try {
    return JSON.parse(rawVal);
  } catch {
    return rawVal;
  }
};

/**
 * Xóa an toàn 1 khóa thừa trên localStorage (chống lỗi khi trình duyệt chặn Storage).
 * @param {string} key
 */
const safeRemoveLocalStorageKey = (key) => {
  if (typeof localStorage === 'undefined' || !key) return;
  try {
    if (localStorage.getItem(key) !== null) {
      localStorage.removeItem(key);
    }
  } catch {
    // Bỏ qua lỗi xóa storage
  }
};

/**
 * Đọc nội dung văn bản UTF-8 từ `File` / `Blob` (hỗ trợ cả Browser & Vitest/jsdom).
 * @param {File | Blob} file
 * @returns {Promise<string>}
 */
const readFileAsTextSafe = async (file) => {
  if (file && typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ đọc tệp sao lưu'));
      return;
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      resolve(typeof evt?.target?.result === 'string' ? evt.target.result : '');
    };
    reader.onerror = (err) => {
      reject(err || new Error('FileReader error'));
    };
    try {
      reader.readAsText(file);
    } catch (syncErr) {
      reject(syncErr);
    }
  });
};

// ============================================================================
// 1. HỆ THỐNG DỌN RÁC BỘ NHỚ (GARBAGE COLLECTION — R05 = 0)
// ============================================================================

/**
 * Dọn rác localStorage an toàn:
 * - Xóa bản sao Master Data / Kho Đề / Sổ Tay Chống Trùng thừa còn sót trên localStorage.
 * - Dọn phiên game quá 3 ngày & cắt gọn lịch sử AI Chat (> 20 tin).
 * - Kích hoạt chế độ khẩn cấp nếu tổng dung lượng localStorage vượt 4MB.
 */
export const runStorageGarbageCollector = () => {
  if (typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

    // Dọn các bản Master Data cũ còn sót trên localStorage nếu đã có trong RAM Mirror / IndexedDB
    MASTER_DATA_KEYS.forEach((mKey) => {
      try {
        if (getMasterDataCache(mKey, null)) {
          safeRemoveLocalStorageKey(mKey);
        }
      } catch {
        // Bỏ qua lỗi xóa storage
      }
    });

    // Đảm bảo 6 Kho Đề & 2 Sổ Tay Chống Trùng không bao giờ đọng rác trên localStorage
    QBANK_KEYS.forEach(safeRemoveLocalStorageKey);
    DEDUP_KEYS.forEach(safeRemoveLocalStorageKey);

    let totalSize = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      totalSize += key.length + (localStorage.getItem(key) || '').length;
    }

    const isEmergency = totalSize > 4 * 1024 * 1024;
    const sessionsStr = localStorage.getItem('fc_game_sessions');

    if (sessionsStr) {
      try {
        let sessions = JSON.parse(sessionsStr);
        let sessionChanged = false;

        if (!isPlainObject(sessions)) {
          sessions = {};
          sessionChanged = true;
        } else if (isEmergency) {
          sessions = {};
          sessionChanged = true;
        } else {
          Object.keys(sessions).forEach((langKey) => {
            const langSessions = sessions[langKey];
            if (isPlainObject(langSessions)) {
              Object.keys(langSessions).forEach((gameType) => {
                const session = langSessions[gameType];
                if (
                  session &&
                  typeof session.timestamp === 'number' &&
                  now - session.timestamp > THREE_DAYS
                ) {
                  delete langSessions[gameType];
                  sessionChanged = true;
                }
              });
              if (Object.keys(langSessions).length === 0) {
                delete sessions[langKey];
                sessionChanged = true;
              }
            }
          });
        }

        if (sessionChanged) {
          Utils.safeLocalStorageSet('fc_game_sessions', sessions);
        }
      } catch {
        // Bỏ qua JSON lỗi ở fc_game_sessions
      }
    }

    const chatStr = localStorage.getItem('fc_ai_chat_history');
    if (chatStr) {
      try {
        let chatHistory = JSON.parse(chatStr);
        if (Array.isArray(chatHistory)) {
          if (isEmergency) {
            chatHistory = chatHistory.slice(-1);
            Utils.safeLocalStorageSet('fc_ai_chat_history', chatHistory);
          } else if (chatHistory.length > 20) {
            chatHistory = chatHistory.slice(-20);
            Utils.safeLocalStorageSet('fc_ai_chat_history', chatHistory);
          }
        }
      } catch {
        // Bỏ qua JSON lỗi ở fc_ai_chat_history
      }
    }
  } catch (e) {
    console.error('Garbage Collector Failed:', getErrorMessage(e));
  }
};

// ============================================================================
// 2. SAO LƯU TOÀN HỆ THỐNG (FLUSH 6 KHO & 2 SỔ TAY -> ĐỌC 25 KHÓA IDB + RAM)
// ============================================================================

/**
 * Thu thập toàn bộ dữ liệu ứng dụng (LocalStorage `fc_*` gồm `fc_qbank_url_*` +
 * đủ 25 khóa IndexedDB + RAM Mirror dự phòng) thành tệp sao lưu `.json`.
 *
 * @param {{ skipDownload?: boolean }} [options={}]
 * @returns {Promise<{ fileName: string, keyCount: number, payload: Record<string, any> }>}
 */
export const exportFullBackupFile = async (options = {}) => {
  // P3-2: Xả toàn bộ bộ đệm debounce 1.5s của 6 Kho Đề & 2 Sổ Tay xuống đĩa trước khi đọc
  await Promise.all([
    QuestionBankStore.flushNow().catch(() => {}),
    InstantDedupLedger.flushNow().catch(() => {})
  ]);

  /** @type {Record<string, any>} */
  const saveData = {};

  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('fc_') && !DEPRECATED_VI_KEY_REGEX.test(key)) {
        let val = localStorage.getItem(key);
        if (key === 'fc_lang') {
          val = sanitizeLegacyLangValue(val);
        }
        saveData[key] = val;
      }
    }
  }

  // Đọc đủ 25 khóa từ IndexedDB (4 Master + 13 Cũ + 6 Kho Đề + 2 Sổ Tay Chống Trùng)
  const dbInstance = await getReadyDbInstance();
  if (dbInstance) {
    for (let i = 0; i < INDEXED_DB_KEYS.length; i += 1) {
      const key = INDEXED_DB_KEYS[i];
      try {
        const data = await dbInstance.get(key);
        if (data !== undefined && data !== null) {
          saveData[key] = JSON.stringify(data);
        }
      } catch (readErr) {
        console.warn(
          `[DataIO] Backup read failed (${key}):`,
          getErrorMessage(readErr)
        );
      }
    }
  }

  // Dự phòng RAM Mirror 0ms (an toàn trên cả jsdom lẫn khi chưa có bản ghi trên đĩa)
  MASTER_DATA_KEYS.forEach((mKey) => {
    if (!saveData[mKey]) {
      const ramData = getMasterDataCache(mKey, null);
      if (isValidMasterDataObject(ramData)) {
        saveData[mKey] = JSON.stringify(ramData);
      }
    }
  });

  QBANK_KEYS.forEach((qKey) => {
    const meta = QBANK_KEY_META[qKey];
    const ramItems = QuestionBankStore.getBankItems(meta.lang, meta.bankType);
    if (Array.isArray(ramItems) && ramItems.length > 0) {
      // Ưu tiên RAM Mirror nếu bản ghi RAM chứa dữ liệu mới nhất hoặc đĩa chưa có
      if (!saveData[qKey]) {
        saveData[qKey] = JSON.stringify(ramItems);
      } else {
        const diskParsed = parseStoredValueSafe(saveData[qKey]);
        if (!Array.isArray(diskParsed) || diskParsed.length < ramItems.length) {
          saveData[qKey] = JSON.stringify(ramItems);
        }
      }
    }
  });

  DEDUP_KEYS.forEach((dKey) => {
    const meta = DEDUP_KEY_META[dKey];
    const ramSnap = InstantDedupLedger.getSnapshot(meta.lang);
    const hasRamContent =
      Object.keys(ramSnap.partitions || {}).length > 0 ||
      Object.keys(ramSnap.blacklist || {}).length > 0;
    if (hasRamContent && !saveData[dKey]) {
      saveData[dKey] = JSON.stringify(ramSnap);
    }
  });

  const fileName = `flashcard_save_${buildBackupTimestamp()}.json`;

  if (!options?.skipDownload) {
    const dataStr = JSON.stringify(saveData, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const downloaded = triggerBlobDownload(blob, fileName, 1000);
    if (!downloaded) {
      throw new Error('Trình duyệt không hỗ trợ tải xuống tệp sao lưu');
    }
  }

  return {
    fileName,
    keyCount: Object.keys(saveData).length,
    payload: saveData
  };
};

// ============================================================================
// 3. PHỤC HỒI TOÀN HỆ THỐNG (RESET MEMORY -> HYDRATE 25 KHÓA DUAL ENV P3-3/13)
// ============================================================================

/**
 * Đọc tệp sao lưu `.json` và phục hồi đầy đủ 25 khóa lên IndexedDB, RAM Mirror
 * (`InstantDedupLedger` + `QuestionBankStore` + Master Data) và `localStorage`.
 *
 * @param {File | Blob} file
 * @returns {Promise<{ count: number }>}
 */
export const restoreFullBackupFile = async (file) => {
  if (!file) {
    throw new Error('No file provided');
  }

  const rawText = await readFileAsTextSafe(file);
  const importedData = JSON.parse(rawText);
  if (!isPlainObject(importedData)) {
    throw new Error('Invalid save file structure');
  }

  // P3-3: Xóa sạch RAM Mirror & hủy toàn bộ timer debounce cũ trước khi nạp dữ liệu mới
  QuestionBankStore.resetMemory();
  InstantDedupLedger.resetMemory();

  const dbInstance = await getReadyDbInstance();

  // Sắp xếp thứ tự phục hồi: nạp `fc_instant_dedup_*` TRƯỚC `fc_qbank_*` để bảo toàn
  // trọn vẹn Sổ Đen Blacklist trước khi `QuestionBankStore.hydrateFromSnapshot` chạy Seed Ledger
  const allEntries = Object.entries(importedData);
  const orderedEntries = [
    ...allEntries.filter(([k]) => Boolean(DEDUP_KEY_META[k])),
    ...allEntries.filter(([k]) => Boolean(QBANK_KEY_META[k])),
    ...allEntries.filter(([k]) => !DEDUP_KEY_META[k] && !QBANK_KEY_META[k])
  ];

  let count = 0;

  for (let i = 0; i < orderedEntries.length; i += 1) {
    const [key, rawVal] = orderedEntries[i];
    if (!key.startsWith('fc_') || DEPRECATED_VI_KEY_REGEX.test(key)) {
      continue;
    }
    if (rawVal === undefined || rawVal === null) {
      continue;
    }

    // [S17] Chặn triệt để lỗ hổng phục hồi tệp sao lưu cũ tái sinh fc_lang = 'vi'
    const safeVal = key === 'fc_lang' ? sanitizeLegacyLangValue(rawVal) : rawVal;

    // Nhánh A: 2 Sổ Tay Chống Trùng (`fc_instant_dedup_en` / `fc_instant_dedup_zh`)
    if (DEDUP_KEY_META[key]) {
      const parsedLedger = parseStoredValueSafe(safeVal);
      if (!isPlainObject(parsedLedger)) continue;
      if (dbInstance) {
        await dbInstance.set(key, parsedLedger);
      }
      InstantDedupLedger.hydrateFromSnapshot(DEDUP_KEY_META[key].lang, parsedLedger);
      safeRemoveLocalStorageKey(key);
      count += 1;
      continue;
    }

    // Nhánh B: 6 Kho Đề Chuẩn (`fc_qbank_{en|zh}_{vocab|sentence|cocoon}`)
    if (QBANK_KEY_META[key]) {
      const parsedItems = parseStoredValueSafe(safeVal);
      if (!Array.isArray(parsedItems)) continue;
      const { lang, bankType } = QBANK_KEY_META[key];
      if (dbInstance) {
        await dbInstance.set(key, parsedItems);
      }
      QuestionBankStore.hydrateFromSnapshot(lang, bankType, parsedItems);
      safeRemoveLocalStorageKey(key);
      count += 1;
      continue;
    }

    // Nhánh C: 17 khóa IndexedDB cũ (4 Kho Master Data + Sổ tay + Kho AI + Khảo thí)
    if (INDEXED_DB_KEY_SET.has(key) && dbInstance) {
      const parsedVal = parseStoredValueSafe(safeVal);
      if (parsedVal === undefined || parsedVal === null) {
        continue;
      }
      await dbInstance.set(key, parsedVal);
      if (MASTER_DATA_KEY_SET.has(key)) {
        if (isValidMasterDataObject(parsedVal)) {
          setMasterDataCache(key, parsedVal);
        }
        safeRemoveLocalStorageKey(key);
      }
      count += 1;
      continue;
    }

    // Nhánh D: 4 Kho Master Data khi không có IndexedDB (jsdom / trình duyệt chặn IDB)
    if (MASTER_DATA_KEY_SET.has(key)) {
      const parsedMaster = parseStoredValueSafe(safeVal);
      if (isValidMasterDataObject(parsedMaster)) {
        const saved = Utils.safeLocalStorageSet(key, parsedMaster);
        if (saved) count += 1;
      }
      continue;
    }

    // Nhánh E: Các khóa nhẹ trong localStorage (gồm cả 6 khóa link `fc_qbank_url_*`)
    const saved = Utils.safeLocalStorageSet(key, safeVal);
    if (saved) count += 1;
  }

  return { count };
};