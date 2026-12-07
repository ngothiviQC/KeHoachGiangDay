// Dựng danh sách giáo án (kèm tiêu đề từng bài trong file) cho các bài thử. Dùng: await require('./catalog')(env, FILES)
const fs = require('fs'), path = require('path');
const K = require('../js/builder.js'); const P = require('../js/plan.js');
module.exports = async (env, FILES) => {
  const out = [];
  for (const n of FILES) {
    const c = { key: n, name: n };
    if (P.parseName(n).mon === 'Toán') { try { c.sections = (await K.inspectSource(env, fs.readFileSync(path.join(__dirname, '../data/giaoan', n)))).sections; } catch (e) { c.sections = []; } }
    out.push(c);
  }
  return out;
};
