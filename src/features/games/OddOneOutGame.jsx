// ============================================================================
// FILE 64/144: src/features/games/OddOneOutGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-2 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 14:49 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~210 dòng, rút gọn -89.6% từ 2.029 dòng Ver 1.0)
//           điều phối trò chơi Tìm Từ Khác Loại (Odd One Out):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/oddoneout/`:
//              - `oddOneOutUtils.js` (`toSafeLang`, `resolveOddOneOutConfig`,
//                `normalizeOddWordKey`).
//              - `oddOneOutTaskFactory.js` (Producer sạch Phương án A + vá rò
//                rỉ `_tokenUsage` vào kho thẻ thật).
//              - `useOddOneOutLogic.js` (Bộ 3 Hook Lõi 4A + Phương án A + vá
//                RetryBag top-level `term`, Soft-Lock & bấm đúp `wrong_retry`,
//                `SyntheticEvent` & Ghost Resume `0/0`).
//           2. Bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` và
//              `OddOneOutPlayScreen` (`OddOneOutUI.jsx Ver 1.0`), tra cứu Sổ
//              tay NFC O(1), nối trực tiếp `speak(cleanText, null, safeLang, null)`
//              sạch EN/ZH (0 nhánh `'vi-VN'`), dừng loa khi unmount.
//           3. Giữ cầu nối tương thích `window.*` và không re-export thừa
//              `useOddOneOutLogic` (giảm thêm 1 unused export legacy trên Knip),
//              sạch 0/0/0 Radar & 0 lỗi tsc / checkJs.
// ============================================================================

import React, { useEffect, useCallback, useMemo } from 'react';
import { OddOneOutPlayScreen } from './OddOneOutUI';
import {
  toSafeLang,
  normalizeOddWordKey,
  resolveOddOneOutConfig
} from './oddoneout/oddOneOutUtils.js';
import { useOddOneOutLogic } from './oddoneout/useOddOneOutLogic.js';

/**
 * Container điều phối trò chơi Tìm Từ Khác Loại (Odd One Out).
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
 *   onBookmark?: (payload: Record<string, any>) => void,
 *   onSaveToNotebook?: (payload: Record<string, any>) => void,
 *   notebook?: Array<Record<string, any>>,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   onUpdateCards?: (cards: Array<Record<string, any>>) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (data: Record<string, any>) => void,
 *   onPlay?: (text: string) => void,
 *   speak?: (text: string, arg2?: any, arg3?: any, onDone?: any) => void,
 *   stopSpeaking?: () => void,
 *   showToast?: (msg: string, type?: string) => void,
 *   level?: string | string[],
 *   currentLevel?: string | string[],
 *   currentTopic?: string | string[],
 *   dataMode?: string,
 *   globalRetryBag?: Record<string, any>,
 *   addToRetryBag?: (gameType: string, data: Record<string, any>) => void,
 *   removeFromRetryBag?: (gameType: string, term: string, extra?: any) => void
 * }} props
 */
