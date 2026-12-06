/* LedgerKey banking screens (v0.9): Gateway > Banking, bank reconciliation with statement import and auto-match,
   instrument details in vouchers (Alt+B), cheque register, post-dated cheques, deposit slip, payment advice,
   e-payment file, cheque printing (CTS-2010), banking settings and UPI payment QR on invoices. */
'use strict';
const BankUI = {
  async chooseBank(title) {
    const b = App.books; const list = b.bankLedgers();
    if (!list.length) { Toast.show('Create a ledger under Bank Accounts first', true); return null; }
    if (list.length === 1) return list[0];
    const it = await pick({ title: title || 'Select Bank', items: list.map(l => ({ label: l.name, value: l, hint: l.accountNo ? 'A/c ' + l.accountNo : '' })) });
    return it ? it.value : null;
  },
  async importStatement(ledgerId, after) {
    const b = App.books;
    const f = await Store.openFile({ filters: [{ name: 'Bank statement (CSV, MT940)', extensions: ['csv', 'txt', 'sta', 'mt940', '940', 'tsv'] }] }); if (!f) return;
    let p; try { p = LK.parseBankStatement(f.content, f.name); } catch (e) { Toast.show(e.message, true); return; }
    if (!p.lines.length) { Toast.show('No transactions found in ' + f.name, true); return; }
    const first = p.lines[0].date, last = p.lines[p.lines.length - 1].date;
    if (!(await Dialog.confirm(p.format + ' statement: ' + p.lines.length + ' transactions from ' + LK.fmtDate(first) + ' to ' + LK.fmtDate(last) + (p.errors.length ? '\n' + p.errors.length + ' row(s) skipped: ' + p.errors.slice(0, 3).join('; ') : '') + '\n\nImport into ' + b.ledger(ledgerId).name + '?', 'Import Statement'))) return;
    const r = b.importBankStatement(ledgerId, p.lines, { source: f.name });
    await App.persist();
    Toast.show(r.added + ' line(s) imported' + (r.duplicates ? ', ' + r.duplicates + ' already there' : '') + '. Alt+M matches them with your entries.');
    if (after) after();
  },
  async autoMatch(ledgerId, after) {
    const b = App.books; const m = b.bankAutoMatch(ledgerId);
    if (!m.length) { Toast.show('No new matches. Unmatched lines can be matched by hand (Enter on a statement line).'); return; }
    const sample = m.slice(0, 6).map(x => LK.fmtDate(x.line.date) + '  ' + LK.fmtAmount(Math.abs(x.line.amount)) + '  →  ' + x.entry.label + ' (' + x.why + ')').join('\n');
    if (!(await Dialog.confirm(m.length + ' match' + (m.length === 1 ? '' : 'es') + ' found:\n' + sample + (m.length > 6 ? '\n…' : '') + '\n\nSet the bank dates from the statement?', 'Auto Match'))) return;
    const n = b.applyBankMatches(ledgerId, m.map(x => ({ lineId: x.lineId, vid: x.vid })));
    await App.persist(); Toast.show(n + ' entr' + (n === 1 ? 'y' : 'ies') + ' reconciled'); if (after) after();
  },
  async statementLine(ledgerId, ln, after) {
    const b = App.books;
    const it = await pick({ title: 'Statement line ' + LK.fmtDate(ln.date) + '  ' + LK.fmtDrCr(ln.amount) + '  ' + (ln.desc || ''), items: [
      { label: 'Match with an entry', mn: 'M', value: 'match' }, { label: 'Create a ' + (ln.amount < 0 ? 'Payment' : 'Receipt') + ' voucher for it', mn: 'C', value: 'create' },
      { label: 'Remove this line', mn: 'R', value: 'del' }] });
    if (!it) return;
    if (it.value === 'del') { b.deleteBankStatement(ledgerId, [ln.id]); await App.persist(); Toast.show('Line removed'); return after && after(); }
    if (it.value === 'match') {
      const c = b.bankEntries(ledgerId).filter(e => !e.bankDate && e.amount === ln.amount);
      if (!c.length) { Toast.show('No unreconciled entry of ' + LK.fmtAmount(Math.abs(ln.amount)) + '. Create a voucher instead.', true); return; }
      const e = await pick({ title: 'Entries of ' + LK.fmtAmount(Math.abs(ln.amount)), items: c.map(x => ({ label: x.label, value: x, hint: x.party + (x.instrument && x.instrument.no ? ' · ' + x.instrument.kind + ' ' + x.instrument.no : '') })) });
      if (!e) return;
      b.applyBankMatches(ledgerId, [{ lineId: ln.id, vid: e.value.vid }]); await App.persist(); Toast.show('Matched: ' + e.value.label); return after && after();
    }
    const l = await Actions.chooseLedger(ln.amount < 0 ? 'Paid to (Bank charges, party…)' : 'Received from'); if (!l) return;
    const typeId = b.vtypeByName(ln.amount < 0 ? 'Payment' : 'Receipt').id;
    const v = b.saveVoucher({ typeId, date: ln.date, narration: ln.desc, entries: [{ ledgerId, amount: ln.amount }, { ledgerId: l.id, amount: -ln.amount }], mode: 'double' });
    b.applyBankMatches(ledgerId, [{ lineId: ln.id, vid: v.id }]);
    await App.persist(); Toast.show('Created and reconciled: ' + b.voucherLabel(v)); if (after) after();
  },
  async setDate(ledgerId, e, after) {
    const b = App.books;
    const r = await Dialog.prompt('Bank Date', [{ key: 'd', label: 'Bank date (blank = not cleared)', type: 'date', value: e.bankDate || e.date, optional: true }], { note: e.label + '  ·  ' + LK.fmtDrCr(e.amount) + (e.instrument && e.instrument.no ? '  ·  ' + e.instrument.kind + ' ' + e.instrument.no : '') });
    if (!r) return;
    try { b.setBankDate(e.vid, ledgerId, r.d || ''); await App.persist(); Toast.show(r.d ? 'Bank date ' + LK.fmtDate(r.d) : 'Bank date cleared'); if (after) after(); } catch (err) { Toast.show(err.message, true); }
  },
  /** Alt+B in a voucher: instrument (cheque, DD, NEFT…) details. */
  async instrumentForm(vs) {
    const b = App.books; const st = vs.st; const i = st.instrument || {};
    const banks = new Set(b.bankLedgers().map(l => l.name));
    const bankName = [st.header].concat(st.lines.map(l => l.ledger)).find(n => banks.has(n));
    const bank = bankName && b.ledgerByName(bankName);
    let next = '';
    if (!i.no && bank && vs.vtype.base === 'Payment') { const last = b.chequeRegister(null, null, { ledgerId: bank.id }).filter(c => c.dir === 'Issued' && c.kind === 'Cheque' && /^\d{6}$/.test(c.no)).map(c => +c.no).sort((x, y) => y - x)[0]; if (last) next = String(last + 1).padStart(6, '0'); }
    const r = await Dialog.prompt('Bank Details' + (bankName ? ': ' + bankName : ''), [
      { key: 'kind', label: 'Transaction type (' + LK.INSTRUMENT_KINDS.join(', ') + ')', value: i.kind || (vs.vtype.base === 'Payment' ? 'Cheque' : 'Cheque') },
      { key: 'no', label: 'Instrument no. (cheque: 6 digits)', value: i.no || next },
      { key: 'date', label: 'Instrument date', type: 'date', value: i.date || st.date },
      { key: 'bank', label: 'Bank name (drawn on)', value: i.bank || '' },
      { key: 'favouring', label: 'Favouring (payee name on cheque)', value: i.favouring || '' }], { note: 'Leave the type empty to remove the details. A cheque dated later than today is post-dated.' });
    if (!r) { vs.focus(); return; }
    if (!r.kind.trim()) { st.instrument = null; vs.dirty = true; vs.render(); vs.focus(); return; }
    const kind = LK.INSTRUMENT_KINDS.find(k => k.toLowerCase() === r.kind.trim().toLowerCase() || k.toLowerCase().startsWith(r.kind.trim().toLowerCase()));
    if (!kind) { Toast.show('Type must be one of: ' + LK.INSTRUMENT_KINDS.join(', '), true); return this.instrumentForm(vs); }
    if (kind === 'Cheque' && r.no.trim() && !/^\d{6}$/.test(r.no.trim())) { Toast.show('Cheque number must have 6 digits', true); return this.instrumentForm(vs); }
    st.instrument = { kind, no: r.no.trim(), date: r.date, bank: r.bank.trim(), favouring: r.favouring.trim() }; vs.dirty = true; vs.render(); vs.focus();
    Toast.show(kind + (r.no ? ' ' + r.no : '') + ' dated ' + LK.fmtDate(r.date) + ' will be saved with the voucher');
  }
};

