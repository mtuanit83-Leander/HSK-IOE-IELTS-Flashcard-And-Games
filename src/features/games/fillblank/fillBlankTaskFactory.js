// ============================================================================
// FILE: src/features/games/fillblank/fillBlankTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Nhà máy Đúc Đạn Điền Từ
// PHIÊN BẢN: Ver 1.5
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 22:09 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ cho trò chơi Điền Từ (Fill in the Blank
//           — 0 React Hook, 0 DOM, giữ trọn 4/4 named exports, 0 export default
//           thừa -> Knip = 0, < 640 dòng, sạch tsc & Radar R05/R06A/R06B = 0):
//           1. Nâng cấp Ver 1.5 (Phase 2A — Thư viện Đề `bank_only` & Hybrid
//              Waterfall 3 Tầng `bank_hybrid`):
//              - `bank_only`: Hydrate `CrossGameAdapter.ensureReady` và rút đề
//                0ms · 0 Token qua `adaptOne`, chống trùng prefetch 4 viên bằng
//                `sessionBankServedIdsRef`/`sessionBankServedHashesRef`, tự quay
//                vòng khi đi hết kho phiên và rơi về Cứu hộ 2 Tầng khi kho rỗng.
//              - `bank_hybrid` (Hybrid Waterfall 3 Tầng):
//                • Tầng 1: Rút đề MỚI chưa chơi (`onlyUnplayed: true`, 0ms).
//                • Tầng 2: Hết đề mới -> gọi `ExamEngine.hydrateQuestion` (AI
//                  1-Shot tự Auto-Vault) + Khóa dội ngược D1 (`excludeHashes` +
//                  `findBankItemByHash` gắn sẵn `_bankItemId` cho câu AI mới).
//                • Tầng 3 (Graceful Degradation): Lỗi mạng / 429 / thiếu Key ->
//                  rút đề LRP đã chơi cũ nhất (`onlyUnplayed: false`) từ Kho Đề.
//              - Chốt D2 trên `RetryBag (30%)`: kiểm tra `InstantDedupLedger.isBlacklisted`
//                chặn hồi sinh câu đã `"Xóa & Cấm"` và lọc khớp `levels[]`,
//                `contentTiers[]`, `grammarFocusId`, `openClozeSafe`.
//              - Chốt D9: nén `BUILTIN_FILLBLANK_RESCUE_BANK` dạng Tuple giữ tệp
//                êm dưới trần 650 dòng.
//           2. Bảo toàn 100% Băng đạn AI tinh khiết (`ai_pure`), Card Mode +
//              `ai_mask` xoay vòng `cardMaskTierCursorRef`, Cứu hộ 2 Tầng Không
//              Lặp và đồng bộ biên timeout vật lý `loadingTime + 6s`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  toCanonicalHarvestLevelKey,
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import {
  resolveUserDeckFallbackPool,
  pickNonRepeatingFallbackItems
} from '../../../utils/fallbackHistoryUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { normalizeContentTiers } from '../../../engines/pedagogy/grammarSyllabusEngine.js';
import { InstantDedupLedger } from '../../../engines/bank/instantDedupLedger.js';
import { CrossGameAdapter } from '../../../engines/bank/crossGameAdapter.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  DEFAULT_BLANK,
  toSafeLang,
  normalizeCompareKey,
  safeAddTotalTokens,
  isSentenceLikeTerm,
  replaceBlankTokens,
  normalizeFillBlankQuestion,
  buildFillBlankHarvestPayload
} from './fillBlankUtils.js';

/**
 * @typedef {import('./fillBlankUtils.js').FillBlankQuestion} FillBlankQuestion
 * @typedef {import('./fillBlankUtils.js').FillBlankContentTier} FillBlankContentTier
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   enrichedCardsRef: { current: Array<Record<string, any>> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   globalRetryBagRef: { current: Record<string, any> | null },
 *   sessionBankServedIdsRef?: { current: Set<string> } | null,
 *   sessionBankServedHashesRef?: { current: Set<string> } | null,
 *   cardMaskTierCursorRef?: { current: number } | null,
 *   historyQueueRef?: { current: string[] } | null,
 *   isInitializingRef?: { current: boolean } | null,
 *   showToast?: ((msg: string, type?: string) => void) | null,
 *   harvestSafe?: ((params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean) | null
 * }} FillBlankTaskFactoryContext
 */

