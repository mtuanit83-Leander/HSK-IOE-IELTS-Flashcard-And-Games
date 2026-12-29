// ============================================================================
// FILE: src/utils/fallbackHistoryUtils.js
// NGUỒN GỐC: Tầng 2 (Utils) — Động cơ Cứu hộ 2 Tầng Không Lặp Dùng Chung
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 17:26 (GMT+7)
// NHIỆM VỤ: Single Source of Truth cho cơ chế Cứu hộ 2 Tầng Ngẫu nhiên Không Lặp
//           Có Lưu Lịch sử áp dụng thống nhất cho toàn bộ 10/10 Mini-Games khi
//           băng đạn AI bằng 0 (`ammo === 0`):
//           1. Ưu tiên 1 (`resolveUserDeckFallbackPool`):
//              - Bước 1a: Lọc thẻ hợp lệ từ Bộ thẻ đang học (`cardsRef`).
//              - Bước 1b: Nếu bộ thẻ đang lọc rỗng (VD: 0/0 ở màn Learn), đọc
//                đồng bộ 0ms từ RAM Mirror (`getMasterDataCache`) đúng `lang`,
//                `dataMode` và đúng cấp độ `level[]` người dùng đã chọn.
//           2. Ưu tiên 2 (`pickNonRepeatingFallbackItems`):
//              - Áp dụng chung cho cả Tầng 1 (`tier: 'deck'`) lẫn Tầng 2
//                (`tier: 'rescue'` — Kho cứu hộ khi Bộ thẻ không có/không đủ).
//              - Bốc ngẫu nhiên bằng Shuffle-Bag Fisher-Yates, lưu lịch sử nén
//                khóa FNV-1a trong `fc_fallback_history` qua `safeLocalStorageSet`
//                (`R05 = 0`, tự cắt khóa chết, tự giới hạn 40 bucket LRU).
//              - Chỉ reset lặp lại khi đã đi hết 100% 1 lượt, có Boundary
//                Anti-Repeat chống lặp liền kề giữa cuối vòng cũ và đầu vòng mới,
//                và hỗ trợ rút nhiều thẻ không sót/không trùng (Match/OddOneOut).
//           3. Nâng cấp Ver 1.1 (Chốt sạch Knip 0 cảnh báo mới):
//              - Chuyển hàm nội bộ `buildFallbackBucketKey` sang phạm vi private;
//                bảo toàn 5/5 named exports đang sử dụng, sạch Cycle-free DAG
//                Tầng 2, 0 React, 0 DOM, 0 `export default` thừa, sạch `tsc`/Radar.
// ============================================================================

import {
  safeJsonParse,
  safeLocalStorageSet,
  shuffleArray,
  getMasterDataCache
} from './helpers.js';

export const FALLBACK_HISTORY_STORAGE_KEY = 'fc_fallback_history';

const MAX_HISTORY_BUCKETS = 40;
const SHORT_KEY_MAX_LEN = 24;

/**
 * @typedef {'deck' | 'rescue'} FallbackTier
 *
 * @typedef {{
 *   seen: string[],
 *   lastKeys: string[],
 *   round: number,
 *   updatedAt: number
 * }} FallbackBucketRecord
 *
 * @typedef {{
 *   items: Array<Record<string, any>>,
 *   source: 'active_cards' | 'master_mirror' | 'none',
 *   isSufficient: boolean
 * }} ResolvedUserDeckPoolResult
 *
 * @typedef {{
 *   items: any[],
 *   pickedKeys: string[],
 *   didResetCycle: boolean,
 *   round: number,
 *   remainingInCycle: number,
 *   totalCandidates: number
 * }} NonRepeatingPickResult
 */

