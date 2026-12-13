// ============================================================================
// FILE 66/132: src/features/games/ImageQuizGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-1 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:52 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~210 dòng, rút gọn -91% từ 2.294 dòng Ver 1.1)
//           điều phối trò chơi Đoán Hình Ảnh (Image Quiz):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/imagequiz/`:
//              - `imageQuizUtils.js` (`toSafeLang`, `normalizeImageQuizKey`,
//                `resolveImageQuizConfig`).
//              - `imageQuizTaskFactory.js` (Producer sạch Phương án A).
//              - `useImageQuizLogic.js` (Bộ 3 Hook Lõi 4A + Phương án A +
//                khóa `'imagequiz'`/`'image_quiz'` + vá Soft-Lock, bấm đúp,
//                SyntheticEvent & Ghost Resume 0/0).
//           2. Bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` và
//              `ImageQuizPlayScreen` (`ImageQuizUI.jsx Ver 1.0`), tra cứu Sổ
//              tay Unicode NFC O(1), nối `stopSpeaking || onPause`, giữ cầu
//              nối `window.*` mà không re-export thừa `useImageQuizLogic`
//              trên Knip, sạch 0/0/0 Radar & 0 lỗi tsc / checkJs.
// ============================================================================

import React, { useCallback, useMemo } from 'react';
import { ImageQuizPlayScreen } from './ImageQuizUI';
import {
  toSafeLang,
  normalizeImageQuizKey,
  resolveImageQuizConfig
} from './imagequiz/imageQuizUtils.js';
import { useImageQuizLogic } from './imagequiz/useImageQuizLogic.js';

/**
 * Container điều phối trò chơi Đoán Hình Ảnh (Image Quiz).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: any,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onEndGame?: (stats: { correct: number, time: number, wrong: number }) => void,
 *   onBack?: (sessionData?: any) => void,
 *   mainColor?: string,
 *   lang?: string,
 *   isAiMode?: boolean,
 *   apiKey?: string,
 *   onBookmark?: (payload: any) => void,
 *   onSaveToNotebook?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   onLogWrong?: (mistakeCard: Record<string, any>) => void,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   level?: any,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   onUpdateCards?: (cards: any) => void,
 *   onSaveToHarvest?: (levelKey: string, payload: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (stateObj: Record<string, any>) => void,
 *   speak?: (text: string) => void,
 *   onPlay?: (text: string) => void,
 *   stopSpeaking?: () => void,
 *   onPause?: () => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, data: Record<string, any>) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void
 * }} props
 */
