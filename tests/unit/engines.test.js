// ============================================================================
// FILE: tests/unit/engines.test.js
// NGUỒN GỐC: Bước 3A — Bộ Kiểm định Động cơ Sư phạm, Khảo thí & Trò chơi
// PHIÊN BẢN: Ver 1.4
// NGÀY GIỜ NÂNG CẤP: 20/12/2026 - 22:12 (GMT+7)
// NHIỆM VỤ: Tự động phát hiện và kiểm định toàn bộ tệp trong src/engines/**
//           (bao gồm trọn cụm 6 mô-đun trong src/engines/offline/, 3 mô-đun
//           trong src/engines/ai/ và 3 mô-đun trong src/engines/factory/):
//           (1) Smoke Load 100% module engines không lỗi cú pháp/import,
//           (2) Vắc-xin Đa nhiệm Mảng (Multi-select Array Armor) cho IoeDataEngine,
//           (3) Sinh Blueprint đầy đủ cho tất cả bộ đề chuẩn trong ExamProfiles,
//           (4) Động cơ Game Ngoại tuyến (GameAlgoEngine / FallbackDataEngine),
//           (5) Khởi tạo và hủy sạch bộ điều phối QueueEngine không rò rỉ
//               (gọi `_disarmZombieKiller()` giải phóng phong ấn & timer 1.5s),
//           (6) Tách nghĩa Từ Vựng tối đa 2 nghĩa (`splitVocabMeanings` 7 ca biên),
//               Two-Tier Same-Arity (`1-vs-1` & `2-vs-2`), Meaning-Atom Gatekeeper,
//               bảo vệ Câu Văn và bảo toàn đủ 9 exports Facade `Ver 2.0`,
//           (7) Kiến trúc `Deck-First Fallback` (hóa giải bẫy `needed + 4`),
//               cứu hộ RAM Mirror 0ms cho Sổ tay nhỏ + Chốt 2.1 + chống Homograph,
//               `resolveEnrichedAnchorCard` / `inferDeckLevelSet` bất biến,
//               `OddOneOut` Deck-First và `Dual-Signature O(9)` Pure Read-Only,
//           (8) Kiểm định Chiến dịch Trắc Nghiệm AI & Giải phẫu `ai/*` + `factory/*`:
//               - Toàn vẹn nạp module & hợp đồng Facade `GameAiEngine Ver 2.0`
//                 và `AiFactoryEngine Ver 2.0` (đủ 6 named/default exports),
//               - Tường lửa ngôn ngữ 2 chiều EN/ZH/VI, nhận diện 4 tầng,
//                 bảo toàn Tiếng Việt có dấu sắc/huyền & không dấu, chặn Pinyin
//                 độc quyền (thanh 1/3/ü) + Pinyin ghép dính thanh 2/4,
//               - Khóa `Same-Arity`, chống đồng nghĩa 2 chiều, cân bằng câu văn
//                 ±25% và kích hoạt `hardMode` trên Prompt + JSON Schema AI Thuần,
//               - Xác minh vá trọn bẫy `args[8]` (`hardMode`) trên named export
//                 `forgeContext` và truyền thông xuống `_executeForgeCall`.
// ============================================================================

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import * as HelpersModule from '@/utils/helpers';
import {
  setMasterDataCache,
  hasMasterDataCache,
  clearMasterDataCache
} from '@/utils/helpers';
import GameAlgoDefault, {
  splitVocabMeanings,
  GameOfflineEngine,
  GameAlgoEngine,
  OptionsEngine,
  DistortionEngine,
  ClozeEngine,
  ScrambleNoiseEngine,
  OddOneOutEngine
} from '@/engines/gameOfflineEngine';
import {
  getMasterPool,
  partitionCardPools,
  resolveEnrichedAnchorCard,
  inferDeckLevelSet
} from '@/engines/offline/offlineMasterPool';
import GameAiDefault, { GameAiEngine } from '@/engines/gameAiEngine';
import {
  resolveForeignLang,
  normalizeLevelKey,
  normalizeTopic,
  hasChineseLeak,
  hasEnglishLanguageLeak,
  hasVietnameseMeaningLeak,
  countForeignUnits,
  detectEnglishCasingStyle,
  extractEndingPunctuation
} from '@/engines/ai/aiLanguageGuard';
import AiFactoryDefault, {
  AiFactoryEngine,
  batchEnrich,
  getHistoryPrompt,
  forgeBaseCard,
  forgeMatrix,
  forgeContext
} from '@/engines/aiFactory';
import {
  normalizeForgeLang,
  resolvePosThreshold,
  buildSafeFactoryImage
} from '@/engines/factory/aiFactoryUtils';
import { buildForgeSystemPrompt } from '@/engines/factory/aiFactoryPrompts';
import { getForgeMasterSchema } from '@/engines/factory/aiFactorySchemas';

// Tự động phát hiện toàn bộ tệp Engine bất kể cấu trúc thư mục con trong src/engines/
const engineLoaders = import.meta.glob('../../src/engines/**/*.{js,jsx}');
const loadedModules = new Map();
const loadErrors = [];

/**
 * Tìm kiếm một Engine symbol từ exports của các module vừa nạp hoặc cầu nối window.*
 *
 * @param {string} symbolName
 * @returns {any}
 */
