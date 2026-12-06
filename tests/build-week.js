// Chạy thử trong Node:  node tests/build-week.js 15 "<thư mục giáo án>" "<file biểu mẫu>" out.docx
const fs = require('fs'), path = require('path');
const JSZip = require('jszip');
let DOMParser, XMLSerializer;
if (process.env.DOM === 'jsdom') { const w = new (require('jsdom').JSDOM)('').window; DOMParser = w.DOMParser; XMLSerializer = w.XMLSerializer; }
else ({ DOMParser, XMLSerializer } = require('@xmldom/xmldom'));
const KHGD = require('../js/builder.js');
const core = require('../js/plan.js');
(async () => {
  const [week, dir, tpl, out] = process.argv.slice(2);
  const data = require('../data/lich.js');
  const files = {};
  (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.docx$/i.test(f.name) && !f.name.startsWith('~$')) files[p] = f.name; } })(dir);
  const catalog = Object.entries(files).map(([p, n]) => ({ key: p, name: n }));
  const { lich, lessons } = core.planWeek(data, +week, catalog);
  const sources = {};
  for (const l of lessons) sources[l.key] = fs.readFileSync(l.key);
  const buf = await KHGD.build({ env: { JSZip, DOMParser, XMLSerializer }, template: fs.readFileSync(tpl), lich, lessons, sources });
  fs.writeFileSync(out, buf);
  console.log('đã ghi', out, buf.length, 'bytes;', lessons.length, 'giáo án');
})().catch((e) => { console.error(e); process.exit(1); });
