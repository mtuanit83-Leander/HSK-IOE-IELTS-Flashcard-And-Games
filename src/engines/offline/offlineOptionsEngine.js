// ============================================================================
// FILE: src/engines/offline/offlineOptionsEngine.js
// NGUỒN GỐC: Tầng 4 (Engines/Offline) — Giải phẫu gameOfflineEngine.js (Lớp 4 DAG)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 19/12/2026 - 06:29 (GMT+7)
// NHIỆM VỤ: Chuyên trách Động cơ Tạo Đáp Án Nhiễu Ngoại Tuyến (`offlineGenerateOptions`)
//           theo kiến trúc `Deck-First Fallback` + Chốt `2.1 Same-Arity-First`:
//           1. Tách kho `deckCards` vs `masterOnlyCards` qua `partitionCardPools`
//              (chống tự gây nhiễu Homograph & cách ly 100% trên bộ thẻ đủ dùng).
//           2. Tự động bù siêu dữ liệu (`partOfSpeech`, `topic`, `level`) cho thẻ
//              Sổ tay khuyết trường (`resolveEnrichedAnchorCard`) và suy luận cấp độ
//              đại diện của bộ thẻ (`inferDeckLevelSet`) khi cần mượn từ RAM Mirror.
//           3. Nhánh Từ Vựng chiều xuôi (`!isReverse && type !== 'sentence'`):
//              - Phân tầng 4 lớp theo Chốt 2.1 (`A: Deck Cùng số nghĩa` ->
//                `B: RAM Mirror Cùng số nghĩa` -> `C: Deck Khác số nghĩa` ->
//                `D: RAM Mirror Khác số nghĩa`).
//              - Thang đo độ dài mượt `computeSmoothLengthScore` trên `mainText`
//                tối đa 2 nghĩa + Adaptive Top-K Shuffle (`6..14`).
//              - Trạm gác 3 lớp (Độc bản 2 chiều NFC + `displayMainTextSet` +
//                `correctAtomSet` + lọc mềm trùng nghĩa đơn giữa các nhiễu) và
//                trả về `c.definition` NGUYÊN BẢN bảo toàn 100% `lookupCardMetadata`.
//           4. Nhánh Từ Vựng chiều ngược & Câu Văn (Xuôi/Ngược): ưu tiên tuyệt đối
//              `deckCards` trước khi mở `masterOnlyCards`, giữ bất biến thứ tự
//              `[Deck trước ..., RAM Mirror sau ...]` hóa giải bẫy `needed + 4`.
// ============================================================================

import { shuffleArray, detectSentence } from '../../utils/helpers.js';
import {
  HANZI_REGEX,
  EDGE_PUNCT_REGEX,
  normalizeCompareKey,
  safeReplaceWord,
  resolveSafeLang,
  extractTokenSet,
  hasSetIntersection,
  matchEnglishCasing,
  normalizePartOfSpeech
} from './offlineTextUtils.js';
import {
  splitVocabMeanings,
  countDisplayWords,
  hasAnyKeyInSet,
  computeSmoothLengthScore
} from './vocabMeaningParser.js';
import {
  partitionCardPools,
  resolveEnrichedAnchorCard,
  inferDeckLevelSet
} from './offlineMasterPool.js';
import { offlineDistort } from './offlineDistortionEngine.js';

/**
 * @typedef {Object} OptionCandidateEntry
 * @property {Record<string, any>} card
 * @property {string} val
 * @property {string} valKey
 * @property {boolean} isFromDeck
 * @property {boolean} isSentence
 * @property {import('./vocabMeaningParser.js').VocabMeaningParseResult | null} meaningMeta
 */

/**
 * @typedef {OptionCandidateEntry & { score: number }} ScoredOptionCandidate
 */

// ============================================================================
// 1. KHO CỨU HỘ TĨNH CUỐI CÙNG (PHÂN TÁCH RÕ CÂU VĂN VS TỪ VỰNG — EN / ZH)
// ============================================================================

