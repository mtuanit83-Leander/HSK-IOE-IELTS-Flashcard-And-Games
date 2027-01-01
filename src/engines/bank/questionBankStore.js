// ============================================================================
// FILE: src/engines/bank/questionBankStore.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phase 3 (Thin Store 6 Kho Đề Chuẩn)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 09:00 (GMT+7)
// NHIỆM VỤ: Vỏ Thin Store (< 460 dòng — rút khỏi sổ nợ `1000line.md`) quản lý
//           6 Kho Đề Chuẩn (`fc_qbank_{en|zh}_{vocab|sentence|cocoon}`) trên
//           RAM Mirror 0ms <-> IndexedDB (`FcDB`, R05=0, R06A=0, R06B=0):
//           1. Ủy quyền toàn bộ chuẩn hóa 3 Schema, Lossless Round-Trip (P3-4),
//              Authoritative Override Merge (P3-8) & cắt trần sang mô-đun thuần
//              `./questionBankNormalizer.js`.
//           2. Tối ưu `saveBatch` từ O(N^2) xuống O(N) bằng Map chỉ mục tạm và
//              chỉ `trimBankToCap`/`scheduleFlush`/`seedLedgerSafe` 1 lần cuối
//              batch (P3-12).
//           3. Bổ sung 4 API quản trị & Backup/Restore: `removeItemOnly`,
//              `clearBank` (khóa `_hydrated[key] = true` chống ma đĩa P3-11),
//              `getMatrixStats` (ma trận 9 Cấp x Low/Mid/High 0ms) và
//              `hydrateFromSnapshot` (tương thích cả Browser lẫn jsdom P3-13).
//           4. Phát sự kiện Web Standard `fc:qbank-updated` (P3-14) để đồng bộ
//              tức thì giữa `LinkManagerModal` & `ExamPoolManagerModal`, giữ
//              nguyên 12/12 API cũ & duy nhất 1 named export (`Knip = 0`).
// ============================================================================

import { FcDB } from '../../services/db.js';
import { normalizeContentTiers } from '../pedagogy/grammarSyllabusEngine.js';
import { InstantDedupLedger } from './instantDedupLedger.js';
import {
  VALID_BANK_TYPES,
  normalizeLang,
  normalizeBankType,
  buildStorageKey,
  normalizeQueryLevelSet,
  shuffleCopy,
  trimBankToCap,
  resolveTargetBankType,
  buildVocabRecord,
  buildSentenceRecord,
  buildCocoonRecord,
  mergeDuplicateRecord,
  mergeBankArrays
} from './questionBankNormalizer.js';

// ============================================================================
// 1. HẰNG SỐ ĐỒNG BỘ, RAM MIRROR, KHÓA HYDRATION & HÀNG ĐỢI GHI ĐĨA
// ============================================================================

const DEBOUNCE_FLUSH_MS = 1500;
const QBANK_UPDATED_EVENT = 'fc:qbank-updated';

/** @type {Record<string, any[]>} */
const _banks = {};
/** @type {Record<string, boolean>} */
const _hydrated = {};
/** @type {Record<string, Promise<any[]>>} */
const _hydratePromises = {};
/** @type {Record<string, Set<string>>} */
const _deletedIds = {};
/** @type {Set<string>} */
const _dirtyKeys = new Set();
/** @type {Record<string, ReturnType<typeof setTimeout>>} */
const _flushTimers = {};
let _hooksBound = false;

/**
 * Định tuyến dựng bản ghi chuẩn theo đúng loại kho (`vocab` / `sentence` / `cocoon`).
 * @param {Record<string, any>} raw
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {Record<string, any> | null}
 */
const buildRecordByType = (raw, ctx, lang, bankType) =>
  bankType === 'cocoon'
    ? buildCocoonRecord(raw, ctx, lang)
    : bankType === 'sentence'
      ? buildSentenceRecord(raw, ctx, lang)
      : buildVocabRecord(raw, ctx, lang);

/**
 * Phát sự kiện Web Standard `fc:qbank-updated` để đồng bộ UI tức thì (P3-14, R06B = 0).
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {string} action
 */
