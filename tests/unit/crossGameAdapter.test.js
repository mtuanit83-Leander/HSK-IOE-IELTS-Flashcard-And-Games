// ============================================================================
// FILE: tests/unit/crossGameAdapter.test.js
// NGUỒN GỐC: Kiểm thử Đơn vị (Unit Test — Phase 2A · $0 Token)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 31/12/2026 - 23:05 (GMT+7)
// NHIỆM VỤ: Bộ 22 ca kiểm thử đơn vị ($0 Token) xác minh toàn diện Phase 2A:
//           - Suite 1 (4 ca): Biến hình Kho `sentence` -> FillBlank (cả Địa Ngục
//             `openClozeSafe`), SpotMistake (bóc ngoặc `(for)` + Casing Parity),
//             Scramble (bóc `"went (go)"` + `parts[]` & `noiseWords`), Quiz (Câu).
//           - Suite 2 (5 ca): Biến hình Kho `vocab` -> Quiz (Từ) 2 chiều `askMode`,
//             Match (`shuffleNoAdjacent` + `canPlay`/`playableRounds`), ImageQuiz
//             (chặn CJK/VI/URL rác), OddOneOut, Pronunciation (`words[4]` & `autoVault`).
//           - Suite 3 (3 ca): Liên thông `Listening` <-> `Reading` trên Kho `cocoon`
//             (`listeningEligible`, giữ thứ tự `TFNG`, đồng bộ `countAvailable`).
//           - Suite 4 (3 ca): `resolveFillBlankConfig` (4 mã `sourceMode` + Resume),
//             `normalizeFillBlankQuestion` + `extractCleanBaseCardsFromQueue` và
//             chặn re-harvest câu `_fromQuestionBank` trong `buildFillBlankHarvestPayload`.
//           - Suite 5 (3 ca): `fetchFillBlankTask` chế độ `bank_only` (0ms, chống
//             trùng prefetch, quay vòng sạch, cứu hộ khi kho rỗng) & chặn `RetryBag`
//             hồi sinh câu đã `removeAndBlacklist` (D2/E11).
//           - Suite 6 (4 ca): Hybrid Waterfall 3 Tầng (`bank_hybrid`) — Tầng 1 đề
//             mới -> Tầng 2 AI 1-Shot + khóa dội ngược Auto-Vault (`D1/E10`) ->
//             Tầng 3 LRP khi lỗi mạng/thiếu Key & xóa vĩnh viễn sau Blacklist.
// ============================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { InstantDedupLedger } from '../../src/engines/bank/instantDedupLedger.js';
import { QuestionBankStore } from '../../src/engines/bank/questionBankStore.js';
import { CrossGameAdapter } from '../../src/engines/bank/crossGameAdapter.js';
import { ExamEngine } from '../../src/engines/exam/index.js';
import {
  resolveFillBlankConfig,
  normalizeFillBlankQuestion,
  buildFillBlankHarvestPayload,
  extractCleanBaseCardsFromQueue
} from '../../src/features/games/fillblank/fillBlankUtils.js';
import { fetchFillBlankTask } from '../../src/features/games/fillblank/fillBlankTaskFactory.js';

/**
 * Tạo ngữ cảnh chuẩn tối giản cho `fetchFillBlankTask` phục vụ kiểm thử đơn vị.
 * @param {Record<string, any>} configOverride
 * @param {Record<string, any>} [extra={}]
 */
const createFactoryCtx = (configOverride = {}, extra = {}) => ({
  configRef: {
    current: {
      lang: 'en',
      safeLang: 'en',
      level: ['en_level_4'],
      safeLevelString: 'en_level_4',
      topic: 'General',
      dataMode: 'sentence',
      sourceMode: 'bank_only',
      difficulty: 'easy',
      contentTiers: ['middle'],
      contentTier: 'middle',
      grammarFocusId: 'auto',
      apiKey: '',
      ...configOverride
    }
  },
  enrichedCardsRef: { current: extra.cards || [] },
  deckRef: { current: extra.deck || [] },
  globalRetryBagRef: { current: extra.retryBag || null },
  sessionBankServedIdsRef: { current: extra.servedIds || new Set() },
  sessionBankServedHashesRef: { current: extra.servedHashes || new Set() },
  cardMaskTierCursorRef: { current: 0 },
  historyQueueRef: { current: [] },
  isInitializingRef: { current: false },
  showToast: extra.showToast || vi.fn(),
  harvestSafe: extra.harvestSafe || vi.fn(() => true)
});

