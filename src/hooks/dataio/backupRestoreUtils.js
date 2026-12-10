// ============================================================================
// FILE 78c/100: src/hooks/dataio/backupRestoreUtils.js
// NGUỒN GỐC: Tầng 6 - Block 6.3c (Data I/O — Garbage Collection, Backup & Restore)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 06:00 (GMT+7)
// NHIỆM VỤ: Trích xuất toàn bộ hệ thống Dọn rác Bộ nhớ, Sao lưu & Phục hồi
//           Full IndexedDB + RAM Mirror + LocalStorage ra khỏi `useDataIO.js`:
//           1. `runStorageGarbageCollector`: Dọn Master Data thừa đã di cư sang
//              RAM Mirror/IndexedDB, dọn phiên game quá 3 ngày & lịch sử Chat AI
//              (tự kích hoạt chế độ khẩn cấp khi localStorage vượt 4MB).
//           2. `exportFullBackupFile`: Thu thập toàn bộ khóa `fc_*` (lọc bỏ khóa
//              tiếng Việt cũ đã khai tử), đọc đủ 17 khóa IndexedDB + dự phòng
//              RAM Mirror 4 kho Master Data và tải file `.json` qua
//              `triggerBlobDownload` (trì hoãn revokeObjectURL 1000ms Safari/iOS).
//           3. `restoreFullBackupFile`: Parse tệp sao lưu `.json`, áp chốt chặn
//              [S17] ngăn tái sinh `fc_lang = 'vi'`, nạp chuẩn vào FcDB + RAM
//              Mirror 0ms + `Utils.safeLocalStorageSet`.
//           Bảo toàn 100% chuẩn 0/0/0/0 Radar, 0 lỗi tsc & 0 export thừa Knip.
// ============================================================================

import {
  Utils,
  setMasterDataCache,
  getMasterDataCache
} from '@/utils/helpers';
import { FcDB } from '@/services/db';
import {
  getErrorMessage,
  isValidMasterDataObject
} from './sheetImportUtils';
import { triggerBlobDownload } from './excelExportUtils';

// ============================================================================
// 0. DANH MỤC KHÓA LƯU TRỮ MASTER DATA & INDEXEDDB
// ============================================================================

// Danh sách 4 kho Master Data 9 Levels (Lưu trên IndexedDB + RAM Mirror 0ms)
const MASTER_DATA_KEYS = [
  'fc_master_data_en_vocab',
  'fc_master_data_en_sentence',
  'fc_master_data_zh_vocab',
  'fc_master_data_zh_sentence'
];

const MASTER_DATA_KEY_SET = new Set(MASTER_DATA_KEYS);

// Danh sách toàn bộ khóa dữ liệu nặng lưu trên IndexedDB (dùng cho Backup & Restore)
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
  'fc_user_exam_history'
];

const INDEXED_DB_KEY_SET = new Set(INDEXED_DB_KEYS);

// Các khóa tiếng Việt cũ đã khai tử (bỏ qua khi sao lưu & phục hồi file cũ)
const DEPRECATED_VI_KEY_REGEX =
  /^fc_(?:data|current_level|current_topic|master_data|notebook|mastered|incorrect_list|global_retry_bag|ai_memory)_vi(?:$|_)/;

/**
 * Lấy thực thể FcDB trực tiếp từ ES Module (không đọc biến toàn cục window.FcDB)
 * @returns {any}
 */
const getDbInstance = () => FcDB || null;

/**
 * [S17] Chuẩn hóa giá trị khóa `fc_lang` để ngăn tái sinh ngôn ngữ cũ đã khai tử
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
 * Tạo dấu thời gian YYYYMMDD_HHMM cho tên tệp sao lưu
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

// ============================================================================
// 1. HỆ THỐNG DỌN RÁC BỘ NHỚ (GARBAGE COLLECTION)
// ============================================================================

/**
 * Dọn rác localStorage an toàn:
 * - Xóa bản sao Master Data cũ còn sót trên localStorage khi RAM Mirror đã sẵn sàng.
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
        if (
          getMasterDataCache(mKey, null) &&
          localStorage.getItem(mKey) !== null
        ) {
          localStorage.removeItem(mKey);
        }
      } catch {
        // Bỏ qua lỗi xóa storage
      }
    });

    let totalSize = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      totalSize += key.length + (localStorage.getItem(key) || '').length;
    }

    // Nếu dung lượng vượt ngưỡng 4MB, kích hoạt chế độ khẩn cấp
    const isEmergency = totalSize > 4 * 1024 * 1024;
    const sessionsStr = localStorage.getItem('fc_game_sessions');

    if (sessionsStr) {
      try {
        let sessions = JSON.parse(sessionsStr);
        let sessionChanged = false;

        if (
          !sessions ||
          typeof sessions !== 'object' ||
          Array.isArray(sessions)
        ) {
          sessions = {};
          sessionChanged = true;
        } else if (isEmergency) {
          sessions = {};
          sessionChanged = true;
        } else {
          Object.keys(sessions).forEach((langKey) => {
            const langSessions = sessions[langKey];
            if (
              langSessions &&
              typeof langSessions === 'object' &&
              !Array.isArray(langSessions)
            ) {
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
// 2. SAO LƯU TOÀN HỆ THỐNG (FULL INDEXEDDB + RAM MIRROR + LOCALSTORAGE)
// ============================================================================

/**
 * Thu thập toàn bộ dữ liệu ứng dụng thành file sao lưu JSON và kích hoạt tải xuống
 * @returns {Promise<{ fileName: string, keyCount: number }>}
 */
