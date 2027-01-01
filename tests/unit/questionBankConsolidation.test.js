// ============================================================================
// FILE: tests/unit/questionBankConsolidation.test.js
// NGUỒN GỐC: Tầng Kiểm thử Unit (Vitest — $0 Token) — Phương án 2
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 22:48 (GMT+7)
// NHIỆM VỤ: Bộ 20 ca Unit Test ($0 Token) kiểm định khép kín Phương án 2
//           (Hợp nhất Kho AI cũ `fc_ai_harvest_pool` về 6 Kho Đề Chuẩn &
//           Giải phẫu `useExamPoolLogic` / `ExamPoolManagerModal`):
//           - Nhóm 1 (9 ca): `migrateLegacyHarvestPoolData` — Dual-Format
//             Pre-4C & Post-4C (12 cột), Non-Destructive với bản AI Auto-Vault,
//             Diff Prefix-Suffix đa ngôn ngữ EN/ZH cho `Spot Mistake`,
//             `OddOneOut` / `Pronunciation` / `Cocoon` / `Pure AI Content`,
//             lọc `[S17]`, chống hồi sinh Blacklist & Idempotent 100%.
//           - Nhóm 2 (7 ca): `questionBankFlashcardExport` &
//             `QuestionBankExcelUtils.buildFlashcard12ColsWorkbook` — 12 cột
//             chuẩn Master File 9 Tabs, tối ưu TTS & HanziWriter, lọc ảnh bẩn
//             CJK/VI, khử trùng NFC theo độ giàu thông tin, tách rạch ròi luồng
//             Xuất Thẻ Từ vs Thẻ Câu và tròn vòng `.xlsx` có `!autofilter`.
//             (Vá Ver 1.1: Ca 2.5 đối chiếu đúng chỉ số cột trên `string[]`
//             của `built.sheets[0].rows[0]` theo `FLASHCARD_12_COLUMNS`.)
//           - Nhóm 3 (4 ca): Hồi quy Facade `useExamPoolLogic.js` re-export
//             `migrateLegacyExamPoolData` (quét 2 lượt gom `passageGroup`) và
//             các helper thuần `examPoolModalUtils.js`.
// ============================================================================

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as XLSX from 'xlsx';
import { InstantDedupLedger } from '../../src/engines/bank/instantDedupLedger.js';
import { QuestionBankStore } from '../../src/engines/bank/questionBankStore.js';
import {
  migrateLegacyExamPoolData,
  migrateLegacyHarvestPoolData
} from '../../src/engines/bank/questionBankLegacyMigrator.js';
import {
  FLASHCARD_12_COLUMNS,
  convertBankItemToFlashcard12Col,
  buildFlashcard12ColSheets
} from '../../src/engines/bank/questionBankFlashcardExport.js';
import { QuestionBankExcelUtils } from '../../src/engines/bank/questionBankExcelUtils.js';
import { CrossGameAdapter } from '../../src/engines/bank/crossGameAdapter.js';
import {
  migrateLegacyExamPoolData as reExportedExamMigrator,
  migrateLegacyHarvestPoolData as reExportedHarvestMigrator
} from '../../src/hooks/useExamPoolLogic.js';
import {
  PAGE_SIZE,
  CONFIRM_TIMEOUT_MS,
  BANK_TYPE_CARDS,
  getExamPoolTheme,
  getStandardItemPreview,
  formatShortTime,
  computeLegacyStats
} from '../../src/components/modals/exampool/examPoolModalUtils.js';

