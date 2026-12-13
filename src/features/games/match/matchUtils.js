// ============================================================================
// FILE 54a/144: src/features/games/match/matchUtils.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Match) — Đợt 4C-2 (Sóng 4 — Pure JS)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 16:55 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích Pure JS chuyên biệt cho trò chơi Nối Ô (Match Game
//           — 0 React, 0 DOM, 0 vòng lặp DAG, 0 export default thừa):
//           1. Khai báo @typedef tường minh (`MatchLeftItem`, `MatchRightItem`,
//              `MatchLine`, `MatchRoundData`, `MatchState`, `ResolvedMatchConfig`)
//              và hằng số `DEFAULT_MATCH_STATE` / `HARD_MATCH_FALLBACK` song ngữ EN/ZH.
//           2. Diệt F9 (`extractCleanOriginCard` xóa sạch `distortedTerm` trước
//              khi lưu Sổ Lỗi Sai / Túi Nháp) và diệt F10 (`normalizeMatchRoundData`
//              chuẩn hóa 2 nhánh payload ExamEngine & Card Mode với ID đơn điệu).
//           3. Tách thuần bộ chấm điểm nối dây `evaluateMatchConnections` bảo toàn
//              1:1 luật thẻ bẫy (`isTrap`: chỉ ghi Sổ Lỗi Sai, không đẩy Túi Nháp)
//              và cặp thật (`!isTrap`: cộng điểm, xóa/đẩy Túi Nháp & dòng thiếu).
//           4. Chuẩn hóa Array Armor qua `normalizeLevelAndTopic(..., safeLang)`
//              trong `resolveMatchConfig`, đóng gói đủ 12 cột Excel cho `harvestSafe`,
//              cộng token an toàn (`Utils.safeLocalStorageSet`, 0 Radar R05) và
//              khiên `resolveMatchFinalStatsOverride` diệt bẫy `SyntheticEvent`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import { toCanonicalHarvestLevelKey } from '../../../utils/aiRuntimeUtils.js';
import { normalizeLevelAndTopic } from '../common/gameHelpers.js';

/**
 * @typedef {{
 *   id: string,
 *   term: string,
 *   definition: string,
 *   isTrap: boolean,
 *   originalTerm: string,
 *   explanation: string,
 *   origin: Record<string, any>
 * }} MatchLeftItem
 *
 * @typedef {{
 *   id: string,
 *   term: string,
 *   isTrap: boolean,
 *   originalTerm: string,
 *   explanation: string
 * }} MatchRightItem
 *
 * @typedef {{
 *   start: string,
 *   end: string
 * }} MatchLine
 *
 * @typedef {{
 *   pairs: Array<Record<string, any>>,
 *   leftItems: MatchLeftItem[],
 *   rightItems: MatchRightItem[],
 *   isAiGenerated: boolean,
 *   _isRescued: boolean
 * }} MatchRoundData
 *
 * @typedef {{
 *   pairs: Array<Record<string, any>>,
 *   leftItems: MatchLeftItem[],
 *   rightItems: MatchRightItem[],
 *   connections: Record<string, string>,
 *   selectedLeft: string | null,
 *   isChecked: boolean,
 *   score: number,
 *   correctLines: MatchLine[],
 *   wrongLines: MatchLine[],
 *   missingLines: MatchLine[],
 *   timer: number,
 *   isAiGenerated: boolean,
 *   isResultPaused: boolean,
 *   _isRescued: boolean
 * }} MatchState
 *
 * @typedef {{
 *   sourceMode: 'card' | 'ai_pure',
 *   isAiMode: boolean,
 *   aiMode: boolean,
 *   difficulty: 'easy' | 'hard',
 *   hardMode: boolean,
 *   timerMode: boolean,
 *   timeLimit: number,
 *   dataMode: 'vocab' | 'sentence',
 *   level: any,
 *   topic: any,
 *   canonicalLevel: string,
 *   safeLevelString: string,
 *   safeTopicStr: string
 * }} ResolvedMatchConfig
 */

// ============================================================================
// 1. HẰNG SỐ MẶC ĐỊNH · CHỐT CHẶN CỨNG SONG NGỮ EN/ZH · BỘ ĐẾM ID ĐƠN ĐIỆU
// ============================================================================

