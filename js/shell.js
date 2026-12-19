/* shell.js - khung ứng dụng: đăng nhập, định tuyến giữa các tab (#/tuan-nay, #/thu-vien, #/bai/<khóa>, #/ke-hoach, #/du-lieu),
 * menu tài khoản, thanh thông báo Drive. Logic dữ liệu nằm ở app.js / library.js / week.js; Firebase + Drive ở cloud.js.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const VIEWS = ['tuan-nay', 'thu-vien', 'bai', 'ke-hoach', 'du-lieu'];
  const C = () => window.KHCloud;
  let started = false; let forced = false; let lastView = '';

  // ------------------------------------------------------------ co trang Word vừa khung (iPad / cửa sổ hẹp)
  /** Bảng "nổi" căn giữa so với lề trong biểu mẫu (rộng hơn vùng chữ): docx-preview đặt float:left nên bị lệch phải và cắt; đặt lại cho nằm giữa như Word. */
  function centerWide(w) {
    w.querySelectorAll('section.docx').forEach((sec) => {
      const cs = getComputedStyle(sec); const inner = sec.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      sec.querySelectorAll('table').forEach((t) => {
        if (t.parentElement.closest('table') || t.offsetWidth <= inner + 1) return;
        t.style.float = 'none'; t.style.marginLeft = ((inner - t.offsetWidth) / 2) + 'px'; t.style.marginRight = '0';
      });
    });
  }
  function fit(box) {
    if (!box) return;
    const w = box.querySelector('.docx-wrapper'); if (!w) return;
    w.style.zoom = ''; centerWide(w);
    const page = w.querySelector('section.docx'); if (!page || !box.clientWidth) return;
    const avail = box.clientWidth - 28; const need = page.offsetWidth;
    if (need > avail && avail > 0) w.style.zoom = String(Math.max(0.3, avail / need));
  }
  window.KHFit = fit;
  const fitAll = () => ['d-view', 'preview', 'p-doc'].forEach((id) => fit($(id)));
  window.addEventListener('resize', fitAll);

  // ------------------------------------------------------------ định tuyến
  function parse() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    const v = VIEWS.indexOf(parts[0]) >= 0 ? parts[0] : 'tuan-nay';
    return { v, args: parts.slice(1).map((x) => { try { return decodeURIComponent(x); } catch (e) { return x; } }) };
  }
  function route() {
    const r = parse();
    VIEWS.forEach((v) => { const el = $('v-' + v); if (el) el.hidden = v !== r.v; });
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('act', a.dataset.nav === (r.v === 'bai' ? 'thu-vien' : r.v)));
    closeMenu();
    if (r.v !== lastView && !(r.v === 'bai' && lastView === 'bai')) { try { window.scrollTo(0, 0); } catch (e) { /* jsdom */ } }
    lastView = r.v;
    document.dispatchEvent(new CustomEvent('kh-route', { detail: r }));
    requestAnimationFrame(fitAll);     // khung vừa hiện ra (trước đó ẩn nên chưa đo được)
  }
  window.addEventListener('hashchange', () => { if (started) route(); });

  // ------------------------------------------------------------ đăng nhập
  function decide() {
    const c = C(); let s = c ? c.status() : { state: 'off' };
    if (s.state === 'loading' && forced) s = { state: 'off' };
    if (s.state === 'loading') return;
    if (s.state === 'in') localStorage.removeItem('kh.guest');
    const needLogin = s.state === 'out' && localStorage.getItem('kh.guest') !== '1';
    document.body.classList.remove('boot');
    $('login').hidden = !needLogin; $('app').hidden = needLogin;
    if (!needLogin && !started) { started = true; route(); }
  }
  function account() {
    const c = C(); const s = c ? c.status() : { state: 'off' };
    const av = $('btn-avatar');
    av.hidden = s.state !== 'in'; $('box-drive').hidden = s.state !== 'in';
    if (s.state === 'in') { const n = (s.user.name || s.user.email || '?').trim().split(/\s+/); av.textContent = n[n.length - 1].charAt(0); av.title = s.user.name || s.user.email; }
    if (s.state !== 'in') closeMenu();
  }
  document.addEventListener('kh-cloud', () => { decide(); account(); });
  $('login-go').onclick = async () => {
    const msg = $('login-msg'); msg.textContent = '';
    try { await C().signIn(); } catch (e) { console.error(e); msg.textContent = e.message; }
  };
  $('login-guest').onclick = () => { localStorage.setItem('kh.guest', '1'); decide(); };
  // chưa có js/cloud.js (chạy trên máy / GitHub Pages) hoặc không nạp được → dùng như bản cục bộ
  setTimeout(() => { if (!C()) decide(); }, 2500);
  setTimeout(() => { forced = true; decide(); }, 10000);

  // ------------------------------------------------------------ menu tài khoản
  function closeMenu() { const m = $('acct-menu'); if (m) m.hidden = true; $('btn-avatar').setAttribute('aria-expanded', 'false'); }
  $('btn-avatar').onclick = (e) => { e.stopPropagation(); const m = $('acct-menu'); m.hidden = !m.hidden; $('btn-avatar').setAttribute('aria-expanded', String(!m.hidden)); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.acct')) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  // ------------------------------------------------------------ thanh thông báo (kết nối Drive, đồng bộ)
  const banner = $('banner'); let bt = 0;
  function syncBanner() {
    const msg = $('acct-msg'); const want = !(msg.textContent.trim() || !$('btn-drive').hidden);
    if (banner.hidden !== want) banner.hidden = want;
    clearTimeout(bt);
    if (msg.textContent.trim() && msg.classList.contains('ok')) bt = setTimeout(() => { msg.textContent = ''; syncBanner(); }, 8000);
  }
  new MutationObserver(syncBanner).observe(banner, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  syncBanner();
})();
