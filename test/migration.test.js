const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/migration.js');
require('../renderer/security.js');
const R = n => Math.round(n * 100), Q = LK.QTY_UNIT;

const TALLY_MASTERS = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
<TALLYMESSAGE><LEDGER NAME="Ravi Stores"><PARENT>Sundry Debtors</PARENT><OPENINGBALANCE>-5000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Capital Account A"><PARENT>Capital Account</PARENT><OPENINGBALANCE>5000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Sales"><PARENT>Sales Accounts</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Sales"><DATE>20260410</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Ravi Stores</LEDGERNAME><AMOUNT>-1200.00</AMOUNT></ALLLEDGERENTRIES.LIST>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Sales</LEDGERNAME><AMOUNT>1200.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;

const TALLY_TB = `<ENVELOPE>
<DSPACCNAME><DSPDISPNAME>Capital Account</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA></DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>5000.00</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>
<DSPACCNAME><DSPDISPNAME>Sundry Debtors</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>-6200.00</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA></DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>
<DSPACCNAME><DSPDISPNAME>Sales Accounts</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA></DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>1250.00</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>
<DSPACCNAME><DSPDISPNAME>Old Ledger</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>-10.00</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA></DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>
</ENVELOPE>`;

test('Trial Balance check against a Tally export (XML and CSV)', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Mig Co', fyStart: '2026-04-01' }));
  const s = LK.importTallyXml(b, TALLY_MASTERS);
  assert.equal(s.ledgers, 3); assert.equal(s.vouchers, 1);
  const p = LK.parseTallyReport(TALLY_TB);
  assert.equal(p.kind, 'tb'); assert.deepEqual(p.rows.map(r => [r.name, r.amount]), [['Capital Account', -R(5000)], ['Sundry Debtors', R(6200)], ['Sales Accounts', -R(1250)], ['Old Ledger', R(10)]]);
  const c = b.migrationCompareTb(p.rows, '2027-03-31');
  assert.deepEqual(c.rows.map(r => [r.name, r.status, r.diff]), [['Capital Account', 'Matched', 0], ['Sundry Debtors', 'Matched', 0], ['Sales Accounts', 'Differs', R(50)], ['Old Ledger', 'Missing in LedgerKey', null]]);
  assert.equal(c.ok, false); assert.equal(c.matched, 2);
  const csv = LK.parseTallyReport('Trial Balance\nParticulars,Debit,Credit\nCapital Account,,"5,000.00"\nSundry Debtors,"6,200.00",\nGrand Total,"6,200.00","5,000.00"\n');
  assert.deepEqual(csv.rows.map(r => r.amount), [-R(5000), R(6200)]);
  const ok = b.migrationCompareTb(csv.rows, '2027-03-31'); assert.equal(ok.ok, true);
  assert.throws(() => LK.parseTallyReport('a,b\n1,2'), /headings/);
});

test('Stock Summary check against a Tally export', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Stock Mig', fyStart: '2026-04-01' }));
  b.setFeatures({ maintainInventory: true });
  const nos = b.createUnit({ symbol: 'Nos', name: 'Numbers', decimals: 0 });
  const g = b.createStockGroup({ name: 'Stationery' });
  const it = b.createItem({ name: 'Notebook', unitId: nos.id, groupId: g.id, opening: [{ godownId: b.mainGodown().id, qty: 10 * Q, rate: R(40), amount: R(400) }] });
  b.createItem({ name: 'Pen', unitId: nos.id, groupId: g.id, opening: [{ godownId: b.mainGodown().id, qty: 5 * Q, rate: R(10), amount: R(50) }] });
  void it;
  const xml = `<ENVELOPE><DSPACCNAME><DSPDISPNAME>Notebook</DSPDISPNAME></DSPACCNAME><DSPSTKINFO><DSPSTKCL><DSPCLQTY>10 Nos</DSPCLQTY><DSPCLRATE>40.00/Nos</DSPCLRATE><DSPCLAMTA>-400.00</DSPCLAMTA></DSPSTKCL></DSPSTKINFO>
<DSPACCNAME><DSPDISPNAME>Pen</DSPDISPNAME></DSPACCNAME><DSPSTKINFO><DSPSTKCL><DSPCLQTY>4 Nos</DSPCLQTY><DSPCLRATE>10.00/Nos</DSPCLRATE><DSPCLAMTA>-40.00</DSPCLAMTA></DSPSTKCL></DSPSTKINFO>
<DSPACCNAME><DSPDISPNAME>Stationery</DSPDISPNAME></DSPACCNAME><DSPSTKINFO><DSPSTKCL><DSPCLQTY></DSPCLQTY><DSPCLAMTA>-440.00</DSPCLAMTA></DSPSTKCL></DSPSTKINFO></ENVELOPE>`;
  const p = LK.parseTallyReport(xml);
  assert.equal(p.kind, 'stock'); assert.deepEqual(p.rows[1], { name: 'Pen', qty: 4 * Q, unit: 'Nos', value: R(40) });
  const c = b.migrationCompareStock(p.rows, '2026-04-30');
  assert.deepEqual(c.rows.map(r => [r.name, r.kind, r.status]), [['Notebook', 'Item', 'Matched'], ['Pen', 'Item', 'Differs'], ['Stationery', 'Stock Group', 'Differs']]);
  assert.equal(c.rows[1].diffQty, 1 * Q); assert.equal(c.rows[1].diffValue, R(10));
});
