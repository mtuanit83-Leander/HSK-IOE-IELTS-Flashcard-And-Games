// ============================================================================
// FILE: src/engines/factory/aiFactorySchemas.js
// NGUỒN GỐC: Tầng 3 (Engines/Factory) — Giải phẫu & Nâng cấp src/engines/aiFactory.js
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 23:08 (GMT+7)
// NHIỆM VỤ: Bộ sinh JSON Schema (`getForgeMasterSchema`) cho 3 Lò đúc AI 1-Shot
//           (`base_card`, `matrix`, `context`) trong cụm `src/engines/factory/*`:
//           1. Khóa cứng ngôn ngữ đầu ra trực tiếp trên từng trường JSON Schema
//              theo `lang` (`en`/`zh`) và `isReverse` (`Normal` = 100% Tiếng Việt
//              có dấu; `Reverse` = 100% Ngoại ngữ đích không Pinyin/IPA).
//           2. Đồng bộ trực tiếp luật Chống lộ đáp án (`Same-Arity 1-vs-1 /
//              2-vs-2`, chống đồng nghĩa/trùng Meaning-Atom 2 chiều, cân bằng
//              hình thái từ / độ dài ±25% / đại từ / dấu câu câu văn) và độ khó
//              `hardMode` cho `vocab_mcq` & `grammar_mcq`.
//           3. Nâng cấp Ver 1.1 (Khóa đủ Schema cho `fill_blank`):
//              - Bổ sung trường `'explanation'` (giải thích ngữ pháp/từ vựng
//                bằng Tiếng Việt có dấu) và mô tả khóa ngôn ngữ/trình độ chi tiết
//                cho từng trường của `fill_blank`.
//              - Đưa cả `'distractors'` và `'explanation'` vào mảng `required`
//                để AI luôn trả đủ 3 phương án nhiễu đúng cấp độ & hộp Giải thích
//                ngữ pháp trên UI.
//           4. Bảo toàn 100% cấu trúc properties & required của mọi dạng bài
//              khác (1 named export sạch Knip & tsc, 0 export default thừa,
//              Cycle-free DAG).
// ============================================================================

import {
  IMAGE_KEYWORD_SCHEMA_DESC,
  normalizeForgeLang,
  resolvePosThreshold
} from './aiFactoryUtils.js';

// ============================================================================
// 1. CÁC NHÁNH DỰNG JSON SCHEMA CHUYÊN BIỆT CHO TỪNG LÒ ĐÚC
// ============================================================================

/**
 * Dựng JSON Schema cho Lò đúc 1 (`base_card`: từ vựng hoặc câu văn).
 *
 * @param {{
 *   dataMode: string,
 *   posThresholdStr: string,
 *   targetLangEng: string,
 *   commonProps: Record<string, any>,
 *   commonRequired: string[]
 * }} ctx
 * @returns {Record<string, any>}
 */
const buildBaseCardSchema = ({
  dataMode,
  posThresholdStr,
  targetLangEng,
  commonProps,
  commonRequired
}) => {
  if (dataMode === 'sentence') {
    return {
      type: 'OBJECT',
      properties: {
        term: {
          type: 'STRING',
          description: `Complete natural sentence in ${targetLangEng}.`
        },
        definition: {
          type: 'STRING',
          description:
            'Natural VIETNAMESE translation WITH DIACRITICS (Tiếng Việt có dấu) of term. STRICTLY NO ENGLISH OR CHINESE.'
        },
        image_keyword: { type: 'STRING', description: IMAGE_KEYWORD_SCHEMA_DESC },
        grammar_type: { type: 'ARRAY', items: { type: 'STRING' } },
        ...commonProps
      },
      required: ['term', 'definition', 'image_keyword', 'grammar_type', ...commonRequired]
    };
  }

  return {
    type: 'OBJECT',
    properties: {
      posAnalysis: {
        type: 'STRING',
        description: `Tờ giấy nháp: Tư duy theo chuỗi. BẮT BUỘC viết phân tích chức năng ngữ pháp TRƯỚC, sau đó mới chốt lại tỉ lệ % ở cuối cùng. Ép 0% nếu vi phạm luật cấm. Quyết định loại bỏ các từ loại có tỉ lệ <${posThresholdStr}.`
      },
      partOfSpeech: {
        type: 'STRING',
        description: `Từ loại của từ (BẰNG TIẾNG VIỆT). Xuất kết quả cuối cùng từ posAnalysis (chỉ lấy >${posThresholdStr}), cách nhau bằng dấu '|'.`
      },
      example: {
        type: 'STRING',
        description:
          "Multiline string containing examples. MUST generate exactly ONE example sentence for EACH part of speech listed in 'partOfSpeech' AND KEEP THE EXACT ORDER. Format each line exactly as: - Foreign Sentence | Vietnamese Translation"
      },
      term: {
        type: 'STRING',
        description: `Target vocabulary word/phrase in ${targetLangEng}.`
      },
      definition: {
        type: 'STRING',
        description:
          'Concise VIETNAMESE translation WITH DIACRITICS (Tiếng Việt có dấu) of term. STRICTLY NO ENGLISH OR CHINESE.'
      },
      image_keyword: { type: 'STRING', description: IMAGE_KEYWORD_SCHEMA_DESC },
      ...commonProps
    },
    required: [
      'posAnalysis',
      'partOfSpeech',
      'example',
      'term',
      'definition',
      'image_keyword',
      ...commonRequired
    ]
  };
};

