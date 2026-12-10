// ============================================================================
// FILE 14d/100: src/services/gemini/cardPrompts.js
// NGUỒN GỐC: Tầng 2 - Tách từ src/services/geminiApi.js (Ver 1.3)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 05:49 (GMT+7)
// NHIỆM VỤ: Trạm Prompt & Hậu xử lý Nghiệp vụ AI cho Thẻ học / Mini-Games:
//           1. `executeFillCardWithAi`: Dựng Dynamic JSON Schema, Multi-select
//              Level Context, Vắc-xin Ngữ pháp, Ma trận Thị giác Song ngữ
//              Anh–Trung tách nhánh, vá regex `sinoViet` & `buildSmartImageUrl`.
//           2. `executeFetchAiDistractors` & `executeFetchAiDistractorsBatch`:
//              Sinh đáp án nhiễu Quiz/Match giữ tương thích ngược kiểu Array kèm
//              `_tokenUsage` non-enumerable.
//           3. `executeExplainSentenceGrammar`: Giải thích cấu trúc ngữ pháp.
//           Tiêm phụ thuộc (`executeGeminiRequest` / `callGeminiApi`) giúp đồ
//           thị phụ thuộc 0 vòng lặp (Cycle-free DAG), sạch 0/0/0/0 Radar,
//           0 lỗi tsc & sạch Knip.
// ============================================================================

import { IoeEnumRegistry } from '../../config/constants.js';
import { DEFAULT_PROMPTS } from '../../config/prompts.js';
import {
  Utils,
  parseAiJson,
  buildSmartImageUrl
} from '../../utils/helpers.js';
import { IoeDataEngine } from '../../engines/pedagogyEngine.js';

/**
 * @typedef {Object} GeminiRequestOptions
 * @property {'high' | 'background'} [priority='high']
 * @property {AbortSignal | null} [signal=null]
 * @property {number | null} [timeoutMs=null]
 * @property {boolean} [skipRetryOnTimeout=false]
 * @property {boolean} [skipPostDelay=false]
 */

/**
 * @typedef {(
 *   payload: Record<string, any>,
 *   apiKeyOverride?: string | null,
 *   contextTag?: string,
 *   requestOptions?: GeminiRequestOptions | null
 * ) => Promise<{ data: any, text: string, tokenMetadata: any, usedModelId: string, usedApiKey: string }>} GeminiRequestExecutor
 */

/**
 * @typedef {(
 *   prompt: string,
 *   schema?: Record<string, any> | null,
 *   apiKeyOverride?: string | null,
 *   options?: Record<string, any> | null
 * ) => Promise<{ text: string, tokenMetadata: any, _tokenUsage: any }>} GeminiApiCaller
 */

// ============================================================================
// 0. CÁC HELPER NỘI BỘ XỬ LÝ VĂN BẢN, PROMPT & TOKEN METADATA
// ============================================================================

/**
 * Nhận diện chuỗi là Câu văn hay Từ vựng (Hỗ trợ chuẩn EN & CJK — Diệt C1)
 * @param {any} text
 * @returns {boolean}
 */
const isSentenceText = (text) => {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.replace(/\u0332/g, '').trim();
  if (!trimmed) return false;
  if (/[\u4e00-\u9fa5]/.test(trimmed)) {
    return trimmed.length >= 6 || /[。！？，；,.!?]/.test(trimmed);
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount >= 4 || /[.!?]$/.test(trimmed);
};

/**
 * Dựng prompt từ kho mẫu chuẩn (thay thế named import hỏng `getPrompt` — Diệt C1)
 * @param {string} promptKey
 * @param {Record<string, any>} [vars={}]
 * @returns {string}
 */
const resolvePromptTemplate = (promptKey, vars = {}) => {
  if (Utils && typeof Utils.getPrompt === 'function') {
    const fromUtils = Utils.getPrompt(promptKey, vars);
    if (typeof fromUtils === 'string' && fromUtils.trim() !== '') {
      return fromUtils;
    }
  }
  const promptMap = /** @type {Record<string, string>} */ (
    DEFAULT_PROMPTS || {}
  );
  const fallbackAliasMap = /** @type {Record<string, string>} */ ({
    quiz_word: 'quizword',
    match_word: 'match',
    match_sentence: 'match'
  });
  let template =
    promptMap[promptKey] ||
    (fallbackAliasMap[promptKey] ? promptMap[fallbackAliasMap[promptKey]] : '') ||
    '';

  if (!template) {
    if (promptKey === 'grammar') {
      template =
        'Hãy giải thích chi tiết cấu trúc ngữ pháp của câu sau bằng Tiếng Việt: "{sentence}" (Ngôn ngữ: {lang}).';
    } else if (promptKey.startsWith('quiz')) {
      template =
        'Tạo 3 đáp án nhiễu hợp lý cho mục tiêu "{baseText}" (Đáp án đúng: "{targetText}"). Trả về JSON { "distractors": [...] }.';
    } else if (promptKey.startsWith('match')) {
      template =
        'Tạo {count} đáp án nhiễu ({fullLang}) cho danh sách sau:\n{itemsText}\nTrả về JSON { "distractors": [...] }.';
    }
  }

  for (const [k, v] of Object.entries(vars || {})) {
    const replacement = v === undefined || v === null ? '' : String(v);
    template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), replacement);
  }
  return template;
};

