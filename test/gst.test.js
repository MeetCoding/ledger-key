const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
const Q = 1000;
const GSTIN = { co: '24AAACL1234A1ZF', mh: '27AABCS9876B1Z3', ka: '29AAFCM4321C1ZT', tn: '33AAAPZ1111D1ZD' };

function setup(opts) {
  opts = opts || {};
  const b = new LK.Books(LK.newCompanyData({ name: 'GST Co', fyStart: '2025-04-01', state: 'Gujarat' }));
  b.setCompanyGst(Object.assign({ gstin: GSTIN.co, regType: 'Regular', periodicity: 'Monthly' }, opts.co || {}));
  const tax = b.ensureGstLedgers();
  const G = n => b.groupByName(n).id;
  const nos = b.createUnit({ symbol: 'Nos', formalName: 'Numbers', decimals: 0 });
  const L = {
    cash: b.ledgerByName('Cash').id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id,
    local: b.createLedger({ name: 'Local Traders', groupId: G('Sundry Debtors'), state: 'Gujarat', regType: 'Regular', gstin: '24AABCS9876B1Z' + LK.gstinCheckChar('24AABCS9876B1Z') }).id,
    mh: b.createLedger({ name: 'Mumbai Mart', groupId: G('Sundry Debtors'), state: 'Maharashtra', regType: 'Regular', gstin: GSTIN.mh }).id,
    walkin: b.createLedger({ name: 'Walk-in Delhi', groupId: G('Sundry Debtors'), state: 'Delhi', regType: 'Unregistered' }).id,
    walkinGj: b.createLedger({ name: 'Walk-in Gujarat', groupId: G('Sundry Debtors'), state: 'Gujarat', regType: 'Consumer' }).id,
    foreign: b.createLedger({ name: 'Dubai LLC', groupId: G('Sundry Debtors'), country: 'UAE', regType: 'Overseas' }).id,
    supplier: b.createLedger({ name: 'Karnataka Supplies', groupId: G('Sundry Creditors'), state: 'Karnataka', regType: 'Regular', gstin: GSTIN.ka }).id,
    unreg: b.createLedger({ name: 'Local Transporter', groupId: G('Sundry Creditors'), state: 'Gujarat', regType: 'Unregistered' }).id,
    freight: b.createLedger({ name: 'Freight Inward', groupId: G('Direct Expenses'), gst: { taxability: 'Taxable', rate: 500, hsn: '996511', type: 'Services' } }).id,
    consult: b.createLedger({ name: 'Consulting Income', groupId: G('Sales Accounts'), gst: { taxability: 'Taxable', rate: 1800, hsn: '998311' } }).id
  };
  const main = b.mainGodown().id;
  const widget = b.createItem({ name: 'Widget', unitId: nos.id, hsn: '84713010', gst: { history: [{ from: '', taxability: 'Taxable', rate: 1200 }, { from: '2025-09-22', taxability: 'Taxable', rate: 1800 }] } });
  const rice = b.createItem({ name: 'Rice', unitId: nos.id, hsn: '1006', gst: { history: [{ taxability: 'Exempt' }] } });
  const T = n => b.vtypeByName(n).id;
  /** Item invoice with tax ledgers filled the way voucher entry fills them. */
  function invoice(type, date, party, lines, extra) {
    extra = extra || {};
    const base = b.vtype(T(type)).base;
    const hs = (base === 'Sales' || base === 'Debit Note') ? 1 : -1; // party side
    const alloc = extra.alloc || ((base === 'Sales' || base === 'Credit Note') ? L.sales : L.purchase);
    const dir = (base === 'Sales' || base === 'Debit Note') ? 'out' : 'in';
    const items = lines.map(([item, qty, rate]) => ({ itemId: item.id, godownId: main, qty: qty * Q, rate, amount: qty * rate, dir }));
    const itemTotal = items.reduce((s, x) => s + x.amount, 0);
    const v = { typeId: T(type), date, mode: 'item', partyId: party, allocLedgerId: alloc, items, pos: extra.pos || '', rcm: !!extra.rcm, orderIds: extra.orderIds || [] };
    const extras = (extra.extras || []).slice();
    v.entries = [{ ledgerId: party, amount: 0 }, { ledgerId: alloc, amount: -hs * itemTotal }].concat(extras.map(([lid, amt]) => ({ ledgerId: lid, amount: -hs * amt })));
    if (!extra.noTax) {
      const auto = b.gstAutoTax(v);
      for (const h of ['IGST', 'CGST', 'SGST', 'Cess']) {
        const amt = auto.amounts[h] + ((extra.taxAdjust || {})[h] || 0);
        if (amt) v.entries.push({ ledgerId: tax[h], amount: -hs * amt });
      }
    }
    v.entries[0].amount = -v.entries.slice(1).reduce((s, e) => s + e.amount, 0);
    return b.saveVoucher(v);
  }
  return { b, L, T, tax, nos, main, widget, rice, invoice };
}

