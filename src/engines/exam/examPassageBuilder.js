// ============================================================================
// FILE: src/engines/exam/examPassageBuilder.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Luồng Đọc Hiểu & Tổ Kén (Passage Builder)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 13:11 (GMT+7)
// NHIỆM VỤ: Mô-đun chuyên trách Luồng Đọc Hiểu (Passage Grouping & Reading đơn):
//           1. Quản lý khóa đồng thời `_passageLocks` / `_passageLockTimers` (5p)
//              chống Poisoned Cache trên `engineCtx`, bẻ kén câu hỏi con (`mcq`,
//              `tfng`, `fill_blank`), tự vá tổ kén thiếu câu, kiểm định QA &
//              Commit pha 2 lên `originalMetadata`.
//           2. Nâng cấp Ver 1.1 (Phase 1 — Lượt 4/6):
//              - Nạp Merge-Safe (`ensureHydrated`) cho `InstantDedupLedger` &
//                `QuestionBankStore` (`cocoon`) trước khi AI đúc Tổ Kén.
//              - Bơm khối `buildScopedAvoidancePrompt(..., { isCocoon: true })`
//                từ `aiFactoryUtils.js` (<= 12 đoạn văn cùng phân vùng + <= 8
//                thực thể bão hòa, cô lập tuyệt đối EN / ZH).
//              - Kiểm định trùng Tổ Kén 3 tầng (`Blacklist` + `Exact FNV-1a` +
//                `Jaccard >= 0.55`) đúng 1 lần duy nhất trong `loadOrForgePassage`:
//                nếu trùng thì ném `[Duplicate Detected]` kích hoạt nhánh `.catch`
//                tự giải phóng `_passageLocks[groupId]` chống Poisoned Cache.
//              - Zero-Delay Commit (0ms) vào `InstantDedupLedger` và Auto-Vault
//                đúng 1 lần vào `fc_qbank_{lang}_cocoon` qua `QuestionBankStore`.
//           - Bảo toàn 1/1 named export (`hydratePassageFlow`), 0 export default
//             thừa (`Knip = 0`), sạch `tsc` & Radar (`R05 = 0`, `R06A = 0`, `R06B = 0`).
// ============================================================================

import { shuffleArray } from '../../utils/helpers.js';
import { hasPositionLockedOption } from '../../utils/aiRuntimeUtils.js';
import { AiFactoryEngine } from '../aiFactory.js';
import { buildScopedAvoidancePrompt } from '../factory/aiFactoryUtils.js';
import { InstantDedupLedger } from '../bank/instantDedupLedger.js';
import { QuestionBankStore } from '../bank/questionBankStore.js';
import {
  getErrorMessage,
  normalizeCompare,
  resolvePassageMcqCorrectIndex
} from './examChoiceShuffler.js';
import {
  getMergedHistory,
  safeAddTotalTokens,
  applyClozeBlank,
  validateRawQuestionData
} from './examLanguageGuard.js';

/**
 * Hợp đồng ngữ cảnh truyền từ `examAiHydrator.js` (bảo toàn 16/16 thuộc tính gốc
 * và hỗ trợ tùy chọn metadata chuyên đề cho Phase 1).
 * @typedef {Object} PassageHydrateContext
 * @property {Record<string, any>} engineCtx
 * @property {Record<string, any> | null | undefined} originalMetadata
 * @property {Record<string, any>} safeMeta
 * @property {'en' | 'zh'} targetLang
 * @property {string} effectiveTrack
 * @property {any} level
 * @property {any} type
 * @property {string} tType
 * @property {string} aiTopic
 * @property {boolean} isMinigame
 * @property {boolean} tryOfflineFirst
 * @property {string} apiKey
 * @property {any[]} passedHistory
 * @property {string} userGrammarConstraint
 * @property {(targetType: any) => any} fetchFromOfflinePool
 * @property {(itemType: any) => string} autoHarvest
 * @property {string} [contentTier]
 * @property {string} [grammarTopicId]
 * @property {string} [grammarLabel]
 */