// ============================================================================
// 1. CHUẨN HÓA NGÔN NGỮ, CẤP ĐỘ, KHÓA NFC & BĂM FNV-1A CHỐNG PHÌNH STORAGE
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học chỉ về `'en' | 'zh'` (R06A = 0).
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
const toSafeLang = (lang) => {
  const clean = String(lang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  return clean === 'zh' || clean === 'cn' ? 'zh' : 'en';
};

/**
 * Chuẩn hóa chuỗi Unicode NFC phục vụ đối khớp & khử trùng lặp.
 * @param {any} value
 * @returns {string}
 */
const normalizeNfcText = (value) => {
  if (value === null || value === undefined) return '';
  const compact = String(value).trim().replace(/\s+/g, ' ');
  if (!compact) return '';
  try {
    return compact.normalize('NFC').toLowerCase();
  } catch {
    return compact.toLowerCase();
  }
};

/**
 * Băm FNV-1a 32-bit nhẹ, ổn định và không phụ thuộc WebCrypto để nén khóa
 * câu văn/đoạn văn dài trước khi lưu vào `localStorage`.
 * @param {string} input
 * @returns {string}
 */
const hashFnv1a32 = (input) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

/**
 * Trích xuất chuỗi đặc trưng đại diện cho 1 ứng viên (thẻ học hoặc câu cứu hộ).
 * @param {any} item
 * @returns {string}
 */
const extractDefaultCandidateSignature = (item) => {
  if (item === null || item === undefined) return '';
  if (typeof item === 'string' || typeof item === 'number') {
    return String(item).trim();
  }
  if (typeof item !== 'object') return '';

  const directText =
    item.term ||
    item.displaySentence ||
    item.wrongSentence ||
    item.audioScript ||
    item.passage ||
    item.questionText ||
    item.targetWord ||
    item.oddWord ||
    item.origin?.term ||
    item.question?.term ||
    item.id;

  if (typeof directText === 'string' && directText.trim()) {
    return directText.trim();
  }

  if (Array.isArray(item.words) && item.words.length > 0) {
    return item.words.map((/** @type {any} */ w) => String(w || '').trim()).join('|');
  }

  if (Array.isArray(item.options) && item.options.length > 0) {
    return item.options
      .map((/** @type {any} */ o) =>
        typeof o === 'string' ? o.trim() : String(o?.text || '').trim()
      )
      .filter(Boolean)
      .join('|');
  }

  if (Array.isArray(item.pairs) && item.pairs.length > 0) {
    return item.pairs
      .map((/** @type {any} */ p) => String(p?.term || '').trim())
      .filter(Boolean)
      .join('|');
  }

  return '';
};

/**
 * Tạo khóa định danh ngắn gọn, ổn định cho 1 phần tử lưu trong `fc_fallback_history`.
 * - Chuỗi ngắn (<= 24 ký tự): lưu trực tiếp dạng NFC.
 * - Câu văn / đoạn văn dài (> 24 ký tự): nén bằng `h_<len>_<fnv1a>` (~12 ký tự).
 *
 * @param {any} item
 * @param {((item: any) => string) | null} [keyExtractor=null]
 * @returns {string}
 */
export const buildFallbackItemKey = (item, keyExtractor = null) => {
  const raw =
    typeof keyExtractor === 'function'
      ? String(keyExtractor(item) || '')
      : extractDefaultCandidateSignature(item);
  const norm = normalizeNfcText(raw);
  if (!norm) return '';
  if (norm.length <= SHORT_KEY_MAX_LEN) {
    return norm;
  }
  return `h_${norm.length}_${hashFnv1a32(norm)}`;
};

/**
 * Tạo khóa ngăn lưu trữ (bucket) duy nhất cho cặp `(tier, gameType, lang, scope)`.
 *
 * @param {FallbackTier | string} tier
 * @param {string} gameType
 * @param {string} lang
 * @param {string} [scope='']
 * @returns {string}
 */
const buildFallbackBucketKey = (tier, gameType, lang, scope = '') => {
  const safeTier = tier === 'deck' ? 'deck' : 'rescue';
  const safeGame =
    String(gameType || 'game')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || 'game';
  const safeLang = toSafeLang(lang);
  const safeScope = String(scope || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_,-]/g, '');

  return safeScope
    ? `${safeTier}:${safeGame}:${safeLang}:${safeScope}`
    : `${safeTier}:${safeGame}:${safeLang}`;
};

/**
 * Trích xuất số cấp độ chuẩn (1..9) từ mọi biến thể mã cấp độ (`en_level_4`, `level_4_discovery_basic`, `hsk4`, `4`).
 * @param {any} rawLevel
 * @returns {number}
 */
const extractNumericLevel = (rawLevel) => {
  if (rawLevel === null || rawLevel === undefined) return 0;
  const str = String(rawLevel).trim().toLowerCase();
  if (!str) return 0;

  const explicit = str.match(/(?:en_|zh_)?(?:level|hsk)[_\s-]*([1-9])(?:$|[^0-9])/);
  if (explicit) return parseInt(explicit[1], 10);

  const pureDigit = str.match(/^([1-9])$/);
  if (pureDigit) return parseInt(pureDigit[1], 10);

  const anyDigit = str.match(/([1-9])/);
  return anyDigit ? parseInt(anyDigit[1], 10) : 0;
};

