/* Report framework (live, drill-down, period, detailed/condensed, export, print) and all report definitions. */
'use strict';

class ReportScreen extends Screen {
  /** cfg: { build(rs) -> model, periodMode: 'period'|'asOn'|'day'|'none', sub(rs), buttons(rs), configure(rs), period, detailed, voucherRows } */
  constructor(title, cfg) {
    super(title); this.cfg = cfg;
    this.period = cfg.period ? Object.assign({}, cfg.period) : Object.assign({}, App.period());
    if (cfg.periodMode === 'day' && !cfg.period) this.period = { from: App.date(), to: App.date() };
    this.detailed = !!cfg.detailed; this.opts = Object.assign({}, cfg.opts || {});
    this.sel = { side: 0, i: 0 }; this.hidden = []; this.selKey = null;
  }
  mount() {
    this.titleEl = h('div', { class: 'rep-title' }); this.subEl = h('div', { class: 'rep-sub' }); this.perEl = h('div', { class: 'rep-period' });
    this.scroll = h('div', { class: 'rep-scroll' });
    this.el.appendChild(h('div', { class: 'report', style: { width: '100%' } }, h('div', { class: 'rep-head' }, h('div', null, this.titleEl, this.subEl), this.perEl), this.scroll));
  }
  show() { this.rebuild(); }
  periodText() {
    const p = this.period, m = this.cfg.periodMode;
    if (m === 'none') return '';
    if (m === 'asOn') return 'as at ' + LK.fmtDateLong(p.to);
    if (p.from === p.to) return 'For ' + LK.fmtDateLong(p.from);
    return LK.fmtDateLong(p.from) + ' to ' + LK.fmtDateLong(p.to);
  }
  rebuild() {
    try { this.model = this.cfg.build(this); }
    catch (e) { console.error(e); this.model = { type: 'table', columns: [{ label: 'Error' }], rows: [{ cells: [e.message] }] }; }
    this.titleEl.textContent = this.model.title || this.title;
    this.subEl.textContent = (this.cfg.sub ? this.cfg.sub(this) : '') + (this.detailed && this.cfg.detailable !== false ? '  ·  Detailed' : '');
    this.perEl.textContent = this.periodText();
    this.render();
    App.chrome();
  }
  rowsOf(side) {
    const m = this.model;
    const rows = m.type === 'tshape' ? (side === 0 ? m.left.rows : m.right.rows) : m.rows;
    return rows.filter(r => !this.hidden.includes(r.key));
  }
  selectable(r) { return r && !r.nosel && !/total|narr|blank|head/.test(r.cls || ''); }
  render() {
    const m = this.model;
    this.scroll.innerHTML = ''; this.rowEls = [[], []];
    if (m.type === 'tshape') {
      const grid = h('div', { class: 'tshape' });
      [m.left, m.right].forEach((side, si) => {
        const tb = h('tbody');
        for (const r of this.rowsOf(si)) {
          const tr = h('tr', { class: (r.cls || ''), onmousedown: () => this.clickRow(si, r) },
            h('td', { class: r.ind ? 'ind' + r.ind : '', text: r.label }), h('td', { class: 'amt inner', text: r.inner || '' }), h('td', { class: 'amt', text: r.outer || '' }));
          tr._row = r; this.rowEls[si].push(tr); tb.appendChild(tr);
        }
        grid.appendChild(h('div', null, h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', { text: side.head[0] }), h('th', { class: 'amt', text: '' }), h('th', { class: 'amt', text: side.head[1] || '' }))), tb)));
      });
      this.scroll.appendChild(grid);
    } else {
      const tb = h('tbody');
      for (const r of this.rowsOf(0)) {
        const tr = h('tr', { class: r.cls || '', onmousedown: () => this.clickRow(0, r) }, r.cells.map((c, ci) => h('td', { class: (m.columns[ci] && m.columns[ci].cls || '') + (ci === 0 && r.ind ? ' ind' + r.ind : '') + (r.cellCls && r.cellCls[ci] ? ' ' + r.cellCls[ci] : ''), colspan: r.span && ci === r.cells.length - 1 ? r.span : null, text: c })));
        tr._row = r; this.rowEls[0].push(tr); tb.appendChild(tr);
      }
      const table = h('table', { class: 'rt' }, h('thead', null, h('tr', null, m.columns.map(c => h('th', { class: c.cls || '', style: c.w ? { width: c.w } : null, text: c.label })))), tb);
      if (m.foot && m.foot.length) table.appendChild(h('tfoot', null, m.foot.map(f => h('tr', null, f.cells.map((c, ci) => h('td', { class: m.columns[ci] && m.columns[ci].cls || '', text: c }))))));
      this.scroll.appendChild(table);
      if (!m.rows.length) this.scroll.appendChild(h('div', { class: 'empty-note', text: m.empty || 'No entries for this period. Press F2 to change the period.' }));
    }
    // restore selection
    const findKey = (si) => this.selKey ? this.rowEls[si].findIndex(tr => tr._row.key === this.selKey) : -1;
    let s = this.sel.side, i = findKey(s);
    if (i < 0) { i = Math.min(this.sel.i, this.rowEls[s].length - 1); }
    if (i < 0 || !this.selectable(this.rowEls[s][i] && this.rowEls[s][i]._row)) { i = this.rowEls[s].findIndex(tr => this.selectable(tr._row)); }
    if (i < 0 && m.type === 'tshape') { s = 1 - s; i = this.rowEls[s].findIndex(tr => this.selectable(tr._row)); }
    this.sel = { side: s, i: Math.max(i, 0) };
    this.paintSel();
  }
  paintSel() {
    for (const list of this.rowEls) for (const tr of list) tr.classList.remove('sel');
    const tr = this.rowEls[this.sel.side][this.sel.i];
    if (tr && this.selectable(tr._row)) { tr.classList.add('sel'); tr.scrollIntoView({ block: 'nearest' }); this.selKey = tr._row.key; }
  }
  curRow() { const tr = this.rowEls[this.sel.side][this.sel.i]; return tr && this.selectable(tr._row) ? tr._row : null; }
  clickRow(si, r) { const i = this.rowEls[si].findIndex(tr => tr._row === r); if (i >= 0 && this.selectable(r)) { this.sel = { side: si, i }; this.paintSel(); } }
  move(d) {
    const list = this.rowEls[this.sel.side]; if (!list.length) return;
    let i = this.sel.i; const step = Math.sign(d); let left = Math.abs(d);
    let last = i;
    while (left > 0) {
      i += step; if (i < 0 || i >= list.length) break;
      if (this.selectable(list[i]._row)) { last = i; left--; }
    }
    this.sel.i = last; this.paintSel();
  }
  async drill() {
    const r = this.curRow(); if (!r) return;
    if (r.voucherId) return Actions.alterVoucher(r.voucherId);
    if (r.drill) r.drill();
  }
  // voucher actions available when a voucher row is selected
  async voucherAction(kind) {
    const r = this.curRow(); const b = App.books;
    if (kind === 'add' || kind === 'insert') {
      const v = r && r.voucherId ? b.voucher(r.voucherId) : null;
      if (v) return App.push(new VoucherScreen({ typeId: v.typeId, date: v.date }));
      return Actions.newVoucherPicker(this.period.to);
    }
    if (!r || !r.voucherId) { Toast.show('Select a voucher first'); return; }
    const v = b.voucher(r.voucherId);
    if (kind === 'dup') return App.push(new VoucherScreen({ duplicateOf: v.id }));
    if (kind === 'delete') {
      if (!(await Dialog.confirm('Delete ' + b.voucherLabel(v) + '?', 'Delete?'))) return;
      b.deleteVoucher(v.id); await App.persist(); Toast.show('Voucher deleted'); this.rebuild();
    }
    if (kind === 'cancel') {
      if (v.cancelled) { Toast.show('Voucher is already cancelled'); return; }
      if (!(await Dialog.confirm('Cancel ' + b.voucherLabel(v) + '?\nThe voucher number is kept and the amounts are removed from the books.', 'Cancel Voucher?'))) return;
      b.cancelVoucher(v.id); await App.persist(); Toast.show('Voucher cancelled'); this.rebuild();
    }
  }
  async changePeriod(global) {
    const m = this.cfg.periodMode;
    if (m === 'none') return;
    if (m === 'asOn' && !global) {
      const d = await Dialog.date('Balance as at', this.period.to); if (!d) return;
      const from = App.books.fyStart(d) < App.books.company.booksFrom ? App.books.company.booksFrom : App.books.fyStart(d);
      this.period = { from, to: d };
    } else if (m === 'day' && !global) {
      const d = await Dialog.date('Change Date', this.period.to); if (!d) return;
      this.period = { from: d, to: d }; App.setDate(d);
    } else {
      const p = await Dialog.period(this.period.from, this.period.to); if (!p) return;
      this.period = p; if (global) App.setPeriod(Object.assign({}, p));
    }
    this.rebuild();
  }
  buttons() {
    const vr = this.cfg.voucherRows;
    const b = [
      { key: 'F2', label: this.cfg.periodMode === 'day' ? 'Date' : 'Period', run: () => this.changePeriod(false), off: this.cfg.periodMode === 'none' },
      { key: 'Alt+F2', label: 'Change Period', run: () => this.changePeriod(true), off: this.cfg.periodMode === 'none' }
    ];
    if (this.cfg.detailable !== false) b.push({ key: 'Alt+F1', label: this.detailed ? 'Condensed' : 'Detailed', run: () => { this.detailed = !this.detailed; this._collapsed = null; this.rebuild(); } });
    if (vr) b.push({ key: 'Alt+A', label: 'Add Vch', run: () => this.voucherAction('add') }, { key: 'Alt+I', label: 'Insert Vch', run: () => this.voucherAction('insert') },
      { key: 'Alt+2', label: 'Duplicate Vch', run: () => this.voucherAction('dup') }, { key: 'Alt+D', label: 'Delete Vch', run: () => this.voucherAction('delete') },
      { key: 'Alt+X', label: 'Cancel Vch', run: () => this.voucherAction('cancel') });
    b.push({ key: 'Ctrl+R', label: 'Hide Line', run: () => { const r = this.curRow(); if (r && r.key) { this.hidden.push(r.key); this.render(); } } },
      { key: 'Ctrl+U', label: 'Unhide Last', run: () => { this.hidden.pop(); this.render(); }, off: !this.hidden.length },
      { key: 'Alt+U', label: 'Unhide All', run: () => { this.hidden = []; this.render(); }, off: !this.hidden.length });
    return b.concat(this.cfg.buttons ? this.cfg.buttons(this) : []);
  }
  bottom() {
    const vr = this.cfg.voucherRows;
    return [
      { key: 'Enter', label: 'Drill down', run: () => this.drill() },
      { key: 'E', label: 'Export (Ctrl+E)', run: () => Actions.exportCurrent('csv') },
      { key: 'P', label: 'Print (Ctrl+P)', run: () => Actions.printCurrent() },
      { key: 'D', label: 'Delete', run: () => this.voucherAction('delete'), off: !vr },
      { key: 'X', label: 'Cancel Vch', run: () => this.voucherAction('cancel'), off: !vr },
      { key: '2', label: 'Duplicate', run: () => this.voucherAction('dup'), off: !vr },
      { key: 'Space', label: 'Select', run: () => this.onKey('Space') }
    ];
  }
  configure() { return this.cfg.configure ? () => this.cfg.configure(this) : null; }
  onKey(k) {
    if (this.cfg.onKey && this.cfg.onKey(this, k)) return true;
    if (k === 'ArrowDown') { this.move(1); return true; }
    if (k === 'ArrowUp') { this.move(-1); return true; }
    if (k === 'PageDown') { this.move(15); return true; }
    if (k === 'PageUp') { this.move(-15); return true; }
    if (k === 'Home' || k === 'Ctrl+Home') { this.sel.i = 0; this.move(1); this.move(-1); this.paintSel(); return true; }
    if (k === 'End' || k === 'Ctrl+End') { this.sel.i = this.rowEls[this.sel.side].length - 1; this.move(-1); this.move(1); return true; }
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && this.model.type === 'tshape') {
      const s = k === 'ArrowLeft' ? 0 : 1; if (s !== this.sel.side) {
        const list = this.rowEls[s]; let i = Math.min(this.sel.i, list.length - 1);
        while (i >= 0 && !this.selectable(list[i]._row)) i--;
        if (i < 0) i = list.findIndex(tr => this.selectable(tr._row));
        if (i >= 0) { this.sel = { side: s, i }; this.paintSel(); }
      }
      return true;
    }
    if (k === 'Enter') { this.drill(); return true; }
    if (k === 'Ctrl+Enter') { const r = this.curRow(); if (r && r.alter) r.alter(); else if (r && r.voucherId) Actions.alterVoucher(r.voucherId); return true; }
    if ((k === '+' || k === '=') && this.cfg.periodMode === 'day') { const d = LK.addDays(this.period.to, 1); this.period = { from: d, to: d }; App.setDate(d); this.rebuild(); return true; }
    if (k === '-' && this.cfg.periodMode === 'day') { const d = LK.addDays(this.period.to, -1); this.period = { from: d, to: d }; App.setDate(d); this.rebuild(); return true; }
    return false;
  }
  printInfo() { return { title: this.model ? (this.model.title || this.title) : this.title, sub: this.periodText() }; }
  exportRows() {
    const m = this.model; const out = [];
    out.push([App.books.company.name]); out.push([this.printInfo().title]); out.push([this.periodText()]); out.push([]);
    if (m.type === 'tshape') {
      for (const side of [m.left, m.right]) {
        out.push([side.head[0], '', side.head[1] || '']);
        for (const r of side.rows) if (!/blank/.test(r.cls || '')) out.push([(r.ind ? '  '.repeat(r.ind) : '') + r.label, r.inner || '', r.outer || '']);
        out.push([]);
      }
    } else {
      out.push(m.columns.map(c => c.label));
      for (const r of m.rows) out.push(r.cells.map((c, i) => (i === 0 && r.ind ? '  '.repeat(r.ind) : '') + c));
      for (const f of (m.foot || [])) out.push(f.cells);
    }
    return out;
  }
}

/* ---------------------------------------------------------------- helpers */
const R = {
  amt: p => p ? LK.fmtAmount(p) : '',
  drcr: p => p ? LK.fmtAmount(Math.abs(p)) + (p > 0 ? ' Dr' : ' Cr') : '',
  dr: p => p > 0 ? LK.fmtAmount(p) : '',
  cr: p => p < 0 ? LK.fmtAmount(-p) : '',
  /** child rows (sub-groups and ledgers) of a group for detailed views; sign converts closing (+Dr) to the side's view */
  children(gid, period, data, depth, sign, opts) {
    const b = App.books; const rows = [];
    for (const g of b.groupChildren(gid)) {
      const t = data.tot.get(g.id);
      if (!t.closing && !(opts && opts.showZero)) continue;
      rows.push({ key: 'g' + g.id, label: g.name, inner: R.amt(sign * t.closing), ind: depth, cls: 'sub', drill: () => App.push(Reports.groupSummary(g.id, period)) });
      if (opts && opts.deep) rows.push(...R.children(g.id, period, data, depth + 1, sign, opts));
    }
    for (const l of b.ledgerChildren(gid)) {
      const bl = data.bal.get(l.id);
      if (!bl.closing && !(opts && opts.showZero)) continue;
      rows.push({ key: 'l' + l.id, label: l.name, inner: R.amt(sign * bl.closing), ind: depth, cls: 'sub', drill: () => App.push(Reports.ledger(l.id, period)), alter: () => Actions.alterLedger(l.id) });
    }
    return rows;
  },
  pad(L, Rr) { while (L.length < Rr.length) L.push({ label: '', cls: 'blank' }); while (Rr.length < L.length) Rr.push({ label: '', cls: 'blank' }); }
};

const Reports = {
  balanceSheet(period) {
    return new ReportScreen('Balance Sheet', {
      periodMode: 'asOn', period,
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const B = b.balanceSheet(from, to);
        const order = (list, names) => list.slice().sort((x, y) => { const a = names.indexOf(x.name), c = names.indexOf(y.name); return (a < 0 ? 99 : a) - (c < 0 ? 99 : c); });
        const L = [], A = [];
        const data = { tot: B.tot, bal: B.P.bal };
        for (const g of order(B.liabilities, ['Capital Account', 'Loans (Liability)', 'Current Liabilities', 'Branch / Divisions', 'Suspense A/c'])) {
          L.push({ key: 'g' + g.groupId, label: g.name, outer: R.amt(g.amount), cls: 'bold', drill: () => App.push(Reports.groupSummary(g.groupId, rs.period)) });
          if (rs.detailed) L.push(...R.children(g.groupId, rs.period, data, 1, -1));
        }
        L.push({ key: 'pnl', label: 'Profit & Loss A/c', outer: R.amt(B.pnl.total) || '0.00', cls: 'bold', drill: () => App.push(Reports.profitLoss(rs.period)) });
        L.push({ key: 'pnl-o', label: 'Opening Balance', inner: R.amt(B.pnl.opening) || '0.00', ind: 1, cls: 'sub', drill: () => B.pnl.ledgerId && App.push(Reports.ledger(B.pnl.ledgerId, rs.period)) });
        L.push({ key: 'pnl-c', label: 'Current Period', inner: R.amt(B.pnl.current) || '0.00', ind: 1, cls: 'sub', drill: () => App.push(Reports.profitLoss(rs.period)) });
        for (const g of order(B.assets, ['Fixed Assets', 'Investments', 'Current Assets', 'Misc. Expenses (ASSET)'])) {
          A.push({ key: 'g' + g.groupId, label: g.name, outer: R.amt(g.amount), cls: 'bold', drill: () => App.push(Reports.groupSummary(g.groupId, rs.period)) });
          if (rs.detailed) A.push(...R.children(g.groupId, rs.period, data, 1, 1));
        }
        if (B.diffSide === 'L') L.push({ key: 'diff', label: 'Diff. in Opening Balances', outer: R.amt(B.diff), cls: 'bold', drill: () => App.push(Reports.trialBalance(rs.period)) });
        if (B.diffSide === 'A') A.push({ key: 'diff', label: 'Diff. in Opening Balances', outer: R.amt(-B.diff), cls: 'bold', drill: () => App.push(Reports.trialBalance(rs.period)) });
        R.pad(L, A);
        L.push({ label: 'Total', outer: LK.fmtAmount(B.liabTotal), cls: 'total' });
        A.push({ label: 'Total', outer: LK.fmtAmount(B.assetTotal), cls: 'total' });
        return { type: 'tshape', left: { head: ['Liabilities', 'as at ' + LK.fmtDate(to)], rows: L }, right: { head: ['Assets', 'as at ' + LK.fmtDate(to)], rows: A } };
      }
    });
  },

