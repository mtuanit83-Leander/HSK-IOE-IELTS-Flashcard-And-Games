// ============================================================================
// E2E TEST SUITE: tests/e2e/ai_enrich.spec.js
// PHIÊN BẢN: Ver 1.3 (V6.0 — Định vị chính xác thanh BottomNav thật qua
//            nút mỏ neo `button[title="Trợ lý AI"]`, không phụ thuộc thẻ <nav>
//            hay ngôn ngữ hiển thị uiLang)
// NGÀY GIỜ CẬP NHẬT: 29/11/2026 - 15:08 (GMT+7)
// PHẠM VI KIỂM ĐỊNH TRÊN CHROMIUM THẬT (0 TOKEN THẬT — CHẶN MẠNG TẠI BROWSER):
//   - Test 1: Layout Desktop (1280x800) & Mobile (390x844), hiển thị đủ 2 công tắc AI,
//             không tràn viền ngang, click công tắc không lật thẻ, 0 lỗi Runtime.
//   - Test 2: Công tắc 2 chạy ngầm ĐỘC LẬP khi chuyển Thẻ 1 -> Thẻ 5 & lật thẻ,
//             đơn luồng (maxConcurrent === 1), nghỉ làm nguội >= 1.4s, đạt `Đủ 5/5`
//             và vào Standby (0% CPU, 0 request thêm, giữ Công tắc 2 BẬT).
//   - Test 3: Mở Sổ tay (`NotebookModal`) -> Công tắc 2 tự `Soft-Pause` (`Nhường AI`,
//             0 request mới suốt 3.2s); đóng Sổ tay -> `Auto-Resume` hoàn tất 4/4 thẻ.
//   - Test 4: Vòng lặp Vô hạn (`V1 -> V2`) tự bỏ qua thẻ lỗi 500 ở V1, làm tiếp thẻ 3,
//             hết vòng sang V2 thử lại thành công đạt `Đủ 3/3` & `Auto-Stop 0ms`
//             khi rời tab Learn sang tab Game.
// CHẠY LỆNH: npx playwright test tests/e2e/ai_enrich.spec.js
// ============================================================================

import { test, expect } from '@playwright/test';

const E2E_KEY_1 = 'AQ.Ab8RN_E2E_KEY_ALPHA_00000001';
const E2E_KEY_2 = 'AQ.Ab8RN_E2E_KEY_BETA_000000002';
const E2E_SHEET_URL = 'https://e2e.local/sheets/en_vocab.csv';

const TRANSPARENT_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

// ============================================================================
// 1. TIỆN ÍCH TẠO DỮ LIỆU THẺ & BẢNG CSV 12 CỘT CHUẨN HỆ THỐNG
// ============================================================================

/**
 * Tạo danh sách thẻ tiếng Anh thiếu trường để kiểm thử làm giàu ngầm.
 * @param {string[]} terms
 */
function buildMissingCards(terms) {
  return terms.map((term) => ({
    term,
    pronunciation: '',
    definition: '',
    analysis: '',
    sinoViet: '',
    example: '',
    image: '',
    partOfSpeech: '',
    topic: '',
    grammar_type: [],
    level: 'en_level_1',
    language: 'en'
  }));
}

/**
 * Chuyển danh sách thẻ sang chuỗi CSV chuẩn 12 cột để chặn route Google Sheets/Proxy.
 * @param {Array<Record<string, any>>} cards
 */
function buildCsvFromCards(cards) {
  const header = [
    'term',
    'pronunciation',
    'definition',
    'analysis',
    'sinoViet',
    'example',
    'image',
    'partOfSpeech',
    'topic',
    'grammar_type',
    'level',
    'language'
  ].join(',');

  const escapeCsv = (/** @type {any} */ val) => {
    const str = Array.isArray(val) ? val.join('; ') : String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = cards.map((c) =>
    [
      c.term,
      c.pronunciation,
      c.definition,
      c.analysis,
      c.sinoViet,
      c.example,
      c.image,
      c.partOfSpeech,
      c.topic,
      c.grammar_type,
      c.level,
      c.language
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [header, ...rows].join('\n');
}

/**
 * Trích xuất tên từ vựng (`term`) đang được gửi trong payload yêu cầu Gemini API.
 * @param {string} postData
 * @param {string[]} knownTerms
 */
function extractTermFromGeminiBody(postData, knownTerms) {
  for (const term of knownTerms) {
    if (postData.includes(term)) {
      return term;
    }
  }
  return 'unknown_term';
}

/**
 * Tạo gói phản hồi JSON chuẩn Gemini API cho 1 thẻ đã làm giàu đầy đủ 100% trường.
 * @param {string} term
 */
function createGeminiSuccessBody(term) {
  const aiPayload = {
    pronunciation: `/${term}/`,
    definition: `Nghĩa AI E2E cho ${term}`,
    partOfSpeech: 'Noun',
    topic: 'E2E Testing',
    example: `This is an E2E example sentence with ${term}.`,
    image: `https://e2e.local/img/${term}.png`,
    grammar_type: ['Present Simple']
  };

  return JSON.stringify({
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(aiPayload) }]
        }
      }
    ],
    usageMetadata: { totalTokenCount: 42 }
  });
}

