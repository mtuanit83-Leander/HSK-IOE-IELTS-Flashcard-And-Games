// ============================================================================
// FILE: src/features/games/common/useDeckCycleTracker.js
// NGUỒN GỐC: Tầng 5 (Features/Games/Common) — Lõi Dùng Chung Bộ đếm Vòng Thẻ (Single Source of Truth)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 16/12/2026 - 21:41 (GMT+7)
// NHIỆM VỤ: Theo dõi tiến độ hoàn thành từng vòng (Cycle/Round) trong bộ thẻ gốc
//           cho hệ sinh thái Mini-Games (thí điểm trên QuizGame, tái sử dụng 100%
//           cho các game còn lại theo Sổ Nợ Kỹ Thuật):
//           1. 3 hàm Pure JS (`buildDeckTermSet`, `createInitialCycleProgress`,
//              `advanceDeckCycleState`) không phụ thuộc React/DOM, sẵn sàng Unit Test 0ms.
//           2. Chặn 3 lớp: loại trừ tuyệt đối lượt lặp 30% từ Túi Nháp (`isFromRetryBag`),
//              thẻ cứu hộ dự phòng (`isRescued`) và chế độ thuần AI (`ai_pure`).
//           3. Hỗ trợ ghi nhận đơn thẻ (`string`) lẫn đa cặp (`string[]` cho MatchGame).
//           4. Đồng bộ `cycleProgressRef` tức thời 0ms chống Stale Closure khi Auto-Save,
//              tự bắn Toast chúc mừng và nâng số vòng (`round + 1`) khi chạm mốc N/N thẻ.
// ============================================================================

import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { sanitizeCardDeck } from '../../../utils/aiRuntimeUtils.js';
import { normalizeGameTermKey } from './gameHelpers.js';

/**
 * @typedef {Object} DeckCycleProgress
 * @property {number} round Số vòng hiện tại (bắt đầu từ 1)
 * @property {string[]} seenTerms Danh sách khóa NFC các thẻ gốc đã đi qua trong vòng hiện tại
 */

/**
 * @typedef {Object} DeckCycleAdvanceOptions
 * @property {boolean} [enabled=true]
 * @property {string} [sourceMode='card']
 * @property {boolean} [isFromRetryBag=false]
 * @property {boolean} [isRescued=false]
 */

/**
 * @typedef {Object} DeckCycleAdvanceResult
 * @property {DeckCycleProgress} progress Trạng thái vòng mới sau khi cập nhật
 * @property {boolean} advanced Có ghi nhận thêm ít nhất 1 thẻ gốc mới trong vòng hay không
 * @property {number | null} completedRound Số vòng vừa hoàn thành trọn vẹn (N/N), hoặc null nếu chưa hết vòng
 * @property {number} totalCards Tổng số thẻ gốc duy nhất trong bộ thẻ hiện hành
 */

/**
 * @typedef {Object} DeckCycleInfo
 * @property {boolean} enabled Bộ đếm có đang hoạt động (chế độ thẻ cá nhân & có >= 1 thẻ) hay không
 * @property {number} round Số vòng hiện tại (>= 1)
 * @property {number} completedCount Số thẻ gốc đã đi qua trong vòng hiện tại
 * @property {number} totalCards Tổng số thẻ gốc của bộ thẻ hiện tại
 * @property {number} percent Phần trăm hoàn thành vòng hiện tại (0..100)
 * @property {boolean} isRetryCard Câu đang hiển thị là lượt lặp 30% từ Túi Nháp (không cộng tiến độ)
 * @property {boolean} isRescuedCard Câu đang hiển thị là thẻ dự phòng (không cộng tiến độ)
 */

/**
 * @typedef {Object} BuildDeckTermSetOptions
 * @property {string} [dataMode='vocab']
 * @property {((card: any) => string) | undefined} [extractTermFn=undefined]
 */

/**
 * @typedef {Object} UseDeckCycleTrackerOptions
 * @property {any[]} [cards=[]]
 * @property {string} [sourceMode='card']
 * @property {string} [dataMode='vocab']
 * @property {DeckCycleProgress | Record<string, any> | null | undefined} [savedCycle=null]
 * @property {boolean} [enabled=true]
 * @property {((card: any) => string) | undefined} [extractTermFn=undefined]
 * @property {((msg: any, type?: string) => void) | undefined} [showToast=undefined]
 * @property {boolean} [isCurrentFromRetryBag=false]
 * @property {boolean} [isCurrentRescued=false]
 */

/**
 * Trích xuất khóa chuẩn hóa Unicode NFC mặc định từ 1 thẻ (hỗ trợ cả Chế độ Từ vựng & Câu văn).
 *
 * @param {any} card
 * @param {string} [dataMode='vocab']
 * @returns {string}
 */
