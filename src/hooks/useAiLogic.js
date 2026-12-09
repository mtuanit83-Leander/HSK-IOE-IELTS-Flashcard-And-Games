// ============================================================================
// FILE 77/86 (SÓNG 1 - THIN FACADE): src/hooks/useAiLogic.js
// NGUỒN GỐC: Tầng 6 - Block 6.2 (AI Logic - Facade Assembly)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:49 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (Thin Facade Pattern) hợp nhất 4 mô-đun con trong
//           `src/hooks/ai/` và giữ nguyên 100% hợp đồng API cho toàn hệ thống:
//           1. `cardEnrichUtils.js`: Pure JS utils (0 React) — chuẩn hóa,
//              tìm thẻ trùng `term` (HSK 2), Field-Level Merge, API Key 4 tầng.
//           2. `useCardPoolSync.js`: Đồng bộ bất biến xuyên 5 kho + Kho Master
//              Lai chuẩn React 18 StrictMode (không gọi bumpMasterDataVersion).
//           3. `useAutoPlayEngine.js`: Động cơ Auto-Play xuyên tắt màn hình
//              Ver 2.0 (vòng lặp `while` tự hành + đã vá triệt để lỗi nhảy
//              số lẻ `1 -> 3 -> 5...` thành `1 -> 2 -> 3 -> 4 -> 5`).
//           4. `useEnrichWorker.js`: Động cơ Làm giàu Thẻ Đơn luồng 2 Công tắc
//              (V6.0 — PA 1 Dwell 900ms, Vòng lặp Vô hạn, Standby 0% CPU,
//              Soft-Pause/Auto-Resume & Vá treo cứng Chrome HSK 2).
//           5. Cung cấp 4 tác vụ AI tương tác cốt lõi (`processAiQueue`,
//              `handleAiEnrichCard` có Deduplicate & Delta, `handleExplainGrammar`,
//              `handleManualAiFill`) — Sạch 0/0/0/0 Radar, 0 tsc, 100% StrictMode.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  MAX_GLOBAL_PAUSE_RETRIES,
  ENRICH_HARD_TIMEOUT_MS,
  GLOBAL_PAUSE_WAIT_MS,
  normalizeLearningLang,
  normalizeDataMode,
  buildCardProcessingKey,
  computeCardOccurrenceIndex,
  getDirectLevelContext,
  getDynamicQueueDelayMs,
  resolveActiveApiKey,
  computeMissingFields,
  findCardIndex,
  resolveSafeImageFallback,
  stripTransientAiFields,
  mergeCardFieldsSafely,
  getActiveCardsArray,
  safeAddTotalTokens,
  callFillCardWithAi,
  getErrorMessage,
  isAbortError
} from './ai/cardEnrichUtils';
import { useCardPoolSync } from './ai/useCardPoolSync';
import { useAutoPlayEngine } from './ai/useAutoPlayEngine';
import { useEnrichWorker } from './ai/useEnrichWorker';

/**
 * Hook Facade quản lý Auto-Play (xuyên tắt màn hình Ver 2.0) và toàn bộ
 * tác vụ AI Gemini (Làm giàu thẻ đơn luồng 2 công tắc V6.0, Giải thích ngữ pháp,
 * Nhập thủ công AI, Hàng đợi Sổ tay).
 * @param {Record<string, any>} core
 * @param {import('react').MutableRefObject<any>} latestStateRef
 * @param {Record<string, any>} [callbacks={}]
 */
