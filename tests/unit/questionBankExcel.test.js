// ============================================================================
// FILE: tests/unit/questionBankExcel.test.js
// NGUỒN GỐC: Kiểm thử Đơn vị — Phase 3 ($0 Token · 26 ca test trên 6 Suites)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 01/01/2027 - 16:16 (GMT+7)
// NHIỆM VỤ: Bộ 26 ca Unit Tests độc lập ($0 Token, 0 gọi mạng thật) xác minh
//           trọn vẹn 15 chốt chặn kỹ thuật Phase 3 (`P3-1` -> `P3-15`):
//           - Suite 1 (5 ca): Tròn vòng Vocab Excel, suy luận `ask_mode`,
//             Lossless OddOneOut/Pronunciation, Multi-Tab & Override Merge.
//           - Suite 2 (4 ca): Tròn vòng Sentence Excel, tự tái tạo 2 chiều,
//             SpotMistake + sắp xếp Export & 6 Template Offline AutoFilter.
//           - Suite 3 (4 ca): Gom nhóm Cocoon 1-N, `listeningEligible`, chuẩn
//             hóa boolean `TFNG` & Seed đề Excel `isAiGenerated: false` (P3-10).
//           - Suite 4 (5 ca): Chuẩn hóa 5 biến thể URL, tải Sheets XLSX, hạ
//             cấp mượt GViz CSV, HTML Login Wall Detector (P3-6) & GitHub JSON.
//           - Suite 5 (5 ca): Ma trận 9x3, `clearBank` chống ma đĩa (P3-11),
//             Sổ Đen + Khôi phục chống hồi sinh (P3-9), `removeItemOnly` &
//             Di cư Kho cũ `migrateLegacyExamPoolData` 2 lượt Idempotent (P3-7).
//           - Suite 6 (3 ca): Full Backup/Restore 25 khóa IDB + `flushNow`
//             (P3-2), `resetMemory`/`hydrateFromSnapshot` (P3-3/13) & [S17].
// ============================================================================

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { FcDB } from '../../src/services/db.js';
import { InstantDedupLedger } from '../../src/engines/bank/instantDedupLedger.js';
import { QuestionBankStore } from '../../src/engines/bank/questionBankStore.js';
import { QuestionBankExcelUtils } from '../../src/engines/bank/questionBankExcelUtils.js';
import {
  exportFullBackupFile,
  restoreFullBackupFile
} from '../../src/hooks/dataio/backupRestoreUtils.js';
import { migrateLegacyExamPoolData } from '../../src/hooks/useExamPoolLogic.js';

// ============================================================================
// HELPER TẠO FILE/BLOB & RESPONSE GIẢ LẬP AN TOÀN TRÊN JSDOM ($0 TOKEN)
// ============================================================================

/**
 * Tạo đối tượng Blob có gắn sẵn `name` và `arrayBuffer()` ổn định mọi phiên bản jsdom.
 * @param {Uint8Array | string} data
 * @param {string} name
 * @param {string} [mime='application/octet-stream']
 * @returns {Blob}
 */
const makeMockFile = (data, name, mime = 'application/octet-stream') => {
  const bytes =
    data instanceof Uint8Array
      ? data
      : new TextEncoder().encode(String(data ?? ''));
  const blob = new Blob([/** @type {any} */ (bytes)], { type: mime });
  Object.defineProperty(blob, 'name', { value: name, configurable: true });
  Object.defineProperty(blob, 'arrayBuffer', {
    value: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    configurable: true
  });
  Object.defineProperty(blob, 'text', {
    value: async () => new TextDecoder('utf-8').decode(bytes),
    configurable: true
  });
  return blob;
};

/**
 * Tạo đối tượng Response giả lập cho `importBankFromUrl(..., { fetcher })`.
 * @param {Uint8Array | string} body
 * @param {number} [status=200]
 * @returns {any}
 */
const makeMockResponse = (body, status = 200) => {
  const bytes =
    body instanceof Uint8Array
      ? body
      : new TextEncoder().encode(String(body ?? ''));
  return {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  };
};

