/*
 * builder.js - ghép "Kế hoạch giảng dạy theo tuần" (.docx) từ:
 *   - file biểu mẫu (Format kế hoạch giảng dạy.docx)
 *   - các file giáo án (.docx) của từng bài
 * Chạy được trong trình duyệt (DOMParser/XMLSerializer có sẵn) và trong Node (truyền xmldom vào).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KHGD = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NS = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
    xml: 'http://www.w3.org/XML/1998/namespace',
    rels: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  };
  const REL_IMAGE = NS.r + '/image';
  const REL_CHART = NS.r + '/chart';

  // thứ tự phần tử con theo schema (Word rất kén thứ tự)
  const PPR_ORDER = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ');
  const RPR_ORDER = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath'.split(' ');
  const TCPR_ORDER = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark'.split(' ');

  const MAXW = 10060; // bề rộng bảng tối đa (twips) giống biểu mẫu

  // ---------------------------------------------------------------- tiện ích DOM
  const kids = (el) => Array.prototype.filter.call(el.childNodes, (n) => n.nodeType === 1);
  const all = (el, local, ns) => Array.prototype.slice.call(el.getElementsByTagNameNS(ns || NS.w, local));
  const wKids = (el, local) => kids(el).filter((n) => n.localName === local && n.namespaceURI === NS.w);
  const wKid = (el, local) => wKids(el, local)[0] || null;
  const isW = (el, local) => el && el.nodeType === 1 && el.localName === local && el.namespaceURI === NS.w;
  const txt = (el) => all(el, 't').map((t) => t.textContent || '').join('');
  const wattr = (el, name) => el.getAttributeNS(NS.w, name);

  function mk(doc, local, attrs) {
    const e = doc.createElementNS(NS.w, 'w:' + local);
    if (attrs) for (const k in attrs) e.setAttributeNS(NS.w, 'w:' + k, attrs[k]);
    return e;
  }

  function settext(doc, p, text) {
    const runs = wKids(p, 'r');
    let r;
    if (runs.length) {
      r = runs[0];
      kids(r).forEach((c) => { if (!isW(c, 'rPr')) r.removeChild(c); });
      runs.slice(1).forEach((x) => p.removeChild(x));
      kids(p).forEach((c) => { if (isW(c, 'proofErr')) p.removeChild(c); });
    } else {
      r = mk(doc, 'r');
      p.appendChild(r);
    }
    const t = mk(doc, 't');
    t.setAttributeNS(NS.xml, 'xml:space', 'preserve');
    t.appendChild(doc.createTextNode(text));
    r.appendChild(t);
  }

  function reorder(parent, order) {
    const ks = kids(parent);
    const idx = (c) => {
      if (c.namespaceURI !== NS.w) return order.length + 1;
      const i = order.indexOf(c.localName);
      return i < 0 ? order.length : i;
    };
    const sorted = ks.map((c, i) => ({ c, i })).sort((a, b) => idx(a.c) - idx(b.c) || a.i - b.i).map((x) => x.c);
    if (sorted.some((c, i) => c !== ks[i])) {
      ks.forEach((c) => parent.removeChild(c));
      sorted.forEach((c) => parent.appendChild(c));
    }
  }

  // ---------------------------------------------------------------- đường dẫn trong gói OOXML
  function resolvePath(baseDir, target) {
    if (target[0] === '/') return target.slice(1);
    const out = [];
    (baseDir + '/' + target).split('/').forEach((s) => {
      if (!s || s === '.') return;
      if (s === '..') out.pop(); else out.push(s);
    });
    return out.join('/');
  }
  function relativePath(fromDir, toPath) {
    const f = fromDir.split('/').filter(Boolean);
    const t = toPath.split('/');
    let i = 0;
    while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++;
    let s = '';
    for (let k = i; k < f.length; k++) s += '../';
    return s + t.slice(i).join('/');
  }
  const dirOf = (p) => (p.indexOf('/') < 0 ? '' : p.replace(/\/[^/]*$/, ''));
  const relsPathOf = (part) => dirOf(part) + (dirOf(part) ? '/' : '') + '_rels/' + part.split('/').pop() + '.rels';

  // ---------------------------------------------------------------- một gói docx
  class Pkg {
    constructor(env, zip) {
      this.env = env; this.zip = zip;
      this.ct = null; this.docRels = null; this.docRelsDoc = null; this.docDoc = null;
    }
    parse(xml) { return new this.env.DOMParser().parseFromString(xml, 'text/xml'); }
    ser(doc) { return new this.env.XMLSerializer().serializeToString(doc); }
    async text(path) { const f = this.zip.file(path); return f ? f.async('string') : null; }
    async bin(path) { const f = this.zip.file(path); return f ? f.async('uint8array') : null; }
    async init() {
      this.ctDoc = this.parse(await this.text('[Content_Types].xml'));
      this.docDoc = this.parse(await this.text('word/document.xml'));
      this.docRelsDoc = this.parse(await this.text('word/_rels/document.xml.rels'));
      this.docRels = this.readRels(this.docRelsDoc);
      return this;
    }
    readRels(doc) {
      const m = new Map();
      all(doc, 'Relationship', NS.rels).concat(Array.prototype.slice.call(doc.getElementsByTagName('Relationship')))
        .forEach((e) => {
          const id = e.getAttribute('Id');
          if (id && !m.has(id)) m.set(id, { id, type: e.getAttribute('Type'), target: e.getAttribute('Target'), external: e.getAttribute('TargetMode') === 'External' });
        });
      return m;
    }
    defaultType(ext) {
      const d = Array.prototype.slice.call(this.ctDoc.getElementsByTagName('Default')).find((e) => e.getAttribute('Extension').toLowerCase() === ext.toLowerCase());
      return d ? d.getAttribute('ContentType') : null;
    }
    overrideType(part) {
      const d = Array.prototype.slice.call(this.ctDoc.getElementsByTagName('Override')).find((e) => e.getAttribute('PartName') === '/' + part);
      return d ? d.getAttribute('ContentType') : null;
    }
    addDefault(ext, type) {
      if (this.defaultType(ext)) return;
      const e = this.ctDoc.createElementNS(NS.ct, 'Default');
      e.setAttribute('Extension', ext); e.setAttribute('ContentType', type);
      this.ctDoc.documentElement.insertBefore(e, this.ctDoc.documentElement.firstChild);
    }
    addOverride(part, type) {
      if (this.overrideType(part)) return;
      const e = this.ctDoc.createElementNS(NS.ct, 'Override');
      e.setAttribute('PartName', '/' + part); e.setAttribute('ContentType', type);
      this.ctDoc.documentElement.appendChild(e);
    }
    removeOverride(part) {
      Array.prototype.slice.call(this.ctDoc.getElementsByTagName('Override')).forEach((e) => {
        if (e.getAttribute('PartName') === '/' + part) e.parentNode.removeChild(e);
      });
    }
    addDocRel(type, target, external) {
      this._n = (this._n || 0) + 1;
      const id = 'rIdKH' + this._n;
      const e = this.docRelsDoc.createElementNS(NS.rels, 'Relationship');
      e.setAttribute('Id', id); e.setAttribute('Type', type); e.setAttribute('Target', target);
      if (external) e.setAttribute('TargetMode', 'External');
      this.docRelsDoc.documentElement.appendChild(e);
      this.docRels.set(id, { id, type, target, external: !!external });
      return id;
    }
  }

  async function openPkg(env, data) {
    const zip = await env.JSZip.loadAsync(data);
    return new Pkg(env, zip).init();
  }

  // ---------------------------------------------------------------- nhập phần tử từ giáo án nguồn
  class Importer {
    constructor(target, src) {
      this.t = target; this.s = src; this.map = new Map(); this.parts = new Map(); this.styleIds = target.styleIds;
    }
    uniq(dir, stem, ext) {
      this.t.counter = (this.t.counter || 0) + 1;
      return (dir ? dir + '/' : '') + stem.replace(/\d+$/, '') + '_kh' + this.t.counter + (ext ? '.' + ext : '');
    }
    // sao chép một part (kèm quan hệ con) sang gói đích, trả về đường dẫn mới
    async copyPart(srcPath) {
      if (this.parts.has(srcPath)) return this.parts.get(srcPath);
      const data = await this.s.bin(srcPath);
      if (!data) return null;
      const base = srcPath.split('/').pop();
      const m = base.match(/^(.*?)(?:\.([^.]+))?$/);
      const newPath = this.uniq(dirOf(srcPath), m[1], m[2]);
      this.parts.set(srcPath, newPath);
      this.t.zip.file(newPath, data);
      const ov = this.s.overrideType(srcPath);
      if (ov) this.t.addOverride(newPath, ov);
      else if (m[2]) { const df = this.s.defaultType(m[2]); if (df) this.t.addDefault(m[2], df); }
      const rp = relsPathOf(srcPath);
      const relsXml = await this.s.text(rp);
      if (relsXml) {
        const rdoc = this.s.parse(relsXml);
        const rels = this.s.readRels(rdoc);
        const out = this.t.parse('<Relationships xmlns="' + NS.rels + '"/>');
        for (const r of rels.values()) {
          const e = out.createElementNS(NS.rels, 'Relationship');
          e.setAttribute('Id', r.id); e.setAttribute('Type', r.type);
          if (r.external) { e.setAttribute('Target', r.target); e.setAttribute('TargetMode', 'External'); }
          else {
            const np = await this.copyPart(resolvePath(dirOf(srcPath), r.target));
            if (!np) continue;
            e.setAttribute('Target', relativePath(dirOf(newPath), np));
          }
          out.documentElement.appendChild(e);
        }
        this.t.zip.file(relsPathOf(newPath), this.t.ser(out));
      }
      return newPath;
    }
    async mapRel(rid) {
      if (this.map.has(rid)) return this.map.get(rid);
      const r = this.s.docRels.get(rid);
      let res = null;
      if (r) {
        if (r.external) res = this.t.addDocRel(r.type, r.target, true);
        else if (r.type === REL_IMAGE || r.type === REL_CHART) {
          const np = await this.copyPart(resolvePath('word', r.target));
          if (np) res = this.t.addDocRel(r.type, relativePath('word', np), false);
        }
      }
      this.map.set(rid, res);
      return res;
    }
    async import(el) {
      const n = this.t.docDoc.importNode(el, true);
      const nodes = [n].concat(Array.prototype.slice.call(n.getElementsByTagName('*')));
      for (const node of nodes) {
        const atts = Array.prototype.slice.call(node.attributes || []);
        for (const at of atts) {
          if (at.namespaceURI === NS.r && ['embed', 'id', 'link', 'pict'].indexOf(at.localName) >= 0) {
            const nid = await this.mapRel(at.value);
            if (nid) node.setAttributeNS(NS.r, 'r:' + at.localName, nid);
            else node.removeAttributeNS(NS.r, at.localName);
          }
        }
      }
      this.clean(n);
      return n;
    }
    clean(n) {
      all(n, 'numPr').forEach((x) => x.parentNode.removeChild(x));
      all(n, 'pPr').forEach((pp) => { const s = wKid(pp, 'sectPr'); if (s) pp.removeChild(s); });
      ['pStyle', 'tblStyle', 'rStyle'].forEach((tag) => all(n, tag).forEach((s) => {
        if (!this.styleIds.has(wattr(s, 'val'))) s.parentNode.removeChild(s);
      }));
    }
  }

  // ---------------------------------------------------------------- chuẩn hoá định dạng giống biểu mẫu
  function normalize(doc, el) {
    all(el, 'r').forEach((r) => {
      let rp = wKid(r, 'rPr');
      if (!rp) { rp = mk(doc, 'rPr'); r.insertBefore(rp, r.firstChild); }
      ['rFonts', 'sz', 'szCs'].forEach((t) => wKids(rp, t).forEach((x) => rp.removeChild(x)));
      rp.appendChild(mk(doc, 'sz', { val: '28' }));
      rp.appendChild(mk(doc, 'szCs', { val: '28' }));
    });
    const paras = (isW(el, 'p') ? [el] : []).concat(all(el, 'p'));
    paras.forEach((p) => {
      let pp = wKid(p, 'pPr');
      if (!pp) { pp = mk(doc, 'pPr'); p.insertBefore(pp, p.firstChild); }
      let sp = wKid(pp, 'spacing');
      if (!sp) { sp = mk(doc, 'spacing'); pp.appendChild(sp); }
      sp.setAttributeNS(NS.w, 'w:line', '240');
      sp.setAttributeNS(NS.w, 'w:lineRule', 'auto');
      sp.setAttributeNS(NS.w, 'w:after', '0');
      ['afterLines', 'beforeLines'].forEach((a) => { if (sp.hasAttributeNS(NS.w, a)) sp.removeAttributeNS(NS.w, a); });
    });
    const tbls = (isW(el, 'tbl') ? [el] : []).concat(all(el, 'tbl'));
    tbls.forEach((t) => {
      const grid = wKid(t, 'tblGrid');
      const cols = wKids(grid, 'gridCol');
      const tot = cols.reduce((s, c) => s + parseInt(wattr(c, 'w') || '0', 10), 0);
      const k = tot ? Math.min(1, MAXW / tot) : 1;
      cols.forEach((c) => c.setAttributeNS(NS.w, 'w:w', String(Math.floor(parseInt(wattr(c, 'w'), 10) * k))));
      all(t, 'tcW').forEach((c) => {
        if (wattr(c, 'type') === 'dxa') c.setAttributeNS(NS.w, 'w:w', String(Math.floor(parseInt(wattr(c, 'w') || '0', 10) * k)));
      });
      const pr = wKid(t, 'tblPr');
      let w = wKid(pr, 'tblW');
      if (!w) { w = mk(doc, 'tblW'); pr.appendChild(w); }
      w.setAttributeNS(NS.w, 'w:type', 'dxa');
      w.setAttributeNS(NS.w, 'w:w', String(Math.floor(tot * k)));
      wKids(pr, 'tblInd').forEach((x) => pr.removeChild(x));
    });
    all(el, 'extent', NS.wp).forEach((ex) => {
      const cx = parseInt(ex.getAttribute('cx'), 10); const cy = parseInt(ex.getAttribute('cy'), 10);
      if (cx > 5900000) {
        const f = 5900000 / cx;
        ex.setAttribute('cx', String(Math.floor(cx * f))); ex.setAttribute('cy', String(Math.floor(cy * f)));
        all(ex.parentNode, 'ext', NS.a).forEach((ae) => {
          ae.setAttribute('cx', String(Math.floor(parseInt(ae.getAttribute('cx'), 10) * f)));
          ae.setAttribute('cy', String(Math.floor(parseInt(ae.getAttribute('cy'), 10) * f)));
        });
      }
    });
  }

  // ---------------------------------------------------------------- phân tích giáo án nguồn
  const RE_MARK = /^I\.\s*M[ỤU]C\s*TI[ÊE]U/i;

  function bodyKids(pkg) { return kids(wKid(pkg.docDoc.documentElement, 'body')).filter((e) => !isW(e, 'sectPr')); }

  function isBlank(e) {
    return isW(e, 'p') && !txt(e).trim() && !all(e, 'drawing').length && !all(e, 'pict').length &&
      !all(e, 'br').some((b) => wattr(b, 'type') === 'page') && !all(e, 'object').length;
  }
  function isSigTable(e) { return isW(e, 'tbl') && /GIÁO VIÊN BỘ MÔN|K[ÍÝ]\s*DUYỆT/i.test(txt(e)); }

  // Tách phần đầu: các dòng tiêu đề trước "I. MỤC TIÊU"
  function analyzeHeader(els) {
    const idx = els.findIndex((e) => isW(e, 'p') && RE_MARK.test(txt(e).trim()));
    const lines = [];
    const upto = idx < 0 ? Math.min(els.length, 10) : idx;
    for (let i = 0; i < upto; i++) {
      const e = els[i];
      if (!isW(e, 'p')) continue;
      const t = txt(e).replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (/^Ngày\s/i.test(t) || /^Họ và tên/i.test(t) || /^Tổ chuyên môn/i.test(t)) continue;
      lines.push({ i, text: t });
    }
    return { idx, lines };
  }

  /** Giáo án có thể gồm nhiều bài (mỗi bài có phần tiêu đề + "Môn học" + "I. MỤC TIÊU"). Trả về [{start,end}] theo chỉ số phần tử. */
  function sectionsOf(els) {
    const marks = [];
    els.forEach((e, i) => { if (isW(e, 'p') && RE_MARK.test(txt(e).trim())) marks.push(i); });
    const starts = [0];
    for (let k = 1; k < marks.length; k++) {
      let m = -1;
      for (let i = marks[k] - 1; i > marks[k - 1] && i >= marks[k] - 8; i--) { if (isW(els[i], 'p') && /^M[ôo]n[^a-zà-ỹ]/i.test(txt(els[i]).trim() + ' ')) { m = i; break; } }
      if (m < 0) continue; // không có phần tiêu đề riêng: thuộc bài trước
      let s = m;
      while (s - 1 > marks[k - 1] && m - s < 5 && isW(els[s - 1], 'p') && txt(els[s - 1]).trim() && !hasPageBreak(els[s - 1])) s--;
      // các dòng "Ngày …/Họ và tên …/Tổ chuyên môn …" đứng trước tiêu đề cũng thuộc phần đầu của bài này
      let q = s; let j = s;
      while (j - 1 > marks[k - 1] && (isW(els[j - 1], 'p') || isW(els[j - 1], 'tbl'))) {
        const t = txt(els[j - 1]).trim();
        if (!t) { j--; continue; }
        if (/^(Ngày\s|Họ và tên|Tổ chuyên môn)/i.test(t) && !isSigTable(els[j - 1])) { j--; q = j; continue; }
        break;
      }
      starts.push(q);
    }
    return starts.map((s, i) => ({ start: s, end: i + 1 < starts.length ? starts[i + 1] : els.length }));
  }

  /** Đọc thông tin nhanh của 1 giáo án (để hiển thị trên giao diện). */
  async function inspectSource(env, data) {
    const pkg = await openPkg(env, data);
    const els = bodyKids(pkg);
    const h = analyzeHeader(els);
    const sections = sectionsOf(els).map((sc) => {
      const hh = analyzeHeader(els.slice(sc.start, sc.end));
      const ls = hh.lines.map((x) => x.text);
      return { title: ls.filter((t) => !/^\(?\s*Thời gian/i.test(t) && !/^Môn[^a-zà-ỹ]/i.test(t + ' ') && !/^\(Đại số/i.test(t) && !/^CHƯƠNG/i.test(t)).join(' '), chuong: ls.find((t) => /^CHƯƠNG/i.test(t)) || '' };
    });
    const time = h.lines.find((l) => /Thời gian thực hiện/i.test(l.text));
    const titles = h.lines.filter((l) => !/^\(?\s*Thời gian/i.test(l.text) && !/^Môn\b/i.test(l.text) && !/^\(Đại số/i.test(l.text)).map((l) => l.text);
    const tiets = [];
    els.forEach((e) => {
      if (isW(e, 'p')) {
        const m = txt(e).trim().match(/^TIẾT\s*([123])\s*[:.]?\s*(.*)$/i);
        if (m) tiets.push(m[0]);
      }
    });
    return { sections, titles, time: time ? time.text : '', nTiet: time ? ((time.text.match(/(\d+)\s*tiết/i) || [])[1] || '') : '', hasMarker: h.idx >= 0, tietHeads: tiets };
  }

  // ---------------------------------------------------------------- bảng lịch báo giảng
  function setCell(doc, tc, text) {
    const ps = wKids(tc, 'p');
    ps.slice(1).forEach((p) => tc.removeChild(p));
    settext(doc, ps[0], text || '');
  }
  function setCell2(doc, tc, l1, l2) {
    const ps = wKids(tc, 'p');
    settext(doc, ps[0], l1);
    if (ps.length > 1) { settext(doc, ps[1], l2); ps.slice(2).forEach((p) => tc.removeChild(p)); }
    else { const np = ps[0].cloneNode(true); settext(doc, np, l2); ps[0].parentNode.insertBefore(np, ps[0].nextSibling); }
  }
  function setBorders(doc, tc, top, bottom) {
    let pr = wKid(tc, 'tcPr');
    if (!pr) { pr = mk(doc, 'tcPr'); tc.insertBefore(pr, tc.firstChild); }
    wKids(pr, 'tcBorders').forEach((x) => pr.removeChild(x));
    const b = mk(doc, 'tcBorders');
    [['top', top], ['left', true], ['bottom', bottom], ['right', true]].forEach(([side, on]) => {
      const e = mk(doc, side);
      if (on) { e.setAttributeNS(NS.w, 'w:val', 'single'); e.setAttributeNS(NS.w, 'w:sz', '4'); e.setAttributeNS(NS.w, 'w:space', '0'); e.setAttributeNS(NS.w, 'w:color', 'auto'); }
      else e.setAttributeNS(NS.w, 'w:val', 'nil');
      b.appendChild(e);
    });
    pr.appendChild(b);
    reorder(pr, TCPR_ORDER);
  }
  const vmergeState = (tc) => { const pr = wKid(tc, 'tcPr'); const v = pr && wKid(pr, 'vMerge'); return !v ? null : (wattr(v, 'val') === 'restart' ? 'restart' : 'cont'); };

  function buildTable(doc, tbl, lich) {
    const trs = wKids(tbl, 'tr');
    const HDR = trs[0]; const T_RESTART = trs[2]; const T_CONT = trs[3];
    trs.slice(2).forEach((tr) => tbl.removeChild(tr));
    const hp = all(HDR, 'p');
    settext(doc, hp[0], 'LỊCH BÁO GIẢNG TUẦN ' + lich.tuan);
    settext(doc, hp[1], '(Từ ngày ' + lich.tu + ' đến ' + lich.den + ')');
    const tcR = wKids(T_RESTART, 'tc');
    const tcC = wKids(T_CONT, 'tc');
    const FIELDS = ['mon', 'tiet', 'lop', 'bai', 'ppct', 'dd', 'gc'];
    const rows = [];
    lich.days.forEach((day) => {
      const seq = [];
      [['Sáng', day.sang], ['Chiều', day.chieu]].forEach(([name, list]) => {
        const l = (list || []).slice(0, 3);
        while (l.length < 3) l.push({});
        l.forEach((r) => seq.push({ sess: name, r }));
      });
      let prev = null;
      seq.forEach((it, i) => {
        const tr = T_CONT.cloneNode(true);
        const tcs = wKids(tr, 'tc');
        const d = (i === 0 ? tcR[0] : tcC[0]).cloneNode(true); tr.replaceChild(d, tcs[0]);
        if (i === 0) setCell2(doc, d, day.thu, day.ngay);
        const s = (it.sess !== prev ? tcR[1] : tcC[1]).cloneNode(true); tr.replaceChild(s, tcs[1]);
        if (it.sess !== prev) setCell(doc, s, it.sess);
        const cs = wKids(tr, 'tc');
        FIELDS.forEach((f, k) => setCell(doc, cs[2 + k], it.r[f] || ''));
        tbl.appendChild(tr); rows.push(tr); prev = it.sess;
      });
    });
    rows.forEach((tr, ri) => {
      wKids(tr, 'tc').forEach((tc, ci) => {
        if (ci < 2) {
          const cont = vmergeState(tc) === 'cont';
          const nx = rows[ri + 1] ? wKids(rows[ri + 1], 'tc')[ci] : null;
          const ncont = nx ? vmergeState(nx) === 'cont' : false;
          setBorders(doc, tc, !cont, !ncont);
        } else setBorders(doc, tc, true, true);
      });
    });
  }

  // ---------------------------------------------------------------- ghép toàn bộ
  const isSepLine = (e) => isW(e, 'p') && /^={5,}/.test(txt(e).trim());
  const hasPageBreak = (e) => all(e, 'br').some((b) => wattr(b, 'type') === 'page');

  function monLineFor(mon, lines) {
    if (mon === 'Công nghệ') return 'Môn Công nghệ; Lớp 6';
    if (mon === 'HĐTN') return 'Hoạt động trải nghiệm hướng nghiệp; Lớp 7';
    const j = lines.map((l) => l.text).join(' ');
    if (/Đại số\s*\+\s*Hình học/i.test(j)) return 'Môn Toán (Đại số + Hình học); Lớp 7';
    if (/Hình học/i.test(j)) return 'Môn Toán (Hình học); Lớp 7';
    return 'Môn Toán (Đại số); Lớp 7';
  }
  const stripParen = (s) => (/^\(/.test(s) ? s.replace(/^\(\s*/, '').replace(/\s*\)\s*$/, '') : s).trim();

  /**
   * opts = {
   *   env: {JSZip, DOMParser, XMLSerializer},
   *   template: ArrayBuffer|Uint8Array,
   *   lich: { tuan, tu, den, ngaySoan, giaoVien, to, days:[{thu,ngay,sang:[row..],chieu:[row..]}] },
   *   lessons: [{ mon:'Toán'|'HĐTN'|'Công nghệ', key, mode:'full'|'sent', sentWeek, chuong, monLine, timeLine }],
   *   sources: { key: ArrayBuffer }
   * }
   */
  async function build(opts) {
    const env = opts.env;
    const T = await openPkg(env, opts.template);
    const doc = T.docDoc;
    const body = wKid(doc.documentElement, 'body');
    const B = kids(body);
    const stylesXml = await T.text('word/styles.xml');
    T.styleIds = new Set();
    if (stylesXml) all(T.parse(stylesXml), 'style').forEach((s) => T.styleIds.add(wattr(s, 'styleId')));

    // ---- tìm các đoạn mẫu trong biểu mẫu
    const find = (re, from) => { for (let i = from || 0; i < B.length; i++) if (isW(B[i], 'p') && re.test(txt(B[i]).trim())) return i; return -1; };
    const need = (i, what) => { if (i < 0) throw new Error('Biểu mẫu thiếu mục: ' + what); return i; };
    const iDate = need(find(/^Ngày soạn/), '"Ngày soạn"');
    const iToan = need(find(/^\*\s*MÔN TOÁN/i), '"*MÔN TOÁN"');
    const iChuong = need(find(/^CHƯƠNG/i, iToan), '"CHƯƠNG ..."');
    const iBai = need(find(/^BÀI\s*\d+/i, iChuong), '"BÀI ..."');
    let iPB = -1;
    for (let i = iBai + 3; i < B.length; i++) if (isW(B[i], 'p') && !txt(B[i]).trim() && hasPageBreak(B[i])) { iPB = i; break; }
    need(iPB, 'đoạn ngắt trang');
    const iHd = need(find(/^HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP/i, iPB), '"HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP"');
    const iT1 = need(find(/^TIẾT\s*1/i, iHd), '"TIẾT 1"');
    const iCN = need(find(/^MÔN CÔNG NGHỆ/i, iT1), '"MÔN CÔNG NGHỆ"');
    const iSep = B.findIndex((e, i) => i > iCN && isSepLine(e));
    need(iSep, 'dòng =====');
    const C = (i) => B[i].cloneNode(true);
    const T_MON = C(iToan), T_EMPTY = C(iToan + 1), T_CHUONG = C(iChuong), T_BAI = C(iBai), T_MONL = C(iBai + 1), T_TIME = C(iBai + 2);
    const T_PB = C(iPB), T_HD = C(iHd);
    const T_TTITLE = C(iT1), T_TSUB = C(iT1 + 1), T_TMON = C(iT1 + 3), T_TTIME = C(iT1 + 4);
    const T_CN = C(iCN), T_CNT = C(iCN + 1), T_CNM = C(iCN + 2), T_CNTIME = C(iCN + 3);
    const anchor = B[iSep];

    // ---- tiêu đề + bảng lịch
    buildTable(doc, B[0], opts.lich);
    const L = opts.lich;
    settext(doc, B[iDate], 'Ngày soạn: ' + L.ngaySoan + new Array(41).join(' ') + 'Họ và tên giáo viên: ' + L.giaoVien);
    const tcmOrig = txt(B[iDate + 1]);
    settext(doc, B[iDate + 1], /Tổ chuyên môn:/.test(tcmOrig) ? tcmOrig.replace(/Tổ chuyên môn:.*$/, 'Tổ chuyên môn: ' + L.to) : 'Tổ chuyên môn: ' + L.to);

    // ---- xoá nội dung cũ của biểu mẫu
    for (let i = iDate + 2; i < iSep; i++) body.removeChild(B[i]);

    const put = (el) => { body.insertBefore(el, anchor); return el; };
    const putClone = (t, text) => { const c = t.cloneNode(true); if (text != null) settext(doc, c, text); return put(c); };
    const pageBreakBefore = (p) => {
      let pp = wKid(p, 'pPr');
      if (!pp) { pp = mk(doc, 'pPr'); p.insertBefore(pp, p.firstChild); }
      pp.appendChild(mk(doc, 'pageBreakBefore'));
    };
    let added = 0;

    // Bảng lịch báo giảng gần kín trang 1: đoạn trống + đoạn ngắt trang của biểu mẫu bị tràn sang trang 2 rồi mới ngắt → trang 2 trống.
    // Bỏ hai đoạn đó, cho “Ngày soạn” tự xuống trang mới (pageBreakBefore).
    for (let i = iDate - 1; i > 0 && isW(B[i], 'p') && !txt(B[i]).trim(); i--) body.removeChild(B[i]);
    pageBreakBefore(B[iDate]);

    const trimContent = (els, start) => {
      let list = els.slice(start).filter((e) => !isSigTable(e));
      while (list.length && (isBlank(list[list.length - 1]))) list.pop();
      return list;
    };
    const importList = async (imp, list) => {
      for (const e of list) { const n = await imp.import(e); normalize(doc, n); put(n); added++; }
    };

    const groups = { 'Toán': [], 'HĐTN': [], 'Công nghệ': [] };
    (opts.lessons || []).forEach((l) => { if (groups[l.mon]) groups[l.mon].push(l); });

    for (const mon of ['Toán', 'HĐTN', 'Công nghệ']) {
      const list = groups[mon];
      if (!list.length) continue;
      // tiêu đề nhóm môn
      if (mon === 'Toán') { putClone(T_MON); putClone(T_EMPTY); }
      else if (mon === 'HĐTN') { const p = putClone(T_HD); if (added) pageBreakBefore(p); putClone(T_EMPTY); }
      else { const p = putClone(T_CN); if (added) pageBreakBefore(p); }
      added++;
      let prevFull = null; let lastChuong = '';
      for (const l0 of list) {
        const data = opts.sources[l0.key];
        if (!data) throw new Error('Thiếu file giáo án: ' + l0.key);
        const S = await openPkg(env, data);
        const imp = new Importer(T, S);
        const allEls = bodyKids(S);
        const secDefs = (l0.secs && l0.secs.length) ? sectionsOf(allEls) : null;
        const units = secDefs ? l0.secs.filter((u) => secDefs[u.i]).map((u) => ({ l: Object.assign({}, l0, u), els: allEls.slice(secDefs[u.i].start, secDefs[u.i].end) })) : [{ l: l0, els: allEls }];
        if (!units.length) units.push({ l: l0, els: allEls });
        for (const unit of units) {
        const l = unit.l; const els = unit.els;
        const h = analyzeHeader(els);
        if (h.idx < 0 && mon !== 'HĐTN') throw new Error('Không tìm thấy mục "I. MỤC TIÊU" trong: ' + l.key);
        const sent = l.mode === 'sent';
        if (prevFull === true) putClone(T_PB); else if (prevFull === false) putClone(T_EMPTY);

        if (mon === 'HĐTN') {
          let iS = els.findIndex((e) => isW(e, 'p') && /^TIẾT\s*1/i.test(txt(e).trim()));
          if (iS < 0) iS = els.findIndex((e) => isW(e, 'p') && txt(e).trim()); // bài kiểm tra: không có “TIẾT 1”, lấy dòng đầu làm tiêu đề
          if (iS < 0) throw new Error('Giáo án trống: ' + l.key);
          if (sent) {
            putClone(T_TTITLE, txt(els[iS]).trim());
            putClone(T_TMON, l.monLine || monLineFor(mon, []));
            putClone(T_TTIME, '[Đã gửi ở tuần ' + l.sentWeek + ']');
          } else {
            const list2 = trimContent(els, iS);
            let pre = true;
            for (const e of list2) {
              const t = isW(e, 'p') ? txt(e).trim() : '';
              if (isW(e, 'p') && RE_MARK.test(t)) pre = false;
              if (isW(e, 'p') && /^TIẾT\s*[123]/i.test(t)) pre = true;
              if (pre && isW(e, 'p')) {
                if (!t) continue;
                if (/^TIẾT/i.test(t) || e === els[iS]) putClone(T_TTITLE, t);
                else if (/^Môn/i.test(t)) putClone(T_TMON, 'Hoạt động trải nghiệm hướng nghiệp; Lớp 7');
                else if (/^Thời gian/i.test(t)) putClone(T_TTIME, t);
                else putClone(T_TSUB, t);
                added++; continue;
              }
              const n = await imp.import(e); normalize(doc, n); put(n); added++;
            }
          }
          prevFull = !sent;
          continue;
        }

        // ---- Toán / Công nghệ
        const lines = h.lines;
        const isTime = (x) => /Thời gian thực hiện/i.test(x.text);
        const isMon = (x) => /^Môn\b/i.test(x.text) || /^\(Đại số/i.test(x.text);
        const timeSrc = lines.find(isTime);
        const chuongSrc = lines.filter((x) => /^CHƯƠNG/i.test(x.text));
        const titles = lines.filter((x) => !isTime(x) && !isMon(x) && !/^CHƯƠNG/i.test(x.text));
        const chuongText = (l.chuong != null && l.chuong !== '') ? l.chuong : chuongSrc.map((x) => x.text).join(' ');
        if (mon === 'Toán') {
          if (chuongText && chuongText !== lastChuong) { putClone(T_CHUONG, chuongText); added++; }
          lastChuong = chuongText || lastChuong;
          titles.forEach((x) => { putClone(T_BAI, x.text); added++; });
        } else {
          if (chuongText) putClone(T_CNT, chuongText);
          titles.forEach((x) => putClone(T_CNT, x.text.replace(/^TIẾT\s*\d+\s*[.:]\s*/i, '').replace(/^BÀI\b/, 'Bài')));
          added++;
        }
        putClone(mon === 'Toán' ? T_MONL : T_CNM, l.monLine || monLineFor(mon, lines));
        const timeText = l.timeLine || (timeSrc ? stripParen(timeSrc.text) : '');
        if (timeText) putClone(mon === 'Toán' ? T_TIME : T_CNTIME, timeText);
        if (sent) {
          putClone(mon === 'Toán' ? T_TIME : T_CNTIME, '[Đã gửi ở tuần ' + l.sentWeek + ']');
        } else {
          await importList(imp, trimContent(els, h.idx));
        }
        prevFull = !sent;
        }
      }
    }
    putClone(T_EMPTY);

    // ---- hoàn thiện XML
    all(body, 'pPr').forEach((p) => reorder(p, PPR_ORDER));
    all(body, 'rPr').forEach((p) => { if (p.parentNode && (isW(p.parentNode, 'r') || isW(p.parentNode, 'pPr'))) reorder(p, RPR_ORDER); });
    all(body, 'tcPr').forEach((p) => reorder(p, TCPR_ORDER));
    Array.prototype.slice.call(body.getElementsByTagName('*')).forEach((e) => {
      ['paraId', 'textId'].forEach((a) => { if (e.hasAttributeNS(NS.w14, a)) e.removeAttributeNS(NS.w14, a); });
    });
    let did = 1;
    all(doc.documentElement, 'docPr', NS.wp).forEach((d) => d.setAttribute('id', String(did++)));

    // ---- bỏ ảnh/biểu đồ của biểu mẫu không còn được dùng
    const used = new Set();
    Array.prototype.slice.call(doc.getElementsByTagName('*')).forEach((e) => {
      Array.prototype.slice.call(e.attributes || []).forEach((a) => { if (a.namespaceURI === NS.r) used.add(a.value); });
    });
    const delTree = async (path) => {
      const rp = relsPathOf(path);
      const rx = await T.text(rp);
      if (rx) {
        const rels = T.readRels(T.parse(rx));
        for (const r of rels.values()) if (!r.external) await delTree(resolvePath(dirOf(path), r.target));
        T.zip.remove(rp);
      }
      T.zip.remove(path); T.removeOverride(path);
    };
    const relEls = Array.prototype.slice.call(T.docRelsDoc.getElementsByTagName('Relationship'));
    for (const e of relEls) {
      const type = e.getAttribute('Type'); const id = e.getAttribute('Id');
      if ((type === REL_IMAGE || type === REL_CHART) && !used.has(id) && e.getAttribute('TargetMode') !== 'External') {
        const path = resolvePath('word', e.getAttribute('Target'));
        e.parentNode.removeChild(e);
        await delTree(path);
      }
    }
    T.zip.file('word/document.xml', T.ser(doc));
    T.zip.file('word/_rels/document.xml.rels', T.ser(T.docRelsDoc));
    T.zip.file('[Content_Types].xml', T.ser(T.ctDoc));
    return T.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  /** Kiểm tra biểu mẫu có đủ các mục mà trang cần làm mẫu định dạng; trả về danh sách mục còn thiếu. */
  async function checkTemplate(env, data) {
    const pkg = await openPkg(env, data);
    const els = bodyKids(pkg);
    const has = (re) => els.some((e) => isW(e, 'p') && re.test(txt(e).trim()));
    const need = [
      [/^Ngày soạn/, '“Ngày soạn … Họ và tên giáo viên”'],
      [/^\*\s*MÔN TOÁN/i, '“*MÔN TOÁN”'],
      [/^CHƯƠNG/i, 'dòng “CHƯƠNG …”'],
      [/^BÀI\s*\d+/i, 'dòng “BÀI …”'],
      [/^HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP/i, '“HOẠT ĐỘNG TRẢI NGHIỆM HƯỚNG NGHIỆP”'],
      [/^TIẾT\s*1/i, '“TIẾT 1 …”'],
      [/^MÔN CÔNG NGHỆ/i, '“MÔN CÔNG NGHỆ”'],
      [/^={5,}/, 'dòng “=====” trước phần ký duyệt'],
    ];
    const missing = need.filter(([re]) => !has(re)).map((x) => x[1]);
    if (!els.some((e) => isW(e, 'tbl'))) missing.unshift('bảng “Lịch báo giảng”');
    return missing;
  }

  return { build, inspectSource, checkTemplate, NS };
});
