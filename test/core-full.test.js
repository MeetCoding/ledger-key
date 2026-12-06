// Exhaustive engine tests for core.js: helpers, masters, vouchers, numbering, reports, invariants (randomised), repair, XML.
const test = require('node:test');
const assert = require('node:assert/strict');
const LK = require('../renderer/core.js');
const R = n => Math.round(n * 100);

function fresh(opts) { return new LK.Books(LK.newCompanyData(Object.assign({ name: 'Core Co', fyStart: '2026-04-01' }, opts || {}))); }

test('money: expressions, rounding, Indian grouping, Dr/Cr', () => {
  assert.equal(LK.parseAmount('₹1,250.50'), 125050, 'a currency symbol typed with Alt+4 is ignored');
  assert.equal(LK.parseAmount('Rs. 100'), 10000); assert.equal(LK.parseAmount('INR 5*2'), 1000); assert.equal(LK.parseAmount('₹'), null);
  assert.equal(LK.parseAmount('1,200'), 120000);
  assert.equal(LK.parseAmount('100*3+50'), 35000);
  assert.equal(LK.parseAmount('(10+5)*2'), 3000);
  assert.equal(LK.parseAmount('-12.345'), -1235);
  assert.equal(LK.parseAmount('0.005'), 1);
  assert.equal(LK.parseAmount('1/3'), 33);
  assert.equal(LK.parseAmount('10/0'), null);
  assert.equal(LK.parseAmount('abc'), null);
  assert.equal(LK.parseAmount(''), null);
  assert.equal(LK.parseAmount('5+'), null);
  assert.equal(LK.parseAmount('.5'), 50);
  assert.equal(LK.fmtAmount(0), '0.00');
  assert.equal(LK.fmtAmount(0, { blankZero: true }), '');
  assert.equal(LK.fmtAmount(12345678912), '12,34,56,789.12');
  assert.equal(LK.fmtAmount(-99999), '-999.99');
  assert.equal(LK.fmtAmount(100000), '1,000.00');
  assert.equal(LK.fmtAmount(10000000), '1,00,000.00');
  assert.equal(LK.fmtAmount(null), '');
  assert.equal(LK.fmtDrCr(-150), '1.50 Cr');
  assert.equal(LK.fmtDrCr(0), '0.00');
  assert.equal(LK.evalExpr('2*(3+4)'), 14);
});

