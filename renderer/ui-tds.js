/* LedgerKey TDS/TCS screens (v0.9): company TDS/TCS details, natures of payment, voucher autofill (Alt+T),
   statutory payment with challan details, reports (deductions, payable, challans, quarterly statements), menus. */
'use strict';
const TDS_OFF_MSG = 'Turn on TDS or TCS in Company Features (F11) and enter the TAN';
const tdsOff = () => !(App.books && (App.books.tdsOn() || App.books.tcsOn()));
const TDS_PORTAL = { efiling: 'https://eportal.incometax.gov.in/', traces: 'https://www.tdscpc.gov.in/' };

function tdsDetailsForm(opts) {
  opts = opts || {};
  const b = App.books; const s = b.tdsSettings(); const r = s.responsible || {};
  const yn = x => x ? 'Yes' : 'No';
  const noLedger = k => !b.tdsDutyLedger(k);
  return new FormScreen('TDS/TCS Details', {
    heading: 'TDS and TCS Details', subtitle: b.company.name, labelWidth: '280px', kind: 'TDS details',
    values: { tds: yn(opts.tds !== undefined ? opts.tds : b.tdsOn()), tcs: yn(opts.tcs !== undefined ? opts.tcs : b.tcsOn()), tan: s.tan, deductorType: s.deductorType, branch: s.branch,
      rName: r.name || '', rDesig: r.designation || '', rPan: r.pan || '', rMobile: r.mobile || '', rEmail: r.email || '', turnover: yn(s.turnoverAbove10Cr), gross: yn(s.tcsOnGross), createLedgers: 'Yes' },
    fields: [
      { key: 'tds', label: 'Enable tax deducted at source (TDS)', type: 'yesno', sect: 'Deductor' },
      { key: 'tcs', label: 'Enable tax collected at source (TCS)', type: 'yesno' },
      { key: 'tan', label: 'TAN', type: 'text', cls: 'short', help: '10 characters, e.g. AHMA12345B' },
      { key: 'deductorType', label: 'Type of deductor', type: 'select', list: () => ({ title: 'Deductor Type', items: LK.DEDUCTOR_TYPES.map(label => ({ label })) }) },
      { key: 'branch', label: 'Branch / division', type: 'text' },
      { key: 'turnover', label: 'Turnover above Rs 10 crore last year (TDS on purchase of goods)', type: 'yesno', visible: v => v.tds === 'Yes' },
      { key: 'gross', label: 'Collect TCS on the invoice value including GST', type: 'yesno', visible: v => v.tcs === 'Yes' },
      { key: 'rName', label: 'Name', type: 'text', col: 'right', sect: 'Person responsible for deduction' },
      { key: 'rDesig', label: 'Designation', type: 'text', col: 'right' },
      { key: 'rPan', label: 'PAN', type: 'text', col: 'right', cls: 'short' },
      { key: 'rMobile', label: 'Mobile', type: 'text', col: 'right', cls: 'short' },
      { key: 'rEmail', label: 'E-mail', type: 'text', col: 'right' },
      { key: 'createLedgers', label: 'Create "TDS Payable" / "TCS Payable" ledgers', type: 'yesno', col: 'right', sect: 'Duty ledgers',
        visible: v => (v.tds === 'Yes' && noLedger('TDS')) || (v.tcs === 'Yes' && noLedger('TCS')), help: 'Under Duties & Taxes' }
    ],
    onAccept: async v => {
      b.setTds({ tds: v.tds, tcs: v.tcs, tan: (v.tan || '').toUpperCase(), deductorType: v.deductorType, branch: v.branch, turnoverAbove10Cr: v.turnover, tcsOnGross: v.gross,
        responsible: { name: v.rName, designation: v.rDesig, pan: (v.rPan || '').toUpperCase(), mobile: v.rMobile, email: v.rEmail } });
      if (v.createLedgers) { if (v.tds && noLedger('TDS')) b.ensureTdsLedger('TDS'); if (v.tcs && noLedger('TCS')) b.ensureTdsLedger('TCS'); }
      await App.persist(); Toast.show('TDS/TCS details saved'); return true;
    },
    after: () => { App.pop(); if (opts.onDone) opts.onDone(); }
  });
}

const pctTxt = bp => (bp / 100).toFixed(bp % 100 ? 2 : 0) + '%';
function natureLabel(n) { return n.name; }
function natureSub(n) {
  const r = n.rates || {}; const rate = Object.keys(r).length > 1 ? Object.entries(r).map(([k, v]) => ({ ind: 'Ind/HUF', company: 'Company', oth: 'Others' }[k] + ' ' + pctTxt(v))).join(', ') : pctTxt(r.oth !== undefined ? r.oth : r.ind || 0);
  const code = typeof n.code === 'object' ? Object.values(n.code).join('/') : n.code;
  return n.old + (n.sec ? ' → ' + n.sec : '') + (code ? ' (' + code + ')' : '') + ' · ' + rate;
}
function natureList(kind, withNone) {
  return () => ({ title: (kind || 'TDS/TCS') + ' Nature of Payment', items: (withNone ? [{ label: 'Not Applicable' }] : []).concat(App.books.tdsNatures(kind).map(n => ({ label: n.name, sub: n.kind + ' · ' + natureSub(n) })) ) });
}

