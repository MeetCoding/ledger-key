const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');

function setup() {
  const data = LK.newCompanyData({ name: 'Test Traders', fyStart: '2026-04-01' });
  const b = new LK.Books(data);
  const G = n => b.groupByName(n).id;
  const L = {};
  L.cash = b.ledgerByName('Cash').id;
  L.bank = b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts'), opening: 5000000 }).id; // 50,000 Dr
  L.capital = b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -5000000 }).id;
  L.sales = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id;
  L.purchase = b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id;
  L.rent = b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses') }).id;
  L.ravi = b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') }).id;
  L.supplier = b.createLedger({ name: 'Mehta Suppliers', groupId: G('Sundry Creditors') }).id;
  L.gst = b.createLedger({ name: 'Output GST', groupId: G('Duties & Taxes') }).id;
  const T = n => b.vtypeByName(n).id;
  return { b, L, T, G };
}

test('predefined masters match Tally', () => {
  const { b } = setup();
  assert.equal(b.d.groups.filter(g => g.predefined).length, 28);
  assert.equal(b.groupChildren(null).length, 15);
  assert.ok(b.ledgerByName('Cash'));
  assert.ok(b.ledgerByName('Profit & Loss A/c'));
  assert.equal(b.d.voucherTypes.length, 16);
  assert.equal(b.natureOfGroup(b.groupByName('Sundry Debtors').id), 'A');
  assert.equal(b.natureOfGroup(b.groupByName('Sundry Creditors').id), 'L');
});

test('amount parsing and formatting', () => {
  assert.equal(LK.parseAmount('1,200'), 120000);
  assert.equal(LK.parseAmount('100*3+50'), 35000);
  assert.equal(LK.parseAmount('10/3'), 333);
  assert.equal(LK.parseAmount('(2+3)*1.5'), 750);
  assert.equal(LK.parseAmount('abc'), null);
  assert.equal(LK.parseAmount('1/0'), null);
  assert.equal(LK.fmtAmount(1234567890), '1,23,45,678.90');
  assert.equal(LK.fmtAmount(-50), '-0.50');
  assert.equal(LK.fmtAmount(100000), '1,000.00');
  assert.equal(LK.fmtDrCr(-250000), '2,500.00 Cr');
});

test('date parsing follows Tally short forms', () => {
  const fy = { start: '2026-04-01' };
  assert.equal(LK.parseDate('1-4', '2026-06-10', fy), '2026-04-01');
  assert.equal(LK.parseDate('15-1', '2026-06-10', fy), '2027-01-15');
  assert.equal(LK.parseDate('5', '2026-06-10', fy), '2026-06-05');
  assert.equal(LK.parseDate('1-Apr-2026'), '2026-04-01');
  assert.equal(LK.parseDate('1/4/26'), '2026-04-01');
  assert.equal(LK.parseDate('20260401'), '2026-04-01');
  assert.equal(LK.parseDate('31-2-2026'), null);
  assert.equal(LK.fmtDate('2026-04-01'), '1-Apr-26');
  assert.equal(LK.weekday('2026-12-06'), 'Sunday');
  assert.equal(LK.fyStartOf('2027-03-31', '2026-04-01'), '2026-04-01');
  assert.equal(LK.fyStartOf('2027-04-01', '2026-04-01'), '2027-04-01');
});

test('duplicate names and invalid vouchers are rejected', () => {
  const { b, L, T } = setup();
  assert.throws(() => b.createLedger({ name: 'cash', groupId: b.groupByName('Cash-in-Hand').id }), /Duplicate/);
  assert.throws(() => b.createGroup({ name: 'Sales Accounts', nature: 'I' }), /Duplicate/);
  assert.throws(() => b.saveVoucher({ typeId: T('Sales'), date: '2026-04-05', entries: [{ ledgerId: L.ravi, amount: 100 }, { ledgerId: L.sales, amount: -90 }] }), /do not match/);
  assert.throws(() => b.saveVoucher({ typeId: T('Sales'), date: '2026-03-31', entries: [{ ledgerId: L.ravi, amount: 100 }, { ledgerId: L.sales, amount: -100 }] }), /books beginning/);
});