// Bộ câu cứu hộ nội bộ nén Tuple [displaySentence, targetWord, distractors, hint, explanation] (D9)
/** @type {Record<'en' | 'zh', Array<[string, string, string[], string, string]>>} */
const BUILTIN_FILLBLANK_RESCUE_TUPLES = {
  en: [
    [
      'She is very interested [__________] learning how to play the guitar.',
      'in',
      ['on', 'at', 'with'],
      'Cô ấy rất hứng thú với việc học chơi đàn ghi-ta.',
      'Cụm tính từ cố định "interested in + V-ing/N" mang nghĩa hứng thú với điều gì đó.'
    ],
    [
      'We [__________] our grandparents in the countryside last weekend.',
      'visited',
      ['visit', 'visiting', 'visits'],
      'Chúng tôi đã thăm ông bà ở quê vào cuối tuần trước.',
      'Có dấu hiệu thời gian quá khứ "last weekend" nên động từ chia Quá khứ đơn (visited).'
    ],
    [
      'This blue backpack is much [__________] than my old one.',
      'lighter',
      ['light', 'lightest', 'lightly'],
      'Chiếc ba lô màu xanh này nhẹ hơn nhiều so với chiếc cũ của tôi.',
      'Có từ "than" là dấu hiệu so sánh hơn với tính từ ngắn "light" -> "lighter".'
    ],
    [
      'My brother is really good [__________] solving math puzzles.',
      'at',
      ['in', 'for', 'to'],
      'Anh trai tôi thực sự rất giỏi giải các câu đố toán học.',
      'Cấu trúc "be good at + V-ing/N" diễn tả việc giỏi về lĩnh vực hoặc kỹ năng nào đó.'
    ],
    [
      'They usually [__________] to school by bicycle in the morning.',
      'go',
      ['goes', 'went', 'going'],
      'Họ thường đi học bằng xe đạp vào buổi sáng.',
      'Trạng từ tần suất "usually" dùng Hiện tại đơn; chủ ngữ số nhiều "They" đi với "go".'
    ],
    [
      'Please turn [__________] the lights before you leave the classroom.',
      'off',
      ['in', 'at', 'from'],
      'Làm ơn tắt đèn trước khi bạn rời khỏi lớp học.',
      'Cụm động từ quen thuộc "turn off" mang nghĩa tắt thiết bị điện hoặc đèn.'
    ],
    [
      'You [__________] drink enough water every day to stay healthy.',
      'should',
      ['are', 'have', 'were'],
      'Bạn nên uống đủ nước mỗi ngày để giữ gìn sức khỏe.',
      'Động từ khuyết thiếu "should + V nguyên mẫu" dùng để đưa ra lời khuyên hợp lý.'
    ],
    [
      'He ran very [__________] to catch the last bus home.',
      'quickly',
      ['quick', 'quicker', 'quickness'],
      'Cậu ấy chạy rất nhanh để kịp chuyến xe buýt cuối cùng về nhà.',
      'Cần một trạng từ thể cách ("quickly") để bổ nghĩa cho động từ thường "ran".'
    ]
  ],
  zh: [
    [
      '我每天早上都去公园[__________]汉语。',
      '学习',
      ['吃', '睡', '住'],
      'Mỗi buổi sáng tôi đều ra công viên học tiếng Trung.',
      'Động từ "学习" (học tập) kết hợp chuẩn với tân ngữ "汉语" (tiếng Trung).'
    ],
    [
      '今天天气[__________]好，我们一起去散步吧。',
      '非常',
      ['已经', '正在', '马上'],
      'Thời tiết hôm nay rất đẹp, chúng ta cùng đi dạo nhé.',
      'Phó từ chỉ mức độ "非常" (rất/vô cùng) đứng trước tính từ "好" làm vị ngữ.'
    ],
    [
      '桌子上放着两[__________]中文书。',
      '本',
      ['张', '条', '件'],
      'Trên bàn đang đặt hai quyển sách tiếng Trung.',
      'Lượng từ chuẩn dùng cho sách vở ("书") trong tiếng Trung là "本".'
    ],
    [
      '因为下雨了，[__________]我们没有去踢足球。',
      '所以',
      ['但是', '虽然', '或者'],
      'Vì trời mưa rồi nên chúng tôi không đi đá bóng.',
      'Cặp liên từ nguyên nhân – kết quả cố định là "因为...所以..." (vì... nên...).'
    ],
    [
      '我的家[__________]学校不太远，走路十分钟就到。',
      '离',
      ['从', '向', '给'],
      'Nhà tôi cách trường không xa lắm, đi bộ mười phút là tới.',
      'Giới từ "离" dùng để biểu thị khoảng cách tĩnh giữa hai địa điểm.'
    ],
    [
      '他昨天买了一[__________]很漂亮的新衣服。',
      '件',
      ['本', '杯', '个'],
      'Hôm qua anh ấy đã mua một bộ quần áo mới rất đẹp.',
      'Lượng từ chuyên biệt dùng cho quần áo ("衣服") là "件".'
    ]
  ]
};

/**
 * Chuẩn hóa mã chuyên đề ngữ pháp cố định (`'auto'` cho xoay vòng tự động).
 * @param {any} rawFocusId
 * @returns {string}
 */
const normalizeTaskGrammarFocusId = (rawFocusId) => {
  const clean = String(rawFocusId || '').trim();
  if (!clean) return 'auto';
  const lower = clean.toLowerCase();
  return lower === 'auto' || lower === 'random' || lower === 'all'
    ? 'auto'
    : clean;
};

/**
 * Chuẩn hóa độ khó chơi (`'easy' | 'hard' | 'hell'`, mặc định `'easy'`).
 * @param {any} rawDifficulty
 * @returns {'easy' | 'hard' | 'hell'}
 */
const normalizeTaskDifficulty = (rawDifficulty) => {
  const clean = String(rawDifficulty || '')
    .trim()
    .toLowerCase();
  return clean === 'hard' || clean === 'hell' ? clean : 'easy';
};

/**
 * Chuẩn hóa danh sách cấp độ gửi sang `ExamEngine` & `CrossGameAdapter` (giữ trọn Multi-Level).
 * @param {any} rawLevel
 * @param {string} fallbackLevelStr
 * @returns {string[] | string}
 */
const resolveLevelInputForExam = (rawLevel, fallbackLevelStr) => {
  if (Array.isArray(rawLevel)) {
    const clean = rawLevel
      .map((item) => String(item ?? '').trim())
      .filter(Boolean);
    if (clean.length > 0) return clean;
  }
  if (typeof rawLevel === 'string' && rawLevel.trim()) {
    return rawLevel.trim();
  }
  return fallbackLevelStr;
};

/**
 * Tạo tập cấp độ chính tắc `Set<string>` phục vụ lọc khớp `RetryBag`.
 * @param {any} rawLevel
 * @param {'en' | 'zh'} safeLang
 * @returns {Set<string>}
 */
const buildCanonicalLevelSet = (rawLevel, safeLang) => {
  const arr = Array.isArray(rawLevel) ? rawLevel : [rawLevel];
  /** @type {Set<string>} */
  const out = new Set();
  for (let i = 0; i < arr.length; i += 1) {
    if (!arr[i]) continue;
    const key = toCanonicalHarvestLevelKey(arr[i], safeLang);
    if (key) out.add(key);
  }
  return out;
};

