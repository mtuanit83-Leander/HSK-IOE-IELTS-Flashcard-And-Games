// ============================================================================
// FILE: tests/unit/grammarSyllabus.test.js
// NGUỒN GỐC: Bộ Kiểm thử Tự động Vitest (0 Token thật)
// PHIÊN BẢN: Ver 1.3
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 18:22 (GMT+7)
// NHIỆM VỤ: Kiểm định toàn diện Hệ thống Giáo trình Ngữ pháp Phổ quát 54 bậc /
//           486 chuyên đề (EN + ZH), Động cơ xoay vòng Shuffle-Bag & Pinned
//           Multi-Angle, Tường lửa Sư phạm 4 Lớp (Prompt + Syllabus + Code Guard
//           0ms + Card Mode aiMask), Luật Số lượt thử maxAttempts (2 / 2 / 1)
//           và khóa cứng hồi quy toàn diện cho report2.md & report3.md:
//           1. Toàn vẹn 4 kho giáo trình: 27 bậc EN (270 chuyên đề) + 27 bậc ZH
//              (216 chuyên đề) = 54 bậc / 486 chuyên đề, 0 trùng ID, 0 trường rỗng.
//           2. Động cơ `grammarSyllabusEngine (Ver 1.2)`: `getContentTierOptions`,
//              Auto Shuffle-Bag + Boundary Anti-Repeat + 4 dạng câu, Pinned
//              Multi-Angle 5x8 và chuyển dịch Prompt đa game + Open-Cloze Địa Ngục.
//           3. Tường lửa Sư phạm Lớp 1 (`aiFactoryPrompts.js Ver 1.3`) & Lớp 3
//              (`examLanguageGuard.js Ver 2.0` Thin Facade + `guard/*`): Casing
//              Parity, Hard Synonym Guard EN/ZH, Post-hoc Detector & chặn `Ø` /
//              dấu câu rìa.
//           4. Tường lửa Sư phạm Lớp 4 (`aiWordGamesEngine.js Ver 1.3 — aiMask`,
//              mock `callGeminiApi` 0 Token): Prompt 3 bậc ưu tiên + Gatekeeper 0ms.
//           5. Luật Số lượt thử `maxAttempts` (`easy=2`, `hard=2`, `hell=1`) &
//              đường ống `contentTier` / `grammarFocusId` / Harvest Excel 12 cột.
//           6. Nhóm 6 (report2.md Đợt 1): Chấm chặt dấu nháy đơn `'`, Polarity
//              Collision Guard 0ms và Over-Level Distractor Morphology Guard 0ms.
//           7. Nhóm 7 (report2.md Đợt 2 & Ver 1.3):
//              - Zero Cross-Language Leakage EN/ZH (`0` chữ Hán trong prompt EN,
//                `0` câu mẫu Tiếng Anh trong prompt ZH) & diệt 3 xung đột nội bộ
//                nhánh `fill_blank` trong `aiFactoryPrompts.js`.
//              - Valid-Phrase Distractor Guard (0ms) + False Grammar Claim
//                Detector chặn `in here`/`in there` ở `en2_l_room_location`,
//                `different to` ở `en4_m_as_different_from` và `Will`/`Do` ở
//                `en3_h_shall_we`.
//              - History Sanitizer (`buildHistoryPrompt` trong `aiFactoryUtils.js`):
//                bảo toàn dấu `'` diệt rác `aren`/`don`, khử trùng 3 bản sao về 1,
//                lọc cụm ngắn chức năng (`over there`, `in here`) & kẹp trần 20 mục
//                (Ver 1.3: sửa regex kiểm tra token độc lập `aren`/`don` không khớp
//                nhầm tiền tố của `aren't`/`don't`).
// ============================================================================

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { callGeminiApiMock } = vi.hoisted(() => ({
  callGeminiApiMock: vi.fn()
}));

vi.mock('../../src/services/geminiApi.js', () => ({
  callGeminiApi: callGeminiApiMock
}));

import { EN_SYLLABUS_BASIC } from '../../src/engines/pedagogy/enSyllabusBasic.js';
import { EN_SYLLABUS_ACADEMIC } from '../../src/engines/pedagogy/enSyllabusAcademic.js';
import { ZH_SYLLABUS_BASIC } from '../../src/engines/pedagogy/zhSyllabusBasic.js';
import { ZH_SYLLABUS_ADVANCED } from '../../src/engines/pedagogy/zhSyllabusAdvanced.js';
import {
  getContentTierOptions,
  getSyllabusTopics,
  pickNextSyllabusTarget,
  buildSyllabusPromptBlock,
  resetSyllabusRotation
} from '../../src/engines/pedagogy/grammarSyllabusEngine.js';
import {
  ensureFillBlankDistractors,
  validateRawQuestionData
} from '../../src/engines/exam/examLanguageGuard.js';
import { buildForgeSystemPrompt } from '../../src/engines/factory/aiFactoryPrompts.js';
import { buildHistoryPrompt } from '../../src/engines/factory/aiFactoryUtils.js';
import { aiMask } from '../../src/engines/ai/aiWordGamesEngine.js';
import {
  resolveFillBlankConfig,
  normalizeFillBlankQuestion,
  evaluateFillBlankAnswer,
  buildFillBlankHarvestPayload,
  buildFillBlankMistakeCard
} from '../../src/features/games/fillblank/fillBlankUtils.js';

const TIER_KEYS = ['low', 'middle', 'high'];

