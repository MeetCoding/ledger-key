/* Voucher creation and alteration.
   Modes: 'single' (Account / Party + particulars), 'double' (Dr/Cr lines), 'item' (Item Invoice or inventory voucher),
   'sj' (Stock Journal: source + destination), 'phys' (Physical Stock). */
'use strict';

const SEC_TITLE = { i: 'Particulars', s: 'Source (Consumption)', d: 'Destination (Production)', p: 'Physical Stock' };

class VoucherScreen extends Screen {
  /** opts: { typeId, date, id (alter), duplicateOf } */
  constructor(opts) {
    super('Accounting Voucher Creation');
    this.opts = opts || {}; this.lp = new ListPanel(); this.cur = null; this.dirty = false; this.readOnly = false;
    const b = App.books;
    const src = this.opts.id ? b.voucher(this.opts.id) : this.opts.duplicateOf ? b.voucher(this.opts.duplicateOf) : null;
    if (this.opts.id) this.alterId = this.opts.id;
    if (src) this.loadFrom(src, !!this.opts.id);
    else this.newState(this.opts.typeId || (App.co.lastType && b.vtype(App.co.lastType) ? App.co.lastType : b.vtypeByName('Sales').id), this.opts.date || App.date());
  }
  get b() { return App.books; }
  get f() { return this.b.d.features; }
  get vtype() { return this.b.vtype(this.st.typeId); }
  get base() { return LK.BASE_BY_NAME[this.vtype.base]; }
  get inventoryOn() { return !!this.f.maintainInventory; }
  isInvMode() { return ['item', 'sj', 'phys'].includes(this.st.emode); }
  defaultMode(base) {
    if (base.special) return base.special;
    if (base.invOnly) return 'item';
    if (base.inv && this.inventoryOn && this.b.d.items.length && !this.f.doubleEntryDefault) return 'item'; // Item Invoice once stock items exist
    return base.single && !this.f.doubleEntryDefault ? 'single' : 'double';
  }
  sectionsFor(emode) { return emode === 'item' ? ['i'] : emode === 'sj' ? ['s', 'd'] : emode === 'phys' ? ['p'] : []; }
  blankLine() { return { side: 'Dr', ledger: '', amount: '' }; }
  blankRow() { return { item: '', godown: '', batch: '', qty: null, rate: null, discBp: 0, amount: null, expiry: '', mfg: '' }; }

  newState(typeId, date) {
    const base = LK.BASE_BY_NAME[this.b.vtype(typeId).base];
    const emode = this.defaultMode(base);
    this.st = { typeId, date, ref: '', narration: '', optional: false, emode, header: '', alloc: '', trackRef: '', priceLevel: '', lines: [this.blankLine()], sec: {},
      orderIds: [], dueDate: '', pos: '', shipTo: '', challan: null, instrument: null, postDated: false };
    for (const s of this.sectionsFor(emode)) this.st.sec[s] = [this.blankRow()];
    if (emode === 'item' && !base.invOnly) { const a = this.defaultAlloc(base); if (a) this.st.alloc = a; }
    this.dirty = false;
  }
  defaultAlloc(base) {
    const grp = base.allocLabel === 'Sales ledger' ? 'Sales Accounts' : 'Purchase Accounts';
    const g = this.b.groupByName(grp); if (!g) return '';
    const set = this.b.groupsUnder(g.id); const list = this.b.d.ledgers.filter(l => set.has(l.groupId));
    return list.length === 1 ? list[0].name : '';
  }
  loadFrom(v, isAlter) {
    const b = this.b; const base = LK.BASE_BY_NAME[b.vtype(v.typeId).base];
    const name = id => (b.ledger(id) || {}).name || '';
    const st = { typeId: v.typeId, date: v.date, ref: v.ref || '', narration: v.narration || '', optional: !!v.optional, emode: 'double', header: '', alloc: '', trackRef: v.trackRef || '',
      priceLevel: v.priceLevel || '', lines: [], sec: {}, orderIds: (v.orderIds || []).slice(), dueDate: v.dueDate || '', pos: v.pos ? LK.stateLabel(v.pos) : '', shipTo: name(v.shipToId),
      challan: v.challan ? Object.assign({}, v.challan) : null, instrument: v.instrument ? Object.assign({}, v.instrument) : null, postDated: !!v.postDated };
    const hs = base.header === 'Dr' ? 1 : -1;
    const hasItems = v.items && v.items.length;
    if (base.special || base.invOnly || (hasItems && v.mode === 'item')) {
      st.emode = base.special || 'item';
      for (const s of this.sectionsFor(st.emode)) st.sec[s] = [];
      for (const x of v.items || []) {
        const it = b.item(x.itemId); const g = b.godown(x.godownId);
        const row = { item: it ? it.name : '', godown: g ? g.name : '', batch: x.batch || '', qty: x.qty, rate: x.rate, discBp: x.discBp || 0, amount: x.amount, expiry: x.expiry || '', mfg: x.mfg || '' };
        const s = st.emode === 'sj' ? (x.dir === 'out' ? 's' : 'd') : st.emode === 'phys' ? 'p' : 'i';
        st.sec[s].push(row);
      }
      for (const s of this.sectionsFor(st.emode)) st.sec[s].push(this.blankRow());
      st.header = name(v.partyId);
      if (!base.invOnly) {
        st.alloc = name(v.allocLedgerId);
        const itemTotal = (v.items || []).reduce((s, x) => s + x.amount, 0);
        const entries = v.entries.slice();
        const pi = entries.findIndex(e => e.ledgerId === v.partyId && Math.sign(e.amount) === hs); if (pi >= 0) entries.splice(pi, 1);
        const ai = entries.findIndex(e => e.ledgerId === v.allocLedgerId && e.amount === -hs * itemTotal); if (ai >= 0) entries.splice(ai, 1);
        st.lines = entries.map(e => ({ side: 'Dr', ledger: name(e.ledgerId), amount: LK.fmtAmount(-hs * e.amount) }));
      }
    } else {
      const first = v.entries[0];
      const restOpposite = v.entries.length >= 2 && v.entries.slice(1).every(e => Math.sign(e.amount) === -Math.sign(first.amount));
      if (base.single && v.mode === 'single' && restOpposite && Math.sign(first.amount) === hs) {
        st.emode = 'single'; st.header = name(first.ledgerId);
        st.lines = v.entries.slice(1).map(e => ({ side: e.amount > 0 ? 'Dr' : 'Cr', ledger: name(e.ledgerId), amount: LK.fmtAmount(Math.abs(e.amount)) }));
      } else st.lines = v.entries.map(e => ({ side: e.amount > 0 ? 'Dr' : 'Cr', ledger: name(e.ledgerId), amount: LK.fmtAmount(Math.abs(e.amount)) }));
    }
    st.lines.push(this.blankLine());
    this.st = st;
    if (isAlter && v.cancelled) this.readOnly = true;
    // tax lines that still equal the computed tax keep following the items when they change
    if (st.emode === 'item' && this.isGstBase()) {
      const g = this.gstPreview(); const exp = g && (g.expected || g.computed);
      if (exp) for (const ln of st.lines) { const l = ln.ledger && b.ledgerByName(ln.ledger); const hd = l && b.taxHead(l.id); if (hd && LK.parseAmount(ln.amount) === { IGST: exp.i, CGST: exp.c, SGST: exp.s, Cess: exp.cs }[hd]) ln.auto = true; }
      this._gp = undefined;
    }
  }

