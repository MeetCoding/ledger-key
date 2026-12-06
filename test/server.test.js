/* Server mode: replication, locks, security, encryption, discovery and a 25-user load test. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/banking.js');
require('../renderer/share.js');
require('../renderer/security.js');
const RemoteClient = require('../renderer/remote.js');
const { LKServer, discover } = require('../server/lk-server.js');

function companyData(name) {
  const b = new LK.Books(LK.newCompanyData({ name, fyStart: '2026-04-01', booksFrom: '2026-04-01' }));
  const G = n => b.groupByName(n).id;
  b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') });
  b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses') });
  for (let i = 1; i <= 30; i++) b.createLedger({ name: 'Party ' + i, groupId: G('Sundry Debtors') });
  b.setFeatures({ editLog: true });
  return b;
}
async function startServer(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-srv-'));
  for (const [id, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, id + '.lkc'), text);
  const s = new LKServer({ dataDir: dir, port: 0, discovery: false });
  await s.start();
  return { s, dir, url: 'ws://127.0.0.1:' + s.port };
}
async function client(url, machine) { const c = new RemoteClient({ url, machine }); await c.connect(); return c; }
const fingerprint = d => LK.sha256(LK.canon(d));
const sale = (b, party, amt, date) => b.saveVoucher({ typeId: b.vtypeByName('Sales').id, date: date || '2026-05-01',
  entries: [{ ledgerId: b.ledgerByName(party).id, amount: amt }, { ledgerId: b.ledgerByName('Sales').id, amount: -amt }] });
const until = async (cond, ms) => { const end = Date.now() + (ms || 3000); while (!cond()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 10)); } };

test('changes replicate to every user and match the server', async () => {
  const { s, url } = await startServer({ acme: JSON.stringify(companyData('Acme').d) });
  const a = await client(url, 'PC-A'), b = await client(url, 'PC-B');
  assert.deepEqual((await a.list()).map(x => x.name), ['Acme']);
  const A = await a.open('acme'), B = await b.open('acme');
  const v = sale(A.books, 'Party 1', 1000);
  await a.settle(A);
  await until(() => B.rev === A.rev);
  const bv = B.books.voucher(v.id);
  assert.equal(bv.entries[0].amount, 1000);
  assert.equal(bv.createdAt, v.createdAt);
  B.books.alterLedger(B.books.ledgerByName('Rent').id, { name: 'Office Rent' });
  await b.settle(B); await until(() => A.rev === B.rev);
  assert.ok(A.books.ledgerByName('Office Rent'));
  const srv = s.cos.get('acme');
  assert.equal(fingerprint(A.books.d), fingerprint(srv.books.d));
  assert.equal(fingerprint(B.books.d), fingerprint(srv.books.d));
  assert.deepEqual(srv.books.verifyEditLog().issues, []);
  const log = srv.books.editLogFor(v.id); assert.equal(log[0].machine, 'PC-A');
  await s.flush(srv);
  const saved = JSON.parse(fs.readFileSync(srv.file, 'utf8'));
  assert.equal(saved.vouchers.length, 1);
  a.close(); b.close(); await s.stop();
});

test('every change is saved to disk, not only the first (regression)', async () => {
  const { s, url } = await startServer({ acme: JSON.stringify(companyData('Acme').d) });
  const a = await client(url, 'PC-A'); const A = await a.open('acme');
  for (let i = 1; i <= 5; i++) { sale(A.books, 'Party ' + i, 100 * i); await a.settle(A); }
  A.books.alterLedger(A.books.ledgerByName('Rent').id, { name: 'Office Rent' }); await a.settle(A);
  const srv = s.cos.get('acme'); await s.flush(srv);
  const saved = JSON.parse(fs.readFileSync(srv.file, 'utf8'));
  assert.equal(saved.vouchers.length, 5);
  assert.ok(saved.ledgers.some(l => l.name === 'Office Rent'));
  assert.equal(fingerprint(saved), fingerprint(srv.books.d));
  sale(A.books, 'Party 6', 600); await a.settle(A);
  a.close(); await s.stop(); // stopping saves the last change too
  assert.equal(JSON.parse(fs.readFileSync(srv.file, 'utf8')).vouchers.length, 6);
});

test('voucher locks and conflict messages', async () => {
  const base = companyData('Locks'); sale(base, 'Party 2', 500);
  const vid = base.d.vouchers[0].id;
  const { s, url } = await startServer({ locks: JSON.stringify(base.d) });
  const a = await client(url, 'PC-A'), b = await client(url, 'PC-B');
  const A = await a.open('locks'), B = await b.open('locks');
  await a.lock('locks', vid);
  await assert.rejects(b.lock('locks', vid), /being altered by Owner on PC-A/);
  const events = []; b.onEvent = e => events.push(e);
  const old = B.books.voucher(vid);
  B.books.saveVoucher(Object.assign({}, old, { narration: 'B tried' }));      // applied locally, refused by the server
  await b.settle(B);
  assert.ok(events.some(e => e.event === 'rejected' && /being altered/.test(e.error)));
  assert.equal(B.books.voucher(vid).narration, '');                          // B was put back in step with the server
  await a.unlock('locks', vid);
  await b.lock('locks', vid);                                                 // free now
  a.close(); await new Promise(r => setTimeout(r, 50));
  await b.unlock('locks', vid);
  b.close(); await s.stop();
});

test('security over the server: login required, permissions checked by the server', async () => {
  const base = companyData('Secure');
  await base.enableSecurity({ name: 'admin', password: 'Admin1234' });
  await base.saveUser({ name: 'auditor', roleId: 'role-auditor', password: 'Audit1234', mustChange: false });
  const { s, url } = await startServer({ secure: JSON.stringify(base.d) });
  const a = await client(url, 'PC-A');
  await assert.rejects(a.open('secure'), /security control/);
  await assert.rejects(a.open('secure', { user: 'auditor', userPassword: 'bad' }), /Invalid user name or password/);
  const A = await a.open('secure', { user: 'auditor', userPassword: 'Audit1234' });
  assert.equal(A.books.session.user, 'auditor');
  assert.throws(() => sale(A.books, 'Party 1', 100), /Access denied/);           // refused locally …
  const r = await a.request('op', { id: 'secure', method: 'saveVoucher', now: new Date().toISOString(), baseRev: A.rev,
    args: [{ typeId: A.books.vtypeByName('Sales').id, date: '2026-05-01', entries: [{ ledgerId: A.books.ledgerByName('Party 1').id, amount: 1 }, { ledgerId: A.books.ledgerByName('Sales').id, amount: -1 }] }] }).catch(e => e);
  assert.match(r.message, /Access denied/);                                        // … and by the server for a tampered client
  const hist = s.cos.get('secure').books.d.security.logins;
  assert.ok(hist.some(h => h.user === 'auditor' && h.ok && h.machine === 'PC-A'));
  assert.ok(hist.some(h => h.user === 'auditor' && !h.ok));
  const b = await client(url, 'PC-B');
  const B = await b.open('secure', { user: 'admin', userPassword: 'Admin1234' });
  await B.books.saveUser({ name: 'clerk', roleId: 'role-dataentry', password: 'Clerk1234' });   // server-only change
  await until(() => A.books.secUserByName('clerk'));
  assert.equal(fingerprint(A.books.d), fingerprint(s.cos.get('secure').books.d));
  a.close(); b.close(); await s.stop();
});

test('encrypted company: password needed, file stays encrypted', async () => {
  const base = companyData('Vault Co');
  const vk = await LK.vaultKey('Vault#123');
  const { s, url } = await startServer({ vault: await LK.encryptCompany(JSON.stringify(base.d), vk) });
  const a = await client(url, 'PC-A');
  const list = await a.list(); assert.equal(list[0].encrypted, true); assert.equal(list[0].name, 'Vault Co');
  await assert.rejects(a.open('vault'), /encrypted/);
  await assert.rejects(a.open('vault', { password: 'nope' }), /Incorrect password/);
  const A = await a.open('vault', { password: 'Vault#123' });
  sale(A.books, 'Party 3', 777); await a.settle(A);
  const b = await client(url, 'PC-B');
  await assert.rejects(b.open('vault', { password: 'wrong' }), /Incorrect password/);
  const co = s.cos.get('vault'); await s.flush(co);
  const text = fs.readFileSync(co.file, 'utf8');
  assert.ok(LK.isEncrypted(text) && !text.includes('Party 3'));
  assert.equal(JSON.parse((await LK.decryptCompany(text, 'Vault#123')).json).vouchers.length, 1);
  a.close(); b.close(); await s.stop();
});

test('e-invoice recorded on one computer replicates to the others', async () => {
  const base = new LK.Books(LK.newCompanyData({ name: 'GST Net', fyStart: '2026-04-01', state: 'Gujarat', address: 'Ring Road\nSurat', pincode: '395003' }));
  base.setCompanyGst({ gstin: '24AAACL1234A1ZF' }); const t = base.ensureGstLedgers();
  const sl = base.createLedger({ name: 'Sales', groupId: base.groupByName('Sales Accounts').id, gst: { taxability: 'Taxable', rate: 1800, hsn: '998311', type: 'Services' } });
  const p = base.createLedger({ name: 'Buyer', groupId: base.groupByName('Sundry Debtors').id, state: 'Gujarat', regType: 'Regular', pincode: '380001', address: 'MG Road\nAhmedabad', gstin: '24AABCS9876B1Z' + LK.gstinCheckChar('24AABCS9876B1Z') });
  const v = base.saveVoucher({ typeId: base.vtypeByName('Sales').id, date: '2026-11-28', partyId: p.id, mode: 'single', entries: [{ ledgerId: p.id, amount: 118000 }, { ledgerId: sl.id, amount: -100000 }, { ledgerId: t.CGST, amount: -9000 }, { ledgerId: t.SGST, amount: -9000 }] });
  base.setGstOnline({ einvoice: true, provider: 'test' });
  const { s, url } = await startServer({ gstnet: JSON.stringify(base.d) });
  const a = await client(url, 'PC-A'), b = await client(url, 'PC-B');
  const A = await a.open('gstnet'), B = await b.open('gstnet');
  const gw = new LK.GstGateway(A.books, new LK.TestPortal(), { now: () => '2026-12-01T06:00:00.000Z' });
  await gw.generateIrn(v.id); await a.settle(A);
  await until(() => B.rev === A.rev && !B.resyncing);
  assert.equal(B.books.voucher(v.id).einv.irn, A.books.voucher(v.id).einv.irn);
  assert.equal(fingerprint(B.books.d), fingerprint(s.cos.get('gstnet').books.d));
  assert.throws(() => B.books.deleteVoucher(v.id), /Cancel the e-invoice/);
  a.close(); b.close(); await s.stop();
});

test('discovery finds the server on the network', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-disc-'));
  const s = new LKServer({ dataDir: dir, port: 0, name: 'Test Office' });
  await s.start();
  const found = await discover(800);
  assert.ok(found.some(f => f.name === 'Test Office' && f.port === s.port), JSON.stringify(found));
  await s.stop();
});

test('load: 25 users enter 40 vouchers each at the same time', { timeout: 120000 }, async () => {
  const { s, url } = await startServer({ load: JSON.stringify(companyData('Load Co').d) });
  const N = 25, PER = 40;
  const clients = await Promise.all(Array.from({ length: N }, (_, i) => client(url, 'PC-' + (i + 1))));
  const cos = await Promise.all(clients.map(c => c.open('load')));
  const lat = [];
  const t0 = Date.now();
  await Promise.all(cos.map(async (co, i) => {
    for (let k = 0; k < PER; k++) {
      const t = Date.now();
      sale(co.books, 'Party ' + ((i % 30) + 1), 100 + k, '2026-0' + (4 + (k % 5)) + '-1' + (k % 9));
      await co.client.settle(co);
      lat.push(Date.now() - t);
    }
  }));
  const ms = Date.now() - t0;
  const srv = s.cos.get('load');
  await Promise.all(cos.map(co => until(() => co.rev === srv.rev && !co.inflight && !co.resyncing, 20000)));
  assert.equal(srv.books.d.vouchers.length, N * PER);
  const fp = fingerprint(srv.books.d);
  for (const co of cos) assert.equal(fingerprint(co.books.d), fp);
  assert.deepEqual(srv.books.verifyEditLog().issues, []);
  // numbering is continuous per date order, no duplicates
  const nums = srv.books.d.vouchers.map(v => v.number).sort((a, b) => a - b);
  assert.deepEqual(nums, Array.from({ length: N * PER }, (_, i) => i + 1));
  lat.sort((a, b) => a - b);
  const p95 = lat[Math.floor(lat.length * 0.95)];
  console.log('# load: ' + N * PER + ' vouchers from ' + N + ' users in ' + ms + ' ms; p50 ' + lat[lat.length >> 1] + ' ms, p95 ' + p95 + ' ms per save');
  assert.ok(p95 < 2000, 'p95 ' + p95);
  await s.flush(srv);
  clients.forEach(c => c.close()); await s.stop();
});
