/* GST (company details, classifications, GSTR-1, GSTR-3B, HSN, JSON), order reports, tax analysis and invoice printing. */
'use strict';

const gstOff = () => !(App.books && App.books.gstOn());
const GST_OFF_MSG = 'Turn on "Enable Goods and Services Tax (GST)" in Company Features (F11)';
const ordersOff = () => !(App.books && App.books.d.features.orderProcessing && App.books.d.features.maintainInventory);
const ORD_OFF_MSG = 'Turn on "Enable order processing" in Company Features (F11)';
const pctText = bp => (bp / 100).toString().replace(/\.0+$/, '') + '%';
const sgstLabel = () => (App.books && App.books.companyStateIsUT() ? 'UTGST' : 'SGST');
const stateItems = () => LK.GST_STATES.map(([c, n]) => ({ label: c + '-' + n }));

/* ---------------------------------------------------------------- table overlay (Tax Analysis and other read-only tables) */
function showTable(opts) {
  return new Promise(res => {
    const table = h('table', { class: 'rt' }, h('thead', null, h('tr', null, opts.columns.map(c => h('th', { class: c.cls || '', style: c.w ? { width: c.w } : null, text: c.label })))),
      h('tbody', null, opts.rows.map(r => h('tr', { class: r.cls || '' }, r.cells.map((c, i) => h('td', { class: opts.columns[i] && opts.columns[i].cls || '', text: c }))))));
    const notes = (opts.notes || []).filter(Boolean).map(n => h('div', { class: 'tbl-note' + (/^!/.test(n) ? ' err' : ''), text: n.replace(/^!/, '') }));
    const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog wide' }, h('div', { class: 'd-title', text: opts.title }),
      h('div', { class: 'd-body tbl' }, opts.head ? h('div', { class: 'tbl-head', text: opts.head }) : null, table, notes),
      h('div', { class: 'd-keys' }, h('span', null, h('b', null, 'Esc'), ' Close')))) };
    o.onKey = k => { if (k === 'Escape' || k === 'Enter' || k === 'Ctrl+O') { Overlay.pop(o); res(); } return true; };
    o.el.addEventListener('mousedown', e => { if (e.target === o.el) { Overlay.pop(o); res(); } });
    Overlay.push(o);
  });
}

/** Ctrl+O in voucher entry: how GST was worked out for the voucher being entered. */
function taxAnalysis(g, title) {
  if (!g) { Toast.show('GST does not apply to this voucher'); return; }
  const SG = sgstLabel();
  const rows = g.rows.map(r => ({ cells: [r.hsn || '-', r.desc, r.taxability === 'Taxable' ? pctText(r.bp) + (r.cessRate ? ' + ' + pctText(r.cessRate) + ' cess' : '') : r.taxability,
    R.amt(r.txval), R.amt(r.iamt), R.amt(r.camt), R.amt(r.samt), R.amt(r.csamt)] }));
  const t = g.rows.reduce((s, r) => { s.txval += r.txval; s.i += r.iamt; s.c += r.camt; s.s += r.samt; s.cs += r.csamt; return s; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0 });
  rows.push({ cls: 'total', cells: ['', 'Total', '', R.amt(t.txval), R.amt(t.i), R.amt(t.c), R.amt(t.s), R.amt(t.cs)] });
  const head = [g.flow === 'out' ? 'Outward supply' : 'Inward supply', g.inter ? 'Inter-state (IGST)' : 'Intra-state (CGST + ' + SG + ')',
    'Place of supply: ' + LK.stateLabel(g.pos), 'Party: ' + (g.party || '-') + (g.gstin ? ' (' + g.gstin + ')' : '') + ' · ' + g.regType].join('   ·   ');
  const notes = [];
  if (g.rcm) notes.push('Reverse charge: the tax above is payable by you (shown in GSTR-3B 3.1(d)) and is not charged on the invoice.');
  if (g.zero) notes.push('Zero-rated supply (' + g.zero + ')' + (g.zero.endsWith('WOPAY') || g.zero === 'SEWOP' ? ' under LUT/bond: no IGST.' : ' with payment of IGST.'));
  if (g.status !== 'none' && !g.rcm) {
    const ch = g.charged, ex = g.expected || g.computed;
    notes.push('Charged on this voucher: IGST ' + LK.fmtAmount(ch.i) + ' · CGST ' + LK.fmtAmount(ch.c) + ' · ' + SG + ' ' + LK.fmtAmount(ch.s) + ' · Cess ' + LK.fmtAmount(ch.cs)
      + '   (computed: ' + LK.fmtAmount(ex.i) + ' · ' + LK.fmtAmount(ex.c) + ' · ' + LK.fmtAmount(ex.s) + ' · ' + LK.fmtAmount(ex.cs) + ')');
  }
  for (const x of g.issues || []) notes.push((x.level === 'error' ? '!' : '') + (x.level === 'error' ? 'Problem: ' : 'Note: ') + x.msg);
  return showTable({ title: title || 'Tax Analysis', head, notes,
    columns: [{ label: 'HSN/SAC', w: '90px' }, { label: 'Description' }, { label: 'Rate', w: '110px' }, { label: 'Taxable Value', cls: 'amt', w: '120px' }, { label: 'IGST', cls: 'amt', w: '100px' },
      { label: 'CGST', cls: 'amt', w: '100px' }, { label: SG, cls: 'amt', w: '100px' }, { label: 'Cess', cls: 'amt', w: '90px' }], rows });
}

/* ---------------------------------------------------------------- company GST details and classifications */
function gstDetailsForm(opts) {
  opts = opts || {};
  const b = App.books; const g = b.companyGst();
  const yn = x => x ? 'Yes' : 'No';
  const have = b.gstTaxLedgers();
  const missing = Object.values(have).some(x => !x);
  return new FormScreen('GST Details', {
    heading: 'GST Details', subtitle: b.company.name + (b.company.state ? ' · ' + b.company.state : ''), labelWidth: '260px', kind: 'GST details',
    values: { state: b.company.state || '', regType: g.regType || 'Regular', gstin: g.gstin || '', from: g.from || b.company.booksFrom, periodicity: g.periodicity || 'Monthly',
      lut: yn(g.lut), lutNo: g.lutNo || '', lutFrom: g.lutFrom || b.company.fyStart, lutTo: g.lutTo || LK.addDaysISO(LK.addYears ? LK.addYears(b.company.fyStart, 1) : b.company.fyStart, -1),
      tradeName: g.tradeName || '', createLedgers: yn(missing) },
    fields: [
      { key: 'state', label: 'State', type: 'select', required: true, list: stateList, help: 'Company state decides CGST/SGST (same state) or IGST (other states)' },
      { key: 'regType', label: 'Registration type', type: 'select', required: true, list: () => ({ title: 'Registration Types', items: [{ label: 'Regular' }, { label: 'Composition' }] }) },
      { key: 'gstin', label: 'GSTIN/UIN', type: 'text', cls: 'short', help: '15 characters; the check digit is verified' },
      { key: 'from', label: 'Applicable from', type: 'date', cls: 'short' },
      { key: 'tradeName', label: 'Trade name (for invoices)', type: 'text' },
      { key: 'periodicity', label: 'Periodicity of GSTR-1', type: 'select', list: () => ({ title: 'Periodicity', items: [{ label: 'Monthly' }, { label: 'Quarterly' }] }) },
      { key: 'lut', label: 'Exports and SEZ supplies under LUT/Bond', type: 'yesno', col: 'right', sect: 'Exports', visible: v => v.regType === 'Regular' },
      { key: 'lutNo', label: 'LUT/Bond number', type: 'text', col: 'right', cls: 'short', visible: v => v.regType === 'Regular' && v.lut === 'Yes' },
      { key: 'lutFrom', label: 'Valid from', type: 'date', col: 'right', cls: 'short', visible: v => v.regType === 'Regular' && v.lut === 'Yes' },
      { key: 'lutTo', label: 'Valid to', type: 'date', col: 'right', cls: 'short', visible: v => v.regType === 'Regular' && v.lut === 'Yes' },
      { key: 'createLedgers', label: 'Create IGST, CGST, ' + (LK.GST_RULES.utStates.includes(LK.stateCode(b.company.state)) ? 'UTGST' : 'SGST') + ' and Cess ledgers', type: 'yesno', col: 'right', sect: 'Tax ledgers',
        help: missing ? 'Created under Duties & Taxes where missing' : 'All tax ledgers exist' }
    ],
    onAccept: async v => {
      if (v.state && v.state !== b.company.state) b.alterCompany({ state: v.state });
      b.setCompanyGst({ regType: v.regType, gstin: (v.gstin || '').toUpperCase(), from: v.from, periodicity: v.periodicity, lut: v.lut, lutNo: v.lutNo, lutFrom: v.lutFrom, lutTo: v.lutTo, tradeName: v.tradeName });
      if (v.createLedgers) b.ensureGstLedgers();
      await App.persist(); Toast.show('GST details saved');
      return true;
    },
    after: () => { App.pop(); if (opts.onDone) opts.onDone(); }
  });
}