describe('Bộ Kiểm định Giáo trình 486 Chuyên đề, Tường lửa Sư phạm 4 Lớp & Luật 2/2/1', () => {
  beforeEach(() => {
    resetSyllabusRotation(null);
    callGeminiApiMock.mockReset();
  });

  // ==========================================================================
  // NHÓM 1: TOÀN VẸN 54 BẬC / 486 CHUYÊN ĐỀ (EN 270 + ZH 216)
  // ==========================================================================
  describe('1. Toàn vẹn 4 kho giáo trình (54 bậc / 486 chuyên đề)', () => {
    it('1.1. Phủ đủ 9 cấp EN x 3 bậc = 27 bậc / 270 chuyên đề & 9 cấp ZH x 3 bậc = 27 bậc / 216 chuyên đề, 0 trùng ID', () => {
      const enCatalog = { ...EN_SYLLABUS_BASIC, ...EN_SYLLABUS_ACADEMIC };
      const zhCatalog = { ...ZH_SYLLABUS_BASIC, ...ZH_SYLLABUS_ADVANCED };

      /** @type {Set<string>} */
      const allTopicIds = new Set();
      let enTierCount = 0;
      let enTopicCount = 0;
      let zhTierCount = 0;
      let zhTopicCount = 0;

      for (let lvl = 1; lvl <= 9; lvl += 1) {
        const enKey = `en_level_${lvl}`;
        expect(enCatalog[enKey]).toBeDefined();

        for (const tier of TIER_KEYS) {
          const cfg = enCatalog[enKey][tier];
          expect(cfg).toBeDefined();
          expect(String(cfg.subtitle || '').trim().length).toBeGreaterThan(0);
          expect(String(cfg.unitRange || '').trim().length).toBeGreaterThan(0);
          expect(String(cfg.forbidden || '').trim().length).toBeGreaterThan(0);
          expect(Array.isArray(cfg.topics)).toBe(true);
          expect(cfg.topics.length).toBe(10);

          enTierCount += 1;
          for (const topic of cfg.topics) {
            expect(String(topic.id || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.category || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.label || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.structure || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.distractorRule || '').trim().length).toBeGreaterThan(0);
            expect(allTopicIds.has(topic.id)).toBe(false);
            allTopicIds.add(topic.id);
            enTopicCount += 1;
          }
        }
      }

      for (let lvl = 1; lvl <= 9; lvl += 1) {
        const zhKey = `zh_level_${lvl}`;
        expect(zhCatalog[zhKey]).toBeDefined();

        for (const tier of TIER_KEYS) {
          const cfg = zhCatalog[zhKey][tier];
          expect(cfg).toBeDefined();
          expect(String(cfg.subtitle || '').trim().length).toBeGreaterThan(0);
          expect(String(cfg.unitRange || '').trim().length).toBeGreaterThan(0);
          expect(String(cfg.idiomBudget || '').trim().length).toBeGreaterThan(0);
          expect(String(cfg.forbidden || '').trim().length).toBeGreaterThan(0);
          expect(Array.isArray(cfg.topics)).toBe(true);
          expect(cfg.topics.length).toBe(8);

          zhTierCount += 1;
          for (const topic of cfg.topics) {
            expect(String(topic.id || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.category || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.label || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.structure || '').trim().length).toBeGreaterThan(0);
            expect(String(topic.distractorRule || '').trim().length).toBeGreaterThan(0);
            expect(allTopicIds.has(topic.id)).toBe(false);
            allTopicIds.add(topic.id);
            zhTopicCount += 1;
          }
        }
      }

      expect(enTierCount).toBe(27);
      expect(zhTierCount).toBe(27);
      expect(enTierCount + zhTierCount).toBe(54);
      expect(enTopicCount).toBe(270);
      expect(zhTopicCount).toBe(216);
      expect(allTopicIds.size).toBe(486);
    });

    it('1.2. getContentTierOptions hỗ trợ cả đơn cấp lẫn Multi-select nhiều cấp độ', () => {
      const singleEn = getContentTierOptions('en_level_4', 'en');
      expect(singleEn).toHaveLength(3);
      expect(singleEn.map((o) => o.id)).toEqual(['low', 'middle', 'high']);
      expect(singleEn[0].topicCount).toBe(10);
      expect(singleEn[1].unitRange.length).toBeGreaterThan(0);

      const multiEn = getContentTierOptions(['en_level_4', 'en_level_5'], 'en');
      expect(multiEn).toHaveLength(3);
      expect(multiEn[1].topicCount).toBe(20);
      expect(multiEn[1].subtitle).toContain('2 cấp');

      const singleZh = getContentTierOptions('zh_level_2', 'zh');
      expect(singleZh).toHaveLength(3);
      expect(singleZh[2].topicCount).toBe(8);
      expect(singleZh[2].idiomBudget.length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // NHÓM 2: ĐỘNG CƠ XOAY VÒNG SHUFFLE-BAG, PINNED MULTI-ANGLE & ĐA GAME
  // ==========================================================================
  describe('2. Động cơ grammarSyllabusEngine (Shuffle-Bag, Pinned Multi-Angle & Đa game)', () => {
    it('2.1. Chế độ Auto đi trọn 100% chuyên đề không lặp, kích hoạt Boundary Anti-Repeat và xoay đủ 4 dạng câu', () => {
      const topics = getSyllabusTopics({
        lang: 'en',
        level: 'en_level_4',
        contentTier: 'middle',
        gameType: 'fill_blank'
      });
      expect(topics).toHaveLength(10);

      /** @type {Array<NonNullable<ReturnType<typeof pickNextSyllabusTarget>>>} */
      const picks = [];
      for (let i = 0; i < 30; i += 1) {
        const picked = pickNextSyllabusTarget({
          lang: 'en',
          level: 'en_level_4',
          contentTier: 'middle',
          grammarFocusId: 'auto',
          gameType: 'fill_blank',
          difficulty: 'easy'
        });
        expect(picked).not.toBeNull();
        if (picked) picks.push(picked);
      }

      // Mỗi vòng 10 câu phải phủ đủ 10/10 chuyên đề duy nhất
      for (let roundIdx = 0; roundIdx < 3; roundIdx += 1) {
        const slice = picks.slice(roundIdx * 10, (roundIdx + 1) * 10);
        const uniqueIds = new Set(slice.map((p) => p.grammarTopicId));
        expect(uniqueIds.size).toBe(10);
        expect(slice[0].rotationRound).toBe(roundIdx + 1);
      }

      // Boundary Anti-Repeat tại ranh giới chuyển vòng (9->10 và 19->20)
      expect(picks[10].grammarTopicId).not.toBe(picks[9].grammarTopicId);
      expect(picks[20].grammarTopicId).not.toBe(picks[19].grammarTopicId);

      // Xoay đủ 4 dạng câu liên tiếp trong 4 câu đầu
      const firstFourForms = picks.slice(0, 4).map((p) => p.sentenceForm);
      expect(new Set(firstFourForms).size).toBe(4);
    });

    it('2.2. Chế độ Pinned Multi-Angle giữ cố định 1 chuyên đề & xoay đủ 5 góc độ x 8 bối cảnh đời sống', () => {
      const zhTopics = getSyllabusTopics({
        lang: 'zh',
        level: 'zh_level_3',
        contentTier: 'middle',
        gameType: 'fill_blank'
      });
      const pinnedId = zhTopics[0].id;

      /** @type {Set<string>} */
      const angles = new Set();
      /** @type {Set<string>} */
      const scenarios = new Set();

      for (let i = 0; i < 5; i += 1) {
        const target = pickNextSyllabusTarget({
          lang: 'zh',
          level: 'zh_level_3',
          contentTier: 'middle',
          grammarFocusId: pinnedId,
          gameType: 'fill_blank',
          difficulty: 'hard'
        });
        expect(target).not.toBeNull();
        expect(target?.mode).toBe('pinned');
        expect(target?.grammarTopicId).toBe(pinnedId);
        if (target) {
          angles.add(target.sentenceForm);
          scenarios.add(target.scenarioHint);
        }
      }

      expect(angles.size).toBe(5);
      expect(scenarios.size).toBe(5);
    });

    it('2.3. buildSyllabusPromptBlock nhúng đủ Tường lửa Lớp 1, Open-Cloze Địa Ngục và hỗ trợ đa game', () => {
      const targetEasy = pickNextSyllabusTarget({
        lang: 'en',
        level: 'en_level_2',
        contentTier: 'middle',
        gameType: 'fill_blank',
        difficulty: 'easy'
      });
      const promptEasy = buildSyllabusPromptBlock(targetEasy, {
        gameType: 'fill_blank',
        lang: 'en',
        difficulty: 'easy'
      });
      expect(promptEasy).toContain('BLIND-HINT SELF-CHECK');
      expect(promptEasy).toContain('LUẬT MỎ NEO CỰC TÍNH');
      expect(promptEasy).toContain('ÁP DỤNG BẮT BUỘC CHO CẢ CÂU HỎI, ĐÁP ÁN ĐÚNG LẪN CẢ 3 ĐÁP ÁN NHIỄU');
      expect(promptEasy).toContain('CẤM ĐỒNG NGHĨA');
      expect(promptEasy).toContain('KHUÔN MẪU GIẢI THÍCH 3 BƯỚC');
      expect(promptEasy).not.toContain('OPEN-CLOZE UNIQUE');

      const promptHell = buildSyllabusPromptBlock(targetEasy, {
        gameType: 'fill_blank',
        lang: 'en',
        difficulty: 'hell'
      });
      expect(promptHell).toContain('CHẾ ĐỘ ĐỊA NGỤC');
      expect(promptHell).toContain('OPEN-CLOZE UNIQUE');

      const promptSpot = buildSyllabusPromptBlock(targetEasy, {
        gameType: 'spot_mistake',
        lang: 'en'
      });
      expect(promptSpot).toContain('CHỈ THỊ TÌM LỖI SAI');

      const promptMcq = buildSyllabusPromptBlock(targetEasy, {
        gameType: 'grammar_mcq',
        lang: 'en'
      });
      expect(promptMcq).toContain('CHỈ THỊ TRẮC NGHIỆM NGỮ PHÁP');
    });
  });

  // ==========================================================================
  // NHÓM 3: TƯỜNG LỬA SƯ PHẠM LỚP 1 & LỚP 3 (0ms · 0 TOKEN)
  // ==========================================================================
  describe('3. Tường lửa Sư phạm Lớp 1 (aiFactoryPrompts) & Lớp 3 (examLanguageGuard 0ms)', () => {
    it('3.1. aiFactoryPrompts (Ver 1.3) nhúng đầy đủ Blind-Hint Self-Check, Casing Parity & Giải thích 3 bước cho EN/ZH', () => {
      const enSys = buildForgeSystemPrompt(
        'context',
        'fill_blank',
        'en_level_2',
        'en',
        '',
        'sentence',
        false,
        false
      );
      expect(enSys).toContain('TƯỜNG LỬA SƯ PHẠM LỚP 1');
      expect(enSys).toContain('BLIND-HINT SELF-CHECK');
      expect(enSys).toContain('CASING PARITY');
      expect(enSys).toContain('KHUÔN MẪU GIẢI THÍCH 3 BƯỚC');

      const zhSys = buildForgeSystemPrompt(
        'context',
        'fill_blank',
        'zh_level_2',
        'zh',
        '',
        'sentence',
        false,
        false
      );
      expect(zhSys).toContain('BLIND-HINT SELF-CHECK');
      expect(zhSys).toContain('100% chữ Hán giản thể');
      expect(zhSys).toContain('但是/可是/不过');
    });

    it('3.2. Casing Parity Auto-Sync đồng bộ viết hoa đầu câu & hạ thường giữa câu (bảo vệ danh từ riêng)', () => {
      const startDists = ensureFillBlankDistractors(
        ['because', 'despite', 'unless'],
        'Although',
        'en',
        [],
        'en_level_4',
        '[__________] the film was long, we enjoyed every minute.'
      );
      expect(startDists).toEqual(['Because', 'Despite', 'Unless']);

      const midDists = ensureFillBlankDistractors(
        ['In', 'On', 'Monday'],
        'at',
        'en',
        [],
        'en_level_4',
        'We arrived [__________] the station before noon.'
      );
      expect(midDists).toEqual(['in', 'on', 'Monday']);
    });

    it('3.3. Hard Synonym Collision Guard lọc và chặn tuyệt đối cặp đồng nghĩa EN/ZH', () => {
      const cleanEn = ensureFillBlankDistractors(
        ['though', 'because', 'despite'],
        'although',
        'en',
        [],
        'en_level_4'
      );
      expect(cleanEn).toHaveLength(3);
      expect(cleanEn.map((w) => w.toLowerCase())).not.toContain('though');

      const cleanZh = ensureFillBlankDistractors(
        ['可是', '虽然', '因为'],
        '但是',
        'zh',
        [],
        'zh_level_2'
      );
      expect(cleanZh).toHaveLength(3);
      expect(cleanZh).not.toContain('可是');

      const rejectEn = validateRawQuestionData(
        {
          displaySentence: '[__________] it rained, they still played football.',
          targetWord: 'Although',
          distractors: ['Though', 'Because', 'Unless'],
          explanation: 'Câu có 2 vế tương phản nên dùng Although.'
        },
        'ioe_fill_blank',
        true
      );
      expect(rejectEn.valid).toBe(false);

      const rejectZh = validateRawQuestionData(
        {
          displaySentence: '虽然下雨了，[__________]我们还是去了公园。',
          targetWord: '但是',
          distractors: ['可是', '因为', '所以'],
          explanation: 'Câu có cặp nhượng bộ 虽然...但是...'
        },
        'ioe_fill_blank',
        true
      );
      expect(rejectZh.valid).toBe(false);
    });

    it('3.4. Post-hoc Rationalization Detector & Typing Guard chặn giải thích bào chữa, Ø và dấu câu rìa', () => {
      // Câu mẫu lỗi thực tế từ ảnh kiểm thử Level 2 -> phải bị đánh rớt ngay 0ms
      const badLevel2 = validateRawQuestionData(
        {
          displaySentence: 'The cat is [__________] the table.',
          targetWord: 'under',
          distractors: ['on', 'in', 'at'],
          explanation:
            "Các từ 'on' (trên), 'in' (trong), 'at' (tại) dù đúng ngữ pháp nhưng không mô tả đúng vị trí con mèo thường nằm trong câu ví dụ này so với đáp án tốt nhất."
        },
        'ioe_fill_blank',
        true
      );
      expect(badLevel2.valid).toBe(false);

      // Chặn ký tự Ø và dấu câu rìa
      const zeroCheck = validateRawQuestionData(
        {
          displaySentence: 'Families eat [__________] sticky rice during festivals.',
          targetWord: 'Ø',
          distractors: ['a', 'an', 'the'],
          explanation: 'Danh từ không đếm được nói chung không dùng mạo từ.'
        },
        'ioe_fill_blank',
        true
      );
      expect(zeroCheck.valid).toBe(false);

      const punctCheck = validateRawQuestionData(
        {
          displaySentence: 'Traffic grew[__________] the city expanded the metro.',
          targetWord: '; consequently,',
          distractors: ['however', 'therefore', 'although'],
          explanation: 'Cần trạng từ liên kết chỉ kết quả.'
        },
        'ioe_fill_blank',
        true
      );
      expect(punctCheck.valid).toBe(false);

      // Câu chuẩn sư phạm 3 bước -> PASS và tự đồng bộ viết hoa đầu câu
      const validQuestion = {
        displaySentence: '[__________] the film was long, we enjoyed every minute.',
        targetWord: 'Although',
        distractors: ['because', 'despite', 'unless'],
        explanation:
          "Hai vế câu đối lập giữa 'very long' và 'enjoyed every minute' nên dùng liên từ 'Although'. 'Because' và 'Unless' sai logic, còn 'Despite' chỉ đi với cụm danh từ."
      };
      const passCheck = validateRawQuestionData(validQuestion, 'ioe_fill_blank', true);
      expect(passCheck.valid).toBe(true);
      expect(validQuestion.distractors).toEqual(['Because', 'Despite', 'Unless']);
    });
  });

  // ==========================================================================
  // NHÓM 4: TƯỜNG LỬA LỚP 4 CHO CARD MODE + AI ĐỤC LỖ (aiMask — MOCK 0 TOKEN)
  // ==========================================================================
  describe('4. Tường lửa Sư phạm Lớp 4 trên aiMask (Mock 0 Token)', () => {
    it('4.1. aiMask gửi đủ Tường lửa Lớp 4 + Hell Mode, lọc đồng nghĩa & đồng bộ Casing Parity ở Gatekeeper 0ms', async () => {
      callGeminiApiMock.mockResolvedValueOnce({
        text: JSON.stringify({
          displaySentence: '[__________] it was cold, he went jogging.',
          targetWord: 'Although',
          distractors: ['though', 'because', 'despite', 'unless'],
          hint: 'Mặc dù trời lạnh, anh ấy vẫn đi chạy bộ.',
          explanation:
            "Hai vế tương phản giữa 'cold' và 'went jogging' nên dùng 'Although'. Các từ còn lại sai quan hệ logic hoặc cấu trúc mệnh đề."
        }),
        _tokenUsage: { totalTokenCount: 168 }
      });

      const result = await aiMask(
        'Although it was cold, he went jogging.',
        'Mặc dù trời lạnh, anh ấy vẫn đi chạy bộ.',
        'en',
        'AIzaSyMockTestKeyForUnitTesting0000000',
        'en_level_4',
        'Daily Life',
        { _contentTier: 'high', _difficulty: 'hell' }
      );

      expect(callGeminiApiMock).toHaveBeenCalledTimes(1);
      const sentPrompt = String(callGeminiApiMock.mock.calls[0][0] || '');
      expect(sentPrompt).toContain('TƯỜNG LỬA SƯ PHẠM LỚP 4');
      expect(sentPrompt).toContain('THỨ TỰ ƯU TIÊN 3 BẬC');
      expect(sentPrompt).toContain('BẬC ĐỘ SÂU KIẾN THỨC: HIGH');
      expect(sentPrompt).toContain('CHẾ ĐỘ ĐỊA NGỤC (1 LƯỢT DUY NHẤT)');

      expect(result).not.toBeNull();
      expect(result?.distractors).toEqual(['Because', 'Despite', 'Unless']);
      expect(result?.contentTier).toBe('high');
      expect(result?._tokenUsage?.totalTokenCount).toBe(168);
    });

    it('4.2. aiMask Gatekeeper đánh rớt ngay (trả null) câu có giải thích bào chữa hoặc targetWord chứa Ø', async () => {
      callGeminiApiMock.mockResolvedValueOnce({
        text: JSON.stringify({
          displaySentence: 'The cat is [__________] the table.',
          targetWord: 'under',
          distractors: ['on', 'in', 'at'],
          hint: 'Con mèo đang ở dưới cái bàn.',
          explanation:
            "Các từ 'on', 'in', 'at' tuy đúng ngữ pháp nhưng không khớp với câu ví dụ này so với đáp án tốt nhất."
        })
      });

      const rejectedPostHoc = await aiMask(
        'The cat is under the table.',
        'Con mèo đang ở dưới cái bàn.',
        'en',
        'AIzaSyMockTestKeyForUnitTesting0000000',
        'en_level_2'
      );
      expect(rejectedPostHoc).toBeNull();

      callGeminiApiMock.mockResolvedValueOnce({
        text: JSON.stringify({
          displaySentence: 'We must discuss [__________] the issue.',
          targetWord: 'Ø',
          distractors: ['about', 'on', 'with'],
          hint: 'Chúng ta cần thảo luận vấn đề này.',
          explanation: 'Ngoại động từ discuss không cần giới từ.'
        })
      });

      const rejectedZero = await aiMask(
        'We must discuss the issue.',
        'Chúng ta cần thảo luận vấn đề này.',
        'en',
        'AIzaSyMockTestKeyForUnitTesting0000000',
        'en_level_8'
      );
      expect(rejectedZero).toBeNull();
    });
  });

  // ==========================================================================
  // NHÓM 5: LUẬT SỐ LƯỢT THỬ 2 / 2 / 1 & ĐƯỜNG ỐNG FILLBLANK UTILS
  // ==========================================================================
  describe('5. Luật Số lượt thử maxAttempts (2 / 2 / 1) & Metadata Giáo trình (fillBlankUtils)', () => {
    it('5.1. resolveFillBlankConfig trả đúng maxAttempts (easy=2, hard=2, hell=1) & bảo toàn cấu hình khi Resume', () => {
      const easyCfg = resolveFillBlankConfig({
        config: { difficulty: 'easy', timeLimit: 45, contentTier: 'low' },
        safeLang: 'en'
      });
      expect(easyCfg.maxAttempts).toBe(2);
      expect(easyCfg.isHellMode).toBe(false);
      expect(easyCfg.effectiveTimeLimit).toBe(45);
      expect(easyCfg.contentTier).toBe('low');

      const hardCfg = resolveFillBlankConfig({
        config: { difficulty: 'hard', timeLimit: 30, contentTier: 'middle' },
        safeLang: 'en'
      });
      expect(hardCfg.maxAttempts).toBe(2);
      expect(hardCfg.isHellMode).toBe(false);

      const hellCfg = resolveFillBlankConfig({
        config: { difficulty: 'hell', timeLimit: 45, contentTier: 'high' },
        safeLang: 'en'
      });
      expect(hellCfg.maxAttempts).toBe(1);
      expect(hellCfg.isHellMode).toBe(true);
      expect(hellCfg.effectiveTimeLimit).toBe(15);

      // Resume luôn ưu tiên savedState.config
      const resumedCfg = resolveFillBlankConfig({
        savedState: {
          config: {
            difficulty: 'hell',
            sourceMode: 'ai_pure',
            contentTier: 'high',
            grammarFocusId: 'en4_h_present_perfect',
            timeLimit: 30
          }
        },
        config: {
          difficulty: 'easy',
          contentTier: 'low',
          grammarFocusId: 'auto'
        },
        safeLang: 'en'
      });
      expect(resumedCfg.maxAttempts).toBe(1);
      expect(resumedCfg.isHellMode).toBe(true);
      expect(resumedCfg.contentTier).toBe('high');
      expect(resumedCfg.grammarFocusId).toBe('en4_h_present_perfect');
    });

    it('5.2. Bảo toàn metadata chuyên đề & ghi grammarLabel + Tier vào cột grammar_type Excel và thẻ lỗi sai', () => {
      const normalized = normalizeFillBlankQuestion(
        {
          displaySentence: 'My family [__________] in this town since 2018.',
          targetWord: 'has lived',
          distractors: ['lives', 'lived', 'is living'],
          hint: 'Gia đình tôi đã sống ở thị trấn này từ năm 2018.',
          explanation: "Có 'since 2018' nên dùng Hiện tại hoàn thành 'has lived'.",
          grammarTopicId: 'en4_h_present_perfect',
          grammarLabel: 'Hiện tại hoàn thành (for/since)',
          contentTier: 'high',
          isAiGenerated: true,
          _isRescued: false
        },
        null,
        'en'
      );

      expect(normalized).not.toBeNull();
      expect(normalized?.grammarLabel).toBe('Hiện tại hoàn thành (for/since)');
      expect(normalized?.contentTier).toBe('high');

      const harvest = buildFillBlankHarvestPayload(normalized, {
        safeLang: 'en',
        level: 'en_level_4',
        topic: 'Daily Life'
      });
      expect(harvest).not.toBeNull();
      expect(harvest?.grammar_type).toContain('Hiện tại hoàn thành (for/since)');
      expect(harvest?.grammar_type).toContain('Tier: HIGH');

      const mistake = buildFillBlankMistakeCard(normalized, {
        safeLevelString: 'en_level_4',
        sourceMode: 'ai_pure'
      });
      expect(mistake?.tags).toContain('Hiện tại hoàn thành (for/since)');

      // Chặn thu hoạch câu cứu hộ
      const rescuedHarvest = buildFillBlankHarvestPayload(
        { ...normalized, _isRescued: true },
        { safeLang: 'en', level: 'en_level_4' }
      );
      expect(rescuedHarvest).toBeNull();
    });
  });

  // ==========================================================================
  // NHÓM 6: KHÓA CỨNG HỒI QUY 3 LỖI THỰC TẾ TRONG REPORT2.MD (LEVEL 2 — LOW)
  // ==========================================================================
  describe('6. Khóa cứng 3 lỗi thực tế report2.md (Chấm dấu \', Cực tính & Nhiễu vượt cấp)', () => {
    it("6.1. Lỗi #1: evaluateFillBlankAnswer phân biệt chặt dấu nháy đơn ('), hỗ trợ nháy cong iOS/Mac & trả cờ apostropheMismatch", () => {
      // 1. Sở hữu cách Tom's vs Toms (ảnh image_1d453c / image_1d44f7)
      const missPoss = evaluateFillBlankAnswer('toms', { targetWord: "Tom's" }, 'en');
      expect(missPoss.isCorrect).toBe(false);
      expect(missPoss.apostropheMismatch).toBe(true);

      const exactPoss = evaluateFillBlankAnswer("tom's", { targetWord: "Tom's" }, 'en');
      expect(exactPoss.isCorrect).toBe(true);
      expect(exactPoss.apostropheMismatch).toBe(false);

      // Quy đổi nháy cong iOS/Mac (’) sang nháy thẳng (')
      const curlyPoss = evaluateFillBlankAnswer('Tom’s', { targetWord: "Tom's" }, 'en');
      expect(curlyPoss.isCorrect).toBe(true);
      expect(curlyPoss.apostropheMismatch).toBe(false);

      // 2. Viết tắt phủ định isn't vs isnt (ảnh image_1ce760)
      const missNeg = evaluateFillBlankAnswer('isnt', { targetWord: "isn't" }, 'en');
      expect(missNeg.isCorrect).toBe(false);
      expect(missNeg.apostropheMismatch).toBe(true);

      const curlyNeg = evaluateFillBlankAnswer('ISN’T', { targetWord: "isn't" }, 'en');
      expect(curlyNeg.isCorrect).toBe(true);
      expect(curlyNeg.apostropheMismatch).toBe(false);

      // 3. Sở hữu cách số nhiều parents' vs parents & it's vs its
      const missPluralPoss = evaluateFillBlankAnswer('parents', { targetWord: "parents'" }, 'en');
      expect(missPluralPoss.isCorrect).toBe(false);
      expect(missPluralPoss.apostropheMismatch).toBe(true);

      const exactPluralPoss = evaluateFillBlankAnswer("parents'", { targetWord: "parents'" }, 'en');
      expect(exactPluralPoss.isCorrect).toBe(true);

      const extraApostrophe = evaluateFillBlankAnswer("it's", { targetWord: 'its' }, 'en');
      expect(extraApostrophe.isCorrect).toBe(false);
      expect(extraApostrophe.apostropheMismatch).toBe(true);

      // 4. Giữ ranh giới khoảng trắng ở cụm nhiều từ & bỏ dấu câu rìa
      const mergedWords = evaluateFillBlankAnswer('hadleft', { targetWord: 'had left' }, 'en');
      expect(mergedWords.isCorrect).toBe(false);
      expect(mergedWords.apostropheMismatch).toBe(false);

      const spacedWords = evaluateFillBlankAnswer('  had   left. ', { targetWord: 'had left' }, 'en');
      expect(spacedWords.isCorrect).toBe(true);

      // 5. Không ảnh hưởng chấm điểm Tiếng Trung (chữ Hán & Pinyin)
      const zhHanzi = evaluateFillBlankAnswer('但是', { targetWord: '但是', targetPinyin: 'dànshì' }, 'zh');
      expect(zhHanzi.isCorrect).toBe(true);
      expect(zhHanzi.apostropheMismatch).toBe(false);
    });

    it("6.2. Lỗi #2: Polarity Collision Guard (0ms) chặn cặp khẳng–phủ định thiếu mỏ neo (He [___] a nurse.) nhưng cho PASS câu 2 vế tương phản", () => {
      // Câu mẫu lỗi thực tế ảnh image_1ce760 -> phải bị đánh rớt ngay bởi Polarity Collision Guard
      const badSingleClause = validateRawQuestionData(
        {
          displaySentence: 'He [__________] a nurse.',
          targetWord: "isn't",
          distractors: ['is', "aren't", 'am not'],
          explanation: "Chủ ngữ 'He' đi với động từ to be số ít là 'isn't'.",
          grammarTopicId: 'en2_l_be_jobs'
        },
        'ioe_fill_blank',
        true
      );
      expect(badSingleClause.valid).toBe(false);

      // Chặn thêm giải thích bào chữa cực tính ngay cả khi không có cặp đối cực trong distractors
      const badPolarityExcuse = validateRawQuestionData(
        {
          displaySentence: 'He is a doctor. He [__________] a nurse.',
          targetWord: "isn't",
          distractors: ["aren't", 'am not', 'do'],
          explanation:
            "Các phương án 'aren't', 'am not' sai ngôi và 'is' tạo thành câu khẳng định là sai nghĩa.",
          grammarTopicId: 'en2_l_be_jobs'
        },
        'ioe_fill_blank',
        true
      );
      expect(badPolarityExcuse.valid).toBe(false);

      // Chặn câu đơn Tiếng Trung thiếu mỏ neo cực tính (是 vs 不是)
      const badZhSingleClause = validateRawQuestionData(
        {
          displaySentence: '他[__________]医生。',
          targetWord: '不是',
          distractors: ['是', '有', '在'],
          explanation: 'Câu phủ định danh từ dùng 不是.'
        },
        'ioe_fill_blank',
        true
      );
      expect(badZhSingleClause.valid).toBe(false);

      // Câu phủ định chuẩn 2 vế tương phản khóa cực tính -> PASS 100%
      const validTwoClauses = validateRawQuestionData(
        {
          displaySentence: 'He is a doctor. He [__________] a nurse.',
          targetWord: "isn't",
          distractors: ['is', "aren't", 'am not'],
          explanation:
            "Câu trước khẳng định 'He is a doctor' nên câu sau phải dùng phủ định số ít 'isn't'. 'is' mâu thuẫn ngữ cảnh, còn 'aren't' và 'am not' sai ngôi 'He'.",
          grammarTopicId: 'en2_l_be_jobs'
        },
        'ioe_fill_blank',
        true
      );
      expect(validTwoClauses.valid).toBe(true);

      // Câu có mỏ neo 'No,' -> PASS 100%
      const validNoAnchor = validateRawQuestionData(
        {
          displaySentence: 'No, she [__________] a nurse.',
          targetWord: "isn't",
          distractors: ['is', "aren't", 'am not'],
          explanation: "Có từ phủ định 'No,' đầu câu và chủ ngữ 'she' nên dùng 'isn't'.",
          grammarTopicId: 'en2_l_be_jobs'
        },
        'ioe_fill_blank',
        true
      );
      expect(validNoAnchor.valid).toBe(true);

      // ensureFillBlankDistractors tự lọc bỏ đối cực 'is' khỏi câu đơn cụt thiếu mỏ neo
      const filteredDists = ensureFillBlankDistractors(
        ['is', "aren't", 'am not'],
        "isn't",
        'en',
        [],
        'en_level_2',
        'He [__________] a nurse.'
      );
      expect(filteredDists).toHaveLength(3);
      expect(filteredDists.map((w) => w.toLowerCase())).not.toContain('is');
    });

    it("6.3. Lỗi #3: Over-Level Distractor Morphology Guard (0ms) chặn opened/opens/swam/doesn't ở Lớp 1–3, bảo toàn en2_l_possessive_s & en1_l_how_many", () => {
      // Câu mẫu lỗi thực tế ảnh image_1ce725 -> phải bị đánh rớt ngay 0ms
      const badDontPastAndS = validateRawQuestionData(
        {
          displaySentence: "Don't [__________] the door during the class.",
          targetWord: 'open',
          distractors: ['opening', 'opened', 'opens'],
          explanation: "Sau 'Don't' dùng động từ nguyên mẫu 'open'.",
          grammarTopicId: 'en2_l_dont_imperative'
        },
        'ioe_fill_blank',
        true
      );
      expect(badDontPastAndS.valid).toBe(false);

      // Chặn riêng nhiễu chia ngôi 3 số ít ('opens') tại bậc en2_l (Lớp 3)
      const badDontThirdPersonS = validateRawQuestionData(
        {
          displaySentence: "Don't [__________] the door during the class.",
          targetWord: 'open',
          distractors: ['opening', 'to open', 'opens'],
          explanation: "Sau 'Don't' dùng động từ nguyên mẫu 'open'.",
          grammarTopicId: 'en2_l_dont_imperative'
        },
        'ioe_fill_blank',
        true
      );
      expect(badDontThirdPersonS.valid).toBe(false);

      // Chặn quá khứ bất quy tắc ('Swam') tại en1_h_gerund_subject
      const badIrregularPast = validateRawQuestionData(
        {
          displaySentence: '[__________] is fun for children.',
          targetWord: 'Swimming',
          distractors: ['Swim', 'Swam', 'To swim'],
          explanation: 'Danh động từ V-ing làm chủ ngữ.',
          grammarTopicId: 'en1_h_gerund_subject'
        },
        'ioe_fill_blank',
        true
      );
      expect(badIrregularPast.valid).toBe(false);

      // Chặn trợ động từ vượt cấp ('Doesn't', 'Did', 'Was') tại en2_l / en1_m
      const badOverLevelAux = validateRawQuestionData(
        {
          displaySentence: '[__________] run in the classroom!',
          targetWord: "Don't",
          distractors: ['No', 'Not', "Doesn't"],
          explanation: "Câu mệnh lệnh phủ định dùng 'Don't' đầu câu.",
          grammarTopicId: 'en2_l_dont_imperative'
        },
        'ioe_fill_blank',
        true
      );
      expect(badOverLevelAux.valid).toBe(false);

      // Câu chuẩn Lớp 3 cho en2_l_dont_imperative -> PASS 100%
      const validDontImperative = validateRawQuestionData(
        {
          displaySentence: '[__________] open the door during the class!',
          targetWord: "Don't",
          distractors: ['No', 'Not', "Isn't"],
          explanation: "Câu mệnh lệnh phủ định bắt đầu bằng 'Don't' + động từ nguyên mẫu 'open'.",
          grammarTopicId: 'en2_l_dont_imperative'
        },
        'ioe_fill_blank',
        true
      );
      expect(validDontImperative.valid).toBe(true);

      // Bảo toàn 100% chuyên đề Sở hữu cách Lớp 3 (en2_l_possessive_s) với cặp Tom's / Toms -> PASS 100%
      const validPossessiveLevel2 = validateRawQuestionData(
        {
          displaySentence: 'Look at Tom! That is [__________] new red book.',
          targetWord: "Tom's",
          distractors: ['Tom', 'Toms', "book's Tom"],
          explanation:
            "Câu có tên riêng 'Tom' đứng trước cụm danh từ 'new red book' nên dùng sở hữu cách 'Tom's'. Các phương án còn lại sai cấu trúc sở hữu cách.",
          grammarTopicId: 'en2_l_possessive_s'
        },
        'ioe_fill_blank',
        true
      );
      expect(validPossessiveLevel2.valid).toBe(true);

      // Bảo toàn 100% chuyên đề Số nhiều Lớp 1 (en1_l_how_many) với clocks / clock -> PASS 100%
      const validHowManyLevel1 = validateRawQuestionData(
        {
          displaySentence: 'How many [__________] can you see?',
          targetWord: 'clocks',
          distractors: ['clock', 'a clock', 'the clock'],
          explanation: "Sau 'How many' bắt buộc dùng danh từ đếm được số nhiều 'clocks'.",
          grammarTopicId: 'en1_l_how_many'
        },
        'ioe_fill_blank',
        true
      );
      expect(validHowManyLevel1.valid).toBe(true);

      // Xác thực dữ liệu enSyllabusBasic (Ver 1.2): giữ nguyên en2_l_possessive_s & siết chuẩn en2_l_be_jobs / en2_l_dont_imperative
      const level2LowTopics = EN_SYLLABUS_BASIC.en_level_2.low.topics;
      expect(level2LowTopics.some((t) => t.id === 'en2_l_possessive_s')).toBe(true);

      const beJobsTopic = level2LowTopics.find((t) => t.id === 'en2_l_be_jobs');
      expect(beJobsTopic?.structure).toContain('2 vế tương phản');

      const dontTopic = level2LowTopics.find((t) => t.id === 'en2_l_dont_imperative');
      expect(dontTopic?.structure).toContain("KHÓA ĐỤC [Don't]");
      expect(dontTopic?.distractorRule).toContain("No, Not, Isn't, Aren't");
    });
  });

  // ==========================================================================
  // NHÓM 7: KHÓA CỨNG CÔ LẬP NGÔN NGỮ EN/ZH, VALID-PHRASE GUARD & HISTORY SANITIZER
  // ==========================================================================
  describe('7. Khóa cứng report2.md Đợt 2 (Zero Cross-Language Leakage, Valid-Phrase Guard & History Sanitizer)', () => {
    it('7.1. Cô lập đường ống ngôn ngữ tuyệt đối EN / ZH (0 chữ Hán trong prompt EN, 0 ví dụ EN trong prompt ZH) & diệt 3 xung đột nội bộ fill_blank', () => {
      // 1. System Prompt Tiếng Anh (aiFactoryPrompts Ver 1.3): 0 chữ Hán & không xung đột options/in-on-under
      const enSys = buildForgeSystemPrompt(
        'context',
        'fill_blank',
        'en_level_2',
        'en',
        '',
        'sentence',
        false,
        false
      );
      expect(enSys).not.toMatch(/[\u4e00-\u9fff]/);
      expect(enSys).not.toContain('tất cả các đáp án (options) đều phải là các câu văn hoàn chỉnh');
      expect(enSys).not.toContain('in/on/under');
      expect(enSys).toContain("'targetWord' và 3 'distractors' đều là từ/cụm ngắn");

      // 2. System Prompt Tiếng Trung (aiFactoryPrompts Ver 1.3): 0 câu ví dụ Tiếng Anh
      const zhSys = buildForgeSystemPrompt(
        'context',
        'fill_blank',
        'zh_level_2',
        'zh',
        '',
        'sentence',
        false,
        false
      );
      expect(zhSys).not.toContain('The cat is ___ the table');
      expect(zhSys).not.toContain('although/though');
      expect(zhSys).not.toContain('CASING PARITY');
      expect(zhSys).toContain('小猫在桌子___睡觉');

      // 3. Syllabus Prompt Tiếng Anh (grammarSyllabusEngine Ver 1.2): quét đủ 4 dạng Auto + 5 góc Pinned + Hell -> 0 chữ Hán
      for (let i = 0; i < 4; i += 1) {
        const autoTarget = pickNextSyllabusTarget({
          lang: 'en',
          level: 'en_level_2',
          contentTier: 'low',
          grammarFocusId: 'auto',
          gameType: 'fill_blank',
          difficulty: i % 2 === 0 ? 'easy' : 'hell'
        });
        const enBlock = buildSyllabusPromptBlock(autoTarget, {
          gameType: 'fill_blank',
          lang: 'en',
          difficulty: i % 2 === 0 ? 'easy' : 'hell'
        });
        expect(enBlock).not.toMatch(/[\u4e00-\u9fff]/);
      }

      for (let i = 0; i < 5; i += 1) {
        const pinnedTarget = pickNextSyllabusTarget({
          lang: 'en',
          level: 'en_level_2',
          contentTier: 'low',
          grammarFocusId: 'en2_l_room_location',
          gameType: 'fill_blank',
          difficulty: 'hell'
        });
        const enPinnedBlock = buildSyllabusPromptBlock(pinnedTarget, {
          gameType: 'fill_blank',
          lang: 'en',
          difficulty: 'hell'
        });
        expect(enPinnedBlock).not.toMatch(/[\u4e00-\u9fff]/);
      }

      // 4. Syllabus Prompt Tiếng Trung (grammarSyllabusEngine Ver 1.2): quét đủ 4 dạng Auto + 5 góc Pinned + Hell -> 0 câu mẫu Tiếng Anh
      for (let i = 0; i < 4; i += 1) {
        const zhAuto = pickNextSyllabusTarget({
          lang: 'zh',
          level: 'zh_level_2',
          contentTier: 'middle',
          grammarFocusId: 'auto',
          gameType: 'fill_blank',
          difficulty: i % 2 === 0 ? 'easy' : 'hell'
        });
        const zhBlock = buildSyllabusPromptBlock(zhAuto, {
          gameType: 'fill_blank',
          lang: 'zh',
          difficulty: i % 2 === 0 ? 'easy' : 'hell'
        });
        expect(zhBlock).not.toContain('The cat is ___ the table');
        expect(zhBlock).not.toContain('He is a doctor');
        expect(zhBlock).not.toContain("He [isn't] a nurse");
        expect(zhBlock).not.toContain('We visited (visit)');
        expect(zhBlock).not.toContain('although/though');
        expect(zhBlock).not.toContain("is/isn't");
      }

      const zhFirstId = getSyllabusTopics({
        lang: 'zh',
        level: 'zh_level_2',
        contentTier: 'middle',
        gameType: 'fill_blank'
      })[0].id;
      for (let i = 0; i < 5; i += 1) {
        const zhPinned = pickNextSyllabusTarget({
          lang: 'zh',
          level: 'zh_level_2',
          contentTier: 'middle',
          grammarFocusId: zhFirstId,
          gameType: 'fill_blank',
          difficulty: 'hell'
        });
        const zhPinnedBlock = buildSyllabusPromptBlock(zhPinned, {
          gameType: 'fill_blank',
          lang: 'zh',
          difficulty: 'hell'
        });
        expect(zhPinnedBlock).not.toContain('He is a doctor');
        expect(zhPinnedBlock).not.toContain('We visited (visit)');
      }
    });

    it("7.2. Valid-Phrase Distractor Guard (0ms) & False Grammar Claim Detector chặn in here / different to / Will-Do", () => {
      // 1. Mẫu lỗi thực tế ảnh image_d93404 / log.md -> bị đánh rớt ngay 0ms
      const badInHere = validateRawQuestionData(
        {
          displaySentence: 'The big kitchen is [__________].',
          targetWord: 'over there',
          distractors: ['in here', 'at there', 'on here'],
          explanation: "Ta dùng cụm 'over there' để chỉ vị trí ở xa.",
          grammarTopicId: 'en2_l_room_location'
        },
        'ioe_fill_blank',
        true
      );
      expect(badInHere.valid).toBe(false);

      // 2. Chặn lời giải thích giảng sai kiến thức rằng 'in here' là sai ngữ pháp
      const badFalseClaim = validateRawQuestionData(
        {
          displaySentence: 'Look at that room! The big kitchen is [__________].',
          targetWord: 'over there',
          distractors: ['at here', 'at there', 'in over there'],
          explanation:
            "Các phương án nhiễu 'in here', 'at there', và 'on here' đều sai ngữ pháp tiếng Anh khi kết hợp với giới từ chỉ vị trí và trạng từ.",
          grammarTopicId: 'en2_l_room_location'
        },
        'ioe_fill_blank',
        true
      );
      expect(badFalseClaim.valid).toBe(false);

      // 3. Câu chuẩn sạch cho en2_l_room_location -> PASS 100%
      const validLocation = validateRawQuestionData(
        {
          displaySentence: 'Look at that room! The big kitchen is [__________].',
          targetWord: 'over there',
          distractors: ['at here', 'at there', 'in over there'],
          explanation:
            "Câu có cụm 'Look at that room!' chỉ hướng ở xa nên dùng 'over there'. Các cụm 'at here', 'at there' và 'in over there' đều sai ngữ pháp vì không thêm giới từ at/in trước trạng từ chỉ nơi chốn này.",
          grammarTopicId: 'en2_l_room_location'
        },
        'ioe_fill_blank',
        true
      );
      expect(validLocation.valid).toBe(true);

      // 4. ensureFillBlankDistractors lọc bỏ 'in here' / 'in there' & bù nhiễu sai ngữ pháp 100%
      const cleanedLocationDists = ensureFillBlankDistractors(
        ['in here', 'in there', 'at there'],
        'over there',
        'en',
        [],
        'en_level_2',
        'Look at that room! The big kitchen is [__________].'
      );
      expect(cleanedLocationDists).toHaveLength(3);
      expect(cleanedLocationDists.map((d) => d.toLowerCase())).not.toContain('in here');
      expect(cleanedLocationDists.map((d) => d.toLowerCase())).not.toContain('in there');

      // 5. Chặn 'different to' tại en4_m_as_different_from & 'Will'/'Do' tại en3_h_shall_we
      const badDifferentTo = validateRawQuestionData(
        {
          displaySentence: 'Folk music is quite [__________] pop music.',
          targetWord: 'different from',
          distractors: ['different with', 'different to', 'same from'],
          explanation: "Ta dùng cấu trúc 'different from'.",
          grammarTopicId: 'en4_m_as_different_from'
        },
        'ioe_fill_blank',
        true
      );
      expect(badDifferentTo.valid).toBe(false);

      const badShallWe = validateRawQuestionData(
        {
          displaySentence: '[__________] we have a picnic in the park tomorrow?',
          targetWord: 'Shall',
          distractors: ['Will', 'Are', 'Is'],
          explanation: "Dùng 'Shall we + V' để đưa ra lời đề nghị.",
          grammarTopicId: 'en3_h_shall_we'
        },
        'ioe_fill_blank',
        true
      );
      expect(badShallWe.valid).toBe(false);

      // 6. Xác thực enSyllabusBasic (Ver 1.2) đã dọn sạch Prompt Poisoning ở cả 3 chuyên đề
      const roomTopic = EN_SYLLABUS_BASIC.en_level_2.low.topics.find(
        (t) => t.id === 'en2_l_room_location'
      );
      expect(roomTopic?.distractorRule).toContain('at here, at there');
      expect(roomTopic?.distractorRule).toContain("CẤM dùng 'in here'");

      const shallTopic = EN_SYLLABUS_BASIC.en_level_3.high.topics.find(
        (t) => t.id === 'en3_h_shall_we'
      );
      expect(shallTopic?.distractorRule).toContain('Are, Is, Have, Shall to');

      const diffTopic = EN_SYLLABUS_BASIC.en_level_4.middle.topics.find(
        (t) => t.id === 'en4_m_as_different_from'
      );
      expect(diffTopic?.distractorRule).toContain('different with, different of');
    });

    it("7.3. History Sanitizer (buildHistoryPrompt): bảo toàn dấu ', diệt rác aren/don, khử trùng 3 bản sao & kẹp trần 20 mục", () => {
      // 1. Mẫu lịch sử bẩn thực tế trích từ log.md (nhân 3 bản sao + chứa rác aren/don/over there/at)
      const dirtyHistory = [
        'at',
        'is',
        'over there',
        'in here',
        'aren',
        'don',
        "There aren't any pencils in my bag.",
        'arent any pencils in my bag',
        'arent',
        "Don't open the door during the class.",
        'dont open door during class',
        'open',
        "Look at Tom! That is Tom's new red book.",
        'look at tom is toms new red book',
        'toms',
        'My bedroom is over there.',
        'my bedroom is over there'
      ];

      const sanitized = buildHistoryPrompt(dirtyHistory);
      expect(sanitized).toContain("aren't");
      expect(sanitized).toContain("don't");
      expect(sanitized).toContain("tom's");
      // Kiểm tra token độc lập `aren` / `don` (không khớp nhầm tiền tố của `aren't` / `don't`)
      expect(sanitized).not.toMatch(/(?:^|[\s\[|])aren(?=$|[\s\]|.,!?])/i);
      expect(sanitized).not.toMatch(/(?:^|[\s\[|])don(?=$|[\s\]|.,!?])/i);

      // Tách danh sách mục trong cặp ngoặc [...] để kiểm tra chính xác khử trùng & lọc nhiễu
      const bracketMatch = sanitized.match(/\[([^\]]+)\]/);
      expect(bracketMatch).not.toBeNull();
      const entries = (bracketMatch?.[1] || '').split(' | ').map((s) => s.trim());

      // Từ 17 mục bẩn phải nén sạch còn đúng 4 câu duy nhất (không có bản sao & không có mảnh 'over there', 'open', 'toms')
      expect(entries).toHaveLength(4);
      expect(entries).not.toContain('over there');
      expect(entries).not.toContain('in here');
      expect(entries).not.toContain('open');
      expect(entries).not.toContain('toms');

      // 2. Kẹp trần tối đa 20 khái niệm gần nhất
      const manySentences = Array.from(
        { length: 35 },
        (_, idx) => `Student number ${idx + 1} visited museum yesterday.`
      );
      const capped = buildHistoryPrompt(manySentences);
      const cappedEntries = (capped.match(/\[([^\]]+)\]/)?.[1] || '')
        .split(' | ')
        .filter(Boolean);
      expect(cappedEntries).toHaveLength(20);
      expect(capped).toContain('35');
      expect(capped).not.toContain('number 1 ');

      // 3. Hỗ trợ sạch tiếng Trung: lọc hư từ 1 chữ & khử mảnh con bị lồng
      const zhHistory = buildHistoryPrompt([
        '的',
        '了',
        '学习汉语',
        '他每天去学校学习汉语。'
      ]);
      const zhEntries = (zhHistory.match(/\[([^\]]+)\]/)?.[1] || '')
        .split(' | ')
        .filter(Boolean);
      expect(zhEntries).toEqual(['他每天去学校学习汉语。']);
    });
  });
});