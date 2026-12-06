// A whole business year across every module, entered by two users on a LedgerKey server. Afterwards every replica must be
// byte-identical to the server, and the reports must agree with each other (TB, P&L, BS, stock, GST, TDS, bank, ageing).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/banking.js');
require('../renderer/share.js');
require('../renderer/security.js');
const RemoteClient = require('../renderer/remote.js');
const { LKServer } = require('../server/lk-server.js');
const R = n => Math.round(n * 100), Q = LK.QTY_UNIT;
const fingerprint = d => LK.sha256(LK.canon(d));
const until = async (cond, ms) => { const end = Date.now() + (ms || 5000); while (!cond()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 10)); } };

const { STEPS, id, item } = require('./fixtures/year.js');

function checkYear(b) {
  const from = '2026-04-01', to = '2027-03-31';
  const tb = b.trialBalance(from, to); assert.equal(tb.totalDr, tb.totalCr, 'trial balance agrees');
  const bs = b.balanceSheet(from, to); assert.equal(bs.diff, 0); assert.equal(bs.liabTotal, bs.assetTotal);
  // stock: 30 laptops in, 15 out; mice 100 in, 40 + 3 out, 5 back
  assert.equal(b.itemQtyAt(item(b, 'Laptop').id, to), 15 * Q);
  assert.equal(b.itemQtyAt(item(b, 'Mouse').id, to), 62 * Q);
  assert.equal(b.itemQtyAt(item(b, 'Mouse').id, to, b.godownByName('Shop').id), 17 * Q);
  assert.equal(b.stockAt(to), 5 * R(40000) + 10 * R(42000) + 62 * R(300), 'FIFO for laptops, average for mice');
  const so = b.d.vouchers.find(v => v.ref === 'SO-1'); assert.equal(b.orderStatus(so), 'Fulfilled');
  // GST: output tax in GSTR-3B equals the credits to the tax ledgers on sales, less the credit note
  const g = b.gstr3b(from, to);
  const bal = b.balances(from, to); const close = n => bal.get(id(b, n)).closing;
  const out = g.t31.a;
  assert.equal(out.i, 8 * R(55000) * 18 / 100, 'IGST on the inter-state sale');
  assert.equal(out.c, out.s);
  assert.equal(out.c + out.s + out.i, -(close('CGST') + close('SGST') + close('IGST')) + purchaseTax(b), 'output tax matches the ledgers');
  const g1 = b.gstr1(from, to); const S = k => g1.summary.find(x => x.key === k);
  assert.equal(S('b2b').count, 3, 'three invoices to registered buyers; the POS sale is B2CS');
  assert.equal(S('b2cs').count > 0, true);
  assert.equal(S('cdnr').count, 1);
  // TDS: 1% contractor TDS on 1.5 lakh (company PAN would be 2%; Raju is an individual)
  const ded = b.tdsDeductions(from, to, { kind: 'TDS' }); assert.equal(ded.length, 1); assert.equal(ded[0].actual, R(1500));
  void close;
  // bank: everything in the statement except charges is matched; BRS agrees with the statement
  const brs = b.brs(id(b, 'HDFC Bank'), '2026-07-31');
  assert.equal(brs.notInBooks.length, 1); assert.equal(brs.notInBooksTotal, -R(236)); assert.equal(brs.difference, 0);
  // ageing equals debtor balances; dashboard runs
  const debtors = b.sundryDebtors().reduce((t, l) => t + bal.get(l.id).closing, 0);
  assert.equal(b.receivablesAgeing(to).total, debtors);
  const dash = b.dashboard(to); assert.equal(dash.receivable, debtors);
  assert.deepEqual(b.verify ? (b.verify().issues || []) : [], []);
  if (b.verifyEditLog) assert.deepEqual(b.verifyEditLog().issues, []);
}
function purchaseTax(b) { // ITC on the purchase ledgers' tax (all inter-state from Karnataka): IGST paid
  return b.d.vouchers.filter(v => !v.cancelled && b.vtype(v.typeId).base === 'Purchase').reduce((t, v) => t + v.entries.filter(e => e.ledgerId === id(b, 'IGST')).reduce((s, e) => s + e.amount, 0), 0);
}

test('the year on one computer: every report agrees', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Year Co', fyStart: '2026-04-01', booksFrom: '2026-04-01', state: 'Gujarat' }));
  for (const s of STEPS) s(b);
  checkYear(b);
});

test('the same year entered by two users on the server: replicas match the server byte for byte', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-year-'));
  const base = new LK.Books(LK.newCompanyData({ name: 'Year Co', fyStart: '2026-04-01', booksFrom: '2026-04-01', state: 'Gujarat' }));
  fs.writeFileSync(path.join(dir, 'year.lkc'), JSON.stringify(base.d));
  const s = new LKServer({ dataDir: dir, port: 0, discovery: false }); await s.start();
  const url = 'ws://127.0.0.1:' + s.port;
  const ca = new RemoteClient({ url, machine: 'PC-A' }), cb = new RemoteClient({ url, machine: 'PC-B' });
  await ca.connect(); await cb.connect();
  const A = await ca.open('year'), B = await cb.open('year');
  try {
    for (let i = 0; i < STEPS.length; i++) {
      const [who, c] = i % 2 ? [B, cb] : [A, ca];
      STEPS[i](who.books);
      await c.settle(who);
      await until(() => A.rev === B.rev && A.rev === s.cos.get('year').rev);
    }
    const srv = s.cos.get('year');
    assert.equal(fingerprint(A.books.d), fingerprint(srv.books.d), 'PC-A matches the server');
    assert.equal(fingerprint(B.books.d), fingerprint(srv.books.d), 'PC-B matches the server');
    checkYear(srv.books); checkYear(A.books);
    const machines = new Set(srv.books.d.editLog.map(e => e.machine).filter(Boolean));
    assert.ok(machines.has('PC-A') && machines.has('PC-B'));
    await s.flush(srv);
    const saved = new LK.Books(JSON.parse(fs.readFileSync(srv.file, 'utf8')));
    checkYear(saved);
  } finally { ca.close(); cb.close(); await s.stop(); }
});
