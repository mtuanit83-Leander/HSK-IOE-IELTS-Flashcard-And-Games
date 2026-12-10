// ============================================================================
// FILE 78/100: src/hooks/useDataIO.js
// NGUỒN GỐC: Tầng 6 - Block 6.3 (Data I/O & Persistence — Thin Facade)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 06:20 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (Sóng 3 — Đợt 3C-2) điều phối toàn bộ luồng Nhập/Xuất
//           dữ liệu, Kho Master Lai (IndexedDB + RAM Mirror 0ms) & Sao lưu/Phục hồi
//           bằng cách lắp ráp 3 mô-đun chuyên trách trong `src/hooks/dataio/`:
//           1. `sheetImportUtils.js` (7-Proxy XLSX, GViz Batch 3x, API Key AIza*/AQ.*)
//           2. `excelExportUtils.js` (Đọc/Xuất Excel/CSV, TSV/Clipboard, Safari Blob)
//           3. `backupRestoreUtils.js` (Garbage Collector, Backup/Restore Full FcDB)
//           Bản vá Ver 2.1: Khớp 100% chữ ký 4 hàm `excelExportUtils.js`
//           (`secureCopyText`, `exportCardsToExcel` `'empty_data'`, `copyCardsAsTsv`,
//           `openTemplateSheetWindow()`), gỡ import thừa `DEFAULT_API_KEY_SHEET`
//           sạch Knip & chống lặp tiền tố `"Lỗi đọc file:"` trong `handleFileImport`.
//           Giữ nguyên 100% hợp đồng 15 hàm export với `useAppLogic.js`, bảo toàn
//           `coreRef` chống Stale Closure, bộ đếm `pendingIoCountRef`, StrictMode-safe
//           & sạch 0/0/0/0 Radar + 0 lỗi tsc.
// ============================================================================

import { useEffect, useCallback, useRef } from 'react';
import { STORAGE_KEYS, DEFAULT_SHEETS } from '@/config/constants';
import {
  Utils,
  setMasterDataCache,
  getMasterDataCache
} from '@/utils/helpers';
import { FcDB } from '@/services/db';
import {
  getErrorMessage,
  normalizeLang,
  normalizeDataMode,
  normalizeTermKey,
  isValidMasterDataObject,
  fetchMasterDataFromUrl,
  fetchNotebookItemsFromUrl,
  fetchApiKeysFromSheetUrl
} from './dataio/sheetImportUtils';
import {
  secureCopyText,
  copyCardsAsTsv,
  readLocalCardsFile,
  exportCardsToExcel,
  openTemplateSheetWindow
} from './dataio/excelExportUtils';
import {
  runStorageGarbageCollector,
  exportFullBackupFile,
  restoreFullBackupFile
} from './dataio/backupRestoreUtils';

/**
 * Lấy thực thể FcDB trực tiếp từ ES Module (không phụ thuộc window.FcDB)
 * @returns {any}
 */
const getDb = () => FcDB || null;

/**
 * Gộp thẻ mới vào sổ tay chống trùng lặp chuẩn Unicode NFC + case-insensitive
 * @param {any[]} existingList
 * @param {any[]} incomingItems
 * @returns {{ uniqueItems: any[], updated: any[] }}
 */
const mergeUniqueNotebookItems = (existingList, incomingItems) => {
  const safeExisting = Array.isArray(existingList) ? existingList : [];
  const safeIncoming = Array.isArray(incomingItems) ? incomingItems : [];
  const existingTerms = new Set(
    safeExisting.map((item) => normalizeTermKey(item?.term))
  );
  /** @type {any[]} */
  const uniqueItems = [];
  safeIncoming.forEach((item) => {
    const key = normalizeTermKey(item?.term);
    if (key && !existingTerms.has(key)) {
      existingTerms.add(key);
      uniqueItems.push(item);
    }
  });
  return {
    uniqueItems,
    updated: [...safeExisting, ...uniqueItems]
  };
};

