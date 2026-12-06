/* Screens: start, Gateway, company, masters, features, menus, Go To, actions; and app boot. */
'use strict';

const OFF = { inventory: 'Inventory arrives in v0.5', banking: 'Bank reconciliation arrives in v0.9', gst: 'GST arrives in v0.6', online: 'Online services arrive in v0.8', share: 'E-mail and WhatsApp sharing arrive in v0.9', payroll: 'Payroll arrives in v1.1', currency: 'Multiple currencies arrive in a later release' };
const INDIAN_STATES = ['Andaman & Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra & Nagar Haveli and Daman & Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Not Applicable'];
const stateList = () => ({ title: 'List of States', items: INDIAN_STATES.map(s => ({ label: s })) });

/* ---------------------------------------------------------------- start (no company loaded) */
class StartScreen extends MenuScreen {
  constructor() {
    super('Company', {
      menuTitle: 'Company',
      info: () => {
        const box = h('div');
        box.appendChild(h('div', { class: 'sect' }, h('div', { class: 'big', text: 'Welcome to LedgerKey' }),
          h('div', { class: 'muted', text: 'Keyboard-first accounting. Every screen works without a mouse; press F1 for the shortcut list.' })));
        const t = h('table'); t.appendChild(h('tr', null, h('th', { text: 'Companies in data folder' }), h('th', { text: 'Financial year from' })));
        for (const c of (this.list || [])) t.appendChild(h('tr', null, h('td', { text: c.name + (c.group ? '  (group)' : c.encrypted ? '  (encrypted)' : c.security ? '  (security)' : '') }), h('td', { text: c.fyStart ? LK.fmtDateLong(c.fyStart) : '' })));
        if (!(this.list || []).length) t.appendChild(h('tr', null, h('td', { class: 'muted', text: 'No companies yet. Press C to create one.' }), h('td')));
        box.appendChild(h('div', { class: 'sect' }, t));
        box.appendChild(h('div', { class: 'muted', text: 'Data folder: ' + (this.dataDir || '') }));
        return box;
      },
      sections: () => [{ items: [
        { label: 'Select Company', mn: 'S', run: () => Actions.selectCompany(), off: !(this.list || []).length, offMsg: 'No companies yet. Create one first.' },
        { label: 'Create Company', mn: 'C', run: () => Actions.createCompany() },
        { label: 'Restore Backup', mn: 'R', run: () => Actions.restore() },
        { label: App.remote ? 'Server (connected)' : 'Connect to Server', mn: 'N', run: () => ServerUI.menu() },
        { label: 'Keyboard Shortcuts', mn: 'K', run: () => Actions.help() }
      ] }, { gap: true, items: [{ label: 'Quit', mn: 'Q', run: () => App.quitPrompt() }] }]
    });
  }
  async show() {
    if (App.remote) { try { this.list = await App.remote.list(); } catch (e) { this.list = []; } this.dataDir = 'Server: ' + (App.remote.server ? App.remote.server.name : '') + ' (' + App.remote.url + ')'; }
    else { this.list = await Store.list(); this.dataDir = await Store.dataDir(); }
    super.show();
  }
}

/* ---------------------------------------------------------------- Gateway */
class GatewayScreen extends MenuScreen {
  constructor() {
    super('Gateway of LedgerKey', {
      menuTitle: 'Gateway of LedgerKey',
      info: () => {
        const b = App.books; const p = App.period();
        const box = h('div');
        const t1 = h('table', null, h('tr', null, h('th', { text: 'Current Period' }), h('th', { text: 'Current Date' })),
          h('tr', null, h('td', { class: 'big', text: LK.fmtDateLong(p.from) + ' to ' + LK.fmtDateLong(p.to) }), h('td', { class: 'big', text: LK.weekday(App.date()) + ', ' + LK.fmtDateLong(App.date()) })));
        const t2 = h('table', null, h('tr', null, h('th', { text: 'Name of Company' }), h('th', { text: 'Date of Last Entry' })));
        for (const c of App.loaded) {
          const last = c.books.lastEntryDate();
          t2.appendChild(h('tr', null, h('td', { class: c === App.co ? 'big' : '' , text: c.books.company.name + (c === App.co ? '' : '') }), h('td', { text: last ? LK.fmtDateLong(last) : 'No Vouchers Entered' })));
        }
        box.appendChild(h('div', { class: 'sect' }, t1)); box.appendChild(h('div', { class: 'sect' }, t2));
        const n = b.d.vouchers.length, nl = b.d.ledgers.length;
        box.appendChild(h('div', { class: 'muted', text: nl + ' ledgers · ' + n + ' vouchers · ' + b.d.groups.length + ' groups' + (b.d.features.maintainInventory ? ' · ' + b.d.items.length + ' stock items' : '') }));
        return box;
      },
      sections: () => [
        { header: 'Masters', items: [{ label: 'Create', mn: 'C', run: () => App.push(mastersMenu('create')) }, { label: 'Alter', mn: 'A', run: () => App.push(mastersMenu('alter')) }, { label: 'Chart of Accounts', mn: 'H', run: () => App.push(chartMenu()) }] },
        { header: 'Transactions', items: [{ label: 'Vouchers', mn: 'V', run: () => Actions.newVoucher() }, { label: 'Day Book', mn: 'K', run: () => App.push(Reports.dayBook()) }, { label: 'POS Billing', mn: 'O', off: invOff(), offMsg: INV_OFF_MSG, run: () => Actions.pos() }] },
        { header: 'Utilities', items: [{ label: 'Banking', mn: 'N', run: () => Actions.banking() }] },
        { header: 'Reports', items: [{ label: 'Balance Sheet', mn: 'B', run: () => App.push(Reports.balanceSheet()) }, { label: 'Profit & Loss A/c', mn: 'P', run: () => App.push(Reports.profitLoss()) },
          { label: 'Stock Summary', mn: 'S', off: invOff(), offMsg: INV_OFF_MSG, run: () => App.push(Reports.stockSummary()) }, { label: 'Ratio Analysis', mn: 'R', run: () => App.push(Reports.ratios()) }] },
        { gap: true, items: [{ label: 'Display More Reports', mn: 'D', run: () => App.push(moreReportsMenu()) }, { label: 'Dashboard', mn: 'G', run: () => Actions.dashboard() }] },
        { gap: true, items: [{ label: 'Quit', mn: 'Q', run: () => App.quitPrompt() }] }
      ]
    });
  }
  buttons() {
    return [{ key: 'F2', label: 'Date', run: () => Actions.changeDate() }, { key: 'Alt+F2', label: 'Period', run: () => Actions.changePeriod() }];
  }
  bottom() { return [{ key: 'Enter', label: 'Select', run: () => this.activate(this.items[this.sel]) }]; }
}

