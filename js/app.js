/* app.js - giao diện trang web */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // gắn sự kiện: thiếu phần tử (HTML cũ còn trong cache trình duyệt, JS đã là bản mới) thì bỏ qua thay vì làm hỏng cả trang
  const on = (id) => document.getElementById(id) || {};
  const env = { JSZip: window.JSZip, DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer };
  const DATA = window.KH_LICH;
  const P = window.KHPlan;
  const A = window.KHAuto;
  const MONS = ['', 'Chào cờ', 'Toán', 'HĐTNHN', 'Công nghệ', 'SHCN', 'SH Đội'];
  const HAS_GA = { 'Toán': 'Toán', 'HĐTNHN': 'HĐTN', 'Công nghệ': 'Công nghệ' };
  const FIELDS = [['tiet', 'Tiết', 'c-tiet'], ['lop', 'Lớp', 'c-lop'], ['bai', 'Tên bài dạy', ''], ['ppct', 'Tiết PPCT', 'c-ppct'], ['dd', 'ĐD DH', 'c-dd'], ['gc', 'Ghi chú', 'c-gc']];
  const wkKey = (w) => 'kh.edit.' + w;
  const pad3 = (rows) => { const r = (rows || []).slice(0, 3).map((x) => Object.assign({}, x)); while (r.length < 3) r.push({}); return r; };
  const infoCache = new Map(); const shortName = (n) => n.replace(/\.docx$/i, '');

  // ---------------------------------------------------------- IndexedDB (lưu file giáo án)
  const idb = {
    db: null,
    open() {
      return new Promise((res, rej) => {
        const rq = indexedDB.open('khgd', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => { idb.db = rq.result; res(); };
        rq.onerror = () => rej(rq.error);
      });
    },
    tx(mode, fn) {
      return new Promise((res, rej) => {
        const t = idb.db.transaction('kv', mode); const st = t.objectStore('kv');
        const r = fn(st);
        t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
      });
    },
    get: (k) => idb.tx('readonly', (s) => s.get(k)),
    put: (k, v) => idb.tx('readwrite', (s) => s.put(v, k)),
    del: (k) => idb.tx('readwrite', (s) => s.delete(k)),
    keys: () => idb.tx('readonly', (s) => s.getAllKeys()),
  };

  // ---------------------------------------------------------- trạng thái
  let user = null;             // {ten, to}: tên giáo viên nhập trên trang
  let tkbTables = null; let ppct = { toan: [], hdtn: [], cn: [] };
  let week = 1;
  let catalog = [];            // [{key, name, info}] giáo án
  let ctx = null;              // {tkb, ppct, nTkbSlots}
  let ownCount = 0; let lastSkipped = 0;
  let src = { tkb: '', ppct: {} };
  let dataSig = ''; let loadNote = '';

  const nfc = P.nfc;
  const say = (el, msg, cls) => {
    el.textContent = msg; el.className = 'status' + (cls ? ' ' + cls : '');
    const mir = el.id === 'st-export' && document.getElementById('wk-msg');   // trang "Tuần này" cũng hiện trạng thái xuất file
    if (mir) { mir.textContent = msg; mir.className = 'status' + (cls ? ' ' + cls : ''); }
  };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fmtDate = (iso) => { const m = (iso || '').match(/^(\d{4})-(\d\d)-(\d\d)$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  const readBuf = (file) => file.arrayBuffer();
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // ---------------------------------------------------------- dữ liệu nguồn
  // Không có dữ liệu ngầm định: giáo viên tự nạp. Nút "Dùng dữ liệu mẫu" chỉ để thử (dữ liệu của cô Vân có sẵn trong trang).
  const useSample = () => localStorage.getItem('kh.sample') === '1';
  const bufCache = new Map();
  async function fetchBuf(url) {
    if (bufCache.has(url)) return bufCache.get(url);
    const r = await fetch(url);
    if (!r.ok) throw new Error('Không tải được ' + decodeURIComponent(url) + ' (' + r.status + ')');
    const b = await r.arrayBuffer(); bufCache.set(url, b); return b;
  }
  async function getBuf(key) {                       // giáo án: file người dùng nạp được ưu tiên
    const rec = await idb.get('f:' + key);
    return rec ? rec.buf : fetchBuf('data/giaoan/' + encodeURIComponent(key));
  }
  const getTemplate = () => fetchBuf('data/template.docx');
  const SAMPLE_PPCT = { toan: 'ke-hoach-toan-7.docx', hdtn: 'ke-hoach-hdtn-7.docx', cn: 'ke-hoach-cong-nghe-6.docx' };
  const SUBJ = [['toan', 'Toán', 'Toán', 'Toán'], ['hdtn', 'HĐTN', 'HĐTNHN', 'HĐTN'], ['cn', 'Công nghệ', 'Công nghệ', 'Công nghệ']]; // [khóa, tên, môn trong TKB, môn giáo án]

  /** Đọc các file đã nạp (không phụ thuộc tên giáo viên). */
  async function loadData() {
    const keys = await idb.keys();
    const own = keys.filter((k) => String(k).startsWith('f:')).map((k) => k.slice(2));
    ownCount = own.length;
    const bundled = useSample() ? (window.KH_FILES || []).map(nfc) : [];
    const names = Array.from(new Set(bundled.concat(own))).sort((x, y) => x.localeCompare(y, 'vi'));
    catalog = names.map((n) => ({ key: n, name: n, info: P.parseName(n) }));
    // thời khóa biểu
    const tk = await idb.get('tkb');
    let tkBuf = tk ? tk.buf : null; src.tkb = tk ? tk.name : '';
    if (!tkBuf && useSample()) { tkBuf = await fetchBuf('data/mac-dinh/thoi-khoa-bieu.docx'); src.tkb = 'thời khóa biểu mẫu'; }
    tkbTables = tkBuf ? await A.readTables(env, tkBuf) : null;
    // kế hoạch giảng dạy (các file Phụ lục III, mỗi file nhận loại theo nội dung bảng)
    ppct = { toan: [], hdtn: [], cn: [] }; src.ppct = {};
    const recs = [];
    for (const k of keys) if (String(k).startsWith('p:')) recs.push(await idb.get(k));
    if (!recs.length && useSample()) for (const k of Object.keys(SAMPLE_PPCT)) recs.push({ name: SAMPLE_PPCT[k] + ' (mẫu)', buf: await fetchBuf('data/mac-dinh/' + SAMPLE_PPCT[k]) });
    for (const rec of recs) {
      let r = { toan: [], hdtn: [], cn: [] };
      try { r = A.parsePPCT(await A.readTables(env, rec.buf)); } catch (e) { /* file không đọc được */ }
      Object.keys(ppct).forEach((k) => {
        if (!r[k].length) return;
        ppct[k] = ppct[k].concat(r[k]);
        const s = src.ppct[k] || (src.ppct[k] = { name: '', n: 0 });
        s.name += (s.name ? ', ' : '') + rec.name; s.n += r[k].length;
      });
    }
    const toan = catalog.filter((c) => c.info.mon === 'Toán');            // đọc song song từng nhóm 8 file cho nhanh
    for (let i = 0; i < toan.length; i += 8) await Promise.all(toan.slice(i, i + 8).map(async (c) => { const inf = await getInfo(c.key); c.sections = (inf && inf.sections) || []; }));
    dataSig = [src.tkb, Object.keys(src.ppct).map((k) => k + src.ppct[k].name).join(','), catalog.length, ownCount].join('|');
  }
  /** Lọc thời khóa biểu theo tên giáo viên đang nhập. */
  function applyTeacher() {
    const ten = ($('in-ten').value || '').trim();
    user = { ten, to: '' };
    let tkb = null; let nSlots = 0;
    if (tkbTables && ten) {
      tkb = A.parseTKB(tkbTables, ten.split(/\s+/).pop());
      ['sang', 'chieu'].forEach((b) => tkb[b].forEach((l) => l.forEach((s) => { if (SUBJ.some((x) => x[2] === s.mon)) nSlots++; })));
    }
    const names = tkbTables ? A.listTeachers(tkbTables) : [];
    $('dl-ten').innerHTML = names.map((n) => '<option value="' + esc(n) + '"></option>').join('');
    ctx = { tkb, ppct, nSlots, names };
  }
  let loading = true;
  async function reload() {
    loading = true;
    try { await loadData(); applyTeacher(); } catch (e) { console.error(e); alert('Không đọc được dữ liệu: ' + e.message); }
    loading = false;
    renderChecklist(); showWeek();
    document.dispatchEvent(new Event('kh-data'));
  }

  /** Các môn giáo viên dạy theo thời khóa biểu (có tiết trong tuần mẫu). */
  function subjectsTaught() {
    const set = new Set();
    if (ctx && ctx.tkb) ['sang', 'chieu'].forEach((b) => ctx.tkb[b].forEach((l) => l.forEach((s) => set.add(s.mon))));
    return SUBJ.filter((x) => set.has(x[2]));
  }
  function renderChecklist() {
    const set = (id, ok, text) => { const el = $(id); el.textContent = text; el.className = 'st ' + (ok === true ? 'ok' : ok === false ? 'bad' : ''); };
    set('st-tkb', tkbTables ? true : false, tkbTables ? '✓ ' + src.tkb : 'Chưa có');
    const kinds = SUBJ.filter(([k]) => src.ppct[k]);
    set('st-ppct', kinds.length ? true : false, kinds.length ? '✓ ' + kinds.map(([k, lab]) => lab + ' (' + src.ppct[k].n + ' dòng)').join(', ') : 'Chưa có');
    const by = (m) => catalog.filter((x) => x.info.mon === m).length;
    set('st-ga', catalog.length > 0, catalog.length ? '✓ ' + catalog.length + ' file (Toán ' + by('Toán') + ', HĐTN ' + by('HĐTN') + ', Công nghệ ' + by('Công nghệ') + ')' : 'Chưa có');
    const notes = [];
    if (loadNote) notes.push('<li>' + esc(loadNote) + '</li>');
    if (lastSkipped) notes.push('<li class="warn">Bỏ qua ' + lastSkipped + ' file .doc cũ — mở bằng Word, Lưu thành .docx rồi nạp lại.</li>');
    const noWeek = catalog.filter((x) => !x.info.mon);
    if (noWeek.length) notes.push('<li class="warn">' + noWeek.length + ' file giáo án không nhận ra môn từ tên file (ví dụ <i>' + esc(noWeek[0].name.replace(/\.docx$/i, '')) + '</i>). Tuần dạy lấy từ kế hoạch giáo dục, tên file chỉ cần nhận ra môn (HĐTN/Công nghệ cần thêm “Tiết …”).</li>');
    if (ctx && ctx.tkb) {
      const sub = subjectsTaught();
      notes.push('<li>' + (sub.length ? 'Tìm thấy ' + ctx.nSlots + ' tiết/tuần của “' + esc(user.ten) + '”: ' + sub.map((x) => x[1]).join(', ') + (ctx.tkb.chuNhiem ? '; chủ nhiệm lớp ' + esc(ctx.tkb.chuNhiem) : '') + '.' : '<b class="bad">Không thấy tên “' + esc(user.ten) + '” trong thời khóa biểu.</b>') + '</li>');
      const kh = Object.keys(ctx.tkb.khac || {});
      if (kh.length) notes.push('<li class="warn">Bỏ qua tiết môn khác (chưa có trong biểu mẫu): ' + kh.map((m) => esc(m) + ' ' + ctx.tkb.khac[m] + ' tiết').join(', ') + '.</li>');
    }
    $('checklist').innerHTML = notes.join('');
  }

  // ---------------------------------------------------------- lập kế hoạch tuần
  function planNow() {
    return A.plan(week, { tkb: ctx.tkb, ppct: ctx.ppct, catalog: catalog.map((c) => ({ key: c.key, name: c.name, sections: c.sections || [] })), gv: user, goc: DATA.mauTuan.gocTuan1 }, { ngaySoan: fmtDate($('in-soan').value) });
  }
  function showWeek() {
    const rng = P.weekRange(week, DATA.mauTuan.gocTuan1);
    $('week-range').textContent = 'Từ ' + rng.tu + ' đến ' + rng.den;
    if (ctx && ctx.tkb && ctx.nSlots) { seedState(); renderLich(); renderLessons(); }
    renderNotes();
    document.dispatchEvent(new Event('kh-week'));
    wantPreview();
  }

  const MON_LABEL = { 'HĐTNHN': 'HĐTN' };
  const monLabel = (m) => MON_LABEL[m] || m;
  /** Các dòng có tiết trong tuần đang chọn: [{day, buoi, row}] (bỏ dòng trống). */
  function weekRows() {
    const out = [];
    if (!st) return out;
    st.days.forEach((d) => [['sang', 'Sáng'], ['chieu', 'Chiều']].forEach(([k, lab]) => d[k].forEach((row) => { if (row && row.mon) out.push({ day: d, buoi: lab, row }); })));
    return out;
  }
  /** Mục "Kiểm tra" của tab Kế hoạch tuần. */
  function renderNotes() {
    const box = $('notes'); if (!box) return;
    if (loading) { box.innerHTML = '<li class="warn">Đang đọc dữ liệu…</li>'; return; }
    if (!ctx || !ctx.tkb || !ctx.nSlots) {
      box.innerHTML = '<li class="bad">' + (tkbTables ? 'Chưa thấy tiết nào của giáo viên này trong thời khóa biểu.' : 'Chưa nạp thời khóa biểu.') + ' Vào tab Dữ liệu để bổ sung.</li>';
      return;
    }
    const li = [];
    li.push('<li>Thời khóa biểu (' + esc(src.tkb || 'đã nạp') + ')</li>');
    const kinds = SUBJ.filter(([k]) => src.ppct[k]);
    li.push(kinds.length ? '<li>Kế hoạch giáo dục ' + kinds.length + ' môn</li>' : '<li class="bad">Chưa có kế hoạch giáo dục</li>');
    const rows = weekRows(); const need = rows.filter((r) => HAS_GA[r.row.mon]); const have = need.filter((r) => r.row.key);
    if (!rows.length) li.push('<li class="bad">Không có tiết nào trong tuần này, kiểm tra thời khóa biểu.</li>');
    else li.push('<li' + (have.length < need.length ? ' class="warn"' : '') + '>' + have.length + '/' + need.length + ' tiết có giáo án</li>');
    need.filter((r) => !r.row.key).forEach((r) => li.push('<li class="warn">Thứ ' + (st.days.indexOf(r.day) + 2) + (r.row.tiet ? ' tiết ' + esc(r.row.tiet) : '') + ' (' + esc(monLabel(r.row.mon)) + (r.row.lop ? ' ' + esc(r.row.lop) : '') + '): chưa có giáo án</li>'));
    if (!st.edited) (st.notes || []).filter((n) => !/^Chưa thấy giáo án|giáo án cùng loại/.test(n)).forEach((n) => li.push('<li class="warn">' + esc(n) + '</li>'));
    box.innerHTML = li.join('');
  }
  /** Bản xem trước tự dựng lại khi dữ liệu / tuần đổi và tab Kế hoạch tuần đang mở. */
  let pvTimer = 0; let pvSig = ''; let pvSeq = 0;
  function wantPreview() {
    clearTimeout(pvTimer);
    const v = $('v-ke-hoach'); if (!v || v.hidden) return;
    pvTimer = setTimeout(() => previewDocx({ auto: true }), 350);
  }

  /**
   * Thư mục con của file khi chọn cả thư mục (“chọn thư mục”), giữ lại để biết môn / khối: “Giáo án/TOÁN 8/Bài 1.docx” → “TOÁN 8”.
   * Bỏ thư mục ngoài cùng (thư mục vừa chọn) nếu nó chỉ là tên chung như “Giáo án”, hoặc không ghi môn / khối mà bên trong còn thư mục con.
   */
  function relDir(f) {
    const parts = nfc(f.webkitRelativePath || '').split('/').slice(0, -1).map((x) => x.trim()).filter(Boolean);
    if (parts.length) {
      const top = P.parseName(parts[0] + '/x.docx');
      if (/^(giao\s*an|giaoan)$/.test(A.noDia(parts[0])) || (parts.length > 1 && !top.mon && !top.khoi)) parts.shift();
    }
    return parts.join('/');
  }
  /**
   * Chọn cả thư mục giáo án: tóm tắt trang hiểu mỗi thư mục là môn gì, khối mấy, bao nhiêu file (và tổng số file .doc cũ bị bỏ qua)
   * để giáo viên xem trước khi tải lên. Trả về false nếu giáo viên bấm Huỷ.
   */
  function confirmFolders(files) {
    const groups = new Map(); let doc = 0;
    files.forEach((f) => {
      const nm = nfc(f.name); if (nm.startsWith('~$')) return;
      if (!/\.docx$/i.test(nm)) { if (/\.doc$/i.test(nm)) doc++; return; }
      const dir = relDir(f); const i = P.parseName((dir ? dir + '/' : '') + nm);
      const k = dir || '(thư mục đã chọn)';
      const g = groups.get(k) || { n: 0, mon: new Set(), khoi: new Set() };
      g.n++; g.mon.add(i.mon || '?'); g.khoi.add(i.khoi || '?'); groups.set(k, g);
    });
    if (!groups.size) return true;
    const lines = Array.from(groups).sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true })).map(([k, g]) => {
      const mon = Array.from(g.mon).join('/'); const kh = Array.from(g.khoi).join('/');
      return (mon.includes('?') || kh.includes('?') ? '⚠ ' : '✓ ') + k + ': ' + g.n + ' file → ' + mon.replace('?', 'chưa rõ môn') + ', khối ' + kh.replace('?', 'chưa rõ');
    });
    const more = lines.length > 25 ? '\n… và ' + (lines.length - 25) + ' thư mục nữa' : '';
    const total = Array.from(groups.values()).reduce((a, g) => a + g.n, 0);
    return confirm('Trang sẽ tải lên ' + total + ' file .docx, hiểu như sau:\n\n' + lines.slice(0, 25).join('\n') + more +
      (doc ? '\n\n' + doc + ' file .doc cũ bị bỏ qua (mở bằng Word, Lưu thành .docx).' : '') +
      '\n\nDòng ⚠: trang chưa nhận ra môn / khối, hãy đổi tên thư mục kiểu “TOÁN 8”, “Tin6”. Vẫn tải lên?');
  }
  async function addFiles(fileList, kind) {
    let n = 0; let skipped = 0;
    if (kind !== 'ppct' && Array.from(fileList).some((f) => f.webkitRelativePath) && !confirmFolders(Array.from(fileList))) return;
    for (const f of Array.from(fileList)) {
      const nm = nfc(f.name);
      if (nm.startsWith('~$')) continue;
      if (!/\.docx$/i.test(nm)) { if (/\.doc$/i.test(nm)) skipped++; continue; }
      const dir = kind === 'ppct' ? '' : relDir(f);
      await store((kind === 'ppct' ? 'p:' : 'f:') + (dir ? dir + '/' : '') + nm, dir ? { name: nm, dir, buf: await readBuf(f) } : { name: nm, buf: await readBuf(f) });
      n++;
    }
    lastSkipped = skipped;
    await flushUploads();
    await reload();
    if (!n) alert('Không tìm thấy file .docx nào trong lựa chọn của bạn.' + (skipped ? '\nFile .doc cũ cần mở bằng Word và Lưu thành .docx.' : ''));
  }

  // ---------------------------------------------------------- chỉnh tay (đang ẨN; bật bằng data/lich.js -> hienChinhSua hoặc thêm ?nangcao=1 vào địa chỉ)
  let st = null;               // {days:[{thu,ngay,sang[3],chieu[3]}], cfg:{key:{...}}, edited}
  function seedState() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(wkKey(week)) || 'null'); } catch (e) { saved = null; }
    if (saved && saved.edited && saved.sig === dataSig) { st = saved; return; }
    const p = planNow();
    st = { sig: dataSig, days: p.lich.days.map((d) => ({ thu: d.thu, ngay: d.ngay, sang: pad3(d.sang), chieu: pad3(d.chieu) })), cfg: {}, notes: p.notes };
    p.lessons.forEach((l) => { st.cfg[l.key] = { mode: l.mode, sentWeek: l.sentWeek, chuong: l.chuong || '', monLine: l.monLine || '', timeLine: l.timeLine || '', chuongPpct: l.chuongPpct || '', phan: l.phan || '', secs: l.secs ? l.secs.map((u) => Object.assign({}, u)) : null }; });
  }
  function save() { st.edited = true; localStorage.setItem(wkKey(week), JSON.stringify(st)); }

  const rowsInOrder = () => { const out = []; st.days.forEach((d) => ['sang', 'chieu'].forEach((k) => d[k].forEach((r) => out.push(r)))); return out; };
  const keysInOrder = () => { const seen = []; rowsInOrder().forEach((r) => { if (r.key && seen.indexOf(r.key) < 0) seen.push(r.key); }); return seen; };

  function defaultCfg(key) {
    const info = P.parseName(key);
    const start = info.weeks.length ? Math.min.apply(null, info.weeks) : week;
    return { mode: start < week ? 'sent' : 'full', sentWeek: start < week ? start : null, chuong: '', monLine: '', timeLine: '' };
  }

  async function getInfo(key) {
    if (infoCache.has(key)) return infoCache.get(key);
    let info = null;
    try { info = await KHGD.inspectSource(env, await getBuf(key)); } catch (e) { info = null; }
    infoCache.set(key, info);
    return info;
  }

  async function onPickGiaoAn(row, key) {
    row.key = key || undefined;
    if (!key) { delete row.key; save(); renderLessons(); return; }
    if (!st.cfg[key]) st.cfg[key] = defaultCfg(key);
    const info = P.parseName(key);
    const same = rowsInOrder().filter((r) => r.key === key);
    if (!row.ppct && info.tiets.length) { const k = same.indexOf(row); if (info.tiets[k] != null) row.ppct = String(info.tiets[k]); }
    const meta2 = await getInfo(key);
    if (!row.bai && meta2 && meta2.titles.length && info.mon === 'Toán') row.bai = P.sentenceCase(meta2.titles[meta2.titles.length - 1]);
    if (!row.bai && meta2 && info.mon === 'Công nghệ' && meta2.titles.length) row.bai = P.sentenceCase(meta2.titles[meta2.titles.length - 1].replace(/^TIẾT\s*\d+\s*[.:]\s*/i, ''));
    save(); renderLich(); renderLessons();
  }

  // ---------------------------------------------------------- bảng lịch
  function candidates(monRow) {
    const mon = HAS_GA[monRow];
    return catalog.filter((c) => !c.info.mon || c.info.mon === mon).sort((a, b) => {
      const da = a.info.weeks.length ? Math.abs(Math.min.apply(null, a.info.weeks) - week) : 99;
      const db = b.info.weeks.length ? Math.abs(Math.min.apply(null, b.info.weeks) - week) : 99;
      return da - db || a.name.localeCompare(b.name, 'vi');
    });
  }

  function renderLich() {
    const t = $('tbl-lich'); t.innerHTML = '';
    const head = document.createElement('tr');
    ['Thứ / ngày', 'Buổi', 'Môn'].concat(FIELDS.map((f) => f[1])).concat(['Giáo án']).forEach((h) => { const th = document.createElement('th'); th.textContent = h; head.appendChild(th); });
    t.appendChild(head);
    st.days.forEach((d) => {
      [['Sáng', 'sang'], ['Chiều', 'chieu']].forEach(([lab, k], si) => {
        d[k].forEach((row, ri) => {
          const tr = document.createElement('tr');
          if (si === 0 && ri === 0) { const td = document.createElement('td'); td.className = 'day'; td.rowSpan = 6; td.innerHTML = d.thu + '<br>' + d.ngay; tr.appendChild(td); }
          if (ri === 0) { const td = document.createElement('td'); td.className = 'sess'; td.rowSpan = 3; td.textContent = lab; tr.appendChild(td); }
          // môn
          let td = document.createElement('td'); td.className = 'c-mon';
          const sel = document.createElement('select');
          MONS.forEach((m) => { const o = document.createElement('option'); o.value = m; o.textContent = m; sel.appendChild(o); });
          sel.value = row.mon || '';
          sel.onchange = () => { row.mon = sel.value; if (!HAS_GA[row.mon]) delete row.key; save(); renderLich(); renderLessons(); };
          td.appendChild(sel); tr.appendChild(td);
          FIELDS.forEach(([f, , cls]) => {
            td = document.createElement('td'); if (cls) td.className = cls;
            const inp = document.createElement('input'); inp.type = 'text'; inp.value = row[f] || '';
            inp.oninput = () => { row[f] = inp.value; save(); };
            td.appendChild(inp); tr.appendChild(td);
          });
          td = document.createElement('td'); td.className = 'c-ga';
          if (HAS_GA[row.mon]) {
            const gs = document.createElement('select');
            const o0 = document.createElement('option'); o0.value = ''; o0.textContent = '— chọn giáo án —'; gs.appendChild(o0);
            const cand = candidates(row.mon);
            if (row.key && !cand.some((c) => c.key === row.key)) { const o = document.createElement('option'); o.value = row.key; o.textContent = shortName(row.key) + ' (chưa tải lên)'; gs.appendChild(o); }
            cand.forEach((c) => { const o = document.createElement('option'); o.value = c.key; o.textContent = shortName(c.name); gs.appendChild(o); });
            gs.value = row.key || '';
            gs.onchange = () => onPickGiaoAn(row, gs.value);
            td.appendChild(gs);
          }
          tr.appendChild(td);
          t.appendChild(tr);
        });
      });
    });
  }

  // ---------------------------------------------------------- danh sách giáo án
  async function renderLessons() {
    const box = $('lessons'); box.innerHTML = '';
    const keys = keysInOrder();
    if (!keys.length) { box.innerHTML = '<p class="muted">Chưa chọn giáo án nào ở bảng trên.</p>'; return; }
    for (const key of keys) {
      if (!st.cfg[key]) st.cfg[key] = defaultCfg(key);
      const cfg = st.cfg[key]; const pi = P.parseName(key);
      const info = await getInfo(key);
      const d = document.createElement('div'); d.className = 'lesson';
      const h = document.createElement('h3'); h.textContent = shortName(key);
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = pi.mon || 'giáo án'; h.appendChild(tag);
      if (!catalog.some((c) => c.key === key)) { const w = document.createElement('span'); w.className = 'tag'; w.style.color = '#c62828'; w.textContent = 'chưa tải lên'; h.appendChild(w); }
      d.appendChild(h);
      const mode = document.createElement('div'); mode.className = 'mode';
      const mkRadio = (val, label) => { const l = document.createElement('label'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'm-' + key; r.checked = cfg.mode === val; r.onchange = () => { cfg.mode = val; if (val === 'sent' && !cfg.sentWeek) cfg.sentWeek = pi.weeks.length ? Math.min.apply(null, pi.weeks) : week - 1; save(); renderLessons(); }; l.appendChild(r); l.appendChild(document.createTextNode(' ' + label)); return l; };
      mode.appendChild(mkRadio('full', 'Đầy đủ nội dung'));
      mode.appendChild(mkRadio('sent', 'Đã gửi ở tuần'));
      const wk = document.createElement('input'); wk.type = 'number'; wk.min = 1; wk.max = 45; wk.value = cfg.sentWeek || ''; wk.disabled = cfg.mode !== 'sent';
      wk.oninput = () => { cfg.sentWeek = +wk.value || null; save(); };
      mode.appendChild(wk);
      d.appendChild(mode);
      const f = document.createElement('div'); f.className = 'fields';
      const field = (label, prop, ph) => { const l = document.createElement('label'); l.textContent = label; const i = document.createElement('input'); i.type = 'text'; i.value = cfg[prop] || ''; i.placeholder = ph || ''; i.oninput = () => { cfg[prop] = i.value; save(); }; l.appendChild(i); return l; };
      const srcTime = info && info.time ? info.time.replace(/^\(|\)$/g, '') : '';
      if (pi.mon !== 'HĐTN') {
        f.appendChild(field('Chương (để trống = lấy theo giáo án)', 'chuong', (info && info.titles.find((t) => /^CHƯƠNG/i.test(t))) || 'CHƯƠNG ...'));
        f.appendChild(field('Dòng môn / lớp', 'monLine', pi.mon === 'Công nghệ' ? 'Môn Công nghệ; Lớp 6' : 'Môn Toán (Đại số); Lớp 7'));
        f.appendChild(field('Dòng thời gian thực hiện', 'timeLine', srcTime || 'Thời gian thực hiện: 1 tiết (Tuần ..: Tiết ..)'));
      } else {
        f.appendChild(field('Dòng môn / lớp', 'monLine', 'Hoạt động trải nghiệm hướng nghiệp; Lớp 7'));
      }
      d.appendChild(f);
      box.appendChild(d);
    }
  }

  // ---------------------------------------------------------- tạo / xem trước / xuất file
  const chuongCache = new Map();
  /** Giáo án không ghi dòng "CHƯƠNG …" -> lấy từ giáo án khác cùng chương (theo số La Mã trong kế hoạch giáo dục). */
  async function findChuong(l, buf, sec) {
    try { const me = await KHGD.inspectSource(env, buf); if (sec != null ? !!(me.sections[sec] && me.sections[sec].chuong) : me.titles.some((t) => /^CHƯƠNG/i.test(t))) return ''; } catch (e) { /* bỏ qua */ }
    const roman = ((l.chuongPpct || '').match(/CHƯƠNG\s+([IVXL]+)/i) || [])[1];
    if (!roman) return '';
    const cfgTen = (l.phan || 'Đại số') === 'Đại số' && DATA.chuongToan && DATA.chuongToan[roman]; if (cfgTen) return cfgTen;
    if (chuongCache.has(roman)) return chuongCache.get(roman);
    const re = new RegExp('^CHƯƠNG\\s+' + roman + '\\b', 'i');
    const near = catalog.filter((c) => c.info.mon === 'Toán' && (c.info.phan || 'Đại số') === (l.phan || 'Đại số') && c.key !== l.key)
      .sort((a, b) => Math.abs((a.info.weeks[0] || 99) - l.startWeek) - Math.abs((b.info.weeks[0] || 99) - l.startWeek)).slice(0, 8);
    let found = '';
    for (const c of near) {
      try { const t = (await KHGD.inspectSource(env, await getBuf(c.key))).titles.find((x) => re.test(x)); if (t) { found = t; break; } } catch (e) { /* bỏ qua */ }
    }
    if (!found) found = (l.chuongPpct || '').replace(/\s*\(.*$/, '').toUpperCase();
    chuongCache.set(roman, found); return found;
  }

  async function buildCurrent() {
    if (!ctx) throw new Error('Chưa đọc được dữ liệu.');
    const template = await getTemplate();
    if (!st) seedState();
    const sources = {};
    const keys = keysInOrder();
    const lessons = [];
    for (const key of keys) {
      sources[key] = await getBuf(key);
      const cfg = st.cfg[key] || defaultCfg(key);
      if (cfg.mode === 'sent' && !cfg.sentWeek) throw new Error('Giáo án "' + key + '": thiếu tuần đã gửi.');
      const pi = P.parseName(key);
      let mon = pi.mon;
      if (!mon) { const r = rowsInOrder().find((x) => x.key === key); mon = (r && HAS_GA[r.mon]) || 'Toán'; }
      const l = { mon, key, mode: cfg.mode, sentWeek: cfg.sentWeek, chuong: cfg.chuong, monLine: cfg.monLine, timeLine: cfg.timeLine, chuongPpct: cfg.chuongPpct, phan: cfg.phan, secs: cfg.secs ? cfg.secs.map((u) => Object.assign({}, u)) : undefined, startWeek: pi.weeks.length ? Math.min.apply(null, pi.weeks) : week };
      if (mon === 'Toán' && l.secs) { for (const u of l.secs) { if (!u.chuong) u.chuong = await findChuong({ chuongPpct: u.chuongPpct, phan: l.phan, key, startWeek: l.startWeek }, sources[key], u.i); } }
      else if (mon === 'Toán' && !l.chuong) l.chuong = await findChuong(l, sources[key]);
      lessons.push(l);
    }
    const rng = P.weekRange(week, DATA.mauTuan.gocTuan1);
    const lich = { tuan: week, tu: rng.tu, den: rng.den, ngaySoan: fmtDate($('in-soan').value), giaoVien: user.ten, to: user.to || '',
      days: st.days.map((d) => ({ thu: d.thu, ngay: d.ngay, sang: d.sang.map(({ key, ...r }) => r), chieu: d.chieu.map(({ key, ...r }) => r) })) };
    return KHGD.build({ env, template, lich, lessons, sources });
  }
  /** Kiểm tra dữ liệu trước khi xem trước / xuất. hard = không thể tạo; soft = tạo được nhưng thiếu. */
  function problems() {
    const hard = []; const soft = [];
    if (!tkbTables) hard.push('Chưa nạp Thời khóa biểu.');
    if (!user || !user.ten) hard.push('Chưa điền tên giáo viên (đúng như ghi trong thời khóa biểu).');
    if (tkbTables && user && user.ten && !(ctx && ctx.nSlots)) hard.push('Không tìm thấy tiết nào của “' + user.ten + '” trong thời khóa biểu. Hãy điền đúng tên như trong thời khóa biểu.');
    subjectsTaught().forEach(([k, lab, , gm]) => {
      if (!src.ppct[k] || !src.ppct[k].n) hard.push('Chưa có Kế hoạch giáo dục môn ' + lab + ' (bạn có dạy môn này trong thời khóa biểu).');
      if (!catalog.some((c) => c.info.mon === gm)) hard.push('Chưa có Giáo án môn ' + lab + '.');
    });
    if (!hard.length) planNow().notes.forEach((t) => soft.push(t));
    return { hard, soft };
  }
  function gate(out) {
    const pr = problems();
    if (pr.hard.length) { say(out, 'Chưa đủ dữ liệu: ' + pr.hard.join(' ✱ '), 'err'); alert('Chưa đủ dữ liệu để tạo kế hoạch:\n- ' + pr.hard.join('\n- ')); return false; }
    if (pr.soft.length && !confirm('Tuần ' + week + ' còn thiếu:\n- ' + pr.soft.slice(0, 8).join('\n- ') + '\n\nVẫn tạo file (phần thiếu sẽ để trống)?')) return false;
    return true;
  }

  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  async function exportDocx() {
    const out = $('st-export'); const btn = $('btn-export');
    try {
      if (!gate(out)) return;
      btn.disabled = true; say(out, 'Đang tạo file…');
      const data = await buildCurrent();
      const blob = new Blob([data], { type: DOCX_MIME });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'KHGH Tuần ' + week + '.docx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      say(out, 'Đã tạo “KHGH Tuần ' + week + '.docx”.', 'ok');
      lastBuilt = { week, data };
    } catch (e) {
      console.error(e); say(out, 'Lỗi: ' + (e && e.message ? e.message : e), 'err');
    } finally { btn.disabled = false; }
  }

  /** Dựng bản xem trước vào #preview. auto = tự chạy khi mở tab / đổi dữ liệu (không hỏi lại, bỏ qua nếu không đổi); không auto = bấm nút. */
  async function previewDocx(opt) {
    const auto = !!(opt && opt.auto);
    const out = $('st-export'); const btn = $('btn-preview'); const box = $('preview'); const empty = $('preview-empty');
    const seq = ++pvSeq;
    try {
      if (auto) {
        if (loading) { empty.hidden = false; empty.textContent = 'Đang đọc dữ liệu…'; return; }
        const hard = problems().hard;
        if (hard.length) { box.innerHTML = ''; pvSig = ''; empty.hidden = false; empty.textContent = 'Chưa đủ dữ liệu để xem trước: ' + hard.join(' ✱ '); return; }
        const sig = [week, $('in-soan').value, user && user.ten, dataSig, st ? JSON.stringify([st.days, st.cfg]) : ''].join('|');
        if (sig === pvSig) return;
        empty.hidden = false; empty.textContent = 'Đang dựng bản xem trước…';
        const data = await buildCurrent();
        if (seq !== pvSeq) return;                    // đã có lần dựng mới hơn
        await renderPreview(data, box); empty.hidden = true; pvSig = sig;
        return;
      }
      if (!gate(out)) return;
      btn.disabled = true; say(out, 'Đang dựng bản xem trước…');
      const data = await buildCurrent();
      await renderPreview(data, box); empty.hidden = true; pvSig = '';
      say(out, 'Bản xem trước ở bên phải. Hài lòng thì bấm “Xuất file Word”; cần sửa chữ thì sửa tiếp trong Word.', 'ok');
    } catch (e) {
      console.error(e);
      if (auto) { empty.hidden = false; empty.textContent = 'Không dựng được bản xem trước: ' + (e && e.message ? e.message : e); box.innerHTML = ''; }
      else say(out, 'Lỗi: ' + (e && e.message ? e.message : e), 'err');
    } finally { if (btn) btn.disabled = false; }
  }
  async function renderPreview(data, box) {
    if (!window.docx || !window.docx.renderAsync) throw new Error('Thiếu thư viện xem trước (docx-preview).');
    box.innerHTML = '';
    await window.docx.renderAsync(new Blob([data], { type: DOCX_MIME }), box, null, { className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false });
    if (window.KHFit) window.KHFit(box);
  }

  // ---------------------------------------------------------- Google Drive + Firebase (js/cloud.js)
  // Đã đăng nhập: file tải lên được lưu thêm vào Drive (thư mục KeHoachGiangDay/), IndexedDB chỉ còn là bản sao trên máy.
  // Mở trang trên máy khác (iPad) → đồng bộ từ Drive về IndexedDB.
  const C = () => window.KHCloud;
  const cloudOn = () => { const c = C(); if (!c) return false; const s = c.status(); return s.state === 'in' && s.drive; };
  const KIND = (key) => (key === 'tkb' ? 'tkb' : key.startsWith('p:') ? 'ppct' : 'giaoan');
  const SUBOF = (key) => (KIND(key) === 'giaoan' ? 'giaoan' : 'nguon');
  let pending = []; let lastBuilt = null; let syncing = false; let syncedUid = '';
  /** Lưu file vào IndexedDB; đã đăng nhập thì xếp hàng đưa lên Drive (flushUploads). */
  async function store(key, rec) {
    await idb.put(key, rec);
    if (cloudOn()) pending.push(key);
  }
  async function flushUploads() {
    const keys = Array.from(new Set(pending)); pending = [];
    if (!keys.length || !cloudOn()) return;
    let n = 0; const fail = [];
    for (const key of keys) {
      const rec = await idb.get(key); if (!rec) continue;
      cloudSay('Đang đưa lên Google Drive ' + (++n) + '/' + keys.length + '…');
      try {
        const f = await C().upload(SUBOF(key), rec.name, rec.buf, DOCX_MIME, { kind: KIND(key) }, rec.dir || '');
        rec.driveId = f.id; rec.mtime = f.modifiedTime; await idb.put(key, rec);
      } catch (e) { console.error(e); fail.push(rec.name); if (e instanceof C().DriveAuthError) break; }
    }
    cloudSay(fail.length ? 'Chưa đưa được ' + fail.length + ' file lên Drive (' + fail.slice(0, 3).join(', ') + (fail.length > 3 ? '…' : '') + '). Bấm “Đồng bộ” để thử lại.' : 'Đã lưu ' + keys.length + ' file lên Google Drive.', fail.length ? 'err' : 'ok');
  }
  /** Đồng bộ Drive → máy này; file chỉ có trên máy (nạp trước khi đăng nhập) thì hỏi để đưa lên Drive. */
  /**
   * Lấy giáo án đã có sẵn trong KeHoachGiangDay/giaoan trên Drive (kéo vào bằng tay, trang chưa có quyền đọc):
   * đi lần lượt từng thư mục; thư mục nào trang chưa thấy gì bên trong thì mở Google Picker ở đó để giáo viên chọn tất cả (Ctrl+A).
   * Xong thì đồng bộ như thường (listTree đi vào các thư mục / file vừa được chọn).
   */
  async function pickFromDrive() {
    if (!confirm('Lấy giáo án có sẵn trong thư mục KeHoachGiangDay/giaoan trên Google Drive.\n\nTrang sẽ mở lần lượt từng thư mục (TOÁN 6, Tin6…). Ở mỗi cửa sổ Google:\n  1. Bấm vào danh sách, nhấn Ctrl+A (máy Mac: Cmd+A) để chọn tất cả\n  2. Bấm nút “Chọn” (Select)\nBấm Huỷ ở bất kỳ bước nào để dừng; phần đã chọn vẫn được giữ, lần sau bấm lại sẽ làm tiếp.')) return;
    const f = await C().ensureFolders();
    const queue = [{ id: f.giaoan, path: 'giaoan' }]; const done = new Set(); let step = 0; let stopped = false;
    while (queue.length) {
      const fo = queue.shift(); if (done.has(fo.id)) continue; done.add(fo.id);
      cloudSay('Đang xem thư mục ' + fo.path + '…');
      let kids = await C().children(fo.id);
      // thư mục gốc giaoan: luôn hỏi (có thể có thư mục mới); thư mục con: chỉ hỏi khi trang chưa thấy gì bên trong (chưa chọn lần nào)
      if (fo.path === 'giaoan' || !kids.length) {
        step++;
        cloudSay('Bước ' + step + ': thư mục “' + fo.path + '” — nhấn Ctrl+A rồi bấm “Chọn”.');
        const got = await C().pick(fo.id, 'Bước ' + step + ' · ' + fo.path + ' — nhấn Ctrl+A rồi bấm Chọn');
        if (got === null) { stopped = true; break; }
        if (got.length) kids = await C().children(fo.id);
      }
      kids.filter(C().isFolder).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
        .forEach((k) => queue.push({ id: k.id, path: fo.path + '/' + nfc(k.name) }));
    }
    cloudSay(stopped ? 'Đã dừng. Đang tải những gì đã chọn…' : 'Đã chọn xong. Đang tải giáo án về máy…');
    await syncDrive(true);
  }
  /** File đã kéo tay vào KeHoachGiangDay trên Drive → bản do trang tạo (giữ thư mục), bản gốc vào Thùng rác; rồi đồng bộ. Dùng được trên iPad. */
  async function adoptFromDrive() {
    if (!confirm('Chuyển giáo án, thời khóa biểu, Phụ lục III mà bạn đã kéo thẳng vào thư mục KeHoachGiangDay trên Google Drive, để trang đọc được trên mọi máy.\n\n• Google sẽ hỏi quyền xem và sửa Google Drive, chỉ dùng cho lần này. Nếu thấy “ứng dụng chưa được xác minh”: bấm Nâng cao → Đi tới trang.\n• Trang sao chép từng file vào thư mục của trang, giữ nguyên tên thư mục (TOÁN 6, Tin6…).\n• Có thể mất vài phút, để nguyên trang cho tới khi xong.')) return;
    const trash = confirm('Sao chép xong thì chuyển BẢN GỐC vào Thùng rác của Drive (khôi phục được trong 30 ngày) để không bị hai bộ file trùng tên?\n\nOK: chuyển vào Thùng rác  ·  Huỷ: giữ bản gốc');
    const r = await C().adoptManualFiles((m) => cloudSay(m), trash);
    await syncDrive(true);
    const msg = 'Đã chuyển ' + r.copied + ' file' + (r.trashed ? ', đưa ' + r.trashed + ' bản gốc vào Thùng rác' : '') + '.' +
      (r.failed.length ? '\nChưa chuyển được ' + r.failed.length + ' file (bấm lại nút để thử tiếp): ' + r.failed.slice(0, 5).join(', ') + (r.failed.length > 5 ? '…' : '') : '') +
      (r.oldDoc.length ? '\nFile .doc cũ trang không đọc được, cần mở bằng Word và Lưu thành .docx: ' + r.oldDoc.join(', ') : '');
    cloudSay(msg.split('\n')[0], r.failed.length ? 'err' : 'ok'); alert(msg);
  }
  /** Loại file trong thư mục nguon: ưu tiên nhãn appProperties.kind; file thiếu nhãn (tải lên bởi bản cũ / kéo tay) thì đoán theo tên. */
  function srcKind(x) {
    const k = x.appProperties && x.appProperties.kind;
    if (k === 'ppct' || k === 'tkb') return k;
    if (k || !/\.docx$/i.test(x.name) || /^~\$/.test(x.name)) return '';
    const n = nfc(x.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
    if (/phu\s*luc\s*(iii|3)\b/.test(n)) return 'ppct';
    if (/thoi[\s_-]*khoa[\s_-]*bieu|\btkb\b/.test(n)) return 'tkb';
    return '';
  }
  const DL_PARALLEL = 6;                                         // số file tải cùng lúc từ Drive
  let autoAdopted = false;
  async function syncDrive(manual) {
    if (syncing || !cloudOn()) return; syncing = true;
    try {
      cloudSay('Đang đồng bộ với Google Drive…');
      const f = await C().ensureFolders();
      // File kéo tay vào Drive (giáo án, slide…): tự chuyển cho trang đọc được, một lần mỗi lần mở trang. Giữ bản gốc, không tự đưa vào Thùng rác.
      if (!autoAdopted || manual) {
        autoAdopted = true;
        try {
          const r = await C().adoptManualFiles((m) => cloudSay(m), false, true);
          if (r && r.copied) cloudSay('Đã nhận ' + r.copied + ' file kéo tay từ Drive.', 'ok');
        } catch (e) { console.error(e); }
      }
      const [ga, ng] = await Promise.all([C().listTree(f.giaoan), C().list(f.nguon)]);
      const want = new Map();                                    // khóa IndexedDB -> file trên Drive
      ga.filter((x) => /\.docx$/i.test(x.name)).forEach((x) => want.set('f:' + (x.dir ? x.dir + '/' : '') + nfc(x.name), x));
      ng.filter((x) => srcKind(x) === 'ppct').forEach((x) => want.set('p:' + nfc(x.name), x));
      const tk = ng.filter((x) => srcKind(x) === 'tkb').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))[0];
      if (tk) want.set('tkb', tk);
      let got = 0; let gone = 0; const localOnly = [];
      for (const k of await idb.keys()) {
        const s = String(k); if (!(s.startsWith('f:') || s.startsWith('p:') || s === 'tkb')) continue;
        const rec = await idb.get(k); const d = want.get(s);
        if (rec && rec.driveId && (!d || d.id !== rec.driveId) && !(s === 'tkb' && d)) { await idb.del(k); gone++; }   // đã xoá trên Drive
        else if (rec && !rec.driveId && !d) localOnly.push(s);
      }
      // Tải song song (DL_PARALLEL file cùng lúc); gặp lỗi thì dừng nhận việc mới và báo lỗi đầu tiên như trước.
      const todo = [];
      let i = 0;
      for (const [k, d] of want) {
        i++;
        const rec = await idb.get(k);
        if (rec && rec.driveId === d.id && rec.mtime === d.modifiedTime) continue;
        todo.push({ k, d, i });
      }
      let next = 0; let done = 0; let failed = null;
      const worker = async () => {
        while (!failed && next < todo.length) {
          const { k, d } = todo[next++];
          try {
            const r = { name: nfc(d.name), buf: await C().download(d.id), driveId: d.id, mtime: d.modifiedTime };
            if (d.dir) r.dir = d.dir;
            await idb.put(k, r);
            infoCache.delete(k.slice(2)); got++; done++;
            cloudSay('Đang tải từ Google Drive ' + done + '/' + todo.length + ': ' + d.name);
          } catch (e) { failed = failed || e; }
        }
      };
      if (todo.length) cloudSay('Đang tải từ Google Drive 0/' + todo.length + '…');
      await Promise.all(Array.from({ length: Math.min(DL_PARALLEL, todo.length) }, worker));
      if (failed) { if (got) await reload(); throw failed; }
      if (localOnly.length && confirm('Máy này có ' + localOnly.length + ' file (giáo án, thời khóa biểu, kế hoạch giáo dục) chưa có trên Google Drive.\nĐưa lên Drive để dùng được trên máy khác (iPad…)?')) {
        pending = pending.concat(localOnly); await flushUploads();
      } else if (!tk || !Array.from(want.keys()).some((k) => k.startsWith('p:'))) {
        cloudSay('Đã tải giáo án, nhưng thư mục nguon trên Drive chưa có ' + [!tk ? 'thời khóa biểu' : '', !Array.from(want.keys()).some((k) => k.startsWith('p:')) ? 'kế hoạch giáo dục (Phụ lục III)' : ''].filter(Boolean).join(' và ') + '. Vào tab Dữ liệu để nạp.', 'err');
      } else cloudSay(got || gone || manual ? 'Đã đồng bộ: ' + got + ' file mới từ Drive' + (gone ? ', bỏ ' + gone + ' file đã xoá trên Drive' : '') + '.' : 'Dữ liệu đã khớp với Google Drive.', 'ok');
      if (got || gone) await reload();
    } catch (e) {
      console.error(e); cloudSay(e.message, 'err');
    } finally { syncing = false; renderCloud(); }
  }
  /** Chẩn đoán: cấu trúc KeHoachGiangDay trên Drive (kể cả phần tạo bằng tay) + trang thấy / không thấy + môn, khối trang hiểu → Firestore. */
  async function sendDebug() {
    if (!confirm('Gửi danh sách TÊN thư mục và file trong thư mục KeHoachGiangDay trên Drive để người hỗ trợ xem (không gửi nội dung file).\n\nGoogle sẽ hỏi thêm quyền “xem tên file trên Drive” cho riêng lần này; nếu thấy cảnh báo “ứng dụng chưa được xác minh” thì bấm Nâng cao → Đi tới trang.')) return;
    cloudSay('Đang đọc cấu trúc Google Drive…');
    const tree = await C().scanDriveTree();
    const seen = new Set(); let known = false;       // file trang thấy được bằng quyền drive.file
    if (cloudOn()) { try { const f = await C().ensureFolders(); (await C().listTree(f.root)).forEach((x) => seen.add(x.id)); known = true; } catch (e) { console.error(e); } }
    const lines = ['== Drive: ' + tree.length + ' mục (✓ = trang đọc được, ✗ = tạo bằng tay, trang không thấy' + (known ? '' : '; chưa kết nối Drive nên chưa biết: ?') + ') =='];
    tree.forEach((x) => {
      if (x.folder) { lines.push('📁 ' + x.path + (x.mine ? '' : '  (của người khác)')); return; }
      let l = (!known ? '? ' : seen.has(x.id) ? '✓ ' : '✗ ') + x.path + '  ' + Math.round(x.size / 1024) + 'KB';
      if (/\.docx?$/i.test(x.path)) { const i = P.parseName(x.path.replace(/^[^/]*\/(giaoan\/)?/, '')); l += '  → ' + (i.mon || 'chưa rõ môn') + ', khối ' + (i.khoi || 'chưa rõ'); }
      lines.push(l);
    });
    const keys = (await idb.keys()).map(String).filter((k) => /^(f:|p:|tkb$)/.test(k));
    lines.push('', '== Trên máy này: ' + keys.length + ' file ==');
    keys.forEach((k) => { const i = P.parseName(k.replace(/^f:/, '')); lines.push(k + (k.startsWith('f:') ? '  → ' + (i.mon || 'chưa rõ môn') + ', khối ' + (i.khoi || 'chưa rõ') : '')); });
    await C().saveDebug(lines.join('\n'), tree.length);
    cloudSay('Đã gửi cấu trúc Drive (' + tree.length + ' mục). Cảm ơn bạn!', 'ok');
  }
  function cloudSay(msg, cls) { const el = $('acct-msg'); if (el) { el.textContent = msg || ''; el.className = 'acct-msg' + (cls ? ' ' + cls : ''); } }
  function renderCloud() {
    const c = C(); const s = c ? c.status() : { state: 'loading' };
    const box = $('acct'); box.hidden = !c || s.state === 'off';
    const show = (id, v) => { const el = $(id); if (el) el.hidden = !v; };
    $('acct-who').textContent = s.state === 'in' ? (s.user.name || s.user.email) : s.state === 'loading' ? 'Đang kết nối…' : 'Chưa đăng nhập: dữ liệu chỉ lưu trên máy này.';
    show('btn-login', s.state === 'out');
    show('btn-drive', s.state === 'in' && !s.drive);
    show('btn-sync', s.state === 'in' && s.drive);
    show('btn-pick', s.state === 'in' && s.drive);
    show('btn-adopt', s.state === 'in' && s.drive);
    show('lnk-drive', s.state === 'in' && s.drive);
    show('btn-logout', s.state === 'in');
    show('btn-debug', s.state === 'in');
    show('btn-save-drive', s.state === 'in' && s.drive);
    if (s.state === 'in' && !s.drive) cloudSay('Bấm “Kết nối Google Drive” để đồng bộ giáo án (quyền Drive hết hạn sau khoảng 1 giờ).');
  }
  async function onCloud() {
    renderCloud();
    const s = C().status();
    if (s.state !== 'in') { syncedUid = ''; return; }
    if (!$('in-ten').value) {
      try { const p = await C().getProfile(); if (p.ten) { $('in-ten').value = p.ten; localStorage.setItem('kh.ten', p.ten); applyTeacher(); renderChecklist(); showWeek(); } } catch (e) { console.error(e); }
    }
    if (s.drive && syncedUid !== s.user.uid) { syncedUid = s.user.uid; $('lnk-drive').href = await C().folderLink().catch(() => '#'); syncDrive(false); }
  }
  const act = (fn) => async () => { try { await fn(); } catch (e) { console.error(e); cloudSay(e.message, 'err'); } };
  function initCloud() {
    document.addEventListener('kh-cloud', onCloud);
    on('btn-login').onclick = act(() => C().signIn());
    on('btn-drive').onclick = act(() => C().connectDrive());
    on('btn-sync').onclick = act(() => syncDrive(true));
    on('btn-pick').onclick = act(pickFromDrive);
    on('btn-adopt').onclick = act(adoptFromDrive);
    on('btn-debug').onclick = act(sendDebug);
    on('btn-logout').onclick = act(async () => { if (confirm('Đăng xuất? Dữ liệu đã tải về máy này vẫn giữ lại.')) await C().signOut(); });
    let tm = 0;
    $('in-ten').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { if (C() && C().status().state === 'in') C().saveProfile({ ten: $('in-ten').value.trim() }).catch(console.error); }, 800); });
    if (C()) onCloud();
  }
  async function saveToDrive() {
    const out = $('st-export'); const btn = $('btn-save-drive');
    try {
      if (!cloudOn()) throw new Error('Chưa kết nối Google Drive.');
      let data = lastBuilt && lastBuilt.week === week ? lastBuilt.data : null;
      if (!data) { if (!gate(out)) return; btn.disabled = true; say(out, 'Đang tạo file…'); data = await buildCurrent(); }
      btn.disabled = true; say(out, 'Đang lưu lên Google Drive…');
      await C().upload('kehoach', 'KHGH Tuần ' + week + '.docx', data, DOCX_MIME, { kind: 'kehoach', tuan: String(week) });
      say(out, 'Đã lưu “KHGH Tuần ' + week + '.docx” vào Google Drive (KeHoachGiangDay/kehoach).', 'ok');
    } catch (e) { console.error(e); say(out, 'Lỗi: ' + e.message, 'err'); } finally { btn.disabled = false; }
  }

  // ---------------------------------------------------------- khởi động
  async function init() {
    await idb.open();
    $('in-ten').value = localStorage.getItem('kh.ten') || '';
    const sw = $('sel-week');
    for (let i = 1; i <= 35; i++) { const o = document.createElement('option'); o.value = i; o.textContent = i; sw.appendChild(o); }
    const guess = (() => { const t = new Date(); const g = DATA.mauTuan.gocTuan1.split('-').map(Number); const days = Math.floor((t - new Date(g[0], g[1] - 1, g[2])) / 86400000); return Math.min(35, Math.max(1, Math.floor(days / 7) + 1)); })();
    week = Math.min(35, Math.max(1, +(localStorage.getItem('kh.lastWeek') || guess))); sw.value = week; $('in-soan').value = today();
    sw.onchange = () => { localStorage.setItem('kh.lastWeek', sw.value); week = +sw.value; showWeek(); };
    on('in-soan').onchange = () => showWeek();
    on('in-ten').oninput = () => { localStorage.setItem('kh.ten', $('in-ten').value); applyTeacher(); renderChecklist(); showWeek(); };
    on('btn-sample').onclick = async () => { localStorage.setItem('kh.sample', '1'); if (!$('in-ten').value) { $('in-ten').value = 'Vân'; localStorage.setItem('kh.ten', 'Vân'); } await reload(); };
    await reload();
    const isDocx = (f) => /\.docx$/i.test(f.name) && !f.name.startsWith('~$');
    const countOld = (list) => list.filter((f) => /\.doc$/i.test(f.name) && !f.name.startsWith('~$')).length;
    const oldMsg = (n) => (n ? ' (' + n + ' file .doc cũ bị bỏ qua — mở bằng Word, Lưu thành .docx rồi nạp lại)' : '');
    async function pickTkb(files) {
      const list = Array.from(files); const found = [];
      for (const f of list.filter(isDocx)) {
        try { const buf = await readBuf(f); const t = await A.readTables(env, buf); if (t.length >= 2 && A.listTeachers(t).length) found.push({ f, buf }); } catch (err) { /* không phải thời khóa biểu */ }
      }
      if (!found.length) { alert('Không thấy file thời khóa biểu trong lựa chọn (cần file .docx có bảng sáng, bảng chiều, ô dạng “Môn – Giáo viên”).' + oldMsg(countOld(list))); return; }
      found.sort((a, b) => b.f.lastModified - a.f.lastModified);
      await store('tkb', { name: nfc(found[0].f.name), buf: found[0].buf });
      loadNote = found.length > 1 ? 'Thư mục có ' + found.length + ' file thời khóa biểu; đang dùng file mới nhất: ' + nfc(found[0].f.name) + '.' : '';
      await flushUploads();
      await reload();
    }
    async function pickPpct(files) {
      const list = Array.from(files); let ok = 0; let skip = 0;
      for (const f of list.filter(isDocx)) {
        try {
          const buf = await readBuf(f); const r = A.parsePPCT(await A.readTables(env, buf));
          if (r.toan.length || r.hdtn.length || r.cn.length) { await store('p:' + nfc(f.name), { name: nfc(f.name), buf }); ok++; } else skip++;
        } catch (err) { skip++; }
      }
      if (!ok) { alert('Không thấy file kế hoạch giảng dạy (Phụ lục III) môn Toán, HĐTN hoặc Công nghệ trong lựa chọn.' + oldMsg(countOld(list))); return; }
      loadNote = 'Đã nhận ' + ok + ' file kế hoạch giảng dạy' + (skip ? '; bỏ qua ' + skip + ' file không phải kế hoạch (hoặc môn chưa hỗ trợ)' : '') + '.' + oldMsg(countOld(list));
      await flushUploads();
      await reload();
    }
    on('in-tkb-f').onchange = (e) => pickTkb(e.target.files).then(() => { e.target.value = ''; });
    on('in-tkb').onchange = (e) => pickTkb(e.target.files).then(() => { e.target.value = ''; });
    on('in-ppct-f').onchange = (e) => pickPpct(e.target.files).then(() => { e.target.value = ''; });
    on('in-ppct').onchange = (e) => pickPpct(e.target.files).then(() => { e.target.value = ''; });
    on('in-folder').onchange = (e) => addFiles(e.target.files, 'ga').then(() => { e.target.value = ''; });
    on('in-files').onchange = (e) => addFiles(e.target.files, 'ga').then(() => { e.target.value = ''; });
    on('btn-clear').onclick = async () => {
      const onDrive = cloudOn();
      if (!confirm('Xoá tất cả dữ liệu bạn đã nạp (thời khóa biểu, kế hoạch giáo dục, giáo án)?' + (onDrive ? '\n\nCác file này trên Google Drive (thư mục KeHoachGiangDay) cũng được chuyển vào Thùng rác của Drive, khôi phục được trong 30 ngày.' : ''))) return;
      for (const k of await idb.keys()) {
        const s = String(k); if (!(s.startsWith('f:') || s.startsWith('p:') || s === 'tkb' || s === 'template')) continue;
        const rec = await idb.get(k);
        if (onDrive && rec && rec.driveId) { try { await window.KHCloud.trash(rec.driveId); } catch (e) { console.error(e); } }
        await idb.del(k);
      }
      localStorage.removeItem('kh.sample');
      lastSkipped = 0; await reload();
    };
    on('btn-reset').onclick = () => { if (confirm('Xoá phần đã chỉnh tay của tuần ' + week + ' và lập lại từ dữ liệu?')) { localStorage.removeItem(wkKey(week)); showWeek(); } };
    if (DATA.hienChinhSua || /nangcao/.test(location.search)) $('adv').hidden = false;
    on('btn-export').onclick = exportDocx;
    on('btn-save-drive').onclick = saveToDrive;
    initCloud();
    on('btn-preview').onclick = () => previewDocx();
  }
  /** Thay nội dung giáo án đang có bằng file mới (giữ nguyên tên / thư mục để slide, video vẫn gắn đúng bài). */
  async function replaceFile(key, file) {
    if (!/\.docx$/i.test(file.name)) throw new Error('Chỉ nhận file .docx.');
    const rec = { name: P.base(key), buf: await readBuf(file) };
    const dir = P.parseName(key).dir; if (dir) rec.dir = dir;
    await store('f:' + key, rec);
    infoCache.delete(key); await flushUploads(); await reload();
  }
  // Giao diện các tab khác (week.js, library.js, shell.js) dùng qua đối tượng này.
  window.KHApp = {
    week: () => week,
    loading: () => loading,
    setWeek(n) { n = Math.min(35, Math.max(1, +n || 1)); const sw = $('sel-week'); sw.value = n; sw.onchange(); },
    ready: () => !!(ctx && ctx.tkb && ctx.nSlots && st),
    state: () => st,
    rows: weekRows,
    monLabel,
    hasGA: (mon) => !!HAS_GA[mon],
    catalog: () => catalog,
    candidates,
    ppct: () => ppct,
    problems,
    exportDocx,
    async attach(row, key) { await onPickGiaoAn(row, key); renderNotes(); document.dispatchEvent(new Event('kh-week')); wantPreview(); },
    replaceFile,
    dayIsToday(i) { const d = P.weekRange(week, DATA.mauTuan.gocTuan1).days[i]; const t = new Date(); return !!d && d.full === String(t.getDate()).padStart(2, '0') + '/' + String(t.getMonth() + 1).padStart(2, '0') + '/' + t.getFullYear(); },
    dates: () => P.weekRange(week, DATA.mauTuan.gocTuan1),
  };
  document.addEventListener('kh-route', wantPreview);

  init().catch((e) => { console.error(e); document.body.insertAdjacentHTML('afterbegin', '<p style="color:#c62828;padding:12px">Không khởi động được: ' + e.message + '</p>'); });
})();