test('GSTIN check digit and state codes', () => {
  assert.equal(LK.checkGstin('27AAPFU0939F1ZV').ok, true);
  assert.equal(LK.checkGstin('29AAGCB7383J1Z4').ok, true);
  assert.equal(LK.checkGstin('27AAPFU0939F1ZX').ok, false);
  assert.equal(LK.checkGstin('27AAPFU0939F1Z').ok, false);
  assert.equal(LK.checkGstin('40AAPFU0939F1ZV').ok, false);
  assert.equal(LK.stateCode('Gujarat'), '24');
  assert.equal(LK.stateCode('Jammu and Kashmir'), '01');
  assert.equal(LK.stateCode('24-Gujarat'), '24');
  assert.equal(LK.stateCode('Orissa'), '21');
  assert.equal(LK.stateCode('Nowhere'), '');
});

test('company GST details are validated', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'X', fyStart: '2025-04-01', state: 'Gujarat' }));
  assert.throws(() => b.setCompanyGst({ gstin: GSTIN.mh }), /does not match the company state/);
  assert.throws(() => b.setCompanyGst({ gstin: '24AAACL1234A1ZG' }), /check digit/);
  b.setCompanyGst({ gstin: GSTIN.co, periodicity: 'Quarterly' });
  assert.equal(b.gstOn(), true);
  assert.deepEqual(b.gstPeriod('2025-08-14'), { from: '2025-07-01', to: '2025-09-30' });
  const led = b.ensureGstLedgers();
  assert.ok(led.IGST && led.CGST && led.SGST && led.Cess);
  assert.equal(b.taxHead(led.CGST), 'CGST');
  assert.deepEqual(b.ensureGstLedgers(), led, 'second call reuses the ledgers');
});

test('rate rules: slab validity and B2CL limit', () => {
  assert.equal(LK.gstRateCheck(1800, '2026-01-01').warn, undefined);
  assert.match(LK.gstRateCheck(1200, '2025-10-01').warn, /withdrawn/);
  assert.equal(LK.gstRateCheck(1200, '2025-09-21').warn, undefined);
  assert.match(LK.gstRateCheck(4000, '2025-09-01').warn, /from 22 Sep 2025/);
  assert.equal(LK.b2clLimit('2025-01-01'), 10000000);
  assert.equal(LK.b2clLimit('2024-07-31'), 25000000);
});

test('intra-state sale splits CGST/SGST; inter-state charges IGST; dated item rates apply', () => {
  const { b, L, widget, invoice } = setup();
  const v1 = invoice('Sales', '2025-10-05', L.local, [[widget, 10, 100000]]); // 10 x 1000.00 at 18%
  assert.equal(v1.gst.status, 'ok');
  assert.equal(v1.gst.inter, false);
  assert.deepEqual(v1.gst.computed, { i: 0, c: 90000, s: 90000, cs: 0 });
  assert.equal(v1.gst.value, 1180000);
  const v2 = invoice('Sales', '2025-10-06', L.mh, [[widget, 2, 50000]]);
  assert.equal(v2.gst.inter, true);
  assert.equal(v2.gst.pos, '27');
  assert.deepEqual(v2.gst.computed, { i: 18000, c: 0, s: 0, cs: 0 });
  const old = invoice('Sales', '2025-09-10', L.local, [[widget, 1, 100000]]);
  assert.equal(old.gst.rows[0].rt, 12, 'rate before 22 Sep 2025 comes from the older history entry');
  // place of supply override turns an intra-state party into an inter-state supply
  const v3 = invoice('Sales', '2025-10-07', L.local, [[widget, 1, 100000]], { pos: 'Tamil Nadu' });
  assert.equal(v3.gst.inter, true);
  assert.equal(v3.gst.computed.i, 18000);
});