function tdsNatureForm(id, opts) {
  opts = opts || {};
  const b = App.books; const n = id ? b.tdsNature(id) : null;
  const R2 = p => p ? p : 0;
  const rates = n ? n.rates : {};
  return new FormScreen(n ? 'TDS Nature of Payment Alteration' : 'TDS Nature of Payment Creation', {
    heading: n ? 'Nature of Payment Alteration' : 'Nature of Payment Creation', kind: 'nature of payment', labelWidth: '260px', subtitle: n && n.predefined ? 'Predefined: Alt+D resets it to the researched rule' : '',
    values: n ? { kind: n.kind, name: n.name, old: n.old, sec: n.sec, code: typeof n.code === 'object' ? (n.code.oth || n.code.ind || '') : n.code, rInd: (rates.ind !== undefined ? rates.ind : rates.oth || 0) / 100,
      rOth: (rates.oth !== undefined ? rates.oth : rates.ind || 0) / 100, rCo: (rates.company !== undefined ? rates.company : rates.oth || 0) / 100, single: R2(n.single), agg: R2(n.agg), monthly: R2(n.monthly), excess: R2(n.excess), nr: n.nonResident ? 'Yes' : 'No' }
      : { kind: opts.kind || 'TDS', name: opts.name || '', sec: '393(1)', rInd: 0, rOth: 0, rCo: 0, nr: 'No' },
    fields: [
      { key: 'kind', label: 'TDS or TCS', type: 'select', readonly: !!n, list: () => ({ title: 'Type', items: [{ label: 'TDS' }, { label: 'TCS' }] }) },
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'old', label: 'Section (Income-tax Act 1961)', type: 'text', cls: 'short', help: 'Used for transactions up to 31-Mar-2026' },
      { key: 'sec', label: 'Section (Income-tax Act 2025)', type: 'text', cls: 'short' },
      { key: 'code', label: 'Payment code (from 1-Apr-2026)', type: 'text', cls: 'short', help: '4 digits, e.g. 1027' },
      { key: 'rInd', label: 'Rate for individuals/HUF (%)', type: 'number', showZero: true, col: 'right', sect: 'Rates' },
      { key: 'rCo', label: 'Rate for companies (%)', type: 'number', showZero: true, col: 'right' },
      { key: 'rOth', label: 'Rate for others (%)', type: 'number', showZero: true, col: 'right' },
      { key: 'single', label: 'Single bill above', type: 'amount', col: 'right', sect: 'Threshold (blank = none)' },
      { key: 'agg', label: 'Yearly total above', type: 'amount', col: 'right' },
      { key: 'monthly', label: 'Monthly total above', type: 'amount', col: 'right' },
      { key: 'excess', label: 'Only on the yearly total above', type: 'amount', col: 'right' },
      { key: 'nr', label: 'Payments to non-residents', type: 'yesno', col: 'right', visible: v => v.kind === 'TDS' }
    ],
    buttons: n && n.predefined ? [{ key: 'Alt+D', label: 'Reset', run: async () => { if (await Dialog.confirm('Reset "' + n.name + '" to the predefined rule?', 'Reset')) { b.deleteTdsNature(n.id); await App.persist(); Toast.show('Reset: ' + n.name); App.pop(); } } }]
      : n ? [{ key: 'Alt+D', label: 'Delete', run: async () => { try { if (await Dialog.confirm('Delete "' + n.name + '"?', 'Delete')) { b.deleteTdsNature(n.id); await App.persist(); Toast.show('Deleted'); App.pop(); } } catch (e) { Toast.show(e.message, true); } } }] : [],
    onAccept: async v => {
      const bp = x => Math.round((x || 0) * 100);
      const rates = { ind: bp(v.rInd), company: bp(v.rCo), oth: bp(v.rOth) };
      const res = b.saveTdsNature({ id: n ? n.id : undefined, kind: v.kind, name: v.name, old: v.old, sec: v.sec, code: v.code, rates, single: v.single, agg: v.agg, monthly: v.monthly, excess: v.excess, nonResident: v.nr });
      await App.persist(); Toast.show((n ? 'Altered: ' : 'Created: ') + res.name); return res;
    },
    after: res => { App.pop(); if (opts.onCreated) opts.onCreated(res); }
  });
}