/** @type {MatchState} */
export const DEFAULT_MATCH_STATE = {
  pairs: [],
  leftItems: [],
  rightItems: [],
  connections: {},
  selectedLeft: null,
  isChecked: false,
  score: 0,
  correctLines: [],
  wrongLines: [],
  missingLines: [],
  timer: 10,
  isAiGenerated: false,
  isResultPaused: false,
  _isRescued: false
};

// Kho chốt chặn cứng song ngữ bất tử (EN & ZH) đảm bảo 0% kẹt dữ liệu Offline
export const HARD_MATCH_FALLBACK = {
  en: [
    { term: 'Apple', definition: 'Quả táo', pronunciation: '/ˈæp.əl/' },
    { term: 'Banana', definition: 'Quả chuối', pronunciation: '/bəˈnɑː.nə/' },
    { term: 'Cat', definition: 'Con mèo', pronunciation: '/kæt/' },
    { term: 'Dog', definition: 'Con chó', pronunciation: '/dɒɡ/' },
    { term: 'Bird', definition: 'Con chim', pronunciation: '/bɜːd/' },
    { term: 'Book', definition: 'Quyển sách', pronunciation: '/bʊk/' },
    { term: 'Water', definition: 'Nước uống', pronunciation: '/ˈwɔː.tər/' }
  ],
  zh: [
    { term: '苹果', definition: 'Quả táo', pronunciation: 'píngguǒ' },
    { term: '香蕉', definition: 'Quả chuối', pronunciation: 'xiāngjiāo' },
    { term: '小猫', definition: 'Con mèo', pronunciation: 'xiǎomāo' },
    { term: '小狗', definition: 'Con chó', pronunciation: 'xiǎogǒu' },
    { term: '小鸟', definition: 'Con chim', pronunciation: 'xiǎoniǎo' },
    { term: '书本', definition: 'Quyển sách', pronunciation: 'shūběn' },
    { term: '喝水', definition: 'Uống nước', pronunciation: 'hē shuǐ' }
  ]
};

// Bộ đếm ID đơn điệu toàn cục (chống trùng ID khi tạo nhiều ô trong cùng 1ms)
let matchUidSeq = 0;

/**
 * Sinh ID duy nhất đơn điệu cho từng ô / lượt nối dây.
 *
 * @param {string} prefix
 * @returns {string}
 */
export const nextMatchUid = (prefix) => {
  matchUidSeq = (matchUidSeq + 1) % 1000000000;
  return String(prefix || 'match') + '_' + String(matchUidSeq) + '_' + String(Date.now());
};

// ============================================================================
// 2. HÀM TIỆN ÍCH THUẦN: NGÔN NGỮ · KHÓA NFC · CỘNG TOKEN · XÁO TRỘN BẪY
// ============================================================================

/**
 * Chuẩn hóa mã ngôn ngữ học (`'en' | 'zh'`, xóa sổ nhánh `'vi'`).
 *
 * @param {any} rawLang
 * @returns {'en' | 'zh'}
 */
export const toSafeLang = (rawLang) => {
  return String(rawLang || '').toLowerCase().trim() === 'zh' ? 'zh' : 'en';
};

/**
 * Chuẩn hóa khóa đối khớp chuỗi theo Unicode NFC (trim + lowercase).
 *
 * @param {any} val
 * @returns {string}
 */
export const normalizeMatchKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Cộng dồn tổng token tiêu thụ an toàn qua `Utils.safeLocalStorageSet`
 * (0 Radar R05, chống NaN, nhận cả số trực tiếp hoặc object `{ totalTokenCount }`).
 *
 * @param {any} deltaOrUsage
 */
export const safeAddTotalTokens = (deltaOrUsage) => {
  const safeDelta =
    deltaOrUsage && typeof deltaOrUsage === 'object'
      ? Number(deltaOrUsage.totalTokenCount)
      : Number(deltaOrUsage);
  if (!Number.isFinite(safeDelta) || safeDelta <= 0) return;

  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('fc_total_tokens')
        : '0';
    const parsed = parseInt(String(raw || '0'), 10);
    const prevSafe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
      Utils.safeLocalStorageSet(
        'fc_total_tokens',
        String(prevSafe + Math.round(safeDelta))
      );
    }
  } catch {
    // Bỏ qua an toàn nếu trình duyệt chặn Storage
  }
};