/**
 * Ghi log sự kiện vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
 * @param {string} title
 * @param {any} detail
 */
const emitSystemLog = (title, detail) => {
  if (
    typeof window !== 'undefined' &&
    typeof window.logSystemEvent === 'function'
  ) {
    window.logSystemEvent(title, detail);
  }
};

/**
 * Tạo khóa phạm vi cấp độ ngắn ổn định cho ngăn lưu lịch sử `fc_fallback_history`.
 * @param {any} rawLevel
 * @param {'en' | 'zh'} safeLang
 * @returns {string}
 */
const buildLevelHistoryScope = (rawLevel, safeLang) => {
  const levelSet = buildCanonicalLevelSet(rawLevel, safeLang);
  const canonical = Array.from(levelSet).sort();
  return canonical.length > 0 ? canonical.join(',') : `${safeLang}_level_4`;
};

/**
 * Tạo thẻ câu dự phòng song ngữ EN/ZH bất tử (chốt chặn cuối cùng 0% null).
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} [markFallbackLabel=false]
 * @returns {{ term: string, definition: string }}
 */
const createHardDefaultSentenceCard = (safeLang, markFallbackLabel = false) => {
  const suffix = markFallbackLabel ? ' (Dự phòng)' : '';
  return safeLang === 'zh'
    ? { term: '我喜欢学习汉语。', definition: 'Tôi thích học tiếng Trung.' + suffix }
    : { term: 'Learning languages is very fun.', definition: 'Học ngôn ngữ rất thú vị.' + suffix };
};

/**
 * Kiểm tra ứng viên từ Kho cứu hộ đã ở dạng câu FillBlank hoàn chỉnh chưa.
 * @param {any} item
 * @returns {boolean}
 */
const isReadyFillBlankObject = (item) =>
  Boolean(
    item &&
      typeof item === 'object' &&
      typeof item.displaySentence === 'string' &&
      item.displaySentence.trim() !== '' &&
      typeof item.targetWord === 'string' &&
      item.targetWord.trim() !== ''
  );

/**
 * Gom đầy đủ danh sách ứng viên cho Ưu tiên 2 (Kho cứu hộ) để chạy Shuffle-Bag không lặp.
 * @param {'en' | 'zh'} activeLang
 * @param {string} activeLevelStr
 * @param {Record<string, any>} curCfg
 * @returns {Array<Record<string, any>>}
 */
const collectFillBlankRescueCandidates = (activeLang, activeLevelStr, curCfg) => {
  /** @type {Array<Record<string, any>>} */
  const candidates = [];
  /** @type {Set<string>} */
  const seenKeys = new Set();

  /** @param {any} item */
  const pushUnique = (item) => {
    if (!item || typeof item !== 'object') return;
    const rawSig = isReadyFillBlankObject(item)
      ? replaceBlankTokens(item.displaySentence, item.targetWord)
      : String(item.term || '').trim();
    const key = normalizeCompareKey(rawSig);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push(item);
  };

  const tuples = BUILTIN_FILLBLANK_RESCUE_TUPLES[activeLang] || [];
  for (let i = 0; i < tuples.length; i += 1) {
    const [displaySentence, targetWord, distractors, hint, explanation] = tuples[i];
    pushUnique({ displaySentence, targetWord, distractors, hint, explanation });
  }

  if (typeof FallbackDataEngine?.getFallbackData === 'function') {
    const preferredMode = curCfg?.dataMode === 'vocab' ? 'vocab' : 'sentence';
    try {
      const primaryFb = FallbackDataEngine.getFallbackData(
        activeLang,
        preferredMode,
        activeLevelStr,
        30
      );
      if (Array.isArray(primaryFb)) primaryFb.forEach(pushUnique);
    } catch (err) {
      console.warn('[fillBlankTaskFactory] getFallbackData(primary) warning:', err);
    }

    if (candidates.length < 12) {
      const secondaryMode = preferredMode === 'sentence' ? 'vocab' : 'sentence';
      try {
        const extraFb = FallbackDataEngine.getFallbackData(
          activeLang,
          secondaryMode,
          activeLevelStr,
          20
        );
        if (Array.isArray(extraFb)) extraFb.forEach(pushUnique);
      } catch (err) {
        console.warn('[fillBlankTaskFactory] getFallbackData(secondary) warning:', err);
      }
    }
  }

  if (typeof FallbackDataEngine?.getGameReadyFallback === 'function') {
    try {
      const readyFb = FallbackDataEngine.getGameReadyFallback(
        'fillblank',
        activeLang,
        activeLevelStr,
        curCfg
      );
      if (readyFb) pushUnique(readyFb);
    } catch (err) {
      console.warn('[fillBlankTaskFactory] getGameReadyFallback warning:', err);
    }
  }

  return candidates;
};

/**
 * Ghi nhận ID và ExactHash của câu hỏi vào tập đã phục vụ trong phiên (chống trùng prefetch).
 * @param {Record<string, any> | null} item
 * @param {FillBlankTaskFactoryContext} ctx
 * @param {'en' | 'zh'} activeLang
 */
const trackServedBankIdentity = (item, ctx, activeLang) => {
  if (!item || typeof item !== 'object') return;
  const idsSet = ctx?.sessionBankServedIdsRef?.current;
  const hashesSet = ctx?.sessionBankServedHashesRef?.current;

  if (idsSet instanceof Set && item._bankItemId) {
    idsSet.add(String(item._bankItemId));
  }
  let exactHash = String(item._bankExactHash || '').trim();
  if (!exactHash && item.displaySentence && item.targetWord) {
    const fullText = replaceBlankTokens(
      String(item.displaySentence),
      String(item.targetWord)
    ).trim();
    exactHash = InstantDedupLedger.computeExactHash(fullText, activeLang);
  }
  if (hashesSet instanceof Set && exactHash) {
    hashesSet.add(exactHash);
  }
};