test('dates: Tally-style input, financial years, formatting', () => {
  const ref = '2026-06-15', fy = { start: '2026-04-01' };
  assert.equal(LK.parseDate('1', ref), '2026-06-01');
  assert.equal(LK.parseDate('1-4', ref), '2026-04-01');
  assert.equal(LK.parseDate('1-3', ref, fy), '2027-03-01');          // March falls in the next calendar year of FY 2026-27
  assert.equal(LK.parseDate('1-4', ref, fy), '2026-04-01');
  assert.equal(LK.parseDate('31/3/27', ref), '2027-03-31');
  assert.equal(LK.parseDate('1-Apr-2026', ref), '2026-04-01');
  assert.equal(LK.parseDate('1 sep 26', ref), '2026-09-01');
  assert.equal(LK.parseDate('1.4.2026', ref), '2026-04-01');
  assert.equal(LK.parseDate('20260401', ref), '2026-04-01');
  assert.equal(LK.parseDate('29-2-2027', ref), null);
  assert.equal(LK.parseDate('29-2-2028', ref), '2028-02-29');
  assert.equal(LK.parseDate('32-1-2026', ref), null);
  assert.equal(LK.parseDate('1-Foo-2026', ref), null);
  assert.equal(LK.parseDate('', ref), null);
  assert.equal(LK.parseDate('1-2-3-4', ref), null);
  assert.equal(LK.fmtDate('2026-04-01'), '1-Apr-26');
  assert.equal(LK.fmtDateLong('2026-04-01'), '1-Apr-2026');
  assert.equal(LK.weekday('2026-12-06'), 'Sunday');
  assert.equal(LK.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(LK.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(LK.addYears('2028-02-29', 1), '2029-02-28');
  assert.equal(LK.fyStartOf('2027-03-31', '2026-04-01'), '2026-04-01');
  assert.equal(LK.fyStartOf('2027-04-01', '2026-04-01'), '2027-04-01');
  assert.equal(LK.fyEndOf('2026-05-01', '2026-04-01'), '2027-03-31');
  assert.equal(LK.fyStartOf('2026-12-31', '2026-01-01'), '2026-01-01');
});

test('new company: seed groups, ledgers, voucher types and godown', () => {
  const b = fresh({ state: 'Gujarat' });
  assert.equal(b.d.groups.length, 28);
  assert.equal(b.d.groups.filter(g => !g.parentId).length, 15);
  assert.ok(b.ledgerByName('Cash') && b.ledgerByName('Profit & Loss A/c').isPnL);
  assert.equal(b.d.voucherTypes.length, LK.VOUCHER_BASES.length);
  assert.ok(b.d.godowns.some(g => g.predefined));
  assert.equal(b.natureOfGroup(b.groupByName('Sundry Debtors').id), 'A');
  assert.equal(b.natureOfGroup(b.groupByName('Duties & Taxes').id), 'L');
  assert.deepEqual(b.groupPath(b.groupByName('Bank OD A/c').id), ['Loans (Liability)', 'Bank OD A/c']);
  assert.ok(b.isCashBank(b.ledgerByName('Cash').id) && b.isCash(b.ledgerByName('Cash').id));
  assert.equal(b.company.currencySymbol, '₹');
  assert.deepEqual(b.verify(), []);
});

test('groups: create, alias, nature, move, cycles, delete rules', () => {
  const b = fresh();
  assert.throws(() => b.createGroup({ name: ' ' }), /Name cannot be empty/);
  assert.throws(() => b.createGroup({ name: 'sundry debtors', parentId: b.groupByName('Current Assets').id }), /Duplicate entry/);
  assert.throws(() => b.createGroup({ name: 'Top' }), /nature/);
  assert.throws(() => b.createGroup({ name: 'X', parentId: 'nope' }), /Parent group not found/);
  const top = b.createGroup({ name: 'Other Income Heads', nature: 'I', affectsGP: true, alias: 'OIH' });
  assert.equal(top.affectsGP, true);
  assert.equal(b.groupByName('oih').id, top.id, 'alias finds the group');
  const a = b.createGroup({ name: 'Branch Debtors', parentId: b.groupByName('Sundry Debtors').id });
  const c = b.createGroup({ name: 'North Debtors', parentId: a.id });
  assert.equal(b.natureOfGroup(c.id), 'A');
  assert.ok(b.isUnder(c.id, 'Current Assets'));
  assert.throws(() => b.alterGroup(a.id, { parentId: c.id }), /under itself/);
  assert.throws(() => b.alterGroup(b.groupByName('Sundry Debtors').id, { parentId: top.id }), /predefined/);
  b.alterGroup(c.id, { parentId: null, nature: 'L' });
  assert.equal(b.natureOfGroup(c.id), 'L');
  b.alterGroup(c.id, { parentId: a.id });
  assert.equal(b.group(c.id).nature, null);
  assert.throws(() => b.deleteGroup(a.id), /sub-groups or ledgers/);
  assert.throws(() => b.deleteGroup(b.groupByName('Bank Accounts').id), /Predefined/);
  b.deleteGroup(c.id); b.deleteGroup(a.id);
  assert.equal(b.groupByName('Branch Debtors'), null);
  assert.throws(() => b.alterGroup('nope', {}), /not found/);
  assert.deepEqual(b.verify(), []);
});

test('ledgers: opening balances by nature, duplicates, alias, fields, delete rules', () => {
  const b = fresh();
  const G = n => b.groupByName(n).id;
  assert.throws(() => b.createLedger({ name: 'X' }), /Select a group/);
  assert.throws(() => b.createLedger({ name: 'cash', groupId: G('Cash-in-Hand') }), /Duplicate/);
  assert.throws(() => b.createLedger({ name: 'Bank Accounts', groupId: G('Cash-in-Hand') }), /Duplicate/, 'ledger and group names share one namespace');
  const rent = b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses'), opening: R(500) });
  assert.equal(rent.opening, 0, 'revenue ledgers carry no opening balance');
  const cap = b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -R(10000), alias: 'Owner Capital', pan: ' ABCDE1234F ', email: 'a@b.in' });
  assert.equal(cap.pan, 'ABCDE1234F');
  assert.equal(b.ledgerByName('owner capital').id, cap.id);
  assert.throws(() => b.createLedger({ name: 'Owner Capital', groupId: G('Capital Account') }), /Duplicate/);
  b.alterLedger(rent.id, { opening: R(100) });
  assert.equal(b.ledger(rent.id).opening, 0);
  b.alterLedger(cap.id, { groupId: G('Indirect Expenses') });
  assert.equal(b.ledger(cap.id).opening, 0, 'moving to a revenue group clears the opening balance');
  b.alterLedger(cap.id, { groupId: G('Capital Account'), opening: -R(10000), name: 'Capital A/c' });
  assert.equal(b.ledgerByName('Capital A/c').opening, -R(10000));
  assert.equal(b.ledgerByName('Capital'), null);
  assert.throws(() => b.deleteLedger(b.ledgerByName('Cash').id), /Predefined/);
  b.saveVoucher({ typeId: b.vtypeByName('Journal').id, date: '2026-04-02', entries: [{ ledgerId: rent.id, amount: 100 }, { ledgerId: cap.id, amount: -100 }] });
  assert.throws(() => b.deleteLedger(rent.id), /has vouchers/);
  const tmp = b.createLedger({ name: 'Temp', groupId: G('Sundry Debtors') });
  b.deleteLedger(tmp.id);
  assert.equal(b.ledgerByName('Temp'), null);
  assert.throws(() => b.alterLedger('nope', {}), /not found/);
  const pnl = b.ledgerByName('Profit & Loss A/c');
  b.alterLedger(pnl.id, { groupId: G('Sundry Debtors') });
  assert.equal(b.ledger(pnl.id).groupId, null, 'P&L A/c stays primary');
});