const extractDefaultCardKey = (card, dataMode = 'vocab') => {
  if (typeof card === 'string') {
    return normalizeGameTermKey(card);
  }
  if (!card || typeof card !== 'object') return '';

  const rawText =
    dataMode === 'sentence' && card.displaySentence && String(card.displaySentence).trim()
      ? card.displaySentence
      : card.term || card.displaySentence || '';
  return normalizeGameTermKey(rawText);
};

/**
 * Kiểm tra nhanh nguồn dữ liệu có phải chế độ thuần AI (`ai_pure` / `ai`) hay không.
 *
 * @param {string} [sourceMode='card']
 * @returns {boolean}
 */
const isPureAiSourceMode = (sourceMode = 'card') => {
  const mode = String(sourceMode || 'card').trim().toLowerCase();
  return mode === 'ai_pure' || mode === 'ai';
};

// ============================================================================
// 1. BA HÀM PURE JS LÕI (0 REACT · 0 DOM · UNIT TEST 0ms)
// ============================================================================

/**
 * Xây dựng tập khóa NFC các thẻ hợp lệ trong bộ thẻ hiện hành (khớp 1:1 với `sanitizeCardDeck`).
 *
 * @param {any[]} [cards=[]]
 * @param {BuildDeckTermSetOptions | ((card: any) => string)} [optionsOrExtractor={}]
 * @returns {Set<string>}
 */
export const buildDeckTermSet = (cards = [], optionsOrExtractor = {}) => {
  /** @type {Set<string>} */
  const termSet = new Set();
  const cleanDeck = sanitizeCardDeck(Array.isArray(cards) ? cards : []);
  if (cleanDeck.length === 0) return termSet;

  const isFn = typeof optionsOrExtractor === 'function';
  const extractor = isFn
    ? optionsOrExtractor
    : optionsOrExtractor && typeof optionsOrExtractor.extractTermFn === 'function'
    ? optionsOrExtractor.extractTermFn
    : null;
  const dataMode =
    !isFn && optionsOrExtractor && typeof optionsOrExtractor.dataMode === 'string'
      ? optionsOrExtractor.dataMode
      : 'vocab';

  for (const card of cleanDeck) {
    const rawKey = extractor ? extractor(card) : extractDefaultCardKey(card, dataMode);
    const normalizedKey = normalizeGameTermKey(rawKey);
    if (normalizedKey) {
      termSet.add(normalizedKey);
    }
  }

  return termSet;
};

/**
 * Khởi tạo hoặc khôi phục an toàn trạng thái vòng từ `savedState.deckCycle`.
 * Tự lọc bỏ các thẻ không còn tồn tại trong bộ thẻ hiện tại và tự mở vòng mới
 * nếu bộ thẻ bị thu gọn khiến số thẻ đã qua chạm ngưỡng tổng số thẻ.
 *
 * @param {DeckCycleProgress | Record<string, any> | null | undefined} savedCycle
 * @param {Set<string>} deckTermSet
 * @returns {DeckCycleProgress}
 */
export const createInitialCycleProgress = (savedCycle, deckTermSet) => {
  const safeSet = deckTermSet instanceof Set ? deckTermSet : new Set();
  const totalCards = safeSet.size;

  const rawRound = Number(savedCycle?.round);
  const safeRound = Number.isInteger(rawRound) && rawRound >= 1 ? rawRound : 1;

  const rawSeen = Array.isArray(savedCycle?.seenTerms) ? savedCycle.seenTerms : [];
  /** @type {Set<string>} */
  const seenSet = new Set();

  for (const item of rawSeen) {
    const key = normalizeGameTermKey(item);
    if (!key) continue;
    if (totalCards > 0 && !safeSet.has(key)) continue;
    seenSet.add(key);
  }

  // Nếu bộ thẻ bị thu gọn trước khi Resume khiến seenSet chạm đủ tổng số thẻ -> tự sang vòng kế tiếp
  if (totalCards > 0 && seenSet.size >= totalCards) {
    return {
      round: safeRound + 1,
      seenTerms: []
    };
  }

  return {
    round: safeRound,
    seenTerms: Array.from(seenSet)
  };
};

/**
 * Cập nhật bất biến tiến độ vòng khi người chơi hoàn thành 1 hoặc nhiều thẻ gốc.
 * Áp dụng chốt chặn 3 lớp: bỏ qua `ai_pure`, lượt lặp 30% từ Túi Nháp (`isFromRetryBag`)
 * và thẻ cứu hộ dự phòng (`isRescued`). Khi chạm mốc N/N thẻ -> trả `completedRound`
 * và tự nâng `round + 1`, đặt lại `seenTerms = []`.
 *
 * @param {DeckCycleProgress | null | undefined} prevProgress
 * @param {string | string[] | null | undefined} completedTermKeys
 * @param {Set<string>} deckTermSet
 * @param {DeckCycleAdvanceOptions} [options={}]
 * @returns {DeckCycleAdvanceResult}
 */
