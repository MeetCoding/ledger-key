// Keyboard end-to-end test of v0.7: Edit Log (F11, report, drill-down, per-voucher Alt+L, deleted vouchers, verify),
// security control (enable, users, roles, change user, forced password change, access denied, back-dated limit),
// period lock with administrator override, encryption, re-open with password and login, Hindi display and data entry,
// split company, group company, server mode with two users (live refresh, voucher lock), idle logout.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const BASE = process.argv[2] || 'http://localhost:8765/index.html';
const SHOTS = '/tmp/lk-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let passed = 0, failed = 0;
const check = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };
const errs = [];
async function newPage(init) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text()); });
  return page;
}
function helpers(page) {
  const k = async (...ks) => { for (const x of ks) { await page.keyboard.press(x); await page.waitForTimeout(50); } };
  const type = async s => { await page.keyboard.type(s, { delay: 8 }); await page.waitForTimeout(40); };
  return {
    k, type,
    crumb: () => page.textContent('#crumb-title'), toast: () => page.textContent('#toast'),
    active: () => page.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.key || a.dataset.fid || a.id) : null; }),
    dlg: () => page.evaluate(() => { const d = document.querySelector('#overlays .d-title'); return d ? d.textContent : null; }),
    dlgText: () => page.evaluate(() => { const d = document.querySelector('#overlays .dialog'); return d ? d.textContent : ''; }),
    table: () => page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n')),
    ev: (fn, arg) => page.evaluate(fn, arg),
    shot: n => page.screenshot({ path: `${SHOTS}/${n}.png` }),
    wait: ms => page.waitForTimeout(ms || 200),
    async toField(key, max = 40) { for (let i = 0; i < max; i++) { if ((await this.active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key); },
    async prompt(...vals) { for (const v of vals) { if (v !== null) await type(v); await k('Enter'); } await page.waitForTimeout(250); },
    async goTo(name) { await k('Alt+G'); await page.waitForTimeout(80); await type(name); await k('Enter'); await page.waitForTimeout(250); }
  };
}