/**
 * Làm sạch văn bản phản hồi từ AI (thay thế named import hỏng `cleanText` — Diệt C1)
 * @param {any} rawText
 * @returns {string}
 */
const cleanAiText = (rawText) => {
  if (rawText === undefined || rawText === null) return '';
  const utilsAny = /** @type {any} */ (Utils);
  if (utilsAny && typeof utilsAny.cleanText === 'function') {
    return String(utilsAny.cleanText(rawText) || '').trim();
  }
  return String(rawText)
    .replace(/^```(?:markdown|text|json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
};

/**
 * Gắn `_tokenUsage` dạng non-enumerable lên mảng trả về để giữ tương thích ngược kiểu Array
 * @param {any} arr
 * @param {any} tokenMetadata
 * @returns {any[]}
 */
const attachTokenMetadataNonEnumerable = (arr, tokenMetadata) => {
  const safeArr = Array.isArray(arr) ? arr : [];
  if (tokenMetadata) {
    Object.defineProperty(safeArr, '_tokenUsage', {
      value: tokenMetadata,
      enumerable: false,
      configurable: true,
      writable: true
    });
  }
  return safeArr;
};

// ============================================================================
// 1. LÀM GIÀU THẺ TỰ ĐỘNG BẰNG AI (DYNAMIC SCHEMA & MA TRẬN THỊ GIÁC TÁCH NHÁNH)
// ============================================================================
/**
 * Thực thi làm giàu thẻ học tự động với Dynamic Schema & Ma trận Thị giác EN/ZH
 * @param {GeminiRequestExecutor} executeGeminiRequest
 * @param {string} term
 * @param {string} lang
 * @param {string | null} apiKey
 * @param {string[] | null} [targetFields=null]
 * @param {string} [dataMode='vocab']
 * @param {string[] | string} [levelContext=[]]
 * @param {Record<string, any> | null} [existingData=null]
 * @param {GeminiRequestOptions | null} [requestOptions=null]
 * @returns {Promise<Record<string, any>>}
 */
export const executeFillCardWithAi = async (
  executeGeminiRequest,
  term,
  lang,
  apiKey,
  targetFields = null,
  dataMode = 'vocab',
  levelContext = [],
  existingData = null,
  requestOptions = null
) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const cleanTermForAi = term ? String(term).replace(/\u0332/g, '') : '';
  const isSentence = dataMode === 'sentence';
  const typeLabel = isSentence ? 'CÂU VĂN' : 'TỪ VỰNG';

  const activePedagogyEngine = IoeDataEngine || null;
  const levelDictionary = /** @type {Record<string, string>} */ (
    activePedagogyEngine?.LEVEL_DICTIONARY || {}
  );

  // [F5] Multi-select Array Armor cho levelContext (chấp nhận cả string lẫn string[])
  const normalizedLevels = Array.isArray(levelContext)
    ? levelContext.filter((x) => typeof x === 'string' && x.trim() !== '')
    : typeof levelContext === 'string' && levelContext.trim() !== ''
      ? [levelContext.trim()]
      : [];

  /** @type {string[]} */
  let translatedLevels = [];
  let isAdvancedLevel = false;

  if (normalizedLevels.length > 0) {
    translatedLevels = normalizedLevels.map(
      (lvl) => levelDictionary[lvl] || lvl
    );
    const advKeywords = [
      'level_5',
      'level_6',
      'level_7',
      'level_8',
      'level_9',
      'hsk5',
      'hsk6',
      'hsk7',
      'hsk8',
      'hsk9',
      'hsk 5',
      'hsk 6',
      'hsk 7',
      'hsk 8',
      'hsk 9',
      'b2',
      'c1',
      'c2',
      'academic',
      'expert'
    ];
    isAdvancedLevel = normalizedLevels.some((lvl) =>
      advKeywords.some((kw) => lvl.toLowerCase().includes(kw))
    );
  } else {
    translatedLevels = [
      safeLang === 'zh'
        ? 'Tiếng Trung phổ thông (Mọi cấp độ)'
        : 'Tiếng Anh phổ thông (Mọi cấp độ)'
    ];
  }

  const posThresholdStr = isAdvancedLevel ? '10%' : '20%';

  // Lấy luật Sư phạm động từ Ma trận (Pedagogy Routing Matrix)
  const pedagogyRules = activePedagogyEngine?.getPedagogyMatrixRule
    ? activePedagogyEngine.getPedagogyMatrixRule(normalizedLevels, safeLang)
    : {
        example: 'Tự nhiên, chuẩn ngữ pháp, có ngữ cảnh thực tế rõ ràng.',
        definition:
          'Bản dịch Tiếng Việt trực tiếp, chuẩn xác. TUYỆT ĐỐI KHÔNG giải nghĩa kiểu từ điển bách khoa.'
      };

  /** @type {Record<string, any>} */
  let propertiesToFetch = {
    term: { type: 'STRING' },
    pronunciation: { type: 'STRING' },
    definition: { type: 'STRING' },
    posAnalysis: { type: 'STRING' },
    partOfSpeech: { type: 'STRING' },
    topic: { type: 'STRING' },
    analysis: { type: 'STRING' },
    sinoViet: { type: 'STRING' },
    example: {
      type: 'STRING',
      description: isSentence
        ? '1 example sentence with a similar grammatical structure and its Vietnamese translation. Format: - Foreign Sentence | Vietnamese Translation'
        : "Multiline string containing examples. MUST generate exactly ONE example sentence for EACH part of speech listed in 'partOfSpeech'. Format each line exactly as: - Foreign Sentence | Vietnamese Translation"
    },
    image_keyword: {
      type: 'STRING',
      description:
        'A concrete 3 to 6 word ENGLISH visual scene description for clean illustration search (NO Chinese characters, NO Vietnamese, NO URLs, NO single abstract word).'
    },
    grammar_type: { type: 'ARRAY', items: { type: 'STRING' } }
  };

  let requiredFields = [
    'term',
    'pronunciation',
    'definition',
    'posAnalysis',
    'partOfSpeech',
    'topic',
    'analysis',
    'sinoViet',
    'example',
    'image_keyword',
    'grammar_type'
  ];

  if (safeLang !== 'zh') {
    delete propertiesToFetch.sinoViet;
    requiredFields = requiredFields.filter((f) => f !== 'sinoViet');
  }
  if (isSentence) {
    // Câu văn không dùng tờ giấy nháp tính % từ loại của từ đơn
    delete propertiesToFetch.posAnalysis;
    requiredFields = requiredFields.filter((f) => f !== 'posAnalysis');
  } else {
    delete propertiesToFetch.grammar_type;
    requiredFields = requiredFields.filter((f) => f !== 'grammar_type');
  }

  let isTrimming = false;
  if (targetFields && Array.isArray(targetFields) && targetFields.length > 0) {
    isTrimming = true;
    const mappedTargetFields = targetFields.map((f) =>
      f === 'image' ? 'image_keyword' : f
    );
    requiredFields = requiredFields.filter((f) =>
      mappedTargetFields.includes(f)
    );
    if (
      !isSentence &&
      requiredFields.includes('partOfSpeech') &&
      !requiredFields.includes('posAnalysis')
    ) {
      requiredFields.push('posAnalysis');
    }
    if (requiredFields.length === 0) {
      requiredFields = ['term'];
    }
  }

  const strictOrder = [
    'posAnalysis',
    'partOfSpeech',
    'example',
    'term',
    'pronunciation',
    'definition',
    'topic',
    'analysis',
    'sinoViet',
    'image_keyword',
    'grammar_type'
  ];
  /** @type {Record<string, any>} */
  const orderedProperties = {};
  strictOrder.forEach((f) => {
    if (requiredFields.includes(f) && propertiesToFetch[f]) {
      orderedProperties[f] = propertiesToFetch[f];
    }
  });
  propertiesToFetch = orderedProperties;
  requiredFields.sort(
    (a, b) => strictOrder.indexOf(a) - strictOrder.indexOf(b)
  );

  const promptKey = isSentence ? 'enrich_sentence' : 'enrich_word';
  const promptMap = /** @type {Record<string, string>} */ (
    DEFAULT_PROMPTS || {}
  );
  let basePrompt = promptMap[promptKey] || 'Phân tích {term} ({lang})';
  basePrompt = basePrompt
    .replace(/{term}/g, cleanTermForAi)
    .replace(/{lang}/g, safeLang);

  let dynamicInstruction = '';
  if (
    requiredFields.includes('pronunciation') ||
    requiredFields.includes('sinoViet')
  ) {
    dynamicInstruction =
      safeLang === 'zh'
        ? ' Đối với pronunciation: BẮT BUỘC xuất Pinyin. ' +
          (requiredFields.includes('sinoViet')
            ? 'Bắt buộc xuất thêm trường sinoViet (Âm Hán Việt thuần túy).'
            : '')
        : ' Đối với pronunciation: BẮT BUỘC xuất chuẩn quốc tế IPA. Tuyệt đối KHÔNG xuất trường sinoViet.';
  }

  let userQuery = '';
  if (isTrimming) {
    userQuery = `Nhiệm vụ: Bổ sung thông tin cho ${typeLabel} này: "${cleanTermForAi}" (Ngôn ngữ: ${safeLang}).\n`;
    userQuery += `[ĐỊNH HƯỚNG BẮT BUỘC]:\n`;
    if (requiredFields.includes('analysis')) {
      if (isSentence) {
        userQuery += `1. TIÊU ĐIỂM: Mổ xẻ ĐIỂM NGỮ PHÁP TRỌNG TÂM của câu. Giải thích công thức và cách dùng.\n`;
      } else {
        userQuery += `1. TIÊU ĐIỂM: Chỉ ra Từ loại, Phân tích gốc từ/sắc thái nghĩa, liệt kê cấu trúc đi kèm và cách dùng phổ biến.\n`;
      }
      userQuery += `2. NGÔN NGỮ & TRÌNH BÀY: Tiếng Việt. Trình bày bằng gạch đầu dòng mạch lạc.\n`;
      userQuery += `3. PHONG CÁCH: Chi tiết nhưng súc tích, đi thẳng vào bản chất.\n`;
    } else {
      userQuery += `1. TIÊU ĐIỂM: Máy trích xuất dữ liệu tự động.\n`;
      userQuery += `2. NGÔN NGỮ: Xử lý bằng Tiếng Việt dễ hiểu.\n`;
      userQuery += `3. PHONG CÁCH: Cực kỳ NGẮN GỌN (tối đa 2-3 câu), không lan man.\n`;
    }
  } else {
    userQuery = `Hãy phân tích toàn diện ${typeLabel} này: "${cleanTermForAi}" (Ngôn ngữ: ${safeLang}). Bắt buộc xuất đầy đủ JSON Schema đã định nghĩa.${dynamicInstruction}\n`;
  }

  // Bơm ngữ cảnh hiện có của thẻ (nghĩa, từ loại, chủ đề) để chống lệch nghĩa từ đa nghĩa
  if (existingData && typeof existingData === 'object') {
    const ctxParts = [];
    if (
      existingData.definition &&
      String(existingData.definition).trim() !== ''
    ) {
      ctxParts.push(
        `Nghĩa tiếng Việt hiện có: "${String(existingData.definition).trim()}"`
      );
    }
    if (
      existingData.partOfSpeech &&
      String(existingData.partOfSpeech).trim() !== ''
    ) {
      ctxParts.push(
        `Từ loại hiện có: "${String(existingData.partOfSpeech).trim()}"`
      );
    }
    if (existingData.topic && String(existingData.topic).trim() !== '') {
      ctxParts.push(`Chủ đề hiện có: "${String(existingData.topic).trim()}"`);
    }
    if (ctxParts.length > 0) {
      userQuery += `[NGỮ CẢNH THẺ HIỆN CÓ - BẮT BUỘC BÁM SÁT ĐỂ TRÁNH LỆCH NGHĨA]: ${ctxParts.join(
        ' | '
      )}.\n`;
    }
  }

  // Luôn bơm Vắc-xin Ngữ pháp cho chế độ Từ vựng khi cần phân loại từ loại
  if (
    !isSentence &&
    (requiredFields.includes('partOfSpeech') ||
      requiredFields.includes('posAnalysis'))
  ) {
    userQuery += `\n[CÁC LỖI NGỮ PHÁP NGHIÊM CẤM]:\n`;
    const grammarRule = activePedagogyEngine?.getMicroTierGrammarRule
      ? activePedagogyEngine.getMicroTierGrammarRule(safeLang)
      : `- Chỉ phân loại theo đúng ngữ pháp ngôn ngữ gốc, tuyệt đối không vay mượn ngữ pháp bản dịch Tiếng Việt.\n`;
    userQuery += grammarRule + '\n';
  }

  if (isTrimming) {
    if (!isSentence && requiredFields.includes('posAnalysis')) {
      userQuery += `4. ĐỊNH DẠNG & THỨ TỰ BẮT BUỘC: TRỌNG TÂM: Phải xuất trường 'posAnalysis' ĐẦU TIÊN trong chuỗi JSON để làm nháp. Chỉ xuất CHÍNH XÁC các trường: ${requiredFields.join(
        ', '
      )}.\n`;
    } else {
      userQuery += `4. ĐỊNH DẠNG BẮT BUỘC: Chỉ xuất CHÍNH XÁC các trường: ${requiredFields.join(
        ', '
      )}.\n`;
    }
    userQuery += `${dynamicInstruction}`;
  }

  let validTagsStr = '';
  if (IoeEnumRegistry && IoeEnumRegistry.LEVEL_TO_TRAPS) {
    /** @type {string[]} */
    const tagsArr = [];
    const prefix = safeLang === 'zh' ? 'zh' : 'en';
    for (const [lvl, traps] of Object.entries(IoeEnumRegistry.LEVEL_TO_TRAPS)) {
      if (lvl.startsWith(prefix) && Array.isArray(traps)) {
        tagsArr.push(...traps);
      }
    }
    const uniqueTags = [...new Set(tagsArr)];
    if (uniqueTags.length > 0) {
      validTagsStr = `1. Nếu câu mang cấu trúc giao tiếp bình thường, không chứa bẫy ngữ pháp đặc biệt, BẮT BUỘC trả về mảng rỗng []. 2. Nếu có cấu trúc đặc trưng, chỉ chọn 1 đến 2 mã cốt lõi nhất từ danh sách: [${uniqueTags.join(
        ', '
      )}].`;
    } else {
      validTagsStr = `Chỉ xuất mã nhãn hợp lệ hoặc mảng rỗng [].`;
    }
  } else {
    validTagsStr = `Chỉ xuất mã nhãn hợp lệ hoặc mảng rỗng [].`;
  }

  let fieldRules = `\n[QUY TẮC CÁC TRƯỜNG]:\n`;
  if (requiredFields.includes('pronunciation') && isSentence) {
    fieldRules += `- 'pronunciation': Phiên âm (IPA/Pinyin) TOÀN BỘ CÂU VĂN.\n`;
  }
  if (requiredFields.includes('definition')) {
    if (isSentence) {
      fieldRules += `- 'definition': Dịch nghĩa của toàn bộ câu sang Tiếng Việt tự nhiên, chuẩn xác.\n`;
    } else {
      fieldRules += `- 'definition': Bản dịch Tiếng Việt trực tiếp, chuẩn xác. ${pedagogyRules.definition}\n`;
    }
  }
  if (requiredFields.includes('topic')) {
    const predefinedTopics =
      Array.isArray(activePedagogyEngine?.TOPICS) &&
      activePedagogyEngine.TOPICS.length > 0
        ? activePedagogyEngine.TOPICS
        : [
            'Self & Body',
            'Social Connections',
            'Living Spaces',
            'The Natural World',
            'Food & Health',
            'Daily Life & Leisure',
            'School & Career',
            'Travel & Exploration',
            'Other'
          ];
    fieldRules += `- 'topic': Chọn CHÍNH XÁC 1 từ khóa từ: [${predefinedTopics.join(
      ', '
    )}].\n`;
  }
  if (!isSentence && requiredFields.includes('posAnalysis')) {
    fieldRules += `- 'posAnalysis' (TỜ GIẤY NHÁP): Tư duy theo chuỗi. BẮT BUỘC viết phân tích chức năng ngữ pháp TRƯỚC, sau đó mới chốt lại tỉ lệ % ở cuối cùng. [LUẬT ÉP 0%]: Nếu vi phạm [CÁC LỖI NGỮ PHÁP NGHIÊM CẤM], lập tức ép % về 0.\n`;
  }
  if (requiredFields.includes('partOfSpeech')) {
    if (isSentence) {
      fieldRules += `- 'partOfSpeech': Ghi ngắn gọn là "Câu văn" (hoặc phân loại câu: Câu trần thuật / Câu nghi vấn / Câu cảm thán).\n`;
    } else {
      const posDifficulty =
        translatedLevels.length > 0
          ? ` Chỉ liệt kê từ loại phổ biến, phù hợp cấp độ [${translatedLevels.join(
              ', '
            )}].`
          : ` Chỉ liệt kê từ loại phổ biến trong giao tiếp.`;
      const posFormatRule = ` Dựa vào 'posAnalysis', CHỈ xuất các từ loại >${posThresholdStr}. Dịch tên từ loại sang Tiếng Việt.`;
      const combinedPosRules = [posDifficulty, posFormatRule].join('');
      if (existingData && existingData.partOfSpeech) {
        fieldRules += `- 'partOfSpeech': User đã chỉ định là [${existingData.partOfSpeech}]. Giữ từ loại này, liệt kê thêm (nếu >${posThresholdStr}), cách nhau bằng '|'.${combinedPosRules}\n`;
      } else {
        fieldRules += `- 'partOfSpeech': Xuất kết quả cuối cùng từ 'posAnalysis', cách nhau bằng '|'.${combinedPosRules}\n`;
      }
    }
  }
  if (requiredFields.includes('analysis')) {
    if (isSentence) {
      fieldRules += `- 'analysis': Phân tích cấu trúc ngữ pháp của câu và giải nghĩa các từ vựng quan trọng trong câu (bằng Tiếng Việt, trình bày gạch đầu dòng rõ ràng).\n`;
    } else {
      fieldRules += `- 'analysis': Giải thích chi tiết cách dùng, cấu trúc đi kèm (collocations) và sắc thái nghĩa bằng Tiếng Việt.\n`;
    }
  }
  if (requiredFields.includes('image_keyword')) {
    if (isSentence) {
      fieldRules += `- 'image_keyword': Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 khung cảnh/hành động hữu hình minh họa cho câu văn (VD: "student studying books at wooden desk"). TUYỆT ĐỐI CẤM xuất chữ Hán, Pinyin, tiếng Việt, URL hoặc chuỗi "none"/"null".\n`;
    } else if (safeLang === 'zh') {
      fieldRules += `- 'image_keyword': Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 KHUNG CẢNH HOẶC VẬT THỂ HỮU HÌNH (concrete visual scene) minh họa trực tiếp cho nghĩa chính của từ Tiếng Trung.\n`;
      fieldRules += `  1. TUYỆT ĐỐI CẤM xuất chữ Hán, Pinyin, tiếng Việt, URL, chuỗi "none"/"null", hoặc 1 từ đơn trừu tượng.\n`;
      fieldRules += `  2. CHUYỂN HÓA THỊ GIÁC THEO TỪ LOẠI TIẾNG TRUNG:\n`;
      fieldRules += `     • Danh từ cụ thể: [Đặc tính] + [Vật thể/Sinh vật chính] + [Bối cảnh sạch] (VD: 苹果 -> "fresh red apple on white plate").\n`;
      fieldRules += `     • Danh từ trừu tượng: Chuyển thành biểu tượng hoặc hiện trường thực tế đại diện (VD: 压力 -> "tired office worker holding head at desk").\n`;
      fieldRules += `     • Động từ / Động từ ly hợp (离合词): [Chủ thể người rõ ràng] + [Hành động có tư thế nhìn thấy được] (VD: 散步 -> "couple walking peacefully in green park").\n`;
      fieldRules += `     • Tính từ / Trạng từ: [Nhân vật có biểu cảm rõ] HOẶC [Vật thể mang đặc tính điển hình] (VD: 脆弱 -> "cracked glass vase on wooden table").\n`;
      fieldRules += `     • Lượng từ (量词) & Hư từ: BẮT BUỘC ghép vào 1-2 vật thể đại diện điển hình nhất (VD: 条 -> "long winding river and swimming fish"; 双 -> "pair of red sneakers and wooden chopsticks").\n`;
      fieldRules += `     • Thành ngữ (成语): Vẽ hình tượng nghĩa đen tạo hình hoặc tình huống hành vi thực tế (VD: 井底之蛙 -> "green frog sitting inside deep stone well").\n`;
    } else {
      fieldRules += `- 'image_keyword': Cụm 3 đến 6 từ TIẾNG ANH mô tả 1 KHUNG CẢNH HOẶC VẬT THỂ HỮU HÌNH (concrete visual scene) minh họa trực tiếp cho nghĩa chính của từ Tiếng Anh.\n`;
      fieldRules += `  1. TUYỆT ĐỐI CẤM xuất tiếng Việt, URL, ký tự đặc biệt, chuỗi "none"/"null", hoặc chỉ lặp lại 1 từ đơn trừu tượng.\n`;
      fieldRules += `  2. CHUYỂN HÓA THỊ GIÁC THEO TỪ LOẠI TIẾNG ANH:\n`;
      fieldRules += `     • Concrete Noun: [Color/Feature] + [Main Object] + [Clean Setting] (e.g., apple -> "fresh red apple on white plate").\n`;
      fieldRules += `     • Abstract Noun: Visual metaphor or concrete real-world scene (e.g., inflation -> "shopping cart with rising price tags").\n`;
      fieldRules += `     • Verb / Phrasal Verb: [Clear Subject] + [Visible Gesture/Action] (e.g., negotiate -> "two business people shaking hands across table").\n`;
      fieldRules += `     • Adjective / Adverb: [Expressive Person] OR [Iconic Object showing trait] (e.g., fragile -> "cracked glass vase on wooden table").\n`;
      fieldRules += `     • Preposition / Function Word: Spatial diagram with simple objects (e.g., between -> "red ball sitting between two blue boxes").\n`;
      fieldRules += `     • Idiom: Concrete visual scene representing the meaning (e.g., break the ice -> "friendly coworkers smiling shaking hands at party").\n`;
    }
  }
  if (requiredFields.includes('example')) {
    if (isSentence) {
      fieldRules += `- 'example': Tạo 1 câu ví dụ mới có cấu trúc ngữ pháp tương tự câu gốc. [TIÊU CHUẨN SƯ PHẠM]: ${pedagogyRules.example}\n`;
      fieldRules += `  -> [ĐỊNH DẠNG BẮT BUỘC]: Bắt đầu bằng dấu "- " theo sau là: Câu ngoại ngữ | Bản dịch Tiếng Việt. KHÔNG chứa Pinyin/IPA.\n`;
    } else {
      fieldRules += `- 'example': Sáng tác các câu có chứa CHÍNH XÁC từ "${cleanTermForAi}". [TIÊU CHUẨN SƯ PHẠM]: ${pedagogyRules.example}\n`;
      fieldRules += `  -> [ĐỊNH DẠNG BẮT BUỘC]:\n`;
      fieldRules += `  1. Ánh xạ 1:1 với 'partOfSpeech' (Đúng số lượng, đúng thứ tự từ loại), mỗi câu 1 dòng.\n`;
      fieldRules += `  2. Bắt đầu mỗi câu bằng dấu "- " (gạch ngang và khoảng trắng), theo sau là: Câu ngoại ngữ | Bản dịch.\n`;
      fieldRules += `  3. KHÔNG chứa Pinyin/IPA, KHÔNG chèn tag từ loại.\n`;
    }
  }
  if (requiredFields.includes('grammar_type')) {
    fieldRules += `- 'grammar_type': ${validTagsStr}\n`;
  }
  userQuery += fieldRules;

  const payload = {
    contents: [{ parts: [{ text: userQuery }] }],
    systemInstruction: {
      parts: [
        {
          text: isTrimming
            ? 'BẮT BUỘC TRẢ VỀ JSON HỢP LỆ THEO SCHEMA. Không bình luận.'
            : basePrompt
        }
      ]
    },
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: propertiesToFetch,
        required: requiredFields
      }
    }
  };

  const { text, tokenMetadata } = await executeGeminiRequest(
    payload,
    apiKey,
    'SmartFill',
    requestOptions
  );

  const parsedRaw = parseAiJson(text);
  /** @type {Record<string, any>} */
  const parsed =
    parsedRaw && typeof parsedRaw === 'object' && !Array.isArray(parsedRaw)
      ? parsedRaw
      : {};

  // [F4 / C2] Sửa đúng regex lọc ngoặc tròn nửa rộng & toàn rộng trong âm Hán Việt
  if (
    safeLang === 'zh' &&
    typeof parsed.sinoViet === 'string' &&
    parsed.sinoViet
  ) {
    parsed.sinoViet = parsed.sinoViet
      .replace(/\(.*?\)/g, '')
      .replace(/（.*?）/g, '')
      .trim();
  }

  /** @type {Record<string, any>} */
  const finalResult = { ...parsed, term: term };
  for (const key of Object.keys(finalResult)) {
    if (
      finalResult[key] === '' ||
      finalResult[key] === null ||
      finalResult[key] === undefined
    ) {
      delete finalResult[key];
    }
  }
  delete finalResult.posAnalysis;
  delete finalResult.image;

  // Dựng URL ảnh sạch qua buildSmartImageUrl và xóa sạch biến nháp image_keyword
  const rawImageKeyword = finalResult.image_keyword;
  delete finalResult.image_keyword;

  if (
    rawImageKeyword &&
    typeof rawImageKeyword === 'string' &&
    rawImageKeyword.trim() !== ''
  ) {
    const smartImgUrl = buildSmartImageUrl(
      rawImageKeyword,
      safeLang === 'zh' || isSentence ? '' : cleanTermForAi,
      dataMode
    );
    if (smartImgUrl) {
      finalResult.image = smartImgUrl;
    }
  }

  if (tokenMetadata) {
    finalResult._tokenUsage = tokenMetadata;
  }

  return finalResult;
};

// ============================================================================
// 2. TẠO NHIỄU CHO GAME (QUIZ / MATCH - GIỮ TƯƠNG THÍCH NGƯỢC KIỂU ARRAY)
// ============================================================================
/**
 * Sinh 3 đáp án nhiễu cho 1 câu trắc nghiệm Quiz
 * @param {GeminiApiCaller} callGeminiApi
 * @param {string} baseText
 * @param {string} targetText
 * @returns {Promise<any[]>}
 */
export const executeFetchAiDistractors = async (
  callGeminiApi,
  baseText,
  targetText
) => {
  const cleanTarget = targetText
    ? String(targetText).replace(/\u0332/g, '')
    : '';
  const schema = {
    type: 'object',
    properties: { distractors: { type: 'array', items: { type: 'string' } } },
    required: ['distractors']
  };
  const isSentence = isSentenceText(cleanTarget);
  const promptKey = isSentence ? 'quiz_sentence' : 'quiz_word';
  const prompt = resolvePromptTemplate(promptKey, {
    baseText,
    targetText: cleanTarget,
    term: baseText,
    definition: cleanTarget
  });

  try {
    const { text, tokenMetadata } = await callGeminiApi(prompt, schema);
    const res = parseAiJson(text);
    return attachTokenMetadataNonEnumerable(res?.distractors, tokenMetadata);
  } catch (e) {
    console.warn('Lỗi lấy đáp án nhiễu:', e);
    return [];
  }
};

/**
 * Sinh hàng loạt đáp án nhiễu cho Game Nối Ô (Match)
 * @param {GeminiApiCaller} callGeminiApi
 * @param {Array<{ term?: string, definition?: string }>} items
 * @param {string} lang
 * @returns {Promise<any[]>}
 */
export const executeFetchAiDistractorsBatch = async (
  callGeminiApi,
  items,
  lang
) => {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) return [];

  const schema = {
    type: 'object',
    properties: { distractors: { type: 'array', items: { type: 'string' } } },
    required: ['distractors']
  };
  const fullLang = lang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
  const itemsText = safeItems
    .map((item, index) => {
      const cleanTerm = item?.term
        ? String(item.term).replace(/\u0332/g, '')
        : '';
      return `${index + 1}. Mục tiêu: "${cleanTerm}" (Nghĩa đúng: "${
        item?.definition || ''
      }")`;
    })
    .join('\n');

  const firstTerm = safeItems[0]?.term
    ? String(safeItems[0].term).replace(/\u0332/g, '')
    : '';
  const isSentenceMode = isSentenceText(firstTerm);
  const promptKey = isSentenceMode ? 'match_sentence' : 'match_word';
  const prompt = resolvePromptTemplate(promptKey, {
    itemsText,
    fullLang,
    count: safeItems.length
  });

  try {
    const { text, tokenMetadata } = await callGeminiApi(prompt, schema);
    const res = parseAiJson(text);
    return attachTokenMetadataNonEnumerable(res?.distractors, tokenMetadata);
  } catch (e) {
    console.warn('Lỗi nạp dữ liệu hàng loạt:', e);
    return [];
  }
};

// ============================================================================
// 3. GIẢI THÍCH NGỮ PHÁP (GRAMMAR EXPLAIN)
// ============================================================================
/**
 * Giải thích cấu trúc ngữ pháp của 1 câu văn bằng Tiếng Việt
 * @param {GeminiApiCaller} callGeminiApi
 * @param {string} sentence
 * @param {string} lang
 * @param {string | null} apiKey
 * @param {GeminiRequestOptions | null} [requestOptions=null]
 * @returns {Promise<{ text: string, _tokenUsage: any }>}
 */
export const executeExplainSentenceGrammar = async (
  callGeminiApi,
  sentence,
  lang,
  apiKey,
  requestOptions = null
) => {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const cleanSentence = sentence
    ? String(sentence).replace(/\u0332/g, '')
    : '';
  const prompt = resolvePromptTemplate('grammar', {
    sentence: cleanSentence,
    lang: safeLang
  });
  const { text, tokenMetadata } = await callGeminiApi(
    prompt,
    null,
    apiKey,
    requestOptions
  );
  return { text: cleanAiText(text), _tokenUsage: tokenMetadata };
};