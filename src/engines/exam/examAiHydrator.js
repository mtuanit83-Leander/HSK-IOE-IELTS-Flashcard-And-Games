// ============================================================================
// FILE: src/engines/exam/examAiHydrator.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Đường ống nạp & đúc câu hỏi Khảo thí / AI Thuần
// PHIÊN BẢN: Ver 1.6
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 13:15 (GMT+7)
// NHIỆM VỤ: Mô-đun điều phối đường ống nạp & đúc câu hỏi bất đồng bộ
//           (`executeHydrateQuestion`): đọc Kho đề Lai Offline (`FcDB`),
//           ủy thác Luồng Đọc Hiểu sang `examPassageBuilder.js`, điều phối
//           3 khối AI (Legacy 2-Shot, Fast 1-Shot, 7 dạng bài đặc thù),
//           Giáo trình 486 chuyên đề Multi-Select (`contentTiers[]`), Cách ly
//           Sư phạm từng ô gốc (`effectiveForgeLevel`), kiểm định cấu trúc &
//           3 tín hiệu ngôn ngữ, xáo trộn sạch bias nguồn và chuẩn hóa đầu ra.
//           Nâng cấp Ver 1.6 (Phase 1 — Lượt 5/6):
//           1. Nạp Merge-Safe (`ensureHydrated`) cho `InstantDedupLedger` &
//              `QuestionBankStore` đúng loại kho (`vocab`/`sentence`/`cocoon`)
//              trước khi dựng Prompt & kiểm định trùng lặp.
//           2. Bơm khối `buildScopedAvoidancePrompt` (<= 12 câu cùng chuyên đề
//              + <= 8 thực thể bão hòa, cô lập EN/ZH) song hành lịch sử toàn cục.
//           3. Nâng cấp `assertNotDuplicate` lên 3 tầng (`Blacklist` + `FNV-1a
//              64-bit` + Adaptive Jaccard & Content-Word Overlap) chạy song hành
//              `_isDuplicate` legacy.
//           4. Zero-Delay Producer Commit (0ms) vào `InstantDedupLedger` &
//              Auto-Vault bản nguyên mẫu (câu đơn + `listening` -> `cocoon` +
//              rã `match`/`match_hard`) vào đúng 1 trong 6 Kho Đề ngay sau QA.
//           - Bảo toàn 1/1 named export (`executeHydrateQuestion`), < 650 dòng,
//             0 export default thừa (`Knip = 0`), sạch `tsc` & Radar (`R05/R06`).
// ============================================================================

import { FcDB } from '../../services/db.js';
import { safeJsonParse, shuffleArray } from '../../utils/helpers.js';
import { IoeDataEngine } from '../pedagogyEngine.js';
import { MICRO_PROMPTS } from '../microPrompts.js';
import {
  normalizeContentTiers,
  pickNextSyllabusTarget,
  buildSyllabusPromptBlock
} from '../pedagogy/grammarSyllabusEngine.js';
import { AiFactoryEngine } from '../aiFactory.js';
import { buildScopedAvoidancePrompt } from '../factory/aiFactoryUtils.js';
import { GameAlgoEngine } from '../gameOfflineEngine.js';
import { InstantDedupLedger } from '../bank/instantDedupLedger.js';
import { QuestionBankStore } from '../bank/questionBankStore.js';
import {
  getErrorMessage,
  shuffleChoicesByQuestionType
} from './examChoiceShuffler.js';
import {
  resolveTargetLang,
  normalizeLevelList,
  normalizeTopicList,
  resolveTopicForAi,
  getMergedHistory,
  safeAddTotalTokens,
  applyClozeBlank,
  ensureFillBlankDistractors,
  ensureMcqOrientation,
  validateRawQuestionData
} from './examLanguageGuard.js';
import { hydratePassageFlow } from './examPassageBuilder.js';

// ============================================================================
// 1. HELPER GIÁO TRÌNH 486 CHUYÊN ĐỀ, KHO ĐỀ 6 KHO & SỔ TAY CHỐNG TRÙNG
// ============================================================================

/**
 * Kiểm tra đầu vào có chứa ít nhất 1 mã bậc độ sâu hợp lệ (`low`/`middle`/`high`).
 * @param {any} rawValue
 * @returns {boolean}
 */
const hasValidTierToken = (rawValue) => {
  if (rawValue === null || rawValue === undefined) return false;
  const items = Array.isArray(rawValue) ? rawValue : [rawValue];
  for (let i = 0; i < items.length; i += 1) {
    if (items[i] === null || items[i] === undefined) continue;
    const parts = String(items[i]).split(/[,+|]/);
    for (let j = 0; j < parts.length; j += 1) {
      const clean = parts[j].trim().toLowerCase();
      if (clean === 'low' || clean === 'middle' || clean === 'high') return true;
    }
  }
  return false;
};

