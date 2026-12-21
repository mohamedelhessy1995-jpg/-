/* exporters.js - offline PDF and XLSX writers. */
/* ======================== pdfgen.js ======================== */
/* Offline PDF writer for the daily report «بواخر / الكميات المشحونة والمفرغة».
   Parses the embedded TTFs, shapes Arabic (joining + Unicode presentation forms),
   lays the page out like the printed workbook (A4 landscape, fit to width).
   No libraries, no network. */
(function (root) {
  'use strict';

  /* ---------------- bytes ---------------- */
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64ToBytes(s) {
    var lut = new Uint8Array(256), i;
    for (i = 0; i < B64.length; i++) lut[B64.charCodeAt(i)] = i;
    var len = s.length;
    while (len > 0 && s[len - 1] === '=') len--;
    var out = new Uint8Array((len * 6) >> 3);
    var p = 0, buf = 0, bits = 0;
    for (i = 0; i < len; i++) {
      buf = (buf << 6) | lut[s.charCodeAt(i)];
      bits += 6;
      if (bits >= 8) { bits -= 8; out[p++] = (buf >> bits) & 0xff; }
    }
    return out;
  }
  function asciiBytes(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }
  function cat(list) {
    var n = 0, i;
    for (i = 0; i < list.length; i++) n += list[i].length;
    var out = new Uint8Array(n), o = 0;
    for (i = 0; i < list.length; i++) { out.set(list[i], o); o += list[i].length; }
    return out;
  }
  function hex4(v) { return ('000' + (v & 0xffff).toString(16)).slice(-4); }
  function n2(v) { return (Math.round(v * 1000) / 1000).toString(); }

  /* ---------------- TTF ---------------- */
  function TTF(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.bytes = bytes; this.dv = dv;
    var numTables = dv.getUint16(4), t = {};
    for (var i = 0; i < numTables; i++) {
      var o = 12 + i * 16;
      var tag = String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
      t[tag] = { offset: dv.getUint32(o + 8), length: dv.getUint32(o + 12) };
    }
    this.t = t;
    var head = t.head.offset;
    this.upem = dv.getUint16(head + 18);
    this.bbox = [dv.getInt16(head + 36), dv.getInt16(head + 38), dv.getInt16(head + 40), dv.getInt16(head + 42)];
    var hhea = t.hhea.offset;
    this.ascent = dv.getInt16(hhea + 4);
    this.descent = dv.getInt16(hhea + 6);
    this.numHMetrics = dv.getUint16(hhea + 34);
    this.numGlyphs = dv.getUint16(t.maxp.offset + 4);
    this._map = null;
    this._w = new Map();
  }
  TTF.prototype._buildCmap = function () {
    var dv = this.dv, cm = this.t.cmap.offset;
    var n = dv.getUint16(cm + 2), best = -1, bestScore = -1;
    for (var i = 0; i < n; i++) {
      var o = cm + 4 + i * 8;
      var pid = dv.getUint16(o), eid = dv.getUint16(o + 2), off = dv.getUint32(o + 4);
      var fmt = dv.getUint16(cm + off);
      var score = 0;
      if (pid === 3 && eid === 10 && fmt === 12) score = 5;
      else if (pid === 3 && eid === 1 && fmt === 4) score = 4;
      else if (pid === 0 && (eid === 3 || eid === 4) && fmt === 12) score = 3;
      else if (pid === 0 && fmt === 4) score = 2;
      if (score > bestScore) { bestScore = score; best = cm + off; }
    }
    if (best < 0) throw new Error('no usable cmap');
    var map = new Map();
    if (dv.getUint16(best) === 4) {
      var segX2 = dv.getUint16(best + 6), seg = segX2 / 2;
      var endO = best + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2;
      for (var s = 0; s < seg; s++) {
        var e = dv.getUint16(endO + s * 2), st = dv.getUint16(startO + s * 2);
        var de = dv.getInt16(deltaO + s * 2), ro = dv.getUint16(rangeO + s * 2);
        if (st === 0xffff) continue;
        for (var c = st; c <= e && c !== 0xffff; c++) {
          var g;
          if (ro === 0) g = (c + de) & 0xffff;
          else {
            var addr = rangeO + s * 2 + ro + (c - st) * 2;
            if (addr + 1 >= this.bytes.length) continue;
            g = dv.getUint16(addr);
            if (g !== 0) g = (g + de) & 0xffff;
          }
          if (g) map.set(c, g);
        }
      }
    } else if (dv.getUint16(best) === 12) {
      var ng = dv.getUint32(best + 12);
      for (var k = 0; k < ng; k++) {
        var go = best + 16 + k * 12;
        var sc = dv.getUint32(go), ec = dv.getUint32(go + 4), sg = dv.getUint32(go + 8);
        for (var c2 = sc; c2 <= ec; c2++) map.set(c2, sg + (c2 - sc));
      }
    }
    this._map = map;
  };
  TTF.prototype.gid = function (cp) {
    if (!this._map) this._buildCmap();
    var g = this._map.get(cp);
    return g === undefined ? 0 : g;
  };
  TTF.prototype.adv = function (gid) {
    if (this._w.has(gid)) return this._w.get(gid);
    var idx = Math.min(gid, this.numHMetrics - 1);
    var v = this.dv.getUint16(this.t.hmtx.offset + idx * 4);
    this._w.set(gid, v);
    return v;
  };

  /* ---------------- fonts ---------------- */
  var FACE_CACHE = {};
  function face(key) {
    if (FACE_CACHE[key]) return FACE_CACHE[key];
    var data = root.REPORT_FONTS[key];
    if (!data) throw new Error('font missing: ' + key);
    var f = new TTF(b64ToBytes(data));
    f.key = key;
    f.pdfName = 'F' + Object.keys(FACE_CACHE).length;
    FACE_CACHE[key] = f;
    return f;
  }

  /* ---------------- arabic shaping ---------------- */
  var AR = root.ARABIC_FORMS || {};
  var LIG = root.LAM_ALEF || {};
  function isMark(cp) {
    return (cp >= 0x064B && cp <= 0x065F) || cp === 0x0670 || (cp >= 0x06D6 && cp <= 0x06ED) ||
      cp === 0x0610 || (cp >= 0x0612 && cp <= 0x0617);
  }
  function prevJoins(cps, i) {
    while (i >= 0 && isMark(cps[i])) i--;
    if (i < 0) return false;
    var f = AR[cps[i]];
    return !!f && f[0] === 'D';
  }
  function nextJoins(cps, i) {
    while (i < cps.length && isMark(cps[i])) i++;
    if (i >= cps.length) return false;
    var f = AR[cps[i]];
    return !!f && (f[0] === 'D' || f[0] === 'R');
  }
  function shapeArabic(cps, f) {
    var out = [], i;
    for (i = 0; i < cps.length; i++) {
      var cp = cps[i];
      if (cp >= 0x0660 && cp <= 0x0669) cp = cp - 0x0660 + 48;
      else if (cp >= 0x06F0 && cp <= 0x06F9) cp = cp - 0x06F0 + 48;
      var fm = AR[cp];
      if (!fm) { out.push(f.gid(cp)); continue; }
      if (cp === 0x0644 && i + 1 < cps.length && LIG[cps[i + 1]]) {
        var lig = LIG[cps[i + 1]];
        var pre = prevJoins(cps, i - 1);
        var code = pre ? lig[1] : lig[0];
        out.push(f.gid(code ? parseInt(code, 16) : 0x0644));
        i++;
        continue;
      }
      var pj = prevJoins(cps, i - 1), nj = nextJoins(cps, i + 1), form;
      if (pj && nj) form = fm[4] || fm[2] || fm[1];
      else if (pj) form = fm[2] || fm[1];
      else if (nj) form = fm[3] || fm[1];
      else form = fm[1];
      out.push(f.gid(form ? parseInt(form, 16) : cp));
    }
    return out;
  }

  /* ---------------- bidi ---------------- */
  function isArabicCp(cp) {
    return (cp >= 0x0600 && cp <= 0x06FF) || (cp >= 0x0750 && cp <= 0x077F) ||
      (cp >= 0xFB50 && cp <= 0xFDFF) || (cp >= 0xFE70 && cp <= 0xFEFF);
  }
  function charClass(ch) {
    var cp = ch.codePointAt(0);
    if (cp >= 0x0660 && cp <= 0x0669) return 'L';
    if (cp >= 0x06F0 && cp <= 0x06F9) return 'L';
    if (isArabicCp(cp)) return 'R';
    if (/[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF]/.test(ch)) return 'L';
    return 'N';
  }
  function bidiRuns(text) {
    var chars = Array.prototype.slice.call(text);
    var cls = chars.map(charClass), i;
    for (i = 0; i < cls.length; i++) {
      if (cls[i] === 'N') {
        var j = i; while (j < cls.length && cls[j] === 'N') j++;
        var prev = i > 0 ? cls[i - 1] : 'R';
        var next = j < cls.length ? cls[j] : 'R';
        var d = (prev === 'L' && next === 'L') ? 'L' : 'R';
        for (var k = i; k < j; k++) cls[k] = d;
        i = j;
      }
    }
    var runs = [], cur = null;
    for (i = 0; i < chars.length; i++) {
      if (!cur || cur.dir !== cls[i]) { cur = { dir: cls[i], cps: [] }; runs.push(cur); }
      cur.cps.push(chars[i].codePointAt(0));
    }
    return runs;
  }

  /* ---------------- text shaping / measuring ---------------- */
  function shapeLine(text, faces) {
    var runs = bidiRuns(text), out = [], total = 0;

    function emit(face, dir, gids) {
      var glyphs = [], w = 0;
      for (var k = 0; k < gids.length; k++) {
        var a = face.adv(gids[k]);
        glyphs.push({ g: gids[k], a: a });
        w += a;
      }
      if (!glyphs.length) return;
      var wEm = w / face.upem;
      out.push({ face: face, dir: dir, glyphs: glyphs, w: wEm });
      total += wEm;
    }

    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      if (r.dir === 'L') {
        var gs = [];
        for (var q = 0; q < r.cps.length; q++) {
          var g = faces.lat.gid(r.cps[q]);
          gs.push(g || faces.ar.gid(r.cps[q]));
        }
        emit(faces.lat, 'L', gs);
        continue;
      }
      // RTL run: split off characters the Arabic face cannot draw (ascii punctuation, etc.)
      var segs = [], cur = null;
      for (var q2 = 0; q2 < r.cps.length; q2++) {
        var cp = r.cps[q2];
        var arabic = AR[cp] !== undefined || isMark(cp) || faces.ar.gid(cp) !== 0;
        if (!cur || cur.ar !== arabic) { cur = { ar: arabic, cps: [] }; segs.push(cur); }
        cur.cps.push(cp);
      }
      for (var si = 0; si < segs.length; si++) {
        var sg = segs[si];
        if (sg.ar) emit(faces.ar, 'R', shapeArabic(sg.cps, faces.ar));
        else {
          var lg = [];
          for (var q3 = 0; q3 < sg.cps.length; q3++) {
            var c3 = sg.cps[q3];
            lg.push(faces.lat.gid(c3) || faces.ar.gid(c3));
          }
          emit(faces.lat, 'L', lg);
        }
      }
    }
    return { runs: out, w: total };         // w is in em
  }
  function lineWidth(text, faces, fs) {
    return shapeLine(text, faces).w * fs;
  }
  function wrapText(text, faces, fs, maxW, noBreak) {
    var paras = String(text).split('\n'), lines = [];
    for (var p = 0; p < paras.length; p++) {
      var para = paras[p];
      if (para === '') { lines.push(''); continue; }
      var words = para.split(' '), cur = '';
      for (var i = 0; i < words.length; i++) {
        var word = words[i];
        var cand = cur ? cur + ' ' + word : word;
        if (lineWidth(cand, faces, fs) <= maxW || (!cur && lineWidth(word, faces, fs) <= maxW)) {
          cur = cand;
          continue;
        }
        if (cur) { lines.push(cur); cur = ''; }
        if (lineWidth(word, faces, fs) > maxW && !noBreak) {
          var chunk = '';
          for (var c = 0; c < word.length; c++) {
            var t = chunk + word[c];
            if (chunk === '' || lineWidth(t, faces, fs) <= maxW) chunk = t;
            else { lines.push(chunk); chunk = word[c]; }
          }
          cur = chunk;
        } else cur = word;
      }
      if (cur) lines.push(cur);
    }
    return lines.length ? lines : [''];
  }

  /* ---------------- pdf document ---------------- */
  function Doc(w, h) { this.w = w; this.h = h; this.ops = []; this.used = []; }
  Doc.prototype.use = function (f) { if (this.used.indexOf(f) < 0) this.used.push(f); };

  function buildContent(doc) {
    var out = [];
    for (var i = 0; i < doc.ops.length; i++) {
      var op = doc.ops[i];
      if (op.t === 'line') {
        out.push('q ' + n2(op.w) + ' w 0 G ' + n2(op.x1) + ' ' + n2(op.y1) + ' m ' + n2(op.x2) + ' ' + n2(op.y2) + ' l S Q');
      } else if (op.t === 'rect') {
        out.push('q ' + op.c + ' rg ' + n2(op.x) + ' ' + n2(op.y) + ' ' + n2(op.w) + ' ' + n2(op.h) + ' re f Q');
      } else if (op.t === 'text') {
        var tm;
        if (op.rot) {
          var a = Math.cos(op.rot), b = Math.sin(op.rot);
          tm = n2(a) + ' ' + n2(b) + ' ' + n2(-b) + ' ' + n2(a) + ' ' + n2(op.x) + ' ' + n2(op.y);
        } else tm = '1 0 0 1 ' + n2(op.x) + ' ' + n2(op.y);
        var body = 'BT /' + op.face.pdfName + ' ' + n2(op.size) + ' Tf ' + op.c + ' rg ' + tm + ' Tm <' + op.hex + '> Tj ET';
        if (op.clip) body = 'q ' + n2(op.clip.x) + ' ' + n2(op.clip.y) + ' ' + n2(op.clip.w) + ' ' + n2(op.clip.h) + ' re W n ' + body + ' Q';
        out.push(body);
      }
    }
    return out.join('\n');
  }

  function assemble(doc, content) {
    var objs = [];
    function add(o) { objs.push(o); return objs.length; }
    var fontBase = 5;
    var fontObjs = doc.used.map(function (f, i) {
      return { type0: fontBase + i * 4, cid: fontBase + i * 4 + 1, desc: fontBase + i * 4 + 2, file: fontBase + i * 4 + 3 };
    });
    var fontRes = doc.used.map(function (f, i) { return '/' + f.pdfName + ' ' + fontObjs[i].type0 + ' 0 R'; }).join(' ');
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n2(doc.w) + ' ' + n2(doc.h) + '] /Resources << /Font << ' + fontRes + ' >> >> /Contents 4 0 R >>');
    add('<< /Length ' + asciiBytes(content).length + ' >>\nstream\n' + content + '\nendstream');
    doc.used.forEach(function (f, i) {
      var o = fontObjs[i], upem = f.upem;
      add('<< /Type /Font /Subtype /Type0 /BaseFont /' + f.pdfName + ' /Encoding /Identity-H /DescendantFonts [' + o.cid + ' 0 R] >>');
      var widths = [];
      f._w.forEach(function (adv, gid) { widths.push(gid + ' [' + n2(adv * 1000 / upem) + ']'); });
      add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + f.pdfName +
        ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
        ' /FontDescriptor ' + o.desc + ' 0 R /DW 1000 /W [' + widths.join(' ') + '] /CIDToGIDMap /Identity >>');
      add('<< /Type /FontDescriptor /FontName /' + f.pdfName + ' /Flags 4 /FontBBox [' +
        f.bbox.map(function (v) { return n2(v * 1000 / upem); }).join(' ') +
        '] /ItalicAngle 0 /Ascent ' + n2(f.ascent * 1000 / upem) + ' /Descent ' + n2(f.descent * 1000 / upem) +
        ' /CapHeight 700 /StemV 80 /FontFile2 ' + o.file + ' 0 R >>');
      add({ head: '<< /Length ' + f.bytes.length + ' /Length1 ' + f.bytes.length + ' >>\nstream\n', bin: f.bytes });
    });
    var chunks = [], offsets = [], pos = 0;
    function push(u8) { chunks.push(u8); pos += u8.length; }
    push(asciiBytes('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'));
    for (var i = 0; i < objs.length; i++) {
      offsets.push(pos);
      var head = (i + 1) + ' 0 obj\n';
      var o = objs[i];
      if (typeof o === 'string') push(asciiBytes(head + o + '\nendobj\n'));
      else {
        push(asciiBytes(head + o.head));
        push(o.bin);
        push(asciiBytes('\nendstream\nendobj\n'));
      }
    }
    var xrefPos = pos;
    var xref = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (var k = 0; k < offsets.length; k++) xref += ('0000000000' + offsets[k]).slice(-10) + ' 00000 n \n';
    push(asciiBytes(xref + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n'));
    return cat(chunks);
  }

  /* ---------------- model helpers (shared) ---------------- */
  var RM = root.ReportModel;
  var num = RM.num, valueOf = RM.valueOf, totals = RM.totals, fmtNum = RM.fmtNum;

  function rgb(c) {
    var v = String(c || '#000000').replace('#', '');
    if (v.length === 8) v = v.slice(2);
    return n2(parseInt(v.slice(0, 2), 16) / 255) + ' ' + n2(parseInt(v.slice(2, 4), 16) / 255) + ' ' + n2(parseInt(v.slice(4, 6), 16) / 255);
  }

  /* ---------------- page builder ---------------- */
  function buildReportPdf(model) {
    var T = root.RT;
    var arR = face('arRegular'), arB = face('arBold'), latR = face('latRegular'), latB = face('latBold');
    var FB = { ar: arB, lat: latB };
    var doc = new Doc(842, 595);              // A4 landscape
    var M = 12;
    var cols = T.COLS, i;

    /* ---- horizontal geometry: column A sits at the right edge ---- */
    var totalW = 0;
    for (i = 0; i < cols.length; i++) totalW += T.colPt(cols[i].w);
    var s = (doc.w - 2 * M) / totalW;
    var geo = {}, x = doc.w - M;
    for (i = 0; i < cols.length; i++) {
      var w = T.colPt(cols[i].w) * s;
      geo[cols[i].k] = { x: x - w, w: w };
      x -= w;
    }
    var tableLeft = x, tableRight = doc.w - M;

    /* ---- rows: only rows with content are printed ---- */
    var rows = RM.filledRows(model);
    var N = rows.length;
    var tot1 = 8 + N, tot2 = tot1 + 1;

    var rowHeight = RM.dataRowHeight(model);
    var tops = {}, H = {}, y = doc.h - M;
    for (var r = 1; r <= tot2; r++) {
      tops[r] = y;
      var h;
      if (r <= 3) h = Math.max(T.H[r] * s, 48 * s * 2.4);
      else if (r <= 7) h = T.H[r] * s;
      else if (r < tot1) h = rowHeight * s; else h = (r === tot1 ? T.H.tot1 : T.H.tot2) * s;
      H[r] = h;
      y -= h;
    }
    var tableBottom = y;

    var ops = doc.ops;
    function topY(r) { return tops[r]; }
    function botY(r) { return tops[r] - H[r]; }
    function rectRows(k, r1, r2, color) {
      var g = geo[k];
      ops.push({ t: 'rect', x: g.x, y: botY(r2), w: g.w, h: topY(r1) - botY(r2), c: rgb(color) });
    }
    function rectSpan(x0, w0, r1, r2, color) {
      ops.push({ t: 'rect', x: x0, y: botY(r2), w: w0, h: topY(r1) - botY(r2), c: rgb(color) });
    }
    function span(fromK, toK) {
      var a = geo[fromK], b = geo[toK];
      var left = Math.min(a.x, b.x), right = Math.max(a.x + a.w, b.x + b.w);
      return { x: left, w: right - left };
    }
    function boxOf(k, r1, r2) {
      var g = geo[k];
      return { x: g.x, w: g.w, top: topY(r1), h: topY(r1) - botY(r2) };
    }

    function putText(txt, box, fsWb, color, align, rotDeg, opts) {
      if (txt === null || txt === undefined || txt === '') return;
      opts = opts || {};
      var size = fsWb * s;
      var maxW = box.w - 3;
      if (opts.shrink) {
        var words = String(txt).split(/\s+/), widest = 0;
        for (var wi = 0; wi < words.length; wi++) {
          var ww = lineWidth(words[wi], FB, size);
          if (ww > widest) widest = ww;
        }
        if (widest > maxW && widest > 0) size = size * maxW / widest;
      }
      var lines = wrapText(String(txt), FB, size, maxW, opts.noBreak);
      var rot = rotDeg ? rotDeg * Math.PI / 180 : 0;
      if (rot) lines = [lines.join(' ')];
      var lh = size * 1.3, blockH = lines.length * lh;
      var blockTop = box.top - (box.h - blockH) / 2;
      for (var li = 0; li < lines.length; li++) {
        var shaped = shapeLine(lines[li], FB);
        var wpx = shaped.w * size;
        var xr;
        if (align === 'center') xr = box.x + (box.w + wpx) / 2;
        else if (align === 'left') xr = box.x + 1.5 + wpx;
        else xr = box.x + box.w - 1.5;
        var baseline = blockTop - (li + 0.5) * lh - 0.34 * size;
        if (rot) {
          var ca = Math.cos(rot);
          var hexAll = '', faceAll = null;
          for (var ri2 = 0; ri2 < shaped.runs.length; ri2++) {
            var rr2 = shaped.runs[ri2];
            faceAll = rr2.face;
            for (var gj = 0; gj < rr2.glyphs.length; gj++) hexAll += hex4(rr2.glyphs[gj].g);
          }
          if (!hexAll) continue;
          doc.use(faceAll);
          ops.push({
            t: 'text', face: faceAll, size: size, hex: hexAll, c: rgb(color), rot: rot,
            x: box.x + (box.w - wpx * ca) / 2,
            y: box.top - size * 0.28,
            clip: { x: box.x, y: box.top - box.h, w: box.w, h: box.h }
          });
          continue;
        }
        var cx = xr;
        for (var ri = 0; ri < shaped.runs.length; ri++) {
          var run = shaped.runs[ri];
          var glyphs = run.dir === 'R' ? run.glyphs.slice().reverse() : run.glyphs;
          var hexs = '', adv = 0;
          for (var gi = 0; gi < glyphs.length; gi++) { hexs += hex4(glyphs[gi].g); adv += glyphs[gi].a; }
          if (!hexs) continue;
          var rw = adv * size / run.face.upem;
          doc.use(run.face);
          ops.push({ t: 'text', face: run.face, size: size, hex: hexs, c: rgb(color), x: cx - rw, y: baseline });
          cx -= rw;
        }
      }
    }

    var BLUE = '#9DC3E5';

    function putHead(txt, box, fs, color, align, rot) {
      putText(txt, box, fs, color, align, rot, { shrink: true, noBreak: true });
    }

    /* ---- rows 1-3: company block ---- */
    var headBox = span('idx', 'cargo');
    putHead(T.HEADER.company, { x: headBox.x, w: headBox.w, top: topY(1), h: H[1] }, 48, '#000080', 'center');
    putHead(T.HEADER.sector, { x: headBox.x, w: headBox.w, top: topY(2), h: H[2] }, 48, '#000080', 'center');
    putHead(T.HEADER.dept, { x: headBox.x, w: headBox.w, top: topY(3), h: H[3] }, 48, '#000080', 'center');

    /* ---- row 4: title | التاريخ | date ---- */
    var titleSpan = span('idx', 'qty');
    rectSpan(titleSpan.x, titleSpan.w, 4, 4, BLUE);
    putHead(T.HEADER.title, { x: titleSpan.x, w: titleSpan.w, top: topY(4), h: H[4] }, 72, '#003366', 'center');
    rectRows('nRemain', 4, 4, BLUE);
    var dateX = geo.store.x, dateW = (geo.nRemain.x + geo.nRemain.w) - geo.store.x;
    rectSpan(dateX, dateW, 4, 4, BLUE);
    putHead(T.HEADER.dateLabel, boxOf('nRemain', 4, 4), 72, '#003366', 'center');
    putHead(model.date || '', { x: dateX, w: dateW, top: topY(4), h: H[4] }, 72, '#003366', 'center');

    /* ---- rows 5-7: column headers ---- */
    [['idx', T.HEADER.h_m, 72, '#000000', 0], ['dock', T.HEADER.h_dock, 72, '#E36B09', -75], ['ship', T.HEADER.h_ship, 72, '#000000', 0],
     ['company', T.HEADER.h_company, 72, '#000000', 0], ['cargo', T.HEADER.h_cargo, 72, '#000000', 0], ['qty', T.HEADER.h_qty, 72, '#000000', 0]
    ].forEach(function (h) {
      rectRows(h[0], 5, 7, h[0] === 'dock' ? '#D6E3BC' : BLUE);
      putHead(h[1], boxOf(h[0], 5, 7), h[2], h[3], 'center', h[4]);
    });
    var eq = span('merqab', 'soyour');
    rectSpan(eq.x, eq.w, 5, 5, BLUE);
    putHead(T.HEADER.h_eq, { x: eq.x, w: eq.w, top: topY(5), h: H[5] }, 28, '#000000', 'center');
    [['merqab', T.HEADER.h_eq1, 36], ['handler', T.HEADER.h_eq2, 36], ['barri', T.HEADER.h_eq3, 36], ['khortoum', T.HEADER.h_eq4, 26], ['soyour', T.HEADER.h_eq5, 36]].forEach(function (h) {
      rectRows(h[0], 6, 7, BLUE);
      putHead(h[1], boxOf(h[0], 6, 7), h[2], '#000000', 'center');
    });
    var daySpan = span('dWardeya', 'dNotes');
    rectSpan(daySpan.x, daySpan.w, 5, 5, BLUE);
    putHead(T.HEADER.h_day, { x: daySpan.x, w: daySpan.w, top: topY(5), h: H[5] }, 72, '#000000', 'center');
    var nightSpan = span('nWardeya', 'nNotes');
    rectSpan(nightSpan.x, nightSpan.w, 5, 5, BLUE);
    [['dWardeya', T.HEADER.h_wardeya, '#0C0C0C'], ['dTotal', T.HEADER.h_total, '#0C0C0C'], ['dRemain', T.HEADER.h_remain, '#0C0C0C'], ['dNotes', T.HEADER.h_notes, '#000000'],
     ['nWardeya', T.HEADER.h_wardeya, '#FF0000'], ['nTotal', T.HEADER.h_total, '#FF0000'], ['nRemain', T.HEADER.h_remain, '#FF0000'], ['nNotes', T.HEADER.h_notes, '#FF0000']
    ].forEach(function (h) {
      rectRows(h[0], 6, 7, BLUE);
      putHead(h[1], boxOf(h[0], 6, 7), 72, h[2], 'center');
    });
    rectRows('store', 5, 7, BLUE);
    putHead(T.HEADER.h_store, boxOf('store', 5, 7), 48, '#FF0000', 'center');

    /* ---- data rows ---- */
    for (var di = 0; di < N; di++) {
      var rr = 8 + di, row = rows[di];
      for (var ci2 = 0; ci2 < cols.length; ci2++) {
        var cc = cols[ci2];
        rectRows(cc.k, rr, rr, cc.k === 'dock' ? '#C2D69B' : '#FFFFFF');
        var v = valueOf(model, row, cc.k, di + 1);
        if (v === '' || v === null || v === undefined) continue;
        var color = (cc.shift === 'night') ? '#FF0000' : '#000000';
        var txt = (typeof v === 'number' && cc.fmt) ? fmtNum(v, cc.fmt) : String(v);
        putText(txt, boxOf(cc.k, rr, rr), cc.fs, color, 'center');
      }
    }

    /* ---- totals ---- */
    var sums = totals(model);
    var labSpan = span('idx', 'cargo');
    rectSpan(labSpan.x, labSpan.w, tot1, tot2, BLUE);
    rectRows('qty', tot1, tot2, BLUE);
    putText(sums.hasQty ? fmtNum(sums.qty, '0') : '', boxOf('qty', tot1, tot2), 72, '#171616', 'center');
    var totLab = span('merqab', 'soyour');
    rectSpan(totLab.x, totLab.w, tot1, tot1, BLUE);
    putHead(T.HEADER.totalDischarge, { x: totLab.x, w: totLab.w, top: topY(tot1), h: H[tot1] }, 48, '#003366', 'center');
    rectSpan(totLab.x, totLab.w, tot2, tot2, BLUE);
    putHead(T.HEADER.totalLoad, { x: totLab.x, w: totLab.w, top: topY(tot2), h: H[tot2] }, 48, '#003366', 'center');
    var stSpan = span('nNotes', 'store');
    rectSpan(stSpan.x, stSpan.w, tot1, tot2, BLUE);
    ['dWardeya', 'dTotal', 'dRemain', 'nWardeya', 'nTotal', 'nRemain'].forEach(function (k2) {
      rectRows(k2, tot1, tot1, '#FFFFFF');
      rectRows(k2, tot2, tot2, '#FFFFFF');
      putText(sums.hasDischarge[k2] ? fmtNum(sums.discharge[k2], '0') : '', boxOf(k2, tot1, tot1), 72, '#7030A0', 'center');
      putText(sums.hasLoad[k2] ? fmtNum(sums.load[k2], '0') : '', boxOf(k2, tot2, tot2), 72, '#7030A0', 'center');
    });

    /* ---- grid ---- */
    var MED = 0.7, THICK = 1.4;
    function vline(xx, y1, y2, ww) { ops.push({ t: 'line', x1: xx, y1: y1, x2: xx, y2: y2, w: ww }); }
    function hline(yy, x1, x2, ww) { ops.push({ t: 'line', x1: x1, y1: yy, x2: x2, y2: yy, w: ww }); }

    function isGroupBoundary(ci3) {           // boundary between column ci3 and ci3+1
      return !((ci3 >= 6 && ci3 <= 9) || (ci3 >= 11 && ci3 <= 13) || (ci3 >= 15 && ci3 <= 17));
    }
    var allEdges = [tableLeft, tableRight];
    for (i = 0; i < cols.length; i++) allEdges.push(geo[cols[i].k].x);
    allEdges = allEdges.filter(function (v, idx, arr) { return arr.indexOf(v) === idx; }).sort(function (a, b) { return a - b; });
    var groupEdges = [tableLeft, tableRight];
    for (i = 0; i < cols.length; i++) if (isGroupBoundary(i)) groupEdges.push(geo[cols[i].k].x);
    groupEdges = groupEdges.filter(function (v, idx, arr) { return arr.indexOf(v) === idx; });

    // row 4 band: title | التاريخ | date
    [tableLeft, geo.nRemain.x, geo.qty.x, tableRight].forEach(function (ex, idx, arr) {
      vline(ex, topY(4), topY(5), (idx === 0 || idx === arr.length - 1) ? THICK : MED);
    });
    // row 5 band: group boundaries only
    groupEdges.forEach(function (ex) {
      vline(ex, topY(5), topY(6), (ex === tableLeft || ex === tableRight) ? THICK : MED);
    });
    // rows 6..tot2: every column boundary
    allEdges.forEach(function (ex) {
      var edge = (ex === tableLeft || ex === tableRight);
      vline(ex, topY(6), tableBottom, edge ? THICK : MED);
    });
    hline(topY(4), tableLeft, tableRight, THICK);
    hline(topY(5), tableLeft, tableRight, MED);
    hline(topY(6), nightSpan.x, eq.x + eq.w, MED);
    for (var r3 = 8; r3 < tot2; r3++) hline(topY(r3), tableLeft, tableRight, MED);
    hline(tableBottom, tableLeft, tableRight, THICK);
    // totals: divider between the two rows only across G..R
    hline(topY(tot2), Math.min(totLab.x, geo.nRemain.x), Math.max(totLab.x + totLab.w, geo.nRemain.x + geo.nRemain.w), MED);
    // sender name under the table, same place and look as the stamp on his scan
    var senderName = (model.sender || '').trim();
    if (senderName) {
      var sw = 230, sh = 24, sx = tableRight - sw, sy = tableBottom - 34;
      ops.push({ t: 'rect', x: sx, y: sy, w: sw, h: sh, c: rgb('#2E75B6') });
      putHead(senderName, { x: sx, w: sw, top: sy + sh, h: sh }, 72, '#FFFFFF', 'center');
    }

    // thick rule right of the company block (rows 1-3)
    ops.push({ t: 'line', x1: tableRight, y1: doc.h - M, x2: tableRight, y2: topY(4), w: THICK });

    root.__PDF_OPS = doc.ops;
    return assemble(doc, buildContent(doc));
  }

  root.ReportPdf = { build: buildReportPdf, valueOf: valueOf, totals: totals, fmtNum: fmtNum, num: num,
    _t: { lineWidth: lineWidth, shapeLine: shapeLine, wrapText: wrapText, face: face } };
})(typeof window !== 'undefined' ? window : globalThis);