/* ---------------------------------------------------------------- printable documents */
class BankPrintScreen extends Screen {
  /** kind: 'cheque' | 'advice' | 'slip'; arg: voucher id, or { ledgerId, date } for a slip */
  constructor(kind, arg, title) { super(title); this.kind = kind; this.arg = arg; }
  mount() { this.root = h('div', { class: 'inv-wrap' }); this.el.appendChild(this.root); }
  show() { this.render(); App.chrome(); }
  printInfo() { return { title: this.title, sub: '' }; }
  buttons() { return [{ key: 'Ctrl+P', label: 'Print', run: () => Actions.printCurrent() }]; }
  render() {
    const b = App.books; this.root.innerHTML = '';
    try { this.root.appendChild(this.kind === 'cheque' ? this.cheque(b.chequeData(this.arg)) : this.kind === 'advice' ? this.advice(b.paymentAdvice(this.arg)) : this.slip(b.depositSlip(this.arg.ledgerId, this.arg.date))); }
    catch (e) { this.root.appendChild(h('div', { class: 'empty-note', text: e.message })); }
  }
  cheque(c) {
    const L = c.layout; const mm = (o, extra) => Object.assign({ position: 'absolute', left: o.x + 'mm', top: o.y + 'mm' }, o.w ? { width: o.w + 'mm' } : {}, extra || {});
    const st = o => Object.entries(o).map(([k, v]) => k.replace(/[A-Z]/g, x => '-' + x.toLowerCase()) + ':' + v).join(';');
    const dateBoxes = h('div', { class: 'chq-date', style: st(mm(L.date)) }, c.ddmmyyyy.split('').map(d => h('span', { text: d })));
    const words = c.words.replace(/^Rupees /, '');
    const cut = words.length > 58 ? words.lastIndexOf(' ', 58) : -1;
    return h('div', { class: 'inv-sheet chq-sheet', 'data-notr': true },
      h('div', { class: 'chq', style: 'width:' + L.w + 'mm;height:' + L.h + 'mm' },
        c.acPayee ? h('div', { class: 'chq-acp', style: st(mm(L.acPayee)), text: 'A/C PAYEE' }) : null, dateBoxes,
        h('div', { class: 'chq-line', style: st(mm(L.payee)), text: c.payee }),
        h('div', { class: 'chq-line', style: st(mm(L.words1)), text: cut > 0 ? words.slice(0, cut) : words }),
        cut > 0 ? h('div', { class: 'chq-line', style: st(mm(L.words2)), text: words.slice(cut + 1) }) : null,
        h('div', { class: 'chq-amt', style: st(mm(L.amount)), text: c.amountText })),
      h('div', { class: 'inv-note', text: 'Layout ' + L.name + ' (' + L.w + ' × ' + L.h + ' mm)  ·  Cheque ' + (c.no || '—') + ' on ' + c.bank + '  ·  feed the cheque in the printer\'s manual tray and print at 100% scale' }));
  }
  advice(a) {
    const co = a.company; const i = a.instrument || {};
    const rows = [['Voucher', a.label], ['Amount paid', LK.fmtAmount(a.amount)], a.tds ? ['Gross amount', LK.fmtAmount(a.amount + a.tds)] : null, a.tds ? ['TDS deducted', LK.fmtAmount(a.tds)] : null,
      i.kind ? ['Mode', i.kind + (i.no ? ' ' + i.no : '') + (i.date ? ' dated ' + LK.fmtDate(i.date) : '')] : null, a.bank ? ['Paid from', a.bank.name] : null,
      a.party.accountNo ? ['Credited to', 'A/c ' + a.party.accountNo + (a.party.ifsc ? ' · IFSC ' + a.party.ifsc : '')] : null, a.narration ? ['Remarks', a.narration] : null].filter(Boolean);
    return h('div', { class: 'inv-sheet' },
      h('div', { class: 'inv-top' }, h('div', { class: 'inv-title', text: 'Payment Advice' })),
      h('div', { class: 'inv-grid' }, h('div', { class: 'inv-co' }, h('div', null, h('div', { class: 'nm', text: co.mailingName || co.name }), co.address ? h('div', { text: co.address }) : null)),
        h('div', { class: 'inv-party' }, h('div', { class: 'lbl', text: 'To' }), h('div', { class: 'nm', text: a.party.mailingName || a.party.name }), a.party.address ? h('div', { text: a.party.address }) : null)),
      h('div', { class: 'inv-words' }, 'Dear Sir/Madam, we have made the following payment to you. Please acknowledge receipt.'),
      h('table', { class: 'inv-meta', style: 'border:1px solid #000;border-top:none' }, h('tbody', null, rows.map(([k, v]) => h('tr', null, h('td', { class: 'k', text: k }), h('td', { class: 'v', text: v }))))),
      h('div', { class: 'inv-words' }, h('span', { class: 'lbl', text: 'Amount (in words): ' }), h('span', { class: 'w', text: a.words })),
      h('div', { class: 'inv-foot' }, h('div', { class: 'decl', text: 'This is a computer-generated advice.' }), h('div', { class: 'sign' }, h('div', { text: 'for ' + (co.mailingName || co.name) }), h('div', { class: 'sp' }), h('div', { text: 'Authorised Signatory' }))));
  }
  slip(s) {
    const co = App.books.company;
    return h('div', { class: 'inv-sheet' },
      h('div', { class: 'inv-top' }, h('div', { class: 'inv-title', text: 'Deposit Slip' })),
      h('div', { class: 'inv-grid' }, h('div', null, h('div', { class: 'nm', text: co.mailingName || co.name }), h('div', { text: 'Account: ' + s.bank.name + (s.bank.accountNo ? ' · A/c ' + s.bank.accountNo : '') })), h('div', null, 'Date: ', h('b', null, LK.fmtDateLong(s.date)))),
      h('table', { class: 'inv-items' }, h('thead', null, h('tr', null, ['Sl', 'Cheque/DD No.', 'Date', 'Drawn on', 'Received from', 'Amount'].map(x => h('th', { text: x })))),
        h('tbody', null, s.rows.map((r, i) => h('tr', null, h('td', { text: String(i + 1) }), h('td', { text: r.kind + ' ' + r.no }), h('td', { text: LK.fmtDate(r.instDate) }), h('td', { text: (App.books.voucher(r.vid).instrument || {}).bank || '' }), h('td', { text: r.party }), h('td', { class: 'amt', text: LK.fmtAmount(r.amount) })))),
        h('tfoot', null, h('tr', null, h('td', { colspan: 5, text: 'Total (' + s.rows.length + ' instruments)' }), h('td', { class: 'amt', text: LK.fmtAmount(s.total) })))),
      h('div', { class: 'inv-words' }, h('span', { class: 'lbl', text: 'Amount (in words): ' }), h('span', { class: 'w', text: LK.amountInWords(s.total) })),
      h('div', { class: 'inv-foot' }, h('div', { class: 'decl', text: 'Depositor\'s signature' }), h('div', { class: 'sign' }, h('div', { text: 'Bank\'s stamp' }), h('div', { class: 'sp' }))));
  }
}

