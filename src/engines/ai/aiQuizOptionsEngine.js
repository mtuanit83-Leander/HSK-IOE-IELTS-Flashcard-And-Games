// ============================================================================
// FILE: src/engines/ai/aiQuizOptionsEngine.js
// NGUỒN GỐC: Tầng 3 (Engines/AI) — Giải phẫu & Nâng cấp src/engines/gameAiEngine.js
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 09:26 (GMT+7)
// NHIỆM VỤ: Động cơ sinh đáp án nhiễu Trắc Nghiệm bằng AI (`aiGenerateOptions`)
//           đồng bộ 1:1 chuẩn chất lượng Trắc Nghiệm 2 Nghĩa & Chống lộ đáp án:
//           1. Kết nối SSoT `vocabMeaningParser.js` (Cycle-free DAG): tách rạch
//              ròi `Displayed Meaning (max 2)` để khóa `Same-Arity` (`1-vs-1` /
//              `2-vs-2`) và `Other Forbidden Meanings (3+)` cấm AI lấy lại làm nhiễu.
//           2. Khóa hình thái ngoại ngữ (số từ EN / số chữ Hán ZH / viết hoa-thường),
//              cân bằng Câu văn (đại từ xưng hô / văn phong / dấu câu kết thúc /
//              độ dài ±25%) và tích hợp `partOfSpeech` + `hardMode`.
//           3. Xin dư ứng viên (`count + 1`, VD `4 -> 3`) trong cùng 1 lượt API,
//              chạy Gatekeeper 2 chiều (chặn `Meaning-Atom` cả xuôi lẫn ngược để
//              diệt đồng nghĩa "2 đáp án đều đúng") và xếp hạng ứng viên quyết định
//              khớp chuẩn `computeSmoothLengthScore(correctMainText, candidateMainText)`.
//           (1 named export sạch Knip & tsc, 0 export default thừa).
// ============================================================================

import { callGeminiApi } from '../../services/geminiApi.js';
import {
  splitVocabMeanings,
  countDisplayWords,
  hasAnyKeyInSet,
  computeSmoothLengthScore
} from '../offline/vocabMeaningParser.js';
import {
  VI_LOAN_EXEMPTIONS,
  normalizeCompareKey,
  countForeignUnits,
  detectEnglishCasingStyle,
  extractEndingPunctuation,
  normalizeLevelKey,
  normalizeTopic,
  resolveForeignLang,
  hasEnglishLanguageLeak,
  hasChineseLeak,
  hasVietnameseMeaningLeak,
  safeParseGeminiResult,
  getLevelContext,
  getFuzzyMicroPrompt
} from './aiLanguageGuard.js';

// ============================================================================
// 1. BỘ CHẤM ĐIỂM CHẤT LƯỢNG ỨNG VIÊN (DETERMINISTIC CANDIDATE RANKING)
// ============================================================================

/**
 * Chấm điểm mức độ khớp hình thái, số nghĩa, dấu câu và độ dài cho 1 ứng viên nhiễu
 * đã vượt qua Gatekeeper cứng để chọn Top `count` tốt nhất (xin dư `4 -> 3`).
 *
 * @param {{
 *   foreignText: string,
 *   vietnameseText: string,
 *   vMeta: ReturnType<typeof splitVocabMeanings> | null
 * }} candidate
 * @param {{
 *   isSentenceType: boolean,
 *   foreignLang: 'en' | 'zh',
 *   isReverse: boolean,
 *   targetArity: number,
 *   displayedDef: string,
 *   termUnits: number,
 *   enCasingStyle: 'upper' | 'capitalized' | 'lower' | 'other',
 *   sourceEndingPunct: '?' | '!' | '.' | '',
 *   defEndingPunct: '?' | '!' | '.' | '',
 *   sourceTextLen: number,
 *   defTextLen: number
 * }} ctx
 * @returns {number}
 */
