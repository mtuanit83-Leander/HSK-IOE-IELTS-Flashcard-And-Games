// ============================================================================
// FILE: src/engines/ai/aiWordGamesEngine.js
// NGUỒN GỐC: Tầng 3 (Engines/AI) — Giải phẫu src/engines/gameAiEngine.js
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 18:24 (GMT+7)
// NHIỆM VỤ: Cụm 3 động cơ AI chuyên trách cho nhóm Mini-Games Ngữ cảnh & Từ vựng:
//           1. `aiDistort`: Sinh lỗi sai tự nhiên cho Spot Mistake (Word/Sentence)
//              kèm tự phục hồi khớp vật lý `wrongWord`, Gatekeeper ngôn ngữ và
//              trả kèm `_tokenUsage`.
//           2. `aiGetNoise`: Sinh từ/chữ nhiễu cho Scramble Hard Mode kèm bộ lọc
//              trùng lặp đa tầng EN/ZH.
//           3. `aiMask`: Sinh câu đục lỗ Cloze Test (phân tầng sư phạm theo cấp
//              độ, giữ gợi ý Tiếng Việt dễ hiểu cho Level 1–4 thay vì ép đồng
//              nghĩa ngoại ngữ ở Chiến lược 3), bổ sung trường `explanation`
//              Tiếng Việt có dấu & `_tokenUsage`, kèm tự chuẩn hóa `[__________]`.
//           Nâng cấp Ver 1.2 (Đọc bậc độ sâu `contentTier: low | middle | high`):
//           - Đọc `card?._contentTier` (fallback `card?.contentTier`, mặc định
//             `'middle'`) trong `aiMask` để tinh chỉnh chiến lược chọn vị trí
//             đục lỗ và độ tinh vi của 3 đáp án nhiễu (Low: cốt lõi/nền tảng,
//             khác nghĩa rõ ràng; Middle: chuẩn trọng tâm cấp độ; High: ưu tiên
//             giới từ/liên từ/chia thì/Word Form/lượng từ/bổ ngữ với bẫy sát
//             hình thái & L1 Interference EN/ZH).
//           - Gắn trường `contentTier` sạch vào đầu ra `aiMask`, giữ nguyên
//             `{ skipPostDelay: true }`, `_tokenUsage`, 3 named exports sạch
//             `tsc` / `Knip` / Radar & 0 `export default` thừa (Cycle-free DAG).
// ============================================================================

import { callGeminiApi } from '../../services/geminiApi.js';
import { IoeDataEngine } from '../pedagogyEngine.js';
import {
  EDGE_PUNCTUATION_REGEX,
  normalizeCompareKey,
  normalizeLevelKey,
  normalizeTopic,
  resolveForeignLang,
  hasEnglishLanguageLeak,
  hasChineseLeak,
  safeParseGeminiResult,
  getLevelContext,
  getFuzzyMicroPrompt
} from './aiLanguageGuard.js';

/** @type {any} */
const SafeIoeDataEngine = IoeDataEngine;

/**
 * Trích xuất bậc cấp độ số (1..9) từ mã cấp độ đã chuẩn hóa (`en_level_4` / `zh_level_2`).
 * @param {string} mappedLevel
 * @returns {number}
 */
const extractMappedLevelNumber = (mappedLevel) => {
  const match = String(mappedLevel || '').match(/([1-9])/);
  return match ? parseInt(match[1], 10) : 4;
};

/**
 * Chuẩn hóa bậc độ sâu kiến thức (`'low' | 'middle' | 'high'`, mặc định `'middle'`).
 * @param {any} rawTier
 * @returns {'low' | 'middle' | 'high'}
 */
const normalizeContentTier = (rawTier) => {
  const clean = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (clean === 'low' || clean === 'high') return clean;
  return 'middle';
};

/**
 * Dựng chỉ thị độ sâu kiến thức (`Low / Middle / High`) cho `aiMask` (*Thẻ gốc + AI Đục lỗ*).
 * @param {'low' | 'middle' | 'high'} contentTier
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} isLowerLevel
 * @returns {string}
 */