test('posting, balances and reports tally', () => {
  const { b, L, T } = setup();
  // Sale 11,800 incl GST to Ravi
  b.saveVoucher({ typeId: T('Sales'), date: '2026-04-05', mode: 'single', entries: [
    { ledgerId: L.ravi, amount: 1180000 }, { ledgerId: L.sales, amount: -1000000 }, { ledgerId: L.gst, amount: -180000 }] });
  // Purchase 6,000 on credit
  b.saveVoucher({ typeId: T('Purchase'), date: '2026-04-06', mode: 'single', entries: [{ ledgerId: L.supplier, amount: -600000 }, { ledgerId: L.purchase, amount: 600000 }] });
  // Receipt 10,000 from Ravi into bank
  b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-10', mode: 'single', entries: [{ ledgerId: L.bank, amount: 1000000 }, { ledgerId: L.ravi, amount: -1000000 }] });
  // Payment rent 2,000 cash: first withdraw cash
  b.saveVoucher({ typeId: T('Contra'), date: '2026-04-11', mode: 'single', entries: [{ ledgerId: L.bank, amount: -500000 }, { ledgerId: L.cash, amount: 500000 }] });
  b.saveVoucher({ typeId: T('Payment'), date: '2026-04-12', mode: 'single', entries: [{ ledgerId: L.cash, amount: -200000 }, { ledgerId: L.rent, amount: 200000 }] });

  const P = b.profitLoss('2026-04-01', '2027-03-31');
  assert.equal(P.grossProfit, 400000);      // 10,000 - 6,000
  assert.equal(P.netProfit, 200000);        // - rent 2,000

  const BS = b.balanceSheet('2026-04-01', '2027-03-31');
  assert.equal(BS.liabTotal, BS.assetTotal);
  assert.equal(BS.pnl.current, 200000);

  const TB = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(TB.totalDr, TB.totalCr);
  assert.equal(TB.diff, 0);

  const bal = b.balances('2026-04-01', '2027-03-31');
  assert.equal(bal.get(L.bank).closing, 5000000 + 1000000 - 500000);
  assert.equal(bal.get(L.cash).closing, 300000);
  assert.equal(bal.get(L.ravi).closing, 180000);

  const LV = b.ledgerVouchers(L.ravi, '2026-04-01', '2027-03-31');
  assert.equal(LV.rows.length, 2);
  assert.equal(LV.rows[0].particulars, 'Sales');
  assert.equal(LV.rows[1].running, 180000);

  const DB = b.dayBook('2026-04-01', '2026-04-30');
  assert.equal(DB.length, 5);
  const pay = DB.find(r => r.type === 'Payment');
  assert.equal(pay.particulars, 'Rent'); // Tally shows the debited ledger for payments
  assert.equal(pay.amount, 200000);

  const reg = b.register('Sales', '2026-04-01', '2027-03-31');
  assert.equal(reg.length, 12);
  assert.equal(reg[0].count, 1);
  assert.equal(reg[0].dr, 1180000);

  const GS = b.groupSummary(b.groupByName('Current Assets').id, '2026-04-01', '2027-03-31');
  assert.equal(GS.total.closing, bal.get(L.bank).closing + bal.get(L.cash).closing + bal.get(L.ravi).closing);

  const R = b.ratios('2026-04-01', '2027-03-31');
  assert.ok(R.ratios.find(r => r[0] === 'Current Ratio')[1] > 0);
  assert.deepEqual(b.verify(), []);
});

test('opening balance difference is shown so the balance sheet still balances', () => {
  const { b } = setup();
  b.createLedger({ name: 'Furniture', groupId: b.groupByName('Fixed Assets').id, opening: 2500000 });
  const BS = b.balanceSheet('2026-04-01', '2027-03-31');
  assert.equal(BS.diff, 2500000);
  assert.equal(BS.diffSide, 'L');
  assert.equal(BS.liabTotal, BS.assetTotal);
  const TB = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(TB.totalDr, TB.totalCr);
});

test('numbering is automatic by date; cancel keeps number; delete renumbers', () => {
  const { b, L, T } = setup();
  const mk = d => b.saveVoucher({ typeId: T('Sales'), date: d, entries: [{ ledgerId: L.ravi, amount: 100 }, { ledgerId: L.sales, amount: -100 }] });
  const a = mk('2026-04-10'), c = mk('2026-04-20'), x = mk('2026-04-15');
  assert.deepEqual([a.number, x.number, c.number], [1, 2, 3]);
  b.cancelVoucher(x.id);
  assert.equal(x.number, 2);
  assert.equal(b.balances('2026-04-01', '2027-03-31').get(L.ravi).closing, 200);
  b.deleteVoucher(a.id);
  assert.deepEqual([x.number, c.number], [1, 2]);
  assert.equal(b.d.editLog.filter(e => e.kind === 'Voucher').length, 5);
});

test('optional vouchers do not affect books', () => {
  const { b, L, T } = setup();
  b.saveVoucher({ typeId: T('Sales'), date: '2026-04-10', optional: true, entries: [{ ledgerId: L.ravi, amount: 100 }, { ledgerId: L.sales, amount: -100 }] });
  assert.equal(b.balances('2026-04-01', '2027-03-31').get(L.ravi).closing, 0);
});

