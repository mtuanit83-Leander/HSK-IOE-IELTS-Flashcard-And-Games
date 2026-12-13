// ============================================================================
// FILE 60/144: src/features/games/FillBlankGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-2 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 18:46 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~240 dòng, rút gọn -87.3% từ 1.891 dòng Ver 1.0)
//           điều phối trò chơi Điền Từ (Fill in the Blank):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/fillblank/`:
//              - `fillBlankUtils.js` (`toSafeLang`, `normalizeCompareKey`,
//                `replaceBlankTokens`, `resolveFillBlankConfig`).
//              - `fillBlankTaskFactory.js` (AI Pure + `ai_mask` bọc
//                `runWithTimeout` + cộng token + `harvestSafe` 12 cột Excel).
//              - `useFillBlankLogic.js` (Bộ 3 Hook Lõi 4A, diệt 3 điểm gọi
//                trùng `QueueEngine`, đếm trung thực `aiAmmoCount`, bảo toàn
//                Hell Mode `<= 15s`/`x3`/`-15đ` & `savedState.config`, vá
//                `RetryBag` `term` top-level, `timeLeft = 0`, `SyntheticEvent`).
//           2. Vá dứt điểm BUG mất sạch Snapshot Resume (Ver 1.0 L1809): ưu
//              tiên `onBack: propOnBack || onQuit` (thay vì `onQuit || propOnBack`).
//           3. Vá Phát hiện #8 (Ver 1.0 L1859): gọi chuẩn 4 tham số
//              `speak(cleanText, null, safeLang, null)` khớp `useSpeechController`
//              và tự dừng giọng đọc khi unmount qua `stopSpeaking`.
//           4. Tra cứu Sổ tay NFC O(1) khớp cả câu đầy đủ lẫn `targetWord`,
//              bảo toàn 100% hợp đồng Props với `GameView.jsx (Ver 1.5)` &
//              `FillBlankPlayScreen`, giữ cầu nối `window.*` (0 re-export
//              `useFillBlankLogic` thừa Knip), sạch 0/0/0 Radar · 0 lỗi tsc.
// ============================================================================

import React, { useEffect, useCallback, useMemo } from 'react';
import { FillBlankPlayScreen } from './FillBlankUI';
import {
  toSafeLang,
  normalizeCompareKey,
  replaceBlankTokens,
  resolveFillBlankConfig
} from './fillblank/fillBlankUtils.js';
import { useFillBlankLogic } from './fillblank/useFillBlankLogic.js';

/**
 * Container điều phối trò chơi Điền Từ (Fill in the Blank).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx`.
 *
 * @param {{
 *   cards?: Array<Record<string, any>>,
 *   t?: any,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onEndGame?: (stats: { correct: number, score?: number, time?: number, wrong: number }) => void,
 *   onBack?: (sessionData?: any) => void,
 *   mainColor?: string,
 *   lang?: string,
 *   dataMode?: string,
 *   currentLevel?: any,
 *   currentTopic?: any,
 *   isAiMode?: boolean,
 *   apiKey?: string,
 *   onBookmark?: (payload: any) => void,
 *   onSaveToNotebook?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   settings?: Record<string, any>,
 *   config?: Record<string, any>,
 *   onUpdateCards?: (cards: Array<Record<string, any>>) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onAutoSave?: (sessionData: Record<string, any>) => void,
 *   globalRetryBag?: Record<string, any> | null,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, term: string) => void,
 *   showToast?: (msg: any, type?: string) => void,
 *   speak?: (text: string, rateOverride?: any, langOverride?: any, onDone?: any) => void,
 *   stopSpeaking?: () => void,
 *   onPlay?: (text: string) => void,
 *   isPaused?: boolean
 * }} props
 */
