// ============================================================================
// FILE 70a/144: src/features/games/listening/listeningUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Listening) — Đợt 4C-2 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:32 (GMT+7)
// NHIỆM VỤ: Bộ tiện ích Pure JS chuyên biệt cho trò chơi Đôi Tai Vàng
//           (Listening Comprehension — 0 React, 0 DOM, 0 export default thừa):
//           1. Chuẩn hóa ngôn ngữ EN/ZH (`toSafeLang`), khóa NFC O(1)
//              (`normalizeListeningKey`) và kiểm duyệt chặt chẽ cấu trúc câu
//              hỏi nghe hiểu (`normalizeListeningQuestion`, `extractCorrectAnswerText`).
//           2. Bảo toàn kho kịch bản nghe dự phòng song ngữ 4 EN + 4 ZH (nội bộ)
//              và cổng cứu hộ bất tử 0% null (`getDefaultFallbackListening`).
//           3. Hợp nhất cấu hình theo Array Armor `normalizeLevelAndTopic(..., safeLang)`
//              (Phát hiện #15) qua `resolveListeningConfig`.
//           4. Đóng gói thẻ lỗi sai (`buildListeningMistakeCard`), gói thu hoạch
//              AI chuẩn 12 cột Excel (`buildListeningHarvestPayload`), vá Soft-Lock
//              `wrong_retry` (`sanitizeListeningStatusForSave`) giữ chuẩn
//              `'correct' | 'failed'` khớp `ListeningUI.jsx` và khiên chống
//              `SyntheticEvent` (`resolveFinalStatsOverride`).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   text: string,
 *   isCorrect: boolean
 * }} ListeningOption
 *
 * @typedef {{
 *   audioScript: string,
 *   term: string,
 *   options: ListeningOption[],
 *   correctIndex: number,
 *   explanation: string,
 *   isAiGenerated: boolean,
 *   _isRescued: boolean,
 *   type: 'listening',
 *   topic?: string
 * }} ListeningQuestion
 *
 * @typedef {{
 *   level: any,
 *   topic: any,
 *   pickedLevel: string,
 *   pickedTopic: string,
 *   safeLevelString: string,
 *   canonicalHarvestLevel: string,
 *   sourceMode: string,
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   maxPlays: number
 * }} ResolvedListeningConfig
 */

// ============================================================================
// 1. KHO KỊCH BẢN NGHE DỰ PHÒNG SONG NGỮ NỘI BỘ (4 EN + 4 ZH — SẠCH KNIP)
// ============================================================================

