const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/security.js');
const Q = 1000;
const CO = '24AAACL1234A1ZF';

function setup(opts) {
  opts = opts || {};
  const b = new LK.Books(LK.newCompanyData({ name: 'Online Co', fyStart: '2026-04-01', state: opts.state || 'Gujarat', address: '12 Ring Road\nSurat', pincode: '395003' }));
  b.setCompanyGst({ gstin: opts.gstin || CO, regType: 'Regular', periodicity: opts.periodicity || 'Monthly', lut: !!opts.lut });
  const tax = b.ensureGstLedgers();
  const G = n => b.groupByName(n).id;
  const nos = b.createUnit({ symbol: 'Nos', formalName: 'Numbers', decimals: 0, uqc: 'NOS' });
  const L = {
    cash: b.ledgerByName('Cash').id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id,
    local: b.createLedger({ name: 'Local Traders', groupId: G('Sundry Debtors'), state: opts.state || 'Gujarat', regType: 'Regular', address: '5 MG Road\nAhmedabad', pincode: '380001',
      gstin: (opts.gstin || CO).slice(0, 2) + 'AABCS9876B1Z' + LK.gstinCheckChar((opts.gstin || CO).slice(0, 2) + 'AABCS9876B1Z') }).id,
    mh: b.createLedger({ name: 'Mumbai Mart', groupId: G('Sundry Debtors'), state: 'Maharashtra', regType: 'Regular', gstin: '27AABCS9876B1Z3', address: 'Andheri\nMumbai', pincode: '400053' }).id,
    walkin: b.createLedger({ name: 'Walk-in', groupId: G('Sundry Debtors'), state: opts.state || 'Gujarat', regType: 'Consumer' }).id,
    dubai: b.createLedger({ name: 'Dubai LLC', groupId: G('Sundry Debtors'), country: 'UAE', regType: 'Overseas', address: 'Deira\nDubai' }).id,
    ka: b.createLedger({ name: 'Karnataka Supplies', groupId: G('Sundry Creditors'), state: 'Karnataka', regType: 'Regular', gstin: '29AAFCM4321C1ZT', pincode: '560001' }).id,
    unreg: b.createLedger({ name: 'Local Carpenter', groupId: G('Sundry Creditors'), state: opts.state || 'Gujarat', regType: 'Unregistered', address: 'Udhna\nSurat', pincode: '394210' }).id,
    labour: b.createLedger({ name: 'Carpentry Work', groupId: G('Direct Expenses'), gst: { taxability: 'Taxable', rate: 1800, hsn: '995461', type: 'Services', rcm: true } }).id,
    bank: b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts') }).id
  };
  const main = b.mainGodown().id;
  const widget = b.createItem({ name: 'Widget', unitId: nos.id, hsn: '84713010', gst: { history: [{ from: '', taxability: 'Taxable', rate: 1800 }] } });
  const ring = b.createItem({ name: 'Gold Ring', unitId: nos.id, hsn: '711319', gst: { history: [{ from: '', taxability: 'Taxable', rate: 300 }] } });
  const T = n => b.vtypeByName(n).id;
  function invoice(type, date, party, lines, extra) {
    extra = extra || {};
    const base = b.vtype(T(type)).base;
    const hs = (base === 'Sales' || base === 'Debit Note') ? 1 : -1;
    const alloc = (base === 'Sales' || base === 'Credit Note') ? L.sales : L.purchase;
    const dir = (base === 'Sales' || base === 'Debit Note') ? 'out' : 'in';
    const items = lines.map(([item, qty, rate]) => ({ itemId: item.id, godownId: main, qty: qty * Q, rate, amount: qty * rate, dir }));
    const total = items.reduce((s, x) => s + x.amount, 0);
    const v = { typeId: T(type), date, mode: 'item', partyId: party, allocLedgerId: alloc, items, ref: extra.ref || '', rcm: !!extra.rcm };
    v.entries = [{ ledgerId: party, amount: 0 }, { ledgerId: alloc, amount: -hs * total }];
    const auto = b.gstAutoTax(v);
    for (const h of ['IGST', 'CGST', 'SGST', 'Cess']) if (auto.amounts[h]) v.entries.push({ ledgerId: tax[h], amount: -hs * auto.amounts[h] });
    v.entries[0].amount = -v.entries.slice(1).reduce((s, e) => s + e.amount, 0);
    return b.saveVoucher(v);
  }
  let now = opts.now || '2026-11-25T06:00:00.000Z';
  const clock = { get: () => now, set: x => { now = x; } };
  b.clock = () => now;
  const portal = new LK.TestPortal();
  const gw = new LK.GstGateway(b, portal, { now: () => now });
  return { b, L, T, tax, main, widget, ring, invoice, portal, gw, clock };
}

