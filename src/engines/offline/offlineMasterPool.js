// ============================================================================
// FILE: src/engines/offline/offlineMasterPool.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lớp 3 DAG)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:46 (GMT+7)
// NHIỆM VỤ: Quản lý Kho Tổng Master Pool (Pure Read-Only — 0 ghi RAM/Storage)
//           và kiến trúc `Deck-First Fallback` đồng nhất cho cả 4 động cơ Offline:
//           1. Kết nối trực tiếp Bộ đệm RAM Mirror 0ms (`getMasterDataCache`)
//              của 4 kho `fc_master_data_{en|zh}_{vocab|sentence}`, tuyệt đối
//              KHÔNG gọi `safeJsonParse` để tránh side-effect ghi ngược lên
//              `globalThis.__fcMasterDataCache` trong Vitest/runtime.
//           2. Bộ đệm `Dual-Signature Cache` O(9) kiểm tra đồng thời tham chiếu
//              RAM Mirror + chữ ký độ dài từng cấp độ (chống cả mutate tại chỗ)
//              + chuỗi thô legacy `localStorage` (Zero-Stale, 0 JSON.parse thừa).
//           3. `partitionCardPools`: Tách sạch 2 kho `deckCards` (ưu tiên 100%
//              bộ thẻ đang học) và `masterOnlyCards` (đã loại trùng `term` NFC
//              chống Homograph Self-Distraction & lọc sạch ngôn ngữ EN/ZH).
//              [Ver 1.1]: Chuẩn hóa tham số tùy chọn `lang = ''` & JSDoc
//              `@param {any} [lang='']` diệt dứt điểm lỗi TS1016 (`checkJs`).
//           4. `resolveEnrichedAnchorCard` & `inferDeckLevelSet`: Tự bù siêu dữ
//              liệu (partOfSpeech, topic, level) từ RAM Mirror cho thẻ Sổ tay
//              khuyết trường và suy luận cấp độ đại diện của bộ thẻ.
// ============================================================================

import { getMasterDataCache } from '../../utils/helpers.js';
import {
  HANZI_REGEX,
  normalizeCompareKey,
  resolveSafeLang,
  extractTokenSet
} from './offlineTextUtils.js';

/**
 * @typedef {Object} MasterPoolCacheEntry
 * @property {any} ramMode0
 * @property {string} ramSig0
 * @property {any} ramMode1
 * @property {string} ramSig1
 * @property {string | null} rawFlat
 * @property {string | null} rawMode0
 * @property {string | null} rawMode1
 * @property {Record<string, any>[]} data
 */

/**
 * @typedef {Object} PartitionedCardPools
 * @property {Record<string, any>[]} deckCards Thẻ sạch thuộc bộ đang học (đã khử trùng NFC)
 * @property {Record<string, any>[]} masterOnlyCards Thẻ thật từ Master Pool không trùng `term` với `deckCards`
 * @property {Record<string, any>[]} rawMasterPool Toàn bộ thẻ sạch từ Master Pool (phục vụ tra cứu bù metadata mỏ neo)
 * @property {Record<string, any>[]} allCards Danh sách gộp có thứ tự `[...deckCards, ...masterOnlyCards]`
 */

// Bộ nhớ đệm Dual-Signature theo cặp `(safeLang, primaryMode)` — Zero-Stale, 0 JSON.parse thừa
/** @type {Map<string, MasterPoolCacheEntry>} */
const MASTER_POOL_CACHE = new Map();

// ============================================================================
// 1. HÀM PHỤ TRỢ NỘI BỘ (PURE READ-ONLY, CHỮ KÝ O(9) & LỌC NGÔN NGỮ SẠCH)
// ============================================================================

/**
 * Kiểm tra đối tượng có phải Plain Object hợp lệ của Kho Master Data hay không.
 *
 * @param {any} value
 * @returns {boolean}
 */
const isPlainMasterObject = (value) => {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  );
};

/**
 * Tính chữ ký độ dài siêu nhẹ O(9) = O(1) cho 1 đối tượng Kho Master Data trên RAM Mirror
 * nhằm phát hiện chính xác cả trường hợp mảng bên trong bị mutate tại chỗ.
 *
 * @param {any} ramObj
 * @returns {string}
 */
