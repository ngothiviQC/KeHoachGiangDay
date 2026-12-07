/*
 * plan.js - logic lập kế hoạch tuần (không đụng tới DOM, chạy được cả Node lẫn trình duyệt)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KHPlan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const THU = ['Hai', 'Ba', 'Tư', 'Năm', 'Sáu'];
  const nfc = (s) => (s || '').normalize('NFC');
  const base = (p) => nfc(p).split(/[\\/]/).pop();
  const pad = (n) => (n < 10 ? '0' + n : '' + n);

  /** Ngày bắt đầu của tuần w (thứ Hai) và các ngày Hai..Sáu. */
  function weekRange(week, goc) {
    const [y, m, d] = (goc || '2026-09-07').split('-').map(Number);
    const mon = new Date(Date.UTC(y, m - 1, d + 7 * (week - 1)));
    const days = [];
    for (let i = 0; i < 5; i++) {
      const x = new Date(mon.getTime() + i * 86400000);
      days.push({ thu: THU[i], ngay: x.getUTCDate() + '/' + (x.getUTCMonth() + 1), full: pad(x.getUTCDate()) + '/' + pad(x.getUTCMonth() + 1) + '/' + x.getUTCFullYear() });
    }
    return { tu: days[0].full, den: days[4].full, days };
  }

  const nums = (s) => (s || '').split(/[,;\s]+/).map(Number).filter((n) => n > 0);

  /** Đọc thông tin từ tên file giáo án. */
  function parseName(name) {
    const n = base(name);
    let mon = '';
    if (/TOÁN/i.test(n)) mon = 'Toán'; // file Toán có thể ghi “HĐTN” (hoạt động thực hành trải nghiệm) trong tên
    else if (/HĐTN/i.test(n)) mon = 'HĐTN';
    else if (/CÔNG\s*NG[HỆ]*Ệ?/i.test(n)) mon = 'Công nghệ';
    const phan = /HÌNH\s*HỌC/i.test(n) ? 'Hình học' : (/ĐẠI\s*SỐ/i.test(n) ? 'Đại số' : '');
    const w = n.match(/(?:TUẦN|Tuần)\s*([\d,\s]+)/);
    const t = n.match(/Tiết\s*([\d,\s]+)/i);
    let tiets = t ? nums(t[1]) : [];
    return { name: n, mon, phan, weeks: w ? nums(w[1]) : [], tiets };
  }

  const ROW_MON = { 'Toán': 'Toán', 'HĐTNHN': 'HĐTN', 'HĐTN': 'HĐTN', 'Công nghệ': 'Công nghệ' };
  const STAFF = ['Chào cờ', 'SHCN', 'SH Đội'];

  function defaultTime(info, week) {
    return '';
  }

  /**
   * data: nội dung data/lich.json   catalog: [{key, name}] (các file giáo án đã tải lên)
   * Trả về { lich, lessons } sẵn sàng đưa vào KHGD.build()
   */
  function planWeek(data, week, catalog, opt) {
    opt = opt || {};
    const rng = weekRange(week, data.mauTuan && data.mauTuan.gocTuan1);
    const byName = new Map();
    (catalog || []).forEach((c) => byName.set(nfc(base(c.name)), c));
    const saved = data.tuan && data.tuan[String(week)];
    const src = saved ? saved.days : data.tkb;
    const days = rng.days.map((d, i) => {
      const s = (src[i] && src[i]) || { sang: [], chieu: [] };
      const cp = (rows) => (rows || []).map((r) => Object.assign({}, r));
      return { thu: d.thu, ngay: d.ngay, sang: cp(s.sang), chieu: cp(s.chieu) };
    });

    // gắn giáo án cho các dòng chưa có (gợi ý theo tuần ghi trong tên file)
    const lessons = [];
    const seen = new Map();
    const lessonOver = (saved && saved.lessons) || {};
    const addLesson = (c, mon) => {
      if (seen.has(c.key)) return seen.get(c.key);
      const info = parseName(c.name);
      const start = info.weeks.length ? Math.min.apply(null, info.weeks) : week;
      const o = lessonOver[nfc(base(c.name))] || {};
      const l = Object.assign({
        mon, key: c.key, name: info.name, startWeek: start,
        mode: start < week ? 'sent' : 'full', sentWeek: start < week ? start : null,
        chuong: '', monLine: '', timeLine: '',
      }, o);
      lessons.push(l); seen.set(c.key, l);
      return l;
    };
    const flat = [];
    days.forEach((d) => ['sang', 'chieu'].forEach((k) => d[k].forEach((r) => flat.push(r))));
    // 1) dòng có sẵn ref
    flat.forEach((r) => {
      if (r.ref) {
        const c = byName.get(nfc(r.ref));
        if (c) { r.key = c.key; addLesson(c, ROW_MON[r.mon] || ''); }
        delete r.ref;
      }
    });
    // 2) gợi ý cho HĐTN / Công nghệ theo tuần
    if (!opt.noSuggest) {
      ['HĐTN', 'Công nghệ'].forEach((mon) => {
        const rows = flat.filter((r) => !r.key && ROW_MON[r.mon] === mon);
        if (!rows.length) return;
        const cands = (catalog || []).map((c) => ({ c, i: parseName(c.name) })).filter((x) => x.i.mon === mon && x.i.weeks.indexOf(week) >= 0);
        if (!cands.length) return;
        const pick = cands[0];
        rows.forEach((r, k) => {
          r.key = pick.c.key;
          if (!r.ppct && pick.i.tiets[k] != null) r.ppct = String(pick.i.tiets[k]);
        });
        addLesson(pick.c, mon);
      });
    }
    const lich = {
      tuan: week, tu: rng.tu, den: rng.den,
      ngaySoan: opt.ngaySoan || '', giaoVien: (data.mauTuan && data.mauTuan.giaoVien) || '', to: (data.mauTuan && data.mauTuan.to) || '',
      days,
    };
    return { lich, lessons };
  }

  /** "BÀI 18: BIỂU ĐỒ HÌNH QUẠT TRÒN" -> "Biểu đồ hình quạt tròn" */
  function sentenceCase(s) {
    s = (s || '').replace(/^\s*(BÀI|Bài)\s*\d+\s*[:.\-–]\s*/, '').trim();
    s = s.toLocaleLowerCase('vi');
    return s.charAt(0).toLocaleUpperCase('vi') + s.slice(1);
  }

  return { THU, weekRange, parseName, planWeek, sentenceCase, base, nfc };
});
