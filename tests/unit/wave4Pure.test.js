// ============================================================================
// FILE TEST: tests/unit/wave4Pure.test.js
// NGUỒN GỐC: Tầng 3 Kiểm thử Tự động — Mốc Nghiệm Thu 2 (Sóng 4A + 4B)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 23:28 (GMT+7)
// NHIỆM VỤ: Kiểm định tự động 0ms / 0 Token cho cụm mô-đun Pure JS mới tách
//           trong Đợt 4A & Đợt 4B:
//           1. src/utils/aiRuntimeUtils.js (Tầng 2 Single Source of Truth)
//           2. src/features/games/common/gameHelpers.js (Phương án A + SSoT)
//           3. src/engines/exam/examChoiceShuffler.js (Trộn câu + TFNG + Chuỗi)
//           4. src/engines/exam/examLanguageGuard.js (Ngôn ngữ + Cloze + Token)
//           5. src/features/exam/renderers/examShellUtils.jsx (Đồng hồ + Dạng bài + Scramble)
//           6. src/hooks/exam/examSessionHelpers.js (API Key 4 tầng + Anti-Streak PA-A + Hút mỡ)
//           Cập nhật Ver 1.1: Đồng bộ 1:1 chữ ký & kỳ vọng cho 5 ca test
//           (selectUpToFourPreservingCorrect 2 tham số, normalizeLevelList fallback
//           an toàn EN/ZH, safeAddTotalTokens nhận { totalTokenCount }, thứ tự
//           UTF-16 của Scramble ZH và khoảng trắng đơn của normalizeGameTermKey).
// ============================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  hasPositionLockedOption as utilHasPositionLockedOption,
  toCanonicalHarvestLevelKey,
  readAiCoreConfig,
  runWithTimeout,
  sanitizeCardDeck
} from '../../src/utils/aiRuntimeUtils';
import {
  hasPositionLockedOption as gameHasPositionLockedOption,
  applyAntiStreak,
  normalizeGameTermKey
} from '../../src/features/games/common/gameHelpers';
import {
  getErrorMessage,
  normalizeCompare,
  escapeRegExp,
  shuffleChoicesByQuestionType,
  resolvePassageMcqCorrectIndex,
  selectUpToFourPreservingCorrect
} from '../../src/engines/exam/examChoiceShuffler';
import {
  resolveTargetLang,
  normalizeLevelList,
  normalizeTopicList,
  safeAddTotalTokens,
  applyClozeBlank
} from '../../src/engines/exam/examLanguageGuard';
import {
  stripPhoneticStars,
  normalizeNfcKey,
  formatExamClock,
  readSafeReviewDelay,
  resolveQuestionLang,
  resolveCanonicalQuestionType,
  buildScrambledTokens
} from '../../src/features/exam/renderers/examShellUtils.jsx';
import {
  ACTIVE_EXAM_KEY,
  readSafeStringStorage,
  normalizeSessionId,
  resolveExamApiKey,
  getConfiguredLoadingSeconds,
  getConfiguredMockDelaySeconds,
  createInitialExamState,
  applyExamOptionAntiStreak,
  trimQuestionContentForHistory,
  runPreloadRaceWithCountdown
} from '../../src/hooks/exam/examSessionHelpers';

