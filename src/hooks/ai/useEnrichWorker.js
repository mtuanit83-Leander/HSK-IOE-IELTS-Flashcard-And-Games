// ============================================================================
// FILE 4/5 (SÓNG 1 - AI SUBMODULE): src/hooks/ai/useEnrichWorker.js
// NGUỒN GỐC: Tách từ src/hooks/useAiLogic.js (Tầng 6 - Block 6.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:44 (GMT+7)
// NHIỆM VỤ: Hook chuyên trách Động cơ Làm giàu Thẻ Đơn luồng 2 Công tắc (V6.0):
//           1. Công tắc 1 (`isAiModeLearn` — PA 1): Chạy ngay 0ms khi vừa bật,
//              Dwell 900ms khi lướt đổi thẻ (0 request rác), cửa sổ [0, +1, +2],
//              Finish-In-Flight trần 20s.
//           2. Công tắc 2 (`isAiEnrichAll` — Continuous Pass Loop): Làm giàu
//              ngầm độc lập hoàn toàn với Next/Prev/Flip/Shuffle/Auto-Play,
//              Vòng lặp Vô hạn (V1 -> V2...), Standby 0% CPU tự thức dậy qua
//              `deckMissingFingerprint`, giãn nhịp vòng trắng tay
//              `5s -> 15s -> 30s -> 60s` (Anti-Burn RPD) & Auto-Stop 0ms khi
//              đổi ngữ cảnh / rời tab Learn / hết Key.
//           3. Cổng Tạm dừng mềm (`Soft-Pause` & `Auto-Resume 1.5s`) nhường
//              luồng cho 5 Modal chắn & mọi tác vụ AI bấm tay (`priority: high`).
//           4. Bảo toàn 100% Vá treo cứng Chrome HSK 2 Lớp 1 (nhận diện thẻ
//              trùng `term` đa âm/đa nghĩa) & Lớp 2 (`ZERO_FREEZE_YIELD_MS = 50ms`),
//              chống cháy Token Delta (F13), StrictMode-safe, Radar 0/0/0/0 & 0 tsc.
// ============================================================================

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ENRICH_COOLDOWN_MS,
  ENRICH_HARD_TIMEOUT_MS,
  SMART_DWELL_MS,
  STAGNANT_BACKOFF_SCHEDULE_MS,
  MAX_ZERO_DELTA_ATTEMPTS,
  GLOBAL_PAUSE_WAIT_MS,
  ZERO_FREEZE_YIELD_MS,
  IDLE_WORKER_STATUS,
  normalizeLearningLang,
  normalizeDataMode,
  normalizeTermKey,
  buildCardProcessingKey,
  computeCardOccurrenceIndex,
  resolveActiveApiKey,
  computeMissingFields,
  getActiveCardsArray,
  getErrorMessage,
  isRequestTimeoutError,
  isAbortError,
  buildDeckContextKey
} from './cardEnrichUtils';

/**
 * @typedef {import('./cardEnrichUtils').EnrichWorkerStatus} EnrichWorkerStatus
 */

/**
 * @typedef {Object} UseEnrichWorkerParams
 * @property {Record<string, any>} core
 * @property {import('react').MutableRefObject<Record<string, any>>} coreRef
 * @property {import('react').MutableRefObject<any>} latestStateRef
 * @property {import('react').MutableRefObject<Set<string>> | null | undefined} processingCardsRef
 * @property {string} [apiKey]
 * @property {number} currentCardIndex
 * @property {(indexOrCardOrEvent: any, silent?: boolean, workerOptions?: Record<string, any>) => Promise<boolean>} handleAiEnrichCard
 * @property {(ms: number, channel?: 'ai' | 'enrich' | 'dwell') => Promise<void>} [cancellableQueueDelay]
 * @property {(channel: 'ai' | 'enrich' | 'dwell' | 'all') => void} [cancelSleepTimersByChannel]
 * @property {import('react').MutableRefObject<number> | null} [interactiveAiCountRef]
 * @property {import('react').MutableRefObject<boolean> | null} [needsResumeCooldownRef]
 * @property {number} [interactiveBusySeq]
 * @property {import('react').MutableRefObject<string | null> | null} [inFlightEnrichKeyRef]
 * @property {import('react').MutableRefObject<boolean> | null} [isMountedRef]
 */

/**
 * Hook quản lý Worker Làm giàu Thẻ Đơn luồng 2 Công tắc (V6.0)
 * @param {UseEnrichWorkerParams} params
 */