function mastersMenu(mode) {
  const create = mode === 'create';
  return new MenuScreen(create ? 'Master Creation' : 'Master Alteration', {
    menuTitle: 'List of Masters',
    sections: () => [
      { header: 'Accounting Masters', items: [
        { label: 'Group', mn: 'G', run: () => create ? Actions.createGroup() : Actions.chooseGroup('Alter Group').then(g => g && Actions.alterGroup(g.id)) },
        { label: 'Ledger', mn: 'L', run: () => create ? Actions.createLedger() : Actions.chooseLedger('Alter Ledger').then(l => l && Actions.alterLedger(l.id)) },
        { label: 'Currency', mn: 'U', off: true, offMsg: OFF.currency },
        { label: 'Voucher Type', mn: 'V', run: () => create ? Actions.createVoucherType() : Actions.chooseVoucherType().then(t => t && Actions.alterVoucherType(t.id)) }] },
      { header: 'Inventory Masters', items: [
        { label: 'Stock Group', mn: 'K', off: invOff(), offMsg: INV_OFF_MSG, run: () => create ? Actions.createStockGroup() : Actions.chooseStockGroup('Alter Stock Group').then(g => g && Actions.alterStockGroup(g.id)) },
        { label: 'Stock Category', mn: 'T', off: invOff(), offMsg: INV_OFF_MSG, run: () => create ? Actions.createStockCategory() : Actions.chooseCategory().then(c => c && Actions.alterStockCategory(c.id)) },
        { label: 'Stock Item', mn: 'I', off: invOff(), offMsg: INV_OFF_MSG, run: () => create ? Actions.createItem() : Actions.chooseItem('Alter Stock Item').then(it => it && Actions.alterItem(it.id)) },
        { label: 'Unit', mn: 'N', off: invOff(), offMsg: INV_OFF_MSG, run: () => create ? Actions.createUnit() : Actions.chooseUnit().then(u => u && Actions.alterUnit(u.id)) },
        { label: 'Godown', mn: 'W', off: invOff(), offMsg: INV_OFF_MSG, run: () => create ? Actions.createGodown() : Actions.chooseGodown().then(g => g && Actions.alterGodown(g.id)) },
        { label: 'Price Levels', mn: 'P', off: invOff() || !App.books.d.features.priceLevels, offMsg: 'Turn on "Use price levels" in F11', run: () => Actions.priceLevels() },
        { label: 'Price List', mn: 'R', off: invOff() || !App.books.d.features.priceLevels, offMsg: 'Turn on "Use price levels" in F11', run: () => Actions.priceList() },
        { label: 'Bill of Materials', mn: 'B', off: invOff() || !App.books.d.features.bom, offMsg: 'Turn on "Use bill of materials" in F11', run: () => Actions.chooseItem('Bill of Materials for').then(it => it && Actions.bom(it.id)) }] },
      { header: 'Statutory Masters', items: [
        { label: 'GST Details', mn: 'D', off: gstOff(), offMsg: GST_OFF_MSG, run: () => Actions.gstDetails() },
        { label: 'GST Classification', mn: 'C', off: gstOff(), offMsg: GST_OFF_MSG, run: () => create ? Actions.createGstClass() : Actions.chooseGstClass('Alter GST Classification').then(c => c && Actions.alterGstClass(c.id)) },
        { label: 'TDS/TCS Details', mn: 'S', run: () => Actions.tdsDetails() },
        { label: 'TDS Nature of Payment', mn: 'O', off: tdsOff(), offMsg: TDS_OFF_MSG, run: () => create ? App.push(tdsNatureForm()) : App.push(Reports.tdsNatures()) }] }
    ]
  });
}
function chartMenu() {
  return new MenuScreen('Chart of Accounts', { menuTitle: 'Chart of Accounts', sections: () => [{ items: [
    { label: 'Groups and Ledgers', mn: 'G', run: () => App.push(Reports.chartGroups()) },
    { label: 'Voucher Types', mn: 'V', run: () => App.push(Reports.chartVoucherTypes()) },
    { label: 'Stock Items', mn: 'S', off: invOff(), offMsg: INV_OFF_MSG, run: () => App.push(Reports.chartItems()) }] }] });
}
function moreReportsMenu() {
  return new MenuScreen('Display More Reports', { menuTitle: 'Display More Reports', sections: () => [
    { header: 'Accounting', items: [
      { label: 'Trial Balance', mn: 'T', run: () => App.push(Reports.trialBalance()) },
      { label: 'Day Book', mn: 'D', run: () => App.push(Reports.dayBook()) },
      { label: 'Cash Flow', mn: 'C', off: true, offMsg: 'Cash Flow arrives in v0.4.x' },
      { label: 'Account Books', mn: 'A', run: () => App.push(accountBooksMenu()) },
      { label: 'Statements of Accounts', mn: 'S', run: () => App.push(statementsMenu()) },
      { label: 'Exception Reports', mn: 'E', run: () => App.push(exceptionMenu()) },
      { label: 'Edit Log', mn: 'L', run: () => App.push(Reports.editLog()) }] },
    { header: 'Inventory', items: [{ label: 'Inventory Books', mn: 'I', off: invOff(), offMsg: INV_OFF_MSG, run: () => App.push(inventoryBooksMenu()) },
      { label: 'Statements of Inventory', mn: 'Y', off: invOff(), offMsg: INV_OFF_MSG, run: () => App.push(inventoryStatementsMenu()) }] },
    { header: 'Statutory', items: [{ label: 'GST Reports', mn: 'G', off: gstOff(), offMsg: GST_OFF_MSG, run: () => App.push(gstReportsMenu()) }, { label: 'TDS/TCS Reports', mn: 'T', off: tdsOff(), offMsg: TDS_OFF_MSG, run: () => App.push(tdsReportsMenu()) }] }
  ] });
}
function accountBooksMenu() {
  const reg = (label, mn, base) => ({ label, mn, run: () => App.push(Reports.register(base)) });
  return new MenuScreen('Account Books', { menuTitle: 'Account Books', sections: () => [{ items: [
    { label: 'Cash/Bank Book(s)', mn: 'C', run: () => Actions.cashBank() },
    { label: 'Ledger', mn: 'L', run: () => Actions.chooseLedger('Select Ledger').then(l => l && App.push(Reports.ledger(l.id))) },
    { label: 'Group Summary', mn: 'G', run: () => Actions.chooseGroup('Select Group').then(g => g && App.push(Reports.groupSummary(g.id))) },
    reg('Sales Register', 'S', 'Sales'), reg('Purchase Register', 'P', 'Purchase'), reg('Journal Register', 'J', 'Journal'),
    reg('Payment Register', 'Y', 'Payment'), reg('Receipt Register', 'R', 'Receipt'), reg('Contra Register', 'O', 'Contra'),
    reg('Debit Note Register', 'B', 'Debit Note'), reg('Credit Note Register', 'E', 'Credit Note')] }] });
}
function statementsMenu() {
  const gs = (label, mn, g) => ({ label, mn, run: () => { const x = App.books.groupByName(g); App.push(Reports.groupSummary(x.id, null, label)); } });
  return new MenuScreen('Statements of Accounts', { menuTitle: 'Statements of Accounts', sections: () => [{ items: [
    gs('Receivables (Sundry Debtors)', 'R', 'Sundry Debtors'), gs('Payables (Sundry Creditors)', 'P', 'Sundry Creditors'),
    { label: 'Bill-wise Outstandings', mn: 'B', off: true, offMsg: 'Bill-wise details arrive in v0.4.x' }] }] });
}
function exceptionMenu() {
  return new MenuScreen('Exception Reports', { menuTitle: 'Exception Reports', sections: () => [{ items: [
    { label: 'Optional Vouchers', mn: 'O', run: () => App.push(Reports.dayBook({ title: 'Optional Vouchers', filter: { optionalOnly: true }, period: Object.assign({}, App.period()) })) },
    { label: 'Negative Ledgers', mn: 'N', run: () => App.push(negativeLedgers()) }] }] });
}
function negativeLedgers() {
  return new ReportScreen('Negative Ledgers', {
    periodMode: 'asOn', detailable: false, sub: () => 'Ledgers whose balance is opposite to the nature of their group',
    build: rs => {
      const b = App.books; const bal = b.balances(rs.period.from, rs.period.to); const rows = [];
      for (const x of bal.values()) {
        const n = b.natureOfLedger(x.ledger); if (!x.closing || x.ledger.isPnL) continue;
        const neg = ((n === 'A' || n === 'E') && x.closing < 0) || ((n === 'L' || n === 'I') && x.closing > 0);
        if (neg) rows.push({ key: 'l' + x.ledger.id, cells: [x.ledger.name, (b.group(x.ledger.groupId) || {}).name || '', R.drcr(x.closing)], drill: () => App.push(Reports.ledger(x.ledger.id, rs.period)) });
      }
      return { type: 'table', columns: [{ label: 'Ledger' }, { label: 'Group', w: '220px' }, { label: 'Closing Balance', cls: 'amt', w: '170px' }], rows, empty: 'No negative ledgers.' };
    }
  });
}

/* ---------------------------------------------------------------- forms */
function companyForm(existing) {
  const c = existing ? App.books.company : null;
  const fyDefault = (() => { const t = LK.todayISO(); const y = +t.slice(0, 4); return t.slice(5) >= '04-01' ? y + '-04-01' : (y - 1) + '-04-01'; })();
  return new FormScreen(existing ? 'Company Alteration' : 'Company Creation', {
    heading: existing ? 'Company Alteration' : 'Company Creation', kind: 'company', labelWidth: '210px',
    values: c ? Object.assign({}, c) : { country: 'India', fyStart: fyDefault, booksFrom: fyDefault, currencySymbol: '₹', currencyName: 'INR' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, onInput: f => { if (!existing && !f.mailTouched) f.inputs.mailingName.value = f.values.mailingName = f.inputs.name.value; } },
      { key: 'mailingName', label: 'Mailing name', type: 'text', onInput: f => { f.mailTouched = true; } },
      { key: 'address', label: 'Address', type: 'text' },
      { key: 'state', label: 'State', type: 'select', list: stateList },
      { key: 'country', label: 'Country', type: 'text' },
      { key: 'pincode', label: 'Pincode', type: 'text', cls: 'short' },
      { key: 'phone', label: 'Telephone', type: 'text', cls: 'short' },
      { key: 'mobile', label: 'Mobile', type: 'text', cls: 'short' },
      { key: 'email', label: 'E-mail', type: 'text' },
      { key: 'website', label: 'Website', type: 'text' },
      { key: 'fyStart', label: 'Financial year beginning from', type: 'date', col: 'right', sect: 'Books and Financial Year Details', required: true, cls: 'short',
        onChange: f => { if (!existing && f.values.fyStart) { f.values.booksFrom = f.values.fyStart; f.inputs.booksFrom.value = LK.fmtDateLong(f.values.fyStart); } } },
      { key: 'booksFrom', label: 'Books beginning from', type: 'date', col: 'right', required: true, cls: 'short' },
      { key: 'currencySymbol', label: 'Base currency symbol', type: 'text', col: 'right', sect: 'Base Currency Information', cls: 'tiny' },
      { key: 'currencyName', label: 'Formal name', type: 'text', col: 'right', cls: 'short' }
    ],
    onAccept: async v => {
      if (!v.name) throw new Error('Name cannot be empty');
      if (v.booksFrom < v.fyStart) throw new Error('Books beginning date cannot be before the financial year beginning date');
      if (existing) {
        const b = App.books;
        const first = b.sortedVouchers()[0];
        if (first && v.booksFrom > first.date) throw new Error('Books beginning date cannot be after the first voucher (' + LK.fmtDateLong(first.date) + ')');
        b.alterCompany({ name: v.name, mailingName: v.mailingName, address: v.address, state: v.state, country: v.country, pincode: v.pincode, phone: v.phone, mobile: v.mobile,
          email: v.email, website: v.website, fyStart: v.fyStart, booksFrom: v.booksFrom, currencySymbol: v.currencySymbol, currencyName: v.currencyName });
        App.co.period = App.fyPeriod(b, App.date());
        await App.persist(); Toast.show('Company altered');
        return null;
      }
      const list = await Store.list();
      if (list.some(x => LK.norm(x.name) === LK.norm(v.name))) throw new Error('Duplicate entry: a company named "' + v.name + '" already exists');
      const id = (v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'company') + '-' + Date.now().toString(36);
      const data = LK.newCompanyData(v);
      await Store.save(id, JSON.stringify(data));
      return id;
    },
    after: async id => {
      if (!existing) { await App.openCompany(id); Toast.show('Company created. Press C to create ledgers or V to enter vouchers.'); }
      else { App.pop(); }
    }
  });
}