beforeEach(() => {
  InstantDedupLedger.resetMemory();
  QuestionBankStore.resetMemory();
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ============================================================================
// SUITE 1: BIẾN HÌNH KHO `sentence` (4 CA)
// ============================================================================
describe('Suite 1: CrossGameAdapter — Biến hình Kho sentence (FillBlank, SpotMistake, Scramble, Quiz Câu)', () => {
  it('1.1 FillBlank chuẩn & Địa Ngục (openClozeSafeOnly) đồng bộ 1:1 countAvailable <-> adaptFromBank', () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'sent_normal_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          grammarTopicId: 'en4_m_past_simple',
          grammarLabel: 'Thì Quá khứ đơn',
          blankSentence: 'They [__________] to the museum yesterday.',
          targetWord: 'went',
          distractors: ['go', 'going', 'goes'],
          translation: 'Họ đã đi bảo tàng hôm qua.',
          explanation: 'Dấu hiệu quá khứ yesterday nên chia quá khứ đơn went.',
          openClozeSafe: false
        },
        {
          id: 'sent_hell_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          grammarTopicId: 'en4_m_past_simple',
          grammarLabel: 'Thì Quá khứ đơn',
          blankSentence: 'She [__________] (go) home early last night.',
          targetWord: 'went',
          distractors: ['go', 'gone', 'goes'],
          translation: 'Cô ấy về nhà sớm tối qua.',
          explanation: 'Có last night nên chia động từ go sang quá khứ đơn went.',
          openClozeSafe: true
        }
      ],
      { source: 'excel' }
    );

    const normalStats = CrossGameAdapter.countAvailable({
      gameType: 'fillblank',
      lang: 'en',
      levels: ['en_level_4'],
      contentTiers: ['middle'],
      difficulty: 'easy'
    });
    expect(normalStats.total).toBe(2);
    expect(normalStats.unplayed).toBe(2);
    expect(normalStats.canPlay).toBe(true);

    const hellStats = CrossGameAdapter.countAvailable({
      gameType: 'fillblank',
      lang: 'en',
      levels: ['en_level_4'],
      contentTiers: ['middle'],
      difficulty: 'hell'
    });
    expect(hellStats.total).toBe(1);

    const hellItems = CrossGameAdapter.adaptFromBank({
      gameType: 'fillblank',
      lang: 'en',
      levels: ['en_level_4'],
      contentTiers: ['middle'],
      difficulty: 'hell'
    });
    expect(hellItems).toHaveLength(1);
    expect(hellItems[0]._bankItemId).toBe('sent_hell_1');
    expect(hellItems[0]._fromQuestionBank).toBe(true);
    expect(hellItems[0]._bankType).toBe('sentence');
    expect(hellItems[0]._bankSource).toBe('excel');
    expect(hellItems[0].isAiGenerated).toBe(false);
    expect(hellItems[0].openClozeSafe).toBe(true);
  });

  it('1.2 SpotMistake biến hình từ FillBlank: bóc ngoặc Open-Cloze (E1) & Casing Parity đầu câu (E3)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'sent_spot_start',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: '[__________] (does) your brother play football on Sundays?',
          targetWord: 'Does',
          distractors: ['do', 'is', 'are'],
          translation: 'Anh trai bạn có chơi bóng đá vào Chủ nhật không?',
          explanation: 'Chủ ngữ số ít your brother dùng trợ động từ Does ở đầu câu hỏi.'
        }
      ],
      { source: 'sheet' }
    );

    const spot = CrossGameAdapter.adaptOne({
      gameType: 'spotmistake',
      lang: 'en',
      levels: ['en_level_4']
    });

    expect(spot).not.toBeNull();
    expect(spot._fromQuestionBank).toBe(true);
    expect(spot.correction).toBe('Does');
    expect(spot.wrongSentence).not.toContain('(does)');
    // Đầu câu EN bắt buộc viết hoa chữ cái đầu (Do / Is / Are)
    expect(/^[A-Z]/.test(spot.wrongWord)).toBe(true);
    expect(spot.wrongSentence.startsWith(spot.wrongWord)).toBe(true);
  });

  it('1.3 Scramble biến hình từ câu Địa Ngục: bóc ngoặc "went (go)" (D4/E2) & xuất parts[] + noiseWords (N1)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'sent_scramble_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'high',
          blankSentence: 'She [__________] (go) home early yesterday.',
          fullSentence: 'She went (go) home early yesterday.',
          targetWord: 'went',
          distractors: ['swimming', 'quickly', 'tomorrow'],
          translation: 'Cô ấy đã về nhà sớm hôm qua.',
          explanation: 'Động từ quá khứ đơn của go là went khi đi với yesterday.'
        }
      ],
      { source: 'ai' }
    );

    const scramble = CrossGameAdapter.adaptOne({
      gameType: 'scramble',
      lang: 'en',
      levels: ['en_level_4'],
      hardMode: true
    });

    expect(scramble).not.toBeNull();
    expect(scramble.term).toBe('She went home early yesterday.');
    expect(scramble.term).not.toContain('(go)');
    expect(scramble.origin.term).toBe('She went home early yesterday.');
    expect(Array.isArray(scramble.parts)).toBe(true);
    expect(scramble.parts).toContain('went');
    expect(scramble.parts).not.toContain('go');
    expect(scramble.noiseWords.length).toBeGreaterThan(0);
    expect(scramble.noiseWords.length).toBeLessThanOrEqual(2);
    expect(scramble.parts.length).toBe(5 + scramble.noiseWords.length);
  });

  it('1.4 Quiz (Câu) khóa askMode/optionsLang & kiểm soát biến hình fill_blank qua includeFillBlankAsGrammarMcq (D7/E4)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'sent_fb_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'He is good [__________] playing chess.',
          targetWord: 'at',
          distractors: ['in', 'on', 'for'],
          translation: 'Cậu ấy giỏi chơi cờ vua.',
          explanation: 'Cấu trúc cố định be good at + V-ing diễn tả giỏi việc gì.'
        },
        {
          id: 'sent_mcq_def',
          originType: 'sentence_mcq',
          level: 'en_level_4',
          contentTier: 'middle',
          askMode: 'def',
          optionsLang: 'en',
          fullSentence: 'I have lived here for three years.',
          translation: 'Tôi đã sống ở đây được ba năm.',
          distractors: [
            'I live here yesterday.',
            'I am living here last year.',
            'I lived here tomorrow.'
          ],
          explanation: 'Thì Hiện tại hoàn thành với for three years.'
        }
      ],
      { source: 'ai' }
    );

    // Chiều term mặc định: cho phép fill_blank biến hình thành Grammar Cloze MCQ
    const termQuiz = CrossGameAdapter.adaptOne({
      gameType: 'quiz',
      dataMode: 'sentence',
      lang: 'en',
      levels: ['en_level_4'],
      askMode: 'term'
    });
    expect(termQuiz).not.toBeNull();
    expect(termQuiz.questionStyle).toBe('grammar_cloze_mcq');
    expect(termQuiz.options).toHaveLength(4);
    expect(termQuiz.options[termQuiz.correctIndex].text).toBe('at');
    expect(termQuiz.question).toBeDefined();
    expect(termQuiz.origin).toBeDefined();

    // Tắt biến hình fill_blank -> countAvailable về 0 ở chiều term (vì sentence_mcq là chiều def)
    const strictTermStats = CrossGameAdapter.countAvailable({
      gameType: 'quiz',
      dataMode: 'sentence',
      lang: 'en',
      levels: ['en_level_4'],
      askMode: 'term',
      includeFillBlankAsGrammarMcq: false
    });
    expect(strictTermStats.total).toBe(0);

    // Chiều def: chỉ lấy đúng câu sentence_mcq chiều def (optionsLang === 'en')
    const defQuiz = CrossGameAdapter.adaptOne({
      gameType: 'quiz',
      dataMode: 'sentence',
      lang: 'en',
      levels: ['en_level_4'],
      askMode: 'def'
    });
    expect(defQuiz).not.toBeNull();
    expect(defQuiz._bankItemId).toBe('sent_mcq_def');
    expect(defQuiz.options[defQuiz.correctIndex].text).toBe(
      'I have lived here for three years.'
    );
  });
});

