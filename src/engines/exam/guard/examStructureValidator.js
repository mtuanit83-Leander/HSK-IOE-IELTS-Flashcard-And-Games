// ============================================================================
// FILE: src/engines/exam/guard/examStructureValidator.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam/Guard) — Giải phẫu src/engines/exam/examLanguageGuard.js
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 18:04 (GMT+7)
// NHIỆM VỤ: Trạm Kiểm định Chiều Đáp án 3 Tín hiệu, Kiểm định Cấu trúc Thống
//           nhất 10 Dạng bài & Tạo Biến dạng SpotMistake Ngoại tuyến
//           (Cycle-free DAG Lớp 3):
//           1. `ensureMcqOrientation`: Kiểm định & tự phục hồi chiều ngôn ngữ
//              phương án Normal/Reverse cho MCQ & Image Quiz (0% False Positive
//              với Tiếng Việt không dấu nhờ dấu vân tay hình thái EN).
//           2. `validateRawQuestionData`: Trạm kiểm định cấu trúc thống nhất
//              cho cả Mock Test lẫn 10 Mini-Games, ủy quyền nhánh `fill_blank`
//              sang `validateFillBlankQuestion` (Tường lửa Lớp 3 0ms · 0 Token).
//           3. `buildSafeOfflineDistortion`: Sinh biến dạng tối thiểu an toàn
//              cho SpotMistake ngoại tuyến EN/ZH khi `DistortionEngine` trượt.
//           (3 named exports khớp 1:1 với Vỏ Facade examLanguageGuard.js Ver 2.0,
//            0 export default thừa, sạch tsc / Knip / Radar).
// ============================================================================

import { shuffleArray } from '../../../utils/helpers.js';
import { OfflineDistractorEngine } from '../../../utils/offlineDistractor.js';
import { hasPositionLockedOption } from '../../../utils/aiRuntimeUtils.js';
import { GameAlgoEngine } from '../../gameOfflineEngine.js';
import {
  normalizeCompare,
  selectUpToFourPreservingCorrect
} from '../examChoiceShuffler.js';
import {
  VI_DIACRITIC_REGEX,
  CJK_REGEX,
  CLOZE_BLANK_REGEX,
  isVietnameseText,
  hasEnglishMorphologyFingerprint,
  buildOptionImageUrl
} from './examTextRules.js';
import { validateFillBlankQuestion } from './fillBlankPedagogyGuard.js';

// ============================================================================
// 1. TRẠM KIỂM ĐỊNH & TỰ PHỤC HỒI CHIỀU ĐÁP ÁN 3 TÍN HIỆU (NORMAL / REVERSE)
// ============================================================================

/**
 * Kiểm định và tự phục hồi chiều ngôn ngữ phương án cho câu MCQ / Image Quiz.
 * Chặn triệt để lỗi 4 đáp án Tiếng Anh ở chiều Normal và giữ 0% False Positive với Tiếng Việt không dấu.
 * @param {any} data
 * @param {{ targetLang: 'en' | 'zh', isReverse: boolean, isImageQuiz: boolean, isSentenceMode: boolean, isGrammarContext?: boolean, localDeck?: any[] }} opts
 * @returns {any}
 */