function bankSettingsForm() {
  const b = App.books; const s = b.bankSettings();
  return new FormScreen('Banking Settings', {
    heading: 'Banking Settings', subtitle: b.company.name, labelWidth: '280px', kind: 'banking settings',
    values: { upiId: s.upiId, upiName: s.upiName || b.company.mailingName || b.company.name, upiOnInvoices: s.upiOnInvoices ? 'Yes' : 'No' },
    fields: [
      { key: 'upiId', label: 'UPI ID (VPA) for payment requests', type: 'text', sect: 'UPI', help: 'e.g. yourbusiness@hdfcbank' },
      { key: 'upiName', label: 'Payee name shown in the UPI app', type: 'text' },
      { key: 'upiOnInvoices', label: 'Print a UPI payment QR on sales invoices', type: 'yesno' }
    ],
    onAccept: async v => { b.setBankSettings({ upiId: v.upiId, upiName: v.upiName, upiOnInvoices: v.upiOnInvoices }); await App.persist(); Toast.show('Banking settings saved'); return true; },
    after: () => App.pop()
  });
}

/* ---------------------------------------------------------------- reports */
Object.assign(Reports, {
  brs(ledgerId) {
    const rs = new ReportScreen('Bank Reconciliation', {
      periodMode: 'asOn', period: { from: App.period().from, to: App.date() }, detailable: false,
      sub: s => App.books.ledger(ledgerId).name + '  ·  Enter: set bank date / handle statement line  ·  Alt+I import statement  ·  Alt+M auto match',
      buttons: s => [{ key: 'Alt+I', label: 'Import Statement', run: () => BankUI.importStatement(ledgerId, () => s.rebuild()) },
        { key: 'Alt+M', label: 'Auto Match', run: () => BankUI.autoMatch(ledgerId, () => s.rebuild()) },
        { key: 'Alt+S', label: 'Clear = Vch Date', run: async () => { const r = s.curRow(); if (!r || !r.entry) return; try { App.books.setBankDate(r.entry.vid, ledgerId, r.entry.date); await App.persist(); s.rebuild(); } catch (e) { Toast.show(e.message, true); } } },
        { key: 'Alt+V', label: 'Open Voucher', run: () => { const r = s.curRow(); if (r && r.entry) App.push(new VoucherScreen({ id: r.entry.vid })); } },
        { key: 'Alt+L', label: 'Statement', run: () => App.push(Reports.bankStatement(ledgerId)) }],
      build: s => {
        const b = App.books; const r = b.brs(ledgerId, s.period.to); const rows = [];
        const ent = (e, i) => ({ key: 'e' + e.vid, ind: 1, entry: e, drill: () => BankUI.setDate(ledgerId, e, () => s.rebuild()),
          cells: [LK.fmtDate(e.date), e.label, e.party, e.instrument && e.instrument.no ? e.instrument.kind + ' ' + e.instrument.no : (e.instrument ? e.instrument.kind : ''), e.bankDate ? LK.fmtDate(e.bankDate) : '', R.amt(Math.abs(e.amount))] });
        rows.push({ key: 'bk', cls: 'bold', cells: ['', 'Balance as per company books', '', '', '', R.drcr(r.books)] });
        rows.push({ key: 'h1', cls: 'bold', cells: ['', 'Less: amounts deposited but not cleared by the bank', '', '', '', R.amt(r.deposits.reduce((t, e) => t + e.amount, 0))] });
        r.deposits.forEach((e, i) => rows.push(ent(e, i)));
        rows.push({ key: 'h2', cls: 'bold', cells: ['', 'Add: payments issued but not presented to the bank', '', '', '', R.amt(-r.payments.reduce((t, e) => t + e.amount, 0))] });
        r.payments.forEach((e, i) => rows.push(ent(e, i)));
        rows.push({ key: 'bb', cls: 'total', cells: ['', 'Balance as per bank', '', '', '', R.drcr(r.bank)] });
        if (r.notInBooks.length) {
          rows.push({ key: 'h3', cls: 'bold', cells: ['', 'Amounts in the statement not in the books', '', '', '', R.drcr(r.notInBooksTotal)] });
          r.notInBooks.forEach(x => rows.push({ key: 's' + x.id, ind: 1, cls: 'neg', drill: () => BankUI.statementLine(ledgerId, x, () => s.rebuild()), cells: [LK.fmtDate(x.date), x.desc, '', x.ref, '', R.drcr(x.amount)] }));
        }
        if (r.statementBalance !== null) rows.push({ key: 'sb', cls: 'total', cells: ['', 'Balance as per statement on ' + LK.fmtDate(r.statementDate), '', '', '', R.drcr(r.statementBalance)] },
          { key: 'df', cls: r.difference ? 'neg' : '', cells: ['', r.difference ? 'Difference to look into' : 'Reconciled: no difference', '', '', '', r.difference ? R.drcr(r.difference) : ''] });
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Particulars' }, { label: 'Party', w: '200px' }, { label: 'Instrument', w: '150px' }, { label: 'Bank Date', w: '100px' }, { label: 'Amount', cls: 'amt', w: '150px' }], rows };
      }
    });
    return rs;
  },
  bankStatement(ledgerId) {
    return new ReportScreen('Bank Statement Lines', {
      periodMode: 'none', detailable: false, sub: () => App.books.ledger(ledgerId).name + '  ·  imported statement lines; Enter on an unmatched line to match or create a voucher',
      buttons: s => [{ key: 'Alt+I', label: 'Import Statement', run: () => BankUI.importStatement(ledgerId, () => s.rebuild()) }, { key: 'Alt+M', label: 'Auto Match', run: () => BankUI.autoMatch(ledgerId, () => s.rebuild()) },
        { key: 'Alt+U', label: 'Unmatch', run: async () => { const r = s.curRow(); if (r && r.line && r.line.vid) { App.books.unmatchBankLine(ledgerId, r.line.id); await App.persist(); s.rebuild(); } } }],
      build: s => {
        const b = App.books;
        const rows = b.bankStatement(ledgerId).map(x => ({ key: x.id, line: x, cls: x.vid ? '' : 'bold', drill: x.vid ? () => App.push(new VoucherScreen({ id: x.vid })) : () => BankUI.statementLine(ledgerId, x, () => s.rebuild()),
          cells: [LK.fmtDate(x.date), x.desc, x.ref, x.amount < 0 ? LK.fmtAmount(-x.amount) : '', x.amount > 0 ? LK.fmtAmount(x.amount) : '', x.balance !== null ? LK.fmtAmount(x.balance) : '', x.vid ? b.voucherLabel(b.voucher(x.vid) || { typeId: '', date: x.date }) : 'Unmatched'] }));
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Narration' }, { label: 'Ref', w: '120px' }, { label: 'Withdrawal', cls: 'amt', w: '110px' }, { label: 'Deposit', cls: 'amt', w: '110px' }, { label: 'Balance', cls: 'amt', w: '120px' }, { label: 'Matched with', w: '230px' }], rows, empty: 'No statement imported. Alt+I imports a CSV or MT940 statement.' };
      }
    });
  },
  chequeRegister(opts) {
    opts = opts || {};
    return new ReportScreen(opts.pdc ? 'Post-dated Cheques' : 'Cheque Register', {
      periodMode: opts.pdc ? 'asOn' : 'period', period: opts.pdc ? { from: App.period().from, to: App.date() } : undefined, detailable: false, opts: { kind: 'Cheque' },
      sub: s => opts.pdc ? 'Cheques dated after ' + LK.fmtDate(s.period.to) + ' (not in the bank balance until their date)' : (s.opts.kind === 'All' ? 'All instruments' : 'Cheques') + '  ·  status as on ' + LK.fmtDate(s.period.to) + '  ·  cheques are valid for 3 months from their date',
      buttons: s => opts.pdc ? [] : [{ key: 'F5', label: s.opts.kind === 'All' ? 'Cheques Only' : 'All Instruments', run: () => { s.opts.kind = s.opts.kind === 'All' ? 'Cheque' : 'All'; s.rebuild(); } },
        { key: 'Alt+C', label: 'Print Cheque', run: () => { const r = s.curRow(); if (r && r.c && r.c.dir === 'Issued') App.push(new BankPrintScreen('cheque', r.c.vid, 'Cheque Printing')); else Toast.show('Select an issued cheque', true); } }],
      build: s => {
        const b = App.books;
        const list = opts.pdc ? b.pdcSummary(s.period.to) : b.chequeRegister(s.period.from, s.period.to, { asOf: s.period.to, kind: s.opts.kind });
        const rows = list.map((c, i) => ({ key: 'c' + i, c, cls: c.status === 'Stale' || c.status === 'Cancelled' ? 'neg' : '', drill: () => App.push(new VoucherScreen({ id: c.vid })),
          cells: [LK.fmtDate(c.instDate), c.kind + ' ' + (c.no || ''), c.dir, c.party, c.bank, c.label, c.bankDate ? LK.fmtDate(c.bankDate) : '', c.status, R.amt(c.amount)] }));
        rows.push({ key: 't', cls: 'total', cells: ['', 'Total', '', '', '', '', '', '', R.amt(list.reduce((t, c) => t + c.amount, 0))] });
        return { type: 'table', columns: [{ label: 'Inst. Date', w: '90px' }, { label: 'Instrument', w: '130px' }, { label: 'Type', w: '70px' }, { label: 'Party' }, { label: 'Bank', w: '130px' }, { label: 'Voucher' }, { label: 'Bank Date', w: '90px' }, { label: 'Status', w: '90px' }, { label: 'Amount', cls: 'amt', w: '120px' }],
          rows, empty: opts.pdc ? 'No post-dated cheques.' : 'No instruments. Alt+B in a Payment or Receipt voucher records the cheque or transfer details.' };
      }
    });
  },
  ePayments(ledgerId) {
    return new ReportScreen('e-Payments', {
      periodMode: 'period', detailable: false, opts: { picked: new Set() },
      sub: s => 'Payments from ' + App.books.ledger(ledgerId).name + ' without a bank date  ·  Space selects, Alt+E saves the bulk NEFT/RTGS file  ·  ' + s.opts.picked.size + ' selected',
      buttons: s => [{ key: 'Alt+E', label: 'Save File', run: async () => {
          const b = App.books; const ids = s.opts.picked.size ? [...s.opts.picked] : [];
          if (!ids.length) { Toast.show('Select payments with Space first', true); return; }
          const r = b.ePaymentFile(ids);
          if (r.errors.length && !(await Dialog.confirm(r.errors.join('\n') + '\n\nSave the file without these?', 'e-Payment'))) return;
          if (!r.rows.length) return;
          const p = await Store.saveFile({ defaultName: 'Bulk payments ' + b.ledger(ledgerId).name + ' ' + App.date() + '.csv', content: r.csv, filters: [{ name: 'CSV', extensions: ['csv'] }] });
          if (p) Toast.show('Saved ' + r.rows.length + ' payment(s), ' + LK.fmtAmount(r.total) + '. Map the columns once in your bank\'s bulk upload screen.');
        } },
        { key: 'Alt+A', label: 'Payment Advice', run: () => { const r = s.curRow(); if (r && r.e) App.push(new BankPrintScreen('advice', r.e.vid, 'Payment Advice')); } }],
      onKey: (s, k) => { if (k === 'Space') { const r = s.curRow(); if (r && r.e) { if (s.opts.picked.has(r.e.vid)) s.opts.picked.delete(r.e.vid); else s.opts.picked.add(r.e.vid); s.rebuild(); } return true; } return false; },
      build: s => {
        const b = App.books;
        const list = b.bankEntries(ledgerId, s.period.from, s.period.to).filter(e => e.amount < 0 && !e.bankDate && e.type === 'Payment');
        const rows = list.map(e => { const p = e.partyId && b.ledger(e.partyId); return { key: e.vid, e, cls: s.opts.picked.has(e.vid) ? 'bold' : '', drill: () => App.push(new VoucherScreen({ id: e.vid })),
          cells: [s.opts.picked.has(e.vid) ? '✓' : '', LK.fmtDate(e.date), e.label, e.party, p && p.accountNo ? p.accountNo : 'no account', p && p.ifsc ? p.ifsc : '', R.amt(-e.amount)] }; });
        return { type: 'table', columns: [{ label: '', w: '24px' }, { label: 'Date', w: '90px' }, { label: 'Voucher' }, { label: 'Beneficiary' }, { label: 'Account', w: '150px' }, { label: 'IFSC', w: '110px' }, { label: 'Amount', cls: 'amt', w: '120px' }], rows, empty: 'No unreconciled payments in this period.' };
      }
    });
  }
});

