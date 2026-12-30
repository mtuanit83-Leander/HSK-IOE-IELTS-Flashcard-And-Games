// ============================================================================
// FILE: src/engines/exam/guard/fillBlankPedagogyGuard.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam/Guard) — Giải phẫu src/engines/exam/examLanguageGuard.js
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 18:00 (GMT+7)
// NHIỆM VỤ: Động cơ Tường lửa Sư phạm Lớp 3 (0ms · 0 Token) chuyên trách cho
//           Game Điền Từ & câu hỏi Cloze Khảo thí (Cycle-free DAG Lớp 2):
//           1. Bù & làm sạch `distractors` phân tầng 9 cấp CEFR / HSK 3.0 qua
//              `ensureFillBlankDistractors` (đã vá dứt điểm nhánh `zh` trong
//              `pickTieredEmergencyDistractors` cùng kho cứu hộ vị trí EN).
//           2. Thẩm định toàn diện câu hỏi `fill_blank` qua `validateFillBlankQuestion`:
//              - Chống ký tự `Ø`, dấu câu rìa & câu thiếu lỗ trống `[__________]`.
//              - Post-hoc Rationalization Detector & False Grammar Claim Detector
//                (chặn lời giải thích bào chữa hoặc giảng sai `'in here'`/`'different to'`).
//              - Hard Synonym Collision Guard (16 nhóm EN · 14 nhóm ZH).
//              - Valid-Phrase Distractor Guard (`in here`/`in there`, `different to`,
//                `Will`/`Do` trong `Shall we`).
//              - Polarity Collision Guard (16 cặp EN · 7 cặp ZH, khóa mỏ neo cực tính).
//              - Over-Level Distractor Morphology Guard theo `data.grammarTopicId`.
//              - Casing Parity Auto-Sync (đồng bộ hoa/thường đầu & giữa câu EN).
//           (2 named exports khớp 1:1 với examStructureValidator.js & Facade,
//            tiêu thụ đủ 23/23 exports từ fillBlankDictionaries.js, 0 export
//            default thừa, sạch tsc / Knip / Radar).
// ============================================================================

import { OfflineDistractorEngine } from '../../../utils/offlineDistractor.js';
import { GameAlgoEngine } from '../../gameOfflineEngine.js';
import { normalizeCompare } from '../examChoiceShuffler.js';
import {
  EN_BASIC_PREPOSITIONS,
  ZERO_MARKER_REGEX,
  EDGE_CLOZE_PUNCT_REGEX,
  HAS_ALPHANUM_LETTER_REGEX,
  EN_PROPER_CAPITALIZED_WORDS,
  EN_HARD_SYNONYM_GROUPS,
  ZH_HARD_SYNONYM_GROUPS,
  EN_POLARITY_PAIRS,
  ZH_POLARITY_PAIRS,
  EN_POLARITY_ANCHOR_REGEX,
  EN_LEADING_INTERJECTION_REGEX,
  ZH_POLARITY_ANCHOR_REGEX,
  POST_HOC_RATIONALIZATION_PATTERNS,
  EN_LOCATION_DEICTIC_TARGETS,
  EN_VALID_LOCATION_PHRASES,
  EN_SHALL_WE_VALID_AUX,
  FALSE_GRAMMAR_CLAIM_PATTERNS,
  EN_BASE_TO_PAST_IRREGULAR,
  EN_ALWAYS_PAST_OR_FUTURE_AUX,
  EN_WAS_WERE_AUX,
  EN_DOES_AUX,
  EN_VERB_FRAME_BEFORE_BLANK_REGEX,
  EN_PLURAL_OR_POSSESSIVE_TOPIC_REGEX
} from './fillBlankDictionaries.js';
import {
  CJK_REGEX,
  CURLY_APOSTROPHE_REGEX,
  normalizeClozeWord,
  resolveGuardLevelNumber
} from './examTextRules.js';

// ============================================================================
// 1. CÁC HÀM THẨM ĐỊNH ĐƠN NGHIỆM & HÌNH THÁI CLOZE (0ms · 0 TOKEN)
// ============================================================================

