// So sánh kết quả tự động với lịch tuần 14, 15 đã soạn tay (tests/ref-tuan.json)
const fs = require('fs'); const path = require('path'); const JSZip = require('jszip'); const { DOMParser } = require('@xmldom/xmldom');
const A = require('../js/auto.js'); const P = require('../js/plan.js'); const DATA = require('../data/lich.js'); const FILES = require('../data/files.js');
const ref = require('./ref-tuan.json');
const env = { JSZip, DOMParser };
const rd = (f) => fs.readFileSync(path.join(__dirname, '../data/mac-dinh', f));
(async () => {
  const gv = DATA.giaoVienDuocPhep[0];
  const tkb = A.parseTKB(await A.readTables(env, rd('thoi-khoa-bieu.docx')), gv);
  const ppct = { toan: [], hdtn: [], cn: [] };
  for (const f of ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx']) { const r = A.parsePPCT(await A.readTables(env, rd(f))); for (const k in r) ppct[k] = ppct[k].concat(r[k]); }
  console.log('PPCT:', ppct.toan.length, ppct.hdtn.length, ppct.cn.length);
  const catalog = FILES.map((n) => ({ key: n, name: n }));
  let diff = 0;
  for (const w of [14, 15]) {
    const out = A.plan(w, { tkb, ppct, catalog, gv, goc: DATA.mauTuan.gocTuan1 }); if (process.env.DBG) console.log(JSON.stringify(out.lessons[0]));
    console.log('Tuần', w, 'ghi chú:', out.notes, '| lessons:', out.lessons.map((l) => l.mode + ':' + l.key + ' ' + l.timeLine).join(' ; '));
    out.lich.days.forEach((d, i) => ['sang', 'chieu'].forEach((b) => {
      const a = d[b].map((r) => ['mon', 'tiet', 'lop', 'ppct', 'bai', 'dd'].map((k) => r[k] || '').join('|'));
      const e = ref[w].days[i][b].map((r) => ['mon', 'tiet', 'lop', 'ppct', 'bai', 'dd'].map((k) => r[k] || '').join('|'));
      if (JSON.stringify(a) !== JSON.stringify(e)) { diff++; console.log(' KHÁC', w, d.thu, b, '\n   auto:', a, '\n   mẫu :', e); }
    }));
  }
  console.log('Số buổi khác mẫu:', diff);
})().catch((e) => { console.error(e); process.exit(1); });
