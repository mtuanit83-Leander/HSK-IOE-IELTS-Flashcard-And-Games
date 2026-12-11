// ============================================================================
// FILE 27a/114: src/engines/exam/examChoiceShuffler.js
// NGUỒN GỐC: Tầng 3 - Sóng 4B-1 (Giải phẫu src/engines/exam/index.js Ver 1.4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 05:51 (GMT+7)
// NHIỆM VỤ: Mô-đun lá Pure JS chuyên trách chuẩn hóa chuỗi so sánh, trộn sạch
//           thiên lệch vị trí nguồn (Fisher-Yates — Phương án A) theo loại câu
//           hỏi (miễn trừ tuyệt đối TFNG & đáp án khóa vị trí cuối từ
//           aiRuntimeUtils.js), chọn tối đa 4 phương án bảo toàn đáp án đúng
//           và khớp đáp án 3 tầng cho câu hỏi con Đọc Hiểu.
// ============================================================================

import { shuffleArray } from '../../utils/helpers.js';
import { hasPositionLockedOption } from '../../utils/aiRuntimeUtils.js';

// ============================================================================
// 1. TIỆN ÍCH XỬ LÝ LỖI & CHUẨN HÓA CHUỖI SO SÁNH (PURE JS)
// ============================================================================

/**
 * Trích xuất thông điệp lỗi an toàn từ giá trị kiểu `unknown` (tránh lỗi ts(18046)).
 * @param {unknown} err
 * @returns {string}
 */
export const getErrorMessage = (err) => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || String(err);
  if (typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return String(err);
};

/**
 * Chuẩn hóa chuỗi Unicode NFC, hạ chữ thường và gộp khoảng trắng để so khớp ổn định.
 * @param {any} val
 * @returns {string}
 */
export const normalizeCompare = (val) =>
  String(val || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Bóc nhãn chữ cái đầu phương án (`A.`, `B)`, `Option C:`...) phục vụ so khớp đáp án Đọc Hiểu.
 * @param {any} val
 * @returns {string}
 */
const stripOptionLabelPrefix = (val) =>
  normalizeCompare(val)
    .replace(/^(?:option\s+)?[a-d][.):\-]\s*/i, '')
    .trim();

/**
 * Escape ký tự đặc biệt trước khi dựng biểu thức chính quy động.
 * @param {any} str
 * @returns {string}
 */
export const escapeRegExp = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ============================================================================
// 2. BỘ TRỘN SẠCH THIÊN LỆCH NGUỒN (FISHER-YATES — MIỄN TRỪ TFNG & KHÓA VỊ TRÍ)
// ============================================================================

/**
 * Nhận diện tập phương án True / False / Not Given để miễn trừ tuyệt đối khỏi việc xáo trộn vị trí.
 * @param {any[]} options
 * @returns {boolean}
 */
const isTfngOptionSet = (options) => {
  if (!Array.isArray(options) || options.length < 2 || options.length > 3) return false;
  const labels = options.map((o) =>
    normalizeCompare(o && typeof o === 'object' ? o.text ?? o.label : o)
  );
  const allowed = new Set(['true', 'false', 'not given', 't', 'f', 'ng', 'notgiven']);
  return labels.length >= 2 && labels.every((lbl) => allowed.has(lbl));
};

/**
 * Xáo trộn sạch mảng phương án (`options` / `words`) theo loại câu hỏi để triệt tiêu 100%
 * thiên lệch vị trí nguồn từ AI, Offline Pool hoặc dữ liệu cứu hộ tĩnh.
 * Miễn trừ tuyệt đối `TFNG` & phương án phụ thuộc vị trí cuối ("All of the above"...).
 * Hỗ trợ đồng bộ `correctIndex` cho cả mảng object `{ text, isCorrect }` lẫn mảng chuỗi thuần.
 * @param {any} data
 * @param {any} rawType
 * @param {{ isTfng?: boolean }} [opts={}]
 * @returns {any}
 */
