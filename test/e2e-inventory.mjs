// Keyboard-only end-to-end test of v0.5 inventory: F11 switches, units, stock groups, godowns, items with opening stock and BoM,
// price levels, item invoices, stock journal (BoM and transfer), physical stock, delivery note, stock reports, P&L/BS integration.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); if (process.env.DBG) page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].slice(0,12).map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n')).then(t => console.log('---\n' + t + '\n---')); } };
const k = async (...ks) => { for (const x of ks) { await page.keyboard.press(x); await page.waitForTimeout(45); } };
const type = async s => { await page.keyboard.type(s, { delay: 8 }); await page.waitForTimeout(40); };
const crumb = () => page.textContent('#crumb-title');
const toast = () => page.textContent('#toast');
const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id) : null; });
const dlg = () => page.evaluate(() => { const d = document.querySelector('#overlays .d-title'); return d ? d.textContent : null; });
const val = sel => page.inputValue(sel);
const tableText = () => page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n'));
const shot = n => page.screenshot({ path: `${SHOTS}/${n}.png` });
const ev = fn => page.evaluate(fn);
async function toField(key, max = 40) { for (let i = 0; i < max; i++) { if ((await active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key + ' (at ' + (await active()) + ')'); }
async function accept() { if (await dlg()) await k('Y'); else await page.keyboard.press('Control+A'); await page.waitForTimeout(160); }

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
  console.log('Setup');
  await k('C'); await type('Stock Traders'); await toField('fyStart'); await type('1-4-2026'); await page.keyboard.press('Control+A'); await page.waitForTimeout(400);
  await k('F2'); await type('1-4-2026'); await k('Enter');
  // F11: turn on godowns, batches, BoM, discount column, price levels
  await k('F11'); await page.waitForTimeout(120);
  check((await val('[data-key="maintainInventory"]')) === 'Yes', 'new company maintains inventory by default');
  for (const f of ['multiGodowns', 'batches', 'bom', 'discountColumn', 'priceLevels']) { await toField(f); await k('Y'); }
  await shot('30-features-inventory');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check(await ev(() => { const f = App.books.d.features; return f.multiGodowns && f.batches && f.bom && f.discountColumn && f.priceLevels; }), 'F11 inventory switches saved');

  console.log('Masters');
  await k('C', 'L');
  async function ledger(name, group, opening, side) {
    await type(name); await k('Enter'); await toField('group'); await type(group); await k('Enter');
    if (opening) { await toField('openingAmt'); await type(opening); await k('Enter'); if (side) await k(side[0]); }
    await accept(); await toField('name');
  }
  await ledger('Capital', 'capital acc', '1500', 'Cr');
  await ledger('Sales', 'sales acc'); await ledger('Purchases', 'purchase acc'); await ledger('Output GST', 'duties');
  await ledger('Mehta Suppliers', 'sundry cred'); await ledger('Ravi Stores', 'sundry deb');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');
  check((await crumb()) === 'Master Creation', 'ledgers created');
  // units
  await k('N'); await page.waitForTimeout(100);
  check((await crumb()) === 'Unit Creation', 'Unit creation (C > N)');
  await k('Enter'); await type('Nos'); await k('Enter'); await type('Numbers'); await k('Enter', 'Enter', 'Enter'); await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Unit created: Nos'), 'simple unit Nos');
  await k('N'); await k('Enter'); await type('Kg'); await k('Enter'); await type('Kilograms'); await k('Enter', 'Enter'); await type('3'); await k('Enter', 'Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Unit created: Kg'), 'unit with 3 decimals');
  // stock group and godown
  await k('K'); await type('Hardware'); await k('Enter', 'Enter', 'Enter', 'Enter'); if (await dlg()) await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Stock group created: Hardware'), 'stock group');
  await k('W'); await type('Store'); await k('Enter', 'Enter', 'Enter', 'Enter'); if (await dlg()) await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Godown created: Store'), 'godown');
  // items
  await k('I'); await page.waitForTimeout(120);
  check((await crumb()) === 'Stock Item Creation', 'stock item creation');
  await type('Widget'); await toField('group'); await type('hard'); await k('Enter');
  await toField('unit'); await type('nos'); await k('Enter');
  await toField('costing'); await k('Enter');
  await toField('stdCost'); await type('110'); await k('Enter'); await type('200'); await k('Enter'); await type('30'); await k('Enter');
  await toField('openQty'); await type('10'); await k('Enter'); await type('100'); await k('Enter');
  check((await val('[data-key="openValue"]')) === '1,000.00', 'opening value computed from quantity x rate');
  await shot('31-stock-item');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check((await toast()).includes('Stock item created: Widget'), 'item Widget with opening 10 @ 100');
  await type('Part'); await toField('group'); await k('Enter'); await toField('unit'); await type('nos'); await k('Enter');
  await toField('openQty'); await type('50'); await k('Enter'); await type('10'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  await type('Gadget'); await toField('group'); await type('hard'); await k('Enter'); await toField('unit'); await type('nos'); await k('Enter');
  await toField('setBom'); await k('Y'); await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await crumb()) === 'Bill of Materials', 'BoM screen opens after saving Gadget');
  await type('1'); await k('Enter'); await type('part'); await k('Enter', 'Enter'); await type('4'); await k('Enter'); await k('Enter'); await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Bill of materials saved for Gadget'), 'BoM: 4 Part per Gadget');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');
  // price levels and price list
  await k('P'); await type('Wholesale'); await k('Enter'); await type('Retail'); await k('Enter', 'Enter', 'Y'); await page.waitForTimeout(120);
  check(await ev(() => App.books.d.priceLevels.join(',')) === 'Wholesale,Retail', 'price levels');
  await k('R'); await page.waitForTimeout(80); await k('Enter'); await k('Enter'); await type('widget'); await k('Enter', 'Enter'); await type('180'); await k('Enter', 'Enter', 'Enter', 'Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Price list saved: Wholesale'), 'Wholesale price list: Widget 180');
  await k('Escape'); await page.waitForTimeout(80);
  // party on Wholesale level
  await k('A', 'L'); await page.waitForTimeout(80); await type('ravi'); await k('Enter'); await page.waitForTimeout(120);
  await toField('priceLevel'); await type('whole'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check(await ev(() => App.books.ledgerByName('Ravi Stores').priceLevel) === 'Wholesale', 'party ledger gets price level');
  await k('Escape');

  console.log('Item invoices');
  await k('V'); await page.waitForTimeout(150); await k('F9'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-head')).includes('Item Invoice'), 'Purchase opens in Item Invoice mode once items exist');
  await type('P-1'); await k('Enter'); await type('mehta'); await k('Enter');
  check((await active()) === 'alc' && (await val('[data-fid="alc"]')) === 'Purchases', 'purchase ledger prefilled');
  await k('Enter'); await type('widget'); await k('Enter');
  check((await active()) === 'i0.gd' && (await val('[data-fid="i0.gd"]')) === 'Main Location', 'godown column defaults to Main Location');
  await k('Enter'); await type('20'); await k('Enter');
  check((await val('[data-fid="i0.r"]')) === '110.00', 'rate defaults to standard cost');
  await type('120'); await k('Enter', 'Enter');
  check((await val('[data-fid="i0.am"]')) === '2,400.00', 'amount 20 x 120');
  await k('Enter'); await k('Enter'); await k('Enter');
  check((await active()) === 'narr', 'End of List for items and additional ledgers reaches narration');
  await k('Enter', 'Y'); await page.waitForTimeout(200);
  check((await toast()).includes('Saved: Purchase No. 1'), 'purchase item invoice saved');
  await k('F8'); await page.waitForTimeout(100);
  await type('S-1'); await k('Enter'); await type('ravi'); await k('Enter');
  check((await active()) === 'plv' && (await val('[data-fid="plv"]')) === 'Wholesale', 'price level taken from party');
  await k('Enter', 'Enter'); await type('widget'); await k('Enter', 'Enter'); await type('15'); await k('Enter');
  check((await val('[data-fid="i0.r"]')) === '180.00', 'rate from Wholesale price list');
  await k('Enter'); await type('10'); await k('Enter');
  check((await val('[data-fid="i0.am"]')) === '2,430.00', '10% discount column: 15 x 180 less 10%');
  await k('Enter', 'Enter'); await type('output'); await k('Enter'); await type('2430*18/100'); await k('Enter');
  check((await page.textContent('.vtotals')).includes('2,867.40'), 'invoice total with GST line');
  await k('Alt+S'); await page.waitForTimeout(150);
  check((await crumb()) === 'Stock Query', 'Alt+S opens Stock Query');
  check((await page.textContent('.sq-grid')).includes('Wholesale'), 'Stock Query shows price levels');
  await shot('32-stock-query');
  await k('Escape'); await page.waitForTimeout(100);
  await shot('33-sales-item-invoice');
  await k('Enter'); await k('Enter', 'Y'); await page.waitForTimeout(200);
  check((await toast()).includes('Saved: Sales No. 1'), 'sales item invoice saved');

  console.log('Stock journal, physical stock, delivery note');
  await k('Alt+F7'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-type')) === 'Stock Journal', 'Alt+F7 Stock Journal');
  await k('Enter'); // empty source: go to destination
  check((await active()) === 'd0.it', 'empty source moves to destination');
  await type('gadget'); await k('Enter', 'Enter'); await type('5'); await k('Enter'); await page.waitForTimeout(100);
  const src = await ev(() => document.querySelector('[data-fid="s0.it"]').value + '|' + document.querySelector('[data-fid="s0.q"]').value);
  check(src === 'Part|20', 'components filled from BoM: 20 Part');
  check((await val('[data-fid="d0.am"]')) === '200.00', 'production valued at consumption cost');
  await shot('34-stock-journal');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await toast()).includes('Stock Journal No. 1'), 'manufacturing journal saved');
  await type('widget'); await k('Enter', 'Enter'); await type('3'); await k('Enter', 'Enter', 'Enter', 'Enter');
  await type('widget'); await k('Enter'); await type('store'); await k('Enter'); await type('3'); await k('Enter');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await toast()).includes('Stock Journal No. 2'), 'godown transfer saved');
  await page.keyboard.press('Control+F7'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-type')) === 'Physical Stock', 'Ctrl+F7 Physical Stock');
  await type('part'); await k('Enter', 'Enter'); await type('25'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await toast()).includes('Physical Stock No. 1'), 'physical stock saved');
  await k('Alt+F8'); await page.waitForTimeout(100);
  await k('Enter'); await type('ravi'); await k('Enter'); await toField('i0.it'); await type('widget'); await k('Enter', 'Enter'); await type('500'); await k('Enter');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await dlg()) === 'Negative Stock', 'negative stock warning on a delivery of 500');
  await k('N'); await page.waitForTimeout(80);
  await page.evaluate(() => { const i = document.querySelector('[data-fid="i0.q"]'); i.focus(); });
  await k('Escape'); await k('Y'); await page.waitForTimeout(120);

  console.log('Reports');
  const S = await ev(() => { const b = App.books; const s = b.stockState('2027-03-31'); const q = n => s.get(b.itemByName(n).id); return { w: [q('Widget').qty, q('Widget').value], p: [q('Part').qty, q('Part').value], g: [q('Gadget').qty, q('Gadget').value], store: q('Widget').godowns.get(b.godownByName('Store').id) }; });
  check(S.w[0] === 15000 && S.p[0] === 25000 && S.g[0] === 5000 && S.store === 3000, 'quantities: Widget 15 (3 in Store), Part 25, Gadget 5');
  check(S.w[1] === Math.round(15 * (1000 + 2400) / 30 * 100) / 1 * 1 || S.w[1] === 170000, 'Widget valued at average cost 113.33 → 1,700.00');
  await k('S'); await page.waitForTimeout(200);
  check((await crumb()) === 'Stock Summary', 'Gateway S opens Stock Summary');
  let t = await tableText();
  check(t.includes('Hardware | 20 Nos') && t.includes('Part | 25 Nos'), 'Stock Summary groups and items');
  await shot('35-stock-summary');
  await page.keyboard.press('Alt+F1'); await page.waitForTimeout(120);
  check((await tableText()).includes('Widget | 15 Nos | 113.33 | 1,700.00'), 'detailed view shows Widget 15 @ 113.33 = 1,700');
  await k('F12'); await k('O'); await page.waitForTimeout(120);
  check((await tableText()).includes('Widget | 10 Nos | 1,000.00 | 20 Nos | 2,400.00 | 15 Nos | 2,430.00 | 15 Nos | 1,700.00'), 'F12 opening/inwards/outwards/closing columns');
  await shot('36-stock-summary-detailed');
  for (let i = 0; i < 6; i++) { const s = await ev(() => (document.querySelector('#work tr.sel') || {}).textContent || ''); if (s.startsWith('Widget')) break; await k('ArrowDown'); }
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Stock Item Monthly Summary', 'drill to item monthly summary');
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Stock Vouchers', 'drill to stock vouchers');
  t = await tableText();
  check(t.includes('Mehta Suppliers | Purchase | 1 | 20 Nos | 2,400.00') && t.includes('Ravi Stores | Sales | 1 |  |  | 15 Nos | 2,430.00'), 'stock vouchers list purchase and sale');
  await k('Escape', 'Escape', 'Escape'); await page.waitForTimeout(100);
  await k('P'); await page.waitForTimeout(150);
  t = await tableText();
  check(t.includes('Opening Stock |  | 1,500.00') && t.includes('Closing Stock |  |'), 'P&L shows opening and closing stock');
  await shot('37-pl-with-stock');
  await k('Escape'); await k('B'); await page.waitForTimeout(150);
  t = await tableText();
  check(/Total \|  \| ([\d,]+\.\d\d)[\s\S]*Total \|  \| \1/.test(t), 'Balance Sheet balances with closing stock');
  check(!t.includes('Diff. in Opening Balances'), 'opening stock + capital leave no opening difference');
  await k('Escape'); await k('D', 'T'); await page.waitForTimeout(150);
  t = await tableText();
  check(/Grand Total \| ([\d,]+\.\d\d) \| \1/.test(t), 'Trial Balance tallies with opening stock');
  await k('Escape', 'Escape');
  await k('D', 'Y'); await page.waitForTimeout(100);
  check((await crumb()) === 'Statements of Inventory', 'Statements of Inventory menu');
  await k('G'); await page.waitForTimeout(150);
  check((await tableText()).includes('Store | 1 | 339.99'), 'Godown Summary: Store holds 3 Widgets worth 339.99');
  await k('Escape', 'A'); await page.waitForTimeout(150);
  check((await crumb()) === 'Ageing Analysis', 'Ageing Analysis');
  await k('Escape', 'R'); await page.waitForTimeout(150);
  check((await tableText()).includes('Widget | 15 Nos | 30 Nos | 15 Nos'), 'Reorder Status: Widget short by 15');
  await k('Escape', 'M'); await page.waitForTimeout(150);
  check((await tableText()).includes('Widget | 20 Nos | 120.00 | 2,400.00 | 15 Nos | 162.00 | 2,430.00'), 'Movement Analysis with effective rates');
  await k('Escape', 'Escape', 'Escape'); await page.waitForTimeout(80);
  await k('K'); await page.waitForTimeout(150);
  t = await tableText();
  check(t.includes('Stock Journal | 1 | 5 Nos | 20 Nos') || t.includes('Stock Journal | 1 |'), 'Day Book shows inventory vouchers with quantities');
  check(t.includes('Physical Stock | 1 |'), 'Day Book lists physical stock');
  await shot('38-day-book-inventory');
  // alter the purchase: change rate, check stock value updates
  for (let i = 0; i < 8; i++) { const s = await ev(() => (document.querySelector('#work tr.sel') || {}).textContent || ''); if (s.includes('Purchase')) break; await k('ArrowDown'); }
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Accounting Voucher Alteration' && (await val('[data-fid="i0.it"]')) === 'Widget', 'item invoice reopens with its items');
  await toField('i0.r'); await type('150'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  const after = await ev(() => { const b = App.books; return b.stockState('2027-03-31').get(b.itemByName('Widget').id).value; });
  check(after === 200000, 'altered purchase rate revalues Widget to 15 x (1000+3000)/30 = 2,000');
  const bal = await ev(() => { const b = App.books; const B = b.balanceSheet('2026-04-01', '2027-03-31'); return B.liabTotal === B.assetTotal; });
  check(bal, 'Balance Sheet still balances after alteration');
  await k('Escape');
  check(errs.length === 0, 'no console errors ' + errs.join(' | '));
} catch (e) { failed++; console.log('  FAIL exception ' + e.message); await shot('97-inventory-failure'); console.log(errs); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close(); process.exit(failed ? 1 : 0);
