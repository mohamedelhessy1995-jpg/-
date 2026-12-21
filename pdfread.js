/* pdfread.js - offline PDF text reader + committee-table parser. */
/* ======================== pdfread.js ======================== */
/* pdfread.js — قارئ PDF صغير بدون أي مكتبات: بيطلع نص مع إحداثياته.
   بيشتغل في البراوزر (DecompressionStream) وفي node (zlib) للاختبار. */
(function (root) {
  'use strict';

  function latin1(u8) {
    var out = '';
    for (var i = 0; i < u8.length; i += 8192) {
      out += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
    }
    return out;
  }

  async function inflate(u8) {
    if (typeof DecompressionStream === 'function') {
      var ds = new DecompressionStream('deflate');
      var w = ds.writable.getWriter();
      w.write(u8); w.close();
      var buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require === 'function') {
      var zlib = require('zlib');
      return new Uint8Array(zlib.inflateSync(Buffer.from(u8), { finishFlush: zlib.constants.Z_SYNC_FLUSH }));
    }
    throw new Error('مفيش فك ضغط متاح');
  }

  // ---------- PDF object model ----------
  function Parser(s) { this.s = s; this.i = 0; }
  Parser.prototype.ws = function () {
    var s = this.s;
    while (this.i < s.length) {
      var c = s.charCodeAt(this.i);
      if (c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0) { this.i++; continue; }
      if (c === 37) { while (this.i < s.length && s[this.i] !== '\n' && s[this.i] !== '\r') this.i++; continue; }
      break;
    }
  };
  Parser.prototype.token = function () {
    this.ws();
    var s = this.s, i = this.i;
    if (i >= s.length) return null;
    var c = s[i];
    if (c === '/') {
      var j = i + 1;
      while (j < s.length && !/[\s\/\[\]<>(){}%]/.test(s[j])) j++;
      this.i = j;
      return { name: s.slice(i + 1, j) };
    }
    if (c === '(') {
      var depth = 1, k = i + 1, out = '';
      while (k < s.length && depth > 0) {
        var ch = s[k];
        if (ch === '\\') { out += s[k + 1]; k += 2; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (!depth) break; }
        out += ch; k++;
      }
      this.i = k + 1;
      return { str: out };
    }
    if (c === '<' && s[i + 1] === '<') { this.i = i + 2; return { dictStart: true }; }
    if (c === '>' && s[i + 1] === '>') { this.i = i + 2; return { dictEnd: true }; }
    if (c === '<') {
      var e = s.indexOf('>', i);
      var hex = s.slice(i + 1, e).replace(/[^0-9a-fA-F]/g, '');
      if (hex.length % 2) hex += '0';
      var b = '';
      for (var q = 0; q < hex.length; q += 2) b += String.fromCharCode(parseInt(hex.substr(q, 2), 16));
      this.i = e + 1;
      return { str: b };
    }
    if (c === '[') { this.i = i + 1; return { arrStart: true }; }
    if (c === ']') { this.i = i + 1; return { arrEnd: true }; }
    var m = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 40));
    if (m) {
      this.i = i + m[0].length;
      var after = s.slice(this.i, this.i + 24);
      var rm = /^\s+(\d+)\s+R\b/.exec(after);
      if (rm) { this.i += rm[0].length; return { ref: parseInt(m[0], 10) }; }
      return { num: parseFloat(m[0]) };
    }
    var kw = /^[A-Za-z*'"]+/.exec(s.slice(i, i + 24));
    if (kw) { this.i = i + kw[0].length; return { kw: kw[0] }; }
    this.i = i + 1;
    return { kw: c };
  };
  Parser.prototype.value = function () {
    var t = this.token();
    if (!t) return null;
    if (t.dictStart) {
      var d = {};
      for (;;) {
        var k = this.token();
        if (!k || k.dictEnd) break;
        if (!k.name) continue;
        d[k.name] = this.value();
      }
      return d;
    }
    if (t.arrStart) {
      var a = [];
      for (;;) {
        var v = this.value();
        var save = this.i;
        var nx = this.token();
        if (nx && nx.arrEnd) break;
        this.i = save;
        if (v === null) break;
        a.push(v);
      }
      return a;
    }
    if (t.ref !== undefined) return { ref: t.ref };
    if (t.num !== undefined) return t.num;
    if (t.str !== undefined) return t.str;
    if (t.name !== undefined) return { name: t.name };
    if (t.kw !== undefined) return t.kw === 'true' ? true : t.kw === 'false' ? false : t.kw === 'null' ? null : t.kw;
    return null;
  };

  function findObjects(s) {
    var objs = {};
    var re = /(\d+)\s+(\d+)\s+obj\b/g, m;
    while ((m = re.exec(s))) {
      var num = parseInt(m[1], 10);
      var start = m.index + m[0].length;
      var end = s.indexOf('endobj', start);
      if (end < 0) end = s.length;
      var body = s.slice(start, end);
      var sidx = body.indexOf('stream');
      var dictText = body, streamText = null;
      if (sidx >= 0) {
        dictText = body.slice(0, sidx);
        var dstart = sidx + 6;
        if (body[dstart] === '\r') dstart++;
        if (body[dstart] === '\n') dstart++;
        var dEnd = body.lastIndexOf('endstream');
        streamText = body.slice(dstart, dEnd < 0 ? body.length : dEnd);
      }
      objs[num] = { dict: dictText, stream: streamText };
      re.lastIndex = end;
    }
    return objs;
  }

  function dictOf(objs, num) {
    var o = objs[num];
    if (!o) return null;
    if (o._parsed) return o._parsed;
    var p = new Parser(o.dict);
    var d = p.value();
    o._parsed = d || {};
    return o._parsed;
  }

  function streamOf(objs, num) {
    var o = objs[num];
    if (!o || o.stream === null) return null;
    if (o._stream) return o._stream;
    var d = dictOf(objs, num) || {};
    var filter = d.Filter;
    var fname = filter && filter.name ? filter.name : (Array.isArray(filter) && filter[0] && filter[0].name ? filter[0].name : null);
    var raw = o.stream;
    var len = typeof d.Length === 'number' ? d.Length : null;
    if (len !== null && len <= raw.length) raw = raw.slice(0, len);
    var u8 = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i) & 255;
    o._stream = { bytes: u8, flate: fname === 'FlateDecode' };
    return o._stream;
  }

  async function streamBytes(objs, num) {
    var st = streamOf(objs, num);
    if (!st) return null;
    if (st.flate) {
      if (!st._inflated) st._inflated = await inflate(st.bytes);
      return st._inflated;
    }
    return st.bytes;
  }

  // ---------- ToUnicode CMap ----------
  function parseCMap(text) {
    var map = {};
    var re = /beginbfchar([\s\S]*?)endbfchar/g, m;
    while ((m = re.exec(text))) {
      var body = m[1];
      var re2 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g, m2;
      while ((m2 = re2.exec(body))) {
        map[parseInt(m2[1], 16)] = hexToStr(m2[2]);
      }
    }
    re = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = re.exec(text))) {
      var body2 = m[1];
      var re3 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g, m3;
      while ((m3 = re3.exec(body2))) {
        var lo = parseInt(m3[1], 16), hi = parseInt(m3[2], 16);
        if (m3[4] !== undefined) {
          var base = m3[4];
          for (var c = lo; c <= hi && c - lo < 65536; c++) {
            var inc = c - lo;
            var last = parseInt(base.slice(-4), 16) + inc;
            var head = base.slice(0, Math.max(0, base.length - 4));
            map[c] = hexToStr(head + ('0000' + last.toString(16)).slice(-4));
          }
        } else if (m3[5] !== undefined) {
          var items = m3[5].match(/<([0-9A-Fa-f]+)>/g) || [];
          for (var j = 0; j < items.length; j++) {
            map[lo + j] = hexToStr(items[j].replace(/[<>]/g, ''));
          }
        }
      }
    }
    return map;
  }

  function hexToStr(hex) {
    var out = '';
    for (var i = 0; i + 3 < hex.length + 1; i += 4) {
      var part = hex.substr(i, 4);
      if (part.length < 4) break;
      out += String.fromCharCode(parseInt(part, 16));
    }
    return out;
  }

  // ---------- content stream text ----------
  function mul(a, b) {
    return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
            a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
            a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  }

  function parseFonts(objs, resDict) {
    var fonts = {};
    var fd = resDict && resDict.Font;
    if (!fd) return fonts;
    Object.keys(fd).forEach(function (k) {
      var ref = fd[k];
      if (!ref || ref.ref === undefined) return;
      var d = dictOf(objs, ref.ref) || {};
      var sub = d.Subtype && d.Subtype.name ? d.Subtype.name : '';
      var two = sub === 'Type0';
      var widths = {}, first = d.FirstChar || 0;
      if (Array.isArray(d.Widths)) {
        d.Widths.forEach(function (w, idx) { if (typeof w === 'number') widths[first + idx] = w; });
      }
      if (Array.isArray(d.W)) {
        var W = d.W;
        for (var i = 0; i < W.length;) {
          if (typeof W[i] === 'number' && Array.isArray(W[i + 1])) {
            var start = W[i];
            W[i + 1].forEach(function (w, j) { widths[start + j] = w; });
            i += 2;
          } else if (typeof W[i] === 'number') {
            var a = W[i], b = W[i + 1], w = W[i + 2];
            for (var c = a; c <= b; c++) widths[c] = w;
            i += 3;
          } else i++;
        }
      }
      var dflt = d.DW || 1000;
      fonts[k] = { two: two, widths: widths, dflt: dflt, cmap: null, toUni: d.ToUnicode && d.ToUnicode.ref };
    });
    return fonts;
  }

  async function loadCMaps(objs, fonts) {
    for (var k in fonts) {
      var f = fonts[k];
      if (!f.toUni) continue;
      var b = await streamBytes(objs, f.toUni);
      if (b) f.cmap = parseCMap(latin1(b));
    }
  }

  function decodeText(str, font) {
    var out = [];
    if (font && font.two) {
      for (var i = 0; i + 1 < str.length; i += 2) {
        var code = (str.charCodeAt(i) << 8) | str.charCodeAt(i + 1);
        out.push({ code: code, uni: font.cmap && font.cmap[code] !== undefined ? font.cmap[code] : '\uFFFD' });
      }
    } else {
      for (var j = 0; j < str.length; j++) {
        var c = str.charCodeAt(j);
        out.push({ code: c, uni: font && font.cmap && font.cmap[c] !== undefined ? font.cmap[c] : String.fromCharCode(c) });
      }
    }
    return out;
  }

  function resolveVal(objs, v, depth) {
    depth = depth || 0;
    if (!v || depth > 4) return v;
    if (v.ref !== undefined) {
      var d = dictOf(objs, v.ref);
      return d ? resolveVal(objs, d, depth + 1) : v;
    }
    return v;
  }

  async function pageContent(objs, pageNum) {
    var pd = dictOf(objs, pageNum) || {};
    var contents = resolveVal(objs, pd.Contents);
    var refs = [];
    if (Array.isArray(contents)) refs = contents.map(function (c) { return c && c.ref; }).filter(function (x) { return x !== undefined; });
    else if (contents && contents.ref !== undefined) refs = [contents.ref];
    else if (pd.Contents && pd.Contents.ref !== undefined) refs = [pd.Contents.ref];
    var parts = [];
    for (var i = 0; i < refs.length; i++) {
      var b = await streamBytes(objs, refs[i]);
      if (b) parts.push(latin1(b));
    }
    return parts.join('\n');
  }

  async function extractGlyphs(buf) {
    var s = latin1(new Uint8Array(buf));
    var objs = findObjects(s);
    var pages = [];
    Object.keys(objs).forEach(function (n) {
      var d = dictOf(objs, parseInt(n, 10));
      if (d && d.Type && d.Type.name === 'Page') pages.push(parseInt(n, 10));
    });
    pages.sort(function (a, b) { return a - b; });
    var result = [];
    for (var pi = 0; pi < pages.length; pi++) {
      var pnum = pages[pi];
      var pd = dictOf(objs, pnum) || {};
      var res = resolveVal(objs, pd.Resources);
      var fonts = parseFonts(objs, res);
      await loadCMaps(objs, fonts);
      var content = await pageContent(objs, pnum);
      var g = parseContent(content, fonts);
      var rules = g.rules || [];
      rules.sort(function (a, b) { return a - b; });
      var merged = [];
      rules.forEach(function (v) { if (!merged.length || v - merged[merged.length - 1] > 3) merged.push(v); });
      var mb = pd.MediaBox;
      var ph = Array.isArray(mb) && mb.length === 4 ? Math.max(Math.abs(mb[1]), Math.abs(mb[3])) : 842;
      result.push({ page: pi + 1, height: ph, glyphs: g, rules: merged });
    }
    return result;
  }

  function parseContent(content, fonts) {
    var p = new Parser(content);
    var rules = [];
    var stack = [];
    var tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
    var leading = 0, fontSize = 12, font = null;
    var ctm = [1, 0, 0, 1, 0, 0], ctmStack = [];
    var out = [];
    var tk;
    while ((tk = p.token())) {
      if (tk.kw === undefined && tk.num === undefined && tk.str === undefined &&
          tk.name === undefined && tk.arrStart === undefined && tk.dictStart === undefined) {
        if (tk.arrEnd) {
          // end of an array we pushed
          var arr = [];
          while (stack.length && !stack[stack.length - 1].__arr) arr.unshift(stack.pop());
          if (stack.length) stack.pop();
          stack.push({ __arr: true, items: arr });
          continue;
        }
        if (tk.dictEnd) { continue; }
        continue;
      }
      if (tk.arrStart) { stack.push({ __mark: true }); continue; }
      if (tk.dictStart) { stack.push({ __mark: true }); continue; }
      if (tk.name !== undefined) { stack.push(tk.name); continue; }
      if (tk.num !== undefined) { stack.push(tk.num); continue; }
      if (tk.str !== undefined) { stack.push({ str: tk.str }); continue; }
      var op = tk.kw;
      switch (op) {
        case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
        case 'Tf': {
          var fs = stack.pop(); var fn = stack.pop();
          fontSize = typeof fs === 'number' ? fs : 12;
          font = fonts[fn] || null;
          break;
        }
        case 'TL': leading = stack.pop(); break;
        case 'Td': case 'TD': {
          var ty = stack.pop(), tx = stack.pop();
          if (op === 'TD') leading = -ty;
          tlm = mul([1, 0, 0, 1, tx || 0, ty || 0], tlm);
          tm = tlm.slice();
          break;
        }
        case 'Tm': {
          var f = stack.pop(), e = stack.pop(), d = stack.pop(), c = stack.pop(), b = stack.pop(), a = stack.pop();
          tlm = [a, b, c, d, e, f];
          tm = tlm.slice();
          break;
        }
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm.slice(); break;
        case 'Tj': case "'": case '"': {
          if (op !== 'Tj') { tlm = mul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm.slice(); }
          var st = stack.pop();
          if (op === '"') { stack.pop(); stack.pop(); }
          if (st && st.str !== undefined) show(st.str);
          break;
        }
        case 'TJ': {
          var item = stack.pop();
          if (item && item.__arr) {
            item.items.forEach(function (it) {
              if (typeof it === 'number') {
                tm = mul([1, 0, 0, 1, -it / 1000 * fontSize, 0], tm);
              } else if (it && it.str !== undefined) show(it.str);
            });
          }
          break;
        }
        case 'q': ctmStack.push(ctm.slice()); break;
        case 'Q': if (ctmStack.length) ctm = ctmStack.pop(); break;
        case 'cm': {
          var f6 = stack.pop(), e6 = stack.pop(), d6 = stack.pop(), c6 = stack.pop(), b6 = stack.pop(), a6 = stack.pop();
          ctm = mul([a6, b6, c6, d6, e6, f6], ctm);
          break;
        }
        case 're': {
          var rh = stack.pop(), rw = stack.pop(), ry = stack.pop(), rx = stack.pop();
          if (typeof rh === 'number' && typeof rw === 'number') {
            var r0 = mul([1, 0, 0, 1, rx, ry], ctm), r1 = mul([1, 0, 0, 1, rx + rw, ry + rh], ctm);
            if (Math.abs(r1[1] - r0[1]) < 1.5 && Math.abs(r1[0] - r0[0]) > 6) rules.push((r0[1] + r1[1]) / 2);
          }
          break;
        }
        case 'l': {
          var ly2 = stack.pop(), lx2 = stack.pop(), ly1 = stack.pop(), lx1 = stack.pop();
          if (typeof ly1 === 'number' && typeof ly2 === 'number' && Math.abs(ly1 - ly2) < 0.6 && Math.abs(lx1 - lx2) > 6) rules.push(ly1);
          break;
        }
        default: break;
      }
      if (['Tj', 'TJ', "'", '"', 'Td', 'TD', 'Tm', 'T*', 'Tf', 'TL', 'BT', 'ET'].indexOf(op) < 0) stack = stack.filter(function (x) { return x && (x.__arr || x.__mark); });
      else stack = stack.filter(function (x) { return x && (x.__arr || x.__mark); });
    }

    function show(str) {
      var dec = decodeText(str, font);
      for (var i = 0; i < dec.length; i++) {
        var g = dec[i];
        var w = font && font.widths[g.code] !== undefined ? font.widths[g.code] : (font ? font.dflt : 500);
        var M = mul(tm, ctm);
        var adv = fontSize * (w / 1000);
        out.push({ c: g.uni, x: M[4], y: M[5], adv: adv * M[0], size: fontSize * Math.abs(M[3] || 1) });
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
    }
    out.rules = rules;
    return out;
  }

  root.PdfRead = { extractGlyphs: extractGlyphs, latin1: latin1, inflate: inflate };
})(typeof window !== 'undefined' ? window : globalThis);