export const ensureMcqOrientation = (
  data,
  { targetLang, isReverse, isImageQuiz, isSentenceMode, isGrammarContext = false, localDeck = [] }
) => {
  if (!data || typeof data !== 'object') return data;
  if ('_orientationCorrupted' in data) delete data._orientationCorrupted;

  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);
  const expectForeign = Boolean(isReverse || isImageQuiz);
  const foreignAnswer = isSentenceMode
    ? String(data.displaySentence || data.term || '').trim()
    : String(data.term || '').trim();
  const vietnameseAnswer = String(data.definition || '').trim();

  const rawOptions = Array.isArray(data.options) ? data.options : [];
  /** @type {any[]} */
  const normalizedOptions = [];
  const seenKeys = new Set();

  for (let i = 0; i < rawOptions.length; i += 1) {
    const rawOpt = rawOptions[i];
    const text =
      typeof rawOpt === 'object' && rawOpt !== null
        ? String(rawOpt.text || '').trim()
        : String(rawOpt || '').trim();
    if (!text) continue;
    const key = normalizeCompare(text);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    const isCorrectFlag =
      typeof rawOpt === 'object' && rawOpt !== null
        ? rawOpt.isCorrect === true || String(rawOpt.isCorrect).toLowerCase() === 'true'
        : false;

    normalizedOptions.push({
      ...(typeof rawOpt === 'object' && rawOpt !== null ? rawOpt : {}),
      text,
      isCorrect: isCorrectFlag
    });
  }

  /** @param {any} optText */
  const isForeignOptionText = (optText) => {
    const text = String(optText || '').trim();
    if (!text) return false;
    return targetLang === 'zh'
      ? CJK_REGEX.test(text) && !VI_DIACRITIC_REGEX.test(text)
      : !VI_DIACRITIC_REGEX.test(text) && !CJK_REGEX.test(text);
  };

  const hasBlankInPrompt =
    CLOZE_BLANK_REGEX.test(String(data.term || '')) ||
    CLOZE_BLANK_REGEX.test(String(data.displaySentence || ''));
  const correctOpt = normalizedOptions.find((o) => o.isCorrect);

  if (
    !isReverse &&
    !isImageQuiz &&
    hasBlankInPrompt &&
    Boolean(isGrammarContext || normalizedOptions.length >= 3)
  ) {
    let correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
    if (correctIdx === -1 && data.correctAnswer) {
      const ansKey = normalizeCompare(data.correctAnswer);
      correctIdx = normalizedOptions.findIndex((o) => normalizeCompare(o.text) === ansKey);
    }
    data.options = selectUpToFourPreservingCorrect(normalizedOptions, correctIdx);
    return data;
  }

  const isDefCorruptedToForeign =
    !expectForeign &&
    Boolean(vietnameseAnswer) &&
    ((targetLang === 'zh' &&
      CJK_REGEX.test(vietnameseAnswer) &&
      !isVietnameseText(vietnameseAnswer)) ||
      (targetLang === 'en' &&
        !isVietnameseText(vietnameseAnswer) &&
        (hasEnglishMorphologyFingerprint(vietnameseAnswer) ||
          (Boolean(foreignAnswer) &&
            normalizeCompare(vietnameseAnswer) === normalizeCompare(foreignAnswer)))));

  const expectedCorrectText = expectForeign
    ? foreignAnswer || vietnameseAnswer
    : vietnameseAnswer || foreignAnswer;
  if (!expectedCorrectText) return data;

  /** @param {any} optText */
  const isOptionLangCompatible = (optText) => {
    const text = String(optText || '').trim();
    if (!text) return false;
    if (expectForeign) return isForeignOptionText(text);
    if (CJK_REGEX.test(text)) return false;
    if (targetLang === 'en' && !isVietnameseText(text) && hasEnglishMorphologyFingerprint(text)) {
      return false;
    }
    return true;
  };

  let isWrongOrientation = false;
  if (normalizedOptions.length > 0) {
    if (expectForeign) {
      const viCount = normalizedOptions.filter((o) => isVietnameseText(o.text)).length;
      const nonZhCount =
        targetLang === 'zh' ? normalizedOptions.filter((o) => !CJK_REGEX.test(o.text)).length : 0;
      const matchesDefInsteadOfTerm =
        Boolean(correctOpt && vietnameseAnswer && foreignAnswer) &&
        normalizeCompare(vietnameseAnswer) !== normalizeCompare(foreignAnswer) &&
        normalizeCompare(correctOpt.text) === normalizeCompare(vietnameseAnswer);

      if (
        viCount >= 2 ||
        (targetLang === 'zh' && nonZhCount >= 2) ||
        matchesDefInsteadOfTerm ||
        (correctOpt && !isOptionLangCompatible(correctOpt.text))
      ) {
        isWrongOrientation = true;
      }
    } else {
      const matchesTermInsteadOfDef =
        Boolean(correctOpt && vietnameseAnswer && foreignAnswer) &&
        normalizeCompare(vietnameseAnswer) !== normalizeCompare(foreignAnswer) &&
        normalizeCompare(correctOpt.text) === normalizeCompare(foreignAnswer);
      const hasCjkCorrect =
        targetLang === 'zh' && Boolean(correctOpt && CJK_REGEX.test(correctOpt.text));
      const cjkOptionCount = normalizedOptions.filter((o) => CJK_REGEX.test(o.text)).length;
      const correctMismatchesViDef =
        Boolean(correctOpt && isVietnameseText(vietnameseAnswer)) &&
        !isVietnameseText(correctOpt.text) &&
        normalizeCompare(correctOpt.text) !== normalizeCompare(vietnameseAnswer);

      const noViDiacriticCount = normalizedOptions.filter((o) => !isVietnameseText(o.text)).length;
      const enFingerprintCount = normalizedOptions.filter((o) =>
        hasEnglishMorphologyFingerprint(o.text)
      ).length;
      const collectiveEnglishLeak =
        targetLang === 'en' &&
        ((noViDiacriticCount >= Math.max(3, normalizedOptions.length - 1) &&
          enFingerprintCount >= 2) ||
          (isSentenceMode &&
            noViDiacriticCount === normalizedOptions.length &&
            enFingerprintCount >= 1) ||
          (Boolean(correctOpt) && hasEnglishMorphologyFingerprint(correctOpt.text)));

      if (
        matchesTermInsteadOfDef ||
        hasCjkCorrect ||
        cjkOptionCount >= 2 ||
        correctMismatchesViDef ||
        collectiveEnglishLeak ||
        isDefCorruptedToForeign
      ) {
        isWrongOrientation = true;
      }
    }
  }

  if (!expectForeign && isDefCorruptedToForeign) {
    data._orientationCorrupted = true;
    return data;
  }

  const expectedKey = normalizeCompare(expectedCorrectText);
  /** @type {any[]} */
  let finalOptions = [];

  if (isWrongOrientation || normalizedOptions.length < 3) {
    /** @type {any[]} */
    const keptWrongs = [];
    const usedKeys = new Set([expectedKey]);

    if (!isWrongOrientation) {
      for (let i = 0; i < normalizedOptions.length; i += 1) {
        const opt = normalizedOptions[i];
        const key = normalizeCompare(opt.text);
        if (!key || usedKeys.has(key) || !isOptionLangCompatible(opt.text)) continue;
        usedKeys.add(key);
        keptWrongs.push({ ...opt, isCorrect: false });
      }
    }

    const needed = Math.max(0, 3 - keptWrongs.length);
    if (needed > 0) {
      /** @type {any[]} */
      let generatedDists = [];
      const dataType = isSentenceMode ? 'sentence' : 'word';
      if (safeAlgo?.OptionsEngine?.offline_generateOptions) {
        try {
          generatedDists = safeAlgo.OptionsEngine.offline_generateOptions(
            expectedCorrectText,
            localDeck,
            targetLang,
            dataType,
            needed + 4,
            expectForeign
          );
        } catch {
          // Bỏ qua lỗi sinh nhiễu offline
        }
      }
      if ((!generatedDists || generatedDists.length < needed) && safeOfflineDist?.generate) {
        try {
          const more = safeOfflineDist.generate(
            expectedCorrectText,
            localDeck,
            targetLang,
            expectForeign ? 'def' : 'term'
          );
          if (Array.isArray(more)) generatedDists = [...(generatedDists || []), ...more];
        } catch {
          // Bỏ qua lỗi fallback distractor
        }
      }

      if (Array.isArray(generatedDists)) {
        for (let i = 0; i < generatedDists.length && keptWrongs.length < 3; i += 1) {
          const d = generatedDists[i];
          const text =
            typeof d === 'object' && d !== null
              ? String(d.text || '').trim()
              : String(d || '').trim();
          const key = normalizeCompare(text);
          if (!key || usedKeys.has(key) || !isOptionLangCompatible(text)) continue;
          usedKeys.add(key);
          keptWrongs.push({
            text,
            meaning: typeof d === 'object' && d !== null ? d.meaning : undefined,
            isCorrect: false
          });
        }
      }
    }

    if (keptWrongs.length < 2) {
      data._orientationCorrupted = true;
      return data;
    }

    const rebuiltOptions = [
      ...keptWrongs.slice(0, 3),
      { text: expectedCorrectText, isCorrect: true }
    ];
    finalOptions = hasPositionLockedOption(rebuiltOptions)
      ? rebuiltOptions
      : shuffleArray(rebuiltOptions);
  } else {
    let correctIdx = normalizedOptions.findIndex((o) => normalizeCompare(o.text) === expectedKey);
    if (correctIdx === -1) correctIdx = normalizedOptions.findIndex((o) => o.isCorrect);
    if (correctIdx === -1) {
      normalizedOptions[normalizedOptions.length - 1] = {
        text: expectedCorrectText,
        isCorrect: true
      };
      correctIdx = normalizedOptions.length - 1;
    }
    finalOptions = selectUpToFourPreservingCorrect(normalizedOptions, correctIdx);
  }

  if (isImageQuiz) {
    finalOptions = finalOptions.map((opt) => ({
      ...opt,
      image: buildOptionImageUrl(opt, data, targetLang)
    }));
  }

  data.options = finalOptions;
  return data;
};