export const advanceDeckCycleState = (
  prevProgress,
  completedTermKeys,
  deckTermSet,
  options = {}
) => {
  const safeSet = deckTermSet instanceof Set ? deckTermSet : new Set();
  const totalCards = safeSet.size;

  const rawRound = Number(prevProgress?.round);
  const currentRound = Number.isInteger(rawRound) && rawRound >= 1 ? rawRound : 1;
  const rawPrevSeen = Array.isArray(prevProgress?.seenTerms) ? prevProgress.seenTerms : [];

  /** @type {Set<string>} */
  const cleanPrevSeenSet = new Set();
  for (const item of rawPrevSeen) {
    const key = normalizeGameTermKey(item);
    if (key && (totalCards === 0 || safeSet.has(key))) {
      cleanPrevSeenSet.add(key);
    }
  }

  /** @type {DeckCycleProgress} */
  const normalizedPrev = {
    round: currentRound,
    seenTerms: Array.from(cleanPrevSeenSet)
  };

  const opts = options && typeof options === 'object' ? options : {};
  const isBlocked =
    opts.enabled === false ||
    isPureAiSourceMode(opts.sourceMode) ||
    Boolean(opts.isFromRetryBag) ||
    Boolean(opts.isRescued) ||
    totalCards <= 0;

  if (isBlocked) {
    return {
      progress: normalizedPrev,
      advanced: false,
      completedRound: null,
      totalCards
    };
  }

  const incomingList = Array.isArray(completedTermKeys)
    ? completedTermKeys
    : completedTermKeys !== null && completedTermKeys !== undefined
    ? [completedTermKeys]
    : [];

  if (incomingList.length === 0) {
    return {
      progress: normalizedPrev,
      advanced: false,
      completedRound: null,
      totalCards
    };
  }

  const beforeSize = cleanPrevSeenSet.size;
  for (const rawTerm of incomingList) {
    const normalizedKey = normalizeGameTermKey(rawTerm);
    if (!normalizedKey) continue;
    if (!safeSet.has(normalizedKey)) continue;
    cleanPrevSeenSet.add(normalizedKey);
  }

  if (cleanPrevSeenSet.size === beforeSize) {
    return {
      progress: normalizedPrev,
      advanced: false,
      completedRound: null,
      totalCards
    };
  }

  // Chạm mốc N/N thẻ của vòng hiện tại -> Khép vòng, bắn tín hiệu completedRound & lên vòng mới
  if (cleanPrevSeenSet.size >= totalCards) {
    return {
      progress: {
        round: currentRound + 1,
        seenTerms: []
      },
      advanced: true,
      completedRound: currentRound,
      totalCards
    };
  }

  return {
    progress: {
      round: currentRound,
      seenTerms: Array.from(cleanPrevSeenSet)
    },
    advanced: true,
    completedRound: null,
    totalCards
  };
};

// ============================================================================
// 2. HOOK DÙNG CHUNG `useDeckCycleTracker` (ĐỒNG BỘ REF 0ms & AUTO-TOAST)
// ============================================================================

/**
 * Hook quản lý tiến độ vòng thẻ cho Mini-Games.
 * - Đồng bộ `cycleProgressRef` tức thời 0ms ngay khi gọi `recordCompletedEntries`
 *   để `buildSessionSnapshot()` / `persistNow()` ở cùng tick luôn lưu đúng tiến độ mới nhất.
 * - Tự động bắn Toast chúc mừng khi hoàn thành 1 vòng bộ thẻ.
 *
 * @param {UseDeckCycleTrackerOptions} [options={}]
 */
