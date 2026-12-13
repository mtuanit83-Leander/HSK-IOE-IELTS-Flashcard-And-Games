// ============================================================================
// FILE 54b/144: src/features/games/match/matchTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Match) — Đợt 4C-2 (Sóng 4 — Pure/Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:16 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ cho trò chơi Nối Ô (Match Game —
//           0 React Hook, 0 DOM, 0 export default thừa, sạch Knip):
//           1. Dựng bộ thẻ hạt giống sạch `buildInitialMatchCardDeck` (tự bù
//              từ `FallbackDataEngine` & `HARD_MATCH_FALLBACK` khi `< 4` thẻ)
//              và cứu hộ song ngữ EN/ZH `buildHardFallbackMatchRound` (0% null).
//           2. Điều phối toàn bộ đường ống nạp đạn `fetchMatchRoundTask`:
//              - Tầng 1: Rút 30% Túi Nháp (`pullRetryCardWithLock('match', ...)`).
//              - Tầng 2: AI Pure (`ExamEngine.hydrateQuestion` bọc `runWithTimeout`
//                + đồng bộ `pushTermToAiMemory` + thu hoạch 12 cột `harvestSafe`).
//              - Tầng 3: Card Mode + JIT dịch thuật `callGeminiApi` bọc
//                `runWithTimeout` (cập nhật bất biến toàn bộ `cardsRef`).
//              - Tầng 4: Hard Mode tạo 2 thẻ bẫy vô nghiệm qua `ai_distort`
//                bọc `runWithTimeout` (Vá Phát hiện #11: diệt treo Batch Queue,
//                ưu tiên `res?._tokenUsage?.totalTokenCount || 150`) + fallback
//                `offline_distort` & nối chuỗi tường minh `+ '的'`/`+ 'x'` (Ver 1.1).
//           3. Ép kiểu tường minh `Record<string, any> | null` cho mọi nhánh
//              `runWithTimeout` & biến spread nhằm đạt 0 lỗi `tsc` / `checkJs`.
// ============================================================================

import { Utils } from '../../../utils/helpers.js';
import {
  toCanonicalHarvestLevelKey,
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { callGeminiApi } from '../../../services/geminiApi.js';
import { GameAlgoEngine } from '../../../engines/gameOfflineEngine.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import {
  normalizeLevelAndTopic,
  resolveActiveApiKey
} from '../common/gameHelpers.js';
import {
  HARD_MATCH_FALLBACK,
  nextMatchUid,
  toSafeLang,
  normalizeMatchKey,
  safeAddTotalTokens,
  shuffleNoAdjacentTraps,
  extractCleanOriginCard,
  buildMatchHarvestPayload,
  normalizeMatchRoundData
} from './matchUtils.js';

/**
 * @typedef {import('./matchUtils.js').MatchLeftItem} MatchLeftItem
 * @typedef {import('./matchUtils.js').MatchRightItem} MatchRightItem
 * @typedef {import('./matchUtils.js').MatchRoundData} MatchRoundData
 *
 * @typedef {{
 *   configRef: { current: Record<string, any> },
 *   cardsRef: { current: Array<Record<string, any>> },
 *   deckRef: { current: Array<Record<string, any>> },
 *   globalRetryBagRef: { current: Record<string, any> },
 *   langRef: { current: 'en' | 'zh' },
 *   apiKeyRef: { current: string },
 *   isMountedRef: { current: boolean },
 *   hasExitedRef: { current: boolean },
 *   onUpdateCardsRef: { current: ((cards: Array<Record<string, any>>) => void) | undefined },
 *   harvestSafe?: (params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean
 * }} MatchTaskFactoryContext
 */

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
 * Xáo trộn mảng bất biến an toàn (fallback nếu `Utils.shuffleArray` chưa sẵn sàng).
 *
 * @template T
 * @param {T[]} list
 * @returns {T[]}
 */