beforeEach(() => {
  QuestionBankStore.resetMemory();
  InstantDedupLedger.resetMemory();
  if (typeof localStorage !== 'undefined') {
    localStorage.clear();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  QuestionBankStore.resetMemory();
  InstantDedupLedger.resetMemory();
});

// ============================================================================
// SUITE 1 — TRÒN VÒNG VOCAB EXCEL & MULTI-TAB (5 CA)
// ============================================================================

describe('Suite 1 — Tròn vòng Vocab Excel & Smart Multi-Tab (5 ca)', () => {
  it('1.1 Export -> Import tròn vòng vocab_mcq đủ 2 chiều askMode term & def (bảo toàn optionsLang)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'v_term_1',
          level: 'en_level_4',
          contentTier: 'middle',
          subType: 'vocab_mcq',
          askMode: 'term',
          optionsLang: 'vi',
          topic: 'School',
          target: 'library',
          definition: 'thư viện',
          pronunciation: '/ˈlaɪbrəri/',
          distractors: ['bệnh viện', 'sân bay', 'nhà bếp'],
          explanation: 'library là nơi đọc và mượn sách.'
        },
        {
          id: 'v_def_2',
          level: 'en_level_4',
          contentTier: 'high',
          subType: 'vocab_mcq',
          askMode: 'def',
          optionsLang: 'en',
          topic: 'Transport',
          target: 'bicycle',
          definition: 'xe đạp',
          pronunciation: '/ˈbaɪsɪkl/',
          distractors: ['airport', 'hospital', 'umbrella'],
          explanation: 'bicycle nghĩa là xe đạp.'
        }
      ],
      { source: 'excel' }
    );

    const exported = QuestionBankExcelUtils.buildExportWorkbook(
      QuestionBankStore.getBankItems('en', 'vocab'),
      'vocab',
      'en'
    );
    expect(exported.rowCount).toBe(2);
    expect(exported.autoFilterRef).toMatch(/^A1:[A-Z]+3$/);
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(exported.workbook);

    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();

    const file = makeMockFile(bytes, 'vocab_roundtrip.xlsx');
    const res = await QuestionBankExcelUtils.importBankFromFile(file, 'en', 'vocab');
    expect(res.added).toBe(2);

    const restored = QuestionBankStore.getBankItems('en', 'vocab');
    const termItem = restored.find((x) => x.target === 'library');
    const defItem = restored.find((x) => x.target === 'bicycle');

    expect(termItem?.askMode).toBe('term');
    expect(termItem?.optionsLang).toBe('vi');
    expect(termItem?.distractors).toEqual(['bệnh viện', 'sân bay', 'nhà bếp']);

    expect(defItem?.askMode).toBe('def');
    expect(defItem?.optionsLang).toBe('en');
    expect(defItem?.distractors).toEqual(['airport', 'hospital', 'umbrella']);
  });

  it('1.2 Tự suy luận chính xác ask_mode & options_lang khi file Excel tay bỏ trống cột ask_mode (EN & ZH)', () => {
    const enCsv = [
      'level,sub_type,target,definition,distractor_1,distractor_2,distractor_3',
      'en_level_3,vocab_mcq,apple,quả táo,bệnh viện,nhà ga,công viên',
      'en_level_3,vocab_mcq,bridge,cây cầu,tunnel,airport,harbor'
    ].join('\n');

    const enParsed = QuestionBankExcelUtils.parseBankBufferOrText(enCsv, 'vocab', 'en');
    expect(enParsed).toHaveLength(2);
    expect(enParsed[0].askMode).toBe('term');
    expect(enParsed[0].optionsLang).toBe('vi');
    expect(enParsed[1].askMode).toBe('def');
    expect(enParsed[1].optionsLang).toBe('en');

    const zhCsv = [
      'level,sub_type,target,definition,distractor_1,distractor_2,distractor_3',
      'zh_level_2,vocab_mcq,图书馆,thư viện,bệnh viện,công viên,nhà ăn',
      'zh_level_2,vocab_mcq,火车站,nhà ga tàu hỏa,飞机场,电影院,博物馆'
    ].join('\n');

    const zhParsed = QuestionBankExcelUtils.parseBankBufferOrText(zhCsv, 'vocab', 'zh');
    expect(zhParsed).toHaveLength(2);
    expect(zhParsed[0].askMode).toBe('term');
    expect(zhParsed[0].optionsLang).toBe('vi');
    expect(zhParsed[1].askMode).toBe('def');
    expect(zhParsed[1].optionsLang).toBe('zh');
  });

  it('1.3 Lossless Round-Trip cho odd_one_out (words[4]) & pronunciation (words[4] + phonetics[4] qua |)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [
        {
          id: 'odd_01',
          level: 'en_level_3',
          subType: 'odd_one_out',
          target: 'table',
          definition: 'cái bàn',
          words: ['table', 'apple', 'banana', 'orange'],
          explanation: 'Ba từ còn lại là trái cây, table là đồ vật.'
        },
        {
          id: 'pron_01',
          level: 'en_level_5',
          subType: 'pronunciation',
          target: 'h*ou*r',
          definition: 'giờ',
          words: ['h*ou*r', 'h*ou*se', 'm*ou*se', 'cl*ou*d'],
          phonetics: ['/aʊər/', '/haʊs/', '/maʊs/', '/klaʊd/'],
          explanation: 'hour có âm h câm.'
        }
      ],
      { source: 'excel' }
    );

    const exported = QuestionBankExcelUtils.buildExportWorkbook(
      QuestionBankStore.getBankItems('en', 'vocab'),
      'vocab',
      'en'
    );
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(exported.workbook);

    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();

    await QuestionBankExcelUtils.importBankFromFile(
      makeMockFile(bytes, 'lossless_vocab.xlsx'),
      'en',
      'vocab'
    );
    const items = QuestionBankStore.getBankItems('en', 'vocab');
    const odd = items.find((x) => x.subType === 'odd_one_out');
    const pron = items.find((x) => x.subType === 'pronunciation');

    expect(odd?.words).toHaveLength(4);
    expect(odd?.words).toEqual(expect.arrayContaining(['table', 'apple', 'banana', 'orange']));

    expect(pron?.words).toEqual(['h*ou*r', 'h*ou*se', 'm*ou*se', 'cl*ou*d']);
    expect(pron?.phonetics).toEqual(['/aʊər/', '/haʊs/', '/maʊs/', '/klaʊd/']);
  });

  it('1.4 Smart Multi-Tab Parser đọc file nhiều Tab (Level 2, HSK 3) tự suy level từ tên Tab khi ô trống', () => {
    const wbEn = XLSX.utils.book_new();
    const wsL2 = XLSX.utils.aoa_to_sheet([
      ['target', 'definition', 'distractor_1', 'distractor_2', 'distractor_3'],
      ['pencil', 'bút chì', 'cục tẩy', 'quyển sách', 'cái thước']
    ]);
    const wsL6 = XLSX.utils.aoa_to_sheet([
      ['target', 'definition', 'distractor_1', 'distractor_2', 'distractor_3'],
      ['sustainable', 'bền vững', 'tạm thời', 'đắt đỏ', 'nguy hiểm']
    ]);
    XLSX.utils.book_append_sheet(wbEn, wsL2, 'Level 2');
    XLSX.utils.book_append_sheet(wbEn, wsL6, 'Level 6');
    const enBytes = QuestionBankExcelUtils.workbookToUint8Array(wbEn);

    const parsedEn = QuestionBankExcelUtils.parseBankBufferOrText(enBytes, 'vocab', 'en');
    expect(parsedEn).toHaveLength(2);
    expect(parsedEn[0].level).toBe('en_level_2');
    expect(parsedEn[1].level).toBe('en_level_6');

    const wbZh = XLSX.utils.book_new();
    const wsHsk3 = XLSX.utils.aoa_to_sheet([
      ['target', 'definition'],
      ['环境', 'môi trường']
    ]);
    XLSX.utils.book_append_sheet(wbZh, wsHsk3, 'HSK 3');
    const zhBytes = QuestionBankExcelUtils.workbookToUint8Array(wbZh);

    const parsedZh = QuestionBankExcelUtils.parseBankBufferOrText(zhBytes, 'vocab', 'zh');
    expect(parsedZh).toHaveLength(1);
    expect(parsedZh[0].level).toBe('zh_level_3');
  });

  it('1.5 Authoritative Override Merge (P3-8): bản sửa tay từ Excel ghi đè nội dung nhưng giữ nguyên playCount/lastPlayedAt', async () => {
    const vault = QuestionBankStore.autoVault(
      {
        level: 'en_level_4',
        subType: 'vocab_mcq',
        target: 'notebook',
        definition: 'nghĩa AI cũ',
        distractors: ['cái bàn', 'cái ghế', 'cái cặp'],
        explanation: 'Giải thích AI sơ sài.'
      },
      { lang: 'en', bankType: 'vocab', source: 'ai' }
    );
    expect(vault.saved).toBe(true);
    const origId = vault.ids[0];
    QuestionBankStore.markPlayed('en', 'vocab', origId);
    QuestionBankStore.markPlayed('en', 'vocab', origId);

    const beforeItem = QuestionBankStore.getBankItems('en', 'vocab')[0];
    expect(beforeItem.playCount).toBe(2);
    expect(beforeItem.lastPlayedAt).toBeGreaterThan(0);

    const editedCsv = [
      'level,sub_type,ask_mode,target,definition,distractor_1,distractor_2,distractor_3,explanation',
      'en_level_4,vocab_mcq,term,notebook,quyển vở ghi chép,cục tẩy,bút mực,thước kẻ,Đã được giáo viên chuẩn hóa nội dung.'
    ].join('\n');

    const res = await QuestionBankExcelUtils.importBankFromFile(
      makeMockFile(editedCsv, 'edited_vocab.csv', 'text/csv'),
      'en',
      'vocab'
    );
    expect(res.added).toBe(0);
    expect(res.merged).toBe(1);

    const afterItem = QuestionBankStore.getBankItems('en', 'vocab')[0];
    expect(afterItem.id).toBe(origId);
    expect(afterItem.source).toBe('excel');
    expect(afterItem.definition).toBe('quyển vở ghi chép');
    expect(afterItem.explanation).toBe('Đã được giáo viên chuẩn hóa nội dung.');
    expect(afterItem.playCount).toBe(2);
    expect(afterItem.lastPlayedAt).toBe(beforeItem.lastPlayedAt);
  });
});

