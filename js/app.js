/* app.js - giao diện trang web */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const env = { JSZip: window.JSZip, DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer };
  const DATA = window.KH_LICH;
  const P = window.KHPlan;
  const MONS = ['', 'Chào cờ', 'Toán', 'HĐTNHN', 'Công nghệ', 'SHCN', 'SH Đội'];
  const HAS_GA = { 'Toán': 'Toán', 'HĐTNHN': 'HĐTN', 'Công nghệ': 'Công nghệ' };
  const FIELDS = [['tiet', 'Tiết', 'c-tiet'], ['lop', 'Lớp', 'c-lop'], ['bai', 'Tên bài dạy', ''], ['ppct', 'Tiết PPCT', 'c-ppct'], ['dd', 'ĐD DH', 'c-dd'], ['gc', 'Ghi chú', 'c-gc']];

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
  let catalog = [];            // [{key, name, info}]
  let templateName = '';
  let week = 1;
  let st = null;               // {meta:{ngaySoan}, days:[{thu,ngay,sang[3],chieu[3]}], cfg:{key:{...}}}
  const infoCache = new Map(); // key -> inspectSource()
  const meta = JSON.parse(localStorage.getItem('kh.meta') || '{}');

  const nfc = P.nfc;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fmtDate = (iso) => { const m = (iso || '').match(/^(\d{4})-(\d\d)-(\d\d)$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  const say = (el, msg, cls) => { el.textContent = msg; el.className = 'status' + (cls ? ' ' + cls : ''); };

  async function readBuf(file) { return file.arrayBuffer(); }

  // ---------------------------------------------------------- tệp nguồn
  async function refreshCatalog() {
    const keys = (await idb.keys()).filter((k) => String(k).startsWith('f:'));
    catalog = keys.map((k) => ({ key: k.slice(2), name: k.slice(2), info: P.parseName(k.slice(2)) }));
    const tpl = await idb.get('template');
    templateName = tpl ? tpl.name : '';
    say($('st-template'), tpl ? 'Đã lưu: ' + tpl.name : 'Chưa có biểu mẫu', tpl ? 'ok' : '');
    const c = { 'Toán': 0, 'HĐTN': 0, 'Công nghệ': 0, '': 0 };
    catalog.forEach((x) => { c[x.info.mon] = (c[x.info.mon] || 0) + 1; });
    say($('st-files'), catalog.length ? catalog.length + ' giáo án (Toán ' + c['Toán'] + ', HĐTN ' + c['HĐTN'] + ', Công nghệ ' + c['Công nghệ'] + (c[''] ? ', khác ' + c[''] : '') + ')' : 'Chưa có giáo án', catalog.length ? 'ok' : '');
  }

  async function addFiles(fileList) {
    let n = 0; let skipped = 0;
    for (const f of Array.from(fileList)) {
      const nm = nfc(f.name);
      if (nm.startsWith('~$')) continue;
      if (!/\.docx$/i.test(nm)) { if (/\.doc$/i.test(nm)) skipped++; continue; }
      await idb.put('f:' + nm, { name: nm, buf: await readBuf(f) });
      n++;
    }
    await refreshCatalog();
    loadWeek(week, false);
    say($('st-files'), $('st-files').textContent + ' — vừa thêm ' + n + ' file' + (skipped ? ' (bỏ qua ' + skipped + ' file .doc cũ, hãy lưu sang .docx)' : ''), 'ok');
  }

  // ---------------------------------------------------------- tuần
  const wkKey = (w) => 'kh.week.' + w;
  const pad3 = (rows) => { const r = (rows || []).slice(0, 3).map((x) => Object.assign({}, x)); while (r.length < 3) r.push({}); return r; };

  function loadWeek(w, reset) {
    week = w;
    const rng = P.weekRange(w, DATA.mauTuan.gocTuan1);
    $('week-range').textContent = 'Từ ' + rng.tu + ' đến ' + rng.den;
    let saved = null;
    if (!reset) { try { saved = JSON.parse(localStorage.getItem(wkKey(w)) || 'null'); } catch (e) { saved = null; } }
    if (saved) {
      st = saved;
    } else {
      const plan = P.planWeek(DATA, w, catalog.map((c) => ({ key: c.key, name: c.name })));
      st = { meta: { ngaySoan: today() }, days: plan.lich.days.map((d) => ({ thu: d.thu, ngay: d.ngay, sang: pad3(d.sang), chieu: pad3(d.chieu) })), cfg: {} };
      plan.lessons.forEach((l) => { st.cfg[l.key] = { mode: l.mode, sentWeek: l.sentWeek, chuong: l.chuong || '', monLine: l.monLine || '', timeLine: l.timeLine || '' }; });
    }
    if (!st.meta.ngaySoan) st.meta.ngaySoan = today();
    $('in-soan').value = st.meta.ngaySoan;
    renderLich();
    renderLessons();
  }
  function save() { localStorage.setItem(wkKey(week), JSON.stringify(st)); }

  const rowsInOrder = () => { const out = []; st.days.forEach((d) => ['sang', 'chieu'].forEach((k) => d[k].forEach((r) => out.push(r)))); return out; };
  const keysInOrder = () => { const seen = []; rowsInOrder().forEach((r) => { if (r.key && seen.indexOf(r.key) < 0) seen.push(r.key); }); return seen; };

  function defaultCfg(key) {
    const info = P.parseName(key);
    const start = info.weeks.length ? Math.min.apply(null, info.weeks) : week;
    return { mode: start < week ? 'sent' : 'full', sentWeek: start < week ? start : null, chuong: '', monLine: '', timeLine: '' };
  }

  async function getInfo(key) {
    if (infoCache.has(key)) return infoCache.get(key);
    const rec = await idb.get('f:' + key);
    if (!rec) return null;
    let info = null;
    try { info = await KHGD.inspectSource(env, rec.buf); } catch (e) { info = null; }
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
  const shortName = (n) => n.replace(/\.docx$/i, '');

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

  // ---------------------------------------------------------- xuất file
  async function exportDocx() {
    const out = $('st-export'); const btn = $('btn-export');
    try {
      btn.disabled = true; say(out, 'Đang tạo file…');
      const tpl = await idb.get('template');
      if (!tpl) throw new Error('Chưa tải biểu mẫu (.docx) ở mục 1.');
      const rng = P.weekRange(week, DATA.mauTuan.gocTuan1);
      const keys = keysInOrder();
      const lessons = []; const sources = {};
      for (const key of keys) {
        const rec = await idb.get('f:' + key);
        if (!rec) throw new Error('Chưa tải giáo án: ' + key + '\nHãy chọn lại thư mục giáo án ở mục 1.');
        sources[key] = rec.buf;
        const cfg = st.cfg[key] || defaultCfg(key);
        if (cfg.mode === 'sent' && !cfg.sentWeek) throw new Error('Giáo án "' + key + '": hãy nhập tuần đã gửi.');
        const pi = P.parseName(key);
        let mon = pi.mon;
        if (!mon) { const r = rowsInOrder().find((x) => x.key === key); mon = (r && HAS_GA[r.mon]) || 'Toán'; }
        lessons.push({ mon, key, mode: cfg.mode, sentWeek: cfg.sentWeek, chuong: cfg.chuong, monLine: cfg.monLine, timeLine: cfg.timeLine });
      }
      const lich = {
        tuan: week, tu: rng.tu, den: rng.den, ngaySoan: fmtDate(st.meta.ngaySoan),
        giaoVien: $('in-gv').value.trim(), to: $('in-to').value.trim(),
        days: st.days.map((d) => ({ thu: d.thu, ngay: d.ngay, sang: d.sang.map(({ key, ...r }) => r), chieu: d.chieu.map(({ key, ...r }) => r) })),
      };
      const data = await KHGD.build({ env, template: tpl.buf, lich, lessons, sources });
      const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'KHGH Tuần ' + week + '.docx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      say(out, 'Đã tạo “KHGH Tuần ' + week + '.docx” (' + lessons.length + ' giáo án).', 'ok');
    } catch (e) {
      console.error(e); say(out, 'Lỗi: ' + (e && e.message ? e.message : e), 'err');
    } finally { btn.disabled = false; }
  }

  // ---------------------------------------------------------- khởi động
  async function init() {
    await idb.open();
    $('in-gv').value = meta.giaoVien || DATA.mauTuan.giaoVien;
    $('in-to').value = meta.to || DATA.mauTuan.to;
    const sw = $('sel-week');
    for (let i = 1; i <= 40; i++) { const o = document.createElement('option'); o.value = i; o.textContent = i; sw.appendChild(o); }
    const guess = (() => { const t = new Date(); const g = DATA.mauTuan.gocTuan1.split('-').map(Number); const days = Math.floor((t - new Date(g[0], g[1] - 1, g[2])) / 86400000); return Math.min(40, Math.max(1, Math.floor(days / 7) + 1)); })();
    week = +(localStorage.getItem('kh.lastWeek') || guess);
    sw.value = week;
    await refreshCatalog();
    loadWeek(week, false);

    sw.onchange = () => { localStorage.setItem('kh.lastWeek', sw.value); loadWeek(+sw.value, false); };
    $('in-soan').onchange = () => { st.meta.ngaySoan = $('in-soan').value; save(); };
    const saveMeta = () => localStorage.setItem('kh.meta', JSON.stringify({ giaoVien: $('in-gv').value, to: $('in-to').value }));
    $('in-gv').oninput = saveMeta; $('in-to').oninput = saveMeta;
    $('btn-reset').onclick = () => { if (confirm('Xoá phần đã sửa của tuần ' + week + ' và gợi ý lại từ đầu?')) { localStorage.removeItem(wkKey(week)); loadWeek(week, true); } };
    $('in-template').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      await idb.put('template', { name: f.name, buf: await readBuf(f) });
      await refreshCatalog();
    };
    $('in-folder').onchange = (e) => addFiles(e.target.files).then(() => { e.target.value = ''; });
    $('in-files').onchange = (e) => addFiles(e.target.files).then(() => { e.target.value = ''; });
    $('btn-clear').onclick = async () => {
      if (!confirm('Xoá tất cả giáo án đã lưu trong trình duyệt? (Biểu mẫu được giữ lại)')) return;
      for (const k of await idb.keys()) if (String(k).startsWith('f:')) await idb.del(k);
      infoCache.clear(); await refreshCatalog(); loadWeek(week, false);
    };
    $('btn-export').onclick = exportDocx;
  }
  init().catch((e) => { console.error(e); document.body.insertAdjacentHTML('afterbegin', '<p style="color:#c62828;padding:12px">Không khởi động được: ' + e.message + '</p>'); });
})();