const scoreDistractorCandidate = (candidate, ctx) => {
  let score = 0;

  if (!ctx.isSentenceType) {
    // 1. Ưu tiên cao nhất: Đồng số nghĩa (Same-Arity 1-vs-1 hoặc 2-vs-2)
    if (ctx.targetArity > 0 && candidate.vMeta) {
      const candArity = Math.max(1, candidate.vMeta.meaningCount || 1);
      if (candArity === ctx.targetArity) {
        score += 25;
      } else {
        score -= 20;
      }
      // Phạt nhẹ nếu AI sinh dư từ 3 nghĩa trở lên dù mục tiêu là 2 nghĩa
      if (candidate.vMeta.meaningCount > 2) {
        score -= 8;
      }
    }

    // 2. Thang đo độ dài nghĩa Tiếng Việt mượt (dùng chung SSoT với Offline Engine)
    if (ctx.displayedDef) {
      const shownViet = candidate.vMeta ? candidate.vMeta.mainText : candidate.vietnameseText;
      score += computeSmoothLengthScore(ctx.displayedDef, shownViet);
    }

    // 3. Cân bằng hình thái ngoại ngữ (đặc biệt quan trọng ở chiều Đảo ngược)
    const candForeignUnits = countForeignUnits(candidate.foreignText, ctx.foreignLang);
    if (ctx.termUnits > 0 && candForeignUnits > 0) {
      const unitDiff = Math.abs(candForeignUnits - ctx.termUnits);
      const weight = ctx.isReverse ? 1.5 : 1.0;
      if (unitDiff === 0) {
        score += 8 * weight;
      } else if (unitDiff === 1) {
        score += 2 * weight;
      } else {
        score -= Math.min(12, unitDiff * 3) * weight;
      }
    }

    if (ctx.foreignLang === 'en' && ctx.enCasingStyle !== 'other') {
      const candCasing = detectEnglishCasingStyle(candidate.foreignText);
      if (candCasing === ctx.enCasingStyle) {
        score += ctx.isReverse ? 6 : 2;
      } else if (ctx.isReverse) {
        score -= 5;
      }
    }
  } else {
    // Nhánh Câu văn: Cân bằng dấu câu kết thúc & độ dài ±25% trên cột hiển thị chính
    const displayCand = ctx.isReverse ? candidate.foreignText : candidate.vietnameseText;
    const expectedPunct = ctx.isReverse ? ctx.sourceEndingPunct : ctx.defEndingPunct;
    const expectedLen = ctx.isReverse ? ctx.sourceTextLen : ctx.defTextLen;

    if (expectedPunct) {
      const candPunct = extractEndingPunctuation(displayCand);
      if (candPunct === expectedPunct) {
        score += 12;
      } else {
        score -= 8;
      }
    }

    if (expectedLen > 0) {
      const candLen = Array.from(displayCand.trim()).length;
      const ratioDiff = Math.abs(candLen - expectedLen) / expectedLen;
      if (ratioDiff <= 0.25) {
        score += 10;
      } else if (ratioDiff <= 0.4) {
        score += 3;
      } else {
        score -= 10;
      }
    }
  }

  return score;
};

// ============================================================================
// 2. XÂY DỰNG PROMPT & JSON SCHEMA KHÓA NGÔN NGỮ 2 CHIỀU + SAME-ARITY + HARD MODE
// ============================================================================

/**
 * Xây dựng chỉ dẫn chiến lược bẫy từ vựng theo ngôn ngữ đích và chế độ `hardMode`.
 *
 * @param {string} term
 * @param {'en' | 'zh'} foreignLang
 * @param {boolean} hardMode
 * @returns {string}
 */
