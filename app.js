/* UI for the daily report tool: table of ships, saved locally, exports Excel + PDF. */
(function () {
  'use strict';
  var T = window.RT, RM = window.ReportModel;
  var KEY = 'shipReport.v1';
  var NUMKEYS = { qty: 1, merqab: 1, handler: 1, barri: 1, khortoum: 1, soyour: 1, dock: 1, dWardeya: 1, dTotal: 1, nWardeya: 1, nTotal: 1 };
  var TEXTAREA = { dNotes: 1, nNotes: 1, store: 1 };

  function todayISO() {
    var d = new Date();
    var m = ('0' + (d.getMonth() + 1)).slice(-2), day = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function blankRow() {
    var r = { kind: 'discharge' };
    T.COLS.forEach(function (c) { if (c.k !== 'idx') r[c.k] = ''; });
    return r;
  }
  function blankRows(n) { var a = []; for (var i = 0; i < n; i++) a.push(blankRow()); return a; }

  var state = { date: todayISO(), rows: blankRows(5) };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && saved.rows && saved.rows.length) {
        state.date = saved.date || state.date;
        state.rows = saved.rows.map(function (r) {
          var b = blankRow();
          Object.keys(b).forEach(function (k) { if (r[k] !== undefined && r[k] !== null) b[k] = r[k]; });
          return b;
        });
      }
    }
  } catch (e) { /* ignore a broken store */ }

  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    }, 250);
  }

  function model() {
    return { date: state.date, rows: state.rows.slice() };
  }

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }

  /* ---------- header ---------- */
  function buildHead() {
    var head = document.getElementById('head');
    head.innerHTML = '';
    var g1 = el('tr', { class: 'groups' });
    var g2 = el('tr');
    function th(text, span, cls) {
      var a = { text: text };
      if (span > 1) a.colspan = span;
      if (cls) a.class = cls;
      return el('th', a);
    }
    // right-to-left order, same as the printed report
    g1.appendChild(th('', 1)); g1.appendChild(th('', 1)); g1.appendChild(th('', 1));
    g1.appendChild(th('', 1)); g1.appendChild(th('', 1)); g1.appendChild(th('', 1));
    g1.appendChild(th('عدد الأوناش/ الشفاطات / السيور', 5));
    g1.appendChild(th('نهاري', 4, 'day'));
    g1.appendChild(th('ليلي', 4, 'night'));
    g1.appendChild(th('', 2));
    g2.appendChild(th('م', 1));
    g2.appendChild(th('رصيف التراكي', 1));
    g2.appendChild(th('إسم الباخرة', 1));
    g2.appendChild(th('الشركة', 1));
    g2.appendChild(th('البضاعة', 1));
    g2.appendChild(th('الكمية بالطن', 1));
    ['مركب', 'هاندلر', 'برى', 'خرطوم', 'سيور'].forEach(function (t) { g2.appendChild(th(t, 1)); });
    ['ورديه', 'اجمالى', 'متبقى', 'ملاحظات'].forEach(function (t) { g2.appendChild(th(t, 1, 'day')); });
    ['ورديه', 'اجمالى', 'متبقى', 'ملاحظات'].forEach(function (t) { g2.appendChild(th(t, 1, 'night')); });
    g2.appendChild(th('المخزن / الساحة', 1));
    g2.appendChild(th('شحن/تفريغ', 1));
    head.appendChild(g1); head.appendChild(g2);
  }

  /* ---------- body ---------- */
  function buildBody() {
    var body = document.getElementById('body');
    body.innerHTML = '';
    state.rows.forEach(function (row, i) {
      var tr = el('tr', { 'data-i': i });
      var tdIdx = el('td', { class: 'idx' });
      tdIdx.appendChild(el('span', { class: 'num', text: String(i + 1) }));
      var del = el('button', { class: 'rowdel', type: 'button', title: 'حذف الصف', text: '\u00d7' });
      del.setAttribute('data-del', i);
      tdIdx.appendChild(del);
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
          inp = el('textarea', { rows: 2, 'data-k': c.k, placeholder: 'ملاحظات' });
        } else if (NUMKEYS[c.k]) {
          inp = el('input', { type: 'text', inputmode: 'decimal', 'data-k': c.k });
        } else {
          inp = el('input', { type: 'text', 'data-k': c.k });
        }
        inp.value = row[c.k] === undefined || row[c.k] === null ? '' : row[c.k];
        td2.appendChild(inp);
        tr.appendChild(td2);
      });
      // discharge / load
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

  /* ---------- events ---------- */
  function onInput(e) {
    var t = e.target;
    if (!t || !t.dataset || !t.dataset.k) return;
    var tr = t.closest('tr');
    if (!tr) return;
    var i = +tr.getAttribute('data-i');
    var k = t.dataset.k;
    if (k === 'kind') state.rows[i].kind = t.value;
    else state.rows[i][k] = t.value;
    save();
    refreshCalc();
  }

  function addRow() {
    state.rows.push(blankRow());
    save();
    buildBody();
    refreshCalc();
  }

  function showMsg(text, isErr) {
    var m = document.getElementById('msg');
    m.textContent = text;
    m.className = 'msg' + (isErr ? ' err' : '');
    m.hidden = false;
    clearTimeout(showMsg._t);
    showMsg._t = setTimeout(function () { m.hidden = true; }, 6000);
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

  function stamp() {
    return (state.date || todayISO()).replace(/-/g, '-');
  }

  function doXlsx() {
    try {
      var bytes = window.ReportXlsx.build(model());
      download(bytes, 'بواخر-' + stamp() + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      showMsg('اتنزل ملف الإكسل.');
    } catch (err) {
      showMsg('حصلت مشكلة في تكوين الإكسل: ' + err.message, true);
      throw err;
    }
  }

  function doPdf() {
    try {
      var bytes = window.ReportPdf.build(model());
      download(bytes, 'بواخر-' + stamp() + '.pdf', 'application/pdf');
      showMsg('اتنزل ملف الـ PDF.');
    } catch (err) {
      showMsg('حصلت مشكلة في تكوين الـ PDF: ' + err.message, true);
      throw err;
    }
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

  /* ---------- boot ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('date').value = state.date;
    document.getElementById('date').addEventListener('change', function (e) {
      state.date = e.target.value || todayISO();
      save();
    });
    buildHead();
    buildBody();
    refreshCalc();
    document.getElementById('body').addEventListener('input', onInput);
    document.getElementById('body').addEventListener('change', onInput);
    document.getElementById('body').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]');
      if (!b) return;
      var i = +b.getAttribute('data-del');
      if (state.rows.length <= 1) return;
      state.rows.splice(i, 1);
      save();
      buildBody();
      refreshCalc();
    });
    document.getElementById('addRow').addEventListener('click', addRow);
    document.getElementById('clearAll').addEventListener('click', clearAll);
    document.getElementById('getXlsx').addEventListener('click', doXlsx);
    document.getElementById('getPdf').addEventListener('click', doPdf);
  });

  // for the offline test harness
  window.__reportApp = { state: state, model: model, doXlsx: doXlsx, doPdf: doPdf };
})();