/**
 * Xáo trộn Fisher-Yates an toàn nội bộ (fallback nếu Utils.shuffleArray chưa sẵn sàng).
 *
 * @template T
 * @param {T[]} list
 * @returns {T[]}
 */
const safeShuffleList = (list) => {
  const copy = Array.isArray(list) ? [...list] : [];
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

/**
 * Xáo trộn mảng đảm bảo 2 thẻ bẫy (`isTrap`) không đứng kề nhau (tối đa 50 lượt).
 *
 * @template {{ isTrap?: boolean }} T
 * @param {T[]} arr
 * @returns {T[]}
 */
export const shuffleNoAdjacentTraps = (arr) => {
  if (!Array.isArray(arr) || arr.length <= 2) {
    return safeShuffleList(arr || []);
  }
  let res = [...arr];
  let valid = false;
  let tries = 0;

  while (!valid && tries < 50) {
    res = safeShuffleList(res);
    valid = true;
    for (let j = 0; j < res.length - 1; j += 1) {
      if (res[j]?.isTrap && res[j + 1]?.isTrap) {
        valid = false;
        break;
      }
    }
    tries += 1;
  }

  return res;
};

/**
 * Đọc cấu hình Match đã lưu trong `fc_match_config` an toàn (nội bộ).
 *
 * @returns {Record<string, any>}
 */
const readStoredMatchConfig = () => {
  try {
    if (Utils && typeof Utils.safeJsonParse === 'function') {
      const parsed = Utils.safeJsonParse('fc_match_config', {});
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    }
  } catch {
    // Fallback an toàn về object rỗng
  }
  return {};
};

// ============================================================================
// 3. TRÍCH XUẤT THẺ SẠCH (DIỆT F9) · ĐÓNG GÓI TÚI NHÁP · LỖI SAI · HARVEST 12 CỘT
// ============================================================================

/**
 * Trích xuất thẻ gốc sạch (từ đúng chính tả) từ một ô cột trái hoặc thẻ thô.
 * Diệt F9: Tuyệt đối không ghi từ bị bóp méo (`distortedTerm`) vào Sổ Lỗi Sai hay Túi Nháp.
 *
 * @param {MatchLeftItem | Record<string, any> | null | undefined} item
 * @returns {Record<string, any> | null}
 */
export const extractCleanOriginCard = (item) => {
  if (!item || typeof item !== 'object') return null;

  /** @type {Record<string, any>} */
  const baseOrigin =
    item.origin && typeof item.origin === 'object' ? { ...item.origin } : {};

  const cleanTerm = String(
    item.originalTerm ||
      baseOrigin.originalTerm ||
      (item.isTrap ? '' : item.term) ||
      baseOrigin.term ||
      item.term ||
      ''
  ).trim();
  if (!cleanTerm) return null;

  const cleanDef = String(
    baseOrigin.definition || item.definition || ''
  ).trim();
  const cleanExplanation = String(
    item.explanation || baseOrigin.explanation || baseOrigin.analysis || ''
  ).trim();

  /** @type {Record<string, any>} */
  const sanitized = { ...baseOrigin };
  delete sanitized.distortedTerm;

  return {
    ...sanitized,
    term: cleanTerm,
    definition: cleanDef || cleanTerm,
    analysis: sanitized.analysis || cleanExplanation
  };
};

/**
 * Đóng gói payload chuẩn cho Túi Nháp (`globalRetryBag`) có đủ `term` top-level & `origin` sạch.
 *
 * @param {MatchLeftItem | Record<string, any> | null | undefined} cardOrItem
 * @returns {Record<string, any> | null}
 */
export const buildMatchRetryPayload = (cardOrItem) => {
  if (!cardOrItem || typeof cardOrItem !== 'object') return null;
  const cleanCard =
    cardOrItem.origin || cardOrItem.isTrap !== undefined
      ? extractCleanOriginCard(cardOrItem)
      : extractCleanOriginCard({ ...cardOrItem, isTrap: false });

  if (!cleanCard || !cleanCard.term) return null;
  const cleanTerm = String(cleanCard.term).trim();
  if (!cleanTerm) return null;

  return {
    ...cleanCard,
    term: cleanTerm,
    origin: cleanCard
  };
};

/**
 * Đóng gói thẻ lỗi sai sạch (từ đúng chính tả) để lưu vào Sổ tay Lỗi sai (`onLogWrong`).
 *
 * @param {MatchLeftItem | Record<string, any> | null | undefined} cardOrItem
 * @param {{ difficulty?: string, sourceMode?: string }} [meta={}]
 * @returns {Record<string, any> | null}
 */
export const buildMatchMistakeCard = (cardOrItem, meta = {}) => {
  if (!cardOrItem || typeof cardOrItem !== 'object') return null;
  const cleanCard =
    cardOrItem.origin || cardOrItem.isTrap !== undefined
      ? extractCleanOriginCard(cardOrItem)
      : extractCleanOriginCard({ ...cardOrItem, isTrap: false });

  if (!cleanCard || !cleanCard.term) return null;

  return {
    ...cleanCard,
    id:
      'mistake_' +
      String(Date.now()) +
      '_' +
      Math.random().toString(36).substring(2, 11),
    type: 'mistake',
    tags: [
      'match',
      String(meta.difficulty || 'easy'),
      String(meta.sourceMode || 'card')
    ],
    timestamp: Date.now()
  };
};

/**
 * Đóng gói payload thu hoạch AI đủ 12 cột Excel chuẩn cho `useMiniGameSession.harvestSafe`.
 *
 * @param {Record<string, any>} card
 * @param {{ safeLang: 'en' | 'zh', safeLevelStr: string, safeTopicStr: string }} meta
 * @returns {Record<string, any> | null}
 */
export const buildMatchHarvestPayload = (card, meta) => {
  if (!card || typeof card !== 'object') return null;
  const cleanTerm = String(card.term || '').trim();
  if (!cleanTerm) return null;

  const canonicalLevel = toCanonicalHarvestLevelKey(
    meta.safeLevelStr,
    meta.safeLang
  );

  return {
    term: cleanTerm,
    pronunciation: String(card.pronunciation || '').trim(),
    definition: String(card.definition || card.meaning || '').trim(),
    analysis: String(card.analysis || card.explanation || '').trim(),
    sinoViet: String(card.sinoViet || '').trim(),
    example: String(card.example || '').trim(),
    image: String(card.image || '').trim(),
    partOfSpeech: String(card.partOfSpeech || 'Match').trim(),
    topic: String(card.topic || meta.safeTopicStr || 'AI Harvested').trim(),
    grammar_type: Array.isArray(card.grammar_type)
      ? card.grammar_type
      : card.grammar_type
        ? [String(card.grammar_type)]
        : ['Match'],
    level: canonicalLevel,
    language: meta.safeLang
  };
};

// ============================================================================
// 4. BỘ CHUẨN HÓA PAYLOAD BỌC THÉP (DIỆT F10) · HỢP NHẤT CẤU HÌNH · CHẤM ĐIỂM
// ============================================================================

/**
 * Chuẩn hóa mọi payload từ ExamEngine (`ioe_match`), FallbackDataEngine hoặc Card Mode
 * sang cấu trúc vòng chơi Match nhất quán 100% (ID đơn điệu, origin sạch không dính `distortedTerm`).
 *
 * @param {any} rawData
 * @param {{ fallbackIsAi?: boolean, isRescued?: boolean }} [opts={}]
 * @returns {MatchRoundData | null}
 */
export const normalizeMatchRoundData = (
  rawData,
  { fallbackIsAi = false, isRescued = false } = {}
) => {
  if (!rawData || typeof rawData !== 'object') return null;

  /** @type {Record<string, any>} */
  const content =
    rawData.content && typeof rawData.content === 'object'
      ? rawData.content
      : rawData;

  const resolvedRescued = Boolean(
    isRescued || content._isRescued || rawData._isRescued || rawData.isFallback
  );
  const resolvedAi = Boolean(
    !resolvedRescued &&
      (content.isAiGenerated ?? rawData.isAiGenerated ?? fallbackIsAi)
  );

  const rawLeft = Array.isArray(content.leftItems) ? content.leftItems : [];
  const rawRight = Array.isArray(content.rightItems) ? content.rightItems : [];
  const rawPairs = Array.isArray(content.pairs) ? content.pairs : [];

  // Trường hợp 1: Đã có đủ leftItems và rightItems -> chuẩn hóa ID duy nhất & sạch origin
  if (rawLeft.length > 0 && rawRight.length > 0) {
    /** @type {Set<string>} */
    const usedLeftIds = new Set();
    /** @type {Set<string>} */
    const usedRightIds = new Set();

    /** @type {MatchLeftItem[]} */
    const leftItems = rawLeft
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        let safeId = item.id ? String(item.id) : nextMatchUid('left');
        if (usedLeftIds.has(safeId)) safeId = nextMatchUid('left');
        usedLeftIds.add(safeId);

        const isTrap = Boolean(item.isTrap);
        /** @type {Record<string, any>} */
        const origObj =
          item.origin && typeof item.origin === 'object' ? { ...item.origin } : {};
        const originalTerm = String(
          item.originalTerm ||
            origObj.originalTerm ||
            (!isTrap ? item.term || origObj.term : origObj.term || '') ||
            ''
        ).trim();
        const displayTerm = String(item.term || originalTerm || '').trim();
        const definition = String(
          item.definition || origObj.definition || 'Không có định nghĩa'
        ).trim();
        const explanation = String(
          item.explanation || origObj.explanation || origObj.analysis || ''
        ).trim();

        /** @type {Record<string, any>} */
        const cleanOrigin = {
          ...origObj,
          term: originalTerm || displayTerm,
          definition,
          explanation: origObj.explanation || explanation
        };
        delete cleanOrigin.distortedTerm;

        return {
          id: safeId,
          term: displayTerm || originalTerm,
          definition,
          isTrap,
          originalTerm: originalTerm || displayTerm,
          explanation,
          origin: cleanOrigin
        };
      })
      .filter((item) => Boolean(item.term || item.definition));

    /** @type {MatchRightItem[]} */
    const rightItems = rawRight
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        let safeId = item.id ? String(item.id) : nextMatchUid('right');
        if (usedRightIds.has(safeId)) safeId = nextMatchUid('right');
        usedRightIds.add(safeId);

        const isTrap = Boolean(item.isTrap);
        const term = String(item.term || item.distortedTerm || '').trim();
        const originalTerm = String(
          item.originalTerm || (!isTrap ? term : '') || ''
        ).trim();
        const explanation = String(item.explanation || '').trim();

        return {
          id: safeId,
          term,
          isTrap,
          originalTerm,
          explanation
        };
      })
      .filter((item) => Boolean(item.term));

    if (leftItems.length === 0 || rightItems.length === 0) return null;

    const pairs =
      rawPairs.length > 0
        ? rawPairs.filter((p) => p && typeof p === 'object' && p.term)
        : leftItems
            .filter((item) => !item.isTrap)
            .map(
              (item) =>
                item.origin || {
                  term: item.originalTerm || item.term,
                  definition: item.definition
                }
            );

    return {
      pairs,
      leftItems,
      rightItems,
      isAiGenerated: resolvedAi,
      _isRescued: resolvedRescued
    };
  }

  // Trường hợp 2: ExamEngine chỉ trả về mảng `pairs` -> tự dựng cột Trái/Phải chuẩn
  /** @type {Array<Record<string, any>>} */
  const cleanPairs = rawPairs
    .filter(
      (p) => p && typeof p === 'object' && p.term && String(p.term).trim() !== ''
    )
    .map((p) => {
      const cleanTerm = String(p.term).trim();
      const cleanDef =
        String(p.definition || p.meaning || '').trim() || cleanTerm;
      /** @type {Record<string, any>} */
      const nextPair = {
        ...p,
        term: cleanTerm,
        definition: cleanDef
      };
      return nextPair;
    });

  if (cleanPairs.length === 0) return null;

  /** @type {MatchLeftItem[]} */
  const leftFromPairs = cleanPairs.map((c) => ({
    id: nextMatchUid('left'),
    term: String(c.term),
    definition: String(c.definition),
    isTrap: false,
    originalTerm: String(c.term),
    explanation: String(c.explanation || c.analysis || '').trim(),
    origin: c
  }));

  /** @type {MatchRightItem[]} */
  const rightFromPairs = cleanPairs.map((c) => ({
    id: nextMatchUid('right'),
    term: String(c.term),
    isTrap: false,
    originalTerm: String(c.term),
    explanation: ''
  }));

  return {
    pairs: cleanPairs,
    leftItems: shuffleNoAdjacentTraps(leftFromPairs),
    rightItems: shuffleNoAdjacentTraps(rightFromPairs),
    isAiGenerated: resolvedAi,
    _isRescued: resolvedRescued
  };
};

