// Exhaustive inventory tests: masters and delete rules, units and quantities, every costing method, transfers, manufacturing,
// physical stock, batches, godowns, price lists, orders, reports, integration with the balance sheet, randomised invariants.
const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/security.js');
const R = n => Math.round(n * 100), Q = LK.QTY_UNIT;

function setup(costing) {
  const b = new LK.Books(LK.newCompanyData({ name: 'Inv Co', fyStart: '2026-04-01' }));
  b.setFeatures({ maintainInventory: true, integrateInventory: true, multiGodowns: true, batches: true, bom: true, orderProcessing: true, priceLevels: true });
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const nos = b.createUnit({ symbol: 'Nos', formalName: 'Numbers', decimals: 0 });
  const kg = b.createUnit({ symbol: 'Kg', formalName: 'Kilograms', decimals: 3 });
  const L = {
    cash: b.ledgerByName('Cash').id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id,
    supp: b.createLedger({ name: 'Supplier', groupId: G('Sundry Creditors') }).id,
    cust: b.createLedger({ name: 'Customer', groupId: G('Sundry Debtors') }).id,
    cap: b.createLedger({ name: 'Capital', groupId: G('Capital Account') }).id
  };
  const main = b.mainGodown().id;
  const it = b.createItem({ name: 'Widget', unitId: nos.id, costing: costing || 'Avg. Cost' });
  const buy = (date, qty, rate, extra) => b.saveVoucher(Object.assign({ typeId: T('Purchase'), date, mode: 'item', partyId: L.supp, allocLedgerId: L.purchase,
    entries: [{ ledgerId: L.supp, amount: -qty * rate }, { ledgerId: L.purchase, amount: qty * rate }],
    items: [{ itemId: (extra && extra.itemId) || it.id, godownId: (extra && extra.godownId) || main, batch: (extra && extra.batch) || '', expiry: (extra && extra.expiry) || '', qty: qty * Q, rate, amount: qty * rate, dir: 'in' }] }, extra && extra.v));
  const sell = (date, qty, rate, extra) => b.saveVoucher(Object.assign({ typeId: T('Sales'), date, mode: 'item', partyId: L.cust, allocLedgerId: L.sales,
    entries: [{ ledgerId: L.cust, amount: qty * rate }, { ledgerId: L.sales, amount: -qty * rate }],
    items: [{ itemId: (extra && extra.itemId) || it.id, godownId: (extra && extra.godownId) || main, batch: (extra && extra.batch) || '', qty: qty * Q, rate, amount: qty * rate, dir: 'out' }] }, extra && extra.v));
  return { b, L, T, G, nos, kg, main, it, buy, sell };
}

test('units: simple, compound, decimals, quantities in and out, delete rules', () => {
  const { b, nos, kg } = setup();
  assert.throws(() => b.createUnit({ symbol: 'nos' }), /Duplicate/);
  assert.throws(() => b.createUnit({ symbol: 'Ltr', decimals: 4 }), /0 to 3/);
  assert.throws(() => b.alterUnit(kg.id, { decimals: 5 }), /0 to 3/);
  const box = b.createUnit({ symbol: 'Box', decimals: 0 });
  assert.throws(() => b.createUnit({ compound: true, firstId: box.id, secondId: nos.id }), /conversion/);
  const cu = b.createUnit({ compound: true, firstId: box.id, secondId: nos.id, conv: 12 });
  assert.equal(cu.symbol, 'Box of 12 Nos');
  assert.throws(() => b.createUnit({ compound: true, firstId: cu.id, secondId: nos.id, conv: 2 }), /two simple units/);
  const pens = b.createItem({ name: 'Pens', unitId: cu.id });
  assert.equal(b.parseQty('2-5', pens.id), 29 * Q);
  assert.equal(b.parseQty('3', pens.id), 36 * Q);
  assert.equal(b.fmtQty(29 * Q, cu.id), '2 Box 5 Nos');
  assert.equal(b.fmtQty(0, cu.id), '0 Box');
  const rice = b.createItem({ name: 'Rice', unitId: kg.id, altUnitId: box.id, altConv: { base: 25, alt: 1 } });
  assert.equal(b.parseQty('2 box', rice.id), 50 * Q);
  assert.equal(b.parseQty('1.25', rice.id), 1250);
  assert.equal(b.parseQty('2*3', rice.id), 6 * Q);
  assert.equal(b.parseQty('', rice.id), null);
  assert.equal(b.fmtQty(1250, kg.id), '1.250 Kg');
  assert.equal(b.fmtQty(1234567 * Q, nos.id), '1,234,567 Nos');
  assert.throws(() => b.createItem({ name: 'X', unitId: kg.id, altUnitId: kg.id, altConv: { base: 1, alt: 1 } }), /different alternate unit/);
  assert.throws(() => b.createItem({ name: 'Y', unitId: kg.id, altUnitId: box.id }), /conversion/);
  assert.throws(() => b.deleteUnit(box.id), /in use/);
  const tmp = b.createUnit({ symbol: 'Tmp' }); b.deleteUnit(tmp.id); assert.equal(b.unitBySymbol('Tmp'), null);
  assert.throws(() => b.alterItem(rice.id, {}) && b.createItem({ name: 'Z' }), /unit of measure/);
});

