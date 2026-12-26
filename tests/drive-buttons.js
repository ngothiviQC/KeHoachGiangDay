// Kiểm thử các nút liên quan Google Drive / tài khoản bằng trình duyệt thật, KHÔNG cần đăng nhập Google:
// thay js/cloud.js bằng bản giả (Drive nằm trong bộ nhớ, dữ liệu lấy từ data/giaoan) rồi bấm từng nút.
//   npm run test:drive
// Kiểm tra: Đăng nhập, Kết nối Google Drive, Đồng bộ, Nhận file kéo tay, Chọn từ Drive, Gửi cấu trúc Drive,
// Lưu vào Drive, Xoá dữ liệu đã tải, Đăng xuất. Chỉ chứng minh phần giao diện + logic của trang gọi đúng; không thay cho thử với Google thật.
const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');
const root = path.join(__dirname, '..');
const out = process.env.UI_OUT || path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const exe = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));
if (!exe) { console.error('Không tìm thấy Edge/Chrome. Đặt biến CHROME_PATH.'); process.exit(2); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});

// Bản giả của js/cloud.js: cùng tên hàm, Drive là mảng trong bộ nhớ; mọi lời gọi ghi vào window.__log.
const DRIVE_FILES = fs.readdirSync(path.join(root, 'data', 'giaoan')).filter((n) => /\.docx$/i.test(n));   // toàn bộ giáo án mẫu của repo
const STUB = `
const S = { state: 'in', drive: true };
window.__log = [];
const L = (n, ...a) => { window.__log.push(n); window.__args = window.__args || {}; window.__args[n] = a; };
class DriveAuthError extends Error {}
const emit = () => document.dispatchEvent(new CustomEvent('kh-cloud', { detail: status() }));
const status = () => ({ state: S.state, user: S.state === 'in' ? { uid: 'u1', name: 'Giáo viên thử', email: 't@example.test' } : null, drive: S.drive });
const files = ${JSON.stringify(DRIVE_FILES)}.map((name, i) => ({ id: 'd' + i, name, dir: '', modifiedTime: '2026-01-0' + (i + 1) + 'T00:00:00Z', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
const nguon = [
  { id: 'n0', name: 'thoi-khoa-bieu.docx', url: '/data/mac-dinh/thoi-khoa-bieu.docx', modifiedTime: '2026-01-01T00:00:00Z', appProperties: { kind: 'tkb' } },
  ...['ke-hoach-toan-7', 'ke-hoach-hdtn-7', 'ke-hoach-cong-nghe-6'].map((n, i) => ({ id: 'n' + (i + 1), name: n + '.docx', url: '/data/mac-dinh/' + n + '.docx', modifiedTime: '2026-01-01T00:00:00Z', appProperties: { kind: 'ppct' } })),
];
const api_ = {
  status, DriveAuthError, SUB: {},
  signIn: async () => { L('signIn'); S.state = 'in'; S.drive = true; emit(); },
  connectDrive: async () => { L('connectDrive'); S.drive = true; emit(); },
  signOut: async () => { L('signOut'); S.state = 'out'; S.drive = false; emit(); },
  ensureFolders: async () => ({ root: 'r', giaoan: 'g', nguon: 'n', slide: 's', kehoach: 'k' }),
  listTree: async () => { L('listTree'); return files; },
  list: async () => nguon,
  download: async (id) => { L('download'); const f = files.concat(nguon).find((x) => x.id === id); return (await fetch(f.url || '/data/giaoan/' + encodeURIComponent(f.name))).arrayBuffer(); },
  upload: async (sub, name) => { L('upload:' + sub); return { id: 'up-' + name, modifiedTime: '2026-02-01T00:00:00Z' }; },
  trash: async (id) => { L('trash:' + id); },
  folderLink: async () => 'https://drive.example.test/folder',
  getProfile: async () => ({ ten: 'Vân' }), saveProfile: async () => {},
  listLessons: async () => new Map(), saveLesson: async () => {}, lessonId: (k) => 'l-' + k,
  scanDriveTree: async () => { L('scanDriveTree'); return [{ path: 'KeHoachGiangDay/giaoan', folder: true, mine: true }]; },
  saveDebug: async (text, n) => { L('saveDebug'); window.__debugText = text; },
  pick: async () => { L('pick'); return []; }, children: async () => [], isFolder: (x) => !!x.folder,
  adoptManualFiles: async (say) => { L('adoptManualFiles'); say('thử'); return { copied: 2, trashed: 0, failed: [], oldDoc: [] }; },
  syncSlides: async () => { L('syncSlides'); return { linked: 0, unmatched: [] }; }, matchSlides: () => ({ links: [], unmatched: [] }),
};
window.KHCloud = api_;
window.__set = (state, drive) => { S.state = state; S.drive = drive; emit(); };
emit();
`;