test('voucher types: create, alter, delete, duplicates, base rules', () => {
  const b = fresh();
  assert.throws(() => b.createVoucherType({ name: '', base: 'Sales' }), /Name cannot be empty/);
  assert.throws(() => b.createVoucherType({ name: 'sales', base: 'Sales' }), /Duplicate/);
  assert.throws(() => b.createVoucherType({ name: 'Cash Sale', base: 'Nope' }), /type of voucher/);
  const t = b.createVoucherType({ name: 'Cash Sale', base: 'Sales', abbr: 'CS' });
  assert.equal(t.abbr, 'CS');
  assert.throws(() => b.alterVoucherType(t.id, { name: 'Purchase' }), /Duplicate/);
  assert.throws(() => b.alterVoucherType(t.id, { name: '  ' }), /Name cannot be empty/);
  b.alterVoucherType(t.id, { name: 'Counter Sale', base: 'Receipt' });
  assert.equal(b.vtype(t.id).base, 'Receipt');
  const sales = b.vtypeByName('Sales');
  b.alterVoucherType(sales.id, { base: 'Journal' });
  assert.equal(b.vtype(sales.id).base, 'Sales', 'predefined base cannot change');
  assert.throws(() => b.deleteVoucherType(sales.id), /Predefined/);
  const cash = b.ledgerByName('Cash').id; const inc = b.createLedger({ name: 'Misc Income', groupId: b.groupByName('Indirect Incomes').id }).id;
  b.saveVoucher({ typeId: t.id, date: '2026-04-05', entries: [{ ledgerId: cash, amount: 500 }, { ledgerId: inc, amount: -500 }] });
  assert.throws(() => b.deleteVoucherType(t.id), /in use/);
  assert.equal(b.vtypesOfBase('Receipt').length, 2);
});