/**
 * Đăng ký route chặn 100% lưu lượng mạng ngoài localhost/127.0.0.1 (đăng ký ĐẦU TIÊN
 * để các route mock chuyên biệt đăng ký sau luôn được ưu tiên theo cơ chế LIFO của Playwright).
 * @param {import('@playwright/test').Page} page
 */
async function blockAllExternalHosts(page) {
  await page.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
    async (route) => {
      const resourceType = route.request().resourceType();
      if (resourceType === 'image') {
        await route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: TRANSPARENT_PNG_BUFFER
        });
        return;
      }
      if (resourceType === 'stylesheet') {
        await route.fulfill({
          status: 200,
          contentType: 'text/css; charset=utf-8',
          body: ''
        });
        return;
      }
      if (resourceType === 'script') {
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: ''
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: ''
      });
    }
  );
}

// ============================================================================
// 2. BỘ KHỞI TẠO SANDBOX CHẶN MẠNG 100% (0 TOKEN THẬT, CHUẨN KHO MASTER LAI)
// ============================================================================

/**
 * Thiết lập môi trường trình duyệt cô lập hoàn toàn cho từng bài test E2E.
 * @param {import('@playwright/test').Page} page
 * @param {{
 *   cards: Array<Record<string, any>>,
 *   aiDelayMs?: number,
 *   failUntilTermSeen?: { failTerm: string, unlockAfterTerm: string } | null
 * }} options
 */