/**
 * Hook quản lý Nhập/Xuất dữ liệu, Đồng bộ Kho Master Lai & Sao lưu/Phục hồi Full FcDB.
 * @param {Record<string, any>} core
 * @param {any} latestStateRef
 * @param {{ t?: (key: string) => string, showToast?: (msg: string, type?: string) => void }} [callbacks={}]
 */
export const useDataIO = (core, latestStateRef, callbacks = {}) => {
  const { t, showToast } = callbacks;

  // Giữ tham chiếu core mới nhất trong Ref để triệt tiêu 100% Stale Closure sau các lệnh await
  const coreRef = useRef(core);
  coreRef.current = core;

  // Bộ đếm tác vụ I/O song song chống tắt sớm vòng quay Loading khi bấm nạp đè
  const pendingIoCountRef = useRef(0);

  const beginLoading = useCallback(() => {
    pendingIoCountRef.current += 1;
    const liveCore = coreRef.current;
    if (typeof liveCore?.setIsAiLoading === 'function') {
      liveCore.setIsAiLoading(true);
    }
  }, []);

  const endLoading = useCallback(() => {
    pendingIoCountRef.current = Math.max(0, pendingIoCountRef.current - 1);
    if (pendingIoCountRef.current === 0) {
      const liveCore = coreRef.current;
      if (typeof liveCore?.setIsAiLoading === 'function') {
        liveCore.setIsAiLoading(false);
      }
    }
  }, []);

  const notify = useCallback(
    /**
     * @param {string} msg
     * @param {string} [type]
     */
    (msg, type) => {
      if (typeof showToast === 'function') {
        showToast(msg, type);
      }
    },
    [showToast]
  );

  // ==========================================================================
  // 1. HỆ THỐNG DỌN RÁC BỘ NHỚ (GARBAGE COLLECTION)
  // ==========================================================================
  useEffect(() => {
    const gcTimer = setTimeout(() => {
      runStorageGarbageCollector();
    }, 2000);

    return () => clearTimeout(gcTimer);
  }, []);

  // ==========================================================================
  // 2. TIỆN ÍCH CLIPBOARD (SECURE COPY)
  // ==========================================================================
  const secureCopy = useCallback(
    /** @param {string} text */
    (text) => {
      secureCopyText(text, { t, showToast: notify });
    },
    [notify, t]
  );

  // ==========================================================================
  // 3. ĐỒNG BỘ DỮ LIỆU VỚI KHO MASTER LAI (INDEXEDDB + RAM MIRROR 0MS + VÒI NƯỚC)
  // ==========================================================================
  /**
   * @param {Record<string, any>} masterData
   * @param {any} [sourceType='vocab']
   * @param {any} [targetLangOverride=null]
   * @returns {Promise<boolean>}
   */
  const syncMasterDataToActiveView = async (
    masterData,
    sourceType = 'vocab',
    targetLangOverride = null
  ) => {
    if (!isValidMasterDataObject(masterData)) return false;

    const liveCore = coreRef.current || core;
    const liveRefState = latestStateRef?.current || {};
    const activeLang = normalizeLang(
      targetLangOverride || liveRefState.lang || liveCore.lang
    );
    const safeSourceType = normalizeDataMode(sourceType);
    const storageKey = `fc_master_data_${activeLang}_${safeSourceType}`;

    // 1. Nạp ngay vào RAM Mirror 0ms để toàn bộ hệ thống đọc tức thì
    const ramSaved = setMasterDataCache(storageKey, masterData);
    if (!ramSaved) return false;

    // 2. Lưu bền vững xuống IndexedDB (FcDB) — triệt tiêu giới hạn 5MB localStorage
    let persisted = false;
    const dbInstance = getDb();
    if (dbInstance) {
      try {
        if (typeof dbInstance.init === 'function') {
          await dbInstance.init();
        }
        await dbInstance.set(storageKey, masterData);
        persisted = true;
        // Dọn sạch bản cũ (nếu có) khỏi localStorage để giải phóng Quota
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.removeItem(storageKey);
          } catch {
            // Bỏ qua lỗi quyền truy cập
          }
        }
      } catch (dbErr) {
        console.warn(
          `[DataIO] IndexedDB persist failed (${storageKey}):`,
          getErrorMessage(dbErr)
        );
      }
    }

    // Fallback nếu FcDB không khả dụng
    if (!persisted) {
      persisted = Utils.safeLocalStorageSet(storageKey, masterData);
    }

    // 3. Đồng bộ tức thì với giao diện nếu khớp Ngôn ngữ & Chế độ đang xem
    const currentUiLang = normalizeLang(liveRefState.lang || liveCore.lang);
    const activeDataMode = normalizeDataMode(
      liveRefState.dataMode ?? liveCore.dataMode
    );
    const isStudyingNotebook = Boolean(
      liveRefState.isStudyingNotebook ?? liveCore.isStudyingNotebook
    );
    const studySourceName =
      liveRefState.studySourceName ?? liveCore.studySourceName;

    if (
      activeLang === currentUiLang &&
      safeSourceType === activeDataMode &&
      !isStudyingNotebook &&
      !studySourceName
    ) {
      const rawLevels = liveRefState.currentLevel ?? liveCore.currentLevel;
      const rawTopics = liveRefState.currentTopic ?? liveCore.currentTopic;
      const levelsArr = Array.isArray(rawLevels)
        ? rawLevels
        : rawLevels
          ? [rawLevels]
          : [];
      const topicsArr = Array.isArray(rawTopics)
        ? rawTopics
        : rawTopics
          ? [rawTopics]
          : [];

      /** @type {any[]} */
      let targetCards = [];
      if (levelsArr.length === 0) {
        Object.values(masterData).forEach((arr) => {
          if (Array.isArray(arr)) targetCards = targetCards.concat(arr);
        });
      } else {
        levelsArr.forEach((lv) => {
          if (masterData[lv] && Array.isArray(masterData[lv])) {
            targetCards = targetCards.concat(masterData[lv]);
          }
        });
      }

      // Nếu Level đang chọn không có thẻ -> Tự chuyển sang Level đầu tiên có dữ liệu
      if (targetCards.length === 0) {
        const availableLevels = Object.keys(masterData).filter(
          (k) => Array.isArray(masterData[k]) && masterData[k].length > 0
        );
        if (availableLevels.length > 0) {
          const fallbackLvl = availableLevels[0];
          targetCards = [...masterData[fallbackLvl]];
          if (typeof liveCore.setCurrentLevel === 'function') {
            liveCore.setCurrentLevel([fallbackLvl]);
          }
        }
      }

      // Lọc theo Topic đang chọn — nếu không tồn tại thì mở khóa bộ lọc Topic
      if (topicsArr.length > 0 && targetCards.length > 0) {
        const topicFiltered = targetCards.filter((c) =>
          topicsArr.includes(c.topic)
        );
        if (topicFiltered.length > 0) {
          targetCards = topicFiltered;
        } else if (typeof liveCore.setCurrentTopic === 'function') {
          liveCore.setCurrentTopic([]);
        }
      }

      // Fallback trực tiếp nếu bản useCoreState chưa có tín hiệu bumpMasterDataVersion
      if (typeof liveCore.bumpMasterDataVersion !== 'function') {
        liveCore.setCards(targetCards);
        Utils.safeLocalStorageSet('fc_data_' + activeLang, targetCards);
        if (typeof liveCore.setCurrentCardIndex === 'function') {
          liveCore.setCurrentCardIndex(0);
        }
        if (typeof liveCore.setIsFlipped === 'function') {
          liveCore.setIsFlipped(false);
        }
      }
    }

    // 4. Luôn phát tín hiệu phiên bản mới để Động cơ Vòi nước & các Dropdown cập nhật 0ms
    if (typeof liveCore.bumpMasterDataVersion === 'function') {
      liveCore.bumpMasterDataVersion();
    }

    return persisted;
  };

  // ==========================================================================
  // 4. IMPORT / EXPORT ĐA TẦNG (GOOGLE SHEETS, EXCEL, CSV, THỦ CÔNG, TSV)
  // ==========================================================================
  /**
   * @param {string} url
   * @param {any} [sourceType='vocab']
   */
  const handleImport = async (url, sourceType = 'vocab') => {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) {
      notify('Vui lòng nhập URL!', 'error');
      return;
    }

    const liveCore = coreRef.current || core;
    const importLang = normalizeLang(liveCore.lang);
    const safeSourceType = normalizeDataMode(sourceType);

    beginLoading();
    try {
      const result = await fetchMasterDataFromUrl(cleanUrl, importLang, () => {
        notify(
          'Mạng đang chặn Proxy, chuyển sang kết nối trực tiếp Google...',
          'info'
        );
      });
      const masterData = result?.masterData || {};
      const totalCards = Number(result?.totalCards) || 0;

      if (totalCards > 0) {
        const savedOk = await syncMasterDataToActiveView(
          masterData,
          safeSourceType,
          importLang
        );
        const tabCount = Object.keys(masterData).length;
        const modeLabel = safeSourceType === 'sentence' ? 'Câu Văn' : 'Từ Vựng';
        if (savedOk) {
          notify(
            `Đã nạp thành công ${totalCards} thẻ ${modeLabel} (${tabCount} Level)!`,
            'success'
          );
          (coreRef.current || liveCore).setShowLinkManager(false);
        } else {
          notify(
            `Đã tải ${totalCards} thẻ vào RAM nhưng không thể lưu bền vững vào bộ nhớ trình duyệt!`,
            'warning'
          );
        }
      } else {
        throw new Error('Không tìm thấy dữ liệu hợp lệ');
      }
    } catch (e) {
      notify('Lỗi nạp Dữ liệu: ' + getErrorMessage(e), 'error');
    } finally {
      endLoading();
    }
  };

  /**
   * @param {string} url
   */
  const handleImportToNotebook = async (url) => {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) {
      notify('Vui lòng nhập URL!', 'error');
      return;
    }

    const liveCore = coreRef.current || core;
    const targetLang = normalizeLang(liveCore.lang);
    beginLoading();
    try {
      const fetched = await fetchNotebookItemsFromUrl(cleanUrl, targetLang);
      const allNewItems = Array.isArray(fetched) ? fetched : [];

      if (allNewItems.length === 0) {
        throw new Error('Dữ liệu trống');
      }

      const currentCore = coreRef.current || liveCore;
      const dbInstance = getDb();
      if (dbInstance && typeof dbInstance.init === 'function') {
        try {
          await dbInstance.init();
        } catch (initErr) {
          console.warn(
            '[DataIO] FcDB init before notebook merge failed:',
            getErrorMessage(initErr)
          );
        }
      }

      const isSameLang = normalizeLang(currentCore.lang) === targetLang;
      /** @type {any[]} */
      let baseNotebook = [];

      if (isSameLang) {
        const latestNote = latestStateRef?.current?.notebook;
        baseNotebook = Array.isArray(latestNote)
          ? latestNote
          : Array.isArray(currentCore.notebook)
            ? currentCore.notebook
            : [];
      } else if (dbInstance) {
        const existingDbNote = await dbInstance.get(
          'fc_notebook_' + targetLang
        );
        baseNotebook = Array.isArray(existingDbNote) ? existingDbNote : [];
      }

      // Tính toán & thực thi side-effect hoàn toàn bên ngoài React setState updater (StrictMode-safe)
      const { uniqueItems, updated } = mergeUniqueNotebookItems(
        baseNotebook,
        allNewItems
      );

      if (uniqueItems.length === 0) {
        notify('Tất cả từ trong link đã có trong sổ tay!', 'info');
      } else {
        if (isSameLang) {
          currentCore.setNotebook(updated);
        }
        if (dbInstance) {
          try {
            await dbInstance.set('fc_notebook_' + targetLang, updated);
          } catch (saveErr) {
            console.warn(
              '[DataIO] Save notebook failed:',
              getErrorMessage(saveErr)
            );
          }
        }
        notify(
          isSameLang
            ? `Đã gộp ${uniqueItems.length} thẻ mới vào Sổ tay!`
            : `Đã gộp ${uniqueItems.length} thẻ mới vào Sổ tay (${targetLang.toUpperCase()})!`,
          'success'
        );
      }

      currentCore.setShowLinkManager(false);
    } catch (e) {
      notify('Lỗi nhập vào sổ tay: ' + getErrorMessage(e), 'error');
    } finally {
      endLoading();
    }
  };

  /**
   * @param {any} e
   * @param {any} [sourceType='vocab']
   */
  const handleFileImport = async (e, sourceType = 'vocab') => {
    const inputEl = e?.target;
    const file = inputEl?.files?.[0];
    if (!file) return;

    const liveCore = coreRef.current || core;
    const importLang = normalizeLang(liveCore.lang);
    const safeSourceType = normalizeDataMode(sourceType);

    beginLoading();
    try {
      const { masterData, totalCards, numTabs, isCsvFile } =
        await readLocalCardsFile(file, importLang);

      if (totalCards > 0) {
        const savedOk = await syncMasterDataToActiveView(
          masterData,
          safeSourceType,
          importLang
        );
        if (savedOk) {
          notify(
            isCsvFile
              ? `Đã tải lên thành công ${totalCards} thẻ (.csv)!`
              : `Đã tải lên thành công ${totalCards} thẻ từ ${numTabs} Tabs (.xlsx)!`,
            'success'
          );
        } else {
          notify(
            `Đã nạp ${totalCards} thẻ vào RAM nhưng không thể lưu xuống bộ nhớ trình duyệt!`,
            'warning'
          );
        }
      } else {
        notify('Tệp không chứa dữ liệu hợp lệ', 'error');
      }
    } catch (err) {
      const errMsg = getErrorMessage(err);
      notify(
        errMsg.startsWith('Lỗi đọc file:') ? errMsg : 'Lỗi đọc file: ' + errMsg,
        'error'
      );
    } finally {
      if (inputEl) inputEl.value = '';
      endLoading();
    }
  };

  /**
   * @param {any} newInput
   */
  const handleAddCard = (newInput) => {
    const rawItems = Array.isArray(newInput) ? newInput : [newInput];
    const items = Utils.sanitizeCards(rawItems);
    if (items.length === 0) {
      notify('Không có thẻ hợp lệ để thêm!', 'warning');
      return;
    }

    const liveCore = coreRef.current || core;
    const liveState = latestStateRef?.current || {};
    const activeLang = normalizeLang(liveState.lang || liveCore.lang);
    const activeMode = normalizeDataMode(
      liveState.dataMode ?? liveCore.dataMode
    );
    const currentCards = Array.isArray(liveState.cards)
      ? liveState.cards
      : Array.isArray(liveCore.cards)
        ? liveCore.cards
        : [];

    // 1. Cập nhật RAM Mirror & IndexedDB TRƯỚC setCards để Dropdown Topic/Level tự nhận diện
    //    ngay trong cùng nhịp render mà KHÔNG kích hoạt Động cơ Vòi nước (tránh reset index/re-shuffle)
    const isStudyingNotebook = Boolean(
      liveState.isStudyingNotebook ?? liveCore.isStudyingNotebook
    );
    const studySourceName =
      liveState.studySourceName ?? liveCore.studySourceName;

    if (!isStudyingNotebook && !studySourceName) {
      const storageKey = `fc_master_data_${activeLang}_${activeMode}`;
      const existingMaster = getMasterDataCache(storageKey, null);
      const levelPrefix = activeLang === 'zh' ? 'zh_level_' : 'en_level_';
      const rawLevels = liveState.currentLevel ?? liveCore.currentLevel;
      const targetLevelKey =
        Array.isArray(rawLevels) && rawLevels.length > 0
          ? rawLevels[0]
          : typeof rawLevels === 'string' && rawLevels.trim()
            ? rawLevels.trim()
            : `${levelPrefix}1`;

      /** @type {Record<string, any>} */
      const nextMaster =
        existingMaster &&
        typeof existingMaster === 'object' &&
        !Array.isArray(existingMaster)
          ? { ...existingMaster }
          : {};
      const existingLevelCards = Array.isArray(nextMaster[targetLevelKey])
        ? nextMaster[targetLevelKey]
        : [];
      nextMaster[targetLevelKey] = [...existingLevelCards, ...items];

      setMasterDataCache(storageKey, nextMaster);
      const dbInstance = getDb();
      if (dbInstance) {
        Promise.resolve(dbInstance.set(storageKey, nextMaster)).catch((err) =>
          console.warn(
            '[DataIO] Sync manual card to IndexedDB failed:',
            getErrorMessage(err)
          )
        );
      }
    }

    // 2. Cập nhật danh sách hiển thị hiện tại & bộ đệm phẳng
    const updated = [...currentCards, ...items];
    liveCore.setCards(updated);
    Utils.safeLocalStorageSet('fc_data_' + activeLang, updated);
    notify(`Thêm ${items.length} thẻ thành công!`, 'success');
  };

  /**
   * @param {string} textJson
   */
  const handleManualImport = (textJson) => {
    try {
      const parsed = JSON.parse(textJson);
      handleAddCard(parsed);
    } catch (e) {
      notify('Lỗi định dạng JSON: ' + getErrorMessage(e), 'error');
    }
  };

  const handleExportExcel = () => {
    const liveCore = coreRef.current || core;
    const liveState = latestStateRef?.current || {};
    const activeLang = normalizeLang(liveState.lang || liveCore.lang);
    const cards = liveState.cards ?? liveCore.cards;
    const notebook = liveState.notebook ?? liveCore.notebook;
    const isStudyingNotebook = Boolean(
      liveState.isStudyingNotebook ?? liveCore.isStudyingNotebook
    );
    const dataToExport = isStudyingNotebook ? notebook : cards;

    try {
      const exportResult = exportCardsToExcel(dataToExport, activeLang);
      if (exportResult && exportResult.ok === false) {
        if (exportResult.reason === 'empty_data') {
          notify(
            exportResult.message || 'Không có dữ liệu để xuất Excel!',
            'warning'
          );
        } else {
          notify(
            exportResult.message || 'Thư viện Excel chưa sẵn sàng!',
            'error'
          );
        }
      }
    } catch (err) {
      notify('Lỗi xuất Excel: ' + getErrorMessage(err), 'error');
    }
  };

  const handleExportLink = () => {
    const liveCore = coreRef.current || core;
    const cards = latestStateRef?.current?.cards ?? liveCore.cards;
    copyCardsAsTsv(cards, 'Không có dữ liệu!', { t, showToast: notify });
  };

  /**
   * @param {any[]} dataToCopy
   */
  const handleCopyForSheet = (dataToCopy) => {
    copyCardsAsTsv(dataToCopy, 'Không có dữ liệu để copy!', {
      t,
      showToast: notify
    });
  };

  // ==========================================================================
  // 5. TIỆN ÍCH HỆ THỐNG (TẢI API KEY AIza*/AQ.*, MẪU SHEET, RESET & RELOAD)
  // ==========================================================================
  /**
   * @param {string} url
   */
  const handleFetchApiKey = async (url) => {
    const cleanUrl = String(url || '')
      .replace(/^["'\s]+|["'\s]+$/g, '')
      .trim();
    if (!cleanUrl) return;
    const liveCore = coreRef.current || core;
    beginLoading();
    try {
      const { keys, fetchedValidCsv, sawBlockedHtml } =
        await fetchApiKeysFromSheetUrl(cleanUrl);

      if (!fetchedValidCsv) {
        notify(
          sawBlockedHtml
            ? 'Không thể đọc Google Sheet (kiểm tra quyền chia sẻ Public "Bất kỳ ai có liên kết")!'
            : 'Không thể tải dữ liệu từ link Google Sheet!',
          'error'
        );
        return;
      }

      if (Array.isArray(keys) && keys.length > 0) {
        const currentCore = coreRef.current || liveCore;
        const primaryKeyName = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
        const currentActiveKey =
          typeof currentCore.apiKey === 'string'
            ? currentCore.apiKey.trim()
            : '';
        const nextActiveKey =
          currentActiveKey && keys.includes(currentActiveKey)
            ? currentActiveKey
            : keys[0];

        Utils.safeLocalStorageSet('fc_apikey_pool', keys);
        Utils.safeLocalStorageSet(primaryKeyName, nextActiveKey);
        if (primaryKeyName !== 'fc_apikey') {
          Utils.safeLocalStorageSet('fc_apikey', null);
        }
        currentCore.setApiKey(nextActiveKey);
        notify(`Đã nạp ${keys.length} API Key!`, 'success');
      } else {
        notify('Không tìm thấy API Key hợp lệ trong Sheet!', 'warning');
      }
    } catch (e) {
      notify('Lỗi tải Key: ' + getErrorMessage(e), 'error');
    } finally {
      endLoading();
    }
  };

  const handleDownloadTemplate = () => {
    openTemplateSheetWindow();
  };

  const handleResetSettings = () => {
    const liveCore = coreRef.current || core;
    if (liveCore.resetPending) {
      if (liveCore.resetTimeoutRef?.current) {
        clearTimeout(liveCore.resetTimeoutRef.current);
        liveCore.resetTimeoutRef.current = null;
      }
      liveCore.setSettings(liveCore.DEFAULT_SETTINGS);
      Utils.safeLocalStorageSet(
        STORAGE_KEYS?.SETTINGS || 'fc_settings',
        liveCore.DEFAULT_SETTINGS
      );
      notify('Đã khôi phục cài đặt mặc định!', 'success');
      liveCore.setShowSettings(false);
      liveCore.setResetPending(false);
    } else {
      liveCore.setResetPending(true);
      notify('⚠️ Nhấn lần nữa để xác nhận!', 'warning');
      if (liveCore.resetTimeoutRef?.current) {
        clearTimeout(liveCore.resetTimeoutRef.current);
      }
      if (liveCore.resetTimeoutRef) {
        liveCore.resetTimeoutRef.current = setTimeout(
          () => (coreRef.current || liveCore).setResetPending(false),
          3000
        );
      }
    }
  };

  const handleReloadDefault = () => {
    const liveCore = coreRef.current || core;
    const activeLang = normalizeLang(liveCore.lang);
    const activeMode = normalizeDataMode(liveCore.dataMode);

    if (liveCore.resetPending) {
      if (liveCore.resetTimeoutRef?.current) {
        clearTimeout(liveCore.resetTimeoutRef.current);
        liveCore.resetTimeoutRef.current = null;
      }
      const defUrlKey =
        (STORAGE_KEYS?.DEFAULT_URL || 'fc_default_url') +
        '_' +
        activeLang +
        '_' +
        activeMode;
      let savedDefaultUrl = '';
      if (typeof localStorage !== 'undefined') {
        try {
          savedDefaultUrl = localStorage.getItem(defUrlKey) || '';
        } catch {
          savedDefaultUrl = '';
        }
      }
      const safeDefaultSheets = /** @type {Record<string, any>} */ (
        DEFAULT_SHEETS || {}
      );
      const fallbackSheet = String(
        safeDefaultSheets?.[activeLang]?.[activeMode] || ''
      ).trim();
      const linkToLoad = savedDefaultUrl || fallbackSheet;

      if (linkToLoad) {
        handleImport(linkToLoad, activeMode);
      } else {
        const storageKey = `fc_master_data_${activeLang}_${activeMode}`;
        setMasterDataCache(storageKey, /** @type {any} */ (null));
        const dbInstance = getDb();
        if (dbInstance) {
          Promise.resolve(
            typeof dbInstance.del === 'function'
              ? dbInstance.del(storageKey)
              : dbInstance.set(storageKey, null)
          ).catch((err) =>
            console.warn(
              '[DataIO] Clear master store failed:',
              getErrorMessage(err)
            )
          );
        }
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.removeItem(storageKey);
          } catch {
            // Bỏ qua lỗi xóa storage
          }
        }
        liveCore.setCards([]);
        Utils.safeLocalStorageSet('fc_data_' + activeLang, []);
        if (typeof liveCore.bumpMasterDataVersion === 'function') {
          liveCore.bumpMasterDataVersion();
        }
        notify('Đã làm trống dữ liệu!', 'success');
      }
      liveCore.setResetPending(false);
    } else {
      liveCore.setResetPending(true);
      const modeLabel = activeMode === 'sentence' ? 'Câu Văn' : 'Từ Vựng';
      notify(`⚠️ Nhấn lần nữa để tải lại dữ liệu ${modeLabel}!`, 'warning');
      if (liveCore.resetTimeoutRef?.current) {
        clearTimeout(liveCore.resetTimeoutRef.current);
      }
      if (liveCore.resetTimeoutRef) {
        liveCore.resetTimeoutRef.current = setTimeout(
          () => (coreRef.current || liveCore).setResetPending(false),
          3000
        );
      }
    }
  };

  // ==========================================================================
  // 6. SAVE / LOAD STATE (SAO LƯU & PHỤC HỒI FULL INDEXEDDB + LOCALSTORAGE)
  // ==========================================================================
  const handleExportSaveFile = async () => {
    beginLoading();
    try {
      await exportFullBackupFile();
      notify('Đã tạo file sao lưu đầy đủ thành công!', 'success');
    } catch (e) {
      console.error('Export save error:', getErrorMessage(e));
      notify('Lỗi khi tạo file sao lưu!', 'error');
    } finally {
      endLoading();
    }
  };

  /**
   * @param {File} file
   * @returns {Promise<boolean>}
   */
  const handleImportSaveFile = async (file) => {
    if (!file) {
      throw new Error('No file provided');
    }

    beginLoading();
    try {
      const { count } = await restoreFullBackupFile(file);
      if (count > 0) {
        notify(
          `Đã phục hồi ${count} mục dữ liệu. Đang khởi động lại...`,
          'success'
        );
        setTimeout(() => {
          window.location.reload();
        }, 1500);
        return true;
      }
      notify('File không chứa dữ liệu hợp lệ!', 'error');
      throw new Error('Invalid save file');
    } catch (err) {
      const msg = getErrorMessage(err);
      if (msg !== 'Invalid save file') {
        console.error('Import save error:', msg);
        notify('File bị lỗi hoặc không đúng định dạng!', 'error');
      }
      throw err;
    } finally {
      endLoading();
    }
  };

  return {
    handleImport,
    handleImportToNotebook,
    handleFileImport,
    handleManualImport,
    handleAddCard,
    handleExportExcel,
    handleExportLink,
    handleCopyForSheet,
    handleFetchApiKey,
    handleDownloadTemplate,
    handleResetSettings,
    handleReloadDefault,
    handleExportSaveFile,
    handleImportSaveFile,
    secureCopy
  };
};

export const useDataLogic = useDataIO;
export const Block6_3_useDataIO = useDataIO;

if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block6_3_useDataIO = useDataIO;
  win.Block15_useDataLogic = useDataIO;
  win.useDataLogic = useDataIO;
  win.useDataIO = useDataIO;
}

export default useDataIO;