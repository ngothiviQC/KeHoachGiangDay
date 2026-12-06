// Thử giao diện bằng jsdom:  node tests/ui-smoke.js <tuần> <file ra> [họ tên] [trường]
// (fetch được thay bằng đọc thẳng thư mục web/; JSZip dùng bản Node vì jsdom thiếu TextDecoder)
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { indexedDB, IDBKeyRange } = require('fake-indexeddb');
const vc = new VirtualConsole();
['log', 'error', 'warn', 'info'].forEach((k) => vc.on(k, (...a) => console.log('[page ' + k + ']', ...a)));
vc.on('jsdomError', (e) => { if (!/navigation/.test(e.message)) console.log('[jsdomError]', e.message); });
(async () => {
  const [week, out, ten, truong] = process.argv.slice(2);
  const root = path.join(__dirname, '..');
  const dom = await JSDOM.fromFile(path.join(root, 'index.html'), {
    virtualConsole: vc, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = {}; const mk = () => ({ getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } });
      Object.defineProperty(w, 'localStorage', { value: mk() }); Object.defineProperty(w, 'sessionStorage', { value: mk() });
      Object.defineProperty(w, 'JSZip', { get: () => require('jszip'), set: () => {}, configurable: true });
      w.indexedDB = indexedDB; w.IDBKeyRange = IDBKeyRange; w.confirm = () => true;
      w.fetch = async (u) => { const p = path.join(root, decodeURIComponent(u)); if (!fs.existsSync(p)) return { ok: false, status: 404 }; const b = fs.readFileSync(p); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return { ok: true, status: 200, arrayBuffer: async () => ab }; };
      w.URL.createObjectURL = (b) => { w.__blob = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
    },
  });
  const w = dom.window; const d = w.document;
  await new Promise((r) => w.addEventListener('load', r));
  await new Promise((r) => setTimeout(r, 500));
  const login = (t, s) => { d.getElementById('lg-ten').value = t; d.getElementById('lg-truong').value = s; d.getElementById('login-form').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  login('Nguyễn Văn Sai', 'THCS Lơ Ku');
  console.log('đăng nhập sai ->', d.getElementById('lg-msg').textContent, '| app ẩn:', d.getElementById('app').hidden);
  login(ten || 'ngô  thị vân', truong || 'Trường THCS Lơ Ku');
  console.log('đăng nhập đúng -> app ẩn:', d.getElementById('app').hidden, '|', d.getElementById('who').textContent);
  await new Promise((r) => setTimeout(r, 500));
  console.log(d.getElementById('st-files').textContent);
  const sel = d.getElementById('sel-week'); sel.value = week; sel.dispatchEvent(new w.Event('change'));
  await new Promise((r) => setTimeout(r, 4000));
  console.log('số hàng bảng:', d.querySelectorAll('#tbl-lich tr').length, '| giáo án:', [...d.querySelectorAll('.lesson h3')].map((h) => h.firstChild.textContent).join(' ; '));
  d.getElementById('in-soan').value = '2026-12-06'; d.getElementById('in-soan').dispatchEvent(new w.Event('change'));
  d.getElementById('btn-export').click();
  for (let i = 0; i < 60 && !w.__blob; i++) await new Promise((r) => setTimeout(r, 500));
  console.log('xuất:', d.getElementById('st-export').textContent);
  if (w.__blob) {
    const ab = await new Promise((res) => { const fr = new w.FileReader(); fr.onload = () => res(fr.result); fr.readAsArrayBuffer(w.__blob); });
    fs.writeFileSync(out, Buffer.from(ab)); console.log('đã ghi', out, ab.byteLength);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