async function setupE2eSandbox(page, options) {
  const { cards, aiDelayMs = 220, failUntilTermSeen = null } = options;
  const knownTerms = cards.map((c) => c.term);
  const csvBody = buildCsvFromCards(cards);

  /** @type {string[]} */
  const consoleErrors = [];
  /** @type {string[]} */
  const pageErrors = [];

  /**
   * Nhật ký thống kê toàn bộ request AI bị chặn tại tầng Chromium.
   */
  const telemetry = {
    /** @type {Array<{ term: string, start: number, end: number, status: number }>} */
    requests: [],
    activeConcurrent: 0,
    maxConcurrent: 0
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Bỏ qua thông báo lỗi 500 cố tình tiêm vào ở Test 4
      if (!text.includes('500') && !text.includes('Failed to load resource')) {
        consoleErrors.push(text);
      }
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message || String(err));
  });

  // 1) Seed localStorage đầy đủ cả `fc_data_en` lẫn Kho Master Lai `fc_master_data_en_vocab`
  //    (Dùng khóa `sessionStorage.__e2e_seeded` chống xóa lặp nếu Vite reload nhẹ khi pre-bundle)
  await page.addInitScript(
    ({ seededCards, key1, key2, sheetUrl, autoCascade }) => {
      try {
        if (sessionStorage.getItem('__e2e_seeded') === '1') {
          return;
        }
        localStorage.clear();
        localStorage.setItem('fc_lang', JSON.stringify('en'));
        localStorage.setItem('fc_ui_lang', JSON.stringify('vi'));
        localStorage.setItem('fc_data_mode', JSON.stringify('vocab'));
        localStorage.setItem('fc_current_level_en', JSON.stringify(['en_level_1']));
        localStorage.setItem('fc_current_topic_en', JSON.stringify([]));
        localStorage.setItem('fc_data_en', JSON.stringify(seededCards));
        // KHÓA CỐT LÕI: Kho Master Lai để FcDB & Động cơ "Vòi Nước" nạp đúng bộ thẻ E2E
        localStorage.setItem(
          'fc_master_data_en_vocab',
          JSON.stringify({ en_level_1: seededCards })
        );
        localStorage.setItem('fc_default_url_en', sheetUrl);
        localStorage.setItem('fc_import_url_en', sheetUrl);
        localStorage.setItem('fc_gemini_api_key', key1);
        localStorage.setItem('fc_apikey', key1);
        localStorage.setItem('fc_apikey_pool', JSON.stringify([key1, key2]));
        localStorage.setItem('fc_ai_model', 'gemini-2.5-flash-lite');
        localStorage.setItem('fc_is_auto_cascade', autoCascade ? 'true' : 'false');
        localStorage.setItem('fc_is_premium_key', 'true');
        localStorage.setItem(
          'fc_ai_config',
          JSON.stringify({ loadingTime: 1, delayMs: 1500, maxAmmo: 4, uiCooldown: 2 })
        );
        localStorage.setItem(
          'fc_settings',
          JSON.stringify({
            autoPlaySpeed: 2,
            autoSpeak: false,
            repeatCount: 1,
            showPronunciation: true
          })
        );
        sessionStorage.setItem('__e2e_seeded', '1');
      } catch (_e) {
        // Bỏ qua nếu trình duyệt hạn chế storage ở frame phụ
      }
    },
    {
      seededCards: cards,
      key1: E2E_KEY_1,
      key2: E2E_KEY_2,
      sheetUrl: E2E_SHEET_URL,
      // Ở Test 4 (tiêm lỗi 500 giả lập), tắt cascade để 1 lỗi 500 bỏ qua V1 nhanh gọn
      autoCascade: !failUntilTermSeen
    }
  );

  // 2) Catch-All First Route: chặn 100% host ngoài localhost để không bao giờ treo `domcontentloaded`
  await blockAllExternalHosts(page);

  // 3) Chặn ảnh giả lập / ảnh ngoài để giao diện tải tức thì 0ms
  await page.route(
    /e2e\.local\/img\/|bing\.net|bing\.com\/th|pollinations\.ai|unsplash\.com/i,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TRANSPARENT_PNG_BUFFER
      });
    }
  );

  // 4) Chặn toàn bộ yêu cầu tải Google Sheets & Proxy, trả đúng bộ thẻ E2E chuẩn 12 cột
  await page.route(
    /e2e\.local\/sheets\/|docs\.google\.com\/spreadsheets|allorigins\.win|corsproxy\.io|codetabs\.com|thingproxy/i,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/csv; charset=utf-8',
        body: csvBody
      });
    }
  );

  // 5) Chặn 100% Gemini API tại tầng mạng trình duyệt -> 0 Token thật (đăng ký sau cùng = ưu tiên cao nhất)
  await page.route(/generativelanguage\.googleapis\.com/i, async (route) => {
    const req = route.request();
    const postData = req.postData() || '';
    const term = extractTermFromGeminiBody(postData, knownTerms);

    telemetry.activeConcurrent += 1;
    telemetry.maxConcurrent = Math.max(telemetry.maxConcurrent, telemetry.activeConcurrent);
    const start = Date.now();

    await new Promise((r) => setTimeout(r, aiDelayMs));

    const end = Date.now();
    telemetry.activeConcurrent = Math.max(0, telemetry.activeConcurrent - 1);

    // Tiêm lỗi 500 chắc chắn trong Vòng 1 cho tới khi thẻ kế tiếp (`unlockAfterTerm`) chạy xong -> Vòng 2 thành công 200
    if (
      failUntilTermSeen &&
      term === failUntilTermSeen.failTerm &&
      !telemetry.requests.some(
        (r) => r.term === failUntilTermSeen.unlockAfterTerm && r.status === 200
      )
    ) {
      telemetry.requests.push({ term, start, end, status: 500 });
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 500, message: 'E2E simulated transient server error' }
        })
      });
      return;
    }

    telemetry.requests.push({ term, start, end, status: 200 });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: createGeminiSuccessBody(term)
    });
  });

  return { telemetry, consoleErrors, pageErrors };
}

/**
 * Mở trang chủ & chờ thẻ đầu tiên + 2 công tắc AI + pha khởi động FcDB hoàn tất ổn định.
 * @param {import('@playwright/test').Page} page
 * @param {string} firstTerm
 */