function gstClassForm(id, opts) {
  opts = opts || {};
  const b = App.books; const c = id ? b.gstClass(id) : null;
  return new FormScreen(c ? 'GST Classification Alteration' : 'GST Classification Creation', {
    heading: c ? 'GST Classification Alteration' : 'GST Classification Creation', kind: 'GST classification', labelWidth: '210px',
    values: c ? { name: c.name, hsn: c.hsn, desc: c.desc, type: c.type, taxability: c.taxability, rate: c.rate / 100, cessRate: c.cessRate / 100, cessPerUnit: c.cessPerUnit }
      : { name: opts.name || '', type: 'Goods', taxability: 'Taxable', rate: 18 },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'hsn', label: 'HSN/SAC', type: 'text', cls: 'short', help: '4, 6 or 8 digits; SAC codes start with 99' },
      { key: 'desc', label: 'Description', type: 'text' },
      { key: 'type', label: 'Type of supply', type: 'select', list: () => ({ title: 'Type of Supply', items: [{ label: 'Goods' }, { label: 'Services' }] }) },
      { key: 'taxability', label: 'Taxability', type: 'select', required: true, list: () => ({ title: 'Taxability', items: LK.GST_TAXABILITY.map(x => ({ label: x })) }) },
      { key: 'rate', label: 'GST rate (%)', type: 'number', cls: 'short', showZero: true, visible: v => v.taxability === 'Taxable', help: 'Integrated tax rate; CGST and SGST are half each' },
      { key: 'cessRate', label: 'Cess (% of value)', type: 'number', cls: 'short', visible: v => v.taxability === 'Taxable' },
      { key: 'cessPerUnit', label: 'Cess per unit', type: 'amount', cls: 'short', visible: v => v.taxability === 'Taxable' }
    ],
    onAccept: v => {
      const f = { name: v.name, hsn: v.hsn, desc: v.desc, type: v.type, taxability: v.taxability, rate: Math.round((v.rate || 0) * 100), cessRate: Math.round((v.cessRate || 0) * 100), cessPerUnit: v.cessPerUnit || 0 };
      const rc = LK.gstRateCheck(f.rate, App.date()); if (f.taxability === 'Taxable' && rc.warn) Toast.show(rc.warn);
      const res = c ? b.alterGstClass(c.id, f) : b.createGstClass(f);
      App.persist(); Toast.show((c ? 'GST classification altered: ' : 'GST classification created: ') + res.name); return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: c ? () => { b.deleteGstClass(c.id); App.persist(); } : null
  });
}

/** Text describing an item's GST rate history, e.g. "12% till 21-Sep-2025 · 18% from 22-Sep-2025". */
function gstHistoryText(hist) {
  if (!hist || !hist.length) return '';
  return hist.map((h, i) => {
    const r = h.taxability === 'Taxable' ? pctText(h.rate) + (h.cessRate ? ' + cess ' + pctText(h.cessRate) : '') : h.taxability;
    const next = hist[i + 1];
    if (next) return r + (h.from ? ' from ' + LK.fmtDate(h.from) : '') + ' till ' + LK.fmtDate(LK.addDaysISO(next.from, -1));
    return r + (h.from ? ' from ' + LK.fmtDate(h.from) : '');
  }).join(' · ');
}

/* ---------------------------------------------------------------- GST reports */
const GSTCOLS = () => [{ label: 'Particulars' }, { label: 'Voucher Count', cls: 'num', w: '90px' }, { label: 'Taxable Amount', cls: 'amt', w: '130px' }, { label: 'IGST', cls: 'amt', w: '110px' },
  { label: 'CGST', cls: 'amt', w: '110px' }, { label: sgstLabel(), cls: 'amt', w: '110px' }, { label: 'Cess', cls: 'amt', w: '90px' }, { label: 'Tax Amount', cls: 'amt', w: '120px' }, { label: 'Invoice Amount', cls: 'amt', w: '130px' }];
const gstPeriodDefault = () => App.books.gstPeriod(App.date());
function gstSub(res) {
  const b = App.books; const g = b.companyGst();
  return [g.gstin ? 'GSTIN ' + g.gstin : 'GSTIN not set', b.company.state].filter(Boolean).join(' · ') + (res && res.warnings && res.warnings.length ? '  ·  ' + res.warnings.join(' · ') : '');
}
function countRows(res, from, to, title, ncols) {
  const pad = (label, n, extra) => Object.assign({ cells: [label, String(n)].concat(Array(ncols - 2).fill('')) }, extra);
  return [
    pad('Total number of vouchers for the period', res.counts.total, { key: 'c-total', drill: () => App.push(Reports.dayBook({ title: 'Vouchers', period: { from, to } })) }),
    pad('Included in return', res.counts.included, { key: 'c-inc', drill: () => App.push(Reports.gstVouchers(title + ': Included', { from, to }, g => g && g.status === 'ok' && (title !== 'GSTR-1' || g.flow === 'out'))) }),
    pad('Not relevant for this return', res.counts.notRelevant, { key: 'c-nr', drill: () => App.push(Reports.gstVouchers(title + ': Not Relevant', { from, to }, g => !g || g.status === 'none' || (title === 'GSTR-1' && g.flow !== 'out'), true)) }),
    pad('Incomplete/Mismatch in information (to be resolved)', res.counts.uncertain, { key: 'c-unc', cls: res.counts.uncertain ? 'warn' : '', drill: () => App.push(Reports.gstUncertain({ from, to }, title)) })
  ];
}
function gstJsonButtons(kind) {
  return rs => [{ key: 'Ctrl+E', label: 'Export JSON', run: () => Actions.exportGstJson(kind, rs.period) },
    { key: 'Alt+R', label: 'Recompute GST', run: async () => { const n = App.books.refreshGst(); await App.persist(); Toast.show('GST details recomputed for ' + n + ' voucher(s)'); rs.rebuild(); } }];
}

