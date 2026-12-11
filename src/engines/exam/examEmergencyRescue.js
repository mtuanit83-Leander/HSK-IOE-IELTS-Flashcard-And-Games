// ============================================================================
// FILE 27e/114: src/engines/exam/examEmergencyRescue.js
// NGUỒN GỐC: Tầng 3 - Sóng 4B-1 (Giải phẫu src/engines/exam/index.js Ver 1.4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 06:08 (GMT+7)
// NHIỆM VỤ: Động cơ cứu hộ tức thời đồng bộ 0ms (`executeEmergencyFallback`)
//           cho cả Phòng thi Khảo thí (Mock Test) lẫn 10 Mini-Games khi mất
//           mạng hoặc AI quá tải — đảm bảo 0% vỡ UI, ưu tiên Kho thẻ cá nhân,
//           hỗ trợ đầy đủ 6 dạng bài + 4 dạng ngữ cảnh đặc thù, xáo trộn sạch
//           thiên lệch vị trí (miễn trừ TFNG) & chốt chặn cuối cùng song ngữ.
// ============================================================================

import {
  safeJsonParse,
  shuffleArray,
  detectSentence
} from '../../utils/helpers.js';
import { OfflineDistractorEngine } from '../../utils/offlineDistractor.js';
import { GameAlgoEngine } from '../gameOfflineEngine.js';
import { FallbackDataEngine } from '../fallbackData.js';
import {
  getErrorMessage,
  normalizeCompare,
  shuffleChoicesByQuestionType
} from './examChoiceShuffler.js';
import {
  resolveTargetLang,
  buildOptionImageUrl,
  applyClozeBlank,
  ensureFillBlankDistractors,
  buildSafeOfflineDistortion
} from './examLanguageGuard.js';

// ============================================================================
// BỘ MÁY CỨU HỘ TOÀN CỤC (UNIVERSAL JIT FALLBACK ENGINE - 0ms KHÔNG VỠ UI)
// ============================================================================

/**
 * Thực thi cứu hộ câu hỏi tức thời đồng bộ 0ms khi đường ống AI / mạng gặp sự cố.
 * @param {Record<string, any>} engineCtx
 * @param {Record<string, any> | null | undefined} metadata
 * @param {any[] | null} [passedLocalDeck=null]
 * @param {number | null} [passedIndex=null]
 * @returns {Record<string, any> | null}
 */