  profitLoss(period) {
    return new ReportScreen('Profit & Loss A/c', {
      periodMode: 'period', period,
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const P = b.profitLoss(from, to);
        const data = { tot: P.tot, bal: P.bal };
        const grp = (r, sign) => {
          if (r.stock) return [{ key: 'stock-' + r.stock, label: r.name, outer: R.amt(r.amount) || '0.00', cls: 'bold',
            drill: () => App.push(Reports.stockSummary(r.stock === 'opening' ? { from: rs.period.from, to: rs.period.from } : rs.period)) }];
          const out = [{ key: 'g' + r.groupId, label: r.name, outer: R.amt(r.amount) || '0.00', cls: 'bold', drill: () => App.push(Reports.groupSummary(r.groupId, rs.period)) }];
          if (rs.detailed) out.push(...R.children(r.groupId, rs.period, data, 1, sign));
          return out;
        };
        const sum = a => a.reduce((s, r) => s + r.amount, 0);
        let L = [], Rr = [];
        P.trading.dr.forEach(r => L.push(...grp(r, 1)));
        P.trading.cr.forEach(r => Rr.push(...grp(r, -1)));
        const gp = P.grossProfit;
        if (gp > 0) L.push({ key: 'gp', label: 'Gross Profit c/o', outer: R.amt(gp), cls: 'bold', nosel: true });
        if (gp < 0) Rr.push({ key: 'gl', label: 'Gross Loss c/o', outer: R.amt(-gp), cls: 'bold', nosel: true });
        const t1 = Math.max(sum(P.trading.dr) + Math.max(gp, 0), sum(P.trading.cr) + Math.max(-gp, 0));
        if (P.trading.dr.length || P.trading.cr.length) {
          R.pad(L, Rr);
          L.push({ label: '', outer: LK.fmtAmount(t1), cls: 'total' }); Rr.push({ label: '', outer: LK.fmtAmount(t1), cls: 'total' });
        }
        if (gp < 0) L.push({ key: 'glb', label: 'Gross Loss b/f', outer: R.amt(-gp), cls: 'bold', nosel: true });
        if (gp > 0) Rr.push({ key: 'gpb', label: 'Gross Profit b/f', outer: R.amt(gp), cls: 'bold', nosel: true });
        P.pl.dr.forEach(r => L.push(...grp(r, 1)));
        P.pl.cr.forEach(r => Rr.push(...grp(r, -1)));
        const np = P.netProfit;
        if (np > 0) L.push({ key: 'np', label: 'Nett Profit', outer: R.amt(np), cls: 'bold', nosel: true });
        if (np < 0) Rr.push({ key: 'nl', label: 'Nett Loss', outer: R.amt(-np), cls: 'bold', nosel: true });
        const t2 = Math.max(Math.max(-gp, 0) + sum(P.pl.dr) + Math.max(np, 0), Math.max(gp, 0) + sum(P.pl.cr) + Math.max(-np, 0));
        R.pad(L, Rr);
        L.push({ label: 'Total', outer: LK.fmtAmount(t2), cls: 'total' }); Rr.push({ label: 'Total', outer: LK.fmtAmount(t2), cls: 'total' });
        return { type: 'tshape', left: { head: ['Particulars', LK.fmtDate(from) + ' to ' + LK.fmtDate(to)], rows: L }, right: { head: ['Particulars', LK.fmtDate(from) + ' to ' + LK.fmtDate(to)], rows: Rr } };
      }
    });
  },

  trialBalance(period) {
    return new ReportScreen('Trial Balance', {
      periodMode: 'period', period,
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const T = b.trialBalance(from, to);
        const rows = [];
        const addTree = (gid, depth) => {
          for (const g of b.groupChildren(gid)) {
            const t = T.tot.get(g.id); if (!t.closing) continue;
            rows.push({ key: 'g' + g.id, cells: [g.name, R.dr(t.closing), R.cr(t.closing)], ind: depth, cls: 'sub', drill: () => App.push(Reports.groupSummary(g.id, rs.period)) });
            addTree(g.id, depth + 1);
          }
          for (const l of b.ledgerChildren(gid)) {
            const c = T.bal.get(l.id).closing; if (!c) continue;
            rows.push({ key: 'l' + l.id, cells: [l.name, R.dr(c), R.cr(c)], ind: depth, cls: 'sub', drill: () => App.push(Reports.ledger(l.id, rs.period)), alter: () => Actions.alterLedger(l.id) });
          }
          const sih = b.groupByName('Stock-in-Hand');
          if (T.openingStock && sih && gid === sih.id) rows.push({ key: 'openstock', cells: ['Opening Stock', R.dr(T.openingStock), R.cr(T.openingStock)], ind: depth, cls: 'sub', drill: () => App.push(Reports.stockSummary({ from: b.fyStart(rs.period.from), to: b.fyStart(rs.period.from) })) });
        };
        for (const r of T.rows) {
          if (r.kind === 'group') {
            rows.push({ key: 'g' + r.id, cells: [r.name, R.dr(r.closing), R.cr(r.closing)], cls: 'bold', drill: () => App.push(Reports.groupSummary(r.id, rs.period)) });
            if (rs.detailed) addTree(r.id, 1);
          } else rows.push({ key: 'l' + r.id, cells: [r.name, R.dr(r.closing), R.cr(r.closing)], cls: 'bold', drill: () => App.push(Reports.ledger(r.id, rs.period)) });
        }
        if (T.diff) rows.push({ key: 'diff', cells: ['Diff. in Opening Balances', T.diff < 0 ? R.amt(-T.diff) : '', T.diff > 0 ? R.amt(T.diff) : ''], cls: 'bold', nosel: true });
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Closing Balance  Debit', cls: 'amt', w: '170px' }, { label: 'Credit', cls: 'amt', w: '170px' }],
          rows, foot: [{ cells: ['Grand Total', LK.fmtAmount(T.totalDr), LK.fmtAmount(T.totalCr)] }] };
      }
    });
  },

  /** Group Summary. gid may be an array of group ids (e.g. Cash/Bank Books). */
  groupSummary(gid, period, title) {
    const ids = Array.isArray(gid) ? gid : [gid];
    const name = title || (Array.isArray(gid) ? 'Group Summary' : App.books.group(gid).name);
    return new ReportScreen('Group Summary', {
      periodMode: 'period', period, opts: { tx: false },
      sub: () => name,
      configure: rs => pick({ title: 'Configure', items: [{ label: 'Show opening balance and transactions: ' + (rs.opts.tx ? 'Yes' : 'No'), mn: 'O', value: 'tx' }] })
        .then(it => { if (it) { rs.opts.tx = !rs.opts.tx; rs.rebuild(); } }),
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const stock = b.stockIntegrated() ? b.stockAt(to) : 0;
        const bal = b.balances(from, to); const tot = b.groupTotals(bal, stock);
        const sih = b.groupByName('Stock-in-Hand');
        const rows = []; const tx = rs.opts.tx;
        const cellsOf = (t, label) => tx ? [label, R.drcr(t.opening), R.amt(t.dr), R.amt(t.cr), R.drcr(t.closing)] : [label, R.dr(t.closing), R.cr(t.closing)];
        const addTree = (g0, depth) => {
          for (const g of b.groupChildren(g0)) {
            const t = tot.get(g.id);
            rows.push({ key: 'g' + g.id, cells: cellsOf(t, g.name), ind: depth, cls: depth ? 'sub' : 'bold', drill: () => App.push(Reports.groupSummary(g.id, rs.period)), alter: () => Actions.alterGroup(g.id) });
            if (rs.detailed) addTree(g.id, depth + 1);
          }
          for (const l of b.ledgerChildren(g0)) {
            const t = bal.get(l.id);
            rows.push({ key: 'l' + l.id, cells: cellsOf(t, l.name), ind: depth, cls: depth ? 'sub' : '', drill: () => App.push(Reports.ledger(l.id, rs.period)), alter: () => Actions.alterLedger(l.id) });
          }
          if (stock && sih && g0 === sih.id) rows.push({ key: 'closingstock', cells: cellsOf({ opening: b.stockAt(LK.addDays(from, -1)), dr: 0, cr: 0, closing: stock }, 'Closing Stock'), ind: depth, cls: depth ? 'sub' : '', drill: () => App.push(Reports.stockSummary(rs.period)) });
        };
        const total = { opening: 0, dr: 0, cr: 0, closing: 0 };
        if (ids.length > 1) {
          for (const id of ids) {
            const g = b.group(id); if (!g) continue; const t = tot.get(id);
            rows.push({ key: 'g' + id, cells: cellsOf(t, g.name), cls: 'bold', drill: () => App.push(Reports.groupSummary(id, rs.period)) });
            if (rs.detailed) addTree(id, 1);
            for (const k of Object.keys(total)) total[k] += t[k];
          }
        } else { addTree(ids[0], 0); Object.assign(total, tot.get(ids[0])); }
        const columns = tx
          ? [{ label: 'Particulars' }, { label: 'Opening Balance', cls: 'amt', w: '150px' }, { label: 'Debit', cls: 'amt', w: '130px' }, { label: 'Credit', cls: 'amt', w: '130px' }, { label: 'Closing Balance', cls: 'amt', w: '150px' }]
          : [{ label: 'Particulars' }, { label: 'Closing Balance  Debit', cls: 'amt', w: '170px' }, { label: 'Credit', cls: 'amt', w: '170px' }];
        return { type: 'table', title: name, columns, rows, foot: [{ cells: cellsOf(total, 'Grand Total') }], empty: 'No sub-groups or ledgers under this group yet.' };
      }
    });
  },

  ledger(lid, period) {
    return new ReportScreen('Ledger Vouchers', {
      periodMode: 'period', period, voucherRows: true, opts: { running: false, lid },
      sub: rs => { const l = App.books.ledger(rs.opts.lid); return l ? 'Ledger: ' + l.name + (l.groupId ? '  (' + App.books.group(l.groupId).name + ')' : '') : ''; },
      configure: rs => pick({ title: 'Configure', items: [{ label: 'Show running balance: ' + (rs.opts.running ? 'Yes' : 'No'), mn: 'R', value: 'r' }] })
        .then(it => { if (it) { rs.opts.running = !rs.opts.running; rs.rebuild(); } }),
      buttons: rs => [{ key: 'F4', label: 'Ledger', run: async () => { const l = await Actions.chooseLedger('Change Ledger'); if (l) { rs.opts.lid = l.id; rs.rebuild(); } } },
        { key: 'Ctrl+Enter', label: 'Alter Ledger', hidden: true, run: () => Actions.alterLedger(rs.opts.lid) }],
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const LV = b.ledgerVouchers(rs.opts.lid, from, to);
        const rows = [];
        for (const r of LV.rows) {
          const cells = [LK.fmtDate(r.date), r.particulars, r.type + (r.optional ? ' (Optional)' : ''), String(r.number), R.dr(r.amount), R.cr(r.amount)];
          if (rs.opts.running) cells.push(R.drcr(r.running));
          rows.push({ key: 'v' + r.voucherId, voucherId: r.voucherId, cells, cls: r.optional ? 'sub' : '' });
          if (rs.detailed && r.narration) rows.push({ key: 'n' + r.voucherId, cells: ['', r.narration, '', '', '', ''].concat(rs.opts.running ? [''] : []), cls: 'narr' });
        }
        const columns = [{ label: 'Date', w: '84px' }, { label: 'Particulars' }, { label: 'Vch Type', w: '120px' }, { label: 'Vch No.', w: '70px', cls: 'num' }, { label: 'Debit', cls: 'amt', w: '130px' }, { label: 'Credit', cls: 'amt', w: '130px' }];
        if (rs.opts.running) columns.push({ label: 'Balance', cls: 'amt', w: '140px' });
        const ex = rs.opts.running ? [''] : [];
        const foot = [
          { cells: ['', 'Opening Balance', '', '', R.dr(LV.opening), R.cr(LV.opening)].concat(ex) },
          { cells: ['', 'Current Total', '', '', R.amt(LV.dr), R.amt(LV.cr)].concat(ex) },
          { cells: ['', 'Closing Balance', '', '', R.dr(LV.closing), R.cr(LV.closing)].concat(ex) }
        ];
        return { type: 'table', columns, rows, foot };
      }
    });
  },

  dayBook(opts) {
    opts = opts || {};
    return new ReportScreen(opts.title || 'Day Book', {
      periodMode: opts.period ? 'period' : 'day', period: opts.period, voucherRows: true,
      sub: () => opts.sub || '',
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const list = b.dayBook(from, to, opts.filter);
        const rows = [];
        for (const r of list) {
          rows.push({ key: 'v' + r.voucherId, voucherId: r.voucherId, cls: r.cancelled ? 'cancelled' : (r.optional ? 'sub' : ''),
            cells: [LK.fmtDate(r.date), r.cancelled ? r.particulars + '  (cancelled)' : r.particulars, r.type + (r.optional ? ' (Optional)' : ''), String(r.number),
              r.qtyIn !== undefined ? r.qtyIn : R.dr(r.amount), r.qtyOut !== undefined ? r.qtyOut : R.cr(r.amount)] });
          if (rs.detailed && r.narration) rows.push({ key: 'n' + r.voucherId, cells: ['', r.narration, '', '', '', ''], cls: 'narr' });
        }
        const dr = list.reduce((s, r) => s + (r.amount > 0 ? r.amount : 0), 0), cr = list.reduce((s, r) => s + (r.amount < 0 ? -r.amount : 0), 0);
        const inv = App.books.d.features.maintainInventory;
        return { type: 'table', columns: [{ label: 'Date', w: '84px' }, { label: 'Particulars' }, { label: 'Vch Type', w: '130px' }, { label: 'Vch No.', w: '70px', cls: 'num' }, { label: inv ? 'Debit Amt / Inwards Qty' : 'Debit Amount', cls: 'amt', w: '160px' }, { label: inv ? 'Credit Amt / Outwards Qty' : 'Credit Amount', cls: 'amt', w: '160px' }],
          rows, foot: list.length ? [{ cells: ['', 'Total (' + list.length + ' vouchers)', '', '', R.amt(dr), R.amt(cr)] }] : [] };
      }
    });
  },

  register(base, period) {
    return new ReportScreen(base + ' Register', {
      periodMode: 'period', period, detailable: false,
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const months = b.register(base, from, to);
        const invOnly = LK.BASE_BY_NAME[base] && LK.BASE_BY_NAME[base].invOnly;
        let n = 0, dr = 0, cr = 0;
        const rows = months.map(m => {
          n += m.count; dr += invOnly ? m.value : m.dr; cr += m.cr;
          return { key: m.key, cells: invOnly ? [m.label + ' ' + m.key.slice(0, 4), m.count ? String(m.count) : '', R.amt(m.value)] : [m.label + ' ' + m.key.slice(0, 4), m.count ? String(m.count) : '', R.amt(m.dr), R.amt(m.cr)],
            drill: () => App.push(Reports.dayBook({ title: base + ' Vouchers', filter: { base }, period: { from: m.from, to: m.to }, sub: m.label })) };
        });
        if (invOnly) return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Vouchers', cls: 'num', w: '90px' }, { label: 'Value', cls: 'amt', w: '160px' }], rows, foot: [{ cells: ['Grand Total', String(n), R.amt(dr)] }] };
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Vouchers', cls: 'num', w: '90px' }, { label: 'Debit', cls: 'amt', w: '160px' }, { label: 'Credit', cls: 'amt', w: '160px' }],
          rows, foot: [{ cells: ['Grand Total', String(n), R.amt(dr), R.amt(cr)] }] };
      }
    });
  },

  ratios(period) {
    return new ReportScreen('Ratio Analysis', {
      periodMode: 'period', period, detailable: false,
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const X = b.ratios(from, to);
        const fmtR = (v, unit) => v === null || !isFinite(v) ? '-' : unit === ':1' ? v.toFixed(2) + ' : 1' : unit === '%' ? v.toFixed(2) + ' %' : unit === 'x' ? v.toFixed(2) : unit === 'days' ? v.toFixed(2) + ' days' : LK.fmtAmount(Math.round(v));
        const L = X.principal.map(([n, v, note, unit], i) => ({ key: 'p' + i, label: n + (note ? '  ' + note : ''), outer: unit ? fmtR(v, unit) : LK.fmtAmount(v || 0),
          drill: () => { const g = b.groupByName(n); if (g) App.push(Reports.groupSummary(g.id, rs.period)); else if (n === 'Nett Profit') App.push(Reports.profitLoss(rs.period)); } }));
        const Rr = X.ratios.map(([n, v, note, unit], i) => ({ key: 'r' + i, label: n + (note ? '  ' + note : ''), outer: fmtR(v, unit), nosel: false }));
        R.pad(L, Rr);
        return { type: 'tshape', left: { head: ['Principal Groups', ''], rows: L }, right: { head: ['Principal Ratios', ''], rows: Rr } };
      }
    });
  },

  editLog() {
    return new ReportScreen('Edit Log', {
      periodMode: 'none', detailable: false,
      build: () => {
        const log = App.books.d.editLog.slice().reverse();
        const rows = log.map((e, i) => {
          const d = new Date(e.at);
          return { key: 'e' + i, voucherId: e.kind === 'Voucher' && e.action !== 'Deleted' && App.books.voucher(e.id) ? e.id : null,
            cells: [LK.fmtDateLong(d.toISOString().slice(0, 10)) + ' ' + d.toTimeString().slice(0, 8), e.user, e.action, e.kind, e.summary] };
        });
        return { type: 'table', columns: [{ label: 'Date & Time', w: '170px' }, { label: 'User', w: '80px' }, { label: 'Action', w: '90px' }, { label: 'Master / Voucher', w: '120px' }, { label: 'Details' }], rows, empty: 'No changes recorded yet.' };
      }
    });
  },

  chartGroups() {
    return new ReportScreen('Chart of Accounts', {
      periodMode: 'none', detailable: false, sub: () => 'Groups and ledgers',
      buttons: () => [{ key: 'Alt+C', label: 'Create Ledger', run: () => Actions.createLedger() }, { key: 'Ctrl+C', label: 'Create Group', run: () => Actions.createGroup() }],
      build: () => {
        const b = App.books; const rows = [];
        const walk = (gid, depth) => {
          for (const g of b.groupChildren(gid)) {
            rows.push({ key: 'g' + g.id, cells: [g.name, depth ? 'Sub-group' : 'Primary group · ' + LK.NATURE[g.nature], ''], ind: depth, cls: depth ? '' : 'bold', drill: () => Actions.alterGroup(g.id) });
            walk(g.id, depth + 1);
          }
          for (const l of b.ledgerChildren(gid)) rows.push({ key: 'l' + l.id, cells: [l.name, 'Ledger', l.opening ? R.drcr(l.opening) : ''], ind: depth, cls: 'sub', drill: () => Actions.alterLedger(l.id) });
        };
        walk(null, 0);
        const pnl = b.d.ledgers.find(l => l.isPnL);
        if (pnl) rows.push({ key: 'l' + pnl.id, cells: [pnl.name, 'Ledger (Primary)', pnl.opening ? R.drcr(pnl.opening) : ''], cls: 'sub', drill: () => Actions.alterLedger(pnl.id) });
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Type', w: '220px' }, { label: 'Opening Balance', cls: 'amt', w: '160px' }], rows };
      }
    });
  },

  chartVoucherTypes() {
    return new ReportScreen('Voucher Types', {
      periodMode: 'none', detailable: false,
      buttons: () => [{ key: 'Alt+C', label: 'Create', run: () => Actions.createVoucherType() }],
      build: () => {
        const b = App.books;
        const rows = b.d.voucherTypes.map(t => ({ key: 't' + t.id, cells: [t.name, t.base, t.abbr, String(b.d.vouchers.filter(v => v.typeId === t.id).length)], drill: () => Actions.alterVoucherType(t.id) }));
        return { type: 'table', columns: [{ label: 'Name' }, { label: 'Type of Voucher', w: '160px' }, { label: 'Abbr.', w: '90px' }, { label: 'Vouchers', cls: 'num', w: '90px' }], rows };
      }
    });
  },

  help() {
    return new ReportScreen('Keyboard Shortcuts', {
      periodMode: 'none', detailable: false,
      build: () => ({ type: 'table', columns: [{ label: 'Key', w: '170px' }, { label: 'Action' }, { label: 'Where', w: '200px' }],
        rows: SHORTCUTS.map((s, i) => s.length === 1 ? { key: 's' + i, cells: [s[0], '', ''], cls: 'bold', nosel: true } : { key: 's' + i, cells: s }) })
    });
  }
};