test('e-invoice applicability by party, settings and date', () => {
  const { b, L, widget, invoice } = setup();
  const s1 = invoice('Sales', '2026-11-20', L.local, [[widget, 10, 100000]]);
  assert.match(b.einvStatus(s1).reason, /e-Invoicing is off/);
  b.setGstOnline({ einvoice: true, ewb: true });
  assert.deepEqual([b.einvStatus(s1).applicable, b.einvStatus(s1).supTyp, b.einvStatus(s1).docTyp], [true, 'B2B', 'INV']);
  const b2c = invoice('Sales', '2026-11-20', L.walkin, [[widget, 1, 100000]]);
  assert.match(b.einvStatus(b2c).reason, /B2C/);
  const exp = invoice('Sales', '2026-11-20', L.dubai, [[widget, 1, 100000]]);
  assert.equal(b.einvStatus(exp).supTyp, 'EXPWP');
  const cn = invoice('Credit Note', '2026-11-21', L.local, [[widget, 1, 100000]]);
  assert.equal(b.einvStatus(cn).docTyp, 'CRN');
  b.setGstOnline({ einvoiceFrom: '2026-12-01' });
  assert.match(b.einvStatus(s1).reason, /Before e-invoicing started/);
});

test('RCM self-invoice (RCMDOM) is e-invoiced only from 1-Jan-2027 with schema 1.2', () => {
  const { b, L, T, tax } = setup({ now: '2027-01-05T06:00:00.000Z' });
  b.setGstOnline({ einvoice: true });
  const self = d => b.saveVoucher({ typeId: T('Purchase'), date: d, partyId: L.unreg, rcm: true, entries: [{ ledgerId: L.labour, amount: 1000000 }, { ledgerId: L.unreg, amount: -1000000 }] });
  const old = self('2026-12-20'); const neu = self('2027-01-03');
  assert.equal(b.einvStatus(old).applicable, false);
  const st = b.einvStatus(neu);
  assert.deepEqual([st.applicable, st.supTyp], [true, 'RCMDOM']);
  const j = b.einvJson(neu);
  assert.equal(j.Version, '1.2'); assert.equal(j.TranDtls.SupTyp, 'RCMDOM'); assert.equal(j.TranDtls.RegRev, 'Y');
  assert.equal(j.SellerDtls.Gstin, 'URP'); assert.equal(j.BuyerDtls.Gstin, CO);
  assert.equal(j.ValDtls.CgstVal, 900); assert.equal(j.ValDtls.SgstVal, 900); assert.equal(j.ValDtls.TotInvVal, 11800); // tax paid by the recipient
  assert.deepEqual(LK.einvCheck(j, { now: '2027-01-05T06:00:00Z' }), []);
  void tax;
});

