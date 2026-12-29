// ============================================================================
// FILE: src/engines/pedagogyEngine.js
// NGUỒN GỐC: Tầng 3 (Engines) — Ma trận Sư phạm CEFR 9 Cấp & HSK 3.0
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 05:59 (GMT+7)
// NHIỆM VỤ: Ma trận sư phạm CEFR & HSK 3.0 hợp nhất (`GRADE_CONTEXTS`,
//           `LEVEL_DICTIONARY`, `TOPICS`, `normalizeLangCode`,
//           `getPedagogyMatrixRule`, `getLevelConstraint`, Micro-Tier Rules &
//           System Prompt Factory).
//           Nâng cấp Ver 1.1 (Chuẩn hóa `en_level_4 = A2` & Đóng Nợ #09):
//           1. Tách dứt điểm `en_level_4` (`A2 — Discovery / Lớp 6-7`) thành hồ
//              bơi sư phạm riêng biệt trong `getPedagogyMatrixRule` (6 bậc EN:
//              Pre-A1, A1/A1+, A2, A2+, B1/B1+, B2/C1-C2): tuyệt đối không gộp
//              `Hiện tại hoàn thành`, `Câu điều kiện loại 1`, `Câu bị động` hay
//              nhãn `"trung cấp"` (`B1`) vào `en_level_4`.
//           2. Chuẩn hóa đồng bộ toàn bộ 7 hàm `getMicroTier*Rule` (Cloze,
//              Distortion, Options, Noise, Odd, VocabType, Listening) tách rõ
//              ngưỡng `en_level_4 (A2)` với `en_level_5-6 (A2+/B1)` và gỡ bỏ
//              fallback `'Intermediate'` ở `_buildSystemPromptForFactory`.
//           3. Tinh gọn sạch dưới trần `< 650` dòng (đóng dứt điểm Nợ #09 từ
//              `1.282` dòng), bảo toàn 100% 10 named exports + `default`,
//              `0` lỗi `tsc` / `Knip` / Radar.
// ============================================================================

import { shuffleArray } from '../utils/helpers.js';
import {
  MICRO_PROMPTS,
  _getLevelWeight,
  _getGrammarTopicWeight,
  getGrammarTopics,
  _getGrammarGroup
} from './microPrompts.js';

// ============================================================================
// 1. HẰNG SỐ DẠNG BÀI, CẤU TRÚC KỲ THI, NGỮ CẢNH 9 CẤP & CHỦ ĐỀ
// ============================================================================

export const QUESTION_TYPES = {
  IOE_MULTIPLE_CHOICE: 'ioe_multiple_choice',
  IOE_MATCH: 'ioe_match',
  IOE_FILL_BLANK: 'ioe_fill_blank',
  IOE_SCRAMBLE: 'ioe_scramble',
  IOE_ODD_ONE_OUT: 'ioe_odd_one_out',
  IOE_SPOT_MISTAKE: 'ioe_spot_mistake',
  IOE_PRONUNCIATION: 'ioe_pronunciation',
  IOE_IMAGE_QUIZ: 'ioe_image_quiz',
  IOE_LISTENING: 'ioe_listening',
  IELTS_READING_MCQ: 'ielts_reading_mcq',
  IELTS_READING_TFNG: 'ielts_reading_tfng',
  IELTS_READING_MATCHING: 'ielts_reading_matching',
  IELTS_LISTENING_FILL: 'ielts_listening_fill',
  IELTS_WRITING_TASK1: 'ielts_writing_task1',
  IELTS_WRITING_TASK2: 'ielts_writing_task2'
};

export const LEVEL_STRUCTURES = {
  track_ioe: {
    name: 'IOE Standard',
    totalQuestions: 200,
    timeLimit: 1800,
    chapters: [
      { id: 'chap_1', name: 'Kỹ năng Nghe & Hình ảnh', types: ['ioe_image_quiz', 'ioe_multiple_choice'], count: 20 },
      { id: 'chap_2', name: 'Ngữ âm & Trọng âm', types: ['ioe_pronunciation'], count: 10 },
      { id: 'chap_3', name: 'Từ vựng & Ngữ pháp', types: ['ioe_match', 'ioe_multiple_choice', 'ioe_odd_one_out', 'ioe_spot_mistake'], count: 90 },
      { id: 'chap_4', name: 'Kỹ năng Đọc hiểu', types: ['ioe_multiple_choice'], count: 40 },
      { id: 'chap_5', name: 'Kỹ năng Viết', types: ['ioe_fill_blank', 'ioe_scramble'], count: 40 }
    ]
  },
  track_ielts: {
    name: 'IELTS Academic',
    totalQuestions: 40,
    timeLimit: 3600,
    modules: [
      { id: 'mod_reading', name: 'Reading', passages: 3, types: ['ielts_reading_mcq', 'ielts_reading_tfng', 'ielts_reading_matching'] },
      { id: 'mod_listening', name: 'Listening', parts: 4, types: ['ielts_listening_fill', 'ioe_multiple_choice'] }
    ]
  }
};

/** @type {Record<string, string>} */
export const GRADE_CONTEXTS = {
  en_level_1: "Level 1 (Mẫu giáo - Pre-A1/Lớp 1-2). Ngữ pháp: Số ít/Số nhiều (s/es), mạo từ cơ bản (a/an). Từ vựng: Các danh từ cực kỳ cơ bản.",
  en_level_2: "Level 2 (Tiểu học Cơ bản - A1/Lớp 3-4). Ngữ pháp: Đại từ Chủ ngữ/Tân ngữ, Hiện tại Đơn, động từ 'to be'.",
  en_level_3: "Level 3 (Tiểu học Nâng cao - A1+/Lớp 5). Ngữ pháp: Giới từ, Tính từ Sở hữu, Hiện tại Tiếp diễn.",
  en_level_4: "Level 4 (Khám phá Cơ bản - A2/Lớp 6-7). Ngữ pháp: Quá khứ Đơn, Tính từ So sánh hơn, Giới từ & Trạng từ phổ thông (cấm Idioms/từ B1-B2).",
  en_level_5: "Level 5 (Khám phá Nâng cao - A2+/Lớp 8-9). Ngữ pháp: Tính từ So sánh nhất, Tương lai Đơn (will), Quá khứ Tiếp diễn, Liên từ cơ bản.",
  en_level_6: "Level 6 (Tiền IELTS - B1/Lớp 10/IELTS 4.0). Ngữ pháp: Hiện tại Hoàn thành, mạo từ xác định 'the', Động từ Khuyết thiếu.",
  en_level_7: "Level 7 (Đột phá - B1+/Lớp 11-12/IELTS 5.0). Ngữ pháp: Câu bị động, Danh động từ/Động từ nguyên thể, Câu điều kiện loại 1 & 2.",
  en_level_8: "Level 8 (Học thuật - B2/IELTS 5.5-6.5). Ngữ pháp: Mệnh đề quan hệ, Cấu tạo từ, Liên từ học thuật. Từ vựng trang trọng.",
  en_level_9: "Level 9 (Chuyên gia - C1/C2/IELTS 7.0+). Ngữ pháp: Đảo ngữ, Câu điều kiện hỗn hợp, Collocation nâng cao. Từ vựng phức tạp/tinh tế.",
  zh_level_1: "HSK 1 (Sơ cấp). Ngữ pháp: Đại từ cơ bản, câu chữ 'Shi' (是), câu chữ 'You' (有). Từ vựng: 500 từ sinh tồn cơ bản.",
  zh_level_2: "HSK 2 (Sơ cấp). Ngữ pháp: Câu hỏi với 'Ma/Ne' (吗/呢), Trợ từ động thái (了/着/过).",
  zh_level_3: "HSK 3 (Sơ cấp). Ngữ pháp: Cấu trúc chữ 'Ba' (把) và chữ 'Bei' (被), Câu phức đơn giản.",
  zh_level_4: "HSK 4 (Trung cấp). Ngữ pháp: Cấu trúc so sánh, Bổ ngữ kết quả/trạng thái.",
  zh_level_5: "HSK 5 (Trung cấp). Từ vựng: Thành ngữ (Chengyu), Ngôn ngữ văn viết (书面语), Thuật ngữ xã hội & kinh tế.",
  zh_level_6: "HSK 6 (Trung cấp). Từ vựng: Tranh luận học thuật, vấn đề toàn cầu, cảm thụ nghệ thuật. Ngữ pháp phức tạp.",
  zh_level_7: "HSK 7 (Cao cấp). Từ vựng: Nghiên cứu giáo dục, quan hệ quốc tế, đột phá công nghệ. Trôi chảy ở mức chuyên môn.",
  zh_level_8: "HSK 8 (Cao cấp). Từ vựng: Triết học phương Đông, tâm lý học, khoa học vũ trụ, đạo đức y sinh. Tinh thông học thuật.",
  zh_level_9: "HSK 9 (Cao cấp). Từ vựng: 文言文 (Văn ngôn), phê bình kinh tế vĩ mô, tín ngưỡng tôn giáo. Diễn đạt như người bản xứ."
};

