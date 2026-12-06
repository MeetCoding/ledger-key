/* LedgerKey accounting engine. No DOM access: runs in the app and in Node tests.
   Money is stored as integer paise. Ledger amounts are signed: positive = Debit, negative = Credit. */
(function (root) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // ---------------------------------------------------------------- money
  function evalExpr(str) {
    const s = String(str).replace(/,/g, '').replace(/\s+/g, '').replace(/\u20B9|Rs\.?|INR|[$\u20AC\u00A3]/gi, ''); // a currency symbol typed with the amount (Alt+4) is ignored
    if (!s) return null;
    let i = 0;
    function peek() { return s[i]; }
    function num() {
      const m = /^\d*\.?\d+|^\d+\./.exec(s.slice(i));
      if (!m) throw new Error('bad');
      i += m[0].length;
      return parseFloat(m[0]);
    }
    function factor() {
      const c = peek();
      if (c === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('bad'); i++; return v; }
      if (c === '-') { i++; return -factor(); }
      if (c === '+') { i++; return factor(); }
      return num();
    }
    function term() {
      let v = factor();
      while (peek() === '*' || peek() === '/') {
        const op = s[i++]; const r = factor();
        if (op === '/' && r === 0) throw new Error('div0');
        v = op === '*' ? v * r : v / r;
      }
      return v;
    }
    function expr() {
      let v = term();
      while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    try {
      const v = expr();
      if (i !== s.length || !isFinite(v)) return null;
      return v;
    } catch (e) { return null; }
  }

  /** Parse an amount or arithmetic expression ("1,200", "100*3+50") into paise. Returns null if invalid. */
  function parseAmount(str) {
    const v = evalExpr(str);
    if (v === null) return null;
    return Math.round(v * 100 + (v >= 0 ? 1e-9 : -1e-9));
  }

  /** Indian digit grouping: 1,23,45,678.90 */
  function fmtAmount(paise, opts) {
    opts = opts || {};
    if (paise === null || paise === undefined) return '';
    if (paise === 0 && opts.blankZero) return '';
    const neg = paise < 0;
    const a = Math.abs(Math.round(paise));
    const r = Math.floor(a / 100);
    const p = a % 100;
    let s = String(r);
    let last3 = s.slice(-3);
    let rest = s.slice(0, -3);
    if (rest) { rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ','); last3 = ',' + last3; }
    return (neg ? '-' : '') + rest + last3 + '.' + String(p).padStart(2, '0');
  }

  /** Balance with Dr/Cr suffix, e.g. "1,000.00 Dr" */
  function fmtDrCr(paise) {
    if (!paise) return '0.00';
    return fmtAmount(Math.abs(paise)) + (paise > 0 ? ' Dr' : ' Cr');
  }

  // ---------------------------------------------------------------- dates (ISO yyyy-mm-dd strings)
  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function partsOf(isoDate) { const [y, m, d] = isoDate.split('-').map(Number); return { y, m, d }; }
  function isValidYMD(y, m, d) {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1)) return false;
    return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function todayISO() { const t = new Date(); return iso(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
  function addDays(isoDate, n) {
    const { y, m, d } = partsOf(isoDate);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function addYears(isoDate, n) { const { y, m, d } = partsOf(isoDate); return iso(y + n, m, Math.min(d, new Date(Date.UTC(y + n, m, 0)).getUTCDate())); }
  function fmtDate(isoDate) {
    if (!isoDate) return '';
    const { y, m, d } = partsOf(isoDate);
    return d + '-' + MONTHS[m - 1] + '-' + String(y).slice(-2);
  }
  function fmtDateLong(isoDate) {
    if (!isoDate) return '';
    const { y, m, d } = partsOf(isoDate);
    return d + '-' + MONTHS[m - 1] + '-' + y;
  }
  function weekday(isoDate) { const { y, m, d } = partsOf(isoDate); return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; }

  /** Tally-style date input: "1", "1-4", "1/4/26", "1-Apr-2026", "1.4.2026", "20260401".
      Missing month/year come from ref. With fy ({start}) a missing year is chosen so the date falls in that FY. */
  function parseDate(input, ref, fy) {
    const s = String(input || '').trim();
    if (!s) return null;
    ref = ref || todayISO();
    const r = partsOf(ref);
    let d, m, y;
    if (/^\d{8}$/.test(s)) { y = +s.slice(0, 4); m = +s.slice(4, 6); d = +s.slice(6, 8); }
    else {
      const parts = s.split(/[-/. ]+/).filter(Boolean);
      if (parts.length < 1 || parts.length > 3) return null;
      d = +parts[0];
      if (!/^\d{1,2}$/.test(parts[0])) return null;
      if (parts.length >= 2) {
        const p = parts[1];
        if (/^\d{1,2}$/.test(p)) m = +p;
        else {
          const idx = MONTHS.findIndex(x => x.toLowerCase() === p.slice(0, 3).toLowerCase());
          if (idx < 0) return null;
          m = idx + 1;
        }
      } else m = r.m;
      if (parts.length === 3) {
        if (!/^\d{2}$|^\d{4}$/.test(parts[2])) return null;
        y = +parts[2]; if (y < 100) y += 2000;
      } else if (fy && fy.start) {
        const f = partsOf(fy.start);
        y = (m > f.m || (m === f.m && d >= f.d)) ? f.y : f.y + 1;
      } else y = r.y;
    }
    if (!isValidYMD(y, m, d)) return null;
    return iso(y, m, d);
  }

  /** Start of the financial year containing date, given the company's FY start (e.g. 2026-04-01). */
  function fyStartOf(date, fyStart) {
    const f = partsOf(fyStart); const p = partsOf(date);
    const y = (p.m > f.m || (p.m === f.m && p.d >= f.d)) ? p.y : p.y - 1;
    return iso(y, f.m, f.d);
  }
  function fyEndOf(date, fyStart) { return addDays(addYears(fyStartOf(date, fyStart), 1), -1); }

  // ---------------------------------------------------------------- seed data
  const NATURE = { A: 'Assets', L: 'Liabilities', I: 'Income', E: 'Expenses' };
  const PRIMARY_GROUPS = [
    ['Branch / Divisions', 'L'], ['Capital Account', 'L'], ['Current Assets', 'A'], ['Current Liabilities', 'L'],
    ['Direct Expenses', 'E', true], ['Direct Incomes', 'I', true], ['Fixed Assets', 'A'], ['Indirect Expenses', 'E'],
    ['Indirect Incomes', 'I'], ['Investments', 'A'], ['Loans (Liability)', 'L'], ['Misc. Expenses (ASSET)', 'A'],
    ['Purchase Accounts', 'E', true], ['Sales Accounts', 'I', true], ['Suspense A/c', 'L']
  ];
  const SUB_GROUPS = [
    ['Bank Accounts', 'Current Assets'], ['Bank OD A/c', 'Loans (Liability)'], ['Cash-in-Hand', 'Current Assets'],
    ['Deposits (Asset)', 'Current Assets'], ['Duties & Taxes', 'Current Liabilities'], ['Loans & Advances (Asset)', 'Current Assets'],
    ['Provisions', 'Current Liabilities'], ['Reserves & Surplus', 'Capital Account'], ['Secured Loans', 'Loans (Liability)'],
    ['Stock-in-Hand', 'Current Assets'], ['Sundry Creditors', 'Current Liabilities'], ['Sundry Debtors', 'Current Assets'],
    ['Unsecured Loans', 'Loans (Liability)']
  ];
  // base voucher types: [name, abbreviation, F-key, default single-entry header side]
  const VOUCHER_BASES = [
    { name: 'Contra', abbr: 'Ctr', key: 'F4', header: 'Cr', headerLabel: 'Account', single: true },
    { name: 'Payment', abbr: 'Pymt', key: 'F5', header: 'Cr', headerLabel: 'Account', single: true },
    { name: 'Receipt', abbr: 'Rcpt', key: 'F6', header: 'Dr', headerLabel: 'Account', single: true },
    { name: 'Journal', abbr: 'Jrnl', key: 'F7', header: null, single: false },
    { name: 'Sales', abbr: 'Sale', key: 'F8', header: 'Dr', headerLabel: "Party A/c name", single: true, ref: 'Reference no.', inv: 'out', allocLabel: 'Sales ledger', priceSide: 'sale' },
    { name: 'Purchase', abbr: 'Purc', key: 'F9', header: 'Cr', headerLabel: "Party A/c name", single: true, ref: 'Supplier Invoice No.', inv: 'in', allocLabel: 'Purchase ledger', priceSide: 'purchase' },
    { name: 'Debit Note', abbr: 'D/Note', key: 'Alt+F5', header: 'Dr', headerLabel: "Party A/c name", single: true, ref: 'Original Invoice No.', inv: 'out', allocLabel: 'Purchase ledger', priceSide: 'purchase' },
    { name: 'Credit Note', abbr: 'C/Note', key: 'Alt+F6', header: 'Cr', headerLabel: "Party A/c name", single: true, ref: 'Original Invoice No.', inv: 'in', allocLabel: 'Sales ledger', priceSide: 'sale' },
    // inventory vouchers (no accounting entries)
    { name: 'Stock Journal', abbr: 'Stk Jrnl', key: 'Alt+F7', invOnly: true, inv: 'both', special: 'sj' },
    { name: 'Physical Stock', abbr: 'Phys Stk', key: 'Ctrl+F7', invOnly: true, inv: 'phys', special: 'phys' },
    { name: 'Delivery Note', abbr: 'Dely Nt', key: 'Alt+F8', invOnly: true, inv: 'out', headerLabel: 'Party A/c name', ref: 'Order No.', priceSide: 'sale' },
    { name: 'Receipt Note', abbr: 'Rcpt Nt', key: 'Alt+F9', invOnly: true, inv: 'in', headerLabel: 'Party A/c name', ref: 'Supplier Ref.', priceSide: 'purchase' },
    { name: 'Rejection Out', abbr: 'Rej Out', key: 'Ctrl+F5', invOnly: true, inv: 'out', headerLabel: 'Party A/c name', ref: 'Original Ref.', priceSide: 'purchase' },
    { name: 'Rejection In', abbr: 'Rej In', key: 'Ctrl+F6', invOnly: true, inv: 'in', headerLabel: 'Party A/c name', ref: 'Original Ref.', priceSide: 'sale' },
    { name: 'Material In', abbr: 'Mat In', key: null, invOnly: true, inv: 'in', headerLabel: 'Party A/c name', ref: 'Reference no.', priceSide: 'purchase' },
    { name: 'Material Out', abbr: 'Mat Out', key: null, invOnly: true, inv: 'out', headerLabel: 'Party A/c name', ref: 'Reference no.', priceSide: 'sale' },
    // order vouchers: no stock or accounting effect; tracked against deliveries, receipts and invoices
    { name: 'Sales Order', abbr: 'Sl Ord', key: 'Ctrl+F8', invOnly: true, inv: 'order', order: 'sale', headerLabel: 'Party A/c name', ref: 'Order No.', priceSide: 'sale' },
    { name: 'Purchase Order', abbr: 'Pur Ord', key: 'Ctrl+F9', invOnly: true, inv: 'order', order: 'purchase', headerLabel: 'Party A/c name', ref: 'Order No.', priceSide: 'purchase' }
  ];
  const BASE_BY_NAME = Object.fromEntries(VOUCHER_BASES.map(b => [b.name, b]));

  function newCompanyData(info) {
    const fyStart = info.fyStart || iso(new Date().getFullYear(), 4, 1);
    const data = {
      format: 'ledgerkey-company', version: 3, seq: 0,
      company: {
        name: info.name, mailingName: info.mailingName || info.name, address: info.address || '', state: info.state || '',
        country: info.country || 'India', pincode: info.pincode || '', phone: info.phone || '', mobile: info.mobile || '',
        email: info.email || '', website: info.website || '', fyStart, booksFrom: info.booksFrom || fyStart,
        currencySymbol: info.currencySymbol || '₹', currencyName: info.currencyName || 'INR', createdAt: new Date().toISOString()
      },
      features: Object.assign({ warnNegativeCash: true, showCurBal: true }, INV_FEATURES, { maintainInventory: true }),
      groups: [], ledgers: [], voucherTypes: [], vouchers: [], editLog: [],
      units: [], stockGroups: [], stockCategories: [], godowns: [], items: [], priceLevels: [], priceLists: [], gstClasses: []
    };
    const nid = () => 'g' + (++data.seq);
    const byName = {};
    for (const [name, n, gp] of PRIMARY_GROUPS) {
      const g = { id: nid(), name, alias: '', parentId: null, nature: n, affectsGP: !!gp, predefined: true };
      data.groups.push(g); byName[name] = g;
    }
    for (const [name, parent] of SUB_GROUPS) {
      const g = { id: nid(), name, alias: '', parentId: byName[parent].id, nature: null, affectsGP: false, predefined: true };
      data.groups.push(g); byName[name] = g;
    }
    data.ledgers.push({ id: 'l' + (++data.seq), name: 'Cash', alias: '', groupId: byName['Cash-in-Hand'].id, opening: 0, predefined: true });
    data.ledgers.push({ id: 'l' + (++data.seq), name: 'Profit & Loss A/c', alias: '', groupId: null, opening: 0, predefined: true, isPnL: true });
    for (const b of VOUCHER_BASES) {
      data.voucherTypes.push({ id: 't' + (++data.seq), name: b.name, base: b.name, abbr: b.abbr, predefined: true, active: true });
    }
    data.godowns.push({ id: 'w' + (++data.seq), name: 'Main Location', alias: '', parentId: null, predefined: true });
    return data;
  }
  const INV_FEATURES = { maintainInventory: false, integrateInventory: true, multiGodowns: false, batches: false, bom: false, discountColumn: false,
    priceLevels: false, trackingNumbers: false, warnNegativeStock: true, orderProcessing: false, gst: false, printAfterSave: false };

  /** Upgrade company files written by older versions. */
  function migrate(data) {
    if (!data.version || data.version < 2) {
      data.features = Object.assign({}, INV_FEATURES, data.features || {});
      for (const k of ['units', 'stockGroups', 'stockCategories', 'godowns', 'items', 'priceLevels', 'priceLists']) data[k] = data[k] || [];
      for (const b of VOUCHER_BASES) {
        if (!data.voucherTypes.some(t => t.base === b.name && t.predefined)) data.voucherTypes.push({ id: 't' + (++data.seq), name: b.name, base: b.name, abbr: b.abbr, predefined: true, active: true });
      }
      if (!data.godowns.some(g => g.predefined)) data.godowns.push({ id: 'w' + (++data.seq), name: 'Main Location', alias: '', parentId: null, predefined: true });
      data.version = 2;
    }
    if (data.version < 3) {
      data.features = Object.assign({}, INV_FEATURES, data.features || {});
      data.gstClasses = data.gstClasses || [];
      for (const b of VOUCHER_BASES) {
        if (!data.voucherTypes.some(t => t.base === b.name && t.predefined)) data.voucherTypes.push({ id: 't' + (++data.seq), name: b.name, base: b.name, abbr: b.abbr, predefined: true, active: true });
      }
      data.version = 3;
    }
    return data;
  }

  // ---------------------------------------------------------------- engine
  class LedgerError extends Error {}
  const INSTRUMENT_KINDS = ['Cheque', 'DD', 'NEFT', 'RTGS', 'IMPS', 'UPI', 'Card', 'Others'];
  /** Cheque / transfer details on a bank voucher: { kind, no, date, bank, favouring } */
  function cleanInstrument(x) {
    if (!x || !(x.no || x.kind)) return null;
    const kind = INSTRUMENT_KINDS.includes(x.kind) ? x.kind : 'Cheque';
    const no = String(x.no || '').trim().slice(0, 30);
    if (kind === 'Cheque' && no && !/^\d{6}$/.test(no)) throw new LedgerError('Cheque number must have 6 digits');
    if (x.date && !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) throw new LedgerError('Invalid instrument date');
    return { kind, no, date: x.date || '', bank: String(x.bank || '').trim().slice(0, 60), favouring: String(x.favouring || '').trim().slice(0, 100) };
  }
  /** TDS/TCS challan on a payment to the government: { bsr, serial, date, minorHead } */
  function cleanChallan(x) {
    if (!x) return null;
    const bsr = String(x.bsr || '').trim(), serial = String(x.serial || '').trim();
    if (!/^\d{7}$/.test(bsr)) throw new LedgerError('BSR code must have 7 digits');
    if (!/^\d{1,5}$/.test(serial)) throw new LedgerError('Challan serial number must have up to 5 digits');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new LedgerError('Enter the challan date');
    return { bsr, serial: serial.padStart(5, '0'), date: x.date, minorHead: x.minorHead === '400' ? '400' : '200', kind: x.kind === 'TCS' ? 'TCS' : 'TDS',
      section: String(x.section || '').trim().slice(0, 12), interest: Math.max(0, Math.round(x.interest || 0)), fee: Math.max(0, Math.round(x.fee || 0)) };
  }

  function norm(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }

  class Books {
    constructor(data) {
      this.d = migrate(data);
      this.d.editLog = this.d.editLog || [];
      this.d.features = this.d.features || {};
      this.reindex();
    }
    get company() { return this.d.company; }

    reindex() {
      const d = this.d;
      this.gById = new Map(d.groups.map(g => [g.id, g]));
      this.lById = new Map(d.ledgers.map(l => [l.id, l]));
      this.tById = new Map(d.voucherTypes.map(t => [t.id, t]));
      this.vById = new Map(d.vouchers.map(v => [v.id, v]));
      this.names = new Map(); // normalised name/alias -> {kind,id}
      for (const g of d.groups) { this.names.set(norm(g.name), { kind: 'group', id: g.id }); if (g.alias) this.names.set(norm(g.alias), { kind: 'group', id: g.id }); }
      for (const l of d.ledgers) { this.names.set(norm(l.name), { kind: 'ledger', id: l.id }); if (l.alias) this.names.set(norm(l.alias), { kind: 'ledger', id: l.id }); }
      this.children = new Map();
      for (const g of d.groups) {
        const k = g.parentId || 'primary';
        if (!this.children.has(k)) this.children.set(k, []);
        this.children.get(k).push(g);
      }
      this._primary = new Map();
      for (const g of d.groups) {
        let p = g, guard = 0;
        while (p.parentId && guard++ < 100) p = this.gById.get(p.parentId);
        this._primary.set(g.id, p);
      }
      if (this.reindexInv) this.reindexInv();
    }

    nextId(prefix) { return prefix + (++this.d.seq); }
    /** Current time. Server mode sets `clock` so every machine replays a change with the same timestamps. */
    nowISO() { return this.clock ? this.clock() : new Date().toISOString(); }
    log(action, kind, id, summary) {
      const s = this.session || {};
      const e = { at: this.nowISO(), user: s.user || 'Owner', machine: s.machine || '', action, kind, id, summary };
      this.d.editLog.push(e);
      if (this.onLog) this.onLog(e);
      return e;
    }

    // ----- lookups
    group(id) { return this.gById.get(id); }
    ledger(id) { return this.lById.get(id); }
    vtype(id) { return this.tById.get(id); }
    voucher(id) { return this.vById.get(id); }
    groupByName(name) { const r = this.names.get(norm(name)); return r && r.kind === 'group' ? this.group(r.id) : null; }
    ledgerByName(name) { const r = this.names.get(norm(name)); return r && r.kind === 'ledger' ? this.ledger(r.id) : null; }
    vtypeByName(name) { return this.d.voucherTypes.find(t => norm(t.name) === norm(name)) || null; }
    vtypesOfBase(base) { return this.d.voucherTypes.filter(t => t.base === base); }
    primaryOf(gid) { return this._primary.get(gid); }
    natureOfGroup(gid) { const p = this.primaryOf(gid); return p ? p.nature : null; }
    natureOfLedger(l) { if (typeof l === 'string') l = this.ledger(l); if (!l || l.isPnL) return 'L'; return this.natureOfGroup(l.groupId); }
    isRevenueLedger(l) { const n = this.natureOfLedger(l); return n === 'I' || n === 'E'; }
    groupChildren(gid) { return (this.children.get(gid || 'primary') || []).slice().sort((a, b) => a.name.localeCompare(b.name)); }
    ledgerChildren(gid) { return this.d.ledgers.filter(l => (l.groupId || null) === (gid || null)).sort((a, b) => a.name.localeCompare(b.name)); }
    groupsUnder(gid) {
      const out = new Set([gid]); const stack = [gid];
      while (stack.length) { const g = stack.pop(); for (const c of (this.children.get(g) || [])) if (!out.has(c.id)) { out.add(c.id); stack.push(c.id); } }
      return out;
    }
    isUnder(gid, ancestorName) {
      const a = this.groupByName(ancestorName); if (!a || !gid) return false;
      let g = this.group(gid), guard = 0;
      while (g && guard++ < 100) { if (g.id === a.id) return true; g = g.parentId ? this.group(g.parentId) : null; }
      return false;
    }
    isCashBank(lid) {
      const l = this.ledger(lid); if (!l || !l.groupId) return false;
      return this.isUnder(l.groupId, 'Cash-in-Hand') || this.isUnder(l.groupId, 'Bank Accounts') || this.isUnder(l.groupId, 'Bank OD A/c');
    }
    isCash(lid) { const l = this.ledger(lid); return !!(l && l.groupId && this.isUnder(l.groupId, 'Cash-in-Hand')); }
    groupPath(gid) { const out = []; let g = this.group(gid), guard = 0; while (g && guard++ < 100) { out.unshift(g.name); g = g.parentId ? this.group(g.parentId) : null; } return out; }

    // ----- masters
    assertNameFree(name, selfId) {
      const n = norm(name);
      if (!n) throw new LedgerError('Name cannot be empty');
      const hit = this.names.get(n);
      if (hit && hit.id !== selfId) throw new LedgerError('Duplicate entry: "' + name.trim() + '" already exists');
    }
    createGroup(f) {
      this.assertNameFree(f.name); if (f.alias) this.assertNameFree(f.alias);
      const parentId = f.parentId || null;
      if (parentId && !this.group(parentId)) throw new LedgerError('Parent group not found');
      if (!parentId && !NATURE[f.nature]) throw new LedgerError('Select the nature of group');
      const g = { id: this.nextId('g'), name: f.name.trim(), alias: (f.alias || '').trim(), parentId, nature: parentId ? null : f.nature,
        affectsGP: !parentId && (f.nature === 'I' || f.nature === 'E') ? !!f.affectsGP : false, predefined: false };
      this.d.groups.push(g); this.reindex(); this.log('Created', 'Group', g.id, g.name);
      return g;
    }
    alterGroup(id, f) {
      const g = this.group(id); if (!g) throw new LedgerError('Group not found');
      if (f.name !== undefined) this.assertNameFree(f.name, id);
      if (f.alias) this.assertNameFree(f.alias, id);
      if (f.parentId !== undefined && f.parentId !== g.parentId) {
        if (g.predefined) throw new LedgerError('The parent of a predefined group cannot be changed');
        if (f.parentId && this.groupsUnder(id).has(f.parentId)) throw new LedgerError('A group cannot be placed under itself');
        g.parentId = f.parentId || null;
      }
      if (f.name !== undefined) g.name = f.name.trim();
      if (f.alias !== undefined) g.alias = (f.alias || '').trim();
      if (!g.parentId) {
        if (f.nature && !g.predefined) g.nature = f.nature;
        if (!g.nature) g.nature = 'A';
        if (f.affectsGP !== undefined && !g.predefined) g.affectsGP = (g.nature === 'I' || g.nature === 'E') && !!f.affectsGP;
      } else { g.nature = null; g.affectsGP = false; }
      this.reindex(); this.log('Altered', 'Group', g.id, g.name);
      return g;
    }
    deleteGroup(id) {
      const g = this.group(id); if (!g) throw new LedgerError('Group not found');
      if (g.predefined) throw new LedgerError('Predefined groups cannot be deleted');
      if ((this.children.get(id) || []).length || this.d.ledgers.some(l => l.groupId === id)) throw new LedgerError('Group has sub-groups or ledgers and cannot be deleted');
      this.d.groups = this.d.groups.filter(x => x.id !== id); this.reindex(); this.log('Deleted', 'Group', id, g.name);
    }
    cleanLedgerFields(f) {
      const out = {};
      for (const k of ['mailingName', 'address', 'state', 'country', 'pincode', 'pan', 'gstin', 'regType', 'bankName', 'ifsc', 'accountNo', 'priceLevel', 'email', 'msmeType', 'udyam', 'msmeActivity', 'msmeCreditDays', 'phone', 'mobile', 'whatsapp', 'upi', 'deducteeType', 'beneficiaryName', 'chequeLayout', 'creditDays']) if (f[k] !== undefined) out[k] = String(f[k] || '').trim();
      return out;
    }
    createLedger(f) {
      this.assertNameFree(f.name); if (f.alias) this.assertNameFree(f.alias);
      if (!f.groupId || !this.group(f.groupId)) throw new LedgerError('Select a group for the ledger');
      const l = Object.assign({ id: this.nextId('l'), name: f.name.trim(), alias: (f.alias || '').trim(), groupId: f.groupId, opening: 0, predefined: false }, this.cleanLedgerFields(f));
      const nat = this.natureOfGroup(f.groupId);
      l.opening = (nat === 'I' || nat === 'E') ? 0 : Math.round(f.opening || 0);
      if (f.gst) { const g = this.cleanLedgerGst ? this.cleanLedgerGst(f.gst) : Object.assign({}, f.gst); if (g) l.gst = g; }
      this.d.ledgers.push(l); this.reindex(); this.log('Created', 'Ledger', l.id, l.name);
      return l;
    }
    alterLedger(id, f) {
      const l = this.ledger(id); if (!l) throw new LedgerError('Ledger not found');
      if (f.name !== undefined) this.assertNameFree(f.name, id);
      if (f.alias) this.assertNameFree(f.alias, id);
      if (f.groupId !== undefined && !l.isPnL) { if (!this.group(f.groupId)) throw new LedgerError('Select a group for the ledger'); l.groupId = f.groupId; }
      if (f.name !== undefined) l.name = f.name.trim();
      if (f.alias !== undefined) l.alias = (f.alias || '').trim();
      Object.assign(l, this.cleanLedgerFields(f));
      if (f.gst !== undefined) l.gst = f.gst ? (this.cleanLedgerGst ? this.cleanLedgerGst(f.gst) : Object.assign({}, f.gst)) : null;
      if (f.opening !== undefined) l.opening = Math.round(f.opening || 0);
      if (!l.isPnL && this.isRevenueLedger(l)) l.opening = 0;
      this.reindex(); this.log('Altered', 'Ledger', l.id, l.name);
      return l;
    }
    ledgerInUse(id) { return this.d.vouchers.some(v => v.entries.some(e => e.ledgerId === id)); }
    deleteLedger(id) {
      const l = this.ledger(id); if (!l) throw new LedgerError('Ledger not found');
      if (l.predefined) throw new LedgerError('Predefined ledgers cannot be deleted');
      if (this.ledgerInUse(id)) throw new LedgerError('Ledger has vouchers and cannot be deleted');
      this.d.ledgers = this.d.ledgers.filter(x => x.id !== id); this.reindex(); this.log('Deleted', 'Ledger', id, l.name);
    }
    createVoucherType(f) {
      if (!f.name || !f.name.trim()) throw new LedgerError('Name cannot be empty');
      if (this.vtypeByName(f.name)) throw new LedgerError('Duplicate entry: "' + f.name.trim() + '" already exists');
      if (!BASE_BY_NAME[f.base]) throw new LedgerError('Select the type of voucher');
      const t = { id: this.nextId('t'), name: f.name.trim(), base: f.base, abbr: (f.abbr || f.name.slice(0, 4)).trim(), predefined: false, active: true };
      this.d.voucherTypes.push(t); this.reindex(); this.log('Created', 'Voucher Type', t.id, t.name);
      return t;
    }
    alterVoucherType(id, f) {
      const t = this.vtype(id); if (!t) throw new LedgerError('Voucher type not found');
      if (f.name !== undefined) { if (!String(f.name || '').trim()) throw new LedgerError('Name cannot be empty'); const o = this.vtypeByName(f.name); if (o && o.id !== id) throw new LedgerError('Duplicate entry: "' + f.name.trim() + '" already exists'); t.name = f.name.trim(); }
      if (f.abbr !== undefined) t.abbr = f.abbr.trim();
      if (f.base !== undefined && !t.predefined) { if (!BASE_BY_NAME[f.base]) throw new LedgerError('Select the type of voucher'); t.base = f.base; }
      this.reindex(); this.log('Altered', 'Voucher Type', t.id, t.name);
      return t;
    }
    deleteVoucherType(id) {
      const t = this.vtype(id); if (!t) throw new LedgerError('Voucher type not found');
      if (t.predefined) throw new LedgerError('Predefined voucher types cannot be deleted');
      if (this.d.vouchers.some(v => v.typeId === id)) throw new LedgerError('Voucher type is in use and cannot be deleted');
      this.d.voucherTypes = this.d.voucherTypes.filter(x => x.id !== id); this.reindex(); this.log('Deleted', 'Voucher Type', id, t.name);
    }

    // ----- vouchers
    validateVoucher(v) {
      const t = this.vtype(v.typeId);
      if (!t) throw new LedgerError('Voucher type not found');
      if (!v.date || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new LedgerError('Invalid date');
      if (v.date < this.company.booksFrom) throw new LedgerError('Date is before the books beginning date (' + fmtDateLong(this.company.booksFrom) + ')');
      const base = BASE_BY_NAME[t.base];
      if (v.items && v.items.length && this.validateItems) this.validateItems(v, base);
      if (base && base.invOnly) {
        if (!v.items || !v.items.length) throw new LedgerError('Enter at least one stock item');
        return [];
      }
      const entries = (v.entries || []).filter(e => e.amount !== 0);
      if (entries.length < 2) throw new LedgerError('A voucher needs at least one debit and one credit entry');
      for (const e of entries) {
        if (!this.ledger(e.ledgerId)) throw new LedgerError('Ledger not found');
        if (!Number.isInteger(e.amount)) throw new LedgerError('Invalid amount');
      }
      const dr = entries.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
      const cr = entries.filter(e => e.amount < 0).reduce((s, e) => s - e.amount, 0);
      if (!dr || !cr) throw new LedgerError('A voucher needs at least one debit and one credit entry');
      if (dr !== cr) throw new LedgerError('Debit (' + fmtAmount(dr) + ') and credit (' + fmtAmount(cr) + ') totals do not match');
      return entries;
    }
    saveVoucher(v) {
      const entries = this.validateVoucher(v);
      const now = this.nowISO();
      let rec;
      if (v.id && this.voucher(v.id)) {
        rec = this.voucher(v.id);
        const typeChanged = rec.typeId !== v.typeId;
        Object.assign(rec, { typeId: v.typeId, date: v.date, ref: v.ref || '', narration: v.narration || '', entries: entries.map(e => ({ ledgerId: e.ledgerId, amount: e.amount })),
          mode: v.mode || 'double', optional: !!v.optional, updatedAt: now }, this.extraFields(v));
        this.renumber(rec.typeId); if (typeChanged) this.d.voucherTypes.forEach(t => this.renumber(t.id));
        this.log('Altered', 'Voucher', rec.id, this.voucherLabel(rec));
      } else {
        rec = { id: this.nextId('v'), typeId: v.typeId, number: 0, date: v.date, ref: v.ref || '', narration: v.narration || '',
          entries: entries.map(e => ({ ledgerId: e.ledgerId, amount: e.amount })), mode: v.mode || 'double', optional: !!v.optional,
          cancelled: false, seq: this.d.seq, createdAt: now, updatedAt: now };
        Object.assign(rec, this.extraFields(v));
        this.d.vouchers.push(rec); this.vById.set(rec.id, rec);
        this.renumber(rec.typeId);
        this.log('Created', 'Voucher', rec.id, this.voucherLabel(rec));
      }
      return rec;
    }
    extraFields(v) {
      const items = (v.items || []).map(x => ({ itemId: x.itemId, godownId: x.godownId, batch: x.batch || '', qty: x.qty, rate: x.rate || 0, discBp: x.discBp || 0,
        amount: x.amount || 0, dir: x.dir, mfg: x.mfg || '', expiry: x.expiry || '' }));
      const out = { items, partyId: v.partyId || null, allocLedgerId: v.allocLedgerId || null, trackRef: v.trackRef || '', priceLevel: v.priceLevel || '',
        orderIds: (v.orderIds || []).slice(), dueDate: v.dueDate || '', pos: v.pos || '', shipToId: v.shipToId || null, rcm: !!v.rcm,
        instrument: cleanInstrument(v.instrument), challan: cleanChallan(v.challan),
        postDated: !!v.postDated,
        posPay: v.posPay && Array.isArray(v.posPay.payments) ? { payments: v.posPay.payments.map(p => ({ ledgerId: p.ledgerId, amount: Math.round(p.amount) || 0 })), tendered: Math.max(0, Math.round(v.posPay.tendered || 0)) } : null };
      out.gst = this.gstSnapshot ? this.gstSnapshot(Object.assign({}, v, out)) : null;
      if (this.tdsSnapshot) out.tds = this.tdsSnapshot(Object.assign({}, v, out));
      return out;
    }
    /** Automatic numbering: vouchers of a type are numbered 1..n in date order (cancelled vouchers keep their place). */
    renumber(typeId) {
      const list = this.d.vouchers.filter(v => v.typeId === typeId).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq);
      list.forEach((v, i) => { v.number = i + 1; });
    }
    deleteVoucher(id) {
      const v = this.voucher(id); if (!v) throw new LedgerError('Voucher not found');
      this.d.vouchers = this.d.vouchers.filter(x => x.id !== id); this.vById.delete(id);
      this.renumber(v.typeId);
      this.log('Deleted', 'Voucher', id, this.voucherLabel(v));
    }
    cancelVoucher(id) {
      const v = this.voucher(id); if (!v) throw new LedgerError('Voucher not found');
      v.cancelled = true; v.updatedAt = this.nowISO();
      this.log('Cancelled', 'Voucher', id, this.voucherLabel(v));
    }
    voucherLabel(v) { const t = this.vtype(v.typeId); return (t ? t.name : '?') + ' No. ' + (v.number || '') + ' dated ' + fmtDate(v.date); }
    voucherTotal(v) {
      const t = v.entries.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
      return t || (v.items || []).filter(x => x.dir !== 'in' || !(v.items || []).some(y => y.dir === 'out')).reduce((s, x) => s + (x.amount || 0), 0);
    }
    counts(v) { return !v.cancelled && !v.optional; }
    lastEntryDate() { let m = null; for (const v of this.d.vouchers) if (!m || v.date > m) m = v.date; return m; }
    nextNumber(typeId, date) {
      // number a new voucher would get if saved on `date`
      return this.d.vouchers.filter(v => v.typeId === typeId && v.date <= date).length + 1;
    }

    // ----- balances
    fyStart(date) { return fyStartOf(date, this.company.fyStart); }
    fyEnd(date) { return fyEndOf(date, this.company.fyStart); }
    defaultPeriod() {
      const last = this.lastEntryDate() || this.company.booksFrom;
      const from = this.fyStart(last) < this.company.booksFrom ? this.company.booksFrom : this.fyStart(last);
      return { from, to: this.fyEnd(last) };
    }

    /** Opening (as at `from`), debit/credit movement within [from,to] and closing for every ledger. */
    balances(from, to) {
      const fy = this.fyStart(from);
      const map = new Map();
      for (const l of this.d.ledgers) {
        const rev = this.isRevenueLedger(l);
        map.set(l.id, { ledger: l, rev, opening: rev ? 0 : (l.opening || 0), dr: 0, cr: 0, closing: 0 });
      }
      const pnl = this.d.ledgers.find(l => l.isPnL);
      for (const v of this.d.vouchers) {
        if (!this.counts(v) || v.date > to) continue;
        for (const e of v.entries) {
          const b = map.get(e.ledgerId); if (!b) continue;
          if (v.date >= from) { if (e.amount > 0) b.dr += e.amount; else b.cr -= e.amount; }
          else if (b.rev) {
            if (v.date >= fy) b.opening += e.amount;           // same financial year: carried within the ledger
            else if (pnl) map.get(pnl.id).opening += e.amount;  // earlier years: profit moved to Profit & Loss A/c
          } else b.opening += e.amount;
        }
      }
      for (const b of map.values()) b.closing = b.opening + b.dr - b.cr;
      return map;
    }
    openingDifference() {
      const led = this.d.ledgers.reduce((s, l) => s + (this.isRevenueLedger(l) ? 0 : (l.opening || 0)), 0);
      return led + (this.stockIntegrated() ? this.stockAt(addDays(this.company.booksFrom, -1)) : 0);
    }
    /** True when inventory values replace stock ledgers in the financial statements. */
    stockIntegrated() { const f = this.d.features; return !!(f.maintainInventory && f.integrateInventory && this.stockAt && this.d.items && this.d.items.length); }

    groupTotals(bal, stockAmount) {
      // aggregate closing/opening/dr/cr per group (including descendants)
      const tot = new Map(this.d.groups.map(g => [g.id, { opening: 0, dr: 0, cr: 0, closing: 0 }]));
      for (const b of bal.values()) {
        let gid = b.ledger.groupId, guard = 0;
        while (gid && guard++ < 100) {
          const t = tot.get(gid); t.opening += b.opening; t.dr += b.dr; t.cr += b.cr; t.closing += b.closing;
          gid = this.group(gid).parentId;
        }
      }
      if (stockAmount) {
        let g = this.groupByName('Stock-in-Hand'), guard = 0;
        while (g && guard++ < 100) { tot.get(g.id).closing += stockAmount; g = g.parentId ? this.group(g.parentId) : null; }
      }
      return tot;
    }

    /** Profit & Loss for the period: income and expenses moved within [from, to], plus opening/closing stock when inventory is integrated. */
    profitLoss(from, to) {
      const bal = this.balances(from, to); const tot = this.groupTotals(bal);
      const prim = this.groupChildren(null);
      const trading = { dr: [], cr: [] }, pl = { dr: [], cr: [] };
      const stock = this.stockIntegrated() ? { opening: this.stockAt(addDays(from, -1)), closing: this.stockAt(to) } : null;
      for (const g of prim) {
        if (g.nature !== 'I' && g.nature !== 'E') continue;
        const t = tot.get(g.id); const amt = t.dr - t.cr; // movement within the period, +Dr
        const side = g.nature === 'E' ? 'dr' : 'cr';
        const value = side === 'dr' ? amt : -amt;
        const row = { groupId: g.id, name: g.name, amount: value };
        if (!amt && !this.groupHasLedgers(g.id)) continue;
        (g.affectsGP ? trading : pl)[side].push(row);
      }
      if (stock) { trading.dr.unshift({ stock: 'opening', name: 'Opening Stock', amount: stock.opening }); trading.cr.push({ stock: 'closing', name: 'Closing Stock', amount: stock.closing }); }
      const sum = a => a.reduce((s, r) => s + r.amount, 0);
      const grossProfit = sum(trading.cr) - sum(trading.dr);
      const netProfit = grossProfit + sum(pl.cr) - sum(pl.dr);
      return { from, to, trading, pl, grossProfit, netProfit, bal, tot, stock };
    }
    groupHasLedgers(gid) { const set = this.groupsUnder(gid); return this.d.ledgers.some(l => set.has(l.groupId)); }

    balanceSheet(from, to) {
      const P = this.profitLoss(from, to);
      const bal = P.bal; const tot = P.stock ? this.groupTotals(bal, P.stock.closing) : P.tot;
      const liabilities = [], assets = [];
      for (const g of this.groupChildren(null)) {
        if (g.nature !== 'A' && g.nature !== 'L') continue;
        const amt = tot.get(g.id).closing;
        if (!amt && !this.groupHasLedgers(g.id)) continue;
        if (g.nature === 'L') liabilities.push({ groupId: g.id, name: g.name, amount: -amt });
        else assets.push({ groupId: g.id, name: g.name, amount: amt });
      }
      const pnlLedger = this.d.ledgers.find(l => l.isPnL);
      // opening = earlier years (in the P&L ledger) + profit earned in this financial year before `from`
      let revOpening = 0; for (const b of bal.values()) if (b.rev) revOpening += b.opening;
      let pnlOpening = (pnlLedger ? -bal.get(pnlLedger.id).closing : 0) - revOpening;
      if (P.stock) pnlOpening += P.stock.opening - this.stockAt(addDays(this.company.booksFrom, -1));
      const diff = this.openingDifference();
      const pnl = { opening: pnlOpening, current: P.netProfit, total: pnlOpening + P.netProfit, ledgerId: pnlLedger && pnlLedger.id };
      const sum = a => a.reduce((s, r) => s + r.amount, 0);
      let liabTotal = sum(liabilities) + pnl.total, assetTotal = sum(assets);
      let diffSide = null;
      if (diff > 0) { liabTotal += diff; diffSide = 'L'; } else if (diff < 0) { assetTotal += -diff; diffSide = 'A'; }
      return { from, to, liabilities, assets, pnl, diff, diffSide, liabTotal, assetTotal, P, tot };
    }

    trialBalance(from, to) {
      const bal = this.balances(from, to);
      // with integrated inventory the TB carries the opening stock of the financial year; earlier years' stock profit sits in P&L A/c
      const integ = this.stockIntegrated();
      const fyOpenStock = integ ? this.stockAt(addDays(this.fyStart(from), -1)) : 0;
      const tot = this.groupTotals(bal, fyOpenStock);
      const pnlAdj = integ ? -(fyOpenStock - this.stockAt(addDays(this.company.booksFrom, -1))) : 0;
      const rows = [];
      for (const g of this.groupChildren(null)) {
        const t = tot.get(g.id);
        if (!t.closing && !t.dr && !t.cr && !this.groupHasLedgers(g.id)) continue;
        rows.push({ kind: 'group', id: g.id, name: g.name, closing: t.closing });
      }
      const pnlLedger = this.d.ledgers.find(l => l.isPnL);
      if (pnlLedger) { const b = bal.get(pnlLedger.id); if (b.closing || b.dr || b.cr || pnlAdj) rows.push({ kind: 'ledger', id: pnlLedger.id, name: pnlLedger.name, closing: b.closing + pnlAdj }); }
      const diff = this.openingDifference();
      let dr = 0, cr = 0;
      for (const r of rows) { if (r.closing > 0) dr += r.closing; else cr -= r.closing; }
      if (diff > 0) cr += diff; else if (diff < 0) dr -= diff;
      return { from, to, rows, diff, totalDr: dr, totalCr: cr, bal, tot, openingStock: fyOpenStock };
    }

    groupSummary(gid, from, to) {
      const bal = this.balances(from, to); const tot = this.groupTotals(bal);
      const rows = [];
      for (const g of this.groupChildren(gid)) { const t = tot.get(g.id); rows.push({ kind: 'group', id: g.id, name: g.name, opening: t.opening, dr: t.dr, cr: t.cr, closing: t.closing }); }
      for (const l of this.ledgerChildren(gid)) { const b = bal.get(l.id); rows.push({ kind: 'ledger', id: l.id, name: l.name, opening: b.opening, dr: b.dr, cr: b.cr, closing: b.closing }); }
      const t = gid ? tot.get(gid) : null;
      const total = t || rows.reduce((a, r) => ({ opening: a.opening + r.opening, dr: a.dr + r.dr, cr: a.cr + r.cr, closing: a.closing + r.closing }), { opening: 0, dr: 0, cr: 0, closing: 0 });
      return { gid, from, to, rows, total, bal, tot };
    }

    /** Particulars shown for a ledger line: the first ledger on the other side of the voucher. */
    counterLedger(v, ledgerId) {
      const mine = v.entries.find(e => e.ledgerId === ledgerId);
      const sign = mine ? Math.sign(mine.amount) : 1;
      const other = v.entries.find(e => e.ledgerId !== ledgerId && Math.sign(e.amount) === -sign) || v.entries.find(e => e.ledgerId !== ledgerId);
      return other ? this.ledger(other.ledgerId) : null;
    }

    ledgerVouchers(lid, from, to) {
      const bal = this.balances(from, to).get(lid);
      const rows = [];
      for (const v of this.sortedVouchers()) {
        if (v.date < from || v.date > to || v.cancelled) continue;
        const amt = v.entries.filter(e => e.ledgerId === lid).reduce((s, e) => s + e.amount, 0);
        if (!v.entries.some(e => e.ledgerId === lid)) continue;
        const cl = this.counterLedger(v, lid);
        rows.push({ voucherId: v.id, date: v.date, particulars: cl ? cl.name : '', type: this.vtype(v.typeId).name, number: v.number, amount: amt, optional: v.optional, narration: v.narration });
      }
      let run = bal.opening;
      for (const r of rows) { if (!r.optional) run += r.amount; r.running = run; }
      return { lid, from, to, opening: bal.opening, dr: bal.dr, cr: bal.cr, closing: bal.closing, rows };
    }

    sortedVouchers() {
      return this.d.vouchers.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq);
    }

    /** Day Book line: the ledger shown and its signed amount, as Tally shows it. */
    dayBookLine(v) {
      const t = this.vtype(v.typeId);
      const base = t ? t.base : '';
      let e = v.entries[0];
      if (v.mode === 'single' && (base === 'Payment' || base === 'Receipt' || base === 'Contra') && v.entries[1]) e = v.entries[1];
      const l = e && this.ledger(e.ledgerId);
      return { ledger: l ? l.name : '', amount: e ? e.amount : 0 };
    }

    dayBook(from, to, filter) {
      filter = filter || {};
      const rows = [];
      for (const v of this.sortedVouchers()) {
        if (v.date < from || v.date > to) continue;
        const t = this.vtype(v.typeId);
        if (filter.base && t.base !== filter.base) continue;
        if (filter.typeId && v.typeId !== filter.typeId) continue;
        if (filter.optionalOnly && !v.optional) continue;
        const line = this.dayBookLine(v);
        const row = { voucherId: v.id, date: v.date, particulars: line.ledger, type: t.name, number: v.number, amount: v.cancelled ? 0 : line.amount,
          cancelled: v.cancelled, optional: v.optional, narration: v.narration, total: this.voucherTotal(v) };
        if (!v.entries.length && v.items && v.items.length && this.inventoryLine) Object.assign(row, this.inventoryLine(v));
        rows.push(row);
      }
      return rows;
    }

    /** Monthly summary of vouchers of a base type (Sales Register, Purchase Register, ...). */
    register(base, from, to) {
      const months = [];
      let cur = from.slice(0, 7);
      const end = to.slice(0, 7);
      let guard = 0;
      while (cur <= end && guard++ < 240) {
        months.push({ key: cur, count: 0, dr: 0, cr: 0, value: 0 });
        let [y, m] = cur.split('-').map(Number); m++; if (m > 12) { m = 1; y++; }
        cur = y + '-' + pad(m);
      }
      const idx = new Map(months.map(m => [m.key, m]));
      for (const v of this.d.vouchers) {
        if (v.date < from || v.date > to || !this.counts(v)) continue;
        if (this.vtype(v.typeId).base !== base) continue;
        const m = idx.get(v.date.slice(0, 7)); if (!m) continue;
        m.count++; m.value += this.voucherTotal(v);
        const line = this.dayBookLine(v);
        if (line.amount > 0) m.dr += line.amount; else m.cr -= line.amount;
      }
      for (const m of months) {
        const [y, mm] = m.key.split('-').map(Number);
        m.label = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][mm - 1];
        m.from = iso(y, mm, 1) < from ? from : iso(y, mm, 1);
        const last = iso(y, mm, new Date(Date.UTC(y, mm, 0)).getUTCDate());
        m.to = last > to ? to : last;
      }
      return months;
    }

    ratios(from, to) {
      const B = this.balanceSheet(from, to);
      const tot = B.tot;
      const g = name => { const x = this.groupByName(name); return x ? tot.get(x.id).closing : 0; };
      const ca = g('Current Assets'), cl = -g('Current Liabilities');
      const stock = g('Stock-in-Hand');
      const loans = -g('Loans (Liability)');
      const capital = -g('Capital Account');
      const mv = name => { const x = this.groupByName(name); if (!x) return 0; const t = B.P.tot.get(x.id); return t.dr - t.cr; };
      const sales = -mv('Sales Accounts'), purchases = mv('Purchase Accounts');
      const np = B.P.netProfit, gp = B.P.grossProfit;
      const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1);
      const ratio = (a, b) => b ? a / b : null;
      return {
        principal: [
          ['Working Capital', ca - cl, '(Current Assets - Current Liabilities)'],
          ['Cash-in-Hand', g('Cash-in-Hand')], ['Bank Accounts', g('Bank Accounts')], ['Bank OD A/c', -g('Bank OD A/c')],
          ['Sundry Debtors', g('Sundry Debtors'), '(due till today)'], ['Sundry Creditors', -g('Sundry Creditors'), '(due till today)'],
          ['Sales Accounts', sales], ['Purchase Accounts', purchases], ['Stock-in-Hand', stock], ['Nett Profit', np], ['Wkg. Capital Turnover', ratio(sales, ca - cl), '(Sales Accounts / Working Capital)', 'x'],
          ['Inventory Turnover', ratio(sales, stock), '(Sales Accounts / Closing Stock)', 'x']
        ],
        ratios: [
          ['Current Ratio', ratio(ca, cl), '(Current Assets : Current Liabilities)', ':1'],
          ['Quick Ratio', ratio(ca - stock, cl), '(Current Assets - Stock-in-Hand : Current Liabilities)', ':1'],
          ['Debt/Equity Ratio', ratio(loans, capital + B.pnl.total), '(Loans (Liability) : Capital Account + Nett Profit)', ':1'],
          ['Gross Profit %', sales ? gp / sales * 100 : null, '', '%'],
          ['Nett Profit %', sales ? np / sales * 100 : null, '', '%'],
          ['Operating Cost %', sales ? (sales - np) / sales * 100 : null, '(as percentage of Sales Accounts)', '%'],
          ['Recv. Turnover in Days', sales ? g('Sundry Debtors') / sales * days : null, '(payment performance of Debtors)', 'days'],
          ['Return on Investment %', (capital + B.pnl.total) ? np / (capital + B.pnl.total) * 100 : null, '(Nett Profit / Capital Account + Nett Profit)', '%'],
          ['Return on Wkg. Capital %', (ca - cl) ? np / (ca - cl) * 100 : null, '(Nett Profit / Working Capital) %', '%']
        ]
      };
    }

    /** Data integrity check used by Repair/Verify. */
    verify() {
      const issues = [];
      for (const v of this.d.vouchers) {
        const sum = v.entries.reduce((s, e) => s + e.amount, 0);
        if (sum !== 0) issues.push('Voucher ' + this.voucherLabel(v) + ' does not balance');
        for (const e of v.entries) if (!this.ledger(e.ledgerId)) issues.push('Voucher ' + this.voucherLabel(v) + ' refers to a missing ledger');
        if (!this.vtype(v.typeId)) issues.push('Voucher ' + v.id + ' has a missing voucher type');
      }
      for (const l of this.d.ledgers) if (!l.isPnL && !this.group(l.groupId)) issues.push('Ledger ' + l.name + ' has a missing group');
      for (const g of this.d.groups) {
        let p = g, guard = 0;
        while (p && p.parentId && guard < 200) { p = this.group(p.parentId); guard++; }
        if (guard >= 200 || (g.parentId && !this.group(g.parentId))) issues.push('Group ' + g.name + ' has an invalid parent');
      }
      return issues;
    }
    /** Rebuild derived data: indexes and voucher numbers. */
    repair() {
      this.reindex();
      for (const t of this.d.voucherTypes) this.renumber(t.id);
      return this.verify();
    }
  }

  // ---------------------------------------------------------------- minimal XML parser (for Tally XML import)
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
      if (e[0] === '#') { const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(cp); } catch (x) { return ''; } }
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
    });
  }
  function parseXml(str) {
    const rootNode = { name: '#root', attrs: {}, children: [], text: '' };
    const stack = [rootNode];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(str))) {
      const top = stack[stack.length - 1];
      if (m[1] !== undefined) top.text += m[1];
      else if (m[2]) { // close
        let i = stack.length - 1;
        while (i > 0 && stack[i].name !== m[2]) i--;
        if (i > 0) stack.length = i;
      } else if (m[3]) {
        const node = { name: m[3], attrs: {}, children: [], text: '' };
        const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
        while ((a = ar.exec(m[4] || ''))) node.attrs[a[1]] = decodeEntities(a[3] !== undefined ? a[3] : a[4]);
        top.children.push(node);
        if (!m[5]) stack.push(node);
      } else if (m[6] !== undefined) top.text += decodeEntities(m[6]);
    }
    return rootNode;
  }
  function xmlFindAll(node, name, out) {
    out = out || [];
    for (const c of node.children) { if (c.name === name) out.push(c); else xmlFindAll(c, name, out); }
    return out;
  }
  function xmlChild(node, name) { return node.children.find(c => c.name === name); }
  function xmlText(node, name) { const c = xmlChild(node, name); return c ? c.text.trim() : ''; }
  function xmlNum(s) { const v = parseFloat(String(s || '').replace(/[^0-9.\-]/g, '')); return isNaN(v) ? 0 : v; }
  function yes(s) { return /^yes$/i.test(String(s || '').trim()); }

  /** Import masters and vouchers from a Tally XML export into books. Returns a summary. */
  function importTallyXml(books, xmlString) {
    const doc = parseXml(xmlString);
    const sum = { groups: 0, ledgers: 0, ledgersUpdated: 0, voucherTypes: 0, vouchers: 0, skipped: [] };
    const nameOf = n => (n.attrs.NAME || xmlText(n, 'NAME') || '').trim();

    // groups: create parents before children (multiple passes)
    let pending = xmlFindAll(doc, 'GROUP').filter(n => nameOf(n));
    for (let pass = 0; pass < 20 && pending.length; pass++) {
      const next = [];
      for (const n of pending) {
        const name = nameOf(n); if (books.groupByName(name)) continue;
        const parentName = xmlText(n, 'PARENT');
        if (parentName && parentName.toLowerCase() !== 'primary') {
          const p = books.groupByName(parentName);
          if (!p) { next.push(n); continue; }
          books.createGroup({ name, parentId: p.id }); sum.groups++;
        } else {
          const rev = yes(xmlText(n, 'ISREVENUE')), debit = yes(xmlText(n, 'ISDEEMEDPOSITIVE'));
          const nature = rev ? (debit ? 'E' : 'I') : (debit ? 'A' : 'L');
          books.createGroup({ name, nature, affectsGP: yes(xmlText(n, 'AFFECTSGROSSPROFIT')) }); sum.groups++;
        }
      }
      if (next.length === pending.length) { next.forEach(n => sum.skipped.push('Group "' + nameOf(n) + '": parent not found')); break; }
      pending = next;
    }

    for (const n of xmlFindAll(doc, 'LEDGER')) {
      const name = nameOf(n); if (!name) continue;
      const opening = Math.round(-xmlNum(xmlText(n, 'OPENINGBALANCE')) * 100); // Tally: negative = Debit
      const addr = xmlFindAll(n, 'ADDRESS').map(a => a.text.trim()).filter(Boolean).join(', ');
      const extra = { address: addr, state: xmlText(n, 'LEDSTATENAME') || xmlText(n, 'STATENAME'), gstin: xmlText(n, 'PARTYGSTIN'),
        pan: xmlText(n, 'INCOMETAXNUMBER'), pincode: xmlText(n, 'PINCODE') };
      const existing = books.ledgerByName(name);
      if (existing) {
        if (opening && !books.isRevenueLedger(existing)) { books.alterLedger(existing.id, { opening }); sum.ledgersUpdated++; }
        continue;
      }
      const parent = xmlText(n, 'PARENT');
      const g = books.groupByName(parent);
      if (!g) { sum.skipped.push('Ledger "' + name + '": group "' + parent + '" not found'); continue; }
      try { books.createLedger(Object.assign({ name, groupId: g.id, opening }, extra)); sum.ledgers++; }
      catch (e) { sum.skipped.push('Ledger "' + name + '": ' + e.message); }
    }

    if (LK_HOOKS.xmlMasters) LK_HOOKS.xmlMasters(books, doc, sum, { xmlFindAll, xmlText, xmlChild, xmlNum, yes, nameOf });

    for (const n of xmlFindAll(doc, 'VOUCHERTYPE')) {
      const name = nameOf(n); if (!name || books.vtypeByName(name)) continue;
      const parent = xmlText(n, 'PARENT');
      if (!BASE_BY_NAME[parent]) { sum.skipped.push('Voucher type "' + name + '": base type "' + parent + '" is not supported yet'); continue; }
      books.createVoucherType({ name, base: parent, abbr: xmlText(n, 'ABBR') }); sum.voucherTypes++;
    }

    for (const n of xmlFindAll(doc, 'VOUCHER')) {
      const typeName = xmlText(n, 'VOUCHERTYPENAME') || n.attrs.VCHTYPE || '';
      const t = books.vtypeByName(typeName);
      const label = typeName + ' ' + xmlText(n, 'VOUCHERNUMBER') + ' ' + xmlText(n, 'DATE');
      if (!t) { sum.skipped.push('Voucher ' + label + ': voucher type not supported'); continue; }
      const ds = xmlText(n, 'DATE');
      const date = /^\d{8}$/.test(ds) ? ds.slice(0, 4) + '-' + ds.slice(4, 6) + '-' + ds.slice(6, 8) : null;
      if (!date) { sum.skipped.push('Voucher ' + label + ': invalid date'); continue; }
      const entryNodes = [];
      for (const c of n.children) {
        if (c.name === 'ALLLEDGERENTRIES.LIST' || c.name === 'LEDGERENTRIES.LIST') entryNodes.push(c);
        if (c.name === 'ALLINVENTORYENTRIES.LIST' || c.name === 'INVENTORYENTRIES.LIST') xmlFindAll(c, 'ACCOUNTINGALLOCATIONS.LIST').forEach(a => entryNodes.push(a));
      }
      const entries = []; let bad = null;
      for (const e of entryNodes) {
        const ln = xmlText(e, 'LEDGERNAME'); if (!ln) continue;
        const l = books.ledgerByName(ln);
        if (!l) { bad = 'ledger "' + ln + '" not found'; break; }
        const amount = Math.round(-xmlNum(xmlText(e, 'AMOUNT')) * 100);
        if (amount) entries.push({ ledgerId: l.id, amount });
      }
      if (bad) { sum.skipped.push('Voucher ' + label + ': ' + bad); continue; }
      const cancelled = yes(xmlText(n, 'ISCANCELLED'));
      let inv = null;
      if (LK_HOOKS.xmlVoucherItems) { try { inv = LK_HOOKS.xmlVoucherItems(books, n, t, { xmlFindAll, xmlText, xmlChild, xmlNum, yes }); } catch (e) { sum.skipped.push('Voucher ' + label + ': ' + e.message); continue; } }
      try {
        const v = books.saveVoucher(Object.assign({ typeId: t.id, date, ref: xmlText(n, 'REFERENCE'), narration: xmlText(n, 'NARRATION'), entries,
          mode: inv && inv.items.length && entries.length ? 'item' : 'double', optional: yes(xmlText(n, 'ISOPTIONAL')) }, inv || {}));
        if (cancelled) books.cancelVoucher(v.id);
        sum.vouchers++;
      } catch (e) { sum.skipped.push('Voucher ' + label + ': ' + e.message); }
    }
    return sum;
  }

  const LK_HOOKS = {};
  const LK = {
    APP_VERSION: '1.0.1', INSTRUMENT_KINDS, HOOKS: LK_HOOKS, INV_FEATURES, migrate, addDaysISO: addDays,
    MONTHS, WEEKDAYS, NATURE, PRIMARY_GROUPS, SUB_GROUPS, VOUCHER_BASES, BASE_BY_NAME,
    evalExpr, parseAmount, fmtAmount, fmtDrCr, parseDate, fmtDate, fmtDateLong, weekday, todayISO, addDays, addYears, fyStartOf, fyEndOf,
    newCompanyData, Books, LedgerError, parseXml, importTallyXml, norm
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
  root.LK = LK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
