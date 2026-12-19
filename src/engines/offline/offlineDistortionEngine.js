// ============================================================================
// FILE: src/engines/offline/offlineDistortionEngine.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lớp 4 DAG)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:27 (GMT+7)
// NHIỆM VỤ: Chuyên trách Bộ định tuyến Ngữ pháp Offline (`offlineGetGrammarMicroPrompt`)
//           và Động cơ Bóp méo Ngoại tuyến (`offlineDistort`) phục vụ các trò chơi
//           Tìm Lỗi Sai (SpotMistake) & Trắc Nghiệm Hard Mode chiều ngược:
//           1. Định tuyến Micro-Prompt ngữ pháp chuẩn theo `card.grammar_type`.
//           2. Tách bạch rõ 3 đường ống xử lý thuần:
//              - `distortSingleWord`: Bóp méo Từ vựng ZH (thay chữ Hán) & EN (13 quy
//                tắc hình thái không cờ `/g`, đảo 2 ký tự liền kề khác nhau, bảo toàn
//                ALL CAPS như `BUS -> BUSES`).
//              - `distortChineseSentence`: 11 quy tắc bẫy ngữ pháp Hán ngữ (`的/得/地`,
//                `不/没`, `他/她`, `在/是`, `了/过`) + thay chữ Hán dự phòng.
//              - `distortEnglishSentence`: 20 quy tắc ngữ pháp Anh ngữ bảo toàn
//                chữ hoa/thường (`matchEnglishCasing`) + fallback biến đổi đúng 1 token
//                (không biến đổi cả câu tránh lỗi SpotMistake).
// ============================================================================

import { shuffleArray } from '../../utils/helpers.js';
import { MICRO_PROMPTS } from '../microPrompts.js';
import {
  HANZI_REGEX,
  EDGE_PUNCT_REGEX,
  resolveSafeLang,
  matchEnglishCasing
} from './offlineTextUtils.js';

/**
 * @typedef {Object} OfflineDistortionResult
 * @property {string} [wrongSentence]
 * @property {string} wrongWord
 * @property {string} [correction]
 * @property {string} explanation
 */

// ============================================================================
// 1. BẢNG QUY TẮC BÓP MÉO HÌNH THÁI & NGỮ PHÁP EN / ZH
// ============================================================================

/** Ký tự Hán dự phòng khi không khớp quy tắc ngữ pháp cố định */
const ZH_FALLBACK_WRONG_CHARS = ['的', '了', '吗', '吧', '啊', '在', '是', '不', '没'];

/** 13 quy tắc bóp méo chính tả / hậu tố cho Từ vựng Tiếng Anh (0 cờ `/g` tránh lệch lastIndex) */
const EN_WORD_SWAP_RULES = [
  { p: /ss/, r: 's', exp: 'Lỗi thiếu phụ âm kép.' },
  { p: /ll/, r: 'l', exp: 'Lỗi thiếu phụ âm kép.' },
  { p: /mm/, r: 'm', exp: 'Lỗi thiếu phụ âm kép.' },
  { p: /nn/, r: 'n', exp: 'Lỗi thiếu phụ âm kép.' },
  { p: /pp/, r: 'p', exp: 'Lỗi thiếu phụ âm kép.' },
  { p: /ie/, r: 'ei', exp: 'Lỗi đảo nguyên âm (ie/ei).' },
  { p: /ei/, r: 'ie', exp: 'Lỗi đảo nguyên âm (ie/ei).' },
  { p: /tion\b/, r: 'sion', exp: 'Lỗi sai hậu tố (tion/sion).' },
  { p: /sion\b/, r: 'tion', exp: 'Lỗi sai hậu tố (sion/tion).' },
  { p: /ent\b/, r: 'ant', exp: 'Lỗi sai hậu tố (ent/ant).' },
  { p: /ant\b/, r: 'ent', exp: 'Lỗi sai hậu tố (ant/ent).' },
  { p: /ce\b/, r: 'se', exp: 'Lỗi nhầm lẫn c/s ở cuối từ.' },
  { p: /se\b/, r: 'ce', exp: 'Lỗi nhầm lẫn c/s ở cuối từ.' }
];

