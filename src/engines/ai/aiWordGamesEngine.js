// ============================================================================
// FILE: src/engines/ai/aiWordGamesEngine.js
// NGUỒN GỐC: Tầng 3 (Engines/AI) — Giải phẫu src/engines/gameAiEngine.js
// PHIÊN BẢN: Ver 1.3
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 00:35 (GMT+7)
// NHIỆM VỤ: Cụm 3 động cơ AI chuyên trách cho nhóm Mini-Games Ngữ cảnh & Từ vựng:
//           1. `aiDistort`: Sinh lỗi sai tự nhiên cho Spot Mistake (Word/Sentence)
//              kèm tự phục hồi khớp vật lý `wrongWord`, Gatekeeper ngôn ngữ và
//              trả kèm `_tokenUsage`.
//           2. `aiGetNoise`: Sinh từ/chữ nhiễu cho Scramble Hard Mode kèm bộ lọc
//              trùng lặp đa tầng EN/ZH.
//           3. `aiMask`: Sinh câu đục lỗ Cloze Test từ thẻ gốc của người dùng
//              (đọc bậc độ sâu `card?._contentTier`, gợi ý Tiếng Việt dễ hiểu
//              cho cấp 1–4, trả kèm `explanation` Tiếng Việt & `_tokenUsage`).
//           Nâng cấp Ver 1.3 (Tường lửa Sư phạm Lớp 4 cho Card Mode + AI Đục lỗ
//           theo report3.md):
//           - Thứ tự Ưu tiên 3 bậc chọn vị trí đục lỗ Đơn Nghiệm (Safe Cloze
//             Spot Priority): ưu tiên đục điểm ngữ pháp cứng trên câu ngắn,
//             chỉ đục từ nội dung khi có mỏ neo rõ, và ép nhiễu sai cấu trúc
//             nếu bắt buộc đục giới từ vị trí.
//           - Nhúng Blind-Hint Self-Check, Khuôn mẫu Giải thích 3 bước & chuẩn
//             ưu tiên hư từ cố định khi `card?._difficulty === 'hell'`.
//           - Gatekeeper hậu kiểm 0ms trong `aiMask`: Casing Parity Auto-Sync
//             (EN), Hard Synonym Collision Filter (EN/ZH), Post-hoc Rationalization
//             Detector và chặn ký tự `Ø` / dấu câu rìa trên `targetWord` & nhiễu.
//           - Bảo toàn 100% 3/3 named exports (`aiDistort`, `aiGetNoise`, `aiMask`),
//             < 650 dòng, 0 `export default` thừa, sạch `tsc` / `Knip` / Radar.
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

// ============================================================================
// 0. HẰNG SỐ & HELPER TƯỜNG LỬA SƯ PHẠM LỚP 4 (0ms · 0 TOKEN) CHO `aiMask`
// ============================================================================

const ZERO_MARKER_REGEX = /[Øø∅]|^\(\s*none\s*\)$|^zero\s+article$/i;
const EDGE_CLOZE_PUNCT_REGEX = /^[;,.:?!，。；：？！]+|[;,.:?!，。；：？！]+$/;
const HAS_ALPHANUM_REGEX = /[\p{L}\p{N}]/u;

const EN_HARD_SYNONYM_GROUPS = [
  new Set(['although', 'though', 'even though']),
  new Set(['maybe', 'perhaps']),
  new Set(['start', 'begin']),
  new Set(['started', 'began']),
  new Set(['starting', 'beginning']),
  new Set(['big', 'large']),
  new Set(['fast', 'quick']),
  new Set(['quickly', 'rapidly']),
  new Set(['often', 'frequently']),
  new Set(['glad', 'happy']),
  new Set(['sofa', 'couch']),
  new Set(['kids', 'children']),
  new Set(['despite', 'in spite of']),
  new Set(['however', 'nevertheless']),
  new Set(['therefore', 'consequently']),
  new Set(['provided that', 'as long as'])
];

