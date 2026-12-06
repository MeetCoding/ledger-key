// Crawl every screen of the app with a company that has a full year of data (test/fixtures/year.js): every Go To entry
// (reports, masters, every voucher type, GST, TDS, banking, utilities, help), every top-menu item (Alt+K/Y/Z/O/E/M/P, F1),
// drill-down from each report's first lines, the common report keys, and the same crawl again in dark mode, Hindi and Gujarati.
// Fails on any page error or console error, on a screen that does not open, and on drill-down that breaks.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
let errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
page.on('dialog', d => d.dismiss().catch(() => {}));
let passed = 0, failed = 0; const failures = [];
const check = (c, m) => { if (c) passed++; else { failed++; failures.push(m); console.log('  FAIL ' + m); } };
const k = async (...ks) => { for (const x of ks) { await page.keyboard.press(x); await page.waitForTimeout(40); } };
const ev = (fn, a) => page.evaluate(fn, a);
const wait = ms => page.waitForTimeout(ms || 200);
const active = () => ev(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id) : null; });
async function toField(key, max = 50) { for (let i = 0; i < max; i++) { if ((await active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key); }

// Entries that leave the company, open native file dialogs, or reach the network are not crawled.
const SKIP = /^(Create Company|Select Company|Shut|Delete|Restore|Import Tally XML|Tally XML|LedgerKey backup|Check for Updates|Open GST Portal|Change Data Path|Current screen|Save current screen as PDF|Backup|Split Company Data|Data Path)\b/;

const state = () => ev(() => ({ screens: App.stack.length, overlays: Overlay.stack.length, crumb: (document.querySelector('#crumb-title') || {}).textContent || '',
  toast: (document.querySelector('#toast') || {}).textContent || '', report: App.top() instanceof ReportScreen, rows: document.querySelectorAll('#work table.rt tr').length }));
const reset = () => ev(() => { while (Overlay.stack.length) Overlay.pop(Overlay.top()); App.popTo(() => false); const t = document.querySelector('#toast'); if (t) t.textContent = ''; });

/** Run one Go To or menu entry the way the app does, answer a chooser with its first entry, then exercise what opened. */
async function visit(kind, label, pass) {
  await reset(); await wait(60); errs = [];
  const before = await state();
  await ev(([kind, label]) => {
    // file pickers: hand over a small bank statement, the way the app's e2e hook allows
    window.__nextOpenFile = /Import Bank Statement/.test(label) ? { name: 'crawl.csv', content: 'Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance\n31/07/26,INTEREST,,,120.00,1370584.00\n' } : null;
    const list = kind === 'goto' ? GoTo.items() : Menus[kind]();
    const it = list.find(x => x.label === label);
    window.__visit = (async () => { if (it.action || kind !== 'goto') return it.run(); const s = await it.run(); if (s) App.push(s); })().catch(e => { window.__visitErr = e && e.message; });
  }, [kind, label]);
  await wait(250);
  let s = await state();
  const what = `[${pass}] ${kind === 'goto' ? 'Go To' : kind} > ${label}`;
  const moved = s.screens !== before.screens || s.overlays !== before.overlays || s.crumb !== before.crumb || (s.toast && s.toast !== before.toast);
  if (s.overlays > before.overlays && s.screens === before.screens) { await k('Enter'); await wait(250); s = await state(); } // a chooser or message: take the first entry / close it
  check(moved, what + ' opens something (screen, window or message)');
  if (s.report && s.rows > 1) {
    await k('ArrowDown', 'ArrowDown', 'End', 'Home', 'Alt+F1', 'Alt+F1');
    const n = (await state()).screens;
    await k('ArrowDown', 'Enter'); await wait(200);
    const d = await state();
    if (d.screens > n) { await k('Escape'); await wait(150); check((await state()).screens === n, what + ': Escape returns from the drill-down'); }
  }
  const e = await ev(() => { const x = window.__visitErr; window.__visitErr = null; return x; });
  if (e && !/cancel/i.test(e)) errs.push('rejected: ' + e);
  check(errs.length === 0, what + ' without errors' + (errs.length ? ': ' + errs.slice(0, 2).join(' / ') : ''));
  return s;
}

async function crawl(pass) {
  console.log('Crawl: ' + pass);
  const go = await ev(() => GoTo.items().filter(x => !x.off).map(x => x.label));
  let n = 0;
  for (const label of go) { if (SKIP.test(label)) continue; await visit('goto', label, pass); n++; }
  const menus = await ev(() => Object.keys(Menus).map(m => [m, Menus[m]().filter(x => x.label && !x.off && x.run).map(x => x.label)]));
  for (const [m, labels] of menus) for (const label of labels) { if (SKIP.test(label)) continue; await visit(m, label, pass); n++; }
  console.log(`  ${n} entries visited`);
  await reset();
}

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  await k('C'); await page.keyboard.type('Crawl Traders', { delay: 5 }); await toField('state'); await page.keyboard.type('gujar'); await k('Enter');
  await toField('fyStart'); await page.keyboard.type('1-4-2026'); await page.keyboard.press('Control+A'); await wait(400);
  await k('F2'); await page.keyboard.type('31-3-2027'); await k('Enter'); await wait(150);
  await page.evaluate(fs.readFileSync(new URL('./fixtures/year.js', import.meta.url), 'utf8'));
  const steps = await ev(async () => { for (const s of LK_YEAR.STEPS) s(App.books); await App.persist(); return LK_YEAR.STEPS.length; });
  check(steps > 20, 'a year of data loaded (' + steps + ' steps)');
  check(/Gateway/.test(await page.textContent('#crumb-title')), 'Gateway is the first screen');

  await crawl('English');
  await page.screenshot({ path: `${SHOTS}/crawl-en.png` });

  await page.keyboard.press('Control+Alt+D'); await wait(200);
  check(await ev(() => document.body.classList.contains('dark')), 'dark mode on');
  await crawl('Dark');
  await page.screenshot({ path: `${SHOTS}/crawl-dark.png` });
  await page.keyboard.press('Control+Alt+D'); await wait(200);

  await ev(() => I18n.setLang('hi')); await wait(200);
  check(/[ऀ-ॿ]/.test(await page.textContent('#work')), 'Hindi: Gateway text is in Devanagari');
  await crawl('Hindi');
  await page.screenshot({ path: `${SHOTS}/crawl-hi.png` });

  await ev(() => I18n.setLang('gu')); await wait(200);
  check(/[઀-૿]/.test(await page.textContent('#work')), 'Gujarati: Gateway text is in Gujarati script');
  await crawl('Gujarati');
  await ev(() => I18n.setLang('en')); await wait(200);

  // the data must still be intact after crawling every screen in four passes
  const ok = await ev(() => { const b = App.books; const tb = b.trialBalance('2026-04-01', '2027-03-31'); const bs = b.balanceSheet('2026-04-01', '2027-03-31'); return tb.totalDr === tb.totalCr && bs.diff === 0 && b.d.vouchers.length; });
  check(ok === 15, 'books still balance after the crawl and no voucher was added or lost (' + ok + ' vouchers)');
} catch (e) {
  failed++; failures.push('crashed: ' + e.message); console.log('CRASH', e);
  await page.screenshot({ path: `${SHOTS}/crawl-crash.png` }).catch(() => {});
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failures.length) console.log(failures.slice(0, 60).join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
