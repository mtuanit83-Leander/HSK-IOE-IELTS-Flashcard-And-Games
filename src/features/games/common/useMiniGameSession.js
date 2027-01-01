// ============================================================================
// FILE: src/features/games/common/useMiniGameSession.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Phương án 2 (Hợp nhất Kho AI)
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 18:22 (GMT+7)
// NHIỆM VỤ: Hook lõi quản lý vòng đời phiên chơi & cầu nối kỷ luật cho 10/10 Mini-Games:
//           Nâng cấp Ver 1.2 (Triệt tiêu 100% Ghi kép `fc_ai_harvest_pool`):
//           1. Giữ nguyên hợp đồng chữ ký `harvestSafe(params)` nhưng ngắt ghi
//              mới vào Kho AI cũ (`fc_ai_harvest_pool`), trả `false` ngay tức
//              thì do toàn bộ câu hỏi AI đã được Auto-Vault 0ms tại
//              `examAiHydrator.js` / `examPassageBuilder.js` vào 6 Kho Đề Chuẩn.
//              Hiệu lực tức thì trên 10/10 Mini-Games với 0 dòng sửa `*Game.jsx`.
//           2. Gỡ import `toCanonicalHarvestLevelKey` (đã chuyển sang
//              `questionBankLegacyMigrator.js` nên giữ sạch `Knip = 0`).
//           3. Bảo toàn 100% cơ chế Chống Gian lận 4 cổng (`early_back`,
//              `early_exit`, `beforeunload`, `unmount_exit` kèm khiên StrictMode
//              `250ms`), chấp nhận cả `ctx.currentCard` lẫn `ctx.mistakeTarget`
//              và toàn bộ hợp đồng Ver 1.1 (`persistNow`, `scheduleAutoSave`,
//              `applyExitPenalty`, `recordMistakeAndRetry`, `removeRetryTerm`).
// ============================================================================

import { useEffect, useRef, useCallback } from 'react';
import { Utils } from '../../../utils/helpers.js';
import { pushTermToAiMemory } from '../../../utils/aiRuntimeUtils.js';
import { createMistakePayload, handleExitDiscipline } from './gameHelpers.js';

/**
 * @typedef {Object} ExitPenaltyContext
 * @property {any} [currentCard] Thẻ/câu hỏi hiện tại chuẩn hóa (ưu tiên hàng đầu)
 * @property {any} [mistakeTarget] Alias tương thích ngược khi caller trả khóa `mistakeTarget`
 * @property {any} [rawQuestionData] Dữ liệu gốc đẩy vào Túi Nháp (`addToRetryBag`)
 * @property {string[]} [extraTags] Nhãn bổ sung ghi vào Sổ tay Lỗi sai
 * @property {string} [skippedTerm] Khóa ngoại ngữ cần né ngay ở lượt đầu khi Resume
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
 * @property {boolean} [enableUnmountPenalty=true]
 * @property {number} [strictModeGuardMs=250]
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
 * Ghi đồng bộ trực tiếp bản chụp phiên chơi xuống `fc_game_sessions[gameType]`
 * thông qua `Utils.safeLocalStorageSet` (sạch Radar R05), phục vụ 2 cổng thoát
 * ngoài luồng React state (`beforeunload` & `unmount_exit`).
 *
 * @param {UseMiniGameSessionOptions} opts
 * @param {Record<string, any>} snapshot
 */
const persistSessionSnapshotToStorage = (opts, snapshot) => {
  if (!snapshot || typeof snapshot !== 'object') return;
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
    // Không chặn luồng thoát hoặc đóng tab nếu bộ nhớ cục bộ gặp giới hạn
  }
};