// ============================================================================
// SUITE 2 — TRÒN VÒNG SENTENCE EXCEL & TEMPLATE OFFLINE (4 CA)
// ============================================================================

describe('Suite 2 — Tròn vòng Sentence Excel & Template Offline (4 ca)', () => {
  it('2.1 Export -> Import tròn vòng fill_blank, tự quy đổi _____ -> [__________] & bật pedagogyVerified/openClozeSafe', async () => {
    const csv = [
      'level,content_tier,origin_type,grammar_topic_id,blank_sentence,target_word,distractor_1,distractor_2,distractor_3,translation,explanation',
      'en_level_4,middle,fill_blank,en4_m_past,She _____ (visit) her aunt yesterday.,visited,visit,visiting,visits,Cô ấy đã thăm dì hôm qua.,Dấu hiệu yesterday dùng thì quá khứ đơn visited.'
    ].join('\n');

    await QuestionBankExcelUtils.importBankFromFile(
      makeMockFile(csv, 'fill_blank.csv', 'text/csv'),
      'en',
      'sentence'
    );
    const saved = QuestionBankStore.getBankItems('en', 'sentence')[0];
    expect(saved.blankSentence).toBe('She [__________] (visit) her aunt yesterday.');
    expect(saved.pedagogyVerified).toBe(true);
    expect(saved.openClozeSafe).toBe(true);

    const exp = QuestionBankExcelUtils.buildExportWorkbook([saved], 'sentence', 'en');
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(exp.workbook);

    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();
    await QuestionBankExcelUtils.importBankFromFile(
      makeMockFile(bytes, 'fill_blank_rt.xlsx'),
      'en',
      'sentence'
    );
    const roundTripped = QuestionBankStore.getBankItems('en', 'sentence')[0];
    expect(roundTripped.blankSentence).toBe('She [__________] (visit) her aunt yesterday.');
    expect(roundTripped.pedagogyVerified).toBe(true);
    expect(roundTripped.openClozeSafe).toBe(true);
  });

  it('2.2 Tự tái tạo full_sentence khi bỏ trống và tự đục lỗ blank_sentence khi chỉ có full_sentence + target_word', () => {
    const csv = [
      'level,origin_type,full_sentence,blank_sentence,target_word,distractor_1,distractor_2,distractor_3,explanation',
      'en_level_3,fill_blank,,They ___ to school every day.,walk,walks,walking,walked,Chủ ngữ số nhiều They dùng động từ nguyên mẫu walk.',
      'en_level_3,fill_blank,My sister plays the piano very well.,,plays,play,playing,played,Chủ ngữ số ít My sister thêm s vào động từ.'
    ].join('\n');

    const parsed = QuestionBankExcelUtils.parseBankBufferOrText(csv, 'sentence', 'en');
    expect(parsed).toHaveLength(2);
    expect(parsed[0].fullSentence).toBe('They walk to school every day.');
    expect(parsed[0].blankSentence).toBe('They [__________] to school every day.');
    expect(parsed[1].blankSentence).toBe('My sister [__________] the piano very well.');
  });

  it('2.3 Lossless Round-Trip spot_mistake (wrongSentence/wrongWord) & tự sắp xếp Export theo level (1->9) -> tier (low->high)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          id: 's_l6_h',
          level: 'en_level_6',
          contentTier: 'high',
          originType: 'fill_blank',
          fullSentence: 'Had she studied harder, she would have passed.',
          blankSentence: '[__________] she studied harder, she would have passed.',
          targetWord: 'Had',
          distractors: ['If', 'Were', 'Should'],
          explanation: 'Đảo ngữ điều kiện loại 3 dùng Had.'
        },
        {
          id: 's_l2_h',
          level: 'en_level_2',
          contentTier: 'high',
          originType: 'fill_blank',
          fullSentence: 'There are three books on the desk.',
          blankSentence: 'There [__________] three books on the desk.',
          targetWord: 'are',
          distractors: ['is', 'am', 'be'],
          explanation: 'Danh từ số nhiều three books đi với are.'
        },
        {
          id: 's_l2_l_spot',
          level: 'en_level_2',
          contentTier: 'low',
          originType: 'spot_mistake',
          fullSentence: 'My brother is very good at chess.',
          wrongSentence: 'My brother is very good in chess.',
          wrongWord: 'in',
          targetWord: 'at',
          distractors: ['in', 'on', 'for'],
          explanation: 'Cụm cố định be good at.'
        }
      ],
      { source: 'excel' }
    );

    const exp = QuestionBankExcelUtils.buildExportWorkbook(
      QuestionBankStore.getBankItems('en', 'sentence'),
      'sentence',
      'en'
    );
    const sheet = exp.workbook.Sheets[exp.sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    expect(/** @type {any[]} */ (rows[1])[0]).toBe('s_l2_l_spot');
    expect(/** @type {any[]} */ (rows[2])[0]).toBe('s_l2_h');
    expect(/** @type {any[]} */ (rows[3])[0]).toBe('s_l6_h');

    const bytes = QuestionBankExcelUtils.workbookToUint8Array(exp.workbook);
    QuestionBankStore.resetMemory();
    InstantDedupLedger.resetMemory();

    await QuestionBankExcelUtils.importBankFromFile(
      makeMockFile(bytes, 'spot_roundtrip.xlsx'),
      'en',
      'sentence'
    );
    const spot = QuestionBankStore.getBankItems('en', 'sentence').find(
      (x) => x.originType === 'spot_mistake'
    );
    expect(spot?.wrongSentence).toBe('My brother is very good in chess.');
    expect(spot?.wrongWord).toBe('in');
    expect(spot?.targetWord).toBe('at');
  });

  it('2.4 buildTemplateWorkbook sinh đủ 6 biến thể mẫu Offline (EN/ZH x 3 Kho) có AutoFilter hợp lệ & parse ngược sạch', () => {
    const langs = /** @type {const} */ (['en', 'zh']);
    const bankTypes = /** @type {const} */ (['vocab', 'sentence', 'cocoon']);

    for (const lang of langs) {
      for (const bankType of bankTypes) {
        QuestionBankStore.resetMemory();
        InstantDedupLedger.resetMemory();

        const tpl = QuestionBankExcelUtils.buildTemplateWorkbook(bankType, lang);
        const ws = tpl.workbook.Sheets[tpl.sheetName];

        expect(tpl.rowCount).toBeGreaterThanOrEqual(2);
        expect(ws['!autofilter']?.ref).toMatch(/^A1:[A-Z]+\d+$/);
        expect(ws['!cols']).toHaveLength(QuestionBankExcelUtils.getBankColumns(bankType).length);

        const bytes = QuestionBankExcelUtils.workbookToUint8Array(tpl.workbook);
        const parsed = QuestionBankExcelUtils.parseBankBufferOrText(bytes, bankType, lang);
        expect(parsed.length).toBeGreaterThanOrEqual(1);

        const batch = QuestionBankStore.saveBatch(lang, bankType, parsed, { source: 'excel' });
        expect(batch.added).toBe(parsed.length);
        expect(batch.skipped).toBe(0);
      }
    }
  });
});