/** 11 quy tắc bẫy ngữ pháp kinh điển cho Câu văn Tiếng Trung */
const ZH_SENTENCE_RULES = [
  { wrong: '得', correct: '的', exp: 'Dùng sai trợ từ kết cấu (的/得/地).' },
  { wrong: '地', correct: '得', exp: 'Dùng sai trợ từ kết cấu (的/得/地).' },
  { wrong: '的', correct: '地', exp: 'Dùng sai trợ từ kết cấu (的/得/地).' },
  { wrong: '没', correct: '不', exp: 'Dùng sai phó từ phủ định (不/没).' },
  { wrong: '不', correct: '没', exp: 'Dùng sai phó từ phủ định (不/没).' },
  { wrong: '她', correct: '他', exp: 'Dùng sai đại từ nhân xưng.' },
  { wrong: '他', correct: '她', exp: 'Dùng sai đại từ nhân xưng.' },
  { wrong: '是', correct: '在', exp: 'Dùng sai động từ/giới từ.' },
  { wrong: '在', correct: '是', exp: 'Dùng sai động từ/giới từ.' },
  { wrong: '过', correct: '了', exp: 'Dùng sai trợ từ động thái.' },
  { wrong: '了', correct: '过', exp: 'Dùng sai trợ từ động thái.' }
];

/** 20 quy tắc bẫy ngữ pháp cốt lõi cho Câu văn Tiếng Anh */
const EN_SENTENCE_RULES = [
  {
    regex: /\b(an)\b(?=\s+[aeiou])/i,
    wrong: 'a',
    correct: 'an',
    exp: "Đứng trước nguyên âm (a,e,i,o,u) phải dùng mạo từ 'an'."
  },
  {
    regex: /\b(a)\b(?=\s+[bcdfghjklmnpqrstvwxyz])/i,
    wrong: 'an',
    correct: 'a',
    exp: "Đứng trước phụ âm phải dùng mạo từ 'a'."
  },
  { regex: /\b(is)\b/i, wrong: 'are', correct: 'is', exp: "Chủ ngữ số ít đi với 'is'." },
  { regex: /\b(are)\b/i, wrong: 'is', correct: 'are', exp: "Chủ ngữ số nhiều đi với 'are'." },
  { regex: /\b(was)\b/i, wrong: 'were', correct: 'was', exp: "Quá khứ số ít dùng 'was'." },
  { regex: /\b(were)\b/i, wrong: 'was', correct: 'were', exp: "Quá khứ số nhiều dùng 'were'." },
  {
    regex: /\b(he)\b/i,
    wrong: 'him',
    correct: 'he',
    exp: 'Cần dùng Đại từ nhân xưng làm chủ ngữ, không dùng Tân ngữ.'
  },
  {
    regex: /\b(she)\b/i,
    wrong: 'her',
    correct: 'she',
    exp: 'Cần dùng Đại từ nhân xưng làm chủ ngữ, không dùng Tân ngữ.'
  },
  { regex: /\b(in)\b/i, wrong: 'on', correct: 'in', exp: 'Sai giới từ (In/On/At).' },
  { regex: /\b(on)\b/i, wrong: 'in', correct: 'on', exp: 'Sai giới từ (In/On/At).' },
  { regex: /\b(at)\b/i, wrong: 'in', correct: 'at', exp: 'Sai giới từ (In/On/At).' },
  {
    regex: /\b(because)\b/i,
    wrong: 'so',
    correct: 'because',
    exp: 'Sai từ nối chỉ nguyên nhân - kết quả.'
  },
  {
    regex: /\b(but)\b/i,
    wrong: 'and',
    correct: 'but',
    exp: 'Sai từ nối mang nghĩa tương phản.'
  },
  {
    regex: /\b(can)\b/i,
    wrong: 'can to',
    correct: 'can',
    exp: "Sau động từ khuyết thiếu (can, should...) dùng động từ nguyên thể không 'to'."
  },
  {
    regex: /\b(must)\b/i,
    wrong: 'must to',
    correct: 'must',
    exp: "Sau động từ khuyết thiếu dùng nguyên thể không 'to'."
  },
  {
    regex: /\b(has)\b/i,
    wrong: 'have',
    correct: 'has',
    exp: "Sự hòa hợp chủ vị với 'have/has'."
  },
  {
    regex: /\b(have)\b/i,
    wrong: 'has',
    correct: 'have',
    exp: "Sự hòa hợp chủ vị với 'have/has'."
  },
  {
    regex: /\b(good)\b/i,
    wrong: 'well',
    correct: 'good',
    exp: 'Dùng sai từ loại (Tính từ vs Trạng từ).'
  },
  {
    regex: /\b(well)\b/i,
    wrong: 'good',
    correct: 'well',
    exp: 'Dùng sai từ loại (Trạng từ bổ nghĩa cho động từ).'
  },
  {
    regex: /\b(make)\b/i,
    wrong: 'do',
    correct: 'make',
    exp: 'Sai cụm từ cố định (Collocation).'
  }
];

