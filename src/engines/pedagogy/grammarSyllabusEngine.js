// ============================================================================
// FILE: src/engines/pedagogy/grammarSyllabusEngine.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Động cơ Giáo trình Ngữ pháp Phổ quát
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 11:42 (GMT+7)
// NHIỆM VỤ: Động cơ lõi điều phối toàn bộ Ma trận Giáo trình Ngữ pháp 9 cấp
//           Tiếng Anh (270 chuyên đề) + 9 cấp Tiếng Trung HSK 3.0 (216 chuyên đề)
//           = 54 bậc (Low / Middle / High) / 486 chuyên đề dùng chung cho mọi
//           Mini-Game & Bài thi Khảo thí (Cycle-free DAG, 0 localStorage, 0 DOM,
//           0 export default thừa, sạch tsc/Knip/Radar):
//           1. `getContentTierOptions`: Sinh 3 lựa chọn Low / Middle / High kèm
//              phụ đề động Tiếng Việt (hỗ trợ cả đơn cấp lẫn Multi-select).
//           2. `getSyllabusTopics`: Xuất danh mục chuyên đề đã nhóm optgroup
//              cho Dropdown ghim chuyên đề dùng chung (`SyllabusControls.jsx`).
//           3. `pickNextSyllabusTarget`:
//              - Chế độ Auto (`grammarFocusId === 'auto'`): Shuffle-Bag phủ
//                100% chuyên đề không lặp + Boundary Anti-Repeat + Xoay 4 dạng câu.
//              - Chế độ Ghim (`Pinned Multi-Angle`): giữ cố định 1 chuyên đề,
//                tự xoay 5 góc độ luyện tập x 8 bối cảnh đời sống (40 biến thể).
//           4. `buildSyllabusPromptBlock`: Bộ chuyển dịch Prompt đa game
//              (`fill_blank`, `grammar_mcq`, `spot_mistake`, `scramble`,
//              `listening`, `reading_passage`) tích hợp Tường lửa Sư phạm Lớp 1
//              và chuẩn Open-Cloze Unique riêng cho chế độ Địa Ngục (1 lượt).
//           5. Nâng cấp Ver 1.1 (Vá Lỗi #2 & #3 trong report2.md):
//              - Nhúng Luật Mỏ Neo Cực Tính (Polarity Anchor Rule) vào
//                `AUTO_SENTENCE_FORMS.negative`, `PINNED_MULTI_ANGLES[1]` và
//                Tường lửa Sư phạm Lớp 1: câu phủ định bắt buộc có bối cảnh
//                2 vế tương phản/tín hiệu khóa cực tính, cấm đặt cặp đối cực
//                Khẳng–Phủ định (`is/isn't`, `are/aren't`, `是/不是`...) trong
//                câu đơn cụt thiếu ngữ cảnh.
//              - Khóa cứng Hàng rào Cấm Vượt Cấp áp dụng cho CẢ câu hỏi, đáp án
//                đúng lẫn CẢ 3 đáp án nhiễu (`distractors`), cấm sinh bộ tứ hình
//                thái `{V, V-ing, V-ed, V-s}` vượt bậc hiện hành.
//              - Mở rộng lệnh cấm lời giải thích bào chữa cực tính ("tạo thành
//                câu khẳng định/phủ định là sai nghĩa").
//           6. `resetSyllabusRotation`: Đặt lại bộ nhớ xoay vòng RAM theo bucket.
// ============================================================================

import { EN_SYLLABUS_BASIC } from './enSyllabusBasic.js';
import { EN_SYLLABUS_ACADEMIC } from './enSyllabusAcademic.js';
import { ZH_SYLLABUS_BASIC } from './zhSyllabusBasic.js';
import { ZH_SYLLABUS_ADVANCED } from './zhSyllabusAdvanced.js';

/**
 * @typedef {'en' | 'zh'} SyllabusLang
 * @typedef {'low' | 'middle' | 'high'} SyllabusTierKey
 * @typedef {'fill_blank' | 'grammar_mcq' | 'spot_mistake' | 'scramble' | 'listening' | 'reading_passage' | string} SyllabusGameType
 *
 * @typedef {{
 *   id: string,
 *   category: string,
 *   label: string,
 *   structure: string,
 *   distractorRule: string
 * }} RawSyllabusTopic
 *
 * @typedef {{
 *   subtitle: string,
 *   unitRange: string,
 *   idiomBudget?: string,
 *   forbidden: string,
 *   topics: RawSyllabusTopic[]
 * }} RawSyllabusTierConfig
 *
 * @typedef {{
 *   id: SyllabusTierKey,
 *   label: 'Low' | 'Middle' | 'High',
 *   subtitle: string,
 *   unitRange: string,
 *   idiomBudget: string,
 *   topicCount: number,
 *   levelKeys: string[]
 * }} ContentTierOption
 *
 * @typedef {{
 *   id: string,
 *   category: string,
 *   label: string,
 *   structure: string,
 *   distractorRule: string,
 *   levelKey: string,
 *   levelLabel: string,
 *   groupLabel: string,
 *   tierId: SyllabusTierKey,
 *   tierSubtitle: string,
 *   unitRange: string,
 *   idiomBudget: string,
 *   forbidden: string
 * }} EnrichedSyllabusTopic
 *
 * @typedef {{
 *   mode: 'auto' | 'pinned',
 *   lang: SyllabusLang,
 *   gameType: string,
 *   difficulty: string,
 *   levelKey: string,
 *   levelLabel: string,
 *   contentTier: SyllabusTierKey,
 *   contentTierLabel: string,
 *   tierSubtitle: string,
 *   unitRange: string,
 *   idiomBudget: string,
 *   forbidden: string,
 *   topic: EnrichedSyllabusTopic,
 *   grammarTopicId: string,
 *   grammarLabel: string,
 *   category: string,
 *   sentenceForm: string,
 *   sentenceFormInstruction: string,
 *   angleLabel: string,
 *   scenarioHint: string,
 *   rotationRound: number,
 *   remainingInCycle: number,
 *   totalInCycle: number
 * }} SyllabusTarget
 */

