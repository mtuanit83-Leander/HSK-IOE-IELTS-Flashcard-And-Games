// ============================================================================
// FILE: src/engines/bank/instantDedupLedger.js
// NGUỒN GỐC: Tầng 4 (Engines/Bank) — Phase 3 (Sổ Tay Tức Thời Chống Trùng 3 Tầng)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 08:52 (GMT+7)
// NHIỆM VỤ: Sổ Tay Tức Thời Chống Trùng 3 Tầng (`InstantDedupLedger`) tách biệt
//           tuyệt đối ngôn ngữ EN / ZH trên RAM Mirror 0ms <-> IndexedDB (`FcDB`):
//           1. Bảo toàn 100% 3 tầng chống trùng Ver 1.1: Tầng 1 Blacklist vĩnh viễn,
//              Tầng 2 FNV-1a 64-bit, Tầng 3 Adaptive Skeleton Shingling Jaccard +
//              Content-Word Overlap (Two-Pointer Merge) + Entity Saturation Tracker
//              + Merge-Safe Hydration (Singleton Promise thật `p1 === p2`).
//           2. Nâng cấp Ver 1.2 (Phase 3):
//              - Bổ sung 5 phương thức quản trị & Backup/Restore: `getBlacklist`,
//                `removeFromBlacklist`, `clearBlacklist`, `getSnapshot`,
//                `hydrateFromSnapshot` (tương thích Browser & Vitest/jsdom P3-13).
//              - Vá P3-9: theo dõi `_removedBlacklist` & `_clearedBlacklist` chặn
//                tuyệt đối đĩa IndexedDB làm hồi sinh mã băm vừa gỡ/xóa khi Hydrate.
//              - Vá P3-10: cho phép `commitCandidate` / `seedFromBankItems` nhận
//                đề Excel/Sheets/Legacy mang `isAiGenerated: false` (`allowNonAiSeed`).
//              - Vá P3-12: tối ưu `seedFromBankItems` từ O(N^2) xuống O(N) bằng
//                Map chỉ mục tạm và chỉ `trimLedgerToCap`/`scheduleFlush` 1 lần cuối.
//              - Phát CustomEvent chuẩn `fc:qbank-updated` khi Blacklist thay đổi
//                (P3-14, R06B = 0), 1 named export duy nhất (`Knip = 0`).
// ============================================================================

import { FcDB } from '../../services/db.js';

// ============================================================================
// 1. HẰNG SỐ LƯU TRỮ, NGƯỠNG TOÁN HỌC & TẬP TỪ ĐIỂN NÉN PHI TUẦN TỰ EN / ZH
// ============================================================================

const LEDGER_VERSION = 1;
const STORAGE_KEY_EN = 'fc_instant_dedup_en';
const STORAGE_KEY_ZH = 'fc_instant_dedup_zh';
const QBANK_UPDATED_EVENT = 'fc:qbank-updated';

const MAX_ENTRIES_PER_PARTITION = 150;
const MAX_TOTAL_ENTRIES_PER_LANG = 3000;
const MAX_BLACKLIST_PER_LANG = 2000;
const MAX_BOTTOM_K_SHINGLES = 80;
const MAX_CONTENT_WORDS = 16;
const MAX_ENTITIES_PER_ENTRY = 6;
const ENTITY_WINDOW_SIZE = 20;
const MAX_OVERUSED_ENTITIES = 8;
const MAX_RECENT_EXAMPLES = 12;
const DEBOUNCE_FLUSH_MS = 1500;

const JACCARD_EN_SHORT = 0.68; // EN 5-11 từ (2-gram)
const JACCARD_EN_LONG = 0.65; // EN >= 12 từ (3-gram Bottom-K 80)
const JACCARD_ZH_SENT = 0.6; // ZH >= 7 chữ Hán (2-gram Bottom-K 80)
const JACCARD_COCOON = 0.55; // Cocoon EN & ZH
const CONTENT_OVERLAP_THRESHOLD = 0.8;

const CURLY_APOSTROPHE_REGEX = /[\u2018\u2019\u201B\u02BC\uFF07]/g;
const BLANK_TOKEN_REGEX = /\[_{2,}\]/g;
const PHONETIC_MARK_REGEX = /[*]|<\/?u>/gi;
const DIGITS_ONLY_REGEX = /^\d+$/;

const TRUSTED_BANK_SOURCES = new Set(['excel', 'sheet', 'legacy']);

// Tập từ chỉ số đếm EN (phi tuần tự, tra cứu O(1)) -> ẩn sang thẻ <d>
const EN_NUMBER_TOKEN_SET = new Set(
  'eighty seven million thirteen two ninety five dozen eleven zero forty eight thousand three sixty nine fourteen hundred one seventy four sixteen ten thirty six fifteen twenty billion twelve fifty eighteen nineteen seventeen'.split(
    ' '
  )
);

// Tập từ viết hoa giữ nguyên (đại từ I, thứ/tháng/ngôn ngữ/địa danh, không ẩn sang <n>)
const EN_KEEP_CAP_SET = new Set(
  'i vietnam wednesday october japan saturday february christmas hanoi monday august england thursday april america friday december china tuesday july tet sunday march london may june paris easter english chinese vietnamese january september november'.split(
    ' '
  )
);

// Tập tên riêng phổ biến (phi tuần tự, tra cứu O(1)) -> ẩn sang <n> & đếm bão hòa
const EN_NAME_SET = new Set(
  'tom hoa ryan elena minh olivia jack lan kevin sophia daniel mai lucas chloe peter linh henry grace david nam emma alex julia frank sarah ben helen mike maria sam hannah eric katie paul eva matt lily zoe hung nick mia tuan mark owen alice jim tina pat rachel leo bill steve sophie joe susan will noah linda bob tim tony kelly jake anna kate lucy sara john lisa jane emily mary harry james jenny william dan michael oliver'.split(
    ' '
  )
);

// Tập hư từ / từ chức năng EN (loại khỏi Content-Word Set & Entity Saturation)
const EN_FUNCTION_WORDS = new Set(
  'upon onto into about from with them their there then why how whose whom who where when what had has have those these this that my for as by of to at on in being been be were was are am is and the an a also too just only still already yet now not no yes well before after than can will may might must shall should would could do does did they he she we you it me him her us his our your its but or so if here over under near next some any more most very much many'.split(
    ' '
  )
);