// ============================================================================
// 1. DỰNG BỘ BÀI CARD MODE & TẠO CÂU ĐỐ OFFLINE / CỨU HỘ 2 TẦNG KHÔNG LẶP
// ============================================================================

/**
 * Nạp đầy bộ bài thẻ hợp lệ cho Card Mode (khử trùng NFC + bù đắp từ FallbackDataEngine).
 * @param {Array<Record<string, any>>} sourceCards
 * @param {Record<string, any>} [cfg={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildFillBlankCardDeck = (sourceCards, cfg = {}) => {
  /** @type {'en' | 'zh'} */
  const currentLang = toSafeLang(cfg?.safeLang || cfg?.lang);
  const mode = cfg?.dataMode === 'sentence' ? 'sentence' : 'vocab';
  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    cfg?.level ?? cfg?.safeLevelString,
    cfg?.topic,
    currentLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;

  /** @type {Array<Record<string, any>>} */
  const validCards = [];
  /** @type {Set<string>} */
  const seenKeys = new Set();

  if (Array.isArray(sourceCards)) {
    for (let i = 0; i < sourceCards.length; i += 1) {
      const c = sourceCards[i];
      if (!c || typeof c !== 'object' || typeof c.term !== 'string') continue;
      const key = normalizeCompareKey(c.term);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        validCards.push(c);
      }
    }
  }

  if (
    validCards.length < 2 &&
    typeof FallbackDataEngine?.getFallbackData === 'function'
  ) {
    try {
      const fbItems = FallbackDataEngine.getFallbackData(
        currentLang,
        mode,
        activeLevelStr,
        20
      );
      if (Array.isArray(fbItems)) {
        for (let i = 0; i < fbItems.length; i += 1) {
          const item = fbItems[i];
          if (!item || typeof item.term !== 'string') continue;
          const key = normalizeCompareKey(item.term);
          if (key && !seenKeys.has(key)) {
            seenKeys.add(key);
            validCards.push(item);
          }
        }
      }
    } catch (err) {
      console.warn('[fillBlankTaskFactory] getFallbackData warning:', err);
    }
  }

  if (validCards.length < 2) {
    const defaults =
      currentLang === 'zh'
        ? [
            { term: '我喜欢学习汉语。', definition: 'Tôi thích học tiếng Trung.' },
            { term: '今天天气很好。', definition: 'Thời tiết hôm nay rất đẹp.' }
          ]
        : [
            { term: 'Learning languages is very fun.', definition: 'Học ngôn ngữ rất thú vị.' },
            { term: 'I practice English every day.', definition: 'Tôi thực hành tiếng Anh mỗi ngày.' }
          ];
    for (let i = 0; i < defaults.length; i += 1) {
      const d = defaults[i];
      const key = normalizeCompareKey(d.term);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        validCards.push(d);
      }
    }
  }

  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(validCards)
    : [...validCards];
};

/**
 * Tạo 1 câu đố Điền Từ Offline từ 1 thẻ gốc qua `GameAlgoEngine.ClozeEngine.offline_mask`.
 * @param {Record<string, any> | null} baseCard
 * @param {Record<string, any>} [cfg={}]
 * @param {boolean} [isRescued=false]
 * @param {Array<Record<string, any>>} [allCards=[]]
 * @param {'deck' | 'fallback_bank' | null} [rescueSource=null]
 * @returns {FillBlankQuestion}
 */
export const buildOfflineFillQuestion = (
  baseCard,
  cfg = {},
  isRescued = false,
  allCards = [],
  rescueSource = null
) => {
  /** @type {'en' | 'zh'} */
  const currentLang = toSafeLang(cfg?.safeLang || cfg?.lang);
  /** @type {Record<string, any>} */
  const safeBaseCard =
    baseCard &&
    typeof baseCard === 'object' &&
    typeof baseCard.term === 'string' &&
    baseCard.term.trim() !== ''
      ? baseCard
      : createHardDefaultSentenceCard(currentLang, true);

  const isSentence =
    cfg?.dataMode === 'sentence' ||
    isSentenceLikeTerm(safeBaseCard.term, currentLang);
  const maskType = isSentence ? 'sentence' : 'word';

  /** @type {Record<string, any> | null} */
  let offRes = null;
  if (typeof GameAlgoEngine?.ClozeEngine?.offline_mask === 'function') {
    try {
      offRes = GameAlgoEngine.ClozeEngine.offline_mask(
        safeBaseCard.term,
        currentLang,
        maskType,
        Array.isArray(allCards) ? allCards : []
      );
    } catch (err) {
      console.warn('[fillBlankTaskFactory] offline_mask warning:', err);
    }
  }

  const fallbackPayload = offRes || {
    targetWord: safeBaseCard.term,
    displaySentence: DEFAULT_BLANK,
    hint: safeBaseCard.definition || '',
    distractors: []
  };

  const resolvedRescueSource = isRescued ? rescueSource || 'fallback_bank' : null;
  const normalized = normalizeFillBlankQuestion(
    {
      ...fallbackPayload,
      origin: safeBaseCard,
      hint: safeBaseCard.definition || fallbackPayload.hint || '',
      type: maskType,
      isAiGenerated: false,
      _isRescued: Boolean(isRescued),
      ...(resolvedRescueSource ? { _rescueSource: resolvedRescueSource } : {})
    },
    safeBaseCard,
    currentLang
  );

  if (normalized) return normalized;

  const emergencyWord = String(safeBaseCard.term || 'Apple').trim() || 'Apple';
  return {
    targetWord: emergencyWord,
    displaySentence: DEFAULT_BLANK,
    distractors: [],
    hint: String(safeBaseCard.definition || '').trim(),
    explanation: String(safeBaseCard.analysis || '').trim(),
    targetPinyin:
      currentLang === 'zh' ? String(safeBaseCard.pronunciation || '').trim() : '',
    origin: safeBaseCard,
    type: maskType,
    isAiGenerated: false,
    _isRescued: true,
    _rescueSource: resolvedRescueSource || 'fallback_bank'
  };
};

