// ============================================================================
// FILE 56b/132: src/features/games/scramble/scrambleTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Scramble) — Đợt 4C-1 (Sóng 4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 08:25 (GMT+7)
// NHIỆM VỤ: Mô-đun Producer bất đồng bộ (0 React Hook, 0 vòng lặp DAG) đảm
//           nhận toàn bộ đường ống nạp đạn cho trò chơi Ghép Câu (Scramble):
//           1. `buildInitialScrambleCardDeck`: Lọc sạch thẻ deck (chặn thẻ
//              cứu hộ `_isRescued`), tự bù dữ liệu đồng cấp từ FallbackDataEngine
//              hoặc cặp mẫu EN/ZH chuẩn khi thiếu 2 thẻ hợp lệ.
//           2. `fetchScrambleTask`: Đường ống 5 bước thống nhất:
//              - Bước 1: Đánh chặn 30% từ Túi nháp (`pullRetryCardWithLock`).
//              - Bước 2: AI Pure Mode (`ExamEngine.hydrateQuestion` bọc
//                `runWithTimeout` + `pushTermToAiMemory` + `harvestSafe` 12 cột).
//              - Bước 3: Card Mode + JIT Enrich (`fillCardWithAi` đủ 7 tham số,
//                cập nhật bất biến toàn bộ `cardsRef` diệt lỗi xóa sạch bộ thẻ).
//              - Bước 4: Cứu hộ tĩnh song ngữ khi cạn thẻ.
//              - Bước 5: Tách mảnh từ/chữ EN/ZH + trộn nhiễu Hard Mode
//                (`ai_getNoise` đủ 7 tham số bọc `runWithTimeout` / `offline_getNoise`).
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  toCanonicalHarvestLevelKey,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { fillCardWithAi } from '../../../services/geminiApi.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import { resolveActiveApiKey } from '../common/gameHelpers.js';
import {
  normalizeTermKey,
  safeAddTotalTokens,
  getScrambleAiTimeoutMs,
  isWordLevelSplit,
  cleanPartsArray,
  splitTermIntoParts,
  normalizeScrambleTask,
  sanitizeScrambleDeck,
  buildEmergencyScrambleFallback,
  buildScrambleHarvestPayload
} from './scrambleUtils.js';

/**
 * @typedef {import('./scrambleUtils.js').ScrambleTaskData} ScrambleTaskData
 */

/**
 * @typedef {Object} ScrambleTaskFactoryContext
 * @property {'card' | 'ai_pure'} sourceMode
 * @property {'tap' | 'type' | 'voice'} inputMethod
 * @property {string} difficulty
 * @property {boolean} isAiMode
 * @property {'vocab' | 'sentence'} dataMode
 * @property {'en' | 'zh'} safeLang
 * @property {string} safeLevelStr
 * @property {string} safeTopicStr
 * @property {string} apiKey
 * @property {{ current: Array<Record<string, any>> }} cardsRef
 * @property {{ current: Array<Record<string, any>> }} deckRef
 * @property {{ current: Record<string, any> | undefined }} globalRetryBagRef
 * @property {{ current: string[] }} historyQueueRef
 * @property {{ current: ((cards: Array<Record<string, any>>) => void) | undefined }} onUpdateCardsRef
 * @property {(params: { rawLevel: any, safeLang?: string, data: Record<string, any> | null, isRescued?: boolean, isAiGenerated?: boolean }) => boolean} harvestSafe
 */