// ============================================================================
// 1. KHO GIÁO TRÌNH HỢP NHẤT (54 BẬC · 486 CHUYÊN ĐỀ) & HẰNG SỐ XOAY VÒNG
// ============================================================================

/** @type {Record<SyllabusLang, Record<string, Record<SyllabusTierKey, RawSyllabusTierConfig>>>} */
const SYLLABUS_BY_LANG = {
  en: {
    ...EN_SYLLABUS_BASIC,
    ...EN_SYLLABUS_ACADEMIC
  },
  zh: {
    ...ZH_SYLLABUS_BASIC,
    ...ZH_SYLLABUS_ADVANCED
  }
};

/** @type {Array<{ id: SyllabusTierKey, label: 'Low' | 'Middle' | 'High', multiSubtitle: string }>} */
const TIER_DEFINITIONS = [
  { id: 'low', label: 'Low', multiSubtitle: 'Nền tảng' },
  { id: 'middle', label: 'Middle', multiSubtitle: 'Chuẩn trọng tâm' },
  { id: 'high', label: 'High', multiSubtitle: 'Nâng cao' }
];

/** @type {Record<SyllabusTierKey, 'Low' | 'Middle' | 'High'>} */
const TIER_LABELS = {
  low: 'Low',
  middle: 'Middle',
  high: 'High'
};

/** @type {Record<number, string>} */
const EN_LEVEL_SHORT_LABELS = {
  1: 'Level 1 (Pre-A1)',
  2: 'Level 2 (A1)',
  3: 'Level 3 (A1+)',
  4: 'Level 4 (A2)',
  5: 'Level 5 (A2+)',
  6: 'Level 6 (B1)',
  7: 'Level 7 (B1+)',
  8: 'Level 8 (B2)',
  9: 'Level 9 (C1–C2)'
};

/** @type {Array<{ id: string, instruction: string }>} */
const AUTO_SENTENCE_FORMS = [
  {
    id: 'affirmative',
    instruction:
      'Câu khẳng định tự nhiên có bối cảnh đời sống cụ thể kèm mỏ neo thời gian/ngữ cảnh rõ ràng.'
  },
  {
    id: 'negative',
    instruction:
      "Câu phủ định có MỎ NEO CỰC TÍNH rõ ràng bằng bối cảnh 2 vế tương phản hoặc tín hiệu phủ định khóa nghĩa (VD EN: \"He is a doctor. He [isn't] a nurse.\" / \"No, she [isn't] a nurse. She is a teacher.\"; VD ZH: \"今天不是星期一，而是星期二。\" / \"昨天太忙，我[没]看电视。\"). TUYỆT ĐỐI CẤM câu đơn cụt thiếu ngữ cảnh tương phản kèm đối cực khẳng định trong 3 distractors."
  },
  {
    id: 'question',
    instruction:
      'Câu hỏi nghi vấn (Wh- / Yes-No) hoặc đối thoại ngắn 2 vế rõ ngữ cảnh (nếu chuyên đề phù hợp câu hỏi; nếu chuyên đề chỉ dùng ở câu trần thuật thì dùng ngữ cảnh tình huống mới mẻ).'
  },
  {
    id: 'contextual_contrast',
    instruction:
      'Câu có 2 vế ngắn hoặc cụm trạng ngữ bối cảnh giúp khóa chặt nghĩa đơn nghiệm 100%.'
  }
];

/** @type {string[]} */
const PINNED_MULTI_ANGLES = [
  'Góc độ 1/5 — Nhận diện chuẩn mực: câu khẳng định rõ mỏ neo thời gian/vật lý/ngữ cảnh.',
  "Góc độ 2/5 — Biến thể Phủ định (khóa Mỏ Neo Cực Tính): kiểm tra trợ động từ/phó từ phủ định trong bối cảnh 2 vế tương phản rõ nghĩa (VD: \"He is a doctor. He [isn't] a nurse.\"); CẤM viết câu đơn cụt kèm đối cực khẳng định làm nhiễu.",
  'Góc độ 3/5 — Biến thể Nghi vấn / Đối thoại ngắn: kiểm tra trật tự câu hỏi hoặc câu phản hồi 2 vế.',
  'Góc độ 4/5 — Biến thể Chủ ngữ & Hòa hợp: đổi ngôi nhân xưng/số ít–số nhiều/chủ ngữ ghép để chống học vẹt.',
  'Góc độ 5/5 — Biến thể Bẫy L1 Tinh vi: tình huống thực tế mới mẻ đánh trực diện vào lỗi chuyển di tiếng Việt dễ nhầm nhất.'
];

