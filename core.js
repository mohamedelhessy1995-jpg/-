/* core.js - Arabic joining table, report template, shared model helpers. */
/* ======================== arabic-table.js ======================== */
/* Arabic presentation forms table (generated from Unicode data) */
(function(root){
root.ARABIC_FORMS={"1569": ["U", "0xfe80", "", "", ""], "1570": ["R", "0xfe81", "0xfe82", "", ""], "1571": ["R", "0xfe83", "0xfe84", "", ""], "1572": ["R", "0xfe85", "0xfe86", "", ""], "1573": ["R", "0xfe87", "0xfe88", "", ""], "1574": ["D", "0xfe89", "0xfe8a", "0xfe8b", "0xfe8c"], "1575": ["R", "0xfe8d", "0xfe8e", "", ""], "1576": ["D", "0xfe8f", "0xfe90", "0xfe91", "0xfe92"], "1577": ["R", "0xfe93", "0xfe94", "", ""], "1578": ["D", "0xfe95", "0xfe96", "0xfe97", "0xfe98"], "1579": ["D", "0xfe99", "0xfe9a", "0xfe9b", "0xfe9c"], "1580": ["D", "0xfe9d", "0xfe9e", "0xfe9f", "0xfea0"], "1581": ["D", "0xfea1", "0xfea2", "0xfea3", "0xfea4"], "1582": ["D", "0xfea5", "0xfea6", "0xfea7", "0xfea8"], "1583": ["R", "0xfea9", "0xfeaa", "", ""], "1584": ["R", "0xfeab", "0xfeac", "", ""], "1585": ["R", "0xfead", "0xfeae", "", ""], "1586": ["R", "0xfeaf", "0xfeb0", "", ""], "1587": ["D", "0xfeb1", "0xfeb2", "0xfeb3", "0xfeb4"], "1588": ["D", "0xfeb5", "0xfeb6", "0xfeb7", "0xfeb8"], "1589": ["D", "0xfeb9", "0xfeba", "0xfebb", "0xfebc"], "1590": ["D", "0xfebd", "0xfebe", "0xfebf", "0xfec0"], "1591": ["D", "0xfec1", "0xfec2", "0xfec3", "0xfec4"], "1592": ["D", "0xfec5", "0xfec6", "0xfec7", "0xfec8"], "1593": ["D", "0xfec9", "0xfeca", "0xfecb", "0xfecc"], "1594": ["D", "0xfecd", "0xfece", "0xfecf", "0xfed0"], "1601": ["D", "0xfed1", "0xfed2", "0xfed3", "0xfed4"], "1602": ["D", "0xfed5", "0xfed6", "0xfed7", "0xfed8"], "1603": ["D", "0xfed9", "0xfeda", "0xfedb", "0xfedc"], "1604": ["D", "0xfedd", "0xfede", "0xfedf", "0xfee0"], "1605": ["D", "0xfee1", "0xfee2", "0xfee3", "0xfee4"], "1606": ["D", "0xfee5", "0xfee6", "0xfee7", "0xfee8"], "1607": ["D", "0xfee9", "0xfeea", "0xfeeb", "0xfeec"], "1608": ["R", "0xfeed", "0xfeee", "", ""], "1609": ["R", "0xfeef", "0xfef0", "", ""], "1610": ["D", "0xfef1", "0xfef2", "0xfef3", "0xfef4"]};
root.LAM_ALEF={"1570": ["0xfef5", "0xfef6"], "1571": ["0xfef7", "0xfef8"], "1573": ["0xfef9", "0xfefa"], "1575": ["0xfefb", "0xfefc"]};
})(typeof window!=='undefined'?window:globalThis);

/* ======================== template.js ======================== */
/* Shared layout spec for the daily report «بواخر / الكميات المشحونة والمفرغة».
   Geometry copied from the workbook he sent (report-sample.xlsx, Sheet1). */
