// ============================================================================
// FILE 2/5 (SÓNG 1 - AI SUBMODULE): src/hooks/ai/useCardPoolSync.js
// NGUỒN GỐC: Tách từ src/hooks/useAiLogic.js (Tầng 6 - Block 6.2)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 09/12/2026 - 22:35 (GMT+7)
// NHIỆM VỤ: Hook chuyên trách đồng bộ bất biến dữ liệu thẻ (Field-Level Merge)
//           xuyên 5 kho (cards, notebook, mastered, incorrectList, fc_data_*)
//           và Kho Master Lai (RAM Mirror 0ms <-> IndexedDB FcDB) theo chuẩn
//           React 18 StrictMode (`pendingPersistMapRef + persistSeq`).
//           - Hỗ trợ phân biệt thẻ trùng `term` (Vá treo Chrome HSK 2 Lớp 1).
//           - Bảo toàn `analysis` và tiến độ SRS, tuyệt đối KHÔNG gọi
//             `bumpMasterDataVersion()` khi vá thẻ tại chỗ.
//           - Radar 0/0/0/0 & 0 lỗi `tsc --noEmit`.
// ============================================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { STORAGE_KEYS, CONFIG_SAMPLES } from '@/config/constants';
import {
  Utils,
  getMasterDataCache,
  setMasterDataCache
} from '@/utils/helpers';
import { FcDB } from '@/services/db';
import {
  normalizeLearningLang,
  normalizeDataMode,
  findCardIndex,
  mergeCardFieldsSafely
} from './cardEnrichUtils';

/** @typedef {import('./cardEnrichUtils').CardMatchHint} CardMatchHint */

/**
 * @typedef {Object} PersistTask
 * @property {'db' | 'ls'} kind
 * @property {string} key
 * @property {any} data
 */

/**
 * @typedef {Object} UseCardPoolSyncParams
 * @property {import('react').MutableRefObject<Record<string, any>>} coreRef
 * @property {import('react').MutableRefObject<any>} latestStateRef
 * @property {any} coreLang
 * @property {any} coreDataMode
 * @property {((updater: any) => void) | undefined} setCards
 * @property {((updater: any) => void) | undefined} setNotebook
 * @property {((updater: any) => void) | undefined} setMastered
 * @property {((updater: any) => void) | undefined} setIncorrectList
 * @property {import('react').MutableRefObject<boolean> | null} [isMountedRef]
 */

/**
 * Hook đồng bộ dữ liệu thẻ bất biến xuyên 5 kho + Kho Master Lai chuẩn React 18 StrictMode
 * @param {UseCardPoolSyncParams} params
 */