/**
 * Đọc và chuẩn hóa cấu hình Giáo trình Multi-Select (`contentTiers[]` & `grammarFocusId`).
 * @param {Record<string, any>} safeMeta
 * @returns {{
 *   hasExplicitTier: boolean,
 *   hasPinnedFocus: boolean,
 *   contentTiers: Array<'low' | 'middle' | 'high'>,
 *   contentTier: 'low' | 'middle' | 'high',
 *   grammarFocusId: string
 * }}
 */
const readSyllabusMetaFlags = (safeMeta) => {
  const rawTierInput =
    safeMeta?.contentTiers !== undefined && safeMeta?.contentTiers !== null
      ? safeMeta.contentTiers
      : safeMeta?.contentTier;
  const hasExplicitTier = hasValidTierToken(rawTierInput);
  const contentTiers = normalizeContentTiers(rawTierInput);
  const contentTier = contentTiers[0] || 'middle';
  const rawFocus = String(safeMeta?.grammarFocusId || '').trim();
  const hasPinnedFocus = Boolean(rawFocus && rawFocus.toLowerCase() !== 'auto');
  return {
    hasExplicitTier,
    hasPinnedFocus,
    contentTiers,
    contentTier,
    grammarFocusId: hasPinnedFocus ? rawFocus : 'auto'
  };
};

/**
 * Ánh xạ loại câu hỏi nội bộ sang `gameType` chuẩn của `GrammarSyllabusEngine`.
 * @param {string} tType
 * @param {{ isSentenceMode?: boolean, isReadingFlow?: boolean }} [ctx={}]
 * @returns {string}
 */
const resolveSyllabusGameType = (tType, ctx = {}) => {
  if (ctx.isReadingFlow || tType.includes('reading')) return 'reading_passage';
  if (tType.includes('fill_blank') || tType.includes('fillblank')) return 'fill_blank';
  if (tType.includes('spot_mistake') || tType.includes('spotmistake')) return 'spot_mistake';
  if (tType.includes('scramble')) return 'scramble';
  if (tType.includes('listening')) return 'listening';
  if (ctx.isSentenceMode || tType.includes('grammar') || tType.includes('multiple_choice')) {
    return 'grammar_mcq';
  }
  return '';
};

/**
 * Định tuyến loại kho (`vocab` / `sentence` / `cocoon`) tương ứng với dạng câu hỏi đơn.
 * @param {string} tType
 * @param {boolean} isSentenceMode
 * @returns {'vocab' | 'sentence' | 'cocoon'}
 */
const resolveProducerBankType = (tType, isSentenceMode) => {
  if (tType.includes('listening') || tType.includes('reading')) return 'cocoon';
  if (
    tType.includes('fill_blank') ||
    tType.includes('fillblank') ||
    tType.includes('spot_mistake') ||
    tType.includes('spotmistake') ||
    tType.includes('scramble') ||
    tType.includes('grammar')
  ) {
    return 'sentence';
  }
  if (
    tType.includes('odd_one_out') ||
    tType.includes('oddoneout') ||
    tType.includes('pronunciation') ||
    tType.includes('image_quiz') ||
    tType.includes('imagequiz')
  ) {
    return 'vocab';
  }
  return isSentenceMode ? 'sentence' : 'vocab';
};

/**
 * Nạp Merge-Safe cho `InstantDedupLedger` & `QuestionBankStore` trước khi gọi AI.
 * @param {'en' | 'zh'} targetLang
 * @param {'vocab' | 'sentence' | 'cocoon'} bankType
 * @returns {Promise<void>}
 */
const ensureProducerBankHydrated = async (targetLang, bankType) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  const safeBank = /** @type {any} */ (QuestionBankStore);
  /** @type {Promise<any>[]} */
  const tasks = [];
  if (safeLedger && typeof safeLedger.ensureHydrated === 'function') {
    tasks.push(safeLedger.ensureHydrated(targetLang).catch(() => null));
  }
  if (safeBank && typeof safeBank.ensureHydrated === 'function') {
    tasks.push(safeBank.ensureHydrated(targetLang, bankType).catch(() => null));
  }
  if (tasks.length > 0) await Promise.all(tasks);
};

/**
 * Dựng khối chỉ dẫn chống lặp đúng chuyên đề & đa dạng hóa thực thể từ `InstantDedupLedger`.
 * @param {Record<string, any>} scopeCtx
 * @param {'en' | 'zh'} targetLang
 * @param {boolean} isCocoon
 * @returns {string}
 */
const buildProducerScopedPrompt = (scopeCtx, targetLang, isCocoon) => {
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  if (!safeLedger) return '';
  const scope =
    typeof safeLedger.buildPromptScope === 'function'
      ? safeLedger.buildPromptScope(scopeCtx)
      : typeof safeLedger.getScopedAvoidanceContext === 'function'
        ? safeLedger.getScopedAvoidanceContext(scopeCtx)
        : null;
  if (!scope || typeof scope !== 'object') return '';
  return buildScopedAvoidancePrompt({
    recentExamples: Array.isArray(scope.recentExamples) ? scope.recentExamples : [],
    overusedEntities: Array.isArray(scope.overusedEntities)
      ? scope.overusedEntities
      : [],
    lang: targetLang,
    isCocoon
  });
};