test('INV-01 JSON: parties, items, totals and IRP-style checks', () => {
  const { b, L, widget, invoice } = setup();
  b.setGstOnline({ einvoice: true });
  const intra = invoice('Sales', '2026-11-20', L.local, [[widget, 3, 33333], [widget, 2, 100001]]);
  const j = b.einvJson(intra);
  assert.equal(j.Version, '1.1');
  assert.deepEqual(j.DocDtls, { Typ: 'INV', No: '1', Dt: '20/11/2026' });
  assert.equal(j.SellerDtls.Gstin, CO); assert.equal(j.SellerDtls.Pin, 395003); assert.equal(j.SellerDtls.Loc, 'Surat'); assert.equal(j.SellerDtls.Stcd, '24');
  assert.equal(j.BuyerDtls.Pos, '24'); assert.equal(j.BuyerDtls.Addr1, '5 MG Road');
  assert.equal(j.ItemList.length, 2);
  assert.equal(j.ItemList[0].HsnCd, '84713010'); assert.equal(j.ItemList[0].Unit, 'NOS'); assert.equal(j.ItemList[0].Qty, 3); assert.equal(j.ItemList[0].GstRt, 18);
  const g = b.gstInfo(intra);
  assert.equal(Math.round(j.ValDtls.CgstVal * 100), g.charged.c);
  assert.equal(Math.round(j.ValDtls.TotInvVal * 100), g.value);
  assert.equal(j.ValDtls.IgstVal, 0);
  assert.deepEqual(LK.einvCheck(j, { now: '2026-11-25T06:00:00Z' }), []);
  const inter = b.einvJson(invoice('Sales', '2026-11-20', L.mh, [[widget, 1, 100000]]));
  assert.equal(inter.ValDtls.IgstVal, 180); assert.equal(inter.BuyerDtls.Pos, '27');
  // checks catch broken documents
  const broken = JSON.parse(JSON.stringify(j)); broken.ItemList[0].HsnCd = '84'; broken.DocDtls.No = '0/12'; broken.BuyerDtls.Pin = 12;
  const bad = LK.einvCheck(broken, { now: '2026-11-25T06:00:00Z' }).join(' | ');
  assert.match(bad, /HSN\/SAC must have 4, 6 or 8 digits/); assert.match(bad, /must not start with 0/); assert.match(bad, /Buyer PIN/);
  assert.match(LK.einvCheck(j, { now: '2027-01-05T06:00:00Z', aato10cr: true }).join(' '), /older than 30 days/);
});

test('generate IRN through the gateway; duplicates, guards and 24-hour cancellation', async () => {
  const { b, L, widget, invoice, gw, clock } = setup();
  b.setFeatures({ editLog: true });
  b.setGstOnline({ einvoice: true, provider: 'test' });
  const v = invoice('Sales', '2026-11-20', L.local, [[widget, 5, 100000]]);
  await gw.generateIrn(v.id);
  const e = b.voucher(v.id).einv;
  assert.equal(e.status, 'Generated'); assert.match(e.irn, /^[0-9a-f]{64}$/); assert.equal(e.ackNo.length, 15);
  const qr = LK.decodeSigned(e.signedQr);
  assert.equal(qr.Irn, e.irn); assert.equal(qr.DocNo, '1'); assert.equal(qr.SellerGstin, CO); assert.equal(qr.ItemCnt, 1);
  await assert.rejects(gw.generateIrn(v.id), /already generated/);
  // the portal refuses the same document twice
  const again = b.einvJson(b.voucher(v.id));
  await assert.rejects(gw.run('einv.generate', { vid: v.id, ref: 'x' }, again), /Duplicate IRN/);
  // the voucher keeps its content
  assert.throws(() => b.saveVoucher(Object.assign({}, b.voucher(v.id), { date: '2026-11-21' })), /Only the narration can be changed/);
  b.saveVoucher(Object.assign({}, b.voucher(v.id), { narration: 'Sent with courier' }));
  assert.equal(b.voucher(v.id).narration, 'Sent with courier');
  assert.throws(() => b.deleteVoucher(v.id), /Cancel the e-invoice/);
  assert.throws(() => b.cancelVoucher(v.id), /Cancel the e-invoice/);
  // cancellation window
  clock.set('2026-11-26T07:00:00.000Z');
  await assert.rejects(gw.cancelIrn(v.id, 2, 'wrong rate'), /More than 24 hours/);
  const w = invoice('Sales', '2026-11-26', L.local, [[widget, 1, 100000]]);
  await gw.generateIrn(w.id);
  await assert.rejects(gw.cancelIrn(w.id, 9, 'x'), /reason/);
  await gw.cancelIrn(w.id, 2, 'Rate wrong');
  assert.equal(b.voucher(w.id).einv.status, 'Cancelled'); assert.equal(b.voucher(w.id).einv.cancelReason, 'Data entry mistake');
  b.cancelVoucher(w.id); // allowed now
  assert.ok(b.editLogFor(w.id).some(x => /e-Invoice cancelled/.test(x.summary)));
  assert.deepEqual(b.verifyEditLog().issues, []);
  const calls = b.d.gstOnline.calls;
  assert.ok(calls.some(c => c.kind === 'einv.generate' && c.ok && /^IRN/.test(c.result)));
  assert.ok(calls.some(c => c.kind === 'einv.generate' && !c.ok && c.code === '2150'));
});