describe('Phương án 2 — Hợp nhất Kho AI cũ về 6 Kho Đề Chuẩn & Xuất Thẻ 12 Cột', () => {
  beforeEach(() => {
    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  afterEach(() => {
    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();
  });

  // ==========================================================================
  // NHÓM 1: DI CƯ KHO AI CŨ (`migrateLegacyHarvestPoolData`) — 9 CA
  // ==========================================================================
  describe('Nhóm 1: Di cư Kho AI cũ (Dual-Format Pre/Post-4C, Diff EN/ZH & Guardrails)', () => {
    it('1.1 Di cư FillBlank thế hệ Post-4C (12 cột) tái tạo fullSentence & exactHash khớp 1:1 Auto-Vault', () => {
      const legacyPool = {
        en_level_4: [
          {
            term: 'My sister was [__________] at sports than I was last year.',
            definition: 'better',
            analysis: 'Có than nên dùng so sánh hơn bất quy tắc better.',
            example:
              'Câu hoàn chỉnh: My sister was better at sports than I was last year. | Bản dịch: Chị tôi giỏi thể thao hơn tôi năm ngoái.',
            partOfSpeech: 'Fill Blank',
            topic: 'Sports',
            grammar_type: ['So sánh hơn', 'Tier: HIGH'],
            level: 'en_level_4',
            language: 'en'
          }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(1);
      expect(res.byLang.en.sentence).toBe(1);

      const stored = QuestionBankStore.getBankItems('en', 'sentence');
      expect(stored).toHaveLength(1);
      expect(stored[0].originType).toBe('fill_blank');
      expect(stored[0].fullSentence).toBe(
        'My sister was better at sports than I was last year.'
      );
      expect(stored[0].blankSentence).toBe(
        'My sister was [__________] at sports than I was last year.'
      );
      expect(stored[0].targetWord).toBe('better');
      expect(stored[0].translation).toBe('Chị tôi giỏi thể thao hơn tôi năm ngoái.');
      expect(stored[0].contentTier).toBe('high');
      expect(stored[0].grammarLabel).toBe('So sánh hơn');
      expect(stored[0].source).toBe('legacy');

      const expectedHash = InstantDedupLedger.computeExactHash(
        'My sister was better at sports than I was last year.',
        'en'
      );
      expect(stored[0].exactHash).toBe(expectedHash);
    });

    it('1.2 Di cư FillBlank thế hệ Pre-4C & tương thích an toàn với CrossGameAdapter (Normal ok, Hell lọc sạch)', () => {
      const legacyPool = {
        en_level_4: [
          {
            displaySentence: 'She decided to [__________] her hair long for the summer.',
            targetWord: 'grow',
            hint: 'Cô ấy quyết định nuôi tóc dài cho mùa hè.',
            explanation: 'Cấu trúc decide to + V nguyên thể.'
          }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(1);

      // Chơi FillBlank Dễ / Khó (không yêu cầu openClozeSafeOnly): rút đề thành công 0ms
      const normalItem = CrossGameAdapter.adaptOne({
        gameType: 'fill_blank',
        lang: 'en',
        levels: ['en_level_4'],
        difficulty: 'normal'
      });
      expect(normalItem).not.toBeNull();
      expect(normalItem?.targetWord).toBe('grow');
      expect(normalItem?._fromQuestionBank).toBe(true);

      // Chế độ Địa Ngục (`openClozeSafeOnly: true`): câu legacy thiếu kiểm định bị lọc an toàn
      const hellCandidates = QuestionBankStore.query({
        lang: 'en',
        bankType: 'sentence',
        levels: ['en_level_4'],
        openClozeSafeOnly: true
      });
      expect(hellCandidates).toHaveLength(0);
    });

    it('1.3 Bảo toàn Non-Destructive khi câu đã có bản AI Auto-Vault (không ghi đè distractors, không sinh bản sao kép)', () => {
      const full = 'He felt much better because he rested for a few hours yesterday afternoon.';
      const blank =
        'He felt much better [__________] he rested for a few hours yesterday afternoon.';

      // 1. Có sẵn bản AI Auto-Vault đầy đủ 3 distractors
      QuestionBankStore.saveBatch(
        'en',
        'sentence',
        [
          {
            originType: 'fill_blank',
            level: 'en_level_4',
            contentTier: 'middle',
            fullSentence: full,
            blankSentence: blank,
            targetWord: 'because',
            distractors: ['although', 'unless', 'while'],
            translation: 'Anh ấy thấy khỏe hơn nhiều vì đã nghỉ vài tiếng.',
            explanation: 'Liên từ chỉ nguyên nhân because.',
            pedagogyVerified: true
          }
        ],
        { source: 'ai' }
      );

      // 2. Di cư bản sao phẳng 12 cột từ Kho AI cũ (không có distractors)
      const res = migrateLegacyHarvestPoolData({
        en_level_4: [
          {
            term: blank,
            definition: 'because',
            partOfSpeech: 'Fill Blank',
            analysis: 'Bản cũ ngắn gọn',
            language: 'en'
          }
        ]
      });

      expect(res.added).toBe(0);
      const items = QuestionBankStore.getBankItems('en', 'sentence');
      expect(items).toHaveLength(1);
      expect(items[0].source).toBe('ai');
      expect(items[0].distractors).toEqual(['although', 'unless', 'while']);
    });

    it('1.4 Thuật toán Diff Prefix-Suffix đa ngôn ngữ EN/ZH trích chuẩn wrongWord trên Spot Mistake 12 cột', () => {
      const legacyPool = {
        en_level_5: [
          {
            term: 'Yesterday my father is going to the hospital early.',
            definition: 'went',
            analysis: 'Có yesterday nên phải chia quá khứ đơn went.',
            example: 'Câu hoàn chỉnh: Yesterday my father went to the hospital early.',
            partOfSpeech: 'Spot Mistake',
            language: 'en'
          }
        ],
        zh_level_2: [
          {
            term: '我昨天去图书馆看了一张书。',
            definition: '本',
            analysis: 'Lượng từ của sách (书) là 本, không dùng 张.',
            example: 'Câu hoàn chỉnh: 我昨天去图书馆看了一本书。',
            partOfSpeech: 'Spot Mistake',
            language: 'zh'
          }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(2);
      expect(res.byLang.en.sentence).toBe(1);
      expect(res.byLang.zh.sentence).toBe(1);

      const enItem = QuestionBankStore.getBankItems('en', 'sentence')[0];
      expect(enItem.originType).toBe('spot_mistake');
      expect(enItem.wrongWord).toBe('is going');
      expect(enItem.targetWord).toBe('went');
      expect(enItem.fullSentence).toBe('Yesterday my father went to the hospital early.');

      const zhItem = QuestionBankStore.getBankItems('zh', 'sentence')[0];
      expect(zhItem.originType).toBe('spot_mistake');
      expect(zhItem.wrongWord).toBe('张');
      expect(zhItem.targetWord).toBe('本');
      expect(zhItem.fullSentence).toBe('我昨天去图书馆看了一本书。');
    });

    it('1.5 Di cư chuẩn Odd One Out (Raw & 12-Col) và Pronunciation (tách phonetics[4] qua |) sang Kho vocab', () => {
      const legacyPool = {
        en_level_3: [
          {
            term: 'apple • banana • desk • orange',
            definition: 'desk',
            analysis: 'desk là đồ vật, 3 từ kia là trái cây.',
            partOfSpeech: 'Odd One Out',
            language: 'en'
          },
          {
            term: 'h*ou*r • h*ou*se • m*ou*se • cl*ou*d',
            definition: 'h*ou*r',
            pronunciation: '/aʊər/ | /haʊs/ | /maʊs/ | /klaʊd/',
            analysis: 'hour có âm h câm.',
            partOfSpeech: 'Pronunciation',
            language: 'en'
          }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(2);
      expect(res.byLang.en.vocab).toBe(2);

      const vocab = QuestionBankStore.getBankItems('en', 'vocab');
      const odd = vocab.find((v) => v.subType === 'odd_one_out');
      const pron = vocab.find((v) => v.subType === 'pronunciation');

      expect(odd).toBeDefined();
      expect(odd?.target).toBe('desk');
      expect(odd?.words).toHaveLength(4);

      expect(pron).toBeDefined();
      expect(pron?.target).toBe('h*ou*r');
      expect(pron?.words).toHaveLength(4);
      expect(pron?.phonetics).toEqual(['/aʊər/', '/haʊs/', '/maʊs/', '/klaʊd/']);
    });

    it('1.6 Di cư Cocoon (Reading/Listening có questions[]) và phân loại Pure AI Content theo độ dài Từ vs Câu', () => {
      const legacyPool = {
        en_level_4: [
          {
            passage:
              'The library opens at eight every morning and closes at five in the afternoon.',
            questions: [
              {
                type: 'tfng',
                prompt: 'The library opens at 8 AM.',
                answer: 'True',
                explanation: 'Đoạn văn ghi opens at eight every morning.'
              }
            ],
            language: 'en'
          },
          {
            term: 'umbrella',
            definition: 'cái ô',
            pronunciation: '/ʌmˈbrelə/',
            language: 'en'
          },
          {
            term: 'We should protect wild animals in the national forest.',
            definition: 'Chúng ta nên bảo vệ động vật hoang dã trong rừng quốc gia.',
            language: 'en'
          }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(3);
      expect(res.byLang.en.cocoon).toBe(1);
      expect(res.byLang.en.vocab).toBe(1);
      expect(res.byLang.en.sentence).toBe(1);

      expect(QuestionBankStore.getBankItems('en', 'vocab')[0].target).toBe('umbrella');
      expect(QuestionBankStore.getBankItems('en', 'sentence')[0].originType).toBe('sentence_mcq');
      expect(QuestionBankStore.getBankItems('en', 'cocoon')[0].questions).toHaveLength(1);
    });

    it('1.7 Hàng rào [S17] bỏ qua tuyệt đối mọi khóa vi / vi_level_* và bản ghi language === "vi"', () => {
      const legacyPool = {
        vi_level_1: [
          { term: 'xin chào', definition: 'hello', language: 'vi' },
          { term: 'cảm ơn', definition: 'thank you', language: 'vi' }
        ],
        en_level_4: [
          { term: 'câu tiếng Việt lạc chuồng', definition: 'lỗi', language: 'vi' },
          { term: 'bicycle', definition: 'xe đạp', language: 'en' }
        ]
      };

      const res = migrateLegacyHarvestPoolData(legacyPool);
      expect(res.added).toBe(1);
      expect(res.skipped).toBeGreaterThanOrEqual(3);
      expect(QuestionBankStore.getBankItems('en', 'vocab')).toHaveLength(1);
      expect(QuestionBankStore.getBankItems('en', 'vocab')[0].target).toBe('bicycle');
    });

    it('1.8 Chống hồi sinh Sổ Đen Blacklist: câu đã bị cấm trong InstantDedupLedger bị bỏ qua khi di cư', () => {
      const bannedSentence = 'She bought a new notebook at the bookstore yesterday.';
      const bannedHash = InstantDedupLedger.computeExactHash(bannedSentence, 'en');
      InstantDedupLedger.addToBlacklist('en', bannedHash, 'user_deleted');

      const res = migrateLegacyHarvestPoolData({
        en_level_4: [
          {
            term: 'She [__________] a new notebook at the bookstore yesterday.',
            definition: 'bought',
            partOfSpeech: 'Fill Blank',
            language: 'en'
          }
        ]
      });

      expect(res.added).toBe(0);
      expect(res.skipped).toBeGreaterThanOrEqual(1);
      expect(QuestionBankStore.getBankItems('en', 'sentence')).toHaveLength(0);
    });

    it('1.9 Idempotent 100%: di cư lặp lại lần 2 trả về added === 0 và không tăng số lượng bản ghi', () => {
      const legacyPool = {
        en_level_4: [
          {
            term: 'They have lived in Hanoi [__________] 2018.',
            definition: 'since',
            partOfSpeech: 'Fill Blank',
            language: 'en'
          },
          {
            term: 'museum',
            definition: 'bảo tàng',
            language: 'en'
          }
        ]
      };

      const first = migrateLegacyHarvestPoolData(legacyPool);
      expect(first.added).toBe(2);

      const second = migrateLegacyHarvestPoolData(legacyPool);
      expect(second.added).toBe(0);
      expect(QuestionBankStore.getBankItems('en', 'sentence')).toHaveLength(1);
      expect(QuestionBankStore.getBankItems('en', 'vocab')).toHaveLength(1);
    });
  });

  // ==========================================================================
  // NHÓM 2: XUẤT THẺ FLASHCARD 12 CỘT CHUẨN MASTER FILE 9 TABS — 7 CA
  // ==========================================================================
  describe('Nhóm 2: Xuất Thẻ Flashcard 12 Cột (TTS/HanziWriter, NFC & Multi-Tab XLSX)', () => {
    it('2.1 Đúng 12 cột chuẩn Master File & lọc sạch từ khóa ảnh CJK/Tiếng Việt trên thẻ ZH', () => {
      expect(FLASHCARD_12_COLUMNS).toEqual([
        'term',
        'pronunciation',
        'definition',
        'analysis',
        'sinoViet',
        'example',
        'image',
        'partOfSpeech',
        'topic',
        'grammar_type',
        'level',
        'language'
      ]);

      const zhDirtyImg = convertBankItemToFlashcard12Col(
        {
          subType: 'image_quiz',
          target: '图书馆',
          definition: 'thư viện',
          pronunciation: 'túshūguǎn',
          imageKeyword: '图书馆 书架',
          level: 'zh_level_2'
        },
        'vocab',
        'zh'
      );
      expect(zhDirtyImg?.term).toBe('图书馆');
      expect(zhDirtyImg?.image).toBe('');

      const zhCleanImg = convertBankItemToFlashcard12Col(
        {
          subType: 'image_quiz',
          target: '火车站',
          definition: 'nhà ga tàu hỏa',
          pronunciation: 'huǒchēzhàn',
          imageKeyword: 'train station platform',
          level: 'zh_level_2'
        },
        'vocab',
        'zh'
      );
      expect(zhCleanImg?.image).toBe('train station platform');
    });

    it('2.2 Tối ưu TTS & HanziWriter: gỡ *...* và <u> ở Pronunciation, giữ term đơn sạch ở OddOneOut', () => {
      const pronCard = convertBankItemToFlashcard12Col(
        {
          subType: 'pronunciation',
          target: 'h*ou*r',
          definition: 'giờ đồng hồ',
          words: ['h*ou*r', 'h*ou*se', 'm*ou*se', 'cl*ou*d'],
          phonetics: ['/aʊər/', '/haʊs/', '/maʊs/', '/klaʊd/'],
          explanation: 'Âm h câm.',
          level: 'en_level_5'
        },
        'vocab',
        'en'
      );
      expect(pronCard?.term).toBe('hour');
      expect(pronCard?.pronunciation).toBe('/aʊər/');
      expect(pronCard?.example).toContain('Bộ 4 từ:');
      expect(pronCard?.example).toContain('Phiên âm:');

      const oddCard = convertBankItemToFlashcard12Col(
        {
          subType: 'odd_one_out',
          target: '桌子',
          definition: 'cái bàn',
          words: ['苹果', '香蕉', '桌子', '西瓜'],
          explanation: '桌子 là đồ vật.',
          level: 'zh_level_1'
        },
        'vocab',
        'zh'
      );
      expect(oddCard?.term).toBe('桌子');
      expect(oddCard?.term.includes('•')).toBe(false);
      expect(oddCard?.example).toContain('Bộ 4 từ:');
    });

    it('2.3 Ánh xạ câu hoàn chỉnh cho FillBlank & SpotMistake để đọc TTS tự nhiên trên Flashcard 3D', () => {
      const fillCard = convertBankItemToFlashcard12Col(
        {
          originType: 'fill_blank',
          fullSentence: 'She visited her grandparents last weekend.',
          blankSentence: 'She [__________] her grandparents last weekend.',
          targetWord: 'visited',
          translation: 'Cô ấy đã thăm ông bà cuối tuần trước.',
          explanation: 'Dấu hiệu quá khứ last weekend.',
          grammarLabel: 'Thì Quá khứ đơn',
          contentTier: 'high',
          level: 'en_level_4'
        },
        'sentence',
        'en'
      );
      expect(fillCard?.term).toBe('She visited her grandparents last weekend.');
      expect(fillCard?.definition).toBe('Cô ấy đã thăm ông bà cuối tuần trước.');
      expect(fillCard?.example).toContain('Đục lỗ:');
      expect(fillCard?.example).toContain('Đáp án: visited');
      expect(fillCard?.grammar_type).toBe('Thì Quá khứ đơn, Tier: HIGH');

      const spotCard = convertBankItemToFlashcard12Col(
        {
          originType: 'spot_mistake',
          fullSentence: 'My brother is very good at playing chess.',
          wrongSentence: 'My brother is very good in playing chess.',
          wrongWord: 'in',
          targetWord: 'at',
          translation: 'Anh trai tôi rất giỏi chơi cờ vua.',
          explanation: 'Cụm cố định be good at.',
          level: 'en_level_4'
        },
        'sentence',
        'en'
      );
      expect(spotCard?.term).toBe('My brother is very good at playing chess.');
      expect(spotCard?.example).toContain('Câu sai:');
      expect(spotCard?.example).toContain('Sửa: in → at');
    });

    it('2.4 buildFlashcard12ColSheets tách Tab tăng dần 1 -> 9, bỏ Tab rỗng & lọc sạch [S17]', () => {
      const built = buildFlashcard12ColSheets(
        [
          { target: 'strategy', definition: 'chiến lược', level: 'en_level_8' },
          { target: 'apple', definition: 'quả táo', level: 'en_level_1' },
          { target: 'library', definition: 'thư viện', level: 'en_level_4' },
          { target: 'lạc loài', definition: 'vi', level: 'vi_level_1' }
        ],
        'vocab',
        'en'
      );

      expect(built.sheets.map((s) => s.sheetName)).toEqual([
        'en_level_1',
        'en_level_4',
        'en_level_8'
      ]);
      expect(built.totalRows).toBe(3);
      expect(built.skipped).toBe(1);
    });

    it('2.5 Khử trùng Unicode NFC trong cùng Tab và giữ lại bản ghi có độ giàu thông tin cao nhất', () => {
      const nfdCafe = 'cafe\u0301'; // NFD
      const nfcCafe = 'caf\u00e9'; // NFC

      const built = buildFlashcard12ColSheets(
        [
          {
            target: nfdCafe,
            definition: 'quán cà phê',
            level: 'en_level_3'
          },
          {
            target: nfcCafe,
            definition: 'quán cà phê',
            pronunciation: '/ˈkæfeɪ/',
            explanation: 'Danh từ mượn tiếng Pháp chỉ quán cà phê.',
            imageKeyword: 'coffee shop',
            level: 'en_level_3'
          }
        ],
        'vocab',
        'en'
      );

      const pronCol = FLASHCARD_12_COLUMNS.indexOf('pronunciation');
      const imgCol = FLASHCARD_12_COLUMNS.indexOf('image');

      expect(built.duplicatesRemoved).toBe(1);
      expect(built.totalRows).toBe(1);
      expect(built.sheets[0].rows[0][pronCol]).toBe('/ˈkæfeɪ/');
      expect(built.sheets[0].rows[0][imgCol]).toBe('coffee shop');
    });

    it('2.6 buildFlashcard12ColsWorkbook xuất Multi-Tab .xlsx có !cols & !autofilter và tròn vòng XLSX.read', () => {
      const built = QuestionBankExcelUtils.buildFlashcard12ColsWorkbook(
        [
          {
            subType: 'vocab_mcq',
            target: '图书馆',
            definition: 'thư viện',
            pronunciation: 'túshūguǎn',
            explanation: 'Thư viện nơi đọc sách.',
            level: 'zh_level_2'
          },
          {
            subType: 'vocab_mcq',
            target: '博物馆',
            definition: 'bảo tàng',
            pronunciation: 'bówùguǎn',
            explanation: 'Bảo tàng trưng bày hiện vật.',
            level: 'zh_level_5'
          }
        ],
        'vocab',
        'zh'
      );

      expect(built.sheetNames).toEqual(['zh_level_2', 'zh_level_5']);
      expect(built.totalRows).toBe(2);

      const wsLv2 = built.workbook.Sheets.zh_level_2;
      expect(wsLv2['!cols']).toHaveLength(12);
      expect(wsLv2['!autofilter']?.ref).toBe('A1:L2');

      const bytes = QuestionBankExcelUtils.workbookToUint8Array(built.workbook);
      const parsedWb = XLSX.read(bytes, { type: 'array' });
      expect(parsedWb.SheetNames).toEqual(['zh_level_2', 'zh_level_5']);

      const lv2Rows = XLSX.utils.sheet_to_json(parsedWb.Sheets.zh_level_2, { header: 1 });
      expect(lv2Rows[0]).toEqual(FLASHCARD_12_COLUMNS);
      expect(lv2Rows[1][0]).toBe('图书馆');
      expect(lv2Rows[1][1]).toBe('túshūguǎn');
      expect(lv2Rows[1][2]).toBe('thư viện');
      expect(lv2Rows[1][11]).toBe('zh');
    });

    it('2.7 Tách biệt tuyệt đối Xuất Thẻ Từ (vocab) vs Xuất Thẻ Câu (sentence) từ 6 Kho Đề', () => {
      QuestionBankStore.saveBatch(
        'en',
        'vocab',
        [{ subType: 'vocab_mcq', target: 'library', definition: 'thư viện', level: 'en_level_4' }],
        { source: 'ai' }
      );
      QuestionBankStore.saveBatch(
        'en',
        'sentence',
        [
          {
            originType: 'fill_blank',
            fullSentence: 'Students borrow books from the library every week.',
            blankSentence: 'Students [__________] books from the library every week.',
            targetWord: 'borrow',
            translation: 'Học sinh mượn sách ở thư viện mỗi tuần.',
            level: 'en_level_4'
          }
        ],
        { source: 'ai' }
      );

      const vocabWb = QuestionBankExcelUtils.buildFlashcard12ColsWorkbook(
        QuestionBankStore.getBankItems('en', 'vocab'),
        'vocab',
        'en'
      );
      const sentenceWb = QuestionBankExcelUtils.buildFlashcard12ColsWorkbook(
        QuestionBankStore.getBankItems('en', 'sentence'),
        'sentence',
        'en'
      );

      const vocabRows = XLSX.utils.sheet_to_json(vocabWb.workbook.Sheets.en_level_4);
      const sentenceRows = XLSX.utils.sheet_to_json(sentenceWb.workbook.Sheets.en_level_4);

      expect(vocabRows).toHaveLength(1);
      expect(/** @type {any} */ (vocabRows[0]).term).toBe('library');
      expect(sentenceRows).toHaveLength(1);
      expect(/** @type {any} */ (sentenceRows[0]).term).toBe(
        'Students borrow books from the library every week.'
      );
    });
  });

  // ==========================================================================
  // NHÓM 3: HỒI QUY FACADE `useExamPoolLogic` & `examPoolModalUtils` — 4 CA
  // ==========================================================================
  describe('Nhóm 3: Hồi quy Facade useExamPoolLogic & Tiện ích thuần examPoolModalUtils', () => {
    it('3.1 Facade useExamPoolLogic re-export đúng tham chiếu 2 bộ di cư (Zero Breaking Changes)', () => {
      expect(reExportedExamMigrator).toBe(migrateLegacyExamPoolData);
      expect(reExportedHarvestMigrator).toBe(migrateLegacyHarvestPoolData);
    });

    it('3.2 Hồi quy migrateLegacyExamPoolData quét 2 lượt gom chuẩn passageGroup, lọc vi & Idempotent 100%', () => {
      const legacyExamPool = {
        vi: {
          vi_level_1: {
            General: {
              ioe_multiple_choice: [{ id: 'vi_1', content: { term: 'chào', definition: 'hi' } }]
            }
          }
        },
        en: {
          en_level_5: {
            Environment: {
              ielts_reading_passage: [
                {
                  id: 'p_node_1',
                  content: {
                    passageGroup: 'grp_eco_1',
                    title: 'Green Cities',
                    passage: 'Many modern cities plant trees along busy streets to cool the air.'
                  }
                }
              ],
              ielts_reading_tfng: [
                {
                  id: 'q_child_1',
                  content: {
                    passageGroup: 'grp_eco_1',
                    term: 'Trees help cool the air in modern cities.',
                    correctAnswer: 'True',
                    explanation: 'Đoạn văn nêu plant trees to cool the air.'
                  }
                }
              ],
              ioe_fill_blank: [
                {
                  id: 'fb_1',
                  content: {
                    displaySentence: 'We must [__________] plastic waste to protect rivers.',
                    targetWord: 'reduce',
                    hint: 'Chúng ta phải giảm rác thải nhựa.'
                  }
                }
              ]
            }
          }
        }
      };

      const first = migrateLegacyExamPoolData(legacyExamPool);
      expect(first.added).toBe(2);
      expect(first.byLang.en.cocoon).toBe(1);
      expect(first.byLang.en.sentence).toBe(1);

      const second = migrateLegacyExamPoolData(legacyExamPool);
      expect(second.added).toBe(0);
      expect(QuestionBankStore.getBankItems('en', 'cocoon')[0].questions).toHaveLength(1);
    });

    it('3.3 examPoolModalUtils cung cấp bảng màu tĩnh JIT-safe & hằng số phân trang chuẩn', () => {
      expect(PAGE_SIZE).toBe(50);
      expect(CONFIRM_TIMEOUT_MS).toBe(3500);
      expect(BANK_TYPE_CARDS.map((c) => c.id)).toEqual(['vocab', 'sentence', 'cocoon']);

      const redTheme = getExamPoolTheme('red');
      expect(redTheme.headerBg).toBe('bg-red-50');
      expect(redTheme.activeTab).toContain('text-red-700');

      const fallbackTheme = getExamPoolTheme('unknown_custom_color');
      expect(fallbackTheme.headerBg).toBe('bg-blue-50');
      expect(formatShortTime(0)).toBe('');
      expect(formatShortTime(Date.now()).length).toBeGreaterThan(0);
    });

    it('3.4 getStandardItemPreview & computeLegacyStats xử lý chính xác cả 3 loại kho & Kho cũ', () => {
      const vocabPreview = getStandardItemPreview(
        { target: 'bicycle', pronunciation: '/ˈbaɪsɪkl/', definition: 'xe đạp' },
        'vocab'
      );
      expect(vocabPreview.primary).toBe('bicycle');
      expect(vocabPreview.secondary).toContain('xe đạp');

      const sentPreview = getStandardItemPreview(
        {
          blankSentence: 'She [__________] to school by bus.',
          targetWord: 'goes',
          translation: 'Cô ấy đi học bằng xe buýt.'
        },
        'sentence'
      );
      expect(sentPreview.primary).toContain('[__________]');
      expect(sentPreview.secondary).toContain('Đáp án: goes');

      const cocoonPreview = getStandardItemPreview(
        {
          passageTitle: 'Library',
          passageText: 'The library opens early.',
          questions: [{ prompt: 'Q1' }, { prompt: 'Q2' }],
          wordCount: 4,
          listeningEligible: true
        },
        'cocoon'
      );
      expect(cocoonPreview.primary).toBe('[Library] The library opens early.');
      expect(cocoonPreview.secondary).toContain('2 câu con');
      expect(cocoonPreview.secondary).toContain('Đủ chuẩn Nghe');

      const legacyStats = computeLegacyStats({
        en: {
          en_level_4: {
            General: {
              ioe_fill_blank: [{ id: '1' }, { id: '2' }],
              ioe_mcq: [{ id: '3' }]
            }
          }
        },
        zh: {
          zh_level_2: {
            Food: {
              hsk_mcq: [{ id: '4' }]
            }
          }
        }
      });
      expect(legacyStats.total).toBe(4);
      expect(legacyStats.byLevel).toEqual({ en_level_4: 3, zh_level_2: 1 });
    });
  });
});