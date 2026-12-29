// ============================================================================
// FILE: tests/unit/fallbackAndAiPipeline.test.js
// NGUỒN GỐC: Bộ Kiểm thử Đơn vị (Vitest — 0 Token thật, 100% Offline)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 15:28 (GMT+7)
// NHIỆM VỤ: Bộ kiểm thử bảo vệ toàn tuyến Giai đoạn 1 -> 4 (không dùng mạng thật):
//           1. Cứu hộ 2 Tầng Ngẫu nhiên Không Lặp (`fallbackHistoryUtils.js`):
//              - Ưu tiên 1a (active cards) -> 1b (RAM Mirror 0ms lọc đúng `level[]`)
//                -> Ưu tiên 2 (Kho cứu hộ khi Bộ thẻ trống).
//              - Shuffle-Bag không lặp trọn vòng, Boundary Anti-Repeat chống lặp
//                giáp ranh giữa 2 vòng, rút đa thẻ lẻ cuối vòng, nén khóa FNV-1a
//                & tự cắt khóa chết.
//           2. Đồng bộ CEFR 9 cấp (`Level 4 = A2`) & Chống vượt cấp:
//              - `ExamProfiles`, `aiFactoryUtils`, `microPrompts` (vá `a1p` trước `a1`),
//                `pedagogyEngine`, `aiFactoryPrompts` (xóa neo B1) & `aiFactorySchemas`
//                (đủ `distractors` + `explanation` trong `required` của `fill_blank`).
//           3. Diệt Trùng Giả (`examMemory.js Ver 1.1`) & Phân tầng Distractors
//              (`examLanguageGuard.js Ver 1.1`).
//           4. Xoay Key khỏe khi 1 Key dính 429 RPM (`geminiApi.js Ver 2.1`):
//              chỉ phạt riêng Key lỗi, không kích hoạt `GLOBAL_PAUSE` oan; chỉ
//              bật `GLOBAL_PAUSE` khi toàn bộ kho Key cùng dính RPM.
//           5. Băng đạn AI 100% Tinh khiết (`QueueEngine Ver 1.1` + `fillBlankTaskFactory Ver 1.1`)
//              & Đồng bộ 7/9 tham số Facade (`GameAlgoEngine Ver 2.1`).
// ============================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  setMasterDataCache,
  clearMasterDataCache
} from '../../src/utils/helpers.js';
import {
  FALLBACK_HISTORY_STORAGE_KEY,
  buildFallbackItemKey,
  clearFallbackHistory,
  resolveUserDeckFallbackPool,
  pickNonRepeatingFallbackItems
} from '../../src/utils/fallbackHistoryUtils.js';
import { ExamProfiles } from '../../src/engines/examProfiles.js';
import {
  resolveCefrLevel,
  resolveDynamicTimeout
} from '../../src/engines/factory/aiFactoryUtils.js';
import { buildForgeSystemPrompt } from '../../src/engines/factory/aiFactoryPrompts.js';
import { getForgeMasterSchema } from '../../src/engines/factory/aiFactorySchemas.js';
import { _getLevelWeight } from '../../src/engines/microPrompts.js';
import { IoeDataEngine } from '../../src/engines/pedagogyEngine.js';
import { ExamMemory } from '../../src/engines/exam/examMemory.js';
import { ensureFillBlankDistractors } from '../../src/engines/exam/examLanguageGuard.js';
import { QueueEngine } from '../../src/engines/queueEngine.js';
import {
  callGeminiApi,
  isGlobalPaused,
  getPersistentCooldowns
} from '../../src/services/geminiApi.js';
import { GameAiEngine } from '../../src/engines/gameAiEngine.js';
import { GameAlgoEngine } from '../../src/engines/gameOfflineEngine.js';
import {
  getJitFallbackFillQuestion,
  fetchFillBlankTask
} from '../../src/features/games/fillblank/fillBlankTaskFactory.js';

const ORIGINAL_FETCH = globalThis.fetch;

/**
 * Tạo phản hồi giả lập kiểu Fetch Response chuẩn JSON cho kiểm thử `geminiApi.js`.
 * @param {number} status
 * @param {Record<string, any>} bodyObj
 */
const createMockJsonResponse = (status, bodyObj) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: (/** @type {string} */ name) =>
      String(name || '').toLowerCase() === 'content-type'
        ? 'application/json'
        : null
  },
  json: async () => bodyObj
});