test('30-day limit and rejected documents are recorded', async () => {
  const { b, L, widget, invoice, gw } = setup({ now: '2026-12-28T06:00:00.000Z' });
  b.setGstOnline({ einvoice: true, aato10cr: true });
  const old = invoice('Sales', '2026-11-20', L.local, [[widget, 1, 100000]]);
  await assert.rejects(gw.generateIrn(old.id), /older than 30 days/);
  assert.match(b.voucher(old.id).einvError.msg, /older than 30 days/);
  const n = b.gstNotifications('2026-12-28');
  assert.ok(n.some(x => x.level === 'error' && /older than 30 days/.test(x.title)));
});

test('offline queue: network failure queues the call and retries later', async () => {
  const { b, L, widget, invoice, gw, portal, clock } = setup();
  b.setGstOnline({ einvoice: true });
  const v = invoice('Sales', '2026-11-24', L.local, [[widget, 2, 100000]]);
  portal.offline = true;
  const err = await gw.generateIrn(v.id).catch(e => e);
  assert.equal(err.code, 'NETWORK'); assert.ok(err.queued);
  assert.equal(b.d.gstOnline.queue.length, 1);
  assert.ok(b.gstNotifications('2026-11-25').some(x => x.kind === 'queue'));
  let r = await gw.retryQueue(); assert.equal(r.waiting, 1);           // not due yet
  clock.set('2026-11-25T06:02:00.000Z');
  r = await gw.retryQueue(); assert.equal(r.waiting, 1);              // still offline: backs off
  assert.equal(b.d.gstOnline.queue[0].attempts, 2);
  portal.offline = false; clock.set('2026-11-25T06:20:00.000Z');
  r = await gw.retryQueue(); assert.equal(r.sent, 1);
  assert.equal(b.d.gstOnline.queue.length, 0);
  assert.equal(b.voucher(v.id).einv.status, 'Generated');
});

test('e-way bill rules: thresholds, Kerala gold, intra-state limits', () => {
  const { b, L, widget, ring, invoice } = setup();
  b.setGstOnline({ ewb: true });
  assert.match(b.ewbStatus(invoice('Sales', '2026-11-20', L.local, [[widget, 1, 3000000]])).reason, /below/);        // Rs 35,400 incl. tax
  assert.equal(b.ewbStatus(invoice('Sales', '2026-11-20', L.local, [[widget, 1, 5000000]])).required, true);        // Rs 59,000
  assert.equal(b.ewbStatus(invoice('Sales', '2026-11-20', L.mh, [[widget, 1, 4300000]])).required, true);           // inter-state Rs 50,740
  assert.match(b.ewbStatus(invoice('Sales', '2026-11-20', L.local, [[ring, 1, 90000000]])).reason, /exempt/);       // gold outside Kerala
  const k = setup({ state: 'Kerala', gstin: '32AAACL1234A1Z' + LK.gstinCheckChar('32AAACL1234A1Z') });
  k.b.setGstOnline({ ewb: true });
  assert.match(k.b.ewbStatus(k.invoice('Sales', '2026-11-20', k.L.local, [[k.ring, 1, 90000000]])).reason, /below Rs 10 lakh/); // Rs 9.27 lakh
  assert.equal(k.b.ewbStatus(k.invoice('Sales', '2026-11-20', k.L.local, [[k.ring, 1, 98000000]])).required, true);            // Rs 10.09 lakh
  const bh = setup({ state: 'Bihar', gstin: '10AAACL1234A1Z' + LK.gstinCheckChar('10AAACL1234A1Z') });
  bh.b.setGstOnline({ ewb: true });
  assert.match(bh.b.ewbStatus(bh.invoice('Sales', '2026-11-20', bh.L.local, [[bh.widget, 1, 6000000]])).reason, /intra-state limit/); // Rs 70,800 < 1 lakh
  bh.b.setGstOnline({ ewbIntraThreshold: 5000000 });
  assert.equal(bh.b.ewbStatus(bh.invoice('Sales', '2026-11-20', bh.L.local, [[bh.widget, 1, 6000000]])).required, true);
});

