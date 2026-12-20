// ============================================================================
// FILE: src/engines/gameAiEngine.js
// NGUỒN GỐC: Tầng 3 (Engines) — Vỏ Facade mỏng (Giải phẫu GameAiEngine 1.377 dòng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 09:31 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng điều phối và bảo toàn 100% hợp đồng API gốc của
//           `GameAiEngine` (`_getLevelContext`, `_getFuzzyMicroPrompt`,
//           `ai_distort`, `ai_generateOptions`, `ai_getNoise`, `ai_mask`),
//           lắp ráp 3 mô-đun chuyên trách theo đồ thị Cycle-free DAG trong
//           `src/engines/ai/*`:
//           - `aiLanguageGuard.js`: Tường lửa ngôn ngữ 2 chiều EN/ZH/VI,
//             Array Armor, Shape/Punct & Micro-Prompt mờ.
//           - `aiQuizOptionsEngine.js`: Động cơ sinh nhiễu Trắc Nghiệm chuẩn
//             `Same-Arity`, `Forbidden Meanings 3+`, `partOfSpeech`, `hardMode`,
//             xin dư `4 -> 3`, chặn `Meaning-Atom` 2 chiều & xếp hạng quyết định.
//           - `aiWordGamesEngine.js`: Cụm `aiDistort`, `aiGetNoise`, `aiMask`
//             kèm Gatekeeper hậu kiểm.
// ============================================================================

import { getLevelContext, getFuzzyMicroPrompt } from './ai/aiLanguageGuard.js';
import { aiGenerateOptions } from './ai/aiQuizOptionsEngine.js';
import { aiDistort, aiGetNoise, aiMask } from './ai/aiWordGamesEngine.js';

export const GameAiEngine = {
  /**
   * Dựng ngữ cảnh trình độ CEFR / HSK 3.0 cho Prompt AI.
   * @param {any} level
   * @param {boolean} [isForDistractor=false]
   * @param {string} [forcedLang='']
   * @returns {string}
   */
  _getLevelContext: (level, isForDistractor = false, forcedLang = '') =>
    getLevelContext(level, isForDistractor, forcedLang),

  /**
   * Bộ định tuyến Micro-Prompt ngữ pháp mờ khóa cứng ngôn ngữ nguồn EN/ZH.
   * @param {any} card
   * @param {string} gameType
   * @returns {string}
   */
  _getFuzzyMicroPrompt: (card, gameType) => getFuzzyMicroPrompt(card, gameType),

  /**
   * Động cơ AI tạo lỗi sai tự nhiên cho Spot Mistake (Word / Sentence).
   * @param {string} text
   * @param {string} lang
   * @param {string} type
   * @param {string} apiKey
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   * @returns {Promise<Record<string, any> | null>}
   */
  ai_distort: (text, lang, type, apiKey, level = '', topic = '', card = null) =>
    aiDistort(text, lang, type, apiKey, level, topic, card),

  /**
   * Động cơ AI sinh đáp án nhiễu Trắc Nghiệm chuẩn `Same-Arity`, `hardMode`,
   * xin dư `4 -> 3`, chặn `Meaning-Atom` 2 chiều và xếp hạng ứng viên quyết định.
   * @param {any} cardOrText
   * @param {string} distractorLang
   * @param {string} type
   * @param {string} apiKey
   * @param {number} [count=3]
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {boolean} [isReverse=false]
   * @param {boolean} [hardMode=false]
   * @returns {Promise<Array<{ text: string, meaning: string }>>}
   */
  ai_generateOptions: (
    cardOrText,
    distractorLang,
    type,
    apiKey,
    count = 3,
    level = '',
    topic = '',
    isReverse = false,
    hardMode = false
  ) =>
    aiGenerateOptions(
      cardOrText,
      distractorLang,
      type,
      apiKey,
      count,
      level,
      topic,
      isReverse,
      hardMode
    ),

  /**
   * Động cơ AI sinh từ/chữ nhiễu cho Scramble Hard Mode.
   * @param {string} correctText
   * @param {string} lang
   * @param {string} type
   * @param {string} apiKey
   * @param {number} [count=2]
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   * @returns {Promise<string[]>}
   */
  ai_getNoise: (
    correctText,
    lang,
    type,
    apiKey,
    count = 2,
    level = '',
    topic = '',
    card = null
  ) => aiGetNoise(correctText, lang, type, apiKey, count, level, topic, card),

  /**
   * Động cơ AI đục lỗ câu văn Cloze Test cho FillBlank.
   * @param {string} text
   * @param {string} hintFallback
   * @param {string} lang
   * @param {string} apiKey
   * @param {any} [level='']
   * @param {any} [topic='']
   * @param {any} [card=null]
   * @returns {Promise<Record<string, any> | null>}
   */
  ai_mask: (
    text,
    hintFallback,
    lang,
    apiKey,
    level = '',
    topic = '',
    card = null
  ) => aiMask(text, hintFallback, lang, apiKey, level, topic, card)
};

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).GameAiEngine = GameAiEngine;
}

export default GameAiEngine;