describe('Sóng 4A + 4B — Bộ Kiểm định Pure JS (0ms · 0 Token)', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ==========================================================================
  // SUITE 1: TẦNG 2 SINGLE SOURCE OF TRUTH — src/utils/aiRuntimeUtils.js
  // ==========================================================================
  describe('1. src/utils/aiRuntimeUtils.js & Single Source of Truth', () => {
    it('chia sẻ đúng 1 tham chiếu duy nhất hasPositionLockedOption giữa Tầng 2 và Tầng 5', () => {
      expect(gameHasPositionLockedOption).toBe(utilHasPositionLockedOption);
    });

    it('nhận diện chính xác các đáp án khóa vị trí cuối (EN / VI / ZH) và không báo nhầm đáp án thường', () => {
      expect(
        utilHasPositionLockedOption([
          { text: 'Apple' },
          { text: 'Banana' },
          { text: 'Orange' },
          { text: 'All of the above' }
        ])
      ).toBe(true);

      expect(
        utilHasPositionLockedOption([
          'Phương án 1',
          'Phương án 2',
          'Phương án 3',
          'Tất cả các đáp án trên'
        ])
      ).toBe(true);

      expect(
        utilHasPositionLockedOption([
          { text: '苹果' },
          { text: '香蕉' },
          { text: '橙子' },
          { text: '以上都是' }
        ])
      ).toBe(true);

      expect(
        utilHasPositionLockedOption([
          { text: 'Cat' },
          { text: 'Dog' },
          { text: 'Bird' },
          { text: 'Fish' }
        ])
      ).toBe(false);

      expect(utilHasPositionLockedOption([])).toBe(false);
      expect(utilHasPositionLockedOption(/** @type {any} */ (null))).toBe(false);
    });

    it('chuẩn hóa khóa cấp độ thu hoạch toCanonicalHarvestLevelKey cho cả mảng và chuỗi', () => {
      expect(toCanonicalHarvestLevelKey(['en_level_4'], 'en')).toBe('en_level_4');
      expect(toCanonicalHarvestLevelKey(['zh_level_2', 'zh_level_3'], 'zh')).toBe(
        'zh_level_2'
      );
      expect(toCanonicalHarvestLevelKey('en_level_6', 'en')).toBe('en_level_6');
    });

    it('lọc sạch thẻ rác/rỗng với sanitizeCardDeck và đọc an toàn fc_ai_config', () => {
      const cleaned = sanitizeCardDeck([
        null,
        undefined,
        {},
        { term: '   ', definition: 'rỗng' },
        { term: 'Apple', definition: 'Quả táo' },
        { term: '学习', definition: 'Học tập' }
      ]);
      expect(cleaned).toHaveLength(2);
      expect(cleaned[0].term).toBe('Apple');
      expect(cleaned[1].term).toBe('学习');

      localStorage.setItem('fc_ai_config', '{broken-json');
      const cfg = readAiCoreConfig();
      expect(cfg).toBeTypeOf('object');
      expect(cfg).not.toBeNull();
    });

    it('runWithTimeout hoàn thành đúng khi tác vụ nhanh và cắt timeout rõ ràng khi treo', async () => {
      const fastVal = await runWithTimeout(Promise.resolve('OK_FAST'), 200, 'FAST');
      expect(fastVal).toBe('OK_FAST');

      const slowTask = new Promise((resolve) => {
        setTimeout(() => resolve('TOO_LATE'), 300);
      });
      await expect(runWithTimeout(slowTask, 25, 'HANG_TASK')).rejects.toThrow();
    });
  });

  // ==========================================================================
  // SUITE 2: BỘ TRỘN PHÒNG THI — src/engines/exam/examChoiceShuffler.js
  // ==========================================================================
  describe('2. src/engines/exam/examChoiceShuffler.js', () => {
    it('chuẩn hóa thông điệp lỗi, chuỗi so sánh và thoát ký tự RegExp an toàn', () => {
      expect(getErrorMessage(new Error('Network down'))).toBe('Network down');
      expect(getErrorMessage('Raw error')).toBe('Raw error');
      expect(getErrorMessage({ message: 'Obj error' })).toBe('Obj error');

      expect(normalizeCompare('  Hello   WORLD  ')).toBe('hello world');

      const tricky = 'a+b*(c)?[d].^$';
      const safeRe = new RegExp(escapeRegExp(tricky));
      expect(safeRe.test(tricky)).toBe(true);
    });

    it('miễn trừ tuyệt đối dạng TFNG và đáp án khóa vị trí cuối khi trộn', () => {
      const tfngQ = {
        term: 'The passage states that water boils at 50°C.',
        options: [
          { text: 'True', isCorrect: false },
          { text: 'False', isCorrect: true },
          { text: 'Not Given', isCorrect: false }
        ]
      };
      const tfngOut = shuffleChoicesByQuestionType(tfngQ, 'ielts_reading_tfng') || tfngQ;
      expect(tfngOut.options.map((o) => o.text)).toEqual([
        'True',
        'False',
        'Not Given'
      ]);

      const lockedQ = {
        term: 'Which of the following is a mammal?',
        options: [
          { text: 'Dog', isCorrect: false },
          { text: 'Cat', isCorrect: false },
          { text: 'Whale', isCorrect: false },
          { text: 'All of the above', isCorrect: true }
        ]
      };
      const lockedOut =
        shuffleChoicesByQuestionType(lockedQ, 'multiple_choice') || lockedQ;
      expect(lockedOut.options[3].text).toBe('All of the above');
      expect(lockedOut.options[3].isCorrect).toBe(true);
    });

    it('đồng bộ chuẩn xác correctIndex cho cả mảng options dạng chuỗi thuần lẫn dạng object', () => {
      const stringOptionsQ = {
        term: 'Choose the synonym of "happy"',
        options: ['Joyful', 'Angry', 'Tired', 'Cold'],
        correctIndex: 0
      };
      const outStr =
        shuffleChoicesByQuestionType(stringOptionsQ, 'multiple_choice') ||
        stringOptionsQ;
      expect(outStr.options).toHaveLength(4);
      expect(outStr.options[outStr.correctIndex]).toBe('Joyful');

      const objOptionsQ = {
        term: 'Choose the capital of France',
        options: [
          { text: 'Paris', isCorrect: true },
          { text: 'Berlin', isCorrect: false },
          { text: 'Madrid', isCorrect: false },
          { text: 'Rome', isCorrect: false }
        ]
      };
      const outObj =
        shuffleChoicesByQuestionType(objOptionsQ, 'multiple_choice') ||
        objOptionsQ;
      const correctItems = outObj.options.filter((o) => o.isCorrect === true);
      expect(correctItems).toHaveLength(1);
      expect(correctItems[0].text).toBe('Paris');
    });

    it('resolvePassageMcqCorrectIndex & selectUpToFourPreservingCorrect luôn bảo toàn đáp án đúng', () => {
      const opts = ['Solar energy', 'Wind power', 'Coal', 'Nuclear'];
      expect(resolvePassageMcqCorrectIndex(opts, 'B')).toBe(1);
      expect(resolvePassageMcqCorrectIndex(opts, 'Coal')).toBe(2);

      const sixOpts = [
        { text: 'Wrong 1', isCorrect: false },
        { text: 'Wrong 2', isCorrect: false },
        { text: 'Wrong 3', isCorrect: false },
        { text: 'Wrong 4', isCorrect: false },
        { text: 'Wrong 5', isCorrect: false },
        { text: 'Right Answer', isCorrect: true }
      ];
      // Truyền đúng chữ ký 2 tham số: (normalizedOptions, correctIdx)
      const picked = selectUpToFourPreservingCorrect(sixOpts, 5);
      expect(picked).toHaveLength(4);
      expect(picked.some((o) => o.text === 'Right Answer' && o.isCorrect)).toBe(
        true
      );
    });
  });

  // ==========================================================================
  // SUITE 3: KIỂM ĐỊNH NGÔN NGỮ & CLOZE — src/engines/exam/examLanguageGuard.js
  // ==========================================================================
  describe('3. src/engines/exam/examLanguageGuard.js', () => {
    it('phân giải đúng ngôn ngữ mục tiêu EN/ZH và chuẩn hóa danh sách Level/Topic (Multi-select Array Armor)', () => {
      expect(resolveTargetLang({ track: 'hsk' })).toBe('zh');
      expect(resolveTargetLang({ track: 'ioe' })).toBe('en');
      expect(resolveTargetLang({ level: ['zh_level_3'] })).toBe('zh');
      expect(resolveTargetLang({ lang: 'en' })).toBe('en');

      expect(normalizeLevelList('en_level_4', 'en')).toEqual(['en_level_4']);
      expect(normalizeLevelList(['en_level_1', 'en_level_2'], 'en')).toEqual([
        'en_level_1',
        'en_level_2'
      ]);
      // Khi rỗng/null, Multi-select Array Armor tự rơi về cấp độ mặc định an toàn theo ngôn ngữ
      expect(normalizeLevelList(null, 'en')).toEqual(['en_level_4']);
      expect(normalizeLevelList(null, 'zh')).toEqual(['zh_level_4']);

      expect(normalizeTopicList('Education')).toEqual(['Education']);
      expect(normalizeTopicList(['Travel', 'Health'])).toEqual([
        'Travel',
        'Health'
      ]);
    });

    it('đục lỗ chính xác từ mục tiêu với applyClozeBlank và cộng dồn an toàn fc_total_tokens', () => {
      const cloze = applyClozeBlank('She is a brilliant scientist.', 'brilliant');
      expect(cloze).toContain('___');
      expect(cloze.toLowerCase()).not.toContain('brilliant');

      // Chữ ký gốc nhận object usageMetadata có trường totalTokenCount
      safeAddTotalTokens({ totalTokenCount: 120 });
      safeAddTotalTokens({ totalTokenCount: 80 });
      safeAddTotalTokens({ totalTokenCount: -50 });
      safeAddTotalTokens({ totalTokenCount: Number.NaN });
      safeAddTotalTokens(null);
      expect(Number(localStorage.getItem('fc_total_tokens'))).toBe(200);
    });
  });

  // ==========================================================================
  // SUITE 4: TIỆN ÍCH PHÒNG THI — src/features/exam/renderers/examShellUtils.jsx
  // ==========================================================================
  describe('4. src/features/exam/renderers/examShellUtils.jsx', () => {
    it('định dạng đồng hồ MM:SS, làm sạch dấu * Vua Ngữ Âm và chuẩn hóa khóa NFC', () => {
      expect(formatExamClock(125)).toBe('02:05');
      expect(formatExamClock(0)).toBe('00:00');
      expect(formatExamClock(-15)).toBe('00:00');
      expect(formatExamClock('not-a-number')).toBe('00:00');

      expect(stripPhoneticStars('c*a*t')).toBe('cat');
      expect(normalizeNfcKey('  Tiê\u0301ng   Việt  ')).toBe(
        normalizeNfcKey('tiếng việt')
      );
    });

    it('đọc và kẹp an toàn độ trễ xem giải thích readSafeReviewDelay trong [1..5]', () => {
      expect(readSafeReviewDelay()).toBe(3);

      localStorage.setItem('fc_mock_delay', '4');
      expect(readSafeReviewDelay()).toBe(4);

      localStorage.setItem('fc_mock_delay', '"10"');
      expect(readSafeReviewDelay()).toBe(5);

      localStorage.setItem('fc_mock_delay', '0');
      expect(readSafeReviewDelay()).toBe(1);
    });

    it('phân giải chuẩn ngôn ngữ câu hỏi & 10 dạng bài khảo thí (phân biệt ioe_match MCQ vs Match 2 cột)', () => {
      expect(resolveQuestionLang({ track: 'hsk' }, 'en')).toBe('zh');
      expect(resolveQuestionLang({ track: 'ielts' }, 'zh')).toBe('en');
      expect(resolveQuestionLang({}, 'zh')).toBe('zh');

      expect(
        resolveCanonicalQuestionType(
          { type: 'multiple_choice' },
          { passage: 'Long academic passage...' },
          {}
        )
      ).toBe('reading');

      expect(
        resolveCanonicalQuestionType({ type: 'ioe_match' }, { options: [] }, {})
      ).toBe('quiz');

      expect(
        resolveCanonicalQuestionType(
          { type: 'ioe_match' },
          { pairs: [{ id: '1', term: 'a', definition: 'b' }] },
          {}
        )
      ).toBe('match');

      expect(
        resolveCanonicalQuestionType({ type: 'ioe_pronunciation' }, {}, {})
      ).toBe('pronunciation');
    });

    it('tách và xáo trộn token Ghép câu (Scramble) cho cả Tiếng Anh lẫn Tiếng Trung (lọc dấu câu CJK)', () => {
      const enTokens = buildScrambledTokens(
        { term: 'I love learning languages' },
        'en'
      );
      expect(enTokens).toHaveLength(4);
      expect(enTokens.map((t) => t.text).sort()).toEqual([
        'I',
        'languages',
        'learning',
        'love'
      ]);
      expect(enTokens.map((t) => t.text).join(' ')).not.toBe(
        'I love learning languages'
      );

      const zhTokens = buildScrambledTokens({ term: '我喜欢学汉语。' }, 'zh');
      expect(zhTokens.map((t) => t.text).sort()).toEqual(
        ['我', '喜', '欢', '学', '汉', '语'].sort()
      );
      expect(zhTokens.some((t) => t.text === '。')).toBe(false);
    });
  });

  // ==========================================================================
  // SUITE 5: NGHIỆP VỤ PHIÊN THI & PHƯƠNG ÁN A — examSessionHelpers.js & gameHelpers.js
  // ==========================================================================
  describe('5. src/hooks/exam/examSessionHelpers.js & gameHelpers.js (Phương án A)', () => {
    it('chuẩn hóa sessionId, đọc chuỗi storage đa định dạng và tạo ExamSessionState mặc định đủ trường', () => {
      expect(ACTIVE_EXAM_KEY).toBeTruthy();
      expect(normalizeSessionId('"exam_ioe_123"')).toBe('exam_ioe_123');
      expect(normalizeSessionId('  exam_hsk_456  ')).toBe('exam_hsk_456');
      expect(normalizeSessionId(null)).toBe('');

      localStorage.setItem('k_raw', 'plain_value');
      localStorage.setItem('k_json', '"quoted_value"');
      localStorage.setItem('k_obj', '{"a":1}');
      expect(readSafeStringStorage('k_raw')).toBe('plain_value');
      expect(readSafeStringStorage('k_json')).toBe('quoted_value');
      expect(readSafeStringStorage('k_obj')).toBe('');

      const init = createInitialExamState();
      expect(init.status).toBe('idle');
      expect(init.sessionId).toBeNull();
      expect(Array.isArray(init.blueprint)).toBe(true);
      expect(Array.isArray(init.answers)).toBe(true);
      expect(init.timeRemaining).toBe(0);
    });

    it('quét API Key theo đúng thứ tự ưu tiên 4 tầng (State -> fc_gemini_api_key -> fc_apikey -> fc_paid_apikey -> fc_apikey_pool)', () => {
      expect(resolveExamApiKey('AIza_FROM_STATE')).toBe('AIza_FROM_STATE');

      localStorage.setItem(
        'fc_apikey_pool',
        JSON.stringify([{ key: 'AQ_POOL_KEY' }])
      );
      expect(resolveExamApiKey('')).toBe('AQ_POOL_KEY');

      localStorage.setItem('fc_paid_apikey', 'AIza_PAID_KEY');
      expect(resolveExamApiKey('')).toBe('AIza_PAID_KEY');

      localStorage.setItem('fc_apikey', 'AIza_LEGACY_KEY');
      expect(resolveExamApiKey('')).toBe('AIza_LEGACY_KEY');

      localStorage.setItem('fc_gemini_api_key', '"AIza_PRIMARY_KEY"');
      expect(resolveExamApiKey('')).toBe('AIza_PRIMARY_KEY');
    });

    it('đọc chuẩn cấu hình loadingTime & fc_mock_delay (raw string, JSON number, JSON string, số 0)', () => {
      expect(getConfiguredLoadingSeconds()).toBe(22);
      expect(getConfiguredMockDelaySeconds()).toBe(3);

      localStorage.setItem('fc_ai_config', JSON.stringify({ loadingTime: 15 }));
      expect(getConfiguredLoadingSeconds()).toBe(15);

      localStorage.setItem('fc_mock_delay', '0');
      expect(getConfiguredMockDelaySeconds()).toBe(0);

      localStorage.setItem('fc_mock_delay', '"4"');
      expect(getConfiguredMockDelaySeconds()).toBe(4);
    });

    it('applyExamOptionAntiStreak (Phương án A): bất biến, cấm tuyệt đối X-X-X, kẹp cửa sổ W=8, miễn TFNG & đáp án khóa cuối', () => {
      // 1. Miễn trừ TFNG
      const tfngTracker = { current: [1, 1] };
      const tfngQuestion = {
        metadata: { type: 'ielts_reading_tfng' },
        content: {
          options: [
            { text: 'True', isCorrect: false },
            { text: 'False', isCorrect: true },
            { text: 'Not Given', isCorrect: false }
          ]
        }
      };
      const tfngOut = applyExamOptionAntiStreak(tfngQuestion, tfngTracker);
      expect(tfngOut).toBe(tfngQuestion);

      // 2. Miễn trừ đáp án khóa vị trí cuối
      const lockedTracker = { current: [3, 3] };
      const lockedQuestion = {
        metadata: { type: 'multiple_choice' },
        content: {
          options: [
            { text: 'Red', isCorrect: false },
            { text: 'Blue', isCorrect: false },
            { text: 'Green', isCorrect: false },
            { text: 'All of the above', isCorrect: true }
          ]
        }
      };
      const lockedOut = applyExamOptionAntiStreak(lockedQuestion, lockedTracker);
      expect(lockedOut.content.options[3].text).toBe('All of the above');
      expect(lockedTracker.current[0]).toBe(3);

      // 3. Cấm tuyệt đối X-X-X, bảo toàn bất biến & đồng bộ correctIndex
      const baseOptions = [
        { text: 'Answer A', isCorrect: true },
        { text: 'Answer B', isCorrect: false },
        { text: 'Answer C', isCorrect: false },
        { text: 'Answer D', isCorrect: false }
      ];
      for (let run = 0; run < 40; run++) {
        const tracker = { current: [0, 0] };
        const question = {
          metadata: { type: 'multiple_choice' },
          content: {
            options: baseOptions,
            correctIndex: 0
          }
        };
        const out = applyExamOptionAntiStreak(question, tracker);
        const newIdx = out.content.options.findIndex((o) => o.isCorrect === true);
        expect(newIdx).not.toBe(0);
        expect(out.content.correctIndex).toBe(newIdx);
        // Không đột biến mảng gốc
        expect(baseOptions[0].isCorrect).toBe(true);
      }

      // 4. Kẹp cửa sổ trượt W = 8 sau 15 lượt liên tiếp
      const windowTracker = { current: [] };
      for (let step = 0; step < 15; step++) {
        applyExamOptionAntiStreak(
          {
            metadata: { type: 'multiple_choice' },
            content: {
              options: [
                { text: 'A', isCorrect: true },
                { text: 'B', isCorrect: false },
                { text: 'C', isCorrect: false },
                { text: 'D', isCorrect: false }
              ]
            }
          },
          windowTracker
        );
      }
      expect(windowTracker.current.length).toBeLessThanOrEqual(8);
    });

    it('gameHelpers.applyAntiStreak tôn trọng recordOnly (bảo vệ clickedWrongIndices khi Resume) và normalizeGameTermKey chuẩn NFC', () => {
      const tracker = { current: [0, 0] };
      const resumeQ = {
        term: 'Book',
        options: [
          { text: 'Sách', isCorrect: true },
          { text: 'Bút', isCorrect: false },
          { text: 'Bàn', isCorrect: false },
          { text: 'Ghế', isCorrect: false }
        ]
      };
      const out = applyAntiStreak(resumeQ, tracker, { recordOnly: true });
      // Không được xáo trộn lại thứ tự khi đang Resume
      expect(out.options[0].text).toBe('Sách');
      expect(out.options[0].isCorrect).toBe(true);
      expect(tracker.current[0]).toBe(0);

      expect(normalizeGameTermKey('  Ho\u0323c tâ\u0323p ')).toBe(
        normalizeGameTermKey('học tập')
      );
    });

    it('trimQuestionContentForHistory ("Hút mỡ State") rút gọn câu đúng không lời giải và giữ nguyên câu sai / có passage', () => {
      const simpleCorrect = trimQuestionContentForHistory(
        {
          term: 'Apple',
          options: [
            { text: 'Quả táo', isCorrect: true },
            { text: 'Quả cam', isCorrect: false }
          ]
        },
        true
      );
      expect(simpleCorrect._isLightweight).toBe(true);
      expect(simpleCorrect.term).toBe('Apple');
      expect(simpleCorrect.definition).toBe('Quả táo');

      const wrongPayload = {
        term: 'Orange',
        options: [{ text: 'Quả cam', isCorrect: true }]
      };
      expect(trimQuestionContentForHistory(wrongPayload, false)).toBe(
        wrongPayload
      );

      const withExplanation = {
        term: 'She goes to school.',
        explanation: 'Thì hiện tại đơn chia ngôi thứ ba số ít.'
      };
      expect(trimQuestionContentForHistory(withExplanation, true)).toBe(
        withExplanation
      );
    });

    it('runPreloadRaceWithCountdown kết thúc ngay khi coordinator.maintain xong sớm và dọn sạch timer', async () => {
      const ticks = [];
      const coordinator = {
        maintain: vi.fn(() => Promise.resolve('READY'))
      };

      await runPreloadRaceWithCountdown({
        coordinator,
        loadingSeconds: 5,
        isActiveFn: () => true,
        onCountdownTick: (sec) => ticks.push(sec)
      });

      expect(coordinator.maintain).toHaveBeenCalledWith(true, 5000);
      expect(ticks[0]).toBe(5);
    });
  });
});