// ============================================================================
// SUITE 2: BIẾN HÌNH KHO `vocab` (5 CA)
// ============================================================================
describe('Suite 2: CrossGameAdapter — Biến hình Kho vocab (Quiz Từ, Match, ImageQuiz, OddOneOut, Pronunciation)', () => {
  it('2.1 Quiz (Từ) bọc chuẩn { question, options, origin } và khóa cứng 2 chiều askMode (E4)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'voc_term_1',
          subType: 'vocab_mcq',
          level: 'en_level_4',
          askMode: 'term',
          optionsLang: 'vi',
          target: 'library',
          definition: 'thư viện',
          distractors: ['bệnh viện', 'công viên', 'nhà bếp'],
          explanation: 'library nghĩa là thư viện.'
        },
        {
          id: 'voc_def_1',
          subType: 'vocab_mcq',
          level: 'en_level_4',
          askMode: 'def',
          optionsLang: 'en',
          target: 'hospital',
          definition: 'bệnh viện',
          distractors: ['library', 'airport', 'kitchen'],
          explanation: 'hospital nghĩa là bệnh viện.'
        }
      ],
      { source: 'excel' }
    );

    const qTerm = CrossGameAdapter.adaptOne({
      gameType: 'quiz',
      dataMode: 'vocab',
      lang: 'en',
      levels: ['en_level_4'],
      askMode: 'term'
    });
    expect(qTerm._bankItemId).toBe('voc_term_1');
    expect(qTerm.optionsLang).toBe('vi');
    expect(qTerm.options[qTerm.correctIndex].text).toBe('thư viện');
    expect(qTerm.question.term).toBe('library');
    expect(qTerm.origin.term).toBe('library');

    const qDef = CrossGameAdapter.adaptOne({
      gameType: 'quiz',
      dataMode: 'vocab',
      lang: 'en',
      levels: ['en_level_4'],
      askMode: 'def'
    });
    expect(qDef._bankItemId).toBe('voc_def_1');
    expect(qDef.optionsLang).toBe('en');
    expect(qDef.options[qDef.correctIndex].text).toBe('hospital');
  });

  it('2.2 Match gom 5 cặp, trộn shuffleNoAdjacentTraps (N1) & báo canPlay=false khi < minPairs (D6/E8)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        { id: 'm1', subType: 'match', level: 'en_level_2', target: 'apple', definition: 'quả táo', distractors: ['aple'] },
        { id: 'm2', subType: 'match', level: 'en_level_2', target: 'banana', definition: 'quả chuối', distractors: ['bananna'] }
      ],
      { source: 'excel' }
    );

    const insufficientStats = CrossGameAdapter.countAvailable({
      gameType: 'match',
      dataMode: 'vocab',
      lang: 'en',
      levels: ['en_level_2'],
      minPairs: 3
    });
    expect(insufficientStats.total).toBe(2);
    expect(insufficientStats.canPlay).toBe(false);
    expect(insufficientStats.playableRounds).toBe(0);
    expect(
      CrossGameAdapter.adaptOne({
        gameType: 'match',
        dataMode: 'vocab',
        lang: 'en',
        levels: ['en_level_2'],
        minPairs: 3
      })
    ).toBeNull();

    // Bổ sung đủ 5 cặp kèm distractors để kiểm tra Hard Mode + shuffleNoAdjacent
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        { id: 'm3', subType: 'match', level: 'en_level_2', target: 'orange', definition: 'quả cam', distractors: ['oranje'] },
        { id: 'm4', subType: 'match', level: 'en_level_2', target: 'grape', definition: 'quả nho', distractors: ['graep'] },
        { id: 'm5', subType: 'match', level: 'en_level_2', target: 'mango', definition: 'quả xoài', distractors: ['manggo'] }
      ],
      { source: 'excel' }
    );

    const okStats = CrossGameAdapter.countAvailable({
      gameType: 'match',
      dataMode: 'vocab',
      lang: 'en',
      levels: ['en_level_2'],
      minPairs: 3,
      pairsCount: 5
    });
    expect(okStats.canPlay).toBe(true);
    expect(okStats.playableRounds).toBe(1);

    const board = CrossGameAdapter.adaptOne({
      gameType: 'match',
      dataMode: 'vocab',
      lang: 'en',
      levels: ['en_level_2'],
      pairsCount: 5,
      hardMode: true
    });
    expect(board).not.toBeNull();
    expect(board.pairs).toHaveLength(5);
    expect(board.leftItems).toHaveLength(5);
    expect(board.traps.length).toBe(2);
    expect(board.rightItems).toHaveLength(7);

    // Xác minh không có 2 ô bẫy isTrap nào đứng liền kề nhau trên rightItems
    let hasAdjacentTraps = false;
    for (let i = 0; i < board.rightItems.length - 1; i += 1) {
      if (board.rightItems[i].isTrap && board.rightItems[i + 1].isTrap) {
        hasAdjacentTraps = true;
      }
    }
    expect(hasAdjacentTraps).toBe(false);
  });

  it('2.3 ImageQuiz chặn tuyệt đối imageKeyword chứa CJK, tiếng Việt, URL thô hoặc "none" (E9)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'img_bad_cjk',
          subType: 'image_quiz',
          level: 'en_level_2',
          target: 'cat',
          definition: 'con mèo',
          imageKeyword: '小猫',
          distractors: ['dog', 'bird', 'fish']
        },
        {
          id: 'img_bad_vi',
          subType: 'image_quiz',
          level: 'en_level_2',
          target: 'dog',
          definition: 'con chó',
          imageKeyword: 'con chó đẹp',
          distractors: ['cat', 'bird', 'fish']
        },
        {
          id: 'img_bad_url',
          subType: 'image_quiz',
          level: 'en_level_2',
          target: 'bird',
          definition: 'con chim',
          imageKeyword: 'https://example.com/bird.png',
          distractors: ['cat', 'dog', 'fish']
        },
        {
          id: 'img_bad_none',
          subType: 'image_quiz',
          level: 'en_level_2',
          target: 'fish',
          definition: 'con cá',
          imageKeyword: 'none',
          distractors: ['cat', 'dog', 'bird']
        },
        {
          id: 'img_good',
          subType: 'image_quiz',
          level: 'en_level_2',
          target: 'bicycle',
          definition: 'xe đạp',
          imageKeyword: 'red bicycle photo',
          distractors: ['bus', 'train', 'boat']
        }
      ],
      { source: 'excel' }
    );

    const stats = CrossGameAdapter.countAvailable({
      gameType: 'imagequiz',
      lang: 'en',
      levels: ['en_level_2']
    });
    expect(stats.total).toBe(1);

    const iq = CrossGameAdapter.adaptOne({
      gameType: 'imagequiz',
      lang: 'en',
      levels: ['en_level_2']
    });
    expect(iq._bankItemId).toBe('img_good');
    expect(iq.imageKeyword).toBe('red bicycle photo');
    expect(typeof iq.image).toBe('string');
    expect(iq.image.length).toBeGreaterThan(10);
    expect(iq.options[iq.correctIndex].text).toBe('bicycle');
  });

  it('2.4 OddOneOut trộn 4 từ từ words[4] và đồng bộ chính xác correctIndex với oddWord', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'odd_1',
          subType: 'odd_one_out',
          level: 'en_level_3',
          target: 'table',
          words: ['apple', 'banana', 'orange', 'table'],
          explanation: 'Ba từ đầu là trái cây, còn table là đồ nội thất.'
        }
      ],
      { source: 'ai' }
    );

    const odd = CrossGameAdapter.adaptOne({
      gameType: 'oddoneout',
      lang: 'en',
      levels: ['en_level_3']
    });
    expect(odd).not.toBeNull();
    expect(odd.words).toHaveLength(4);
    expect(odd.oddWord).toBe('table');
    expect(odd.words[odd.correctIndex]).toBe('table');
  });

  it('2.5 Pronunciation hỗ trợ kép cả đường chuẩn words[4] (ghép 1:1 phonetic) lẫn đường autoVault (words: [], D5/E5)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'pron_words_path',
          subType: 'pronunciation',
          level: 'en_level_5',
          target: 'h*ou*r',
          words: ['h*ou*r', 'h*ou*se', 'm*ou*se', 'cl*ou*d'],
          phonetics: ['/aʊər/', '/haʊs/', '/maʊs/', '/klaʊd/'],
          explanation: 'hour có âm h câm.'
        },
        {
          id: 'pron_autovault_path',
          subType: 'pronunciation',
          level: 'en_level_6',
          target: 'stopp*ed*',
          words: [],
          phonetics: ['/t/', '/d/', '/ɪd/', '/d/'],
          distractors: ['play*ed*', 'clean*ed*', 'lov*ed*'],
          explanation: 'stopped phát âm đuôi -ed là /t/.'
        }
      ],
      { source: 'ai' }
    );

    const p1 = CrossGameAdapter.adaptOne({
      gameType: 'pronunciation',
      lang: 'en',
      levels: ['en_level_5']
    });
    expect(p1).not.toBeNull();
    expect(p1.options).toHaveLength(4);
    expect(p1.options[p1.correctIndex].text).toBe('h*ou*r');
    expect(p1.options[p1.correctIndex].phonetic).toBe('/aʊər/');

    const p2 = CrossGameAdapter.adaptOne({
      gameType: 'pronunciation',
      lang: 'en',
      levels: ['en_level_6']
    });
    expect(p2).not.toBeNull();
    expect(p2.options).toHaveLength(4);
    expect(p2.options[p2.correctIndex].text).toBe('stopp*ed*');
    // Đường autoVault không ghép sai thứ tự phiên âm
    expect(p2.options.every((o) => o.phonetic === '')).toBe(true);
  });
});

