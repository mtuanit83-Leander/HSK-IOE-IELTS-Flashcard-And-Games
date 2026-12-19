// ============================================================================
// FILE: src/engines/offline/offlineWordGamesEngine.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lớp 5 DAG)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:32 (GMT+7)
// NHIỆM VỤ: Chuyên trách 3 động cơ trò chơi từ vựng/câu văn ngoại tuyến
//           theo kiến trúc `Deck-First Fallback` thống nhất (khử sạch vòng lặp
//           `combinedMap` trùng lặp & cắt 100% tự gọi `GameOfflineEngine.*`):
//           1. `offlineGetNoise`: Băm từ/chữ gây nhiễu cho Scramble Hard Mode —
//              ưu tiên rút từ `deckCards` trước khi mượn `masterOnlyCards`.
//           2. `offlineMask`: Đục lỗ Cloze cho FillBlank — tách chuẩn EN/ZH,
//              giữ nguyên dấu câu biên, thuần Hán khi đáp án thuần Hán và quét
//              `deckCards` trước khi mở rộng sang `masterOnlyCards`.
//           3. `offlineGenerateOddOneOut`: Sinh câu Từ Khác Loại (3 cùng POS +
//              1 khác POS) thuần `deckCards` trước; khi Sổ tay quá ít hoặc lệch
//              từ loại mới mở rộng sang `allCards` nhưng vẫn ưu tiên giữ tối đa
//              thẻ của người học trước khi bù từ RAM Mirror.
// ============================================================================

import { shuffleArray, detectSentence } from '../../utils/helpers.js';
import {
  HANZI_REGEX,
  PURE_HANZI_REGEX,
  EDGE_PUNCT_REGEX,
  VALID_CHAR_REGEX,
  POS_DISPLAY_LABELS,
  normalizeCompareKey,
  cleanOfflineWord,
  resolveSafeLang,
  normalizePartOfSpeech
} from './offlineTextUtils.js';
import { partitionCardPools } from './offlineMasterPool.js';
import { offlineGenerateOptions } from './offlineOptionsEngine.js';

/**
 * @typedef {Object} OfflineClozeResult
 * @property {string} targetWord
 * @property {string} displaySentence
 * @property {string} hint
 * @property {string[]} distractors
 */

/**
 * @typedef {Object} OfflineOddOneOutResult
 * @property {string[]} words
 * @property {string} oddWord
 * @property {string} explanation
 * @property {Record<string, any>[]} [originCards]
 * @property {boolean} [isFallback]
 */

// ============================================================================
// 1. KHO DỰ PHÒNG TĨNH CHO 3 TRÒ CHƠI NGOẠI TUYẾN
// ============================================================================

const FALLBACK_ZH_NOISE_WORD_CHARS = [
  '的',
  '了',
  '是',
  '不',
  '我',
  '人',
  '大',
  '中',
  '国',
  '一',
  '有',
  '在'
];
const FALLBACK_EN_VOWELS = ['a', 'e', 'i', 'o', 'u'];
const FALLBACK_EN_CONSONANTS = [
  'b',
  'c',
  'd',
  'f',
  'g',
  'h',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'w',
  'y'
];

const FALLBACK_ZH_SENTENCE_NOISE = ['的', '得', '地', '了', '是', '在', '不'];
const FALLBACK_EN_SENTENCE_NOISE = ['is', 'are', 'a', 'the', 'in', 'not'];

const FALLBACK_ZH_CLOZE = [
  '怎么',
  '什么',
  '那个',
  '这个',
  '很多',
  '一点',
  '非常',
  '比较',
  '知道',
  '觉得'
];
const FALLBACK_EN_CLOZE = [
  'other',
  'different',
  'another',
  'some',
  'many',
  'much',
  'very',
  'really',
  'that',
  'this'
];

// ============================================================================
// 2. HÀM PHỤ TRỢ NỘI BỘ (TRÍCH TOKEN, ĐỤC LỖ & XÂY CÂU ODD-ONE-OUT DECK-FIRST)
// ============================================================================