const emitBankUpdated = (lang, bankType, action) => {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    try {
      window.dispatchEvent(
        new CustomEvent(QBANK_UPDATED_EVENT, {
          detail: { lang, bankType, scope: 'bank', action, ts: Date.now() }
        })
      );
    } catch {
      // Bỏ qua an toàn trên môi trường không hỗ trợ CustomEvent
    }
  }
};

/**
 * Ghi ngay 1 khóa kho xuống IndexedDB (no-op sạch trên jsdom khi thiếu `indexedDB`).
 * @param {string} storageKey
 * @returns {Promise<void>}
 */
const flushStorageKeyNow = async (storageKey) => {
  if (_flushTimers[storageKey]) {
    clearTimeout(_flushTimers[storageKey]);
    delete _flushTimers[storageKey];
  }
  if (!_dirtyKeys.has(storageKey)) return;
  _dirtyKeys.delete(storageKey);

  const snapshot = Array.isArray(_banks[storageKey]) ? _banks[storageKey] : [];
  if (typeof indexedDB === 'undefined' || !FcDB || typeof FcDB.set !== 'function') {
    return;
  }
  try {
    await FcDB.set(storageKey, snapshot);
  } catch (err) {
    _dirtyKeys.add(storageKey);
    console.warn(`[QuestionBankStore] Lỗi ghi IndexedDB (${storageKey}):`, err);
  }
};

/**
 * Gắn hook tự xả bộ nhớ đệm khi ẩn/đóng tab (chỉ gắn 1 lần duy nhất).
 */
const ensureLifecycleHooks = () => {
  if (_hooksBound || typeof window === 'undefined') return;
  _hooksBound = true;

  const flushAllDirty = () => {
    Array.from(_dirtyKeys).forEach((key) => {
      flushStorageKeyNow(key).catch(() => {});
    });
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAllDirty();
    });
  }
  window.addEventListener('pagehide', flushAllDirty);
  window.addEventListener('beforeunload', flushAllDirty);
};

/**
 * Đánh dấu kho cần ghi và lên lịch debounce 1.5s.
 * @param {string} storageKey
 */
const scheduleFlush = (storageKey) => {
  ensureLifecycleHooks();
  _dirtyKeys.add(storageKey);
  if (_flushTimers[storageKey]) clearTimeout(_flushTimers[storageKey]);
  _flushTimers[storageKey] = setTimeout(() => {
    flushStorageKeyNow(storageKey).catch(() => {});
  }, DEBOUNCE_FLUSH_MS);
};

/**
 * Gọi đồng bộ Seed chữ ký từ Kho Đề sang `InstantDedupLedger` (O(N) theo batch).
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {any[]} items
 */
const seedLedgerSafe = (lang, bankType, items) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  if (
    safeLedger &&
    typeof safeLedger.seedFromBankItems === 'function' &&
    Array.isArray(items) &&
    items.length > 0
  ) {
    try {
      safeLedger.seedFromBankItems(lang, bankType, items);
    } catch {
      // Không để lỗi phụ ảnh hưởng tới luồng chính
    }
  }
};

/**
 * Kiểm tra mã băm có nằm trong Sổ Đen vĩnh viễn của `InstantDedupLedger` hay không.
 * @param {'en' | 'zh'} lang
 * @param {string} exactHash
 * @returns {boolean}
 */
const isHashBlacklisted = (lang, exactHash) => {
  if (!exactHash) return false;
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  if (safeLedger && typeof safeLedger.isBlacklisted === 'function') {
    return Boolean(safeLedger.isBlacklisted(lang, exactHash));
  }
  return false;
};

/**
 * Chèn 1 bản ghi chuẩn vào mảng RAM của kho đích (khử trùng theo `exactHash`/`id`, chặn Blacklist).
 * @param {'en' | 'zh'} lang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @param {Record<string, any>} record
 * @returns {{ status: 'added' | 'merged' | 'blacklisted', id: string }}
 */