test('vouchers: validation, numbering in date order, alter, cancel, optional, delete', () => {
  const b = fresh();
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const cash = b.ledgerByName('Cash').id;
  const sales = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id;
  const v = (date, amt, extra) => b.saveVoucher(Object.assign({ typeId: T('Receipt'), date, entries: [{ ledgerId: cash, amount: amt }, { ledgerId: sales, amount: -amt }] }, extra || {}));
  assert.throws(() => b.saveVoucher({ typeId: 'x', date: '2026-04-01', entries: [] }), /Voucher type not found/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '01-04-2026', entries: [] }), /Invalid date/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-03-31', entries: [{ ledgerId: cash, amount: 1 }, { ledgerId: sales, amount: -1 }] }), /before the books beginning/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: cash, amount: 100 }] }), /at least one debit and one credit/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: cash, amount: 100 }, { ledgerId: sales, amount: 100 }] }), /at least one debit and one credit/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: cash, amount: 100 }, { ledgerId: sales, amount: -90 }] }), /do not match/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: cash, amount: 100.5 }, { ledgerId: sales, amount: -100.5 }] }), /Invalid amount/);
  assert.throws(() => b.saveVoucher({ typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: 'zz', amount: 100 }, { ledgerId: sales, amount: -100 }] }), /Ledger not found/);
  const a = v('2026-04-10', 1000), c = v('2026-04-20', 3000);
  const m = v('2026-04-15', 2000); // inserted in the middle
  assert.deepEqual([a, m, c].map(x => b.voucher(x.id).number), [1, 2, 3]);
  assert.equal(b.nextNumber(T('Receipt'), '2026-04-16'), 3);
  // zero lines are dropped
  const z = b.saveVoucher({ typeId: T('Journal'), date: '2026-04-11', entries: [{ ledgerId: cash, amount: 0 }, { ledgerId: cash, amount: 50 }, { ledgerId: sales, amount: -50 }] });
  assert.equal(z.entries.length, 2);
  // alter: change date moves the number, keeps id and createdAt
  const before = b.voucher(c.id).createdAt;
  b.saveVoucher({ id: c.id, typeId: T('Receipt'), date: '2026-04-01', entries: [{ ledgerId: cash, amount: 3000 }, { ledgerId: sales, amount: -3000 }], narration: 'moved' });
  assert.equal(b.voucher(c.id).number, 1); assert.equal(b.voucher(a.id).number, 2); assert.equal(b.voucher(c.id).createdAt, before);
  assert.equal(b.voucher(c.id).narration, 'moved');
  // alter to another type renumbers both
  b.saveVoucher({ id: m.id, typeId: T('Journal'), date: '2026-04-15', entries: [{ ledgerId: cash, amount: 2000 }, { ledgerId: sales, amount: -2000 }] });
  assert.deepEqual(b.d.vouchers.filter(x => x.typeId === T('Receipt')).map(x => x.number).sort(), [1, 2]);
  assert.equal(b.voucher(m.id).number, 2, 'second journal by date');
  // cancel keeps the number and removes the amounts
  b.cancelVoucher(a.id);
  const bal = b.balances('2026-04-01', '2027-03-31');
  assert.equal(bal.get(cash).closing, 3000 + 2000 + 50);
  assert.equal(b.voucher(a.id).number, 2);
  // optional vouchers do not count
  const o = v('2026-05-01', 7000, { optional: true });
  assert.equal(b.balances('2026-04-01', '2027-03-31').get(cash).closing, 5050);
  assert.ok(b.dayBook('2026-05-01', '2026-05-01').some(r => r.voucherId === o.id && r.optional));
  // delete renumbers
  b.deleteVoucher(c.id);
  assert.equal(b.voucher(a.id).number, 1);
  assert.throws(() => b.deleteVoucher('nope'), /not found/);
  assert.throws(() => b.cancelVoucher('nope'), /not found/);
  assert.match(b.voucherLabel(b.voucher(a.id)), /^Receipt No\. 1 dated 10-Apr-26$/);
  assert.equal(b.lastEntryDate(), '2026-05-01');
  assert.deepEqual(b.defaultPeriod(), { from: '2026-04-01', to: '2027-03-31' });
});