const LISTENING_FALLBACK_POOL = {
  en: [
    {
      audioScript:
        'Hello, my name is John. Every Saturday morning, I eat fresh apples for breakfast and play football with my friends in the park.',
      term: 'What does John eat for breakfast on Saturday morning?',
      options: [
        { text: 'Fresh apples', isCorrect: true },
        { text: 'Bananas and milk', isCorrect: false },
        { text: 'Chocolate cake', isCorrect: false },
        { text: 'Orange juice only', isCorrect: false }
      ],
      explanation:
        'Trong đoạn băng, John nói rõ: "I eat fresh apples for breakfast".'
    },
    {
      audioScript:
        'Good afternoon, passengers. The train to London will depart from Platform 4 at 3:15 PM. Please keep your tickets ready.',
      term: 'Which platform does the train to London leave from?',
      options: [
        { text: 'Platform 4', isCorrect: true },
        { text: 'Platform 3', isCorrect: false },
        { text: 'Platform 5', isCorrect: false },
        { text: 'Platform 15', isCorrect: false }
      ],
      explanation:
        'Thông báo nêu rõ: "The train to London will depart from Platform 4".'
    },
    {
      audioScript:
        'Hi Anna, I am sorry I cannot join the movie tonight. I have to finish my science project before tomorrow morning.',
      term: 'Why can the speaker not join the movie tonight?',
      options: [
        { text: 'To finish a science project', isCorrect: true },
        { text: 'Because of heavy rain', isCorrect: false },
        { text: 'To visit grandparents', isCorrect: false },
        { text: 'Because the tickets sold out', isCorrect: false }
      ],
      explanation:
        'Người nói giải thích: "I have to finish my science project before tomorrow morning".'
    },
    {
      audioScript:
        'Welcome to Sunny Bookstore! Today we offer a twenty percent discount on all English dictionaries and children storybooks.',
      term: 'What is the discount at Sunny Bookstore today?',
      options: [
        { text: '20 percent', isCorrect: true },
        { text: '10 percent', isCorrect: false },
        { text: '30 percent', isCorrect: false },
        { text: '50 percent', isCorrect: false }
      ],
      explanation:
        'Đoạn thông báo nhắc đến mức giảm giá: "a twenty percent discount" (20%).'
    }
  ],
  zh: [
    {
      audioScript:
        '大家好，我叫小明。我每天早上七点起床，喝一杯牛奶，然后坐公共汽车去学校。',
      term: '小明每天早上怎么去学校？',
      options: [
        { text: '坐公共汽车', isCorrect: true },
        { text: '骑自行车', isCorrect: false },
        { text: '走路去', isCorrect: false },
        { text: '坐地铁', isCorrect: false }
      ],
      explanation:
        'Trong đoạn băng, Tiểu Minh nói: "然后坐公共汽车去学校" (sau đó đi xe buýt đến trường).'
    },
    {
      audioScript:
        '女：请问，去图书馆怎么走？男：一直往前走，到红绿灯那儿往右拐，图书馆就在医院对面。',
      term: '图书馆在哪里？',
      options: [
        { text: '在医院对面', isCorrect: true },
        { text: '在学校后面', isCorrect: false },
        { text: '在超市旁边', isCorrect: false },
        { text: '在公园里面', isCorrect: false }
      ],
      explanation:
        'Người chỉ đường nói rõ: "图书馆就在医院对面" (Thư viện nằm ngay đối diện bệnh viện).'
    },
    {
      audioScript:
        '今天天气很好，不冷也不热。下午我和朋友打算去公园打羽毛球，晚上一起吃火锅。',
      term: '他们下午打算做什么？',
      options: [
        { text: '去公园打羽毛球', isCorrect: true },
        { text: '在家看电影', isCorrect: false },
        { text: '去商店买衣服', isCorrect: false },
        { text: '去图书馆学习', isCorrect: false }
      ],
      explanation:
        'Đoạn hội thoại nêu rõ: "下午我和朋友打算去公园打羽毛球" (Buổi chiều dự định ra công viên đánh cầu lông).'
    },
    {
      audioScript:
        '服务员，请给我来一碗牛肉面和一杯热茶，不要太辣，谢谢。',
      term: '客人点了什么？',
      options: [
        { text: '牛肉面和热茶', isCorrect: true },
        { text: '饺子和咖啡', isCorrect: false },
        { text: '炒饭和果汁', isCorrect: false },
        { text: '包子和牛奶', isCorrect: false }
      ],
      explanation:
        'Khách gọi: "一碗牛肉面和一杯热茶" (một bát mì bò và một cốc trà nóng).'
    }
  ]
};

// Bộ đếm xoay vòng nội bộ dự phòng khi caller không truyền fallbackIndexRef
let moduleFallbackCursor = 0;

/**
 * Xáo trộn mảng bất biến an toàn (dùng `Utils.shuffleArray` nếu sẵn sàng).
 *
 * @template T
 * @param {T[]} list
 * @returns {T[]}
 */