/**
 * Kết quả phân nhánh tường minh cho Luồng Đọc Hiểu:
 * - `earlyReturn: true`: nhánh Mini-Game (`ReadingGame`), trả thẳng nguyên Tổ kén.
 * - `earlyReturn: false`: nhánh Mock Test, trả câu con đã bẻ kén & qua kiểm định QA.
 * @typedef {{ earlyReturn: true, result: Record<string, any> } | { earlyReturn: false, generatedData: Record<string, any>, harvestId: string | null, isNewHarvest: boolean, isFromHarvestPool: boolean }} PassageHydrateResult
 */

/**
 * Nạp an toàn RAM Mirror của Sổ Tay Chống Trùng & Kho Tổ Kén trước khi gọi AI.
 * @param {'en' | 'zh'} targetLang
 * @returns {Promise<void>}
 */
const ensureCocoonBankHydrated = async (targetLang) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  const safeBank = /** @type {any} */ (QuestionBankStore);
  /** @type {Promise<any>[]} */
  const tasks = [];

  if (safeLedger && typeof safeLedger.ensureHydrated === 'function') {
    tasks.push(safeLedger.ensureHydrated(targetLang).catch(() => null));
  }
  if (safeBank && typeof safeBank.ensureHydrated === 'function') {
    tasks.push(safeBank.ensureHydrated(targetLang, 'cocoon').catch(() => null));
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

/**
 * Dựng khối chỉ dẫn chống lặp đúng chuyên đề & đa dạng hóa nhân vật cho Tổ Kén.
 * @param {Record<string, any>} cocoonScopeCtx
 * @param {'en' | 'zh'} targetLang
 * @returns {string}
 */
const buildCocoonScopedPrompt = (cocoonScopeCtx, targetLang) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  if (!safeLedger) return '';

  let scope = null;
  if (typeof safeLedger.buildPromptScope === 'function') {
    scope = safeLedger.buildPromptScope(cocoonScopeCtx);
  } else if (typeof safeLedger.getScopedAvoidanceContext === 'function') {
    scope = safeLedger.getScopedAvoidanceContext(cocoonScopeCtx);
  }
  if (!scope || typeof scope !== 'object') return '';

  return buildScopedAvoidancePrompt({
    recentExamples: Array.isArray(scope.recentExamples) ? scope.recentExamples : [],
    overusedEntities: Array.isArray(scope.overusedEntities)
      ? scope.overusedEntities
      : [],
    lang: targetLang,
    isCocoon: true
  });
};

// ============================================================================
// CHIẾN DỊCH ĐỌC HIỂU: THUẬT TOÁN "BẺ KÉN" (PASSAGE GROUPING + READING ĐƠN)
// ============================================================================

/**
 * Điều phối nạp/đúc Tổ kén Đọc Hiểu (có chống Poisoned Cache bằng `_passageLocks`
 * trên `engineCtx`), chống lặp 3 tầng + Auto-Vault đúng 1 lần vào `fc_qbank_{lang}_cocoon`
 * và bẻ kén câu hỏi con cho Mock Test hoặc trả nguyên Tổ kén cho Mini-Game.
 * @param {PassageHydrateContext} ctx
 * @returns {Promise<PassageHydrateResult>}
 */