/**
 * Xây dựng bộ bài thẻ sạch đã xáo trộn cho Card Mode (dùng chung cho cả khởi tạo ván mới
 * lẫn tái nạp khi cạn deck), tự động bù dữ liệu đồng cấp khi bộ thẻ có ít hơn 2 thẻ hợp lệ.
 *
 * @param {Array<Record<string, any>>} rawCards
 * @param {'en' | 'zh'} safeLang
 * @param {'vocab' | 'sentence'} dataMode
 * @param {string} safeLevelStr
 * @param {{ notifyOnLowDeck?: boolean, showToast?: (msg: string, type?: string) => void }} [opts={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildInitialScrambleCardDeck = (
  rawCards,
  safeLang,
  dataMode,
  safeLevelStr,
  { notifyOnLowDeck = false, showToast = undefined } = {}
) => {
  let validCards = sanitizeScrambleDeck(rawCards || []);

  if (validCards.length < 2) {
    if (notifyOnLowDeck && typeof showToast === 'function') {
      showToast(
        'Bộ thẻ không đủ 2 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
        'warning'
      );
    }

    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getFallbackData === 'function'
    ) {
      const fbItems = FallbackDataEngine.getFallbackData(
        safeLang,
        dataMode,
        safeLevelStr,
        20
      );
      if (Array.isArray(fbItems) && fbItems.length > 0) {
        const existingKeys = new Set(
          validCards.map((c) => normalizeTermKey(c.term))
        );
        const newFbs = fbItems.filter(
          (f) => f && f.term && !existingKeys.has(normalizeTermKey(f.term))
        );
        validCards = [...validCards, ...newFbs];
      }
    }

    if (validCards.length < 2) {
      const defaults =
        safeLang === 'zh'
          ? [
              { term: '我喜欢学习汉语', definition: 'Tôi thích học tiếng Hán' },
              { term: '今天天气很好', definition: 'Thời tiết hôm nay rất đẹp' }
            ]
          : [
              { term: 'Apple', definition: 'Quả táo' },
              { term: 'Banana', definition: 'Quả chuối' }
            ];
      const existingKeys = new Set(
        validCards.map((c) => normalizeTermKey(c.term))
      );
      validCards = [
        ...validCards,
        ...defaults.filter((d) => !existingKeys.has(normalizeTermKey(d.term)))
      ];
    }
  }

  return Utils && typeof Utils.shuffleArray === 'function'
    ? Utils.shuffleArray(validCards)
    : [...validCards];
};

/**
 * Cập nhật bất biến 1 thẻ sau khi làm giàu JIT trên TOÀN BỘ danh sách `cardsRef`
 * (chặn tuyệt đối lỗi xóa sạch bộ thẻ khi gọi `onUpdateCards([card])`).
 *
 * @param {Record<string, any>} mergedCard
 * @param {Record<string, any>} cleanEnriched
 * @param {{ current: Array<Record<string, any>> }} cardsRef
 * @param {{ current: ((cards: Array<Record<string, any>>) => void) | undefined }} onUpdateCardsRef
 */
const persistEnrichedCardImmutably = (
  mergedCard,
  cleanEnriched,
  cardsRef,
  onUpdateCardsRef
) => {
  const currentAllCards = Array.isArray(cardsRef?.current)
    ? cardsRef.current
    : [];
  const updateFn = onUpdateCardsRef?.current;
  if (currentAllCards.length === 0 || typeof updateFn !== 'function') return;

  const targetNorm = normalizeTermKey(mergedCard.term);
  let didReplace = false;

  const nextAllCards = currentAllCards.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const sameId =
      mergedCard.id !== undefined &&
      item.id !== undefined &&
      item.id === mergedCard.id;
    const sameTerm = normalizeTermKey(item.term) === targetNorm;
    if (!didReplace && (sameId || sameTerm)) {
      didReplace = true;
      return { ...item, ...cleanEnriched, is_enriched: true };
    }
    return item;
  });

  if (didReplace) {
    cardsRef.current = nextAllCards;
    updateFn(nextAllCards);
  }
};

/**
 * Nhà máy sinh 1 câu hỏi Ghép Câu hoàn chỉnh cho `QueueEngine`.
 *
 * @param {ScrambleTaskFactoryContext} ctx
 * @returns {Promise<ScrambleTaskData>}
 */