const page = await newPage(() => { window.__machine = 'E2E-PC'; });
const H = helpers(page); const { k, type, ev } = H;
try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await H.wait(300);
  console.log('Company and data');
  await k('C'); await type('Audit Traders'); await H.toField('fyStart'); await type('1-4-2026'); await page.keyboard.press('Control+A'); await H.wait(400);
  await k('F2'); await type('15-6-2026'); await k('Enter');
  await ev(() => {
    const b = App.books; const G = n => b.groupByName(n).id;
    b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }); b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') });
    b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -5000000 }); b.alterLedger(b.ledgerByName('Cash').id, { opening: 5000000 });
    return App.persist();
  });

  console.log('Edit Log');
  await k('F11'); await H.wait(150);
  await H.toField('editLog'); await k('Y'); await page.keyboard.press('Control+A'); await H.wait(200);
  check((await H.dlg()) === 'Edit Log', 'switching on the Edit Log asks for confirmation');
  await k('Y'); await H.wait(250);
  check(await ev(() => App.books.d.features.editLog === true), 'Edit Log is on');
  const vid = await ev(() => {
    const b = App.books; const T = n => b.vtypeByName(n).id;
    const sale = amt => b.saveVoucher({ typeId: T('Sales'), date: '2026-06-10', entries: [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: amt }, { ledgerId: b.ledgerByName('Sales').id, amount: -amt }] });
    const v = sale(250000); const gone = sale(99900);
    b.saveVoucher(Object.assign({}, v, { narration: 'Bill 42', entries: [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: 300000 }, { ledgerId: b.ledgerByName('Sales').id, amount: -300000 }] }));
    b.deleteVoucher(gone.id); App.persist(); return v.id;
  });
  await H.goTo('Edit Log');
  check((await H.crumb()) === 'Edit Log', 'Edit Log report (Alt+G)');
  let t = await H.table();
  check(/E2E-PC/.test(t) && /Altered \| Voucher/.test(t) && /\[\d+ changes\]/.test(t), 'entries show machine, action and number of changes');
  check(/Deleted \| Voucher/.test(t), 'deletion recorded');
  await H.shot('70-edit-log');
  // drill into the alteration (rows are newest first: Deleted, Altered, Created …)
  await k('ArrowDown', 'Enter'); await H.wait(200);
  t = await H.table();
  check(/Narration \| — \| Bill 42/.test(t), 'drill-down shows old and new narration');
  check(/Entry 1 › Amount \| 2,500\.00 Dr \| 3,000\.00 Dr/.test(t), 'drill-down shows old and new amount');
  await H.shot('71-edit-log-detail');
  await k('Escape'); await page.keyboard.press('Control+D'); await H.wait(200);
  t = await H.table();
  check(t.split('\n').length === 2 && /Deleted/.test(t), 'Ctrl+D shows only deleted vouchers');
  await k('Enter'); await H.wait(200);
  check(/As it was before deletion/.test(await H.table()) && /999\.00 Dr/.test(await H.table()), 'deleted voucher stays visible with its entries');
  await k('Escape'); await page.keyboard.press('Alt+V'); await H.wait(200);
  check(/intact/.test(await H.dlgText()), 'Alt+V: Edit Log chain verified');
  await k('Enter'); await k('Escape'); await H.wait(100);
  await ev(id => App.push(new VoucherScreen({ id })), vid); await H.wait(250);
  await page.keyboard.press('Alt+L'); await H.wait(250);
  check(/^Edit Log: Sales No/.test(await H.crumb()) && (await H.table()).split('\n').length === 3, 'Alt+L in voucher alteration shows that voucher\'s history');
  await k('Escape'); await k('Escape'); await H.wait(100); if (await H.dlg()) await k('Y');
  await k('F11'); await H.wait(150);
  check(await ev(() => document.querySelector('[data-key="editLog"]').readOnly), 'F11: Edit Log cannot be switched off');
  await k('Escape'); await H.wait(100); if (await H.dlg()) await k('Y');

  console.log('Security control');
  while ((await H.crumb()) !== 'Gateway of LedgerKey') { await k('Escape'); await H.wait(80); if (await H.dlg()) await k('Y'); }
  await k('Alt+K'); await H.wait(100); await k('U'); await H.wait(200);
  check((await H.crumb()) === 'Security Control', 'Alt+K > Security Control');
  await k('E'); await H.wait(150);
  await H.prompt(null, 'Admin1234', 'Admin1234');
  check((await H.toast()).includes('Security control is on'), 'security enabled with administrator "admin"');
  await k('U'); await H.wait(200); await page.keyboard.press('Alt+C'); await H.wait(200);
  check((await H.crumb()) === 'User Creation', 'Alt+C: user creation');
  await type('clerk'); await k('Enter'); await type('data entry'); await k('Enter'); await type('Clerk1234'); await k('Enter'); await type('Clerk1234'); await k('Enter', 'Enter', 'Enter'); await H.wait(150);
  if (await H.dlg()) await k('Y'); await H.wait(250);
  check(await ev(() => { const u = App.books.secUserByName('clerk'); return !!u && u.roleId === 'role-dataentry' && u.mustChange; }), 'user "clerk" (Data Entry, must change password)');
  check(/clerk \| Data Entry \| Must change password/.test(await H.table()), 'users list shows the new user');
  await H.shot('72-users');
  await k('Escape'); await H.wait(100);
  await k('G'); await H.wait(200);
  check((await H.dlg()) === 'Login', 'Change User asks for a login');
  await H.prompt('clerk', 'Clerk1234'); await H.wait(150);
  check((await H.dlg()) === 'Change Password', 'first login forces a new password');
  await k('Enter'); await H.wait(150);
  await H.prompt('Clerk5678', 'Clerk5678'); await H.wait(200);
  check(await ev(() => App.books.session.user === 'clerk' && !App.books.secUserByName('clerk').mustChange), 'logged in as clerk with the new password');
  check((await page.textContent('#tb-company')).includes('User: clerk'), 'title bar shows the user');
  await k('B'); await H.wait(150);
  check((await H.toast()).includes('Access denied') && (await H.crumb()) === 'Gateway of LedgerKey', 'Data Entry cannot open the Balance Sheet');
  await k('K'); await H.wait(150);
  check((await H.crumb()) === 'Day Book', 'Data Entry can open the Day Book');
  await k('Escape');
  const r1 = await ev(() => { const b = App.books; const T = n => b.vtypeByName(n).id; const e = [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: 100 }, { ledgerId: b.ledgerByName('Sales').id, amount: -100 }];
    const out = {}; try { b.saveVoucher({ typeId: T('Sales'), date: '2026-06-15', entries: e }); out.old = 'saved'; } catch (x) { out.old = x.message; }
    try { b.saveVoucher({ typeId: T('Sales'), date: LK.todayISO(), entries: e }); out.today = 'saved'; } catch (x) { out.today = x.message; }
    try { b.deleteVoucher(b.d.vouchers[0].id); out.del = 'deleted'; } catch (x) { out.del = x.message; } App.persist(); return out; });
  check(/back-dated limit 3 days/.test(r1.old), 'back-dated entry beyond 3 days refused');
  check(r1.today === 'saved', 'entry dated today allowed');
  check(/Access denied/.test(r1.del), 'Data Entry cannot delete vouchers');

  console.log('Period lock and override');
  await k('Alt+K'); await H.wait(100); await k('R'); await H.wait(150);
  await H.prompt('admin', 'Admin1234'); await H.wait(150);
  check(await ev(() => App.books.session.user === 'admin'), 'Change User (Alt+K > R) back to admin');
  await k('Alt+K'); await H.wait(100); await k('U'); await H.wait(150); await k('K'); await H.wait(150);
  await H.prompt('30-6-2026');
  check(await ev(() => App.books.periodLock().upto === '2026-06-30'), 'period locked up to 30-Jun-2026');
  const r2 = await ev(() => { try { const b = App.books; b.cancelVoucher(b.d.vouchers[0].id); return 'cancelled'; } catch (x) { return x.message; } });
  check(/is locked/.test(r2), 'locked voucher cannot be cancelled');
  await k('O'); await H.wait(150);
  await H.prompt('admin', 'Admin1234', 'Correction approved by auditor'); await H.wait(150);
  check((await H.toast()).includes('overridden by admin'), 'override by a named administrator');
  const r3 = await ev(() => { try { const b = App.books; b.cancelVoucher(b.d.vouchers[0].id); App.persist(); return 'cancelled'; } catch (x) { return x.message; } });
  check(r3 === 'cancelled', 'change allowed during the override');
  check(await ev(() => App.books.d.editLog.some(e => e.action === 'Cancelled' && e.override === 'admin')), 'Edit Log marks the change as made under override');

  console.log('Encryption and re-opening');
  await k('N'); await H.wait(150);
  check(/NO WAY TO RECOVER/.test(await H.dlgText()), 'no-recovery warning shown');
  await H.prompt('Vault#2026', 'Vault#2026'); await H.wait(150); await k('Y'); await H.wait(500);
  const raw = await ev(() => { const k = Object.keys(localStorage).find(x => x.startsWith('lk:company:')); return localStorage.getItem(k); });
  check(raw.includes('"ledgerkey-encrypted"') && !raw.includes('Ravi Stores'), 'company file is encrypted');
  await page.reload(); await H.wait(600);
  check((await H.crumb()) === 'Company', 'secured, encrypted company is not reopened without a password');
  await k('S'); await H.wait(150); await k('Enter'); await H.wait(200);
  check((await H.dlg()) === 'Encrypted Company', 'opening asks for the encryption password');
  await H.prompt('wrong-one'); await H.wait(300);
  check((await H.toast()).includes('Incorrect password'), 'wrong password refused');
  await H.prompt('Vault#2026'); await H.wait(400);
  check((await H.dlg()) === 'Login', 'then asks for the user login');
  await H.prompt('admin', 'Admin1234'); await H.wait(300);
  check((await H.crumb()) === 'Gateway of LedgerKey' && (await page.textContent('#tb-company')).includes('Encrypted'), 'company open: encrypted, logged in');
  check(await ev(() => App.books.d.security.logins.filter(l => l.user === 'admin' && l.ok).length >= 3), 'login history recorded');
  await H.shot('73-encrypted-open');

  console.log('Languages');
  await page.keyboard.press('Control+K'); await H.wait(150); await k('2'); await H.wait(300);
  const hiText = await page.textContent('#work');
  check(hiText.includes('तुलन पत्र') && hiText.includes('दैनिक बही'), 'Ctrl+K Hindi: Gateway in Hindi');
  check((await page.textContent('#bottombar')).includes('बाहर निकलें'), 'bottom bar in Hindi');
  check((await page.textContent('#tb-company')).includes('Audit Traders'), 'company name (data) not translated');
  await H.shot('74-hindi');
  await page.keyboard.press('Control+K'); await H.wait(150); await k('1'); await H.wait(300);
  check((await page.textContent('#work')).includes('Balance Sheet'), 'back to English');
  await page.keyboard.press('Control+W'); await H.wait(150); await k('2'); await H.wait(150);
  check(await ev(() => I18n.entryLang === 'hi'), 'Ctrl+W: Hindi data entry');
  await k('C', 'L'); await H.wait(200);
  await type('raam traders'); await k('Enter'); await H.wait(100);
  const nm = await ev(() => App.top().values.name);
  check(nm === 'राम त्रदेर्स', 'name typed phonetically becomes Devanagari (' + nm + ')');
  await k('Escape'); await H.wait(100); if (await H.dlg()) await k('Y'); await k('Escape'); await H.wait(100);
  await page.keyboard.press('Control+W'); await H.wait(150); await k('1'); await H.wait(100);

  console.log('Split company');
  await ev(() => { const b = App.books; const T = n => b.vtypeByName(n).id;
    b.saveVoucher({ typeId: T('Sales'), date: '2027-05-01', entries: [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: 5000 }, { ledgerId: b.ledgerByName('Sales').id, amount: -5000 }] }); return App.persist(); });
  await k('Alt+Y'); await H.wait(100); await k('T'); await H.wait(200);
  check((await H.dlg()) === 'Split Company Data', 'Alt+Y > Split Company Data');
  await H.prompt(null); await H.wait(200);
  check(/Audit Traders \(1-Apr-26 to 31-Mar-27\)/.test(await H.dlgText()) && /Audit Traders \(1-Apr-27 onwards\)/.test(await H.dlgText()), 'split preview names both companies');
  await k('Y'); await H.wait(400); await k('N'); await H.wait(200);
  const split = await ev(async () => { const l = await Store.list(); return l.map(c => c.name + (c.encrypted ? ' [enc]' : '')); });
  check(split.includes('Audit Traders (1-Apr-27 onwards) [enc]') && split.length === 3, 'two new companies created, encrypted like the source');

  console.log('Group company');
  await ev(async () => {
    for (const [name, amt] of [['Alpha Co', 100000], ['Beta Co', 40000]]) {
      const b = new LK.Books(LK.newCompanyData({ name, fyStart: '2026-04-01' }));
      const G = n => b.groupByName(n).id;
      const s = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }); const c = b.ledgerByName('Cash');
      b.saveVoucher({ typeId: b.vtypeByName('Sales').id, date: '2026-05-01', entries: [{ ledgerId: c.id, amount: amt }, { ledgerId: s.id, amount: -amt }] });
      await Store.save(name.toLowerCase().replace(' ', '-'), JSON.stringify(b.d));
    }
  });
  await k('Alt+K'); await H.wait(100); await k('G'); await H.wait(250);
  check((await H.crumb()) === 'Group Company Creation', 'Alt+K > Create Group Company');
  const order = await ev(() => App.top().fields.filter(f => f.type === 'yesno').map(f => f.label));
  await type('Alpha Group'); await k('Enter');
  for (const label of order) { await k(/^(Alpha|Beta) Co$/.test(label) ? 'Y' : 'N'); await k('Enter'); await H.wait(30); }
  await H.wait(100); if (await H.dlg()) await k('Y'); await H.wait(500);
  check((await page.textContent('#tb-company')).includes('Alpha Group') && (await page.textContent('#tb-company')).includes('Group company'), 'group company opens');
  await k('B'); await H.wait(250);
  check(await ev(() => App.books.balances('2026-04-01', '2027-03-31').get(App.books.ledgerByName('Cash').id).closing) === 140000, 'consolidated cash 1,400.00 from both members');
  await k('Escape'); await k('V'); await H.wait(300);
  check((await H.toast()).includes('read-only') && (await H.crumb()) !== 'Accounting Voucher Creation', 'group company: no voucher entry');
  await H.shot('75-group');
} catch (e) { failed++; console.log('  FAIL (exception) ' + e.stack); await H.shot('e2e-security-error'); }