const safeShuffleOptions = (list) => {
  const copy = Array.isArray(list) ? list.map((item) => ({ ...item })) : [];
  if (copy.length <= 1) return copy;
  if (Utils && typeof Utils.shuffleArray === 'function') {
    return Utils.shuffleArray(copy);
  }
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

// ============================================================================
// 2. CHUẨN HÓA NGÔN NGỮ, KHÓA NFC & CẤU TRÚC CÂU HỎI NGHE HIỂU
// ============================================================================

/**
 * Chuẩn hóa ngôn ngữ học chỉ chấp nhận `'en' | 'zh'` (R06A = 0).
 *
 * @param {any} lang
 * @returns {'en' | 'zh'}
 */
export const toSafeLang = (lang) => (lang === 'zh' ? 'zh' : 'en');

/**
 * Chuẩn hóa chuỗi Unicode NFC phục vụ đối khớp O(1) (Sổ tay, RetryBag & đáp án).
 *
 * @param {any} text
 * @returns {string}
 */
export const normalizeListeningKey = (text) => {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  try {
    return raw.normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
  } catch {
    return raw.replace(/\s+/g, ' ').toLowerCase();
  }
};

/**
 * Chuẩn hóa & kiểm duyệt nghiêm ngặt 1 câu hỏi nghe hiểu (từ AI, Túi Nháp hoặc Fallback).
 * Đồng bộ sẵn `correctIndex` để Consumer Phương án A (`applyAntiStreak`) cập nhật nhất quán.
 *
 * @param {any} raw
 * @param {boolean} [isAiFlag=false]
 * @returns {ListeningQuestion | null}
 */
export const normalizeListeningQuestion = (raw, isAiFlag = false) => {
  if (!raw || typeof raw !== 'object') return null;

  const audioScript = String(
    raw.audioScript || raw.script || raw.transcript || ''
  ).trim();
  const term = String(raw.term || raw.question || '').trim();
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];

  if (!audioScript || !term || rawOptions.length < 2) return null;

  /** @type {ListeningOption[]} */
  const cleanedOptions = rawOptions
    .map((opt) => {
      if (typeof opt === 'string') {
        return { text: opt.trim(), isCorrect: false };
      }
      return {
        text: String(opt?.text ?? opt?.label ?? '').trim(),
        isCorrect:
          opt?.isCorrect === true ||
          String(opt?.isCorrect || '').toLowerCase() === 'true'
      };
    })
    .filter((o) => o.text.length > 0);

  if (cleanedOptions.length < 2) return null;

  let correctIndex = cleanedOptions.findIndex((o) => o.isCorrect);
  if (correctIndex < 0) {
    // Tự phục hồi nếu đáp án đúng nằm ở trường ngoài `answer` / `correctAnswer`
    const ansHint = normalizeListeningKey(
      raw.answer || raw.correctAnswer || ''
    );
    const matchedIdx = ansHint
      ? cleanedOptions.findIndex(
          (o) => normalizeListeningKey(o.text) === ansHint
        )
      : -1;
    if (matchedIdx >= 0) {
      cleanedOptions[matchedIdx].isCorrect = true;
      correctIndex = matchedIdx;
    } else {
      return null;
    }
  }

  /** @type {ListeningQuestion} */
  const normalized = {
    audioScript,
    term,
    options: cleanedOptions,
    correctIndex,
    explanation: String(raw.explanation || raw.analysis || '').trim(),
    isAiGenerated: Boolean(raw.isAiGenerated ?? isAiFlag),
    _isRescued: Boolean(raw._isRescued || raw?.origin?._isRescued),
    type: 'listening'
  };

  if (raw.topic !== undefined && raw.topic !== null && String(raw.topic).trim() !== '') {
    normalized.topic = Array.isArray(raw.topic)
      ? raw.topic.filter(Boolean).join(', ')
      : String(raw.topic).trim();
  }

  return normalized;
};

/**
 * Lấy văn bản đáp án đúng để đồng bộ Bookmark NFC, Sổ Lỗi Sai & Kho Thu Hoạch.
 *
 * @param {ListeningQuestion | Record<string, any> | null | undefined} question
 * @returns {string}
 */
export const extractCorrectAnswerText = (question) => {
  if (!question || typeof question !== 'object') return '';
  const options = Array.isArray(question.options) ? question.options : [];
  const correctOpt = options.find((o) => o && o.isCorrect);
  return (
    String(correctOpt?.text || '').trim() || String(question.term || '').trim()
  );
};

// ============================================================================
// 3. CỨU HỘ KỊCH BẢN NGHE SONG NGỮ BẤT TỬ (0% NULL)
// ============================================================================

/**
 * Lấy 1 kịch bản nghe dự phòng song ngữ EN/ZH (ưu tiên `FallbackDataEngine`,
 * dự phòng xoay vòng `LISTENING_FALLBACK_POOL` — cam kết 0% trả về `null`).
 *
 * @param {Record<string, any>} [cfg={}]
 * @param {{ current: number } | null} [fallbackIndexRef=null]
 * @returns {ListeningQuestion}
 */
