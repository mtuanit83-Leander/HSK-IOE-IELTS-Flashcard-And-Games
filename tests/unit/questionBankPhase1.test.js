// ============================================================================
// FILE: tests/unit/questionBankPhase1.test.js
// NGUỒN GỐC: Kiểm thử Đơn vị (Vitest — 0 Token thật) — Phase 1 (Lượt 6/6)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 17:54 (GMT+7)
// NHIỆM VỤ: Kiểm định toàn diện Phase 1 (6 nhóm, chính xác 18 ca test 0 Token ->
//           nâng tổng Vitest từ 139/139 lên 157/157 PASS):
//           - Suite 1 (3 ca): FNV-1a 64-bit, Adaptive Jaccard EN/ZH (2-gram /
//             3-gram), miễn câu siêu ngắn Lớp 1 / HSK 1 (E1, E2, E4).
//           - Suite 2 (3 ca): Content-Word Overlap (E3), Entity Saturation loại
//             targetWord (E5) & `buildScopedAvoidancePrompt` cô lập EN/ZH (vá
//             Regex `[^\n]*` khớp đúng danh sách sau dấu `:` thứ 2 ở Ca 2.3).
//           - Suite 3 (3 ca): Blacklist vĩnh viễn (Tầng 1), Merge-Safe Hydration
//             & Singleton Promise thật (`p1 === p2`) cho cả `InstantDedupLedger`
//             lẫn `QuestionBankStore` (E6) & cô lập tuyệt đối EN/ZH (R06A = 0).
//           - Suite 4 (3 ca): 6 Kho Đề, khóa `askMode`/`optionsLang` (E7), rã
//             Match 5 cặp (E8), chứng chỉ `pedagogyVerified`/`listeningEligible`
//             & từ chối cứng `_isRescued` (E9).
//           - Suite 5 (3 ca): Multi-Select `query()` (`levels[]`, `contentTiers[]`,
//             `grammarFocusId`, `askMode`), xếp ưu tiên Least-Recently-Played &
//             `removeAndBlacklist`.
//           - Suite 6 (3 ca): Tích hợp End-to-End 0 Token cho `executeHydrateQuestion`
//             (ghim `realTopicId` thật từ `getSyllabusTopics` ở Ca 6.1, xác minh
//             bơm `[TRÁNH LẶP CÙNG CHUYÊN ĐỀ]` và chặn trực tiếp bởi Sổ Tay 3 tầng)
//             & `hydratePassageFlow` (Auto-Vault 1 lần D5, chống Poisoned Cache E10).
// ============================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FcDB } from '../../src/services/db.js';
import { AiFactoryEngine } from '../../src/engines/aiFactory.js';
import { buildScopedAvoidancePrompt } from '../../src/engines/factory/aiFactoryUtils.js';
import { getSyllabusTopics } from '../../src/engines/pedagogy/grammarSyllabusEngine.js';
import { InstantDedupLedger } from '../../src/engines/bank/instantDedupLedger.js';
import { QuestionBankStore } from '../../src/engines/bank/questionBankStore.js';
import { ExamMemory } from '../../src/engines/exam/examMemory.js';
import { executeHydrateQuestion } from '../../src/engines/exam/examAiHydrator.js';
import { hydratePassageFlow } from '../../src/engines/exam/examPassageBuilder.js';

/** @type {any} */
const SafeLedger = InstantDedupLedger;
/** @type {any} */
const SafeBank = QuestionBankStore;

/**
 * Tạo 1 Deferred Promise phục vụ giả lập Race Condition trong Merge-Safe Hydration.
 * @template T
 * @returns {{ promise: Promise<T>, resolve: (val: T) => void }}
 */
const createDeferred = () => {
  /** @type {(val: any) => void} */
  let resolveFn = () => {};
  const promise = new Promise((resolve) => {
    resolveFn = resolve;
  });
  return { promise, resolve: resolveFn };
};

beforeEach(() => {
  SafeLedger.resetMemory();
  SafeBank.resetMemory();
  ExamMemory.clearVolatileMemory();
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  SafeLedger.resetMemory();
  SafeBank.resetMemory();
});

// ============================================================================
// SUITE 1: FNV-1A 64-BIT, ADAPTIVE JACCARD EN/ZH & MIỄN CÂU SIÊU NGẮN (3 CA)
// ============================================================================

