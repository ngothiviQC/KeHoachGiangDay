// Dựng thử file của mọi tuần (1-35) bằng dữ liệu mẫu, báo lỗi và số cảnh báo. Chạy: node tests/all-weeks.js
const fs = require('fs'), path = require('path'); const JSZip = require('jszip'); const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const A = require('../js/auto.js'); const K = require('../js/builder.js'); const DATA = require('../data/lich.js'); const FILES = require('../data/files.js');
const env = { JSZip, DOMParser, XMLSerializer }; const R = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p));
(async () => {
  const tkb = A.parseTKB(await A.readTables(env, R('data/mac-dinh/thoi-khoa-bieu.docx')), 'Vân');
  const ppct = { toan: [], hdtn: [], cn: [] };
  for (const f of ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx']) { const r = A.parsePPCT(await A.readTables(env, R('data/mac-dinh', f))); for (const k in r) ppct[k] = ppct[k].concat(r[k]); }
  const catalog = await require('./catalog')(env, FILES); const tpl = R('data/template.docx');
  let bad = 0;
  for (let w = 1; w <= 35; w++) {
    const p = A.plan(w, { tkb, ppct, catalog, gv: { ten: 'Ngô Thị Vân', to: '' }, goc: DATA.mauTuan.gocTuan1 });
    const rows = []; p.lich.days.forEach((d) => ['sang', 'chieu'].forEach((b) => d[b].forEach((r) => rows.push(r))));
    const blanks = rows.filter((r) => ['Toán', 'HĐTNHN', 'Công nghệ'].includes(r.mon) && !r.bai).length;
    const sources = {}; p.lessons.forEach((l) => { sources[l.key] = R('data/giaoan', l.key); });
    let st = 'OK';
    try { const out = await K.build({ env, template: tpl, lich: { ...p.lich, days: p.lich.days.map((d) => ({ ...d, sang: d.sang.map(({ key, ...r }) => r), chieu: d.chieu.map(({ key, ...r }) => r) })) }, lessons: p.lessons, sources }); if (process.env.SAVE) fs.writeFileSync(path.join(process.env.SAVE, 'w' + w + '.docx'), Buffer.from(out)); st = 'OK ' + Math.round(out.byteLength / 1024) + 'KB'; }
    catch (e) { st = 'LỖI: ' + e.message; bad++; }
    console.log('tuần ' + String(w).padStart(2), '| tiết:', rows.length, '| tiết thiếu bài:', blanks, '| giáo án:', p.lessons.length, '| cảnh báo:', p.notes.length, '|', st);
  }
  console.log(bad ? bad + ' tuần LỖI' : 'Không tuần nào lỗi khi dựng file');
  if (bad) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