const STATIC_SENTENCE_FALLBACKS = {
  zhReverse: [
    '我每天早上七点起床。',
    '今天天气非常好。',
    '他正在图书馆看书。',
    '我们明天一起去公园吧。',
    '这本书非常有意思。',
    '她很喜欢听音乐。'
  ],
  viNormal: [
    'Tôi thức dậy lúc bảy giờ mỗi sáng.',
    'Thời tiết hôm nay rất đẹp.',
    'Anh ấy đang đọc sách ở thư viện.',
    'Ngày mai chúng ta cùng đi công viên nhé.',
    'Cuốn sách này rất thú vị.',
    'Cô ấy rất thích nghe nhạc.'
  ],
  enReverse: [
    'I wake up at seven every morning.',
    'The weather is very nice today.',
    'He is reading a book in the library.',
    'Let us go to the park together tomorrow.',
    'This book is very interesting.',
    'She really enjoys listening to music.'
  ]
};

const STATIC_VOCAB_FALLBACKS = {
  zhReverse: ['苹果', '香蕉', '猫', '狗', '电脑', '桌子', '老师', '学生'],
  viNormal: [
    'Quả táo',
    'Quả chuối',
    'Con mèo',
    'Con chó',
    'Máy tính',
    'Cái bàn',
    'Giáo viên',
    'Học sinh'
  ],
  enReverse: ['Apple', 'Banana', 'Cat', 'Dog', 'Computer', 'Table', 'Teacher', 'Student']
};

// ============================================================================
// 2. HÀM PHỤ TRỢ NỘI BỘ (ADAPTIVE TOP-K, XÂY DỰNG ỨNG VIÊN & BẪY TRÁO TỪ)
// ============================================================================

/**
 * Cửa sổ tuyển chọn tinh hoa có kiểm soát (Adaptive Top-K Shuffle):
 * Xáo trộn nhóm ứng viên sát đỉnh (`score >= topScore - delta`, kẹp `[minWindow, maxWindow]`)
 * và giữ phần đuôi đã xáo trộn làm dự phòng khi Trạm gác loại bớt ứng viên trùng nghĩa.
 *
 * @param {ScoredOptionCandidate[]} sortedItems
 * @param {number} [minWindow=6]
 * @param {number} [maxWindow=14]
 * @param {number} [scoreDelta=2.5]
 * @returns {ScoredOptionCandidate[]}
 */
const orderWithAdaptiveTopK = (
  sortedItems,
  minWindow = 6,
  maxWindow = 14,
  scoreDelta = 2.5
) => {
  if (!Array.isArray(sortedItems) || sortedItems.length <= 1) {
    return Array.isArray(sortedItems) ? sortedItems : [];
  }

  const topScore = sortedItems[0].score;
  let cutoff = 0;
  for (let i = 0; i < sortedItems.length; i++) {
    if (sortedItems[i].score >= topScore - scoreDelta) {
      cutoff = i + 1;
    } else {
      break;
    }
  }

  const windowSize = Math.min(
    sortedItems.length,
    Math.max(Math.min(minWindow, sortedItems.length), Math.min(cutoff, maxWindow))
  );

  const head = shuffleArray(sortedItems.slice(0, windowSize));
  if (windowSize >= sortedItems.length) {
    return head;
  }
  const tail = shuffleArray(sortedItems.slice(windowSize));
  return [...head, ...tail];
};

/**
 * Xây dựng danh sách ứng viên sạch cho 1 kho (`deckCards` hoặc `masterOnlyCards`),
 * khử trùng theo `valKey` xuyên kho để `masterOnlyCards` không bao giờ lặp lại đáp án của `deckCards`.
 *
 * @param {Record<string, any>[]} sourceCards
 * @param {{
 *   isReverse: boolean,
 *   isVocabNormal: boolean,
 *   isFromDeck: boolean,
 *   targetKey: string,
 *   baseTermKey: string,
 *   seenValKeys: Set<string>
 * }} opts
 * @returns {OptionCandidateEntry[]}
 */
const buildCandidateEntries = (sourceCards, opts) => {
  const { isReverse, isVocabNormal, isFromDeck, targetKey, baseTermKey, seenValKeys } = opts;
  /** @type {OptionCandidateEntry[]} */
  const entries = [];

  for (let i = 0; i < sourceCards.length; i++) {
    const c = sourceCards[i];
    if (!c || typeof c !== 'object' || !c.term) continue;

    const rawVal = isReverse ? c.term : c.definition;
    const val = rawVal !== null && rawVal !== undefined ? String(rawVal).trim() : '';
    const valKey = normalizeCompareKey(val);
    const cTermKey = normalizeCompareKey(c.term);

    if (!valKey || valKey === targetKey) continue;
    if (baseTermKey && cTermKey === baseTermKey) continue;
    if (seenValKeys.has(valKey)) continue;

    seenValKeys.add(valKey);
    entries.push({
      card: c,
      val,
      valKey,
      isFromDeck,
      isSentence: detectSentence(c.term),
      meaningMeta: isVocabNormal ? splitVocabMeanings(val, 2) : null
    });
  }

  return entries;
};

