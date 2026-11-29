# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: ai_enrich.spec.js >> E2E — Chế độ Làm giàu Ngầm Vòng lặp Vô hạn (V6.0 — 0 Token thật) >> Test 4: Vòng lặp Vô hạn (V1 -> V2) bỏ qua thẻ lỗi 500 ở V1, sang V2 thử lại đạt Đủ 3/3 & Auto-Stop 0ms khi rời tab Learn
- Location: tests\e2e\ai_enrich.spec.js:608:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('nav button:has-text("Trò chơi"), nav button:has-text("Game"), button:has-text("Trò chơi")').first()
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('nav button:has-text("Trò chơi"), nav button:has-text("Game"), button:has-text("Trò chơi")').first() with timeout 15000ms
  - waiting for locator('nav button:has-text("Trò chơi"), nav button:has-text("Game"), button:has-text("Trò chơi")').first()

```

```yaml
- button "Đẩy sang Trái (Mở rộng Không gian làm việc)":
  - img
- button "Căn Giữa (Mặc định)":
  - img
- button "Đẩy sang Phải":
  - img
- heading "Flashcard Lite" [level=1]:
  - img
  - text: Flashcard Lite
- button "EN":
  - img
  - text: EN
- button "Vocabulary Notebook":
  - img
- button "Sổ tay cần nhớ (Lỗi sai)":
  - img
- button "Reload Default Data":
  - img
- button "Import/Export":
  - img
- button "Thêm thẻ thủ công / JSON":
  - img
- button "Sao lưu & Phục hồi (.json)":
  - img
- button "User Guide":
  - img
- button "Từ Vựng"
- button "Câu Văn"
- button "Kiddie Lớp 1-2":
  - text: Kiddie Lớp 1-2
  - img
- button "Chủ đề Tất cả chủ đề":
  - text: Chủ đề Tất cả chủ đề
  - img
- textbox "Gõ lại từ vựng... (Phím Delete để xóa nhanh)"
- button "Kiểm tra gõ từ vựng":
  - img
- 'switch "Chế độ AI thông minh: Tự động bổ sung thẻ đang học (Đang TẮT)"':
  - img
- 'switch "Làm giàu ngầm: Đã đủ 3/3 thẻ — Đang chờ thẻ mới (Bấm để TẮT)" [checked]':
  - img
- text: ✅ Đủ 3/3
- textbox "Nhập số để chuyển thẻ": "1"
- text: / 3 e2e_loop_1
- img "e2e_loop_1"
- button "Nghe phát âm":
  - img
- text: Mới /e2e_loop_1/ (Noun) Nghĩa AI E2E cho e2e_loop_1 This is an E2E example sentence with e2e_loop_1.
- button "Tạo phân tích chi tiết":
  - img
  - text: Tạo phân tích chi tiết
- button "Again 10m"
- button "Hard 2d"
- button "Good 4d"
- button "Easy 7d"
- button "Shuffle":
  - img
- button "Previous":
  - img
- button "Auto Play":
  - img
- button "Bookmark":
  - img
- button "Next":
  - img
- button "Đánh dấu đã thuộc":
  - img
- button "Learn":
  - img
  - text: Learn
- button "Game":
  - img
  - text: Game
- button "AI Chat":
  - img
  - text: AI Chat
- button "API Key":
  - img
  - text: API Key
- button "Settings":
  - img
  - text: Settings
