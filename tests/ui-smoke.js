// Thử giao diện bằng jsdom:  node tests/ui-smoke.js <thư mục giáo án> <biểu mẫu> <tuần> <file ra>
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const vc = new VirtualConsole(); ['log','error','warn','info'].forEach((k) => vc.on(k, (...a) => console.log('[page '+k+']', ...a))); vc.on('jsdomError', (e) => console.log('[jsdomError]', e.message));
const { indexedDB, IDBKeyRange } = require('fake-indexeddb');
(async () => {
  const [dir, tpl, week, out] = process.argv.slice(2);
  const dom = await JSDOM.fromFile(path.join(__dirname, '../index.html'), {
    virtualConsole: vc, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { const mem = {}; Object.defineProperty(w, 'localStorage', { value: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } } }); Object.defineProperty(w, 'JSZip', { get: () => require('jszip'), set: () => {}, configurable: true }); w.indexedDB = indexedDB; w.IDBKeyRange = IDBKeyRange; w.confirm = () => true; w.URL.createObjectURL = (b) => { w.__blob = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {}; },
  });
  const w = dom.window; const d = w.document;
  w.addEventListener('error', (e) => console.error('PAGE ERROR', e.message));
  await new Promise((r) => w.addEventListener('load', r));
  await new Promise((r) => setTimeout(r, 300));
  const toFile = (p) => { const b = fs.readFileSync(p); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); const f = new w.File([ab], path.basename(p), {}); f.arrayBuffer = () => Promise.resolve(ab); return f; };
  const setFiles = (id, files) => { const el = d.getElementById(id); Object.defineProperty(el, 'files', { value: files, configurable: true }); el.dispatchEvent(new w.Event('change')); };
  setFiles('in-template', [toFile(tpl)]);
  const all = []; (function walk(x) { for (const f of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, f.name); if (f.isDirectory()) walk(p); else all.push(p); } })(dir);
  setFiles('in-folder', all.map(toFile));
  await new Promise((r) => setTimeout(r, 4000));
  console.log('trạng thái:', d.getElementById('st-template').textContent, '|', d.getElementById('st-files').textContent);
  const sel = d.getElementById('sel-week'); sel.value = week; sel.dispatchEvent(new w.Event('change'));
  await new Promise((r) => setTimeout(r, 6000));
  console.log('số hàng bảng:', d.querySelectorAll('#tbl-lich tr').length, '| giáo án:', [...d.querySelectorAll('.lesson h3')].map((h) => h.textContent).join(' ; '));
  console.log('selects:', [...d.querySelectorAll('#tbl-lich select')].map((x) => x.value.slice(0,25)).filter(Boolean).join(' | '));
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
