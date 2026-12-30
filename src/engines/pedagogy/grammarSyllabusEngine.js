// ============================================================================
// FILE: src/engines/pedagogy/grammarSyllabusEngine.js
// NGUỒN GỐC: Tầng 3 (Engines/Pedagogy) — Động cơ Giáo trình Ngữ pháp Phổ quát
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 15:15 (GMT+7)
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
//              `listening`, `reading_passage`) tích hợp Tường lửa Sư phạm Lớp 1,
//              Luật Mỏ Neo Cực Tính, Hàng rào Cấm Vượt Cấp cho cả 3 distractors
//              và chuẩn Open-Cloze Unique riêng cho chế độ Địa Ngục (1 lượt).
//           5. Nâng cấp Ver 1.2 (Cô lập Đường ống Ngôn ngữ Tuyệt đối EN / ZH &
//              Nén gọn Input Tokens theo report2.md):
//              - Tách riêng hoàn toàn `AUTO_SENTENCE_FORMS_BY_LANG`,
//                `PINNED_MULTI_ANGLES_BY_LANG`, `buildEnFillBlankRules` và
//                `buildZhFillBlankRules`: bảo đảm 0 chữ Hán trong prompt EN và
//                0 câu mẫu Tiếng Anh (kể cả ví dụ Hell Mode) trong prompt ZH.
//              - Nén gọn phần lặp chữ với `aiFactoryPrompts.js` để giảm tải
//                Input Token mà vẫn giữ trọn 100% chốt chặn sư phạm.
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
// 1. KHO GIÁO TRÌNH HỢP NHẤT (54 BẬC · 486 CHUYÊN ĐỀ) & HẰNG SỐ CÔ LẬP EN / ZH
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

/**
 * 4 dạng câu xoay vòng tự động — cô lập hoàn toàn ví dụ theo từng ngôn ngữ (0 rò rỉ EN <-> ZH).
 * @type {Record<SyllabusLang, Array<{ id: string, instruction: string }>>}
 */
const AUTO_SENTENCE_FORMS_BY_LANG = {
  en: [
    {
      id: 'affirmative',
      instruction:
        'Câu khẳng định tự nhiên có bối cảnh đời sống cụ thể kèm mỏ neo thời gian/ngữ cảnh rõ ràng.'
    },
    {
      id: 'negative',
      instruction:
        "Câu phủ định có MỎ NEO CỰC TÍNH rõ ràng bằng bối cảnh 2 vế tương phản hoặc tín hiệu phủ định khóa nghĩa (VD: \"He is a doctor. He [isn't] a nurse.\" / \"No, she [isn't] a nurse. She is a teacher.\"). CẤM câu đơn cụt thiếu ngữ cảnh tương phản kèm đối cực khẳng định trong 3 phương án nhiễu."
    },
    {
      id: 'question',
      instruction:
        'Câu hỏi nghi vấn (Wh- / Yes-No) hoặc đối thoại ngắn 2 vế rõ ngữ cảnh (nếu chuyên đề chỉ dùng ở câu trần thuật thì dùng ngữ cảnh tình huống mới mẻ).'
    },
    {
      id: 'contextual_contrast',
      instruction:
        'Câu có 2 vế ngắn hoặc cụm trạng ngữ bối cảnh giúp khóa chặt nghĩa đơn nghiệm 100%.'
    }
  ],
  zh: [
    {
      id: 'affirmative',
      instruction:
        'Câu khẳng định tự nhiên có bối cảnh đời sống cụ thể kèm mỏ neo thời gian/ngữ cảnh rõ ràng.'
    },
    {
      id: 'negative',
      instruction:
        'Câu phủ định có MỎ NEO CỰC TÍNH rõ ràng bằng bối cảnh 2 vế tương phản hoặc tín hiệu phủ định khóa nghĩa (VD: "今天不是星期一，而是星期二。" / "昨天太忙，我[没]看电视。"). CẤM câu đơn cụt thiếu ngữ cảnh tương phản kèm đối cực khẳng định trong 3 phương án nhiễu.'
    },
    {
      id: 'question',
      instruction:
        'Câu hỏi nghi vấn (吗 / 正反问 / 疑问代词) hoặc đối thoại ngắn 2 vế rõ ngữ cảnh (nếu chuyên đề chỉ dùng ở câu trần thuật thì dùng ngữ cảnh tình huống mới mẻ).'
    },
    {
      id: 'contextual_contrast',
      instruction:
        'Câu có 2 vế ngắn hoặc cụm trạng ngữ bối cảnh giúp khóa chặt nghĩa đơn nghiệm 100%.'
    }
  ]
};

/**
 * 5 góc độ luyện sâu cho chế độ Ghim chuyên đề — cô lập hoàn toàn theo EN / ZH.
 * @type {Record<SyllabusLang, string[]>}
 */
