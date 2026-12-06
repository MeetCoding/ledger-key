const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
const Q = 1000;

function setup(costing, extra) {
  const b = new LK.Books(LK.newCompanyData({ name: 'Stock Co', fyStart: '2026-04-01' }));
  const G = n => b.groupByName(n).id;
  const nos = b.createUnit({ symbol: 'Nos', formalName: 'Numbers', decimals: 0 });
  const L = {
    cash: b.ledgerByName('Cash').id,
    capital: b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -100000 }).id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    purchase: b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id,
    supplier: b.createLedger({ name: 'Supplier', groupId: G('Sundry Creditors') }).id,
    customer: b.createLedger({ name: 'Customer', groupId: G('Sundry Debtors') }).id
  };
  const main = b.mainGodown().id;
  const widget = b.createItem(Object.assign({ name: 'Widget', unitId: nos.id, costing: costing || 'Avg. Cost', stdCost: 11000,
    opening: [{ godownId: main, qty: 10 * Q, rate: 10000 }] }, extra || {}));
  const T = n => b.vtypeByName(n).id;
  const purchase = (date, qty, rate, extraItems) => b.saveVoucher({ typeId: T('Purchase'), date, mode: 'item', partyId: L.supplier, allocLedgerId: L.purchase,
    entries: [{ ledgerId: L.supplier, amount: -qty * rate }, { ledgerId: L.purchase, amount: qty * rate }],
    items: [{ itemId: widget.id, godownId: main, qty: qty * Q, rate, amount: qty * rate, dir: 'in' }].concat(extraItems || []) });
  const sale = (date, qty, rate) => b.saveVoucher({ typeId: T('Sales'), date, mode: 'item', partyId: L.cash, allocLedgerId: L.sales,
    entries: [{ ledgerId: L.cash, amount: qty * rate }, { ledgerId: L.sales, amount: -qty * rate }],
    items: [{ itemId: widget.id, godownId: main, qty: qty * Q, rate, amount: qty * rate, dir: 'out' }] });
  return { b, L, T, nos, main, widget, purchase, sale };
}
const FY = ['2026-04-01', '2027-03-31'];

test('seeding: 18 voucher types incl. inventory, Main Location godown, inventory on for new companies', () => {
  const { b } = setup();
  assert.equal(b.d.voucherTypes.length, 18);
  assert.ok(b.vtypeByName('Stock Journal') && b.vtypeByName('Delivery Note') && b.vtypeByName('Physical Stock'));
  assert.equal(b.mainGodown().name, 'Main Location');
  assert.equal(b.d.features.maintainInventory, true);
});

test('v0.4 company files are migrated', () => {
  const old = LK.newCompanyData({ name: 'Old', fyStart: '2026-04-01' });
  old.version = 1; old.voucherTypes = old.voucherTypes.slice(0, 8);
  for (const k of ['units', 'stockGroups', 'stockCategories', 'godowns', 'items', 'priceLevels', 'priceLists']) delete old[k];
  old.features = { warnNegativeCash: true, showCurBal: true };
  const b = new LK.Books(old);
  assert.equal(b.d.version, 3);
  assert.equal(b.d.voucherTypes.length, 18);
  assert.equal(b.d.features.maintainInventory, false); // existing companies opt in from F11
  assert.ok(b.mainGodown());
});

test('quantity parsing and formatting incl. alternate and compound units', () => {
  const { b, nos } = setup();
  const box = b.createUnit({ symbol: 'Box', decimals: 0 });
  const kg = b.createUnit({ symbol: 'Kg', formalName: 'Kilograms', decimals: 3 });
  const pen = b.createItem({ name: 'Pen', unitId: nos.id, altUnitId: box.id, altConv: { base: 12, alt: 1 } });
  assert.equal(b.parseQty('24', pen.id), 24 * Q);
  assert.equal(b.parseQty('2 box', pen.id), 24 * Q);
  const rice = b.createItem({ name: 'Rice', unitId: kg.id });
  assert.equal(b.parseQty('2.5', rice.id), 2500);
  assert.equal(b.fmtQty(2500, kg.id), '2.500 Kg');
  const comp = b.createUnit({ compound: true, firstId: box.id, secondId: nos.id, conv: 12 });
  assert.equal(comp.symbol, 'Box of 12 Nos');
  const ink = b.createItem({ name: 'Ink', unitId: comp.id });
  assert.equal(b.parseQty('2-5', ink.id), 29 * Q);
  assert.equal(b.fmtQty(29 * Q, comp.id), '2 Box 5 Nos');
  assert.throws(() => b.createUnit({ symbol: 'nos' }), /Duplicate/);
  assert.throws(() => b.createItem({ name: 'widget', unitId: nos.id }), /Duplicate/);
});