/**
 * Tạo bẫy tráo 1 từ trong câu văn chiều ngược (ưu tiên từ vựng trong `deck` trước `master`,
 * khớp hệ chữ EN/ZH, bảo toàn chữ hoa/thường & escape Regex an toàn).
 *
 * @param {string} cleanCorrectText
 * @param {'en' | 'zh'} safeLang
 * @param {string} targetKey
 * @param {Set<string>} originTopicSet
 * @param {OptionCandidateEntry[]} deckNonSentence
 * @param {OptionCandidateEntry[]} masterNonSentence
 * @param {Set<string>} textSet
 * @returns {string}
 */
const tryBuildSentenceSwapTrap = (
  cleanCorrectText,
  safeLang,
  targetKey,
  originTopicSet,
  deckNonSentence,
  masterNonSentence,
  textSet
) => {
  const isChinese = safeLang === 'zh';
  const rawWords = isChinese
    ? Array.from(cleanCorrectText).filter((ch) => HANZI_REGEX.test(ch))
    : cleanCorrectText
        .split(/\s+/)
        .map((w) => w.replace(EDGE_PUNCT_REGEX, ''))
        .filter(Boolean);
  const minLen = isChinese ? 1 : 4;
  const validWords = rawWords.filter((w) => w.length >= minLen);
  if (validWords.length === 0) return '';

  const kw = validWords[Math.floor(Math.random() * validWords.length)];
  const kwKey = normalizeCompareKey(kw);

  // Deck-First: thử tìm từ thay thế trong bộ thẻ đang chơi trước, chỉ mượn Master khi Deck không có
  const candidatePools = [deckNonSentence, masterNonSentence];
  for (let p = 0; p < candidatePools.length; p++) {
    const rawPool = candidatePools[p];
    if (!rawPool || rawPool.length === 0) continue;

    const langMatched = rawPool.filter((entry) => {
      const term = String(entry.card?.term || '').trim();
      if (!term) return false;
      return isChinese ? HANZI_REGEX.test(term) : !HANZI_REGEX.test(term);
    });
    if (langMatched.length === 0) continue;

    let poolFilter =
      originTopicSet.size > 0
        ? langMatched.filter((entry) => hasSetIntersection(originTopicSet, entry.card?.topic))
        : langMatched;
    if (poolFilter.length === 0) poolFilter = langMatched;

    const swapCandidates = poolFilter.filter(
      (entry) => normalizeCompareKey(entry.card?.term) !== kwKey
    );
    if (swapCandidates.length === 0) continue;

    const rawSwapWord = String(
      swapCandidates[Math.floor(Math.random() * swapCandidates.length)].card?.term || ''
    ).trim();
    if (!rawSwapWord) continue;

    const adjustedSwap = isChinese ? rawSwapWord : matchEnglishCasing(kw, rawSwapWord);
    const newSentence = isChinese
      ? cleanCorrectText.replace(kw, adjustedSwap)
      : safeReplaceWord(cleanCorrectText, kw, adjustedSwap);
    const trimmedSentence = String(newSentence || '').trim();
    const newSentenceKey = normalizeCompareKey(trimmedSentence);

    if (trimmedSentence && newSentenceKey !== targetKey && !textSet.has(newSentenceKey)) {
      textSet.add(newSentenceKey);
      return trimmedSentence;
    }
  }

  return '';
};

/**
 * Lấy danh sách cứu hộ tĩnh tương ứng với ngôn ngữ, chiều hỏi & loại Câu/Từ.
 *
 * @param {'en' | 'zh'} safeLang
 * @param {string} type
 * @param {boolean} isReverse
 * @returns {string[]}
 */