// ============================================================================
// 2. HÀM PHỤ TRỢ NỘI BỘ (TÁCH GỌN TỪNG NHÁNH BÓP MÉO)
// ============================================================================

/**
 * Gắn hậu tố hình thái Tiếng Anh (`s`/`es`) bảo toàn nguyên vẹn định dạng ALL CAPS
 * (VD: `"BUS"` -> `"BUSES"`, `"CAT"` -> `"CATS"`).
 *
 * @param {string} word
 * @param {boolean} [checkEndingS=true]
 * @returns {string}
 */
const appendEnglishMorphSuffix = (word, checkEndingS = true) => {
  const isAllCaps =
    word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word);
  if (checkEndingS && word.toLowerCase().endsWith('s')) {
    return word + (isAllCaps ? 'ES' : 'es');
  }
  return word + (isAllCaps ? 'S' : 's');
};

/**
 * Bóp méo 1 từ đơn (Từ vựng Tiếng Trung hoặc Tiếng Anh).
 *
 * @param {string} cleanText
 * @param {'en' | 'zh'} safeLang
 * @returns {OfflineDistortionResult}
 */
const distortSingleWord = (cleanText, safeLang) => {
  if (safeLang === 'zh') {
    const arr = Array.from(cleanText);
    const validIndices = arr
      .map((char, i) => (HANZI_REGEX.test(char) ? i : -1))
      .filter((i) => i !== -1);

    if (validIndices.length > 0) {
      const idx = validIndices[Math.floor(Math.random() * validIndices.length)];
      const fallbackWrongs = ZH_FALLBACK_WRONG_CHARS.filter((ch) => ch !== arr[idx]);
      const wrongChar =
        fallbackWrongs[Math.floor(Math.random() * fallbackWrongs.length)] || '没';
      arr[idx] = wrongChar;
      return { wrongWord: arr.join(''), explanation: 'Lỗi dùng sai chữ Hán.' };
    }
    return { wrongWord: cleanText + '的', explanation: 'Lỗi thêm chữ thừa.' };
  }

  // Nhánh Từ vựng Tiếng Anh: 13 quy tắc chính tả/hậu tố phổ biến
  const shuffledEn = shuffleArray(EN_WORD_SWAP_RULES);
  for (let i = 0; i < shuffledEn.length; i++) {
    const rule = shuffledEn[i];
    if (rule.p.test(cleanText)) {
      const mutated = cleanText.replace(rule.p, rule.r);
      if (mutated !== cleanText) {
        return { wrongWord: mutated, explanation: rule.exp };
      }
    }
  }

  // Đảo 2 ký tự liền kề KHÁC NHAU (tránh đảo 'oo' thành 'oo')
  const arr = Array.from(cleanText);
  if (arr.length >= 4) {
    /** @type {number[]} */
    const swapCandidates = [];
    for (let i = 1; i <= arr.length - 3; i++) {
      if (arr[i] !== arr[i + 1] && arr[i] !== ' ' && arr[i + 1] !== ' ') {
        swapCandidates.push(i);
      }
    }
    if (swapCandidates.length > 0) {
      const idx = swapCandidates[Math.floor(Math.random() * swapCandidates.length)];
      const temp = arr[idx];
      arr[idx] = arr[idx + 1];
      arr[idx + 1] = temp;
      return { wrongWord: arr.join(''), explanation: 'Lỗi đảo chữ (Typo).' };
    }
  }

  return {
    wrongWord: appendEnglishMorphSuffix(cleanText, true),
    explanation: 'Lỗi hình thái từ.'
  };
};