test('tax mismatch and missing details make a voucher uncertain', () => {
  const { b, L, widget, invoice, nos } = setup();
  const v = invoice('Sales', '2025-10-05', L.local, [[widget, 1, 100000]], { taxAdjust: { CGST: 1000 } });
  assert.equal(v.gst.status, 'uncertain');
  assert.match(v.gst.issues.find(x => x.level === 'error').msg, /CGST charged/);
  // within ₹1 the books win and the voucher stays certain
  const v2 = invoice('Sales', '2025-10-05', L.local, [[widget, 1, 100000]], { taxAdjust: { CGST: 50 } });
  assert.equal(v2.gst.status, 'ok');
  assert.equal(v2.gst.rows[0].camt, 9050);
  const bare = b.createItem({ name: 'No Rate', unitId: nos.id });
  const v3 = invoice('Sales', '2025-10-05', L.local, [[bare, 1, 1000]], { noTax: true });
  assert.equal(v3.gst.status, 'uncertain');
  const r1 = b.gstr1('2025-10-01', '2025-10-31');
  assert.equal(r1.counts.uncertain, 2);
  assert.equal(r1.counts.included, 1);
  // fixing the master and recomputing clears it
  b.alterItem(bare.id, { gst: { history: [{ taxability: 'Taxable', rate: 500 }] } });
  b.refreshGst([v3.id]);
  assert.equal(b.voucher(v3.id).gst.status, 'uncertain', 'still uncertain: the tax ledgers were not charged');
});

