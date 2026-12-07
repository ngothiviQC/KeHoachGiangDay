// In ra giáo án được chọn mỗi tuần (để so sánh trước/sau khi đổi cách ghép). Chạy: node tests/snap-lessons.js
const fs = require('fs'), path = require('path'); const JSZip = require('jszip'); const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const A = require('../js/auto.js'); const DATA = require('../data/lich.js'); const FILES = require('../data/files.js');
const env = { JSZip, DOMParser, XMLSerializer }; const R = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p));
(async () => {
  const tkb = A.parseTKB(await A.readTables(env, R('data/mac-dinh/thoi-khoa-bieu.docx')), 'Vân');
  const ppct = { toan: [], hdtn: [], cn: [] };
  for (const f of ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx']) { const r = A.parsePPCT(await A.readTables(env, R('data/mac-dinh', f))); for (const k in r) ppct[k] = ppct[k].concat(r[k]); }
  const catalog = await require('./catalog')(env, FILES);
  for (let w = 1; w <= 35; w++) {
    const p = A.plan(w, { tkb, ppct, catalog, gv: { ten: 'Ngô Thị Vân', to: '' }, goc: DATA.mauTuan.gocTuan1 });
    console.log('T' + w, p.lessons.map((l) => l.mode + (l.sentWeek ? l.sentWeek : '') + ':' + l.key + (l.secs ? '[' + l.secs.map((s) => s.i + s.mode + (s.sentWeek || '')).join(',') + ']' : '')).join(' ; '), '| notes:', p.notes.join(' / '));
  }
})();
