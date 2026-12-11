// ============================================================================
// FILE 49c/109: src/features/games/common/useMiniGameSession.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Đợt 4A (Sóng 4 — Đúc Lõi Mini-Games)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 11/12/2026 - 23:05 (GMT+7)
// NHIỆM VỤ: Hook lõi quản lý vòng đời phiên chơi & cầu nối kỷ luật cho 10/10 Mini-Games:
//           1. Khóa cứng `isMountedRef` & `hasExitedRef` chuẩn React 18 StrictMode
//              (luôn tự reset khi re-mount, chặn tuyệt đối ghi đè sau khi đã thoát).
//           2. Toàn bộ options/callbacks được phản chiếu qua `optionsRef` (0ms) để mọi
//              hàm xuất ra có tham chiếu ổn định vĩnh viễn (`[]` deps) — không khởi động
//              lại interval 5s hay tháo/gắn `beforeunload` giữa chừng.
//           3. Hỗ trợ đồng thời cả 2 chiến lược lưu phiên: Event-Driven (`persistNow`)
//              và Debounced Auto-Save (`scheduleAutoSave`) + đồng hồ định kỳ `5000ms`
//              + chốt chặn `beforeunload` ghi đồng bộ `fc_game_sessions[gameType]`.
//           4. Kỷ luật thoát ngang `applyExitPenalty` có vị từ `isQuestionExposed` &
//              `exitDisciplineMode` ('standard' | 'custom' | 'none') bảo vệ luật riêng
//              của `MatchGame` & `ReadingGame`, đồng bộ ref 0ms trước `buildSnapshot()`.
//           5. Cầu nối chuẩn hóa `recordMistakeAndRetry`, `removeRetryTerm` &
//              `harvestSafe` khóa cứng hợp đồng 2 tham số `(canonicalLevelKey, data)`.
// ============================================================================

import { useEffect, useRef, useCallback } from 'react';
import { Utils } from '../../../utils/helpers.js';
import {
  toCanonicalHarvestLevelKey,
  pushTermToAiMemory
} from '../../../utils/aiRuntimeUtils.js';
import { createMistakePayload, handleExitDiscipline } from './gameHelpers.js';

/**
 * @typedef {Object} ExitPenaltyContext
 * @property {any} [currentCard]
 * @property {any} [rawQuestionData]
 * @property {string[]} [extraTags]
 * @property {string} [skippedTerm]
 */

/**
 * @typedef {Object} UseMiniGameSessionOptions
 * @property {string} gameType
 * @property {{ current: Record<string, any> } | null} [configRef=null]
 * @property {(() => Record<string, any>) | undefined} [getConfig=undefined]
 * @property {((snapshot: Record<string, any>) => void) | undefined} [onAutoSave=undefined]
 * @property {((mistakeCard: any) => void) | undefined} [onLogWrong=undefined]
 * @property {((gameType: string, payload: any) => void) | undefined} [addToRetryBag=undefined]
 * @property {((gameType: string, term: string) => void) | undefined} [removeFromRetryBag=undefined]
 * @property {((levelKey: string, data: Record<string, any>) => void) | undefined} [onSaveToHarvest=undefined]
 * @property {number} [autoSaveIntervalMs=5000]
 * @property {boolean} [enableBeforeUnload=true]
 * @property {'standard' | 'custom' | 'none'} [exitDisciplineMode='standard']
 * @property {(() => boolean) | undefined} [isQuestionExposed=undefined]
 * @property {(() => boolean) | undefined} [isAnswered=undefined]
 * @property {(() => boolean) | undefined} [canPeriodicAutoSave=undefined]
 * @property {(() => ExitPenaltyContext | null) | undefined} [getExitPenaltyContext=undefined]
 * @property {((info: { exitTag: string, skippedTerm: string }) => void) | undefined} [onExitPenalized=undefined]
 * @property {((snapshotOpts?: Record<string, any>) => Record<string, any> | null) | undefined} [buildSnapshot=undefined]
 * @property {{ current: string[] } | null} [historyRef=null]
 */

/**
 * Hook quản lý vòng đời phiên chơi, lưu trữ tự động, kỷ luật thoát ngang & thu hoạch AI.
 *
 * @param {UseMiniGameSessionOptions} options
 */