const fails = []; let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails.push(msg); console.log('  ✘ ' + msg); } else console.log('  ✔ ' + msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://localhost:' + server.address().port + '/';
  const port = 9800 + Math.floor(Math.random() * 500);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'khgd-drive-'));
  const proc = spawn(exe, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  let browser;
  for (let i = 0; i < 60 && !browser; i++) { await sleep(500); try { browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + port }); } catch (e) { /* chưa sẵn sàng */ } }
  if (!browser) throw new Error('Không kết nối được trình duyệt ' + exe);
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
  const errors = []; const dialogs = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|firebase-config|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.setRequestInterception(true);
  page.on('request', (rq) => {
    if (/firebase-config\.js/.test(rq.url())) rq.respond({ status: 404, body: '' });
    else if (/\/js\/cloud\.js/.test(rq.url())) rq.respond({ status: 200, contentType: 'text/javascript', body: STUB });
    else rq.continue();
  });
  page.on('dialog', (d) => { dialogs.push(d.message().split('\n')[0]); d.accept(); });
  await page.evaluateOnNewDocument(() => { localStorage.setItem('kh.ten', 'Vân'); localStorage.setItem('kh.lastWeek', '15'); });   // không bật dữ liệu mẫu: dữ liệu chỉ đến từ "Drive"
  const log = () => page.evaluate(() => window.__log.slice());
  const count = async (name) => (await log()).filter((x) => x === name).length;
  const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await sleep(400); };
  const hidden = (id) => page.evaluate((i) => { const e = document.getElementById(i); return !e || e.hidden || !e.offsetParent; }, id);
  const click = async (id) => { await page.evaluate((i) => document.getElementById(i).click(), id); };
  const waitLog = async (name, n = 1) => { for (let i = 0; i < 80; i++) { if ((await count(name)) >= n) return true; await sleep(250); } return false; };
  const idbKeys = () => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('khgd'); r.onsuccess = () => { const db = r.result; const q = db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result.map(String)); }; r.onerror = () => res([]); }));

  await page.goto(base + '#/tuan-nay', { waitUntil: 'load' });
  await sleep(2500);

  console.log('\n== Đã đăng nhập, chưa cấp quyền Drive');
  await page.evaluate(() => window.__set('in', false)); await sleep(300);
  ok(!(await hidden('btn-drive')), 'Hiện nút "Kết nối Google Drive" trên thanh cảnh báo');
  await go('#/du-lieu');
  ok((await hidden('btn-sync')) && (await hidden('btn-adopt')), 'Nút Đồng bộ / Nhận file kéo tay ẩn khi chưa có quyền Drive');
  await click('btn-drive');
  ok(await waitLog('connectDrive'), 'Bấm "Kết nối Google Drive" → gọi connectDrive');
  await sleep(300);
  ok((await hidden('btn-drive')) && !(await hidden('btn-sync')), 'Sau khi kết nối: thanh cảnh báo ẩn, nút Đồng bộ hiện');

  console.log('\n== Tab Dữ liệu');
  ok(await waitLog('listTree'), 'Tự đồng bộ khi có quyền Drive (listTree được gọi)');
  let k1 = [];
  for (let i = 0; i < 120; i++) { k1 = await idbKeys(); if (k1.includes('tkb') && k1.filter((k) => k.startsWith('f:')).length >= DRIVE_FILES.length) break; await sleep(500); }
  await sleep(1500);   // cho đồng bộ tự động chạy xong (cờ syncing) trước khi bấm tay
  ok(DRIVE_FILES.every((n) => k1.includes('f:' + n)) , 'Đồng bộ tự động: cả ' + DRIVE_FILES.length + ' giáo án từ Drive đã nằm trong máy');
  ok(k1.includes('tkb') && k1.some((k) => k.startsWith('p:')), 'Đồng bộ lấy cả thời khóa biểu và kế hoạch giảng dạy');
  for (let i = 0; i < 80 && !/Đã đồng bộ|khớp/.test(await page.evaluate(() => document.getElementById('acct-msg').textContent)); i++) await sleep(250);
  console.log('    (trạng thái: ' + (await page.evaluate(() => document.getElementById('acct-msg').textContent)).trim() + ')');
  const before = await count('listTree');
  // trang bỏ qua lần bấm khi đang đồng bộ/đọc lại dữ liệu: bấm lại như người dùng cho tới khi chạy
  for (let i = 0; i < 40 && (await count('listTree')) < before + 1; i++) { await click('btn-sync'); await sleep(1000); }
  ok((await count('listTree')) >= before + 1, 'Bấm "Đồng bộ" → đồng bộ lại (listTree gọi thêm)');
  ok((await count('adoptManualFiles')) >= 1, 'Đồng bộ có nhận file kéo tay (adoptManualFiles)');
  const a0 = await count('adoptManualFiles');
  await click('btn-adopt');
  ok(await waitLog('adoptManualFiles', a0 + 1), 'Bấm "Nhận file kéo tay" → gọi adoptManualFiles');
  for (let i = 0; i < 60 && !dialogs.some((d) => /Đã chuyển 2 file/.test(d)); i++) await sleep(250);
  ok(dialogs.some((d) => /Chuyển giáo án/.test(d)) && dialogs.some((d) => /Đã chuyển 2 file/.test(d)), 'Nhận file kéo tay: hiện hỏi xác nhận và thông báo "Đã chuyển 2 file"');
  await click('btn-debug');
  ok(await waitLog('saveDebug'), 'Bấm "Gửi cấu trúc Drive" → gọi saveDebug');
  ok(await page.evaluate(() => /Drive: \d+ mục/.test(window.__debugText || '')), 'Báo cáo cấu trúc Drive có nội dung');
  await page.screenshot({ path: path.join(out, 'drive-1-du-lieu.png') });

  console.log('\n== Tab Thư viện bài dạy');
  await go('#/thu-vien');
  for (let i = 0; i < 40 && !(await page.evaluate(() => document.querySelectorAll('#v-thu-vien tbody tr').length > 0)); i++) await sleep(250);
  ok(await page.evaluate(() => document.querySelectorAll('#v-thu-vien tbody tr').length > 0), 'Thư viện hiện giáo án vừa đồng bộ từ Drive');
  ok(!(await hidden('btn-pick')), 'Nút "Chọn từ Drive" hiện');
  await click('btn-pick');
  ok(await waitLog('pick'), 'Bấm "Chọn từ Drive" → mở bộ chọn (pick) của Google');
  ok(dialogs.some((d) => /Lấy giáo án có sẵn/.test(d)), 'Chọn từ Drive: hiện hướng dẫn xác nhận');
  await page.screenshot({ path: path.join(out, 'drive-2-thu-vien.png') });

  console.log('\n== Tab Kế hoạch tuần');
  await go('#/ke-hoach'); await sleep(1500);
  ok(!(await hidden('btn-save-drive')), 'Nút "Lưu vào Drive" hiện khi đã kết nối');
  await page.evaluate(() => { window.__log.length = 0; });
  await click('btn-save-drive'); for (let i = 0; i < 80 && !(await log()).includes('upload:kehoach'); i++) await sleep(250); await sleep(300);   // chờ dựng file xong (máy chậm có thể mất >2,5 s)
  const lg = await log();
  const saved = lg.includes('upload:kehoach');
  const msg = await page.evaluate(() => document.getElementById('st-export').textContent);
  console.log('    (thông báo: ' + msg.trim().slice(0, 120) + ')');
  ok(saved && /Đã lưu/.test(msg), 'Bấm "Lưu vào Drive" → tải file kế hoạch lên Drive (upload kehoach) và báo "Đã lưu"');

  console.log('\n== Xoá dữ liệu đã tải (có kết nối Drive)');
  await go('#/du-lieu');
  await page.evaluate(() => { window.__log.length = 0; });
  await click('btn-clear'); await sleep(1500);
  const k2 = (await idbKeys()).filter((k) => k.startsWith('f:'));
  ok(k2.length === 0, 'Sau "Xoá dữ liệu đã tải": không còn giáo án trong máy (' + k2.length + ')');
  ok((await count('trash:d0')) === 1 && (await count('trash:d' + (DRIVE_FILES.length - 1))) === 1, 'Các file đó được chuyển vào Thùng rác trên Drive');

  console.log('\n== Tài khoản');
  await page.evaluate(() => document.getElementById('btn-avatar').click()); await sleep(200);
  ok(!(await hidden('btn-logout')), 'Menu avatar hiện "Đăng xuất"');
  await click('btn-logout');
  ok(await waitLog('signOut'), 'Bấm "Đăng xuất" → gọi signOut (sau xác nhận)');
  await sleep(500);
  ok((await hidden('btn-sync')) && (await hidden('btn-adopt')) && (await hidden('btn-debug')), 'Sau đăng xuất: các nút Drive ẩn');
  ok(!(await hidden('btn-login')) || !(await hidden('login-go')), 'Sau đăng xuất: có nút Đăng nhập');
  await page.evaluate(() => { const b = document.getElementById('btn-login'); const g = document.getElementById('login-go'); (b && b.offsetParent ? b : g).click(); });
  ok(await waitLog('signIn'), 'Bấm "Đăng nhập" → gọi signIn');
  await sleep(500);
  ok(await page.evaluate(() => !document.getElementById('app').hidden && document.getElementById('login').hidden), 'Sau đăng nhập lại vào được ứng dụng (màn đăng nhập ẩn)');

  ok(!errors.length, 'Không có lỗi JS / console' + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\n' + (fails.length ? '✘ ' + fails.length + '/' + checks + ' kiểm tra lỗi:\n  - ' + fails.join('\n  - ') : '✔ Đạt ' + checks + ' kiểm tra nút Drive (Drive giả trong bộ nhớ)'));
  await browser.close().catch(() => {}); proc.kill(); server.close();
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); try { server.close(); } catch (x) { /* bỏ qua */ } process.exit(1); });