/**
 * Tách chữ Hán từ một kho thẻ thành 2 nhóm: `preferred` (không có trong từ gốc)
 * và `secondary` (đã xuất hiện trong từ gốc) cho Scramble Word Hard Mode (ZH).
 *
 * @param {Record<string, any>[]} cards
 * @param {string} cleanTextKey
 * @param {Set<string>} existingChars
 * @returns {{ preferred: string[], secondary: string[] }}
 */
const collectZhWordNoiseChars = (cards, cleanTextKey, existingChars) => {
  /** @type {string[]} */
  const preferred = [];
  /** @type {string[]} */
  const secondary = [];

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!c || !c.term || normalizeCompareKey(c.term) === cleanTextKey) continue;
    const chars = Array.from(String(c.term));
    for (let j = 0; j < chars.length; j++) {
      const char = chars[j];
      // Chỉ bốc chữ Hán thật, lọc bỏ dấu câu/khoảng trắng/chữ Latin
      if (!HANZI_REGEX.test(char)) continue;
      if (existingChars.has(normalizeCompareKey(char))) {
        secondary.push(char);
      } else {
        preferred.push(char);
      }
    }
  }

  return { preferred, secondary };
};

/**
 * Trích danh sách token sạch khác với câu gốc từ 1 kho thẻ cho Scramble Sentence Hard Mode.
 *
 * @param {Record<string, any>[]} cards
 * @param {string} cleanTextKey
 * @param {boolean} isZh
 * @param {Set<string>} baseTokenSet
 * @returns {string[]}
 */
const collectSentenceNoiseTokens = (cards, cleanTextKey, isZh, baseTokenSet) => {
  /** @type {string[]} */
  const pool = [];

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!c || !c.term || normalizeCompareKey(c.term) === cleanTextKey) continue;
    const termStr = String(c.term);
    const cTokens = isZh ? Array.from(termStr) : termStr.split(/\s+/);
    for (let j = 0; j < cTokens.length; j++) {
      const t = cTokens[j];
      if (isZh && !HANZI_REGEX.test(t)) continue;
      const clean = cleanOfflineWord(t);
      if (clean && !baseTokenSet.has(clean)) {
        pool.push(clean);
      }
    }
  }

  return pool;
};

/**
 * Loại bỏ dấu câu biên quanh 1 token khi tạo nhiễu Cloze.
 *
 * @param {any} token
 * @returns {string}
 */
const stripEdgePunct = (token) =>
  token ? String(token).replace(EDGE_PUNCT_REGEX, '').trim() : '';

/**
 * Chọn tối đa `needed` thẻ trong 1 nhóm từ loại (POS), ưu tiên thẻ thuộc `deckTermSet`
 * trước khi bổ sung thẻ từ RAM Mirror.
 *
 * @param {Record<string, any>[]} categoryCards
 * @param {number} needed
 * @param {Set<string>} deckTermSet
 * @returns {Record<string, any>[]}
 */
const pickCategoryCardsDeckFirst = (categoryCards, needed, deckTermSet) => {
  if (!Array.isArray(categoryCards) || categoryCards.length === 0 || needed <= 0) {
    return [];
  }

  /** @type {Record<string, any>[]} */
  const inDeck = [];
  /** @type {Record<string, any>[]} */
  const inMaster = [];

  for (let i = 0; i < categoryCards.length; i++) {
    const c = categoryCards[i];
    if (deckTermSet.has(normalizeCompareKey(c.term))) {
      inDeck.push(c);
    } else {
      inMaster.push(c);
    }
  }

  const ordered = [...shuffleArray(inDeck), ...shuffleArray(inMaster)];
  return ordered.slice(0, needed);
};

/**
 * Thử dựng 1 câu Từ Khác Loại (3 thẻ cùng POS + 1 thẻ khác POS) trên một kho thẻ cụ thể.
 *
 * @param {Record<string, any>[]} validCards
 * @param {Set<string>} deckTermSet
 * @returns {OfflineOddOneOutResult | null}
 */