const buildClozeTierDirective = (contentTier, safeLang, isLowerLevel) => {
  if (contentTier === 'low') {
    return (
      `\n[BẬC ĐỘ SÂU KIẾN THỨC: LOW (NỀN TẢNG / CẬN DƯỚI)]:\n` +
      `- Vị trí đục lỗ: Chọn từ vựng cốt lõi hoặc điểm ngữ pháp nền tảng rõ ràng, dễ nhận diện nhất trong câu gốc.\n` +
      `- 3 đáp án nhiễu ('distractors'): Cùng từ loại, dùng từ vựng cơ bản ở cận dưới cấp độ, khác nghĩa rõ rệt với ngữ cảnh để người học dễ phân biệt (TUYỆT ĐỐI KHÔNG dùng bẫy đồng nghĩa sát nghĩa hay từ vượt cấp).\n` +
      `- Gợi ý ('hint'): Bản dịch TIẾNG VIỆT CÓ DẤU ngắn gọn, dễ hiểu.\n`
    );
  }

  if (contentTier === 'high') {
    const highSpotHint =
      safeLang === 'zh'
        ? 'ưu tiên đục lỗ lượng từ chuyên biệt, bổ ngữ (kết quả/trạng thái/xu hướng), trợ từ (的/得/地/了/着/过), giới từ (把/被/离/对), liên từ hô ứng hoặc cận nghĩa từ trọng tâm trong câu gốc'
        : isLowerLevel
          ? 'ưu tiên đục lỗ giới từ, liên từ, dạng chia thì/động từ, tính từ vs trạng từ hoặc từ khóa trong cụm quen thuộc của câu gốc (vẫn tránh Idioms vượt cấp C1-C2)'
          : 'ưu tiên đục lỗ giới từ cố định, liên từ học thuật, dạng từ (Word Form), chia thì/khuyết thiếu hoặc từ chốt trong Collocation/Phrasal Verb của câu gốc';
    const highDistractorHint =
      safeLang === 'zh'
        ? '3 đáp án nhiễu phải có độ đánh lừa cao (cận nghĩa từ 近义词, sai trợ từ/lượng từ/giới từ phổ biến của người Việt, hoặc từ cùng cấu tạo/bộ thủ nhưng chắc chắn SAI ngữ cảnh)'
        : '3 đáp án nhiễu phải có độ đánh lừa cao (cùng họ từ khác dạng Word Form, chia sai thì/giới từ dễ nhầm do dịch word-by-word từ Tiếng Việt, hoặc lookalikes/confusables nhưng chắc chắn SAI ngữ pháp/ngữ cảnh)';

    return (
      `\n[BẬC ĐỘ SÂU KIẾN THỨC: HIGH (NÂNG CAO / THỬ THÁCH)]:\n` +
      `- Vị trí đục lỗ: ${highSpotHint}.\n` +
      `- 3 đáp án nhiễu ('distractors'): ${highDistractorHint}.\n`
    );
  }

  return (
    `\n[BẬC ĐỘ SÂU KIẾN THỨC: MIDDLE (CHUẨN TRỌNG TÂM)]:\n` +
    `- Vị trí đục lỗ: Chọn điểm ngữ pháp hoặc từ vựng trọng tâm đúng chuẩn cấp độ mục tiêu trong câu gốc.\n` +
    `- 3 đáp án nhiễu ('distractors'): Cùng từ loại, đúng chuẩn cấp độ, có độ đánh lừa tự nhiên và hợp lý.\n`
  );
};

// ============================================================================
// 1. ĐỘNG CƠ TẠO LỖI SAI TRỰC TUYẾN (SPOT MISTAKE) + GATEKEEPER HẬU KIỂM
// ============================================================================

/**
 * Tạo 1 lỗi chính tả/hình thái từ hoặc lỗi ngữ pháp/ngữ cảnh tinh vi trong câu
 * bằng Gemini AI kèm Gatekeeper kiểm định tồn tại vật lý và rò rỉ ngôn ngữ.
 *
 * @param {string} text
 * @param {string} lang
 * @param {string} type
 * @param {string} apiKey
 * @param {any} [level='']
 * @param {any} [topic='']
 * @param {any} [card=null]
 * @returns {Promise<Record<string, any> | null>}
 */