/**
 * Chuẩn hóa danh sách cấp độ mục tiêu (hỗ trợ Multi-select Array Armor) thành tập mã khớp được với RAM Mirror.
 * @param {any} rawLevel
 * @param {'en' | 'zh'} safeLang
 * @returns {{ exactKeys: Set<string>, levelNumbers: Set<number> }}
 */
const buildTargetLevelMatchers = (rawLevel, safeLang) => {
  /** @type {Set<string>} */
  const exactKeys = new Set();
  /** @type {Set<number>} */
  const levelNumbers = new Set();

  const list = Array.isArray(rawLevel) ? rawLevel : [rawLevel];
  for (let i = 0; i < list.length; i += 1) {
    const val = list[i];
    if (val === null || val === undefined) continue;
    const parts = String(val).split(',');
    for (let j = 0; j < parts.length; j += 1) {
      const token = parts[j].trim().toLowerCase();
      if (!token || token === 'all' || token === 'any') continue;
      exactKeys.add(token);
      const num = extractNumericLevel(token);
      if (num >= 1 && num <= 9) {
        levelNumbers.add(num);
        exactKeys.add(`${safeLang}_level_${num}`);
        exactKeys.add(`level_${num}`);
        if (safeLang === 'zh') exactKeys.add(`hsk${num}`);
      }
    }
  }

  return { exactKeys, levelNumbers };
};

/**
 * Kiểm tra 1 khóa cấp độ trong RAM Mirror có khớp với cấp độ người dùng chọn hay không.
 * @param {string} bucketKey
 * @param {Set<string>} exactKeys
 * @param {Set<number>} levelNumbers
 * @returns {boolean}
 */
const doesMirrorBucketMatchLevel = (bucketKey, exactKeys, levelNumbers) => {
  if (exactKeys.size === 0 && levelNumbers.size === 0) return true;
  const lowKey = String(bucketKey || '').trim().toLowerCase();
  if (!lowKey) return false;
  if (exactKeys.has(lowKey)) return true;

  const num = extractNumericLevel(lowKey);
  if (num >= 1 && num <= 9 && levelNumbers.has(num)) {
    return true;
  }
  return false;
};

/**
 * Trộn mảng Fisher-Yates bất biến an toàn.
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
const safeShuffle = (arr) => {
  if (!Array.isArray(arr) || arr.length <= 1) {
    return Array.isArray(arr) ? [...arr] : [];
  }
  if (typeof shuffleArray === 'function') {
    return shuffleArray(arr);
  }
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

// ============================================================================
// 2. QUẢN LÝ LƯU TRỮ `fc_fallback_history` (AN TOÀN `R05 = 0` & LRU 40 BUCKET)
// ============================================================================

/**
 * Đọc toàn bộ sổ lịch sử cứu hộ từ `localStorage`.
 * @returns {Record<string, FallbackBucketRecord>}
 */
const readAllFallbackHistory = () => {
  const parsed = safeJsonParse(FALLBACK_HISTORY_STORAGE_KEY, {});
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return /** @type {Record<string, FallbackBucketRecord>} */ (parsed);
};

/**
 * Ghi sổ lịch sử cứu hộ xuống `localStorage` qua `safeLocalStorageSet` (có cắt LRU tối đa 40 bucket).
 * @param {Record<string, FallbackBucketRecord>} store
 */
const writeAllFallbackHistory = (store) => {
  const keys = Object.keys(store);
  if (keys.length > MAX_HISTORY_BUCKETS) {
    keys.sort(
      (a, b) =>
        (Number(store[b]?.updatedAt) || 0) - (Number(store[a]?.updatedAt) || 0)
    );
    const toRemove = keys.slice(MAX_HISTORY_BUCKETS);
    for (let i = 0; i < toRemove.length; i += 1) {
      delete store[toRemove[i]];
    }
  }
  safeLocalStorageSet(FALLBACK_HISTORY_STORAGE_KEY, store);
};

/**
 * Xóa lịch sử cứu hộ (1 bucket cụ thể nếu truyền `bucketKey`, hoặc toàn bộ nếu truyền `null`).
 * @param {string | null} [bucketKey=null]
 */
export const clearFallbackHistory = (bucketKey = null) => {
  if (!bucketKey) {
    safeLocalStorageSet(FALLBACK_HISTORY_STORAGE_KEY, {});
    return;
  }
  const store = readAllFallbackHistory();
  if (store[bucketKey]) {
    delete store[bucketKey];
    writeAllFallbackHistory(store);
  }
};