export const useAiLogic = (core, latestStateRef, callbacks = {}) => {
  const {
    isAutoPlaying,
    currentCardIndex,
    setIsFlipped,
    setIsContentHidden,
    autoPlayTimeoutRef,
    apiKey,
    setIsAiLoading,
    setCards,
    setTotalTokens,
    setNotebook,
    setMastered,
    setIncorrectList,
    aiQueueRef,
    isAiQueueProcessing,
    processingCardsRef,
    lang: coreLang,
    dataMode: coreDataMode
  } = core;

  // Giữ tham chiếu core & callbacks mới nhất trong Ref (0ms, không phá memo)
  const coreRef = useRef(core);
  coreRef.current = core;

  const callbacksRef = useRef(callbacks);
  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  // Theo dõi vòng đời mount (StrictMode-safe) & quản lý dọn sạch timer ngủ đông theo kênh
  const isMountedRef = useRef(true);
  /** @type {import('react').MutableRefObject<Set<{ id: ReturnType<typeof setTimeout>, resolve: () => void, channel: 'ai' | 'enrich' | 'dwell' }>>} */
  const activeSleepTimersRef = useRef(new Set());

  // Bộ đếm tác vụ AI tương tác (báo Soft-Pause ngay 0ms cho Worker ngầm)
  const interactiveAiCountRef = useRef(0);
  const needsResumeCooldownRef = useRef(false);
  const [interactiveBusySeq, setInteractiveBusySeq] = useState(0);

  // Ref khử gửi đúp (Deduplicate) khi người dùng bấm tay đúng thẻ Worker ngầm đang bay
  /** @type {import('react').MutableRefObject<string | null>} */
  const inFlightEnrichKeyRef = useRef(null);
  /** @type {import('react').MutableRefObject<Promise<boolean> | null>} */
  const inFlightEnrichPromiseRef = useRef(null);

  // Hủy tức thì các timer ngủ đông theo kênh ('ai' | 'enrich' | 'dwell' | 'all')
  const cancelSleepTimersByChannel = useCallback(
    /** @param {'ai' | 'enrich' | 'dwell' | 'all'} channel */
    (channel) => {
      const entries = Array.from(activeSleepTimersRef.current);
      entries.forEach((entry) => {
        if (channel === 'all' || entry.channel === channel) {
          clearTimeout(entry.id);
          activeSleepTimersRef.current.delete(entry);
          entry.resolve();
        }
      });
    },
    []
  );

  // Hàm ngủ có thể hủy tức thì theo kênh hoặc khi Unmount (0 TS2810)
  const cancellableQueueDelay = useCallback(
    /**
     * @param {number} ms
     * @param {'ai' | 'enrich' | 'dwell'} [channel='ai']
     * @returns {Promise<void>}
     */
    (ms, channel = 'ai') => {
      if (!isMountedRef.current || ms <= 0) return Promise.resolve();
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
            activeSleepTimersRef.current.delete(entry);
            resolve(undefined);
          };
          entry.resolve = done;
          entry.id = setTimeout(done, ms);
          activeSleepTimersRef.current.add(entry);
        })
      );
    },
    []
  );

  // Khai báo bắt đầu / kết thúc tác vụ AI tương tác (ưu tiên cao `priority: 'high'`)
  const beginInteractiveAi = useCallback(() => {
    interactiveAiCountRef.current += 1;
    needsResumeCooldownRef.current = true;
    cancelSleepTimersByChannel('dwell');
    cancelSleepTimersByChannel('enrich');
    setInteractiveBusySeq((n) => n + 1);
  }, [cancelSleepTimersByChannel]);

  const endInteractiveAi = useCallback(() => {
    interactiveAiCountRef.current = Math.max(0, interactiveAiCountRef.current - 1);
    setInteractiveBusySeq((n) => n + 1);
  }, []);

  // Dọn dẹp vòng đời mount & toàn bộ timer ngủ đông khi unmount (StrictMode-safe)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cancelSleepTimersByChannel('all');
    };
  }, [cancelSleepTimersByChannel]);

  // ==========================================================================
  // MÔ-ĐUN 1: ĐỒNG BỘ BẤT BIẾN XUYÊN 5 KHO + KHO MASTER LAI (StrictMode-safe)
  // ==========================================================================
  const { syncCardAcrossPools } = useCardPoolSync({
    coreRef,
    latestStateRef,
    coreLang,
    coreDataMode,
    setCards,
    setNotebook,
    setMastered,
    setIncorrectList,
    isMountedRef
  });

  // ==========================================================================
  // MÔ-ĐUN 2: ĐỘNG CƠ AUTO-PLAY XUYÊN TẮT MÀN HÌNH VER 2.0 (ĐÃ VÁ NHẢY SỐ LẺ)
  // ==========================================================================
  const { runAutoPlay } = useAutoPlayEngine({
    isAutoPlaying,
    currentCardIndex,
    setIsFlipped,
    setIsContentHidden,
    autoPlayTimeoutRef,
    coreRef,
    latestStateRef,
    callbacksRef,
    isMountedRef
  });

  // ==========================================================================
  // MÔ-ĐUN 3: 4 TÁC VỤ AI CỐT LÕI (SỔ TAY, LÀM GIÀU ĐƠN, NGỮ PHÁP, NHẬP TAY)
  // ==========================================================================

  // 3.1. Hàng đợi AI tự động điền Sổ tay (priority: 'high')
  const processAiQueue = useCallback(async () => {
    if (!isAiQueueProcessing || !aiQueueRef) return;
    if (isAiQueueProcessing.current) return;
    isAiQueueProcessing.current = true;

    let consecutiveFailures = 0;
    let globalPauseRetries = 0;
    let abortRetries = 0;

    beginInteractiveAi();
    try {
      while (isMountedRef.current && aiQueueRef.current.length > 0) {
        const term = aiQueueRef.current[0];
        const currentApiKey = resolveActiveApiKey(apiKey);
        const liveCore = coreRef.current || {};
        const liveState = latestStateRef?.current || {};
        const reqLang = normalizeLearningLang(
          liveCore.lang ?? liveState.lang ?? coreLang
        );
        const reqMode = normalizeDataMode(
          liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
        );

        let shouldDelay = false;
        let shouldRemove = true;
        let customDelayMs = 0;

        try {
          if (!currentApiKey) {
            continue;
          }
          const currentNotebook = Array.isArray(liveState?.notebook)
            ? liveState.notebook
            : Array.isArray(liveCore?.notebook)
            ? liveCore.notebook
            : [];
          const noteIdx = findCardIndex(currentNotebook, term, {
            lang: reqLang,
            dataMode: reqMode,
            preferMissing: true
          });
          const noteCard = noteIdx !== -1 ? currentNotebook[noteIdx] : null;

          const missingFields = computeMissingFields(
            noteCard,
            reqLang,
            reqMode
          );

          if (missingFields.length === 0) {
            continue;
          }

          shouldDelay = true;
          const levelContext = getDirectLevelContext(reqLang);

          const res = await callFillCardWithAi(
            term,
            reqLang,
            currentApiKey,
            missingFields,
            reqMode,
            levelContext,
            noteCard || null,
            { priority: 'high' }
          );

          if (!isMountedRef.current) break;

          if (res && typeof res === 'object') {
            safeAddTotalTokens(res._tokenUsage, setTotalTokens);
            const cleanRes = stripTransientAiFields(res);

            if (missingFields.includes('image')) {
              const safeImg = resolveSafeImageFallback(
                cleanRes.image,
                noteCard?.image,
                term,
                reqLang,
                reqMode
              );
              if (safeImg) {
                cleanRes.image = safeImg;
              } else {
                delete cleanRes.image;
              }
            }

            if (
              reqMode === 'sentence' &&
              !Array.isArray(cleanRes.grammar_type)
            ) {
              cleanRes.grammar_type = Array.isArray(noteCard?.grammar_type)
                ? noteCard.grammar_type
                : [];
            }

            syncCardAcrossPools(
              term,
              {
                ...cleanRes,
                ai_explanation:
                  cleanRes.example || noteCard?.example || 'Enriched',
                is_enriched: true
              },
              reqLang,
              reqMode,
              {
                referenceCard: noteCard || null,
                preferMissing: true
              }
            );
          }

          consecutiveFailures = 0;
          globalPauseRetries = 0;
          abortRetries = 0;
        } catch (e) {
          const errMsg = getErrorMessage(e);
          if (isAbortError(e)) {
            abortRetries++;
            if (abortRetries <= 2) {
              shouldRemove = false;
              customDelayMs = 1200;
            } else {
              shouldDelay = false;
            }
          } else if (errMsg.includes('GLOBAL_PAUSE')) {
            globalPauseRetries++;
            if (globalPauseRetries >= MAX_GLOBAL_PAUSE_RETRIES) {
              if (typeof callbacksRef.current?.showToast === 'function') {
                callbacksRef.current.showToast(
                  'Máy chủ AI đang giới hạn tần suất (429) kéo dài. Đã tạm dừng tự động điền sổ tay!',
                  'error'
                );
              }
              aiQueueRef.current = [];
              break;
            }
            shouldRemove = false;
            customDelayMs = GLOBAL_PAUSE_WAIT_MS;
          } else {
            shouldDelay = true;
            console.warn(`Auto-fill skipped for ${term}:`, e);
            consecutiveFailures++;
            if (consecutiveFailures >= 3) {
              if (typeof callbacksRef.current?.showToast === 'function') {
                callbacksRef.current.showToast(
                  'Máy chủ AI quá tải. Đã dừng tự động điền sổ tay!',
                  'error'
                );
              }
              aiQueueRef.current = [];
              break;
            }
          }
        } finally {
          if (shouldRemove) {
            const idxInQueue = aiQueueRef.current.indexOf(term);
            if (idxInQueue !== -1) {
              aiQueueRef.current.splice(idxInQueue, 1);
            }
          }
          if (isMountedRef.current && aiQueueRef.current.length > 0) {
            if (customDelayMs > 0) {
              await cancellableQueueDelay(customDelayMs, 'ai');
            } else if (shouldDelay) {
              await cancellableQueueDelay(getDynamicQueueDelayMs(5000), 'ai');
            }
          }
        }
      }
    } finally {
      isAiQueueProcessing.current = false;
      endInteractiveAi();
    }
  }, [
    aiQueueRef,
    apiKey,
    beginInteractiveAi,
    cancellableQueueDelay,
    coreDataMode,
    coreLang,
    endInteractiveAi,
    isAiQueueProcessing,
    latestStateRef,
    setTotalTokens,
    syncCardAcrossPools
  ]);

  // 3.2. Làm giàu 1 thẻ đơn lẻ (dùng chung cho bấm thủ công & Worker ngầm V6.0)
  const handleAiEnrichCard = useCallback(
    /**
     * @param {any} indexOrCardOrEvent
     * @param {boolean} [silent=false]
     * @param {Record<string, any> | undefined} [workerOptions=undefined]
     * @returns {Promise<boolean>}
     */
    async (indexOrCardOrEvent, silent = false, workerOptions = undefined) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (!silent && typeof notify === 'function') {
          notify('Chưa có API Key!', 'error');
        }
        return false;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const state = { ...liveCore, ...liveState };
      const reqLang = normalizeLearningLang(
        workerOptions?.lang ?? liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        workerOptions?.dataMode ??
          liveCore.dataMode ??
          liveState.dataMode ??
          coreDataMode
      );
      const activeArr = getActiveCardsArray(state);

      /** @type {string | null} */
      let cardTerm = null;
      /** @type {number | null} */
      let preferredIndex =
        typeof workerOptions?.cardIndex === 'number' &&
        Number.isInteger(workerOptions.cardIndex)
          ? workerOptions.cardIndex
          : null;
      /** @type {Record<string, any> | null} */
      let referenceCard =
        workerOptions?.targetCard &&
        typeof workerOptions.targetCard === 'object'
          ? workerOptions.targetCard
          : null;

      if (typeof indexOrCardOrEvent === 'number') {
        preferredIndex = indexOrCardOrEvent;
        const atIdx = activeArr[indexOrCardOrEvent] || null;
        if (!referenceCard && atIdx) referenceCard = atIdx;
        cardTerm = atIdx?.term || null;
      } else if (
        indexOrCardOrEvent &&
        typeof indexOrCardOrEvent === 'object' &&
        indexOrCardOrEvent.term
      ) {
        cardTerm = String(indexOrCardOrEvent.term);
        if (!referenceCard) referenceCard = indexOrCardOrEvent;
      } else {
        const idx =
          typeof state.currentCardIndex === 'number'
            ? state.currentCardIndex
            : 0;
        if (preferredIndex === null) preferredIndex = idx;
        const atIdx = activeArr[idx] || null;
        if (!referenceCard && atIdx) referenceCard = atIdx;
        cardTerm = atIdx?.term || null;
      }

      if (!cardTerm) {
        if (!silent && typeof notify === 'function') {
          notify('Không xác định được từ vựng!', 'error');
        }
        return false;
      }

      const initialMatchIdx = findCardIndex(activeArr, cardTerm, {
        preferredIndex,
        referenceCard,
        lang: reqLang,
        dataMode: reqMode,
        preferMissing: true
      });
      const resolvedCardObj =
        initialMatchIdx !== -1 ? activeArr[initialMatchIdx] : referenceCard;
      const occIdx =
        initialMatchIdx !== -1
          ? computeCardOccurrenceIndex(
              activeArr,
              initialMatchIdx,
              reqLang,
              reqMode
            )
          : 0;

      const processingKey =
        typeof workerOptions?.cardKey === 'string' && workerOptions.cardKey
          ? workerOptions.cardKey
          : buildCardProcessingKey(
              reqLang,
              reqMode,
              resolvedCardObj || cardTerm,
              occIdx
            );

      // [V6.0 DEDUPLICATE] Bấm làm giàu thủ công ĐÚNG thẻ Worker ngầm đang bay -> gộp chờ, 0 tốn đúp Token!
      if (
        !silent &&
        inFlightEnrichKeyRef.current === processingKey &&
        inFlightEnrichPromiseRef.current
      ) {
        if (isMountedRef.current) setIsAiLoading(true);
        try {
          const hit = await inFlightEnrichPromiseRef.current;
          if (typeof notify === 'function') {
            notify(
              hit ? 'Đã bổ sung thông tin cơ bản!' : 'Thẻ đã đầy đủ!',
              'success'
            );
          }
          return hit;
        } catch (err) {
          if (typeof notify === 'function') {
            notify('Lỗi AI: ' + getErrorMessage(err), 'error');
          }
          return false;
        } finally {
          if (isMountedRef.current) setIsAiLoading(false);
        }
      }

      if (processingCardsRef?.current?.has(processingKey)) {
        if (!silent && typeof notify === 'function') {
          notify('Đang xử lý từ này...', 'info');
        }
        return false;
      }

      processingCardsRef?.current?.add(processingKey);
      if (!silent) {
        beginInteractiveAi();
        if (isMountedRef.current) setIsAiLoading(true);
      }

      const executeTask = async () => {
        const freshCore = coreRef.current || {};
        const freshState = { ...freshCore, ...(latestStateRef?.current || {}) };
        const freshArr = getActiveCardsArray(freshState);
        const matchIdx = findCardIndex(freshArr, cardTerm, {
          preferredIndex:
            initialMatchIdx !== -1 ? initialMatchIdx : preferredIndex,
          referenceCard: resolvedCardObj || referenceCard,
          lang: reqLang,
          dataMode: reqMode,
          preferMissing: true
        });
        const currentCard =
          matchIdx !== -1 ? freshArr[matchIdx] : resolvedCardObj || null;
        const missingFields = computeMissingFields(
          currentCard,
          reqLang,
          reqMode
        );

        // Trả về false nếu thẻ đã đầy đủ -> Worker ngầm lướt qua, 0 Token
        if (missingFields.length === 0) {
          if (!silent && typeof notify === 'function') {
            notify('Thẻ đã đầy đủ!', 'success');
          }
          return false;
        }

        const levelContext = getDirectLevelContext(reqLang);

        const requestOptions = silent
          ? {
              priority: 'background',
              signal: workerOptions?.signal,
              timeoutMs: workerOptions?.timeoutMs ?? ENRICH_HARD_TIMEOUT_MS,
              skipRetryOnTimeout: true,
              skipPostDelay: true
            }
          : {
              priority: 'high',
              skipPostDelay: false
            };

        const enriched = await callFillCardWithAi(
          cardTerm,
          reqLang,
          effectiveKey,
          missingFields,
          reqMode,
          levelContext,
          currentCard || null,
          requestOptions
        );

        if (!enriched || typeof enriched !== 'object') {
          throw new Error('AI trả về dữ liệu rỗng.');
        }

        safeAddTotalTokens(enriched._tokenUsage, setTotalTokens);
        const cleanEnriched = stripTransientAiFields(enriched);

        if (missingFields.includes('image')) {
          const safeImg = resolveSafeImageFallback(
            cleanEnriched.image,
            currentCard?.image,
            cardTerm,
            reqLang,
            reqMode
          );
          if (safeImg) {
            cleanEnriched.image = safeImg;
          } else {
            delete cleanEnriched.image;
          }
        }

        if (reqMode === 'sentence') {
          if (!Array.isArray(cleanEnriched.grammar_type)) {
            if (
              typeof cleanEnriched.grammar_type === 'string' &&
              cleanEnriched.grammar_type.trim() !== ''
            ) {
              cleanEnriched.grammar_type = [cleanEnriched.grammar_type.trim()];
            } else {
              cleanEnriched.grammar_type = Array.isArray(
                currentCard?.grammar_type
              )
                ? currentCard.grammar_type
                : [];
            }
          }
        }

        const enrichedData = {
          ...cleanEnriched,
          ai_explanation:
            cleanEnriched.example || currentCard?.example || 'Enriched',
          is_enriched: true
        };

        // [F13] Đo tiến triển Delta sau khi hợp nhất để chống cháy Token trên trường không tồn tại
        const simulatedMerged = mergeCardFieldsSafely(
          currentCard || { term: cardTerm },
          enrichedData
        );
        const remainingAfter = computeMissingFields(
          simulatedMerged,
          reqLang,
          reqMode
        );
        if (typeof workerOptions?.onDeltaEvaluated === 'function') {
          workerOptions.onDeltaEvaluated({
            beforeMissing: missingFields,
            afterMissing: remainingAfter
          });
        }

        syncCardAcrossPools(cardTerm, enrichedData, reqLang, reqMode, {
          preferredIndex: matchIdx !== -1 ? matchIdx : preferredIndex,
          referenceCard: currentCard || resolvedCardObj || referenceCard,
          preferMissing: true
        });

        if (!silent && typeof notify === 'function') {
          notify('Đã bổ sung thông tin cơ bản!', 'success');
        }
        return true;
      };

      const taskPromise = executeTask();
      if (silent) {
        inFlightEnrichKeyRef.current = processingKey;
        inFlightEnrichPromiseRef.current = taskPromise;
      }

      try {
        return await taskPromise;
      } catch (e) {
        if (!silent && typeof notify === 'function') {
          notify('Lỗi AI: ' + getErrorMessage(e), 'error');
        }
        if (silent) {
          throw e;
        }
        return false;
      } finally {
        processingCardsRef?.current?.delete(processingKey);
        if (silent && inFlightEnrichKeyRef.current === processingKey) {
          inFlightEnrichKeyRef.current = null;
          inFlightEnrichPromiseRef.current = null;
        }
        if (!silent) {
          if (isMountedRef.current) setIsAiLoading(false);
          endInteractiveAi();
        }
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      processingCardsRef,
      setIsAiLoading,
      setTotalTokens,
      syncCardAcrossPools
    ]
  );

  // 3.3. Giải thích ngữ pháp mặt sau thẻ (priority: 'high' + báo Soft-Pause)
  const handleExplainGrammar = useCallback(
    /** @param {number} [index] */
    async (index) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (typeof notify === 'function') notify('Cần API Key!', 'warning');
        return;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const state = { ...liveCore, ...liveState };
      const reqLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );
      const activeArr = getActiveCardsArray(state);
      const targetIdx =
        typeof index === 'number' ? index : state.currentCardIndex;
      const targetCard = activeArr[targetIdx];
      const cardTerm = targetCard?.term;

      if (!cardTerm) return;

      beginInteractiveAi();
      if (isMountedRef.current) setIsAiLoading(true);
      try {
        const levelContext = getDirectLevelContext(reqLang);

        const result = await callFillCardWithAi(
          cardTerm,
          reqLang,
          effectiveKey,
          ['analysis'],
          reqMode,
          levelContext,
          targetCard || null,
          { priority: 'high' }
        );

        if (result?.analysis) {
          safeAddTotalTokens(result._tokenUsage, setTotalTokens);
          syncCardAcrossPools(
            cardTerm,
            { analysis: result.analysis },
            reqLang,
            reqMode,
            {
              preferredIndex: targetIdx,
              referenceCard: targetCard || null,
              preferMissing: false
            }
          );
          if (typeof notify === 'function') notify('Phân tích xong!', 'success');
        }
      } catch (e) {
        if (typeof notify === 'function') {
          notify('Lỗi AI: ' + getErrorMessage(e), 'error');
        }
      } finally {
        if (isMountedRef.current) setIsAiLoading(false);
        endInteractiveAi();
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      setIsAiLoading,
      setTotalTokens,
      syncCardAcrossPools
    ]
  );

  // 3.4. AI tự điền trong hộp thoại Nhập thủ công (priority: 'high')
  const handleManualAiFill = useCallback(
    /**
     * @param {string} term
     * @param {Record<string, any> | null} [existingData=null]
     * @returns {Promise<Record<string, any> | null>}
     */
    async (term, existingData = null) => {
      const notify = callbacksRef.current?.showToast;
      const effectiveKey = resolveActiveApiKey(apiKey);
      if (!effectiveKey) {
        if (typeof notify === 'function') notify('Cần API Key!', 'warning');
        return null;
      }

      const liveCore = coreRef.current || {};
      const liveState = latestStateRef?.current || {};
      const reqLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const reqMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );

      beginInteractiveAi();
      if (isMountedRef.current) setIsAiLoading(true);
      try {
        const levelContext = getDirectLevelContext(reqLang);

        const res = await callFillCardWithAi(
          term,
          reqLang,
          effectiveKey,
          null,
          reqMode,
          levelContext,
          existingData,
          { priority: 'high' }
        );

        if (res && typeof res === 'object') {
          safeAddTotalTokens(res._tokenUsage, setTotalTokens);
          const cleanRes = stripTransientAiFields(res);
          const safeImg = resolveSafeImageFallback(
            cleanRes.image,
            existingData?.image,
            term,
            reqLang,
            reqMode
          );
          if (safeImg) {
            cleanRes.image = safeImg;
          } else {
            delete cleanRes.image;
          }
          return cleanRes;
        }
        return null;
      } catch (e) {
        if (typeof notify === 'function') notify(getErrorMessage(e), 'error');
        return null;
      } finally {
        if (isMountedRef.current) setIsAiLoading(false);
        endInteractiveAi();
      }
    },
    [
      apiKey,
      beginInteractiveAi,
      coreDataMode,
      coreLang,
      endInteractiveAi,
      latestStateRef,
      setIsAiLoading,
      setTotalTokens
    ]
  );

  // ==========================================================================
  // MÔ-ĐUN 4: ĐỘNG CƠ LÀM GIÀU ĐƠN LUỒNG 2 CÔNG TẮC (V6.0 + HSK 2 FIX)
  // ==========================================================================
  const { enrichWorkerStatus } = useEnrichWorker({
    core,
    coreRef,
    latestStateRef,
    processingCardsRef,
    apiKey,
    currentCardIndex,
    handleAiEnrichCard,
    cancellableQueueDelay,
    cancelSleepTimersByChannel,
    interactiveAiCountRef,
    needsResumeCooldownRef,
    interactiveBusySeq,
    inFlightEnrichKeyRef,
    isMountedRef
  });

  // Giữ nguyên 100% hợp đồng API trả về cho useAppLogic & toàn hệ thống
  return {
    runAutoPlay,
    processAiQueue,
    handleAiEnrichCard,
    handleExplainGrammar,
    handleManualAiFill,
    enrichWorkerStatus
  };
};

export const Block6_2_useAiLogic = useAiLogic;

if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block6_2_useAiLogic = useAiLogic;
  win.Block14_useAiLogic = useAiLogic;
  win.useAiLogic = useAiLogic;
}

export default useAiLogic;