function ledgerForm(id, opts) {
  opts = opts || {};
  const b = App.books; const l = id ? b.ledger(id) : null;
  const groupName = gname => b.groupByName(gname || '');
  const natOf = v => { const g = groupName(v.group); return g ? b.natureOfGroup(g.id) : null; };
  const isBank = v => { const g = groupName(v.group); return !!g && (b.isUnder(g.id, 'Bank Accounts') || b.isUnder(g.id, 'Bank OD A/c')); };
  const isParty = v => { const g = groupName(v.group); return !!g && (b.isUnder(g.id, 'Sundry Debtors') || b.isUnder(g.id, 'Sundry Creditors')); };
  const revenue = v => { const n = natOf(v); return n === 'I' || n === 'E'; };
  const under = (v, name) => { const g = groupName(v.group); return !!g && b.isUnder(g.id, name); };
  const gstOn = () => b.gstOn();
  const isDuty = v => under(v, 'Duties & Taxes');
  const isSalesPurch = v => under(v, 'Sales Accounts') || under(v, 'Purchase Accounts');
  const gx = (l && l.gst) || {};
  const yn = x => x ? 'Yes' : 'No';
  const gstVals = { gstHead: gx.head ? (gx.head === 'SGST' ? 'SGST/UTGST' : gx.head) : 'Not Applicable', gstTaxability: gx.taxability || 'Not Applicable', gstRate: (gx.rate || 0) / 100,
    gstCess: (gx.cessRate || 0) / 100, gstHsn: gx.hsn || '', gstType: gx.type || 'Goods', gstInelig: yn(gx.itcIneligible), gstApportion: yn(gx.apportion), gstRcm: yn(gx.rcm), partyRcm: yn(gx.rcm) };
  const msmeVals = { msmeType: (l && l.msmeType) || 'Not Applicable', udyam: (l && l.udyam) || '', msmeActivity: (l && l.msmeActivity) || 'Manufacturing', msmeCreditDays: l && l.msmeCreditDays ? Number(l.msmeCreditDays) : 0 };
  const tx = (l && l.tds) || {}; const ldc = tx.ldc || {};
  const natName = id => { const n = id && b.tdsNature(id); return n ? n.name : 'Not Applicable'; };
  const tdsVals = { tdsDeductee: yn(tx.deductee), tcsCollectee: yn(tx.collectee), deducteeType: (l && l.deducteeType) || '', tdsNature: tx.natureId && (b.tdsNature(tx.natureId) || {}).kind === 'TDS' ? natName(tx.natureId) : 'Not Applicable',
    tcsNature: tx.natureId && (b.tdsNature(tx.natureId) || {}).kind === 'TCS' ? natName(tx.natureId) : 'Not Applicable', revNature: tx.duty ? 'Not Applicable' : natName(tx.natureId), tdsDuty: tx.duty || 'Not Applicable', dutyNature: tx.duty ? natName(tx.natureId) : 'Not Applicable',
    tdsIgnore: yn(tx.ignoreThreshold), panInop: yn(tx.panInoperative), nonRes: yn(tx.nonResident), ldcOn: yn(tx.ldc), ldcNo: ldc.no || '', ldcRate: (ldc.rateBp || 0) / 100, ldcFrom: ldc.from || b.company.fyStart, ldcTo: ldc.to || LK.addDays(LK.addYears(b.company.fyStart, 1), -1), ldcLimit: ldc.limit || 0 };
  const values = l ? Object.assign({}, l, { group: l.isPnL ? 'Primary' : b.group(l.groupId).name, openingAmt: Math.abs(l.opening || 0), openingSide: (l.opening || 0) < 0 ? 'Cr' : 'Dr' }, gstVals, msmeVals, tdsVals)
    : Object.assign({ name: opts.name || '', group: opts.groupName || '', openingSide: 'Dr', country: 'India' }, gstVals, msmeVals, tdsVals);
  const tdsOn = () => b.tdsOn(), tcsOn = () => b.tcsOn();
  const tdsParty = v => !revenue(v) && !isDuty(v) && !isBank(v) && !under(v, 'Cash-in-Hand') && !!groupName(v.group);
  const deductee = v => tdsOn() && tdsParty(v) && v.tdsDeductee === 'Yes';
  const taxable = v => gstOn() && revenue(v) && v.gstTaxability === 'Taxable';
  const hasTaxability = v => gstOn() && revenue(v) && v.gstTaxability && v.gstTaxability !== 'Not Applicable';
  if (!l && opts.groupName) { const n = natOf(values); values.openingSide = n === 'L' ? 'Cr' : 'Dr'; }
  const groups = () => ({ title: 'List of Groups', createLabel: 'Group',
    items: b.d.groups.slice().sort((x, y) => x.name.localeCompare(y.name)).map(g => ({ label: g.name, alias: g.alias, sub: g.parentId ? b.group(g.parentId).name : 'Primary' })) });
  const form = new FormScreen(l ? 'Ledger Alteration' : 'Ledger Creation', {
    heading: l ? 'Ledger Alteration' : 'Ledger Creation', kind: 'ledger',
    values,
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, readonly: l && l.predefined && l.isPnL },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'group', label: 'Under', type: 'select', required: true, list: groups, readonly: l && l.isPnL,
        onChange: f => { if (!l) { const n = natOf(f.values); f.values.openingSide = n === 'L' ? 'Cr' : 'Dr'; f.inputs.openingSide.value = f.values.openingSide; } } },
      { key: 'bankName', label: 'Bank name', type: 'text', sect: 'Bank Account Details', visible: isBank },
      { key: 'accountNo', label: 'A/c No.', type: 'text', visible: isBank, cls: 'short' },
      { key: 'ifsc', label: 'IFS Code', type: 'text', visible: isBank, cls: 'short' },
      { key: 'mailingName', label: 'Name', type: 'text', col: 'right', sect: 'Mailing Details', visible: v => !revenue(v) },
      { key: 'address', label: 'Address', type: 'text', col: 'right', visible: v => !revenue(v) },
      { key: 'state', label: 'State', type: 'select', col: 'right', list: stateList, visible: v => !revenue(v) },
      { key: 'country', label: 'Country', type: 'text', col: 'right', visible: v => !revenue(v) },
      { key: 'pincode', label: 'Pincode', type: 'text', col: 'right', cls: 'short', visible: v => !revenue(v) },
      { key: 'pan', label: 'PAN/IT No.', type: 'text', col: 'right', sect: 'Tax Registration Details', cls: 'short', visible: isParty },
      { key: 'regType', label: 'Registration type', type: 'select', col: 'right', visible: isParty,
        list: () => ({ title: 'Registration Types', items: LK.GST_REG_TYPES.map(x => ({ label: x })) }) },
      { key: 'gstin', label: 'GSTIN/UIN', type: 'text', col: 'right', cls: 'short', visible: isParty },
      { key: 'partyRcm', label: 'Reverse charge applies (e.g. GTA)', type: 'yesno', col: 'right', visible: v => gstOn() && under(v, 'Sundry Creditors') },
      { key: 'msmeType', label: 'MSME (Udyam) type', type: 'select', col: 'right', sect: 'MSME Details', visible: v => under(v, 'Sundry Creditors'),
        list: () => ({ title: 'Type of Enterprise', items: ['Not Applicable', 'Micro', 'Small', 'Medium'].map(x => ({ label: x })) }) },
      { key: 'udyam', label: 'Udyam registration no.', type: 'text', col: 'right', cls: 'short', visible: v => under(v, 'Sundry Creditors') && v.msmeType && v.msmeType !== 'Not Applicable' },
      { key: 'msmeActivity', label: 'Activity', type: 'select', col: 'right', visible: v => under(v, 'Sundry Creditors') && v.msmeType && v.msmeType !== 'Not Applicable',
        list: () => ({ title: 'Activity', items: ['Manufacturing', 'Services', 'Trader'].map(x => ({ label: x })) }) },
      { key: 'msmeCreditDays', label: 'Credit days in written agreement (max 45)', type: 'number', col: 'right', visible: v => under(v, 'Sundry Creditors') && v.msmeType && v.msmeType !== 'Not Applicable' && v.msmeActivity !== 'Trader' },
      { key: 'gstHead', label: 'Type of tax (GST)', type: 'select', col: 'right', sect: 'Statutory Details', visible: v => gstOn() && isDuty(v),
        list: () => ({ title: 'GST Tax Type', items: ['Not Applicable', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'].map(x => ({ label: x })) }) },
      { key: 'gstTaxability', label: 'GST taxability', type: 'select', col: 'right', sect: 'Statutory Details', visible: v => gstOn() && revenue(v),
        list: () => ({ title: 'Taxability', items: ['Not Applicable'].concat(LK.GST_TAXABILITY).map(x => ({ label: x })) }) },
      { key: 'gstRate', label: 'GST rate (%)', type: 'number', col: 'right', cls: 'short', showZero: true, visible: taxable },
      { key: 'gstCess', label: 'Cess (%)', type: 'number', col: 'right', cls: 'short', visible: taxable },
      { key: 'gstHsn', label: 'HSN/SAC', type: 'text', col: 'right', cls: 'short', visible: hasTaxability },
      { key: 'gstType', label: 'Type of supply', type: 'select', col: 'right', visible: hasTaxability, list: () => ({ title: 'Type of Supply', items: [{ label: 'Goods' }, { label: 'Services' }] }) },
      { key: 'gstInelig', label: 'Input credit not eligible (sec 17(5))', type: 'yesno', col: 'right', visible: v => taxable(v) && natOf(v) === 'E' },
      { key: 'gstApportion', label: 'Include in assessable value of items', type: 'yesno', col: 'right', help: 'For freight, packing etc. entered in item invoices',
        visible: v => gstOn() && revenue(v) && !isSalesPurch(v) && !hasTaxability(v) },
      { key: 'gstRcm', label: 'Reverse charge applies', type: 'yesno', col: 'right', visible: v => gstOn() && natOf(v) === 'E' },
      { key: 'tdsDeductee', label: 'Is TDS deductable', type: 'yesno', col: 'right', sect: 'TDS / TCS', visible: v => tdsOn() && tdsParty(v) },
      { key: 'deducteeType', label: 'Deductee type', type: 'select', col: 'right', visible: deductee, help: 'Blank: taken from the 4th letter of the PAN',
        list: () => ({ title: 'Deductee Type', items: [{ label: '' , sub: 'From PAN' }].concat(LK.DEDUCTEE_TYPES.map(label => ({ label }))) }) },
      { key: 'tdsNature', label: 'Nature of payment (default)', type: 'select', col: 'right', visible: deductee, list: natureList('TDS', true), help: 'Used when the expense ledger has none, and for advances' },
      { key: 'tdsIgnore', label: 'Deduct without threshold limits', type: 'yesno', col: 'right', visible: deductee },
      { key: 'panInop', label: 'PAN inoperative (not linked to Aadhaar)', type: 'yesno', col: 'right', visible: deductee },
      { key: 'nonRes', label: 'Non-resident (Form 144 / 27Q)', type: 'yesno', col: 'right', visible: deductee },
      { key: 'ldcOn', label: 'Lower/nil deduction certificate', type: 'yesno', col: 'right', visible: deductee },
      { key: 'ldcNo', label: 'Certificate no.', type: 'text', col: 'right', cls: 'short', visible: v => deductee(v) && v.ldcOn === 'Yes' },
      { key: 'ldcRate', label: 'Rate in certificate (%)', type: 'number', showZero: true, col: 'right', cls: 'short', visible: v => deductee(v) && v.ldcOn === 'Yes' },
      { key: 'ldcFrom', label: 'Valid from', type: 'date', col: 'right', cls: 'short', visible: v => deductee(v) && v.ldcOn === 'Yes' },
      { key: 'ldcTo', label: 'Valid to', type: 'date', col: 'right', cls: 'short', visible: v => deductee(v) && v.ldcOn === 'Yes' },
      { key: 'ldcLimit', label: 'Amount limit (blank = none)', type: 'amount', col: 'right', cls: 'short', visible: v => deductee(v) && v.ldcOn === 'Yes' },
      { key: 'tcsCollectee', label: 'Is TCS applicable', type: 'yesno', col: 'right', visible: v => tcsOn() && under(v, 'Sundry Debtors') },
      { key: 'tcsNature', label: 'Nature of goods (TCS)', type: 'select', col: 'right', visible: v => tcsOn() && under(v, 'Sundry Debtors') && v.tcsCollectee === 'Yes', list: natureList('TCS', true) },
      { key: 'revNature', label: 'TDS/TCS nature of payment', type: 'select', col: 'right', sect: 'TDS / TCS', visible: v => (tdsOn() || tcsOn()) && revenue(v), list: natureList('', true) },
      { key: 'tdsDuty', label: 'Type of duty (TDS/TCS)', type: 'select', col: 'right', visible: v => (tdsOn() || tcsOn()) && isDuty(v) && (!v.gstHead || v.gstHead === 'Not Applicable'),
        list: () => ({ title: 'Type of Duty', items: ['Not Applicable', 'TDS', 'TCS'].map(label => ({ label })) }) },
      { key: 'dutyNature', label: 'Nature of payment (blank = any)', type: 'select', col: 'right', visible: v => (tdsOn() || tcsOn()) && isDuty(v) && (v.tdsDuty === 'TDS' || v.tdsDuty === 'TCS'), list: v => natureList(v.tdsDuty === 'TCS' ? 'TCS' : 'TDS', true)() },
      { key: 'priceLevel', label: 'Price level', type: 'select', col: 'right', sect: 'Inventory', visible: v => isParty(v) && b.d.features.priceLevels && b.d.priceLevels.length > 0,
        list: () => ({ title: 'Price Levels', items: [{ label: 'Not Applicable' }].concat(b.d.priceLevels.map(x => ({ label: x }))) }) },
      { key: 'openingAmt', label: 'Opening Balance (on ' + LK.fmtDateLong(b.company.booksFrom) + ')', type: 'amount', col: 'bottom', cls: 'short', visible: v => !revenue(v) },
      { key: 'openingSide', label: '', type: 'drcr', inline: true, cls: 'tiny', visible: v => !revenue(v) }
    ],
    onAccept: v => {
      const g = v.group === 'Primary' ? null : b.groupByName(v.group);
      if (!g && !(l && l.isPnL)) throw new Error('Select a group for the ledger');
      if (v.gstin) { const c = LK.checkGstin(v.gstin); if (!c.ok) throw new Error(c.error); }
      const opening = (v.openingSide === 'Cr' ? -1 : 1) * (v.openingAmt || 0);
      const f = { name: v.name, alias: v.alias, mailingName: v.mailingName, address: v.address, state: v.state, country: v.country, pincode: v.pincode,
        pan: v.pan, regType: v.regType, gstin: (v.gstin || '').toUpperCase(), bankName: v.bankName, accountNo: v.accountNo, ifsc: v.ifsc, opening,
        priceLevel: v.priceLevel && v.priceLevel !== 'Not Applicable' ? v.priceLevel : '' };
      if (under(v, 'Sundry Creditors')) {
        const mt = v.msmeType && v.msmeType !== 'Not Applicable' ? v.msmeType : '';
        if (mt && Number(v.msmeCreditDays) > 45) throw new Error('The agreed credit period for micro and small suppliers cannot exceed 45 days');
        Object.assign(f, { msmeType: mt, udyam: mt ? String(v.udyam || '').toUpperCase() : '', msmeActivity: mt ? (v.msmeActivity || 'Manufacturing') : '', msmeCreditDays: mt && Number(v.msmeCreditDays) > 0 ? String(Math.round(v.msmeCreditDays)) : '' });
        if (mt && f.udyam && !/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/.test(f.udyam)) throw new Error('Udyam number looks like UDYAM-GJ-01-0012345');
      }
      if (g) f.groupId = g.id;
      if (tdsOn() || tcsOn()) {
        const nid = name => { if (!name || name === 'Not Applicable') return null; const n = b.tdsNatureByName(name); if (!n) throw new Error('Nature of payment not found: ' + name); return n.id; };
        if (isDuty(v)) f.tds = v.tdsDuty === 'TDS' || v.tdsDuty === 'TCS' ? { duty: v.tdsDuty, natureId: nid(v.dutyNature) } : null;
        else if (revenue(v)) f.tds = nid(v.revNature) ? { natureId: nid(v.revNature) } : null;
        else if (tdsParty(v)) {
          const t = {};
          if (tdsOn() && v.tdsDeductee) { t.deductee = true; t.natureId = nid(v.tdsNature); if (v.tdsIgnore) t.ignoreThreshold = true; if (v.panInop) t.panInoperative = true; if (v.nonRes) t.nonResident = true;
            if (v.ldcOn) t.ldc = { no: v.ldcNo, rateBp: Math.round((v.ldcRate || 0) * 100), from: v.ldcFrom, to: v.ldcTo, limit: v.ldcLimit || 0 };
            f.deducteeType = v.deducteeType || ''; }
          if (tcsOn() && v.tcsCollectee && under(v, 'Sundry Debtors')) { t.collectee = true; if (!t.natureId) t.natureId = nid(v.tcsNature); }
          if (!t.natureId) delete t.natureId;
          f.tds = Object.keys(t).length ? t : null;
        } else f.tds = null;
        if (v.pan && !LK.PAN_RE.test(String(v.pan).toUpperCase())) throw new Error('PAN looks wrong: 5 letters, 4 digits, 1 letter');
        if (v.pan) f.pan = String(v.pan).toUpperCase();
      }
      if (b.gstOn()) {
        if (isDuty(v)) f.gst = v.gstHead && v.gstHead !== 'Not Applicable' ? { head: v.gstHead === 'SGST/UTGST' ? 'SGST' : v.gstHead } : null;
        else if (revenue(v)) f.gst = v.gstTaxability && v.gstTaxability !== 'Not Applicable'
          ? { taxability: v.gstTaxability, rate: Math.round((v.gstRate || 0) * 100), cessRate: Math.round((v.gstCess || 0) * 100), hsn: v.gstHsn, type: v.gstType, itcIneligible: v.gstInelig, rcm: v.gstRcm }
          : (v.gstApportion || v.gstRcm ? { apportion: v.gstApportion, rcm: v.gstRcm } : null);
        else if (isParty(v)) f.gst = v.partyRcm && under(v, 'Sundry Creditors') ? { rcm: true } : null;
        else f.gst = null;
        if (f.gst && f.gst.taxability === 'Taxable') { const rc = LK.gstRateCheck(f.gst.rate, App.date()); if (rc.warn) Toast.show(rc.warn); }
      }
      const res = l ? b.alterLedger(l.id, f) : b.createLedger(f);
      App.persist();
      Toast.show((l ? 'Ledger altered: ' : 'Ledger created: ') + res.name);
      return res;
    },
    after: res => {
      if (opts.onCreated) { opts.onCreated(res); App.pop(); return; }
      if (l) { App.pop(); return; }
      App.replace(ledgerForm(null, { groupName: res.groupId ? b.group(res.groupId).name : '' })); // Tally keeps you in creation mode
    },
    onDelete: l && !l.predefined ? () => { b.deleteLedger(l.id); App.persist(); Toast.show('Ledger deleted'); } : null
  });
  // Alt+C in "Under" creates a group and selects it on return
  form.cfg.fields.find(f => f.key === 'group').list = () => Object.assign(groups(), { onCreate: typed => Actions.createGroup({ name: typed, onCreated: g => { form.pendingSelect = { key: 'group', label: g.name }; } }) });
  return form;
}

function groupForm(id, opts) {
  opts = opts || {};
  const b = App.books; const g = id ? b.group(id) : null;
  const natureNames = { A: 'Assets', L: 'Liabilities', I: 'Income', E: 'Expenses' };
  const fromNature = n => Object.keys(natureNames).find(k => natureNames[k] === n);
  const values = g ? { name: g.name, alias: g.alias, under: g.parentId ? b.group(g.parentId).name : 'Primary', nature: g.nature ? natureNames[g.nature] : '', affectsGP: g.affectsGP ? 'Yes' : 'No' }
    : { name: opts.name || '', under: opts.parentName || '', nature: '', affectsGP: 'No' };
  const exclude = g ? b.groupsUnder(g.id) : new Set();
  return new FormScreen(g ? 'Group Alteration' : 'Group Creation', {
    heading: g ? 'Group Alteration' : 'Group Creation', kind: 'group', values,
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'under', label: 'Under', type: 'select', required: true, readonly: g && g.predefined,
        list: () => ({ title: 'List of Groups', items: [{ label: 'Primary', sub: 'top level' }].concat(b.d.groups.filter(x => !exclude.has(x.id)).sort((x, y) => x.name.localeCompare(y.name)).map(x => ({ label: x.name, sub: x.parentId ? b.group(x.parentId).name : 'Primary' }))) }) },
      { key: 'nature', label: 'Nature of group', type: 'select', required: true, readonly: g && g.predefined, visible: v => v.under === 'Primary',
        list: () => ({ title: 'Nature of Group', items: ['Assets', 'Expenses', 'Income', 'Liabilities'].map(x => ({ label: x })) }) },
      { key: 'affectsGP', label: 'Does it affect gross profit', type: 'yesno', readonly: g && g.predefined, visible: v => v.under === 'Primary' && (v.nature === 'Income' || v.nature === 'Expenses') }
    ],
    onAccept: v => {
      const parent = v.under === 'Primary' ? null : b.groupByName(v.under);
      if (v.under !== 'Primary' && !parent) throw new Error('Select the parent group');
      const f = { name: v.name, alias: v.alias, parentId: parent ? parent.id : null, nature: fromNature(v.nature), affectsGP: v.affectsGP };
      const res = g ? b.alterGroup(g.id, g.predefined ? { name: v.name, alias: v.alias } : f) : b.createGroup(f);
      App.persist(); Toast.show((g ? 'Group altered: ' : 'Group created: ') + res.name);
      return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: g && !g.predefined ? () => { b.deleteGroup(g.id); App.persist(); Toast.show('Group deleted'); } : null
  });
}