// ------------------------------------------------------------------ server mode with two browsers
console.log('Server mode');
const LK = require('../renderer/core.js'); require('../renderer/inventory.js'); require('../renderer/gst.js'); require('../renderer/security.js');
const { LKServer } = require('../server/lk-server.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-e2e-srv-'));
{
  const b = new LK.Books(LK.newCompanyData({ name: 'Office Co', fyStart: '2026-04-01' }));
  b.createLedger({ name: 'Sales', groupId: b.groupByName('Sales Accounts').id }); b.createLedger({ name: 'Ravi Stores', groupId: b.groupByName('Sundry Debtors').id });
  fs.writeFileSync(path.join(dir, 'office.lkc'), JSON.stringify(b.d));
}
const srv = new LKServer({ dataDir: dir, port: 0, discovery: false, name: 'E2E Server' }); await srv.start();
const A = await newPage(() => { window.__machine = 'PC-A'; }), B = await newPage(() => { window.__machine = 'PC-B'; });
const HA = helpers(A), HB = helpers(B);
try {
  for (const [p, Hx] of [[A, HA], [B, HB]]) {
    await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload(); await Hx.wait(300);
    await Hx.k('Alt+Y'); await Hx.wait(100); await Hx.k('V'); await Hx.wait(200);
    if (p === A) check((await Hx.crumb()) === 'Server (LAN)', 'Alt+Y > Server (LAN)');
    await Hx.k('A'); await Hx.wait(150); await Hx.prompt('127.0.0.1:' + srv.port); await Hx.wait(400);
    await Hx.k('Enter'); await Hx.wait(400);
  }
  check((await HA.crumb()) === 'Gateway of LedgerKey' && (await A.textContent('#tb-company')).includes('Server: E2E Server'), 'PC-A connected and company open');
  check((await HB.crumb()) === 'Gateway of LedgerKey', 'PC-B connected and company open');
  await HB.k('K'); await HB.wait(200);
  check((await HB.crumb()) === 'Day Book', 'PC-B shows the Day Book');
  const vid = await HA.ev(() => { const b = App.books; const v = b.saveVoucher({ typeId: b.vtypeByName('Sales').id, date: App.date(), narration: 'from A',
    entries: [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: 123400 }, { ledgerId: b.ledgerByName('Sales').id, amount: -123400 }] }); App.persist(); return v.id; });
  await HB.wait(800);
  check(/1,234\.00/.test(await HB.table()), 'PC-B Day Book refreshed by itself with PC-A\'s voucher');
  check((await HB.toast()).includes('Updated by Owner on PC-A'), 'PC-B is told who changed it');
  await HB.shot('76-live-refresh');
  await HA.ev(id => App.push(new VoucherScreen({ id })), vid); await HA.wait(400);
  await HB.ev(id => App.push(new VoucherScreen({ id })), vid); await HB.wait(500);
  check((await HB.dlg()) === 'Voucher in use' && /being altered by Owner on PC-A/.test(await HB.dlgText()), 'PC-B cannot alter the voucher PC-A has open');
  await HB.k('Enter');
  check(srv.cos.get('office').books.d.vouchers.length === 1, 'server saved the voucher');
  await HA.k('Escape'); await HA.wait(100); if (await HA.dlg()) await HA.k('Y');
} catch (e) { failed++; console.log('  FAIL (exception) ' + e.stack); await HB.shot('e2e-server-error'); }
await srv.stop();

