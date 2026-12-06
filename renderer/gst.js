/* LedgerKey GST: rules pack, state codes, GSTIN checks, tax on vouchers, GSTR-1 and GSTR-3B (with JSON in the GST offline-tool layout).
   Rates are basis points (18% = 1800). Amounts are paise. Quantities are milli-units. Extends LK.Books. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, norm } = LK;
  const B = LK.Books.prototype;

  // ---------------------------------------------------------------- rules pack
  const RULES = {
    id: 'rules-2026.12',
    note: 'Rate structure from 22 Sep 2025: 5%, 18% and 40% (plus 0, 0.1, 0.25, 1.5 and 3%). 12% and 28% were withdrawn, except 28% on notified tobacco goods.',
    slabs: [
      { bp: 0 }, { bp: 10 }, { bp: 25 }, { bp: 150 }, { bp: 300 }, { bp: 500 },
      { bp: 1200, to: '2025-09-21', after: '12% was withdrawn from 22 Sep 2025' },
      { bp: 1800 },
      { bp: 2800, to: '2025-09-21', after: '28% applies after 21 Sep 2025 only to notified tobacco goods' },
      { bp: 4000, from: '2025-09-22', before: '40% applies from 22 Sep 2025' }
    ],
    // B2C (Large): inter-state invoices to unregistered persons above this value (paise)
    b2cl: [{ from: '2024-08-01', limit: 10000000 }, { from: '0000-00-00', limit: 25000000 }],
    utStates: ['04', '25', '26', '31', '35', '38'],
    tolerance: 100 // paise per tax head before a voucher is flagged as a mismatch
  };
  const TAXABILITY = ['Taxable', 'Exempt', 'Nil Rated', 'Non-GST'];
  const HEADS = ['IGST', 'CGST', 'SGST', 'Cess'];
  const HKEY = { IGST: 'i', CGST: 'c', SGST: 's', Cess: 'cs' };
  const GST_BASES = { Sales: 1, Purchase: 1, 'Credit Note': 1, 'Debit Note': 1 };
  const REG_TYPES = ['Regular', 'Composition', 'Consumer', 'Unregistered', 'Overseas', 'SEZ', 'Unknown'];

  const STATES = [['01', 'Jammu & Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'], ['06', 'Haryana'],
    ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'],
    ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'],
    ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra & Nagar Haveli and Daman & Diu'], ['27', 'Maharashtra'],
    ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman & Nicobar Islands'],
    ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'], ['97', 'Other Territory'], ['96', 'Other Countries']];
  const STATE_NAME = Object.fromEntries(STATES);
  const skey = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const STATE_BY_KEY = Object.fromEntries(STATES.map(([c, n]) => [skey(n), c]));
  Object.assign(STATE_BY_KEY, { orissa: '21', pondicherry: '34', uttaranchal: '05', newdelhi: '07', nctofdelhi: '07', jammuandkashmir: '01', damananddiu: '26',
    dadraandnagarhaveli: '26', andamanandnicobar: '35', andamanandnicobarislands: '35', foreign: '96', othercountry: '96', othercountries: '96', outsideindia: '96' });
  /** State code ('24') from a state name, a code, or '' when unknown. */
  function stateCode(s) {
    const t = String(s || '').trim();
    if (/^\d{2}$/.test(t)) return t;
    const m = /^(\d{2})\s*[-–]/.exec(t); if (m) return m[1];
    return STATE_BY_KEY[skey(t)] || '';
  }
  const stateLabel = code => code ? code + '-' + (STATE_NAME[code] || (code === '25' ? 'Daman & Diu' : code === '28' ? 'Andhra Pradesh (old)' : '?')) : '';

  // ---------------------------------------------------------------- GSTIN
  const GCH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function gstinCheckChar(s14) {
    let sum = 0;
    for (let i = 0; i < 14; i++) {
      const v = GCH.indexOf(s14[i]); if (v < 0) return null;
      const p = v * (i % 2 ? 2 : 1);
      sum += Math.floor(p / 36) + (p % 36);
    }
    return GCH[(36 - (sum % 36)) % 36];
  }
  function checkGstin(g) {
    const s = String(g || '').trim().toUpperCase();
    if (!s) return { ok: false, error: 'GSTIN is empty' };
    if (s.length !== 15) return { ok: false, error: 'GSTIN must have 15 characters' };
    if (!/^\d{2}[A-Z0-9]{10}[0-9A-Z][A-Z0-9][0-9A-Z]$/.test(s)) return { ok: false, error: 'GSTIN format is not valid' };
    const sc = s.slice(0, 2); const n = +sc;
    if (!((n >= 1 && n <= 38) || n === 97 || n === 99)) return { ok: false, error: 'GSTIN state code ' + sc + ' is not valid' };
    if (gstinCheckChar(s.slice(0, 14)) !== s[14]) return { ok: false, error: 'GSTIN check digit does not match (typing error?)' };
    return { ok: true, gstin: s, stateCode: sc, pan: s.slice(2, 12) };
  }

  // ---------------------------------------------------------------- units (UQC)
  const UQC = ['BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM', 'CMS', 'CTN', 'DOZ', 'DRM', 'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME',
    'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS', 'PRS', 'QTL', 'ROL', 'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS'];
  const UQC_GUESS = { nos: 'NOS', no: 'NOS', number: 'NOS', numbers: 'NOS', pcs: 'PCS', pc: 'PCS', piece: 'PCS', pieces: 'PCS', kg: 'KGS', kgs: 'KGS', kilogram: 'KGS',
    kilograms: 'KGS', g: 'GMS', gm: 'GMS', gms: 'GMS', gram: 'GMS', grams: 'GMS', ltr: 'LTR', ltrs: 'LTR', l: 'LTR', litre: 'LTR', litres: 'LTR', liter: 'LTR',
    ml: 'MLT', mtr: 'MTR', mtrs: 'MTR', m: 'MTR', metre: 'MTR', meter: 'MTR', box: 'BOX', boxes: 'BOX', doz: 'DOZ', dozen: 'DOZ', set: 'SET', sets: 'SET',
    bag: 'BAG', bags: 'BAG', btl: 'BTL', bottle: 'BTL', bottles: 'BTL', pac: 'PAC', pack: 'PAC', packs: 'PAC', pkt: 'PAC', ton: 'TON', tons: 'TON', tonne: 'TON',
    mt: 'MTS', qtl: 'QTL', quintal: 'QTL', sqft: 'SQF', sqm: 'SQM', ctn: 'CTN', carton: 'CTN', cartons: 'CTN', roll: 'ROL', rolls: 'ROL', pair: 'PRS', pairs: 'PRS',
    can: 'CAN', drum: 'DRM', unit: 'UNT', units: 'UNT', cm: 'CMS', km: 'KME', bundle: 'BDL', bundles: 'BDL', tube: 'TUB', tubes: 'TUB' };
  B.uqcOf = function (unitId) {
    let u = this.unit && this.unit(unitId); if (!u) return 'OTH';
    if (u.compound) u = this.unit(u.firstId) || u;
    if (u.uqc && UQC.includes(u.uqc)) return u.uqc;
    return UQC_GUESS[String(u.symbol || '').toLowerCase().replace(/[^a-z]/g, '')] || 'OTH';
  };

  // ---------------------------------------------------------------- helpers
  const half = x => Math.sign(x) * Math.round(Math.abs(x));
  const pct = (amt, bp) => half(amt * bp / 10000);
  const z4 = () => ({ i: 0, c: 0, s: 0, cs: 0 });
  const zt = () => ({ txval: 0, i: 0, c: 0, s: 0, cs: 0 });
  function addT(a, b, k) { k = k === undefined ? 1 : k; a.txval = (a.txval || 0) + k * (b.txval || 0); a.i += k * (b.i || 0); a.c += k * (b.c || 0); a.s += k * (b.s || 0); a.cs += k * (b.cs || 0); return a; }
  function rowT(r) { return { txval: r.txval, i: r.iamt, c: r.camt, s: r.samt, cs: r.csamt }; }
  function pickHistory(hist, date) {
    let best = null;
    for (const h of hist || []) if ((h.from || '') <= date && (!best || (h.from || '') >= (best.from || ''))) best = h;
    return best;
  }
  function cleanRate(f) {
    const taxability = TAXABILITY.includes(f.taxability) ? f.taxability : 'Taxable';
    const rate = Math.round(f.rate || 0), cessRate = Math.round(f.cessRate || 0), cessPerUnit = Math.round(f.cessPerUnit || 0);
    if (rate < 0 || rate > 10000 || cessRate < 0 || cessRate > 50000 || cessPerUnit < 0) throw new LedgerError('GST rate is not valid');
    return { taxability, rate: taxability === 'Taxable' ? rate : 0, cessRate: taxability === 'Taxable' ? cessRate : 0, cessPerUnit: taxability === 'Taxable' ? cessPerUnit : 0 };
  }
  /** Checks a rate against the rules pack for a date: { ok, warn }. */
  function rateCheck(bp, date) {
    const s = RULES.slabs.find(x => x.bp === bp);
    if (!s) return { ok: true, warn: 'GST rate ' + bp / 100 + '% is not a standard slab' };
    if (s.to && date > s.to) return { ok: true, warn: s.after };
    if (s.from && date < s.from) return { ok: true, warn: s.before };
    return { ok: true };
  }
  function b2clLimit(date) { for (const r of RULES.b2cl) if (date >= r.from) return r.limit; return RULES.b2cl[RULES.b2cl.length - 1].limit; }
  const fmtDMY = iso => iso.slice(8, 10) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4);
  const fpOf = iso => iso.slice(5, 7) + iso.slice(0, 4);
  const r2 = p => Math.round(p) / 100;

  // ---------------------------------------------------------------- company GST
  B.gstOn = function () { return !!this.d.features.gst; };
  B.companyGst = function () { return this.company.gst || {}; };
  B.companyStateCode = function () { return stateCode(this.company.state); };
  B.setCompanyGst = function (g) {
    const regType = g.regType === 'Composition' ? 'Composition' : 'Regular';
    const gstin = String(g.gstin || '').trim().toUpperCase();
    if (gstin) {
      const c = checkGstin(gstin); if (!c.ok) throw new LedgerError(c.error);
      const sc = this.companyStateCode();
      if (sc && c.stateCode !== sc) throw new LedgerError('GSTIN state code ' + c.stateCode + ' does not match the company state (' + stateLabel(sc) + ')');
    }
    if (!this.companyStateCode()) throw new LedgerError('Set the company state (F3: Alter company) before enabling GST');
    this.company.gst = {
      regType, gstin, from: g.from || this.company.booksFrom, periodicity: g.periodicity === 'Quarterly' ? 'Quarterly' : 'Monthly',
      lut: !!g.lut, lutNo: String(g.lutNo || '').trim(), lutFrom: g.lutFrom || '', lutTo: g.lutTo || '', tradeName: String(g.tradeName || '').trim(),
      compRate: regType === 'Composition' ? Math.round(g.compRate || 100) : 0
    };
    this.d.features.gst = true;
    this.log('Altered', 'Company', '', 'GST details');
    return this.company.gst;
  };
  B.gstPeriod = function (date) {
    const y = +date.slice(0, 4), m = +date.slice(5, 7);
    const pad = n => String(n).padStart(2, '0');
    const last = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    if (this.companyGst().periodicity === 'Quarterly') {
      const qs = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: y + '-' + pad(qs) + '-01', to: y + '-' + pad(qs + 2) + '-' + pad(last(y, qs + 2)) };
    }
    return { from: y + '-' + pad(m) + '-01', to: y + '-' + pad(m) + '-' + pad(last(y, m)) };
  };

  // ---------------------------------------------------------------- tax ledgers
  B.taxHead = function (ledgerId) { const l = this.ledger(ledgerId); return l && l.gst && HEADS.includes(l.gst.head) ? l.gst.head : null; };
  B.gstTaxLedgers = function () {
    const out = { IGST: null, CGST: null, SGST: null, Cess: null };
    for (const l of this.d.ledgers) if (l.gst && HEADS.includes(l.gst.head) && !out[l.gst.head]) out[l.gst.head] = l.id;
    return out;
  };
  /** Creates IGST, CGST, SGST/UTGST and Cess ledgers under Duties & Taxes where missing. */
  B.ensureGstLedgers = function () {
    const dt = this.groupByName('Duties & Taxes'); if (!dt) throw new LedgerError('Group Duties & Taxes not found');
    const ut = RULES.utStates.includes(this.companyStateCode());
    const names = { IGST: 'IGST', CGST: 'CGST', SGST: ut ? 'UTGST' : 'SGST', Cess: 'GST Cess' };
    const have = this.gstTaxLedgers();
    for (const h of HEADS) {
      if (have[h]) continue;
      const ex = this.ledgerByName(names[h]);
      if (ex) { this.alterLedger(ex.id, { gst: Object.assign({}, ex.gst || {}, { head: h }) }); have[h] = ex.id; }
      else have[h] = this.createLedger({ name: names[h], groupId: dt.id, gst: { head: h } }).id;
    }
    return have;
  };

  // ---------------------------------------------------------------- GST classifications
  B.gstClass = function (id) { return (this.d.gstClasses || []).find(c => c.id === id) || null; };
  B.gstClassByName = function (name) { return (this.d.gstClasses || []).find(c => norm(c.name) === norm(name)) || null; };
  function classFields(f) {
    const r = cleanRate(f);
    const hsn = String(f.hsn || '').trim();
    if (hsn && !/^\d{4}(\d{2}){0,2}$/.test(hsn)) throw new LedgerError('HSN/SAC must be 4, 6 or 8 digits');
    return Object.assign(r, { hsn, desc: String(f.desc || '').trim(), type: f.type === 'Services' || /^99/.test(hsn) ? 'Services' : 'Goods' });
  }
  B.createGstClass = function (f) {
    if (!f.name || !f.name.trim()) throw new LedgerError('Name cannot be empty');
    if (this.gstClassByName(f.name)) throw new LedgerError('GST classification "' + f.name.trim() + '" already exists');
    this.d.gstClasses = this.d.gstClasses || [];
    const c = Object.assign({ id: this.nextId('c'), name: f.name.trim() }, classFields(f));
    this.d.gstClasses.push(c); this.log('Created', 'GST Classification', c.id, c.name); return c;
  };
  B.alterGstClass = function (id, f) {
    const c = this.gstClass(id); if (!c) throw new LedgerError('GST classification not found');
    if (f.name !== undefined) { const o = this.gstClassByName(f.name); if (o && o.id !== id) throw new LedgerError('GST classification "' + f.name.trim() + '" already exists'); c.name = f.name.trim(); }
    Object.assign(c, classFields(Object.assign({}, c, f)));
    this.log('Altered', 'GST Classification', c.id, c.name); return c;
  };
  B.deleteGstClass = function (id) {
    const c = this.gstClass(id); if (!c) throw new LedgerError('GST classification not found');
    if (this.d.items.some(i => i.gst && i.gst.classId === id) || this.d.ledgers.some(l => l.gst && l.gst.classId === id)) throw new LedgerError('GST classification is in use');
    this.d.gstClasses = this.d.gstClasses.filter(x => x.id !== id); this.log('Deleted', 'GST Classification', id, c.name);
  };
  /** Normalised GST details for a stock item: { classId, type, history:[{from, taxability, rate, cessRate, cessPerUnit}] }. */
  B.cleanItemGst = function (g) {
    if (!g) return null;
    const hist = (g.history || []).filter(h => h).map(h => Object.assign({ from: h.from || '' }, cleanRate(h))).sort((a, b) => a.from < b.from ? -1 : 1);
    const seen = new Set(); for (const h of hist) { if (seen.has(h.from)) throw new LedgerError('Two GST rates have the same applicable date'); seen.add(h.from); }
    return { classId: g.classId || null, type: g.type === 'Services' ? 'Services' : (g.type === 'Goods' ? 'Goods' : ''), history: hist };
  };
  /** Ledger GST details: tax ledgers carry { head }; sales/purchase/expense ledgers can carry rate details. */
  B.cleanLedgerGst = function (g) {
    if (!g) return null;
    const out = {};
    if (HEADS.includes(g.head)) out.head = g.head;
    if (g.taxability || g.rate || g.classId) Object.assign(out, cleanRate(g));
    if (g.classId) out.classId = g.classId;
    if (g.hsn) { const h = String(g.hsn).trim(); if (!/^\d{4}(\d{2}){0,2}$/.test(h)) throw new LedgerError('HSN/SAC must be 4, 6 or 8 digits'); out.hsn = h; }
    if (g.desc) out.desc = String(g.desc).trim();
    if (g.type) out.type = g.type === 'Services' ? 'Services' : 'Goods';
    if (g.itcIneligible) out.itcIneligible = true;
    if (g.apportion) out.apportion = true;
    if (g.rcm) out.rcm = true;
    return Object.keys(out).length ? out : null;
  };

  /** Rate details for a stock item on a date (item history, then its classification). */
  B.itemGstAt = function (itemId, date) {
    const it = this.item && this.item(itemId); if (!it) return null;
    const g = it.gst || {};
    const cls = g.classId ? this.gstClass(g.classId) : null;
    let r = pickHistory(g.history, date), src = 'item';
    if (!r && cls) { r = cls; src = 'class'; }
    if (!r) return null;
    const hsn = it.hsn || (cls && cls.hsn) || '';
    return { taxability: r.taxability || 'Taxable', rate: r.rate || 0, cessRate: r.cessRate || 0, cessPerUnit: r.cessPerUnit || 0, hsn,
      desc: (cls && cls.desc) || it.description || it.name, type: g.type || (cls && cls.type) || (/^99/.test(hsn) ? 'Services' : 'Goods'), src };
  };
  /** Rate details set on a ledger (sales/purchase/expense ledgers used in accounting invoices). */
  B.ledgerGstAt = function (ledgerId, date) {
    const l = this.ledger(ledgerId); if (!l || !l.gst || l.gst.head) return null;
    const g = l.gst; const cls = g.classId ? this.gstClass(g.classId) : null;
    const r = pickHistory(g.history, date) || cls || (g.taxability ? g : null);
    if (!r) return null;
    const hsn = g.hsn || (cls && cls.hsn) || '';
    return { taxability: r.taxability || 'Taxable', rate: r.rate || 0, cessRate: r.cessRate || 0, cessPerUnit: r.cessPerUnit || 0, hsn,
      desc: (cls && cls.desc) || g.desc || l.name, type: g.type || (cls && cls.type) || (/^99/.test(hsn) ? 'Services' : 'Goods'), src: 'ledger' };
  };

  /** Party registration details. */
  B.partyGst = function (ledgerId) {
    const l = ledgerId ? this.ledger(ledgerId) : null;
    if (!l) return { regType: 'Consumer', gstin: '', state: '', overseas: false, name: '' };
    const country = String(l.country || '').trim();
    const overseas = l.regType === 'Overseas' || (!!country && !/^india$/i.test(country));
    let regType = REG_TYPES.includes(l.regType) ? l.regType : '';
    if (overseas) regType = 'Overseas';
    if (!regType || regType === 'Unknown') regType = l.gstin ? 'Regular' : (this.isCashBank(l.id) ? 'Consumer' : 'Unregistered');
    return { regType, gstin: String(l.gstin || '').trim().toUpperCase(), state: overseas ? '96' : stateCode(l.state), overseas, name: l.mailingName || l.name, ledgerId: l.id };
  };
  const registered = p => !p.overseas && !!p.gstin && (p.regType === 'Regular' || p.regType === 'Composition' || p.regType === 'SEZ');

  // ---------------------------------------------------------------- voucher computation
  /** Taxable lines of a voucher: item lines (item invoice) or sales/purchase ledger lines (accounting invoice). */
  B.gstLines = function (v, ctx) {
    const lines = []; const issues = ctx.issues;
    const entries = (v.entries || []).filter(e => e.amount);
    const items = (v.items || []).filter(x => x.dir === 'in' || x.dir === 'out');
    const lname = id => (this.ledger(id) || {}).name || '?';
    const apportion = [];
    if (items.length) {
      for (const x of items) {
        const it = this.item(x.itemId);
        const det = this.itemGstAt(x.itemId, v.date) || (v.allocLedgerId ? this.ledgerGstAt(v.allocLedgerId, v.date) : null);
        if (!det) issues.push({ level: 'error', msg: 'GST rate details are not set for stock item ' + (it ? it.name : '?') });
        lines.push({ name: it ? it.name : '?', itemId: x.itemId, ledgerId: v.allocLedgerId || null, txval: x.amount || 0, qty: x.qty || 0, uqc: this.uqcOf(it && it.unitId), det });
      }
      for (const e of entries) {
        if (e.ledgerId === ctx.partyId || e.ledgerId === v.allocLedgerId || this.taxHead(e.ledgerId)) continue;
        const l = this.ledger(e.ledgerId); const value = -ctx.ps * e.amount;
        if (l && l.gst && l.gst.apportion) { apportion.push(value); continue; }
        const det = this.ledgerGstAt(e.ledgerId, v.date);
        if (det) lines.push({ name: l.name, ledgerId: e.ledgerId, txval: value, qty: 0, uqc: 'NA', det });
      }
    } else {
      for (const e of entries) {
        if (e.ledgerId === ctx.partyId || this.taxHead(e.ledgerId)) continue;
        const l = this.ledger(e.ledgerId); if (!l) continue;
        const value = -ctx.ps * e.amount;
        if (l.gst && l.gst.apportion) { apportion.push(value); continue; }
        const det = this.ledgerGstAt(e.ledgerId, v.date);
        const core = l.groupId && (this.isUnder(l.groupId, 'Sales Accounts') || this.isUnder(l.groupId, 'Purchase Accounts'));
        if (!det && !core) continue; // e.g. round off, discount without GST details
        if (!det) issues.push({ level: 'error', msg: 'GST rate details are not set for ledger ' + lname(e.ledgerId) });
        lines.push({ name: l.name, ledgerId: e.ledgerId, txval: value, qty: 0, uqc: det && det.type === 'Goods' ? 'OTH' : 'NA', det });
      }
    }
    // additional ledgers marked "include in assessable value": spread over the lines in proportion to value
    const extra = apportion.reduce((s, a) => s + a, 0);
    if (extra && lines.length) {
      const base = lines.reduce((s, l) => s + l.txval, 0) || 1; let left = extra;
      lines.forEach((l, i) => { const share = i === lines.length - 1 ? left : half(extra * l.txval / base); l.txval += share; left -= share; });
    }
    for (const l of lines) { if (l.det && l.det.type === 'Services') { l.uqc = 'NA'; l.qty = 0; } l.inelig = !!(l.ledgerId && (this.ledger(l.ledgerId) || {}).gst && this.ledger(l.ledgerId).gst.itcIneligible); }
    return lines;
  };

  /** Full GST picture of a voucher (null for vouchers GST does not apply to). */
  B.gstCompute = function (v) {
    if (!this.gstOn()) return null;
    const t = this.vtype(v.typeId); if (!t || !GST_BASES[t.base]) return null;
    const co = this.companyGst(); const coState = this.companyStateCode();
    const entries = (v.entries || []).filter(e => e.amount);
    const under = (id, g) => { const l = this.ledger(id); return !!(l && l.groupId && this.isUnder(l.groupId, g)); };
    const ids = [v.allocLedgerId].concat(entries.map(e => e.ledgerId)).filter(Boolean);
    let flow;
    if (ids.some(id => under(id, 'Sales Accounts'))) flow = 'out';
    else if (ids.some(id => under(id, 'Purchase Accounts'))) flow = 'in';
    else flow = (t.base === 'Sales' || t.base === 'Credit Note') ? 'out' : 'in';
    const doc = t.base === 'Credit Note' ? 'cn' : t.base === 'Debit Note' ? 'dn' : 'inv';
    const sign = flow === 'out' ? (doc === 'cn' ? -1 : 1) : (doc === 'dn' ? -1 : 1);
    let partyId = v.partyId || null;
    if (!partyId) { const pe = entries.find(e => { const l = this.ledger(e.ledgerId); return l && !this.isRevenueLedger(l) && !this.taxHead(e.ledgerId); }); partyId = pe ? pe.ledgerId : null; }
    const pEntry = entries.find(e => e.ledgerId === partyId);
    const ps = pEntry ? Math.sign(pEntry.amount) : ((t.base === 'Sales' || t.base === 'Debit Note') ? 1 : -1);
    const party = this.partyGst(partyId);
    const shipTo = v.shipToId ? this.partyGst(v.shipToId) : null;
    const posIn = v.pos ? stateCode(v.pos) : '';
    let pos, supplierState;
    if (flow === 'out') { supplierState = coState; pos = posIn || (party.overseas ? '96' : ((shipTo && shipTo.state) || party.state || coState)); }
    else { supplierState = party.overseas ? '96' : (party.state || coState); pos = posIn || coState; }
    const sez = party.regType === 'SEZ';
    const inter = supplierState !== pos || party.overseas || (flow === 'out' && sez);
    const composition = co.regType === 'Composition';
    const issues = [];
    const lines = this.gstLines(v, { partyId, ps, flow, issues });
    const base = { v: 1, flow, doc, sign, partyId, party: party.name, gstin: party.gstin, regType: party.regType, overseas: party.overseas, sez, pos, supplierState, inter };
    if (!lines.length) return Object.assign(base, { status: 'none', rows: [], computed: z4(), charged: z4(), issues, value: pEntry ? Math.abs(pEntry.amount) : 0 });

    const importServices = flow === 'in' && party.overseas && lines.every(l => l.det && l.det.type === 'Services');
    const importGoods = flow === 'in' && party.overseas && !importServices;
    const pl = partyId ? this.ledger(partyId) : null;
    const ledgerRcm = !!(pl && pl.gst && pl.gst.rcm) || lines.some(l => { const x = l.ledgerId && this.ledger(l.ledgerId); return !!(x && x.gst && x.gst.rcm); });
    const rcm = flow === 'in' && (!!v.rcm || importServices || ledgerRcm);
    const zero = flow === 'out' && (party.overseas || sez) ? (party.overseas ? (co.lut ? 'WOPAY' : 'WPAY') : (co.lut ? 'SEWOP' : 'SEWP')) : null;
    // supplies on which no tax is charged on the invoice
    const unregSupplier = flow === 'in' && !rcm && !party.overseas && (party.regType === 'Unregistered' || party.regType === 'Consumer' || party.regType === 'Composition');
    const noTaxSupply = (flow === 'out' && composition) || unregSupplier || (zero && co.lut);

    const rowsMap = new Map(); const computed = z4();
    for (const ln of lines) {
      const d = ln.det || { taxability: 'Taxable', rate: 0, cessRate: 0, cessPerUnit: 0, hsn: '', desc: ln.name, type: 'Goods' };
      const taxable = d.taxability === 'Taxable';
      const bp = taxable ? d.rate : 0;
      let i = 0, c = 0, s = 0, cs = 0;
      if (taxable && !noTaxSupply) {
        if (inter) i = pct(ln.txval, bp); else { c = pct(ln.txval, bp / 2); s = c; }
        cs = pct(ln.txval, d.cessRate || 0) + half((ln.qty || 0) * (d.cessPerUnit || 0) / 1000);
      }
      if (taxable && ln.det) { const rc = rateCheck(bp, v.date); if (rc.warn) issues.push({ level: 'warn', msg: ln.name + ': ' + rc.warn }); }
      if (taxable && ln.det && !d.hsn) issues.push({ level: 'warn', msg: 'HSN/SAC is not set for ' + ln.name });
      const key = [d.taxability, bp, d.cessRate || 0, d.hsn, ln.uqc, d.type, ln.inelig ? 1 : 0].join('|');
      let r = rowsMap.get(key);
      if (!r) { r = { taxability: d.taxability, bp, rt: bp / 100, cessRate: d.cessRate || 0, hsn: d.hsn || '', desc: d.desc || ln.name, uqc: ln.uqc, type: d.type, inelig: !!ln.inelig, qty: 0, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 }; rowsMap.set(key, r); }
      r.qty += ln.qty || 0; r.txval += ln.txval; r.iamt += i; r.camt += c; r.samt += s; r.csamt += cs;
      computed.i += i; computed.c += c; computed.s += s; computed.cs += cs;
    }
    const rows = [...rowsMap.values()];
    const charged = z4();
    for (const e of entries) { const h = this.taxHead(e.ledgerId); if (h) charged[HKEY[h]] += -ps * e.amount; }

    // what the invoice itself should carry
    let expected = Object.assign({}, computed);
    if (rcm) expected = z4();
    if (importGoods && !charged.i && !charged.cs) {
      expected = z4();
      if (computed.i) issues.push({ level: 'warn', msg: 'IGST on imported goods is not booked in this voucher (no input credit is counted)' });
      rows.forEach(r => { r.iamt = 0; r.camt = 0; r.samt = 0; r.csamt = 0; });
    }
    const names = { i: 'IGST', c: 'CGST', s: this.companyStateIsUT() ? 'UTGST' : 'SGST', cs: 'Cess' };
    for (const k of ['i', 'c', 's', 'cs']) {
      const diff = charged[k] - expected[k];
      if (!diff) continue;
      if (Math.abs(diff) > RULES.tolerance || rcm || !charged[k] || !expected[k]) {
        issues.push({ level: 'error', msg: rcm ? names[k] + ' is charged on a reverse charge purchase (the recipient pays it; remove the tax ledger)'
          : !charged[k] ? names[k] + ' of ' + LK.fmtAmount(expected[k]) + ' is not charged (tax ledger missing)'
          : !expected[k] ? names[k] + ' should not be charged on this voucher' + (k === 'i' ? ' (intra-state supply)' : k === 'cs' ? '' : ' (inter-state supply)')
          : names[k] + ' charged ' + LK.fmtAmount(charged[k]) + ' does not match the computed ' + LK.fmtAmount(expected[k]) });
      } else {
        // small rounding difference: follow the books
        const fld = { i: 'iamt', c: 'camt', s: 'samt', cs: 'csamt' }[k];
        const target = rows.filter(r => r[fld]).sort((a, b) => b.txval - a.txval)[0] || rows[0];
        if (target) target[fld] += diff;
      }
    }
    if (flow === 'out' && (party.regType === 'Regular' || party.regType === 'Composition' || sez) && !party.gstin) issues.push({ level: 'error', msg: 'GSTIN/UIN of ' + party.name + ' is not set (registration type ' + party.regType + ')' });
    if (party.gstin) {
      const g = checkGstin(party.gstin);
      if (!g.ok) issues.push({ level: 'error', msg: 'GSTIN of ' + party.name + ': ' + g.error });
      else if (party.state && party.state !== g.stateCode && !party.overseas) issues.push({ level: 'warn', msg: 'State of ' + party.name + ' does not match the GSTIN state code ' + g.stateCode });
    }
    if (!STATE_NAME[pos] && pos !== '25' && pos !== '28') issues.push({ level: 'error', msg: 'Place of supply is not set or not valid' });
    if (!coState) issues.push({ level: 'error', msg: 'Company state is not set' });
    const value = pEntry ? Math.abs(pEntry.amount) : rows.reduce((s, r) => s + r.txval + r.iamt + r.camt + r.samt + r.csamt, 0);
    const itc = flow === 'in' && !composition && (rcm || charged.i || charged.c || charged.s || charged.cs) ? true : false;
    return Object.assign(base, { status: issues.some(x => x.level === 'error') ? 'uncertain' : 'ok', rcm, zero, importGoods, importServices,
      composition, unregSupplier, rows, computed, charged, expected, value, itc, issues });
  };
  B.companyStateIsUT = function () { return RULES.utStates.includes(this.companyStateCode()); };
  B.gstSnapshot = function (v) { try { return this.gstCompute(v); } catch (e) { return null; } };
  /** Stored snapshot (what was computed when the voucher was saved), or a fresh computation for vouchers saved before GST was enabled. */
  B.gstInfo = function (v) { return (v.gst && v.gst.v) ? v.gst : this.gstCompute(v); };
  B.refreshGst = function (ids) {
    let n = 0;
    for (const v of this.d.vouchers) { if (ids && !ids.includes(v.id)) continue; const g = this.gstCompute(v); if (g || v.gst) { v.gst = g; n++; } }
    if (n) this.log('Altered', 'Voucher', '', 'GST details recomputed for ' + n + ' voucher(s)');
    return n;
  };
  /** Tax lines an invoice should carry, for auto-filling tax ledgers during entry. */
  B.gstAutoTax = function (v) {
    const g = this.gstCompute(v); if (!g || g.status === 'none') return null;
    const exp = g.expected || z4();
    return { inter: g.inter, rcm: g.rcm, zero: g.zero, amounts: { IGST: exp.i, CGST: exp.c, SGST: exp.s, Cess: exp.cs }, info: g };
  };

  // ---------------------------------------------------------------- returns: common
  B.gstVouchers = function (from, to) {
    const out = [];
    for (const v of this.sortedVouchers()) {
      if (v.date < from || v.date > to) continue;
      out.push({ v, t: this.vtype(v.typeId), g: this.counts(v) ? this.gstInfo(v) : null });
    }
    return out;
  };
  /** Document number used on GST returns, e-invoices and e-way bills. Custom voucher types get their abbreviation as a prefix (e.g. "RET/12") so numbers stay unique. */
  B.gstDocNo = function (v) {
    const t = this.vtype(v.typeId); const n = String(v.number || '');
    if (!t || t.predefined) return n;
    const p = String(t.abbr || t.name).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    return p ? p + '/' + n : n;
  };
  function rateGroups(rows) {
    const m = new Map();
    for (const r of rows) {
      if (r.taxability !== 'Taxable') continue;
      const k = r.rt + '|' + r.cessRate;
      const x = m.get(k) || { rt: r.rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
      x.txval += r.txval; x.iamt += r.iamt; x.camt += r.camt; x.samt += r.samt; x.csamt += r.csamt; m.set(k, x);
    }
    return [...m.values()].sort((a, b) => a.rt - b.rt);
  }
  const sumRows = rows => rows.reduce((t, r) => addT(t, rowT(r)), zt());

  const SECTION_LABELS = {
    b2b: 'B2B Invoices - 4A, 4B, 4C, 6B, 6C', b2cl: 'B2C (Large) Invoices - 5A, 5B', b2cs: 'B2C (Small) Invoices - 7',
    cdnr: 'Credit/Debit Notes (Registered) - 9B', cdnur: 'Credit/Debit Notes (Unregistered) - 9B', exp: 'Exports Invoices - 6A',
    nil: 'Nil Rated Invoices - 8A, 8B, 8C, 8D'
  };

  // ---------------------------------------------------------------- GSTR-1
  B.gstr1 = function (from, to) {
    const co = this.companyGst(); const coState = this.companyStateCode();
    const res = { from, to, fp: fpOf(to), gstin: co.gstin || '', counts: { total: 0, included: 0, notRelevant: 0, uncertain: 0 }, sections: {}, uncertain: [],
      b2cs: new Map(), nil: {}, hsn: { b2b: new Map(), b2c: new Map() }, docs: [], warnings: [] };
    for (const k of Object.keys(SECTION_LABELS)) res.sections[k] = { key: k, label: SECTION_LABELS[k], count: 0, tot: zt(), value: 0, list: [] };
    if (!co.gstin) res.warnings.push('Company GSTIN is not set (F11: GST Details)');
    if (co.regType === 'Composition') res.warnings.push('Composition taxpayers file CMP-08/GSTR-4 instead of GSTR-1');
    for (const s of ['INTRB2B', 'INTRAB2B', 'INTRB2C', 'INTRAB2C']) res.nil[s] = { nil: 0, expt: 0, ngsup: 0 };
    const docSeries = new Map();
    const list = this.gstVouchers(from, to);
    for (const { v, t, g } of list) {
      res.counts.total++;
      // document summary: every outward invoice/note issued, cancelled ones included
      const gg = v.gst && v.gst.v ? v.gst : g;
      if (gg && gg.flow === 'out' || (!gg && v.cancelled && (t.base === 'Sales' || t.base === 'Credit Note'))) {
        const dn = (gg ? gg.doc : (t.base === 'Credit Note' ? 'cn' : 'inv'));
        const docNum = dn === 'cn' ? 5 : dn === 'dn' ? 4 : 1;
        const key = docNum + '|' + t.id;
        const d = docSeries.get(key) || { docNum, typeName: t.name, nums: [], cancel: 0 };
        d.nums.push(v.number); if (v.cancelled) d.cancel++; docSeries.set(key, d);
      }
      if (!g || g.flow !== 'out' || g.status === 'none') { res.counts.notRelevant++; continue; }
      if (g.status === 'uncertain') { res.counts.uncertain++; res.uncertain.push({ id: v.id, date: v.date, type: t.name, no: this.gstDocNo(v), party: g.party, value: g.value, issues: g.issues.filter(x => x.level === 'error') }); continue; }
      res.counts.included++;
      const reg = registered(g) && !g.overseas;
      const taxableRows = g.rows.filter(r => r.taxability === 'Taxable');
      const nilRows = g.rows.filter(r => r.taxability !== 'Taxable');
      // nil / exempt / non-GST outward supplies (table 8)
      if (nilRows.length) {
        const st = (g.inter ? 'INTR' : 'INTRA') + (reg ? 'B2B' : 'B2C');
        for (const r of nilRows) { const f = r.taxability === 'Nil Rated' ? 'nil' : r.taxability === 'Exempt' ? 'expt' : 'ngsup'; res.nil[st][f] += g.sign * r.txval; }
        const s = res.sections.nil; s.count++; s.tot.txval += g.sign * nilRows.reduce((a, r) => a + r.txval, 0); s.list.push({ id: v.id, date: v.date, no: this.gstDocNo(v), party: g.party, value: g.sign * g.value });
      }
      // HSN summary (table 12): all rows, B2B and B2C split
      for (const r of g.rows) {
        const m = reg ? res.hsn.b2b : res.hsn.b2c;
        const uqc = r.type === 'Services' ? 'NA' : r.uqc;
        const k = (r.hsn || '-') + '|' + uqc + '|' + r.rt;
        const x = m.get(k) || { hsn: r.hsn, desc: r.desc, uqc, rt: r.rt, qty: 0, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        x.qty += g.sign * (uqc === 'NA' ? 0 : r.qty); x.txval += g.sign * r.txval; x.iamt += g.sign * r.iamt; x.camt += g.sign * r.camt; x.samt += g.sign * r.samt; x.csamt += g.sign * r.csamt;
        m.set(k, x);
      }
      if (!taxableRows.length) continue;
      const groups = rateGroups(taxableRows);
      const tot = sumRows(taxableRows);
      const rec = { id: v.id, date: v.date, no: this.gstDocNo(v), party: g.party, gstin: g.gstin, pos: g.pos, inter: g.inter, value: g.value, groups, tot, sign: g.sign, doc: g.doc, zero: g.zero, regType: g.regType };
      let sec;
      if (g.doc === 'inv') {
        if (reg) { sec = 'b2b'; rec.invTyp = g.sez ? (g.zero === 'SEWOP' ? 'SEWOP' : 'SEWP') : 'R'; }
        else if (g.overseas) { sec = 'exp'; rec.expTyp = g.zero || 'WPAY'; }
        else if (g.inter && g.value > b2clLimit(v.date)) sec = 'b2cl';
        else sec = 'b2cs';
      } else {
        rec.ntty = g.doc === 'cn' ? 'C' : 'D';
        if (reg) { sec = 'cdnr'; rec.invTyp = g.sez ? (g.zero === 'SEWOP' ? 'SEWOP' : 'SEWP') : 'R'; }
        else if (g.overseas) { sec = 'cdnur'; rec.typ = g.zero === 'WOPAY' ? 'EXPWOP' : 'EXPWP'; }
        else if (g.inter && g.value > b2clLimit(v.date)) { sec = 'cdnur'; rec.typ = 'B2CL'; }
        else sec = 'b2cs';
      }
      const s = res.sections[sec];
      s.count++; addT(s.tot, tot, g.sign); s.value += g.sign * g.value; s.list.push(rec);
      if (sec === 'b2cs') {
        for (const gr of groups) {
          const pos = g.pos || coState;
          const k = (g.inter ? 'INTER' : 'INTRA') + '|' + pos + '|' + gr.rt;
          const x = res.b2cs.get(k) || { sply_ty: g.inter ? 'INTER' : 'INTRA', pos, rt: gr.rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
          x.txval += g.sign * gr.txval; x.iamt += g.sign * gr.iamt; x.camt += g.sign * gr.camt; x.samt += g.sign * gr.samt; x.csamt += g.sign * gr.csamt;
          res.b2cs.set(k, x);
        }
      }
    }
    res.b2cs = [...res.b2cs.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.rt - b.rt);
    res.hsn.b2b = [...res.hsn.b2b.values()].sort((a, b) => (a.hsn || '').localeCompare(b.hsn || '') || a.rt - b.rt);
    res.hsn.b2c = [...res.hsn.b2c.values()].sort((a, b) => (a.hsn || '').localeCompare(b.hsn || '') || a.rt - b.rt);
    const docLabels = { 1: 'Invoices for outward supply', 4: 'Debit Note', 5: 'Credit Note' };
    for (const d of [...docSeries.values()].sort((a, b) => a.docNum - b.docNum)) {
      const nums = d.nums.slice().sort((a, b) => a - b);
      res.docs.push({ docNum: d.docNum, label: docLabels[d.docNum], typeName: d.typeName, from: String(nums[0]), to: String(nums[nums.length - 1]), total: nums.length, cancel: d.cancel, net: nums.length - d.cancel });
    }
    // summary rows in the order TallyPrime shows them
    res.summary = ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur', 'exp', 'nil'].map(k => {
      const s = res.sections[k];
      const value = k === 'nil' ? s.tot.txval : k === 'b2cs' ? s.list.reduce((a, r) => a + r.sign * r.value, 0) : s.value;
      return { key: k, label: s.label, count: s.count, txval: s.tot.txval, i: s.tot.i, c: s.tot.c, s: s.tot.s, cs: s.tot.cs, tax: s.tot.i + s.tot.c + s.tot.s + s.tot.cs, value };
    });
    res.total = res.summary.reduce((t, r) => { t.txval += r.txval; t.i += r.i; t.c += r.c; t.s += r.s; t.cs += r.cs; t.tax += r.tax; t.value += r.value; return t; }, { txval: 0, i: 0, c: 0, s: 0, cs: 0, tax: 0, value: 0 });
    return res;
  };

  function itmDet(gr, inter) {
    const d = { rt: gr.rt, txval: r2(gr.txval) };
    if (inter) d.iamt = r2(gr.iamt); else { d.camt = r2(gr.camt); d.samt = r2(gr.samt); }
    d.csamt = r2(gr.csamt);
    return d;
  }
  /** GSTR-1 JSON in the layout the GST offline tool imports. */
  B.gstr1Json = function (res) {
    res = res || this.gstr1.apply(this, arguments);
    const j = { gstin: res.gstin, fp: res.fp, version: 'GST3.2.2', hash: 'hash' };
    const sec = k => res.sections[k].list;
    const byCtin = new Map();
    for (const r of sec('b2b')) {
      if (!byCtin.has(r.gstin)) byCtin.set(r.gstin, []);
      byCtin.get(r.gstin).push({ inum: r.no, idt: fmtDMY(r.date), val: r2(r.value), pos: r.pos, rchrg: 'N', inv_typ: r.invTyp,
        itms: r.groups.map((gr, i) => ({ num: i + 1, itm_det: itmDet(gr, r.inter) })) });
    }
    if (byCtin.size) j.b2b = [...byCtin].map(([ctin, inv]) => ({ ctin, inv }));
    const byPos = new Map();
    for (const r of sec('b2cl')) {
      if (!byPos.has(r.pos)) byPos.set(r.pos, []);
      byPos.get(r.pos).push({ inum: r.no, idt: fmtDMY(r.date), val: r2(r.value), itms: r.groups.map((gr, i) => ({ num: i + 1, itm_det: itmDet(gr, true) })) });
    }
    if (byPos.size) j.b2cl = [...byPos].map(([pos, inv]) => ({ pos, inv }));
    if (res.b2cs.length) j.b2cs = res.b2cs.map(x => {
      const o = { sply_ty: x.sply_ty, pos: x.pos, typ: 'OE', rt: x.rt, txval: r2(x.txval) };
      if (x.sply_ty === 'INTER') o.iamt = r2(x.iamt); else { o.camt = r2(x.camt); o.samt = r2(x.samt); }
      o.csamt = r2(x.csamt); return o;
    });
    const exp = { WPAY: [], WOPAY: [] };
    for (const r of sec('exp')) exp[r.expTyp === 'WOPAY' ? 'WOPAY' : 'WPAY'].push({ inum: r.no, idt: fmtDMY(r.date), val: r2(r.value),
      itms: r.groups.map(gr => ({ txval: r2(gr.txval), rt: gr.rt, iamt: r2(gr.iamt), csamt: r2(gr.csamt) })) });
    const expOut = Object.entries(exp).filter(([, inv]) => inv.length).map(([exp_typ, inv]) => ({ exp_typ, inv }));
    if (expOut.length) j.exp = expOut;
    const cd = new Map();
    for (const r of sec('cdnr')) {
      if (!cd.has(r.gstin)) cd.set(r.gstin, []);
      cd.get(r.gstin).push({ ntty: r.ntty, nt_num: r.no, nt_dt: fmtDMY(r.date), pos: r.pos, rchrg: 'N', inv_typ: r.invTyp, val: r2(r.value),
        itms: r.groups.map((gr, i) => ({ num: i + 1, itm_det: itmDet(gr, r.inter) })) });
    }
    if (cd.size) j.cdnr = [...cd].map(([ctin, nt]) => ({ ctin, nt }));
    if (sec('cdnur').length) j.cdnur = sec('cdnur').map(r => {
      const o = { typ: r.typ, ntty: r.ntty, nt_num: r.no, nt_dt: fmtDMY(r.date), val: r2(r.value), itms: r.groups.map((gr, i) => ({ num: i + 1, itm_det: itmDet(gr, true) })) };
      if (r.typ === 'B2CL') o.pos = r.pos;
      return o;
    });
    const nilInv = Object.entries(res.nil).filter(([, x]) => x.nil || x.expt || x.ngsup).map(([sply_ty, x]) => ({ sply_ty, expt_amt: r2(x.expt), nil_amt: r2(x.nil), ngsup_amt: r2(x.ngsup) }));
    if (nilInv.length) j.nil = { inv: nilInv };
    const hsnRow = (x, i) => {
      const o = { num: i + 1, hsn_sc: x.hsn || '', desc: (x.desc || '').slice(0, 30), user_desc: (x.desc || '').slice(0, 30), uqc: x.uqc, qty: x.uqc === 'NA' ? 0 : Math.round(x.qty) / 1000,
        rt: x.rt, txval: r2(x.txval), iamt: r2(x.iamt), camt: r2(x.camt), samt: r2(x.samt), csamt: r2(x.csamt) };
      return o;
    };
    if (res.hsn.b2b.length || res.hsn.b2c.length) j.hsn = { hsn_b2b: res.hsn.b2b.map(hsnRow), hsn_b2c: res.hsn.b2c.map(hsnRow) };
    if (res.docs.length) {
      const by = new Map();
      for (const d of res.docs) { if (!by.has(d.docNum)) by.set(d.docNum, []); by.get(d.docNum).push(d); }
      j.doc_issue = { doc_det: [...by].map(([doc_num, list]) => ({ doc_num, docs: list.map((d, i) => ({ num: i + 1, from: d.from, to: d.to, totnum: d.total, cancel: d.cancel, net_issue: d.net })) })) };
    }
    return j;
  };

  // ---------------------------------------------------------------- GSTR-3B
  function setOff(liab, cred) {
    const L = Object.assign({}, liab), C = Object.assign({}, cred);
    const paid = { i: { i: 0, c: 0, s: 0 }, c: { i: 0, c: 0 }, s: { i: 0, s: 0 }, cs: { cs: 0 } };
    const use = (f, t, cap) => { const x = Math.max(0, Math.min(C[f], L[t], cap === undefined ? Infinity : cap)); if (x > 0) { C[f] -= x; L[t] -= x; paid[f][t] += x; } };
    use('i', 'i');
    // IGST credit next covers what CGST/SGST credit cannot, then anything left (it must be used up before CGST/SGST credit)
    use('i', 'c', Math.max(0, L.c - C.c)); use('i', 's', Math.max(0, L.s - C.s));
    use('i', 'c'); use('i', 's');
    use('c', 'c'); use('s', 's');
    use('c', 'i'); use('s', 'i');
    use('cs', 'cs');
    return { paid, cash: L, carry: C };
  }
  B.gstr3b = function (from, to) {
    const co = this.companyGst();
    const T = () => zt();
    const res = { from, to, fp: fpOf(to), gstin: co.gstin || '', counts: { total: 0, included: 0, notRelevant: 0, uncertain: 0 }, uncertain: [], warnings: [],
      t31: { a: T(), b: T(), c: T(), d: T(), e: T() }, t32: { unreg: new Map(), comp: new Map() },
      t4: { a1: T(), a2: T(), a3: T(), a4: T(), a5: T(), b1: T(), b2: T(), d1: T(), d2: T() }, t5: { gst: { inter: 0, intra: 0 }, nongst: { inter: 0, intra: 0 } } };
    if (!co.gstin) res.warnings.push('Company GSTIN is not set (F11: GST Details)');
    if (co.regType === 'Composition') res.warnings.push('Composition taxpayers file CMP-08 and GSTR-4 instead of GSTR-3B');
    for (const { v, t, g } of this.gstVouchers(from, to)) {
      res.counts.total++;
      if (!g || g.status === 'none') { res.counts.notRelevant++; continue; }
      if (g.status === 'uncertain') { res.counts.uncertain++; res.uncertain.push({ id: v.id, date: v.date, type: t.name, no: this.gstDocNo(v), party: g.party, value: g.value, issues: g.issues.filter(x => x.level === 'error') }); continue; }
      res.counts.included++;
      const k = g.sign;
      for (const r of g.rows) {
        const rt = rowT(r);
        if (g.flow === 'out') {
          if (r.taxability === 'Taxable') {
            if (g.zero) addT(res.t31.b, rt, k);
            else {
              addT(res.t31.a, rt, k);
              if (g.inter && !registered(g) && !g.overseas) {
                const m = g.regType === 'Composition' ? res.t32.comp : res.t32.unreg;
                const x = m.get(g.pos) || { pos: g.pos, txval: 0, iamt: 0 }; x.txval += k * r.txval; x.iamt += k * r.iamt; m.set(g.pos, x);
              }
            }
          } else if (r.taxability === 'Non-GST') res.t31.e.txval += k * r.txval;
          else res.t31.c.txval += k * r.txval;
        } else {
          if (r.taxability === 'Non-GST') { res.t5.nongst[g.inter ? 'inter' : 'intra'] += k * r.txval; continue; }
          if (r.taxability !== 'Taxable' || g.regType === 'Composition') { res.t5.gst[g.inter ? 'inter' : 'intra'] += k * r.txval; continue; }
          if (g.rcm) addT(res.t31.d, rt, k);
          if (!g.itc) continue;
          const credit = { txval: 0, i: r.iamt, c: r.camt, s: r.samt, cs: r.csamt };
          const slot = g.rcm ? (g.importServices ? 'a2' : 'a3') : (g.importGoods ? 'a1' : 'a5');
          addT(res.t4[slot], credit, k);
          if (r.inelig) addT(res.t4.b1, credit, k);
        }
      }
    }
    const t4 = res.t4;
    const avail = ['a1', 'a2', 'a3', 'a4', 'a5'].reduce((s, x) => addT(s, t4[x]), zt());
    const rev = addT(addT(zt(), t4.b1), t4.b2);
    t4.c = addT(addT(zt(), avail), rev, -1);
    res.t32.unreg = [...res.t32.unreg.values()].sort((a, b) => a.pos.localeCompare(b.pos));
    res.t32.comp = [...res.t32.comp.values()].sort((a, b) => a.pos.localeCompare(b.pos));
    // 6.1 payment of tax: forward charge set off against credit; reverse charge is paid in cash
    const fwd = addT(addT(zt(), res.t31.a), res.t31.b);
    const liab = { i: Math.max(0, fwd.i), c: Math.max(0, fwd.c), s: Math.max(0, fwd.s), cs: Math.max(0, fwd.cs) };
    const cred = { i: Math.max(0, t4.c.i), c: Math.max(0, t4.c.c), s: Math.max(0, t4.c.s), cs: Math.max(0, t4.c.cs) };
    const so = setOff(liab, cred);
    res.t61 = { liab, credit: cred, paid: so.paid, cash: so.cash, carry: so.carry, rcm: { i: res.t31.d.i, c: res.t31.d.c, s: res.t31.d.s, cs: res.t31.d.cs } };
    res.t61.cashTotal = so.cash.i + so.cash.c + so.cash.s + so.cash.cs + res.t61.rcm.i + res.t61.rcm.c + res.t61.rcm.s + res.t61.rcm.cs;
    return res;
  };
  B.gstr3bJson = function (res) {
    res = res || this.gstr3b.apply(this, arguments);
    const amt = (x, keys) => { const o = {}; if (keys.includes('txval')) o.txval = r2(x.txval); for (const [k, f] of [['iamt', 'i'], ['camt', 'c'], ['samt', 's'], ['csamt', 'cs']]) if (keys.includes(k)) o[k] = r2(x[f]); return o; };
    const all = ['txval', 'iamt', 'camt', 'samt', 'csamt'], tax = ['iamt', 'camt', 'samt', 'csamt'];
    const t4 = res.t4;
    return {
      gstin: res.gstin, ret_period: res.fp,
      sup_details: {
        osup_det: amt(res.t31.a, all), osup_zero: amt(res.t31.b, ['txval', 'iamt', 'csamt']), osup_nil_exmp: amt(res.t31.c, ['txval']),
        isup_rev: amt(res.t31.d, all), osup_nongst: amt(res.t31.e, ['txval'])
      },
      eco_dtls: { eco_sup: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 }, eco_reg_sup: { txval: 0 } },
      inter_sup: {
        unreg_details: res.t32.unreg.map(x => ({ pos: x.pos, txval: r2(x.txval), iamt: r2(x.iamt) })),
        comp_details: res.t32.comp.map(x => ({ pos: x.pos, txval: r2(x.txval), iamt: r2(x.iamt) })), uin_details: []
      },
      itc_elg: {
        itc_avl: [['IMPG', 'a1'], ['IMPS', 'a2'], ['ISRC', 'a3'], ['ISD', 'a4'], ['OTH', 'a5']].map(([ty, k]) => Object.assign({ ty }, amt(t4[k], tax))),
        itc_rev: [['RUL', 'b1'], ['OTH', 'b2']].map(([ty, k]) => Object.assign({ ty }, amt(t4[k], tax))),
        itc_net: amt(t4.c, tax),
        itc_inelg: [['RUL', 'd1'], ['OTH', 'd2']].map(([ty, k]) => Object.assign({ ty }, amt(t4[k], tax)))
      },
      inward_sup: { isup_details: [{ ty: 'GST', inter: r2(res.t5.gst.inter), intra: r2(res.t5.gst.intra) }, { ty: 'NONGST', inter: r2(res.t5.nongst.inter), intra: r2(res.t5.nongst.intra) }] },
      intr_ltfee: { intr_details: { iamt: 0, camt: 0, samt: 0, csamt: 0 } }
    };
  };

  /** HSN/SAC-wise summary of outward (or inward) supplies for a period. */
  B.hsnSummary = function (from, to, flow) {
    const m = new Map();
    for (const { g } of this.gstVouchers(from, to)) {
      if (!g || g.status !== 'ok' || g.flow !== (flow || 'out')) continue;
      for (const r of g.rows) {
        const uqc = r.type === 'Services' ? 'NA' : r.uqc;
        const k = (r.hsn || '-') + '|' + uqc + '|' + r.rt;
        const x = m.get(k) || { hsn: r.hsn, desc: r.desc, uqc, rt: r.rt, qty: 0, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        x.qty += g.sign * (uqc === 'NA' ? 0 : r.qty); x.txval += g.sign * r.txval; x.iamt += g.sign * r.iamt; x.camt += g.sign * r.camt; x.samt += g.sign * r.samt; x.csamt += g.sign * r.csamt;
        m.set(k, x);
      }
    }
    return [...m.values()].sort((a, b) => (a.hsn || '').localeCompare(b.hsn || '') || a.rt - b.rt);
  };

  // ---------------------------------------------------------------- Tally XML: GST details on masters and vouchers
  const TALLY_HEAD = { 'integrated tax': 'IGST', igst: 'IGST', 'central tax': 'CGST', cgst: 'CGST', 'state tax': 'SGST', 'ut tax': 'SGST', sgst: 'SGST', utgst: 'SGST', 'state/ut tax': 'SGST', cess: 'Cess' };
  const TALLY_REG = { regular: 'Regular', composition: 'Composition', consumer: 'Consumer', unregistered: 'Unregistered', 'unregistered/consumer': 'Unregistered', unknown: 'Unknown', overseas: 'Overseas', sez: 'SEZ', 'special economic zone': 'SEZ' };
  function tallyGstDetails(X, n) {
    const list = X.xmlFindAll(n, 'GSTDETAILS.LIST');
    const hist = [];
    let hsn = '';
    for (const g of list) {
      const from = X.xmlText(g, 'APPLICABLEFROM');
      const tax = X.xmlText(g, 'TAXABILITY');
      hsn = hsn || X.xmlText(g, 'HSNCODE');
      let rate = 0, cess = 0;
      for (const r of X.xmlFindAll(g, 'RATEDETAILS.LIST')) {
        const head = (X.xmlText(r, 'GSTRATEDUTYHEAD') || '').toLowerCase();
        const val = X.xmlNum(X.xmlText(r, 'GSTRATE'));
        if (head === 'igst' || head === 'integrated tax') rate = Math.round(val * 100);
        else if (head === 'cess' || head === 'cess on qty') cess = Math.round(val * 100);
      }
      if (!tax && !rate) continue;
      const taxability = /exempt/i.test(tax) ? 'Exempt' : /nil/i.test(tax) ? 'Nil Rated' : /non/i.test(tax) ? 'Non-GST' : 'Taxable';
      hist.push({ from: /^\d{8}$/.test(from) ? from.slice(0, 4) + '-' + from.slice(4, 6) + '-' + from.slice(6, 8) : '', taxability, rate, cessRate: cess });
    }
    if (!hsn) { const h = X.xmlFindAll(n, 'HSNDETAILS.LIST')[0]; if (h) hsn = X.xmlText(h, 'HSNCODE'); }
    return { hist, hsn: /^\d{4,8}$/.test(hsn) ? hsn : '' };
  }
  const prevMasters = LK.HOOKS.xmlMasters;
  LK.HOOKS.xmlMasters = function (books, doc, sum, X) {
    if (prevMasters) prevMasters(books, doc, sum, X);
    let gstSeen = false;
    for (const n of X.xmlFindAll(doc, 'LEDGER')) {
      const l = books.ledgerByName(X.nameOf(n)); if (!l) continue;
      const patch = {};
      const head = TALLY_HEAD[(X.xmlText(n, 'GSTDUTYHEAD') || '').toLowerCase()];
      if (head && /gst/i.test(X.xmlText(n, 'TAXTYPE') || 'GST')) { patch.gst = { head }; gstSeen = true; }
      const reg = TALLY_REG[(X.xmlText(n, 'GSTREGISTRATIONTYPE') || '').toLowerCase()];
      if (reg) patch.regType = reg;
      const country = X.xmlText(n, 'COUNTRYOFRESIDENCE') || X.xmlText(n, 'COUNTRYNAME');
      if (country) patch.country = country;
      if (!head) {
        const d = tallyGstDetails(X, n);
        if (d.hist.length) { const last = d.hist[d.hist.length - 1]; patch.gst = Object.assign({}, last, { hsn: d.hsn }); delete patch.gst.from; gstSeen = true; }
      }
      if (Object.keys(patch).length) { try { books.alterLedger(l.id, patch); } catch (e) { sum.skipped.push('Ledger "' + l.name + '" GST details: ' + e.message); } }
    }
    for (const n of X.xmlFindAll(doc, 'STOCKITEM')) {
      const it = books.itemByName && books.itemByName(X.nameOf(n)); if (!it) continue;
      const d = tallyGstDetails(X, n);
      if (!d.hist.length && !d.hsn) continue;
      try { books.alterItem(it.id, Object.assign({ gst: { history: d.hist } }, d.hsn ? { hsn: d.hsn } : {})); gstSeen = true; }
      catch (e) { sum.skipped.push('Stock item "' + it.name + '" GST details: ' + e.message); }
    }
    if (gstSeen) sum.gst = true;
  };
  const prevVoucher = LK.HOOKS.xmlVoucherItems;
  LK.HOOKS.xmlVoucherItems = function (books, n, t, X) {
    const r = prevVoucher ? prevVoucher(books, n, t, X) : null;
    const pos = X.xmlText(n, 'PLACEOFSUPPLY');
    const rcm = X.yes(X.xmlText(n, 'ISREVERSECHARGEAPPLICABLE'));
    if (!pos && !rcm) return r;
    const out = r || { items: [] };
    if (pos && stateCode(pos)) out.pos = stateCode(pos);
    if (rcm) out.rcm = true;
    return out;
  };

  // ---------------------------------------------------------------- amount in words (Indian numbering)
  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function below100(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); }
  function below1000(n) { const h = Math.floor(n / 100), r = n % 100; return (h ? ONES[h] + ' Hundred' + (r ? ' ' : '') : '') + (r ? below100(r) : ''); }
  function indianWords(n) {
    if (n === 0) return 'Zero';
    const parts = [];
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh = Math.floor(n / 100000); n %= 100000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(indianWords(crore) + ' Crore');
    if (lakh) parts.push(below100(lakh) + ' Lakh');
    if (thousand) parts.push(below100(thousand) + ' Thousand');
    if (n) parts.push(below1000(n));
    return parts.join(' ');
  }
  /** "Indian Rupees One Lakh Eighteen Thousand and Fifty Paise Only" for paise amounts. */
  function amountInWords(paise, currency) {
    const neg = paise < 0; paise = Math.abs(Math.round(paise));
    const r = Math.floor(paise / 100), p = paise % 100;
    return (neg ? 'Minus ' : '') + (currency || 'Indian Rupees') + ' ' + indianWords(r) + (p ? ' and ' + below100(p) + ' Paise' : '') + ' Only';
  }

  Object.assign(LK, { amountInWords, indianWords, GST_RULES: RULES, GST_STATES: STATES, GST_TAXABILITY: TAXABILITY, GST_HEADS: HEADS, GST_REG_TYPES: REG_TYPES, GST_UQC: UQC,
    stateCode, stateLabel, checkGstin, gstinCheckChar, gstRateCheck: rateCheck, b2clLimit, gstSetOff: setOff });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