/**
 * Dựng JSON Schema cho Lò đúc 2 (`matrix`: match, match_hard, odd_one_out, pronunciation).
 *
 * @param {{
 *   subType: any,
 *   commonProps: Record<string, any>,
 *   commonRequired: string[]
 * }} ctx
 * @returns {Record<string, any> | null}
 */
const buildMatrixSchema = ({ subType, commonProps, commonRequired }) => {
  if (subType === 'match') {
    return {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              term: { type: 'STRING' },
              definition: {
                type: 'STRING',
                description: 'Natural VIETNAMESE translation with diacritics.'
              }
            },
            required: ['term', 'definition']
          }
        },
        ...commonProps
      },
      required: ['items', ...commonRequired]
    };
  }

  if (subType === 'match_hard') {
    return {
      type: 'OBJECT',
      properties: {
        correctPairs: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              term: { type: 'STRING' },
              definition: {
                type: 'STRING',
                description: 'Natural VIETNAMESE translation with diacritics.'
              }
            },
            required: ['term', 'definition']
          }
        },
        trapPairs: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              wrongWord: { type: 'STRING' },
              correction: { type: 'STRING' },
              definition: { type: 'STRING' },
              explanation: { type: 'STRING' }
            },
            required: ['wrongWord', 'correction', 'definition', 'explanation']
          }
        },
        ...commonProps
      },
      required: ['correctPairs', 'trapPairs', ...commonRequired]
    };
  }

  if (subType === 'odd_one_out') {
    return {
      type: 'OBJECT',
      properties: {
        words: { type: 'ARRAY', items: { type: 'STRING' } },
        oddWord: { type: 'STRING' },
        explanation: { type: 'STRING' },
        ...commonProps
      },
      required: ['words', 'oddWord', 'explanation', ...commonRequired]
    };
  }

  if (subType === 'pronunciation') {
    return {
      type: 'OBJECT',
      properties: {
        term: { type: 'STRING' },
        definition: { type: 'STRING' },
        options: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING' },
              isCorrect: { type: 'BOOLEAN' }
            },
            required: ['text', 'isCorrect']
          }
        },
        ...commonProps
      },
      required: ['term', 'definition', 'options', ...commonRequired]
    };
  }

  return null;
};

/**
 * Dựng JSON Schema cho Lò đúc 3 (`context`: fill_blank, vocab_mcq, grammar_mcq,
 * spot_mistake, listening, reading_passage).
 *
 * @param {{
 *   subType: any,
 *   dataMode: string,
 *   safeLang: 'en' | 'zh',
 *   targetLangEng: string,
 *   actualIsReverse: boolean,
 *   isHardMode: boolean,
 *   commonProps: Record<string, any>,
 *   commonRequired: string[]
 * }} ctx
 * @returns {Record<string, any> | null}
 */