const PINNED_MULTI_ANGLES_BY_LANG = {
  en: [
    'Góc độ 1/5 — Nhận diện chuẩn mực: câu khẳng định rõ mỏ neo thời gian/vật lý/ngữ cảnh.',
    "Góc độ 2/5 — Biến thể Phủ định (khóa Mỏ Neo Cực Tính): kiểm tra trợ động từ phủ định trong bối cảnh 2 vế tương phản rõ nghĩa (VD: \"He is a doctor. He [isn't] a nurse.\"); CẤM viết câu đơn cụt kèm đối cực khẳng định làm nhiễu.",
    'Góc độ 3/5 — Biến thể Nghi vấn / Đối thoại ngắn: kiểm tra trật tự câu hỏi hoặc câu phản hồi 2 vế.',
    'Góc độ 4/5 — Biến thể Chủ ngữ & Hòa hợp: đổi ngôi nhân xưng/số ít–số nhiều/chủ ngữ ghép để chống học vẹt.',
    'Góc độ 5/5 — Biến thể Bẫy L1 Tinh vi: tình huống thực tế mới mẻ đánh trực diện vào lỗi chuyển di tiếng Việt dễ nhầm nhất.'
  ],
  zh: [
    'Góc độ 1/5 — Nhận diện chuẩn mực: câu khẳng định rõ mỏ neo thời gian/vật lý/ngữ cảnh.',
    'Góc độ 2/5 — Biến thể Phủ định (khóa Mỏ Neo Cực Tính): kiểm tra phó từ phủ định (不/没/别) trong bối cảnh 2 vế tương phản rõ nghĩa (VD: "今天不是星期一，而是星期二。"); CẤM viết câu đơn cụt kèm đối cực khẳng định làm nhiễu.',
    'Góc độ 3/5 — Biến thể Nghi vấn / Đối thoại ngắn: kiểm tra trật tự câu hỏi hoặc câu phản hồi 2 vế.',
    'Góc độ 4/5 — Biến thể Chủ ngữ & Bối cảnh: đổi ngôi nhân xưng/tân ngữ/trạng ngữ để chống học vẹt.',
    'Góc độ 5/5 — Biến thể Bẫy L1 Tinh vi: tình huống thực tế mới mẻ đánh trực diện vào lỗi chuyển di tiếng Việt dễ nhầm nhất.'
  ]
};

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
 *   có Boundary Anti-Repeat và luân phiên 4 dạng câu (cô lập EN/ZH).
 * - `grammarFocusId === '<topic_id>'`: Ghim cố định 1 chuyên đề và xoay vòng
 *   5 góc độ luyện tập (cô lập EN/ZH) x 8 bối cảnh đời sống (40 biến thể không trùng).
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
  const langAngles = PINNED_MULTI_ANGLES_BY_LANG[safeLang];
  const langForms = AUTO_SENTENCE_FORMS_BY_LANG[safeLang];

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
      const angleLabel = langAngles[angleIdx % langAngles.length];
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
        sentenceForm: `pinned_angle_${(angleIdx % langAngles.length) + 1}`,
        sentenceFormInstruction: angleLabel,
        angleLabel,
        scenarioHint,
        rotationRound: Math.floor(angleIdx / langAngles.length) + 1,
        remainingInCycle: langAngles.length - 1 - (angleIdx % langAngles.length),
        totalInCycle: langAngles.length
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
  const formObj = langForms[formCursor % langForms.length];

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
// 5. BỘ CHUYỂN DỊCH PROMPT ĐA GAME CÔ LẬP NGÔN NGỮ TUYỆT ĐỐI (EN_ONLY / ZH_ONLY)
// ============================================================================

/**
 * Dựng khối Tường lửa Sư phạm Điền Từ thuần Tiếng Anh (0 chữ Hán, nén gọn Token).
 *
 * @param {SyllabusTarget} target
 * @param {boolean} isHellMode
 * @returns {string}
 */