const tryBuildOddOneOutFromPool = (validCards, deckTermSet) => {
  if (!Array.isArray(validCards) || validCards.length < 4) return null;

  /** @type {Record<string, Record<string, any>[]>} */
  const posMap = {};
  for (let i = 0; i < validCards.length; i++) {
    const c = validCards[i];
    // Chuẩn hóa POS chống nuốt adverb->verb, pronoun->noun & bỏ thẻ đa từ loại
    const pos = normalizePartOfSpeech(c.partOfSpeech);
    if (!pos) continue;
    if (!posMap[pos]) posMap[pos] = [];
    posMap[pos].push(c);
  }

  /** @type {string | null} */
  let majorCat = null;
  /** @type {string | null} */
  let minorCat = null;

  // Xáo trộn danh sách nhóm từ loại để mỗi ván không lặp cố định 1 cặp POS
  const keys = shuffleArray(Object.keys(posMap));
  for (let i = 0; i < keys.length; i++) {
    const candidateMajor = keys[i];
    if (posMap[candidateMajor].length >= 3) {
      const otherKeys = shuffleArray(
        keys.filter((k) => k !== candidateMajor && posMap[k].length >= 1)
      );
      if (otherKeys.length > 0) {
        majorCat = candidateMajor;
        minorCat = otherKeys[0];
        break;
      }
    }
  }

  if (!majorCat || !minorCat) return null;

  const majorCards = pickCategoryCardsDeckFirst(posMap[majorCat], 3, deckTermSet);
  const minorPick = pickCategoryCardsDeckFirst(posMap[minorCat], 1, deckTermSet);
  if (majorCards.length < 3 || minorPick.length < 1) return null;

  const minorCard = minorPick[0];
  const shuffledWordsObj = shuffleArray([...majorCards, minorCard]);
  const minorLabel = minorCard.partOfSpeech || POS_DISPLAY_LABELS[minorCat] || minorCat;
  const majorLabel = majorCards[0].partOfSpeech || POS_DISPLAY_LABELS[majorCat] || majorCat;

  return {
    words: shuffledWordsObj.map((c) => String(c.term || '')),
    oddWord: String(minorCard.term || ''),
    explanation:
      'Từ ' +
      minorCard.term +
      ' là ' +
      minorLabel +
      ', trong khi các từ còn lại là ' +
      majorLabel +
      '.',
    originCards: shuffledWordsObj
  };
};

// ============================================================================
// 3. NAMED EXPORTS CHÍNH (3 ĐỘNG CƠ GAME NGOẠI TUYẾN — SẠCH KNIP)
// ============================================================================

/**
 * Thuật toán băm từ/ký tự gây nhiễu cho Scramble Hard Mode (Deck-First).
 *
 * @param {any} correctText
 * @param {any[]} [deck=[]]
 * @param {any} [lang]
 * @param {string} [type='word']
 * @param {number} [count=2]
 * @returns {string[]}
 */