  // ------------------------------------------------------------ GST and orders
  get gstOn() { return !!(this.b.gstOn && this.b.gstOn()); }
  isGstBase() { return this.gstOn && ['Sales', 'Purchase', 'Credit Note', 'Debit Note'].includes(this.vtype.base); }
  orderSideFor() { const n = this.vtype.base; return ['Sales', 'Delivery Note'].includes(n) ? 'sale' : ['Purchase', 'Receipt Note'].includes(n) ? 'purchase' : null; }
  showOrders() { return this.st.emode === 'item' && !!this.f.orderProcessing && this.inventoryOn && !!this.orderSideFor(); }
  showShipTo() { return this.isGstBase() && !!this.f.shipTo && ['Sales', 'Credit Note'].includes(this.vtype.base) && (this.st.emode === 'item' || this.st.emode === 'single'); }
  orderText() { return this.st.orderIds.map(id => this.b.voucher(id)).filter(Boolean).map(o => this.b.orderNo(o)).join(', '); }
  /** The voucher as entered so far, for GST computation (null while incomplete). */
  gstDraft() {
    const b = this.b, st = this.st;
    try {
      const items = this.isInvMode() ? this.buildItems() : [];
      const entries = this.buildEntries();
      const party = b.ledgerByName(st.header); const alloc = b.ledgerByName(st.alloc); const ship = st.shipTo && b.ledgerByName(st.shipTo);
      return { typeId: st.typeId, date: st.date, items, entries, partyId: party && (st.emode === 'item' || st.emode === 'single') ? party.id : null,
        allocLedgerId: alloc && st.emode === 'item' ? alloc.id : null, pos: LK.stateCode(st.pos) || '', shipToId: ship ? ship.id : null };
    } catch (e) { return null; }
  }
  gstPreview() {
    if (!this.isGstBase()) return null;
    if (this._gp !== undefined) return this._gp;
    const d = this.gstDraft();
    try { this._gp = d ? this.b.gstCompute(d) : null; } catch (e) { this._gp = null; }
    return this._gp;
  }
  posHint() {
    const g = this.gstPreview(); if (!g) return this.st.pos ? '' : 'Auto: from the party\'s state';
    return (this.st.pos ? '' : 'Auto: ' + LK.stateLabel(g.pos) + '  ·  ') + (g.inter ? 'Inter-state (IGST)' : 'Intra-state (CGST + ' + (this.b.companyStateIsUT() ? 'UTGST' : 'SGST') + ')') + (g.rcm ? '  ·  Reverse charge' : '') + (g.zero ? '  ·  Zero-rated' : '');
  }
  /** Keeps automatic tax lines in an item invoice equal to the computed tax; `add` inserts the tax ledgers that are missing. */
  syncTaxLines(add) {
    if (!this.isGstBase() || this.st.emode !== 'item' || this.readOnly) return;
    const b = this.b; const L = this.st.lines;
    add = add || L.some(l => l.auto && l.ledger);
    if (!add) return;
    const g = this.gstPreview(); if (!g || g.status === 'none') return;
    const exp = g.expected || g.computed; const want = { IGST: exp.i, CGST: exp.c, SGST: exp.s, Cess: exp.cs };
    const have = {};
    for (const l of L) { const x = l.ledger && b.ledgerByName(l.ledger); const hd = x && b.taxHead(x.id); if (hd && !have[hd]) have[hd] = l; }
    const missing = []; const ids = b.gstTaxLedgers(); let changed = false;
    for (const hd of ['IGST', 'CGST', 'SGST', 'Cess']) {
      const l = have[hd];
      if (l && l.auto) { const a = want[hd] ? LK.fmtAmount(want[hd]) : null; if (!a) { L.splice(L.indexOf(l), 1); changed = true; } else if (l.amount !== a) { l.amount = a; changed = true; } }
      else if (!l && want[hd]) {
        if (!ids[hd]) { missing.push(hd); continue; }
        const nl = { side: 'Dr', ledger: b.ledger(ids[hd]).name, amount: LK.fmtAmount(want[hd]), auto: true };
        const bi = L.findIndex(x => !x.ledger); if (bi >= 0) L.splice(bi, 0, nl); else L.push(nl);
        changed = true;
      }
    }
    if (missing.length && !this._warnedTax) { this._warnedTax = true; Toast.show('No ' + missing.join('/') + ' tax ledger yet: F11 > GST Details can create them', true); }
    if (changed) this.dirty = true;
  }
  async addOrder(p) {
    const b = this.b; const st = this.st;
    if (!st.orderIds.includes(p.order.id)) st.orderIds.push(p.order.id);
    if (!st.header && p.order.partyId) st.header = (b.ledger(p.order.partyId) || {}).name || '';
    const sec = st.sec.i || (st.sec.i = []);
    for (let i = sec.length - 1; i >= 0; i--) if (!sec[i].item) sec.splice(i, 1);
    for (const l of p.lines) {
      const it = b.item(l.itemId); const g = b.godown(l.godownId) || b.mainGodown();
      sec.push({ item: it.name, godown: g.name, batch: '', qty: l.pending, rate: l.rate, discBp: l.discBp || 0, amount: LK.lineAmount(l.pending, l.rate, l.discBp || 0), expiry: '', mfg: '' });
    }
    this.dirty = true; this.render(); this.focus('ord');
    Toast.show('Pending items of order ' + p.orderNo + ' added');
  }
  taxAnalysis() {
    if (!this.isGstBase()) { Toast.show(this.gstOn ? 'GST does not apply to ' + this.vtype.name + ' vouchers' : GST_OFF_MSG); return; }
    this._gp = undefined; const g = this.gstPreview();
    if (!g) { Toast.show('Enter the party and at least one item or ledger first', true); return; }
    taxAnalysis(g, 'Tax Analysis: ' + this.vtype.name);
  }
  printThis() {
    if (!this.alterId) { Toast.show('Save the voucher first (Ctrl+A). F11 "Print voucher after saving" opens the print preview for each new voucher.'); return; }
    App.push(new InvoicePrintScreen(this.alterId));
  }