const getStaticFallbackPool = (safeLang, type, isReverse) => {
  if (type === 'sentence') {
    if (safeLang === 'zh' && isReverse) return STATIC_SENTENCE_FALLBACKS.zhReverse;
    if (!isReverse) return STATIC_SENTENCE_FALLBACKS.viNormal;
    return STATIC_SENTENCE_FALLBACKS.enReverse;
  }
  if (safeLang === 'zh' && isReverse) return STATIC_VOCAB_FALLBACKS.zhReverse;
  if (!isReverse) return STATIC_VOCAB_FALLBACKS.viNormal;
  return STATIC_VOCAB_FALLBACKS.enReverse;
};

// ============================================================================
// 3. NAMED EXPORT CHÍNH: ĐỘNG CƠ TẠO ĐÁP ÁN NHIỄU NGOẠI TUYẾN (DECK-FIRST)
// ============================================================================

/**
 * Tạo danh sách tối đa `count` đáp án nhiễu ngoại tuyến (giữ nguyên chuỗi gốc của thẻ
 * để bảo toàn 100% `lookupCardMetadata` & Sổ tay, và giữ bất biến thứ tự ưu tiên
 * `[Deck trước ..., RAM Mirror sau ...]`).
 *
 * @param {any} correctText
 * @param {any[]} [deck=[]]
 * @param {any} [lang]
 * @param {string} [type='word']
 * @param {number} [count=3]
 * @param {boolean} [isReverse=false]
 * @param {boolean} [isHard=false]
 * @returns {string[]}
 */
