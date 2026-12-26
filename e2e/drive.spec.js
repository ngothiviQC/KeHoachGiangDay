const { test, expect } = require('@playwright/test');
const { makeStub, DRIVE_FILES } = require('./drive-stub');

// Mở trang với Drive giả. initial: 'in' = đã đăng nhập từ trước; 'out' = chưa đăng nhập (sẽ bấm Đăng nhập).
async function mo(page, initial) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|firebase-config|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.route('**/firebase-config.js', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/js/cloud.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: makeStub(initial) }));
  // Không bật dữ liệu mẫu: dữ liệu chỉ đến từ "Drive". Chỉ đặt khi chưa có, để tải lại trang không ghi đè.
  await page.addInitScript(() => { if (!localStorage.getItem('kh.ten')) { localStorage.setItem('kh.ten', 'Vân'); localStorage.setItem('kh.lastWeek', '15'); } });
  return errors;
}
const goiLog = (page) => page.evaluate(() => window.__log.slice());
const khoa = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('khgd');
  r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result.map(String)); };
  r.onerror = () => res([]);
}));
async function doiDongBo(page) {
  await expect.poll(() => goiLog(page).then((l) => l.includes('listTree')), { timeout: 60000 }).toBe(true);
  await expect.poll(async () => { const k = await khoa(page); return k.includes('tkb') && k.filter((x) => x.startsWith('f:')).length; }, { timeout: 120000 }).toBe(DRIVE_FILES.length);
}

test('Đã đăng nhập từ trước: vào thẳng ứng dụng và tự lấy dữ liệu từ Drive', async ({ page }) => {
  const errors = await mo(page, 'in');
  await page.goto('/#/tuan-nay');
  await expect(page.locator('#login')).toBeHidden();
  await expect(page.locator('#app')).toBeVisible();
  await doiDongBo(page);
  const k = await khoa(page);
  for (const n of DRIVE_FILES) expect(k).toContain('f:' + n);
  expect(k.some((x) => x.startsWith('p:'))).toBe(true);     // kế hoạch giảng dạy
  await expect(page.locator('#btn-drive')).toBeHidden();    // đã có quyền Drive, không đòi kết nối lại
  // dữ liệu từ Drive dùng được: tab Tuần này dựng thẻ tiết, Thư viện có bài
  await expect(page.locator('.pc').first()).toBeVisible({ timeout: 60000 });
  await page.evaluate(() => { location.hash = '#/thu-vien'; });
  await expect(page.locator('#tbl tbody tr').first()).toBeVisible({ timeout: 60000 });
  expect(await page.locator('#tbl tbody tr').count()).toBeGreaterThan(5);
  expect(await goiLog(page)).not.toContain('signIn');
  expect(errors).toEqual([]);
});

test('Đã đăng nhập từ trước, mở lại trang: dữ liệu còn trong máy, không tải lại toàn bộ', async ({ page }) => {
  const errors = await mo(page, 'in');
  await page.goto('/#/tuan-nay');
  await doiDongBo(page);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 2000)));   // cho đồng bộ đầu xong hẳn
  await page.reload();
  await expect(page.locator('.pc').first()).toBeVisible({ timeout: 60000 });
  await expect.poll(() => goiLog(page).then((l) => l.includes('listTree')), { timeout: 60000 }).toBe(true);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)));
  const l = await goiLog(page);
  expect(l.filter((x) => x === 'download').length).toBeLessThan(DRIVE_FILES.length);   // file không đổi thì không tải lại
  expect((await khoa(page)).filter((x) => x.startsWith('f:')).length).toBe(DRIVE_FILES.length);
  expect(errors).toEqual([]);
});

