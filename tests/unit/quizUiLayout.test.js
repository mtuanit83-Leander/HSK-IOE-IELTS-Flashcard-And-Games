// ============================================================================
// FILE: tests/unit/quizUiLayout.test.js
// NGUỒN GỐC: Kiểm định Đơn vị (Unit Tests — Vitest) cho Cụm Quiz UI Đa Thiết bị
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 21/12/2026 - 00:18 (GMT+7)
// NHIỆM VỤ: Kiểm định toàn diện mô-đun Pure JS `src/features/games/quiz/quizUiHelpers.js`:
//           1. Động cơ `computeQuizLayoutDensity`:
//              - Phân loại chuẩn 4 mức mật độ (`compact_vocab`, `vocab_extended`,
//                `sentence_medium`, `sentence_long`).
//              - Bảo vệ sắc nét chữ Hán ngắn (`顾客`) trên Mobile & chữ Hán ở
//                đáp án chiều Đảo ngược (`isReverse`).
//              - Lưới đáp án 2 chiều thông minh (`sm:grid-cols-2`, `lg:grid-cols-2`,
//                `grid-cols-1` > 125 ký tự) & cờ `isLandscapeSingleCol`.
//              - Khóa sàn đọc tối thiểu `>= 13px` (`0.8125rem`) và tôn trọng
//                `settings.fontSize` / `settings.backFontSize` trên Desktop.
//              - Đồng bộ căn hàng `isChecking` (`items-start`) và căn lề câu hỏi
//                giữa `read` vs `listen`.
//           2. Toàn bộ hàm tiện ích Pure JS: `getQuizThemeStyle`, `normalizeNotebookKey`
//              (Unicode NFC), `formatResultCountdown`, `hasWrongIndex` (Set & Array),
//              `sanitizeTimeLimit`, `formatLevelBadge` (Array Armor) và lưu/đọc
//              cấu hình `saveQuizConfig` / `getSavedQuizConfig`.
// ============================================================================

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  VALID_TIME_LIMITS,
  getQuizThemeStyle,
  normalizeNotebookKey,
  formatResultCountdown,
  hasWrongIndex,
  sanitizeTimeLimit,
  getSavedQuizConfig,
  saveQuizConfig,
  formatLevelBadge,
  computeQuizLayoutDensity
} from '../../src/features/games/quiz/quizUiHelpers.js';

/**
 * Tạo bộ giả lập localStorage nhẹ trong RAM khi môi trường chạy test là Node thuần.
 */
const createMemoryStorage = () => {
  /** @type {Map<string, string>} */
  const store = new Map();
  return {
    /** @param {string} key */
    getItem: (key) => (store.has(key) ? store.get(key) ?? null : null),
    /**
     * @param {string} key
     * @param {string} val
     */
    setItem: (key, val) => {
      store.set(String(key), String(val));
    },
    /** @param {string} key */
    removeItem: (key) => {
      store.delete(String(key));
    },
    clear: () => {
      store.clear();
    }
  };
};

