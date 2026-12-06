/* Accounting voucher creation and alteration: single-entry (Account / Party + particulars) and double-entry (Dr/Cr) modes. */
'use strict';

class VoucherScreen extends Screen {
  /** opts: { typeId, date, id (alter), duplicateOf } */
  constructor(opts) {
    super('Accounting Voucher Creation');
    this.opts = opts || {}; this.lp = new ListPanel(); this.cur = null; this.dirty = false; this.readOnly = false;
    const b = App.books;
    const src = this.opts.id ? b.voucher(this.opts.id) : this.opts.duplicateOf ? b.voucher(this.opts.duplicateOf) : null;
    if (this.opts.id) { this.alterId = this.opts.id; this.title = 'Accounting Voucher Alteration'; }
    if (src) this.loadFrom(src, !!this.opts.id);
    else this.newState(this.opts.typeId || (App.co.lastType && b.vtype(App.co.lastType) ? App.co.lastType : b.vtypeByName('Sales').id), this.opts.date || App.date());
  }
  get b() { return App.books; }
  get vtype() { return this.b.vtype(this.st.typeId); }
  get base() { return LK.BASE_BY_NAME[this.vtype.base]; }

  newState(typeId, date) {
    const base = LK.BASE_BY_NAME[this.b.vtype(typeId).base];
    const single = base.single && !this.b.d.features.doubleEntryDefault;
    this.st = { typeId, date, ref: '', narration: '', optional: false, emode: single ? 'single' : 'double', header: '', lines: [this.blankLine(0)] };
    this.dirty = false;
  }
  blankLine(i) { return { side: 'Dr', ledger: '', amount: '' }; }
  loadFrom(v, isAlter) {
    const b = this.b; const base = LK.BASE_BY_NAME[b.vtype(v.typeId).base];
    const name = id => (b.ledger(id) || {}).name || '';
    const st = { typeId: v.typeId, date: v.date, ref: v.ref || '', narration: v.narration || '', optional: !!v.optional, emode: 'double', header: '', lines: [] };
    const first = v.entries[0];
    const restOpposite = v.entries.length >= 2 && v.entries.slice(1).every(e => Math.sign(e.amount) === -Math.sign(first.amount));
    const hdrSide = base.header === 'Dr' ? 1 : -1;
    if (base.single && v.mode === 'single' && restOpposite && Math.sign(first.amount) === hdrSide) {
      st.emode = 'single'; st.header = name(first.ledgerId);
      st.lines = v.entries.slice(1).map(e => ({ side: e.amount > 0 ? 'Dr' : 'Cr', ledger: name(e.ledgerId), amount: LK.fmtAmount(Math.abs(e.amount)) }));
    } else {
      st.lines = v.entries.map(e => ({ side: e.amount > 0 ? 'Dr' : 'Cr', ledger: name(e.ledgerId), amount: LK.fmtAmount(Math.abs(e.amount)) }));
    }
    st.lines.push(this.blankLine());
    this.st = st;
    if (isAlter && v.cancelled) this.readOnly = true;
  }