async function openAppAndWaitReady(page, firstTerm) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await expect(page.getByText(firstTerm, { exact: false }).first()).toBeVisible({
    timeout: 25000
  });
  // Đợi 2 công tắc AI (`role="switch"`) dựng xong trên mặt thẻ
  await expect(page.locator('button[role="switch"]').nth(1)).toBeVisible({
    timeout: 15000
  });
  // Đợi nhịp ngắn để `FcDB.init()` + Động cơ "Vòi Nước" hoàn tất hoàn toàn pha boot đầu trang
  await page.waitForTimeout(700);
}

/**
 * Lấy cặp định vị Công tắc 1 (Thông minh) và Công tắc 2 (Ngầm vô hạn) trên mặt thẻ học.
 * @param {import('@playwright/test').Page} page
 */
function getAiSwitches(page) {
  const switches = page.locator('button[role="switch"]');
  return {
    switch1: switches.nth(0),
    switch2: switches.nth(1)
  };
}

/**
 * Nhả focus khỏi mọi nút đang giữ tiêu điểm rồi chuyển thẻ tuần tự bằng phím `ArrowRight`.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} expectedSequence Danh sách các từ từ thẻ kế tiếp tới thẻ đích
 */
async function navigateToTargetTerm(page, expectedSequence) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  for (const term of expectedSequence) {
    let reached = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.keyboard.press('ArrowRight');
      try {
        await expect(page.getByText(term, { exact: false }).first()).toBeVisible({
          timeout: 1800
        });
        reached = true;
        break;
      } catch (_e) {
        await page.waitForTimeout(180);
      }
    }
    expect(reached, `Không chuyển được sang thẻ "${term}" bằng phím ArrowRight`).toBe(true);
  }
}

// ============================================================================
// 3. BỘ 4 BÀI TEST E2E CHROME THẬT (PHỦ TRỌN KỊCH BẢN V6.0)
// ============================================================================