export const aiDistort = async (
  text,
  lang,
  type,
  apiKey,
  level = '',
  topic = '',
  card = null
) => {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;

  const safeLang = resolveForeignLang(
    { language: card?.language, term: cleanText || card?.term },
    lang,
    level
  );
  const safeTopic = normalizeTopic(topic);
  const mappedLevel = normalizeLevelKey(level, safeLang);
  const levelContext = getLevelContext(mappedLevel, false, safeLang);
  const langStr = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';

  let prompt = '';
  /** @type {Record<string, any>} */
  let schema = {};

  let microPrompt = '';
  if (card) {
    if (card.grammar_type) {
      const mp = getFuzzyMicroPrompt(card, 'spot_mistake');
      if (mp) microPrompt = '\n[MỤC TIÊU NGỮ PHÁP ĐẶC BIỆT]: ' + mp + '\n';
    } else {
      microPrompt =
        '\n[CHẨN ĐOÁN NGỮ PHÁP]: Phân tích cấu trúc cốt lõi (liên từ, giới từ, trật tự từ). Bẻ gãy chính cấu trúc đó thay vì chỉ sai từ vựng.\n';
    }
  }

  let injectedRule = '';
  if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierDistortionRule === 'function') {
    const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
    const dataMode = type === 'word' ? 'vocab' : 'sentence';
    const ruleStr = SafeIoeDataEngine.getMicroTierDistortionRule(
      targetLang,
      dataMode,
      mappedLevel,
      safeTopic
    );
    if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG BÓP MÉO]: ' + ruleStr;
  }

  if (type === 'word') {
    prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
    prompt += `[NHIỆM VỤ]: Tạo 1 lỗi chính tả/hình thái từ tự nhiên.` + microPrompt + injectedRule;
    prompt +=
      `\n[CẤU TRÚC]: Trả về 1 từ duy nhất khác từ gốc. Phần giải thích (explanation) viết bằng Tiếng Việt.` +
      levelContext;
    schema = {
      type: 'OBJECT',
      properties: {
        wrongWord: { type: 'STRING', description: 'THE SINGLE INCORRECT WORD.' },
        explanation: { type: 'STRING', description: 'Brief explanation in Vietnamese.' }
      },
      required: ['wrongWord', 'explanation']
    };
  } else {
    const examples =
      safeLang === 'zh'
        ? `[Ý TƯỞNG BẺ GÃY]: Sai đại từ/giới tính/thì, Đổi tính từ trái nghĩa, Sai trợ từ (的/得/地)/lượng từ, Thay cụm từ biểu cảm, Nhét chữ rác.`
        : `[Ý TƯỞNG BẺ GÃY]: Sai thì/đại từ, Tính từ trái nghĩa, Đảo lộn trật tự cụm cố định, Thêm mạo từ/giới từ thừa.`;

    prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
    prompt += `[NHIỆM VỤ]: Tạo 1 lỗi sai tinh vi (ngữ pháp/ngữ cảnh) trong câu bằng cách THAY THẾ hoặc THÊM TỪ.\n`;
    prompt += `${examples}\n`;
    prompt +=
      `[TRẢ VỀ]: 'wrongWord' phải là sub-string tồn tại vật lý trong 'wrongSentence'. 'explanation' viết bằng Tiếng Việt.` +
      microPrompt +
      injectedRule +
      levelContext;
    schema = {
      type: 'OBJECT',
      properties: {
        wrongSentence: {
          type: 'STRING',
          description: 'THE FULL SENTENCE CONTAINING THE MISTAKE.'
        },
        wrongWord: {
          type: 'STRING',
          description:
            'THE EXACT SUBSTRING THAT IS WRONG (Must physically exist in wrongSentence).'
        },
        correction: {
          type: 'STRING',
          description: 'THE CORRECT WORD OR PHRASE TO REPLACE THE MISTAKE.'
        },
        explanation: { type: 'STRING', description: 'Explanation in Vietnamese.' }
      },
      required: ['wrongSentence', 'wrongWord', 'correction', 'explanation']
    };
  }

  // Giữ nguyên lan truyền lỗi mạng / GLOBAL_PAUSE lên tầng gọi
  const res = await callGeminiApi(prompt, schema, apiKey, { skipPostDelay: true });
  const parsed = safeParseGeminiResult(res);
  if (!parsed) return null;
  const tokenUsage = res?._tokenUsage || res?.tokenMetadata || null;

  // GATEKEEPER HẬU KIỂM CHO AI_DISTORT
  if (type === 'word') {
    const wrongWord = String(parsed.wrongWord || '').trim();
    const explanation = String(parsed.explanation || '').trim();

    if (!wrongWord || normalizeCompareKey(wrongWord) === normalizeCompareKey(cleanText)) {
      console.warn('[Gatekeeper:ai_distort] Từ bóp méo rỗng hoặc trùng từ gốc:', wrongWord);
      return null;
    }
    if (safeLang === 'zh' && hasChineseLeak(wrongWord, cleanText)) {
      console.warn('[Gatekeeper:ai_distort] Rò rỉ Pinyin/Latin ở chế độ từ:', wrongWord);
      return null;
    }
    if (safeLang === 'en' && hasEnglishLanguageLeak(wrongWord)) {
      console.warn('[Gatekeeper:ai_distort] Rò rỉ IPA/ngôn ngữ ở chế độ từ:', wrongWord);
      return null;
    }

    return {
      ...parsed,
      wrongWord,
      explanation: explanation || 'Lỗi chính tả/hình thái từ.',
      _tokenUsage: tokenUsage
    };
  }

  const wrongSentence = String(parsed.wrongSentence || '').trim();
  const rawWrongWord = String(parsed.wrongWord || '').trim();
  const correction = String(parsed.correction || '').trim();
  const explanation = String(parsed.explanation || '').trim();

  if (!wrongSentence || !rawWrongWord) {
    console.warn('[Gatekeeper:ai_distort] Thiếu wrongSentence hoặc wrongWord.');
    return null;
  }

  if (normalizeCompareKey(wrongSentence) === normalizeCompareKey(cleanText)) {
    console.warn('[Gatekeeper:ai_distort] Câu trả về không có thay đổi so với câu gốc.');
    return null;
  }

  // Tự phục hồi độ khớp hoa/thường để đảm bảo wrongWord luôn tồn tại vật lý trong wrongSentence
  let exactWrongWord = rawWrongWord;
  if (!wrongSentence.includes(exactWrongWord)) {
    const lowerIdx = wrongSentence.toLowerCase().indexOf(exactWrongWord.toLowerCase());
    if (lowerIdx !== -1) {
      exactWrongWord = wrongSentence.slice(lowerIdx, lowerIdx + exactWrongWord.length);
    } else {
      console.warn(
        '[Gatekeeper:ai_distort] wrongWord không tồn tại vật lý trong wrongSentence:',
        rawWrongWord
      );
      return null;
    }
  }

  if (correction && normalizeCompareKey(exactWrongWord) === normalizeCompareKey(correction)) {
    console.warn('[Gatekeeper:ai_distort] wrongWord trùng khớp với correction:', exactWrongWord);
    return null;
  }

  if (safeLang === 'zh' && hasChineseLeak(wrongSentence, cleanText)) {
    console.warn('[Gatekeeper:ai_distort] Rò rỉ Pinyin/Latin trong câu sai:', wrongSentence);
    return null;
  }
  if (safeLang === 'en' && hasEnglishLanguageLeak(wrongSentence)) {
    console.warn('[Gatekeeper:ai_distort] Rò rỉ IPA/ngôn ngữ trong câu sai:', wrongSentence);
    return null;
  }

  return {
    ...parsed,
    wrongSentence,
    wrongWord: exactWrongWord,
    correction,
    explanation: explanation || 'Lỗi ngữ pháp hoặc ngữ cảnh trong câu.',
    _tokenUsage: tokenUsage
  };
};