Object.assign(Reports, {
  gstr1(period) {
    const rs = new ReportScreen('GSTR-1', {
      periodMode: 'period', period: period || gstPeriodDefault(), detailable: false,
      sub: s => gstSub(s.res) + (s.opts.nature ? '  ·  Nature View' : '  ·  Return View'),
      buttons: s => [{ key: 'F5', label: s.opts.nature ? 'Return View' : 'Nature View', run: () => { s.opts.nature = !s.opts.nature; s.rebuild(); } }].concat(gstJsonButtons('gstr1')(s)),
      build: s => {
        const b = App.books; const { from, to } = s.period;
        const res = b.gstr1(from, to); s.res = res; s.gstJson = 'gstr1';
        const rows = countRows(res, from, to, 'GSTR-1', 9);
        rows.push({ key: 'b0', cls: 'blank', cells: ['', '', '', '', '', '', '', '', ''] });
        if (!s.opts.nature) {
          rows.push({ key: 'h-p', cls: 'head', cells: ['Particulars', '', '', '', '', '', '', '', ''] });
          for (const r of res.summary) rows.push({ key: 's-' + r.key, ind: 1, cells: [r.label, r.count ? String(r.count) : '', R.amt(r.txval), R.amt(r.i), R.amt(r.c), R.amt(r.s), R.amt(r.cs), R.amt(r.tax), R.amt(r.value)],
            drill: () => App.push(Reports.gstr1Section(r.key, s.period)) });
          rows.push({ key: 't', cls: 'total', cells: ['Total', '', R.amt(res.total.txval), R.amt(res.total.i), R.amt(res.total.c), R.amt(res.total.s), R.amt(res.total.cs), R.amt(res.total.tax), R.amt(res.total.value)] });
        } else {
          rows.push({ key: 'h-n', cls: 'head', cells: ['Nature of transaction', '', '', '', '', '', '', '', ''] });
          for (const n of gstNature(from, to)) rows.push({ key: 'n-' + n.label, ind: 1, cells: [n.label, String(n.ids.size), R.amt(n.txval), R.amt(n.i), R.amt(n.c), R.amt(n.s), R.amt(n.cs), R.amt(n.i + n.c + n.s + n.cs), ''],
            drill: () => App.push(Reports.gstVouchers('GSTR-1: ' + n.label, s.period, (g, v) => n.ids.has(v.id))) });
        }
        rows.push({ key: 'b1', cls: 'blank', cells: ['', '', '', '', '', '', '', '', ''] });
        const hs = res.hsn.b2b.concat(res.hsn.b2c).reduce((t, x) => { t.txval += x.txval; t.i += x.iamt; t.c += x.camt; t.s += x.samt; t.cs += x.csamt; return t; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0 });
        rows.push({ key: 'hsn', cells: ['HSN/SAC Summary - 12', String(res.hsn.b2b.length + res.hsn.b2c.length), R.amt(hs.txval), R.amt(hs.i), R.amt(hs.c), R.amt(hs.s), R.amt(hs.cs), R.amt(hs.i + hs.c + hs.s + hs.cs), ''],
          drill: () => App.push(Reports.gstHsn(s.period)) });
        rows.push({ key: 'docs', cells: ['Document Summary - 13', String(res.docs.reduce((a, d) => a + d.total, 0)), '', '', '', '', '', '', ''], drill: () => App.push(Reports.gstDocs(s.period)) });
        return { type: 'table', columns: GSTCOLS(), rows };
      }
    });
    return rs;
  },
  gstr1Section(key, period) {
    return new ReportScreen('GSTR-1', {
      periodMode: 'period', period, detailable: false, voucherRows: true,
      build: s => {
        const b = App.books; const res = b.gstr1(s.period.from, s.period.to); const sec = res.sections[key];
        const SG = sgstLabel();
        const rows = sec.list.map(r => {
          const t = r.tot || { txval: 0, i: 0, c: 0, s: 0, cs: 0 }; const v = b.voucher(r.id); const k = r.sign || 1;
          return { key: 'v' + r.id, voucherId: r.id, cells: [LK.fmtDate(r.date), r.party || '', r.gstin || '', v ? b.vtype(v.typeId).name : '', r.no, LK.stateLabel(r.pos || ''),
            R.amt(k * t.txval), R.amt(k * t.i), R.amt(k * t.c), R.amt(k * t.s), R.amt(k * t.cs), R.amt(k * r.value)] };
        });
        const T = sec.tot;
        return { title: 'GSTR-1: ' + sec.label, type: 'table', rows, empty: 'No vouchers in this section for the period.',
          columns: [{ label: 'Date', w: '84px' }, { label: 'Particulars' }, { label: 'GSTIN/UIN', w: '140px' }, { label: 'Vch Type', w: '100px' }, { label: 'Vch No.', w: '60px', cls: 'num' }, { label: 'Place of Supply', w: '130px' },
            { label: 'Taxable', cls: 'amt', w: '110px' }, { label: 'IGST', cls: 'amt', w: '95px' }, { label: 'CGST', cls: 'amt', w: '95px' }, { label: SG, cls: 'amt', w: '95px' }, { label: 'Cess', cls: 'amt', w: '80px' }, { label: 'Invoice Value', cls: 'amt', w: '120px' }],
          foot: rows.length ? [{ cells: ['', 'Total (' + rows.length + ')', '', '', '', '', R.amt(T.txval), R.amt(T.i), R.amt(T.c), R.amt(T.s), R.amt(T.cs), R.amt(sec.value)] }] : [] };
      }
    });
  },
  /** Vouchers whose GST details satisfy `pred(g, v)`. */
  gstVouchers(title, period, pred, all) {
    return new ReportScreen(title, {
      periodMode: 'period', period, detailable: false, voucherRows: true,
      build: s => {
        const b = App.books; const SG = sgstLabel(); const rows = [];
        for (const { v, t, g } of b.gstVouchers(s.period.from, s.period.to)) {
          if (!pred(g, v)) continue;
          const tot = g && g.rows ? g.rows.reduce((a, r) => { a.txval += r.txval; a.i += r.iamt; a.c += r.camt; a.s += r.samt; a.cs += r.csamt; return a; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0 }) : null;
          const party = g ? g.party : b.dayBookLine(v).ledger;
          rows.push({ key: 'v' + v.id, voucherId: v.id, cls: v.cancelled ? 'cancelled' : '', cells: [LK.fmtDate(v.date), (party || '') + (v.cancelled ? ' (cancelled)' : ''), t.name, String(v.number),
            tot ? R.amt(tot.txval) : '', tot ? R.amt(tot.i) : '', tot ? R.amt(tot.c) : '', tot ? R.amt(tot.s) : '', tot ? R.amt(tot.cs) : '', all && !g ? 'GST not applicable' : (g ? R.amt(g.value) : '')] });
        }
        return { type: 'table', rows, empty: 'No vouchers.',
          columns: [{ label: 'Date', w: '84px' }, { label: 'Particulars' }, { label: 'Vch Type', w: '120px' }, { label: 'Vch No.', w: '60px', cls: 'num' }, { label: 'Taxable', cls: 'amt', w: '110px' },
            { label: 'IGST', cls: 'amt', w: '95px' }, { label: 'CGST', cls: 'amt', w: '95px' }, { label: SG, cls: 'amt', w: '95px' }, { label: 'Cess', cls: 'amt', w: '80px' }, { label: 'Value', cls: 'amt', w: '130px' }] };
      }
    });
  },
  gstUncertain(period, which) {
    return new ReportScreen('Uncertain Transactions', {
      periodMode: 'period', period, detailable: false, voucherRows: true,
      sub: () => (which || 'GST') + ' · open a voucher (Enter) to correct it; Alt+R recomputes GST details after master changes',
      buttons: s => [{ key: 'Alt+R', label: 'Recompute GST', run: async () => { const b = App.books; const ids = (s.ids || []); const n = b.refreshGst(ids); await App.persist(); Toast.show('Recomputed ' + n + ' voucher(s)'); s.rebuild(); } }],
      build: s => {
        const b = App.books; const res = which === 'GSTR-3B' ? b.gstr3b(s.period.from, s.period.to) : b.gstr1(s.period.from, s.period.to);
        s.ids = res.uncertain.map(u => u.id);
        const rows = [];
        for (const u of res.uncertain) {
          rows.push({ key: 'v' + u.id, voucherId: u.id, cells: [LK.fmtDate(u.date), u.party || '', u.type, u.no, R.amt(u.value)] });
          u.issues.forEach((x, i) => rows.push({ key: 'i' + u.id + '-' + i, cls: 'narr', cells: ['', x.msg, '', '', ''] }));
        }
        return { title: 'Uncertain Transactions (' + (which || 'GST') + ')', type: 'table', rows, empty: 'No uncertain transactions. All vouchers have complete GST details.',
          columns: [{ label: 'Date', w: '84px' }, { label: 'Particulars / Problem' }, { label: 'Vch Type', w: '130px' }, { label: 'Vch No.', w: '70px', cls: 'num' }, { label: 'Value', cls: 'amt', w: '140px' }] };
      }
    });
  },
  gstHsn(period) {
    return new ReportScreen('HSN/SAC Summary', {
      periodMode: 'period', period: period || gstPeriodDefault(), detailable: false,
      sub: () => 'Outward supplies (GSTR-1 table 12)',
      build: s => {
        const b = App.books; const res = b.gstr1(s.period.from, s.period.to); const rows = [];
        const add = (title, list) => {
          rows.push({ key: 'h' + title, cls: 'head', cells: [title, '', '', '', '', '', '', '', '', '', ''] });
          list.forEach((x, i) => rows.push({ key: title + i, ind: 1, cells: [x.hsn || '(not set)', x.desc || '', x.uqc, x.uqc === 'NA' ? '' : (x.qty / LK.QTY_UNIT).toString(), x.rt + '%', R.amt(x.txval), R.amt(x.iamt), R.amt(x.camt), R.amt(x.samt), R.amt(x.csamt), R.amt(x.iamt + x.camt + x.samt + x.csamt)] }));
          if (!list.length) rows.push({ key: title + 'none', cls: 'narr', cells: ['', 'None', '', '', '', '', '', '', '', '', ''] });
        };
        add('B2B (registered recipients)', res.hsn.b2b); add('B2C (unregistered recipients)', res.hsn.b2c);
        return { type: 'table', rows, columns: [{ label: 'HSN/SAC', w: '100px' }, { label: 'Description' }, { label: 'UQC', w: '60px' }, { label: 'Quantity', cls: 'amt', w: '90px' }, { label: 'Rate', cls: 'num', w: '60px' },
          { label: 'Taxable', cls: 'amt', w: '110px' }, { label: 'IGST', cls: 'amt', w: '95px' }, { label: 'CGST', cls: 'amt', w: '95px' }, { label: sgstLabel(), cls: 'amt', w: '95px' }, { label: 'Cess', cls: 'amt', w: '80px' }, { label: 'Total Tax', cls: 'amt', w: '110px' }] };
      }
    });
  },
  gstDocs(period) {
    return new ReportScreen('Document Summary', {
      periodMode: 'period', period: period || gstPeriodDefault(), detailable: false, sub: () => 'GSTR-1 table 13',
      build: s => {
        const res = App.books.gstr1(s.period.from, s.period.to);
        const rows = res.docs.map((d, i) => ({ key: 'd' + i, cells: [d.label, d.typeName, d.from, d.to, String(d.total), String(d.cancel), String(d.net)] }));
        return { type: 'table', rows, empty: 'No outward documents in this period.', columns: [{ label: 'Nature of document' }, { label: 'Voucher Type', w: '160px' }, { label: 'From', w: '80px', cls: 'num' }, { label: 'To', w: '80px', cls: 'num' },
          { label: 'Total', w: '80px', cls: 'num' }, { label: 'Cancelled', w: '90px', cls: 'num' }, { label: 'Net Issued', w: '90px', cls: 'num' }] };
      }
    });
  },
  gstr3b(period) {
    return new ReportScreen('GSTR-3B', {
      periodMode: 'period', period: period || gstPeriodDefault(), detailable: false,
      sub: s => gstSub(s.res),
      buttons: gstJsonButtons('gstr3b'),
      build: s => {
        const b = App.books; const { from, to } = s.period; const res = b.gstr3b(from, to); s.res = res; s.gstJson = 'gstr3b';
        const SG = sgstLabel();
        const cols = [{ label: 'Particulars' }, { label: 'Taxable Value', cls: 'amt', w: '140px' }, { label: 'IGST', cls: 'amt', w: '120px' }, { label: 'CGST', cls: 'amt', w: '120px' }, { label: SG, cls: 'amt', w: '120px' }, { label: 'Cess', cls: 'amt', w: '100px' }];
        const rows = countRows(res, from, to, 'GSTR-3B', 6);
        const head = (k, t) => rows.push({ key: k, cls: 'head', cells: [t, '', '', '', '', ''] });
        const blank = k => rows.push({ key: k, cls: 'blank', cells: ['', '', '', '', '', ''] });
        const line = (k, label, x, pred, opts) => {
          opts = opts || {};
          rows.push({ key: k, ind: opts.ind || 1, cls: opts.cls || '', cells: [label, opts.noTx ? '' : R.amt(x.txval), R.amt(x.i), R.amt(x.c), R.amt(x.s), R.amt(x.cs)],
            drill: pred ? () => App.push(Reports.gstVouchers('GSTR-3B: ' + label, s.period, pred)) : null });
        };
        const hasRows = (g, f) => g && g.status === 'ok' && g.rows.some(f);
        blank('b0'); head('h31', '3.1 Tax on outward and reverse charge inward supplies');
        line('a', '(a) Outward taxable supplies (other than zero rated, nil rated and exempted)', res.t31.a, g => g && g.status === 'ok' && g.flow === 'out' && !g.zero && hasRows(g, r => r.taxability === 'Taxable'));
        line('b', '(b) Outward taxable supplies (zero rated)', res.t31.b, g => g && g.status === 'ok' && g.flow === 'out' && !!g.zero);
        line('c', '(c) Other outward supplies (nil rated, exempted)', res.t31.c, g => g && g.flow === 'out' && hasRows(g, r => r.taxability === 'Nil Rated' || r.taxability === 'Exempt'));
        line('d', '(d) Inward supplies (liable to reverse charge)', res.t31.d, g => g && g.status === 'ok' && g.flow === 'in' && g.rcm);
        line('e', '(e) Non-GST outward supplies', res.t31.e, g => g && g.flow === 'out' && hasRows(g, r => r.taxability === 'Non-GST'));
        blank('b1'); head('h32', '3.2 Inter-state supplies to unregistered persons, composition taxpayers and UIN holders');
        const pos = (list, label) => {
          const t = list.reduce((a, x) => { a.txval += x.txval; a.i += x.iamt; return a; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0 });
          line('32' + label, label, t, null);
          list.forEach(x => rows.push({ key: '32' + label + x.pos, ind: 2, cls: 'sub', cells: [LK.stateLabel(x.pos), R.amt(x.txval), R.amt(x.iamt), '', '', ''] }));
        };
        pos(res.t32.unreg, 'Supplies made to unregistered persons'); pos(res.t32.comp, 'Supplies made to composition taxable persons');
        blank('b2'); head('h4', '4 Eligible ITC');
        const t4 = res.t4; const inn = (g, f) => g && g.status === 'ok' && g.flow === 'in' && g.itc && f(g);
        rows.push({ key: '4a', ind: 1, cls: 'sub', cells: ['(A) ITC available (whether in full or part)', '', '', '', '', ''] });
        line('a1', '(1) Import of goods', t4.a1, g => inn(g, x => x.importGoods), { ind: 2, noTx: true });
        line('a2', '(2) Import of services', t4.a2, g => inn(g, x => x.importServices), { ind: 2, noTx: true });
        line('a3', '(3) Inward supplies liable to reverse charge (other than 1 & 2)', t4.a3, g => inn(g, x => x.rcm && !x.importServices), { ind: 2, noTx: true });
        line('a4', '(4) Inward supplies from ISD', t4.a4, null, { ind: 2, noTx: true });
        line('a5', '(5) All other ITC', t4.a5, g => inn(g, x => !x.rcm && !x.importGoods), { ind: 2, noTx: true });
        rows.push({ key: '4b', ind: 1, cls: 'sub', cells: ['(B) ITC reversed', '', '', '', '', ''] });
        line('b1', '(1) As per rules 38, 42 & 43 of CGST Rules and section 17(5)', t4.b1, g => inn(g, x => x.rows.some(r => r.inelig)), { ind: 2, noTx: true });
        line('b2', '(2) Others', t4.b2, null, { ind: 2, noTx: true });
        line('c4', '(C) Net ITC available (A) - (B)', t4.c, null, { noTx: true, cls: 'total' });
        rows.push({ key: '4d', ind: 1, cls: 'sub', cells: ['(D) Other details', '', '', '', '', ''] });
        line('d1', '(1) ITC reclaimed which was reversed under Table 4(B)(2) in earlier tax period', t4.d1, null, { ind: 2, noTx: true });
        line('d2', '(2) Ineligible ITC under section 16(4) & ITC restricted due to PoS rules', t4.d2, null, { ind: 2, noTx: true });
        blank('b3'); head('h5', '5 Values of exempt, nil-rated and non-GST inward supplies');
        const in5 = g => g && g.status === 'ok' && g.flow === 'in';
        rows.push({ key: '5a', ind: 1, cells: ['From a supplier under composition scheme, exempt and nil rated supply — inter-state', R.amt(res.t5.gst.inter), '', '', '', ''], drill: () => App.push(Reports.gstVouchers('GSTR-3B: Table 5', s.period, in5)) });
        rows.push({ key: '5b', ind: 1, cells: ['From a supplier under composition scheme, exempt and nil rated supply — intra-state', R.amt(res.t5.gst.intra), '', '', '', ''], drill: () => App.push(Reports.gstVouchers('GSTR-3B: Table 5', s.period, in5)) });
        rows.push({ key: '5c', ind: 1, cells: ['Non-GST supply — inter-state', R.amt(res.t5.nongst.inter), '', '', '', ''] });
        rows.push({ key: '5d', ind: 1, cells: ['Non-GST supply — intra-state', R.amt(res.t5.nongst.intra), '', '', '', ''] });
        blank('b4'); head('h6', '6.1 Payment of tax');
        const P = res.t61;
        const r6 = (k, label, x, cls) => rows.push({ key: k, ind: 1, cls: cls || '', cells: [label, '', R.amt(x.i), R.amt(x.c), R.amt(x.s), R.amt(x.cs)] });
        r6('p0', 'Tax payable (other than reverse charge)', P.liab);
        r6('p1', 'Paid through ITC — Integrated Tax', { i: P.paid.i.i, c: P.paid.i.c, s: P.paid.i.s, cs: 0 });
        r6('p2', 'Paid through ITC — Central Tax', { i: P.paid.c.i, c: P.paid.c.c, s: 0, cs: 0 });
        r6('p3', 'Paid through ITC — State/UT Tax', { i: P.paid.s.i, c: 0, s: P.paid.s.s, cs: 0 });
        r6('p4', 'Paid through ITC — Cess', { i: 0, c: 0, s: 0, cs: P.paid.cs.cs });
        r6('p5', 'Tax paid in cash (other than reverse charge)', P.cash, 'total');
        r6('p6', 'Tax paid in cash (reverse charge)', P.rcm, 'total');
        r6('p7', 'Balance ITC carried forward', P.carry);
        rows.push({ key: 'p8', cls: 'narr', cells: ['Total cash payment: ' + LK.fmtAmount(P.cashTotal) + '   ·   ITC set-off follows Rule 88A (IGST credit first)', '', '', '', '', ''] });
        return { type: 'table', columns: cols, rows };
      }
    });
  },

  // ---------------------------------------------------------------- orders
  ordersOutstanding(side, period) {
    const title = side === 'sale' ? 'Sales Orders Outstanding' : 'Purchase Orders Outstanding';
    return new ReportScreen(title, {
      periodMode: 'asOn', period, detailable: true,
      sub: s => (s.detailed ? 'Item-wise' : 'Order-wise') + ' · Enter opens the order · Alt+L closes or reopens it',
      buttons: s => [{ key: 'Alt+L', label: 'Close Order', run: async () => {
        const r = s.curRow(); const id = r && (r.orderId || r.voucherId); if (!id) { Toast.show('Select an order'); return; }
        const b = App.books; const o = b.voucher(id);
        const closing = !o.orderClosed;
        if (!(await Dialog.confirm((closing ? 'Close ' : 'Reopen ') + b.voucherLabel(o) + '?' + (closing ? '\nIts pending quantities will no longer be shown as outstanding.' : ''), closing ? 'Close Order' : 'Reopen Order'))) return;
        b.closeOrder(id, closing); await App.persist(); Toast.show(closing ? 'Order closed' : 'Order reopened'); s.rebuild();
      } }],
      build: s => {
        const b = App.books; const asOf = s.period.to;
        const list = b.ordersOutstanding(side, asOf);
        const name = id => (b.ledger(id) || {}).name || '';
        const rows = []; let total = 0;
        if (s.detailed) {
          for (const r of list) {
            const it = b.item(r.itemId); total += r.value;
            rows.push({ key: r.orderId + r.itemId, voucherId: r.orderId, orderId: r.orderId, cls: r.overdue ? 'warn' : '', cells: [LK.fmtDate(r.date), r.orderNo, name(r.partyId), it ? it.name : '?', b.fmtQty(r.ordered, it && it.unitId),
              b.fmtQty(r.pending, it && it.unitId), LK.fmtAmount(r.rate), R.amt(r.value), LK.fmtDate(r.due), r.overdue ? r.overdue + ' days' : ''] });
          }
          return { type: 'table', rows, empty: 'No pending orders.', foot: rows.length ? [{ cells: ['', '', 'Total', '', '', '', '', R.amt(total), '', ''] }] : [],
            columns: [{ label: 'Date', w: '84px' }, { label: 'Order No.', w: '90px' }, { label: 'Party' }, { label: 'Item', w: '200px' }, { label: 'Ordered', cls: 'amt', w: '100px' },
              { label: 'Pending', cls: 'amt', w: '100px' }, { label: 'Rate', cls: 'amt', w: '100px' }, { label: 'Pending Value', cls: 'amt', w: '120px' }, { label: 'Due on', w: '84px' }, { label: 'Overdue by', w: '90px' }] };
        }
        const by = new Map();
        for (const r of list) { const x = by.get(r.orderId) || { r, lines: 0, value: 0, overdue: 0 }; x.lines++; x.value += r.value; x.overdue = Math.max(x.overdue, r.overdue); by.set(r.orderId, x); }
        for (const [id, x] of by) {
          total += x.value; const o = b.voucher(id);
          rows.push({ key: id, voucherId: id, orderId: id, cls: x.overdue ? 'warn' : '', cells: [LK.fmtDate(x.r.date), x.r.orderNo, name(x.r.partyId), b.orderStatus(o, asOf), String(x.lines), R.amt(x.value), LK.fmtDate(x.r.due), x.overdue ? x.overdue + ' days' : ''] });
        }
        return { type: 'table', rows, empty: 'No pending orders.', foot: rows.length ? [{ cells: ['', '', 'Total', '', '', R.amt(total), '', ''] }] : [],
          columns: [{ label: 'Date', w: '84px' }, { label: 'Order No.', w: '90px' }, { label: 'Party' }, { label: 'Status', w: '130px' }, { label: 'Items', cls: 'num', w: '60px' },
            { label: 'Pending Value', cls: 'amt', w: '130px' }, { label: 'Due on', w: '84px' }, { label: 'Overdue by', w: '90px' }] };
      }
    });
  }
});

