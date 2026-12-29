// ============================================================================
// FILE: src/features/games/FillBlankUI.jsx
// NGUỒN GỐC: Tầng 5 (Features/Games) — Vỏ Facade Mỏng (Giải phẫu Ver 1.1 · 1.443d)
// PHIÊN BẢN: Ver 2.0
// NGÀY GIỜ NÂNG CẤP: 29/12/2026 - 06:57 (GMT+7)
// NHIỆM VỤ: Vỏ Facade mỏng (~35 dòng, đóng dứt điểm Nợ #04 < 650 dòng) lắp ráp
//           2 mô-đun con sạch Cycle-free DAG trong `src/features/games/fillblank/`:
//           1. `FillBlankSetup.jsx` (Ver 1.0): Màn hình cài đặt cấu hình, Hell Mode
//              & bảng màu tĩnh dùng chung `getFillBlankTheme`.
//           2. `FillBlankPlayScreen.jsx` (Ver 1.0): Màn hình chơi chính tích hợp
//              Phanh AI `Option A` (`GameResultFooter` & `SourceAndAmmoBadges`
//              xám mờ + `Chờ AI (Xs)` + `Đang tạo đạn AI...`), nhãn Cứu hộ 2 tầng
//              (`Bộ thẻ (Tạm)` vs `Kho dự phòng`) và placeholder động EN/ZH.
//           - Bảo toàn 100% hợp đồng Exports (`FillBlankSetup`, `FillBlankPlayScreen`,
//             `default`) và cầu nối `window.*` (`Zero Breaking Changes`, `0` lỗi
//             `tsc` / `Knip` / Radar).
// ============================================================================

import { FillBlankSetup } from './fillblank/FillBlankSetup';
import { FillBlankPlayScreen } from './fillblank/FillBlankPlayScreen';

export { FillBlankSetup, FillBlankPlayScreen };

// Gắn vào window để tương thích ngược trong quá trình chuyển đổi (0 re-export thừa Knip)
if (typeof window !== 'undefined') {
  const win = /** @type {any} */ (window);
  win.Block5_8_FillBlankSetup = FillBlankSetup;
  win.FillBlankSetup = FillBlankSetup;
  win.Block5_8_FillBlankPlayScreen = FillBlankPlayScreen;
  win.FillBlankPlayScreen = FillBlankPlayScreen;
}

export default FillBlankPlayScreen;