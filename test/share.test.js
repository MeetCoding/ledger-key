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

function setup() {
  const b = new LK.Books(LK.newCompanyData({ name: 'Share Co', fyStart: '2026-04-01', state: 'Gujarat' }));
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const L = {
    cash: b.ledgerByName('Cash').id,
    hdfc: b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts'), accountNo: '50100099887766', ifsc: 'HDFC0001234', bankName: 'HDFC Bank' }).id,
    ravi: b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors'), creditDays: '30', mobile: '98250 12345', email: 'ravi@example.com' }).id,
    asha: b.createLedger({ name: 'Asha Traders', groupId: G('Sundry Debtors'), opening: R(5000) }).id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id
  };
  const sale = (date, party, amt, extra) => b.saveVoucher(Object.assign({ typeId: T('Sales'), date, entries: [{ ledgerId: party, amount: amt }, { ledgerId: L.sales, amount: -amt }] }, extra || {}));
  const receipt = (date, party, amt) => b.saveVoucher({ typeId: T('Receipt'), date, entries: [{ ledgerId: L.hdfc, amount: amt }, { ledgerId: party, amount: -amt }] });
  return { b, L, T, sale, receipt };
}

test('ageing by first-in first-out, overdue debtors, reminder text, WhatsApp links', () => {
  const { b, L, sale, receipt } = setup();
  sale('2026-08-01', L.ravi, R(10000));
  sale('2026-09-15', L.ravi, R(20000));
  sale('2026-11-20', L.ravi, R(5000), { dueDate: '2026-12-20' });
  receipt('2026-10-01', L.ravi, R(12000)); // clears the August bill and 2,000 of September
  const a = b.partyAgeing(L.ravi, '2026-12-06');
  assert.deepEqual(a.bills.map(x => [x.date, x.amount, x.overdue]), [['2026-09-15', R(18000), 52], ['2026-11-20', R(5000), 0]]);
  assert.equal(a.balance, R(23000)); assert.equal(a.overdueAmount, R(18000));
  const od = b.overdueDebtors('2026-12-06');
  assert.deepEqual(od.map(x => [x.name, x.overdue]), [['Ravi Stores', R(18000)], ['Asha Traders', R(5000)]]);
  const ag = b.receivablesAgeing('2026-12-06');
  assert.equal(ag.total, R(28000)); assert.equal(ag.buckets[0], R(5000)); assert.equal(ag.buckets[2], R(18000)); assert.equal(ag.buckets[3], R(5000));
  const r = b.reminderText(L.ravi, '2026-12-06');
  assert.match(r.subject, /Payment reminder from Share Co: 18,000\.00 due/);
  assert.match(r.body, /Sales No\. 2 of 15-Sep-26: 18,000\.00 \(52 days overdue\)/); assert.match(r.body, /Total outstanding: 23,000\.00/); assert.match(r.body, /IFSC HDFC0001234/);
  assert.equal(LK.waLink('98250 12345', 'Hi there'), 'https://wa.me/919825012345?text=Hi%20there');
  assert.throws(() => LK.waLink('123', 'x'), /mobile number/);
  assert.deepEqual(LK.checkEmails('a@b.in; c@d.com'), ['a@b.in', 'c@d.com']);
  assert.throws(() => LK.checkEmails('a@b'), /looks wrong/);
  b.recordShare({ kind: 'whatsapp', to: '919825012345', ledgerId: L.ravi, purpose: 'reminder' });
  assert.equal(b.overdueDebtors('2026-12-06')[0].lastReminder.kind, 'whatsapp');
  const st = b.voucherShareText(b.d.vouchers[0].id); assert.match(st.text, /Invoice 1 dated 1-Aug-26 for 10,000\.00/);
});

test('invoice template v2 settings', () => {
  const { b } = setup();
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const c = b.setPrintConfig({ copies: 2, logos: [png, png], signature: png, watermark: { text: 'PAID', opacity: 12 }, customFields: [{ label: 'Vehicle No.', value: 'GJ01AB1234' }, { label: '' }], terms: '1. Goods once sold...', showBankDetails: true, thermalWidth: 58 });
  assert.equal(c.copies, 2); assert.equal(c.logos.length, 2); assert.equal(c.watermark.text, 'PAID'); assert.equal(c.customFields.length, 1); assert.equal(c.thermalWidth, 58);
  assert.throws(() => b.setPrintConfig({ logos: ['http://x/y.png'] }), /Logo must be/);
  assert.throws(() => b.setPrintConfig({ copies: 5 }), /Copies/);
  assert.throws(() => b.setPrintConfig({ thermalWidth: 72 }), /58 or 80/);
  assert.equal(b.invoiceBank().name, 'HDFC Bank');
  assert.ok(LK.MUTATORS.includes('setPrintConfig'));
});