beforeEach(() => {
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
  clearMasterDataCache();
  clearFallbackHistory();
  ExamMemory.clearVolatileMemory();
  QueueEngine._disarmZombieKiller();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  globalThis.fetch = ORIGINAL_FETCH;
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
  clearMasterDataCache();
  ExamMemory.clearVolatileMemory();
  QueueEngine._disarmZombieKiller();
});

// ============================================================================
// NHÓM 1: CỨU HỘ 2 TẦNG NGẪU NHIÊN KHÔNG LẶP (`fallbackHistoryUtils.js`)
// ============================================================================
describe('Nhóm 1: Động cơ Cứu hộ 2 Tầng Không Lặp (fallbackHistoryUtils)', () => {
  it('1.1. Ưu tiên 1a (active_cards) loại bỏ thẻ _isRescued và khử trùng NFC', () => {
    const res = resolveUserDeckFallbackPool({
      cards: [
        { term: 'Apple', definition: 'Quả táo' },
        { term: '  apple ', definition: 'Trùng hoa thường' },
        { term: 'Banana', definition: 'Quả chuối', _isRescued: true },
        { term: 'Orange', definition: 'Quả cam' }
      ],
      lang: 'en',
      dataMode: 'vocab',
      level: ['en_level_4'],
      minCount: 1
    });

    expect(res.source).toBe('active_cards');
    expect(res.isSufficient).toBe(true);
    expect(res.items.map((c) => c.term)).toEqual(['Apple', 'Orange']);
  });

  it('1.2. Ưu tiên 1b (master_mirror): Khi bộ lọc Learn là 0/0, đọc RAM Mirror 0ms đúng cấp độ level[]', () => {
    setMasterDataCache('fc_master_data_en_sentence', {
      en_level_1: [{ term: 'I like cats.', definition: 'Tôi thích mèo.' }],
      en_level_4: [
        { term: 'We visited our grandparents last weekend.', definition: 'Chúng tôi đã thăm ông bà.' },
        { term: 'She is good at playing chess.', definition: 'Cô ấy giỏi chơi cờ.' }
      ],
      en_level_9: [{ term: 'Notwithstanding the caveats, it prevailed.', definition: 'Mặc dù có lưu ý.' }]
    });

    const res = resolveUserDeckFallbackPool({
      cards: [],
      lang: 'en',
      dataMode: 'sentence',
      level: ['en_level_4'],
      minCount: 1
    });

    expect(res.source).toBe('master_mirror');
    expect(res.isSufficient).toBe(true);
    expect(res.items).toHaveLength(2);
    expect(res.items.map((c) => c.term)).toEqual([
      'We visited our grandparents last weekend.',
      'She is good at playing chess.'
    ]);
  });

  it('1.3. Shuffle-Bag đi trọn 100% 1 lượt không lặp, sau đó tự reset và kích hoạt Boundary Anti-Repeat', () => {
    const candidates = [
      { term: 'Card_1' },
      { term: 'Card_2' },
      { term: 'Card_3' },
      { term: 'Card_4' },
      { term: 'Card_5' }
    ];

    /** @type {string[]} */
    const round1Terms = [];
    let lastResult = null;
    for (let i = 0; i < candidates.length; i += 1) {
      lastResult = pickNonRepeatingFallbackItems({
        candidates,
        count: 1,
        tier: 'deck',
        gameType: 'fillblank',
        lang: 'en',
        scope: 'en_level_4'
      });
      expect(lastResult.items).toHaveLength(1);
      round1Terms.push(lastResult.items[0].term);
    }

    // Đủ 5 phần tử độc nhất trong Vòng 1 và tự reset sang Vòng 2 sau phần tử thứ 5
    expect(new Set(round1Terms).size).toBe(5);
    expect(lastResult?.didResetCycle).toBe(true);
    expect(lastResult?.round).toBe(2);
    expect(lastResult?.remainingInCycle).toBe(5);

    // Kiểm chứng Boundary Anti-Repeat lặp lại 15 lần: câu đầu vòng mới không bao giờ trùng câu cuối vòng cũ
    let previousLastTerm = round1Terms[round1Terms.length - 1];
    for (let cycle = 0; cycle < 15; cycle += 1) {
      const firstOfNextRound = pickNonRepeatingFallbackItems({
        candidates,
        count: 1,
        tier: 'deck',
        gameType: 'fillblank',
        lang: 'en',
        scope: 'en_level_4'
      });
      expect(firstOfNextRound.items[0].term).not.toBe(previousLastTerm);

      // Chạy nốt 4 câu còn lại để kết thúc vòng hiện tại
      let tailTerm = firstOfNextRound.items[0].term;
      for (let step = 1; step < candidates.length; step += 1) {
        const res = pickNonRepeatingFallbackItems({
          candidates,
          count: 1,
          tier: 'deck',
          gameType: 'fillblank',
          lang: 'en',
          scope: 'en_level_4'
        });
        tailTerm = res.items[0].term;
      }
      previousLastTerm = tailTerm;
    }
  });

  it('1.4. Rút đa thẻ lẻ cuối vòng (count=3 trên 5 ứng viên) không sót, không trùng & nén khóa FNV-1a', () => {
    const candidates = [
      { term: 'This is a very long English sentence number one for hashing test.' },
      { term: 'This is a very long English sentence number two for hashing test.' },
      { term: 'This is a very long English sentence number three for hashing test.' },
      { term: 'This is a very long English sentence number four for hashing test.' },
      { term: 'This is a very long English sentence number five for hashing test.' }
    ];

    const key1 = buildFallbackItemKey(candidates[0]);
    expect(key1.startsWith('h_')).toBe(true);
    expect(key1.length).toBeLessThan(20);

    const batch1 = pickNonRepeatingFallbackItems({
      candidates,
      count: 3,
      tier: 'rescue',
      gameType: 'match',
      lang: 'en',
      scope: 'en_level_4'
    });
    expect(batch1.items).toHaveLength(3);
    expect(new Set(batch1.pickedKeys).size).toBe(3);
    expect(batch1.didResetCycle).toBe(false);
    expect(batch1.remainingInCycle).toBe(2);

    const batch2 = pickNonRepeatingFallbackItems({
      candidates,
      count: 3,
      tier: 'rescue',
      gameType: 'match',
      lang: 'en',
      scope: 'en_level_4'
    });
    expect(batch2.items).toHaveLength(3);
    expect(new Set(batch2.pickedKeys).size).toBe(3);
    expect(batch2.didResetCycle).toBe(true);
    expect(batch2.round).toBe(2);

    // Toàn bộ 5 ứng viên đều đã xuất hiện sau 2 lượt rút
    const unionKeys = new Set([...batch1.pickedKeys, ...batch2.pickedKeys]);
    expect(unionKeys.size).toBe(5);

    const savedRaw = localStorage.getItem(FALLBACK_HISTORY_STORAGE_KEY);
    expect(savedRaw).toBeTruthy();
  });
});

