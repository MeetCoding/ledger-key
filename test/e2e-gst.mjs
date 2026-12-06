// Keyboard-only end-to-end test of v0.6: F11 GST and order switches, GST details, tax ledgers, GST classification, party GST fields,
// Sales Order -> Sales invoice against the order with automatic CGST/SGST, inter-state IGST, Tax Analysis (Ctrl+O), purchase ITC,
// tax mismatch -> uncertain transaction, GSTR-1 (sections, drill, JSON), GSTR-3B, orders outstanding, invoice printing.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };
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
async function okNegStock() { for (let i = 0; i < 3; i++) { await page.waitForTimeout(120); if ((await dlg()) === 'Negative Stock') await k('Y'); else break; } await page.waitForTimeout(120); }
async function goTo(name) { await k('Alt+G'); await page.waitForTimeout(80); await type(name); await k('Enter'); await page.waitForTimeout(200); }
const lastV = () => ev(() => { const v = App.books.d.vouchers[App.books.d.vouchers.length - 1]; return { type: App.books.vtype(v.typeId).name, gst: v.gst, entries: v.entries.map(e => [App.books.ledger(e.ledgerId).name, e.amount]), orderIds: v.orderIds, items: v.items }; });

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
  console.log('Company, F11 and GST details');
  await k('C'); await type('Shree Traders'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await page.keyboard.press('Control+A'); await page.waitForTimeout(400);
  await k('F2'); await type('5-10-2026'); await k('Enter');
  await k('F11'); await page.waitForTimeout(120);
  await toField('gst'); await k('Y'); await toField('orderProcessing'); await k('Y');
  await shot('40-features-gst');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(250);
  check((await crumb()) === 'GST Details', 'turning on GST opens GST Details');
  await toField('gstin'); await type('24AAACL1234A1ZX'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check((await toast()).includes('check digit'), 'wrong GSTIN check digit is rejected');
  check((await active()) === 'gstin', 'cursor stays on GSTIN'); await type('24AAACL1234A1ZF');
  await toField('lut'); await k('Y'); await k('Enter'); await type('AD240526001');
  await shot('41-gst-details');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await toast()).includes('GST details saved'), 'GST details saved');
  check(await ev(() => { const t = App.books.gstTaxLedgers(); return !!(t.IGST && t.CGST && t.SGST && t.Cess); }), 'IGST, CGST, SGST and Cess ledgers created under Duties & Taxes');
  check(await ev(() => App.books.d.features.orderProcessing && App.books.companyGst().lut), 'order processing on, LUT recorded');

  console.log('Masters with GST');
  await k('C', 'L');
  async function party(name, group, state, reg, gstin) {
    await type(name); await k('Enter'); await toField('group'); await type(group); await k('Enter');
    await toField('state'); await type(state); await k('Enter');
    await toField('regType'); await type(reg); await k('Enter');
    if (gstin) { await toField('gstin'); await type(gstin); }
    await page.keyboard.press('Control+A'); await page.waitForTimeout(160); await toField('name');
  }
  await type('Sales'); await k('Enter'); await toField('group'); await type('sales acc'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150); await toField('name');
  await type('Purchases'); await k('Enter'); await toField('group'); await type('purchase acc'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150); await toField('name');
  await party('Local Traders', 'sundry deb', 'gujar', 'Regular', '24AABCS9876B1Z' + await ev(() => LK.gstinCheckChar('24AABCS9876B1Z')));
  await party('Mumbai Mart', 'sundry deb', 'mahara', 'Regular', '27AABCS9876B1Z3');
  await party('Karnataka Supplies', 'sundry cred', 'karnat', 'Regular', '29AAFCM4321C1ZT');
  check(await ev(() => App.books.ledgerByName('Mumbai Mart').gstin === '27AABCS9876B1Z3' && App.books.ledgerByName('Mumbai Mart').state === 'Maharashtra'), 'party ledgers with state and GSTIN');
  // consulting income with ledger-level GST
  await type('Consulting Fees'); await k('Enter'); await toField('group'); await type('direct inc'); await k('Enter');
  await toField('gstTaxability'); await type('taxable'); await k('Enter'); await toField('gstRate'); await type('18'); await k('Enter');
  await toField('gstHsn'); await type('998311'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check(await ev(() => { const g = App.books.ledgerByName('Consulting Fees').gst; return g.taxability === 'Taxable' && g.rate === 1800 && g.hsn === '998311' && g.type === 'Goods'; }), 'income ledger with GST rate and SAC');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');
  await k('N'); await k('Enter'); await type('Nos'); await k('Enter'); await type('Numbers'); await k('Enter'); await type('NOS'); await k('Enter', 'Enter', 'Y'); await page.waitForTimeout(150);
  check(await ev(() => App.books.unitBySymbol('Nos').uqc) === 'NOS', 'unit with UQC from the list');
  await k('C'); await page.waitForTimeout(100);
  check((await crumb()) === 'GST Classification Creation', 'GST Classification creation (C > C)');
  await type('Electronics 18%'); await k('Enter'); await type('8517'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check((await toast()).includes('GST classification created'), 'classification 8517 at 18%');
  await k('I'); await page.waitForTimeout(100);
  await type('Phone'); await toField('unit'); await type('nos'); await k('Enter');
  await toField('gstClass'); await type('electr'); await k('Enter');
  await shot('42-item-gst');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  await type('Rice'); await toField('unit'); await type('nos'); await k('Enter'); await toField('hsn'); await type('1006');
  await toField('gstTaxability'); await type('exempt'); await k('Enter'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check(await ev(() => { const b = App.books; return b.itemByName('Phone').gst.classId === b.gstClassByName('Electronics 18%').id && b.itemGstAt(b.itemByName('Rice').id, '2026-10-05').taxability === 'Exempt'; }), 'items take GST from classification / own taxability');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');
  await k('Escape'); await page.waitForTimeout(80);

  console.log('Sales Order and invoice against it');
  await k('V'); await page.waitForTimeout(150); await k('Control+F8'); await page.waitForTimeout(120);
  check((await page.textContent('.vch-type')) === 'Sales Order', 'Ctrl+F8 opens Sales Order');
  await type('SO-1'); await k('Enter'); await type('local'); await k('Enter');
  check((await active()) === 'due', 'order asks for the due date');
  await type('15-10'); await k('Enter'); await type('phone'); await k('Enter'); await type('10'); await k('Enter'); await type('1000'); await k('Enter', 'Enter');
  await k('Enter'); // end of items
  check((await active()) === 'narr', 'order goes from items to narration');
  await k('Enter', 'Y'); await page.waitForTimeout(200);
  check((await toast()).includes('Sales Order No. 1'), 'sales order saved');
  check(await ev(() => App.books.stockSummary('2026-04-01', '2026-10-31').get(App.books.itemByName('Phone').id).qty) === 0, 'order does not move stock');
  await k('F8'); await page.waitForTimeout(120);
  await k('Enter'); await type('local'); await k('Enter');
  check((await active()) === 'ord', 'Order No(s) field after the party');
  check((await page.textContent('.listpanel')).includes('SO-1'), 'pending order SO-1 listed');
  await k('ArrowDown', 'Enter'); await page.waitForTimeout(120);
  check((await val('[data-fid="i0.it"]')) === 'Phone' && (await val('[data-fid="i0.q"]')) === '10', 'pending items filled from the order');
  await k('Enter'); // end of order list
  check((await active()) === 'pos', 'place of supply field');
  check((await page.textContent('.vch-fields')).includes('Intra-state'), 'hint: intra-state supply');
  await k('Enter'); await k('Enter'); // pos auto, sales ledger prefilled
  await toField('i0.q'); await type('6'); await k('Enter', 'Enter', 'Enter');
  await k('Enter'); // End of List: taxes are added
  const lines = await ev(() => [...document.querySelectorAll('[data-fid$=".l"]')].map(e => e.value).filter(Boolean).join(','));
  check(lines === 'CGST,SGST', 'CGST and SGST lines added automatically');
  check((await val('[data-fid="l0.a"]')) === '540.00' && (await val('[data-fid="l1.a"]')) === '540.00', 'CGST/SGST 9% of 6,000');
  check((await page.textContent('.vtotals')).includes('7,080.00'), 'invoice total 7,080');
  await shot('43-sales-gst');
  await k('Enter'); await k('Enter', 'Y'); await okNegStock();
  let v = await lastV();
  check(v.type === 'Sales' && v.gst && v.gst.status === 'ok' && v.orderIds.length === 1, 'invoice saved, linked to the order, GST certain');
  check(await ev(() => { const r = App.books.ordersOutstanding('sale', '2026-10-31'); return r.length === 1 && r[0].pending === 4000; }), '4 Nos still pending on SO-1');

  console.log('Inter-state sale, Tax Analysis, purchase');
  await k('Enter'); await type('mumbai'); await k('Enter');
  check((await page.textContent('.listpanel')).includes('End of List') && !(await page.textContent('.listpanel')).includes('SO-1'), 'other party sees no pending orders');
  await k('Enter', 'Enter', 'Enter'); await type('phone'); await k('Enter'); await type('2'); await k('Enter'); await type('1000'); await k('Enter', 'Enter', 'Enter');
  check((await val('[data-fid="l0.l"]')) === 'IGST' && (await val('[data-fid="l0.a"]')) === '360.00', 'IGST 18% for Maharashtra party');
  await k('Control+O'); await page.waitForTimeout(150);
  check((await dlg() || '').startsWith('Tax Analysis') && (await page.textContent('#overlays')).includes('Inter-state') && (await page.textContent('#overlays')).includes('27-Maharashtra'), 'Ctrl+O Tax Analysis: inter-state, POS 27');
  await shot('44-tax-analysis');
  await k('Escape'); await k('Enter'); await k('Enter', 'Y'); await okNegStock();
  v = await lastV(); check(v.gst && v.gst.inter && v.gst.charged.i === 36000, 'inter-state invoice saved with IGST 360');
  await k('F9'); await page.waitForTimeout(120);
  await type('KS-77'); await k('Enter'); await type('karnat'); await k('Enter', 'Enter', 'Enter', 'Enter');
  await type('phone'); await k('Enter'); await type('20'); await k('Enter'); await type('600'); await k('Enter', 'Enter', 'Enter');
  check((await val('[data-fid="l0.l"]')) === 'IGST' && (await val('[data-fid="l0.a"]')) === '2,160.00', 'purchase from Karnataka: IGST input 2,160');
  await k('Enter'); await k('Enter', 'Y'); await page.waitForTimeout(220);
  // accounting invoice with ledger-level GST: consulting fees
  await k('F8'); await page.waitForTimeout(100); await k('Control+H'); await page.waitForTimeout(100); await k('A'); await page.waitForTimeout(120);
  await k('Enter'); await type('mumbai'); await k('Enter', 'Enter'); await type('consult'); await k('Enter'); await type('10000'); await k('Enter');
  await type('igst'); await k('Enter');
  check((await val('[data-fid="l1.a"]')) === '1,800.00', 'accounting invoice: IGST filled when the tax ledger is picked');
  await k('Enter', 'Enter'); await k('Enter', 'Y'); await page.waitForTimeout(220);
  v = await lastV(); check(v.gst && v.gst.status === 'ok' && v.gst.rows[0].hsn === '998311', 'accounting invoice certain, SAC from the ledger');
  // mismatch: change CGST by hand
  await k('Control+H'); await page.waitForTimeout(100); await k('I'); await page.waitForTimeout(120);
  await k('Enter'); await type('local'); await k('Enter', 'Enter', 'Enter', 'Enter'); await type('phone'); await k('Enter'); await type('1'); await k('Enter'); await type('1000'); await k('Enter', 'Enter', 'Enter');
  for (let i = 0; i < 6 && (await active()) !== 'l0.a'; i++) await k('Shift+Tab');
  check((await active()) === 'l0.a' && (await val('[data-fid="l0.l"]')) === 'CGST', 'Shift+Tab back to the CGST amount');
  await type('100'); await k('Enter');
  await toField('narr'); await k('Enter', 'Y'); await page.waitForTimeout(200);
  console.log('    (dialog: ' + (await dlg()) + ')');
  check((await dlg()) === 'GST' && (await page.textContent('#overlays')).includes('CGST charged'), 'saving with wrong CGST warns about GST');
  await k('Y'); await page.waitForTimeout(220);
  v = await lastV(); check(v.gst && v.gst.status === 'uncertain', 'voucher saved as uncertain');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');
  await page.waitForTimeout(100);

  console.log('GSTR-1, GSTR-3B, JSON');
  await goTo('GSTR-1');
  check((await crumb()) === 'GSTR-1', 'Go To GSTR-1');
  let t = await tableText();
  check(/Incomplete\/Mismatch.*\| 1 \|/.test(t), 'one uncertain transaction');
  check(/B2B Invoices.*\| 3 \| 18,000\.00 \| 2,160\.00 \| 540\.00 \| 540\.00/.test(t), 'B2B: 3 invoices, taxable 18,000, IGST 2,160, CGST/SGST 540');
  await shot('45-gstr1');
  await k('ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter'); // uncertain row drill
  await page.waitForTimeout(150);
  check((await page.textContent('.rep-title')).startsWith('Uncertain Transactions') && (await tableText()).includes('CGST charged'), 'drill to uncertain transactions shows the problem');
  await k('Escape'); await page.waitForTimeout(100);
  await k('ArrowDown'); await k('Enter'); await page.waitForTimeout(150);
  check((await page.textContent('.rep-title')).includes('B2B Invoices') && (await tableText()).includes('Mumbai Mart'), 'drill into B2B section lists invoices');
  await k('Escape'); await page.waitForTimeout(100);
  await k('F5'); await page.waitForTimeout(120);
  check((await tableText()).includes('Sales Taxable - Inter-state'), 'F5 Nature View');
  await k('F5'); await page.waitForTimeout(80);
  await k('Control+E'); await page.waitForTimeout(200);
  if (await dlg()) await k('Y'); await page.waitForTimeout(200);
  const saved = await ev(() => window.__lastSaved);
  const j = saved && JSON.parse(saved.content);
  check(saved && saved.defaultName === 'GSTR1_24AAACL1234A1ZF_102026.json', 'Ctrl+E exports GSTR1_<GSTIN>_<period>.json');
  check(j && j.b2b.length === 2 && j.b2b.find(x => x.ctin === '27AABCS9876B1Z3').inv.length === 2 && j.hsn.hsn_b2b.some(x => x.hsn_sc === '8517' && x.qty === 8), 'JSON: B2B by GSTIN and HSN summary');
  await goTo('GSTR-3B'); await page.waitForTimeout(150);
  t = await tableText();
  check(/\(a\) Outward taxable supplies.*\| 18,000\.00 \| 2,160\.00 \| 540\.00 \| 540\.00/.test(t), '3B 3.1(a)');
  check(/\(5\) All other ITC.*\| 2,160\.00/.test(t), '3B 4(A)(5) ITC IGST 2,160');
  check(/Tax paid in cash \(other than reverse charge\).*\| 540\.00 \| 540\.00/.test(t), '6.1: IGST settled by credit, CGST/SGST in cash');
  await shot('46-gstr3b');
  await goTo('Sales Orders Outstanding'); await page.waitForTimeout(120);
  t = await tableText();
  check(t.includes('SO-1') && t.includes('Local Traders') && t.includes('Partly fulfilled'), 'Sales Orders Outstanding: SO-1 partly fulfilled');
  await k('Alt+F1'); await page.waitForTimeout(100);
  check((await tableText()).includes('4 Nos'), 'item-wise view shows 4 Nos pending');

  console.log('Invoice printing');
  await goTo('Day Book'); await page.waitForTimeout(150);
  await page.evaluate(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row.voucherId && App.books.voucher(tr._row.voucherId).orderIds.length); s.sel = { side: 0, i }; s.paintSel(); });
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Accounting Voucher Alteration', 'voucher opened for alteration');
  await k('Alt+P'); await page.waitForTimeout(200);
  check((await crumb()) === 'Voucher Printing', 'Alt+P opens voucher printing');
  check((await page.textContent('.inv-title')) === 'Tax Invoice' && (await page.textContent('.inv-sheet')).includes('Indian Rupees Seven Thousand Eighty Only'), 'tax invoice with amount in words');
  check((await page.textContent('.inv-sheet')).includes('SO-1') && (await page.textContent('.inv-tax')).includes('8517'), 'order number and HSN tax summary printed');
  await shot('47-invoice');
  await k('Escape'); await page.waitForTimeout(100);
  check((await crumb()) === 'Accounting Voucher Alteration', 'Esc returns to the voucher');
  await k('Escape'); await page.waitForTimeout(80); if (await dlg()) await k('Y');

  console.log('Persistence');
  await page.reload(); await page.waitForTimeout(500);
  check(await ev(() => App.books && App.books.gstOn() && App.books.d.vouchers.length === 6), 'GST settings and 6 vouchers reload');
  check(errs.length === 0, 'no console errors ' + errs.join(' | '));
} catch (e) {
  failed++; console.log('  FAIL exception: ' + e.message); await shot('99-gst-fail'); console.log(errs.join('\n'));
}
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
