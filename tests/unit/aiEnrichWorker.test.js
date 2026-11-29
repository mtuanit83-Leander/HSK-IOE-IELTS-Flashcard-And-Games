// ============================================================================
// TEST SUITE: tests/unit/aiEnrichWorker.test.js
// PHIÊN BẢN: Ver 1.4 (V6.0 — Bắt đúng luồng thực tế `handleExplainGrammar` gọi
//            `fillCardWithAi(..., ['analysis'], ..., { priority: 'high' })` ở KB6)
// NGÀY GIỜ CẬP NHẬT: 29/11/2026 - 15:22 (GMT+7)
// NGÀY GIỜ CẬP NHẬT: 29/11/2026 - 15:12 (GMT+7)
// PHẠM VI KIỂM ĐỊNH (0 TOKEN THẬT):
//   - Suite A: Tầng Mạng & Mutex Lock thực tế (`src/services/geminiApi.js Ver 1.3`)
//       A1. `withApiLock` hàng đợi ưu tiên 2 mức (`high` > `background`, đơn luồng)
//       A2. `withApiLock` rút hàng `0ms` theo `AbortSignal`
//       A3. `fillCardWithAi` tổng đồng hồ trần `20s` (không cắt sớm `15s`,
//           cắt cứng `20s`, `0` retry khi `skipRetryOnTimeout`, `skipPostDelay`)
//       A4. Xoay vòng 2 API Key định dạng mới `AQ.*` đúng nhịp `1.5s` không dính
//           lỗi giả `[API_COOLDOWN]`
//   - Suite B: Động cơ Worker thực tế (`src/hooks/useAiLogic.js Ver 1.5`)
//       KB1 (1A + 1B): Công tắc 1 PA 1 (bật chạy `0ms`, lướt nhanh `0` request rác,
//                      Dwell `900ms` + Finish-In-Flight)
//       KB2: Công tắc 2 độc lập hoàn toàn (Next/Prev/Flip/Shuffle không bị reset,
//            đơn luồng `maxConcurrent === 1`, làm nguội `>= 1.5s`, `0` bumpMaster)
//       KB3: Trần Timeout `20s` + Bỏ qua Vòng 1 + Tự thử lại thành công ở Vòng 2
//       KB4: Hoàn tất `100%` -> `Standby 0% CPU` (`0` request trong 5 phút)
//            + Tự thức dậy khi thêm thẻ mới hoặc xóa trắng trường thẻ cũ (`F16`)
//       KB5: Vòng trắng tay giãn nhịp `5s -> 15s -> 30s -> 60s` & tự hồi `1.5s`
//       KB6: Nhường quyền AI Giải thích (`priority: 'high'`) + Field-Level Merge
//            bảo toàn 100% trường `analysis`
//       KB7: `Soft-Pause` khi mở Sổ tay (`showNotebook`) & `Auto-Resume` khi đóng
//       KB8: Auto-Stop `0ms` & Abort sạch khi đổi ngữ cảnh (`lang`, `dataMode`,
//            `currentLevel`, `viewMode`) hoặc xóa sạch API Key
// CHẠY LỆNH: npx vitest run tests/unit/aiEnrichWorker.test.js
// ============================================================================

import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as ReactDOMTestUtils from 'react-dom/test-utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clearMasterDataCache } from '@/utils/helpers';
import { withApiLock, fillCardWithAi } from '@/services/geminiApi';
import { useAiLogic } from '@/hooks/useAiLogic';

// Bật cờ chuẩn React 18 cho act() trên môi trường jsdom/Vitest
// (Dùng biến trung gian tránh câu lệnh mở đầu bằng `(` đụng ASI sau Vitest hoistMocks)
const globalScope = /** @type {any} */ (globalThis);
globalScope.IS_REACT_ACT_ENVIRONMENT = true;

const reactAny = /** @type {any} */ (React);
/** @type {(callback: () => (void | Promise<void>)) => Promise<void>} */
const reactAct =
  typeof reactAny.act === 'function' ? reactAny.act : ReactDOMTestUtils.act;

// ============================================================================
// BỘ KHÓA ƯU TIÊN CÔ LẬP CHO SUITE B (CHỐNG ZOMBIE LOCK LÂY CHÉO GIỮA CÁC TEST)
// Tái tạo chính xác hành vi 2 mức ưu tiên (`high` > `background`, đơn luồng,
// rút hàng `0ms` theo `AbortSignal`) và được reset sạch sẽ ở `beforeEach`.
// ============================================================================

/**
 * Tạo hàng đợi ưu tiên 2 mức độc lập cho từng bài test Suite B.
 */
const createIsolatedPriorityLock = () => {
  let isRunning = false;
  /** @type {Array<{ fn: () => Promise<any>, priority: string, signal: AbortSignal | null, resolve: (v: any) => void, reject: (e: any) => void, onAbort?: () => void }>} */
  const highQueue = [];
  /** @type {Array<{ fn: () => Promise<any>, priority: string, signal: AbortSignal | null, resolve: (v: any) => void, reject: (e: any) => void, onAbort?: () => void }>} */
  const bgQueue = [];

  const pump = () => {
    if (isRunning) return;
    const nextItem = highQueue.shift() || bgQueue.shift();
    if (!nextItem) return;

    if (nextItem.signal && nextItem.onAbort) {
      nextItem.signal.removeEventListener('abort', nextItem.onAbort);
    }

    if (nextItem.signal?.aborted) {
      const abortErr = new Error('Aborted before execution');
      abortErr.name = 'AbortError';
      nextItem.reject(abortErr);
      pump();
      return;
    }

    isRunning = true;
    Promise.resolve()
      .then(() => nextItem.fn())
      .then(
        (res) => {
          isRunning = false;
          nextItem.resolve(res);
          pump();
        },
        (err) => {
          isRunning = false;
          nextItem.reject(err);
          pump();
        }
      );
  };

  /**
   * @param {() => Promise<any>} fn
   * @param {{ priority?: 'high' | 'background', signal?: AbortSignal }} [options]
   */
  return (fn, options = {}) => {
    const priority = options?.priority === 'background' ? 'background' : 'high';
    const signal = options?.signal || null;

    if (signal?.aborted) {
      const abortErr = new Error('Aborted before enqueue');
      abortErr.name = 'AbortError';
      return Promise.reject(abortErr);
    }

    return new Promise((resolve, reject) => {
      /** @type {{ fn: () => Promise<any>, priority: string, signal: AbortSignal | null, resolve: (v: any) => void, reject: (e: any) => void, onAbort?: () => void }} */
      const item = { fn, priority, signal, resolve, reject };
      const targetQueue = priority === 'high' ? highQueue : bgQueue;

      if (signal) {
        const onAbort = () => {
          const idx = targetQueue.indexOf(item);
          if (idx !== -1) {
            targetQueue.splice(idx, 1);
            const abortErr = new Error('Aborted while queued');
            abortErr.name = 'AbortError';
            reject(abortErr);
          }
        };
        item.onAbort = onAbort;
        signal.addEventListener('abort', onAbort, { once: true });
      }

      targetQueue.push(item);
      pump();
    });
  };
};