const computeRamObjectSignature = (ramObj) => {
  if (!isPlainMasterObject(ramObj)) return '';
  const keys = Object.keys(ramObj);
  if (keys.length === 0) return 'empty';
  /** @type {string[]} */
  const parts = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const bucket = ramObj[k];
    const len = Array.isArray(bucket) ? bucket.length : -1;
    parts.push(`${k}:${len}`);
  }
  return parts.join('|');
};

/**
 * Parse chuỗi JSON thô từ `localStorage` hoàn toàn Pure Read-Only (không ghi vào RAM Mirror).
 *
 * @param {string | null} raw
 * @param {any} fallback
 * @returns {any}
 */
const parseRawJsonReadOnly = (raw, fallback) => {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Kiểm tra thẻ trong Master Pool có thuộc đúng hệ ngôn ngữ đang chơi hay không
 * (ngăn dữ liệu bảng tính nhập nhầm ngôn ngữ làm bẩn đáp án nhiễu).
 *
 * @param {any} card
 * @param {'en' | 'zh'} safeLang
 * @returns {boolean}
 */
const isCardLanguageClean = (card, safeLang) => {
  if (!card || typeof card !== 'object' || !card.term) return false;
  const termStr = String(card.term).trim();
  if (!termStr) return false;
  if (safeLang === 'zh') {
    return HANZI_REGEX.test(termStr);
  }
  return !HANZI_REGEX.test(termStr);
};

/**
 * Kiểm tra một trường metadata có giá trị thực sự hay không (hỗ trợ cả chuỗi lẫn mảng).
 *
 * @param {any} val
 * @returns {boolean}
 */
const hasMetadataValue = (val) => {
  if (Array.isArray(val)) {
    return val.some((item) => Boolean(String(item ?? '').trim()));
  }
  return Boolean(String(val ?? '').trim());
};

/**
 * Đưa danh sách thẻ vào `dedupMap` theo chuẩn NFC (tự gắn `levelKey` nếu thẻ khuyết `level`,
 * tuyệt đối không mutate thẻ gốc nằm trên RAM Mirror).
 *
 * @param {any} list
 * @param {Map<string, Record<string, any>>} dedupMap
 * @param {string} [fallbackLevelKey='']
 */
const pushCardsIntoPoolMap = (list, dedupMap, fallbackLevelKey = '') => {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    const card = list[i];
    if (!card || typeof card !== 'object' || !card.term) continue;
    const termKey = normalizeCompareKey(card.term);
    if (!termKey || dedupMap.has(termKey)) continue;

    if (fallbackLevelKey && !hasMetadataValue(card.level)) {
      dedupMap.set(termKey, { ...card, level: fallbackLevelKey });
    } else {
      dedupMap.set(termKey, card);
    }
  }
};

/**
 * Trích xuất toàn bộ thẻ từ 1 đối tượng Kho Master Data dạng `{ [levelKey]: Card[] }`.
 *
 * @param {any} masterObj
 * @param {Map<string, Record<string, any>>} dedupMap
 */
const pushMasterObjectIntoPoolMap = (masterObj, dedupMap) => {
  if (!isPlainMasterObject(masterObj)) return;
  const entries = Object.entries(masterObj);
  for (let i = 0; i < entries.length; i++) {
    const [levelKey, levelCards] = entries[i];
    if (Array.isArray(levelCards)) {
      pushCardsIntoPoolMap(levelCards, dedupMap, levelKey);
    }
  }
};

// ============================================================================
// 2. ĐỌC TỔNG KHO MASTER POOL (RAM MIRROR 0ms + LEGACY STORAGE FALLBACK)
// ============================================================================

/**
 * Đọc Tổng kho Master Pool cho ngôn ngữ `lang` theo chế độ `modeHint` (`'vocab'` / `'sentence'`):
 * - Ưu tiên đọc tức thì 0ms từ RAM Mirror (`getMasterDataCache`).
 * - Fallback đọc `localStorage` thuần Read-Only (tương thích dữ liệu cũ & unit test).
 * - Bảo vệ bằng Dual-Signature Cache O(9) chống dữ liệu cũ lẫn mutate tại chỗ.
 *
 * @param {any} lang
 * @param {string} [modeHint='']
 * @returns {Record<string, any>[]}
 */
