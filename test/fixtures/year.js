// A business year across every module (inventory, orders, GST, TDS, banking, POS), as steps that look everything up by name.
// Used by test/workflow.test.js (Node, local and server) and test/e2e-crawl.mjs (browser). Company: Gujarat, FY from 1-Apr-2026.
(function (root) {
  const LK = root.LK || (typeof require === 'function' ? require('../../renderer/core.js') : null);
  const R = n => Math.round(n * 100), Q = LK.QTY_UNIT;
  const GSTIN = g => g + LK.gstinCheckChar(g);
  const id = (b, n) => { const l = b.ledgerByName(n); if (!l) throw new Error('No ledger ' + n); return l.id; };
  const T = (b, n) => b.vtypeByName(n).id;
  const item = (b, n) => b.itemByName(n);
  function invoice(b, type, date, party, lines, extra) {
    extra = extra || {};
    const base = b.vtype(T(b, type)).base;
    const hs = (base === 'Sales' || base === 'Debit Note') ? 1 : -1;
    const alloc = id(b, (base === 'Sales' || base === 'Credit Note') ? 'Sales' : 'Purchases');
    const dir = (base === 'Sales' || base === 'Debit Note') ? 'out' : 'in';
    const items = lines.map(([name, qty, rate, godown]) => ({ itemId: item(b, name).id, godownId: godown ? b.godownByName(godown).id : b.mainGodown().id, qty: qty * Q, rate, amount: qty * rate, dir }));
    const total = items.reduce((s, x) => s + x.amount, 0);
    const v = { typeId: T(b, type), date, mode: 'item', partyId: id(b, party), allocLedgerId: alloc, items, orderIds: extra.orderIds || [], ref: extra.ref || '' };
    v.entries = [{ ledgerId: v.partyId, amount: 0 }, { ledgerId: alloc, amount: -hs * total }];
    const auto = b.gstAutoTax(v);
    for (const h of ['IGST', 'CGST', 'SGST', 'Cess']) if (auto.amounts[h]) v.entries.push({ ledgerId: id(b, h === 'Cess' ? 'GST Cess' : h), amount: -hs * auto.amounts[h] });
    v.entries[0].amount = -v.entries.slice(1).reduce((s, e) => s + e.amount, 0);
    return b.saveVoucher(v);
  }
  const money = (b, type, date, dr, cr, amt, extra) => b.saveVoucher(Object.assign({ typeId: T(b, type), date, entries: [{ ledgerId: id(b, dr), amount: amt }, { ledgerId: id(b, cr), amount: -amt }] }, extra || {}));

  const STEPS = [
    b => b.setFeatures({ maintainInventory: true, integrateInventory: true, multiGodowns: true, orderProcessing: true, gst: true, editLog: true }),
    b => { b.setCompanyGst({ gstin: GSTIN('24AAACL1234A1Z'), regType: 'Regular', periodicity: 'Monthly' }); b.ensureGstLedgers(); },
    b => { b.setTds({ tds: true, tan: 'AHMT12345B', deductorType: 'Company', responsible: { name: 'Asha Shah', designation: 'Director', pan: 'ABCPS1234K' } }); b.ensureTdsLedger('TDS'); },
    b => {
      const G = n => b.groupByName(n).id;
      b.createLedger({ name: 'HDFC Bank', groupId: G('Bank Accounts') });
      b.createLedger({ name: 'Capital', groupId: G('Capital Account') });
      b.createLedger({ name: 'Sales', groupId: G('Sales Accounts') });
      b.createLedger({ name: 'Purchases', groupId: G('Purchase Accounts') });
      b.createLedger({ name: 'Ravi Stores', groupId: G('Sundry Debtors'), state: 'Gujarat', regType: 'Regular', gstin: GSTIN('24AABCS9876B1Z') });
      b.createLedger({ name: 'Mumbai Mart', groupId: G('Sundry Debtors'), state: 'Maharashtra', regType: 'Regular', gstin: GSTIN('27AABCS9876B1Z') });
      b.createLedger({ name: 'Karnataka Supplies', groupId: G('Sundry Creditors'), state: 'Karnataka', regType: 'Regular', gstin: GSTIN('29AAFCM4321C1Z') });
      b.createLedger({ name: 'Contract Work', groupId: G('Indirect Expenses'), tds: { natureId: 'tds-contractor' } });
      b.createLedger({ name: 'Raju Contractor', groupId: G('Sundry Creditors'), pan: 'ABCPR1234F', tds: { deductee: true } });
    },
    b => {
      const nos = b.createUnit({ symbol: 'Nos', decimals: 0 }); b.createGodown({ name: 'Shop' });
      b.createItem({ name: 'Laptop', unitId: nos.id, hsn: '84713010', costing: 'FIFO', gst: { history: [{ taxability: 'Taxable', rate: 1800 }] } });
      b.createItem({ name: 'Mouse', unitId: nos.id, hsn: '84716060', gst: { history: [{ taxability: 'Taxable', rate: 1800 }] } });
    },
    b => money(b, 'Receipt', '2026-04-01', 'HDFC Bank', 'Capital', R(1000000)),
    b => invoice(b, 'Purchase', '2026-04-05', 'Karnataka Supplies', [['Laptop', 20, R(40000)], ['Mouse', 100, R(300)]]),
    b => invoice(b, 'Purchase', '2026-05-10', 'Karnataka Supplies', [['Laptop', 10, R(42000)]]),
    b => b.saveVoucher({ typeId: T(b, 'Sales Order'), date: '2026-05-12', ref: 'SO-1', partyId: id(b, 'Mumbai Mart'), items: [{ itemId: item(b, 'Laptop').id, godownId: b.mainGodown().id, qty: 8 * Q, rate: R(55000), amount: 8 * R(55000), dir: 'order' }] }),
    b => { const so = b.d.vouchers.find(v => v.ref === 'SO-1'); return invoice(b, 'Sales', '2026-05-20', 'Mumbai Mart', [['Laptop', 8, R(55000)]], { orderIds: [so.id] }); },
    b => invoice(b, 'Sales', '2026-06-02', 'Ravi Stores', [['Laptop', 5, R(52000)], ['Mouse', 40, R(500)]]),
    b => b.saveVoucher({ typeId: T(b, 'Stock Journal'), date: '2026-06-05', items: [
      { itemId: item(b, 'Mouse').id, godownId: b.mainGodown().id, qty: 20 * Q, rate: R(300), amount: R(6000), dir: 'out' },
      { itemId: item(b, 'Mouse').id, godownId: b.godownByName('Shop').id, qty: 20 * Q, rate: R(300), amount: R(6000), dir: 'in' }] }),
    b => { let v = { typeId: T(b, 'Journal'), date: '2026-06-10', entries: [{ ledgerId: id(b, 'Contract Work'), amount: R(150000) }, { ledgerId: id(b, 'Raju Contractor'), amount: -R(150000) }] }; v.entries = b.tdsAutoFill(v).entries; return b.saveVoucher(v); },
    b => money(b, 'Payment', '2026-06-20', 'Raju Contractor', 'HDFC Bank', R(147000), { instrument: { kind: 'NEFT', no: 'N0620' } }),
    b => money(b, 'Payment', '2026-07-05', 'TDS Payable', 'HDFC Bank', R(1500), { challan: { bsr: '0510308', serial: '12', date: '2026-07-05' } }),
    b => money(b, 'Receipt', '2026-07-01', 'HDFC Bank', 'Mumbai Mart', 8 * R(55000) * 118 / 100, { instrument: { kind: 'Cheque', no: '445566', date: '2026-07-01' } }),
    b => money(b, 'Payment', '2026-07-15', 'Karnataka Supplies', 'HDFC Bank', R(500000), { instrument: { kind: 'Cheque', no: '000101', date: '2026-07-15' } }),
    b => invoice(b, 'Credit Note', '2026-07-20', 'Ravi Stores', [['Mouse', 5, R(500)]]),
    b => b.posSale({ date: '2026-08-01', items: [{ itemId: item(b, 'Mouse').id, qty: 3 * Q, rate: R(500) }], payments: [{ ledgerId: b.ledgerByName('Cash').id, amount: R(1770) }], salesLedgerId: id(b, 'Sales'), godownId: b.godownByName('Shop').id }),
    b => b.importBankStatement(id(b, 'HDFC Bank'), [
      { date: '2026-04-01', desc: 'CAPITAL', ref: '', amount: R(1000000), balance: R(1000000) },
      { date: '2026-06-21', desc: 'NEFT RAJU', ref: 'N0620', amount: -R(147000), balance: R(853000) },
      { date: '2026-07-03', desc: 'CHQ DEP MUMBAI MART', ref: '445566', amount: R(519200), balance: R(1372200) },
      { date: '2026-07-06', desc: 'TDS CHALLAN', ref: '', amount: -R(1500), balance: R(1370700) },
      { date: '2026-07-31', desc: 'BANK CHARGES', ref: '', amount: -R(236), balance: R(1370464) }], { source: 'test' }),
    b => { const l = id(b, 'HDFC Bank'); return b.applyBankMatches(l, b.bankAutoMatch(l).map(x => ({ lineId: x.lineId, vid: x.vid }))); },
    b => invoice(b, 'Sales', '2027-03-28', 'Ravi Stores', [['Laptop', 2, R(52000)]])
  ];

  const api = { STEPS, invoice, money, id, T, item, GSTIN };
  root.LK_YEAR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