export const hydratePassageFlow = async (ctx) => {
  const {
    engineCtx,
    originalMetadata,
    safeMeta,
    targetLang,
    effectiveTrack,
    level,
    type,
    tType,
    aiTopic,
    isMinigame,
    tryOfflineFirst,
    apiKey,
    passedHistory,
    userGrammarConstraint,
    fetchFromOfflinePool,
    autoHarvest,
    contentTier,
    grammarTopicId,
    grammarLabel
  } = ctx;

  const safeFactory = /** @type {any} */ (AiFactoryEngine);
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  const safeBank = /** @type {any} */ (QuestionBankStore);
  const groupId = safeMeta.passageGroup || null;
  const qIndex = safeMeta.questionIndexInPassage || 0;

  const resolvedTier =
    contentTier ||
    safeMeta.contentTier ||
    (Array.isArray(safeMeta.contentTiers) ? safeMeta.contentTiers[0] : '') ||
    'middle';
  const resolvedTopicId =
    grammarTopicId ||
    (safeMeta.grammarFocusId && safeMeta.grammarFocusId !== 'auto'
      ? String(safeMeta.grammarFocusId)
      : '') ||
    '';
  const resolvedGrammarLabel = grammarLabel || safeMeta.grammarLabel || '';

  const loadOrForgePassage = async () => {
    /** @type {any} */
    let pData = null;
    /** @type {any} */
    let pLastErr = null;
    const pType = tType.includes('reading') ? 'ielts_reading_passage' : type;

    if (tryOfflineFirst) {
      const picked = fetchFromOfflinePool(pType);
      if (
        picked &&
        picked.content &&
        String(picked.content.passage || '').trim() &&
        Array.isArray(picked.content.questions) &&
        picked.content.questions.length > 0
      ) {
        const cloned = JSON.parse(JSON.stringify(picked.content));
        cloned.questions = cloned.questions.filter(
          (/** @type {any} */ q) =>
            q &&
            typeof q === 'object' &&
            String(q.questionText || '').trim() !== '' &&
            String(q.correctAnswer || '').trim() !== ''
        );
        if (cloned.questions.length > 0) {
          pData = cloned;
          pData._harvestId = picked.id;
          pData._isNewHarvest = false;
          console.log('[ExamEngine] Offline Passage Hit: ' + picked.id);
        }
      }
    }

    if (!pData) {
      try {
        if (!apiKey) throw new Error('Missing API Key');

        // Merge-Safe Hydration trước khi dựng Prompt & kiểm định trùng lặp
        await ensureCocoonBankHydrated(targetLang);

        const cocoonScopeCtx = {
          lang: targetLang,
          bankType: 'cocoon',
          type: pType,
          level,
          contentTier: resolvedTier,
          grammarTopicId: resolvedTopicId,
          grammarLabel: resolvedGrammarLabel,
          topic: aiTopic || safeMeta.topic || 'General',
          originGame: 'reading',
          source: 'ai'
        };

        const freshHistory = getMergedHistory(passedHistory);
        const scopedAvoidancePrompt = buildCocoonScopedPrompt(
          cocoonScopeCtx,
          targetLang
        );
        const baseHistoryPrompt =
          safeFactory && freshHistory.length > 0
            ? safeFactory.getHistoryPrompt(freshHistory)
            : '';
        const historyPrompt =
          userGrammarConstraint + scopedAvoidancePrompt + baseHistoryPrompt;

        const parsed = await safeFactory.forgeContext(
          'reading_passage',
          level,
          targetLang,
          apiKey,
          aiTopic,
          historyPrompt,
          'sentence',
          false
        );

        const validQuestions = Array.isArray(parsed?.questions)
          ? parsed.questions.filter(
              (/** @type {any} */ q) =>
                q &&
                typeof q === 'object' &&
                String(q.questionText || '').trim() !== '' &&
                String(q.correctAnswer || '').trim() !== ''
            )
          : [];

        if (!parsed || !String(parsed.passage || '').trim() || validQuestions.length === 0) {
          throw new Error('Ảo giác AI: Tổ kén đọc hiểu bị rỗng hoặc thiếu câu hỏi con hợp lệ.');
        }

        parsed.questions = validQuestions;
        safeAddTotalTokens(parsed._tokenUsage);

        // Chốt D5 & E10: Kiểm định trùng lặp 3 tầng (Blacklist + Exact + Jaccard >= 0.55)
        // đúng 1 lần trong loadOrForgePassage -> nếu trùng ném lỗi để .catch() xóa khóa chống Poisoned Cache
        if (safeLedger && typeof safeLedger.checkCandidate === 'function') {
          const dupCheck = safeLedger.checkCandidate(parsed, cocoonScopeCtx);
          if (dupCheck && dupCheck.isDuplicate) {
            throw new Error(
              `[Duplicate Detected] Tổ kén Đọc Hiểu trùng lặp (${dupCheck.reason || 'duplicate'}). Ép AI đúc lại.`
            );
          }
        }

        // Zero-Delay Producer Commit (0ms) vào Sổ Tay Chống Trùng + Auto-Vault 1 lần vào fc_qbank_{lang}_cocoon
        if (safeLedger && typeof safeLedger.commitCandidate === 'function') {
          safeLedger.commitCandidate(parsed, cocoonScopeCtx);
        }
        if (safeBank && typeof safeBank.autoVault === 'function') {
          safeBank.autoVault(parsed, cocoonScopeCtx);
        }
        if (typeof engineCtx._syncMemory === 'function') {
          engineCtx._syncMemory(parsed, pType);
        }

        pData = parsed;
        pData._harvestId = autoHarvest(pType);
        pData.id = pData._harvestId;
        pData._isNewHarvest = true;
      } catch (e) {
        pLastErr = e;
      }
      if (!pData) throw pLastErr || new Error('Passage generation failed');
    }

    return pData;
  };

  if (!engineCtx._passageLocks) engineCtx._passageLocks = {};
  if (!engineCtx._passageLockTimers) engineCtx._passageLockTimers = {};

  /** @type {Promise<any>} */
  let passagePromise;
  if (groupId) {
    if (!engineCtx._passageLocks[groupId]) {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timerId = null;

      const createdPromise = loadOrForgePassage().catch((err) => {
        // Chỉ dọn khóa & timer đúng danh tính phiên hiện tại (chống xóa nhầm phiên mới sau clearVolatileMemory)
        if (timerId !== null && engineCtx._passageLockTimers[groupId] === timerId) {
          clearTimeout(timerId);
          delete engineCtx._passageLockTimers[groupId];
        } else if (
          timerId === null &&
          engineCtx._passageLocks[groupId] === createdPromise &&
          engineCtx._passageLockTimers[groupId]
        ) {
          clearTimeout(engineCtx._passageLockTimers[groupId]);
          delete engineCtx._passageLockTimers[groupId];
        }
        if (engineCtx._passageLocks[groupId] === createdPromise) {
          delete engineCtx._passageLocks[groupId];
        }
        throw err;
      });

      engineCtx._passageLocks[groupId] = createdPromise;
      if (engineCtx._passageLockTimers[groupId]) {
        clearTimeout(engineCtx._passageLockTimers[groupId]);
      }
      timerId = setTimeout(() => {
        if (engineCtx._passageLocks[groupId] === createdPromise) {
          delete engineCtx._passageLocks[groupId];
        }
        if (engineCtx._passageLockTimers[groupId] === timerId) {
          delete engineCtx._passageLockTimers[groupId];
        }
      }, 300000);
      engineCtx._passageLockTimers[groupId] = timerId;
    }
    passagePromise = engineCtx._passageLocks[groupId];
  } else {
    passagePromise = loadOrForgePassage();
  }

  try {
    const passageSet = await passagePromise;

    // Nhánh Mini-Game (ReadingGame): Trả nguyên Tổ kén với id riêng của passageSet
    if (isMinigame) {
      return {
        earlyReturn: true,
        result: {
          id: passageSet.id || autoHarvest('reading_passage'),
          harvestId: passageSet._harvestId || null,
          isNewHarvest: Boolean(passageSet._isNewHarvest),
          metadata: safeMeta,
          content: passageSet,
          timestamp: Date.now()
        }
      };
    }

    /** @type {any} */
    let qData = passageSet.questions[qIndex];
    let isRescuedPassageChild = false;

    if (!qData) {
      console.warn(
        '[ExamEngine] Ảo giác AI: Tổ kén thiếu câu hỏi số ' +
          (qIndex + 1) +
          '. Kích hoạt Tự vá Tổ kén.'
      );
      const fallbackQ = passageSet.questions[0];
      if (fallbackQ) {
        qData = { ...fallbackQ, questionText: `${fallbackQ.questionText} (Review)` };
      } else {
        qData = {
          type: 'tfng',
          questionText: 'This passage is informative and provides useful details.',
          options: ['True', 'False', 'Not Given'],
          correctAnswer: 'True',
          explanation: 'Hệ thống tự động bù đắp do AI sinh thiếu câu hỏi.'
        };
      }
      isRescuedPassageChild = true;
    }

    const originalType = safeMeta._originalType || safeMeta.type || type;
    const subType = String(qData.type || 'mcq')
      .toLowerCase()
      .trim();
    safeMeta._originalType = originalType;
    safeMeta._subType = subType;

    /** @type {Record<string, any>} */
    const tempGeneratedData = {
      passage: passageSet.passage,
      explanation: qData.explanation || '',
      isAiGenerated: !isRescuedPassageChild,
      _isRescued: isRescuedPassageChild
    };

    if (subType === 'fill_blank') {
      tempGeneratedData.targetWord = String(qData.correctAnswer || '').trim();
      tempGeneratedData.displaySentence = applyClozeBlank(
        qData.questionText,
        tempGeneratedData.targetWord
      );
      safeMeta.type = 'ioe_fill_blank';
    } else if (subType === 'tfng') {
      tempGeneratedData.term = qData.questionText;
      const cleanTfngAns = normalizeCompare(qData.correctAnswer);
      const isTrue = cleanTfngAns === 'true' || cleanTfngAns === 't';
      const isFalse = cleanTfngAns === 'false' || cleanTfngAns === 'f';
      const isNotGiven =
        cleanTfngAns === 'not given' || cleanTfngAns === 'ng' || cleanTfngAns === 'notgiven';

      tempGeneratedData.options = [
        { text: 'True', isCorrect: isTrue },
        { text: 'False', isCorrect: isFalse },
        { text: 'Not Given', isCorrect: isNotGiven }
      ];
      if (!tempGeneratedData.options.some((/** @type {any} */ o) => o.isCorrect)) {
        tempGeneratedData.options[0].isCorrect = true;
      }
      safeMeta.type = 'ioe_multiple_choice';
    } else {
      tempGeneratedData.term = qData.questionText;
      const rawOpts =
        Array.isArray(qData.options) && qData.options.length > 0
          ? qData.options
          : ['A', 'B', 'C', 'D'];
      const correctIdx = resolvePassageMcqCorrectIndex(rawOpts, qData.correctAnswer);
      const mappedOptions = rawOpts.map((/** @type {any} */ o, /** @type {number} */ idx) => ({
        text: String(o || '').trim(),
        isCorrect: idx === correctIdx
      }));
      tempGeneratedData.options = hasPositionLockedOption(mappedOptions)
        ? mappedOptions
        : shuffleArray(mappedOptions);
      safeMeta.type = 'ioe_multiple_choice';
    }

    if (!isRescuedPassageChild) {
      const check = validateRawQuestionData(tempGeneratedData, safeMeta.type, false);
      if (!check.valid) {
        throw new Error(check.reason);
      }
      if (
        typeof engineCtx._sanitizeAiItem === 'function' &&
        !engineCtx._sanitizeAiItem(tempGeneratedData, safeMeta.type, effectiveTrack, level)
      ) {
        throw new Error(
          'Dữ liệu câu hỏi con vi phạm quy tắc (Ám sát sư phạm hoặc thiếu đáp án).'
        );
      }
    }

    // Pha 2 của Clone safeMeta: Chỉ đồng bộ lại metadata gốc SAU KHI đã pass QA 100%
    if (originalMetadata && typeof originalMetadata === 'object') {
      originalMetadata._originalType = safeMeta._originalType;
      originalMetadata._subType = safeMeta._subType;
      originalMetadata.type = safeMeta.type;
    }

    const harvestId = passageSet._harvestId || null;
    let isNewHarvest = false;
    if (passageSet._isNewHarvest && qIndex === 0) {
      isNewHarvest = true;
      tempGeneratedData._fullPassageData = passageSet;
    }
    const isFromHarvestPool = !passageSet._isNewHarvest;

    return {
      earlyReturn: false,
      generatedData: tempGeneratedData,
      harvestId,
      isNewHarvest,
      isFromHarvestPool
    };
  } catch (e) {
    console.error(
      '[ExamEngine] Passage Cocoon break failed for ' + (groupId || 'standalone') + ':',
      getErrorMessage(e)
    );
    throw e;
  }
};