export const getDefaultFallbackListening = (
  cfg = {},
  fallbackIndexRef = null
) => {
  const safeCfg = cfg && typeof cfg === 'object' ? cfg : {};
  const activeLang = toSafeLang(safeCfg.safeLang || safeCfg.lang);
  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    safeCfg.level ?? safeCfg.safeLevelString,
    safeCfg.topic,
    activeLang
  );
  const resolvedLevel = String(
    safeCfg.safeLevelString || pickedLevel || safeLevelString
  );

  // Tầng 1: FallbackDataEngine.getGameReadyFallback('listening', ...)
  try {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getGameReadyFallback === 'function'
    ) {
      const fbResult = FallbackDataEngine.getGameReadyFallback(
        'listening',
        activeLang,
        resolvedLevel,
        safeCfg
      );
      if (fbResult && !String(fbResult.term || '').includes('Lỗi hệ thống')) {
        const normalizedFb = normalizeListeningQuestion(
          { ...fbResult, isAiGenerated: false, _isRescued: true },
          false
        );
        if (normalizedFb) return normalizedFb;
      }
    }
  } catch (err) {
    console.warn('[listeningUtils] FallbackDataEngine warning:', err);
  }

  // Tầng 2: Kho chốt chặn song ngữ nội bộ 4 EN + 4 ZH
  const pool =
    LISTENING_FALLBACK_POOL[activeLang] || LISTENING_FALLBACK_POOL.en;
  const cursor =
    fallbackIndexRef && typeof fallbackIndexRef.current === 'number'
      ? fallbackIndexRef.current
      : moduleFallbackCursor;

  const chosen = pool[Math.abs(cursor) % pool.length] || pool[0];
  if (fallbackIndexRef && typeof fallbackIndexRef.current === 'number') {
    fallbackIndexRef.current += 1;
  } else {
    moduleFallbackCursor = (moduleFallbackCursor + 1) % 1000000;
  }

  const shuffledOptions = safeShuffleOptions(chosen.options);
  const correctIdx = Math.max(
    0,
    shuffledOptions.findIndex((o) => o.isCorrect)
  );

  return {
    audioScript: chosen.audioScript,
    term: chosen.term,
    options: shuffledOptions,
    correctIndex: correctIdx,
    explanation: chosen.explanation,
    isAiGenerated: false,
    _isRescued: true,
    type: 'listening'
  };
};

// ============================================================================
// 4. ĐÓNG GÓI SỔ LỖI SAI & KHO THU HOẠCH AI CHUẨN 12 CỘT EXCEL
// ============================================================================

/**
 * Đóng gói thẻ lỗi sai chuẩn cho Sổ tay Lỗi sai (`onLogWrong`).
 *
 * @param {ListeningQuestion | Record<string, any> | null} question
 * @param {{ safeLevelString?: string, sourceMode?: string }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildListeningMistakeCard = (question, ctx = {}) => {
  if (!question || typeof question !== 'object') return null;

  const ansText = extractCorrectAnswerText(question) || 'Chưa rõ';
  const safeLevel = String(ctx.safeLevelString || 'en_level_4');
  const safeSource = String(ctx.sourceMode || 'ai_pure');

  return {
    id:
      'mistake_' +
      String(Date.now()) +
      '_' +
      Math.random().toString(36).substring(2, 9),
    type: 'mistake',
    term: 'Nghe: ' + String(question.term || ''),
    definition: 'Đáp án: ' + ansText,
    analysis: String(question.explanation || ''),
    example: 'Transcript: ' + String(question.audioScript || ''),
    tags: ['listening', safeLevel, safeSource],
    timestamp: Date.now()
  };
};

/**
 * Đóng gói dữ liệu thu hoạch AI đủ 12 cột chuẩn Excel cho `harvestSafe`
 * (chặn tuyệt đối bản ghi cứu hộ `_isRescued`).
 *
 * @param {ListeningQuestion | Record<string, any> | null} question
 * @param {{ safeLang?: 'en' | 'zh' | string, level?: any, topic?: string }} [ctx={}]
 * @returns {Record<string, any> | null}
 */
export const buildListeningHarvestPayload = (question, ctx = {}) => {
  if (!question || typeof question !== 'object') return null;
  if (question._isRescued || question.isAiGenerated === false) return null;

  const safeLang = toSafeLang(ctx.safeLang);
  const canonicalLevel = toCanonicalHarvestLevelKey(ctx.level, safeLang);
  const correctAns = extractCorrectAnswerText(question);
  const audioScript = String(question.audioScript || '').trim();
  const term = String(question.term || '').trim();
  if (!term || !audioScript) return null;

  const explanation = String(question.explanation || '').trim();
  const topicText =
    String(ctx.topic || question.topic || '').trim() ||
    'Listening Comprehension';

  return {
    term,
    definition: correctAns,
    pronunciation: '',
    analysis:
      'Transcript: ' +
      audioScript +
      (explanation ? '\nGiải thích: ' + explanation : ''),
    sinoViet: '',
    example: audioScript,
    image: '',
    partOfSpeech: 'Listening',
    topic: topicText,
    grammar_type: ['Listening'],
    level: canonicalLevel,
    language: safeLang,
    displaySentence: audioScript,
    targetWord: correctAns,
    hint: term
  };
};

// ============================================================================
// 5. HỢP NHẤT CẤU HÌNH ARRAY ARMOR & KHIÊN AN TOÀN RESUME / SYNTHETIC EVENT
// ============================================================================