export const executeEmergencyFallback = (
  engineCtx,
  metadata,
  passedLocalDeck = null,
  passedIndex = null
) => {
  try {
    const self = /** @type {any} */ (engineCtx || {});
    const safeAlgo = /** @type {any} */ (GameAlgoEngine);
    const safeOfflineDist = /** @type {any} */ (OfflineDistractorEngine);
    const safeFallback = /** @type {any} */ (FallbackDataEngine);

    /** @type {Record<string, any>} */
    const safeMeta = metadata && typeof metadata === 'object' ? { ...metadata } : {};
    const { id, track, level, type, index, mode, passageGroup } = safeMeta;
    const isMinigame = mode === 'minigame' || !['ioe', 'ielts', 'hsk'].includes(track);
    const targetLang = resolveTargetLang(safeMeta);
    const effectiveTrack = targetLang === 'zh' ? 'hsk' : track || 'ioe';
    const tType = String(safeMeta.type || type || '')
      .toLowerCase()
      .trim();

    const isImageQuiz = tType.includes('image_quiz') || tType.includes('imagequiz');
    const isReverse = isImageQuiz || safeMeta.askMode === 'def';
    const isSentenceMode = safeMeta.dataMode === 'sentence';
    const isMatchMinigame =
      isMinigame && (tType === 'match' || tType === 'match_hard' || tType === 'ioe_match');
    const isContextSpecial =
      Boolean(passageGroup) ||
      tType.includes('listening') ||
      tType.includes('reading') ||
      tType.includes('pronunciation') ||
      tType.includes('tfng');

    /** @type {any} */
    let rescuedData = null;
    const rescueIndexRaw = passedIndex !== null && passedIndex !== undefined ? passedIndex : index;
    const rescueIndex =
      rescueIndexRaw !== undefined &&
      rescueIndexRaw !== null &&
      !Number.isNaN(Number(rescueIndexRaw))
        ? Math.abs(Math.floor(Number(rescueIndexRaw)))
        : Math.floor(Math.random() * 100);

    console.log('[EmergencyFallback] Kích hoạt Cứu hộ Tức thời (JIT) Toàn cục cho: ' + tType);

    // Helper kéo cáp tĩnh theo phân nhánh Mock Test / Mini-Game (tự xáo trộn trừ TFNG)
    const pullStaticFallback = () => {
      const resolveFbMinigameType = () => {
        if (tType.includes('match')) return 'match';
        if (tType.includes('scramble')) return 'scramble';
        if (tType.includes('fill_blank') || tType.includes('fillblank')) return 'fillblank';
        if (tType.includes('spot_mistake') || tType.includes('spotmistake')) return 'spotmistake';
        if (tType.includes('odd_one_out') || tType.includes('oddoneout')) return 'oddoneout';
        if (tType.includes('imagequiz') || tType.includes('image_quiz')) return 'imagequiz';
        if (tType.includes('pronunciation')) return 'pronunciation';
        if (tType.includes('listening')) return 'listening';
        if (tType.includes('reading') || Boolean(passageGroup)) return 'reading';
        return 'quiz';
      };

      /** @type {any} */
      let staticRes = null;

      if (!isMinigame && typeof self._generateFallbackData === 'function') {
        let mockFbType = safeMeta.type || type;
        if (Boolean(passageGroup) || tType.includes('reading')) {
          mockFbType = 'ielts_reading_passage';
        }
        const mockRes = self._generateFallbackData(
          mockFbType,
          level,
          effectiveTrack,
          rescueIndex
        );
        if (mockRes) {
          if (tType.includes('tfng') && mockRes.passage) {
            return {
              passage: mockRes.passage,
              term: mockRes.term,
              options: [
                { text: 'True', isCorrect: true },
                { text: 'False', isCorrect: false },
                { text: 'Not Given', isCorrect: false }
              ],
              explanation: mockRes.explanation || 'Dữ liệu dự phòng tự động.',
              isAiGenerated: false
            };
          }
          staticRes = mockRes;
        }
      }

      if (!staticRes && typeof safeFallback?.getGameReadyFallback === 'function') {
        staticRes = safeFallback.getGameReadyFallback(
          resolveFbMinigameType(),
          targetLang,
          level,
          safeMeta
        );
      }

      if (!staticRes && typeof self._generateFallbackData === 'function') {
        staticRes = self._generateFallbackData(
          safeMeta.type || type,
          level,
          effectiveTrack,
          rescueIndex
        );
      }

      if (staticRes && typeof staticRes === 'object') {
        shuffleChoicesByQuestionType(staticRes, safeMeta.type || type, {
          isTfng: tType.includes('tfng')
        });
      }
      return staticRes;
    };

    // ------------------------------------------------------------------------
    // LUỒNG A: DẠNG NGỮ CẢNH ĐẶC THÙ (LISTENING / READING / PRONUNCIATION / TFNG)
    // ------------------------------------------------------------------------
    if (isContextSpecial) {
      rescuedData = pullStaticFallback();
    } else {
      // ----------------------------------------------------------------------
      // LUỒNG B: ƯU TIÊN KHO THẺ CÁ NHÂN ("THẺ CỦA TÔI") KHI CÓ DỮ LIỆU
      // ----------------------------------------------------------------------
      const rawLocalDeck = passedLocalDeck || safeJsonParse('fc_data_' + targetLang, []);
      /** @type {any[]} */
      const validLocalDeck = Array.isArray(rawLocalDeck)
        ? rawLocalDeck.filter((c) => c && typeof c.term === 'string' && c.term.trim() !== '')
        : [];

      if (isMatchMinigame) {
        /** @type {any[]} */
        const uniquePairs = [];
        const seenTerms = new Set();
        for (let offset = 0; offset < validLocalDeck.length && uniquePairs.length < 5; offset++) {
          const card = validLocalDeck[(rescueIndex + offset) % validLocalDeck.length];
          const tKey = normalizeCompare(card.term);
          if (!tKey || seenTerms.has(tKey)) continue;
          seenTerms.add(tKey);
          uniquePairs.push({
            term: card.term.trim(),
            definition:
              String(card.definition || '').trim() || `(Thẻ khuyết nghĩa) ${card.term.trim()}`
          });
        }

        if (uniquePairs.length >= 2) {
          const stamp = Date.now();
          const leftItems = shuffleArray(
            uniquePairs.map((c, i) => ({
              id: `left_fb_${i}_${stamp}`,
              term: c.term,
              definition: c.definition,
              isTrap: false,
              origin: c
            }))
          );
          const rightItems = shuffleArray(
            uniquePairs.map((c, i) => ({
              id: `right_fb_${i}_${stamp}`,
              term: c.term,
              isTrap: false
            }))
          );
          rescuedData = {
            pairs: uniquePairs,
            leftItems,
            rightItems,
            isAiGenerated: false
          };
        } else {
          rescuedData = pullStaticFallback();
        }
      } else if (validLocalDeck.length > 0) {
        /** @type {any} */
        let fallbackCard = null;
        if (safeMeta.term) {
          fallbackCard = validLocalDeck.find((c) => c.term === safeMeta.term);
        }
        if (!fallbackCard && id) {
          fallbackCard = validLocalDeck.find((c) => c.term === id || c.id === id);
        }
        if (!fallbackCard) {
          fallbackCard = validLocalDeck[rescueIndex % validLocalDeck.length];
        }

        /** @type {Record<string, any>} */
        const baseCard = JSON.parse(JSON.stringify(fallbackCard));
        const isMCQ =
          tType.includes('multiple_choice') ||
          tType === 'ioe_match' ||
          isImageQuiz ||
          tType.includes('quiz');

        if (isMCQ) {
          const safeDef =
            String(baseCard.definition || '').trim() || `(Thẻ khuyết nghĩa) ${baseCard.term}`;
          baseCard.definition = safeDef;
          baseCard.questionText = isReverse ? safeDef : baseCard.term;

          const correctText = isReverse ? baseCard.term : safeDef;
          const dataType = isSentenceMode ? 'sentence' : 'word';
          /** @type {any[]} */
          let dists = [];

          if (safeAlgo?.OptionsEngine?.offline_generateOptions) {
            try {
              dists = safeAlgo.OptionsEngine.offline_generateOptions(
                correctText,
                validLocalDeck,
                targetLang,
                dataType,
                3,
                isReverse
              );
            } catch {
              // Bỏ qua lỗi sinh nhiễu offline
            }
          }

          if (!Array.isArray(dists) || dists.length < 3) {
            if (safeOfflineDist?.generate) {
              try {
                dists = safeOfflineDist.generate(
                  correctText,
                  validLocalDeck,
                  targetLang,
                  isReverse ? 'def' : 'term'
                );
              } catch {
                // Bỏ qua lỗi fallback distractor
              }
            }
          }

          const seenOpts = new Set([normalizeCompare(correctText)]);
          /** @type {any[]} */
          const wrongOpts = [];
          (Array.isArray(dists) ? dists : []).forEach((d) => {
            const txt =
              typeof d === 'object' && d !== null
                ? String(d.text || '').trim()
                : String(d || '').trim();
            const k = normalizeCompare(txt);
            if (!k || seenOpts.has(k) || wrongOpts.length >= 3) return;
            seenOpts.add(k);
            wrongOpts.push({
              text: txt,
              meaning: typeof d === 'object' && d !== null ? d.meaning : undefined,
              isCorrect: false
            });
          });

          while (wrongOpts.length < 3) {
            wrongOpts.push({
              text: `(Ngoại tuyến) Đáp án ${String.fromCharCode(65 + wrongOpts.length)}`,
              isCorrect: false
            });
          }

          baseCard.options = shuffleArray([
            ...wrongOpts,
            { text: correctText, isCorrect: true }
          ]);

          if (isImageQuiz) {
            baseCard.options = baseCard.options.map((/** @type {any} */ opt) => ({
              ...opt,
              image: buildOptionImageUrl(opt, baseCard, targetLang)
            }));
          }

          if (isMinigame) {
            rescuedData = {
              question: baseCard,
              term: baseCard.term,
              options: baseCard.options,
              origin: baseCard
            };
          } else {
            rescuedData = baseCard;
          }
        } else if (tType.includes('spot_mistake') || tType.includes('spotmistake')) {
          const isSent =
            typeof detectSentence === 'function'
              ? detectSentence(baseCard.term)
              : String(baseCard.term || '').includes(' ');
          /** @type {any} */
          let distorted = null;
          if (safeAlgo?.DistortionEngine?.offline_distort) {
            try {
              distorted = safeAlgo.DistortionEngine.offline_distort(
                baseCard.term,
                targetLang,
                isSent ? 'sentence' : 'word'
              );
            } catch {
              // Bỏ qua lỗi biến dạng offline
            }
          }

          if (
            distorted &&
            distorted.wrongSentence &&
            distorted.wrongWord &&
            distorted.correction &&
            normalizeCompare(distorted.wrongSentence).includes(
              normalizeCompare(distorted.wrongWord)
            ) &&
            normalizeCompare(distorted.wrongWord) !== normalizeCompare(distorted.correction)
          ) {
            rescuedData = {
              ...baseCard,
              ...distorted,
              explanation:
                distorted.explanation || 'Dữ liệu ngoại tuyến (Máy chủ AI quá tải).',
              origin: baseCard
            };
          } else {
            const safeDist = buildSafeOfflineDistortion(baseCard.term, targetLang);
            rescuedData = {
              ...baseCard,
              ...safeDist,
              origin: baseCard
            };
          }
        } else if (tType.includes('fill_blank') || tType.includes('fillblank')) {
          const isSent =
            typeof detectSentence === 'function'
              ? detectSentence(baseCard.term)
              : String(baseCard.term || '').includes(' ');
          /** @type {any} */
          let masked = null;
          if (safeAlgo?.ClozeEngine?.offline_mask) {
            try {
              masked = safeAlgo.ClozeEngine.offline_mask(
                baseCard.term,
                targetLang,
                isSent ? 'sentence' : 'word',
                validLocalDeck
              );
            } catch {
              // Bỏ qua lỗi đục lỗ offline
            }
          }

          const targetWord = String(masked?.targetWord || baseCard.term).trim();
          const displaySentence = applyClozeBlank(
            masked?.displaySentence || baseCard.term,
            targetWord
          );
          const distractors = ensureFillBlankDistractors(
            masked?.distractors,
            targetWord,
            targetLang,
            validLocalDeck
          );

          rescuedData = {
            ...baseCard,
            targetWord,
            displaySentence,
            hint: masked?.hint || baseCard.definition || 'Dữ liệu ngoại tuyến',
            distractors,
            origin: baseCard
          };
        } else if (tType.includes('odd_one_out') || tType.includes('oddoneout')) {
          /** @type {any} */
          let oddObj = null;
          if (validLocalDeck.length >= 4 && safeAlgo?.OddOneOutEngine?.offline_generate) {
            try {
              oddObj = safeAlgo.OddOneOutEngine.offline_generate(validLocalDeck, targetLang);
            } catch {
              // Bỏ qua lỗi odd_one_out offline
            }
          }
          if (
            oddObj &&
            Array.isArray(oddObj.words) &&
            oddObj.words.length >= 4 &&
            oddObj.oddWord
          ) {
            rescuedData = {
              ...oddObj,
              words: shuffleArray(oddObj.words),
              explanation: oddObj.explanation || 'Dữ liệu ngoại tuyến (Máy chủ AI quá tải).'
            };
          } else {
            rescuedData = pullStaticFallback();
          }
        } else if (tType.includes('scramble')) {
          const isZh = targetLang === 'zh';
          const isSent =
            typeof detectSentence === 'function'
              ? detectSentence(baseCard.term)
              : String(baseCard.term || '').includes(' ');
          const dataType = safeMeta.dataMode || (isSent ? 'sentence' : 'word');
          /** @param {any} p */
          const cleanToken = (p) => {
            let s = String(p || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
            if (!isZh) s = s.toLowerCase();
            return s;
          };

          const parts = (
            isZh || !isSent
              ? String(baseCard.term || '').split('')
              : String(baseCard.term || '').split(/\s+/)
          )
            .map(cleanToken)
            .filter(Boolean);

          /** @type {any[]} */
          let noiseWords = [];
          if (safeAlgo?.ScrambleNoiseEngine?.offline_getNoise) {
            try {
              noiseWords = safeAlgo.ScrambleNoiseEngine.offline_getNoise(
                baseCard.term,
                validLocalDeck,
                targetLang,
                dataType,
                2
              );
            } catch {
              // Bỏ qua lỗi sinh nhiễu scramble offline
            }
          }

          if (Array.isArray(noiseWords) && noiseWords.length > 0) {
            /** @type {string[]} */
            const cleanedNoise = [];
            noiseWords.forEach((w) => {
              if (isZh || dataType === 'word') {
                String(w || '')
                  .replace(/\s+/g, '')
                  .split('')
                  .forEach((ch) => {
                    const c = cleanToken(ch);
                    if (c) cleanedNoise.push(c);
                  });
              } else {
                const c = cleanToken(w);
                if (c) cleanedNoise.push(c);
              }
            });
            parts.push(...cleanedNoise.slice(0, 2));
          }

          baseCard.parts = shuffleArray(parts);
          rescuedData = isMinigame ? { origin: baseCard, parts: baseCard.parts } : baseCard;
        } else {
          rescuedData = baseCard;
        }
      } else {
        rescuedData = pullStaticFallback();
      }
    }

    // Chốt chặn cuối cùng chống sập UI (xáo trộn sạch fallbackBase.options, đủ image cho image_quiz)
    if (!rescuedData) {
      const isFinalMCQ =
        tType.includes('multiple_choice') ||
        tType === 'ioe_match' ||
        isImageQuiz ||
        tType.includes('quiz');
      const isZh = targetLang === 'zh';

      /** @type {Record<string, any>} */
      const fallbackBase = {
        term: isZh ? '苹果' : 'Apple',
        definition: 'Quả táo',
        image_keyword: 'fresh red apple on white plate',
        options: shuffleArray([
          {
            text: isReverse ? (isZh ? '苹果' : 'Apple') : 'Quả táo',
            image_keyword: 'fresh red apple',
            isCorrect: true
          },
          {
            text: isReverse ? (isZh ? '香蕉' : 'Banana') : 'Quả chuối',
            image_keyword: 'yellow banana',
            isCorrect: false
          },
          {
            text: isReverse ? (isZh ? '猫' : 'Cat') : 'Con mèo',
            image_keyword: 'cute cat',
            isCorrect: false
          },
          {
            text: isReverse ? (isZh ? '狗' : 'Dog') : 'Con chó',
            image_keyword: 'friendly dog',
            isCorrect: false
          }
        ])
      };

      if (isImageQuiz) {
        fallbackBase.options = fallbackBase.options.map((/** @type {any} */ opt) => ({
          ...opt,
          image: buildOptionImageUrl(opt, fallbackBase, targetLang)
        }));
      }

      if (isMinigame && isFinalMCQ) {
        rescuedData = {
          question: fallbackBase,
          term: fallbackBase.term,
          options: fallbackBase.options,
          origin: fallbackBase
        };
      } else {
        rescuedData = fallbackBase;
      }
    }

    rescuedData.isAiGenerated = false;
    rescuedData._isRescued = true;

    return {
      id: id || 'rescue_' + Date.now(),
      harvestId: null,
      isNewHarvest: false,
      content: rescuedData,
      metadata: safeMeta,
      timestamp: Date.now()
    };
  } catch (e) {
    console.error('[EmergencyFallback] Động cơ cứu hộ sập toàn tập:', getErrorMessage(e));
    return null;
  }
};