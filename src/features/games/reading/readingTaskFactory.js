// ============================================================================
// FILE 72b/154: src/features/games/reading/readingTaskFactory.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Reading) — Đợt 4C-3 (Sóng 4 — Pure/Async)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:30 (GMT+7)
// NHIỆM VỤ: Nhà máy nạp đạn bất đồng bộ Tổ kén Đọc Hiểu (Reading Comprehension
//           — 0 React Hook, 0 DOM, 2/2 named exports, 0 export default thừa):
//           1. Cổng cứu hộ khẩn cấp 3 tầng song ngữ EN/ZH (`buildEmergencyReadingCocoon`):
//              `FallbackDataEngine.getGameReadyFallback` -> `ExamEngine.getEmergencyFallback`
//              -> Chốt chặn cứng EN/ZH nội bộ (cam kết 0% trả về `null`).
//           2. Đường ống nạp đạn Tổ kén bất đồng bộ (`fetchReadingCocoonTask`):
//              - Tầng 1: Đánh chặn 30% Túi Nháp (`pullRetryCardWithLock('reading', bag, lang)`)
//                kèm khử trùng `seenSignaturesRef` & `removeRetryBag` đủ 3 tham số.
//              - Tầng 2: Gọi `ExamEngine.hydrateQuestion(meta, activeApiKey, freshHistory)`
//                bọc `runWithTimeout` + ép kiểu `Record<string, any> | null`,
//                quét API Key 4 tầng (`resolveActiveApiKey`), chuẩn hóa Array Armor
//                (`normalizeLevelAndTopic(..., activeLang)` — Chốt #4), miễn nhiễm
//                StrictMode `_triggerZombieKiller`, cộng `_tokenUsage` (Chốt #2),
//                đồng bộ `pushTermToAiMemory` (Chốt #5) và thu hoạch đủ 12 cột
//                Excel chuẩn 2 tham số qua `harvestSafe` (Chốt #1).
//              - Tầng 3: Tự động cứu hộ qua `buildEmergencyReadingCocoon` khi rớt mạng
//                hoặc cạn API Key (0% crash, 0/0/0 Radar, 0 lỗi tsc, 0 Knip).
// ============================================================================

