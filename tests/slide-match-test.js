// Kiểm thử mock cho việc ghép slide với giáo án (matchSlides trong js/cloud.js): không cần mạng, Drive hay Firebase.
const assert = require('assert');
// cloud.js là module ES gắn vào window/document khi nạp: dựng sẵn các đối tượng giả
global.window = {}; global.document = { dispatchEvent() {} }; global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const slide = (name, dir, extra) => Object.assign({ id: 's' + name + dir, name, dir: dir || '', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }, extra);
const ga = (name, dir) => ({ id: 'g' + name + dir, name, dir: dir || '' });

(async () => {
  const { matchSlides, lessonId } = await import('../js/cloud.js');
  const giaoan = [
    ga('Bài 7. Trang phục trong đời sống.docx', 'Công nghệ 6'),
    ga('Bài 1. Số tự nhiên.docx', 'TOÁN 6'),
    ga('Bài 1. Số tự nhiên.docx', 'TOÁN 7'),
    ga('Bài 3. Tập hợp.docx', 'TOÁN 6'),
    ga('~$Bài tạm.docx', 'TOÁN 6'),
  ];
  const run = (slides, have) => matchSlides(slides, giaoan, have || new Map());
  const keys = (r) => r.links.map((l) => l.key);
  let n = 0; const ok = (name, fn) => { fn(); n++; console.log('✔', name); };

  ok('khớp tên không phân biệt dấu, hoa/thường, đuôi file', () => {
    const r = run([slide('BAI 7 trang phuc trong doi song.PPTX')]);
    assert.deepStrictEqual(keys(r), ['Công nghệ 6/Bài 7. Trang phục trong đời sống.docx']); assert.deepStrictEqual(r.unmatched, []);
  });
  ok('Google Slides (không có đuôi file) vẫn khớp', () => {
    const r = run([slide('Bài 3. Tập hợp', '', { mimeType: 'application/vnd.google-apps.presentation' })]);
    assert.deepStrictEqual(keys(r), ['TOÁN 6/Bài 3. Tập hợp.docx']);
  });
  ok('.pdf và .ppt cũng được nhận', () => {
    assert.strictEqual(run([slide('Bài 3. Tập hợp.pdf', '', { mimeType: 'application/pdf' })]).links.length, 1);
    assert.strictEqual(run([slide('Bài 3. Tập hợp.ppt', '', { mimeType: 'application/vnd.ms-powerpoint' })]).links.length, 1);
  });
  ok('tên trùng nhiều bài, không có thư mục → không đoán, báo chưa khớp', () => {
    const r = run([slide('Bài 1. Số tự nhiên.pptx')]);
    assert.strictEqual(r.links.length, 0); assert.deepStrictEqual(r.unmatched, ['Bài 1. Số tự nhiên.pptx']);
  });
  ok('tên trùng nhiều bài, có thư mục → chọn đúng bài', () => {
    assert.deepStrictEqual(keys(run([slide('Bài 1. Số tự nhiên.pptx', 'TOÁN 7')])), ['TOÁN 7/Bài 1. Số tự nhiên.docx']);
    assert.deepStrictEqual(keys(run([slide('Bài 1. Số tự nhiên.pptx', 'toan 6')])), ['TOÁN 6/Bài 1. Số tự nhiên.docx']);
  });
  ok('bài đã có slide thì giữ nguyên', () => {
    const have = new Map([[lessonId('TOÁN 6/Bài 3. Tập hợp.docx'), { slideUrl: 'https://x' }]]);
    assert.strictEqual(run([slide('Bài 3. Tập hợp.pptx')], have).links.length, 0);
  });
  ok('hai slide cùng một bài: chỉ gắn một', () => {
    assert.strictEqual(run([slide('Bài 3. Tập hợp.pptx'), slide('Bài 3. Tập hợp.pdf', '', { mimeType: 'application/pdf' })]).links.length, 1);
  });
  ok('file không phải slide (ảnh, video, docx) bị bỏ qua, không tính là chưa khớp', () => {
    const r = run([slide('Bài 3. Tập hợp.mp4', '', { mimeType: 'video/mp4' }), slide('Bài 3. Tập hợp.docx', '', { mimeType: 'application/msword' })]);
    assert.strictEqual(r.links.length, 0); assert.deepStrictEqual(r.unmatched, []);
  });
  ok('slide không có giáo án tương ứng → báo chưa khớp', () => {
    assert.deepStrictEqual(run([slide('Bài 99. Không có.pptx')]).unmatched, ['Bài 99. Không có.pptx']);
  });
  ok('không ghép với file tạm ~$ của Word', () => {
    assert.strictEqual(run([slide('Bài tạm.pptx')]).links.length, 0);
  });
  console.log('\nĐạt ' + n + ' kiểm thử.'); process.exit(0);
})().catch((e) => { console.error('✘', e.message); process.exit(1); });