/**
 * Hợp nhất cấu hình Đôi Tai Vàng theo thứ tự ưu tiên chuẩn:
 * `savedState.config` -> `config` -> props phẳng -> mặc định an toàn.
 * Chuẩn hóa đầy đủ Array Armor qua `normalizeLevelAndTopic(..., safeLang)`.
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   safeLang?: 'en' | 'zh' | string
 * }} [params={}]
 * @returns {ResolvedListeningConfig}
 */
export const resolveListeningConfig = (params = {}) => {
  const safeLang = toSafeLang(params.safeLang);
  const resumeCfg =
    params.savedState?.config && typeof params.savedState.config === 'object'
      ? params.savedState.config
      : {};
  const incomingCfg =
    params.config && typeof params.config === 'object' ? params.config : {};

  const rawLevel =
    resumeCfg.level ??
    incomingCfg.level ??
    params.currentLevel ??
    (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4');

  const rawTopic =
    resumeCfg.topic ?? incomingCfg.topic ?? params.currentTopic ?? '';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    rawLevel,
    rawTopic,
    safeLang
  );

  const canonicalHarvestLevel = toCanonicalHarvestLevelKey(
    pickedLevel || safeLevelString,
    safeLang
  );

  const sourceMode = String(
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'ai_pure'
  );

  const rawAiMode =
    resumeCfg.aiMode ??
    resumeCfg.isAiMode ??
    incomingCfg.aiMode ??
    incomingCfg.isAiMode;

  const aiMode =
    rawAiMode !== undefined ? Boolean(rawAiMode) : sourceMode === 'ai_pure';
  const isAiMode = Boolean(sourceMode === 'ai_pure' || aiMode);

  const timerMode = Boolean(
    resumeCfg.timerMode ?? incomingCfg.timerMode ?? false
  );

  const rawLimit = Number(resumeCfg.timeLimit ?? incomingCfg.timeLimit);
  const timeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 45;

  const rawMaxPlays = Number(resumeCfg.maxPlays ?? incomingCfg.maxPlays);
  const maxPlays =
    Number.isFinite(rawMaxPlays) && rawMaxPlays > 0 ? rawMaxPlays : 3;

  return {
    level: rawLevel,
    topic: rawTopic,
    pickedLevel,
    pickedTopic,
    safeLevelString,
    canonicalHarvestLevel,
    sourceMode,
    isAiMode,
    aiMode,
    timerMode,
    timeLimit,
    maxPlays
  };
};

/**
 * Làm sạch `checkStatus` trước khi lưu/khôi phục phiên chơi:
 * - Diệt Soft-Lock `wrong_retry` khi lưu giữa nhịp 1000ms rung báo sai.
 * - Giữ nguyên bộ giá trị `'idle' | 'correct' | 'failed'` khớp 100% `ListeningUI.jsx`.
 *
 * @param {any} rawStatus
 * @returns {'idle' | 'correct' | 'failed'}
 */
export const sanitizeListeningStatusForSave = (rawStatus) => {
  if (rawStatus === 'correct') return 'correct';
  if (rawStatus === 'failed') return 'failed';
  return 'idle';
};

/**
 * Khiên chống bẫy React `SyntheticEvent` khi nút UI gọi `onClick={onEndGame}`:
 * Chỉ chấp nhận object thống kê hợp lệ, ngược lại trả về `fallbackStats`.
 *
 * @param {any} statsOverride
 * @param {{ correct?: number, score?: number, time?: number, wrong?: number }} [fallbackStats={}]
 * @returns {{ correct: number, score: number, time: number, wrong: number }}
 */
export const resolveFinalStatsOverride = (
  statsOverride,
  fallbackStats = {}
) => {
  const safeFallback =
    fallbackStats && typeof fallbackStats === 'object' ? fallbackStats : {};
  const isPlainStatsObj = Boolean(
    statsOverride &&
      typeof statsOverride === 'object' &&
      !statsOverride.nativeEvent &&
      typeof statsOverride.preventDefault !== 'function' &&
      (statsOverride.correct !== undefined ||
        statsOverride.wrong !== undefined ||
        statsOverride.score !== undefined ||
        statsOverride.time !== undefined)
  );

  const source = isPlainStatsObj ? statsOverride : safeFallback;
  return {
    correct: Math.max(0, Number(source.correct) || 0),
    score: Math.max(0, Number(source.score) || 0),
    time: Math.max(0, Number(source.time) || 0),
    wrong: Math.max(0, Number(source.wrong) || 0)
  };
};