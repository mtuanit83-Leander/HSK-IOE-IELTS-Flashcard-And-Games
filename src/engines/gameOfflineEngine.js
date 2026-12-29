// ============================================================================
// FILE: src/engines/gameOfflineEngine.js
// NGUỒN GỐC: Tầng 4 (Engines) — Vỏ Facade Mỏng (Giải phẫu từ Ver 1.2 · 1.957d)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 06:18 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~165 dòng) lắp ráp trọn vẹn 6 mô-đun con sạch
//           Cycle-free DAG trong `src/engines/offline/`:
//           - `offlineTextUtils.js` (Lớp 1: Regex, NFC, Array Armor, POS)
//           - `vocabMeaningParser.js` (Lớp 2: SSoT `splitVocabMeanings` 7 ca biên)
//           - `offlineMasterPool.js` (Lớp 3: RAM Mirror 0ms Pure Read-Only,
//             Dual-Signature O(9), tách kho `Deck-First` & bù metadata Sổ tay)
//           - `offlineDistortionEngine.js` (Lớp 4: Grammar Router & Distortion)
//           - `offlineOptionsEngine.js` (Lớp 4: Options `Deck-First` + Chốt 2.1)
//           - `offlineWordGamesEngine.js` (Lớp 5: Scramble Noise, Cloze, OddOneOut)
//           Nâng cấp Ver 2.1 (Đồng bộ 1:1 4/4 chữ ký chuyển tiếp sang GameAiEngine):
//           - Bổ sung tham số tùy chọn `card = null` cho `ClozeEngine.ai_mask`
//             (7 tham số — diệt TS2554 tại `fillBlankTaskFactory.js`),
//             `DistortionEngine.ai_distort` (7 tham số) và
//             `ScrambleNoiseEngine.ai_getNoise` (8 tham số).
//           - Bổ sung tham số tùy chọn `hardMode = false` cho
//             `OptionsEngine.ai_generateOptions` (9 tham số — vá lỗi rơi cờ
//             `hardMode` ở nhánh Legacy 2-Shot).
//           - Bảo toàn 100% 9 exports gốc (`Zero Breaking Changes`, `0` Knip,
//             `0` tsc, `0/0/0/0` Radar).
// ============================================================================

import { GameAiEngine } from './gameAiEngine.js';
import { cleanOfflineWord } from './offline/offlineTextUtils.js';
import { splitVocabMeanings } from './offline/vocabMeaningParser.js';
import { getMasterPool } from './offline/offlineMasterPool.js';
import {
  offlineGetGrammarMicroPrompt,
  offlineDistort
} from './offline/offlineDistortionEngine.js';
import { offlineGenerateOptions } from './offline/offlineOptionsEngine.js';
import {
  offlineGetNoise,
  offlineMask,
  offlineGenerateOddOneOut
} from './offline/offlineWordGamesEngine.js';

// ============================================================================
// 1. RE-EXPORT SINGLE SOURCE OF TRUTH TÁCH NGHĨA TỪ VỰNG
// ============================================================================

export { splitVocabMeanings };

// ============================================================================
// 2. ĐỐI TƯỢNG ĐỘNG CƠ NGOẠI TUYẾN HỢP NHẤT (TƯƠNG THÍCH NGƯỢC 100%)
// ============================================================================

export const GameOfflineEngine = {
  _cleanWord: cleanOfflineWord,
  _getMasterPool: getMasterPool,
  splitVocabMeanings,
  offline_getGrammarMicroPrompt: offlineGetGrammarMicroPrompt,
  offline_distort: offlineDistort,
  offline_generateOptions: offlineGenerateOptions,
  offline_getNoise: offlineGetNoise,
  offline_mask: offlineMask,
  offline_generateOddOneOut: offlineGenerateOddOneOut
};

// ============================================================================
// 3. TRẠM ĐỊNH TUYẾN (FACADE PATTERN) — ĐỒNG BỘ 100% EXPORTS TOÀN DỰ ÁN
// ============================================================================