const SHORTCUTS = [
  ['Navigation and company'],
  ['Alt+G', 'Go To any report, master or voucher', 'Anywhere'], ['Ctrl+G', 'Switch To: replace the current report', 'Anywhere'],
  ['Alt+K', 'Company menu: create, alter, select, shut', 'Anywhere'], ['Alt+Y', 'Data menu: backup, restore, repair', 'Anywhere'],
  ['Alt+Z', 'Exchange menu', 'Anywhere'], ['Alt+O', 'Import menu (Tally XML)', 'Anywhere'], ['Alt+E / Ctrl+E', 'Export menu / export current screen to CSV', 'Anywhere'],
  ['Alt+P / Ctrl+P', 'Print menu / print current screen', 'Anywhere'], ['Alt+M / Ctrl+M', 'Share menu', 'Anywhere'], ['F1 / Ctrl+F1', 'Help menu / this list', 'Anywhere'],
  ['F2 / Alt+F2', 'Change date / change period', 'Gateway, vouchers, reports'], ['F3 / Alt+F3 / Ctrl+F3', 'Switch company / select company / shut company', 'Anywhere'],
  ['F11', 'Company Features', 'Anywhere'], ['F12', 'Configure current screen', 'Reports'], ['Ctrl+N', 'Show or hide the calculator', 'Anywhere'],
  ['Ctrl+A', 'Accept (save) the current form or voucher', 'Forms, vouchers'], ['Esc / Ctrl+Q', 'Go back / quit the current screen', 'Anywhere'],
  ['Ctrl+Alt+R', 'Repair (rewrite) company data', 'Anywhere'], ['Ctrl+Alt+B', 'Build information', 'Anywhere'], ['Ctrl + / Ctrl -', 'Zoom in / out', 'Anywhere'],
  ['Vouchers'],
  ['F4', 'Contra', 'Voucher entry'], ['F5', 'Payment', 'Voucher entry'], ['F6', 'Receipt', 'Voucher entry'], ['F7', 'Journal', 'Voucher entry'],
  ['F8', 'Sales', 'Voucher entry'], ['F9', 'Purchase', 'Voucher entry'], ['Alt+F5', 'Debit Note', 'Voucher entry'], ['Alt+F6', 'Credit Note', 'Voucher entry'],
  ['F10', 'Other voucher types', 'Voucher entry'], ['Ctrl+H', 'Change mode: Item Invoice / Accounting Invoice / As Voucher (Dr/Cr)', 'Voucher entry'],
  ['Alt+F7', 'Stock Journal', 'Voucher entry'], ['Ctrl+F7', 'Physical Stock', 'Voucher entry'], ['Alt+F8', 'Delivery Note', 'Voucher entry'], ['Alt+F9', 'Receipt Note', 'Voucher entry'],
  ['Ctrl+F5', 'Rejection Out', 'Voucher entry'], ['Ctrl+F6', 'Rejection In', 'Voucher entry'], ['Alt+S', 'Stock Query for the current item', 'Voucher entry, stock reports'],
  ['Alt+V', 'Fill components from the bill of materials', 'Stock Journal'], ['Alt+B', 'Bill of materials', 'Stock Item alteration'],
  ['Ctrl+L', 'Mark voucher as Optional', 'Voucher entry'], ['Alt+D / Alt+X', 'Delete / cancel voucher', 'Voucher alteration, reports'],
  ['Alt+2', 'Duplicate voucher', 'Voucher alteration, reports'], ['Alt+I / Alt+A', 'Insert / add voucher', 'Reports'],
  ['Ctrl+D', 'Remove the current line', 'Voucher entry'], ['Alt+C', 'Create ledger on the fly (ledger field) / calculator (amount field)', 'Voucher entry'],
  ['Alt+R / Ctrl+R', 'Repeat narration of the same party / same voucher type', 'Voucher entry (narration)'],
  ['PgUp / PgDn', 'Previous / next voucher', 'Voucher entry'], ['Ctrl+Enter', 'Alter the ledger in the current field', 'Voucher entry'],
  ['Orders, GST and printing'],
  ['Ctrl+F8 / Ctrl+F9', 'Sales Order / Purchase Order (F11: Enable order processing)', 'Voucher entry'],
  ['Ctrl+O', 'Tax Analysis: how GST was worked out for this voucher', 'Voucher entry (GST on)'],
  ['Alt+P', 'Print the voucher (tax invoice) being altered', 'Voucher alteration'], ['F12', 'Copies, logo and declaration', 'Voucher printing'],
  ['F5', 'Return View / Nature View', 'GSTR-1'], ['Ctrl+E', 'Export the return as JSON for the GST offline tool', 'GSTR-1, GSTR-3B'],
  ['Alt+R', 'Recompute GST details after changing masters', 'GST reports'], ['Alt+L', 'Close or reopen an order', 'Orders Outstanding'],
  ['Security, audit, data and languages'],
  ['Alt+K > U', 'Security Control: users, roles, password policy, period lock, encryption, login history', 'Anywhere'], ['Alt+K > R', 'Change user (log in as someone else)', 'Secured company'],
  ['Alt+L', 'Edit Log of the voucher being altered', 'Voucher alteration'], ['Alt+F / Ctrl+D / Alt+V', 'Filter / deleted vouchers only / verify the chain', 'Edit Log'],
  ['Alt+K > G', 'Create a group company (consolidated, read-only)', 'Anywhere'], ['Alt+Y > T', 'Split company data by financial year', 'Company open'],
  ['Alt+Y > K', 'Scheduled backup', 'Anywhere'], ['Alt+Y > V or Alt+Z > L', 'Server (LAN): run this computer as the server, find or connect to one', 'Anywhere'],
  ['Online GST'],
  ['Alt+I / Alt+W', 'e-Invoice / e-Way Bill actions for the voucher', 'Voucher alteration'], ['Alt+T', 'TDS/TCS: fill the deduction, or statutory payment and challan details', 'Voucher entry'], ['Alt+B', 'Bank details: cheque/DD/NEFT number, date, favouring', 'Payment, Receipt, Contra'], ['Alt+F', 'SmartFind: search ledgers, items, vouchers (number, reference, amount), reports', 'Anywhere'], ['Ctrl+M', 'E-mail the current voucher or report as PDF', 'Anywhere'], ['Ctrl+Alt+W', 'Share on WhatsApp', 'Anywhere'], ['Ctrl+A / Alt+Q / Alt+R / Alt+D', 'POS: payment / quantity / rate / discount of the selected line', 'POS Billing'], ['Alt+I / Alt+M', 'Import bank statement / auto-match it', 'Bank Reconciliation'], ['Alt+Z > I / W / R', 'e-Invoice, e-Way Bill, GSTR-2B reconciliation', 'Anywhere'],
  ['Alt+G / Ctrl+E / Alt+M', 'Generate all pending / export JSON / import the portal response', 'e-Invoice, e-Way Bill'], ['Alt+T', 'Transport details (distance, vehicle)', 'e-Way Bill report'],
  ['Alt+V', 'Open the GST portal', 'GSTR-1, GSTR-3B, 2B'], ['Alt+J / Alt+F', 'Upload the return / file it or mark it filed', 'GSTR-1, GSTR-3B'],
  ['A / R / P', 'IMS: accept / reject / keep pending', 'GSTR-2B Reconciliation'], ['Ctrl+Alt+N', 'Notifications: due dates, pending e-invoices, expiring e-way bills, MSME dues', 'Anywhere'],
  ['Ctrl+K', 'Display language: English / हिन्दी', 'Anywhere'], ['Ctrl+W', 'Data-entry language: type names and narrations phonetically in Hindi (raam → राम)', 'Anywhere'],
  ['Reports'],
  ['Enter', 'Drill down', 'Reports'], ['Ctrl+Enter', 'Alter master or voucher under the cursor', 'Reports'], ['Alt+F1', 'Detailed / condensed view', 'Reports'],
  ['Ctrl+R / Ctrl+U / Alt+U', 'Hide line / unhide last / unhide all', 'Reports'], ['+ / -', 'Next / previous day', 'Day Book'],
  ['Space / Shift+Space / Ctrl+Alt+I', 'Select line / select all / invert the selection', 'Reports'], ['Shift+Up / Shift+Down', 'Extend the selection', 'Reports'],
  ['Ctrl+Shift+Home / Ctrl+Shift+End', 'Select to the top / to the end', 'Reports'], ['Shift+Enter', 'Expand or collapse the line', 'Reports'],
  ['F4', 'Change ledger / stock item / stock group / godown', 'Ledger, stock and godown reports'], ['← / →', 'Move between Liabilities and Assets sides', 'Balance Sheet, P&L'],
  ['Typing'],
  ['Amounts', 'Accept arithmetic: 1200*3+500', 'Any amount field'], ['Quantities', '10 · 2.5 · 3 box (alternate unit) · 2-5 (compound unit)', 'Item quantity fields'], ['Dates', '1  ·  1-4  ·  1/4/26  ·  1-Apr-2026', 'Any date field'],
  ['Lists', 'Type part of a name to filter, ↑ ↓ to move, Enter to pick, Alt+C to create', 'Any list field'],
  ['Alt+4 / Ctrl+4', 'Insert the currency symbol (₹) at the cursor', 'Any input field']
];