test('GSTR-1 sections: B2B, B2CL, B2CS, EXP, CDNR, NIL, HSN and documents', () => {
  const { b, L, T, widget, rice, invoice } = setup({ co: { lut: true } });
  invoice('Sales', '2025-10-02', L.mh, [[widget, 2, 100000]]);              // B2B inter
  invoice('Sales', '2025-10-03', L.local, [[widget, 1, 100000]]);           // B2B intra
  invoice('Sales', '2025-10-04', L.walkin, [[widget, 1, 9000000]]);         // B2CL: inter, unregistered, value > 1 lakh
  invoice('Sales', '2025-10-05', L.walkin, [[widget, 1, 50000]]);           // B2CS inter
  invoice('Sales', '2025-10-06', L.walkinGj, [[widget, 1, 50000]]);         // B2CS intra
  invoice('Sales', '2025-10-07', L.foreign, [[widget, 5, 100000]]);         // EXP without payment (LUT)
  invoice('Sales', '2025-10-08', L.local, [[rice, 10, 5000]]);              // exempt -> NIL, intra B2B
  const cn = invoice('Credit Note', '2025-10-20', L.mh, [[widget, 1, 100000]]); // CDNR
  const cancelled = invoice('Sales', '2025-10-21', L.local, [[widget, 1, 1000]]);
  b.cancelVoucher(cancelled.id);
  invoice('Purchase', '2025-10-10', L.supplier, [[widget, 3, 60000]]);      // inward: not relevant for GSTR-1
  const r = b.gstr1('2025-10-01', '2025-10-31');
  const S = k => r.summary.find(x => x.key === k);
  assert.equal(S('b2b').count, 2, 'the exempt-only invoice goes to Nil Rated, not B2B');
  assert.equal(S('b2b').txval, 300000);
  assert.equal(S('b2b').i, 36000);
  assert.equal(S('b2b').c, 9000);
  assert.equal(S('b2cl').count, 1);
  assert.equal(S('b2cs').count, 2);
  assert.equal(S('exp').count, 1);
  assert.equal(S('exp').i, 0, 'LUT: no IGST on exports');
  assert.equal(S('cdnr').count, 1);
  assert.equal(S('cdnr').txval, -100000);
  assert.equal(S('nil').txval, 50000);
  assert.equal(r.nil.INTRAB2B.expt, 50000);
  assert.equal(r.b2cs.length, 2);
  assert.ok(r.b2cs.some(x => x.sply_ty === 'INTER' && x.pos === '07' && x.iamt === 9000));
  assert.ok(r.b2cs.some(x => x.sply_ty === 'INTRA' && x.pos === '24' && x.camt === 4500));
  const docs = r.docs.find(d => d.docNum === 1);
  assert.equal(docs.total, 8); assert.equal(docs.cancel, 1); assert.equal(docs.net, 7);
  assert.equal(r.docs.find(d => d.docNum === 5).total, 1);
  const widgetB2B = r.hsn.b2b.find(x => x.hsn === '84713010');
  assert.equal(widgetB2B.qty, 2 * Q, '3 sold minus 1 returned');
  assert.equal(widgetB2B.uqc, 'NOS');
  // JSON
  const j = b.gstr1Json(r);
  assert.equal(j.gstin, GSTIN.co); assert.equal(j.fp, '102025');
  const mh = j.b2b.find(x => x.ctin === GSTIN.mh);
  assert.deepEqual(mh.inv[0], { inum: '1', idt: '02-10-2025', val: 2360, pos: '27', rchrg: 'N', inv_typ: 'R', itms: [{ num: 1, itm_det: { rt: 18, txval: 2000, iamt: 360, csamt: 0 } }] });
  assert.equal(j.b2cl[0].pos, '07');
  assert.equal(j.exp[0].exp_typ, 'WOPAY');
  assert.equal(j.cdnr[0].nt[0].ntty, 'C');
  assert.equal(j.cdnr[0].nt[0].val, 1180);
  assert.deepEqual(j.nil.inv, [{ sply_ty: 'INTRAB2B', expt_amt: 500, nil_amt: 0, ngsup_amt: 0 }]);
  assert.equal(j.doc_issue.doc_det[0].doc_num, 1);
  assert.equal(j.hsn.hsn_b2b.find(x => x.hsn_sc === '84713010').qty, 2);
  void T; void cn;
});

test('GSTR-3B: outward, reverse charge, ITC and set-off', () => {
  const { b, L, T, tax, widget, invoice } = setup();
  invoice('Sales', '2025-10-02', L.mh, [[widget, 10, 100000]]);   // IGST 18,000.00
  invoice('Sales', '2025-10-03', L.local, [[widget, 10, 100000]]); // CGST 9,000 + SGST 9,000
  invoice('Purchase', '2025-10-04', L.supplier, [[widget, 10, 50000]]); // ITC IGST 9,000
  // reverse charge freight from an unregistered transporter (accounting invoice)
  b.saveVoucher({ typeId: T('Purchase'), date: '2025-10-05', rcm: true, partyId: L.unreg,
    entries: [{ ledgerId: L.unreg, amount: -100000 }, { ledgerId: L.freight, amount: 100000 }] });
  const r = b.gstr3b('2025-10-01', '2025-10-31');
  assert.equal(r.counts.uncertain, 0);
  assert.equal(r.t31.a.txval, 2000000);
  assert.equal(r.t31.a.i, 180000); assert.equal(r.t31.a.c, 90000); assert.equal(r.t31.a.s, 90000);
  assert.equal(r.t31.d.txval, 100000);
  assert.equal(r.t31.d.c, 2500); assert.equal(r.t31.d.s, 2500);
  assert.equal(r.t4.a5.i, 90000);
  assert.equal(r.t4.a3.c, 2500);
  assert.equal(r.t4.c.i, 90000); assert.equal(r.t4.c.c, 2500);
  // set-off: IGST credit 900 vs IGST liability 1800 -> 900 cash; CGST credit 25 vs 900 -> 875 cash
  assert.equal(r.t61.paid.i.i, 90000);
  assert.equal(r.t61.cash.i, 90000);
  assert.equal(r.t61.paid.c.c, 2500);
  assert.equal(r.t61.cash.c, 87500);
  assert.equal(r.t61.rcm.c, 2500, 'reverse charge is paid in cash');
  const j = b.gstr3bJson(r);
  assert.equal(j.ret_period, '102025');
  assert.deepEqual(j.sup_details.isup_rev, { txval: 1000, iamt: 0, camt: 25, samt: 25, csamt: 0 });
  assert.deepEqual(j.itc_elg.itc_avl.find(x => x.ty === 'OTH'), { ty: 'OTH', iamt: 900, camt: 0, samt: 0, csamt: 0 });
  void tax;
});

