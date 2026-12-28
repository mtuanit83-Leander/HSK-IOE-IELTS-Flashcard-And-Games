// ============================================================================
// FILE: src/engines/aiFactory.js
// NGUỒN GỐC: Tầng 3 (Engines) — Vỏ Facade mỏng (Giải phẫu AiFactoryEngine 1.445 dòng)
// PHIÊN BẢN: Ver 2.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 22:37 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng điều phối và bảo toàn 100% hợp đồng API gốc của
//           `AiFactoryEngine` (`batchEnrich`, `getHistoryPrompt`, `_buildSystemPrompt`,
//           `_getMasterSchema`, `_executeForgeCall`, `forgeBaseCard`, `forgeMatrix`,
//           `forgeContext`) và 5 named exports tương thích, lắp ráp 3 mô-đun
//           chuyên trách theo đồ thị Cycle-free DAG trong `src/engines/factory/*`:
//           - `aiFactoryUtils.js`: Chuẩn hóa EN/ZH, CEFR/HSK, POS threshold,
//             timeout động, Token an toàn (R05 = 0), ảnh sạch & lịch sử chống lặp.
//           - `aiFactoryPrompts.js`: Bộ dựng System Prompt nâng cấp `Same-Arity`,
//             chống đồng nghĩa 2 chiều, cân bằng câu văn ±25% & `hardMode`.
//           - `aiFactorySchemas.js`: Bộ dựng JSON Schema khóa ngôn ngữ 2 chiều,
//             `Same-Arity` & `hardMode`.
//           Nâng cấp Ver 2.1 (Diệt 100% Request Thây ma & Ngủ đúp delayMs x 2):
//           - Tạo `localAbortCtrl` nội bộ liên động với `window.__currentGameAbortController`
//             và dọn sạch event listener trong `finally` (0 memory leak).
//           - Truyền trực tiếp `{ signal, timeoutMs, skipPostDelay: true }` xuống
//             `callGeminiApi` trong cả `_executeForgeCall` và `batchEnrich`:
//             + Khi chạm trần timeout, lập tức `localAbortCtrl.abort()` để cắt
//               fetch và nhả khóa `withApiLock` trong 0ms (chống Domino Mutex Starvation).
//             + Xóa ngủ đúp `delayMs x 2` vì `QueueEngine` đã quản lý nhịp đúc đạn.
//           - Cân chỉnh biên độ timeout vật lý `innerApiTimeoutMs <= outerTimeoutMs`
//             và bảo toàn 100% hợp đồng Exports / `args[8]` (`hardMode`).
// ============================================================================

import { parseAiJson, shuffleArray } from '../utils/helpers.js';
import { callGeminiApi } from '../services/geminiApi.js';
import {
  normalizeForgeLang,
  resolveDynamicTimeout,
  safeAddTotalTokens,
  buildSafeFactoryImage,
  buildHistoryPrompt,
  logFactoryEvent
} from './factory/aiFactoryUtils.js';
import { buildForgeSystemPrompt } from './factory/aiFactoryPrompts.js';
import { getForgeMasterSchema } from './factory/aiFactorySchemas.js';

/**
 * Tạo một AbortController cục bộ tự động hủy theo `window.__currentGameAbortController`
 * (nếu đang có phiên game hoạt động) kèm hàm `cleanup` tháo listener an toàn trong `finally`.
 * @returns {{ controller: AbortController, signal: AbortSignal, cleanup: () => void }}
 */
const createLinkedAbortScope = () => {
  const controller = new AbortController();
  /** @type {AbortSignal | null} */
  const gameSignal =
    typeof window !== 'undefined' &&
    /** @type {any} */ (window).__currentGameAbortController?.signal
      ? /** @type {any} */ (window).__currentGameAbortController.signal
      : null;

  const onGameAbort = () => {
    try {
      controller.abort('Game session aborted');
    } catch {
      // Bỏ qua lỗi abort trên môi trường cũ
    }
  };

  if (gameSignal) {
    if (gameSignal.aborted) {
      onGameAbort();
    } else {
      gameSignal.addEventListener('abort', onGameAbort, { once: true });
    }
  }

  const cleanup = () => {
    if (gameSignal) {
      gameSignal.removeEventListener('abort', onGameAbort);
    }
  };

  return {
    controller,
    signal: controller.signal,
    cleanup
  };
};

