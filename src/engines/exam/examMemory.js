// ============================================================================
// FILE: src/engines/exam/examMemory.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Block 2.7a (Exam Memory & Sanitizer)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 28/12/2026 - 22:53 (GMT+7)
// NHIỆM VỤ: Quản lý bộ nhớ chống lặp (Hybrid RAM + Volatile Memory), trích xuất
//           khóa kiểm tra và kiểm duyệt cấu trúc dữ liệu AI cho Phòng thi
//           Khảo thí & 10 Mini-Games.
//           Nâng cấp Ver 1.1 (Diệt Trùng Giả False Duplicate trên FillBlank):
//           1. Gỡ bỏ tuyệt đối 2 nhánh regex `\bword\b` đối chiếu chéo giữa
//              Từ đơn và Câu văn trong `_isDuplicate` (nguyên nhân vứt oan
//              40%–70% câu hỏi AI vừa đúc thành công khi từ đơn như "play",
//              "for", "good", "time" xuất hiện tình cờ trong câu văn lịch sử).
//              Chỉ đối chiếu cùng hạng mục: Từ đơn <-> Từ đơn và Câu <-> Câu.
//           2. Nâng cấp `_syncMemory` & `_extractTermsToCheck` cho `fill_blank`:
//              lưu và kiểm tra theo chữ ký câu hoàn chỉnh (ghép `targetWord`
//              vào lỗ trống `[__________]`) chống lặp đúng câu văn đó, đồng
//              thời chỉ kiểm tra riêng `targetWord` khi là từ thực nghĩa (miễn
//              bộ từ chức năng phổ thông như `in/on/at/to/for/a/an/the...`).
//           3. Bảo toàn 100% hợp đồng Exports, đồng bộ RAM tại chỗ (`length=0`),
//              0 Radar R05/R06A/R06B, 0 lỗi `tsc` & sạch `Knip`.
// ============================================================================

import {
  calculateSimilarity,
  safeJsonParse,
  safeLocalStorageSet
} from '../../utils/helpers.js';
import { AiMemoryManager } from '../../utils/memoryManager.js';

// ============================================================================
// HẰNG SỐ & HÀM TIỆN ÍCH CHUẨN HÓA NỘI BỘ (NFC, CJK, STOP-WORDS)
// ============================================================================