/* ---------------------------------------------------------------- voucher entry */
const TdsUI = {
  async openPortal(which) { try { await Store.openUrl(TDS_PORTAL[which]); Toast.show('Opening ' + TDS_PORTAL[which]); } catch (e) { Toast.show(e.message, true); } },
  need() { if (tdsOff()) { Toast.show(TDS_OFF_MSG, true); return false; } return true; },
  dutyOf(l) { return l && l.tds && l.tds.duty; },
  /** Alt+T in a voucher. */
  async voucherKey(vs) {
    if (!this.need()) return;
    if (vs.readOnly) return;
    vs.commitCurrent();
    const b = App.books; const d = vs.gstDraft();
    const ls = d ? d.entries.map(e => b.ledger(e.ledgerId)).filter(Boolean) : [];
    const hasParty = ls.some(l => l.tds && (l.tds.deductee || l.tds.collectee));
    const linesLedgers = vs.st.lines.map(x => x.ledger && b.ledgerByName(x.ledger)).filter(Boolean).concat(vs.st.header ? [b.ledgerByName(vs.st.header)].filter(Boolean) : []);
    const partyNamed = linesLedgers.some(l => l.tds && (l.tds.deductee || l.tds.collectee));
    if (!hasParty && !partyNamed && ['Payment', 'Journal'].includes(vs.vtype.base)) return this.statMenu(vs);
    if (!d) { Toast.show('Enter the party and the amounts first', true); return; }
    return this.fill(vs, d);
  },
  fill(vs, d) {
    const b = App.books; const st = vs.st;
    let r; try { r = b.tdsAutoFill(d); } catch (e) { Toast.show(e.message, true); return; }
    if (!r.lines.length) { Toast.show('Nothing to deduct: set "Is TDS deductable" on the party and the nature of payment on the expense ledger or the party', true); return; }
    const name = id => b.ledger(id).name;
    if (st.emode === 'item') {
      const hs = vs.headerSign();
      st.lines = st.lines.filter(x => !(x.ledger && this.dutyOf(b.ledgerByName(x.ledger))));
      for (const e of r.entries) if (this.dutyOf(b.ledger(e.ledgerId))) {
        const nl = { side: 'Dr', ledger: name(e.ledgerId), amount: LK.fmtAmount(-hs * e.amount) };
        const bi = st.lines.findIndex(x => !x.ledger); if (bi >= 0) st.lines.splice(bi, 0, nl); else st.lines.push(nl);
      }
      if (!st.lines.some(x => !x.ledger)) st.lines.push(vs.blankLine());
    } else {
      if (st.emode === 'single') Toast.show('Switched to double entry to show the TDS/TCS line');
      st.emode = 'double'; st.header = '';
      st.lines = r.entries.map(e => ({ side: e.amount > 0 ? 'Dr' : 'Cr', ledger: name(e.ledgerId), amount: LK.fmtAmount(Math.abs(e.amount)) })).concat([vs.blankLine()]);
    }
    vs._gp = undefined; vs.dirty = true; vs.render(); vs.focus();
    App.persist(); // a duty ledger may have been created
    const t = r.lines.map(x => x.kind + ' ' + (x.code || x.section) + ' @ ' + pctTxt(x.rateBp) + ': ' + (x.expected ? LK.fmtAmount(x.expected) + ' on ' + LK.fmtAmount(x.taxable) : 'none (' + (x.reason || 'not due') + ')') + (x.noPan ? ' · no PAN' : '')).join('  ·  ');
    Toast.show(t);
  },
  /** Payment of TDS/TCS to the government: fill the pending amounts and take the challan details. */
  async statMenu(vs) {
    const b = App.books; const st = vs.st;
    const kinds = [b.tdsOn() ? 'TDS' : null, b.tcsOn() ? 'TCS' : null].filter(Boolean);
    const it = await pick({ title: 'Statutory Payment', items: kinds.map(k => ({ label: 'Fill pending ' + k, mn: k[1], value: 'fill' + k }))
      .concat([{ label: 'Challan details', mn: 'C', value: 'challan', hint: st.challan ? st.challan.bsr + '/' + st.challan.serial : '' }, { label: 'Open the e-filing portal (pay tax)', mn: 'P', value: 'portal' }]) });
    if (!it) { vs.focus(); return; }
    if (it.value === 'portal') return this.openPortal('efiling');
    if (it.value === 'challan') return this.challanForm(vs);
    const kind = it.value.slice(4);
    const fy = LK.tdsFyOf(st.date);
    const months = [fy - 1, fy].flatMap(y => { try { return b.tdsPayable(kind, y, st.date).months; } catch (e) { return []; } }).filter(m => m.balance > 0);
    if (!months.length) { Toast.show('No ' + kind + ' pending as on ' + LK.fmtDate(st.date)); vs.focus(); return; }
    const sel = await pick({ title: 'Pending ' + kind, items: [{ label: 'All pending months', value: months, hint: LK.fmtAmount(months.reduce((t, m) => t + m.balance, 0)) }]
      .concat(months.map(m => ({ label: LK.MONTHS[+m.month.slice(5) - 1] + ' ' + m.month.slice(0, 4), value: [m], hint: LK.fmtAmount(m.balance) + ' · due ' + LK.fmtDate(m.due) }))) });
    if (!sel) { vs.focus(); return; }
    const byLedger = new Map();
    for (const m of sel.value) {
      const from = m.month + '-01', to = m.month + '-31';
      const ded = b.tdsDeductions(from, to, { kind }).filter(x => x.actual);
      if (m.paid || !ded.length) { const l = b.tdsDutyLedger(kind) || b.ensureTdsLedger(kind); byLedger.set(l.id, (byLedger.get(l.id) || 0) + m.balance); continue; }
      for (const x of ded) { const l = b.tdsDutyLedger(kind, x.natureId) || b.ensureTdsLedger(kind); byLedger.set(l.id, (byLedger.get(l.id) || 0) + x.actual); }
    }
    const dr = [...byLedger].map(([id, amt]) => ({ side: 'Dr', ledger: b.ledger(id).name, amount: LK.fmtAmount(amt) }));
    if (st.emode === 'single') st.lines = dr.concat([vs.blankLine()]);
    else { const total = [...byLedger.values()].reduce((a, c) => a + c, 0); const bank = st.lines.find(x => x.ledger && x.side === 'Cr'); st.lines = dr.concat(bank ? [Object.assign({}, bank, { amount: LK.fmtAmount(total) })] : []).concat([vs.blankLine()]); }
    st.challan = Object.assign({}, st.challan || {}, { kind, section: (sel.value.length && b.tdsDeductions(sel.value[0].month + '-01', sel.value[0].month + '-31', { kind }).map(x => x.code).filter(Boolean)[0]) || (st.challan && st.challan.section) || '' });
    vs._gp = undefined; vs.dirty = true; vs.render();
    await App.persist();
    return this.challanForm(vs);
  },
  async challanForm(vs) {
    const st = vs.st; const c = st.challan || {};
    const kind = c.kind || (App.books.tdsOn() ? 'TDS' : 'TCS');
    const r = await Dialog.prompt(kind + ' Challan Details', [
      { key: 'bsr', label: 'BSR code (7 digits)', value: c.bsr || '' },
      { key: 'serial', label: 'Challan serial no.', value: c.serial || '' },
      { key: 'date', label: 'Date of deposit', type: 'date', value: c.date || st.date },
      { key: 'section', label: 'Payment code / section', value: c.section || '' },
      { key: 'interest', label: 'Interest included', value: c.interest ? LK.fmtAmount(c.interest) : '' },
      { key: 'fee', label: 'Late fee included', value: c.fee ? LK.fmtAmount(c.fee) : '' }], { note: 'From the challan receipt (CIN). Leave the BSR code empty to remove the challan details.' });
    if (!r) { vs.focus(); return; }
    if (!r.bsr.trim()) { st.challan = null; vs.dirty = true; vs.render(); vs.focus(); return; }
    const x = { bsr: r.bsr.trim(), serial: r.serial.trim(), date: r.date, kind, section: r.section, interest: LK.parseAmount(r.interest || '0') || 0, fee: LK.parseAmount(r.fee || '0') || 0 };
    if (!/^\d{7}$/.test(x.bsr)) { Toast.show('BSR code must have 7 digits', true); return this.challanForm(vs); }
    if (!/^\d{1,5}$/.test(x.serial)) { Toast.show('Challan serial number must have up to 5 digits', true); return this.challanForm(vs); }
    st.challan = x; vs.dirty = true; vs.render(); vs.focus();
    Toast.show('Challan ' + x.bsr + ' / ' + x.serial.padStart(5, '0') + ' dated ' + LK.fmtDate(x.date) + ' will be saved with the voucher');
  }
};

