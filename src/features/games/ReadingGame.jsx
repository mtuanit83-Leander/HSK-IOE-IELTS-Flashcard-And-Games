// ============================================================================
// FILE 72/154: src/features/games/ReadingGame.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Đợt 4C-3 (Sóng 4 — Vỏ Facade Mỏng)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:38 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~185 dòng, rút gọn -86.3% từ 1.354 dòng Ver 1.0)
//           điều phối trò chơi Thám Tử Đọc Hiểu (Reading Comprehension — Tổ kén,
//           chính thức khép lại 10/10 Mini-Games trên Bộ 3 Hook Lõi Sóng 4A):
//           1. Lắp ráp trọn cụm 3 mô-đun `src/features/games/reading/`:
//              - `readingUtils.js` (`toSafeLang`, `resolveReadingConfig` ưu tiên
//                `savedState.config` + Array Armor + 12 cột Excel Harvest).
//              - `readingTaskFactory.js` (`runWithTimeout` + `_tokenUsage` +
//                `harvestSafe` 2 tham số + `pushTermToAiMemory` + cứu hộ 3 tầng).
//              - `useReadingLogic.js` (Bộ 3 Hook Lõi 4A, `isAiPowered` động theo
//                `isLastSubQuestion` — Chốt #9, đếm `queueLength` không polling —
//                #10, `RetryBag` `term` top-level ở cả 4 cổng — #7, `beforeunload`
//                chống Ghost Resume — #11, vá `timeLeft = 0` khi Resume — #12).
//           2. Ưu tiên `onBack || onQuit` bảo toàn Snapshot Resume, đấu
//              `handleEndGameInternal` diệt bẫy `SyntheticEvent` & rò rỉ tài
//              nguyên (Chốt #8), hỗ trợ cả `GameView.jsx (Ver 1.5)` lẫn chế độ
//              độc lập (`ReadingSetup` chữ ký kép 1/2 tham số).
//           3. Gỡ `export const useReadingLogic` thừa trên Knip (`139 -> 138` —
//              Chốt #6), giữ cầu nối tương thích `window.*`, sạch 0/0/0 Radar ·
//              0 lỗi tsc · 0 cảnh báo Knip mới.
// ============================================================================

import React, { useState, useMemo } from 'react';
import { ReadingSetup, ReadingPlayScreen } from './ReadingUI';
import { toSafeLang, resolveReadingConfig } from './reading/readingUtils.js';
import { useReadingLogic } from './reading/useReadingLogic.js';

/**
 * @typedef {{
 *   config?: Record<string, any> | null,
 *   lang?: string,
 *   level?: any,
 *   currentLevel?: any,
 *   topic?: any,
 *   currentTopic?: any,
 *   apiKey?: string,
 *   mainColor?: string,
 *   isPaused?: boolean,
 *   autoResume?: boolean,
 *   onBack?: (sessionData?: any) => void,
 *   onQuit?: (sessionData?: any) => void,
 *   onEndGame?: (stats: { correct: number, score?: number, time?: number, wrong: number }) => void,
 *   onFinish?: (correct: number, time: number, wrong: number) => void,
 *   onAutoSave?: (snapshot: Record<string, any>) => void,
 *   savedState?: Record<string, any> | null,
 *   onSaveToNotebook?: (payload: any) => void,
 *   onBookmark?: (payload: any) => void,
 *   notebook?: Array<Record<string, any>>,
 *   showToast?: (msg: any, type?: string) => void,
 *   onLogWrong?: (card: Record<string, any>) => void,
 *   globalRetryBag?: Record<string, any> | null,
 *   addToRetryBag?: (gameType: string, payload: any) => void,
 *   removeFromRetryBag?: (gameType: string, key: string, item?: any) => void,
 *   onSaveToHarvest?: (levelKey: string, data: Record<string, any>) => void
 * }} ReadingGameProps
 */

/**
 * Lớp bọc nội bộ nối `useReadingLogic` với `ReadingPlayScreen`.
 * Tách riêng `handleEndGameInternal` để không rò rỉ prop dư xuống UI và
 * khóa chặt kỷ luật dọn dẹp tài nguyên + lọc `SyntheticEvent` (Chốt #8).
 *
 * @param {ReadingGameProps & { config: Record<string, any> }} props
 */