// ============================================================================
// NHÓM 2: CHUẨN HÓA CEFR 9 CẤP (`Level 4 = A2`), SCHEMA & PROMPT `fill_blank`
// ============================================================================
describe('Nhóm 2: Đồng bộ CEFR 9 cấp (Level 4 = A2) & Schema/Prompt FillBlank', () => {
  it('2.1. ExamProfiles & aiFactoryUtils khóa cứng en_level_4 = A2 (Discovery / Lớp 6-7)', () => {
    expect(ExamProfiles.getCefrLevel('en_level_4')).toBe('A2 (Discovery / Lớp 6-7)');
    expect(ExamProfiles.getCefrLevel('level_4_discovery_basic')).toBe(
      'A2 (Discovery / Lớp 6-7)'
    );
    expect(ExamProfiles.getCefrLevel('en_level_6')).toContain('B1');
    expect(resolveCefrLevel('en_level_4', 'en')).toBe('A2 (Discovery / Lớp 6-7)');
    expect(resolveCefrLevel('level_4_discovery_basic', 'en')).toBe(
      'A2 (Discovery / Lớp 6-7)'
    );

    localStorage.setItem('fc_ai_config', JSON.stringify({ loadingTime: 20 }));
    expect(resolveDynamicTimeout(25000)).toBe(23000);
  });

  it('2.2. microPrompts diệt bẫy chuỗi con (a1p -> 3, pre_a1 -> 1) và khớp 9 bậc CEFR', () => {
    expect(_getLevelWeight('pre_a1')).toBe(1);
    expect(_getLevelWeight('a1')).toBe(2);
    expect(_getLevelWeight('a1p')).toBe(3);
    expect(_getLevelWeight('a1+')).toBe(3);
    expect(_getLevelWeight('en_level_4')).toBe(4);
    expect(_getLevelWeight('a2')).toBe(4);
    expect(_getLevelWeight('a2p')).toBe(5);
    expect(_getLevelWeight('b1')).toBe(6);
    expect(_getLevelWeight('b1p')).toBe(7);
    expect(_getLevelWeight('b2')).toBe(8);
    expect(_getLevelWeight('c1')).toBe(9);
  });

  it('2.3. pedagogyEngine tách en_level_4 (A2) khỏi nhãn B1 / Hiện tại hoàn thành', () => {
    const rule = IoeDataEngine.getPedagogyMatrixRule('en_level_4', 'en');
    expect(rule.example).toContain('A2');
    expect(rule.example).toContain('CẤM Hiện tại hoàn thành');
    const clozeRule = IoeDataEngine.getMicroTierClozeRule(
      'en',
      'sentence',
      'en_level_4'
    );
    expect(clozeRule).toContain('A2');
    expect(clozeRule).toContain('TUYỆT ĐỐI CẤM');
  });

  it('2.4. aiFactorySchemas & aiFactoryPrompts bắt buộc distractors + explanation và xóa neo B1', () => {
    const schema = getForgeMasterSchema(
      'context',
      'fill_blank',
      'sentence',
      'en_level_4',
      'en'
    );
    expect(schema).toBeTruthy();
    expect(schema?.required).toContain('distractors');
    expect(schema?.required).toContain('explanation');
    expect(schema?.properties?.explanation).toBeTruthy();

    const prompt = buildForgeSystemPrompt(
      'context',
      'fill_blank',
      'en_level_4',
      'en',
      'Daily Life & Leisure',
      'sentence'
    );
    expect(prompt).toContain("('A2 (Discovery / Lớp 6-7)')");
    expect(prompt).not.toContain("(ví dụ: 'B1')");
    expect(prompt).toContain("'explanation'");
  });
});