const buildVocabRoutingSection = (term, foreignLang, hardMode) => {
  if (foreignLang === 'zh') {
    const termLen = countForeignUnits(term, 'zh');
    const traps =
      termLen <= 1
        ? [
            { name: 'Đồng âm/Cận âm', desc: 'Đọc giống hoặc gần giống nhưng viết khác, nghĩa khác.' },
            { name: 'Chung bộ thủ/Hình gần giống', desc: 'Chung bộ thủ hoặc gần nét nhưng khác nghĩa hoàn toàn.' },
            { name: 'Trái nghĩa', desc: 'Nghĩa đối lập hoàn toàn.' },
            { name: 'Cùng Chủ đề', desc: 'Cùng nhóm sự vật/khái niệm nhưng sai đối tượng.' }
          ]
        : [
            {
              name: 'Từ ghép chung gốc (Shared Morpheme)',
              desc: 'Từ ghép CÓ THẬT chung 1 chữ Hán nhưng chữ còn lại KHÁC (Gốc AB -> Bẫy AC/CB, CẤM lặp AB và CẤM đồng nghĩa).'
            },
            { name: 'Trái nghĩa', desc: 'Nghĩa đối lập hoàn toàn.' },
            { name: 'Cùng Chủ đề', desc: 'Cùng trường từ vựng nhưng khác rõ rệt về nghĩa.' }
          ];

    // Ở Hard Mode ưu tiên bẫy đồng âm / chung bộ thủ / chung gốc chữ Hán
    const selectedIdx = hardMode ? 0 : Math.floor(Math.random() * traps.length);
    const primaryTrap = traps[selectedIdx];
    const fallbacks = traps.filter((_, idx) => idx !== selectedIdx);
    const fallbackLines = fallbacks.map((item) => `- ${item.name}: ${item.desc}`).join('\n');

    return (
      `[ROUTING]:\n` +
      `> BƯỚC 1 (ƯU TIÊN): Dùng bẫy [${primaryTrap.name}] (${primaryTrap.desc}).\n` +
      `> BƯỚC 2 (ANTI-BLOCK): Nếu bí, chuyển sang các bẫy dự phòng:\n${fallbackLines}\n` +
      `> BƯỚC 3: Được phép phối hợp các bẫy trên, miễn là TỪ CÓ THẬT, KHÁC TỪ GỐC và KHÔNG ĐỒNG NGHĨA.\n`
    );
  }

  const traps = [
    { name: 'Lookalikes / Confusables', desc: 'Hình thức hoặc phát âm dễ nhầm lẫn nhưng khác nghĩa rõ rệt.' },
    { name: 'Morphology / Word Family Trap', desc: 'Cùng gốc từ nhưng khác tiền tố/hậu tố làm đổi hẳn nghĩa.' },
    { name: 'Semantic Contrast', desc: 'Trái nghĩa hoặc cùng trường chủ đề nhưng sai đối tượng.' }
  ];
  const selectedIdx = hardMode ? 0 : Math.floor(Math.random() * traps.length);
  const primaryTrap = traps[selectedIdx];
  const fallbacks = traps.filter((_, idx) => idx !== selectedIdx);
  const fallbackLines = fallbacks.map((item) => `- ${item.name}: ${item.desc}`).join('\n');

  return (
    `[ROUTING]:\n` +
    `> BƯỚC 1 (ƯU TIÊN): Dùng bẫy [${primaryTrap.name}] (${primaryTrap.desc}).\n` +
    `> BƯỚC 2: Nếu bí, dùng bẫy dự phòng:\n${fallbackLines}\n`
  );
};

// ============================================================================
// 3. ĐỘNG CƠ SINH ĐÁP ÁN NHIỄU AI CHÍNH (`aiGenerateOptions`)
// ============================================================================

/**
 * Sinh danh sách đáp án nhiễu Trắc Nghiệm bằng Gemini AI (xin dư `count + 1`,
 * kiểm định Gatekeeper 2 chiều + Meaning-Atom + Same-Arity + Deterministic Ranking).
 *
 * @param {any} cardOrText
 * @param {string} distractorLang
 * @param {string} type
 * @param {string} apiKey
 * @param {number} [count=3]
 * @param {any} [level='']
 * @param {any} [topic='']
 * @param {boolean} [isReverse=false]
 * @param {boolean} [hardMode=false]
 * @returns {Promise<Array<{ text: string, meaning: string }>>}
 */