function resolveEngineSymbol(symbolName) {
  for (const mod of loadedModules.values()) {
    if (mod && mod[symbolName]) return mod[symbolName];
    if (mod?.default && typeof mod.default === 'object' && mod.default[symbolName]) {
      return mod.default[symbolName];
    }
  }
  if (typeof window !== 'undefined' && /** @type {any} */ (window)[symbolName]) {
    return /** @type {any} */ (window)[symbolName];
  }
  return null;
}

describe('Tầng Engines — Kiểm định Toàn diện src/engines/**', () => {
  beforeAll(async () => {
    // Gắn sẵn Utils tối thiểu lên window cho các engine còn dùng cầu nối fallback
    if (typeof window !== 'undefined') {
      const win = /** @type {any} */ (window);
      win.Utils = HelpersModule.Utils || HelpersModule.default || win.Utils;
      win.OfflineDistractorEngine =
        /** @type {any} */ (HelpersModule).OfflineDistractorEngine || win.OfflineDistractorEngine;
    }

    const entries = Object.entries(engineLoaders).sort(([a], [b]) => a.localeCompare(b));
    for (const [relPath, loader] of entries) {
      try {
        const mod = await loader();
        loadedModules.set(relPath, mod);
      } catch (err) {
        loadErrors.push({
          file: relPath,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  });

  // --------------------------------------------------------------------------
  // 1. KIỂM ĐỊNH TOÀN VẸN NẠP MODULE (ENGINE INTEGRITY SMOKE)
  // --------------------------------------------------------------------------
  describe('1. Toàn vẹn Nạp Module (Zero Load/Import Errors)', () => {
    it('phát hiện được toàn bộ tệp trong src/engines/** (kể cả offline/, ai/, factory/) và nạp 100% không lỗi', () => {
      const discoveredPaths = Object.keys(engineLoaders);
      expect(discoveredPaths.length).toBeGreaterThan(0);
      expect(discoveredPaths.some((p) => p.includes('/offline/offlineMasterPool.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/offline/offlineOptionsEngine.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/ai/aiLanguageGuard.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/ai/aiQuizOptionsEngine.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/ai/aiWordGamesEngine.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/factory/aiFactoryUtils.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/factory/aiFactoryPrompts.js'))).toBe(true);
      expect(discoveredPaths.some((p) => p.includes('/factory/aiFactorySchemas.js'))).toBe(true);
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
      expect(() =>
        OptionsEngine.offline_generateOptions('quả táo', sampleEnDeck, 'en', 'word', 3, false)
      ).not.toThrow();
      expect(() =>
        OptionsEngine.offline_generateOptions('quả táo', sampleZhDeck, 'zh', 'word', 3, false)
      ).not.toThrow();
      expect(() =>
        ClozeEngine.offline_mask('We study quietly in the school library.', 'en', 'sentence', sampleEnDeck)
      ).not.toThrow();
      expect(() => OddOneOutEngine.offline_generate(sampleEnDeck, 'en')).not.toThrow();
      expect(() => OddOneOutEngine.offline_generate(sampleZhDeck, 'zh')).not.toThrow();
      expect(() =>
        ScrambleNoiseEngine.offline_getNoise('library', sampleEnDeck, 'en', 'word', 2)
      ).not.toThrow();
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
      try {
        expect(coordinator).toBeTruthy();
        expect(typeof coordinator.destroy).toBe('function');

        if (typeof coordinator.maintain === 'function') {
          await Promise.race([
            coordinator.maintain(true, 1000),
            new Promise((r) => setTimeout(r, 1200))
          ]);
        }

        expect(() => coordinator.destroy()).not.toThrow();
      } finally {
        // Giải phóng ngay phong ấn Zombie Killer (1.5s) để không rò rỉ sang các Suite kế tiếp
        if (typeof QueueEngine._disarmZombieKiller === 'function') {
          QueueEngine._disarmZombieKiller();
        }
      }
    });
  });

  // --------------------------------------------------------------------------
  // 6. TÁCH NGHĨA TỐI ĐA 2 NGHĨA (7 CA BIÊN) & CHỐNG LỘ ĐÁP ÁN TRẮC NGHIỆM
  // --------------------------------------------------------------------------
  describe('6. splitVocabMeanings (7 Ca Biên) & OptionsEngine Two-Tier Same-Arity', () => {
    beforeEach(() => {
      clearMasterDataCache();
      if (typeof localStorage !== 'undefined') localStorage.clear();
    });

    afterEach(() => {
      clearMasterDataCache();
      if (typeof localStorage !== 'undefined') localStorage.clear();
    });

    it('6.1 xử lý chuẩn xác trọn bộ 7 ca biên ngôn ngữ Việt/CJK trong splitVocabMeanings', () => {
      // Ca 1: Bảo vệ dấu phân cách bên trong ngoặc (), [], （）, 【】
      const bracketRes = splitVocabMeanings('Vé (tàu, xe), phiếu [giấy, điện tử], chứng từ', 2);
      expect(bracketRes.meanings).toEqual(['Vé (tàu, xe)', 'phiếu [giấy, điện tử]', 'chứng từ']);
      expect(bracketRes.shownCount).toBe(2);
      expect(bracketRes.mainText).toBe('Vé (tàu, xe), phiếu [giấy, điện tử]');
      expect(bracketRes.subText).toBe('chứng từ');

      // Ca 2: Hỗ trợ đầy đủ dấu phân cách CJK full-width (、 ， ； ／)
      const cjkRes = splitVocabMeanings('Vui vẻ、vui mừng，hạnh phúc；phấn khởi', 2);
      expect(cjkRes.meaningCount).toBe(4);
      expect(cjkRes.shownCount).toBe(2);
      expect(cjkRes.mainText).toBe('Vui vẻ, vui mừng');
      expect(cjkRes.subText).toBe('hạnh phúc, phấn khởi');

      // Ca 3: Bảo vệ số học (1,000), phân số (1/2) và đơn vị đo (km/h)
      const numUnitRes = splitVocabMeanings('1,000 đồng, 1/2 lít, tốc độ 60 km/h', 2);
      expect(numUnitRes.meanings).toEqual(['1,000 đồng', '1/2 lít', 'tốc độ 60 km/h']);
      expect(numUnitRes.mainText).toBe('1,000 đồng, 1/2 lít');
      expect(numUnitRes.subText).toBe('tốc độ 60 km/h');

      // Ca 4: Dọn tiền tố đánh số mục ("1.", "2)", "•")
      const numberedRes = splitVocabMeanings('1. Vé; 2) Phiếu; • Hóa đơn', 2);
      expect(numberedRes.meanings).toEqual(['Vé', 'Phiếu', 'Hóa đơn']);
      expect(numberedRes.mainText).toBe('Vé, Phiếu');

      // Ca 5: Khử trùng nghĩa con theo chuẩn Unicode NFC + lowercase
      const dupRes = splitVocabMeanings('Vé, vé, VÉ, phiếu', 2);
      expect(dupRes.meaningCount).toBe(2);
      expect(dupRes.mainMeanings).toEqual(['Vé', 'phiếu']);

      // Ca 6 & 7: Viết hoa chữ đầu hiển thị & bảo toàn camelCase ("iPhone")
      const capRes = splitVocabMeanings('vé', 2, { capitalizeFirst: true });
      expect(capRes.shownCount).toBe(1);
      expect(capRes.mainText).toBe('Vé');
      expect(capRes.subText).toBe('');

      const camelRes = splitVocabMeanings('iPhone, điện thoại', 2, { capitalizeFirst: true });
      expect(camelRes.mainText).toBe('iPhone, điện thoại');
    });

    it('6.2 phân tầng Two-Tier Same-Arity (1-vs-1 & 2-vs-2) và giữ nguyên c.definition gốc', () => {
      const mixedDeck = [
        // 4 thẻ 1 nghĩa
        { term: '票', definition: 'vé', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '火车', definition: 'Tàu hỏa', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '机场', definition: 'Sân bay', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '公共汽车', definition: 'Xe buýt', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        // 4 thẻ >= 2 nghĩa (có thẻ 3 nghĩa để xác minh giữ nguyên bản definition gốc)
        { term: '好听', definition: 'Nghe hay, dễ nghe, êm tai', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '高兴', definition: 'Vui vẻ, phấn khởi, hân hoan', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '不对', definition: 'Không đúng, sai rồi', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '漂亮', definition: 'Xinh đẹp, đẹp đẽ', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' }
      ];

      // Hỏi từ 2+ nghĩa -> 3 nhiễu phải đều có >= 2 nghĩa và giữ nguyên chuỗi definition gốc
      const twoMeaningOpts = OptionsEngine.offline_generateOptions(
        'Nghe hay, dễ nghe, êm tai',
        mixedDeck,
        'zh',
        'word',
        3,
        false
      );
      expect(twoMeaningOpts).toHaveLength(3);
      twoMeaningOpts.forEach((opt) => {
        expect(splitVocabMeanings(opt, 2).shownCount).toBe(2);
      });
      // Bảo toàn nguyên vẹn chuỗi gốc 3 nghĩa để lookupCardMetadata khớp 100%
      expect(twoMeaningOpts).toContain('Vui vẻ, phấn khởi, hân hoan');

      // Hỏi từ 1 nghĩa -> 3 nhiễu phải đều là thẻ 1 nghĩa (không lẫn thẻ 2 nghĩa)
      const oneMeaningOpts = OptionsEngine.offline_generateOptions(
        'vé',
        mixedDeck,
        'zh',
        'word',
        3,
        false
      );
      expect(oneMeaningOpts).toHaveLength(3);
      oneMeaningOpts.forEach((opt) => {
        expect(splitVocabMeanings(opt, 2).shownCount).toBe(1);
      });
    });

    it('6.3 Trạm gác Meaning-Atom cấm trùng nghĩa đơn với đáp án đúng & ưu tiên lọc mềm giữa các nhiễu', () => {
      const collisionDeck = [
        { term: '高兴', definition: 'Vui vẻ, vui mừng', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' },
        // 2 bẫy trùng nghĩa đơn với đáp án đúng ("Vui vẻ" và "vui mừng") -> PHẢI BỊ CHẶN TUYỆT ĐỐI
        { term: '开心', definition: 'Vui vẻ, thú vị', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' },
        { term: '欢喜', definition: 'Hân hoan, vui mừng', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' },
        // 3 thẻ sạch không trùng nghĩa đơn với đáp án đúng
        { term: '难过', definition: 'Buồn bã, khó chịu', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' },
        { term: '生气', definition: 'Tức giận, bực mình', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' },
        { term: '紧张', definition: 'Căng thẳng, hồi hộp', partOfSpeech: 'adj', topic: 'Emotion', level: 'zh_level_2' }
      ];

      const opts = OptionsEngine.offline_generateOptions(
        'Vui vẻ, vui mừng',
        collisionDeck,
        'zh',
        'word',
        3,
        false
      );
      expect(opts).toHaveLength(3);
      expect(opts).not.toContain('Vui vẻ, thú vị');
      expect(opts).not.toContain('Hân hoan, vui mừng');
      expect(new Set(opts)).toEqual(
        new Set(['Buồn bã, khó chịu', 'Tức giận, bực mình', 'Căng thẳng, hồi hộp'])
      );

      // Kiểm chứng lọc mềm chống 2 đáp án nhiễu trùng nghĩa con đứng cạnh nhau
      const softOverlapDeck = [
        { term: '好听', definition: 'Nghe hay, dễ nghe', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '炎热', definition: 'Nóng nực, oi bức', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '闷热', definition: 'Nóng nực, ngột ngạt', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '凉快', definition: 'Mát mẻ, dễ chịu', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' },
        { term: '寒冷', definition: 'Lạnh lẽo, giá rét', partOfSpeech: 'adj', topic: 'Daily', level: 'zh_level_2' }
      ];

      const softOpts = OptionsEngine.offline_generateOptions(
        'Nghe hay, dễ nghe',
        softOverlapDeck,
        'zh',
        'word',
        3,
        false
      );
      expect(softOpts).toHaveLength(3);
      const hotCount = softOpts.filter((o) => o.startsWith('Nóng nực')).length;
      expect(hotCount).toBe(1);
    });

    it('6.4 xử lý an toàn Mixed-Arity Fallback & bảo vệ nguyên vẹn nhánh Câu Văn', () => {
      // Chỉ có 1 thẻ 2 nghĩa + 3 thẻ 1 nghĩa -> mở Tầng C lấy đủ 3 nhiễu không crash
      const smallMixedDeck = [
        { term: '好听', definition: 'Nghe hay, dễ nghe', partOfSpeech: 'adj' },
        { term: '火车', definition: 'Tàu hỏa', partOfSpeech: 'noun' },
        { term: '机场', definition: 'Sân bay', partOfSpeech: 'noun' },
        { term: '公共汽车', definition: 'Xe buýt', partOfSpeech: 'noun' }
      ];

      const fallbackOpts = OptionsEngine.offline_generateOptions(
        'Nghe hay, dễ nghe',
        smallMixedDeck,
        'zh',
        'word',
        3,
        false
      );
      expect(fallbackOpts).toHaveLength(3);
      expect(new Set(fallbackOpts)).toEqual(new Set(['Tàu hỏa', 'Sân bay', 'Xe buýt']));

      // Nhánh Câu Văn: giữ nguyên mệnh đề có dấu phẩy
      const sentenceDeck = [
        { term: '如果下雨，我就待在家里。', definition: 'Nếu trời mưa, tôi sẽ ở nhà.' },
        { term: '今天很冷，你要多穿衣服。', definition: 'Hôm nay rất lạnh, bạn nên mặc nhiều áo.' },
        { term: '因为太忙，他没去参加会议。', definition: 'Vì quá bận, anh ấy không đi họp.' },
        { term: '虽然很累，但是我们都很开心。', definition: 'Tuy rất mệt, nhưng chúng tôi đều vui.' }
      ];

      const sentOpts = OptionsEngine.offline_generateOptions(
        'Nếu trời mưa, tôi sẽ ở nhà.',
        sentenceDeck,
        'zh',
        'sentence',
        3,
        false
      );
      expect(sentOpts).toHaveLength(3);
      sentOpts.forEach((s) => {
        expect(s).toContain(',');
      });
    });

    it('6.5 Vỏ Facade gameOfflineEngine.js (Ver 2.0) bảo toàn 100% 9 exports gốc', () => {
      expect(typeof splitVocabMeanings).toBe('function');
      expect(GameOfflineEngine).toBeTruthy();
      expect(GameAlgoEngine).toBeTruthy();
      expect(GameAlgoDefault).toBe(GameAlgoEngine);
      expect(OptionsEngine).toBe(GameAlgoEngine.OptionsEngine);
      expect(DistortionEngine).toBe(GameAlgoEngine.DistortionEngine);
      expect(ClozeEngine).toBe(GameAlgoEngine.ClozeEngine);
      expect(ScrambleNoiseEngine).toBe(GameAlgoEngine.ScrambleNoiseEngine);
      expect(OddOneOutEngine).toBe(GameAlgoEngine.OddOneOutEngine);
      expect(typeof GameOfflineEngine._getMasterPool).toBe('function');
      expect(typeof GameOfflineEngine.offline_generateOptions).toBe('function');
    });
  });

  // --------------------------------------------------------------------------
  // 7. KIẾN TRÚC DECK-FIRST, RAM MIRROR 0ms, BÙ METADATA & DUAL-SIGNATURE O(9)
  // --------------------------------------------------------------------------
  describe('7. Kiến trúc Deck-First Fallback & Cầu nối RAM Mirror 0ms (Ver 2.0)', () => {
    beforeEach(() => {
      clearMasterDataCache();
      if (typeof localStorage !== 'undefined') localStorage.clear();
    });

    afterEach(() => {
      clearMasterDataCache();
      if (typeof localStorage !== 'undefined') localStorage.clear();
    });

    it('7.1 cách ly Deck-First 100% trên bộ thẻ đủ dùng & hóa giải bẫy needed + 4', () => {
      // Nạp 6 thẻ HSK 6 vào RAM Mirror
      const masterHsk6Cards = [
        { term: '宏观', definition: 'Vĩ mô', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' },
        { term: '微观', definition: 'Vi mô', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' },
        { term: '通货', definition: 'Tiền tệ', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' },
        { term: '预算', definition: 'Ngân sách', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' },
        { term: '赤字', definition: 'Thâm hụt', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' },
        { term: '关税', definition: 'Thuế quan', partOfSpeech: 'noun', topic: 'Economy', level: 'zh_level_6' }
      ];
      setMasterDataCache('fc_master_data_zh_vocab', { zh_level_6: masterHsk6Cards });

      // Bộ thẻ đang chơi (HSK 2) có 1 đáp án đúng + 4 thẻ nhiễu 1 nghĩa
      const activeDeck = [
        { term: '票', definition: 'Vé', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '火车', definition: 'Tàu hỏa', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '机场', definition: 'Sân bay', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '公共汽车', definition: 'Xe buýt', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' },
        { term: '地铁', definition: 'Tàu điện', partOfSpeech: 'noun', topic: 'Travel', level: 'zh_level_2' }
      ];
      const deckDefSet = new Set(['Tàu hỏa', 'Sân bay', 'Xe buýt', 'Tàu điện']);

      // Xin 3 nhiễu -> 100% thuần activeDeck, 0 lọt thẻ HSK 6 từ RAM Mirror
      const opts3 = OptionsEngine.offline_generateOptions('Vé', activeDeck, 'zh', 'word', 3, false);
      expect(opts3).toHaveLength(3);
      opts3.forEach((opt) => {
        expect(deckDefSet.has(opt)).toBe(true);
      });

      // Mô phỏng bẫy `needed + 4 = 7` của quizQuestionFactory.js:
      // 4 phần tử đầu tiên BẮT BUỘC phải giữ bất biến thứ tự 100% từ activeDeck!
      const opts7 = OptionsEngine.offline_generateOptions('Vé', activeDeck, 'zh', 'word', 7, false);
      expect(opts7).toHaveLength(7);
      opts7.slice(0, 4).forEach((opt) => {
        expect(deckDefSet.has(opt)).toBe(true);
      });
    });

    it('7.2 cứu hộ RAM Mirror cho Sổ tay siêu nhỏ (2 thẻ) theo Chốt 2.1 & chống Homograph Self-Distraction', () => {
      setMasterDataCache('fc_master_data_zh_vocab', {
        zh_level_2: [
          // Bẫy Homograph trùng term '票' đã có trong Sổ tay nhưng khác nghĩa -> PHẢI BỊ LOẠI
          { term: '票', definition: 'Phiếu bầu, chứng từ', partOfSpeech: 'noun', level: 'zh_level_2' },
          // 3 thẻ thật 2 nghĩa trong RAM Mirror để cứu Sổ tay chống lộ đáp án 3-chọi-1
          { term: '漂亮', definition: 'Xinh đẹp, đẹp đẽ', partOfSpeech: 'adj', level: 'zh_level_2' },
          { term: '便宜', definition: 'Rẻ tiền, giá rẻ', partOfSpeech: 'adj', level: 'zh_level_2' },
          { term: '清楚', definition: 'Rõ ràng, minh bạch', partOfSpeech: 'adj', level: 'zh_level_2' }
        ]
      });

      const tinyNotebook = [
        { term: '好听', definition: 'Nghe hay, dễ nghe' },
        { term: '票', definition: 'Vé' }
      ];

      // Kiểm tra partitionCardPools đã chặn tuyệt đối homograph '票' từ masterOnlyCards
      const partitioned = partitionCardPools(tinyNotebook, 'zh', 'vocab');
      expect(partitioned.masterOnlyCards.some((c) => c.term === '票')).toBe(false);

      // Hỏi thẻ 2 nghĩa trên Sổ tay 2 thẻ -> Chốt 2.1 lấy đúng 3 thẻ thật 2 nghĩa từ RAM Mirror
      // (không bị rơi về "Quả táo / Con mèo", không dính 'Phiếu bầu, chứng từ', không lộ 3-chọi-1)
      const rescuedOpts = OptionsEngine.offline_generateOptions(
        'Nghe hay, dễ nghe',
        tinyNotebook,
        'zh',
        'word',
        3,
        false
      );
      expect(rescuedOpts).toHaveLength(3);
      expect(rescuedOpts).not.toContain('Phiếu bầu, chứng từ');
      expect(rescuedOpts).not.toContain('Quả táo');
      expect(new Set(rescuedOpts)).toEqual(
        new Set(['Xinh đẹp, đẹp đẽ', 'Rẻ tiền, giá rẻ', 'Rõ ràng, minh bạch'])
      );
    });

    it('7.3 resolveEnrichedAnchorCard bù metadata Sổ tay bất biến, inferDeckLevelSet & OddOneOut Deck-First', () => {
      const rawNotebookCard = { term: '飞机', definition: 'Máy bay' };
      const masterLookup = [
        {
          term: '飞机',
          definition: 'Máy bay',
          partOfSpeech: 'noun',
          topic: 'Transport',
          level: 'zh_level_2'
        }
      ];

      const enriched = resolveEnrichedAnchorCard('Máy bay', false, [rawNotebookCard], masterLookup);
      expect(enriched.partOfSpeech).toBe('noun');
      expect(enriched.topic).toBe('Transport');
      expect(enriched.level).toBe('zh_level_2');
      // Tuyệt đối bất biến — không mutate thẻ Sổ tay gốc
      expect(/** @type {any} */ (rawNotebookCard).partOfSpeech).toBeUndefined();

      // Suy luận cấp độ đại diện của bộ thẻ
      const inferredLevels = inferDeckLevelSet(
        [
          { term: 'a', level: 'zh_level_2' },
          { term: 'b', level: 'zh_level_2' },
          { term: 'c', level: 'zh_level_1' }
        ],
        1
      );
      expect(inferredLevels.has('zh_level_2')).toBe(true);
      expect(inferredLevels.size).toBe(1);

      // OddOneOut Deck-First: bộ thẻ đủ 3+1 giữ 100% trong deck (không lọt RAM Mirror)
      setMasterDataCache('fc_master_data_en_vocab', {
        en_level_6: [
          { term: 'macroeconomics', definition: 'kinh tế vĩ mô', partOfSpeech: 'noun' },
          { term: 'jurisdiction', definition: 'thẩm quyền', partOfSpeech: 'noun' },
          { term: 'procrastinate', definition: 'trì hoãn', partOfSpeech: 'verb' }
        ]
      });
      const sufficientDeck = [
        { term: 'cat', definition: 'mèo', partOfSpeech: 'noun' },
        { term: 'dog', definition: 'chó', partOfSpeech: 'noun' },
        { term: 'bird', definition: 'chim', partOfSpeech: 'noun' },
        { term: 'run', definition: 'chạy', partOfSpeech: 'verb' }
      ];
      const deckOddRes = OddOneOutEngine.offline_generate(sufficientDeck, 'en');
      expect(deckOddRes.oddWord).toBe('run');
      expect(new Set(deckOddRes.words)).toEqual(new Set(['cat', 'dog', 'bird', 'run']));

      // OddOneOut RAM Mirror Fallback: Sổ tay chỉ có 2 danh từ -> mượn RAM Mirror thay vì isFallback
      const tinyOddDeck = [
        { term: 'cat', definition: 'mèo', partOfSpeech: 'noun' },
        { term: 'dog', definition: 'chó', partOfSpeech: 'noun' }
      ];
      const rescuedOddRes = OddOneOutEngine.offline_generate(tinyOddDeck, 'en');
      expect(rescuedOddRes.isFallback).toBeFalsy();
      expect(rescuedOddRes.words).toContain('cat');
      expect(rescuedOddRes.words).toContain('dog');
      expect(rescuedOddRes.oddWord).toBe('procrastinate');
    });

    it('7.4 Dual-Signature O(9) phát hiện cả mutate tại chỗ & giữ Pure Read-Only (0 ghi ngược RAM Mirror)', () => {
      // 7.4a: Zero-Stale kể cả khi mảng cấp độ trong RAM Mirror bị mutate tại chỗ
      const liveMasterObj = {
        zh_level_1: [{ term: '水', definition: 'Nước' }]
      };
      setMasterDataCache('fc_master_data_zh_vocab', liveMasterObj);

      const firstRead = getMasterPool('zh', 'vocab');
      expect(firstRead).toHaveLength(1);

      // Mutate tại chỗ không đổi tham chiếu `liveMasterObj`
      liveMasterObj.zh_level_1.push({ term: '火', definition: 'Lửa' });

      const secondRead = getMasterPool('zh', 'vocab');
      expect(secondRead).toHaveLength(2);
      expect(secondRead.some((c) => c.term === '火')).toBe(true);

      // 7.4b: Pure Read-Only — đọc fallback từ localStorage tuyệt đối KHÔNG ghi ngược lên RAM Mirror
      clearMasterDataCache();
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          'fc_master_data_en_vocab',
          JSON.stringify({
            en_level_1: [{ term: 'sun', definition: 'Mặt trời' }]
          })
        );
      }

      const legacyPool = getMasterPool('en', 'vocab');
      expect(legacyPool.some((c) => c.term === 'sun')).toBe(true);
      expect(hasMasterDataCache('fc_master_data_en_vocab')).toBe(false);
    });
  });

  // --------------------------------------------------------------------------
  // 8. CHIẾN DỊCH TRẮC NGHIỆM AI & GIẢI PHẪU `ai/*` + `factory/*` (VER 2.0)
  // --------------------------------------------------------------------------
  describe('8. Giải phẫu GameAiEngine & AiFactoryEngine (Ver 2.0) + Same-Arity / hardMode / args[8]', () => {
    beforeEach(() => {
      // Bảo đảm Suite 8 độc lập tuyệt đối với trạng thái Zombie Killer của các Suite trước
      const queueEngine = resolveEngineSymbol('QueueEngine');
      if (queueEngine && typeof queueEngine._disarmZombieKiller === 'function') {
        queueEngine._disarmZombieKiller();
      }
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('8.1 bảo toàn 100% hợp đồng Facade của GameAiEngine (Ver 2.0) & AiFactoryEngine (Ver 2.0)', async () => {
      // GameAiEngine Ver 2.0
      expect(GameAiEngine).toBeTruthy();
      expect(GameAiDefault).toBe(GameAiEngine);
      expect(typeof GameAiEngine._getLevelContext).toBe('function');
      expect(typeof GameAiEngine._getFuzzyMicroPrompt).toBe('function');
      expect(typeof GameAiEngine.ai_distort).toBe('function');
      expect(typeof GameAiEngine.ai_generateOptions).toBe('function');
      expect(typeof GameAiEngine.ai_getNoise).toBe('function');
      expect(typeof GameAiEngine.ai_mask).toBe('function');

      // Gọi đầu vào rỗng không ném lỗi và không gọi mạng
      const emptyOpts = await GameAiEngine.ai_generateOptions('', 'en', 'word', 'mock-key');
      expect(emptyOpts).toEqual([]);

      // AiFactoryEngine Ver 2.0 + 5 named exports
      expect(AiFactoryEngine).toBeTruthy();
      expect(AiFactoryDefault).toBe(AiFactoryEngine);
      expect(typeof batchEnrich).toBe('function');
      expect(typeof getHistoryPrompt).toBe('function');
      expect(typeof forgeBaseCard).toBe('function');
      expect(typeof forgeMatrix).toBe('function');
      expect(typeof forgeContext).toBe('function');
      expect(typeof AiFactoryEngine._buildSystemPrompt).toBe('function');
      expect(typeof AiFactoryEngine._getMasterSchema).toBe('function');
      expect(typeof AiFactoryEngine._executeForgeCall).toBe('function');
    });

    it('8.2 aiLanguageGuard.js: nhận diện 4 tầng, tường lửa 2 chiều EN/ZH/VI & đo hình thái/dấu câu', () => {
      // Nhận diện ngôn ngữ 4 tầng
      expect(resolveForeignLang({ term: 'apple' }, 'zh', 'en_level_1')).toBe('zh');
      expect(resolveForeignLang({ term: 'apple', language: 'zh' }, '', 'en_level_1')).toBe('zh');
      expect(resolveForeignLang({ term: 'apple' }, '', ['zh_level_2'])).toBe('zh');
      expect(resolveForeignLang({ term: '你好' }, '', '')).toBe('zh');
      expect(resolveForeignLang({ term: 'library' }, '', '')).toBe('en');

      // Array Armor cấp độ & chủ đề
      expect(normalizeLevelKey(['level_2_junior_basic', 'en_level_5'], 'en')).toBe('en_level_2');
      expect(normalizeLevelKey([], 'zh')).toBe('zh_level_4');
      expect(normalizeTopic(['Food', 'Travel', ''])).toBe('Food, Travel');

      // Tường lửa Tiếng Trung (chặn Pinyin & Latin, giữ từ vay mượn hợp lệ có chữ Latin gốc)
      expect(hasChineseLeak('苹果', '香蕉')).toBe(false);
      expect(hasChineseLeak('píngguǒ', '香蕉')).toBe(true);
      expect(hasChineseLeak('苹果 (píngguǒ)', '香蕉')).toBe(true);
      expect(hasChineseLeak('T恤', 'T恤')).toBe(false);
      expect(hasChineseLeak('T恤 (T xù)', 'T恤')).toBe(true);

      // Tường lửa Tiếng Anh (chặn IPA/Việt/Hán, bảo toàn and/or, 24/7)
      expect(hasEnglishLanguageLeak('beautiful')).toBe(false);
      expect(hasEnglishLanguageLeak('and/or')).toBe(false);
      expect(hasEnglishLanguageLeak('/ˈbjuː.tɪ.fəl/')).toBe(true);
      expect(hasEnglishLanguageLeak('xinh đẹp')).toBe(true);

      // Tường lửa nghĩa Tiếng Việt (Ver 1.1):
      // - Bảo toàn 100% từ Tiếng Việt mang dấu sắc/huyền (`á à é è í ì ó ò ú ù`) & không dấu hợp lệ
      expect(hasVietnameseMeaningLeak('quả táo', 'apple', 'en', 'word')).toBe(false);
      expect(hasVietnameseMeaningLeak('con mèo', 'cat', 'en', 'word')).toBe(false);
      expect(hasVietnameseMeaningLeak('bàn học', 'desk', 'en', 'word')).toBe(false);
      expect(hasVietnameseMeaningLeak('nhà trường', 'school', 'en', 'word')).toBe(false);
      expect(hasVietnameseMeaningLeak('Con voi', 'elephant', 'en', 'word')).toBe(false);
      expect(hasVietnameseMeaningLeak('Hoa sen', 'lotus', 'en', 'word')).toBe(false);
      // - Chặn triệt để Pinyin độc quyền (thanh 1/3/ü), Pinyin ghép dính thanh 2/4, Tiếng Anh & chữ Hán
      expect(hasVietnameseMeaningLeak('píngguǒ', '苹果', 'zh', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('gāoxìng', '高兴', 'zh', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('nǚrén', '女人', 'zh', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('xuéxí', '学习', 'zh', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('shìjiè', '世界', 'zh', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('beautiful flower', 'apple', 'en', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('apple', 'apple', 'en', 'word')).toBe(true);
      expect(hasVietnameseMeaningLeak('苹果', '苹果', 'zh', 'word')).toBe(true);

      // Hình thái ngoại ngữ & dấu câu kết thúc (bao gồm CJK fullwidth)
      expect(countForeignUnits('图书馆', 'zh')).toBe(3);
      expect(countForeignUnits('red apple', 'en')).toBe(2);
      expect(detectEnglishCasingStyle('NASA')).toBe('upper');
      expect(detectEnglishCasingStyle('Library')).toBe('capitalized');
      expect(detectEnglishCasingStyle('apple')).toBe('lower');
      expect(extractEndingPunctuation('你去哪儿？')).toBe('?');
      expect(extractEndingPunctuation('Tuyệt vời!')).toBe('!');
      expect(extractEndingPunctuation('Tôi đang học bài.')).toBe('.');
    });

    it('8.3 aiFactoryPrompts & aiFactorySchemas: khóa Same-Arity, chống đồng nghĩa 2 chiều, ±25% & hardMode', () => {
      // Prompt vocab_mcq Normal + hardMode = true
      const vocabPromptHard = buildForgeSystemPrompt(
        'context',
        'vocab_mcq',
        ['zh_level_3'],
        'zh',
        ['Travel'],
        'vocab',
        false,
        true
      );
      expect(vocabPromptHard).toContain('SAME-ARITY LOCK (1-VS-1 / 2-VS-2)');
      expect(vocabPromptHard).toContain('NO SYNONYM & NO MEANING-ATOM OVERLAP');
      expect(vocabPromptHard).toContain('HARD MODE (BẪY CẤP ĐỘ CAO - ZH)');
      expect(vocabPromptHard).toContain('TIẾNG VIỆT CÓ DẤU');

      // Prompt grammar_mcq Reverse + hardMode = true
      const sentPromptReverseHard = buildForgeSystemPrompt(
        'context',
        'grammar_mcq',
        'en_level_5',
        'en',
        'School',
        'sentence',
        true,
        true
      );
      expect(sentPromptReverseHard).toContain('LENGTH PARITY (±25%)');
      expect(sentPromptReverseHard).toContain('REGISTER, PRONOUN & PUNCTUATION LOCK');
      expect(sentPromptReverseHard).toContain('HARD MODE (BẪY CẤP ĐỘ CAO)');
      expect(sentPromptReverseHard).toContain('TIẾNG ANH');

      // Schema vocab_mcq khóa Same-Arity & hardMode trực tiếp trên description
      const vocabSchemaHard = getForgeMasterSchema(
        'context',
        'vocab_mcq',
        'vocab',
        'en_level_4',
        'en',
        false,
        true
      );
      expect(vocabSchemaHard?.properties?.options?.description).toContain('HARD MODE');
      expect(
        vocabSchemaHard?.properties?.options?.items?.properties?.text?.description
      ).toContain('SAME-ARITY LOCK');

      // Tiện ích nền tảng aiFactoryUtils: chuẩn hóa EN/ZH, ngưỡng POS & ảnh sạch không lọt chữ Hán
      expect(normalizeForgeLang('vi')).toBe('en');
      expect(normalizeForgeLang('cn')).toBe('zh');
      expect(resolvePosThreshold('en_level_2')).toBe('20%');
      expect(resolvePosThreshold(['zh_level_6'])).toBe('10%');
      const zhImg = buildSafeFactoryImage('苹果', '苹果', 'zh', 'vocab');
      expect(zhImg.image_keyword).toBe('');
      expect(zhImg.image).toBe('');
    });

    it('8.4 vá trọn bẫy args[8] trên named export forgeContext & truyền hardMode xuống _executeForgeCall', async () => {
      const execSpy = vi
        .spyOn(AiFactoryEngine, '_executeForgeCall')
        .mockResolvedValue({
          parsed: {
            term: 'apple',
            definition: 'quả táo',
            displaySentence: 'She eats an apple.',
            options: [
              { text: 'quả táo', isCorrect: true },
              { text: 'quả chuối', isCorrect: false },
              { text: 'quả cam', isCorrect: false },
              { text: 'quả lê', isCorrect: false }
            ],
            image_keyword: 'fresh red apple on white plate',
            explanation: 'Apple nghĩa là quả táo.',
            cefr_level: 'A1'
          },
          tokenMetadata: null
        });

      const forged = await forgeContext(
        'vocab_mcq',
        'en_level_4',
        'en',
        'mock-api-key',
        'Food',
        '',
        'vocab',
        false,
        true
      );

      expect(execSpy).toHaveBeenCalledTimes(1);
      const callArgs = execSpy.mock.calls[0][0];
      expect(callArgs.isReverse).toBe(false);
      expect(callArgs.hardMode).toBe(true);
      expect(forged._requestedIsReverse).toBe(false);
      expect(forged._requestedHardMode).toBe(true);
      expect(Array.isArray(forged.options)).toBe(true);
      expect(forged.options).toHaveLength(4);
    });
  });
});