describe('Suite 1 — InstantDedupLedger: FNV-1a 64-bit & Adaptive Shingling EN/ZH', () => {
  it('1.1 Chặn trùng tuyệt đối (FNV-1a 64-bit) & miễn Jaccard cho câu siêu ngắn Lớp 1 / HSK 1 (E1)', () => {
    const enScope = {
      lang: 'en',
      bankType: 'sentence',
      level: 'en_level_1',
      contentTier: 'low',
      grammarTopicId: 'en1_l_greetings'
    };
    SafeLedger.commitCandidate(
      { displaySentence: "Hi, I'm [__________].", targetWord: 'Bill' },
      enScope
    );

    // Trùng tuyệt đối (chấp nhận cả nháy cong iOS ’) -> CHẶN exact
    const dupExact = SafeLedger.checkCandidate(
      { displaySentence: 'Hi, I’m [__________].', targetWord: 'Bill' },
      enScope
    );
    expect(dupExact.isDuplicate).toBe(true);
    expect(dupExact.reason).toBe('exact');

    // Câu siêu ngắn < 5 từ khác tên -> KHÔNG bị Jaccard bắt oan (E1)
    const shortDiff = SafeLedger.checkCandidate(
      { displaySentence: "Hi, I'm [__________].", targetWord: 'Anna' },
      enScope
    );
    expect(shortDiff.isDuplicate).toBe(false);

    // Tương tự HSK 1 (< 7 chữ Hán) -> miễn Jaccard
    const zhScope = {
      lang: 'zh',
      bankType: 'sentence',
      level: 'zh_level_1',
      contentTier: 'low',
      grammarTopicId: 'zh1_l_shi'
    };
    SafeLedger.commitCandidate(
      { displaySentence: '我[__________]学生。', targetWord: '是' },
      zhScope
    );
    const zhShortDiff = SafeLedger.checkCandidate(
      { displaySentence: '她[__________]老师。', targetWord: '是' },
      zhScope
    );
    expect(zhShortDiff.isDuplicate).toBe(false);
  });

  it('1.2 Adaptive 2-gram EN (5–11 từ) bắt sống biến thể đổi tên/số (E2) nhưng không chặn nhầm khác thì (E4)', () => {
    const scopePresent = {
      lang: 'en',
      bankType: 'sentence',
      level: 'en_level_3',
      contentTier: 'middle',
      grammarTopicId: 'en3_m_have_has'
    };
    SafeLedger.commitCandidate(
      {
        displaySentence: 'Tom [__________] two lovely cats in his big garden.',
        targetWord: 'has'
      },
      scopePresent
    );

    // Đổi tên Tom -> Mary và số two -> five trên cùng khung câu -> 2-gram Jaccard bắt sống
    const variant = SafeLedger.checkCandidate(
      {
        displaySentence: 'Mary [__________] five lovely cats in his big garden.',
        targetWord: 'has'
      },
      scopePresent
    );
    expect(variant.isDuplicate).toBe(true);
    expect(['jaccard', 'content_overlap']).toContain(variant.reason);

    // Khác chuyên đề (chuyển phân vùng grammarTopicId) -> không chặn nhầm (E4)
    const scopePast = {
      ...scopePresent,
      grammarTopicId: 'en4_m_past_simple'
    };
    const otherTopic = SafeLedger.checkCandidate(
      {
        displaySentence: 'Tom [__________] two lovely cats in his big garden.',
        targetWord: 'had'
      },
      scopePast
    );
    expect(otherTopic.isDuplicate).toBe(false);
  });

  it('1.3 Adaptive 2-gram ZH (>= 7 chữ Hán) bắt sống câu đổi tên nhân vật trên cùng khung (E2)', () => {
    const zhScope = {
      lang: 'zh',
      bankType: 'sentence',
      level: 'zh_level_2',
      contentTier: 'middle',
      grammarTopicId: 'zh2_m_zai'
    };
    SafeLedger.commitCandidate(
      {
        displaySentence: '小明每天早上[__________]学校图书馆认真看书学习。',
        targetWord: '在'
      },
      zhScope
    );

    // Đổi 小明 -> 小红 trên cùng khung câu dài >= 7 chữ Hán -> CHẶN jaccard
    const zhVariant = SafeLedger.checkCandidate(
      {
        displaySentence: '小红每天早上[__________]学校图书馆认真看书学习。',
        targetWord: '在'
      },
      zhScope
    );
    expect(zhVariant.isDuplicate).toBe(true);
    expect(zhVariant.reason).toBe('jaccard');
  });
});

// ============================================================================
// SUITE 2: CONTENT-WORD OVERLAP, ENTITY SATURATION & SCOPED PROMPT (3 CA)
// ============================================================================