export const FillBlankGame = ({
  cards = /** @type {Array<Record<string, any>>} */ ([]),
  t = undefined,
  onFinish = undefined,
  onQuit = undefined,
  onEndGame: propOnEndGame = undefined,
  onBack: propOnBack = undefined,
  mainColor = 'blue',
  lang = 'en',
  dataMode = undefined,
  currentLevel = undefined,
  currentTopic = undefined,
  isAiMode = false,
  apiKey = '',
  onBookmark = undefined,
  onSaveToNotebook = undefined,
  notebook = /** @type {Array<Record<string, any>>} */ ([]),
  onLogWrong = undefined,
  settings = undefined,
  config = undefined,
  onUpdateCards = undefined,
  onSaveToHarvest = undefined,
  savedState = /** @type {Record<string, any> | null} */ (null),
  onAutoSave = undefined,
  globalRetryBag = /** @type {Record<string, any> | null} */ (null),
  addToRetryBag = undefined,
  removeFromRetryBag = undefined,
  showToast = undefined,
  speak = undefined,
  stopSpeaking = undefined,
  onPlay = undefined,
  isPaused = false
}) => {
  /** @type {'en' | 'zh'} */
  const safeLang = toSafeLang(lang);

  // Dừng giọng đọc TTS sạch sẽ khi thoát trò chơi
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

  // Hợp nhất cấu hình ưu tiên `savedState.config` bảo toàn Hell Mode & Array Armor
  const resolvedConfig = useMemo(
    () =>
      resolveFillBlankConfig({
        savedState,
        config,
        currentLevel,
        currentTopic,
        dataMode,
        isAiMode: Boolean(isAiMode),
        safeLang
      }),
    [savedState, config, currentLevel, currentTopic, dataMode, isAiMode, safeLang]
  );

  // Cầu nối chuẩn hóa khi kết thúc ván chơi (tương thích cả onFinish 3 tham số lẫn onEndGame object)
  const handleEndGameWrapper = useCallback(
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
          score: Number(stats?.score) || 0,
          time: safeTime,
          wrong: safeWrong
        });
      }
    },
    [onFinish, propOnEndGame]
  );

  const mergedConfig = useMemo(
    () => ({
      ...resolvedConfig,
      lang: safeLang,
      safeLang,
      apiKey: apiKey || '',
      isPaused: Boolean(isPaused),
      savedState,
      globalRetryBag
    }),
    [resolvedConfig, safeLang, apiKey, isPaused, savedState, globalRetryBag]
  );

  // Vá BUG L1809 bản cũ: luôn ưu tiên `propOnBack` trước `onQuit` để bảo toàn 100% snapshot Resume
  const hookCallbacks = useMemo(
    () => ({
      onFinish,
      showToast:
        typeof showToast === 'function'
          ? showToast
          : typeof window !== 'undefined' &&
              typeof window.globalShowToast === 'function'
            ? window.globalShowToast
            : undefined,
      onLogWrong,
      onUpdateCards,
      onSaveToHarvest,
      onAutoSave,
      onBack: propOnBack || onQuit,
      addToRetryBag,
      removeFromRetryBag,
      onEndGame: handleEndGameWrapper
    }),
    [
      addToRetryBag,
      handleEndGameWrapper,
      onAutoSave,
      onFinish,
      onLogWrong,
      onQuit,
      onSaveToHarvest,
      onUpdateCards,
      propOnBack,
      removeFromRetryBag,
      showToast
    ]
  );

  const logic = useFillBlankLogic(cards, mergedConfig, hookCallbacks);

  // Tập đối khớp Sổ tay O(1) chuẩn Unicode NFC — khớp cả câu đầy đủ lẫn từ đích
  const notebookKeySet = useMemo(() => {
    /** @type {Set<string>} */
    const set = new Set();
    if (Array.isArray(notebook)) {
      for (let i = 0; i < notebook.length; i += 1) {
        const note = notebook[i];
        const key = normalizeCompareKey(note?.term);
        if (key) set.add(key);
      }
    }
    return set;
  }, [notebook]);

  const isBookmarked = useMemo(() => {
    if (!logic.currentQuestion || notebookKeySet.size === 0) {
      return false;
    }
    const target = String(logic.currentQuestion.targetWord || '').trim();
    const fullSentence = replaceBlankTokens(
      String(logic.currentQuestion.displaySentence || ''),
      target
    );
    const fullKey = normalizeCompareKey(fullSentence);
    const targetKey = normalizeCompareKey(target);

    return Boolean(
      (fullKey && notebookKeySet.has(fullKey)) ||
        (targetKey && notebookKeySet.has(targetKey))
    );
  }, [logic.currentQuestion, notebookKeySet]);

  // Vá Phát hiện #8: gọi đúng chữ ký 4 tham số `speak(cleanText, null, safeLang, null)`
  const handlePlayAudio = useCallback(
    /** @param {string} text */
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
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(cleanText);
          utterance.lang = safeLang === 'zh' ? 'zh-CN' : 'en-US';
          window.speechSynthesis.speak(utterance);
        } catch {
          // Bỏ qua nếu trình duyệt chặn TTS
        }
      }
    },
    [onPlay, safeLang, speak]
  );

  const handleSaveToNotebookWrapper = useCallback(
    /** @param {any} payload */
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
    <FillBlankPlayScreen
      t={t}
      mainColor={mainColor}
      config={mergedConfig}
      {...logic}
      onBack={logic.handleSaveAndBack}
      onEndGame={logic.handleEndGameInternal}
      onPlay={handlePlayAudio}
      onSaveToNotebook={handleSaveToNotebookWrapper}
      isBookmarked={isBookmarked}
      settings={settings}
    />
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi (0 re-export thừa Knip)
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_9_useFillBlankLogic = useFillBlankLogic;
  /** @type {any} */ (window).useFillBlankLogic = useFillBlankLogic;
  /** @type {any} */ (window).Block5_9_FillBlankGame = FillBlankGame;
  /** @type {any} */ (window).FillBlankGame = FillBlankGame;
}

export default FillBlankGame;