test('e-way bill: transport, JSON, validity, Part-B, extension window, 360-day cap, cancellation', async () => {
  const { b, L, widget, invoice, gw, clock } = setup();
  b.setGstOnline({ ewb: true, provider: 'test' });
  const v = invoice('Sales', '2026-11-24', L.mh, [[widget, 10, 1000000]]);
  assert.throws(() => b.ewbJson(v), /distance/);
  assert.throws(() => b.setTransport(v.id, { distance: 450, vehicleNo: 'XYZ' }), /Vehicle number/);
  assert.throws(() => b.setTransport(v.id, { distance: 5000 }), /Distance/);
  b.setTransport(v.id, { distance: 450, vehicleNo: 'gj 05 ab 1234', transporterName: 'Fast Movers' });
  const bill = b.ewbJson(b.voucher(v.id));
  assert.equal(bill.supplyType, 'O'); assert.equal(bill.docType, 'INV'); assert.equal(bill.toStateCode, 27); assert.equal(bill.vehicleNo, 'GJ05AB1234');
  assert.equal(bill.igstValue, 18000); assert.equal(bill.totInvValue, 118000); assert.equal(bill.itemList[0].hsnCode, 84713010);
  assert.deepEqual(LK.ewbCheck(bill, { now: '2026-11-25T06:00:00Z' }), []);
  assert.match(LK.ewbCheck(Object.assign({}, bill, { docDate: '01/04/2026' }), { now: '2026-11-25T06:00:00Z' }).join(), /older than 180 days/);
  await gw.generateEwb(v.id);
  const e = b.voucher(v.id).ewb;
  assert.match(e.no, /^\d{12}$/);
  assert.equal(e.validUpto, '2026-11-28T23:59:59+05:30'); // 450 km = 3 days from 25-Nov
  assert.throws(() => b.saveVoucher(Object.assign({}, b.voucher(v.id), { date: '2026-11-23' })), /Cancel the e-way bill/);
  await gw.updatePartB(v.id, { vehicleNo: 'MH12CD5678', reasonCode: 1 });
  assert.equal(b.voucher(v.id).ewb.vehicleNo, 'MH12CD5678');
  await assert.rejects(gw.extendEwb(v.id, { remainingDistance: 100, reasonCode: 5 }), /8 hours/);
  clock.set('2026-11-28T20:00:00.000Z'); // 1:30 am IST on 29-Nov: just after expiry
  await gw.extendEwb(v.id, { remainingDistance: 100, reasonCode: 5 });
  assert.equal(b.voucher(v.id).ewb.validUpto, '2026-11-30T23:59:59+05:30');
  await assert.rejects(gw.cancelEwb(v.id, 2), /within 24 hours/);
  // the extension cap: never beyond 360 days from generation
  const w = invoice('Sales', '2026-11-24', L.mh, [[widget, 10, 1000000]]);
  clock.set('2026-11-25T06:00:00.000Z');
  b.setTransport(w.id, { distance: 200, vehicleNo: 'GJ05AB1234' }); await gw.generateEwb(w.id);
  const no = b.voucher(w.id).ewb.no;
  gw.provider.state.ewb[no].validUpto = '2027-11-19T23:59:59+05:30';
  clock.set('2027-11-19T12:00:00.000Z');
  await gw.extendEwb(w.id, { remainingDistance: 4000, reasonCode: 1 });
  assert.equal(b.voucher(w.id).ewb.validUpto, '2027-11-20T23:59:59+05:30'); // 25-Nov-2026 + 360 days
  // cancel within 24 hours
  clock.set('2026-11-25T06:00:00.000Z');
  const x = invoice('Sales', '2026-11-25', L.mh, [[widget, 10, 1000000]]);
  b.setTransport(x.id, { distance: 10 }); await gw.generateEwb(x.id);
  assert.equal(b.voucher(x.id).ewb.validUpto, ''); // Part-A only
  await gw.cancelEwb(x.id, 2, 'order cancelled');
  assert.equal(b.voucher(x.id).ewb.status, 'Cancelled');
  assert.equal(b.voucher(x.id).ewb.history.length, 2);
});