// ============================================================================
// SUITE 3 — TRÒN VÒNG COCOON EXCEL 1 - N (4 CA)
// ============================================================================

describe('Suite 3 — Tròn vòng Cocoon Excel 1 - N & Seed Excel (4 ca)', () => {
  it('3.1 Gom nhóm 1 - N theo cocoon_id, kế thừa passage_text/level/topic từ dòng đầu cho dòng con để trống', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        'cocoon_id', 'level', 'content_tier', 'origin_game', 'topic',
        'passage_title', 'passage_text', 'q_type', 'q_prompt', 'q_answer',
        'q_distractor_1', 'q_distractor_2', 'q_distractor_3', 'q_explanation'
      ],
      [
        'coc_solar_01', 'en_level_4', 'middle', 'reading', 'Science',
        'Solar Energy', 'Solar panels turn sunlight into clean electricity for homes.',
        'mcq', 'What do solar panels produce?', 'Clean electricity',
        'Hot water', 'Wind power', 'Coal gas', 'Đoạn văn nêu clean electricity.'
      ],
      [
        'coc_solar_01', '', '', '', '', '', '',
        'tfng', 'Solar panels use moonlight.', 'False', '', '', '', 'Chúng dùng sunlight.'
      ],
      [
        '', '', '', '', '', '', '',
        'fill_blank', 'Solar panels turn [__________] into clean electricity.', 'sunlight',
        '', '', '', 'Điền sunlight theo câu gốc.'
      ]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Cocoon_Bank');
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(wb);

    const parsed = QuestionBankExcelUtils.parseBankBufferOrText(bytes, 'cocoon', 'en');
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe('coc_solar_01');
    expect(parsed[0].level).toBe('en_level_4');
    expect(parsed[0].topic).toBe('Science');
    expect(parsed[0].passageTitle).toBe('Solar Energy');
    expect(parsed[0].questions).toHaveLength(3);
  });

  it('3.2 Tự tính wordCount, mcqCount và cờ listeningEligible (đoạn ngắn true vs bài đọc dài false)', () => {
    const shortPassage =
      'Tom wakes up at six every morning and rides his bike to school with his best friend Minh.';
    const longPassage = Array.from({ length: 145 }, (_, idx) => `word${idx}`).join(' ') + '.';

    QuestionBankStore.saveBatch(
      'en',
      'cocoon',
      [
        {
          id: 'coc_short',
          level: 'en_level_4',
          originGame: 'reading',
          passageText: shortPassage,
          questions: [
            { type: 'mcq', prompt: 'When does Tom wake up?', answer: 'At six', distractors: ['At seven', 'At eight', 'At nine'] },
            { type: 'tfng', prompt: 'Tom rides a bike to school.', answer: 'True', distractors: [] }
          ]
        },
        {
          id: 'coc_long',
          level: 'en_level_7',
          originGame: 'reading',
          passageText: longPassage,
          questions: [
            { type: 'mcq', prompt: 'What is the main topic?', answer: 'Topic A', distractors: ['B', 'C', 'D'] }
          ]
        }
      ],
      { source: 'excel' }
    );

    const list = QuestionBankStore.getBankItems('en', 'cocoon');
    const shortRec = list.find((c) => c.id === 'coc_short');
    const longRec = list.find((c) => c.id === 'coc_long');

    expect(shortRec?.wordCount).toBe(18);
    expect(shortRec?.mcqCount).toBe(2);
    expect(shortRec?.listeningEligible).toBe(true);

    expect(longRec?.wordCount).toBe(145);
    expect(longRec?.listeningEligible).toBe(false);
  });

  it('3.3 Chuẩn hóa ô boolean Excel true/false cho tfng sang True/False và bảo toàn đủ 3 dạng mcq, tfng, fill_blank', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        'cocoon_id', 'level', 'origin_game', 'passage_text', 'q_type',
        'q_prompt', 'q_answer', 'q_distractor_1', 'q_distractor_2', 'q_distractor_3'
      ],
      ['coc_bool', 'en_level_5', 'listening', 'The museum opens on Tuesday and closes on Sunday.', 'tfng', 'The museum opens on Tuesday.', true, '', '', ''],
      ['coc_bool', '', '', '', 'tfng', 'The museum opens on Sunday.', false, '', '', ''],
      ['coc_bool', '', '', '', 'tfng', 'Tickets cost ten dollars.', 'ng', '', '', ''],
      ['coc_bool', '', '', '', 'mcq', 'When does it close?', 'Sunday', 'Monday', 'Tuesday', 'Friday'],
      ['coc_bool', '', '', '', 'fill_blank', 'The museum opens on [__________].', 'Tuesday', '', '', '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Cocoon_Bank');
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(wb);

    const parsed = QuestionBankExcelUtils.parseBankBufferOrText(bytes, 'cocoon', 'en');
    expect(parsed).toHaveLength(1);
    const qs = parsed[0].questions;
    expect(qs.map((q) => q.type)).toEqual(['tfng', 'tfng', 'tfng', 'mcq', 'fill_blank']);
    expect(qs[0].answer).toBe('True');
    expect(qs[1].answer).toBe('False');
    expect(qs[2].answer).toBe('Not Given');
  });

  it('3.4 Seed đề Excel có isAiGenerated: false vào InstantDedupLedger thành công (P3-10) khiến checkCandidate bắt trùng ngay', () => {
    const sentenceText = 'The children played football in the central park yesterday afternoon.';
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          level: 'en_level_4',
          contentTier: 'middle',
          originType: 'fill_blank',
          fullSentence: sentenceText,
          blankSentence: 'The children [__________] football in the central park yesterday afternoon.',
          targetWord: 'played',
          distractors: ['play', 'plays', 'playing'],
          explanation: 'Quá khứ đơn với yesterday afternoon.',
          isAiGenerated: false
        }
      ],
      { source: 'excel' }
    );

    // Kiểm tra thêm trực tiếp nhánh `seedFromBankItems` khi object có sẵn `isAiGenerated: false`
    InstantDedupLedger.seedFromBankItems('en', 'sentence', [
      {
        level: 'en_level_4',
        contentTier: 'middle',
        fullSentence: 'Doctors work hard at the local clinic every winter.',
        targetWord: 'work',
        source: 'excel',
        isAiGenerated: false
      }
    ]);

    const dup1 = InstantDedupLedger.checkCandidate(
      { fullSentence: sentenceText, targetWord: 'played' },
      { lang: 'en', bankType: 'sentence', level: 'en_level_4', contentTier: 'middle' }
    );
    const dup2 = InstantDedupLedger.checkCandidate(
      { fullSentence: 'Doctors work hard at the local clinic every winter.', targetWord: 'work' },
      { lang: 'en', bankType: 'sentence', level: 'en_level_4', contentTier: 'middle' }
    );

    expect(dup1.isDuplicate).toBe(true);
    expect(dup1.reason).toBe('exact');
    expect(dup2.isDuplicate).toBe(true);
    expect(dup2.reason).toBe('exact');
  });
});