export const offlineGetNoise = (correctText, deck = [], lang, type = 'word', count = 2) => {
  const cleanText = String(correctText || '').trim();
  if (!cleanText) return [];

  const safeCount = Math.max(1, Number(count) || 2);
  const safeLang = resolveSafeLang(lang, cleanText);
  const isZh = safeLang === 'zh';
  const cleanTextKey = normalizeCompareKey(cleanText);

  const { deckCards, masterOnlyCards } = partitionCardPools(deck, safeLang, type);
  /** @type {Set<string>} */
  const noise = new Set();

  if (type === 'word') {
    const existingChars = new Set(Array.from(cleanText).map((ch) => normalizeCompareKey(ch)));

    if (isZh) {
      const deckChars = collectZhWordNoiseChars(deckCards, cleanTextKey, existingChars);
      const masterChars = collectZhWordNoiseChars(masterOnlyCards, cleanTextKey, existingChars);

      /** @type {string[]} */
      const fbPreferred = [];
      /** @type {string[]} */
      const fbSecondary = [];
      for (let i = 0; i < FALLBACK_ZH_NOISE_WORD_CHARS.length; i++) {
        const ch = FALLBACK_ZH_NOISE_WORD_CHARS[i];
        if (existingChars.has(normalizeCompareKey(ch))) fbSecondary.push(ch);
        else fbPreferred.push(ch);
      }

      // Deck-First: ưu tiên chữ Hán mới trong bộ đang học -> mới trong RAM Mirror -> dự phòng
      const orderedZhPools = [
        shuffleArray(deckChars.preferred),
        shuffleArray(masterChars.preferred),
        shuffleArray(deckChars.secondary),
        shuffleArray(masterChars.secondary),
        shuffleArray(fbPreferred),
        shuffleArray(fbSecondary)
      ];

      for (let p = 0; p < orderedZhPools.length && noise.size < safeCount; p++) {
        const list = orderedZhPools[p];
        for (let i = 0; i < list.length && noise.size < safeCount; i++) {
          noise.add(list[i]);
        }
      }
      return Array.from(noise).slice(0, safeCount);
    }

    /** @type {string[]} */
    const preferredEn = [];
    /** @type {string[]} */
    const secondaryEn = [];
    const alphabetPool = [
      ...FALLBACK_EN_VOWELS,
      ...FALLBACK_EN_VOWELS,
      ...FALLBACK_EN_CONSONANTS
    ];

    for (let i = 0; i < alphabetPool.length; i++) {
      const ch = alphabetPool[i];
      if (existingChars.has(ch)) secondaryEn.push(ch);
      else preferredEn.push(ch);
    }

    const orderedEn = [...shuffleArray(preferredEn), ...shuffleArray(secondaryEn)];
    for (let i = 0; i < orderedEn.length && noise.size < safeCount; i++) {
      noise.add(orderedEn[i].toLowerCase());
    }
    return Array.from(noise).slice(0, safeCount);
  }

  // Nhánh Câu Văn (Deck-First): ưu tiên từ nhiễu trong bộ đang học trước khi mượn Master Pool
  const baseTokenSet = new Set(
    (isZh ? Array.from(cleanText) : cleanText.split(/\s+/))
      .map((t) => cleanOfflineWord(t))
      .filter(Boolean)
  );

  const deckTokens = shuffleArray(
    collectSentenceNoiseTokens(deckCards, cleanTextKey, isZh, baseTokenSet)
  );
  for (let i = 0; i < deckTokens.length && noise.size < safeCount; i++) {
    noise.add(deckTokens[i]);
  }

  if (noise.size < safeCount && masterOnlyCards.length > 0) {
    const masterTokens = shuffleArray(
      collectSentenceNoiseTokens(masterOnlyCards, cleanTextKey, isZh, baseTokenSet)
    );
    for (let i = 0; i < masterTokens.length && noise.size < safeCount; i++) {
      noise.add(masterTokens[i]);
    }
  }

  if (noise.size < safeCount) {
    const fbList = isZh ? FALLBACK_ZH_SENTENCE_NOISE : FALLBACK_EN_SENTENCE_NOISE;
    const shuffledFb = shuffleArray([...fbList]);
    for (let i = 0; i < shuffledFb.length && noise.size < safeCount; i++) {
      if (!baseTokenSet.has(shuffledFb[i])) {
        noise.add(shuffledFb[i]);
      }
    }
  }

  return Array.from(noise).slice(0, safeCount);
};

/**
 * Thuật toán đục lỗ Cloze cho Game Điền Từ (Deck-First).
 *
 * @param {any} text
 * @param {any} lang
 * @param {string} [type='sentence']
 * @param {any[]} [deck=[]]
 * @returns {OfflineClozeResult}
 */
