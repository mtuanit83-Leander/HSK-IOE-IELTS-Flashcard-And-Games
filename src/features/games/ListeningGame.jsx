// ============================================================================
// FILE 70/144: src/features/games/ListeningGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-2 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:59 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~215 dòng, rút gọn -88.7% từ 1.908 dòng Ver 1.0)
//           điều phối trò chơi Đôi Tai Vàng (Listening Comprehension):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/listening/`:
//              - `listeningUtils.js` (`toSafeLang`, `normalizeListeningKey`,
//                `extractCorrectAnswerText`, `resolveListeningConfig`).
//              - `listeningTaskFactory.js` (Producer sạch Phương án A + Key 4
//                tầng + `runWithTimeout` + `harvestSafe` 12 cột Excel).
//              - `useListeningLogic.js (Ver 1.1)` (Bộ 3 Hook Lõi 4A `maxAmmo: 3`,
//                Phương án A `applyAntiStreak` + `answerPosHistory`, vá Phát
//                hiện #13 không cắt ngang băng Transcript & tắt loa khi Pause,
//                vá `_needsNextOnResume` + `persistNow()` 0ms & `SyntheticEvent`).
//           2. Vá dứt điểm BUG mất sạch Snapshot Resume (Ver 1.0 L1827): ưu
//              tiên `onBack: onBack || onQuit` (thay vì `onQuit || onBack`).
//           3. Tra cứu Sổ tay NFC O(1) khớp cả đáp án đúng lẫn câu hỏi, bảo
//              toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` &
//              `ListeningPlayScreen`, giữ cầu nối `window.*` (0 re-export
//              `useListeningLogic` thừa Knip), sạch 0/0/0 Radar · 0 lỗi tsc.
// ============================================================================

import React, { useCallback, useMemo } from 'react';
import { ListeningPlayScreen } from './ListeningUI';
import {
  toSafeLang,
  normalizeListeningKey,
  extractCorrectAnswerText,
  resolveListeningConfig
} from './listening/listeningUtils.js';
import { useListeningLogic } from './listening/useListeningLogic.js';

/**
 * Container điều phối trò chơi Đôi Tai Vàng (Listening Comprehension).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   t?: any,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onEndGame?: (stats: { correct: number, score?: number, time?: number, wrong: number }) => void,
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
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   onPlay?: (text: string, rate?: any, langOverride?: any, onDone?: any) => void,
 *   speak?: (text: string, rate?: any, langOverride?: any, onDone?: any) => void,
 *   stopSpeaking?: () => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   isPaused?: boolean,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   globalRetryBag?: Record<string, any> | null,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, primaryKey: string, meta?: any) => void
 * }} props
 */
export const ListeningGame = ({
  t = undefined,
  onFinish = undefined,
  onEndGame = undefined,
  onQuit = undefined,
  onBack = undefined,
  mainColor = 'cyan',
  lang = 'en',
  apiKey = '',
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  onLogWrong = undefined,
  settings = undefined,
  config = undefined,
  onSaveToHarvest = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onAutoSave = undefined,
  onPlay = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  showToast = undefined,
  isPaused = false,
  currentLevel = undefined,
  currentTopic = undefined,
  globalRetryBag = /** @type {Record<string, any> | null} */ (null),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(lang);

  // Hợp nhất cấu hình theo thứ tự ưu tiên chuẩn & Array Armor (`savedState.config` -> `config` -> props)
  const resolvedConfig = useMemo(
    () =>
      resolveListeningConfig({
        savedState,
        config,
        currentLevel,
        currentTopic,
        safeLang
      }),
    [savedState, config, currentLevel, currentTopic, safeLang]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (tương thích cả onFinish 3 tham số lẫn onEndGame object)
  const handleEndGameAction = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const safeCorrect = Number(stats?.correct) || 0;
      const safeTime = Number(stats?.time) || 0;
      const safeWrong = Number(stats?.wrong) || 0;

      if (typeof onFinish === 'function') {
        onFinish(safeCorrect, safeTime, safeWrong);
      } else if (typeof onEndGame === 'function') {
        onEndGame({
          correct: safeCorrect,
          score: Number(stats?.score) || 0,
          time: safeTime,
          wrong: safeWrong
        });
      }
    },
    [onFinish, onEndGame]
  );

  const hookConfig = useMemo(
    () => ({
      ...resolvedConfig,
      lang: safeLang,
      safeLang,
      apiKey,
      isPaused: Boolean(isPaused),
      savedState,
      globalRetryBag
    }),
    [resolvedConfig, safeLang, apiKey, isPaused, savedState, globalRetryBag]
  );

  // Vá BUG L1827 bản cũ: luôn ưu tiên `onBack` trước `onQuit` để bảo toàn 100% snapshot Resume
  const hookCallbacks = useMemo(
    () => ({
      showToast,
      onLogWrong,
      onSaveToHarvest,
      onAutoSave,
      onBack: onBack || onQuit,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleEndGameAction,
      onPlay: speak || onPlay,
      stopSpeaking
    }),
    [
      showToast,
      onLogWrong,
      onSaveToHarvest,
      onAutoSave,
      onBack,
      onQuit,
      addToRetryBag,
      removeFromRetryBag,
      handleEndGameAction,
      speak,
      onPlay,
      stopSpeaking
    ]
  );

  const logic = useListeningLogic(hookConfig, hookCallbacks);

  // Gỡ window.handleSaveToNotebook legacy, ưu tiên prop từ GameView (Ver 1.5)
  const handleNotebookSave = useCallback(
    /** @param {any} payload */
    (payload) => {
      const saveFn = onBookmark || onSaveToNotebook;
      if (typeof saveFn === 'function') {
        saveFn(payload);
        return;
      }
      if (typeof showToast === 'function') {
        showToast('Vui lòng lưu từ Sổ tay chính!', 'warning');
      } else if (
        typeof window !== 'undefined' &&
        typeof window.globalShowToast === 'function'
      ) {
        window.globalShowToast('Vui lòng lưu từ Sổ tay chính!', 'warning');
      }
    },
    [onBookmark, onSaveToNotebook, showToast]
  );

  // Tập đối khớp Sổ tay O(1) chuẩn Unicode NFC — đồng bộ 100% với ListeningUI
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      for (let i = 0; i < notebook.length; i += 1) {
        const item = notebook[i];
        const key = normalizeListeningKey(item?.term);
        if (key) set.add(key);
      }
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    if (!logic.currentQuestion || notebookKeySet.size === 0) return false;
    const ansKey = normalizeListeningKey(
      extractCorrectAnswerText(logic.currentQuestion)
    );
    const termKey = normalizeListeningKey(logic.currentQuestion.term);
    return Boolean(
      (ansKey && notebookKeySet.has(ansKey)) ||
        (termKey && notebookKeySet.has(termKey))
    );
  }, [logic.currentQuestion, notebookKeySet]);

  return (
    <ListeningPlayScreen
      t={t}
      mainColor={mainColor}
      lang={safeLang}
      config={resolvedConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onSaveToNotebook={handleNotebookSave}
      isBookmarked={isBookmarked}
      settings={settings}
    />
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi (0 re-export thừa Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_22_useListeningLogic = useListeningLogic;
  /** @type {any} */ (window).useListeningLogic = useListeningLogic;
  /** @type {any} */ (window).Block5_22_ListeningGame = ListeningGame;
  /** @type {any} */ (window).ListeningGame = ListeningGame;
}

export default ListeningGame;