/**
 * Kiểm tra một từ/cụm có vi phạm quy tắc gõ phím FillBlank (chứa Ø, rỗng hoặc dấu câu rìa).
 * @param {any} text
 * @returns {boolean}
 */
const isInvalidFillBlankToken = (text) => {
  const clean = String(text || '').trim();
  if (!clean) return true;
  if (ZERO_MARKER_REGEX.test(clean)) return true;
  if (EDGE_CLOZE_PUNCT_REGEX.test(clean)) return true;
  if (!HAS_ALPHANUM_LETTER_REGEX.test(clean)) return true;
  return false;
};

/**
 * Kiểm tra 2 từ có rơi vào cùng 1 nhóm đồng nghĩa thay thế cứng hay không.
 * @param {any} wordA
 * @param {any} wordB
 * @param {'en' | 'zh'} targetLang
 * @returns {boolean}
 */
const isHardSynonymCollision = (wordA, wordB, targetLang) => {
  const keyA = normalizeCompare(wordA);
  const keyB = normalizeCompare(wordB);
  if (!keyA || !keyB || keyA === keyB) return false;
  const groups = targetLang === 'zh' ? ZH_HARD_SYNONYM_GROUPS : EN_HARD_SYNONYM_GROUPS;
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i].has(keyA) && groups[i].has(keyB)) return true;
  }
  return false;
};

/**
 * Kiểm tra 2 từ có phải cặp đối cực Khẳng định <-> Phủ định hay không.
 * @param {any} wordA
 * @param {any} wordB
 * @param {'en' | 'zh'} targetLang
 * @returns {boolean}
 */
