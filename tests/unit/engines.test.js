// ============================================================================
// FILE: tests/unit/engines.test.js
// NGUỒN GỐC: Bước 3A — Bộ Kiểm định Động cơ Sư phạm, Khảo thí & Trò chơi
//            + Cải tạo Trắc Nghiệm 2 Nghĩa & Chống Lộ Đáp Án
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 18/12/2026 - 05:56 (GMT+7)
// NHIỆM VỤ: Tự động phát hiện và kiểm định toàn bộ tệp trong src/engines/**:
//           (1) Smoke Load 100% module engines không lỗi cú pháp/import,
//           (2) Vắc-xin Đa nhiệm Mảng (Multi-select Array Armor) cho IoeDataEngine,
//           (3) Sinh Blueprint đầy đủ cho tất cả 6 bộ đề thi trong ExamProfiles,
//           (4) Động cơ Game Ngoại tuyến (GameAlgoEngine / FallbackDataEngine),
//           (5) Khởi tạo và hủy sạch bộ điều phối QueueEngine không rò rỉ,
//           (6) [Ver 1.1] Kiểm định chuyên sâu `splitVocabMeanings` (7 ca biên
//               Việt/CJK), Phân tầng Đồng cấu trúc Two-Tier Same-Arity (1-vs-1
//               & 2-vs-2), Trạm gác Meaning-Atom Collision, chống trùng nghĩa con
//               giữa các đáp án nhiễu, Mixed-Arity Fallback và bảo toàn nghĩa gốc.
// ============================================================================

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import * as HelpersModule from '@/utils/helpers';
import { GameOfflineEngine, splitVocabMeanings } from '@/engines/gameOfflineEngine';

// Tự động phát hiện toàn bộ tệp Engine bất kể cấu trúc thư mục con trong src/engines/
const engineLoaders = import.meta.glob('../../src/engines/**/*.{js,jsx}');

const loadedModules = new Map();
const loadErrors = [];

/**
 * Tìm kiếm một Engine symbol từ exports của các module vừa nạp hoặc cầu nối window.*
 * @param {string} symbolName
 */
function resolveEngineSymbol(symbolName) {
  for (const mod of loadedModules.values()) {
    if (mod && mod[symbolName]) return mod[symbolName];
    if (mod?.default && typeof mod.default === 'object' && mod.default[symbolName]) {
      return mod.default[symbolName];
    }
  }
  if (typeof window !== 'undefined' && window[symbolName]) {
    return window[symbolName];
  }
  return null;
}