export const getMasterPool = (lang, modeHint = '') => {
  const safeLang = resolveSafeLang(lang);
  const modesToRead =
    modeHint === 'sentence'
      ? ['sentence', 'vocab']
      : modeHint === 'word' || modeHint === 'vocab'
      ? ['vocab', 'sentence']
      : ['vocab', 'sentence'];

  const keyFlat = `fc_data_${safeLang}`;
  const keyMode0 = `fc_master_data_${safeLang}_${modesToRead[0]}`;
  const keyMode1 = `fc_master_data_${safeLang}_${modesToRead[1]}`;
  const cacheKey = `${safeLang}:${modesToRead[0]}`;

  // 1. Đọc thuần Read-Only từ RAM Mirror 0ms (không ghi ngược, không kích hoạt side-effect)
  const rawRamMode0 = getMasterDataCache(keyMode0, null);
  const rawRamMode1 = getMasterDataCache(keyMode1, null);
  const ramMode0 = isPlainMasterObject(rawRamMode0) ? rawRamMode0 : null;
  const ramMode1 = isPlainMasterObject(rawRamMode1) ? rawRamMode1 : null;
  const ramSig0 = ramMode0 ? computeRamObjectSignature(ramMode0) : '';
  const ramSig1 = ramMode1 ? computeRamObjectSignature(ramMode1) : '';

  // 2. Đọc chữ ký chuỗi thô từ localStorage (chỉ làm fallback nếu chưa có trên RAM Mirror)
  const hasStorage = typeof localStorage !== 'undefined';
  /** @type {string | null} */
  let rawFlat = null;
  /** @type {string | null} */
  let rawMode0 = null;
  /** @type {string | null} */
  let rawMode1 = null;

  if (hasStorage) {
    try {
      rawFlat = localStorage.getItem(keyFlat);
      if (!ramMode0) rawMode0 = localStorage.getItem(keyMode0);
      if (!ramMode1) rawMode1 = localStorage.getItem(keyMode1);
    } catch (err) {
      console.warn('[offlineMasterPool] Lỗi đọc chữ ký localStorage:', err);
    }
  }

  // 3. Kiểm tra Dual-Signature Cache O(9)
  const cached = MASTER_POOL_CACHE.get(cacheKey);
  if (
    cached &&
    cached.ramMode0 === ramMode0 &&
    cached.ramSig0 === ramSig0 &&
    cached.ramMode1 === ramMode1 &&
    cached.ramSig1 === ramSig1 &&
    cached.rawFlat === rawFlat &&
    cached.rawMode0 === rawMode0 &&
    cached.rawMode1 === rawMode1
  ) {
    // Trả bản sao nông để bảo vệ bộ đệm khỏi các thao tác mutate bên ngoài
    return cached.data.slice();
  }

  // 4. Tổng hợp dữ liệu mới nhất (Ưu tiên kho đúng mode trước -> kho phụ -> fc_data legacy)
  /** @type {Map<string, Record<string, any>>} */
  const dedupMap = new Map();

  if (ramMode0) {
    pushMasterObjectIntoPoolMap(ramMode0, dedupMap);
  } else if (rawMode0) {
    pushMasterObjectIntoPoolMap(parseRawJsonReadOnly(rawMode0, null), dedupMap);
  }

  if (ramMode1) {
    pushMasterObjectIntoPoolMap(ramMode1, dedupMap);
  } else if (rawMode1) {
    pushMasterObjectIntoPoolMap(parseRawJsonReadOnly(rawMode1, null), dedupMap);
  }

  if (rawFlat) {
    const flatCards = parseRawJsonReadOnly(rawFlat, []);
    pushCardsIntoPoolMap(flatCards, dedupMap);
  }

  const result = Array.from(dedupMap.values());
  MASTER_POOL_CACHE.set(cacheKey, {
    ramMode0,
    ramSig0,
    ramMode1,
    ramSig1,
    rawFlat,
    rawMode0,
    rawMode1,
    data: result
  });

  return result.slice();
};

// ============================================================================
// 3. TÁCH KHO `DECK-FIRST` & CHỐNG TỰ GÂY NHIỄU (HOMOGRAPH SELF-DISTRACTION)
// ============================================================================