const buildEnFillBlankRules = (target, isHellMode) => {
  let out = '\n[TƯỜNG LỬA SƯ PHẠM — ĐIỀN TỪ TIẾNG ANH]:\n';
  out +=
    '1. BLIND-HINT SELF-CHECK: Che bản dịch Tiếng Việt (hint) và không có tranh — câu Tiếng Anh tự thân phải đủ mỏ neo để DUY NHẤT 1 đáp án đúng (CẤM câu may rủi kiểu "The cat is ___ the table." với under/on/in/at).\n';
  out +=
    "2. LUẬT MỎ NEO CỰC TÍNH: CẤM đặt cặp đối cực khẳng–phủ định (is/isn't, are/aren't, am/am not, can/can't, do/don't, does/doesn't, did/didn't, will/won't, was/wasn't, were/weren't, has/hasn't, have/haven't, should/shouldn't, must/mustn't) trong câu đơn cụt (VD CẤM: \"He [___] a nurse.\" có cả 'is' và 'isn't'). Muốn kiểm tra phủ định phải viết 2 vế tương phản (VD: \"He is a doctor. He [isn't] a nurse.\") hoặc chỉ dùng 3 nhiễu sai ngôi/sai trợ động từ.\n";
  out +=
    '3. CẤM ĐỒNG NGHĨA & CHUẨN GÕ PHÍM: 3 nhiễu phải sai dứt khoát và không vượt cấp; CẤM cặp đồng nghĩa (although/though, maybe/perhaps, big/large, fast/quick, often/frequently). Đầu câu viết hoa chữ đầu CẢ 4 phương án; targetWord gọn 1–3 từ (tối đa 4 với đảo ngữ), CẤM Ø hay dấu câu rìa (; , . ? !).\n';

  if (isHellMode) {
    out +=
      '4. CHẾ ĐỘ ĐỊA NGỤC (1 LƯỢT DUY NHẤT — OPEN-CLOZE UNIQUE): Ẩn A/B/C/D và hint. Bắt buộc đơn nghiệm tuyệt đối: (a) đục hư từ/khung cố định duy nhất; HOẶC (b) đặt từ gốc trong ngoặc ngay sau targetWord trong displaySentence (VD: "We visited (visit) our grandparents last weekend.", targetWord chỉ là "visited").\n';
  }

  out += `${isHellMode ? '5' : '4'}. KHUÔN MẪU GIẢI THÍCH 3 BƯỚC ('explanation' Tiếng Việt 2–3 câu): (a) Chỉ mỏ neo có thật trong câu Tiếng Anh; (b) Chốt quy tắc "${target.grammarLabel}"; (c) Bác bỏ dứt khoát 3 nhiễu. CẤM bào chữa ("tuy đúng ngữ pháp nhưng...", "tạo thành câu khẳng định/phủ định là sai nghĩa").\n`;
  return out;
};

/**
 * Dựng khối Tường lửa Sư phạm Điền Từ thuần Tiếng Trung (0 câu mẫu Tiếng Anh, nén gọn Token).
 *
 * @param {SyllabusTarget} target
 * @param {boolean} isHellMode
 * @returns {string}
 */
const buildZhFillBlankRules = (target, isHellMode) => {
  let out = '\n[TƯỜNG LỬA SƯ PHẠM — ĐIỀN TỪ TIẾNG TRUNG]:\n';
  out +=
    '1. BLIND-HINT SELF-CHECK: Che bản dịch Tiếng Việt và không có tranh — câu chữ Hán tự thân phải đủ mỏ neo để DUY NHẤT 1 đáp án đúng (CẤM câu may rủi kiểu "小猫在桌子___睡觉。" với 上边/下边/旁边).\n';
  out +=
    '2. LUẬT MỎ NEO CỰC TÍNH: CẤM đặt cặp đối cực khẳng–phủ định (是/不是, 有/没有, 会/不会, 能/不能, 可以/不可以, 要/不要, 喜欢/不喜欢) trong câu đơn cụt thiếu ngữ cảnh tương phản. Muốn kiểm tra phủ định phải viết 2 vế tương phản khóa cực tính (VD: "今天不是星期一，而是星期二。").\n';
  out +=
    '3. CẤM ĐỒNG NGHĨA & CHUẨN CHỮ HÁN: 3 nhiễu phải sai dứt khoát và không vượt cấp; CẤM cặp đồng nghĩa (但是/可是/不过, 常常/经常, 马上/立刻, 因为/由于, 如果/假如/要是, 无论/不管, 非常/十分). 100% chữ Hán giản thể, CẤM Pinyin; targetWord gọn 1–4 chữ Hán, CẤM Ø hay dấu câu rìa (，。；？！).\n';

  if (isHellMode) {
    out +=
      '4. CHẾ ĐỘ ĐỊA NGỤC (1 LƯỢT DUY NHẤT — OPEN-CLOZE UNIQUE): Ẩn 4 gợi ý và bản dịch. BẮT BUỘC đục hư từ/lượng từ/cặp liên từ/trợ từ cố định đơn nghiệm tuyệt đối (VD: 虽然...但是, 只有...才, 把/被, 的/得/地, 了/着/过, 量词 chuẩn theo danh từ) để không thể thay bằng chữ Hán khác.\n';
  }

  out += `${isHellMode ? '5' : '4'}. KHUÔN MẪU GIẢI THÍCH 3 BƯỚC ('explanation' Tiếng Việt 2–3 câu): (a) Chỉ mỏ neo có thật trong câu chữ Hán; (b) Chốt quy tắc "${target.grammarLabel}"; (c) Bác bỏ dứt khoát 3 nhiễu. CẤM bào chữa ("tuy đúng ngữ pháp nhưng...", "tạo thành câu khẳng định/phủ định là sai nghĩa").\n`;
  return out;
};