const expected = { 'Avg. Cost': 170000, 'FIFO': 180000, 'LIFO': 160000, 'Std. Cost': 165000, 'Last Purchase Cost': 180000, 'At Zero Cost': 0 };
for (const [method, value] of Object.entries(expected)) {
  test('closing stock by ' + method, () => {
    const { b, widget, purchase, sale } = setup(method);
    purchase('2026-04-05', 20, 12000);  // 20 @ 120
    sale('2026-04-10', 15, 20000);      // 15 @ 200
    const st = b.stockState('2027-03-31').get(widget.id);
    assert.equal(st.qty, 15 * Q);
    assert.equal(st.value, value);
  });
}

test('closing stock flows into P&L, Balance Sheet and Trial Balance', () => {
  const { b, L, widget, purchase, sale } = setup('Avg. Cost');
  purchase('2026-04-05', 20, 12000);
  sale('2026-04-10', 15, 20000);
  assert.ok(b.stockIntegrated());
  const P = b.profitLoss(...FY);
  assert.equal(P.stock.opening, 100000);
  assert.equal(P.stock.closing, 170000);
  assert.equal(P.grossProfit, 300000 + 170000 - 100000 - 240000);
  const BS = b.balanceSheet(...FY);
  assert.equal(BS.diff, 0, 'opening stock offsets capital');
  assert.equal(BS.liabTotal, BS.assetTotal);
  assert.equal(BS.assets.find(a => a.name === 'Current Assets').amount, 300000 + 170000);
  const TB = b.trialBalance(...FY);
  assert.equal(TB.totalDr, TB.totalCr);
  assert.equal(TB.openingStock, 100000);
  // switching integration off falls back to accounts only
  b.d.features.integrateInventory = false;
  assert.equal(b.profitLoss(...FY).stock, null);
});

test('average cost carries into the next financial year', () => {
  const { b, widget, purchase, sale } = setup('Avg. Cost');
  purchase('2026-04-05', 20, 12000);
  sale('2026-04-10', 15, 20000);
  purchase('2027-04-05', 5, 15000);   // FY2: opening 15 @ 113.33 (1700) + 5 @ 150 (750)
  const st = b.stockState('2028-03-31').get(widget.id);
  assert.equal(st.qty, 20 * Q);
  assert.equal(st.value, 245000);
  const BS = b.balanceSheet('2027-04-01', '2028-03-31');
  assert.equal(BS.liabTotal, BS.assetTotal);
  const TB = b.trialBalance('2027-04-01', '2028-03-31');
  assert.equal(TB.totalDr, TB.totalCr);
  const P = b.profitLoss('2027-04-01', '2028-03-31');
  assert.equal(P.stock.opening, 170000);
});

test('mid-year period P&L shows only that period', () => {
  const { b, purchase, sale } = setup('FIFO');
  purchase('2026-04-05', 20, 12000);
  sale('2026-04-10', 5, 20000);
  sale('2026-05-10', 5, 20000);
  const P = b.profitLoss('2026-05-01', '2026-05-31');
  const sales = P.trading.cr.find(r => r.name === 'Sales Accounts');
  assert.equal(sales.amount, 100000);
  assert.equal(P.trading.dr.find(r => r.name === 'Purchase Accounts').amount, 0);
  const BS = b.balanceSheet('2026-05-01', '2026-05-31');
  assert.equal(BS.liabTotal, BS.assetTotal);
});