test('set-off follows Rule 88A: IGST credit first, sent where CGST/SGST credit falls short', () => {
  const so = LK.gstSetOff({ i: 0, c: 5000, s: 5000, cs: 0 }, { i: 5000, c: 5000, s: 0, cs: 0 });
  assert.equal(so.paid.i.s, 5000, 'IGST credit covers SGST, which has no credit of its own');
  assert.equal(so.paid.c.c, 5000);
  assert.deepEqual(so.cash, { i: 0, c: 0, s: 0, cs: 0 });
  const so2 = LK.gstSetOff({ i: 10000, c: 0, s: 0, cs: 0 }, { i: 2000, c: 3000, s: 1000, cs: 0 });
  assert.equal(so2.paid.i.i, 2000); assert.equal(so2.paid.c.i, 3000); assert.equal(so2.paid.s.i, 1000);
  assert.equal(so2.cash.i, 4000);
});

test('exports with tax, SEZ and credit notes to unregistered buyers', () => {
  const { b, L, widget, invoice } = setup();
  const exp = invoice('Sales', '2025-10-07', L.foreign, [[widget, 1, 100000]]);
  assert.equal(exp.gst.zero, 'WPAY');
  assert.equal(exp.gst.computed.i, 18000);
  const sez = b.createLedger({ name: 'SEZ Unit', groupId: b.groupByName('Sundry Debtors').id, state: 'Gujarat', regType: 'SEZ', gstin: '24AAFCM4321C1Z' + LK.gstinCheckChar('24AAFCM4321C1Z') });
  const sv = invoice('Sales', '2025-10-08', sez.id, [[widget, 1, 100000]]);
  assert.equal(sv.gst.inter, true, 'supplies to SEZ are inter-state');
  invoice('Credit Note', '2025-10-09', L.walkin, [[widget, 1, 50000]]);
  const r = b.gstr1('2025-10-01', '2025-10-31');
  assert.equal(r.sections.b2b.list[0].invTyp, 'SEWP');
  const inter = r.b2cs.find(x => x.pos === '07');
  assert.equal(inter.txval, -50000, 'small credit notes to unregistered buyers reduce B2CS');
  const r3 = b.gstr3b('2025-10-01', '2025-10-31');
  assert.equal(r3.t31.b.txval, 200000);
  assert.equal(r3.t31.b.i, 36000);
});

test('accounting invoice uses ledger GST details; Tax Analysis rows', () => {
  const { b, L, T, tax } = setup();
  const v = b.saveVoucher({ typeId: T('Sales'), date: '2025-11-02', entries: [
    { ledgerId: L.mh, amount: 118000 }, { ledgerId: L.consult, amount: -100000 }, { ledgerId: tax.IGST, amount: -18000 }] });
  assert.equal(v.gst.status, 'ok');
  assert.equal(v.gst.rows[0].type, 'Services');
  assert.equal(v.gst.rows[0].uqc, 'NA');
  const r = b.gstr1('2025-11-01', '2025-11-30');
  assert.equal(r.hsn.b2b[0].hsn, '998311');
  assert.equal(r.hsn.b2b[0].qty, 0);
});