test('profit of earlier years moves to Profit & Loss A/c', () => {
  const { b, L, T } = setup();
  b.saveVoucher({ typeId: T('Sales'), date: '2026-05-01', entries: [{ ledgerId: L.cash, amount: 100000 }, { ledgerId: L.sales, amount: -100000 }] });
  b.saveVoucher({ typeId: T('Sales'), date: '2027-05-01', entries: [{ ledgerId: L.cash, amount: 30000 }, { ledgerId: L.sales, amount: -30000 }] });
  const BS = b.balanceSheet('2027-04-01', '2028-03-31');
  assert.equal(BS.pnl.opening, 100000);
  assert.equal(BS.pnl.current, 30000);
  assert.equal(BS.liabTotal, BS.assetTotal);
  const TB = b.trialBalance('2027-04-01', '2028-03-31');
  assert.equal(TB.totalDr, TB.totalCr);
  const pnlRow = TB.rows.find(r => r.name === 'Profit & Loss A/c');
  assert.equal(pnlRow.closing, -100000);
});

test('groups: cannot nest under itself, cannot delete used', () => {
  const { b } = setup();
  const g1 = b.createGroup({ name: 'Branch Debtors', parentId: b.groupByName('Sundry Debtors').id });
  const g2 = b.createGroup({ name: 'North', parentId: g1.id });
  assert.throws(() => b.alterGroup(g1.id, { parentId: g2.id }), /under itself/);
  b.createLedger({ name: 'Delhi Mart', groupId: g2.id });
  assert.throws(() => b.deleteGroup(g2.id), /cannot be deleted/);
  assert.throws(() => b.deleteGroup(b.groupByName('Sundry Debtors').id), /Predefined/);
  assert.equal(b.natureOfGroup(g2.id), 'A');
});

test('revenue ledgers cannot carry opening balances', () => {
  const { b } = setup();
  const l = b.createLedger({ name: 'Commission', groupId: b.groupByName('Indirect Incomes').id, opening: 5000 });
  assert.equal(l.opening, 0);
});

test('Tally XML import: groups, ledgers, vouchers incl. inventory allocations', () => {
  const data = LK.newCompanyData({ name: 'Imported', fyStart: '2026-04-01' });
  const b = new LK.Books(data);
  const xml = `<?xml version="1.0"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>
<TALLYMESSAGE><GROUP NAME="Retail Debtors" ACTION="Create"><PARENT>Sundry Debtors</PARENT></GROUP></TALLYMESSAGE>
<TALLYMESSAGE><GROUP NAME="Consultancy Income"><PARENT></PARENT><ISREVENUE>Yes</ISREVENUE><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AFFECTSGROSSPROFIT>No</AFFECTSGROSSPROFIT></GROUP></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Shah &amp; Sons"><PARENT>Retail Debtors</PARENT><OPENINGBALANCE>-1500.00</OPENINGBALANCE><ADDRESS.LIST><ADDRESS>12 MG Road</ADDRESS><ADDRESS>Ahmedabad</ADDRESS></ADDRESS.LIST><PARTYGSTIN>24ABCDE1234F1Z5</PARTYGSTIN></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Sales Local"><PARENT>Sales Accounts</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Fees"><PARENT>Consultancy Income</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Cash"><PARENT>Cash-in-Hand</PARENT><OPENINGBALANCE>-1500.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHERTYPE NAME="Sales - Retail"><PARENT>Sales</PARENT></VOUCHERTYPE></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>20260415</DATE><VOUCHERTYPENAME>Sales - Retail</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER><NARRATION>Bill 101</NARRATION>
  <LEDGERENTRIES.LIST><LEDGERNAME>Shah &amp; Sons</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-2360.00</AMOUNT></LEDGERENTRIES.LIST>
  <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Widget</STOCKITEMNAME><ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Sales Local</LEDGERNAME><AMOUNT>2360.00</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>
</VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Receipt"><DATE>20260420</DATE><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
  <ALLLEDGERENTRIES.LIST><LEDGERNAME>Shah &amp; Sons</LEDGERNAME><AMOUNT>1000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
  <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-1000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Payroll"><DATE>20260420</DATE><VOUCHERTYPENAME>Payroll</VOUCHERTYPENAME></VOUCHER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  const s = LK.importTallyXml(b, xml);
  assert.equal(s.groups, 2);
  assert.equal(s.ledgers, 3);
  assert.equal(s.ledgersUpdated, 1);
  assert.equal(s.voucherTypes, 1);
  assert.equal(s.vouchers, 2);
  assert.equal(s.skipped.length, 1);
  const shah = b.ledgerByName('Shah & Sons');
  assert.equal(shah.opening, 150000);
  assert.equal(shah.address, '12 MG Road, Ahmedabad');
  assert.equal(b.natureOfGroup(b.groupByName('Consultancy Income').id), 'I');
  const bal = b.balances('2026-04-01', '2027-03-31');
  assert.equal(bal.get(shah.id).closing, 150000 + 236000 - 100000);
  const TB = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(TB.totalDr, TB.totalCr);
});

test('repair renumbers and verifies', () => {
  const { b, L, T } = setup();
  const v = b.saveVoucher({ typeId: T('Journal'), date: '2026-04-10', entries: [{ ledgerId: L.rent, amount: 100 }, { ledgerId: L.cash, amount: -100 }] });
  v.number = 99;
  assert.deepEqual(b.repair(), []);
  assert.equal(v.number, 1);
});