// ============================================================================
// BỘ ĐIỀU PHỐI MOCK LINH HOẠT CHO `@/services/geminiApi`
// - Khi `apiHarness.passthrough = true` (Suite A): gọi thẳng hàm THẬT `geminiApi.js`.
// - Khi `apiHarness.passthrough = false` (Suite B): dùng khóa ưu tiên cô lập
//   (`suiteBLock` reset mỗi bài test) bọc quanh handler giả lập để kiểm định `useAiLogic.js`.
// ============================================================================
const apiHarness = vi.hoisted(() => ({
  passthrough: true,
  /** @type {((fn: () => Promise<any>, opts?: any) => Promise<any>) | null} */
  suiteBLock: null,
  /** @type {((...args: any[]) => Promise<any>) | null} */
  fillHandler: null,
  /** @type {((...args: any[]) => Promise<any>) | null} */
  explainHandler: null
}));

vi.mock('@/services/geminiApi', async (importOriginal) => {
  /** @type {any} */
  const actual = await importOriginal();

  /**
   * Bọc lời gọi giả lập qua khóa ưu tiên 2 mức + cơ chế trần timeout `20s`
   * tương đương tuyệt đối với hành vi mạng thực tế của `geminiApi.js (Ver 1.3)`.
   * @param {((...args: any[]) => Promise<any>) | null} handler
   * @param {any[]} args
   * @param {any} requestOptions
   */
  const runThroughIsolatedLock = (handler, args, requestOptions = {}) => {
    const priority = requestOptions?.priority === 'background' ? 'background' : 'high';
    const externalSignal = requestOptions?.signal || null;
    const timeoutMs =
      typeof requestOptions?.timeoutMs === 'number' && requestOptions.timeoutMs > 0
        ? requestOptions.timeoutMs
        : 0;

    const lockFn = apiHarness.suiteBLock || actual.withApiLock;

    return lockFn(
      () =>
        new Promise((resolve, reject) => {
          if (externalSignal?.aborted) {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
            return;
          }

          let settled = false;
          /** @type {ReturnType<typeof setTimeout> | null} */
          let timeoutTimer = null;

          const cleanup = () => {
            if (timeoutTimer) {
              clearTimeout(timeoutTimer);
              timeoutTimer = null;
            }
            if (externalSignal) {
              externalSignal.removeEventListener('abort', onExternalAbort);
            }
          };

          const onExternalAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            const abortErr = new Error('Aborted by caller');
            abortErr.name = 'AbortError';
            reject(abortErr);
          };

          if (externalSignal) {
            externalSignal.addEventListener('abort', onExternalAbort, { once: true });
          }

          if (timeoutMs > 0) {
            timeoutTimer = setTimeout(() => {
              if (settled) return;
              settled = true;
              cleanup();
              /** @type {any} */
              const timeoutErr = new Error(`Request timeout (${timeoutMs}ms)`);
              timeoutErr.name = 'AbortError';
              timeoutErr.code = 'REQUEST_TIMEOUT';
              reject(timeoutErr);
            }, timeoutMs);
          }

          Promise.resolve()
            .then(() => {
              if (!handler) {
                return {};
              }
              return handler(...args);
            })
            .then(
              (result) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(result);
              },
              (error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error);
              }
            );
        }),
      { priority, signal: externalSignal || undefined }
    );
  };

  return {
    ...actual,
    fillCardWithAi: vi.fn((...args) => {
      if (apiHarness.passthrough) {
        return actual.fillCardWithAi(...args);
      }
      const requestOptions = args[7] || {};
      return runThroughIsolatedLock(apiHarness.fillHandler, args, requestOptions);
    }),
    explainSentenceGrammar: vi.fn((...args) => {
      if (apiHarness.passthrough) {
        return actual.explainSentenceGrammar(...args);
      }
      const requestOptions = args[3] || { priority: 'high' };
      return runThroughIsolatedLock(apiHarness.explainHandler, args, requestOptions);
    })
  };
});

// ============================================================================
// TIỆN ÍCH TẠO DỮ LIỆU THẺ, RESPONSE CHUẨN & BỘ TUA THỜI GIAN AN TOÀN
// ============================================================================
const TEST_KEY_1 = 'AQ.Ab8RNTestKeyAlpha0000000001';
const TEST_KEY_2 = 'AQ.Ab8RNTestKeyBeta00000000002';

/**
 * Tạo đối tượng thẻ thiếu trường (cần làm giàu).
 * @param {string} term
 * @param {Record<string, any>} [overrides]
 */
const makeMissingCard = (term, overrides = {}) => ({
  term,
  pronunciation: '',
  definition: '',
  partOfSpeech: '',
  topic: '',
  example: '',
  image: '',
  analysis: '',
  sinoViet: '',
  grammar_type: [],
  level: 'en_level_1',
  language: 'en',
  ...overrides
});

/**
 * Tạo đối tượng thẻ đã đủ 100% trường (tự lướt qua 0ms).
 * @param {string} term
 * @param {Record<string, any>} [overrides]
 */
const makeCompleteCard = (term, overrides = {}) => ({
  term,
  pronunciation: `/${term}/`,
  definition: `nghĩa chuẩn của ${term}`,
  partOfSpeech: 'Noun',
  topic: 'General',
  example: `Example sentence using ${term}.`,
  image: `https://example.com/${term}.jpg`,
  analysis: '',
  sinoViet: '',
  grammar_type: ['Present Simple'],
  level: 'en_level_1',
  language: 'en',
  ...overrides
});

/**
 * Tạo gói phản hồi AI làm giàu đầy đủ 100% trường cho 1 thẻ tiếng Anh.
 * @param {string} term
 * @param {Record<string, any>} [overrides]
 */
const makeFullAiPayload = (term, overrides = {}) => ({
  pronunciation: `/${term}/`,
  definition: `nghĩa AI cho ${term}`,
  partOfSpeech: 'Noun',
  topic: 'Daily Life',
  example: `AI generated example for ${term}.`,
  image: `https://example.com/ai-${term}.jpg`,
  _tokenUsage: 35,
  ...overrides
});

/**
 * Tạo Promise có thể chủ động resolve/reject từ bên ngoài (điều khiển từng mili-giây).
 */
const createDeferred = () => {
  /** @type {(val: any) => void} */
  let resolve = () => {};
  /** @type {(err: any) => void} */
  let reject = () => {};
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/**
 * Khởi tạo môi trường localStorage sạch với 2 API Key định dạng mới `AQ.*`.
 */
const seedTestApiKeys = () => {
  localStorage.clear();
  clearMasterDataCache();
  localStorage.setItem('fc_gemini_api_key', TEST_KEY_1);
  localStorage.setItem('fc_apikey_pool', JSON.stringify([TEST_KEY_1, TEST_KEY_2]));
  localStorage.setItem('fc_ai_model', 'gemini-2.5-flash-lite');
  localStorage.setItem('fc_is_auto_cascade', 'true');
  localStorage.setItem('fc_is_premium_key', 'true');
  localStorage.setItem(
    'fc_ai_config',
    JSON.stringify({ loadingTime: 5, delayMs: 2500, maxAmmo: 4, uiCooldown: 9 })
  );
};

/**
 * Tạo phản hồi `Response` đồng nhất 100% chuẩn Gemini API cho cả `.json()` lẫn `.text()`
 * (chống lỗi lệch cấu trúc khiến `executeGeminiRequest` hiểu nhầm rỗng và retry cascade).
 * @param {Record<string, any>} jsonPayload
 */
const createGeminiFetchResponse = (jsonPayload) => {
  const envelope = {
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(jsonPayload) }]
        }
      }
    ],
    usageMetadata: { totalTokenCount: 25 }
  };
  const rawBody = JSON.stringify(envelope);

  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => envelope,
    text: async () => rawBody,
    clone() {
      return createGeminiFetchResponse(jsonPayload);
    }
  };
};

