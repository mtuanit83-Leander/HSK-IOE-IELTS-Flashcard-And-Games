// ============================================================================
// FILE: src/features/games/fillblank/fillBlankTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/FillBlank) — Nhà máy Đúc Đạn Điền Từ
// PHIÊN BẢN: Ver 1.4
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 09:06 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ cho trò chơi Điền Từ (Fill in the Blank
//           — 0 React Hook, 0 DOM, 4/4 named exports, 0 export default thừa):
//           1. Băng đạn AI 100% Tinh khiết (`sourceMode === 'ai_pure'`):
//              - Khi `ExamEngine.hydrateQuestion` lỗi, quá hạn hoặc trả đạn hỏng /
//                đạn cứu hộ -> BẮT BUỘC `throw err` để `QueueEngine (Ver 1.1)`
//                tự backoff & hồi sinh, TUYỆT ĐỐI KHÔNG tự nhét đạn Dự phòng vào
//                băng đạn AI trong luồng Producer.
//              - Đồng bộ biên timeout vật lý (`loadingTime + 6s` >= `aiFactory`
//                `+ 3s` >= `geminiApi`) diệt 100% Request Thây ma ôm `withApiLock`.
//           2. Nâng cấp Ver 1.4 (Phase 0B — Vá F2 Multi-Level × Multi-Tier &
//              Multi-Select `Low / Middle / High`):
//              - Vá F2: truyền trọn mảng `level` (khi người học chọn Multi-Level
//                ở Header) kèm mảng chính tắc `contentTiers[]` (+ `contentTier`
//                tương thích ngược) sang `ExamEngine.hydrateQuestion` để hợp nhất
//                duy nhất 1 túi Stratified Interleaved Shuffle-Bag `Levels[] ×
//                ContentTiers[]` và giữ Cách ly Sư phạm 100% trên từng câu.
//              - Ưu tiên dùng `normalized.level` thật của từng câu AI khi ghi
//                Harvest Excel 12 cột (`harvestSafe`), không ép về 1 level ngẫu
//                nhiên của phiên.
//              - Lọc `RetryBag (30%)` khớp phạm vi đa bậc `contentTiers[]` (vẫn
//                chấp nhận thẻ cũ chưa gắn bậc, chặn tuyệt đối `_isRescued` và
//                giữ nguyên chốt chuyên đề ghim `grammarFocusId`).
//              - Xoay vòng `cardMaskTierCursorRef` trên `contentTiers[]` cho nhánh
//                Card Mode + AI Đục lỗ (`ai_mask`) để biến hóa vị trí đục lỗ đều
//                giữa các bậc đã tích.
//           3. Bảo toàn 100% Cứu hộ 2 Tầng Ngẫu nhiên Không Lặp Có Lưu Lịch sử
//              (`getJitFallbackFillQuestion`: Bộ thẻ -> Kho dự phòng khi `ammo=0`)
//              và chế độ Địa Ngục 1 lượt Open-Cloze.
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

// Bộ câu cứu hộ nội bộ chuẩn ngữ pháp EN (A2) / ZH (HSK 2-3) dùng bổ sung cho Ưu tiên 2 (Kho cứu hộ)
/** @type {Record<'en' | 'zh', Array<{ displaySentence: string, targetWord: string, distractors: string[], hint: string, explanation: string }>>} */
const BUILTIN_FILLBLANK_RESCUE_BANK = {
  en: [
    {
      displaySentence: 'She is very interested [__________] learning how to play the guitar.',
      targetWord: 'in',
      distractors: ['on', 'at', 'with'],
      hint: 'Cô ấy rất hứng thú với việc học chơi đàn ghi-ta.',
      explanation: 'Cụm tính từ cố định "interested in + V-ing/N" mang nghĩa hứng thú với điều gì đó.'
    },
    {
      displaySentence: 'We [__________] our grandparents in the countryside last weekend.',
      targetWord: 'visited',
      distractors: ['visit', 'visiting', 'visits'],
      hint: 'Chúng tôi đã thăm ông bà ở quê vào cuối tuần trước.',
      explanation: 'Có dấu hiệu thời gian quá khứ "last weekend" nên động từ chia ở thì Quá khứ đơn (visited).'
    },
    {
      displaySentence: 'This blue backpack is much [__________] than my old one.',
      targetWord: 'lighter',
      distractors: ['light', 'lightest', 'lightly'],
      hint: 'Chiếc ba lô màu xanh này nhẹ hơn nhiều so với chiếc cũ của tôi.',
      explanation: 'Có từ "than" là dấu hiệu so sánh hơn với tính từ ngắn "light" -> "lighter".'
    },
    {
      displaySentence: 'My brother is really good [__________] solving math puzzles.',
      targetWord: 'at',
      distractors: ['in', 'for', 'to'],
      hint: 'Anh trai tôi thực sự rất giỏi giải các câu đố toán học.',
      explanation: 'Cấu trúc "be good at + V-ing/N" diễn tả việc giỏi về lĩnh vực hoặc kỹ năng nào đó.'
    },
    {
      displaySentence: 'They usually [__________] to school by bicycle in the morning.',
      targetWord: 'go',
      distractors: ['goes', 'went', 'going'],
      hint: 'Họ thường đi học bằng xe đạp vào buổi sáng.',
      explanation: 'Trạng từ tần suất "usually" dùng với thì Hiện tại đơn; chủ ngữ số nhiều "They" đi với động từ nguyên mẫu "go".'
    },
    {
      displaySentence: 'Please turn [__________] the lights before you leave the classroom.',
      targetWord: 'off',
      distractors: ['in', 'at', 'from'],
      hint: 'Làm ơn tắt đèn trước khi bạn rời khỏi lớp học.',
      explanation: 'Cụm động từ quen thuộc "turn off" mang nghĩa tắt thiết bị điện hoặc đèn.'
    },
    {
      displaySentence: 'You [__________] drink enough water every day to stay healthy.',
      targetWord: 'should',
      distractors: ['are', 'have', 'were'],
      hint: 'Bạn nên uống đủ nước mỗi ngày để giữ gìn sức khỏe.',
      explanation: 'Động từ khuyết thiếu "should + V nguyên mẫu" dùng để đưa ra lời khuyên hợp lý.'
    },
    {
      displaySentence: 'He ran very [__________] to catch the last bus home.',
      targetWord: 'quickly',
      distractors: ['quick', 'quicker', 'quickness'],
      hint: 'Cậu ấy chạy rất nhanh để kịp chuyến xe buýt cuối cùng về nhà.',
      explanation: 'Cần một trạng từ thể cách ("quickly") để bổ nghĩa cho động từ thường "ran".'
    }
  ],
  zh: [
    {
      displaySentence: '我每天早上都去公园[__________]汉语。',
      targetWord: '学习',
      distractors: ['吃', '睡', '住'],
      hint: 'Mỗi buổi sáng tôi đều ra công viên học tiếng Trung.',
      explanation: 'Động từ "学习" (học tập) kết hợp chuẩn với tân ngữ "汉语" (tiếng Trung).'
    },
    {
      displaySentence: '今天天气[__________]好，我们一起去散步吧。',
      targetWord: '非常',
      distractors: ['已经', '正在', '马上'],
      hint: 'Thời tiết hôm nay rất đẹp, chúng ta cùng đi dạo nhé.',
      explanation: 'Phó từ chỉ mức độ "非常" (rất/vô cùng) đứng trước tính từ "好" làm vị ngữ.'
    },
    {
      displaySentence: '桌子上放着两[__________]中文书。',
      targetWord: '本',
      distractors: ['张', '条', '件'],
      hint: 'Trên bàn đang đặt hai quyển sách tiếng Trung.',
      explanation: 'Lượng từ chuẩn dùng cho sách vở ("书") trong tiếng Trung là "本".'
    },
    {
      displaySentence: '因为下雨了，[__________]我们没有去踢足球。',
      targetWord: '所以',
      distractors: ['但是', '虽然', '或者'],
      hint: 'Vì trời mưa rồi nên chúng tôi không đi đá bóng.',
      explanation: 'Cặp liên từ nguyên nhân – kết quả cố định là "因为...所以..." (vì... nên...).'
    },
    {
      displaySentence: '我的家[__________]学校不太远，走路十分钟就到。',
      targetWord: '离',
      distractors: ['从', '向', '给'],
      hint: 'Nhà tôi cách trường không xa lắm, đi bộ mười phút là tới.',
      explanation: 'Giới từ "离" dùng để biểu thị khoảng cách tĩnh giữa hai địa điểm.'
    },
    {
      displaySentence: '他昨天买了一[__________]很漂亮的新衣服。',
      targetWord: '件',
      distractors: ['本', '杯', '个'],
      hint: 'Hôm qua anh ấy đã mua một bộ quần áo mới rất đẹp.',
      explanation: 'Lượng từ chuyên biệt dùng cho quần áo ("衣服") là "件".'
    }
  ]
};

/**
 * Chuẩn hóa mã chuyên đề ngữ pháp cố định (`'auto'` cho xoay vòng tự động).
 *
 * @param {any} rawFocusId
 * @returns {string}
 */
const normalizeTaskGrammarFocusId = (rawFocusId) => {
  const clean = String(rawFocusId || '').trim();
  if (!clean) return 'auto';
  const lower = clean.toLowerCase();
  if (lower === 'auto' || lower === 'random' || lower === 'all') {
    return 'auto';
  }
  return clean;
};

/**
 * Chuẩn hóa độ khó chơi (`'easy' | 'hard' | 'hell'`, mặc định `'easy'`).
 *
 * @param {any} rawDifficulty
 * @returns {'easy' | 'hard' | 'hell'}
 */
const normalizeTaskDifficulty = (rawDifficulty) => {
  const clean = String(rawDifficulty || '')
    .trim()
    .toLowerCase();
  if (clean === 'hard' || clean === 'hell') return clean;
  return 'easy';
};

/**
 * Chuẩn hóa danh sách cấp độ gửi sang `ExamEngine.hydrateQuestion` (Vá F2):
 * giữ nguyên trọn vẹn mảng Multi-Level hợp lệ thay vì cắt còn 1 cấp lẻ.
 *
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
 * Ghi log sự kiện vào Hộp đen hệ thống an toàn (nếu cầu nối sẵn sàng).
 *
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
 *
 * @param {any} rawLevel
 * @param {'en' | 'zh'} safeLang
 * @returns {string}
 */
const buildLevelHistoryScope = (rawLevel, safeLang) => {
  const arr = Array.isArray(rawLevel) ? rawLevel : [rawLevel];
  const canonical = [
    ...new Set(
      arr
        .map((lvl) => (lvl ? toCanonicalHarvestLevelKey(lvl, safeLang) : ''))
        .filter(Boolean)
    )
  ].sort();
  return canonical.length > 0 ? canonical.join(',') : `${safeLang}_level_4`;
};

/**
 * Tạo thẻ câu dự phòng song ngữ EN/ZH bất tử (chốt chặn cuối cùng 0% null).
 *
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} [markFallbackLabel=false]
 * @returns {{ term: string, definition: string }}
 */
const createHardDefaultSentenceCard = (safeLang, markFallbackLabel = false) => {
  const suffix = markFallbackLabel ? ' (Dự phòng)' : '';
  if (safeLang === 'zh') {
    return {
      term: '我喜欢学习汉语。',
      definition: 'Tôi thích học tiếng Trung.' + suffix
    };
  }
  return {
    term: 'Learning languages is very fun.',
    definition: 'Học ngôn ngữ rất thú vị.' + suffix
  };
};

/**
 * Kiểm tra ứng viên từ Kho cứu hộ đã ở dạng câu FillBlank hoàn chỉnh chưa.
 *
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
 *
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

  // 1. Ưu tiên các câu mẫu chuẩn đầy đủ distractors & explanation trong bộ cứu hộ nội bộ
  const builtinList = BUILTIN_FILLBLANK_RESCUE_BANK[activeLang] || [];
  builtinList.forEach(pushUnique);

  // 2. Gom thêm danh sách từ FallbackDataEngine theo đúng ngôn ngữ & cấp độ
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

  // 3. Bổ sung 1 mẫu game-ready từ FallbackDataEngine (nếu có thêm câu khác)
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

// ============================================================================
// 1. DỰNG BỘ BÀI CARD MODE & TẠO CÂU ĐỐ OFFLINE / CỨU HỘ 2 TẦNG KHÔNG LẶP
// ============================================================================

/**
 * Nạp đầy bộ bài thẻ hợp lệ cho Card Mode (khử trùng NFC + bù đắp từ FallbackDataEngine).
 *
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
            {
              term: 'Learning languages is very fun.',
              definition: 'Học ngôn ngữ rất thú vị.'
            },
            {
              term: 'I practice English every day.',
              definition: 'Tôi thực hành tiếng Anh mỗi ngày.'
            }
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
 * Cam kết luôn trả về 1 `FillBlankQuestion` hợp lệ (0% `null`).
 *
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

  // Chốt chặn tuyệt đối chống trả về null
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
 * Cổng cứu hộ tức thời 2 Tầng Ngẫu nhiên Không Lặp Có Lưu Lịch sử
 * (CHỈ được Consumer gọi khi băng đạn AI thực sự bằng `0`):
 * - Ưu tiên 1 (`tier: 'deck'`): Bộ thẻ người dùng (`enrichedCardsRef` -> RAM Mirror 0ms
 *   cùng `lang/dataMode` & đúng `level[]`), trộn ngẫu nhiên không lặp đến hết 1 lượt.
 * - Ưu tiên 2 (`tier: 'rescue'`): Kho cứu hộ (`BUILTIN_FILLBLANK_RESCUE_BANK` +
 *   `FallbackDataEngine`), trộn ngẫu nhiên không lặp đến hết 1 lượt.
 * Cam kết luôn trả về 1 `FillBlankQuestion` hợp lệ (0% `null`).
 *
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

  // --------------------------------------------------------------------------
  // ƯU TIÊN 1: BỘ THẺ NGƯỜI DÙNG (NGẪU NHIÊN KHÔNG LẶP CÓ LƯU LỊCH SỬ)
  // --------------------------------------------------------------------------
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
        'Queue AI cạn đạn (ammo=0) — Cứu hộ Tầng 1 (Bộ thẻ)',
        `source=${userDeckPool.source} | round=${pickedDeck.round} | remain=${pickedDeck.remainingInCycle}/${pickedDeck.totalCandidates}`
      );
      if (typeof ctx?.showToast === 'function') {
        ctx.showToast(
          'Băng đạn AI tạm cạn — dùng tạm Bộ thẻ của bạn!',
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

  // --------------------------------------------------------------------------
  // ƯU TIÊN 2: KHO CỨU HỘ (NGẪU NHIÊN KHÔNG LẶP CÓ LƯU LỊCH SỬ)
  // --------------------------------------------------------------------------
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
      'Queue AI cạn đạn (ammo=0) — Cứu hộ Tầng 2 (Kho dự phòng)',
      `round=${pickedRescue.round} | remain=${pickedRescue.remainingInCycle}/${pickedRescue.totalCandidates}`
    );
    if (typeof ctx?.showToast === 'function') {
      ctx.showToast(
        'Mạng yếu & chưa có thẻ phù hợp — dùng Kho dự phòng!',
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

  // Chốt chặn cuối cùng tuyệt đối (0% null)
  emitSystemLog('Queue AI cạn đạn (ammo=0) — Hard Default Fallback', activeLang);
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
// 2. ĐƯỜNG ỐNG NẠP ĐẠN BẤT ĐỒNG BỘ (BĂNG ĐẠN AI TINH KHIẾT + CARD MODE)
// ============================================================================

/**
 * Tải & chế biến 1 câu hỏi Điền Từ hoàn chỉnh cho `QueueEngine`:
 * - Ở chế độ `ai_pure`: BẮT BUỘC trả câu AI sạch 100% (truyền trọn mảng `level`
 *   + `contentTiers[]` + `grammarFocusId` + `difficulty` sang `ExamEngine.hydrateQuestion`
 *   để hợp nhất 1 túi Shuffle-Bag & giữ Cách ly Sư phạm từng câu) hoặc `throw err`.
 * - Ở chế độ `card`: rút từ `deckRef` và dùng `ai_mask` (xoay vòng `contentTiers[]`
 *   qua `cardMaskTierCursorRef`, truyền bất biến `_contentTier` & `_difficulty`)
 *   hoặc `offline_mask`.
 *
 * @param {FillBlankTaskFactoryContext} ctx
 * @returns {Promise<FillBlankQuestion>}
 */
export const fetchFillBlankTask = async (ctx) => {
  const curCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(curCfg.safeLang || curCfg.lang);
  const isPureMode = curCfg.sourceMode === 'ai_pure';
  const difficulty = normalizeTaskDifficulty(curCfg.difficulty);
  const contentTiers = normalizeContentTiers(
    curCfg.contentTiers ?? curCfg.contentTier
  );
  const primaryContentTier = contentTiers[0] || 'middle';
  const grammarFocusId = normalizeTaskGrammarFocusId(curCfg.grammarFocusId);
  const allCards = Array.isArray(ctx?.enrichedCardsRef?.current)
    ? ctx.enrichedCardsRef.current
    : [];

  // Chuẩn hóa Array Armor cho Level & Topic (giữ nguyên mảng Multi-Level cho ExamEngine)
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
  const safeTopicStr = String(pickedTopic || '').trim();

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp bằng khóa nguyên tử ('fillblank')
  // - Chặn tuyệt đối thẻ cứu hộ (`_isRescued`) ở mọi chế độ.
  // - Ở `ai_pure`: chỉ nhận thẻ `isAiGenerated === true`, khớp chuyên đề ghim
  //   (nếu `grammarFocusId !== 'auto'`) hoặc thuộc `contentTiers[]` hiện tại
  //   (vẫn tương thích ngược thẻ cũ chưa gắn `contentTier`).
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
        const retryTier = String(
          pulledCard.contentTier || pulledCard.origin?.contentTier || ''
        )
          .trim()
          .toLowerCase();
        const matchesTierScope =
          !isPureMode ||
          !retryTier ||
          contentTiers.includes(
            /** @type {FillBlankContentTier} */ (retryTier)
          );
        const matchesPinnedFocus =
          !isPureMode ||
          grammarFocusId === 'auto' ||
          String(pulledCard.grammarTopicId || '').trim() === grammarFocusId;
        const isAllowedForMode =
          !isRescuedCard &&
          (!isPureMode || pulledCard.isAiGenerated === true) &&
          matchesPinnedFocus &&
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

  // Quét API Key 4 tầng & đồng bộ biên timeout vật lý:
  // geminiApi (outer - 2.5s) <= aiFactory (loadingTime + 3s) <= TaskFactory (loadingTime + 6s)
  const currentApiKey = resolveActiveApiKey(curCfg.apiKey);
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  const outerTaskTimeoutMs = Math.max(
    18000,
    Math.round(loadingTime * 1000) + 6000
  );

  // 2. AI PURE MODE: BĂNG ĐẠN AI 100% TINH KHIẾT (LỖI -> THROW, KHÔNG NHÉT FALLBACK)
  if (isPureMode) {
    if (!currentApiKey) {
      throw new Error('Chưa cấu hình API Key cho chế độ AI Tự Sinh.');
    }
    if (typeof ExamEngine?.hydrateQuestion !== 'function') {
      throw new Error('ExamEngine.hydrateQuestion không khả dụng.');
    }

    try {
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
          _isRescued: false
        },
        qData.content.origin || null,
        activeLang
      );

      if (!normalized) {
        throw new Error('Câu hỏi Điền Từ AI không đạt chuẩn cấu trúc sau chuẩn hóa.');
      }

      // Thu hoạch AI chuẩn 2 tham số & 12 cột Excel — ưu tiên cấp độ thật của từng câu AI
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

      // Lưu câu hoàn chỉnh vào bộ nhớ chống lặp (tránh đẩy từ chức năng ngắn gây trùng giả)
      const fullSentenceForMem = replaceBlankTokens(
        normalized.displaySentence,
        normalized.targetWord
      ).trim();
      pushTermToAiMemory(
        fullSentenceForMem || normalized.targetWord,
        ctx?.historyQueueRef || null
      );

      if (ctx?.isInitializingRef?.current && typeof ctx?.showToast === 'function') {
        ctx.showToast('Đang nạp đạn AI...', 'info');
      }

      return normalized;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[fillBlankTaskFactory] AI Pure rejected (no fallback injection):', errMsg);
      emitSystemLog('Lỗi API/Parse Máy Trộn Đề FillBlank', err);
      throw err;
    }
  }

  // 3. CARD MODE: Rút thẻ gốc từ `deckRef` (tự tái nạp bộ thẻ khi hết vòng)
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

  // 4. Cứu hộ khẩn cấp cho Card Mode nếu bộ thẻ trống hoàn toàn
  if (!baseCard) {
    return getJitFallbackFillQuestion(ctx);
  }

  pushTermToAiMemory(baseCard.term, ctx?.historyQueueRef || null);

  const isSentenceCard =
    curCfg.dataMode === 'sentence' ||
    isSentenceLikeTerm(baseCard.term, activeLang);
  const maskType = isSentenceCard ? 'sentence' : 'word';

  // 5. Động cơ đục lỗ AI cho Card Mode (`ai_mask` — xoay vòng `contentTiers[]` & bất biến)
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

      if (normalizedAiMask) {
        return normalizedAiMask;
      }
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

  // 6. Chế độ Offline thuần túy cho Card Mode (0% null)
  return buildOfflineFillQuestion(baseCard, curCfg, false, allCards, null);
};