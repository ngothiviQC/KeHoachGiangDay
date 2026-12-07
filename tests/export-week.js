// Xuất file Word của 1 tuần bằng dữ liệu mẫu. Chạy: node tests/export-week.js 12 "đường/dẫn/ra.docx"
const fs = require('fs'), path = require('path'); const JSZip = require('jszip'); const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const A = require('../js/auto.js'); const K = require('../js/builder.js'); const DATA = require('../data/lich.js'); const FILES = require('../data/files.js');
const env = { JSZip, DOMParser, XMLSerializer }; const R = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p));
(async () => {
  const w = +process.argv[2]; const outPath = process.argv[3]; const ngay = process.argv[4] || ''; const to = process.argv[5] || '';
  const tkb = A.parseTKB(await A.readTables(env, R('data/mac-dinh/thoi-khoa-bieu.docx')), 'Vân');
  const ppct = { toan: [], hdtn: [], cn: [] };
  for (const f of ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx']) { const r = A.parsePPCT(await A.readTables(env, R('data/mac-dinh', f))); for (const k in r) ppct[k] = ppct[k].concat(r[k]); }
  const catalog = await require('./catalog')(env, FILES);
  const p = A.plan(w, { tkb, ppct, catalog, gv: { ten: 'Ngô Thị Vân', to }, goc: DATA.mauTuan.gocTuan1 }, { ngaySoan: ngay });
  const sources = {}; p.lessons.forEach((l) => { sources[l.key] = R('data/giaoan', l.key); });
  const out = await K.build({ env, template: R('data/template.docx'), lich: { ...p.lich, days: p.lich.days.map((d) => ({ ...d, sang: d.sang.map(({ key, ...r }) => r), chieu: d.chieu.map(({ key, ...r }) => r) })) }, lessons: p.lessons, sources });
  fs.writeFileSync(outPath, out); console.log('Đã ghi', outPath, Math.round(out.length / 1024) + 'KB | giáo án:', p.lessons.map((l) => l.name).join(' ; '), '| cảnh báo:', p.notes.join(' / '));
})().catch((e) => { console.error(e); process.exit(1); });
