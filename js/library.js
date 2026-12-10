/* library.js - Thư viện bài dạy: danh sách giáo án, gắn slide + video, chế độ chiếu.
 * Giáo án lấy từ IndexedDB của trang (cùng nơi trang "Kế hoạch tuần" lưu, đã đồng bộ với Google Drive)
 * và dữ liệu mẫu nếu đang bật. Slide / video / ghi chú lưu trong Firestore (users/{uid}/lessons) qua window.KHCloud.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // gắn sự kiện: thiếu phần tử (HTML cũ còn trong cache trình duyệt, JS đã là bản mới) thì bỏ qua thay vì làm hỏng cả trang
  const on = (id) => document.getElementById(id) || {};
  const P = window.KHPlan; const nfc = P.nfc;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MONS = ['Toán', 'Tin học', 'HĐTN', 'Công nghệ', 'Khác'];
  const C = () => window.KHCloud;
  const signedIn = () => !!(C() && C().status().state === 'in');

  let items = [];          // [{name (khóa: “TOÁN 8/Bài 1.docx”), title, dir, mon, khoi, weeks, tiets, rec?}]
  let meta = new Map();    // lessonId -> {slideUrl, slideFileId, videoUrl, note}
  let cur = null; let tab = 'ga';

  // ------------------------------------------------------------ dữ liệu
  function idbAll() {
    return new Promise((res) => {
      const rq = indexedDB.open('khgd', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onerror = () => res(new Map());
      rq.onsuccess = () => {
        const db = rq.result; const out = new Map();
        const cur_ = db.transaction('kv', 'readonly').objectStore('kv').openCursor();
        cur_.onsuccess = () => { const c = cur_.result; if (!c) { db.close(); res(out); return; } if (String(c.key).startsWith('f:')) out.set(String(c.key).slice(2), c.value); c.continue(); };
        cur_.onerror = () => { db.close(); res(out); };
      };
    });
  }
  async function load() {
    const own = await idbAll();
    const sample = localStorage.getItem('kh.sample') === '1' ? (window.KH_FILES || []).map(nfc) : [];
    const names = Array.from(new Set(sample.concat(Array.from(own.keys())))).sort((a, b) => a.localeCompare(b, 'vi'));
    items = names.map((n) => { const i = P.parseName(n); return { name: n, title: i.name.replace(/\.docx$/i, ''), dir: i.dir, mon: i.mon || 'Khác', khoi: i.khoi, weeks: i.weeks, tiets: i.tiets, rec: own.get(n) || null }; });
    const mi = (x) => MONS.indexOf(x.mon);
    items.sort((a, b) => mi(a) - mi(b) || (a.khoi || 99) - (b.khoi || 99) || a.dir.localeCompare(b.dir, 'vi', { numeric: true }) || a.title.localeCompare(b.title, 'vi', { numeric: true }));
    renderKhoi();
    await loadMeta();
  }
  async function loadMeta() {
    meta = new Map();
    if (signedIn()) {
      // Đồng bộ slide với Drive (cần quyền Drive đầy đủ từ lúc đăng nhập): gắn slide mới vào bài dạy cùng tên giáo án
      try {
        const r = C().status().drive ? await C().syncSlides(() => {}) : null; const msg = $('acct-msg');
        if (r && msg) {
          msg.className = 'acct-msg ok';
          msg.textContent = 'Slide trên Drive: ' + r.total + ' file' + (r.linked ? ', vừa gắn ' + r.linked + ' bài' : '') +
            (r.unmatched.length ? '. ' + r.unmatched.length + ' file chưa khớp tên giáo án nào: ' + r.unmatched.slice(0, 5).join(', ') + (r.unmatched.length > 5 ? '…' : '') : '.');
        }
      } catch (e) { console.error(e); }
      try { meta = await C().listLessons(); } catch (e) { console.error(e); }
    }
    render();
  }
  const m = (it) => (C() ? meta.get(C().lessonId(it.name)) : null) || {};
  async function bufOf(it) {
    if (it.rec) return it.rec.buf;
    const r = await fetch('data/giaoan/' + encodeURIComponent(it.name));
    if (!r.ok) throw new Error('Không tải được giáo án (' + r.status + ').');
    return r.arrayBuffer();
  }

  // ------------------------------------------------------------ danh sách
  const box = (v, lab, n) => '<label><input type="checkbox" value="' + esc(v) + '" checked> ' + esc(lab) + (n != null ? ' <span class="muted">(' + n + ')</span>' : '') + '</label>';
  const khoiKey = (it) => (it.khoi ? String(it.khoi) : '-');
  function renderFilters() {
    $('f-mon').innerHTML = MONS.map((x) => box(x, x)).join('');
    on('f-mon').onchange = render; on('f-khoi').onchange = render;
  }
  /** Bộ lọc lớp (khối 6–9) theo các lớp có trong danh sách, cuối cùng là “Chưa rõ”; mặc định chọn hết. */
  function renderKhoi() {
    const cnt = {}; items.forEach((it) => { const k = khoiKey(it); cnt[k] = (cnt[k] || 0) + 1; });
    const ks = Object.keys(cnt).sort((a, b) => (a === '-' ? 99 : +a) - (b === '-' ? 99 : +b));
    $('f-khoi').innerHTML = ks.map((k) => box(k, k === '-' ? 'Chưa rõ' : 'Lớp ' + k, cnt[k])).join('');
    $('g-khoi').hidden = !ks.length;
  }
  function render() {
    const q = nfc($('q').value).toLowerCase().trim();
    const mons = Array.from($('f-mon').querySelectorAll('input:checked')).map((i) => i.value);
    const khois = Array.from($('f-khoi').querySelectorAll('input:checked')).map((i) => i.value);
    const noS = $('f-noslide').checked; const noV = $('f-novideo').checked;
    const rows = items.filter((it) => mons.includes(it.mon) && khois.includes(khoiKey(it)) && (!q || it.name.toLowerCase().includes(q)) && (!noS || !m(it).slideUrl) && (!noV || !m(it).videoUrl));
    $('tbl').tBodies[0].innerHTML = rows.map((it, i) => {
      const x = m(it);
      return '<tr data-i="' + items.indexOf(it) + '"><td>' + esc(it.title) + (it.dir ? '<div class="dir">' + esc(it.dir) + '</div>' : '') + '</td><td>' + esc(it.mon) + '</td><td class="c">' + (it.khoi || '') + '</td>' +
        '<td class="c ' + (x.slideUrl ? 'yes">✓' : 'no">—') + '</td><td class="c ' + (x.videoUrl ? 'yes">✓' : 'no">—') + '</td></tr>';
    }).join('');
    $('empty').hidden = items.length > 0;
    const nS = items.filter((it) => m(it).slideUrl).length; const nV = items.filter((it) => m(it).videoUrl).length;
    $('count').textContent = items.length ? rows.length + '/' + items.length + ' giáo án · ' + nS + ' có slide · ' + nV + ' có video' : '';
  }

  // ------------------------------------------------------------ chi tiết bài
  function open(it) {
    cur = it; const x = m(it);
    $('d-title').textContent = it.title + (it.khoi ? ' · ' + it.mon + ' ' + it.khoi : '');
    $('d-ga').textContent = it.rec && it.rec.driveId ? 'Đã lưu trên Google Drive' : it.rec ? 'Chỉ có trên máy này' : 'Dữ liệu mẫu';
    const ga = $('d-ga-open'); ga.hidden = !(it.rec && it.rec.driveId); if (!ga.hidden) ga.href = 'https://drive.google.com/file/d/' + it.rec.driveId + '/view';
    $('d-slide').value = x.slideUrl || ''; $('d-video').value = x.videoUrl || ''; $('d-note').value = x.note || '';
    const can = signedIn();
    ['d-slide', 'd-video', 'd-note', 'd-save', 'd-slide-file'].forEach((id) => { $(id).disabled = !can; });
    $('d-msg').textContent = can ? '' : 'Đăng nhập Google để gắn slide, video.'; $('d-msg').className = 'st';
    $('detail').hidden = false; document.querySelector('.lib').classList.add('open');
    setTab('ga'); window.scrollTo(0, 0);
  }
  function close() { cur = null; $('detail').hidden = true; document.querySelector('.lib').classList.remove('open'); $('d-view').innerHTML = ''; }

  /** Link Google Slides / Drive / YouTube → địa chỉ nhúng được trong iframe. */
  function embed(url, kind) {
    if (!url) return '';
    let r;
    if ((r = url.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/))) return 'https://docs.google.com/presentation/d/' + r[1] + '/embed?start=false&loop=false&delayms=60000';
    if ((r = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/))) return 'https://drive.google.com/file/d/' + r[1] + '/preview';
    if ((r = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{6,})/))) return 'https://www.youtube-nocookie.com/embed/' + r[1] + (kind === 'video' ? '?rel=0' : '');
    return /^https:\/\//.test(url) ? url : '';
  }
  async function renderDoc(box) {
    box.innerHTML = '<p class="muted">Đang mở giáo án…</p>';
    try {
      const buf = await bufOf(cur); box.innerHTML = '';
      await window.docx.renderAsync(new Blob([buf]), box, null, { className: 'docx', inWrapper: true, breakPages: true });
    } catch (e) { box.innerHTML = '<p class="status err">' + esc(e.message) + '</p>'; }
  }
  function setTab(t) {
    tab = t;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('act', b.dataset.tab === t));
    const box = $('d-view'); const x = m(cur);
    if (t === 'ga') { renderDoc(box); return; }
    const url = t === 'slide' ? x.slideUrl : x.videoUrl; const src = embed(url, t);
    box.innerHTML = src ? '<iframe src="' + esc(src) + '" allow="autoplay; fullscreen" allowfullscreen></iframe><p class="muted">Không hiện? <a href="' + esc(url) + '" target="_blank" rel="noopener">Mở trong tab mới</a> (cần đăng nhập Google trên trình duyệt).</p>'
      : '<p class="muted">Chưa có ' + (t === 'slide' ? 'slide' : 'video') + '. ' + (signedIn() ? 'Dán link ở cột bên phải rồi bấm Lưu.' : 'Đăng nhập để gắn.') + '</p>';
  }
  async function save() {
    const msg = $('d-msg');
    try {
      const patch = { slideUrl: $('d-slide').value.trim(), videoUrl: $('d-video').value.trim(), note: $('d-note').value.trim().slice(0, 2000) };
      ['slideUrl', 'videoUrl'].forEach((k) => { if (patch[k] && !/^https:\/\//.test(patch[k])) throw new Error('Link phải bắt đầu bằng https://'); });
      msg.textContent = 'Đang lưu…'; msg.className = 'st';
      await C().saveLesson(cur.name, patch);
      meta.set(C().lessonId(cur.name), Object.assign({}, m(cur), patch));
      msg.textContent = 'Đã lưu.'; msg.className = 'st ok'; render(); if (tab !== 'ga') setTab(tab);
    } catch (e) { console.error(e); msg.textContent = e.message; msg.className = 'st bad'; }
  }
  async function uploadSlide(file) {
    const msg = $('d-msg');
    try {
      msg.textContent = 'Đang tải slide lên Google Drive…'; msg.className = 'st';
      const f = await C().upload('slide', nfc(file.name), await file.arrayBuffer(), file.type, { kind: 'slide', giaoan: cur.name.slice(0, 100) });
      $('d-slide').value = f.webViewLink || 'https://drive.google.com/file/d/' + f.id + '/view';
      await C().saveLesson(cur.name, { slideUrl: $('d-slide').value, slideFileId: f.id });
      meta.set(C().lessonId(cur.name), Object.assign({}, m(cur), { slideUrl: $('d-slide').value, slideFileId: f.id }));
      msg.textContent = 'Đã tải slide lên Drive (KeHoachGiangDay/slide).'; msg.className = 'st ok'; render(); setTab('slide');
    } catch (e) { console.error(e); msg.textContent = e.message; msg.className = 'st bad'; }
  }

  // ------------------------------------------------------------ chế độ chiếu (iPad → tivi qua AirPlay / HDMI)
  function present(what) {
    const x = m(cur); const pv = $('present'); pv.hidden = false;
    if (!what) what = x.slideUrl ? 'slide' : 'ga';
    const url = what === 'slide' ? x.slideUrl : what === 'video' ? x.videoUrl : '';
    const doc = $('p-doc'); const fr = $('p-frame'); const op = $('p-open');
    if (what === 'ga' || !embed(url, what)) {
      fr.src = 'about:blank'; doc.hidden = false; renderDoc(doc); op.hidden = true;
      if (what !== 'ga') doc.insertAdjacentHTML('afterbegin', '<p class="status err">Chưa có ' + what + ' cho bài này, đang hiện giáo án.</p>');
    } else { doc.hidden = true; doc.innerHTML = ''; fr.src = embed(url, what); op.hidden = false; op.href = url; }
    if (pv.requestFullscreen && !document.fullscreenElement) pv.requestFullscreen().catch(() => { /* iPad cũ: vẫn phủ kín màn hình bằng CSS */ });
  }
  function unpresent() {
    $('present').hidden = true; $('p-frame').src = 'about:blank'; $('p-doc').innerHTML = '';
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }

  // ------------------------------------------------------------ tài khoản
  function renderCloud() {
    const c = C(); const s = c ? c.status() : { state: 'loading' };
    $('acct').hidden = s.state === 'off';
    $('acct-who').textContent = s.state === 'in' ? (s.user.name || s.user.email) : s.state === 'loading' ? 'Đang kết nối…' : 'Chưa đăng nhập: chỉ xem, chưa gắn được slide, video.';
    $('btn-login').hidden = s.state !== 'out';
    $('btn-drive').hidden = !(s.state === 'in' && !s.drive);
    $('btn-logout').hidden = s.state !== 'in';
  }
  const act = (fn) => async () => { try { await fn(); } catch (e) { console.error(e); $('acct-msg').textContent = e.message; $('acct-msg').className = 'acct-msg err'; } };
  let lastUid = null;
  document.addEventListener('kh-cloud', () => {
    renderCloud();
    const s = C().status(); const uid = s.state === 'in' ? s.user.uid : '';
    if (uid !== lastUid && s.state !== 'loading') { lastUid = uid; loadMeta(); if (cur) open(cur); }
  });

  // ------------------------------------------------------------ khởi động
  renderFilters();
  on('q').oninput = render; on('f-noslide').onchange = render; on('f-novideo').onchange = render;
  $('tbl').tBodies[0].onclick = (e) => { const tr = e.target.closest('tr'); if (tr) open(items[+tr.dataset.i]); };
  on('d-close').onclick = close;
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
  on('d-save').onclick = save;
  on('d-slide-file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadSlide(f); };
  on('d-present').onclick = () => present();
  document.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => present(b.dataset.p); });
  on('p-close').onclick = unpresent;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('present').hidden) unpresent(); });
  on('btn-login').onclick = act(() => C().signIn());
  on('btn-drive').onclick = act(() => C().connectDrive());
  on('btn-logout').onclick = act(() => C().signOut());
  if (C()) renderCloud();
  load().catch((e) => { console.error(e); $('empty').hidden = false; });
})();