/**
 * Hợp nhất cấu hình Match theo thứ tự ưu tiên chuẩn (chống ghi đè khi Resume):
 * `savedState.config` -> `config` -> props phẳng -> `fc_match_config` -> mặc định,
 * áp dụng Array Armor qua `normalizeLevelAndTopic(..., safeLang)` (Phát hiện #15).
 *
 * @param {{
 *   savedState?: Record<string, any> | null,
 *   config?: Record<string, any> | null,
 *   propAiMode?: boolean,
 *   propDifficulty?: string,
 *   propTimerMode?: boolean,
 *   propTimeLimit?: number,
 *   propDataMode?: string,
 *   level?: any,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   safeLang: 'en' | 'zh'
 * }} params
 * @returns {ResolvedMatchConfig}
 */
export const resolveMatchConfig = ({
  savedState = null,
  config = null,
  propAiMode = undefined,
  propDifficulty = undefined,
  propTimerMode = undefined,
  propTimeLimit = undefined,
  propDataMode = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  safeLang
}) => {
  const stored = readStoredMatchConfig();
  const resumeCfg =
    savedState?.config && typeof savedState.config === 'object'
      ? savedState.config
      : {};
  const incomingCfg = config && typeof config === 'object' ? config : {};

  const rawSource =
    resumeCfg.sourceMode ?? incomingCfg.sourceMode ?? stored.sourceMode ?? 'card';
  /** @type {'card' | 'ai_pure'} */
  const sourceMode = rawSource === 'ai_pure' ? 'ai_pure' : 'card';

  const rawAiMode =
    resumeCfg.aiMode ??
    resumeCfg.isAiMode ??
    incomingCfg.aiMode ??
    incomingCfg.isAiMode ??
    propAiMode ??
    stored.aiMode ??
    false;
  const isAiMode = sourceMode === 'ai_pure' || Boolean(rawAiMode);

  /** @type {'easy' | 'hard'} */
  let difficulty = 'easy';
  if (savedState?.difficulty === 'hard' || savedState?.difficulty === 'easy') {
    difficulty = savedState.difficulty;
  } else if (resumeCfg.hardMode !== undefined) {
    difficulty = resumeCfg.hardMode ? 'hard' : 'easy';
  } else if (incomingCfg.hardMode !== undefined) {
    difficulty = incomingCfg.hardMode ? 'hard' : 'easy';
  } else if (stored.hardMode !== undefined) {
    difficulty = stored.hardMode ? 'hard' : 'easy';
  } else if (propDifficulty === 'hard' || propDifficulty === 'easy') {
    difficulty = propDifficulty;
  } else {
    difficulty = isAiMode ? 'hard' : 'easy';
  }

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
      60
  );
  const timeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 60;

  const rawDataMode =
    resumeCfg.dataMode ??
    incomingCfg.dataMode ??
    propDataMode ??
    stored.dataMode ??
    'vocab';
  /** @type {'vocab' | 'sentence'} */
  const dataMode = rawDataMode === 'sentence' ? 'sentence' : 'vocab';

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
  const canonicalLevel = toCanonicalHarvestLevelKey(
    pickedLevel || safeLevelString,
    safeLang
  );

  return {
    sourceMode,
    isAiMode,
    aiMode: isAiMode,
    difficulty,
    hardMode: difficulty === 'hard',
    timerMode,
    timeLimit,
    dataMode,
    level: resolvedLevel,
    topic: resolvedTopic,
    canonicalLevel,
    safeLevelString: pickedLevel || safeLevelString,
    safeTopicStr: String(pickedTopic || '').trim()
  };
};