const upsertRecordInRam = (lang, bankType, record) => {
  if (isHashBlacklisted(lang, record.exactHash)) {
    return { status: 'blacklisted', id: '' };
  }
  const storageKey = buildStorageKey(lang, bankType);
  if (!Array.isArray(_banks[storageKey])) {
    _banks[storageKey] = [];
  }
  const list = _banks[storageKey];
  const existingIdx = list.findIndex(
    (it) => it && (it.exactHash === record.exactHash || it.id === record.id)
  );

  if (existingIdx >= 0) {
    list[existingIdx] = mergeDuplicateRecord(list[existingIdx], record);
    scheduleFlush(storageKey);
    return { status: 'merged', id: list[existingIdx].id };
  }

  list.push(record);
  _banks[storageKey] = trimBankToCap(list, bankType);
  scheduleFlush(storageKey);
  return { status: 'added', id: record.id };
};

// ============================================================================
// 2. ĐỘNG CƠ THỦ KHO THỐNG NHẤT (SINGLE NAMED EXPORT — KNIP = 0)
// ============================================================================

export const QuestionBankStore = {
  /**
   * Trả về khóa lưu trữ IndexedDB của 1 trong 6 kho đề.
   * @param {any} lang
   * @param {any} bankType
   * @returns {string}
   */
  getStorageKey: (lang, bankType) => buildStorageKey(lang, bankType),

  /**
   * Nạp Merge-Safe 1 kho từ IndexedDB lên RAM Mirror (Singleton Promise thật `p1 === p2`)
   * và tự động Seed chữ ký sang `InstantDedupLedger`.
   * @param {any} lang
   * @param {any} bankType
   * @returns {Promise<any[]>}
   */
  ensureHydrated: (lang, bankType) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);

    if (_hydrated[storageKey]) {
      return Promise.resolve(_banks[storageKey] || []);
    }
    if (_hydratePromises[storageKey]) {
      return _hydratePromises[storageKey];
    }

    const promise = (async () => {
      /** @type {any[]} */
      let diskData = [];
      if (typeof indexedDB !== 'undefined' && FcDB && typeof FcDB.get === 'function') {
        try {
          const loaded = await FcDB.get(storageKey);
          if (Array.isArray(loaded)) diskData = loaded;
        } catch (err) {
          console.warn(`[QuestionBankStore] Lỗi đọc IndexedDB (${storageKey}):`, err);
        }
      }

      // Bảo vệ P3-11/P3-13: nếu `clearBank` hoặc `hydrateFromSnapshot` đã chốt trong lúc chờ đọc đĩa
      if (_hydrated[storageKey]) {
        return _banks[storageKey] || [];
      }

      const ramSnapshot = Array.isArray(_banks[storageKey]) ? _banks[storageKey] : [];
      const hadRamItems = ramSnapshot.length > 0;
      const merged = mergeBankArrays(
        diskData,
        ramSnapshot,
        _deletedIds[storageKey],
        safeBankType
      );

      _banks[storageKey] = merged;
      _hydrated[storageKey] = true;
      delete _deletedIds[storageKey];

      seedLedgerSafe(safeLang, safeBankType, merged);
      if (hadRamItems) {
        scheduleFlush(storageKey);
      }
      return merged;
    })().finally(() => {
      delete _hydratePromises[storageKey];
    });

    _hydratePromises[storageKey] = promise;
    return promise;
  },

  /**
   * Nạp đồng thời cả 3 kho (`vocab`, `sentence`, `cocoon`) của 1 ngôn ngữ.
   * @param {any} lang
   * @returns {Promise<{ vocab: any[], sentence: any[], cocoon: any[] }>}
   */
  ensureAllHydrated: async (lang) => {
    const safeLang = normalizeLang(lang);
    const [vocab, sentence, cocoon] = await Promise.all([
      QuestionBankStore.ensureHydrated(safeLang, 'vocab'),
      QuestionBankStore.ensureHydrated(safeLang, 'sentence'),
      QuestionBankStore.ensureHydrated(safeLang, 'cocoon')
    ]);
    return { vocab, sentence, cocoon };
  },

  /**
   * Đọc đồng bộ 0ms danh sách bản ghi hiện có trên RAM Mirror của 1 kho.
   * @param {any} lang
   * @param {any} bankType
   * @returns {any[]}
   */
  getBankItems: (lang, bankType) => {
    const key = buildStorageKey(lang, bankType);
    return Array.isArray(_banks[key]) ? _banks[key] : [];
  },

  /**
   * Nạp trực tiếp dữ liệu từ Backup `.json` lên RAM Mirror (Browser & jsdom P3-13).
   * @param {any} lang
   * @param {any} bankType
   * @param {any[]} rawItems
   * @returns {number}
   */
  hydrateFromSnapshot: (lang, bankType, rawItems) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);

    if (_flushTimers[storageKey]) {
      clearTimeout(_flushTimers[storageKey]);
      delete _flushTimers[storageKey];
    }
    _dirtyKeys.delete(storageKey);
    delete _deletedIds[storageKey];

    /** @type {any[]} */
    const normalized = [];
    if (Array.isArray(rawItems)) {
      for (let i = 0; i < rawItems.length; i += 1) {
        const raw = rawItems[i];
        if (!raw || typeof raw !== 'object') continue;
        const rec = buildRecordByType(
          raw,
          { lang: safeLang, bankType: safeBankType, source: raw.source || 'ai' },
          safeLang,
          safeBankType
        );
        if (rec) normalized.push(rec);
      }
    }

    const cleanItems = mergeBankArrays([], normalized, undefined, safeBankType);
    _banks[storageKey] = cleanItems;
    _hydrated[storageKey] = true;

    seedLedgerSafe(safeLang, safeBankType, cleanItems);
    emitBankUpdated(safeLang, safeBankType, 'hydrated_snapshot');
    return cleanItems.length;
  },

  /**
   * Tự động thu hoạch bản nguyên mẫu 0ms ngay cửa ra Producer vào đúng 1 trong 6 Kho Đề.
   * @param {Record<string, any> | null | undefined} rawItem
   * @param {Record<string, any>} [ctx={}]
   * @returns {{ saved: boolean, count: number, bankType: string, ids: string[], skippedReason?: string }}
   */
  autoVault: (rawItem, ctx = {}) => {
    if (!rawItem || typeof rawItem !== 'object') {
      return { saved: false, count: 0, bankType: 'vocab', ids: [], skippedReason: 'invalid_item' };
    }
    const source = String(rawItem.source || ctx?.source || 'ai');
    if (
      source === 'ai' &&
      (rawItem._isRescued === true || rawItem.isAiGenerated === false)
    ) {
      return {
        saved: false,
        count: 0,
        bankType: 'vocab',
        ids: [],
        skippedReason: 'rescued_rejected'
      };
    }

    const lang = normalizeLang(ctx?.lang || rawItem.lang || rawItem.language);
    const bankType = resolveTargetBankType(rawItem, ctx);

    // Rã mảng pairs[] của Match / Match Hard thành từng bản ghi độc lập sạch
    const t = String(ctx?.type || '').toLowerCase();
    if (
      (t === 'match' || t === 'match_hard' || t === 'ioe_match') &&
      Array.isArray(rawItem.pairs) &&
      rawItem.pairs.length > 0
    ) {
      /** @type {string[]} */
      const savedIds = [];
      for (let i = 0; i < rawItem.pairs.length; i += 1) {
        const pair = rawItem.pairs[i];
        if (!pair || typeof pair !== 'object') continue;
        const pairTerm = String(pair.term || pair.left || pair.word || '').trim();
        const pairDef = String(pair.definition || pair.right || pair.meaning || '').trim();
        if (!pairTerm || !pairDef) continue;

        const pairPayload =
          bankType === 'sentence'
            ? {
                originType: 'match',
                fullSentence: pairTerm,
                translation: pairDef,
                level: rawItem.level || ctx?.level,
                contentTier: rawItem.contentTier || ctx?.contentTier,
                topic: rawItem.topic || ctx?.topic,
                source
              }
            : {
                subType: 'match',
                target: pairTerm,
                definition: pairDef,
                pronunciation: pair.pronunciation || '',
                level: rawItem.level || ctx?.level,
                contentTier: rawItem.contentTier || ctx?.contentTier,
                topic: rawItem.topic || ctx?.topic,
                source
              };
        const rec = buildRecordByType(pairPayload, { ...ctx, type: 'match' }, lang, bankType);
        if (!rec) continue;
        const res = upsertRecordInRam(lang, bankType, rec);
        if (res.status !== 'blacklisted' && res.id) {
          savedIds.push(res.id);
        }
      }
      if (savedIds.length > 0) emitBankUpdated(lang, bankType, 'auto_vault');
      return { saved: savedIds.length > 0, count: savedIds.length, bankType, ids: savedIds };
    }

    const record = buildRecordByType(rawItem, ctx, lang, bankType);
    if (!record) {
      return { saved: false, count: 0, bankType, ids: [], skippedReason: 'malformed_record' };
    }

    const res = upsertRecordInRam(lang, bankType, record);
    if (res.status === 'blacklisted') {
      return { saved: false, count: 0, bankType, ids: [], skippedReason: 'blacklisted' };
    }
    emitBankUpdated(lang, bankType, 'auto_vault');
    return { saved: true, count: 1, bankType, ids: [res.id] };
  },

  /**
   * Nhập hàng loạt bản ghi (Excel / Google Sheets / Di cư) với độ phức tạp O(N) (P3-12):
   * dựng Map chỉ mục 1 lần, hỗ trợ Authoritative Override Merge (P3-8), chỉ cắt trần,
   * flush, seed Ledger & phát `fc:qbank-updated` đúng 1 lần ở cuối batch.
   * @param {any} lang
   * @param {any} bankType
   * @param {any[]} items
   * @param {{ source?: 'excel' | 'sheet' | 'legacy' | 'ai' }} [options={}]
   * @returns {{ added: number, merged: number, skipped: number }}
   */
  saveBatch: (lang, bankType, items, options = {}) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    if (!Array.isArray(items) || items.length === 0) {
      return { added: 0, merged: 0, skipped: 0 };
    }

    const storageKey = buildStorageKey(safeLang, safeBankType);
    if (!Array.isArray(_banks[storageKey])) {
      _banks[storageKey] = [];
    }
    const list = _banks[storageKey];

    /** @type {Map<string, number>} */
    const hashToIndex = new Map();
    /** @type {Map<string, number>} */
    const idToIndex = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const it = list[i];
      if (!it) continue;
      if (it.exactHash) hashToIndex.set(String(it.exactHash), i);
      if (it.id) idToIndex.set(String(it.id), i);
    }

    let added = 0;
    let merged = 0;
    let skipped = 0;
    /** @type {any[]} */
    const acceptedRecords = [];

    for (let i = 0; i < items.length; i += 1) {
      const raw = items[i];
      if (!raw || typeof raw !== 'object') {
        skipped += 1;
        continue;
      }
      const ctx = {
        lang: safeLang,
        bankType: safeBankType,
        source: options.source || raw.source || 'excel'
      };
      const record = buildRecordByType(raw, ctx, safeLang, safeBankType);
      if (!record || isHashBlacklisted(safeLang, record.exactHash)) {
        skipped += 1;
        continue;
      }

      const existingIdx = hashToIndex.has(record.exactHash)
        ? hashToIndex.get(record.exactHash)
        : idToIndex.has(record.id)
          ? idToIndex.get(record.id)
          : undefined;

      if (existingIdx !== undefined && list[existingIdx]) {
        const mergedItem = mergeDuplicateRecord(list[existingIdx], record);
        list[existingIdx] = mergedItem;
        if (mergedItem.exactHash) hashToIndex.set(String(mergedItem.exactHash), existingIdx);
        if (mergedItem.id) idToIndex.set(String(mergedItem.id), existingIdx);
        merged += 1;
        acceptedRecords.push(mergedItem);
      } else {
        const newIdx = list.length;
        list.push(record);
        if (record.exactHash) hashToIndex.set(String(record.exactHash), newIdx);
        if (record.id) idToIndex.set(String(record.id), newIdx);
        added += 1;
        acceptedRecords.push(record);
      }
    }

    if (added > 0 || merged > 0) {
      _banks[storageKey] = trimBankToCap(list, safeBankType);
      scheduleFlush(storageKey);
      seedLedgerSafe(safeLang, safeBankType, acceptedRecords);
      emitBankUpdated(safeLang, safeBankType, 'save_batch');
    }
    return { added, merged, skipped };
  },

  /**
   * Truy vấn đa điều kiện trên 1 Kho Đề (Multi-Select `levels[]`, `contentTiers[]`,
   * `grammarFocusId`, `askMode`, chứng chỉ Sư phạm) ưu tiên Least-Recently-Played.
   * @param {Record<string, any>} [filter={}]
   * @returns {any[]}
   */
  query: (filter = {}) => {
    const safeLang = normalizeLang(filter.lang);
    const safeBankType = normalizeBankType(filter.bankType);
    const items = QuestionBankStore.getBankItems(safeLang, safeBankType);
    if (items.length === 0) return [];

    const levelSet = normalizeQueryLevelSet(filter.levels ?? filter.level, safeLang);
    const tierSet =
      filter.contentTiers !== undefined && filter.contentTiers !== null
        ? new Set(normalizeContentTiers(filter.contentTiers))
        : filter.contentTier
          ? new Set(normalizeContentTiers(filter.contentTier))
          : null;
    const rawFocus = String(filter.grammarFocusId || '').trim();
    const pinnedFocus = rawFocus && rawFocus.toLowerCase() !== 'auto' ? rawFocus : '';
    const subTypeSet =
      Array.isArray(filter.subTypes) && filter.subTypes.length > 0
        ? new Set(filter.subTypes.map((s) => String(s).toLowerCase()))
        : null;
    const originTypeSet =
      Array.isArray(filter.originTypes) && filter.originTypes.length > 0
        ? new Set(filter.originTypes.map((s) => String(s).toLowerCase()))
        : null;
    const excludeSet =
      Array.isArray(filter.excludeIds) && filter.excludeIds.length > 0
        ? new Set(filter.excludeIds.map((id) => String(id)))
        : null;

    const matched = items.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (isHashBlacklisted(safeLang, item.exactHash)) return false;
      if (excludeSet && excludeSet.has(String(item.id))) return false;
      if (levelSet.size > 0 && !levelSet.has(item.level)) return false;
      if (tierSet && tierSet.size > 0 && !tierSet.has(item.contentTier)) return false;
      if (pinnedFocus && item.grammarTopicId !== pinnedFocus) return false;
      if (subTypeSet && !subTypeSet.has(String(item.subType || '').toLowerCase())) {
        return false;
      }
      if (
        originTypeSet &&
        !originTypeSet.has(String(item.originType || '').toLowerCase())
      ) {
        return false;
      }
      if (filter.askMode && item.askMode !== filter.askMode) return false;
      if (filter.optionsLang && item.optionsLang !== filter.optionsLang) return false;
      if (filter.listeningEligibleOnly && item.listeningEligible !== true) return false;
      if (filter.pedagogyVerifiedOnly && item.pedagogyVerified !== true) return false;
      if (filter.openClozeSafeOnly && item.openClozeSafe !== true) return false;
      return true;
    });

    if (matched.length === 0) return [];

    const freshGroup = shuffleCopy(matched.filter((it) => (Number(it.playCount) || 0) === 0));
    const playedGroup = shuffleCopy(matched.filter((it) => (Number(it.playCount) || 0) > 0)).sort(
      (a, b) => {
        const tDiff = (Number(a.lastPlayedAt) || 0) - (Number(b.lastPlayedAt) || 0);
        if (tDiff !== 0) return tDiff;
        return (Number(a.playCount) || 0) - (Number(b.playCount) || 0);
      }
    );

    const combined = [...freshGroup, ...playedGroup];
    const limit = Number(filter.limit) || 0;
    return limit > 0 ? combined.slice(0, limit) : combined;
  },

  /**
   * Đánh dấu các bản ghi đã được chơi để xoay vòng Least-Recently-Played.
   * @param {any} lang
   * @param {any} bankType
   * @param {string | string[]} ids
   * @returns {number}
   */
  markPlayed: (lang, bankType, ids) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);
    const list = _banks[storageKey];
    if (!Array.isArray(list) || list.length === 0) return 0;

    const idSet = new Set((Array.isArray(ids) ? ids : [ids]).map((v) => String(v)));
    const now = Date.now();
    let updated = 0;

    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && idSet.has(String(list[i].id))) {
        list[i] = {
          ...list[i],
          playCount: (Number(list[i].playCount) || 0) + 1,
          lastPlayedAt: now,
          updatedAt: now
        };
        updated += 1;
      }
    }
    if (updated > 0) {
      scheduleFlush(storageKey);
      emitBankUpdated(safeLang, safeBankType, 'mark_played');
    }
    return updated;
  },

  /**
   * Xóa 1 câu khỏi Kho Đề NHƯNG KHÔNG ghi vào Sổ Đen Blacklist (cho phép nhập lại sau).
   * @param {any} lang
   * @param {any} bankType
   * @param {string} itemId
   * @returns {boolean}
   */
  removeItemOnly: (lang, bankType, itemId) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);
    const targetId = String(itemId || '').trim();
    if (!targetId) return false;

    if (!_deletedIds[storageKey]) _deletedIds[storageKey] = new Set();
    _deletedIds[storageKey].add(targetId);

    const list = _banks[storageKey];
    if (!Array.isArray(list) || list.length === 0) return false;
    const idx = list.findIndex((it) => it && String(it.id) === targetId);
    if (idx < 0) return false;

    list.splice(idx, 1);
    scheduleFlush(storageKey);
    emitBankUpdated(safeLang, safeBankType, 'remove_item');
    return true;
  },

  /**
   * Xóa 1 câu lỗi khỏi Kho Đề và ghi vĩnh viễn mã băm vào Sổ Đen Blacklist.
   * @param {any} lang
   * @param {any} bankType
   * @param {string} itemId
   * @param {string} [reason='user_deleted']
   * @returns {boolean}
   */
  removeAndBlacklist: (lang, bankType, itemId, reason = 'user_deleted') => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);
    const targetId = String(itemId || '').trim();
    if (!targetId) return false;

    if (!_deletedIds[storageKey]) _deletedIds[storageKey] = new Set();
    _deletedIds[storageKey].add(targetId);

    const list = _banks[storageKey];
    if (!Array.isArray(list) || list.length === 0) return false;
    const idx = list.findIndex((it) => it && String(it.id) === targetId);
    if (idx < 0) return false;

    const [removed] = list.splice(idx, 1);
    const safeLedger = /** @type {any} */ (InstantDedupLedger);
    if (
      removed?.exactHash &&
      safeLedger &&
      typeof safeLedger.addToBlacklist === 'function'
    ) {
      safeLedger.addToBlacklist(safeLang, removed.exactHash, reason);
    }
    scheduleFlush(storageKey);
    emitBankUpdated(safeLang, safeBankType, 'remove_and_blacklist');
    return true;
  },

  /**
   * Làm rỗng sạch 1 trong 6 Kho Đề và khóa `_hydrated[key] = true` chống ma đĩa hồi sinh (P3-11).
   * @param {any} lang
   * @param {any} bankType
   * @returns {number}
   */
  clearBank: (lang, bankType) => {
    const safeLang = normalizeLang(lang);
    const safeBankType = normalizeBankType(bankType);
    const storageKey = buildStorageKey(safeLang, safeBankType);
    const prevCount = Array.isArray(_banks[storageKey]) ? _banks[storageKey].length : 0;

    _banks[storageKey] = [];
    _hydrated[storageKey] = true;
    delete _deletedIds[storageKey];
    scheduleFlush(storageKey);
    emitBankUpdated(safeLang, safeBankType, 'clear_bank');
    return prevCount;
  },

  /**
   * Tổng hợp thống kê nhanh (0ms trên RAM Mirror) của 3 Kho Đề theo ngôn ngữ.
   * @param {any} lang
   * @returns {Record<string, any>}
   */
  getStats: (lang) => {
    const safeLang = normalizeLang(lang);
    /** @type {Record<string, any>} */
    const stats = {
      lang: safeLang,
      total: 0,
      byType: { vocab: 0, sentence: 0, cocoon: 0 },
      byLevel: {},
      byTier: { low: 0, middle: 0, high: 0 },
      bySource: { ai: 0, excel: 0, sheet: 0, legacy: 0 },
      pedagogyVerifiedCount: 0,
      listeningEligibleCount: 0
    };

    for (let tIdx = 0; tIdx < VALID_BANK_TYPES.length; tIdx += 1) {
      const bType = VALID_BANK_TYPES[tIdx];
      const items = QuestionBankStore.getBankItems(safeLang, bType);
      stats.byType[bType] = items.length;
      stats.total += items.length;

      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (!it) continue;
        stats.byLevel[it.level] = (stats.byLevel[it.level] || 0) + 1;
        if (stats.byTier[it.contentTier] !== undefined) {
          stats.byTier[it.contentTier] += 1;
        }
        const src = String(it.source || 'ai');
        stats.bySource[src] = (stats.bySource[src] || 0) + 1;
        if (it.pedagogyVerified === true) stats.pedagogyVerifiedCount += 1;
        if (it.listeningEligible === true) stats.listeningEligibleCount += 1;
      }
    }
    return stats;
  },

  /**
   * Tạo Ma trận thống kê 9 Cấp (`level_1..9`) x 3 Bậc (`low/middle/high`) x 3 Kho (0ms RAM Mirror).
   * @param {any} lang
   * @returns {{
   *   lang: 'en' | 'zh',
   *   total: number,
   *   byType: { vocab: number, sentence: number, cocoon: number },
   *   bySource: Record<string, number>,
   *   matrix: Array<{ level: string, levelNum: number, total: number, low: number, middle: number, high: number, vocab: number, sentence: number, cocoon: number }>
   * }}
   */
  getMatrixStats: (lang) => {
    const safeLang = normalizeLang(lang);
    /** @type {Record<string, { level: string, levelNum: number, total: number, low: number, middle: number, high: number, vocab: number, sentence: number, cocoon: number }>} */
    const rowMap = {};
    /** @type {Array<{ level: string, levelNum: number, total: number, low: number, middle: number, high: number, vocab: number, sentence: number, cocoon: number }>} */
    const matrix = [];
    for (let n = 1; n <= 9; n += 1) {
      const levelKey = `${safeLang}_level_${n}`;
      const row = {
        level: levelKey,
        levelNum: n,
        total: 0,
        low: 0,
        middle: 0,
        high: 0,
        vocab: 0,
        sentence: 0,
        cocoon: 0
      };
      rowMap[levelKey] = row;
      matrix.push(row);
    }

    const byType = { vocab: 0, sentence: 0, cocoon: 0 };
    /** @type {Record<string, number>} */
    const bySource = { ai: 0, excel: 0, sheet: 0, legacy: 0 };
    let total = 0;

    for (let tIdx = 0; tIdx < VALID_BANK_TYPES.length; tIdx += 1) {
      const bType = VALID_BANK_TYPES[tIdx];
      const items = QuestionBankStore.getBankItems(safeLang, bType);
      byType[bType] = items.length;
      total += items.length;

      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (!it) continue;
        const src = String(it.source || 'ai');
        bySource[src] = (bySource[src] || 0) + 1;
        const row = rowMap[it.level];
        if (!row) continue;
        row.total += 1;
        row[bType] += 1;
        if (
          it.contentTier === 'low' ||
          it.contentTier === 'middle' ||
          it.contentTier === 'high'
        ) {
          row[it.contentTier] += 1;
        }
      }
    }

    return { lang: safeLang, total, byType, bySource, matrix };
  },

  /**
   * Ép ghi ngay toàn bộ kho đang dirty xuống IndexedDB (dành cho Backup & Unit Test).
   * @param {any} [lang]
   * @param {any} [bankType]
   * @returns {Promise<void>}
   */
  flushNow: async (lang, bankType) => {
    if (lang && bankType) {
      await flushStorageKeyNow(buildStorageKey(lang, bankType));
      return;
    }
    const keys = lang
      ? VALID_BANK_TYPES.map((bt) => buildStorageKey(lang, bt))
      : Array.from(_dirtyKeys);
    await Promise.all(keys.map((k) => flushStorageKeyNow(k)));
  },

  /**
   * Dọn sạch RAM Mirror, timer debounce & khóa Hydration (an toàn cho Vitest/jsdom).
   */
  resetMemory: () => {
    Object.keys(_flushTimers).forEach((k) => {
      clearTimeout(_flushTimers[k]);
      delete _flushTimers[k];
    });
    Object.keys(_banks).forEach((k) => delete _banks[k]);
    Object.keys(_hydrated).forEach((k) => delete _hydrated[k]);
    Object.keys(_hydratePromises).forEach((k) => delete _hydratePromises[k]);
    Object.keys(_deletedIds).forEach((k) => delete _deletedIds[k]);
    _dirtyKeys.clear();
  }
};