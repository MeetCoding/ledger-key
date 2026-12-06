const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/security.js');
const R = n => Math.round(n * 100);

function setup(opts) {
  opts = opts || {};
  const b = new LK.Books(LK.newCompanyData({ name: 'TDS Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  b.setTds({ tds: true, tcs: !!opts.tcs, tan: 'AHMT12345B', deductorType: 'Company', responsible: { name: 'Asha Shah', designation: 'Director', pan: 'ABCPS1234K' }, turnoverAbove10Cr: !!opts.turnover });
  const G = n => b.groupByName(n).id;
  const T = n => b.vtypeByName(n).id;
  const L = {
    bank: b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts') }).id,
    contract: b.createLedger({ name: 'Contract Work', groupId: G('Indirect Expenses'), tds: { natureId: 'tds-contractor' } }).id,
    prof: b.createLedger({ name: 'Professional Fees', groupId: G('Indirect Expenses'), tds: { natureId: 'tds-prof' } }).id,
    rent: b.createLedger({ name: 'Office Rent', groupId: G('Indirect Expenses'), tds: { natureId: 'tds-rent-lb' } }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id,
    scrapSales: b.createLedger({ name: 'Scrap Sales', groupId: G('Sales Accounts'), tds: { natureId: 'tcs-scrap' } }).id,
    raju: b.createLedger({ name: 'Raju Contractor', groupId: G('Sundry Creditors'), pan: 'ABCPR1234F', tds: { deductee: true } }).id,
    build: b.createLedger({ name: 'BuildCo Pvt Ltd', groupId: G('Sundry Creditors'), pan: 'AABCB1234C', tds: { deductee: true } }).id,
    ca: b.createLedger({ name: 'Mehta & Co', groupId: G('Sundry Creditors'), pan: 'AAFFM1234Q', tds: { deductee: true } }).id,
    nopan: b.createLedger({ name: 'No PAN Services', groupId: G('Sundry Creditors'), tds: { deductee: true } }).id,
    landlord: b.createLedger({ name: 'Landlord', groupId: G('Sundry Creditors'), pan: 'ABCPL1111L', tds: { deductee: true } }).id,
    mill: b.createLedger({ name: 'Steel Mill', groupId: G('Sundry Creditors'), pan: 'AABCS5555S', tds: { deductee: true, natureId: 'tds-goods' } }).id,
    dealer: b.createLedger({ name: 'Scrap Dealer', groupId: G('Sundry Debtors'), pan: 'ABCPD2222D', tds: { collectee: true } }).id
  };
  const tdsL = b.ensureTdsLedger('TDS').id;
  /** Journal: Dr expense amount, Cr party; autofill TDS when asked. */
  function bill(date, exp, party, amount, auto) {
    let v = { typeId: T('Journal'), date, entries: [{ ledgerId: exp, amount }, { ledgerId: party, amount: -amount }] };
    if (auto !== false) v = Object.assign(v, { entries: b.tdsAutoFill(v).entries });
    return b.saveVoucher(v);
  }
  return { b, L, T, tdsL, bill };
}

test('settings: TAN check, features and natures by date', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'X', fyStart: '2026-04-01' }));
  assert.throws(() => b.setTds({ tds: true }), /TAN/);
  assert.throws(() => b.setTds({ tds: true, tan: 'AB12345' }), /TAN must be/);
  b.setTds({ tds: true, tan: 'ahmt12345b' });
  assert.equal(b.tdsSettings().tan, 'AHMT12345B'); assert.ok(b.tdsOn()); assert.ok(!b.tcsOn());
  const c = b.tdsRateFor('tds-contractor', 'Individual', '2026-05-01');
  assert.deepEqual([c.rate, c.code, c.section, c.act], [100, '1023', '393(1)', '2025']);
  const c2 = b.tdsRateFor('tds-contractor', 'Company', '2026-03-15');
  assert.deepEqual([c2.rate, c2.code, c2.section, c2.act], [200, '', '194C', '1961']);
  assert.equal(b.tdsRateFor('tcs-scrap', 'Others', '2026-03-31').rate, 100);
  assert.equal(b.tdsRateFor('tcs-scrap', 'Others', '2026-04-01').rate, 200);
  assert.equal(b.tdsRateFor('tds-insurance', 'Company', '2026-05-01').rate, 1000);
  assert.equal(b.tdsRateFor('tds-insurance', 'Individual', '2026-05-01').rate, 200);
  assert.equal(b.deducteeTypeOf({ pan: 'AAFFM1234Q' }), 'Firm');
  assert.equal(LK.tdsFormFor('TDS', false, '2026-06-30'), 'Form 140');
  assert.equal(LK.tdsFormFor('TDS', false, '2026-03-31'), 'Form 26Q');
  assert.equal(LK.tdsFormFor('TCS', false, '2026-04-01'), 'Form 143');
  assert.equal(LK.tdsFormFor('TDS', true, '2026-04-01'), 'Form 144');
});