/**
 * Chấm điểm thuần túy toàn bộ các đường nối dây trong 1 vòng Match Game:
 * - Bảo toàn 1:1 luật thẻ bẫy (`isTrap`): để trống = +1 điểm; nối nhầm = thêm `wrongLines`
 *   & ghi Sổ Lỗi Sai (`failedMistakeItems`), KHÔNG đẩy vào Túi Nháp (`failedRetryItems`).
 * - Bảo toàn 1:1 luật cặp thật (`!isTrap`): nối đúng = +1 điểm & xóa khỏi Túi Nháp
 *   (`passedTerms`); nối sai hoặc bỏ trống = thêm `wrongLines`/`missingLines`, ghi Sổ Lỗi Sai
 *   & đẩy Túi Nháp.
 *
 * @param {MatchLeftItem[]} leftItems
 * @param {MatchRightItem[]} rightItems
 * @param {Record<string, string>} connections
 * @returns {{
 *   roundScore: number,
 *   totalItems: number,
 *   isPerfectRound: boolean,
 *   correctLines: MatchLine[],
 *   wrongLines: MatchLine[],
 *   missingLines: MatchLine[],
 *   passedTerms: string[],
 *   failedMistakeItems: MatchLeftItem[],
 *   failedRetryItems: MatchLeftItem[]
 * }}
 */
