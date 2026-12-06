// Performance check at 1 lakh (default) or more vouchers: node test/perf.mjs [count]
// Builds a company in memory, then times the operations a user waits for. Targets (PLAN.md NFR): open < 3 s,
// reports < 1 s at 1 lakh vouchers, save one voucher < 200 ms.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const LK = require('../renderer/core.js');
require('../renderer/inventory.js'); require('../renderer/gst.js'); require('../renderer/gst-online.js'); require('../renderer/tds.js');
require('../renderer/banking.js'); require('../renderer/share.js'); require('../renderer/security.js');
const N = +(process.argv[2] || 100000);
const t0 = () => process.hrtime.bigint();
const ms = a => Number(process.hrtime.bigint() - a) / 1e6;
const results = [];
const time = (name, fn, target) => { const a = t0(); const r = fn(); const m = ms(a); results.push({ name, ms: Math.round(m), target, ok: !target || m <= target }); return r; };

const b0 = new LK.Books(LK.newCompanyData({ name: 'Perf Co', fyStart: '2026-04-01', state: 'Gujarat' }));
const G = n => b0.groupByName(n).id; const T = n => b0.vtypeByName(n).id;
const parties = []; for (let i = 0; i < 2000; i++) parties.push(b0.createLedger({ name: 'Party ' + i, groupId: G(i % 2 ? 'Sundry Debtors' : 'Sundry Creditors') }).id);
const sales = b0.createLedger({ name: 'Sales', groupId: G('Sales Accounts') }).id, purch = b0.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') }).id;
const bank = b0.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts') }).id;
const types = [T('Sales'), T('Purchase'), T('Receipt'), T('Payment')];
// generate vouchers directly (the engine's own save path is timed separately below)
const d = b0.d; let seq = d.seq || 0;
for (let i = 0; i < N; i++) {
  const day = i % 365; const date = LK.addDays('2026-04-01', day); const p = parties[i % parties.length]; const amt = 10000 + (i * 7919) % 5000000; const t = types[i % 4];
  const entries = t === types[0] ? [{ ledgerId: p, amount: amt }, { ledgerId: sales, amount: -amt }] : t === types[1] ? [{ ledgerId: purch, amount: amt }, { ledgerId: p, amount: -amt }]
    : t === types[2] ? [{ ledgerId: bank, amount: amt }, { ledgerId: p, amount: -amt }] : [{ ledgerId: p, amount: amt }, { ledgerId: bank, amount: -amt }];
  d.vouchers.push({ id: 'pv' + i, typeId: t, number: 0, date, ref: '', narration: i % 10 ? '' : 'Bulk entry ' + i, entries, mode: 'double', optional: false, cancelled: false, seq: ++seq, createdAt: '2026-04-01T00:00:00Z', updatedAt: '2026-04-01T00:00:00Z', items: [] });
}
d.seq = seq;
types.forEach(t => b0.renumber(t));
const json = time('Serialise company (JSON.stringify)', () => JSON.stringify(d), 3000);
const sizeMb = (json.length / 1048576).toFixed(1);
const b = time('Open company (parse + index)', () => new LK.Books(JSON.parse(json)), 3000);
time('Trial Balance (full year)', () => b.trialBalance('2026-04-01', '2027-03-31'), 1000);
time('Balance Sheet', () => b.balanceSheet('2026-04-01', '2027-03-31'), 1000);
time('Profit & Loss', () => b.profitLoss('2026-04-01', '2027-03-31'), 1000);
time('Day Book (one day)', () => b.dayBook('2026-10-01', '2026-10-01'), 1000);
time('Ledger report (one party, year)', () => b.ledgerReport ? b.ledgerReport(parties[1], '2026-04-01', '2027-03-31') : b.balances('2026-04-01', '2027-03-31'), 1000);
time('Dashboard', () => b.dashboard('2027-03-31'), 2000);
time('Receivables ageing (all debtors)', () => b.receivablesAgeing('2027-03-31'), 3000);
time('SmartFind "party 15"', () => b.smartFind('party 15'), 1000);
time('Bank reconciliation', () => b.brs(bank, '2027-03-31'), 1000);
time('Save one voucher', () => b.saveVoucher({ typeId: types[0], date: '2026-10-01', entries: [{ ledgerId: parties[1], amount: 50000 }, { ledgerId: sales, amount: -50000 }] }), 200);
time('Alter one voucher', () => { const v = b.d.vouchers[5000]; return b.saveVoucher({ id: v.id, typeId: v.typeId, date: v.date, entries: v.entries.map(e => ({ ledgerId: e.ledgerId, amount: e.amount * 2 })) }); }, 200);
const mem = process.memoryUsage();
console.log(`\nLedgerKey performance at ${N.toLocaleString('en-IN')} vouchers (${sizeMb} MB company file), Node ${process.version}\n`);
for (const r of results) console.log((r.ok ? '  ok  ' : '  SLOW') + ' ' + r.name.padEnd(40) + String(r.ms).padStart(7) + ' ms' + (r.target ? '   (target ' + r.target + ' ms)' : ''));
console.log('\n  heap used ' + Math.round(mem.heapUsed / 1048576) + ' MB, RSS ' + Math.round(mem.rss / 1048576) + ' MB');
process.exit(results.every(r => r.ok) ? 0 : 1);