// Tên nhân vật ZH phổ biến (ẩn sang 人 để bắt sống biến thể đổi nhân vật)
const ZH_COMMON_NAMES = [
  '小明', '小红', '小王', '小李', '小华', '小美', '小丽', '小张',
  '李华', '张明', '王芳', '玛丽', '大卫', '安娜', '迈克', '汤姆', '杰克', '露西'
];

// Hư từ & trợ từ đơn âm ZH (không đưa vào Entity Saturation / lọc khỏi Content-Word)
const ZH_FUNCTION_CHARS = new Set(
  '的得地了着过吗呢吧啊呀嘛是有在不没别很太也都就才和跟与把被让叫给对从向往到之而于以其所者乃亦矣'.split(
    ''
  )
);

const ZH_DIGIT_CHAR_REGEX = /[0-9二两三四五六七八九十百千万]+/g;

// ============================================================================
// 2. BỘ NHỚ RAM MIRROR, KHÓA HYDRATION, CHỐNG HỒI SINH BLACKLIST & FLUSH ĐĨA
// ============================================================================

/** @type {Record<'en' | 'zh', any>} */
const _ledgers = { en: null, zh: null };
/** @type {Record<'en' | 'zh', boolean>} */
const _hydrated = { en: false, zh: false };
/** @type {Record<'en' | 'zh', Promise<any> | null>} */
const _hydratePromises = { en: null, zh: null };
/** @type {Record<'en' | 'zh', boolean>} */
const _dirty = { en: false, zh: false };
/** @type {Record<'en' | 'zh', ReturnType<typeof setTimeout> | null>} */
const _flushTimers = { en: null, zh: null };
/** @type {Record<'en' | 'zh', Set<string>>} */
const _removedBlacklist = { en: new Set(), zh: new Set() };
/** @type {Record<'en' | 'zh', boolean>} */
const _clearedBlacklist = { en: false, zh: false };
let _hooksBound = false;

/**
 * Chuẩn hóa ngôn ngữ học tuyệt đối về `'en'` hoặc `'zh'` (`R06A = 0`).
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
const normalizeLang = (rawLang) => {
  const s = String(rawLang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  return s === 'zh' || s === 'cn' || s.startsWith('zh_') || s.startsWith('hsk')
    ? 'zh'
    : 'en';
};

/**
 * Trả về khóa IndexedDB chuẩn theo ngôn ngữ.
 * @param {'en' | 'zh'} lang
 * @returns {string}
 */
const getStorageKey = (lang) => (lang === 'zh' ? STORAGE_KEY_ZH : STORAGE_KEY_EN);

/**
 * Phát sự kiện Web Standard `fc:qbank-updated` để đồng bộ UI tức thì (P3-14, R06B = 0).
 * @param {'en' | 'zh'} lang
 * @param {string} action
 */
const emitLedgerUpdated = (lang, action) => {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    try {
      window.dispatchEvent(
        new CustomEvent(QBANK_UPDATED_EVENT, {
          detail: { lang, scope: 'dedup', action, ts: Date.now() }
        })
      );
    } catch {
      // Bỏ qua an toàn trên môi trường không hỗ trợ CustomEvent
    }
  }
};

/**
 * Khởi tạo đối tượng Sổ Tay rỗng chuẩn schema.
 * @returns {{ version: number, partitions: Record<string, { updatedAt: number, entries: any[] }>, blacklist: Record<string, { ts: number, reason: string }> }}
 */
const createEmptyLedger = () => ({
  version: LEDGER_VERSION,
  partitions: {},
  blacklist: {}
});

/**
 * Đảm bảo cấu trúc RAM Mirror cho ngôn ngữ đã sẵn sàng.
 * @param {'en' | 'zh'} lang
 */
const ensureRamLedger = (lang) => {
  if (!_ledgers[lang] || typeof _ledgers[lang] !== 'object') {
    _ledgers[lang] = createEmptyLedger();
  }
  if (!_ledgers[lang].partitions || typeof _ledgers[lang].partitions !== 'object') {
    _ledgers[lang].partitions = {};
  }
  if (!_ledgers[lang].blacklist || typeof _ledgers[lang].blacklist !== 'object') {
    _ledgers[lang].blacklist = {};
  }
  return _ledgers[lang];
};

// ============================================================================
// 3. CHUẨN HÓA VĂN BẢN, BĂM KÉP FNV-1A 64-BIT & ADAPTIVE SHINGLING
// ============================================================================

/**
 * Chuẩn hóa chuỗi Unicode NFC, đổi nháy cong iOS/Mac về `'`, giữ dấu `'` nội tại.
 * @param {any} text
 * @returns {string}
 */