export const ImageQuizGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onFinish = undefined,
  onQuit = undefined,
  onEndGame: propOnEndGame = undefined,
  onBack: propOnBack = undefined,
  mainColor = 'emerald',
  lang = 'en',
  isAiMode = false,
  apiKey = '',
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  onLogWrong = undefined,
  settings = /** @type {Record<string, any>} */ ({}),
  config = /** @type {Record<string, any>} */ ({}),
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onAutoSave = undefined,
  speak = undefined,
  onPlay = undefined,
  stopSpeaking = undefined,
  onPause = undefined,
  showToast = undefined,
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(lang);

  // Toast an toàn: ưu tiên prop showToast từ GameView (0 lệ thuộc window.globalShowToast)
  const emitToast = useCallback(
    /**
     * @param {any} msg
     * @param {string} [type='success']
     */
    (msg, type = 'success') => {
      const text =
        typeof msg === 'string'
          ? msg
          : msg && typeof msg.text === 'string'
            ? msg.text
            : '';
      if (!text) return;
      if (typeof showToast === 'function') {
        showToast(text, type);
      }
    },
    [showToast]
  );

  // Hợp nhất & chuẩn hóa cấu hình qua Pure Helper (Array Armor + ưu tiên savedState.config)
  const resolvedBaseConfig = useMemo(
    () =>
      resolveImageQuizConfig({
        savedState,
        config,
        currentLevel: currentLevel ?? level,
        currentTopic,
        isAiMode,
        safeLang
      }),
    [savedState, config, currentLevel, level, currentTopic, isAiMode, safeLang]
  );

  const uiConfig = useMemo(
    () => ({
      ...resolvedBaseConfig,
      lang: safeLang
    }),
    [resolvedBaseConfig, safeLang]
  );

  const hookConfig = useMemo(
    () => ({
      ...resolvedBaseConfig,
      apiKey,
      lang: safeLang,
      savedState,
      globalRetryBag
    }),
    [resolvedBaseConfig, apiKey, safeLang, savedState, globalRetryBag]
  );

  const handleFinishBridge = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const c = Number(stats?.correct) || 0;
      const tm = Number(stats?.time) || 0;
      const w = Number(stats?.wrong) || 0;
      if (typeof onFinish === 'function') {
        onFinish(c, tm, w);
      } else if (typeof propOnEndGame === 'function') {
        propOnEndGame({ correct: c, time: tm, wrong: w });
      }
    },
    [onFinish, propOnEndGame]
  );

  const handleBackBridge = useCallback(
    /** @param {any} [sessionData] */
    (sessionData = undefined) => {
      if (typeof propOnBack === 'function') {
        propOnBack(sessionData);
      } else if (typeof onQuit === 'function') {
        onQuit(sessionData);
      }
    },
    [onQuit, propOnBack]
  );

  const hookCallbacks = useMemo(
    () => ({
      showToast: emitToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: handleBackBridge,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleFinishBridge,
      stopSpeaking: stopSpeaking || onPause
    }),
    [
      emitToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      handleBackBridge,
      addToRetryBag,
      removeFromRetryBag,
      handleFinishBridge,
      stopSpeaking,
      onPause
    ]
  );

  const logic = useImageQuizLogic(cards, hookConfig, hookCallbacks);

  const handleSaveToNotebookBridge = useCallback(
    /** @param {any} payload */
    (payload) => {
      if (typeof onBookmark === 'function') {
        onBookmark(payload);
      } else if (typeof onSaveToNotebook === 'function') {
        onSaveToNotebook(payload);
      } else {
        emitToast('Vui lòng lưu từ Sổ tay chính!', 'warning');
      }
    },
    [emitToast, onBookmark, onSaveToNotebook]
  );

  const safeOnPlay = useCallback(
    /** @param {any} rawText */
    (rawText) => {
      const clean = typeof rawText === 'string' ? rawText.trim() : '';
      if (!clean) return;
      if (typeof onPlay === 'function') {
        onPlay(clean);
      } else if (typeof speak === 'function') {
        speak(clean);
      } else if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(clean);
          u.lang = safeLang === 'zh' ? 'zh-CN' : 'en-US';
          window.speechSynthesis.speak(u);
        } catch (err) {
          console.warn('[ImageQuizGame] Fallback TTS error:', err);
        }
      }
    },
    [onPlay, safeLang, speak]
  );

  // Tập tra cứu Sổ tay chuẩn Unicode NFC O(1)
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (!Array.isArray(notebook)) return set;
    for (let i = 0; i < notebook.length; i += 1) {
      const item = notebook[i];
      if (!item) continue;
      const key = normalizeImageQuizKey(item.term || '');
      if (key) set.add(key);
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    const targetNorm = normalizeImageQuizKey(logic.currentQuestion?.term);
    return Boolean(targetNorm && notebookKeySet.has(targetNorm));
  }, [logic.currentQuestion?.term, notebookKeySet]);

  return (
    <ImageQuizPlayScreen
      t={t}
      mainColor={mainColor}
      config={uiConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onPlay={safeOnPlay}
      onSaveToNotebook={handleSaveToNotebookBridge}
      isBookmarked={isBookmarked}
      settings={settings}
    />
  );
};

// Gắn vào window để tương thích ngược tuyệt đối (không re-export useImageQuizLogic thừa trên Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_18_useImageQuizLogic = useImageQuizLogic;
  /** @type {any} */ (window).useImageQuizLogic = useImageQuizLogic;
  /** @type {any} */ (window).Block5_18_ImageQuizGame = ImageQuizGame;
  /** @type {any} */ (window).ImageQuizGame = ImageQuizGame;
}

export default ImageQuizGame;