function voucherTypeForm(id) {
  const b = App.books; const t = id ? b.vtype(id) : null;
  return new FormScreen(t ? 'Voucher Type Alteration' : 'Voucher Type Creation', {
    heading: t ? 'Voucher Type Alteration' : 'Voucher Type Creation', kind: 'voucher type',
    values: t ? { name: t.name, base: t.base, abbr: t.abbr } : {},
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'base', label: 'Select type of voucher', type: 'select', required: true, readonly: t && t.predefined, list: () => ({ title: 'Types of Voucher', items: LK.VOUCHER_BASES.map(x => ({ label: x.name })) }) },
      { key: 'abbr', label: 'Abbreviation', type: 'text', cls: 'short' },
      { key: 'numbering', label: 'Method of voucher numbering', type: 'text', readonly: true, default: 'Automatic' }
    ],
    onAccept: v => {
      const res = t ? b.alterVoucherType(t.id, { name: v.name, abbr: v.abbr, base: v.base }) : b.createVoucherType({ name: v.name, base: v.base, abbr: v.abbr });
      App.persist(); Toast.show((t ? 'Voucher type altered: ' : 'Voucher type created: ') + res.name);
      return res;
    },
    onDelete: t && !t.predefined ? () => { b.deleteVoucherType(t.id); App.persist(); } : null
  });
}