/** GSTR-1 nature view: outward vouchers grouped by the kind of supply. */
function gstNature(from, to) {
  const b = App.books; const m = new Map();
  const add = (label, v, g, r) => { const x = m.get(label) || { label, ids: new Set(), txval: 0, i: 0, c: 0, s: 0, cs: 0 }; x.ids.add(v.id); x.txval += g.sign * r.txval; x.i += g.sign * r.iamt; x.c += g.sign * r.camt; x.s += g.sign * r.samt; x.cs += g.sign * r.csamt; m.set(label, x); };
  for (const { v, g } of b.gstVouchers(from, to)) {
    if (!g || g.status !== 'ok' || g.flow !== 'out') continue;
    for (const r of g.rows) {
      let label;
      if (g.doc === 'cn') label = 'Sales Returns (Credit Notes)';
      else if (g.doc === 'dn') label = 'Debit Notes (outward)';
      else if (g.overseas) label = g.zero === 'WOPAY' ? 'Exports - LUT/Bond' : 'Exports - Taxable';
      else if (g.sez) label = g.zero === 'SEWOP' ? 'Sales to SEZ - LUT/Bond' : 'Sales to SEZ - Taxable';
      else label = r.taxability === 'Taxable' ? (g.inter ? 'Sales Taxable - Inter-state' : 'Sales Taxable - Intra-state') : 'Sales ' + r.taxability;
      add(label, v, g, r);
    }
  }
  return [...m.values()].sort((a, b2) => a.label.localeCompare(b2.label));
}

