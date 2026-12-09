// ============================================================================
// FILE 83b/93: src/hooks/app/useRetryBagManager.js
// NGUỒN GỐC: Tách Sóng 2 từ src/hooks/useAppLogic.js (Block 6.4 - Ver 1.6)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 10/12/2026 - 05:40 (GMT+7)
// NHIỆM VỤ: Chuyên trách toàn bộ hệ thống Túi Nháp Toàn Cục (`globalRetryBag`)
//           cho trọn bộ 10/10 Mini-Games:
//           1. Bộ Pure Helpers chuẩn hóa Unicode NFC (`normalizeKey`,
//              `normalizeWordSignature`, `extractRetryKey`,
//              `getRetryCandidateKeys`, `normalizeRetryItem`) khớp 1:1 với
//              Validator của `src/services/db.js`.
//           2. Tự động đẩy (hoist) top-level `term` & `definition` cho các
//              game chuẩn, bảo vệ thẻ khuyết nghĩa không bị `db.js` từ chối.
//           3. Hàng đợi ghi phân vùng ngôn ngữ (`pendingRetryPersistMapRef`)
//              chuẩn React 18 StrictMode (0 I/O trong state updater, chống
//              race condition khi đổi ngôn ngữ trong cùng 1 tick).
//           4. Giới hạn 100 thẻ gần nhất / loại game chống phình IndexedDB,
//              thuần ngoại ngữ ('en' | 'zh', R06A = 0), sạch 0/0/0/0 Radar
//              & 0 lỗi `tsc -p jsconfig.json --noEmit`.
// ============================================================================

import { useRef, useEffect, useCallback } from 'react';
import { FcDB } from '@/services/db';

// ============================================================================
// 1. CONSTANTS & PURE RETRY-KEY HELPERS (KHỚP 1:1 VỚI db.js)
// ============================================================================

const SPECIALIZED_RETRY_GAMES = new Set([
  'oddoneout',
  'fillblank',
  'spotmistake',
  'listening',
  'reading'
]);

const MAX_RETRY_ITEMS_PER_GAME = 100;

/**
 * Chuẩn hóa khóa văn bản theo Unicode NFC + trim + lowercase
 * @param {any} val
 * @returns {string}
 */
export const normalizeKey = (val) => {
  if (val === undefined || val === null) return '';
  const str = String(val).trim().toLowerCase();
  return typeof str.normalize === 'function' ? str.normalize('NFC') : str;
};

/**
 * Chuẩn hóa chữ ký mảng từ (dùng phân biệt bộ từ trong game OddOneOut)
 * @param {any} words
 * @returns {string}
 */
export const normalizeWordSignature = (words) => {
  if (!Array.isArray(words)) return '';
  return words.map((w) => normalizeKey(w)).join('|');
};

/**
 * Chọn chuỗi không rỗng đầu tiên trong danh sách ứng viên
 * @param {Array<any>} candidates
 * @returns {string}
 */
const pickFirstNonEmptyString = (candidates) => {
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
};

/**
 * Trích xuất khóa định danh chính theo từng gameType — khớp 1:1 với db.js
 * @param {any} item
 * @param {string} [gameType='']
 * @returns {string}
 */
