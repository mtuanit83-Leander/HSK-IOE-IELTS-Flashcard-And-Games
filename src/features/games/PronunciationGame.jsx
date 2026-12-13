// ============================================================================
// FILE 67/132: src/features/games/PronunciationGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-1 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 12:14 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~200 dòng, rút gọn -91% từ 2.300 dòng Ver 1.1)
//           điều phối trò chơi Vua Ngữ Âm (Pronunciation):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/pronunciation/`:
//              - `pronunciationUtils.js` (`resolvePronunciationConfig`,
//                `normalizePronunciationKey`, `stripPronunciationMarkers`).
//              - `pronunciationTaskFactory.js` (Producer sạch Phương án A).
//              - `usePronunciationLogic.js` (Bộ 3 Hook Lõi 4A + Phương án A +
//                vá Soft-Lock, SyntheticEvent, Ghost Resume & BUG mất Topic).
//           2. Vá lỗi đảo thứ tự `onBack: onBack || onQuit` (bản cũ gọi `onQuit`
//              trước làm rơi mất snapshot Resume khi bấm Back về `GameView`).
//           3. Bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` và
//              `PronunciationPlayScreen` (`PronunciationUI.jsx Ver 1.0`), tra
//              cứu Sổ tay NFC O(1), gỡ dấu `*...*`/`<u>` trước khi phát âm,
//              giữ cầu nối `window.*` và sạch 100% Knip (0 re-export thừa),
//              0/0/0 Radar & 0 lỗi tsc / checkJs.
// ============================================================================

import React, { useCallback, useMemo } from 'react';
import { PronunciationPlayScreen } from './PronunciationUI';
import {
  resolvePronunciationConfig,
  normalizePronunciationKey,
  stripPronunciationMarkers
} from './pronunciation/pronunciationUtils.js';
import { usePronunciationLogic } from './pronunciation/usePronunciationLogic.js';

/**
 * Container điều phối trò chơi Vua Ngữ Âm (Pronunciation).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: any,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onEndGame?: (stats: { correct: number, wrong: number, time: number }) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onBack?: (sessionData?: any) => void,
 *   mainColor?: string,
 *   lang?: string,
 *   apiKey?: string,
 *   onBookmark?: (payload: any) => void,
 *   onSaveToNotebook?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   onUpdateCards?: (cards: any) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   onPlay?: (text: string) => void,
 *   speak?: (text: string) => void,
 *   stopSpeaking?: () => void,
 *   onPause?: () => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   level?: any,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void
 * }} props
 */
export const PronunciationGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onFinish = undefined,
  onEndGame = undefined,
  onQuit = undefined,
  onBack = undefined,
  mainColor = 'indigo',
  lang = 'en',
  apiKey = '',
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  onLogWrong = undefined,
  settings = /** @type {Record<string, any>} */ ({}),
  config = /** @type {Record<string, any>} */ ({}),
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onAutoSave = undefined,
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  onPause = undefined,
  showToast = undefined,
  level = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode = 'vocab',
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = lang === 'zh' ? 'zh' : 'en';

  // Hợp nhất & chuẩn hóa cấu hình qua Pure Helper (vá BUG mất Topic + Array Armor)
  const safeConfig = useMemo(
    () =>
      resolvePronunciationConfig({
        savedState,
        config,
        currentLevel: currentLevel ?? level,
        currentTopic,
        dataMode,
        safeLang
      }),
    [savedState, config, currentLevel, level, currentTopic, dataMode, safeLang]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (ưu tiên onFinish 3 tham số, fallback onEndGame)
  const handleFinishGame = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const correct = Number(stats?.correct) || 0;
      const elapsed = Number(stats?.time) || 0;
      const wrong = Number(stats?.wrong) || 0;

      if (typeof onFinish === 'function') {
        onFinish(correct, elapsed, wrong);
      } else if (typeof onEndGame === 'function') {
        onEndGame({ correct, wrong, time: elapsed });
      }
    },
    [onFinish, onEndGame]
  );

  const hookConfig = useMemo(
    () => ({
      ...safeConfig,
      apiKey,
      lang: safeLang,
      savedState,
      globalRetryBag
    }),
    [safeConfig, apiKey, safeLang, savedState, globalRetryBag]
  );

  // Memoize callbacks truyền vào Sub-Hook (ưu tiên onBack trước onQuit để bảo toàn Resume)
  const hookCallbacks = useMemo(
    () => ({
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: onBack || onQuit,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleFinishGame,
      stopSpeaking: stopSpeaking || onPause
    }),
    [
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack,
      onQuit,
      addToRetryBag,
      removeFromRetryBag,
      handleFinishGame,
      stopSpeaking,
      onPause
    ]
  );

  const logic = usePronunciationLogic(cards, hookConfig, hookCallbacks);

  // Bookmark trực tiếp qua prop từ GameView (0 lệ thuộc window.globalShowToast)
  const handleBookmarkSafe = useCallback(
    /** @param {any} payload */
    (payload) => {
      const saveFn = onBookmark || onSaveToNotebook;
      if (typeof saveFn === 'function') {
        saveFn(payload);
        return;
      }
      if (typeof showToast === 'function') {
        showToast('Vui lòng lưu từ Sổ tay chính!', 'warning');
      }
    },
    [onBookmark, onSaveToNotebook, showToast]
  );

  // Tập tra cứu Sổ tay chuẩn Unicode NFC O(1)
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (!Array.isArray(notebook)) return set;
    for (let i = 0; i < notebook.length; i += 1) {
      const item = notebook[i];
      if (!item) continue;
      const key = normalizePronunciationKey(item.term || '');
      if (key) set.add(key);
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    const options = logic.currentQuestion?.options;
    if (!Array.isArray(options) || notebookKeySet.size === 0) return false;
    const correctOpt = options.find((o) => o && o.isCorrect);
    const targetKey = normalizePronunciationKey(correctOpt?.text || '');
    return Boolean(targetKey && notebookKeySet.has(targetKey));
  }, [logic.currentQuestion, notebookKeySet]);

  // Phát âm chuẩn: luôn gỡ dấu gạch chân `*...*`/`<u>...</u>` và ưu tiên speak từ GameView
  const safeOnPlay = useCallback(
    /** @param {any} rawText */
    (rawText) => {
      const cleanText = stripPronunciationMarkers(rawText);
      if (!cleanText) return;

      const speaker = onPlay || speak;
      if (typeof speaker === 'function') {
        speaker(cleanText);
        return;
      }

      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(cleanText);
          u.lang = safeLang === 'zh' ? 'zh-CN' : 'en-US';
          window.speechSynthesis.speak(u);
        } catch (err) {
          console.warn('[PronunciationGame] Fallback TTS error:', err);
        }
      }
    },
    [onPlay, safeLang, speak]
  );

  return (
    <PronunciationPlayScreen
      t={t}
      mainColor={mainColor}
      lang={safeLang}
      config={safeConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onSaveToNotebook={handleBookmarkSafe}
      isBookmarked={isBookmarked}
      settings={settings}
      onPlay={safeOnPlay}
    />
  );
};

// Gắn vào window để tương thích ngược tuyệt đối (không re-export usePronunciationLogic thừa trên Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_20_usePronunciationLogic =
    usePronunciationLogic;
  /** @type {any} */ (window).usePronunciationLogic = usePronunciationLogic;
  /** @type {any} */ (window).Block5_20_PronunciationGame = PronunciationGame;
  /** @type {any} */ (window).PronunciationGame = PronunciationGame;
}

export default PronunciationGame;