// ============================================================================
// SUITE 4 — TẢI LINK GOOGLE SHEETS, GOOGLE DRIVE & GITHUB STATIC (5 CA)
// ============================================================================

describe('Suite 4 — Tải Link Google Sheets, Google Drive & GitHub Static (5 ca)', () => {
  it('4.1 resolveRemoteBankUrl chuẩn hóa chính xác đủ 5 biến thể URL + chặn link không hợp lệ', () => {
    const rSheet = QuestionBankExcelUtils.resolveRemoteBankUrl(
      'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=42'
    );
    expect(rSheet.provider).toBe('google_sheets');
    expect(rSheet.directFirst).toBe(false);
    expect(rSheet.urls[0]).toContain('/export?format=xlsx');
    expect(rSheet.urls[1]).toContain('/gviz/tq?tqx=out:csv&gid=42');

    const rPub = QuestionBankExcelUtils.resolveRemoteBankUrl(
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vTestPublishedKey12345/pubhtml'
    );
    expect(rPub.provider).toBe('google_sheets_pub');
    expect(rPub.urls[0]).toContain('/pub?output=csv');

    const rDrive = QuestionBankExcelUtils.resolveRemoteBankUrl(
      'https://drive.google.com/file/d/1DriveFileIdAbCdEf123456/view?usp=sharing'
    );
    expect(rDrive.provider).toBe('google_drive');
    expect(rDrive.urls[0]).toBe(
      'https://drive.google.com/uc?export=download&id=1DriveFileIdAbCdEf123456'
    );

    const rGh = QuestionBankExcelUtils.resolveRemoteBankUrl(
      'https://github.com/org/repo/blob/main/public/banks/en_vocab.json'
    );
    expect(rGh.provider).toBe('github_raw');
    expect(rGh.directFirst).toBe(true);
    expect(rGh.urls[0]).toBe(
      'https://raw.githubusercontent.com/org/repo/main/public/banks/en_vocab.json'
    );

    const rStatic = QuestionBankExcelUtils.resolveRemoteBankUrl('/banks/zh_cocoon.json');
    expect(rStatic.provider).toBe('static_url');
    expect(rStatic.directFirst).toBe(true);

    const rInvalid = QuestionBankExcelUtils.resolveRemoteBankUrl('not a valid link');
    expect(rInvalid.provider).toBe('invalid');
  });

  it('4.2 Tải Google Sheets XLSX (chữ ký ZIP PK) thành công và gắn nguồn bảo vệ source: sheet', async () => {
    const tpl = QuestionBankExcelUtils.buildTemplateWorkbook('vocab', 'en');
    const bytes = QuestionBankExcelUtils.workbookToUint8Array(tpl.workbook);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'

    const fetcher = vi.fn(async () => makeMockResponse(bytes, 200));
    const res = await QuestionBankExcelUtils.importBankFromUrl(
      'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0',
      'en',
      'vocab',
      { fetcher }
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.provider).toBe('google_sheets');
    expect(res.added).toBe(3);
    const items = QuestionBankStore.getBankItems('en', 'vocab');
    expect(items.every((it) => it.source === 'sheet')).toBe(true);
  });

  it('4.3 Hạ cấp mượt từ XLSX lỗi sang GViz CSV và nạp sạch vào Kho Đề', async () => {
    const csvPayload = [
      'level,origin_type,full_sentence,blank_sentence,target_word,distractor_1,distractor_2,distractor_3,explanation',
      'en_level_4,fill_blank,She has lived here since 2020.,She has [__________] here since 2020.,lived,live,living,lives,Hiện tại hoàn thành have/has + V3.'
    ].join('\n');

    /** @type {string[]} */
    const attemptedUrls = [];
    const fetcher = vi.fn(async (url) => {
      attemptedUrls.push(url);
      if (url.includes('export?format=xlsx')) {
        return makeMockResponse('Forbidden', 403);
      }
      return makeMockResponse(csvPayload, 200);
    });

    const res = await QuestionBankExcelUtils.importBankFromUrl(
      'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=99',
      'en',
      'sentence',
      { fetcher }
    );

    expect(attemptedUrls).toHaveLength(2);
    expect(res.resolvedUrl).toContain('gviz/tq?tqx=out:csv&gid=99');
    expect(res.added).toBe(1);
    expect(QuestionBankStore.getBankItems('en', 'sentence')[0].source).toBe('sheet');
  });

  it('4.4 HTML Login Wall Detector (P3-6): Google trả trang <!DOCTYPE html> báo lỗi rõ quyền chia sẻ & không nạp rác', async () => {
    const htmlWall =
      '<!DOCTYPE html><html><head><title>Sign in</title></head><body>accounts.google.com ServiceLogin</body></html>';
    const fetcher = vi.fn(async () => makeMockResponse(htmlWall, 200));

    await expect(
      QuestionBankExcelUtils.importBankFromUrl(
        'https://drive.google.com/file/d/1PrivateDriveFile123456/view',
        'en',
        'sentence',
        { fetcher }
      )
    ).rejects.toThrow(/đăng nhập HTML|chia sẻ công khai/i);

    expect(QuestionBankStore.getBankItems('en', 'sentence')).toHaveLength(0);
  });

  it('4.5 Tải GitHub Static .json trực tiếp và tự Seed sang InstantDedupLedger', async () => {
    const jsonPayload = JSON.stringify({
      items: [
        {
          id: 'gh_s_1',
          level: 'en_level_5',
          contentTier: 'high',
          originType: 'fill_blank',
          fullSentence: 'Although it rained heavily, the athletes completed the marathon.',
          blankSentence: '[__________] it rained heavily, the athletes completed the marathon.',
          targetWord: 'Although',
          distractors: ['Because', 'Despite', 'However'],
          explanation: 'Although + mệnh đề chỉ sự nhượng bộ.'
        }
      ]
    });

    const fetcher = vi.fn(async () => makeMockResponse(jsonPayload, 200));
    const res = await QuestionBankExcelUtils.importBankFromUrl(
      'https://github.com/team/flashcard/blob/main/public/banks/en_sentence.json',
      'en',
      'sentence',
      { fetcher }
    );

    expect(res.provider).toBe('github_raw');
    expect(res.resolvedUrl).toBe(
      'https://raw.githubusercontent.com/team/flashcard/main/public/banks/en_sentence.json'
    );
    expect(res.added).toBe(1);

    const dup = InstantDedupLedger.checkCandidate(
      {
        fullSentence: 'Although it rained heavily, the athletes completed the marathon.',
        targetWord: 'Although'
      },
      { lang: 'en', bankType: 'sentence', level: 'en_level_5', contentTier: 'high' }
    );
    expect(dup.isDuplicate).toBe(true);
  });
});