/** @type {Record<string, string>} */
export const LEVEL_DICTIONARY = {
  zh_level_1: 'Tiếng Trung HSK 1 (Sơ cấp)', hsk1: 'Tiếng Trung HSK 1 (Sơ cấp)',
  zh_level_2: 'Tiếng Trung HSK 2 (Sơ cấp)', hsk2: 'Tiếng Trung HSK 2 (Sơ cấp)',
  zh_level_3: 'Tiếng Trung HSK 3 (Sơ cấp)', hsk3: 'Tiếng Trung HSK 3 (Sơ cấp)',
  zh_level_4: 'Tiếng Trung HSK 4 (Trung cấp)', hsk4: 'Tiếng Trung HSK 4 (Trung cấp)',
  zh_level_5: 'Tiếng Trung HSK 5 (Trung cấp)', hsk5: 'Tiếng Trung HSK 5 (Trung cấp)',
  zh_level_6: 'Tiếng Trung HSK 6 (Trung cấp)', hsk6: 'Tiếng Trung HSK 6 (Trung cấp)',
  zh_level_7: 'Tiếng Trung HSK 7 (Cao cấp)', hsk7: 'Tiếng Trung HSK 7 (Cao cấp)',
  zh_level_8: 'Tiếng Trung HSK 8 (Cao cấp)', hsk8: 'Tiếng Trung HSK 8 (Cao cấp)',
  zh_level_9: 'Tiếng Trung HSK 9 (Cao cấp)', hsk9: 'Tiếng Trung HSK 9 (Cao cấp)',
  en_level_1: 'Tiếng Anh Pre-A1 (Kiddie)', pre_a1: 'Tiếng Anh Pre-A1 (Kiddie)', kiddie: 'Tiếng Anh Pre-A1 (Kiddie)',
  en_level_2: 'Tiếng Anh A1 (Junior)', a1: 'Tiếng Anh A1 (Junior)', junior: 'Tiếng Anh A1 (Junior)',
  en_level_3: 'Tiếng Anh A1+ (Junior+)', a1p: 'Tiếng Anh A1+ (Junior+)', 'junior+': 'Tiếng Anh A1+ (Junior+)',
  en_level_4: 'Tiếng Anh A2 (Discovery)', a2: 'Tiếng Anh A2 (Discovery)', discovery: 'Tiếng Anh A2 (Discovery)',
  en_level_5: 'Tiếng Anh A2+ (Discovery+)', a2p: 'Tiếng Anh A2+ (Discovery+)', 'discovery+': 'Tiếng Anh A2+ (Discovery+)',
  en_level_6: 'Tiếng Anh B1 (Pre-IELTS)', b1: 'Tiếng Anh B1 (Pre-IELTS)', pre_ielts: 'Tiếng Anh B1 (Pre-IELTS)',
  en_level_7: 'Tiếng Anh B1+ (Breakthrough)', b1p: 'Tiếng Anh B1+ (Breakthrough)', breakthrough: 'Tiếng Anh B1+ (Breakthrough)',
  en_level_8: 'Tiếng Anh B2 (Academic)', b2: 'Tiếng Anh B2 (Academic)', academic: 'Tiếng Anh B2 (Academic)',
  en_level_9: 'Tiếng Anh C1-C2 (Expert)', c1: 'Tiếng Anh C1-C2 (Expert)', c2: 'Tiếng Anh C1-C2 (Expert)', expert: 'Tiếng Anh C1-C2 (Expert)'
};

export const TOPICS = [
  'Self & Body', 'Social Connections', 'Living Spaces', 'The Natural World',
  'Food & Health', 'Daily Life & Leisure', 'School & Career',
  'Travel & Exploration', 'Other'
];

/** @type {Record<string, string>} */
const INTERNAL_CEFR_MAP = {
  en_level_1: 'Pre-A1 (Kiddie / Lớp 1-2)',
  en_level_2: 'A1 (Junior / Lớp 3-4)',
  en_level_3: 'A1+ (Junior+ / Lớp 5)',
  en_level_4: 'A2 (Discovery / Lớp 6-7)',
  en_level_5: 'A2+ (Discovery+ / Lớp 8-9)',
  en_level_6: 'B1 (Pre-IELTS / Lớp 10 - IELTS 4.0)',
  en_level_7: 'B1+ (Breakthrough / Lớp 11-12 - IELTS 5.0)',
  en_level_8: 'B2 (Academic / IELTS 5.5-6.5)',
  en_level_9: 'C1-C2 (Expert / IELTS 7.0+)',
  zh_level_1: 'HSK 1 (Sơ cấp)',
  zh_level_2: 'HSK 2 (Sơ cấp)',
  zh_level_3: 'HSK 3 (Sơ cấp)',
  zh_level_4: 'HSK 4 (Trung cấp)',
  zh_level_5: 'HSK 5 (Trung cấp)',
  zh_level_6: 'HSK 6 (Trung cấp)',
  zh_level_7: 'HSK 7 (Cao cấp)',
  zh_level_8: 'HSK 8 (Cao cấp)',
  zh_level_9: 'HSK 9 (Cao cấp)'
};

// ============================================================================
// 2. CHUẨN HÓA NGÔN NGỮ, GIẢI MÃ CẤP ĐỘ 9 TẦNG & ARRAY ARMOR
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học về `'en' | 'zh'` (Khớp hợp đồng Mapping.md).
 * @param {any} langInput
 * @returns {'en' | 'zh'}
 */
export const normalizeLangCode = (langInput) => {
  if (!langInput) return 'en';
  const str = String(langInput).toLowerCase().trim();
  if (
    str === 'zh' || str === 'cn' || str.startsWith('zh_') || str.startsWith('zh-') ||
    str.includes('chinese') || str.includes('trung') || str.includes('mandarin') || str.includes('hsk')
  ) {
    return 'zh';
  }
  return 'en';
};

/** @param {any} langInput @returns {'English' | 'Chinese'} */
const normalizeTargetLang = (langInput) => (normalizeLangCode(langInput) === 'zh' ? 'Chinese' : 'English');

/** @param {any} levelInput @returns {string[]} */
const flattenLevelTokens = (levelInput) => {
  if (!levelInput) return [];
  const rawArr = Array.isArray(levelInput) ? levelInput : [levelInput];
  /** @type {string[]} */
  const tokens = [];
  rawArr.forEach((item) => {
    if (item === null || item === undefined) return;
    String(item).split(',').forEach((part) => {
      const cleaned = part.trim();
      if (cleaned) tokens.push(cleaned);
    });
  });
  return tokens;
};

/** @param {any} levelInput @param {any} [explicitLang] @returns {'en' | 'zh'} */
const resolveLangFromLevelOrArg = (levelInput, explicitLang) => {
  if (explicitLang !== undefined && explicitLang !== null && String(explicitLang).trim() !== '') {
    return normalizeLangCode(explicitLang);
  }
  const tokens = flattenLevelTokens(levelInput);
  const looksChinese = tokens.some((tok) => {
    const lower = tok.toLowerCase();
    return lower.startsWith('zh') || lower.includes('hsk') || lower.includes('chinese') || lower.includes('trung');
  });
  return looksChinese ? 'zh' : 'en';
};

/**
 * Giải mã chính xác số cấp độ (1..9) không va chạm chuỗi con (`pre_a1` / `a1p` / `a2p` / `b1p`).
 * @param {any} levelToken
 * @returns {number}
 */