test('reports: balances across years, trial balance, P&L, balance sheet, group summary, ledger, day book, register, ratios', () => {
  const b = fresh();
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  const cash = b.ledgerByName('Cash').id;
  b.alterLedger(cash, { opening: R(50000) });
  const cap = b.createLedger({ name: 'Capital', groupId: G('Capital Account'), opening: -R(50000) }).id;
  const sales = b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id;
  const purch = b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id;
  const rent = b.createLedger({ name: 'Rent', groupId: G('Indirect Expenses') }).id;
  const ravi = b.createLedger({ name: 'Ravi', groupId: G('Sundry Debtors') }).id;
  const supp = b.createLedger({ name: 'Supplier', groupId: G('Sundry Creditors') }).id;
  const bank = b.createLedger({ name: 'Bank', groupId: G('Bank Accounts') }).id;
  const j = (t, date, list) => b.saveVoucher({ typeId: T(t), date, entries: list.map(([l, a]) => ({ ledgerId: l, amount: R(a) })) });
  j('Sales', '2026-04-05', [[ravi, 30000], [sales, -30000]]);
  j('Purchase', '2026-04-06', [[purch, 12000], [supp, -12000]]);
  j('Payment', '2026-04-30', [[rent, 5000], [cash, -5000]]);
  j('Receipt', '2026-05-10', [[bank, 20000], [ravi, -20000]]);
  j('Contra', '2026-05-11', [[cash, 1000], [bank, -1000]]);
  j('Sales', '2027-04-02', [[ravi, 1000], [sales, -1000]]); // next year
  const tb = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(tb.totalDr, tb.totalCr);
  assert.equal(tb.diff, 0);
  const P = b.profitLoss('2026-04-01', '2027-03-31');
  assert.equal(P.grossProfit, R(18000)); assert.equal(P.netProfit, R(13000));
  const BS = b.balanceSheet('2026-04-01', '2027-03-31');
  assert.equal(BS.liabTotal, BS.assetTotal);
  assert.equal(BS.pnl.current, R(13000));
  // next year: last year's profit opens in P&L A/c, revenue ledgers start at zero
  const BS2 = b.balanceSheet('2027-04-01', '2028-03-31');
  assert.equal(BS2.pnl.opening, R(13000)); assert.equal(BS2.pnl.current, R(1000)); assert.equal(BS2.liabTotal, BS2.assetTotal);
  const bal2 = b.balances('2027-04-01', '2028-03-31');
  assert.equal(bal2.get(sales).opening, 0); assert.equal(bal2.get(ravi).opening, R(10000));
  // a period starting mid-year carries this year's revenue in opening
  const midP = b.balanceSheet('2026-05-01', '2027-03-31');
  assert.equal(midP.pnl.opening + midP.pnl.current, R(13000)); assert.equal(midP.liabTotal, midP.assetTotal);
  const tbMid = b.trialBalance('2026-05-01', '2027-03-31'); assert.equal(tbMid.totalDr, tbMid.totalCr);
  // group summary
  const gs = b.groupSummary(G('Current Assets'), '2026-04-01', '2027-03-31');
  const sum = gs.rows.reduce((t, r) => t + r.closing, 0);
  assert.equal(sum, gs.total.closing);
  assert.equal(gs.total.closing, R(50000 - 5000 + 1000) + R(19000) + R(10000));
  // ledger vouchers with running balance
  const lv = b.ledgerVouchers(ravi, '2026-04-01', '2027-03-31');
  assert.deepEqual(lv.rows.map(r => [r.particulars, r.amount, r.running]), [['Sales', R(30000), R(30000)], ['Bank', -R(20000), R(10000)]]);
  assert.equal(lv.closing, R(10000));
  // day book shows the bank line for a single-entry receipt and register sums
  const db = b.dayBook('2026-04-01', '2026-05-31');
  assert.equal(db.length, 5);
  assert.equal(b.dayBook('2026-04-01', '2026-05-31', { base: 'Sales' }).length, 1);
  const reg = b.register('Sales', '2026-04-01', '2027-03-31');
  assert.equal(reg.length, 12); assert.equal(reg[0].count, 1); assert.equal(reg[0].value, R(30000)); assert.equal(reg[0].label, 'April');
  assert.equal(reg[11].to, '2027-03-31');
  const rt = b.ratios('2026-04-01', '2027-03-31');
  const get = (list, name) => list.find(x => x[0] === name)[1];
  assert.equal(get(rt.principal, 'Sales Accounts'), R(30000));
  assert.equal(get(rt.principal, 'Nett Profit'), R(13000));
  assert.ok(Math.abs(get(rt.ratios, 'Gross Profit %') - 60) < 1e-9);
  // counter ledger and Profit & Loss A/c opening
  assert.equal(b.counterLedger(b.d.vouchers[0], ravi).name, 'Sales');
});