export const aiGenerateOptions = async (
  cardOrText,
  distractorLang,
  type,
  apiKey,
  count = 3,
  level = '',
  topic = '',
  isReverse = false,
  hardMode = false
) => {
  let term = '';
  let definition = '';
  let partOfSpeech = '';

  if (typeof cardOrText === 'string') {
    term = cardOrText.trim();
  } else if (cardOrText && typeof cardOrText === 'object') {
    term = String(cardOrText.term || '').trim();
    definition = String(cardOrText.definition || '').trim();
    partOfSpeech = String(cardOrText.partOfSpeech || '').trim();
  }

  if (!term) return [];

  const safeCount = Math.max(1, Number(count) || 3);
  // Xin dư 1 ứng viên dự phòng trong cùng 1 lượt gọi API (VD: 3 -> 4) để hấp thụ rủi ro Gatekeeper
  const requestCount = safeCount + 1;
  const isSentenceType = type === 'sentence';
  const isHardMode = Boolean(hardMode);

  // Nhận diện song ngữ 4 tầng, tuyệt đối không nhận nhầm Tiếng Trung thành Tiếng Anh
  const foreignLang = resolveForeignLang(cardOrText, distractorLang, level);
  const mappedLevel = normalizeLevelKey(level, foreignLang);
  const safeTopic = normalizeTopic(topic);
  const foreignLangName = foreignLang === 'zh' ? 'TIẾNG TRUNG' : 'TIẾNG ANH';
  const foreignLangEngName = foreignLang === 'zh' ? 'CHINESE' : 'ENGLISH';

  // Nếu definition trùng hệt term (do thẻ khuyết nghĩa) -> coi như rỗng tránh few-shot mimicry
  if (definition && normalizeCompareKey(definition) === normalizeCompareKey(term)) {
    definition = '';
  }

  // Phân tích cấu trúc nghĩa qua SSoT `vocabMeaningParser.js`
  const defMeta = !isSentenceType && definition ? splitVocabMeanings(definition, 2) : null;
  const displayedDef = defMeta ? defMeta.mainText || definition : definition;
  const forbiddenExtraMeanings = defMeta ? defMeta.extraMeanings : [];
  const targetArity = defMeta ? Math.min(2, Math.max(1, defMeta.shownCount || 1)) : 0;
  const defDisplayWords = displayedDef ? countDisplayWords(displayedDef) : 0;

  // Đo hình thái ngoại ngữ & dấu câu kết thúc
  const termUnits = countForeignUnits(term, foreignLang);
  const enCasingStyle = foreignLang === 'en' ? detectEnglishCasingStyle(term) : 'other';
  const sourceEndingPunct = isSentenceType ? extractEndingPunctuation(term) : '';
  const defEndingPunct =
    isSentenceType && displayedDef ? extractEndingPunctuation(displayedDef) : '';
  const sourceTextLen = Array.from(term).length;
  const defTextLen = Array.from(displayedDef).length;

  // ==========================================================================
  // A. LẮP RÁP PROMPT KHÓA NGÔN NGỮ 2 CHIỀU + SAME-ARITY + ANTI-SYNONYM
  // ==========================================================================
  let prompt = `[SYSTEM]: QUIZ DISTRACTOR GENERATOR ENGINE.\n`;
  prompt += `[SOURCE]:\n`;
  prompt += `- Original (${foreignLangName}): "${term}"\n`;
  if (displayedDef) {
    prompt += `- Displayed Meaning (Vietnamese${!isSentenceType ? ', max 2' : ''}): "${displayedDef}"\n`;
  }
  if (forbiddenExtraMeanings.length > 0) {
    prompt += `- Other Forbidden Meanings of Original (STRICTLY DO NOT USE AS DISTRACTORS): "${forbiddenExtraMeanings.join(', ')}"\n`;
  }
  if (partOfSpeech) {
    prompt += `- Part of Speech: "${partOfSpeech}"\n`;
  }
  if (safeTopic) {
    prompt += `- Topic: "${safeTopic}"\n`;
  }
  prompt += `- Quiz Direction: ${isReverse ? `REVERSE (Prompt is Vietnamese -> User picks ${foreignLangEngName})` : `NORMAL (Prompt is ${foreignLangEngName} -> User picks Vietnamese)`}\n`;
  prompt += `- Difficulty: ${isHardMode ? 'HARD MODE (High-similarity deceptive traps)' : 'STANDARD'}\n`;

  prompt += `\n[TASK]:\n`;
  prompt += `STEP 1: Generate EXACTLY ${requestCount} distinct traps ('foreignText') in ${foreignLangName} based on Original.\n`;
  prompt += `STEP 2: Translate the exact meaning of each trap into NATURAL VIETNAMESE WITH DIACRITICS ('vietnameseText'). DO NOT copy English/Chinese into 'vietnameseText'. DO NOT swap 'foreignText' and 'vietnameseText'.\n\n`;

  prompt += `[STRICT CONSTRAINTS - MUST OBEY]:\n`;
  if (foreignLang === 'zh') {
    prompt += `1. NO SEMANTIC BLEEDING: 'foreignText' MUST ONLY contain REAL CHINESE (Hanzi) words. NO ENGLISH or Vietnamese inside 'foreignText'.\n`;
  } else {
    prompt += `1. NO SEMANTIC BLEEDING: 'foreignText' MUST ONLY contain REAL ENGLISH words. NO Vietnamese or Chinese inside 'foreignText'.\n`;
  }
  if (displayedDef) {
    prompt += `2. 2D UNIQUENESS & NO SYNONYMS: All ${requestCount} 'foreignText' MUST NOT EQUAL "${term}" AND MUST NOT BE SYNONYMS OF "${term}". All ${requestCount} 'vietnameseText' MUST NOT share ANY individual meaning with "${displayedDef}"${forbiddenExtraMeanings.length > 0 ? ` or "${forbiddenExtraMeanings.join(', ')}"` : ''}. Every distractor MUST be unambiguously WRONG (never create a second valid answer).\n`;
  } else {
    prompt += `2. 2D UNIQUENESS & NO SYNONYMS: All ${requestCount} 'foreignText' MUST NOT EQUAL "${term}" AND MUST NOT BE SYNONYMS OF "${term}". All ${requestCount} 'vietnameseText' MUST be distinct Vietnamese meanings, NOT "${term}".\n`;
  }
  prompt += `3. DICTIONARY WORDS ONLY: Must use REAL, EXISTING ${foreignLangEngName} words/sentences in 'foreignText'.\n`;
  prompt += `4. VIETNAMESE LOCK: 'vietnameseText' MUST BE 100% VIETNAMESE WITH ACCENTS (Tiếng Việt có dấu). STRICTLY PROHIBITED to output English definitions, English words, Chinese characters, or Pinyin in 'vietnameseText'.\n`;
  prompt += `5. ENCODING: Return raw UTF-8 characters. NO \\uXXXX escaping.\n`;
  if (foreignLang === 'zh') {
    prompt += `6. CHARACTER FIREWALL: 'foreignText' MUST BE 100% AUTHENTIC CHINESE CHARACTERS (Hanzi). STRICTLY PROHIBITED to output Pinyin or Romanized spellings. Any a-z letters in 'foreignText' will fail validation.\n`;
  } else {
    prompt += `6. CHARACTER FIREWALL: 'foreignText' MUST BE STANDARD ENGLISH. STRICTLY PROHIBITED to output IPA or phonetic transcriptions (like /.../ or [...]).\n`;
  }
  prompt += `7. DISTINCTNESS BETWEEN TRAPS: The ${requestCount} distractors must have clearly distinct Vietnamese meanings from each other (no duplicate meanings among distractors).\n`;
  if (displayedDef) {
    prompt += `8. ASSERTION: ASSERT(foreignText !== "${term}" && vietnameseText !== "${displayedDef}" && vietnameseText !== foreignText). IF MATCH, REGENERATE.\n\n`;
  } else {
    prompt += `8. ASSERTION: ASSERT(foreignText !== "${term}" && vietnameseText !== foreignText). IF MATCH, REGENERATE.\n\n`;
  }

  // CHỐNG LỘ ĐÁP ÁN THEO HÌNH THỨC (ANTI-LEAK & FORM ALIGNMENT)
  if (!isSentenceType) {
    prompt += `[ANTI-LEAK & FORM ALIGNMENT - VOCABULARY]:\n`;
    if (targetArity === 1) {
      prompt += `- SAME-ARITY LOCK (1-VS-1): Original displayed meaning has EXACTLY 1 concise meaning. EVERY 'vietnameseText' MUST have EXACTLY 1 concise Vietnamese meaning ONLY. DO NOT use commas (,), semicolons (;), or slashes (/) to list multiple meanings.\n`;
    } else if (targetArity === 2) {
      prompt += `- SAME-ARITY LOCK (2-VS-2): Original displayed meaning has EXACTLY 2 meanings separated by ", ". EVERY 'vietnameseText' MUST ALSO contain EXACTLY 2 distinct Vietnamese meanings separated by ", " (e.g., "Nghĩa A, nghĩa B"). NEVER output only 1 meaning and NEVER output 3+ meanings.\n`;
    }
    if (partOfSpeech) {
      prompt += `- SAME PART OF SPEECH: Match the grammatical category "${partOfSpeech}" wherever possible.\n`;
    }
    if (defDisplayWords > 0) {
      prompt += `- LENGTH PARITY: Keep each 'vietnameseText' close in word length to "${displayedDef}" (~${defDisplayWords} Vietnamese words).\n`;
    }
    if (foreignLang === 'zh' && termUnits > 0) {
      prompt += `- FOREIGN SHAPE LOCK (ZH): Original has ${termUnits} Hanzi character(s). Prefer traps with the EXACT SAME character count (${termUnits} Hanzi).\n`;
    } else if (foreignLang === 'en' && termUnits > 0) {
      const casingDesc =
        enCasingStyle === 'upper'
          ? 'ALL UPPERCASE'
          : enCasingStyle === 'capitalized'
            ? 'Capitalized first letter'
            : enCasingStyle === 'lower'
              ? 'lowercase'
              : 'matching casing';
      prompt += `- FOREIGN SHAPE LOCK (EN): Original has ${termUnits} word(s) in ${casingDesc} style. Match word count (${termUnits} word(s)) and letter casing style (${casingDesc}).\n`;
    }
    if (isHardMode) {
      prompt += `- HARD MODE BOOST: Choose highly plausible, near-form or same-domain confusable words that look tempting at first glance, while remaining strictly non-synonymous.\n`;
    }
    prompt += `\n`;
    prompt += buildVocabRoutingSection(term, foreignLang, isHardMode);
  } else {
    prompt += `[ANTI-LEAK & FORM ALIGNMENT - SENTENCE]:\n`;
    prompt += `- CORE TRAP STRATEGY: Keep 70-80% of the original sentence structure/vocabulary and alter only 1-2 core details (subject, tense, negation, action, or antonym).\n`;
    prompt += `- REGISTER & PRONOUN LOCK: Maintain the EXACT same Vietnamese pronouns (xưng hô: tôi/bạn/anh ấy/cô ấy/chúng tôi...) and tone/register as the original meaning.\n`;
    if (sourceEndingPunct || defEndingPunct) {
      const punctDisplay = sourceEndingPunct || defEndingPunct;
      prompt += `- PUNCTUATION LOCK: Match the ending punctuation ("${punctDisplay}") across all distractors (if original is a question, ALL distractors must be questions).\n`;
    }
    prompt += `- LENGTH PARITY (±25%): Keep EVERY distractor sentence within ±25% of the original sentence length so the correct answer never stands out as longest or shortest.\n`;
    if (isHardMode) {
      prompt += `- HARD MODE BOOST: Make only subtle, high-precision semantic or grammatical shifts (tense, direction, degree, negation, or near-confusable object) that require careful reading.\n`;
    }
    prompt += `\n`;
  }

  prompt += `\n[THOUGHT PROCESS]: Điền trường 'reasoning' TRƯỚC TIÊN (Ghi 1 câu ngắn gọn logic tạo bẫy & kiểm tra không trùng nghĩa).\n`;

  if (cardOrText && typeof cardOrText === 'object' && cardOrText.grammar_type) {
    const mp = getFuzzyMicroPrompt(cardOrText, 'quiz');
    if (mp) prompt += `\n[TARGET GRAMMAR]: ${mp}\n`;
  }
  prompt += getLevelContext(mappedLevel, true, foreignLang);

  // Tách riêng mô tả Schema theo ngôn ngữ & Same-Arity để khóa cứng đầu ra 2 cột
  const foreignFieldDesc =
    foreignLang === 'zh'
      ? `Trap in CHINESE (Hanzi only). MUST NOT BE "${term}" or a synonym. STRICTLY NO PINYIN, NO ENGLISH, NO VIETNAMESE, NO UNICODE ESCAPING.`
      : `Trap in ENGLISH only. MUST NOT BE "${term}" or a synonym. STRICTLY NO VIETNAMESE, NO CHINESE, NO IPA OR PHONETIC GUIDES.`;

  const arityHint =
    !isSentenceType && targetArity === 1
      ? ' MUST contain EXACTLY 1 concise meaning (NO commas/slashes).'
      : !isSentenceType && targetArity === 2
        ? ' MUST contain EXACTLY 2 meanings separated by ", ".'
        : '';

  const vietnameseFieldDesc = displayedDef
    ? `Natural VIETNAMESE translation (Tiếng Việt có dấu) of foreignText.${arityHint} MUST NOT overlap in meaning with "${displayedDef}". STRICTLY NO ENGLISH OR CHINESE.`
    : `Natural VIETNAMESE translation (Tiếng Việt có dấu) of foreignText (NOT "${term}").${arityHint} STRICTLY NO ENGLISH OR CHINESE.`;

  const schema = {
    type: 'OBJECT',
    properties: {
      reasoning: { type: 'STRING', description: 'Short reasoning logic.' },
      distractors: {
        type: 'ARRAY',
        description: `Array of EXACTLY ${requestCount} distinct distractors.`,
        items: {
          type: 'OBJECT',
          properties: {
            foreignText: { type: 'STRING', description: foreignFieldDesc },
            vietnameseText: { type: 'STRING', description: vietnameseFieldDesc }
          },
          required: ['foreignText', 'vietnameseText']
        }
      }
    },
    required: ['reasoning', 'distractors']
  };

  // ==========================================================================
  // B. GỌI API & TRẠM GÁC HẬU KỲ 2 CHIỀU (HARD GATEKEEPER + MEANING-ATOM 2D)
  // ==========================================================================
  const res = await callGeminiApi(prompt, schema, apiKey);
  const parsed = safeParseGeminiResult(res);
  const dists = Array.isArray(parsed?.distractors) ? parsed.distractors : [];

  const termKey = normalizeCompareKey(term);
  const textSet = new Set([termKey]);
  const meaningSet = new Set(
    [definition, displayedDef].map((s) => normalizeCompareKey(s)).filter(Boolean)
  );
  const correctDisplayKey = defMeta ? normalizeCompareKey(defMeta.mainText) : '';
  /** @type {Set<string>} */
  const correctAtomSet = new Set(defMeta ? defMeta.allAtomKeys : []);

  /**
   * @type {Array<{
   *   foreignText: string,
   *   vietnameseText: string,
   *   vMeta: ReturnType<typeof splitVocabMeanings> | null,
   *   score: number,
   *   orderIdx: number
   * }>}
   */
  const qualifiedCandidates = [];

  for (let i = 0; i < dists.length; i++) {
    const d = dists[i];
    if (!d || typeof d !== 'object') continue;
    const fText = String(d.foreignText || '').trim();
    const vText = String(d.vietnameseText || '').trim();
    if (!fText || !vText) continue;

    // 1A. Kiểm tra rò rỉ ngôn ngữ & phiên âm ở cột NGOẠI NGỮ (`foreignText`)
    if (foreignLang === 'zh' && hasChineseLeak(fText, term)) {
      console.warn('[Gatekeeper] Rò rỉ Pinyin/Latin/Việt trong foreignText (ZH). Chém bỏ:', fText);
      continue;
    }
    if (foreignLang === 'en' && hasEnglishLanguageLeak(fText)) {
      console.warn('[Gatekeeper] Rò rỉ Việt/CJK/IPA trong foreignText (EN). Chém bỏ:', fText);
      continue;
    }

    // 1B. Kiểm tra rò rỉ ngôn ngữ ở cột NGHĨA TIẾNG VIỆT (`vietnameseText`)
    if (hasVietnameseMeaningLeak(vText, fText, foreignLang, type)) {
      console.warn(
        '[Gatekeeper] Rò rỉ Tiếng Anh/CJK/trùng lặp trong vietnameseText. Chém bỏ:',
        fText,
        '|',
        vText
      );
      continue;
    }

    // 2. Kiểm tra Độc bản 2 chiều chuẩn Unicode NFC (2D Uniqueness Check)
    const fKey = normalizeCompareKey(fText);
    const vKey = normalizeCompareKey(vText);
    if (
      !fKey ||
      !vKey ||
      textSet.has(fKey) ||
      meaningSet.has(vKey) ||
      (vKey === termKey && !VI_LOAN_EXEMPTIONS.has(vKey))
    ) {
      console.warn(
        '[Gatekeeper] Phát hiện trùng lặp Cột mốc/Nội bộ. Chém bỏ bẫy:',
        fText,
        '|',
        vText
      );
      continue;
    }

    // 3. Trạm gác Meaning-Atom 2 chiều (chặn đồng nghĩa cả Normal lẫn Reverse & nghĩa ẩn 3–4)
    const vMeta = !isSentenceType ? splitVocabMeanings(vText, 2) : null;
    if (vMeta) {
      const candDisplayKey = normalizeCompareKey(vMeta.mainText);
      if (correctDisplayKey && candDisplayKey === correctDisplayKey) {
        console.warn('[Gatekeeper] Trùng chuỗi hiển thị 2 nghĩa với đáp án đúng. Chém bỏ:', vText);
        continue;
      }
      if (correctAtomSet.size > 0 && hasAnyKeyInSet(vMeta.allAtomKeys, correctAtomSet)) {
        console.warn(
          '[Gatekeeper] Trùng Meaning-Atom / Đồng nghĩa với đáp án gốc (2 chiều). Chém bỏ:',
          fText,
          '|',
          vText
        );
        continue;
      }
    }

    textSet.add(fKey);
    meaningSet.add(vKey);

    const score = scoreDistractorCandidate(
      { foreignText: fText, vietnameseText: vText, vMeta },
      {
        isSentenceType,
        foreignLang,
        isReverse: Boolean(isReverse),
        targetArity,
        displayedDef,
        termUnits,
        enCasingStyle,
        sourceEndingPunct,
        defEndingPunct,
        sourceTextLen,
        defTextLen
      }
    );

    qualifiedCandidates.push({
      foreignText: fText,
      vietnameseText: vText,
      vMeta,
      score,
      orderIdx: i
    });
  }

  // ==========================================================================
  // C. XẾP HẠNG QUYẾT ĐỊNH (4 -> 3) & LỌC TRÙNG MEANING-ATOM GIỮA CÁC NHIỄU
  // ==========================================================================
  qualifiedCandidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.orderIdx - b.orderIdx;
  });

  /** @type {typeof qualifiedCandidates} */
  const picked = [];
  /** @type {Set<number>} */
  const pickedOrderSet = new Set();
  /** @type {Set<string>} */
  const usedDisplayKeySet = new Set(correctDisplayKey ? [correctDisplayKey] : []);
  /** @type {Set<string>} */
  const usedDistractorAtomSet = new Set();

  // Pass 1 nghiêm ngặt: Không trùng chuỗi hiển thị 2 nghĩa và không giao Meaning-Atom giữa các nhiễu
  for (const cand of qualifiedCandidates) {
    if (picked.length >= safeCount) break;
    if (cand.vMeta) {
      const dKey = normalizeCompareKey(cand.vMeta.mainText);
      if (dKey && usedDisplayKeySet.has(dKey)) continue;
      if (hasAnyKeyInSet(cand.vMeta.atomKeys, usedDistractorAtomSet)) continue;
      if (dKey) usedDisplayKeySet.add(dKey);
      for (const atom of cand.vMeta.atomKeys) {
        if (atom) usedDistractorAtomSet.add(atom);
      }
    }
    picked.push(cand);
    pickedOrderSet.add(cand.orderIdx);
  }

  // Pass 2 mềm: Nới lỏng trùng Meaning-Atom giữa các nhiễu nếu Pass 1 chưa đủ `safeCount`
  if (picked.length < safeCount) {
    for (const cand of qualifiedCandidates) {
      if (picked.length >= safeCount) break;
      if (pickedOrderSet.has(cand.orderIdx)) continue;
      if (cand.vMeta) {
        const dKey = normalizeCompareKey(cand.vMeta.mainText);
        if (dKey && usedDisplayKeySet.has(dKey)) continue;
        if (dKey) usedDisplayKeySet.add(dKey);
      }
      picked.push(cand);
      pickedOrderSet.add(cand.orderIdx);
    }
  }

  // Ánh xạ đầu ra theo chiều hỏi (phần thiếu nếu có sẽ do GameOfflineEngine bù đắp)
  return picked.slice(0, safeCount).map((d) => {
    if (!isReverse) {
      return { text: d.vietnameseText, meaning: d.foreignText };
    }
    return { text: d.foreignText, meaning: d.vietnameseText };
  });
};