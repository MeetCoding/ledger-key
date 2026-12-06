// Keyboard end-to-end test of v0.9 TDS/TCS: F11 switch and TDS details (TAN), ledger form fields (deductee, nature,
// certificate), journal with Alt+T autofill, statutory payment with challan details, payable/challans/deductions reports,
// quarterly statement (F2 quarter, Ctrl+E CSV, Alt+F mark filed), nature of payment master, TCS on a sales voucher.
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
async function goTo(name) { await k('Alt+G'); await wait(80); await type(name); await k('Enter'); await wait(300); }
const accept = async () => { await page.keyboard.press('Control+A'); await wait(300); };

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  console.log('Company and F11');
  await k('C'); await type('Deductor Pvt Ltd'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await accept(); await wait(200);
  await k('F2'); await type('1-12-2026'); await k('Enter');
  await k('F11'); await wait(200);
  await toField('tds'); await k('Y'); await accept(); await wait(300);
  check((await crumb()) === 'TDS/TCS Details', 'turning on TDS in F11 opens TDS/TCS Details');
  await toField('tan'); await type('AB123'); await accept();
  check(/TAN must be/.test(await toast()), 'invalid TAN refused');
  await page.keyboard.press('Control+U').catch(() => {}); // no-op
  await ev(() => { const i = document.querySelector('[data-key="tan"]'); i.value = ''; i.focus(); });
  await type('AHMD12345E'); await k('Enter');
  await toField('rName'); await type('Asha Shah'); await k('Enter'); await type('Director'); await k('Enter'); await type('ABCPS1234K');
  await accept(); await wait(300);
  const s = await ev(() => ({ s: App.books.tdsSettings(), on: App.books.tdsOn(), led: !!App.books.tdsDutyLedger('TDS') }));
  check(s.on && s.s.tan === 'AHMD12345E' && s.s.responsible.name === 'Asha Shah' && s.led, 'TDS on, TAN and responsible person saved, TDS Payable created');
  await shot('90-tds-details');

  console.log('Masters by keyboard');
  await ev(() => { const b = App.books; b.createLedger({ name: 'HDFC Bank', groupId: b.groupByName('Bank Accounts').id }); return App.persist(); });
  await goTo('Create Ledger'); await wait(200);
  await type('Contract Work'); await toField('group'); await type('Indirect Exp'); await k('Enter'); await wait(100);
  await toField('revNature'); await type('contractors'); await k('Enter');
  await accept(); await wait(200);
  check(await ev(() => App.books.ledgerByName('Contract Work').tds.natureId === 'tds-contractor'), 'expense ledger tagged with nature (contractors)');
  await k('Escape'); await wait(150);
  await goTo('Create Ledger'); await wait(200);
  await type('Raju Contractor'); await toField('group'); await type('Sundry Cred'); await k('Enter'); await wait(100);
  await toField('pan'); await type('ABCPR1234F');
  await toField('tdsDeductee'); await k('Y'); await k('Enter'); await wait(100);
  check((await active()) === 'deducteeType', 'deductee fields appear');
  await toField('tdsNature'); await type('contractors'); await k('Enter');
  await accept(); await wait(200);
  const raju = await ev(() => { const l = App.books.ledgerByName('Raju Contractor'); return { tds: l.tds, pan: l.pan, type: App.books.deducteeTypeOf(l) }; });
  check(raju.tds.deductee && raju.tds.natureId === 'tds-contractor' && raju.type === 'Individual', 'party: TDS deductable, default nature, type from PAN (Individual)');
  await k('Escape'); await wait(150);

  console.log('Journal with Alt+T');
  await k('V'); await wait(200); await k('F7'); await wait(150);
  await k('Enter'); await type('contract work'); await k('Enter'); await type('50000'); await k('Enter');
  await k('Enter'); await type('raju'); await k('Enter'); await wait(100);
  await page.keyboard.press('Alt+T'); await wait(300);
  check(/TDS 1023 @ 1%: 500\.00 on 50,000\.00/.test(await toast()), 'Alt+T: TDS 1% (code 1023) = 500 on 50,000');
  const lines = await ev(() => App.top().st.lines.filter(l => l.ledger).map(l => l.side + ' ' + l.ledger + ' ' + l.amount));
  check(lines.join(';') === 'Dr Contract Work 50,000.00;Cr Raju Contractor 49,500.00;Cr TDS Payable 500.00', 'lines: party 49,500, TDS Payable 500');
  await shot('91-journal-tds');
  await accept();
  check(/Saved: Journal No\. 1/.test(await toast()), 'journal saved');
  const v1 = await ev(() => App.books.d.vouchers[0].tds.lines[0]);
  check(v1.expected === 50000 && v1.actual === 50000 && v1.code === '1023', 'stored TDS line: due = deducted = 500');

  console.log('Short deduction warning');
  await k('F7'); await wait(150);
  await k('Enter'); await type('contract work'); await k('Enter'); await type('40000'); await k('Enter');
  await k('Enter'); await type('raju'); await k('Enter'); await wait(100);
  await accept(); await wait(200);
  check(/TDS short by 400\.00/.test(await toast()), 'saving without TDS warns: short by 400');
  await k('Escape'); await wait(150);
  check((await crumb()) === 'Gateway of LedgerKey', 'back at Gateway');

  console.log('Statutory payment and challan');
  await k('V'); await wait(200); await k('F5'); await wait(150);
  await type('hdfc'); await k('Enter'); await wait(100);
  await page.keyboard.press('Alt+T'); await wait(250);
  check(/Statutory Payment/.test(await overlay()), 'Alt+T in a payment without a deductee opens Statutory Payment');
  await k('D'); await wait(250);
  check(/Pending TDS/.test(await overlay()) && /All pending months/.test(await overlay()), 'pending months listed');
  await k('Enter'); await wait(250);
  check(/TDS Challan Details/.test(await overlay()), 'challan details asked');
  await type('0510308'); await k('Enter'); await type('77'); await k('Enter'); await type('5-12-2026'); await k('Enter'); await k('Enter'); await k('Enter'); await k('Enter'); await wait(200);
  const pst = await ev(() => ({ c: App.top().st.challan, l: App.top().st.lines.filter(l => l.ledger).map(l => l.ledger + ' ' + l.amount) }));
  check(pst.c && pst.c.bsr === '0510308' && pst.c.serial === '77' && pst.l.join() === 'TDS Payable 500.00', 'payment filled: TDS Payable 500 with challan');
  await accept();
  check(/Saved: Payment No\. 1/.test(await toast()), 'payment saved');
  const pay = await ev(() => { const b = App.books; const p = b.tdsPayable('TDS', 2026, '2026-12-06'); const c = b.tdsChallans('2026-12-01', '2026-12-31'); return { m: p.months[0], c: c[0] }; });
  check(pay.m.balance === 0 && pay.m.status === 'Paid' && pay.c.serial === '00077' && pay.c.complete, 'payable: December paid; challan 00077 stored');
  await k('Escape'); await wait(150);

  console.log('Reports');
  await goTo('TDS/TCS Payable');
  check((await crumb()) === 'TDS/TCS Payable' && /Dec 2026 \| 500\.00 \| 500\.00/.test(await table()), 'Payable: Dec 2026 deducted 500, paid 500');
  await k('Escape'); await wait(150);
  await goTo('TDS/TCS Deductions');
  await k('F2'); await type('1-4-2026'); await k('Enter'); await type('31-12-2026'); await k('Enter'); await wait(250);
  let t = await table();
  check(/Raju Contractor \| ABCPR1234F/.test(t) && /400\.00/.test(t), 'Deductions list both bills, the short one shows 400');
  await k('F6'); await wait(200);
  check(!(await table()).includes('49,500'), 'F6: short only') ;
  await k('Escape'); await wait(150);
  await goTo('TDS/TCS Challans'); await k('F2'); await type('1-4-2026'); await k('Enter'); await type('31-12-2026'); await k('Enter'); await wait(250);
  check(/0510308 \| 00077/.test(await table()), 'Challans: BSR and serial shown');
  await k('Escape'); await wait(150);
  await goTo('TDS/TCS Quarterly Statement'); await wait(200);
  check(/Form 140 · Q3 2026-27/.test(await page.textContent('#work')), 'statement defaults to Form 140, Q3 2026-27');
  t = await table();
  check(/Raju Contractor \| ABCPR1234F \| 1023 \| 50,000\.00 \| 1% \| 500\.00 \| 0510308\/00077/.test(t), 'statement row with code, rate, challan');
  check(/short TDS of 400\.00/.test(t), 'statement warns about the short deduction');
  await page.keyboard.press('Control+E'); await wait(250);
  const saved = await ev(() => window.__lastSaved);
  check(saved && /Form140_AHMD12345E_2026-27Q3\.csv/.test(saved.defaultName) && /ABCPR1234F,Raju Contractor,Individual,393\(1\),1023/.test(saved.content), 'Ctrl+E exports the CSV');
  await page.keyboard.press('Alt+F'); await wait(200); await type('TKN0001234'); await k('Enter'); await k('Enter'); await wait(250);
  check(await ev(() => App.books.tdsReturn('2026-27Q3', 'TDS').filing.status === 'Filed'), 'Alt+F marks the statement filed');
  await page.keyboard.press('Alt+V'); await wait(150);
  check((await ev(() => window.__openedUrl)) === 'https://eportal.incometax.gov.in/', 'Alt+V opens the e-filing portal');
  await shot('92-tds-statement');
  await k('Escape'); await wait(150);

  console.log('Nature of payment master');
  await goTo('TDS Nature of Payment'); await wait(200);
  check(/TDS \| Fees for professional services \| 194J\(b\) \| 393\(1\) \| 1027/.test(await table()), 'natures list old and new sections with codes');
  await page.keyboard.press('Alt+C'); await wait(200);
  await toField('name'); await type('Special payment'); await k('Enter'); await type('194X'); await k('Enter'); await k('Enter'); await type('1099'); await k('Enter');
  await type('3'); await k('Enter'); await type('3'); await k('Enter'); await type('3');
  await accept(); await wait(250);
  check(await ev(() => { const n = App.books.tdsNatureByName('Special payment'); return n && n.code === '1099' && n.rates.oth === 300; }), 'own nature created (code 1099, 3%)');
  await k('Escape'); await wait(150);

  console.log('TCS on a sales voucher');
  await ev(async () => { const b = App.books; b.setTds({ tcs: true }); b.ensureTdsLedger('TCS');
    b.createLedger({ name: 'Scrap Sales', groupId: b.groupByName('Sales Accounts').id, tds: { natureId: 'tcs-scrap' } });
    b.createLedger({ name: 'Scrap Buyer', groupId: b.groupByName('Sundry Debtors').id, pan: 'AABCS7777Q', tds: { collectee: true } }); await App.persist(); });
  await k('V'); await wait(200); await k('F8'); await wait(150);
  const mode = await ev(() => App.top().st.emode);
  await toField(mode === 'single' ? 'hdr' : 'l0.s');
  if (mode === 'single') { await type('scrap buyer'); await k('Enter'); await type('scrap sales'); await k('Enter'); await type('100000'); await k('Enter'); }
  else { await k('Enter'); await type('scrap buyer'); await k('Enter'); await type('100000'); await k('Enter'); await k('Enter'); await type('scrap sales'); await k('Enter'); }
  await page.keyboard.press('Alt+T'); await wait(250);
  check(/TCS 1073 @ 2%: 2,000\.00/.test(await toast()), 'TCS on scrap at 2% (code 1073)');
  await accept();
  const sv = await ev(() => { const b = App.books; const v = b.d.vouchers[b.d.vouchers.length - 1]; return { party: v.entries.find(e => e.ledgerId === b.ledgerByName('Scrap Buyer').id).amount, form: v.tds.lines[0].form }; });
  check(sv.party === 10200000 && sv.form === 'Form 143', 'sale saved: party 1,02,000; Form 143');
  await k('Escape'); await wait(150);

  console.log('Ledger alteration shows TDS details');
  await ev(() => Actions.alterLedger(App.books.ledgerByName('Raju Contractor').id)); await wait(250);
  check(await ev(() => App.top().values.tdsDeductee === 'Yes' && App.top().values.tdsNature === 'Payment to contractors and sub-contractors'), 'alteration loads TDS fields');
  await k('Escape'); await wait(150);
  check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
} catch (e) { failed++; console.log('  FAIL exception: ' + e.message); await shot('99-tds-fail'); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