// ============================================================================
// SUITE 3: LIÊN THÔNG `Listening` <-> `Reading` TRÊN KHO `cocoon` (3 CA)
// ============================================================================
describe('Suite 3: CrossGameAdapter — Liên thông Listening <-> Reading trên Kho cocoon', () => {
  it('3.1 Listening khóa listeningEligible=true, gắn type="listening" và giữ nguyên thứ tự TFNG (E6)', () => {
    const longWords = Array.from({ length: 145 }, (_, i) => `word${i}`).join(' ');
    QuestionBankStore.saveBatch(
      'en',
      'cocoon',
      [
        {
          id: 'coc_too_long',
          originGame: 'reading',
          level: 'en_level_5',
          passageTitle: 'Long Essay',
          passageText: longWords,
          questions: [
            {
              type: 'mcq',
              prompt: 'What is the passage about?',
              answer: 'Science',
              distractors: ['Art', 'Music', 'Sports']
            }
          ]
        },
        {
          id: 'coc_tfng_ok',
          originGame: 'reading',
          level: 'en_level_5',
          passageTitle: 'Short Notice',
          passageText: 'The school library opens at 8 AM every Monday and closes at 5 PM.',
          passageTranslation: 'Thư viện trường mở lúc 8 giờ sáng mỗi thứ Hai và đóng lúc 5 giờ chiều.',
          questions: [
            {
              type: 'tfng',
              prompt: 'The library opens at 8 AM on Mondays.',
              answer: 'True',
              explanation: 'Đoạn văn nêu rõ opens at 8 AM every Monday.'
            }
          ]
        }
      ],
      { source: 'excel' }
    );

    const listStats = CrossGameAdapter.countAvailable({
      gameType: 'listening',
      lang: 'en',
      levels: ['en_level_5']
    });
    expect(listStats.total).toBe(1);

    const listening = CrossGameAdapter.adaptOne({
      gameType: 'listening',
      lang: 'en',
      levels: ['en_level_5']
    });
    expect(listening._bankItemId).toBe('coc_tfng_ok');
    expect(listening.type).toBe('listening');
    expect(listening.options.map((o) => o.text)).toEqual(['True', 'False', 'Not Given']);
    expect(listening.correctIndex).toBe(0);
  });

  it('3.2 Reading nhận 100% bài originGame === "listening" và chuẩn hóa questionText/correctAnswer (E7)', () => {
    QuestionBankStore.saveBatch(
      'en',
      'cocoon',
      [
        {
          id: 'coc_from_listen',
          originGame: 'listening',
          level: 'en_level_4',
          passageTitle: 'At the Cafe',
          passageText: 'Anna: Would you like some tea? Ben: Yes, green tea please.',
          passageTranslation: 'Anna: Bạn dùng trà nhé? Ben: Vâng, cho tôi trà xanh.',
          questions: [
            {
              type: 'mcq',
              prompt: 'What does Ben want to drink?',
              answer: 'Green tea',
              distractors: ['Coffee', 'Milk', 'Juice'],
              explanation: 'Ben nói green tea please.'
            }
          ]
        }
      ],
      { source: 'ai' }
    );

    const reading = CrossGameAdapter.adaptOne({
      gameType: 'reading',
      lang: 'en',
      levels: ['en_level_4']
    });
    expect(reading).not.toBeNull();
    expect(reading._bankItemId).toBe('coc_from_listen');
    expect(reading.originGame).toBe('listening');
    expect(reading.passage).toContain('green tea please');
    expect(reading.questions).toHaveLength(1);
    expect(reading.questions[0].questionText).toBe('What does Ben want to drink?');
    expect(reading.questions[0].correctAnswer).toBe('Green tea');
    expect(reading.questions[0].options).toContain('Green tea');
  });

  it('3.3 Đồng bộ 1:1 countAvailable (total/unplayed/played) với adaptFromBank sau khi markPlayed', () => {
    QuestionBankStore.saveBatch(
      'zh',
      'cocoon',
      [
        {
          id: 'zh_coc_1',
          originGame: 'listening',
          level: 'zh_level_2',
          passageText: '明天是星期六，我想去公园跑步。',
          questions: [
            { type: 'mcq', prompt: '他明天想去哪儿？', answer: '公园', distractors: ['学校', '医院', '商店'] }
          ]
        },
        {
          id: 'zh_coc_2',
          originGame: 'reading',
          level: 'zh_level_2',
          passageText: '我每天晚上八点看中文书。',
          questions: [
            { type: 'mcq', prompt: '他晚上八点做什么？', answer: '看中文书', distractors: ['睡觉', '做饭', '唱歌'] }
          ]
        }
      ],
      { source: 'excel' }
    );

    const before = CrossGameAdapter.countAvailable({
      gameType: 'reading',
      lang: 'zh',
      levels: ['zh_level_2']
    });
    expect(before.total).toBe(2);
    expect(before.unplayed).toBe(2);
    expect(before.played).toBe(0);

    CrossGameAdapter.markPlayed('zh', 'cocoon', 'zh_coc_1');

    const after = CrossGameAdapter.countAvailable({
      gameType: 'reading',
      lang: 'zh',
      levels: ['zh_level_2']
    });
    expect(after.total).toBe(2);
    expect(after.unplayed).toBe(1);
    expect(after.played).toBe(1);

    // Ưu tiên LRP: câu chưa chơi zh_coc_2 phải được trả ra trước
    const nextPicked = CrossGameAdapter.adaptOne({
      gameType: 'reading',
      lang: 'zh',
      levels: ['zh_level_2']
    });
    expect(nextPicked._bankItemId).toBe('zh_coc_2');
  });
});