  // ------------------------------------------------------------ helpers
  headerSign() { return this.base.header === 'Dr' ? 1 : -1; }
  amountOf(ln) { const p = LK.parseAmount(ln.amount || ''); return p && p > 0 ? p : 0; }
  totals() {
    let dr = 0, cr = 0;
    for (const ln of this.st.lines) { if (!ln.ledger) continue; const a = this.amountOf(ln); if (this.st.emode === 'single') { if (this.headerSign() > 0) cr += a; else dr += a; } else if (ln.side === 'Dr') dr += a; else cr += a; }
    if (this.st.emode === 'single') { if (this.headerSign() > 0) dr = cr; else cr = dr; }
    return { dr, cr };
  }
  balanceOf(ledgerName) {
    const l = this.b.ledgerByName(ledgerName); if (!l) return null;
    if (!this.balCache || this.balCache.date !== this.st.date || this.balCache.n !== this.b.d.vouchers.length) {
      let from = this.b.fyStart(this.st.date); if (from < this.b.company.booksFrom) from = this.b.company.booksFrom;
      this.balCache = { date: this.st.date, n: this.b.d.vouchers.length, map: this.b.balances(from, this.st.date) };
    }
    const x = this.balCache.map.get(l.id); return x ? x.closing : 0;
  }
  curBalText(name) {
    if (!this.b.d.features.showCurBal) return '';
    const c = this.balanceOf(name); if (c === null) return '';
    return 'Cur Bal: ' + LK.fmtDrCr(c);
  }
  normalize() {
    const L = this.st.lines;
    for (let i = L.length - 2; i >= 0; i--) if (!L[i].ledger) L.splice(i, 1);
    if (!L.length || L[L.length - 1].ledger) L.push(this.blankLine());
  }
  ledgerItems(kind) {
    const b = this.b; const base = this.vtype.base;
    let list = b.d.ledgers.slice();
    const cashOnly = (kind === 'hdr' && (base === 'Payment' || base === 'Receipt' || base === 'Contra')) || (kind === 'line' && base === 'Contra');
    if (cashOnly) list = list.filter(l => b.isCashBank(l.id));
    list.sort((x, y) => x.name.localeCompare(y.name));
    const items = list.map(l => ({ label: l.name, alias: l.alias, sub: l.isPnL ? 'Primary' : (b.group(l.groupId) || {}).name }));
    if (kind === 'line') items.unshift({ label: 'End of List', eol: true });
    return items;
  }
  fieldOrder() {
    const f = [];
    if (this.base.ref) f.push('ref');
    if (this.st.emode === 'single') f.push('hdr');
    this.st.lines.forEach((ln, i) => { if (this.st.emode === 'double') f.push('l' + i + '.s'); f.push('l' + i + '.l'); if (ln.ledger) f.push('l' + i + '.a'); });
    f.push('narr');
    return f;
  }

