/*
 * auto.js - tự động lập lịch báo giảng + chọn giáo án của một tuần
 * từ: thời khóa biểu (.docx) + kế hoạch giáo dục / PPCT các môn (.docx) + danh sách giáo án.
 * Không đụng DOM; chạy được trong trình duyệt và Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./plan.js'));
  else root.KHAuto = factory(root.KHPlan);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const nfc = P.nfc;
  const flat = (s) => nfc(s || '').replace(/\s+/g, ' ').trim();
  const noDia = (s) => nfc(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

  // ------------------------------------------------------------ đọc bảng trong .docx
  /** Trả về [ bảng ] ; bảng = [ hàng ] ; hàng = [ văn bản ô ] (các ô gộp ngang chỉ có 1 ô). */
  async function readTables(env, buf) {
    const zip = await env.JSZip.loadAsync(buf);
    const f = zip.file('word/document.xml');
    if (!f) throw new Error('Không phải file .docx hợp lệ');
    const doc = new env.DOMParser().parseFromString(await f.async('string'), 'application/xml');
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    const kids = (el, n) => Array.prototype.filter.call(el.childNodes, (c) => c.nodeType === 1 && c.localName === n && c.namespaceURI === W);
    const cellText = (tc) => kids(tc, 'p').map((p) => {
      let s = '';
      (function walk(n) {
        for (let c = n.firstChild; c; c = c.nextSibling) {
          if (c.nodeType !== 1) continue;
          if (c.localName === 't') s += c.textContent;
          else if (c.localName === 'tab') s += ' ';
          else walk(c);
        }
      })(p);
      return s;
    }).join('\n');
    const attr = (el, n) => { const a = el && el.getAttributeNS(W, n); return a == null ? '' : a; };
    return kids(body, 'tbl').map((tbl) => {
      let above = {};                       // cột lưới -> văn bản ô phía trên (để điền ô gộp dọc)
      return kids(tbl, 'tr').map((tr) => {
        const cur = {}; let col = 0;
        const row = kids(tr, 'tc').map((tc) => {
          const pr = kids(tc, 'tcPr')[0];
          const span = parseInt(attr(kids(pr || tc, 'gridSpan')[0], 'val'), 10) || 1;
          const vm = pr ? kids(pr, 'vMerge')[0] : null;
          let t = cellText(tc);
          if (vm && attr(vm, 'val') !== 'restart' && !t.trim() && above[col] != null) t = above[col];
          cur[col] = t; col += span;
          return t;
        });
        above = cur;
        return row;
      });
    });
  }

  // ------------------------------------------------------------ thời khóa biểu
  const DAYS = { hai: 0, ba: 1, tu: 2, nam: 3, sau: 4 };
  const MON_TKB = { 'toan': 'Toán', 'hdtnhn': 'HĐTNHN', 'c.nghe': 'Công nghệ', 'cong nghe': 'Công nghệ' };

  const SUPPORTED = ['Toán', 'HĐTNHN', 'Công nghệ'];

  /** Mọi tên giáo viên xuất hiện trong thời khóa biểu (để gợi ý khi nhập tên). */
  function listTeachers(tables) {
    const set = new Set();
    tables.slice(0, 2).forEach((tb) => tb.slice(1).forEach((r) => r.slice(2).forEach((c) => {
      const m = flat(c).match(/[–—-]\s*([^–—-]+)$/); if (m && flat(m[1])) set.add(flat(m[1]));
    })));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }

  /**
   * tables: kết quả readTables của file thời khóa biểu (bảng 1 = sáng, bảng 2 = chiều).
   * ten: tên giáo viên như ghi trong thời khóa biểu (so khớp không phân biệt dấu).
   * Trả về { sang:[5 ngày][{tiet,lop,mon}], chieu, chuNhiem, khac:{môn:số tiết} }
   */
  function parseTKB(tables, ten) {
    const out = { sang: [[], [], [], [], []], chieu: [[], [], [], [], []], chuNhiem: '', khac: {} };
    const me = noDia(ten);
    if (!me) return out;
    const cells = [];
    tables.slice(0, 2).forEach((tb, ti) => {
      const buoi = ti === 0 ? 'sang' : 'chieu';
      if (!tb.length) return;
      const lops = tb[0].map((h) => { const m = flat(h).match(/Lớp\s*(\d+[A-Za-z]?)/i); return m ? m[1] : null; });
      let day = -1;
      tb.slice(1).forEach((r) => {
        const d = DAYS[noDia(r[0])]; if (d != null) day = d;
        const tiet = parseInt(flat(r[1]), 10);
        if (day < 0 || !tiet) return;
        lops.forEach((lop, ci) => {
          if (!lop || ci < 2 || r[ci] == null) return;
          const txt = flat(r[ci]); if (!txt) return;
          const m = txt.match(/^(.*?)\s*[–—-]\s*([^–—-]+)$/);
          cells.push({ buoi, day, tiet, lop, mon: flat(m ? m[1] : txt), giao: m ? noDia(m[2]) : '' });
        });
      });
    });
    const mine = cells.filter((c) => c.giao === me);
    const hasHD = new Set(mine.filter((c) => MON_TKB[noDia(c.mon)] === 'HĐTNHN').map((c) => c.lop));
    const shcn = mine.filter((c) => /^SHCN$/i.test(c.mon));
    const cn = (shcn.find((c) => hasHD.has(c.lop)) || shcn[0] || {}).lop || '';
    out.chuNhiem = cn;
    cells.forEach((c) => {
      if (cn && c.lop === cn && /^Chào cờ$/i.test(c.mon)) out[c.buoi][c.day].push({ tiet: c.tiet, lop: c.lop, mon: 'Chào cờ' });
      else if (cn && c.lop === cn && /^SHCN$/i.test(c.mon) && c.giao === me) out[c.buoi][c.day].push({ tiet: c.tiet, lop: c.lop, mon: 'SHCN' });
    });
    mine.forEach((c) => {
      if (/^SHCN$/i.test(c.mon) || /^Chào cờ$/i.test(c.mon)) return;
      const nm = MON_TKB[noDia(c.mon)];
      if (nm) out[c.buoi][c.day].push({ tiet: c.tiet, lop: c.lop, mon: nm });
      else out.khac[c.mon] = (out.khac[c.mon] || 0) + 1;
    });
    if (cn) out.chieu[4].push({ tiet: '', lop: cn, mon: 'SH Đội' });
    ['sang', 'chieu'].forEach((b) => out[b].forEach((list) => list.sort((a, c) => (+a.tiet || 99) - (+c.tiet || 99))));
    return out;
  }

  // ------------------------------------------------------------ kế hoạch giáo dục (PPCT)
  const nums = (s) => (String(s || '').match(/\d+/g) || []).map(Number);

  /** Phân loại và đọc mọi bảng PPCT trong 1 file. Trả về { toan:[], hdtn:[], cn:[] } */
  function parsePPCT(tables) {
    const res = { toan: [], hdtn: [], cn: [] };
    tables.forEach((tb) => {
      const head = tb.slice(0, 3).map((r) => r.join(' | ')).join(' || ');
      const isToan = /TPPCT/i.test(head);
      const tm = /Thời điểm/i.test(head);
      if (!isToan && !tm) return;
      let hk = 1; let phan = ''; let chuong = '';
      tb.forEach((r) => {
        const first = flat(r[0]);
        if (!/^\d+$/.test(first)) {
          nfc(r.join('\n')).split(/\n/).map(flat).filter(Boolean).forEach((line) => {
            const k = line.match(/^HỌC\s*KÌ\s*(II|I)\b/i); if (k) hk = k[1].toUpperCase() === 'II' ? 2 : 1;
            if (/^(SỐ HỌC\s*-\s*)?ĐẠI SỐ/i.test(line)) phan = 'Đại số';
            else if (/^HÌNH HỌC/i.test(line)) phan = 'Hình học';
            if (/^CHƯƠNG/i.test(line)) chuong = line;
          });
          return;
        }
        if (isToan) {
          const tiets = nums(r[3]); const weeks = nums(r[4]);
          res.toan.push({ hk, phan, chuong, bai: flat(r[1]), soTiet: parseInt(flat(r[2]), 10) || tiets.length, tiets, weeks });
        } else {
          const tt = flat(r[3]);
          const wk = tt.match(/Tuần\s*(\d+)/i); if (!wk) return;
          const ti = tt.match(/Tiết\s*(\d+(?:\s*(?:,|;|và|&)\s*\d+)*)/i);
          if (ti) { // ô có thể ghi nhiều tiết: “Tiết 53, 54”
            ti[1].split(/\D+/).filter(Boolean).forEach((n) => res.hdtn.push({ bai: flat(r[1]), tuan: +wk[1], ppct: +n }));
          } else res.cn.push({ bai: flat(r[1]), tuan: +wk[1], ppct: +first });
        }
      });
    });
    return res;
  }

  // ------------------------------------------------------------ giáo án (theo tên file)
  const baiNums = (name) => {
    const out = []; const re = /B[ÀA]I\s*(\d+)(?:\s*\+\s*B[ÀA]I\s*(\d+))?/gi; let m;
    const n = nfc(name);
    while ((m = re.exec(n))) { out.push(+m[1]); if (m[2]) out.push(+m[2]); }
    return out;
  };

  /**
   * ctx: { tkb (parseTKB), ppct {toan,hdtn,cn}, catalog:[{key,name}], gv, goc }
   * Trả về { lich, lessons, ghiChu:[...] } dùng được cho KHGD.build()
   */
  function plan(week, ctx, opt) {
    opt = opt || {};
    const rng = P.weekRange(week, ctx.goc);
    const notes = [];
    const gv = ctx.gv;
    const cat = (ctx.catalog || []).map((c) => ({ key: c.key, name: c.name, sections: c.sections || [], info: P.parseName(c.name) }));
    const hk = week <= 18 ? 1 : 2;
    const toanAllHk = (ctx.ppct.toan || []).filter((e) => e.hk === hk);
    const toanDS = toanAllHk.filter((e) => e.phan === 'Đại số');
    const toanByTiet = new Map(); toanDS.forEach((e) => e.tiets.forEach((t) => { if (!toanByTiet.has(t)) toanByTiet.set(t, e); }));
    const maxToan = toanDS.reduce((m, e) => Math.max(m, ...e.tiets, 0), 0);
    const hdtnW = (ctx.ppct.hdtn || []).filter((e) => e.tuan === week).sort((a, b) => a.ppct - b.ppct);
    const cnW = (ctx.ppct.cn || []).filter((e) => e.tuan === week).sort((a, b) => a.ppct - b.ppct);
    const dd = 'Tivi';

    // đếm số tiết Toán mỗi lớp trong tuần để tính tiết PPCT
    const toanStart = {};
    const pos = { hdtn: 0, cn: 0 }; const toanPos = {};
    const slotsPerWeek = {};
    ['sang', 'chieu'].forEach((b) => ctx.tkb[b].forEach((list) => list.forEach((s) => { if (s.mon === 'Toán') slotsPerWeek[s.lop] = (slotsPerWeek[s.lop] || 0) + 1; })));
    const byWeekTiets = []; // dự phòng khi không có mốc tiến độ
    toanDS.forEach((e) => { if (e.weeks.indexOf(week) >= 0) e.tiets.forEach((t) => { if (byWeekTiets.indexOf(t) < 0) byWeekTiets.push(t); }); });
    byWeekTiets.sort((a, b) => a - b);

    const days = rng.days.map((d, i) => {
      const mk = (buoi) => ctx.tkb[buoi][i].map((s) => {
        const row = { mon: s.mon === 'Công nghệ' ? 'Công nghệ' : s.mon, tiet: String(s.tiet), lop: s.lop, bai: '', ppct: '', dd: '', gc: '' };
        if (s.mon === 'Chào cờ') return row;
        if (s.mon === 'SHCN') { row.bai = 'Sinh hoạt chủ nhiệm tuần ' + week; return row; }
        if (s.mon === 'SH Đội') return row;
        row.dd = dd; row.__src = s; return row;
      });
      return { thu: d.thu, ngay: d.ngay, sang: mk('sang'), chieu: mk('chieu') };
    });
    const rows = [];
    days.forEach((d) => ['sang', 'chieu'].forEach((b) => d[b].forEach((r) => rows.push(r))));

    // --- Toán: mỗi tuần, các tiết kế hoạch xếp vào tuần đó (Hình học và Đại số, dòng nhiều tuần được chia đều).
    //     Tuần nào kế hoạch không xếp tiết Hình học nào thì mọi tiết Toán của tuần dạy tiếp Đại số theo thứ tự.
    const allToan = ctx.ppct.toan || [];
    const byWeek = (phan) => {
      const res = {}; const seen = new Set();
      allToan.filter((e) => e.phan === phan).forEach((e) => {
        const k = e.weeks.length; if (!k) return;
        e.tiets.forEach((t, i) => {
          const key = e.hk + ':' + t + ':' + e.weeks.join(','); if (seen.has(key)) return; seen.add(key);
          const v = e.weeks[Math.min(k - 1, Math.floor(i * k / e.tiets.length))];
          (res[v] = res[v] || []); if (!res[v].some((x) => x.tiet === t)) res[v].push({ tiet: t, e, phan });
        });
      });
      Object.keys(res).forEach((v) => res[v].sort((x, y) => x.tiet - y.tiet));
      return res;
    };
    const dsWeek = byWeek('Đại số'); const hhWeek = byWeek('Hình học');
    const dsList = []; const dsHave = new Set();
    allToan.filter((e) => e.phan === 'Đại số').forEach((e) => e.tiets.forEach((t) => { if (!dsHave.has(t)) { dsHave.add(t); dsList.push({ tiet: t, e, phan: 'Đại số' }); } }));
    dsList.sort((x, y) => x.tiet - y.tiet);
    const seqFor = (lop, W) => {
      const n = slotsPerWeek[lop] || 0; let ptr = 0; let res = [];
      for (let v = 1; v <= (W || week); v++) {
        const h = (hhWeek[v] || []).slice(0, n);
        const dr = (dsWeek[v] || []).length;
        const d = h.length ? Math.min(dr, n - h.length) : (dr ? n : 0);
        res = dsList.slice(ptr, ptr + d).concat(h);
        ptr += d;
      }
      return res;
    };
    // tuần đầu tiên mà các tiết của một bài được xếp vào lịch dạy (theo đúng thứ tự dạy, không theo cột “tuần” danh nghĩa của kế hoạch)
    const lop0 = (rows.find((r) => r.mon === 'Toán') || {}).lop; const taughtCache = {};
    const firstTaught = (tiets, phan) => {
      for (let W = 1; W <= week; W++) {
        const l = taughtCache[W] || (taughtCache[W] = seqFor(lop0, W));
        if (l.some((x) => x.phan === phan && tiets.indexOf(x.tiet) >= 0)) return W;
      }
      return null;
    };
    const seqs = {};
    rows.filter((r) => r.mon === 'Toán').forEach((r) => {
      if (!seqs[r.lop]) seqs[r.lop] = seqFor(r.lop);
      const k = (toanPos[r.lop] = (toanPos[r.lop] == null ? 0 : toanPos[r.lop] + 1));
      const it = seqs[r.lop][k];
      if (!it) { notes.push('Toán ' + r.lop + ': kế hoạch giáo dục chưa có tiết thứ ' + (k + 1) + ' của tuần ' + week + ' (tiết ' + r.tiet + '), hãy bổ sung bằng tay.'); return; }
      r.ppct = String(it.tiet);
      r.bai = it.e.bai.replace(/^Bài\s*\d+\s*[.:]\s*/i, '').trim();
      r.__e = it.e;
    });
    // --- HĐTN
    rows.filter((r) => r.mon === 'HĐTNHN').forEach((r) => {
      const e = hdtnW[pos.hdtn++];
      if (e) { r.ppct = String(e.ppct); r.bai = e.bai.replace(/\s*\.\s*$/, ''); } else notes.push('HĐTNHN ' + r.lop + ': kế hoạch giáo dục chưa có đủ tiết cho tuần ' + week + ' (tiết ' + r.tiet + ').');
    });
    // --- Công nghệ
    rows.filter((r) => r.mon === 'Công nghệ').forEach((r) => {
      const e = cnW[pos.cn++];
      if (e) { r.ppct = String(e.ppct); r.bai = e.bai.replace(/^Bài\s*\d+\s*\.\s*(?=Dự án)/i, '').replace(/\s*\(Tiết 1\)\s*$/i, '').trim(); } else notes.push('Công nghệ ' + r.lop + ': kế hoạch giáo dục chưa có đủ tiết cho tuần ' + week + ' (tiết ' + r.tiet + ').');
    });

    // --- chọn giáo án
    const lessons = []; const seen = new Map();
    const addLesson = (c, mon, extra) => {
      if (seen.has(c.key)) return seen.get(c.key);
      const start = (extra && extra.start) || week; // tuần bắt đầu do kế hoạch giáo dục quyết định, không lấy từ tên file
      const l = Object.assign({ mon, key: c.key, name: c.info.name, startWeek: start, mode: start < week ? 'sent' : 'full', sentWeek: start < week ? start : null, chuong: '', monLine: '', timeLine: '' }, extra || {});
      lessons.push(l); seen.set(c.key, l); return l;
    };
    // gộp các dòng cùng tên bài và liền tiết (bài kéo dài nhiều dòng/tuần trong kế hoạch giáo dục)
    const bai_info = (e) => {
      const set = new Set(e.tiets); const wk = new Set(e.weeks); let grew = true;
      while (grew) {
        grew = false;
        toanAllHk.forEach((x) => {
          if (x === e || x.phan !== e.phan || x.bai !== e.bai || x.tiets.every((t) => set.has(t))) return;
          if (x.tiets.some((t) => set.has(t - 1) || set.has(t + 1) || set.has(t))) { x.tiets.forEach((t) => set.add(t)); x.weeks.forEach((w) => wk.add(w)); grew = true; }
        });
      }
      return { tiets: Array.from(set).sort((a, b) => a - b), weeks: Array.from(wk).sort((a, b) => a - b) };
    };
    const bai_tiets = (e) => bai_info(e).tiets;
    // khối của lớp dạy Toán (“7A” → 7): chỉ ghép giáo án cùng khối (file ghi khối khác, ví dụ thư mục “TOÁN 8”, thì bỏ qua)
    const khoi = parseInt(lop0, 10) || null;
    const lopLine = 'Lớp ' + (khoi || 7);
    const toanFiles = cat.filter((c) => c.info.mon === 'Toán' && (!khoi || !c.info.khoi || c.info.khoi === khoi));
    // --- ghép theo NỘI DUNG giáo án: tên bài trong kế hoạch = tiêu đề từng bài trong file giáo án (kế hoạch đổi theo năm, tên file có thể lệch tuần)
    const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
    const GENERIC = new Set(['luyen', 'tap', 'chung', 'on', 'hoc', 'ki', 'kiem', 'tra', 'giua', 'cuoi', 'bai', 'chuong', 'trang']);
    const toks = (t) => noDia(t).replace(/^bai\s*\d+\s*[.:\-]?\s*/, '').replace(/^bai\s+(?=\D)/, '').replace(/(^|\s)trang\s*\d+/g, ' ').replace(/(^|\s)thuc hanh(\s|$)/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter((x) => x && ['hdthtn', 'hdtn', 'stem'].indexOf(x) < 0).map((x) => (ROMAN[x] ? String(ROMAN[x]) : x));
    const secScore = (a, b) => {
      if (!a.length || !b.length) return 0;
      if (a.length === b.length && a.every((x, i) => x === b[i])) return 2;
      const [sh, lo] = a.length <= b.length ? [a, b] : [b, a];
      return sh.length >= 4 && sh.every((x) => lo.indexOf(x) >= 0) ? 1 : 0;
    };
    const contentFind = (e) => {
      const A = toks(e.bai); if (!A.length) return null;
      const generic = A.every((x) => GENERIC.has(x) || /^\d+$/.test(x));
      const all = []; const nBai = (noDia(e.bai).match(/^bai\s*(\d+)/) || [])[1];
      toanFiles.forEach((c) => {
        if ((c.info.phan || 'Đại số') !== e.phan) return;
        const hkF = (c.name.match(/HKII|HKI/) || [])[0]; if (hkF && e.hk && (hkF === 'HKII' ? 2 : 1) !== e.hk) return; // khác học kì
        const d = 0; const numA = A.filter((x) => /^\d+$/.test(x)).join(',');
        (c.sections || []).forEach((s, i) => {
          const B = toks(s.title); if (B.filter((x) => /^\d+$/.test(x)).join(',') !== numA) return;
          const mB = noDia(s.title).match(/^bai\s*(\d+)/); // số bài theo sách giáo khoa cố định: cùng số thì ưu tiên, khác số thì loại
          if (nBai && mB && +mB[1] !== +nBai) return;
          const sc = secScore(A, B) + (nBai && mB ? 1.5 : 0); if (secScore(A, B)) all.push({ c, i, sc, d });
        });
      });
      // tên bài chung chung (Luyện tập, Ôn tập…) có thể lặp ở nhiều chương: chỉ nhận khi chỉ có đúng một bài như vậy
      const ok = generic ? (all.length === 1 ? all : []) : all;
      let best = null;
      ok.forEach((x) => { if (!best || x.sc > best.sc || (x.sc === best.sc && x.d < best.d)) best = x; });
      return best;
    };
    const addSec = (c, i, e) => {
      let l = seen.get(c.key);
      if (!l) { l = { mon: 'Toán', key: c.key, name: c.info.name, startWeek: week, mode: 'full', sentWeek: null, chuong: '', monLine: 'Môn Toán (' + e.phan + '); ' + lopLine, timeLine: '', phan: e.phan, secs: [] }; lessons.push(l); seen.set(c.key, l); }
      if (!l.secs) return l; // file đã được dùng nguyên file
      if (!l.secs.some((u) => u.i === i)) {
        const inf = bai_info(e); const first = firstTaught(inf.tiets, e.phan) || (inf.weeks.length ? inf.weeks[0] : week); const sent = first < week;
        l.secs.push({ i, mode: sent ? 'sent' : 'full', sentWeek: sent ? first : null, chuongPpct: e.chuong || '', timeLine: 'Thời gian thực hiện: ' + inf.tiets.length + ' tiết (Tuần ' + first + ': Tiết ' + inf.tiets.join(', ') + ')' });
        l.secs.sort((x, y) => x.i - y.i);
      }
      l.mode = l.secs.every((u) => u.mode === 'sent') ? 'sent' : 'full'; l.sentWeek = l.mode === 'sent' ? l.secs[0].sentWeek : null;
      return l;
    };
    const KEY = [[/HĐTHTN|HĐTN/i, /HĐTHTN|THỰC HÀNH/i], [/Ôn tập/i, /ÔN TẬP/i], [/Kiểm tra/i, /KT[CG]K/i], [/Luyện tập chung/i, /LTC|LUYỆN TẬP/i], [/Bài tập cuối chương|Bài tập chương/i, /BTC|BT CHƯƠNG/i]];
    rows.forEach((r) => {
      if (r.mon !== 'Toán' || !r.__e) return;
      const e = r.__e; const n = (e.bai.match(/Bài\s*(\d+)/i) || [])[1];
      const same = toanFiles.filter((c) => (c.info.phan || 'Đại số') === e.phan);
      const cf = contentFind(e);
      if (cf) { r.key = cf.c.key; addSec(cf.c, cf.i, e); return; }
      let f = n ? same.find((c) => baiNums(c.name).indexOf(+n) >= 0) : null;
      if (!f) {
        const kw = KEY.find(([re]) => re.test(e.bai));
        if (kw) {
          const hkOf = (c) => ((c.name.match(/HKII|HKI/) || [])[0] === 'HKII' ? 2 : 1);
          const cs = same.filter((c) => kw[1].test(c.name) && baiNums(c.name).length === 0 && (!e.hk || hkOf(c) === e.hk));
          f = cs.length === 1 ? cs[0] : null;
          if (!f && cs.length > 1) { notes.push('Có ' + cs.length + ' giáo án cùng loại cho “' + e.bai + '” (' + e.phan + ', tiết ' + r.ppct + '), chưa chọn được tự động.'); return; }
        }
      }
      if (!f) { notes.push('Chưa thấy giáo án cho “' + e.bai + '” (' + e.phan + ', tiết ' + r.ppct + ').'); return; }
      r.key = f.key;
      const inf0 = bai_info(e);
      const l = addLesson(f, 'Toán', { monLine: 'Môn Toán (' + e.phan + '); ' + lopLine, start: firstTaught(inf0.tiets, e.phan) || (inf0.weeks.length ? inf0.weeks[0] : week) });
      if (!l.chuongPpct) { l.chuongPpct = e.chuong || ''; l.phan = e.phan; }
      if (!l.timeLine) { const all = bai_tiets(e); l.timeLine = 'Thời gian thực hiện: ' + all.length + ' tiết (Tuần ' + l.startWeek + ': Tiết ' + all.join(', ') + ')'; }
    });
    [['HĐTNHN', 'HĐTN'], ['Công nghệ', 'Công nghệ']].forEach(([rm, mon]) => {
      const rs = rows.filter((r) => r.mon === rm && r.ppct);
      if (!rs.length) return;
      const plan = (mon === 'HĐTN' ? ctx.ppct.hdtn : ctx.ppct.cn) || [];
      const files = cat.filter((c) => c.info.mon === mon);
      // ghép theo số tiết PPCT ghi trong tên file; tuần do kế hoạch giáo dục quyết định (tên file không còn được tin về tuần)
      rs.forEach((r) => {
        const k = parseInt(r.lop, 10);
        const f = files.find((c) => c.info.tiets.indexOf(+r.ppct) >= 0 && (!k || !c.info.khoi || c.info.khoi === k));
        if (!f) { notes.push('Chưa thấy giáo án ' + mon + ' có “Tiết ' + r.ppct + '” trong tên file.'); return; }
        const wks = plan.filter((x) => f.info.tiets.indexOf(x.ppct) >= 0).map((x) => x.tuan);
        r.key = f.key; addLesson(f, mon, { start: wks.length ? Math.min.apply(null, wks) : week });
      });
    });
    rows.forEach((r) => { delete r.__src; delete r.__e; });

    const lich = { tuan: week, tu: rng.tu, den: rng.den, ngaySoan: opt.ngaySoan || '', giaoVien: gv.ten, to: gv.to || '', days };
    return { lich, lessons, notes: Array.from(new Set(notes)) };
  }

  return { readTables, parseTKB, listTeachers, parsePPCT, plan, noDia };
});