function featuresForm() {
  const b = App.books; const f = b.d.features;
  const yn = x => x ? 'Yes' : 'No';
  const keys = ['warnNegativeCash', 'showCurBal', 'doubleEntryDefault', 'printAfterSave', 'maintainInventory', 'integrateInventory', 'multiGodowns', 'batches', 'bom', 'discountColumn', 'priceLevels', 'trackingNumbers', 'warnNegativeStock', 'orderProcessing', 'gst', 'shipTo', 'editLog', 'tds', 'tcs'];
  const values = {}; keys.forEach(k => { values[k] = yn(f[k]); });
  const inv = v => v.maintainInventory === 'Yes';
  return new FormScreen('Company Features', {
    heading: 'Company Features', subtitle: b.company.name, labelWidth: '330px', values,
    fields: [
      { key: 'warnNegativeCash', label: 'Warn when cash balance goes negative', type: 'yesno', sect: 'Accounting' },
      { key: 'showCurBal', label: 'Show current balances during voucher entry', type: 'yesno' },
      { key: 'doubleEntryDefault', label: 'Use double entry (Dr/Cr) for all voucher types', type: 'yesno' },
      { key: 'printAfterSave', label: 'Print voucher after saving', type: 'yesno' },
      { key: 'editLog', label: f.editLog ? 'Edit Log is on (it cannot be switched off)' : 'Enable Edit Log (cannot be switched off once on)', type: 'yesno', sect: 'Audit', readonly: !!f.editLog },
      { key: 'gst', label: 'Enable Goods and Services Tax (GST)', type: 'yesno', sect: 'Taxation' },
      { key: 'shipTo', label: 'Show consignee (ship to) in invoices', type: 'yesno', visible: v => v.gst === 'Yes' },
      { key: 'tds', label: 'Enable tax deducted at source (TDS)', type: 'yesno' },
      { key: 'tcs', label: 'Enable tax collected at source (TCS)', type: 'yesno' },
      { key: 'maintainInventory', label: 'Maintain inventory', type: 'yesno', col: 'right', sect: 'Inventory' },
      { key: 'integrateInventory', label: 'Integrate accounts with inventory', type: 'yesno', col: 'right', visible: inv },
      { key: 'multiGodowns', label: 'Maintain multiple godowns', type: 'yesno', col: 'right', visible: inv },
      { key: 'batches', label: 'Maintain batch-wise details', type: 'yesno', col: 'right', visible: inv },
      { key: 'bom', label: 'Use bill of materials (BoM)', type: 'yesno', col: 'right', visible: inv },
      { key: 'discountColumn', label: 'Use discount column in invoices', type: 'yesno', col: 'right', visible: inv },
      { key: 'priceLevels', label: 'Use price levels', type: 'yesno', col: 'right', visible: inv },
      { key: 'trackingNumbers', label: 'Use tracking numbers (Delivery/Receipt Notes)', type: 'yesno', col: 'right', visible: inv },
      { key: 'warnNegativeStock', label: 'Warn when stock goes negative', type: 'yesno', col: 'right', visible: inv },
      { key: 'orderProcessing', label: 'Enable order processing (Sales/Purchase Orders)', type: 'yesno', col: 'right', visible: inv },
      { key: 'billwise', label: 'Maintain bill-wise details', type: 'text', readonly: true, default: 'Coming in a v0.5.x update', sect: 'Coming in later releases' },
      { key: 'costcentres', label: 'Enable cost centres', type: 'text', readonly: true, default: 'Coming in a v0.5.x update' },
      { key: 'payroll', label: 'Maintain payroll', type: 'text', readonly: true, default: OFF.payroll }
    ],
    buttons: [{ key: 'Alt+T', label: 'GST Details', run: () => Actions.gstDetails() }, { key: 'Alt+D', label: 'TDS/TCS Details', run: () => Actions.tdsDetails() }],
    onAccept: async v => {
      const gstWasOn = !!f.gst; const tdsWas = !!(f.tds || f.tcs);
      const next = {}; for (const k of keys) next[k] = !!v[k];
      if (f.editLog) next.editLog = true;
      if (next.editLog && !f.editLog && !(await Dialog.confirm('Once the Edit Log is on it cannot be switched off. Every change will be recorded with the user, time, machine and old and new values.\n\nSwitch on the Edit Log?', 'Edit Log'))) next.editLog = false;
      b.setFeatures(next); App.persist(); Toast.show('Features saved');
      return { openGst: f.gst && (!gstWasOn || !b.company.gst), openTds: (f.tds || f.tcs) && (!tdsWas || !b.tdsSettings().tan) };
    },
    after: r => { App.pop(); if (r && r.openGst) Actions.gstDetails({ onDone: r.openTds ? () => Actions.tdsDetails() : null }); else if (r && r.openTds) Actions.tdsDetails(); }
  });
}