// ============================================================================
// 3. ƯU TIÊN 1: TRÍCH XUẤT BỘ THẺ NGƯỜI DÙNG (ACTIVE CARDS -> RAM MIRROR 0ms)
// ============================================================================

/**
 * Lọc và khử trùng NFC danh sách thẻ ứng viên.
 * @param {any[]} rawCards
 * @param {((card: Record<string, any>) => boolean) | null} filterFn
 * @param {Set<string>} seenKeys
 * @param {Array<Record<string, any>>} outList
 */
const collectValidUniqueCards = (rawCards, filterFn, seenKeys, outList) => {
  if (!Array.isArray(rawCards) || rawCards.length === 0) return;

  for (let i = 0; i < rawCards.length; i += 1) {
    const card = rawCards[i];
    if (!card || typeof card !== 'object') continue;
    if (card._isRescued === true) continue;

    const termStr = typeof card.term === 'string' ? card.term.trim() : '';
    if (!termStr) continue;

    if (typeof filterFn === 'function') {
      let passed = false;
      try {
        passed = Boolean(filterFn(card));
      } catch {
        passed = false;
      }
      if (!passed) continue;
    }

    const dedupeKey = normalizeNfcText(termStr);
    if (!dedupeKey || seenKeys.has(dedupeKey)) continue;

    seenKeys.add(dedupeKey);
    outList.push(card);
  }
};

/**
 * Ưu tiên 1 khi băng đạn AI bằng `0`: Tìm nguồn Bộ thẻ người dùng hợp lệ theo đúng 2 bước:
 * - Bước 1a: Đọc từ bộ thẻ đang hoạt động (`cards` — VD: `cardsRef.current`).
 * - Bước 1b: Nếu bộ thẻ đang lọc rỗng/không đủ `minCount` (VD: màn hình Learn đang `0/0`),
 *   đọc đồng bộ `0ms` Pure Read-Only từ RAM Mirror (`fc_master_data_${lang}_${mode}`)
 *   nhưng CHỈ lấy đúng các cấp độ `level[]` người dùng đang chọn.
 *
 * @param {{
 *   cards?: Array<Record<string, any>> | null,
 *   lang?: string,
 *   dataMode?: 'vocab' | 'sentence' | 'both' | string,
 *   level?: any,
 *   filterFn?: ((card: Record<string, any>) => boolean) | null,
 *   minCount?: number
 * }} [params={}]
 * @returns {ResolvedUserDeckPoolResult}
 */
export const resolveUserDeckFallbackPool = (params = {}) => {
  const safeLang = toSafeLang(params.lang);
  const safeMinCount = Math.max(1, Math.floor(Number(params.minCount) || 1));
  const filterFn = typeof params.filterFn === 'function' ? params.filterFn : null;

  /** @type {Set<string>} */
  const seenKeys = new Set();
  /** @type {Array<Record<string, any>>} */
  const activePool = [];

  // Bước 1a: Bộ thẻ đang hiện hành (`cardsRef.current`)
  if (Array.isArray(params.cards) && params.cards.length > 0) {
    collectValidUniqueCards(params.cards, filterFn, seenKeys, activePool);
    if (activePool.length >= safeMinCount) {
      return {
        items: activePool,
        source: 'active_cards',
        isSufficient: true
      };
    }
  }

  // Bước 1b: Tra cứu RAM Mirror 0ms cùng lang + dataMode + đúng level[] đang chọn
  const modeRaw = String(params.dataMode || 'vocab')
    .trim()
    .toLowerCase();
  /** @type {Array<'vocab' | 'sentence'>} */
  const modesToScan =
    modeRaw === 'both'
      ? ['sentence', 'vocab']
      : modeRaw === 'sentence'
        ? ['sentence']
        : ['vocab'];

  const { exactKeys, levelNumbers } = buildTargetLevelMatchers(
    params.level,
    safeLang
  );
  const combinedPool = [...activePool];

  for (let m = 0; m < modesToScan.length; m += 1) {
    const storageKey = `fc_master_data_${safeLang}_${modesToScan[m]}`;
    const mirrorObj =
      typeof getMasterDataCache === 'function'
        ? getMasterDataCache(storageKey)
        : null;

    if (!mirrorObj || typeof mirrorObj !== 'object' || Array.isArray(mirrorObj)) {
      continue;
    }

    const levelBuckets = Object.keys(mirrorObj);
    for (let b = 0; b < levelBuckets.length; b += 1) {
      const bucketName = levelBuckets[b];
      if (!doesMirrorBucketMatchLevel(bucketName, exactKeys, levelNumbers)) {
        continue;
      }
      const bucketCards = /** @type {any} */ (mirrorObj)[bucketName];
      if (Array.isArray(bucketCards) && bucketCards.length > 0) {
        collectValidUniqueCards(bucketCards, filterFn, seenKeys, combinedPool);
      }
    }
  }

  if (combinedPool.length >= safeMinCount) {
    return {
      items: combinedPool,
      source: activePool.length > 0 && combinedPool.length === activePool.length
        ? 'active_cards'
        : 'master_mirror',
      isSufficient: true
    };
  }

  return {
    items: combinedPool,
    source: 'none',
    isSufficient: false
  };
};

