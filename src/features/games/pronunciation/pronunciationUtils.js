// ============================================================================
// FILE 67a/132: src/features/games/pronunciation/pronunciationUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Pronunciation) — Đợt 4C-1 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 10:00 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích Pure JS chuyên biệt cho trò chơi Vua Ngữ Âm
//           (Pronunciation — 0 React, 0 DOM, 0 vòng lặp DAG, 0 export default):
//           1. Khai báo @typedef tường minh (`PronunciationOption`,
//              `PronunciationQuestion`, `ResolvedPronunciationConfig`) đảm bảo
//              0 lỗi tsc / checkJs.
//           2. Vá dứt điểm BUG mất Chủ đề (`Topic`) của bản gốc Ver 1.1 bằng
//              cách gọi đủ 3 tham số `normalizeLevelAndTopic(..., safeLang)`
//              và đọc đúng `{ pickedLevel, pickedTopic, safeLevelString }`.
//           3. Đóng gói trọn bộ bộ lọc thẻ sạch NFC (`sanitizePronunciationDeck`,
//              `extractCleanBaseCardsFromQueue`), gỡ dấu gạch chân âm vị
//              (`stripPronunciationMarkers`), chuẩn hóa payload (`normalizePronunciationQuestion`),
//              kho dự phòng song ngữ EN/ZH (`getPronunciationFallbackQuestion`),
//              đóng gói Lỗi sai sạch dấu & Thu hoạch AI 12 cột.
//           4. Bổ sung khiên vá Soft-Lock `wrong_retry` (`sanitizePronunciationStatusForSave`)
//              và khiên chống `SyntheticEvent` (`resolveFinalStatsOverride`).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   text: string,
 *   isCorrect: boolean,
 *   ipa: string,
 *   meaning: string
 * }} PronunciationOption
 *
 * @typedef {{
 *   type: 'pronunciation',
 *   lang: 'en' | 'zh',
 *   term: string,
 *   promptText: string,
 *   definition: string,
 *   explanation: string,
 *   options: PronunciationOption[],
 *   isAiGenerated: boolean,
 *   _isRescued: boolean,
 *   originCards?: Array<Record<string, any>>,
 *   origin?: Record<string, any> | null,
 *   correctIndex?: number
 * }} PronunciationQuestion
 *
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   dataMode: string,
 *   level: any,
 *   topic: any,
 *   safeLevelStr: string,
 *   safeTopicStr: string
 * }} ResolvedPronunciationConfig
 */

// ============================================================================
// 1. KHO DỮ LIỆU DỰ PHÒNG SONG NGỮ (EN & ZH) CHẤT LƯỢNG CAO
// ============================================================================

