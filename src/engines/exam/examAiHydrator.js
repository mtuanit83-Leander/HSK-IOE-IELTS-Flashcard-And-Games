// ============================================================================
// FILE: src/engines/exam/examAiHydrator.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Đường ống nạp & đúc câu hỏi Khảo thí / AI Thuần
// PHIÊN BẢN: Ver 1.2
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 11:35 (GMT+7)
// NHIỆM VỤ: Mô-đun điều phối đường ống nạp & đúc câu hỏi bất đồng bộ
//           (`executeHydrateQuestion`): đọc Kho đề Lai Offline (`FcDB`),
//           ủy thác Luồng Đọc Hiểu sang `examPassageBuilder.js` (`16/16`
//           thuộc tính), điều phối 3 khối AI (Legacy 2-Shot, Fast 1-Shot,
//           7 dạng bài đặc thù), kiểm định cấu trúc & 3 tín hiệu ngôn ngữ,
//           xáo trộn sạch bias nguồn và chuẩn hóa đầu ra Mini-Games.
//           Nâng cấp Ver 1.2 (Đồng bộ Trắc Nghiệm AI Thuần & Khôi phục `hardMode`):
//           1. Tính thống nhất `isHardMode = Boolean(safeMeta.hardMode || safeMeta.difficulty === 'hard')`.
//           2. Nối thông `isHardMode` xuống `AiFactoryEngine.forgeContext(..., isReverse, isHardMode)`
//              ở nhánh Fast 1-Shot (`vocab_mcq` / `grammar_mcq`) để chế độ Khó kích hoạt
//              đầy đủ trên toàn tuyến `ai_pure`.
//           3. Nối thông `isHardMode` xuống cả `ai_generateOptions` và nhánh bù
//              `offline_generateOptions` ở khối Legacy 2-Shot & tái sử dụng cho `match_hard`.
//           4. Bảo toàn 100% kiểm tra `'result' in passageOutcome` / `'generatedData' in passageOutcome`
//              giữ sạch `0` lỗi `tsc` & `Knip`.
// ============================================================================

import { FcDB } from '../../services/db.js';
import { safeJsonParse, shuffleArray } from '../../utils/helpers.js';
import { IoeDataEngine } from '../pedagogyEngine.js';
import { MICRO_PROMPTS } from '../microPrompts.js';
import { AiFactoryEngine } from '../aiFactory.js';
import { GameAlgoEngine } from '../gameOfflineEngine.js';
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
// CỖ MÁY NẠP ĐẠN NGUYÊN TỬ TỐI THƯỢNG (HYDRATION PIPELINE)
// ============================================================================