export const useDeckCycleTracker = (options = {}) => {
  const {
    cards = [],
    sourceMode = 'card',
    dataMode = 'vocab',
    savedCycle = null,
    enabled = true,
    extractTermFn = undefined,
    showToast = undefined,
    isCurrentFromRetryBag = false,
    isCurrentRescued = false
  } = options;

  const deckTermSet = useMemo(
    () => buildDeckTermSet(cards, { dataMode, extractTermFn }),
    [cards, dataMode, extractTermFn]
  );

  const isEnabled = Boolean(
    enabled && !isPureAiSourceMode(sourceMode) && deckTermSet.size > 0
  );

  const [cycleProgress, setCycleProgress] = useState(() =>
    createInitialCycleProgress(savedCycle, deckTermSet)
  );

  // Refs phản chiếu 0ms chống Stale Closure cho `recordCompletedEntries` & `getCycleSnapshot`
  const cycleProgressRef = useRef(cycleProgress);
  const deckTermSetRef = useRef(deckTermSet);
  const isEnabledRef = useRef(isEnabled);
  const sourceModeRef = useRef(sourceMode);
  const showToastRef = useRef(showToast);

  cycleProgressRef.current = cycleProgress;
  deckTermSetRef.current = deckTermSet;
  isEnabledRef.current = isEnabled;
  sourceModeRef.current = sourceMode;
  showToastRef.current = showToast;

  // Đồng bộ an toàn nếu bộ thẻ thay đổi trong quá trình chơi (chỉ cập nhật khi thực sự lệch)
  useEffect(() => {
    if (deckTermSet.size === 0) return;
    const prev = cycleProgressRef.current;
    const pruned = createInitialCycleProgress(prev, deckTermSet);
    const sameRound = pruned.round === prev.round;
    const sameLength = pruned.seenTerms.length === prev.seenTerms.length;
    const sameOrder =
      sameLength && pruned.seenTerms.every((term, idx) => term === prev.seenTerms[idx]);

    if (!sameRound || !sameOrder) {
      cycleProgressRef.current = pruned;
      setCycleProgress(pruned);
    }
  }, [deckTermSet]);

  /**
   * Ghi nhận 1 hoặc nhiều thẻ gốc đã hoàn thành trong ván chơi hiện tại.
   * Tự động bỏ qua nếu là lượt lặp 30% Túi Nháp (`isFromRetryBag`) hoặc thẻ cứu hộ (`isRescued`).
   */
  const recordCompletedEntries = useCallback(
    /**
     * @param {string | string[] | null | undefined} termOrTerms
     * @param {{ isFromRetryBag?: boolean, isRescued?: boolean }} [meta={}]
     * @returns {DeckCycleAdvanceResult}
     */
    (termOrTerms, meta = {}) => {
      const result = advanceDeckCycleState(
        cycleProgressRef.current,
        termOrTerms,
        deckTermSetRef.current,
        {
          enabled: isEnabledRef.current,
          sourceMode: sourceModeRef.current,
          isFromRetryBag: Boolean(meta?.isFromRetryBag),
          isRescued: Boolean(meta?.isRescued)
        }
      );

      if (result.advanced) {
        // Cập nhật Ref 0ms trước setState để persistNow() ở cùng tick luôn đọc giá trị mới nhất
        cycleProgressRef.current = result.progress;
        setCycleProgress(result.progress);

        if (
          result.completedRound !== null &&
          typeof showToastRef.current === 'function'
        ) {
          try {
            showToastRef.current(
              `🎉 Hoàn thành Vòng ${result.completedRound} (${result.totalCards}/${result.totalCards} thẻ)! Bắt đầu Vòng ${result.progress.round}.`,
              'success'
            );
          } catch (err) {
            console.warn('[useDeckCycleTracker] showToast warning:', err);
          }
        }
      }

      return result;
    },
    []
  );

  /**
   * Đọc bản chụp phẳng, bất biến của tiến độ vòng để lưu vào `fc_game_sessions`.
   */
  const getCycleSnapshot = useCallback(
    /** @returns {DeckCycleProgress | null} */
    () => {
      if (!isEnabledRef.current) return null;
      const current = cycleProgressRef.current;
      return {
        round: current.round,
        seenTerms: Array.isArray(current.seenTerms) ? [...current.seenTerms] : []
      };
    },
    []
  );

  /** @type {DeckCycleInfo} */
  const cycleInfo = useMemo(() => {
    const totalCards = deckTermSet.size;
    const completedCount = isEnabled
      ? Math.min(cycleProgress.seenTerms.length, totalCards)
      : 0;
    const percent =
      isEnabled && totalCards > 0
        ? Math.min(100, Math.round((completedCount / totalCards) * 100))
        : 0;

    return {
      enabled: isEnabled,
      round: cycleProgress.round,
      completedCount,
      totalCards,
      percent,
      isRetryCard: Boolean(isEnabled && isCurrentFromRetryBag),
      isRescuedCard: Boolean(isEnabled && isCurrentRescued)
    };
  }, [
    cycleProgress.round,
    cycleProgress.seenTerms.length,
    deckTermSet.size,
    isCurrentFromRetryBag,
    isCurrentRescued,
    isEnabled
  ]);

  return {
    cycleInfo,
    cycleProgress,
    cycleProgressRef,
    deckTermSet,
    recordCompletedEntries,
    getCycleSnapshot
  };
};