/**
 * Tính trần timeout nội bộ truyền xuống `geminiApi.js` luôn nhỏ hơn biên vòng ngoài
 * của `aiFactory.js` để tầng mạng tự cắt sạch trước khi vòng ngoài nổ timeout.
 * @param {number} outerTimeoutMs
 * @returns {number}
 */
const resolveInnerApiTimeoutMs = (outerTimeoutMs) => {
  const safeOuter = Math.max(10000, Number(outerTimeoutMs) || 25000);
  return Math.max(8000, safeOuter - 2500);
};

export const AiFactoryEngine = {
  // ==========================================================================
  // 1. CÁC HÀM TIỆN ÍCH DÙNG CHUNG (BATCH ENRICH & HISTORY)
  // ==========================================================================

  /**
   * Làm giàu hàng loạt định nghĩa Tiếng Việt cho các thẻ đang thiếu nghĩa.
   * @param {any[]} cards
   * @param {number[]} queueIndices
   * @param {number} maxCount
   * @param {any} lang
   * @param {string} apiKey
   */
  batchEnrich: async function (cards, queueIndices, maxCount, lang, apiKey) {
    if (!Array.isArray(cards) || !apiKey || typeof callGeminiApi !== 'function') {
      return { updatedCards: Array.isArray(cards) ? cards : [], hasUpdates: false };
    }

    const safeLang = normalizeForgeLang(lang);
    const updatedCards = [...cards];
    let hasUpdates = false;
    /** @type {{ idx: number, term: string }[]} */
    const batchTargets = [];
    const safeIndices = Array.isArray(queueIndices) ? queueIndices : [];
    const safeMax = Math.max(0, Number(maxCount) || 0);

    for (let i = 0; i < safeIndices.length; i++) {
      if (batchTargets.length >= safeMax) break;
      const cardIdx = safeIndices[i];
      const c = updatedCards[cardIdx];
      if (
        c &&
        typeof c.term === 'string' &&
        c.term.trim() &&
        (!c.definition || String(c.definition).trim() === '')
      ) {
        batchTargets.push({ idx: cardIdx, term: String(c.term).trim() });
      }
    }

    if (batchTargets.length > 0) {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timeoutId = null;
      const abortScope = createLinkedAbortScope();
      try {
        const targetLangName = safeLang === 'zh' ? 'Tiếng Trung' : 'Tiếng Anh';
        let prompt =
          'Cung cấp bản dịch Tiếng Việt trực tiếp và chuẩn xác nhất cho ' +
          batchTargets.length +
          ' từ/cụm từ ' +
          targetLangName +
          " sau. TUYỆT ĐỐI KHÔNG giải nghĩa kiểu từ điển bách khoa (VD: 'Day' dịch là 'Ngày', KHÔNG dịch là 'Khoảng thời gian 24 giờ'; 'Music' là 'Âm nhạc', KHÔNG dịch là 'Nghệ thuật âm thanh'). Ưu tiên bản dịch cực ngắn (1-3 từ, trừ thành ngữ).\nDanh sách:\n";
        prompt += batchTargets.map((b, i) => i + 1 + '. ' + b.term).join('\n');
        prompt +=
          "\n\nBẮT BUỘC trả về chính xác một JSON object chứa mảng 'translations'.\nĐịnh dạng: {\"translations\": [\"nghĩa 1\", \"nghĩa 2\", ...]}";

        const schema = {
          type: 'OBJECT',
          properties: {
            translations: { type: 'ARRAY', items: { type: 'STRING' } }
          },
          required: ['translations']
        };

        const dynamicTimeout = resolveDynamicTimeout(25000);
        const innerApiTimeout = resolveInnerApiTimeoutMs(dynamicTimeout);

        const aiPromise = callGeminiApi(prompt, schema, apiKey, {
          signal: abortScope.signal,
          timeoutMs: innerApiTimeout,
          skipRetryOnTimeout: true,
          skipPostDelay: true
        });

        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error('Timeout'));
            try {
              abortScope.controller.abort('Batch enrich timeout');
            } catch {
              // Bỏ qua lỗi abort
            }
          }, dynamicTimeout);
        });

        const res = await Promise.race([aiPromise, timeoutPromise]);
        const parsed = /** @type {any} */ (parseAiJson(res?.text));

        if (parsed && Array.isArray(parsed.translations)) {
          const limit = Math.min(parsed.translations.length, batchTargets.length);
          let appliedCount = 0;
          for (let i = 0; i < limit; i++) {
            const rawTrans = parsed.translations[i];
            if (typeof rawTrans !== 'string') continue;
            const cleanTrans = rawTrans.trim();
            if (!cleanTrans) continue;
            const b = batchTargets[i];
            updatedCards[b.idx] = { ...updatedCards[b.idx], definition: cleanTrans };
            appliedCount += 1;
          }
          if (appliedCount > 0) {
            hasUpdates = true;
          }
          safeAddTotalTokens(res?.tokenMetadata);
        }
      } catch (e) {
        console.warn('Pre-flight Batch enrich error:', e);
        logFactoryEvent('Lỗi tự động điền từ (Batch Enrich) sập', e);
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        abortScope.cleanup();
      }
    }

    return { updatedCards, hasUpdates };
  },

  /**
   * Tạo khối chỉ dẫn lịch sử chống lặp từ mảng từ/câu đã học gần đây.
   * @param {any[]} historyArray
   * @returns {string}
   */
  getHistoryPrompt: function (historyArray) {
    return buildHistoryPrompt(historyArray);
  },

  // ==========================================================================
  // 2. MASTER PROMPT BUILDER, SCHEMAS & LÕI GỌI LÒ ĐÚC CHUNG
  // ==========================================================================

  /**
   * Dựng System Prompt chuẩn sư phạm hỗ trợ đủ `isReverse` & `hardMode`.
   * @param {any} forgeType
   * @param {any} subType
   * @param {any} level
   * @param {any} lang
   * @param {any} topic
   * @param {string} [dataMode='vocab']
   * @param {boolean} [isReverse=false]
   * @param {boolean} [hardMode=false]
   * @returns {string}
   */
  _buildSystemPrompt: function (
    forgeType,
    subType,
    level,
    lang,
    topic,
    dataMode = 'vocab',
    isReverse = false,
    hardMode = false
  ) {
    return buildForgeSystemPrompt(
      forgeType,
      subType,
      level,
      lang,
      topic,
      dataMode,
      isReverse,
      hardMode
    );
  },

  /**
   * Dựng JSON Schema có khóa ngôn ngữ đầu ra trực tiếp theo `lang`, `isReverse` & `hardMode`.
   * @param {any} forgeType
   * @param {any} subType
   * @param {string} [dataMode='vocab']
   * @param {any} [level='']
   * @param {any} [lang='en']
   * @param {boolean} [isReverse=false]
   * @param {boolean} [hardMode=false]
   * @returns {Record<string, any> | null}
   */
  _getMasterSchema: function (
    forgeType,
    subType,
    dataMode = 'vocab',
    level = '',
    lang = 'en',
    isReverse = false,
    hardMode = false
  ) {
    return getForgeMasterSchema(
      forgeType,
      subType,
      dataMode,
      level,
      lang,
      isReverse,
      hardMode
    );
  },

  /**
   * Lõi gọi chung cho 3 Lò đúc: Prompt + Schema khóa ngôn ngữ + AbortController
   * liên động cắt fetch 0ms khi quá hạn + `skipPostDelay: true` diệt ngủ đúp.
   * @param {any} params
   */
  _executeForgeCall: async function ({
    forgeType,
    subType = null,
    level,
    lang,
    apiKey,
    topic = '',
    historyPrompt = '',
    dataMode = 'vocab',
    isReverse = false,
    hardMode = false,
    defaultTimeoutMs = 25000,
    extraTimeoutMs = 0,
    timeoutLabel = 'AI Forge Timeout'
  }) {
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timeoutId = null;
    const abortScope = createLinkedAbortScope();
    try {
      const safeLang = normalizeForgeLang(lang);
      const actualIsReverse = Boolean(isReverse);
      const isHardMode = Boolean(hardMode);

      let prompt = AiFactoryEngine._buildSystemPrompt(
        forgeType,
        subType,
        level,
        safeLang,
        topic,
        dataMode,
        actualIsReverse,
        isHardMode
      );
      if (historyPrompt) prompt += historyPrompt;
      const schema = AiFactoryEngine._getMasterSchema(
        forgeType,
        subType,
        dataMode,
        level,
        safeLang,
        actualIsReverse,
        isHardMode
      );

      const dynamicTimeout = resolveDynamicTimeout(defaultTimeoutMs, extraTimeoutMs);
      const innerApiTimeout = resolveInnerApiTimeoutMs(dynamicTimeout);

      // Truyền xuyên suốt signal + timeoutMs nội bộ + skipPostDelay: true xuống geminiApi.js
      // (diệt 100% Request Thây ma ôm khóa withApiLock và xóa ngủ đúp delayMs x 2)
      const aiPromise = callGeminiApi(prompt, schema, apiKey, {
        signal: abortScope.signal,
        timeoutMs: innerApiTimeout,
        skipRetryOnTimeout: true,
        skipPostDelay: true
      });

      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(timeoutLabel));
          try {
            abortScope.controller.abort(timeoutLabel);
          } catch {
            // Bỏ qua lỗi abort
          }
        }, dynamicTimeout);
      });

      const res = await Promise.race([aiPromise, timeoutPromise]);
      const parsed = /** @type {any} */ (parseAiJson(res?.text));

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(
          `AI trả về dữ liệu JSON rỗng hoặc sai cấu trúc (${timeoutLabel})`
        );
      }

      return { parsed, tokenMetadata: res?.tokenMetadata || null };
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      abortScope.cleanup();
    }
  },

  // ==========================================================================
  // 3. LÒ ĐÚC 1: LÒ ĐÚC CƠ SỞ (FORGE BASE CARD)
  // ==========================================================================

  /**
   * @param {any} level
   * @param {any} lang
   * @param {string} apiKey
   * @param {any} [topic='']
   * @param {string} [historyPrompt='']
   * @param {string} [dataMode='vocab']
   * @param {boolean} [isReverse=false]
   */
  forgeBaseCard: async function (
    level,
    lang,
    apiKey,
    topic = '',
    historyPrompt = '',
    dataMode = 'vocab',
    isReverse = false
  ) {
    const safeLang = normalizeForgeLang(lang);
    try {
      const { parsed, tokenMetadata } = await AiFactoryEngine._executeForgeCall({
        forgeType: 'base_card',
        subType: null,
        level,
        lang: safeLang,
        apiKey,
        topic,
        historyPrompt,
        dataMode,
        isReverse,
        hardMode: false,
        defaultTimeoutMs: 25000,
        timeoutLabel: 'AI Base Card Timeout'
      });

      const { image_keyword, image } = buildSafeFactoryImage(
        parsed.image_keyword,
        parsed.term,
        safeLang,
        dataMode
      );

      return {
        term: parsed.term || '',
        definition: parsed.definition || '',
        image: image,
        image_keyword: image_keyword,
        cefr_level: parsed.cefr_level || '',
        grammar_type: Array.isArray(parsed.grammar_type) ? parsed.grammar_type : [],
        partOfSpeech:
          parsed.partOfSpeech || (dataMode === 'sentence' ? 'Câu văn' : ''),
        example: parsed.example || '',
        language: safeLang,
        isAiGenerated: true,
        _tokenUsage: tokenMetadata
      };
    } catch (e) {
      console.error('forgeBaseCard Error:', e);
      logFactoryEvent('Lò Đúc Cơ Sở (Base Card) sập', e);
      throw e;
    }
  },

  // ==========================================================================
  // 4. LÒ ĐÚC 2: LÒ ĐÚC MA TRẬN (FORGE MATRIX)
  // ==========================================================================

  /**
   * @param {any} subType
   * @param {any} level
   * @param {any} lang
   * @param {string} apiKey
   * @param {any} [topic='']
   * @param {string} [historyPrompt='']
   * @param {string} [dataMode='vocab']
   * @param {boolean} [isReverse=false]
   */
  forgeMatrix: async function (
    subType,
    level,
    lang,
    apiKey,
    topic = '',
    historyPrompt = '',
    dataMode = 'vocab',
    isReverse = false
  ) {
    const safeLang = normalizeForgeLang(lang);
    try {
      const { parsed, tokenMetadata } = await AiFactoryEngine._executeForgeCall({
        forgeType: 'matrix',
        subType,
        level,
        lang: safeLang,
        apiKey,
        topic,
        historyPrompt,
        dataMode,
        isReverse,
        hardMode: false,
        defaultTimeoutMs: 25000,
        timeoutLabel: 'AI Matrix Timeout'
      });

      /** @type {Record<string, any>} */
      const result = {
        ...parsed,
        language: safeLang,
        isAiGenerated: true,
        type: subType,
        _tokenUsage: tokenMetadata
      };

      if (subType === 'odd_one_out' && Array.isArray(result.words)) {
        result.words = shuffleArray(result.words);
      }
      if (subType === 'pronunciation' && Array.isArray(result.options)) {
        result.options = shuffleArray(result.options);
      }
      if (subType === 'match' && Array.isArray(result.items)) {
        result.items = shuffleArray(result.items);
      }
      if (subType === 'match_hard' && Array.isArray(result.correctPairs)) {
        result.correctPairs = shuffleArray(result.correctPairs);
      }

      return result;
    } catch (e) {
      console.error(`forgeMatrix [${subType}] Error:`, e);
      logFactoryEvent(`Lò Đúc Ma Trận (${subType}) sập`, e);
      throw e;
    }
  },

  // ==========================================================================
  // 5. LÒ ĐÚC 3: LÒ ĐÚC NGỮ CẢNH (FORGE CONTEXT — HỖ TRỢ `isReverse` & `hardMode`)
  // ==========================================================================

  /**
   * @param {any} subType
   * @param {any} level
   * @param {any} lang
   * @param {string} apiKey
   * @param {any} [topic='']
   * @param {string} [historyPrompt='']
   * @param {string} [dataMode='vocab']
   * @param {boolean} [isReverse=false]
   * @param {boolean} [hardMode=false]
   */
  forgeContext: async function (
    subType,
    level,
    lang,
    apiKey,
    topic = '',
    historyPrompt = '',
    dataMode = 'vocab',
    isReverse = false,
    hardMode = false
  ) {
    const safeLang = normalizeForgeLang(lang);
    const actualIsReverse = Boolean(isReverse);
    const isHardMode = Boolean(hardMode);
    try {
      const isReading = subType === 'reading_passage';
      const { parsed, tokenMetadata } = await AiFactoryEngine._executeForgeCall({
        forgeType: 'context',
        subType,
        level,
        lang: safeLang,
        apiKey,
        topic,
        historyPrompt,
        dataMode,
        isReverse: actualIsReverse,
        hardMode: isHardMode,
        defaultTimeoutMs: isReading ? 32000 : 25000,
        extraTimeoutMs: isReading ? 5000 : 0,
        timeoutLabel: `AI Context Timeout (${subType})`
      });

      /** @type {Record<string, any>} */
      const result = {
        ...parsed,
        language: safeLang,
        _requestedIsReverse: actualIsReverse,
        _requestedHardMode: isHardMode,
        isAiGenerated: true,
        type: subType,
        _tokenUsage: tokenMetadata
      };

      if (
        subType === 'listening' ||
        subType === 'grammar_mcq' ||
        subType === 'vocab_mcq'
      ) {
        if (Array.isArray(result.options)) {
          result.options = shuffleArray(result.options);
        }
      }

      if (subType === 'vocab_mcq' || subType === 'grammar_mcq') {
        const effectiveMode =
          dataMode === 'sentence' || subType === 'grammar_mcq'
            ? 'sentence'
            : 'vocab';
        const { image_keyword, image } = buildSafeFactoryImage(
          parsed.image_keyword,
          parsed.term,
          safeLang,
          effectiveMode
        );
        result.image_keyword = image_keyword;
        if (image) {
          result.image = image;
        }
      }

      return result;
    } catch (e) {
      console.error(`forgeContext [${subType}] Error:`, e);
      logFactoryEvent(`Lò Đúc Ngữ Cảnh (${subType}) sập`, e);
      throw e;
    }
  }
};

// Named Exports tương thích trực tiếp với Mapping.md (đã bảo toàn trọn `args[8]` cho `forgeContext`)
/** @param {any[]} args */
export const batchEnrich = (...args) =>
  AiFactoryEngine.batchEnrich(args[0], args[1], args[2], args[3], args[4]);
/** @param {any[]} args */
export const getHistoryPrompt = (...args) =>
  AiFactoryEngine.getHistoryPrompt(args[0]);
/** @param {any[]} args */
export const forgeBaseCard = (...args) =>
  AiFactoryEngine.forgeBaseCard(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    args[5],
    args[6]
  );
/** @param {any[]} args */
export const forgeMatrix = (...args) =>
  AiFactoryEngine.forgeMatrix(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    args[5],
    args[6],
    args[7]
  );
/** @param {any[]} args */
export const forgeContext = (...args) =>
  AiFactoryEngine.forgeContext(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    args[5],
    args[6],
    args[7],
    args[8]
  );

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).AiFactoryEngine = AiFactoryEngine;
}

export default AiFactoryEngine;