test('IRN and e-way bill numbers imported from portal files', () => {
  const { b, L, widget, invoice } = setup();
  b.setGstOnline({ einvoice: true, ewb: true });
  const v = invoice('Sales', '2026-11-20', L.local, [[widget, 5, 1000000]]);
  const irn = 'ab'.repeat(32);
  const resp = JSON.stringify([{ AckNo: 112610000000001, AckDt: '2026-11-20 10:00:00', Irn: irn, SignedQRCode: 'x.y.z', Status: 'ACT', DocDtls: { Typ: 'INV', No: '1', Dt: '20/11/2026' } },
    { Irn: 'cd'.repeat(32), DocDtls: { Typ: 'INV', No: '99', Dt: '20/11/2026' } }]);
  const r = LK.importIrnResponse(b, resp);
  assert.equal(r.recorded, 1); assert.deepEqual(r.notFound, ['99']);
  assert.equal(b.voucher(v.id).einv.irn, irn);
  const csv = 'EWB No,Doc No,Doc Date,Valid Upto\n381234567890,1,20/11/2026,22/11/2026 23:59:00\n';
  assert.equal(LK.importEwbList(b, csv).recorded, 1);
  assert.equal(b.voucher(v.id).ewb.no, '381234567890');
});

test('due dates, filing status and notifications', () => {
  const m = setup();
  const d = m.b.gstDueDates('2026-12-01', '2026-12-31').map(x => x.form + ' ' + x.due);
  assert.deepEqual(d, ['GSTR-1 2026-12-11', 'GSTR-3B 2026-12-20']);
  const q = setup({ periodicity: 'Quarterly' });
  const dq = q.b.gstDueDates('2027-01-01', '2027-01-31').map(x => x.form + ' ' + x.due);
  assert.deepEqual(dq, ['GSTR-1 2027-01-13', 'GSTR-3B 2027-01-22']); // Gujarat: 22nd
  const dz = setup({ periodicity: 'Quarterly', state: 'Delhi', gstin: '07AAACL1234A1Z' + LK.gstinCheckChar('07AAACL1234A1Z') }).b.gstDueDates('2027-01-01', '2027-01-31');
  assert.equal(dz.find(x => x.form === 'GSTR-3B').due, '2027-01-24');
  assert.ok(m.b.gstDueDates('2027-12-01', '2027-12-31').some(x => x.form === 'GSTR-9' && x.due === '2027-12-31'));
  let n = m.b.gstNotifications('2026-12-15');
  assert.ok(n.some(x => x.level === 'error' && x.title === 'GSTR-1 Nov 2026 is overdue'));
  assert.ok(n.some(x => x.title === 'GSTR-3B Nov 2026 due in 5 days'));
  assert.throws(() => m.b.recordFiling({ form: 'GSTR-1', period: '112026', status: 'Filed', arn: 'bad arn!' }), /ARN/);
  m.b.recordFiling({ form: 'GSTR-1', period: '112026', status: 'Filed', arn: 'AA2411260123456' });
  n = m.b.gstNotifications('2026-12-15');
  assert.ok(!n.some(x => /GSTR-1 Nov 2026/.test(x.title)));
});

