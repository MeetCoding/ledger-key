// Keyboard-only end-to-end test of the renderer in Chrome (browser storage mode).
// Usage: node test/e2e.mjs [baseUrl]
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';

const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errs = [];
page.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errs.push(m.text()); });
page.on('pageerror', e => errs.push('pageerror: ' + e.message));

let passed = 0, failed = 0;
function check(cond, msg) { if (cond) { passed++; console.log('  ok  ' + msg); } else { failed++; console.log('  FAIL ' + msg); } }
const k = (...keys) => (async () => { for (const x of keys) { await page.keyboard.press(x); await page.waitForTimeout(40); } })();
const type = async s => { await page.keyboard.type(s, { delay: 8 }); await page.waitForTimeout(40); };
const crumb = () => page.textContent('#crumb-title');
const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id || a.tagName) : null; });
const toast = () => page.textContent('#toast');
const shot = n => page.screenshot({ path: `${SHOTS}/${n}.png` });
async function toField(key, max = 25) {
  for (let i = 0; i < max; i++) { if ((await active()) === key) return true; await k('Enter'); await page.waitForTimeout(30); }
  throw new Error('could not reach field ' + key + ' (at ' + (await active()) + ')');
}
async function dialogTitle() { return page.evaluate(() => { const d = document.querySelector('#overlays .d-title'); return d ? d.textContent : null; }); }
async function yes() { check(!!(await dialogTitle()), 'dialog shown: ' + (await dialogTitle())); await k('Y'); await page.waitForTimeout(120); }
async function tableText() { return page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n')); }

try {
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await page.waitForTimeout(400);
  console.log('Company creation');
  check((await crumb()) === 'Company', 'start screen');
  await k('C'); await page.waitForTimeout(150);
  check((await crumb()) === 'Company Creation', 'company creation form opens with C');
  await type('Shah Traders'); await k('Enter');
  check((await page.inputValue('[data-key="mailingName"]')) === 'Shah Traders', 'mailing name copies company name');
  await toField('address'); await type('12 MG Road, Ahmedabad');
  await toField('state'); await type('guj');
  check(await page.isVisible('.listpanel:not(.hidden)'), 'state list panel shown');
  await k('Enter');
  check((await page.inputValue('[data-key="state"]')) === 'Gujarat', 'state picked from list by typing "guj"');
  await toField('fyStart'); await type('1-4-2026');
  await toField('currencyName'); await k('Enter');
  check((await dialogTitle()) === 'Accept?', 'Accept? prompt at the last field');
  await shot('01-company-form');
  await yes(); await page.waitForTimeout(300);
  check((await crumb()) === 'Gateway of LedgerKey', 'Gateway after creating company');
  check((await page.textContent('#crumb-company')) === 'Shah Traders', 'company name in header');

  console.log('Current date (F2)');
  await k('F2'); await page.waitForTimeout(100);
  await page.keyboard.press('Control+A'); await type('1-4'); await k('Enter'); await page.waitForTimeout(150);
  check((await page.textContent('#tb-date')).includes('1-Apr-2026'), 'current date set to 1-Apr-2026 with short form "1-4"');
  await shot('02-gateway');

  console.log('Ledger creation');
  await k('C'); await page.waitForTimeout(100);
  check((await crumb()) === 'Master Creation', 'Create menu');
  await k('L'); await page.waitForTimeout(120);
  check((await crumb()) === 'Ledger Creation', 'Ledger creation');
  async function ledger(name, group, opening, side) {
    await type(name); await k('Enter');
    await toField('group'); await type(group); await k('Enter');
    if (opening) {
      await toField('openingAmt'); await type(opening); await k('Enter');
      if (side) { await k(side[0]); }
    }
    if (await dialogTitle()) await k('Y'); else await page.keyboard.press('Control+A');
    await page.waitForTimeout(150);
    const t = await toast();
    check(t.includes('Ledger created: ' + name), 'created ledger ' + name + ' (' + t + ')');
    await toField('name');
  }
  await ledger('HDFC Bank', 'bank acc', '50,000', 'Dr');
  await ledger('Capital', 'capital acc', '50000', 'Cr');
  await ledger('Sales', 'sales acc');
  await ledger('Purchases', 'purchase acc');
  await ledger('Rent', 'indirect exp');
  await ledger('Output GST', 'duties');
  await type('Ravi Stores'); await k('Enter'); await toField('group'); await type('sundry deb'); await k('Enter');
  await toField('gstin'); await type('24ABCDE1234F1Z6');
  await shot('03-ledger-form');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check((await toast()).includes('Ravi Stores'), 'party ledger with GSTIN created');
  // duplicate name is rejected
  await type('sales'); await k('Enter'); await toField('group'); await type('sales acc'); await k('Enter'); await page.waitForTimeout(100);
  if (await dialogTitle()) await k('Y');
  await page.waitForTimeout(150);
  check((await toast()).includes('Duplicate'), 'duplicate ledger name rejected');
  await k('Escape'); await page.waitForTimeout(100); if (await dialogTitle()) await k('Y');
  await page.waitForTimeout(100);
  check((await crumb()) === 'Master Creation', 'Esc returns to Create menu');
  await k('Escape'); await page.waitForTimeout(100);

  console.log('Vouchers');
  await k('V'); await page.waitForTimeout(200);
  check((await crumb()) === 'Accounting Voucher Creation', 'V opens voucher creation');
  check((await page.textContent('.vch-type')) === 'Sales', 'defaults to Sales');
  await type('INV-1'); await k('Enter');
  check((await active()) === 'hdr', 'party field');
  await type('ravi'); await k('Enter');
  check((await page.inputValue('[data-fid="hdr"]')) === 'Ravi Stores', 'party picked');
  await type('sales'); await k('Enter'); await type('10000'); await k('Enter');
  await type('output'); await k('Enter'); await type('10000*18%'.replace('%', '/100')); await k('Enter');
  check((await page.textContent('.vtotals')).includes('11,800.00'), 'total 11,800 incl. GST computed from expression 10000*18/100');
  await shot('04-sales-voucher');
  await k('Enter'); // End of List
  check((await active()) === 'narr', 'End of List moves to narration');
  await type('Bill 1'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Sales No. 1'), 'sales saved as No. 1');
  check((await page.textContent('.vch-no')).includes('2'), 'next number 2 shown');

  // Purchase with party created on the fly (Alt+C)
  await k('F9'); await page.waitForTimeout(120);
  check((await page.textContent('.vch-type')) === 'Purchase', 'F9 switches to Purchase');
  await type('MP-55'); await k('Enter');
  await type('Mehta Suppliers'); await k('Alt+C'); await page.waitForTimeout(150);
  check((await crumb()) === 'Ledger Creation', 'Alt+C opens ledger creation from voucher');
  check((await page.inputValue('[data-key="name"]')) === 'Mehta Suppliers' && (await page.inputValue('[data-key="group"]')) === 'Sundry Creditors', 'name and group prefilled');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(250);
  check((await crumb()) === 'Accounting Voucher Creation' && (await page.inputValue('[data-fid="hdr"]')) === 'Mehta Suppliers', 'back in voucher with new party selected');
  await type('purch'); await k('Enter'); await type('6000'); await k('Enter'); await k('Enter'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Purchase No. 1'), 'purchase saved');

  await k('F6'); await page.waitForTimeout(100);
  await type('hdfc'); await k('Enter'); await type('ravi'); await k('Enter');
  check((await page.textContent('.vtable')).includes('Cur Bal: 11,800.00 Dr'), 'current balance shown under ledger');
  await type('10000'); await k('Enter'); await k('Enter'); await type('Cheque received'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Receipt No. 1'), 'receipt saved');

  await k('F4'); await page.waitForTimeout(100);
  await type('hdfc'); await k('Enter'); await type('cash'); await k('Enter'); await type('5000'); await k('Enter'); await k('Enter'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Contra No. 1'), 'contra saved');

  await k('F5'); await page.waitForTimeout(100);
  await type('cash'); await k('Enter'); await type('rent'); await k('Enter'); await type('2000'); await k('Enter'); await k('Enter'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Payment No. 1'), 'payment saved');

  await k('F7'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-head')).includes('Double entry'), 'journal uses Dr/Cr entry');
  await k('Enter'); await type('rent'); await k('Enter'); await type('500'); await k('Enter');
  check((await active()) === 'l1.s' && (await page.inputValue('[data-fid="l1.s"]')) === 'Cr', 'next line defaults to Cr');
  await k('Enter'); await type('cash'); await k('Enter');
  check((await page.inputValue('[data-fid="l1.a"]')) === '500.00', 'balancing amount prefilled');
  await shot('05-journal');
  await k('Enter'); await k('Enter'); await type('Rent adjustment'); await k('Enter'); await yes();
  check((await toast()).includes('Saved: Journal No. 1'), 'journal saved');

  // Negative cash warning
  await k('F5'); await page.waitForTimeout(100);
  await type('cash'); await k('Enter'); await type('rent'); await k('Enter'); await type('10000'); await k('Enter'); await k('Enter'); await k('Enter'); await k('Y'); await page.waitForTimeout(150);
  check((await dialogTitle()) === 'Negative Cash', 'negative cash warning shown');
  await k('N'); await page.waitForTimeout(100);
  // Ctrl+H to double entry and back
  await page.keyboard.press('Control+H'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-head')).includes('Double entry'), 'Ctrl+H switches to double entry');
  await page.keyboard.press('Control+H'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-head')).includes('Single entry'), 'Ctrl+H switches back to single entry');
  await k('Escape'); await page.waitForTimeout(100); await k('Y'); await page.waitForTimeout(150);
  check((await crumb()) === 'Gateway of LedgerKey', 'Esc discards and returns to Gateway');

  console.log('Reports');
  await k('B'); await page.waitForTimeout(200);
  let t = await tableText();
  check(t.includes('Capital Account |  | 50,000.00'), 'BS: Capital 50,000');
  check(t.includes('Current Liabilities |  | 7,800.00'), 'BS: Current Liabilities 7,800');
  check(t.includes('Profit & Loss A/c |  | 1,500.00'), 'BS: P&L 1,500');
  check(t.includes('Current Assets |  | 59,300.00'), 'BS: Current Assets 59,300');
  check((t.match(/Total \|  \| 59,300.00/g) || []).length === 2, 'BS: both sides total 59,300');
  await shot('06-balance-sheet');
  await page.keyboard.press('Alt+F1'); await page.waitForTimeout(150);
  t = await tableText();
  check(t.includes('Bank Accounts | 55,000.00') && t.includes('Cash-in-Hand | 2,500.00'), 'BS detailed: Bank Accounts 55,000, Cash-in-Hand 2,500');
  await shot('07-balance-sheet-detailed');
  await k('ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp'); await k('Home');
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Group Summary', 'Enter drills into Group Summary');
  await k('Escape'); await page.waitForTimeout(100);
  check((await crumb()) === 'Balance Sheet', 'Esc returns to Balance Sheet');
  await k('Escape'); await page.waitForTimeout(100);

  await k('P'); await page.waitForTimeout(200);
  t = await tableText();
  check(t.includes('Gross Profit c/o |  | 4,000.00') && t.includes('Nett Profit |  | 1,500.00'), 'P&L: gross profit 4,000, nett profit 1,500');
  await shot('08-profit-loss');
  await k('Escape');

  await k('D'); await page.waitForTimeout(100); await k('T'); await page.waitForTimeout(200);
  t = await tableText();
  check(t.includes('Grand Total | 67,800.00 | 67,800.00'), 'Trial Balance tallies at 67,800');
  await shot('09-trial-balance');
  // export CSV
  await page.keyboard.press('Control+E'); await page.waitForTimeout(200);
  const saved = await page.evaluate(() => window.__lastSaved);
  check(saved && saved.defaultName.endsWith('Trial Balance.csv') && saved.content.includes('Grand Total,"67,800.00","67,800.00"'), 'Ctrl+E exports Trial Balance CSV');
  await k('Escape'); await k('Escape'); await page.waitForTimeout(100);

  // Day Book and voucher alteration
  await k('K'); await page.waitForTimeout(200);
  check((await crumb()) === 'Day Book', 'K opens Day Book');
  t = await tableText();
  check((t.match(/1-Apr-26/g) || []).length === 6, 'Day Book lists 6 vouchers for 1-Apr-26');
  check(t.includes('Rent | Payment | 1 | 2,000.00'), 'Day Book shows debited ledger for Payment');
  await shot('10-day-book');
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Accounting Voucher Alteration', 'Enter opens voucher alteration');
  await toField('narr'); await type('Bill 1 (altered)');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await crumb()) === 'Day Book', 'Ctrl+A saves and returns to Day Book');
  await page.keyboard.press('Alt+F1'); await page.waitForTimeout(100);
  check((await tableText()).includes('Bill 1 (altered)'), 'detailed Day Book shows altered narration');
  // cancel the journal (last row)
  await k('End'); await page.keyboard.press('Alt+X'); await page.waitForTimeout(100); await yes();
  check((await tableText()).includes('(cancelled)'), 'Alt+X cancels voucher, row marked cancelled');
  // duplicate payment then delete it
  await k('Home');
  for (let i = 0; i < 6; i++) { const sel = await page.evaluate(() => document.querySelector('#work tr.sel').textContent); if (sel.includes('Payment')) break; await k('ArrowDown'); }
  await page.keyboard.press('Alt+2'); await page.waitForTimeout(150);
  check((await crumb()) === 'Accounting Voucher Creation' && (await page.textContent('.vch-type')) === 'Payment', 'Alt+2 duplicates voucher');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await toast()).includes('Payment No. 2'), 'duplicate saved as Payment No. 2');
  await k('Escape'); await page.waitForTimeout(150);
  await k('End');
  for (let i = 0; i < 8; i++) { const sel = await page.evaluate(() => document.querySelector('#work tr.sel').textContent); if (sel.includes('Payment2')) break; await k('ArrowUp'); }
  await page.keyboard.press('Alt+D'); await page.waitForTimeout(100); await yes();
  check(!(await tableText()).includes('Payment | 2 |'), 'Alt+D deletes the duplicate');
  await k('Escape'); await page.waitForTimeout(100);

  console.log('Go To, ledger report');
  await page.keyboard.press('Alt+G'); await page.waitForTimeout(100);
  await type('ledger'); await k('Enter'); await page.waitForTimeout(100);
  await type('ravi'); await k('Enter'); await page.waitForTimeout(200);
  check((await crumb()) === 'Ledger Vouchers', 'Alt+G > Ledger > Ravi Stores');
  t = await tableText();
  check(t.includes('Closing Balance |  |  | 1,800.00'), 'Ravi Stores closing 1,800 Dr');
  await shot('11-ledger-vouchers');
  await page.keyboard.press('Control+G'); await page.waitForTimeout(100); await type('trial'); await k('Enter'); await page.waitForTimeout(200);
  check((await crumb()) === 'Trial Balance', 'Ctrl+G switches report in place');
  const tbx = await tableText(); check(tbx.includes('Grand Total | 67,800.00 | 67,800.00') && tbx.includes('Indirect Expenses | 2,000.00'), 'TB after cancelling journal: Indirect Expenses 2,000, still tallies');
  await k('Escape'); await page.waitForTimeout(100);
  check((await crumb()) === 'Gateway of LedgerKey', 'switch replaced the report (Esc goes to Gateway)');

  console.log('Ratio analysis, registers, chart of accounts, help, calculator');
  await k('R'); await page.waitForTimeout(150);
  check((await tableText()).includes('Current Ratio'), 'Ratio Analysis');
  await k('Escape');
  await page.keyboard.press('Alt+G'); await type('sales reg'); await k('Enter'); await page.waitForTimeout(150);
  check((await tableText()).includes('April 2026 | 1 | 11,800.00'), 'Sales Register month row');
  await k('Enter'); await page.waitForTimeout(150);
  check((await crumb()) === 'Sales Vouchers', 'register drills into vouchers');
  await k('Escape'); await k('Escape');
  await k('H'); await k('G'); await page.waitForTimeout(150);
  check((await tableText()).includes('Ravi Stores | Ledger'), 'Chart of Accounts lists ledgers');
  await shot('12-chart-of-accounts');
  await k('Escape'); await k('Escape');
  await page.keyboard.press('Control+N'); await page.waitForTimeout(80); await type('1250*4+100'); await k('Enter');
  check((await page.textContent('#calc-history')).includes('= 5,100.00'), 'calculator evaluates');
  await page.keyboard.press('Control+N'); await page.waitForTimeout(80);
  await k('F1'); await k('K'); await page.waitForTimeout(150);
  check((await crumb()) === 'Keyboard Shortcuts', 'F1 > K shows shortcuts');
  await k('Escape');
  await k('F11'); await page.waitForTimeout(150);
  check((await crumb()) === 'Company Features', 'F11 Company Features');
  await shot('13-features');
  await k('Escape');

  console.log('Tally XML import');
  const xml = fs.readFileSync(new URL('./sample-tally.xml', import.meta.url), 'utf8');
  await page.evaluate(x => { window.__nextOpenFile = { name: 'sample-tally.xml', content: x }; }, xml);
  await page.keyboard.press('Alt+O'); await k('T'); await page.waitForTimeout(250);
  const imp = await page.textContent('#overlays .d-body');
  check(/Ledgers created: 2/.test(imp) && /Vouchers imported: 2/.test(imp), 'Tally XML import summary: ' + imp.replace(/\n/g, '; '));
  await k('Enter');

  console.log('Backup and persistence');
  await page.keyboard.press('Alt+Y'); await k('B'); await page.waitForTimeout(250);
  const bk = await page.evaluate(() => window.__lastSaved);
  check(bk && bk.defaultName.endsWith('.lkbak') && JSON.parse(bk.content).format === 'ledgerkey-company', 'backup file produced');
  await k('Enter');
  await page.reload(); await page.waitForTimeout(500);
  check((await crumb()) === 'Gateway of LedgerKey' && (await page.textContent('#crumb-company')) === 'Shah Traders', 'company re-opens automatically after restart');
  await k('B'); await page.waitForTimeout(150);
  const t2 = await tableText();
  check(/Total \|  \| ([\d,]+\.\d\d)[\s\S]*Total \|  \| \1/.test(t2), 'Balance Sheet still balances after import and restart');
  await k('Escape');
  await page.keyboard.press('Control+Alt+R'); await page.waitForTimeout(150);
  check((await page.textContent('#overlays .d-body')).includes('No problems found'), 'Repair verifies data');
  await k('Enter');
  check(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
} catch (e) {
  failed++; console.log('  FAIL exception: ' + e.message); await shot('99-failure');
  console.log(errs);
}
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