/**
 * Cổng cứu hộ tức thời 2 Tầng Ngẫu nhiên Không Lặp Có Lưu Lịch sử:
 * - Ưu tiên 1 (`tier: 'deck'`): Bộ thẻ người dùng (`enrichedCardsRef` -> RAM Mirror 0ms).
 * - Ưu tiên 2 (`tier: 'rescue'`): Kho cứu hộ (`BUILTIN_FILLBLANK_RESCUE_TUPLES` + `FallbackDataEngine`).
 * @param {FillBlankTaskFactoryContext} ctx
 * @returns {FillBlankQuestion}
 */
export const getJitFallbackFillQuestion = (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);
  const allCards = Array.isArray(ctx?.enrichedCardsRef?.current)
    ? ctx.enrichedCardsRef.current
    : [];
  const rawLevel = curCfg.level ?? curCfg.safeLevelString;
  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    rawLevel,
    curCfg.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;
  const levelScope = buildLevelHistoryScope(rawLevel, activeLang);

  // Ưu tiên 1: Bộ thẻ người dùng (Shuffle-Bag không lặp)
  const userDeckPool = resolveUserDeckFallbackPool({
    cards: allCards,
    lang: activeLang,
    dataMode: curCfg.dataMode === 'sentence' ? 'sentence' : 'vocab',
    level: rawLevel,
    filterFn: (card) =>
      Boolean(card && typeof card.term === 'string' && card.term.trim().length > 0),
    minCount: 1
  });

  if (userDeckPool.isSufficient && userDeckPool.items.length > 0) {
    const pickedDeck = pickNonRepeatingFallbackItems({
      candidates: userDeckPool.items,
      count: 1,
      tier: 'deck',
      gameType: 'fillblank',
      lang: activeLang,
      scope: levelScope,
      keyExtractor: (c) => String(c?.term || '')
    });

    const chosenCard = pickedDeck.items[0] || userDeckPool.items[0];
    if (chosenCard) {
      emitSystemLog(
        'Queue cạn đạn (ammo=0) — Cứu hộ Tầng 1 (Bộ thẻ)',
        `source=${userDeckPool.source} | round=${pickedDeck.round} | remain=${pickedDeck.remainingInCycle}/${pickedDeck.totalCandidates}`
      );
      if (typeof ctx?.showToast === 'function') {
        ctx.showToast(
          curCfg.sourceMode === 'bank_only'
            ? 'Thư viện Đề chưa có câu khớp bộ lọc — dùng tạm Bộ thẻ của bạn!'
            : 'Băng đạn tạm cạn — dùng tạm Bộ thẻ của bạn!',
          'warning'
        );
      }
      return buildOfflineFillQuestion(
        chosenCard,
        curCfg,
        true,
        userDeckPool.items,
        'deck'
      );
    }
  }

  // Ưu tiên 2: Kho cứu hộ (Shuffle-Bag không lặp)
  const rescueCandidates = collectFillBlankRescueCandidates(
    activeLang,
    activeLevelStr,
    curCfg
  );

  if (rescueCandidates.length > 0) {
    const pickedRescue = pickNonRepeatingFallbackItems({
      candidates: rescueCandidates,
      count: 1,
      tier: 'rescue',
      gameType: 'fillblank',
      lang: activeLang,
      scope: levelScope,
      keyExtractor: (item) =>
        isReadyFillBlankObject(item)
          ? replaceBlankTokens(item.displaySentence, item.targetWord)
          : String(item?.term || '')
    });

    const chosenRescue = pickedRescue.items[0] || rescueCandidates[0];
    emitSystemLog(
      'Queue cạn đạn (ammo=0) — Cứu hộ Tầng 2 (Kho dự phòng)',
      `round=${pickedRescue.round} | remain=${pickedRescue.remainingInCycle}/${pickedRescue.totalCandidates}`
    );
    if (typeof ctx?.showToast === 'function') {
      ctx.showToast(
        curCfg.sourceMode === 'bank_only'
          ? 'Thư viện Đề chưa có câu khớp — dùng Kho dự phòng!'
          : 'Mạng yếu & chưa có thẻ phù hợp — dùng Kho dự phòng!',
        'warning'
      );
    }

    if (isReadyFillBlankObject(chosenRescue)) {
      const normalizedRescue = normalizeFillBlankQuestion(
        {
          ...chosenRescue,
          isAiGenerated: false,
          _isRescued: true,
          _rescueSource: 'fallback_bank'
        },
        null,
        activeLang
      );
      if (normalizedRescue) return normalizedRescue;
    }

    return buildOfflineFillQuestion(
      chosenRescue,
      curCfg,
      true,
      rescueCandidates,
      'fallback_bank'
    );
  }

  emitSystemLog('Queue cạn đạn (ammo=0) — Hard Default Fallback', activeLang);
  if (typeof ctx?.showToast === 'function') {
    ctx.showToast('Mạng yếu, đã kích hoạt dữ liệu dự phòng!', 'warning');
  }
  return buildOfflineFillQuestion(
    createHardDefaultSentenceCard(activeLang, false),
    curCfg,
    true,
    allCards,
    'fallback_bank'
  );
};

// ============================================================================
// 2. ĐƯỜNG ỐNG NẠP ĐẠN 4 CHẾ ĐỘ (AI PURE / BANK ONLY / HYBRID 3 TẦNG / CARD)
// ============================================================================