export const offlineGenerateOptions = (
  correctText,
  deck = [],
  lang,
  type = 'word',
  count = 3,
  isReverse = false,
  isHard = false
) => {
  const cleanCorrectText = String(correctText || '').trim();
  if (!cleanCorrectText) return [];

  const safeCount = Math.max(1, Number(count) || 3);
  const safeLang = resolveSafeLang(lang, isReverse ? cleanCorrectText : '');
  const targetKey = normalizeCompareKey(cleanCorrectText);
  const isSentenceType = type === 'sentence';
  const isVocabNormal = !isReverse && !isSentenceType;

  // ==========================================================================
  // BƯỚC 1: TÁCH KHO `DECK-FIRST` & BÙ SIÊU DỮ LIỆU THẺ MỎ NEO SỔ TAY
  // ==========================================================================
  const { deckCards, masterOnlyCards, rawMasterPool } = partitionCardPools(
    deck,
    safeLang,
    type
  );

  const baseCard = resolveEnrichedAnchorCard(targetKey, isReverse, deckCards, rawMasterPool);
  const originTopicSet = extractTokenSet(baseCard.topic);
  const directLevelSet = extractTokenSet(baseCard.level);
  const effectiveLevelSet =
    directLevelSet.size > 0 ? directLevelSet : inferDeckLevelSet(deckCards, 3);
  const originPOS = normalizePartOfSpeech(baseCard.partOfSpeech);
  const baseTermKey = normalizeCompareKey(baseCard.term);

  // ==========================================================================
  // BƯỚC 2: KHỞI TẠO TRẠM GÁC 3 LỚP (ĐỘC BẢN 2 CHIỀU + DISPLAY TEXT + ATOM)
  // ==========================================================================
  /** @type {Set<string>} */
  const textSet = new Set();
  /** @type {Set<string>} */
  const meaningSet = new Set();
  /** @type {Set<string>} */
  const displayMainTextSet = new Set();
  /** @type {Set<string>} */
  const correctAtomSet = new Set();
  /** @type {Set<string>} */
  const usedDistractorAtomSet = new Set();

  if (isReverse) {
    textSet.add(targetKey);
  } else {
    meaningSet.add(targetKey);
  }
  if (baseCard.term) textSet.add(normalizeCompareKey(baseCard.term));
  if (baseCard.displaySentence) textSet.add(normalizeCompareKey(baseCard.displaySentence));
  if (baseCard.definition) meaningSet.add(normalizeCompareKey(baseCard.definition));

  const correctMeaningMeta = isVocabNormal ? splitVocabMeanings(cleanCorrectText, 2) : null;
  if (correctMeaningMeta) {
    const mainKey = normalizeCompareKey(correctMeaningMeta.mainText);
    if (mainKey) displayMainTextSet.add(mainKey);
    correctMeaningMeta.allAtomKeys.forEach((k) => correctAtomSet.add(k));

    if (baseCard.definition) {
      const baseDefMeta = splitVocabMeanings(baseCard.definition, 2);
      const baseMainKey = normalizeCompareKey(baseDefMeta.mainText);
      if (baseMainKey) displayMainTextSet.add(baseMainKey);
      baseDefMeta.allAtomKeys.forEach((k) => correctAtomSet.add(k));
    }
  }

  /** @type {string[]} */
  const finalDistractors = [];

  /**
   * Đẩy danh sách ứng viên đã xếp hạng qua Trạm gác 3 lớp:
   * - Lớp 1: Chống trùng `term` & `definition` 2 chiều chuẩn Unicode NFC.
   * - Lớp 2: Chống trùng chuỗi hiển thị 2 nghĩa đầu (`displayMainTextSet`).
   * - Lớp 3: Cấm tuyệt đối trùng nghĩa đơn với đáp án đúng (`correctAtomSet`) +
   *          lọc mềm chống trùng nghĩa đơn giữa các nhiễu (`usedDistractorAtomSet`).
   *
   * @param {ScoredOptionCandidate[]} candidates
   */
  const pushThroughGatekeeper = (candidates) => {
    if (!Array.isArray(candidates) || candidates.length === 0 || finalDistractors.length >= safeCount) {
      return;
    }

    /** @type {ScoredOptionCandidate[]} */
    const softDeferred = [];

    /**
     * @param {ScoredOptionCandidate[]} list
     * @param {boolean} enforceSoftDistractorAtoms
     */
    const runPass = (list, enforceSoftDistractorAtoms) => {
      for (let i = 0; i < list.length; i++) {
        if (finalDistractors.length >= safeCount) break;
        const item = list[i];
        if (!item || !item.val) continue;

        const cTermKey = normalizeCompareKey(item.card?.term);
        const cDefKey = normalizeCompareKey(item.card?.definition);
        const valKey = item.valKey;

        // Lớp 1: Độc bản 2 chiều NFC
        if ((cTermKey && textSet.has(cTermKey)) || (cDefKey && meaningSet.has(cDefKey))) {
          continue;
        }
        if ((isReverse && textSet.has(valKey)) || (!isReverse && meaningSet.has(valKey))) {
          continue;
        }

        // Lớp 2 & 3 (chỉ áp dụng cho Từ Vựng chiều xuôi)
        /** @type {string} */
        let candMainKey = '';
        /** @type {string[]} */
        let candAtomKeys = [];

        if (isVocabNormal) {
          const meta = item.meaningMeta || splitVocabMeanings(item.val, 2);
          candMainKey = normalizeCompareKey(meta.mainText);
          candAtomKeys = meta.atomKeys;

          if (candMainKey && displayMainTextSet.has(candMainKey)) {
            continue;
          }
          if (hasAnyKeyInSet(candAtomKeys, correctAtomSet)) {
            continue;
          }
          if (enforceSoftDistractorAtoms && hasAnyKeyInSet(candAtomKeys, usedDistractorAtomSet)) {
            softDeferred.push(item);
            continue;
          }
        }

        if (cTermKey) textSet.add(cTermKey);
        if (cDefKey) meaningSet.add(cDefKey);
        if (isReverse) textSet.add(valKey);
        else meaningSet.add(valKey);

        if (isVocabNormal) {
          if (candMainKey) displayMainTextSet.add(candMainKey);
          for (let a = 0; a < candAtomKeys.length; a++) {
            usedDistractorAtomSet.add(candAtomKeys[a]);
          }
        }

        // Trả về chuỗi nguyên bản `item.val` (bảo toàn 100% lookupCardMetadata & Sổ tay)
        finalDistractors.push(item.val);
      }
    };

    runPass(candidates, isVocabNormal);

    // Chỉ nới lỏng lọc mềm giữa các nhiễu nếu lượt cứng chưa gom đủ số lượng trong tầng hiện tại
    if (isVocabNormal && finalDistractors.length < safeCount && softDeferred.length > 0) {
      runPass(softDeferred, false);
    }
  };

  // ==========================================================================
  // BƯỚC 3: XÂY DỰNG 2 KHO ỨNG VIÊN SẠCH (`DECK` TRƯỚC, `MASTER` SAU)
  // ==========================================================================
  /** @type {Set<string>} */
  const seenValKeys = new Set();
  const deckEntries = buildCandidateEntries(deckCards, {
    isReverse,
    isVocabNormal,
    isFromDeck: true,
    targetKey,
    baseTermKey,
    seenValKeys
  });
  const masterEntries = buildCandidateEntries(masterOnlyCards, {
    isReverse,
    isVocabNormal,
    isFromDeck: false,
    targetKey,
    baseTermKey,
    seenValKeys
  });

  // ==========================================================================
  // BƯỚC 4: CHẤM ĐIỂM & PHÂN TẦNG THEO TỪNG CHẾ ĐỘ (GIỮ BẤT BIẾN THỨ TỰ)
  // ==========================================================================
  if (isSentenceType) {
    const deckSentences = deckEntries.filter((e) => e.isSentence);
    const deckNonSentences = deckEntries.filter((e) => !e.isSentence);
    const masterSentences = masterEntries.filter((e) => e.isSentence);
    const masterNonSentences = masterEntries.filter((e) => !e.isSentence);

    /**
     * @param {OptionCandidateEntry[]} pool
     * @param {boolean} withLengthBonus
     * @returns {ScoredOptionCandidate[]}
     */
    const scoreSentencePool = (pool, withLengthBonus) => {
      const targetWordCount = withLengthBonus ? countDisplayWords(cleanCorrectText) : 0;
      return pool
        .map((entry) => {
          let score = entry.isFromDeck ? 1.0 : 0;
          if (hasSetIntersection(originTopicSet, entry.card.topic)) score += 2.0;
          if (hasSetIntersection(effectiveLevelSet, entry.card.level)) score += 1.0;
          if (withLengthBonus) {
            const diff = Math.abs(entry.val.length - cleanCorrectText.length);
            if (diff <= 15) score += 1.0;
            const wordDiff = Math.abs(countDisplayWords(entry.val) - targetWordCount);
            if (wordDiff <= 2) score += 0.5;
          }
          return { ...entry, score };
        })
        .sort((a, b) => b.score - a.score);
    };

    if (!isReverse) {
      // Câu Văn Chiều Xuôi (Deck-First): Deck Câu -> Master Câu -> Deck Nghĩa Dài -> Master Nghĩa Dài
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreSentencePool(deckSentences, true), 6, 16));

      if (finalDistractors.length < safeCount && masterSentences.length > 0) {
        pushThroughGatekeeper(
          orderWithAdaptiveTopK(scoreSentencePool(masterSentences, true), 6, 16)
        );
      }

      const minSentenceMeaningLen = Math.max(12, Math.floor(cleanCorrectText.length * 0.5));
      const filterLongMeaning = (/** @type {OptionCandidateEntry[]} */ pool) =>
        pool.filter(
          (entry) =>
            countDisplayWords(entry.val) >= 4 || entry.val.length >= minSentenceMeaningLen
        );

      if (finalDistractors.length < safeCount && deckNonSentences.length > 0) {
        const deckLongPool = filterLongMeaning(deckNonSentences);
        if (deckLongPool.length > 0) {
          pushThroughGatekeeper(
            orderWithAdaptiveTopK(scoreSentencePool(deckLongPool, true), 6, 14)
          );
        }
      }

      if (finalDistractors.length < safeCount && masterNonSentences.length > 0) {
        const masterLongPool = filterLongMeaning(masterNonSentences);
        if (masterLongPool.length > 0) {
          pushThroughGatekeeper(
            orderWithAdaptiveTopK(scoreSentencePool(masterLongPool, true), 6, 14)
          );
        }
      }
    } else {
      // Câu Văn Chiều Ngược (Deck-First): Bẫy Hard Distort -> Bẫy Tráo 1 từ -> Deck Câu -> Master Câu
      if (isHard) {
        const distorted = offlineDistort(cleanCorrectText, safeLang, type);
        const trap1 = String(distorted?.wrongSentence || '').trim();
        const trapKey = normalizeCompareKey(trap1);
        if (trap1 && trapKey !== targetKey && !textSet.has(trapKey)) {
          textSet.add(trapKey);
          finalDistractors.push(trap1);
        }
      }

      if (finalDistractors.length < safeCount) {
        const swapTrap = tryBuildSentenceSwapTrap(
          cleanCorrectText,
          safeLang,
          targetKey,
          originTopicSet,
          deckNonSentences,
          masterNonSentences,
          textSet
        );
        if (swapTrap) {
          finalDistractors.push(swapTrap);
        }
      }

      if (finalDistractors.length < safeCount && deckSentences.length > 0) {
        pushThroughGatekeeper(orderWithAdaptiveTopK(scoreSentencePool(deckSentences, false), 6, 16));
      }
      if (finalDistractors.length < safeCount && masterSentences.length > 0) {
        pushThroughGatekeeper(
          orderWithAdaptiveTopK(scoreSentencePool(masterSentences, false), 6, 16)
        );
      }
    }
  } else if (isVocabNormal && correctMeaningMeta) {
    // ========================================================================
    // TỪ VỰNG CHIỀU XUÔI: CHỐT `2.1` SAME-ARITY-FIRST (`A -> B -> C -> D`)
    // - Bộ thẻ lớn: dừng 100% ở Tầng A (thuần Deck).
    // - Sổ tay nhỏ lệch nghĩa: mượn đúng thẻ đồng số nghĩa cùng cấp từ RAM Mirror
    //   ở Tầng B để triệt tiêu lộ đáp án 3-chọi-1.
    // ========================================================================
    const targetShownCount = Math.max(1, correctMeaningMeta.shownCount);
    const targetMainText = correctMeaningMeta.mainText;

    const deckVocab = deckEntries.filter((e) => !e.isSentence);
    const deckOverflow = deckEntries.filter((e) => e.isSentence);
    const masterVocab = masterEntries.filter((e) => !e.isSentence);
    const masterOverflow = masterEntries.filter((e) => e.isSentence);

    const deckSameArity = deckVocab.filter(
      (e) => (e.meaningMeta?.shownCount || 1) === targetShownCount
    );
    const deckDiffArity = deckVocab.filter(
      (e) => (e.meaningMeta?.shownCount || 1) !== targetShownCount
    );
    const masterSameArity = masterVocab.filter(
      (e) => (e.meaningMeta?.shownCount || 1) === targetShownCount
    );
    const masterDiffArity = masterVocab.filter(
      (e) => (e.meaningMeta?.shownCount || 1) !== targetShownCount
    );

    /**
     * @param {OptionCandidateEntry[]} pool
     * @returns {ScoredOptionCandidate[]}
     */
    const scoreVocabNormalPool = (pool) =>
      pool
        .map((entry) => {
          let score = entry.isFromDeck ? 1.0 : 0;
          const cPos = normalizePartOfSpeech(entry.card.partOfSpeech);
          if (originPOS && cPos === originPOS) score += 3.0;
          if (hasSetIntersection(originTopicSet, entry.card.topic)) score += 2.0;
          if (hasSetIntersection(effectiveLevelSet, entry.card.level)) score += 1.0;

          const candMainText = entry.meaningMeta?.mainText || entry.val;
          score += computeSmoothLengthScore(targetMainText, candMainText);
          return { ...entry, score };
        })
        .sort((a, b) => b.score - a.score);

    // Tầng A: Bộ thẻ đang chơi + Cùng số nghĩa (1-vs-1 hoặc 2-vs-2)
    if (deckSameArity.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabNormalPool(deckSameArity), 6, 14, 2.5));
    }

    // Tầng B: RAM Mirror cùng cấp độ/POS/Topic + Cùng số nghĩa (chỉ mở khi Tầng A chưa đủ)
    if (finalDistractors.length < safeCount && masterSameArity.length > 0) {
      pushThroughGatekeeper(
        orderWithAdaptiveTopK(scoreVocabNormalPool(masterSameArity), 6, 14, 2.5)
      );
    }

    // Tầng C: Bộ thẻ đang chơi + Khác số nghĩa (Mixed-Arity Fallback ưu tiên sát độ dài)
    if (finalDistractors.length < safeCount && deckDiffArity.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabNormalPool(deckDiffArity), 6, 12, 2.0));
    }

    // Tầng D: RAM Mirror + Khác số nghĩa
    if (finalDistractors.length < safeCount && masterDiffArity.length > 0) {
      pushThroughGatekeeper(
        orderWithAdaptiveTopK(scoreVocabNormalPool(masterDiffArity), 6, 12, 2.0)
      );
    }

    // Tầng dự phòng mở rộng (thẻ câu văn nếu kho từ vựng gần như trống)
    if (finalDistractors.length < safeCount && deckOverflow.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabNormalPool(deckOverflow), 6, 12, 2.5));
    }
    if (finalDistractors.length < safeCount && masterOverflow.length > 0) {
      pushThroughGatekeeper(
        orderWithAdaptiveTopK(scoreVocabNormalPool(masterOverflow), 6, 12, 2.5)
      );
    }
  } else {
    // ========================================================================
    // TỪ VỰNG CHIỀU NGƯỢC (DECK-FIRST): Deck Từ Vựng -> Master Từ Vựng -> Overflow
    // ========================================================================
    const deckVocab = deckEntries.filter((e) => !e.isSentence);
    const deckOverflow = deckEntries.filter((e) => e.isSentence);
    const masterVocab = masterEntries.filter((e) => !e.isSentence);
    const masterOverflow = masterEntries.filter((e) => e.isSentence);
    const correctHeadKey = normalizeCompareKey(cleanCorrectText.charAt(0));
    const correctWordCount = countDisplayWords(cleanCorrectText);

    /**
     * @param {OptionCandidateEntry[]} pool
     * @returns {ScoredOptionCandidate[]}
     */
    const scoreVocabReversePool = (pool) =>
      pool
        .map((entry) => {
          let score = entry.isFromDeck ? 1.0 : 0;
          const cPos = normalizePartOfSpeech(entry.card.partOfSpeech);
          if (originPOS && cPos === originPOS) score += 3.0;
          if (hasSetIntersection(originTopicSet, entry.card.topic)) score += 2.0;
          if (hasSetIntersection(effectiveLevelSet, entry.card.level)) score += 1.0;

          if (Math.abs(entry.val.length - cleanCorrectText.length) <= 2) score += 0.5;
          if (normalizeCompareKey(entry.val.charAt(0)) === correctHeadKey) score += 0.5;
          if (Math.abs(countDisplayWords(entry.val) - correctWordCount) <= 1) score += 0.25;

          return { ...entry, score };
        })
        .sort((a, b) => b.score - a.score);

    if (deckVocab.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabReversePool(deckVocab), 6, 16, 2.5));
    }
    if (finalDistractors.length < safeCount && masterVocab.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabReversePool(masterVocab), 6, 16, 2.5));
    }
    if (finalDistractors.length < safeCount && deckOverflow.length > 0) {
      pushThroughGatekeeper(orderWithAdaptiveTopK(scoreVocabReversePool(deckOverflow), 6, 12, 2.5));
    }
    if (finalDistractors.length < safeCount && masterOverflow.length > 0) {
      pushThroughGatekeeper(
        orderWithAdaptiveTopK(scoreVocabReversePool(masterOverflow), 6, 12, 2.5)
      );
    }
  }

  // ==========================================================================
  // BƯỚC 5: CHỐT CHẶN CỨU HỘ TĨNH CUỐI CÙNG (CHỈ CHẠY KHI CẢ DECK + RAM MIRROR THIẾU)
  // ==========================================================================
  if (finalDistractors.length < safeCount) {
    const fallbackPool = getStaticFallbackPool(safeLang, type, isReverse);
    const targetSet = isReverse ? textSet : meaningSet;

    const shuffledFallback = shuffleArray([...fallbackPool]);
    for (let i = 0; i < shuffledFallback.length; i++) {
      if (finalDistractors.length >= safeCount) break;
      const fw = shuffledFallback[i];
      const fwKey = normalizeCompareKey(fw);
      if (!fwKey || fwKey === targetKey || targetSet.has(fwKey)) continue;

      if (isVocabNormal) {
        const fwMeta = splitVocabMeanings(fw, 2);
        const fwMainKey = normalizeCompareKey(fwMeta.mainText);
        if (fwMainKey && displayMainTextSet.has(fwMainKey)) continue;
        if (hasAnyKeyInSet(fwMeta.atomKeys, correctAtomSet)) continue;
        if (fwMainKey) displayMainTextSet.add(fwMainKey);
      }

      targetSet.add(fwKey);
      finalDistractors.push(fw);
    }

    let fallbackCounter = 1;
    while (finalDistractors.length < safeCount) {
      const generatedFallback = `${cleanCorrectText} (${fallbackCounter})`;
      const genKey = normalizeCompareKey(generatedFallback);
      if (!targetSet.has(genKey)) {
        targetSet.add(genKey);
        finalDistractors.push(generatedFallback);
      }
      fallbackCounter++;
    }
  }

  return finalDistractors.slice(0, safeCount);
};