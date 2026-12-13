// ============================================================================
// FILE 54/144: src/features/games/MatchGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-2 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 17:27 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~205 dòng, rút gọn -89.5% từ 1.958 dòng Ver 1.1)
//           điều phối trò chơi Nối Ô (Match Game):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/match/`:
//              - `matchUtils.js` (`resolveMatchConfig`, `toSafeLang`).
//              - `matchTaskFactory.js` (Batch Queue nạp đạn + `runWithTimeout`
//                cho cả `hydrateQuestion`, JIT `callGeminiApi` & `ai_distort`).
//              - `useMatchLogic.js` (Bộ 3 Hook Lõi 4A `mode: 'batch'` + luật
//                phạt đa cặp `!item.isTrap` & `beforeunload` + chiếu
//                `projectedMatchState` khớp `MatchUI.jsx` + vá Stale Ref Race).
//           2. Bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` và
//              `MatchPlayScreen` (`MatchUI.jsx Ver 1.1`), ưu tiên `onBack || onQuit`
//              và chuẩn hóa `onEndGame` / `onFinish`.
//           3. Giữ cầu nối tương thích ngược `window.*` (không re-export
//              `useMatchLogic` thừa trên Knip), sạch 0/0/0 Radar · 0 lỗi tsc.
// ============================================================================

import React, { useCallback, useMemo } from 'react';
import { MatchPlayScreen } from './MatchUI';
import { toSafeLang, resolveMatchConfig } from './match/matchUtils.js';
import { useMatchLogic } from './match/useMatchLogic.js';

/**
 * Container điều phối trò chơi Nối Ô (Match Game).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: any,
 *   onBack?: (sessionData?: any) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onEndGame?: (stats: { correct: number, wrong: number }) => void,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onPause?: () => void,
 *   stopSpeaking?: () => void,
 *   mainColor?: string,
 *   isAiMode?: boolean,
 *   lang?: string,
 *   apiKey?: string,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   dataMode?: string,
 *   onBookmark?: (payload: any) => void,
 *   onSaveToNotebook?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   isPaused?: boolean,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   onMissingKey?: () => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   savedState?: Record<string, any> | null,
 *   settings?: Record<string, any>,
 *   timerMode?: boolean,
 *   timeLimit?: number,
 *   initialDifficulty?: string,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   onUpdateCards?: (cards: Array<Record<string, any>>) => void,
 *   level?: any,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   config?: Record<string, any>,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void,
 *   isMuted?: boolean
 * }} props
 */
export const MatchGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onBack = undefined,
  onQuit = undefined,
  onEndGame = undefined,
  onFinish = undefined,
  onPause = undefined,
  stopSpeaking = undefined,
  mainColor = 'purple',
  isAiMode: propAiMode = undefined,
  lang = 'en',
  apiKey = '',
  currentLevel = undefined,
  currentTopic = undefined,
  dataMode: propDataMode = undefined,
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  isPaused: propIsPaused = false,
  onLogWrong = undefined,
  onMissingKey = undefined,
  showToast = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  settings = /** @type {Record<string, any>} */ ({}),
  timerMode: propTimerMode = undefined,
  timeLimit: propTimeLimit = undefined,
  initialDifficulty: propDifficulty = undefined,
  onAutoSave = undefined,
  onUpdateCards = undefined,
  level = undefined,
  onSaveToHarvest = undefined,
  config = /** @type {Record<string, any>} */ ({}),
  globalRetryBag = /** @type {Record<string, any>} */ ({}),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined,
  isMuted = false
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(lang);
  const effectiveMuted = Boolean(isMuted || settings?.isMuted);
  const effectiveBookmarkFn = onBookmark || onSaveToNotebook;

  // Hợp nhất cấu hình theo thứ tự ưu tiên chuẩn (savedState.config -> config -> props -> storage)
  const resolvedConfig = useMemo(
    () =>
      resolveMatchConfig({
        savedState,
        config,
        propAiMode,
        propDifficulty,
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
      propAiMode,
      propDifficulty,
      propTimerMode,
      propTimeLimit,
      propDataMode,
      level,
      currentLevel,
      currentTopic,
      safeLang
    ]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (khớp GameView Ver 1.5 & chặn SyntheticEvent)
  const handleFinishGame = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const correct = Number(stats?.correct) || 0;
      const wrong = Number(stats?.wrong) || 0;

      if (typeof onEndGame === 'function') {
        onEndGame({ correct, wrong });
      } else if (typeof onFinish === 'function') {
        onFinish(correct, 0, wrong);
      }
    },
    [onEndGame, onFinish]
  );

  const hookConfig = useMemo(
    () => ({
      ...resolvedConfig,
      lang: safeLang,
      apiKey,
      isPaused: Boolean(propIsPaused),
      isMuted: effectiveMuted,
      savedState,
      globalRetryBag
    }),
    [
      resolvedConfig,
      safeLang,
      apiKey,
      propIsPaused,
      effectiveMuted,
      savedState,
      globalRetryBag
    ]
  );

  // Ưu tiên onBack trước onQuit để bảo toàn 100% snapshot Resume khi bấm Back
  const hookCallbacks = useMemo(
    () => ({
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: onBack || onQuit,
      onEndGame: handleFinishGame,
      onMissingKey,
      onPause,
      stopSpeaking,
      addToRetryBag,
      removeFromRetryBag
    }),
    [
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack,
      onQuit,
      handleFinishGame,
      onMissingKey,
      onPause,
      stopSpeaking,
      addToRetryBag,
      removeFromRetryBag
    ]
  );

  const logic = useMatchLogic(cards, hookConfig, hookCallbacks);

  return (
    <MatchPlayScreen
      t={t}
      mainColor={mainColor}
      isLoading={logic.isLoading}
      isPaused={logic.isPaused}
      onPause={logic.onPause}
      handleSaveAndBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      timerMode={logic.timerMode}
      timeLeft={logic.timeLeft}
      timeLimit={logic.timeLimit}
      gameStats={logic.gameStats}
      accuracy={logic.accuracy}
      difficulty={logic.difficulty}
      isAiMode={logic.isAiMode}
      matchState={logic.matchState}
      settings={settings}
      notebook={notebook}
      onBookmark={effectiveBookmarkFn}
      handleMatchClick={logic.handleMatchClick}
      checkMatch={logic.checkMatch}
      generateMatch={logic.generateMatch}
      toggleResultPause={logic.toggleResultPause}
      isGenerating={logic.isGenerating}
      config={resolvedConfig}
      queueLength={logic.queueLength}
      aiWaitTime={logic.aiWaitTime}
    />
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi (0 re-export thừa Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).MatchGame = MatchGame;
  /** @type {any} */ (window).Block5_1_MatchGame = MatchGame;
  /** @type {any} */ (window).Block5_2_MatchGame = MatchGame;
}

export default MatchGame;