describe('Suite 2 — Content-Word Overlap, Entity Saturation & buildScopedAvoidancePrompt', () => {
  it('2.1 Content-Word Overlap (>= 0.80) bắt sống câu lặp y hệt thực từ khi đổi thể câu (E3)', () => {
    const scope = {
      lang: 'en',
      bankType: 'sentence',
      level: 'en_level_4',
      contentTier: 'middle',
      grammarTopicId: 'en4_m_present_simple'
    };
    SafeLedger.commitCandidate(
      {
        displaySentence: 'My sister usually [__________] delicious cakes every weekend.',
        targetWord: 'bakes'
      },
      scope
    );

    // Đổi sang câu hỏi nhưng giữ nguyên tập thực từ {sister, usually, delicious, cakes, weekend}
    const overlapCand = SafeLedger.checkCandidate(
      {
        displaySentence: 'Does your sister usually [__________] delicious cakes every weekend?',
        targetWord: 'bake'
      },
      scope
    );
    expect(overlapCand.isDuplicate).toBe(true);
    expect(['content_overlap', 'jaccard']).toContain(overlapCand.reason);
  });

  it('2.2 Entity Saturation gom Top thực thể lặp >= 2 lần và loại bỏ tuyệt đối targetWord (E5)', () => {
    const scope = {
      lang: 'en',
      bankType: 'sentence',
      level: 'en_level_2',
      contentTier: 'low',
      grammarTopicId: 'en2_l_possessive'
    };

    SafeLedger.commitCandidate(
      { displaySentence: 'Tom rides his new [__________] to school.', targetWord: 'bicycle' },
      scope
    );
    SafeLedger.commitCandidate(
      { displaySentence: 'Tom washes his red [__________] on Sunday.', targetWord: 'bicycle' },
      scope
    );
    SafeLedger.commitCandidate(
      { displaySentence: 'Mary draws a green [__________] in class.', targetWord: 'bicycle' },
      scope
    );

    const promptScope = SafeLedger.buildPromptScope(scope);
    const lowerEntities = (promptScope.overusedEntities || []).map((/** @type {string} */ e) =>
      e.toLowerCase()
    );
    expect(lowerEntities).toContain('tom');
    // targetWord ("bicycle") tuyệt đối KHÔNG bị đẩy vào danh sách cấm thực thể
    expect(lowerEntities).not.toContain('bicycle');
    expect(promptScope.recentExamples.length).toBe(3);
  });

  it('2.3 buildScopedAvoidancePrompt kẹp trần <= 12 ví dụ, <= 8 thực thể, giữ dấu nháy và cô lập EN/ZH', () => {
    const manyExamples = Array.from({ length: 18 }, (_, idx) =>
      idx === 17
        ? "Tom isn't playing football near the river."
        : `Student number ${idx + 10} enjoys reading science books daily.`
    );
    manyExamples.push('小明每天都在图书馆看书。'); // Rò rỉ ZH phải bị lọc sạch trong nhánh EN

    const manyEntities = [
      'Tom', 'Mary', 'Peter', 'Lucy', 'Anna', 'David', 'Emma', 'Jack', 'Kevin', '小明'
    ];

    const promptEn = buildScopedAvoidancePrompt({
      recentExamples: manyExamples,
      overusedEntities: manyEntities,
      lang: 'en',
      isCocoon: false
    });

    expect(promptEn).toContain('[TRÁNH LẶP CÙNG CHUYÊN ĐỀ]');
    expect(promptEn).toContain('[ĐA DẠNG HÓA NHÂN VẬT & BỐI CẢNH]');
    expect(promptEn).toContain("isn't");
    expect(promptEn).not.toContain('小明');

    // Khớp mảng danh sách nằm sau dấu `:` thứ 2 trên cùng dòng (dùng `[^\n]*`)
    const examplesMatch = promptEn.match(/\[TRÁNH LẶP CÙNG CHUYÊN ĐỀ\][^\n]*:\s*\[([^\]]+)\]/);
    const entitiesMatch = promptEn.match(
      /\[ĐA DẠNG HÓA NHÂN VẬT & BỐI CẢNH\][^\n]*:\s*\[([^\]]+)\]/
    );
    expect(examplesMatch).not.toBeNull();
    expect(entitiesMatch).not.toBeNull();

    const parsedExamples = String(examplesMatch?.[1] || '')
      .split(' | ')
      .filter(Boolean);
    const parsedEntities = String(entitiesMatch?.[1] || '')
      .split(', ')
      .filter(Boolean);
    expect(parsedExamples.length).toBeGreaterThan(0);
    expect(parsedExamples.length).toBeLessThanOrEqual(12);
    expect(parsedEntities.length).toBeGreaterThan(0);
    expect(parsedEntities.length).toBeLessThanOrEqual(8);

    // Nhánh ZH lọc bỏ hoàn toàn câu & thực thể Tiếng Anh
    const promptZh = buildScopedAvoidancePrompt({
      recentExamples: ['Tom goes to school.', '小红每天早上在公园跑步锻炼身体。'],
      overusedEntities: ['Tom', '小红'],
      lang: 'zh',
      isCocoon: true
    });
    expect(promptZh).toContain('小红');
    expect(promptZh).not.toContain('Tom');
  });
});

// ============================================================================
// SUITE 3: BLACKLIST, MERGE-SAFE HYDRATION & CÔ LẬP NGÔN NGỮ (3 CA)
// ============================================================================