test('inventory-only vouchers, stock journal (manufacture and transfer), physical stock', () => {
  const { b, T, nos, main, widget } = setup('Avg. Cost');
  const store = b.createGodown({ name: 'Store' });
  const part = b.createItem({ name: 'Part', unitId: nos.id, opening: [{ godownId: main, qty: 50 * Q, rate: 1000 }] });
  b.setBom(widget.id, { qty: 1 * Q, components: [{ itemId: part.id, godownId: main, qty: 4 * Q }] });
  // manufacture 5 widgets from 20 parts
  b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-06', items: [
    { itemId: part.id, godownId: main, qty: 20 * Q, rate: 1000, amount: 20000, dir: 'out' },
    { itemId: widget.id, godownId: main, qty: 5 * Q, rate: 4000, amount: 20000, dir: 'in' }] });
  // transfer 3 widgets to Store
  b.saveVoucher({ typeId: T('Stock Journal'), date: '2026-04-07', items: [
    { itemId: widget.id, godownId: main, qty: 3 * Q, rate: 0, amount: 0, dir: 'out' },
    { itemId: widget.id, godownId: store.id, qty: 3 * Q, rate: 0, amount: 0, dir: 'in' }] });
  // delivery note without accounting entries
  const dn = b.saveVoucher({ typeId: T('Delivery Note'), date: '2026-04-08', partyId: null, items: [{ itemId: part.id, godownId: main, qty: 5 * Q, rate: 2000, amount: 10000, dir: 'out' }] });
  assert.equal(dn.entries.length, 0);
  // physical count: 20 parts found in Main Location (book: 25)
  b.saveVoucher({ typeId: T('Physical Stock'), date: '2026-04-30', items: [{ itemId: part.id, godownId: main, qty: 20 * Q, rate: 0, amount: 0, dir: 'phys' }] });
  const st = b.stockState('2026-04-30');
  assert.equal(st.get(part.id).qty, 20 * Q);
  assert.equal(st.get(widget.id).qty, 15 * Q);
  assert.equal(st.get(widget.id).godowns.get(store.id), 3 * Q);
  assert.equal(b.godownSummary(store.id, '2026-04-30')[0].qty, 3 * Q);
  // the transfer moved quantity between godowns without changing inwards/outwards or cost
  const sum = b.stockSummary('2026-04-01', '2026-04-30').get(widget.id);
  assert.equal(sum.inQty, 5 * Q); assert.equal(sum.outQty, 0);
  const iv = b.itemVouchers(part.id, '2026-04-01', '2026-04-30');
  assert.equal(iv.rows.length, 3);
  assert.equal(iv.rows[2].outQty, 5 * Q, 'physical stock shortage shows as outward');
  assert.equal(iv.closingQty, 20 * Q);
  const db = b.dayBook('2026-04-08', '2026-04-08');
  assert.equal(db[0].qtyOut, '5 Nos');
  assert.throws(() => b.saveVoucher({ typeId: T('Delivery Note'), date: '2026-04-08', items: [] }), /at least one stock item/);
  assert.throws(() => b.deleteItem(part.id), /vouchers/);
});

test('stock summary inwards/outwards and group totals', () => {
  const { b, nos, widget, purchase, sale } = setup('FIFO');
  const g = b.createStockGroup({ name: 'Hardware' });
  b.alterItem(widget.id, { groupId: g.id });
  purchase('2026-04-05', 20, 12000); sale('2026-04-10', 15, 20000);
  const rows = b.stockSummary('2026-04-01', '2026-04-30');
  const r = rows.get(widget.id);
  assert.deepEqual([r.openQty, r.inQty, r.outQty, r.qty], [10 * Q, 20 * Q, 15 * Q, 15 * Q]);
  assert.equal(r.inValue, 240000); assert.equal(r.outValue, 300000);
  const gt = b.stockGroupTotals(rows).get(g.id);
  assert.equal(gt.value, 180000); assert.equal(gt.qtyAddable, true);
  const monthly = b.itemMonthly(widget.id, ...FY);
  assert.equal(monthly.length, 12); assert.equal(monthly[0].inQty, 20 * Q); assert.equal(monthly[11].qty, 15 * Q);
});

