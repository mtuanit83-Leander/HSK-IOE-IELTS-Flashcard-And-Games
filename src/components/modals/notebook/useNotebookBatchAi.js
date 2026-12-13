// ============================================================================
// FILE 38c/154: src/components/modals/notebook/useNotebookBatchAi.js
// NGUỒN GỐC: Tầng 4 (Components/Modals/Notebook) — Đợt 4C-3 (Sóng 4 — Sub-Hook)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 13/12/2026 - 22:50 (GMT+7)
// NHIỆM VỤ: Sub-Hook quản lý toàn bộ luồng AI Tự điền lẻ (`handleAiFill`) &
//           AI Tự điền hàng loạt (`handleAiFillAll` / `executeAiFillAll`) cho
//           Sổ Tay Từ Vựng (`NotebookModal` — 1/1 named export, 0 export
//           default thừa, sạch 0/0/0 Radar · 0 lỗi tsc · 0 cảnh báo Knip):
//           1. Gom toàn bộ props động (`isOpen`, `lang`, `dataMode`, `apiKey`,
//              `sourceData`, `editingDataRef`, `setEditingData`) vào `runtimeRef`
//              đồng bộ `0ms` chống Stale Closure suốt vòng lặp Batch dài (#14)
//              và giữ tham chiếu `handleAiFill(rowId)` ổn định vĩnh viễn để
//              `NotebookRowItem` (`React.memo`) không re-render thừa (#13).
//           2. Bảo toàn Global Local-First Lookup 6 nguồn chuẩn NFC (`0` Token,
//              `0ms` delay), hợp nhất tiêu chí thiếu trường lõi chống bẫy Token
//              `grammar_type: []`, dựng ảnh sạch qua `resolveSafeNotebookImage`
//              và cộng dồn Token an toàn (`safeAddTotalTokens`, R05 = 0).
//           3. Khóa đồng bộ `isAutoFillingAllRef` (D15) chống click đúp đốt
//              đôi Token, `cancellableBatchDelay` chuẩn `Promise<void>` +
//              `resolve(undefined)` (diệt 2× TS2810 — #15), hỗ trợ dừng mềm
//              `requestStopBatch` cho cả nút Dừng lẫn phím Escape (D14) và
//              Retry `GLOBAL_PAUSE` (429) tối đa 4 lần (15.5s) / lỗi mạng 3 lần.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { fillCardWithAi } from '../../../services/geminiApi.js';
import {
  MAX_GLOBAL_PAUSE_RETRIES,
  getErrorMessage,
  notifyNotebookToast,
  safeAddTotalTokens,
  getDirectLevelContext,
  resolveActiveApiKey,
  getDynamicBatchDelayMs,
  checkIsValidImage,
  resolveSafeNotebookImage,
  getCoreMissingFieldsForRow,
  getMissingFieldsForRow,
  findCardInLocalPools
} from './notebookUtils.js';

/**
 * @typedef {{
 *   isOpen?: boolean,
 *   lang?: string,
 *   dataMode?: string,
 *   apiKey?: string,
 *   sourceData?: any[],
 *   editingDataRef: { current: Record<string, any>[] },
 *   setEditingData: (updater: Record<string, any>[] | ((prev: Record<string, any>[]) => Record<string, any>[])) => void
 * }} UseNotebookBatchAiParams
 */

/**
 * Sub-Hook quản lý luồng AI Tự điền từng dòng & Tự điền hàng loạt cho `NotebookModal`.
 *
 * @param {UseNotebookBatchAiParams} params
 */
