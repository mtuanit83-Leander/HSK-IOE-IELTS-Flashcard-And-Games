// ============================================================================
// FILE 61a/132: src/features/games/spotmistake/spotMistakeUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/SpotMistake) — Đợt 4C-1 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:46 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích Pure JS chuyên biệt cho trò chơi Tìm Lỗi Sai
//           (Spot Mistake — 0 React, 0 DOM, 0 vòng lặp DAG, 0 export default):
//           1. Định nghĩa @typedef tường minh (`SpotChunk`, `SpotQuestionData`,
//              `ResolvedSpotMistakeConfig`) đảm bảo 0 lỗi tsc / checkJs.
//           2. Bảo toàn 100% bản vá Ver 1.1: `REGEX_END_ANCHOR` bằng
//              `String.fromCharCode(36)`, `findEnglishWrongSpan` không chẻ đôi từ
//              và dựng prompt nối chuỗi tường minh (`buildSpotHintPrompt`,
//              `buildSpotExplainPrompt`).
//           3. Chuẩn hóa bọc thép mọi payload (`normalizeSpotMistakeData`),
//              định vị tọa độ lỗi tuyệt đối EN/CJK (`buildQuestionChunks`),
//              tái dựng câu chuẩn (`reconstructCorrectText`), đóng gói RetryBag
//              và AI Harvest 12 cột có sẵn `term` khớp cổng `harvestSafe`.
//           4. Đóng gói thuần túy 2 thuật toán chấm điểm (`evaluateSpotOverlap`,
//              `evaluateSpotCorrection` bảo toàn chọn rời rạc F14), cấu hình
//              `resolveSpotMistakeConfig` (Array Armor `normalizeLevelAndTopic`)
//              và khiên `resolveFinalStatsOverride` chống `SyntheticEvent`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   id: string,
 *   text: string,
 *   isTarget: boolean
 * }} SpotChunk
 *
 * @typedef {{
 *   wrongSentence: string,
 *   wrongWord: string,
 *   correction: string,
 *   explanation: string,
 *   hint: string,
 *   origin: Record<string, any>,
 *   isAiGenerated: boolean,
 *   _isRescued: boolean
 * }} SpotQuestionData
 *
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   difficulty: 'easy' | 'hard',
 *   aiMode: boolean,
 *   isAiMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   dataMode: 'vocab' | 'sentence',
 *   level: any,
 *   topic: any,
 *   safeLevelStr: string,
 *   safeTopicStr: string
 * }} ResolvedSpotMistakeConfig
 */

// Bộ đếm ID đơn điệu toàn cục (chống trùng key chunk trong cùng 1ms)
let spotUidSeq = 0;

/**
 * Sinh mã định danh đơn điệu an toàn cho câu hỏi và các mảnh từ Spot Mistake.
 *
 * @param {string} prefix
 * @returns {string}
 */
export const nextSpotUid = (prefix) => {
  spotUidSeq = (spotUidSeq + 1) % 1000000000;
  return String(prefix || 'spot') + '_' + String(spotUidSeq) + '_' + String(Date.now());
};