export const useEnrichWorker = ({
  core,
  coreRef,
  latestStateRef,
  processingCardsRef,
  apiKey = '',
  currentCardIndex,
  handleAiEnrichCard,
  cancellableQueueDelay: externalCancellableDelay,
  cancelSleepTimersByChannel: externalCancelByChannel,
  interactiveAiCountRef: externalInteractiveCountRef = null,
  needsResumeCooldownRef: externalNeedsResumeCooldownRef = null,
  interactiveBusySeq = 0,
  inFlightEnrichKeyRef = null,
  isMountedRef: externalMountedRef = null
}) => {
  const {
    lang: coreLang,
    dataMode: coreDataMode,
    currentLevel: coreCurrentLevel,
    currentTopic: coreCurrentTopic,
    viewMode: coreViewMode,
    isAiModeLearn: coreIsAiModeLearn = false,
    isAiEnrichAll: coreIsAiEnrichAll = false,
    isStudyingNotebook: coreIsStudyingNotebook = false,
    studySourceName: coreStudySourceName = null,
    showNotebook: coreShowNotebook = false,
    showManual: coreShowManual = false,
    showApiKeyModal: coreShowApiKeyModal = false,
    showSaveLoadModal: coreShowSaveLoadModal = false,
    showLinkManager: coreShowLinkManager = false
  } = core || {};

  // Quản lý vòng đời mount & sleep timer dự phòng để Hook chạy độc lập an toàn trong Unit Test
  const internalMountedRef = useRef(true);
  const internalInteractiveCountRef = useRef(0);
  const internalNeedsResumeCooldownRef = useRef(false);
  /** @type {import('react').MutableRefObject<Set<{ id: ReturnType<typeof setTimeout>, resolve: () => void, channel: 'ai' | 'enrich' | 'dwell' }>>} */
  const internalSleepTimersRef = useRef(new Set());

  const interactiveCountRef =
    externalInteractiveCountRef || internalInteractiveCountRef;
  const resumeCooldownRef =
    externalNeedsResumeCooldownRef || internalNeedsResumeCooldownRef;

  const isHookMounted = useCallback(
    () =>
      externalMountedRef
        ? Boolean(externalMountedRef.current)
        : Boolean(internalMountedRef.current),
    [externalMountedRef]
  );

  // Hủy tức thì các timer ngủ đông theo kênh ('ai' | 'enrich' | 'dwell' | 'all')
  const cancelSleepByChannel = useCallback(
    /** @param {'ai' | 'enrich' | 'dwell' | 'all'} channel */
    (channel) => {
      if (typeof externalCancelByChannel === 'function') {
        externalCancelByChannel(channel);
        return;
      }
      const entries = Array.from(internalSleepTimersRef.current);
      entries.forEach((entry) => {
        if (channel === 'all' || entry.channel === channel) {
          clearTimeout(entry.id);
          internalSleepTimersRef.current.delete(entry);
          entry.resolve();
        }
      });
    },
    [externalCancelByChannel]
  );

  // Hàm ngủ có thể hủy tức thì theo kênh hoặc khi Unmount (0 TS2810)
  const sleepByChannel = useCallback(
    /**
     * @param {number} ms
     * @param {'ai' | 'enrich' | 'dwell'} [channel='enrich']
     * @returns {Promise<void>}
     */
    (ms, channel = 'enrich') => {
      if (typeof externalCancellableDelay === 'function') {
        return externalCancellableDelay(ms, channel);
      }
      if (!isHookMounted() || ms <= 0) return Promise.resolve();
      return /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          /** @type {{ id: ReturnType<typeof setTimeout>, resolve: () => void, channel: 'ai' | 'enrich' | 'dwell' }} */
          const entry = {
            id: /** @type {any} */ (null),
            resolve: () => {},
            channel
          };
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(entry.id);
            internalSleepTimersRef.current.delete(entry);
            resolve(undefined);
          };
          entry.resolve = done;
          entry.id = setTimeout(done, ms);
          internalSleepTimersRef.current.add(entry);
        })
      );
    },
    [externalCancellableDelay, isHookMounted]
  );

  // ==========================================================================
  // STATE & REFS ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG 2 CÔNG TẮC (V6.0)
  // ==========================================================================
  const [enrichWorkerStatus, setEnrichWorkerStatus] = useState(
    /** @type {EnrichWorkerStatus} */ (IDLE_WORKER_STATUS)
  );

  // Cổng Tạm dừng mềm (Soft-Pause Gate): 5 Modal chắn mở hoặc đang có AI bấm tay
  const isModalBlockingWorker = Boolean(
    coreShowNotebook ||
      coreShowManual ||
      coreShowApiKeyModal ||
      coreShowSaveLoadModal ||
      coreShowLinkManager
  );
  const isModalBlockingRef = useRef(isModalBlockingWorker);
  isModalBlockingRef.current = isModalBlockingWorker;

  const isSoftPausedNow = useCallback(
    () =>
      Boolean(
        isModalBlockingRef.current || (interactiveCountRef.current || 0) > 0
      ),
    [interactiveCountRef]
  );

  const getPauseReasonNow = useCallback(() => {
    if (coreRef?.current?.showNotebook) return 'notebook';
    if (isModalBlockingRef.current) return 'modal';
    if ((interactiveCountRef.current || 0) > 0) return 'interactive';
    return '';
  }, [coreRef, interactiveCountRef]);

  // Trạng thái nội bộ Worker Đơn luồng
  const isWorkerRunningRef = useRef(false);
  const workerSessionRef = useRef(0);
  /** @type {import('react').MutableRefObject<AbortController | null>} */
  const bgAbortControllerRef = useRef(null);

  // Bộ nhớ theo vòng cho Công tắc 2 (Vòng lặp Vô hạn) & Công tắc 1 (PA 1)
  const passNumberRef = useRef(1);
  const passSuccessCountRef = useRef(0);
  const stagnantPassCountRef = useRef(0);
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const passSkippedRef = useRef(new Set());
  /** @type {import('react').MutableRefObject<Set<string>>} */
  const smartSkippedRef = useRef(new Set());

  // [F13] Chống cháy Token cho trường không thể sinh (VD: sinoViet cho "KTV")
  /** @type {import('react').MutableRefObject<Map<string, number>>} */
  const zeroDeltaAttemptsRef = useRef(new Map());
  /** @type {import('react').MutableRefObject<Map<string, string>>} */
  const unfillableSignatureRef = useRef(new Map());

  // [PA 1] Quản lý Dwell 900ms khi đổi thẻ (0ms khi vừa bật Công tắc 1)
  const smartDwellUntilRef = useRef(0);
  const prevSmartModeRef = useRef(false);
  const prevSmartIndexRef = useRef(currentCardIndex);

  // Phát hiện đổi ngữ cảnh để Auto-Stop Công tắc 2 (KHÔNG tính isShuffle)
  const deckContextKey = buildDeckContextKey(
    coreLang,
    coreDataMode,
    coreCurrentLevel,
    coreCurrentTopic,
    coreIsStudyingNotebook,
    coreStudySourceName
  );
  const prevDeckContextKeyRef = useRef(deckContextKey);
  const prevSoftPausedRef = useRef(false);

  // Helper cập nhật status nhẹ (bỏ qua re-render thừa nếu mọi trường giống hệt)
  const updateWorkerStatus = useCallback(
    /** @param {Partial<EnrichWorkerStatus>} patch */
    (patch) => {
      if (!isHookMounted()) return;
      setEnrichWorkerStatus((prev) => {
        const next = { ...prev, ...patch };
        if (
          prev.status === next.status &&
          prev.mode === next.mode &&
          prev.passNumber === next.passNumber &&
          prev.completedCount === next.completedCount &&
          prev.totalCount === next.totalCount &&
          prev.skippedInPassCount === next.skippedInPassCount &&
          prev.currentTerm === next.currentTerm &&
          prev.waitSec === next.waitSec &&
          prev.pauseReason === next.pauseReason
        ) {
          return prev;
        }
        return next;
      });
    },
    [isHookMounted]
  );

  // Kiểm tra 1 thẻ có đang bị khóa unfillable (F13) với đúng tập trường thiếu hiện tại hay không
  const isCardUnfillableNow = useCallback(
    /**
     * @param {string} cardKey
     * @param {string[]} missingFields
     * @returns {boolean}
     */
    (cardKey, missingFields) => {
      const savedSig = unfillableSignatureRef.current.get(cardKey);
      if (!savedSig) return false;
      const currentSig = missingFields.join(',');
      if (savedSig !== currentSig) {
        // Người dùng vừa xóa thêm trường khác -> tự động mở khóa để làm giàu lại!
        unfillableSignatureRef.current.delete(cardKey);
        zeroDeltaAttemptsRef.current.delete(cardKey);
        return false;
      }
      return true;
    },
    []
  );

  // Dọn dẹp toàn bộ AbortController & timer kênh Worker khi unmount (StrictMode-safe)
  useEffect(() => {
    internalMountedRef.current = true;
    return () => {
      internalMountedRef.current = false;
      workerSessionRef.current += 1;
      isWorkerRunningRef.current = false;
      if (bgAbortControllerRef.current) {
        try {
          bgAbortControllerRef.current.abort('Component unmounted');
        } catch {
          // Bỏ qua lỗi abort an toàn
        }
        bgAbortControllerRef.current = null;
      }
      cancelSleepByChannel('dwell');
      cancelSleepByChannel('enrich');
    };
  }, [cancelSleepByChannel]);

  // Helper thống kê nhanh tiến độ bộ thẻ hiện tại (O(N), < 0.5ms, hỗ trợ thẻ trùng `term`)
  const inspectDeckProgress = useCallback(() => {
    const liveCore = coreRef?.current || {};
    const liveState = { ...liveCore, ...(latestStateRef?.current || {}) };
    const activeCards = getActiveCardsArray(liveState);
    const reqLang = normalizeLearningLang(liveCore.lang ?? liveState.lang);
    const reqMode = normalizeDataMode(liveCore.dataMode ?? liveState.dataMode);

    let missingCount = 0;
    let enrichableCount = 0;
    /** @type {{ card: any, cardIndex: number, cardKey: string, missing: string[] } | null} */
    let firstUnskippedMissingCard = null;
    /** @type {Map<string, number>} */
    const seenBaseSigCounts = new Map();

    for (let i = 0; i < activeCards.length; i++) {
      const card = activeCards[i];
      if (!card?.term) continue;

      const baseSig = buildCardProcessingKey(reqLang, reqMode, card, 0);
      const occIdx = seenBaseSigCounts.get(baseSig) || 0;
      seenBaseSigCounts.set(baseSig, occIdx + 1);

      const missing = computeMissingFields(card, reqLang, reqMode);
      if (missing.length === 0) continue;

      const cardKey = buildCardProcessingKey(reqLang, reqMode, card, occIdx);
      if (isCardUnfillableNow(cardKey, missing)) continue;

      missingCount += 1;
      enrichableCount += 1;
      if (!firstUnskippedMissingCard && !passSkippedRef.current.has(cardKey)) {
        firstUnskippedMissingCard = { card, cardIndex: i, cardKey, missing };
      }
    }

    const totalCount = activeCards.length;
    const completedCount = Math.max(0, totalCount - missingCount);

    return {
      activeCards,
      reqLang,
      reqMode,
      totalCount,
      completedCount,
      missingCount,
      enrichableCount,
      firstUnskippedMissingCard
    };
  }, [coreRef, isCardUnfillableNow, latestStateRef]);

  // Chữ ký tổng hợp số thẻ & số trường thiếu để đánh thức Standby ngay khi thêm/sửa thẻ (F16)
  const activeDeckList = getActiveCardsArray(core);
  const deckMissingFingerprint = useMemo(() => {
    const safeLang = normalizeLearningLang(coreLang);
    const safeMode = normalizeDataMode(coreDataMode);
    let missingCards = 0;
    let totalMissingFields = 0;
    let firstMissingTerm = '';

    for (let i = 0; i < activeDeckList.length; i++) {
      const card = activeDeckList[i];
      if (!card?.term) continue;
      const missing = computeMissingFields(card, safeLang, safeMode);
      if (missing.length > 0) {
        missingCards += 1;
        totalMissingFields += missing.length;
        if (!firstMissingTerm) {
          firstMissingTerm = `${i}:${normalizeTermKey(card.term)}`;
        }
      }
    }

    return `${activeDeckList.length}|${missingCards}|${totalMissingFields}|${firstMissingTerm}`;
  }, [activeDeckList, coreDataMode, coreLang]);

  // Helper đếm ngược từng giây cho pha Backoff (5s -> 15s -> 30s -> 60s), hủy tức thì 0ms
  const waitWithCountdown = useCallback(
    /**
     * @param {number} totalMs
     * @param {number} sessionId
     * @param {'all' | 'smart'} mode
     * @param {number} completedCount
     * @param {number} totalCount
     */
    async (totalMs, sessionId, mode, completedCount, totalCount) => {
      const deadline = Date.now() + totalMs;
      while (
        isHookMounted() &&
        workerSessionRef.current === sessionId &&
        !isSoftPausedNow()
      ) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const sec = Math.max(1, Math.ceil(remaining / 1000));
        updateWorkerStatus({
          status: 'backoff',
          mode,
          passNumber: passNumberRef.current,
          completedCount,
          totalCount,
          skippedInPassCount: passSkippedRef.current.size,
          currentTerm: '',
          waitSec: sec,
          pauseReason: ''
        });
        const stepMs = Math.min(1000, remaining);
        await sleepByChannel(stepMs, 'enrich');
      }
    },
    [isHookMounted, isSoftPausedNow, sleepByChannel, updateWorkerStatus]
  );

  // Vòng lặp Worker Đơn luồng Duy nhất (phục vụ cả Công tắc 2 `all` lẫn Công tắc 1 `smart`)
  const runEnrichWorker = useCallback(async () => {
    if (isWorkerRunningRef.current) return;
    isWorkerRunningRef.current = true;
    const sessionId = ++workerSessionRef.current;

    const getActiveWorkerMode = () => {
      const liveCore = coreRef?.current || {};
      if (liveCore.viewMode !== 'learn') return 'none';
      if (!resolveActiveApiKey(liveCore.apiKey ?? apiKey)) return 'none';
      if (liveCore.isAiEnrichAll) return 'all';
      if (liveCore.isAiModeLearn) return 'smart';
      return 'none';
    };

    try {
      while (isHookMounted() && workerSessionRef.current === sessionId) {
        const mode = getActiveWorkerMode();
        if (mode === 'none') {
          updateWorkerStatus(IDLE_WORKER_STATUS);
          break;
        }

        // BƯỚC 0: KIỂM TRA CỔNG SOFT-PAUSE (Modal chắn mở hoặc đang có AI bấm tay)
        if (isSoftPausedNow()) {
          const snap = inspectDeckProgress();
          updateWorkerStatus({
            status: 'paused',
            mode,
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: '',
            waitSec: 0,
            pauseReason: getPauseReasonNow()
          });
          break;
        }

        // Nếu vừa kết thúc tác vụ tương tác / đóng Modal chắn -> nghỉ 1.5s làm nguội trước khi chạy tiếp
        if (resumeCooldownRef.current) {
          resumeCooldownRef.current = false;
          const snap = inspectDeckProgress();
          updateWorkerStatus({
            status: 'cooldown',
            mode,
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: '',
            waitSec: ENRICH_COOLDOWN_MS / 1000,
            pauseReason: ''
          });
          await sleepByChannel(ENRICH_COOLDOWN_MS, 'enrich');
          continue;
        }

        // ====================================================================
        // NHÁNH A: CÔNG TẮC 2 (`all`) — LÀM GIÀU NGẦM VÒNG LẶP VÔ HẠN (V6.0)
        // ====================================================================
        if (mode === 'all') {
          const snap = inspectDeckProgress();
          if (snap.totalCount === 0) {
            updateWorkerStatus({
              status: 'standby',
              mode: 'all',
              passNumber: passNumberRef.current,
              completedCount: 0,
              totalCount: 0,
              skippedInPassCount: 0,
              currentTerm: '',
              waitSec: 0,
              pauseReason: ''
            });
            break;
          }

          const target = snap.firstUnskippedMissingCard;

          if (!target) {
            if (snap.enrichableCount === 0) {
              passSkippedRef.current.clear();
              stagnantPassCountRef.current = 0;
              passSuccessCountRef.current = 0;
              updateWorkerStatus({
                status: 'standby',
                mode: 'all',
                passNumber: passNumberRef.current,
                completedCount: snap.totalCount,
                totalCount: snap.totalCount,
                skippedInPassCount: 0,
                currentTerm: '',
                waitSec: 0,
                pauseReason: ''
              });
              break;
            }

            const hadProgressInPass = passSuccessCountRef.current > 0;
            passSkippedRef.current.clear();
            passNumberRef.current += 1;
            passSuccessCountRef.current = 0;

            if (hadProgressInPass) {
              stagnantPassCountRef.current = 0;
              updateWorkerStatus({
                status: 'cooldown',
                mode: 'all',
                passNumber: passNumberRef.current,
                completedCount: snap.completedCount,
                totalCount: snap.totalCount,
                skippedInPassCount: 0,
                currentTerm: '',
                waitSec: ENRICH_COOLDOWN_MS / 1000,
                pauseReason: ''
              });
              await sleepByChannel(ENRICH_COOLDOWN_MS, 'enrich');
            } else {
              const backoffIdx = Math.min(
                stagnantPassCountRef.current,
                STAGNANT_BACKOFF_SCHEDULE_MS.length - 1
              );
              const backoffMs = STAGNANT_BACKOFF_SCHEDULE_MS[backoffIdx];
              stagnantPassCountRef.current += 1;
              await waitWithCountdown(
                backoffMs,
                sessionId,
                'all',
                snap.completedCount,
                snap.totalCount
              );
            }
            continue;
          }

          updateWorkerStatus({
            status: 'enriching',
            mode: 'all',
            passNumber: passNumberRef.current,
            completedCount: snap.completedCount,
            totalCount: snap.totalCount,
            skippedInPassCount: passSkippedRef.current.size,
            currentTerm: target.card.term,
            waitSec: 0,
            pauseReason: ''
          });

          const controller = new AbortController();
          bgAbortControllerRef.current = controller;
          let deltaImproved = false;
          let remainingAfterCount = target.missing.length;
          let shouldCooldownAfter = false;
          let hitGlobalPause = false;
          let yieldedInIteration = false;

          try {
            const apiHit = await handleAiEnrichCard(target.card, true, {
              lang: snap.reqLang,
              dataMode: snap.reqMode,
              cardIndex: target.cardIndex,
              targetCard: target.card,
              cardKey: target.cardKey,
              signal: controller.signal,
              timeoutMs: ENRICH_HARD_TIMEOUT_MS,
              onDeltaEvaluated: ({ beforeMissing, afterMissing }) => {
                remainingAfterCount = Array.isArray(afterMissing)
                  ? afterMissing.length
                  : 0;
                deltaImproved =
                  remainingAfterCount <
                  (Array.isArray(beforeMissing) ? beforeMissing.length : 0);
              }
            });

            if (apiHit) {
              shouldCooldownAfter = true;
              if (remainingAfterCount === 0 || deltaImproved) {
                passSuccessCountRef.current += 1;
                stagnantPassCountRef.current = 0;
                zeroDeltaAttemptsRef.current.delete(target.cardKey);
              } else {
                const attempts =
                  (zeroDeltaAttemptsRef.current.get(target.cardKey) || 0) + 1;
                zeroDeltaAttemptsRef.current.set(target.cardKey, attempts);
                passSkippedRef.current.add(target.cardKey);
                if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                  unfillableSignatureRef.current.set(
                    target.cardKey,
                    target.missing.join(',')
                  );
                }
              }
            } else {
              passSkippedRef.current.add(target.cardKey);
              if (!processingCardsRef?.current?.has(target.cardKey)) {
                const attempts =
                  (zeroDeltaAttemptsRef.current.get(target.cardKey) || 0) + 1;
                zeroDeltaAttemptsRef.current.set(target.cardKey, attempts);
                if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                  unfillableSignatureRef.current.set(
                    target.cardKey,
                    target.missing.join(',')
                  );
                }
              }
              await sleepByChannel(ZERO_FREEZE_YIELD_MS, 'enrich');
              yieldedInIteration = true;
            }
          } catch (err) {
            if (
              isAbortError(err) ||
              workerSessionRef.current !== sessionId ||
              getActiveWorkerMode() !== 'all'
            ) {
              break;
            }

            const errMsg = getErrorMessage(err);
            if (errMsg.includes('GLOBAL_PAUSE')) {
              hitGlobalPause = true;
            } else {
              passSkippedRef.current.add(target.cardKey);
              shouldCooldownAfter = true;
              console.warn(
                `[Enrich All V${passNumberRef.current}] Bỏ qua tạm thẻ "${
                  target.card.term
                }" (${
                  isRequestTimeoutError(err) ? 'Timeout > 20s' : errMsg
                }) — sẽ thử lại ở vòng sau.`
              );
            }
          } finally {
            if (bgAbortControllerRef.current === controller) {
              bgAbortControllerRef.current = null;
            }
          }

          if (
            !isHookMounted() ||
            workerSessionRef.current !== sessionId ||
            getActiveWorkerMode() !== 'all'
          ) {
            break;
          }

          if (isSoftPausedNow()) {
            continue;
          }

          if (hitGlobalPause) {
            const afterSnap = inspectDeckProgress();
            await waitWithCountdown(
              GLOBAL_PAUSE_WAIT_MS,
              sessionId,
              'all',
              afterSnap.completedCount,
              afterSnap.totalCount
            );
            continue;
          }

          if (shouldCooldownAfter) {
            const afterSnap = inspectDeckProgress();
            updateWorkerStatus({
              status: 'cooldown',
              mode: 'all',
              passNumber: passNumberRef.current,
              completedCount: afterSnap.completedCount,
              totalCount: afterSnap.totalCount,
              skippedInPassCount: passSkippedRef.current.size,
              currentTerm: '',
              waitSec: ENRICH_COOLDOWN_MS / 1000,
              pauseReason: ''
            });
            await sleepByChannel(ENRICH_COOLDOWN_MS, 'enrich');
          } else if (!yieldedInIteration) {
            await sleepByChannel(ZERO_FREEZE_YIELD_MS, 'enrich');
          }
          continue;
        }

        // ====================================================================
        // NHÁNH B: CHỈ CÔNG TẮC 1 (`smart`) — PA 1 (DWELL 900ms + FINISH-IN-FLIGHT)
        // ====================================================================
        const liveCore = coreRef?.current || {};
        const liveState = { ...liveCore, ...(latestStateRef?.current || {}) };
        const activeCards = getActiveCardsArray(liveState);
        if (activeCards.length === 0) {
          updateWorkerStatus({
            ...IDLE_WORKER_STATUS,
            mode: 'smart',
            status: 'idle'
          });
          break;
        }

        const remainingDwellMs = smartDwellUntilRef.current - Date.now();
        if (remainingDwellMs > 0) {
          updateWorkerStatus({
            status: 'dwell',
            mode: 'smart',
            passNumber: 1,
            completedCount: 0,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: 0,
            pauseReason: ''
          });
          await sleepByChannel(remainingDwellMs, 'dwell');
          continue;
        }

        const reqLang = normalizeLearningLang(liveCore.lang ?? liveState.lang);
        const reqMode = normalizeDataMode(
          liveCore.dataMode ?? liveState.dataMode
        );
        const liveIndex =
          typeof liveState.currentCardIndex === 'number' &&
          liveState.currentCardIndex >= 0 &&
          liveState.currentCardIndex < activeCards.length
            ? liveState.currentCardIndex
            : 0;

        /** @type {{ card: any, cardIndex: number, cardKey: string, missing: string[] } | null} */
        let smartTarget = null;
        const lookahead = Math.min(2, activeCards.length - 1);
        for (let offset = 0; offset <= lookahead; offset++) {
          const candidateIdx = (liveIndex + offset) % activeCards.length;
          const candidateCard = activeCards[candidateIdx];
          if (!candidateCard?.term) continue;

          const missing = computeMissingFields(candidateCard, reqLang, reqMode);
          if (missing.length === 0) continue;

          const occIdx = computeCardOccurrenceIndex(
            activeCards,
            candidateIdx,
            reqLang,
            reqMode
          );
          const cardKey = buildCardProcessingKey(
            reqLang,
            reqMode,
            candidateCard,
            occIdx
          );
          if (smartSkippedRef.current.has(cardKey)) continue;
          if (isCardUnfillableNow(cardKey, missing)) continue;

          smartTarget = {
            card: candidateCard,
            cardIndex: candidateIdx,
            cardKey,
            missing
          };
          break;
        }

        if (!smartTarget) {
          updateWorkerStatus({
            status: 'idle',
            mode: 'smart',
            passNumber: 1,
            completedCount: activeCards.length,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: 0,
            pauseReason: ''
          });
          break;
        }

        updateWorkerStatus({
          status: 'enriching',
          mode: 'smart',
          passNumber: 1,
          completedCount: 0,
          totalCount: activeCards.length,
          skippedInPassCount: 0,
          currentTerm: smartTarget.card.term,
          waitSec: 0,
          pauseReason: ''
        });

        const smartController = new AbortController();
        bgAbortControllerRef.current = smartController;
        let smartShouldCooldown = false;
        let smartHitGlobalPause = false;
        let smartDeltaImproved = false;
        let smartRemainingAfter = smartTarget.missing.length;
        let smartYieldedInIteration = false;

        try {
          const apiHit = await handleAiEnrichCard(smartTarget.card, true, {
            lang: reqLang,
            dataMode: reqMode,
            cardIndex: smartTarget.cardIndex,
            targetCard: smartTarget.card,
            cardKey: smartTarget.cardKey,
            signal: smartController.signal,
            timeoutMs: ENRICH_HARD_TIMEOUT_MS,
            onDeltaEvaluated: ({ beforeMissing, afterMissing }) => {
              smartRemainingAfter = Array.isArray(afterMissing)
                ? afterMissing.length
                : 0;
              smartDeltaImproved =
                smartRemainingAfter <
                (Array.isArray(beforeMissing) ? beforeMissing.length : 0);
            }
          });

          if (apiHit) {
            smartShouldCooldown = true;
            if (smartRemainingAfter === 0 || smartDeltaImproved) {
              zeroDeltaAttemptsRef.current.delete(smartTarget.cardKey);
            } else {
              const attempts =
                (zeroDeltaAttemptsRef.current.get(smartTarget.cardKey) || 0) +
                1;
              zeroDeltaAttemptsRef.current.set(smartTarget.cardKey, attempts);
              smartSkippedRef.current.add(smartTarget.cardKey);
              if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                unfillableSignatureRef.current.set(
                  smartTarget.cardKey,
                  smartTarget.missing.join(',')
                );
              }
            }
          } else {
            smartSkippedRef.current.add(smartTarget.cardKey);
            if (!processingCardsRef?.current?.has(smartTarget.cardKey)) {
              const attempts =
                (zeroDeltaAttemptsRef.current.get(smartTarget.cardKey) || 0) +
                1;
              zeroDeltaAttemptsRef.current.set(smartTarget.cardKey, attempts);
              if (attempts >= MAX_ZERO_DELTA_ATTEMPTS) {
                unfillableSignatureRef.current.set(
                  smartTarget.cardKey,
                  smartTarget.missing.join(',')
                );
              }
            }
            await sleepByChannel(ZERO_FREEZE_YIELD_MS, 'enrich');
            smartYieldedInIteration = true;
          }
        } catch (err) {
          if (
            isAbortError(err) ||
            workerSessionRef.current !== sessionId ||
            getActiveWorkerMode() !== 'smart'
          ) {
            break;
          }

          const errMsg = getErrorMessage(err);
          if (errMsg.includes('GLOBAL_PAUSE')) {
            smartHitGlobalPause = true;
          } else {
            smartSkippedRef.current.add(smartTarget.cardKey);
            smartShouldCooldown = true;
            console.warn(
              `[Enrich Smart] Bỏ qua thẻ "${smartTarget.card.term}" (${
                isRequestTimeoutError(err) ? 'Timeout > 20s' : errMsg
              }).`
            );
          }
        } finally {
          if (bgAbortControllerRef.current === smartController) {
            bgAbortControllerRef.current = null;
          }
        }

        if (
          !isHookMounted() ||
          workerSessionRef.current !== sessionId ||
          getActiveWorkerMode() !== 'smart'
        ) {
          break;
        }

        if (isSoftPausedNow()) continue;

        if (smartHitGlobalPause) {
          await waitWithCountdown(
            GLOBAL_PAUSE_WAIT_MS,
            sessionId,
            'smart',
            0,
            activeCards.length
          );
          continue;
        }

        if (smartShouldCooldown) {
          updateWorkerStatus({
            status: 'cooldown',
            mode: 'smart',
            passNumber: 1,
            completedCount: 0,
            totalCount: activeCards.length,
            skippedInPassCount: 0,
            currentTerm: '',
            waitSec: ENRICH_COOLDOWN_MS / 1000,
            pauseReason: ''
          });
          await sleepByChannel(ENRICH_COOLDOWN_MS, 'enrich');
        } else if (!smartYieldedInIteration) {
          await sleepByChannel(ZERO_FREEZE_YIELD_MS, 'enrich');
        }
      }
    } finally {
      isWorkerRunningRef.current = false;
    }
  }, [
    apiKey,
    coreRef,
    getPauseReasonNow,
    handleAiEnrichCard,
    inspectDeckProgress,
    isCardUnfillableNow,
    isHookMounted,
    isSoftPausedNow,
    latestStateRef,
    processingCardsRef,
    resumeCooldownRef,
    sleepByChannel,
    updateWorkerStatus,
    waitWithCountdown
  ]);

  // Helper dừng sạch Worker ngầm & xóa bộ đếm vòng (khi tắt công tắc hoặc đổi ngữ cảnh)
  const stopEnrichWorkerNow = useCallback(
    /** @param {string} reason */
    (reason) => {
      workerSessionRef.current += 1;
      if (bgAbortControllerRef.current) {
        try {
          bgAbortControllerRef.current.abort(reason);
        } catch {
          // Bỏ qua lỗi abort an toàn
        }
        bgAbortControllerRef.current = null;
      }
      cancelSleepByChannel('dwell');
      cancelSleepByChannel('enrich');
      passNumberRef.current = 1;
      passSuccessCountRef.current = 0;
      stagnantPassCountRef.current = 0;
      passSkippedRef.current.clear();
      smartSkippedRef.current.clear();
      resumeCooldownRef.current = false;
      updateWorkerStatus(IDLE_WORKER_STATUS);
    },
    [cancelSleepByChannel, resumeCooldownRef, updateWorkerStatus]
  );

  // [V6.0 AUTO-STOP] Tự động tắt Công tắc 2 & làm sạch bộ nhớ vòng khi đổi ngữ cảnh / rời tab Learn / hết Key
  const hasEffectiveApiKey = Boolean(resolveActiveApiKey(apiKey));
  useEffect(() => {
    const contextChanged = prevDeckContextKeyRef.current !== deckContextKey;
    prevDeckContextKeyRef.current = deckContextKey;

    if (contextChanged) {
      zeroDeltaAttemptsRef.current.clear();
      unfillableSignatureRef.current.clear();
      stopEnrichWorkerNow('Deck context changed');
      if (
        coreRef?.current?.isAiEnrichAll &&
        typeof coreRef?.current?.setIsAiEnrichAll === 'function'
      ) {
        coreRef.current.setIsAiEnrichAll(false);
      }
      return;
    }

    if (
      coreIsAiEnrichAll &&
      (coreViewMode !== 'learn' || !hasEffectiveApiKey)
    ) {
      stopEnrichWorkerNow('Left learn view or missing API key');
      if (typeof coreRef?.current?.setIsAiEnrichAll === 'function') {
        coreRef.current.setIsAiEnrichAll(false);
      }
    }
  }, [
    coreIsAiEnrichAll,
    coreRef,
    coreViewMode,
    deckContextKey,
    hasEffectiveApiKey,
    stopEnrichWorkerNow
  ]);

  // [V6.0 SOFT-PAUSE GATE] Theo dõi đóng/mở 5 Modal chắn (Notebook, Manual, ApiKey, SaveLoad, LinkManager)
  useEffect(() => {
    const wasPaused = prevSoftPausedRef.current;
    const nowPaused =
      isModalBlockingWorker || (interactiveCountRef.current || 0) > 0;
    prevSoftPausedRef.current = nowPaused;

    if (nowPaused && !wasPaused) {
      cancelSleepByChannel('dwell');
      cancelSleepByChannel('enrich');
      const liveCore = coreRef?.current || {};
      const activeMode = liveCore.isAiEnrichAll
        ? 'all'
        : liveCore.isAiModeLearn
        ? 'smart'
        : 'none';
      if (activeMode !== 'none' && !inFlightEnrichKeyRef?.current) {
        const snap = inspectDeckProgress();
        updateWorkerStatus({
          status: 'paused',
          mode: activeMode,
          passNumber: passNumberRef.current,
          completedCount: snap.completedCount,
          totalCount: snap.totalCount,
          skippedInPassCount: passSkippedRef.current.size,
          currentTerm: '',
          waitSec: 0,
          pauseReason: getPauseReasonNow()
        });
      }
    } else if (!nowPaused && wasPaused) {
      resumeCooldownRef.current = true;
    }
  }, [
    cancelSleepByChannel,
    coreRef,
    getPauseReasonNow,
    inFlightEnrichKeyRef,
    inspectDeckProgress,
    interactiveBusySeq,
    interactiveCountRef,
    isModalBlockingWorker,
    resumeCooldownRef,
    updateWorkerStatus
  ]);

  // [V6.0 EFFECT ĐIỀU PHỐI TRUNG TÂM] Khởi động / Đánh thức / Dừng Worker Đơn luồng
  useEffect(() => {
    const isAllActive = Boolean(
      coreViewMode === 'learn' && coreIsAiEnrichAll && hasEffectiveApiKey
    );
    const isSmartActive = Boolean(
      coreViewMode === 'learn' &&
        !isAllActive &&
        coreIsAiModeLearn &&
        hasEffectiveApiKey
    );

    if (!isAllActive && !isSmartActive) {
      prevSmartModeRef.current = false;
      prevSmartIndexRef.current = currentCardIndex;
      stopEnrichWorkerNow('User toggled off AI enrich');
      return undefined;
    }

    if (isSmartActive) {
      const justTurnedOnSmart = !prevSmartModeRef.current;
      const indexChanged = prevSmartIndexRef.current !== currentCardIndex;

      if (justTurnedOnSmart) {
        smartDwellUntilRef.current = 0;
        smartSkippedRef.current.clear();
      } else if (indexChanged) {
        smartDwellUntilRef.current = Date.now() + SMART_DWELL_MS;
        cancelSleepByChannel('dwell');
      }
      prevSmartModeRef.current = true;
      prevSmartIndexRef.current = currentCardIndex;
    } else {
      prevSmartModeRef.current = false;
      prevSmartIndexRef.current = currentCardIndex;
    }

    if (isModalBlockingWorker || (interactiveCountRef.current || 0) > 0) {
      return undefined;
    }

    const bootTimer = setTimeout(() => {
      if (!isHookMounted()) return;
      if (isSoftPausedNow()) return;
      runEnrichWorker();
    }, 0);

    return () => clearTimeout(bootTimer);
  }, [
    cancelSleepByChannel,
    coreIsAiEnrichAll,
    coreIsAiModeLearn,
    coreViewMode,
    currentCardIndex,
    deckMissingFingerprint,
    hasEffectiveApiKey,
    interactiveBusySeq,
    interactiveCountRef,
    isHookMounted,
    isModalBlockingWorker,
    isSoftPausedNow,
    runEnrichWorker,
    stopEnrichWorkerNow
  ]);

  return { enrichWorkerStatus };
};

export default useEnrichWorker;