// ============================================================================
// 2. ĐỘNG CƠ SINH RÁC TRỰC TUYẾN (SCRAMBLE NOISE) + GATEKEEPER HẬU KIỂM
// ============================================================================

/**
 * Sinh các chữ cái / chữ Hán / từ vựng nhiễu cho chế độ Hard Mode của Scramble
 * kèm Gatekeeper chặn rò rỉ ngôn ngữ và trùng token với văn bản gốc.
 *
 * @param {string} correctText
 * @param {string} lang
 * @param {string} type
 * @param {string} apiKey
 * @param {number} [count=2]
 * @param {any} [level='']
 * @param {any} [topic='']
 * @param {any} [card=null]
 * @returns {Promise<string[]>}
 */
export const aiGetNoise = async (
  correctText,
  lang,
  type,
  apiKey,
  count = 2,
  level = '',
  topic = '',
  card = null
) => {
  const cleanText = String(correctText || '').trim();
  if (!cleanText) return [];

  const safeCount = Math.max(1, Number(count) || 2);
  const safeLang = resolveForeignLang(
    { language: card?.language, term: cleanText || card?.term },
    lang,
    level
  );
  const safeTopic = normalizeTopic(topic);
  const mappedLevel = normalizeLevelKey(level, safeLang);

  let prompt = '';
  let microPrompt = '';
  if (card) {
    if (card.grammar_type) {
      const mp = getFuzzyMicroPrompt(card, 'scramble');
      if (mp) microPrompt = '\n[TARGET GRAMMAR]: ' + mp + '\n';
    } else {
      microPrompt =
        '\n[CHẨN ĐOÁN NGỮ PHÁP]: Phân tích cấu trúc cốt lõi. Sinh từ rác có thể phá vỡ cấu trúc đó (VD: thừa giới từ, sai liên từ).\n';
    }
  }

  if (type === 'word') {
    if (safeLang === 'zh') {
      prompt = `[NHIỆM VỤ]: Tạo ${safeCount} chữ Hán đơn ngẫu nhiên (cùng bộ thủ hoặc đồng âm, KHÔNG nằm trong từ gốc) với từ gốc: "${cleanText}" để làm nhiễu. CHỈ TRẢ VỀ CHỮ HÁN. BẮT BUỘC Raw UTF-8.`;
    } else {
      prompt = `[NHIỆM VỤ]: Tạo ${safeCount} chữ cái in thường (a-z) ngẫu nhiên làm nhiễu cho từ gốc: "${cleanText}".`;
    }
  } else {
    const langStr = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
    prompt = `Ngữ cảnh: "${cleanText}". Ngôn ngữ: ${langStr}.\n`;
    prompt += `[NHIỆM VỤ]: Tạo ${safeCount} từ vựng rác làm nhiễu (KHÔNG trùng với các từ đã có trong câu gốc).\n`;
    prompt += `[CHIẾN LƯỢC]: CÙNG TỪ LOẠI với các từ trong câu nhưng sai ngữ cảnh, để khi ghép vào sẽ tạo lỗi ngữ pháp.\n\n`;
    if (safeLang === 'zh') prompt += `BẮT BUỘC Raw UTF-8, không dùng \\uXXXX.\n`;
  }

  let injectedRule = '';
  if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierNoiseRule === 'function') {
    const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
    const dataMode = type === 'sentence' ? 'sentence' : 'vocab';
    const ruleStr = SafeIoeDataEngine.getMicroTierNoiseRule(
      targetLang,
      dataMode,
      mappedLevel,
      safeTopic
    );
    if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG RÁC]: ' + ruleStr;
  }

  prompt += microPrompt;
  prompt += injectedRule;
  prompt += getLevelContext(mappedLevel, false, safeLang);

  const schema = {
    type: 'OBJECT',
    properties: {
      noise: {
        type: 'ARRAY',
        items: { type: 'STRING' },
        description: 'ARRAY OF RANDOM OR MISLEADING WORDS/CHARACTERS.'
      }
    },
    required: ['noise']
  };

  const res = await callGeminiApi(prompt, schema, apiKey, { skipPostDelay: true });
  const parsed = safeParseGeminiResult(res);
  const rawNoise = Array.isArray(parsed?.noise) ? parsed.noise : [];

  // GATEKEEPER HẬU KIỂM CHO AI_GETNOISE
  const normalizedSource = normalizeCompareKey(cleanText);
  /** @type {Set<string>} */
  const existingTokenSet = new Set();

  if (safeLang === 'zh') {
    Array.from(cleanText).forEach((ch) => {
      const cleaned = normalizeCompareKey(ch.replace(EDGE_PUNCTUATION_REGEX, ''));
      if (cleaned) existingTokenSet.add(cleaned);
    });
    cleanText.split(/\s+/).forEach((seg) => {
      const cleaned = normalizeCompareKey(seg.replace(EDGE_PUNCTUATION_REGEX, ''));
      if (cleaned) existingTokenSet.add(cleaned);
    });
  } else if (type === 'word') {
    Array.from(cleanText).forEach((ch) => {
      const cleaned = normalizeCompareKey(ch);
      if (cleaned) existingTokenSet.add(cleaned);
    });
  } else {
    cleanText.split(/\s+/).forEach((word) => {
      const cleaned = normalizeCompareKey(word.replace(EDGE_PUNCTUATION_REGEX, ''));
      if (cleaned) existingTokenSet.add(cleaned);
    });
  }

  /** @type {Set<string>} */
  const seenNoise = new Set();
  /** @type {string[]} */
  const validNoise = [];

  for (const item of rawNoise) {
    if (validNoise.length >= safeCount) break;
    let token = item !== null && item !== undefined ? String(item).trim() : '';
    if (!token) continue;

    if (safeLang === 'zh') {
      if (hasChineseLeak(token, cleanText)) continue;
      if (type === 'word' && Array.from(token).length !== 1) continue;
    } else if (type === 'word') {
      token = token.toLowerCase();
      if (!/^[a-z]$/.test(token)) continue;
    } else if (hasEnglishLanguageLeak(token)) {
      continue;
    }

    const stripped = token.replace(EDGE_PUNCTUATION_REGEX, '') || token;
    const tokenKey = normalizeCompareKey(stripped);
    if (!tokenKey) continue;

    if (existingTokenSet.has(tokenKey) || seenNoise.has(tokenKey)) continue;
    if (safeLang === 'zh' && type !== 'word' && normalizedSource.includes(tokenKey)) {
      continue;
    }

    seenNoise.add(tokenKey);
    validNoise.push(token);
  }

  return validNoise.slice(0, safeCount);
};