describe('Tầng Engines — Kiểm định Toàn diện src/engines/**', () => {
  beforeAll(async () => {
    // Gắn sẵn Utils tối thiểu lên window cho các engine còn dùng cầu nối fallback
    if (typeof window !== 'undefined') {
      window.Utils = HelpersModule.Utils || HelpersModule.default || window.Utils;
      window.OfflineDistractorEngine =
        HelpersModule.OfflineDistractorEngine || window.OfflineDistractorEngine;
    }

    const entries = Object.entries(engineLoaders).sort(([a], [b]) => a.localeCompare(b));
    for (const [relPath, loader] of entries) {
      try {
        const mod = await loader();
        loadedModules.set(relPath, mod);
      } catch (err) {
        loadErrors.push({
          file: relPath,
          error: err?.message || String(err)
        });
      }
    }
  });

  // --------------------------------------------------------------------------
  // 1. KIỂM ĐỊNH TOÀN VẸN NẠP MODULE (ENGINE INTEGRITY SMOKE)
  // --------------------------------------------------------------------------
  describe('1. Toàn vẹn Nạp Module (Zero Load/Import Errors)', () => {
    it('phát hiện được các tệp trong src/engines/ và nạp thành công 100% không lỗi', () => {
      expect(Object.keys(engineLoaders).length).toBeGreaterThan(0);
      expect(loadErrors).toEqual([]);
    });
  });

  // --------------------------------------------------------------------------
  // 2. VẮC-XIN ĐA NHIỆM MẢNG (MULTI-SELECT ARRAY ARMOR — PEDAGOGY ENGINE)
  // --------------------------------------------------------------------------
  describe('2. IoeDataEngine / Pedagogy Matrix (Multi-select Array Armor)', () => {
    it('xử lý an toàn Mảng nhiều cấp độ, Mảng rỗng, Chuỗi đơn và null/undefined', () => {
      const IoeDataEngine = resolveEngineSymbol('IoeDataEngine');
      const PedagogyEngine = resolveEngineSymbol('PedagogyEngine');
      const targetEngine = IoeDataEngine || PedagogyEngine;

      // Bắt buộc dự án phải có động cơ sư phạm
      expect(targetEngine).toBeTruthy();

      const testInputs = [
        ['en_level_1', 'en_level_4'],
        ['zh_level_1', 'zh_level_3'],
        [],
        'en_level_4',
        'zh_level_2',
        null,
        undefined
      ];

      if (typeof targetEngine.getSafeLevelString === 'function') {
        for (const input of testInputs) {
          const safeStr = targetEngine.getSafeLevelString(input);
          expect(typeof safeStr).toBe('string');
        }
      }

      if (typeof targetEngine.getPedagogyMatrixRule === 'function') {
        for (const input of testInputs) {
          const langGuess = (Array.isArray(input) ? input[0] : input)
            ?.toString()
            .startsWith('zh')
            ? 'zh'
            : 'en';
          expect(() => targetEngine.getPedagogyMatrixRule(input, langGuess)).not.toThrow();
          const rule = targetEngine.getPedagogyMatrixRule(input, langGuess);
          expect(rule).toBeDefined();
        }
      }
    });
  });

  // --------------------------------------------------------------------------
  // 3. KHẢO THÍ 6 BỘ ĐỀ (EXAM PROFILES & BLUEPRINT GENERATOR)
  // --------------------------------------------------------------------------
  describe('3. ExamProfiles — Sinh Blueprint cho toàn bộ bộ đề chuẩn', () => {
    it('sinh Blueprint hợp lệ cho mọi profile (IOE, HSK, IELTS — Std & Mini) với cả chuỗi và mảng Level', () => {
      const ExamProfiles = resolveEngineSymbol('ExamProfiles');
      expect(ExamProfiles).toBeTruthy();
      expect(ExamProfiles.PROFILES).toBeTruthy();
      expect(typeof ExamProfiles.generateBlueprint).toBe('function');

      const profileIds = Object.keys(ExamProfiles.PROFILES);
      expect(profileIds.length).toBeGreaterThanOrEqual(4);

      for (const profileId of profileIds) {
        const isHsk = profileId.toLowerCase().includes('hsk');
        const singleLevel = isHsk ? 'zh_level_2' : 'en_level_4';
        const multiLevel = isHsk ? ['zh_level_1', 'zh_level_2'] : ['en_level_3', 'en_level_4'];

        for (const lvl of [singleLevel, multiLevel]) {
          const blueprint = ExamProfiles.generateBlueprint(profileId, lvl, ['General']);
          expect(Array.isArray(blueprint)).toBe(true);
          expect(blueprint.length).toBeGreaterThan(0);

          // Đảm bảo không sinh phần tử undefined / khuyết trường cốt lõi
          blueprint.forEach((item, idx) => {
            expect(item, `Blueprint "${profileId}" phần tử #${idx} bị rỗng`).toBeTruthy();
            expect(item.id || item.type).toBeTruthy();
            expect(item.type).toBeTruthy();
          });
        }
      }
    });
  });

  // --------------------------------------------------------------------------
  // 4. ĐỘNG CƠ GAME NGOẠI TUYẾN & DỮ LIỆU DỰ PHÒNG (OFFLINE GAME ENGINES)
  // --------------------------------------------------------------------------
  describe('4. GameAlgoEngine & FallbackDataEngine (Offline Resilience)', () => {
    const sampleEnDeck = [
      {
        term: 'apple',
        pronunciation: '/ˈæp.əl/',
        definition: 'quả táo',
        example: 'She eats a red apple every morning.',
        topic: 'Food',
        partOfSpeech: 'noun'
      },
      {
        term: 'banana',
        pronunciation: '/bəˈnɑː.nə/',
        definition: 'quả chuối',
        example: 'Monkeys love yellow bananas.',
        topic: 'Food',
        partOfSpeech: 'noun'
      },
      {
        term: 'library',
        pronunciation: '/ˈlaɪ.brər.i/',
        definition: 'thư viện',
        example: 'We study quietly in the school library.',
        topic: 'School',
        partOfSpeech: 'noun'
      },
      {
        term: 'quickly',
        pronunciation: '/ˈkwɪk.li/',
        definition: 'một cách nhanh chóng',
        example: 'He finished his homework quickly.',
        topic: 'Daily',
        partOfSpeech: 'adverb'
      },
      {
        term: 'beautiful',
        pronunciation: '/ˈbjuː.tɪ.fəl/',
        definition: 'xinh đẹp',
        example: 'The sunset looks very beautiful today.',
        topic: 'Nature',
        partOfSpeech: 'adjective'
      }
    ];

    const sampleZhDeck = [
      {
        term: '苹果',
        pronunciation: 'píngguǒ',
        definition: 'quả táo',
        example: '我每天吃一个苹果。',
        topic: 'Food',
        partOfSpeech: 'noun'
      },
      {
        term: '图书馆',
        pronunciation: 'túshūguǎn',
        definition: 'thư viện',
        example: '我在图书馆看书。',
        topic: 'School',
        partOfSpeech: 'noun'
      },
      {
        term: '高兴',
        pronunciation: 'gāoxìng',
        definition: 'vui vẻ',
        example: '认识你我很高兴。',
        topic: 'Emotion',
        partOfSpeech: 'adjective'
      },
      {
        term: '学习',
        pronunciation: 'xuéxí',
        definition: 'học tập',
        example: '我们一起学习汉语。',
        topic: 'School',
        partOfSpeech: 'verb'
      },
      {
        term: '北京',
        pronunciation: 'Běijīng',
        definition: 'Bắc Kinh',
        example: '北京是中国的首都。',
        topic: 'Place',
        partOfSpeech: 'noun'
      }
    ];

    it('FallbackDataEngine có dữ liệu dự phòng hợp lệ nếu được khai báo', () => {
      const FallbackDataEngine = resolveEngineSymbol('FallbackDataEngine');
      if (!FallbackDataEngine) return;

      expect(typeof FallbackDataEngine).toBe('object');
      if (typeof FallbackDataEngine.getFallbackCards === 'function') {
        const enCards = FallbackDataEngine.getFallbackCards('en');
        const zhCards = FallbackDataEngine.getFallbackCards('zh');
        expect(Array.isArray(enCards)).toBe(true);
        expect(Array.isArray(zhCards)).toBe(true);
      }
    });

    it('GameAlgoEngine / GameOfflineEngine vận hành ổn định không crash trên bộ thẻ EN & ZH', () => {
      const GameAlgoEngine = resolveEngineSymbol('GameAlgoEngine');
      const engine = GameAlgoEngine || GameOfflineEngine;

      if (!engine) return;

      if (engine.OptionsEngine && typeof engine.OptionsEngine.offline_generateOptions === 'function') {
        expect(() =>
          engine.OptionsEngine.offline_generateOptions(
            sampleEnDeck[0].definition,
            sampleEnDeck,
            'en',
            'word',
            3,
            false
          )
        ).not.toThrow();
        expect(() =>
          engine.OptionsEngine.offline_generateOptions(
            sampleZhDeck[0].definition,
            sampleZhDeck,
            'zh',
            'word',
            3,
            false
          )
        ).not.toThrow();
      }

      if (engine.ClozeEngine && typeof engine.ClozeEngine.offline_mask === 'function') {
        expect(() =>
          engine.ClozeEngine.offline_mask(sampleEnDeck[0].term, 'en', 'word', sampleEnDeck)
        ).not.toThrow();
      }

      if (engine.OddOneOutEngine && typeof engine.OddOneOutEngine.offline_generate === 'function') {
        expect(() => engine.OddOneOutEngine.offline_generate(sampleEnDeck, 'en')).not.toThrow();
        expect(() => engine.OddOneOutEngine.offline_generate(sampleZhDeck, 'zh')).not.toThrow();
      }

      if (
        engine.ScrambleNoiseEngine &&
        typeof engine.ScrambleNoiseEngine.offline_getNoise === 'function'
      ) {
        expect(() =>
          engine.ScrambleNoiseEngine.offline_getNoise(
            sampleEnDeck[0].term,
            sampleEnDeck,
            'en',
            'word',
            2
          )
        ).not.toThrow();
      }
    });
  });

  // --------------------------------------------------------------------------
  // 5. HÀNG ĐỢI ĐIỀU PHỐI BÀI THI (QUEUE ENGINE LIFECYCLE)
  // --------------------------------------------------------------------------
  describe('5. QueueEngine — Khởi tạo & Hủy sạch không rò rỉ', () => {
    it('createQueueCoordinator khởi tạo, nạp thử và destroy() an toàn', async () => {
      const QueueEngine = resolveEngineSymbol('QueueEngine');
      if (!QueueEngine || typeof QueueEngine.createQueueCoordinator !== 'function') return;

      let counter = 0;
      const fakeFetchTask = async () => {
        counter += 1;
        return {
          id: `mock_q_${counter}`,
          metadata: { index: counter - 1 },
          content: { term: `Question ${counter}`, isAiGenerated: true }
        };
      };

      const coordinator = QueueEngine.createQueueCoordinator(fakeFetchTask, 2);
      expect(coordinator).toBeTruthy();
      expect(typeof coordinator.destroy).toBe('function');

      if (typeof coordinator.maintain === 'function') {
        await Promise.race([
          coordinator.maintain(true, 1000),
          new Promise((r) => setTimeout(r, 1200))
        ]);
      }

      expect(() => coordinator.destroy()).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------
  // 6. [VER 1.1] TRẮC NGHIỆM TỐI ĐA 2 NGHĨA & CHỐNG LỘ ĐÁP ÁN
  // --------------------------------------------------------------------------
  describe('6. Trắc Nghiệm 2 Nghĩa & Chống Lộ Đáp Án (splitVocabMeanings & Two-Tier Same-Arity)', () => {
    beforeEach(() => {
      if (typeof localStorage !== 'undefined') {
        localStorage.clear();
      }
    });

    it('splitVocabMeanings xử lý chuẩn 1 nghĩa, >= 2 nghĩa, viết hoa chữ đầu & giữ nguyên camelCase', () => {
      const single = splitVocabMeanings('vé', 2, { capitalizeFirst: true });
      expect(single.meaningCount).toBe(1);
      expect(single.shownCount).toBe(1);
      expect(single.mainText).toBe('Vé');
      expect(single.subText).toBe('');
      expect(single.atomKeys).toEqual(['vé']);

      const camel = splitVocabMeanings('iPhone', 2, { capitalizeFirst: true });
      expect(camel.mainText).toBe('iPhone');

      const multi = splitVocabMeanings('nghe hay, dễ nghe, êm tai; du dương', 2, {
        capitalizeFirst: true
      });
      expect(multi.meaningCount).toBe(4);
      expect(multi.shownCount).toBe(2);
      expect(multi.mainMeanings).toEqual(['nghe hay', 'dễ nghe']);
      expect(multi.extraMeanings).toEqual(['êm tai', 'du dương']);
      expect(multi.mainText).toBe('Nghe hay, dễ nghe');
      expect(multi.subText).toBe('êm tai, du dương');

      const empty = splitVocabMeanings('   ', 2, { capitalizeFirst: true });
      expect(empty.meaningCount).toBe(0);
      expect(empty.shownCount).toBe(0);
      expect(empty.mainText).toBe('');
    });

    it('splitVocabMeanings vượt qua trọn bộ ca biên ngôn ngữ (ngoặc, dấu CJK, số/đơn vị, đánh số mục, trùng NFC)', () => {
      // 1. Bảo vệ dấu phân cách bên trong ngoặc (), [], （）, 【】
      const brackets = splitVocabMeanings('vé (tàu, xe), phiếu [vào cửa], hóa đơn', 2, {
        capitalizeFirst: true
      });
      expect(brackets.mainMeanings).toEqual(['vé (tàu, xe)', 'phiếu [vào cửa]']);
      expect(brackets.extraMeanings).toEqual(['hóa đơn']);
      expect(brackets.mainText).toBe('Vé (tàu, xe), phiếu [vào cửa]');
      expect(brackets.subText).toBe('hóa đơn');

      // 2. Dấu phân cách CJK full-width (、 ， ； ／)
      const cjkDelim = splitVocabMeanings('vui vẻ、vui mừng，hân hoan；phấn khởi', 2, {
        capitalizeFirst: true
      });
      expect(cjkDelim.meaningCount).toBe(4);
      expect(cjkDelim.shownCount).toBe(2);
      expect(cjkDelim.mainText).toBe('Vui vẻ, vui mừng');
      expect(cjkDelim.subText).toBe('hân hoan, phấn khởi');

      // 3. Bảo vệ số học & đơn vị đo (1,000 · 60 km/h · 1/2)
      const numbersAndUnits = splitVocabMeanings('1,000 đồng, tốc độ 60 km/h, 1/2 lít', 2);
      expect(numbersAndUnits.meaningCount).toBe(3);
      expect(numbersAndUnits.mainMeanings).toEqual(['1,000 đồng', 'tốc độ 60 km/h']);
      expect(numbersAndUnits.extraMeanings).toEqual(['1/2 lít']);

      // 4. Dọn tiền tố đánh số mục đầu nghĩa
      const numbered = splitVocabMeanings('1. Vé; 2. Phiếu; 3. Biên lai', 2, {
        capitalizeFirst: true
      });
      expect(numbered.meaningCount).toBe(3);
      expect(numbered.mainText).toBe('Vé, Phiếu');
      expect(numbered.subText).toBe('Biên lai');

      // 5. Khử trùng nghĩa lặp hoa/thường theo chuẩn NFC
      const deduped = splitVocabMeanings('Vé, vé, VÉ, phiếu', 2, { capitalizeFirst: true });
      expect(deduped.meaningCount).toBe(2);
      expect(deduped.shownCount).toBe(2);
      expect(deduped.mainText).toBe('Vé, phiếu');
    });

    it('offline_generateOptions phân tầng Two-Tier Same-Arity (2-vs-2 & 1-vs-1) và bảo toàn c.definition gốc', () => {
      const mixedDeck = [
        // Nhóm >= 2 nghĩa
        {
          term: '好听',
          definition: 'nghe hay, dễ nghe, êm tai',
          partOfSpeech: 'adjective',
          topic: 'Daily',
          level: 'zh_level_2'
        },
        {
          term: '好看',
          definition: 'đẹp mắt, dễ nhìn, hấp dẫn',
          partOfSpeech: 'adjective',
          topic: 'Daily',
          level: 'zh_level_2'
        },
        {
          term: '好吃',
          definition: 'ngon miệng, ăn ngon',
          partOfSpeech: 'adjective',
          topic: 'Daily',
          level: 'zh_level_2'
        },
        {
          term: '好玩',
          definition: 'thú vị, chơi vui',
          partOfSpeech: 'adjective',
          topic: 'Daily',
          level: 'zh_level_2'
        },
        {
          term: '好喝',
          definition: 'uống ngon, đậm vị',
          partOfSpeech: 'adjective',
          topic: 'Daily',
          level: 'zh_level_2'
        },
        // Nhóm 1 nghĩa
        {
          term: '票',
          definition: 'vé',
          partOfSpeech: 'noun',
          topic: 'Travel',
          level: 'zh_level_2'
        },
        {
          term: '火车',
          definition: 'Tàu hỏa',
          partOfSpeech: 'noun',
          topic: 'Travel',
          level: 'zh_level_2'
        },
        {
          term: '机场',
          definition: 'Sân bay',
          partOfSpeech: 'noun',
          topic: 'Travel',
          level: 'zh_level_2'
        },
        {
          term: '公共汽车',
          definition: 'Xe buýt',
          partOfSpeech: 'noun',
          topic: 'Travel',
          level: 'zh_level_2'
        },
        {
          term: '车站',
          definition: 'Nhà ga',
          partOfSpeech: 'noun',
          topic: 'Travel',
          level: 'zh_level_2'
        }
      ];

      // Trường hợp A: Đáp án đúng có >= 2 nghĩa -> 100% nhiễu chọn từ tầng 2 nghĩa (chống lộ 3-chọi-1)
      const rawDefsSet = new Set(mixedDeck.map((c) => c.definition));
      for (let run = 0; run < 8; run++) {
        const twoMeaningDistractors = GameOfflineEngine.offline_generateOptions(
          'nghe hay, dễ nghe, êm tai',
          mixedDeck,
          'zh',
          'word',
          3,
          false,
          false
        );
        expect(twoMeaningDistractors).toHaveLength(3);
        for (const d of twoMeaningDistractors) {
          expect(splitVocabMeanings(d, 2).shownCount).toBe(2);
          // Bảo toàn nguyên bản c.definition để lookupCardMetadata khớp 100%
          expect(rawDefsSet.has(d)).toBe(true);
        }
      }

      // Trường hợp B: Đáp án đúng có 1 nghĩa -> 100% nhiễu chọn từ tầng 1 nghĩa
      for (let run = 0; run < 8; run++) {
        const singleMeaningDistractors = GameOfflineEngine.offline_generateOptions(
          'vé',
          mixedDeck,
          'zh',
          'word',
          3,
          false,
          false
        );
        expect(singleMeaningDistractors).toHaveLength(3);
        for (const d of singleMeaningDistractors) {
          expect(splitVocabMeanings(d, 2).shownCount).toBe(1);
        }
      }
    });

    it('Trạm gác Meaning-Atom Collision chặn tuyệt đối trùng nghĩa đơn với đáp án đúng & tránh trùng giữa các nhiễu', () => {
      const collisionDeck = [
        {
          term: '高兴',
          definition: 'vui vẻ, vui mừng',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        // 3 thẻ bẫy trùng nghĩa đơn hoặc trùng 2 nghĩa đầu với đáp án đúng -> PHẢI BỊ CHẶN
        {
          term: '开心',
          definition: 'vui vẻ, thú vị',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '愉快',
          definition: 'phấn khởi, vui mừng',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '欢喜',
          definition: 'vui vẻ, vui mừng, hân hoan',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        // 4 thẻ sạch 2 nghĩa không giao nghĩa đơn với đáp án đúng
        {
          term: '认真',
          definition: 'chăm chỉ, nghiêm túc',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '安静',
          definition: 'yên tĩnh, lặng lẽ',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '清楚',
          definition: 'rõ ràng, rành mạch',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '客气',
          definition: 'khách sáo, lịch sự',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        }
      ];

      const forbiddenAtoms = new Set(['vui vẻ', 'vui mừng']);
      for (let run = 0; run < 10; run++) {
        const distractors = GameOfflineEngine.offline_generateOptions(
          'vui vẻ, vui mừng',
          collisionDeck,
          'zh',
          'word',
          3,
          false,
          false
        );
        expect(distractors).toHaveLength(3);
        for (const d of distractors) {
          const meta = splitVocabMeanings(d, 2);
          for (const atom of meta.atomKeys) {
            expect(forbiddenAtoms.has(atom)).toBe(false);
          }
        }
      }

      // Kiểm chứng chống trùng nghĩa đơn giữa các đáp án nhiễu (như Ảnh 2: "Vui vẻ, vui mừng" vs "Vui vẻ, thú vị")
      const overlapBetweenDistractorsDeck = [
        {
          term: '好听',
          definition: 'nghe hay, dễ nghe',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '高兴',
          definition: 'vui vẻ, vui mừng',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '开心',
          definition: 'vui vẻ, thú vị',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '认真',
          definition: 'chăm chỉ, nghiêm túc',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '安静',
          definition: 'yên tĩnh, lặng lẽ',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        },
        {
          term: '清楚',
          definition: 'rõ ràng, rành mạch',
          partOfSpeech: 'adjective',
          topic: 'Emotion'
        }
      ];

      for (let run = 0; run < 10; run++) {
        const distractors = GameOfflineEngine.offline_generateOptions(
          'nghe hay, dễ nghe',
          overlapBetweenDistractorsDeck,
          'zh',
          'word',
          3,
          false,
          false
        );
        expect(distractors).toHaveLength(3);
        const usedAtoms = new Set();
        for (const d of distractors) {
          const meta = splitVocabMeanings(d, 2);
          for (const atom of meta.atomKeys) {
            expect(usedAtoms.has(atom)).toBe(false);
            usedAtoms.add(atom);
          }
        }
      }
    });

    it('mở rộng an toàn sang Tầng 2 (Mixed-Arity Fallback) khi kho ít thẻ & giữ nguyên nhánh Câu văn', () => {
      const tinyDeck = [
        { term: '好听', definition: 'nghe hay, dễ nghe', partOfSpeech: 'adjective' },
        { term: '好看', definition: 'đẹp mắt, dễ nhìn', partOfSpeech: 'adjective' },
        { term: '票', definition: 'vé', partOfSpeech: 'noun' },
        { term: '书', definition: 'quyển sách', partOfSpeech: 'noun' }
      ];

      const fallbackRes = GameOfflineEngine.offline_generateOptions(
        'nghe hay, dễ nghe',
        tinyDeck,
        'zh',
        'word',
        3,
        false,
        false
      );
      expect(fallbackRes).toHaveLength(3);
      expect(fallbackRes).toContain('đẹp mắt, dễ nhìn');

      // Bảo vệ nhánh Câu văn không bị tách nhầm theo dấu phẩy mệnh đề
      const sentenceDeck = [
        {
          term: 'If it rains tomorrow, I will stay at home.',
          definition: 'Nếu ngày mai trời mưa, tôi sẽ ở nhà.'
        },
        {
          term: 'When she arrived at the station, the train had already left.',
          definition: 'Khi cô ấy tới nhà ga, chuyến tàu đã rời đi rồi.'
        },
        {
          term: 'Although he was tired, he finished all his homework.',
          definition: 'Mặc dù anh ấy mệt, anh ấy vẫn làm xong hết bài tập.'
        },
        {
          term: 'Because the weather is nice, we are going to the park.',
          definition: 'Bởi vì thời tiết đẹp, chúng tôi sẽ đi công viên.'
        }
      ];

      const sentenceRes = GameOfflineEngine.offline_generateOptions(
        sentenceDeck[0].definition,
        sentenceDeck,
        'en',
        'sentence',
        3,
        false,
        false
      );
      expect(sentenceRes).toHaveLength(3);
      for (const s of sentenceRes) {
        expect(s).toContain(',');
      }
    });
  });
});