/** @type {string[]} */
const PINNED_LIFE_SCENARIOS = [
  'Trường học & Học tập',
  'Gia đình & Đời sống hằng ngày',
  'Du lịch & Giao thông',
  'Sức khỏe & Thể thao',
  'Công nghệ & Truyền thông',
  'Ẩm thực & Mua sắm',
  'Thiên nhiên & Môi trường',
  'Công việc & Sở thích'
];

const MAX_ROTATION_BUCKETS = 120;

/**
 * Bộ nhớ xoay vòng RAM nhẹ cho cả Auto Shuffle-Bag và Pinned Multi-Angle.
 * @type {Map<string, Record<string, any>>}
 */
const rotationBuckets = new Map();

// ============================================================================
// 2. HÀM CHUẨN HÓA NGÔN NGỮ, BẬC ĐỘ SÂU, MULTI-SELECT CẤP ĐỘ & FISHER-YATES
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học chỉ về `'en' | 'zh'` (R06A = 0).
 *
 * @param {any} rawLang
 * @param {any} [levelHint=null]
 * @returns {SyllabusLang}
 */
const normalizeLang = (rawLang, levelHint = null) => {
  const clean = String(rawLang || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();
  if (clean === 'zh' || clean === 'cn' || clean.startsWith('zh_') || clean.includes('hsk')) {
    return 'zh';
  }
  if (clean === 'en' || clean.startsWith('en_')) {
    return 'en';
  }
  const lvlText = (Array.isArray(levelHint) ? levelHint.join(',') : String(levelHint || ''))
    .trim()
    .toLowerCase();
  if (lvlText.includes('zh') || lvlText.includes('hsk')) {
    return 'zh';
  }
  return 'en';
};

/**
 * Chuẩn hóa bậc độ sâu kiến thức về `'low' | 'middle' | 'high'`.
 *
 * @param {any} rawTier
 * @returns {SyllabusTierKey}
 */
const normalizeTier = (rawTier) => {
  const clean = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (clean === 'low' || clean === 'high') return clean;
  return 'middle';
};

/**
 * Giải mã số cấp độ 1..9 an toàn không va chạm chuỗi con (`pre_a1` / `a1p` / `a2p` / `b1p`).
 *
 * @param {any} token
 * @returns {number}
 */
const extractLevelNumber = (token) => {
  if (token === null || token === undefined) return 0;
  const str = String(token).trim().toLowerCase();
  if (!str) return 0;

  const explicit = str.match(/(?:^|[^a-z0-9])(?:en_|zh_)?(?:level|hsk)[_\s-]*([1-9])(?:$|[^0-9])/);
  if (explicit) return parseInt(explicit[1], 10);

  if (/(?:^|[^a-z0-9])(?:pre[_\s-]*a1|kiddie|starters)(?:$|[^a-z0-9])/.test(str)) return 1;
  if (/(?:^|[^a-z0-9])(?:a1\+|a1p|junior\+|junior[_\s-]*advanced)(?:$|[^a-z0-9])/.test(str)) return 3;
  if (/(?:^|[^a-z0-9])(?:a1|junior|junior[_\s-]*basic)(?:$|[^a-z0-9])/.test(str)) return 2;
  if (/(?:^|[^a-z0-9])(?:a2\+|a2p|discovery\+|discovery[_\s-]*advanced)(?:$|[^a-z0-9])/.test(str)) return 5;
  if (/(?:^|[^a-z0-9])(?:a2|discovery|discovery[_\s-]*basic)(?:$|[^a-z0-9])/.test(str)) return 4;
  if (/(?:^|[^a-z0-9])(?:b1\+|b1p|breakthrough)(?:$|[^a-z0-9])/.test(str)) return 7;
  if (/(?:^|[^a-z0-9])(?:b1|pre[_\s-]*ielts)(?:$|[^a-z0-9])/.test(str)) return 6;
  if (/(?:^|[^a-z0-9])(?:b2|academic)(?:$|[^a-z0-9])/.test(str)) return 8;
  if (/(?:^|[^a-z0-9])(?:c1|c2|expert)(?:$|[^a-z0-9])/.test(str)) return 9;

  const pureDigit = str.match(/^([1-9])$/);
  return pureDigit ? parseInt(pureDigit[1], 10) : 0;
};

/**
 * Chuẩn hóa mã cấp độ đơn hoặc mảng Multi-select sang mảng khóa chuẩn (`en_level_1..9` / `zh_level_1..9`).
 *
 * @param {any} levelInput
 * @param {SyllabusLang} safeLang
 * @returns {string[]}
 */
const normalizeCanonicalLevels = (levelInput, safeLang) => {
  const rawList = Array.isArray(levelInput) ? levelInput : [levelInput];
  /** @type {string[]} */
  const result = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (let i = 0; i < rawList.length; i += 1) {
    const entry = rawList[i];
    if (entry === null || entry === undefined) continue;
    const parts = String(entry).split(',');
    for (let j = 0; j < parts.length; j += 1) {
      const num = extractLevelNumber(parts[j]);
      if (num >= 1 && num <= 9) {
        const key = `${safeLang}_level_${num}`;
        if (!seen.has(key)) {
          seen.add(key);
          result.push(key);
        }
      }
    }
  }

  if (result.length === 0) {
    return [safeLang === 'zh' ? 'zh_level_3' : 'en_level_4'];
  }
  return result;
};

/**
 * Tạo nhãn hiển thị ngắn gọn cho 1 cấp độ chuẩn.
 *
 * @param {string} levelKey
 * @param {SyllabusLang} safeLang
 * @returns {string}
 */
const formatLevelShortLabel = (levelKey, safeLang) => {
  const num = extractLevelNumber(levelKey) || (safeLang === 'zh' ? 3 : 4);
  if (safeLang === 'zh') return `HSK ${num}`;
  return EN_LEVEL_SHORT_LABELS[num] || `Level ${num}`;
};

/**
 * Xáo trộn Fisher-Yates bất biến thuần túy.
 *
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
const fisherYatesShuffle = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

/**
 * Ghi trạng thái bucket vào RAM Map có kẹp trần LRU tối đa `MAX_ROTATION_BUCKETS`.
 *
 * @param {string} key
 * @param {Record<string, any>} value
 */
const setBucketState = (key, value) => {
  if (rotationBuckets.has(key)) {
    rotationBuckets.delete(key);
  }
  rotationBuckets.set(key, value);
  if (rotationBuckets.size > MAX_ROTATION_BUCKETS) {
    const oldestKey = rotationBuckets.keys().next().value;
    if (oldestKey !== undefined) {
      rotationBuckets.delete(oldestKey);
    }
  }
};

// ============================================================================
// 3. API GIAO DIỆN: BẬC ĐỘ SÂU (`Low / Middle / High`) & DANH MỤC CHUYÊN ĐỀ
// ============================================================================

/**
 * Trả về đúng 3 lựa chọn `Low / Middle / High` kèm phụ đề Tiếng Việt động theo cấp độ hiện tại
 * (hỗ trợ cả chọn 1 cấp lẫn Multi-select nhiều cấp).
 *
 * @param {any} level
 * @param {any} [lang='en']
 * @returns {ContentTierOption[]}
 */
export const getContentTierOptions = (level, lang = 'en') => {
  const safeLang = normalizeLang(lang, level);
  const canonicalLevels = normalizeCanonicalLevels(level, safeLang);
  const langCatalog = SYLLABUS_BY_LANG[safeLang];

  return TIER_DEFINITIONS.map((def) => {
    if (canonicalLevels.length === 1) {
      const lvlKey = canonicalLevels[0];
      const tierCfg = langCatalog[lvlKey]?.[def.id];
      return {
        id: def.id,
        label: def.label,
        subtitle: tierCfg?.subtitle || def.multiSubtitle,
        unitRange: tierCfg?.unitRange || '',
        idiomBudget: tierCfg?.idiomBudget || '',
        topicCount: Array.isArray(tierCfg?.topics) ? tierCfg.topics.length : 0,
        levelKeys: canonicalLevels
      };
    }

    let totalTopics = 0;
    /** @type {string[]} */
    const ranges = [];
    for (let i = 0; i < canonicalLevels.length; i += 1) {
      const tierCfg = langCatalog[canonicalLevels[i]]?.[def.id];
      if (!tierCfg) continue;
      totalTopics += Array.isArray(tierCfg.topics) ? tierCfg.topics.length : 0;
      if (tierCfg.unitRange) ranges.push(tierCfg.unitRange);
    }

    return {
      id: def.id,
      label: def.label,
      subtitle: `${def.multiSubtitle} (${canonicalLevels.length} cấp)`,
      unitRange: ranges.length > 0 ? ranges[0] : '',
      idiomBudget: '',
      topicCount: totalTopics,
      levelKeys: canonicalLevels
    };
  });
};

/**
 * Xuất danh sách chuyên đề ngữ pháp chuẩn hóa cho `(lang, level, contentTier)` phục vụ
 * Dropdown `<SyllabusFocusSelector />` và động cơ xoay vòng.
 *
 * @param {{
 *   lang?: any,
 *   level?: any,
 *   contentTier?: any,
 *   gameType?: SyllabusGameType
 * }} [params={}]
 * @returns {EnrichedSyllabusTopic[]}
 */
export const getSyllabusTopics = (params = {}) => {
  const safeParams = params && typeof params === 'object' ? params : {};
  const safeLang = normalizeLang(safeParams.lang, safeParams.level);
  const safeTier = normalizeTier(safeParams.contentTier);
  const canonicalLevels = normalizeCanonicalLevels(safeParams.level, safeLang);
  const langCatalog = SYLLABUS_BY_LANG[safeLang];
  const isMultiLevel = canonicalLevels.length > 1;

  /** @type {EnrichedSyllabusTopic[]} */
  const enriched = [];
  /** @type {Set<string>} */
  const seenIds = new Set();

  for (let i = 0; i < canonicalLevels.length; i += 1) {
    const levelKey = canonicalLevels[i];
    const tierCfg = langCatalog[levelKey]?.[safeTier];
    if (!tierCfg || !Array.isArray(tierCfg.topics)) continue;

    const levelLabel = formatLevelShortLabel(levelKey, safeLang);
    for (let j = 0; j < tierCfg.topics.length; j += 1) {
      const topic = tierCfg.topics[j];
      if (!topic || !topic.id || seenIds.has(topic.id)) continue;
      seenIds.add(topic.id);

      enriched.push({
        id: topic.id,
        category: topic.category,
        label: topic.label,
        structure: topic.structure,
        distractorRule: topic.distractorRule,
        levelKey,
        levelLabel,
        groupLabel: isMultiLevel ? `${levelLabel} — ${topic.category}` : topic.category,
        tierId: safeTier,
        tierSubtitle: tierCfg.subtitle,
        unitRange: tierCfg.unitRange,
        idiomBudget: tierCfg.idiomBudget || '',
        forbidden: tierCfg.forbidden
      });
    }
  }

  return enriched;
};

// ============================================================================
// 4. ĐỘNG CƠ XOAY VÒNG (AUTO SHUFFLE-BAG & PINNED MULTI-ANGLE 5 GÓC ĐỘ)
// ============================================================================

/**
 * Bốc mục tiêu ngữ pháp kế tiếp theo 2 chế độ:
 * - `grammarFocusId === 'auto'`: Shuffle-Bag phủ 100% chuyên đề của bậc mới lặp lại,
 *   có Boundary Anti-Repeat và luân phiên 4 dạng câu.
 * - `grammarFocusId === '<topic_id>'`: Ghim cố định 1 chuyên đề và xoay vòng
 *   5 góc độ luyện tập x 8 bối cảnh đời sống (40 biến thể không trùng lặp).
 *
 * @param {{
 *   lang?: any,
 *   level?: any,
 *   contentTier?: any,
 *   grammarFocusId?: any,
 *   gameType?: SyllabusGameType,
 *   difficulty?: any
 * }} [params={}]
 * @returns {SyllabusTarget | null}
 */
export const pickNextSyllabusTarget = (params = {}) => {
  const safeParams = params && typeof params === 'object' ? params : {};
  const safeLang = normalizeLang(safeParams.lang, safeParams.level);
  const safeTier = normalizeTier(safeParams.contentTier);
  const safeGameType =
    String(safeParams.gameType || 'fill_blank')
      .trim()
      .toLowerCase() || 'fill_blank';
  const safeDifficulty = String(safeParams.difficulty || 'easy')
    .trim()
    .toLowerCase();
  const canonicalLevels = normalizeCanonicalLevels(safeParams.level, safeLang);
  const topics = getSyllabusTopics({
    lang: safeLang,
    level: canonicalLevels,
    contentTier: safeTier,
    gameType: safeGameType
  });

  if (topics.length === 0) return null;

  const requestedFocus = String(safeParams.grammarFocusId || 'auto').trim();
  const isPinnedRequest = Boolean(
    requestedFocus && requestedFocus.toLowerCase() !== 'auto'
  );

  // --------------------------------------------------------------------------
  // NHÁNH 1: GHIM CHUYÊN ĐỀ CỐ ĐỊNH (PINNED MULTI-ANGLE 5 GÓC ĐỘ x 8 BỐI CẢNH)
  // --------------------------------------------------------------------------
  if (isPinnedRequest) {
    const pinnedTopic = topics.find((item) => item.id === requestedFocus) || null;
    if (pinnedTopic) {
      const pinBucketKey = `pin:${safeLang}:${pinnedTopic.levelKey}:${safeTier}:${pinnedTopic.id}:${safeGameType}`;
      const prev = rotationBuckets.get(pinBucketKey) || {
        angleCursor: 0,
        scenarioCursor: 0
      };
      const angleIdx = Number(prev.angleCursor) || 0;
      const scenarioIdx = Number(prev.scenarioCursor) || 0;
      const angleLabel = PINNED_MULTI_ANGLES[angleIdx % PINNED_MULTI_ANGLES.length];
      const scenarioHint =
        PINNED_LIFE_SCENARIOS[scenarioIdx % PINNED_LIFE_SCENARIOS.length];

      setBucketState(pinBucketKey, {
        angleCursor: angleIdx + 1,
        scenarioCursor: scenarioIdx + 1
      });

      return {
        mode: 'pinned',
        lang: safeLang,
        gameType: safeGameType,
        difficulty: safeDifficulty,
        levelKey: pinnedTopic.levelKey,
        levelLabel: pinnedTopic.levelLabel,
        contentTier: safeTier,
        contentTierLabel: `${TIER_LABELS[safeTier]} (${pinnedTopic.tierSubtitle})`,
        tierSubtitle: pinnedTopic.tierSubtitle,
        unitRange: pinnedTopic.unitRange,
        idiomBudget: pinnedTopic.idiomBudget,
        forbidden: pinnedTopic.forbidden,
        topic: pinnedTopic,
        grammarTopicId: pinnedTopic.id,
        grammarLabel: pinnedTopic.label,
        category: pinnedTopic.category,
        sentenceForm: `pinned_angle_${(angleIdx % PINNED_MULTI_ANGLES.length) + 1}`,
        sentenceFormInstruction: angleLabel,
        angleLabel,
        scenarioHint,
        rotationRound: Math.floor(angleIdx / PINNED_MULTI_ANGLES.length) + 1,
        remainingInCycle:
          PINNED_MULTI_ANGLES.length - 1 - (angleIdx % PINNED_MULTI_ANGLES.length),
        totalInCycle: PINNED_MULTI_ANGLES.length
      };
    }
  }

  // --------------------------------------------------------------------------
  // NHÁNH 2: TỰ ĐỘNG XOAY VÒNG PHỦ 100% (SHUFFLE-BAG + BOUNDARY ANTI-REPEAT)
  // --------------------------------------------------------------------------
  const autoBucketKey = `auto:${safeLang}:${canonicalLevels.join(',')}:${safeTier}:${safeGameType}`;
  const topicById = new Map(topics.map((item) => [item.id, item]));
  const prevState = rotationBuckets.get(autoBucketKey) || {
    bag: [],
    lastTopicId: '',
    round: 0,
    formCursor: 0
  };

  /** @type {string[]} */
  let bag = Array.isArray(prevState.bag)
    ? prevState.bag.filter((id) => topicById.has(id))
    : [];
  let round = Number(prevState.round) || 0;
  const lastTopicId = String(prevState.lastTopicId || '');

  if (bag.length === 0) {
    bag = fisherYatesShuffle(topics.map((item) => item.id));
    if (bag.length > 1 && lastTopicId && bag[0] === lastTopicId) {
      const swapIdx = 1 + Math.floor(Math.random() * (bag.length - 1));
      const tmp = bag[0];
      bag[0] = bag[swapIdx];
      bag[swapIdx] = tmp;
    }
    round += 1;
  }

  const nextTopicId = bag.shift() || topics[0].id;
  const chosen = topicById.get(nextTopicId) || topics[0];
  const formCursor = Number(prevState.formCursor) || 0;
  const formObj = AUTO_SENTENCE_FORMS[formCursor % AUTO_SENTENCE_FORMS.length];

  setBucketState(autoBucketKey, {
    bag,
    lastTopicId: chosen.id,
    round,
    formCursor: formCursor + 1
  });

  return {
    mode: 'auto',
    lang: safeLang,
    gameType: safeGameType,
    difficulty: safeDifficulty,
    levelKey: chosen.levelKey,
    levelLabel: chosen.levelLabel,
    contentTier: safeTier,
    contentTierLabel: `${TIER_LABELS[safeTier]} (${chosen.tierSubtitle})`,
    tierSubtitle: chosen.tierSubtitle,
    unitRange: chosen.unitRange,
    idiomBudget: chosen.idiomBudget,
    forbidden: chosen.forbidden,
    topic: chosen,
    grammarTopicId: chosen.id,
    grammarLabel: chosen.label,
    category: chosen.category,
    sentenceForm: formObj.id,
    sentenceFormInstruction: formObj.instruction,
    angleLabel: '',
    scenarioHint: '',
    rotationRound: round,
    remainingInCycle: bag.length,
    totalInCycle: topics.length
  };
};

// ============================================================================
// 5. BỘ CHUYỂN DỊCH PROMPT ĐA GAME + TƯỜNG LỬA SƯ PHẠM LỚP 1 + OPEN-CLOZE ĐỊA NGỤC
// ============================================================================

/**
 * Dựng chỉ thị chuyên biệt cho từng dạng trò chơi từ cùng 1 `SyllabusTarget`,
 * nhúng trọn Tường lửa Sư phạm Lớp 1 (Blind-Hint Self-Check, Luật Mỏ Neo Cực Tính,
 * Hàng rào Cấm Vượt Cấp cho cả 3 distractors, Cấm Đồng Nghĩa, Casing Parity,
 * Chặn Ø/dấu câu rìa, Khuôn mẫu Giải thích 3 bước & Open-Cloze Địa Ngục).
 *
 * @param {SyllabusTarget | null | undefined} target
 * @param {{
 *   gameType?: SyllabusGameType,
 *   lang?: any,
 *   difficulty?: any
 * }} [opts={}]
 * @returns {string}
 */
export const buildSyllabusPromptBlock = (target, opts = {}) => {
  if (!target || !target.topic) return '';

  const safeOpts = opts && typeof opts === 'object' ? opts : {};
  const safeLang = normalizeLang(safeOpts.lang || target.lang, target.levelKey);
  const gameType = String(safeOpts.gameType || target.gameType || 'fill_blank')
    .trim()
    .toLowerCase();
  const difficulty = String(safeOpts.difficulty || target.difficulty || 'easy')
    .trim()
    .toLowerCase();
  const isHellMode = difficulty === 'hell';
  const isZh = safeLang === 'zh';

  let block = '\n[QUY TẮC ƯU TIÊN TUYỆT ĐỐI — GIÁO TRÌNH NGỮ PHÁP LOW / MIDDLE / HIGH]:\n';
  block +=
    'Mọi chỉ thị dưới đây có hiệu lực ƯU TIÊN CAO NHẤT trên mọi mô tả tổng quát của cấp độ.\n';
  block += `- Cấp độ & Bậc độ sâu: ${target.levelLabel} · ${target.contentTierLabel}\n`;
  block += `- Độ dài câu mục tiêu: ${target.unitRange}\n`;
  if (isZh && target.idiomBudget) {
    block += `- Ngân sách thành ngữ (成语): ${target.idiomBudget}\n`;
  }
  block += `- HÀNG RÀO CẤM VƯỢT CẤP (ÁP DỤNG BẮT BUỘC CHO CẢ CÂU HỎI, ĐÁP ÁN ĐÚNG LẪN CẢ 3 ĐÁP ÁN NHIỄU): ${target.forbidden}\n`;
  if (!isZh) {
    block +=
      '  -> TUYỆT ĐỐI KHÔNG dùng thì/dạng chia vượt cấp trong 3 đáp án nhiễu (VD: ở các bậc cấm Quá khứ đơn hay chia ngôi 3 số ít, CẤM sinh bộ tứ {V, V-ing, V-ed, V-s} như open/opening/opened/opens hoặc nhét does/doesn\'t/did/was/were vào distractors).\n';
  }
  block += `- CHUYÊN ĐỀ NGỮ PHÁP BẮT BUỘC: [${target.category}] ${target.grammarLabel}\n`;
  block += `- CẤU TRÚC & MỎ NEO CHUẨN: ${target.topic.structure}\n`;
  block += `- QUY TẮC TẠO NHIỄU (BẪY L1 VIỆT NAM): ${target.topic.distractorRule}\n`;

  if (target.mode === 'pinned') {
    block += `- BIẾN THỂ LUYỆN SÂU (GHIM CHUYÊN ĐỀ): ${target.angleLabel} | Chủ đề ngữ cảnh gợi ý: "${target.scenarioHint}". Sáng tạo tình huống hoàn toàn mới, không chép nguyên văn câu mẫu.\n`;
  } else {
    block += `- DẠNG CÂU MỤC TIÊU: ${target.sentenceFormInstruction} Sáng tạo tình huống mới tự nhiên, không chép y nguyên câu mẫu.\n`;
  }

  // Nhánh 1: Game Điền Từ (Fill in the Blank — Tường lửa Sư phạm Lớp 1 + Open-Cloze Địa Ngục)
  if (gameType.includes('fill_blank') || gameType.includes('fillblank')) {
    block += '\n[TƯỜNG LỬA SƯ PHẠM LỚP 1 CHO GAME ĐIỀN TỪ — BẮT BUỘC 100%]:\n';
    block +=
      '1. ĐỘC LẬP BẢN DỊCH (BLIND-HINT SELF-CHECK): Tự kiểm tra bằng cách CHE ĐI bản dịch Tiếng Việt (hint) và giả định KHÔNG CÓ tranh minh họa. Câu ngoại ngữ tự thân PHẢI chứa đủ mỏ neo (ngữ pháp, thời gian, vật lý, giới tính/tiền ngữ hoặc logic 2 vế) để chỉ có DUY NHẤT 1 đáp án đúng trong 4 phương án {targetWord + 3 distractors}. CẤM câu may rủi kiểu "The cat is ___ the table." với under/on/in/at.\n';
    block += isZh
      ? '2. LUẬT MỎ NEO CỰC TÍNH (CHỐNG BẪY KHẲNG–PHỦ ĐỊNH): TUYỆT ĐỐI CẤM đặt cặp đối cực khẳng định–phủ định (是/不是, 有/没有, 会/不会, 能/不能, 可以/不可以, 要/不要, 喜欢/不喜欢) cùng trong 4 phương án của một câu đơn cụt thiếu ngữ cảnh tương phản. Muốn kiểm tra phủ định, BẮT BUỘC viết 2 vế tương phản khóa cực tính (VD: "今天不是星期一，而是星期二。").\n'
      : "2. LUẬT MỎ NEO CỰC TÍNH (CHỐNG BẪY KHẲNG–PHỦ ĐỊNH): TUYỆT ĐỐI CẤM đặt cặp đối cực khẳng định–phủ định (is/isn't, are/aren't, am/am not, can/can't, do/don't, does/doesn't, did/didn't, will/won't, was/wasn't, were/weren't, has/hasn't, have/haven't, should/shouldn't, must/mustn't) cùng trong 4 phương án của một câu đơn cụt thiếu ngữ cảnh (VD CẤM: \"He [___] a nurse.\" có cả 'is' lẫn 'isn't'). Muốn kiểm tra phủ định, BẮT BUỘC viết bối cảnh 2 vế tương phản khóa cực tính (VD: \"He is a doctor. He [isn't] a nurse.\") HOẶC chỉ dùng 3 nhiễu sai ngôi/sai trợ động từ (không nhét đối cực khẳng định vào).\n";
    block +=
      '3. CẤM ĐỒNG NGHĨA & ĐỒNG BỘ VIẾT HOA: Cả 3 distractors phải SAI DỨT KHOÁT khi lắp vào câu và TUÂN THỦ 100% HÀNG RÀO CẤM VƯỢT CẤP; TUYỆT ĐỐI CẤM đặt cặp đồng nghĩa thay thế được cho nhau (VD EN: although/though, maybe/perhaps, big/large, fast/quick, often/frequently; VD ZH: 但是/可是/不过, 常常/经常, 马上/立刻, 因为/由于, 如果/假如/要是, 无论/不管, 非常/十分).' +
      (isZh
        ? ' 100% chữ Hán giản thể, TUYỆT ĐỐI CẤM chèn Pinyin vào câu hay đáp án.\n'
        : ' Nếu vị trí đục lỗ ở ĐẦU CÂU, viết hoa chữ cái đầu của CẢ 4 phương án để không lộ đáp án.\n');
    block += isZh
      ? '4. CHUẨN GÕ PHÍM: targetWord dài gọn 1–4 chữ Hán giản thể (tồn tại nguyên văn trong displaySentence); CẤM ký tự Ø, chuỗi rỗng hay dấu câu rìa (，。；？！).\n'
      : '4. CHUẨN GÕ PHÍM: targetWord dài gọn 1–3 từ (tối đa 4 từ với đảo ngữ cao cấp, tồn tại nguyên văn trong displaySentence); CẤM ký tự Ø, chuỗi rỗng hay dấu câu rìa (; , . ? !).\n';

    if (isHellMode) {
      block +=
        '5. CHẾ ĐỘ ĐỊA NGỤC (1 LƯỢT DUY NHẤT — OPEN-CLOZE UNIQUE): Người chơi KHÔNG thấy 4 từ gợi ý A/B/C/D và KHÔNG có nút dịch nghĩa. Câu hỏi PHẢI đạt Đơn Nghiệm Tuyệt Đối theo 1 trong 2 cách: (a) đục hư từ/khung cố định không thể thay bằng từ khác (mạo từ, giới từ cố định, cặp liên từ, đại từ quan hệ/phản thân, lượng từ chuẩn); HOẶC (b) nếu kiểm tra chia động từ/so sánh/từ loại có nhiều từ hợp nghĩa, BẮT BUỘC đặt từ gốc trong ngoặc đơn ngay sau targetWord trong displaySentence (VD: "We visited (visit) our grandparents last weekend." với targetWord chỉ là "visited", KHÔNG kèm "(visit)").\n';
    }

    block +=
      `${isHellMode ? '6' : '5'}. KHUÔN MẪU GIẢI THÍCH 3 BƯỚC ('explanation' bằng Tiếng Việt có dấu, 2–3 câu): (a) Chỉ đích danh mỏ neo có thật trong câu ngoại ngữ; (b) Chốt quy tắc của chuyên đề "${target.grammarLabel}"; (c) Giải thích vì sao 3 đáp án nhiễu sai dứt khoát. TUYỆT ĐỐI CẤM lời giải thích bào chữa kiểu "tuy đúng ngữ pháp nhưng không khớp ví dụ / không mô tả đúng vị trí thường nằm / so với đáp án tốt nhất / tạo thành câu khẳng định (hoặc phủ định) là sai nghĩa".\n`;
    return block;
  }

  // Nhánh 2: Trắc nghiệm Ngữ pháp (grammar_mcq)
  if (gameType.includes('mcq') || gameType.includes('quiz')) {
    block +=
      '\n[CHỈ THỊ TRẮC NGHIỆM NGỮ PHÁP]: Tạo câu hỏi 4 phương án (chỉ 1 đáp án đúng duy nhất), tuân thủ Blind-Hint Self-Check, Luật Mỏ Neo Cực Tính (cấm đối cực khẳng–phủ định trong câu đơn cụt), tuân thủ Hàng rào Cấm Vượt Cấp cho cả 3 nhiễu, cấm cặp đồng nghĩa và viết explanation Tiếng Việt 3 bước sắc nét (chỉ mỏ neo -> chốt quy tắc -> bác bỏ 3 nhiễu).\n';
    return block;
  }

  // Nhánh 3: Tìm lỗi sai (spot_mistake)
  if (gameType.includes('spot_mistake') || gameType.includes('spotmistake')) {
    block +=
      '\n[CHỈ THỊ TÌM LỖI SAI]: Viết 1 câu hoàn chỉnh đúng chuyên đề trên, sau đó cố ý bẻ gãy DUY NHẤT 1 từ độc lập theo đúng lỗi L1 trong quy tắc nhiễu (cấm lỗi chuỗi con nằm trong từ ghép và tuân thủ Hàng rào Cấm Vượt Cấp). Giải thích Tiếng Việt rõ ràng lỗi sai & cách sửa.\n';
    return block;
  }

  // Nhánh 4: Ghép câu (scramble)
  if (gameType.includes('scramble')) {
    block +=
      '\n[CHỈ THỊ GHÉP CÂU]: Viết 1 câu hoàn chỉnh thể hiện rõ chuyên đề ngữ pháp trên, độ dài đúng khung mục tiêu và sinh từ rác đánh trúng lỗi L1 trong quy tắc nhiễu (không vượt cấp).\n';
    return block;
  }

  // Nhánh 5: Nghe hiểu & Đọc hiểu (listening / reading_passage)
  block +=
    '\n[CHỈ THỊ NGHE / ĐỌC HIỂU]: Lồng ghép tự nhiên cấu trúc ngữ pháp trên vào kịch bản/đoạn văn, tuân thủ tuyệt đối hàng rào cấm vượt cấp và giải thích đáp án bằng Tiếng Việt có dấu.\n';
  return block;
};

/**
 * Đặt lại bộ nhớ xoay vòng RAM (1 bucket cụ thể hoặc toàn bộ hệ thống khi truyền `null`).
 *
 * @param {string | null} [bucketKey=null]
 */
export const resetSyllabusRotation = (bucketKey = null) => {
  if (typeof bucketKey === 'string' && bucketKey.trim()) {
    rotationBuckets.delete(bucketKey.trim());
    return;
  }
  rotationBuckets.clear();
};