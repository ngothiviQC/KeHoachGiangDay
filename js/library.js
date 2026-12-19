/* library.js - Thư viện bài dạy: danh sách (gom theo bài), chi tiết bài (giáo án · slide · video), chế độ chiếu.
 * Giáo án lấy từ IndexedDB của trang (cùng nơi tab Dữ liệu lưu, đã đồng bộ với Google Drive) và dữ liệu mẫu nếu đang bật.
 * Slide / video / ghi chú lưu trong Firestore (users/{uid}/lessons) qua window.KHCloud.
 * Tài khoản, đồng bộ Drive, định tuyến tab nằm ở app.js / shell.js.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // gắn sự kiện: thiếu phần tử (HTML cũ còn trong cache trình duyệt) thì bỏ qua thay vì làm hỏng cả trang
  const on = (id) => document.getElementById(id) || {};
  const P = window.KHPlan; const nfc = P.nfc;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MONS = ['Toán', 'Tin học', 'HĐTN', 'Công nghệ', 'Khác'];
  const C = () => window.KHCloud;
  const signedIn = () => !!(C() && C().status().state === 'in');
  const noDia = (s) => P.nfc(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

  let items = [];          // [{name (khóa: “TOÁN 8/Bài 1.docx”), title, dir, mon, khoi, phan, weeks, tiets, rec?}]
  let meta = new Map();    // lessonId -> {slideUrl, slideFileId, videoUrl, note}
  let cur = null; let tab = 'ga'; let presenting = false;
  const offGroups = new Set();   // nhóm môn đang bỏ chọn
  let loaded; let loadSeq = 0;

  // ------------------------------------------------------------ dữ liệu
  function idbAll() {
    return new Promise((res) => {
      const rq = indexedDB.open('khgd', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onerror = () => res(new Map());
      rq.onsuccess = () => {
        const db = rq.result; const out = new Map();
        if (!db.objectStoreNames.contains('kv')) { db.close(); res(out); return; }
        const cur_ = db.transaction('kv', 'readonly').objectStore('kv').openCursor();
        cur_.onsuccess = () => { const c = cur_.result; if (!c) { db.close(); res(out); return; } if (String(c.key).startsWith('f:')) out.set(String(c.key).slice(2), c.value); c.continue(); };
        cur_.onerror = () => { db.close(); res(out); };
      };
    });
  }
  const groupOf = (it) => it.mon + '|' + (it.khoi || '') + '|' + (it.mon === 'Toán' ? it.phan || '' : '');
  const groupLabel = (g) => { const [mon, khoi, phan] = g.split('|'); return mon + (khoi ? ' ' + khoi : '') + (phan ? ' – ' + phan : ''); };
  const hkOf = (it) => {
    if (it.weeks.length) return Math.min.apply(null, it.weeks) <= 18 ? 1 : 2;
    return /HK\s*II/i.test(it.name) ? 2 : /HK\s*I/i.test(it.name) ? 1 : 0;
  };
  const mk = (name, own) => {
    const i = P.parseName(name);
    return { name, title: i.name.replace(/\.docx$/i, ''), dir: i.dir, mon: i.mon || 'Khác', khoi: i.khoi, phan: i.phan, weeks: i.weeks, tiets: i.tiets, rec: (own && own.get(name)) || null };
  };
  async function load() {
    const seq = ++loadSeq;
    const own = await idbAll();
    const sample = localStorage.getItem('kh.sample') === '1' ? (window.KH_FILES || []).map(nfc) : [];
    const names = Array.from(new Set(sample.concat(Array.from(own.keys()))));
    items = names.map((n) => mk(n, own));
    const mi = (x) => MONS.indexOf(x.mon);
    const w0 = (x) => (x.weeks.length ? Math.min.apply(null, x.weeks) : 99);
    items.sort((a, b) => w0(a) - w0(b) || mi(a) - mi(b) || (a.khoi || 99) - (b.khoi || 99) || a.dir.localeCompare(b.dir, 'vi', { numeric: true }) || a.title.localeCompare(b.title, 'vi', { numeric: true }));
    if (seq !== loadSeq) return;
    renderGroups();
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
    render(); changed();
  }
  const changed = () => document.dispatchEvent(new Event('kh-lib'));
  const m = (it) => (C() && it ? meta.get(C().lessonId(it.name)) : null) || {};
  const find = (key) => items.find((x) => x.name === key) || mk(nfc(key), null);
  async function bufOf(it) {
    if (it.rec) return it.rec.buf;
    const r = await fetch('data/giaoan/' + encodeURIComponent(it.name));
    if (!r.ok) throw new Error('Không tải được giáo án (' + r.status + ').');
    return r.arrayBuffer();
  }

  // ------------------------------------------------------------ tên bài, tuần, tiết
  const ACR = /(?<![\p{L}\p{N}])(btc|ltc|ktgk|ktck|hđthtn|hđtn|stem|iii|ii|iv|vi|ix|x|i)(?![\p{L}\p{N}])/giu;
  function niceTitle(it) {
    const segs = it.title.split('_').map((s) => s.trim()).filter(Boolean);
    let t = '';
    if (segs.length > 1) t = segs.slice(1).filter((s) => !/^(tuan|hk)/.test(noDia(s))).join(' · ');
    if (!t) t = it.tiets.length ? 'Tiết ' + it.tiets.join(', ') : it.title;
    t = t.toLocaleLowerCase('vi').replace(ACR, (x) => x.toUpperCase());
    return t.charAt(0).toLocaleUpperCase('vi') + t.slice(1);
  }
  const subLabel = (it) => it.mon + (it.khoi ? ' ' + it.khoi : '') + (it.mon === 'Toán' && it.phan ? ' – ' + it.phan : '');
  function range(arr) {
    const a = Array.from(new Set(arr)).sort((x, y) => x - y); if (!a.length) return '';
    return a.every((v, i) => !i || v === a[i - 1] + 1) && a.length > 1 ? a[0] + '–' + a[a.length - 1] : a.join(', ');
  }
  /** Tiết PPCT: HĐTN / Công nghệ ghi trong tên file; Toán lấy từ kế hoạch giáo dục theo tuần + phần (Đại số / Hình học). */
  function tietOf(it) {
    if (it.tiets.length) return range(it.tiets);
    const A = window.KHApp; if (it.mon !== 'Toán' || !A || !it.weeks.length) return '';
    const set = [];
    (A.ppct().toan || []).forEach((e) => { if ((!it.phan || e.phan === it.phan) && (e.weeks || []).some((w) => it.weeks.indexOf(w) >= 0)) set.push.apply(set, e.tiets || []); });
    return range(set);
  }

  // ------------------------------------------------------------ danh sách
  function renderGroups() {
    const cnt = {}; items.forEach((it) => { const g = groupOf(it); cnt[g] = (cnt[g] || 0) + 1; });
    const gs = Object.keys(cnt).sort((a, b) => { const [ma, ka, pa] = a.split('|'); const [mb, kb, pb] = b.split('|'); return MONS.indexOf(ma) - MONS.indexOf(mb) || (+ka || 99) - (+kb || 99) || pa.localeCompare(pb, 'vi'); });
    $('f-mon').innerHTML = gs.map((g) => '<label class="ck"><input type="checkbox" value="' + esc(g) + '"' + (offGroups.has(g) ? '' : ' checked') + '> <span>' + esc(groupLabel(g)) + ' <span class="n">(' + cnt[g] + ')</span></span></label>').join('') || '<p class="muted">Chưa có giáo án</p>';
  }
  function render() {
    const q = nfc($('q').value).toLowerCase().trim();
    const noS = $('f-noslide').checked; const noV = $('f-novideo').checked;
    const hk = { 1: $('f-hk1').checked, 2: $('f-hk2').checked, 0: true };
    const rows = items.filter((it) => !offGroups.has(groupOf(it)) && hk[hkOf(it)] && (!q || noDia(it.name).includes(noDia(q))) && (!noS || !m(it).slideUrl) && (!noV || !m(it).videoUrl));
    $('tbl').tBodies[0].innerHTML = rows.map((it) => {
      const x = m(it);
      return '<tr data-i="' + items.indexOf(it) + '"><td>' + esc(range(it.weeks) || '—') + '</td><td>' + esc(tietOf(it) || '—') + '</td>' +
        '<td><div class="t">' + esc(niceTitle(it)) + '</div><div class="sub">' + esc(subLabel(it)) + (it.dir ? ' · ' + esc(it.dir) : '') + '</div></td>' +
        '<td class="c yes">✓</td><td class="c ' + (x.slideUrl ? 'yes">✓' : 'no">—') + '</td><td class="c ' + (x.videoUrl ? 'yes">✓' : 'no">—') + '</td>' +
        '<td class="act"><span class="btn sm">Mở</span></td></tr>';
    }).join('');
    $('empty').hidden = items.length > 0;
    const nS = items.filter((it) => m(it).slideUrl).length; const nV = items.filter((it) => m(it).videoUrl).length;
    $('count').textContent = items.length ? (rows.length < items.length ? rows.length + '/' : '') + items.length + ' bài · ' + items.length + ' có giáo án · ' + nS + ' có slide · ' + nV + ' có video' : '';
  }

  // ------------------------------------------------------------ chi tiết bài
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  const slideName = (u) => (/docs\.google\.com\/presentation/.test(u) ? 'Google Slides' : /drive\.google\.com/.test(u) ? 'File trên Google Drive' : hostOf(u));
  const videoName = (u) => (/youtu/.test(u) ? 'YouTube (' + hostOf(u) + ')' : /drive\.google\.com/.test(u) ? 'File trên Google Drive' : hostOf(u));
  const setTick = (id, ok) => { const el = $(id); el.textContent = ok ? '✓' : '—'; el.className = 'tick' + (ok ? '' : ' no'); };

  function fillDetail(it) {
    const x = m(it); const can = signedIn();
    $('d-title').textContent = niceTitle(it);
    $('d-sub').textContent = subLabel(it) + (it.weeks.length ? ' · Tuần ' + range(it.weeks) : '') + (tietOf(it) ? ' · Tiết ' + tietOf(it) : '');
    const drive = it.rec && it.rec.driveId;
    $('d-ga').textContent = it.title + '.docx · ' + (drive ? 'đã lưu trên Google Drive' : it.rec ? 'chỉ có trên máy này' : 'dữ liệu mẫu');
    const ga = $('d-ga-open'); ga.hidden = !drive; if (drive) ga.href = 'https://drive.google.com/file/d/' + it.rec.driveId + '/view';
    $('d-ga-replace').hidden = !it.rec; setTick('t-ga', true);
    $('d-slide').value = x.slideUrl || ''; $('d-video').value = x.videoUrl || ''; $('d-note').value = x.note || '';
    $('d-slide-name').textContent = x.slideUrl ? slideName(x.slideUrl) : 'Chưa có slide';
    const so = $('d-slide-open'); so.hidden = !x.slideUrl; if (x.slideUrl) so.href = x.slideUrl; so.textContent = /presentation/.test(x.slideUrl || '') ? 'Mở bằng Slides' : 'Mở slide';
    $('d-slide-edit').textContent = x.slideUrl ? 'Thay' : 'Gắn slide'; setTick('t-slide', !!x.slideUrl);
    $('d-video-name').textContent = x.videoUrl ? videoName(x.videoUrl) : 'Chưa có video';
    $('d-video-view').hidden = !x.videoUrl; $('d-video-edit').textContent = x.videoUrl ? 'Đổi link' : 'Gắn video'; setTick('t-video', !!x.videoUrl);
    ['d-slide', 'd-video', 'd-note', 'd-save', 'd-slide-file'].forEach((id) => { $(id).disabled = !can; });
    $('d-slide-edit').disabled = $('d-video-edit').disabled = !can;
    $('d-slide-box').hidden = true; $('d-video-box').hidden = true;
    $('d-msg').textContent = can ? '' : 'Đăng nhập Google để gắn slide, video.'; $('d-msg').className = 'st';
  }
  /** Mở chi tiết bài; gọi từ định tuyến (#/bai/<khóa>/<tab>). */
  async function showDetail(key, t, fresh) {
    await loaded;
    if (!key) { location.hash = '#/thu-vien'; return; }
    const it = find(key);
    if (fresh || !cur || cur.name !== it.name) { cur = it; fillDetail(it); }
    setTab(t === 'slide' || t === 'video' ? t : 'ga');
  }
  const detailHash = (key, t) => '#/bai/' + encodeURIComponent(key) + (t && t !== 'ga' ? '/' + t : '');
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
    const it = cur;
    box.innerHTML = '<p class="muted">Đang mở giáo án…</p>';
    try {
      const buf = await bufOf(it); if (it !== cur) return; box.innerHTML = '';
      await window.docx.renderAsync(new Blob([buf]), box, null, { className: 'docx', inWrapper: true, breakPages: true });
      if (window.KHFit) window.KHFit(box);
    } catch (e) { box.innerHTML = '<p class="status err">' + esc(e.message) + '</p>'; }
  }
  function setTab(t) {
    tab = t;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('act', b.dataset.tab === t));
    const box = $('d-view'); const x = m(cur);
    if (t === 'ga') { renderDoc(box); return; }
    const url = t === 'slide' ? x.slideUrl : x.videoUrl; const src = embed(url, t);
    box.innerHTML = src ? '<iframe src="' + esc(src) + '" allow="autoplay; fullscreen" allowfullscreen></iframe><p class="muted">Không hiện? <a href="' + esc(url) + '" target="_blank" rel="noopener">Mở trong tab mới</a> (cần đăng nhập Google trên trình duyệt).</p>'
      : '<p class="muted">Chưa có ' + (t === 'slide' ? 'slide' : 'video') + '. ' + (signedIn() ? 'Bấm “' + (t === 'slide' ? 'Gắn slide' : 'Gắn video') + '” ở cột bên phải.' : 'Đăng nhập để gắn.') + '</p>';
  }
  async function save() {
    const msg = $('d-msg');
    try {
      const patch = { slideUrl: $('d-slide').value.trim(), videoUrl: $('d-video').value.trim(), note: $('d-note').value.trim().slice(0, 2000) };
      ['slideUrl', 'videoUrl'].forEach((k) => { if (patch[k] && !/^https:\/\//.test(patch[k])) throw new Error('Link phải bắt đầu bằng https://'); });
      msg.textContent = 'Đang lưu…'; msg.className = 'st';
      await C().saveLesson(cur.name, patch);
      meta.set(C().lessonId(cur.name), Object.assign({}, m(cur), patch));
      fillDetail(cur); msg.textContent = 'Đã lưu.'; msg.className = 'st ok'; render(); changed(); if (tab !== 'ga') setTab(tab);
    } catch (e) { console.error(e); msg.textContent = e.message; msg.className = 'st bad'; }
  }
  async function uploadSlide(file) {
    const msg = $('d-msg');
    try {
      msg.textContent = 'Đang tải slide lên Google Drive…'; msg.className = 'st';
      const f = await C().upload('slide', nfc(file.name), await file.arrayBuffer(), file.type, { kind: 'slide', giaoan: cur.name.slice(0, 100) });
      const url = f.webViewLink || 'https://drive.google.com/file/d/' + f.id + '/view';
      await C().saveLesson(cur.name, { slideUrl: url, slideFileId: f.id });
      meta.set(C().lessonId(cur.name), Object.assign({}, m(cur), { slideUrl: url, slideFileId: f.id }));
      fillDetail(cur); msg.textContent = 'Đã tải slide lên Drive (KeHoachGiangDay/slide).'; msg.className = 'st ok'; render(); changed(); setTab('slide');
    } catch (e) { console.error(e); msg.textContent = e.message; msg.className = 'st bad'; }
  }
  async function replaceGA(file) {
    const msg = $('d-msg');
    try {
      msg.textContent = 'Đang thay giáo án…'; msg.className = 'st';
      await window.KHApp.replaceFile(cur.name, file);
      msg.textContent = 'Đã thay giáo án.'; msg.className = 'st ok';
    } catch (e) { console.error(e); msg.textContent = e.message; msg.className = 'st bad'; }
  }

  // ------------------------------------------------------------ chế độ chiếu (iPad → tivi qua AirPlay / HDMI)
  function present(what) {
    if (!cur) return;
    const x = m(cur); const pv = $('present'); pv.hidden = false; presenting = true;
    if (!what) what = x.slideUrl ? 'slide' : 'ga';
    const url = what === 'slide' ? x.slideUrl : what === 'video' ? x.videoUrl : '';
    const doc = $('p-doc'); const fr = $('p-frame'); const op = $('p-open');
    $('p-title').textContent = niceTitle(cur);
    if (what === 'ga' || !embed(url, what)) {
      fr.src = 'about:blank'; doc.hidden = false; renderDoc(doc); op.hidden = true;
      if (what !== 'ga') doc.insertAdjacentHTML('afterbegin', '<p class="status err">Chưa có ' + (what === 'slide' ? 'slide' : 'video') + ' cho bài này, đang hiện giáo án.</p>');
      what = 'ga';
    } else { doc.hidden = true; doc.innerHTML = ''; fr.src = embed(url, what); op.hidden = false; op.href = url; }
    document.querySelectorAll('[data-p]').forEach((b) => b.classList.toggle('act', b.dataset.p === what));
    if (pv.requestFullscreen && !document.fullscreenElement) pv.requestFullscreen().catch(() => { /* iPad cũ: vẫn phủ kín màn hình bằng CSS */ });
  }
  function unpresent() {
    if (!presenting) return; presenting = false;
    $('present').hidden = true; $('p-frame').src = 'about:blank'; $('p-doc').innerHTML = '';
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }

  // ------------------------------------------------------------ khởi động
  let lastUid = null;
  document.addEventListener('kh-cloud', () => {
    const c = C(); if (!c) return;
    const s = c.status(); const uid = s.state === 'in' ? s.user.uid : '';
    if (uid !== lastUid && s.state !== 'loading') { lastUid = uid; loaded = loaded.then(loadMeta); if (cur) loaded.then(() => fillDetail(cur)); }
  });
  document.addEventListener('kh-data', () => { loaded = load().catch(console.error); });
  let inDetail = false;
  document.addEventListener('kh-route', (e) => {
    const r = e.detail; if (presenting) unpresent();
    if (r.v === 'bai') { showDetail(r.args[0], r.args[1], !inDetail); inDetail = true; } else inDetail = false;
  });

  on('q').oninput = render; on('f-noslide').onchange = render; on('f-novideo').onchange = render; on('f-hk1').onchange = render; on('f-hk2').onchange = render;
  on('f-mon').onchange = (e) => { const i = e.target; if (i && i.type === 'checkbox') { if (i.checked) offGroups.delete(i.value); else offGroups.add(i.value); render(); } };
  $('tbl').tBodies[0].onclick = (e) => { const tr = e.target.closest('tr'); if (tr) location.hash = detailHash(items[+tr.dataset.i].name); };
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { if (cur) location.hash = detailHash(cur.name, b.dataset.tab); }; });
  on('d-save').onclick = save;
  on('d-slide-edit').onclick = () => { const b = $('d-slide-box'); b.hidden = !b.hidden; if (!b.hidden) $('d-slide').focus(); };
  on('d-video-edit').onclick = () => { const b = $('d-video-box'); b.hidden = !b.hidden; if (!b.hidden) $('d-video').focus(); };
  on('d-video-view').onclick = () => { if (cur) location.hash = detailHash(cur.name, 'video'); };
  on('d-slide-file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadSlide(f); };
  on('d-ga-file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) replaceGA(f); };
  on('d-present').onclick = () => present();
  document.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => present(b.dataset.p); });
  on('p-close').onclick = unpresent;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && presenting) unpresent(); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && presenting) unpresent(); });

  window.KHLib = {
    metaOf: (key) => { const c = C(); return (c && meta.get(c.lessonId(key))) || {}; },
    detailHash,
    /** Chiếu thẳng một bài (từ tab Tuần này). */
    async presentKey(key, what) { await loaded; const it = find(key); if (!cur || cur.name !== it.name) { cur = it; fillDetail(it); } present(what); },
    refresh: () => { loaded = load().catch(console.error); return loaded; },
  };
  loaded = load().catch((e) => { console.error(e); $('empty').hidden = false; });
})();
