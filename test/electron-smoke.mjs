// Runs the real Electron app (main + preload + renderer) and checks disk storage, PDF/CSV export, backup and Tally XML import.
import { _electron as electron } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs'; import path from 'path'; import os from 'os';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lkhome-'));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lkout-'));
fs.copyFileSync(new URL('./sample-tally.xml', import.meta.url), path.join(out, 'open-me.xml'));
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };
async function launch() {
  const app = await electron.launch({ executablePath: path.resolve('node_modules/electron/dist/electron'), args: ['.', '--no-sandbox'], cwd: process.cwd(), env: { ...process.env, HOME: home, LEDGERKEY_E2E_DIR: out } });
  const win = await app.firstWindow(); await win.waitForLoadState('domcontentloaded'); await win.waitForTimeout(800);
  return { app, win };
}
let { app, win } = await launch();
const k = async (...ks) => { for (const x of ks) { await win.keyboard.press(x); await win.waitForTimeout(60); } };
const type = async s => { await win.keyboard.type(s, { delay: 10 }); await win.waitForTimeout(60); };
check((await win.title()) === 'LedgerKey', 'window title');
check(await win.evaluate(() => Store.kind === 'desktop'), 'desktop storage bridge active');
await k('C'); await type('Disk Test Co'); await win.keyboard.press('Control+A'); await win.waitForTimeout(600);
check((await win.textContent('#crumb-title')) === 'Gateway of LedgerKey', 'company created');
const dataDir = await win.evaluate(() => Store.dataDir());
const files = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter(f => f.endsWith('.lkc')) : [];
check(files.length === 1, 'company file written to Documents/LedgerKey/Data (' + files.join(',') + ')');
// F2 date, quick voucher
await k('F2'); await type('1-4'); await k('Enter');
await k('V'); await win.waitForTimeout(200); await k('F6');
await type('cash'); await k('Enter'); await type('Capital'); await win.keyboard.press('Alt+C'); await win.waitForTimeout(300);
await k('Enter', 'Enter'); await type('capital acc'); await win.keyboard.press('Control+A'); await win.waitForTimeout(300);
await win.screenshot({ path: '/tmp/lk-shots/21-electron-receipt.png' });
await type('25000'); await k('Enter', 'Enter', 'Enter', 'Y'); await win.waitForTimeout(400);
check((await win.textContent('#toast')).includes('Receipt No. 1'), 'receipt saved in desktop app');
await k('Escape'); await win.waitForTimeout(200);
await k('B'); await win.waitForTimeout(300);
await win.keyboard.press('Control+E'); await win.waitForTimeout(500);
const csv = fs.readdirSync(out).find(f => f.endsWith('.csv'));
check(csv && fs.readFileSync(path.join(out, csv), 'utf8').includes('25,000.00'), 'CSV export written via save dialog: ' + csv);
await win.keyboard.press('Alt+E'); await k('P'); await win.waitForTimeout(1500);
const pdf = fs.readdirSync(out).find(f => f.endsWith('.pdf'));
check(pdf && fs.statSync(path.join(out, pdf)).size > 1000 && fs.readFileSync(path.join(out, pdf)).slice(0, 4).toString() === '%PDF', 'PDF export written: ' + pdf);
await k('Escape'); await win.waitForTimeout(200);
await win.keyboard.press('Alt+Y'); await k('B'); await win.waitForTimeout(600); await k('Enter');
check(fs.readdirSync(out).some(f => f.endsWith('.lkbak')), 'backup written to chosen folder');
await win.keyboard.press('Alt+O'); await k('T'); await win.waitForTimeout(600);
const body = await win.textContent('#overlays .d-body').catch(() => '');
check(/Ledgers created: 2/.test(body) && /not found/.test(body), 'Tally XML read from disk; vouchers needing missing ledgers are reported, not imported: ' + body.replace(/\n/g, '; ').slice(0, 160));
await k('Enter');
await win.screenshot({ path: '/tmp/lk-shots/20-electron.png' });
await app.close();
// relaunch: company reopens from disk
({ app, win } = await launch());
check((await win.textContent('#crumb-company')) === 'Disk Test Co', 'company re-opened from disk after restart');
await app.close();
fs.copyFileSync(path.join(out, fs.readdirSync(out).find(f => f.endsWith('.pdf'))), '/tmp/lk-shots/balance-sheet.pdf');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