const EN_FALLBACK_PRONUNCIATION_BANK = [
  {
    definition:
      'Từ "tall" có phần gạch chân phát âm là /ɔː/, các từ còn lại phát âm là /æ/.',
    options: [
      { text: 'c*a*t', ipa: '/kæt/', isCorrect: false },
      { text: 'b*a*t', ipa: '/bæt/', isCorrect: false },
      { text: 't*a*ll', ipa: '/tɔːl/', isCorrect: true },
      { text: 'm*a*p', ipa: '/mæp/', isCorrect: false }
    ]
  },
  {
    definition:
      'Từ "moon" có phần gạch chân phát âm dài /uː/, các từ còn lại phát âm ngắn /ʊ/.',
    options: [
      { text: 'b*oo*k', ipa: '/bʊk/', isCorrect: false },
      { text: 'l*oo*k', ipa: '/lʊk/', isCorrect: false },
      { text: 'g*oo*d', ipa: '/ɡʊd/', isCorrect: false },
      { text: 'm*oo*n', ipa: '/muːn/', isCorrect: true }
    ]
  },
  {
    definition:
      'Từ "school" có cụm "ch" phát âm là /k/, các từ còn lại phát âm là /tʃ/.',
    options: [
      { text: '*ch*air', ipa: '/tʃeə(r)/', isCorrect: false },
      { text: '*ch*ild', ipa: '/tʃaɪld/', isCorrect: false },
      { text: '*ch*eese', ipa: '/tʃiːz/', isCorrect: false },
      { text: 's*ch*ool', ipa: '/skuːl/', isCorrect: true }
    ]
  },
  {
    definition:
      'Đuôi "-ed" trong "played" phát âm là /d/, các từ còn lại phát âm là /t/.',
    options: [
      { text: 'work*ed*', ipa: '/wɜːkt/', isCorrect: false },
      { text: 'watch*ed*', ipa: '/wɒtʃt/', isCorrect: false },
      { text: 'stopp*ed*', ipa: '/stɒpt/', isCorrect: false },
      { text: 'play*ed*', ipa: '/pleɪd/', isCorrect: true }
    ]
  },
  {
    definition:
      'Cụm "th" trong "this" là âm hữu thanh /ð/, các từ còn lại là âm vô thanh /θ/.',
    options: [
      { text: '*th*ink', ipa: '/θɪŋk/', isCorrect: false },
      { text: '*th*ank', ipa: '/θæŋk/', isCorrect: false },
      { text: '*th*ree', ipa: '/θriː/', isCorrect: false },
      { text: '*th*is', ipa: '/ðɪs/', isCorrect: true }
    ]
  },
  {
    definition:
      'Nguyên âm "i" trong "sit" phát âm là /ɪ/, các từ còn lại phát âm là /aɪ/.',
    options: [
      { text: 'f*i*ne', ipa: '/faɪn/', isCorrect: false },
      { text: 'l*i*ke', ipa: '/laɪk/', isCorrect: false },
      { text: 't*i*me', ipa: '/taɪm/', isCorrect: false },
      { text: 's*i*t', ipa: '/sɪt/', isCorrect: true }
    ]
  }
];

const ZH_FALLBACK_PRONUNCIATION_BANK = [
  {
    definition:
      'Chữ "马" (mǎ) mang thanh 3, các chữ gạch chân còn lại (妈 mā, 花 huā, 家 jiā) đều mang thanh 1.',
    options: [
      { text: '*妈*妈', ipa: 'māma', isCorrect: false },
      { text: '*花*朵', ipa: 'huāduǒ', isCorrect: false },
      { text: '*家*庭', ipa: 'jiātíng', isCorrect: false },
      { text: '*马*路', ipa: 'mǎlù', isCorrect: true }
    ]
  },
  {
    definition:
      'Chữ "早" (zǎo) có thanh mẫu đầu lưỡi phẳng "z", các chữ còn lại (中 zhōng, 知 zhī, 这 zhè) có thanh mẫu cuốn lưỡi "zh".',
    options: [
      { text: '*中*国', ipa: 'Zhōngguó', isCorrect: false },
      { text: '*知*道', ipa: 'zhīdào', isCorrect: false },
      { text: '*这*里', ipa: 'zhèlǐ', isCorrect: false },
      { text: '*早*上', ipa: 'zǎoshang', isCorrect: true }
    ]
  },
  {
    definition:
      'Chữ "老" (lǎo) mang thanh 3, các chữ gạch chân còn lại (学 xué, 朋 péng, 时 shí) đều mang thanh 2.',
    options: [
      { text: '*学*习', ipa: 'xuéxí', isCorrect: false },
      { text: '*朋*友', ipa: 'péngyou', isCorrect: false },
      { text: '*时*间', ipa: 'shíjiān', isCorrect: false },
      { text: '*老*师', ipa: 'lǎoshī', isCorrect: true }
    ]
  },
  {
    definition:
      'Chữ "草" (cǎo) có thanh mẫu đầu lưỡi "c", các chữ còn lại (吃 chī, 茶 chá, 长 cháng) có thanh mẫu cuốn lưỡi "ch".',
    options: [
      { text: '*吃*饭', ipa: 'chīfàn', isCorrect: false },
      { text: '*茶*叶', ipa: 'cháyè', isCorrect: false },
      { text: '*长*城', ipa: 'Chángchéng', isCorrect: false },
      { text: '*草*地', ipa: 'cǎodì', isCorrect: true }
    ]
  },
  {
    definition:
      'Chữ "四" (sì) có thanh mẫu đầu lưỡi "s", các chữ còn lại (书 shū, 水 shuǐ, 山 shān) có thanh mẫu cuốn lưỡi "sh".',
    options: [
      { text: '*书*本', ipa: 'shūběn', isCorrect: false },
      { text: '*水*果', ipa: 'shuǐguǒ', isCorrect: false },
      { text: '*山*峰', ipa: 'shānfēng', isCorrect: false },
      { text: '*四*季', ipa: 'sìjì', isCorrect: true }
    ]
  },
  {
    definition:
      'Chữ "天" (tiān) mang thanh 1, các chữ gạch chân còn lại (大 dà, 看 kàn, 去 qù) đều mang thanh 4.',
    options: [
      { text: '*大*家', ipa: 'dàjiā', isCorrect: false },
      { text: '*看*书', ipa: 'kànshū', isCorrect: false },
      { text: '*去*年', ipa: 'qùnián', isCorrect: false },
      { text: '*天*气', ipa: 'tiānqì', isCorrect: true }
    ]
  }
];