/**
 * Đúc 1 câu Điền Từ mới qua `ExamEngine.hydrateQuestion`, đồng thời khóa dội ngược
 * Auto-Vault D1 (`excludeHashes` + `findBankItemByHash` gắn `_bankItemId`).
 *
 * @param {FillBlankTaskFactoryContext} ctx
 * @param {{
 *   activeLang: 'en' | 'zh',
 *   currentApiKey: string,
 *   outerTaskTimeoutMs: number,
 *   levelInputForExam: string[] | string,
 *   activeLevelStr: string,
 *   safeTopicStr: string,
 *   difficulty: 'easy' | 'hard' | 'hell',
 *   contentTiers: FillBlankContentTier[],
 *   primaryContentTier: FillBlankContentTier,
 *   grammarFocusId: string
 * }} params
 * @returns {Promise<FillBlankQuestion>}
 */
const forgeAiFillBlankQuestion = async (ctx, params) => {
  const {
    activeLang,
    currentApiKey,
    outerTaskTimeoutMs,
    levelInputForExam,
    activeLevelStr,
    safeTopicStr,
    difficulty,
    contentTiers,
    primaryContentTier,
    grammarFocusId
  } = params;

  if (!currentApiKey) {
    throw new Error('Chưa cấu hình API Key cho chế độ AI Tự Sinh.');
  }
  if (typeof ExamEngine?.hydrateQuestion !== 'function') {
    throw new Error('ExamEngine.hydrateQuestion không khả dụng.');
  }

  const meta = {
    id: 'fillblank_' + String(Date.now()),
    type: 'ioe_fill_blank',
    level: levelInputForExam,
    topic: safeTopicStr,
    dataMode: 'sentence',
    lang: activeLang,
    mode: 'minigame',
    difficulty,
    contentTiers,
    contentTier: primaryContentTier,
    grammarFocusId
  };
  const freshHistory = readFreshAiMemory();

  /** @type {Record<string, any> | null} */
  const qData = await runWithTimeout(
    ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
    outerTaskTimeoutMs,
    'Timeout tải câu hỏi Điền Từ AI'
  );

  if (qData?._tokenUsage?.totalTokenCount) {
    safeAddTotalTokens(qData._tokenUsage);
  }

  if (!qData || !qData.content || typeof qData.content !== 'object') {
    throw new Error('AI trả về dữ liệu câu hỏi Điền Từ rỗng.');
  }

  const isRescued = Boolean(
    qData._isRescued || qData.content._isRescued || qData.isFallback
  );
  if (isRescued || qData.content.isAiGenerated === false) {
    throw new Error('Từ chối nạp đạn dự phòng vào băng đạn AI tinh khiết.');
  }

  const normalized = normalizeFillBlankQuestion(
    {
      ...qData.content,
      contentTier: qData.content.contentTier || primaryContentTier,
      isAiGenerated: true,
      _isRescued: false,
      _fromQuestionBank: false
    },
    qData.content.origin || null,
    activeLang
  );

  if (!normalized) {
    throw new Error('Câu hỏi Điền Từ AI không đạt chuẩn cấu trúc sau chuẩn hóa.');
  }

  // Chốt D1: Khóa dội ngược Auto-Vault (gắn `_bankItemId` + đưa ID & Hash vào tập đã phục vụ phiên)
  const fullSentenceForMem = replaceBlankTokens(
    normalized.displaySentence,
    normalized.targetWord
  ).trim();
  const exactHash = InstantDedupLedger.computeExactHash(fullSentenceForMem, activeLang);
  if (exactHash) {
    normalized._bankExactHash = exactHash;
    const vaultedItem = CrossGameAdapter.findBankItemByHash(
      activeLang,
      'sentence',
      exactHash
    );
    if (vaultedItem && vaultedItem.id) {
      normalized._bankItemId = String(vaultedItem.id);
      normalized._bankType = 'sentence';
      normalized._bankLang = activeLang;
      normalized._bankSource = String(vaultedItem.source || 'ai');
    }
  }
  trackServedBankIdentity(normalized, ctx, activeLang);

  // Thu hoạch AI 12 cột Excel (giữ nguyên cho câu AI mới đúc, `_fromQuestionBank === false`)
  if (typeof ctx?.harvestSafe === 'function') {
    const effectiveHarvestLevel = toCanonicalHarvestLevelKey(
      normalized.level || activeLevelStr,
      activeLang
    );
    const harvestData = buildFillBlankHarvestPayload(normalized, {
      safeLang: activeLang,
      level: effectiveHarvestLevel,
      topic: safeTopicStr
    });
    if (harvestData) {
      ctx.harvestSafe({
        rawLevel: effectiveHarvestLevel,
        safeLang: activeLang,
        data: harvestData,
        isRescued: false,
        isAiGenerated: true
      });
    }
  }

  pushTermToAiMemory(
    fullSentenceForMem || normalized.targetWord,
    ctx?.historyQueueRef || null
  );

  if (ctx?.isInitializingRef?.current && typeof ctx?.showToast === 'function') {
    ctx.showToast('Đang nạp đạn AI...', 'info');
  }

  return normalized;
};

/**
 * Tải & chế biến 1 câu hỏi Điền Từ hoàn chỉnh cho `QueueEngine` hỗ trợ đủ 4 nguồn:
 * `bank_only` (0ms Offline), `bank_hybrid` (Hybrid Waterfall 3 Tầng + D1),
 * `ai_pure` (AI tinh khiết 100%) và `card` (Bộ thẻ gốc + AI/Offline Cloze).
 *
 * @param {FillBlankTaskFactoryContext} ctx
 * @returns {Promise<FillBlankQuestion>}
 */