// ------------------------------------------------------------------ idle logout
console.log('Idle logout');
const I = await newPage(() => { window.__idleTick = 300; window.__idleMinutes = 0.02; window.__machine = 'PC-I'; });
const HI = helpers(I);
try {
  await I.goto(BASE); await I.evaluate(() => localStorage.clear()); await I.reload(); await HI.wait(300);
  await HI.k('C'); await HI.type('Idle Co'); await HI.toField('fyStart'); await HI.type('1-4-2026'); await I.keyboard.press('Control+A'); await HI.wait(400);
  await HI.ev(async () => { await App.books.enableSecurity({ name: 'admin', password: 'Admin1234' }); App.lastActivity = Date.now(); return App.persist(); });
  await HI.wait(2500);
  check((await HI.dlg()) === 'Login' && /without activity/.test(await HI.dlgText()), 'idle user is logged out and asked to log in again');
  await HI.prompt('admin', 'Admin1234'); await HI.wait(300);
  check((await HI.crumb()) === 'Gateway of LedgerKey', 'back to the Gateway after logging in');
  check(await HI.ev(() => App.books.d.security.logins.some(l => /idle/.test(l.note))), 'idle logout recorded in the login history');
} catch (e) { failed++; console.log('  FAIL (exception) ' + e.stack); }

check(errs.length === 0, 'no console errors ' + (errs.length ? JSON.stringify(errs.slice(0, 5)) : ''));
console.log('\n' + passed + ' passed, ' + failed + ' failed');
await browser.close();
process.exit(failed ? 1 : 0);
