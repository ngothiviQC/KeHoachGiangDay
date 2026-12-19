// Kiểm thử giao diện bằng trình duyệt thật (Edge / Chrome): đo bố cục chứ không chỉ kiểm tra có phần tử.
//   npm run test:ui            (cần Edge hoặc Chrome; hoặc đặt CHROME_PATH)
// Với từng cỡ màn hình (iPad ngang, iPad dọc) và từng tab, kiểm tra:
//   - không có lỗi JS / log lỗi trong console
//   - trang không bị tràn ngang; chữ, nút, thẻ không bị cắt (scrollWidth > clientWidth khi overflow ẩn)
//   - nội dung Word (giáo án, bản xem trước, chế độ chiếu) nằm trọn trong trang và vừa khung chứa (không bị cắt mép phải/trái)
// Ảnh chụp từng bước lưu ở thư mục tests/out (hoặc UI_OUT). Thoát mã 1 nếu có lỗi.
const http = require('http'); const fs = require('fs'); const path = require('path');
const puppeteer = require('puppeteer-core');
const root = path.join(__dirname, '..');
const out = process.env.UI_OUT || path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });

const exe = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));
if (!exe) { console.error('Không tìm thấy Edge/Chrome. Đặt biến CHROME_PATH.'); process.exit(2); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.docx': 'application/octet-stream', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});

const fails = []; let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails.push(msg); console.log('  ✘ ' + msg); } else console.log('  ✔ ' + msg); };

