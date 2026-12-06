// Keyboard end-to-end test of v0.8: GST online settings, e-invoice from voucher alteration (Alt+I) and after saving,
// IRN guard, printed e-invoice with QR, e-Invoice report (bulk, JSON export, IRN import), e-way bill (transport, generate,
// print), notifications (Ctrl+Alt+N), GSTR-1 portal/upload/file, GSTR-2B reconciliation with IMS keys, MSME supplier
// ledger and payables, GSTR-9, offline queue and retry.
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
const dlg = () => page.evaluate(() => { const d = document.querySelector('#overlays .d-title'); return d ? d.textContent : null; });
const dlgText = () => page.evaluate(() => { const d = document.querySelector('#overlays .dialog'); return d ? d.textContent : ''; });
const pickTitle = () => page.evaluate(() => { const d = document.querySelector('#overlays .p-title, #overlays .pick-title'); return d ? d.textContent : ''; });
const table = () => page.evaluate(() => [...document.querySelectorAll('#work table.rt tr')].map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')).join('\n'));
const ev = (fn, a) => page.evaluate(fn, a);
const wait = ms => page.waitForTimeout(ms || 200);
const shot = n => page.screenshot({ path: `${SHOTS}/${n}.png` });
async function toField(key, max = 40) { for (let i = 0; i < max; i++) { if ((await active()) === key) return; await k('Enter'); } throw new Error('could not reach ' + key + ' (at ' + (await active()) + ')'); }
async function goTo(name) { await k('Alt+G'); await wait(80); await type(name); await k('Enter'); await wait(300); }
async function prompt(...vals) { for (const v of vals) { if (v !== null) await type(v); await k('Enter'); } await wait(300); }
async function toRow(re) { for (let i = 0; i < 60; i++) { const t = await ev(() => { const r = App.top().curRow && App.top().curRow(); return r ? r.cells.join(' | ') : ''; }); if (re.test(t)) return true; await k('ArrowDown'); } return false; }

try {
  await page.goto(BASE); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  console.log('Company with GST');
  await k('C'); await type('Online Traders'); await toField('state'); await type('gujar'); await k('Enter');
  await toField('fyStart'); await type('1-4-2026'); await page.keyboard.press('Control+A'); await wait(400);
  await k('F2'); await type('1-12-2026'); await k('Enter');
  await ev(() => {
    const b = App.books; const G = n => b.groupByName(n).id;
    b.alterCompany({ address: '12 Ring Road\nSurat', pincode: '395003' });
    b.setCompanyGst({ gstin: '24AAACL1234A1ZF', regType: 'Regular', periodicity: 'Monthly' });
    const nos = b.createUnit({ symbol: 'Nos', formalName: 'Numbers', decimals: 0, uqc: 'NOS' });
    b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }); b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') });
    b.createLedger({ name: 'Local Traders', groupId: G('Sundry Debtors'), state: 'Gujarat', regType: 'Regular', gstin: '24AABCS9876B1Z' + LK.gstinCheckChar('24AABCS9876B1Z'), address: '5 MG Road\nAhmedabad', pincode: '380001' });
    b.createLedger({ name: 'Mumbai Mart', groupId: G('Sundry Debtors'), state: 'Maharashtra', regType: 'Regular', gstin: '27AABCS9876B1Z3', address: 'Andheri\nMumbai', pincode: '400053' });
    b.createLedger({ name: 'Karnataka Supplies', groupId: G('Sundry Creditors'), state: 'Karnataka', regType: 'Regular', gstin: '29AAFCM4321C1ZT', pincode: '560001' });
    b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts') });
    b.createItem({ name: 'Widget', unitId: nos.id, hsn: '84713010', gst: { history: [{ from: '', taxability: 'Taxable', rate: 1800 }] } });
    b.ensureGstLedgers();
    const sale = (party, date, qty, rate) => {
      const v = { typeId: b.vtypeByName('Sales').id, date, mode: 'item', partyId: b.ledgerByName(party).id, allocLedgerId: b.ledgerByName('Sales').id,
        items: [{ itemId: b.itemByName('Widget').id, godownId: b.mainGodown().id, qty: qty * 1000, rate, amount: qty * rate, dir: 'out' }] };
      v.entries = [{ ledgerId: v.partyId, amount: 0 }, { ledgerId: v.allocLedgerId, amount: -qty * rate }];
      const a = b.gstAutoTax(v); const t = b.gstTaxLedgers();
      for (const hd of ['IGST', 'CGST', 'SGST']) if (a.amounts[hd]) v.entries.push({ ledgerId: t[hd], amount: -a.amounts[hd] });
      v.entries[0].amount = -v.entries.slice(1).reduce((s, e) => s + e.amount, 0);
      return b.saveVoucher(v).id;
    };
    window.__ids = { s1: sale('Local Traders', '2026-11-25', 5, 100000), s2: sale('Mumbai Mart', '2026-11-27', 10, 1000000), s3: sale('Local Traders', '2026-11-28', 2, 100000) };
    return App.persist();
  });
  const ids = await ev(() => window.__ids);

  console.log('GST online settings');
  await k('Alt+Z'); await wait(120); await k('O'); await wait(250);
  check((await crumb()) === 'GST Online Settings', 'Alt+Z > GST Online Settings');
  await type('test'); await k('Enter');
  await toField('einvoice'); await k('Y'); await k('Enter'); await type('1-4-2026'); await k('Enter');
  await toField('ewb'); await k('Y');
  await page.keyboard.press('Control+A'); await wait(250);
  const st = await ev(() => App.books.gstOnlineSettings());
  check(st.provider === 'test' && st.einvoice && st.ewb && st.einvoiceFrom === '2026-04-01' && st.promptAfterSave, 'settings saved (test portal, e-invoice from 1-Apr-26, e-way bill)');
  await shot('80-online-settings');

  console.log('e-Invoice from the voucher');
  await ev(id => App.push(new VoucherScreen({ id })), ids.s1); await wait(300);
  await page.keyboard.press('Alt+I'); await wait(200);
  check(/e-Invoice: Sales No\. 1/.test(await page.textContent('#overlays')), 'Alt+I opens e-invoice actions');
  await k('G'); await wait(500);
  check((await toast()).includes('e-Invoice generated: IRN'), 'IRN generated through the test portal');
  check(await ev(id => /^[0-9a-f]{64}$/.test(App.books.voucher(id).einv.irn), ids.s1), 'IRN stored on the voucher');
  // change refused, narration allowed
  const r1 = await ev(id => { const b = App.books; try { b.saveVoucher(Object.assign({}, b.voucher(id), { date: '2026-11-26' })); return 'saved'; } catch (e) { return e.message; } }, ids.s1);
  check(/Only the narration can be changed/.test(r1), 'voucher with an IRN cannot be changed');
  await page.keyboard.press('Alt+P'); await wait(400);
  check((await crumb()) === 'Voucher Printing', 'Alt+P prints the invoice');
  const pr = await ev(() => { const box = document.querySelector('.inv-einv'); const q = document.querySelector('svg.inv-qr'); return { text: box ? box.textContent : '', modules: q ? +q.dataset.modules : 0 }; });
  check(/IRN/.test(pr.text) && /Ack No\./.test(pr.text) && /TEST PORTAL/.test(pr.text), 'printed e-invoice shows IRN, Ack No. and the test-portal warning');
  check(pr.modules >= 50, 'signed QR code printed (' + pr.modules + ' modules)');
  await shot('81-einvoice-print');
  await k('Escape'); await wait(100); if (await dlg()) await k('Y'); await k('Escape'); await wait(150); if (await dlg()) await k('Y');

  console.log('Prompt after saving');
  await ev(id => App.push(new VoucherScreen({ id })), ids.s3); await wait(300);
  await page.keyboard.press('Control+A');
  for (let i = 0; i < 20; i++) { await wait(150); const d = await dlg(); if (d === 'e-Invoice') break; if (d === 'Accept?' || d === 'Negative Stock') await k('Y'); }
  check((await dlg()) === 'e-Invoice', 'after saving, the app offers to generate the e-invoice');
  await k('Y'); await wait(500);
  check(await ev(id => App.books.voucher(id).einv && App.books.voucher(id).einv.status === 'Generated', ids.s3), 'e-invoice generated after saving');

  console.log('e-Invoice report');
  while ((await crumb()) !== 'Gateway of LedgerKey') { await k('Escape'); await wait(80); if (await dlg()) await k('Y'); }
  await goTo('e-Invoice');
  let t = await table();
  check(/Pending \(1\)/.test(t) && /Generated \(2\)/.test(t), 'report: 1 pending, 2 generated');
  await shot('82-einvoice-report');
  await page.keyboard.press('Alt+G'); await wait(200); await k('Y'); await wait(600);
  check(/Generated: 1/.test(await dlgText()), 'Alt+G generates all pending');
  await k('Enter'); await wait(200);
  check(/Pending \(0\)/.test(await table()), 'nothing pending');
  // files mode: export JSON and import the IRP's answer
  await ev(() => { App.books.setGstOnline({ provider: 'files' }); GstOnline.gw.clear(); return App.persist(); });
  const extra = await ev(() => { const b = App.books; const v0 = b.voucher(window.__ids.s1); const v = Object.assign({}, v0, { id: null, number: 0, date: '2026-11-30' }); delete v.einv; return b.saveVoucher(v).id; });
  await ev(() => App.top().rebuild()); await wait(150);
  await page.keyboard.press('Control+E'); await wait(300);
  const saved = await ev(() => window.__lastSaved);
  const exported = saved ? JSON.parse(saved.content) : [];
  check(saved && /^e-Invoices /.test(saved.defaultName) && exported.length === 1 && exported[0].Version === '1.1' && exported[0].TranDtls.SupTyp === 'B2B', 'Ctrl+E exports INV-01 JSON for upload on the IRP');
  const docNo = exported[0] && exported[0].DocDtls.No;
  await ev(no => { window.__nextOpenFile = { name: 'irp-response.json', content: JSON.stringify([{ AckNo: 112699000000001, AckDt: '2026-11-30 11:00:00', Irn: 'f'.repeat(64), SignedQRCode: 'a.b.c', Status: 'ACT', DocDtls: { Typ: 'INV', No: no, Dt: '30/11/2026' } }]) }; }, docNo);
  await page.keyboard.press('Alt+M'); await wait(400);
  check(/IRNs recorded: 1/.test(await dlgText()), 'Alt+M imports the IRP response file');
  await k('Enter');
  check(await ev(id => App.books.voucher(id).einv.irn === 'f'.repeat(64), extra), 'IRN from the file recorded on the voucher');
  await ev(() => { App.books.setGstOnline({ provider: 'test' }); GstOnline.gw.clear(); return App.persist(); });

  console.log('e-Way bill');
  await k('Escape'); await wait(100);
  await goTo('e-Way Bill');
  t = await table();
  check(/Needed, not generated \(\d\)/.test(t) && /Transport details not entered/.test(t), 'e-way bill report lists vouchers needing one');
  check(await toRow(/Mumbai Mart/), 'select the inter-state sale');
  await page.keyboard.press('Alt+T'); await wait(250);
  check((await crumb()) === 'Transport Details', 'Alt+T: transport details');
  await type('450'); await k('Enter'); await type('road'); await k('Enter'); await type('GJ05AB1234'); await k('Enter');
  await page.keyboard.press('Control+A'); await wait(300);
  check(await ev(id => App.books.voucher(id).transport.distance === 450 && App.books.voucher(id).transport.vehicleNo === 'GJ05AB1234', ids.s2), 'transport details saved');
  await toRow(/Mumbai Mart/);
  await page.keyboard.press('Alt+W'); await wait(200); await k('G'); await wait(500);
  check(/e-Way bill \d{12} valid till/.test(await toast()), 'e-way bill generated with validity');
  const ewb = await ev(id => App.books.voucher(id).ewb, ids.s2);
  check(ewb && /T23:59:59\+05:30$/.test(ewb.validUpto), 'validity ends at midnight IST (' + (ewb && ewb.validUpto) + ')');
  check(/Active \(1\)/.test(await table()), 'report shows it as active');
  await shot('83-ewaybill');

  console.log('Notifications');
  await page.keyboard.press('Control+Alt+N'); await wait(300);
  check((await crumb()) === 'Notifications', 'Ctrl+Alt+N opens the notification centre');
  t = await table();
  check(/GSTR-1 Oct 2026 is overdue/.test(t) && /GSTR-1 Nov 2026 due in 10 days/.test(t), 'overdue and upcoming returns listed');
  check((await page.textContent('#tb-notif')).trim().length > 0, 'title bar shows a notification count');
  await shot('84-notifications');
  await k('Escape');

  console.log('GSTR-1 online');
  await goTo('GSTR-1');
  await ev(() => { App.top().period = { from: '2026-11-01', to: '2026-11-30' }; App.top().rebuild(); }); await wait(150);
  await page.keyboard.press('Alt+V'); await wait(200);
  check(/services\.gst\.gov\.in/.test(await ev(() => window.__openedUrl || '')), 'Alt+V opens the GST portal');
  await page.keyboard.press('Alt+J'); await wait(400);
  check((await toast()).includes('GSTR-1 uploaded'), 'Alt+J uploads GSTR-1 (test portal)');
  await page.keyboard.press('Alt+F'); await wait(200); await prompt('123456'); await wait(300);
  check(/GSTR-1 filed\. ARN AA24/.test(await toast()), 'Alt+F files with OTP and returns an ARN');
  check(/GSTR-1 112026: Filed \(ARN AA24/.test(await page.textContent('.rep-sub')), 'filing status on the GSTR-1 screen');
  await k('Escape');

  console.log('GSTR-2B reconciliation and IMS');
  await ev(() => { const b = App.books; const v = { typeId: b.vtypeByName('Purchase').id, date: '2026-11-03', ref: 'KS/101', mode: 'item', partyId: b.ledgerByName('Karnataka Supplies').id, allocLedgerId: b.ledgerByName('Purchases').id,
    items: [{ itemId: b.itemByName('Widget').id, godownId: b.mainGodown().id, qty: 10000, rate: 50000, amount: 500000, dir: 'in' }] };
    v.entries = [{ ledgerId: v.partyId, amount: -590000 }, { ledgerId: v.allocLedgerId, amount: 500000 }, { ledgerId: b.gstTaxLedgers().IGST, amount: 90000 }]; b.saveVoucher(v); return App.persist(); });
  await k('Alt+Z'); await wait(120); await k('R'); await wait(300);
  await ev(() => { App.top().period = { from: '2026-11-01', to: '2026-11-30' }; App.top().rebuild(); }); await wait(150);
  check(/not imported/.test(await page.textContent('.rep-sub')), 'asks for the GSTR-2B file');
  await ev(() => { window.__nextOpenFile = { name: 'GSTR2B.json', content: JSON.stringify({ data: { gstin: '24AAACL1234A1ZF', rtnprd: '112026', docdata: { b2b: [{ ctin: '29AAFCM4321C1ZT', trdnm: 'Karnataka Supplies', inv: [
    { inum: 'KS/101', dt: '03-11-2026', val: 5900, pos: '24', rev: 'N', itcavl: 'Y', txval: 5000, igst: 900 }, { inum: 'KS/777', dt: '18-11-2026', val: 1180, pos: '24', rev: 'N', itcavl: 'Y', txval: 1000, igst: 180 }] }] } } }) }; });
  await page.keyboard.press('Alt+M'); await wait(400);
  check(/Matched 1 .* In 2B only 1/.test(await page.textContent('.rep-sub')), 'imported: one matched, one only in 2B');
  check(await toRow(/KS\/777/), 'select the supplier invoice not in the books');
  await k('R'); await wait(250);
  check(/Rejected$/.test(await ev(() => App.top().curRow().cells.join(' | '))) || /KS\/777.*Rejected/.test(await table()), 'R marks it Rejected in IMS');
  await shot('85-gstr2b');
  await k('Escape');

  console.log('MSME supplier and payables');
  while ((await crumb()) !== 'Gateway of LedgerKey') { await k('Escape'); await wait(80); if (await dlg()) await k('Y'); }
  await k('C', 'L'); await wait(200);
  await type('Micro Parts'); await k('Enter'); await toField('group'); await type('sundry cred'); await k('Enter');
  await toField('msmeType'); await type('micro'); await k('Enter');
  await toField('udyam'); await type('UDYAM-GJ-01-0001234'); await k('Enter'); await type('manuf'); await k('Enter');
  await page.keyboard.press('Control+A'); await wait(250);
  check(await ev(() => { const l = App.books.ledgerByName('Micro Parts'); return l && l.msmeType === 'Micro' && l.udyam === 'UDYAM-GJ-01-0001234' && l.msmeActivity === 'Manufacturing'; }), 'supplier ledger saved with MSME details');
  await k('Escape'); await wait(100); if (await dlg()) await k('Y'); await k('Escape'); await wait(100);
  await ev(() => { const b = App.books; const m = b.ledgerByName('Micro Parts').id; b.saveVoucher({ typeId: b.vtypeByName('Journal').id, date: '2026-11-01', entries: [{ ledgerId: b.ledgerByName('Purchases').id, amount: 250000 }, { ledgerId: m, amount: -250000 }] }); return App.persist(); });
  await goTo('MSME Payables');
  t = await table();
  check(/Micro Parts/.test(t) && /Overdue by 15 days/.test(t), 'MSME payables: bill overdue after 15 days');
  check(/Section 37\(2\)\(g\), Income-tax Act 2025/.test(await page.textContent('.rep-sub')), 'section named for tax year 2026-27');
  await k('Escape');

  console.log('GSTR-9');
  await goTo('GSTR-9');
  t = await table();
  check(/4B Supplies to registered persons \(B2B\)/.test(t) && /6B Inputs/.test(t), 'GSTR-9 tables from the books');
  await page.keyboard.press('Control+E'); await wait(300);
  const j9 = await ev(() => JSON.parse(window.__lastSaved.content));
  check(j9.fp === '032027' && j9.table4.b2b.txval > 0, 'draft GSTR-9 JSON exported');
  await k('Escape');

  console.log('Offline queue');
  const vq = await ev(() => { const b = App.books; const v0 = b.voucher(window.__ids.s1); const v = Object.assign({}, v0, { id: null, number: 0, date: '2026-12-01' }); delete v.einv; const id = b.saveVoucher(v).id; App.persist(); return id; });
  await ev(() => { GstOnline.gateway().provider.offline = true; });
  await ev(id => App.push(new VoucherScreen({ id })), vq); await wait(300);
  await page.keyboard.press('Alt+I'); await wait(150); await k('G'); await wait(400);
  check(/queued/.test(await toast()), 'no connection: the request is queued');
  await k('Escape'); await wait(100); if (await dlg()) await k('Y');
  await goTo('GST Online Log');
  check(/Waiting \(try 1/.test(await table()), 'online log shows the waiting request');
  await ev(() => { GstOnline.gateway().provider.offline = false; });
  await page.keyboard.press('Alt+R'); await wait(500);
  check(/Sent 1/.test(await toast()), 'Alt+R sends the queued request');
  check(await ev(id => App.books.voucher(id).einv && App.books.voucher(id).einv.status === 'Generated', vq), 'IRN recorded after the retry');
  check(await ev(() => App.books.d.gstOnline.calls.length >= 8), 'every call is in the log');
} catch (e) { failed++; console.log('  FAIL (exception) ' + e.stack); await shot('e2e-gst-online-error'); }
check(errs.length === 0, 'no console errors ' + (errs.length ? JSON.stringify(errs.slice(0, 5)) : ''));
console.log('\n' + passed + ' passed, ' + failed + ' failed');
await browser.close();
process.exit(failed ? 1 : 0);
