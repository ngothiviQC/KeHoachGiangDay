// So sánh kết quả tự động với lịch tuần 14, 15 đã soạn tay (tests/ref-tuan.json)
const fs = require('fs'); const path = require('path'); const JSZip = require('jszip'); const { DOMParser } = require('@xmldom/xmldom');
const A = require('../js/auto.js'); const DATA = require('../data/lich.js'); const FILES = require('../data/files.js');
const ref = require('./ref-tuan.json');
const env = { JSZip, DOMParser, XMLSerializer: require('@xmldom/xmldom').XMLSerializer };
const rd = (f) => fs.readFileSync(path.join(__dirname, '../data/mac-dinh', f));
(async () => {
  const gv = { ten: 'Vân', to: 'Tổ Tự Nhiên' };
  const tkb = A.parseTKB(await A.readTables(env, rd('thoi-khoa-bieu.docx')), gv.ten);
  console.log('lớp chủ nhiệm:', tkb.chuNhiem, '| môn khác:', JSON.stringify(tkb.khac));
  const ppct = { toan: [], hdtn: [], cn: [] };
  for (const f of ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx']) { const r = A.parsePPCT(await A.readTables(env, rd(f))); for (const k in r) ppct[k] = ppct[k].concat(r[k]); }
  const catalog = await require('./catalog')(env, FILES);
  let diff = 0;
  for (const w of (process.argv[2] ? [+process.argv[2]] : [14, 15])) {
    const out = A.plan(w, { tkb, ppct, catalog, gv, goc: DATA.mauTuan.gocTuan1 });
    if (process.argv[2]) { out.lich.days.forEach((d) => ['sang', 'chieu'].forEach((b) => d[b].forEach((r) => console.log(d.thu, b, r.mon, r.tiet, r.lop, r.ppct, (r.bai || '').slice(0, 40))))); console.log(out.notes); continue; }
    console.log('Tuần', w, 'ghi chú:', out.notes, '| giáo án:', out.lessons.map((l) => l.mode + ':' + l.key).join(' ; '));
    out.lich.days.forEach((d, i) => ['sang', 'chieu'].forEach((b) => {
      const f = (r) => ['mon', 'tiet', 'lop', 'ppct', 'bai', 'dd'].map((k) => r[k] || '').join('|');
      const a = d[b].map(f); const e = ref[w].days[i][b].map(f);
      if (JSON.stringify(a) !== JSON.stringify(e)) { diff++; console.log(' KHÁC', w, d.thu, b, '\n   auto:', a, '\n   mẫu :', e); }
    }));
  }
  console.log('Số buổi khác mẫu:', diff);
})().catch((e) => { console.error(e); process.exit(1); });