test('opening difference is reported when openings do not balance', () => {
  const b = fresh();
  b.alterLedger(b.ledgerByName('Cash').id, { opening: R(1000) });
  const tb = b.trialBalance('2026-04-01', '2027-03-31');
  assert.equal(tb.diff, R(1000)); assert.equal(tb.totalDr, tb.totalCr);
  const bs = b.balanceSheet('2026-04-01', '2027-03-31');
  assert.equal(bs.diffSide, 'L'); assert.equal(bs.liabTotal, bs.assetTotal);
});

test('invariants hold for 2,000 random vouchers (trial balance, balance sheet, ledgers, groups)', () => {
  const b = fresh();
  const G = n => b.groupByName(n).id; const T = n => b.vtypeByName(n).id;
  let seed = 42; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const groups = ['Sundry Debtors', 'Sundry Creditors', 'Sales Accounts', 'Purchase Accounts', 'Indirect Expenses', 'Indirect Incomes', 'Bank Accounts', 'Fixed Assets', 'Capital Account', 'Duties & Taxes', 'Direct Expenses', 'Loans (Liability)'];
  const ls = [b.ledgerByName('Cash').id];
  let open = 0;
  for (let i = 0; i < 40; i++) {
    const g = groups[i % groups.length]; const nat = b.natureOfGroup(G(g));
    const o = (nat === 'A' || nat === 'L') && i % 3 === 0 ? (rnd(100000) - 50000) * 100 : 0;
    ls.push(b.createLedger({ name: 'L' + i, groupId: G(g), opening: o }).id); open += o;
  }
  b.alterLedger(ls[1], { opening: b.ledger(ls[1]).opening - open }); // balance the openings
  const types = ['Journal', 'Sales', 'Purchase', 'Payment', 'Receipt', 'Contra', 'Credit Note', 'Debit Note'];
  for (let i = 0; i < 2000; i++) {
    const n = 2 + rnd(3); const entries = []; let tot = 0;
    for (let k = 0; k < n - 1; k++) { const a = (1 + rnd(100000)) * (rnd(2) ? 1 : -1); entries.push({ ledgerId: ls[rnd(ls.length)], amount: a }); tot += a; }
    if (!tot) { entries[0].amount += 1; tot = 1; }
    entries.push({ ledgerId: ls[rnd(ls.length)], amount: -tot });
    if (!entries.some(e => e.amount > 0) || !entries.some(e => e.amount < 0)) continue;
    const v = b.saveVoucher({ typeId: T(types[rnd(types.length)]), date: LK.addDays('2026-04-01', rnd(730)), entries, optional: rnd(50) === 0 });
    if (rnd(40) === 0) b.cancelVoucher(v.id);
  }
  for (const [from, to] of [['2026-04-01', '2027-03-31'], ['2027-04-01', '2028-03-31'], ['2026-08-15', '2027-03-31'], ['2026-04-01', '2026-04-30']]) {
    const tb = b.trialBalance(from, to);
    assert.equal(tb.totalDr, tb.totalCr, 'TB balances ' + from);
    assert.equal(tb.diff, 0);
    const bs = b.balanceSheet(from, to);
    assert.equal(bs.liabTotal, bs.assetTotal, 'BS balances ' + from);
    const bal = b.balances(from, to);
    let s = 0; for (const x of bal.values()) s += x.closing;
    assert.equal(s, 0, 'all closings sum to zero');
    for (const lid of ls.slice(0, 8)) {
      const lv = b.ledgerVouchers(lid, from, to);
      const last = lv.rows.filter(r => !r.optional).pop();
      assert.equal(last ? last.running : lv.opening, lv.closing, 'running balance ends at closing');
    }
    const top = b.groupChildren(null).reduce((t, g) => t + b.groupTotals(bal).get(g.id).closing, 0) + bal.get(b.ledgerByName('Profit & Loss A/c').id).closing;
    assert.equal(top, 0, 'primary groups plus P&L A/c sum to zero');
  }
  const per = new Map(); for (const v of b.d.vouchers) { const k = v.typeId; (per.get(k) || per.set(k, []).get(k)).push(v); }
  for (const list of per.values()) assert.deepEqual(list.map(v => v.number).sort((a, c) => a - c), list.map((_, i) => i + 1), 'numbers are 1..n per type');
  assert.deepEqual(b.verify(), []);
});