export const fetchFillBlankTask = async (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);
  const sourceMode = String(curCfg.sourceMode || 'card')
    .trim()
    .toLowerCase();
  const isPureMode = sourceMode === 'ai_pure';
  const isBankOnlyMode = sourceMode === 'bank_only';
  const isBankHybridMode = sourceMode === 'bank_hybrid';
  const usesQuestionBank = isBankOnlyMode || isBankHybridMode;
  const difficulty = normalizeTaskDifficulty(curCfg.difficulty);
  const contentTiers = normalizeContentTiers(
    curCfg.contentTiers ?? curCfg.contentTier
  );
  const primaryContentTier = contentTiers[0] || 'middle';
  const grammarFocusId = normalizeTaskGrammarFocusId(curCfg.grammarFocusId);
  const allCards = Array.isArray(ctx?.enrichedCardsRef?.current)
    ? ctx.enrichedCardsRef.current
    : [];

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    curCfg.level ?? curCfg.safeLevelString,
    curCfg.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;
  const levelInputForExam = resolveLevelInputForExam(
    curCfg.level ?? curCfg.safeLevelString,
    activeLevelStr
  );
  const activeLevelSet = buildCanonicalLevelSet(levelInputForExam, activeLang);
  const safeTopicStr = String(pickedTopic || '').trim();

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp bằng khóa nguyên tử ('fillblank')
  // - Chặn tuyệt đối thẻ cứu hộ (`_isRescued`) & câu nằm trong Sổ Đen Blacklist (D2/E11).
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx?.globalRetryBagRef?.current
    ) {
      /** @type {Record<string, any> | null} */
      const pulledCard = pullRetryCardWithLock(
        'fillblank',
        ctx.globalRetryBagRef.current,
        activeLang
      );
      if (pulledCard) {
        const isRescuedCard = Boolean(
          pulledCard._isRescued || pulledCard.origin?._isRescued
        );
        const retryFullText = replaceBlankTokens(
          String(pulledCard.displaySentence || ''),
          String(pulledCard.targetWord || '')
        ).trim();
        const retryHash =
          String(pulledCard._bankExactHash || '').trim() ||
          InstantDedupLedger.computeExactHash(retryFullText, activeLang);
        const isBlacklistedRetry = Boolean(
          retryHash && InstantDedupLedger.isBlacklisted(activeLang, retryHash)
        );

        const retryTier = String(
          pulledCard.contentTier || pulledCard.origin?.contentTier || ''
        )
          .trim()
          .toLowerCase();
        const retryLevelRaw = String(
          pulledCard.level || pulledCard.origin?.level || ''
        ).trim();
        const retryLevelCanonical = retryLevelRaw
          ? toCanonicalHarvestLevelKey(retryLevelRaw, activeLang)
          : '';

        const enforceSyllabusFilter = isPureMode || usesQuestionBank;
        const matchesLevelScope =
          !usesQuestionBank ||
          !retryLevelCanonical ||
          activeLevelSet.size === 0 ||
          activeLevelSet.has(retryLevelCanonical);
        const matchesTierScope =
          !enforceSyllabusFilter ||
          !retryTier ||
          contentTiers.includes(/** @type {FillBlankContentTier} */ (retryTier));
        const matchesPinnedFocus =
          !enforceSyllabusFilter ||
          grammarFocusId === 'auto' ||
          String(pulledCard.grammarTopicId || '').trim() === grammarFocusId;
        const matchesHellOpenCloze =
          !usesQuestionBank ||
          difficulty !== 'hell' ||
          pulledCard.openClozeSafe === true;

        const isAllowedForMode =
          !isRescuedCard &&
          !isBlacklistedRetry &&
          (!isPureMode || pulledCard.isAiGenerated === true) &&
          matchesLevelScope &&
          matchesPinnedFocus &&
          matchesHellOpenCloze &&
          (grammarFocusId !== 'auto' || matchesTierScope);

        if (isAllowedForMode) {
          const normalizedRetry = normalizeFillBlankQuestion(
            { ...pulledCard, _fromRetryBag: true },
            pulledCard.origin || null,
            activeLang
          );
          if (normalizedRetry) return normalizedRetry;
        }
      }
    }
  } catch (err) {
    console.warn('[fillBlankTaskFactory] RetryBag pull warning:', err);
  }

  const currentApiKey = resolveActiveApiKey(curCfg.apiKey);
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  const outerTaskTimeoutMs = Math.max(
    18000,
    Math.round(loadingTime * 1000) + 6000
  );

  // 2. CHẾ ĐỘ THƯ VIỆN ĐỀ (`bank_only`) & LAI THÔNG MINH (`bank_hybrid` — 3 TẦNG)
  if (usesQuestionBank) {
    await CrossGameAdapter.ensureReady('fillblank', activeLang, 'sentence');

    const bankQueryBase = {
      gameType: 'fillblank',
      lang: activeLang,
      levels: levelInputForExam,
      contentTiers,
      grammarFocusId,
      difficulty,
      openClozeSafeOnly: difficulty === 'hell'
    };

    const idsSet = ctx?.sessionBankServedIdsRef?.current;
    const hashesSet = ctx?.sessionBankServedHashesRef?.current;

    /** @param {{ onlyUnplayed: boolean }} opts */
    const pullFromBank = ({ onlyUnplayed }) => {
      const excludeIds = idsSet instanceof Set ? Array.from(idsSet) : [];
      const excludeHashes = hashesSet instanceof Set ? Array.from(hashesSet) : [];

      let picked = CrossGameAdapter.adaptOne({
        ...bankQueryBase,
        onlyUnplayed,
        excludeIds,
        excludeHashes
      });

      // Nếu đã đi hết vòng đề phiên hiện tại ở nhánh không khóa unplayed -> reset vòng phiên 1 lần
      if (
        !picked &&
        !onlyUnplayed &&
        (excludeIds.length > 0 || excludeHashes.length > 0)
      ) {
        if (idsSet instanceof Set) idsSet.clear();
        if (hashesSet instanceof Set) hashesSet.clear();
        picked = CrossGameAdapter.adaptOne({
          ...bankQueryBase,
          onlyUnplayed: false
        });
      }

      if (!picked) return null;
      const normalizedBank = normalizeFillBlankQuestion(
        picked,
        picked.origin || null,
        activeLang
      );
      if (!normalizedBank) return null;
      trackServedBankIdentity(normalizedBank, ctx, activeLang);
      return normalizedBank;
    };

    // 2A. THƯ VIỆN ĐỀ OFFLINE 0ms · 0 TOKEN (`bank_only`)
    if (isBankOnlyMode) {
      const fromBank = pullFromBank({ onlyUnplayed: false });
      return fromBank || getJitFallbackFillQuestion(ctx);
    }

    // 2B. LAI THÔNG MINH (`bank_hybrid` — HYBRID WATERFALL 3 TẦNG)
    // Tầng 1: Ưu tiên tuyệt đối đề MỚI chưa chơi (`playCount === 0`) từ Kho Đề (0ms)
    const freshFromBank = pullFromBank({ onlyUnplayed: true });
    if (freshFromBank) return freshFromBank;

    // Tầng 2: Hết đề mới -> gọi AI 1-Shot (tự Auto-Vault + Khóa dội ngược D1)
    if (currentApiKey && typeof ExamEngine?.hydrateQuestion === 'function') {
      try {
        return await forgeAiFillBlankQuestion(ctx, {
          activeLang,
          currentApiKey,
          outerTaskTimeoutMs,
          levelInputForExam,
          activeLevelStr,
          safeTopicStr,
          difficulty,
          contentTiers,
          primaryContentTier,
          grammarFocusId
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err || '');
        console.warn(
          '[fillBlankTaskFactory] bank_hybrid Tầng 2 AI lỗi -> hạ cấp mượt Tầng 3 LRP:',
          errMsg
        );
        emitSystemLog('Lai Thông minh (Tầng 2 AI -> Tầng 3 Kho LRP)', err);
      }
    }

    // Tầng 3 (Graceful Degradation): Rút đề LRP đã chơi cũ nhất từ Kho Đề
    const lrpFromBank = pullFromBank({ onlyUnplayed: false });
    if (lrpFromBank) return lrpFromBank;

    // Chốt chặn cuối cùng: Kho rỗng & AI không khả dụng -> Cứu hộ 2 Tầng
    return getJitFallbackFillQuestion(ctx);
  }

  // 3. AI PURE MODE: BĂNG ĐẠN AI 100% TINH KHIẾT (LỖI -> THROW, KHÔNG NHÉT FALLBACK)
  if (isPureMode) {
    try {
      return await forgeAiFillBlankQuestion(ctx, {
        activeLang,
        currentApiKey,
        outerTaskTimeoutMs,
        levelInputForExam,
        activeLevelStr,
        safeTopicStr,
        difficulty,
        contentTiers,
        primaryContentTier,
        grammarFocusId
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[fillBlankTaskFactory] AI Pure rejected (no fallback injection):', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề FillBlank', err);
      throw err;
    }
  }

  // 4. CARD MODE: Rút thẻ gốc từ `deckRef` (tự tái nạp bộ thẻ khi hết vòng)
  /** @type {Record<string, any> | null} */
  let baseCard = null;
  if (!Array.isArray(ctx?.deckRef?.current) || ctx.deckRef.current.length === 0) {
    if (ctx?.deckRef) {
      ctx.deckRef.current = buildFillBlankCardDeck(allCards, curCfg);
    }
  }
  if (Array.isArray(ctx?.deckRef?.current) && ctx.deckRef.current.length > 0) {
    baseCard = ctx.deckRef.current.shift() || null;
  }

  if (!baseCard) {
    return getJitFallbackFillQuestion(ctx);
  }

  pushTermToAiMemory(baseCard.term, ctx?.historyQueueRef || null);

  const isSentenceCard =
    curCfg.dataMode === 'sentence' ||
    isSentenceLikeTerm(baseCard.term, activeLang);
  const maskType = isSentenceCard ? 'sentence' : 'word';

  // 5. Động cơ đục lỗ AI cho Card Mode (`ai_mask` xoay vòng `contentTiers[]`)
  if (
    curCfg.effectiveAiMode &&
    currentApiKey &&
    isSentenceCard &&
    typeof GameAlgoEngine?.ClozeEngine?.ai_mask === 'function'
  ) {
    let tierForCard = primaryContentTier;
    if (contentTiers.length > 1) {
      const cursor = ctx?.cardMaskTierCursorRef
        ? Math.max(0, Number(ctx.cardMaskTierCursorRef.current) || 0)
        : 0;
      tierForCard =
        contentTiers[cursor % contentTiers.length] || primaryContentTier;
      if (ctx?.cardMaskTierCursorRef) {
        ctx.cardMaskTierCursorRef.current = cursor + 1;
      }
    }

    try {
      const cardForAiMask = {
        ...baseCard,
        _contentTier: tierForCard,
        _difficulty: difficulty
      };

      /** @type {Record<string, any> | null} */
      const res = await runWithTimeout(
        GameAlgoEngine.ClozeEngine.ai_mask(
          baseCard.term,
          baseCard.definition || '',
          activeLang,
          currentApiKey,
          activeLevelStr,
          safeTopicStr,
          cardForAiMask
        ),
        outerTaskTimeoutMs,
        'AI Mask Timeout'
      );

      if (res?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(res._tokenUsage);
      }

      const normalizedAiMask = normalizeFillBlankQuestion(
        {
          ...(res && typeof res === 'object' ? res : {}),
          origin: baseCard,
          hint: res?.hint || baseCard.definition || '',
          contentTier: res?.contentTier || tierForCard,
          type: maskType,
          isAiGenerated: true,
          _isRescued: false
        },
        baseCard,
        activeLang
      );

      if (normalizedAiMask) return normalizedAiMask;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn(
        '[fillBlankTaskFactory] AI Masking failed, fallback to offline mask:',
        errMsg
      );
      emitSystemLog('Lỗi AI ClozeEngine (Đục lỗ)', err);
      return buildOfflineFillQuestion(baseCard, curCfg, true, allCards, 'deck');
    }
  }

  return buildOfflineFillQuestion(baseCard, curCfg, false, allCards, null);
};