(function (root) {
  var T = {};

  T.HEADER = {
    company: "سيسكوترانس للوجستيات المتطورة ش.م.م",
    sector: "قطـــــــاع الموانـــــــــــــــــــيء",
    dept: "إدارة التشـــــــغيـــــــــــــــــــل",
    title: " بواخر/ الكميات المشحونة و المفرغة ",
    dateLabel: "التـاريــخ",
    totalDischarge: "اجمالى التفريغ",
    totalLoad: "اجمالى الشحن",
    h_m: "م",
    h_dock: "رصيف التراكي",
    h_ship: "إسم الباخرة ",
    h_company: "الشركة",
    h_cargo: "البضاعة",
    h_qty: "الكمية بالطن",
    h_eq: "عدد الأوناش/ الشفاطات / السيور",
    h_day: "نهاري",
    h_nightLabel: '',
    h_store: "المخزن / الساحة",
    h_wardeya: "ورديه ",
    h_total: "اجمالى",
    h_remain: "متبقى",
    h_notes: "ملاحظات",
    h_eq1: "مركب",
    h_eq2: "هاندلر",
    h_eq3: "برى",
    h_eq4: "خرطوم",
    h_eq5: "سيور"
  };

  /* Column order in the workbook (A..T). Widths are the workbook's column widths. */
  T.COLS = [
    { k: 'idx',      xl: 'A', w: 26.90234375, head: 'م',                          fs: 72, fmt: '0' },
    { k: 'dock',     xl: 'B', w: 54.34765625, head: 'رصيف التراكي',               fs: 72, fmt: '@' },
    { k: 'ship',     xl: 'C', w: 105.46484375, head: 'إسم الباخرة ',              fs: 72 },
    { k: 'company',  xl: 'D', w: 94.97234375, head: 'الشركة',                     fs: 72 },
    { k: 'cargo',    xl: 'E', w: 90.66796875, head: 'البضاعة',                    fs: 72 },
    { k: 'qty',      xl: 'F', w: 72.37109375, head: 'الكمية بالطن',               fs: 72, fmt: '#,##0' },
    { k: 'merqab',   xl: 'G', w: 19.37109375, head: 'مركب',                       fs: 72, fmt: '#,##0' },
    { k: 'handler',  xl: 'H', w: 19.37109375, head: 'هاندلر',                     fs: 72, fmt: '#,##0' },
    { k: 'barri',    xl: 'I', w: 21.5234375,  head: 'برى',                        fs: 72, fmt: '#,##0' },
    { k: 'khortoum', xl: 'J', w: 18.5625,     head: 'خرطوم',                      fs: 72, fmt: '#,##0' },
    { k: 'soyour',   xl: 'K', w: 25.69140625, head: 'سيور',                       fs: 72, fmt: '#,##0' },
    { k: 'dWardeya', xl: 'L', w: 78.96484375, head: 'ورديه ',                     fs: 72, fmt: '#,##0', shift: 'day' },
    { k: 'dTotal',   xl: 'M', w: 79.3671875,  head: 'اجمالى',                     fs: 72, fmt: '#,##0', shift: 'day' },
    { k: 'dRemain',  xl: 'N', w: 68.60546875, head: 'متبقى',                      fs: 72, fmt: '#,##0', shift: 'day', calc: true },
    { k: 'dNotes',   xl: 'O', w: 121.87890625, head: 'ملاحظات',                   fs: 48, fmt: '0',     shift: 'day' },
    { k: 'nWardeya', xl: 'P', w: 66.3203125,  head: 'ورديه ',                     fs: 72, fmt: '0',     shift: 'night' },
    { k: 'nTotal',   xl: 'Q', w: 76.00390625, head: 'اجمالى',                     fs: 72, fmt: '0',     shift: 'night' },
    { k: 'nRemain',  xl: 'R', w: 80.98046875, head: 'متبقى',                      fs: 72, fmt: '0',     shift: 'night', calc: true },
    { k: 'nNotes',   xl: 'S', w: 89.1875,     head: 'ملاحظات',                    fs: 36, fmt: '0',     shift: 'night' },
    { k: 'store',    xl: 'T', w: 60.53515625, head: 'المخزن / الساحة',            fs: 72, fmt: '0' }
  ];

  /* Row heights (points) of the fixed block, as in the workbook. */
  T.H = { 1: 89.25, 2: 89.25, 3: 53.25, 4: 107.25, 5: 90.75, 6: 60.75, 7: 60.75, data: 367.15, tot1: 120.75, tot2: 121.5 };

  T.FIRST_DATA_ROW = 8;

  /* Excel column width -> pixels (Calibri 11 metric), then points. */
  T.colPx = function (w) { return Math.round(w * 7) + 5; };
  T.colPt = function (w) { return T.colPx(w) * 0.75; };

  root.RT = T;
})(typeof window !== 'undefined' ? window : globalThis);