/* ======================== pdfrows.js ======================== */
/* pdfrows.js — يقرا ملف لجنة التراكي (PDF) ويطلع البواخر في جدول.
   بيستخدم pdfread.js عشان النص والإحداثيات. */
(function (root) {
  'use strict';

  var AR = /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]/;

  function norm(t) {
    try { t = t.normalize('NFKC'); } catch (e) { }
    // حروف فارسية بتيجي من الأشكال العربية — نرجّعها للحروف المصرية
    return t.replace(/\u06CC/g, '\u064A').replace(/\u06A9/g, '\u0643').replace(/\u06BE/g, '\u0647');
  }

  function buildGlyphs(glyphs, H) {
    return glyphs.map(function (g) {
      var c = norm(g.c);
      return { c: c, x: g.x, y: H - g.y, w: Math.abs(g.adv) || 1 };
    }).filter(function (g) { return g.c !== ''; });
  }

  // النص بييجي بترتيب بصري — نرجّعه لترتيب منطقي
  function logical(s) {
    var ar = /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]/;
    var arCount = (s.match(new RegExp(ar.source, 'g')) || []).length;
    if (arCount < 2) return s;
    var rev = s.split('').reverse().join('');
    return rev.replace(/[^\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]+/g, function (m) {
      return m.split('').reverse().join('');
    }).replace(/\s+/g, ' ').trim();
  }

  function buildWords(gs) {
    var lines = [];
    gs.forEach(function (g) {
      var ln = null;
      for (var i = 0; i < lines.length; i++) {
        if (Math.abs(lines[i].y - g.y) < 1.6) { ln = lines[i]; break; }
      }
      if (!ln) { ln = { y: g.y, gs: [] }; lines.push(ln); }
      ln.gs.push(g);
    });
    var words = [];
    lines.forEach(function (ln) {
      var cur = null;
      ln.gs.forEach(function (g) {
        var gap = null;
        if (cur) {
          gap = g.x >= cur.pr ? g.x - cur.pr : cur.pl - (g.x + g.w);
        }
        if (cur && gap !== null && gap < 1.6) {
          cur.t += g.c; cur.gs.push(g);
          cur.x0 = Math.min(cur.x0, g.x); cur.x1 = Math.max(cur.x1, g.x + g.w);
          cur.pl = Math.min(cur.pl, g.x); cur.pr = Math.max(cur.pr, g.x + g.w);
        } else {
          if (cur) words.push(cur);
          cur = { t: g.c, gs: [g], x0: g.x, x1: g.x + g.w, y: ln.y, pl: g.x, pr: g.x + g.w };
        }
      });
      if (cur) words.push(cur);
    });
    return words;
  }

  function cellLines(words) {
    if (!words.length) return [];
    var byY = [];
    words.forEach(function (w) {
      var ln = null;
      for (var i = 0; i < byY.length; i++) if (Math.abs(byY[i].y - w.y) < 1.6) { ln = byY[i]; break; }
      if (!ln) { ln = { y: w.y, ws: [] }; byY.push(ln); }
      ln.ws.push(w);
    });
    byY.sort(function (a, b) { return a.y - b.y; });
    return byY.map(function (ln) {
      var ws = ln.ws.slice().sort(function (a, b) { return a.x0 - b.x0; });
      var txt = ws.map(function (w) { return w.t; }).join(' ');
      var ar = (txt.match(/[\u0600-\u06ff]/g) || []).length;
      if (ar > txt.length / 3) {
        ws = ws.reverse().map(function (w) {
          var rev = (w.gs || []).slice().reverse().map(function (g) { return g.c; }).join('');
          rev = rev.replace(/[0-9]+(?:[.,][0-9]+)?/g, function (m) { return m.split('').reverse().join(''); });
          return { t: rev || w.t };
        });
      }
      return ws.map(function (w) { return w.t; }).join(' ').replace(/\s+/g, ' ').trim();
    }).filter(function (t) { return t; });
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var s = String(v).replace(/,/g, '').trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }

  function firstNumber(lines) {
    for (var i = 0; i < lines.length; i++) {
      var m = /\d[\d,]*(?:\.\d+)?/.exec(lines[i]);
      if (m) return m[0];
    }
    return '';
  }

  function parseShip(raw) {
    var parts = raw.split(',');
    var name = parts[0].trim();
    var nums = [];
    for (var i = 1; i < parts.length; i++) {
      var t = parts[i].replace(/\s/g, '');
      if (/^\d+(\.\d+)?$/.test(t)) nums.push(t);
    }
    var berth = '';
    if (nums.length >= 2 && parseFloat(nums[1]) > 50) berth = nums[0];
    return { name: name, berth: berth };
  }

  function rowsFromPages(pages) {
    var out = [];
    pages.forEach(function (pg) {
      var H = pg.height || 842;
      var words = buildWords(buildGlyphs(pg.glyphs, H));
      var rules = (pg.rules || []).map(function (y) { return H - y; });
      var marks = words.filter(function (w) { return w.x0 > 552 && /^\d{1,2}$/.test(w.t.trim()); });
      marks.sort(function (a, b) { return a.y - b.y; });
      if (!marks.length) return;
      var bands = [];
      marks.forEach(function (m, i) {
        var cy = m.y;
        var prevY = i > 0 ? marks[i - 1].y : cy - 36;
        var nextY = i < marks.length - 1 ? marks[i + 1].y : cy + 36;
        var gap = cy - prevY;
        var top = (prevY + cy) / 2;
        var bot = (cy + nextY) / 2;
        if (i === 0 || gap > 60) top = cy - 15;
        bands.push([top, bot]);
      });
      var buckets = bands.map(function () { return []; });
      words.forEach(function (w) {
        for (var i = 0; i < bands.length; i++) {
          if (bands[i][0] <= w.y && w.y < bands[i][1]) { buckets[i].push(w); break; }
        }
      });
      buckets.forEach(function (band, i) {
        function col(x0, x1) {
          return band.filter(function (w) { var c = (w.x0 + w.x1) / 2; return c >= x0 && c < x1; });
        }
        var shipLines = cellLines(col(462, 532));
        if (!shipLines.length) return;
        var companyLines = cellLines(col(405, 462));
        var cargoLines = cellLines(col(350, 405));
        var qtyLines = cellLines(col(280, 335));
        var tripLines = cellLines(col(529, 560));
        if (companyLines.some(function (c) { return c.indexOf('جمالي') >= 0; })) return;
        var sh = parseShip(shipLines.join(' '));
        out.push({
          page: pg.page, y: Math.round(marks[i].y),
          ship: sh.name, berth: sh.berth,
          company: companyLines.join(' ').trim(),
          cargo: cargoLines.join(' ').trim(),
          qty: firstNumber(qtyLines),
          qtyLines: qtyLines,
          trip: tripLines.length ? tripLines[0] : '',
          section: (pg.page === 1 && marks[i].y < 400) ? 'متراكية' : 'منتظرة'
        });
      });
    });
    return out;
  }

  async function extract(arrayBuffer) {
    var pages = await root.PdfRead.extractGlyphs(arrayBuffer);
    return rowsFromPages(pages);
  }

  root.PdfRows = { extract: extract, rowsFromPages: rowsFromPages, parseShip: parseShip };
})(typeof window !== 'undefined' ? window : globalThis);