test('verify and repair find and fix damaged data', () => {
  const b = fresh(); const T = n => b.vtypeByName(n).id;
  const s = b.createLedger({ name: 'S', groupId: b.groupByName('Sales Accounts').id }).id;
  const v = b.saveVoucher({ typeId: T('Sales'), date: '2026-04-02', entries: [{ ledgerId: b.ledgerByName('Cash').id, amount: 100 }, { ledgerId: s, amount: -100 }] });
  v.number = 99; v.entries[0].amount = 150;
  b.d.ledgers.push({ id: 'lx', name: 'Orphan', groupId: 'gone', opening: 0 });
  const issues = b.repair();
  assert.equal(b.voucher(v.id).number, 1);
  assert.ok(issues.some(i => /does not balance/.test(i)) && issues.some(i => /Orphan has a missing group/.test(i)));
});

test('migrate upgrades version 1 data', () => {
  const d = { format: 'ledgerkey-company', version: 1, seq: 10, company: { name: 'Old', fyStart: '2026-04-01', booksFrom: '2026-04-01' }, groups: [], ledgers: [], voucherTypes: [], vouchers: [] };
  const b = new LK.Books(d);
  assert.equal(b.d.version, 3); assert.ok(Array.isArray(b.d.items) && Array.isArray(b.d.gstClasses));
  assert.equal(b.d.voucherTypes.length, LK.VOUCHER_BASES.length); assert.ok(b.d.godowns.some(g => g.predefined));
  assert.equal(b.d.features.maintainInventory, false);
});

test('XML parser: entities, CDATA, comments, attributes, self-closing and unclosed tags', () => {
  const doc = LK.parseXml('<?xml version="1.0"?><!-- c --><A x="1 &amp; 2" y=\'q\'><B>Tom &lt;&amp;&gt; &#8377;&#x20B9;</B><C/><D><![CDATA[<raw>]]></D><E>open</A>');
  const a = doc.children[0];
  assert.equal(a.attrs.x, '1 & 2'); assert.equal(a.attrs.y, 'q');
  assert.equal(a.children[0].text, 'Tom <&> ₹₹');
  assert.equal(a.children[1].name, 'C'); assert.equal(a.children[1].children.length, 0);
  assert.equal(a.children[2].text, '<raw>');
  assert.equal(a.children[3].text, 'open');
});