/* ---------------------------------------------------------------- top menus */
Menus['Alt+K'] = () => [
  { label: 'Create', mn: 'C', run: () => Actions.createCompany() },
  { label: 'Alter', mn: 'A', run: () => Actions.alterCompany(), off: !App.co },
  { label: 'Select', mn: 'S', hint: 'Alt+F3', run: () => Actions.selectCompany() },
  { label: 'Shut', mn: 'H', hint: 'Ctrl+F3', run: () => Actions.shutCompany(), off: !App.co },
  { label: 'Delete', mn: 'D', run: () => Actions.deleteCompany(), off: !App.co }
];
Menus['Alt+Y'] = () => [
  { label: 'Backup', mn: 'B', run: () => Actions.backup(), off: !App.co },
  { label: 'Restore', mn: 'R', run: () => Actions.restore() },
  { label: 'Repair', mn: 'P', hint: 'Ctrl+Alt+R', run: () => Actions.repair(), off: !App.co },
  { label: 'Data Path', mn: 'D', run: () => Actions.dataPath() }
];
Menus['Alt+Z'] = () => [
  { label: 'Synchronisation', mn: 'S', off: true, hint: 'v1.2' }, { label: 'GST: Upload Returns', mn: 'G', off: true, hint: 'v0.8' },
  { label: 'e-Invoice / e-Way Bill', mn: 'E', off: true, hint: 'v0.8' }, { label: 'Connected Banking', mn: 'B', off: true, hint: 'v1.3' }
];
Menus['Alt+O'] = () => [
  { label: 'Tally XML (masters and vouchers)', mn: 'T', run: () => Actions.importTally(), off: !App.co },
  { label: 'LedgerKey backup (as new company)', mn: 'B', run: () => Actions.restore() }
];
Menus['Alt+E'] = () => [
  { label: 'Current screen to CSV / Excel', mn: 'C', hint: 'Ctrl+E', run: () => Actions.exportCurrent('csv') },
  { label: 'Current screen to PDF', mn: 'P', run: () => Actions.exportCurrent('pdf') },
  { label: 'Masters to CSV (ledgers)', mn: 'M', run: () => Actions.exportLedgers(), off: !App.co },
  { label: 'GST return JSON (GSTR-1 / GSTR-3B on screen)', mn: 'J', run: () => { const t = App.top(); Actions.exportGstJson(t.gstJson, t.period); }, off: !(App.top() && App.top().gstJson) }
];
Menus['Alt+M'] = () => [{ label: 'E-mail', mn: 'E', off: true, hint: 'v0.9' }, { label: 'WhatsApp', mn: 'W', off: true, hint: 'v0.9' }];
Menus['Alt+P'] = () => [{ label: 'Current screen', mn: 'C', hint: 'Ctrl+P', run: () => Actions.printCurrent() }, { label: 'Save current screen as PDF', mn: 'P', run: () => Actions.exportCurrent('pdf') }];
Menus['F1'] = () => [{ label: 'Keyboard Shortcuts', mn: 'K', hint: 'Ctrl+F1', run: () => Actions.help() }, { label: 'Data Path', mn: 'D', run: () => Actions.dataPath() }, { label: 'About LedgerKey', mn: 'A', hint: 'Ctrl+Alt+B', run: () => Actions.about() }];

