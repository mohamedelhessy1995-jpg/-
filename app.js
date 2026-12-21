/* UI for the daily report tool.
   - rows: add / delete (with undo) / resize; columns resize
   - reference list (his تراكي sheet or CSV): pick a ship, client/cargo/qty fill in
   - sender name printed under the table
   - a calculator at the bottom that never reaches the exports
   - exports: Excel + PDF, built offline */
(function () {
  'use strict';
  var T = window.RT, RM = window.ReportModel;
  var KEY = 'shipReport.v1';
  var LISTKEY = 'shipReport.list.v1';

  var NUMKEYS = { qty: 1, merqab: 1, handler: 1, barri: 1, khortoum: 1, soyour: 1, dock: 1, dWardeya: 1, dTotal: 1, nWardeya: 1, nTotal: 1 };
  var DEFCOL = {
    idx: 46, dock: 80, ship: 155, company: 135, cargo: 135, qty: 95,
    merqab: 62, handler: 64, barri: 58, khortoum: 60, soyour: 60,
    dWardeya: 80, dTotal: 80, dRemain: 80, dNotes: 190,
    nWardeya: 72, nTotal: 72, nRemain: 72, nNotes: 175, store: 155, kind: 88
  };
  var UIKEYS = T.COLS.map(function (c) { return c.k; }).concat(['kind']);

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function blankRow() {
    var r = { kind: 'discharge' };
    T.COLS.forEach(function (c) { if (c.k !== 'idx') r[c.k] = ''; });
    return r;
  }
  function blankRows(n) { var a = []; for (var i = 0; i < n; i++) a.push(blankRow()); return a; }

  var state = { date: todayISO(), sender: '', rows: blankRows(5), ui: { colW: {}, rowH: {} } };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved) {
        state.date = saved.date || state.date;
        state.sender = saved.sender || '';
        if (saved.ui) { state.ui.colW = saved.ui.colW || {}; state.ui.rowH = saved.ui.rowH || {}; }
        if (saved.rows && saved.rows.length) {
          state.rows = saved.rows.map(function (r) {
            var b = blankRow();
            Object.keys(b).forEach(function (k) { if (r[k] !== undefined && r[k] !== null) b[k] = r[k]; });
            return b;
          });
        }
      }
    }
  } catch (e) { }

  var list = null;          // { headers: [], rows: [[]], map: {ship, company, cargo, qty, dock} }
  try {
    var rawList = localStorage.getItem(LISTKEY);
    if (rawList) list = JSON.parse(rawList);
  } catch (e) { }

  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { }
    }, 250);
  }
  function saveList() {
    try {
      if (list) localStorage.setItem(LISTKEY, JSON.stringify(list));
      else localStorage.removeItem(LISTKEY);
    } catch (e) { showMsg('القائمة كبيرة على الحفظ في المتصفح.', true); }
  }

  function model() {
    return { date: state.date, sender: state.sender, rows: state.rows.slice() };
  }

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  /* ================= header ================= */
  function buildHead() {
    var head = document.getElementById('head');
    head.innerHTML = '';
    var g1 = el('tr', { class: 'groups' });
    var g2 = el('tr');
    function th(text, span, cls, key) {
      var a = { text: text };
      if (span > 1) a.colspan = span;
      if (cls) a.class = cls;
      var n = el('th', a);
      if (key) {
        n.setAttribute('data-col', key);
        var grip = el('div', { class: 'cgrip', title: 'اسحب لتغيير العرض' });
        grip.setAttribute('data-grip', key);
        n.appendChild(grip);
      }
      return n;
    }
    g1.appendChild(th('', 1)); g1.appendChild(th('', 1)); g1.appendChild(th('', 1));
    g1.appendChild(th('', 1)); g1.appendChild(th('', 1)); g1.appendChild(th('', 1));
    g1.appendChild(th('عدد الأوناش/ الشفاطات / السيور', 5));
    g1.appendChild(th('نهاري', 4, 'day'));
    g1.appendChild(th('ليلي', 4, 'night'));
    g1.appendChild(th('', 2));
    g2.appendChild(th('م', 1, '', 'idx'));
    g2.appendChild(th('رصيف التراكي', 1, '', 'dock'));
    g2.appendChild(th('إسم الباخرة', 1, '', 'ship'));
    g2.appendChild(th('الشركة', 1, '', 'company'));
    g2.appendChild(th('البضاعة', 1, '', 'cargo'));
    g2.appendChild(th('الكمية بالطن', 1, '', 'qty'));
    [['merqab', 'مركب'], ['handler', 'هاندلر'], ['barri', 'برى'], ['khortoum', 'خرطوم'], ['soyour', 'سيور']]
      .forEach(function (p) { g2.appendChild(th(p[1], 1, '', p[0])); });
    [['dWardeya', 'ورديه'], ['dTotal', 'اجمالى'], ['dRemain', 'متبقى'], ['dNotes', 'ملاحظات']]
      .forEach(function (p) { g2.appendChild(th(p[1], 1, 'day', p[0])); });
    [['nWardeya', 'ورديه'], ['nTotal', 'اجمالى'], ['nRemain', 'متبقى'], ['nNotes', 'ملاحظات']]
      .forEach(function (p) { g2.appendChild(th(p[1], 1, 'night', p[0])); });
    g2.appendChild(th('المخزن / الساحة', 1, '', 'store'));
    g2.appendChild(th('شحن/تفريغ', 1, '', 'kind'));
    head.appendChild(g1); head.appendChild(g2);
    buildCols();
  }

  function buildCols() {
    var cg = document.getElementById('cols');
    cg.innerHTML = '';
    var total = 0;
    UIKEYS.forEach(function (k) {
      var w = state.ui.colW[k] || DEFCOL[k] || 80;
      total += w;
      var c = document.createElement('col');
      c.style.width = w + 'px';
      c.setAttribute('data-col', k);
      cg.appendChild(c);
    });
    document.getElementById('grid').style.width = total + 'px';
  }

  /* ================= body ================= */
  function buildBody() {
    var body = document.getElementById('body');
    body.innerHTML = '';
    state.rows.forEach(function (row, i) {
      var tr = el('tr', { 'data-i': i });
      if (state.ui.rowH[i]) tr.style.height = state.ui.rowH[i] + 'px';

      var tdIdx = el('td', { class: 'idx' });
      tdIdx.appendChild(el('span', { class: 'num', text: String(i + 1) }));
      var del = el('button', { class: 'rowdel', type: 'button', title: 'حذف الصف', text: '\u00d7' });
      del.setAttribute('data-del', String(i));
      tdIdx.appendChild(del);
      var rgrip = el('div', { class: 'rgrip', title: 'اسحب لتغيير ارتفاع الصف' });
      rgrip.setAttribute('data-rgrip', String(i));
      tdIdx.appendChild(rgrip);
      tr.appendChild(tdIdx);

      T.COLS.forEach(function (c) {
        if (c.k === 'idx') return;
        var cls = '';
        if (c.k === 'dock') cls = 'dock num';
        else if (NUMKEYS[c.k]) cls = 'num';
        else if (c.k === 'dNotes') cls = 'notes day';
        else if (c.k === 'nNotes') cls = 'notes night';
        else if (c.k === 'store') cls = 'store';
        else if (c.shift === 'day') cls = 'day';
        else if (c.shift === 'night') cls = 'night';
        if (c.calc) {
          var td = el('td', { class: 'calc num', 'data-calc': c.k });
          td.textContent = fmt(RM.valueOf(model(), row, c.k, i + 1), c.fmt);
          tr.appendChild(td);
          return;
        }
        var td2 = el('td', { class: cls });
        var inp;
        if (c.k === 'dNotes' || c.k === 'nNotes') {
          inp = el('textarea', { rows: 2, 'data-k': c.k, placeholder: '' });
        } else if (c.k === 'ship') {
          inp = el('input', { type: 'text', 'data-k': c.k, list: 'shipOptions', placeholder: 'اكتب أو اختار' });
        } else if (NUMKEYS[c.k]) {
          inp = el('input', { type: 'text', inputmode: 'decimal', 'data-k': c.k });
        } else {
          inp = el('input', { type: 'text', 'data-k': c.k });
        }
        inp.value = row[c.k] === undefined || row[c.k] === null ? '' : row[c.k];
        td2.appendChild(inp);
        tr.appendChild(td2);
      });

      var tdKind = el('td', { class: 'kind' });
      var sel = el('select', { 'data-k': 'kind' });
      [['discharge', 'تفريغ'], ['load', 'شحن']].forEach(function (o) {
        var op = el('option', { value: o[0], text: o[1] });
        if ((row.kind || 'discharge') === o[0]) op.selected = true;
        sel.appendChild(op);
      });
      tdKind.appendChild(sel);
      tr.appendChild(tdKind);
      body.appendChild(tr);
    });
    refreshListInfo();
  }

  function fmt(v, f) {
    if (v === '' || v === null || v === undefined) return '';
    if (typeof v === 'number') return RM.fmtNum(v, f || '#,##0');
    return String(v);
  }

  function refreshCalc() {
    var m = model();
    state.rows.forEach(function (row, i) {
      var tr = document.querySelector('tr[data-i="' + i + '"]');
      if (!tr) return;
      ['dRemain', 'nRemain'].forEach(function (k) {
        var td = tr.querySelector('td[data-calc="' + k + '"]');
        if (td) {
          var c = T.COLS.filter(function (x) { return x.k === k; })[0];
          td.textContent = fmt(RM.valueOf(m, row, k, i + 1), c.fmt);
        }
      });
    });
    refreshFoot();
  }

  function refreshFoot() {
    var m = model(), s = RM.totals(m);
    var foot = document.getElementById('foot');
    foot.innerHTML = '';
    function row(label, bucket, has) {
      var tr = el('tr');
      tr.appendChild(el('td', { colspan: 5, text: '' }));
      tr.appendChild(el('td', { class: 'calcnum', text: label === 'اجمالى التفريغ' && s.hasQty ? RM.fmtNum(s.qty, '#,##0') : '' }));
      tr.appendChild(el('td', { colspan: 5, text: label }));
      ['dWardeya', 'dTotal', 'dRemain', 'dNotes', 'nWardeya', 'nTotal', 'nRemain', 'nNotes'].forEach(function (k) {
        var v = '';
        if (k !== 'dNotes' && k !== 'nNotes' && has[k]) v = RM.fmtNum(bucket[k], '0');
        tr.appendChild(el('td', { class: 'calcnum', text: v }));
      });
      tr.appendChild(el('td', { text: '' }));
      tr.appendChild(el('td', { text: '' }));
      foot.appendChild(tr);
    }
    row('اجمالى التفريغ', s.discharge, s.hasDischarge);
    row('اجمالى الشحن', s.load, s.hasLoad);
  }

  /* ================= reference list ================= */
  function norm(s) {
    return String(s === undefined || s === null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function findShip(name) {
    if (!list || !list.rows || !list.rows.length) return -1;
    var n = norm(name);
    if (!n) return -1;
    var ci = list.map.ship;
    for (var i = 0; i < list.rows.length; i++) {
      if (norm(list.rows[i][ci]) === n) return i;
    }
    return -1;
  }

  function fillFromList(i) {
    var row = state.rows[i];
    if (!row) return false;
    var idx = findShip(row.ship);
    if (idx < 0) return false;
    var rec = list.rows[idx], changed = false;
    [['dock', 'dock'], ['company', 'company'], ['cargo', 'cargo'], ['qty', 'qty']].forEach(function (p) {
      var ci = list.map[p[1]];
      if (ci === undefined || ci === null || ci < 0) return;
      var v = rec[ci];
      if (v === undefined || v === null || v === '') return;
      if (String(row[p[0]]) !== String(v)) { row[p[0]] = v; changed = true; }
    });
    if (changed) {
      var tr = document.querySelector('tr[data-i="' + i + '"]');
      if (tr) ['dock', 'company', 'cargo', 'qty'].forEach(function (k) {
        var inp = tr.querySelector('[data-k="' + k + '"]');
        if (inp) inp.value = row[k];
      });
      save();
      refreshCalc();
    }
    return changed;
  }

  function refreshShipOptions() {
    var dl = document.getElementById('shipOptions');
    dl.innerHTML = '';
    if (!list || !list.rows) return;
    var ci = list.map.ship;
    var seen = {};
    list.rows.forEach(function (r) {
      var v = r[ci];
      if (!v) return;
      var k = norm(v);
      if (seen[k]) return;
      seen[k] = 1;
      var o = document.createElement('option');
      o.value = v;
      dl.appendChild(o);
    });
  }

  function renderListPanel() {
    var panel = document.getElementById('listPanel');
    var tb = document.getElementById('listTbl');
    if (!panel || !tb) return;
    tb.innerHTML = '';
    if (!list || !list.rows || !list.rows.length) { panel.hidden = true; return; }
    var m = list.map || {};
    var cols = [
      ['ship', 'إسم الباخرة'], ['company', 'الشركة'], ['cargo', 'البضاعة'],
      ['qty', 'الكمية بالطن'], ['dock', 'رصيف التراكي'], ['section', 'القسم'], ['trip', 'رقم الرحلة']
    ];
    var idx = [];
    var tr = document.createElement('tr');
    cols.forEach(function (c, ci) {
      var i = m[c[0]];
      if (c[0] === 'section') i = list.headers.indexOf('القسم');
      if (c[0] === 'trip') i = list.headers.indexOf('رقم الرحلة');
      idx.push(i);
      var th = document.createElement('th');
      th.className = 'c' + ci;
      th.textContent = c[1];
      tr.appendChild(th);
    });
    tb.appendChild(tr);
    list.rows.forEach(function (row) {
      var r = document.createElement('tr');
      idx.forEach(function (i, ci) {
        var td = document.createElement('td');
        td.className = 'c' + ci;
        var v = i >= 0 ? row[i] : '';
        td.textContent = v === null || v === undefined ? '' : String(v);
        r.appendChild(td);
      });
      tb.appendChild(r);
    });
    var cnt = document.getElementById('listCount');
    if (cnt) cnt.textContent = list.rows.length + ' باخرة';
    panel.hidden = false;
  }

  function refreshListInfo() {
    var box = document.getElementById('listInfo');
    if (!box) return;
    if (list && list.rows && list.rows.length) {
      box.innerHTML = '';
      box.appendChild(el('span', { text: 'قائمة التراكي: ' + list.rows.length + ' باخرة' }));
      var v = el('a', { href: '#', class: 'lnk', text: 'عرض' });
      v.addEventListener('click', function (ev) {
        ev.preventDefault();
        var panel = document.getElementById('listPanel');
        if (!panel) return;
        panel.hidden = !panel.hidden;
        if (!panel.hidden) { renderListPanel(); panel.scrollIntoView({ block: 'nearest' }); }
        refreshListInfo();
      });
      box.appendChild(v);
      var b = el('a', { href: '#', class: 'lnk', text: 'تغيير' });
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        document.getElementById('listFile').click();
      });
      var c = el('a', { href: '#', class: 'lnk danger', text: 'مسح' });
      c.addEventListener('click', function (ev) {
        ev.preventDefault();
        list = null; saveList(); refreshShipOptions(); refreshListInfo();
        var lp = document.getElementById('listPanel');
        if (lp) lp.hidden = true;
        showMsg('اتمسحت القائمة.');
      });
      box.appendChild(b);
      box.appendChild(c);
    } else {
      box.textContent = 'مفيش قائمة محمّلة — ارفع ملف اللجنة وهتظهر البواخر لوحدها.';
    }
  }

  /* ---- file reading: csv, xlsx or committee PDF ---- */
  function ext(name) {
    var m = /\.([a-z0-9]+)$/.exec((name || '').toLowerCase());
    return m ? m[1] : '';
  }

  function readFile(file) {
    var name = file.name || '';
    var e = ext(name);
    if (['xlsx', 'xls', 'csv', 'txt', 'pdf'].indexOf(e) < 0) {
      showMsg('الملف ده (' + (e ? '.' + e : 'بدون امتداد') + ') مش من الأنواع اللي بقراها. ارفع شيت .xlsx أو .csv أو ملف اللجنة .pdf.', true);
      return;
    }
    var fr = new FileReader();
    fr.onerror = function () {
      showMsg('مقدرتش أفتح الملف من الجهاز. جرّب تختاره تاني.', true);
    };
    fr.onload = function () {
      try {
        if (e === 'csv' || e === 'txt') {
          var txt = new TextDecoder('utf-8').decode(new Uint8Array(fr.result));
          if (!txt.trim()) { showMsg('الملف فاضي — مفيش أي بيانات جواه.', true); return; }
          handleParsed(parseCsv(txt));
        } else if (e === 'pdf') {
          readCommitteePdf(fr.result);
        } else {
          readXlsx(fr.result).then(handleParsed).catch(function (err) {
            showMsg('مش عارف أفتح الملف كإكسل (' + (err && err.message ? err.message : 'ملف غير معروف') + '). لو الشيت قديم أو محمي، افتحه على الكمبيوتر واعمله Save As CSV وارفعه.', true);
          });
        }
      } catch (err2) {
        showMsg('حصلت مشكلة وأنا بقرا الملف: ' + (err2 && err2.message ? err2.message : err2), true);
      }
    };
    fr.readAsArrayBuffer(file);
  }

  function readCommitteePdf(buf) {
    if (!window.PdfRows || !window.PdfRead) {
      showMsg('قارئ الـPDF مش محمّل في الصفحة. ارفع شيت .xlsx أو .csv.', true);
      return;
    }
    showMsg('بقرا الـPDF...');
    window.PdfRows.extract(buf).then(function (rows) {
      if (!rows || !rows.length) {
        showMsg('الـPDF مفتوح بس ملقيتش فيه جدول بواخر. لو الملف صورة (سكانر) مش هينفع — لازم يكون PDF من الكمبيوتر.', true);
        return;
      }
      var headers = ['إسم الباخرة', 'الشركة', 'البضاعة', 'الكمية بالطن', 'رصيف التراكي', 'القسم', 'رقم الرحلة'];
      var body = rows.map(function (r) {
        return [r.ship, r.company, r.cargo, r.qty, r.berth, r.section, r.trip];
      });
      applyList(headers, body, 'pdf');
    }).catch(function (err) {
      showMsg('مش عارف أقرا الـPDF ده (' + (err && err.message ? err.message : 'ملف غير معروف') + '). لو الملف صورة أو محمي بكلمة سر مش هينفع.', true);
    });
  }

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    var lines = text.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ''; });
    var delim = ',';
    var head = lines[0] || '';
    if ((head.match(/;/g) || []).length > (head.match(/,/g) || []).length) delim = ';';
    if ((head.match(/\t/g) || []).length > (head.match(/[,;]/g) || []).length) delim = '\t';
    return lines.map(function (line) {
      var out = [], cur = '', q = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (q) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
          else if (ch === '"') q = false;
          else cur += ch;
        } else if (ch === '"') q = true;
        else if (ch === delim) { out.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      out.push(cur.trim());
      return out;
    });
  }

  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    var s = m[1], n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  function readXlsx(buf) {
    return parseZip(new Uint8Array(buf)).then(function (files) {
      var dec = new TextDecoder('utf-8');
      var shared = [];
      if (files['xl/sharedStrings.xml']) {
        var doc = new DOMParser().parseFromString(dec.decode(files['xl/sharedStrings.xml']), 'application/xml');
        var sis = doc.getElementsByTagName('si');
        for (var i = 0; i < sis.length; i++) {
          var ts = sis[i].getElementsByTagName('t'), s = '';
          for (var j = 0; j < ts.length; j++) s += ts[j].textContent;
          shared.push(s);
        }
      }
      var sheetKey = 'xl/worksheets/sheet1.xml';
      if (!files[sheetKey]) {
        var k = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/.*\.xml$/.test(n); })[0];
        if (!k) throw new Error('مفيش شيت جوه الملف');
        sheetKey = k;
      }
      var sdoc = new DOMParser().parseFromString(dec.decode(files[sheetKey]), 'application/xml');
      var rows = [], rnodes = sdoc.getElementsByTagName('row');
      for (var r = 0; r < rnodes.length; r++) {
        var cells = rnodes[r].getElementsByTagName('c'), row = [];
        for (var c = 0; c < cells.length; c++) {
          var ref = cells[c].getAttribute('r'), ci = colIndex(ref);
          var t = cells[c].getAttribute('t'), v = '', txt = '';
          var vn = cells[c].getElementsByTagName('v')[0];
          if (t === 's' && vn) v = shared[+vn.textContent] || '';
          else if (t === 'inlineStr') {
            var isn = cells[c].getElementsByTagName('t');
            for (var q = 0; q < isn.length; q++) txt += isn[q].textContent;
            v = txt;
          } else if (vn) v = vn.textContent;
          if (ci >= 0) row[ci] = v;
        }
        if (row.length) rows.push(row);
      }
      return rows;
    });
  }

  function parseZip(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var eocd = -1;
    for (var i = u8.length - 22; i >= 0 && i > u8.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('الملف مش ZIP صالح');
    var count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    var entries = [], p = cdOff;
    for (var n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), cmtLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var name = new TextDecoder('utf-8').decode(u8.subarray(p + 46, p + 46 + nameLen));
      entries.push({ name: name, method: method, csize: csize, localOff: localOff });
      p += 46 + nameLen + extraLen + cmtLen;
    }
    var jobs = entries.filter(function (e) { return /^xl\/(worksheets\/|sharedStrings)/.test(e.name); });
    return Promise.all(jobs.map(function (e) {
      var lo = e.localOff;
      var nl = dv.getUint16(lo + 26, true), el = dv.getUint16(lo + 28, true);
      var start = lo + 30 + nl + el;
      var data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return Promise.resolve([e.name, data]);
      if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح ده مش بيفك ضغط الملفات، استخدم Chrome أو ارفع CSV');
      var ds = new DecompressionStream('deflate-raw');
      return new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer()
        .then(function (ab) { return [e.name, new Uint8Array(ab)]; });
    })).then(function (pairs) {
      var out = {};
      pairs.forEach(function (p2) { out[p2[0]] = p2[1]; });
      return out;
    });
  }

  /* ---- column mapping ---- */
  var MAPFIELDS = [
    ['ship', 'إسم الباخرة', ['باخرة', 'الباخرة', 'مركب', 'المركب', 'سفينة', 'vessel', 'ship']],
    ['company', 'العميل / الشركة', ['عميل', 'العميل', 'شركة', 'الشركة', 'client', 'customer', 'owner']],
    ['cargo', 'نوع البضاعة', ['بضاعة', 'البضاعة', 'صنف', 'الصنف', 'نوع', 'cargo', 'commodity', 'goods']],
    ['qty', 'الكمية', ['كمية', 'الكمية', 'طن', 'أطنان', 'quantity', 'qty', 'ton', 'tons']],
    ['dock', 'رصيف التراكي', ['رصيف', 'الرصيف', 'تراكي', 'التراكي', 'berth', 'dock']]
  ];

  function guessMap(headers) {
    var map = {};
    MAPFIELDS.forEach(function (f) {
      map[f[0]] = -1;
      for (var i = 0; i < headers.length; i++) {
        var h = norm(headers[i]);
        if (!h) continue;
        for (var k = 0; k < f[2].length; k++) {
          if (h.indexOf(norm(f[2][k])) >= 0) { map[f[0]] = i; return; }
        }
      }
    });
    return map;
  }

  function handleParsed(rows) {
    if (!rows || !rows.length) { showMsg('الملف فاضي — مفيش صفوف جواه.', true); return; }
    var headAt = 0;
    for (var i = 0; i < Math.min(rows.length, 8); i++) {
      var filled = (rows[i] || []).filter(function (c) { return String(c).trim() !== ''; }).length;
      if (filled >= 2) { headAt = i; break; }
    }
    var headers = (rows[headAt] || []).map(function (h) { return String(h || '').trim(); });
    var body = rows.slice(headAt + 1).filter(function (r) {
      return (r || []).some(function (c) { return String(c).trim() !== ''; });
    });
    if (body.length === 0) {
      showMsg('لقيت صف العناوين بس مفيش أي سطر تحته. الملف فاضي.', true);
      return;
    }
    applyList(headers, body, 'file');
  }

  function applyList(headers, body, source) {
    var map = guessMap(headers);
    if (map.ship < 0) {
      showMsg('مفيش عمود فيه أسماء البواخر في الملف — تأكد إن أول صف فيه أسماء الأعمدة.', true);
      return;
    }
    list = { headers: headers, rows: body, map: map, source: source };
    saveList();
    refreshShipOptions();
    renderListPanel();
    refreshListInfo();
    var lp = document.getElementById('listPanel');
    if (lp && !lp.hidden) {
      try { lp.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { lp.scrollIntoView(); }
    }
    var n = body.length;
    var sec = 0;
    if (map.dock >= 0) {
      body.forEach(function (r) { if (String(r[map.dock] || '').trim()) sec++; });
    }
    showMsg('اتقرت ' + n + ' باخرة. اكتب اسم الباخرة في الجدول والباقي هيتلا لوحده.');
  }

  /* ================= calculator ================= */
  function evalExpr(src) {
    var s = String(src).replace(/,/g, '').replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
    var i = 0;
    function ws() { while (i < s.length && /\s/.test(s[i])) i++; }
    function num() {
      ws();
      var st = i;
      while (i < s.length && /[0-9.]/.test(s[i])) i++;
      if (st === i) return NaN;
      return parseFloat(s.slice(st, i));
    }
    function factor() {
      ws();
      if (s[i] === '-') { i++; return -factor(); }
      if (s[i] === '+') { i++; return factor(); }
      if (s[i] === '(') { i++; var v = expr(); ws(); if (s[i] === ')') i++; return v; }
      return num();
    }
    function term() {
      var v = factor();
      for (;;) {
        ws();
        var c = s[i];
        if (c === '*' || c === 'x' || c === '×' || c === '/' || c === '÷') {
          i++;
          var r = factor();
          v = (c === '*' || c === 'x' || c === '×') ? v * r : v / r;
        } else return v;
      }
    }
    function expr() {
      var v = term();
      for (;;) {
        ws();
        var c = s[i];
        if (c === '+' || c === '-') { i++; var r = term(); v = (c === '+') ? v + r : v - r; }
        else return v;
      }
    }
    var val = expr();
    ws();
    if (i < s.length) return NaN;
    return val;
  }

  function fmtCalc(v) {
    if (!isFinite(v)) return '—';
    var r = Math.round(v * 1000) / 1000;
    var neg = r < 0;
    var parts = String(Math.abs(r)).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }

  var tape = [];
  function calcInput() {
    var v = document.getElementById('calcIn').value;
    var out = document.getElementById('calcOut');
    if (!v.trim()) { out.textContent = '0'; return; }
    var r = evalExpr(v);
    out.textContent = isFinite(r) ? fmtCalc(r) : '؟';
  }
  function calcPush() {
    var v = document.getElementById('calcIn').value;
    if (!v.trim()) return;
    var r = evalExpr(v);
    if (!isFinite(r)) { showMsg('المعادلة مش مفهومة.', true); return; }
    tape.unshift({ expr: v, val: fmtCalc(r) });
    tape = tape.slice(0, 8);
    renderTape();
    document.getElementById('calcIn').value = '';
    document.getElementById('calcOut').textContent = '0';
  }
  function renderTape() {
    var ol = document.getElementById('calcTape');
    ol.innerHTML = '';
    tape.forEach(function (t) {
      var li = el('li');
      li.appendChild(el('span', { class: 'expr', text: t.expr }));
      li.appendChild(el('span', { class: 'eq', text: '=' }));
      var b = el('button', { class: 'tapeval', type: 'button', text: t.val, title: 'حط الناتج في الآلة' });
      b.addEventListener('click', function () {
        var inp = document.getElementById('calcIn');
        inp.value = (inp.value ? inp.value + ' + ' : '') + t.val.replace(/,/g, '');
        calcInput();
      });
      li.appendChild(b);
      ol.appendChild(li);
    });
  }

  /* ================= events ================= */
  function onInput(e) {
    var t = e.target;
    if (!t || !t.dataset || !t.dataset.k) return;
    var tr = t.closest('tr');
    if (!tr || !tr.hasAttribute('data-i')) return;
    var i = +tr.getAttribute('data-i');
    var k = t.dataset.k;
    if (k === 'kind') state.rows[i].kind = t.value;
    else state.rows[i][k] = t.value;
    save();
    refreshCalc();
    if (k === 'ship') fillFromList(i);
  }

  var lastDeleted = null;
  function deleteRow(i) {
    if (state.rows.length <= 1) { showMsg('ما ينفعش تمسح آخر صف.', true); return; }
    lastDeleted = { i: i, row: state.rows[i] };
    state.rows.splice(i, 1);
    save();
    buildBody();
    refreshCalc();
    showUndo('اتمسح صف ' + (i + 1) + '.');
  }
  function undoDelete() {
    if (!lastDeleted) return;
    state.rows.splice(lastDeleted.i, 0, lastDeleted.row);
    lastDeleted = null;
    save();
    buildBody();
    refreshCalc();
    showMsg('رجّعت الصف.');
  }

  function addRow() {
    state.rows.push(blankRow());
    save();
    buildBody();
    refreshCalc();
  }

  function showMsg(text, isErr) {
    var m = document.getElementById('msg');
    m.innerHTML = '';
    m.appendChild(el('span', { text: text }));
    m.className = 'msg' + (isErr ? ' err' : '');
    m.hidden = false;
    clearTimeout(showMsg._t);
    showMsg._t = setTimeout(function () { m.hidden = true; }, 6000);
  }
  function showUndo(text) {
    var m = document.getElementById('msg');
    m.innerHTML = '';
    m.appendChild(el('span', { text: text }));
    var b = el('button', { class: 'ghost small', type: 'button', text: 'تراجع' });
    b.addEventListener('click', function () { undoDelete(); m.hidden = true; });
    m.appendChild(b);
    m.className = 'msg';
    m.hidden = false;
    clearTimeout(showMsg._t);
    showMsg._t = setTimeout(function () { m.hidden = true; lastDeleted = null; }, 8000);
  }

  function download(bytes, name, mime) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  function stamp() { return state.date || todayISO(); }

  function doXlsx() {
    try {
      var bytes = window.ReportXlsx.build(model());
      download(bytes, 'بواخر-' + stamp() + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      showMsg('اتنزل ملف الإكسل.');
    } catch (err) { showMsg('حصلت مشكلة في تكوين الإكسل: ' + err.message, true); }
  }
  function doPdf() {
    try {
      var bytes = window.ReportPdf.build(model());
      download(bytes, 'بواخر-' + stamp() + '.pdf', 'application/pdf');
      showMsg('اتنزل ملف الـ PDF.');
    } catch (err) { showMsg('حصلت مشكلة في تكوين الـ PDF: ' + err.message, true); }
  }

  function clearAll() {
    if (!confirm('تمسح كل الصفوف والبيانات؟')) return;
    state.rows = blankRows(5);
    state.date = todayISO();
    document.getElementById('date').value = state.date;
    save();
    buildBody();
    refreshCalc();
  }

  /* ---- resizing ---- */
  var drag = null;
  function startDrag(kind, key, ev) {
    ev.preventDefault();
    var col = document.querySelector('col[data-col="' + key + '"]');
    drag = {
      kind: kind, key: key, x: ev.clientX, y: ev.clientY,
      w: col ? parseInt(col.style.width, 10) || DEFCOL[key] || 80 : 80,
      h: state.ui.rowH[key] || 40
    };
    document.body.classList.add('dragging');
  }
  function onMove(ev) {
    if (!drag) return;
    if (drag.kind === 'col') {
      var w = Math.max(38, drag.w - (ev.clientX - drag.x));
      state.ui.colW[drag.key] = Math.round(w);
      var col = document.querySelector('col[data-col="' + drag.key + '"]');
      if (col) col.style.width = Math.round(w) + 'px';
      var tot = 0;
      UIKEYS.forEach(function (k) { tot += (k === drag.key ? Math.round(w) : (state.ui.colW[k] || DEFCOL[k] || 80)); });
      document.getElementById('grid').style.width = tot + 'px';
    } else {
      var h = Math.max(34, drag.h + (ev.clientY - drag.y));
      state.ui.rowH[drag.key] = Math.round(h);
      var tr = document.querySelector('tr[data-i="' + drag.key + '"]');
      if (tr) tr.style.height = Math.round(h) + 'px';
    }
  }
  function endDrag() {
    if (!drag) return;
    drag = null;
    document.body.classList.remove('dragging');
    save();
  }

  /* ================= boot ================= */
  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('date').value = state.date;
    document.getElementById('sender').value = state.sender || '';
    document.getElementById('date').addEventListener('change', function (e) {
      state.date = e.target.value || todayISO();
      save();
    });
    document.getElementById('sender').addEventListener('input', function (e) {
      state.sender = e.target.value;
      save();
    });

    buildHead();
    buildBody();
    refreshCalc();
    refreshShipOptions();
    refreshListInfo();

    var body = document.getElementById('body');
    body.addEventListener('input', onInput);
    body.addEventListener('change', onInput);
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]');
      if (b) { deleteRow(+b.getAttribute('data-del')); return; }
    });
    document.getElementById('head').addEventListener('mousedown', function (e) {
      var g = e.target.closest('[data-grip]');
      if (g) startDrag('col', g.getAttribute('data-grip'), e);
    });
    body.addEventListener('mousedown', function (e) {
      var g = e.target.closest('[data-rgrip]');
      if (g) startDrag('row', g.getAttribute('data-rgrip'), e);
    });
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', endDrag);

    document.getElementById('addRow').addEventListener('click', addRow);
    document.getElementById('clearAll').addEventListener('click', clearAll);
    document.getElementById('getXlsx').addEventListener('click', doXlsx);
    document.getElementById('getPdf').addEventListener('click', doPdf);

    var hideBtn = document.getElementById('listHide');
    if (hideBtn) hideBtn.addEventListener('click', function () {
      document.getElementById('listPanel').hidden = true;
      refreshListInfo();
    });
    if (list && list.rows && list.rows.length) renderListPanel();
    document.getElementById('listBtn').addEventListener('click', function () {
      document.getElementById('listFile').click();
    });
    document.getElementById('listFile').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) readFile(e.target.files[0]);
      e.target.value = '';
    });

    var ci = document.getElementById('calcIn');
    ci.addEventListener('input', calcInput);
    ci.addEventListener('keydown', function (e) { if (e.key === 'Enter') calcPush(); });
    document.getElementById('calcGo').addEventListener('click', calcPush);
    document.getElementById('calcClear').addEventListener('click', function () {
      tape = []; renderTape(); ci.value = ''; document.getElementById('calcOut').textContent = '0';
    });
  });

  window.__reportApp = {
    state: state, model: model, doXlsx: doXlsx, doPdf: doPdf, evalExpr: evalExpr, fmtCalc: fmtCalc,
    setList: function (l) { list = l; refreshShipOptions(); refreshListInfo(); },
    getList: function () { return list; },
    deleteRow: deleteRow, undoDelete: undoDelete
  };
})();
