// Extra keyboard flows: groups, voucher types, company alteration, two companies (F3), shut, restore, PgUp navigation, Alt+F2 period.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };
const k = async (...ks) => { for (const x of ks) { await page.keyboard.press(x); await page.waitForTimeout(50); } };
const type = async s => { await page.keyboard.type(s, { delay: 8 }); await page.waitForTimeout(40); };
const crumb = () => page.textContent('#crumb-title');
const toast = () => page.textContent('#toast');
const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id) : null; });
const dlg = () => page.evaluate(() => { const d = document.querySelector('#overlays .d-title'); return d ? d.textContent : null; });
const tableText = () => page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n'));
async function company(name) { await page.keyboard.press('Alt+K'); await k('C'); await type(name); await page.keyboard.press('Control+A'); await page.waitForTimeout(400); }
try {
  await page.goto(BASE); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
  await company('Alpha Ltd');
  check((await page.textContent('#crumb-company')) === 'Alpha Ltd', 'Alt+K > Create makes Alpha Ltd');
  // group creation: primary income group affecting gross profit
  await k('C', 'G'); await page.waitForTimeout(100);
  check((await crumb()) === 'Group Creation', 'Group creation');
  await type('Service Income'); await k('Enter', 'Enter'); await type('prim'); await k('Enter');
  check((await active()) === 'nature', 'nature asked for a primary group');
  await type('inc'); await k('Enter');
  check((await active()) === 'affectsGP', 'gross-profit question for income group');
  await k('Y', 'Enter'); await page.waitForTimeout(80); await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Group created: Service Income'), 'group created');
  // sub-group
  await k('G'); await type('Ahmedabad Debtors'); await k('Enter', 'Enter'); await type('sundry deb'); await k('Enter'); await page.waitForTimeout(80);
  check(await dlg() === 'Accept?', 'sub-group needs no nature');
  await k('Y'); await page.waitForTimeout(150);
  // ledger under new group, create group on the fly from ledger form
  await k('L'); await type('Consulting Fees'); await k('Enter', 'Enter'); await type('service'); await k('Enter'); await page.waitForTimeout(80);
  if (await dlg()) await k('Y'); await page.waitForTimeout(150);
  check((await toast()).includes('Consulting Fees'), 'ledger under user group');
  await type('Gupta Agencies'); await k('Enter', 'Enter'); await type('Gujarat Creditors'); await page.keyboard.press('Alt+C'); await page.waitForTimeout(150);
  check((await crumb()) === 'Group Creation', 'Alt+C on Under opens group creation');
  await k('Enter', 'Enter'); await type('sundry cred'); await k('Enter'); await k('Y'); await page.waitForTimeout(250);
  check((await crumb()) === 'Ledger Creation' && (await page.inputValue('[data-key="group"]')) === 'Gujarat Creditors', 'new group selected in ledger form');
  await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  await k('Escape'); await page.waitForTimeout(80);
  // voucher type
  await k('V'); await page.waitForTimeout(80);
  check((await crumb()) === 'Voucher Type Creation', 'voucher type creation');
  await type('Sales - Services'); await k('Enter'); await type('sales'); await k('Enter'); await type('SlSv'); await page.keyboard.press('Control+A'); await page.waitForTimeout(150);
  check((await toast()).includes('Sales - Services'), 'custom voucher type created');
  await k('Escape', 'Escape'); await page.waitForTimeout(80);
  // F10 in voucher picks custom type
  await page.keyboard.press('F2'); await type('1-4-2026'); await k('Enter');
  await k('V'); await page.waitForTimeout(100); await k('F10'); await type('services'); await k('Enter'); await page.waitForTimeout(100);
  check((await page.textContent('.vch-type')) === 'Sales - Services', 'F10 selects custom voucher type');
  await k('Enter'); await type('cash'); await k('Enter'); await type('consult'); await k('Enter'); await type('5000'); await k('Enter', 'Enter', 'Enter', 'Y'); await page.waitForTimeout(200);
  check((await toast()).includes('Sales - Services No. 1'), 'custom-type voucher saved');
  // PgUp goes to last voucher in alteration
  await k('PageUp'); await page.waitForTimeout(150);
  check((await crumb()) === 'Accounting Voucher Alteration', 'PgUp opens previous voucher for alteration');
  await k('Escape'); await page.waitForTimeout(100);
  check((await crumb()) === 'Gateway of LedgerKey', 'Esc back to Gateway');
  // P&L shows Service Income in trading section
  await k('P'); await page.waitForTimeout(150);
  const pl = await tableText();
  check(pl.includes('Service Income |  | 5,000.00') && pl.includes('Gross Profit c/o |  | 5,000.00'), 'user income group affects gross profit');
  // Alt+F2 period change
  await page.keyboard.press('Alt+F2'); await page.waitForTimeout(80); await type('1-5-2026'); await k('Enter'); await type('31-5-2026'); await k('Enter'); await page.waitForTimeout(150);
  check((await page.textContent('.rep-period')) === '1-May-2026 to 31-May-2026' && !(await tableText()).includes('5,000.00'), 'period change filters P&L');
  await k('Escape');
  // company alteration
  await page.keyboard.press('Alt+K'); await k('A'); await page.waitForTimeout(100);
  check((await crumb()) === 'Company Alteration', 'Alt+K > Alter');
  await type('Alpha Private Ltd'); await page.keyboard.press('Control+A'); await page.waitForTimeout(200);
  check((await page.textContent('#crumb-company')) === 'Alpha Private Ltd', 'company renamed');
  // second company and F3 switching
  await company('Beta Co');
  check((await page.textContent('#crumb-company')) === 'Beta Co', 'second company loaded');
  await k('F3'); await page.waitForTimeout(100); await k('1'); await page.waitForTimeout(200);
  check((await page.textContent('#crumb-company')) === 'Alpha Private Ltd', 'F3 switches between loaded companies');
  // backup alpha, shut, restore as copy
  await page.keyboard.press('Alt+Y'); await k('B'); await page.waitForTimeout(200); await k('Enter');
  const bk = await page.evaluate(() => window.__lastSaved);
  await page.keyboard.press('Control+F3'); await page.waitForTimeout(150);
  check((await page.textContent('#crumb-company')) === 'Beta Co', 'Ctrl+F3 shuts current company');
  await page.evaluate(b => { window.__nextOpenFile = { name: b.defaultName, content: b.content }; }, bk);
  await page.keyboard.press('Alt+Y'); await k('R'); await page.waitForTimeout(150);
  if (await dlg()) await k('Y'); await page.waitForTimeout(300);
  check((await page.textContent('#crumb-company')) === 'Alpha Private Ltd (restored)', 'restore creates a copy when the name exists');
  await k('K'); await page.waitForTimeout(100);
  await page.keyboard.press('Alt+F2'); await type('1-4-2026'); await k('Enter'); await type('31-3-2027'); await k('Enter'); await page.waitForTimeout(150);
  check((await tableText()).includes('Cash | Sales - Services | 1 | 5,000.00'), 'restored company has the voucher');
  check(errs.length === 0, 'no console errors ' + errs.join(' | '));
} catch (e) { failed++; console.log('  FAIL exception ' + e.message); await page.screenshot({ path: '/tmp/lk-shots/98-extra-failure.png' }); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close(); process.exit(failed ? 1 : 0);
