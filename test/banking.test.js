const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/banking.js');
require('../renderer/security.js');
const R = n => Math.round(n * 100);

function setup() {
  const b = new LK.Books(LK.newCompanyData({ name: 'Bank Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const L = {
    hdfc: b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts'), opening: R(100000) }).id,
    ravi: b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') }).id,
    mehta: b.createLedger({ name: 'Mehta Suppliers', groupId: G('Sundry Creditors'), accountNo: '50100012345678', ifsc: 'HDFC0001234', email: 'a@m.in' }).id,
    shah: b.createLedger({ name: 'Shah Traders', groupId: G('Sundry Creditors') }).id,
    rent: b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses') }).id
  };
  const rec = (date, party, amt, inst) => b.saveVoucher({ typeId: T('Receipt'), date, entries: [{ ledgerId: L.hdfc, amount: amt }, { ledgerId: party, amount: -amt }], instrument: inst });
  const pay = (date, party, amt, inst, ref) => b.saveVoucher({ typeId: T('Payment'), date, ref, entries: [{ ledgerId: party, amount: amt }, { ledgerId: L.hdfc, amount: -amt }], instrument: inst });
  return { b, L, T, rec, pay };
}

test('statement parsing: CSV with debit/credit columns, amount + Dr/Cr, MT940', () => {
  const csv = 'HDFC BANK LTD\nStatement of account\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
    '03/11/26,"CHQ DEP - RAVI STORES",000123456,03/11/26,,"25,000.00","1,25,000.00"\n05/11/26,NEFT-MEHTA SUPPLIERS,N305261234,05/11/26,"10,000.00",,"1,15,000.00"\n' +
    '06-Nov-2026,BANK CHARGES,,06/11/26,118.00,,"1,14,882.00"\n,,Closing balance,,,,\n';
  const a = LK.parseBankStatement(csv, 'stmt.csv');
  assert.equal(a.format, 'CSV'); assert.equal(a.lines.length, 3);
  assert.deepEqual(a.lines[0], { date: '2026-11-03', desc: 'CHQ DEP - RAVI STORES', ref: '123456', amount: R(25000), balance: R(125000) });
  assert.equal(a.lines[1].amount, -R(10000)); assert.equal(a.lines[2].date, '2026-11-06'); assert.equal(a.lines[2].amount, -R(118));
  const b2 = LK.parseBankCsv('Txn Date;Description;Amount;Dr/Cr;Balance\n2026-11-03;UPI/RAVI;500,00;CR;\n2026-11-04;ATM;1.200,00;DR;\n'.replace(/500,00/, '500.00').replace(/1.200,00/, '1200.00'));
  assert.deepEqual(b2.lines.map(l => l.amount), [R(500), -R(1200)]);
  const mt = ':20:STMT1\n:25:HDFC/50100012345678\n:28C:1/1\n:60F:C261101INR100000,00\n:61:2611031103C25000,00NCHK123456//BR1\n:86:CHQ DEP RAVI STORES\n:61:2611051105D10000,00NTRFNONREF\n:86:NEFT MEHTA SUPPLIERS\n:62F:C261105INR115000,00\n-}';
  const m = LK.parseBankStatement(mt, 'x.sta');
  assert.equal(m.format, 'MT940'); assert.equal(m.account, 'HDFC/50100012345678');
  assert.deepEqual(m.lines.map(l => [l.date, l.amount, l.ref, l.balance]), [['2026-11-03', R(25000), '123456', R(125000)], ['2026-11-05', -R(10000), '', R(115000)]]);
  assert.match(m.lines[0].desc, /RAVI STORES/);
  assert.throws(() => LK.parseBankStatement('%PDF-1.7 ...'), /PDF statements/);
  assert.throws(() => LK.parseBankCsv('a,b\n1,2'), /column headings/);
  assert.equal(LK.parseStmtAmount('(1,234.50)'), -123450); assert.equal(LK.parseStmtAmount('500.00 Dr'), -50000);
});

test('import, auto-match by amount/cheque/name, BRS', () => {
  const { b, L, rec, pay } = setup();
  const r1 = rec('2026-11-01', L.ravi, R(25000), { kind: 'Cheque', no: '123456', date: '2026-11-01', bank: 'SBI' });
  const p1 = pay('2026-11-04', L.mehta, R(10000), { kind: 'NEFT', no: 'N305261234' });
  const p2 = pay('2026-11-20', L.shah, R(5000), { kind: 'Cheque', no: '000777', date: '2026-11-20' });
  const p3 = pay('2026-11-04', L.shah, R(10000), { kind: 'Cheque', no: '000778', date: '2026-11-04' }); // same amount as p1
  const st = LK.parseBankCsv('Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance\n03/11/26,CHQ DEP RAVI STORES,123456,,25000.00,125000.00\n05/11/26,NEFT MEHTA SUPPLIERS,N305261234,10000.00,,115000.00\n06/11/26,BANK CHARGES,,118.00,,114882.00\n');
  assert.deepEqual(b.importBankStatement(L.hdfc, st.lines, { source: 'csv' }), { added: 3, duplicates: 0 });
  assert.deepEqual(b.importBankStatement(L.hdfc, st.lines), { added: 0, duplicates: 3 });
  const m = b.bankAutoMatch(L.hdfc);
  assert.equal(m.length, 2);
  assert.equal(m.find(x => x.line.amount === R(25000)).vid, r1.id);
  assert.equal(m.find(x => x.line.amount === -R(10000)).vid, p1.id, 'NEFT reference beats the other 10,000 cheque');
  assert.equal(b.applyBankMatches(L.hdfc, m.map(x => ({ lineId: x.lineId, vid: x.vid }))), 2);
  assert.equal(b.voucher(r1.id).bankDates[L.hdfc], '2026-11-03');
  const brs = b.brs(L.hdfc, '2026-11-30');
  assert.equal(brs.books, R(100000 + 25000 - 10000 - 5000 - 10000));
  assert.deepEqual(brs.payments.map(e => e.vid).sort(), [p2.id, p3.id].sort());
  assert.equal(brs.bank, R(100000 + 25000 - 10000)); // as per bank before charges not in books
  assert.equal(brs.notInBooks.length, 1); assert.equal(brs.notInBooksTotal, -R(118));
  assert.equal(brs.statementBalance, R(114882)); assert.equal(brs.difference, 0);
  // manual
  b.setBankDate(p2.id, L.hdfc, '2026-12-02');
  assert.equal(b.brs(L.hdfc, '2026-11-30').payments.length, 2, 'cleared after the BRS date still pending');
  assert.equal(b.brs(L.hdfc, '2026-12-05').payments.length, 1);
  b.setBankDate(p2.id, L.hdfc, '');
  assert.equal(b.voucher(p2.id).bankDates, undefined);
  assert.ok(b.unmatchBankLine(L.hdfc, m[0].lineId));
  assert.equal(b.bankStatement(L.hdfc).filter(x => x.vid).length, 1);
  assert.throws(() => b.setBankDate(p2.id, L.rent, '2026-12-01'), /no entry/);
  assert.ok(LK.MUTATORS.includes('applyBankMatches') && LK.MUTATORS.includes('setBankSettings'));
});

test('cheque register, PDC, deposit slip, payment advice, e-payment file, cheque data, UPI', () => {
  const { b, L, rec, pay } = setup();
  rec('2026-11-01', L.ravi, R(25000), { kind: 'Cheque', no: '123456', date: '2026-11-01', bank: 'SBI' });
  rec('2026-11-02', L.ravi, R(5000), { kind: 'Cheque', no: '223344', date: '2026-12-15', bank: 'SBI' }); // post-dated
  const p = pay('2026-11-04', L.mehta, R(10000), { kind: 'NEFT', no: '' }, 'INV-77');
  const c = pay('2026-11-05', L.shah, R(1234.5), { kind: 'Cheque', no: '000777', date: '2026-11-05', favouring: 'Shah Traders Pvt Ltd' });
  assert.throws(() => pay('2026-11-05', L.shah, R(1), { kind: 'Cheque', no: '77' }), /6 digits/);
  const reg = b.chequeRegister('2026-04-01', '2026-11-30', { asOf: '2026-11-30' });
  assert.equal(reg.length, 4);
  assert.equal(reg.find(x => x.no === '223344').status, 'Post-dated');
  assert.equal(reg.find(x => x.no === '000777').dir, 'Issued');
  assert.equal(b.pdcSummary('2026-11-30').length, 1);
  assert.equal(b.chequeRegister(null, null, { asOf: '2027-03-01' }).find(x => x.no === '123456').status, 'Stale');
  const ds = b.depositSlip(L.hdfc, '2026-11-30');
  assert.equal(ds.rows.length, 1); assert.equal(ds.total, R(25000));
  const adv = b.paymentAdvice(p.id); assert.equal(adv.party.name, 'Mehta Suppliers'); assert.equal(adv.amount, R(10000)); assert.match(adv.words, /Ten Thousand/);
  const ep = b.ePaymentFile([p.id, c.id]);
  assert.equal(ep.rows.length, 1); assert.equal(ep.errors.length, 1); assert.match(ep.errors[0], /Shah Traders: account number and IFSC/);
  assert.match(ep.csv, /NEFT,Mehta Suppliers,50100012345678,HDFC0001234,10000\.00,04\/11\/2026,INV-77/);
  const cq = b.chequeData(c.id);
  assert.equal(cq.payee, 'Shah Traders Pvt Ltd'); assert.equal(cq.ddmmyyyy, '05112026'); assert.equal(cq.amountText, '**1,234.50/-');
  assert.match(cq.words, /^Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only$/); assert.equal(cq.layout.w, 202);
  assert.throws(() => b.setBankSettings({ upiId: 'bad', upiOnInvoices: true }), /UPI ID/);
  b.setBankSettings({ upiId: 'bankco@hdfcbank', upiName: 'Bank Co', upiOnInvoices: true });
  const sale = b.saveVoucher({ typeId: b.vtypeByName('Sales').id, date: '2026-11-10', entries: [{ ledgerId: L.ravi, amount: R(1180) }, { ledgerId: L.rent, amount: -R(1180) }] });
  const u = b.upiForVoucher(sale);
  assert.equal(u.uri, 'upi://pay?pa=bankco%40hdfcbank&pn=Bank%20Co&am=1180.00&cu=INR&tn=Invoice%20Sale%2F1&tr=Sale%2F1');
});
