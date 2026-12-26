const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.__errors = errors;
  // Chạy chế độ cục bộ: bỏ firebase-config, dùng khách + dữ liệu mẫu
  await page.route('**/firebase-config.js', (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript(() => {
    localStorage.setItem('kh.guest', '1'); localStorage.setItem('kh.sample', '1');
    localStorage.setItem('kh.ten', 'Vân'); localStorage.setItem('kh.lastWeek', '15');
  });
  page.on('dialog', (d) => d.accept());
});

test('Tuần này: hiện thẻ tiết và nút Chiếu', async ({ page }) => {
  await page.goto('/#/tuan-nay');
  await expect(page.locator('.pc').first()).toBeVisible({ timeout: 150000 });
  expect(await page.locator('.pc').count()).toBeGreaterThan(5);
  await expect(page.locator('[data-act=present]').first()).toBeVisible();
  expect(page.__errors).toEqual([]);
});

test('Thư viện: có danh sách bài và tìm kiếm', async ({ page }) => {
  await page.goto('/#/thu-vien');
  const rows = page.locator('#tbl tbody tr');
  await expect(rows.first()).toBeVisible({ timeout: 150000 });
  expect(await rows.count()).toBeGreaterThan(20);
  const truoc = await rows.count();
  await page.fill('#q', 'zzzkhongco');
  await expect.poll(async () => rows.count()).toBeLessThan(truoc);
});

test('Kế hoạch tuần: có bản xem trước', async ({ page }) => {
  await page.goto('/#/ke-hoach');
  await expect(page.locator('#preview section.docx').first()).toBeVisible({ timeout: 150000 });
});