/**
 * Bóp méo 1 câu văn Tiếng Trung theo 11 quy tắc ngữ pháp Hán ngữ + thay chữ Hán dự phòng.
 *
 * @param {string} cleanText
 * @returns {OfflineDistortionResult}
 */
const distortChineseSentence = (cleanText) => {
  const shuffledRules = shuffleArray(ZH_SENTENCE_RULES);
  for (let i = 0; i < shuffledRules.length; i++) {
    const rule = shuffledRules[i];
    if (cleanText.includes(rule.correct)) {
      return {
        wrongSentence: cleanText.replace(rule.correct, rule.wrong),
        wrongWord: rule.wrong,
        correction: rule.correct,
        explanation: rule.exp
      };
    }
  }

  const arr = Array.from(cleanText);
  const validIndices = arr
    .map((char, i) => (HANZI_REGEX.test(char) ? i : -1))
    .filter((i) => i !== -1);

  if (validIndices.length > 0) {
    const idx = validIndices[Math.floor(Math.random() * validIndices.length)];
    const correctChar = arr[idx];
    const fallbackWrongs = ZH_FALLBACK_WRONG_CHARS.filter((ch) => ch !== correctChar);
    const wrongChar =
      fallbackWrongs[Math.floor(Math.random() * fallbackWrongs.length)] || '没';
    arr[idx] = wrongChar;
    return {
      wrongSentence: arr.join(''),
      wrongWord: wrongChar,
      correction: correctChar,
      explanation: 'Lỗi dùng sai từ vựng tiếng Trung.'
    };
  }

  return {
    wrongSentence: cleanText + '的',
    wrongWord: '的',
    correction: '',
    explanation: 'Lỗi thêm chữ thừa.'
  };
};

/**
 * Bóp méo 1 câu văn Tiếng Anh theo 20 quy tắc ngữ pháp chuẩn (bảo toàn hoa/thường)
 * + fallback biến đổi đúng 1 token giữ nguyên dấu câu biên (chống vỡ tọa độ SpotMistake).
 *
 * @param {string} cleanText
 * @returns {OfflineDistortionResult}
 */