test('contractor: single-bill and yearly limits with catch-up', () => {
  const { b, L, tdsL, bill } = setup();
  // Rs 25,000: below Rs 30,000 single and Rs 1 lakh yearly
  const v1 = bill('2026-04-10', L.contract, L.raju, R(25000));
  assert.equal(v1.tds.lines[0].expected, 0); assert.equal(v1.tds.lines[0].reason, 'Below threshold');
  assert.ok(!v1.entries.some(e => e.ledgerId === tdsL));
  // Rs 35,000: above single limit, 1% for an individual
  const v2 = bill('2026-05-10', L.contract, L.raju, R(35000));
  assert.equal(v2.tds.lines[0].expected, R(350));
  assert.equal(v2.entries.find(e => e.ledgerId === tdsL).amount, -R(350));
  assert.equal(v2.entries.find(e => e.ledgerId === L.raju).amount, -R(34650));
  // Rs 20,000: below single; total 80,000 still below 1 lakh
  const v3 = bill('2026-06-10', L.contract, L.raju, R(20000));
  assert.equal(v3.tds.lines[0].expected, 0);
  // Rs 25,000: yearly total 1,05,000 crosses 1 lakh -> catch up on 25,000 + 20,000 + this 25,000
  const v4 = bill('2026-07-10', L.contract, L.raju, R(25000));
  assert.equal(v4.tds.lines[0].taxable, R(70000));
  assert.equal(v4.tds.lines[0].expected, R(700));
  // company contractor: 2%
  const v5 = bill('2026-07-11', L.contract, L.build, R(40000));
  assert.equal(v5.tds.lines[0].expected, R(800)); assert.equal(v5.tds.lines[0].code, '1024');
});

test('no PAN: higher of the rate or 20%; lower deduction certificate', () => {
  const { b, L, bill } = setup();
  const v = bill('2026-05-01', L.prof, L.nopan, R(60000));
  assert.equal(v.tds.lines[0].rateBp, 2000); assert.ok(v.tds.lines[0].noPan);
  assert.equal(v.tds.lines[0].expected, R(12000));
  b.alterLedger(L.ca, { tds: { deductee: true, ldc: { no: 'LDC123', rateBp: 200, from: '2026-04-01', to: '2027-03-31', limit: R(100000) } } });
  const v2 = bill('2026-05-02', L.prof, L.ca, R(60000));
  assert.equal(v2.tds.lines[0].rateBp, 200); assert.equal(v2.tds.lines[0].ldc, 'LDC123'); assert.equal(v2.tds.lines[0].expected, R(1200));
  // certificate limit used up -> normal 10%
  const v3 = bill('2026-05-03', L.prof, L.ca, R(60000));
  assert.equal(v3.tds.lines[0].rateBp, 1000); assert.equal(v3.tds.lines[0].ldc, null);
});

test('rent: monthly limit of Rs 50,000', () => {
  const { L, bill } = setup();
  const a = bill('2026-04-01', L.rent, L.landlord, R(45000));
  assert.equal(a.tds.lines[0].expected, 0);
  const b2 = bill('2026-05-01', L.rent, L.landlord, R(60000));
  assert.equal(b2.tds.lines[0].expected, R(6000));
});