export const EN_SEED_FALLBACK_CARDS = [
  { term: 'cat' },
  { term: 'school' },
  { term: 'moon' },
  { term: 'think' },
  { term: 'worked' },
  { term: 'time' }
];

export const ZH_SEED_FALLBACK_CARDS = [
  { term: '妈妈' },
  { term: '中国' },
  { term: '学习' },
  { term: '吃饭' },
  { term: '书本' },
  { term: '天气' }
];

// ============================================================================
// 2. HÀM TIỆN ÍCH THUẦN: TOKEN · DẤU GẠCH CHÂN · KHÓA NFC · BỘ LỌC THẺ SẠCH
// ============================================================================

/**
 * Cộng dồn token AI an toàn qua `Utils.safeLocalStorageSet` (0 Radar R05, chống NaN).
 *
 * @param {any} deltaOrUsage
 */
export const safeAddTotalTokens = (deltaOrUsage) => {
  const numericUsed =
    deltaOrUsage && typeof deltaOrUsage === 'object'
      ? Number(deltaOrUsage.totalTokenCount)
      : Number(deltaOrUsage);
  if (!Number.isFinite(numericUsed) || numericUsed <= 0) return;

  try {
    const rawPrev =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsedPrev = parseInt(String(rawPrev || '0'), 10);
    const safePrev =
      Number.isFinite(parsedPrev) && parsedPrev >= 0 ? parsedPrev : 0;
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(
        'fc_total_tokens',
        String(safePrev + Math.floor(numericUsed))
      );
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

/**
 * Gỡ toàn bộ thẻ/ký hiệu đánh dấu gạch chân âm vị (`*...*`, `<u>...</u>`, `__...__`)
 * trước khi phát âm TTS, lưu Sổ tay, đối khớp NFC hoặc ghi nhớ AI.
 *
 * @param {any} rawText
 * @returns {string}
 */
export const stripPronunciationMarkers = (rawText) => {
  if (rawText === null || rawText === undefined) return '';
  return String(rawText)
    .replace(/<\/?u>/gi, '')
    .replace(/<\/?b>/gi, '')
    .replace(/<\/?strong>/gi, '')
    .replace(/__/g, '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Chuẩn hóa chuỗi khóa so sánh Unicode NFC (chữ thường, đã gỡ dấu gạch chân).
 *
 * @param {any} text
 * @returns {string}
 */
export const normalizePronunciationKey = (text) => {
  const clean = stripPronunciationMarkers(text);
  if (!clean) return '';
  return typeof clean.normalize === 'function'
    ? clean.normalize('NFC').toLowerCase()
    : clean.toLowerCase();
};

/**
 * Kiểm tra xem 1 phần tử có phải là thẻ Flashcard gốc sạch (chống ô nhiễm deck).
 *
 * @param {any} item
 * @returns {boolean}
 */
const isCleanFlashcard = (item) => {
  if (!item || typeof item !== 'object') return false;
  if (Array.isArray(item.options) && item.options.length > 0) return false;
  if (item.type === 'pronunciation' || item.type === 'ioe_pronunciation') {
    return false;
  }
  const term = typeof item.term === 'string' ? item.term.trim() : '';
  return term.length > 0;
};

/**
 * Lọc sạch danh sách thẻ Flashcard gốc và khử trùng theo NFC.
 *
 * @param {any} list
 * @returns {Array<Record<string, any>>}
 */
export const sanitizePronunciationDeck = (list) => {
  if (!Array.isArray(list)) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Array<Record<string, any>>} */
  const clean = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!isCleanFlashcard(item)) continue;
    const key = normalizePronunciationKey(item.term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push({ ...item, term: String(item.term).trim() });
  }

  return clean;
};

/**
 * Trích xuất các thẻ Flashcard gốc còn nằm trong hàng đợi chưa bắn của QueueCoordinator
 * (không trộn câu hỏi đã chế biến vào deck thẻ gốc).
 *
 * @param {any} coordinator
 * @returns {Array<Record<string, any>>}
 */
export const extractCleanBaseCardsFromQueue = (coordinator) => {
  if (!coordinator) return [];
  /** @type {any[]} */
  let pendingItems = [];
  if (typeof coordinator.getPendingItems === 'function') {
    const res = coordinator.getPendingItems();
    if (Array.isArray(res)) pendingItems = res;
  } else if (Array.isArray(coordinator.queue)) {
    pendingItems = coordinator.queue;
  }

  /** @type {Array<Record<string, any>>} */
  const extracted = [];
  for (let i = 0; i < pendingItems.length; i += 1) {
    const qItem = pendingItems[i];
    if (!qItem || typeof qItem !== 'object') continue;
    if (Array.isArray(qItem.originCards) && qItem.originCards.length > 0) {
      for (let j = 0; j < qItem.originCards.length; j += 1) {
        if (isCleanFlashcard(qItem.originCards[j])) {
          extracted.push(qItem.originCards[j]);
        }
      }
    } else if (isCleanFlashcard(qItem.origin)) {
      extracted.push(qItem.origin);
    }
  }

  return sanitizePronunciationDeck(extracted);
};

// ============================================================================
// 3. CHUẨN HÓA CÂU HỎI, CỨU HỘ SONG NGỮ, CẤU HÌNH & KHIÊN PHÒNG THỦ
// ============================================================================

/**
 * Hợp nhất & chuẩn hóa cấu hình Vua Ngữ Âm (vá dứt điểm BUG mất Topic của bản gốc
 * bằng cách gọi `normalizeLevelAndTopic(resolvedLevel, resolvedTopic, safeLang)`
 * và đọc đúng `{ pickedLevel, pickedTopic, safeLevelString }`).
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   safeLang: 'en' | 'zh'
 * }} params
 * @returns {ResolvedPronunciationConfig}
 */
export const resolvePronunciationConfig = ({
  savedState = null,
  config = null,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode = 'vocab',
  safeLang
}) => {
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object'
      ? savedState.config
      : {};
  const incomingCfg = config && typeof config === 'object' ? config : {};

  const rawSource = resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? 'ai_pure';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSource === 'card' ? 'card' : 'ai_pure';

  const isAiMode =
    sourceMode === 'ai_pure'
      ? true
      : Boolean(
          resumeCfg.isAiMode ??
            incomingCfg.isAiMode ??
            resumeCfg.aiMode ??
            incomingCfg.aiMode ??
            true
        );

  const timerMode = Boolean(
    resumeCfg.timerMode ?? incomingCfg.timerMode ?? false
  );

  const parsedLimit = Number(
    resumeCfg.timeLimit ?? incomingCfg.timeLimit ?? 20
  );
  const timeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 5 ? parsedLimit : 20;

  const resolvedDataMode = String(
    resumeCfg.dataMode || incomingCfg.dataMode || dataMode || 'vocab'
  );

  const resolvedLevel =
    resumeCfg.level !== undefined &&
    resumeCfg.level !== null &&
    resumeCfg.level !== ''
      ? resumeCfg.level
      : incomingCfg.level !== undefined &&
          incomingCfg.level !== null &&
          incomingCfg.level !== ''
        ? incomingCfg.level
        : currentLevel || (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4');

  const resolvedTopic =
    resumeCfg.topic !== undefined && resumeCfg.topic !== null
      ? resumeCfg.topic
      : incomingCfg.topic !== undefined && incomingCfg.topic !== null
        ? incomingCfg.topic
        : currentTopic || '';

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    resolvedLevel,
    resolvedTopic,
    safeLang
  );

  return {
    sourceMode,
    isAiMode,
    aiMode: isAiMode,
    timerMode,
    timeLimit,
    dataMode: resolvedDataMode,
    level: resolvedLevel,
    topic: resolvedTopic,
    safeLevelStr: pickedLevel || safeLevelString,
    safeTopicStr: String(pickedTopic || '').trim()
  };
};

/**
 * Chuẩn hóa đối tượng câu hỏi Ngữ Âm để đảm bảo:
 * - Luôn có đủ `options` hợp lệ (`>= 2` lựa chọn, đúng 1 đáp án `isCorrect`).
 * - Luôn có `term` chuẩn gồm danh sách từ (đã strip dấu) để đồng bộ RetryBag/Harvest.
 *
 * @param {any} raw
 * @param {'en' | 'zh'} safeLang
 * @param {boolean} [defaultAiGenerated=false]
 * @param {boolean} [defaultRescued=false]
 * @returns {PronunciationQuestion | null}
 */
export const normalizePronunciationQuestion = (
  raw,
  safeLang,
  defaultAiGenerated = false,
  defaultRescued = false
) => {
  if (!raw || typeof raw !== 'object') return null;

  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  /** @type {PronunciationOption[]} */
  const cleanOptions = [];

  for (let i = 0; i < rawOptions.length; i += 1) {
    const opt = rawOptions[i];
    if (!opt) continue;
    const text =
      typeof opt === 'string'
        ? opt.trim()
        : typeof opt.text === 'string'
          ? opt.text.trim()
          : typeof opt.word === 'string'
            ? opt.word.trim()
            : '';
    if (!text) continue;

    const isCorrect =
      typeof opt === 'object' &&
      (opt.isCorrect === true ||
        String(opt.isCorrect).toLowerCase() === 'true');

    cleanOptions.push({
      text,
      isCorrect,
      ipa:
        typeof opt === 'object'
          ? String(opt.ipa || opt.phonetic || opt.pronunciation || '').trim()
          : '',
      meaning:
        typeof opt === 'object'
          ? String(opt.meaning || opt.definition || '').trim()
          : ''
    });
  }

  if (cleanOptions.length < 2) return null;

  // Bảo đảm có đúng 1 đáp án đúng (kiểm tra theo correctIndex/answer nếu AI quên cờ isCorrect)
  let correctIdx = cleanOptions.findIndex((o) => o.isCorrect);
  if (correctIdx < 0) {
    const rawAns = normalizePronunciationKey(
      raw.answer || raw.correctAnswer || raw.targetWord || ''
    );
    if (rawAns) {
      correctIdx = cleanOptions.findIndex(
        (o) => normalizePronunciationKey(o.text) === rawAns
      );
    }
    if (correctIdx < 0 && Number.isInteger(raw.correctIndex)) {
      const idxNum = Number(raw.correctIndex);
      if (idxNum >= 0 && idxNum < cleanOptions.length) {
        correctIdx = idxNum;
      }
    }
    if (correctIdx < 0) return null;
  }

  for (let i = 0; i < cleanOptions.length; i += 1) {
    cleanOptions[i] = { ...cleanOptions[i], isCorrect: i === correctIdx };
  }

  const canonicalWordsTerm = cleanOptions
    .map((o) => stripPronunciationMarkers(o.text))
    .filter(Boolean)
    .join(' • ');

  const rawPrompt =
    typeof raw.promptText === 'string' && raw.promptText.trim()
      ? raw.promptText.trim()
      : typeof raw.question === 'string' && raw.question.trim()
        ? raw.question.trim()
        : '';

  const explanationText = String(
    raw.explanation || raw.definition || raw.analysis || ''
  ).trim();

  const isRescued =
    raw._isRescued !== undefined
      ? Boolean(raw._isRescued)
      : Boolean(defaultRescued);
  const isAiGenerated =
    !isRescued &&
    (raw.isAiGenerated !== undefined
      ? Boolean(raw.isAiGenerated)
      : Boolean(defaultAiGenerated));

  return {
    type: 'pronunciation',
    lang: safeLang,
    term: canonicalWordsTerm || stripPronunciationMarkers(raw.term || ''),
    promptText: rawPrompt,
    definition: explanationText,
    explanation: explanationText,
    options: cleanOptions,
    isAiGenerated,
    _isRescued: isRescued,
    originCards: Array.isArray(raw.originCards) ? raw.originCards : undefined,
    origin: raw.origin && typeof raw.origin === 'object' ? raw.origin : null,
    correctIndex: correctIdx
  };
};

/**
 * Lấy câu hỏi dự phòng song ngữ EN/ZH bất tử (cam kết 0% trả null):
 * 1. Thử `FallbackDataEngine.getGameReadyFallback('pronunciation', ...)`.
 * 2. Xoay vòng 6 câu mẫu EN hoặc 6 câu mẫu ZH theo `cursorIndex`.
 *
 * @param {'en' | 'zh'} safeLang
 * @param {string} safeLevelStr
 * @param {Record<string, any>} configObj
 * @param {number} [cursorIndex=0]
 * @returns {PronunciationQuestion}
 */
export const getPronunciationFallbackQuestion = (
  safeLang,
  safeLevelStr,
  configObj,
  cursorIndex = 0
) => {
  try {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getGameReadyFallback === 'function'
    ) {
      const fb = FallbackDataEngine.getGameReadyFallback(
        'pronunciation',
        safeLang,
        safeLevelStr,
        configObj
      );
      if (
        fb &&
        typeof fb === 'object' &&
        !String(fb.term || '').includes('Lỗi hệ thống')
      ) {
        const normalizedFb = normalizePronunciationQuestion(
          fb,
          safeLang,
          false,
          true
        );
        if (normalizedFb) return normalizedFb;
      }
    }
  } catch {
    // Rơi xuống bộ câu mẫu tĩnh song ngữ
  }

  const bank =
    safeLang === 'zh'
      ? ZH_FALLBACK_PRONUNCIATION_BANK
      : EN_FALLBACK_PRONUNCIATION_BANK;
  const safeIdx = Math.abs(Math.floor(Number(cursorIndex) || 0)) % bank.length;
  const sample = bank[safeIdx] || bank[0];

  const normalizedSample = normalizePronunciationQuestion(
    {
      ...sample,
      options: sample.options.map((o) => ({ ...o }))
    },
    safeLang,
    false,
    true
  );

  if (normalizedSample) {
    return normalizedSample;
  }

  return {
    type: 'pronunciation',
    lang: safeLang,
    term: 'cat • bat • tall • map',
    promptText: '',
    definition: 'Từ "tall" có âm /ɔː/ khác với âm /æ/ ở các từ còn lại.',
    explanation: 'Từ "tall" có âm /ɔː/ khác với âm /æ/ ở các từ còn lại.',
    options: [
      { text: 'c*a*t', ipa: '/kæt/', meaning: '', isCorrect: false },
      { text: 'b*a*t', ipa: '/bæt/', meaning: '', isCorrect: false },
      { text: 't*a*ll', ipa: '/tɔːl/', meaning: '', isCorrect: true },
      { text: 'm*a*p', ipa: '/mæp/', meaning: '', isCorrect: false }
    ],
    isAiGenerated: false,
    _isRescued: true,
    correctIndex: 2
  };
};

/**
 * Đóng gói đối tượng câu hỏi đã gỡ sạch dấu `*...*`/`<u>` trước khi chuyển vào
 * `createMistakePayload` / `useMiniGameSession` (chống dính ký tự đánh dấu vào Sổ tay lỗi sai).
 *
 * @param {PronunciationQuestion | null | undefined} question
 * @returns {Record<string, any> | null}
 */
export const buildPronunciationMistakeTarget = (question) => {
  if (!question) return null;
  const cleanOptions = (Array.isArray(question.options) ? question.options : []).map(
    (opt) => ({
      ...opt,
      text: stripPronunciationMarkers(opt?.text || '')
    })
  );
  return {
    ...question,
    term: stripPronunciationMarkers(question.term || ''),
    options: cleanOptions
  };
};

/**
 * Đóng gói payload chuẩn 12 cột Excel cho `useMiniGameSession.harvestSafe`.
 *
 * @param {PronunciationQuestion} normalizedQ
 * @param {{ safeLang: 'en' | 'zh', safeLevelStr: string, safeTopicStr: string }} meta
 * @returns {Record<string, any>}
 */
export const buildPronunciationHarvestPayload = (normalizedQ, meta) => {
  const correctOpt = Array.isArray(normalizedQ.options)
    ? normalizedQ.options.find((o) => o && o.isCorrect)
    : null;
  const cleanTarget = correctOpt
    ? stripPronunciationMarkers(correctOpt.text)
    : '';
  const cleanTerm =
    stripPronunciationMarkers(normalizedQ.term) || cleanTarget;
  const explanation = String(
    normalizedQ.explanation || normalizedQ.definition || ''
  ).trim();
  const canonicalLevel = toCanonicalHarvestLevelKey(
    meta.safeLevelStr,
    meta.safeLang
  );

  return {
    term: cleanTerm,
    pronunciation: String(correctOpt?.ipa || ''),
    definition: cleanTarget
      ? 'Đáp án khác biệt: ' + cleanTarget
      : explanation,
    analysis: explanation,
    sinoViet: '',
    example: normalizedQ.options
      .map((o) => String(o?.text || ''))
      .filter(Boolean)
      .join(' | '),
    image: '',
    partOfSpeech: 'Pronunciation',
    topic: meta.safeTopicStr || 'Pronunciation',
    grammar_type: ['Pronunciation'],
    level: canonicalLevel,
    language: meta.safeLang,
    displaySentence: cleanTerm,
    targetWord: cleanTarget,
    hint: explanation,
    gameType: 'ioe_pronunciation'
  };
};

/**
 * Làm sạch trạng thái chuyển tiếp `'wrong_retry'` khi lưu hoặc khôi phục phiên
 * để diệt tuyệt đối lỗi Soft-Lock đóng băng nút chọn sau khi Resume.
 *
 * @param {any} status
 * @returns {string}
 */
export const sanitizePronunciationStatusForSave = (status) => {
  if (status === 'wrong_retry') return 'idle';
  if (status === 'correct' || status === 'failed') return status;
  return 'idle';
};

/**
 * Bảo vệ điểm kết thúc ván khỏi bẫy `SyntheticEvent` (khi `onClick={handleEndGameInternal}`
 * truyền MouseEvent thay vì đối tượng stats override).
 *
 * @param {any} customStats
 * @param {{ correct: number, wrong: number, time: number, score: number }} fallbackStats
 * @returns {{ correct: number, wrong: number, time: number, score: number }}
 */
export const resolveFinalStatsOverride = (customStats, fallbackStats) => {
  const safeFallback = {
    correct: Math.max(0, Number(fallbackStats?.correct) || 0),
    wrong: Math.max(0, Number(fallbackStats?.wrong) || 0),
    time: Math.max(0, Number(fallbackStats?.time) || 0),
    score: Math.max(0, Number(fallbackStats?.score) || 0)
  };

  if (
    !customStats ||
    typeof customStats !== 'object' ||
    'nativeEvent' in customStats ||
    typeof customStats.preventDefault === 'function'
  ) {
    return safeFallback;
  }

  const hasStatField =
    customStats.correct !== undefined ||
    customStats.wrong !== undefined ||
    customStats.time !== undefined ||
    customStats.score !== undefined;
  if (!hasStatField) {
    return safeFallback;
  }

  return {
    correct: Math.max(
      0,
      Number(customStats.correct ?? safeFallback.correct) || 0
    ),
    wrong: Math.max(0, Number(customStats.wrong ?? safeFallback.wrong) || 0),
    time: Math.max(0, Number(customStats.time ?? safeFallback.time) || 0),
    score: Math.max(0, Number(customStats.score ?? safeFallback.score) || 0)
  };
};