// ============================================================================
// SUITE 4: `resolveFillBlankConfig` & `fillBlankUtils` (3 CA)
// ============================================================================
describe('Suite 4: fillBlankUtils — 4 chế độ nguồn, metadata Kho Đề & chặn re-harvest', () => {
  it('4.1 resolveFillBlankConfig bảo toàn đủ 4 mã sourceMode khi khởi tạo & Resume, khóa bank_only offline (E14)', () => {
    const bankOnlyCfg = resolveFillBlankConfig({
      config: { sourceMode: 'bank_only', aiMode: true, difficulty: 'hell', timeLimit: 45 },
      safeLang: 'en'
    });
    expect(bankOnlyCfg.sourceMode).toBe('bank_only');
    expect(bankOnlyCfg.isBankOnly).toBe(true);
    expect(bankOnlyCfg.usesQuestionBank).toBe(true);
    expect(bankOnlyCfg.effectiveAiMode).toBe(false);
    expect(bankOnlyCfg.maxAttempts).toBe(1);
    expect(bankOnlyCfg.effectiveTimeLimit).toBe(15);

    const resumedHybridCfg = resolveFillBlankConfig({
      savedState: {
        config: {
          sourceMode: 'bank_hybrid',
          contentTiers: ['low', 'high'],
          grammarFocusId: 'en4_m_past_simple'
        }
      },
      config: { sourceMode: 'card' },
      safeLang: 'en'
    });
    expect(resumedHybridCfg.sourceMode).toBe('bank_hybrid');
    expect(resumedHybridCfg.isBankHybrid).toBe(true);
    expect(resumedHybridCfg.effectiveAiMode).toBe(true);
    expect(resumedHybridCfg.contentTiers).toEqual(['low', 'high']);
    expect(resumedHybridCfg.grammarFocusId).toBe('en4_m_past_simple');
  });

  it('4.2 normalizeFillBlankQuestion bảo toàn metadata Kho Đề & extractCleanBaseCardsFromQueue trả [] cho bank_*', () => {
    const normalized = normalizeFillBlankQuestion(
      {
        displaySentence: 'We [__________] English every day.',
        targetWord: 'study',
        distractors: ['studies', 'studied', 'studying'],
        hint: 'Chúng tôi học tiếng Anh mỗi ngày.',
        _fromQuestionBank: true,
        _bankItemId: 'qb_en_sen_123',
        _bankType: 'sentence',
        _bankLang: 'en',
        _bankSource: 'sheet',
        _bankExactHash: 'abcdef0123456789',
        openClozeSafe: true,
        isAiGenerated: false
      },
      null,
      'en'
    );

    expect(normalized).not.toBeNull();
    expect(normalized._fromQuestionBank).toBe(true);
    expect(normalized._bankItemId).toBe('qb_en_sen_123');
    expect(normalized._bankType).toBe('sentence');
    expect(normalized._bankSource).toBe('sheet');
    expect(normalized._bankExactHash).toBe('abcdef0123456789');
    expect(normalized.openClozeSafe).toBe(true);

    const mockCoord = {
      getPendingItems: () => [{ origin: { term: 'We study English every day.' } }]
    };
    expect(extractCleanBaseCardsFromQueue(mockCoord, 'bank_only')).toEqual([]);
    expect(extractCleanBaseCardsFromQueue(mockCoord, 'bank_hybrid')).toEqual([]);
    expect(extractCleanBaseCardsFromQueue(mockCoord, 'card')).toHaveLength(1);
  });

  it('4.3 buildFillBlankHarvestPayload chặn tuyệt đối re-harvest câu _fromQuestionBank (E15)', () => {
    const bankQuestion = {
      displaySentence: 'She [__________] to school by bus.',
      targetWord: 'goes',
      hint: 'Cô ấy đi học bằng xe buýt.',
      level: 'en_level_4',
      isAiGenerated: true,
      _isRescued: false,
      _fromQuestionBank: true
    };
    expect(
      buildFillBlankHarvestPayload(bankQuestion, { safeLang: 'en', level: 'en_level_4' })
    ).toBeNull();

    const freshAiQuestion = {
      ...bankQuestion,
      _fromQuestionBank: false,
      grammarLabel: 'Thì Hiện tại đơn',
      contentTier: 'middle'
    };
    const payload = buildFillBlankHarvestPayload(freshAiQuestion, {
      safeLang: 'en',
      level: 'en_level_4'
    });
    expect(payload).not.toBeNull();
    expect(payload.term).toBe('She goes to school by bus.');
    expect(payload.grammar_type).toContain('Thì Hiện tại đơn');
  });
});