function bankingMenu() {
  const need = async (fn) => { const l = await BankUI.chooseBank(); if (l) fn(l); };
  return new MenuScreen('Banking', { menuTitle: 'Banking', sections: () => [
    { header: 'Reconciliation', items: [
      { label: 'Bank Reconciliation', mn: 'R', run: () => need(l => App.push(Reports.brs(l.id))) },
      { label: 'Import Bank Statement', mn: 'I', run: () => need(l => BankUI.importStatement(l.id, () => App.push(Reports.brs(l.id)))) },
      { label: 'Statement Lines', mn: 'L', run: () => need(l => App.push(Reports.bankStatement(l.id))) }] },
    { header: 'Cheques and Payments', items: [
      { label: 'Cheque Register', mn: 'C', run: () => App.push(Reports.chequeRegister()) },
      { label: 'Post-dated Cheques', mn: 'P', run: () => App.push(Reports.chequeRegister({ pdc: true })) },
      { label: 'Cheque Printing', mn: 'H', run: () => App.push(Reports.chequeRegister()), hint: 'Alt+C on a cheque' },
      { label: 'Deposit Slip', mn: 'D', run: () => need(async l => { const d = await Dialog.date('Deposit slip for cheques received up to', App.date()); if (d) App.push(new BankPrintScreen('slip', { ledgerId: l.id, date: d }, 'Deposit Slip')); }) },
      { label: 'Payment Advice', mn: 'A', run: () => need(l => App.push(Reports.ePayments(l.id))), hint: 'Alt+A on a payment' },
      { label: 'e-Payments (bulk NEFT/RTGS file)', mn: 'E', run: () => need(l => App.push(Reports.ePayments(l.id))) }] },
    { header: 'Settings', items: [{ label: 'Banking Settings (UPI)', mn: 'S', run: () => App.push(bankSettingsForm()) }] }] });
}