const ReadingPlayWrapper = (props) => {
  const logic = useReadingLogic({
    config: props.config,
    lang: props.lang,
    level: props.level,
    currentLevel: props.currentLevel,
    topic: props.topic,
    currentTopic: props.currentTopic,
    apiKey: props.apiKey,
    isPaused: Boolean(props.isPaused),
    onBack: props.onBack || props.onQuit,
    onEndGame: props.onEndGame,
    onFinish: props.onFinish,
    onAutoSave: props.onAutoSave,
    savedState: props.savedState,
    onSaveToNotebook: props.onSaveToNotebook,
    onBookmark: props.onBookmark,
    notebook: props.notebook,
    showToast: props.showToast,
    onLogWrong: props.onLogWrong,
    globalRetryBag: props.globalRetryBag,
    addToRetryBag: props.addToRetryBag,
    removeFromRetryBag: props.removeFromRetryBag,
    onSaveToHarvest: props.onSaveToHarvest
  });

  const { handleEndGameInternal, ...screenLogic } = logic;

  return (
    <ReadingPlayScreen
      {...screenLogic}
      mainColor={props.mainColor || 'slate'}
      config={props.config}
      onEndGame={handleEndGameInternal}
      onBack={screenLogic.handleSaveAndBack}
    />
  );
};

/**
 * Container điều phối trò chơi Thám Tử Đọc Hiểu (Reading Comprehension — Tổ kén).
 * Giữ nguyên 100% đường dẫn, tên Export và hợp đồng Props với `GameView.jsx (Ver 1.5)`.
 *
 * @param {ReadingGameProps} props
 */
export const ReadingGame = (props) => {
  const [internalConfig, setInternalConfig] = useState(
    /** @type {Record<string, any> | null} */ (
      () => props.config || props.savedState?.config || null
    )
  );

  const activeConfig = props.config || internalConfig;
  /** @type {'en' | 'zh'} */
  const effectiveLang = toSafeLang(
    props.lang || activeConfig?.lang || props.savedState?.config?.lang
  );
  const effectiveLevel =
    props.level ??
    props.currentLevel ??
    (effectiveLang === 'zh' ? 'zh_level_4' : 'en_level_8');
  const effectiveTopic = props.topic ?? props.currentTopic ?? 'general';

  // Hợp nhất cấu hình ưu tiên `savedState.config` + Array Armor (memoize chống re-render)
  const mergedConfig = useMemo(
    () =>
      resolveReadingConfig({
        savedState: props.savedState,
        config: activeConfig,
        lang: effectiveLang,
        level: effectiveLevel,
        currentLevel: props.currentLevel,
        topic: effectiveTopic,
        currentTopic: props.currentTopic
      }),
    [
      props.savedState,
      activeConfig,
      effectiveLang,
      effectiveLevel,
      props.currentLevel,
      effectiveTopic,
      props.currentTopic
    ]
  );

  // Chế độ chạy độc lập (không qua bước Setup của GameView) -> hiển thị ReadingSetup
  if (!activeConfig && !props.autoResume) {
    return (
      <ReadingSetup
        mainColor={props.mainColor || 'slate'}
        onStart={(arg1, arg2 = undefined) => {
          const pickedCfg =
            typeof arg1 === 'string'
              ? arg2 && typeof arg2 === 'object'
                ? arg2
                : {}
              : arg1 && typeof arg1 === 'object'
                ? arg1
                : {};
          setInternalConfig({
            ...pickedCfg,
            lang: effectiveLang,
            level: effectiveLevel,
            topic: effectiveTopic
          });
        }}
        onBack={() => {
          const backFn = props.onBack || props.onQuit;
          if (typeof backFn === 'function') {
            backFn(null);
          }
        }}
      />
    );
  }

  return (
    <ReadingPlayWrapper
      {...props}
      lang={effectiveLang}
      level={effectiveLevel}
      topic={effectiveTopic}
      config={mergedConfig}
    />
  );
};

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi (0 re-export thừa Knip)
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block5_24_useReadingLogic = useReadingLogic;
  win.useReadingLogic = useReadingLogic;
  win.Block5_24_ReadingGame = ReadingGame;
  win.ReadingGame = ReadingGame;
}

export default ReadingGame;