/**
 * Dựng chỉ dẫn bổ sung nhẹ khi nhánh `ioe_fill_blank` chạy theo `grammarId` legacy.
 * @param {string} userGrammarConstraint
 * @param {'en' | 'zh'} targetLang
 * @param {boolean} isHellMode
 * @returns {string}
 */
const buildLegacyFillBlankGuardInstruction = (
  userGrammarConstraint,
  targetLang,
  isHellMode
) => {
  let instruction = '\n[YÊU CẦU SƯ PHẠM CHO GAME ĐIỀN TỪ (LEGACY GRAMMAR)]:\n';
  instruction +=
    "1. BẮT BUỘC TRẢ VỀ ĐỦ TRƯỜNG: Mảng 'distractors' chứa CHÍNH XÁC 3 từ nhiễu sai (khác hẳn 'targetWord', cùng từ loại & đúng cấp độ), và 'explanation' bằng TIẾNG VIỆT CÓ DẤU (2-3 câu: chỉ mỏ neo -> chốt quy tắc -> giải thích vì sao 3 nhiễu sai).\n";
  instruction +=
    '2. ĐỘC LẬP BẢN DỊCH (BLIND-HINT SELF-CHECK): Câu ngoại ngữ tự thân phải đủ mỏ neo để chỉ có DUY NHẤT 1 đáp án đúng mà không cần xem bản dịch Tiếng Việt; CẤM cặp đồng nghĩa, CẤM Ø/dấu câu rìa và CẤM giải thích bào chữa.\n';
  if (isHellMode) {
    instruction +=
      '3. CHẾ ĐỘ ĐỊA NGỤC (OPEN-CLOZE): Đục hư từ cố định đơn nghiệm tuyệt đối hoặc đặt từ gốc trong ngoặc đơn ngay sau targetWord trong displaySentence.\n';
  }
  if (userGrammarConstraint) {
    instruction +=
      "4. TUÂN THỦ NGỮ PHÁP CHỈ ĐỊNH: 'targetWord' phản ánh chính xác [YÊU CẦU NGỮ PHÁP ÉP BUỘC TỪ NGƯỜI DÙNG] ở trên" +
      (targetLang === 'zh' ? ' (100% chữ Hán giản thể, không Pinyin).\n' : '.\n');
  }
  return instruction;
};

/**
 * Gắn toàn bộ metadata chuyên đề & `levelKey` gốc từ `GrammarSyllabusEngine` vào đầu ra.
 * @param {any} targetObj
 * @param {import('../pedagogy/grammarSyllabusEngine.js').SyllabusTarget | null} syllabusTarget
 */
const attachSyllabusMetadata = (targetObj, syllabusTarget) => {
  if (!targetObj || typeof targetObj !== 'object' || !syllabusTarget) return;
  targetObj.grammarTopicId = syllabusTarget.grammarTopicId;
  targetObj.grammarLabel = syllabusTarget.grammarLabel;
  targetObj.grammarCategory = syllabusTarget.category;
  targetObj.contentTier = syllabusTarget.contentTier;
  targetObj.contentTierLabel = syllabusTarget.contentTierLabel;
  targetObj.sentenceForm = syllabusTarget.sentenceForm;
  if (syllabusTarget.levelKey) targetObj.level = syllabusTarget.levelKey;
  if (!Array.isArray(targetObj.grammar_type) || targetObj.grammar_type.length === 0) {
    targetObj.grammar_type = [syllabusTarget.grammarLabel];
  }
};

// ============================================================================
// 2. CỖ MÁY NẠP ĐẠN NGUYÊN TỬ TỐI THƯỢNG (HYDRATION PIPELINE — PHASE 1)
// ============================================================================

/**
 * Điều phối nạp câu hỏi từ Kho đề Offline hoặc Nhà máy AI cho cả Mock Test
 * lẫn 10 Mini-Games, tích hợp Giáo trình 486 chuyên đề Multi-Select, Sổ Tay
 * Chống Trùng 3 tầng (`InstantDedupLedger`) và tự động lưu nguyên mẫu vào 6 Kho
 * Đề (`QuestionBankStore`) ngay tại cửa ra Producer (0ms).
 *
 * @param {Record<string, any>} engineCtx
 * @param {Record<string, any> | null | undefined} metadata
 * @param {string} apiKey
 * @param {any[]} [passedHistory=[]]
 * @returns {Promise<Record<string, any>>}
 */