const extractNumericLevel = (levelToken) => {
  if (levelToken === null || levelToken === undefined) return 0;
  const str = String(levelToken).toLowerCase().trim();
  if (!str) return 0;

  const levelMatch = str.match(/(?:^|[^a-z0-9])(?:en_|zh_)?level[_\s-]*([1-9])(?:$|[^0-9])/);
  if (levelMatch) return parseInt(levelMatch[1], 10);

  const hskMatch = str.match(/(?:^|[^a-z0-9])hsk[_\s-]*([1-9])(?:$|[^0-9])/);
  if (hskMatch) return parseInt(hskMatch[1], 10);

  if (/(?:^|[^a-z0-9])(?:pre[_\s-]*a1|kiddie|starters)(?:$|[^a-z0-9])/.test(str)) return 1;
  if (/(?:^|[^a-z0-9])(?:a1\+|a1p|junior\+)(?:$|[^a-z0-9])/.test(str)) return 3;
  if (/(?:^|[^a-z0-9])(?:a1|junior)(?:$|[^a-z0-9])/.test(str)) return 2;
  if (/(?:^|[^a-z0-9])(?:a2\+|a2p|discovery\+)(?:$|[^a-z0-9])/.test(str)) return 5;
  if (/(?:^|[^a-z0-9])(?:a2|discovery)(?:$|[^a-z0-9])/.test(str)) return 4;
  if (/(?:^|[^a-z0-9])(?:b1\+|b1p|breakthrough)(?:$|[^a-z0-9])/.test(str)) return 7;
  if (/(?:^|[^a-z0-9])(?:b1|pre[_\s-]*ielts)(?:$|[^a-z0-9])/.test(str)) return 6;
  if (/(?:^|[^a-z0-9])(?:b2|academic)(?:$|[^a-z0-9])/.test(str)) return 8;
  if (/(?:^|[^a-z0-9])(?:c1|c2|expert)(?:$|[^a-z0-9])/.test(str)) return 9;

  const pureDigit = str.match(/^([1-9])$/);
  return pureDigit ? parseInt(pureDigit[1], 10) : 0;
};

/** Ánh xạ số cấp độ Tiếng Trung (1..9) sang 5 Hồ bơi HSK 3.0. @param {number} n */
const mapZhLevelToPool = (n) => (n <= 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : n <= 7 ? 4 : 5);

/** Ánh xạ số cấp độ Tiếng Anh (1..9) sang 6 Hồ bơi CEFR (tách riêng `en_level_4 = A2`). @param {number} n */
const mapEnLevelToPool = (n) => (n <= 1 ? 1 : n <= 3 ? 2 : n === 4 ? 3 : n === 5 ? 4 : n <= 7 ? 5 : 6);

/** @param {any} topicInput @returns {string} */
const normalizeTopicForPrompt = (topicInput) => {
  if (!topicInput) return '';
  const list = Array.isArray(topicInput) ? topicInput : [topicInput];
  const valid = list
    .map((item) => (item === null || item === undefined ? '' : String(item).trim()))
    .filter((item) => Boolean(item) && !['ANY', 'ALL'].includes(item.toUpperCase()));
  return [...new Set(valid)].join(', ');
};

// ============================================================================
// 3. HỆ THỐNG ĐỘNG CƠ SƯ PHẠM VI PHÂN (`IoeDataEngine` / `PedagogyEngine`)
// ============================================================================