// ============================================================================
// SUITE 5 — QUẢN TRỊ KHO ĐỀ, SỔ ĐEN RACE-SAFE & DI CƯ KHO CŨ (5 CA)
// ============================================================================

describe('Suite 5 — Quản trị Kho Đề, Sổ Đen Race-Safe & Di cư Kho cũ (5 ca)', () => {
  it('5.1 getMatrixStats thống kê chính xác Ma trận 9x3 & clearBank xóa đúng 1 kho chống ma đĩa (P3-11)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ level: 'en_level_2', contentTier: 'low', target: 'desk', definition: 'bàn học' }],
      { source: 'excel' }
    );
    QuestionBankStore.saveBatch(
      'en',
      'sentence',
      [
        {
          level: 'en_level_4',
          contentTier: 'middle',
          originType: 'fill_blank',
          fullSentence: 'She reads books every night.',
          blankSentence: 'She [__________] books every night.',
          targetWord: 'reads',
          distractors: ['read', 'reading', 'readed'],
          explanation: 'Hiện tại đơn ngôi thứ 3 số ít.'
        },
        {
          level: 'en_level_4',
          contentTier: 'high',
          originType: 'fill_blank',
          fullSentence: 'Neither Tom nor his friends were late.',
          blankSentence: 'Neither Tom nor his friends [__________] late.',
          targetWord: 'were',
          distractors: ['was', 'is', 'be'],
          explanation: 'Động từ chia theo chủ ngữ gần nhất friends.'
        }
      ],
      { source: 'excel' }
    );
    QuestionBankStore.saveBatch(
      'en',
      'cocoon',
      [
        {
          level: 'en_level_4',
          contentTier: 'middle',
          passageText: 'A short passage about rainy days in April.',
          questions: [{ type: 'tfng', prompt: 'It rains in April.', answer: 'True' }]
        }
      ],
      { source: 'excel' }
    );

    const matrixStats = QuestionBankStore.getMatrixStats('en');
    expect(matrixStats.matrix).toHaveLength(9);
    expect(matrixStats.total).toBe(4);
    expect(matrixStats.matrix[1]).toMatchObject({ level: 'en_level_2', low: 1, vocab: 1, total: 1 });
    expect(matrixStats.matrix[3]).toMatchObject({
      level: 'en_level_4',
      middle: 2,
      high: 1,
      sentence: 2,
      cocoon: 1,
      total: 3
    });

    // Giả lập đĩa có dữ liệu cũ -> sau clearBank, ensureHydrated không được hồi sinh (P3-11)
    vi.stubGlobal('indexedDB', {});
    vi.spyOn(FcDB, 'get').mockResolvedValue([
      { id: 'stale_disk', level: 'en_level_4', fullSentence: 'Stale disk sentence.' }
    ]);
    vi.spyOn(FcDB, 'set').mockResolvedValue(true);

    const cleared = QuestionBankStore.clearBank('en', 'sentence');
    expect(cleared).toBe(2);
    await QuestionBankStore.ensureHydrated('en', 'sentence');

    expect(QuestionBankStore.getBankItems('en', 'sentence')).toHaveLength(0);
    expect(QuestionBankStore.getBankItems('en', 'vocab')).toHaveLength(1);
    expect(QuestionBankStore.getBankItems('en', 'cocoon')).toHaveLength(1);
  });

  it('5.2 Sổ Đen Blacklist CRUD: cấm -> chặn nhập lại -> khôi phục -> nhập lại thành công & chống hồi sinh khi Hydrate (P3-9)', async () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ id: 'v_ban_1', level: 'en_level_3', target: 'volcano', definition: 'núi lửa' }],
      { source: 'excel' }
    );
    const saved = QuestionBankStore.getBankItems('en', 'vocab')[0];
    const hash = saved.exactHash;

    expect(QuestionBankStore.removeAndBlacklist('en', 'vocab', 'v_ban_1', 'bad_item')).toBe(true);
    expect(InstantDedupLedger.getBlacklist('en')).toHaveLength(1);
    expect(InstantDedupLedger.isBlacklisted('en', hash)).toBe(true);

    // Đang trong Sổ Đen -> bị chặn nhập lại
    const blocked = QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ level: 'en_level_3', target: 'volcano', definition: 'núi lửa' }],
      { source: 'excel' }
    );
    expect(blocked.added).toBe(0);
    expect(blocked.skipped).toBe(1);

    // Gỡ khỏi Sổ Đen -> nhập lại thành công
    expect(InstantDedupLedger.removeFromBlacklist('en', hash)).toBe(true);
    expect(InstantDedupLedger.getBlacklist('en')).toHaveLength(0);
    const reAdded = QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ level: 'en_level_3', target: 'volcano', definition: 'núi lửa' }],
      { source: 'excel' }
    );
    expect(reAdded.added).toBe(1);

    // P3-9: Gỡ mã băm TRƯỚC khi Hydrate xong -> dữ liệu đĩa cũ không làm hồi sinh
    InstantDedupLedger.resetMemory();
    vi.stubGlobal('indexedDB', {});
    vi.spyOn(FcDB, 'get').mockResolvedValue({
      version: 1,
      partitions: {},
      blacklist: {
        [hash]: { ts: 1000, reason: 'stale_disk_ban' },
        other_hash: { ts: 1000, reason: 'keep_this_ban' }
      }
    });
    vi.spyOn(FcDB, 'set').mockResolvedValue(true);

    InstantDedupLedger.removeFromBlacklist('en', hash);
    await InstantDedupLedger.ensureHydrated('en');

    expect(InstantDedupLedger.isBlacklisted('en', hash)).toBe(false);
    expect(InstantDedupLedger.isBlacklisted('en', 'other_hash')).toBe(true);
  });

  it('5.3 removeItemOnly xóa khỏi Kho Đề nhưng không đưa vào Sổ Đen Blacklist', () => {
    QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ id: 'v_soft_1', level: 'en_level_2', target: 'garden', definition: 'khu vườn' }],
      { source: 'excel' }
    );
    const hash = QuestionBankStore.getBankItems('en', 'vocab')[0].exactHash;

    expect(QuestionBankStore.removeItemOnly('en', 'vocab', 'v_soft_1')).toBe(true);
    expect(QuestionBankStore.getBankItems('en', 'vocab')).toHaveLength(0);
    expect(InstantDedupLedger.isBlacklisted('en', hash)).toBe(false);

    const reImport = QuestionBankStore.saveBatch(
      'en',
      'vocab',
      [{ level: 'en_level_2', target: 'garden', definition: 'khu vườn' }],
      { source: 'excel' }
    );
    expect(reImport.added).toBe(1);
  });

  it('5.4 migrateLegacyExamPoolData gom ielts_reading_passage + câu con theo passageGroup thành cocoon & bỏ khóa _vi', () => {
    const legacyPool = {
      en: {
        en_level_5: {
          Environment: {
            ielts_reading_passage: [
              {
                id: 'p_1',
                content: {
                  passageGroup: 'grp_ocean',
                  title: 'Ocean Life',
                  passage: 'Coral reefs protect coastlines and provide homes for thousands of fish.',
                  translation: 'Rạn san hô bảo vệ bờ biển.'
                }
              }
            ],
            ielts_reading_mcq: [
              {
                id: 'q_1',
                content: {
                  passageGroup: 'grp_ocean',
                  term: 'What do coral reefs protect?',
                  options: [
                    { text: 'Coastlines', isCorrect: true },
                    { text: 'Deserts', isCorrect: false },
                    { text: 'Mountains', isCorrect: false },
                    { text: 'Forests', isCorrect: false }
                  ],
                  explanation: 'Bài đọc nêu protect coastlines.'
                }
              }
            ],
            ielts_reading_fill_blank: [
              {
                id: 'q_2',
                content: {
                  passageGroup: 'grp_ocean',
                  displaySentence: 'Coral reefs provide [__________] for fish.',
                  targetWord: 'homes',
                  explanation: 'Từ cần điền là homes.'
                }
              }
            ],
            ioe_fill_blank: [
              {
                id: 'fb_1',
                content: {
                  displaySentence: 'She [__________] to Dalat last summer.',
                  targetWord: 'went',
                  distractors: ['go', 'goes', 'going'],
                  hint: 'Cô ấy đã đi Đà Lạt hè năm ngoái.',
                  explanation: 'Quá khứ đơn của go là went.'
                }
              }
            ],
            ioe_odd_one_out: [
              {
                id: 'odd_1',
                content: {
                  words: ['dog', 'cat', 'bird', 'chair'],
                  oddWord: 'chair',
                  explanation: 'chair là đồ vật, 3 từ còn lại là động vật.'
                }
              }
            ]
          }
        }
      },
      zh: {
        zh_level_2: {
          Daily: {
            hsk_fill_blank: [
              {
                id: 'zh_fb_1',
                content: {
                  displaySentence: '我每天早上喝一[__________]牛奶。',
                  targetWord: '杯',
                  distractors: ['本', '张', '条'],
                  explanation: 'Lượng từ cho sữa là 杯.'
                }
              }
            ]
          }
        }
      },
      vi: {
        vi_level_1: {
          Legacy: {
            ioe_multiple_choice: [
              {
                id: 'vi_drop_1',
                content: { term: 'xin chào', definition: 'hello', explanation: 'Bỏ qua.' }
              }
            ]
          }
        }
      }
    };

    const res = migrateLegacyExamPoolData(legacyPool);
    expect(res.byLang.en.cocoon).toBe(1);
    expect(res.byLang.en.sentence).toBe(1);
    expect(res.byLang.en.vocab).toBe(1);
    expect(res.byLang.zh.sentence).toBe(1);

    const enCocoons = QuestionBankStore.getBankItems('en', 'cocoon');
    expect(enCocoons).toHaveLength(1);
    expect(enCocoons[0].questions).toHaveLength(2);
    expect(enCocoons[0].source).toBe('legacy');

    const enVocabs = QuestionBankStore.getBankItems('en', 'vocab');
    expect(enVocabs[0].target).toBe('chair');
    expect(enVocabs[0].source).toBe('legacy');
  });

  it('5.5 Bấm di cư migrateLegacyExamPoolData lần 2 đạt Idempotent 100% (added: 0)', () => {
    const legacyPool = {
      en: {
        en_level_4: {
          School: {
            ioe_fill_blank: [
              {
                id: 'leg_fb_idem',
                content: {
                  displaySentence: 'We [__________] English every Monday.',
                  targetWord: 'study',
                  distractors: ['studies', 'studying', 'studied'],
                  explanation: 'Hiện tại đơn với every Monday.'
                }
              }
            ]
          }
        }
      }
    };

    const firstRun = migrateLegacyExamPoolData(legacyPool);
    expect(firstRun.added).toBe(1);

    const secondRun = migrateLegacyExamPoolData(legacyPool);
    expect(secondRun.added).toBe(0);
    expect(QuestionBankStore.getBankItems('en', 'sentence')).toHaveLength(1);
  });
});