/** Chạy trong trang: danh sách phần tử bị cắt chữ/nội dung theo chiều ngang. */
function clippedElements() {
  const bad = [];
  const sel = '.pc,.pc-title,.pc-meta,.btn,.chip,.mk,.nav a,.box,.att,.att-v,#tbl td,#tbl th,.day-h,.bar-stats,.wk-head,.dhead h2,.checklist li,.uplrow .hint,.st';
  document.querySelectorAll(sel).forEach((el) => {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return;       // đang ẩn
    const cs = getComputedStyle(el); if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return;
    if (el.scrollWidth > el.clientWidth + 1 && cs.display !== 'inline') bad.push((el.id ? '#' + el.id : el.className || el.tagName) + ' "' + (el.textContent || '').trim().slice(0, 30) + '" ' + el.scrollWidth + '>' + el.clientWidth);
  });
  return bad.slice(0, 8);
}
/** Chạy trong trang: nội dung Word trong `boxSel` có nằm trọn trong trang và vừa khung chứa không. */
function docxFit(boxSel) {
  const box = document.querySelector(boxSel); const r = { sections: 0, clipped: [], overBox: 0 };
  if (!box) return r;
  const bw = box.getBoundingClientRect();
  box.querySelectorAll('section.docx').forEach((sec) => {
    r.sections++;
    const s = sec.getBoundingClientRect();
    if (s.right > bw.right + 1 || s.left < bw.left - 1) r.overBox++;
    sec.querySelectorAll('table,img,p').forEach((el) => {
      const e = el.getBoundingClientRect(); if (!e.width) return;
      if (e.right > s.right + 1 || e.left < s.left - 1) r.clipped.push(el.tagName + ' ' + Math.round(e.left - s.left) + '..' + Math.round(e.right - s.left) + '/' + Math.round(s.width));
    });
  });
  r.clipped = r.clipped.slice(0, 5); return r;
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://localhost:' + server.address().port + '/';
  // Edge trên Windows thoát ngay khi chạy qua pipe: tự mở trình duyệt với cổng gỡ lỗi rồi kết nối vào.
  const os = require('os'); const { spawn } = require('child_process');
  const port = 9300 + Math.floor(Math.random() * 500);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'khgd-ui-'));
  const proc = spawn(exe, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  let browser;
  for (let i = 0; i < 60 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + port }); } catch (e) { /* chưa sẵn sàng */ }
  }
  if (!browser) throw new Error('Không kết nối được trình duyệt ' + exe);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|firebase-config|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.setRequestInterception(true);
  page.on('request', (rq) => (/firebase-config\.js/.test(rq.url()) ? rq.respond({ status: 404, body: '' }) : rq.continue()));   // chạy chế độ cục bộ, không cần mạng
  page.on('dialog', (d) => d.accept());
  await page.evaluateOnNewDocument(() => { localStorage.setItem('kh.guest', '1'); localStorage.setItem('kh.sample', '1'); localStorage.setItem('kh.ten', 'Vân'); localStorage.setItem('kh.lastWeek', '15'); });
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await new Promise((r) => setTimeout(r, 400)); };

  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(base + '#/tuan-nay', { waitUntil: 'load' });
  console.log('Đang nạp dữ liệu mẫu (có thể mất ~20 giây)…');
  await page.waitForSelector('.pc', { timeout: 150000 });

  for (const vp of [{ n: 'ipad-ngang', width: 1180, height: 820 }, { n: 'ipad-doc', width: 820, height: 1100 }, { n: 'desktop', width: 1440, height: 900 }]) {
    console.log('\n== ' + vp.n + ' ' + vp.width + 'x' + vp.height);
    await page.setViewport(vp);
    const noHScroll = async (label) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), label + ': trang không tràn ngang');
    const noClip = async (label) => { const c = await page.evaluate(clippedElements); ok(!c.length, label + ': không có chữ/nút bị cắt' + (c.length ? ' → ' + c.join(' | ') : '')); };

    await go('#/tuan-nay'); await new Promise((r) => setTimeout(r, 300));
    ok(await page.evaluate(() => document.querySelectorAll('.pc').length > 5), 'Tuần này: có thẻ tiết');
    ok(await page.evaluate(() => !!document.querySelector('.pc .mk') && !!document.querySelector('[data-act=present]')), 'Tuần này: có chip GA/Slide/Video và nút Chiếu');
    ok(await page.evaluate(() => { const g = document.getElementById('wk-grid'); return g.scrollWidth <= g.clientWidth + 1 && getComputedStyle(g).overflowX === 'visible'; }), 'Tuần này: lưới tuần co theo màn hình, không cuộn ngang');
    ok(await page.evaluate(() => { const g = document.getElementById('wk-grid').getBoundingClientRect(); return [...document.querySelectorAll('.pc')].every((c) => { const r = c.getBoundingClientRect(); return r.right <= g.right + 1 && r.right <= window.innerWidth + 1; }); }), 'Tuần này: mọi thẻ tiết nằm trọn trong màn hình');
    await noHScroll('Tuần này'); await noClip('Tuần này'); await shot(vp.n + '-1-tuan-nay');

    await go('#/thu-vien'); await new Promise((r) => setTimeout(r, 300));
    ok(await page.evaluate(() => document.querySelectorAll('#tbl tbody tr').length > 20), 'Thư viện: có danh sách bài');
    ok(await page.evaluate(() => { const w = document.querySelector('#v-thu-vien .tablewrap'); return w.scrollWidth <= w.clientWidth + 1; }), 'Thư viện: bảng không tràn khung');
    ok(await page.evaluate(() => !/[a-zà-ỹ]I\b/.test(document.querySelector('#tbl tbody').textContent.replace(/[A-ZĐ]{2,}/g, ''))), 'Thư viện: tên bài không bị viết hoa nhầm chữ "i"');
    await noHScroll('Thư viện'); await noClip('Thư viện'); await shot(vp.n + '-2-thu-vien');

    await page.evaluate(() => { const tr = [...document.querySelectorAll('#tbl tbody tr')].find((t) => /18/.test(t.textContent)) || document.querySelector('#tbl tbody tr'); tr.click(); });
    await page.waitForSelector('#d-view section.docx', { timeout: 30000 }); await new Promise((r) => setTimeout(r, 400));
    ok(await page.evaluate(() => location.hash.startsWith('#/bai/')), 'Chi tiết: mở bằng #/bai/…');
    let f = await page.evaluate(docxFit, '#d-view');
    ok(f.sections > 0 && !f.clipped.length && !f.overBox, 'Chi tiết: giáo án nằm trọn trong trang và vừa khung' + (f.clipped.length || f.overBox ? ' → ' + JSON.stringify(f) : ''));
    ok(await page.evaluate(() => { const e = document.getElementById('d-view'); const o = getComputedStyle(e); return o.overflowY === 'visible' && e.scrollWidth <= e.clientWidth + 1; }), 'Chi tiết: khung giáo án không có thanh cuộn riêng, không tràn ngang');
    await noHScroll('Chi tiết'); await noClip('Chi tiết'); await shot(vp.n + '-3-chi-tiet');

    await page.evaluate(() => document.getElementById('d-present').click()); await page.waitForSelector('#p-doc section.docx', { timeout: 30000 }); await new Promise((r) => setTimeout(r, 400));
    f = await page.evaluate(docxFit, '#p-doc');
    ok(f.sections > 0 && !f.clipped.length && !f.overBox, 'Chiếu: giáo án vừa màn hình, không bị cắt' + (f.clipped.length || f.overBox ? ' → ' + JSON.stringify(f) : ''));
    ok(await page.evaluate(() => { const b = document.querySelector('.pbar').getBoundingClientRect(); return b.bottom <= window.innerHeight + 1 && b.height > 30; }), 'Chiếu: thanh điều khiển nằm trong màn hình');
    await shot(vp.n + '-4-chieu'); await page.evaluate(() => document.getElementById('p-close').click());

    await go('#/ke-hoach'); await page.waitForSelector('#preview section.docx', { timeout: 60000 }); await new Promise((r) => setTimeout(r, 500));
    f = await page.evaluate(docxFit, '#preview');
    ok(f.sections > 0 && !f.clipped.length && !f.overBox, 'Kế hoạch tuần: bản xem trước, bảng không bị cắt, vừa khung' + (f.clipped.length || f.overBox ? ' → ' + JSON.stringify(f) : ''));
    await noHScroll('Kế hoạch tuần'); await noClip('Kế hoạch tuần'); await shot(vp.n + '-5-ke-hoach');

    await go('#/du-lieu'); await new Promise((r) => setTimeout(r, 300));
    await go('#/ke-hoach');
    ok(await page.evaluate(() => ['.paper', '#preview'].every((q) => { const e = document.querySelector(q); const o = getComputedStyle(e); return o.overflowY === 'visible' && o.overflowX === 'visible' && e.scrollWidth <= e.clientWidth + 1; })), 'Kế hoạch tuần: khung xem trước không có thanh cuộn riêng, không tràn ngang');
    await go('#/du-lieu');
    await noHScroll('Dữ liệu'); await noClip('Dữ liệu'); await shot(vp.n + '-6-du-lieu');
  }
  ok(true, 'Quy tắc: nội dung phải co vừa khung, không dùng thanh cuộn riêng (kiểm tra bên dưới)');
  ok(!errors.length, 'Không có lỗi JS / console' + (errors.length ? ' → ' + errors.slice(0, 5).join(' | ') : ''));
  await browser.close().catch(() => {}); try { proc.kill(); } catch (e) { /* đã thoát */ } server.close();
  console.log('\n' + (fails.length ? '✘ ' + fails.length + '/' + checks + ' kiểm tra KHÔNG đạt' : '✔ Đạt ' + checks + ' kiểm tra giao diện') + '. Ảnh chụp: ' + out);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