export const IoeDataEngine = {
  QUESTION_TYPES,
  LEVEL_STRUCTURES,
  GRADE_CONTEXTS,
  LEVEL_DICTIONARY,
  TOPICS,
  MICRO_PROMPTS,
  normalizeLangCode,
  _getLevelWeight,
  _getGrammarTopicWeight,
  getGrammarTopics,
  _getGrammarGroup,

  /**
   * Ma trận định tuyến sư phạm đa cấp độ (tách riêng hồ bơi `en_level_4 = A2` khỏi A2+/B1).
   * @param {any} mappedKeys
   * @param {any} [lang]
   * @param {string} [_dataMode]
   * @returns {{ example: string, definition: string }}
   */
  getPedagogyMatrixRule: function (mappedKeys, lang, _dataMode) {
    const rules = {
      example: 'Tự nhiên, chuẩn ngữ pháp, có ngữ cảnh thực tế rõ ràng.',
      definition: 'Bản dịch Tiếng Việt trực tiếp, chuẩn xác.'
    };

    const tokens = flattenLevelTokens(mappedKeys);
    if (tokens.length === 0) {
      rules.example += ' Tránh sinh câu cụt lủn, vô hồn.';
      rules.definition += ' TUYỆT ĐỐI KHÔNG giải nghĩa kiểu từ điển bách khoa.';
      return rules;
    }

    const langCode = resolveLangFromLevelOrArg(tokens, lang);
    /** @type {Set<number>} */
    const activePools = new Set();
    tokens.forEach((tok) => {
      const num = extractNumericLevel(tok);
      if (num > 0) {
        activePools.add(langCode === 'zh' ? mapZhLevelToPool(num) : mapEnLevelToPool(num));
      }
    });
    if (activePools.size === 0) activePools.add(1);
    const minPool = Math.min(...activePools);
    const maxPool = Math.max(...activePools);

    if (langCode === 'zh') {
      const lengths = [
        'cực kỳ ngắn gọn (4-7 chữ)', 'ngắn gọn, tự nhiên', 'vừa phải, có chuyển ý',
        'câu phức đa tầng', 'câu văn ngôn/chuyên sâu'
      ];
      const lengthDesc =
        minPool === maxPool
          ? lengths[minPool - 1]
          : `linh hoạt, đa dạng từ ${lengths[minPool - 1]} đến ${lengths[maxPool - 1]}`;
      const zhContexts = [
        'miêu tả nhân vật, đồ vật, phương hướng cơ bản',
        'các hoạt động hàng ngày, sở thích, mua sắm',
        'lập luận quan điểm cá nhân, môi trường làm việc',
        'tranh luận, tin tức xã hội, hiện tượng văn hóa',
        'triết học phương Đông, kinh tế vĩ mô, ngoại giao, y sinh'
      ];
      const zhGrammars = [
        'câu chữ 是 (Shi), câu chữ 有 (You), đại từ cơ bản và số đếm',
        'trợ từ động thái (了/着/过), cấu trúc chữ 把 (Ba) và 被 (Bei) cơ bản, lượng từ phong phú, câu hỏi 吗/呢, câu ghép đơn giản',
        'bổ ngữ trạng thái, bổ ngữ kết quả phức tạp, cấu trúc so sánh (比...更...), một vài Thành ngữ (成语) phổ biến',
        'câu phức đa tầng, cặp liên từ logic phức tạp (Dù... vẫn..., Hễ... là...), từ vựng cận nghĩa tinh tế',
        'Thành ngữ sâu sắc, Tục ngữ, cấu trúc câu mang âm hưởng Văn ngôn (文言文)'
      ];
      const contexts = [...activePools].sort((a, b) => a - b).map((p) => zhContexts[p - 1]);
      const grammars = [...activePools].sort((a, b) => a - b).map((p) => zhGrammars[p - 1]);

      rules.example = `ĐỊNH HƯỚNG SƯ PHẠM ĐA CẤP ĐỘ: BẮT BUỘC độ dài ${lengthDesc}. Ngữ cảnh trải rộng từ: [${contexts.join('; ')}]. Ngữ pháp tổng hợp, linh hoạt sử dụng: [${grammars.join('; ')}].`;
      rules.definition =
        maxPool >= 4
          ? 'Dịch chuẩn xác theo ngữ cảnh học thuật hoặc chuyên ngành. Có thể dùng từ Hán Việt/từ vựng cấp cao trong tiếng Việt.'
          : 'Dịch nghĩa đen, hoặc dịch chính xác sắc thái đời sống/công sở.';
    } else {
      // 6 Hồ bơi CEFR Tiếng Anh: tách rõ Pool 3 (`en_level_4 = A2`) khỏi Pool 4 (`en_level_5 = A2+`) & Pool 5 (`B1/B1+`)
      const minLens = [3, 5, 7, 8, 11, 15];
      const maxLens = [5, 8, 11, 13, 16, 25];
      const lengthDesc =
        minPool === maxPool
          ? `${minLens[minPool - 1]}-${maxLens[maxPool - 1]} từ`
          : `linh hoạt, đa dạng từ ${minLens[minPool - 1]} đến ${maxLens[maxPool - 1]} từ`;
      const enContexts = [
        'miêu tả đồ vật xung quanh, màu sắc, con vật, số đếm, gia đình',
        'hoạt động hằng ngày, sở thích, trường học cơ bản',
        'đời sống học đường, gia đình, du lịch gần, trải nghiệm ngắn mức A2 (Lớp 6-7)',
        'kể chuyện trải nghiệm cá nhân, kế hoạch, nêu lý do mức A2+ (Lớp 8-9)',
        'trình bày quan điểm cá nhân, cảm xúc trừu tượng, công sở, xã hội mức B1/B1+',
        'luận văn, báo chí, các vấn đề toàn cầu, triết học, kinh tế vĩ mô mức B2/C1-C2'
      ];
      const enGrammars = [
        'To-Be, Have/Has, Hiện tại đơn, giới từ vị trí cơ bản (in/on/under), câu hỏi Yes/No ngắn (KHÔNG cụm động từ/thành ngữ)',
        'câu đơn/ghép cơ bản (And/But), Hiện tại đơn/tiếp diễn, Quá khứ đơn cơ bản, trạng từ tần suất, tính từ sở hữu',
        'Quá khứ đơn, So sánh hơn, Giới từ thời gian/nơi chốn thông dụng, Trạng từ tần suất/thể cách, be going to, should/must cơ bản (CẤM Hiện tại hoàn thành, CẤM Điều kiện loại 1/2, CẤM Idioms/Phrasal Verbs khó)',
        'Quá khứ tiếp diễn, So sánh nhất, Tương lai đơn (will), Liên từ cơ bản (because/although/when/while), Have to/Mustn\'t',
        'Hiện tại hoàn thành, Câu điều kiện loại 1 & 2, Câu bị động, V-ing/To-V, Mệnh đề quan hệ cơ bản, Câu tường thuật',
        'văn phong học thuật, Đảo ngữ, Câu điều kiện hỗn hợp, Rút gọn mệnh đề phân từ, Câu bị động khách quan, Collocations nâng cao & Idioms'
      ];
      const contexts = [...activePools].sort((a, b) => a - b).map((p) => enContexts[p - 1]);
      const grammars = [...activePools].sort((a, b) => a - b).map((p) => enGrammars[p - 1]);

      rules.example = `ĐỊNH HƯỚNG SƯ PHẠM ĐA CẤP ĐỘ: BẮT BUỘC độ dài ${lengthDesc}. Ngữ cảnh trải rộng từ: [${contexts.join('; ')}]. Ngữ pháp tổng hợp, linh hoạt sử dụng các cấu trúc: [${grammars.join('; ')}].`;
      rules.definition =
        maxPool >= 5
          ? 'Dịch chuẩn xác theo ngữ cảnh học thuật hoặc chuyên ngành. Có thể dùng từ Hán Việt/từ vựng cấp cao trong tiếng Việt.'
          : 'Dịch nghĩa đen, cơ bản nhất hoặc dịch sắc thái đời sống.';
    }

    rules.definition +=
      " TUYỆT ĐỐI KHÔNG giải nghĩa kiểu từ điển bách khoa (VD: dịch 'Ngày', KHÔNG dịch 'Khoảng thời gian 24h'). Ưu tiên 1-3 từ (trừ thành ngữ).";
    return rules;
  },

  /**
   * Lấy ràng buộc cấp độ đầy đủ (Ngữ cảnh + Ma trận sư phạm).
   * @param {any} levelInput
   * @param {any} [lang='en']
   * @returns {{ contextText: string, example: string, definition: string }}
   */
  getLevelConstraint: function (levelInput, lang = 'en') {
    const tokens = flattenLevelTokens(levelInput);
    const langCode = resolveLangFromLevelOrArg(tokens, lang);
    const contexts = [
      ...new Set(
        tokens
          .map((lvl) => {
            if (GRADE_CONTEXTS[lvl]) return GRADE_CONTEXTS[lvl];
            const canonical = this._getHighestLevelKey(lvl, langCode);
            return GRADE_CONTEXTS[canonical] || '';
          })
          .filter(Boolean)
      )
    ];
    return { contextText: contexts.join(' | '), ...this.getPedagogyMatrixRule(tokens, langCode) };
  },

  /**
   * Trích xuất khóa cấp độ chuẩn cao nhất trong 9 mốc (`en_level_1..9` / `zh_level_1..9`).
   * @param {any} mappedKey
   * @param {any} [targetLang]
   * @returns {string}
   */
  _getHighestLevelKey: function (mappedKey, targetLang) {
    const tokens = flattenLevelTokens(mappedKey);
    if (tokens.length === 0) return '';
    const langCode = resolveLangFromLevelOrArg(tokens, targetLang);
    let maxNum = 0;
    tokens.forEach((tok) => {
      const n = extractNumericLevel(tok);
      if (n > maxNum) maxNum = n;
    });
    return `${langCode}_level_${maxNum >= 1 && maxNum <= 9 ? maxNum : 1}`;
  },

  /** @param {any} lang @returns {string} */
  getMicroTierGrammarRule: function (lang) {
    const normLang = normalizeTargetLang(lang);
    let rule = `- Chỉ phân loại theo đúng ngữ pháp ngôn ngữ gốc, tuyệt đối không vay mượn ngữ pháp bản dịch Tiếng Việt. Từ loại (Part of Speech): Bản chất từ vựng trong từ điển là loại từ nào? (Danh từ, Động từ, Đại từ...)\n`;
    if (normLang === 'Chinese') {
      rule += `- Lỗi Kế Thừa (Inheritance Fallacy): TUYỆT ĐỐI KHÔNG lấy từ loại của chữ cái đầu tiên để gán mác cho toàn bộ từ (VD: CẤM gán mác "Phó từ" cho '还有', '就是' chỉ vì chứa '还', '就'). Các từ kết nối này BẮT BUỘC phân loại là "Liên từ" hoặc "Cụm động từ".\n`;
      rule += `- Chống bẫy ngữ nghĩa: NGỮ NGHĨA CỦA TỪ KHÔNG THỂ DÙNG ĐỂ PHÂN LOẠI NGỮ PHÁP (VD: "动作", "sự lựa chọn", "niềm vui" là Danh từ, không suy diễn sang Động từ/Tính từ).\n`;
      rule += `- Không nhầm lẫn 'Từ độc lập' và 'Hình vị' (VD: '能' là trợ động từ, không gán mác danh từ vì có trong '能力').\n`;
    }
    return rule;
  },

  /** @param {any} targetLang @param {string} dataMode @param {any} mappedKey @param {any} [_topic] @returns {string} */
  getMicroTierDistortionRule: function (targetLang, dataMode, mappedKey, _topic) {
    const normLang = normalizeTargetLang(targetLang);
    const key = this._getHighestLevelKey(mappedKey, normLang);
    const antiLen =
      'TỐI QUAN TRỌNG: BẠN PHẢI VIẾT LẠI CHÍNH XÁC CÂU VĂN NGỮ CẢNH ĐÓ. KHÔNG ĐƯỢC tự bịa câu mới hoặc đổi độ dài câu. CHỈ ĐƯỢC PHÉP thay đổi ĐÚNG MỘT TỪ để biến nó thành câu sai. ';

    if (normLang === 'English' && dataMode === 'vocab') {
      if (key === 'en_level_1') return 'Các đáp án bẫy PHẢI LÀ từ đơn đúng CHỦ ĐỀ. Tạo ĐÚNG MỘT lỗi chính tả cơ bản (thiếu 1 chữ cái hoặc dư 1 nguyên âm). KHÔNG viết câu.';
      if (['en_level_2', 'en_level_3'].includes(key)) return "Các đáp án bẫy PHẢI LÀ từ đơn đúng CHỦ ĐỀ. Tạo ĐÚNG MỘT lỗi hình thái cơ bản (sai số nhiều 's/es', đổi chỗ nguyên âm cơ bản). KHÔNG viết câu.";
      if (key === 'en_level_4') return "Các đáp án bẫy PHẢI LÀ từ đơn trình độ A2 (Lớp 6-7) đúng CHỦ ĐỀ. Tạo ĐÚNG MỘT lỗi chính tả/hình thái A2 quen thuộc (sai đuôi '-ed'/'-er' hoặc thiếu phụ âm đôi cơ bản). KHÔNG viết câu.";
      if (['en_level_5', 'en_level_6'].includes(key)) return "Các đáp án bẫy PHẢI LÀ từ đơn A2+/B1 đúng CHỦ ĐỀ. Tạo ĐÚNG MỘT lỗi cấu tạo từ hoặc chính tả phổ biến ('ie'/'ei', dùng sai từ loại). KHÔNG viết câu.";
      if (['en_level_7', 'en_level_8'].includes(key)) return "Các đáp án bẫy PHẢI LÀ từ đơn đúng CHỦ ĐỀ. Tạo ĐÚNG MỘT lỗi hình thái nâng cao (sai tiền tố/hậu tố '-tion'/'-sion', 'un-'/'in-'). KHÔNG viết câu.";
      return "Các đáp án bẫy PHẢI LÀ từ đơn học thuật đúng CHỦ ĐỀ (cấu tạo từ học thuật sai hoặc 'False friends'). KHÔNG viết câu.";
    }
    if (normLang === 'English' && dataMode === 'sentence') {
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) return antiLen + 'Tạo ĐÚNG MỘT lỗi ngữ pháp sơ cấp: CHỈ LÀ sai số ít/số nhiều (s/es) hoặc mạo từ cơ bản (a/an/the).';
      if (key === 'en_level_4') return antiLen + "Tạo ĐÚNG MỘT lỗi ngữ pháp A2 (Lớp 6-7): CHỈ LÀ sai thì Quá khứ đơn, sai So sánh hơn, sai giới từ phổ thông (in/on/at) hoặc nhầm Tính từ/Trạng từ cơ bản ('quick' vs 'quickly').";
      if (['en_level_5', 'en_level_6'].includes(key)) return antiLen + "Tạo ĐÚNG MỘT lỗi ngữ pháp A2+/B1: sai giới từ, sai từ loại ('careful' vs 'carefully'), sai Hiện tại hoàn thành hoặc liên từ cơ bản.";
      return antiLen + "Tạo ĐÚNG MỘT lỗi học thuật nâng cao: sai câu bị động, rút gọn mệnh đề quan hệ hoặc liên từ logic ('although' vs 'because').";
    }
    if (normLang === 'Chinese' && dataMode === 'vocab') {
      if (['zh_level_1', 'zh_level_2'].includes(key)) return 'Từ đơn (1-2 chữ Hán) đúng CHỦ ĐỀ. Thay ĐÚNG MỘT chữ bằng Đồng âm (同音字) hoặc Hình cận tự (形近字) cơ bản. KHÔNG viết câu.';
      if (['zh_level_3', 'zh_level_4'].includes(key)) return 'Từ đơn (2-3 chữ Hán) đúng CHỦ ĐỀ. Thay 1 chữ bằng Đồng âm hoặc dùng Cận nghĩa từ (近义词) sai ngữ cảnh. KHÔNG viết câu.';
      if (['zh_level_5', 'zh_level_6'].includes(key)) return 'Từ đơn (2-4 chữ Hán) đúng CHỦ ĐỀ. Tập trung ngôn ngữ văn viết (书面语) hoặc nhầm Cận nghĩa từ (近义词辨析). KHÔNG viết câu.';
      return 'Từ đơn đúng CHỦ ĐỀ. Tập trung Thành ngữ 4 chữ (成语) hoặc thuật ngữ học thuật, thay 1 chữ tạo lỗi tinh vi. KHÔNG viết câu.';
    }
    if (normLang === 'Chinese' && dataMode === 'sentence') {
      if (['zh_level_1', 'zh_level_2'].includes(key)) return antiLen + 'Tạo ĐÚNG MỘT lỗi cơ bản: sai lượng từ (量词) hoặc đại từ cơ bản.';
      if (['zh_level_3', 'zh_level_4'].includes(key)) return antiLen + 'Tạo ĐÚNG MỘT lỗi cấu trúc: thiếu trợ từ kết cấu (的/得/地) hoặc sai trật tự thời gian/nơi chốn.';
      if (['zh_level_5', 'zh_level_6'].includes(key)) return antiLen + 'Tạo ĐÚNG MỘT lỗi ngữ pháp: sai bổ ngữ phức tạp (kết quả/trạng thái) hoặc dùng sai Cận nghĩa từ.';
      return antiLen + 'Tạo ĐÚNG MỘT lỗi logic/ngữ nghĩa bậc cao: dùng sai Thành ngữ (成语) hoặc tạo nghịch lý logic tinh vi.';
    }
    return '';
  },

  /** @param {any} targetLang @param {string} dataMode @param {any} mappedKey @param {any} [_topic] @returns {string} */
  getMicroTierOptionsRule: function (targetLang, dataMode, mappedKey, _topic) {
    const normLang = normalizeTargetLang(targetLang);
    const key = this._getHighestLevelKey(mappedKey, normLang);
    const antiFrag =
      'QUY TẮC ĐỊNH DẠNG TỐI QUAN TRỌNG: BẠN PHẢI TRẢ VỀ CÁC CÂU VĂN HOÀN CHỈNH. KHÔNG trả về mảnh vụn/từ đơn. Các đáp án nhiễu PHẢI có độ dài và cấu trúc tổng thể GIỐNG HỆT câu gốc. ';

    if (normLang === 'English' && dataMode === 'vocab') {
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) return '3 đáp án nhiễu PHẢI LÀ các từ hoàn toàn khác biệt về nghĩa và cách viết để học sinh sơ cấp dễ phân biệt.';
      if (key === 'en_level_4') return '3 đáp án nhiễu PHẢI cùng từ loại, giữ đúng từ vựng quen thuộc mức A2 (Lớp 6-7) và khác nghĩa rõ ràng (không dùng từ B1-B2 hay bẫy đồng nghĩa tinh vi).';
      if (['en_level_5', 'en_level_6'].includes(key)) return '3 đáp án nhiễu PHẢI cùng từ loại và có chút liên quan đến chủ đề mức A2+/B1 nhằm tạo độ nhiễu vừa phải.';
      return '3 đáp án nhiễu PHẢI LÀ False Friends, cùng tiền/hậu tố hoặc từ gần nghĩa tinh vi nhưng sai ngữ cảnh học thuật.';
    }
    if (normLang === 'English' && dataMode === 'sentence') {
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) return antiFrag + '3 đáp án nhiễu PHẢI chứa lỗi ngữ pháp sơ cấp rõ ràng (sai thì cơ bản, thiếu chủ ngữ).';
      if (key === 'en_level_4') return antiFrag + '3 đáp án nhiễu PHẢI chứa lỗi ngữ pháp mức A2 (Lớp 6-7) rõ ràng (sai Quá khứ đơn, sai So sánh hơn, sai giới từ phổ thông).';
      if (['en_level_5', 'en_level_6'].includes(key)) return antiFrag + '3 đáp án nhiễu PHẢI chứa lỗi A2+/B1 (sai giới từ, nhầm so sánh hơn/nhất, sai liên từ hoặc thì hoàn thành).';
      return antiFrag + '3 đáp án nhiễu trông chuẩn ngữ pháp nhưng chứa khiếm khuyết ngữ nghĩa bậc cao (đại từ quan hệ, collocation trang trọng, đảo ngữ).';
    }
    if (normLang === 'Chinese' && dataMode === 'vocab') {
      if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) return '3 đáp án nhiễu PHẢI LÀ chữ Hán khác hẳn hình dáng hoặc từ trái nghĩa cơ bản (tránh đồng âm phức tạp).';
      if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) return '3 đáp án nhiễu PHẢI LÀ Cận nghĩa từ (近义词) hoặc chữ cùng bộ thủ (同部首字).';
      return '3 đáp án nhiễu PHẢI LÀ từ văn viết trang trọng (书面语) hoặc Thành ngữ (成语) giống nhau chỉ khác 1 chữ.';
    }
    if (normLang === 'Chinese' && dataMode === 'sentence') {
      if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) return antiFrag + '3 đáp án nhiễu PHẢI có lỗi trật tự từ rõ rệt hoặc sai lượng từ hoàn toàn.';
      if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) return antiFrag + "3 đáp án nhiễu PHẢI có lỗi ngữ pháp tinh vi (sai 了/着/过, hoặc sai cấu trúc 把/被).";
      return antiFrag + '3 đáp án nhiễu đúng cấu trúc nhưng sai ngữ nghĩa (dùng Thành ngữ sai ngữ cảnh).';
    }
    return '';
  },

  /** @param {any} targetLang @param {string} dataMode @param {any} mappedKey @param {any} [_topic] @returns {string} */
  getMicroTierNoiseRule: function (targetLang, dataMode, mappedKey, _topic) {
    const normLang = normalizeTargetLang(targetLang);
    const key = this._getHighestLevelKey(mappedKey, normLang);

    if (normLang === 'English') {
      if (dataMode === 'vocab') return 'Tạo chính xác 2 đến 4 chữ cái thường (a-z) làm bẫy chính tả. KHÔNG tạo từ hoàn chỉnh.';
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) return 'Tạo từ bẫy là mạo từ cơ bản (a, an, the) hoặc giới từ đơn giản (in, on) xung đột với câu gốc.';
      if (key === 'en_level_4') return 'Tạo từ bẫy mức A2 (Lớp 6-7): dạng chia sai cơ bản của động từ quá khứ/hiện tại hoặc giới từ phổ thông (in/on/at/for) không hợp ngữ cảnh.';
      if (['en_level_5', 'en_level_6'].includes(key)) return "Tạo từ bẫy mức A2+/B1: dạng sai của động từ chính ('playing' vs 'played') hoặc liên từ đơn giản gây hiểu lầm (but, so).";
      return 'Tạo từ bẫy học thuật (nevertheless, thereby) hoặc đại từ quan hệ dễ nhầm (which vs where) KHÔNG khớp ngữ pháp ở bất kỳ vị trí nào.';
    }
    if (dataMode === 'vocab') return 'Tạo chính xác 1 đến 2 chữ Hán đơn có hình gần giống (形近字) hoặc đồng âm (同音字). KHÔNG tạo từ ghép.';
    if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) return 'Tạo chữ Hán bẫy là trợ từ kết cấu cơ bản (的, 得, 地) hoặc lượng từ phổ biến (个, 本) không thuộc câu.';
    if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) return 'Tạo chữ Hán bẫy là trợ từ động thái (了, 着, 过) hoặc giới từ dễ nhầm (把, 被, 对).';
    return 'Tạo chữ Hán bẫy là liên từ trang trọng (尽管, 既然) hoặc hư từ văn ngôn (之, 乎, 者, 也).';
  },

  /** @param {any} targetLang @param {string} _dataMode @param {any} mappedKey @param {any} [_topic] @returns {string} */
  getMicroTierClozeRule: function (targetLang, _dataMode, mappedKey, _topic) {
    const normLang = normalizeTargetLang(targetLang);
    const key = this._getHighestLevelKey(mappedKey, normLang);

    if (normLang === 'English') {
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) {
        return "Chọn một Danh từ cơ bản, Động từ hành động đơn giản hoặc Giới từ vị trí (in/on/under) để thay thế bằng '[__________]'. Phải dễ đoán với học sinh Tiểu học (CẤM Idioms/Phrasal Verbs khó).";
      }
      if (key === 'en_level_4') {
        return "Chọn một từ đúng trình độ A2 (Lớp 6-7): động từ Quá khứ đơn, So sánh hơn, Giới từ phổ thông (in/on/at/for/with), Trạng từ quen thuộc hoặc Tính từ đời sống để thay bằng '[__________]'. TUYỆT ĐỐI CẤM từ B1-B2, Idioms hay bẫy chuỗi 4 Phrasal Verbs cùng gốc.";
      }
      if (['en_level_5', 'en_level_6'].includes(key)) {
        return "Chọn một Giới từ, Liên từ cơ bản, Động từ khuyết thiếu, Hiện tại hoàn thành hoặc Cụm từ thông dụng mức A2+/B1 để thay bằng '[__________]'.";
      }
      return "Chọn một Liên từ phức tạp, Collocation học thuật hoặc Phrasal Verb nâng cao mức B1+/B2/C1 để thay bằng '[__________]'.";
    }
    if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) return "Chọn một Danh từ chính, Động từ hành động hoặc Lượng từ cơ bản để thay bằng '[__________]'.";
    if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) return "Chọn một Lượng từ cụ thể (量词), Bổ ngữ Kết quả/Xu hướng (结果/趋向补语) hoặc liên từ HSK 4-6 để thay bằng '[__________]'.";
    return "Chọn một chữ Hán trọng tâm trong Thành ngữ (成语), liên từ trang trọng hoặc động từ trừu tượng để thay bằng '[__________]'.";
  },

  /** @param {any} targetLang @param {string} dataMode @param {any} mappedKey @param {any} [_topic] @returns {string} */
  getMicroTierOddRule: function (targetLang, dataMode, mappedKey, _topic) {
    const normLang = normalizeTargetLang(targetLang);
    const key = this._getHighestLevelKey(mappedKey, normLang);
    let oddRule = '';

    if (dataMode === 'sentence') {
      if (normLang === 'English') {
        if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) oddRule = '4 câu hoàn chỉnh: 3 câu chung thì cơ bản (Hiện tại đơn) hoặc chung chủ đề, 1 câu khác thì hoặc nghĩa trái ngược.';
        else if (key === 'en_level_4') oddRule = '4 câu hoàn chỉnh trình độ A2 (Lớp 6-7): 3 câu chung cấu trúc A2 (VD: Quá khứ đơn hoặc So sánh hơn), 1 câu khác biệt rõ ràng.';
        else if (['en_level_5', 'en_level_6'].includes(key)) oddRule = '4 câu hoàn chỉnh trình độ A2+/B1: 3 câu chung cấu trúc (VD: Câu điều kiện loại 1 hoặc Tương lai đơn/Hiện tại hoàn thành), 1 câu khác biệt.';
        else oddRule = '4 câu hoàn chỉnh học thuật: 3 câu chung sắc thái, từ nối liên kết hoặc đảo ngữ nâng cao, 1 câu khác biệt.';
      } else {
        if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) oddRule = "4 câu hoàn chỉnh: 3 câu chung mẫu câu cơ bản (câu chữ 'Shi') hoặc chủ đề, 1 câu khác biệt.";
        else if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) oddRule = "4 câu hoàn chỉnh: 3 câu chung cấu trúc (chữ 'Ba' 把 / 'Bei' 被 hoặc bổ ngữ), 1 câu khác biệt.";
        else oddRule = '4 câu hoàn chỉnh: 3 câu chung biện pháp tu từ trang trọng hoặc diễn đạt văn ngôn, 1 câu khác biệt.';
      }
    } else if (normLang === 'English') {
      if (['en_level_1', 'en_level_2', 'en_level_3'].includes(key)) oddRule = 'Phân loại theo Ngữ nghĩa đơn giản (3 trái cây vs 1 con vật, 3 màu sắc vs 1 phương tiện).';
      else if (key === 'en_level_4') oddRule = 'Phân loại mức A2 (Lớp 6-7) theo Chủ đề đời sống rõ ràng hoặc Từ loại cơ bản (3 danh từ vs 1 động từ, 3 tính từ vs 1 danh từ).';
      else if (['en_level_5', 'en_level_6'].includes(key)) oddRule = "Phân loại mức A2+/B1 theo Từ loại hoặc Đuôi từ (3 từ đuôi '-tion' vs 1 từ đuôi '-ment').";
      else oddRule = 'Phân loại theo Sắc thái nghĩa học thuật tinh vi (3 từ tích cực vs 1 tiêu cực) hoặc trường ngữ nghĩa trừu tượng.';
    } else {
      if (['zh_level_1', 'zh_level_2', 'zh_level_3'].includes(key)) oddRule = 'Phân loại theo Ngữ nghĩa đơn giản (3 món ăn vs 1 món quần áo).';
      else if (['zh_level_4', 'zh_level_5', 'zh_level_6'].includes(key)) oddRule = 'Phân loại theo Bộ thủ chữ Hán (3 chữ bộ Thủy 氵 vs 1 chữ bộ Hỏa 火) hoặc Từ loại rõ ràng.';
      else oddRule = 'Phân loại theo Cấu trúc Thành ngữ (Chengyu) hoặc sắc thái cảm xúc (褒义词 vs 贬义词).';
    }

    return (
      oddRule +
      "\n[CRITICAL FEW-SHOT EXAMPLES]\nBẮT BUỘC tuân thủ ví dụ JSON sau (trường explanation PHẢI BẰNG TIẾNG VIỆT 100%):\nEnglish: words: ['apple', 'banana', 'orange', 'cat'], oddWord: 'cat', explanation: 'Cat là động vật (con mèo), các từ còn lại đều là trái cây.'\nChinese: words: ['苹果', '香蕉', '橘子', '猫'], oddWord: '猫', explanation: '猫 (con mèo) là động vật, các từ còn lại đều là trái cây.'"
    );
  },

  /** @param {any} mappedKey @param {any} [targetLang] @returns {string} */
  getMicroTierVocabTypeRule: function (mappedKey, targetLang) {
    const key = this._getHighestLevelKey(mappedKey, targetLang);
    if (['en_level_1', 'en_level_2', 'zh_level_1', 'zh_level_2'].includes(key)) {
      return "QUY TẮC CẤP ĐỘ QUAN TRỌNG (Level 1-2): Từ vựng PHẢI LÀ TỪ ĐƠN CƠ BẢN (VD: 'apple', 'run', 'happy', '猫', '水'). KHÔNG dùng cụm từ dài.";
    }
    if (['en_level_3', 'en_level_4', 'zh_level_3', 'zh_level_4'].includes(key)) {
      return "QUY TẮC CẤP ĐỘ QUAN TRỌNG (Level 3-4 / A1+-A2): Từ vựng là TỪ ĐƠN QUEN THUỘC hoặc CỤM 2 TỪ/CHỮ RẤT CƠ BẢN (VD: 'ice cream', 'good at', 'wake up', '看书'). CẤM dùng Phrasal Verbs khó hoặc Idioms.";
    }
    if (['en_level_5', 'en_level_6', 'zh_level_5', 'zh_level_6'].includes(key)) {
      return "QUY TẮC CẤP ĐỘ QUAN TRỌNG (Level 5-6 / A2+-B1): Từ vựng có thể là CỤM ĐỘNG TỪ hoặc CỤM TỪ CỐ ĐỊNH PHỔ BIẾN (2-3 từ, VD: 'give up', 'make a decision', '取得进步').";
    }
    if (['en_level_7', 'en_level_8', 'zh_level_7', 'zh_level_8'].includes(key)) {
      return "QUY TẮC CẤP ĐỘ QUAN TRỌNG (Level 7-8): Từ vựng là THUẬT NGỮ HỌC THUẬT, CỤM TỪ TRANG TRỌNG hoặc CỤM ĐỘNG TỪ NÂNG CAO (VD: 'mitigate the impact', 'take into consideration', '可持续发展').";
    }
    if (['en_level_9', 'zh_level_9'].includes(key)) {
      return "QUY TẮC CẤP ĐỘ QUAN TRỌNG (Level 9): Từ vựng là THÀNH NGỮ, DIỄN ĐẠT VĂN CHƯƠNG hoặc CỤM TỪ TINH VI (tối đa 4 từ, VD: 'a blessing in disguise', '莫名其妙').";
    }
    return 'QUY TẮC CẤP ĐỘ QUAN TRỌNG: Mục từ vựng phải phù hợp với cấp độ (từ đơn hoặc cụm ngắn tối đa 4 từ).';
  },

  /** @param {any} mappedKey @param {any} [targetLang] @returns {string} */
  getMicroTierListeningRule: function (mappedKey, targetLang) {
    const key = this._getHighestLevelKey(mappedKey, targetLang);
    if (['en_level_1', 'zh_level_1'].includes(key)) {
      return "QUY TẮC KỊCH BẢN QUAN TRỌNG: 'audioScript' CỰC KỲ ĐƠN GIẢN (1-2 câu ngắn, không câu ghép, chỉ từ vựng màu sắc/số đếm/động vật cơ bản).";
    }
    if (['en_level_2', 'en_level_3', 'zh_level_2', 'zh_level_3'].includes(key)) {
      return "QUY TẮC KỊCH BẢN QUAN TRỌNG: 'audioScript' gồm 2-3 câu đơn giản (động từ hành động & tính từ cơ bản, không ngữ pháp phức tạp).";
    }
    if (key === 'en_level_4') {
      return "QUY TẮC KỊCH BẢN QUAN TRỌNG (A2 / Lớp 6-7): 'audioScript' gồm 3-4 câu ngắn tự nhiên bằng thì Hiện tại/Quá khứ đơn và từ vựng đời sống quen thuộc (cấm từ B1-B2).";
    }
    if (['en_level_5', 'zh_level_4', 'zh_level_5'].includes(key)) {
      return "QUY TẮC KỊCH BẢN QUAN TRỌNG: 'audioScript' gồm 3-4 câu hội thoại ngắn hoặc độc thoại trình độ A2+/HSK 4-5.";
    }
    if (['en_level_6', 'en_level_7', 'zh_level_6', 'zh_level_7'].includes(key)) {
      return "QUY TẮC KỊCH BẢN QUAN TRỌNG: 'audioScript' là đoạn văn gắn kết hoặc hội thoại ngắn có thông tin gây nhiễu phụ để kiểm tra nghe hiểu.";
    }
    return "QUY TẮC KỊCH BẢN QUAN TRỌNG: 'audioScript' là đoạn độc thoại học thuật nâng cao hoặc bản tin (50-80 từ hoặc 80-130 chữ Hán).";
  },

  /** @param {any} mappedKey @param {any} [targetLang] @returns {string} */
  getMicroTierReadingRule: function (mappedKey, targetLang) {
    const key = this._getHighestLevelKey(mappedKey, targetLang);
    if (['en_level_1', 'zh_level_1'].includes(key)) {
      return "QUY TẮC BÀI ĐỌC QUAN TRỌNG (LEVEL 1): 'passage' CỰC NGẮN 3-4 câu đơn giản (20-30 từ hoặc 30-50 chữ Hán), không câu ghép. BẮT BUỘC TẠO ĐÚNG 5 CÂU HỎI đơn giản.";
    }
    if (['en_level_2', 'en_level_3', 'zh_level_2', 'zh_level_3'].includes(key)) {
      return "QUY TẮC BÀI ĐỌC QUAN TRỌNG (LEVEL 2-3): 'passage' NGẮN 5-7 câu (40-70 từ hoặc 60-110 chữ Hán) về thói quen hằng ngày. BẮT BUỘC TẠO ĐÚNG 5 CÂU HỎI (MCQ + TFNG).";
    }
    if (['en_level_4', 'en_level_5', 'zh_level_4', 'zh_level_5'].includes(key)) {
      return "QUY TẮC BÀI ĐỌC QUAN TRỌNG (LEVEL 4-5): 'passage' độ dài vừa phải (80-120 từ hoặc 120-200 chữ Hán), từ vựng đúng chuẩn A2/A2+ (hoặc HSK 4-5). BẮT BUỘC TẠO ĐÚNG 5 CÂU HỎI.";
    }
    return "QUY TẮC BÀI ĐỌC QUAN TRỌNG (LEVEL 6+): 'passage' văn bản chi tiết/học thuật (150-300 từ hoặc 220-400 chữ Hán). BẮT BUỘC TẠO ĐÚNG 5 CÂU HỎI.";
  },

  /**
   * Dựng System Prompt cho Factory (bọc lại cho Khảo thí, gỡ bỏ hoàn toàn fallback 'Intermediate').
   * @param {string} forgeType
   * @param {string} subType
   * @param {any} level
   * @param {any} lang
   * @param {any} topic
   * @param {string} [dataMode='vocab']
   * @returns {string}
   */
  _buildSystemPromptForFactory: function (forgeType, subType, level, lang, topic, dataMode = 'vocab') {
    const langCode = resolveLangFromLevelOrArg(level, lang);
    const targetLang = langCode === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
    const representativeLevel = this._getHighestLevelKey(level, langCode);
    const cefrLevel =
      INTERNAL_CEFR_MAP[representativeLevel] ||
      (langCode === 'zh' ? 'HSK 3 (Sơ cấp)' : 'A2 (Discovery / Lớp 6-7)');
    const pedagogyRules = this.getPedagogyMatrixRule(level, langCode);
    const levelDisplay = Array.isArray(level)
      ? level.filter(Boolean).join(', ') || representativeLevel
      : level || representativeLevel;

    let prompt = `Bạn là một gia sư ${targetLang} chuyên nghiệp và tận tâm, đang tạo nội dung cho một ứng dụng giáo dục.\n`;
    prompt += `CẤP ĐỘ MỤC TIÊU: ${levelDisplay} (Tiêu chuẩn tương đương: ${cefrLevel}).\n`;

    if (level) {
      const contexts = [
        ...new Set(
          flattenLevelTokens(level)
            .map((lvl) => this.GRADE_CONTEXTS[lvl] || this.GRADE_CONTEXTS[this._getHighestLevelKey(lvl, langCode)] || '')
            .filter(Boolean)
        )
      ];
      if (contexts.length > 0) prompt += `NGỮ CẢNH (CONTEXT): ${contexts.join(' | ')}\n`;
    }

    prompt +=
      langCode === 'zh'
        ? `QUY TẮC TỪ VỰNG: Dùng từ vựng chuẩn xác với ${cefrLevel}. Cấp độ sơ cấp chỉ dùng từ giao tiếp hằng ngày.\n`
        : `QUY TẮC TỪ VỰNG: Bám sát chính xác tiêu chuẩn ${cefrLevel}. TUYỆT ĐỐI KHÔNG vượt cấp độ mục tiêu.\n`;
    prompt +=
      dataMode === 'sentence'
        ? `QUY TẮC ĐỊNH DẠNG: Trường 'displaySentence' và các đáp án phải là câu hoàn chỉnh tự nhiên.\n`
        : `QUY TẮC ĐỊNH DẠNG: Với cấp độ sơ cấp (Pre-A1 đến A2 / HSK 1-2), giữ các đáp án ngắn gọn, dễ đọc.\n`;
    prompt += `GẮN NHÃN CẤP ĐỘ: Khai báo đúng '${cefrLevel}' vào trường 'cefr_level'.\n`;
    prompt += `[QUY TẮC BẮT BUỘC VỀ CHỦ ĐỀ]: Trường 'topic' CHỈ nhận 1 trong 9 giá trị: [${TOPICS.map((t) => `'${t}'`).join(', ')}].\n`;

    const normalizedTopic = normalizeTopicForPrompt(topic);
    const isTopicFree = !normalizedTopic || ['pronunciation', 'odd_one_out', 'spot_mistake'].includes(subType);
    prompt += isTopicFree
      ? `TỰ DO CHỦ ĐỀ: Tự do chọn từ vựng đời sống phù hợp, tập trung vào kỹ thuật câu hỏi.\n`
      : `TẬP TRUNG CHỦ ĐỀ NỘI DUNG: Liên quan chặt chẽ đến "${normalizedTopic}".\n`;

    if (forgeType === 'base_card') {
      prompt += `NHIỆM VỤ: Tạo một ${dataMode === 'sentence' ? 'câu văn' : 'từ vựng'} khớp cấp độ ${cefrLevel}.\n`;
      if (dataMode === 'vocab') {
        prompt += this.getMicroTierVocabTypeRule(level, langCode) + '\n';
        prompt += `QUY TẮC THỊ GIÁC: Ưu tiên danh từ cụ thể đúng cấp độ (${cefrLevel}), tránh tính từ trừu tượng.\n`;
      }
      prompt += `QUY TẮC ĐỊNH NGHĨA: ${pedagogyRules.definition}\n`;
      prompt += `TỪ KHÓA ẢNH: Cung cấp 'image_keyword' bằng Tiếng Anh cụ thể tập trung vào vật thể cốt lõi.\n`;
    } else if (forgeType === 'matrix') {
      if (subType === 'match' || subType === 'match_hard') {
        prompt += `NHIỆM VỤ: Tạo 5 cặp ${dataMode === 'sentence' ? 'câu văn' : 'từ vựng'} và bản dịch Tiếng Việt. ${pedagogyRules.definition}\n`;
        if (dataMode === 'vocab') prompt += this.getMicroTierVocabTypeRule(level, langCode) + '\n';
        if (subType === 'match_hard') {
          prompt += `NHIỆM VỤ BỔ SUNG: Tạo 2 mục BẪY bị bóp méo tinh vi ở cấp độ ${cefrLevel} kèm giải thích Tiếng Việt.\n`;
        }
      } else if (subType === 'odd_one_out') {
        const shuffledTopics = shuffleArray([
          'Animals', 'Food', 'Colors', 'Numbers', 'Body parts', 'Clothes', 'House', 'School',
          'Jobs', 'Weather', 'Sports', 'Vehicles', 'Nature', 'Emotions', 'Technology', 'Space',
          'Art', 'Music', 'Medicine', 'Business'
        ]);
        prompt += `NHIỆM VỤ: Tạo câu 'Tìm Từ Khác Loại' gồm 4 từ ${targetLang} cấp độ ${cefrLevel} (3 từ nhóm [${shuffledTopics[0]}], 1 từ nhóm [${shuffledTopics[1]}]).\n`;
        prompt += this.getMicroTierOddRule(langCode, dataMode, level, normalizedTopic) + '\n';
        prompt += `QUY TẮC: Trường 'explanation' PHẢI BẰNG TIẾNG VIỆT 100%.\n`;
      } else if (subType === 'pronunciation') {
        prompt += `NHIỆM VỤ: Tạo câu hỏi Ngữ âm/Phát âm gồm 4 từ ${targetLang} cấp độ ${cefrLevel}.\n`;
        if (langCode === 'zh') {
          const zhCats = [
            'nhóm thanh mẫu dễ nhầm (zh/ch/sh vs z/c/s, j/q/x, n/l)',
            'nhóm vận mẫu mũi trước/sau (an/ang, en/eng, in/ing)',
            'chữ đa âm (多音字)',
            'sự khác biệt thanh điệu'
          ];
          prompt += `HẠT GIỐNG NGỮ ÂM ZH: Tập trung [${zhCats[Math.floor(Math.random() * zhCats.length)]}]. CHỈ trả chữ Hán thuần túy; 'explanation' bằng TIẾNG VIỆT ghi rõ Pinyin.\n`;
        } else {
          const enCats = [
            'single vowels (a, e, i, o, u)', 'vowel digraphs (ea, oo, ou)',
            'consonant digraphs (ch, th, gh)', 'silent letters (k, w, b)', 'grammar suffixes (-ed, -s/-es)'
          ];
          prompt += `HẠT GIỐNG NGỮ ÂM EN: Chọn 1 kiểu chính tả trong [${enCats[Math.floor(Math.random() * enCats.length)]}] chung mỏ neo chính tả, 1 từ phát âm khác. KHÔNG chèn dấu (*); 'explanation' bằng TIẾNG VIỆT nêu rõ IPA.\n`;
        }
      }
    } else if (forgeType === 'context') {
      if (subType === 'fill_blank') {
        prompt += `NHIỆM VỤ: Tạo câu ${targetLang} hoàn chỉnh đúng cấp độ ${cefrLevel} (KHÔNG chèn '[__________]' vào 'displaySentence'), chọn 1 'targetWord'.\n`;
        prompt += this.getMicroTierClozeRule(langCode, dataMode, level, normalizedTopic) + '\n';
        prompt += `QUY TẮC: 'hint' là bản dịch Tiếng Việt, 'distractors' gồm 3 từ nhiễu đúng cấp độ, 'explanation' giải thích ngữ pháp bằng Tiếng Việt.\n`;
      } else if (subType === 'vocab_mcq') {
        prompt += `NHIỆM VỤ: Câu trắc nghiệm từ vựng cấp độ ${cefrLevel}, 4 đáp án TIẾNG VIỆT khác biệt rõ ràng, 'image_keyword' Tiếng Anh sạch và 'explanation' Tiếng Việt.\n`;
      } else if (subType === 'spot_mistake') {
        prompt += `NHIỆM VỤ: Tạo câu ${targetLang} cấp độ ${cefrLevel} chứa DUY NHẤT 1 lỗi sai độc lập (cấm lỗi chuỗi con trong từ ghép). ${pedagogyRules.example} Giải thích Tiếng Việt.\n`;
      } else if (subType === 'listening') {
        prompt += `NHIỆM VỤ: Kịch bản nghe hiểu + 1 câu MCQ 4 đáp án cấp độ ${cefrLevel}. ${this.getMicroTierListeningRule(level, langCode)} Giải thích Tiếng Việt.\n`;
      } else if (subType === 'reading_passage') {
        prompt += `NHIỆM VỤ: Đoạn văn đọc hiểu + nhóm câu hỏi (mcq/tfng/fill_blank) cấp độ ${cefrLevel}. ${this.getMicroTierReadingRule(level, langCode)} Giải thích Tiếng Việt.\n`;
      } else if (subType === 'grammar_mcq') {
        prompt += `NHIỆM VỤ: Câu trắc nghiệm ngữ pháp cấp độ ${cefrLevel} đặt lỗ trống '[__________]' trong 'term', 4 đáp án (1 đúng). ${pedagogyRules.example} Giải thích Tiếng Việt.\n`;
      }
    }

    const randomSeed = Math.random().toString(36).substring(2, 10).toUpperCase();
    prompt += `\n[MÃ HẠT GIỐNG - SEED: ${randomSeed}] SỰ SÁNG TẠO: Giữ nội dung phong phú, đa dạng và đúng trình độ.\n`;
    return prompt;
  }
};

export const PedagogyEngine = IoeDataEngine;
export const getPedagogyMatrixRule = IoeDataEngine.getPedagogyMatrixRule.bind(IoeDataEngine);
export const getLevelConstraint = IoeDataEngine.getLevelConstraint.bind(IoeDataEngine);

if (typeof window !== 'undefined') {
  window.IoeDataEngine = IoeDataEngine;
  window.PedagogyEngine = IoeDataEngine;
}

export default IoeDataEngine;