// ============================================================================
// NHÓM 3: DIỆT TRÙNG GIẢ `examMemory` & PHÂN TẦNG `ensureFillBlankDistractors`
// ============================================================================
describe('Nhóm 3: ExamMemory (Ver 1.1) & ExamLanguageGuard (Ver 1.1)', () => {
  it('3.1. Không báo trùng giả chéo giữa từ đơn và câu văn dài trong lịch sử', () => {
    const history = [
      'She likes to play football with her friends in the park every afternoon.'
    ];
    expect(ExamMemory._isDuplicate(['play'], history)).toBe(false);
    expect(ExamMemory._isDuplicate(['football'], history)).toBe(false);
    expect(ExamMemory._isDuplicate(['with'], history)).toBe(false);
    // Câu văn trùng thật vẫn phải bị chặn
    expect(
      ExamMemory._isDuplicate(
        ['She likes to play football with her friends in the park every afternoon.'],
        history
      )
    ).toBe(true);
  });

  it('3.2. fill_blank trích câu hoàn chỉnh để chống lặp và miễn từ chức năng phổ thông (in/on/at)', () => {
    const q1 = {
      displaySentence: 'She is interested [__________] music.',
      targetWord: 'in'
    };
    const terms1 = ExamMemory._extractTermsToCheck(q1, 'ioe_fill_blank');
    expect(terms1).toEqual(['She is interested in music.']);

    ExamMemory._syncMemory(q1, 'ioe_fill_blank');
    // Câu khác dùng cùng giới từ 'in' KHÔNG bị trùng giả
    const q2 = {
      displaySentence: 'He lives [__________] Hanoi with his family.',
      targetWord: 'in'
    };
    const terms2 = ExamMemory._extractTermsToCheck(q2, 'ioe_fill_blank');
    expect(ExamMemory._isDuplicate(terms2, [])).toBe(false);
    // Nhưng chính câu q1 lặp lại phải bị phát hiện trùng
    expect(ExamMemory._isDuplicate(terms1, [])).toBe(true);
  });

  it('3.3. ensureFillBlankDistractors phân tầng cấp độ A2 (không nhét however/although)', () => {
    const d1 = ensureFillBlankDistractors([], 'visited', 'en', [], 'en_level_4');
    expect(d1).toHaveLength(3);
    expect(d1).not.toContain('however');
    expect(d1).not.toContain('although');

    const dPrep = ensureFillBlankDistractors([], 'in', 'en', [], 'en_level_4');
    expect(dPrep).toHaveLength(3);
    expect(dPrep.every((w) => ['on', 'at', 'with', 'from', 'to'].includes(w))).toBe(
      true
    );
  });
});