// ============================================================================
// 3. ĐỘNG CƠ ĐỤC LỖ TRỰC TUYẾN (CLOZE MASK) + PHÂN TẦNG `contentTier` & GATEKEEPER
// ============================================================================

/**
 * Đục lỗ một từ trọng tâm trong câu và sinh 3 phương án nhiễu cho FillBlank
 * (phân tầng sư phạm theo cấp độ & `card._contentTier` Low/Middle/High, bảo toàn
 * gợi ý Tiếng Việt dễ hiểu cho Level 1–4 / bậc Low) kèm tự chuẩn hóa `[__________]`,
 * `explanation` Tiếng Việt & `_tokenUsage`.
 *
 * @param {string} text
 * @param {string} hintFallback
 * @param {string} lang
 * @param {string} apiKey
 * @param {any} [level='']
 * @param {any} [topic='']
 * @param {any} [card=null]
 * @returns {Promise<Record<string, any> | null>}
 */
export const aiMask = async (
  text,
  hintFallback,
  lang,
  apiKey,
  level = '',
  topic = '',
  card = null
) => {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;

  const safeLang = resolveForeignLang(
    { language: card?.language, term: cleanText || card?.term },
    lang,
    level
  );
  const safeTopic = normalizeTopic(topic);
  const mappedLevel = normalizeLevelKey(level, safeLang);
  const levelNum = extractMappedLevelNumber(mappedLevel);
  const isLowerLevel = safeLang === 'zh' ? levelNum <= 2 : levelNum <= 4;
  const contentTier = normalizeContentTier(card?._contentTier ?? card?.contentTier);
  const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
  const langName = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';

  // Chọn chiến lược đục lỗ đồng bộ theo cấp độ và bậc độ sâu `contentTier`
  const rand = Math.floor(Math.random() * 100);
  let strategy = 2;
  if (contentTier === 'low') {
    strategy = rand < 45 ? 2 : 3;
  } else if (contentTier === 'high') {
    if (isLowerLevel) {
      strategy = rand < 70 ? 2 : 1;
    } else {
      strategy = rand < 45 ? 1 : rand < 85 ? 2 : 3;
    }
  } else if (isLowerLevel) {
    // Bậc Middle cấp nhỏ (EN Level 1-4 / ZH HSK 1-2): ưu tiên Ngữ pháp trọng tâm & Từ vựng thực tế
    strategy = rand < 55 ? 2 : 3;
  } else {
    if (rand < 35) strategy = 1;
    else if (rand < 70) strategy = 2;
    else strategy = 3;
  }

  let microPrompt = '';
  if (card) {
    if (card.grammar_type) {
      const mp = getFuzzyMicroPrompt(card, 'fill_blank');
      if (mp) {
        microPrompt = '\n[TARGET GRAMMAR]: ' + mp + '\n';
        strategy = 2;
      }
    } else if (contentTier !== 'low') {
      microPrompt =
        '\n[CHẨN ĐOÁN NGỮ PHÁP]: Ưu tiên đục lỗ vị trí ngữ pháp then chốt (liên từ, giới từ, bổ ngữ) thay vì đục lỗ danh/động từ thông thường.\n';
    }
  }

  let prompt = `[SYSTEM]: CLOZE TEST GENERATOR.\n`;
  prompt += `[NHIỆM VỤ]: Tạo câu hỏi ĐIỀN TỪ VÀO CHỖ TRỐNG từ gốc: "${cleanText}". Nghĩa tham khảo: "${
    hintFallback || ''
  }". Ngôn ngữ đích: ${langName}.\n\n`;

  if (strategy === 1) {
    prompt += `[CHIẾN LƯỢC 1: COLLOCATIONS & CỤM CỐ ĐỊNH]\n`;
    prompt += `- Chỉ thị: Đục lỗ MỘT TỪ DUY NHẤT cấu thành nên một cụm từ cố định hoặc giới từ đi kèm quen thuộc.\n`;
    prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI mà học viên dễ nhầm do thói quen dịch word-by-word.\n`;
    prompt += `- Gợi ý (hint): Dịch nghĩa ngắn gọn, tự nhiên bằng Tiếng Việt có dấu.\n`;
  } else if (strategy === 2) {
    prompt += `[CHIẾN LƯỢC 2: GRAMMAR & COHESION]\n`;
    prompt += `- Chỉ thị: Đục lỗ vị trí ngữ pháp (Giới từ, Mạo từ, Đại từ, Từ nối, Chia thì, Bổ ngữ/Lượng từ).\n`;
    prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI và ĐÚNG CẤP ĐỘ nhưng sai logic/cấu trúc.\n`;
    prompt += `- Gợi ý (hint): Bản dịch Tiếng Việt tự nhiên của câu hoặc gợi ý ngắn gọn bằng Tiếng Việt có dấu.\n`;
  } else if (isLowerLevel || contentTier === 'low') {
    prompt += `[CHIẾN LƯỢC 3: TỪ VỰNG NGỮ CẢNH CẤP CƠ BẢN]\n`;
    prompt += `- Chỉ thị: Đục lỗ Tính từ, Động từ, hoặc Danh từ quen thuộc trong câu.\n`;
    prompt += `- Nhiễu: 3 từ đơn giản, đúng cấp độ, khác nghĩa rõ ràng với ngữ cảnh.\n`;
    prompt += `- Gợi ý (hint): Bản dịch TIẾNG VIỆT CÓ DẤU tự nhiên, dễ hiểu của cả câu (KHÔNG viết gợi ý bằng ngoại ngữ gây khó hiểu).\n`;
  } else {
    prompt += `[CHIẾN LƯỢC 3: PARAPHRASING]\n`;
    prompt += `- Chỉ thị: Đục lỗ Tính từ, Động từ, hoặc Danh từ cốt lõi.\n`;
    prompt += `- Nhiễu: 3 từ hợp lệ ngữ pháp nhưng sai ý nghĩa ngữ cảnh.\n`;
    prompt += `- Gợi ý (hint): Bản dịch Tiếng Việt tự nhiên kèm từ đồng nghĩa (synonym) bằng ${langName} trong ngoặc đơn.\n`;
  }

  prompt += buildClozeTierDirective(contentTier, safeLang, isLowerLevel);

  prompt += `\n[QUY TẮC ĐỤC LỖ]:\n`;
  prompt += `- Thay thế từ bị đục bằng CHÍNH XÁC: "[__________]" (10 dấu gạch dưới).\n`;
  prompt += `- Giữ nguyên dấu câu xung quanh.\n`;
  prompt += `- Trường 'explanation': Giải thích ngắn gọn bằng TIẾNG VIỆT CÓ DẤU vì sao chọn 'targetWord' và vì sao 3 từ nhiễu sai.\n`;
  if (safeLang === 'zh') prompt += `- ABSOLUTELY NO UNICODE ESCAPING. Return raw UTF-8.\n`;

  let injectedRule = '';
  if (SafeIoeDataEngine && typeof SafeIoeDataEngine.getMicroTierClozeRule === 'function') {
    const dataMode = 'sentence';
    const ruleStr = SafeIoeDataEngine.getMicroTierClozeRule(
      targetLang,
      dataMode,
      mappedLevel,
      safeTopic
    );
    if (ruleStr) injectedRule = '\n[ĐỊNH HƯỚNG BỔ SUNG]: ' + ruleStr;
  }

  prompt += microPrompt;
  prompt += injectedRule;
  prompt += getLevelContext(mappedLevel, false, safeLang);

  const schema = {
    type: 'OBJECT',
    properties: {
      displaySentence: {
        type: 'STRING',
        description:
          'THE SENTENCE WITH EXACTLY 10 UNDERSCORES [__________] REPLACING THE TARGET WORD.'
      },
      targetWord: {
        type: 'STRING',
        description: 'THE EXACT CORRECT WORD REMOVED FROM THE SENTENCE.'
      },
      distractors: {
        type: 'ARRAY',
        items: { type: 'STRING' },
        description: 'ARRAY OF 3 WRONG OPTIONS. MUST BE REAL WORDS AT TARGET LEVEL.'
      },
      hint: {
        type: 'STRING',
        description: 'Natural Vietnamese translation/hint with diacritics.'
      },
      explanation: {
        type: 'STRING',
        description:
          'Concise grammar/vocabulary explanation in Vietnamese with diacritics.'
      }
    },
    required: ['displaySentence', 'targetWord', 'distractors', 'hint', 'explanation']
  };

  const res = await callGeminiApi(prompt, schema, apiKey, { skipPostDelay: true });
  const parsed = safeParseGeminiResult(res);
  if (!parsed) return null;
  const tokenUsage = res?._tokenUsage || res?.tokenMetadata || null;

  // TỰ PHỤC HỒI & GATEKEEPER HẬU KIỂM CHO AI_MASK
  let displaySentence = String(parsed.displaySentence || '').trim();
  displaySentence = displaySentence.replace(/\[[\s_]{3,}\]/g, '[__________]');
  if (!displaySentence.includes('[__________]') && /_{4,}/.test(displaySentence)) {
    displaySentence = displaySentence.replace(/_{4,}/, '[__________]');
  }

  const targetWord = String(parsed.targetWord || '').trim();
  const hint = String(parsed.hint || '').trim() || String(hintFallback || '').trim();
  const explanation = String(parsed.explanation || '').trim();

  if (!displaySentence || !displaySentence.includes('[__________]') || !targetWord) {
    console.warn(
      '[Gatekeeper:ai_mask] Câu đục lỗ thiếu [__________] hoặc rỗng targetWord:',
      displaySentence
    );
    return null;
  }

  if (safeLang === 'zh' && hasChineseLeak(targetWord, cleanText)) {
    console.warn('[Gatekeeper:ai_mask] targetWord Tiếng Trung rò rỉ Pinyin/Latin:', targetWord);
    return null;
  }
  if (safeLang === 'en' && hasEnglishLanguageLeak(targetWord)) {
    console.warn('[Gatekeeper:ai_mask] targetWord Tiếng Anh rò rỉ IPA/ngôn ngữ:', targetWord);
    return null;
  }

  const rawDistractors = Array.isArray(parsed.distractors) ? parsed.distractors : [];
  /** @type {Set<string>} */
  const seenKeys = new Set([normalizeCompareKey(targetWord)]);
  /** @type {string[]} */
  const validDistractors = [];

  for (const item of rawDistractors) {
    if (validDistractors.length >= 3) break;
    const dist = item !== null && item !== undefined ? String(item).trim() : '';
    if (!dist) continue;

    if (safeLang === 'zh' && hasChineseLeak(dist, cleanText)) continue;
    if (safeLang === 'en' && hasEnglishLanguageLeak(dist)) continue;

    const distKey = normalizeCompareKey(dist);
    if (!distKey || seenKeys.has(distKey)) continue;

    seenKeys.add(distKey);
    validDistractors.push(dist);
  }

  return {
    ...parsed,
    displaySentence,
    targetWord,
    distractors: validDistractors,
    hint,
    explanation,
    contentTier,
    _tokenUsage: tokenUsage
  };
};