/**
 * Tách đôi dữ liệu thành 2 kho rạch ròi theo nguyên tắc `Deck-First Fallback`:
 * - `deckCards`: 100% thẻ sạch từ bộ thẻ đang chơi (`deck`), đã khử trùng NFC.
 * - `masterOnlyCards`: Chỉ gồm thẻ thật từ Master Pool (RAM Mirror + legacy storage)
 *   có `term` KHÔNG trùng với bất kỳ thẻ nào trong `deck` và khớp sạch ngôn ngữ EN/ZH.
 * - `rawMasterPool`: Toàn bộ thẻ từ Master Pool (giữ nguyên để tra cứu bù metadata mỏ neo).
 * - `allCards`: Danh sách gộp có thứ tự `[...deckCards, ...masterOnlyCards]`.
 *
 * @param {any[]} [deck=[]]
 * @param {any} [lang='']
 * @param {string} [modeHint='']
 * @param {((card: Record<string, any>) => boolean) | null} [filterFn=null]
 * @returns {PartitionedCardPools}
 */
export const partitionCardPools = (deck = [], lang = '', modeHint = '', filterFn = null) => {
  const safeLang = resolveSafeLang(lang);
  const safeDeck = Array.isArray(deck) ? deck : [];
  const hasFilter = typeof filterFn === 'function';

  // Bước 1: Đánh chỉ mục toàn bộ `term` có trong bộ đang học để chặn Homograph Self-Distraction
  /** @type {Set<string>} */
  const allDeckTermKeys = new Set();
  /** @type {Map<string, Record<string, any>>} */
  const deckMap = new Map();

  for (let i = 0; i < safeDeck.length; i++) {
    const card = safeDeck[i];
    if (!card || typeof card !== 'object' || !card.term) continue;
    const termKey = normalizeCompareKey(card.term);
    if (!termKey) continue;

    allDeckTermKeys.add(termKey);
    if (hasFilter && !filterFn(card)) continue;
    if (!deckMap.has(termKey)) {
      deckMap.set(termKey, card);
    }
  }

  // Bước 2: Rút thẻ mở rộng từ Master Pool, loại bỏ mọi `term` đã có trong `deck` & lọc ngôn ngữ sạch
  const rawMasterPool = getMasterPool(safeLang, modeHint);
  /** @type {Map<string, Record<string, any>>} */
  const masterOnlyMap = new Map();

  for (let i = 0; i < rawMasterPool.length; i++) {
    const card = rawMasterPool[i];
    if (!isCardLanguageClean(card, safeLang)) continue;
    const termKey = normalizeCompareKey(card.term);
    if (!termKey || allDeckTermKeys.has(termKey)) continue;
    if (hasFilter && !filterFn(card)) continue;
    if (!masterOnlyMap.has(termKey)) {
      masterOnlyMap.set(termKey, card);
    }
  }

  const deckCards = Array.from(deckMap.values());
  const masterOnlyCards = Array.from(masterOnlyMap.values());

  return {
    deckCards,
    masterOnlyCards,
    rawMasterPool,
    allCards: [...deckCards, ...masterOnlyCards]
  };
};

// ============================================================================
// 4. BÙ SIÊU DỮ LIỆU THẺ MỎ NEO SỔ TAY & SUY LUẬN CẤP ĐỘ ĐẠI DIỆN CỦA BỘ THẺ
// ============================================================================

/**
 * Tìm thẻ mỏ neo khớp với `targetKey` trên một mảng thẻ cụ thể.
 *
 * @param {Record<string, any>[]} pool
 * @param {string} targetKey
 * @param {boolean} isReverse
 * @returns {Record<string, any> | null}
 */
const findCardByTargetKey = (pool, targetKey, isReverse) => {
  if (!Array.isArray(pool) || !targetKey) return null;
  for (let i = 0; i < pool.length; i++) {
    const c = pool[i];
    if (!c || typeof c !== 'object') continue;
    if (isReverse) {
      if (
        normalizeCompareKey(c.term) === targetKey ||
        normalizeCompareKey(c.displaySentence) === targetKey
      ) {
        return c;
      }
    } else if (normalizeCompareKey(c.definition) === targetKey) {
      return c;
    }
  }
  return null;
};

