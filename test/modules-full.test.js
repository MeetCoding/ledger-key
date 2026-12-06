// Edge cases across modules: bank statement matches kept in step with vouchers, GST for union territories and composition
// dealers, amounts in words, TDS refresh on delete/cancel, security edges (moving vouchers into a locked period, roles in use).
const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/banking.js');
require('../renderer/share.js');
require('../renderer/security.js');
const R = n => Math.round(n * 100), Q = LK.QTY_UNIT;

function bankSetup() {
  const b = new LK.Books(LK.newCompanyData({ name: 'Bank Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const L = {
    hdfc: b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts'), opening: R(100000) }).id,
    sbi: b.createLedger({ name: 'SBI', groupId: G('Bank Accounts') }).id,
    ravi: b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') }).id,
    shah: b.createLedger({ name: 'Shah Traders', groupId: G('Sundry Creditors') }).id
  };
  const rec = (date, amt, bank) => b.saveVoucher({ typeId: T('Receipt'), date, entries: [{ ledgerId: bank || L.hdfc, amount: amt }, { ledgerId: L.ravi, amount: -amt }] });
  const pay = (date, amt) => b.saveVoucher({ typeId: T('Payment'), date, entries: [{ ledgerId: L.shah, amount: amt }, { ledgerId: L.hdfc, amount: -amt }] });
  const lines = [{ date: '2026-11-03', desc: 'CHQ DEP RAVI', ref: '', amount: R(25000), balance: R(125000) },
    { date: '2026-11-05', desc: 'NEFT SHAH', ref: '', amount: -R(10000), balance: R(115000) },
    { date: '2026-11-06', desc: 'CHQ DEP RAVI 2', ref: '', amount: R(4000), balance: R(119000) }];
  return { b, L, T, rec, pay, lines };
}
const matched = (b, ledgerId) => b.bankStatement(ledgerId).filter(x => x.vid).map(x => x.vid);

test('banking: deleting, cancelling or making a matched voucher optional frees its statement line', () => {
  const { b, L, rec, pay, lines } = bankSetup();
  const r1 = rec('2026-11-01', R(25000)), p1 = pay('2026-11-04', R(10000)), r2 = rec('2026-11-06', R(4000));
  b.importBankStatement(L.hdfc, lines);
  const m = b.bankAutoMatch(L.hdfc); assert.equal(m.length, 3);
  b.applyBankMatches(L.hdfc, m.map(x => ({ lineId: x.lineId, vid: x.vid })));
  assert.equal(b.brs(L.hdfc, '2026-11-30').notInBooks.length, 0);
  b.deleteVoucher(r1.id);
  assert.deepEqual(matched(b, L.hdfc).sort(), [p1.id, r2.id].sort());
  let brs = b.brs(L.hdfc, '2026-11-30');
  assert.equal(brs.notInBooks.length, 1); assert.equal(brs.notInBooksTotal, R(25000));
  assert.equal(brs.difference, 0, 'the deposit now shows as in the bank but not in the books');
  b.cancelVoucher(p1.id);
  assert.deepEqual(matched(b, L.hdfc), [r2.id]);
  assert.equal(b.voucher(p1.id).bankDates, undefined);
  b.saveVoucher(Object.assign({}, b.voucher(r2.id), { optional: true }));
  assert.deepEqual(matched(b, L.hdfc), []);
  brs = b.brs(L.hdfc, '2026-11-30'); assert.equal(brs.notInBooks.length, 3); assert.equal(brs.difference, 0);
  // the freed lines can be matched again to new vouchers
  const again = rec('2026-11-02', R(25000));
  const m2 = b.bankAutoMatch(L.hdfc); assert.equal(m2.length, 1); assert.equal(m2[0].vid, again.id);
});

test('banking: altering a matched voucher keeps the match only while the bank amount still agrees', () => {
  const { b, L, T, rec, lines } = bankSetup();
  const r1 = rec('2026-11-01', R(25000));
  b.importBankStatement(L.hdfc, lines.slice(0, 1));
  b.applyBankMatches(L.hdfc, b.bankAutoMatch(L.hdfc).map(x => ({ lineId: x.lineId, vid: x.vid })));
  b.saveVoucher(Object.assign({}, b.voucher(r1.id), { narration: 'cheque from Ravi' }));
  assert.deepEqual(matched(b, L.hdfc), [r1.id], 'narration change keeps the match');
  assert.equal(b.voucher(r1.id).bankDates[L.hdfc], '2026-11-03');
  b.saveVoucher({ id: r1.id, typeId: T('Receipt'), date: '2026-11-01', entries: [{ ledgerId: L.hdfc, amount: R(20000) }, { ledgerId: L.ravi, amount: -R(20000) }] });
  assert.deepEqual(matched(b, L.hdfc), [], 'amount changed: the line is freed');
  assert.equal(b.voucher(r1.id).bankDates, undefined);
  // moved to another bank: bank date on the old bank goes
  const r2 = rec('2026-11-07', R(3000));
  b.setBankDate(r2.id, L.hdfc, '2026-11-08');
  b.saveVoucher({ id: r2.id, typeId: T('Receipt'), date: '2026-11-07', entries: [{ ledgerId: L.sbi, amount: R(3000) }, { ledgerId: L.ravi, amount: -R(3000) }] });
  assert.equal(b.voucher(r2.id).bankDates, undefined);
  assert.equal(b.bankEntries(L.hdfc).some(e => e.vid === r2.id), false);
});

test('banking: bank date validation, statement deletion, cheque status', () => {
  const { b, L, T, rec } = bankSetup();
  const r = rec('2026-11-10', R(500));
  assert.throws(() => b.setBankDate(r.id, L.hdfc, '10-11-2026'), /Invalid bank date/);
  assert.throws(() => b.setBankDate(r.id, L.hdfc, '2026-01-01'), /far before/);
  assert.throws(() => b.setBankDate('nope', L.hdfc, '2026-11-11'), /Voucher not found/);
  b.importBankStatement(L.hdfc, [{ date: '2026-11-11', desc: 'X', ref: '', amount: R(500), balance: null }]);
  assert.equal(b.deleteBankStatement(L.hdfc), 1); assert.equal(b.bankStatement(L.hdfc).length, 0);
  const chq = b.saveVoucher({ typeId: T('Payment'), date: '2026-04-05', entries: [{ ledgerId: L.shah, amount: R(700) }, { ledgerId: L.hdfc, amount: -R(700) }], instrument: { kind: 'Cheque', no: '000111', date: '2026-04-05' } });
  const pdc = b.saveVoucher({ typeId: T('Payment'), date: '2026-11-01', entries: [{ ledgerId: L.shah, amount: R(800) }, { ledgerId: L.hdfc, amount: -R(800) }], instrument: { kind: 'Cheque', no: '000112', date: '2026-12-15' } });
  const reg = b.chequeRegister('2026-04-01', '2027-03-31', { asOf: '2026-11-30' });
  assert.equal(reg.find(c => c.vid === chq.id).status, 'Stale', 'cheque older than three months');
  assert.equal(reg.find(c => c.vid === pdc.id).status, 'Post-dated');
  b.setBankDate(chq.id, L.hdfc, '2026-04-07');
  assert.equal(b.chequeRegister('2026-04-01', '2027-03-31', { asOf: '2026-11-30' }).find(c => c.vid === chq.id).status, 'Cleared');
  assert.throws(() => b.setBankSettings({ upiId: 'not a upi' }), /UPI/);
});

test('GST: union territory company uses UTGST; composition dealer charges no tax and is warned on returns', () => {
  const ut = new LK.Books(LK.newCompanyData({ name: 'UT Co', fyStart: '2026-04-01', state: 'Chandigarh' }));
  const g1 = '04AAACL1234A1Z'; ut.setCompanyGst({ gstin: g1 + LK.gstinCheckChar(g1), regType: 'Regular', periodicity: 'Monthly' });
  const tax = ut.ensureGstLedgers();
  assert.ok(ut.companyStateIsUT()); assert.equal(ut.ledger(tax.SGST).name, 'UTGST');
  const mk = (b, state) => {
    const G = n => b.groupByName(n).id; const nos = b.createUnit({ symbol: 'Nos' });
    const it = b.createItem({ name: 'W', unitId: nos.id, hsn: '8471', gst: { history: [{ taxability: 'Taxable', rate: 1800 }] } });
    const s = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }); const c = b.createLedger({ name: 'Buyer', groupId: G('Sundry Debtors'), state, regType: 'Consumer' });
    return { typeId: b.vtypeByName('Sales').id, date: '2026-05-01', mode: 'item', partyId: c.id, allocLedgerId: s.id,
      items: [{ itemId: it.id, godownId: b.mainGodown().id, qty: Q, rate: R(100), amount: R(100), dir: 'out' }], entries: [{ ledgerId: c.id, amount: R(100) }, { ledgerId: s.id, amount: -R(100) }] };
  };
  assert.deepEqual(ut.gstAutoTax(mk(ut, 'Chandigarh')).amounts, { IGST: 0, CGST: R(9), SGST: R(9), Cess: 0 });
  const cp = new LK.Books(LK.newCompanyData({ name: 'Comp Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  const g2 = '24AAACL1234A1Z'; cp.setCompanyGst({ gstin: g2 + LK.gstinCheckChar(g2), regType: 'Composition', periodicity: 'Quarterly' }); cp.ensureGstLedgers();
  const v = mk(cp, 'Gujarat');
  assert.deepEqual(cp.gstAutoTax(v).amounts, { IGST: 0, CGST: 0, SGST: 0, Cess: 0 });
  assert.equal(cp.saveVoucher(v).gst.composition, true);
  assert.ok(cp.gstr1('2026-04-01', '2026-06-30').warnings.some(w => /CMP-08/.test(w)));
  assert.ok(cp.gstr3b('2026-04-01', '2026-06-30').warnings.some(w => /CMP-08/.test(w)));
});

test('GST: amounts in words, GSTIN checks, state codes', () => {
  assert.equal(LK.amountInWords(0), 'Indian Rupees Zero Only');
  assert.equal(LK.amountInWords(R(100000)), 'Indian Rupees One Lakh Only');
  assert.equal(LK.amountInWords(123456789012), 'Indian Rupees One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety and Twelve Paise Only');
  assert.equal(LK.amountInWords(-5050), 'Minus Indian Rupees Fifty and Fifty Paise Only');
  assert.equal(LK.indianWords(1100000), 'Eleven Lakh');
  assert.equal(LK.checkGstin('').ok, false);
  assert.match(LK.checkGstin('24AAACL1234A1ZG').error, /check digit/);
  assert.equal(LK.checkGstin('24aaacl1234a1zf').ok, true, 'lower case is accepted');
  assert.equal(LK.checkGstin('24AAACL1234A1ZF').pan, 'AAACL1234A');
  assert.equal(LK.stateCode('Gujarat'), '24'); assert.equal(LK.stateCode('Maharashtra'), '27');
});

test('TDS: deleting or cancelling an earlier bill re-works later bills', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'TDS Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  b.setTds({ tds: true, tan: 'AHMT12345B', deductorType: 'Company', responsible: { name: 'Asha Shah', designation: 'Director', pan: 'ABCPS1234K' } });
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const work = b.createLedger({ name: 'Contract Work', groupId: G('Indirect Expenses'), tds: { natureId: 'tds-contractor' } }).id;
  const raju = b.createLedger({ name: 'Raju Contractor', groupId: G('Sundry Creditors'), pan: 'ABCPR1234F', tds: { deductee: true } }).id;
  b.ensureTdsLedger('TDS');
  const bill = (date, amount) => { let v = { typeId: T('Journal'), date, entries: [{ ledgerId: work, amount }, { ledgerId: raju, amount: -amount }] }; v.entries = b.tdsAutoFill(v).entries; return b.saveVoucher(v); };
  const may = bill('2026-05-01', R(90000)); const june = bill('2026-06-01', R(25000));
  assert.equal(b.voucher(june.id).tds.lines[0].taxable, R(25000), 'the year crosses 1 lakh in June');
  b.cancelVoucher(may.id);
  assert.equal(b.voucher(june.id).tds.lines[0].expected, 0, 'without May the June bill is under every limit');
  const may2 = bill('2026-05-02', R(90000));
  assert.equal(b.voucher(june.id).tds.lines[0].taxable, R(25000));
  b.deleteVoucher(may2.id);
  assert.equal(b.voucher(june.id).tds.lines[0].expected, 0);
});

test('security: moving a voucher into a locked period, back-dated limit on alter, roles and users in use', async () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Sec Co', fyStart: '2025-04-01', booksFrom: '2025-04-01' }));
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const sales = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id, ravi = b.createLedger({ name: 'Ravi', groupId: G('Sundry Debtors') }).id;
  const sale = (date, amt) => b.saveVoucher({ typeId: T('Sales'), date, entries: [{ ledgerId: ravi, amount: amt }, { ledgerId: sales, amount: -amt }] });
  await b.enableSecurity({ name: 'admin', password: 'Admin1234' });
  await b.saveUser({ name: 'acct', roleId: 'role-accountant', password: 'Acct12345', mustChange: false });
  b.clock = () => '2025-08-01T10:00:00.000Z';
  const open = sale('2025-07-15', 1000);
  b.setPeriodLock('2025-06-30');
  b.logout(); await b.login('acct', 'Acct12345');
  assert.throws(() => b.saveVoucher(Object.assign({}, open, { date: '2025-06-15' })), /locked/, 'cannot move a voucher into the locked period');
  assert.equal(b.voucher(open.id).date, '2025-07-15');
  b.logout(); await b.login('admin', 'Admin1234');
  const role = b.saveRole({ name: 'Clerk 2', defaultAllow: true, backDays: 1, rules: [] });
  await b.saveUser({ name: 'c2', roleId: role.id, password: 'Clerk2345', mustChange: false });
  assert.throws(() => b.deleteRole(role.id), /in use|assigned/i);
  assert.throws(() => b.deleteRole('role-owner'), /predefined|cannot/i);
  b.logout(); await b.login('c2', 'Clerk2345');
  const today = sale('2025-08-01', 300);
  assert.throws(() => b.saveVoucher(Object.assign({}, today, { date: '2025-07-20' })), /back-dated limit 1 day/);
  b.logout(); await b.login('admin', 'Admin1234');
  assert.throws(() => b.deleteUser(b.secUserByName('admin').id), /yourself|last administrator|cannot/i);
  b.deleteUser(b.secUserByName('c2').id); b.deleteRole(role.id);
  assert.ok(!b.secUserByName('c2'));
});