/* ---------------------------------------------------------------- hooks: voucher Alt+B, invoice UPI QR, Gateway, Go To */
(function extendVoucher() {
  const buttons = VoucherScreen.prototype.buttons;
  VoucherScreen.prototype.buttons = function () {
    const btns = buttons.call(this);
    if (['Payment', 'Receipt', 'Contra', 'Journal'].includes(this.vtype.base)) btns.push({ key: 'Alt+B', label: this.st && this.st.instrument ? 'Bank Details ✓' : 'Bank Details', run: () => BankUI.instrumentForm(this), off: this.readOnly });
    return btns;
  };
})();
(function extendPrint() {
  const sheet = InvoicePrintScreen.prototype.sheet;
  InvoicePrintScreen.prototype.sheet = function (v, copyLabel) {
    const el = sheet.call(this, v, copyLabel);
    const b = App.books; const s = b.bankSettings(); const t = b.vtype(v.typeId);
    if (!s.upiOnInvoices || !t || t.base !== 'Sales') return el;
    const u = b.upiForVoucher(v); if (!u) return el;
    const box = h('div', { class: 'inv-upi', 'data-notr': true }, qrSvg(u.uri, 96), h('div', null, h('div', { class: 'lbl', text: 'Scan to pay with any UPI app' }), h('b', { text: LK.fmtAmount(u.amount) }), h('div', { text: 'UPI ID: ' + u.upiId })));
    const foot = el.querySelector('.inv-foot'); if (foot) el.insertBefore(box, foot); else el.appendChild(box);
    return el;
  };
})();
Object.assign(Actions, { banking() { if (this.needCompany()) App.push(bankingMenu()); } });
(function extendGoTo() {
  const go = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const off = !App.co;
    const R_ = (label, fn, kw) => ({ label, sectName: 'Banking', keywords: kw, off, action: true, run: fn });
    const bank = f => () => BankUI.chooseBank().then(l => l && f(l));
    return go().concat([
      R_('Banking', () => Actions.banking(), 'bank menu'), R_('Bank Reconciliation', bank(l => App.push(Reports.brs(l.id))), 'brs reconcile statement'),
      R_('Import Bank Statement', bank(l => BankUI.importStatement(l.id, () => App.push(Reports.brs(l.id)))), 'csv mt940 statement'),
      R_('Cheque Register', () => App.push(Reports.chequeRegister()), 'cheque instruments'), R_('Post-dated Cheques', () => App.push(Reports.chequeRegister({ pdc: true })), 'pdc'),
      R_('e-Payments', bank(l => App.push(Reports.ePayments(l.id))), 'neft rtgs bulk payment advice'), R_('Banking Settings', () => App.push(bankSettingsForm()), 'upi qr vpa')]);
  };
})();