/**
 * Tìm thẻ mỏ neo (`anchorCard`) và tự động bù siêu dữ liệu (`partOfSpeech`, `topic`, `level`,
 * `pronunciation`, `grammar_type`) từ Master Pool nếu thẻ trong Sổ tay (`deckCards`) bị khuyết.
 * Tuyệt đối bất biến (không mutate thẻ gốc).
 *
 * @param {string} targetKey
 * @param {boolean} isReverse
 * @param {Record<string, any>[]} [deckCards=[]]
 * @param {Record<string, any>[]} [masterLookupPool=[]]
 * @returns {Record<string, any>}
 */
export const resolveEnrichedAnchorCard = (
  targetKey,
  isReverse,
  deckCards = [],
  masterLookupPool = []
) => {
  const cleanTargetKey = normalizeCompareKey(targetKey);
  if (!cleanTargetKey) return {};

  const deckMatch = findCardByTargetKey(deckCards, cleanTargetKey, isReverse);

  /** @type {Record<string, any> | null} */
  let masterMatch = null;
  if (Array.isArray(masterLookupPool) && masterLookupPool.length > 0) {
    if (deckMatch && deckMatch.term) {
      const deckTermKey = normalizeCompareKey(deckMatch.term);
      masterMatch =
        masterLookupPool.find((c) => c && normalizeCompareKey(c.term) === deckTermKey) || null;
    }
    if (!masterMatch) {
      masterMatch = findCardByTargetKey(masterLookupPool, cleanTargetKey, isReverse);
    }
  }

  if (!deckMatch && !masterMatch) return {};
  if (!deckMatch) return { ...masterMatch };
  if (!masterMatch) return { ...deckMatch };

  // Bù các trường metadata đang trống ở thẻ Sổ tay bằng dữ liệu chuẩn đã làm giàu từ RAM Mirror
  return {
    ...masterMatch,
    ...deckMatch,
    partOfSpeech: hasMetadataValue(deckMatch.partOfSpeech)
      ? deckMatch.partOfSpeech
      : masterMatch.partOfSpeech || '',
    topic: hasMetadataValue(deckMatch.topic) ? deckMatch.topic : masterMatch.topic || '',
    level: hasMetadataValue(deckMatch.level) ? deckMatch.level : masterMatch.level || '',
    pronunciation: hasMetadataValue(deckMatch.pronunciation)
      ? deckMatch.pronunciation
      : masterMatch.pronunciation || '',
    grammar_type: hasMetadataValue(deckMatch.grammar_type)
      ? deckMatch.grammar_type
      : masterMatch.grammar_type || []
  };
};

/**
 * Suy luận tập cấp độ (`level`) đại diện của bộ thẻ đang chơi (dùng làm mỏ neo phụ khi thẻ
 * Sổ tay do người dùng tự gõ tay hoàn toàn trống trường `level`, giúp khi buộc phải mượn từ
 * RAM Mirror vẫn ưu tiên các thẻ cùng trình độ thay vì nhảy cóc cấp độ).
 *
 * @param {Record<string, any>[]} [deckCards=[]]
 * @param {number} [limit=3]
 * @returns {Set<string>}
 */
export const inferDeckLevelSet = (deckCards = [], limit = 3) => {
  /** @type {Set<string>} */
  const inferred = new Set();
  if (!Array.isArray(deckCards) || deckCards.length === 0) return inferred;

  const safeLimit = Math.max(1, Math.floor(Number(limit) || 3));
  /** @type {Map<string, number>} */
  const freqMap = new Map();

  for (let i = 0; i < deckCards.length; i++) {
    const card = deckCards[i];
    if (!card || !card.level) continue;
    const levelTokens = extractTokenSet(card.level);
    for (const token of levelTokens) {
      freqMap.set(token, (freqMap.get(token) || 0) + 1);
    }
  }

  if (freqMap.size === 0) return inferred;

  const sortedTokens = Array.from(freqMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, safeLimit);

  for (let i = 0; i < sortedTokens.length; i++) {
    inferred.add(sortedTokens[i][0]);
  }

  return inferred;
};