/* ---------------------------------------------------------------- Go To (Alt+G) and Switch To (Ctrl+G) */
const GoTo = {
  items() {
    const co = !!App.co;
    const R_ = (label, fn, kw) => ({ label, sectName: 'Reports', keywords: kw, off: !co, run: fn });
    const list = [
      R_('Balance Sheet', () => Reports.balanceSheet(), 'bs'), R_('Profit & Loss A/c', () => Reports.profitLoss(), 'pl pnl income statement'),
      R_('Trial Balance', () => Reports.trialBalance(), 'tb'), R_('Day Book', () => Reports.dayBook(), 'daybook'),
      R_('Ledger', async () => { const l = await Actions.chooseLedger('Select Ledger'); return l && Reports.ledger(l.id); }, 'ledger vouchers account'),
      R_('Group Summary', async () => { const g = await Actions.chooseGroup('Select Group'); return g && Reports.groupSummary(g.id); }),
      R_('Cash/Bank Book(s)', () => Actions.cashBankReport(), 'cash bank book'),
      R_('Ratio Analysis', () => Reports.ratios()), R_('Edit Log', () => Reports.editLog(), 'audit trail'),
      R_('Receivables (Sundry Debtors)', () => Reports.groupSummary(App.books.groupByName('Sundry Debtors').id, null, 'Receivables (Sundry Debtors)'), 'outstanding debtors'),
      R_('Payables (Sundry Creditors)', () => Reports.groupSummary(App.books.groupByName('Sundry Creditors').id, null, 'Payables (Sundry Creditors)'), 'outstanding creditors'),
      R_('Negative Ledgers', () => negativeLedgers(), 'exception'),
      R_('Chart of Accounts', () => Reports.chartGroups(), 'groups ledgers list')
    ];
    for (const base of ['Sales', 'Purchase', 'Journal', 'Payment', 'Receipt', 'Contra', 'Debit Note', 'Credit Note']) list.push(R_(base + ' Register', () => Reports.register(base), 'register'));
    const inv = co && !invOff();
    const I_ = (label, fn, kw) => ({ label, sectName: 'Inventory', keywords: kw, off: !inv, run: fn });
    list.push(I_('Stock Summary', () => Reports.stockSummary(), 'stock closing inventory'),
      I_('Stock Item Vouchers', async () => { const it = await Actions.chooseItem('Select Stock Item'); return it && Reports.itemMonthly(it.id); }, 'item monthly'),
      I_('Godown Summary', () => Reports.godownSummary(), 'location warehouse'), I_('Batch Summary', () => Reports.batchSummary(), 'expiry'),
      I_('Movement Analysis', () => Reports.movement()), I_('Ageing Analysis', () => Reports.ageing()), I_('Reorder Status', () => Reports.reorder()),
      I_('Negative Stock', () => Reports.negativeStock()), I_('Stock Items (list)', () => Reports.chartItems()),
      Object.assign(I_('Stock Query', () => Actions.stockQuery()), { action: true, hint: 'Alt+S' }),
      Object.assign(I_('Create Stock Item', () => Actions.createItem()), { action: true }), Object.assign(I_('Alter Stock Item', () => Actions.chooseItem('Alter Stock Item').then(it => it && Actions.alterItem(it.id))), { action: true }),
      Object.assign(I_('Create Stock Group', () => Actions.createStockGroup()), { action: true }), Object.assign(I_('Create Unit', () => Actions.createUnit()), { action: true }),
      Object.assign(I_('Create Godown', () => Actions.createGodown()), { action: true }), Object.assign(I_('Price List', () => Actions.priceList()), { action: true }));
    for (const base of ['Stock Journal', 'Physical Stock', 'Delivery Note', 'Receipt Note', 'Rejection In', 'Rejection Out', 'Material In', 'Material Out'])
      list.push(I_(base + ' Register', () => Reports.register(base), 'register inventory'));
    const ord = co && !ordersOff();
    list.push({ label: 'Sales Orders Outstanding', sectName: 'Inventory', keywords: 'pending orders', off: !ord, run: () => Reports.ordersOutstanding('sale') },
      { label: 'Purchase Orders Outstanding', sectName: 'Inventory', keywords: 'pending orders', off: !ord, run: () => Reports.ordersOutstanding('purchase') },
      { label: 'Sales Order Book', sectName: 'Inventory', keywords: 'register orders', off: !ord, run: () => Reports.register('Sales Order') },
      { label: 'Purchase Order Book', sectName: 'Inventory', keywords: 'register orders', off: !ord, run: () => Reports.register('Purchase Order') });
    const gst = co && !gstOff();
    const G_ = (label, fn, kw) => ({ label, sectName: 'GST', keywords: kw, off: !gst, run: fn });
    list.push(G_('GSTR-1', () => Reports.gstr1(), 'gst return outward sales'), G_('GSTR-3B', () => Reports.gstr3b(), 'gst return summary itc'),
      G_('HSN/SAC Summary', () => Reports.gstHsn(), 'gst hsn'), G_('GST Uncertain Transactions', () => Reports.gstUncertain(gstPeriodDefault(), 'GSTR-1'), 'gst mismatch incomplete'),
      Object.assign(G_('GST Details', () => Actions.gstDetails(), 'gstin registration'), { action: true }),
      Object.assign(G_('Create GST Classification', () => Actions.createGstClass(), 'hsn rate'), { action: true }));
    const M = (label, run, kw) => ({ label, sectName: 'Masters', keywords: kw, off: !co, run, action: true });
    list.push(M('Create Ledger', () => Actions.createLedger(), 'new account'), M('Alter Ledger', () => Actions.chooseLedger('Alter Ledger').then(l => l && Actions.alterLedger(l.id))),
      M('Create Group', () => Actions.createGroup()), M('Alter Group', () => Actions.chooseGroup('Alter Group').then(g => g && Actions.alterGroup(g.id))),
      M('Create Voucher Type', () => Actions.createVoucherType()), M('Voucher Types', () => App.push(Reports.chartVoucherTypes())));
    for (const bdef of LK.VOUCHER_BASES) list.push({ label: bdef.name + ' Voucher', sectName: 'Vouchers', hint: bdef.key || '', keywords: 'create entry transaction', off: !co || (bdef.invOnly && invOff()) || (!!bdef.order && ordersOff()), action: true, run: () => Actions.newVoucher(bdef.name) });
    list.push({ label: 'Company Features', sectName: 'Company', hint: 'F11', off: !co, action: true, run: () => Actions.features() },
      { label: 'Alter Company', sectName: 'Company', off: !co, action: true, run: () => Actions.alterCompany() },
      { label: 'Create Company', sectName: 'Company', action: true, run: () => Actions.createCompany() },
      { label: 'Select Company', sectName: 'Company', hint: 'Alt+F3', action: true, run: () => Actions.selectCompany() },
      { label: 'Backup', sectName: 'Data', off: !co, action: true, run: () => Actions.backup() },
      { label: 'Restore', sectName: 'Data', action: true, run: () => Actions.restore() },
      { label: 'Import Tally XML', sectName: 'Data', off: !co, action: true, run: () => Actions.importTally() },
      { label: 'Keyboard Shortcuts', sectName: 'Help', hint: 'Ctrl+F1', action: true, run: () => Actions.help() });
    return list;
  },
  async open(switchMode) {
    const all = this.items();
    const recent = (App.settings.recent || []).map(l => all.find(x => x.label === l)).filter(x => x && !x.off);
    const items = [];
    if (recent.length) { items.push({ sect: 'Recent' }); recent.forEach(x => items.push(Object.assign({}, x, { _r: true }))); }
    let sect = null;
    for (const x of all) { if (x.sectName !== sect) { sect = x.sectName; items.push({ sect }); } items.push(x); }
    const it = await pick({ title: switchMode ? 'Switch To' : 'Go To', titleRight: switchMode ? 'Ctrl+G' : 'Alt+G', items, mode: 'filter', placeholder: 'Type a report, master or voucher name' });
    if (!it || !it.run) return;
    App.addRecent(it.label);
    if (it.action) return it.run();
    const scr = await it.run();
    if (!scr) return;
    if (switchMode && App.top() instanceof ReportScreen) App.replace(scr); else App.push(scr);
  }
};