const isPolarityOppositePair = (wordA, wordB, targetLang) => {
  const a = normalizeClozeWord(wordA);
  const b = normalizeClozeWord(wordB);
  if (!a || !b || a === b) return false;
  const pairs = targetLang === 'zh' ? ZH_POLARITY_PAIRS : EN_POLARITY_PAIRS;
  for (let i = 0; i < pairs.length; i += 1) {
    const [posList, negList] = pairs[i];
    if (
      (posList.includes(a) && negList.includes(b)) ||
      (negList.includes(a) && posList.includes(b))
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Kiểm tra câu có mỏ neo cực tính (bối cảnh 2 câu/vế tương phản hoặc tín hiệu khóa khẳng/phủ định)
 * giúp giải thích đơn nghiệm khi 4 phương án có cặp đối cực hay không.
 * @param {string} displaySentence
 * @param {'en' | 'zh'} targetLang
 * @returns {boolean}
 */
const hasPolarityAnchorInSentence = (displaySentence, targetLang) => {
  const raw = String(displaySentence || '')
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .trim();
  if (!raw) return false;

  if (targetLang === 'zh') {
    if (ZH_POLARITY_ANCHOR_REGEX.test(raw)) return true;
    const withoutTail = raw.replace(/[。！？；，]+$/, '').trim();
    return /[，；。！？]/.test(withoutTail);
  }

  if (EN_POLARITY_ANCHOR_REGEX.test(raw)) return true;

  // Bỏ thán từ ngắn ở đầu câu ("Look! He [___] a nurse.") trước khi kiểm tra cấu trúc 2 câu
  const stripped = raw
    .replace(EN_LEADING_INTERJECTION_REGEX, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (/[.!?;—–]/.test(stripped)) {
    const clauses = stripped
      .split(/[.!?;—–]+/)
      .map((part) => part.trim())
      .filter((part) => part.split(/\s+/).filter(Boolean).length >= 2);
    if (clauses.length >= 2) return true;
  }

  return false;
};

/**
 * Polarity Collision Guard (0ms): Đánh rớt câu đơn cụt thiếu mỏ neo cực tính nhưng
 * lại chứa cặp đối cực Khẳng định–Phủ định giữa `targetWord` và bất kỳ `distractor` nào.
 * @param {string} displaySentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {'en' | 'zh'} targetLang
 * @returns {string} Chuỗi distractor đối cực vi phạm (hoặc `''` nếu hợp lệ)
 */
const findUnanchoredPolarityCollision = (
  displaySentence,
  targetWord,
  distractors,
  targetLang
) => {
  if (!Array.isArray(distractors) || distractors.length === 0) return '';
  if (hasPolarityAnchorInSentence(displaySentence, targetLang)) return '';
  for (let i = 0; i < distractors.length; i += 1) {
    if (isPolarityOppositePair(targetWord, distractors[i], targetLang)) {
      return distractors[i];
    }
  }
  return '';
};

/**
 * Kiểm tra lời giải thích có chứa dấu hiệu bào chữa cho câu hỏi đa đáp án hay không.
 * @param {any} explanation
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
 * False Grammar Claim Detector (0ms): Đánh rớt câu hỏi có lời giải thích khẳng định
 * sai kiến thức rằng cụm đúng ngữ pháp bản ngữ (`in here`, `in there`, `different to`)
 * là "sai ngữ pháp".
 * @param {any} explanation
 * @returns {boolean}
 */
const hasFalseGrammarClaim = (explanation) => {
  const text = String(explanation || '')
    .replace(CURLY_APOSTROPHE_REGEX, "'")
    .trim();
  if (!text) return false;
  for (let i = 0; i < FALSE_GRAMMAR_CLAIM_PATTERNS.length; i += 1) {
    if (FALSE_GRAMMAR_CLAIM_PATTERNS[i].test(text)) return true;
  }
  return false;
};

/**
 * Valid-Phrase Distractor Guard (0ms · 0 Token): Kiểm tra `distractor` có phải là cụm/từ
 * ĐÚNG NGỮ PHÁP bản ngữ gây đa đáp án cho `targetWord` / `grammarTopicId` hay không.
 * @param {any} targetWord
 * @param {any} distractor
 * @param {'en' | 'zh'} targetLang
 * @param {string} [grammarTopicId='']
 * @param {string} [displaySentence='']
 * @returns {boolean}
 */
const isValidPhraseDistractorCollision = (
  targetWord,
  distractor,
  targetLang,
  grammarTopicId = '',
  displaySentence = ''
) => {
  if (targetLang !== 'en') return false;
  const tw = normalizeClozeWord(targetWord);
  const dist = normalizeClozeWord(distractor);
  const topicId = String(grammarTopicId || '').trim().toLowerCase();
  if (!tw || !dist || tw === dist) return false;

  // 1. Vị trí phòng & here / there / over there: 'in here' & 'in there' đúng ngữ pháp bản ngữ
  if (
    (EN_LOCATION_DEICTIC_TARGETS.has(tw) || topicId === 'en2_l_room_location') &&
    EN_VALID_LOCATION_PHRASES.has(dist)
  ) {
    return true;
  }

  // 2. So sánh 'different from': 'different to' đúng trong Tiếng Anh–Anh (Cambridge)
  const dsNorm = normalizeClozeWord(displaySentence);
  if (
    ((tw === 'different from' || topicId === 'en4_m_as_different_from') &&
      dist === 'different to') ||
    (tw === 'from' &&
      dist === 'to' &&
      (topicId === 'en4_m_as_different_from' || /\bdifferent\s+\[__________\]/i.test(dsNorm)))
  ) {
    return true;
  }

  // 3. Đề xuất 'Shall we + V?': 'Will' và 'Do' đều tạo câu hỏi đúng ngữ pháp
  const isShallWeContext =
    tw === 'shall' &&
    (topicId === 'en3_h_shall_we' || /\[__________\]\s+we\b/i.test(dsNorm));
  if (isShallWeContext && EN_SHALL_WE_VALID_AUX.has(dist)) {
    return true;
  }

  return false;
};

/**
 * Suy luận các dạng gốc động từ có thể có từ `targetWord` (hỗ trợ cả V-bare lẫn V-ing như
 * `flying -> fly`, `swimming -> swim`, `riding -> ride`).
 * @param {string} rawWord
 * @returns {string[]}
 */
const inferEnglishBaseVerbs = (rawWord) => {
  const w = normalizeClozeWord(rawWord);
  if (!/^[a-z]{2,}$/.test(w)) return [];
  /** @type {Set<string>} */
  const bases = new Set([w]);
  if (w.endsWith('ing') && w.length >= 5) {
    const stem = w.slice(0, -3);
    bases.add(stem);
    bases.add(`${stem}e`);
    if (stem.length >= 3 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) {
      bases.add(stem.slice(0, -1));
    }
  }
  return Array.from(bases);
};

/**
 * Kiểm tra `cand` có phải là dạng chia Quá khứ đơn (`-ed / -d / -ied` hoặc V2 bất quy tắc)
 * của `baseVerb` hay không.
 * @param {string} baseVerb
 * @param {string} cand
 * @returns {boolean}
 */
const isPastInflectionOf = (baseVerb, cand) => {
  if (!baseVerb || !cand || baseVerb === cand) return false;
  if (EN_BASE_TO_PAST_IRREGULAR[baseVerb] === cand) return true;
  if (cand === `${baseVerb}ed`) return true;
  if (baseVerb.endsWith('e') && cand === `${baseVerb}d`) return true;
  if (/[^aeiou]y$/.test(baseVerb) && cand === `${baseVerb.slice(0, -1)}ied`) return true;
  if (
    /^[a-z]*[aeiou][bcdfghklmnprstvz]$/.test(baseVerb) &&
    cand === `${baseVerb}${baseVerb.slice(-1)}ed`
  ) {
    return true;
  }
  return false;
};

/**
 * Kiểm tra `cand` có phải là dạng chia ngôi 3 số ít (`-s / -es / -ies`) của `baseVerb` hay không.
 * @param {string} baseVerb
 * @param {string} cand
 * @returns {boolean}
 */
const isThirdPersonSInflectionOf = (baseVerb, cand) => {
  if (!baseVerb || !cand || baseVerb === cand) return false;
  if (cand === `${baseVerb}s`) return true;
  if (/(?:s|sh|ch|x|z|o)$/.test(baseVerb) && cand === `${baseVerb}es`) return true;
  if (/[^aeiou]y$/.test(baseVerb) && cand === `${baseVerb.slice(0, -1)}ies`) return true;
  return false;
};

/**
 * Over-Level Distractor Morphology Guard (0ms · 0 Token):
 * Đọc `(levelNum, tier)` trực tiếp từ `grammarTopicId` (`/^en([1-9])_([lmh])_/i`) để
 * đánh rớt tức thì các đáp án nhiễu vượt cấp:
 * - Bậc cấm Quá khứ đơn V thường (`en1_l/m/h`, `en2_l/m`): chặn `did/didn't/will/won't`,
 *   `was/were` (ở `en1_*` & `en2_l`), và biến thể Quá khứ `-ed`/V2 từ `targetWord` (VD: `opened`, `swam`).
 * - Bậc cấm chia động từ ngôi 3 số ít (`en1_l/m/h`, `en2_l`): chặn `does/doesn't` và
 *   biến thể `-s/-es/-ies` từ động từ `targetWord` trong khung động từ (VD: `Don't [open]` + `opens`,
 *   `[Touch] your hair!` + `Touches`, `flying` + `flies`, `Swimming` + `Swims`),
 *   bảo toàn an toàn 100% cho `en2_l_possessive_s` (`Tom's`/`Toms`) và số nhiều `How many` (`clocks`/`clock`).
 *
 * @param {string} displaySentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {string} grammarTopicId
 * @returns {string} Lý do từ chối (hoặc `''` nếu hợp lệ)
 */
const detectOverLevelMorphologyDistractor = (
  displaySentence,
  targetWord,
  distractors,
  grammarTopicId
) => {
  const topicId = String(grammarTopicId || '').trim().toLowerCase();
  const match = topicId.match(/^en([1-9])_([lmh])_/);
  if (!match || !Array.isArray(distractors) || distractors.length === 0) return '';

  const levelNum = parseInt(match[1], 10);
  const tier = match[2];
  const forbidPastVerb = levelNum === 1 || (levelNum === 2 && (tier === 'l' || tier === 'm'));
  const forbidWasWere = levelNum === 1 || (levelNum === 2 && tier === 'l');
  const forbidThirdPersonS = levelNum === 1 || (levelNum === 2 && tier === 'l');
  if (!forbidPastVerb && !forbidThirdPersonS) return '';

  const dsNorm = normalizeClozeWord(displaySentence);
  const twNorm = normalizeClozeWord(targetWord);
  const baseVerbs = inferEnglishBaseVerbs(twNorm);
  const blankIdx = dsNorm.indexOf('[__________]');
  const prefixBeforeBlank = blankIdx >= 0 ? dsNorm.slice(0, blankIdx).trim() : '';
  const isVerbSlotContext =
    blankIdx === 0 ||
    prefixBeforeBlank === '' ||
    EN_VERB_FRAME_BEFORE_BLANK_REGEX.test(prefixBeforeBlank) ||
    twNorm.endsWith('ing');
  const canCheckThirdPersonS =
    forbidThirdPersonS &&
    baseVerbs.length > 0 &&
    !twNorm.includes("'") &&
    !twNorm.endsWith('s') &&
    !EN_PLURAL_OR_POSSESSIVE_TOPIC_REGEX.test(topicId) &&
    isVerbSlotContext;

  for (let i = 0; i < distractors.length; i += 1) {
    const distRaw = String(distractors[i] || '').trim();
    const distNorm = normalizeClozeWord(distRaw);
    if (!distNorm) continue;

    const tokens = distNorm.split(/[^a-z']+/).filter(Boolean);
    for (let t = 0; t < tokens.length; t += 1) {
      const tok = tokens[t];
      if (forbidPastVerb && EN_ALWAYS_PAST_OR_FUTURE_AUX.has(tok) && !twNorm.includes(tok)) {
        return `Ảo giác vượt cấp (${topicId}): Nhiễu '${distRaw}' dùng trợ động từ quá khứ/tương lai '${tok}'.`;
      }
      if (forbidWasWere && EN_WAS_WERE_AUX.has(tok) && !twNorm.includes(tok)) {
        return `Ảo giác vượt cấp (${topicId}): Nhiễu '${distRaw}' dùng quá khứ to be '${tok}'.`;
      }
      if (forbidThirdPersonS && EN_DOES_AUX.has(tok) && !twNorm.includes(tok)) {
        return `Ảo giác vượt cấp (${topicId}): Nhiễu '${distRaw}' dùng trợ động từ ngôi 3 '${tok}'.`;
      }
    }

    if (forbidPastVerb && baseVerbs.length > 0 && /^[a-z]+$/.test(distNorm)) {
      for (let b = 0; b < baseVerbs.length; b += 1) {
        if (isPastInflectionOf(baseVerbs[b], distNorm)) {
          return `Ảo giác vượt cấp (${topicId}): Nhiễu '${distRaw}' chia Quá khứ đơn từ '${baseVerbs[b]}'.`;
        }
      }
    }

    if (canCheckThirdPersonS && /^[a-z]+$/.test(distNorm)) {
      for (let b = 0; b < baseVerbs.length; b += 1) {
        if (isThirdPersonSInflectionOf(baseVerbs[b], distNorm)) {
          return `Ảo giác vượt cấp (${topicId}): Nhiễu '${distRaw}' chia ngôi 3 số ít từ '${baseVerbs[b]}'.`;
        }
      }
    }
  }

  return '';
};

/**
 * Đồng bộ quy ước viết hoa đầu câu / viết thường giữa câu giữa `targetWord` và `distractors`
 * (chống 100% lộ đáp án viết hoa ở Tiếng Anh, bảo toàn `I`, `I'm`, thứ/tháng & tên riêng).
 * @param {string} displaySentence
 * @param {string} targetWord
 * @param {string[]} distractors
 * @param {'en' | 'zh'} targetLang
 * @returns {string[]}
 */
const syncFillBlankDistractorCasing = (
  displaySentence,
  targetWord,
  distractors,
  targetLang
) => {
  if (targetLang !== 'en' || !Array.isArray(distractors) || distractors.length === 0) {
    return Array.isArray(distractors) ? distractors : [];
  }
  const ds = String(displaySentence || '').trim();
  const tw = String(targetWord || '').trim();
  const blankIdx = ds.indexOf('[__________]');
  if (!tw || blankIdx === -1) return distractors;

  const prefix = ds.slice(0, blankIdx).trim();
  const isSentenceStart =
    prefix === '' || /[.!?]["'”’)\]]*$/.test(prefix) || /["'“‘]$/.test(prefix);

  // Đầu câu + targetWord viết hoa kiểu Sentence-Case -> viết hoa chữ đầu mọi distractor thường
  if (isSentenceStart && /^[A-Z]/.test(tw) && !/^[A-Z]{2,}$/.test(tw)) {
    return distractors.map((d) => {
      const clean = String(d || '').trim();
      if (/^[a-z]/.test(clean)) {
        return clean.charAt(0).toUpperCase() + clean.slice(1);
      }
      return clean;
    });
  }

  // Giữa câu + targetWord viết thường -> hạ chữ thường đầu các distractor bị AI viết hoa nhầm
  if (!isSentenceStart && /^[a-z]/.test(tw)) {
    return distractors.map((d) => {
      const clean = String(d || '').trim();
      if (!/^[A-Z][a-z]/.test(clean)) return clean;
      const firstWord = (clean.split(/[\s']/)[0] || '').toLowerCase();
      if (EN_PROPER_CAPITALIZED_WORDS.has(firstWord)) return clean;
      return clean.charAt(0).toLowerCase() + clean.slice(1);
    });
  }

  return distractors;
};

/**
 * Chọn bộ từ cứu hộ phân tầng theo đúng cấp độ CEFR / HSK 3.0 cho FillBlank.
 * @param {'en' | 'zh'} targetLang
 * @param {number} levelNum
 * @param {string} targetWord
 * @returns {string[]}
 */
const pickTieredEmergencyDistractors = (targetLang, levelNum, targetWord) => {
  if (targetLang === 'zh') {
    if (levelNum <= 2) return ['很', '也', '都', '在', '和'];
    if (levelNum <= 4) return ['因为', '但是', '已经', '非常', '如果'];
    return ['虽然', '然而', '因此', '尽管', '否则'];
  }

  const lowerTarget = normalizeClozeWord(targetWord);
  if (EN_LOCATION_DEICTIC_TARGETS.has(lowerTarget)) {
    return ['at here', 'at there', 'to there', 'in over there', 'at over there'];
  }
  if (EN_BASIC_PREPOSITIONS.has(lowerTarget)) {
    return ['in', 'on', 'at', 'with', 'from', 'to'];
  }
  if (levelNum <= 2) return ['happy', 'big', 'good', 'play', 'book'];
  if (levelNum <= 4) return ['always', 'often', 'before', 'after', 'really'];
  if (levelNum <= 6) return ['because', 'usually', 'during', 'instead', 'already'];
  return ['however', 'although', 'therefore', 'nevertheless', 'whereas'];
};

// ============================================================================
// 2. CỔNG XUẤT PUBLIC & SHARED: BÙ NHIỄU PHÂN TẦNG & KIỂM ĐỊNH CLOZE LỚP 3
// ============================================================================

/**
 * Bù & làm sạch mảng `distractors` cho FillBlank:
 * - Khử trùng NFC, loại bỏ `targetWord`, chặn `Ø` / dấu câu rìa, chặn cặp đồng nghĩa cứng,
 *   chặn cụm đúng ngữ pháp bản ngữ (`in here`/`in there`/`different to`/`Will`/`Do`)
 *   & chặn cặp đối cực Khẳng–Phủ định khi câu đơn thiếu mỏ neo cực tính.
 * - Phân tầng cứu hộ chuẩn 9 cấp CEFR / HSK 3.0 (ưu tiên cùng nhóm vị trí / giới từ cơ bản
 *   và bỏ qua sinh nhiễu offline khi `localDeck` rỗng).
 * - Đồng bộ viết hoa đầu câu nếu truyền kèm `displaySentence`.
 *
 * @param {any} rawDistractors
 * @param {string} targetWord
 * @param {'en' | 'zh'} targetLang
 * @param {any[]} [localDeck=[]]
 * @param {any} [level=null]
 * @param {string} [displaySentence='']
 * @returns {string[]}
 */
export const ensureFillBlankDistractors = (
  rawDistractors,
  targetWord,
  targetLang,
  localDeck = [],
  level = null,
  displaySentence = ''
) => {
  const safeLang = targetLang === 'zh' ? 'zh' : 'en';
  const targetKey = normalizeCompare(targetWord);
  const seen = new Set(targetKey ? [targetKey] : []);
  /** @type {string[]} */
  const cleanList = [];
  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);
  const blockUnanchoredPolarity =
    Boolean(displaySentence) && !hasPolarityAnchorInSentence(displaySentence, safeLang);

  /** @param {any} cand */
  const pushCandidate = (cand) => {
    const text =
      typeof cand === 'object' && cand !== null
        ? String(cand.text || '').trim()
        : String(cand || '').trim();
    if (!text || isInvalidFillBlankToken(text)) return;
    if (isHardSynonymCollision(targetWord, text, safeLang)) return;
    if (isValidPhraseDistractorCollision(targetWord, text, safeLang, '', displaySentence)) return;
    if (blockUnanchoredPolarity && isPolarityOppositePair(targetWord, text, safeLang)) return;
    const key = normalizeCompare(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    cleanList.push(text);
  };

  if (Array.isArray(rawDistractors)) {
    rawDistractors.forEach(pushCandidate);
  }

  const levelNum = resolveGuardLevelNumber(level, safeLang);
  const emergency = pickTieredEmergencyDistractors(safeLang, levelNum, targetWord);
  const normTarget = normalizeClozeWord(targetWord);
  const isEnTargetedGroup =
    safeLang === 'en' &&
    (EN_BASIC_PREPOSITIONS.has(normTarget) || EN_LOCATION_DEICTIC_TARGETS.has(normTarget));

  if (cleanList.length < 3 && isEnTargetedGroup) {
    for (let i = 0; i < emergency.length && cleanList.length < 3; i += 1) {
      pushCandidate(emergency[i]);
    }
  }

  const hasLocalDeck = Array.isArray(localDeck) && localDeck.length > 0;
  if (
    cleanList.length < 3 &&
    hasLocalDeck &&
    targetWord &&
    safeAlgo?.OptionsEngine?.offline_generateOptions
  ) {
    try {
      const extra = safeAlgo.OptionsEngine.offline_generateOptions(
        targetWord,
        localDeck,
        safeLang,
        'word',
        5,
        true
      );
      if (Array.isArray(extra)) extra.forEach(pushCandidate);
    } catch {
      // Bỏ qua lỗi sinh nhiễu offline
    }
  }

  if (
    cleanList.length < 3 &&
    hasLocalDeck &&
    safeOfflineDist?.generate &&
    targetWord
  ) {
    try {
      const extra2 = safeOfflineDist.generate(targetWord, localDeck, safeLang, 'def');
      if (Array.isArray(extra2)) extra2.forEach(pushCandidate);
    } catch {
      // Bỏ qua lỗi fallback distractor
    }
  }

  for (let i = 0; i < emergency.length && cleanList.length < 3; i += 1) {
    pushCandidate(emergency[i]);
  }

  const trimmed = cleanList.slice(0, 3);
  return displaySentence
    ? syncFillBlankDistractorCasing(displaySentence, targetWord, trimmed, safeLang)
    : trimmed;
};

/**
 * Trạm Kiểm định Tường lửa Sư phạm Lớp 3 (0ms · 0 Token) chuyên trách cho `fill_blank`:
 * kiểm tra lỗ trống `[__________]`, chặn `Ø`/dấu câu rìa, phát hiện giải thích bào chữa
 * & giảng sai kiến thức, chạy đủ 4 bộ chặn nhiễu (Hard Synonym, Valid-Phrase, Polarity
 * Collision, Over-Level Morphology) và đồng bộ Casing Parity Auto-Sync.
 *
 * @param {Record<string, any>} data
 * @returns {{ valid: boolean, reason?: string }}
 */
export const validateFillBlankQuestion = (data) => {
  const ds = String(data.displaySentence || '').trim();
  const tw = String(data.targetWord || '').trim();
  if (!ds || !tw || !ds.includes('[__________]')) {
    return {
      valid: false,
      reason: "Ảo giác AI: Thiếu 'displaySentence' (chứa lỗ trống) hoặc 'targetWord'."
    };
  }
  if (isInvalidFillBlankToken(tw)) {
    return {
      valid: false,
      reason: "Ảo giác sư phạm: 'targetWord' chứa ký tự Ø, dấu câu rìa hoặc không gõ được."
    };
  }
  if (hasPostHocRationalization(data.explanation)) {
    return { valid: false, reason: 'Ảo giác sư phạm: Câu hỏi đa đáp án có giải thích bào chữa.' };
  }
  if (hasFalseGrammarClaim(data.explanation)) {
    return {
      valid: false,
      reason:
        "Ảo giác học thuật: Lời giải thích khẳng định sai kiến thức rằng cụm đúng ngữ pháp bản ngữ ('in here'/'in there'/'different to') là sai ngữ pháp."
    };
  }

  const inferredLang = CJK_REGEX.test(tw) || CJK_REGEX.test(ds) ? 'zh' : 'en';
  if (Array.isArray(data.distractors) && data.distractors.length > 0) {
    const distTexts = data.distractors.map((/** @type {any} */ d) =>
      typeof d === 'object' && d !== null ? String(d.text || '').trim() : String(d || '').trim()
    );

    // 1. Hard Synonym Collision Guard
    for (let i = 0; i < distTexts.length; i += 1) {
      if (isHardSynonymCollision(tw, distTexts[i], inferredLang)) {
        return {
          valid: false,
          reason: `Ảo giác sư phạm: Nhiễu '${distTexts[i]}' đồng nghĩa thay thế được cho '${tw}'.`
        };
      }
    }

    // 2. Valid-Phrase Distractor Guard (0ms — chặn cụm đúng ngữ pháp bản ngữ làm nhiễu)
    const topicIdStr = String(data.grammarTopicId || '');
    for (let i = 0; i < distTexts.length; i += 1) {
      if (isValidPhraseDistractorCollision(tw, distTexts[i], inferredLang, topicIdStr, ds)) {
        return {
          valid: false,
          reason: `Ảo giác sư phạm: Nhiễu '${distTexts[i]}' là cụm đúng ngữ pháp bản ngữ, gây đa đáp án cho '${tw}'.`
        };
      }
    }

    // 3. Polarity Collision Guard (chặn cặp khẳng–phủ định trong câu đơn cụt thiếu mỏ neo)
    const polarityHit = findUnanchoredPolarityCollision(ds, tw, distTexts, inferredLang);
    if (polarityHit) {
      return {
        valid: false,
        reason: `Ảo giác sư phạm: Cặp đối cực khẳng–phủ định '${tw}' / '${polarityHit}' trong câu đơn thiếu mỏ neo cực tính.`
      };
    }

    // 4. Over-Level Distractor Morphology Guard (theo `data.grammarTopicId`, 0ms)
    if (inferredLang === 'en' && data.grammarTopicId) {
      const overLevelReason = detectOverLevelMorphologyDistractor(
        ds,
        tw,
        distTexts,
        String(data.grammarTopicId)
      );
      if (overLevelReason) {
        return { valid: false, reason: overLevelReason };
      }
    }

    // 5. Casing Parity Auto-Sync (chống lộ đáp án viết hoa đầu câu)
    data.distractors = syncFillBlankDistractorCasing(ds, tw, distTexts, inferredLang);
  }

  return { valid: true };
};