(function extendVoucher() {
  const buttons = VoucherScreen.prototype.buttons;
  VoucherScreen.prototype.buttons = function () {
    const btns = buttons.call(this);
    const b = App.books;
    if (b && (b.tdsOn() || b.tcsOn()) && !this.base.invOnly && !this.base.special && !this.base.order) btns.push({ key: 'Alt+T', label: this.st && this.st.challan ? 'TDS/TCS ✓' : 'TDS/TCS', run: () => TdsUI.voucherKey(this), off: this.readOnly });
    return btns;
  };
  const save = VoucherScreen.prototype.save;
  VoucherScreen.prototype.save = async function () {
    const b = App.books; const before = b.d.vouchers.length; const alter = this.alterId;
    await save.call(this);
    if (alter && App.top() === this) return;
    const v = alter ? b.voucher(alter) : (b.d.vouchers.length > before ? b.d.vouchers[b.d.vouchers.length - 1] : null);
    if (!v || (!b.tdsOn() && !b.tcsOn())) return;
    let w = []; try { w = b.tdsInfo(v).warnings; } catch (e) { /* ignore */ }
    if (w.length) Toast.show(w[0] + (/short/.test(w[0]) ? '. Alt+T in the voucher fills it.' : ''), true);
    if (b.tdsChallans(v.date, v.date).some(c => c.vid === v.id && !c.complete)) Toast.show('Enter the challan details (Alt+T > Challan details) so the payment appears in the TDS/TCS statements', true);
  };
})();