const distortEnglishSentence = (cleanText) => {
  const shuffledRules = shuffleArray(EN_SENTENCE_RULES);
  for (let i = 0; i < shuffledRules.length; i++) {
    const rule = shuffledRules[i];
    const match = cleanText.match(rule.regex);
    if (match) {
      const originalWord = match[0];
      const finalWrong = matchEnglishCasing(originalWord, rule.wrong);
      const finalCorrect = matchEnglishCasing(originalWord, rule.correct);
      return {
        wrongSentence: cleanText.replace(rule.regex, finalWrong),
        wrongWord: finalWrong,
        correction: finalCorrect,
        explanation: rule.exp
      };
    }
  }

  const words = cleanText.split(/\s+/);
  let validIndices = words
    .map((w, i) => (w.replace(EDGE_PUNCT_REGEX, '').length > 4 ? i : -1))
    .filter((i) => i !== -1);

  if (validIndices.length === 0) {
    validIndices = words
      .map((w, i) => (w.replace(EDGE_PUNCT_REGEX, '').length >= 2 ? i : -1))
      .filter((i) => i !== -1);
  }

  if (validIndices.length > 0) {
    const targetIdx = validIndices[Math.floor(Math.random() * validIndices.length)];
    const rawToken = words[targetIdx];
    const correction = rawToken.replace(EDGE_PUNCT_REGEX, '');
    if (correction) {
      const wrongWord = appendEnglishMorphSuffix(correction, true);
      const mutatedWords = [...words];
      mutatedWords[targetIdx] = rawToken.replace(correction, wrongWord);
      return {
        wrongSentence: mutatedWords.join(' '),
        wrongWord,
        correction,
        explanation: 'Lỗi số ít/số nhiều hoặc hình thái từ.'
      };
    }
  }

  // Fallback cuối cùng luôn biến đổi đúng 1 token thay vì cả câu (tránh lỗi SpotMistake)
  const lastIdx = words.length - 1;
  const rawLast = words[lastIdx] || cleanText;
  const lastCore = rawLast.replace(EDGE_PUNCT_REGEX, '') || rawLast;
  const fallbackWrongWord = appendEnglishMorphSuffix(lastCore, false);
  const mutatedFallbackWords = [...words];
  mutatedFallbackWords[lastIdx] = rawLast.replace(lastCore, fallbackWrongWord);

  return {
    wrongSentence: mutatedFallbackWords.join(' '),
    wrongWord: fallbackWrongWord,
    correction: lastCore,
    explanation: 'Lỗi hình thái từ trong câu.'
  };
};

// ============================================================================
// 3. NAMED EXPORTS CHÍNH (SẠCH KNIP — 0 EXPORT THỪA)
// ============================================================================

/**
 * Bộ định tuyến Ngữ pháp Offline (`Offline Grammar Smart Router`):
 * Chọn ngẫu nhiên 1 Micro-Prompt phù hợp với `card.grammar_type` và `gameType`.
 *
 * @param {Record<string, any> | null | undefined} card
 * @param {string} gameType
 * @returns {string}
 */
export const offlineGetGrammarMicroPrompt = (card, gameType) => {
  if (!MICRO_PROMPTS || !card || !gameType) return '';
  let gTypes = card.grammar_type;
  if (!gTypes) return '';
  if (typeof gTypes === 'string') {
    gTypes = gTypes
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }
  if (!Array.isArray(gTypes) || gTypes.length === 0) return '';

  const promptRegistry = /** @type {Record<string, Record<string, any>>} */ (MICRO_PROMPTS);
  const gamePrompts = promptRegistry[gameType];
  if (!gamePrompts) return '';

  const validTypes = gTypes.filter((t) => Boolean(gamePrompts[t]));
  if (validTypes.length === 0) return '';

  const targetType = validTypes[Math.floor(Math.random() * validTypes.length)];
  const selected = gamePrompts[targetType];
  if (selected && typeof selected === 'object') {
    return String(selected.prompt || '');
  }
  return String(selected || '');
};

/**
 * Thuật toán bóp méo ngoại tuyến cho Từ vựng (`type === 'word'`) hoặc Câu văn EN/ZH.
 *
 * @param {any} text
 * @param {any} lang
 * @param {string} type
 * @returns {OfflineDistortionResult}
 */
export const offlineDistort = (text, lang, type) => {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return {
      wrongSentence: '',
      wrongWord: '',
      correction: '',
      explanation: 'Lỗi dữ liệu đầu vào rỗng.'
    };
  }

  const safeLang = resolveSafeLang(lang, cleanText);

  if (type === 'word') {
    return distortSingleWord(cleanText, safeLang);
  }
  if (safeLang === 'zh') {
    return distortChineseSentence(cleanText);
  }
  return distortEnglishSentence(cleanText);
};