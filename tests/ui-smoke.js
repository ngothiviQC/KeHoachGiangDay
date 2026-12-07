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
  if (process.env.BAD) { // dữ liệu sai: nạp biểu mẫu làm "thời khóa biểu"
    await new Promise((res, rej) => { const rq = indexedDB.open('khgd', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('kv'); rq.onsuccess = () => { const t = rq.result.transaction('kv', 'readwrite'); const b = fs.readFileSync(path.join(root, 'data/template.docx')); t.objectStore('kv').put({ name: 'sai.docx', buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }, 'tkb'); t.oncomplete = () => { rq.result.close(); res(); }; }; rq.onerror = () => rej(rq.error); });
  }
  const dom = await JSDOM.fromFile(path.join(root, 'index.html'), {
    virtualConsole: vc, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = {}; const mk = () => ({ getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } });
      Object.defineProperty(w, 'localStorage', { value: mk() }); Object.defineProperty(w, 'sessionStorage', { value: mk() });
      Object.defineProperty(w, 'JSZip', { get: () => require('jszip'), set: () => {}, configurable: true });
      w.indexedDB = indexedDB; w.IDBKeyRange = IDBKeyRange; w.confirm = () => true; w.File = w.File; w.alert = (m) => console.log('[alert]', String(m).split(String.fromCharCode(10)).join(' / '));
      w.fetch = async (u) => { const p = path.join(root, decodeURIComponent(u)); if (!fs.existsSync(p)) return { ok: false, status: 404 }; const b = fs.readFileSync(p); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return { ok: true, status: 200, arrayBuffer: async () => ab }; };
      w.URL.createObjectURL = (b) => { w.__blob = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
    },
  });
  const w = dom.window; const d = w.document;
  await new Promise((r) => w.addEventListener('load', r));
  await new Promise((r) => setTimeout(r, 500));
  const ev = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const upload = async (id, files) => { // giả lập chọn file
    const input = d.getElementById(id);
    const fl = files.map((f) => new w.File([fs.readFileSync(f)], path.basename(f)));
    Object.defineProperty(input, 'files', { value: fl, configurable: true }); ev(input, 'change'); await wait(800); for (let i = 0; i < 80 && /Đang/.test(d.getElementById('st-ga').textContent + d.getElementById('checklist').textContent); i++) await wait(500); await wait(id === 'in-folder' || id === 'in-files' ? 12000 : 1500);
  };
  const status = () => ['st-tkb', 'st-ppct', 'st-ga'].map((i) => i.replace('st-', '') + ': ' + d.getElementById(i).textContent).join(' | ');
  console.log('1) chưa nạp gì:', status());
  d.getElementById('btn-export').click(); await wait(300);
  console.log('   bấm xuất ->', d.getElementById('st-export').textContent);
  const sel = d.getElementById('sel-week'); sel.value = week; ev(sel, 'change');
  if (process.env.UPLOAD) {
    const D = path.join(root, 'data'); const G = path.join(D, 'giaoan'); const M = path.join(D, 'mac-dinh');
    await upload('in-tkb-f', [path.join(M, 'thoi-khoa-bieu.docx'), path.join(M, 'ke-hoach-toan-7.docx')]);
    d.getElementById('in-ten').value = 'Ngô Thị Vân'; ev(d.getElementById('in-ten'), 'input');
    await upload('in-ppct-f', ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx', 'thoi-khoa-bieu.docx'].map((f) => path.join(M, f)));
    console.log('2) nạp thiếu giáo án:', status());
    d.getElementById('btn-export').click(); await wait(300);
    console.log('   bấm xuất ->', d.getElementById('st-export').textContent);
    await upload('in-folder', fs.readdirSync(G).filter((f) => /\.docx$/.test(f)).map((f) => path.join(G, f)));
  } else {
    d.getElementById('in-ten').value = 'Ngô Thị Vân'; ev(d.getElementById('in-ten'), 'input');
    d.getElementById('btn-sample').click(); for (let i = 0; i < 240 && !/✓/.test(d.getElementById('st-ga').textContent); i++) await wait(500); await wait(1500);
  }
  console.log('3) đủ dữ liệu:', status());
  console.log('   ', [...d.querySelectorAll('#checklist li')].map((x) => x.textContent).join(' / '));
  await wait(1500);
  console.log('   tuần:', [...d.querySelectorAll('#notes li')].map((x) => x.textContent).join(' | '));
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