const buildContextSchema = ({
  subType,
  dataMode,
  safeLang,
  targetLangEng,
  actualIsReverse,
  isHardMode,
  commonProps,
  commonRequired
}) => {
  if (subType === 'fill_blank') {
    return {
      type: 'OBJECT',
      properties: {
        displaySentence: {
          type: 'STRING',
          description: `Complete natural sentence in ${targetLangEng} WITHOUT any blank placeholder [__________]. Vocabulary and grammar MUST strictly stay within the target proficiency level.`
        },
        targetWord: {
          type: 'STRING',
          description: `Exact target word or short phrase from displaySentence in ${targetLangEng} to be blanked out.`
        },
        hint: {
          type: 'STRING',
          description:
            'Natural VIETNAMESE translation WITH DIACRITICS (Tiếng Việt có dấu) of the entire displaySentence.'
        },
        distractors: {
          type: 'ARRAY',
          description: `Exactly 3 distinct wrong options in ${targetLangEng}, same part of speech and target proficiency level, strictly different from targetWord.`,
          items: { type: 'STRING' }
        },
        explanation: {
          type: 'STRING',
          description:
            'Concise grammar/vocabulary explanation in VIETNAMESE WITH DIACRITICS (Tiếng Việt có dấu) explaining why targetWord is correct and why the 3 distractors are wrong.'
        },
        ...commonProps
      },
      required: [
        'displaySentence',
        'targetWord',
        'hint',
        'distractors',
        'explanation',
        ...commonRequired
      ]
    };
  }

  if (subType === 'vocab_mcq' || subType === 'grammar_mcq') {
    const isSentenceTask = dataMode === 'sentence' || subType === 'grammar_mcq';

    const formAlignmentHint = isSentenceTask
      ? ' All 4 options MUST match in sentence length (±25%), Vietnamese pronouns/register, and ending punctuation ("?", "!", "."), with NO synonym or second correct answer.'
      : actualIsReverse
        ? ` All 4 options MUST share the same part of speech and similar length/${safeLang === 'zh' ? 'Hanzi count' : 'word count & casing'}, with NO synonyms of 'term' (strictly 1 correct answer).`
        : ' SAME-ARITY LOCK: All 4 options MUST have the EXACT same number of meanings (either all 1 concise meaning with NO commas/slashes, or all 2 meanings separated by ", "), with NO overlapping meaning atoms or synonyms.';

    const hardModeHint = isHardMode
      ? isSentenceTask
        ? ' HARD MODE: Distractors should keep 70-85% of the sentence frame and alter only 1-2 subtle details (tense, negation, preposition, subject, or antonym).'
        : safeLang === 'zh'
          ? ' HARD MODE: Prefer high-similarity traps (homophones, shared radical, or shared Hanzi morpheme AB -> AC/CB) that are definitively wrong.'
          : ' HARD MODE: Prefer high-similarity traps (lookalikes, word-family morphology traps, or confusables) that are definitively wrong.'
      : '';

    const optionTextDesc = actualIsReverse
      ? `Option text MUST be in ${targetLangEng} ONLY (NO Vietnamese). Exactly 1 correct option (isCorrect=true) MUST match '${isSentenceTask ? 'displaySentence' : 'term'}'.${formAlignmentHint}`
      : `Option text MUST be in NATURAL VIETNAMESE WITH DIACRITICS (Tiếng Việt có dấu) ONLY. STRICTLY PROHIBITED to output English, Chinese, Pinyin, or English dictionary definitions. Exactly 1 correct option (isCorrect=true) MUST match 'definition'.${formAlignmentHint}`;

    const defDesc = isSentenceTask
      ? `Natural VIETNAMESE translation WITH DIACRITICS (Tiếng Việt có dấu) of 'displaySentence'. STRICTLY NO ENGLISH OR CHINESE.`
      : `Concise VIETNAMESE translation WITH DIACRITICS (Tiếng Việt có dấu, max 1-2 core meanings) of 'term'. STRICTLY NO ENGLISH OR CHINESE.`;

    return {
      type: 'OBJECT',
      properties: {
        term: {
          type: 'STRING',
          description: `Target core word/phrase in ${targetLangEng}.`
        },
        definition: {
          type: 'STRING',
          description: defDesc
        },
        displaySentence: {
          type: 'STRING',
          description: `Complete natural sentence in ${targetLangEng} containing 'term'.`
        },
        options: {
          type: 'ARRAY',
          description: `Exactly 4 distinct options: 1 with isCorrect=true and 3 unambiguously wrong distractors with isCorrect=false.${hardModeHint}`,
          items: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING', description: optionTextDesc },
              isCorrect: { type: 'BOOLEAN' }
            },
            required: ['text', 'isCorrect']
          }
        },
        image_keyword: { type: 'STRING', description: IMAGE_KEYWORD_SCHEMA_DESC },
        explanation: {
          type: 'STRING',
          description: 'Clear explanation in VIETNAMESE with diacritics (Tiếng Việt có dấu).'
        },
        ...commonProps
      },
      required: [
        'term',
        'definition',
        'displaySentence',
        'options',
        'image_keyword',
        'explanation',
        ...commonRequired
      ]
    };
  }

  if (subType === 'spot_mistake') {
    return {
      type: 'OBJECT',
      properties: {
        wrongSentence: { type: 'STRING' },
        wrongWord: { type: 'STRING' },
        correction: { type: 'STRING' },
        explanation: { type: 'STRING' },
        ...commonProps
      },
      required: ['wrongSentence', 'wrongWord', 'correction', 'explanation', ...commonRequired]
    };
  }

  if (subType === 'listening') {
    return {
      type: 'OBJECT',
      properties: {
        audioScript: { type: 'STRING' },
        question: { type: 'STRING' },
        options: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING' },
              isCorrect: { type: 'BOOLEAN' }
            },
            required: ['text', 'isCorrect']
          }
        },
        explanation: { type: 'STRING' },
        ...commonProps
      },
      required: ['audioScript', 'question', 'options', 'explanation', ...commonRequired]
    };
  }

  if (subType === 'reading_passage') {
    return {
      type: 'OBJECT',
      properties: {
        passage: { type: 'STRING' },
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              questionText: { type: 'STRING' },
              options: { type: 'ARRAY', items: { type: 'STRING' } },
              correctAnswer: { type: 'STRING' },
              explanation: { type: 'STRING' }
            },
            required: ['type', 'questionText', 'correctAnswer', 'explanation']
          }
        },
        ...commonProps
      },
      required: ['passage', 'questions', ...commonRequired]
    };
  }

  return null;
};

