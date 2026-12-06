// Keyboard end-to-end test of v1.0: dark mode (Ctrl+Alt+D), regional languages (Ctrl+K), keymap rebinding and reset,
// per-screen help (Ctrl+F1), report filter (Ctrl+F) and line selection (Space) with export of selected lines, Ctrl+I more details,
// Ctrl+T post-dated, Ctrl+J exception reports, migration check against Tally exports, preferences, accessibility attributes.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots'; fs.mkdirSync(SHOTS, { recursive: true });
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
const table = () => page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n'));
const overlay = () => page.textContent('#overlays');
const ev = (fn, a) => page.evaluate(fn, a);
const wait = ms => page.waitForTimeout(ms || 200);
const shot = n => page.screenshot({ path: `${SHOTS}/${n}.png` });
async function toField(key, max = 50) { for (let i = 0; i < max; i++) { if ((await active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key + ' (at ' + (await active()) + ')'); }
const accept = async () => { await page.keyboard.press('Control+A'); await wait(300); };

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  await k('C'); await type('Version One Co'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await accept(); await wait(200);
  await k('F2'); await type('30-4-2026'); await k('Enter');
  await ev(async () => { const b = App.books; const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
    const cap = b.createLedger({ name: 'Capital A', groupId: G('Capital Account'), opening: -500000 }); const cash = b.ledgerByName('Cash');
    const ravi = b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') }); const sales = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') });
    b.alterLedger(cash.id, { opening: 500000 });
    b.saveVoucher({ typeId: T('Sales'), date: '2026-04-10', entries: [{ ledgerId: ravi.id, amount: 120000 }, { ledgerId: sales.id, amount: -120000 }] });
    b.saveVoucher({ typeId: T('Sales'), date: '2026-04-12', entries: [{ ledgerId: ravi.id, amount: 30000 }, { ledgerId: sales.id, amount: -30000 }] });
    void cap; await App.persist(); });

  console.log('Accessibility');
  check(await ev(() => document.querySelector('#toast').getAttribute('role') === 'status' && document.querySelector('#toast').getAttribute('aria-live') === 'polite'), 'toast announced to screen readers');
  check(await ev(() => document.querySelector('#topmenu').getAttribute('role') === 'menubar'), 'top menu has a menubar role');

  console.log('Dark mode and preferences');
  await page.keyboard.press('Control+Alt+D'); await wait(200);
  check(await ev(() => document.body.classList.contains('dark') && getComputedStyle(document.body).getPropertyValue('--work').trim() === '#151a24'), 'Ctrl+Alt+D turns on dark mode');
  await shot('a1-dark-gateway'); await ev(() => App.push(Reports.trialBalance())); await wait(300); await shot('a1b-dark-report'); await k('Escape'); await wait(150);
  await page.keyboard.press('Control+Alt+D'); await wait(150);
  check(await ev(() => !document.body.classList.contains('dark')), 'and off again');
  await k('F1'); await wait(200); await k('P'); await wait(300);
  check((await crumb()) === 'Preferences', 'F1 > Preferences');
  await toField('hc'); await k('Y'); await accept(); await wait(200);
  check(await ev(() => document.body.classList.contains('hc') && App.settings.highContrast === true), 'high contrast saved');
  await ev(async () => { App.settings.highContrast = false; await Store.setSettings(App.settings); Prefs.apply(); });

  console.log('Regional language');
  await page.keyboard.press('Control+K'); await wait(200);
  check(/Gujarati\s*ગુજરાતી/.test(await overlay()) && /Malayalam/.test(await overlay()), 'Ctrl+K lists the regional languages');
  await k('3'); await wait(300);
  const gw = await page.textContent('#work');
  check(/લેજરકીનો પ્રવેશદ્વાર|વાઉચર/.test(await page.textContent('body')) && /પાકું સરવૈયું/.test(gw), 'Gateway shown in Gujarati');
  await shot('a2-gujarati');
  await page.keyboard.press('Control+K'); await wait(200); await k('1'); await wait(300);
  check(/Balance Sheet/.test(await page.textContent('#work')), 'back to English');

  console.log('Help (Ctrl+F1) and cheat sheet');
  await page.keyboard.press('Control+F1'); await wait(250);
  check(/Help: Gateway of LedgerKey/.test(await overlay()) && /underlined letter/.test(await overlay()), 'per-screen help for the Gateway');
  await k('Enter'); await wait(150);
  await k('V'); await wait(250); await page.keyboard.press('Control+F1'); await wait(250);
  check(/Ctrl\+H changes the entry mode/.test(await overlay()) && /Keys on this screen/.test(await overlay()), 'help for voucher entry lists its keys');
  await k('Enter'); await wait(150);

  console.log('Ctrl+I more details, Ctrl+T post-dated');
  await k('F7'); await wait(150);
  await page.keyboard.press('Control+I'); await wait(250);
  check(/More Details \(Ctrl\+I\)/.test(await overlay()) && /Bank Details/.test(await overlay()), 'Ctrl+I lists the voucher\'s extra details');
  await k('Escape'); await wait(150);
  await page.keyboard.press('Control+T'); await wait(200);
  check(/Marked post-dated/.test(await toast()) && await ev(() => App.top().st.postDated === true), 'Ctrl+T marks the voucher post-dated');
  await k('Enter'); await type('cash'); await k('Enter'); await type('100'); await k('Enter'); await k('Enter'); await type('capital a'); await k('Enter'); await wait(100);
  await accept();
  check(await ev(() => App.books.d.vouchers.some(v => v.postDated)), 'post-dated flag saved with the voucher');
  await k('Escape'); await wait(150);

  console.log('Keymap rebinding');
  await k('F1'); await wait(200); await k('M'); await wait(300);
  check((await crumb()) === 'Keymap' && /Alt\+G \| Alt\+G \| Go To any report/.test(await table()), 'Keymap lists the default keys');
  await ev(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row.key === 'Alt+G'); s.sel.i = i; s.paintSel(); });
  await k('Enter'); await wait(200);
  check(/Press the new key/.test(await overlay()), 'asks for the new key');
  await page.keyboard.press('Control+Alt+J'); await wait(250);
  check(/Alt\+G \| Ctrl\+Alt\+J/.test(await table()), 'Alt+G rebound to Ctrl+Alt+J');
  await k('Escape'); await wait(150);
  await page.keyboard.press('Control+Alt+J'); await wait(250);
  check(/Go To/.test(await overlay()), 'Ctrl+Alt+J now opens Go To');
  await k('Escape'); await wait(150);
  await k('F1'); await wait(200); await k('M'); await wait(300);
  await page.keyboard.press('Alt+R'); await wait(200); await k('Enter'); await wait(250);
  check(/Keymap reset/.test(await toast()) && await ev(() => Object.keys(App.settings.keymap).length === 0), 'Alt+R resets to the default');
  await k('Escape'); await wait(150);

  console.log('Report filter, selection and export');
  await ev(() => App.push(Reports.ledger(App.books.ledgerByName('Ravi Stores').id, { from: '2026-04-01', to: '2026-04-30' }))); await wait(300);
  let t = await table();
  const nRows = t.split('\n').length;
  await page.keyboard.press('Control+F'); await wait(200); await type('1,200'); await k('Enter'); await wait(250);
  t = await table();
  check(/1,200\.00/.test(t) && !/300\.00/.test(t) && /Filter: "1,200"/.test(await page.textContent('#work')), 'Ctrl+F filters the lines');
  await page.keyboard.press('Control+F'); await wait(200); await page.fill('#overlays input', ''); await k('Enter'); await wait(250);
  check((await table()).split('\n').length === nRows, 'empty filter shows all lines');
  await k('Space'); await wait(200);
  check(await ev(() => document.querySelectorAll('#work tr.marked').length === 1) && /1 selected/.test(await page.textContent('#work')), 'Space selects a line');
  await page.keyboard.press('Control+E'); await wait(300);
  const exp = await ev(() => window.__lastSaved && window.__lastSaved.content);
  check(exp && /1,200\.00/.test(exp) && !/300\.00/.test(exp), 'Ctrl+E exports only the selected line');
  await page.keyboard.press('Shift+Space'); await wait(200);
  check(await ev(() => document.querySelectorAll('#work tr.marked').length >= 2), 'Shift+Space selects all');
  await k('Escape'); await wait(150);

  console.log('Ctrl+J exception reports');
  await page.keyboard.press('Control+J'); await wait(250);
  check(/Exception Reports \(Ctrl\+J\)/.test(await overlay()), 'Ctrl+J lists exception reports');
  await k('Escape'); await wait(150);

  console.log('Migration check');
  await k('Alt+G'); await wait(100); await type('Migration Check'); await k('Enter'); await wait(300);
  check((await crumb()) === 'Migration Check', 'Migration Check menu');
  await ev(() => { window.__nextOpenFile = { name: 'tb.xml', content: '<ENVELOPE><DSPACCNAME><DSPDISPNAME>Capital Account</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA></DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>5100.00</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>' +
    '<DSPACCNAME><DSPDISPNAME>Sundry Debtors</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>-1500.00</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA></DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>' +
    '<DSPACCNAME><DSPDISPNAME>Cash</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>-5100.00</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA></DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>' +
    '<DSPACCNAME><DSPDISPNAME>Sales Accounts</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA></DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>1600.00</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO></ENVELOPE>' }; });
  await k('2'); await wait(250); await ev(() => { const i = document.querySelector('#overlays input'); i.value = ''; }); await type('30-4-2026'); await k('Enter'); await wait(350);
  t = await table();
  check((await crumb()) === 'Migration Check: Trial Balance', 'Tally Trial Balance loaded and compared');
  check(/Sundry Debtors \| Group \| 1,500\.00 Dr \| 1,500\.00 Dr \|  \| Matched/.test(t) && /Sales Accounts \| Group \| 1,600\.00 Cr \| 1,500\.00 Cr \| 100\.00 Dr \| Differs/.test(t), 'matched and differing lines shown side by side');
  check(/3 of 4 lines match/.test(await page.textContent('#work')), 'summary line');
  await shot('a3-migration');
  await k('Escape'); await wait(150); await k('Escape'); await wait(150);
  check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
} catch (e) { failed++; console.log('  FAIL exception: ' + e.message); await shot('99-v1-fail'); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
