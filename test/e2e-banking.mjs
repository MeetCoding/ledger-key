// Keyboard end-to-end test of v0.9 banking: Alt+B instrument details, Gateway > Banking, statement import,
// auto match, BRS with bank dates, statement line -> voucher, cheque register and printing, PDC, deposit slip,
// e-payment file and payment advice, banking settings and UPI QR on a printed invoice.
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
const R = n => Math.round(n * 100);

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  await k('C'); await type('Bank Test Co'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await accept(); await wait(200);
  await k('F2'); await type('1-11-2026'); await k('Enter');
  await ev(async () => { const b = App.books; const G = n => b.groupByName(n).id;
    b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts'), opening: 10000000, accountNo: '50100099887766' });
    b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') });
    b.createLedger({ name: 'Mehta Suppliers', groupId: G('Sundry Creditors'), accountNo: '50100012345678', ifsc: 'HDFC0001234' });
    b.createLedger({ name: 'Shah Traders', groupId: G('Sundry Creditors') });
    b.createLedger({ name: 'Bank Charges', groupId: G('Indirect Expenses') });
    b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }); await App.persist(); });

  console.log('Receipt with cheque details (Alt+B)');
  await k('V'); await wait(200); await k('F6'); await wait(150);
  await toField('hdr'); await type('hdfc'); await k('Enter'); await type('ravi'); await k('Enter'); await type('25000'); await k('Enter');
  await page.keyboard.press('Alt+B'); await wait(250);
  check(/Bank Details: HDFC Bank/.test(await overlay()), 'Alt+B opens Bank Details for the bank in the voucher');
  await type('ch'); await k('Enter'); await type('123456'); await k('Enter'); await type('1-11-2026'); await k('Enter'); await type('SBI'); await k('Enter'); await k('Enter'); await wait(200);
  check(await ev(() => { const i = App.top().st.instrument; return i && i.kind === 'Cheque' && i.no === '123456' && i.date === '2026-11-01' && i.bank === 'SBI'; }), 'instrument kept with the voucher');
  await accept();
  check(/Saved: Receipt No\. 1/.test(await toast()), 'receipt saved');
  // a post-dated cheque received
  await toField('hdr'); await type('hdfc'); await k('Enter'); await type('ravi'); await k('Enter'); await type('5000'); await k('Enter');
  await page.keyboard.press('Alt+B'); await wait(200); await type('cheque'); await k('Enter'); await type('223344'); await k('Enter'); await type('15-12-2026'); await k('Enter'); await type('SBI'); await k('Enter'); await k('Enter'); await wait(150);
  await accept(); await k('Escape'); await wait(150);

  console.log('Payments');
  await k('V'); await wait(200); await k('F5'); await wait(150);
  await toField('hdr'); await type('hdfc'); await k('Enter'); await type('mehta'); await k('Enter'); await type('10000'); await k('Enter');
  await page.keyboard.press('Alt+B'); await wait(200); await type('neft'); await k('Enter'); await type('N305261234'); await k('Enter'); await k('Enter'); await k('Enter'); await k('Enter'); await wait(150);
  await accept();
  await toField('hdr'); await type('hdfc'); await k('Enter'); await type('shah'); await k('Enter'); await type('1234.50'); await k('Enter');
  await page.keyboard.press('Alt+B'); await wait(200); await type('cheque'); await k('Enter'); await type('77'); await k('Enter');
  await k('Enter'); await k('Enter'); await k('Enter'); await wait(200);
  check(/6 digits/.test(await toast()), 'cheque number must have 6 digits');
  await type('cheque'); await k('Enter'); await type('000777'); await k('Enter'); await k('Enter'); await k('Enter'); await type('Shah Traders Pvt Ltd'); await k('Enter'); await wait(150);
  await accept();
  check(/Saved: Payment No\. 2/.test(await toast()), 'two payments saved');
  await toField('hdr'); await type('hdfc'); await k('Enter');
  await page.keyboard.press('Alt+B'); await wait(200);
  check(/000778/.test(await page.inputValue('#overlays input >> nth=1').catch(() => '')), 'next cheque number suggested (000778)');
  await k('Escape'); await wait(100); await k('Escape'); await wait(150);
  if (/Quit|Discard/i.test(await overlay())) await k('Y');
  await wait(150);

  console.log('Banking menu, statement import, auto match');
  await k('F2'); await type('30-11-2026'); await k('Enter'); await wait(150);
  await k('N'); await wait(250);
  check((await crumb()) === 'Banking', 'Gateway: N opens Banking');
  await ev(() => { window.__nextOpenFile = { name: 'hdfc.csv', content: 'HDFC BANK\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
    '03/11/26,CHQ DEP RAVI STORES,000123456,03/11/26,,"25,000.00","1,25,000.00"\n05/11/26,NEFT-N305261234-MEHTA,N305261234,05/11/26,"10,000.00",,"1,15,000.00"\n06/11/26,CHARGES INCL GST,,06/11/26,118.00,,"1,14,882.00"\n' }; });
  await k('I'); await wait(250);
  check(/CSV statement: 3 transactions from 3-Nov-26 to 6-Nov-26/.test(await overlay()), 'statement read: 3 transactions');
  await k('Enter'); await wait(400);
  check((await crumb()) === 'Bank Reconciliation', 'BRS opens after the import');
  await page.keyboard.press('Alt+M'); await wait(250);
  check(/2 matches found/.test(await overlay()), 'auto match finds 2');
  await k('Enter'); await wait(300);
  let t = await table();
  check(/Balance as per company books[ |]*1,18,765\.50 Dr/.test(t) && /Balance as per bank[ |]*1,15,000\.00 Dr/.test(t), 'books 1,18,765.50 Dr; bank 1,15,000.00 Dr');
  check(/Payment No\. 2.*Shah Traders.*Cheque 000777/.test(t) && !/Receipt No\. 1/.test(t), 'reconciled receipt gone; unpresented cheque listed');
  check(/Amounts in the statement not in the books[ |]*118\.00 Cr/.test(t), 'bank charges shown as not in books');
  await shot('93-brs');
  // create a voucher for the bank charges from the statement line
  await ev(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row && /CHARGES/.test(tr._row.cells[1])); s.sel.i = i; s.paintSel(); });
  await k('Enter'); await wait(200); await k('C'); await wait(200); await type('bank charges'); await k('Enter'); await wait(300);
  check(/Created and reconciled: Payment No\. 3/.test(await toast()), 'statement line → payment created and reconciled');
  t = await table();
  check(/Reconciled: no difference/.test(t), 'after the charges voucher: no difference to the statement');
  // set a bank date by hand for the cheque issued
  await ev(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row && tr._row.entry && /000777/.test(tr._row.cells[3])); s.sel.i = i; s.paintSel(); });
  await k('Enter'); await wait(200);
  await type('20-11-2026'); await k('Enter'); await wait(300);
  t = await table();
  check(!/000777/.test(t) && /Difference to look into[ |]*1,234\.50 Dr/.test(t), 'cheque cleared on 20-11 by hand: not in the statement yet, so a difference shows');
  check(await ev(() => App.books.d.vouchers.find(v => v.instrument && v.instrument.no === '000777').bankDates !== undefined), 'bank date stored on the voucher');
  await k('Escape'); await wait(150);

  console.log('Cheque register, PDC, printing, deposit slip');
  await k('C'); await wait(250);
  await k('F2'); await type('1-4-2026'); await k('Enter'); await type('30-11-2026'); await k('Enter'); await wait(250);
  t = await table();
  check(/Cheque 123456 \| Received \| Ravi Stores/.test(t) && /Cheque 223344.*Post-dated/.test(t) && /Cheque 000777 \| Issued/.test(t), 'register: received, post-dated and issued cheques');
  await ev(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row && tr._row.c && tr._row.c.no === '000777'); s.sel.i = i; s.paintSel(); });
  await page.keyboard.press('Alt+C'); await wait(300);
  check((await crumb()) === 'Cheque Printing' && /Shah Traders Pvt Ltd/.test(await page.textContent('#work')) && /\*\*1,234\.50\/-/.test(await page.textContent('#work')), 'cheque print: payee and amount');
  check(/One Thousand Two Hundred Thirty Four and Fifty Paise Only/.test(await page.textContent('#work')), 'amount in words on the cheque');
  await shot('94-cheque');
  await k('Escape'); await wait(150); await k('Escape'); await wait(150);
  await k('P'); await wait(250);
  check(/Cheque 223344/.test(await table()), 'post-dated cheques list');
  await k('Escape'); await wait(150);
  await k('D'); await wait(250); await k('Enter'); await wait(300);
  check((await crumb()) === 'Deposit Slip', 'deposit slip opens');
  await k('Escape'); await wait(150);

  console.log('e-Payments and payment advice');
  await ev(() => { const b = App.books; const v = b.d.vouchers.find(x => x.instrument && x.instrument.no === 'N305261234'); b.setBankDate(v.id, b.ledgerByName('HDFC Bank').id, ''); return App.persist(); });
  await k('E'); await wait(250);
  await k('F2'); await type('1-11-2026'); await k('Enter'); await type('30-11-2026'); await k('Enter'); await wait(250);
  t = await table();
  check(/Mehta Suppliers \| 50100012345678 \| HDFC0001234 \| 10,000\.00/.test(t), 'unreconciled payment with account and IFSC');
  await ev(() => { const s = App.top(); const i = s.rowEls[0].findIndex(tr => tr._row && tr._row.e && /Mehta/.test(tr._row.e.party)); s.sel.i = i; s.paintSel(); });
  await k('Space'); await wait(150);
  await page.keyboard.press('Alt+E'); await wait(300);
  const saved = await ev(() => window.__lastSaved);
  check(saved && /^Payment Mode,Beneficiary Name/.test(saved.content) && /NEFT,Mehta Suppliers,50100012345678,HDFC0001234,10000\.00/.test(saved.content), 'bulk NEFT file saved');
  await page.keyboard.press('Alt+A'); await wait(300);
  check((await crumb()) === 'Payment Advice' && /Ten Thousand/.test(await page.textContent('#work')), 'payment advice with amount in words');
  await k('Escape'); await wait(150); await k('Escape'); await wait(150);

  console.log('UPI QR on invoices');
  await k('S'); await wait(250);
  await toField('upiId'); await type('bad'); await accept();
  check(/UPI ID/.test(await toast()), 'invalid UPI ID refused');
  await ev(() => { const i = document.querySelector('[data-key="upiId"]'); i.value = ''; i.focus(); }); await type('banktest@hdfcbank'); await k('Enter'); await k('Enter'); await k('Y'); await accept(); await wait(200);
  check(await ev(() => App.books.bankSettings().upiOnInvoices && App.books.bankSettings().upiId === 'banktest@hdfcbank'), 'UPI settings saved');
  const vid = await ev(async () => { const b = App.books; const v = b.saveVoucher({ typeId: b.vtypeByName('Sales').id, date: '2026-11-30', entries: [{ ledgerId: b.ledgerByName('Ravi Stores').id, amount: 118000 }, { ledgerId: b.ledgerByName('Sales').id, amount: -118000 }] }); await App.persist(); return v.id; });
  await ev(id => App.push(new InvoicePrintScreen(id)), vid); await wait(300);
  check(await ev(() => !!document.querySelector('.inv-upi svg') && /banktest@hdfcbank/.test(document.querySelector('.inv-upi').textContent)), 'printed invoice carries the UPI QR');
  await shot('95-invoice-upi');
  await k('Escape'); await wait(150);
  check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
} catch (e) { failed++; console.log('  FAIL exception: ' + e.message); await shot('99-bank-fail'); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
