/* app.js - giao diện trang web */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const env = { JSZip: window.JSZip, DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer };
  const DATA = window.KH_LICH;
  const P = window.KHPlan;
  const A = window.KHAuto;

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
  let user = null;             // giáo viên đang đăng nhập (mục trong DATA.giaoVienDuocPhep)
  let week = 1;
  let catalog = [];            // [{key, name, info}] giáo án
  let ctx = null;              // {tkb, ppct, nTkbSlots}
  let ownCount = 0; let lastSkipped = 0;
  let src = { tkb: '', ppct: [] };

  const nfc = P.nfc;
  const say = (el, msg, cls) => { el.textContent = msg; el.className = 'status' + (cls ? ' ' + cls : ''); };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fmtDate = (iso) => { const m = (iso || '').match(/^(\d{4})-(\d\d)-(\d\d)$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  const readBuf = (file) => file.arrayBuffer();
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // ---------------------------------------------------------- dữ liệu nguồn
  const bundled = (window.KH_FILES || []).map(nfc);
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
  const DEFAULT_PPCT = ['ke-hoach-toan-7.docx', 'ke-hoach-hdtn-7.docx', 'ke-hoach-cong-nghe-6.docx'];

  async function loadCtx() {
    const keys = await idb.keys();
    const own = keys.filter((k) => String(k).startsWith('f:')).map((k) => k.slice(2));
    ownCount = own.length;
    const names = Array.from(new Set(bundled.concat(own))).sort((x, y) => x.localeCompare(y, 'vi'));
    catalog = names.map((n) => ({ key: n, name: n, info: P.parseName(n) }));
    // thời khóa biểu
    const tk = await idb.get('tkb');
    src.tkb = tk ? tk.name : '';
    const tkBuf = tk ? tk.buf : await fetchBuf('data/mac-dinh/thoi-khoa-bieu.docx');
    const tkb = A.parseTKB(await A.readTables(env, tkBuf), user);
    let nSlots = 0; ['sang', 'chieu'].forEach((b) => tkb[b].forEach((l) => l.forEach((s) => { if (s.mon !== 'Chào cờ' && s.mon !== 'SHCN' && s.mon !== 'SH Đội') nSlots++; })));
    // kế hoạch giáo dục
    const pk = keys.filter((k) => String(k).startsWith('p:'));
    const ppct = { toan: [], hdtn: [], cn: [] }; src.ppct = [];
    const bufs = [];
    if (pk.length) for (const k of pk) { const r = await idb.get(k); bufs.push([r.name, r.buf]); }
    else for (const f of DEFAULT_PPCT) bufs.push([f, await fetchBuf('data/mac-dinh/' + f)]);
    for (const [name, buf] of bufs) {
      let r; try { r = A.parsePPCT(await A.readTables(env, buf)); } catch (e) { r = { toan: [], hdtn: [], cn: [] }; }
      src.ppct.push({ name, toan: r.toan.length, hdtn: r.hdtn.length, cn: r.cn.length });
      Object.keys(ppct).forEach((m) => { ppct[m] = ppct[m].concat(r[m]); });
    }
    ctx = { tkb, ppct, nSlots };
  }

  function renderChecklist() {
    const ul = $('checklist'); if (!ul) return;
    const items = [];
    const add = (cls, text) => items.push('<li class="' + cls + '">' + text + '</li>');
    if (ctx) {
      add(ctx.nSlots ? '' : 'bad', 'Thời khóa biểu: ' + (src.tkb ? '<i>' + esc(src.tkb) + '</i>' : 'file có sẵn') + ' — ' + (ctx.nSlots ? 'tìm thấy ' + ctx.nSlots + ' tiết dạy của “' + esc(user.tenNgan) + '” mỗi tuần' : 'KHÔNG thấy tên “' + esc(user.tenNgan) + '” (hoặc môn của bạn) trong thời khóa biểu'));
      const n = (m) => src.ppct.reduce((t, x) => t + x[m], 0);
      [['Toán', 'toan'], ['HĐTN', 'hdtn'], ['Công nghệ', 'cn']].forEach(([lab, m]) => add(n(m) ? '' : 'bad', 'Kế hoạch giáo dục ' + lab + ': ' + (n(m) ? n(m) + ' dòng' : 'chưa có')));
      if (src.ppct.some((x) => !x.toan && !x.hdtn && !x.cn)) add('warn', 'Có file kế hoạch giáo dục không đọc được bảng: ' + src.ppct.filter((x) => !x.toan && !x.hdtn && !x.cn).map((x) => '<i>' + esc(x.name) + '</i>').join(', '));
    }
    const by = (m) => catalog.filter((x) => x.info.mon === m).length;
    [['Toán', 'Toán'], ['HĐTN', 'HĐTN'], ['Công nghệ', 'Công nghệ']].forEach(([lab, m]) => add(by(m) ? '' : 'bad', 'Giáo án ' + lab + ': ' + (by(m) ? by(m) + ' file' : 'chưa có')));
    const noWeek = catalog.filter((x) => !x.info.mon || !x.info.weeks.length);
    if (noWeek.length) add('warn', noWeek.length + ' file giáo án không nhận ra môn/tuần từ tên file: ' + noWeek.slice(0, 3).map((x) => '<i>' + esc(x.name.replace(/\.docx$/i, '')) + '</i>').join(', ') + (noWeek.length > 3 ? '…' : ''));
    if (lastSkipped) add('warn', 'Bỏ qua ' + lastSkipped + ' file .doc cũ — hãy mở bằng Word, Lưu thành .docx rồi nạp lại.');
    if (ownCount) add('', 'Bạn đã nạp ' + ownCount + ' file giáo án riêng (được ưu tiên hơn file có sẵn).');
    $('checklist').innerHTML = items.join('');
  }

  // ---------------------------------------------------------- lập kế hoạch tuần
  function planNow() {
    return A.plan(week, { tkb: ctx.tkb, ppct: ctx.ppct, catalog: catalog.map((c) => ({ key: c.key, name: c.name })), gv: user, goc: DATA.mauTuan.gocTuan1 }, { ngaySoan: fmtDate($('in-soan').value) });
  }
  function showWeek() {
    const rng = P.weekRange(week, DATA.mauTuan.gocTuan1);
    $('week-range').textContent = 'Từ ' + rng.tu + ' đến ' + rng.den;
    const box = $('notes');
    if (!ctx) { box.innerHTML = ''; return; }
    const p = planNow();
    const items = p.lich.days.reduce((n, d) => n + d.sang.length + d.chieu.length, 0);
    const li = [];
    li.push('<li>Tuần ' + week + ': ' + items + ' tiết trong lịch báo giảng, ' + p.lessons.length + ' giáo án (' + p.lessons.map((l) => (l.mode === 'sent' ? 'đã gửi tuần ' + l.sentWeek : 'đầy đủ')).join(', ') + ').</li>');
    p.notes.forEach((n) => li.push('<li class="warn">' + esc(n) + '</li>'));
    if (!items) li.push('<li class="bad">Không có tiết nào trong tuần này — kiểm tra thời khóa biểu.</li>');
    box.innerHTML = li.join('');
  }

  async function addFiles(fileList, kind) {
    let n = 0; let skipped = 0;
    for (const f of Array.from(fileList)) {
      const nm = nfc(f.name);
      if (nm.startsWith('~$')) continue;
      if (!/\.docx$/i.test(nm)) { if (/\.doc$/i.test(nm)) skipped++; continue; }
      if (kind === 'ppct') await idb.put('p:' + nm, { name: nm, buf: await readBuf(f) });
      else await idb.put('f:' + nm, { name: nm, buf: await readBuf(f) });
      n++;
    }
    lastSkipped = skipped;
    await reload();
    if (!n) alert('Không tìm thấy file .docx nào trong lựa chọn của bạn.' + (skipped ? '\nFile .doc cũ cần mở bằng Word và Lưu thành .docx.' : ''));
  }
  async function reload() {
    try { await loadCtx(); } catch (e) { console.error(e); alert('Không đọc được dữ liệu: ' + e.message); }
    renderChecklist(); showWeek();
  }

  // ---------------------------------------------------------- tạo / xem trước / xuất file
  const chuongCache = new Map();
  /** Giáo án không ghi dòng "CHƯƠNG …" -> lấy từ giáo án khác cùng chương (theo số La Mã trong kế hoạch giáo dục). */
  async function findChuong(l, buf) {
    try { const me = await KHGD.inspectSource(env, buf); if (me.titles.some((t) => /^CHƯƠNG/i.test(t))) return ''; } catch (e) { /* bỏ qua */ }
    const roman = ((l.chuongPpct || '').match(/CHƯƠNG\s+([IVXL]+)/i) || [])[1];
    if (!roman) return '';
    const cfgTen = user && user.chuongToan && user.chuongToan[roman]; if (cfgTen) return cfgTen;
    if (chuongCache.has(roman)) return chuongCache.get(roman);
    const re = new RegExp('^CHƯƠNG\\s+' + roman + '\\b', 'i');
    const near = catalog.filter((c) => c.info.mon === 'Toán' && c.info.phan !== 'Hình học' && c.key !== l.key)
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
    const p = planNow(); const sources = {};
    for (const l of p.lessons) sources[l.key] = await getBuf(l.key);
    for (const l of p.lessons) if (l.mon === 'Toán' && !l.chuong) l.chuong = await findChuong(l, sources[l.key]);
    const lich = Object.assign({}, p.lich, { giaoVien: user.ten, to: user.to || '', days: p.lich.days.map((d) => ({ thu: d.thu, ngay: d.ngay, sang: d.sang.map(({ key, ...r }) => r), chieu: d.chieu.map(({ key, ...r }) => r) })) });
    const lessons = p.lessons.map((l) => ({ mon: l.mon, key: l.key, mode: l.mode, sentWeek: l.sentWeek, chuong: l.chuong, monLine: l.monLine, timeLine: l.timeLine }));
    return KHGD.build({ env, template, lich, lessons, sources });
  }
  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  async function exportDocx() {
    const out = $('st-export'); const btn = $('btn-export');
    try {
      btn.disabled = true; say(out, 'Đang tạo file…');
      const data = await buildCurrent();
      const blob = new Blob([data], { type: DOCX_MIME });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'KHGH Tuần ' + week + '.docx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      say(out, 'Đã tạo “KHGH Tuần ' + week + '.docx”.', 'ok');
    } catch (e) {
      console.error(e); say(out, 'Lỗi: ' + (e && e.message ? e.message : e), 'err');
    } finally { btn.disabled = false; }
  }

  async function previewDocx() {
    const out = $('st-export'); const btn = $('btn-preview'); const box = $('preview');
    try {
      btn.disabled = true; say(out, 'Đang dựng bản xem trước…');
      const data = await buildCurrent();
      box.innerHTML = '';
      if (!window.docx || !window.docx.renderAsync) throw new Error('Thiếu thư viện xem trước (docx-preview).');
      await window.docx.renderAsync(new Blob([data], { type: DOCX_MIME }), box, null, { className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false });
      $('sec-preview').hidden = false;
      $('sec-preview').scrollIntoView({ behavior: 'smooth' });
      say(out, 'Xem trước bên dưới. Hài lòng thì bấm “Xuất file Word”; cần sửa chữ thì sửa tiếp trong Word.', 'ok');
    } catch (e) {
      console.error(e); say(out, 'Lỗi: ' + (e && e.message ? e.message : e), 'err');
    } finally { btn.disabled = false; }
  }

  // ---------------------------------------------------------- đăng nhập
  const norm = (s) => nfc(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  function checkLogin(ten, truong) {
    const list = DATA.giaoVienDuocPhep || [];
    return list.find((g) => norm(g.ten) === norm(ten) && norm(truong).indexOf(norm(g.truong)) >= 0 && norm(truong).length <= norm(g.truong).length + 12) || null;
  }

  // ---------------------------------------------------------- khởi động
  async function init() {
    await idb.open();
    const enter = (g) => {
      sessionStorage.setItem('kh.user', JSON.stringify(g));
      $('login').hidden = true; $('app').hidden = false;
      $('who').textContent = g.ten + ' — ' + g.truong;
      user = Object.assign({ tenNgan: g.ten.split(/\s+/).pop(), mon: ['Toán', 'HĐTNHN', 'Công nghệ'], chuNhiem: '' }, g);
      reload();
    };
    const saved = (() => { try { return JSON.parse(sessionStorage.getItem('kh.user') || 'null'); } catch (e) { return null; } })();
    $('login-form').onsubmit = (ev) => {
      ev.preventDefault();
      const g = checkLogin($('lg-ten').value, $('lg-truong').value);
      if (!g) { say($('lg-msg'), 'Không tìm thấy giáo viên này trong danh sách. Hãy nhập đúng họ tên và tên trường.', 'err'); return; }
      enter(g);
    };
    $('btn-logout').onclick = () => { sessionStorage.removeItem('kh.user'); location.reload(); };
    if (saved && checkLogin(saved.ten, saved.truong)) enter(saved);
    const sw = $('sel-week');
    for (let i = 1; i <= 40; i++) { const o = document.createElement('option'); o.value = i; o.textContent = i; sw.appendChild(o); }
    const guess = (() => { const t = new Date(); const g = DATA.mauTuan.gocTuan1.split('-').map(Number); const days = Math.floor((t - new Date(g[0], g[1] - 1, g[2])) / 86400000); return Math.min(40, Math.max(1, Math.floor(days / 7) + 1)); })();
    week = Math.min(40, Math.max(1, +(localStorage.getItem('kh.lastWeek') || guess))); sw.value = week; $('in-soan').value = today();
    sw.onchange = () => { localStorage.setItem('kh.lastWeek', sw.value); week = +sw.value; showWeek(); };
    $('in-soan').onchange = () => showWeek();
    $('in-tkb').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (!/\.docx$/i.test(f.name)) { alert('Hãy chọn file thời khóa biểu dạng .docx (file .doc cũ: mở bằng Word, Lưu thành .docx).'); e.target.value = ''; return; }
      const buf = await readBuf(f);
      try { await A.readTables(env, buf); } catch (err) { alert('Không đọc được file này: ' + err.message); e.target.value = ''; return; }
      await idb.put('tkb', { name: nfc(f.name), buf }); e.target.value = ''; await reload();
    };
    $('in-ppct').onchange = async (e) => {
      const fl = Array.from(e.target.files); if (!fl.length) return;
      for (const k of await idb.keys()) if (String(k).startsWith('p:')) await idb.del(k);
      await addFiles(fl, 'ppct'); e.target.value = '';
    };
    $('in-folder').onchange = (e) => addFiles(e.target.files, 'ga').then(() => { e.target.value = ''; });
    $('in-files').onchange = (e) => addFiles(e.target.files, 'ga').then(() => { e.target.value = ''; });
    $('btn-clear').onclick = async () => {
      if (!confirm('Xoá tất cả dữ liệu bạn đã nạp (thời khóa biểu, kế hoạch giáo dục, giáo án) và quay về dữ liệu có sẵn?')) return;
      for (const k of await idb.keys()) { const s = String(k); if (s.startsWith('f:') || s.startsWith('p:') || s === 'tkb' || s === 'template') await idb.del(k); }
      lastSkipped = 0; await reload();
    };
    $('btn-export').onclick = exportDocx;
    $('btn-preview').onclick = previewDocx;
  }
  init().catch((e) => { console.error(e); document.body.insertAdjacentHTML('afterbegin', '<p style="color:#c62828;padding:12px">Không khởi động được: ' + e.message + '</p>'); });
})();