test('orders: pending quantities, linked deliveries, tracked invoices, closing', () => {
  const { b, L, T, main, widget, invoice } = setup();
  const so = b.saveVoucher({ typeId: T('Sales Order'), date: '2025-10-01', ref: 'SO-1', dueDate: '2025-10-10', partyId: L.local, entries: [],
    items: [{ itemId: widget.id, godownId: main, qty: 10 * Q, rate: 100000, amount: 1000000, dir: 'order' }] });
  assert.equal(b.stockSummary('2025-04-01', '2025-10-31').get(widget.id).qty, 0, 'orders do not move stock');
  const dn = b.saveVoucher({ typeId: T('Delivery Note'), date: '2025-10-03', partyId: L.local, entries: [], orderIds: [so.id],
    items: [{ itemId: widget.id, godownId: main, qty: 4 * Q, rate: 100000, amount: 400000, dir: 'out' }] });
  invoice('Sales', '2025-10-05', L.local, [[widget, 3, 100000]], { orderIds: [so.id] });
  let out = b.ordersOutstanding('sale', '2025-10-15');
  assert.equal(out.length, 1);
  assert.equal(out[0].pending, 3 * Q);
  assert.equal(out[0].fulfilled, 7 * Q);
  assert.equal(out[0].overdue, 5);
  assert.equal(out[0].value, 300000);
  assert.equal(b.orderStatus(so), 'Partly fulfilled');
  assert.equal(b.pendingOrders('sale', L.local, '2025-10-15')[0].lines[0].pending, 3 * Q);
  assert.equal(b.pendingOrders('sale', L.mh, '2025-10-15').length, 0);
  assert.equal(b.pendingOrders('sale', L.local, '2025-10-15', dn.id)[0].lines[0].pending, 7 * Q, 'when re-opening the delivery note its own quantity is pending again');
  assert.throws(() => invoice('Sales', '2025-10-06', L.mh, [[widget, 1, 100000]], { orderIds: [so.id] }), /another party/);
  b.closeOrder(so.id);
  assert.equal(b.ordersOutstanding('sale', '2025-10-15').length, 0);
  assert.equal(b.orderStatus(so), 'Closed');
  assert.ok(b.vtypeByName('Purchase Order'));
});

test('migration from v2 adds order voucher types and keeps GST off', () => {
  const data = LK.newCompanyData({ name: 'Old', fyStart: '2025-04-01' });
  data.version = 2;
  data.voucherTypes = data.voucherTypes.filter(t => !/Order$/.test(t.base));
  delete data.gstClasses;
  const b = new LK.Books(data);
  assert.equal(b.d.version, 3);
  assert.ok(b.vtypeByName('Sales Order'));
  assert.equal(b.gstOn(), false);
  assert.deepEqual(b.d.gstClasses, []);
});

test('GST classifications feed item rates', () => {
  const { b, nos, L, invoice } = setup();
  const cls = b.createGstClass({ name: 'Electronics 18%', hsn: '8517', taxability: 'Taxable', rate: 1800 });
  const phone = b.createItem({ name: 'Phone', unitId: nos.id, gst: { classId: cls.id } });
  const v = invoice('Sales', '2025-11-01', L.local, [[phone, 1, 1000000]]);
  assert.equal(v.gst.rows[0].hsn, '8517');
  assert.equal(v.gst.computed.c, 90000);
  assert.throws(() => b.deleteGstClass(cls.id), /in use/);
  assert.throws(() => b.createGstClass({ name: 'Bad', hsn: '12345' }), /4, 6 or 8 digits/);
});