const safeShuffle = (list) => {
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
 * Đọc timeout AI động từ `fc_ai_config` (kẹp an toàn 12s..62s).
 *
 * @param {number} [extraMs=0]
 * @returns {number}
 */
const getMatchTimeoutMs = (extraMs = 0) => {
  const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
  return Math.min(65000, Math.max(12000, Math.round(loadingTime * 1000) + extraMs));
};

// ============================================================================
// 1. DỰNG BỘ THẺ HẠT GIỐNG SẠCH & CỨU HỘ SONG NGỮ BẤT TỬ (0% NULL)
// ============================================================================

/**
 * Dựng bộ bài hạt giống cho chế độ Thẻ cá nhân (`sourceMode === 'card'`).
 * Tự động bù đắp từ `FallbackDataEngine` và chốt chặn cứng EN/ZH nếu `< 4` thẻ.
 *
 * @param {Array<Record<string, any>>} rawCards
 * @param {Record<string, any>} cfg
 * @param {'en' | 'zh'} safeLang
 * @param {{ notifyOnLowDeck?: boolean, showToast?: (msg: string, type?: string) => void }} [opts={}]
 * @returns {Array<Record<string, any>>}
 */
export const buildInitialMatchCardDeck = (
  rawCards,
  cfg = {},
  safeLang = 'en',
  opts = {}
) => {
  const curLang = toSafeLang(safeLang);
  const { pickedLevel } = normalizeLevelAndTopic(cfg?.level, cfg?.topic, curLang);
  const fbMode = cfg?.dataMode === 'sentence' ? 'sentence' : 'vocab';

  /** @type {Array<Record<string, any>>} */
  const validCards = [];
  /** @type {Set<string>} */
  const existingKeys = new Set();

  if (Array.isArray(rawCards)) {
    for (let i = 0; i < rawCards.length; i += 1) {
      const c = rawCards[i];
      if (!c || typeof c !== 'object' || !c.term) continue;
      const key = normalizeMatchKey(c.term);
      if (key && !existingKeys.has(key)) {
        existingKeys.add(key);
        validCards.push(c);
      }
    }
  }

  if (validCards.length < 4) {
    if (opts.notifyOnLowDeck && typeof opts.showToast === 'function') {
      opts.showToast(
        'Bộ thẻ không đủ 4 thẻ hợp lệ. Kích hoạt dữ liệu dự phòng...',
        'warning'
      );
    }

    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getFallbackData === 'function'
    ) {
      try {
        const fbItems = FallbackDataEngine.getFallbackData(
          curLang,
          fbMode,
          pickedLevel,
          20
        );
        if (Array.isArray(fbItems)) {
          for (let i = 0; i < fbItems.length; i += 1) {
            const fb = fbItems[i];
            const fbKey = normalizeMatchKey(fb?.term);
            if (fb && fbKey && !existingKeys.has(fbKey)) {
              existingKeys.add(fbKey);
              validCards.push(fb);
            }
          }
        }
      } catch (err) {
        console.warn('[matchTaskFactory] FallbackDataEngine warning:', err);
      }
    }

    if (validCards.length < 4) {
      const hardList = HARD_MATCH_FALLBACK[curLang] || HARD_MATCH_FALLBACK.en;
      for (let i = 0; i < hardList.length; i += 1) {
        const item = hardList[i];
        const itemKey = normalizeMatchKey(item.term);
        if (itemKey && !existingKeys.has(itemKey)) {
          existingKeys.add(itemKey);
          validCards.push({ ...item });
        }
      }
    }
  }

  return safeShuffle(validCards);
};

/**
 * Xây dựng vòng chơi cứu hộ khẩn cấp song ngữ bất tử EN/ZH (cam kết 0% trả `null`).
 *
 * @param {Record<string, any>} cfg
 * @param {'en' | 'zh'} safeLang
 * @returns {MatchRoundData}
 */