export const GameAlgoEngine = {
  _cleanWord: cleanOfflineWord,

  /**
   * @param {any} level
   * @param {any} lang
   * @returns {string}
   */
  _getLevelContext: (level, lang) => {
    const aiEngine = /** @type {any} */ (GameAiEngine);
    return typeof aiEngine?._getLevelContext === 'function'
      ? aiEngine._getLevelContext(level, lang)
      : '';
  },

  GrammarRouter: {
    /**
     * @param {Record<string, any> | null | undefined} card
     * @param {string} gameType
     * @returns {string}
     */
    getMicroPrompt: (card, gameType) => offlineGetGrammarMicroPrompt(card, gameType)
  },

  DistortionEngine: {
    offline_distort: offlineDistort,
    /**
     * @param {any} term
     * @param {any} lang
     * @param {any} type
     * @param {any} apiKey
     * @param {any} [level='']
     * @param {any} [topic='']
     * @param {any} [card=null]
     */
    ai_distort: (term, lang, type, apiKey, level = '', topic = '', card = null) =>
      GameAiEngine.ai_distort(term, lang, type, apiKey, level, topic, card)
  },

  OptionsEngine: {
    /**
     * @param {any} correctText
     * @param {any[]} [deck=[]]
     * @param {any} [lang]
     * @param {string} [type='word']
     * @param {number} [count=3]
     * @param {boolean} [isReverse=false]
     * @param {boolean} [isHard=false]
     * @returns {string[]}
     */
    offline_generateOptions: (
      correctText,
      deck = [],
      lang,
      type = 'word',
      count = 3,
      isReverse = false,
      isHard = false
    ) => {
      const safeIsHard = isReverse ? isHard : false;
      return offlineGenerateOptions(
        correctText,
        deck,
        lang,
        type,
        count,
        isReverse,
        safeIsHard
      );
    },
    /**
     * @param {any} card
     * @param {any} lang
     * @param {any} type
     * @param {any} apiKey
     * @param {any} [count=3]
     * @param {any} [level='']
     * @param {any} [topic='']
     * @param {any} [isReverse=false]
     * @param {any} [hardMode=false]
     */
    ai_generateOptions: (
      card,
      lang,
      type,
      apiKey,
      count = 3,
      level = '',
      topic = '',
      isReverse = false,
      hardMode = false
    ) =>
      GameAiEngine.ai_generateOptions(
        card,
        lang,
        type,
        apiKey,
        count,
        level,
        topic,
        Boolean(isReverse),
        Boolean(hardMode)
      )
  },

  ScrambleNoiseEngine: {
    offline_getNoise: offlineGetNoise,
    /**
     * @param {any} term
     * @param {any} lang
     * @param {any} type
     * @param {any} apiKey
     * @param {any} [count=2]
     * @param {any} [level='']
     * @param {any} [topic='']
     * @param {any} [card=null]
     */
    ai_getNoise: (
      term,
      lang,
      type,
      apiKey,
      count = 2,
      level = '',
      topic = '',
      card = null
    ) =>
      GameAiEngine.ai_getNoise(term, lang, type, apiKey, count, level, topic, card)
  },

  ClozeEngine: {
    offline_mask: offlineMask,
    /**
     * @param {any} term
     * @param {any} def
     * @param {any} lang
     * @param {any} apiKey
     * @param {any} [level='']
     * @param {any} [topic='']
     * @param {any} [card=null]
     */
    ai_mask: (term, def, lang, apiKey, level = '', topic = '', card = null) =>
      GameAiEngine.ai_mask(term, def, lang, apiKey, level, topic, card)
  },

  OddOneOutEngine: {
    offline_generate: offlineGenerateOddOneOut
  }
};

export const OptionsEngine = GameAlgoEngine.OptionsEngine;
export const DistortionEngine = GameAlgoEngine.DistortionEngine;
export const ClozeEngine = GameAlgoEngine.ClozeEngine;
export const ScrambleNoiseEngine = GameAlgoEngine.ScrambleNoiseEngine;
export const OddOneOutEngine = GameAlgoEngine.OddOneOutEngine;

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).GameOfflineEngine = GameOfflineEngine;
  /** @type {any} */ (window).GameAlgoEngine = GameAlgoEngine;
}

export default GameAlgoEngine;