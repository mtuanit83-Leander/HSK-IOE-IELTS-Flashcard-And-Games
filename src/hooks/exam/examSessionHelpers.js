// ============================================================================
// FILE 81a/120: src/hooks/exam/examSessionHelpers.js
// NGUỒN GỐC: Tầng 4 - Sóng 4B-3 (Tách từ src/hooks/useExamLogic.js Ver 1.1)
// PHIÊN BẢN: Ver 1.1
// NGÀY GIỜ NÂNG CẤP: 12/12/2026 - 23:05 (GMT+7)
// NHIỆM VỤ: Mô-đun tiện ích & nghiệp vụ thuần/bất đồng bộ cho Bộ Tổng Tham Mưu
//           Phòng thi Khảo thí (`useExamLogic.js`):
//           1. Đọc/xóa khóa phiên thi, cấu hình thời gian & quét API Key đủ
//              4 tầng (bổ sung `STORAGE_KEYS.API_KEY` = `fc_gemini_api_key`).
//           2. Tẩy não AI đồng bộ (`fc_ai_memory_en/zh`, `AiMemoryManager`,
//              `ExamEngine.clearVolatileMemory`) và đánh thức AudioContext.
//           3. Thuật toán `applyExamOptionAntiStreak` chuẩn Phương án A
//              (cửa sổ trượt W=8, phạt mềm α=0.28, cấm X-X-X, miễn TFNG &
//              đáp án khóa vị trí cuối qua `hasPositionLockedOption` Tầng 2).
//           4. Hợp nhất vòng đua nạp khởi động `runPreloadRaceWithCountdown`
//              cho cả `startExam` & `resumeExam` (chống rò rỉ interval).
//           5. "Hút mỡ State" (`trimQuestionContentForHistory`) & xuất Excel
//              7 cột chuẩn (`exportExamAnswersToExcel`, giữ nguyên schema
//              `{ selectedWord, correction }` cho `spot_mistake`).
//           Nâng cấp Ver 1.1:
//           - Định nghĩa tường minh `@typedef ExamSessionState` (11 thuộc tính)
//             và gắn `@returns {ExamSessionState}` cho `createInitialExamState()`
//             để TypeScript (`checkJs`) giữ nguyên thuộc tính `sessionId` và
//             toàn bộ schema phiên thi sau phép Object Spread `...prev`, diệt
//             sạch 5/5 lỗi `ts(2339)` tại `src/hooks/useExamLogic.js`.
// ============================================================================

import * as XLSX from 'xlsx';
import { STORAGE_KEYS } from '@/config/constants';
import { Utils } from '@/utils/helpers';
import { AiMemoryManager } from '@/utils/memoryManager';
import { hasPositionLockedOption } from '@/utils/aiRuntimeUtils';
import { ExamEngine } from '@/engines/exam';

/**
 * Cấu trúc trạng thái chuẩn của một phiên thi Khảo thí (Mock Test)
 * @typedef {{
 *   status: string,
 *   sessionId: string | null,
 *   profile: Record<string, any> | null,
 *   blueprint: any[],
 *   currentIndex: number,
 *   answers: any[],
 *   timeRemaining: number,
 *   score: number,
 *   isTransitioning: boolean,
 *   preloadCountdown: number,
 *   phaseIntermission?: {
 *     isActive?: boolean,
 *     nextPhaseName?: string,
 *     countdown?: number
 *   } | null
 * }} ExamSessionState
 */

export const ACTIVE_EXAM_KEY =
  STORAGE_KEYS?.ACTIVE_EXAM || 'fc_active_exam_session';

const ANTI_STREAK_WINDOW = 8;
const ANTI_STREAK_SOFT_PENALTY = 0.28;

/**
 * Lấy thư viện XLSX an toàn (hỗ trợ cả ES Module lẫn Global Window)
 * @returns {any}
 */
const getXlsxLibrary = () => {
  if (XLSX && XLSX.utils) return XLSX;
  if (typeof window !== 'undefined') {
    const win = /** @type {any} */ (window);
    if (win.XLSX) return win.XLSX;
  }
  return null;
};