// ============================================================================
// SUITE 5: `fetchFillBlankTask` CHẾ ĐỘ `bank_only` & CHỐNG HỒI SINH RETRYBAG (3 CA)
// ============================================================================
describe('Suite 5: fetchFillBlankTask — Chế độ bank_only & Chặn hồi sinh RetryBag', () => {
  it('5.1 bank_only rút đề 0ms không gọi AI, chống trùng prefetch qua sessionBankServedIdsRef và tự quay vòng', async () => {
    const hydrateSpy = vi.spyOn(ExamEngine, 'hydrateQuestion');
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'bo_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'My father [__________] coffee every morning.',
          targetWord: 'drinks',
          distractors: ['drink', 'drank', 'drinking'],
          translation: 'Bố tôi uống cà phê mỗi sáng.',
          explanation: 'Chủ ngữ số ít My father ở hiện tại đơn dùng drinks.'
        },
        {
          id: 'bo_2',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'The children [__________] playing in the yard now.',
          targetWord: 'are',
          distractors: ['is', 'am', 'was'],
          translation: 'Lũ trẻ đang chơi ngoài sân bây giờ.',
          explanation: 'Chủ ngữ số nhiều The children đi với động từ tobe are.'
        }
      ],
      { source: 'excel' }
    );

    const ctx = createFactoryCtx({ sourceMode: 'bank_only' });
    const q1 = await fetchFillBlankTask(ctx);
    const q2 = await fetchFillBlankTask(ctx);
    const q3 = await fetchFillBlankTask(ctx);

    expect(hydrateSpy).not.toHaveBeenCalled();
    expect(q1._fromQuestionBank).toBe(true);
    expect(q2._fromQuestionBank).toBe(true);
    // 2 viên prefetch đầu tiên tuyệt đối không trùng nhau
    expect(q1._bankItemId).not.toBe(q2._bankItemId);
    // Viên thứ 3 tự reset vòng phiên và rút tiếp bình thường từ Kho
    expect(q3._fromQuestionBank).toBe(true);
    expect(['bo_1', 'bo_2']).toContain(q3._bankItemId);
  });

  it('5.2 bank_only khi Kho Đề rỗng rơi mượt về Cứu hộ 2 Tầng (_isRescued=true, 0 gọi AI)', async () => {
    const hydrateSpy = vi.spyOn(ExamEngine, 'hydrateQuestion');
    const ctx = createFactoryCtx({ sourceMode: 'bank_only' });

    const rescued = await fetchFillBlankTask(ctx);
    expect(hydrateSpy).not.toHaveBeenCalled();
    expect(rescued).not.toBeNull();
    expect(rescued._isRescued).toBe(true);
    expect(rescued.targetWord.length).toBeGreaterThan(0);
  });

  it('5.3 Chặn tuyệt đối RetryBag (30%) hồi sinh câu đã removeAndBlacklist (D2/E11)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'bad_retry_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'This broken question [__________] deleted.',
          targetWord: 'was',
          distractors: ['is', 'are', 'were'],
          translation: 'Câu lỗi này đã bị xóa.',
          explanation: 'Câu bị xóa và đưa vào Sổ Đen vĩnh viễn.'
        },
        {
          id: 'good_bank_2',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'Birds [__________] south in the winter.',
          targetWord: 'fly',
          distractors: ['flies', 'flew', 'flying'],
          translation: 'Chim bay về phương nam vào mùa đông.',
          explanation: 'Chủ ngữ số nhiều Birds dùng động từ nguyên mẫu fly.'
        }
      ],
      { source: 'excel' }
    );

    const badItem = QuestionBankStore.getBankItems('en', 'sentence').find(
      (i) => i.id === 'bad_retry_1'
    );
    expect(badItem).toBeDefined();

    // Người dùng bấm "Xóa & Cấm" câu lỗi
    const removed = CrossGameAdapter.removeAndBlacklist('en', 'sentence', 'bad_retry_1');
    expect(removed).toBe(true);

    // Ép Math.random < 0.3 để RetryBag chắc chắn kích hoạt kiểm định
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const ctx = createFactoryCtx(
      { sourceMode: 'bank_only' },
      {
        retryBag: {
          fillblank: [
            {
              term: 'This broken question was deleted.',
              displaySentence: 'This broken question [__________] deleted.',
              targetWord: 'was',
              _bankItemId: 'bad_retry_1',
              _bankExactHash: badItem.exactHash,
              level: 'en_level_4',
              contentTier: 'middle',
              isAiGenerated: false
            }
          ]
        }
      }
    );

    const picked = await fetchFillBlankTask(ctx);
    expect(picked._bankItemId).toBe('good_bank_2');
    expect(picked._fromRetryBag).not.toBe(true);
  });
});