/* ---------------------------------------------------------------- actions */
const Actions = {
  needCompany() { if (!App.co) { Toast.show('Select or create a company first (Alt+F3 / Alt+K)', true); return false; } return true; },
  async selectCompany() {
    const list = await Store.list();
    if (!list.length) { Toast.show('No companies in the data folder yet. Create one with Alt+K > Create.'); return; }
    const it = await pick({ title: 'List of Companies', mode: 'filter', items: list.map(c => ({ label: c.name, value: c.id, hint: c.fyStart ? 'FY from ' + LK.fmtDate(c.fyStart) : '', off: c.broken })) });
    if (it) { try { await App.openCompany(it.value); } catch (e) { Toast.show('Could not open company: ' + e.message, true); } }
  },
  async switchCompany() {
    if (App.loaded.length < 2) return this.selectCompany();
    const it = await pick({ title: 'Select Company', items: App.loaded.map((c, i) => ({ label: c.books.company.name, value: c, mn: String(i + 1) })), selected: App.co });
    if (it) { App.setCompany(it.value); App.reset(new GatewayScreen()); }
  },
  createCompany() { App.push(companyForm(false)); },
  alterCompany() { if (this.needCompany()) App.push(companyForm(true)); },
  shutCompany() { if (this.needCompany()) App.shutCompany(); },
  async deleteCompany() {
    if (!this.needCompany()) return;
    const name = App.books.company.name;
    if (!(await Dialog.confirm('Delete company "' + name + '"?\nThe company file is moved to the Deleted folder inside the data folder.', 'Delete Company?'))) return;
    if (!(await Dialog.confirm('Are you sure? This removes "' + name + '" from the company list.', 'Delete Company?'))) return;
    await Store.remove(App.co.id); App.shutCompany(); Toast.show('Company deleted: ' + name);
  },
  features() { if (this.needCompany()) App.push(featuresForm()); },
  async changeDate() {
    const d = await Dialog.date('Change Current Date', App.date()); if (!d) return;
    App.setDate(d); App.top().show();
  },
  async changePeriod() {
    const p = App.period(); const r = await Dialog.period(p.from, p.to); if (!r) return;
    App.setPeriod(r); App.top().show();
  },
  createLedger(opts) { if (this.needCompany()) App.push(ledgerForm(null, opts)); },
  alterLedger(id) { App.push(ledgerForm(id)); },
  createGroup(opts) { if (this.needCompany()) App.push(groupForm(null, opts)); },
  alterGroup(id) { App.push(groupForm(id)); },
  createVoucherType() { if (this.needCompany()) App.push(voucherTypeForm(null)); },
  alterVoucherType(id) { App.push(voucherTypeForm(id)); },
  async chooseLedger(title) {
    if (!this.needCompany()) return null;
    const b = App.books;
    const it = await pick({ title: title || 'List of Ledgers', mode: 'filter', items: b.d.ledgers.slice().sort((x, y) => x.name.localeCompare(y.name)).map(l => ({ label: l.name, value: l, hint: l.isPnL ? 'Primary' : b.group(l.groupId).name, keywords: l.alias })) });
    return it ? it.value : null;
  },
  async chooseGroup(title) {
    if (!this.needCompany()) return null;
    const b = App.books;
    const it = await pick({ title: title || 'List of Groups', mode: 'filter', items: b.d.groups.slice().sort((x, y) => x.name.localeCompare(y.name)).map(g => ({ label: g.name, value: g, hint: g.parentId ? b.group(g.parentId).name : 'Primary' })) });
    return it ? it.value : null;
  },
  async chooseVoucherType() {
    const it = await pick({ title: 'List of Voucher Types', mode: 'filter', items: App.books.d.voucherTypes.map(t => ({ label: t.name, value: t, hint: t.base })) });
    return it ? it.value : null;
  },
  newVoucher(base) {
    if (!this.needCompany()) return;
    if (base && LK.BASE_BY_NAME[base].invOnly && invOff()) { Toast.show(INV_OFF_MSG, true); return; }
    if (base && LK.BASE_BY_NAME[base].order && ordersOff()) { Toast.show(ORD_OFF_MSG, true); return; }
    const b = App.books;
    const t = base ? b.vtypesOfBase(base)[0] : null;
    App.push(new VoucherScreen({ typeId: t ? t.id : undefined }));
  },
  async newVoucherPicker(date) {
    const it = await pick({ title: 'Voucher Type', mode: 'filter', items: App.books.d.voucherTypes.map(t => ({ label: t.name, value: t.id })) });
    if (it) App.push(new VoucherScreen({ typeId: it.value, date }));
  },
  alterVoucher(id) { App.push(new VoucherScreen({ id })); },
  cashBankIds() { const b = App.books; return ['Cash-in-Hand', 'Bank Accounts', 'Bank OD A/c'].map(n => b.groupByName(n).id); },
  cashBankReport() { return Reports.groupSummary(this.cashBankIds(), null, 'Cash/Bank Book(s)'); },
  cashBank() { App.push(this.cashBankReport()); },
  setPrintHead(info) {
    const ph = $('#print-head'); ph.innerHTML = '';
    if (App.co) ph.appendChild(h('div', { class: 'c', text: App.books.company.name }));
    if (App.co && App.books.company.address) ph.appendChild(h('div', { text: App.books.company.address }));
    ph.appendChild(h('div', { style: { fontWeight: '700', marginTop: '6px' }, text: info.title }));
    if (info.sub) ph.appendChild(h('div', { text: info.sub }));
  },
  async printCurrent() {
    const s = App.top(); if (!s) return;
    this.setPrintHead(s.printInfo());
    await Store.print();
  },
  async exportCurrent(fmt) {
    const s = App.top();
    if (!s || !s.exportRows) { Toast.show('Open a report to export it'); return; }
    const info = s.printInfo();
    const fname = (App.co ? App.books.company.name + ' - ' : '') + info.title;
    const safe = fname.replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (fmt === 'pdf') { this.setPrintHead(info); const p = await Store.printPdf({ defaultName: safe + '.pdf' }); if (p) Toast.show('Saved: ' + p); return; }
    const csv = '﻿' + s.exportRows().map(r => r.map(c => { const v = String(c == null ? '' : c); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
    const p = await Store.saveFile({ defaultName: safe + '.csv', content: csv, filters: [{ name: 'CSV (opens in Excel)', extensions: ['csv'] }] });
    if (p) Toast.show('Exported: ' + p);
  },
  async exportLedgers() {
    const b = App.books;
    const rows = [['Name', 'Alias', 'Under', 'Opening Balance', 'Dr/Cr', 'State', 'GSTIN', 'PAN']].concat(b.d.ledgers.map(l => [l.name, l.alias || '', l.isPnL ? 'Primary' : b.group(l.groupId).name,
      LK.fmtAmount(Math.abs(l.opening || 0)), (l.opening || 0) < 0 ? 'Cr' : 'Dr', l.state || '', l.gstin || '', l.pan || '']));
    const csv = '﻿' + rows.map(r => r.map(v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join(',')).join('\r\n');
    const p = await Store.saveFile({ defaultName: b.company.name.replace(/[^A-Za-z0-9 ._-]+/g, ' ') + ' - Ledgers.csv', content: csv, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (p) Toast.show('Exported: ' + p);
  },
  share() { Toast.show(OFF.share + '. For now export to PDF (Alt+E) and attach it.'); },
  async backup() {
    if (!this.needCompany()) return;
    await App.persist();
    const d = new Date(); const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
    const name = App.books.company.name.replace(/[^A-Za-z0-9 ._-]+/g, ' ').trim() + ' ' + stamp + '.lkbak';
    const p = await Store.saveToFolder({ title: 'Backup to folder', fileName: name, content: JSON.stringify(App.books.d) });
    if (p) await Dialog.alert('Backup saved:\n' + p, 'Backup');
  },
  async restore() {
    const f = await Store.openFile({ filters: [{ name: 'LedgerKey backup', extensions: ['lkbak', 'lkc', 'json'] }] });
    if (!f) return;
    let data;
    try { data = JSON.parse(f.content); if (data.format !== 'ledgerkey-company') throw new Error('not a LedgerKey backup'); new LK.Books(data); }
    catch (e) { Toast.show('Cannot restore "' + f.name + '": ' + e.message, true); return; }
    const list = await Store.list();
    let name = data.company.name, n = 2;
    while (list.some(x => LK.norm(x.name) === LK.norm(name))) name = data.company.name + ' (restored' + (n > 2 ? ' ' + n : '') + ')', n++;
    if (name !== data.company.name && !(await Dialog.confirm('A company named "' + data.company.name + '" already exists.\nRestore as "' + name + '"?', 'Restore'))) return;
    data.company.name = name;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Date.now().toString(36);
    await Store.save(id, JSON.stringify(data));
    await App.openCompany(id);
    Toast.show('Restored: ' + name);
  },
  async importTally() {
    if (!this.needCompany()) return;
    const f = await Store.openFile({ filters: [{ name: 'Tally XML export', extensions: ['xml'] }] });
    if (!f) return;
    let s;
    try { s = LK.importTallyXml(App.books, f.content); } catch (e) { Toast.show('Import failed: ' + e.message, true); return; }
    await App.persist();
    const lines = ['File: ' + f.name, 'Groups created: ' + s.groups, 'Ledgers created: ' + s.ledgers, 'Opening balances updated: ' + s.ledgersUpdated, 'Voucher types created: ' + s.voucherTypes];
    if (s.gst) lines.push('GST details (tax ledgers, rates, HSN, registration types) were imported. Check F11 > GST Details.');
    if (s.stockItems || s.units || s.stockGroups || s.godowns) lines.push('Units: ' + s.units + ' · Stock groups: ' + s.stockGroups + ' · Godowns: ' + s.godowns + ' · Stock items: ' + s.stockItems);
    lines.push('Vouchers imported: ' + s.vouchers);
    if (s.skipped.length) lines.push('', 'Skipped (' + s.skipped.length + '):', ...s.skipped.slice(0, 15), s.skipped.length > 15 ? '… and ' + (s.skipped.length - 15) + ' more' : '');
    await Dialog.alert(lines.join('\n'), 'Tally Import');
    App.top().show();
  },
  async repair() {
    if (!this.needCompany()) return;
    const issues = App.books.repair(); await App.persist();
    await Dialog.alert(issues.length ? 'Repair finished. Problems found:\n' + issues.join('\n') : 'Data verified and rewritten. No problems found.', 'Repair');
    App.top().show();
  },
  async dataPath() { await Dialog.alert('Company data is stored in:\n' + (await Store.dataDir()), 'Data Path'); },
  async about() {
    const i = await Store.info();
    await Dialog.alert('LedgerKey ' + i.version + ' (preview)\nKeyboard-first accounting with Tally-style screens and shortcuts.\n\nElectron ' + i.electron + ' · ' + i.platform + ' ' + i.arch + '\nData folder: ' + i.dataDir, 'About LedgerKey');
  },
  help() { App.push(Reports.help()); }
};

/* ---------------------------------------------------------------- boot */
async function boot() {
  TopMenu.render();
  await App.loadSettings();
  App.reset(new StartScreen());
  if (await bootV07()) return;
  const ids = App.settings.lastCompanies || [];
  const list = await Store.list();
  const cur = App.settings.current;
  for (const id of ids) {
    if (!list.some(c => c.id === id)) continue;
    try { await App.openCompany(id, { keepStack: true, noPrompt: true }); } catch (e) { console.warn('could not reopen', id, e); } // encrypted or secured companies wait for the user
  }
  if (App.loaded.length) {
    const c = App.loaded.find(x => x.id === cur) || App.loaded[0];
    App.setCompany(c); App.reset(new GatewayScreen());
  }
}
document.addEventListener('DOMContentLoaded', boot);