export const offlineMask = (text, lang, type = 'sentence', deck = []) => {
  const cleanText = String(text || '').trim();
  const safeLang = resolveSafeLang(lang, cleanText);

  if (!cleanText) {
    return { targetWord: '', displaySentence: '[__________]', hint: 'Từ vựng', distractors: [] };
  }

  if (type === 'word') {
    // Bắt buộc truyền isReverse = true để trả về 3 từ NGOẠI NGỮ thay vì nghĩa Tiếng Việt
    const dists = offlineGenerateOptions(cleanText, deck, safeLang, 'word', 3, true);
    return {
      targetWord: cleanText,
      displaySentence: '[__________]',
      hint: 'Từ vựng',
      distractors: dists
    };
  }

  const isZh = safeLang === 'zh';
  let targetWord = '';
  let displaySentence = '';

  if (isZh) {
    const chars = Array.from(cleanText);
    const validIndices = chars
      .map((ch, i) => (HANZI_REGEX.test(ch) || VALID_CHAR_REGEX.test(ch) ? i : -1))
      .filter((i) => i !== -1);

    if (validIndices.length === 0) {
      targetWord = cleanText;
      displaySentence = '[__________]';
    } else if (validIndices.length <= 3) {
      const pickPos = validIndices.length > 1 ? validIndices[1] : validIndices[0];
      targetWord = chars[pickPos];
      displaySentence =
        chars.slice(0, pickPos).join('') + '[__________]' + chars.slice(pickPos + 1).join('');
    } else {
      // Chọn chỉ mục ở vùng giữa chứa chữ Hán thật, chỉ ghép 2 ký tự nếu ký tự kế tiếp hợp lệ
      const innerIndices = validIndices.slice(1, -1);
      const start = innerIndices[Math.floor(Math.random() * innerIndices.length)];
      const canTakeTwo =
        start + 1 < chars.length &&
        (HANZI_REGEX.test(chars[start + 1]) || VALID_CHAR_REGEX.test(chars[start + 1])) &&
        Math.random() < 0.5;
      const k = canTakeTwo ? 2 : 1;
      targetWord = chars.slice(start, start + k).join('');
      displaySentence =
        chars.slice(0, start).join('') + '[__________]' + chars.slice(start + k).join('');
    }
  } else {
    const words = cleanText.split(/\s+/);
    const validWordIndices = words
      .map((w, i) => (w.replace(EDGE_PUNCT_REGEX, '').length > 0 ? i : -1))
      .filter((i) => i !== -1);

    if (validWordIndices.length === 0) {
      targetWord = cleanText;
      displaySentence = '[__________]';
    } else {
      const poolIdx =
        validWordIndices.length > 2 ? validWordIndices.slice(1, -1) : validWordIndices;
      const pickedIdx = poolIdx[Math.floor(Math.random() * poolIdx.length)];
      const rawWord = words[pickedIdx];
      const coreWord = rawWord.replace(EDGE_PUNCT_REGEX, '');
      targetWord = coreWord;
      // Giữ nguyên dấu câu trước/sau từ bị đục lỗ
      const maskedToken = rawWord.replace(coreWord, '[__________]');
      const maskedWords = [...words];
      maskedWords[pickedIdx] = maskedToken;
      displaySentence = maskedWords.join(' ');
    }
  }

  targetWord = stripEdgePunct(targetWord);
  if (!targetWord) targetWord = cleanText;

  const cleanTextKey = normalizeCompareKey(cleanText);
  const targetKey = normalizeCompareKey(targetWord);
  const targetLen = isZh ? Array.from(targetWord).length : targetWord.length;
  const isTargetPureHanzi = isZh && PURE_HANZI_REGEX.test(targetWord);

  /** @type {Set<string>} */
  const seenKeys = new Set([targetKey]);
  /** @type {string[]} */
  const distractors = [];

  /** @param {string} candidate */
  const tryAddDistractor = (candidate) => {
    if (distractors.length >= 3 || !candidate) return;
    const candKey = normalizeCompareKey(candidate);
    if (!candKey || seenKeys.has(candKey)) return;
    seenKeys.add(candKey);
    distractors.push(candidate);
  };

  /**
   * Quét 1 kho thẻ để gom tối đa 3 từ gây nhiễu cùng kích thước/hệ chữ.
   *
   * @param {Record<string, any>[]} cardPool
   */
  const collectDistractorsFromPool = (cardPool) => {
    if (distractors.length >= 3 || !Array.isArray(cardPool) || cardPool.length === 0) return;
    const shuffled = shuffleArray(cardPool);

    for (let cIdx = 0; cIdx < shuffled.length && distractors.length < 3; cIdx++) {
      const card = shuffled[cIdx];
      if (!card || !card.term || normalizeCompareKey(card.term) === cleanTextKey) continue;
      const termStr = String(card.term);

      if (isZh) {
        const chars = Array.from(termStr);
        for (let i = 0; i <= chars.length - targetLen && distractors.length < 3; i++) {
          const chunk = stripEdgePunct(chars.slice(i, i + targetLen).join(''));
          // Bắt buộc thuần Hán khi đáp án gốc thuần Hán (chặn cụm pha tạp như "的A", "1个")
          const isValidZhChunk = isTargetPureHanzi
            ? PURE_HANZI_REGEX.test(chunk)
            : HANZI_REGEX.test(chunk);
          if (chunk && isValidZhChunk && Array.from(chunk).length === targetLen) {
            tryAddDistractor(chunk);
          }
        }
      } else {
        const words = termStr.split(/\s+/);
        for (let i = 0; i < words.length && distractors.length < 3; i++) {
          const cw = stripEdgePunct(words[i]);
          if (cw && Math.abs(cw.length - targetLen) <= 2) {
            tryAddDistractor(cw);
          }
        }
      }
    }
  };

  // Deck-First: quét bộ thẻ đang học trước, chỉ mượn RAM Mirror khi bộ đang học chưa đủ 3 nhiễu
  const { deckCards, masterOnlyCards } = partitionCardPools(deck, safeLang, 'sentence');
  collectDistractorsFromPool(deckCards);
  if (distractors.length < 3) {
    collectDistractorsFromPool(masterOnlyCards);
  }

  if (distractors.length < 3) {
    const fbPool = shuffleArray([...(isZh ? FALLBACK_ZH_CLOZE : FALLBACK_EN_CLOZE)]);
    for (let i = 0; i < fbPool.length && distractors.length < 3; i++) {
      let adjustedFw = fbPool[i];
      if (isZh && Array.from(adjustedFw).length > targetLen) {
        adjustedFw = Array.from(adjustedFw).slice(0, targetLen).join('');
      }
      tryAddDistractor(adjustedFw);
    }
  }

  let fallbackCounter = 1;
  while (distractors.length < 3) {
    tryAddDistractor(`${targetWord}${fallbackCounter}`);
    fallbackCounter++;
  }

  return {
    targetWord,
    displaySentence: displaySentence.trim(),
    hint: 'Điền từ còn thiếu',
    distractors: distractors.slice(0, 3)
  };
};