export const shuffleChoicesByQuestionType = (data, rawType, { isTfng = false } = {}) => {
  if (!data || typeof data !== 'object') return data;

  const tType = String(rawType || '')
    .toLowerCase()
    .trim();
  if (isTfng || tType.includes('tfng')) return data;

  // Nhánh OddOneOut: xáo trộn mảng `words`
  if (
    (tType.includes('odd_one_out') || tType.includes('oddoneout')) &&
    Array.isArray(data.words) &&
    data.words.length > 1 &&
    !hasPositionLockedOption(data.words)
  ) {
    data.words = shuffleArray(data.words);
    if (typeof data.correctIndex === 'number' && data.oddWord) {
      const oddKey = normalizeCompare(data.oddWord);
      const nextOddIdx = data.words.findIndex(
        (/** @type {any} */ w) => normalizeCompare(w) === oddKey
      );
      if (nextOddIdx >= 0) data.correctIndex = nextOddIdx;
    }
    return data;
  }

  // Nhánh các câu có mảng `options` (Pronunciation, Listening, MCQ, ImageQuiz...)
  const isOptionsQuestion =
    tType.includes('pronunciation') ||
    tType.includes('listening') ||
    tType.includes('multiple_choice') ||
    tType.includes('quiz') ||
    tType.includes('image_quiz') ||
    tType.includes('imagequiz') ||
    tType === 'ioe_match';

  if (
    isOptionsQuestion &&
    Array.isArray(data.options) &&
    data.options.length > 1 &&
    !isTfngOptionSet(data.options) &&
    !hasPositionLockedOption(data.options)
  ) {
    const hasValidCorrectIdx =
      typeof data.correctIndex === 'number' &&
      data.correctIndex >= 0 &&
      data.correctIndex < data.options.length;
    const origCorrectOption = hasValidCorrectIdx ? data.options[data.correctIndex] : undefined;

    data.options = shuffleArray(data.options);

    if (typeof data.correctIndex === 'number') {
      const nextCorrectIdx = data.options.findIndex(
        (/** @type {any} */ o) =>
          o &&
          typeof o === 'object' &&
          (o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true')
      );

      if (nextCorrectIdx >= 0) {
        data.correctIndex = nextCorrectIdx;
      } else if (hasValidCorrectIdx && typeof origCorrectOption === 'string') {
        const exactIdx = data.options.findIndex(
          (/** @type {any} */ o) => o === origCorrectOption
        );
        if (exactIdx >= 0) {
          data.correctIndex = exactIdx;
        } else {
          const origKey = normalizeCompare(origCorrectOption);
          const normIdx = data.options.findIndex(
            (/** @type {any} */ o) => normalizeCompare(o) === origKey
          );
          if (normIdx >= 0) data.correctIndex = normIdx;
        }
      }
    }
  }

  return data;
};

// ============================================================================
// 3. KHỚP ĐÁP ÁN ĐỌC HIỂU 3 TẦNG & CHỌN TỐI ĐA 4 PHƯƠNG ÁN AN TOÀN
// ============================================================================

/**
 * Thuật toán khớp đáp án 3 tầng cho câu hỏi con MCQ trong Tổ kén Đọc Hiểu:
 * Tầng 1: Khớp chính xác (nguyên bản / sau bóc nhãn A./B./C./D.)
 * Tầng 2: Khớp nhãn chữ cái đơn (`A`, `B`, `C`, `D` hoặc `Option A`)
 * Tầng 3: Khớp bao hàm có điều kiện (>= 3 ký tự, ưu tiên gần chiều dài nhất)
 * @param {any} rawOptions
 * @param {any} rawCorrectAnswer
 * @returns {number}
 */
export const resolvePassageMcqCorrectIndex = (rawOptions, rawCorrectAnswer) => {
  const options = Array.isArray(rawOptions) ? rawOptions.map((o) => String(o || '').trim()) : [];
  if (options.length === 0) return -1;

  const ansRaw = String(rawCorrectAnswer || '').trim();
  if (!ansRaw) return 0;

  const ansNorm = normalizeCompare(ansRaw);
  const ansStripped = stripOptionLabelPrefix(ansRaw);

  // Tầng 1: Khớp chính xác (nguyên bản hoặc sau khi bóc nhãn A./B./C./D.)
  for (let i = 0; i < options.length; i++) {
    const optNorm = normalizeCompare(options[i]);
    const optStripped = stripOptionLabelPrefix(options[i]);
    if (
      optNorm === ansNorm ||
      (ansStripped && optStripped === ansStripped) ||
      (ansStripped && optNorm === ansStripped)
    ) {
      return i;
    }
  }

  // Tầng 2: Khớp nhãn chữ cái đơn (A / B / C / D hoặc Option A)
  const labelMatch = ansRaw.match(/^(?:option\s+)?([A-D])(?:[.):\-\s]|$)/i);
  if (labelMatch) {
    const letter = labelMatch[1].toUpperCase();
    const letterIdx = letter.charCodeAt(0) - 65;
    const explicitLabelIdx = options.findIndex((o) =>
      new RegExp(`^${letter}[.):\\-]\\s*`, 'i').test(o)
    );
    if (explicitLabelIdx !== -1) return explicitLabelIdx;
    if (letterIdx >= 0 && letterIdx < options.length) return letterIdx;
  }

  // Tầng 3: Khớp bao hàm có điều kiện (chỉ khi chuỗi >= 3 ký tự, chọn option gần chiều dài nhất)
  if (ansStripped.length >= 3) {
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let i = 0; i < options.length; i++) {
      const optStripped = stripOptionLabelPrefix(options[i]);
      if (optStripped.length < 3) continue;
      if (optStripped.includes(ansStripped) || ansStripped.includes(optStripped)) {
        const delta = Math.abs(optStripped.length - ansStripped.length);
        if (delta < bestDelta) {
          bestDelta = delta;
          bestIdx = i;
        }
      }
    }
    if (bestIdx !== -1) return bestIdx;
  }

  return 0;
};