/* ---------------------------------------------------------------- reports */
const kindCycle = k => k === '' ? 'TDS' : k === 'TDS' ? 'TCS' : '';
Object.assign(Reports, {
  tdsDeductions(kind, shortOnly) {
    return new ReportScreen('TDS/TCS Deductions', {
      periodMode: 'period', detailable: false, opts: { kind: kind || '', shortOnly: !!shortOnly },
      sub: s => (s.opts.kind || 'TDS and TCS') + (s.opts.shortOnly ? ' · short or not deducted only' : '') + '  ·  Enter opens the voucher; Alt+T in the voucher fills the right amount',
      buttons: s => [{ key: 'F5', label: s.opts.kind ? 'Show ' + (kindCycle(s.opts.kind) || 'Both') : 'Show TDS', run: () => { s.opts.kind = kindCycle(s.opts.kind); s.rebuild(); } },
        { key: 'F6', label: s.opts.shortOnly ? 'All Lines' : 'Short Only', run: () => { s.opts.shortOnly = !s.opts.shortOnly; s.rebuild(); } }],
      build: s => {
        const b = App.books;
        const list = b.tdsDeductions(s.period.from, s.period.to, { kind: s.opts.kind || undefined }).filter(d => !s.opts.shortOnly || d.short > 0);
        const rows = list.map((d, i) => ({ key: 'd' + i + d.vid, cls: d.short > 0 ? 'neg' : '', drill: () => App.push(new VoucherScreen({ id: d.vid })),
          cells: [LK.fmtDate(d.date), d.label, d.party, d.pan || '(no PAN)', d.kind + ' ' + (d.code || d.section) + ' · ' + d.nature, R.amt(d.base), R.amt(d.taxable), pctTxt(d.rateBp), R.amt(d.expected), R.amt(d.actual), d.short ? LK.fmtAmount(d.short) : (d.reason === 'Below threshold' ? 'Below limit' : '')] }));
        const t = list.reduce((a, d) => ({ base: a.base + d.base, e: a.e + d.expected, a: a.a + d.actual }), { base: 0, e: 0, a: 0 });
        rows.push({ key: 'tot', cls: 'total', cells: ['', 'Total', '', '', '', R.amt(t.base), '', '', R.amt(t.e), R.amt(t.a), t.e - t.a ? LK.fmtAmount(t.e - t.a) : ''] });
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Voucher' }, { label: 'Party' }, { label: 'PAN', w: '110px' }, { label: 'Nature' }, { label: 'Amount', cls: 'amt', w: '110px' },
          { label: 'Taxable', cls: 'amt', w: '110px' }, { label: 'Rate', w: '60px' }, { label: 'Due', cls: 'amt', w: '100px' }, { label: 'Deducted', cls: 'amt', w: '100px' }, { label: 'Short / Note', w: '110px' }], rows,
          empty: 'No TDS/TCS in this period. Mark parties "Is TDS deductable" and set the nature of payment on expense ledgers.' };
      }
    });
  },
  tdsPayable(fy, kind) {
    fy = fy || LK.tdsFyOf(App.date());
    return new ReportScreen('TDS/TCS Payable', {
      periodMode: 'none', detailable: false, opts: { kind: kind || (App.books.tdsOn() ? 'TDS' : 'TCS'), fy },
      sub: s => s.opts.kind + ' · FY ' + LK.tdsFyLabel(s.opts.fy) + '  ·  deposit by the 7th of the next month (March: 30 April)  ·  interest is an estimate (1.5% a month or part from deduction to payment)',
      buttons: s => [{ key: 'F5', label: 'Show ' + (s.opts.kind === 'TDS' ? 'TCS' : 'TDS'), run: () => { s.opts.kind = s.opts.kind === 'TDS' ? 'TCS' : 'TDS'; s.rebuild(); } },
        { key: 'F2', label: 'Change Year', run: async () => { const d = await Dialog.date('Financial year containing', s.opts.fy + '-04-01'); if (d) { s.opts.fy = LK.tdsFyOf(d); s.rebuild(); } } },
        { key: 'Alt+H', label: 'Challans', run: () => App.push(Reports.tdsChallans(s.opts.kind)) }],
      build: s => {
        const p = App.books.tdsPayable(s.opts.kind, s.opts.fy, App.date());
        const rows = p.months.map(m => ({ key: m.month, cls: m.status === 'Overdue' ? 'neg' : '', drill: () => { const r = Reports.tdsDeductions(s.opts.kind); r.period = { from: m.month + '-01', to: LK.addDays(LK.addDays(m.month + '-28', 4).slice(0, 8) + '01', -1) }; App.push(r); },
          cells: [LK.MONTHS[+m.month.slice(5) - 1] + ' ' + m.month.slice(0, 4), R.amt(m.deducted), R.amt(m.paid), R.amt(m.balance), LK.fmtDate(m.due), m.status, R.amt(m.interest)] }));
        rows.push({ key: 'tot', cls: 'total', cells: ['Total', R.amt(p.totals.deducted), R.amt(p.totals.paid), R.amt(p.totals.balance), '', '', R.amt(p.totals.interest)] });
        if (p.unallocated) rows.push({ key: 'un', cells: ['Paid beyond tax (interest, fee or advance)', '', R.amt(p.unallocated), '', '', '', ''] });
        return { type: 'table', columns: [{ label: 'Month' }, { label: 'Deducted', cls: 'amt', w: '130px' }, { label: 'Paid', cls: 'amt', w: '130px' }, { label: 'Balance', cls: 'amt', w: '130px' }, { label: 'Due Date', w: '100px' }, { label: 'Status', w: '100px' }, { label: 'Interest (est.)', cls: 'amt', w: '120px' }],
          rows, empty: 'No ' + s.opts.kind + ' deducted in this year.' };
      }
    });
  },
  tdsChallans(kind) {
    return new ReportScreen('TDS/TCS Challans', {
      periodMode: 'period', detailable: false, opts: { kind: kind || '' },
      sub: s => (s.opts.kind || 'TDS and TCS') + ' payments  ·  vouchers that debit a TDS/TCS ledger; Enter opens the voucher (Alt+T there for challan details)',
      buttons: s => [{ key: 'F5', label: s.opts.kind ? 'Show ' + (kindCycle(s.opts.kind) || 'Both') : 'Show TDS', run: () => { s.opts.kind = kindCycle(s.opts.kind); s.rebuild(); } },
        { key: 'Alt+V', label: 'e-Filing Portal', run: () => TdsUI.openPortal('efiling') }],
      build: s => {
        const list = App.books.tdsChallans(s.period.from, s.period.to, s.opts.kind || undefined);
        const rows = list.map((c, i) => ({ key: 'c' + i, cls: c.complete ? '' : 'neg', drill: () => App.push(new VoucherScreen({ id: c.vid })),
          cells: [LK.fmtDate(c.date), c.label, c.kind, c.bsr || 'missing', c.serial, c.challanDate ? LK.fmtDate(c.challanDate) : '', c.section, R.amt(c.amount), R.amt(c.interest), R.amt(c.fee)] }));
        rows.push({ key: 'tot', cls: 'total', cells: ['', 'Total', '', '', '', '', '', R.amt(list.reduce((t, c) => t + c.amount, 0)), '', ''] });
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Voucher' }, { label: 'Type', w: '50px' }, { label: 'BSR Code', w: '90px' }, { label: 'Serial', w: '70px' }, { label: 'Deposited', w: '90px' }, { label: 'Code', w: '60px' },
          { label: 'Amount', cls: 'amt', w: '120px' }, { label: 'Interest', cls: 'amt', w: '90px' }, { label: 'Fee', cls: 'amt', w: '90px' }], rows, empty: 'No TDS/TCS payments in this period.' };
      }
    });
  },
  tdsReturn(quarterKey, which) {
    const q0 = quarterKey || LK.tdsQuarterOf(LK.addDays(App.date(), -30)).key;
    return new ReportScreen('TDS/TCS Quarterly Statement', {
      periodMode: 'none', detailable: false, opts: { q: q0, which: which || (App.books.tdsOn() ? 'TDS' : 'TCS') },
      sub: s => { const r = App.books.tdsReturn(s.opts.q, s.opts.which); return r.form + ' · ' + r.quarter.label + ' (' + LK.fmtDate(r.quarter.from) + ' to ' + LK.fmtDate(r.quarter.to) + ')  ·  due ' + LK.fmtDate(r.due) + (r.filing ? '  ·  ' + r.filing.status + (r.filing.arn ? ' (token ' + r.filing.arn + ')' : '') : '') + '  ·  TAN ' + (r.deductor.tan || '—'); },
      buttons: s => [
        { key: 'F2', label: 'Quarter', run: async () => { const fy = LK.tdsFyOf(App.date()); const items = []; for (const y of [fy, fy - 1]) for (let q = 4; q >= 1; q--) { const qi = LK.tdsQuarterInfo(y, q); if (qi.from <= App.date()) items.push({ label: qi.label, value: qi.key, hint: LK.fmtDate(qi.from) + ' – ' + LK.fmtDate(qi.to) }); } const it = await pick({ title: 'Quarter', items }); if (it) { s.opts.q = it.value; s.rebuild(); } } },
        { key: 'F5', label: 'Statement', run: async () => { const b = App.books; const items = [b.tdsOn() ? { label: 'TDS: residents (Form 140 / 26Q)', value: 'TDS' } : null, b.tdsOn() ? { label: 'TDS: non-residents (Form 144 / 27Q)', value: 'NR' } : null, b.tcsOn() ? { label: 'TCS (Form 143 / 27EQ)', value: 'TCS' } : null].filter(Boolean); const it = await pick({ title: 'Statement', items }); if (it) { s.opts.which = it.value; s.rebuild(); } } },
        { key: 'Ctrl+E', label: 'Export CSV', run: async () => { const b = App.books; const r = b.tdsReturn(s.opts.q, s.opts.which); const p = await Store.saveFile({ defaultName: r.form.replace(' ', '') + '_' + r.deductor.tan + '_' + s.opts.q + '.csv', content: b.tdsReturnCsv(s.opts.q, s.opts.which), filters: [{ name: 'CSV', extensions: ['csv'] }] }); if (p) Toast.show('Saved: ' + p + '. Import it into the return preparation utility.'); } },
        { key: 'Alt+F', label: 'Mark Filed', run: async () => { const r = await Dialog.prompt('Statement filed', [{ key: 'tok', label: 'Token / receipt no.', required: true }, { key: 'on', label: 'Filed on', type: 'date', value: App.date() }]); if (!r) return; try { App.books.recordFiling({ form: s.opts.which === 'TCS' ? 'TCS' : s.opts.which === 'NR' ? 'TDS-NR' : 'TDS', period: s.opts.q, status: 'Filed', arn: r.tok.trim(), filedOn: r.on }); await App.persist(); Toast.show('Marked as filed'); s.rebuild(); } catch (e) { Toast.show(e.message, true); } } },
        { key: 'Alt+V', label: 'e-Filing Portal', run: () => TdsUI.openPortal('efiling') }, { key: 'Alt+J', label: 'TRACES', run: () => TdsUI.openPortal('traces') }],
      build: s => {
        const r = App.books.tdsReturn(s.opts.q, s.opts.which); const rows = [];
        for (const e of r.errors) rows.push({ key: 'e' + e, cls: 'neg', cells: ['Error', e, '', '', '', '', '', '', ''] });
        for (const w of r.warnings) rows.push({ key: 'w' + w, cls: 'bold', cells: ['Check', w, '', '', '', '', '', '', ''] });
        r.rows.forEach((x, i) => rows.push({ key: 'r' + i, drill: () => App.push(new VoucherScreen({ id: x.vid })),
          cells: [LK.fmtDate(x.date), x.party, x.pan, x.code || x.section, R.amt(x.amount), pctTxt(x.rateBp), R.amt(x.tax), x.bsr ? x.bsr + '/' + x.serial + ' ' + LK.fmtDate(x.challanDate) : (x.tax ? 'not paid' : ''), x.flag ? { C: 'C: no PAN', A: 'A: certificate', Y: 'Y: below limit' }[x.flag] : ''] }));
        rows.push({ key: 'tot', cls: 'total', cells: ['', 'Total (' + r.rows.length + ' entries)', '', '', R.amt(r.totals.amount), '', R.amt(r.totals.tax), 'Challans: ' + LK.fmtAmount(r.totals.deposited), ''] });
        rows.push({ key: 'note', cells: ['', r.note, '', '', '', '', '', '', ''] });
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Deductee / Collectee' }, { label: 'PAN', w: '110px' }, { label: 'Code', w: '70px' }, { label: 'Amount', cls: 'amt', w: '120px' }, { label: 'Rate', w: '60px' },
          { label: r.kind, cls: 'amt', w: '110px' }, { label: 'Challan', w: '190px' }, { label: 'Reason', w: '110px' }], rows };
      }
    });
  },
  tdsNatures() {
    return new ReportScreen('TDS Nature of Payment', {
      periodMode: 'none', detailable: false,
      sub: () => 'Old section (up to 31-Mar-2026) → new section and payment code (from 1-Apr-2026)  ·  Enter alters, Alt+C creates',
      buttons: s => [{ key: 'Alt+C', label: 'Create', run: () => App.push(tdsNatureForm(null, { onCreated: () => s.rebuild() })) }],
      build: s => {
        const rows = App.books.tdsNatures().map(n => ({ key: n.id, drill: () => App.push(tdsNatureForm(n.id)),
          cells: [n.kind, n.name, n.old, n.sec, typeof n.code === 'object' ? Object.values(n.code).join('/') : n.code, natureSub(n).split(' · ').pop(),
            [n.single ? 'bill > ' + LK.fmtAmount(n.single) : '', n.agg ? 'year > ' + LK.fmtAmount(n.agg) : '', n.monthly ? 'month > ' + LK.fmtAmount(n.monthly) : '', n.excess ? 'above ' + LK.fmtAmount(n.excess) : ''].filter(Boolean).join(', '), n.predefined ? '' : 'Own'] }));
        return { type: 'table', columns: [{ label: 'Type', w: '50px' }, { label: 'Nature of Payment' }, { label: '1961 Act', w: '80px' }, { label: '2025 Act', w: '80px' }, { label: 'Code', w: '90px' }, { label: 'Rate', w: '190px' }, { label: 'Threshold', w: '230px' }, { label: '', w: '50px' }], rows };
      }
    });
  },
  tdsShort() {
    return new ReportScreen('TDS/TCS Short Deduction', {
      periodMode: 'none', detailable: false,
      sub: () => 'FY ' + LK.tdsFyLabel(LK.tdsFyOf(App.date())) + ' · tax not deducted or short: interest 1% a month or part until deducted (estimate to ' + LK.fmtDate(App.date()) + ')',
      build: () => {
        const list = App.books.tdsShortInterest(LK.tdsFyOf(App.date()), App.date());
        const rows = list.map((d, i) => ({ key: 's' + i, drill: () => App.push(new VoucherScreen({ id: d.vid })), cells: [LK.fmtDate(d.date), d.label, d.party, d.nature, R.amt(d.expected), R.amt(d.actual), R.amt(d.short), R.amt(d.interest)] }));
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Voucher' }, { label: 'Party' }, { label: 'Nature' }, { label: 'Due', cls: 'amt', w: '100px' }, { label: 'Deducted', cls: 'amt', w: '100px' }, { label: 'Short', cls: 'amt', w: '100px' }, { label: 'Interest (est.)', cls: 'amt', w: '110px' }], rows, empty: 'No short deduction this year.' };
      }
    });
  }
});