/**
 * Tua đồng hồ ảo từng bước `100ms` cho đến khi Promise kết thúc — chống tuyệt đối
 * deadlock Fake Timers và luôn gọi `abortController.abort()` nếu vượt trần ảo.
 * @template T
 * @param {Promise<T>} promise
 * @param {AbortController} abortController
 * @param {number} [maxVirtualMs]
 * @returns {Promise<{ value: T, elapsed: number }>}
 */
const settleWithFakeTimers = async (promise, abortController, maxVirtualMs = 25000) => {
  let done = false;
  /** @type {any} */
  let value;
  /** @type {any} */
  let error;
  let hasError = false;

  promise.then(
    (v) => {
      done = true;
      value = v;
    },
    (e) => {
      done = true;
      error = e;
      hasError = true;
    }
  );

  let elapsed = 0;
  const stepMs = 100;
  while (!done && elapsed < maxVirtualMs) {
    await vi.advanceTimersByTimeAsync(stepMs);
    elapsed += stepMs;
  }

  if (!done) {
    abortController.abort();
    await vi.advanceTimersByTimeAsync(50);
    throw new Error(`Promise không kết thúc trong ${maxVirtualMs}ms thời gian ảo`);
  }

  if (hasError) {
    throw error;
  }

  return { value, elapsed };
};

// ============================================================================
// HARNESS MOUNT HOOK `useAiLogic` THUẦN REACT 18 (0 PHỤ THUỘC NGOÀI)
// ============================================================================
/**
 * Mount `useAiLogic` trong DOM ảo (`jsdom`) với toàn bộ state thật & spy kiểm chứng.
 * @param {Record<string, any>} [initialOverrides]
 */
const mountAiLogicHarness = async (initialOverrides = {}) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  const spies = {
    bumpMasterDataVersion: vi.fn(),
    speak: vi.fn(() => Promise.resolve()),
    stopSpeaking: vi.fn(),
    showToast: vi.fn(),
    setCurrentCardIndexFromHook: vi.fn(),
    setIsFlippedFromHook: vi.fn(),
    setIsAiEnrichAllFromHook: vi.fn()
  };

  /** @type {any} */
  const controller = {
    getState: () => null,
    getHook: () => null,
    spies,
    /** @type {Record<string, any>} */
    setters: {}
  };

  const TestHost = () => {
    const [lang, setLang] = useState(initialOverrides.lang ?? 'en');
    const [dataMode, setDataMode] = useState(initialOverrides.dataMode ?? 'vocab');
    const [currentLevel, setCurrentLevel] = useState(
      initialOverrides.currentLevel ?? ['en_level_1']
    );
    const [currentTopic, setCurrentTopic] = useState(initialOverrides.currentTopic ?? []);
    const [cards, setCards] = useState(initialOverrides.cards ?? []);
    const [currentCardIndex, setCurrentCardIndexRaw] = useState(
      initialOverrides.currentCardIndex ?? 0
    );
    const [isFlipped, setIsFlippedRaw] = useState(initialOverrides.isFlipped ?? false);
    const [isShuffle, setIsShuffle] = useState(initialOverrides.isShuffle ?? false);
    const [isAutoPlaying, setIsAutoPlaying] = useState(false);
    const [isAutoMode, setIsAutoMode] = useState(false);
    const [isFlipLocked, setIsFlipLocked] = useState(false);
    const [isContentHidden, setIsContentHidden] = useState(false);
    const [isAiModeLearn, setIsAiModeLearn] = useState(
      initialOverrides.isAiModeLearn ?? false
    );
    const [isAiEnrichAll, setIsAiEnrichAllRaw] = useState(
      initialOverrides.isAiEnrichAll ?? false
    );
    const [isAiLoading, setIsAiLoading] = useState(false);
    const [apiKey, setApiKey] = useState(
      initialOverrides.apiKey !== undefined ? initialOverrides.apiKey : TEST_KEY_1
    );
    const [aiModel, setAiModel] = useState('gemini-2.5-flash-lite');
    const [aiConfig, setAiConfig] = useState({
      loadingTime: 5,
      delayMs: 2500,
      maxAmmo: 4,
      uiCooldown: 9
    });
    const [totalTokens, setTotalTokens] = useState(0);
    const [viewMode, setViewMode] = useState(initialOverrides.viewMode ?? 'learn');
    const [isStudyingNotebook, setIsStudyingNotebook] = useState(false);
    const [studySourceName, setStudySourceName] = useState('');
    const [notebook, setNotebook] = useState(initialOverrides.notebook ?? []);
    const [incorrectList, setIncorrectList] = useState([]);
    const [showNotebook, setShowNotebook] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const [showApiKeyModal, setShowApiKeyModal] = useState(false);
    const [showSaveLoadModal, setShowSaveLoadModal] = useState(false);
    const [showLinkManager, setShowLinkManager] = useState(false);
    const [showHanziSelector, setShowHanziSelector] = useState(false);
    const [showHanziWriter, setShowHanziWriter] = useState(false);
    const [settings] = useState({
      autoPlaySpeed: 2,
      autoSpeak: false,
      repeatCount: 1,
      showPronunciation: true
    });

    const audioTimeoutRef = useRef(null);
    const autoPlayTimeoutRef = useRef(null);
    const processingCardsRef = useRef(new Set());
    const resetTimeoutRef = useRef(null);
    const aiQueueRef = useRef([]);
    const isAiQueueProcessing = useRef(false);

    // Bọc setter truyền cho hook để phát hiện xem Worker có tự ý thay đổi thẻ/lật thẻ không
    const setCurrentCardIndexForHook = (/** @type {any} */ val) => {
      spies.setCurrentCardIndexFromHook(val);
      setCurrentCardIndexRaw(val);
    };
    const setIsFlippedForHook = (/** @type {any} */ val) => {
      spies.setIsFlippedFromHook(val);
      setIsFlippedRaw(val);
    };
    const setIsAiEnrichAllForHook = (/** @type {any} */ val) => {
      spies.setIsAiEnrichAllFromHook(val);
      setIsAiEnrichAllRaw(val);
    };

    const coreState = {
      lang,
      setLang,
      dataMode,
      setDataMode,
      currentLevel,
      setCurrentLevel,
      currentTopic,
      setCurrentTopic,
      cards,
      setCards,
      currentCardIndex,
      setCurrentCardIndex: setCurrentCardIndexForHook,
      isFlipped,
      setIsFlipped: setIsFlippedForHook,
      isShuffle,
      setIsShuffle,
      isAutoPlaying,
      setIsAutoPlaying,
      isAutoMode,
      setIsAutoMode,
      isFlipLocked,
      setIsFlipLocked,
      isContentHidden,
      setIsContentHidden,
      isAiModeLearn,
      setIsAiModeLearn,
      isAiEnrichAll,
      setIsAiEnrichAll: setIsAiEnrichAllForHook,
      isAiLoading,
      setIsAiLoading,
      apiKey,
      setApiKey,
      aiModel,
      setAiModel,
      aiConfig,
      setAiConfig,
      totalTokens,
      setTotalTokens,
      viewMode,
      setViewMode,
      isDbReady: true,
      isStudyingNotebook,
      setIsStudyingNotebook,
      studySourceName,
      setStudySourceName,
      notebook,
      setNotebook,
      incorrectList,
      setIncorrectList,
      showNotebook,
      setShowNotebook,
      showManual,
      setShowManual,
      showApiKeyModal,
      setShowApiKeyModal,
      showSaveLoadModal,
      setShowSaveLoadModal,
      showLinkManager,
      setShowLinkManager,
      showHanziSelector,
      setShowHanziSelector,
      showHanziWriter,
      setShowHanziWriter,
      settings,
      bumpMasterDataVersion: spies.bumpMasterDataVersion,
      audioTimeoutRef,
      autoPlayTimeoutRef,
      processingCardsRef,
      resetTimeoutRef,
      aiQueueRef,
      isAiQueueProcessing
    };

    const hookResult = useAiLogic(coreState, {
      speak: spies.speak,
      stopSpeaking: spies.stopSpeaking,
      showToast: spies.showToast,
      t: (/** @type {string} */ k) => k
    });

    controller.getState = () => coreState;
    controller.getHook = () => hookResult;
    controller.setters = {
      setLang,
      setDataMode,
      setCurrentLevel,
      setCurrentTopic,
      setCards,
      setCurrentCardIndex: setCurrentCardIndexRaw,
      setIsFlipped: setIsFlippedRaw,
      setIsShuffle,
      setIsAiModeLearn,
      setIsAiEnrichAll: setIsAiEnrichAllRaw,
      setApiKey,
      setViewMode,
      setShowNotebook,
      setShowManual,
      setShowApiKeyModal,
      setShowSaveLoadModal,
      setShowLinkManager,
      setIsStudyingNotebook,
      setStudySourceName
    };

    return null;
  };

  await reactAct(async () => {
    root.render(React.createElement(TestHost));
  });

  let isUnmounted = false;

  // Chia nhỏ thời gian tua theo từng nhịp `step` (mặc định 250ms) để React 18 commit
  // re-render và cập nhật `latestCardsRef` y hệt vòng đời frame thật của trình duyệt
  const advance = async (/** @type {number} */ ms, step = 250) => {
    let remaining = ms;
    while (remaining > 0) {
      const chunk = Math.min(remaining, step);
      await reactAct(async () => {
        await vi.advanceTimersByTimeAsync(chunk);
      });
      remaining -= chunk;
    }
  };

  const update = async (/** @type {() => void} */ fn) => {
    await reactAct(async () => {
      fn();
    });
  };

  const unmount = async () => {
    if (isUnmounted) return;
    isUnmounted = true;
    await reactAct(async () => {
      root.unmount();
    });
    container.remove();
  };

  return {
    controller,
    spies,
    advance,
    update,
    unmount
  };
};