// ============================================================================
// SUITE 6: HYBRID WATERFALL 3 TẦNG (`bank_hybrid`) & KHÓA DỘI AUTO-VAULT (4 CA)
// ============================================================================
describe('Suite 6: fetchFillBlankTask — Hybrid Waterfall 3 Tầng (bank_hybrid) & Chống dội D1', () => {
  it('6.1 Tầng 1: ưu tiên rút đề MỚI chưa chơi (playCount === 0) trong 0ms, không gọi AI', async () => {
    const hydrateSpy = vi.spyOn(ExamEngine, 'hydrateQuestion');
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'hyb_played',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'They [__________] tennis every Saturday.',
          targetWord: 'play',
          distractors: ['plays', 'played', 'playing'],
          translation: 'Họ chơi quần vợt mỗi thứ Bảy.',
          explanation: 'Chủ ngữ They đi với động từ nguyên mẫu play.',
          playCount: 3,
          lastPlayedAt: Date.now() - 10000
        },
        {
          id: 'hyb_fresh',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'My sister [__________] piano very well.',
          targetWord: 'plays',
          distractors: ['play', 'played', 'playing'],
          translation: 'Chị tôi chơi piano rất giỏi.',
          explanation: 'Chủ ngữ ngôi ba số ít My sister thêm -s vào play.',
          playCount: 0
        }
      ],
      { source: 'excel' }
    );

    const ctx = createFactoryCtx({
      sourceMode: 'bank_hybrid',
      apiKey: 'AIzaSyFakeKeyForHybridTier1Test123456'
    });
    const q = await fetchFillBlankTask(ctx);

    expect(hydrateSpy).not.toHaveBeenCalled();
    expect(q._fromQuestionBank).toBe(true);
    expect(q._bankItemId).toBe('hyb_fresh');
  });

  it('6.2 Tầng 2: hết đề mới -> gọi AI 1-Shot (Auto-Vault) và tự gắn _bankItemId qua findBankItemByHash', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'hyb_old_1',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'We [__________] dinner at seven every evening.',
          targetWord: 'have',
          distractors: ['has', 'had', 'having'],
          translation: 'Chúng tôi ăn tối lúc bảy giờ mỗi tối.',
          explanation: 'Chủ ngữ số nhiều We dùng have ở thì hiện tại đơn.',
          playCount: 2,
          lastPlayedAt: Date.now() - 5000
        }
      ],
      { source: 'excel' }
    );

    const hydrateSpy = vi
      .spyOn(ExamEngine, 'hydrateQuestion')
      .mockImplementation(async () => {
        const aiRaw = {
          displaySentence: 'Tom [__________] a new bicycle last week.',
          targetWord: 'bought',
          distractors: ['buy', 'buys', 'buying'],
          hint: 'Tom đã mua một chiếc xe đạp mới tuần trước.',
          explanation: 'Có dấu hiệu last week nên chia buy sang quá khứ bought.',
          level: 'en_level_4',
          contentTier: 'middle',
          isAiGenerated: true
        };
        QuestionBankStore.autoVault(aiRaw, {
          lang: 'en',
          type: 'ioe_fill_blank',
          level: 'en_level_4',
          contentTier: 'middle'
        });
        return { content: aiRaw, _isRescued: false };
      });

    const ctx = createFactoryCtx({
      sourceMode: 'bank_hybrid',
      apiKey: 'AIzaSyFakeKeyForHybridTier2Test123456'
    });
    const q = await fetchFillBlankTask(ctx);

    expect(hydrateSpy).toHaveBeenCalledTimes(1);
    expect(q._fromQuestionBank).toBe(false);
    expect(q.isAiGenerated).toBe(true);
    expect(q.targetWord).toBe('bought');
    // Chốt D1: gắn sẵn _bankItemId từ bản ghi vừa Auto-Vault để hỗ trợ markPlayed & "Xóa & Cấm"
    expect(typeof q._bankItemId).toBe('string');
    expect(q._bankItemId.length).toBeGreaterThan(0);
  });

  it('6.3 Khóa chống dội ngược Auto-Vault (D1/E10): prefetch liền kề sau Tầng 2 KHÔNG bốc dội lại câu AI vừa Auto-Vault', async () => {
    let callSeq = 0;
    const aiBatch = [
      {
        displaySentence: 'Anna [__________] her homework before dinner.',
        targetWord: 'finished',
        distractors: ['finish', 'finishes', 'finishing'],
        hint: 'Anna đã làm xong bài tập trước bữa tối.',
        explanation: 'Hành động hoàn tất trong quá khứ dùng finished.',
        level: 'en_level_4',
        contentTier: 'middle',
        isAiGenerated: true
      },
      {
        displaySentence: 'David [__________] a letter to his cousin yesterday.',
        targetWord: 'wrote',
        distractors: ['write', 'writes', 'writing'],
        hint: 'David đã viết một lá thư cho anh họ hôm qua.',
        explanation: 'Dấu hiệu yesterday dùng quá khứ đơn wrote.',
        level: 'en_level_4',
        contentTier: 'middle',
        isAiGenerated: true
      }
    ];

    const hydrateSpy = vi
      .spyOn(ExamEngine, 'hydrateQuestion')
      .mockImplementation(async () => {
        const picked = aiBatch[callSeq] || aiBatch[aiBatch.length - 1];
        callSeq += 1;
        // Mô phỏng examAiHydrator tự Auto-Vault với playCount === 0
        QuestionBankStore.autoVault(picked, {
          lang: 'en',
          type: 'ioe_fill_blank',
          level: 'en_level_4',
          contentTier: 'middle'
        });
        return { content: picked, _isRescued: false };
      });

    const ctx = createFactoryCtx({
      sourceMode: 'bank_hybrid',
      apiKey: 'AIzaSyFakeKeyForNoEchoAutoVault123456'
    });

    const q1 = await fetchFillBlankTask(ctx);
    const q2 = await fetchFillBlankTask(ctx);

    expect(hydrateSpy).toHaveBeenCalledTimes(2);
    expect(q1.targetWord).toBe('finished');
    expect(q2.targetWord).toBe('wrote');
    expect(q1._bankExactHash).not.toBe(q2._bankExactHash);
    expect(q1._bankItemId).not.toBe(q2._bankItemId);
  });

  it('6.4 Tầng 3 Graceful Degradation (lỗi mạng/thiếu Key -> hạ cấp mượt sang LRP) & removeAndBlacklist xóa vĩnh viễn', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 'lrp_oldest',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'Water [__________] at 100 degrees Celsius.',
          targetWord: 'boils',
          distractors: ['boil', 'boiled', 'boiling'],
          translation: 'Nước sôi ở 100 độ C.',
          explanation: 'Sự thật hiển nhiên dùng hiện tại đơn boils.',
          playCount: 2,
          lastPlayedAt: 1000
        },
        {
          id: 'lrp_newer',
          originType: 'fill_blank',
          level: 'en_level_4',
          contentTier: 'middle',
          blankSentence: 'The sun [__________] in the east.',
          targetWord: 'rises',
          distractors: ['rise', 'rose', 'rising'],
          translation: 'Mặt trời mọc ở hướng đông.',
          explanation: 'Chân lý tự nhiên chia hiện tại đơn rises.',
          playCount: 1,
          lastPlayedAt: 5000
        }
      ],
      { source: 'excel' }
    );

    vi.spyOn(ExamEngine, 'hydrateQuestion').mockRejectedValue(
      new Error('429 Rate Limit / Network Offline')
    );

    const ctx = createFactoryCtx({
      sourceMode: 'bank_hybrid',
      apiKey: 'AIzaSyFakeKeyForGracefulFallback123456'
    });

    // Tầng 1 hết đề mới -> Tầng 2 AI lỗi -> Tầng 3 trả về câu LRP cũ nhất (lrp_oldest)
    const fallbackLrp = await fetchFillBlankTask(ctx);
    expect(fallbackLrp._fromQuestionBank).toBe(true);
    expect(fallbackLrp._isRescued).toBe(false);
    expect(fallbackLrp._bankItemId).toBe('lrp_oldest');

    // Xóa & Cấm lrp_oldest -> biến mất vĩnh viễn khỏi cả countAvailable & adaptOne
    expect(CrossGameAdapter.removeAndBlacklist('en', 'sentence', 'lrp_oldest')).toBe(true);
    const statsAfter = CrossGameAdapter.countAvailable({
      gameType: 'fillblank',
      lang: 'en',
      levels: ['en_level_4']
    });
    expect(statsAfter.total).toBe(1);

    const remaining = CrossGameAdapter.adaptOne({
      gameType: 'fillblank',
      lang: 'en',
      levels: ['en_level_4']
    });
    expect(remaining._bankItemId).toBe('lrp_newer');
  });
});