export const fetchScrambleTask = async (ctx) => {
  const {
    sourceMode,
    inputMethod,
    difficulty,
    isAiMode,
    dataMode,
    safeLang,
    safeLevelStr,
    safeTopicStr,
    apiKey,
    cardsRef,
    deckRef,
    globalRetryBagRef,
    historyQueueRef,
    onUpdateCardsRef,
    harvestSafe
  } = ctx;

  /** @type {Record<string, any> | null} */
  let card = null;
  let isAiGenerated = false;
  const isPureMode = sourceMode === 'ai_pure';
  const currentApiKey = resolveActiveApiKey(apiKey);
  const aiTimeoutMs = getScrambleAiTimeoutMs();
  const canonicalHarvestLevel = toCanonicalHarvestLevelKey(
    safeLevelStr,
    safeLang
  );

  // 1. Ưu tiên 30% rút từ Túi nháp lỗi sai (Atomic Lock đồng bộ)
  if (typeof pullRetryCardWithLock === 'function') {
    const pulled = pullRetryCardWithLock(
      'scramble',
      globalRetryBagRef.current,
      safeLang
    );
    if (pulled && typeof pulled === 'object') {
      const candidateOrigin =
        pulled.origin && typeof pulled.origin === 'object'
          ? pulled.origin
          : pulled;
      if (String(candidateOrigin?.term || '').trim()) {
        card = candidateOrigin;
      }
    }
  }

  // 2. Nhánh AI Pure Mode (bọc runWithTimeout + ghi memory + harvestSafe 12 cột chặn _isRescued)
  if (
    !card &&
    isPureMode &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: 'scramble_' + String(Date.now()),
        type: 'ioe_scramble',
        level: safeLevelStr,
        topic: safeTopicStr,
        dataMode,
        difficulty,
        hardMode: difficulty === 'hard',
        mode: 'minigame',
        inputMethod,
        lang: safeLang
      };
      const freshHistory = readFreshAiMemory();
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        aiTimeoutMs,
        'Scramble ExamEngine.hydrateQuestion'
      );
      const normalized = normalizeScrambleTask(
        qData?.content,
        safeLang,
        dataMode,
        inputMethod
      );
      if (normalized) {
        pushTermToAiMemory(normalized.origin.term, historyQueueRef);
        if (typeof harvestSafe === 'function') {
          const harvestData = buildScrambleHarvestPayload(
            normalized,
            canonicalHarvestLevel,
            safeLang,
            dataMode,
            safeTopicStr
          );
          harvestSafe({
            rawLevel: safeLevelStr,
            safeLang,
            data: harvestData,
            isRescued: normalized._isRescued,
            isAiGenerated: normalized.isAiGenerated
          });
        }
        return normalized;
      }
    } catch (err) {
      console.warn('[ScrambleTaskFactory] PureMode Engine Fallback:', err);
      if (
        typeof window !== 'undefined' &&
        typeof window.logSystemEvent === 'function'
      ) {
        window.logSystemEvent('Lỗi API/Parse Lò đúc Scramble AI', err);
      }
    }
  }

  // 3. Nhánh rút từ Bộ thẻ cá nhân (Card Mode)
  if (!card) {
    if (deckRef.current.length === 0 && !isPureMode) {
      deckRef.current = buildInitialScrambleCardDeck(
        cardsRef.current,
        safeLang,
        dataMode,
        safeLevelStr
      );
    }

    card = deckRef.current.shift() || null;

    // Dịch nghĩa ngầm (JIT Enrich) — đúng 7 tham số & cập nhật bất biến toàn bộ cardsRef
    if (card && (!card.definition || String(card.definition).trim() === '')) {
      if (isAiMode && currentApiKey && typeof fillCardWithAi === 'function') {
        try {
          const existingData = {
            term: card.term,
            definition: card.definition || '',
            pronunciation: card.pronunciation || '',
            example: card.example || '',
            partOfSpeech: card.partOfSpeech || '',
            topic: card.topic || '',
            image: card.image || '',
            analysis: card.analysis || ''
          };
          const enriched = await runWithTimeout(
            fillCardWithAi(
              card.term,
              safeLang,
              currentApiKey,
              ['definition', 'pronunciation', 'grammar_type'],
              dataMode,
              [safeLevelStr],
              existingData
            ),
            aiTimeoutMs,
            'Scramble JIT fillCardWithAi'
          );
          if (enriched && typeof enriched === 'object') {
            const { _tokenUsage: tokenUsage, ...cleanEnriched } = enriched;
            /** @type {Record<string, any>} */
            const mergedCard = { ...card, ...cleanEnriched, is_enriched: true };
            card = mergedCard;

            if (tokenUsage) {
              safeAddTotalTokens(tokenUsage);
            }

            persistEnrichedCardImmutably(
              mergedCard,
              cleanEnriched,
              cardsRef,
              onUpdateCardsRef
            );
          }
        } catch {
          card = { ...card, definition: 'Không thể tải nghĩa (Lỗi AI)' };
        }
      } else {
        card = {
          ...card,
          definition: 'Bấm Giải thích để tra nghĩa bằng AI'
        };
      }
    }

    if (card?.term) {
      pushTermToAiMemory(card.term, historyQueueRef);
    }
  }

  // 4. Cứu hộ tĩnh song ngữ nếu vẫn chưa có thẻ
  if (!card) {
    return buildEmergencyScrambleFallback(
      safeLang,
      safeLevelStr,
      difficulty,
      inputMethod,
      dataMode
    );
  }

  // 5. Tách mảnh từ/chữ và trộn nhiễu cho phương thức Chạm thẻ ('tap')
  /** @type {string[]} */
  let parts = [];
  if (inputMethod === 'tap') {
    const wordLevel = isWordLevelSplit(card.term, safeLang, dataMode);
    const type = wordLevel ? 'sentence' : 'word';
    parts = splitTermIntoParts(card.term, safeLang, dataMode);

    if (difficulty === 'hard') {
      let targetCount = 2;
      const len = parts.length;
      if (len >= 5 && len <= 10) {
        targetCount = Math.floor(Math.random() * 2) + 4;
      } else if (len > 10) {
        targetCount = Math.floor(Math.random() * 3) + 5;
      }

      /** @type {any[]} */
      let noiseWords = [];
      if (
        isAiMode &&
        currentApiKey &&
        GameAlgoEngine?.ScrambleNoiseEngine?.ai_getNoise
      ) {
        try {
          // Đúng 7 tham số theo gameAiEngine.js Ver 1.1
          const aiResult = await runWithTimeout(
            GameAlgoEngine.ScrambleNoiseEngine.ai_getNoise(
              card.term,
              safeLang,
              type,
              currentApiKey,
              targetCount,
              safeLevelStr,
              safeTopicStr
            ),
            aiTimeoutMs,
            'Scramble ai_getNoise'
          );
          if (Array.isArray(aiResult) && aiResult.length > 0) {
            noiseWords = aiResult;
            isAiGenerated = true;
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err || '');
          console.warn(
            '[ScrambleTaskFactory] AI Scramble Distractor fallback:',
            errMsg
          );
        }
      }

      if (
        (!noiseWords || noiseWords.length === 0) &&
        GameAlgoEngine?.ScrambleNoiseEngine?.offline_getNoise
      ) {
        const cleanDeck = sanitizeScrambleDeck(cardsRef.current || []).filter(
          (c) => String(c.definition || '').trim() !== ''
        );
        const offNoise = GameAlgoEngine.ScrambleNoiseEngine.offline_getNoise(
          card.term,
          cleanDeck,
          safeLang,
          type,
          targetCount
        );
        if (Array.isArray(offNoise)) {
          noiseWords = offNoise;
        }
      }

      if (Array.isArray(noiseWords) && noiseWords.length > 0) {
        /** @type {string[]} */
        let finalNoiseWords = [];
        if (safeLang === 'zh' || type === 'word') {
          noiseWords.forEach((w) => {
            const cleanW = String(w ?? '').replace(/\s/g, '');
            if (cleanW) finalNoiseWords.push(...Array.from(cleanW));
          });
        } else {
          finalNoiseWords = noiseWords.map((w) => String(w ?? ''));
        }
        finalNoiseWords = cleanPartsArray(finalNoiseWords, safeLang);
        if (Utils && typeof Utils.shuffleArray === 'function') {
          finalNoiseWords = Utils.shuffleArray(finalNoiseWords);
        }
        parts.push(...finalNoiseWords.slice(0, targetCount));
      }
    }
  }

  return {
    origin: card,
    parts,
    isAiGenerated,
    _isRescued: Boolean(card._isRescued)
  };
};