test('Tally XML import brings GST duty heads, registration types, item rates and place of supply', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Imp', fyStart: '2025-04-01', state: 'Gujarat' }));
  b.setCompanyGst({ gstin: GSTIN.co });
  const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
<TALLYMESSAGE><LEDGER NAME="IGST"><PARENT>Duties &amp; Taxes</PARENT><TAXTYPE>GST</TAXTYPE><GSTDUTYHEAD>Integrated Tax</GSTDUTYHEAD></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Sales GST"><PARENT>Sales Accounts</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Pune Buyer"><PARENT>Sundry Debtors</PARENT><LEDSTATENAME>Maharashtra</LEDSTATENAME><PARTYGSTIN>${GSTIN.mh}</PARTYGSTIN><GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><UNIT NAME="Nos"><ISSIMPLEUNIT>Yes</ISSIMPLEUNIT></UNIT></TALLYMESSAGE>
<TALLYMESSAGE><STOCKITEM NAME="Router"><PARENT></PARENT><BASEUNITS>Nos</BASEUNITS>
  <GSTDETAILS.LIST><APPLICABLEFROM>20250401</APPLICABLEFROM><HSNCODE>85176290</HSNCODE><TAXABILITY>Taxable</TAXABILITY>
    <STATEWISEDETAILS.LIST><RATEDETAILS.LIST><GSTRATEDUTYHEAD>IGST</GSTRATEDUTYHEAD><GSTRATE>18</GSTRATE></RATEDETAILS.LIST></STATEWISEDETAILS.LIST></GSTDETAILS.LIST>
</STOCKITEM></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Sales"><DATE>20251010</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><PARTYLEDGERNAME>Pune Buyer</PARTYLEDGERNAME><PLACEOFSUPPLY>Maharashtra</PLACEOFSUPPLY>
  <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Router</STOCKITEMNAME><RATE>1000.00/Nos</RATE><AMOUNT>2000.00</AMOUNT><ACTUALQTY>2 Nos</ACTUALQTY><BILLEDQTY>2 Nos</BILLEDQTY>
    <ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Sales GST</LEDGERNAME><AMOUNT>2000.00</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>
  <LEDGERENTRIES.LIST><LEDGERNAME>Pune Buyer</LEDGERNAME><AMOUNT>-2360.00</AMOUNT></LEDGERENTRIES.LIST>
  <LEDGERENTRIES.LIST><LEDGERNAME>IGST</LEDGERNAME><AMOUNT>360.00</AMOUNT></LEDGERENTRIES.LIST>
</VOUCHER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  const sum = LK.importTallyXml(b, xml);
  assert.equal(sum.gst, true);
  assert.equal(b.taxHead(b.ledgerByName('IGST').id), 'IGST');
  assert.equal(b.ledgerByName('Pune Buyer').regType, 'Regular');
  const r = b.itemGstAt(b.itemByName('Router').id, '2025-10-10');
  assert.equal(r.rate, 1800); assert.equal(r.hsn, '85176290');
  assert.equal(sum.vouchers, 1, JSON.stringify(sum.skipped));
  const v = b.d.vouchers[0];
  assert.equal(v.pos, '27');
  // GST was switched on after import of masters, so recompute and check the voucher is certain
  b.refreshGst();
  assert.equal(b.voucher(v.id).gst.status, 'ok', JSON.stringify(b.voucher(v.id).gst.issues));
  assert.equal(b.voucher(v.id).gst.charged.i, 36000);
});

test('performance: GSTR-1 and GSTR-3B over 5,000 invoices', () => {
  const { b, L, widget, invoice } = setup();
  const t0 = Date.now();
  for (let i = 0; i < 5000; i++) invoice('Sales', '2025-10-' + String(1 + (i % 28)).padStart(2, '0'), i % 3 ? L.local : L.mh, [[widget, 1 + (i % 5), 10000]]);
  const t1 = Date.now();
  const r1 = b.gstr1('2025-10-01', '2025-10-31'); const j = b.gstr1Json(r1);
  const t2 = Date.now();
  const r3 = b.gstr3b('2025-10-01', '2025-10-31');
  const t3 = Date.now();
  console.log('    5k invoices: entry ' + (t1 - t0) + ' ms, GSTR-1+JSON ' + (t2 - t1) + ' ms, GSTR-3B ' + (t3 - t2) + ' ms');
  assert.equal(r1.counts.included, 5000);
  assert.equal(j.b2b.length, 2);
  assert.ok(t2 - t1 < 3000 && t3 - t2 < 3000);
  assert.equal(r3.t31.a.txval, r1.total.txval);
});