// ============================================================================
// 2. CỔNG XUẤT DUY NHẤT: MASTER JSON SCHEMA BUILDER
// ============================================================================

/**
 * Dựng JSON Schema có khóa ngôn ngữ đầu ra trực tiếp theo `lang`, `isReverse`
 * và `hardMode` cho cả 3 Lò đúc (`base_card`, `matrix`, `context`).
 *
 * @param {any} forgeType
 * @param {any} subType
 * @param {string} [dataMode='vocab']
 * @param {any} [level='']
 * @param {any} [lang='en']
 * @param {boolean} [isReverse=false]
 * @param {boolean} [hardMode=false]
 * @returns {Record<string, any> | null}
 */
export const getForgeMasterSchema = (
  forgeType,
  subType,
  dataMode = 'vocab',
  level = '',
  lang = 'en',
  isReverse = false,
  hardMode = false
) => {
  const commonProps = { cefr_level: { type: 'STRING' } };
  const commonRequired = ['cefr_level'];
  const posThresholdStr = resolvePosThreshold(level);
  const safeLang = normalizeForgeLang(lang);
  const actualIsReverse = Boolean(isReverse);
  const isHardMode = Boolean(hardMode);
  const targetLangEng =
    safeLang === 'zh' ? 'CHINESE (Hanzi only, NO Pinyin)' : 'ENGLISH (NO IPA)';

  if (forgeType === 'base_card') {
    return buildBaseCardSchema({
      dataMode,
      posThresholdStr,
      targetLangEng,
      commonProps,
      commonRequired
    });
  }

  if (forgeType === 'matrix') {
    return buildMatrixSchema({
      subType,
      commonProps,
      commonRequired
    });
  }

  if (forgeType === 'context') {
    return buildContextSchema({
      subType,
      dataMode,
      safeLang,
      targetLangEng,
      actualIsReverse,
      isHardMode,
      commonProps,
      commonRequired
    });
  }

  return null;
};