export const useNotebookBatchAi = ({
  isOpen = false,
  lang = 'en',
  dataMode = 'vocab',
  apiKey = '',
  sourceData = [],
  editingDataRef,
  setEditingData
}) => {
  // ==========================================================================
  // 1. STATE & REFS ĐỒNG BỘ 0ms (CHỐNG STALE CLOSURE & CLICK ĐÚP D15)
  // ==========================================================================
  const [fillingRowIds, setFillingRowIds] = useState(
    () => /** @type {Set<string>} */ (new Set())
  );
  const [pendingFillRowIds, setPendingFillRowIds] = useState(
    /** @type {string[] | null} */ (null)
  );
  const [isAutoFillingAll, setIsAutoFillingAll] = useState(false);
  const [isStoppingBatch, setIsStoppingBatch] = useState(false);
  const [fillProgress, setFillProgress] = useState({ current: 0, total: 0 });

  // Phản chiếu toàn bộ ngữ cảnh động 0ms trong thân render (Chốt #14)
  const runtimeRef = useRef({
    isOpen: Boolean(isOpen),
    lang: lang === 'zh' ? 'zh' : 'en',
    dataMode: dataMode === 'sentence' ? 'sentence' : 'vocab',
    apiKey: apiKey || '',
    sourceData: Array.isArray(sourceData) ? sourceData : [],
    editingDataRef,
    setEditingData
  });
  runtimeRef.current = {
    isOpen: Boolean(isOpen),
    lang: lang === 'zh' ? 'zh' : 'en',
    dataMode: dataMode === 'sentence' ? 'sentence' : 'vocab',
    apiKey: apiKey || '',
    sourceData: Array.isArray(sourceData) ? sourceData : [],
    editingDataRef,
    setEditingData
  };

  const fillingRowIdsRef = useRef(fillingRowIds);
  fillingRowIdsRef.current = fillingRowIds;

  const pendingFillRowIdsRef = useRef(pendingFillRowIds);
  pendingFillRowIdsRef.current = pendingFillRowIds;

  // Khóa đồng bộ tức thời chống click đúp nút "Bắt đầu" (D15) & phối hợp phím Escape (D14)
  const isAutoFillingAllRef = useRef(false);
  const isStoppingBatchRef = useRef(false);
  isStoppingBatchRef.current = isStoppingBatch;

  const isBatchCancelledRef = useRef(false);
  const batchTimerRef = useRef(
    /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  );
  const batchTimerResolveRef = useRef(/** @type {(() => void) | null} */ (null));

  // ==========================================================================
  // 2. TIỆN ÍCH ĐIỀU KHIỂN WORKER (TOAST AN TOÀN, HỦY & DELAY CHUẨN TS2810)
  // ==========================================================================

  /**
   * Chỉ hiển thị Toast khi Modal vẫn đang mở (chặn Toast muộn sau khi đóng).
   */
  const safeNotify = useCallback(
    /**
     * @param {string} msg
     * @param {string} [type='info']
     */
    (msg, type = 'info') => {
      if (runtimeRef.current.isOpen) {
        notifyNotebookToast(msg, type);
      }
    },
    []
  );

  /**
   * Hủy tức thì bộ đếm ngủ giữa 2 thẻ trong vòng lặp Batch (khi đóng Modal hoặc bấm Dừng).
   */
  const cancelBatchWorker = useCallback(() => {
    isBatchCancelledRef.current = true;
    if (batchTimerRef.current !== null) {
      clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    if (batchTimerResolveRef.current) {
      const resolveFn = batchTimerResolveRef.current;
      batchTimerResolveRef.current = null;
      resolveFn();
    }
  }, []);

  /**
   * Hàm chờ có thể đánh thức lập tức khi người dùng hủy hoặc đóng Modal.
   * Tự dọn timer/Promise cũ nếu bị gọi chồng và chuẩn kiểu `Promise<void>` (0 TS2810).
   */
  const cancellableBatchDelay = useCallback(
    /**
     * @param {number} ms
     * @returns {Promise<void>}
     */
    (ms) =>
      /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          if (batchTimerRef.current !== null) {
            clearTimeout(batchTimerRef.current);
            batchTimerRef.current = null;
          }
          if (batchTimerResolveRef.current) {
            const prevResolve = batchTimerResolveRef.current;
            batchTimerResolveRef.current = null;
            prevResolve();
          }
          if (isBatchCancelledRef.current) {
            resolve(undefined);
            return;
          }
          const done = () => {
            if (batchTimerRef.current !== null) {
              clearTimeout(batchTimerRef.current);
              batchTimerRef.current = null;
            }
            if (batchTimerResolveRef.current === done) {
              batchTimerResolveRef.current = null;
            }
            resolve(undefined);
          };
          batchTimerResolveRef.current = done;
          batchTimerRef.current = setTimeout(done, ms);
        })
      ),
    []
  );

  /**
   * Kích hoạt dừng mềm vòng lặp Batch AI (dùng chung cho nút Dừng và phím Escape — D14).
   * Trả về `true` nếu thực sự đang chạy Batch và đã xử lý lệnh dừng.
   */
  const requestStopBatch = useCallback(() => {
    if (!isAutoFillingAllRef.current) return false;
    if (!isStoppingBatchRef.current) {
      isStoppingBatchRef.current = true;
      setIsStoppingBatch(true);
      cancelBatchWorker();
      safeNotify('Đang dừng tiến trình AI Tự điền hàng loạt...', 'info');
    }
    return true;
  }, [cancelBatchWorker, safeNotify]);

  /**
   * Đóng popup xác nhận AI Tự điền hàng loạt.
   */
  const dismissPendingFill = useCallback(() => {
    pendingFillRowIdsRef.current = null;
    setPendingFillRowIds(null);
  }, []);

  /**
   * Đặt lại sạch toàn bộ trạng thái Batch AI khi Modal mở mới hoặc đóng lại.
   */
  const resetBatchState = useCallback(
    /** @param {{ clearCancelledFlag?: boolean }} [opts] */
    ({ clearCancelledFlag = false } = {}) => {
      cancelBatchWorker();
      if (clearCancelledFlag) {
        isBatchCancelledRef.current = false;
      }
      isAutoFillingAllRef.current = false;
      isStoppingBatchRef.current = false;
      pendingFillRowIdsRef.current = null;

      const emptySet = /** @type {Set<string>} */ (new Set());
      fillingRowIdsRef.current = emptySet;
      setFillingRowIds(emptySet);
      setPendingFillRowIds(null);
      setIsAutoFillingAll(false);
      setIsStoppingBatch(false);
      setFillProgress({ current: 0, total: 0 });
    },
    [cancelBatchWorker]
  );

  // Dọn dẹp vòng lặp Batch & cờ khóa khi unmount (chuẩn React 18 StrictMode)
  useEffect(() => {
    return () => {
      cancelBatchWorker();
      isAutoFillingAllRef.current = false;
      isStoppingBatchRef.current = false;
    };
  }, [cancelBatchWorker]);

  // ==========================================================================
  // 3. TỰ ĐỘNG ĐIỀN THÔNG MINH CHO 1 DÒNG (STABLE CALLBACK THEO `rowId` — #13)
  // ==========================================================================

  /**
   * Tự động điền thông minh cho 1 dòng theo `_tempId` hoặc chỉ mục `index`.
   * Trả về `{ filled, apiHit }` để vòng lặp Batch kiểm soát Retry & Delay (0ms cho Local-First).
   */
  const handleAiFill = useCallback(
    /**
     * @param {number | string} indexOrRowId
     * @param {boolean} [isBatch=false]
     * @returns {Promise<{ filled: boolean, apiHit: boolean }>}
     */
    async (indexOrRowId, isBatch = false) => {
      const rt = runtimeRef.current;
      const currentRows = Array.isArray(rt.editingDataRef?.current)
        ? rt.editingDataRef.current
        : [];

      let targetIndex = -1;
      if (typeof indexOrRowId === 'string') {
        targetIndex = currentRows.findIndex((r) => r && r._tempId === indexOrRowId);
      } else if (typeof indexOrRowId === 'number') {
        targetIndex = indexOrRowId;
      }

      let item = targetIndex >= 0 ? currentRows[targetIndex] : null;
      if (!item || !item.term || String(item.term).trim() === '') {
        if (!isBatch) {
          safeNotify('Vui lòng nhập từ vựng trước khi gọi AI!', 'warning');
        }
        return { filled: false, apiHit: false };
      }

      const rowId = String(item._tempId || '');
      if (!rowId) {
        return { filled: false, apiHit: false };
      }

      // Chặn double-click / chạy chồng trên cùng 1 dòng
      if (fillingRowIdsRef.current.has(rowId)) {
        return { filled: false, apiHit: false };
      }

      const curLang = rt.lang;
      const curDataMode = rt.dataMode;
      const isSentenceMode = curDataMode === 'sentence';

      /**
       * Helper cập nhật đúng dòng theo `_tempId` (chống lệch chỉ mục khi thêm/xóa dòng).
       * @param {(row: Record<string, any>) => Record<string, any>} updaterFn
       */
      const patchRowById = (updaterFn) => {
        const latestRt = runtimeRef.current;
        if (!latestRt.isOpen || typeof latestRt.setEditingData !== 'function') {
          return;
        }
        latestRt.setEditingData((prev) => {
          const idx = prev.findIndex((r) => r && r._tempId === rowId);
          if (idx === -1) return prev;
          const next = [...prev];
          next[idx] = updaterFn(next[idx]);
          latestRt.editingDataRef.current = next;
          return next;
        });
      };

      // [GLOBAL LOCAL-FIRST LOOKUP TOÀN DIỆN CHUẨN NFC — 0 TOKEN · 0ms]
      let localUpdated = false;
      const localMatch = findCardInLocalPools(item.term, curLang, rt.sourceData);
      if (localMatch) {
        const nextImage =
          !checkIsValidImage(item.image) && checkIsValidImage(localMatch.image)
            ? String(localMatch.image).trim()
            : item.image;
        const nextGrammarType =
          Array.isArray(item.grammar_type) && item.grammar_type.length > 0
            ? item.grammar_type
            : Array.isArray(localMatch.grammar_type)
              ? [...localMatch.grammar_type]
              : [];

        /** @type {Record<string, any>} */
        const mergedItem = {
          ...item,
          definition: item.definition || localMatch.definition || '',
          pronunciation: item.pronunciation || localMatch.pronunciation || '',
          partOfSpeech: item.partOfSpeech || localMatch.partOfSpeech || '',
          topic: item.topic || localMatch.topic || '',
          analysis: item.analysis || localMatch.analysis || '',
          example: item.example || localMatch.example || '',
          sinoViet: item.sinoViet || localMatch.sinoViet || '',
          grammar_type: nextGrammarType,
          level: item.level || localMatch.level || undefined,
          language: item.language || localMatch.language || curLang,
          image: nextImage
        };

        const checkChangedKeys = [
          'definition',
          'pronunciation',
          'partOfSpeech',
          'topic',
          'analysis',
          'example',
          'sinoViet',
          'image'
        ];
        const baseItem = item;
        localUpdated =
          checkChangedKeys.some(
            (k) => (mergedItem[k] || '') !== (baseItem[k] || '')
          ) ||
          (nextGrammarType.length > 0 &&
            (!Array.isArray(baseItem.grammar_type) ||
              baseItem.grammar_type.length === 0));

        if (localUpdated) {
          patchRowById(() => mergedItem);
        }
        item = mergedItem;
      }

      // Kiểm tra trường lõi còn thiếu (hỗ trợ ảnh vocab, tránh bẫy lặp grammar_type: [])
      const coreMissing = getCoreMissingFieldsForRow(item, curLang, curDataMode);
      if (coreMissing.length === 0) {
        if (!isBatch) {
          safeNotify(
            localUpdated
              ? 'Đã tự động điền đầy đủ từ kho cục bộ (0 Token)!'
              : 'Thông tin đã đầy đủ, không cần gọi AI!',
            'success'
          );
        }
        return { filled: true, apiHit: false };
      }

      const isOnlyImageMissing =
        !isSentenceMode &&
        coreMissing.length === 1 &&
        coreMissing[0] === 'image';

      // Danh sách trường thực gửi lên AI (tự đính kèm grammar_type ở chế độ câu văn)
      const missingFields = getMissingFieldsForRow(item, curLang, curDataMode);

      const effectiveApiKey = resolveActiveApiKey(rt.apiKey);
      if (!effectiveApiKey) {
        if (!isBatch) {
          safeNotify(
            'Vui lòng nhập API Key để AI điền nốt thông tin còn thiếu!',
            'warning'
          );
        }
        if (isBatch) {
          throw new Error('Missing API Key');
        }
        return { filled: false, apiHit: false };
      }

      setFillingRowIds((prev) => {
        const next = new Set(prev);
        next.add(rowId);
        fillingRowIdsRef.current = next;
        return next;
      });

      try {
        if (typeof fillCardWithAi !== 'function') {
          throw new Error('Chức năng fillCardWithAi chưa sẵn sàng.');
        }

        // Ưu tiên level riêng của thẻ hoặc ngữ cảnh cấp độ hiện tại
        const levelContext = item.level
          ? [String(item.level)]
          : getDirectLevelContext(curLang);

        // Truyền đầy đủ 7 tham số (bao gồm item làm existingData) để AI vẽ ảnh sát nghĩa
        const result = /** @type {Record<string, any> | null} */ (
          await fillCardWithAi(
            item.term,
            curLang,
            effectiveApiKey,
            missingFields,
            curDataMode,
            levelContext,
            item
          )
        );

        if (result && typeof result === 'object') {
          if (result._tokenUsage?.totalTokenCount) {
            safeAddTotalTokens(result._tokenUsage.totalTokenCount);
          }

          if (!runtimeRef.current.isOpen) {
            return { filled: true, apiHit: true };
          }

          patchRowById((currentRow) => {
            /** @type {Record<string, any>} */
            const updatedRow = {
              ...currentRow,
              definition: currentRow.definition || result.definition || '',
              pronunciation:
                currentRow.pronunciation || result.pronunciation || '',
              partOfSpeech:
                currentRow.partOfSpeech || result.partOfSpeech || '',
              topic: currentRow.topic || result.topic || '',
              analysis: currentRow.analysis || result.analysis || '',
              example: currentRow.example || result.example || '',
              sinoViet: currentRow.sinoViet || result.sinoViet || '',
              grammar_type:
                Array.isArray(currentRow.grammar_type) &&
                currentRow.grammar_type.length > 0
                  ? currentRow.grammar_type
                  : Array.isArray(result.grammar_type)
                    ? result.grammar_type
                    : [],
              level:
                currentRow.level ||
                (Array.isArray(levelContext) ? levelContext[0] : levelContext),
              language: currentRow.language || curLang
            };

            if (missingFields.includes('image')) {
              const safeImg = resolveSafeNotebookImage(
                result.image,
                currentRow.image,
                currentRow.term,
                curLang,
                curDataMode
              );
              if (safeImg) {
                updatedRow.image = safeImg;
              }
            }

            return updatedRow;
          });

          if (!isBatch && isOnlyImageMissing) {
            safeNotify('Đã bổ sung ảnh minh họa cho thẻ!', 'success');
          }
          return { filled: true, apiHit: true };
        }

        return { filled: false, apiHit: true };
      } catch (e) {
        console.error(e);
        if (!isBatch) {
          safeNotify('Lỗi AI: ' + getErrorMessage(e), 'error');
          return { filled: false, apiHit: true };
        }
        throw e;
      } finally {
        setFillingRowIds((prev) => {
          const next = new Set(prev);
          next.delete(rowId);
          fillingRowIdsRef.current = next;
          return next;
        });
      }
    },
    [safeNotify]
  );

  // ==========================================================================
  // 4. LUỒNG AI TỰ ĐIỀN HÀNG LOẠT (BATCH WORKER + RETRY 429 & LỖI MẠNG)
  // ==========================================================================

  /**
   * Kích hoạt chuẩn bị điền hàng loạt hoặc dừng mềm nếu đang chạy Batch.
   */
  const handleAiFillAll = useCallback(() => {
    if (isAutoFillingAllRef.current) {
      requestStopBatch();
      return;
    }

    const rt = runtimeRef.current;
    const effectiveApiKey = resolveActiveApiKey(rt.apiKey);
    if (!effectiveApiKey) {
      safeNotify('Vui lòng nhập API Key trước!', 'warning');
      return;
    }

    const rows = Array.isArray(rt.editingDataRef?.current)
      ? rt.editingDataRef.current
      : [];

    // Đồng bộ tuyệt đối với `getCoreMissingFieldsForRow`
    const rowIdsToFill = rows
      .filter((item) => {
        if (!item || !item.term || String(item.term).trim() === '') return false;
        return getCoreMissingFieldsForRow(item, rt.lang, rt.dataMode).length > 0;
      })
      .map((item) => String(item._tempId || ''))
      .filter(Boolean);

    if (rowIdsToFill.length === 0) {
      safeNotify(
        'Sổ tay đã đầy đủ thông tin (hoặc chưa nhập từ vựng)!',
        'info'
      );
      return;
    }

    pendingFillRowIdsRef.current = rowIdsToFill;
    setPendingFillRowIds(rowIdsToFill);
  }, [requestStopBatch, safeNotify]);

  /**
   * Thực thi vòng lặp AI Tự điền hàng loạt sau khi người dùng xác nhận trên popup.
   */
  const executeAiFillAll = useCallback(async () => {
    // Khóa đồng bộ tức thì chống click đúp nút "Bắt đầu" phóng 2 vòng lặp song song (D15)
    if (isAutoFillingAllRef.current) return;

    const rowIdsToFill = pendingFillRowIdsRef.current;
    pendingFillRowIdsRef.current = null;
    setPendingFillRowIds(null);
    if (!rowIdsToFill || rowIdsToFill.length === 0) return;

    isAutoFillingAllRef.current = true;
    isBatchCancelledRef.current = false;
    isStoppingBatchRef.current = false;
    setIsStoppingBatch(false);
    setIsAutoFillingAll(true);
    setFillProgress({ current: 0, total: rowIdsToFill.length });

    let consecutiveCardFailures = 0;
    let stoppedByOverload = false;

    try {
      for (let i = 0; i < rowIdsToFill.length; i++) {
        if (isBatchCancelledRef.current) break;

        const rowId = rowIdsToFill[i];
        setFillProgress({ current: i + 1, total: rowIdsToFill.length });

        let attempts = 0;
        let globalPauseRetries = 0;
        const maxAttempts = 3;
        let success = false;
        let apiHit = false;

        while (
          attempts < maxAttempts &&
          !success &&
          !isBatchCancelledRef.current
        ) {
          try {
            const res = await handleAiFill(rowId, true);

            // Nếu đã gọi AI nhưng kết quả trả về rỗng/không hợp lệ -> kích hoạt Retry chuẩn
            if (res && !res.filled && res.apiHit) {
              throw new Error('AI không trả về dữ liệu hợp lệ');
            }

            success = true;
            apiHit = Boolean(res?.apiHit);
            consecutiveCardFailures = 0;
          } catch (err) {
            const errMsg = getErrorMessage(err);
            const currentRows = Array.isArray(
              runtimeRef.current.editingDataRef?.current
            )
              ? runtimeRef.current.editingDataRef.current
              : [];
            const currentTerm =
              currentRows.find((r) => r && r._tempId === rowId)?.term || rowId;

            if (errMsg.includes('GLOBAL_PAUSE')) {
              globalPauseRetries++;
              if (globalPauseRetries >= MAX_GLOBAL_PAUSE_RETRIES) {
                stoppedByOverload = true;
                safeNotify(
                  'Máy chủ AI đang giới hạn tần suất (429) kéo dài. Đã tạm dừng tự điền hàng loạt!',
                  'error'
                );
                break;
              }
              console.warn(
                `[Notebook Batch] Tạm nghỉ 15.5s né 429 (${globalPauseRetries}/${MAX_GLOBAL_PAUSE_RETRIES}) cho thẻ: ${currentTerm}`
              );
              await cancellableBatchDelay(15500);
              continue;
            }

            if (errMsg === 'Missing API Key') {
              stoppedByOverload = true;
              safeNotify('Thiếu API Key khả dụng. Đã dừng tự điền!', 'warning');
              break;
            }

            attempts++;
            console.warn(
              `Lỗi AI cho thẻ ${currentTerm}, thử lại lần ${attempts}/${maxAttempts}...`,
              err
            );
            if (attempts < maxAttempts && !isBatchCancelledRef.current) {
              const retryDelayMs = attempts === 1 ? 5000 : 10000;
              await cancellableBatchDelay(retryDelayMs);
            } else {
              console.error(
                `Bỏ qua thẻ ${currentTerm} sau ${maxAttempts} lần thử thất bại.`
              );
            }
          }
        }

        if (stoppedByOverload || isBatchCancelledRef.current) break;

        if (!success) {
          consecutiveCardFailures++;
          if (consecutiveCardFailures >= 3) {
            stoppedByOverload = true;
            safeNotify(
              'Máy chủ AI quá tải liên tiếp. Đã tự động dừng điền hàng loạt!',
              'error'
            );
            break;
          }
        }

        // Chỉ nghỉ làm nguội API khi thực sự có gọi mạng (bỏ qua delay 0ms nếu điền từ Local-First)
        if (
          apiHit &&
          i < rowIdsToFill.length - 1 &&
          !isBatchCancelledRef.current
        ) {
          await cancellableBatchDelay(getDynamicBatchDelayMs(4000));
        }
      }
    } finally {
      isAutoFillingAllRef.current = false;
      isStoppingBatchRef.current = false;
      setIsAutoFillingAll(false);
      setIsStoppingBatch(false);
      setFillProgress({ current: 0, total: 0 });
    }

    if (isBatchCancelledRef.current) {
      safeNotify('Đã dừng tiến trình AI Tự điền hàng loạt!', 'info');
    } else if (!stoppedByOverload) {
      safeNotify('Đã hoàn tất quá trình AI tự điền hàng loạt!', 'success');
    }
  }, [cancellableBatchDelay, handleAiFill, safeNotify]);

  return {
    fillingRowIds,
    pendingFillRowIds,
    pendingFillRowIdsRef,
    isAutoFillingAll,
    isAutoFillingAllRef,
    isStoppingBatch,
    fillProgress,
    handleAiFill,
    handleAiFillAll,
    executeAiFillAll,
    cancelBatchWorker,
    requestStopBatch,
    dismissPendingFill,
    resetBatchState
  };
};