test('batches, expiry, ageing, reorder and negative stock', () => {
  const { b, nos, main } = setup();
  b.d.features.batches = true;
  const med = b.createItem({ name: 'Syrup', unitId: nos.id, batchWise: true, useExpiry: true, reorderLevel: 30 * Q,
    opening: [{ godownId: main, batch: 'B1', qty: 10 * Q, rate: 5000, expiry: '2026-09-30' }] });
  assert.throws(() => b.saveVoucher({ typeId: b.vtypeByName('Receipt Note').id, date: '2026-05-01', items: [{ itemId: med.id, godownId: main, qty: 5 * Q, rate: 5000, amount: 25000, dir: 'in' }] }), /batch/);
  b.saveVoucher({ typeId: b.vtypeByName('Receipt Note').id, date: '2026-05-01', items: [{ itemId: med.id, godownId: main, batch: 'B2', qty: 5 * Q, rate: 5000, amount: 25000, dir: 'in', expiry: '2027-03-31' }] });
  const batches = b.batchSummary('2026-06-30', med.id);
  assert.deepEqual(batches.map(x => [x.batch, x.qty / Q, x.expiry]), [['B1', 10, '2026-09-30'], ['B2', 5, '2027-03-31']]);
  const age = b.ageing('2026-06-30');
  const row = age.rows.find(r => r.item.id === med.id);
  assert.equal(row.buckets[1], 5 * Q);  // received 1-May: 31-60 days
  assert.equal(row.buckets[2], 10 * Q); // opening on 1-Apr: 90 days old
  assert.equal(b.reorderStatus('2026-06-30').find(r => r.item.id === med.id).short, 15 * Q);
  b.saveVoucher({ typeId: b.vtypeByName('Delivery Note').id, date: '2026-06-01', items: [{ itemId: med.id, godownId: main, batch: 'B1', qty: 20 * Q, rate: 0, amount: 0, dir: 'out' }] });
  assert.equal(b.negativeStock('2026-06-30')[0].item.id, med.id);
});

test('price levels and last rates', () => {
  const { b, L, widget, purchase, sale } = setup();
  b.setPriceLevels(['Wholesale', 'Retail']);
  b.savePriceList({ level: 'Wholesale', from: '2026-04-01', rows: [{ itemId: widget.id, fromQty: 0, rate: 18000 }, { itemId: widget.id, fromQty: 100 * Q, rate: 17000, discBp: 200 }] });
  b.savePriceList({ level: 'Wholesale', from: '2026-07-01', rows: [{ itemId: widget.id, fromQty: 0, rate: 19000 }] });
  assert.equal(b.priceFor(widget.id, 'Wholesale', '2026-05-01', 5 * Q).rate, 18000);
  assert.deepEqual(b.priceFor(widget.id, 'Wholesale', '2026-05-01', 150 * Q), { rate: 17000, discBp: 200, listFrom: '2026-04-01' });
  assert.equal(b.priceFor(widget.id, 'Wholesale', '2026-08-01', 5 * Q).rate, 19000);
  assert.equal(b.priceFor(widget.id, 'Retail', '2026-08-01', 5 * Q), null);
  purchase('2026-04-05', 20, 12000); sale('2026-04-10', 1, 21000);
  assert.equal(b.lastRate(widget.id, L.supplier, 'purchase').rate, 12000);
  assert.equal(b.lastRate(widget.id, null, 'sale').rate, 21000);
  const q = b.stockQuery(widget.id, '2026-04-30');
  assert.equal(q.qty, 29 * Q); assert.equal(q.prices.length, 1);
  assert.equal(LK.lineAmount(3 * Q, 10000, 1000), 27000); // 3 x 100 less 10%
});

test('tracking: an invoice against a delivery note does not move stock twice', () => {
  const { b, L, T, main, widget } = setup();
  b.d.features.trackingNumbers = true;
  b.saveVoucher({ typeId: T('Delivery Note'), date: '2026-04-05', partyId: L.customer, items: [{ itemId: widget.id, godownId: main, qty: 4 * Q, rate: 20000, amount: 80000, dir: 'out' }] });
  b.saveVoucher({ typeId: T('Sales'), date: '2026-04-06', mode: 'item', partyId: L.customer, allocLedgerId: L.sales, trackRef: 'Delivery Note 1',
    entries: [{ ledgerId: L.customer, amount: 80000 }, { ledgerId: L.sales, amount: -80000 }],
    items: [{ itemId: widget.id, godownId: main, qty: 4 * Q, rate: 20000, amount: 80000, dir: 'out' }] });
  assert.equal(b.stockState('2026-04-30').get(widget.id).qty, 6 * Q);
});