test('purchase of goods: 0.1% only above Rs 50 lakh, and only with turnover above Rs 10 crore', () => {
  const s1 = setup();
  const T = s1.T;
  const p = (s, date, amt) => s.b.saveVoucher(Object.assign({ typeId: T('Journal'), date }, { entries: s.b.tdsAutoFill({ typeId: T('Journal'), date, entries: [{ ledgerId: s.L.purchase, amount: amt }, { ledgerId: s.L.mill, amount: -amt }] }).entries }));
  const v0 = p(s1, '2026-04-05', R(6000000));
  assert.equal(v0.tds, null); // turnover not above 10 crore: no 194Q
  const s = setup({ turnover: true });
  const a = p(s, '2026-04-05', R(4000000));
  assert.equal(a.tds.lines[0].expected, 0);
  const c = p(s, '2026-05-05', R(2000000)); // 60 lakh total -> 10 lakh over
  assert.equal(c.tds.lines[0].taxable, R(1000000)); assert.equal(c.tds.lines[0].expected, R(1000));
  const d = p(s, '2026-06-05', R(500000));
  assert.equal(d.tds.lines[0].expected, R(500));
});

test('advance payment with TDS; short deduction is reported', () => {
  const { b, L, T, tdsL, bill } = setup();
  b.alterLedger(L.ca, { tds: { deductee: true, natureId: 'tds-prof' } });
  const pay = { typeId: T('Payment'), date: '2026-04-20', entries: [{ ledgerId: L.ca, amount: R(80000) }, { ledgerId: L.bank, amount: -R(80000) }] };
  const f = b.tdsAutoFill(pay);
  assert.equal(f.entries.find(e => e.ledgerId === L.bank).amount, -R(72000));
  assert.equal(f.entries.find(e => e.ledgerId === tdsL).amount, -R(8000));
  b.saveVoucher(Object.assign(pay, { entries: f.entries }));
  // a bill booked without TDS
  const v = bill('2026-05-20', L.prof, L.build, R(70000), false);
  assert.equal(v.tds.lines[0].expected, R(7000)); assert.equal(v.tds.lines[0].actual, 0);
  const info = b.tdsInfo(v); assert.ok(info.warnings.some(w => /short/.test(w)));
  const sh = b.tdsShortInterest(2026, '2026-07-01');
  assert.equal(sh.length, 1); assert.equal(sh[0].interest, R(210)); // 1% x 3 months (May, Jun, Jul)
});

test('payable by month, challans, interest and quarterly statement', () => {
  const { b, L, T, tdsL, bill } = setup();
  bill('2026-04-15', L.prof, L.ca, R(100000));       // 10,000
  bill('2026-05-15', L.contract, L.build, R(50000)); // 1,000
  // April paid on time, May paid late (due 7 June, paid 20 June)
  b.saveVoucher({ typeId: T('Payment'), date: '2026-05-06', entries: [{ ledgerId: tdsL, amount: R(10000) }, { ledgerId: L.bank, amount: -R(10000) }], challan: { bsr: '0510308', serial: '123', date: '2026-05-06', kind: 'TDS', section: '1027' } });
  b.saveVoucher({ typeId: T('Payment'), date: '2026-06-20', entries: [{ ledgerId: tdsL, amount: R(1015) }, { ledgerId: L.bank, amount: -R(1015) }], challan: { bsr: '0510308', serial: '456', date: '2026-06-20', kind: 'TDS', interest: R(15) } });
  const p = b.tdsPayable('TDS', 2026, '2026-07-01');
  assert.equal(p.months.length, 2);
  assert.equal(p.months[0].status, 'Paid'); assert.equal(p.months[0].due, '2026-05-07');
  assert.equal(p.months[1].status, 'Paid late'); assert.equal(p.months[1].interest, R(30)); // 1.5% x 2 months (May, Jun)
  assert.equal(p.unallocated, R(15));
  const r = b.tdsReturn('2026-27Q1', 'TDS');
  assert.equal(r.form, 'Form 140'); assert.equal(r.due, '2026-07-31');
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows.map(x => [x.pan, x.code, x.tax, x.serial]), [['AAFFM1234Q', '1027', R(10000), '00123'], ['AABCB1234C', '1024', R(1000), '00456']]);
  assert.deepEqual(r.errors, []);
  const csv = b.tdsReturnCsv('2026-27Q1', 'TDS');
  assert.match(csv, /Form 140/); assert.match(csv, /AAFFM1234Q,Mehta & Co,Firm,393\(1\),1027,15\/04\/2026,100000\.00,10\.00,10000\.00/);
  assert.equal(LK.tdsDepositDue('2027-03-10'), '2027-04-30');
  assert.equal(LK.tdsReturnDue('TDS', LK.tdsQuarterInfo(2026, 4)), '2027-05-31');
  assert.equal(LK.tdsReturnDue('TCS', LK.tdsQuarterInfo(2026, 3)), '2027-01-15');
  // filing record and notifications
  b.recordFiling({ form: 'TDS', period: '2026-27Q1', status: 'Filed', arn: 'TKN123456789' });
  assert.equal(b.tdsReturn('2026-27Q1', 'TDS').filing.status, 'Filed');
  const n = b.gstNotifications('2026-07-25');
  assert.ok(!n.some(x => /Form 140 Q1/.test(x.title)));
});