export const evaluateMatchConnections = (leftItems, rightItems, connections) => {
  const safeLeft = Array.isArray(leftItems) ? leftItems : [];
  const safeRight = Array.isArray(rightItems) ? rightItems : [];
  const safeConn =
    connections && typeof connections === 'object' ? connections : {};

  let roundScore = 0;
  /** @type {MatchLine[]} */
  const correctLines = [];
  /** @type {MatchLine[]} */
  const wrongLines = [];
  /** @type {MatchLine[]} */
  const missingLines = [];
  /** @type {string[]} */
  const passedTerms = [];
  /** @type {MatchLeftItem[]} */
  const failedMistakeItems = [];
  /** @type {MatchLeftItem[]} */
  const failedRetryItems = [];

  for (let i = 0; i < safeLeft.length; i += 1) {
    const left = safeLeft[i];
    if (!left) continue;
    const userConnectedRightId = safeConn[left.id];

    if (left.isTrap) {
      if (userConnectedRightId === undefined) {
        roundScore += 1;
      } else {
        wrongLines.push({ start: left.id, end: userConnectedRightId });
        failedMistakeItems.push(left);
      }
      continue;
    }

    const leftKey = normalizeMatchKey(left.originalTerm || left.term);
    const correctRight = safeRight.find(
      (r) => !r.isTrap && normalizeMatchKey(r.term) === leftKey
    );

    if (userConnectedRightId !== undefined) {
      if (
        correctRight &&
        String(userConnectedRightId) === String(correctRight.id)
      ) {
        roundScore += 1;
        correctLines.push({ start: left.id, end: userConnectedRightId });
        passedTerms.push(String(left.originalTerm || left.term || '').trim());
      } else {
        wrongLines.push({ start: left.id, end: userConnectedRightId });
        if (correctRight) {
          missingLines.push({ start: left.id, end: correctRight.id });
        }
        failedMistakeItems.push(left);
        failedRetryItems.push(left);
      }
    } else {
      if (correctRight) {
        missingLines.push({ start: left.id, end: correctRight.id });
      }
      failedMistakeItems.push(left);
      failedRetryItems.push(left);
    }
  }

  const totalItems = safeLeft.length;
  return {
    roundScore,
    totalItems,
    isPerfectRound: totalItems > 0 && roundScore === totalItems,
    correctLines,
    wrongLines,
    missingLines,
    passedTerms,
    failedMistakeItems,
    failedRetryItems
  };
};