test('Tally import: nested groups out of order, ledgers, openings, voucher types, cancelled and optional vouchers', () => {
  const b = fresh();
  const xml = `<ENVELOPE><BODY><DATA>
  <TALLYMESSAGE><GROUP NAME="North &amp; East"><PARENT>Regional Debtors</PARENT></GROUP></TALLYMESSAGE>
  <TALLYMESSAGE><GROUP NAME="Regional Debtors"><PARENT>Sundry Debtors</PARENT></GROUP></TALLYMESSAGE>
  <TALLYMESSAGE><GROUP NAME="Other Revenue"><PARENT></PARENT><ISREVENUE>Yes</ISREVENUE><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE></GROUP></TALLYMESSAGE>
  <TALLYMESSAGE><GROUP NAME="Orphan"><PARENT>Missing Parent</PARENT></GROUP></TALLYMESSAGE>
  <TALLYMESSAGE><LEDGER NAME="Kolkata Mart"><PARENT>North &amp; East</PARENT><OPENINGBALANCE>-2500.50</OPENINGBALANCE><PARTYGSTIN>19AABCK1234M1Z5</PARTYGSTIN><ADDRESS.LIST><ADDRESS>Line 1</ADDRESS><ADDRESS>Line 2</ADDRESS></ADDRESS.LIST></LEDGER></TALLYMESSAGE>
  <TALLYMESSAGE><LEDGER NAME="Cash"><PARENT>Cash-in-Hand</PARENT><OPENINGBALANCE>-2500.50</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
  <TALLYMESSAGE><LEDGER NAME="Commission Received"><PARENT>Other Revenue</PARENT></LEDGER></TALLYMESSAGE>
  <TALLYMESSAGE><LEDGER NAME="Lost"><PARENT>Nowhere</PARENT></LEDGER></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHERTYPE NAME="Cash Receipt"><PARENT>Receipt</PARENT><ABBR>CR</ABBR></VOUCHERTYPE></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHERTYPE NAME="Payroll"><PARENT>Payroll</PARENT></VOUCHERTYPE></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHER><DATE>20260405</DATE><VOUCHERTYPENAME>Cash Receipt</VOUCHERTYPENAME><NARRATION>Commission</NARRATION>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-100.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Commission Received</LEDGERNAME><AMOUNT>100.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHER><DATE>20260406</DATE><VOUCHERTYPENAME>Cash Receipt</VOUCHERTYPENAME><ISCANCELLED>Yes</ISCANCELLED>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-50.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Commission Received</LEDGERNAME><AMOUNT>50.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHER><DATE>20260407</DATE><VOUCHERTYPENAME>Cash Receipt</VOUCHERTYPENAME><ISOPTIONAL>Yes</ISOPTIONAL>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-70.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Commission Received</LEDGERNAME><AMOUNT>70.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHER><DATE>2026-04-08</DATE><VOUCHERTYPENAME>Cash Receipt</VOUCHERTYPENAME></VOUCHER></TALLYMESSAGE>
  <TALLYMESSAGE><VOUCHER><DATE>20260409</DATE><VOUCHERTYPENAME>Cash Receipt</VOUCHERTYPENAME>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-10.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Ghost</LEDGERNAME><AMOUNT>10.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
  </DATA></BODY></ENVELOPE>`;
  const s = LK.importTallyXml(b, xml);
  assert.equal(s.groups, 3); assert.equal(s.ledgers, 2); assert.equal(s.ledgersUpdated, 1); assert.equal(s.voucherTypes, 1); assert.equal(s.vouchers, 3);
  assert.ok(s.skipped.some(x => /Orphan/.test(x)) && s.skipped.some(x => /Lost/.test(x)) && s.skipped.some(x => /Payroll/.test(x)) && s.skipped.some(x => /invalid date/.test(x)) && s.skipped.some(x => /Ghost/.test(x)));
  const k = b.ledgerByName('Kolkata Mart');
  assert.equal(k.opening, R(2500.5)); assert.equal(k.address, 'Line 1, Line 2'); assert.equal(k.gstin, '19AABCK1234M1Z5');
  assert.ok(b.isUnder(k.groupId, 'Sundry Debtors'));
  assert.equal(b.natureOfGroup(b.groupByName('Other Revenue').id), 'I');
  assert.equal(b.vtypeByName('Cash Receipt').abbr, 'CR');
  const vs = b.d.vouchers;
  assert.equal(vs.filter(v => v.cancelled).length, 1); assert.equal(vs.filter(v => v.optional).length, 1);
  assert.equal(b.balances('2026-04-01', '2027-03-31').get(b.ledgerByName('Cash').id).closing, R(2500.5) + R(100));
  // importing the same file again does not duplicate masters
  const s2 = LK.importTallyXml(b, xml);
  assert.equal(s2.groups, 0); assert.equal(s2.ledgers, 0); assert.equal(s2.voucherTypes, 0);
});
