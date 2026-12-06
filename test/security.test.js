const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/security.js');
const Q = 1000;

function setup() {
  const b = new LK.Books(LK.newCompanyData({ name: 'Secure Traders', fyStart: '2025-04-01', booksFrom: '2025-04-01' }));
  const G = n => b.groupByName(n).id;
  const L = {
    cash: b.ledgerByName('Cash').id,
    capital: b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -10000000 }).id,
    bank: b.createLedger({ name: 'Bank', groupId: G('Bank Accounts'), opening: 10000000 }).id,
    sales: b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id,
    rent: b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses') }).id,
    ravi: b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors') }).id
  };
  const T = n => b.vtypeByName(n).id;
  const sale = (date, amt) => b.saveVoucher({ typeId: T('Sales'), date, entries: [{ ledgerId: L.ravi, amount: amt }, { ledgerId: L.sales, amount: -amt }] });
  const pay = (date, amt) => b.saveVoucher({ typeId: T('Payment'), date, entries: [{ ledgerId: L.rent, amount: amt }, { ledgerId: L.cash, amount: -amt }] });
  return { b, L, T, G, sale, pay };
}

test('sha256 matches Node crypto', () => {
  for (const s of ['', 'abc', 'LedgerKey ₹ हिन्दी', 'x'.repeat(1000)]) assert.equal(LK.sha256(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
});

test('password hashing and policy', async () => {
  const h = await LK.hashPassword('Secret123');
  assert.equal(h.hash.length, 64);
  assert.ok(await LK.verifyPassword('Secret123', h));
  assert.ok(!(await LK.verifyPassword('secret123', h)));
  assert.deepEqual(LK.checkPassword('abc', LK.DEFAULT_POLICY), ['at least 8 characters', 'a digit']);
  assert.deepEqual(LK.checkPassword('abcdefgh1', LK.DEFAULT_POLICY), []);
  assert.deepEqual(LK.checkPassword('abcdefgh1', Object.assign({}, LK.DEFAULT_POLICY, { symbols: true })), ['a symbol']);
});

test('role rules: most specific wins, deny wins ties, admin always allowed', () => {
  const role = { defaultAllow: false, rules: [
    { effect: 'allow', action: '*', object: 'voucher', target: '*' },
    { effect: 'deny', action: 'delete', object: 'voucher', target: '*' },
    { effect: 'allow', action: 'delete', object: 'voucher', target: 'Journal' },
    { effect: 'allow', action: 'view', object: 'report', target: 'Day Book' },
    { effect: 'deny', action: 'view', object: 'report', target: 'Day Book' }] };
  assert.equal(LK.evalRole(role, 'create', 'voucher', ['Sales']), true);
  assert.equal(LK.evalRole(role, 'delete', 'voucher', ['Sales']), false);
  assert.equal(LK.evalRole(role, 'delete', 'voucher', ['Journal']), true);
  assert.equal(LK.evalRole(role, 'view', 'report', ['Day Book']), false);
  assert.equal(LK.evalRole(role, 'view', 'report', ['Balance Sheet']), false);
  assert.equal(LK.evalRole({ admin: true, rules: [{ effect: 'deny', action: '*', object: '*', target: '*' }] }, 'delete', 'voucher', ['Sales']), true);
});

test('users, login, lock-out and login history', async () => {
  const { b } = setup();
  await assert.rejects(b.enableSecurity({ name: 'admin', password: 'short' }), /Password needs/);
  await b.enableSecurity({ name: 'admin', password: 'Admin1234' });
  assert.ok(b.isAdmin());
  const clerk = await b.saveUser({ name: 'clerk', roleId: 'role-dataentry', password: 'Clerk1234' });
  assert.equal(clerk.mustChange, true);
  await assert.rejects(b.saveUser({ name: 'CLERK', roleId: 'role-auditor', password: 'Other1234' }), /already exists/);
  b.logout();
  await assert.rejects(b.login('clerk', 'nope'), /Invalid user name or password/);
  const r = await b.login('clerk', 'Clerk1234', 'PC-2');
  assert.equal(r.mustChange, true);
  assert.equal(b.session.user, 'clerk');
  assert.equal(b.isAdmin(), false);
  await assert.rejects(b.saveUser({ name: 'x', roleId: 'role-owner', password: 'Xyzabc123' }), /Only an administrator/);
  await b.changePassword('Clerk1234', 'NewClerk99');
  assert.equal(b.secUserByName('clerk').mustChange, false);
  b.logout();
  for (let i = 0; i < 5; i++) await assert.rejects(b.login('clerk', 'wrong'), /Invalid/);
  await assert.rejects(b.login('clerk', 'NewClerk99'), /locked/);
  const hist = b.d.security.logins;
  assert.ok(hist.some(h => h.ok && h.user === 'clerk' && h.machine === 'PC-2'));
  assert.ok(hist.filter(h => !h.ok).length >= 6);
});

test('permissions are enforced by the engine', async () => {
  const { b, L, T, G, sale, pay } = setup();
  await b.enableSecurity({ name: 'admin', password: 'Admin1234' });
  await b.saveUser({ name: 'clerk', roleId: 'role-dataentry', password: 'Clerk1234', mustChange: false });
  await b.saveUser({ name: 'auditor', roleId: 'role-auditor', password: 'Audit1234', mustChange: false });
  b.clock = () => '2025-06-10T10:00:00.000Z';
  const v = sale('2025-06-09', 100000);
  b.logout(); await b.login('clerk', 'Clerk1234');
  const v2 = sale('2025-06-10', 5000);                       // data entry may create
  assert.throws(() => b.deleteVoucher(v2.id), /Access denied/);
  assert.throws(() => b.saveVoucher(Object.assign({}, v, { narration: 'x' })), /Access denied: your role cannot alter/);
  assert.throws(() => sale('2025-06-01', 100), /back-dated limit 3 days/);   // more than 3 days back
  b.createLedger({ name: 'New Party', groupId: G('Sundry Debtors') });       // allowed by rule
  assert.throws(() => b.createGroup({ name: 'X', parentId: G('Sundry Debtors') }), /Access denied/);
  assert.ok(b.can('view', 'report', 'Day Book'));
  assert.ok(!b.can('view', 'report', 'Balance Sheet'));
  b.logout(); await b.login('auditor', 'Audit1234');
  assert.throws(() => pay('2025-06-10', 100), /Access denied/);
  assert.ok(b.can('view', 'report', 'Balance Sheet') && b.can('export', 'report', 'GST Reports'));
  b.logout();
  assert.throws(() => pay('2025-06-10', 100), /Log in to this company first/);
});

test('period lock with named administrator override', async () => {
  const { b, sale } = setup();
  await b.enableSecurity({ name: 'admin', password: 'Admin1234' });
  await b.saveUser({ name: 'acct', roleId: 'role-accountant', password: 'Acct12345', mustChange: false });
  b.clock = () => '2025-08-01T10:00:00.000Z';
  const old = sale('2025-05-15', 1000);
  b.setPeriodLock('2025-06-30');
  b.logout(); await b.login('acct', 'Acct12345', 'PC-9');
  assert.throws(() => b.setPeriodLock(null), /Only an administrator/);
  assert.throws(() => sale('2025-06-30', 500), /locked/);
  assert.throws(() => b.cancelVoucher(old.id), /locked/);
  assert.throws(() => b.saveVoucher(Object.assign({}, old, { date: '2025-07-05' })), /locked/); // moving out of the locked period
  sale('2025-07-01', 500);
  await assert.rejects(b.overridePeriodLock('acct', 'Acct12345', 'fix'), /Only an administrator/);
  await assert.rejects(b.overridePeriodLock('admin', 'Admin1234', ''), /reason/);
  b.d.features.editLog = true;
  await b.overridePeriodLock('admin', 'Admin1234', 'Auditor adjustment');
  const fixed = b.saveVoucher(Object.assign({}, old, { narration: 'corrected' }));
  const e = b.editLogFor(fixed.id).pop();
  assert.equal(e.override, 'admin');
  assert.equal(e.user, 'acct');
  b.clock = () => '2025-08-01T10:20:00.000Z'; // override expired after 15 minutes
  assert.throws(() => b.cancelVoucher(old.id), /locked/);
});

test('Edit Log: field-level diffs, snapshots of deleted vouchers, cannot be switched off, hash chain', () => {
  const { b, L, T, sale } = setup();
  b.session = { user: 'Meera', machine: 'ACC-01' };
  b.setFeatures({ editLog: true });
  assert.throws(() => b.setFeatures({ editLog: false }), /cannot be switched off/);
  const v = sale('2025-05-01', 100000);
  b.saveVoucher({ id: v.id, typeId: v.typeId, date: '2025-05-02', narration: 'Bill 7', entries: [{ ledgerId: L.ravi, amount: 120000 }, { ledgerId: L.sales, amount: -120000 }] });
  b.alterLedger(L.rent, { name: 'Office Rent' });
  b.deleteVoucher(v.id);
  const log = b.editLogFor(v.id);
  assert.deepEqual(log.map(e => e.action), ['Created', 'Altered', 'Deleted']);
  assert.equal(log[0].user, 'Meera'); assert.equal(log[0].machine, 'ACC-01');
  assert.ok(log[0].snapshot && log[0].snapshot.entries.length === 2);
  const ch = log[1].changes.map(c => b.describeChange('Voucher', c));
  assert.deepEqual(ch.find(c => c.field === 'Date'), { field: 'Date', from: '1-May-25', to: '2-May-25' });
  assert.ok(ch.some(c => c.field === 'Narration' && c.to === 'Bill 7'));
  assert.ok(ch.some(c => c.field === 'Entry 1 › Amount' && /1,000\.00 Dr/.test(c.from) && /1,200\.00 Dr/.test(c.to)));
  assert.equal(b.deletedVouchers().length, 1);
  assert.equal(b.deletedVouchers()[0].voucher.narration, 'Bill 7');
  const led = b.editLogFor(L.rent).pop();
  assert.deepEqual(b.describeChange('Ledger', led.changes[0]), { field: 'Name', from: 'Rent', to: 'Office Rent' });
  assert.deepEqual(b.verifyEditLog().issues, []);
  assert.ok(b.verifyEditLog().sealed >= 5);
  // tampering is detected
  const copy = new LK.Books(JSON.parse(JSON.stringify(b.d)));
  copy.d.editLog.find(e => e.action === 'Deleted').user = 'Someone else';
  assert.match(copy.verifyEditLog().issues.join(' '), /changed after it was recorded/);
  const copy2 = new LK.Books(JSON.parse(JSON.stringify(b.d)));
  const i = copy2.d.editLog.findIndex(e => e.kind === 'Ledger' && e.action === 'Altered'); copy2.d.editLog.splice(i, 1);
  assert.match(copy2.verifyEditLog().issues.join(' '), /removed or reordered/);
  const copy3 = new LK.Books(JSON.parse(JSON.stringify(b.d))); copy3.d.features.editLog = false;
  assert.match(copy3.verifyEditLog().issues.join(' '), /switched off outside/);
  const q = b.editLogQuery({ kind: 'Voucher', action: 'Deleted' });
  assert.equal(q.length, 1);
  assert.equal(b.editLogQuery({ user: 'meera', text: 'office' }).length, 1);
});

test('company encryption round trip; wrong password refused', async () => {
  const { b, sale } = setup();
  sale('2025-05-01', 4200);
  const json = JSON.stringify(b.d);
  const vk = await LK.vaultKey('Vault#2026');
  const enc = await LK.encryptCompany(json, vk);
  assert.ok(LK.isEncrypted(enc));
  assert.ok(!enc.includes('Ravi Stores'));
  assert.deepEqual(LK.encryptedInfo(enc), { name: 'Secure Traders', fyStart: '2025-04-01', encrypted: true });
  const out = await LK.decryptCompany(enc, 'Vault#2026');
  assert.equal(out.json, json);
  const again = await LK.encryptCompany(json, out.vk);       // re-save with the cached key
  assert.notEqual(again, enc);                                // new IV every save
  assert.equal((await LK.decryptCompany(again, 'Vault#2026')).json, json);
  await assert.rejects(LK.decryptCompany(enc, 'vault#2026'), /Incorrect password/);
});

test('split company by financial year carries balances, profit and stock forward', () => {
  const { b, L, T, G, sale, pay } = setup();
  b.d.features.maintainInventory = true; b.d.features.integrateInventory = true;
  const nos = b.createUnit({ symbol: 'Nos', decimals: 0 });
  const purch = b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id;
  const pen = b.createItem({ name: 'Pen', unitId: nos.id, opening: [{ qty: 10 * Q, rate: 1000 }] });
  b.alterLedger(L.capital, { opening: -10010000 }); // capital includes the opening stock of 100.00
  assert.equal(b.openingDifference(), 0);
  const main = b.mainGodown().id;
  b.saveVoucher({ typeId: T('Purchase'), date: '2025-05-01', mode: 'item', partyId: L.cash, entries: [{ ledgerId: purch, amount: 20000 }, { ledgerId: L.cash, amount: -20000 }],
    items: [{ itemId: pen.id, godownId: main, qty: 20 * Q, rate: 1000, amount: 20000, dir: 'in' }] });
  b.saveVoucher({ typeId: T('Sales'), date: '2025-06-01', mode: 'item', partyId: L.ravi, entries: [{ ledgerId: L.ravi, amount: 37500 }, { ledgerId: L.sales, amount: -37500 }],
    items: [{ itemId: pen.id, godownId: main, qty: 25 * Q, rate: 1500, amount: 37500, dir: 'out' }] });
  pay('2025-07-01', 5000);
  sale('2026-04-10', 9999);
  assert.throws(() => LK.splitCompany(b.d, '2026-05-01'), /first day of a financial year/);
  const { first, second } = LK.splitCompany(b.d, '2026-04-01');
  assert.equal(first.vouchers.length, 3); assert.equal(second.vouchers.length, 1);
  const s = new LK.Books(second);
  assert.equal(s.company.booksFrom, '2026-04-01');
  assert.equal(s.openingDifference(), 0);
  const pnl = s.d.ledgers.find(l => l.isPnL);
  // profit = sales 375 - purchase 200 + closing stock 50 - opening stock 100 - rent 50 = 75.00 (credit)
  assert.equal(pnl.opening, -7500);
  assert.equal(s.ledger(L.ravi).opening, 37500);
  assert.equal(s.ledger(L.sales).opening, 0);
  assert.equal(s.item(pen.id).opening.reduce((t, o) => t + o.qty, 0), 5 * Q);
  const before = b.balanceSheet('2025-04-01', '2026-03-31');
  const after = s.balanceSheet('2026-04-01', '2026-04-01');
  const tot = bs => bs.assets.reduce((t, r) => t + r.amount, 0);
  assert.equal(tot(after), tot(before));                     // opening position of the new year = closing position of the old
  const f = new LK.Books(first);
  assert.equal(tot(f.balanceSheet('2025-04-01', '2026-03-31')), tot(before));
});

test('group company consolidates members and is read-only', () => {
  const A = setup(); const Bc = setup();
  A.b.company.name = 'Alpha'; Bc.b.company.name = 'Beta';
  A.sale('2025-05-01', 100000); Bc.sale('2025-05-02', 50000);
  Bc.b.createLedger({ name: 'Beta Only', groupId: Bc.G('Sundry Creditors'), opening: -2500 });
  const { data } = LK.consolidate('Alpha Group', [A.b.d, Bc.b.d]);
  const g = new LK.Books(data);
  assert.deepEqual(g.d.groupOf, ['Alpha', 'Beta']);
  assert.equal(g.d.vouchers.length, 2);
  const bal = g.balances('2025-04-01', '2026-03-31');
  assert.equal(bal.get(g.ledgerByName('Sales').id).cr, 150000);
  assert.equal(g.ledgerByName('Capital').opening, -20000000);
  assert.ok(g.ledgerByName('Beta Only'));
  assert.throws(() => g.createLedger({ name: 'Z', groupId: g.groupByName('Sundry Debtors').id }), /read-only/);
  assert.throws(() => LK.consolidate('x', [A.b.d]), /at least two/);
});

test('mutator list covers the audited methods', () => {
  for (const m of ['saveVoucher', 'deleteVoucher', 'createLedger', 'createItem', 'setFeatures', 'saveUser', 'setPeriodLock']) assert.ok(LK.MUTATORS.includes(m), m);
  assert.ok(LK.Books.prototype.saveVoucher.__audited);
});