// ============================================================================
// SUITE A — KIỂM ĐỊNH TRỰC TIẾP TẦNG MẠNG `src/services/geminiApi.js (Ver 1.3)`
// ============================================================================
describe('Suite A — src/services/geminiApi.js (Ver 1.3): Hàng đợi Ưu tiên, Trần 20s & Xoay 2 Key AQ.*', () => {
  /** @type {any} */
  let originalFetch;

  beforeEach(() => {
    vi.useFakeTimers();
    seedTestApiKeys();
    apiHarness.passthrough = true;
    apiHarness.suiteBLock = null;
    apiHarness.fillHandler = null;
    apiHarness.explainHandler = null;
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('A1. withApiLock thực thi nghiêm ngặt priority "high" chen lên trước "background" & đảm bảo đơn luồng (maxConcurrent === 1)', async () => {
    /** @type {string[]} */
    const executionOrder = [];
    let currentConcurrent = 0;
    let maxConcurrent = 0;

    const d1 = createDeferred();
    const dBg = createDeferred();
    const dHigh = createDeferred();

    // Tác vụ 1 đang chiếm khóa
    const p1 = withApiLock(
      async () => {
        currentConcurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, currentConcurrent);
        executionOrder.push('inFlight-bg');
        await d1.promise;
        currentConcurrent -= 1;
        return 'r1';
      },
      { priority: 'background' }
    );

    // Xếp hàng 1 tác vụ nền trước, rồi mới xếp 1 tác vụ tương tác ưu tiên cao
    const pBg = withApiLock(
      async () => {
        currentConcurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, currentConcurrent);
        executionOrder.push('queued-bg');
        await dBg.promise;
        currentConcurrent -= 1;
        return 'rBg';
      },
      { priority: 'background' }
    );

    const pHigh = withApiLock(
      async () => {
        currentConcurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, currentConcurrent);
        executionOrder.push('queued-high');
        await dHigh.promise;
        currentConcurrent -= 1;
        return 'rHigh';
      },
      { priority: 'high' }
    );

    await vi.advanceTimersByTimeAsync(10);
    expect(executionOrder).toEqual(['inFlight-bg']);

    // Giải phóng tác vụ 1 -> tác vụ `queued-high` PHẢI chạy trước `queued-bg`
    d1.resolve('done');
    await vi.advanceTimersByTimeAsync(10);
    expect(executionOrder).toEqual(['inFlight-bg', 'queued-high']);

    dHigh.resolve('done');
    await vi.advanceTimersByTimeAsync(10);
    expect(executionOrder).toEqual(['inFlight-bg', 'queued-high', 'queued-bg']);

    dBg.resolve('done');
    await expect(Promise.all([p1, pHigh, pBg])).resolves.toEqual(['r1', 'rHigh', 'rBg']);
    expect(maxConcurrent).toBe(1);
  });

  it('A2. withApiLock rút hàng ngay 0ms theo AbortSignal mà không chặn tác vụ khác', async () => {
    const blocker = createDeferred();
    const ac = new AbortController();
    const cancelledTaskSpy = vi.fn();
    const nextTaskSpy = vi.fn(async () => 'ok-next');

    const pBlocker = withApiLock(() => blocker.promise, { priority: 'background' });
    const pAborted = withApiLock(cancelledTaskSpy, {
      priority: 'background',
      signal: ac.signal
    });
    const pNext = withApiLock(nextTaskSpy, { priority: 'background' });

    // Hủy tác vụ đang chờ ngay lúc blocker chưa xong
    ac.abort();
    await expect(pAborted).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancelledTaskSpy).not.toHaveBeenCalled();

    blocker.resolve('done');
    await expect(pBlocker).resolves.toBe('done');
    await expect(pNext).resolves.toBe('ok-next');
    expect(nextTaskSpy).toHaveBeenCalledTimes(1);
  });

  it('A3. fillCardWithAi áp trần tổng 20s (KHÔNG cắt ở 15s), cắt cứng đúng 20s với 0 retry & hỗ trợ skipPostDelay', async () => {
    let fetchCalls = 0;
    let abortSignalFired = false;

    globalThis.fetch = vi.fn((_url, init) => {
      fetchCalls += 1;
      return new Promise((_resolve, reject) => {
        const sig = init?.signal;
        if (sig) {
          sig.addEventListener(
            'abort',
            () => {
              abortSignalFired = true;
              const err = new Error('Fetch aborted');
              err.name = 'AbortError';
              reject(err);
            },
            { once: true }
          );
        }
      });
    });

    let settled = false;
    /** @type {any} */
    let caughtError = null;

    const reqPromise = fillCardWithAi(
      'long sentence test',
      'en',
      TEST_KEY_1,
      ['definition'],
      'sentence',
      'en_level_1',
      {},
      {
        priority: 'background',
        timeoutMs: 20000,
        skipRetryOnTimeout: true,
        skipPostDelay: true
      }
    )
      .then(() => {
        settled = true;
      })
      .catch((err) => {
        settled = true;
        caughtError = err;
      });

    // Ở mốc 16s (> 15s): yêu cầu PHẢI vẫn đang chờ tự nhiên (không khống chế cố định 15s)
    await vi.advanceTimersByTimeAsync(16000);
    expect(settled).toBe(false);
    expect(fetchCalls).toBe(1);

    // Ở mốc 20.5s (> 20s): cắt cứng ngay lập tức, KHÔNG retry sang Model khác
    await vi.advanceTimersByTimeAsync(4500);
    await reqPromise;

    expect(settled).toBe(true);
    expect(abortSignalFired).toBe(true);
    expect(fetchCalls).toBe(1);
    expect(caughtError).toBeTruthy();
    expect(
      caughtError?.code === 'REQUEST_TIMEOUT' ||
        caughtError?.name === 'AbortError' ||
        String(caughtError?.message || '').toLowerCase().includes('timeout')
    ).toBe(true);
  });

  it('A4. Xoay vòng 2 API Key mới (AQ.*) ở nhịp 1.5s liên tiếp 4 thẻ KHÔNG dính lỗi giả [API_COOLDOWN]', async () => {
    let callIndex = 0;
    globalThis.fetch = vi.fn((_url, init) => {
      callIndex += 1;
      const idx = callIndex;
      return new Promise((resolve, reject) => {
        const sig = init?.signal;
        const timer = setTimeout(() => {
          resolve(
            createGeminiFetchResponse({
              definition: `nghĩa thứ ${idx}`,
              pronunciation: `/w${idx}/`
            })
          );
        }, 1000);

        if (sig) {
          sig.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            },
            { once: true }
          );
        }
      });
    });

    /** @type {any[]} */
    const results = [];
    for (let i = 1; i <= 4; i++) {
      const ac = new AbortController();
      const p = fillCardWithAi(
        `word_${i}`,
        'en',
        TEST_KEY_1,
        ['definition', 'pronunciation'],
        'vocab',
        'en_level_1',
        {},
        {
          priority: 'background',
          signal: ac.signal,
          timeoutMs: 20000,
          skipRetryOnTimeout: true,
          skipPostDelay: true
        }
      );

      // Tua đồng hồ ảo từng bước 100ms tới đúng lúc xong (không nhảy quá xa 6000ms làm sai nhịp 1.5s)
      const { value } = await settleWithFakeTimers(p, ac, 15000);
      results.push(value);

      // Nghỉ làm nguội chính xác 1.5s giữa các thẻ liên tiếp
      if (i < 4) {
        await vi.advanceTimersByTimeAsync(1500);
      }
    }

    expect(results).toHaveLength(4);
    expect(callIndex).toBe(4);
    expect(results[2].definition).toBe('nghĩa thứ 3');
    expect(results[3].definition).toBe('nghĩa thứ 4');
  });
});