/**
 * Điều phối nạp câu hỏi từ Kho đề Offline hoặc Nhà máy AI cho cả Mock Test
 * lẫn 10 Mini-Games, kèm kiểm định cấu trúc, chiều ngôn ngữ, độ khó `hardMode`
 * & chống trùng lặp.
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

  // Clone nông 2 pha: Không bao giờ làm bẩn metadata gốc nếu giữa chừng trượt QA / lỗi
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
  const isHardMode = Boolean(safeMeta.hardMode || safeMeta.difficulty === 'hard');

  // TRẠM TRÍCH XUẤT NGỮ PHÁP & MÀNG LỌC TƯƠNG THÍCH NGƯỢC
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

  // Nạp cấu hình Offline (Chỉ dành cho Mock Test)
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

  // Tra cứu Kho đề Offline hỗ trợ đầy đủ Multi-select Array Armor cho level & topic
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
        const topicBucket = lvlBucket[topicsToScan[ti]];
        const items = topicBucket?.[targetType];
        if (Array.isArray(items) && items.length > 0) {
          candidateItems.push(...items);
        }
      }
    }

    if (candidateItems.length === 0) return null;
    // Bảo vệ item.id rỗng/undefined không bị loại nhầm khi userHistory có phần tử lỗi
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
    const passageOutcome = await hydratePassageFlow({
      engineCtx: self,
      originalMetadata: metadata,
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
      autoHarvest
    });

    if ('result' in passageOutcome && passageOutcome.earlyReturn) {
      return passageOutcome.result;
    }

    if ('generatedData' in passageOutcome) {
      generatedData = passageOutcome.generatedData;
      harvestId = passageOutcome.harvestId;
      isNewHarvest = passageOutcome.isNewHarvest;
      isFromHarvestPool = passageOutcome.isFromHarvestPool;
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
          // Xáo trộn sạch Pronunciation / Listening / OddOneOut lấy từ Kho đề Offline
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
        if (!apiKey) {
          throw new Error('Missing API Key for Exam Hydration.');
        }

        let finalHistoryPrompt = '';
        if (safeFactory && mergedHistory.length > 0) {
          finalHistoryPrompt = safeFactory.getHistoryPrompt(mergedHistory);
        }
        finalHistoryPrompt = userGrammarConstraint + finalHistoryPrompt;

        /** @type {any} */
        let tempGeneratedData = null;
        const useLegacyAi =
          typeof localStorage !== 'undefined'
            ? localStorage.getItem('fc_debug_legacy_ai') === 'true'
            : false;

        /** @param {any} candidate */
        const assertNotDuplicate = (candidate) => {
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

        // --------------------------------------------------------------------
        // KHỐI LOGIC 1: LẮP RÁP 2-SHOT LEGACY (QUIZ / IMAGE QUIZ / MOCK MATCH)
        // --------------------------------------------------------------------
        if (isMcqQuizFlow && useLegacyAi) {
          console.log('[ExamEngine] Running Legacy 2-Shot AI for: ' + type);
          const dataModeParam = isSentenceMode ? 'sentence' : 'vocab';
          tempGeneratedData = await safeFactory.forgeBaseCard(
            level,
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
                level,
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
            if (safeAlgo?.OptionsEngine?.offline_generateOptions) {
              const baseTextForTrap = isReverse
                ? tempGeneratedData.term
                : tempGeneratedData.definition;
              dists = safeAlgo.OptionsEngine.offline_generateOptions(
                baseTextForTrap,
                localDeckForOffline,
                targetLang,
                dataTypeArg,
                3,
                isReverse,
                isHardMode
              );
            } else {
              dists = [];
            }
          }

          const correctOptText = isReverse
            ? tempGeneratedData.term
            : tempGeneratedData.definition;
          const correctOpt = { text: correctOptText, isCorrect: true };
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
        // --------------------------------------------------------------------
        // KHỐI LOGIC 2: ĐÚC NGUYÊN KHỐI 1-SHOT (QUIZ / IMAGE QUIZ / MOCK MATCH)
        // --------------------------------------------------------------------
        else if (isMcqQuizFlow && !useLegacyAi) {
          console.log('[ExamEngine] Running Fast 1-Shot AI for: ' + type);
          const useGrammarForge = isSentenceMode || Boolean(userGrammarConstraint);
          const forgeType = useGrammarForge ? 'grammar_mcq' : 'vocab_mcq';
          const dataModeParam = useGrammarForge ? 'sentence' : 'vocab';

          tempGeneratedData = await safeFactory.forgeContext(
            forgeType,
            level,
            targetLang,
            apiKey,
            aiTopic,
            finalHistoryPrompt,
            dataModeParam,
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
        // --------------------------------------------------------------------
        // KHỐI LOGIC 3: CÁC DẠNG BÀI ĐẶC THÙ (SPOT / FILL / SCRAMBLE / ODD / PRON / LISTEN / MATCH)
        // --------------------------------------------------------------------
        else {
          if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_SPOT_MISTAKE ||
            tType === 'ioe_spot_mistake' ||
            tType === 'spotmistake'
          ) {
            tempGeneratedData = await safeFactory.forgeContext(
              'spot_mistake',
              level,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              'sentence',
              false
            );
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_FILL_BLANK ||
            tType === 'ioe_fill_blank' ||
            tType === 'fillblank'
          ) {
            let matrixInstruction = '\n[YÊU CẦU SƯ PHẠM QUỐC TẾ CHO GAME ĐIỀN TỪ]:\n';
            matrixInstruction +=
              "1. BẮT BUỘC TRẢ VỀ: Sinh thêm một mảng 'distractors' chứa CHÍNH XÁC 3 từ nhiễu sai (Bẫy), khác hẳn 'targetWord'. TUYỆT ĐỐI không để mảng này rỗng.\n";
            if (userGrammarConstraint) {
              matrixInstruction +=
                "2. CHIẾN LƯỢC NGỮ PHÁP (Khóa cứng): Câu đố PHẢI tuân thủ tuyệt đối [YÊU CẦU NGỮ PHÁP ÉP BUỘC TỪ NGƯỜI DÙNG] ở trên. 'targetWord' phải phản ánh đúng cấu trúc ngữ pháp đó.\n";
            } else {
              const matrixRoll = Math.random();
              if (matrixRoll < 0.35) {
                matrixInstruction +=
                  '2. CHIẾN LƯỢC COLLOCATIONS (35%): Câu đố kiểm tra Cụm từ cố định / Phrasal Verbs / Idioms. Từ đục lỗ (targetWord) nằm trong cụm đó. 3 distractors là các từ dễ nhầm lẫn khi dịch word-by-word.\n';
              } else if (matrixRoll < 0.7) {
                matrixInstruction +=
                  "2. CHIẾN LƯỢC NGỮ PHÁP (35%): Kiểm tra chuyên sâu một mảng Ngữ pháp phù hợp cấp độ (Giới từ, Mạo từ, Liên từ, Chia động từ...). 'targetWord' mang chức năng ngữ pháp.\n";
              } else {
                matrixInstruction +=
                  "2. CHIẾN LƯỢC PARAPHRASING (30%): Kiểm tra từ đồng nghĩa theo ngữ cảnh. Trường 'hint' ghi bản dịch Tiếng Việt tự nhiên kèm từ đồng nghĩa bằng ngôn ngữ đích trong ngoặc đơn.\n";
              }
            }

            tempGeneratedData = await safeFactory.forgeContext(
              'fill_blank',
              level,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt + matrixInstruction,
              'sentence',
              false
            );

            if (tempGeneratedData) {
              tempGeneratedData.displaySentence = applyClozeBlank(
                tempGeneratedData.displaySentence,
                tempGeneratedData.targetWord
              );
              tempGeneratedData.distractors = ensureFillBlankDistractors(
                tempGeneratedData.distractors,
                tempGeneratedData.targetWord,
                targetLang,
                localDeckForOffline
              );
            }
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_SCRAMBLE ||
            tType === 'ioe_scramble' ||
            tType === 'scramble'
          ) {
            const scrambleMode = safeMeta.dataMode === 'vocab' ? 'vocab' : 'sentence';
            tempGeneratedData = await safeFactory.forgeBaseCard(
              level,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              scrambleMode,
              false
            );
          } else if (
            tType === safeIoe?.QUESTION_TYPES?.IOE_ODD_ONE_OUT ||
            tType === 'ioe_odd_one_out' ||
            tType === 'oddoneout'
          ) {
            tempGeneratedData = await safeFactory.forgeMatrix(
              'odd_one_out',
              level,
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
              level,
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
              level,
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
              level,
              targetLang,
              apiKey,
              aiTopic,
              finalHistoryPrompt,
              safeMeta.dataMode || 'vocab',
              false
            );
          } else {
            tempGeneratedData = await safeFactory.forgeBaseCard(
              level,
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

        // Ghi nhận Token an toàn trước khi chuẩn hóa (vì API đã thực sự tiêu thụ token)
        safeAddTotalTokens(tempGeneratedData._tokenUsage);

        // --------------------------------------------------------------------
        // TRẠM KIỂM ĐỊNH THỐNG NHẤT (CHẠY CHO CẢ MOCK TEST LẪN 10 MINI-GAMES)
        // --------------------------------------------------------------------
        const structuralCheck = validateRawQuestionData(tempGeneratedData, type, isMinigame);
        if (!structuralCheck.valid) {
          throw new Error(structuralCheck.reason);
        }

        if (
          typeof self._sanitizeAiItem === 'function' &&
          !self._sanitizeAiItem(tempGeneratedData, type, effectiveTrack, level)
        ) {
          throw new Error(
            'Dữ liệu vi phạm quy tắc Sư phạm (Ám sát sư phạm, thiếu đáp án hoặc sai cấu trúc).'
          );
        }

        // Triệt tiêu 100% thiên lệch vị trí nguồn của AI cho Pronunciation, Listening, OddOneOut...
        if (!isMcqQuizFlow) {
          shuffleChoicesByQuestionType(tempGeneratedData, type, {
            isTfng: tType.includes('tfng') || safeMeta._subType === 'tfng'
          });
        }

        // Đạn đã vượt qua toàn bộ kiểm định -> Ghi nhận vào bộ nhớ chống lặp
        if (typeof self._syncMemory === 'function') {
          self._syncMemory(tempGeneratedData, type);
        }

        const rawTermSnapshot = tempGeneratedData.term || '';

        // --------------------------------------------------------------------
        // BƯỚC CHUẨN HÓA ĐẦU RA CHO MINI-GAMES (BLOCK 2.7c)
        // --------------------------------------------------------------------
        if (isMinigame && typeof self._normalizeForMinigame === 'function') {
          const normalizerType = tType === 'match_hard' ? 'match' : tType;
          tempGeneratedData = await self._normalizeForMinigame(
            tempGeneratedData,
            normalizerType,
            safeMeta,
            targetLang,
            level,
            safeTopicLabel,
            apiKey
          );

          // Khôi phục trường `term` tầng ngoài cho ImageQuiz (vì examNormalizer khớp 'quiz' trước 'image_quiz')
          if (isImageQuiz && tempGeneratedData && typeof tempGeneratedData === 'object') {
            if (!tempGeneratedData.term && rawTermSnapshot) {
              tempGeneratedData.term = rawTermSnapshot;
            }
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