// ============================================================================
// 2. TRẠM KIỂM ĐỊNH CẤU TRÚC THỐNG NHẤT 10 DẠNG BÀI & SPOT-MISTAKE NGOẠI TUYẾN
// ============================================================================

/**
 * Trạm Kiểm định Cấu trúc Thống nhất (chạy trước `_syncMemory` & `_normalizeForMinigame`
 * cho cả Mock Test lẫn 10 Mini-Games), ủy quyền nhánh `fill_blank` sang
 * `validateFillBlankQuestion` (Tường lửa Sư phạm Lớp 3 — 0ms · 0 Token).
 * @param {any} data
 * @param {any} rawType
 * @param {boolean} isMinigame
 * @returns {{ valid: boolean, reason?: string }}
 */
export const validateRawQuestionData = (data, rawType, isMinigame) => {
  if (!data || typeof data !== 'object') {
    return { valid: false, reason: 'Dữ liệu câu hỏi bị rỗng hoặc không phải Object.' };
  }
  if (data._orientationCorrupted) {
    return {
      valid: false,
      reason: 'Ảo giác AI: Đáp án và/hoặc định nghĩa sai chiều ngôn ngữ yêu cầu.'
    };
  }

  const tType = String(rawType || '').toLowerCase().trim();
  const isImageQuiz = tType.includes('image_quiz') || tType.includes('imagequiz');
  const isListening = tType.includes('listening');
  const isPronunciation = tType.includes('pronunciation');
  const isSpotMistake = tType.includes('spot_mistake') || tType.includes('spotmistake');
  const isFillBlank = tType.includes('fill_blank') || tType.includes('fillblank');
  const isOddOneOut = tType.includes('odd_one_out') || tType.includes('oddoneout');
  const isScramble = tType.includes('scramble');
  const isMatchMinigame =
    isMinigame && (tType === 'match' || tType === 'match_hard' || tType === 'ioe_match');
  const isOptionsBased =
    !isMatchMinigame &&
    (tType.includes('multiple_choice') ||
      tType.includes('quiz') ||
      tType === 'ioe_match' ||
      isImageQuiz ||
      isPronunciation ||
      isListening);

  if (isMatchMinigame) {
    const pairs = Array.isArray(data.correctPairs)
      ? data.correctPairs
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.pairs)
          ? data.pairs
          : [];
    const validPairs = pairs.filter(
      (/** @type {any} */ p) =>
        p && String(p.term || '').trim() && String(p.definition || '').trim()
    );
    if (validPairs.length < 2) {
      return { valid: false, reason: 'Ảo giác AI: Dữ liệu Nối ô (Match) có ít hơn 2 cặp hợp lệ.' };
    }
    if (
      !Array.isArray(data.correctPairs) &&
      !Array.isArray(data.items) &&
      Array.isArray(data.pairs)
    ) {
      data.items = validPairs;
    }
    return { valid: true };
  }

  if (isOptionsBased) {
    if (isListening) {
      if (!String(data.audioScript || '').trim()) {
        return { valid: false, reason: "Ảo giác AI: Thiếu kịch bản âm thanh 'audioScript'." };
      }
      if (!String(data.term || data.question || '').trim()) {
        return { valid: false, reason: "Ảo giác AI: Thiếu câu hỏi nghe hiểu 'term/question'." };
      }
    } else if (!String(data.term || data.displaySentence || '').trim()) {
      return { valid: false, reason: "Ảo giác AI: Thiếu trường 'term' cho câu trắc nghiệm." };
    }

    if (!Array.isArray(data.options) || data.options.length < 3) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'options' rỗng hoặc có ít hơn 3 phương án."
      };
    }
    const cleanOpts = data.options.filter(
      (/** @type {any} */ o) => o && String(o.text || '').trim() !== ''
    );
    if (cleanOpts.length < 3) {
      return { valid: false, reason: "Ảo giác AI: Nhiều phương án trong 'options' bị trống chữ." };
    }
    const uniqueOptKeys = new Set(
      cleanOpts.map((/** @type {any} */ o) => normalizeCompare(o.text)).filter(Boolean)
    );
    if (uniqueOptKeys.size < 3) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'options' bị trùng lặp, có ít hơn 3 phương án khác nhau."
      };
    }
    const correctCount = cleanOpts.filter(
      (/** @type {any} */ o) => o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true'
    ).length;
    if (correctCount === 0) {
      return { valid: false, reason: "Ảo giác AI: Không có phương án nào mang 'isCorrect: true'." };
    }
    if (correctCount > 1) {
      return {
        valid: false,
        reason: `Ảo giác AI: Có ${correctCount} phương án cùng mang 'isCorrect: true' (chỉ cho phép duy nhất 1).`
      };
    }
    return { valid: true };
  }

  if (isSpotMistake) {
    const ws = String(data.wrongSentence || '').trim();
    const ww = String(data.wrongWord || '').trim();
    const corr = String(data.correction || '').trim();
    if (!ws || !ww || !corr) {
      return {
        valid: false,
        reason: "Ảo giác AI: Thiếu 'wrongSentence', 'wrongWord' hoặc 'correction'."
      };
    }
    if (normalizeCompare(ww) === normalizeCompare(corr)) {
      return { valid: false, reason: "Ảo giác AI: 'wrongWord' trùng hệt 'correction'." };
    }
    if (!normalizeCompare(ws).includes(normalizeCompare(ww))) {
      return {
        valid: false,
        reason: "Ảo giác AI: 'wrongWord' không tồn tại bên trong 'wrongSentence'."
      };
    }
    return { valid: true };
  }

  if (isFillBlank) {
    return validateFillBlankQuestion(data);
  }

  if (isOddOneOut) {
    if (!Array.isArray(data.words) || data.words.length < 4 || !String(data.oddWord || '').trim()) {
      return { valid: false, reason: "Ảo giác AI: 'words' có ít hơn 4 từ hoặc thiếu 'oddWord'." };
    }
    const uniqueWords = new Set(
      data.words.map((/** @type {any} */ w) => normalizeCompare(w)).filter(Boolean)
    );
    if (uniqueWords.size < 4) {
      return {
        valid: false,
        reason: "Ảo giác AI: Mảng 'words' có từ rỗng hoặc bị trùng lặp (cần đủ 4 từ khác nhau)."
      };
    }
    const oddNorm = normalizeCompare(data.oddWord);
    const matchedWord = data.words.find((/** @type {any} */ w) => normalizeCompare(w) === oddNorm);
    if (!matchedWord) {
      return { valid: false, reason: "Ảo giác AI: 'oddWord' không nằm trong mảng 'words'." };
    }
    data.oddWord = matchedWord;
    return { valid: true };
  }

  if (isScramble && !String(data.term || '').trim()) {
    return { valid: false, reason: "Ảo giác AI: Thiếu trường 'term' cho game Ghép câu." };
  }

  return { valid: true };
};