describe('quizUiHelpers — Động cơ bố cục đa thiết bị computeQuizLayoutDensity', () => {
  it('phân loại compact_vocab và bảo vệ nét chữ Hán ngắn (顾客) trên Mobile & Desktop', () => {
    const res = computeQuizLayoutDensity({
      questionText: '顾客',
      optionDisplayTexts: ['Khách hàng', 'Nhân viên', 'Giám đốc', 'Người bán'],
      isSentenceQuestion: false,
      isReverse: false,
      isReverseListen: false,
      isChecking: false,
      gameMode: 'read',
      settings: { fontSize: 2.2, backFontSize: 1.15 }
    });

    expect(res.densityMode).toBe('compact_vocab');
    expect(res.isSentenceLayout).toBe(false);
    expect(res.isLongSentence).toBe(false);
    expect(res.optionsGridClass).toBe('grid-cols-1 sm:grid-cols-2');
    expect(res.stageMaxWidthClass).toBe('max-w-3xl');
    expect(res.isLandscapeSingleCol).toBe(false);
    expect(res.optionRowAlignClass).toBe('items-center');
    expect(res.metrics.questionHasHanzi).toBe(true);

    // Chữ Hán ngắn phải được giữ trong dải sắc nét [1.75rem, 2.5rem] trên Mobile
    expect(res.fontSizes.qSizeMobileRem).toBeGreaterThanOrEqual(1.75);
    expect(res.fontSizes.qSizeMobileRem).toBeLessThanOrEqual(2.5);
    // Desktop tôn trọng settings.fontSize (2.2rem)
    expect(res.fontSizes.qSizeDesktopRem).toBe(2.2);
    expect(res.cssVars['--game-q-size-desktop']).toBe('2.2rem');
    expect(res.cssVars['--game-q-size-mobile']).toBe(`${res.fontSizes.qSizeMobileRem}rem`);
  });

  it('bảo vệ cỡ chữ Hán ở đáp án khi bật Chế độ Đảo ngược (isReverse = true)', () => {
    const res = computeQuizLayoutDensity({
      questionText: 'Khách hàng',
      optionDisplayTexts: ['顾客', '老板', '朋友', '老师'],
      isReverse: true,
      isReverseListen: false,
      settings: { fontSize: 1.8, backFontSize: 1.1 }
    });

    expect(res.densityMode).toBe('compact_vocab');
    expect(res.metrics.anyOptionHasHanzi).toBe(true);
    expect(res.fontSizes.optSizeMobileRem).toBeGreaterThanOrEqual(1.05);
    expect(res.fontSizes.optSizeDesktopRem).toBeGreaterThanOrEqual(1.125);
  });

  it('nhận diện đúng vocab_extended cho từ vựng 2 nghĩa dài (29–55 ký tự)', () => {
    const res = computeQuizLayoutDensity({
      questionText: 'Responsibility',
      optionDisplayTexts: [
        'Trách nhiệm cá nhân, bổn phận xã hội',
        'Sự tự do cá nhân, quyền lựa chọn',
        'Kinh nghiệm thực tế, kỹ năng nghề',
        'Khả năng sáng tạo, tư duy độc lập'
      ],
      isSentenceQuestion: false
    });

    expect(res.densityMode).toBe('vocab_extended');
    expect(res.isSentenceLayout).toBe(false);
    expect(res.stageMaxWidthClass).toBe('max-w-4xl');
    expect(res.optionsGridClass).toBe('grid-cols-1 sm:grid-cols-2');
    expect(res.isLandscapeSingleCol).toBe(false);
  });

  it('nhận diện sentence_medium và bật isLandscapeSingleCol khi đáp án vượt 48 ký tự', () => {
    const res = computeQuizLayoutDensity({
      questionText: 'I usually drink a cup of coffee before starting my work.',
      optionDisplayTexts: [
        'Tôi thường uống một tách cà phê trước khi bắt đầu làm việc.',
        'Tôi luôn đi dạo công viên sau khi hoàn thành bài tập ở nhà.',
        'Anh ấy hiếm khi ăn sáng ở nhà vào những ngày cuối tuần.',
        'Chúng tôi đang chuẩn bị kế hoạch cho chuyến du lịch mùa hè.'
      ],
      isSentenceQuestion: true
    });

    expect(res.densityMode).toBe('sentence_medium');
    expect(res.isSentenceLayout).toBe(true);
    expect(res.isLongSentence).toBe(false);
    expect(res.optionsGridClass).toBe('grid-cols-1 sm:grid-cols-2');
    expect(res.isLandscapeSingleCol).toBe(true);
    expect(res.optionRowAlignClass).toBe('items-start');
  });

  it('chuyển lưới 1 cột trên Tablet dọc (lg:grid-cols-2) cho sentence_long 81–125 ký tự', () => {
    const res = computeQuizLayoutDensity({
      questionText:
        'Although the weather forecast predicted heavy rain throughout the weekend, our team still decided to continue the field trip.',
      optionDisplayTexts: [
        'Mặc dù dự báo thời tiết nói sẽ có mưa lớn suốt cuối tuần, nhóm chúng tôi vẫn quyết định tiếp tục chuyến đi thực tế.',
        'Bởi vì cơn bão lớn bất ngờ đổ bộ vào tối thứ Sáu, toàn bộ kế hoạch tham quan ngoài trời đã phải hủy bỏ khẩn cấp.',
        'Ngay khi mặt trời ló dạng sau cơn mưa rào buổi sáng, mọi người đều háo hức thu dọn hành lý để khởi hành sớm.',
        'Nếu thời tiết ngày mai thuận lợi và không có gió mạnh, chúng tôi sẽ tổ chức buổi dã ngoại tại công viên trung tâm.'
      ],
      isSentenceQuestion: true
    });

    expect(res.densityMode).toBe('sentence_long');
    expect(res.isLongSentence).toBe(true);
    expect(res.optionsGridClass).toBe('grid-cols-1 lg:grid-cols-2');
    expect(res.gridColumnsDesktop).toBe(2);
    expect(res.isLandscapeSingleCol).toBe(true);
    expect(res.questionTextAlignClass).toBe('text-left sm:text-center');
  });

  it('ép 1 cột xuyên suốt mọi thiết bị (grid-cols-1) cho câu siêu dài > 125 ký tự', () => {
    const ultraLongOpt =
      'Các nhà nghiên cứu môi trường quốc tế đã công bố báo cáo chuyên sâu khẳng định rằng việc chuyển đổi sang năng lượng tái tạo sẽ giảm mạnh khí thải trong hai thập kỷ tới.';

    const res = computeQuizLayoutDensity({
      questionText: 'Choose the most accurate translation of the academic statement below.',
      optionDisplayTexts: [ultraLongOpt, 'Đáp án ngắn B', 'Đáp án ngắn C', 'Đáp án ngắn D'],
      isSentenceQuestion: true
    });

    expect(res.densityMode).toBe('sentence_long');
    expect(res.optionsGridClass).toBe('grid-cols-1');
    expect(res.gridColumnsDesktop).toBe(1);
    expect(res.isLandscapeSingleCol).toBe(true);
  });

  it('khóa sàn đọc tối thiểu >= 13px (0.8125rem) ngay cả khi settings cực nhỏ', () => {
    const res = computeQuizLayoutDensity({
      questionText:
        'This is an intentionally very long sentence designed to verify that option readability never drops below the 13px floor on compact mobile screens.',
      optionDisplayTexts: [
        'Đây là một phương án rất dài dùng để kiểm chứng sàn cỡ chữ tối thiểu không bao giờ tụt dưới 13px trên điện thoại nhỏ.',
        'Phương án nhiễu số hai với độ dài tương đương nhằm giữ cân bằng hiển thị.',
        'Phương án nhiễu số ba với độ dài tương đương nhằm giữ cân bằng hiển thị.',
        'Phương án nhiễu số bốn với độ dài tương đương nhằm giữ cân bằng hiển thị.'
      ],
      isSentenceQuestion: true,
      settings: { fontSize: 0.4, backFontSize: 0.4 }
    });

    expect(res.fontSizes.optSizeMobileRem).toBeGreaterThanOrEqual(0.8125);
    expect(res.fontSizes.optSizeDesktopRem).toBeGreaterThanOrEqual(0.8125);
    expect(res.cssVars['--game-opt-size-mobile']).toMatch(/rem$/);
    expect(res.cssVars['--game-opt-size-desktop']).toMatch(/rem$/);
  });

  it('căn trên (items-start) khi isChecking=true và căn giữa câu hỏi khi gameMode=listen', () => {
    const checkingVocab = computeQuizLayoutDensity({
      questionText: 'Apple',
      optionDisplayTexts: ['Quả táo', 'Quả cam', 'Quả lê', 'Quả xoài'],
      isChecking: true
    });
    expect(checkingVocab.optionRowAlignClass).toBe('items-start');

    const listenLong = computeQuizLayoutDensity({
      questionText: 'A'.repeat(100),
      optionDisplayTexts: ['B'.repeat(90), 'C'.repeat(90)],
      isSentenceQuestion: true,
      gameMode: 'listen'
    });
    expect(listenLong.questionTextAlignClass).toBe('text-center');
  });
});