/**
 * Thuật toán sinh câu Từ Khác Loại (Odd One Out — Deck-First):
 * 1. Thử dựng câu hoàn toàn từ `deckCards` (100% thuần bộ thẻ đang học).
 * 2. Chỉ khi `deckCards` quá ít hoặc lệch POS (không đủ 3+1) mới gộp `allCards`
 *    nhưng vẫn ưu tiên giữ tối đa thẻ trong `deckCards` trước khi bù từ RAM Mirror.
 * 3. Cuối cùng mới rơi xuống câu dự phòng tĩnh EN/ZH.
 *
 * @param {any[]} [deck=[]]
 * @param {any} [lang]
 * @returns {OfflineOddOneOutResult}
 */
export const offlineGenerateOddOneOut = (deck = [], lang) => {
  const safeLang = resolveSafeLang(lang);
  const { deckCards, masterOnlyCards, allCards } = partitionCardPools(
    deck,
    safeLang,
    'vocab',
    (c) => !detectSentence(c.term)
  );

  const deckTermSet = new Set(deckCards.map((c) => normalizeCompareKey(c.term)).filter(Boolean));

  // Bước 1 (Deck-First): Dựng câu 100% từ bộ thẻ đang học
  const deckResult = tryBuildOddOneOutFromPool(deckCards, deckTermSet);
  if (deckResult) {
    return deckResult;
  }

  // Bước 2 (RAM Mirror Fallback): Chỉ mở rộng khi bộ thẻ đang học không lập nổi bộ 3+1 POS
  if (masterOnlyCards.length > 0) {
    const expandedResult = tryBuildOddOneOutFromPool(allCards, deckTermSet);
    if (expandedResult) {
      return expandedResult;
    }
  }

  // Bước 3: Câu dự phòng tĩnh cuối cùng
  if (safeLang === 'zh') {
    const zhWords = shuffleArray(['苹果', '香蕉', '西瓜', '猫']);
    return {
      words: zhWords,
      oddWord: '猫',
      explanation: '猫 (Con mèo) là động vật, các từ còn lại là trái cây.',
      isFallback: true
    };
  }

  return {
    words: shuffleArray(['apple', 'banana', 'orange', 'cat']),
    oddWord: 'cat',
    explanation: 'Cat là động vật (Dữ liệu dự phòng Offline).',
    isFallback: true
  };
};