// Kho chốt chặn cứng song ngữ bất tử (EN & ZH) đảm bảo 0% trắng màn hình
export const HARD_SPOT_FALLBACK = {
  en: [
    {
      wrongSentence: 'She go to school every morning.',
      wrongWord: 'go',
      correction: 'goes',
      explanation:
        'Chủ ngữ ngôi thứ ba số ít "She" đi với động từ chia thêm "-es" (goes).',
      hint: 'Cô ấy đi học vào mỗi buổi sáng.',
      origin: {
        term: 'She goes to school every morning.',
        definition: 'Cô ấy đi học vào mỗi buổi sáng.'
      }
    },
    {
      wrongSentence: 'The childrens are playing in the park.',
      wrongWord: 'childrens',
      correction: 'children',
      explanation:
        '"Children" đã là danh từ số nhiều bất quy tắc của "child", không thêm "s".',
      hint: 'Bọn trẻ đang chơi trong công viên.',
      origin: {
        term: 'The children are playing in the park.',
        definition: 'Bọn trẻ đang chơi trong công viên.'
      }
    },
    {
      wrongSentence: 'He do not like drinking cold coffee.',
      wrongWord: 'do',
      correction: 'does',
      explanation:
        'Chủ ngữ số ít "He" dùng trợ động từ "does" ở thì hiện tại đơn.',
      hint: 'Anh ấy không thích uống cà phê lạnh.',
      origin: {
        term: 'He does not like drinking cold coffee.',
        definition: 'Anh ấy không thích uống cà phê lạnh.'
      }
    },
    {
      wrongSentence: 'There is many books on the wooden table.',
      wrongWord: 'is',
      correction: 'are',
      explanation:
        '"Many books" là danh từ số nhiều nên động từ to-be phải là "are".',
      hint: 'Có rất nhiều quyển sách trên chiếc bàn gỗ.',
      origin: {
        term: 'There are many books on the wooden table.',
        definition: 'Có rất nhiều quyển sách trên chiếc bàn gỗ.'
      }
    }
  ],
  zh: [
    {
      wrongSentence: '我每天吃水。',
      wrongWord: '吃',
      correction: '喝',
      explanation:
        'Với đồ uống như "水" (nước), tiếng Trung dùng động từ "喝" (uống), không dùng "吃" (ăn).',
      hint: 'Tôi uống nước mỗi ngày.',
      origin: {
        term: '我每天喝水。',
        definition: 'Tôi uống nước mỗi ngày.'
      }
    },
    {
      wrongSentence: '她昨天去学校了明天。',
      wrongWord: '明天',
      correction: '已经',
      explanation:
        'Câu đã có trạng ngữ quá khứ "昨天" (hôm qua), không thể dùng "明天" (ngày mai).',
      hint: 'Hôm qua cô ấy đã đến trường rồi.',
      origin: {
        term: '她昨天已经去学校了。',
        definition: 'Hôm qua cô ấy đã đến trường rồi.'
      }
    },
    {
      wrongSentence: '我有一本书很漂亮在桌子上。',
      wrongWord: '一本书',
      correction: '一本',
      explanation:
        'Cụm định ngữ "很漂亮的书" cần giữ lượng từ "一本" gọn gàng trước tính từ.',
      hint: 'Tôi có một quyển sách rất đẹp trên bàn.',
      origin: {
        term: '我有一本很漂亮的书在桌子上。',
        definition: 'Tôi có một quyển sách rất đẹp trên bàn.'
      }
    },
    {
      wrongSentence: '他非常喜欢看音乐。',
      wrongWord: '看',
      correction: '听',
      explanation:
        'Với "音乐" (âm nhạc), phải dùng động từ "听" (nghe) thay vì "看" (xem).',
      hint: 'Anh ấy rất thích nghe nhạc.',
      origin: {
        term: '他非常喜欢听音乐。',
        definition: 'Anh ấy rất thích nghe nhạc.'
      }
    }
  ]
};

// Ký tự neo cuối chuỗi RegExp tách rời để miễn nhiễm 100% với parser Markdown/LaTeX
const REGEX_END_ANCHOR = String.fromCharCode(36);
const REGEX_META_CHARS = new RegExp(
  '[.*+?^' + REGEX_END_ANCHOR + '{}()|[\\]\\\\]',
  'g'
);

/**
 * Escape ký tự đặc biệt cho RegExp (nội bộ, không chứa ký tự `$` trần).
 *
 * @param {string} str
 * @returns {string}
 */
const escapeRegex = (str) =>
  String(str || '').replace(REGEX_META_CHARS, (match) => '\\' + match);

/**
 * Đọc cấu hình đã lưu từ `fc_spotmistake_config` an toàn qua `Utils.safeJsonParse`.
 *
 * @returns {Record<string, any>}
 */