export const executeHydrateQuestion = async (
  engineCtx,
  metadata,
  apiKey,
  passedHistory = []
) => {
  const self = /** @type {any} */ (engineCtx || {});
  const safeIoe = /** @type {any} */ (IoeDataEngine);
  const safeFactory = /** @type {any} */ (AiFactoryEngine);
  const safeAlgo = /** @type {any} */ (GameAlgoEngine);
  const safeDb = /** @type {any} */ (FcDB);
  const safeLedger = /** @type {any} */ (InstantDedupLedger);
  const safeBank = /** @type {any} */ (QuestionBankStore);

  /** @type {Record<string, any>} */
  const safeMeta = metadata && typeof metadata === 'object' ? { ...metadata } : {};
  const { id, track, level, type, topic, passageGroup, mode, grammarId } = safeMeta;

  const tType = String(type || '')
    .toLowerCase()
    .trim();
  const isMinigame = mode === 'minigame' || !['ioe', 'ielts', 'hsk'].includes(track);
  const targetLang = resolveTargetLang(safeMeta);
  const effectiveTrack = targetLang === 'zh' ? 'hsk' : track || 'ioe';
  const levelList = normalizeLevelList(level, targetLang);
  const topicList = normalizeTopicList(topic);
  const aiTopic = resolveTopicForAi(topic);
  const safeTopicLabel = topicList.length > 0 ? topicList[0] : 'General';
  const mergedHistory = getMergedHistory(passedHistory);
  const normalizedDifficulty = String(safeMeta.difficulty || '')
    .trim()
    .toLowerCase();
  const isHardMode = Boolean(safeMeta.hardMode || normalizedDifficulty === 'hard');
  const isHellMode = normalizedDifficulty === 'hell';
  const syllabusFlags = readSyllabusMetaFlags(safeMeta);

  /** @param {any} metaId */
  const extractGrammarPrompt = (metaId) => {
    /** @type {Record<string, any>} */
    const microPromptsRepo = safeIoe?.MICRO_PROMPTS || MICRO_PROMPTS;
    if (!metaId || metaId === 'random' || !microPromptsRepo) return '';
    /** @type {any} */
    let foundGrammar = null;
    for (const poolKey in microPromptsRepo) {
      if (microPromptsRepo[poolKey] && microPromptsRepo[poolKey][metaId]) {
        foundGrammar = microPromptsRepo[poolKey][metaId];
        break;
      }
    }
    if (foundGrammar) {
      const grammarStr =
        typeof foundGrammar === 'object' ? foundGrammar.prompt || '' : foundGrammar;
      if (grammarStr) return `\n[YÊU CẦU NGỮ PHÁP ÉP BUỘC TỪ NGƯỜI DÙNG]: ${grammarStr}\n`;
    }
    return '';
  };

  const userGrammarConstraint = extractGrammarPrompt(grammarId);
  console.log('[ExamEngine] Hydrating via Universal Engine for type: ' + type);

  /** @type {any} */
  let generatedData = null;
  let isFromHarvestPool = false;
  /** @type {string | null} */
  let harvestId = null;
  let isNewHarvest = false;
  let ratio = 70;
  /** @type {Record<string, any>} */
  let harvestPool = {};
  /** @type {any[]} */
  let userHistory = [];

  if (safeDb && !isMinigame) {
    try {
      const r = await safeDb.get('fc_exam_ratio');
      if (r !== undefined && r !== null && Number.isFinite(Number(r))) ratio = Number(r);
      const p = await safeDb.get('fc_exam_pool');
      if (p && typeof p === 'object') harvestPool = p;
      const h = await safeDb.get('fc_user_exam_history');
      if (Array.isArray(h)) userHistory = h;
    } catch (e) {
      console.warn('[ExamEngine] Lỗi đọc DB Lai:', getErrorMessage(e));
    }
  }

  /** @param {any} targetType */
  const fetchFromOfflinePool = (targetType) => {
    const langBucket = harvestPool?.[targetLang];
    if (!langBucket || typeof langBucket !== 'object') return null;

    /** @type {any[]} */
    const candidateItems = [];
    for (let li = 0; li < levelList.length; li++) {
      const lvlBucket = langBucket[levelList[li]];
      if (!lvlBucket || typeof lvlBucket !== 'object') continue;
      const topicsToScan = topicList.length > 0 ? topicList : Object.keys(lvlBucket);
      for (let ti = 0; ti < topicsToScan.length; ti++) {
        const items = lvlBucket[topicsToScan[ti]]?.[targetType];
        if (Array.isArray(items) && items.length > 0) candidateItems.push(...items);
      }
    }
    if (candidateItems.length === 0) return null;
    const available = candidateItems.filter(
      (item) => item && (!item.id || !userHistory.includes(item.id))
    );
    if (available.length === 0) return null;
    return available[Math.floor(Math.random() * available.length)];
  };

  /** @param {any} itemType */
  const autoHarvest = (itemType) =>
    'ex_' +
    String(itemType || 'item') +
    '_' +
    Date.now() +
    '_' +
    Math.random().toString(36).slice(2, 7);

  const tryOfflineFirst = Math.random() * 100 <= ratio && !isMinigame;
  const isReadingFlow = Boolean(passageGroup) || tType.includes('reading');

  // ==========================================================================
  // CHIẾN DỊCH ĐỌC HIỂU: ỦY THÁC THUẬT TOÁN "BẺ KÉN" SANG `examPassageBuilder.js`
  // ==========================================================================
  if (isReadingFlow) {
    let readingConstraint = userGrammarConstraint;
    /** @type {import('../pedagogy/grammarSyllabusEngine.js').SyllabusTarget | null} */
    let readingSyllabusTarget = null;

    if (
      !userGrammarConstraint &&
      (syllabusFlags.hasExplicitTier || syllabusFlags.hasPinnedFocus)
    ) {
      readingSyllabusTarget = pickNextSyllabusTarget({
        lang: targetLang,
        level: levelList,
        contentTiers: syllabusFlags.contentTiers,
        grammarFocusId: syllabusFlags.grammarFocusId,
        gameType: 'reading_passage',
        difficulty: normalizedDifficulty || 'easy'
      });
      if (readingSyllabusTarget) {
        readingConstraint = buildSyllabusPromptBlock(readingSyllabusTarget, {
          gameType: 'reading_passage',
          lang: targetLang,
          difficulty: normalizedDifficulty || 'easy'
        });
      }
    }

    const effectiveReadingLevel = readingSyllabusTarget?.levelKey || level;
    const passageOutcome = await hydratePassageFlow({
      engineCtx: self,
      originalMetadata: metadata,
      safeMeta,
      targetLang,
      effectiveTrack,
      level: effectiveReadingLevel,
      type,
      tType,
      aiTopic,
      isMinigame,
      tryOfflineFirst,
      apiKey,
      passedHistory,
      userGrammarConstraint: readingConstraint,
      fetchFromOfflinePool,
      autoHarvest,
      contentTier: readingSyllabusTarget?.contentTier || syllabusFlags.contentTier,
      grammarTopicId: readingSyllabusTarget?.grammarTopicId || '',
      grammarLabel: readingSyllabusTarget?.grammarLabel || ''
    });

    if ('result' in passageOutcome && passageOutcome.earlyReturn) {
      if (readingSyllabusTarget && passageOutcome.result?.content) {
        attachSyllabusMetadata(passageOutcome.result.content, readingSyllabusTarget);
      }
      return passageOutcome.result;
    }

    if ('generatedData' in passageOutcome) {
      generatedData = passageOutcome.generatedData;
      harvestId = passageOutcome.harvestId;
      isNewHarvest = passageOutcome.isNewHarvest;
      isFromHarvestPool = passageOutcome.isFromHarvestPool;
      if (readingSyllabusTarget && generatedData) {
        attachSyllabusMetadata(generatedData, readingSyllabusTarget);
      }
    }
  } else {
    // ========================================================================
    // CÁC CÂU HỎI ĐƠN LẺ NGUYÊN TỬ
    // ========================================================================
    const isMatchType =
      tType === 'match' ||
      tType === 'match_hard' ||
      tType === 'ioe_match' ||
      tType === safeIoe?.QUESTION_TYPES?.IOE_MATCH;
    const isImageQuiz =
      tType.includes('image_quiz') ||
      tType.includes('imagequiz') ||
      tType === safeIoe?.QUESTION_TYPES?.IOE_IMAGE_QUIZ;
    const isFillBlankType =
      tType === safeIoe?.QUESTION_TYPES?.IOE_FILL_BLANK ||
      tType === 'ioe_fill_blank' ||
      tType === 'fillblank';
    const isMcqQuizFlow =
      tType.includes('quiz') ||
      tType.includes('multiple_choice') ||
      isImageQuiz ||
      (isMatchType && !isMinigame);
    const isReverse = isImageQuiz || safeMeta.askMode === 'def';
    const isSentenceMode = safeMeta.dataMode === 'sentence' || tType.includes('grammar');
    const localDeckForOffline = safeJsonParse('fc_data_' + targetLang, []);

    // 1. Thử bốc từ Kho đề Offline (Mock Test)
    if (tryOfflineFirst) {
      const picked = fetchFromOfflinePool(type);
      if (picked && picked.content) {
        const qContent = JSON.parse(JSON.stringify(picked.content));
        if (isMcqQuizFlow) {
          ensureMcqOrientation(qContent, {
            targetLang,
            isReverse,
            isImageQuiz,
            isSentenceMode,
            isGrammarContext:
              isSentenceMode ||
              Boolean(userGrammarConstraint) ||
              (!isMinigame &&
                (tType === 'ioe_multiple_choice' || tType === 'ielts_reading_mcq')),
            localDeck: localDeckForOffline
          });
        } else {
          shuffleChoicesByQuestionType(qContent, type, {
            isTfng: tType.includes('tfng') || safeMeta._subType === 'tfng'
          });
        }

        const check = validateRawQuestionData(qContent, type, isMinigame);
        const passedSanitize =
          typeof self._sanitizeAiItem === 'function'
            ? self._sanitizeAiItem(qContent, type, effectiveTrack, level)
            : true;

        if (check.valid && passedSanitize) {
          generatedData = qContent;
          isFromHarvestPool = true;
          harvestId = picked.id;
          console.log('[ExamEngine] Offline Pool Hit: ' + harvestId);
        }
      }
    }

    // 2. Gọi Nhà máy AI nếu chưa có từ Kho đề Offline
    if (!generatedData) {
      try {
        if (!apiKey) throw new Error('Missing API Key for Exam Hydration.');

        const syllabusGameType = resolveSyllabusGameType(tType, {
          isSentenceMode,
          isReadingFlow: false
        });
        const shouldUseUniversalSyllabus = Boolean(
          syllabusGameType &&
            ((isFillBlankType &&
              (!userGrammarConstraint || syllabusFlags.hasPinnedFocus)) ||
              (!isFillBlankType &&
                !userGrammarConstraint &&
                (syllabusFlags.hasExplicitTier || syllabusFlags.hasPinnedFocus)))
        );

        /** @type {import('../pedagogy/grammarSyllabusEngine.js').SyllabusTarget | null} */
        let activeSyllabusTarget = null;
        let syllabusPromptBlock = '';
        if (shouldUseUniversalSyllabus) {
          activeSyllabusTarget = pickNextSyllabusTarget({
            lang: targetLang,
            level: levelList,
            contentTiers: syllabusFlags.contentTiers,
            grammarFocusId: syllabusFlags.grammarFocusId,
            gameType: syllabusGameType,
            difficulty: normalizedDifficulty || (isHardMode ? 'hard' : 'easy')
          });
          if (activeSyllabusTarget) {
            syllabusPromptBlock = buildSyllabusPromptBlock(activeSyllabusTarget, {
              gameType: syllabusGameType,
              lang: targetLang,
              difficulty: normalizedDifficulty || (isHardMode ? 'hard' : 'easy')
            });
          }
        }

        const effectiveForgeLevel = activeSyllabusTarget?.levelKey || level;
        const targetBankType = resolveProducerBankType(
          tType,
          isSentenceMode || Boolean(activeSyllabusTarget)
        );

        // Merge-Safe Hydration trước khi dựng Scoped Prompt & kiểm định trùng lặp
        await ensureProducerBankHydrated(targetLang, targetBankType);

        const producerScopeCtx = {
          lang: targetLang,
          bankType: targetBankType,
          type,
          dataMode: isSentenceMode ? 'sentence' : 'vocab',
          level: effectiveForgeLevel,
          contentTier: activeSyllabusTarget?.contentTier || syllabusFlags.contentTier,
          grammarTopicId: activeSyllabusTarget?.grammarTopicId || '',
          grammarLabel: activeSyllabusTarget?.grammarLabel || '',
          grammarCategory: activeSyllabusTarget?.category || '',
          sentenceForm: activeSyllabusTarget?.sentenceForm || '',
          topic: aiTopic || safeTopicLabel,
          askMode: isReverse ? 'def' : 'term',
          isReverse,
          difficulty: normalizedDifficulty || (isHardMode ? 'hard' : 'easy'),
          source: 'ai'
        };

        const scopedAvoidancePrompt = buildProducerScopedPrompt(
          producerScopeCtx,
          targetLang,
          targetBankType === 'cocoon'
        );
        const baseHistoryPrompt =
          safeFactory && mergedHistory.length > 0
            ? safeFactory.getHistoryPrompt(mergedHistory)
            : '';
        const effectiveGrammarPrefix = activeSyllabusTarget
          ? syllabusPromptBlock
          : userGrammarConstraint;
        const finalHistoryPrompt =
          effectiveGrammarPrefix + scopedAvoidancePrompt + baseHistoryPrompt;

        /** @type {any} */
        let tempGeneratedData = null;
        const useLegacyAi =
          typeof localStorage !== 'undefined'
            ? localStorage.getItem('fc_debug_legacy_ai') === 'true'
            : false;

        /** @param {any} candidate */
        const assertNotDuplicate = (candidate) => {
          if (safeLedger && typeof safeLedger.checkCandidate === 'function') {
            const dupRes = safeLedger.checkCandidate(candidate, producerScopeCtx);
            if (dupRes && dupRes.isDuplicate) {
              throw new Error(
                `[Duplicate Detected] Sổ Tay Chống Trùng phát hiện trùng lặp (${dupRes.reason || 'duplicate'}). Ép AI đúc lại.`
              );
            }
          }
          if (
            typeof self._extractTermsToCheck !== 'function' ||
            typeof self._isDuplicate !== 'function'
          ) {
            return;
          }
          const doubleCheckHistory = getMergedHistory(passedHistory);
          const termsToCheck = self._extractTermsToCheck(candidate, type);
          if (self._isDuplicate(termsToCheck, doubleCheckHistory)) {
            throw new Error(
              '[Duplicate Detected] Lưới lọc phát hiện từ khóa trùng lặp. Ép AI đúc lại.'
            );
          }
        };

        // KHỐI 1: LẮP RÁP 2-SHOT LEGACY (QUIZ / IMAGE QUIZ / MOCK MATCH)
        if (isMcqQuizFlow && useLegacyAi) {
          console.log('[ExamEngine] Running Legacy 2-Shot AI for: ' + type);
          const dataModeParam = isSentenceMode ? 'sentence' : 'vocab';
          tempGeneratedData = await safeFactory.forgeBaseCard(
            effectiveForgeLevel,
            targetLang,
            apiKey,
            aiTopic,
            finalHistoryPrompt,
            dataModeParam,
            isReverse
          );
          if (!tempGeneratedData) throw new Error('AI returned empty data');
          assertNotDuplicate(tempGeneratedData);

          /** @type {any[]} */
          let dists = [];
          const dataTypeArg = dataModeParam === 'sentence' ? 'sentence' : 'word';
          try {
            if (safeAlgo?.OptionsEngine?.ai_generateOptions) {
              dists = await safeAlgo.OptionsEngine.ai_generateOptions(
                tempGeneratedData,
                targetLang,
                dataTypeArg,
                apiKey,
                3,
                effectiveForgeLevel,
                aiTopic,
                isReverse,
                isHardMode
              );
            }
          } catch (aiErr) {
            console.warn(
              'Nhịp 2 (Options AI) thất bại, fallback sang Offline:',
              getErrorMessage(aiErr)
            );
          }

          if (!Array.isArray(dists) || dists.length < 3) {
            dists = safeAlgo?.OptionsEngine?.offline_generateOptions
              ? safeAlgo.OptionsEngine.offline_generateOptions(
                  isReverse ? tempGeneratedData.term : tempGeneratedData.definition,
                  localDeckForOffline,
                  targetLang,
                  dataTypeArg,
                  3,
                  isReverse,
                  isHardMode
                )
              : [];
          }

          const correctOpt = {
            text: isReverse ? tempGeneratedData.term : tempGeneratedData.definition,
            isCorrect: true
          };
          const wrongOpts = (Array.isArray(dists) ? dists : []).slice(0, 3).map((d) => ({
            text: typeof d === 'object' && d !== null ? d.text : d,
            meaning: typeof d === 'object' && d !== null ? d.meaning : undefined,
            isCorrect: false
          }));
          tempGeneratedData.options = shuffleArray([...wrongOpts, correctOpt]);

          ensureMcqOrientation(tempGeneratedData, {
            targetLang,
            isReverse,
            isImageQuiz,
            isSentenceMode,
            isGrammarContext: false,
            localDeck: localDeckForOffline
          });
        }
        // KHỐI 2: ĐÚC NGUYÊN KHỐI 1-SHOT (QUIZ / IMAGE QUIZ / MOCK MATCH)
        else if (isMcqQuizFlow && !useLegacyAi) {
          console.log('[ExamEngine] Running Fast 1-Shot AI for: ' + type);
          const useGrammarForge =
            isSentenceMode ||
            Boolean(userGrammarConstraint) ||
            Boolean(activeSyllabusTarget);
          const forgeType = useGrammarForge ? 'grammar_mcq' : 'vocab_mcq';
          tempGeneratedData = await safeFactory.forgeContext(
            forgeType,
            effectiveForgeLevel,
            targetLang,
            apiKey,
            aiTopic,
            finalHistoryPrompt,
            useGrammarForge ? 'sentence' : 'vocab',
            isReverse,
            isHardMode
          );
          if (!tempGeneratedData) throw new Error('AI returned empty data for ' + forgeType);
          assertNotDuplicate(tempGeneratedData);

          ensureMcqOrientation(tempGeneratedData, {
            targetLang,
            isReverse,
            isImageQuiz,
            isSentenceMode: useGrammarForge,
            isGrammarContext:
              useGrammarForge || (!isMinigame && tType === 'ioe_multiple_choice'),
            localDeck: localDeckForOffline
          });
        }
        // KHỐI 3: CÁC DẠNG BÀI ĐẶC THÙ (SPOT / FILL / SCRAMBLE / ODD / PRON / LISTEN / MATCH)
        else {
          if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_SPOT_MISTAKE ||
            tType === 'ioe_spot_mistake' ||
            tType === 'spotmistake'
          ) {
            tempGeneratedData = await safeFactory.forgeContext(
              'spot_mistake',
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              'sentence',
              false
            );
          } else if (isFillBlankType) {
            const legacyExtra = activeSyllabusTarget
              ? ''
              : buildLegacyFillBlankGuardInstruction(
                  userGrammarConstraint,
                  targetLang,
                  isHellMode
                );
            tempGeneratedData = await safeFactory.forgeContext(
              'fill_blank',
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt + legacyExtra,
              'sentence',
              false
            );
            if (tempGeneratedData) {
              tempGeneratedData.displaySentence = applyClozeBlank(
                tempGeneratedData.displaySentence,
                tempGeneratedData.targetWord
              );
              const safeEnsureDistractors = /** @type {any} */ (
                ensureFillBlankDistractors
              );
              tempGeneratedData.distractors = safeEnsureDistractors(
                tempGeneratedData.distractors,
                tempGeneratedData.targetWord,
                targetLang,
                localDeckForOffline,
                effectiveForgeLevel,
                tempGeneratedData.displaySentence
              );
            }
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_SCRAMBLE ||
            tType === 'ioe_scramble' ||
            tType === 'scramble'
          ) {
            tempGeneratedData = await safeFactory.forgeBaseCard(
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              safeMeta.dataMode === 'vocab' ? 'vocab' : 'sentence',
              false
            );
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_ODD_ONE_OUT ||
            tType === 'ioe_odd_one_out' ||
            tType === 'oddoneout'
          ) {
            tempGeneratedData = await safeFactory.forgeMatrix(
              'odd_one_out',
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              safeMeta.dataMode || 'vocab',
              false
            );
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_PRONUNCIATION ||
            tType === 'ioe_pronunciation' ||
            tType === 'pronunciation'
          ) {
            tempGeneratedData = await safeFactory.forgeMatrix(
              'pronunciation',
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              'vocab',
              false
            );
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_LISTENING ||
            tType === 'ioe_listening' ||
            tType === 'listening'
          ) {
            tempGeneratedData = await safeFactory.forgeContext(
              'listening',
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              'sentence',
              false
            );
            if (tempGeneratedData && tempGeneratedData.question && !tempGeneratedData.term) {
              tempGeneratedData.term = tempGeneratedData.question;
            }
          } else if (isMatchType && isMinigame) {
            const subType = tType === 'match_hard' || isHardMode ? 'match_hard' : 'match';
            tempGeneratedData = await safeFactory.forgeMatrix(
              subType,
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              safeMeta.dataMode || 'vocab',
              false
            );
          } else {
            tempGeneratedData = await safeFactory.forgeBaseCard(
              effectiveForgeLevel,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              safeMeta.dataMode || 'vocab',
              false
            );
          }

          if (!tempGeneratedData) throw new Error('AI returned empty data for type: ' + type);
          assertNotDuplicate(tempGeneratedData);
        }

        if (activeSyllabusTarget) {
          attachSyllabusMetadata(tempGeneratedData, activeSyllabusTarget);
        }
        safeAddTotalTokens(tempGeneratedData._tokenUsage);

        // TRẠM KIỂM ĐỊNH THỐNG NHẤT (MOCK TEST & 10 MINI-GAMES)
        const structuralCheck = validateRawQuestionData(tempGeneratedData, type, isMinigame);
        if (!structuralCheck.valid) throw new Error(structuralCheck.reason);

        if (
          typeof self._sanitizeAiItem === 'function' &&
          !self._sanitizeAiItem(tempGeneratedData, type, effectiveTrack, effectiveForgeLevel)
        ) {
          throw new Error(
            'Dữ liệu vi phạm quy tắc Sư phạm (Ám sát sư phạm, thiếu đáp án hoặc sai cấu trúc).'
          );
        }

        if (!isMcqQuizFlow) {
          shuffleChoicesByQuestionType(tempGeneratedData, type, {
            isTfng: tType.includes('tfng') || safeMeta._subType === 'tfng'
          });
        }

        // Zero-Delay Producer Commit (0ms) + Auto-Vault bản nguyên mẫu vào 1 trong 6 Kho Đề
        if (safeLedger && typeof safeLedger.commitCandidate === 'function') {
          safeLedger.commitCandidate(tempGeneratedData, producerScopeCtx);
        }
        if (safeBank && typeof safeBank.autoVault === 'function') {
          safeBank.autoVault(tempGeneratedData, producerScopeCtx);
        }
        if (typeof self._syncMemory === 'function') {
          self._syncMemory(tempGeneratedData, type);
        }

        const rawTermSnapshot = tempGeneratedData.term || '';

        if (isMinigame && typeof self._normalizeForMinigame === 'function') {
          const normalizerType = tType === 'match_hard' ? 'match' : tType;
          tempGeneratedData = await self._normalizeForMinigame(
            tempGeneratedData,
            normalizerType,
            safeMeta,
            targetLang,
            effectiveForgeLevel,
            safeTopicLabel,
            apiKey
          );
          if (
            isImageQuiz &&
            tempGeneratedData &&
            typeof tempGeneratedData === 'object' &&
            !tempGeneratedData.term &&
            rawTermSnapshot
          ) {
            tempGeneratedData.term = rawTermSnapshot;
          }
          if (activeSyllabusTarget && tempGeneratedData && typeof tempGeneratedData === 'object') {
            attachSyllabusMetadata(tempGeneratedData, activeSyllabusTarget);
          }
        }

        if (!isFromHarvestPool && tempGeneratedData && !tempGeneratedData._isRescued) {
          harvestId = autoHarvest(type);
          if (typeof tempGeneratedData === 'object' && tempGeneratedData !== null) {
            tempGeneratedData.id = harvestId;
          }
          isNewHarvest = true;
        }
        generatedData = tempGeneratedData;
      } catch (error) {
        console.error(
          `[ExamEngine] Lỗi đúc AI cho ${type}. Từ chối nạp đạn. Lỗi: ${getErrorMessage(error)}`
        );
        throw error;
      }
    }
  }

  if (!generatedData) {
    throw new Error('Dữ liệu AI trả về rỗng. Chặn nạp đạn khuyết tật vào Băng đạn.');
  }

  return {
    id: id,
    harvestId: harvestId,
    isNewHarvest: isNewHarvest,
    content: generatedData,
    metadata: safeMeta,
    timestamp: Date.now()
  };
};