test('returns uploaded and filed through the test portal', async () => {
  const { b, gw } = setup();
  await assert.rejects(gw.fileReturn('GSTR-1', '112026', '123456'), /Upload GSTR-1 first/);
  await gw.uploadReturn('GSTR-1', '112026', b.gstr1Json(b.gstr1('2026-11-01', '2026-11-30')));
  assert.equal(b.filing('GSTR-1', '112026').status, 'Uploaded');
  await assert.rejects(gw.fileReturn('GSTR-1', '112026', '000000'), /Invalid OTP/);
  await gw.fileReturn('GSTR-1', '112026', '123456');
  const f = b.filing('GSTR-1', '112026');
  assert.equal(f.status, 'Filed'); assert.match(f.arn, /^AA24/);
});

test('GSTR-2B import, reconciliation and IMS actions', () => {
  const { b, L, widget, invoice } = setup();
  const p1 = invoice('Purchase', '2026-11-03', L.ka, [[widget, 10, 50000]], { ref: 'KS/101' });       // matches
  const p2 = invoice('Purchase', '2026-11-05', L.ka, [[widget, 4, 50000]], { ref: 'KS-102' });        // amount differs in 2B
  const p3 = invoice('Purchase', '2026-11-09', L.ka, [[widget, 2, 50000]], { ref: 'typo-9' });        // probable (number differs)
  invoice('Purchase', '2026-11-12', L.ka, [[widget, 1, 50000]], { ref: 'KS/200' });                   // books only
  const json = { data: { gstin: CO, rtnprd: '112026', gendt: '14-12-2026', docdata: { b2b: [{ ctin: '29AAFCM4321C1ZT', trdnm: 'Karnataka Supplies', supfildt: '11-12-2026', supprd: '112026', inv: [
    { inum: 'KS/101', typ: 'R', dt: '03-11-2026', val: 5900, pos: '24', rev: 'N', itcavl: 'Y', items: [{ txval: 5000, igst: 900, cgst: 0, sgst: 0, cess: 0 }] },
    { inum: 'KS/102', typ: 'R', dt: '05-11-2026', val: 2950, pos: '24', rev: 'N', itcavl: 'Y', txval: 2500, igst: 450 },
    { inum: 'KS/109', typ: 'R', dt: '09-11-2026', val: 1180, pos: '24', rev: 'N', itcavl: 'Y', txval: 1000, igst: 180 },
    { inum: 'KS/300', typ: 'R', dt: '20-11-2026', val: 590, pos: '24', rev: 'N', itcavl: 'Y', txval: 500, igst: 90 }] }] } } };
  const parsed = LK.parseGstr2b(JSON.stringify(json));
  assert.equal(parsed.docs.length, 4); assert.equal(parsed.docs[0].txval, 500000); assert.equal(parsed.docs[0].dt, '2026-11-03');
  b.import2B(parsed);
  assert.throws(() => b.import2B(Object.assign({}, parsed, { gstin: '27AABCS9876B1Z3' })), /belongs to GSTIN/);
  const r = b.reconcile2B('112026');
  const st = id => (r.rows.find(x => x.v && x.v.id === id) || {}).status;
  assert.equal(st(p1.id), 'Matched'); assert.equal(st(p2.id), 'Mismatch'); assert.equal(st(p3.id), 'Probable');
  assert.deepEqual(r.summary, { matched: 1, mismatch: 1, probable: 1, only2b: 1, onlyBooks: 1 });
  assert.match(r.rows.find(x => x.v && x.v.id === p2.id).diffs.join(), /Taxable 2,500\.00 vs 2,000\.00/);
  const only = r.rows.find(x => x.status === 'In 2B only');
  b.setImsAction(only.key, 'Rejected', 'not our purchase');
  b.setImsAction(r.rows.filter(x => x.status === 'Matched').map(x => x.key), 'Accepted');
  const r2 = b.reconcile2B('112026');
  assert.equal(r2.rows.find(x => x.status === 'In 2B only').ims.action, 'Rejected');
  assert.deepEqual(b.imsExport().map(x => x.action).sort(), ['A', 'R']);
});

