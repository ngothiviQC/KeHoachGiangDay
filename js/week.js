/* week.js - tab "Tuần này": lịch các tiết trong tuần, mỗi tiết có trạng thái giáo án / slide / video,
 * bấm vào tiết để mở bài, nút ▶ Chiếu để đưa lên tivi, "+ Gắn giáo án" cho tiết còn thiếu.
 * Dữ liệu tiết lấy từ app.js (window.KHApp), slide / video từ library.js (window.KHLib).
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const A = () => window.KHApp; const L = () => window.KHLib;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const noDia = (s) => String(s).normalize('NFC').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const off = new Set();                 // chip môn đang tắt
  let cards = [];                        // [{row, key}] theo thứ tự hiện trên màn hình
  let queued = 0;

  const khoiOf = (lop) => (String(lop || '').match(/^\d/) || [''])[0];
  const subjOf = (r) => A().monLabel(r.mon) + (khoiOf(r.lop) ? ' ' + khoiOf(r.lop) : '');
  const metaOf = (key) => (key && L() ? L().metaOf(key) : {});

  function cardHtml(item, n) {
    const a = A(); const r = item.row; const ga = a.hasGA(r.mon); const key = r.key;
    const x = metaOf(key);
    const where = [item.buoi === 'Chiều' ? 'Chiều' : '', r.tiet ? 'Tiết ' + r.tiet : '', r.lop || ''].filter(Boolean).join(' · ');
    const title = ga ? a.monLabel(r.mon) + (r.bai ? ' – ' + r.bai : '') : a.monLabel(r.mon) + (r.bai ? ' – ' + r.bai : '');
    let h = '<div class="pc' + (ga ? '' : ' light') + '" data-n="' + n + '"' + (ga && key ? ' tabindex="0"' : '') + '>' +
      '<div class="pc-meta">' + esc(where) + '</div><div class="pc-title">' + esc(title) + '</div>';
    if (ga) {
      const chip = (tab, label, ok) => (key
        ? '<button type="button" class="mk' + (ok ? ' ok' : '') + '" data-go="' + tab + '">' + label + (ok ? ' ✓' : '') + '</button>'
        : '<span class="mk no' + (tab === 'ga' ? ' miss' : '') + '">' + label + (tab === 'ga' ? ' ✗' : '') + '</span>');
      h += '<div class="pc-chips">' + chip('ga', 'GA', !!key) + chip('slide', 'Slide', !!x.slideUrl) + chip('video', 'Video', !!x.videoUrl) + '</div>' +
        '<div class="pc-act">' + (key ? '<button type="button" class="btn dark sm" data-act="present">▶ Chiếu</button>' : '<button type="button" class="btn sm" data-act="attach">+ Gắn giáo án</button>') + '</div>';
    }
    return h + '</div>';
  }

  function render() {
    queued = 0;
    const a = A(); if (!a) return;
    const w = a.week(); const rg = a.dates();
    $('wk-num').textContent = w; $('wk-bar-wk').textContent = 'Tuần ' + w + ':';
    $('wk-range').textContent = rg.days[0].full.slice(0, 5) + ' – ' + rg.days[4].full;
    const ready = a.ready(); const grid = $('wk-grid');
    $('wk-empty').hidden = ready; grid.hidden = !ready; $('wk-bar').hidden = !ready; $('wk-subj').hidden = !ready;
    if (!ready) {
      cards = []; grid.innerHTML = '';
      const hard = a.problems().hard; const busy = a.loading();
      $('wk-empty').querySelector('h3').textContent = busy ? 'Đang đọc dữ liệu…' : 'Chưa đủ dữ liệu để lập lịch tuần';
      $('wk-empty-msg').textContent = busy ? 'Trang đang đọc thời khóa biểu, kế hoạch giáo dục và giáo án. Lần đầu có thể mất vài chục giây.' : (hard.join(' ') || 'Nạp thời khóa biểu, kế hoạch giáo dục và giáo án ở tab Dữ liệu.');
      return;
    }
    const st = a.state(); const all = a.rows();
    // chip môn
    const subs = Array.from(new Set(all.filter((x) => a.hasGA(x.row.mon)).map((x) => subjOf(x.row)))).sort((p, q) => p.localeCompare(q, 'vi', { numeric: true }));
    $('wk-subj').innerHTML = subs.map((s) => '<button type="button" class="chip' + (off.has(s) ? '' : ' on') + '" data-subj="' + esc(s) + '">' + esc(s) + '</button>').join('');
    // lưới tiết
    cards = [];
    const days = st.days;
    grid.style.setProperty('--days', days.length);
    grid.innerHTML = days.map((d, i) => {
      const list = all.filter((x) => x.day === d && !(a.hasGA(x.row.mon) && off.has(subjOf(x.row))));
      const rg2 = rg.days[i];
      return '<div class="day' + (a.dayIsToday(i) ? ' today' : '') + '"><div class="day-h">Thứ ' + (i + 2) + '<small>' + esc(rg2 ? rg2.ngay : d.ngay) + '</small></div>' +
        list.map((x) => { cards.push({ row: x.row, key: x.row.key }); return cardHtml(x, cards.length - 1); }).join('') + '</div>';
    }).join('');
    // thống kê (tính cả các môn đang bị tắt chip)
    const need = all.filter((x) => a.hasGA(x.row.mon)); const have = need.filter((x) => x.row.key);
    const sl = have.filter((x) => metaOf(x.row.key).slideUrl).length; const vi = have.filter((x) => metaOf(x.row.key).videoUrl).length;
    fitGrid();
    $('wk-stats').textContent = all.length + ' tiết · ' + have.length + '/' + need.length + ' có giáo án · ' + sl + ' có slide · ' + vi + ' có video';
  }
  /** Lưới tuần không cuộn ngang: hẹp hơn 5 cột × 168px thì co cả lưới theo tỉ lệ (dưới 640px chuyển sang xếp dọc). */
  function fitGrid() {
    const g = $('wk-grid'); if (!g || g.hidden) return;
    g.style.zoom = '';
    if (window.innerWidth <= 640) return;
    const n = (A() && A().state() && A().state().days.length) || 5; const gap = 14;
    const need = n * 168 + (n - 1) * gap; const avail = g.parentElement.clientWidth - 48;
    if (avail > 0 && avail < need) g.style.zoom = String(avail / need);
  }
  window.addEventListener('resize', fitGrid);
  const later = () => { if (!queued) queued = requestAnimationFrame(render); };

  // ------------------------------------------------------------ gắn giáo án cho tiết còn thiếu
  let attachRow = null;
  function openAttach(row) {
    attachRow = row; const a = A();
    $('m-title').textContent = 'Gắn giáo án · ' + a.monLabel(row.mon) + (row.lop ? ' ' + row.lop : '') + (row.tiet ? ' · tiết ' + row.tiet : '');
    $('m-q').value = ''; $('modal').hidden = false; listAttach(); $('m-q').focus();
  }
  function listAttach() {
    const a = A(); const q = noDia($('m-q').value).trim();
    const cand = a.candidates(attachRow.mon).filter((c) => !q || noDia(c.name).includes(q));
    $('m-list').innerHTML = cand.slice(0, 80).map((c) => '<button type="button" class="m-item" data-key="' + esc(c.key) + '">' + esc(c.name.replace(/\.docx$/i, '')) + (c.info.dir ? '<small>' + esc(c.info.dir) + '</small>' : '') + '</button>').join('') +
      (cand.length > 80 ? '<p class="muted">Còn ' + (cand.length - 80) + ' giáo án nữa, gõ để lọc.</p>' : '') +
      (cand.length ? '' : '<p class="muted">Không có giáo án phù hợp. Tải thêm ở tab Dữ liệu.</p>');
  }
  const closeAttach = () => { $('modal').hidden = true; attachRow = null; };

  // ------------------------------------------------------------ sự kiện
  $('wk-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.pc'); if (!card) return;
    const c = cards[+card.dataset.n]; if (!c) return;
    const go = e.target.closest('[data-go]'); const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'attach') { openAttach(c.row); return; }
    if (!c.key) return;
    if (act && act.dataset.act === 'present') { L().presentKey(c.key); return; }
    location.hash = L().detailHash(c.key, go ? go.dataset.go : 'ga');
  });
  $('wk-grid').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('pc')) e.target.click(); });
  $('wk-subj').addEventListener('click', (e) => { const b = e.target.closest('[data-subj]'); if (!b) return; if (off.has(b.dataset.subj)) off.delete(b.dataset.subj); else off.add(b.dataset.subj); render(); });
  $('wk-prev').onclick = () => A().setWeek(A().week() - 1);
  $('wk-next').onclick = () => A().setWeek(A().week() + 1);
  $('wk-export').onclick = () => A().exportDocx();
  $('m-close').onclick = closeAttach;
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeAttach(); });
  $('m-q').oninput = listAttach;
  $('m-list').addEventListener('click', async (e) => { const b = e.target.closest('[data-key]'); if (!b || !attachRow) return; const row = attachRow; closeAttach(); try { await A().attach(row, b.dataset.key); } catch (err) { console.error(err); alert(err.message); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal').hidden) closeAttach(); });
  ['kh-week', 'kh-lib', 'kh-cloud', 'kh-data'].forEach((t) => document.addEventListener(t, later));
  document.addEventListener('kh-route', (e) => { if (e.detail.v === 'tuan-nay') { later(); requestAnimationFrame(fitGrid); } });
  render();
})();
