// ============================================================================
// FILE: src/features/games/QuizUI.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games — Thin Facade giải phẫu từ Ver 1.6)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 21/12/2026 - 00:16 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (Thin Facade) cho hệ sinh thái giao diện Trắc Nghiệm,
//           lắp ráp trọn bộ cụm mô-đun con siêu gọn trong `src/features/games/quiz/`:
//           - `quizUiHelpers.js`: Pure JS hằng số, bảng màu tĩnh, lưu cấu hình
//             & động cơ bố cục đa thiết bị `computeQuizLayoutDensity` (6 lớp thiết bị).
//           - `QuizSetupAndResult.jsx`: Màn hình Cài đặt (`QuizSetup`) & Tổng kết (`GameResult`).
//           - `QuizPlayChrome.jsx`: Lớp phủ (`QuizPlayOverlays`), HUD đỉnh (`QuizPlayHeader`)
//             & thanh điều khiển đáy (`QuizPlayFooter`) cô lập nhịp 1Hz/10Hz.
//           - `QuizQuestionPanel.jsx` & `QuizOptionsGrid.jsx`: Vùng câu hỏi & lưới đáp án
//             bọc `React.memo` chống re-render thừa trên di động đời cũ.
//           - `QuizPlayScreen.jsx`: Bộ điều phối màn chơi (`GamePlayScreen` — đủ 49 Props).
//           Đóng Nợ Kỹ Thuật #01 (`1.634` dòng -> `~45` dòng) · Zero Breaking Changes.
// ============================================================================

import { QuizSetup, GameResult } from './quiz/QuizSetupAndResult';
import { GamePlayScreen } from './quiz/QuizPlayScreen';

export { QuizSetup, GameResult, GamePlayScreen };

// Gắn vào window để bảo toàn 100% tương thích ngược
if (typeof window !== 'undefined') {
  /** @type {any} */ (window).Block5_5_QuizSetup = QuizSetup;
  /** @type {any} */ (window).QuizSetup = QuizSetup;
  /** @type {any} */ (window).Block5_5_GameResult = GameResult;
  /** @type {any} */ (window).GameResult = GameResult;
  /** @type {any} */ (window).Block5_5_GamePlayScreen = GamePlayScreen;
  /** @type {any} */ (window).GamePlayScreen = GamePlayScreen;
}

export default GamePlayScreen;