function tdsReportsMenu() {
  return new MenuScreen('TDS/TCS Reports', { menuTitle: 'TDS and TCS', sections: () => [
    { header: 'Reports', items: [
      { label: 'Deductions and Collections', mn: 'D', run: () => App.push(Reports.tdsDeductions()) },
      { label: 'Payable (month-wise)', mn: 'P', run: () => App.push(Reports.tdsPayable()) },
      { label: 'Challans', mn: 'C', run: () => App.push(Reports.tdsChallans()) },
      { label: 'Quarterly Statements', mn: 'Q', run: () => App.push(Reports.tdsReturn()) },
      { label: 'Short Deduction and Interest', mn: 'S', run: () => App.push(Reports.tdsShort()) }] },
    { header: 'Masters', items: [
      { label: 'TDS/TCS Details (TAN)', mn: 'T', run: () => Actions.tdsDetails() },
      { label: 'Nature of Payment', mn: 'N', run: () => App.push(Reports.tdsNatures()) },
      { label: 'Open the e-filing portal', mn: 'E', run: () => TdsUI.openPortal('efiling') },
      { label: 'Open TRACES', mn: 'R', run: () => TdsUI.openPortal('traces') }] }] });
}

Object.assign(Actions, {
  tdsDetails(opts) { if (this.needCompany()) App.push(tdsDetailsForm(opts)); },
  tdsReports() { if (!this.needCompany()) return; if (tdsOff()) { Toast.show(TDS_OFF_MSG, true); return; } App.push(tdsReportsMenu()); }
});

(function extendGoTo() {
  const go = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const off = tdsOff(); const co = !!App.co;
    const R_ = (label, fn, kw) => ({ label, sectName: 'TDS/TCS', keywords: kw, off, run: fn });
    return go().concat([
      R_('TDS/TCS Deductions', () => Reports.tdsDeductions(), 'tds tcs deducted 194 393'), R_('TDS/TCS Payable', () => Reports.tdsPayable(), 'tds tcs payable due deposit'),
      R_('TDS/TCS Challans', () => Reports.tdsChallans(), 'challan bsr itns 281'), R_('TDS/TCS Quarterly Statement', () => Reports.tdsReturn(), '26q 27eq 27q form 140 143 144 return'),
      R_('TDS Nature of Payment', () => Reports.tdsNatures(), 'section payment code'), R_('TDS Short Deduction', () => Reports.tdsShort(), 'interest late'),
      Object.assign(R_('TDS/TCS Details', () => Actions.tdsDetails(), 'tan deductor'), { action: true, off: !co })]);
  };
})();