/**
 * Trình phát Toast toàn cục an toàn
 * @param {string} msg
 * @param {string} [type='info']
 */
export const notifyExamToast = (msg, type = 'info') => {
  if (typeof window !== 'undefined') {
    const win = /** @type {any} */ (window);
    if (typeof win.globalShowToast === 'function') {
      win.globalShowToast(msg, type);
    }
  }
};

/**
 * Đọc chuỗi khóa từ localStorage an toàn (hỗ trợ cả raw string lẫn JSON stringified)
 * @param {string} key
 * @returns {string}
 */
export const readSafeStringStorage = (key) => {
  if (typeof localStorage === 'undefined' || !key) return '';
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[')
    ) {
      try {
        const parsed = JSON.parse(trimmed);
        return typeof parsed === 'string' ? parsed.trim() : '';
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  } catch {
    return '';
  }
};

/**
 * Chuẩn hóa sessionId (tương thích cả chuỗi thô lẫn chuỗi JSON có dấu ngoặc kép)
 * @param {any} rawId
 * @returns {string}
 */
export const normalizeSessionId = (rawId) => {
  if (rawId === undefined || rawId === null) return '';
  const trimmed = String(rawId).trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
    } catch {
      return trimmed.replace(/^"+|"+$/g, '').trim();
    }
  }
  return trimmed;
};

/**
 * Quét API Key đủ 4 tầng chuẩn hệ thống:
 * 1. preferredKey (State)
 * 2. STORAGE_KEYS.API_KEY (`fc_gemini_api_key`) -> `fc_apikey` (legacy)
 * 3. `fc_paid_apikey`
 * 4. `fc_apikey_pool`
 * @param {string} [preferredKey='']
 * @returns {string}
 */
export const resolveExamApiKey = (preferredKey = '') => {
  if (typeof preferredKey === 'string' && preferredKey.trim()) {
    return preferredKey.trim();
  }

  const primaryStorageKey = STORAGE_KEYS?.API_KEY || 'fc_gemini_api_key';
  const primaryKey = readSafeStringStorage(primaryStorageKey);
  if (primaryKey) return primaryKey;

  if (primaryStorageKey !== 'fc_apikey') {
    const legacyKey = readSafeStringStorage('fc_apikey');
    if (legacyKey) return legacyKey;
  }

  const paidKey = readSafeStringStorage('fc_paid_apikey');
  if (paidKey) return paidKey;

  const pool = Utils ? Utils.safeJsonParse('fc_apikey_pool', []) : [];
  if (Array.isArray(pool)) {
    for (let i = 0; i < pool.length; i++) {
      const item = pool[i];
      if (typeof item === 'string' && item.trim()) return item.trim();
      if (
        item &&
        typeof item === 'object' &&
        typeof item.key === 'string' &&
        item.key.trim()
      ) {
        return item.key.trim();
      }
    }
  }

  return '';
};

/**
 * Xóa an toàn khóa phiên thi đang hoạt động khỏi localStorage
 */
export const clearActiveExamSessionKey = () => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(ACTIVE_EXAM_KEY);
  } catch (e) {
    console.warn('[examSessionHelpers] Failed to remove active exam key:', e);
  }
};

/**
 * Tẩy não đồng bộ bộ nhớ AI trên cả RAM (hủy debounce 3s), localStorage và ExamEngine
 */
export const clearExamAiMemory = () => {
  if (Utils && typeof Utils.safeLocalStorageSet === 'function') {
    Utils.safeLocalStorageSet('fc_ai_memory_en', []);
    Utils.safeLocalStorageSet('fc_ai_memory_zh', []);
  }
  if (AiMemoryManager && typeof AiMemoryManager.clear === 'function') {
    AiMemoryManager.clear();
  } else if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem('fc_ai_memory');
    } catch {
      // Bỏ qua an toàn
    }
  }
  if (ExamEngine && typeof ExamEngine.clearVolatileMemory === 'function') {
    ExamEngine.clearVolatileMemory();
  }
};