test('stock groups, categories, godowns: hierarchy, cycles, delete rules', () => {
  const { b, nos, main, it } = setup();
  const g1 = b.createStockGroup({ name: 'Hardware' }); const g2 = b.createStockGroup({ name: 'Fasteners', parentId: g1.id });
  assert.throws(() => b.createStockGroup({ name: 'widget' }), /Duplicate/, 'stock groups and items share names');
  assert.throws(() => b.createStockGroup({ name: 'Q', parentId: 'zz' }), /Parent stock group not found/);
  assert.throws(() => b.alterStockGroup(g1.id, { parentId: g2.id }), /under itself/);
  b.alterItem(it.id, { groupId: g2.id });
  assert.throws(() => b.deleteStockGroup(g1.id), /sub-groups or items/);
  assert.throws(() => b.deleteStockGroup(g2.id), /sub-groups or items/);
  const c = b.createStockCategory({ name: 'Imported' });
  const c2 = b.createStockCategory({ name: 'Imported A', parentId: c.id });
  assert.throws(() => b.createStockCategory({ name: 'Bad', parentId: 'zz' }), /Parent stock category not found/);
  assert.throws(() => b.alterStockCategory(c.id, { parentId: c2.id }), /under itself/);
  assert.throws(() => b.alterStockCategory(c.id, { parentId: c.id }), /under itself/);
  b.alterStockCategory(c2.id, { parentId: null }); assert.equal(b.stockCategory(c2.id).parentId, null);
  b.alterItem(it.id, { categoryId: c.id });
  assert.throws(() => b.deleteStockCategory(c.id), /in use/);
  const w1 = b.createGodown({ name: 'Store A' }); const w2 = b.createGodown({ name: 'Rack 1', parentId: w1.id });
  assert.throws(() => b.alterGodown(w1.id, { parentId: w2.id }), /under itself/);
  assert.throws(() => b.deleteGodown(main), /Main Location/);
  assert.throws(() => b.deleteGodown(w1.id), /in use/);
  b.deleteGodown(w2.id); b.deleteGodown(w1.id);
  assert.equal(b.godownByName('Store A'), null);
  const it2 = b.createItem({ name: 'Bolt', unitId: nos.id, opening: [{ godownId: main, qty: 5 * Q, rate: R(2) }] });
  assert.equal(it2.opening[0].value, R(10));
  assert.throws(() => b.createItem({ name: 'Neg', unitId: nos.id, opening: [{ qty: -1 * Q, rate: 1 }] }), /cannot be negative/);
  assert.throws(() => b.createItem({ name: 'Bat', unitId: nos.id, batchWise: true, opening: [{ qty: 1 * Q, rate: 1 }] }), /batch/);
  b.deleteItem(it2.id); assert.equal(b.itemByName('Bolt'), null);
});

test('costing: average cost per financial year', () => {
  const { b, it, buy, sell } = setup('Avg. Cost');
  buy('2026-04-02', 10, R(10)); buy('2026-04-03', 10, R(20)); sell('2026-04-04', 5, R(30));
  assert.equal(b.stockAt('2026-04-30'), R(225)); // 15 x 15
  assert.equal(b.itemRateAt(it.id, '2026-04-30'), R(15));
  buy('2027-04-02', 5, R(30)); // new year: opening 15 @ 15 + 5 @ 30 = 20 @ 18.75
  assert.equal(b.stockAt('2027-04-30'), R(375));
});