/**
 * Sinh biến dạng an toàn tối thiểu cho SpotMistake ngoại tuyến nếu `DistortionEngine` trượt.
 * @param {any} term
 * @param {'en' | 'zh'} targetLang
 * @returns {{ wrongSentence: string, wrongWord: string, correction: string, explanation: string }}
 */
export const buildSafeOfflineDistortion = (term, targetLang) => {
  const cleanTerm = String(term || '').trim();
  if (!cleanTerm) {
    return {
      wrongSentence: 'He go to school every day.',
      wrongWord: 'go',
      correction: 'goes',
      explanation: 'Dữ liệu ngoại tuyến (Máy chủ AI quá tải).'
    };
  }

  if (targetLang === 'zh') {
    const chars = Array.from(cleanTerm);
    const targetChar = chars.find((ch) => CJK_REGEX.test(ch)) || chars[0];
    const zhCandidates = ['的', '得', '地', '在', '再', '了', '吗', '吧'];
    const wrongChar =
      zhCandidates.find((ch) => ch !== targetChar && !cleanTerm.includes(ch)) ||
      (targetChar === '的' ? '得' : '的');
    return {
      wrongSentence: cleanTerm.replace(targetChar, wrongChar),
      wrongWord: wrongChar,
      correction: targetChar,
      explanation: `Lỗi chữ Hán ngoại tuyến: "${wrongChar}" cần sửa thành "${targetChar}".`
    };
  }

  const tokens = cleanTerm.split(/\s+/).filter(Boolean);
  const pickIdx = tokens.findIndex((tok) => /^[A-Za-z]{3,}$/.test(tok.replace(/[^A-Za-z]/g, '')));
  const idx = pickIdx !== -1 ? pickIdx : 0;
  const origToken = tokens[idx];
  const core = origToken.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const mutatedCore = core.endsWith('s') ? core.slice(0, -1) : `${core}s`;
  const wrongToken = core ? origToken.replace(core, mutatedCore) : `${origToken}s`;
  const mutatedTokens = [...tokens];
  mutatedTokens[idx] = wrongToken;

  return {
    wrongSentence: mutatedTokens.join(' '),
    wrongWord: mutatedCore || wrongToken,
    correction: core || origToken,
    explanation: `Lỗi hình thái từ ngoại tuyến: "${mutatedCore || wrongToken}" cần sửa thành "${
      core || origToken
    }".`
  };
};