/**
 * Đọc thời gian nạp khởi động an toàn từ `fc_ai_config`
 * @returns {number}
 */
export const getConfiguredLoadingSeconds = () => {
  const cfg = Utils ? Utils.safeJsonParse('fc_ai_config', {}) : {};
  const raw = Number(cfg?.loadingTime);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 22;
};

/**
 * Đọc thời gian chờ chuyển câu đa định dạng từ `fc_mock_delay`
 * (hỗ trợ raw '3', JSON 3 và JSON '"3"')
 * @returns {number}
 */
export const getConfiguredMockDelaySeconds = () => {
  if (typeof localStorage === 'undefined') return 3;
  try {
    if (Utils && typeof Utils.safeJsonParse === 'function') {
      const parsedVal = Utils.safeJsonParse('fc_mock_delay', null);
      if (parsedVal !== null && parsedVal !== undefined && parsedVal !== '') {
        const num = Number(parsedVal);
        if (Number.isFinite(num) && num >= 0) {
          return Math.floor(num);
        }
      }
    }
    const raw = localStorage.getItem('fc_mock_delay');
    if (raw === null || raw === '') return 3;
    const cleaned = raw.trim().replace(/^"+|"+$/g, '');
    const parsed = parseInt(cleaned, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 3;
  } catch {
    return 3;
  }
};

/**
 * Đánh thức phần cứng âm thanh an toàn (bắt lỗi Promise bị từ chối trên iOS/Safari/Edge)
 */
export const resumeHardwareAudioContext = () => {
  if (typeof window === 'undefined') return;
  const win = /** @type {any} */ (window);
  if (
    win.fc_audioCtx &&
    win.fc_audioCtx.state === 'suspended' &&
    typeof win.fc_audioCtx.resume === 'function'
  ) {
    Promise.resolve(win.fc_audioCtx.resume()).catch(() => {});
  }
};

/**
 * Khởi tạo trạng thái mặc định cho một phiên thi Khảo thí
 * @returns {ExamSessionState}
 */
export const createInitialExamState = () => ({
  status: 'idle', // Các trạng thái: idle, loading, playing, completed, error
  sessionId: null,
  profile: null,
  blueprint: [],
  currentIndex: 0,
  answers: [],
  timeRemaining: 0,
  score: 0,
  isTransitioning: false,
  preloadCountdown: 30
});

/**
 * Xác định vị trí đáp án đúng trong mảng options MCQ
 * @param {any[]} options
 * @param {Record<string, any>} content
 * @returns {number}
 */
const findCorrectOptionIndex = (options, content) => {
  const byFlag = options.findIndex(
    (o) =>
      o &&
      typeof o === 'object' &&
      (o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true')
  );
  if (byFlag !== -1) return byFlag;

  if (
    typeof content?.correctIndex === 'number' &&
    Number.isInteger(content.correctIndex) &&
    content.correctIndex >= 0 &&
    content.correctIndex < options.length
  ) {
    return content.correctIndex;
  }

  return -1;
};

/**
 * Thuật toán Trộn Cân Bằng Anti-Streak chuẩn Phương án A cho Phòng thi Khảo thí:
 * - Cửa sổ trượt W = 8 câu gần nhất, trọng số cân bằng 1 / (1 + count)^2.
 * - Phạt mềm liền kề α = 0.28 nếu trùng vị trí ngay trước đó.
 * - Cấm tuyệt đối chuỗi 3 lần liên tiếp X-X-X.
 * - Miễn trừ tuyệt đối dạng `tfng` và các câu có đáp án khóa vị trí cuối
 *   (qua `hasPositionLockedOption` Single Source of Truth từ Tầng 2).
 * - Trả về bản sao bất biến (Immutable), không làm biến đổi mảng cũ.
 *
 * @param {any} qData
 * @param {{ current: number[] } | null | undefined} streakTrackerRef
 * @returns {any}
 */
export const applyExamOptionAntiStreak = (qData, streakTrackerRef) => {
  if (!qData || typeof qData !== 'object' || !qData.content) return qData;
  const rawOptions = qData.content.options;
  if (!Array.isArray(rawOptions) || rawOptions.length <= 1) return qData;

  const metaTypeStr = String(qData?.metadata?.type || '').toLowerCase();
  if (metaTypeStr.includes('tfng')) return qData;

  const correctIdx = findCorrectOptionIndex(rawOptions, qData.content);
  if (correctIdx === -1) return qData;

  const history = Array.isArray(streakTrackerRef?.current)
    ? streakTrackerRef.current.slice(0, ANTI_STREAK_WINDOW)
    : [];

  // Tường lửa bảo vệ đáp án khóa vị trí cuối ("All of the above", "Cả A và B"...)
  if (hasPositionLockedOption(rawOptions)) {
    if (streakTrackerRef) {
      streakTrackerRef.current = [correctIdx, ...history].slice(
        0,
        ANTI_STREAK_WINDOW
      );
    }
    return qData;
  }

  const n = rawOptions.length;
  const counts = new Array(n).fill(0);
  for (let i = 0; i < history.length; i++) {
    const pos = history[i];
    if (Number.isInteger(pos) && pos >= 0 && pos < n) {
      counts[pos] += 1;
    }
  }

  const last1 = history.length >= 1 ? history[0] : -1;
  const last2 = history.length >= 2 ? history[1] : -1;

  const weights = new Array(n).fill(0);
  let totalWeight = 0;

  for (let i = 0; i < n; i++) {
    const isTripleRepeat = last1 === i && last2 === i;
    if (isTripleRepeat) {
      weights[i] = 0;
      continue;
    }
    let w = 1 / ((1 + counts[i]) * (1 + counts[i]));
    if (last1 === i) {
      w *= ANTI_STREAK_SOFT_PENALTY;
    }
    weights[i] = w;
    totalWeight += w;
  }

  let targetIdx = correctIdx;
  if (totalWeight > 0) {
    let pick = Math.random() * totalWeight;
    for (let i = 0; i < n; i++) {
      pick -= weights[i];
      if (pick <= 0) {
        targetIdx = i;
        break;
      }
    }
  } else {
    // Fallback an toàn nếu mọi trọng số bằng 0
    for (let i = 0; i < n; i++) {
      if (i !== last1) {
        targetIdx = i;
        break;
      }
    }
  }

  const nextOptions = [...rawOptions];
  if (targetIdx !== correctIdx) {
    const temp = nextOptions[correctIdx];
    nextOptions[correctIdx] = nextOptions[targetIdx];
    nextOptions[targetIdx] = temp;
  }

  if (streakTrackerRef) {
    streakTrackerRef.current = [targetIdx, ...history].slice(
      0,
      ANTI_STREAK_WINDOW
    );
  }

  const nextContent = {
    ...qData.content,
    options: nextOptions
  };
  if (typeof qData.content.correctIndex === 'number') {
    nextContent.correctIndex = targetIdx;
  }

  return {
    ...qData,
    content: nextContent
  };
};

/**
 * Cắt tỉa Payload câu hỏi sau khi thí sinh trả lời đúng ("Hút mỡ State")
 * để giảm dung lượng lưu trữ phiên thi trong IndexedDB & RAM.
 * Giữ nguyên toàn bộ câu sai hoặc câu có lời giải / audioScript / passage.
 * @param {Record<string, any> | null | undefined} activeContent
 * @param {boolean} isCorrect
 * @returns {any}
 */
export const trimQuestionContentForHistory = (activeContent, isCorrect) => {
  if (!activeContent || typeof activeContent !== 'object') return activeContent;

  const hasExtraInfo = Boolean(
    activeContent.explanation ||
      activeContent.audioScript ||
      activeContent.passage
  );
  if (!isCorrect || hasExtraInfo) {
    return activeContent;
  }

  let safeDef =
    activeContent.definition ||
    activeContent.targetWord ||
    activeContent.correction ||
    activeContent.oddWord ||
    '';

  if (Array.isArray(activeContent.options)) {
    const cOpt = activeContent.options.find(
      (o) =>
        o &&
        (o.isCorrect === true || String(o.isCorrect).toLowerCase() === 'true')
    );
    if (cOpt) safeDef = cOpt.text;
  }

  return {
    term:
      activeContent.term ||
      activeContent.displaySentence ||
      activeContent.wrongSentence ||
      (Array.isArray(activeContent.words)
        ? activeContent.words.join(' • ')
        : '') ||
      'Câu hỏi',
    definition: safeDef,
    _isLightweight: true
  };
};

/**
 * Chạy vòng đua nạp khởi động đồng thời giữa `coordinator.maintain(true, timeoutMs)`
 * và đồng hồ đếm ngược hiển thị trên Màn hình khởi tạo phòng thi.
 * Dùng chung cho cả `startExam` & `resumeExam` — tự hủy sạch interval trong `finally`.
 *
 * @param {{
 *   coordinator: any,
 *   loadingSeconds: number,
 *   isActiveFn: () => boolean,
 *   onCountdownTick: (secondsLeft: number) => void
 * }} params
 * @returns {Promise<void>}
 */
export const runPreloadRaceWithCountdown = async ({
  coordinator,
  loadingSeconds,
  isActiveFn,
  onCountdownTick
}) => {
  if (!coordinator || typeof coordinator.maintain !== 'function') return;

  const safeSeconds = Math.max(1, Math.floor(Number(loadingSeconds) || 22));
  const timeoutMs = safeSeconds * 1000;

  /** @type {ReturnType<typeof setInterval> | null} */
  let countdownInterval = null;

  try {
    const timeoutPromise = new Promise((resolve) => {
      let secondsLeft = safeSeconds;
      if (typeof onCountdownTick === 'function') {
        onCountdownTick(secondsLeft);
      }

      countdownInterval = setInterval(() => {
        if (typeof isActiveFn === 'function' && !isActiveFn()) {
          if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
          }
          resolve('CANCELLED');
          return;
        }

        secondsLeft -= 1;
        if (typeof onCountdownTick === 'function') {
          onCountdownTick(Math.max(0, secondsLeft));
        }

        if (secondsLeft <= 0) {
          if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
          }
          resolve('TIMEOUT');
        }
      }, 1000);
    });

    const maintainPromise = coordinator.maintain(true, timeoutMs);
    await Promise.race([maintainPromise, timeoutPromise]);
  } finally {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  }
};