const ZH_HARD_SYNONYM_GROUPS = [
  new Set(['但是', '可是', '不过']),
  new Set(['常常', '经常']),
  new Set(['马上', '立刻']),
  new Set(['因为', '由于']),
  new Set(['如果', '假如', '要是', '倘若', '假使']),
  new Set(['无论', '不管']),
  new Set(['非常', '十分', '极为']),
  new Set(['好在', '幸好', '幸亏']),
  new Set(['不禁', '不由得', '忍不住']),
  new Set(['好容易', '好不容易']),
  new Set(['也罢', '也好']),
  new Set(['无非', '不过']),
  new Set(['必须', '务必']),
  new Set(['而且', '并且'])
];

const EN_PROPER_CAPITALIZED_WORDS = new Set([
  'i', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'english', 'vietnamese', 'chinese',
  'french', 'japanese', 'american', 'british', 'vietnam', 'china', 'london', 'hanoi',
  'paris', 'tet', 'christmas', 'easter', 'sun', 'earth', 'moon'
]);

const POST_HOC_RATIONALIZATION_PATTERNS = [
  /(?:dù|tuy|mặc dù|cho dù)\s+(?:vẫn\s+|đều\s+|cũng\s+)?đúng\s+(?:về\s+)?ngữ\s+pháp/i,
  /không\s+(?:khớp|phù hợp|mô tả đúng)\s+(?:với\s+)?(?:câu\s+ví\s+dụ|ngữ\s+cảnh\s+ví\s+dụ|vị\s+trí[^.]{0,40}thường)/i,
  /so\s+với\s+đáp\s+án\s+(?:tốt|phù\s+hợp|chuẩn|tự\s+nhiên)\s+nhất/i,
  /(?:các\s+)?(?:từ|đáp\s+án|phương\s+án)\s+(?:khác|còn\s+lại|nhiễu)\s+(?:cũng\s+)?(?:có\s+thể\s+|vẫn\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:cả\s+hai|nhiều)\s+(?:đáp\s+án|từ)\s+(?:đều\s+)?(?:đúng|hợp\s+lý)/i,
  /(?:grammatically\s+correct\s+but\s+not\s+the\s+best|also\s+grammatically\s+possible)/i
];

/**
 * Kiểm tra từ/cụm có vi phạm quy tắc gõ phím (chứa `Ø`, dấu câu rìa hoặc thiếu chữ-số).
 * @param {any} text
 * @returns {boolean}
 */
const isInvalidClozeToken = (text) => {
  const clean = String(text || '').trim();
  if (!clean) return true;
  if (ZERO_MARKER_REGEX.test(clean)) return true;
  if (EDGE_CLOZE_PUNCT_REGEX.test(clean)) return true;
  if (!HAS_ALPHANUM_REGEX.test(clean)) return true;
  return false;
};

/**
 * Kiểm tra 2 từ có thuộc cùng nhóm đồng nghĩa thay thế cứng EN/ZH hay không.
 * @param {string} wordA
 * @param {string} wordB
 * @param {'en' | 'zh'} safeLang
 * @returns {boolean}
 */
const isHardSynonymPair = (wordA, wordB, safeLang) => {
  const keyA = normalizeCompareKey(wordA);
  const keyB = normalizeCompareKey(wordB);
  if (!keyA || !keyB || keyA === keyB) return false;
  const groups = safeLang === 'zh' ? ZH_HARD_SYNONYM_GROUPS : EN_HARD_SYNONYM_GROUPS;
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i].has(keyA) && groups[i].has(keyB)) return true;
  }
  return false;
};

/**
 * Kiểm tra lời giải thích có dấu hiệu bào chữa cho câu đa đáp án hay không.
 * @param {string} explanation
 * @returns {boolean}
 */
const hasPostHocRationalization = (explanation) => {
  const text = String(explanation || '').trim();
  if (!text) return false;
  for (let i = 0; i < POST_HOC_RATIONALIZATION_PATTERNS.length; i += 1) {
    if (POST_HOC_RATIONALIZATION_PATTERNS[i].test(text)) return true;
  }
  return false;
};

/**
 * Đồng bộ quy ước viết hoa đầu câu / viết thường giữa câu giữa `targetWord` và `distractors` (EN).
 * @param {string} displaySentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {'en' | 'zh'} safeLang
 * @returns {string[]}
 */