describe('Suite 3 — Blacklist Tầng 1, Merge-Safe Hydration & Cô lập EN/ZH', () => {
  it('3.1 Blacklist Tầng 1 chặn vĩnh viễn câu đã bị xóa dù chưa nằm trong phân vùng RAM', () => {
    const scope = {
      lang: 'en',
      bankType: 'sentence',
      level: 'en_level_4',
      contentTier: 'middle',
      grammarTopicId: 'en4_m_modal'
    };
    const exactHash = SafeLedger.computeExactHash(
      'Students must wear uniforms at school.',
      'en'
    );
    SafeLedger.addToBlacklist('en', exactHash, 'user_deleted');

    const check = SafeLedger.checkCandidate(
      {
        displaySentence: 'Students [__________] wear uniforms at school.',
        targetWord: 'must'
      },
      scope
    );
    expect(check.isDuplicate).toBe(true);
    expect(check.reason).toBe('blacklist');
    expect(SafeLedger.isBlacklisted('en', exactHash)).toBe(true);
    // Cô lập tuyệt đối: hash bị cấm ở EN không ảnh hưởng ZH
    expect(SafeLedger.isBlacklisted('zh', exactHash)).toBe(false);
  });

  it('3.2 Merge-Safe Hydration & Singleton Promise thật (p1 === p2) không làm mất mục mới khi FcDB.get trả muộn (E6)', async () => {
    const prevIndexedDb = globalThis.indexedDB;
    /** @type {any} */ (globalThis).indexedDB = {};

    try {
      const bankDiskDeferred = createDeferred();
      const ledgerDiskDeferred = createDeferred();
      const getSpy = vi.spyOn(FcDB, 'get').mockImplementation((key) => {
        if (key === 'fc_instant_dedup_en') return ledgerDiskDeferred.promise;
        return bankDiskDeferred.promise;
      });
      vi.spyOn(FcDB, 'set').mockResolvedValue(undefined);

      // 1. Khởi động hydrate đồng thời cho cả InstantDedupLedger & QuestionBankStore -> Singleton Promise thật
      const lp1 = SafeLedger.ensureHydrated('en');
      const lp2 = SafeLedger.ensureHydrated('en');
      expect(lp1).toBe(lp2);

      const p1 = SafeBank.ensureHydrated('en', 'sentence');
      const p2 = SafeBank.ensureHydrated('en', 'sentence');
      expect(p1).toBe(p2);

      // 2. Trong lúc đĩa chưa trả về, Producer commit & autoVault ngay câu mới lên RAM
      const mergeScope = {
        lang: 'en',
        bankType: 'sentence',
        level: 'en_level_4',
        contentTier: 'middle',
        grammarTopicId: 'en4_m_merge_test'
      };
      SafeLedger.commitCandidate(
        { displaySentence: 'Birds [__________] south in winter.', targetWord: 'fly' },
        mergeScope
      );
      SafeBank.autoVault(
        {
          displaySentence: 'She [__________] her homework before dinner.',
          targetWord: 'finished',
          distractors: ['finishes', 'finish', 'finishing'],
          explanation: 'Có mỏ neo before dinner kể chuyện quá khứ nên dùng finished.',
          level: 'en_level_4',
          contentTier: 'middle'
        },
        { lang: 'en', type: 'ioe_fill_blank', level: 'en_level_4' }
      );

      // 3. Đĩa trả về bản ghi cũ khác -> cả 2 động cơ đều phải HỢP NHẤT sạch, không ghi đè mất mục RAM!
      ledgerDiskDeferred.resolve({
        version: 1,
        partitions: {
          'sentence::en_level_4::middle::en4_m_merge_test': {
            updatedAt: 500,
            entries: [
              {
                h: SafeLedger.computeExactHash('Fish swim in the clear lake.', 'en'),
                sh: [],
                cw: [],
                ent: [],
                txt: 'Fish swim in the clear lake.',
                ts: 500
              }
            ]
          }
        },
        blacklist: {}
      });

      bankDiskDeferred.resolve([
        {
          id: 'qb_en_sen_disk_1',
          lang: 'en',
          bankType: 'sentence',
          level: 'en_level_4',
          contentTier: 'middle',
          source: 'sheet',
          exactHash: SafeLedger.computeExactHash('We visited the museum yesterday.', 'en'),
          originType: 'fill_blank',
          fullSentence: 'We visited the museum yesterday.',
          blankSentence: 'We [__________] the museum yesterday.',
          targetWord: 'visited',
          distractors: ['visit', 'visits', 'visiting'],
          explanation: 'Có yesterday nên chia quá khứ đơn visited.',
          pedagogyVerified: true,
          playCount: 0,
          lastPlayedAt: 0,
          createdAt: 1000,
          updatedAt: 1000
        }
      ]);

      const [, merged] = await Promise.all([lp1, p1]);
      expect(getSpy).toHaveBeenCalledTimes(2);
      expect(merged.length).toBe(2);
      const targets = merged.map((/** @type {any} */ it) => it.targetWord);
      expect(targets).toContain('visited');
      expect(targets).toContain('finished');

      // Kiểm chứng cả mục RAM lẫn mục đĩa của InstantDedupLedger đều còn nguyên sau Merge-Safe Hydration
      expect(
        SafeLedger.checkCandidate(
          { displaySentence: 'Birds [__________] south in winter.', targetWord: 'fly' },
          mergeScope
        ).isDuplicate
      ).toBe(true);
      expect(
        SafeLedger.checkCandidate(
          { displaySentence: 'Fish [__________] in the clear lake.', targetWord: 'swim' },
          mergeScope
        ).isDuplicate
      ).toBe(true);
    } finally {
      /** @type {any} */ (globalThis).indexedDB = prevIndexedDb;
    }
  });

  it('3.3 Cô lập tuyệt đối 6 khóa lưu trữ EN / ZH và 2 khóa Sổ Tay (R06A = 0)', () => {
    expect(SafeBank.getStorageKey('en', 'vocab')).toBe('fc_qbank_en_vocab');
    expect(SafeBank.getStorageKey('en', 'sentence')).toBe('fc_qbank_en_sentence');
    expect(SafeBank.getStorageKey('en', 'cocoon')).toBe('fc_qbank_en_cocoon');
    expect(SafeBank.getStorageKey('zh', 'vocab')).toBe('fc_qbank_zh_vocab');
    expect(SafeBank.getStorageKey('zh', 'sentence')).toBe('fc_qbank_zh_sentence');
    expect(SafeBank.getStorageKey('zh', 'cocoon')).toBe('fc_qbank_zh_cocoon');
    // Bất kỳ mã lỗi thời như 'vi' đều bị ép về 'en', không tạo kho _vi
    expect(SafeBank.getStorageKey('vi', 'vocab')).toBe('fc_qbank_en_vocab');
  });
});