export const useCardPoolSync = ({
  coreRef,
  latestStateRef,
  coreLang,
  coreDataMode,
  setCards,
  setNotebook,
  setMastered,
  setIncorrectList,
  isMountedRef: externalMountedRef = null
}) => {
  // Quản lý vòng đời mount dự phòng để Hook chạy độc lập an toàn ngay cả trong Unit Test
  const internalMountedRef = useRef(true);
  useEffect(() => {
    internalMountedRef.current = true;
    return () => {
      internalMountedRef.current = false;
    };
  }, []);

  const isHookMounted = () =>
    externalMountedRef
      ? Boolean(externalMountedRef.current)
      : Boolean(internalMountedRef.current);

  // Hàng đợi persist sau commit chuẩn React 18 StrictMode (Map khử trùng idempotent)
  const pendingPersistMapRef = useRef(
    /** @type {Map<string, PersistTask>} */ (new Map())
  );
  const [persistSeq, setPersistSeq] = useState(0);

  // Thực thi ghi FcDB / Utils.safeLocalStorageSet sau khi React commit xong (0 Side-Effect trong updater)
  useEffect(() => {
    if (pendingPersistMapRef.current.size === 0) return;
    const tasks = Array.from(pendingPersistMapRef.current.values());
    pendingPersistMapRef.current.clear();

    tasks.forEach((task) => {
      if (task.kind === 'db') {
        FcDB.set(task.key, task.data).catch((err) => {
          console.warn(`[useCardPoolSync] Lỗi ghi FcDB (${task.key}):`, err);
        });
      } else if (task.kind === 'ls') {
        Utils?.safeLocalStorageSet?.(task.key, task.data);
      }
    });
  }, [persistSeq]);

  // Đồng bộ dữ liệu thẻ bất biến xuyên 5 kho + Kho Master Lai (RAM Mirror <-> FcDB)
  // TUYỆT ĐỐI KHÔNG gọi `bumpMasterDataVersion()` khi vá thẻ tại chỗ
  const syncCardAcrossPools = useCallback(
    /**
     * @param {string} cardTerm
     * @param {Record<string, any>} patchData
     * @param {string | null} [targetLang=null]
     * @param {string | null} [targetMode=null]
     * @param {CardMatchHint | null} [matchHint=null]
     */
    (
      cardTerm,
      patchData,
      targetLang = null,
      targetMode = null,
      matchHint = null
    ) => {
      if (!cardTerm || !patchData || typeof patchData !== 'object') return;

      const liveCore = coreRef?.current || {};
      const liveState = latestStateRef?.current || {};
      const activeLang = normalizeLearningLang(
        liveCore.lang ?? liveState.lang ?? coreLang
      );
      const activeMode = normalizeDataMode(
        liveCore.dataMode ?? liveState.dataMode ?? coreDataMode
      );
      const resolvedLang = targetLang
        ? normalizeLearningLang(targetLang)
        : activeLang;
      const resolvedMode = targetMode
        ? normalizeDataMode(targetMode)
        : activeMode;
      const isSameActiveLang = activeLang === resolvedLang;
      const isSameActiveMode = activeMode === resolvedMode;
      const isReviewMode = Boolean(
        liveCore.isStudyingNotebook ||
          liveState.isStudyingNotebook ||
          liveCore.studySourceName ||
          liveState.studySourceName
      );
      const isShuffleNow = Boolean(liveCore.isShuffle ?? liveState.isShuffle);

      const canOverwriteMainCardsLs =
        isSameActiveLang && isSameActiveMode && !isReviewMode && !isShuffleNow;

      const sampleCfg =
        resolvedLang === 'zh' ? CONFIG_SAMPLES?.zh : CONFIG_SAMPLES?.en;
      const dataStorageKey = sampleCfg?.dataKey || `fc_data_${resolvedLang}`;
      const notebookDbKey = `fc_notebook_${resolvedLang}`;
      const masteredDbKey = `fc_mastered_${resolvedLang}`;
      const incorrectDbKey = `${
        STORAGE_KEYS?.INCORRECT_LIST || 'fc_incorrect_list'
      }_${resolvedLang}`;

      /** @type {CardMatchHint} */
      const activeListHint = {
        preferredIndex:
          typeof matchHint?.preferredIndex === 'number'
            ? matchHint.preferredIndex
            : null,
        referenceCard: matchHint?.referenceCard || null,
        lang: resolvedLang,
        dataMode: resolvedMode,
        preferMissing: Boolean(matchHint?.preferMissing)
      };

      /** @type {CardMatchHint} */
      const crossPoolHint = {
        preferredIndex: null,
        referenceCard: matchHint?.referenceCard || null,
        lang: resolvedLang,
        dataMode: resolvedMode,
        preferMissing: Boolean(matchHint?.preferMissing)
      };

      /**
       * Đẩy tác vụ ghi sau commit vào Map (idempotent dưới React 18 StrictMode)
       * @param {'db' | 'ls'} kind
       * @param {string} key
       * @param {any} data
       */
      const enqueuePersist = (kind, key, data) => {
        if (!key) return;
        pendingPersistMapRef.current.set(`${kind}:${key}`, { kind, key, data });
      };

      /**
       * Pure updater dùng Field-Level Merge (không thực thi I/O trực tiếp trong updater)
       * @param {any[]} prev
       * @param {string | null} [dbKey=null]
       * @param {string | null} [lsKey=null]
       * @param {CardMatchHint | null} [listHint=null]
       */
      const updateList = (
        prev,
        dbKey = null,
        lsKey = null,
        listHint = crossPoolHint
      ) => {
        if (!Array.isArray(prev)) return prev;
        const idx = findCardIndex(prev, cardTerm, listHint);
        if (idx === -1) return prev;
        const next = [...prev];
        next[idx] = mergeCardFieldsSafely(next[idx], patchData);
        if (dbKey) enqueuePersist('db', dbKey, next);
        if (lsKey) enqueuePersist('ls', lsKey, next);
        return next;
      };

      // 1. Cập nhật React State + lên lịch ghi sau commit nếu trùng ngôn ngữ đang mở
      if (isSameActiveLang && isHookMounted()) {
        if (
          (isSameActiveMode || isReviewMode) &&
          typeof setCards === 'function'
        ) {
          setCards((/** @type {any[]} */ prev) =>
            updateList(
              prev,
              null,
              canOverwriteMainCardsLs ? dataStorageKey : null,
              activeListHint
            )
          );
        }
        if (typeof setNotebook === 'function') {
          setNotebook((/** @type {any[]} */ prev) =>
            updateList(prev, notebookDbKey, null, crossPoolHint)
          );
        }
        if (typeof setMastered === 'function') {
          setMastered((/** @type {any[]} */ prev) =>
            updateList(prev, masteredDbKey, null, crossPoolHint)
          );
        }
        if (typeof setIncorrectList === 'function') {
          setIncorrectList((/** @type {any[]} */ prev) =>
            updateList(prev, incorrectDbKey, null, crossPoolHint)
          );
        }
        setPersistSeq((n) => n + 1);
      } else {
        // Đồng bộ chéo ngôn ngữ thẳng xuống IndexedDB (trường hợp request hoàn tất sau khi đổi lang)
        const dbKeysToPatch = [notebookDbKey, masteredDbKey, incorrectDbKey];
        Promise.all(
          dbKeysToPatch.map(async (dbKey) => {
            try {
              const stored = await FcDB.get(dbKey);
              if (!Array.isArray(stored)) return;
              const idx = findCardIndex(stored, cardTerm, crossPoolHint);
              if (idx === -1) return;
              const next = [...stored];
              next[idx] = mergeCardFieldsSafely(next[idx], patchData);
              await FcDB.set(dbKey, next);
            } catch (err) {
              console.warn(
                `[useCardPoolSync] Lỗi đồng bộ chéo ngôn ngữ (${dbKey}):`,
                err
              );
            }
          })
        ).catch(() => {});
      }

      // 2. Vá cục bộ mảng phẳng fc_data_* khi đang Shuffle / Chế độ ôn tập / khác chế độ
      if (
        !canOverwriteMainCardsLs &&
        Utils?.safeJsonParse &&
        Utils?.safeLocalStorageSet
      ) {
        try {
          const savedFlat = Utils.safeJsonParse(dataStorageKey, null);
          if (Array.isArray(savedFlat) && savedFlat.length > 0) {
            const flatIdx = findCardIndex(savedFlat, cardTerm, crossPoolHint);
            if (flatIdx !== -1) {
              const nextFlat = [...savedFlat];
              nextFlat[flatIdx] = mergeCardFieldsSafely(
                nextFlat[flatIdx],
                patchData
              );
              Utils.safeLocalStorageSet(dataStorageKey, nextFlat);
            }
          }
        } catch (err) {
          console.warn(`[useCardPoolSync] Lỗi vá cục bộ ${dataStorageKey}:`, err);
        }
      }

      // 3. Đồng bộ bất biến Kho Master Lai (RAM Mirror 0ms <-> IndexedDB) — KHÔNG gọi bumpMasterDataVersion()
      /** @type {'vocab' | 'sentence'} */
      const otherMode = resolvedMode === 'sentence' ? 'vocab' : 'sentence';
      /** @type {Array<'vocab' | 'sentence'>} */
      const modesToSync = isReviewMode
        ? [resolvedMode, otherMode]
        : [resolvedMode];

      (async () => {
        for (const mode of modesToSync) {
          const masterDataKey = `fc_master_data_${resolvedLang}_${mode}`;
          try {
            let masterData = getMasterDataCache(masterDataKey);
            if (
              !masterData ||
              typeof masterData !== 'object' ||
              Array.isArray(masterData)
            ) {
              masterData = await FcDB.get(masterDataKey);
            }
            if (
              !masterData ||
              typeof masterData !== 'object' ||
              Array.isArray(masterData)
            ) {
              continue;
            }

            /** @type {Record<string, any>} */
            const nextMaster = { ...masterData };
            let updatedMaster = false;

            Object.keys(masterData).forEach((levelKey) => {
              const levelArr = masterData[levelKey];
              if (!Array.isArray(levelArr)) return;
              const mIdx = findCardIndex(levelArr, cardTerm, {
                ...crossPoolHint,
                dataMode: mode
              });
              if (mIdx !== -1) {
                const nextLevelArr = [...levelArr];
                nextLevelArr[mIdx] = mergeCardFieldsSafely(
                  nextLevelArr[mIdx],
                  patchData
                );
                nextMaster[levelKey] = nextLevelArr;
                updatedMaster = true;
              }
            });

            if (updatedMaster) {
              setMasterDataCache(masterDataKey, nextMaster);
              await FcDB.set(masterDataKey, nextMaster);
            }
          } catch (err) {
            console.warn(
              `[useCardPoolSync] Lỗi đồng bộ Kho Master Lai (${masterDataKey}):`,
              err
            );
          }
        }
      })();
    },
    [
      coreDataMode,
      coreLang,
      coreRef,
      externalMountedRef,
      latestStateRef,
      setCards,
      setIncorrectList,
      setMastered,
      setNotebook
    ]
  );

  return { syncCardAcrossPools };
};

export default useCardPoolSync;