/**
 * Bảo vệ thống kê kết thúc ván Match khỏi bẫy `SyntheticEvent` (khi `onClick={handleEndGameInternal}`
 * truyền MouseEvent thay vì object `{ correct, wrong }`).
 *
 * @param {any} statsOverride
 * @param {{ correct: number, wrong: number }} fallbackStats
 * @returns {{ correct: number, wrong: number }}
 */
export const resolveMatchFinalStatsOverride = (statsOverride, fallbackStats) => {
  const safeFallback = {
    correct: Math.max(0, Number(fallbackStats?.correct) || 0),
    wrong: Math.max(0, Number(fallbackStats?.wrong) || 0)
  };

  if (
    !statsOverride ||
    typeof statsOverride !== 'object' ||
    'nativeEvent' in statsOverride ||
    typeof statsOverride.preventDefault === 'function'
  ) {
    return safeFallback;
  }

  const hasStatField =
    statsOverride.correct !== undefined || statsOverride.wrong !== undefined;
  if (!hasStatField) {
    return safeFallback;
  }

  return {
    correct: Math.max(
      0,
      Number(statsOverride.correct ?? safeFallback.correct) || 0
    ),
    wrong: Math.max(0, Number(statsOverride.wrong ?? safeFallback.wrong) || 0)
  };
};