// ============================================================================
// SUITE 4: QUESTION BANK STORE — AUTO-VAULT, ASKMODE, RÃ MATCH & CHỨNG CHỈ (3 CA)
// ============================================================================

describe('Suite 4 — QuestionBankStore: Auto-Vault 6 Kho, askMode, Rã Match & Chứng chỉ', () => {
  it('4.1 Khóa tường minh askMode + optionsLang trên Kho vocab (E7) & từ chối cứng _isRescued (E9)', () => {
    // Chiều xuôi (term -> chọn nghĩa Tiếng Việt)
    const rTerm = SafeBank.autoVault(
      {
        term: 'astronaut',
        definition: 'phi hành gia',
        options: [
          { text: 'phi hành gia', isCorrect: true },
          { text: 'kỹ sư', isCorrect: false },
          { text: 'bác sĩ', isCorrect: false },
          { text: 'giáo viên', isCorrect: false }
        ],
        explanation: 'Astronaut nghĩa là phi hành gia.'
      },
      { lang: 'en', type: 'vocab_mcq', level: 'en_level_4', askMode: 'term' }
    );
    expect(rTerm.saved).toBe(true);

    // Chiều ngược (def -> chọn từ Tiếng Anh)
    const rDef = SafeBank.autoVault(
      {
        term: 'telescope',
        definition: 'kính thiên văn',
        options: [
          { text: 'telescope', isCorrect: true },
          { text: 'microscope', isCorrect: false },
          { text: 'compass', isCorrect: false },
          { text: 'camera', isCorrect: false }
        ],
        explanation: 'Telescope là kính thiên văn.'
      },
      { lang: 'en', type: 'vocab_mcq', level: 'en_level_4', askMode: 'def', isReverse: true }
    );
    expect(rDef.saved).toBe(true);

    // Câu cứu hộ Offline -> TỪ CHỐI CỨNG (E9)
    const rRescued = SafeBank.autoVault(
      { term: 'apple', definition: 'quả táo', _isRescued: true },
      { lang: 'en', type: 'vocab_mcq', level: 'en_level_1' }
    );
    expect(rRescued.saved).toBe(false);
    expect(rRescued.skippedReason).toBe('rescued_rejected');

    const termOnly = SafeBank.query({ lang: 'en', bankType: 'vocab', askMode: 'term' });
    const defOnly = SafeBank.query({ lang: 'en', bankType: 'vocab', askMode: 'def' });
    expect(termOnly.length).toBe(1);
    expect(termOnly[0].optionsLang).toBe('vi');
    expect(defOnly.length).toBe(1);
    expect(defOnly[0].optionsLang).toBe('en');
  });

  it('4.2 Tự động rã 5 cặp Match / Match Hard thành 5 bản ghi sạch độc lập (E8)', () => {
    const matchRes = SafeBank.autoVault(
      {
        pairs: [
          { term: 'library', definition: 'thư viện' },
          { term: 'hospital', definition: 'bệnh viện' },
          { term: 'museum', definition: 'bảo tàng' },
          { term: 'stadium', definition: 'sân vận động' },
          { term: 'airport', definition: 'sân bay' }
        ],
        traps: [{ term: 'cinema', definition: 'rạp chiếu phim' }]
      },
      { lang: 'en', type: 'match_hard', dataMode: 'vocab', level: 'en_level_3' }
    );

    expect(matchRes.saved).toBe(true);
    expect(matchRes.count).toBe(5);
    expect(matchRes.bankType).toBe('vocab');
    expect(SafeBank.getBankItems('en', 'vocab').length).toBe(5);
  });

  it('4.3 Tự tính đúng chứng chỉ pedagogyVerified, openClozeSafe & listeningEligible', () => {
    // Sentence đạt chuẩn Tường lửa + Hell Mode
    SafeBank.autoVault(
      {
        displaySentence: 'She has lived here [__________] (for) five years.',
        targetWord: 'for',
        distractors: ['since', 'during', 'from'],
        explanation: 'Trước khoảng thời gian five years bắt buộc dùng for.',
        level: 'en_level_5',
        contentTier: 'high'
      },
      { lang: 'en', type: 'ioe_fill_blank', level: 'en_level_5', difficulty: 'hell' }
    );
    const senItems = SafeBank.getBankItems('en', 'sentence');
    expect(senItems[0].pedagogyVerified).toBe(true);
    expect(senItems[0].openClozeSafe).toBe(true);

    // Cocoon ngắn <= 130 từ có câu MCQ -> listeningEligible = true
    SafeBank.autoVault(
      {
        passage: 'Minh goes to the park every Sunday morning to play badminton with his father.',
        questions: [
          {
            type: 'mcq',
            questionText: 'What sport does Minh play on Sunday?',
            options: ['Badminton', 'Soccer', 'Tennis', 'Swimming'],
            correctAnswer: 'Badminton',
            explanation: 'Đoạn văn nêu rõ play badminton.'
          }
        ]
      },
      { lang: 'en', type: 'ielts_reading_passage', level: 'en_level_3' }
    );
    const cocoonItems = SafeBank.getBankItems('en', 'cocoon');
    expect(cocoonItems[0].listeningEligible).toBe(true);
    expect(cocoonItems[0].mcqCount).toBe(1);
  });
});