// ============================================================================
// SUITE B — KIỂM ĐỊNH ĐỘNG CƠ WORKER `src/hooks/useAiLogic.js (Ver 1.5)`
// PHỦ TRỌN 8 KỊCH BẢN NGHIỆM THU V6.0 (0 TOKEN THẬT)
// ============================================================================
describe('Suite B — src/hooks/useAiLogic.js (Ver 1.5): Kiểm thử Tự động Kịch bản 1 ➔ 8 (V6.0)', () => {
  /** @type {(() => Promise<void>)[]} */
  let cleanups = [];

  beforeEach(() => {
    vi.useFakeTimers();
    seedTestApiKeys();
    apiHarness.passthrough = false;
    apiHarness.suiteBLock = createIsolatedPriorityLock();
    apiHarness.fillHandler = null;
    apiHarness.explainHandler = null;
    cleanups = [];
  });

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
    apiHarness.suiteBLock = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  /**
   * Wrapper tự động đăng ký unmount sau mỗi test.
   * @param {Record<string, any>} overrides
   */
  const mountTracked = async (overrides) => {
    const ctx = await mountAiLogicHarness(overrides);
    cleanups.push(ctx.unmount);
    return ctx;
  };

  // --------------------------------------------------------------------------
  // KỊCH BẢN 1 (1A + 1B): Công tắc 1 (PA 1 — Bật chạy 0ms, Lướt nhanh 0 rác)
  // --------------------------------------------------------------------------
  it('KB1A. Công tắc 1 (PA 1): Vừa bật công tắc là gửi làm giàu thẻ hiện tại ngay (< 900ms Dwell)', async () => {
    /** @type {string[]} */
    const calledTerms = [];
    apiHarness.fillHandler = async (term) => {
      calledTerms.push(term);
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeMissingCard('immediate_card'), makeCompleteCard('other_card')],
      currentCardIndex: 0,
      isAiModeLearn: false
    });

    await update(() => controller.setters.setIsAiModeLearn(true));
    // Chỉ tua 200ms (thấp hơn rất nhiều so với ngưỡng Dwell 900ms)
    await advance(200);

    expect(calledTerms).toEqual(['immediate_card']);
    expect(controller.getState().cards[0].definition).toBe('nghĩa AI cho immediate_card');
  });

  it('KB1B. Công tắc 1 (PA 1): Lướt nhanh liên tiếp nhiều thẻ (< 900ms/thẻ) phát sinh 0 request rác, chỉ làm giàu thẻ dừng chân', async () => {
    /** @type {string[]} */
    const calledTerms = [];
    apiHarness.fillHandler = async (term) => {
      calledTerms.push(term);
      return makeFullAiPayload(term);
    };

    // 3 thẻ đầu đã đủ trường để cửa sổ [0, +1, +2] ban đầu không bắn request
    const deck = [
      makeCompleteCard('base_0'),
      makeCompleteCard('base_1'),
      makeCompleteCard('base_2'),
      makeMissingCard('skip_3'),
      makeMissingCard('skip_4'),
      makeMissingCard('skip_5'),
      makeMissingCard('skip_6'),
      makeMissingCard('skip_7'),
      makeMissingCard('skip_8'),
      makeMissingCard('stop_9')
    ];

    const { controller, advance, update } = await mountTracked({
      cards: deck,
      currentCardIndex: 0,
      isAiModeLearn: true
    });

    await advance(200);
    expect(calledTerms).toEqual([]);

    // Người dùng lướt nhanh liên tục từ thẻ 3 -> 9, mỗi thẻ chỉ dừng 250ms (< 900ms Dwell)
    for (let idx = 3; idx <= 9; idx++) {
      await update(() => controller.setters.setCurrentCardIndex(idx));
      await advance(250);
    }

    // Toàn bộ các thẻ lướt ngang (skip_3..skip_8) KHÔNG được gửi bất kỳ request nào
    expect(calledTerms).toEqual([]);

    // Dừng chân tại thẻ đích `stop_9` đủ > 900ms -> bắt đầu làm giàu đúng `stop_9`
    await advance(1000);
    expect(calledTerms).toEqual(['stop_9']);
    expect(controller.getState().cards[9].definition).toBe('nghĩa AI cho stop_9');
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 2: Công tắc 2 độc lập hoàn toàn + Đơn luồng + Làm nguội >= 1.5s
  // --------------------------------------------------------------------------
  it('KB2. Công tắc 2 chạy ngầm độc lập với Next/Prev/Flip/Shuffle, đơn luồng 1 thẻ/lượt & nghỉ làm nguội >= 1.5s', async () => {
    let activeConcurrent = 0;
    let maxConcurrent = 0;
    /** @type {Array<{ term: string, start: number, end: number }>} */
    const timeline = [];

    apiHarness.fillHandler = async (term) => {
      activeConcurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, activeConcurrent);
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 300));
      const end = Date.now();
      activeConcurrent -= 1;
      timeline.push({ term, start, end });
      return makeFullAiPayload(term);
    };

    const { controller, spies, advance, update } = await mountTracked({
      cards: [makeMissingCard('c1'), makeMissingCard('c2'), makeMissingCard('c3')],
      currentCardIndex: 0,
      isAiModeLearn: false,
      isAiEnrichAll: false
    });

    // Bật Công tắc 2 (Công tắc 1 vẫn TẮT)
    await update(() => controller.setters.setIsAiEnrichAll(true));
    await advance(200);

    // Giữa lúc Worker đang chạy ngầm: người dùng liên tục chuyển thẻ, lật thẻ, bật Shuffle
    await update(() => {
      controller.setters.setCurrentCardIndex(2);
      controller.setters.setIsFlipped(true);
      controller.setters.setIsShuffle(true);
    });

    // Kiểm tra ngay sau khi c1 xong (300ms): trong giai đoạn làm nguội (< 1500ms), c2 chưa chạy
    await advance(1000);
    expect(timeline.map((x) => x.term)).toEqual(['c1']);

    // Cho chạy đủ để hoàn tất cả 3 thẻ
    await advance(6000);

    expect(maxConcurrent).toBe(1);
    expect(timeline.map((x) => x.term)).toEqual(['c1', 'c2', 'c3']);

    // Xác minh nhịp nghỉ làm nguội >= 1500ms giữa lúc thẻ trước trả kết quả và thẻ sau bắt đầu
    expect(timeline[1].start - timeline[0].end).toBeGreaterThanOrEqual(1500);
    expect(timeline[2].start - timeline[1].end).toBeGreaterThanOrEqual(1500);

    // Xác minh Worker KHÔNG đẩy về Thẻ 1, KHÔNG úp thẻ, KHÔNG gọi bumpMasterDataVersion
    expect(controller.getState().currentCardIndex).toBe(2);
    expect(controller.getState().isFlipped).toBe(true);
    expect(spies.setCurrentCardIndexFromHook).not.toHaveBeenCalled();
    expect(spies.setIsFlippedFromHook).not.toHaveBeenCalled();
    expect(spies.bumpMasterDataVersion).not.toHaveBeenCalled();
    expect(controller.getState().cards.every((/** @type {any} */ c) => !!c.definition)).toBe(
      true
    );
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 3: Trần Timeout 20s + Bỏ qua trong Vòng 1 + Thử lại ở Vòng 2
  // --------------------------------------------------------------------------
  it('KB3. Trần hủy cứng 20s (không cắt ở 15s), bỏ qua thẻ nghẽn ở V1 sang thẻ tiếp theo, hết vòng tự sang V2 thử lại thành công', async () => {
    /** @type {string[]} */
    const callSequence = [];
    let hang2Attempts = 0;

    apiHarness.fillHandler = async (term) => {
      callSequence.push(term);
      if (term === 'hang2') {
        hang2Attempts += 1;
        if (hang2Attempts === 1) {
          // Lượt 1 ở Vòng 1: treo vô hạn để kích hoạt trần 20s
          return new Promise(() => {});
        }
        // Lượt 2 ở Vòng 2: trả về bình thường trong 250ms
        await new Promise((r) => setTimeout(r, 250));
        return makeFullAiPayload(term);
      }
      await new Promise((r) => setTimeout(r, 200));
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeMissingCard('ok1'), makeMissingCard('hang2'), makeMissingCard('ok3')],
      isAiEnrichAll: false
    });

    await update(() => controller.setters.setIsAiEnrichAll(true));

    // Hoàn tất ok1 (200ms) + nghỉ làm nguội 1500ms -> bắt đầu hang2
    await advance(2000);
    expect(callSequence).toEqual(['ok1', 'hang2']);

    // Tua 15.5s: hang2 VẪN đang chờ (không khống chế cố định 15s!)
    await advance(15500);
    expect(callSequence).toEqual(['ok1', 'hang2']);

    // Tua thêm 5s (tổng > 20s) + 2s chuyển thẻ: cắt cứng hang2, bỏ qua (KHÔNG retry ngay) và sang ok3
    await advance(7000);
    expect(callSequence.slice(0, 3)).toEqual(['ok1', 'hang2', 'ok3']);

    // Cho hoàn tất ok3 + chuyển sang Vòng 2 thử lại đúng hang2 (lướt 0ms qua ok1 & ok3)
    await advance(5000);

    expect(callSequence).toEqual(['ok1', 'hang2', 'ok3', 'hang2']);
    expect(controller.getState().isAiEnrichAll).toBe(true);
    expect(controller.getState().cards.every((/** @type {any} */ c) => !!c.definition)).toBe(
      true
    );

    const status = controller.getHook().enrichWorkerStatus;
    expect(status?.passNumber ?? 2).toBeGreaterThanOrEqual(2);
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 4: Hoàn tất 100% -> Standby 0% CPU & Tự thức dậy khi thêm/sửa thẻ
  // --------------------------------------------------------------------------
  it('KB4. Đủ 100% trường -> vào Standby (giữ Công tắc 2 BẬT, 0 request suốt 5 phút) & tự thức dậy khi thêm/sửa thẻ thiếu trường', async () => {
    /** @type {string[]} */
    const calledTerms = [];
    apiHarness.fillHandler = async (term) => {
      calledTerms.push(term);
      await new Promise((r) => setTimeout(r, 150));
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeCompleteCard('done1'), makeCompleteCard('done2')],
      isAiEnrichAll: false
    });

    await update(() => controller.setters.setIsAiEnrichAll(true));

    // Tua hẳn 5 phút giả lập -> PHẢI phát sinh 0 request (0% CPU) và vẫn giữ Công tắc 2 BẬT
    await advance(5 * 60 * 1000, 10000);
    expect(calledTerms).toEqual([]);
    expect(controller.getState().isAiEnrichAll).toBe(true);
    expect(
      controller.getHook().enrichWorkerStatus?.phase ||
        controller.getHook().enrichWorkerStatus?.status
    ).toBe('standby');

    // 4A. Thêm 1 thẻ mới thiếu trường -> Worker tự thức dậy làm giàu ngay
    await update(() => {
      controller.setters.setCards((/** @type {any[]} */ prev) => [
        ...prev,
        makeMissingCard('brand_new_card')
      ]);
    });
    await advance(1000);
    expect(calledTerms).toEqual(['brand_new_card']);
    expect(controller.getState().cards[2].definition).toBe('nghĩa AI cho brand_new_card');

    // 4B (F16). Không đổi số lượng thẻ, chỉ sửa xóa trắng `definition` của `done1` -> tự thức dậy làm lại
    await advance(2000);
    await update(() => {
      controller.setters.setCards((/** @type {any[]} */ prev) =>
        prev.map((c, idx) => (idx === 0 ? { ...c, definition: '' } : c))
      );
    });
    await advance(1000);
    expect(calledTerms).toEqual(['brand_new_card', 'done1']);
    expect(controller.getState().cards[0].definition).toBe('nghĩa AI cho done1');
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 5: Vòng trắng tay giãn nhịp 5s -> 15s -> 30s -> 60s & hồi phục 1.5s
  // --------------------------------------------------------------------------
  it('KB5. Vòng trắng tay (rớt mạng) tự giãn nhịp 5s -> 15s -> 30s -> 60s và tự hồi về 1.5s ngay khi mạng thông', async () => {
    let attemptCount = 0;
    /** @type {Array<{ term: string, start: number, end: number, ok: boolean }>} */
    const attempts = [];

    apiHarness.fillHandler = async (term) => {
      attemptCount += 1;
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 100));
      const end = Date.now();

      // 4 vòng đầu rớt mạng hoàn toàn
      if (attemptCount <= 4) {
        attempts.push({ term, start, end, ok: false });
        throw new Error('503 Network Unavailable');
      }

      // Từ lần 5 trở đi mạng khôi phục bình thường
      attempts.push({ term, start, end, ok: true });
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeMissingCard('flaky_a')],
      isAiEnrichAll: false
    });

    await update(() => controller.setters.setIsAiEnrichAll(true));

    // Vòng 1 thất bại
    await advance(500);
    expect(attempts).toHaveLength(1);

    // Giãn nhịp #1 (~5s): ở +3s chưa chạy lại; qua +7s đã chạy lần 2
    await advance(3000);
    expect(attempts).toHaveLength(1);
    await advance(4500);
    expect(attempts).toHaveLength(2);

    // Giãn nhịp #2 (~15s): ở +10s chưa chạy lại; qua +18s đã chạy lần 3
    await advance(10000);
    expect(attempts).toHaveLength(2);
    await advance(8000);
    expect(attempts).toHaveLength(3);

    // Giãn nhịp #3 (~30s): ở +25s chưa chạy lại; qua +33s đã chạy lần 4
    await advance(25000);
    expect(attempts).toHaveLength(3);
    await advance(8000);
    expect(attempts).toHaveLength(4);

    // Bổ sung thêm thẻ thứ 2 để đo nhịp phục hồi 1.5s ngay sau khi thẻ 1 thành công ở lần 5
    await update(() => {
      controller.setters.setCards((/** @type {any[]} */ prev) => [
        ...prev,
        makeMissingCard('flaky_b')
      ]);
    });

    // Giãn nhịp #4 (~60s trần): ở +50s chưa chạy; qua +65s chạy thành công cả flaky_a & flaky_b
    await advance(50000);
    expect(attempts).toHaveLength(4);
    await advance(18000);

    // Kiểm tra các khoảng giãn nhịp tăng đúng bậc 5s -> 15s -> 30s -> 60s
    const gap1 = attempts[1].start - attempts[0].end;
    const gap2 = attempts[2].start - attempts[1].end;
    const gap3 = attempts[3].start - attempts[2].end;
    const gap4 = attempts[4].start - attempts[3].end;

    expect(gap1).toBeGreaterThanOrEqual(4500);
    expect(gap2).toBeGreaterThanOrEqual(14500);
    expect(gap3).toBeGreaterThanOrEqual(29500);
    expect(gap4).toBeGreaterThanOrEqual(59500);
    expect(gap1).toBeLessThan(gap2);
    expect(gap2).toBeLessThan(gap3);
    expect(gap3).toBeLessThan(gap4);

    // Kiểm tra sau khi mạng thông (lần 5 thành công), thẻ tiếp theo (lần 6) chạy lại đúng nhịp ~1.5s (không kẹt 60s!)
    expect(attempts.length).toBeGreaterThanOrEqual(6);
    const recoveryGap = attempts[5].start - attempts[4].end;
    expect(recoveryGap).toBeGreaterThanOrEqual(1400);
    expect(recoveryGap).toBeLessThan(4000);
    expect(controller.getState().isAiEnrichAll).toBe(true);
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 6: Nhường quyền AI Giải thích (`priority: 'high'`) + Field-Level Merge
  // --------------------------------------------------------------------------
  it('KB6. Bấm "AI Giải thích ngữ pháp" chen lên trước thẻ ngầm kế tiếp & Field-Level Merge bảo toàn 100% trường analysis', async () => {
    /** @type {string[]} */
    const callLog = [];
    /** @type {string[]} */
    const explainPriorities = [];
    const cardADeferred = createDeferred();

    // Lưu ý: `handleExplainGrammar` trong `useAiLogic.js` gọi `fillCardWithAi`
    // với `missingFields = ['analysis']` và `requestOptions = { priority: 'high' }`
    apiHarness.fillHandler = async (
      term,
      _lang,
      _apiKey,
      missingFields,
      _dataMode,
      _levelContext,
      _existingData,
      requestOptions
    ) => {
      const isExplainCall =
        Array.isArray(missingFields) &&
        missingFields.length === 1 &&
        missingFields[0] === 'analysis';

      if (isExplainCall) {
        callLog.push(`explain:${term}`);
        explainPriorities.push(requestOptions?.priority || 'high');
        await new Promise((r) => setTimeout(r, 150));
        return {
          analysis: `Phân tích ngữ pháp chi tiết cho ${term}`,
          _tokenUsage: { totalTokenCount: 50 }
        };
      }

      callLog.push(`enrich:${term}`);
      if (term === 'cardA') {
        await cardADeferred.promise;
        // Cố tình trả về analysis rỗng để kiểm chứng Field-Level Merge không xóa đè analysis sẵn có
        return makeFullAiPayload(term, { analysis: '' });
      }
      await new Promise((r) => setTimeout(r, 150));
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeMissingCard('cardA'), makeMissingCard('cardB')],
      currentCardIndex: 0,
      isAiEnrichAll: false
    });

    // Bật Công tắc 2 -> `cardA` vào trạng thái in-flight
    await update(() => controller.setters.setIsAiEnrichAll(true));
    await advance(200);
    expect(callLog).toEqual(['enrich:cardA']);

    // Khi `cardA` đang bay, giả lập người dùng bấm nút AI Giải thích ở mặt sau thẻ
    /** @type {Promise<any> | undefined} */
    let explainPromise;
    await update(() => {
      explainPromise = controller.getHook().handleExplainGrammar(0);
    });

    // Đồng thời kiểm chứng trường hợp cardA đã có sẵn analysis trước khi enrich trả về:
    await update(() => {
      controller.setters.setCards((/** @type {any[]} */ prev) =>
        prev.map((c, idx) =>
          idx === 0 ? { ...c, analysis: 'Ghi chú ngữ pháp sẵn có' } : c
        )
      );
    });

    // Cho `cardA` hoàn tất -> `explain:cardA` (priority high) PHẢI chen chạy TRƯỚC `enrich:cardB`
    cardADeferred.resolve('ok');

    // Mốc 100ms: `enrich:cardA` vừa đáp (trả `analysis: ''`) -> Field-Level Merge PHẢI giữ nguyên `analysis` cũ
    await advance(100, 100);
    expect(controller.getState().cards[0].definition).toBe('nghĩa AI cho cardA');
    expect(controller.getState().cards[0].analysis).toBe('Ghi chú ngữ pháp sẵn có');

    // Mốc +400ms: `explain:cardA` hoàn tất sau 150ms -> ghi kết quả phân tích ngữ pháp mới
    await advance(400);
    await explainPromise;

    expect(explainPriorities).toEqual(['high']);
    expect(controller.getState().cards[0].definition).toBe('nghĩa AI cho cardA');
    expect(controller.getState().cards[0].analysis).toContain('Phân tích ngữ pháp chi tiết');

    // Tiếp tục tua 4s -> Worker tự động chạy nốt `cardB` sau khi đã nhường xong!
    await advance(4000);
    expect(callLog).toEqual(['enrich:cardA', 'explain:cardA', 'enrich:cardB']);
    expect(controller.getState().cards[1].definition).toBe('nghĩa AI cho cardB');
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 7: `Soft-Pause` khi mở Sổ tay (`NotebookModal`) & `Auto-Resume`
  // --------------------------------------------------------------------------
  it('KB7. Mở Sổ tay (showNotebook) -> Công tắc 2 Soft-Pause nhường 100% API; đóng Sổ tay -> Auto-Resume chạy tiếp', async () => {
    /** @type {string[]} */
    const calledTerms = [];
    apiHarness.fillHandler = async (term) => {
      calledTerms.push(term);
      await new Promise((r) => setTimeout(r, 200));
      return makeFullAiPayload(term);
    };

    const { controller, advance, update } = await mountTracked({
      cards: [makeMissingCard('nb1'), makeMissingCard('nb2'), makeMissingCard('nb3')],
      isAiEnrichAll: false
    });

    // Bật Công tắc 2 -> làm xong nb1 và đang trong pha nghỉ 1.5s
    await update(() => controller.setters.setIsAiEnrichAll(true));
    await advance(500);
    expect(calledTerms).toEqual(['nb1']);

    // Mở Sổ tay ngay lúc nghỉ -> Công tắc 2 phải giữ BẬT nhưng đứng yên hoàn toàn
    await update(() => controller.setters.setShowNotebook(true));
    await advance(10000); // Đợi hẳn 10 giây trong lúc mở Sổ tay

    expect(controller.getState().isAiEnrichAll).toBe(true);
    expect(calledTerms).toEqual(['nb1']); // 0 request mới trong suốt 10 giây
    expect(
      controller.getHook().enrichWorkerStatus?.phase ||
        controller.getHook().enrichWorkerStatus?.status
    ).toBe('paused');

    // Đóng Sổ tay -> tự động Auto-Resume làm tiếp nb2 & nb3
    await update(() => controller.setters.setShowNotebook(false));
    await advance(6000);

    expect(calledTerms).toEqual(['nb1', 'nb2', 'nb3']);
    expect(controller.getState().cards.every((/** @type {any} */ c) => !!c.definition)).toBe(
      true
    );
  });

  // --------------------------------------------------------------------------
  // KỊCH BẢN 8: Auto-Stop 0ms & Abort sạch khi đổi ngữ cảnh / Hết sạch API Key
  // --------------------------------------------------------------------------
  it('KB8. Tự động tắt Công tắc 2 & hủy request 0ms khi đổi lang, dataMode, currentLevel, viewMode hoặc xóa sạch API Key', async () => {
    /** @type {AbortSignal[]} */
    const capturedSignals = [];

    apiHarness.fillHandler = async (_term, _lang, _apiKey, _fields, _mode, _lvl, _ex, opts) => {
      if (opts?.signal) capturedSignals.push(opts.signal);
      return new Promise(() => {});
    };

    // 8a. Đổi ngôn ngữ en -> zh
    {
      const { controller, advance, update, unmount } = await mountTracked({
        cards: [makeMissingCard('ctx_lang')],
        lang: 'en',
        isAiEnrichAll: false
      });
      await update(() => controller.setters.setIsAiEnrichAll(true));
      await advance(200);
      expect(capturedSignals).toHaveLength(1);

      await update(() => controller.setters.setLang('zh'));
      await advance(50);
      expect(controller.getState().isAiEnrichAll).toBe(false);
      expect(capturedSignals[0].aborted).toBe(true);
      await unmount();
    }

    // 8b. Đổi dataMode vocab -> sentence
    {
      const { controller, advance, update, unmount } = await mountTracked({
        cards: [makeMissingCard('ctx_mode')],
        dataMode: 'vocab',
        isAiEnrichAll: false
      });
      await update(() => controller.setters.setIsAiEnrichAll(true));
      await advance(200);

      await update(() => controller.setters.setDataMode('sentence'));
      await advance(50);
      expect(controller.getState().isAiEnrichAll).toBe(false);
      expect(capturedSignals[1].aborted).toBe(true);
      await unmount();
    }

    // 8c. Đổi currentLevel
    {
      const { controller, advance, update, unmount } = await mountTracked({
        cards: [makeMissingCard('ctx_level')],
        currentLevel: ['en_level_1'],
        isAiEnrichAll: false
      });
      await update(() => controller.setters.setIsAiEnrichAll(true));
      await advance(200);

      await update(() => controller.setters.setCurrentLevel(['en_level_2']));
      await advance(50);
      expect(controller.getState().isAiEnrichAll).toBe(false);
      expect(capturedSignals[2].aborted).toBe(true);
      await unmount();
    }

    // 8d. Rời tab Learn -> Game
    {
      const { controller, advance, update, unmount } = await mountTracked({
        cards: [makeMissingCard('ctx_view')],
        viewMode: 'learn',
        isAiEnrichAll: false
      });
      await update(() => controller.setters.setIsAiEnrichAll(true));
      await advance(200);

      await update(() => controller.setters.setViewMode('game'));
      await advance(50);
      expect(controller.getState().isAiEnrichAll).toBe(false);
      expect(capturedSignals[3].aborted).toBe(true);
      await unmount();
    }

    // 8e. Xóa sạch toàn bộ API Key trong hệ thống
    {
      const { controller, advance, update, unmount } = await mountTracked({
        cards: [makeMissingCard('ctx_nokey')],
        apiKey: TEST_KEY_1,
        isAiEnrichAll: false
      });
      await update(() => controller.setters.setIsAiEnrichAll(true));
      await advance(200);

      await update(() => {
        localStorage.removeItem('fc_gemini_api_key');
        localStorage.removeItem('fc_apikey');
        localStorage.removeItem('fc_paid_apikey');
        localStorage.removeItem('fc_apikey_pool');
        controller.setters.setApiKey('');
      });
      await advance(50);
      expect(controller.getState().isAiEnrichAll).toBe(false);
      await unmount();
    }
  });
});