// ============================================================================
// 4. BỘ BỐC NGẪU NHIÊN KHÔNG LẶP CÓ LƯU LỊCH SỬ (SHUFFLE-BAG + BOUNDARY GUARD)
// ============================================================================

/**
 * Chọn ngẫu nhiên `count` phần tử từ danh sách `list`, ưu tiên tránh các khóa
 * trong `avoidKeySet` (Boundary Anti-Repeat giữa cuối vòng cũ và đầu vòng mới)
 * nếu phần còn lại vẫn đủ `count`.
 *
 * @param {Array<{ key: string, item: any }>} list
 * @param {number} count
 * @param {Set<string>} avoidKeySet
 * @returns {Array<{ key: string, item: any }>}
 */
const pickWithBoundaryAvoidance = (list, count, avoidKeySet) => {
  if (list.length <= count) {
    return safeShuffle(list);
  }
  if (!avoidKeySet || avoidKeySet.size === 0) {
    return safeShuffle(list).slice(0, count);
  }

  const preferred = list.filter((entry) => !avoidKeySet.has(entry.key));
  const deferred = list.filter((entry) => avoidKeySet.has(entry.key));

  if (preferred.length >= count) {
    return safeShuffle(preferred).slice(0, count);
  }

  const shuffledPreferred = safeShuffle(preferred);
  const shuffledDeferred = safeShuffle(deferred);
  return [...shuffledPreferred, ...shuffledDeferred].slice(0, count);
};

/**
 * Bốc ngẫu nhiên `count` phần tử KHÔNG LẶP từ danh sách ứng viên (`candidates`)
 * theo cơ chế Shuffle-Bag có lưu lịch sử bền vững trong `fc_fallback_history`:
 * - Mỗi lượt bốc hoàn toàn ngẫu nhiên trong nhóm chưa từng xuất hiện của vòng hiện tại.
 * - Tuyệt đối không lặp lại phần tử đã gọi cho đến khi đi hết 100% danh sách 1 lượt.
 * - Khi đi hết 1 lượt: tự reset sang vòng mới và áp Boundary Anti-Repeat để câu đầu
 *   vòng mới không lặp ngay câu vừa gọi ở cuối vòng cũ (khi tổng ứng viên > `count`).
 * - Hỗ trợ trọn vẹn game cần rút nhiều phần tử cùng lúc (`Match`: 4–5, `OddOneOut`: 4):
 *   nếu cuối vòng bị lẻ, lấy trọn phần còn lại của vòng cũ rồi bổ sung tiếp từ vòng mới
 *   mà không bỏ sót và không trùng lặp trong cùng 1 lượt.
 *
 * @param {{
 *   candidates: any[],
 *   count?: number,
 *   tier: FallbackTier | string,
 *   gameType: string,
 *   lang: string,
 *   scope?: string,
 *   keyExtractor?: ((item: any) => string) | null
 * }} params
 * @returns {NonRepeatingPickResult}
 */