const normalizeText = (text) => {
  if (typeof text !== 'string') return '';
  let s = text;
  try {
    s = s.normalize('NFC');
  } catch {
    // Giữ nguyên nếu môi trường không hỗ trợ NFC
  }
  return s
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .replace(PHONETIC_MARK_REGEX, '')
    .toLowerCase()
    .replace(/[.,?!;:"“”()【】《》。，？！；：、]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Băm FNV-1a 32-bit chuẩn.
 * @param {string} str
 * @param {number} seed
 * @returns {number}
 */
const fnv1a32 = (str, seed) => {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
};

/**
 * Băm kép FNV-1a 64-bit trả về chuỗi hex 16 ký tự (Exact Hash Tầng 2).
 * @param {any} rawText
 * @returns {string}
 */
const computeExactHash = (rawText) => {
  const clean = normalizeText(rawText);
  if (!clean) return '';
  const h1 = fnv1a32(clean, 0x811c9dc5);
  const h2 = fnv1a32(clean, 0x9e3779b9);
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

/**
 * Khử trùng & sắp xếp tăng dần mảng int32, tùy chọn cắt Bottom-K.
 * @param {number[]} arr
 * @param {number} maxLen
 * @returns {number[]}
 */
const sortUniqueTrim = (arr, maxLen) => {
  if (!arr.length) return [];
  arr.sort((a, b) => a - b);
  /** @type {number[]} */
  const out = [arr[0]];
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] !== arr[i - 1]) {
      out.push(arr[i]);
      if (out.length >= maxLen) break;
    }
  }
  return out;
};

/**
 * Đếm phần tử giao nhau giữa 2 mảng int32 đã sort bằng Two-Pointer Merge O(|A|+|B|).
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
const countSortedIntersection = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || !b.length) return 0;
  let i = 0;
  let j = 0;
  let common = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      common += 1;
      i += 1;
      j += 1;
    } else if (a[i] < b[j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return common;
};

/**
 * Tính hệ số Jaccard giữa 2 mảng shingle đã sort.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
const computeJaccard = (a, b) => {
  if (!a.length || !b.length) return 0;
  const inter = countSortedIntersection(a, b);
  const union = a.length + b.length - inter;
  return union > 0 ? inter / union : 0;
};

/**
 * Tái tạo văn bản đại diện đồng nhất theo loại bài để cả Producer & Kho Đề
 * đều sinh ra cùng 1 mã `exactHash` duy nhất (kể cả khi `ctx.type` không truyền).
 * @param {Record<string, any>} item
 * @param {Record<string, any>} ctx
 * @returns {{ text: string, targetWord: string }}
 */
const extractCanonicalRecord = (item, ctx) => {
  const bankType = String(ctx?.bankType || 'sentence').toLowerCase();
  const t = String(ctx?.type || item?.originType || item?.subType || '').toLowerCase();
  const targetWord = String(item?.targetWord || item?.correction || '').trim();

  if (bankType === 'cocoon' || t.includes('reading') || t.includes('listening')) {
    return {
      text: String(item?.passageText || item?.passage || item?.audioScript || '').trim(),
      targetWord: ''
    };
  }

  const disp = String(item?.blankSentence || item?.displaySentence || '').trim();
  if (disp && targetWord) {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    if (BLANK_TOKEN_REGEX.test(disp)) {
      BLANK_TOKEN_REGEX.lastIndex = 0;
      return { text: disp.replace(BLANK_TOKEN_REGEX, targetWord), targetWord };
    }
  }

  if (t.includes('fill_blank') || t.includes('fillblank')) {
    return { text: String(item?.fullSentence || disp || targetWord).trim(), targetWord };
  }

  if (t.includes('spot_mistake') || t.includes('spotmistake')) {
    const wrong = String(item?.wrongSentence || '').trim();
    const wrongWord = String(item?.wrongWord || '').trim();
    if (wrong && wrongWord && targetWord && wrong.includes(wrongWord)) {
      return { text: wrong.replace(wrongWord, targetWord), targetWord };
    }
    return { text: String(item?.fullSentence || wrong).trim(), targetWord };
  }

  if (bankType === 'vocab') {
    if (t.includes('odd_one_out') && Array.isArray(item?.words)) {
      return {
        text: [...item.words].map((w) => normalizeText(w)).filter(Boolean).sort().join('|'),
        targetWord: ''
      };
    }
    if (t.includes('pronunciation')) {
      if (Array.isArray(item?.options) && item.options.length > 0) {
        return {
          text: item.options
            .map((o) => normalizeText(typeof o === 'string' ? o : o?.text || ''))
            .filter(Boolean)
            .sort()
            .join('|'),
          targetWord: ''
        };
      }
      if (Array.isArray(item?.words) && item.words.length > 0) {
        return {
          text: [...item.words].map((w) => normalizeText(w)).filter(Boolean).sort().join('|'),
          targetWord: ''
        };
      }
    }
    return {
      text: String(item?.target || item?.term || item?.oddWord || '').trim(),
      targetWord: ''
    };
  }

  return {
    text: String(item?.fullSentence || disp || item?.term || '').trim(),
    targetWord
  };
};

/**
 * Dựng dấu vân tay Adaptive Skeleton Shingling (`sh`), Content-Word Set (`cw`)
 * và danh sách thực thể (`ent`) phục vụ Entity Saturation Tracker.
 * @param {string} rawText
 * @param {'en' | 'zh'} lang
 * @param {string} bankType
 * @param {string} targetWord
 * @returns {{ h: string, sh: number[], cw: number[], ent: string[], tokenCount: number, isShortEn: boolean }}
 */
const buildFingerprints = (rawText, lang, bankType, targetWord) => {
  const h = computeExactHash(rawText);
  if (!h) {
    return { h: '', sh: [], cw: [], ent: [], tokenCount: 0, isShortEn: false };
  }

  const normTarget = normalizeText(targetWord);

  if (lang === 'zh') {
    let skeleton = String(rawText || '').replace(PHONETIC_MARK_REGEX, '');
    try {
      skeleton = skeleton.normalize('NFC');
    } catch {
      // Giữ nguyên nếu môi trường không hỗ trợ NFC
    }
    /** @type {string[]} */
    const rawEntities = [];
    for (let i = 0; i < ZH_COMMON_NAMES.length; i += 1) {
      const name = ZH_COMMON_NAMES[i];
      if (skeleton.includes(name)) {
        if (name !== normTarget) rawEntities.push(name);
        skeleton = skeleton.split(name).join('人');
      }
    }
    skeleton = skeleton.replace(ZH_DIGIT_CHAR_REGEX, '数');
    const cjkOnly = skeleton.replace(/[^\u4e00-\u9fff人]/g, '');
    const charLen = cjkOnly.length;

    if (bankType === 'vocab' || charLen < 7) {
      return {
        h,
        sh: [],
        cw: [],
        ent: rawEntities.slice(0, MAX_ENTITIES_PER_ENTRY),
        tokenCount: charLen,
        isShortEn: false
      };
    }

    /** @type {number[]} */
    const shHashes = [];
    /** @type {number[]} */
    const cwHashes = [];
    for (let i = 0; i < cjkOnly.length - 1; i += 1) {
      const bi = cjkOnly.slice(i, i + 2);
      shHashes.push(fnv1a32(bi, 0x811c9dc5));
      if (!ZH_FUNCTION_CHARS.has(bi[0]) && !ZH_FUNCTION_CHARS.has(bi[1])) {
        cwHashes.push(fnv1a32(bi, 0x9e3779b9));
      }
    }

    return {
      h,
      sh: sortUniqueTrim(shHashes, MAX_BOTTOM_K_SHINGLES),
      cw: sortUniqueTrim(cwHashes, MAX_CONTENT_WORDS),
      ent: [...new Set(rawEntities)].slice(0, MAX_ENTITIES_PER_ENTRY),
      tokenCount: charLen,
      isShortEn: false
    };
  }

  const cleanedRaw = String(rawText || '')
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .replace(PHONETIC_MARK_REGEX, '')
    .replace(/[^a-zA-Z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const rawTokens = cleanedRaw ? cleanedRaw.split(' ') : [];
  /** @type {string[]} */
  const skeletonTokens = [];
  /** @type {string[]} */
  const contentWords = [];
  /** @type {string[]} */
  const entities = [];

  for (let i = 0; i < rawTokens.length; i += 1) {
    const orig = rawTokens[i];
    const low = orig.toLowerCase().replace(/^'+|'+$/g, '');
    if (!low) continue;

    const isMidCap =
      i > 0 && /^[A-Z][a-z]{1,}$/.test(orig) && !EN_KEEP_CAP_SET.has(low);
    const isKnownName = EN_NAME_SET.has(low);
    const isNumber = DIGITS_ONLY_REGEX.test(low) || EN_NUMBER_TOKEN_SET.has(low);

    if (isKnownName || isMidCap) {
      skeletonTokens.push('<n>');
      if (low !== normTarget && !EN_FUNCTION_WORDS.has(low) && low.length >= 2) {
        entities.push(low);
      }
    } else if (isNumber) {
      skeletonTokens.push('<d>');
    } else {
      skeletonTokens.push(low);
      if (!EN_FUNCTION_WORDS.has(low) && low !== normTarget && low.length >= 3) {
        contentWords.push(low);
      }
    }
  }

  const tokenCount = skeletonTokens.length;
  if (bankType === 'vocab' || tokenCount < 5) {
    return {
      h,
      sh: [],
      cw: [],
      ent: [...new Set(entities)].slice(0, MAX_ENTITIES_PER_ENTRY),
      tokenCount,
      isShortEn: tokenCount < 5
    };
  }

  const useTrigram = bankType === 'cocoon' || tokenCount >= 12;
  const nSize = useTrigram ? 3 : 2;
  /** @type {number[]} */
  const shHashes = [];
  for (let i = 0; i <= skeletonTokens.length - nSize; i += 1) {
    const gram = skeletonTokens.slice(i, i + nSize).join(' ');
    shHashes.push(fnv1a32(gram, 0x811c9dc5));
  }

  const cwHashes = contentWords.map((w) => fnv1a32(w, 0x9e3779b9));

  return {
    h,
    sh: sortUniqueTrim(shHashes, MAX_BOTTOM_K_SHINGLES),
    cw: sortUniqueTrim(cwHashes, MAX_CONTENT_WORDS),
    ent: [...new Set(entities)].slice(0, MAX_ENTITIES_PER_ENTRY),
    tokenCount,
    isShortEn: tokenCount >= 5 && tokenCount <= 11
  };
};

/**
 * Tạo khóa phân vùng 2 cấp (`bankType::level::tier::topicId`) và tiền tố cùng cấp.
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @returns {{ partKey: string, levelPrefix: string, bankType: string }}
 */
const resolvePartitionInfo = (ctx, lang) => {
  const bankType = String(ctx?.bankType || 'sentence').toLowerCase();
  const rawLvl = Array.isArray(ctx?.level) ? ctx.level[0] : ctx?.level;
  const level = String(rawLvl || `${lang}_level_4`).trim().toLowerCase();
  const tier = String(ctx?.contentTier || 'middle').trim().toLowerCase();
  const topicId = String(ctx?.grammarTopicId || ctx?.subType || 'general')
    .trim()
    .toLowerCase();

  const levelPrefix = `${bankType}::${level}::`;
  const partKey =
    bankType === 'vocab'
      ? `${levelPrefix}${topicId}`
      : `${levelPrefix}${tier}::${topicId}`;
  return { partKey, levelPrefix, bankType };
};

// ============================================================================
// 4. CHÈN NHANH O(1), MERGE-SAFE HYDRATION (P3-9) & FLUSH ĐĨA
// ============================================================================

/**
 * Cắt tỉa Sổ Tay khi vượt trần `MAX_TOTAL_ENTRIES_PER_LANG` / `MAX_BLACKLIST_PER_LANG`.
 * @param {any} ledger
 */
const trimLedgerToCap = (ledger) => {
  const partKeys = Object.keys(ledger.partitions);
  let total = 0;
  for (let i = 0; i < partKeys.length; i += 1) {
    const p = ledger.partitions[partKeys[i]];
    if (Array.isArray(p?.entries)) {
      if (p.entries.length > MAX_ENTRIES_PER_PARTITION) {
        p.entries = p.entries.slice(-MAX_ENTRIES_PER_PARTITION);
      }
      total += p.entries.length;
    }
  }
  if (total > MAX_TOTAL_ENTRIES_PER_LANG) {
    partKeys.sort(
      (a, b) =>
        (Number(ledger.partitions[a]?.updatedAt) || 0) -
        (Number(ledger.partitions[b]?.updatedAt) || 0)
    );
    for (let i = 0; i < partKeys.length && total > MAX_TOTAL_ENTRIES_PER_LANG; i += 1) {
      const p = ledger.partitions[partKeys[i]];
      if (!p || !Array.isArray(p.entries)) continue;
      const excess = total - MAX_TOTAL_ENTRIES_PER_LANG;
      if (p.entries.length <= excess) {
        total -= p.entries.length;
        delete ledger.partitions[partKeys[i]];
      } else {
        p.entries = p.entries.slice(excess);
        total -= excess;
      }
    }
  }

  const blKeys = Object.keys(ledger.blacklist);
  if (blKeys.length > MAX_BLACKLIST_PER_LANG) {
    blKeys.sort(
      (a, b) =>
        (Number(ledger.blacklist[a]?.ts) || 0) -
        (Number(ledger.blacklist[b]?.ts) || 0)
    );
    const dropCount = blKeys.length - MAX_BLACKLIST_PER_LANG;
    for (let i = 0; i < dropCount; i += 1) {
      delete ledger.blacklist[blKeys[i]];
    }
  }
};

/**
 * Lõi chèn 1 mục vào phân vùng Sổ Tay (không tự gọi `trim`/`flush` để chạy O(N) ở batch).
 * Vá P3-10: chấp nhận đề Excel/Sheets/Legacy mang `isAiGenerated: false` khi `allowNonAiSeed`
 * hoặc `source` thuộc `TRUSTED_BANK_SOURCES`, vẫn chặn cứng `_isRescued === true`.
 * @param {any} ledger
 * @param {Record<string, any> | null | undefined} item
 * @param {Record<string, any>} ctx
 * @param {'en' | 'zh'} lang
 * @param {Map<string, Map<string, number>> | null} [batchIndexMap=null]
 * @returns {string}
 */
const insertEntryIntoLedger = (ledger, item, ctx, lang, batchIndexMap = null) => {
  if (!item || typeof item !== 'object') return '';
  if (item._isRescued === true) return '';

  const src = String(item.source || ctx?.source || '').trim().toLowerCase();
  const allowNonAi = Boolean(ctx?.allowNonAiSeed || TRUSTED_BANK_SOURCES.has(src));
  if (item.isAiGenerated === false && !allowNonAi) return '';

  const { partKey, bankType } = resolvePartitionInfo(ctx, lang);
  const { text, targetWord } = extractCanonicalRecord(item, { ...ctx, bankType });
  if (!text) return '';

  const fp = buildFingerprints(text, lang, bankType, targetWord);
  if (!fp.h) return '';

  const now = Date.now();
  if (!ledger.partitions[partKey]) {
    ledger.partitions[partKey] = { updatedAt: now, entries: [] };
  }
  const part = ledger.partitions[partKey];
  const entry = {
    h: fp.h,
    sh: fp.sh,
    cw: fp.cw,
    ent: fp.ent,
    txt: text.length > 180 ? text.slice(0, 180) : text,
    ts: now
  };

  if (batchIndexMap) {
    let partMap = batchIndexMap.get(partKey);
    if (!partMap) {
      partMap = new Map();
      for (let i = 0; i < part.entries.length; i += 1) {
        if (part.entries[i]?.h) partMap.set(part.entries[i].h, i);
      }
      batchIndexMap.set(partKey, partMap);
    }
    const existingIdx = partMap.get(fp.h);
    if (existingIdx !== undefined) {
      part.entries[existingIdx] = entry;
    } else {
      partMap.set(fp.h, part.entries.length);
      part.entries.push(entry);
    }
  } else {
    const existingIdx = part.entries.findIndex((e) => e?.h === fp.h);
    if (existingIdx >= 0) {
      part.entries[existingIdx] = entry;
    } else {
      part.entries.push(entry);
    }
    if (part.entries.length > MAX_ENTRIES_PER_PARTITION) {
      part.entries = part.entries.slice(-MAX_ENTRIES_PER_PARTITION);
    }
  }

  part.updatedAt = now;
  return fp.h;
};

/**
 * Chuẩn hóa đối tượng Sổ Tay từ đĩa/Backup thành cấu trúc sạch (phòng thủ dữ liệu lỗi).
 * @param {any} rawSnapshot
 * @returns {{ version: number, partitions: Record<string, { updatedAt: number, entries: any[] }>, blacklist: Record<string, { ts: number, reason: string }> }}
 */
const sanitizeLedgerSnapshot = (rawSnapshot) => {
  const clean = createEmptyLedger();
  if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
    return clean;
  }

  if (rawSnapshot.blacklist && typeof rawSnapshot.blacklist === 'object') {
    Object.entries(rawSnapshot.blacklist).forEach(([hash, meta]) => {
      const k = String(hash || '').trim();
      if (!k || !meta || typeof meta !== 'object') return;
      clean.blacklist[k] = {
        ts: Math.max(0, Number(meta.ts) || Date.now()),
        reason: String(meta.reason || 'user_deleted')
      };
    });
  }

  if (rawSnapshot.partitions && typeof rawSnapshot.partitions === 'object') {
    Object.entries(rawSnapshot.partitions).forEach(([pk, part]) => {
      if (!pk || !part || typeof part !== 'object' || !Array.isArray(part.entries)) {
        return;
      }
      const validEntries = part.entries.filter((e) => e && typeof e === 'object' && e.h);
      if (validEntries.length === 0) return;
      clean.partitions[pk] = {
        updatedAt: Math.max(0, Number(part.updatedAt) || Date.now()),
        entries: validEntries.slice(-MAX_ENTRIES_PER_PARTITION)
      };
    });
  }

  trimLedgerToCap(clean);
  return clean;
};

/**
 * Merge-Safe hợp nhất dữ liệu từ IndexedDB với RAM Mirror, đồng thời áp chốt chặn
 * P3-9 (`_clearedBlacklist` & `_removedBlacklist`) ngăn đĩa làm hồi sinh mục đã gỡ.
 * @param {any} diskLedger
 * @param {any} ramLedger
 * @param {'en' | 'zh'} lang
 */
const mergeLedgers = (diskLedger, ramLedger, lang) => {
  const merged = createEmptyLedger();
  const safeDisk =
    diskLedger && typeof diskLedger === 'object' ? diskLedger : createEmptyLedger();
  const safeRam =
    ramLedger && typeof ramLedger === 'object' ? ramLedger : createEmptyLedger();

  // P3-9: Tôn trọng tuyệt đối các lệnh gỡ/xóa Sổ Đen phát sinh trước khi Hydrate xong
  if (!_clearedBlacklist[lang]) {
    Object.assign(merged.blacklist, safeDisk.blacklist || {});
    _removedBlacklist[lang].forEach((removedHash) => {
      delete merged.blacklist[removedHash];
    });
  }
  Object.assign(merged.blacklist, safeRam.blacklist || {});

  const allPartKeys = new Set([
    ...Object.keys(safeDisk.partitions || {}),
    ...Object.keys(safeRam.partitions || {})
  ]);

  allPartKeys.forEach((pk) => {
    const dPart = safeDisk.partitions?.[pk];
    const rPart = safeRam.partitions?.[pk];
    /** @type {Map<string, any>} */
    const byHash = new Map();
    const dEntries = Array.isArray(dPart?.entries) ? dPart.entries : [];
    const rEntries = Array.isArray(rPart?.entries) ? rPart.entries : [];

    for (let i = 0; i < dEntries.length; i += 1) {
      if (dEntries[i]?.h) byHash.set(dEntries[i].h, dEntries[i]);
    }
    for (let i = 0; i < rEntries.length; i += 1) {
      const it = rEntries[i];
      if (!it?.h) continue;
      const prev = byHash.get(it.h);
      if (!prev || (Number(it.ts) || 0) >= (Number(prev.ts) || 0)) {
        byHash.set(it.h, it);
      }
    }

    const combined = Array.from(byHash.values()).sort(
      (a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0)
    );
    merged.partitions[pk] = {
      updatedAt: Math.max(Number(dPart?.updatedAt) || 0, Number(rPart?.updatedAt) || 0),
      entries: combined.slice(-MAX_ENTRIES_PER_PARTITION)
    };
  });

  trimLedgerToCap(merged);
  return merged;
};

/**
 * Ghi ngay 1 Sổ Tay ngôn ngữ xuống IndexedDB (no-op sạch trên jsdom).
 * @param {'en' | 'zh'} lang
 * @returns {Promise<void>}
 */
const flushLangNow = async (lang) => {
  if (_flushTimers[lang]) {
    clearTimeout(_flushTimers[lang]);
    _flushTimers[lang] = null;
  }
  if (!_dirty[lang]) return;
  _dirty[lang] = false;

  const snapshot = _ledgers[lang];
  if (!snapshot || typeof indexedDB === 'undefined' || !FcDB || typeof FcDB.set !== 'function') {
    return;
  }
  try {
    await FcDB.set(getStorageKey(lang), snapshot);
  } catch (err) {
    _dirty[lang] = true;
    console.warn(`[InstantDedupLedger] Lỗi ghi IndexedDB (${lang}):`, err);
  }
};

/**
 * Gắn hook tự xả bộ đệm khi ẩn/đóng tab (chỉ gắn 1 lần duy nhất).
 */
const ensureLifecycleHooks = () => {
  if (_hooksBound || typeof window === 'undefined') return;
  _hooksBound = true;
  const flushAll = () => {
    flushLangNow('en').catch(() => {});
    flushLangNow('zh').catch(() => {});
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAll();
    });
  }
  window.addEventListener('pagehide', flushAll);
  window.addEventListener('beforeunload', flushAll);
};