/* ======================== model.js ======================== */
/* Shared report model: field values, totals, number formatting, row height.
   Used by both the PDF and the XLSX writers. */
(function (root) {
  'use strict';
  var M = {};

  M.num = function (v) {
    if (v === null || v === undefined || v === '') return null;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : null;
  };

  M.NUMERIC = ['qty', 'merqab', 'handler', 'barri', 'khortoum', 'soyour', 'dWardeya', 'dTotal', 'nWardeya', 'nTotal', 'dock'];
  M.SUMKEYS = ['dWardeya', 'dTotal', 'dRemain', 'nWardeya', 'nTotal', 'nRemain'];

  M.valueOf = function (model, row, key, idx) {
    if (!row) return '';
    if (key === 'idx') return idx;
    if (key === 'dRemain') {
      var q = M.num(row.qty), t = M.num(row.dTotal);
      return (q !== null && t !== null) ? q - t : '';
    }
    if (key === 'nRemain') {
      var q2 = M.num(row.qty), t2 = M.num(row.nTotal);
      return (q2 !== null && t2 !== null) ? q2 - t2 : '';
    }
    var v = row[key];
    if (v === undefined || v === null) return '';
    if (M.NUMERIC.indexOf(key) >= 0) { var nv = M.num(v); return nv === null ? '' : nv; }
    return v;
  };

  /* rows that carry any content (blank template lines are not printed) */
  M.filledRows = function (model) {
    return (model.rows || []).filter(function (r) {
      return Object.keys(r).some(function (k) {
        return k !== 'kind' && r[k] !== '' && r[k] !== null && r[k] !== undefined;
      });
    });
  };

  M.totals = function (model) {
    var rows = model.rows || [];
    var d = {}, l = {}, hd = {}, hl = {}, qty = 0, hasQty = false;
    M.SUMKEYS.forEach(function (k) { d[k] = 0; l[k] = 0; hd[k] = false; hl[k] = false; });
    rows.forEach(function (row, i) {
      var q = M.num(row.qty); if (q !== null) { qty += q; hasQty = true; }
      var bucket = row.kind === 'load' ? l : d;
      var has = row.kind === 'load' ? hl : hd;
      M.SUMKEYS.forEach(function (k) {
        var raw;
        if (k === 'dRemain') raw = (row.qty !== undefined && row.dTotal !== undefined) ? 1 : '';
        else if (k === 'nRemain') raw = (row.qty !== undefined && row.nTotal !== undefined) ? 1 : '';
        else raw = row[k];
        if (raw === '' || raw === null || raw === undefined) return;
        var v = M.num(M.valueOf(model, row, k, i + 1));
        if (v !== null) { bucket[k] += v; has[k] = true; }
      });
    });
    return { qty: qty, hasQty: hasQty, discharge: d, load: l, hasDischarge: hd, hasLoad: hl };
  };

  M.fmtNum = function (v, fmt) {
    if (v === null || v === undefined || v === '') return '';
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    if (!isFinite(n)) return String(v);
    var neg = n < 0, r = Math.round(Math.abs(n)), s = String(r);
    if (fmt === '#,##0') s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  };

  /* Height (workbook points) of one data row: his template uses 367.15 and grows
     only when a note needs more lines. */
  M.dataRowHeight = function (model) {
    var T = root.RT, base = T.H.data, need = base;
    var charsPerLine = { idx: 9, dock: 9, ship: 15, company: 14, cargo: 13, qty: 9, merqab: 3, handler: 3, barri: 3, khortoum: 3, soyour: 3, dWardeya: 9, dTotal: 9, dRemain: 9, dNotes: 26, nWardeya: 9, nTotal: 9, nRemain: 9, nNotes: 26, store: 9 };
    (model.rows || []).forEach(function (row, i) {
      T.COLS.forEach(function (c) {
        var v = M.valueOf(model, row, c.k, i + 1);
        if (v === '' || v === null || v === undefined) return;
        var parts = String(v).split('\n'), lines = 0;
        var cpl = charsPerLine[c.k] || 10;
        parts.forEach(function (p) { lines += Math.max(1, Math.ceil(p.length / cpl)); });
        var h = lines * c.fs * 1.35 + 6;
        if (h > need) need = h;
      });
    });
    return Math.max(base, need);
  };

  root.ReportModel = M;
})(typeof window !== 'undefined' ? window : globalThis);