test('dashboard figures and SmartFind', () => {
  const { b, L, sale, receipt } = setup();
  sale('2026-11-10', L.ravi, R(10000)); sale('2026-12-02', L.ravi, R(7000), { ref: 'PO-4471', narration: 'Diwali order' }); receipt('2026-12-03', L.ravi, R(4000));
  const d = b.dashboard('2026-12-06');
  assert.equal(d.salesMonth, R(7000)); assert.equal(d.salesPrevMonth, R(10000)); assert.equal(d.bankTotal, R(4000)); assert.equal(d.receivable, R(18000));
  assert.equal(d.months.length, 6); assert.equal(d.months[5].sales, R(7000)); assert.equal(d.netProfit, R(17000));
  const f = b.smartFind('ravi');
  assert.equal(f[0].label, 'Ravi Stores'); assert.equal(f[0].kind, 'ledger');
  assert.equal(b.smartFind('sd')[0].label, 'Sundry Debtors');
  assert.equal(b.smartFind('PO-4471')[0].kind, 'voucher');
  assert.equal(b.smartFind('7000')[0].kind, 'voucher');
  assert.equal(b.smartFind('diwali')[0].sub.includes('narration'), true);
  assert.ok(LK.fuzzyScore('hdfc', 'HDFC Bank') > LK.fuzzyScore('hdfc', 'Hard Disk For Cars'));
});

test('POS sale: GST, split payments, credit to a customer, round off', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Shop', fyStart: '2026-04-01', state: 'Gujarat' }));
  b.setFeatures({ maintainInventory: true, gst: true });
  b.setCompanyGst({ gstin: '24AAACL1234A1ZF', regType: 'Regular', periodicity: 'Monthly' }); b.ensureGstLedgers();
  const G = n => b.groupByName(n).id;
  const nos = b.createUnit({ symbol: 'Nos', name: 'Numbers', decimals: 0 });
  const it = b.createItem({ name: 'Notebook', alias: '8901234567890', unitId: nos.id, stdPrice: R(50), hsn: '4820', gst: { history: [{ from: '', taxability: 'Taxable', rate: 1800 }] } });
  const sales = b.createLedger({ name: 'Counter Sales', groupId: G('Sales Accounts'), gst: { taxability: 'Taxable' } });
  const card = b.createLedger({ name: 'Card Settlement', groupId: G('Bank Accounts') });
  const cust = b.createLedger({ name: 'Walk-in Credit', groupId: G('Sundry Debtors') });
  const cash = b.ledgerByName('Cash');
  const pv = b.posSale({ date: '2026-12-06', items: [{ itemId: it.id, qty: 3 * Q, rate: R(50) }], payments: [], salesLedgerId: sales.id }, { preview: true });
  assert.equal(pv.itemTotal, R(150)); assert.equal(pv.tax, R(27)); assert.equal(pv.total, R(177));
  assert.throws(() => b.posSale({ date: '2026-12-06', items: [{ itemId: it.id, qty: 3 * Q, rate: R(50) }], payments: [{ ledgerId: cash.id, amount: R(100) }], salesLedgerId: sales.id }), /short by 77\.00/);
  const r = b.posSale({ date: '2026-12-06', items: [{ itemId: it.id, qty: 3 * Q, rate: R(50) }], payments: [{ ledgerId: cash.id, amount: R(100) }, { ledgerId: card.id, amount: R(77) }], salesLedgerId: sales.id, tendered: R(200) });
  const v = r.voucher;
  assert.equal(b.vtype(v.typeId).name, 'POS Invoice'); assert.equal(v.posPay.tendered, R(200));
  assert.deepEqual(v.entries.map(e => [b.ledger(e.ledgerId).name, e.amount]).sort(), [['CGST', -R(13.5)], ['Card Settlement', R(77)], ['Cash', R(100)], ['Counter Sales', -R(150)], ['SGST', -R(13.5)]].sort());
  assert.equal(v.gst.status !== 'none', true);
  const r2 = b.posSale({ date: '2026-12-06', items: [{ itemId: it.id, qty: 1 * Q, rate: R(49.5), discBp: 0 }], payments: [{ ledgerId: cash.id, amount: R(50) }], customerId: cust.id, salesLedgerId: sales.id, roundOff: true });
  assert.equal(r2.total, R(58)); assert.equal(r2.roundOff, -R(0.42)); // 49.50 + CGST 4.46 + SGST 4.46
  assert.equal(r2.voucher.entries.find(e => e.ledgerId === cust.id).amount, R(8));
  assert.equal(b.d.vouchers.length, 2);
});
