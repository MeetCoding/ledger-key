/* LedgerKey online GST compliance (v0.8). Extends LK.Books. No DOM: runs in the app, the LAN server and Node tests.
   - e-Invoice: INV-01 JSON (schema 1.1; 1.2 from 1-Jan-2027 with RCMDOM/RCMIMP self-invoices), local IRP-style checks,
     IRN records on vouchers, 24-hour cancellation, 30-day reporting limit (AATO >= Rs 10 crore), guard against altering
   - e-Way Bill: JSON (bulk-upload format), threshold rules (incl. Kerala gold), validity by distance, Part-B, extension
     (8-hour window, 360-day cap), 24-hour cancellation, 180-day document age
   - Compliance gateway: providers (test portal / files), every call audited, offline queue with retries
   - Returns: filing status, due dates, notifications; GSTR-2B import, reconciliation and IMS actions; GSTR-9 tables
   - MSME: supplier tagging and the 15/45-day payment report (s.43B(h) IT Act 1961 / s.37(2)(g) IT Act 2025)
   Rules as researched on 6-Dec-2026; dates and limits can change by notification. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, fmtDate, addDays, norm } = LK;
  const B = LK.Books.prototype;

  // ---------------------------------------------------------------- rules
  const RULES = {
    version: 'online-2026.12',
    schema12From: '2027-01-01',            // INV-01 schema 1.2 (RCMDOM, RCMIMP)
    irnDaysLimit: 30,                      // AATO >= Rs 10 crore: IRP refuses documents older than 30 days (from 1-Apr-2025)
    irnCancelHours: 24,
    ewbThreshold: 5000000,                 // Rs 50,000 consignment value (paise)
    ewbIntra: { '10': 10000000, '23': 10000000 }, // Bihar, Madhya Pradesh: Rs 1 lakh for intra-state movement (check your state's notification)
    keralaGold: { state: '32', threshold: 100000000 }, // Kerala: intra-state movement of chapter 71 goods >= Rs 10 lakh (incl. tax), from 20-Jan-2025
    ewbDocAgeDays: 180, ewbExtendCapDays: 360, ewbExtendWindowHours: 8, ewbCancelHours: 24,
    kmPerDay: 200, odcKmPerDay: 20, maxKm: 4000,
    qrmp22: ['22', '23', '24', '25', '26', '27', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38'] // GSTR-3B quarterly due on the 22nd; others 24th
  };
  const SUP_TYPES = ['B2B', 'SEZWP', 'SEZWOP', 'EXPWP', 'EXPWOP', 'DEXP', 'RCMDOM', 'RCMIMP'];
  const CANCEL_REASONS = { 1: 'Duplicate', 2: 'Data entry mistake', 3: 'Order cancelled', 4: 'Others' };
  const EWB_CANCEL_REASONS = { 1: 'Duplicate', 2: 'Order cancelled', 3: 'Data entry mistake', 4: 'Others' };
  const EWB_EXTEND_REASONS = { 1: 'Natural calamity', 2: 'Law and order situation', 4: 'Transshipment', 5: 'Accident', 99: 'Others' };
  const PARTB_REASONS = { 1: 'Due to break down', 2: 'Due to transhipment', 3: 'Others', 4: 'First time' };
  const TRANS_MODES = { 1: 'Road', 2: 'Rail', 3: 'Air', 4: 'Ship' };

  const r2 = p => Math.round(p) / 100;                       // paise -> rupees
  const r3 = x => Math.round(x * 1000) / 1000;
  const half = x => Math.sign(x) * Math.round(Math.abs(x));
  const pct = (amt, bp) => half(amt * bp / 10000);
  const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
  const fromDmy = s => { const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(String(s || '')); return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? String(s).slice(0, 10) : ''); };
  const IST = 330 * 60000;
  const istDate = iso => new Date(Date.parse(iso) + IST).toISOString().slice(0, 10);   // calendar date in India
  const endOfIstDay = date => date + 'T23:59:59+05:30';
  const hoursBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 3600000;
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  const cleanNo = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
  const clone = o => (o === undefined || o === null) ? null : JSON.parse(JSON.stringify(o));
  function addrParts(text, fallbackLoc) {
    const parts = String(text || '').split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    const a1 = (parts[0] || fallbackLoc || 'NA').slice(0, 100);
    const a2 = parts.slice(1, -1).join(', ').slice(0, 100);
    const loc = (parts.length > 1 ? parts[parts.length - 1] : fallbackLoc || a1).slice(0, 50);
    return { a1, a2, loc };
  }

  // ---------------------------------------------------------------- settings
  const DEFAULTS = { provider: 'files', einvoice: false, einvoiceFrom: '', aato10cr: false, ewb: false, ewbIntraThreshold: '', promptAfterSave: true, defaultTransMode: '1' };
  function online(d) { d.gstOnline = d.gstOnline || {}; const o = d.gstOnline; o.settings = o.settings || {}; o.calls = o.calls || []; o.queue = o.queue || []; o.filings = o.filings || {}; o.gst2b = o.gst2b || {}; o.ims = o.ims || {}; return o; }
  B.gstOnlineSettings = function () { return Object.assign({}, DEFAULTS, (this.d.gstOnline && this.d.gstOnline.settings) || {}); };
  B.setGstOnline = function (f) {
    const s = this.gstOnlineSettings();
    if (f.provider !== undefined) { if (!['files', 'test'].includes(f.provider)) throw new LedgerError('Choose how to connect: files or test portal'); s.provider = f.provider; }
    for (const k of ['einvoice', 'aato10cr', 'ewb', 'promptAfterSave']) if (f[k] !== undefined) s[k] = !!f[k];
    if (f.einvoiceFrom !== undefined) { if (f.einvoiceFrom && !/^\d{4}-\d{2}-\d{2}$/.test(f.einvoiceFrom)) throw new LedgerError('Invalid date'); s.einvoiceFrom = f.einvoiceFrom || ''; }
    if (f.ewbIntraThreshold !== undefined) { const v = f.ewbIntraThreshold === '' || f.ewbIntraThreshold === null ? '' : Math.round(Number(f.ewbIntraThreshold)); if (v !== '' && (isNaN(v) || v < 0)) throw new LedgerError('Invalid threshold'); s.ewbIntraThreshold = v; }
    if (f.defaultTransMode !== undefined) s.defaultTransMode = TRANS_MODES[f.defaultTransMode] ? String(f.defaultTransMode) : '1';
    if ((s.einvoice || s.ewb) && !this.gstOn()) throw new LedgerError('Enable GST first (F11)');
    online(this.d).settings = s;
    this.log('Altered', 'Company', '', 'GST online settings');
    return s;
  };

  // ---------------------------------------------------------------- e-Invoice
  function partyBlock(books, ledgerId, g) {
    const l = ledgerId ? books.ledger(ledgerId) : null;
    const p = books.partyGst(ledgerId);
    const overseas = p.overseas;
    const ad = addrParts(l && l.address, l && l.state);
    return { Gstin: overseas || !p.gstin ? 'URP' : p.gstin, LglNm: (l && (l.mailingName || l.name) || 'NA').slice(0, 100), TrdNm: (l && l.name || '').slice(0, 100) || undefined,
      Addr1: ad.a1, Addr2: ad.a2 || undefined, Loc: ad.loc, Pin: overseas ? 999999 : Number(String(l && l.pincode || '').replace(/\D/g, '')) || 0,
      Stcd: overseas ? '96' : (p.state || ''), Ph: undefined, Em: undefined };
  }
  function companyBlock(books) {
    const c = books.company; const cg = books.companyGst();
    const ad = addrParts(c.address, LK.stateLabel ? (LK.stateLabel(books.companyStateCode()) || '').replace(/^\d+-/, '') : c.state);
    return { Gstin: cg.gstin || '', LglNm: (c.mailingName || c.name).slice(0, 100), TrdNm: (cg.tradeName || c.name).slice(0, 100), Addr1: ad.a1, Addr2: ad.a2 || undefined, Loc: ad.loc,
      Pin: Number(String(c.pincode || '').replace(/\D/g, '')) || 0, Stcd: books.companyStateCode() || '', Ph: String(c.phone || c.mobile || '').replace(/\D/g, '').slice(0, 12) || undefined, Em: c.email || undefined };
  }
  /** Is an e-invoice needed for this voucher? { applicable, reason, supTyp, docTyp, g } */
  B.einvStatus = function (v) {
    const s = this.gstOnlineSettings();
    const no = reason => ({ applicable: false, reason });
    if (!s.einvoice) return no('e-Invoicing is off (Alt+Z > GST Online Settings)');
    if (!this.counts(v)) return no(v.cancelled ? 'Cancelled voucher' : 'Optional voucher');
    if (s.einvoiceFrom && v.date < s.einvoiceFrom) return no('Before e-invoicing started (' + fmtDate(s.einvoiceFrom) + ')');
    if (this.companyGst().regType === 'Composition') return no('Composition dealers do not issue e-invoices');
    const g = this.gstInfo ? this.gstInfo(v) : null;
    if (!g || g.status === 'none') return no('No GST on this voucher');
    const docTyp = g.doc === 'cn' ? 'CRN' : g.doc === 'dn' ? 'DBN' : 'INV';
    if (g.flow === 'out') {
      let supTyp;
      if (g.overseas) supTyp = g.zero === 'WOPAY' ? 'EXPWOP' : 'EXPWP';
      else if (g.sez) supTyp = g.zero === 'SEWOP' ? 'SEZWOP' : 'SEZWP';
      else if (g.gstin && (g.regType === 'Regular' || g.regType === 'Composition')) supTyp = 'B2B';
      else return no('Supply to an unregistered buyer (B2C)');
      return { applicable: true, supTyp, docTyp, g };
    }
    if (g.flow === 'in' && g.rcm && g.doc === 'inv' && v.date >= RULES.schema12From) {
      if (g.importServices) return { applicable: true, supTyp: 'RCMIMP', docTyp: 'INV', g, self: true };
      if (!g.overseas && (g.regType === 'Unregistered' || g.regType === 'Consumer')) return { applicable: true, supTyp: 'RCMDOM', docTyp: 'INV', g, self: true };
    }
    return no(g.flow === 'in' ? 'Purchase (the supplier issues the e-invoice)' : 'Not an e-invoice document');
  };
  B.einvSchemaFor = function (iso) { return (iso || this.nowISO()).slice(0, 10) >= RULES.schema12From ? '1.2' : '1.1'; };
  /** INV-01 JSON for a voucher (amounts in rupees). */
  B.einvJson = function (v, opts) {
    opts = opts || {};
    const st = this.einvStatus(v);
    if (!st.applicable) throw new LedgerError('No e-invoice for this voucher: ' + st.reason);
    const g = st.g;
    if (g.status === 'uncertain') throw new LedgerError('Correct the GST details first: ' + g.issues.filter(x => x.level === 'error').map(x => x.msg).join('; '));
    const co = this.companyGst();
    const schema = opts.schema || this.einvSchemaFor(opts.at);
    if ((st.supTyp === 'RCMDOM' || st.supTyp === 'RCMIMP') && schema !== '1.2') throw new LedgerError('Self-invoices under reverse charge are e-invoiced from ' + fmtDate(RULES.schema12From) + ' (schema 1.2)');
    const entries = (v.entries || []).filter(e => e.amount);
    const t = this.vtype(v.typeId);
    const pEntry = entries.find(e => e.ledgerId === g.partyId);
    const ps = pEntry ? Math.sign(pEntry.amount) : ((t.base === 'Sales' || t.base === 'Debit Note') ? 1 : -1);
    const lines = this.gstLines(v, { partyId: g.partyId, ps, flow: g.flow, issues: [] });
    const noTax = !!(g.zero && co.lut);
    const items = []; let i = 0;
    const tot = { ass: 0, i: 0, c: 0, s: 0, cs: 0 };
    for (const ln of lines) {
      const d = ln.det || { taxability: 'Taxable', rate: 0, cessRate: 0, cessPerUnit: 0, hsn: '', type: 'Goods' };
      const taxable = d.taxability === 'Taxable';
      let ia = 0, ca = 0, sa = 0, cs = 0;
      if (taxable && !noTax) {
        if (g.inter) ia = pct(ln.txval, d.rate); else { ca = pct(ln.txval, d.rate / 2); sa = ca; }
        cs = pct(ln.txval, d.cessRate || 0) + half((ln.qty || 0) * (d.cessPerUnit || 0) / 1000);
      }
      const src = ln.itemId ? (v.items || []).find(x => x.itemId === ln.itemId && (x.amount || 0) === ln.txval) || (v.items || []).find(x => x.itemId === ln.itemId) : null;
      const svc = d.type === 'Services';
      const qty = svc ? 0 : (ln.qty ? ln.qty / 1000 : 1);
      const gross = src ? Math.round((src.qty || 0) / 1000 * (src.rate || 0)) : ln.txval;
      const disc = src && gross > ln.txval ? gross - ln.txval : 0;
      const unitPrice = qty ? (ln.txval + disc) / qty : ln.txval;
      items.push({ SlNo: String(++i), PrdDesc: String(d.desc || ln.name || '').slice(0, 300), IsServc: svc ? 'Y' : 'N', HsnCd: String(d.hsn || ''),
        Qty: svc ? undefined : r3(qty), Unit: svc ? undefined : (ln.uqc && ln.uqc !== 'NA' ? ln.uqc : 'OTH'),
        UnitPrice: r3(unitPrice / 100), TotAmt: r2(ln.txval + disc), Discount: r2(disc), AssAmt: r2(ln.txval), GstRt: d.rate / 100,
        IgstAmt: r2(ia), CgstAmt: r2(ca), SgstAmt: r2(sa), CesRt: (d.cessRate || 0) / 100, CesAmt: r2(cs - half((ln.qty || 0) * (d.cessPerUnit || 0) / 1000)),
        CesNonAdvlAmt: r2(half((ln.qty || 0) * (d.cessPerUnit || 0) / 1000)), StateCesRt: 0, StateCesAmt: 0, StateCesNonAdvlAmt: 0, OthChrg: 0,
        TotItemVal: r2(ln.txval + ia + ca + sa + cs), _p: { ia, ca, sa, cs, ass: ln.txval } });
      tot.ass += ln.txval; tot.i += ia; tot.c += ca; tot.s += sa; tot.cs += cs;
    }
    if (!items.length) throw new LedgerError('The voucher has no taxable lines');
    // follow the tax actually on the voucher (or the computed tax for self-invoices) to the paisa
    const want = st.self ? g.computed : (noTax ? { i: 0, c: 0, s: 0, cs: 0 } : g.charged);
    const big = items.slice().sort((a, b) => b._p.ass - a._p.ass)[0];
    for (const [k, f, fld] of [['i', 'ia', 'IgstAmt'], ['c', 'ca', 'CgstAmt'], ['s', 'sa', 'SgstAmt'], ['cs', 'cs', 'CesAmt']]) {
      const diff = (want[k] || 0) - tot[k];
      if (diff && Math.abs(diff) <= 100 * items.length) { big._p[f] += diff; big[fld] = r2(big._p[f] - (fld === 'CesAmt' ? Math.round(big.CesNonAdvlAmt * 100) : 0)); tot[k] += diff; }
    }
    for (const it of items) { it.TotItemVal = r2(it._p.ass + it._p.ia + it._p.ca + it._p.sa + it._p.cs); delete it._p; }
    const taxTot = tot.i + tot.c + tot.s + tot.cs;
    const invVal = st.self ? tot.ass + taxTot : g.value;
    let other = invVal - tot.ass - taxTot; let rnd = 0, discount = 0;
    if (Math.abs(other) <= 100) { rnd = other; other = 0; } else if (other < 0) { discount = -other; other = 0; }
    const seller = st.self ? partyBlock(this, g.partyId, g) : companyBlock(this);
    const buyer = st.self ? companyBlock(this) : partyBlock(this, g.partyId, g);
    buyer.Pos = st.self ? this.companyStateCode() : (g.overseas ? '96' : g.pos);
    const json = {
      Version: schema,
      TranDtls: { TaxSch: 'GST', SupTyp: st.supTyp, RegRev: g.rcm || st.self ? 'Y' : 'N', EcmGstin: null, IgstOnIntra: 'N' },
      DocDtls: { Typ: st.docTyp, No: this.gstDocNo(v), Dt: dmy(v.date) },
      SellerDtls: seller, BuyerDtls: buyer,
      ItemList: items,
      ValDtls: { AssVal: r2(tot.ass), CgstVal: r2(tot.c), SgstVal: r2(tot.s), IgstVal: r2(tot.i), CesVal: r2(tot.cs), StCesVal: 0, Discount: r2(discount), OthChrg: r2(other), RndOffAmt: r2(rnd), TotInvVal: r2(invVal) }
    };
    if (v.shipToId && v.shipToId !== g.partyId && !st.self) { const sp = partyBlock(this, v.shipToId); json.ShipDtls = { Gstin: sp.Gstin, LglNm: sp.LglNm, TrdNm: sp.TrdNm, Addr1: sp.Addr1, Addr2: sp.Addr2, Loc: sp.Loc, Pin: sp.Pin, Stcd: sp.Stcd }; }
    if (g.overseas && !st.self) { const pl = this.ledger(g.partyId); json.ExpDtls = { CntCode: undefined, ForCur: undefined, Port: undefined, RefClm: g.zero === 'WOPAY' ? 'N' : 'Y' }; if (pl && pl.country) json.ExpDtls.CntName = undefined; }
    const tr = v.transport;
    if (opts.withEwb && tr && tr.distance !== undefined) json.EwbDtls = { TransId: tr.transporterId || undefined, TransName: tr.transporterName || undefined, Distance: Number(tr.distance) || 0,
      TransDocNo: tr.transDocNo || undefined, TransDocDt: tr.transDocDate ? dmy(tr.transDocDate) : undefined, VehNo: tr.vehicleNo || undefined, VehType: tr.vehicleNo ? (tr.odc ? 'O' : 'R') : undefined, TransMode: tr.vehicleNo || tr.transDocNo ? String(tr.transMode || 1) : undefined };
    return JSON.parse(JSON.stringify(json)); // drops undefined
  };
  /** IRP-style checks before sending. Returns a list of problems (empty when fine). */
  LK.einvCheck = function (json, ctx) {
    ctx = ctx || {};
    const bad = []; const P = m => bad.push(m);
    if (!['1.1', '1.2'].includes(json.Version)) P('Unknown schema version ' + json.Version);
    const t = json.TranDtls || {};
    if (!SUP_TYPES.includes(t.SupTyp)) P('Invalid supply type ' + t.SupTyp);
    if ((t.SupTyp === 'RCMDOM' || t.SupTyp === 'RCMIMP') && json.Version !== '1.2') P(t.SupTyp + ' needs schema 1.2');
    const d = json.DocDtls || {};
    if (!/^[A-Za-z1-9][A-Za-z0-9/-]{0,15}$/.test(String(d.No || ''))) P('Document number "' + d.No + '" must be up to 16 letters, digits, / or -, and must not start with 0, / or -');
    const dt = fromDmy(d.Dt);
    if (!dt) P('Invalid document date');
    const today = istDate(ctx.now || new Date().toISOString());
    if (dt && dt > today) P('Document date is in the future');
    if (dt && ctx.aato10cr && daysBetween(dt, today) > RULES.irnDaysLimit) P('Document is older than ' + RULES.irnDaysLimit + ' days: the IRP does not accept it (AATO Rs 10 crore or more)');
    const S = json.SellerDtls || {}, Bu = json.BuyerDtls || {};
    for (const [lab, p] of [['Seller', S], ['Buyer', Bu]]) {
      if (p.Gstin !== 'URP') { const c = LK.checkGstin(p.Gstin || ''); if (!c.ok) P(lab + ' GSTIN: ' + c.error); }
      if (!/^\d{6}$/.test(String(p.Pin || ''))) P(lab + ' PIN code must have 6 digits');
      if (!p.Stcd) P(lab + ' state code is missing');
      if (!p.LglNm) P(lab + ' legal name is missing');
      if (!p.Addr1 || String(p.Addr1).length < 1) P(lab + ' address is missing');
    }
    if (S.Gstin && S.Gstin === Bu.Gstin) P('Seller and buyer GSTIN are the same');
    if (t.SupTyp === 'B2B' && Bu.Gstin === 'URP') P('B2B supply needs the buyer GSTIN');
    const items = json.ItemList || [];
    if (!items.length) P('No items');
    if (items.length > 1000) P('More than 1000 items');
    const sum = { ass: 0, i: 0, c: 0, s: 0, cs: 0 };
    items.forEach(it => {
      const h = String(it.HsnCd || '');
      if (!/^\d{4}(\d{2}){0,2}$/.test(h)) P('Item ' + it.SlNo + ' (' + it.PrdDesc + '): HSN/SAC must have 4, 6 or 8 digits');
      if (it.IsServc === 'Y' && !/^99/.test(h)) P('Item ' + it.SlNo + ': services need a SAC starting with 99');
      const tx = (it.IgstAmt || 0) + (it.CgstAmt || 0) + (it.SgstAmt || 0) + (it.CesAmt || 0) + (it.CesNonAdvlAmt || 0);
      if (Math.abs((it.AssAmt || 0) + tx - (it.TotItemVal || 0)) > 1) P('Item ' + it.SlNo + ': item total does not add up');
      if (it.IgstAmt && (it.CgstAmt || it.SgstAmt)) P('Item ' + it.SlNo + ': IGST and CGST/SGST together');
      sum.ass += it.AssAmt || 0; sum.i += it.IgstAmt || 0; sum.c += it.CgstAmt || 0; sum.s += it.SgstAmt || 0; sum.cs += (it.CesAmt || 0) + (it.CesNonAdvlAmt || 0);
    });
    const vd = json.ValDtls || {};
    const near = (a, b) => Math.abs(a - b) <= 1;
    if (!near(vd.AssVal, sum.ass) || !near(vd.IgstVal, sum.i) || !near(vd.CgstVal, sum.c) || !near(vd.SgstVal, sum.s) || !near(vd.CesVal, sum.cs)) P('Invoice totals do not match the item totals');
    const total = (vd.AssVal || 0) + (vd.IgstVal || 0) + (vd.CgstVal || 0) + (vd.SgstVal || 0) + (vd.CesVal || 0) + (vd.StCesVal || 0) + (vd.OthChrg || 0) + (vd.RndOffAmt || 0) - (vd.Discount || 0);
    if (!near(total, vd.TotInvVal)) P('Total invoice value does not add up');
    return bad;
  };
  function activeEinv(v) { return v && v.einv && v.einv.status === 'Generated'; }
  /** Record the IRP's answer on the voucher. r.status: Generated | Cancelled | Rejected */
  B.recordEInvoice = function (vid, r) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const at = this.nowISO();
    if (r.status === 'Generated') {
      if (!/^[0-9a-f]{64}$/i.test(String(r.irn || ''))) throw new LedgerError('Invalid IRN');
      v.einv = { status: 'Generated', irn: String(r.irn).toLowerCase(), ackNo: String(r.ackNo || ''), ackDt: String(r.ackDt || ''), signedQr: String(r.signedQr || ''),
        signedInvoice: r.signedInvoice ? String(r.signedInvoice) : '', schema: r.schema || '', supTyp: r.supTyp || '', docNo: r.docNo || this.gstDocNo(v), provider: r.provider || '', at };
      delete v.einvError;
    } else if (r.status === 'Cancelled') {
      if (!activeEinv(v)) throw new LedgerError('No active e-invoice on this voucher');
      v.einv = Object.assign({}, v.einv, { status: 'Cancelled', cancelDt: String(r.cancelDt || at), cancelReason: String(r.reason || ''), cancelRemark: String(r.remark || '') });
    } else if (r.status === 'Rejected') {
      v.einvError = { code: String(r.code || ''), msg: String(r.msg || '').slice(0, 500), at };
    } else throw new LedgerError('Unknown e-invoice status');
    v.updatedAt = at;
    this.log('Altered', 'Voucher', vid, 'e-Invoice ' + r.status.toLowerCase() + ': ' + this.voucherLabel(v) + (r.status === 'Generated' ? ' (IRN ' + v.einv.irn.slice(0, 10) + '…)' : r.status === 'Rejected' ? ' (' + (r.code ? r.code + ' ' : '') + String(r.msg || '').slice(0, 80) + ')' : ''));
    return v.einv || v.einvError;
  };
  /** Can the e-invoice still be cancelled? */
  B.einvCanCancel = function (v, now) {
    if (!activeEinv(v)) return { ok: false, why: 'No active e-invoice' };
    const ack = v.einv.ackDt ? Date.parse(String(v.einv.ackDt).replace(' ', 'T') + (/[zZ+]/.test(String(v.einv.ackDt).slice(10)) ? '' : '+05:30')) : NaN;
    if (!isNaN(ack) && (Date.parse(now || this.nowISO()) - ack) / 3600000 > RULES.irnCancelHours) return { ok: false, why: 'More than 24 hours since the IRN was generated: issue a credit note instead' };
    if (v.ewb && v.ewb.status === 'Generated') return { ok: false, why: 'Cancel the e-way bill first' };
    return { ok: true };
  };

  // guard: an invoice with an active IRN or e-way bill keeps its content
  const keyOf = v => JSON.stringify([v.typeId, v.date, (v.entries || []).filter(e => e.amount).map(e => [e.ledgerId, e.amount]), (v.items || []).map(x => [x.itemId, x.qty, x.rate, x.amount, x.godownId]), v.partyId || null, v.pos || '', v.shipToId || null]);
  const save = B.saveVoucher;
  B.saveVoucher = function (v) {
    const old = v.id ? this.voucher(v.id) : null;
    if (old && !this._trusted) {
      const changed = keyOf(old) !== keyOf(Object.assign({}, v, { entries: v.entries || [], items: v.items || [] }));
      if (changed && activeEinv(old)) throw new LedgerError('This invoice has an e-invoice (IRN ' + old.einv.irn.slice(0, 10) + '…). Only the narration can be changed. Cancel the e-invoice within 24 hours, or issue a credit/debit note.');
      if (changed && old.ewb && old.ewb.status === 'Generated') throw new LedgerError('This voucher has e-way bill ' + old.ewb.no + '. Cancel the e-way bill before changing the voucher.');
    }
    return save.call(this, v);
  };
  const del = B.deleteVoucher, cancel = B.cancelVoucher;
  const guardRemove = (b, id, what) => {
    const v = b.voucher(id); if (!v || b._trusted) return;
    if (activeEinv(v)) throw new LedgerError('Cancel the e-invoice (IRN ' + v.einv.irn.slice(0, 10) + '…) before you ' + what + ' this voucher');
    if (v.ewb && v.ewb.status === 'Generated') throw new LedgerError('Cancel e-way bill ' + v.ewb.no + ' before you ' + what + ' this voucher');
  };
  B.deleteVoucher = function (id) { guardRemove(this, id, 'delete'); return del.call(this, id); };
  B.cancelVoucher = function (id) { guardRemove(this, id, 'cancel'); return cancel.call(this, id); };

  // ---------------------------------------------------------------- e-Way Bill
  const isPrecious = hsn => /^71/.test(String(hsn || '')) && !/^7117/.test(String(hsn || ''));
  /** Is an e-way bill needed? { required, reason, value, threshold, supplyType, subSupplyType, docType, g } */
  B.ewbStatus = function (v) {
    const s = this.gstOnlineSettings();
    const no = (reason, extra) => Object.assign({ required: false, reason }, extra || {});
    if (!s.ewb) return no('e-Way bills are off (Alt+Z > GST Online Settings)');
    if (!this.counts(v)) return no(v.cancelled ? 'Cancelled voucher' : 'Optional voucher');
    const g = this.gstInfo ? this.gstInfo(v) : null;
    if (!g || g.status === 'none') return no('No GST on this voucher');
    const goods = g.rows.filter(r => r.type !== 'Services');
    if (!goods.length) return no('Services only: no movement of goods');
    const t = this.vtype(v.typeId);
    const value = g.value;
    const precious = goods.filter(r => isPrecious(r.hsn));
    const other = goods.filter(r => !isPrecious(r.hsn));
    const intra = !g.inter;
    const coState = this.companyStateCode();
    const fromState = g.flow === 'out' ? coState : (g.supplierState || coState);
    const base = t.base;
    const supplyType = (base === 'Sales' || base === 'Debit Note') ? 'O' : 'I';
    const subSupplyType = g.overseas ? (supplyType === 'O' ? 3 : 2) : base === 'Credit Note' ? 7 : base === 'Debit Note' ? 8 : 1;
    const docType = base === 'Credit Note' || base === 'Debit Note' ? 'CHL' : (g.rows.every(r => r.taxability !== 'Taxable') || g.composition ? 'BIL' : 'INV');
    const info = { value, supplyType, subSupplyType, docType, g, intra, fromState };
    if (g.flow === 'in' && g.gstin && !g.overseas && base === 'Purchase') return no('The registered supplier generates the e-way bill', info);
    if (!other.length && precious.length) {
      if (intra && fromState === RULES.keralaGold.state && g.pos === RULES.keralaGold.state) {
        return value >= RULES.keralaGold.threshold ? Object.assign({ required: true, reason: 'Kerala: intra-state movement of gold/precious stones of Rs 10 lakh or more', threshold: RULES.keralaGold.threshold }, info)
          : no('Kerala gold/precious stones below Rs 10 lakh', Object.assign({ threshold: RULES.keralaGold.threshold }, info));
      }
      return no('Gold, jewellery and precious stones (chapter 71) are exempt from e-way bills', info);
    }
    let threshold = RULES.ewbThreshold;
    if (intra) { if (s.ewbIntraThreshold !== '' && s.ewbIntraThreshold !== undefined) threshold = Number(s.ewbIntraThreshold); else if (RULES.ewbIntra[fromState]) threshold = RULES.ewbIntra[fromState]; }
    if (value < threshold) return no('Consignment value ' + LK.fmtAmount(value) + ' is below ' + LK.fmtAmount(threshold) + (intra ? ' (intra-state limit)' : ''), Object.assign({ threshold }, info));
    return Object.assign({ required: true, reason: 'Consignment value ' + LK.fmtAmount(value) + ' is ' + LK.fmtAmount(threshold) + ' or more', threshold }, info);
  };
  /** Validity end for a movement starting at `atIso` over `km` (ODC: over-dimensional cargo). */
  function ewbValidity(atIso, km, odc) {
    const per = odc ? RULES.odcKmPerDay : RULES.kmPerDay;
    const days = Math.max(1, Math.ceil((Number(km) || 0) / per));
    return endOfIstDay(addDays(istDate(atIso), days));
  }
  const vehicleOk = s => /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(s) || /^TR[A-Z0-9]{5,13}$/.test(s) || /^(BP|TM|DF|TR|BPM|BPF)[A-Z0-9]+$/.test(s);
  B.setTransport = function (vid, t) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const out = {};
    const km = Number(t.distance);
    if (t.distance !== undefined && t.distance !== '') { if (!(km >= 0 && km <= RULES.maxKm)) throw new LedgerError('Distance must be 0 to ' + RULES.maxKm + ' km'); out.distance = Math.round(km); }
    out.transMode = TRANS_MODES[t.transMode] ? String(t.transMode) : '1';
    const veh = String(t.vehicleNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (veh && !vehicleOk(veh)) throw new LedgerError('Vehicle number "' + t.vehicleNo + '" is not in a valid format (e.g. GJ01AB1234)');
    out.vehicleNo = veh; out.odc = !!t.odc;
    const tid = String(t.transporterId || '').toUpperCase().trim();
    if (tid && !(tid.length === 15 && /^[0-9A-Z]{15}$/.test(tid))) throw new LedgerError('Transporter ID must be a 15-character GSTIN or TRANSIN');
    out.transporterId = tid; out.transporterName = String(t.transporterName || '').trim().slice(0, 100);
    out.transDocNo = String(t.transDocNo || '').trim().slice(0, 15); out.transDocDate = t.transDocDate || '';
    if (out.transMode !== '1' && !out.transDocNo && (t.vehicleNo || t.transDocNo !== undefined) && !out.vehicleNo) { /* Part-A only */ }
    v.transport = out; v.updatedAt = this.nowISO();
    this.log('Altered', 'Voucher', vid, 'Transport details: ' + this.voucherLabel(v));
    return out;
  };
  /** e-Way Bill JSON (bulk-upload format) for a voucher. */
  B.ewbJson = function (v) {
    const st = this.ewbStatus(v);
    if (!st.required && !(st.g && st.g.rows && st.value)) throw new LedgerError('No e-way bill for this voucher: ' + st.reason);
    const g = st.g; const tr = v.transport || {};
    if (tr.distance === undefined) throw new LedgerError('Enter the distance (km) in the transport details');
    const docDate = st.supplyType === 'I' && v.ref ? v.date : v.date;
    const comp = companyBlock(this);
    const party = partyBlock(this, g.partyId, g);
    const ship = v.shipToId && v.shipToId !== g.partyId ? partyBlock(this, v.shipToId) : null;
    const from = st.supplyType === 'O' ? comp : party, to = st.supplyType === 'O' ? party : comp;
    const toShip = st.supplyType === 'O' && ship ? ship : to;
    const sumRows = k => g.rows.filter(r => r.type !== 'Services').reduce((s, r) => s + r[k], 0);
    const items = g.rows.filter(r => r.type !== 'Services').map((r, i) => ({ itemNo: i + 1, productName: String(r.desc || '').slice(0, 100), productDesc: String(r.desc || '').slice(0, 100), hsnCode: Number(r.hsn) || r.hsn,
      quantity: r3((r.qty || 0) / 1000), qtyUnit: r.uqc && r.uqc !== 'NA' ? r.uqc : 'OTH', taxableAmount: r2(r.txval),
      sgstRate: g.inter ? 0 : r.rt / 2, cgstRate: g.inter ? 0 : r.rt / 2, igstRate: g.inter ? r.rt : 0, cessRate: (r.cessRate || 0) / 100, cessNonAdvol: 0 }));
    const txval = sumRows('txval'), ig = sumRows('iamt'), cg = sumRows('camt'), sg = sumRows('samt'), cs = sumRows('csamt');
    const bill = {
      userGstin: this.companyGst().gstin, supplyType: st.supplyType, subSupplyType: st.subSupplyType, subSupplyDesc: st.subSupplyType === 8 ? 'Purchase Return' : '',
      docType: st.docType, docNo: st.supplyType === 'I' && v.ref ? String(v.ref).slice(0, 16) : this.gstDocNo(v), docDate: dmy(docDate),
      fromGstin: from.Gstin, fromTrdName: from.LglNm, fromAddr1: from.Addr1, fromAddr2: from.Addr2 || '', fromPlace: from.Loc, fromPincode: from.Pin, actFromStateCode: Number(from.Stcd) || 99, fromStateCode: Number(from.Stcd) || 99,
      toGstin: to.Gstin, toTrdName: to.LglNm, toAddr1: toShip.Addr1, toAddr2: toShip.Addr2 || '', toPlace: toShip.Loc, toPincode: toShip.Pin, actToStateCode: Number(toShip.Stcd) || 99, toStateCode: Number(st.supplyType === 'O' ? g.pos : to.Stcd) || 99,
      transactionType: ship ? 2 : 1, otherValue: r2(g.value - txval - ig - cg - sg - cs), totalValue: r2(txval), cgstValue: r2(cg), sgstValue: r2(sg), igstValue: r2(ig), cessValue: r2(cs), cessNonAdvolValue: 0, totInvValue: r2(g.value),
      transMode: tr.vehicleNo || tr.transDocNo ? Number(tr.transMode || 1) : '', transDistance: String(tr.distance), transporterName: tr.transporterName || '', transporterId: tr.transporterId || '',
      transDocNo: tr.transDocNo || '', transDocDate: tr.transDocDate ? dmy(tr.transDocDate) : '', vehicleNo: tr.vehicleNo || '', vehicleType: tr.vehicleNo ? (tr.odc ? 'O' : 'R') : '',
      itemList: items
    };
    return bill;
  };
  LK.ewbBulk = bills => ({ version: '1.0.0621', billLists: bills });
  LK.ewbCheck = function (bill, ctx) {
    ctx = ctx || {}; const bad = []; const P = m => bad.push(m);
    const dt = fromDmy(bill.docDate); const today = istDate(ctx.now || new Date().toISOString());
    if (!dt) P('Invalid document date'); else {
      if (dt > today) P('Document date is in the future');
      if (daysBetween(dt, today) > RULES.ewbDocAgeDays) P('Document is older than ' + RULES.ewbDocAgeDays + ' days: e-way bill cannot be generated');
    }
    const km = Number(bill.transDistance);
    if (!(km >= 0 && km <= RULES.maxKm)) P('Distance must be 0 to ' + RULES.maxKm + ' km');
    if (bill.fromPincode && !/^\d{6}$/.test(String(bill.fromPincode))) P('From PIN code must have 6 digits');
    if (bill.toPincode && !/^\d{6}$/.test(String(bill.toPincode))) P('To PIN code must have 6 digits');
    if (!bill.itemList || !bill.itemList.length) P('No goods on the e-way bill');
    for (const it of bill.itemList || []) if (!/^\d{4,8}$/.test(String(it.hsnCode))) P('Item ' + it.itemNo + ': HSN must have 4 to 8 digits');
    if (bill.vehicleNo && !vehicleOk(bill.vehicleNo)) P('Vehicle number is not valid');
    if (bill.transporterId && bill.transporterId.length !== 15) P('Transporter ID must have 15 characters');
    return bad;
  };
  /** Record e-way bill events on the voucher. r.op: generate | partB | extend | cancel | import */
  B.recordEwayBill = function (vid, r) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const at = this.nowISO(); const cur = v.ewb || null;
    const hist = (cur && cur.history ? cur.history.slice() : []);
    const entry = Object.assign({ op: r.op, at }, r.reason ? { reason: String(r.reason) } : {}, r.vehicleNo ? { vehicleNo: r.vehicleNo } : {}, r.validUpto ? { validUpto: r.validUpto } : {});
    if (r.op === 'generate' || r.op === 'import') {
      if (!/^\d{12}$/.test(String(r.no || ''))) throw new LedgerError('e-Way bill number must have 12 digits');
      const tr = v.transport || {};
      v.ewb = { status: 'Generated', no: String(r.no), date: String(r.date || at), validUpto: r.validUpto || '', distance: r.distance !== undefined ? r.distance : tr.distance,
        vehicleNo: r.vehicleNo !== undefined ? r.vehicleNo : (tr.vehicleNo || ''), transMode: tr.transMode || '1', transporterId: tr.transporterId || '', provider: r.provider || '', history: hist.concat([entry]) };
    } else {
      if (!cur || cur.status !== 'Generated') throw new LedgerError('No active e-way bill on this voucher');
      const next = Object.assign({}, cur, { history: hist.concat([entry]) });
      if (r.op === 'partB') { next.vehicleNo = r.vehicleNo || cur.vehicleNo; if (r.validUpto) next.validUpto = r.validUpto; if (r.transMode) next.transMode = String(r.transMode); }
      else if (r.op === 'extend') { next.validUpto = r.validUpto; next.extended = (cur.extended || 0) + 1; }
      else if (r.op === 'cancel') { next.status = 'Cancelled'; next.cancelDt = r.cancelDt || at; next.cancelReason = r.reason || ''; }
      else throw new LedgerError('Unknown e-way bill operation');
      v.ewb = next;
    }
    v.updatedAt = at;
    this.log('Altered', 'Voucher', vid, 'e-Way bill ' + ({ generate: 'generated', import: 'recorded', partB: 'Part-B updated', extend: 'extended', cancel: 'cancelled' }[r.op]) + ': ' + v.ewb.no + ' · ' + this.voucherLabel(v));
    return v.ewb;
  };
  LK.ewbValidity = ewbValidity;

  // ---------------------------------------------------------------- test portal (sandbox): IRP, e-way bill system and GST portal in one
  /** A local stand-in for the government systems, for training and testing. Its IRNs and e-way bills are NOT legally valid. */
  class TestPortal {
    constructor(opts) { opts = opts || {}; this.name = 'test'; this.label = 'Test portal (not legally valid)'; this.state = opts.state || { seq: 0, irn: {}, ewb: {}, returns: {}, inward: {} }; this.save = opts.save || (() => {}); this.offline = false; }
    err(msg, code, retryable) { const e = new Error(msg); e.code = code || ''; e.retryable = !!retryable; return e; }
    async call(kind, payload, ctx) {
      if (this.offline) throw this.err('Could not reach the GST system (network)', 'NETWORK', true);
      const fn = { 'einv.generate': 'generateIrn', 'einv.cancel': 'cancelIrn', 'ewb.generate': 'generateEwb', 'ewb.partB': 'partB', 'ewb.extend': 'extendEwb', 'ewb.cancel': 'cancelEwb',
        'gst.upload': 'uploadReturn', 'gst.file': 'fileReturn', '2b.download': 'download2b' }[kind];
      if (!fn) throw this.err('Not supported: ' + kind);
      const res = this[fn](payload, ctx || {});
      this.save(this.state);
      return res;
    }
    nowIso(ctx) { return ctx.now || new Date().toISOString(); }
    stamp(iso) { const d = new Date(Date.parse(iso) + IST).toISOString(); return d.slice(0, 10) + ' ' + d.slice(11, 19); }
    generateIrn(json, ctx) {
      const bad = LK.einvCheck(json, ctx);
      if (bad.length) throw this.err(bad.join('; '), '2150V');
      const fy = (() => { const d = fromDmy(json.DocDtls.Dt); const y = +d.slice(0, 4); return d.slice(5) >= '04-01' ? y + '-' + String(y + 1).slice(2) : (y - 1) + '-' + String(y).slice(2); })();
      const key = [json.SellerDtls.Gstin, fy, json.DocDtls.Typ, String(json.DocDtls.No).toUpperCase()].join('|');
      const irn = LK.sha256(key);
      const ex = this.state.irn[irn];
      if (ex && ex.status === 'ACT') { const e = this.err('Duplicate IRN: an e-invoice already exists for this document', '2150'); e.info = { Irn: irn, AckNo: ex.AckNo, AckDt: ex.AckDt }; throw e; }
      if (ex && ex.status === 'CNL') throw this.err('The IRN for this document was cancelled; a cancelled document number cannot be reused', '2270');
      const now = this.nowIso(ctx);
      const ackNo = String(112600000000000 + (++this.state.seq));
      const ackDt = this.stamp(now);
      const qrData = { SellerGstin: json.SellerDtls.Gstin, BuyerGstin: json.BuyerDtls.Gstin, DocNo: json.DocDtls.No, DocTyp: json.DocDtls.Typ, DocDt: json.DocDtls.Dt,
        TotInvVal: json.ValDtls.TotInvVal, ItemCnt: json.ItemList.length, MainHsnCode: (json.ItemList.slice().sort((a, b) => b.AssAmt - a.AssAmt)[0] || {}).HsnCd, Irn: irn, IrnDt: ackDt };
      const signedQr = jwt({ alg: 'HS256', kid: 'LEDGERKEY-TEST', typ: 'JWT' }, { data: JSON.stringify(qrData), iss: 'LedgerKey Test IRP (not legally valid)' });
      const signedInvoice = jwt({ alg: 'HS256', kid: 'LEDGERKEY-TEST', typ: 'JWT' }, { data: JSON.stringify(Object.assign({ AckNo: ackNo, AckDt: ackDt, Irn: irn }, json)), iss: 'LedgerKey Test IRP (not legally valid)' });
      this.state.irn[irn] = { status: 'ACT', AckNo: ackNo, AckDt: ackDt, at: now, ewb: null };
      const out = { AckNo: ackNo, AckDt: ackDt, Irn: irn, SignedInvoice: signedInvoice, SignedQRCode: signedQr, Status: 'ACT', EwbNo: null, EwbDt: null, EwbValidTill: null };
      if (json.EwbDtls && json.EwbDtls.Distance !== undefined) {
        const e = this.newEwb({ docNo: json.DocDtls.No, docDate: json.DocDtls.Dt, transDistance: json.EwbDtls.Distance, vehicleNo: json.EwbDtls.VehNo || '', transDocNo: json.EwbDtls.TransDocNo || '', vehicleType: json.EwbDtls.VehType }, now);
        out.EwbNo = e.ewayBillNo; out.EwbDt = e.ewayBillDate; out.EwbValidTill = e.validUpto;
      }
      return out;
    }
    cancelIrn(p, ctx) {
      const r = this.state.irn[p.Irn]; if (!r) throw this.err('IRN not found', '2140');
      if (r.status === 'CNL') throw this.err('The IRN is already cancelled', '9999');
      const now = this.nowIso(ctx);
      if (hoursBetween(r.at, now) > RULES.irnCancelHours) throw this.err('The IRN can be cancelled only within 24 hours of generation', '2230');
      if (r.ewb) throw this.err('An active e-way bill exists for this IRN; cancel it first', '2280');
      r.status = 'CNL'; r.cancelAt = now;
      return { Irn: p.Irn, CancelDate: this.stamp(now) };
    }
    newEwb(b, now) {
      const no = String(371000000000 + (++this.state.seq) * 7);
      const partB = !!(b.vehicleNo || b.transDocNo);
      const validUpto = partB ? ewbValidity(now, b.transDistance, b.vehicleType === 'O') : '';
      this.state.ewb[no] = { status: 'ACT', at: now, validUpto, distance: Number(b.transDistance) || 0, vehicleNo: b.vehicleNo || '', docNo: b.docNo, extended: 0 };
      return { ewayBillNo: no, ewayBillDate: now, validUpto, alert: partB ? '' : 'Part-B (vehicle or transport document) not entered: the e-way bill is not valid for movement yet' };
    }
    generateEwb(bill, ctx) {
      const bad = LK.ewbCheck(bill, ctx); if (bad.length) throw this.err(bad.join('; '), '604');
      return this.newEwb(bill, this.nowIso(ctx));
    }
    get(no) { const r = this.state.ewb[no]; if (!r) throw this.err('e-Way bill not found', '325'); if (r.status === 'CNL') throw this.err('The e-way bill is cancelled', '312'); return r; }
    partB(p, ctx) {
      const r = this.get(p.ewbNo); const now = this.nowIso(ctx);
      if (r.validUpto && now > r.validUpto) throw this.err('The e-way bill has expired; extend it first', '338');
      const veh = String(p.vehicleNo || '').toUpperCase(); if (!vehicleOk(veh) && !p.transDocNo) throw this.err('Enter a valid vehicle number or transport document', '603');
      const first = !r.vehicleNo && !r.transDocNo;
      r.vehicleNo = veh; r.transDocNo = p.transDocNo || r.transDocNo;
      if (first) r.validUpto = ewbValidity(now, r.distance, p.vehicleType === 'O');
      return { vehUpdDate: now, validUpto: r.validUpto };
    }
    extendEwb(p, ctx) {
      const r = this.get(p.ewbNo); const now = this.nowIso(ctx);
      if (!r.validUpto) throw this.err('Part-B is not entered; nothing to extend', '371');
      const h = hoursBetween(r.validUpto, now);
      if (h < -RULES.ewbExtendWindowHours || h > RULES.ewbExtendWindowHours) throw this.err('Validity can be extended only from 8 hours before to 8 hours after it expires', '370');
      const km = Number(p.remainingDistance); if (!(km > 0 && km <= RULES.maxKm)) throw this.err('Enter the remaining distance', '372');
      let upto = ewbValidity(now, km, false);
      const cap = endOfIstDay(addDays(istDate(r.at), RULES.ewbExtendCapDays));
      if (upto > cap) upto = cap;
      if (Date.parse(upto) <= Date.parse(r.validUpto)) throw this.err('The e-way bill cannot be extended beyond ' + RULES.ewbExtendCapDays + ' days from generation', '373');
      r.validUpto = upto; r.extended++;
      return { ewayBillNo: p.ewbNo, validUpto: upto };
    }
    cancelEwb(p, ctx) {
      const r = this.get(p.ewbNo); const now = this.nowIso(ctx);
      if (hoursBetween(r.at, now) > RULES.ewbCancelHours) throw this.err('An e-way bill can be cancelled only within 24 hours of generation', '315');
      r.status = 'CNL'; r.cancelAt = now;
      return { ewayBillNo: p.ewbNo, cancelDate: now };
    }
    uploadReturn(p, ctx) {
      const k = p.form + '|' + p.period; const prev = this.state.returns[k];
      if (prev && prev.status === 'FIL') throw this.err(p.form + ' for ' + p.period + ' is already filed', 'RET191');
      if (!p.json) throw this.err('Nothing to upload');
      this.state.returns[k] = { status: 'UPL', at: this.nowIso(ctx), ref: 'TEST-' + (++this.state.seq) };
      return { ref: this.state.returns[k].ref, status: 'Uploaded' };
    }
    fileReturn(p, ctx) {
      const k = p.form + '|' + p.period; const r = this.state.returns[k];
      if (!r) throw this.err('Upload ' + p.form + ' first', 'RET190');
      if (r.status === 'FIL') throw this.err('Already filed', 'RET191');
      if (String(p.otp) !== '123456') throw this.err('Invalid OTP (the test portal accepts 123456)', 'AUTH4033');
      r.status = 'FIL'; r.filedAt = this.nowIso(ctx);
      r.arn = 'AA' + String(p.gstin || '00').slice(0, 2) + p.period.slice(0, 2) + p.period.slice(4, 6) + String(1000000 + (++this.state.seq)).slice(1) + 'T';
      return { arn: r.arn, status: 'Filed' };
    }
    download2b(p) {
      const d = this.state.inward[p.period]; if (!d) throw this.err('GSTR-2B for ' + p.period + ' is not generated yet (test portal: no data)', 'RET2B01');
      return d;
    }
  }
  function b64url(s) { const b = LK.sha256 ? null : null; const t = typeof btoa !== 'undefined' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'); return t.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
  function jwt(header, payload) {
    const input = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(payload));
    return input + '.' + b64url(LK.sha256('LEDGERKEY-TEST-KEY.' + input)); // test signature: not a real IRP signature
  }
  /** Decode the data inside a signed QR / signed invoice (does not verify the signature). */
  LK.decodeSigned = function (token) {
    try {
      const p = String(token).split('.')[1]; const s = p.replace(/-/g, '+').replace(/_/g, '/');
      const txt = typeof atob !== 'undefined' ? decodeURIComponent(escape(atob(s))) : Buffer.from(s, 'base64').toString('utf8');
      const o = JSON.parse(txt); return typeof o.data === 'string' ? JSON.parse(o.data) : o.data || o;
    } catch (e) { return null; }
  };

  // ---------------------------------------------------------------- compliance gateway: audit, queue, retries
  B.logGstCall = function (e) {
    const o = online(this.d);
    o.calls.push({ at: this.nowISO(), user: (this.session && this.session.user) || 'Owner', kind: e.kind, ref: e.ref || '', provider: e.provider || '', ok: !!e.ok, ms: e.ms || 0, code: e.code || '', error: String(e.error || '').slice(0, 300), result: e.result || '' });
    if (o.calls.length > 3000) o.calls.splice(0, o.calls.length - 3000);
  };
  B.queueGstJob = function (j) {
    const o = online(this.d);
    const job = { id: this.nextId('q'), kind: j.kind, meta: j.meta || {}, payload: j.payload, attempts: 1, at: this.nowISO(), nextAt: new Date(Date.parse(this.nowISO()) + 60000).toISOString(), error: String(j.error || '').slice(0, 300), status: 'waiting' };
    o.queue.push(job); return job;
  };
  B.updateGstJob = function (id, patch) {
    const o = online(this.d); const j = o.queue.find(x => x.id === id); if (!j) return null;
    if (patch.done) { o.queue = o.queue.filter(x => x.id !== id); return null; }
    Object.assign(j, patch); return j;
  };
  const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720, 1440];
  const HANDLERS = {
    'einv.generate': (b, m, res) => {
      b.recordEInvoice(m.vid, { status: 'Generated', irn: res.Irn, ackNo: res.AckNo, ackDt: res.AckDt, signedQr: res.SignedQRCode, signedInvoice: res.SignedInvoice, schema: m.schema, supTyp: m.supTyp, docNo: m.docNo, provider: m.provider });
      if (res.EwbNo) b.recordEwayBill(m.vid, { op: 'generate', no: res.EwbNo, date: res.EwbDt, validUpto: res.EwbValidTill, provider: m.provider });
    },
    'einv.cancel': (b, m, res) => b.recordEInvoice(m.vid, { status: 'Cancelled', cancelDt: res.CancelDate, reason: m.reason, remark: m.remark }),
    'ewb.generate': (b, m, res) => b.recordEwayBill(m.vid, { op: 'generate', no: res.ewayBillNo, date: res.ewayBillDate, validUpto: res.validUpto, provider: m.provider }),
    'ewb.partB': (b, m, res) => b.recordEwayBill(m.vid, { op: 'partB', vehicleNo: m.vehicleNo, transMode: m.transMode, validUpto: res.validUpto, reason: m.reason }),
    'ewb.extend': (b, m, res) => b.recordEwayBill(m.vid, { op: 'extend', validUpto: res.validUpto, reason: m.reason }),
    'ewb.cancel': (b, m, res) => b.recordEwayBill(m.vid, { op: 'cancel', cancelDt: res.cancelDate, reason: m.reason }),
    'gst.upload': (b, m, res) => b.recordFiling({ form: m.form, period: m.period, status: 'Uploaded', ref: res.ref, mode: m.provider }),
    'gst.file': (b, m, res) => b.recordFiling({ form: m.form, period: m.period, status: 'Filed', arn: res.arn, mode: m.provider }),
    '2b.download': (b, m, res) => b.import2B(LK.parseGstr2b(typeof res === 'string' ? res : JSON.stringify(res)))
  };
  class GstGateway {
    /** books: the company; provider: TestPortal or a GSP adapter; opts.after(): called after data changes (e.g. App.persist) */
    constructor(books, provider, opts) { this.books = books; this.provider = provider; this.opts = opts || {}; }
    now() { return this.opts.now ? this.opts.now() : new Date().toISOString(); }
    async run(kind, meta, payload, fromQueue) {
      const b = this.books; const t0 = Date.now(); let res, err;
      const ctx = { now: this.now(), aato10cr: b.gstOnlineSettings().aato10cr };
      try { res = await this.provider.call(kind, payload, ctx); } catch (e) { err = e; }
      const ms = Date.now() - t0;
      b.logGstCall({ kind, ref: meta.ref, provider: this.provider.name, ok: !err, ms, code: err && err.code, error: err && err.message,
        result: res ? (res.Irn ? 'IRN ' + res.Irn.slice(0, 12) + '…' : res.ewayBillNo ? 'EWB ' + res.ewayBillNo : res.arn ? 'ARN ' + res.arn : res.ref || res.validUpto || '') : '' });
      if (err) {
        if (err.retryable && !fromQueue) { const j = b.queueGstJob({ kind, meta, payload, error: err.message }); err.queued = j.id; }
        else if (!err.retryable && kind === 'einv.generate' && meta.vid) b.recordEInvoice(meta.vid, { status: 'Rejected', code: err.code, msg: err.message });
        if (this.opts.after) await this.opts.after();
        throw err;
      }
      HANDLERS[kind](b, Object.assign({ provider: this.provider.name }, meta), res);
      if (this.opts.after) await this.opts.after();
      return res;
    }
    /** Send waiting jobs that are due. Returns { sent, failed, waiting }. */
    async retryQueue(force) {
      const b = this.books; const o = online(b.d); const now = Date.parse(this.now()); const out = { sent: 0, failed: 0, waiting: 0 };
      for (const j of o.queue.slice()) {
        if (j.status === 'failed' || (!force && Date.parse(j.nextAt) > now)) { out.waiting++; continue; }
        try { await this.run(j.kind, j.meta, j.payload, true); b.updateGstJob(j.id, { done: true }); out.sent++; }
        catch (e) {
          const attempts = j.attempts + 1;
          if (!e.retryable || attempts > BACKOFF_MIN.length) { b.updateGstJob(j.id, { status: 'failed', attempts, error: e.message }); out.failed++; }
          else { b.updateGstJob(j.id, { attempts, error: e.message, nextAt: new Date(Date.parse(b.nowISO()) + BACKOFF_MIN[attempts - 1] * 60000).toISOString() }); out.waiting++; }
        }
      }
      if (this.opts.after) await this.opts.after();
      return out;
    }
    // high-level actions
    async generateIrn(vid, opts) {
      const b = this.books; const v = b.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
      if (activeEinv(v)) throw new LedgerError('e-Invoice already generated for ' + b.voucherLabel(v));
      const json = b.einvJson(v, { withEwb: !!(opts && opts.withEwb) });
      const bad = LK.einvCheck(json, { now: this.now(), aato10cr: b.gstOnlineSettings().aato10cr });
      if (bad.length) { const e = new LedgerError(bad.join('; ')); b.recordEInvoice(vid, { status: 'Rejected', code: 'LOCAL', msg: e.message }); if (this.opts.after) await this.opts.after(); throw e; }
      return this.run('einv.generate', { vid, ref: b.voucherLabel(v), schema: json.Version, supTyp: json.TranDtls.SupTyp, docNo: json.DocDtls.No }, json);
    }
    async cancelIrn(vid, reasonCode, remark) {
      const b = this.books; const v = b.voucher(vid); const c = b.einvCanCancel(v, this.now()); if (!c.ok) throw new LedgerError(c.why);
      if (!CANCEL_REASONS[reasonCode]) throw new LedgerError('Choose a cancellation reason');
      if (!String(remark || '').trim()) throw new LedgerError('Enter a remark');
      return this.run('einv.cancel', { vid, ref: b.voucherLabel(v), reason: CANCEL_REASONS[reasonCode], remark: String(remark).trim() }, { Irn: v.einv.irn, CnlRsn: String(reasonCode), CnlRem: String(remark).trim() });
    }
    async generateEwb(vid) {
      const b = this.books; const v = b.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
      if (v.ewb && v.ewb.status === 'Generated') throw new LedgerError('e-Way bill ' + v.ewb.no + ' already exists');
      const bill = b.ewbJson(v);
      const bad = LK.ewbCheck(bill, { now: this.now() }); if (bad.length) throw new LedgerError(bad.join('; '));
      return this.run('ewb.generate', { vid, ref: b.voucherLabel(v) }, bill);
    }
    async updatePartB(vid, p) {
      const b = this.books; const v = b.voucher(vid); if (!v || !v.ewb || v.ewb.status !== 'Generated') throw new LedgerError('No active e-way bill');
      const veh = String(p.vehicleNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!vehicleOk(veh)) throw new LedgerError('Enter a valid vehicle number (e.g. GJ01AB1234)');
      if (!PARTB_REASONS[p.reasonCode]) throw new LedgerError('Choose the reason');
      return this.run('ewb.partB', { vid, ref: v.ewb.no, vehicleNo: veh, transMode: String(p.transMode || 1), reason: PARTB_REASONS[p.reasonCode] },
        { ewbNo: v.ewb.no, vehicleNo: veh, fromPlace: p.fromPlace || '', reasonCode: String(p.reasonCode), transMode: String(p.transMode || 1), vehicleType: p.odc ? 'O' : 'R' });
    }
    async extendEwb(vid, p) {
      const b = this.books; const v = b.voucher(vid); if (!v || !v.ewb || v.ewb.status !== 'Generated') throw new LedgerError('No active e-way bill');
      if (!EWB_EXTEND_REASONS[p.reasonCode]) throw new LedgerError('Choose the reason');
      return this.run('ewb.extend', { vid, ref: v.ewb.no, reason: EWB_EXTEND_REASONS[p.reasonCode] }, { ewbNo: v.ewb.no, remainingDistance: Number(p.remainingDistance), reasonCode: String(p.reasonCode), fromPlace: p.fromPlace || '' });
    }
    async cancelEwb(vid, reasonCode, remark) {
      const b = this.books; const v = b.voucher(vid); if (!v || !v.ewb || v.ewb.status !== 'Generated') throw new LedgerError('No active e-way bill');
      if (!EWB_CANCEL_REASONS[reasonCode]) throw new LedgerError('Choose a cancellation reason');
      return this.run('ewb.cancel', { vid, ref: v.ewb.no, reason: EWB_CANCEL_REASONS[reasonCode] }, { ewbNo: v.ewb.no, cancelRsnCode: reasonCode, cancelRmrk: remark || '' });
    }
    async uploadReturn(form, period, json) { return this.run('gst.upload', { form, period, ref: form + ' ' + period }, { form, period, json, gstin: this.books.companyGst().gstin }); }
    async fileReturn(form, period, otp) { return this.run('gst.file', { form, period, ref: form + ' ' + period }, { form, period, otp, gstin: this.books.companyGst().gstin }); }
    async download2b(period) { return this.run('2b.download', { period, ref: 'GSTR-2B ' + period }, { period, gstin: this.books.companyGst().gstin }); }
  }

  // ---------------------------------------------------------------- portal responses imported from files (no GSP)
  /** Read the IRP's response (JSON downloaded from the e-invoice portal or bulk tool) and record IRNs on matching vouchers. */
  LK.importIrnResponse = function (books, text, provider) {
    let data; try { data = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new LedgerError('Not a JSON file'); }
    const list = Array.isArray(data) ? data : data.data && Array.isArray(data.data) ? data.data : data.results ? data.results : [data];
    const out = { recorded: 0, cancelled: 0, notFound: [], errors: [] };
    const byNo = new Map();
    for (const v of books.d.vouchers) { const st = books.einvStatus(v); if (st.applicable || v.einv) byNo.set(cleanNo(books.gstDocNo(v)) + '|' + (st.docTyp || 'INV'), v); }
    for (const r0 of list) {
      const r = r0.Data && typeof r0.Data === 'object' ? Object.assign({}, r0, r0.Data) : r0;
      const irn = r.Irn || r.irn || r.IRN; if (!irn) { if (r.ErrorDetails || r.error) out.errors.push(JSON.stringify(r.ErrorDetails || r.error).slice(0, 200)); continue; }
      const dd = r.DocDtls || {};
      const no = r.DocNo || dd.No || r.docNo; const typ = r.DocTyp || dd.Typ || 'INV';
      let v = no ? byNo.get(cleanNo(no) + '|' + typ) : null;
      if (!v) v = books.d.vouchers.find(x => x.einv && x.einv.irn === String(irn).toLowerCase());
      if (!v) { out.notFound.push(no || irn); continue; }
      const status = r.Status || r.status || 'ACT';
      if (String(status).toUpperCase().startsWith('CNL') || status === 'Cancelled') {
        if (activeEinv(v)) { books.recordEInvoice(v.id, { status: 'Cancelled', cancelDt: r.CancelDate || r.CnlDt || '', reason: 'Cancelled on the portal' }); out.cancelled++; }
        continue;
      }
      if (activeEinv(v) && v.einv.irn === String(irn).toLowerCase()) continue;
      books.recordEInvoice(v.id, { status: 'Generated', irn, ackNo: r.AckNo || r.ackNo || '', ackDt: r.AckDt || r.ackDt || '', signedQr: r.SignedQRCode || r.signedQRCode || '',
        signedInvoice: r.SignedInvoice || '', schema: r.Version || '', provider: provider || 'portal (file)' });
      out.recorded++;
    }
    return out;
  };
  /** Read e-way bill numbers (JSON from the portal, or CSV lines: ewbNo,docNo,docDate,validUpto) and record them. */
  LK.importEwbList = function (books, text) {
    const out = { recorded: 0, notFound: [] };
    let rows = [];
    const s = String(text).replace(/^﻿/, '').trim();
    if (s.startsWith('{') || s.startsWith('[')) {
      const d = JSON.parse(s); const list = Array.isArray(d) ? d : d.data || d.billLists || [d];
      rows = list.map(r => ({ no: String(r.ewayBillNo || r.ewbNo || r.EwbNo || ''), docNo: r.docNo || r.DocNo, docDate: fromDmy(r.docDate || r.DocDate), validUpto: r.validUpto || r.EwbValidTill || '', date: r.ewayBillDate || r.EwbDt || '' }));
    } else {
      rows = s.split(/\r?\n/).slice(/ewb|e-way/i.test(s.split(/\r?\n/)[0]) ? 1 : 0).map(l => l.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ''))).filter(c => c.length >= 2)
        .map(c => ({ no: c[0].replace(/\D/g, ''), docNo: c[1], docDate: fromDmy(c[2]), validUpto: c[3] || '' }));
    }
    for (const r of rows) {
      if (!/^\d{12}$/.test(r.no)) continue;
      const v = books.d.vouchers.find(x => books.counts(x) && cleanNo(books.gstDocNo(x)) === cleanNo(r.docNo) && (!r.docDate || x.date === r.docDate) && (!x.ewb || x.ewb.no !== r.no));
      if (!v) { if (!books.d.vouchers.some(x => x.ewb && x.ewb.no === r.no)) out.notFound.push(r.docNo + ' (' + r.no + ')'); continue; }
      books.recordEwayBill(v.id, { op: 'import', no: r.no, date: r.date, validUpto: r.validUpto, provider: 'portal (file)' });
      out.recorded++;
    }
    return out;
  };

  // ---------------------------------------------------------------- returns: periods, filing status, due dates
  const pad2 = n => String(n).padStart(2, '0');
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  /** GST return period code MMYYYY for a date. */
  LK.gstPeriodCode = iso => iso.slice(5, 7) + iso.slice(0, 4);
  B.recordFiling = function (f) {
    if (!f.form || !/^\d{6}$/.test(String(f.period || ''))) throw new LedgerError('Invalid return period');
    if (!['Uploaded', 'Submitted', 'Filed'].includes(f.status)) throw new LedgerError('Invalid filing status');
    if (f.status === 'Filed' && f.arn !== undefined && f.arn !== '' && !/^[A-Z0-9]{10,20}$/i.test(String(f.arn))) throw new LedgerError('ARN looks wrong (letters and digits, about 15 characters)');
    const o = online(this.d); const k = f.form + '|' + f.period;
    o.filings[k] = Object.assign({}, o.filings[k] || {}, { form: f.form, period: f.period, status: f.status, arn: f.arn || (o.filings[k] || {}).arn || '', ref: f.ref || (o.filings[k] || {}).ref || '',
      at: this.nowISO(), by: (this.session && this.session.user) || 'Owner', mode: f.mode || 'manual', filedOn: f.filedOn || (f.status === 'Filed' ? this.nowISO().slice(0, 10) : '') });
    this.log('Altered', 'Company', '', f.form + ' ' + f.period + ': ' + f.status + (f.arn ? ' (ARN ' + f.arn + ')' : ''));
    return o.filings[k];
  };
  B.filing = function (form, period) { const o = this.d.gstOnline; return o && o.filings ? o.filings[form + '|' + period] || null : null; };
  /** Due dates between from and to. Dates follow the standing rules; the government sometimes extends them by notification. */
  B.gstDueDates = function (from, to) {
    const cg = this.companyGst(); if (!this.gstOn() || !cg.gstin) return [];
    const out = []; const regFrom = cg.from || this.company.booksFrom;
    const comp = cg.regType === 'Composition'; const quarterly = cg.periodicity === 'Quarterly';
    const st = this.companyStateCode();
    let y = +from.slice(0, 4) - 1, m = +from.slice(5, 7); // a year back: annual returns fall due 9 months after March
    const span = 13 + Math.ceil(daysBetween(from, to) / 28);
    for (let i = 0; i < span; i++) {
      const pStart = y + '-' + pad2(m) + '-01'; const pEnd = y + '-' + pad2(m) + '-' + pad2(lastDay(y, m));
      const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
      const next = d => ny + '-' + pad2(nm) + '-' + pad2(d);
      const period = pad2(m) + y; const qEnd = m % 3 === 0;
      if (pEnd >= regFrom) {
        const add = (form, due, label) => { if (due >= from && due <= to) out.push({ form, period, due, label, from: pStart, to: pEnd }); };
        const qLabel = () => { const q = [[4, 6, 'Apr–Jun'], [7, 9, 'Jul–Sep'], [10, 12, 'Oct–Dec'], [1, 3, 'Jan–Mar']].find(x => m >= x[0] && m <= x[1]); return q[2] + ' ' + y; };
        if (comp) { if (qEnd) add('CMP-08', next(18), 'CMP-08 ' + qLabel()); }
        else if (quarterly) {
          if (qEnd) { add('GSTR-1', next(13), 'GSTR-1 ' + qLabel()); add('GSTR-3B', next(RULES.qrmp22.includes(st) ? 22 : 24), 'GSTR-3B ' + qLabel()); }
          else { add('IFF', next(13), 'IFF (optional) ' + LK.MONTHS[m - 1] + ' ' + y); add('PMT-06', next(25), 'PMT-06 ' + LK.MONTHS[m - 1] + ' ' + y); }
        } else { add('GSTR-1', next(11), 'GSTR-1 ' + LK.MONTHS[m - 1] + ' ' + y); add('GSTR-3B', next(20), 'GSTR-3B ' + LK.MONTHS[m - 1] + ' ' + y); }
        if (m === 3) {
          const fy = (y - 1) + '-' + String(y).slice(2);
          if (comp) { const d = y + '-04-30'; if (d >= from && d <= to) out.push({ form: 'GSTR-4', period: '03' + y, due: d, label: 'GSTR-4 annual return FY ' + fy, from: (y - 1) + '-04-01', to: pEnd }); }
          else { const d = y + '-12-31'; if (d >= from && d <= to) out.push({ form: 'GSTR-9', period: '03' + y, due: d, label: 'GSTR-9 annual return FY ' + fy + ' (optional up to Rs 2 crore turnover)', from: (y - 1) + '-04-01', to: pEnd }); }
        }
      }
      m++; if (m > 12) { m = 1; y++; }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due));
  };

  // ---------------------------------------------------------------- notifications
  /** Things that need attention on `asOf` (date). [{ level: error|warn|info, kind, title, detail, ref }] */
  B.gstNotifications = function (asOf, nowIso) {
    const out = [];
    nowIso = nowIso || this.nowISO();
    if (this.gstOn() && this.companyGst().gstin) {
      for (const d of this.gstDueDates(addDays(asOf, -90), addDays(asOf, 15))) {
        const f = this.filing(d.form, d.period);
        if (f && f.status === 'Filed') continue;
        if (d.form === 'IFF' || d.form === 'PMT-06') { if (d.due < asOf) continue; }
        const days = daysBetween(asOf, d.due);
        if (d.due < asOf) out.push({ level: 'error', kind: 'return', title: d.label + ' is overdue', detail: 'Was due on ' + fmtDate(d.due) + ' (' + (-days) + ' day' + (days === -1 ? '' : 's') + ' ago)' + (f ? ' · ' + f.status : ''), ref: d });
        else out.push({ level: days <= 5 ? 'warn' : 'info', kind: 'return', title: d.label + ' due ' + (days === 0 ? 'today' : 'in ' + days + ' day' + (days === 1 ? '' : 's')), detail: 'Due on ' + fmtDate(d.due) + (f ? ' · ' + f.status : ''), ref: d });
      }
    }
    const s = this.gstOnlineSettings();
    if (s.einvoice) {
      let pending = 0, expiring = 0, expired = 0, rejected = 0, oldest = null;
      for (const v of this.d.vouchers) {
        if (v.date > asOf || activeEinv(v) || (v.einv && v.einv.status === 'Cancelled')) continue;
        const st = this.einvStatus(v); if (!st.applicable) continue;
        pending++; if (v.einvError) rejected++;
        const age = daysBetween(v.date, asOf);
        if (s.aato10cr) { if (age > RULES.irnDaysLimit) expired++; else if (age >= RULES.irnDaysLimit - 5) expiring++; }
        if (!oldest || v.date < oldest) oldest = v.date;
      }
      if (expired) out.push({ level: 'error', kind: 'einv', title: expired + ' invoice' + (expired === 1 ? ' is' : 's are') + ' older than 30 days without an e-invoice', detail: 'The IRP will refuse them (AATO Rs 10 crore or more). Check with your tax adviser.' });
      if (expiring) out.push({ level: 'warn', kind: 'einv', title: expiring + ' invoice' + (expiring === 1 ? '' : 's') + ' reach the 30-day e-invoice limit within 5 days', detail: 'Generate the e-invoices now (Alt+G > e-Invoice).' });
      if (pending) out.push({ level: rejected ? 'warn' : 'info', kind: 'einv', title: pending + ' e-invoice' + (pending === 1 ? '' : 's') + ' pending' + (rejected ? ' (' + rejected + ' rejected)' : ''), detail: 'Oldest from ' + fmtDate(oldest) + '.' });
    }
    if (s.ewb) {
      let soon = 0, missing = 0;
      for (const v of this.d.vouchers) {
        if (v.ewb && v.ewb.status === 'Generated' && v.ewb.validUpto) { const h = hoursBetween(nowIso, v.ewb.validUpto); if (h > -RULES.ewbExtendWindowHours && h < 12) soon++; }
        else if (!v.ewb && v.date <= asOf && daysBetween(v.date, asOf) <= 7) { const st = this.ewbStatus(v); if (st.required) missing++; }
      }
      if (soon) out.push({ level: 'warn', kind: 'ewb', title: soon + ' e-way bill' + (soon === 1 ? '' : 's') + ' expire within 12 hours', detail: 'Extend them (from 8 hours before to 8 hours after expiry) if the goods are still moving.' });
      if (missing) out.push({ level: 'info', kind: 'ewb', title: missing + ' recent voucher' + (missing === 1 ? ' needs' : 's need') + ' an e-way bill', detail: 'Movement of goods above the threshold needs an e-way bill before dispatch.' });
    }
    const o = this.d.gstOnline;
    if (o && o.queue && o.queue.length) {
      const failed = o.queue.filter(j => j.status === 'failed').length; const waiting = o.queue.length - failed;
      if (waiting) out.push({ level: 'warn', kind: 'queue', title: waiting + ' online action' + (waiting === 1 ? '' : 's') + ' waiting to be sent', detail: 'They will be retried automatically. Last error: ' + o.queue[o.queue.length - 1].error });
      if (failed) out.push({ level: 'error', kind: 'queue', title: failed + ' online action' + (failed === 1 ? '' : 's') + ' failed', detail: 'Open the GST online log to retry or remove them.' });
    }
    if (this.msmeSuppliers().length) {
      const r = this.msmeReport(asOf);
      if (r.totals.overdue) out.push({ level: 'warn', kind: 'msme', title: 'MSME payments overdue: ' + LK.fmtAmount(r.totals.overdue), detail: r.section + ': unpaid beyond 15/45 days is not deductible until paid.' });
      if (r.totals.dueSoon) out.push({ level: 'info', kind: 'msme', title: 'MSME payments due within 7 days: ' + LK.fmtAmount(r.totals.dueSoon), detail: r.section });
    }
    const rank = { error: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  };

  // ---------------------------------------------------------------- GSTR-2B, reconciliation, IMS
  const amt = x => Math.round((Number(x) || 0) * 100);
  /** Parse a GSTR-2B JSON downloaded from the GST portal. */
  LK.parseGstr2b = function (text) {
    let j; try { j = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new LedgerError('Not a JSON file'); }
    const d = j.data || j;
    const doc = d.docdata || (d.docdetails) || d;
    const period = String(d.rtnprd || j.rtnprd || '');
    if (!/^\d{6}$/.test(period)) throw new LedgerError('This does not look like a GSTR-2B file (no return period)');
    const docs = [];
    const take = (list, type) => {
      for (const s of list || []) {
        const ctin = String(s.ctin || '').toUpperCase(); const trdnm = s.trdnm || '';
        const arr = s.inv || s.nt || s.doc || [];
        for (const x of arr) {
          const items = x.items || x.itms || [];
          const sum = k => items.length ? items.reduce((t, it) => t + amt((it.itm_det || it)[k]), 0) : amt(x[k]);
          docs.push({ type: type === 'CDNR' ? (String(x.typ || x.ntty || 'C').toUpperCase().startsWith('D') ? 'DN' : 'CN') : type, ctin, trdnm,
            inum: String(x.inum || x.ntnum || x.nt_num || ''), dt: fromDmy(x.dt || x.ntdt || x.idt), val: amt(x.val), pos: String(x.pos || ''), rev: String(x.rev || 'N'),
            itcavl: String(x.itcavl || 'Y'), rsn: String(x.rsn || ''), txval: sum('txval'), igst: sum('igst') || sum('iamt'), cgst: sum('cgst') || sum('camt'), sgst: sum('sgst') || sum('samt'),
            cess: sum('cess') || sum('csamt'), supprd: String(s.supprd || ''), supfildt: fromDmy(s.supfildt || ''), irn: x.irn || '' });
        }
      }
    };
    take(doc.b2b, 'B2B'); take(doc.b2ba, 'B2BA'); take(doc.cdnr, 'CDNR');
    return { period, gstin: String(d.gstin || j.gstin || '').toUpperCase(), generated: String(d.gendt || ''), docs };
  };
  B.import2B = function (p) {
    if (!p || !/^\d{6}$/.test(p.period)) throw new LedgerError('Invalid GSTR-2B');
    const gstin = this.companyGst().gstin;
    if (p.gstin && gstin && p.gstin !== gstin) throw new LedgerError('This GSTR-2B belongs to GSTIN ' + p.gstin + ', not ' + gstin);
    online(this.d).gst2b[p.period] = { period: p.period, generated: p.generated || '', imported: this.nowISO(), docs: p.docs };
    this.log('Altered', 'Company', '', 'GSTR-2B ' + p.period + ' imported (' + p.docs.length + ' documents)');
    return p.docs.length;
  };
  const imsKey = d => d.ctin + '|' + cleanNo(d.inum) + '|' + d.type;
  B.setImsAction = function (keys, action, remark) {
    if (!['Accepted', 'Rejected', 'Pending', 'No action'].includes(action)) throw new LedgerError('Choose Accept, Reject or Pending');
    const o = online(this.d); const at = this.nowISO(); const user = (this.session && this.session.user) || 'Owner';
    for (const k of [].concat(keys)) { if (action === 'No action') delete o.ims[k]; else o.ims[k] = { action, at, user, remark: String(remark || '').slice(0, 200) }; }
    this.log('Altered', 'Company', '', 'IMS: ' + [].concat(keys).length + ' document(s) marked ' + action);
  };
  /** Match purchase vouchers with GSTR-2B. Rows: { status, doc (2B), v (voucher), diffs, key, ims } */
  B.reconcile2B = function (period) {
    const o = this.d.gstOnline || {}; const r2b = o.gst2b && o.gst2b[period];
    if (!r2b) return null;
    const y = +period.slice(2), m = +period.slice(0, 2);
    const from = y + '-' + pad2(m) + '-01', to = y + '-' + pad2(m) + '-' + pad2(lastDay(y, m));
    const fyFrom = this.fyStart(from), fyTo = this.fyEnd(from);
    const books = [];
    for (const v of this.d.vouchers) {
      if (!this.counts(v) || v.date < fyFrom || v.date > fyTo) continue;
      const g = this.gstInfo(v); if (!g || g.flow !== 'in' || !g.gstin || g.overseas) continue;
      const tax = { i: g.charged.i, c: g.charged.c, s: g.charged.s, cs: g.charged.cs };
      const txval = g.rows.reduce((t, r) => t + r.txval, 0);
      books.push({ v, g, ctin: g.gstin, no: cleanNo(v.ref || ''), date: v.date, type: g.doc === 'dn' ? 'DN' : g.doc === 'cn' ? 'CN' : 'B2B', txval, tax, used: false });
    }
    const rows = []; const tol = 100;
    const cmp = (d, b) => {
      const diffs = [];
      if (Math.abs(d.txval - b.txval) > tol) diffs.push('Taxable ' + LK.fmtAmount(d.txval) + ' vs ' + LK.fmtAmount(b.txval));
      const dt = d.igst + d.cgst + d.sgst + d.cess, bt = b.tax.i + b.tax.c + b.tax.s + b.tax.cs;
      if (Math.abs(dt - bt) > tol) diffs.push('Tax ' + LK.fmtAmount(dt) + ' vs ' + LK.fmtAmount(bt));
      if ((d.igst > 0) !== (b.tax.i > 0) && dt) diffs.push('IGST/CGST-SGST differ');
      if (d.dt && d.dt !== b.date) diffs.push('Date ' + fmtDate(d.dt) + ' vs ' + fmtDate(b.date));
      return diffs;
    };
    for (const d of r2b.docs) {
      const t = d.type === 'B2BA' ? 'B2B' : d.type;
      const key = imsKey(d);
      let b = books.find(x => !x.used && x.ctin === d.ctin && x.type === t && x.no && x.no === cleanNo(d.inum));
      let status;
      if (b) { b.used = true; const diffs = cmp(d, b); status = diffs.length ? 'Mismatch' : 'Matched'; rows.push({ status, doc: d, v: b.v, diffs, key, ims: (o.ims || {})[key] || null }); continue; }
      b = books.find(x => !x.used && x.ctin === d.ctin && x.type === t && (!d.dt || Math.abs(daysBetween(d.dt, x.date)) <= 5) && Math.abs(x.txval - d.txval) <= tol && Math.abs((x.tax.i + x.tax.c + x.tax.s + x.tax.cs) - (d.igst + d.cgst + d.sgst + d.cess)) <= tol);
      if (b) { b.used = true; rows.push({ status: 'Probable', doc: d, v: b.v, diffs: ['Invoice no. ' + d.inum + ' vs ' + (b.v.ref || '(blank)')].concat(cmp(d, b).filter(x => !/^Date/.test(x))), key, ims: (o.ims || {})[key] || null }); continue; }
      rows.push({ status: 'In 2B only', doc: d, v: null, diffs: [], key, ims: (o.ims || {})[key] || null });
    }
    for (const b of books) if (!b.used && b.date >= from && b.date <= to) rows.push({ status: 'In books only', doc: null, v: b.v, diffs: [], key: '', ims: null, book: { ctin: b.ctin, no: b.v.ref || '', txval: b.txval, tax: b.tax } });
    const count = s => rows.filter(r => r.status === s).length;
    return { period, generated: r2b.generated, rows, summary: { matched: count('Matched'), mismatch: count('Mismatch'), probable: count('Probable'), only2b: count('In 2B only'), onlyBooks: count('In books only') } };
  };
  /** IMS actions as a list (for the portal or a GSP). */
  B.imsExport = function () {
    const o = this.d.gstOnline || {}; const ims = o.ims || {};
    return Object.entries(ims).map(([k, a]) => { const [ctin, inum, type] = k.split('|'); return { ctin, inum, doctyp: type, action: a.action === 'Accepted' ? 'A' : a.action === 'Rejected' ? 'R' : 'P', remark: a.remark, at: a.at }; });
  };

  // ---------------------------------------------------------------- MSME suppliers and the 15/45-day rule
  const MSME_TYPES = ['Micro', 'Small', 'Medium'];
  B.msmeSuppliers = function () {
    return this.d.ledgers.filter(l => (l.msmeType === 'Micro' || l.msmeType === 'Small') && l.msmeActivity !== 'Trader');
  };
  LK.msmeSection = fyStart => (fyStart >= '2026-04-01' ? 'Section 37(2)(g), Income-tax Act 2025' : 'Section 43B(h), Income-tax Act 1961');
  /** Bills of micro/small suppliers with due dates (15 days, or the agreed credit period up to 45 days), settled first-in first-out. */
  B.msmeReport = function (asOf, opts) {
    opts = opts || {};
    const res = { asOf, section: LK.msmeSection(this.fyStart(asOf)), suppliers: [], totals: { open: 0, overdue: 0, dueSoon: 0, paidLate: 0 } };
    const vs = this.sortedVouchers().filter(v => this.counts(v) && v.date <= asOf);
    for (const l of this.msmeSuppliers()) {
      const days = Math.min(45, Number(l.msmeCreditDays) > 0 ? Number(l.msmeCreditDays) : 15);
      const bills = []; let credit = 0;
      const addBill = (date, amount, label, vid) => {
        const b = { date, amount, open: amount, label, vid, due: addDays(date, days), paidOn: null };
        if (credit > 0) { const use = Math.min(credit, b.open); b.open -= use; credit -= use; if (!b.open) b.paidOn = date; }
        bills.push(b);
      };
      if ((l.opening || 0) < 0) addBill(this.company.booksFrom, -l.opening, 'Opening balance', null);
      else if ((l.opening || 0) > 0) credit += l.opening;
      for (const v of vs) {
        for (const e of v.entries) {
          if (e.ledgerId !== l.id || !e.amount) continue;
          if (e.amount < 0) addBill(v.date, -e.amount, this.voucherLabel(v) + (v.ref ? ' · ' + v.ref : ''), v.id);
          else {
            let pay = e.amount;
            for (const b of bills) { if (!pay) break; if (!b.open) continue; const use = Math.min(pay, b.open); b.open -= use; pay -= use; if (!b.open) b.paidOn = v.date; }
            credit += pay;
          }
        }
      }
      const rows = bills.map(b => {
        let status, over = 0;
        if (b.open) { over = daysBetween(b.due, asOf); status = over > 0 ? 'Overdue by ' + over + ' day' + (over === 1 ? '' : 's') : over === 0 ? 'Due today' : 'Due in ' + (-over) + ' day' + (over === -1 ? '' : 's'); }
        else { const late = daysBetween(b.due, b.paidOn); status = late > 0 ? 'Paid ' + late + ' day' + (late === 1 ? '' : 's') + ' late' : 'Paid on time'; if (late > 0) res.totals.paidLate += b.amount; }
        if (b.open) { res.totals.open += b.open; if (over > 0) res.totals.overdue += b.open; else if (over >= -7) res.totals.dueSoon += b.open; }
        return Object.assign({}, b, { status, overdueDays: b.open ? Math.max(0, over) : 0 });
      });
      if (opts.openOnly) rows.splice(0, rows.length, ...rows.filter(r => r.open));
      res.suppliers.push({ ledgerId: l.id, name: l.name, type: l.msmeType, udyam: l.udyam || '', activity: l.msmeActivity || '', creditDays: days, bills: rows,
        open: rows.reduce((t, r) => t + r.open, 0), overdue: rows.filter(r => r.open && r.overdueDays > 0).reduce((t, r) => t + r.open, 0) });
    }
    return res;
  };
  /** Year-end check: amounts for bills of the year still unpaid at year end after their due date (deductible only when paid). */
  B.msmeYearEnd = function (fyStart) {
    const fyEnd = this.fyEnd(fyStart);
    const r = this.msmeReport(fyEnd);
    let total = 0; const rows = [];
    for (const s of r.suppliers) for (const b of s.bills) {
      if (b.date < fyStart || !b.open || b.due >= fyEnd) continue;
      total += b.open; rows.push({ supplier: s.name, date: b.date, label: b.label, due: b.due, open: b.open });
    }
    return { fyStart, fyEnd, section: LK.msmeSection(fyStart), total, rows };
  };

  // ---------------------------------------------------------------- GSTR-9 (annual return) tables from the books
  B.gstr9 = function (fyStart) {
    const from = fyStart, to = this.fyEnd(fyStart);
    const z = () => ({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
    const add = (t, r, k) => { t.txval += k * r.txval; t.iamt += k * r.iamt; t.camt += k * r.camt; t.samt += k * r.samt; t.csamt += k * r.csamt; };
    const T4 = { b2c: z(), b2b: z(), exp: z(), sez: z(), deemed: z(), at: z(), rchrg: z(), cr_nt: z(), dr_nt: z() };
    const T5 = { zero_rtd: z(), sez: z(), rchrg: z(), exmt: z(), nil: z(), non_gst: z(), cr_nt: z(), dr_nt: z() };
    const T6 = { inputs: z(), capital: z(), services: z(), rcm_unreg: z(), rcm_reg: z(), imp_goods: z(), imp_svc: z() };
    const T7 = { inelig: z() };
    for (const { v, g } of this.gstVouchers(from, to)) {
      if (!g || g.status === 'none') continue;
      const notes = g.doc === 'cn' ? 'cr_nt' : g.doc === 'dn' ? 'dr_nt' : null;
      for (const r of g.rows) {
        const row = { txval: r.txval, iamt: r.iamt, camt: r.camt, samt: r.samt, csamt: r.csamt };
        if (g.flow === 'out') {
          const nilTax = r.taxability === 'Exempt' ? 'exmt' : r.taxability === 'Nil Rated' ? 'nil' : r.taxability === 'Non-GST' ? 'non_gst' : null;
          if (nilTax) { add(T5[nilTax], row, 1); continue; }
          const noPay = g.zero === 'WOPAY' || g.zero === 'SEWOP';
          if (notes) { add(noPay ? T5[notes] : T4[notes], row, 1); continue; }
          if (g.zero === 'WOPAY') add(T5.zero_rtd, row, 1); else if (g.zero === 'SEWOP') add(T5.sez, row, 1);
          else if (g.zero === 'WPAY') add(T4.exp, row, 1); else if (g.zero === 'SEWP') add(T4.sez, row, 1);
          else if (g.gstin) add(T4.b2b, row, 1); else add(T4.b2c, row, 1);
        } else {
          if (g.rcm) { add(T4.rchrg, row, g.sign); add(g.importServices ? T6.imp_svc : g.gstin ? T6.rcm_reg : T6.rcm_unreg, row, g.sign); continue; }
          if (!g.itc) continue;
          if (r.inelig) { add(T7.inelig, row, g.sign); }
          const ledger = null;
          const cap = (v.entries || []).some(e => { const l = this.ledger(e.ledgerId); return l && l.groupId && this.isUnder(l.groupId, 'Fixed Assets'); });
          add(g.importGoods ? T6.imp_goods : r.type === 'Services' ? T6.services : cap ? T6.capital : T6.inputs, row, g.sign);
          void ledger;
        }
      }
    }
    const sum = (...ts) => ts.reduce((s, t) => { add(s, t, 1); return s; }, z());
    const t4n = sum(T4.b2c, T4.b2b, T4.exp, T4.sez, T4.deemed, T4.at, T4.rchrg, T4.dr_nt); const t4cn = T4.cr_nt;
    const t4total = sum(t4n); add(t4total, t4cn, -1);
    // 8A: ITC as per GSTR-2B of the year (imported files)
    const o = this.d.gstOnline || {}; const t8a = z(); let have2b = 0;
    for (const p of Object.values(o.gst2b || {})) {
      const y = +p.period.slice(2), m = +p.period.slice(0, 2); const d = y + '-' + pad2(m) + '-01';
      if (d < from || d > to) continue; have2b++;
      for (const x of p.docs) { if (x.itcavl === 'N') continue; const k = x.type === 'CN' ? -1 : 1; add(t8a, { txval: x.txval, iamt: x.igst, camt: x.cgst, samt: x.sgst, csamt: x.cess }, k); }
    }
    const t6b = sum(T6.inputs, T6.capital, T6.services);
    const t8d = sum(t8a); add(t8d, t6b, -1);
    return { fyStart: from, fyEnd: to, gstin: this.companyGst().gstin, t4: Object.assign({}, T4, { total: t4total }), t5: T5, t6: Object.assign({}, T6, { b: t6b }), t7: T7,
      t8: { a: t8a, b: t6b, d: t8d, have2b }, t17: this.hsnSummary(from, to, 'out'), t18: this.hsnSummary(from, to, 'in') };
  };
  /** Draft GSTR-9 JSON (tables 4, 5, 6, 8, 17, 18). Check it in the GSTR-9 offline tool before filing. */
  B.gstr9Json = function (fyStart) {
    const g = this.gstr9(fyStart);
    const T = t => ({ txval: r2(t.txval), iamt: r2(t.iamt), camt: r2(t.camt), samt: r2(t.samt), csamt: r2(t.csamt) });
    const map = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, T(v)]));
    const hsn = rows => ({ items: (rows || []).map(r => ({ hsn_sc: r.hsn, uqc: r.uqc || 'NA', desc: (r.desc || '').slice(0, 30), isconcesstional: 'N', qty: r3((r.qty || 0) / 1000), txval: r2(r.txval), rt: r.rt, iamt: r2(r.iamt || 0), camt: r2(r.camt || 0), samt: r2(r.samt || 0), csamt: r2(r.csamt || 0) })) });
    return { gstin: g.gstin, fp: '03' + g.fyEnd.slice(0, 4), table4: map(g.t4), table5: map(g.t5), table6: map(g.t6), table7: map(g.t7), table8: { itc_2b: T(g.t8.a), itc_tot: T(g.t8.b), differenceABCD: T(g.t8.d) },
      table17: hsn(g.t17.rows || g.t17), table18: hsn(g.t18.rows || g.t18), _note: 'Draft from LedgerKey ' + (LK.APP_VERSION || '') + ': check every table in the GSTR-9 offline tool before filing.' };
  };

  Object.assign(LK, { GST_ONLINE_RULES: RULES, EINV_SUP_TYPES: SUP_TYPES, EINV_CANCEL_REASONS: CANCEL_REASONS, EWB_CANCEL_REASONS, EWB_EXTEND_REASONS, PARTB_REASONS, TRANS_MODES, MSME_TYPES,
    TestPortal, GstGateway, istDate, dmyDate: dmy, fromDmy, imsKey, vehicleOk });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