test('Mới đăng nhập: thấy màn đăng nhập, bấm Đăng nhập rồi lấy dữ liệu từ Drive', async ({ page }) => {
  const errors = await mo(page, 'out');
  await page.goto('/#/tuan-nay');
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  expect((await khoa(page)).filter((x) => x.startsWith('f:'))).toHaveLength(0);   // chưa đăng nhập: chưa có dữ liệu
  await page.click('#login-go');
  await expect.poll(() => goiLog(page).then((l) => l.includes('signIn'))).toBe(true);
  await expect(page.locator('#login')).toBeHidden();
  await expect(page.locator('#app')).toBeVisible();
  await doiDongBo(page);
  const k = await khoa(page);
  for (const n of DRIVE_FILES) expect(k).toContain('f:' + n);
  await expect(page.locator('.pc').first()).toBeVisible({ timeout: 60000 });
  expect(errors).toEqual([]);
});

test('Đăng nhập rồi nhưng chưa cấp quyền Drive: hiện nút Kết nối, bấm xong mới lấy dữ liệu', async ({ page }) => {
  const errors = await mo(page, 'in');
  // Giả lập chưa cấp quyền Drive: sau khi trang nạp, đặt drive=false rồi phát sự kiện
  await page.route('**/js/cloud.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: makeStub('in').replace("drive: true };", "drive: false };") }));
  await page.goto('/#/tuan-nay');
  await expect(page.locator('#btn-drive')).toBeVisible();
  expect(await goiLog(page)).not.toContain('listTree');
  await page.click('#btn-drive');
  await expect.poll(() => goiLog(page).then((l) => l.includes('connectDrive'))).toBe(true);
  await expect(page.locator('#btn-drive')).toBeHidden();
  await doiDongBo(page);
  expect(errors).toEqual([]);
});

test('Tải từ Drive song song: nhiều file cùng lúc, nhanh hơn tải lần lượt, dữ liệu vẫn đủ', async ({ page }) => {
  const DELAY = 400;                                   // giả lập mỗi file mất 0,4 giây
  const errors = await mo(page, 'in');
  await page.route('**/js/cloud.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: makeStub('in', DELAY) }));
  const t0 = Date.now();
  await page.goto('/#/tuan-nay');
  await doiDongBo(page);
  const ms = Date.now() - t0;
  const maxPar = await page.evaluate(() => window.__maxPar);
  const tuanTu = DRIVE_FILES.length * DELAY;           // thời gian tối thiểu nếu tải lần lượt
  console.log(`    ${DRIVE_FILES.length} file, tải song song tối đa ${maxPar}, tổng ${ms} ms (tuần tự ≥ ${tuanTu} ms)`);
  expect(maxPar).toBeGreaterThan(1);
  expect(maxPar).toBeLessThanOrEqual(8);
  expect(ms).toBeLessThan(tuanTu * 0.6);
  const k = await khoa(page);
  for (const n of DRIVE_FILES) expect(k).toContain('f:' + n);
  expect(errors).toEqual([]);
});

test('File thời khóa biểu / Phụ lục III trên Drive thiếu nhãn kind: vẫn nhận theo tên và tải về', async ({ page }) => {
  const errors = await mo(page, 'in');
  await page.route('**/js/cloud.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: makeStub('in', 0, true) }));
  await page.goto('/#/tuan-nay');
  await doiDongBo(page);
  const k = await khoa(page);
  expect(k).toContain('tkb');
  expect(k.filter((x) => x.startsWith('p:'))).toHaveLength(3);
  expect(k.some((x) => /Format/.test(x))).toBe(false);          // file biểu mẫu không bị nhận nhầm
  await expect(page.locator('#acct-msg')).not.toContainText('chưa có');
  expect(errors).toEqual([]);
});

test('Drive chưa có thời khóa biểu / kế hoạch giáo dục: báo rõ thay vì im lặng', async ({ page }) => {
  const errors = await mo(page, 'in');
  await page.route('**/js/cloud.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: makeStub('in').replace("list: async () => nguon,", "list: async () => [],") }));
  await page.goto('/#/tuan-nay');
  await expect.poll(() => khoa(page).then((k) => k.filter((x) => x.startsWith('f:')).length), { timeout: 120000 }).toBe(DRIVE_FILES.length);
  await expect(page.locator('#acct-msg')).toContainText('chưa có thời khóa biểu và kế hoạch giáo dục', { timeout: 30000 });
  expect(errors).toEqual([]);
});
