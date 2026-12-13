// ============================================================================
// FILE 61/132: src/features/games/SpotMistakeGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-1 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 09:00 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~190 dòng, rút gọn -92% từ 2.362 dòng Ver 1.1)
//           điều phối trò chơi Tìm Lỗi Sai (Spot Mistake):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/spotmistake/`:
//              - `spotMistakeUtils.js` (`resolveSpotMistakeConfig`,
//                `normalizeCompareKey`, `reconstructCorrectText`).
//              - `spotMistakeTaskFactory.js` (nạp đạn AI/Offline & cứu hộ 3 tầng).
//              - `useSpotMistakeLogic.js` (Bộ 3 Hook Lõi 4A + vá `hasExitedRef`,
//                `beforeunload`, `aiAuxRunIdRef`, `SyntheticEvent`).
//           2. Bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` và
//              `SpotMistakePlayScreen` (`SpotMistakeUI.jsx Ver 1.0`).
//           3. Tra cứu Sổ tay NFC O(1), giữ cầu nối `window.*` tương thích
//              ngược và sạch 100% Knip (không re-export `useSpotMistakeLogic`
//              thừa trên Facade), 0/0/0 Radar & 0 lỗi tsc / checkJs.
// ============================================================================

import React, { useCallback, useMemo } from 'react';
import { SpotMistakePlayScreen } from './SpotMistakeUI';
import {
  resolveSpotMistakeConfig,
  normalizeCompareKey,
  reconstructCorrectText
} from './spotmistake/spotMistakeUtils.js';
import { useSpotMistakeLogic } from './spotmistake/useSpotMistakeLogic.js';

/**
 * Container điều phối trò chơi Tìm Lỗi Sai (Spot Mistake).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: any,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onEndGame?: (stats: { correct: number, time: number, wrong: number }) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onBack?: (sessionData?: any) => void,
 *   mainColor?: string,
 *   lang?: string,
 *   isAiMode?: boolean,
 *   apiKey?: string,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   level?: any,
 *   onBookmark?: (payload: any) => void,
 *   onSaveToNotebook?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   onMissingKey?: () => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   timerMode?: boolean,
 *   timeLimit?: number,
 *   initialDifficulty?: string,
 *   onUpdateCards?: (cards: any) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void,
 *   isMuted?: boolean
 * }} props
 */
export const SpotMistakeGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onFinish = undefined,
  onEndGame = undefined,
  onQuit = undefined,
  onBack = undefined,
  mainColor = 'red',
  lang = 'en',
  isAiMode: propAiMode = undefined,
  apiKey = '',
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode: propDataMode = undefined,
  level = undefined,
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  onLogWrong = undefined,
  onMissingKey = undefined,
  showToast = undefined,
  settings = /** @type {Record<string, any>} */ ({}),
  config = /** @type {Record<string, any>} */ ({}),
  timerMode: propTimerMode = undefined,
  timeLimit: propTimeLimit = undefined,
  initialDifficulty: propDifficulty = undefined,
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onAutoSave = undefined,
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined,
  isMuted = false
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const effectiveMuted = Boolean(isMuted || settings?.isMuted);
  const effectiveBookmarkFn = onBookmark || onSaveToNotebook;

  // Hợp nhất & chuẩn hóa cấu hình qua Pure Helper (savedState > config > props > storage)
  const finalConfig = useMemo(
    () =>
      resolveSpotMistakeConfig({
        savedState,
        config,
        propDifficulty,
        propAiMode,
        propTimerMode,
        propTimeLimit,
        propDataMode,
        level,
        currentLevel,
        currentTopic,
        safeLang
      }),
    [
      savedState,
      config,
      propDifficulty,
      propAiMode,
      propTimerMode,
      propTimeLimit,
      propDataMode,
      level,
      currentLevel,
      currentTopic,
      safeLang
    ]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (ưu tiên onFinish 3 tham số, fallback onEndGame)
  const handleEndGameCallback = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const safeStats =
        stats && typeof stats === 'object'
          ? stats
          : { correct: 0, time: 0, wrong: 0 };
      const correct = Number(safeStats.correct) || 0;
      const time = Number(safeStats.time) || 0;
      const wrong = Number(safeStats.wrong) || 0;

      if (typeof onFinish === 'function') {
        onFinish(correct, time, wrong);
      } else if (typeof onEndGame === 'function') {
        onEndGame({ correct, time, wrong });
      }
    },
    [onFinish, onEndGame]
  );

  // Memoize callbacks truyền vào Sub-Hook (ổn định tham chiếu, 0 phụ thuộc window.globalShowToast)
  const hookCallbacks = useMemo(
    () => ({
      onFinish,
      showToast,
      onLogWrong,
      onMissingKey,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: onBack || onQuit,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleEndGameCallback
    }),
    [
      onFinish,
      showToast,
      onLogWrong,
      onMissingKey,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack,
      onQuit,
      addToRetryBag,
      removeFromRetryBag,
      handleEndGameCallback
    ]
  );

  const hookConfig = useMemo(
    () => ({
      ...finalConfig,
      apiKey,
      lang: safeLang,
      savedState,
      globalRetryBag,
      isMuted: effectiveMuted
    }),
    [finalConfig, apiKey, safeLang, savedState, globalRetryBag, effectiveMuted]
  );

  const logic = useSpotMistakeLogic(cards, hookConfig, hookCallbacks);

  // Bookmark trực tiếp qua prop từ GameView (0 lệ thuộc window.handleSaveToNotebook)
  const handleSaveToNotebook = useCallback(
    /** @param {any} payload */
    (payload) => {
      if (typeof effectiveBookmarkFn === 'function') {
        effectiveBookmarkFn(payload);
      } else if (typeof showToast === 'function') {
        showToast('Vui lòng lưu từ Sổ tay chính!', 'warning');
      }
    },
    [effectiveBookmarkFn, showToast]
  );

  // Tra cứu Sổ tay chuẩn Unicode NFC O(1)
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      for (let i = 0; i < notebook.length; i += 1) {
        const key = normalizeCompareKey(notebook[i]?.term);
        if (key) set.add(key);
      }
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    if (!logic.currentQuestion || notebookKeySet.size === 0) return false;
    const correctFullText = reconstructCorrectText(
      logic.currentQuestion,
      logic.chunks,
      false
    );
    const fullKey = normalizeCompareKey(correctFullText);
    const originKey = normalizeCompareKey(logic.currentQuestion.origin?.term);
    return Boolean(
      (fullKey && notebookKeySet.has(fullKey)) ||
        (originKey && notebookKeySet.has(originKey))
    );
  }, [logic.currentQuestion, logic.chunks, notebookKeySet]);

  return (
    <SpotMistakePlayScreen
      t={t}
      mainColor={mainColor}
      config={finalConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onSaveToNotebook={handleSaveToNotebook}
      isBookmarked={isBookmarked}
      settings={settings}
    />
  );
};

// Gắn vào window để tương thích ngược tuyệt đối (không re-export useSpotMistakeLogic thừa trên Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_11_useSpotMistakeLogic = useSpotMistakeLogic;
  /** @type {any} */ (window).useSpotMistakeLogic = useSpotMistakeLogic;
  /** @type {any} */ (window).Block5_11_SpotMistakeGame = SpotMistakeGame;
  /** @type {any} */ (window).SpotMistakeGame = SpotMistakeGame;
}

export default SpotMistakeGame;