  // ------------------------------------------------------------ rendering
  mount() { this.root = h('div', { class: 'vch' }); this.el.appendChild(this.root); this.el.appendChild(this.lp.el); }
  show() {
    if (this.pendingLedger) { const { fid, name } = this.pendingLedger; this.pendingLedger = null; this.balCache = null; this.applyLedger(fid, name); return; }
    this.balCache = null; this.render();
  }
  render() {
    const st = this.st, b = this.b, base = this.base;
    this.title = this.alterId ? 'Accounting Voucher Alteration' : 'Accounting Voucher Creation';
    this.normalize();
    const number = this.alterId ? b.voucher(this.alterId).number : b.nextNumber(st.typeId, st.date);
    const inp = (fid, value, cls) => h('input', { class: 'finput' + (cls ? ' ' + cls : ''), value, dataset: { fid }, autocomplete: 'off', spellcheck: 'false',
      readonly: this.readOnly || fid.endsWith('.s'), oninput: e => this.onInput(fid, e.target.value), onmousedown: () => setTimeout(() => this.focus(fid), 0) });
    const head = h('div', { class: 'vch-head' },
      h('div', null, h('span', { class: 'vch-type', text: this.vtype.name }), h('span', { class: 'vch-no' }, 'No. ', h('b', null, String(number))),
        st.optional ? h('span', { class: 'badge', text: 'Optional' }) : null, this.readOnly ? h('span', { class: 'badge red', text: 'Cancelled' }) : null,
        h('span', { class: 'badge', style: { background: '#e5ebf7', color: '#2e4170' }, text: st.emode === 'single' ? 'Single entry' : 'Double entry (Dr/Cr)' })),
      h('div', { class: 'vch-date' }, h('div', { class: 'd', text: LK.fmtDateLong(st.date) }), h('div', { class: 'w', text: LK.weekday(st.date) })));
    const fields = h('div', { class: 'vch-fields' });
    if (base.ref) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.ref }), inp('ref', st.ref)));
    if (st.emode === 'single') {
      fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.headerLabel }), inp('hdr', st.header)));
      fields.appendChild(h('div', { class: 'curbal', text: st.header ? this.curBalText(st.header).replace('Cur Bal', 'Current balance') : '' }));
    }
    const tbl = h('table', { class: 'vtable' });
    if (st.emode === 'single') tbl.appendChild(h('thead', null, h('tr', null, h('th', { text: 'Particulars' }), h('th', { class: 'amt', text: 'Amount' }))));
    else tbl.appendChild(h('thead', null, h('tr', null, h('th', { class: 'side', text: '' }), h('th', { text: 'Particulars' }), h('th', { class: 'amt', text: 'Debit' }), h('th', { class: 'amt', text: 'Credit' }))));
    const tb = h('tbody');
    st.lines.forEach((ln, i) => {
      const ledgerCell = h('td', null, inp('l' + i + '.l', ln.ledger));
      if (st.emode === 'single') {
        tb.appendChild(h('tr', null, ledgerCell, h('td', { class: 'amt' }, ln.ledger ? inp('l' + i + '.a', ln.amount, 'amt') : null)));
      } else {
        const a = ln.ledger ? inp('l' + i + '.a', ln.amount, 'amt') : null;
        tb.appendChild(h('tr', null, h('td', null, inp('l' + i + '.s', ln.side, 'tiny')), ledgerCell,
          h('td', { class: 'amt' }, ln.side === 'Dr' ? a : null), h('td', { class: 'amt' }, ln.side === 'Cr' ? a : null)));
      }
      if (ln.ledger && this.b.d.features.showCurBal) tb.appendChild(h('tr', null, st.emode === 'double' ? h('td') : null, h('td', { class: 'cb', text: this.curBalText(ln.ledger) })));
    });
    tbl.appendChild(tb);
    this.totEl = h('div', { class: 'vtotals' });
    const foot = h('div', { class: 'vch-foot' }, h('div', { class: 'vrow' }, h('label', { text: 'Narration' }), inp('narr', st.narration)), this.totEl);
    this.root.innerHTML = '';
    this.root.appendChild(head); this.root.appendChild(fields); this.root.appendChild(h('div', { class: 'vlines' }, tbl)); this.root.appendChild(foot);
    this.updateTotals();
    App.chrome();
  }
  updateTotals() {
    const { dr, cr } = this.totals();
    this.totEl.innerHTML = '';
    if (this.st.emode === 'single') this.totEl.appendChild(h('div', null, 'Total: ', LK.fmtAmount(dr)));
    else {
      this.totEl.appendChild(h('div', null, h('span', { text: 'Debit: ' + LK.fmtAmount(dr) }), h('span', { text: 'Credit: ' + LK.fmtAmount(cr) })));
      if (dr !== cr) this.totEl.appendChild(h('div', { class: 'diff', text: 'Difference: ' + LK.fmtAmount(Math.abs(dr - cr)) + (dr > cr ? ' Dr' : ' Cr') }));
    }
  }
  input(fid) { return this.root.querySelector('[data-fid="' + fid + '"]'); }
  focus(fid) {
    fid = fid || this.cur || this.fieldOrder()[0];
    const order = this.fieldOrder();
    if (!order.includes(fid)) fid = order[0];
    const el = this.input(fid); if (!el) return;
    this.cur = fid; el.focus(); el.select();
    if (fid === 'hdr' || /\.l$/.test(fid)) {
      const kind = fid === 'hdr' ? 'hdr' : 'line';
      this.lp.show({ title: 'List of Ledger Accounts', items: this.ledgerItems(kind), filter: '', selectLabel: el.value || (kind === 'line' && this.lineCount() ? 'End of List' : ''),
        onCreate: this.readOnly ? null : () => this.createLedger(fid), createLabel: 'Ledger', onClickPick: it => { el.value = it.label; this.enter(); } });
    } else this.lp.hide();
  }
  lineCount() { return this.st.lines.filter(l => l.ledger).length; }
  lineIdx(fid) { const m = /^l(\d+)\./.exec(fid); return m ? +m[1] : -1; }
  onInput(fid, val) {
    if (this.readOnly) return;
    this.dirty = true;
    if (fid === 'ref') this.st.ref = val;
    else if (fid === 'narr') this.st.narration = val;
    else if (fid === 'hdr') { this.lp.setFilter(val); }
    else if (/\.l$/.test(fid)) { this.lp.setFilter(val); }
    else if (/\.a$/.test(fid)) { this.st.lines[this.lineIdx(fid)].amount = val; this.updateTotals(); }
  }

  // ------------------------------------------------------------ navigation and entry
  next(fid) { const o = this.fieldOrder(); const i = o.indexOf(fid); return o[Math.min(o.length - 1, i + 1)]; }
  prev(fid) { const o = this.fieldOrder(); const i = o.indexOf(fid); return o[Math.max(0, i - 1)]; }
  applyLedger(fid, name) {
    this.dirty = true;
    if (fid === 'hdr') { this.st.header = name; this.render(); this.focus(this.st.lines.findIndex(l => !l.ledger) >= 0 && this.lineCount() === 0 ? 'l0.l' : this.next('hdr')); return; }
    const i = this.lineIdx(fid); const ln = this.st.lines[i];
    ln.ledger = name;
    if (this.st.emode === 'double' && !this.amountOf(ln)) {
      const t = this.totalsExcept(i); const diff = t.dr - t.cr;
      if (diff > 0 && ln.side === 'Cr') ln.amount = LK.fmtAmount(diff);
      if (diff < 0 && ln.side === 'Dr') ln.amount = LK.fmtAmount(-diff);
    }
    this.render(); this.focus('l' + i + '.a');
  }
  totalsExcept(i) {
    let dr = 0, cr = 0;
    this.st.lines.forEach((ln, j) => { if (j === i || !ln.ledger) return; const a = this.amountOf(ln); if (ln.side === 'Dr') dr += a; else cr += a; });
    return { dr, cr };
  }
  endLines() {
    if (!this.lineCount()) { Toast.show('Enter at least one ledger line', true); return; }
    for (const ln of this.st.lines) if (ln.ledger && !this.amountOf(ln)) { Toast.show('Enter an amount for ' + ln.ledger, true); return; }
    if (this.st.emode === 'double') {
      const { dr, cr } = this.totals();
      if (dr !== cr) { Toast.show('Debit and credit totals do not match (difference ' + LK.fmtAmount(Math.abs(dr - cr)) + ')', true); return; }
    }
    this.focus('narr');
  }
  async enter() {
    const fid = this.cur; const el = this.input(fid); if (!el) return;
    if (this.readOnly) { if (fid !== 'narr') this.focus(this.next(fid)); return; }
    if (fid === 'ref') { this.st.ref = el.value; this.focus(this.next(fid)); return; }
    if (fid === 'narr') { this.st.narration = el.value; return this.askAccept(); }
    if (fid === 'hdr') {
      const it = this.lp.resolve(el.value);
      if (!it || it.eol) { Toast.show('Select a ledger from the list (Alt+C to create one)', true); return; }
      return this.applyLedger('hdr', it.label);
    }
    const i = this.lineIdx(fid); const ln = this.st.lines[i];
    if (/\.s$/.test(fid)) { this.focus('l' + i + '.l'); return; }
    if (/\.l$/.test(fid)) {
      const txt = el.value.trim();
      if (!txt) { if (ln.ledger && i < this.st.lines.length - 1) { this.focus('l' + i + '.a'); return; } return this.endLines(); }
      const it = this.lp.resolve(txt);
      if (!it) { Toast.show('Select a ledger from the list (Alt+C to create one)', true); return; }
      if (it.eol) { if (ln.ledger) { ln.ledger = ''; ln.amount = ''; this.render(); } return this.endLines(); }
      return this.applyLedger(fid, it.label);
    }
    if (/\.a$/.test(fid)) {
      const p = LK.parseAmount(el.value);
      if (!p || p <= 0) { Toast.show('Enter a valid amount', true); return; }
      ln.amount = LK.fmtAmount(p);
      this.normalize();
      const nextIdx = this.st.lines.findIndex((l, j) => j > i && !l.ledger);
      if (this.st.emode === 'double') {
        const { dr, cr } = this.totals();
        const nl = this.st.lines[nextIdx]; if (nl) nl.side = dr > cr ? 'Cr' : cr > dr ? 'Dr' : (ln.side === 'Dr' ? 'Cr' : 'Dr');
        this.render(); this.focus(nl ? 'l' + nextIdx + '.s' : 'narr');
        if (nl && dr === cr && this.lineCount() >= 2) this.focus('l' + nextIdx + '.l');
      } else { this.render(); this.focus(nextIdx >= 0 ? 'l' + nextIdx + '.l' : 'narr'); }
    }
  }
  setSide(fid, side) { const i = this.lineIdx(fid); this.st.lines[i].side = side; this.dirty = true; this.render(); this.focus(fid); }
  removeLine() {
    const i = this.lineIdx(this.cur); if (i < 0 || this.readOnly) return;
    if (!this.st.lines[i].ledger) return;
    this.st.lines.splice(i, 1); this.dirty = true; this.render(); this.focus('l' + Math.min(i, this.st.lines.length - 1) + '.l');
  }
  createLedger(fid) {
    const el = this.input(fid); const typed = el ? el.value.trim() : '';
    const base = this.vtype.base;
    let groupName = '';
    if (fid === 'hdr' && (base === 'Payment' || base === 'Receipt' || base === 'Contra')) groupName = 'Bank Accounts';
    else if (fid === 'hdr' && (base === 'Sales' || base === 'Debit Note')) groupName = 'Sundry Debtors';
    else if (fid === 'hdr' && (base === 'Purchase' || base === 'Credit Note')) groupName = 'Sundry Creditors';
    Actions.createLedger({ name: typed, groupName, onCreated: l => { this.pendingLedger = { fid, name: l.name }; } });
  }
  changeType(base) {
    if (this.readOnly) return;
    const t = this.b.vtypesOfBase(base)[0]; if (!t) return;
    this.setTypeId(t.id);
  }
  setTypeId(id) {
    const nb = LK.BASE_BY_NAME[this.b.vtype(id).base];
    this.st.typeId = id;
    if (this.st.emode === 'single' && !nb.single) this.toDouble();
    else if (this.st.emode === 'double' && nb.single && !this.lineCount()) this.st.emode = 'single';
    this.render(); this.focus(this.fieldOrder()[0]);
  }
  toDouble() {
    if (this.st.emode !== 'single') return;
    const hs = this.headerSign() > 0 ? 'Dr' : 'Cr', os = hs === 'Dr' ? 'Cr' : 'Dr';
    const lines = this.st.lines.filter(l => l.ledger).map(l => ({ side: os, ledger: l.ledger, amount: l.amount }));
    if (this.st.header) lines.unshift({ side: hs, ledger: this.st.header, amount: LK.fmtAmount(lines.reduce((s, l) => s + this.amountOf(l), 0)) });
    this.st.lines = lines; this.st.emode = 'double'; this.st.header = '';
  }
  toggleMode() {
    if (this.readOnly) return;
    if (this.st.emode === 'single') { this.toDouble(); this.dirty = true; this.render(); this.focus(this.fieldOrder()[0]); return; }
    if (!this.base.single) { Toast.show(this.vtype.name + ' vouchers use double entry only'); return; }
    const filled = this.st.lines.filter(l => l.ledger);
    const hs = this.headerSign() > 0 ? 'Dr' : 'Cr';
    if (filled.length) {
      const hdr = filled[0];
      if (hdr.side !== hs || filled.slice(1).some(l => l.side === hs)) { Toast.show('Cannot switch: single entry needs one ' + hs + ' line (the ' + this.base.headerLabel + ') first and the rest opposite', true); return; }
      this.st.header = hdr.ledger; this.st.lines = filled.slice(1).map(l => Object.assign({}, l));
    }
    this.st.emode = 'single'; this.dirty = true; this.render(); this.focus(this.fieldOrder()[0]);
  }
  buildEntries() {
    const b = this.b; const st = this.st;
    const lines = st.lines.filter(l => l.ledger);
    const res = [];
    if (st.emode === 'single') {
      const hl = b.ledgerByName(st.header); if (!hl) throw new LK.LedgerError(this.base.headerLabel + ' is not selected');
      const total = lines.reduce((s, l) => s + this.amountOf(l), 0);
      res.push({ ledgerId: hl.id, amount: this.headerSign() * total });
      for (const l of lines) { const x = b.ledgerByName(l.ledger); if (!x) throw new LK.LedgerError('Ledger not found: ' + l.ledger); res.push({ ledgerId: x.id, amount: -this.headerSign() * this.amountOf(l) }); }
    } else {
      for (const l of lines) { const x = b.ledgerByName(l.ledger); if (!x) throw new LK.LedgerError('Ledger not found: ' + l.ledger); res.push({ ledgerId: x.id, amount: (l.side === 'Dr' ? 1 : -1) * this.amountOf(l) }); }
    }
    return res;
  }
  async askAccept() { if (await Dialog.confirm('Accept?', 'Accept?')) this.save(); else this.focus(); }
  async save() {
    if (this.readOnly) { Toast.show('This voucher is cancelled and cannot be altered. Alt+D deletes it.', true); return; }
    const b = this.b; const st = this.st;
    const c = this.cur && this.input(this.cur);
    if (c && this.cur === 'narr') st.narration = c.value;
    if (c && this.cur === 'ref') st.ref = c.value;
    let entries;
    try {
      entries = this.buildEntries();
      if (st.emode === 'double') { const { dr, cr } = this.totals(); if (dr !== cr) throw new LK.LedgerError('Debit and credit totals do not match'); }
      b.validateVoucher({ typeId: st.typeId, date: st.date, entries });
    } catch (e) { Toast.show(e.message, true); this.focus(); return; }
    if (b.d.features.warnNegativeCash && !st.optional) {
      const old = this.alterId ? b.voucher(this.alterId) : null;
      for (const e of entries) {
        if (e.amount >= 0 || !b.isCash(e.ledgerId)) continue;
        const after = this.balanceOf(b.ledger(e.ledgerId).name) + entries.filter(x => x.ledgerId === e.ledgerId).reduce((s, x) => s + x.amount, 0)
          - (old && !old.cancelled && !old.optional && old.date <= st.date ? old.entries.filter(x => x.ledgerId === e.ledgerId).reduce((s, x) => s + x.amount, 0) : 0);
        if (after < 0) {
          if (!(await Dialog.confirm('Cash balance of "' + b.ledger(e.ledgerId).name + '" will be negative (' + LK.fmtDrCr(after) + ').\nSave anyway?', 'Negative Cash'))) { this.focus(); return; }
          break;
        }
      }
    }
    try {
      const v = b.saveVoucher({ id: this.alterId, typeId: st.typeId, date: st.date, ref: st.ref, narration: st.narration, entries, mode: st.emode, optional: st.optional });
      App.co.lastType = st.typeId;
      await App.persist();
      Toast.show((this.alterId ? 'Altered: ' : 'Saved: ') + b.voucherLabel(v));
      this.dirty = false;
      if (this.alterId) { App.pop(); return; }
      const keepEmode = st.emode;
      this.newState(st.typeId, st.date);
      if (this.base.single) this.st.emode = keepEmode;
      this.balCache = null; this.render(); this.focus(this.fieldOrder()[0]);
    } catch (e) { Toast.show(e.message, true); this.focus(); }
  }
  async escape() {
    if (this.dirty && !(await Dialog.confirm('Quit without saving this voucher?', 'Quit?'))) { this.focus(); return; }
    App.pop();
  }
  async changeDate() {
    const d = await Dialog.date('Voucher Date', this.st.date); if (!d) return;
    if (d < this.b.company.booksFrom) { Toast.show('Date is before the books beginning date', true); return; }
    this.st.date = d; this.dirty = true; if (!this.alterId) App.setDate(d); this.balCache = null; this.render(); this.focus();
  }
  async otherVoucher() {
    const items = this.b.d.voucherTypes.map(t => ({ label: t.name, value: t.id, hint: t.base === t.name ? '' : t.base }));
    const it = await pick({ title: 'Change Voucher Type', items, mode: 'filter', selected: this.st.typeId });
    if (it) this.setTypeId(it.value);
  }
  async navigate(d) {
    const list = this.b.sortedVouchers(); if (!list.length) { Toast.show('No vouchers yet'); return; }
    let i;
    if (!this.alterId) { if (d > 0) return; i = list.length - 1; }
    else { i = list.findIndex(v => v.id === this.alterId) + d; }
    if (this.dirty && !(await Dialog.confirm('Discard changes to this voucher?', 'Quit?'))) return;
    if (i < 0) { Toast.show('This is the first voucher'); return; }
    if (i >= list.length) { App.replace(new VoucherScreen({ typeId: this.st.typeId, date: this.st.date })); return; }
    App.replace(new VoucherScreen({ id: list[i].id }));
  }
  recallNarration(sameParty) {
    const b = this.b;
    const list = b.sortedVouchers().filter(v => v.id !== this.alterId && v.narration);
    let v;
    if (sameParty) {
      const name = this.st.emode === 'single' ? this.st.header : (this.st.lines[0] || {}).ledger;
      const l = b.ledgerByName(name || ''); if (!l) { Toast.show('Select the party first'); return; }
      v = list.reverse().find(x => x.entries.some(e => e.ledgerId === l.id));
    } else v = list.reverse().find(x => x.typeId === this.st.typeId);
    if (!v) { Toast.show('No earlier narration found'); return; }
    this.st.narration = v.narration; this.dirty = true; this.render(); this.focus('narr');
  }
  async deleteThis() {
    if (!this.alterId) return;
    if (!(await Dialog.confirm('Delete this voucher?', 'Delete?'))) { this.focus(); return; }
    this.b.deleteVoucher(this.alterId); await App.persist(); Toast.show('Voucher deleted'); this.dirty = false; App.pop();
  }
  async cancelThis() {
    if (!this.alterId || this.readOnly) return;
    if (!(await Dialog.confirm('Cancel this voucher?\nIts number is kept and its amounts are removed from the books.', 'Cancel Voucher?'))) { this.focus(); return; }
    this.b.cancelVoucher(this.alterId); await App.persist(); Toast.show('Voucher cancelled'); this.dirty = false; App.pop();
  }
  buttons() {
    const ro = this.readOnly; const base = this.vtype.base;
    const vb = n => ({ key: LK.BASE_BY_NAME[n].key, label: n, run: () => this.changeType(n), off: ro || base === n });
    return [
      { key: 'F2', label: 'Date', run: () => this.changeDate(), off: ro },
      vb('Contra'), vb('Payment'), vb('Receipt'), vb('Journal'), vb('Sales'), vb('Purchase'),
      { key: 'F10', label: 'Other Vouchers', run: () => this.otherVoucher(), off: ro },
      vb('Debit Note'), vb('Credit Note'),
      { key: 'Ctrl+H', label: 'Change Mode', run: () => this.toggleMode(), off: ro },
      { key: 'Ctrl+L', label: this.st.optional ? 'Regular' : 'Optional', run: () => { this.st.optional = !this.st.optional; this.dirty = true; this.render(); this.focus(); }, off: ro },
      { key: 'Ctrl+A', label: 'Accept', run: () => this.save(), off: ro },
      { key: 'Alt+D', label: 'Delete', run: () => this.deleteThis(), off: !this.alterId },
      { key: 'Alt+X', label: 'Cancel Vch', run: () => this.cancelThis(), off: !this.alterId || ro },
      { key: 'Alt+2', label: 'Duplicate', run: () => App.push(new VoucherScreen({ duplicateOf: this.alterId })), off: !this.alterId },
      { key: 'Ctrl+D', label: 'Remove Line', run: () => this.removeLine(), off: ro },
      { key: 'Alt+C', label: 'Create Master', run: () => this.altC(), off: ro }
    ];
  }
  bottom() {
    return [{ key: 'A', label: 'Accept (Ctrl+A)', run: () => this.save() }, { key: 'D', label: 'Delete (Alt+D)', run: () => this.deleteThis(), off: !this.alterId },
      { key: 'X', label: 'Cancel Vch (Alt+X)', run: () => this.cancelThis(), off: !this.alterId }, { key: '2', label: 'Duplicate (Alt+2)', off: !this.alterId, run: () => App.push(new VoucherScreen({ duplicateOf: this.alterId })) },
      { key: 'PgUp', label: 'Previous Vch', run: () => this.navigate(-1) }, { key: 'PgDn', label: 'Next Vch', run: () => this.navigate(1) }];
  }
  altC() {
    const fid = this.cur || '';
    if (fid === 'hdr' || /\.l$/.test(fid)) return this.createLedger(fid);
    if (/\.a$/.test(fid)) return Calc.open();
    return this.createLedger(this.st.emode === 'single' && !this.st.header ? 'hdr' : 'l' + this.st.lines.findIndex(l => !l.ledger) + '.l');
  }
  printInfo() { return { title: this.vtype.name + ' Voucher', sub: LK.fmtDateLong(this.st.date) }; }
  onKey(k) {
    const fid = this.cur; if (!fid) return false;
    const isList = (fid === 'hdr' || /\.l$/.test(fid)) && this.lp.open;
    if (k === 'Enter' || k === 'Tab') { this.enter(); return true; }
    if (k === 'Escape') { this.escape(); return true; }
    if (k === 'Shift+Tab' || (k === 'ArrowUp' && !isList)) { this.focus(this.prev(fid)); return true; }
    if (k === 'ArrowDown' && !isList) { if (/\.a$/.test(fid) || fid === 'narr' || fid === 'ref') return true; this.focus(this.next(fid)); return true; }
    if (isList) {
      if (k === 'ArrowDown') { this.lp.move(1); return true; }
      if (k === 'ArrowUp') { this.lp.move(-1); return true; }
      if (k === 'Ctrl+Enter') { const l = this.b.ledgerByName(this.input(fid).value); if (l) Actions.alterLedger(l.id); return true; }
    }
    if (k === 'PageUp') { this.navigate(-1); return true; }
    if (k === 'PageDown') { this.navigate(1); return true; }
    if (/\.s$/.test(fid)) {
      if (k === 'D') { this.setSide(fid, 'Dr'); return true; }
      if (k === 'C') { this.setSide(fid, 'Cr'); return true; }
      if (k === 'Space') { this.setSide(fid, this.st.lines[this.lineIdx(fid)].side === 'Dr' ? 'Cr' : 'Dr'); return true; }
      if (k.length === 1) return true;
    }
    if (k === 'Alt+R') { this.recallNarration(true); return true; }
    if (k === 'Ctrl+R') { this.recallNarration(false); return true; }
    if (k === 'Backspace') { const el = this.input(fid); if (el && !el.value && fid !== this.fieldOrder()[0]) { this.focus(this.prev(fid)); return true; } }
    return false;
  }
}