export const buildHardFallbackMatchRound = (cfg = {}, safeLang = 'en') => {
  const curLang = toSafeLang(safeLang);
  const { pickedLevel } = normalizeLevelAndTopic(cfg?.level, cfg?.topic, curLang);
  const difficulty = cfg?.difficulty === 'hard' ? 'hard' : 'easy';
  const dataMode = cfg?.dataMode === 'sentence' ? 'sentence' : 'vocab';

  // Tầng 1: FallbackDataEngine.getGameReadyFallback('match', ...)
  try {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getGameReadyFallback === 'function'
    ) {
      const fbRaw = FallbackDataEngine.getGameReadyFallback(
        'match',
        curLang,
        pickedLevel,
        {
          difficulty,
          hardMode: difficulty === 'hard',
          dataMode
        }
      );
      const normalized = normalizeMatchRoundData(fbRaw, {
        fallbackIsAi: false,
        isRescued: true
      });
      if (normalized) return normalized;
    }
  } catch (err) {
    console.warn('[matchTaskFactory] getGameReadyFallback warning:', err);
  }

  // Tầng 2: Chốt chặn cứng song ngữ EN/ZH
  const hardList = HARD_MATCH_FALLBACK[curLang] || HARD_MATCH_FALLBACK.en;
  const targetCount = difficulty === 'hard' ? 4 : 5;
  const picked = safeShuffle(hardList).slice(0, targetCount);

  const normalizedHard = normalizeMatchRoundData(
    { pairs: picked, isAiGenerated: false, _isRescued: true },
    { fallbackIsAi: false, isRescued: true }
  );
  if (normalizedHard) return normalizedHard;

  // Chốt chặn tuyệt đối đảm bảo hợp đồng kiểu trả về không bao giờ null
  /** @type {MatchLeftItem[]} */
  const emergencyLeft = picked.map((c) => ({
    id: nextMatchUid('left'),
    term: String(c.term),
    definition: String(c.definition),
    isTrap: false,
    originalTerm: String(c.term),
    explanation: '',
    origin: { ...c }
  }));

  /** @type {MatchRightItem[]} */
  const emergencyRight = picked.map((c) => ({
    id: nextMatchUid('right'),
    term: String(c.term),
    isTrap: false,
    originalTerm: String(c.term),
    explanation: ''
  }));

  return {
    pairs: picked,
    leftItems: shuffleNoAdjacentTraps(emergencyLeft),
    rightItems: shuffleNoAdjacentTraps(emergencyRight),
    isAiGenerated: false,
    _isRescued: true
  };
};

// ============================================================================
// 2. ĐƯỜNG ỐNG NẠP ĐẠN BẤT ĐỒNG BỘ CHO BATCH QUEUE (`fetchMatchRoundTask`)
// ============================================================================

/**
 * Tải & chế biến 1 vòng chơi Nối Ô hoàn chỉnh (4 cặp + 2 bẫy ở Hard Mode hoặc 5 cặp ở Easy Mode).
 * Toàn bộ các lệnh gọi AI đều bọc `runWithTimeout` chống đóng băng `BatchQueueCoordinator`.
 *
 * @param {MatchTaskFactoryContext} ctx
 * @returns {Promise<MatchRoundData>}
 */