function gstReportsMenu() {
  return new MenuScreen('GST Reports', { menuTitle: 'GST Reports', sections: () => [{ items: [
    { label: 'GSTR-1', mn: '1', run: () => App.push(Reports.gstr1()) },
    { label: 'GSTR-3B', mn: '3', run: () => App.push(Reports.gstr3b()) },
    { label: 'HSN/SAC Summary', mn: 'H', run: () => App.push(Reports.gstHsn()) },
    { label: 'Document Summary', mn: 'D', run: () => App.push(Reports.gstDocs()) },
    { label: 'Uncertain Transactions (GSTR-1)', mn: 'U', run: () => App.push(Reports.gstUncertain(gstPeriodDefault(), 'GSTR-1')) },
    { label: 'Uncertain Transactions (GSTR-3B)', mn: 'N', run: () => App.push(Reports.gstUncertain(gstPeriodDefault(), 'GSTR-3B')) },
    { label: 'GST Details (company)', mn: 'G', run: () => Actions.gstDetails() }] }] });
}

/* ---------------------------------------------------------------- invoice printing */
const COPY_LABELS = ['Original for Recipient', 'Duplicate for Transporter', 'Triplicate for Supplier'];
class InvoicePrintScreen extends Screen {
  constructor(voucherId) { super('Voucher Printing'); this.vid = voucherId; }
  get b() { return App.books; }
  cfg() { const d = this.b.d; d.printCfg = d.printCfg || { copies: 1, declaration: 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.' }; return d.printCfg; }
  mount() { this.root = h('div', { class: 'inv-wrap' }); this.el.appendChild(this.root); }
  show() { this.render(); App.chrome(); }
  title_() {
    const b = this.b; const v = b.voucher(this.vid); const t = b.vtype(v.typeId); const g = b.gstOn() ? b.gstInfo(v) : null;
    if (t.base === 'Sales' && g && g.status !== 'none') {
      const taxable = g.rows.some(r => r.taxability === 'Taxable') && !g.composition;
      return taxable ? 'Tax Invoice' : 'Bill of Supply';
    }
    if (t.base === 'Sales') return 'Invoice';
    return t.base;
  }
  render() {
    const b = this.b; const v = b.voucher(this.vid);
    this.root.innerHTML = '';
    if (!v) { this.root.appendChild(h('div', { class: 'empty-note', text: 'Voucher not found.' })); return; }
    const n = Math.max(1, Math.min(3, this.cfg().copies || 1));
    for (let i = 0; i < n; i++) this.root.appendChild(this.sheet(v, n > 1 || this.title_() === 'Tax Invoice' ? COPY_LABELS[i] : ''));
  }
  sheet(v, copyLabel) {
    const b = this.b; const co = b.company; const cg = b.companyGst(); const t = b.vtype(v.typeId); const base = LK.BASE_BY_NAME[t.base];
    const g = b.gstOn() ? b.gstInfo(v) : null; const gst = g && g.status !== 'none';
    const party = v.partyId ? b.ledger(v.partyId) : (g && g.partyId ? b.ledger(g.partyId) : null);
    const shipTo = v.shipToId ? b.ledger(v.shipToId) : null;
    const SG = sgstLabel();
    const addr = (l, label) => {
      if (!l) return h('div', { class: 'inv-party' }, h('div', { class: 'lbl', text: label }), h('div', { text: '-' }));
      return h('div', { class: 'inv-party' }, h('div', { class: 'lbl', text: label }), h('div', { class: 'nm', text: l.mailingName || l.name }),
        l.address ? h('div', { text: l.address }) : null, l.gstin ? h('div', null, 'GSTIN/UIN: ', h('b', null, l.gstin)) : null,
        l.state ? h('div', { text: 'State Name: ' + l.state + (LK.stateCode(l.state) ? ', Code: ' + LK.stateCode(l.state) : '') }) : null);
    };
    const coBlock = h('div', { class: 'inv-co' }, co.logo ? h('img', { class: 'inv-logo', src: co.logo, alt: '' }) : null,
      h('div', null, h('div', { class: 'nm', text: cg.tradeName || co.mailingName || co.name }), co.address ? h('div', { text: co.address }) : null,
        cg.gstin ? h('div', null, 'GSTIN/UIN: ', h('b', null, cg.gstin)) : null,
        co.state ? h('div', { text: 'State Name: ' + co.state + (LK.stateCode(co.state) ? ', Code: ' + LK.stateCode(co.state) : '') }) : null,
        [co.phone || co.mobile ? 'Phone: ' + (co.phone || co.mobile) : '', co.email ? 'E-mail: ' + co.email : ''].filter(Boolean).length ? h('div', { text: [co.phone || co.mobile ? 'Phone: ' + (co.phone || co.mobile) : '', co.email ? 'E-mail: ' + co.email : ''].filter(Boolean).join('  ·  ') }) : null));
    const orders = (v.orderIds || []).map(id => b.voucher(id)).filter(Boolean).map(o => b.orderNo(o)).join(', ');
    const meta = [['Invoice No.', (t.abbr ? '' : '') + String(v.number)], ['Dated', LK.fmtDateLong(v.date)], v.ref ? [base.ref || 'Reference', v.ref] : null, orders ? ['Buyer\'s Order No.', orders] : null,
      v.dueDate ? ['Due on', LK.fmtDateLong(v.dueDate)] : null, gst ? ['Place of Supply', LK.stateLabel(g.pos)] : null, gst && g.rcm ? ['Reverse Charge', 'Yes'] : (gst ? ['Reverse Charge', 'No'] : null),
      gst && g.zero ? ['Supply', (g.overseas ? 'Export' : 'SEZ') + (g.zero === 'WOPAY' || g.zero === 'SEWOP' ? ' under LUT' + (cg.lutNo ? ' ' + cg.lutNo : '') : ' with IGST')] : null].filter(Boolean);
    const metaTbl = h('table', { class: 'inv-meta' }, h('tbody', null, meta.map(([k, x]) => h('tr', null, h('td', { class: 'k', text: k }), h('td', { class: 'v', text: x })))));
    // particulars
    const items = (v.items || []).filter(x => x.dir !== 'phys');
    const hs = base.header === 'Dr' ? 1 : -1;
    const disc = items.some(x => x.discBp);
    const head = ['Sl', 'Description of ' + (items.length ? 'Goods' : 'Services / Particulars'), 'HSN/SAC', 'Quantity', 'Rate', 'per'].concat(disc ? ['Disc %'] : []).concat(['Amount']);
    const body = [];
    let sl = 0;
    if (items.length) {
      for (const x of items) {
        const it = b.item(x.itemId); const det = gst ? b.itemGstAt(x.itemId, v.date) : null; const u = it && b.unit(it.unitId);
        body.push([String(++sl), it ? it.name : '?', (det && det.hsn) || (it && it.hsn) || '', b.fmtQty(x.qty, it && it.unitId), LK.fmtAmount(x.rate), u ? u.symbol : ''].concat(disc ? [x.discBp ? (x.discBp / 100) + '%' : ''] : []).concat([LK.fmtAmount(x.amount)]));
      }
      const extras = v.entries.filter(e => e.ledgerId !== v.partyId && e.ledgerId !== v.allocLedgerId);
      for (const e of extras) body.push({ extra: true, cells: ['', (b.ledger(e.ledgerId) || {}).name || '', '', '', '', ''].concat(disc ? [''] : []).concat([LK.fmtAmount(-hs * e.amount)]) });
    } else {
      const pe = v.entries.find(e => e.ledgerId === (party && party.id)) || v.entries[0];
      const ps = pe ? Math.sign(pe.amount) : hs;
      for (const e of v.entries) {
        if (e === pe) continue;
        const l = b.ledger(e.ledgerId); const tax = b.gstOn() && b.taxHead(e.ledgerId); const det = gst && !tax ? b.ledgerGstAt(e.ledgerId, v.date) : null;
        if (tax) body.push({ extra: true, cells: ['', l.name, '', '', '', ''].concat([LK.fmtAmount(-ps * e.amount)]) });
        else body.push([String(++sl), l ? l.name : '?', (det && det.hsn) || '', '', '', ''].concat([LK.fmtAmount(-ps * e.amount)]));
      }
    }
    const total = b.voucherTotal(v);
    const units = new Set(items.map(x => (b.item(x.itemId) || {}).unitId));
    const qtyTot = items.length && units.size === 1 ? b.fmtQty(items.reduce((s, x) => s + x.qty, 0), [...units][0]) : '';
    const totalRow = ['', 'Total', '', qtyTot, '', ''].concat(disc ? [''] : []).concat([(co.currencySymbol || '₹') + ' ' + LK.fmtAmount(total)]);
    const numCols = new Set([3, 4, head.length - 1].concat(disc ? [6] : []));
    const itemTbl = h('table', { class: 'inv-items' }, h('thead', null, h('tr', null, head.map((x, i) => h('th', { class: numCols.has(i) ? 'amt' : '', text: x })))),
      h('tbody', null, body.map(r => { const cells = r.extra ? r.cells : r; return h('tr', { class: r.extra ? 'extra' : '' }, cells.map((c, i) => h('td', { class: (numCols.has(i) ? 'amt' : '') + (r.extra && i === 1 ? ' rt' : ''), text: c }))); }),
        h('tr', { class: 'filler' }, head.map(() => h('td')))),
      h('tfoot', null, h('tr', null, totalRow.map((c, i) => h('td', { class: numCols.has(i) ? 'amt' : '', text: c })))));
    const words = h('div', { class: 'inv-words' }, h('span', { class: 'lbl', text: 'Amount Chargeable (in words)' }), h('div', { class: 'w', text: LK.amountInWords(total, co.currencyName && co.currencyName !== 'INR' ? co.currencyName : 'Indian Rupees') }));
    // tax summary by HSN
    let taxTbl = null, taxWords = null;
    if (gst && g.rows.some(r => r.iamt || r.camt || r.samt || r.csamt)) {
      const m = new Map();
      for (const r of g.rows) { const k = (r.hsn || '-') + '|' + r.rt; const x = m.get(k) || { hsn: r.hsn, rt: r.rt, txval: 0, i: 0, c: 0, s: 0, cs: 0 }; x.txval += r.txval; x.i += r.iamt; x.c += r.camt; x.s += r.samt; x.cs += r.csamt; m.set(k, x); }
      const list = [...m.values()]; const T = list.reduce((a, x) => { a.txval += x.txval; a.i += x.i; a.c += x.c; a.s += x.s; a.cs += x.cs; return a; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0 });
      const cess = T.cs !== 0;
      const hd = g.inter ? ['HSN/SAC', 'Taxable Value', 'IGST Rate', 'IGST Amount'] : ['HSN/SAC', 'Taxable Value', 'CGST Rate', 'CGST Amount', SG + ' Rate', SG + ' Amount'];
      if (cess) hd.push('Cess'); hd.push('Total Tax Amount');
      const rowOf = x => (g.inter ? [x.hsn || '-', LK.fmtAmount(x.txval), x.rt + '%', LK.fmtAmount(x.i)] : [x.hsn || '-', LK.fmtAmount(x.txval), (x.rt / 2) + '%', LK.fmtAmount(x.c), (x.rt / 2) + '%', LK.fmtAmount(x.s)])
        .concat(cess ? [LK.fmtAmount(x.cs)] : []).concat([LK.fmtAmount(x.i + x.c + x.s + x.cs)]);
      const totRow = (g.inter ? ['Total', LK.fmtAmount(T.txval), '', LK.fmtAmount(T.i)] : ['Total', LK.fmtAmount(T.txval), '', LK.fmtAmount(T.c), '', LK.fmtAmount(T.s)]).concat(cess ? [LK.fmtAmount(T.cs)] : []).concat([LK.fmtAmount(T.i + T.c + T.s + T.cs)]);
      taxTbl = h('table', { class: 'inv-tax' }, h('thead', null, h('tr', null, hd.map((x, i) => h('th', { class: i ? 'amt' : '', text: x })))),
        h('tbody', null, list.map(x => h('tr', null, rowOf(x).map((c, i) => h('td', { class: i ? 'amt' : '', text: c }))))), h('tfoot', null, h('tr', null, totRow.map((c, i) => h('td', { class: i ? 'amt' : '', text: c })))));
      taxWords = h('div', { class: 'inv-words' }, h('span', { class: 'lbl', text: 'Tax Amount (in words): ' }), h('span', { class: 'w', text: LK.amountInWords(T.i + T.c + T.s + T.cs) }));
    }
    const foot = h('div', { class: 'inv-foot' }, h('div', { class: 'decl' }, h('div', { class: 'lbl', text: 'Declaration' }), h('div', { text: this.cfg().declaration || '' }), v.narration ? h('div', { class: 'narr', text: 'Remarks: ' + v.narration }) : null),
      h('div', { class: 'sign' }, h('div', { text: 'for ' + (cg.tradeName || co.name) }), h('div', { class: 'sp' }), h('div', { text: 'Authorised Signatory' })));
    return h('div', { class: 'inv-sheet' },
      h('div', { class: 'inv-top' }, h('div', { class: 'inv-title', text: this.title_() }), copyLabel ? h('div', { class: 'inv-copy', text: '(' + copyLabel + ')' }) : null),
      h('div', { class: 'inv-grid' }, coBlock, metaTbl),
      h('div', { class: 'inv-grid' }, addr(party, base.order === 'purchase' || ['Purchase', 'Receipt Note', 'Debit Note', 'Rejection Out', 'Material In'].includes(t.base) ? 'Supplier (Bill from)' : 'Buyer (Bill to)'),
        addr(shipTo || party, 'Consignee (Ship to)')),
      itemTbl, words, taxTbl, taxWords, foot,
      h('div', { class: 'inv-note', text: 'This is a computer generated document.' }));
  }
  async print() { $('#print-head').innerHTML = ''; await Store.print(); }
  async pdf() {
    const b = this.b; const v = b.voucher(this.vid);
    $('#print-head').innerHTML = '';
    const p = await Store.printPdf({ defaultName: (this.title_() + ' ' + v.number + ' ' + v.date).replace(/[^A-Za-z0-9 ._-]+/g, ' ') + '.pdf' });
    if (p) Toast.show('Saved: ' + p);
  }
  async configure_() {
    const c = this.cfg(); const co = this.b.company;
    const it = await pick({ title: 'Print Configuration', items: [
      { label: 'Number of copies: ' + (c.copies || 1), value: 'copies', mn: 'C' }, { label: 'Set company logo', value: 'logo', mn: 'L' },
      { label: 'Remove company logo', value: 'nologo', mn: 'R', off: !co.logo }, { label: 'Declaration text', value: 'decl', mn: 'D' }] });
    if (!it) return;
    if (it.value === 'copies') { const r = await pick({ title: 'Copies', items: [1, 2, 3].map(n => ({ label: n + ' — ' + COPY_LABELS.slice(0, n).join(', '), value: n, mn: String(n) })), selected: c.copies || 1 }); if (r) c.copies = r.value; }
    if (it.value === 'logo') {
      try { const f = await Store.openImage(); if (!f) return; co.logo = f.dataUrl; Toast.show('Logo set: ' + f.name); } catch (e) { Toast.show(e.message, true); return; }
    }
    if (it.value === 'nologo') co.logo = '';
    if (it.value === 'decl') { const r = await Dialog.prompt('Declaration', [{ key: 'd', label: 'Text', value: c.declaration || '' }]); if (r) c.declaration = r.d; }
    await App.persist(); this.render();
  }
  configure() { return () => this.configure_(); }
  buttons() {
    return [{ key: 'Ctrl+P', label: 'Print', run: () => this.print() }, { key: 'Alt+P', label: 'Print', run: () => this.print(), hidden: true },
      { key: 'Ctrl+E', label: 'Save PDF', run: () => this.pdf() }, { key: 'Ctrl+Enter', label: 'Alter Voucher', run: () => App.replace(new VoucherScreen({ id: this.vid })) }];
  }
  bottom() { return [{ key: 'P', label: 'Print (Ctrl+P)', run: () => this.print() }, { key: 'E', label: 'Save PDF (Ctrl+E)', run: () => this.pdf() }, { key: 'F12', label: 'Configure', run: () => this.configure_() }]; }
  onKey(k) {
    if (k === 'Escape') { App.pop(); return true; }
    if (k === 'Enter' || k === 'Y') { this.print(); return true; }
    if (k === 'ArrowDown' || k === 'PageDown') { this.root.scrollTop += k === 'PageDown' ? 400 : 40; return true; }
    if (k === 'ArrowUp' || k === 'PageUp') { this.root.scrollTop -= k === 'PageUp' ? 400 : 40; return true; }
    return false;
  }
  printInfo() { return { title: this.title_(), sub: '' }; }
}

/* ---------------------------------------------------------------- actions */
Object.assign(Actions, {
  needGst() { if (!this.needCompany()) return false; if (gstOff()) { Toast.show(GST_OFF_MSG, true); return false; } return true; },
  gstDetails(opts) { if (this.needCompany()) App.push(gstDetailsForm(opts)); },
  createGstClass(opts) { if (this.needCompany()) App.push(gstClassForm(null, opts)); },
  alterGstClass(id) { App.push(gstClassForm(id)); },
  async chooseGstClass(title) {
    const b = App.books; if (!b.d.gstClasses.length) { Toast.show('No GST classifications yet'); return null; }
    const it = await pick({ title: title || 'List of GST Classifications', mode: 'filter', items: b.d.gstClasses.map(c => ({ label: c.name, value: c, hint: (c.hsn || '') + ' · ' + (c.taxability === 'Taxable' ? pctText(c.rate) : c.taxability) })) });
    return it ? it.value : null;
  },
  async exportGstJson(kind, period) {
    if (!this.needGst()) return;
    const b = App.books; const p = period || gstPeriodDefault();
    const res = kind === 'gstr3b' ? b.gstr3b(p.from, p.to) : b.gstr1(p.from, p.to);
    if (!res.gstin) { Toast.show('Set the company GSTIN first (F11 > GST Details)', true); return; }
    if (res.counts.uncertain && !(await Dialog.confirm(res.counts.uncertain + ' voucher(s) have incomplete or mismatched GST details and are left out of the return.\nExport anyway?', 'Export JSON'))) return;
    const json = kind === 'gstr3b' ? b.gstr3bJson(res) : b.gstr1Json(res);
    const name = (kind === 'gstr3b' ? 'GSTR3B' : 'GSTR1') + '_' + res.gstin + '_' + res.fp + '.json';
    const out = await Store.saveFile({ defaultName: name, content: JSON.stringify(json, null, 1), filters: [{ name: 'JSON for the GST offline tool / portal', extensions: ['json'] }] });
    if (out) Toast.show('Exported: ' + out);
  },
  printVoucher(id) { if (id) App.push(new InvoicePrintScreen(id)); }
});
