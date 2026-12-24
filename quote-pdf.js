// GB Diary - a real PDF file for the quotation builder ("Download PDF" and "Send via WhatsApp").
//
// How it works: the quotation is laid out as a normal web page (the same page the old print version showed), in a hidden
// frame. This file then reads where the browser put every piece of it - boxes, lines, pictures and each letter of text -
// and writes the same thing out as a PDF page: real text (selectable, searchable) in the portal's own fonts, vector
// lines and boxes, JPEG photos, and clickable links ("[Pic 1]" jumps to that photo in the same PDF).
// Pages are A4 with the same margins as the portal's quotation PDF; rows, boxes and photos are never cut in half.
//
// Needs quote-pdf-fonts.js (QB_PDF_FONTS) loaded first. Used by app.js (_qbMakePdf). Nothing here talks to the network.

(function (global) {
  'use strict';

  var PT = 0.75;                                   // one CSS pixel is 0.75 point
  var PAGE_W = 595.276, PAGE_H = 841.89;           // A4 in points
  var MARG = { l: 57, t: 54, r: 55, b: 68 };       // page margins in CSS pixels: the same as the portal's quotation PDF
  var BODY_H = PAGE_H / PT - MARG.t - MARG.b;      // room for content on one page (px)
  var F = global.QB_PDF_FONTS;

  // ── text clean-up: the fonts hold Latin letters, £ € and the usual punctuation; anything else is tidied to look-alikes ──
  var LIKE = { '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd', '\u0126': 'H', '\u0127': 'h', '\u0131': 'i', '\u0138': 'k',
    '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2015': '-', '\u2032': "'", '\u2033': '"', '\u2192': '->', '\u2190': '<-', '\u03a9': 'ohm', '\u2126': 'ohm', '\u03bc': '\u00b5', '\u2265': '>=', '\u2264': '<=', '\u2260': '!=', '\u2248': '~', '\u2212': '-',
    '\u00d7': '\u00d7', '\u2713': 'v', '\u2714': 'v', '\u2715': 'x', '\u2716': 'x', '\u25cf': '\u2022', '\u25aa': '\u2022', '\u2219': '\u2022' };
  function clean(s) {
    s = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
      .replace(/[\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\ufe00-\ufe0f\ufeff]/g, '');
    var map = F.sans.map, out = '';
    for (var ch of s) {
      var cp = ch.codePointAt(0);
      if (ch === '\n' || map[cp]) { out += ch; continue; }
      if (cp > 0xffff) continue;                                              // emoji and other pictures: dropped
      var alt = LIKE[ch] || ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      var ok = alt && alt !== ch;
      if (ok) for (var c2 of alt) if (!map[c2.codePointAt(0)]) { ok = false; break; }
      out += ok ? alt : '?';
    }
    return out;
  }

  // ── small helpers ──
  function num(x) { return String(+x.toFixed(3)); }
  function hex4(n) { return ('0000' + n.toString(16)).slice(-4); }
  function latin1(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }
  function concat(list) {
    var n = 0, i; for (i = 0; i < list.length; i++) n += list[i].length;
    var out = new Uint8Array(n), p = 0; for (i = 0; i < list.length; i++) { out.set(list[i], p); p += list[i].length; }
    return out;
  }
  function b64bytes(b64) { var bin = atob(b64), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }
  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    var cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
    w.write(bytes); w.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }
  function pdfHexString(s) {   // text string as UTF-16BE hex
    var h = 'FEFF'; for (var i = 0; i < s.length; i++) h += hex4(s.charCodeAt(i)); return '<' + h + '>';
  }
  function rgbOf(str) {        // "rgb(1, 2, 3)" / "rgba(1, 2, 3, .5)" -> { r, g, b, a } (0-1)
    var m = /rgba?\(([^)]+)\)/.exec(str || ''); if (!m) return null;
    var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    return { r: p[0] / 255, g: p[1] / 255, b: p[2] / 255, a: p.length > 3 ? p[3] : 1 };
  }
  function fillOp(c) { return num(c.r) + ' ' + num(c.g) + ' ' + num(c.b) + ' rg\n'; }
  function strokeOp(c) { return num(c.r) + ' ' + num(c.g) + ' ' + num(c.b) + ' RG\n'; }
  function fontKey(cs) {
    if (/GBQ Mono/i.test(cs.fontFamily)) return 'mono';
    return (parseInt(cs.fontWeight, 10) || 400) >= 600 ? 'bold' : 'sans';
  }
  function jpegInfo(b) {       // width, height and number of colour channels from the JPEG header
    var i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      var m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], n: b[i + 9] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }

  // ── where each piece of the page goes: whole blocks only, never cut in half ──
  // Blocks are the elements marked data-b="…" with these words: keep (stay on the same page as the next block),
  // np (start a new page), rep (a table heading to repeat when the table carries on to another page), row (a table row).
  function measureBlocks(doc, oy) {
    return [].slice.call(doc.querySelectorAll('[data-b]')).map(function (el) {
      var r = el.getBoundingClientRect(), f = (el.getAttribute('data-b') || '').split(/\s+/);
      return { el: el, top: r.top - oy, h: r.height, keep: f.indexOf('keep') >= 0, np: f.indexOf('np') >= 0, rep: f.indexOf('rep') >= 0, row: f.indexOf('row') >= 0, at: [] };
    });
  }
  function paginate(list) {
    var page = 0, cur = 0, prevBottom = 0, rep = null;
    for (var i = 0; i < list.length; i++) {
      var a = list[i], gap = i === 0 ? a.top : Math.max(0, a.top - prevBottom);
      if (a.rep) rep = a;
      var groupH = a.h, k = i;                                   // this block plus the ones that must stay with it
      while (list[k].keep && k + 1 < list.length) { groupH += Math.max(0, list[k + 1].top - (list[k].top + list[k].h)) + list[k + 1].h; k++; }
      var start = cur + gap, fresh = false;
      if (a.np && cur > 0) fresh = true;
      else if (cur > 0 && groupH <= BODY_H && start + groupH > BODY_H + 0.5) fresh = true;
      if (fresh) {
        page++; cur = 0; start = 0;
        if (a.row && rep && rep !== a) { rep.at.push({ page: page, y: 0 }); start = rep.h; }   // heading again at the top of the new page
      }
      a.at.push({ page: page, y: start });
      var span = Math.max(1, Math.ceil(a.h / BODY_H - 0.0001));
      if (span > 1) { page += span - 1; cur = a.h - (span - 1) * BODY_H; a.big = true; }
      else cur = start + a.h;
      prevBottom = a.top + a.h;
    }
    return page + 1;
  }

  // ── reading the page: boxes, text, pictures, links ──
  function Painter(doc, blocks, ox, oy) {
    this.doc = doc; this.win = doc.defaultView; this.ox = ox; this.oy = oy; this.blocks = blocks;
    this.prims = [];          // { b: block, kind, ... } with y measured from the top of its block
    this.used = { sans: {}, bold: {}, mono: {} };
    this.images = [];         // { el, key }
    this.links = [];
  }
  Painter.prototype.cs = function (el) { return this.win.getComputedStyle(el); };
  Painter.prototype.rect = function (b, x, y, w, h, c) {
    if (!c || c.a <= 0 || w <= 0 || h <= 0) return;
    if (c.a < 1) c = { r: 1 - (1 - c.r) * c.a, g: 1 - (1 - c.g) * c.a, b: 1 - (1 - c.b) * c.a, a: 1 };   // over white paper
    this.prims.push({ b: b, kind: 'rect', x: x - this.ox, y: y - this.oy - b.top, w: w, h: h, c: c });
  };
  Painter.prototype.box = function (b, el, cs, r) {
    this.rect(b, r.left, r.top, r.width, r.height, rgbOf(cs.backgroundColor));
    var s = ['Top', 'Right', 'Bottom', 'Left'], w = {}, c = {}, i;
    for (i = 0; i < 4; i++) {
      var st = cs['border' + s[i] + 'Style'];
      w[s[i]] = (st === 'none' || st === 'hidden') ? 0 : parseFloat(cs['border' + s[i] + 'Width']) || 0;
      c[s[i]] = rgbOf(cs['border' + s[i] + 'Color']);
    }
    if (w.Top) this.rect(b, r.left, r.top, r.width, w.Top, c.Top);
    if (w.Bottom) this.rect(b, r.left, r.bottom - w.Bottom, r.width, w.Bottom, c.Bottom);
    if (w.Left) this.rect(b, r.left, r.top + w.Top, w.Left, r.height - w.Top - w.Bottom, c.Left);
    if (w.Right) this.rect(b, r.right - w.Right, r.top + w.Top, w.Right, r.height - w.Top - w.Bottom, c.Right);
    return w;
  };
  Painter.prototype.text = function (b, node, cs) {
    var text = node.nodeValue, key = fontKey(cs), font = F[key], size = parseFloat(cs.fontSize);
    var up = cs.textTransform === 'uppercase', range = this.doc.createRange(), chars = [], i, rs;
    for (i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '\n') continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      rs = range.getClientRects();
      if (!rs.length) continue;
      var r = rs[0];
      if (r.width === 0 && /\s/.test(ch)) continue;                          // a space that collapsed away
      chars.push({ ch: up && ch.toUpperCase().length === 1 ? ch.toUpperCase() : ch, left: r.left, right: r.right, top: r.top, h: r.height });
    }
    if (!chars.length) return;
    var col = rgbOf(cs.color) || { r: 0, g: 0, b: 0, a: 1 }, lines = [], cur = null;
    chars.forEach(function (c) {
      if (!cur || Math.abs(c.top - cur.top) > 1.5 || c.left < cur.last.right - 2) { cur = { top: c.top, h: c.h, list: [] }; lines.push(cur); }
      cur.list.push(c); cur.last = c;
    });
    var under = /underline/.test(cs.textDecorationLine || '') ? (cs.textDecorationStyle || 'solid') : '';
    var self = this;
    lines.forEach(function (ln) {
      var list = ln.list;
      // trailing spaces are not drawn; the first glyph sits where the browser put it
      while (list.length && /\s/.test(list[list.length - 1].ch)) list.pop();
      while (list.length && /\s/.test(list[0].ch)) list.shift();
      if (!list.length) return;
      var asc = Math.round(font.asc * size / font.upm);                     // the browser rounds the ascent to whole pixels
      var base = Math.round(ln.top + asc - self.oy) + self.oy, parts = [], pen = list[0].left, gl = '', k;   // ...and puts the baseline on a whole pixel
      for (k = 0; k < list.length; k++) {
        var cp = list[k].ch.codePointAt(0), e = font.map[cp];
        if (!e) { cp = 63; e = font.map[63]; }
        self.used[key][e[0]] = cp;
        gl += hex4(e[0]);
        pen += e[1] * size / font.upm;
        if (k + 1 < list.length) {
          var delta = list[k + 1].left - pen;                               // gap the browser left after this letter (kerning, spacing, wrapping)
          if (Math.abs(delta) * 1000 / size > 0.05) {
            parts.push('<' + gl + '>'); gl = '';
            var adj = +(-delta / size * 1000).toFixed(3);
            parts.push(String(adj)); pen += -adj * size / 1000;
          }
        }
      }
      parts.push('<' + gl + '>');
      self.prims.push({ b: b, kind: 'text', x: list[0].left - self.ox, y: base - self.oy - b.top, font: key, size: size, c: col, tj: '[' + parts.join(' ') + ']',
        under: under, ux: list[0].left - self.ox, uw: list[list.length - 1].right - list[0].left });
    });
  };
  Painter.prototype.walk = function (el, b) {
    var cs = this.cs(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    var r = el.getBoundingClientRect(), bw = this.box(b, el, cs, r);
    if (el.tagName === 'IMG') {
      this.images.push({ el: el, key: this.images.length });
      this.prims.push({ b: b, kind: 'img', x: r.left + bw.Left - this.ox, y: r.top + bw.Top - this.oy - b.top, w: r.width - bw.Left - bw.Right, h: r.height - bw.Top - bw.Bottom, img: this.images.length - 1 });
      return;
    }
    var href = el.tagName === 'A' && el.getAttribute('href');
    if (href && href.charAt(0) === '#') {
      var rs = el.getClientRects(), n;
      for (n = 0; n < rs.length; n++) this.links.push({ b: b, x: rs[n].left - this.ox, y: rs[n].top - this.oy - b.top, w: rs[n].width, h: rs[n].height, to: href.slice(1) });
    }
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1) this.walk(c, b);
      else if (c.nodeType === 3 && /\S/.test(c.nodeValue)) this.text(b, c, cs);
    }
  };

  // ── turning a picture into a PDF image ──
  async function imageObject(img) {
    var src = img.currentSrc || img.src, m = /^data:image\/jpe?g;base64,(.+)$/i.exec(src);
    if (m) {
      var bytes = b64bytes(m[1]), info = jpegInfo(bytes);
      if (info && (info.n === 3 || info.n === 1)) return { w: info.w, h: info.h, cs: info.n === 1 ? '/DeviceGray' : '/DeviceRGB', filter: '/DCTDecode', data: bytes, alpha: null };
    }
    var w = img.naturalWidth, h = img.naturalHeight, cv = document.createElement('canvas');
    if (!w || !h) throw new Error('a picture in the quotation did not load');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    var px = cx.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3), al = new Uint8Array(w * h), any = false, i;
    for (i = 0; i < w * h; i++) {
      rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2];
      al[i] = px[i * 4 + 3]; if (al[i] !== 255) any = true;
    }
    return { w: w, h: h, cs: '/DeviceRGB', filter: null, data: rgb, alpha: any ? al : null };
  }

  // ── writing the PDF file ──
  function PdfFile() { this.n = 0; this.objs = []; }
  PdfFile.prototype.id = function () { return ++this.n; };
  PdfFile.prototype.put = function (id, body) { this.objs[id] = latin1(id + ' 0 obj\n' + body + '\nendobj\n'); };
  PdfFile.prototype.putStream = async function (id, dict, data, filter) {
    var d = data, f = filter || '';
    if (!filter) { var z = await deflate(data); if (z && z.length < data.length) { d = z; f = '/Filter /FlateDecode '; } }
    else f = '/Filter ' + filter + ' ';
    this.objs[id] = concat([latin1(id + ' 0 obj\n<< ' + dict + ' ' + f + '/Length ' + d.length + ' >>\nstream\n'), d, latin1('\nendstream\nendobj\n')]);
  };
  PdfFile.prototype.finish = function (root, info) {
    var head = latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'), parts = [head], off = [], pos = head.length, i;
    for (i = 1; i <= this.n; i++) { off[i] = pos; parts.push(this.objs[i]); pos += this.objs[i].length; }
    var x = 'xref\n0 ' + (this.n + 1) + '\n0000000000 65535 f \n';
    for (i = 1; i <= this.n; i++) x += ('0000000000' + off[i]).slice(-10) + ' 00000 n \n';
    x += 'trailer\n<< /Size ' + (this.n + 1) + ' /Root ' + root + ' 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + pos + '\n%%EOF\n';
    parts.push(latin1(x));
    return concat(parts);
  };

  async function embedFont(pdf, key, usedGids) {
    var f = F[key], ttf = b64bytes(f.ttf), gids = Object.keys(usedGids).map(Number).sort(function (a, b) { return a - b; });
    var idFile = pdf.id(), idDesc = pdf.id(), idCid = pdf.id(), idType0 = pdf.id(), idTu = pdf.id();
    var name = 'QBPDF' + { sans: 'LiberationSans', bold: 'LiberationSans-Bold', mono: 'DejaVuSansMono-Bold' }[key];
    var widthOf = {}; Object.keys(f.map).forEach(function (cp) { widthOf[f.map[cp][0]] = f.map[cp][1]; });
    await pdf.putStream(idFile, '/Length1 ' + ttf.length, ttf);
    pdf.put(idDesc, '<< /Type /FontDescriptor /FontName /' + name + ' /Flags ' + (f.mono ? 5 : 4) + ' /FontBBox [' + f.bbox.join(' ') + '] /ItalicAngle 0 /Ascent ' + f.asc +
      ' /Descent -' + f.desc + ' /CapHeight ' + f.cap + ' /StemV ' + (key === 'bold' || key === 'mono' ? 140 : 80) + ' /FontFile2 ' + idFile + ' 0 R >>');
    var w = gids.map(function (g) { return g + ' [' + Math.round((widthOf[g] || 0) * 1000 / f.upm) + ']'; }).join(' ');
    pdf.put(idCid, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + name + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + idDesc +
      ' 0 R /DW 1000 /W [' + w + '] /CIDToGIDMap /Identity >>');
    pdf.put(idType0, '<< /Type /Font /Subtype /Type0 /BaseFont /' + name + ' /Encoding /Identity-H /DescendantFonts [' + idCid + ' 0 R] /ToUnicode ' + idTu + ' 0 R >>');
    var cm = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (var i = 0; i < gids.length; i += 100) {
      var chunk = gids.slice(i, i + 100);
      cm += chunk.length + ' beginbfchar\n' + chunk.map(function (g) { return '<' + hex4(g) + '> <' + hex4(usedGids[g]) + '>'; }).join('\n') + '\nendbfchar\n';
    }
    cm += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
    await pdf.putStream(idTu, '', latin1(cm));
    return idType0;
  }

  // doc: the laid-out quotation page (a document in the hidden frame). Returns the PDF as a Uint8Array.
  async function render(doc, opts) {
    opts = opts || {};
    var body = doc.body, br = body.getBoundingClientRect(), ox = br.left, oy = br.top;
    // pass 1 finds how many pages there are and which page the footer lands on, so it can say "Page 2 of 3" truthfully
    var blocks = measureBlocks(doc, oy), total = paginate(blocks);
    [].forEach.call(doc.querySelectorAll('[data-pg]'), function (el) {
      var bl = blocks.filter(function (b) { return b.el.contains(el); })[0];
      el.textContent = 'Page ' + ((bl ? bl.at[0].page : 0) + 1) + ' of ' + total;
    });
    blocks = measureBlocks(doc, oy); total = paginate(blocks);

    var painter = new Painter(doc, blocks, ox, oy);
    blocks.forEach(function (b) { painter.walk(b.el, b); });

    // pictures
    var pdf = new PdfFile(), idCatalog = pdf.id(), idPages = pdf.id(), idInfo = pdf.id(), imgIds = [], j;
    for (j = 0; j < painter.images.length; j++) {
      var im = await imageObject(painter.images[j].el), idI = pdf.id(), extra = '';
      if (im.alpha) { var idA = pdf.id(); await pdf.putStream(idA, '/Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceGray /BitsPerComponent 8', im.alpha); extra = ' /SMask ' + idA + ' 0 R'; }
      await pdf.putStream(idI, '/Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace ' + im.cs + ' /BitsPerComponent 8' + extra, im.data, im.filter);
      imgIds.push(idI);
    }
    // fonts
    var fontIds = {}, keys = ['sans', 'bold', 'mono'];
    for (j = 0; j < keys.length; j++) fontIds[keys[j]] = await embedFont(pdf, keys[j], painter.used[keys[j]]);
    var idRes = pdf.id();
    pdf.put(idRes, '<< /Font << /F1 ' + fontIds.sans + ' 0 R /F2 ' + fontIds.bold + ' 0 R /F3 ' + fontIds.mono + ' 0 R >> /XObject << ' +
      imgIds.map(function (id, i) { return '/I' + i + ' ' + id + ' 0 R'; }).join(' ') + ' >> >>');
    var pageIds = []; for (j = 0; j < total; j++) pageIds.push(pdf.id());

    // content of every page
    var streams = [], annots = [];
    for (j = 0; j < total; j++) { streams.push(''); annots.push([]); }
    var FK = { sans: 'F1', bold: 'F2', mono: 'F3' };
    function place(p) {      // a mark made on a block -> every page that block appears on
      var out = [];
      p.b.at.forEach(function (at) {
        var py = at.y + p.y, pg = at.page;
        if (p.b.big) { var ch = Math.floor(py / BODY_H); pg += ch; py -= ch * BODY_H; }
        out.push({ page: pg, y: py });
      });
      return out;
    }
    painter.prims.forEach(function (p) {
      place(p).forEach(function (t) {
        if (t.page >= total) return;
        var x = (MARG.l + p.x) * PT, s = '';
        if (p.kind === 'rect') {
          s = fillOp(p.c) + num(x) + ' ' + num(PAGE_H - (MARG.t + t.y + p.h) * PT) + ' ' + num(p.w * PT) + ' ' + num(p.h * PT) + ' re f\n';
        } else if (p.kind === 'img') {
          s = 'q ' + num(p.w * PT) + ' 0 0 ' + num(p.h * PT) + ' ' + num(x) + ' ' + num(PAGE_H - (MARG.t + t.y + p.h) * PT) + ' cm /I' + p.img + ' Do Q\n';
        } else {
          var yb = PAGE_H - (MARG.t + t.y) * PT;
          s = fillOp(p.c) + 'BT /' + FK[p.font] + ' ' + num(p.size * PT) + ' Tf ' + num(x) + ' ' + num(yb) + ' Td ' + p.tj + ' TJ ET\n';
          if (p.under) {
            var th = Math.max(0.5, p.size * PT * 0.07), uy = yb - p.size * PT * 0.12, ux = (MARG.l + p.ux) * PT;
            s += 'q ' + strokeOp(p.c) + num(th) + ' w ' + (p.under === 'dotted' ? '1 J [0 ' + num(th * 2) + '] 0 d ' : p.under === 'dashed' ? '[' + num(th * 3) + ' ' + num(th * 2) + '] 0 d ' : '') +
              num(ux) + ' ' + num(uy) + ' m ' + num(ux + p.uw * PT) + ' ' + num(uy) + ' l S Q\n';
          }
        }
        streams[t.page] += s;
      });
    });
    // links: "[Pic 1]" and friends jump to the element they point at
    var linkIds = [];
    painter.links.forEach(function (l) {
      var target = doc.getElementById(l.to), tb = target && blocks.filter(function (b) { return b.el.contains(target); })[0];
      if (!tb) return;
      var tp = tb.at[0], ty = tp.y + (target.getBoundingClientRect().top - oy - tb.top);
      var dy = PAGE_H - (MARG.t + Math.max(0, ty - 14)) * PT;
      place(l).forEach(function (t) {
        if (t.page >= total) return;
        var id = pdf.id(), x1 = (MARG.l + l.x) * PT, y2 = PAGE_H - (MARG.t + t.y) * PT;
        pdf.put(id, '<< /Type /Annot /Subtype /Link /Rect [' + num(x1) + ' ' + num(y2 - l.h * PT) + ' ' + num(x1 + l.w * PT) + ' ' + num(y2) + '] /Border [0 0 0] /F 4 /A << /S /GoTo /D [' +
          pageIds[tp.page] + ' 0 R /XYZ ' + num(0) + ' ' + num(dy) + ' null] >> >>');
        annots[t.page].push(id);
      });
    });
    for (j = 0; j < total; j++) {
      var idC = pdf.id();
      await pdf.putStream(idC, '', latin1(streams[j]));
      pdf.put(pageIds[j], '<< /Type /Page /Parent ' + idPages + ' 0 R /MediaBox [0 0 ' + num(PAGE_W) + ' ' + num(PAGE_H) + '] /Resources ' + idRes + ' 0 R /Contents ' + idC + ' 0 R' +
        (annots[j].length ? ' /Annots [' + annots[j].map(function (a) { return a + ' 0 R'; }).join(' ') + ']' : '') + ' >>');
    }
    pdf.put(idPages, '<< /Type /Pages /Kids [' + pageIds.map(function (p) { return p + ' 0 R'; }).join(' ') + '] /Count ' + total + ' >>');
    pdf.put(idCatalog, '<< /Type /Catalog /Pages ' + idPages + ' 0 R /Lang (en-GB) /PageMode /UseNone >>');
    var d = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    pdf.put(idInfo, '<< /Title ' + pdfHexString(opts.title || 'Quotation') + ' /Author ' + pdfHexString('GB Electrical') + ' /Producer ' + pdfHexString('GB Diary') +
      ' /CreationDate (D:' + d.getUTCFullYear() + z(d.getUTCMonth() + 1) + z(d.getUTCDate()) + z(d.getUTCHours()) + z(d.getUTCMinutes()) + z(d.getUTCSeconds()) + 'Z) >>');
    var bytes = pdf.finish(idCatalog, idInfo);
    bytes.pages = total;
    return bytes;
  }

  global.QBPDF = { clean: clean, render: render, version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