export const exportFullBackupFile = async () => {
  /** @type {Record<string, any>} */
  const saveData = {};

  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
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

  // Thu thập toàn bộ dữ liệu từ IndexedDB (gồm cả 4 kho Master Data 9 Levels)
  const dbInstance = getDbInstance();
  if (dbInstance) {
    if (typeof dbInstance.init === 'function') {
      await dbInstance.init();
    }
    for (const key of INDEXED_DB_KEYS) {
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

  // Dự phòng: Nếu 4 kho Master Data đang nằm trên RAM Mirror mà chưa có trong saveData -> bổ sung ngay
  MASTER_DATA_KEYS.forEach((mKey) => {
    if (!saveData[mKey]) {
      const ramData = getMasterDataCache(mKey, null);
      if (isValidMasterDataObject(ramData)) {
        saveData[mKey] = JSON.stringify(ramData);
      }
    }
  });

  const dataStr = JSON.stringify(saveData, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const fileName = `flashcard_save_${buildBackupTimestamp()}.json`;

  // [S16] Trì hoãn giải phóng Blob URL 1000ms để Safari/iOS hoàn tất lượt tải xuống
  const downloaded = triggerBlobDownload(blob, fileName, 1000);
  if (!downloaded) {
    throw new Error('Trình duyệt không hỗ trợ tải xuống tệp sao lưu');
  }

  return {
    fileName,
    keyCount: Object.keys(saveData).length
  };
};

// ============================================================================
// 3. PHỤC HỒI TOÀN HỆ THỐNG TỪ FILE SAO LƯU JSON
// ============================================================================

/**
 * Đọc tệp sao lưu `.json` và phục hồi đầy đủ lên IndexedDB, RAM Mirror & LocalStorage
 * @param {File} file
 * @returns {Promise<{ count: number }>}
 */
export const restoreFullBackupFile = (file) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file provided'));
      return;
    }
    if (typeof FileReader === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ đọc tệp sao lưu'));
      return;
    }

    const reader = new FileReader();

    reader.onload = async (evt) => {
      try {
        const rawText =
          typeof evt?.target?.result === 'string' ? evt.target.result : '';
        const importedData = JSON.parse(rawText);
        if (
          !importedData ||
          typeof importedData !== 'object' ||
          Array.isArray(importedData)
        ) {
          throw new Error('Invalid save file structure');
        }

        const dbInstance = getDbInstance();
        if (dbInstance && typeof dbInstance.init === 'function') {
          await dbInstance.init();
        }

        let count = 0;
        const entries = Object.entries(importedData);

        for (const [key, rawVal] of entries) {
          if (!key.startsWith('fc_') || DEPRECATED_VI_KEY_REGEX.test(key)) {
            continue;
          }
          if (rawVal === undefined || rawVal === null) {
            continue;
          }

          // [S17] Chặn triệt để lỗ hổng phục hồi tệp sao lưu cũ tái sinh fc_lang = 'vi'
          const safeVal =
            key === 'fc_lang' ? sanitizeLegacyLangValue(rawVal) : rawVal;

          // Các khóa dữ liệu lớn (4 Kho Master Data + Sổ tay + Kho AI + Kho Đề thi) ghi thẳng vào IndexedDB
          if (INDEXED_DB_KEY_SET.has(key) && dbInstance) {
            let parsedVal = safeVal;
            if (typeof safeVal === 'string') {
              try {
                parsedVal = JSON.parse(safeVal);
              } catch {
                // Giữ nguyên nếu chuỗi thô hợp lệ
              }
            }
            if (parsedVal === undefined || parsedVal === null) {
              continue;
            }
            await dbInstance.set(key, parsedVal);
            if (MASTER_DATA_KEY_SET.has(key)) {
              if (isValidMasterDataObject(parsedVal)) {
                setMasterDataCache(key, parsedVal);
              }
              if (typeof localStorage !== 'undefined') {
                try {
                  localStorage.removeItem(key);
                } catch {
                  // Bỏ qua lỗi xóa storage
                }
              }
            }
            count++;
          } else if (MASTER_DATA_KEY_SET.has(key)) {
            // Nhánh dự phòng khi không có FcDB: chủ động parse JSON sang Plain Object cho RAM Mirror
            let parsedMaster = safeVal;
            if (typeof safeVal === 'string') {
              try {
                parsedMaster = JSON.parse(safeVal);
              } catch {
                parsedMaster = null;
              }
            }
            if (isValidMasterDataObject(parsedMaster)) {
              const saved = Utils.safeLocalStorageSet(key, parsedMaster);
              if (saved) count++;
            }
          } else {
            const saved = Utils.safeLocalStorageSet(key, safeVal);
            if (saved) count++;
          }
        }

        resolve({ count });
      } catch (err) {
        reject(err);
      }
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