const readStoredSpotConfig = () => {
  try {
    const parsed = Utils.safeJsonParse('fc_spotmistake_config', {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
};

/**
 * Chuẩn hóa khóa so khớp Unicode NFC (loại dấu gạch chân kết hợp `\u0332`).
 *
 * @param {any} val
 * @returns {string}
 */
export const normalizeCompareKey = (val) => {
  if (val === undefined || val === null) return '';
  const cleaned = String(val)
    .replace(/\u0332/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return typeof cleaned.normalize === 'function'
    ? cleaned.normalize('NFC')
    : cleaned;
};

/**
 * Chuẩn hóa văn bản chấm điểm (bỏ dấu câu Anh/Trung, dấu gạch chân & chuẩn NFC).
 *
 * @param {any} str
 * @returns {string}
 */
const normalizeForGrading = (str) => {
  if (str === undefined || str === null) return '';
  const stripped = String(str)
    .replace(/\u0332/g, '')
    .replace(/[.,?!;:"'()[\]{}。，？！；：“”‘’（）【】]/g, '');
  const base =
    Utils && typeof Utils.advancedNormalize === 'function'
      ? Utils.advancedNormalize(stripped)
      : stripped.toLowerCase();
  return String(base || '')
    .replace(/\s+/g, '')
    .trim();
};

/**
 * Cộng dồn token AI an toàn qua `Utils.safeLocalStorageSet` (0 Radar R05, chống NaN).
 *
 * @param {any} deltaOrUsage
 */
export const safeAddTotalTokens = (deltaOrUsage) => {
  const rawDelta =
    deltaOrUsage && typeof deltaOrUsage === 'object'
      ? Number(deltaOrUsage.totalTokenCount)
      : Number(deltaOrUsage);
  if (!Number.isFinite(rawDelta) || rawDelta <= 0) return;
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsed = parseInt(String(raw || '0'), 10);
    const prevSafe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    Utils.safeLocalStorageSet(
      'fc_total_tokens',
      String(prevSafe + Math.round(rawDelta))
    );
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

/**
 * Hợp nhất & chuẩn hóa toàn bộ cấu hình Spot Mistake theo thứ tự ưu tiên:
 * `savedState.config` > `incoming config` > `props rời` > `fc_spotmistake_config` > mặc định.
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   propDifficulty?: string,
 *   propAiMode?: boolean,
 *   propTimerMode?: boolean,
 *   propTimeLimit?: number,
 *   propDataMode?: string,
 *   level?: any,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   safeLang: 'en' | 'zh'
 * }} params
 * @returns {ResolvedSpotMistakeConfig}
 */
export const resolveSpotMistakeConfig = ({
  savedState = null,
  config = null,
  propDifficulty = undefined,
  propAiMode = undefined,
  propTimerMode = undefined,
  propTimeLimit = undefined,
  propDataMode = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  safeLang
}) => {
  const stored = readStoredSpotConfig();
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object'
      ? savedState.config
      : {};
  const incomingCfg = config && typeof config === 'object' ? config : {};

  const rawSource =
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? stored.sourceMode ?? 'card';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSource === 'ai_pure' ? 'ai_pure' : 'card';

  const rawDiff =
    resumeCfg.difficulty ??
    incomingCfg.difficulty ??
    propDifficulty ??
    stored.difficulty ??
    'easy';
  /** @type {'easy' | 'hard'} */
  const difficulty = rawDiff === 'hard' ? 'hard' : 'easy';

  const effectiveAiMode = Boolean(
    sourceMode === 'ai_pure' ||
      (sourceMode === 'card' && difficulty === 'hard') ||
      resumeCfg.aiMode ||
      incomingCfg.aiMode ||
      resumeCfg.isAiMode ||
      incomingCfg.isAiMode ||
      propAiMode
  );

  const timerMode = Boolean(
    resumeCfg.timerMode ??
      incomingCfg.timerMode ??
      propTimerMode ??
      stored.timerMode ??
      false
  );

  const rawLimit = Number(
    resumeCfg.timeLimit ??
      incomingCfg.timeLimit ??
      propTimeLimit ??
      stored.timeLimit ??
      30
  );
  const timeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 30;

  const rawDataMode =
    resumeCfg.dataMode ??
    incomingCfg.dataMode ??
    propDataMode ??
    stored.dataMode ??
    'sentence';
  /** @type {'vocab' | 'sentence'} */
  const dataMode = rawDataMode === 'vocab' ? 'vocab' : 'sentence';

  const resolvedLevel =
    resumeCfg.level ??
    incomingCfg.level ??
    level ??
    currentLevel ??
    (safeLang === 'zh' ? 'zh_level_1' : 'en_level_4');
  const resolvedTopic =
    resumeCfg.topic ?? incomingCfg.topic ?? currentTopic ?? [];

  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    resolvedLevel,
    resolvedTopic,
    safeLang
  );

  return {
    sourceMode,
    difficulty,
    aiMode: effectiveAiMode,
    isAiMode: effectiveAiMode,
    timerMode,
    timeLimit,
    dataMode,
    level: resolvedLevel,
    topic: resolvedTopic,
    safeLevelStr: pickedLevel || safeLevelString,
    safeTopicStr: String(pickedTopic || '').trim()
  };
};

/**
 * Bảo vệ điểm kết thúc ván khỏi bẫy `SyntheticEvent` (khi `onClick={handleEndGameInternal}`
 * truyền đối tượng MouseEvent thay vì stats override).
 *
 * @param {any} overrideStats
 * @param {{ correct: number, wrong: number, time: number }} fallbackStats
 * @returns {{ correct: number, wrong: number, time: number }}
 */
export const resolveFinalStatsOverride = (overrideStats, fallbackStats) => {
  const safeFallback = {
    correct: Math.max(0, Number(fallbackStats?.correct) || 0),
    wrong: Math.max(0, Number(fallbackStats?.wrong) || 0),
    time: Math.max(0, Number(fallbackStats?.time) || 0)
  };

  if (
    !overrideStats ||
    typeof overrideStats !== 'object' ||
    'nativeEvent' in overrideStats ||
    typeof overrideStats.preventDefault === 'function'
  ) {
    return safeFallback;
  }

  const hasValidStatField =
    overrideStats.correct !== undefined ||
    overrideStats.wrong !== undefined ||
    overrideStats.time !== undefined;
  if (!hasValidStatField) {
    return safeFallback;
  }

  return {
    correct: Math.max(
      0,
      Number(overrideStats.correct ?? safeFallback.correct) || 0
    ),
    wrong: Math.max(0, Number(overrideStats.wrong ?? safeFallback.wrong) || 0),
    time: Math.max(0, Number(overrideStats.time ?? safeFallback.time) || 0)
  };
};

/**
 * Tìm vị trí bắt đầu đầu tiên khác biệt giữa câu sai và câu gốc.
 *
 * @param {string} sentence
 * @param {string} originTerm
 * @returns {number}
 */
const findFirstDiffIndex = (sentence, originTerm) => {
  if (!sentence || !originTerm) return -1;
  const minLen = Math.min(sentence.length, originTerm.length);
  for (let i = 0; i < minLen; i += 1) {
    if (sentence[i] !== originTerm[i]) return i;
  }
  return sentence.length !== originTerm.length ? minLen : -1;
};

/**
 * Định vị span `[start, end)` của lỗi sai trong câu Tiếng Anh theo ranh giới từ.
 * Bảo toàn 100% bản vá F14 & Ver 1.1: không bao giờ chẻ đôi từ Tiếng Anh và
 * dùng `REGEX_END_ANCHOR` miễn nhiễm lỗi mất ký tự `$`.
 *
 * @param {string} sentence
 * @param {string} wrong
 * @param {string} originTerm
 * @returns {{ start: number, end: number } | null}
 */
const findEnglishWrongSpan = (sentence, wrong, originTerm) => {
  if (!sentence || !wrong) return null;
  const trimmedWrong = wrong.trim();
  if (!trimmedWrong) return null;

  const diffIdx = findFirstDiffIndex(sentence, originTerm);

  /**
   * Thu thập tất cả vị trí khớp theo regex ranh giới từ (ưu tiên nguyên từ/cụm từ).
   * @param {string} flags
   * @returns {Array<{ start: number, end: number }>}
   */
  const collectBoundaryMatches = (flags) => {
    /** @type {Array<{ start: number, end: number }>} */
    const matches = [];
    const pattern = new RegExp(
      '(^|[^\\p{L}\\p{N}])(' +
        escapeRegex(trimmedWrong) +
        ')(?=' +
        REGEX_END_ANCHOR +
        '|[^\\p{L}\\p{N}])',
      flags + 'u'
    );
    let m = pattern.exec(sentence);
    while (m !== null) {
      const prefixLen = m[1] ? m[1].length : 0;
      const start = m.index + prefixLen;
      const end = start + m[2].length;
      matches.push({ start, end });
      if (m[0].length === 0) pattern.lastIndex += 1;
      m = pattern.exec(sentence);
    }
    return matches;
  };

  let candidates = collectBoundaryMatches('g');
  if (candidates.length === 0) {
    candidates = collectBoundaryMatches('gi');
  }

  if (candidates.length > 0) {
    if (diffIdx === -1 || candidates.length === 1) return candidates[0];
    return candidates.reduce((best, cur) =>
      Math.abs(cur.start - diffIdx) < Math.abs(best.start - diffIdx) ? cur : best
    );
  }

  // Trường hợp chế độ từ đơn hoặc lỗi nằm bên trong 1 token duy nhất: mở rộng ra nguyên token
  const lowerSent = sentence.toLowerCase();
  const lowerWrong = trimmedWrong.toLowerCase();
  /** @type {number[]} */
  const subIndices = [];
  let searchFrom = 0;
  while (searchFrom < lowerSent.length) {
    const idx = lowerSent.indexOf(lowerWrong, searchFrom);
    if (idx === -1) break;
    subIndices.push(idx);
    searchFrom = idx + 1;
  }

  if (subIndices.length === 0) return null;

  const chosenStart =
    diffIdx === -1
      ? subIndices[0]
      : subIndices.reduce((best, cur) =>
          Math.abs(cur - diffIdx) < Math.abs(best - diffIdx) ? cur : best
        );

  let spanStart = chosenStart;
  let spanEnd = chosenStart + trimmedWrong.length;
  while (spanStart > 0 && !/\s/.test(sentence[spanStart - 1])) {
    spanStart -= 1;
  }
  while (spanEnd < sentence.length && !/\s/.test(sentence[spanEnd])) {
    spanEnd += 1;
  }

  return { start: spanStart, end: spanEnd };
};

/**
 * Phân rã câu hỏi thành danh sách `SpotChunk[]` với tọa độ lỗi tuyệt đối (EN & CJK).
 *
 * @param {Partial<SpotQuestionData> | null | undefined} data
 * @returns {SpotChunk[]}
 */
export const buildQuestionChunks = (data) => {
  if (!data) return [];
  const sentence = String(data.wrongSentence || '').trim();
  const wrong = String(data.wrongWord || '').trim();
  const originTerm = String(data.origin?.term || '').trim();
  if (!sentence) return [];

  const isChinese = /[\u4e00-\u9fa5]/.test(sentence);
  /** @type {SpotChunk[]} */
  let wordChunks = [];

  if (isChinese) {
    let exactStartIndex = wrong ? sentence.indexOf(wrong) : -1;
    const diffIdx = findFirstDiffIndex(sentence, originTerm);
    if (diffIdx !== -1 && wrong) {
      const searchAreaStart = Math.max(0, diffIdx - 3);
      const localIndex = sentence.substring(searchAreaStart).indexOf(wrong);
      if (localIndex !== -1) {
        exactStartIndex = searchAreaStart + localIndex;
      }
    }

    let currentStrIdx = 0;
    wordChunks = Array.from(sentence).map((char) => {
      const isTarget =
        exactStartIndex !== -1 &&
        currentStrIdx >= exactStartIndex &&
        currentStrIdx < exactStartIndex + wrong.length;
      currentStrIdx += char.length;
      return { id: nextSpotUid('c'), text: char, isTarget };
    });
  } else if (wrong) {
    const span = findEnglishWrongSpan(sentence, wrong, originTerm);
    if (span) {
      const before = sentence.substring(0, span.start);
      const matchedText = sentence.substring(span.start, span.end).trim();
      const after = sentence.substring(span.end);

      const beforeChunks = before
        .split(/\s+/)
        .filter((w) => w.length > 0)
        .map((text) => ({
          id: nextSpotUid('cb'),
          text,
          isTarget: false
        }));
      const matchChunk = {
        id: nextSpotUid('cm'),
        text: matchedText,
        isTarget: true
      };
      const afterChunks = after
        .split(/\s+/)
        .filter((w) => w.length > 0)
        .map((text) => ({
          id: nextSpotUid('ca'),
          text,
          isTarget: false
        }));

      wordChunks = [...beforeChunks, matchChunk, ...afterChunks];
    } else {
      const cleanWrong = wrong.replace(/[.,?!;:'"]/g, '').toLowerCase();
      wordChunks = sentence
        .split(/\s+/)
        .filter((w) => w.length > 0)
        .map((text) => {
          const cleanText = text.replace(/[.,?!;:'"]/g, '').toLowerCase();
          return {
            id: nextSpotUid('c'),
            text,
            isTarget: Boolean(cleanWrong && cleanText === cleanWrong)
          };
        });
    }
  } else {
    wordChunks = sentence
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .map((text) => ({
        id: nextSpotUid('c'),
        text,
        isTarget: false
      }));
  }

  // Chốt chặn an toàn: luôn có ít nhất 1 chunk là mục tiêu để người chơi không bị kẹt
  if (wordChunks.length > 0 && !wordChunks.some((c) => c.isTarget)) {
    const lowerWrong = wrong.toLowerCase();
    const fallbackIdx = lowerWrong
      ? wordChunks.findIndex((c) => c.text.toLowerCase().includes(lowerWrong))
      : -1;
    if (fallbackIdx !== -1) {
      wordChunks[fallbackIdx].isTarget = true;
    } else {
      wordChunks[wordChunks.length - 1].isTarget = true;
    }
  }

  return wordChunks;
};

/**
 * Tái dựng câu hoàn chỉnh chuẩn từ tọa độ `chunks` (chuẩn 100% cho cả EN & CJK).
 *
 * @param {Partial<SpotQuestionData> | null | undefined} question
 * @param {SpotChunk[]} chunks
 * @param {boolean} [underlineCorrection=false]
 * @returns {string}
 */
export const reconstructCorrectText = (
  question,
  chunks,
  underlineCorrection = false
) => {
  if (!question) return '';
  const correction = String(question.correction || '').trim();
  const formattedCorr = underlineCorrection
    ? Array.from(correction)
        .map((ch) => ch + '\u0332')
        .join('')
    : correction;

  if (
    !underlineCorrection &&
    question.origin?.term &&
    String(question.origin.term).trim()
  ) {
    return String(question.origin.term).trim();
  }

  const wrongSentence = String(question.wrongSentence || '').trim();
  const isChinese = /[\u4e00-\u9fa5]/.test(wrongSentence);

  if (Array.isArray(chunks) && chunks.length > 0 && chunks.some((c) => c.isTarget)) {
    /** @type {string[]} */
    const out = [];
    let replaced = false;
    for (let i = 0; i < chunks.length; i += 1) {
      if (chunks[i].isTarget) {
        if (!replaced) {
          out.push(formattedCorr);
          replaced = true;
        }
      } else {
        out.push(chunks[i].text);
      }
    }
    return out.join(isChinese ? '' : ' ').trim();
  }

  if (wrongSentence && question.wrongWord && formattedCorr) {
    return wrongSentence.replace(String(question.wrongWord), formattedCorr);
  }
  return String(question.origin?.term || wrongSentence || correction).trim();
};

/**
 * Bộ chuẩn hóa bọc thép mọi payload đầu vào của Spot Mistake (`ExamEngine`,
 * `FallbackDataEngine`, `ai_distort`, `offline_distort`, `RetryBag`).
 *
 * @param {any} rawData
 * @param {{ origin?: Record<string, any> | null, fallbackIsAi?: boolean, isRescued?: boolean }} [opts]
 * @returns {SpotQuestionData | null}
 */
export const normalizeSpotMistakeData = (
  rawData,
  { origin = null, fallbackIsAi = false, isRescued = false } = {}
) => {
  if (!rawData || typeof rawData !== 'object') return null;
  const content =
    rawData.content && typeof rawData.content === 'object'
      ? rawData.content
      : rawData;

  /** @type {Record<string, any>} */
  const mergedOrigin =
    content.origin && typeof content.origin === 'object'
      ? { ...content.origin }
      : origin && typeof origin === 'object'
        ? { ...origin }
        : {};

  let wrongWord = String(content.wrongWord || '').trim();
  let wrongSentence = String(content.wrongSentence || '').trim();
  let correction = String(
    content.correction || content.correctWord || mergedOrigin.term || ''
  ).trim();

  if (!wrongSentence && wrongWord) {
    wrongSentence = wrongWord;
  }
  if (!wrongWord && wrongSentence) {
    wrongWord = wrongSentence;
  }
  if (!wrongSentence || !wrongWord || !correction) return null;

  if (normalizeCompareKey(wrongWord) === normalizeCompareKey(correction)) {
    return null;
  }

  const isChinese = /[\u4e00-\u9fa5]/.test(wrongSentence);
  const existsInSentence = isChinese
    ? wrongSentence.includes(wrongWord)
    : wrongSentence.toLowerCase().includes(wrongWord.toLowerCase());

  if (!existsInSentence) {
    if (!isChinese && mergedOrigin.term) {
      const wrongTokens = wrongSentence.split(/\s+/);
      const origTokens = String(mergedOrigin.term).trim().split(/\s+/);
      const diffIdx = wrongTokens.findIndex(
        (tok, idx) =>
          origTokens[idx] &&
          normalizeCompareKey(tok.replace(/[.,?!;:'"]/g, '')) !==
            normalizeCompareKey(origTokens[idx].replace(/[.,?!;:'"]/g, ''))
      );
      if (diffIdx !== -1) {
        wrongWord = wrongTokens[diffIdx].replace(/[.,?!;:'"]/g, '');
        correction = origTokens[diffIdx].replace(/[.,?!;:'"]/g, '');
      } else {
        return null;
      }
    } else {
      return null;
    }
  }

  if (normalizeCompareKey(wrongWord) === normalizeCompareKey(correction)) {
    return null;
  }

  const resolvedRescued = Boolean(
    isRescued || content._isRescued || rawData._isRescued
  );
  const resolvedAi = Boolean(
    !resolvedRescued &&
      (content.isAiGenerated ?? rawData.isAiGenerated ?? fallbackIsAi)
  );

  const hint = String(
    content.hint || content.translation || mergedOrigin.definition || ''
  ).trim();
  const explanation = String(
    content.explanation || content.analysis || 'Lỗi chính tả / ngữ pháp.'
  ).trim();

  if (!mergedOrigin.term) {
    const tempChunks = buildQuestionChunks({
      wrongSentence,
      wrongWord,
      correction,
      explanation
    });
    mergedOrigin.term = reconstructCorrectText(
      { wrongSentence, wrongWord, correction, explanation },
      tempChunks,
      false
    );
  }
  if (!mergedOrigin.definition && hint) {
    mergedOrigin.definition = hint;
  }

  return {
    wrongSentence,
    wrongWord,
    correction,
    explanation,
    hint,
    origin: mergedOrigin,
    isAiGenerated: resolvedAi,
    _isRescued: resolvedRescued
  };
};

/**
 * Đóng gói payload chuẩn cho Túi Nháp (luôn có top-level `term` khớp `useRetryBagManager`).
 *
 * @param {SpotQuestionData | null | undefined} question
 * @param {SpotChunk[]} chunks
 * @returns {Record<string, any> | null}
 */
export const buildSpotRetryPayload = (question, chunks) => {
  if (!question || !question.wrongSentence) return null;
  const canonicalTerm =
    reconstructCorrectText(question, chunks, false) || question.wrongSentence;
  return {
    ...question,
    term: canonicalTerm,
    origin: {
      ...(question.origin || {}),
      term: question.origin?.term || canonicalTerm,
      definition: question.origin?.definition || question.hint || ''
    }
  };
};

/**
 * Đóng gói payload chuẩn 12 cột cho `useMiniGameSession.harvestSafe` (luôn có `term`
 * và đầy đủ trường đặc thù của Spot Mistake khớp `useAiCurator.js`).
 *
 * @param {SpotQuestionData} normalized
 * @param {{ safeLang: 'en' | 'zh', safeTopicStr: string, dataMode: 'vocab' | 'sentence' }} meta
 * @returns {Record<string, any>}
 */
export const buildSpotHarvestPayload = (normalized, meta) => {
  const canonicalTerm = String(
    normalized.origin?.term || normalized.wrongSentence || ''
  ).trim();
  const definition = String(
    normalized.origin?.definition || normalized.hint || ''
  ).trim();

  return {
    term: canonicalTerm,
    definition,
    pronunciation: String(normalized.origin?.pronunciation || ''),
    analysis: String(normalized.explanation || ''),
    sinoViet: String(normalized.origin?.sinoViet || ''),
    example:
      'Lỗi: ' +
      String(normalized.wrongWord || '') +
      ' -> Sửa: ' +
      String(normalized.correction || ''),
    image: '',
    partOfSpeech: meta.dataMode === 'vocab' ? 'Vocab' : 'Sentence',
    topic: String(normalized.origin?.topic || meta.safeTopicStr || 'AI Harvested'),
    grammar_type: normalized.origin?.grammar_type || '',
    language: meta.safeLang,
    wrongSentence: normalized.wrongSentence,
    wrongWord: normalized.wrongWord,
    correction: normalized.correction,
    explanation: normalized.explanation || '',
    hint: normalized.hint || '',
    gameType: 'spotmistake'
  };
};

/**
 * Dựng chuỗi prompt dịch nghĩa gợi ý On-Demand bằng phép nối chuỗi tường minh.
 *
 * @param {string} textToTranslate
 * @returns {string}
 */
export const buildSpotHintPrompt = (textToTranslate) =>
  'Dịch câu văn sau sang tiếng Việt một cách ngắn gọn, tự nhiên. CHỈ TRẢ VỀ CÂU DỊCH, KHÔNG GIẢI THÍCH THÊM: "' +
  String(textToTranslate || '').trim() +
  '"';

/**
 * Dựng chuỗi prompt giải thích ngữ pháp On-Demand bằng phép nối chuỗi tường minh
 * (bảo toàn 100% bản vá Runtime ngầm #3 của Ver 1.1).
 *
 * @param {SpotQuestionData} question
 * @returns {string}
 */
export const buildSpotExplainPrompt = (question) =>
  'Hãy giải thích ngữ pháp: Câu bị sai là "' +
  String(question?.wrongSentence || '') +
  '". Lỗi sai ở chữ "' +
  String(question?.wrongWord || '') +
  '" và phải sửa thành "' +
  String(question?.correction || '') +
  '". Tại sao lại sửa như vậy?';

/**
 * Thuật toán Smart Overlap kiểm tra pha 1 (Tìm vị trí lỗi sai).
 *
 * @param {number[]} selectedIndices
 * @param {SpotChunk[]} chunks
 * @returns {boolean}
 */
export const evaluateSpotOverlap = (selectedIndices, chunks) => {
  if (!Array.isArray(selectedIndices) || selectedIndices.length === 0) {
    return false;
  }
  const targetIndices = (Array.isArray(chunks) ? chunks : [])
    .map((c, i) => (c && c.isTarget ? i : -1))
    .filter((i) => i !== -1);
  if (targetIndices.length === 0) return false;

  const hasOverlap = selectedIndices.some((i) => targetIndices.includes(i));
  const maxTolerance = targetIndices.length + 3;
  return hasOverlap && selectedIndices.length <= maxTolerance;
};

/**
 * Thuật toán Chấm điểm Thẩm thấu Toàn câu cho pha 2 (Sửa lỗi sai),
 * bảo toàn 100% bản vá F14 không xóa nhầm từ khi người chơi chọn rời rạc.
 *
 * @param {{
 *   inputBuffer: string,
 *   selectedIndices: number[],
 *   chunks: SpotChunk[],
 *   currentQuestion: SpotQuestionData
 * }} params
 * @returns {{ isCorrect: boolean, aiCorrectSentence: string }}
 */
export const evaluateSpotCorrection = ({
  inputBuffer,
  selectedIndices,
  chunks,
  currentQuestion
}) => {
  const trimmedInput = String(inputBuffer || '').trim();
  const aiCorrectSentence = reconstructCorrectText(
    currentQuestion,
    chunks,
    false
  );
  if (!trimmedInput || !currentQuestion) {
    return { isCorrect: false, aiCorrectSentence };
  }

  const normalizedInput = normalizeForGrading(trimmedInput);
  const normalizedCorrection = normalizeForGrading(currentQuestion.correction);

  const isChinese = /[\u4e00-\u9fa5]/.test(currentQuestion.wrongSentence || '');
  const separator = isChinese ? '' : ' ';

  const sortedIndices = [...(Array.isArray(selectedIndices) ? selectedIndices : [])].sort(
    (a, b) => a - b
  );
  const selectedSet = new Set(sortedIndices);
  const isContiguous =
    sortedIndices.length > 0 &&
    sortedIndices[sortedIndices.length - 1] - sortedIndices[0] + 1 ===
      sortedIndices.length;

  /** @type {string[]} */
  const userSentenceArray = [];
  let insertedInput = false;

  if (isContiguous) {
    const minIdx = sortedIndices[0];
    const maxIdx = sortedIndices[sortedIndices.length - 1];
    for (let i = 0; i < chunks.length; i += 1) {
      if (i < minIdx || i > maxIdx) {
        userSentenceArray.push(chunks[i].text);
      } else if (i === minIdx) {
        userSentenceArray.push(trimmedInput);
      }
    }
  } else {
    const targetSelectedIdx = sortedIndices.find((idx) => chunks[idx]?.isTarget);
    const replaceIdx =
      targetSelectedIdx !== undefined ? targetSelectedIdx : sortedIndices[0];
    for (let i = 0; i < chunks.length; i += 1) {
      if (i === replaceIdx && !insertedInput) {
        userSentenceArray.push(trimmedInput);
        insertedInput = true;
      } else if (!selectedSet.has(i) || !chunks[i]?.isTarget) {
        userSentenceArray.push(chunks[i].text);
      }
    }
  }

  const userFullSentence = userSentenceArray.join(separator);
  const normalizedUserFull = normalizeForGrading(userFullSentence);
  const normalizedAiFull = normalizeForGrading(aiCorrectSentence);

  const isCorrect =
    Boolean(normalizedInput && normalizedInput === normalizedCorrection) ||
    Boolean(normalizedUserFull && normalizedUserFull === normalizedAiFull);

  return { isCorrect, aiCorrectSentence };
};