test('TCS on scrap: on the invoice value with GST, at 2% from April 2026', () => {
  const { b, L, T } = setup({ tcs: true });
  const tcsL = b.ensureTcsLedger ? null : b.ensureTdsLedger('TCS');
  const v = { typeId: T('Sales'), date: '2026-04-10', entries: [{ ledgerId: L.dealer, amount: R(118000) }, { ledgerId: L.scrapSales, amount: -R(118000) }] };
  const f = b.tdsAutoFill(v);
  assert.equal(f.lines[0].expected, R(2360));
  assert.equal(f.entries.find(e => e.ledgerId === L.dealer).amount, R(120360));
  assert.equal(f.entries.find(e => e.ledgerId === tcsL.id).amount, -R(2360));
  const rec = b.saveVoucher(Object.assign(v, { entries: f.entries }));
  assert.equal(rec.tds.lines[0].actual, R(2360)); assert.equal(rec.tds.lines[0].form, 'Form 143');
  const r = b.tdsReturn('2026-27Q1', 'TCS'); assert.equal(r.rows.length, 1); assert.equal(r.due, '2026-07-15');
});

test('back-dated bill refreshes later vouchers; natures can be altered; edit log covers TDS', () => {
  const { b, L, bill } = setup();
  b.setFeatures && b.setFeatures({ editLog: true });
  const late = bill('2026-06-01', L.contract, L.raju, R(25000));
  assert.equal(late.tds.lines[0].expected, 0);
  bill('2026-05-01', L.contract, L.raju, R(90000)); // crosses 1 lakh before the June bill
  assert.equal(b.voucher(late.id).tds.lines[0].taxable, R(25000)); // June now fully taxable (stored snapshot refreshed)
  const n = b.saveTdsNature({ id: 'tds-commission', rate: 500 });
  assert.equal(n.rates.oth, 500); assert.ok(n.predefined);
  b.deleteTdsNature('tds-commission'); assert.equal(b.tdsNature('tds-commission').rates.oth, 200);
  const own = b.saveTdsNature({ kind: 'TDS', name: 'Special payments', old: '194X', code: '1099', rate: 300, agg: R(5000) });
  assert.ok(!own.predefined); assert.equal(own.sec, '393(1)');
  assert.throws(() => b.saveTdsNature({ kind: 'TDS', name: 'Bad', code: '12', rate: 100 }), /4 digits/);
  assert.ok(LK.MUTATORS.includes('setTds') && LK.MUTATORS.includes('refreshTds'));
  if (b.verifyEditLog) assert.ok(b.verifyEditLog().ok !== false);
});