export const useMiniGameSession = (options) => {
  const safeOptions = options || /** @type {UseMiniGameSessionOptions} */ ({ gameType: 'quiz' });
  const autoSaveIntervalMs =
    typeof safeOptions.autoSaveIntervalMs === 'number' &&
    Number.isFinite(safeOptions.autoSaveIntervalMs)
      ? safeOptions.autoSaveIntervalMs
      : 5000;
  const enableBeforeUnload = safeOptions.enableBeforeUnload !== false;

  // ==========================================================================
  // 1. REFS TRẠNG THÁI VÒNG ĐỜI & PHẢN CHIẾU OPTIONS 0ms
  // ==========================================================================
  const isMountedRef = useRef(true);
  const hasExitedRef = useRef(false);
  const autoSaveDebounceTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const optionsRef = useRef(safeOptions);

  // Đồng bộ tức thời (0ms) trong thân render để mọi callback bên dưới luôn ổn định tham chiếu
  optionsRef.current = safeOptions;

  // StrictMode-safe: luôn reset cờ mount/exit khi React 18 StrictMode re-mount
  useEffect(() => {
    isMountedRef.current = true;
    hasExitedRef.current = false;

    return () => {
      isMountedRef.current = false;
      if (autoSaveDebounceTimerRef.current !== null) {
        clearTimeout(autoSaveDebounceTimerRef.current);
        autoSaveDebounceTimerRef.current = null;
      }
    };
  }, []);

  // ==========================================================================
  // 2. AUTO-SAVE (EVENT-DRIVEN & DEBOUNCED) + ĐÁNH DẤU THOÁT AN TOÀN
  // ==========================================================================
  const cancelScheduledAutoSave = useCallback(() => {
    if (autoSaveDebounceTimerRef.current !== null) {
      clearTimeout(autoSaveDebounceTimerRef.current);
      autoSaveDebounceTimerRef.current = null;
    }
  }, []);

  const markExited = useCallback(() => {
    hasExitedRef.current = true;
    cancelScheduledAutoSave();
  }, [cancelScheduledAutoSave]);

  /**
   * Lưu tức thời snapshot hiện tại (0ms) — tự chặn nếu đã thoát hoặc unmount.
   */
  const persistNow = useCallback(
    /**
     * @param {Record<string, any>} [snapshotOpts={}]
     * @returns {boolean}
     */
    (snapshotOpts = {}) => {
      if (hasExitedRef.current || !isMountedRef.current) return false;
      cancelScheduledAutoSave();

      const opts = optionsRef.current;
      if (typeof opts.onAutoSave !== 'function' || typeof opts.buildSnapshot !== 'function') {
        return false;
      }

      const snapshot = opts.buildSnapshot(snapshotOpts);
      if (!snapshot || typeof snapshot !== 'object') return false;

      try {
        opts.onAutoSave(snapshot);
        return true;
      } catch (err) {
        console.warn('[useMiniGameSession] persistNow warning:', err);
        return false;
      }
    },
    [cancelScheduledAutoSave]
  );

  /**
   * Lên lịch lưu phiên có debounce (phục vụ các game cập nhật state liên tục ở Đợt 4C).
   */
  const scheduleAutoSave = useCallback(
    /**
     * @param {Record<string, any>} [snapshotOpts={}]
     * @param {number} [debounceMs=400]
     */
    (snapshotOpts = {}, debounceMs = 400) => {
      if (hasExitedRef.current || !isMountedRef.current) return;
      cancelScheduledAutoSave();

      const safeDelay =
        typeof debounceMs === 'number' && Number.isFinite(debounceMs) && debounceMs >= 0
          ? debounceMs
          : 400;

      autoSaveDebounceTimerRef.current = setTimeout(() => {
        autoSaveDebounceTimerRef.current = null;
        persistNow(snapshotOpts);
      }, safeDelay);
    },
    [cancelScheduledAutoSave, persistNow]
  );

  // ==========================================================================
  // 3. KỶ LUẬT THOÁT NGANG ĐỒNG BỘ 0ms (BACK · END GAME · BEFOREUNLOAD)
  // ==========================================================================

  /**
   * Kiểm tra câu hiện tại đã lộ đề và chưa trả lời hay chưa; nếu có -> ghi lỗi sai,
   * đẩy Túi nháp, đẩy AiMemory và kích hoạt đồng bộ `onExitPenalized` TRƯỚC khi buildSnapshot.
   */
  const applyExitPenalty = useCallback(
    /**
     * @param {string} [exitTag='early_exit']
     * @returns {{ penalized: boolean, skippedTerm: string }}
     */
    (exitTag = 'early_exit') => {
      const opts = optionsRef.current;
      const mode = opts.exitDisciplineMode || 'standard';
      if (mode === 'none') {
        return { penalized: false, skippedTerm: '' };
      }

      const exposed =
        typeof opts.isQuestionExposed === 'function' ? Boolean(opts.isQuestionExposed()) : false;
      const answered =
        typeof opts.isAnswered === 'function' ? Boolean(opts.isAnswered()) : false;

      if (!exposed || answered) {
        return { penalized: false, skippedTerm: '' };
      }

      const ctx =
        typeof opts.getExitPenaltyContext === 'function' ? opts.getExitPenaltyContext() : null;
      if (!ctx || !ctx.currentCard) {
        return { penalized: false, skippedTerm: '' };
      }

      const safeGameType = String(opts.gameType || 'quiz');
      const extraTags = [
        exitTag,
        ...(Array.isArray(ctx.extraTags) ? ctx.extraTags.filter(Boolean) : [])
      ];

      const penalized = handleExitDiscipline({
        isPlaying: true,
        isAnswered: false,
        currentCard: ctx.currentCard,
        rawQuestionData: ctx.rawQuestionData || ctx.currentCard,
        gameType: safeGameType,
        extraTags,
        onLogWrong: opts.onLogWrong,
        addToRetryBag: opts.addToRetryBag
      });

      if (!penalized) {
        return { penalized: false, skippedTerm: '' };
      }

      const skippedTerm = String(ctx.skippedTerm || '').trim();
      if (skippedTerm && opts.historyRef) {
        pushTermToAiMemory(skippedTerm, opts.historyRef);
      }

      if (typeof opts.onExitPenalized === 'function') {
        try {
          opts.onExitPenalized({ exitTag, skippedTerm });
        } catch (err) {
          console.warn('[useMiniGameSession] onExitPenalized warning:', err);
        }
      }

      return { penalized: true, skippedTerm };
    },
    []
  );

  // ==========================================================================
  // 4. CẦU NỐI GHI LỖI SAI, TÚI NHÁP & THU HOẠCH AI CHUẨN HỢP ĐỒNG 2 THAM SỐ
  // ==========================================================================
  const recordMistakeAndRetry = useCallback(
    /**
     * @param {{ mistakeTarget: any, retryPayload?: any, extraTags?: string[] }} params
     */
    ({ mistakeTarget, retryPayload = null, extraTags = [] }) => {
      if (!mistakeTarget && !retryPayload) return;
      const opts = optionsRef.current;
      const safeGameType = String(opts.gameType || 'quiz');

      try {
        if (typeof opts.onLogWrong === 'function' && mistakeTarget) {
          const mistakeCard = createMistakePayload(
            mistakeTarget,
            safeGameType,
            Array.isArray(extraTags) ? extraTags : []
          );
          if (mistakeCard && mistakeCard.term) {
            opts.onLogWrong(mistakeCard);
          }
        }
        if (typeof opts.addToRetryBag === 'function') {
          const payload = retryPayload || mistakeTarget;
          if (payload) {
            opts.addToRetryBag(safeGameType, payload);
          }
        }
      } catch (err) {
        console.warn('[useMiniGameSession] recordMistakeAndRetry warning:', err);
      }
    },
    []
  );

  const removeRetryTerm = useCallback(
    /** @param {string} term */
    (term) => {
      const cleanTerm = String(term || '').trim();
      if (!cleanTerm) return;
      const opts = optionsRef.current;
      if (typeof opts.removeFromRetryBag !== 'function') return;

      try {
        opts.removeFromRetryBag(String(opts.gameType || 'quiz'), cleanTerm);
      } catch {
        // Bỏ qua an toàn
      }
    },
    []
  );

  /**
   * Cầu nối thu hoạch AI duy nhất cho 10/10 Mini-Games:
   * Luôn chuẩn hóa khóa cấp độ `${lang}_level_N` và gọi đúng hợp đồng 2 tham số
   * `onSaveToHarvest(canonicalLevelKey, harvestData)` của `useAiCurator.js`.
   */
  const harvestSafe = useCallback(
    /**
     * @param {{ rawLevel: any, safeLang?: 'en' | 'zh' | string, data: Record<string, any> | null, isRescued?: boolean, isAiGenerated?: boolean }} params
     * @returns {boolean}
     */
    ({ rawLevel, safeLang = 'en', data, isRescued = false, isAiGenerated = true }) => {
      const opts = optionsRef.current;
      if (
        isRescued ||
        isAiGenerated === false ||
        !data ||
        typeof data !== 'object' ||
        typeof opts.onSaveToHarvest !== 'function'
      ) {
        return false;
      }

      const primaryAnchor = String(data.term || data.passage || '').trim();
      if (!primaryAnchor) return false;

      try {
        const canonicalLang = safeLang === 'zh' ? 'zh' : 'en';
        const harvestLevelKey = toCanonicalHarvestLevelKey(rawLevel, canonicalLang);
        opts.onSaveToHarvest(harvestLevelKey, data);
        return true;
      } catch {
        // Không làm gián đoạn luồng game nếu thu hoạch gặp lỗi
        return false;
      }
    },
    []
  );

  // ==========================================================================
  // 5. ĐỒNG HỒ AUTO-SAVE ĐỊNH KỲ & CHỐT CHẶN F5 / ĐÓNG TAB (BEFOREUNLOAD)
  // ==========================================================================
  useEffect(() => {
    if (autoSaveIntervalMs <= 0) return undefined;

    const intervalId = setInterval(() => {
      if (!isMountedRef.current || hasExitedRef.current) return;
      const opts = optionsRef.current;
      if (typeof opts.onAutoSave !== 'function') return;
      if (typeof opts.canPeriodicAutoSave === 'function' && !opts.canPeriodicAutoSave()) {
        return;
      }
      persistNow();
    }, autoSaveIntervalMs);

    return () => clearInterval(intervalId);
  }, [autoSaveIntervalMs, persistNow]);

  useEffect(() => {
    if (!enableBeforeUnload || typeof window === 'undefined') return undefined;

    const handleBeforeUnload = () => {
      if (hasExitedRef.current) return;
      const opts = optionsRef.current;
      const mode = opts.exitDisciplineMode || 'standard';
      if (mode === 'none') return;

      const exposed =
        typeof opts.isQuestionExposed === 'function' ? Boolean(opts.isQuestionExposed()) : false;
      const answered =
        typeof opts.isAnswered === 'function' ? Boolean(opts.isAnswered()) : false;
      if (!exposed || answered) return;

      hasExitedRef.current = true;
      cancelScheduledAutoSave();

      const { penalized, skippedTerm } = applyExitPenalty('tab_close_exit');
      if (!penalized || typeof opts.buildSnapshot !== 'function') return;

      const snapshot = opts.buildSnapshot({ penalizedOnExit: true, skippedTerm });
      if (!snapshot || typeof snapshot !== 'object') return;

      // Ghi đồng bộ trực tiếp xuống fc_game_sessions vì React state không kịp flush khi đóng tab
      try {
        const safeGameType = String(opts.gameType || 'quiz');
        const resolvedConfig =
          typeof opts.getConfig === 'function'
            ? opts.getConfig()
            : opts.configRef?.current || snapshot.config || {};
        const existing = Utils.safeJsonParse('fc_game_sessions', {});
        const safeMap =
          existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};

        Utils.safeLocalStorageSet('fc_game_sessions', {
          ...safeMap,
          [safeGameType]: {
            type: safeGameType,
            timestamp: Date.now(),
            config: resolvedConfig,
            ...snapshot
          }
        });
      } catch {
        // Không chặn trình duyệt đóng tab
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [applyExitPenalty, cancelScheduledAutoSave, enableBeforeUnload]);

  return {
    isMountedRef,
    hasExitedRef,
    markExited,
    persistNow,
    scheduleAutoSave,
    cancelScheduledAutoSave,
    applyExitPenalty,
    recordMistakeAndRetry,
    removeRetryTerm,
    harvestSafe
  };
};