// ============================================================================
// SUITE 6 — FULL BACKUP & RESTORE 25 KHÓA INDEXEDDB (3 CA)
// ============================================================================

describe('Suite 6 — Full Backup & Restore 25 Khóa IndexedDB + Chốt [S17] (3 ca)', () => {
  it('6.1 exportFullBackupFile xả flushNow() trước khi đọc, đóng gói đủ 6 Kho Đề + 2 Sổ Tay + fc_qbank_url_*', async () => {
    const spyBankFlush = vi.spyOn(QuestionBankStore, 'flushNow');
    const spyLedgerFlush = vi.spyOn(InstantDedupLedger, 'flushNow');

    QuestionBankStore.saveBatch('en', 'vocab', [{ level: 'en_level_1', target: 'sun', definition: 'mặt trời' }], { source: 'excel' });
    QuestionBankStore.saveBatch('en', 'sentence', [{ level: 'en_level_4', originType: 'fill_blank', fullSentence: 'The sun rises in the east.', blankSentence: 'The sun [__________] in the east.', targetWord: 'rises', distractors: ['rise', 'rising', 'rose'], explanation: 'Sự thật hiển nhiên.' }], { source: 'excel' });
    QuestionBankStore.saveBatch('en', 'cocoon', [{ level: 'en_level_4', passageText: 'Short weather forecast for Monday.', questions: [{ type: 'tfng', prompt: 'Forecast for Monday.', answer: 'True' }] }], { source: 'excel' });
    QuestionBankStore.saveBatch('zh', 'vocab', [{ level: 'zh_level_1', target: '太阳', definition: 'mặt trời' }], { source: 'excel' });
    QuestionBankStore.saveBatch('zh', 'sentence', [{ level: 'zh_level_2', originType: 'fill_blank', fullSentence: '今天天气很好。', blankSentence: '今天[__________]很好。', targetWord: '天气', distractors: ['时间', '地方', '朋友'], explanation: 'Thời tiết hôm nay rất đẹp.' }], { source: 'excel' });
    QuestionBankStore.saveBatch('zh', 'cocoon', [{ level: 'zh_level_2', passageText: '今天是星期天，我去公园散步。', questions: [{ type: 'tfng', prompt: '今天是星期天。', answer: 'True' }] }], { source: 'excel' });

    InstantDedupLedger.addToBlacklist('en', 'deadbeef00000001', 'test_ban_en');
    InstantDedupLedger.addToBlacklist('zh', 'deadbeef00000002', 'test_ban_zh');
    localStorage.setItem(
      'fc_qbank_url_en_sentence',
      'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit'
    );

    const backup = await exportFullBackupFile({ skipDownload: true });
    expect(spyBankFlush).toHaveBeenCalledTimes(1);
    expect(spyLedgerFlush).toHaveBeenCalledTimes(1);

    expect(backup.payload.fc_qbank_en_vocab).toBeDefined();
    expect(backup.payload.fc_qbank_en_sentence).toBeDefined();
    expect(backup.payload.fc_qbank_en_cocoon).toBeDefined();
    expect(backup.payload.fc_qbank_zh_vocab).toBeDefined();
    expect(backup.payload.fc_qbank_zh_sentence).toBeDefined();
    expect(backup.payload.fc_qbank_zh_cocoon).toBeDefined();
    expect(backup.payload.fc_instant_dedup_en).toBeDefined();
    expect(backup.payload.fc_instant_dedup_zh).toBeDefined();
    expect(backup.payload.fc_qbank_url_en_sentence).toContain('docs.google.com/spreadsheets');
  });

  it('6.2 restoreFullBackupFile xóa sạch RAM cũ và phục hồi trọn 6 Kho Đề & 2 Sổ Tay lên RAM Mirror (P3-3/P3-13)', async () => {
    QuestionBankStore.saveBatch('en', 'vocab', [{ id: 'keep_en_v', level: 'en_level_3', target: 'mountain', definition: 'ngọn núi' }], { source: 'sheet' });
    QuestionBankStore.saveBatch('zh', 'sentence', [{ id: 'keep_zh_s', level: 'zh_level_2', originType: 'fill_blank', fullSentence: '我喜欢喝绿茶。', blankSentence: '我喜欢喝[__________]。', targetWord: '绿茶', distractors: ['书包', '桌椅', '手机'], explanation: 'Thích uống trà xanh.' }], { source: 'excel' });
    InstantDedupLedger.addToBlacklist('en', 'ban_hash_restore_en', 'user_deleted');
    InstantDedupLedger.addToBlacklist('zh', 'ban_hash_restore_zh', 'user_deleted');
    localStorage.setItem('fc_qbank_url_zh_sentence', 'https://raw.githubusercontent.com/u/r/main/zh.json');

    const { payload } = await exportFullBackupFile({ skipDownload: true });

    // Làm bẩn RAM Mirror & xóa localStorage trước khi Restore
    QuestionBankStore.saveBatch('en', 'vocab', [{ id: 'polluted_dummy', level: 'en_level_1', target: 'pollution', definition: 'ô nhiễm' }], { source: 'ai' });
    localStorage.clear();

    const backupFile = makeMockFile(JSON.stringify(payload), 'backup_25keys.json', 'application/json');
    const restored = await restoreFullBackupFile(backupFile);
    expect(restored.count).toBeGreaterThanOrEqual(5);

    const enVocab = QuestionBankStore.getBankItems('en', 'vocab');
    expect(enVocab).toHaveLength(1);
    expect(enVocab[0].id).toBe('keep_en_v');
    expect(enVocab.find((x) => x.id === 'polluted_dummy')).toBeUndefined();

    expect(QuestionBankStore.getBankItems('zh', 'sentence')).toHaveLength(1);
    expect(InstantDedupLedger.isBlacklisted('en', 'ban_hash_restore_en')).toBe(true);
    expect(InstantDedupLedger.isBlacklisted('zh', 'ban_hash_restore_zh')).toBe(true);
    expect(localStorage.getItem('fc_qbank_url_zh_sentence')).toBe(
      'https://raw.githubusercontent.com/u/r/main/zh.json'
    );
  });

  it('6.3 Chốt bảo vệ [S17]: chặn tái sinh fc_lang = vi và loại bỏ tuyệt đối mọi khóa _vi khi Restore', async () => {
    const legacyBackup = {
      fc_lang: JSON.stringify('vi'),
      fc_ui_lang: JSON.stringify('vi'),
      fc_qbank_vi_vocab: JSON.stringify([{ level: 'vi_level_1', target: 'xin chào' }]),
      fc_qbank_url_vi_vocab: 'https://example.com/vi.xlsx',
      fc_instant_dedup_vi: JSON.stringify({ version: 1, partitions: {}, blacklist: {} }),
      fc_notebook_vi: JSON.stringify([{ term: 'cũ' }]),
      fc_qbank_en_vocab: JSON.stringify([
        { id: 'valid_en_s17', level: 'en_level_4', target: 'compass', definition: 'la bàn', source: 'excel' }
      ])
    };

    const file = makeMockFile(JSON.stringify(legacyBackup), 'legacy_s17.json', 'application/json');
    await restoreFullBackupFile(file);

    expect(JSON.parse(localStorage.getItem('fc_lang') || '""')).toBe('en');
    expect(JSON.parse(localStorage.getItem('fc_ui_lang') || '""')).toBe('vi');
    expect(localStorage.getItem('fc_qbank_url_vi_vocab')).toBeNull();
    expect(localStorage.getItem('fc_notebook_vi')).toBeNull();
    expect(QuestionBankStore.getBankItems('en', 'vocab')).toHaveLength(1);
    expect(QuestionBankStore.getBankItems('en', 'vocab')[0].target).toBe('compass');
  });
});