// ============================================================================
// SUITE 5: MULTI-SELECT QUERY, LEAST-RECENTLY-PLAYED & REMOVE-BLACKLIST (3 CA)
// ============================================================================

describe('Suite 5 — QuestionBankStore: Multi-Select Query, LRP & Remove+Blacklist', () => {
  it('5.1 Query lọc chính xác theo Multi-Select levels[], contentTiers[] & grammarFocusId', () => {
    SafeBank.saveBatch('en', 'sentence', [
      {
        originType: 'fill_blank',
        level: 'en_level_2',
        contentTier: 'low',
        grammarTopicId: 'en2_l_to_be',
        blankSentence: 'They [__________] happy today.',
        targetWord: 'are',
        distractors: ['is', 'am', 'be'],
        explanation: 'Chủ ngữ số nhiều They đi với are.'
      },
      {
        originType: 'fill_blank',
        level: 'en_level_4',
        contentTier: 'high',
        grammarTopicId: 'en4_h_conditional',
        blankSentence: 'If it rains, we [__________] stay indoors.',
        targetWord: 'will',
        distractors: ['would', 'did', 'were'],
        explanation: 'Câu điều kiện loại 1 dùng will.'
      },
      {
        originType: 'fill_blank',
        level: 'en_level_6',
        contentTier: 'middle',
        grammarTopicId: 'en6_m_passive',
        blankSentence: 'The bridge was [__________] in 2010.',
        targetWord: 'built',
        distractors: ['build', 'building', 'builds'],
        explanation: 'Bị động quá khứ đơn dùng phân từ II built.'
      }
    ]);

    const res = SafeBank.query({
      lang: 'en',
      bankType: 'sentence',
      levels: ['en_level_2', 'en_level_4'],
      contentTiers: ['low', 'high']
    });
    expect(res.length).toBe(2);

    const pinned = SafeBank.query({
      lang: 'en',
      bankType: 'sentence',
      levels: ['en_level_2', 'en_level_4'],
      grammarFocusId: 'en4_h_conditional'
    });
    expect(pinned.length).toBe(1);
    expect(pinned[0].targetWord).toBe('will');
  });

  it('5.2 Xếp ưu tiên Least-Recently-Played: playCount = 0 luôn đứng trước câu đã chơi', () => {
    SafeBank.saveBatch('en', 'vocab', [
      { id: 'v1', target: 'planet', definition: 'hành tinh', level: 'en_level_4' },
      { id: 'v2', target: 'galaxy', definition: 'thiên hà', level: 'en_level_4' },
      { id: 'v3', target: 'comet', definition: 'sao chổi', level: 'en_level_4' }
    ]);

    // Đánh dấu v1 và v2 đã chơi -> v3 (playCount=0) bắt buộc phải xếp đầu tiên
    SafeBank.markPlayed('en', 'vocab', ['v1', 'v2']);
    const ordered = SafeBank.query({ lang: 'en', bankType: 'vocab', levels: ['en_level_4'] });
    expect(ordered[0].id).toBe('v3');
    expect(ordered[0].playCount).toBe(0);
  });

  it('5.3 removeAndBlacklist xóa khỏi Kho Đề, ghi Sổ Đen và chặn tái nhập vào Kho', () => {
    const saved = SafeBank.autoVault(
      {
        displaySentence: 'The dog [__________] loudly at night.',
        targetWord: 'barks',
        distractors: ['bark', 'barking', 'barked'],
        explanation: 'Chủ ngữ số ít The dog ở hiện tại đơn thêm s.'
      },
      { lang: 'en', type: 'ioe_fill_blank', level: 'en_level_3' }
    );
    const itemId = saved.ids[0];
    expect(SafeBank.removeAndBlacklist('en', 'sentence', itemId, 'bad_question')).toBe(true);
    expect(SafeBank.getBankItems('en', 'sentence').length).toBe(0);

    // Thử nạp lại đúng câu vừa xóa -> bị Sổ Đen từ chối
    const retry = SafeBank.autoVault(
      {
        displaySentence: 'The dog [__________] loudly at night.',
        targetWord: 'barks',
        distractors: ['bark', 'barking', 'barked'],
        explanation: 'Chủ ngữ số ít The dog ở hiện tại đơn thêm s.'
      },
      { lang: 'en', type: 'ioe_fill_blank', level: 'en_level_3' }
    );
    expect(retry.saved).toBe(false);
    expect(retry.skippedReason).toBe('blacklisted');
  });
});