export const pickNonRepeatingFallbackItems = (params) => {
  const safeParams = params && typeof params === 'object' ? params : /** @type {any} */ ({});
  const rawCandidates = Array.isArray(safeParams.candidates)
    ? safeParams.candidates
    : [];
  const requestedCount = Math.max(1, Math.floor(Number(safeParams.count) || 1));
  const keyExtractor =
    typeof safeParams.keyExtractor === 'function' ? safeParams.keyExtractor : null;

  /** @type {Array<{ key: string, item: any }>} */
  const uniqueEntries = [];
  /** @type {Set<string>} */
  const candidateKeySet = new Set();

  for (let i = 0; i < rawCandidates.length; i += 1) {
    const item = rawCandidates[i];
    if (item === null || item === undefined) continue;
    const key = buildFallbackItemKey(item, keyExtractor) || `idx_${i}`;
    if (candidateKeySet.has(key)) continue;
    candidateKeySet.add(key);
    uniqueEntries.push({ key, item });
  }

  const totalCandidates = uniqueEntries.length;
  if (totalCandidates === 0) {
    return {
      items: [],
      pickedKeys: [],
      didResetCycle: false,
      round: 1,
      remainingInCycle: 0,
      totalCandidates: 0
    };
  }

  const safeCount = Math.min(requestedCount, totalCandidates);
  const bucketKey = buildFallbackBucketKey(
    safeParams.tier,
    safeParams.gameType,
    safeParams.lang,
    safeParams.scope || ''
  );

  const historyStore = readAllFallbackHistory();
  const prevRecord = historyStore[bucketKey];
  let currentRound = Math.max(1, Math.floor(Number(prevRecord?.round) || 1));

  // Tự cắt bỏ các khóa chết không còn tồn tại trong bộ ứng viên hiện tại
  const validPrevSeen = Array.isArray(prevRecord?.seen)
    ? prevRecord.seen.filter((k) => typeof k === 'string' && candidateKeySet.has(k))
    : [];
  const prevLastKeys = Array.isArray(prevRecord?.lastKeys)
    ? prevRecord.lastKeys.filter(
        (k) => typeof k === 'string' && candidateKeySet.has(k)
      )
    : [];

  /** @type {Set<string>} */
  const seenSet = new Set(validPrevSeen);
  const unseenEntries = uniqueEntries.filter((e) => !seenSet.has(e.key));

  /** @type {Array<{ key: string, item: any }>} */
  let chosenEntries = [];
  /** @type {string[]} */
  let nextSeen = [];
  let didResetCycle = false;

  if (unseenEntries.length >= safeCount) {
    // Trường hợp 1: Vòng hiện tại còn đủ ứng viên chưa gọi
    // Nếu vừa khởi đầu vòng mới (seen rỗng), kích hoạt Boundary Anti-Repeat tránh lặp câu cuối vòng trước
    const avoidSet =
      seenSet.size === 0 ? new Set(prevLastKeys) : new Set();
    chosenEntries = pickWithBoundaryAvoidance(unseenEntries, safeCount, avoidSet);

    const updatedSeenSet = new Set(seenSet);
    chosenEntries.forEach((e) => updatedSeenSet.add(e.key));

    if (updatedSeenSet.size >= totalCandidates) {
      // Đã đi trọn 100% 1 lượt -> reset sạch lịch sử vòng và tăng số vòng
      didResetCycle = true;
      currentRound += 1;
      nextSeen = [];
    } else {
      nextSeen = Array.from(updatedSeenSet);
    }
  } else {
    // Trường hợp 2: Còn 0 hoặc thiếu lẻ ở cuối vòng -> lấy hết phần sót của vòng cũ,
    // reset sang vòng mới và lấy bù thêm phần còn thiếu (không trùng với phần vừa lấy)
    const remainderFromOldCycle = safeShuffle(unseenEntries);
    /** @type {Set<string>} */
    const chosenKeySet = new Set(remainderFromOldCycle.map((e) => e.key));

    didResetCycle = true;
    currentRound += 1;

    const neededFromNewCycle = safeCount - remainderFromOldCycle.length;
    const poolForNewCycle = uniqueEntries.filter((e) => !chosenKeySet.has(e.key));
    const avoidSet = new Set(prevLastKeys);
    const extraFromNewCycle = pickWithBoundaryAvoidance(
      poolForNewCycle,
      neededFromNewCycle,
      avoidSet
    );

    chosenEntries = [...remainderFromOldCycle, ...extraFromNewCycle];

    const newCycleSeenKeys = extraFromNewCycle.map((e) => e.key);
    if (newCycleSeenKeys.length >= totalCandidates) {
      nextSeen = [];
    } else {
      nextSeen = newCycleSeenKeys;
    }
  }

  const pickedKeys = chosenEntries.map((e) => e.key);
  historyStore[bucketKey] = {
    seen: nextSeen,
    lastKeys: pickedKeys,
    round: currentRound,
    updatedAt: Date.now()
  };
  writeAllFallbackHistory(historyStore);

  return {
    items: chosenEntries.map((e) => e.item),
    pickedKeys,
    didResetCycle,
    round: currentRound,
    remainingInCycle: Math.max(0, totalCandidates - nextSeen.length),
    totalCandidates
  };
};