/**
 * Lên lịch debounce flush 1.5s.
 * @param {'en' | 'zh'} lang
 */
const scheduleFlush = (lang) => {
  ensureLifecycleHooks();
  _dirty[lang] = true;
  if (_flushTimers[lang]) clearTimeout(_flushTimers[lang]);
  _flushTimers[lang] = setTimeout(() => {
    flushLangNow(lang).catch(() => {});
  }, DEBOUNCE_FLUSH_MS);
};

// ============================================================================
// 5. ĐỘNG CƠ SỔ TAY TỨC THỜI THỐNG NHẤT (SINGLE NAMED EXPORT — KNIP = 0)
// ============================================================================

export const InstantDedupLedger = {
  /**
   * Tính mã băm kép FNV-1a 64-bit công khai cho `QuestionBankStore` & `CrossGameAdapter`.
   * @param {any} rawText
   * @param {any} [_lang]
   * @returns {string}
   */
  computeExactHash: (rawText, _lang) => computeExactHash(rawText),

  /**
   * Nạp Merge-Safe Sổ Tay Chống Trùng từ IndexedDB (Singleton Promise thật `p1 === p2`).
   * @param {any} rawLang
   * @returns {Promise<any>}
   */
  ensureHydrated: (rawLang) => {
    const lang = normalizeLang(rawLang);
    if (_hydrated[lang]) return Promise.resolve(ensureRamLedger(lang));
    if (_hydratePromises[lang]) return _hydratePromises[lang];

    const promise = (async () => {
      let diskData = null;
      if (typeof indexedDB !== 'undefined' && FcDB && typeof FcDB.get === 'function') {
        try {
          diskData = await FcDB.get(getStorageKey(lang));
        } catch (err) {
          console.warn(`[InstantDedupLedger] Lỗi đọc IndexedDB (${lang}):`, err);
        }
      }
      const hadPendingRamChanges = Boolean(
        _ledgers[lang] || _removedBlacklist[lang].size > 0 || _clearedBlacklist[lang]
      );
      _ledgers[lang] = mergeLedgers(diskData, _ledgers[lang], lang);
      _hydrated[lang] = true;
      _removedBlacklist[lang].clear();
      _clearedBlacklist[lang] = false;
      if (hadPendingRamChanges) scheduleFlush(lang);
      return _ledgers[lang];
    })().finally(() => {
      _hydratePromises[lang] = null;
    });

    _hydratePromises[lang] = promise;
    return promise;
  },

  /**
   * Kiểm tra 1 mã băm có đang nằm trong Sổ Đen vĩnh viễn hay không.
   * @param {any} rawLang
   * @param {string} exactHash
   * @returns {boolean}
   */
  isBlacklisted: (rawLang, exactHash) => {
    if (!exactHash) return false;
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    return Boolean(ledger.blacklist[exactHash]);
  },

  /**
   * Ghi 1 mã băm vào Sổ Đen vĩnh viễn (cấm tái sinh / cấm tái nhập Kho Đề).
   * @param {any} rawLang
   * @param {string} exactHash
   * @param {string} [reason='user_deleted']
   */
  addToBlacklist: (rawLang, exactHash, reason = 'user_deleted') => {
    const cleanHash = String(exactHash || '').trim();
    if (!cleanHash) return;
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    _removedBlacklist[lang].delete(cleanHash);
    ledger.blacklist[cleanHash] = { ts: Date.now(), reason };
    trimLedgerToCap(ledger);
    scheduleFlush(lang);
    emitLedgerUpdated(lang, 'blacklist_added');
  },

  /**
   * Đọc danh sách toàn bộ mã băm trong Sổ Đen của 1 ngôn ngữ (mới nhất trước).
   * @param {any} rawLang
   * @returns {Array<{ exactHash: string, ts: number, reason: string }>}
   */
  getBlacklist: (rawLang) => {
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    return Object.entries(ledger.blacklist)
      .map(([exactHash, meta]) => ({
        exactHash,
        ts: Math.max(0, Number(meta?.ts) || 0),
        reason: String(meta?.reason || 'user_deleted')
      }))
      .sort((a, b) => b.ts - a.ts);
  },

  /**
   * Khôi phục (gỡ bỏ) 1 mã băm khỏi Sổ Đen và chống hồi sinh khi Hydrate (P3-9).
   * @param {any} rawLang
   * @param {string} exactHash
   * @returns {boolean}
   */
  removeFromBlacklist: (rawLang, exactHash) => {
    const cleanHash = String(exactHash || '').trim();
    if (!cleanHash) return false;
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    const existed = Boolean(ledger.blacklist[cleanHash]);
    delete ledger.blacklist[cleanHash];
    _removedBlacklist[lang].add(cleanHash);
    if (existed || !_hydrated[lang]) {
      scheduleFlush(lang);
      emitLedgerUpdated(lang, 'blacklist_removed');
    }
    return existed;
  },

  /**
   * Xóa sạch toàn bộ Sổ Đen của 1 ngôn ngữ và khóa chống hồi sinh khi Hydrate (P3-9).
   * @param {any} rawLang
   * @returns {number}
   */
  clearBlacklist: (rawLang) => {
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    const count = Object.keys(ledger.blacklist).length;
    ledger.blacklist = {};
    _removedBlacklist[lang].clear();
    _clearedBlacklist[lang] = true;
    scheduleFlush(lang);
    emitLedgerUpdated(lang, 'blacklist_cleared');
    return count;
  },

  /**
   * Trả về bản sao sạch của Sổ Tay trên RAM Mirror phục vụ Full Backup (P3-2).
   * @param {any} rawLang
   * @returns {{ version: number, partitions: Record<string, { updatedAt: number, entries: any[] }>, blacklist: Record<string, { ts: number, reason: string }> }}
   */
  getSnapshot: (rawLang) => {
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    /** @type {Record<string, { updatedAt: number, entries: any[] }>} */
    const partitionsCopy = {};
    Object.entries(ledger.partitions).forEach(([pk, part]) => {
      partitionsCopy[pk] = {
        updatedAt: Number(part?.updatedAt) || 0,
        entries: Array.isArray(part?.entries) ? part.entries.map((e) => ({ ...e })) : []
      };
    });
    /** @type {Record<string, { ts: number, reason: string }>} */
    const blacklistCopy = {};
    Object.entries(ledger.blacklist).forEach(([hash, meta]) => {
      blacklistCopy[hash] = {
        ts: Number(meta?.ts) || 0,
        reason: String(meta?.reason || 'user_deleted')
      };
    });
    return {
      version: LEDGER_VERSION,
      partitions: partitionsCopy,
      blacklist: blacklistCopy
    };
  },

  /**
   * Nạp trực tiếp snapshot từ Backup lên RAM Mirror (tương thích Browser & jsdom P3-13).
   * @param {any} rawLang
   * @param {any} snapshot
   * @returns {any}
   */
  hydrateFromSnapshot: (rawLang, snapshot) => {
    const lang = normalizeLang(rawLang);
    if (_flushTimers[lang]) {
      clearTimeout(_flushTimers[lang]);
      _flushTimers[lang] = null;
    }
    _dirty[lang] = false;
    _removedBlacklist[lang].clear();
    _clearedBlacklist[lang] = false;
    _ledgers[lang] = sanitizeLedgerSnapshot(snapshot);
    _hydrated[lang] = true;
    emitLedgerUpdated(lang, 'hydrated_snapshot');
    return _ledgers[lang];
  },

  /**
   * Kiểm định trùng lặp 3 tầng (Blacklist -> FNV-1a 64-bit -> Adaptive Shingling & Overlap).
   * @param {Record<string, any> | null | undefined} item
   * @param {Record<string, any>} [ctx={}]
   * @returns {{ isDuplicate: boolean, reason: string, score: number, exactHash: string }}
   */
  checkCandidate: (item, ctx = {}) => {
    if (!item || typeof item !== 'object') {
      return { isDuplicate: false, reason: '', score: 0, exactHash: '' };
    }
    const lang = normalizeLang(ctx?.lang || item.lang || item.language);
    const { partKey, levelPrefix, bankType } = resolvePartitionInfo(ctx, lang);
    const { text, targetWord } = extractCanonicalRecord(item, { ...ctx, bankType });
    if (!text) {
      return { isDuplicate: false, reason: '', score: 0, exactHash: '' };
    }

    const fp = buildFingerprints(text, lang, bankType, targetWord);
    const ledger = ensureRamLedger(lang);

    if (ledger.blacklist[fp.h]) {
      return { isDuplicate: true, reason: 'blacklist', score: 1, exactHash: fp.h };
    }

    const entries = ledger.partitions[partKey]?.entries || [];

    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i]?.h === fp.h) {
        return { isDuplicate: true, reason: 'exact', score: 1, exactHash: fp.h };
      }
    }

    if (bankType === 'vocab' || bankType === 'cocoon') {
      const pKeys = Object.keys(ledger.partitions);
      for (let p = 0; p < pKeys.length; p += 1) {
        const k = pKeys[p];
        if (k === partKey || !k.startsWith(levelPrefix)) continue;
        const sibEntries = ledger.partitions[k]?.entries || [];
        for (let i = sibEntries.length - 1; i >= 0; i -= 1) {
          if (sibEntries[i]?.h === fp.h) {
            return { isDuplicate: true, reason: 'exact', score: 1, exactHash: fp.h };
          }
        }
      }
    }

    if (bankType !== 'vocab' && fp.sh.length > 0) {
      const jaccardThreshold =
        bankType === 'cocoon'
          ? JACCARD_COCOON
          : lang === 'zh'
            ? JACCARD_ZH_SENT
            : fp.isShortEn
              ? JACCARD_EN_SHORT
              : JACCARD_EN_LONG;

      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i];
        if (!entry) continue;

        if (Array.isArray(entry.sh) && entry.sh.length > 0) {
          const jScore = computeJaccard(fp.sh, entry.sh);
          if (jScore >= jaccardThreshold) {
            return {
              isDuplicate: true,
              reason: 'jaccard',
              score: jScore,
              exactHash: fp.h
            };
          }
        }

        if (
          bankType === 'sentence' &&
          lang === 'en' &&
          fp.cw.length >= 3 &&
          Array.isArray(entry.cw) &&
          entry.cw.length >= 3
        ) {
          const commonCw = countSortedIntersection(fp.cw, entry.cw);
          const minCw = Math.min(fp.cw.length, entry.cw.length);
          const overlap = minCw > 0 ? commonCw / minCw : 0;
          if (overlap >= CONTENT_OVERLAP_THRESHOLD) {
            return {
              isDuplicate: true,
              reason: 'content_overlap',
              score: overlap,
              exactHash: fp.h
            };
          }
        }
      }
    }

    return { isDuplicate: false, reason: '', score: 0, exactHash: fp.h };
  },

  /**
   * Ghi đồng bộ 0ms 1 câu vừa vượt qua QA vào Sổ Tay Chống Trùng.
   * @param {Record<string, any> | null | undefined} item
   * @param {Record<string, any>} [ctx={}]
   * @returns {string}
   */
  commitCandidate: (item, ctx = {}) => {
    if (!item || typeof item !== 'object') return '';
    const lang = normalizeLang(ctx?.lang || item.lang || item.language);
    const ledger = ensureRamLedger(lang);
    const hash = insertEntryIntoLedger(ledger, item, ctx, lang, null);
    if (!hash) return '';
    trimLedgerToCap(ledger);
    scheduleFlush(lang);
    return hash;
  },

  /**
   * Seed hàng loạt chữ ký từ Kho Đề (`QuestionBankStore`) vào Sổ Tay Chống Trùng
   * với độ phức tạp O(N) (chỉ trim & scheduleFlush đúng 1 lần cuối batch — P3-10, P3-12).
   * @param {any} rawLang
   * @param {string} bankType
   * @param {any[]} items
   */
  seedFromBankItems: (rawLang, bankType, items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const lang = normalizeLang(rawLang);
    const ledger = ensureRamLedger(lang);
    /** @type {Map<string, Map<string, number>>} */
    const batchIndexMap = new Map();
    let inserted = 0;

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it || typeof it !== 'object') continue;
      const hash = insertEntryIntoLedger(
        ledger,
        it,
        {
          lang,
          bankType,
          level: it.level,
          contentTier: it.contentTier,
          grammarTopicId: it.grammarTopicId || '',
          subType: it.subType || '',
          source: it.source || 'excel',
          allowNonAiSeed: true
        },
        lang,
        batchIndexMap
      );
      if (hash) inserted += 1;
    }

    if (inserted > 0) {
      trimLedgerToCap(ledger);
      scheduleFlush(lang);
    }
  },

  /**
   * Lấy cửa sổ trượt 12 ví dụ gần nhất đúng chuyên đề & Top 8 thực thể bão hòa.
   * @param {Record<string, any>} [ctx={}]
   * @returns {{ recentExamples: string[], overusedEntities: string[] }}
   */
  buildPromptScope: (ctx = {}) => {
    const lang = normalizeLang(ctx?.lang);
    const ledger = ensureRamLedger(lang);
    const { partKey, levelPrefix } = resolvePartitionInfo(ctx, lang);
    const entries = ledger.partitions[partKey]?.entries || [];

    /** @type {any[]} */
    let entityPool = entries.slice(-ENTITY_WINDOW_SIZE);
    if (entityPool.length < 4) {
      /** @type {any[]} */
      const borrowed = [];
      const pKeys = Object.keys(ledger.partitions);
      for (let i = 0; i < pKeys.length; i += 1) {
        const k = pKeys[i];
        if (k === partKey || !k.startsWith(levelPrefix)) continue;
        const sib = ledger.partitions[k]?.entries;
        if (Array.isArray(sib) && sib.length > 0) {
          borrowed.push(...sib.slice(-6));
        }
      }
      if (borrowed.length > 0) {
        borrowed.sort((a, b) => (Number(a?.ts) || 0) - (Number(b?.ts) || 0));
        entityPool = [...borrowed, ...entityPool].slice(-ENTITY_WINDOW_SIZE);
      }
    }

    /** @type {Map<string, { count: number, lastSeen: number }>} */
    const entityStats = new Map();
    for (let i = 0; i < entityPool.length; i += 1) {
      const entList = Array.isArray(entityPool[i]?.ent) ? entityPool[i].ent : [];
      for (let j = 0; j < entList.length; j += 1) {
        const name = String(entList[j] || '').trim();
        if (!name) continue;
        const prev = entityStats.get(name) || { count: 0, lastSeen: 0 };
        entityStats.set(name, { count: prev.count + 1, lastSeen: i });
      }
    }

    const overusedEntities = Array.from(entityStats.entries())
      .filter(([, st]) => st.count >= 2)
      .sort((a, b) => b[1].count - a[1].count || b[1].lastSeen - a[1].lastSeen)
      .slice(0, MAX_OVERUSED_ENTITIES)
      .map(([name]) => name);

    const recentExamples = entries
      .slice(-MAX_RECENT_EXAMPLES)
      .map((e) => String(e?.txt || '').trim())
      .filter(Boolean);

    return { recentExamples, overusedEntities };
  },

  /**
   * Ép ghi ngay xuống IndexedDB (dành cho Backup & Unit Test).
   * @param {any} [rawLang]
   * @returns {Promise<void>}
   */
  flushNow: async (rawLang) => {
    if (rawLang) {
      await flushLangNow(normalizeLang(rawLang));
      return;
    }
    await Promise.all([flushLangNow('en'), flushLangNow('zh')]);
  },

  /**
   * Dọn sạch RAM Mirror, timer debounce, cờ chống hồi sinh & khóa Hydration.
   */
  resetMemory: () => {
    (['en', 'zh']).forEach((l) => {
      const lang = /** @type {'en' | 'zh'} */ (l);
      if (_flushTimers[lang]) {
        clearTimeout(_flushTimers[lang]);
        _flushTimers[lang] = null;
      }
      _ledgers[lang] = null;
      _hydrated[lang] = false;
      _hydratePromises[lang] = null;
      _dirty[lang] = false;
      _removedBlacklist[lang].clear();
      _clearedBlacklist[lang] = false;
    });
  }
};