test.describe('E2E — Chế độ Làm giàu Ngầm Vòng lặp Vô hạn (V6.0 — 0 Token thật)', () => {
  // Khử bẫy Vite Dev Server cold-start pre-bundle trên Windows trước khi bấm giờ Test 1
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(90000);
    const warmupContext = await browser.newContext();
    const warmupPage = await warmupContext.newPage();
    try {
      await blockAllExternalHosts(warmupPage);
      await warmupPage.goto('/', { waitUntil: 'commit', timeout: 75000 });
      await warmupPage.waitForFunction(
        () => {
          const rootEl = document.getElementById('root');
          return Boolean(rootEl && rootEl.childElementCount > 0);
        },
        null,
        { timeout: 75000 }
      );
    } finally {
      await warmupContext.close();
    }
  });

  test('Test 1: Hiển thị 2 công tắc AI gọn đẹp trên Desktop & Mobile, không tràn viền, click không lật thẻ & 0 lỗi Runtime', async ({
    page
  }) => {
    const cards = buildMissingCards(['e2e_layout_one', 'e2e_layout_two']);
    const { consoleErrors, pageErrors } = await setupE2eSandbox(page, {
      cards,
      aiDelayMs: 200
    });

    // 1A. Kiểm tra Desktop (1280x800)
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAppAndWaitReady(page, 'e2e_layout_one');

    const { switch1, switch2 } = getAiSwitches(page);
    await expect(switch1).toBeVisible();
    await expect(switch2).toBeVisible();
    await expect(switch1).toHaveAttribute('aria-checked', 'false');
    await expect(switch2).toHaveAttribute('aria-checked', 'false');

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(desktopOverflow).toBeLessThanOrEqual(2);

    // Bấm bật rồi tắt Công tắc 2 -> không được lật mặt thẻ (`stopPropagation`)
    await switch2.click();
    await expect(switch2).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('e2e_layout_one').first()).toBeVisible();

    await switch2.click();
    await expect(switch2).toHaveAttribute('aria-checked', 'false');

    // 1B. Kiểm tra Mobile (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);

    await expect(switch1).toBeVisible();
    await expect(switch2).toBeVisible();

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);

    // Kiểm tra 2 công tắc nằm gọn trong khung nhìn màn hình điện thoại
    const box2 = await switch2.boundingBox();
    expect(box2).not.toBeNull();
    if (box2) {
      expect(box2.x + box2.width).toBeLessThanOrEqual(392);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 2: Công tắc 2 chạy ngầm độc lập khi chuyển Thẻ 1 -> Thẻ 5, đơn luồng, làm nguội >= 1.4s & Standby 0% CPU', async ({
    page
  }) => {
    const terms = ['e2e_alpha', 'e2e_beta', 'e2e_gamma', 'e2e_delta', 'e2e_epsilon'];
    const cards = buildMissingCards(terms);
    const { telemetry, consoleErrors, pageErrors } = await setupE2eSandbox(page, {
      cards,
      aiDelayMs: 220
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAppAndWaitReady(page, 'e2e_alpha');

    const { switch1, switch2 } = getAiSwitches(page);
    await expect(switch1).toHaveAttribute('aria-checked', 'false');

    // Bật Công tắc 2 rồi chuyển tuần tự Thẻ 1 -> Thẻ 5 bằng ArrowRight (không bị reset về Thẻ 1)
    await switch2.click();
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    await navigateToTargetTerm(page, ['e2e_beta', 'e2e_gamma', 'e2e_delta', 'e2e_epsilon']);
    await expect(page.getByText('e2e_epsilon').first()).toBeVisible();

    // Đợi Worker hoàn tất toàn bộ 5/5 thẻ và hiện nhãn `Đủ 5/5`
    await expect(page.getByText(/Đủ\s*5\/5/i).first()).toBeVisible({
      timeout: 25000
    });

    // Xác minh trong suốt thời gian làm giàu, màn hình VẪN đứng nguyên ở Thẻ 5 (`e2e_epsilon`)
    await expect(page.getByText('e2e_epsilon').first()).toBeVisible();
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    // Xác minh đơn luồng tuyệt đối (maxConcurrent === 1) và đủ 5 request
    expect(telemetry.maxConcurrent).toBe(1);
    expect(telemetry.requests.length).toBeGreaterThanOrEqual(5);

    // Xác minh nhịp nghỉ làm nguội >= 1400ms giữa các lượt AI liên tiếp (trừ sai số event loop < 100ms)
    for (let i = 1; i < 5; i++) {
      const cooldownGap = telemetry.requests[i].start - telemetry.requests[i - 1].end;
      expect(cooldownGap).toBeGreaterThanOrEqual(1400);
    }

    // Xác minh Standby 0% CPU: đợi thêm 3.2s -> 0 request mới phát sinh & Công tắc 2 vẫn BẬT
    const countAfterDone = telemetry.requests.length;
    await page.waitForTimeout(3200);
    expect(telemetry.requests.length).toBe(countAfterDone);
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 3: Mở Sổ tay (NotebookModal) -> Công tắc 2 Soft-Pause (0 request mới); đóng Sổ tay -> Auto-Resume hoàn tất 4/4', async ({
    page
  }) => {
    const terms = ['e2e_nb_1', 'e2e_nb_2', 'e2e_nb_3', 'e2e_nb_4'];
    const cards = buildMissingCards(terms);
    const { telemetry, consoleErrors, pageErrors } = await setupE2eSandbox(page, {
      cards,
      aiDelayMs: 250
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAppAndWaitReady(page, 'e2e_nb_1');

    const { switch2 } = getAiSwitches(page);
    await switch2.click();
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    // Đợi thẻ đầu tiên hoàn tất
    await expect
      .poll(() => telemetry.requests.length, { timeout: 8000 })
      .toBeGreaterThanOrEqual(1);

    // Mở Sổ tay (`NotebookModal`) từ thanh công cụ phía trên
    const notebookBtn = page
      .locator('button[title*="Sổ tay"], button[title*="Notebook"], button:has-text("Sổ tay")')
      .first();
    await expect(notebookBtn).toBeVisible();
    await notebookBtn.click();

    // Đợi Modal Sổ tay hiện lên & chốt số lượng request hiện tại (cho phép tối đa 1 thẻ in-flight đáp nốt)
    await page.waitForTimeout(600);
    const countWhilePaused = telemetry.requests.length;
    expect(countWhilePaused).toBeLessThan(4);

    // Giữ Sổ tay mở suốt 3.2 giây -> Worker phải đứng yên hoàn toàn (`Soft-Pause`: 0 request mới)
    await page.waitForTimeout(3200);
    expect(telemetry.requests.length).toBe(countWhilePaused);

    // Đóng Sổ tay bằng phím Escape -> Worker tự động Auto-Resume hoàn tất đủ 4/4 thẻ
    await page.keyboard.press('Escape');
    await expect(page.getByText(/Đủ\s*4\/4/i).first()).toBeVisible({
      timeout: 20000
    });

    await expect(switch2).toHaveAttribute('aria-checked', 'true');
    expect(telemetry.maxConcurrent).toBe(1);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 4: Vòng lặp Vô hạn (V1 -> V2) bỏ qua thẻ lỗi 500 ở V1, sang V2 thử lại đạt Đủ 3/3 & Auto-Stop 0ms khi rời tab Learn', async ({
    page
  }) => {
    const terms = ['e2e_loop_1', 'e2e_loop_flaky', 'e2e_loop_3'];
    const cards = buildMissingCards(terms);
    const { telemetry, consoleErrors, pageErrors } = await setupE2eSandbox(page, {
      cards,
      aiDelayMs: 200,
      failUntilTermSeen: {
        failTerm: 'e2e_loop_flaky',
        unlockAfterTerm: 'e2e_loop_3'
      }
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAppAndWaitReady(page, 'e2e_loop_1');

    const { switch2 } = getAiSwitches(page);
    await switch2.click();
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    // Chờ Worker chạy qua Vòng 1 (lỗi ở `e2e_loop_flaky`, đi tiếp sang `e2e_loop_3`)
    // rồi tự chuyển Vòng 2 thử lại `e2e_loop_flaky` thành công đạt `Đủ 3/3`
    await expect(page.getByText(/Đủ\s*3\/3/i).first()).toBeVisible({
      timeout: 25000
    });

    // Xác minh Công tắc 2 VẪN đang BẬT ở trạng thái Standby sau khi qua Vòng 2
    await expect(switch2).toHaveAttribute('aria-checked', 'true');

    // Xác minh đúng thứ tự thực thi: lỗi 500 trên `e2e_loop_flaky` -> chuyển `e2e_loop_3` -> V2 thử lại `e2e_loop_flaky` (200)
    const flakyCalls = telemetry.requests.filter((r) => r.term === 'e2e_loop_flaky');
    expect(flakyCalls.length).toBeGreaterThanOrEqual(2);
    expect(flakyCalls[0].status).toBe(500);
    expect(flakyCalls[flakyCalls.length - 1].status).toBe(200);

    const firstFlakyIdx = telemetry.requests.findIndex(
      (r) => r.term === 'e2e_loop_flaky' && r.status === 500
    );
    const card3Idx = telemetry.requests.findIndex(
      (r) => r.term === 'e2e_loop_3' && r.status === 200
    );
    const retryFlakyIdx = telemetry.requests.findIndex(
      (r) => r.term === 'e2e_loop_flaky' && r.status === 200
    );
    expect(firstFlakyIdx).toBeGreaterThanOrEqual(0);
    expect(card3Idx).toBeGreaterThan(firstFlakyIdx);
    expect(retryFlakyIdx).toBeGreaterThan(card3Idx);

    // Chuyển từ tab Learn sang tab Game qua thanh BottomNav thật (`div` gồm 5 nút:
    // nth(0) = Learn, nth(1) = Game, nth(2) = AI Chat có title="Trợ lý AI")
    // -> Công tắc 2 PHẢI tự tắt (Auto-Stop 0ms)
    const bottomNav = page.locator('button[title="Trợ lý AI"]').last().locator('..');
    const learnNavBtn = bottomNav.locator('button').nth(0);
    const gameNavBtn = bottomNav.locator('button').nth(1);

    await expect(gameNavBtn).toBeVisible({ timeout: 10000 });
    await gameNavBtn.click();
    await page.waitForTimeout(350);

    // Quay lại tab Learn -> xác nhận Công tắc 2 đã tự chuyển về TẮT (`aria-checked="false"`)
    await expect(learnNavBtn).toBeVisible({ timeout: 10000 });
    await learnNavBtn.click();

    const { switch2: switch2AfterReturn } = getAiSwitches(page);
    await expect(switch2AfterReturn).toBeVisible({ timeout: 10000 });
    await expect(switch2AfterReturn).toHaveAttribute('aria-checked', 'false');

    expect(telemetry.maxConcurrent).toBe(1);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});