describe('quizUiHelpers — Tiện ích Pure JS, Unicode NFC & Cấu hình', () => {
  /** @type {any} */
  let originalLocalStorage;
  let injectedMockStorage = false;

  beforeEach(() => {
    originalLocalStorage = globalThis.localStorage;
    if (!originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: createMemoryStorage(),
        configurable: true,
        writable: true
      });
      injectedMockStorage = true;
    } else {
      originalLocalStorage.removeItem('fc_quiz_config');
    }
  });

  afterEach(() => {
    if (injectedMockStorage) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true
      });
      injectedMockStorage = false;
    } else if (globalThis.localStorage) {
      globalThis.localStorage.removeItem('fc_quiz_config');
    }
  });

  it('trả về bảng màu Tailwind tĩnh hợp lệ và fallback an toàn về blue', () => {
    const redTheme = getQuizThemeStyle('red');
    const fallbackTheme = getQuizThemeStyle('non_existent_color');

    expect(redTheme.btn).toContain('bg-red-600');
    expect(redTheme.focusRing).toContain('focus:ring-red-300');
    expect(fallbackTheme.btn).toContain('bg-blue-600');
  });

  it('chuẩn hóa khóa Sổ tay đồng nhất giữa Unicode NFD và NFC', () => {
    const nfc = 'Tiếng Việt'.normalize('NFC');
    const nfd = 'Tiếng Việt'.normalize('NFD');

    expect(normalizeNotebookKey(`  ${nfd}  `)).toBe(normalizeNotebookKey(nfc));
    expect(normalizeNotebookKey(null)).toBe('');
    expect(normalizeNotebookKey(undefined)).toBe('');
  });

  it('định dạng mượt bộ đếm ngược thập phân và kẹp số âm về 0.0s', () => {
    expect(formatResultCountdown(1.5)).toBe('1.5s');
    expect(formatResultCountdown(0.30000000000000004)).toBe('0.3s');
    expect(formatResultCountdown(-2)).toBe('0.0s');
    expect(formatResultCountdown(NaN)).toBe('0.0s');
  });

  it('kiểm tra hasWrongIndex tương thích cả Set, Array lẫn null/undefined', () => {
    expect(hasWrongIndex(new Set([1, 3]), 1)).toBe(true);
    expect(hasWrongIndex(new Set([1, 3]), 2)).toBe(false);
    expect(hasWrongIndex([0, 2], 2)).toBe(true);
    expect(hasWrongIndex([0, 2], 3)).toBe(false);
    expect(hasWrongIndex(null, 0)).toBe(false);
    expect(hasWrongIndex(undefined, 0)).toBe(false);
  });

  it('chuẩn hóa timeLimit theo danh sách VALID_TIME_LIMITS', () => {
    expect(VALID_TIME_LIMITS).toEqual([15, 30, 45, 60]);
    expect(sanitizeTimeLimit(45)).toBe(45);
    expect(sanitizeTimeLimit('60')).toBe(60);
    expect(sanitizeTimeLimit(999)).toBe(30);
    expect(sanitizeTimeLimit(null)).toBe(30);
  });

  it('định dạng nhãn Level chuẩn hóa cả chuỗi đơn lẫn Multi-Select Array Armor', () => {
    expect(formatLevelBadge('en_level_4')).toBe('LEVEL 4');
    expect(formatLevelBadge('zh_level_2')).toBe('LEVEL 2');
    expect(formatLevelBadge(['en_level_4', 'en_level_5', 'en_level_6'])).toBe('LEVEL 4 (+2)');
    expect(formatLevelBadge('')).toBe('');
    expect(formatLevelBadge([])).toBe('');
  });

  it('lưu và đọc lại cấu hình Quiz an toàn qua safeLocalStorageSet / safeJsonParse', () => {
    const sampleCfg = {
      sourceMode: 'card',
      hardMode: true,
      timeLimit: 45,
      askMode: 'def',
      grammarFocus: 'random'
    };
    saveQuizConfig(sampleCfg);
    const loaded = getSavedQuizConfig();

    expect(loaded).toMatchObject(sampleCfg);
  });
});