export const OddOneOutGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onFinish = undefined,
  onQuit = undefined,
  onEndGame: propOnEndGame = undefined,
  onBack: propOnBack = undefined,
  mainColor = 'pink',
  lang = 'en',
  isAiMode = false,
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
  const safeLang = toSafeLang(lang);

  // Dừng giọng đọc khi thoát game
  useEffect(() => {
    return () => {
      if (typeof stopSpeaking === 'function') {
        stopSpeaking();
      } else if (
        typeof window !== 'undefined' &&
        window.speechSynthesis &&
        typeof window.speechSynthesis.cancel === 'function'
      ) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopSpeaking]);

  // Hợp nhất & chuẩn hóa cấu hình theo thứ tự ưu tiên savedState.config -> config -> props
  const safeConfig = useMemo(
    () =>
      resolveOddOneOutConfig({
        savedState,
        config,
        currentLevel: currentLevel ?? level,
        currentTopic,
        dataMode,
        isAiMode,
        safeLang
      }),
    [
      savedState,
      config,
      currentLevel,
      level,
      currentTopic,
      dataMode,
      isAiMode,
      safeLang
    ]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (ưu tiên onFinish 3 tham số, fallback onEndGame)
  const handleEndGame = useCallback(
    /** @param {Record<string, any>} [stats] */
    (stats = undefined) => {
      const safeCorrect = Number(stats?.correct) || 0;
      const safeTime = Number(stats?.time) || 0;
      const safeWrong = Number(stats?.wrong) || 0;
      if (typeof onFinish === 'function') {
        onFinish(safeCorrect, safeTime, safeWrong);
      } else if (typeof propOnEndGame === 'function') {
        propOnEndGame({
          correct: safeCorrect,
          time: safeTime,
          wrong: safeWrong
        });
      }
    },
    [onFinish, propOnEndGame]
  );

  // Ưu tiên propOnBack trước onQuit để bảo toàn Snapshot Resume về GameView
  const handleQuit = useCallback(
    /** @param {any} sessionData */
    (sessionData) => {
      if (typeof propOnBack === 'function') {
        propOnBack(sessionData);
      } else if (typeof onQuit === 'function') {
        onQuit(sessionData);
      }
    },
    [propOnBack, onQuit]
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

  const hookCallbacks = useMemo(
    () => ({
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: handleQuit,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleEndGame
    }),
    [
      showToast,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      handleQuit,
      addToRetryBag,
      removeFromRetryBag,
      handleEndGame
    ]
  );

  const logic = useOddOneOutLogic(cards, hookConfig, hookCallbacks);

  // Đối khớp Bookmark chính xác theo Unicode NFC O(1)
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      for (let i = 0; i < notebook.length; i += 1) {
        const key = normalizeOddWordKey(notebook[i]?.term);
        if (key) set.add(key);
      }
    }
    return set;
  }, [notebook]);

  const isBookmarked = Boolean(
    logic.currentQuestion?.oddWord &&
      notebookKeySet.has(normalizeOddWordKey(logic.currentQuestion.oddWord))
  );

  // Nối thẳng speak từ GameView (đúng thứ tự 4 tham số) & sạch EN/ZH (0 nhánh 'vi-VN')
  const safeOnPlay = useCallback(
    /** @param {any} text */
    (text) => {
      const cleanText = String(text || '').trim();
      if (!cleanText) return;
      if (typeof onPlay === 'function') {
        onPlay(cleanText);
        return;
      }
      if (typeof speak === 'function') {
        speak(cleanText, null, safeLang, null);
        return;
      }
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(cleanText);
        u.lang = safeLang === 'zh' ? 'zh-CN' : 'en-US';
        window.speechSynthesis.speak(u);
      } catch (err) {
        console.warn('[OddOneOutGame] Fallback TTS error:', err);
      }
    },
    [onPlay, speak, safeLang]
  );

  const handleSaveToNotebookInternal = useCallback(
    /** @param {Record<string, any>} payload */
    (payload) => {
      if (typeof onBookmark === 'function') {
        onBookmark(payload);
      } else if (typeof onSaveToNotebook === 'function') {
        onSaveToNotebook(payload);
      } else if (typeof showToast === 'function') {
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

  return (
    <OddOneOutPlayScreen
      t={t}
      mainColor={mainColor}
      config={safeConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onSaveToNotebook={handleSaveToNotebookInternal}
      isBookmarked={isBookmarked}
      settings={settings}
      onPlay={safeOnPlay}
    />
  );
};

// Gắn vào window để tương thích ngược tuyệt đối (không re-export useOddOneOutLogic thừa trên Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_13_useOddOneOutLogic = useOddOneOutLogic;
  /** @type {any} */ (window).useOddOneOutLogic = useOddOneOutLogic;
  /** @type {any} */ (window).Block5_13_OddOneOutGame = OddOneOutGame;
  /** @type {any} */ (window).OddOneOutGame = OddOneOutGame;
}

export default OddOneOutGame;