const CJK_REGEX = /[\u4e00-\u9fff]/;
const VI_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const PUNCTUATION_STRIP_REGEX = /[.,?!;:'"“”‘’。，？！；：、（）()【】《》]/g;
const BLANK_TOKEN_REGEX = /\[_{2,}\]/g;

/**
 * Các từ chức năng ngữ pháp siêu phổ thông trong Tiếng Anh (giới từ, mạo từ,
 * trợ động từ, đại từ, liên từ cơ bản) có thể xuất hiện hợp lệ ở nhiều câu
 * FillBlank khác nhau về ngữ cảnh mà không bị coi là trùng lặp từ đơn.
 */
const COMMON_FUNCTION_WORDS = new Set([
  'a',
  'an',
  'the',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'by',
  'as',
  'up',
  'off',
  'out',
  'from',
  'with',
  'into',
  'over',
  'is',
  'am',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'do',
  'does',
  'did',
  'has',
  'have',
  'had',
  'can',
  'will',
  'may',
  'must',
  'not',
  'and',
  'but',
  'or',
  'so',
  'if',
  'it',
  'he',
  'she',
  'we',
  'they',
  'you',
  'i',
  'my',
  'his',
  'her',
  'our',
  'your',
  'their',
  'this',
  'that',
  'these',
  'those',
  'there',
  'here',
  'than',
  'then',
  'more',
  'most',
  'very',
  'much',
  'many',
  'some',
  'any'
]);

/**
 * Chuẩn hóa chuỗi Unicode NFC, loại bỏ dấu câu Latin/CJK và khoảng trắng thừa.
 * @param {any} raw
 * @returns {string}
 */
const normalizeMemoryText = (raw) => {
  if (typeof raw !== 'string') return '';
  let text = raw;
  try {
    text = text.normalize('NFC');
  } catch {
    // Giữ nguyên chuỗi nếu môi trường không hỗ trợ NFC
  }
  return text
    .toLowerCase()
    .replace(BLANK_TOKEN_REGEX, ' ')
    .replace(PUNCTUATION_STRIP_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Phân loại chuỗi đã chuẩn hóa là Câu/Đoạn văn (hỗ trợ cả Latin lẫn CJK).
 * @param {string} cleanText
 * @returns {boolean}
 */
const isSentenceLike = (cleanText) => {
  if (!cleanText) return false;
  return (
    cleanText.includes(' ') ||
    (CJK_REGEX.test(cleanText) && cleanText.length >= 6)
  );
};

/**
 * Tái tạo câu văn hoàn chỉnh cho dạng `fill_blank` bằng cách điền `targetWord`
 * trở lại vị trí lỗ trống `[__________]` để tạo chữ ký chống lặp chính xác.
 * @param {Record<string, any>} data
 * @returns {string}
 */
const buildFillBlankFullSentence = (data) => {
  const display =
    typeof data?.displaySentence === 'string' ? data.displaySentence.trim() : '';
  const target =
    typeof data?.targetWord === 'string' ? data.targetWord.trim() : '';

  if (!display) return target;
  if (!target) return display;

  BLANK_TOKEN_REGEX.lastIndex = 0;
  if (BLANK_TOKEN_REGEX.test(display)) {
    BLANK_TOKEN_REGEX.lastIndex = 0;
    return display.replace(BLANK_TOKEN_REGEX, target);
  }
  return display;
};

/**
 * Kiểm tra `targetWord` của `fill_blank` có nên đưa vào theo dõi từ đơn riêng hay không
 * (bỏ qua từ chức năng ngữ pháp quá phổ thông như `in`, `on`, `at`, `is`, `are`, `the`...).
 * @param {string} rawTarget
 * @returns {boolean}
 */
const isTrackableFillBlankWord = (rawTarget) => {
  const clean = normalizeMemoryText(rawTarget);
  if (!clean) return false;
  if (CJK_REGEX.test(clean)) return clean.length >= 2;
  if (COMMON_FUNCTION_WORDS.has(clean)) return false;
  return clean.length >= 4;
};

/**
 * Kiểm tra cờ đáp án đúng (hỗ trợ boolean và chuỗi 'true').
 * @param {any} opt
 * @returns {boolean}
 */
const isOptionMarkedCorrect = (opt) => {
  if (!opt || typeof opt !== 'object') return false;
  return (
    opt.isCorrect === true ||
    String(opt.isCorrect || '').trim().toLowerCase() === 'true'
  );
};

/**
 * Ghi 1 mục đã chuẩn hóa vào cả Hybrid Memory (`AiMemoryManager`) và Volatile RAM.
 * @param {any} selfRef
 * @param {string} cleanEntry
 */
const persistNormalizedMemoryEntry = (selfRef, cleanEntry) => {
  if (!cleanEntry) return;

  // 1. Lưu vào Hybrid Memory Buffer (RAM) qua ES Module chuẩn (0x R06B, 0x R05)
  if (AiMemoryManager && typeof AiMemoryManager.add === 'function') {
    AiMemoryManager.add(cleanEntry);
  } else {
    const rawSaved =
      typeof safeJsonParse === 'function'
        ? safeJsonParse('fc_ai_memory', [])
        : [];
    /** @type {string[]} */
    const currentMemory = Array.isArray(rawSaved) ? [...rawSaved] : [];
    if (!currentMemory.includes(cleanEntry)) {
      currentMemory.push(cleanEntry);
      while (currentMemory.length > 400) {
        currentMemory.shift();
      }
      if (typeof safeLocalStorageSet === 'function') {
        safeLocalStorageSet('fc_ai_memory', currentMemory);
      }
    }
  }

  // 2. Lưu ngay lập tức vào Volatile Memory để chống lặp song song (đồng bộ cả this & ExamMemory)
  if (!Array.isArray(selfRef._volatileMemory)) {
    selfRef._volatileMemory = [];
  }
  if (!selfRef._volatileMemory.includes(cleanEntry)) {
    selfRef._volatileMemory.push(cleanEntry);
    if (selfRef._volatileMemory.length > 50) {
      selfRef._volatileMemory.shift();
    }
  }

  if (selfRef !== ExamMemory) {
    if (!Array.isArray(ExamMemory._volatileMemory)) {
      ExamMemory._volatileMemory = [];
    }
    if (ExamMemory._volatileMemory !== selfRef._volatileMemory) {
      if (!ExamMemory._volatileMemory.includes(cleanEntry)) {
        ExamMemory._volatileMemory.push(cleanEntry);
        if (ExamMemory._volatileMemory.length > 50) {
          ExamMemory._volatileMemory.shift();
        }
      }
    }
  }
};

// ============================================================================
// ĐỘNG CƠ BỘ NHỚ & KIỂM DUYỆT KHẢO THÍ (EXAM MEMORY)
// ============================================================================

export const ExamMemory = {
  // Bộ nhớ tạm để khóa các cuộc gọi AI trùng lặp cho cùng 1 Tổ kén (Passage Group)
  /** @type {Record<string, any>} */
  _passageLocks: {},

  // Bộ nhớ RAM siêu tốc: Đồng bộ hóa ngay lập tức các từ vừa được AI sinh ra trong cùng 1 Batch/Sliding Window
  /** @type {string[]} */
  _volatileMemory: [],

  /**
   * Công tắc dọn dẹp RAM cho Tầng 6 (Khi chuyển Phase hoặc kết thúc bài thi).
   * Làm rỗng mảng tại chỗ (length = 0) để giữ nguyên đồng bộ tham chiếu với ExamEngine.
   */
  clearVolatileMemory: function () {
    if (Array.isArray(this._volatileMemory)) {
      this._volatileMemory.length = 0;
    } else {
      this._volatileMemory = [];
    }

    if (Array.isArray(ExamMemory._volatileMemory)) {
      ExamMemory._volatileMemory.length = 0;
    } else {
      ExamMemory._volatileMemory = [];
    }

    console.log('[ExamEngine] Volatile memory cleared for new phase.');
  },

  // ============================================================================
  // [INTERNAL UTILS] CÁC HÀM TIỆN ÍCH NỘI BỘ (LƯU TRỮ VÀ LỌC)
  // ============================================================================

  /**
   * Đồng bộ từ/câu vừa sinh vào Hybrid Memory Buffer (RAM) & Volatile Memory.
   * @param {Record<string, any> | null | undefined} content
   * @param {string} [type]
   */
  _syncMemory: function (content, type) {
    if (!content || typeof content !== 'object') return;

    const safeType = String(type || '').toLowerCase();

    // [Ver 1.1] Với fill_blank: lưu chữ ký câu hoàn chỉnh để chống lặp đúng câu văn đó,
    // và chỉ lưu thêm targetWord nếu là từ thực nghĩa (tránh đẩy "in/on/at/for" làm nhiễu).
    if (safeType.includes('fill_blank') || safeType.includes('fillblank')) {
      const fullSentence = normalizeMemoryText(buildFillBlankFullSentence(content));
      if (fullSentence) {
        persistNormalizedMemoryEntry(this, fullSentence);
      }
      if (
        typeof content.targetWord === 'string' &&
        isTrackableFillBlankWord(content.targetWord)
      ) {
        const cleanWord = normalizeMemoryText(content.targetWord);
        if (cleanWord && cleanWord !== fullSentence) {
          persistNormalizedMemoryEntry(this, cleanWord);
        }
      }
      return;
    }

    let termToSave = '';
    if (safeType.includes('spot_mistake')) {
      termToSave = String(content.wrongSentence || '');
    } else if (safeType.includes('multiple_choice') && content.term) {
      termToSave = String(content.term).replace(BLANK_TOKEN_REGEX, '');
    } else if (safeType.includes('odd_one_out') && Array.isArray(content.words)) {
      termToSave = content.words.map((w) => String(w || '').trim()).join(' ');
    } else if (safeType.includes('listening')) {
      termToSave = String(content.audioScript || '');
    } else if (safeType.includes('reading')) {
      termToSave = String(content.passage || '');
    } else {
      termToSave = String(content.term || '');
    }

    const cleanTerm = normalizeMemoryText(termToSave);
    if (!cleanTerm) return;

    persistNormalizedMemoryEntry(this, cleanTerm);
  },

  /**
   * Trích xuất danh sách khóa cần kiểm tra trùng lặp từ dữ liệu câu hỏi.
   * @param {Record<string, any> | null | undefined} data
   * @param {string} [type]
   * @returns {string[]}
   */
  _extractTermsToCheck: function (data, type) {
    /** @type {string[]} */
    const terms = [];
    if (!data || typeof data !== 'object') return terms;

    const safeType = String(type || '').toLowerCase();

    if (safeType.includes('spot_mistake')) {
      if (typeof data.wrongSentence === 'string') terms.push(data.wrongSentence);
    } else if (safeType.includes('fill_blank') || safeType.includes('fillblank')) {
      // [Ver 1.1] Dùng câu hoàn chỉnh làm khóa chính chống lặp câu;
      // chỉ kiểm tra thêm targetWord nếu là từ thực nghĩa (không kiểm tra từ chức năng ngắn).
      const fullSentence = buildFillBlankFullSentence(data);
      if (fullSentence) {
        terms.push(fullSentence);
      }
      if (
        typeof data.targetWord === 'string' &&
        isTrackableFillBlankWord(data.targetWord)
      ) {
        if (
          !fullSentence ||
          normalizeMemoryText(data.targetWord) !== normalizeMemoryText(fullSentence)
        ) {
          terms.push(data.targetWord);
        }
      }
    } else if (safeType.includes('multiple_choice') && typeof data.term === 'string') {
      terms.push(data.term.replace(BLANK_TOKEN_REGEX, ''));
    } else if (safeType.includes('odd_one_out') && Array.isArray(data.words)) {
      data.words.forEach((w) => {
        if (typeof w === 'string' && w.trim()) terms.push(w);
      });
    } else if (safeType.includes('pronunciation') && Array.isArray(data.options)) {
      // [NO-MARKING] Giữ nguyên văn bản thô từ các phương án
      data.options.forEach((o) => {
        if (o && typeof o.text === 'string' && o.text.trim()) {
          terms.push(o.text);
        }
      });
    } else if (safeType.includes('listening') && typeof data.audioScript === 'string') {
      terms.push(data.audioScript);
    } else if (safeType.includes('reading') && typeof data.passage === 'string') {
      terms.push(data.passage);
    } else if (typeof data.term === 'string') {
      terms.push(data.term);
    }

    return terms;
  },

  /**
   * Kiểm tra trùng lặp thông minh (hỗ trợ cả Latin & CJK, chuẩn Unicode NFC).
   * [Ver 1.1] Chỉ so khớp cùng hạng mục (Từ đơn <-> Từ đơn và Câu <-> Câu),
   * tuyệt đối không chạy regex `\bword\b` chéo từ đơn vào câu văn gây vứt oan đạn AI.
   * @param {string[]} termsToCheck
   * @param {string[]} [history]
   * @returns {boolean}
   */
  _isDuplicate: function (termsToCheck, history) {
    if (!Array.isArray(termsToCheck) || termsToCheck.length === 0) return false;

    const localVolatile = Array.isArray(this._volatileMemory)
      ? this._volatileMemory
      : [];
    const sharedVolatile =
      Array.isArray(ExamMemory._volatileMemory) &&
      ExamMemory._volatileMemory !== localVolatile
        ? ExamMemory._volatileMemory
        : [];
    const safeHistory = Array.isArray(history) ? history : [];

    // Cắt giảm tầm nhìn xuống 40 mục gần nhất để tối ưu hiệu năng
    const combinedHistory = [
      ...safeHistory,
      ...localVolatile,
      ...sharedVolatile
    ].slice(-40);
    if (combinedHistory.length === 0) return false;

    for (let i = 0; i < termsToCheck.length; i += 1) {
      const cleanCheck = normalizeMemoryText(termsToCheck[i]);
      if (!cleanCheck) continue;

      const isCheckSentence = isSentenceLike(cleanCheck);

      const hasMatch = combinedHistory.some((histItem) => {
        const cleanHist = normalizeMemoryText(histItem);
        if (!cleanHist) return false;
        const isHistSentence = isSentenceLike(cleanHist);

        if (cleanHist === cleanCheck) return true;

        // Nhánh 1: Từ đơn <-> Từ đơn (Fuzzy Match 85% + chứa chuỗi dài > 5 ký tự)
        if (!isCheckSentence && !isHistSentence) {
          if (cleanCheck.length > 4 && typeof calculateSimilarity === 'function') {
            const simScore = calculateSimilarity(cleanCheck, cleanHist);
            if (simScore >= 0.85) {
              console.log(
                '[ExamEngine] Lưới lọc 85% phát hiện trùng lặp từ vựng:',
                cleanCheck
              );
              return true;
            }
          }
          if (cleanHist.length > 5 && cleanCheck.length > 5) {
            return (
              cleanHist.includes(cleanCheck) || cleanCheck.includes(cleanHist)
            );
          }
          return false;
        }

        // Nhánh 2: Câu văn <-> Câu văn (Tắt Fuzzy Match tránh nặng CPU trên đoạn văn)
        if (
          isCheckSentence &&
          isHistSentence &&
          cleanHist.length > 20 &&
          cleanCheck.length > 20
        ) {
          return (
            cleanHist.includes(cleanCheck) || cleanCheck.includes(cleanHist)
          );
        }

        // [Ver 1.1] Không bao giờ báo trùng giả chéo giữa 1 từ đơn và 1 câu văn dài
        return false;
      });

      if (hasMatch) return true;
    }

    return false;
  },

  /**
   * Lưới lọc thép kiểm duyệt cấu trúc & ngôn ngữ cho câu hỏi AI sinh ra.
   * @param {Record<string, any> | null | undefined} parsedData
   * @param {string} [expectedType]
   * @param {string} [track]
   * @param {any} [_level]
   * @returns {boolean}
   */
  _sanitizeAiItem: function (parsedData, expectedType, track, _level) {
    if (!parsedData || typeof parsedData !== 'object') return false;

    const safeType = String(expectedType || '').toLowerCase();
    const safeTrack = String(track || '').toLowerCase().trim();

    // 0. Phân nhánh riêng cho Tổ kén Đọc Hiểu (Reading Cocoon: { passage, questions })
    const isReadingCocoon =
      safeType.includes('reading') &&
      typeof parsedData.passage === 'string' &&
      Array.isArray(parsedData.questions);

    if (isReadingCocoon) {
      if (!parsedData.passage.trim() || parsedData.questions.length === 0) {
        console.warn('[Sanitizer] Blocked: Reading cocoon is empty.');
        return false;
      }
      const hasValidChild = parsedData.questions.some(
        (q) =>
          q &&
          typeof q === 'object' &&
          String(q.questionText || '').trim().length > 0 &&
          String(q.correctAnswer || '').trim().length > 0
      );
      if (!hasValidChild) {
        console.warn(
          '[Sanitizer] Blocked: Reading cocoon has no valid child questions.'
        );
        return false;
      }
      return true;
    }

    // Gom nhóm các dạng bài sử dụng Options
    const isOptionsType =
      safeType.includes('multiple_choice') ||
      safeType.includes('match') ||
      safeType.includes('listening') ||
      safeType.includes('image_quiz') ||
      safeType.includes('pronunciation') ||
      safeType.includes('reading') ||
      safeType === 'quiz';

    // 1. Lọc Tiếng Việt lọt vào câu gốc của đề Tiếng Anh (bảo vệ không chặn nhầm chữ Hán)
    if (safeTrack !== 'hsk') {
      const hasViLeak = (val) => {
        const text = String(val || '');
        if (!text || CJK_REGEX.test(text)) return false;
        return VI_DIACRITIC_REGEX.test(text);
      };

      if (safeType.includes('spot_mistake') && hasViLeak(parsedData.wrongSentence)) {
        return false;
      }
      if (safeType.includes('fill_blank') && hasViLeak(parsedData.displaySentence)) {
        return false;
      }
      if (
        safeType.includes('odd_one_out') &&
        Array.isArray(parsedData.words) &&
        parsedData.words.some((w) => hasViLeak(w))
      ) {
        return false;
      }
      if (
        (safeType.includes('multiple_choice') || safeType.includes('match')) &&
        hasViLeak(parsedData.term)
      ) {
        return false;
      }
    }

    // 2. Lưới lọc thép Cấu trúc (Structural Integrity)
    if (isOptionsType && !safeType.includes('match')) {
      if (!Array.isArray(parsedData.options) || parsedData.options.length < 3) {
        console.warn(
          '[Sanitizer] Blocked: Options array is missing or too short.'
        );
        return false;
      }

      const validOptions = parsedData.options.filter(
        (opt) => opt && typeof opt === 'object' && String(opt.text || '').trim().length > 0
      );
      if (validOptions.length < 3) {
        console.warn(
          '[Sanitizer] Blocked: Options array contains empty option texts.'
        );
        return false;
      }

      // Yêu cầu có DUY NHẤT 1 đáp án đúng (chặn cả 0 đáp án đúng lẫn >= 2 đáp án đúng)
      const correctCount = validOptions.filter((opt) =>
        isOptionMarkedCorrect(opt)
      ).length;
      if (correctCount !== 1) {
        console.warn(
          '[Sanitizer] Blocked: Expected exactly 1 correct option, got:',
          correctCount
        );
        return false;
      }
    }

    return true; // Dữ liệu sạch
  }
};

export const clearVolatileMemory = ExamMemory.clearVolatileMemory.bind(ExamMemory);
export const _syncMemory = ExamMemory._syncMemory.bind(ExamMemory);
export const _extractTermsToCheck = ExamMemory._extractTermsToCheck.bind(ExamMemory);
export const _isDuplicate = ExamMemory._isDuplicate.bind(ExamMemory);
export const _sanitizeAiItem = ExamMemory._sanitizeAiItem.bind(ExamMemory);

export default ExamMemory;