# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: ai_enrich.spec.js >> E2E — Chế độ Làm giàu Ngầm Vòng lặp Vô hạn (V6.0 — 0 Token thật) >> Test 1: Hiển thị 2 công tắc AI gọn đẹp trên Desktop & Mobile, không tràn viền, click không lật thẻ & 0 lỗi Runtime
- Location: tests\e2e\ai_enrich.spec.js:452:3

# Error details

```
Test timeout of 60000ms exceeded.
```

```
TimeoutError: page.goto: Timeout 60000ms exceeded.
Call log:
  - navigating to "http://localhost:3000/", waiting until "domcontentloaded"

```

# Page snapshot

```yaml
- generic [active] [ref=e1]: Đang khởi tạo ứng dụng...
```

# Test source

```ts
  272 |           JSON.stringify({
  273 |             autoPlaySpeed: 2,
  274 |             autoSpeak: false,
  275 |             repeatCount: 1,
  276 |             showPronunciation: true
  277 |           })
  278 |         );
  279 |         sessionStorage.setItem('__e2e_seeded', '1');
  280 |       } catch (_e) {
  281 |         // Bỏ qua nếu trình duyệt hạn chế storage ở frame phụ
  282 |       }
  283 |     },
  284 |     {
  285 |       seededCards: cards,
  286 |       key1: E2E_KEY_1,
  287 |       key2: E2E_KEY_2,
  288 |       sheetUrl: E2E_SHEET_URL,
  289 |       // Ở Test 4 (tiêm lỗi 500 giả lập), tắt cascade để 1 lỗi 500 bỏ qua V1 nhanh gọn
  290 |       autoCascade: !failUntilTermSeen
  291 |     }
  292 |   );
  293 | 
  294 |   // 2) Catch-All First Route: chặn 100% host ngoài localhost để không bao giờ treo `domcontentloaded`
  295 |   await blockAllExternalHosts(page);
  296 | 
  297 |   // 3) Chặn ảnh giả lập / ảnh ngoài để giao diện tải tức thì 0ms
  298 |   await page.route(
  299 |     /e2e\.local\/img\/|bing\.net|bing\.com\/th|pollinations\.ai|unsplash\.com/i,
  300 |     async (route) => {
  301 |       await route.fulfill({
  302 |         status: 200,
  303 |         contentType: 'image/png',
  304 |         body: TRANSPARENT_PNG_BUFFER
  305 |       });
  306 |     }
  307 |   );
  308 | 
  309 |   // 4) Chặn toàn bộ yêu cầu tải Google Sheets & Proxy, trả đúng bộ thẻ E2E chuẩn 12 cột
  310 |   await page.route(
  311 |     /e2e\.local\/sheets\/|docs\.google\.com\/spreadsheets|allorigins\.win|corsproxy\.io|codetabs\.com|thingproxy/i,
  312 |     async (route) => {
  313 |       await route.fulfill({
  314 |         status: 200,
  315 |         contentType: 'text/csv; charset=utf-8',
  316 |         body: csvBody
  317 |       });
  318 |     }
  319 |   );
  320 | 
  321 |   // 5) Chặn 100% Gemini API tại tầng mạng trình duyệt -> 0 Token thật (đăng ký sau cùng = ưu tiên cao nhất)
  322 |   await page.route(/generativelanguage\.googleapis\.com/i, async (route) => {
  323 |     const req = route.request();
  324 |     const postData = req.postData() || '';
  325 |     const term = extractTermFromGeminiBody(postData, knownTerms);
  326 | 
  327 |     telemetry.activeConcurrent += 1;
  328 |     telemetry.maxConcurrent = Math.max(telemetry.maxConcurrent, telemetry.activeConcurrent);
  329 |     const start = Date.now();
  330 | 
  331 |     await new Promise((r) => setTimeout(r, aiDelayMs));
  332 | 
  333 |     const end = Date.now();
  334 |     telemetry.activeConcurrent = Math.max(0, telemetry.activeConcurrent - 1);
  335 | 
  336 |     // Tiêm lỗi 500 chắc chắn trong Vòng 1 cho tới khi thẻ kế tiếp (`unlockAfterTerm`) chạy xong -> Vòng 2 thành công 200
  337 |     if (
  338 |       failUntilTermSeen &&
  339 |       term === failUntilTermSeen.failTerm &&
  340 |       !telemetry.requests.some(
  341 |         (r) => r.term === failUntilTermSeen.unlockAfterTerm && r.status === 200
  342 |       )
  343 |     ) {
  344 |       telemetry.requests.push({ term, start, end, status: 500 });
  345 |       await route.fulfill({
  346 |         status: 500,
  347 |         contentType: 'application/json',
  348 |         body: JSON.stringify({
  349 |           error: { code: 500, message: 'E2E simulated transient server error' }
  350 |         })
  351 |       });
  352 |       return;
  353 |     }
  354 | 
  355 |     telemetry.requests.push({ term, start, end, status: 200 });
  356 |     await route.fulfill({
  357 |       status: 200,
  358 |       contentType: 'application/json',
  359 |       body: createGeminiSuccessBody(term)
  360 |     });
  361 |   });
  362 | 
  363 |   return { telemetry, consoleErrors, pageErrors };
  364 | }
  365 | 
  366 | /**
  367 |  * Mở trang chủ & chờ thẻ đầu tiên + 2 công tắc AI + pha khởi động FcDB hoàn tất ổn định.
  368 |  * @param {import('@playwright/test').Page} page
  369 |  * @param {string} firstTerm
  370 |  */
  371 | async function openAppAndWaitReady(page, firstTerm) {
> 372 |   await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      |              ^ TimeoutError: page.goto: Timeout 60000ms exceeded.
  373 |   await expect(page.getByText(firstTerm, { exact: false }).first()).toBeVisible({
  374 |     timeout: 25000
  375 |   });
  376 |   // Đợi 2 công tắc AI (`role="switch"`) dựng xong trên mặt thẻ
  377 |   await expect(page.locator('button[role="switch"]').nth(1)).toBeVisible({
  378 |     timeout: 15000
  379 |   });
  380 |   // Đợi nhịp ngắn để `FcDB.init()` + Động cơ "Vòi Nước" hoàn tất hoàn toàn pha boot đầu trang
  381 |   await page.waitForTimeout(700);
  382 | }
  383 | 
  384 | /**
  385 |  * Lấy cặp định vị Công tắc 1 (Thông minh) và Công tắc 2 (Ngầm vô hạn) trên mặt thẻ học.
  386 |  * @param {import('@playwright/test').Page} page
  387 |  */
  388 | function getAiSwitches(page) {
  389 |   const switches = page.locator('button[role="switch"]');
  390 |   return {
  391 |     switch1: switches.nth(0),
  392 |     switch2: switches.nth(1)
  393 |   };
  394 | }
  395 | 
  396 | /**
  397 |  * Nhả focus khỏi mọi nút đang giữ tiêu điểm rồi chuyển thẻ tuần tự bằng phím `ArrowRight`.
  398 |  * @param {import('@playwright/test').Page} page
  399 |  * @param {string[]} expectedSequence Danh sách các từ từ thẻ kế tiếp tới thẻ đích
  400 |  */
  401 | async function navigateToTargetTerm(page, expectedSequence) {
  402 |   await page.evaluate(() => {
  403 |     if (document.activeElement instanceof HTMLElement) {
  404 |       document.activeElement.blur();
  405 |     }
  406 |   });
  407 | 
  408 |   for (const term of expectedSequence) {
  409 |     let reached = false;
  410 |     for (let attempt = 0; attempt < 3; attempt++) {
  411 |       await page.keyboard.press('ArrowRight');
  412 |       try {
  413 |         await expect(page.getByText(term, { exact: false }).first()).toBeVisible({
  414 |           timeout: 1800
  415 |         });
  416 |         reached = true;
  417 |         break;
  418 |       } catch (_e) {
  419 |         await page.waitForTimeout(180);
  420 |       }
  421 |     }
  422 |     expect(reached, `Không chuyển được sang thẻ "${term}" bằng phím ArrowRight`).toBe(true);
  423 |   }
  424 | }
  425 | 
  426 | // ============================================================================
  427 | // 3. BỘ 4 BÀI TEST E2E CHROME THẬT (PHỦ TRỌN KỊCH BẢN V6.0)
  428 | // ============================================================================
  429 | 
  430 | test.describe('E2E — Chế độ Làm giàu Ngầm Vòng lặp Vô hạn (V6.0 — 0 Token thật)', () => {
  431 |   // Khử bẫy Vite Dev Server cold-start pre-bundle trên Windows trước khi bấm giờ Test 1
  432 |   test.beforeAll(async ({ browser }) => {
  433 |     test.setTimeout(90000);
  434 |     const warmupContext = await browser.newContext();
  435 |     const warmupPage = await warmupContext.newPage();
  436 |     try {
  437 |       await blockAllExternalHosts(warmupPage);
  438 |       await warmupPage.goto('/', { waitUntil: 'commit', timeout: 75000 });
  439 |       await warmupPage.waitForFunction(
  440 |         () => {
  441 |           const rootEl = document.getElementById('root');
  442 |           return Boolean(rootEl && rootEl.childElementCount > 0);
  443 |         },
  444 |         null,
  445 |         { timeout: 75000 }
  446 |       );
  447 |     } finally {
  448 |       await warmupContext.close();
  449 |     }
  450 |   });
  451 | 
  452 |   test('Test 1: Hiển thị 2 công tắc AI gọn đẹp trên Desktop & Mobile, không tràn viền, click không lật thẻ & 0 lỗi Runtime', async ({
  453 |     page
  454 |   }) => {
  455 |     const cards = buildMissingCards(['e2e_layout_one', 'e2e_layout_two']);
  456 |     const { consoleErrors, pageErrors } = await setupE2eSandbox(page, {
  457 |       cards,
  458 |       aiDelayMs: 200
  459 |     });
  460 | 
  461 |     // 1A. Kiểm tra Desktop (1280x800)
  462 |     await page.setViewportSize({ width: 1280, height: 800 });
  463 |     await openAppAndWaitReady(page, 'e2e_layout_one');
  464 | 
  465 |     const { switch1, switch2 } = getAiSwitches(page);
  466 |     await expect(switch1).toBeVisible();
  467 |     await expect(switch2).toBeVisible();
  468 |     await expect(switch1).toHaveAttribute('aria-checked', 'false');
  469 |     await expect(switch2).toHaveAttribute('aria-checked', 'false');
  470 | 
  471 |     const desktopOverflow = await page.evaluate(
  472 |       () => document.documentElement.scrollWidth - window.innerWidth
```