  // ------------------------------------------------------------ helpers
  headerSign() { return this.base.header === 'Dr' ? 1 : -1; }
  amountOf(ln) { const p = LK.parseAmount(ln.amount || ''); return p && p > 0 ? p : 0; }
  signedAmountOf(ln) { const p = LK.parseAmount(ln.amount || ''); return p || 0; }
  itemTotal() { return (this.st.sec.i || []).filter(r => r.item).reduce((s, r) => s + this.rowAmount(r), 0); }
  rowAmount(r) { return r.amount !== null && r.amount !== undefined ? r.amount : (r.qty && r.rate ? LK.lineAmount(r.qty, r.rate, r.discBp) : 0); }
  extrasTotal() { return this.st.lines.filter(l => l.ledger).reduce((s, l) => s + this.signedAmountOf(l), 0); }
  totals() {
    let dr = 0, cr = 0;
    if (this.st.emode === 'item') { const t = this.itemTotal() + this.extrasTotal(); return { dr: t, cr: t }; }
    for (const ln of this.st.lines) { if (!ln.ledger) continue; const a = this.amountOf(ln); if (this.st.emode === 'single') { if (this.headerSign() > 0) cr += a; else dr += a; } else if (ln.side === 'Dr') dr += a; else cr += a; }
    if (this.st.emode === 'single') { if (this.headerSign() > 0) dr = cr; else cr = dr; }
    return { dr, cr };
  }
  balanceOf(ledgerName) {
    const l = this.b.ledgerByName(ledgerName); if (!l) return null;
    if (!this.balCache || this.balCache.date !== this.st.date || this.balCache.n !== this.b.d.editLog.length) {
      let from = this.b.fyStart(this.st.date); if (from < this.b.company.booksFrom) from = this.b.company.booksFrom;
      this.balCache = { date: this.st.date, n: this.b.d.editLog.length, map: this.b.balances(from, this.st.date) };
    }
    const x = this.balCache.map.get(l.id); return x ? x.closing : 0;
  }
  curBalText(name) {
    if (!this.f.showCurBal) return '';
    const c = this.balanceOf(name); if (c === null) return '';
    return 'Cur Bal: ' + LK.fmtDrCr(c);
  }
  stockText(itemName, godownName) {
    const it = this.b.itemByName(itemName); if (!it) return '';
    const q = this.b.itemQtyAt(it.id, this.st.date);
    let t = 'Stock: ' + this.b.fmtQty(q, it.unitId);
    if (godownName && this.f.multiGodowns) { const g = this.b.godownByName(godownName); if (g) t += '  ·  ' + g.name + ': ' + this.b.fmtQty(this.b.itemQtyAt(it.id, this.st.date, g.id), it.unitId); }
    return t;
  }
  normalize() {
    const L = this.st.lines;
    for (let i = L.length - 2; i >= 0; i--) if (!L[i].ledger) L.splice(i, 1);
    if (!L.length || L[L.length - 1].ledger) L.push(this.blankLine());
    for (const s of Object.keys(this.st.sec)) {
      const R = this.st.sec[s];
      for (let i = R.length - 2; i >= 0; i--) if (!R[i].item) R.splice(i, 1);
      if (!R.length || R[R.length - 1].item) R.push(this.blankRow());
    }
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
  stockItems() {
    const b = this.b; const st = b.stockState(this.st.date);
    const items = b.d.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(it => ({ label: it.name, alias: it.alias, sub: b.fmtQty(st.get(it.id).qty, it.unitId) }));
    items.unshift({ label: 'End of List', eol: true });
    return items;
  }
  showGodown() { return !!this.f.multiGodowns; }
  showBatch(r) { const it = r && this.b.itemByName(r.item); return !!(this.f.batches && it && it.batchWise); }
  showDisc(sec) { return sec === 'i' && !!this.f.discountColumn && !this.base.invOnly; }
  secDir(sec) { return sec === 's' ? 'out' : sec === 'd' ? 'in' : sec === 'p' ? 'phys' : this.base.inv; }
  rowFields(sec, n, r) {
    const f = [sec + n + '.it'];
    if (!r.item) return f;
    if (this.showGodown()) f.push(sec + n + '.gd');
    if (this.showBatch(r)) f.push(sec + n + '.bt');
    f.push(sec + n + '.q');
    if (sec !== 'p') { f.push(sec + n + '.r'); if (this.showDisc(sec)) f.push(sec + n + '.dc'); f.push(sec + n + '.am'); }
    return f;
  }
  fieldOrder() {
    const f = []; const st = this.st; const base = this.base;
    if (base.ref && st.emode !== 'sj' && st.emode !== 'phys') f.push('ref');
    if (st.emode === 'item' && this.f.trackingNumbers && !base.invOnly) f.push('trk');
    if (st.emode === 'single' || st.emode === 'item') f.push('hdr');
    if (base.order) f.push('due');
    if (this.showOrders()) f.push('ord');
    if (this.showShipTo()) f.push('shp');
    if (this.isGstBase()) f.push('pos');
    if (st.emode === 'item' && this.f.priceLevels && base.priceSide === 'sale' && this.b.d.priceLevels.length) f.push('plv');
    if (st.emode === 'item' && !base.invOnly) f.push('alc');
    for (const s of this.sectionsFor(st.emode)) st.sec[s].forEach((r, n) => f.push(...this.rowFields(s, n, r)));
    if (st.emode === 'item' && !base.invOnly) st.lines.forEach((ln, i) => { f.push('l' + i + '.l'); if (ln.ledger) f.push('l' + i + '.a'); });
    if (st.emode === 'single' || st.emode === 'double') st.lines.forEach((ln, i) => { if (st.emode === 'double') f.push('l' + i + '.s'); f.push('l' + i + '.l'); if (ln.ledger) f.push('l' + i + '.a'); });
    f.push('narr');
    return f;
  }
  parseFid(fid) { const m = /^([isdpl])(\d+)\.(\w+)$/.exec(fid || ''); return m ? { sec: m[1], n: +m[2], fld: m[3] } : null; }
  rowOf(fid) { const p = this.parseFid(fid); if (!p) return null; return p.sec === 'l' ? this.st.lines[p.n] : this.st.sec[p.sec][p.n]; }

  // ------------------------------------------------------------ rendering
  mount() { this.root = h('div', { class: 'vch' }); this.el.appendChild(this.root); this.el.appendChild(this.lp.el); }
  show() {
    this.balCache = null;
    if (this.pendingPick) { const { fid, name } = this.pendingPick; this.pendingPick = null; this.applyPick(fid, name); return; }
    this.render();
  }
  render() {
    const st = this.st, b = this.b, base = this.base;
    const inv = this.isInvMode();
    this.title = (inv && base.invOnly ? 'Inventory Voucher ' : 'Accounting Voucher ') + (this.alterId ? 'Alteration' : 'Creation');
    this.normalize();
    this._gp = undefined;
    this.syncTaxLines(false);
    this.normalize();
    const number = this.alterId ? b.voucher(this.alterId).number : b.nextNumber(st.typeId, st.date);
    const inp = (fid, value, cls) => h('input', { class: 'finput' + (cls ? ' ' + cls : ''), value: value == null ? '' : value, dataset: { fid }, autocomplete: 'off', spellcheck: 'false',
      readonly: this.readOnly || fid.endsWith('.s'), oninput: e => this.onInput(fid, e.target.value), onmousedown: () => setTimeout(() => this.focus(fid), 0) });
    const modeName = { single: 'Single entry', double: 'Double entry (Dr/Cr)', item: base.invOnly ? 'Inventory' : 'Item Invoice', sj: 'Stock Journal', phys: 'Physical Stock' }[st.emode];
    const head = h('div', { class: 'vch-head' },
      h('div', null, h('span', { class: 'vch-type', text: this.vtype.name }), h('span', { class: 'vch-no' }, 'No. ', h('b', null, String(number))),
        st.optional ? h('span', { class: 'badge', text: 'Optional' }) : null, this.readOnly ? h('span', { class: 'badge red', text: 'Cancelled' }) : null,
        h('span', { class: 'badge', style: { background: '#e5ebf7', color: '#2e4170' }, text: modeName })),
      h('div', { class: 'vch-date' }, h('div', { class: 'd', text: LK.fmtDateLong(st.date) }), h('div', { class: 'w', text: LK.weekday(st.date) })));
    const fields = h('div', { class: 'vch-fields' });
    if (base.ref && st.emode !== 'sj' && st.emode !== 'phys') fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.ref }), inp('ref', st.ref)));
    if (this.fieldOrder().includes('trk')) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.inv === 'out' ? 'Delivery Note No(s).' : 'Receipt Note No(s).' }), inp('trk', st.trackRef)));
    if (st.emode === 'single' || st.emode === 'item') {
      fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.headerLabel || 'Party A/c name' }), inp('hdr', st.header)));
      fields.appendChild(h('div', { class: 'curbal', text: st.header ? this.curBalText(st.header).replace('Cur Bal', 'Current balance') : '' }));
    }
    if (base.order) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: 'Due on' }), inp('due', st.dueDate ? LK.fmtDateLong(st.dueDate) : '')));
    if (this.showOrders()) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: 'Order No(s).' }), inp('ord', this.orderText())));
    if (this.showShipTo()) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: 'Consignee (Ship to)' }), inp('shp', st.shipTo)));
    if (this.isGstBase()) { fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: 'Place of Supply' }), inp('pos', st.pos))); fields.appendChild(h('div', { class: 'curbal', text: this.posHint() })); }
    if (this.fieldOrder().includes('plv')) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: 'Price Level' }), inp('plv', st.priceLevel)));
    if (st.emode === 'item' && !base.invOnly) fields.appendChild(h('div', { class: 'vrow' }, h('label', { text: base.allocLabel }), inp('alc', st.alloc)));
    const body = h('div', { class: 'vlines' });
    if (inv) for (const s of this.sectionsFor(st.emode)) body.appendChild(this.renderSection(s, inp));
    if (st.emode === 'item' && !base.invOnly) body.appendChild(this.renderExtras(inp));
    if (st.emode === 'single' || st.emode === 'double') body.appendChild(this.renderLines(inp));
    this.totEl = h('div', { class: 'vtotals' });
    const foot = h('div', { class: 'vch-foot' }, h('div', { class: 'vrow' }, h('label', { text: 'Narration' }), inp('narr', st.narration)), this.totEl);
    this.root.innerHTML = '';
    this.root.appendChild(head); this.root.appendChild(fields); this.root.appendChild(body); this.root.appendChild(foot);
    this.updateTotals();
    App.chrome();
  }
  renderSection(sec, inp) {
    const b = this.b; const rows = this.st.sec[sec];
    const showG = this.showGodown(), showB = !!this.f.batches, showD = this.showDisc(sec), noRate = sec === 'p';
    const head = [h('th', { text: 'Name of Item' })];
    if (showG) head.push(h('th', { text: 'Godown', style: { width: '150px' } }));
    if (showB) head.push(h('th', { text: 'Batch', style: { width: '120px' } }));
    head.push(h('th', { class: 'amt', text: 'Quantity', style: { width: '110px' } }));
    if (!noRate) head.push(h('th', { class: 'amt', text: 'Rate', style: { width: '110px' } }), h('th', { text: 'per', style: { width: '50px' } }));
    if (showD) head.push(h('th', { class: 'amt', text: 'Disc %', style: { width: '70px' } }));
    if (!noRate) head.push(h('th', { class: 'amt', text: 'Amount', style: { width: '130px' } }));
    const tb = h('tbody');
    rows.forEach((r, n) => {
      const it = b.itemByName(r.item);
      const id = k => sec + n + '.' + k;
      const cells = [h('td', null, inp(id('it'), r.item))];
      if (showG) cells.push(h('td', null, r.item ? inp(id('gd'), r.godown) : null));
      if (showB) cells.push(h('td', null, r.item && this.showBatch(r) ? inp(id('bt'), r.batch) : null));
      cells.push(h('td', { class: 'amt' }, r.item ? inp(id('q'), r.qty != null ? b.fmtQty(r.qty, it && it.unitId, { bare: true }) : '', 'amt') : null));
      if (!noRate) cells.push(h('td', { class: 'amt' }, r.item ? inp(id('r'), r.rate != null ? LK.fmtAmount(r.rate) : '', 'amt') : null), h('td', { text: r.item && it ? (b.unit(it.unitId) || {}).symbol || '' : '' }));
      if (showD) cells.push(h('td', { class: 'amt' }, r.item ? inp(id('dc'), r.discBp ? (r.discBp / 100).toString() : '', 'amt') : null));
      if (!noRate) cells.push(h('td', { class: 'amt' }, r.item ? inp(id('am'), r.amount != null ? LK.fmtAmount(r.amount) : '', 'amt') : null));
      tb.appendChild(h('tr', null, cells));
      if (r.item) {
        const extra = [this.stockText(r.item, r.godown), r.batch && r.expiry ? 'Expiry: ' + LK.fmtDateLong(r.expiry) : ''].filter(Boolean).join('  ·  ');
        tb.appendChild(h('tr', null, h('td', { class: 'cb', colspan: String(cells.length), text: extra })));
      }
    });
    const wrap = h('div', { class: 'vsec' });
    if (this.st.emode !== 'item') wrap.appendChild(h('div', { class: 'vsec-title', text: SEC_TITLE[sec] }));
    wrap.appendChild(h('table', { class: 'vtable' }, h('thead', null, h('tr', null, head)), tb));
    if (!noRate && rows.some(r => r.item)) {
      const tq = this.sectionQtyText(sec);
      wrap.appendChild(h('div', { class: 'vsec-total' }, tq ? h('span', { text: 'Quantity: ' + tq }) : null, h('span', { text: 'Value: ' + LK.fmtAmount(rows.filter(r => r.item).reduce((s, r) => s + this.rowAmount(r), 0)) })));
    }
    return wrap;
  }
  sectionQtyText(sec) {
    const rows = this.st.sec[sec].filter(r => r.item && r.qty);
    const units = new Set(rows.map(r => (this.b.itemByName(r.item) || {}).unitId));
    if (units.size !== 1) return '';
    return this.b.fmtQty(rows.reduce((s, r) => s + r.qty, 0), [...units][0]);
  }
  renderExtras(inp) {
    const tb = h('tbody');
    this.st.lines.forEach((ln, i) => {
      tb.appendChild(h('tr', null, h('td', null, inp('l' + i + '.l', ln.ledger)), h('td', { class: 'amt' }, ln.ledger ? inp('l' + i + '.a', ln.amount, 'amt') : null)));
    });
    return h('div', { class: 'vsec' }, h('div', { class: 'vsec-title', text: 'Additional ledgers (taxes, charges, discounts: enter a minus amount to reduce the bill)' }),
      h('table', { class: 'vtable' }, h('thead', null, h('tr', null, h('th', { text: 'Particulars' }), h('th', { class: 'amt', text: 'Amount' }))), tb));
  }
  renderLines(inp) {
    const st = this.st;
    const tbl = h('table', { class: 'vtable' });
    if (st.emode === 'single') tbl.appendChild(h('thead', null, h('tr', null, h('th', { text: 'Particulars' }), h('th', { class: 'amt', text: 'Amount' }))));
    else tbl.appendChild(h('thead', null, h('tr', null, h('th', { class: 'side', text: '' }), h('th', { text: 'Particulars' }), h('th', { class: 'amt', text: 'Debit' }), h('th', { class: 'amt', text: 'Credit' }))));
    const tb = h('tbody');
    st.lines.forEach((ln, i) => {
      const ledgerCell = h('td', null, inp('l' + i + '.l', ln.ledger));
      if (st.emode === 'single') tb.appendChild(h('tr', null, ledgerCell, h('td', { class: 'amt' }, ln.ledger ? inp('l' + i + '.a', ln.amount, 'amt') : null)));
      else {
        const a = ln.ledger ? inp('l' + i + '.a', ln.amount, 'amt') : null;
        tb.appendChild(h('tr', null, h('td', null, inp('l' + i + '.s', ln.side, 'tiny')), ledgerCell, h('td', { class: 'amt' }, ln.side === 'Dr' ? a : null), h('td', { class: 'amt' }, ln.side === 'Cr' ? a : null)));
      }
      if (ln.ledger && this.f.showCurBal) tb.appendChild(h('tr', null, st.emode === 'double' ? h('td') : null, h('td', { class: 'cb', text: this.curBalText(ln.ledger) })));
    });
    tbl.appendChild(tb);
    return tbl;
  }
  updateTotals() {
    const st = this.st;
    this.totEl.innerHTML = '';
    if (st.emode === 'item' && this.base.invOnly) { const t = this.itemTotal(); this.totEl.appendChild(h('div', null, 'Total value: ', LK.fmtAmount(t))); return; }
    if (st.emode === 'sj') {
      const src = (st.sec.s || []).filter(r => r.item).reduce((s, r) => s + this.rowAmount(r), 0), dst = (st.sec.d || []).filter(r => r.item).reduce((s, r) => s + this.rowAmount(r), 0);
      this.totEl.appendChild(h('div', null, h('span', { text: 'Consumption: ' + LK.fmtAmount(src) }), h('span', { text: 'Production: ' + LK.fmtAmount(dst) })));
      return;
    }
    if (st.emode === 'phys') return;
    if (st.emode === 'item') { this.totEl.appendChild(h('div', null, 'Total: ', LK.fmtAmount(this.itemTotal() + this.extrasTotal()))); return; }
    const { dr, cr } = this.totals();
    if (st.emode === 'single') this.totEl.appendChild(h('div', null, 'Total: ', LK.fmtAmount(dr)));
    else {
      this.totEl.appendChild(h('div', null, h('span', { text: 'Debit: ' + LK.fmtAmount(dr) }), h('span', { text: 'Credit: ' + LK.fmtAmount(cr) })));
      if (dr !== cr) this.totEl.appendChild(h('div', { class: 'diff', text: 'Difference: ' + LK.fmtAmount(Math.abs(dr - cr)) + (dr > cr ? ' Dr' : ' Cr') }));
    }
  }
  input(fid) { return this.root.querySelector('[data-fid="' + fid + '"]'); }
  listFor(fid) {
    const p = this.parseFid(fid);
    if (fid === 'hdr') return { title: 'List of Ledger Accounts', items: this.ledgerItems('hdr'), create: 'ledger' };
    if (fid === 'alc') return { title: 'List of Ledger Accounts', items: this.ledgerItems('hdr'), create: 'ledger' };
    if (fid === 'ord') {
      const party = this.b.ledgerByName(this.st.header);
      const pend = this.b.pendingOrders(this.orderSideFor(), party ? party.id : null, this.st.date, this.alterId).filter(x => !this.st.orderIds.includes(x.order.id));
      return { title: 'Pending Orders', items: [{ label: 'End of List', eol: true }].concat(pend.map(x => ({ label: x.orderNo, sub: LK.fmtDate(x.order.date) + ' · ' + x.lines.length + ' item(s) pending', value: x }))) };
    }
    if (fid === 'pos') return { title: 'Place of Supply', items: [{ label: 'Auto (from party)' }].concat(stateItems()) };
    if (fid === 'shp') return { title: 'Consignee (Ship to)', items: [{ label: 'Same as Buyer' }].concat(this.ledgerItems('hdr').filter(x => /Sundry Debtors|Sundry Creditors/.test(x.sub || '') || this.b.ledgerByName(x.label).state)), create: 'ledger' };
    if (fid === 'plv') return { title: 'Price Levels', items: [{ label: 'Not Applicable' }].concat(this.b.d.priceLevels.map(l => ({ label: l }))) };
    if (!p) return null;
    if (p.sec === 'l' && p.fld === 'l') return { title: 'List of Ledger Accounts', items: this.ledgerItems('line'), create: 'ledger' };
    if (p.sec !== 'l' && p.fld === 'it') return { title: 'List of Stock Items', items: this.stockItems(), create: 'item' };
    if (p.sec !== 'l' && p.fld === 'gd') return { title: 'List of Godowns', items: this.b.d.godowns.map(g => ({ label: g.name, alias: g.alias })), create: 'godown' };
    if (p.sec !== 'l' && p.fld === 'bt') {
      const r = this.rowOf(fid); const it = this.b.itemByName(r.item); const g = this.b.godownByName(r.godown) || this.b.mainGodown();
      const st = this.b.stockState(this.st.date, { itemId: it.id }).get(it.id);
      const items = [...st.batches.values()].filter(x => x.batch && x.godownId === g.id && (x.qty || this.secDir(p.sec) !== 'out'))
        .map(x => ({ label: x.batch, sub: this.b.fmtQty(x.qty, it.unitId) + (x.expiry ? ' · exp ' + LK.fmtDate(x.expiry) : '') }));
      return { title: 'List of Active Batches', items, allowNew: this.secDir(p.sec) !== 'out' };
    }
    return null;
  }
  focus(fid) {
    fid = fid || this.cur || this.fieldOrder()[0];
    const order = this.fieldOrder();
    if (!order.includes(fid)) fid = order[0];
    const el = this.input(fid); if (!el) return;
    this.cur = fid; el.focus(); el.select();
    const L = this.listFor(fid);
    if (L) {
      const p = this.parseFid(fid);
      const isLine = p && (p.fld === 'l' || p.fld === 'it');
      const hasRows = p && (p.sec === 'l' ? this.st.lines.some(l => l.ledger) : (this.st.sec[p.sec] || []).some(r => r.item));
      this.lp.show({ title: L.title, items: L.items, filter: '', selectLabel: fid === 'ord' ? 'End of List' : fid === 'pos' && !el.value ? 'Auto (from party)' : fid === 'shp' && !el.value ? 'Same as Buyer' : (el.value || (isLine && hasRows ? 'End of List' : '')),
        onCreate: this.readOnly || !L.create ? null : () => this.createMaster(fid, L.create), createLabel: L.create === 'item' ? 'Stock Item' : L.create === 'godown' ? 'Godown' : 'Ledger',
        onClickPick: it => { el.value = it.label; this.enter(); } });
      this.lp.allowNew = !!L.allowNew;
    } else this.lp.hide();
  }
  onInput(fid, val) {
    if (this.readOnly) return;
    this.dirty = true;
    if (fid === 'ref') this.st.ref = val;
    else if (fid === 'trk') this.st.trackRef = val;
    else if (fid === 'narr') this.st.narration = val;
    else if (this.listFor(fid)) this.lp.setFilter(val);
    else { const p = this.parseFid(fid); if (p && p.sec === 'l' && p.fld === 'a') { this.st.lines[p.n].amount = val; this.updateTotals(); } }
  }

  // ------------------------------------------------------------ navigation and entry
  next(fid) { const o = this.fieldOrder(); const i = o.indexOf(fid); return o[Math.min(o.length - 1, i + 1)]; }
  prev(fid) { const o = this.fieldOrder(); const i = o.indexOf(fid); return o[Math.max(0, i - 1)]; }
  /** Apply a picked master to a field and move on. */
  applyPick(fid, name) {
    this.dirty = true;
    const p = this.parseFid(fid);
    if (fid === 'hdr') {
      this.st.header = name;
      const l = this.b.ledgerByName(name); if (l && l.priceLevel && !this.st.priceLevel) this.st.priceLevel = l.priceLevel;
      this.render(); this.focus(this.next('hdr')); return;
    }
    if (fid === 'alc') { this.st.alloc = name; this.render(); this.focus(this.next('alc')); return; }
    if (fid === 'plv') { this.st.priceLevel = name === 'Not Applicable' ? '' : name; this.render(); this.focus(this.next('plv')); return; }
    if (fid === 'pos') { this.st.pos = name === 'Auto (from party)' ? '' : name; this.render(); this.focus(this.next('pos')); return; }
    if (fid === 'shp') { this.st.shipTo = name === 'Same as Buyer' ? '' : name; this.render(); this.focus(this.next('shp')); return; }
    if (p.sec === 'l') {
      const ln = this.st.lines[p.n]; ln.ledger = name; ln.auto = false;
      const tl = this.isGstBase() && this.b.ledgerByName(name); const hd = tl && this.b.taxHead(tl.id);
      if (hd) {
        this._gp = undefined; const g = this.gstPreview(); const exp = g && (g.expected || g.computed);
        const a = exp ? { IGST: exp.i, CGST: exp.c, SGST: exp.s, Cess: exp.cs }[hd] : 0;
        if (a) { ln.amount = LK.fmtAmount(a); if (this.st.emode === 'item') ln.auto = true; if (this.st.emode === 'double') ln.side = this.base.header === 'Dr' ? 'Cr' : 'Dr'; }
      }
      if (this.st.emode === 'double' && !this.amountOf(ln)) {
        const t = this.totalsExcept(p.n); const diff = t.dr - t.cr;
        if (diff > 0 && ln.side === 'Cr') ln.amount = LK.fmtAmount(diff);
        if (diff < 0 && ln.side === 'Dr') ln.amount = LK.fmtAmount(-diff);
      }
      this.render(); this.focus('l' + p.n + '.a'); return;
    }
    const r = this.st.sec[p.sec][p.n];
    if (p.fld === 'it') {
      const changedItem = r.item !== name; r.item = name;
      if (changedItem) { r.batch = ''; r.expiry = ''; r.qty = null; r.amount = null; r.rate = null; r.discBp = 0; }
      if (!r.godown) { const prevRow = this.st.sec[p.sec].slice(0, p.n).reverse().find(x => x.godown); r.godown = prevRow ? prevRow.godown : this.b.mainGodown().name; }
      if (changedItem) this.defaultRate(p.sec, r);
      this.render(); this.focus(this.next(fid)); return;
    }
    if (p.fld === 'gd') { r.godown = name; this.render(); this.focus(this.next(fid)); return; }
  }
  defaultRate(sec, r) {
    const b = this.b; const it = b.itemByName(r.item); if (!it) return;
    const party = b.ledgerByName(this.st.header);
    if (sec === 's' || sec === 'd') { r.rate = sec === 's' ? b.itemRateAt(it.id, this.st.date) : null; return; }
    if (sec === 'p') return;
    const side = this.base.priceSide;
    if (side === 'sale') {
      const pr = b.priceFor(it.id, this.st.priceLevel, this.st.date, r.qty || 0);
      if (pr) { r.rate = pr.rate; r.discBp = pr.discBp || 0; return; }
      const last = b.lastRate(it.id, party ? party.id : null, 'sale');
      r.rate = last ? last.rate : (it.stdPrice || null);
    } else if (side === 'purchase') {
      const last = b.lastRate(it.id, party ? party.id : null, 'purchase');
      r.rate = last ? last.rate : (it.stdCost || null);
    }
  }
  totalsExcept(i) {
    let dr = 0, cr = 0;
    this.st.lines.forEach((ln, j) => { if (j === i || !ln.ledger) return; const a = this.amountOf(ln); if (ln.side === 'Dr') dr += a; else cr += a; });
    return { dr, cr };
  }
  endLines() {
    const st = this.st;
    if (!st.lines.some(l => l.ledger)) { Toast.show('Enter at least one ledger line', true); return; }
    for (const ln of st.lines) if (ln.ledger && !this.amountOf(ln)) { Toast.show('Enter an amount for ' + ln.ledger, true); return; }
    if (st.emode === 'double') { const { dr, cr } = this.totals(); if (dr !== cr) { Toast.show('Debit and credit totals do not match (difference ' + LK.fmtAmount(Math.abs(dr - cr)) + ')', true); return; } }
    this.focus('narr');
  }
  /** End of a stock item section: check rows, then move to the next section, additional ledgers or narration. */
  endSection(sec) {
    const rows = this.st.sec[sec].filter(r => r.item);
    for (const r of rows) if (!r.qty && sec !== 'p') { Toast.show('Enter the quantity for ' + r.item, true); return; }
    const order = this.sectionsFor(this.st.emode);
    const all = order.reduce((s, x) => s + this.st.sec[x].filter(r => r.item).length, 0);
    if (sec === 's') { this.focus('d0.it'); const d0 = this.st.sec.d.findIndex(r => !r.item); this.focus('d' + (d0 < 0 ? 0 : d0) + '.it'); return; }
    if (!all) { Toast.show('Enter at least one stock item', true); return; }
    if (this.st.emode === 'item' && !this.base.invOnly) {
      if (this.isGstBase()) { this._gp = undefined; this.syncTaxLines(true); this.render(); }
      const k = this.st.lines.findIndex(l => !l.ledger); this.focus('l' + (k < 0 ? 0 : k) + '.l'); return;
    }
    this.focus('narr');
  }
  async enter() {
    const fid = this.cur; const el = this.input(fid); if (!el) return;
    if (this.readOnly) { if (fid !== 'narr') this.focus(this.next(fid)); return; }
    if (fid === 'ref') { this.st.ref = el.value; this.focus(this.next(fid)); return; }
    if (fid === 'trk') { this.st.trackRef = el.value.trim(); this.focus(this.next(fid)); return; }
    if (fid === 'due') {
      const raw = el.value.trim();
      if (!raw) this.st.dueDate = '';
      else { const d = LK.parseDate(raw, this.st.dueDate || this.st.date); if (!d) { Toast.show('Invalid date', true); return; } this.st.dueDate = d; }
      this.dirty = true; this.render(); this.focus(this.next(fid)); return;
    }
    if (fid === 'ord') {
      const it = this.lp.current();
      if (!it || it.eol) { this.render(); this.focus(this.next(fid)); return; }
      return this.addOrder(it.value);
    }
    if (fid === 'narr') { this.st.narration = el.value; return this.askAccept(); }
    const p = this.parseFid(fid);
    const L = this.listFor(fid);
    if (L) {
      const txt = el.value.trim();
      const isLine = p && (p.fld === 'l' || p.fld === 'it');
      if (isLine) {
        const row = this.rowOf(fid); const key = p.fld === 'l' ? 'ledger' : 'item';
        if (!txt) {
          if (row[key] && (p.sec === 'l' ? p.n < this.st.lines.length - 1 : p.n < this.st.sec[p.sec].length - 1)) { this.focus(this.next(fid)); return; }
          return p.sec === 'l' ? (this.st.emode === 'item' ? this.focus('narr') : this.endLines()) : this.endSection(p.sec);
        }
        const it = this.lp.resolve(txt);
        if (!it) { Toast.show('Select from the list (Alt+C to create)', true); return; }
        if (it.eol) {
          if (row[key]) { if (p.sec === 'l') { row.ledger = ''; row.amount = ''; } else Object.assign(row, this.blankRow()); this.render(); }
          return p.sec === 'l' ? (this.st.emode === 'item' ? this.focus('narr') : this.endLines()) : this.endSection(p.sec);
        }
        return this.applyPick(fid, it.label);
      }
      if (p && p.fld === 'bt') return this.commitBatch(fid, el.value.trim());
      const it = this.lp.resolve(txt);
      if (!it || it.eol) { Toast.show('Select from the list (Alt+C to create)', true); return; }
      return this.applyPick(fid, it.label);
    }
    if (p && p.sec === 'l' && p.fld === 's') { this.focus('l' + p.n + '.l'); return; }
    if (p && p.sec === 'l' && p.fld === 'a') return this.commitLineAmount(p, el.value);
    if (p && p.sec !== 'l') return this.commitRowField(p, el.value);
  }
  commitLineAmount(p, raw) {
    const ln = this.st.lines[p.n];
    const v = LK.parseAmount(raw);
    if (this.st.emode === 'item') { if (!v) { Toast.show('Enter an amount (use a minus sign to reduce the bill)', true); return; } }
    else if (!v || v <= 0) { Toast.show('Enter a valid amount', true); return; }
    if (ln.auto && LK.fmtAmount(v) !== ln.amount) ln.auto = false;
    ln.amount = LK.fmtAmount(v);
    this.normalize();
    const nextIdx = this.st.lines.findIndex((l, j) => j > p.n && !l.ledger);
    if (this.st.emode === 'double') {
      const { dr, cr } = this.totals();
      const nl = this.st.lines[nextIdx]; if (nl) nl.side = dr > cr ? 'Cr' : cr > dr ? 'Dr' : (ln.side === 'Dr' ? 'Cr' : 'Dr');
      this.render(); this.focus(nl ? 'l' + nextIdx + '.s' : 'narr');
      if (nl && dr === cr && this.st.lines.filter(l => l.ledger).length >= 2) this.focus('l' + nextIdx + '.l');
    } else { this.render(); this.focus(nextIdx >= 0 ? 'l' + nextIdx + '.l' : 'narr'); }
  }
  async commitBatch(fid, txt) {
    const p = this.parseFid(fid); const r = this.st.sec[p.sec][p.n]; const it = this.b.itemByName(r.item);
    const match = this.lp.items.find(x => LK.norm(x.label) === LK.norm(txt)) || (!txt ? this.lp.current() : null);
    if (match) { r.batch = match.label; this.render(); this.focus(this.next(fid)); return; }
    if (!txt) { Toast.show('Enter the batch', true); return; }
    if (!this.lp.allowNew) { Toast.show('Batch "' + txt + '" has no stock in this godown', true); return; }
    r.batch = txt;
    if (it.useExpiry || it.trackMfg) {
      const fields = []; if (it.trackMfg) fields.push({ key: 'mfg', label: 'Mfg. Date', type: 'date', value: this.st.date });
      if (it.useExpiry) fields.push({ key: 'expiry', label: 'Expiry Date', type: 'date', value: LK.addDays(this.st.date, 365) });
      const res = await Dialog.prompt('Batch ' + txt, fields);
      if (res) { r.mfg = res.mfg || ''; r.expiry = res.expiry || ''; }
    }
    this.dirty = true; this.render(); this.focus(this.next(fid));
  }
  /** Quantity, rate, discount and amount fields of a stock item row. */
  commitRowField(p, raw) {
    const r = this.st.sec[p.sec][p.n]; const it = this.b.itemByName(r.item); const fid = p.sec + p.n + '.' + p.fld;
    this.dirty = true;
    if (p.fld === 'q') {
      const q = this.b.parseQty(raw, it.id);
      if (q === null || q < 0 || (q === 0 && p.sec !== 'p')) { Toast.show('Enter a valid quantity', true); return; }
      r.qty = q;
      if (p.sec === 'i' && this.base.priceSide === 'sale' && this.st.priceLevel) { const pr = this.b.priceFor(it.id, this.st.priceLevel, this.st.date, q); if (pr) { r.rate = pr.rate; r.discBp = pr.discBp || 0; } }
      if (p.sec === 'd') {
        if (it.bom && !this.st.sec.s.some(x => x.item)) { this.fillFromBom(p.n, true); return; }
        if (r.rate == null && this.st.sec.d.filter(x => x.item).length === 1) this.autoProductionRate(r);
      }
      r.amount = r.rate != null ? LK.lineAmount(r.qty, r.rate, r.discBp) : r.amount;
    } else if (p.fld === 'r') {
      const v = raw.trim() ? LK.parseAmount(raw) : 0;
      if (v === null || v < 0) { Toast.show('Enter a valid rate', true); return; }
      r.rate = v; r.amount = r.qty ? LK.lineAmount(r.qty, r.rate, r.discBp) : 0;
    } else if (p.fld === 'dc') {
      const v = raw.trim() ? LK.evalExpr(raw) : 0;
      if (v === null || v < 0 || v > 100) { Toast.show('Discount must be 0 to 100%', true); return; }
      r.discBp = Math.round(v * 100); r.amount = r.qty && r.rate != null ? LK.lineAmount(r.qty, r.rate, r.discBp) : r.amount;
    } else if (p.fld === 'am') {
      const v = raw.trim() ? LK.parseAmount(raw) : 0;
      if (v === null || v < 0) { Toast.show('Enter a valid amount', true); return; }
      if (r.qty && v !== LK.lineAmount(r.qty, r.rate || 0, r.discBp)) r.rate = Math.round(v / (r.qty / LK.QTY_UNIT) / (1 - (r.discBp || 0) / 10000));
      r.amount = v;
    }
    const order = this.rowFields(p.sec, p.n, r);
    const last = order[order.length - 1] === fid;
    this.render();
    if (last) { this.normalize(); const nb = this.st.sec[p.sec].findIndex((x, j) => j > p.n && !x.item); this.render(); this.focus(p.sec + (nb < 0 ? p.n + 1 : nb) + '.it'); }
    else this.focus(this.next(fid));
  }
  autoProductionRate(r) {
    const src = this.st.sec.s.filter(x => x.item).reduce((s, x) => s + this.rowAmount(x), 0);
    if (src && r.qty) { r.rate = Math.round(src / (r.qty / LK.QTY_UNIT)); r.amount = src; }
  }
  /** Alt+V / automatic: fill the source (consumption) from the destination item's bill of materials. */
  fillFromBom(n, auto) {
    const b = this.b; const r = this.st.sec.d[n]; const it = r && b.itemByName(r.item);
    if (!it || !it.bom) { Toast.show('This item has no bill of materials (set it in Stock Item alteration with Alt+B)', true); return; }
    if (!r.qty) { Toast.show('Enter the quantity to manufacture first', true); return; }
    const factor = r.qty / it.bom.qty;
    this.st.sec.s = it.bom.components.map(c => {
      const ci = b.item(c.itemId); const qty = Math.round(c.qty * factor); const rate = b.itemRateAt(ci.id, this.st.date);
      return { item: ci.name, godown: (b.godown(c.godownId) || b.mainGodown()).name, batch: '', qty, rate, discBp: 0, amount: LK.lineAmount(qty, rate, 0), expiry: '', mfg: '' };
    });
    this.autoProductionRate(r);
    this.dirty = true; this.render();
    Toast.show('Components filled from the bill of materials of ' + it.name);
    this.focus('d' + n + '.r');
  }
  setSide(fid, side) { const p = this.parseFid(fid); this.st.lines[p.n].side = side; this.dirty = true; this.render(); this.focus(fid); }
  removeLine() {
    const p = this.parseFid(this.cur); if (!p || this.readOnly) return;
    if (p.sec === 'l') { if (!this.st.lines[p.n].ledger) return; this.st.lines.splice(p.n, 1); }
    else { if (!this.st.sec[p.sec][p.n].item) return; this.st.sec[p.sec].splice(p.n, 1); }
    this.dirty = true; this.render(); this.focus(p.sec + Math.max(0, p.n - (p.n > 0 ? 1 : 0)) + (p.sec === 'l' ? '.l' : '.it'));
  }
  createMaster(fid, kind) {
    const el = this.input(fid); const typed = el ? el.value.trim() : '';
    const done = rec => { this.pendingPick = { fid, name: rec.name }; };
    if (kind === 'item') return Actions.createItem({ name: typed, onCreated: done });
    if (kind === 'godown') return Actions.createGodown({ name: typed, onCreated: done });
    const base = this.vtype.base;
    let groupName = '';
    if (fid === 'shp') groupName = 'Sundry Debtors';
    else if (fid === 'alc') groupName = this.base.allocLabel === 'Sales ledger' ? 'Sales Accounts' : 'Purchase Accounts';
    else if (fid === 'hdr' && (base === 'Payment' || base === 'Receipt' || base === 'Contra')) groupName = 'Bank Accounts';
    else if (fid === 'hdr' && ['Sales', 'Debit Note', 'Delivery Note', 'Rejection In', 'Material Out', 'Sales Order'].includes(base)) groupName = 'Sundry Debtors';
    else if (fid === 'hdr' && ['Purchase', 'Credit Note', 'Receipt Note', 'Rejection Out', 'Material In', 'Purchase Order'].includes(base)) groupName = 'Sundry Creditors';
    Actions.createLedger({ name: typed, groupName, onCreated: done });
  }
  // ------------------------------------------------------------ voucher type and mode changes
  changeType(base) {
    if (this.readOnly) return;
    const t = this.b.vtypesOfBase(base)[0]; if (!t) return;
    this.setTypeId(t.id);
  }
  hasData() { return this.st.lines.some(l => l.ledger) || Object.values(this.st.sec).some(r => r.some(x => x.item)) || !!this.st.header; }
  async setTypeId(id) {
    const nb = LK.BASE_BY_NAME[this.b.vtype(id).base];
    const cur = this.st.emode; const want = this.defaultMode(nb);
    const compatible = (cur === want) || (['single', 'double'].includes(cur) && ['single', 'double', 'item'].includes(want) && !nb.invOnly && !nb.special) || (cur === 'item' && want === 'item');
    if (!compatible) {
      if (this.hasData() && !(await Dialog.confirm('Switching to ' + nb.name + ' clears the entries on this voucher. Continue?', 'Change Voucher Type'))) { this.focus(); return; }
      const date = this.st.date; this.newState(id, date); this.render(); this.focus(this.fieldOrder()[0]); return;
    }
    const oldBase = this.base;
    this.st.typeId = id;
    if (cur === 'single' && !nb.single) this.toDouble();
    else if (cur === 'double' && nb.single && !this.st.lines.some(l => l.ledger)) this.st.emode = want === 'item' ? 'item' : 'single';
    else if (cur === 'single' && want === 'item' && !this.st.lines.some(l => l.ledger)) { this.st.emode = 'item'; this.st.sec = { i: [this.blankRow()] }; }
    if (this.st.emode === 'item' && !nb.invOnly && (!this.st.alloc || oldBase.allocLabel !== nb.allocLabel)) this.st.alloc = this.defaultAlloc(nb);
    if (this.st.emode === 'item' && !this.st.sec.i) this.st.sec = { i: [this.blankRow()] };
    this.render(); this.focus(this.fieldOrder()[0]);
  }
  toDouble() {
    if (this.st.emode !== 'single') return;
    const hs = this.headerSign() > 0 ? 'Dr' : 'Cr', os = hs === 'Dr' ? 'Cr' : 'Dr';
    const lines = this.st.lines.filter(l => l.ledger).map(l => ({ side: os, ledger: l.ledger, amount: l.amount }));
    if (this.st.header) lines.unshift({ side: hs, ledger: this.st.header, amount: LK.fmtAmount(lines.reduce((s, l) => s + this.amountOf(l), 0)) });
    this.st.lines = lines; this.st.emode = 'double'; this.st.header = '';
  }
  async toggleMode() {
    if (this.readOnly) return;
    const base = this.base;
    if (base.invOnly || base.special) { Toast.show(this.vtype.name + ' has a single entry mode'); return; }
    if (base.inv && this.inventoryOn) {
      const items = [{ label: 'Item Invoice', mn: 'I', value: 'item' }, { label: 'Accounting Invoice', mn: 'A', value: 'single' }, { label: 'As Voucher', mn: 'V', value: 'double' }];
      const it = await pick({ title: 'Change Mode', items, selected: this.st.emode });
      if (!it || it.value === this.st.emode) { this.focus(); return; }
      if (this.st.emode === 'item') {
        if (this.itemTotal() && !(await Dialog.confirm('The stock items on this voucher will be removed. Continue?', 'Change Mode'))) { this.focus(); return; }
        const extras = this.st.lines.filter(l => l.ledger && this.signedAmountOf(l) > 0);
        const lines = []; if (this.st.alloc && this.itemTotal()) lines.push({ side: 'Dr', ledger: this.st.alloc, amount: LK.fmtAmount(this.itemTotal()) });
        this.st.lines = lines.concat(extras.map(l => Object.assign({}, l))); this.st.sec = {}; this.st.emode = 'single';
        if (it.value === 'double') this.toDouble();
      } else if (it.value === 'item') {
        if (this.st.emode === 'double') { const r = this.toSingle(true); if (!r) return; }
        this.st.emode = 'item'; this.st.sec = { i: [this.blankRow()] }; if (!this.st.alloc) this.st.alloc = this.defaultAlloc(base);
        this.st.lines = this.st.lines.filter(l => l.ledger && LK.norm(l.ledger) !== LK.norm(this.st.alloc));
      } else if (it.value === 'double') this.toDouble();
      else this.toSingle();
      this.dirty = true; this.render(); this.focus(this.fieldOrder()[0]); return;
    }
    if (this.st.emode === 'single') { this.toDouble(); this.dirty = true; this.render(); this.focus(this.fieldOrder()[0]); return; }
    if (!base.single) { Toast.show(this.vtype.name + ' vouchers use double entry only'); return; }
    if (this.toSingle()) { this.dirty = true; this.render(); this.focus(this.fieldOrder()[0]); }
  }
  toSingle(quiet) {
    const filled = this.st.lines.filter(l => l.ledger);
    const hs = this.headerSign() > 0 ? 'Dr' : 'Cr';
    if (filled.length) {
      const hdr = filled[0];
      if (hdr.side !== hs || filled.slice(1).some(l => l.side === hs)) { Toast.show('Cannot switch: single entry needs one ' + hs + ' line (the ' + this.base.headerLabel + ') first and the rest opposite', true); return false; }
      this.st.header = hdr.ledger; this.st.lines = filled.slice(1).map(l => Object.assign({}, l));
    }
    this.st.emode = 'single';
    return true;
  }
  // ------------------------------------------------------------ saving
  buildItems() {
    const b = this.b; const out = [];
    for (const sec of this.sectionsFor(this.st.emode)) {
      for (const r of this.st.sec[sec]) {
        if (!r.item) continue;
        const it = b.itemByName(r.item); if (!it) throw new LK.LedgerError('Stock item not found: ' + r.item);
        const g = r.godown ? b.godownByName(r.godown) : b.mainGodown(); if (!g) throw new LK.LedgerError('Godown not found: ' + r.godown);
        const qty = r.qty || 0;
        const amount = sec === 'p' ? 0 : this.rowAmount(r);
        out.push({ itemId: it.id, godownId: g.id, batch: r.batch || '', qty, rate: r.rate || 0, discBp: r.discBp || 0, amount, dir: this.secDir(sec), expiry: r.expiry || '', mfg: r.mfg || '' });
      }
    }
    return out;
  }
  buildEntries() {
    const b = this.b; const st = this.st;
    const lines = st.lines.filter(l => l.ledger);
    const res = [];
    if (st.emode === 'item') {
      if (this.base.invOnly) return [];
      const party = b.ledgerByName(st.header); if (!party) throw new LK.LedgerError('Party A/c name is not selected');
      const itemTotal = this.itemTotal(); const hs = this.headerSign();
      const alloc = b.ledgerByName(st.alloc);
      if (itemTotal && !alloc) throw new LK.LedgerError(this.base.allocLabel + ' is not selected');
      const extras = lines.map(l => { const x = b.ledgerByName(l.ledger); if (!x) throw new LK.LedgerError('Ledger not found: ' + l.ledger); return { ledgerId: x.id, amount: -hs * this.signedAmountOf(l) }; });
      res.push({ ledgerId: party.id, amount: hs * (itemTotal + this.extrasTotal()) });
      if (itemTotal) res.push({ ledgerId: alloc.id, amount: -hs * itemTotal });
      return res.concat(extras);
    }
    if (this.isInvMode()) return [];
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
  commitCurrent() {
    const c = this.cur && this.input(this.cur); if (!c) return true;
    if (this.cur === 'narr') this.st.narration = c.value;
    if (this.cur === 'ref') this.st.ref = c.value;
    if (this.cur === 'trk') this.st.trackRef = c.value.trim();
    if (this.cur === 'due' && c.value.trim()) { const d = LK.parseDate(c.value.trim(), this.st.dueDate || this.st.date); if (d) this.st.dueDate = d; }
    const p = this.parseFid(this.cur);
    if (p && p.sec !== 'l' && ['q', 'r', 'am', 'dc'].includes(p.fld) && c.value.trim()) {
      const r = this.st.sec[p.sec][p.n]; const it = this.b.itemByName(r.item);
      if (p.fld === 'q') { const q = this.b.parseQty(c.value, it.id); if (q !== null && q >= 0) { r.qty = q; if (r.rate != null) r.amount = LK.lineAmount(q, r.rate, r.discBp); } }
      if (p.fld === 'r') { const v = LK.parseAmount(c.value); if (v !== null && v >= 0) { r.rate = v; if (r.qty) r.amount = LK.lineAmount(r.qty, v, r.discBp); } }
      if (p.fld === 'am') { const v = LK.parseAmount(c.value); if (v !== null && v >= 0) r.amount = v; }
    }
    return true;
  }
  async save() {
    if (this.readOnly) { Toast.show('This voucher is cancelled and cannot be altered. Alt+D deletes it.', true); return; }
    const b = this.b; const st = this.st;
    this.commitCurrent();
    let entries, items = [];
    try {
      if (this.isInvMode()) {
        items = this.buildItems();
        for (const sec of this.sectionsFor(st.emode)) for (const r of st.sec[sec]) if (r.item && !r.qty && sec !== 'p') throw new LK.LedgerError('Enter the quantity for ' + r.item);
        if (st.emode === 'item' && this.base.invOnly && !b.ledgerByName(st.header)) throw new LK.LedgerError('Party A/c name is not selected');
      }
      entries = this.buildEntries();
      if (st.emode === 'double') { const { dr, cr } = this.totals(); if (dr !== cr) throw new LK.LedgerError('Debit and credit totals do not match'); }
      b.validateVoucher({ typeId: st.typeId, date: st.date, entries, items });
    } catch (e) { Toast.show(e.message, true); this.focus(); return; }
    const old = this.alterId ? b.voucher(this.alterId) : null;
    const oldCounts = old && !old.cancelled && !old.optional;
    if (this.f.warnNegativeCash && !st.optional) {
      for (const e of entries) {
        if (e.amount >= 0 || !b.isCash(e.ledgerId)) continue;
        const after = this.balanceOf(b.ledger(e.ledgerId).name) + entries.filter(x => x.ledgerId === e.ledgerId).reduce((s, x) => s + x.amount, 0)
          - (oldCounts && old.date <= st.date ? old.entries.filter(x => x.ledgerId === e.ledgerId).reduce((s, x) => s + x.amount, 0) : 0);
        if (after < 0) {
          if (!(await Dialog.confirm('Cash balance of "' + b.ledger(e.ledgerId).name + '" will be negative (' + LK.fmtDrCr(after) + ').\nSave anyway?', 'Negative Cash'))) { this.focus(); return; }
          break;
        }
      }
    }
    if (this.inventoryOn && this.f.warnNegativeStock && !st.optional && !(this.f.trackingNumbers && st.trackRef)) {
      const need = new Map();
      for (const x of items) if (x.dir === 'out') { const k = x.itemId + '|' + x.godownId; need.set(k, (need.get(k) || 0) + x.qty); }
      for (const [k, q] of need) {
        const [iid, gid] = k.split('|');
        let have = b.itemQtyAt(iid, st.date, gid);
        if (oldCounts && old.date <= st.date) for (const x of old.items || []) if (x.itemId === iid && x.godownId === gid) have += x.dir === 'out' ? x.qty : x.dir === 'in' ? -x.qty : 0;
        if (have - q < 0) {
          const it = b.item(iid);
          if (!(await Dialog.confirm('Stock of "' + it.name + '" in ' + b.godown(gid).name + ' will be negative (' + b.fmtQty(have - q, it.unitId) + ').\nSave anyway?', 'Negative Stock'))) { this.focus(); return; }
          break;
        }
      }
    }
    if (this.isGstBase() && !st.optional) {
      this._gp = undefined; const g = this.gstPreview();
      if (g && g.status === 'uncertain') {
        const msgs = g.issues.filter(x => x.level === 'error').map(x => '• ' + x.msg).join('\n');
        if (!(await Dialog.confirm('GST details are incomplete:\n' + msgs + '\n\nSave anyway? The voucher will be listed under Uncertain Transactions (Ctrl+O shows the tax analysis).', 'GST'))) { this.focus(); return; }
      }
    }
    try {
      const party = b.ledgerByName(st.header); const alloc = b.ledgerByName(st.alloc); const ship = st.shipTo ? b.ledgerByName(st.shipTo) : null;
      const v = b.saveVoucher({ id: this.alterId, typeId: st.typeId, date: st.date, ref: st.ref, narration: st.narration, entries, items,
        mode: st.emode, optional: st.optional, partyId: party && (st.emode === 'item' || (st.emode === 'single' && this.isGstBase())) ? party.id : null, allocLedgerId: alloc && st.emode === 'item' ? alloc.id : null,
        trackRef: st.emode === 'item' ? st.trackRef : '', priceLevel: st.emode === 'item' ? st.priceLevel : '',
        orderIds: this.showOrders() ? st.orderIds.slice() : [], dueDate: this.base.order ? st.dueDate : '', pos: this.isGstBase() ? (LK.stateCode(st.pos) || '') : '',
        shipToId: this.showShipTo() && ship ? ship.id : null, challan: st.challan || null, instrument: st.instrument || null, postDated: !!st.postDated });
      App.co.lastType = st.typeId;
      await App.persist();
      Toast.show((this.alterId ? 'Altered: ' : 'Saved: ') + b.voucherLabel(v));
      this.dirty = false;
      const printAfter = !!this.f.printAfterSave && !st.optional;
      if (this.alterId) { App.pop(); if (printAfter) App.push(new InvoicePrintScreen(v.id)); return; }
      const keep = st.emode;
      this.newState(st.typeId, st.date);
      if (['single', 'double', 'item'].includes(keep) && this.defaultMode(this.base) !== keep && !this.base.invOnly && !this.base.special) {
        this.st.emode = keep; if (keep === 'item') this.st.sec = { i: [this.blankRow()] };
      }
      this.balCache = null; this.render(); this.focus(this.fieldOrder()[0]);
      if (printAfter) App.push(new InvoicePrintScreen(v.id));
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
    const items = this.b.d.voucherTypes.map(t => ({ label: t.name, value: t.id, hint: t.base === t.name ? (LK.BASE_BY_NAME[t.base].key || '') : t.base }));
    const it = await pick({ title: 'Change Voucher Type', items, mode: 'filter', selected: this.st.typeId });
    if (it) this.setTypeId(it.value); else this.focus();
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
      const name = this.st.emode === 'single' || this.st.emode === 'item' ? this.st.header : (this.st.lines[0] || {}).ledger;
      const l = b.ledgerByName(name || ''); if (!l) { Toast.show('Select the party first'); return; }
      v = list.reverse().find(x => x.partyId === l.id || x.entries.some(e => e.ledgerId === l.id));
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
    if (!(await Dialog.confirm('Cancel this voucher?\nIts number is kept and its amounts and quantities are removed from the books.', 'Cancel Voucher?'))) { this.focus(); return; }
    this.b.cancelVoucher(this.alterId); await App.persist(); Toast.show('Voucher cancelled'); this.dirty = false; App.pop();
  }
  currentItem() {
    const p = this.parseFid(this.cur); let name = '';
    if (p && p.sec !== 'l') name = this.st.sec[p.sec][p.n].item || (this.input(this.cur) && this.lp.open && this.lp.current() && !this.lp.current().eol ? this.lp.current().label : '');
    if (!name) for (const s of this.sectionsFor(this.st.emode)) { const r = this.st.sec[s].filter(x => x.item).pop(); if (r) name = r.item; }
    return this.b.itemByName(name);
  }
  buttons() {
    const ro = this.readOnly; const base = this.vtype.base; const inv = this.inventoryOn;
    const vb = n => ({ key: LK.BASE_BY_NAME[n].key, label: n, run: () => this.changeType(n), off: ro || base === n });
    const btns = [
      { key: 'F2', label: 'Date', run: () => this.changeDate(), off: ro },
      vb('Contra'), vb('Payment'), vb('Receipt'), vb('Journal'), vb('Sales'), vb('Purchase'),
      { key: 'F10', label: 'Other Vouchers', run: () => this.otherVoucher(), off: ro },
      vb('Debit Note'), vb('Credit Note')
    ];
    if (inv) btns.push(vb('Stock Journal'), vb('Physical Stock'), vb('Delivery Note'), vb('Receipt Note'), vb('Rejection Out'), vb('Rejection In'));
    if (inv && this.f.orderProcessing) btns.push(vb('Sales Order'), vb('Purchase Order'));
    btns.push(
      { key: 'Ctrl+H', label: 'Change Mode', run: () => this.toggleMode(), off: ro || !!(this.base.invOnly || this.base.special) },
      { key: 'Ctrl+L', label: this.st.optional ? 'Regular' : 'Optional', run: () => { this.st.optional = !this.st.optional; this.dirty = true; this.render(); this.focus(); }, off: ro },
      { key: 'Ctrl+A', label: 'Accept', run: () => this.save(), off: ro },
      { key: 'Alt+D', label: 'Delete', run: () => this.deleteThis(), off: !this.alterId },
      { key: 'Alt+X', label: 'Cancel Vch', run: () => this.cancelThis(), off: !this.alterId || ro },
      { key: 'Alt+2', label: 'Duplicate', run: () => App.push(new VoucherScreen({ duplicateOf: this.alterId })), off: !this.alterId },
      { key: 'Ctrl+D', label: 'Remove Line', run: () => this.removeLine(), off: ro },
      { key: 'Alt+C', label: 'Create Master', run: () => this.altC(), off: ro });
    if (this.gstOn) btns.push({ key: 'Ctrl+O', label: 'Tax Analysis', run: () => this.taxAnalysis(), off: !this.isGstBase() });
    btns.push({ key: 'Alt+P', label: 'Print', run: () => this.printThis(), off: !this.alterId });
    if (inv) btns.push({ key: 'Alt+S', label: 'Stock Query', run: () => Actions.stockQuery(this.currentItem(), this.st.date) });
    if (this.st.emode === 'sj') btns.push({ key: 'Alt+V', label: 'Use BoM', run: () => { const p = this.parseFid(this.cur); const n = p && p.sec === 'd' ? p.n : this.st.sec.d.findIndex(r => r.item); this.fillFromBom(n < 0 ? 0 : n); } });
    return btns;
  }
  bottom() {
    return [{ key: 'A', label: 'Accept (Ctrl+A)', run: () => this.save() }, { key: 'D', label: 'Delete (Alt+D)', run: () => this.deleteThis(), off: !this.alterId },
      { key: 'X', label: 'Cancel Vch (Alt+X)', run: () => this.cancelThis(), off: !this.alterId }, { key: '2', label: 'Duplicate (Alt+2)', off: !this.alterId, run: () => App.push(new VoucherScreen({ duplicateOf: this.alterId })) },
      { key: 'PgUp', label: 'Previous Vch', run: () => this.navigate(-1) }, { key: 'PgDn', label: 'Next Vch', run: () => this.navigate(1) }];
  }
  altC() {
    const fid = this.cur || ''; const L = this.listFor(fid);
    if (L && L.create) return this.createMaster(fid, L.create);
    const p = this.parseFid(fid);
    if (p && ['a', 'q', 'r', 'am'].includes(p.fld)) return Calc.open();
    if (this.isInvMode()) { const s = this.sectionsFor(this.st.emode)[0]; return this.createMaster(s + this.st.sec[s].findIndex(r => !r.item) + '.it', 'item'); }
    return this.createMaster(this.st.emode === 'single' && !this.st.header ? 'hdr' : 'l' + this.st.lines.findIndex(l => !l.ledger) + '.l', 'ledger');
  }
  printInfo() { return { title: this.vtype.name + ' Voucher', sub: LK.fmtDateLong(this.st.date) }; }
  onKey(k) {
    const fid = this.cur; if (!fid) return false;
    const L = this.lp.open && this.listFor(fid);
    const isList = !!L;
    if (k === 'Enter' || k === 'Tab') { this.enter(); return true; }
    if (k === 'Escape') { this.escape(); return true; }
    if (k === 'Shift+Tab' || (k === 'ArrowUp' && !isList)) { this.focus(this.prev(fid)); return true; }
    if (k === 'ArrowDown' && !isList) { const p = this.parseFid(fid); if (fid === 'narr' || fid === 'ref' || fid === 'trk' || fid === 'due' || (p && p.fld !== 's')) return true; this.focus(this.next(fid)); return true; }
    if (isList) {
      if (k === 'ArrowDown') { this.lp.move(1); return true; }
      if (k === 'ArrowUp') { this.lp.move(-1); return true; }
      if (k === 'Ctrl+Enter') {
        // the highlighted entry of the list, or the name typed in full
        const cur = this.lp.current && this.lp.current(); const typed = this.input(fid).value;
        const v = cur && !cur.eol && cur.label ? cur.label : typed; const p = this.parseFid(fid);
        if (p && p.fld === 'it') { const it = this.b.itemByName(v) || this.b.itemByName(typed); if (it) Actions.alterItem(it.id); else Toast.show('Select a stock item to alter'); }
        else { const l = this.b.ledgerByName(v) || this.b.ledgerByName(typed); if (l) Actions.alterLedger(l.id); else Toast.show('Select a ledger to alter'); }
        return true;
      }
    }
    if (k === 'PageUp') { this.navigate(-1); return true; }
    if (k === 'PageDown') { this.navigate(1); return true; }
    if (/^l\d+\.s$/.test(fid)) {
      if (k === 'D') { this.setSide(fid, 'Dr'); return true; }
      if (k === 'C') { this.setSide(fid, 'Cr'); return true; }
      if (k === 'Space') { this.setSide(fid, this.st.lines[this.parseFid(fid).n].side === 'Dr' ? 'Cr' : 'Dr'); return true; }
      if (k.length === 1) return true;
    }
    if (k === 'Alt+R') { this.recallNarration(true); return true; }
    if (k === 'Ctrl+R') { this.recallNarration(false); return true; }
    if (k === 'Backspace') { const el = this.input(fid); if (el && !el.value && fid !== this.fieldOrder()[0]) { this.focus(this.prev(fid)); return true; } }
    return false;
  }
}