```

# Test source

```ts
  561 |     const terms = ['e2e_nb_1', 'e2e_nb_2', 'e2e_nb_3', 'e2e_nb_4'];
  562 |     const cards = buildMissingCards(terms);
  563 |     const { telemetry, consoleErrors, pageErrors } = await setupE2eSandbox(page, {
  564 |       cards,
  565 |       aiDelayMs: 250
  566 |     });
  567 | 
  568 |     await page.setViewportSize({ width: 1280, height: 800 });
  569 |     await openAppAndWaitReady(page, 'e2e_nb_1');
  570 | 
  571 |     const { switch2 } = getAiSwitches(page);
  572 |     await switch2.click();
  573 |     await expect(switch2).toHaveAttribute('aria-checked', 'true');
  574 | 
  575 |     // Đợi thẻ đầu tiên hoàn tất
  576 |     await expect
  577 |       .poll(() => telemetry.requests.length, { timeout: 8000 })
  578 |       .toBeGreaterThanOrEqual(1);
  579 | 
  580 |     // Mở Sổ tay (`NotebookModal`) từ thanh công cụ phía trên
  581 |     const notebookBtn = page
  582 |       .locator('button[title*="Sổ tay"], button[title*="Notebook"], button:has-text("Sổ tay")')
  583 |       .first();
  584 |     await expect(notebookBtn).toBeVisible();
  585 |     await notebookBtn.click();
  586 | 
  587 |     // Đợi Modal Sổ tay hiện lên & chốt số lượng request hiện tại (cho phép tối đa 1 thẻ in-flight đáp nốt)
  588 |     await page.waitForTimeout(600);
  589 |     const countWhilePaused = telemetry.requests.length;
  590 |     expect(countWhilePaused).toBeLessThan(4);
  591 | 
  592 |     // Giữ Sổ tay mở suốt 3.2 giây -> Worker phải đứng yên hoàn toàn (`Soft-Pause`: 0 request mới)
  593 |     await page.waitForTimeout(3200);
  594 |     expect(telemetry.requests.length).toBe(countWhilePaused);
  595 | 
  596 |     // Đóng Sổ tay bằng phím Escape -> Worker tự động Auto-Resume hoàn tất đủ 4/4 thẻ
  597 |     await page.keyboard.press('Escape');
  598 |     await expect(page.getByText(/Đủ\s*4\/4/i).first()).toBeVisible({
  599 |       timeout: 20000
  600 |     });
  601 | 
  602 |     await expect(switch2).toHaveAttribute('aria-checked', 'true');
  603 |     expect(telemetry.maxConcurrent).toBe(1);
  604 |     expect(consoleErrors).toEqual([]);
  605 |     expect(pageErrors).toEqual([]);
  606 |   });
  607 | 
  608 |   test('Test 4: Vòng lặp Vô hạn (V1 -> V2) bỏ qua thẻ lỗi 500 ở V1, sang V2 thử lại đạt Đủ 3/3 & Auto-Stop 0ms khi rời tab Learn', async ({
  609 |     page
  610 |   }) => {
  611 |     const terms = ['e2e_loop_1', 'e2e_loop_flaky', 'e2e_loop_3'];
  612 |     const cards = buildMissingCards(terms);
  613 |     const { telemetry, consoleErrors, pageErrors } = await setupE2eSandbox(page, {
  614 |       cards,
  615 |       aiDelayMs: 200,
  616 |       failUntilTermSeen: {
  617 |         failTerm: 'e2e_loop_flaky',
  618 |         unlockAfterTerm: 'e2e_loop_3'
  619 |       }
  620 |     });
  621 | 
  622 |     await page.setViewportSize({ width: 1280, height: 800 });
  623 |     await openAppAndWaitReady(page, 'e2e_loop_1');
  624 | 
  625 |     const { switch2 } = getAiSwitches(page);
  626 |     await switch2.click();
  627 |     await expect(switch2).toHaveAttribute('aria-checked', 'true');
  628 | 
  629 |     // Chờ Worker chạy qua Vòng 1 (lỗi ở `e2e_loop_flaky`, đi tiếp sang `e2e_loop_3`)
  630 |     // rồi tự chuyển Vòng 2 thử lại `e2e_loop_flaky` thành công đạt `Đủ 3/3`
  631 |     await expect(page.getByText(/Đủ\s*3\/3/i).first()).toBeVisible({
  632 |       timeout: 25000
  633 |     });
  634 | 
  635 |     // Xác minh Công tắc 2 VẪN đang BẬT ở trạng thái Standby sau khi qua Vòng 2
  636 |     await expect(switch2).toHaveAttribute('aria-checked', 'true');
  637 | 
  638 |     // Xác minh đúng thứ tự thực thi: lỗi 500 trên `e2e_loop_flaky` -> chuyển `e2e_loop_3` -> V2 thử lại `e2e_loop_flaky` (200)
  639 |     const flakyCalls = telemetry.requests.filter((r) => r.term === 'e2e_loop_flaky');
  640 |     expect(flakyCalls.length).toBeGreaterThanOrEqual(2);
  641 |     expect(flakyCalls[0].status).toBe(500);
  642 |     expect(flakyCalls[flakyCalls.length - 1].status).toBe(200);
  643 | 
  644 |     const firstFlakyIdx = telemetry.requests.findIndex(
  645 |       (r) => r.term === 'e2e_loop_flaky' && r.status === 500
  646 |     );
  647 |     const card3Idx = telemetry.requests.findIndex(
  648 |       (r) => r.term === 'e2e_loop_3' && r.status === 200
  649 |     );
  650 |     const retryFlakyIdx = telemetry.requests.findIndex(
  651 |       (r) => r.term === 'e2e_loop_flaky' && r.status === 200
  652 |     );
  653 |     expect(firstFlakyIdx).toBeGreaterThanOrEqual(0);
  654 |     expect(card3Idx).toBeGreaterThan(firstFlakyIdx);
  655 |     expect(retryFlakyIdx).toBeGreaterThan(card3Idx);
  656 | 
  657 |     // Chuyển từ tab Learn sang tab Game -> Công tắc 2 PHẢI tự tắt (Auto-Stop)
  658 |     const gameNavBtn = page
  659 |       .locator('nav button:has-text("Trò chơi"), nav button:has-text("Game"), button:has-text("Trò chơi")')
  660 |       .first();
> 661 |     await expect(gameNavBtn).toBeVisible();
      |                              ^ Error: expect(locator).toBeVisible() failed
  662 |     await gameNavBtn.click();
  663 |     await page.waitForTimeout(300);
  664 | 
  665 |     // Quay lại tab Learn -> xác nhận Công tắc 2 đã tự chuyển về TẮT (`aria-checked="false"`)
  666 |     const learnNavBtn = page
  667 |       .locator('nav button:has-text("Học"), nav button:has-text("Learn"), button:has-text("Học thẻ")')
  668 |       .first();
  669 |     await expect(learnNavBtn).toBeVisible();
  670 |     await learnNavBtn.click();
  671 | 
  672 |     const { switch2: switch2AfterReturn } = getAiSwitches(page);
  673 |     await expect(switch2AfterReturn).toBeVisible({ timeout: 10000 });
  674 |     await expect(switch2AfterReturn).toHaveAttribute('aria-checked', 'false');
  675 | 
  676 |     expect(telemetry.maxConcurrent).toBe(1);
  677 |     expect(consoleErrors).toEqual([]);
  678 |     expect(pageErrors).toEqual([]);
  679 |   });
  680 | });
```