import {
  toCanonicalHarvestLevelKey,
  readAiCoreConfig,
  runWithTimeout,
  readFreshAiMemory,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { pullRetryCardWithLock } from '../../../services/db.js';
import { ExamEngine } from '../../../engines/exam/index.js';
import { FallbackDataEngine } from '../../../engines/fallbackData.js';
import {
  resolveActiveApiKey,
  normalizeLevelAndTopic
} from '../common/gameHelpers.js';
import {
  toSafeLang,
  safeAddTotalTokens,
  normalizeReadingCocoon,
  buildReadingHarvestPayload
} from './readingUtils.js';

/**
 * @typedef {import('./readingUtils.js').ReadingCocoon} ReadingCocoon
 *
 * @typedef {{
 *   passageData: ReadingCocoon,
 *   isRetry?: boolean
 * }} ReadingQueueTaskItem
 *
 * @typedef {{
 *   configRef?: { current: Record<string, any> } | null,
 *   apiKeyRef?: { current: string } | null,
 *   retryBagRef?: { current: Record<string, any> | null } | null,
 *   removeRetryRef?: { current: ((gameType: string, key: string, item?: any) => void) | undefined } | null,
 *   seenSignaturesRef?: { current: Set<string> } | null,
 *   historyRef?: { current: string[] } | null,
 *   isMountedRef?: { current: boolean } | null,
 *   coordinatorRef?: { current: any } | null,
 *   harvestSafe?: ((params: {
 *     rawLevel: any,
 *     safeLang?: 'en' | 'zh' | string,
 *     data: Record<string, any> | null,
 *     isRescued?: boolean,
 *     isAiGenerated?: boolean
 *   }) => boolean) | null
 * }} ReadingTaskFactoryContext
 */

/**
 * Kiểm tra cờ `_triggerZombieKiller` của `QueueEngine` (chống xung đột StrictMode double-mount).
 *
 * @returns {boolean}
 */
const isZombieKillerActive = () =>
  typeof globalThis !== 'undefined' &&
  Boolean(/** @type {any} */ (globalThis).__zombieKillerActive);

/**
 * Trì hoãn an toàn chuẩn `Promise<void>` (diệt TS2810).
 *
 * @param {number} ms
 * @returns {Promise<void>}
 */
const delayMsSafe = (ms) =>
  /** @type {Promise<void>} */ (
    new Promise((resolve) => {
      setTimeout(() => resolve(undefined), Math.max(0, Number(ms) || 0));
    })
  );

/**
 * Trích xuất tên lỗi an toàn chuẩn `checkJs`.
 *
 * @param {unknown} err
 * @returns {string}
 */
const getErrorName = (err) => {
  if (err instanceof Error) return err.name || '';
  if (err && typeof err === 'object' && 'name' in err) {
    return String(/** @type {{ name?: any }} */ (err).name || '');
  }
  return '';
};

/**
 * Trích xuất thông điệp lỗi an toàn chuẩn `checkJs`.
 *
 * @param {unknown} err
 * @returns {string}
 */
const getErrorMessage = (err) => {
  if (err instanceof Error) return err.message || '';
  if (err && typeof err === 'object' && 'message' in err) {
    return String(/** @type {{ message?: any }} */ (err).message || '');
  }
  return String(err || '');
};

/**
 * Chốt chặn cuối cùng: Tổ kén Đọc Hiểu song ngữ EN/ZH cứng nội bộ (0% trả về `null`).
 *
 * @param {'en' | 'zh'} safeLang
 * @returns {ReadingCocoon}
 */
const createHardEmergencyReadingCocoon = (safeLang) => {
  if (safeLang === 'zh') {
    return {
      title: '每日阅读习惯 (Dự phòng)',
      passage:
        '每天坚持阅读二十分钟，不仅能扩大词汇量，还能帮助你更自然地理解句子的结构。许多学习者喜欢在早上喝茶时读一篇短文，并把生词记在笔记本里。',
      questions: [
        {
          type: 'mcq',
          questionText: '根据短文，每天阅读二十分钟有什么好处？',
          options: [
            '扩大词汇量并更好地理解句子结构',
            '让你立刻通过所有考试',
            '完全不需要记忆任何生词',
            '可以代替每天的睡眠时间'
          ],
          correctAnswer: '扩大词汇量并更好地理解句子结构',
          explanation: 'Đoạn văn nêu rõ đọc 20 phút mỗi ngày giúp mở rộng vốn từ và hiểu cấu trúc câu tự nhiên hơn.'
        },
        {
          type: 'tfng',
          questionText: '许多学习者习惯在早上阅读短文并记录生词。',
          options: ['True', 'False', 'Not Given'],
          correctAnswer: 'True',
          explanation: 'Câu cuối khẳng định nhiều người học thích đọc bài ngắn vào buổi sáng và ghi từ mới vào sổ tay.'
        }
      ],
      isAiGenerated: false,
      _isRescued: true
    };
  }

  return {
    title: 'Daily Reading Habit (Fallback)',
    passage:
      'Reading for twenty minutes every day is one of the most effective ways to expand your vocabulary and improve sentence comprehension. Many learners enjoy reading a short passage in the morning and writing useful new words in a personal notebook.',
    questions: [
      {
        type: 'mcq',
        questionText: 'According to the passage, what is a key benefit of reading daily?',
        options: [
          'Expanding vocabulary and improving comprehension',
          'Replacing all listening practice completely',
          'Learning a language in a single weekend',
          'Avoiding the need to write any notes'
        ],
        correctAnswer: 'Expanding vocabulary and improving comprehension',
        explanation:
          'The first sentence states that reading 20 minutes daily expands vocabulary and improves sentence comprehension.'
      },
      {
        type: 'tfng',
        questionText: 'Many learners write useful new words in a personal notebook.',
        options: ['True', 'False', 'Not Given'],
        correctAnswer: 'True',
        explanation:
          'The second sentence directly confirms that many learners write useful new words in a personal notebook.'
      }
    ],
    isAiGenerated: false,
    _isRescued: true
  };
};

// ============================================================================
// 1. CỔNG CỨU HỘ KHẨN CẤP 3 TẦNG SONG NGỮ EN/ZH (0% NULL)
// ============================================================================

/**
 * Dựng Tổ kén dự phòng ngoại tuyến 0ms khi mất mạng hoặc cạn API Key.
 * Cam kết luôn trả về 1 `ReadingQueueTaskItem` hợp lệ (0% `null`).
 *
 * @param {ReadingTaskFactoryContext | Record<string, any> | null} [ctxOrCfg=null]
 * @returns {ReadingQueueTaskItem}
 */
export const buildEmergencyReadingCocoon = (ctxOrCfg = null) => {
  const safeInput = ctxOrCfg && typeof ctxOrCfg === 'object' ? ctxOrCfg : {};
  const activeCfg =
    safeInput.configRef && typeof safeInput.configRef.current === 'object'
      ? safeInput.configRef.current
      : safeInput;

  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(activeCfg?.safeLang || activeCfg?.lang);
  const defaultLevel = activeLang === 'zh' ? 'zh_level_4' : 'en_level_8';

  const { pickedLevel, safeLevelString } = normalizeLevelAndTopic(
    activeCfg?.level ?? activeCfg?.safeLevelString ?? defaultLevel,
    activeCfg?.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString || defaultLevel;

  // Tầng 1: FallbackDataEngine
  if (typeof FallbackDataEngine?.getGameReadyFallback === 'function') {
    try {
      /** @type {Record<string, any> | null} */
      const fbRaw = FallbackDataEngine.getGameReadyFallback(
        'reading',
        activeLang,
        activeLevelStr
      );
      const normalized = normalizeReadingCocoon(fbRaw, {
        isAiGenerated: false,
        _isRescued: true
      });
      if (normalized) {
        return { passageData: normalized };
      }
    } catch (err) {
      console.warn('[readingTaskFactory] FallbackDataEngine warning:', err);
    }
  }

  // Tầng 2: ExamEngine.getEmergencyFallback
  if (typeof ExamEngine?.getEmergencyFallback === 'function') {
    try {
      /** @type {Record<string, any> | null} */
      const emRaw = ExamEngine.getEmergencyFallback({
        type: 'reading',
        mode: 'minigame',
        lang: activeLang,
        level: activeLevelStr
      });
      const normalized = normalizeReadingCocoon(emRaw, {
        isAiGenerated: false,
        _isRescued: true
      });
      if (normalized) {
        return { passageData: normalized };
      }
    } catch (err) {
      console.warn('[readingTaskFactory] ExamEngine.getEmergencyFallback warning:', err);
    }
  }

  // Tầng 3: Chốt chặn cứng song ngữ EN/ZH nội bộ
  return {
    passageData: createHardEmergencyReadingCocoon(activeLang)
  };
};

// ============================================================================
// 2. ĐƯỜNG ỐNG NẠP ĐẠN TỔ KÉN BẤT ĐỒNG BỘ (`fetchReadingCocoonTask`)
// ============================================================================

/**
 * Tải & chế biến 1 Tổ kén Đọc Hiểu hoàn chỉnh cho `QueueEngine`.
 * Cam kết luôn trả về 1 `ReadingQueueTaskItem` hợp lệ (chỉ ném `AbortError` khi đã unmount).
 *
 * @param {ReadingTaskFactoryContext} ctx
 * @returns {Promise<ReadingQueueTaskItem>}
 */
export const fetchReadingCocoonTask = async (ctx) => {
  const activeCfg = ctx?.configRef?.current || {};
  /** @type {'en' | 'zh'} */
  const activeLang = toSafeLang(activeCfg.safeLang || activeCfg.lang);
  const defaultLevel = activeLang === 'zh' ? 'zh_level_4' : 'en_level_8';

  // Chuẩn hóa Multi-select Array Armor cho Level & Topic (Chốt #4)
  const { pickedLevel, pickedTopic, safeLevelString } = normalizeLevelAndTopic(
    activeCfg.level ?? activeCfg.safeLevelString ?? defaultLevel,
    activeCfg.topic,
    activeLang
  );
  const activeLevelStr = pickedLevel || safeLevelString || defaultLevel;
  const safeTopicStr = String(pickedTopic || '').trim() || 'general';
  const canonicalLevel = toCanonicalHarvestLevelKey(activeLevelStr, activeLang);

  const currentRetryBag = ctx?.retryBagRef?.current || null;
  const seenSignatures = ctx?.seenSignaturesRef?.current || null;

  // 1. Ưu tiên bốc từ Túi Nháp lỗi sai (xác suất 30%) theo đúng chữ ký db.js Ver 1.1
  if (
    typeof pullRetryCardWithLock === 'function' &&
    currentRetryBag &&
    Array.isArray(currentRetryBag.reading) &&
    currentRetryBag.reading.length > 0 &&
    Math.random() < 0.3
  ) {
    try {
      /** @type {Record<string, any> | null} */
      const retryItem = await Promise.resolve(
        pullRetryCardWithLock('reading', currentRetryBag, activeLang)
      );
      const normalizedRetry = normalizeReadingCocoon(retryItem);
      if (normalizedRetry) {
        const sig = normalizedRetry.passage.substring(0, 40).trim();
        if (sig && (!seenSignatures || !seenSignatures.has(sig))) {
          if (seenSignatures) {
            seenSignatures.add(sig);
          }
          const removeFn = ctx?.removeRetryRef?.current;
          if (typeof removeFn === 'function') {
            removeFn('reading', sig, retryItem);
          }
          return {
            passageData: normalizedRetry,
            isRetry: true
          };
        }
      }
    } catch (err) {
      console.warn('[readingTaskFactory] Pull retry bag warning:', err);
    }
  }

  // 2. Gọi ExamEngine đúc Tổ kén Đọc Hiểu mới (bọc runWithTimeout + miễn nhiễm ZombieKiller)
  if (typeof ExamEngine?.hydrateQuestion === 'function') {
    const { loadingTime } = readAiCoreConfig({ defaultLoadingTime: 22 });
    const dynamicTimeoutMs = Math.max(20000, Math.round(loadingTime * 1000) + 8000);

    const isStillMounted = () =>
      ctx?.isMountedRef ? Boolean(ctx.isMountedRef.current) : true;
    const isCoordinatorActive = () =>
      ctx?.coordinatorRef ? Boolean(ctx.coordinatorRef.current?.isActive) : true;

    const invokeHydrate = async () => {
      if (isZombieKillerActive()) {
        await delayMsSafe(1650);
        if (!isStillMounted()) {
          throw new DOMException('Unmounted while waiting for reset', 'AbortError');
        }
      }

      const activeApiKey = resolveActiveApiKey(ctx?.apiKeyRef?.current || '');
      if (!activeApiKey) {
        throw new Error('Missing API Key for Reading');
      }

      const freshHistory = readFreshAiMemory();
      const metadata = {
        id: `reading_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'reading',
        mode: 'minigame',
        lang: activeLang,
        level: activeLevelStr,
        topic: safeTopicStr
      };

      /** @type {Record<string, any> | null} */
      const hydratedResult = await runWithTimeout(
        ExamEngine.hydrateQuestion(metadata, activeApiKey, freshHistory),
        dynamicTimeoutMs,
        'Timeout tải Tổ kén Đọc Hiểu AI'
      );

      return hydratedResult;
    };

    try {
      /** @type {Record<string, any> | null} */
      let hydrated = null;
      try {
        hydrated = await invokeHydrate();
      } catch (firstErr) {
        // Tự cứu 1 nhịp nếu bị StrictMode _triggerZombieKiller cắt ngang khi component vẫn mở
        if (
          getErrorName(firstErr) === 'AbortError' &&
          isStillMounted() &&
          isCoordinatorActive()
        ) {
          await delayMsSafe(1650);
          if (isStillMounted() && isCoordinatorActive()) {
            hydrated = await invokeHydrate();
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }

      // Vá Chốt #2: Ghi nhận Token AI đã tiêu thụ an toàn (R05 = 0)
      if (hydrated?._tokenUsage?.totalTokenCount) {
        safeAddTotalTokens(hydrated._tokenUsage);
      }

      const normalized = normalizeReadingCocoon(hydrated);
      if (normalized) {
        // Vá Chốt #1: Thu hoạch Tổ kén chuẩn 2 tham số & đủ 12 cột Excel qua harvestSafe
        if (
          typeof ctx?.harvestSafe === 'function' &&
          normalized.isAiGenerated &&
          !normalized._isRescued
        ) {
          const harvestData = buildReadingHarvestPayload(normalized, {
            safeLang: activeLang,
            level: canonicalLevel,
            topic: safeTopicStr
          });
          if (harvestData) {
            ctx.harvestSafe({
              rawLevel: canonicalLevel,
              safeLang: activeLang,
              data: harvestData,
              isRescued: normalized._isRescued,
              isAiGenerated: normalized.isAiGenerated
            });
          }
        }

        const sig = normalized.passage.substring(0, 40).trim();
        if (sig && seenSignatures) {
          seenSignatures.add(sig);
        }

        // Vá Chốt #5: Đồng bộ Bộ nhớ Chống lặp 400 từ (AiMemoryManager)
        const memoryAnchor =
          normalized.title || normalized.passage.substring(0, 60).trim();
        if (memoryAnchor) {
          pushTermToAiMemory(memoryAnchor, ctx?.historyRef || null);
        }

        return { passageData: normalized };
      }
    } catch (err) {
      if (getErrorName(err) === 'AbortError' && !isStillMounted()) {
        throw err;
      }
      console.warn(
        '[readingTaskFactory] ExamEngine hydrate failed, falling back:',
        getErrorMessage(err)
      );
    }
  }

  // 3. Cứu hộ khẩn cấp 3 tầng song ngữ EN/ZH (0% null)
  return buildEmergencyReadingCocoon(ctx);
};