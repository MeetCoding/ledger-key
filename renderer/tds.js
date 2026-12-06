/* LedgerKey TDS and TCS (v0.9). Extends LK.Books. No DOM: runs in the app, the LAN server and Node tests.
   - Natures of payment (TDS) and of goods (TCS), with the old section (Income-tax Act 1961) and the new payment code
     (Income-tax Act 2025, s.393 TDS / s.394 TCS) chosen by the transaction date (1-Apr-2026 is the switch-over)
   - Ledgers: deductee/collectee parties (PAN, deductee type, lower-deduction certificate), expense/sales ledgers tagged
     with a nature, and TDS/TCS duty ledgers under Duties & Taxes
   - Per-voucher computation with single-bill, yearly aggregate, monthly (rent) and excess-over-limit (purchase of goods)
     thresholds, catch-up deduction when the yearly limit is first crossed, and the higher no-PAN rate
   - Payable by month with due dates (7th; March: 30 April), challans, interest estimates, quarterly statement data
     (Form 140/143/144 from 1-Apr-2026, 26Q/27EQ/27Q before) as CSV for the return preparation utility
   Rules as researched on 6-Dec-2026; rates and limits change by Finance Act and notification. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, fmtDate, addDays, norm } = LK;
  const B = LK.Books.prototype;

  const NEW_ACT_FROM = '2026-04-01';
  const L = r => Math.round(r * 100); // rupees -> paise
  const RULES = {
    version: 'tds-2026.12',
    newActFrom: NEW_ACT_FROM,
    noPanTds: 2000,          // higher of the rate or 20%
    noPanTcsMin: 500, noPanTcsMax: 2000, // TCS: higher of twice the rate or 5%, at most 20%
    depositDay: 7, marchDue: '04-30',
    lateDeductPct: 100, latePayPct: 150, // interest per month or part: 1% (not deducted) / 1.5% (deducted, not paid)
    tdsReturnDue: { 1: '07-31', 2: '10-31', 3: '01-31', 4: '05-31' },
    tcsReturnDue: { 1: '07-15', 2: '10-15', 3: '01-15', 4: '05-15' },
    lateFeePerDay: L(200)    // fee for a late statement, up to the TDS amount
  };
  const DEDUCTEE_TYPES = ['Individual', 'HUF', 'Company', 'Firm', 'AOP/BOI', 'Trust', 'Co-operative Society', 'Government', 'Local Authority', 'Others'];
  const DEDUCTOR_TYPES = ['Company', 'Firm', 'Individual/HUF', 'AOP/BOI', 'Trust', 'Government', 'Others'];
  const PAN_TYPE = { P: 'Individual', H: 'HUF', C: 'Company', F: 'Firm', A: 'AOP/BOI', B: 'AOP/BOI', T: 'Trust', G: 'Government', L: 'Local Authority', J: 'Others' };

  /* Predefined natures. rates: basis points by deductee class (ind = individual/HUF, company, oth = everyone else; missing falls back to oth then ind).
     single: one bill above this; agg: yearly total above this; monthly: month total above this; excess: only the part of the
     yearly total above this. Thresholds and amounts in paise. ratesBefore: rates for transactions before NEW_ACT_FROM. */
  const NATURES = [
    { id: 'tds-contractor', kind: 'TDS', name: 'Payment to contractors and sub-contractors', old: '194C', sec: '393(1)', code: { ind: '1023', oth: '1024' }, rates: { ind: 100, oth: 200 }, single: L(30000), agg: L(100000) },
    { id: 'tds-commission', kind: 'TDS', name: 'Commission or brokerage', old: '194H', sec: '393(1)', code: '1006', rates: { oth: 200 }, agg: L(20000) },
    { id: 'tds-insurance', kind: 'TDS', name: 'Insurance commission', old: '194D', sec: '393(1)', code: '1005', rates: { company: 1000, oth: 200 }, agg: L(20000) },
    { id: 'tds-rent-pm', kind: 'TDS', name: 'Rent of plant, machinery or equipment', old: '194I(a)', sec: '393(1)', code: '1008', rates: { oth: 200 }, monthly: L(50000) },
    { id: 'tds-rent-lb', kind: 'TDS', name: 'Rent of land, building or furniture', old: '194I(b)', sec: '393(1)', code: '1009', rates: { oth: 1000 }, monthly: L(50000) },
    { id: 'tds-fts', kind: 'TDS', name: 'Fees for technical services', old: '194J(a)', sec: '393(1)', code: '1026', rates: { oth: 200 }, agg: L(50000) },
    { id: 'tds-prof', kind: 'TDS', name: 'Fees for professional services', old: '194J(b)', sec: '393(1)', code: '1027', rates: { oth: 1000 }, agg: L(50000) },
    { id: 'tds-director', kind: 'TDS', name: 'Remuneration or fees to a director (not salary)', old: '194J', sec: '393(1)', code: '1028', rates: { oth: 1000 } },
    { id: 'tds-interest', kind: 'TDS', name: 'Interest other than on securities (paid by others than banks)', old: '194A', sec: '393(1)', code: '1022', rates: { oth: 1000 }, agg: L(10000) },
    { id: 'tds-dividend', kind: 'TDS', name: 'Dividend', old: '194', sec: '393(1)', code: '1029', rates: { oth: 1000 }, agg: L(10000) },
    { id: 'tds-goods', kind: 'TDS', name: 'Purchase of goods', old: '194Q', sec: '393(1)', code: '1031', rates: { oth: 10 }, excess: L(5000000), noPan: 500, needsTurnover: true },
    { id: 'tds-partner', kind: 'TDS', name: 'Salary, commission, bonus or interest to a partner', old: '194T', sec: '393(3)', code: '1067', rates: { oth: 1000 }, agg: L(20000) },
    { id: 'tds-nonresident', kind: 'TDS', name: 'Other sums paid to a non-resident', old: '195', sec: '393(2)', code: '', rates: { oth: 2000 }, nonResident: true },
    { id: 'tcs-scrap', kind: 'TCS', name: 'Sale of scrap', old: '206C(1)', sec: '394(1)', code: '1073', rates: { oth: 200 }, ratesBefore: { oth: 100 } },
    { id: 'tcs-liquor', kind: 'TCS', name: 'Sale of alcoholic liquor for human consumption', old: '206C(1)', sec: '394(1)', code: '1068', rates: { oth: 200 }, ratesBefore: { oth: 100 } },
    { id: 'tcs-minerals', kind: 'TCS', name: 'Sale of coal, lignite or iron ore', old: '206C(1)', sec: '394(1)', code: '1074', rates: { oth: 200 }, ratesBefore: { oth: 100 } },
    { id: 'tcs-timber', kind: 'TCS', name: 'Sale of timber or other forest produce', old: '206C(1)', sec: '394(1)', code: '', rates: { oth: 200 }, ratesBefore: { oth: 250 } },
    { id: 'tcs-motor', kind: 'TCS', name: 'Sale of a motor vehicle or notified goods above Rs 10 lakh', old: '206C(1F)', sec: '394(1)', code: '', rates: { oth: 100 }, single: L(1000000) }
  ];

  const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/, TAN_RE = /^[A-Z]{4}\d{5}[A-Z]$/;
  const pad2 = n => String(n).padStart(2, '0');
  const rupee = p => Math.sign(p) * Math.round(Math.abs(p) / 100) * 100; // TDS is rounded to the nearest rupee
  const fyOf = iso => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); return m >= 4 ? y : y - 1; };
  const fyLabel = y => y + '-' + String(y + 1).slice(2);
  const monthKey = iso => iso.slice(0, 7);
  const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
  const csv = rows => rows.map(r => r.map(x => { const s = x === null || x === undefined ? '' : String(x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n') + '\r\n';
  const r2 = p => (Math.round(p) / 100).toFixed(2);

  /** Quarter of the income-tax year (April-March) for a date. */
  function quarterOf(iso) {
    const fy = fyOf(iso); const m = +iso.slice(5, 7);
    const q = m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 ? 3 : 4;
    return quarterInfo(fy, q);
  }
  function quarterInfo(fy, q) {
    const sm = [0, 4, 7, 10, 1][q]; const y = q === 4 ? fy + 1 : fy;
    const em = sm + 2; const last = new Date(Date.UTC(y, em, 0)).getUTCDate();
    return { fy, q, key: fyLabel(fy) + 'Q' + q, label: 'Q' + q + ' ' + fyLabel(fy), from: y + '-' + pad2(sm) + '-01', to: y + '-' + pad2(em) + '-' + pad2(last) };
  }
  function parseQuarter(key) {
    const m = /^(\d{4})-\d{2}Q([1-4])$/.exec(String(key || '')); if (!m) throw new LedgerError('Invalid quarter');
    return quarterInfo(+m[1], +m[2]);
  }
  /** Which statement a deduction goes in, by kind, residence and date. */
  function formFor(kind, nonResident, iso) {
    const n = iso >= NEW_ACT_FROM;
    if (kind === 'TCS') return n ? 'Form 143' : 'Form 27EQ';
    return nonResident ? (n ? 'Form 144' : 'Form 27Q') : (n ? 'Form 140' : 'Form 26Q');
  }
  function returnDue(kind, qi) {
    const md = (kind === 'TCS' ? RULES.tcsReturnDue : RULES.tdsReturnDue)[qi.q];
    const y = qi.q === 4 || qi.q === 3 && md.startsWith('01') ? qi.fy + 1 : qi.fy;
    return y + '-' + md;
  }
  /** Due date to deposit tax deducted/collected in the month of `iso`. */
  function depositDue(iso) {
    const y = +iso.slice(0, 4), m = +iso.slice(5, 7);
    if (m === 3) return y + '-' + RULES.marchDue;
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    return ny + '-' + pad2(nm) + '-' + pad2(RULES.depositDay);
  }
  /** Months or part of a month, counted by calendar month as the TRACES statements do. */
  function monthsOrPart(from, to) {
    if (!from || !to || to < from) return 0;
    return (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1;
  }
  function deducteeClass(type) { return type === 'Individual' || type === 'HUF' ? 'ind' : type === 'Company' ? 'company' : 'oth'; }

  // ---------------------------------------------------------------- settings and natures
  function store(d) { d.tds = d.tds || {}; d.tds.settings = d.tds.settings || {}; d.tds.natures = d.tds.natures || []; return d.tds; }
  B.tdsOn = function () { return !!this.d.features.tds; };
  B.tcsOn = function () { return !!this.d.features.tcs; };
  B.tdsSettings = function () { return Object.assign({ tan: '', deductorType: 'Company', branch: '', responsible: {}, turnoverAbove10Cr: false, tcsOnGross: true }, (this.d.tds && this.d.tds.settings) || {}); };
  B.setTds = function (f) {
    const s = this.tdsSettings();
    if (f.tan !== undefined) { const t = String(f.tan || '').trim().toUpperCase(); if (t && !TAN_RE.test(t)) throw new LedgerError('TAN must be 4 letters, 5 digits and a letter (e.g. AHMA12345B)'); s.tan = t; }
    if (f.deductorType !== undefined) s.deductorType = DEDUCTOR_TYPES.includes(f.deductorType) ? f.deductorType : 'Others';
    if (f.branch !== undefined) s.branch = String(f.branch || '').trim().slice(0, 60);
    if (f.responsible !== undefined) {
      const r = f.responsible || {}; const pan = String(r.pan || '').trim().toUpperCase();
      if (pan && !PAN_RE.test(pan)) throw new LedgerError('PAN of the responsible person looks wrong');
      s.responsible = { name: String(r.name || '').trim(), designation: String(r.designation || '').trim(), pan, mobile: String(r.mobile || '').trim(), email: String(r.email || '').trim() };
    }
    for (const k of ['turnoverAbove10Cr', 'tcsOnGross']) if (f[k] !== undefined) s[k] = !!f[k];
    const tds = f.tds !== undefined ? !!f.tds : this.tdsOn(), tcs = f.tcs !== undefined ? !!f.tcs : this.tcsOn();
    if ((tds || tcs) && !s.tan) throw new LedgerError('Enter the TAN to enable TDS or TCS');
    store(this.d).settings = s;
    this.d.features.tds = tds; this.d.features.tcs = tcs;
    this.log('Altered', 'Company', '', 'TDS/TCS details');
    return s;
  };
  /** All natures: predefined ones (with any alterations saved in the company) and the company's own. */
  B.tdsNatures = function (kind) {
    const own = (this.d.tds && this.d.tds.natures) || [];
    const out = NATURES.map(n => { const o = own.find(x => x.id === n.id); return Object.assign({}, n, o || {}, { predefined: true }); });
    for (const o of own) if (!NATURES.some(n => n.id === o.id)) out.push(Object.assign({}, o, { predefined: false }));
    return kind ? out.filter(n => n.kind === kind) : out;
  };
  B.tdsNature = function (id) { return this.tdsNatures().find(n => n.id === id) || null; };
  B.tdsNatureByName = function (name) { return this.tdsNatures().find(n => norm(n.name) === norm(name) || norm(n.old) === norm(name) || n.id === name) || null; };
  /** Create or alter a nature. f: { id?, kind, name, old, sec, code, rate (bp, all deductees) | rates, single, agg, monthly, excess } */
  B.saveTdsNature = function (f) {
    const st = store(this.d);
    const base = f.id ? this.tdsNature(f.id) : null;
    if (f.id && !base) throw new LedgerError('Nature of payment not found');
    const name = String(f.name !== undefined ? f.name : base.name || '').trim(); if (!name) throw new LedgerError('Name cannot be empty');
    const dup = this.tdsNatures().find(n => norm(n.name) === norm(name) && n.id !== f.id); if (dup) throw new LedgerError('Duplicate entry: "' + name + '" already exists');
    const kind = base ? base.kind : (f.kind === 'TCS' ? 'TCS' : 'TDS');
    const money = (k) => { const v = f[k] !== undefined ? f[k] : base ? base[k] : 0; const n = Math.round(Number(v) || 0); if (n < 0) throw new LedgerError('Limits cannot be negative'); return n || undefined; };
    let rates = base ? base.rates : { oth: 0 };
    if (f.rates) rates = f.rates; else if (f.rate !== undefined) rates = { oth: Math.round(Number(f.rate) || 0) };
    for (const k of Object.keys(rates)) if (!(rates[k] >= 0 && rates[k] <= 10000)) throw new LedgerError('Rate must be between 0 and 100%');
    const code = f.code !== undefined ? (typeof f.code === 'object' ? f.code : String(f.code || '').trim()) : base ? base.code : '';
    if (typeof code === 'string' && code && !/^\d{4}$/.test(code)) throw new LedgerError('Payment code must have 4 digits');
    const rec = { id: f.id || this.nextId('tn'), kind, name, old: String(f.old !== undefined ? f.old : base ? base.old : '').trim(), sec: String(f.sec !== undefined ? f.sec : base ? base.sec : (kind === 'TCS' ? '394(1)' : '393(1)')).trim(),
      code, rates, single: money('single'), agg: money('agg'), monthly: money('monthly'), excess: money('excess') };
    if (f.nonResident !== undefined || (base && base.nonResident)) rec.nonResident = f.nonResident !== undefined ? !!f.nonResident : !!base.nonResident;
    if (base && base.ratesBefore && !f.rates && f.rate === undefined) rec.ratesBefore = base.ratesBefore;
    st.natures = st.natures.filter(x => x.id !== rec.id).concat([rec]);
    this.log(base ? 'Altered' : 'Created', 'Company', '', 'TDS nature of payment: ' + name);
    return this.tdsNature(rec.id);
  };
  B.deleteTdsNature = function (id) {
    const n = this.tdsNature(id); if (!n) throw new LedgerError('Nature of payment not found');
    if (n.predefined) { store(this.d).natures = this.d.tds.natures.filter(x => x.id !== id); this.log('Altered', 'Company', '', 'TDS nature reset: ' + n.name); return; }
    if (this.d.ledgers.some(l => l.tds && l.tds.natureId === id)) throw new LedgerError('Nature is used by ledgers and cannot be deleted');
    this.d.tds.natures = this.d.tds.natures.filter(x => x.id !== id);
    this.log('Deleted', 'Company', '', 'TDS nature of payment: ' + n.name);
  };
  /** Rate (bp), section and code that apply to a nature for a deductee type on a date. */
  B.tdsRateFor = function (nat, type, iso) {
    const n = typeof nat === 'string' ? this.tdsNature(nat) : nat; if (!n) return null;
    const rs = iso < NEW_ACT_FROM && n.ratesBefore ? n.ratesBefore : n.rates;
    const c = deducteeClass(type);
    const rate = rs[c] !== undefined ? rs[c] : rs.oth !== undefined ? rs.oth : rs.ind || 0;
    const code = typeof n.code === 'object' ? (n.code[c] || n.code.oth || n.code.ind || '') : n.code || '';
    const act = iso >= NEW_ACT_FROM ? '2025' : '1961';
    return { rate, code: act === '2025' ? code : '', section: act === '2025' ? n.sec : n.old, old: n.old, act };
  };

  // ---------------------------------------------------------------- ledgers
  function cleanLdc(x) {
    if (!x || !(x.no || x.rateBp !== undefined)) return null;
    const no = String(x.no || '').trim(); if (!no) throw new LedgerError('Enter the certificate number');
    const rateBp = Math.round(Number(x.rateBp) || 0); if (rateBp < 0 || rateBp > 10000) throw new LedgerError('Certificate rate must be between 0 and 100%');
    for (const k of ['from', 'to']) if (!/^\d{4}-\d{2}-\d{2}$/.test(x[k] || '')) throw new LedgerError('Enter the certificate validity dates');
    if (x.to < x.from) throw new LedgerError('Certificate ends before it starts');
    return { no: no.slice(0, 20), rateBp, from: x.from, to: x.to, limit: Math.max(0, Math.round(x.limit || 0)) };
  }
  B.cleanLedgerTds = function (g) {
    if (!g) return null;
    const out = {};
    if (g.duty === 'TDS' || g.duty === 'TCS') out.duty = g.duty;
    if (g.natureId) { const n = this.tdsNature(g.natureId); if (!n) throw new LedgerError('Nature of payment not found'); if (out.duty && n.kind !== out.duty) throw new LedgerError('Nature does not match the duty type'); out.natureId = n.id; }
    if (g.deductee) out.deductee = true;
    if (g.collectee) out.collectee = true;
    if (g.ignoreThreshold) out.ignoreThreshold = true;
    if (g.panInoperative) out.panInoperative = true;
    if (g.nonResident) out.nonResident = true;
    if (g.ldc) { const c = cleanLdc(g.ldc); if (c) out.ldc = c; }
    return Object.keys(out).length ? out : null;
  };
  const cl = B.createLedger, al = B.alterLedger;
  B.createLedger = function (f) {
    const t = f.tds ? this.cleanLedgerTds(f.tds) : null;
    if (f.deducteeType && !DEDUCTEE_TYPES.includes(f.deducteeType)) throw new LedgerError('Choose a deductee type from the list');
    const l = cl.call(this, f);
    if (t) l.tds = t;
    return l;
  };
  B.alterLedger = function (id, f) {
    const t = f.tds !== undefined ? (f.tds ? this.cleanLedgerTds(f.tds) : null) : undefined;
    if (f.deducteeType && !DEDUCTEE_TYPES.includes(f.deducteeType)) throw new LedgerError('Choose a deductee type from the list');
    const l = al.call(this, id, f);
    if (t !== undefined) { if (t) l.tds = t; else delete l.tds; }
    return l;
  };
  /** Deductee type: as entered, else from the 4th letter of the PAN, else Others. */
  B.deducteeTypeOf = function (l) {
    if (!l) return 'Others';
    if (l.deducteeType && DEDUCTEE_TYPES.includes(l.deducteeType)) return l.deducteeType;
    const pan = String(l.pan || '').toUpperCase(); return PAN_RE.test(pan) ? PAN_TYPE[pan[3]] || 'Others' : 'Others';
  };
  B.validPan = function (l) { const pan = String((l && l.pan) || '').toUpperCase(); return PAN_RE.test(pan) && !(l.tds && l.tds.panInoperative); };
  /** The TDS or TCS duty ledger for a nature: one set to that nature, else one for the kind without a nature. */
  B.tdsDutyLedger = function (kind, natureId) {
    const all = this.d.ledgers.filter(l => l.tds && l.tds.duty === kind);
    return (natureId && all.find(l => l.tds.natureId === natureId)) || all.find(l => !l.tds.natureId) || null;
  };
  /** Creates "TDS Payable" / "TCS Payable" under Duties & Taxes if there is no duty ledger for the kind. */
  B.ensureTdsLedger = function (kind) {
    kind = kind === 'TCS' ? 'TCS' : 'TDS';
    const have = this.tdsDutyLedger(kind); if (have) return have;
    const dt = this.groupByName('Duties & Taxes'); if (!dt) throw new LedgerError('Group Duties & Taxes not found');
    const name = kind + ' Payable'; const ex = this.ledgerByName(name);
    if (ex) return this.alterLedger(ex.id, { tds: Object.assign({}, ex.tds || {}, { duty: kind }) });
    return this.createLedger({ name, groupId: dt.id, tds: { duty: kind } });
  };

  // ---------------------------------------------------------------- computation
  function isGstLedger(l) { return !!(l && l.gst && l.gst.head); }
  /** Earlier deductions for a party and nature in the income-tax year, before voucher `v`. */
  function history(b, v, partyId, natureId) {
    const fy = fyOf(v.date); const from = fy + '-04-01';
    const seq = v.id && b.voucher(v.id) ? b.voucher(v.id).seq : Infinity;
    let base = 0, covered = 0, mBase = 0, mCovered = 0; const mk = monthKey(v.date);
    for (const x of b.d.vouchers) {
      if (x.id === v.id || x.cancelled || x.optional || !x.tds || !x.tds.lines) continue;
      if (x.date < from || x.date > v.date || (x.date === v.date && x.seq > seq)) continue;
      for (const ln of x.tds.lines) {
        if (ln.partyId !== partyId || ln.natureId !== natureId) continue;
        base += ln.base; covered += ln.taxable;
        if (monthKey(x.date) === mk) { mBase += ln.base; mCovered += ln.taxable; }
      }
    }
    return { base, covered, mBase, mCovered };
  }
  /** TDS/TCS lines a voucher should carry. { lines: [...], warnings: [] }. Amounts in paise; expected = what should be deducted, actual = what the voucher has. */
  B.tdsCompute = function (v, opts) {
    opts = opts || {};
    const res = { lines: [], warnings: [] };
    if (!this.tdsOn() && !this.tcsOn()) return res;
    if (!v || !v.date || !v.entries || !v.entries.length) return res;
    const ents = v.entries.filter(e => e.amount).map(e => ({ e, l: this.ledger(e.ledgerId) })).filter(x => x.l);
    const s = this.tdsSettings();
    for (const kind of ['TDS', 'TCS']) {
      if (kind === 'TDS' ? !this.tdsOn() : !this.tcsOn()) continue;
      const flag = kind === 'TDS' ? 'deductee' : 'collectee';
      const duty = ents.filter(x => x.l.tds && x.l.tds.duty === kind);
      const party = ents.find(x => x.l.tds && x.l.tds[flag] && (kind === 'TDS' ? true : x.e.amount > 0));
      if (!party) { if (duty.some(x => x.e.amount < 0) && !opts.quiet) res.warnings.push(kind + ' ledger used without a ' + (kind === 'TDS' ? 'deductee' : 'collectee') + ' party (set "' + (kind === 'TDS' ? 'Is TDS deductable' : 'Is TCS applicable') + '" on the party ledger)'); continue; }
      const pl = party.l; const pt = pl.tds;
      // base by nature
      const bases = new Map();
      const add = (nid, amt) => { if (!amt) return; const n = this.tdsNature(nid); if (!n || n.kind !== kind) return; bases.set(nid, (bases.get(nid) || 0) + amt); };
      for (const x of ents) {
        if (x === party || !x.l.tds || x.l.tds.duty || !x.l.tds.natureId) continue;
        add(x.l.tds.natureId, kind === 'TDS' ? x.e.amount : -x.e.amount);
      }
      const dutyTotal = duty.reduce((t, x) => t - x.e.amount, 0); // credits are positive here
      if (kind === 'TCS' && s.tcsOnGross) {
        const gross = party.e.amount - dutyTotal; // invoice value including GST, before TCS
        if (bases.size) { const tot = [...bases.values()].reduce((a, b) => a + b, 0); if (tot) { let left = gross; const ks = [...bases.keys()]; ks.forEach((k, i) => { const p = i === ks.length - 1 ? left : Math.round(gross * bases.get(k) / tot); bases.set(k, p); left -= p; }); } }
        else if (pt.natureId) add(pt.natureId, gross);
      } else if (!bases.size && pt.natureId) {
        if (kind === 'TDS') {
          if (party.e.amount < 0) add(pt.natureId, ents.filter(x => x !== party && !(x.l.tds && x.l.tds.duty) && !isGstLedger(x.l) && x.e.amount > 0).reduce((t, x) => t + x.e.amount, 0));
          else if (duty.length || opts.fill) add(pt.natureId, party.e.amount); // tax deducted on an advance
        } else add(pt.natureId, party.e.amount - dutyTotal);
      }
      if (!bases.size) { if (duty.length && !opts.quiet) res.warnings.push('Set the nature of payment on the expense ledger or the party for ' + kind); continue; }
      const type = this.deducteeTypeOf(pl); const panOk = this.validPan(pl);
      const lines = [];
      for (const [nid, base] of bases) {
        if (base <= 0) continue;
        const n = this.tdsNature(nid); const rf = this.tdsRateFor(n, type, v.date);
        if (n.needsTurnover && !s.turnoverAbove10Cr) continue;
        const h = history(this, v, pl.id, nid);
        let taxable = 0, reason = '';
        if (pt.ignoreThreshold || pt.ldc) taxable = base;
        else if (n.excess) taxable = Math.max(0, h.base + base - n.excess) - Math.max(0, h.base - n.excess);
        else if (n.monthly) taxable = h.mBase + base > n.monthly ? h.mBase + base - h.mCovered : 0;
        else if (n.single || n.agg) {
          if (n.agg && h.base + base > n.agg) taxable = h.base + base - h.covered; // catch up on earlier bills once the yearly limit is crossed
          else if (n.single && base > n.single) taxable = base;
        } else taxable = base;
        if (!taxable) reason = 'Below threshold';
        let rate = rf.rate, ldc = null;
        if (pt.ldc && v.date >= pt.ldc.from && v.date <= pt.ldc.to) {
          const used = pt.ldc.limit ? this.d.vouchers.filter(x => x.id !== v.id && !x.cancelled && x.tds && x.tds.lines).reduce((t, x) => t + x.tds.lines.filter(q => q.partyId === pl.id && q.ldc === pt.ldc.no).reduce((a, q) => a + q.taxable, 0), 0) : 0;
          if (!pt.ldc.limit || used + taxable <= pt.ldc.limit) { rate = pt.ldc.rateBp; ldc = pt.ldc.no; reason = 'Lower deduction certificate'; }
        }
        let noPan = false;
        if (!panOk && taxable && !ldc) {
          noPan = true;
          rate = kind === 'TDS' ? Math.max(rate, n.noPan || RULES.noPanTds) : Math.min(Math.max(2 * rate, RULES.noPanTcsMin), RULES.noPanTcsMax);
          reason = 'No valid PAN: higher rate';
        }
        const expected = rupee(taxable * rate / 10000);
        lines.push({ kind, natureId: nid, nature: n.name, partyId: pl.id, base, taxable, rateBp: rate, expected, actual: 0, section: rf.section, code: rf.code, act: rf.act,
          noPan, ldc, reason, form: formFor(kind, !!(n.nonResident || pt.nonResident), v.date), deducteeType: type });
      }
      // what the voucher actually deducted/collected, matched to lines by the duty ledger's nature
      for (const x of duty) {
        const amt = -x.e.amount; const nid = x.l.tds.natureId;
        const ln = (nid && lines.find(q => q.natureId === nid)) || lines.find(q => q.expected) || lines[0];
        if (ln) ln.actual += amt; else if (!opts.quiet) res.warnings.push(kind + ' entered but nothing is due on this voucher');
      }
      res.lines.push(...lines);
    }
    for (const ln of res.lines) if (!opts.quiet && ln.actual !== ln.expected && (ln.expected || ln.actual)) res.warnings.push(ln.kind + ' ' + (ln.actual < ln.expected ? 'short' : 'excess') + ' by ' + LK.fmtAmount(Math.abs(ln.expected - ln.actual)) + ' (' + ln.nature + ')');
    return res;
  };
  B.tdsSnapshot = function (v) {
    try { const r = this.tdsCompute(v, { quiet: true }); return r.lines.length ? { v: 1, lines: r.lines } : null; } catch (e) { return null; }
  };
  /** Recompute stored TDS/TCS on vouchers (in date order, so yearly totals are right). */
  B.refreshTds = function (partyId) {
    const list = this.d.vouchers.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq);
    let n = 0;
    for (const v of list) {
      if (partyId && !v.entries.some(e => e.ledgerId === partyId)) continue;
      const t = this.tdsSnapshot(v);
      if (JSON.stringify(t) !== JSON.stringify(v.tds || null)) { v.tds = t; n++; }
    }
    return n;
  };
  // Later vouchers of the same party depend on earlier ones (yearly limits): refresh them after a change.
  const sv = B.saveVoucher, dv = B.deleteVoucher, cv = B.cancelVoucher;
  function partiesOf(b, v) { return v ? v.entries.map(e => b.ledger(e.ledgerId)).filter(l => l && l.tds && (l.tds.deductee || l.tds.collectee)).map(l => l.id) : []; }
  function refreshAfter(b, ids) { if (!b.tdsOn() && !b.tcsOn()) return; for (const id of new Set(ids)) b.refreshTds(id); }
  B.saveVoucher = function (v) {
    const before = v.id ? partiesOf(this, this.voucher(v.id)) : [];
    const rec = sv.call(this, v); refreshAfter(this, before.concat(partiesOf(this, rec))); return rec;
  };
  B.deleteVoucher = function (id) { const ps = partiesOf(this, this.voucher(id)); const r = dv.call(this, id); refreshAfter(this, ps); return r; };
  B.cancelVoucher = function (id) { const ps = partiesOf(this, this.voucher(id)); const r = cv.call(this, id); refreshAfter(this, ps); return r; };
  B.tdsInfo = function (v) { return this.tdsCompute(v); };

  /** Entries with TDS/TCS lines filled in (replacing any existing ones). Creates the duty ledger if needed. */
  B.tdsAutoFill = function (v) {
    const plain = Object.assign({}, v, { entries: v.entries.filter(e => { const l = this.ledger(e.ledgerId); return !(l && l.tds && l.tds.duty); }) });
    const r = this.tdsCompute(plain, { quiet: true, fill: true });
    const entries = plain.entries.map(e => Object.assign({}, e));
    for (const ln of r.lines) {
      if (!ln.expected) continue;
      const dl = this.tdsDutyLedger(ln.kind, ln.natureId) || this.ensureTdsLedger(ln.kind);
      const pe = entries.find(e => e.ledgerId === ln.partyId);
      if (ln.kind === 'TCS') pe.amount += ln.expected;
      else if (pe.amount < 0) pe.amount += ln.expected;
      else { // deducted on a payment: the bank pays less
        const cb = entries.filter(e => e.amount < 0 && this.isCashBank(e.ledgerId)).sort((a, b) => a.amount - b.amount)[0] || entries.filter(e => e.amount < 0).sort((a, b) => a.amount - b.amount)[0];
        if (!cb) continue; cb.amount += ln.expected;
      }
      entries.push({ ledgerId: dl.id, amount: -ln.expected });
    }
    return { entries: entries.filter(e => e.amount), lines: r.lines };
  };

  // ---------------------------------------------------------------- deductions, payable, challans
  function activeVouchers(b, from, to) { return b.d.vouchers.filter(v => !v.cancelled && !v.optional && (!from || v.date >= from) && (!to || v.date <= to)); }
  /** Every deduction/collection line between two dates. */
  B.tdsDeductions = function (from, to, filter) {
    filter = filter || {};
    const out = [];
    for (const v of activeVouchers(this, from, to)) {
      if (!v.tds || !v.tds.lines) continue;
      for (const ln of v.tds.lines) {
        if (filter.kind && ln.kind !== filter.kind) continue;
        if (filter.partyId && ln.partyId !== filter.partyId) continue;
        if (filter.natureId && ln.natureId !== filter.natureId) continue;
        const p = this.ledger(ln.partyId) || {};
        out.push(Object.assign({}, ln, { vid: v.id, date: v.date, label: this.voucherLabel(v), party: p.name || '', pan: String(p.pan || '').toUpperCase(), short: ln.expected - ln.actual }));
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  };
  /** Challans: payments that debit a TDS/TCS duty ledger. */
  B.tdsChallans = function (from, to, kind) {
    const out = [];
    for (const v of activeVouchers(this, from, to)) {
      for (const k of ['TDS', 'TCS']) {
        if (kind && kind !== k) continue;
        const amt = v.entries.filter(e => { const l = this.ledger(e.ledgerId); return l && l.tds && l.tds.duty === k && e.amount > 0; }).reduce((t, e) => t + e.amount, 0);
        if (!amt) continue;
        const c = v.challan && v.challan.kind === k ? v.challan : null;
        out.push({ vid: v.id, kind: k, date: v.date, amount: amt, label: this.voucherLabel(v), bsr: c ? c.bsr : '', serial: c ? c.serial : '', challanDate: c ? c.date : '', section: c ? c.section : '', interest: c ? c.interest : 0, fee: c ? c.fee : 0, complete: !!c });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  };
  /** Month-wise payable with challans allocated oldest-first. asOf limits payments counted. */
  B.tdsPayable = function (kind, fy, asOf) {
    kind = kind === 'TCS' ? 'TCS' : 'TDS';
    const from = fy + '-04-01', to = (fy + 1) + '-03-31';
    asOf = asOf || this.nowISO().slice(0, 10);
    const months = new Map();
    for (const d of this.tdsDeductions(from, to, { kind })) {
      if (!d.actual) continue;
      const mk = monthKey(d.date);
      if (!months.has(mk)) months.set(mk, { month: mk, deducted: 0, paid: 0, due: depositDue(d.date), items: [], challans: [], interest: 0 });
      const m = months.get(mk); m.deducted += d.actual; m.items.push({ date: d.date, amount: d.actual, left: d.actual });
    }
    const list = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
    // payments from the start of the year until asOf (the March tax is paid in April-May of the next year)
    const pays = this.tdsChallans(from, addDays(to, 61), kind).filter(c => c.date <= asOf);
    for (const p of pays) {
      let left = p.amount;
      for (const m of list) {
        if (!left) break;
        for (const it of m.items) {
          if (!left || !it.left) continue;
          const use = Math.min(left, it.left); it.left -= use; left -= use; m.paid += use;
          if (!m.challans.includes(p.vid)) m.challans.push(p.vid);
          const n = p.date > m.due ? monthsOrPart(it.date, p.date) : 0;
          m.interest += rupee(use * n * RULES.latePayPct / 10000);
        }
      }
      p.unallocated = left;
    }
    for (const m of list) {
      m.balance = m.deducted - m.paid;
      if (m.balance) for (const it of m.items) if (it.left && asOf > m.due) m.interest += rupee(it.left * monthsOrPart(it.date, asOf) * RULES.latePayPct / 10000);
      m.status = !m.balance ? (m.interest ? 'Paid late' : 'Paid') : asOf > m.due ? 'Overdue' : 'Due';
      delete m.items;
    }
    const totals = list.reduce((t, m) => ({ deducted: t.deducted + m.deducted, paid: t.paid + m.paid, balance: t.balance + m.balance, interest: t.interest + m.interest }), { deducted: 0, paid: 0, balance: 0, interest: 0 });
    return { kind, fy, label: fyLabel(fy), months: list, totals, unallocated: pays.reduce((t, p) => t + (p.unallocated || 0), 0) };
  };
  /** Interest on short or late deduction: 1% a month or part from the voucher date until asOf (estimate). */
  B.tdsShortInterest = function (fy, asOf) {
    asOf = asOf || this.nowISO().slice(0, 10);
    return this.tdsDeductions(fy + '-04-01', (fy + 1) + '-03-31').filter(d => d.short > 0).map(d => Object.assign(d, { interest: rupee(d.short * monthsOrPart(d.date, asOf) * RULES.lateDeductPct / 10000) }));
  };

  // ---------------------------------------------------------------- quarterly statements
  /** Data for a quarterly statement. form: 'TDS' (resident), 'NR' (non-resident) or 'TCS'. */
  B.tdsReturn = function (quarterKey, which) {
    const qi = parseQuarter(quarterKey);
    const kind = which === 'TCS' ? 'TCS' : 'TDS'; const nr = which === 'NR';
    const s = this.tdsSettings();
    const form = formFor(kind, nr, qi.from);
    const errors = [], warnings = [];
    if (!s.tan) errors.push('TAN is missing (F11: TDS/TCS details)');
    if (!s.responsible || !s.responsible.name) warnings.push('Responsible person is missing');
    const fyp = this.tdsPayable(kind, qi.fy, '9999-12-31');
    const challans = this.tdsChallans(qi.from, addDays(qi.to, 61), kind);
    // allocate challans to deductions oldest-first, as tdsPayable does
    const rows = [];
    const ded = this.tdsDeductions(qi.fy + '-04-01', qi.to, { kind }).filter(d => {
      const n = this.tdsNature(d.natureId); const p = this.ledger(d.partyId);
      return !!(n && (n.nonResident || (p && p.tds && p.tds.nonResident))) === nr;
    });
    const pool = this.tdsChallans(qi.fy + '-04-01', addDays(qi.to, 61), kind).map(c => Object.assign({}, c, { left: c.amount }));
    for (const d of ded) {
      let need = d.actual; const parts = [];
      for (const c of pool) { if (!need) break; if (!c.left) continue; const u = Math.min(need, c.left); c.left -= u; need -= u; parts.push({ c, amount: u }); }
      if (d.date < qi.from) continue; // earlier quarters only consume challans
      const p = this.ledger(d.partyId) || {};
      const flag = d.noPan ? 'C' : d.ldc ? 'A' : (!d.actual && d.reason === 'Below threshold') ? 'Y' : '';
      if (!d.pan) warnings.push(d.party + ': PAN not available (deducted at the higher rate)');
      if (d.short > 0) warnings.push(d.label + ': short ' + kind + ' of ' + LK.fmtAmount(d.short));
      if (d.actual && need) warnings.push(d.label + ': ' + LK.fmtAmount(need) + ' not yet paid by challan');
      const ch = parts[0] ? parts[0].c : null;
      rows.push({ date: d.date, vid: d.vid, party: d.party, pan: d.pan || 'PANNOTAVBL', deducteeType: d.deducteeType, section: d.section, code: d.code, nature: d.nature,
        amount: d.base, taxable: d.taxable, rateBp: d.rateBp, tax: d.actual, flag, ldc: d.ldc || '', bsr: ch ? ch.bsr : '', challanDate: ch ? ch.challanDate || ch.date : '', serial: ch ? ch.serial : '',
        challanVid: ch ? ch.vid : null, unpaid: need, email: p.email || '', mobile: p.mobile || p.phone || '' });
    }
    const qChallans = challans.filter(c => c.date >= qi.from || rows.some(r => r.challanVid === c.vid));
    for (const c of qChallans) if (!c.complete) warnings.push(c.label + ': challan details (BSR code, serial, date) missing');
    const totals = { amount: rows.reduce((t, r) => t + r.amount, 0), tax: rows.reduce((t, r) => t + r.tax, 0), deposited: qChallans.reduce((t, c) => t + c.amount, 0) };
    const due = returnDue(kind, qi);
    const f = this.filing ? this.filing(kind === 'TCS' ? 'TCS' : nr ? 'TDS-NR' : 'TDS', qi.key) : null;
    return { quarter: qi, form, kind, nonResident: nr, due, filing: f, deductor: { tan: s.tan, name: this.company.name, pan: this.company.pan || '', type: s.deductorType, branch: s.branch, address: this.company.address || '', responsible: s.responsible },
      rows, challans: qChallans, totals, errors, warnings: [...new Set(warnings)], payable: fyp,
      note: 'Prepare the statement in the Return Preparation Utility (RPU) from these figures and validate it with the File Validation Utility before filing. LedgerKey does not create the FVU file.' };
  };
  /** CSV for the deductee and challan sheets of the return preparation utility. */
  B.tdsReturnCsv = function (quarterKey, which) {
    const r = this.tdsReturn(quarterKey, which);
    const head = [['Statement', r.form, 'Quarter', r.quarter.label, 'TAN', r.deductor.tan, 'Deductor', r.deductor.name]];
    const ch = [['Challan', 'Section/code', 'BSR code', 'Date of deposit', 'Challan serial', 'Tax', 'Interest', 'Fee', 'Total']].concat(r.challans.map((c, i) => [i + 1, c.section, c.bsr, dmy(c.challanDate || c.date), c.serial, r2(c.amount - c.interest - c.fee), r2(c.interest), r2(c.fee), r2(c.amount)]));
    const dd = [['Sr', r.kind === 'TCS' ? 'Collectee PAN' : 'Deductee PAN', 'Name', 'Type', 'Section', 'Payment code', 'Date of payment/credit', 'Amount paid/credited', 'Rate %', r.kind, 'Date of ' + (r.kind === 'TCS' ? 'collection' : 'deduction'), 'Reason', 'Certificate no.', 'BSR code', 'Challan date', 'Challan serial']]
      .concat(r.rows.map((x, i) => [i + 1, x.pan, x.party, x.deducteeType, x.section, x.code, dmy(x.date), r2(x.amount), (x.rateBp / 100).toFixed(2), r2(x.tax), x.tax ? dmy(x.date) : '', x.flag, x.ldc, x.bsr, dmy(x.challanDate), x.serial]));
    return csv(head) + '\r\n' + csv(ch) + '\r\n' + csv(dd);
  };
  /** Statement due dates between two dates. */
  B.tdsDueDates = function (from, to) {
    const out = [];
    if (!this.tdsOn() && !this.tcsOn()) return out;
    const startFy = fyOf(from) - 1, endFy = fyOf(to);
    for (let fy = startFy; fy <= endFy; fy++) for (let q = 1; q <= 4; q++) {
      const qi = quarterInfo(fy, q);
      if (qi.to < this.company.booksFrom) continue;
      const kinds = [];
      if (this.tdsOn()) { kinds.push(['TDS', 'TDS', false]); if (this.d.ledgers.some(l => l.tds && l.tds.nonResident) || this.tdsNatures('TDS').some(n => n.nonResident && this.d.ledgers.some(l => l.tds && l.tds.natureId === n.id))) kinds.push(['TDS-NR', 'TDS', true]); }
      if (this.tcsOn()) kinds.push(['TCS', 'TCS', false]);
      for (const [key, kind, nr] of kinds) { const due = returnDue(kind, qi); if (due >= from && due <= to) out.push({ form: key, period: qi.key, due, label: formFor(kind, nr, qi.from) + ' ' + qi.label, from: qi.from, to: qi.to }); }
    }
    // monthly deposits
    for (const kind of ['TDS', 'TCS']) {
      if (kind === 'TDS' ? !this.tdsOn() : !this.tcsOn()) continue;
      for (let fy = startFy; fy <= endFy; fy++) {
        let p; try { p = this.tdsPayable(kind, fy, to); } catch (e) { continue; }
        for (const m of p.months) if (m.balance > 0 && m.due >= addDays(from, -366) && m.due <= to) out.push({ form: kind + '-PAY', period: m.month, due: m.due, label: kind + ' deposit for ' + LK.MONTHS[+m.month.slice(5) - 1] + ' ' + m.month.slice(0, 4), amount: m.balance });
      }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due));
  };
  B.tdsNotifications = function (asOf) {
    const out = [];
    if (!this.tdsOn() && !this.tcsOn()) return out;
    for (const d of this.tdsDueDates(addDays(asOf, -120), addDays(asOf, 15))) {
      const days = LK.daysBetween ? LK.daysBetween(asOf, d.due) : Math.round((Date.parse(d.due) - Date.parse(asOf)) / 864e5);
      if (d.form.endsWith('-PAY')) {
        if (d.due < asOf) out.push({ level: 'error', kind: 'tds', title: d.label + ' is overdue: ' + LK.fmtAmount(d.amount), detail: 'Was due on ' + fmtDate(d.due) + '. Interest runs at 1.5% a month or part.', ref: d });
        else out.push({ level: days <= 3 ? 'warn' : 'info', kind: 'tds', title: d.label + ' due ' + (days ? 'in ' + days + ' day' + (days === 1 ? '' : 's') : 'today') + ': ' + LK.fmtAmount(d.amount), detail: 'Due on ' + fmtDate(d.due), ref: d });
        continue;
      }
      const f = this.filing && this.filing(d.form, d.period); if (f && f.status === 'Filed') continue;
      if (d.due < asOf) out.push({ level: 'error', kind: 'tds', title: d.label + ' is overdue', detail: 'Was due on ' + fmtDate(d.due) + '. A late fee of Rs 200 a day applies (up to the tax amount).', ref: d });
      else out.push({ level: days <= 5 ? 'warn' : 'info', kind: 'tds', title: d.label + ' due ' + (days ? 'in ' + days + ' day' + (days === 1 ? '' : 's') : 'today'), detail: 'Due on ' + fmtDate(d.due), ref: d });
    }
    const fy = fyOf(asOf);
    const shortN = this.tdsDeductions(fy + '-04-01', asOf).filter(d => d.short > 0).length;
    if (shortN) out.push({ level: 'warn', kind: 'tds', title: shortN + ' voucher' + (shortN === 1 ? ' has' : 's have') + ' short TDS/TCS', detail: 'Open Display > TDS/TCS > Deductions to see them. Interest is 1% a month or part on tax not deducted.' });
    const noPan = new Set(this.tdsDeductions(fy + '-04-01', asOf).filter(d => d.noPan).map(d => d.party));
    if (noPan.size) out.push({ level: 'info', kind: 'tds', title: noPan.size + ' part' + (noPan.size === 1 ? 'y has' : 'ies have') + ' no valid PAN', detail: 'Tax is deducted at the higher rate. Collect PAN: ' + [...noPan].slice(0, 3).join(', ') + (noPan.size > 3 ? '…' : '') });
    for (const l of this.d.ledgers) if (l.tds && l.tds.ldc && l.tds.ldc.to >= asOf && l.tds.ldc.to <= addDays(asOf, 15)) out.push({ level: 'info', kind: 'tds', title: 'Lower deduction certificate of ' + l.name + ' ends on ' + fmtDate(l.tds.ldc.to), detail: 'Certificate ' + l.tds.ldc.no });
    return out;
  };
  if (B.gstNotifications) {
    const gn = B.gstNotifications;
    B.gstNotifications = function (asOf, nowIso) { const a = gn.call(this, asOf, nowIso); let t = []; try { t = this.tdsNotifications(asOf); } catch (e) { /* ignore */ } return a.concat(t); };
  }
  // quarterly periods in filing records
  if (B.recordFiling) {
    const rf = B.recordFiling;
    B.recordFiling = function (f) {
      if (f && /^\d{4}-\d{2}Q[1-4]$/.test(String(f.period || ''))) {
        if (!['TDS', 'TDS-NR', 'TCS'].includes(f.form)) throw new LedgerError('Invalid statement');
        if (!['Uploaded', 'Submitted', 'Filed'].includes(f.status)) throw new LedgerError('Invalid filing status');
        if (f.status === 'Filed' && f.arn && !/^[A-Z0-9]{6,20}$/i.test(String(f.arn))) throw new LedgerError('Token / receipt number looks wrong');
        const o = this.d.gstOnline = this.d.gstOnline || {}; o.filings = o.filings || {};
        const k = f.form + '|' + f.period;
        o.filings[k] = Object.assign({}, o.filings[k] || {}, { form: f.form, period: f.period, status: f.status, arn: f.arn || '', at: this.nowISO(), by: (this.session && this.session.user) || 'Owner', mode: 'manual', filedOn: f.filedOn || (f.status === 'Filed' ? this.nowISO().slice(0, 10) : '') });
        if (!['Uploaded', 'Submitted', 'Filed'].includes(f.status)) throw new LedgerError('Invalid filing status');
        this.log('Altered', 'Company', '', f.form + ' statement ' + f.period + ': ' + f.status + (f.arn ? ' (token ' + f.arn + ')' : ''));
        return o.filings[k];
      }
      return rf.call(this, f);
    };
  }

  Object.assign(LK, { TDS_RULES: RULES, TDS_NATURES: NATURES, DEDUCTEE_TYPES, DEDUCTOR_TYPES, tdsQuarterOf: quarterOf, tdsQuarterInfo: quarterInfo, tdsParseQuarter: parseQuarter, tdsFormFor: formFor,
    tdsDepositDue: depositDue, tdsReturnDue: returnDue, tdsMonthsOrPart: monthsOrPart, tdsFyOf: fyOf, tdsFyLabel: fyLabel, PAN_RE, TAN_RE });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof window !== 'undefined' ? window : globalThis);