/**
 * Dựng chỉ thị chuyên biệt cho từng dạng trò chơi từ cùng 1 `SyllabusTarget`,
 * cô lập tuyệt đối đường ống ngôn ngữ EN / ZH (0 rò rỉ chéo) và nén gọn Input Token.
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
  block += 'Ưu tiên CAO NHẤT trên mọi mô tả tổng quát của cấp độ.\n';
  block += `- Cấp độ & Bậc: ${target.levelLabel} · ${target.contentTierLabel} | Độ dài câu: ${target.unitRange}\n`;
  if (isZh && target.idiomBudget) {
    block += `- Ngân sách thành ngữ (成语): ${target.idiomBudget}\n`;
  }
  block += `- HÀNG RÀO CẤM VƯỢT CẤP (ÁP DỤNG BẮT BUỘC CHO CẢ CÂU HỎI, ĐÁP ÁN ĐÚNG LẪN CẢ 3 ĐÁP ÁN NHIỄU): ${target.forbidden}\n`;
  if (!isZh) {
    block +=
      "  -> CẤM chia thì/ngôi vượt cấp trong 3 đáp án nhiễu (VD: bậc cấm Quá khứ đơn hay chia ngôi 3 CẤM sinh bộ tứ {V, V-ing, V-ed, V-s} hoặc nhét does/doesn't/did/was/were).\n";
  }
  block += `- CHUYÊN ĐỀ BẮT BUỘC: [${target.category}] ${target.grammarLabel}\n`;
  block += `- CẤU TRÚC & MỎ NEO: ${target.topic.structure}\n`;
  block += `- QUY TẮC TẠO NHIỄU L1: ${target.topic.distractorRule}\n`;

  if (target.mode === 'pinned') {
    block += `- BIẾN THỂ LUYỆN SÂU (GHIM): ${target.angleLabel} | Chủ đề gợi ý: "${target.scenarioHint}". Sáng tạo tình huống mới, không chép nguyên văn mẫu.\n`;
  } else {
    block += `- DẠNG CÂU: ${target.sentenceFormInstruction} Sáng tạo tình huống mới, không chép nguyên văn mẫu.\n`;
  }

  // Nhánh 1: Game Điền Từ (tách rạch ròi 2 đường ống EN_ONLY & ZH_ONLY)
  if (gameType.includes('fill_blank') || gameType.includes('fillblank')) {
    block += isZh
      ? buildZhFillBlankRules(target, isHellMode)
      : buildEnFillBlankRules(target, isHellMode);
    return block;
  }

  // Nhánh 2: Trắc nghiệm Ngữ pháp (grammar_mcq)
  if (gameType.includes('mcq') || gameType.includes('quiz')) {
    block +=
      '\n[CHỈ THỊ TRẮC NGHIỆM NGỮ PHÁP]: Tạo câu hỏi 4 phương án (duy nhất 1 đáp án đúng), tuân thủ Blind-Hint Self-Check, Luật Mỏ Neo Cực Tính, Hàng rào Cấm Vượt Cấp cho cả 3 nhiễu, cấm cặp đồng nghĩa và giải thích Tiếng Việt 3 bước.\n';
    return block;
  }

  // Nhánh 3: Tìm lỗi sai (spot_mistake)
  if (gameType.includes('spot_mistake') || gameType.includes('spotmistake')) {
    block +=
      '\n[CHỈ THỊ TÌM LỖI SAI]: Viết 1 câu đúng chuyên đề trên rồi bẻ gãy DUY NHẤT 1 từ độc lập theo lỗi L1 (cấm lỗi chuỗi con trong từ ghép và không vượt cấp). Giải thích Tiếng Việt lỗi sai & cách sửa.\n';
    return block;
  }

  // Nhánh 4: Ghép câu (scramble)
  if (gameType.includes('scramble')) {
    block +=
      '\n[CHỈ THỊ GHÉP CÂU]: Viết 1 câu đúng chuyên đề và khung độ dài mục tiêu, sinh từ rác đánh trúng lỗi L1 (không vượt cấp).\n';
    return block;
  }

  // Nhánh 5: Nghe hiểu & Đọc hiểu (listening / reading_passage)
  block +=
    '\n[CHỈ THỊ NGHE / ĐỌC HIỂU]: Lồng ghép tự nhiên cấu trúc ngữ pháp trên vào kịch bản/đoạn văn, tuân thủ hàng rào cấm vượt cấp và giải thích bằng Tiếng Việt có dấu.\n';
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