test('costing: FIFO, LIFO, standard, last purchase and zero cost; negative stock', () => {
  const run = (costing, extra) => { const s = setup(costing); if (extra) s.b.alterItem(s.it.id, extra); s.buy('2026-04-02', 10, R(10)); s.buy('2026-04-03', 10, R(20)); s.sell('2026-04-04', 15, R(30)); return s.b.stockAt('2026-04-30'); };
  assert.equal(run('FIFO'), R(100));   // 5 left @ 20
  assert.equal(run('LIFO'), R(50));    // 5 left @ 10
  assert.equal(run('Std. Cost', { stdCost: R(12) }), R(60));
  assert.equal(run('Last Purchase Cost'), R(100));
  assert.equal(run('At Zero Cost'), 0);
  const s = setup('FIFO'); s.buy('2026-04-02', 5, R(10)); s.sell('2026-04-03', 8, R(30));
  assert.equal(s.b.itemQtyAt(s.it.id, '2026-04-30'), -3 * Q);
  assert.equal(s.b.negativeStock('2026-04-30').length, 1);
  s.buy('2026-04-05', 10, R(20)); // fills the 3 short first
  assert.equal(s.b.stockAt('2026-04-30'), R(140)); // 7 @ 20
});

test('stock journal: godown transfer keeps cost; manufacturing moves cost; physical stock adjusts', () => {
  const { b, T, nos, main, it, buy } = setup();
  const w = b.createGodown({ name: 'Shop' });
  buy('2026-04-02', 10, R(10));
  b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-03', items: [{ itemId: it.id, godownId: main, qty: 4 * Q, rate: R(10), amount: R(40), dir: 'out' }, { itemId: it.id, godownId: w.id, qty: 4 * Q, rate: R(99), amount: R(396), dir: 'in' }] });
  assert.equal(b.stockAt('2026-04-30'), R(100), 'a transfer does not change value');
  assert.equal(b.itemQtyAt(it.id, '2026-04-30', w.id), 4 * Q);
  assert.equal(b.godownSummary(w.id, '2026-04-30')[0].qty, 4 * Q);
  const kit = b.createItem({ name: 'Kit', unitId: nos.id });
  b.setBom(kit.id, { qty: 1 * Q, components: [{ itemId: it.id, qty: 2 * Q }] });
  assert.throws(() => b.setBom(kit.id, { qty: 1 * Q, components: [{ itemId: kit.id, qty: 1 * Q }] }), /own component/);
  b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-04', items: [{ itemId: it.id, godownId: main, qty: 2 * Q, rate: R(10), amount: R(20), dir: 'out' }, { itemId: kit.id, godownId: main, qty: 1 * Q, rate: R(20), amount: R(20), dir: 'in' }] });
  assert.equal(b.itemQtyAt(kit.id, '2026-04-30'), 1 * Q);
  assert.equal(b.stockAt('2026-04-30'), R(100), 'manufacturing moves the cost into the kit');
  b.saveVoucher({ typeId: T('Physical Stock'), date: '2026-04-05', items: [{ itemId: it.id, godownId: main, qty: 3 * Q, rate: 0, amount: 0, dir: 'phys' }] });
  assert.equal(b.itemQtyAt(it.id, '2026-04-30', main), 3 * Q, 'physical count of 3 (was 4) in Main Location');
  assert.throws(() => b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-06', items: [] }), /at least one stock item/);
  assert.throws(() => b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-06', items: [{ itemId: it.id, godownId: main, qty: 0, dir: 'out' }] }), /quantity/);
  assert.throws(() => b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-06', items: [{ itemId: it.id, godownId: 'zz', qty: 1, dir: 'out' }] }), /Godown not found/);
  assert.throws(() => b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-06', items: [{ itemId: it.id, godownId: main, qty: Q, dir: 'sideways' }] }), /direction/);
  const iv = b.itemVouchers(it.id, '2026-04-01', '2026-04-30');
  assert.deepEqual(iv.rows.map(r => r.closingQty), [10 * Q, 10 * Q, 8 * Q, 7 * Q]);
  assert.equal(iv.closingQty, 7 * Q);
  const ivMain = b.itemVouchers(it.id, '2026-04-01', '2026-04-30', main);
  assert.deepEqual(ivMain.rows.map(r => r.closingQty), [10 * Q, 6 * Q, 4 * Q, 3 * Q]);
  assert.equal(ivMain.closingQty, 3 * Q);
});

test('batches, expiry, ageing, reorder, movement analysis, last rate, stock query', () => {
  const { b, nos, buy, sell, main, L } = setup();
  const med = b.createItem({ name: 'Syrup', unitId: nos.id, batchWise: true, useExpiry: true, reorderLevel: 50 * Q });
  assert.throws(() => buy('2026-04-02', 5, R(10), { itemId: med.id }), /batch/);
  buy('2026-04-02', 20, R(10), { itemId: med.id, batch: 'B1', expiry: '2026-12-31' });
  buy('2026-06-02', 20, R(12), { itemId: med.id, batch: 'B2', expiry: '2027-06-30' });
  sell('2026-06-10', 5, R(20), { itemId: med.id, batch: 'B1' });
  const bs = b.batchSummary('2026-06-30', med.id);
  assert.deepEqual(bs.map(x => [x.batch, x.qty, x.expiry]), [['B1', 15 * Q, '2026-12-31'], ['B2', 20 * Q, '2027-06-30']]);
  assert.equal(b.reorderStatus('2026-06-30')[0].short, 15 * Q);
  const ag = b.ageing('2026-06-30');
  const row = ag.rows.find(r => r.item.id === med.id);
  assert.deepEqual(row.buckets, [20 * Q, 0, 15 * Q, 0, 0]); // FIFO: oldest 5 sold; 15 of April (89 days), 20 of June (28 days)
  const mv = b.movementAnalysis('2026-04-01', '2026-06-30').get(med.id);
  assert.equal(mv.inQty, 40 * Q); assert.equal(mv.outQty, 5 * Q); assert.equal(mv.parties.get(L.supp).inQty, 40 * Q);
  assert.equal(b.lastRate(med.id, L.cust, 'sale').rate, R(20));
  assert.equal(b.lastRate(med.id, null, 'purchase').rate, R(12));
  const q = b.stockQuery(med.id, '2026-06-30');
  assert.equal(q.qty, 35 * Q); assert.equal(q.batches.length, 2); assert.equal(q.godowns[0].qty, 35 * Q);
  assert.ok(main);
});

test('price levels and quantity breaks', () => {
  const { b, it } = setup();
  b.setPriceLevels(['Retail', 'Wholesale', 'Retail', ' ']);
  assert.deepEqual(b.d.priceLevels, ['Retail', 'Wholesale']);
  assert.throws(() => b.savePriceList({ level: 'VIP', from: '2026-04-01', rows: [] }), /price level/);
  b.savePriceList({ level: 'Wholesale', from: '2026-04-01', rows: [{ itemId: it.id, fromQty: 0, rate: R(100) }, { itemId: it.id, fromQty: 10 * Q, rate: R(90), discBp: 500 }] });
  b.savePriceList({ level: 'Wholesale', from: '2026-07-01', rows: [{ itemId: it.id, fromQty: 0, rate: R(110) }] });
  assert.equal(b.priceFor(it.id, 'Wholesale', '2026-05-01', 5 * Q).rate, R(100));
  assert.deepEqual([b.priceFor(it.id, 'Wholesale', '2026-05-01', 12 * Q).rate, b.priceFor(it.id, 'Wholesale', '2026-05-01', 12 * Q).discBp], [R(90), 500]);
  assert.equal(b.priceFor(it.id, 'Wholesale', '2026-08-01', 12 * Q).rate, R(110));
  assert.equal(b.priceFor(it.id, 'Retail', '2026-08-01', 1), null);
  assert.equal(b.priceFor(it.id, '', '2026-08-01', 1), null);
  b.savePriceList({ level: 'Wholesale', from: '2026-07-01', rows: [{ itemId: it.id, fromQty: 0, rate: R(120) }] });
  assert.equal(b.d.priceLists.length, 2, 'saving the same level and date replaces the list');
});

test('orders: partial fulfilment, several orders, closing, tracking numbers, wrong party', () => {
  const { b, T, L, main, it, buy, sell } = setup();
  buy('2026-04-01', 100, R(10));
  const so = (date, qty, ref) => b.saveVoucher({ typeId: T('Sales Order'), date, ref, partyId: L.cust, items: [{ itemId: it.id, godownId: main, qty: qty * Q, rate: R(30), amount: qty * R(30), dir: 'order' }] });
  const o1 = so('2026-04-02', 10, 'SO-1'), o2 = so('2026-04-03', 10, 'SO-2');
  assert.equal(b.orderStatus(o1), 'Pending');
  sell('2026-04-05', 15, R(30), { v: { orderIds: [o1.id, o2.id] } });
  assert.equal(b.orderStatus(b.voucher(o1.id)), 'Fulfilled');
  assert.equal(b.orderStatus(b.voucher(o2.id)), 'Partly fulfilled');
  const out = b.ordersOutstanding('sale', '2026-04-30');
  assert.deepEqual(out.map(r => [r.orderNo, r.pending, r.value]), [['SO-2', 5 * Q, R(150)]]);
  assert.equal(b.pendingOrders('sale', L.cust, '2026-04-30').length, 1);
  b.closeOrder(o2.id);
  assert.equal(b.orderStatus(b.voucher(o2.id)), 'Closed');
  assert.equal(b.ordersOutstanding('sale', '2026-04-30').length, 0);
  assert.equal(b.stockAt('2026-04-30'), R(850), 'orders do not move stock');
  const other = b.createLedger({ name: 'Other', groupId: b.groupByName('Sundry Debtors').id });
  assert.throws(() => b.saveVoucher({ typeId: T('Sales'), date: '2026-04-06', mode: 'item', partyId: other.id, allocLedgerId: L.sales, orderIds: [o1.id],
    entries: [{ ledgerId: other.id, amount: 100 }, { ledgerId: L.sales, amount: -100 }], items: [{ itemId: it.id, godownId: main, qty: Q, rate: 100, amount: 100, dir: 'out' }] }), /another party/);
  assert.throws(() => b.saveVoucher({ typeId: T('Sales'), date: '2026-04-06', mode: 'item', partyId: L.cust, allocLedgerId: L.sales,
    entries: [{ ledgerId: L.cust, amount: 100 }, { ledgerId: L.sales, amount: -100 }], items: [{ itemId: it.id, godownId: main, qty: Q, rate: 100, amount: 100, dir: 'order' }] }), /only allowed in order vouchers/);
  assert.throws(() => b.closeOrder(b.d.vouchers[0].id), /Order not found/);
});

test('cancelled and optional vouchers do not move stock; delivery note then tracked invoice counts once', () => {
  const { b, T, L, main, it, buy, sell } = setup();
  buy('2026-04-01', 10, R(10));
  const s = sell('2026-04-02', 4, R(30)); b.cancelVoucher(s.id);
  sell('2026-04-03', 3, R(30), { v: { optional: true } });
  assert.equal(b.itemQtyAt(it.id, '2026-04-30'), 10 * Q);
  b.setFeatures({ trackingNumbers: true });
  b.saveVoucher({ typeId: T('Delivery Note'), date: '2026-04-04', partyId: L.cust, trackRef: 'DN1', items: [{ itemId: it.id, godownId: main, qty: 2 * Q, rate: R(30), amount: R(60), dir: 'out' }] });
  sell('2026-04-05', 2, R(30), { v: { trackRef: 'DN1' } });
  assert.equal(b.itemQtyAt(it.id, '2026-04-30'), 8 * Q, 'the tracked invoice does not move stock again');
});

test('integrated inventory: closing stock in P&L and balance sheet; trial balance carries opening stock', () => {
  const { b, it, buy, sell, L } = setup();
  b.alterItem(it.id, { opening: [{ qty: 5 * Q, rate: R(10) }] });
  b.alterLedger(L.cap, { opening: -R(50) });
  buy('2026-04-02', 10, R(10)); sell('2026-04-03', 6, R(25));
  const P = b.profitLoss('2026-04-01', '2027-03-31');
  assert.equal(P.stock.opening, R(50)); assert.equal(P.stock.closing, R(90));
  assert.equal(P.grossProfit, R(150) - R(100) + R(90) - R(50));
  const BS = b.balanceSheet('2026-04-01', '2027-03-31');
  assert.equal(BS.liabTotal, BS.assetTotal); assert.equal(BS.diff, 0);
  const tb = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(tb.totalDr, tb.totalCr); assert.equal(tb.openingStock, R(50));
  const BS2 = b.balanceSheet('2027-04-01', '2028-03-31'); assert.equal(BS2.liabTotal, BS2.assetTotal);
  const tb2 = b.trialBalance('2027-04-01', '2028-03-31'); assert.equal(tb2.totalDr, tb2.totalCr);
});

test('randomised stock: quantities and values stay consistent across reports', () => {
  const { b, nos, T, L, main, buy, sell } = setup();
  const items = ['A', 'B', 'C', 'D'].map((n, i) => b.createItem({ name: 'Item ' + n, unitId: nos.id, costing: LK.COSTING[i] }));
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 400; i++) {
    const it = items[rnd(items.length)]; const date = LK.addDays('2026-04-01', rnd(300));
    if (rnd(3)) buy(date, 1 + rnd(20), R(5 + rnd(20)), { itemId: it.id }); else sell(date, 1 + rnd(10), R(30), { itemId: it.id });
  }
  void T; void L; void main;
  const S = b.stockSummary('2026-04-01', '2027-03-31');
  for (const it of items) {
    const r = S.get(it.id);
    assert.equal(r.openQty + r.inQty - r.outQty, r.qty, it.name + ': opening + in - out = closing');
    const iv = b.itemVouchers(it.id, '2026-04-01', '2027-03-31');
    assert.equal(iv.closingQty, r.qty);
    const last = iv.rows[iv.rows.length - 1]; if (last) assert.equal(last.closingQty, r.qty);
  }
  const total = [...S.values()].reduce((t, r) => t + r.value, 0);
  assert.equal(total, b.stockAt('2027-03-31'));
  const BS = b.balanceSheet('2026-04-01', '2027-03-31'); assert.equal(BS.liabTotal, BS.assetTotal);
  const months = b.itemMonthly(items[0].id, '2026-04-01', '2027-03-31');
  assert.equal(months.reduce((t, m) => t + m.inQty - m.outQty, 0), S.get(items[0].id).qty);
});

test('sales returns (credit note, rejection in) come back at cost and reduce outwards', () => {
  for (const costing of ['Avg. Cost', 'FIFO']) {
    const { b, T, L, main, it, buy, sell } = setup(costing);
    buy('2026-04-02', 10, R(100)); sell('2026-04-05', 6, R(150));
    b.saveVoucher({ typeId: T('Credit Note'), date: '2026-04-08', mode: 'item', partyId: L.cust, allocLedgerId: L.sales,
      entries: [{ ledgerId: L.cust, amount: -R(300) }, { ledgerId: L.sales, amount: R(300) }],
      items: [{ itemId: it.id, godownId: main, qty: 2 * Q, rate: R(150), amount: R(300), dir: 'in' }] });
    assert.equal(b.itemQtyAt(it.id, '2026-04-30'), 6 * Q, costing + ': 2 back in stock');
    assert.equal(b.stockAt('2026-04-30'), R(600), costing + ': valued at the cost of 100, not the selling price of 150');
    const r = b.stockSummary('2026-04-01', '2026-04-30').get(it.id);
    assert.deepEqual([r.inQty, r.outQty, r.outValue], [10 * Q, 4 * Q, R(600)], costing + ': shown as reduced outwards');
  }
  const { b, T, L, main, it, buy, sell } = setup('Avg. Cost');
  buy('2026-04-02', 10, R(100)); sell('2026-04-05', 3, R(150));
  b.saveVoucher({ typeId: T('Rejection In'), date: '2026-04-06', partyId: L.cust, items: [{ itemId: it.id, godownId: main, qty: 1 * Q, rate: R(150), amount: R(150), dir: 'in' }] });
  assert.equal(b.stockAt('2026-04-30'), R(800));
});