test('MSME suppliers: 15/45-day due dates, FIFO settlement, year-end amount and section names', () => {
  const { b, L, T } = setup();
  const G = n => b.groupByName(n).id;
  const micro = b.createLedger({ name: 'Micro Parts', groupId: G('Sundry Creditors'), msmeType: 'Micro', udyam: 'UDYAM-GJ-01-0001234', msmeActivity: 'Manufacturing' }).id;
  const small = b.createLedger({ name: 'Small Works', groupId: G('Sundry Creditors'), msmeType: 'Small', msmeActivity: 'Services', msmeCreditDays: '45' }).id;
  b.createLedger({ name: 'Trader MSME', groupId: G('Sundry Creditors'), msmeType: 'Micro', msmeActivity: 'Trader' });
  assert.deepEqual(b.msmeSuppliers().map(l => l.name).sort(), ['Micro Parts', 'Small Works']);
  const bill = (p, d, a) => b.saveVoucher({ typeId: T('Journal'), date: d, entries: [{ ledgerId: L.purchase, amount: a }, { ledgerId: p, amount: -a }] });
  const pay = (p, d, a) => b.saveVoucher({ typeId: T('Payment'), date: d, entries: [{ ledgerId: p, amount: a }, { ledgerId: L.bank, amount: -a }] });
  bill(micro, '2027-01-01', 100000); bill(micro, '2027-02-20', 50000); pay(micro, '2027-01-25', 120000);
  bill(small, '2027-03-01', 300000);
  const r = b.msmeReport('2027-03-31');
  assert.equal(r.section, 'Section 37(2)(g), Income-tax Act 2025');
  const m = r.suppliers.find(s => s.name === 'Micro Parts');
  assert.equal(m.creditDays, 15);
  assert.equal(m.bills[0].status, 'Paid 9 days late');         // due 16-Jan, paid 25-Jan
  assert.equal(m.bills[1].open, 30000);                        // 20,000 of the payment went to the 2nd bill
  assert.equal(m.bills[1].status, 'Overdue by 24 days');      // due 7-Mar
  const s = r.suppliers.find(x => x.name === 'Small Works');
  assert.equal(s.bills[0].due, '2027-04-15'); assert.equal(s.bills[0].status, 'Due in 15 days');
  const y = b.msmeYearEnd('2026-04-01');
  assert.equal(y.total, 30000);                                // the 45-day bill is not late at year end
  assert.equal(LK.msmeSection('2025-04-01'), 'Section 43B(h), Income-tax Act 1961');
  assert.ok(b.gstNotifications('2027-03-31').some(x => x.kind === 'msme' && /overdue/.test(x.title)));
});

test('GSTR-9 tables agree with the monthly returns', () => {
  const { b, L, widget, invoice } = setup();
  invoice('Sales', '2026-05-10', L.local, [[widget, 10, 100000]]);
  invoice('Sales', '2026-06-10', L.walkin, [[widget, 2, 100000]]);
  invoice('Sales', '2026-07-10', L.dubai, [[widget, 1, 100000]]);
  invoice('Purchase', '2026-05-12', L.ka, [[widget, 5, 50000]], { ref: 'A1' });
  const g = b.gstr9('2026-04-01');
  assert.equal(g.t4.b2b.txval, 1000000); assert.equal(g.t4.b2c.txval, 200000); assert.equal(g.t4.exp.txval, 100000);
  const y3b = b.gstr3b('2026-04-01', '2027-03-31');
  const out = g.t4.b2b.camt + g.t4.b2c.camt;
  assert.equal(out, y3b.t31.a.c);
  assert.equal(g.t6.inputs.iamt, 45000);
  const j = b.gstr9Json('2026-04-01');
  assert.equal(j.fp, '032027'); assert.equal(j.table4.b2b.txval, 10000); assert.ok(j.table17.items.length >= 1);
});

test('online changes are audited methods (permissions, replication)', () => {
  for (const m of ['recordEInvoice', 'recordEwayBill', 'setTransport', 'setGstOnline', 'recordFiling', 'import2B', 'setImsAction', 'logGstCall', 'queueGstJob', 'updateGstJob']) assert.ok(LK.MUTATORS.includes(m), m);
  assert.ok(LK.Books.prototype.recordEInvoice.__audited);
});