/**
 * Chọn tối đa 4 phương án (không bao giờ cắt mất đáp án đúng) & LUÔN xáo trộn Fisher-Yates
 * để triệt tiêu 100% thiên lệch vị trí nguồn (miễn trừ TFNG & phương án khóa vị trí cuối).
 * @param {any[]} normalizedOptions
 * @param {number} correctIdx
 * @returns {any[]}
 */
export const selectUpToFourPreservingCorrect = (normalizedOptions, correctIdx) => {
  if (!Array.isArray(normalizedOptions) || normalizedOptions.length === 0) return [];

  if (correctIdx < 0 || correctIdx >= normalizedOptions.length) {
    const sliced = normalizedOptions.slice(0, 4);
    if (isTfngOptionSet(sliced) || hasPositionLockedOption(sliced)) {
      return sliced;
    }
    return shuffleArray(sliced);
  }

  if (normalizedOptions.length <= 4) {
    const mapped = normalizedOptions.map((o, idx) => ({
      ...o,
      isCorrect: idx === correctIdx
    }));
    if (isTfngOptionSet(mapped) || hasPositionLockedOption(mapped)) {
      return mapped;
    }
    return shuffleArray(mapped);
  }

  // Chọn 4 phương án gồm đáp án đúng + tối đa 3 đáp án nhiễu (giữ chỉ số gốc phòng trường hợp khóa vị trí)
  const pickedEntries = normalizedOptions
    .map((o, idx) => ({
      origIdx: idx,
      opt: { ...o, isCorrect: idx === correctIdx }
    }))
    .filter((entry) => entry.origIdx === correctIdx);

  for (let i = 0; i < normalizedOptions.length && pickedEntries.length < 4; i++) {
    if (i === correctIdx) continue;
    pickedEntries.push({
      origIdx: i,
      opt: { ...normalizedOptions[i], isCorrect: false }
    });
  }

  pickedEntries.sort((a, b) => a.origIdx - b.origIdx);
  const selected = pickedEntries.map((entry) => entry.opt);

  if (isTfngOptionSet(selected) || hasPositionLockedOption(selected)) {
    return selected;
  }
  return shuffleArray(selected);
};