export const fetchMatchRoundTask = async (ctx) => {
  const cfg = ctx.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const curLang = toSafeLang(ctx.langRef?.current || cfg.lang);
  const currentDiff = cfg.difficulty === 'hard' ? 'hard' : 'easy';
  const currentSourceMode = cfg.sourceMode === 'ai_pure' ? 'ai_pure' : 'card';
  const currentDataMode = cfg.dataMode === 'sentence' ? 'sentence' : 'vocab';
  const currentApiKey = resolveActiveApiKey(ctx.apiKeyRef?.current || cfg.apiKey);
  const targetCount = currentDiff === 'hard' ? 4 : 5;

  // Chuẩn hóa Array Armor cho Level & Topic (Phát hiện #15)
  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    cfg.level,
    cfg.topic,
    curLang
  );
  const activeLevelStr = pickedLevel || safeLevelString;
  const canonicalLevel = toCanonicalHarvestLevelKey(activeLevelStr, curLang);
  const safeTopicStr = String(pickedTopic || '').trim();
  const dynamicTimeoutMs = getMatchTimeoutMs(0);

  // 1. Đánh chặn 30%: Bốc từ Túi Nháp nguyên tử ('match')
  /** @type {Array<Record<string, any>>} */
  const retryCards = [];
  try {
    if (
      typeof pullRetryCardWithLock === 'function' &&
      ctx.globalRetryBagRef?.current
    ) {
      const pulledCard = pullRetryCardWithLock(
        'match',
        ctx.globalRetryBagRef.current,
        curLang
      );
      if (pulledCard) {
        const cleanPulled = extractCleanOriginCard(pulledCard);
        if (cleanPulled) retryCards.push(cleanPulled);
      }
    }
  } catch (err) {
    console.warn('[matchTaskFactory] RetryBag pull warning:', err);
  }

  // 2. Nhánh AI Tự Sinh (AI Pure Mode — bọc runWithTimeout chống treo Batch Queue)
  if (
    currentSourceMode === 'ai_pure' &&
    currentApiKey &&
    ExamEngine &&
    typeof ExamEngine.hydrateQuestion === 'function'
  ) {
    try {
      const meta = {
        id: nextMatchUid('match_pure'),
        type: 'ioe_match',
        level: activeLevelStr,
        topic: safeTopicStr,
        dataMode: currentDataMode,
        difficulty: currentDiff,
        hardMode: currentDiff === 'hard',
        mode: 'minigame',
        lang: curLang
      };
      const freshHistory = readFreshAiMemory();

      /** @type {Record<string, any> | null} */
      const qData = await runWithTimeout(
        ExamEngine.hydrateQuestion(meta, currentApiKey, freshHistory),
        dynamicTimeoutMs,
        'AI Match Pure Timeout'
      );

      if (qData?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(qData._tokenUsage);
      }

      const normalized = normalizeMatchRoundData(qData, {
        fallbackIsAi: true,
        isRescued: Boolean(
          qData?._isRescued || qData?.isFallback || qData?.content?._isRescued
        )
      });

      if (normalized) {
        const termsToRemember = normalized.pairs
          .map((p) => p?.term)
          .filter(Boolean);
        if (termsToRemember.length > 0) {
          pushTermToAiMemory(termsToRemember);
        }

        // Thu hoạch 12 cột chuẩn qua cổng harvestSafe (2 tham số, chặn _isRescued)
        if (
          !normalized._isRescued &&
          normalized.isAiGenerated !== false &&
          typeof ctx.harvestSafe === 'function'
        ) {
          for (let i = 0; i < normalized.pairs.length; i += 1) {
            const pairCard = normalized.pairs[i];
            if (!pairCard || !pairCard.term) continue;
            ctx.harvestSafe({
              rawLevel: canonicalLevel,
              safeLang: curLang,
              data: buildMatchHarvestPayload(pairCard, {
                safeLang: curLang,
                safeLevelStr: canonicalLevel,
                safeTopicStr
              }),
              isRescued: normalized._isRescued,
              isAiGenerated: normalized.isAiGenerated
            });
          }
        }

        return normalized;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err || '');
      console.warn('[matchTaskFactory] PureMode Match fallback:', errMsg);
      emitSystemLog('Lỗi API/Parse Lò đúc Match AI', err);
    }
  }

  // 3. Nhánh Thẻ của tôi (Card Mode) hoặc Fallback khi AI Pure thất bại
  /** @type {Array<Record<string, any>>} */
  const pool = [...retryCards];
  /** @type {Set<string>} */
  const poolKeys = new Set(
    pool.map((r) => normalizeMatchKey(r?.term)).filter(Boolean)
  );
  let attempts = 0;
  const maxAttempts = Math.max(20, (ctx.cardsRef?.current?.length || 20) * 2);

  while (pool.length < targetCount && attempts < maxAttempts) {
    if (
      (!Array.isArray(ctx.deckRef.current) || ctx.deckRef.current.length === 0) &&
      currentSourceMode !== 'ai_pure'
    ) {
      ctx.deckRef.current = buildInitialMatchCardDeck(
        ctx.cardsRef?.current || [],
        cfg,
        curLang,
        { notifyOnLowDeck: false }
      );
    }

    if (!Array.isArray(ctx.deckRef.current) || ctx.deckRef.current.length === 0) {
      break;
    }

    /** @type {Record<string, any> | null} */
    let c = ctx.deckRef.current.shift() || null;
    attempts += 1;
    if (!c || !c.term) continue;

    // [JIT PROCESSING] Dịch thuật On-demand ngầm cho thẻ khuyết nghĩa (bọc runWithTimeout)
    if (!c.definition || !String(c.definition).trim()) {
      if (cfg.isAiMode && currentApiKey && typeof callGeminiApi === 'function') {
        try {
          const targetLangName = curLang === 'zh' ? 'Chinese' : 'English';
          const prompt =
            'Dịch từ/câu sau sang tiếng Việt ngắn gọn nhất (dưới 6 từ). KHÔNG giải thích. Từ/câu: "' +
            String(c.term) +
            '". Ngôn ngữ gốc: ' +
            targetLangName +
            '.';
          const schema = {
            type: 'OBJECT',
            properties: { definition: { type: 'STRING' } },
            required: ['definition']
          };
          const jitTimeoutMs = getMatchTimeoutMs(2000);

          /** @type {Record<string, any> | null} */
          const res = await runWithTimeout(
            callGeminiApi(prompt, schema, currentApiKey),
            jitTimeoutMs,
            'JIT Enrich Timeout'
          );

          const parsed =
            Utils && typeof Utils.parseAiJson === 'function'
              ? Utils.parseAiJson(res?.text)
              : null;

          if (parsed && parsed.definition) {
            const filledDef = String(parsed.definition).trim();
            /** @type {Record<string, any>} */
            const enrichedCard = { ...c, definition: filledDef };
            c = enrichedCard;

            if (res?._tokenUsage?.totalTokenCount) {
              safeAddTotalTokens(res._tokenUsage);
            }

            if (
              ctx.isMountedRef?.current &&
              !ctx.hasExitedRef?.current &&
              typeof ctx.onUpdateCardsRef?.current === 'function' &&
              Array.isArray(ctx.cardsRef?.current)
            ) {
              const targetKey = normalizeMatchKey(enrichedCard.term);
              let matched = false;
              const nextFullCards = ctx.cardsRef.current.map((existing) => {
                if (!existing || typeof existing !== 'object') return existing;
                const sameId =
                  enrichedCard.id !== undefined &&
                  existing.id !== undefined &&
                  existing.id === enrichedCard.id;
                const sameTerm =
                  targetKey !== '' &&
                  normalizeMatchKey(existing.term) === targetKey;
                if (!matched && (sameId || sameTerm)) {
                  matched = true;
                  return { ...existing, definition: filledDef };
                }
                return existing;
              });
              if (matched) {
                ctx.cardsRef.current = nextFullCards;
                ctx.onUpdateCardsRef.current(nextFullCards);
              }
            }
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err || '');
          console.warn('[matchTaskFactory JIT Enrich] Lỗi dịch ngầm:', c.term, errMsg);
        }
      }
    }

    const termKey = normalizeMatchKey(c.term);
    if (
      c.definition &&
      String(c.definition).trim() &&
      termKey &&
      !poolKeys.has(termKey)
    ) {
      poolKeys.add(termKey);
      pool.push(c);
    }
  }

  // Bù đắp bằng kho dự phòng nếu vẫn thiếu cặp
  if (pool.length < targetCount) {
    if (
      FallbackDataEngine &&
      typeof FallbackDataEngine.getFallbackData === 'function'
    ) {
      try {
        const fbItems = FallbackDataEngine.getFallbackData(
          curLang,
          currentDataMode,
          activeLevelStr,
          targetCount + 12
        );
        const shuffledFbs = safeShuffle(Array.isArray(fbItems) ? fbItems : []);
        for (let i = 0; i < shuffledFbs.length; i += 1) {
          if (pool.length >= targetCount) break;
          const fb = shuffledFbs[i];
          const fbKey = normalizeMatchKey(fb?.term);
          if (fbKey && fb?.definition && !poolKeys.has(fbKey)) {
            poolKeys.add(fbKey);
            pool.push(fb);
          }
        }
      } catch (err) {
        console.warn('[matchTaskFactory] Pool fallback warning:', err);
      }
    }

    const hardList = HARD_MATCH_FALLBACK[curLang] || HARD_MATCH_FALLBACK.en;
    for (let i = 0; i < hardList.length; i += 1) {
      if (pool.length >= targetCount) break;
      const item = hardList[i];
      const itemKey = normalizeMatchKey(item.term);
      if (itemKey && !poolKeys.has(itemKey)) {
        poolKeys.add(itemKey);
        pool.push({ ...item });
      }
    }
  }

  const realCards = pool.slice(0, targetCount);
  const realKeys = new Set(realCards.map((r) => normalizeMatchKey(r.term)));

  /**
   * @type {Array<{
   *   sourceCard: Record<string, any>,
   *   distortedTerm: string,
   *   definition: string,
   *   explanation: string,
   *   originalTerm: string,
   *   isAiGenerated: boolean
   * }>}
   */
  const trapEntries = [];
  let isAiGenerated = false;

  // 4. Tạo 2 thẻ bẫy vô nghiệm khi ở Chế độ Khó (Hard Mode — bọc runWithTimeout chống treo Batch Queue)
  if (currentDiff === 'hard') {
    const cleanDeckForTraps = (ctx.cardsRef?.current || []).filter(
      (c) =>
        c &&
        c.term &&
        String(c.term).trim() !== '' &&
        c.definition &&
        String(c.definition).trim() !== '' &&
        !realKeys.has(normalizeMatchKey(c.term))
    );
    /** @type {Array<Record<string, any>>} */
    const trapSources = safeShuffle(cleanDeckForTraps).slice(0, 2);

    if (
      trapSources.length < 2 &&
      FallbackDataEngine &&
      typeof FallbackDataEngine.getFallbackData === 'function'
    ) {
      try {
        const fbItems = FallbackDataEngine.getFallbackData(
          curLang,
          currentDataMode,
          activeLevelStr,
          15
        );
        const existingTrapKeys = new Set(
          trapSources.map((tr) => normalizeMatchKey(tr.term))
        );
        const shuffledFbTraps = safeShuffle(Array.isArray(fbItems) ? fbItems : []);
        for (let i = 0; i < shuffledFbTraps.length; i += 1) {
          if (trapSources.length >= 2) break;
          const fb = shuffledFbTraps[i];
          const fbKey = normalizeMatchKey(fb?.term);
          if (
            fbKey &&
            fb?.definition &&
            !realKeys.has(fbKey) &&
            !existingTrapKeys.has(fbKey)
          ) {
            existingTrapKeys.add(fbKey);
            trapSources.push(fb);
          }
        }
      } catch (err) {
        console.warn('[matchTaskFactory] Trap source fallback warning:', err);
      }
    }

    if (trapSources.length < 2) {
      const hardList = HARD_MATCH_FALLBACK[curLang] || HARD_MATCH_FALLBACK.en;
      const existingTrapKeys = new Set(
        trapSources.map((tr) => normalizeMatchKey(tr.term))
      );
      for (let i = 0; i < hardList.length; i += 1) {
        if (trapSources.length >= 2) break;
        const item = hardList[i];
        const itemKey = normalizeMatchKey(item.term);
        if (!realKeys.has(itemKey) && !existingTrapKeys.has(itemKey)) {
          existingTrapKeys.add(itemKey);
          trapSources.push({ ...item });
        }
      }
    }

    const distortionType = currentDataMode === 'sentence' ? 'sentence' : 'word';

    for (let i = 0; i < trapSources.length; i += 1) {
      const trapCard = trapSources[i];
      let distortedTerm = '';
      let explanation = '';

      if (
        cfg.isAiMode &&
        currentApiKey &&
        GameAlgoEngine?.DistortionEngine?.ai_distort
      ) {
        try {
          /** @type {Record<string, any> | null} */
          const res = await runWithTimeout(
            GameAlgoEngine.DistortionEngine.ai_distort(
              trapCard.term,
              curLang,
              distortionType,
              currentApiKey,
              activeLevelStr,
              safeTopicStr
            ),
            dynamicTimeoutMs,
            'AI Match Distortion Timeout'
          );

          const returnedDistortion =
            distortionType === 'word' ? res?.wrongWord : res?.wrongSentence;

          if (
            returnedDistortion &&
            normalizeMatchKey(returnedDistortion) !==
              normalizeMatchKey(trapCard.term)
          ) {
            distortedTerm = String(returnedDistortion).trim();
            explanation = String(res?.explanation || '').trim();
            isAiGenerated = true;
            safeAddTotalTokens(res?._tokenUsage?.totalTokenCount || 150);
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err || '');
          console.warn(
            '[matchTaskFactory] AI Distortion fallback to Offline:',
            errMsg
          );
          emitSystemLog('Lỗi API bóp méo bẫy Match', err);
        }
      }

      if (!distortedTerm && GameAlgoEngine?.DistortionEngine?.offline_distort) {
        /** @type {Record<string, any> | null} */
        const offRes = GameAlgoEngine.DistortionEngine.offline_distort(
          trapCard.term,
          curLang,
          distortionType
        );
        const candidate =
          distortionType === 'word'
            ? offRes?.wrongWord
            : offRes?.wrongSentence;
        if (
          candidate &&
          normalizeMatchKey(candidate) !== normalizeMatchKey(trapCard.term)
        ) {
          distortedTerm = String(candidate).trim();
        }
        explanation = String(offRes?.explanation || '').trim();
      }

      // Bảo toàn bản vá Ver 1.1: nối chuỗi tường minh chống mất ký tự `$`
      if (!distortedTerm) {
        const safeTrapTerm = String(trapCard.term || '').trim();
        distortedTerm = curLang === 'zh' ? safeTrapTerm + '的' : safeTrapTerm + 'x';
        explanation = 'Lỗi hình thái từ (Offline).';
      }

      trapEntries.push({
        sourceCard: trapCard,
        distortedTerm,
        definition: String(trapCard.definition || '').trim(),
        explanation,
        originalTerm: String(trapCard.term).trim(),
        isAiGenerated
      });
    }
  }

  // Dựng tách bạch cột Trái & cột Phải (chống đụng độ F3/F10, origin sạch không dính distortedTerm)
  /** @type {MatchLeftItem[]} */
  const realLeftItems = realCards.map((c) => ({
    id: nextMatchUid('left_real'),
    term: String(c.term).trim(),
    definition: String(c.definition || 'Không có định nghĩa').trim(),
    isTrap: false,
    originalTerm: String(c.term).trim(),
    explanation: String(c.analysis || c.explanation || '').trim(),
    origin: c
  }));

  /** @type {MatchLeftItem[]} */
  const trapLeftItems = trapEntries.map((tr) => ({
    id: nextMatchUid('left_trap'),
    term: tr.originalTerm,
    definition: tr.definition || 'Không có định nghĩa',
    isTrap: true,
    originalTerm: tr.originalTerm,
    explanation: tr.explanation,
    origin: {
      ...tr.sourceCard,
      term: tr.originalTerm,
      definition: tr.definition,
      explanation: tr.explanation
    }
  }));

  /** @type {MatchRightItem[]} */
  const realRightItems = realCards.map((c) => ({
    id: nextMatchUid('right_real'),
    term: String(c.term).trim(),
    isTrap: false,
    originalTerm: String(c.term).trim(),
    explanation: ''
  }));

  /** @type {MatchRightItem[]} */
  const trapRightItems = trapEntries.map((tr) => ({
    id: nextMatchUid('right_trap'),
    term: tr.distortedTerm,
    isTrap: true,
    originalTerm: tr.originalTerm,
    explanation: tr.explanation
  }));

  return {
    pairs: realCards,
    leftItems: shuffleNoAdjacentTraps([...realLeftItems, ...trapLeftItems]),
    rightItems: shuffleNoAdjacentTraps([...realRightItems, ...trapRightItems]),
    isAiGenerated,
    _isRescued: false
  };
};