export const extractRetryKey = (item, gameType = '') => {
  if (!item || typeof item !== 'object') return '';

  switch (gameType) {
    case 'listening':
      return pickFirstNonEmptyString([
        item.audioScript,
        item.questionText,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'reading': {
      const qText =
        typeof item.questionText === 'string' ? item.questionText.trim() : '';
      const pCtx =
        typeof item.passageContext === 'string'
          ? item.passageContext.trim()
          : '';
      if (qText && pCtx) return `${qText}::${pCtx}`;
      return pickFirstNonEmptyString([
        qText,
        pCtx,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    }
    case 'fillblank':
      return pickFirstNonEmptyString([
        item.displaySentence,
        item.targetWord,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'spotmistake':
      return pickFirstNonEmptyString([
        item.wrongSentence,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    case 'oddoneout':
      return pickFirstNonEmptyString([
        item.oddWord,
        item.term,
        item.origin?.term,
        item.question?.term
      ]);
    default:
      return pickFirstNonEmptyString([
        item.term,
        item.origin?.term,
        item.question?.term,
        item.displaySentence,
        item.wrongSentence,
        item.oddWord,
        item.audioScript,
        item.questionText
      ]);
  }
};

/**
 * Lấy tập toàn bộ khóa ứng viên chuẩn hóa NFC để removeFromRetryBag không bao giờ lệch khóa
 * @param {any} item
 * @param {string} [gameType='']
 * @returns {string[]}
 */
export const getRetryCandidateKeys = (item, gameType = '') => {
  if (!item || typeof item !== 'object') return [];
  const rawList = [
    extractRetryKey(item, gameType),
    item.term,
    item.origin?.term,
    item.question?.term,
    item.displaySentence,
    item.targetWord,
    item.wrongSentence,
    item.oddWord,
    item.audioScript,
    item.questionText,
    item.passageContext
  ];
  /** @type {Set<string>} */
  const keySet = new Set();
  for (const val of rawList) {
    const k = normalizeKey(val);
    if (k) keySet.add(k);
  }
  return Array.from(keySet);
};

/**
 * Tự động đẩy (hoist) top-level term & definition để tương thích 100% Validator của db.js
 * @param {string} gameType
 * @param {Record<string, any>} questionData
 * @returns {Record<string, any>}
 */
export const normalizeRetryItem = (gameType, questionData) => {
  const cloned = { ...questionData };
  const nestedOrigin =
    cloned.origin && typeof cloned.origin === 'object' ? cloned.origin : null;
  const nestedQuestion =
    cloned.question && typeof cloned.question === 'object'
      ? cloned.question
      : null;

  if (!SPECIALIZED_RETRY_GAMES.has(gameType)) {
    const rawTerm =
      cloned.term ||
      nestedQuestion?.term ||
      nestedOrigin?.term ||
      cloned.displaySentence ||
      '';
    const rawDef =
      cloned.definition ||
      nestedQuestion?.definition ||
      nestedOrigin?.definition ||
      cloned.meaning ||
      nestedQuestion?.meaning ||
      nestedOrigin?.meaning ||
      '';

    if (typeof rawTerm === 'string' && rawTerm.trim()) {
      cloned.term = rawTerm.trim();
    }
    if (typeof rawDef === 'string' && rawDef.trim()) {
      cloned.definition = rawDef.trim();
    } else if (cloned.term) {
      // Bảo vệ trường hợp thẻ khuyết nghĩa không bị db.js từ chối rút ra câm lặng
      cloned.definition = cloned.term;
    }
  }

  return cloned;
};

// ============================================================================
// 2. MAIN SUB-HOOK: useRetryBagManager
// ============================================================================

/**
 * @typedef {Object} RetryBagManagerParams
 * @property {import('react').MutableRefObject<Record<string, any>>} latestStateRef
 * @property {Record<string, any>} globalRetryBag
 * @property {boolean} isDbReady
 * @property {import('react').Dispatch<import('react').SetStateAction<any>>} setGlobalRetryBag
 */

/**
 * Hook quản lý Túi Nháp Toàn Cục (`addToRetryBag` / `removeFromRetryBag`) +
 * đồng bộ hậu commit xuống IndexedDB (`FcDB`) theo đúng phân vùng ngôn ngữ ('en' | 'zh')
 * @param {RetryBagManagerParams} params
 */
export const useRetryBagManager = ({
  latestStateRef,
  globalRetryBag,
  isDbReady,
  setGlobalRetryBag
}) => {
  const pendingRetryPersistMapRef = useRef(
    /** @type {Map<string, Record<string, any>>} */ (new Map())
  );

  // Hàng đợi Map đa phân vùng ngôn ngữ: chống tuyệt đối race condition khi đổi ngôn ngữ trong cùng 1 tick
  useEffect(() => {
    if (!isDbReady || pendingRetryPersistMapRef.current.size === 0) return;
    if (!FcDB || typeof FcDB.set !== 'function') return;

    const entries = Array.from(pendingRetryPersistMapRef.current.entries());
    pendingRetryPersistMapRef.current.clear();

    entries.forEach(([targetLang, bagSnapshot]) => {
      const safeTargetLang = targetLang === 'zh' ? 'zh' : 'en';
      FcDB.set('fc_global_retry_bag_' + safeTargetLang, bagSnapshot).catch(
        () => {}
      );
    });
  }, [globalRetryBag, isDbReady]);

  // Thêm câu hỏi sai / chưa thuộc vào Túi Nháp theo từng loại game (chống trùng, trần 100 thẻ/game)
  const addToRetryBag = useCallback(
    /**
     * @param {string} gameType
     * @param {Record<string, any>} questionData
     */
    (gameType, questionData) => {
      if (!gameType || !questionData || typeof questionData !== 'object') return;
      const normalizedItem = normalizeRetryItem(gameType, questionData);
      const termToCheck = extractRetryKey(normalizedItem, gameType);
      const targetKey = normalizeKey(termToCheck);
      if (!targetKey) return;

      const safeLang = latestStateRef.current?.lang === 'zh' ? 'zh' : 'en';

      setGlobalRetryBag((/** @type {any} */ prev) => {
        const safePrev = prev && typeof prev === 'object' ? prev : {};
        const currentBag = Array.isArray(safePrev[gameType])
          ? safePrev[gameType]
          : [];

        const isDup = currentBag.some((/** @type {any} */ item) => {
          const itemKey = normalizeKey(extractRetryKey(item, gameType));
          if (!itemKey) return false;
          if (
            gameType === 'oddoneout' &&
            Array.isArray(item.words) &&
            Array.isArray(normalizedItem.words)
          ) {
            return (
              itemKey === targetKey &&
              normalizeWordSignature(item.words) ===
                normalizeWordSignature(normalizedItem.words)
            );
          }
          return itemKey === targetKey;
        });

        if (isDup) return safePrev;

        // Giới hạn 100 thẻ gần nhất / loại game chống phình IndexedDB
        const updatedList = [...currentBag, normalizedItem].slice(
          -MAX_RETRY_ITEMS_PER_GAME
        );
        const nextBag = {
          ...safePrev,
          [gameType]: updatedList
        };
        pendingRetryPersistMapRef.current.set(safeLang, nextBag);
        return nextBag;
      });
    },
    [latestStateRef, setGlobalRetryBag]
  );

  // Gỡ câu hỏi đã làm đúng khỏi Túi Nháp (khớp chính xác cho OddOneOut, Reading & mọi game chuẩn)
  const removeFromRetryBag = useCallback(
    /**
     * @param {string} gameType
     * @param {any} termToRemove
     * @param {any} [extraData=null]
     */
    (gameType, termToRemove, extraData = null) => {
      if (!gameType || !termToRemove) return;
      const targetKey = normalizeKey(termToRemove);
      if (!targetKey) return;

      const safeLang = latestStateRef.current?.lang === 'zh' ? 'zh' : 'en';
      const extraPassageKey =
        gameType === 'reading' && typeof extraData === 'string'
          ? normalizeKey(extraData)
          : '';
      const extraOddWordsSig =
        gameType === 'oddoneout' && Array.isArray(extraData)
          ? normalizeWordSignature(extraData)
          : '';

      setGlobalRetryBag((/** @type {any} */ prev) => {
        const safePrev = prev && typeof prev === 'object' ? prev : {};
        const currentBag = Array.isArray(safePrev[gameType])
          ? safePrev[gameType]
          : [];
        if (currentBag.length === 0) return safePrev;

        const newBag = currentBag.filter((/** @type {any} */ item) => {
          const primaryKey = normalizeKey(extractRetryKey(item, gameType));

          if (
            gameType === 'oddoneout' &&
            extraOddWordsSig &&
            Array.isArray(item?.words)
          ) {
            if (
              primaryKey === targetKey &&
              normalizeWordSignature(item.words) === extraOddWordsSig
            ) {
              return false;
            }
            return true;
          }

          if (gameType === 'reading' && extraPassageKey) {
            const itemQuestionKey = normalizeKey(item?.questionText);
            const itemPassageKey = normalizeKey(item?.passageContext);
            if (
              itemQuestionKey === targetKey &&
              itemPassageKey === extraPassageKey
            ) {
              return false;
            }
            return true;
          }

          const candidateKeys = getRetryCandidateKeys(item, gameType);
          return !candidateKeys.includes(targetKey);
        });

        if (newBag.length === currentBag.length) return safePrev;

        const nextBag = {
          ...safePrev,
          [gameType]: newBag
        };
        pendingRetryPersistMapRef.current.set(safeLang, nextBag);
        return nextBag;
      });
    },
    [latestStateRef, setGlobalRetryBag]
  );

  return {
    addToRetryBag,
    removeFromRetryBag
  };
};

export default useRetryBagManager;