const syncClozeDistractorCasing = (
  displaySentence,
  targetWord,
  distractors,
  safeLang
) => {
  if (safeLang !== 'en' || !Array.isArray(distractors) || distractors.length === 0) {
    return Array.isArray(distractors) ? distractors : [];
  }
  const blankIdx = displaySentence.indexOf('[__________]');
  if (!targetWord || blankIdx === -1) return distractors;

  const prefix = displaySentence.slice(0, blankIdx).trim();
  const isSentenceStart =
    prefix === '' || /[.!?]["'”’)\]]*$/.test(prefix) || /["'“‘]$/.test(prefix);

  if (isSentenceStart && /^[A-Z]/.test(targetWord) && !/^[A-Z]{2,}$/.test(targetWord)) {
    return distractors.map((d) =>
      /^[a-z]/.test(d) ? d.charAt(0).toUpperCase() + d.slice(1) : d
    );
  }

  if (!isSentenceStart && /^[a-z]/.test(targetWord)) {
    return distractors.map((d) => {
      if (!/^[A-Z][a-z]/.test(d)) return d;
      const firstWord = (d.split(/[\s']/)[0] || '').toLowerCase();
      if (EN_PROPER_CAPITALIZED_WORDS.has(firstWord)) return d;
      return d.charAt(0).toLowerCase() + d.slice(1);
    });
  }

  return distractors;
};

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
      `- Vị trí đục lỗ: Chọn điểm ngữ pháp nền tảng rõ ràng hoặc từ cốt lõi có mỏ neo chắc chắn trong câu gốc.\n` +
      `- 3 đáp án nhiễu ('distractors'): Cùng từ loại, dùng từ cơ bản ở cận dưới cấp độ, SAI dứt khoát với ngữ cảnh (TUYỆT ĐỐI KHÔNG dùng từ đồng nghĩa hay từ vượt cấp).\n` +
      `- Gợi ý ('hint'): Bản dịch TIẾNG VIỆT CÓ DẤU ngắn gọn, dễ hiểu.\n`
    );
  }

  if (contentTier === 'high') {
    const highSpotHint =
      safeLang === 'zh'
        ? 'ưu tiên đục lỗ lượng từ chuyên biệt, bổ ngữ (kết quả/trạng thái/xu hướng), trợ từ (的/得/地/了/着/过), giới từ (把/被/离/对), liên từ hô ứng hoặc cận nghĩa từ trọng tâm trong câu gốc'
        : isLowerLevel
          ? 'ưu tiên đục lỗ giới từ cố định, liên từ, dạng chia thì/động từ, tính từ vs trạng từ hoặc từ khóa có mỏ neo rõ trong câu gốc (vẫn tránh Idioms vượt cấp C1-C2)'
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
    `- 3 đáp án nhiễu ('distractors'): Cùng từ loại, đúng chuẩn cấp độ, có độ đánh lừa tự nhiên nhưng chắc chắn SAI khi lắp vào câu.\n`
  );
};

/**
 * Dựng khối Tường lửa Sư phạm Lớp 4 dành riêng cho `aiMask` (Thẻ gốc + AI Đục lỗ):
 * Thứ tự ưu tiên 3 bậc chọn vị trí đục lỗ Đơn Nghiệm, Blind-Hint Self-Check,
 * Casing Parity, Cấm Đồng Nghĩa & Khuôn mẫu Giải thích 3 bước.
 *
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} isHellMode
 * @returns {string}
 */
const buildCardClozeFirewallDirective = (safeLang, isHellMode) => {
  const isZh = safeLang === 'zh';
  let block = `\n[TƯỜNG LỬA SƯ PHẠM LỚP 4 — CHỌN LỖ TRỐNG ĐƠN NGHIỆM TRÊN CÂU THẺ GỐC]:\n`;
  block += `1. THỨ TỰ ƯU TIÊN 3 BẬC KHI CHỌN 'targetWord' TỪ CÂU GỐC (QUAN TRỌNG NHẤT):\n`;
  block += isZh
    ? `   - Ưu tiên 1 (Điểm Ngữ pháp Cứng): Ưu tiên đục trợ từ (的/得/地/了/着/过), lượng từ chuyên biệt (本/件/张/位), phó từ/giới từ cấu trúc (很/没/把/被/离/跟), liên từ hô ứng (因为/所以, 虽然/但是, 只有/才). VD trên câu ngắn "小猫在桌子下边睡觉。", ưu tiên đục "在" (nhiễu 是/有/给) thay vì đục "下边" rồi nhét 上边/旁边.\n`
    : `   - Ưu tiên 1 (Điểm Ngữ pháp Cứng): Ưu tiên đục trợ động từ (am/is/are/was/were/do/does/did/have/has), động từ chia thì có mỏ neo thời gian, mạo từ a/an/the, giới từ cố định (good at, interested in, listen to), liên từ hô ứng (between...and, more...than). VD trên câu ngắn "The cat is under the table.", ưu tiên đục "is" (nhiễu am/are/be) thay vì đục "under" rồi nhét on/in/at.\n`;
  block += `   - Ưu tiên 2 (Từ nội dung có Mỏ neo rõ): Chỉ đục danh từ/động từ/tính từ khi phần còn lại của câu gốc khóa chặt 1 nghĩa duy nhất không thể hiểu sang hướng khác.\n`;
  block += isZh
    ? `   - Ưu tiên 3 (Chốt chặn Nhiễu Sai Cấu trúc): Nếu câu gốc quá ngắn buộc phải đục phương vị từ/từ chỉ định, BẮT BUỘC chọn 3 nhiễu SAI CẤU TRÚC NGỮ PHÁP (VD 的/吗/了) thay vì các phương vị từ cùng hợp lý (上边/下边/旁边).\n`
    : `   - Ưu tiên 3 (Chốt chặn Nhiễu Sai Cấu trúc): Nếu câu gốc quá ngắn buộc phải đục giới từ vị trí (như under), BẮT BUỘC chọn 3 nhiễu SAI CẤU TRÚC NGỮ PHÁP (VD to/for/with/of) thay vì các giới từ vị trí cùng hợp lý (on/in/near).\n`;
  block += `2. BLIND-HINT SELF-CHECK & CẤM ĐỒNG NGHĨA: Tự kiểm tra bằng cách CHE ĐI bản dịch Tiếng Việt ('hint'). Cả 3 'distractors' phải SAI DỨT KHOÁT, TUYỆT ĐỐI CẤM cặp từ đồng nghĩa thay thế được cho nhau (VD ${
    isZh
      ? '但是/可是/不过, 常常/经常, 马上/立刻, 因为/由于, 如果/假如/要是, 无论/不管, 非常/十分'
      : 'although/though, maybe/perhaps, big/large, fast/quick, often/frequently, however/nevertheless'
  }).${
    isZh
      ? ' 100% chữ Hán giản thể, cấm Pinyin và cấm ký tự Ø/dấu câu rìa.\n'
      : ' CASING PARITY: Nếu lỗ trống ở đầu câu, viết hoa chữ cái đầu CẢ 4 phương án; cấm ký tự Ø/dấu câu rìa (; , . : ? !).\n'
  }`;
  if (isHellMode) {
    block += `3. CHẾ ĐỘ ĐỊA NGỤC (1 LƯỢT DUY NHẤT): Ưu tiên tối đa Ưu tiên 1 (đục hư từ/khung cấu trúc đơn nghiệm tuyệt đối) để người chơi không thấy A/B/C/D vẫn có thể suy ra chính xác 1 đáp án duy nhất.\n`;
  }
  block += `${isHellMode ? '4' : '3'}. KHUÔN MẪU GIẢI THÍCH 3 BƯỚC ('explanation' Tiếng Việt có dấu, 2-3 câu): (a) Chỉ rõ mỏ neo có thật trong câu gốc; (b) Chốt quy tắc đúng cho 'targetWord'; (c) Giải thích vì sao 3 'distractors' đều sai dứt khoát. TUYỆT ĐỐI CẤM lời giải thích bào chữa kiểu "dù/tuy đúng ngữ pháp nhưng không khớp ví dụ / không mô tả đúng vị trí thường nằm / so với đáp án tốt nhất".\n`;
  return block;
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
// 3. ĐỘNG CƠ ĐỤC LỖ TRỰC TUYẾN (CLOZE MASK) + TƯỜNG LỬA LỚP 4 & GATEKEEPER 0ms
// ============================================================================

/**
 * Đục lỗ một từ trọng tâm trong câu gốc của người dùng và sinh 3 phương án nhiễu
 * cho FillBlank, tích hợp Tường lửa Sư phạm Lớp 4 (Thứ tự ưu tiên 3 bậc chọn lỗ
 * trống Đơn Nghiệm, Blind-Hint Self-Check, Casing Parity, Hard Synonym Filter,
 * Post-hoc Rationalization Detector & chặn Ø/dấu câu rìa), bậc `contentTier`,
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
  const isHellMode =
    String(card?._difficulty || card?.difficulty || '')
      .trim()
      .toLowerCase() === 'hell';
  const targetLang = safeLang === 'zh' ? 'Chinese' : 'English';
  const langName = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';

  // Chọn chiến lược đục lỗ đồng bộ theo cấp độ, bậc `contentTier` và Hell Mode
  const rand = Math.floor(Math.random() * 100);
  let strategy = 2;
  if (isHellMode) {
    strategy = 2;
  } else if (contentTier === 'low') {
    strategy = rand < 55 ? 2 : 3;
  } else if (contentTier === 'high') {
    if (isLowerLevel) {
      strategy = rand < 75 ? 2 : 1;
    } else {
      strategy = rand < 45 ? 1 : rand < 85 ? 2 : 3;
    }
  } else if (isLowerLevel) {
    strategy = rand < 65 ? 2 : 3;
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
        '\n[CHẨN ĐOÁN NGỮ PHÁP]: Ưu tiên đục lỗ vị trí ngữ pháp cứng (trợ động từ, liên từ, giới từ cố định, trợ từ/lượng từ/bổ ngữ) thay vì từ nội dung tự do.\n';
    }
  }

  let prompt = `[SYSTEM]: CLOZE TEST GENERATOR (SELF-CONTAINED SINGLE-ANSWER).\n`;
  prompt += `[NHIỆM VỤ]: Tạo câu hỏi ĐIỀN TỪ VÀO CHỖ TRỐNG từ câu gốc: "${cleanText}". Nghĩa tham khảo: "${
    hintFallback || ''
  }". Ngôn ngữ đích: ${langName}.\n\n`;

  if (strategy === 1) {
    prompt += `[CHIẾN LƯỢC 1: COLLOCATIONS & CỤM CỐ ĐỊNH]\n`;
    prompt += `- Chỉ thị: Đục lỗ MỘT TỪ DUY NHẤT cấu thành cụm cố định hoặc giới từ đi kèm cố định trong câu gốc.\n`;
    prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI sai dứt khoát do thói quen dịch word-by-word.\n`;
    prompt += `- Gợi ý (hint): Dịch nghĩa ngắn gọn, tự nhiên bằng Tiếng Việt có dấu.\n`;
  } else if (strategy === 2) {
    prompt += `[CHIẾN LƯỢC 2: GRAMMAR & COHESION]\n`;
    prompt += `- Chỉ thị: Đục lỗ vị trí ngữ pháp cứng (Trợ động từ, Chia thì, Mạo từ, Giới từ cố định, Đại từ, Liên từ, Trợ từ/Bổ ngữ/Lượng từ).\n`;
    prompt += `- Nhiễu: 3 đáp án nhiễu CÙNG TỪ LOẠI, ĐÚNG CẤP ĐỘ và SAI DỨT KHOÁT về cấu trúc/logic.\n`;
    prompt += `- Gợi ý (hint): Bản dịch Tiếng Việt tự nhiên của câu gốc.\n`;
  } else if (isLowerLevel || contentTier === 'low') {
    prompt += `[CHIẾN LƯỢC 3: TỪ VỰNG NGỮ CẢNH CẤP CƠ BẢN]\n`;
    prompt += `- Chỉ thị: Đục lỗ từ có mỏ neo ngữ cảnh rõ ràng trong câu gốc (nếu không có mỏ neo từ vựng, quay về Ưu tiên 1 đục điểm ngữ pháp cứng).\n`;
    prompt += `- Nhiễu: 3 từ đơn giản, đúng cấp độ, SAI dứt khoát với ngữ cảnh câu.\n`;
    prompt += `- Gợi ý (hint): Bản dịch TIẾNG VIỆT CÓ DẤU tự nhiên, dễ hiểu của cả câu (KHÔNG viết gợi ý bằng ngoại ngữ).\n`;
  } else {
    prompt += `[CHIẾN LƯỢC 3: PARAPHRASING]\n`;
    prompt += `- Chỉ thị: Đục lỗ Tính từ, Động từ hoặc Danh từ cốt lõi có mỏ neo logic rõ ràng trong câu gốc.\n`;
    prompt += `- Nhiễu: 3 từ cùng từ loại nhưng SAI dứt khoát về ngữ nghĩa/ngữ cảnh.\n`;
    prompt += `- Gợi ý (hint): Bản dịch Tiếng Việt tự nhiên kèm từ gợi ý bằng ${langName} trong ngoặc đơn.\n`;
  }

  prompt += buildClozeTierDirective(contentTier, safeLang, isLowerLevel);
  prompt += buildCardClozeFirewallDirective(safeLang, isHellMode);

  prompt += `\n[QUY TẮC ĐỤC LỖ]:\n`;
  prompt += `- Thay thế từ bị đục bằng CHÍNH XÁC: "[__________]" (10 dấu gạch dưới).\n`;
  prompt += `- Giữ nguyên dấu câu xung quanh, KHÔNG tách dấu câu vào 'targetWord'.\n`;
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
        description: 'THE EXACT CORRECT WORD REMOVED FROM THE SENTENCE (NO Ø, NO EDGE PUNCTUATION).'
      },
      distractors: {
        type: 'ARRAY',
        items: { type: 'STRING' },
        description:
          'ARRAY OF 3 CLEARLY WRONG OPTIONS AT TARGET LEVEL (NO SYNONYMS OF targetWord, MATCH SENTENCE-START CASING).'
      },
      hint: {
        type: 'STRING',
        description: 'Natural Vietnamese translation/hint with diacritics.'
      },
      explanation: {
        type: 'STRING',
        description:
          '3-step Vietnamese explanation (cite anchor -> state rule -> reject 3 distractors; no post-hoc rationalization).'
      }
    },
    required: ['displaySentence', 'targetWord', 'distractors', 'hint', 'explanation']
  };

  const res = await callGeminiApi(prompt, schema, apiKey, { skipPostDelay: true });
  const parsed = safeParseGeminiResult(res);
  if (!parsed) return null;
  const tokenUsage = res?._tokenUsage || res?.tokenMetadata || null;

  // GATEKEEPER HẬU KIỂM 0ms CHO AI_MASK (TƯỜNG LỬA LỚP 4)
  let displaySentence = String(parsed.displaySentence || '').trim();
  displaySentence = displaySentence.replace(/\[[\s_]{3,}\]/g, '[__________]');
  if (!displaySentence.includes('[__________]') && /_{4,}/.test(displaySentence)) {
    displaySentence = displaySentence.replace(/_{4,}/, '[__________]');
  }

  const targetWord = String(parsed.targetWord || '').trim();
  const hint = String(parsed.hint || '').trim() || String(hintFallback || '').trim();
  const explanation = String(parsed.explanation || '').trim();

  if (
    !displaySentence ||
    !displaySentence.includes('[__________]') ||
    isInvalidClozeToken(targetWord)
  ) {
    console.warn(
      '[Gatekeeper:ai_mask] Câu đục lỗ thiếu [__________] hoặc targetWord không hợp lệ:',
      displaySentence,
      targetWord
    );
    return null;
  }

  if (hasPostHocRationalization(explanation)) {
    console.warn('[Gatekeeper:ai_mask] Loại bỏ câu đa nghiệm có lời giải thích bào chữa.');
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
    if (!dist || isInvalidClozeToken(dist)) continue;
    if (isHardSynonymPair(targetWord, dist, safeLang)) continue;

    if (safeLang === 'zh' && hasChineseLeak(dist, cleanText)) continue;
    if (safeLang === 'en' && hasEnglishLanguageLeak(dist)) continue;

    const distKey = normalizeCompareKey(dist);
    if (!distKey || seenKeys.has(distKey)) continue;

    seenKeys.add(distKey);
    validDistractors.push(dist);
  }

  const casingSyncedDistractors = syncClozeDistractorCasing(
    displaySentence,
    targetWord,
    validDistractors,
    safeLang
  );

  return {
    ...parsed,
    displaySentence,
    targetWord,
    distractors: casingSyncedDistractors,
    hint,
    explanation,
    contentTier,
    _tokenUsage: tokenUsage
  };
};