/**
 * Hook quản lý vòng đời phiên chơi, lưu trữ tự động & kỷ luật thoát ngang 4 cổng.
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
  const strictModeGuardMs =
    typeof safeOptions.strictModeGuardMs === 'number' &&
    Number.isFinite(safeOptions.strictModeGuardMs) &&
    safeOptions.strictModeGuardMs >= 0
      ? safeOptions.strictModeGuardMs
      : 250;

  // ==========================================================================
  // 1. REFS TRẠNG THÁI VÒNG ĐỜI & PHẢN CHIẾU OPTIONS 0ms
  // ==========================================================================
  const isMountedRef = useRef(true);
  const hasExitedRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const autoSaveDebounceTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const optionsRef = useRef(safeOptions);

  // Đồng bộ tức thời (0ms) trong thân render để mọi callback bên dưới luôn ổn định tham chiếu
  optionsRef.current = safeOptions;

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
   * Lên lịch lưu phiên có debounce (phục vụ các game cập nhật state liên tục).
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
  // 3. KỶ LUẬT THOÁT NGANG ĐỒNG BỘ 0ms (BACK · END GAME · UNMOUNT · BEFOREUNLOAD)
  // ==========================================================================

  /**
   * Kiểm tra câu hiện tại đã lộ đề và chưa trả lời hay chưa; nếu có -> ghi lỗi sai,
   * đẩy Túi nháp, đẩy AiMemory và kích hoạt đồng bộ `onExitPenalized` TRƯỚC khi buildSnapshot.
   * Chấp nhận cả `ctx.currentCard` lẫn `ctx.mistakeTarget` để tương thích ngược hoàn toàn.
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
      const resolvedTargetCard = ctx ? ctx.currentCard || ctx.mistakeTarget : null;
      if (!ctx || !resolvedTargetCard) {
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
        currentCard: resolvedTargetCard,
        rawQuestionData: ctx.rawQuestionData || resolvedTargetCard,
        gameType: safeGameType,
        extraTags,
        onLogWrong: opts.onLogWrong,
        addToRetryBag: opts.addToRetryBag
      });

      if (!penalized) {
        return { penalized: false, skippedTerm: '' };
      }

      const skippedTerm = String(
        ctx.skippedTerm ||
          resolvedTargetCard?.question?.term ||
          resolvedTargetCard?.term ||
          ''
      ).trim();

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
  // 4. VÒNG ĐỜI MOUNT / UNMOUNT CHUẨN STRICTMODE + CỔNG PHẠT CHUYỂN TAB SPA
  // ==========================================================================
  useEffect(() => {
    isMountedRef.current = true;
    hasExitedRef.current = false;
    mountedAtRef.current = Date.now();

    return () => {
      cancelScheduledAutoSave();

      const opts = optionsRef.current;
      const aliveMs = Date.now() - mountedAtRef.current;
      const shouldCheckUnmountPenalty =
        !hasExitedRef.current &&
        opts.enableUnmountPenalty !== false &&
        (opts.exitDisciplineMode || 'standard') !== 'none' &&
        aliveMs >= strictModeGuardMs;

      // Đặt isMountedRef = false trước khi gọi onExitPenalized để tránh setState thừa trên component đang unmount
      isMountedRef.current = false;

      if (!shouldCheckUnmountPenalty) return;

      const exposed =
        typeof opts.isQuestionExposed === 'function' ? Boolean(opts.isQuestionExposed()) : false;
      const answered =
        typeof opts.isAnswered === 'function' ? Boolean(opts.isAnswered()) : false;
      if (!exposed || answered) return;

      hasExitedRef.current = true;
      const { penalized, skippedTerm } = applyExitPenalty('unmount_exit');
      if (!penalized || typeof opts.buildSnapshot !== 'function') return;

      const snapshot = opts.buildSnapshot({ penalizedOnExit: true, skippedTerm });
      if (!snapshot || typeof snapshot !== 'object') return;

      // Đồng bộ cả RAM state của GameView/AppContext (nếu còn hoạt động) lẫn localStorage dự phòng
      if (typeof opts.onAutoSave === 'function') {
        try {
          opts.onAutoSave(snapshot);
        } catch {
          // Bỏ qua an toàn khi component cha cũng đang unmount
        }
      }
      persistSessionSnapshotToStorage(opts, snapshot);
    };
  }, [applyExitPenalty, cancelScheduledAutoSave, strictModeGuardMs]);

  // ==========================================================================
  // 5. CẦU NỐI GHI LỖI SAI, TÚI NHÁP & KHÓA GHI KÉP `harvestSafe` (VER 1.2)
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
   * [Ver 1.2 — Zero-Double-Storage Guard]
   * Giữ nguyên hợp đồng chữ ký cho 10/10 Mini-Games (Zero Breaking Changes) nhưng
   * ngừng ghi kép vào Kho AI cũ `fc_ai_harvest_pool` vì 100% câu hỏi AI đã được
   * Auto-Vault 0ms vào 6 Kho Đề Chuẩn (`QuestionBankStore`).
   */
  const harvestSafe = useCallback(
    /**
     * @param {{ rawLevel?: any, safeLang?: 'en' | 'zh' | string, data?: Record<string, any> | null, isRescued?: boolean, isAiGenerated?: boolean }} [_params]
     * @returns {boolean}
     */
    (_params) => {
      void _params;
      return false;
    },
    []
  );

  // ==========================================================================
  // 6. ĐỒNG HỒ AUTO-SAVE ĐỊNH KỲ & CHỐT CHẶN F5 / ĐÓNG TAB (BEFOREUNLOAD)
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
      persistSessionSnapshotToStorage(opts, snapshot);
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