test('Tally XML import of units, stock groups, godowns, items with opening and item vouchers', () => {
  const b = new LK.Books(LK.newCompanyData({ name: 'Imp', fyStart: '2026-04-01' }));
  const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
<TALLYMESSAGE><UNIT NAME="Nos"><NAME>Nos</NAME><ISSIMPLEUNIT>Yes</ISSIMPLEUNIT><DECIMALPLACES>0</DECIMALPLACES></UNIT></TALLYMESSAGE>
<TALLYMESSAGE><STOCKGROUP NAME="Electronics"><PARENT></PARENT><ISADDABLE>Yes</ISADDABLE></STOCKGROUP></TALLYMESSAGE>
<TALLYMESSAGE><GODOWN NAME="Warehouse 2"><PARENT></PARENT></GODOWN></TALLYMESSAGE>
<TALLYMESSAGE><STOCKITEM NAME="Charger"><PARENT>Electronics</PARENT><BASEUNITS>Nos</BASEUNITS><COSTINGMETHOD>FIFO</COSTINGMETHOD>
 <OPENINGBALANCE> 10 Nos</OPENINGBALANCE><OPENINGVALUE>-2500.00</OPENINGVALUE><OPENINGRATE>250.00/Nos</OPENINGRATE>
 <BATCHALLOCATIONS.LIST><GODOWNNAME>Warehouse 2</GODOWNNAME><BATCHNAME>Primary Batch</BATCHNAME><OPENINGBALANCE> 10 Nos</OPENINGBALANCE><OPENINGVALUE>-2500.00</OPENINGVALUE><OPENINGRATE>250.00/Nos</OPENINGRATE></BATCHALLOCATIONS.LIST>
</STOCKITEM></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Sales"><PARENT>Sales Accounts</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Sales"><DATE>20260410</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><PARTYLEDGERNAME>Cash</PARTYLEDGERNAME>
 <LEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-1200.00</AMOUNT></LEDGERENTRIES.LIST>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Charger</STOCKITEMNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><RATE>400.00/Nos</RATE><AMOUNT>1200.00</AMOUNT><ACTUALQTY> 3 Nos</ACTUALQTY><BILLEDQTY> 3 Nos</BILLEDQTY>
  <BATCHALLOCATIONS.LIST><GODOWNNAME>Warehouse 2</GODOWNNAME><BATCHNAME>Primary Batch</BATCHNAME><AMOUNT>1200.00</AMOUNT><ACTUALQTY> 3 Nos</ACTUALQTY></BATCHALLOCATIONS.LIST>
  <ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Sales</LEDGERNAME><AMOUNT>1200.00</AMOUNT></ACCOUNTINGALLOCATIONS.LIST>
 </ALLINVENTORYENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE><VOUCHER VCHTYPE="Stock Journal"><DATE>20260412</DATE><VOUCHERTYPENAME>Stock Journal</VOUCHERTYPENAME>
 <INVENTORYENTRIESOUT.LIST><STOCKITEMNAME>Charger</STOCKITEMNAME><RATE>250.00/Nos</RATE><AMOUNT>-500.00</AMOUNT><ACTUALQTY> 2 Nos</ACTUALQTY><BATCHALLOCATIONS.LIST><GODOWNNAME>Warehouse 2</GODOWNNAME><ACTUALQTY> 2 Nos</ACTUALQTY><AMOUNT>-500.00</AMOUNT></BATCHALLOCATIONS.LIST></INVENTORYENTRIESOUT.LIST>
 <INVENTORYENTRIESIN.LIST><STOCKITEMNAME>Charger</STOCKITEMNAME><RATE>250.00/Nos</RATE><AMOUNT>500.00</AMOUNT><ACTUALQTY> 2 Nos</ACTUALQTY><BATCHALLOCATIONS.LIST><GODOWNNAME>Main Location</GODOWNNAME><ACTUALQTY> 2 Nos</ACTUALQTY><AMOUNT>500.00</AMOUNT></BATCHALLOCATIONS.LIST></INVENTORYENTRIESIN.LIST>
</VOUCHER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  const s = LK.importTallyXml(b, xml);
  assert.equal(s.units, 1); assert.equal(s.stockGroups, 1); assert.equal(s.godowns, 1); assert.equal(s.stockItems, 1);
  assert.equal(s.vouchers, 2, JSON.stringify(s.skipped));
  const ch = b.itemByName('Charger');
  assert.equal(ch.costing, 'FIFO'); assert.equal(ch.opening[0].value, 250000);
  const st = b.stockState('2026-04-30').get(ch.id);
  assert.equal(st.qty, 7 * Q);
  assert.equal(st.godowns.get(b.godownByName('Warehouse 2').id), 5 * Q);
  assert.equal(st.godowns.get(b.mainGodown().id), 2 * Q);
  const v = b.d.vouchers.find(x => x.mode === 'item');
  assert.equal(v.partyId, b.ledgerByName('Cash').id);
  assert.equal(b.balanceSheet(...FY).liabTotal, b.balanceSheet(...FY).assetTotal);
});