/**
 * Động cơ Xuất Báo cáo Chi tiết Bài thi ra file Excel `.xlsx` (7 cột chuẩn)
 * Bảo toàn 1:1 schema Lightweight DTO & `{ selectedWord, correction }` cho `spot_mistake`.
 * @param {any[]} rawAnswers
 */
export const exportExamAnswersToExcel = (rawAnswers) => {
  const xlsxLib = getXlsxLibrary();
  if (!xlsxLib) {
    notifyExamToast('Thư viện Excel chưa sẵn sàng!', 'error');
    return;
  }

  const answersList = Array.isArray(rawAnswers) ? rawAnswers : [];
  if (answersList.length === 0) {
    notifyExamToast('Chưa có dữ liệu bài làm để xuất!', 'warning');
    return;
  }

  const excelData = answersList.map((ans, idx) => {
    const meta = ans?.questionMetadata || {};
    const content = ans?.questionContent || {};
    const type = String(meta.type || 'unknown');
    const isCorrect = Boolean(ans?.isCorrect);
    const userAns = ans?.answer;
    let questionText = 'Dữ liệu câu hỏi bị khuyết';
    let correctText = '';
    let userText = '';
    let explanation = content.explanation || content.analysis || '';

    // Phục hồi dữ liệu từ Lightweight DTO (Skeleton Save)
    if (content._isLightweight) {
      questionText = content.term || 'Câu hỏi';
      correctText = content.definition || 'Đáp án đúng';
      userText =
        userAns && typeof userAns === 'object'
          ? userAns.text || JSON.stringify(userAns)
          : userAns !== undefined && userAns !== null
          ? String(userAns)
          : 'Bỏ qua';
    } else {
      // Phân tích dữ liệu gốc phức hợp theo từng dạng bài
      if (
        type.includes('multiple_choice') ||
        type.includes('mcq') ||
        type.includes('tfng') ||
        type.includes('pronunciation') ||
        type.includes('image_quiz') ||
        type.includes('match') ||
        type.includes('listening')
      ) {
        questionText = String(
          content.term || content.questionText || 'Câu hỏi trắc nghiệm'
        ).replace(/\*/g, '');
        const correctOpt = Array.isArray(content.options)
          ? content.options.find(
              (o) =>
                o &&
                (o.isCorrect === true ||
                  String(o.isCorrect).toLowerCase() === 'true')
            )
          : null;
        correctText = correctOpt
          ? String(correctOpt.text || '').replace(/\*/g, '')
          : content.correctAnswer || content.definition || 'Không rõ đáp án';
        userText =
          userAns && typeof userAns === 'object'
            ? String(userAns.text || 'Đã chọn').replace(/\*/g, '')
            : String(userAns || 'Bỏ qua').replace(/\*/g, '');
      } else if (type.includes('fill_blank')) {
        questionText = content.displaySentence
          ? String(content.displaySentence).replace(/\[__________\]/g, ' [___] ')
          : content.term || 'Câu điền từ';
        correctText =
          content.targetWord ||
          content.correctAnswer ||
          content.definition ||
          'Không rõ đáp án';
        userText =
          typeof userAns === 'string' && userAns.trim() !== ''
            ? userAns
            : 'Bỏ qua';
        explanation = content.hint || explanation;
      } else if (type.includes('spot_mistake')) {
        questionText =
          content.wrongSentence || content.term || 'Câu tìm lỗi sai';
        correctText = content.correction
          ? `Sửa: ${content.wrongWord} ➔ ${content.correction}`
          : content.definition || 'Không rõ đáp án';
        if (userAns && typeof userAns === 'object' && userAns.correction) {
          userText = `Sửa thành: ${userAns.correction}`;
        } else if (
          userAns &&
          typeof userAns === 'object' &&
          userAns.selectedWord
        ) {
          userText = `Chọn sai ở: ${userAns.selectedWord}`;
        } else {
          userText = 'Bỏ qua';
        }
      } else if (type.includes('scramble')) {
        questionText = content.definition
          ? `Ý nghĩa: ${content.definition}`
          : 'Câu ghép từ';
        correctText = content.term || 'Không rõ đáp án';
        userText =
          typeof userAns === 'string' && userAns.trim() !== ''
            ? userAns
            : 'Bỏ qua';
      } else if (type.includes('odd_one_out')) {
        questionText = Array.isArray(content.words)
          ? content.words.join(' • ')
          : content.words || 'Nhóm từ khác loại';
        correctText = content.oddWord || content.definition || 'Không rõ đáp án';
        userText =
          typeof userAns === 'string' && userAns.trim() !== ''
            ? userAns
            : 'Bỏ qua';
      }
    }

    return {
      STT: ans?.index !== undefined ? ans.index + 1 : idx + 1,
      'Kỹ năng / Chặng': meta.chapter || meta.phase || 'Chung',
      'Câu hỏi': questionText,
      'Đáp án bạn chọn': userText,
      'Đáp án đúng': correctText,
      'Trạng thái': isCorrect ? 'Đúng' : 'Sai',
      'Phân tích / Giải thích': explanation
    };
  });

  const ws = xlsxLib.utils.json_to_sheet(excelData);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 25 },
    { wch: 45 },
    { wch: 20 },
    { wch: 20 },
    { wch: 10 },
    { wch: 50 }
  ];
  const wb = xlsxLib.utils.book_new();
  xlsxLib.utils.book_append_sheet(wb, ws, 'ChiTietBaiThi');
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  xlsxLib.writeFile(wb, `Chi_Tiet_Bai_Thi_${dateStr}.xlsx`);
  notifyExamToast('Đã tải xuống file Excel!', 'success');
};