/* ======================== xlsxgen.js ======================== */
/* Offline .xlsx writer for the daily report.
   Writes the workbook structure his file uses: same columns, widths, row heights,
   merges, fonts, fills, number formats, formulas, RTL view, A4 landscape fit-to-page.
   No libraries, no network. */
(function (root) {
  'use strict';

  /* ---------------- utf8 + crc32 + zip ---------------- */
  function utf8(str) {
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0xd800 || c >= 0xe000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else { i++; c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff)); out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return new Uint8Array(out);
  }
  var CRC_TABLE = (function () {
    var t = new Int32Array(256), c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();
  function crc32(u8) {
    var c = -1;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  function zip(files) {
    var parts = [], central = [], offset = 0, i;
    files.forEach(function (f) {
      var name = utf8(f.name), data = f.data, crc = crc32(data);
      var lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);
      var ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    var all = parts.concat(central, [eocd]);
    var total = all.reduce(function (a, b) { return a + b.length; }, 0);
    var out = new Uint8Array(total), o = 0;
    for (i = 0; i < all.length; i++) { out.set(all[i], o); o += all[i].length; }
    return out;
  }

  /* ---------------- xml helpers ---------------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  }
  function colName(i) {
    var s = '';
    i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function dateSerial(iso) {
    var p = String(iso).split('-');
    if (p.length !== 3) return null;
    var d = Date.UTC(+p[0], +p[1] - 1, +p[2]);
    return Math.round((d - Date.UTC(1899, 11, 30)) / 86400000);
  }

  /* ---------------- style book ---------------- */
  function StyleBook() {
    this.fonts = [{ key: 'default', name: 'Arial', sz: 11, bold: false, color: '000000' }];
    this.fills = [{ k: 'none' }, { k: 'gray125' }];
    this.borders = [{ code: 'nnnn' }]; this.xfs = [{ key: '{}', o: {} }]; this.custom = {};
  }
  StyleBook.prototype.font = function (name, sz, bold, color) {
    var key = [name, sz, bold ? 1 : 0, color || ''].join('|');
    for (var i = 0; i < this.fonts.length; i++) if (this.fonts[i].key === key) return i;
    this.fonts.push({ key: key, name: name, sz: sz, bold: !!bold, color: color });
    return this.fonts.length - 1;
  };
  StyleBook.prototype.fill = function (color) {
    if (!color) return 0;
    for (var i = 2; i < this.fills.length; i++) if (this.fills[i].k === color) return i;
    this.fills.push({ k: color });
    return this.fills.length - 1;
  };
  StyleBook.prototype.border = function (code) {          // code: 4 chars L R T B  n|t|m|h
    if (!code || code === 'nnnn') return 0;
    for (var i = 1; i < this.borders.length; i++) if (this.borders[i].code === code) return i;
    this.borders.push({ code: code });
    return this.borders.length - 1;
  };
  StyleBook.prototype.numFmt = function (fmt) {
    if (!fmt || fmt === 'General') return 0;
    var builtin = { '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '@': 49 };
    if (builtin[fmt] !== undefined) return builtin[fmt];
    if (this.custom[fmt] !== undefined) return this.custom[fmt];
    var id = 164 + Object.keys(this.custom).length;
    this.custom[fmt] = id;
    return id;
  };
  StyleBook.prototype.xf = function (o) {
    o = o || {};
    var key = JSON.stringify(o);
    for (var i = 0; i < this.xfs.length; i++) if (this.xfs[i].key === key) return i;
    this.xfs.push({ key: key, o: o });
    return this.xfs.length - 1;
  };

  function styleXml(sb) {
    var out = [];
    out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    out.push('<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
    var nf = Object.keys(sb.custom);
    if (nf.length) {
      out.push('<numFmts count="' + nf.length + '">');
      nf.forEach(function (f) { out.push('<numFmt numFmtId="' + sb.custom[f] + '" formatCode="' + esc(f) + '"/>'); });
      out.push('</numFmts>');
    }
    out.push('<fonts count="' + sb.fonts.length + '">');
    sb.fonts.forEach(function (f) {
      out.push('<font>' + (f.bold ? '<b/>' : '') + '<sz val="' + f.sz + '"/><color rgb="FF' + (f.color || '000000') + '"/>' +
        '<name val="' + esc(f.name) + '"/><family val="2"/><scheme val="minor"/></font>');
    });
    out.push('</fonts>');
    out.push('<fills count="' + sb.fills.length + '">');
    sb.fills.forEach(function (f) {
      if (f.k === 'none') out.push('<fill><patternFill patternType="none"/></fill>');
      else if (f.k === 'gray125') out.push('<fill><patternFill patternType="gray125"/></fill>');
      else out.push('<fill><patternFill patternType="solid"><fgColor rgb="FF' + f.k + '"/><bgColor indexed="64"/></patternFill></fill>');
    });
    out.push('</fills>');
    out.push('<borders count="' + sb.borders.length + '">');
    sb.borders.forEach(function (b) {
      var c = b.code;
      function side(ch) {
        var s = { n: null, t: 'thin', m: 'medium', h: 'thick' }[ch];
        return s ? '<' + side.tag + ' style="' + s + '"><color rgb="FF000000"/></' + side.tag + '>' : null;
      }
      var names = ['left', 'right', 'top', 'bottom'];
      var parts = [];
      for (var i = 0; i < 4; i++) {
        var st = { n: null, t: 'thin', m: 'medium', h: 'thick' }[c[i]];
        parts.push(st ? '<' + names[i] + ' style="' + st + '"><color rgb="FF000000"/></' + names[i] + '>' : '<' + names[i] + '/>');
      }
      out.push('<border>' + parts.join('') + '<diagonal/></border>');
    });
    out.push('</borders>');
    out.push('<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>');
    out.push('<cellXfs count="' + sb.xfs.length + '">');
    sb.xfs.forEach(function (x) {
      var o = x.o, attrs = ['numFmtId="' + (o.numFmt || 0) + '"', 'fontId="' + (o.font || 0) + '"',
        'fillId="' + (o.fill || 0) + '"', 'borderId="' + (o.border || 0) + '"', 'xfId="0"'];
      if (o.numFmt) attrs.push('applyNumberFormat="1"');
      if (o.font) attrs.push('applyFont="1"');
      if (o.fill) attrs.push('applyFill="1"');
      if (o.border) attrs.push('applyBorder="1"');
      var al = [];
      if (o.h) al.push('horizontal="' + o.h + '"');
      if (o.v) al.push('vertical="' + o.v + '"');
      if (o.wrap) al.push('wrapText="1"');
      if (o.rot) al.push('textRotation="' + o.rot + '"');
      if (o.rtl) al.push('readingOrder="1"');
      if (al.length) { attrs.push('applyAlignment="1"'); out.push('<xf ' + attrs.join(' ') + '><alignment ' + al.join(' ') + '/></xf>'); }
      else out.push('<xf ' + attrs.join(' ') + '/>');
    });
    out.push('</cellXfs>');
    out.push('<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>');
    out.push('</styleSheet>');
    return out.join('');
  }

  /* ---------------- workbook ---------------- */
  function build(model) {
    var T = root.RT, RM = root.ReportModel;
    var sb = new StyleBook();
    var rows = RM.filledRows(model);
    var N = rows.length;
    var first = 8, tot1 = first + N, tot2 = tot1 + 1;
    var sums = RM.totals(model);
    var rowH = RM.dataRowHeight(model);

    /* cell store: cells[r][colIdx] = {v, f, s} */
    var cells = {};
    function put(r, c, v, s, f) {
      cells[r] = cells[r] || {};
      cells[r][c] = { v: v, s: s, f: f };
    }
    function S(o) { return sb.xf(o); }

    var MED = 'mmmm', MEDT = 'mmhm', MEDB = 'mmhm';

    /* --- fonts --- */
    var F = {
      company: sb.font('Arial', 48, true, '000080'),
      title: sb.font('Arial', 72, true, '003366'),
      head: sb.font('Arial', 72, true, '000000'),
      dockHead: sb.font('Arial', 72, true, 'E36B09'),
      eqGroup: sb.font('Arial', 28, true, '000000'),
      eq28: sb.font('Arial', 28, true, '000000'),
      eq36: sb.font('Arial', 36, true, '000000'),
      eq26: sb.font('Arial', 26, true, '000000'),
      dayHead: sb.font('Arial', 72, true, '0C0C0C'),
      nightHead: sb.font('Arial', 72, true, 'FF0000'),
      storeHead: sb.font('Arial', 48, true, 'FF0000'),
      latin: sb.font('Calibri', 72, true, '000000'),
      data: sb.font('Arial', 72, true, '000000'),
      dataNight: sb.font('Arial', 72, true, 'FF0000'),
      notesDay: sb.font('Arial', 48, true, '000000'),
      notesNight: sb.font('Arial', 36, true, 'FF0000'),
      totBlock: sb.font('Arial', 72, true, '1F4E79'),
      totQty: sb.font('Arial', 72, true, '171616'),
      totLabel: sb.font('Arial', 48, true, '003366'),
      totNum: sb.font('Arial', 72, true, '7030A0'),
      totCorner: sb.font('Arial', 48, true, '2F5597'),
      sender: sb.font('Arial', 72, true, 'FFFFFF')
    };
    var FL = { white: sb.fill('FFFFFF'), blue: sb.fill('9DC3E5'), green: sb.fill('C2D69B'), greenHead: sb.fill('D6E3BC') };
    var BD = { med: sb.border(MED) };
    var NF = { int: sb.numFmt('0'), thou: sb.numFmt('#,##0'), date: sb.numFmt('yyyy\\-mm\\-dd'), text: sb.numFmt('@'), neg: sb.numFmt('0;[Red]0') };

    function st(font, fill, border, h, v, wrap, rot, numFmt) {
      return S({ font: font, fill: fill, border: border, h: h || 'center', v: v || 'center', wrap: wrap || false, rot: rot || 0, rtl: 1, numFmt: numFmt || 0 });
    }

    /* --- rows 1-3: company block --- */
    var head = [
      [T.HEADER.company, 1], [T.HEADER.sector, 2], [T.HEADER.dept, 3]
    ];
    head.forEach(function (h) {
      put(h[1], 0, h[0], st(F.company, 0, 0, 'center', 'center'));
    });

    /* --- row 4 --- */
    put(4, 0, T.HEADER.title, st(F.title, FL.blue, 0, 'center', 'center', true));
    put(4, 17, T.HEADER.dateLabel, st(F.title, FL.blue, 0, 'center', 'center'));   // R4
    var ds = dateSerial(model.date);
    put(4, 18, ds === null ? (model.date || '') : ds, st(F.title, FL.blue, 0, 'center', 'center', false, 0, ds === null ? 0 : NF.date)); // S4

    /* --- rows 5-7 header --- */
    put(5, 0, T.HEADER.h_m, st(F.head, FL.blue, 0, 'center', 'center'));
    put(5, 1, T.HEADER.h_dock, st(F.dockHead, FL.greenHead, 0, 'center', 'center', false, 165, NF.text));
    put(5, 2, T.HEADER.h_ship, st(F.head, FL.blue, 0, 'center', 'center'));
    put(5, 3, T.HEADER.h_company, st(F.head, FL.blue, 0, 'center', 'center'));
    put(5, 4, T.HEADER.h_cargo, st(F.head, FL.blue, 0, 'center', 'center'));
    put(5, 5, T.HEADER.h_qty, st(F.head, FL.blue, 0, 'center', 'center', true));
    put(5, 6, T.HEADER.h_eq, st(F.eqGroup, FL.blue, 0, 'center', 'center'));
    put(6, 6, T.HEADER.h_eq1, st(F.eq36, FL.blue, 0, 'center', 'center'));
    put(6, 7, T.HEADER.h_eq2, st(F.eq36, FL.blue, 0, 'center', 'center'));
    put(6, 8, T.HEADER.h_eq3, st(F.eq36, FL.blue, 0, 'center', 'center'));
    put(6, 9, T.HEADER.h_eq4, st(F.eq26, FL.blue, 0, 'center', 'center'));
    put(6, 10, T.HEADER.h_eq5, st(F.eq36, FL.blue, 0, 'center', 'center'));
    put(5, 11, T.HEADER.h_day, st(F.head, FL.blue, 0, 'center', 'center'));
    put(6, 11, T.HEADER.h_wardeya, st(F.dayHead, FL.blue, 0, 'center', 'center'));
    put(6, 12, T.HEADER.h_total, st(F.dayHead, FL.blue, 0, 'center', 'center'));
    put(6, 13, T.HEADER.h_remain, st(F.dayHead, FL.blue, 0, 'center', 'center'));
    put(6, 14, T.HEADER.h_notes, st(F.head, FL.blue, 0, 'center', 'center'));
    put(5, 15, null, st(F.head, FL.blue, 0, 'center', 'center'));                  // P5 empty group label
    put(6, 15, T.HEADER.h_wardeya, st(F.nightHead, FL.blue, 0, 'center', 'center'));
    put(6, 16, T.HEADER.h_total, st(F.nightHead, FL.blue, 0, 'center', 'center'));
    put(6, 17, T.HEADER.h_remain, st(F.nightHead, FL.blue, 0, 'center', 'center'));
    put(6, 18, T.HEADER.h_notes, st(F.nightHead, FL.blue, 0, 'center', 'center'));
    put(5, 19, T.HEADER.h_store, st(F.storeHead, FL.blue, 0, 'center', 'center'));

    /* --- data rows --- */
    var numCols = { idx: NF.thou, cargo: NF.thou, store: NF.int, dNotes: NF.int, nNotes: NF.int, qty: NF.thou, merqab: NF.thou, handler: NF.thou, barri: NF.thou, khortoum: NF.thou, soyour: NF.thou, dWardeya: NF.thou, dTotal: NF.thou, dRemain: NF.thou, nWardeya: NF.int, nTotal: NF.int, nRemain: NF.int };
    var dischargeRows = [], loadRows = [];
    rows.forEach(function (row, i) {
      var r = first + i;
      if (row.kind === 'load') loadRows.push(r); else dischargeRows.push(r);
      for (var c = 0; c < T.COLS.length; c++) {
        var col = T.COLS[c];
        var v = RM.valueOf(model, row, col.k, i + 1);
        var font = F.data, fill = FL.white, numFmt = numCols[col.k] || 0;
        if (col.k === 'ship' || col.k === 'company' || col.k === 'dRemain') fill = 0;
        if (col.k === 'dock') { font = F.data; fill = FL.green; numFmt = NF.neg; }
        else if (col.k === 'ship' || col.k === 'company') font = F.latin;
        else if (col.k === 'dNotes') { font = F.notesDay; }
        else if (col.k === 'nNotes') { font = F.notesNight; fill = FL.white; }
        else if (col.k === 'nWardeya' || col.k === 'nTotal' || col.k === 'nRemain') font = F.dataNight;
        var s = st(font, fill, BD.med, 'center', 'center', true, 0, numFmt);
        var formula = null;
        if (col.k === 'dRemain') formula = 'F' + r + '-M' + r;
        if (col.k === 'nRemain') formula = 'F' + r + '-Q' + r;
        var val = (v === '' || v === null || v === undefined) ? null : v;
        if (formula && val !== null) { put(r, c, val, s, formula); }
        else if (formula) { put(r, c, null, s, null); }
        else put(r, c, val, s, null);
      }
    });

    /* --- totals --- */
    var sumOf = function (key, list) {
      var c = null;
      T.COLS.forEach(function (col, i) { if (col.k === key) c = i; });
      var letter = colName(c);
      return list.length ? list.map(function (r) { return letter + r; }).join('+') : null;
    };
    put(tot1, 0, null, st(F.totBlock, FL.blue, BD.med, 'center', 'center', true));
    put(tot1, 5, sums.hasQty ? sums.qty : null, st(F.totQty, FL.blue, BD.med, 'center', 'center', false, 0, NF.int),
      'SUM(F' + first + ':F' + (first + N - 1) + ')');
    put(tot1, 6, T.HEADER.totalDischarge, st(F.totLabel, FL.blue, BD.med, 'center', 'center', true));
    put(tot2, 6, T.HEADER.totalLoad, st(F.totLabel, FL.blue, BD.med, 'center', 'center', true));
    put(tot1, 18, null, st(F.totCorner, FL.blue, BD.med, 'center', 'center', true));
    put(tot1, 14, null, st(F.totNum, FL.white, BD.med, 'center', 'center', false, 0, NF.int));
    put(tot2, 14, null, st(F.totNum, FL.white, BD.med, 'center', 'center', false, 0, NF.int));
    [['dWardeya', 'discharge'], ['dTotal', 'discharge'], ['dRemain', 'discharge'],
     ['nWardeya', 'night'], ['nTotal', 'night'], ['nRemain', 'night']].forEach(function (pair) {
      var key = pair[0];
      var ci = null;
      T.COLS.forEach(function (col, i) { if (col.k === key) ci = i; });
      var list1 = pair[1] === 'night' ? null : dischargeRows;
      var list2 = pair[1] === 'night' ? null : loadRows;
      if (pair[1] === 'night') {
        list1 = dischargeRows; list2 = loadRows;
      }
      var h1 = sums.hasDischarge[key], h2 = sums.hasLoad[key];
      var f1 = h1 ? sumOf(key, list1) : null, f2 = h2 ? sumOf(key, list2) : null;
      put(tot1, ci, h1 ? Math.round(sums.discharge[key]) : null,
        st(F.totNum, FL.white, BD.med, 'center', 'center', false, 0, NF.int), f1);
      put(tot2, ci, h2 ? Math.round(sums.load[key]) : null,
        st(F.totNum, FL.white, BD.med, 'center', 'center', false, 0, NF.int), f2);
    });

    /* --- row heights --- */
    var H = { 1: 89.25, 2: 89.25, 3: 53.25, 4: 107.25, 5: 90.75, 6: 60.75, 7: 60.75 };
    H[tot1] = 120.75; H[tot2] = 121.5;
    for (var dr = first; dr < tot1; dr++) H[dr] = rowH;

    /* --- merges --- */
    var merges = ['A1:E1', 'A2:E2', 'A3:E3', 'A4:Q4', 'S4:T4',
      'A5:A7', 'B5:B7', 'C5:C7', 'D5:D7', 'E5:E7', 'F5:F7', 'G5:K5', 'L5:O5', 'P5:S5', 'T5:T7',
      'G6:G7', 'H6:H7', 'I6:I7', 'J6:J7', 'K6:K7', 'L6:L7', 'M6:M7', 'N6:N7', 'O6:O7',
      'P6:P7', 'Q6:Q7', 'R6:R7', 'S6:S7',
      'A' + tot1 + ':E' + tot2, 'F' + tot1 + ':F' + tot2, 'G' + tot1 + ':K' + tot1,
      'G' + tot2 + ':K' + tot2, 'S' + tot1 + ':T' + tot2];

    /* --- sender name, printed under the table like his stamp --- */
    var lastRow = tot2;
    var sender = (model.sender || '').trim();
    if (sender) {
      var sr = tot2 + 2;
      merges.push('A' + sr + ':E' + (sr + 1));
      put(sr, 0, sender, st(F.sender, sb.fill('2E75B6'), 0, 'center', 'center', false, 0, 0));
      H[sr] = 90; H[sr + 1] = 90;
      lastRow = sr + 1;
    }

    /* --- sheet xml --- */
    var lastCol = T.COLS.length - 1;
    var x = [];
    x.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    x.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
    x.push('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    x.push('<dimension ref="A1:' + colName(lastCol) + lastRow + '"/>');
    x.push('<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0"/></sheetViews>');
    x.push('<sheetFormatPr defaultColWidth="14.390625" defaultRowHeight="15"/>');
    x.push('<cols>');
    T.COLS.forEach(function (c, i) {
      x.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + c.w + '" customWidth="1"/>');
    });
    x.push('</cols>');
    x.push('<sheetData>');
    for (var r = 1; r <= lastRow; r++) {
      var rowCells = cells[r] || {};
      var ht = H[r];
      x.push('<row r="' + r + '"' + (ht ? ' ht="' + ht + '" customHeight="1"' : '') + ' spans="1:' + (lastCol + 1) + '">');
      for (var c2 = 0; c2 <= lastCol; c2++) {
        var cell = rowCells[c2];
        if (!cell) continue;
        var ref = colName(c2) + r;
        var attrs = ' r="' + ref + '" s="' + cell.s + '"';
        if (cell.f) {
          x.push('<c' + attrs + '><f>' + esc(cell.f) + '</f>' +
            (typeof cell.v === 'number' ? '<v>' + cell.v + '</v>' : '') + '</c>');
        } else if (cell.v === null || cell.v === undefined || cell.v === '') {
          x.push('<c' + attrs + '/>');
        } else if (typeof cell.v === 'number') {
          x.push('<c' + attrs + '><v>' + cell.v + '</v></c>');
        } else {
          x.push('<c' + attrs + ' t="inlineStr"><is><t xml:space="preserve">' + esc(cell.v) + '</t></is></c>');
        }
      }
      x.push('</row>');
    }
    x.push('</sheetData>');
    x.push('<mergeCells count="' + merges.length + '">');
    merges.forEach(function (m) { x.push('<mergeCell ref="' + m + '"/>'); });
    x.push('</mergeCells>');
    x.push('<printOptions horizontalCentered="1"/>');
    x.push('<pageMargins left="0" right="0" top="0" bottom="0" header="0" footer="0"/>');
    x.push('<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/>');
    x.push('</worksheet>');

    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';
    var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<workbookPr/><bookViews><workbookView activeTab="0"/></bookViews>' +
      '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
      '<calcPr calcId="171027" fullCalcOnLoad="1"/></workbook>';
    var wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';
    var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>بواخر / الكميات المشحونة و المفرغة</dc:title><dc:creator>report tool</dc:creator>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:created>' +
      '</cp:coreProperties>';
    var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
      '<Application>report tool</Application></Properties>';

    return zip([
      { name: '[Content_Types].xml', data: utf8(contentTypes) },
      { name: '_rels/.rels', data: utf8(rels) },
      { name: 'docProps/core.xml', data: utf8(core) },
      { name: 'docProps/app.xml', data: utf8(app) },
      { name: 'xl/workbook.xml', data: utf8(workbook) },
      { name: 'xl/_rels/workbook.xml.rels', data: utf8(wbRels) },
      { name: 'xl/styles.xml', data: utf8(styleXml(sb)) },
      { name: 'xl/worksheets/sheet1.xml', data: utf8(x.join('')) }
    ]);
  }

  root.ReportXlsx = { build: build };
})(typeof window !== 'undefined' ? window : globalThis);
