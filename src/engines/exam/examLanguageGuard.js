// ============================================================================
// FILE: src/engines/exam/examLanguageGuard.js
// NGUỒN GỐC: Tầng 3 (Engines/Exam) — Vỏ Facade Kiểm định Ngôn ngữ, Array Armor & Cấu trúc
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 30/12/2026 - 18:06 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng chuẩn Thin Facade + Folder-per-Domain (Zero Breaking
//           Changes), hợp nhất và re-export nguyên vẹn trọn bộ 12/12 named
//           exports gốc từ 4 mô-đun con Cycle-free DAG trong
//           `src/engines/exam/guard/*`:
//           1. `guard/fillBlankDictionaries.js`: Lá dữ liệu thuần (0 import)
//              chứa 23 bảng từ điển & Regex Tường lửa Sư phạm Lớp 3 EN/ZH.
//           2. `guard/examTextRules.js`: Nhận diện ngôn ngữ EN/VI/CJK, dấu vân
//              tay hình thái, Array Armor (Level/Topic), gộp lịch sử chống lặp,
//              ghi nhận Token an toàn (`R05 = 0`), ảnh sạch & đục lỗ Cloze.
//           3. `guard/fillBlankPedagogyGuard.js`: Động cơ Tường lửa Sư phạm
//              Lớp 3 (0ms · 0 Token) gồm 5 lớp chặn (Hard Synonym, Valid-Phrase,
//              Polarity Collision, Over-Level Morphology, Casing Parity +
//              Post-hoc & False-Claim Detector) và bù nhiễu phân tầng 9 cấp.
//           4. `guard/examStructureValidator.js`: Trạm Kiểm định Chiều Đáp án
//              3 Tín hiệu (`ensureMcqOrientation`), Trạm Kiểm định Cấu trúc
//              thống nhất 10 dạng bài (`validateRawQuestionData`) và tạo biến
//              dạng SpotMistake ngoại tuyến (`buildSafeOfflineDistortion`).
//           (12/12 named exports gốc, 0 export default thừa, sạch tsc/Knip/Radar).
// ============================================================================

export {
  resolveTargetLang,
  normalizeLevelList,
  normalizeTopicList,
  resolveTopicForAi,
  getMergedHistory,
  safeAddTotalTokens,
  buildOptionImageUrl,
  applyClozeBlank
} from './guard/examTextRules.js';

export {
  ensureFillBlankDistractors
} from './guard/fillBlankPedagogyGuard.js';

export {
  ensureMcqOrientation,
  validateRawQuestionData,
  buildSafeOfflineDistortion
} from './guard/examStructureValidator.js';