// ============================================================================
// SUITE 6: TÍCH HỢP END-TO-END 0 TOKEN (HYDRATOR + PASSAGE BUILDER) (3 CA)
// ============================================================================

describe('Suite 6 — Tích hợp End-to-End 0 Token: executeHydrateQuestion & hydratePassageFlow', () => {
  it('6.1 executeHydrateQuestion (fill_blank) tự Commit 0ms, Auto-Vault vào Kho sentence & chặn lần 2 trùng lặp', async () => {
    // Lấy mã chuyên đề thật của bậc en_level_3 · middle để ghim cố định xuyên 2 lượt
    const availableTopics = getSyllabusTopics({
      lang: 'en',
      level: ['en_level_3'],
      contentTiers: ['middle'],
      gameType: 'fill_blank'
    });
    const firstTopic = /** @type {any} */ (
      Array.isArray(availableTopics) ? availableTopics[0] : null
    );
    const realTopicId = String(firstTopic?.id || firstTopic?.grammarTopicId || '').trim();
    expect(realTopicId.length).toBeGreaterThan(0);

    const mockFillBlank = {
      displaySentence: 'Every Sunday morning, Lan waters the fresh flowers in her garden.',
      targetWord: 'waters',
      distractors: ['water', 'watering', 'watered'],
      hint: 'Mỗi sáng Chủ nhật, Lan tưới những bông hoa tươi trong vườn.',
      explanation:
        'Có mỏ neo Every Sunday morning và chủ ngữ số ít Lan nên chia waters; loại water, watering, watered.'
    };

    const forgeSpy = vi
      .spyOn(AiFactoryEngine, 'forgeContext')
      .mockResolvedValue({ ...mockFillBlank });

    const engineCtx = {
      _extractTermsToCheck: ExamMemory._extractTermsToCheck.bind(ExamMemory),
      _isDuplicate: ExamMemory._isDuplicate.bind(ExamMemory),
      _sanitizeAiItem: ExamMemory._sanitizeAiItem.bind(ExamMemory),
      _syncMemory: ExamMemory._syncMemory.bind(ExamMemory)
    };

    const meta = {
      id: 'q_fb_1',
      mode: 'minigame',
      lang: 'en',
      level: ['en_level_3'],
      contentTiers: ['middle'],
      grammarFocusId: realTopicId,
      type: 'ioe_fill_blank',
      topic: 'Daily Life'
    };

    // Lượt 1: Đúc thành công -> Commit 0ms vào đúng phân vùng `realTopicId` & Auto-Vault vào Kho sentence
    const res1 = await executeHydrateQuestion(engineCtx, meta, 'AIzaFakeKey123', []);
    expect(res1.content.targetWord).toBe('waters');
    const stored = SafeBank.getBankItems('en', 'sentence');
    expect(stored.length).toBe(1);
    expect(stored[0].pedagogyVerified).toBe(true);
    expect(stored[0].grammarTopicId).toBe(realTopicId);

    // Lượt 2 (cùng chuyên đề ghim): AI cố tình trả lại y hệt câu cũ -> bị Sổ Tay 3 tầng chặn trực tiếp
    forgeSpy.mockResolvedValueOnce({ ...mockFillBlank });
    await expect(
      executeHydrateQuestion(engineCtx, { ...meta, id: 'q_fb_2' }, 'AIzaFakeKey123', [])
    ).rejects.toThrow(/\[Duplicate Detected\].*Sổ Tay Chống Trùng/);

    // Kiểm tra Prompt truyền xuống lượt 2 đã chứa khối [TRÁNH LẶP CÙNG CHUYÊN ĐỀ]
    const secondCallHistoryPrompt = String(forgeSpy.mock.calls[1]?.[5] || '');
    expect(secondCallHistoryPrompt).toContain('[TRÁNH LẶP CÙNG CHUYÊN ĐỀ]');
  });

  it('6.2 hydratePassageFlow (Mock Test 2 câu con cùng passageGroup) chỉ Auto-Vault đúng 1 lần (D5)', async () => {
    const mockPassage = {
      passage:
        'Lan loves planting green vegetables on her rooftop every Saturday morning with her grandfather.',
      questions: [
        {
          type: 'mcq',
          questionText: 'Where does Lan plant green vegetables?',
          options: ['On her rooftop', 'In the forest', 'At her school', 'By the river'],
          correctAnswer: 'On her rooftop',
          explanation: 'Đoạn văn ghi rõ on her rooftop.'
        },
        {
          type: 'tfng',
          questionText: 'Lan works on her rooftop with her grandfather.',
          options: ['True', 'False', 'Not Given'],
          correctAnswer: 'True',
          explanation: 'Đoạn văn nêu rõ with her grandfather.'
        }
      ]
    };

    const forgeSpy = vi
      .spyOn(AiFactoryEngine, 'forgeContext')
      .mockResolvedValue(mockPassage);

    const engineCtx = {
      _passageLocks: {},
      _passageLockTimers: {},
      _sanitizeAiItem: ExamMemory._sanitizeAiItem.bind(ExamMemory),
      _syncMemory: ExamMemory._syncMemory.bind(ExamMemory)
    };

    const buildCtx = (/** @type {number} */ qIdx) => ({
      engineCtx,
      originalMetadata: { passageGroup: 'grp_1', questionIndexInPassage: qIdx },
      safeMeta: { passageGroup: 'grp_1', questionIndexInPassage: qIdx },
      targetLang: /** @type {'en'} */ ('en'),
      effectiveTrack: 'ielts',
      level: 'en_level_5',
      type: 'ielts_reading_passage',
      tType: 'ielts_reading_passage',
      aiTopic: 'Nature',
      isMinigame: false,
      tryOfflineFirst: false,
      apiKey: 'AIzaFakeKey123',
      passedHistory: [],
      userGrammarConstraint: '',
      fetchFromOfflinePool: () => null,
      autoHarvest: (/** @type {any} */ t) => `ex_${t}_1`
    });

    const [child0, child1] = await Promise.all([
      hydratePassageFlow(buildCtx(0)),
      hydratePassageFlow(buildCtx(1))
    ]);

    expect(child0.earlyReturn).toBe(false);
    expect(child1.earlyReturn).toBe(false);
    expect(forgeSpy).toHaveBeenCalledTimes(1);
    // Tổ Kén chỉ được Auto-Vault đúng 1 lần duy nhất vào fc_qbank_en_cocoon
    const cocoons = SafeBank.getBankItems('en', 'cocoon');
    expect(cocoons.length).toBe(1);
    expect(cocoons[0].listeningEligible).toBe(true);
  });

  it('6.3 hydratePassageFlow khi gặp Tổ Kén trùng lặp sẽ ném [Duplicate Detected] & tự xóa _passageLocks chống Poisoned Cache (E10)', async () => {
    const dupPassage = {
      passage:
        'Every summer holiday, Nam travels to Da Nang beach with his parents to swim and eat fresh seafood.',
      questions: [
        {
          type: 'mcq',
          questionText: 'Where does Nam travel every summer?',
          options: ['Da Nang beach', 'Sapa mountain', 'Hanoi center', 'Hue citadel'],
          correctAnswer: 'Da Nang beach',
          explanation: 'Đoạn văn nêu rõ Da Nang beach.'
        }
      ]
    };

    // Ghi sẵn Tổ Kén vào Sổ Tay Chống Trùng
    SafeLedger.commitCandidate(dupPassage, {
      lang: 'en',
      bankType: 'cocoon',
      level: 'en_level_4',
      contentTier: 'middle',
      grammarTopicId: ''
    });

    vi.spyOn(AiFactoryEngine, 'forgeContext').mockResolvedValue({ ...dupPassage });

    const engineCtx = {
      /** @type {Record<string, any>} */
      _passageLocks: {},
      /** @type {Record<string, any>} */
      _passageLockTimers: {},
      _sanitizeAiItem: ExamMemory._sanitizeAiItem.bind(ExamMemory),
      _syncMemory: ExamMemory._syncMemory.bind(ExamMemory)
    };

    await expect(
      hydratePassageFlow({
        engineCtx,
        originalMetadata: { passageGroup: 'grp_poison', questionIndexInPassage: 0 },
        safeMeta: { passageGroup: 'grp_poison', questionIndexInPassage: 0 },
        targetLang: 'en',
        effectiveTrack: 'ielts',
        level: 'en_level_4',
        type: 'ielts_reading_passage',
        tType: 'ielts_reading_passage',
        aiTopic: 'Travel',
        isMinigame: false,
        tryOfflineFirst: false,
        apiKey: 'AIzaFakeKey123',
        passedHistory: [],
        userGrammarConstraint: '',
        fetchFromOfflinePool: () => null,
        autoHarvest: () => 'ex_dup_1'
      })
    ).rejects.toThrow('[Duplicate Detected]');

    // Khóa _passageLocks['grp_poison'] phải được giải phóng sạch 100% chống Poisoned Cache
    expect(engineCtx._passageLocks.grp_poison).toBeUndefined();
    expect(engineCtx._passageLockTimers.grp_poison).toBeUndefined();
  });
});