// ============================================================================
// NHÓM 4: XOAY KEY KHỎE KHÔNG KHÓA OAN CẢ KHO (`geminiApi.js Ver 2.1`)
// ============================================================================
describe('Nhóm 4: GeminiApi (Ver 2.1) — Xoay Key khỏe khi 1 Key dính 429 RPM', () => {
  it('4.1. Key 1 dính 429 RPM -> chỉ phạt Key 1 và xoay ngay sang Key 2 khỏe (0 GLOBAL_PAUSE)', async () => {
    const key1 = 'AIzaTestKeyOne_1111111111';
    const key2 = 'AIzaTestKeyTwo_2222222222';
    localStorage.setItem('fc_apikey_pool', JSON.stringify([key1, key2]));
    localStorage.setItem('fc_key_pointer', '0');

    const fetchMock = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes(key1)) {
        return createMockJsonResponse(429, {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Quota exceeded: rate limit per minute (RPM)'
          }
        });
      }
      return createMockJsonResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        usageMetadata: { totalTokenCount: 33 }
      });
    });
    globalThis.fetch = /** @type {any} */ (fetchMock);

    const res = await callGeminiApi('ping', null, null, {
      skipPostDelay: true,
      timeoutMs: 10000
    });

    expect(res.text).toBe('{"ok":true}');
    expect(res._tokenUsage?.totalTokenCount).toBe(33);
    expect(isGlobalPaused()).toBe(false);

    const cooldowns = getPersistentCooldowns();
    expect(cooldowns[key1]?.expireAt).toBeGreaterThan(Date.now() + 60 * 1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('4.2. CHỈ kích hoạt GLOBAL_PAUSE (15s) khi TẤT CẢ Key khả dụng cùng dính 429 RPM', async () => {
    const key1 = 'AIzaTestKeyOne_3333333333';
    const key2 = 'AIzaTestKeyTwo_4444444444';
    localStorage.setItem('fc_apikey_pool', JSON.stringify([key1, key2]));
    localStorage.setItem('fc_key_pointer', '0');

    const fetchMock = vi.fn(async () =>
      createMockJsonResponse(429, {
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          message: 'Rate limit exceeded per minute (RPM)'
        }
      })
    );
    globalThis.fetch = /** @type {any} */ (fetchMock);

    await expect(
      callGeminiApi('ping', null, null, { skipPostDelay: true, timeoutMs: 10000 })
    ).rejects.toThrow(/Spam 429|GLOBAL_PAUSE/i);

    expect(isGlobalPaused()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// ============================================================================
// NHÓM 5: BĂNG ĐẠN AI TINH KHIẾT (`QueueEngine` + `fillBlankTaskFactory`) & FACADE
// ============================================================================
describe('Nhóm 5: Băng đạn AI Tinh khiết, Cứu hộ 2 Tầng FillBlank & Facade GameAlgoEngine', () => {
  it('5.1. QueueEngine (strictAiOnly: true) lọc bỏ tuyệt đối đạn _isRescued và hỗ trợ pop({ skipMaintain: true })', async () => {
    let calls = 0;
    const coord = QueueEngine.createQueueCoordinator(
      async () => {
        calls += 1;
        return [
          { id: 'rescued_bad', isAiGenerated: false, _isRescued: true },
          { id: 'ai_clean', isAiGenerated: true, _isRescued: false }
        ];
      },
      1,
      { strictAiOnly: true }
    );

    await coord.maintain(false, 5000, true);
    expect(coord.length()).toBe(1);
    const popped = coord.pop({ skipMaintain: true });
    expect(popped?.id).toBe('ai_clean');
    expect(calls).toBe(1);

    coord.destroy();
  });

  it('5.2. fetchFillBlankTask (ai_pure) chặn RetryBag _isRescued và ném lỗi khi thiếu Key (không nhét Fallback)', async () => {
    const ctx = {
      configRef: {
        current: {
          sourceMode: 'ai_pure',
          effectiveAiMode: true,
          lang: 'en',
          safeLang: 'en',
          level: ['en_level_4'],
          apiKey: ''
        }
      },
      enrichedCardsRef: { current: [] },
      deckRef: { current: [] },
      globalRetryBagRef: {
        current: {
          fillblank: [
            {
              term: 'Rescued sentence',
              targetWord: 'Rescued',
              displaySentence: '[__________] sentence',
              isAiGenerated: false,
              _isRescued: true
            }
          ]
        }
      }
    };

    await expect(fetchFillBlankTask(ctx)).rejects.toThrow(/API Key/i);
  });

  it('5.3. getJitFallbackFillQuestion ưu tiên Bộ thẻ người dùng (_rescueSource="deck") trước Kho cứu hộ ("fallback_bank")', () => {
    // Ca A: Có bộ thẻ người dùng -> Tầng 1 ('deck')
    const deckCtx = {
      configRef: {
        current: {
          sourceMode: 'ai_pure',
          lang: 'en',
          safeLang: 'en',
          dataMode: 'sentence',
          level: ['en_level_4']
        }
      },
      enrichedCardsRef: {
        current: [
          { term: 'My sister reads books every evening.', definition: 'Chị tôi đọc sách mỗi tối.' },
          { term: 'They walked to the museum yesterday.', definition: 'Họ đã đi bộ tới bảo tàng.' }
        ]
      },
      deckRef: { current: [] },
      globalRetryBagRef: { current: null }
    };

    const qDeck1 = getJitFallbackFillQuestion(deckCtx);
    const qDeck2 = getJitFallbackFillQuestion(deckCtx);
    expect(qDeck1._isRescued).toBe(true);
    expect(qDeck1._rescueSource).toBe('deck');
    expect(qDeck2._rescueSource).toBe('deck');
    expect(qDeck1.origin?.term).not.toBe(qDeck2.origin?.term);

    // Ca B: Bộ thẻ trống (0/0) -> Tầng 2 ('fallback_bank') không lặp
    const emptyCtx = {
      ...deckCtx,
      enrichedCardsRef: { current: [] }
    };
    const qFb1 = getJitFallbackFillQuestion(emptyCtx);
    const qFb2 = getJitFallbackFillQuestion(emptyCtx);
    expect(qFb1._isRescued).toBe(true);
    expect(qFb1._rescueSource).toBe('fallback_bank');
    expect(qFb2._rescueSource).toBe('fallback_bank');
    expect(qFb1.displaySentence).not.toBe(qFb2.displaySentence);
  });

  it('5.4. GameAlgoEngine (Ver 2.1) chuyển tiếp đủ 7 tham số ai_mask (card) & 9 tham số ai_generateOptions (hardMode)', async () => {
    const maskSpy = vi
      .spyOn(GameAiEngine, 'ai_mask')
      .mockResolvedValue(/** @type {any} */ ({ ok: true }));
    const optSpy = vi
      .spyOn(GameAiEngine, 'ai_generateOptions')
      .mockResolvedValue(/** @type {any} */ ([]));

    const sampleCard = { term: 'He ran quickly.', grammar_type: ['eng_a2_adv_of_manner'] };
    await GameAlgoEngine.ClozeEngine.ai_mask(
      sampleCard.term,
      'Anh ấy chạy nhanh.',
      'en',
      'AIzaFakeKey123456',
      'en_level_4',
      'Daily Life',
      sampleCard
    );
    expect(maskSpy).toHaveBeenCalledWith(
      sampleCard.term,
      'Anh ấy chạy nhanh.',
      'en',
      'AIzaFakeKey123456',
      'en_level_4',
      'Daily Life',
      sampleCard
    );

    await GameAlgoEngine.OptionsEngine.ai_generateOptions(
      sampleCard,
      'en',
      'sentence',
      'AIzaFakeKey123456',
      3,
      'en_level_4',
      'Daily Life',
      true,
      true
    );
    expect(optSpy).toHaveBeenCalledWith(
      sampleCard,
      'en',
      'sentence',
      'AIzaFakeKey123456',
      3,
      'en_level_4',
      'Daily Life',
      true,
      true
    );
  });
});