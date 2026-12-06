// Every published shortcut that no other e2e test presses, on a company with a year of data (test/fixtures/year.js):
// company keys (Alt+F3, Ctrl+Q, Ctrl+Alt+B, Alt+F4), voucher keys (Alt+F5/F6/F9, Ctrl+F5/F6/F9, Ctrl+L, Ctrl+R, Ctrl+Enter on a
// list field), typing keys (Alt+4/Ctrl+4, Ctrl+C/V, Ctrl+Alt+C/V), report toolkit (Ctrl+Enter, Ctrl+R/Alt+U, Shift+Up/Down,
// Ctrl+Shift+Home/End, Ctrl+Alt+I, Shift+Enter, Ctrl+P).
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };
const k = async (...ks) => { for (const x of ks) { await page.keyboard.press(x); await page.waitForTimeout(60); } };
const type = async s => { await page.keyboard.type(s, { delay: 8 }); await page.waitForTimeout(60); };
const ev = (fn, a) => page.evaluate(fn, a);
const wait = ms => page.waitForTimeout(ms || 200);
const crumb = () => page.textContent('#crumb-title');
const active = () => ev(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id) : null; });
const val = sel => page.inputValue(sel);
const overlay = () => page.textContent('#overlays');
const work = () => page.textContent('#work');
const screens = () => ev(() => App.stack.length);
async function toField(key, max = 40) { for (let i = 0; i < max; i++) { if ((await active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key + ' (at ' + (await active()) + ')'); }
const home = async () => { await ev(() => { while (Overlay.stack.length) Overlay.pop(Overlay.top()); App.popTo(() => false); }); await wait(100); };
const discard = async () => { for (let i = 0; i < 4 && (await screens()) > 1; i++) { await k('Escape'); await wait(120); if (/Quit|Discard|without saving/i.test(await overlay())) { await k('Y'); await wait(120); } } await home(); };

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  await k('C'); await type('Shortcut Traders'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await page.keyboard.press('Control+A'); await wait(400);
  await k('F2'); await type('31-3-2027'); await k('Enter'); await wait(150);
  await page.evaluate(fs.readFileSync(new URL('./fixtures/year.js', import.meta.url), 'utf8'));
  await ev(async () => { const b = App.books; for (const s of LK_YEAR.STEPS) s(b);
    b.saveVoucher({ typeId: b.vtypeByName('Payment').id, date: '2026-08-05', narration: 'Office rent for August', entries: [{ ledgerId: b.ledgerByName('Raju Contractor').id, amount: 100000 }, { ledgerId: b.ledgerByName('HDFC Bank').id, amount: -100000 }] });
    await App.persist(); });

  console.log('Company keys');
  await page.keyboard.press('Control+Alt+B'); await wait(200);
  check(/LedgerKey\s+1\.\d+\.\d+/.test(await overlay()), 'Ctrl+Alt+B shows the build information');
  await k('Enter'); await wait(100);
  await page.keyboard.press('Alt+F3'); await wait(250);
  check(/Shortcut Traders/.test((await overlay()) + (await work())), 'Alt+F3 lists the companies to select');
  await k('Escape'); await home();
  await k('D'); await wait(200); await k('T'); await wait(250);
  check(/Trial Balance/.test(await crumb()), 'D > T opens Trial Balance');
  await page.keyboard.press('Control+Q'); await wait(200);
  check(/Display More Reports/.test(await crumb()), 'Ctrl+Q closes the screen');
  await page.keyboard.press('Control+Q'); await wait(150);
  check(await ev(() => !Keymap.rebindable('Alt+F4')), 'Alt+F4 is reserved for closing the window (cannot be rebound)');
  await page.keyboard.press('Alt+F4'); await wait(100);
  check(/Gateway/.test(await crumb()), 'Alt+F4 inside the page does not break the app');

  console.log('Voucher type keys');
  for (const [key, name] of [['Alt+F5', 'Debit Note'], ['Alt+F6', 'Credit Note'], ['Alt+F9', 'Receipt Note'], ['Control+F5', 'Rejection Out'], ['Control+F6', 'Rejection In'], ['Control+F9', 'Purchase Order']]) {
    await home(); await k('V'); await wait(250); // voucher entry first; the type keys switch the voucher type there
    await page.keyboard.press(key); await wait(250);
    const t = await ev(() => { const s = App.top(); return s && s.t ? s.t.name : (s && s.type ? s.type.name : document.querySelector('#work').textContent); });
    check(String(t).includes(name), key + ' opens a ' + name + ' voucher');
    await discard();
  }

  console.log('Voucher entry keys');
  await k('V'); await wait(200); await k('F5'); await wait(200);
  await type('hdfc'); await k('Enter'); await type('raju'); await k('Enter');
  await page.keyboard.press('Alt+4'); await type('250'); await k('Enter'); await wait(100);
  check((await val('[data-fid="l0.a"]')) === '250.00', 'Alt+4 inserts ₹ in the amount and the amount still reads 250.00');
  await toField('narr');
  await page.keyboard.press('Control+R'); await wait(150);
  check((await val('[data-fid="narr"]')) === 'Office rent for August', 'Ctrl+R recalls the narration of the last Payment');
  await page.keyboard.press('Control+4'); await wait(80);
  check((await val('[data-fid="narr"]')).endsWith('₹'), 'Ctrl+4 inserts ₹ in the narration');
  await page.keyboard.press('Control+L'); await wait(150);
  check(await ev(() => App.top().st.optional === true), 'Ctrl+L marks the voucher as optional');
  check(/Optional/.test(await work()), 'the voucher shows it is optional');
  await page.keyboard.press('Control+L'); await wait(100);
  check(await ev(() => App.top().st.optional === false), 'Ctrl+L again makes it regular');
  await discard();
  await k('V'); await wait(200); await k('F5'); await wait(200); await type('hdfc'); await wait(150);
  await page.keyboard.press('Control+Enter'); await wait(300);
  check(/Ledger Alteration|Alter Ledger/i.test((await crumb()) + (await work())) && (await val('[data-fid="name"], [data-key="name"]').catch(() => '')) === 'HDFC Bank', 'Ctrl+Enter on the account field alters the HDFC Bank ledger');
  await discard();

  console.log('Field copy and paste');
  await ev(() => Actions.createLedger()); await wait(250);
  await type('Copy Source'); await wait(80);
  await page.keyboard.press('Control+Alt+C'); await wait(120);
  check(/Copied: Copy Source/.test(await page.textContent('#toast')), 'Ctrl+Alt+C copies the field');
  await k('Enter'); await wait(100); const second = await active();
  await page.keyboard.press('Control+Alt+V'); await wait(100);
  check((await ev(() => document.activeElement.value)) === 'Copy Source', 'Ctrl+Alt+V pastes it into the next field (' + second + ')');
  await page.keyboard.press('Shift+Tab'); await wait(80);
  await ev(() => { const a = document.activeElement; a.setSelectionRange(0, a.value.length); });
  await page.keyboard.press('Control+C'); await wait(80);
  await k('Enter'); await wait(80); await ev(() => { const a = document.activeElement; a.value = ''; });
  await page.keyboard.press('Control+V'); await wait(120);
  check((await ev(() => document.activeElement.value)) === 'Copy Source', 'Ctrl+C / Ctrl+V copy and paste text natively');
  await discard();

  console.log('Report toolkit');
  await ev(() => App.push(Reports.ledger(App.books.ledgerByName('HDFC Bank').id, { from: '2026-04-01', to: '2027-03-31' }))); await wait(300);
  const rowCount = () => ev(() => App.top().rowEls[0].length);
  const n0 = await rowCount();
  await k('ArrowDown');
  await page.keyboard.press('Control+R'); await wait(80); await page.keyboard.press('Control+R'); await wait(80);
  check((await rowCount()) === n0 - 2, 'Ctrl+R hides two lines');
  await page.keyboard.press('Alt+U'); await wait(120);
  check((await rowCount()) === n0, 'Alt+U shows all hidden lines again');
  const marked = () => ev(() => (App.top()._marks || new Set()).size);
  await k('Home', 'ArrowDown', 'ArrowDown');
  await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowUp'); await wait(100);
  check((await marked()) === 2, 'Shift+Down then Shift+Up selects two lines');
  await page.keyboard.press('Control+Shift+Home'); await wait(100);
  const top = await marked(); check(top >= 3, 'Ctrl+Shift+Home selects up to the top (' + top + ')');
  await page.keyboard.press('Control+Alt+I'); await wait(120);
  const selectable = await ev(() => App.top().rowEls[0].filter(tr => App.top().selectable(tr._row)).length);
  check((await marked()) === selectable - top, 'Ctrl+Alt+I inverts the selection (' + (selectable - top) + ' of ' + selectable + ')');
  check(/selected/.test(await page.textContent('#work')), 'the report says how many lines are selected');
  await page.keyboard.press('Control+Shift+End'); await wait(80);
  await k('Home');
  const before = await screens();
  await page.keyboard.press('Control+Enter'); await wait(300);
  check((await screens()) === before + 1 && /Alteration|Voucher/.test(await crumb()), 'Ctrl+Enter on a ledger line alters the voucher');
  await discard();
  await ev(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await ev(() => App.push(Reports.trialBalance())); await wait(250);
  await page.keyboard.press('Control+P'); await wait(200);
  check(await ev(() => window.__printed === 1), 'Ctrl+P prints the current report');
  await home();

  console.log('Expand and collapse (Shift+Enter)');
  await ev(() => App.push(Reports.balanceSheet({ from: '2026-04-01', to: '2027-03-31' }))); await wait(300);
  await ev(() => { const s = App.top(); const i = s.rowEls[1].findIndex(tr => tr._row.label === 'Current Assets'); s.sel = { side: 1, i }; s.paintSel(); });
  const text0 = await work();
  check(!/Bank Accounts/.test(text0), 'condensed Balance Sheet shows only the main groups');
  await page.keyboard.press('Shift+Enter'); await wait(250);
  const text1 = await work();
  check(/Bank Accounts/.test(text1) && /Sundry Debtors/.test(text1), 'Shift+Enter expands Current Assets');
  check(!/Duties & Taxes|Sundry Creditors/.test(text1), 'other groups stay collapsed (Current Liabilities)');
  check(await ev(() => App.top().curRow() && App.top().curRow().label === 'Current Assets'), 'the cursor stays on Current Assets');
  await page.keyboard.press('Shift+Enter'); await wait(200);
  check(!/Bank Accounts/.test(await work()), 'Shift+Enter again collapses it');
  await page.keyboard.press('Shift+Enter'); await wait(200);
  check(/Bank Accounts/.test(await work()), 'and expands it again');
  await page.keyboard.press('Alt+F1'); await wait(200);
  check(!/Bank Accounts/.test(await work()), 'Alt+F1 returns to the condensed view');
  await page.keyboard.press('Alt+F1'); await wait(200);
  check(/Bank Accounts/.test(await work()) && /Sundry Creditors/.test(await work()), 'Alt+F1 again shows every group in detail (nothing left collapsed)');
  await home();
  check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' / ') : ''));
} catch (e) {
  failed++; console.log('CRASH', e);
  await page.screenshot({ path: '/tmp/lk-shots/shortcuts-crash.png' }).catch(() => {});
}
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
