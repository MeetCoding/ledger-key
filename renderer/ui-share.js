/* LedgerKey v0.9 productivity screens: e-mail (Ctrl+M) and WhatsApp (Ctrl+Alt+W) sharing, Share menu (Alt+M),
   payment reminders, e-mail settings, invoice template v2 (F12 on the printed invoice), Dashboard, SmartFind (Alt+F),
   POS billing with thermal receipts. */
'use strict';

/* ---------------------------------------------------------------- sharing */
const Share = {
  voucherOf(s) { if (s instanceof InvoicePrintScreen) return s.vid; if (s instanceof VoucherScreen && s.alterId) return s.alterId; return null; },
  async email() {
    if (!Actions.needCompany()) return;
    const b = App.books; const s = App.top(); const vid = this.voucherOf(s);
    let to = '', subject, text, name, pushed = false;
    if (vid) {
      const st = b.voucherShareText(vid); subject = st.subject; text = st.text; to = st.party && st.party.email || '';
      const v = b.voucher(vid); name = (b.gstDocNo ? b.gstDocNo(v) : v.number) + ' ' + v.date + '.pdf';
    } else if (s && s.printInfo) {
      const info = s.printInfo(); subject = b.company.name + ': ' + info.title + (info.sub ? ' (' + info.sub + ')' : '');
      text = 'Dear Sir/Madam,\n\nPlease find attached ' + info.title + (info.sub ? ' for ' + info.sub : '') + '.\n\nRegards,\n' + (b.company.mailingName || b.company.name); name = info.title + '.pdf';
    } else { Toast.show('Open a report or a voucher to e-mail it', true); return; }
    const r = await Dialog.prompt('E-mail', [{ key: 'to', label: 'To', value: to, required: true }, { key: 'cc', label: 'Cc' }, { key: 'subject', label: 'Subject', value: subject, required: true }],
      { note: 'Message:\n' + text.slice(0, 400) + '\n\nThe ' + (vid ? 'invoice' : 'report') + ' is attached as a PDF.' });
    if (!r) return;
    let list; try { list = LK.checkEmails(r.to); if (r.cc.trim()) LK.checkEmails(r.cc); } catch (e) { Toast.show(e.message, true); return; }
    if (vid && !(s instanceof InvoicePrintScreen)) { App.push(new InvoicePrintScreen(vid)); pushed = true; await new Promise(res => setTimeout(res, 120)); }
    else if (!vid) Actions.setPrintHead(s.printInfo());
    Toast.show('Sending…');
    try {
      await Store.mailSend({ to: list.join(', '), cc: r.cc.trim() || undefined, subject: r.subject, text, attachPdf: { name: name.replace(/[^A-Za-z0-9 ._-]+/g, ' ') } });
      b.recordShare({ kind: 'email', to: list.join(', '), subject: r.subject, vid, ledgerId: vid ? (b.voucherShareText(vid).party || {}).id : null });
      await App.persist(); Toast.show('E-mail sent to ' + list.join(', '));
    } catch (e) { Toast.show('E-mail not sent: ' + e.message, true); }
    finally { if (pushed) App.pop(); }
  },
  async whatsapp() {
    if (!Actions.needCompany()) return;
    const b = App.books; const s = App.top(); const vid = this.voucherOf(s);
    let phone = '', text, ledgerId = null;
    if (vid) { const st = b.voucherShareText(vid); text = st.text; if (st.party) { phone = st.party.whatsapp || st.party.mobile || st.party.phone || ''; ledgerId = st.party.id; } }
    else if (s && s.printInfo) { const info = s.printInfo(); text = b.company.name + ': ' + info.title + (info.sub ? ' (' + info.sub + ')' : ''); }
    else { Toast.show('Open a report or a voucher to share it', true); return; }
    const r = await Dialog.prompt('WhatsApp', [{ key: 'p', label: 'Mobile number', value: phone, required: true }], { note: text.slice(0, 400) + (vid ? '' : '\n\nWhatsApp links carry text only: save the report as PDF (Alt+P > Save as PDF) and attach it in WhatsApp.') });
    if (!r) return;
    let link; try { link = LK.waLink(r.p, text); } catch (e) { Toast.show(e.message, true); return; }
    await Store.openShare(link);
    b.recordShare({ kind: 'whatsapp', to: r.p, subject: text.split('\n')[0].slice(0, 80), vid, ledgerId }); await App.persist();
    Toast.show('Opening WhatsApp for ' + r.p);
  }
};

function emailSettingsForm(m) {
  return new FormScreen('E-mail Settings', {
    heading: 'E-mail Settings (SMTP)', subtitle: 'Saved on this computer only; the password is encrypted with the system key store', labelWidth: '260px', kind: 'e-mail settings',
    values: { host: m.host, port: m.port || 587, secure: m.secure ? 'Yes' : 'No', user: m.user, pass: '', from: m.from },
    fields: [
      { key: 'host', label: 'SMTP server', type: 'text', required: true, help: 'Gmail: smtp.gmail.com · Outlook: smtp.office365.com · Zoho: smtp.zoho.in' },
      { key: 'port', label: 'Port', type: 'number', help: '587 (STARTTLS) or 465 (SSL)' },
      { key: 'secure', label: 'SSL from the start (port 465)', type: 'yesno' },
      { key: 'user', label: 'User name (your e-mail address)', type: 'text' },
      { key: 'pass', label: m.hasPassword ? 'Password (blank keeps the saved one)' : 'Password or app password', type: 'password', help: 'Gmail and Outlook need an app password when two-step verification is on' },
      { key: 'from', label: 'From (name <address>)', type: 'text', help: 'e.g. Sharma Traders <accounts@sharmatraders.in>' }
    ],
    buttons: [{ key: 'Alt+T', label: 'Test Connection', run: async () => { Toast.show('Connecting…'); try { await Store.mailTest(); Toast.show('Connected to the mail server'); } catch (e) { Toast.show('Could not connect: ' + e.message, true); } } }],
    onAccept: async v => { const r = await Store.mailSet({ host: v.host, port: v.port || 587, secure: v.secure, user: v.user, pass: v.pass || undefined, from: v.from }); Toast.show('E-mail settings saved' + (r.osEncrypted ? '' : ' (the system key store is not available: the password is only obfuscated)')); return true; },
    after: () => App.pop()
  });
}

/* ---------------------------------------------------------------- payment reminders and share log */
Object.assign(Reports, {
  reminders() {
    return new ReportScreen('Payment Reminders', {
      periodMode: 'asOn', period: { from: App.period().from, to: App.date() }, detailable: false, opts: { picked: new Set(), minDays: 0 },
      sub: s => 'Debtors with bills overdue by more than ' + s.opts.minDays + ' days  ·  Space selects · Alt+E e-mails the selected · Alt+W WhatsApp for this party  ·  ' + s.opts.picked.size + ' selected',
      onKey: (s, k) => { if (k === 'Space') { const r = s.curRow(); if (r && r.d) { const p = s.opts.picked; if (p.has(r.d.ledgerId)) p.delete(r.d.ledgerId); else p.add(r.d.ledgerId); s.rebuild(); } return true; } return false; },
      buttons: s => [
        { key: 'F6', label: 'Overdue > ' + ({ 0: 15, 15: 30, 30: 60, 60: 0 })[s.opts.minDays] + ' days', run: () => { s.opts.minDays = ({ 0: 15, 15: 30, 30: 60, 60: 0 })[s.opts.minDays]; s.rebuild(); } },
        { key: 'Alt+S', label: 'Select All with E-mail', run: () => { for (const d of App.books.overdueDebtors(s.period.to, s.opts.minDays)) if (d.email) s.opts.picked.add(d.ledgerId); s.rebuild(); } },
        { key: 'Alt+E', label: 'E-mail Selected', run: () => Reminders.emailSelected(s) },
        { key: 'Alt+W', label: 'WhatsApp', run: () => { const r = s.curRow(); if (r && r.d) Reminders.whatsapp(r.d, s); } }],
      build: s => {
        const b = App.books; const list = b.overdueDebtors(s.period.to, s.opts.minDays);
        const rows = list.map(d => ({ key: d.ledgerId, d, cls: s.opts.picked.has(d.ledgerId) ? 'bold' : '', drill: () => App.push(Reports.ledger(d.ledgerId)),
          cells: [s.opts.picked.has(d.ledgerId) ? '✓' : '', d.name, d.phone, d.email, R.amt(d.balance), R.amt(d.overdue), d.oldest + ' days', d.lastReminder ? LK.fmtDate(d.lastReminder.at.slice(0, 10)) + ' (' + d.lastReminder.kind + ')' : ''] }));
        rows.push({ key: 't', cls: 'total', cells: ['', 'Total (' + list.length + ' parties)', '', '', R.amt(list.reduce((t, d) => t + d.balance, 0)), R.amt(list.reduce((t, d) => t + d.overdue, 0)), '', ''] });
        return { type: 'table', columns: [{ label: '', w: '24px' }, { label: 'Party' }, { label: 'Mobile', w: '130px' }, { label: 'E-mail', w: '200px' }, { label: 'Outstanding', cls: 'amt', w: '120px' }, { label: 'Overdue', cls: 'amt', w: '120px' }, { label: 'Oldest', w: '80px' }, { label: 'Last Reminder', w: '150px' }],
          rows, empty: 'No overdue bills. Due dates come from the voucher (Due on) or the party\'s credit days.' };
      }
    });
  },
  shareLog() {
    return new ReportScreen('Share Log', { periodMode: 'none', detailable: false, sub: () => 'E-mails sent and WhatsApp messages opened from LedgerKey',
      build: () => { const b = App.books; return { type: 'table', columns: [{ label: 'When', w: '150px' }, { label: 'How', w: '90px' }, { label: 'To', w: '220px' }, { label: 'Subject' }, { label: 'By', w: '100px' }],
        rows: b.shareLog().map(x => ({ key: x.id, drill: x.vid && b.voucher(x.vid) ? () => App.push(new VoucherScreen({ id: x.vid })) : null, cells: [x.at.slice(0, 16).replace('T', ' '), x.kind === 'email' ? 'E-mail' : 'WhatsApp', x.to, (x.purpose === 'reminder' ? 'Reminder: ' : '') + x.subject, x.by] })), empty: 'Nothing shared yet.' }; } });
  }
});
const Reminders = {
  async emailSelected(s) {
    const b = App.books; const ids = [...s.opts.picked];
    if (!ids.length) { Toast.show('Select parties with Space first', true); return; }
    const list = b.overdueDebtors(s.period.to, 0).filter(d => ids.includes(d.ledgerId));
    const noMail = list.filter(d => !d.email);
    if (!(await Dialog.confirm('Send payment reminders by e-mail to ' + (list.length - noMail.length) + ' part' + (list.length - noMail.length === 1 ? 'y' : 'ies') + '?' + (noMail.length ? '\n' + noMail.map(d => d.name).join(', ') + ' have no e-mail address and will be skipped.' : ''), 'Payment Reminders'))) return;
    let ok = 0; const fail = [];
    for (const d of list) {
      if (!d.email) continue;
      const m = b.reminderText(d.ledgerId, s.period.to);
      try { await Store.mailSend({ to: d.email, subject: m.subject, text: m.body }); b.recordShare({ kind: 'email', to: d.email, subject: m.subject, ledgerId: d.ledgerId, purpose: 'reminder' }); ok++; }
      catch (e) { fail.push(d.name + ': ' + e.message); if (/Set up e-mail/.test(e.message)) break; }
    }
    await App.persist(); s.opts.picked.clear(); s.rebuild();
    Toast.show(ok + ' reminder(s) sent' + (fail.length ? '; not sent: ' + fail.slice(0, 2).join('; ') : ''), !!fail.length);
  },
  async whatsapp(d, s) {
    const b = App.books; const m = b.reminderText(d.ledgerId, s.period.to);
    const r = await Dialog.prompt('WhatsApp Reminder: ' + d.name, [{ key: 'p', label: 'Mobile number', value: d.phone, required: true }], { note: m.body.slice(0, 500) });
    if (!r) return;
    let link; try { link = LK.waLink(r.p, m.body); } catch (e) { Toast.show(e.message, true); return; }
    await Store.openShare(link); b.recordShare({ kind: 'whatsapp', to: r.p, subject: m.subject, ledgerId: d.ledgerId, purpose: 'reminder' }); await App.persist(); s.rebuild();
    Toast.show('Opening WhatsApp for ' + d.name);
  }
};

/* ---------------------------------------------------------------- invoice template v2 */
function invoiceTemplateForm() {
  const b = App.books; const c = b.printConfig(); const cf = c.customFields || [];
  const vals = { copies: c.copies, header: c.header, footer: c.footer, terms: c.terms, declaration: c.declaration, signatory: c.signatory, wmText: c.watermark.text, wmOpacity: c.watermark.opacity,
    showBank: c.showBankDetails ? 'Yes' : 'No', thermal: String(c.thermalWidth), posFooter: c.posFooter };
  for (let i = 0; i < 4; i++) { vals['cfL' + i] = (cf[i] || {}).label || ''; vals['cfV' + i] = (cf[i] || {}).value || ''; }
  const images = () => 'Logos: ' + (c.logos.length + (b.company.logo ? 1 : 0)) + ' · Signature: ' + (c.signature ? 'yes' : 'no') + ' · Watermark image: ' + (c.watermark.image ? 'yes' : 'no');
  const setImg = async (fn) => { try { const f = await Store.openImage(); if (!f) return; fn(f.dataUrl); await App.persist(); Toast.show('Image set: ' + f.name); } catch (e) { Toast.show(e.message, true); } };
  return new FormScreen('Invoice Template', {
    heading: 'Invoice Template', subtitle: images(), labelWidth: '230px', kind: 'invoice template',
    values: vals,
    fields: [
      { key: 'copies', label: 'Copies (1-3)', type: 'number', sect: 'Layout' },
      { key: 'header', label: 'Header line', type: 'text', help: 'Printed above the title, e.g. "Subject to Ahmedabad jurisdiction"' },
      { key: 'declaration', label: 'Declaration', type: 'text' },
      { key: 'terms', label: 'Terms and conditions', type: 'text' },
      { key: 'footer', label: 'Footer', type: 'text' },
      { key: 'signatory', label: 'Signatory', type: 'text' },
      { key: 'showBank', label: 'Print company bank details', type: 'yesno', help: 'The first bank ledger with an account number and IFSC' },
      { key: 'wmText', label: 'Watermark text', type: 'text', sect: 'Watermark' },
      { key: 'wmOpacity', label: 'Watermark strength (3-40%)', type: 'number' },
      { key: 'cfL0', label: 'Custom field 1: label', type: 'text', col: 'right', sect: 'Custom fields (printed with invoice details)' }, { key: 'cfV0', label: 'value', type: 'text', col: 'right' },
      { key: 'cfL1', label: 'Custom field 2: label', type: 'text', col: 'right' }, { key: 'cfV1', label: 'value', type: 'text', col: 'right' },
      { key: 'cfL2', label: 'Custom field 3: label', type: 'text', col: 'right' }, { key: 'cfV2', label: 'value', type: 'text', col: 'right' },
      { key: 'cfL3', label: 'Custom field 4: label', type: 'text', col: 'right' }, { key: 'cfV3', label: 'value', type: 'text', col: 'right' },
      { key: 'thermal', label: 'Thermal paper width (mm)', type: 'select', col: 'right', sect: 'POS receipts', list: () => ({ title: 'Paper Width', items: [{ label: '80' }, { label: '58' }] }) },
      { key: 'posFooter', label: 'Receipt footer', type: 'text', col: 'right' }
    ],
    buttons: [
      { key: 'Alt+O', label: 'Company Logo', run: () => setImg(d => b.setPrintConfig({ companyLogo: d })) },
      { key: 'Alt+L', label: 'Add Logo', run: () => { if (c.logos.length >= 3) { Toast.show('Up to 3 extra logos', true); return; } setImg(d => { c.logos.push(d); b.setPrintConfig({ logos: c.logos }); }); } },
      { key: 'Alt+S', label: 'Signature', run: () => setImg(d => { c.signature = d; b.setPrintConfig({ signature: d }); }) },
      { key: 'Alt+W', label: 'Watermark Image', run: () => setImg(d => { c.watermark.image = d; b.setPrintConfig({ watermark: { image: d } }); }) },
      { key: 'Alt+K', label: 'Clear Images', run: async () => { if (await Dialog.confirm('Remove the extra logos, signature and watermark image?', 'Clear Images')) { c.logos = []; c.signature = ''; c.watermark.image = ''; b.setPrintConfig({ logos: [], signature: '', watermark: { image: '' } }); await App.persist(); Toast.show('Images removed'); } } }],
    onAccept: async v => {
      const customFields = [0, 1, 2, 3].map(i => ({ label: v['cfL' + i], value: v['cfV' + i] }));
      b.setPrintConfig({ copies: v.copies || 1, header: v.header, footer: v.footer, terms: v.terms, declaration: v.declaration, signatory: v.signatory || 'Authorised Signatory', customFields,
        watermark: { text: v.wmText, opacity: v.wmOpacity || 8 }, showBankDetails: v.showBank, thermalWidth: +v.thermal || 80, posFooter: v.posFooter });
      await App.persist(); Toast.show('Invoice template saved'); return true;
    },
    after: () => App.pop()
  });
}
(function extendInvoicePrint() {
  const P = InvoicePrintScreen.prototype;
  P.cfg = function () { return this.b.printConfig(); };
  P.configure_ = function () { App.push(invoiceTemplateForm()); };
  const sheet = P.sheet;
  P.sheet = function (v, copyLabel) {
    const el = sheet.call(this, v, copyLabel);
    const c = this.cfg(); const b = this.b;
    if (c.header) el.insertBefore(h('div', { class: 'inv-hdr', text: c.header }), el.firstChild);
    if (c.logos && c.logos.length) { const top = el.querySelector('.inv-top'); if (top) top.appendChild(h('div', { class: 'inv-logos' }, c.logos.map(src => h('img', { src, alt: '' })))); }
    const meta = el.querySelector('table.inv-meta tbody');
    if (meta) for (const f of c.customFields || []) meta.appendChild(h('tr', null, h('td', { class: 'k', text: f.label }), h('td', { class: 'v', text: f.value })));
    const foot = el.querySelector('.inv-foot');
    const bank = c.showBankDetails ? b.invoiceBank() : null;
    if (foot && (bank || c.terms)) {
      el.insertBefore(h('div', { class: 'inv-words inv-extra' }, bank ? h('div', null, h('span', { class: 'lbl', text: 'Company\'s Bank Details: ' }), h('b', { text: (bank.bankName || bank.name) + ', A/c No. ' + bank.accountNo + ', IFSC ' + bank.ifsc })) : null,
        c.terms ? h('div', null, h('span', { class: 'lbl', text: 'Terms: ' }), h('span', { text: c.terms })) : null), foot);
    }
    const sign = el.querySelector('.inv-foot .sign');
    if (sign) {
      if (c.signature) { const sp = sign.querySelector('.sp'); if (sp) sp.replaceWith(h('img', { class: 'inv-sign', src: c.signature, alt: '' })); }
      if (c.signatory && sign.lastChild) sign.lastChild.textContent = c.signatory;
    }
    if (c.footer) { const n = el.querySelector('.inv-note'); if (n) n.textContent = c.footer; }
    if (c.watermark.text || c.watermark.image) {
      el.classList.add('inv-has-wm');
      el.appendChild(h('div', { class: 'inv-wm', style: 'opacity:' + (c.watermark.opacity / 100) }, c.watermark.image ? h('img', { src: c.watermark.image, alt: '' }) : h('span', { text: c.watermark.text })));
    }
    return el;
  };
})();

/* ---------------------------------------------------------------- Dashboard */
class DashboardScreen extends Screen {
  constructor() { super('Dashboard'); this.sel = 0; this.asOf = App.date(); }
  mount() { this.root = h('div', { class: 'dash' }); this.el.appendChild(this.root); }
  show() { this.render(); App.chrome(); }
  printInfo() { return { title: 'Dashboard', sub: 'as on ' + LK.fmtDate(this.asOf) }; }
  tiles(d) {
    const b = App.books; const A = p => LK.fmtAmount(p); const pct = (a, b2) => b2 ? Math.round((a - b2) * 100 / Math.abs(b2)) + '%' : '';
    const f = App.period(); const fy = { from: d.fyFrom, to: d.asOf };
    const t = [
      { title: 'Cash and Bank', value: A(d.cashTotal + d.bankTotal), lines: d.cash.concat(d.bank).slice(0, 4).map(x => [x.name, LK.fmtDrCr(x.amount)]), go: () => Reports.groupSummary(b.groupByName('Bank Accounts').id, fy) },
      { title: 'Receivables', value: A(d.receivable), lines: [['Overdue', A(d.ageing.overdue)], ['0-30 days', A(d.ageing.buckets[0])], ['31-60 days', A(d.ageing.buckets[1])], ['61-90 days', A(d.ageing.buckets[2])], ['Over 90 days', A(d.ageing.buckets[3])]], go: () => Reports.reminders() },
      { title: 'Payables', value: A(d.payable), lines: [], go: () => Reports.groupSummary(b.groupByName('Sundry Creditors').id, fy) },
      { title: 'Sales this month', value: A(d.salesMonth), lines: [['Last month', A(d.salesPrevMonth)], ['Change', pct(d.salesMonth, d.salesPrevMonth)], ['This year', A(d.salesYear)]], go: () => Reports.register('Sales', { from: d.asOf.slice(0, 8) + '01', to: d.asOf }), chart: d.months.map(m => m.sales) },
      { title: 'Purchases this month', value: A(d.purchaseMonth), lines: [], go: () => Reports.register('Purchase', { from: d.asOf.slice(0, 8) + '01', to: d.asOf }), chart: d.months.map(m => m.purchase) },
      { title: d.netProfit >= 0 ? 'Net profit (year)' : 'Net loss (year)', value: A(Math.abs(d.netProfit)), lines: [['Gross profit', LK.fmtAmount(d.grossProfit)]], go: () => Reports.profitLoss(fy) },
      b.gstOn() ? { title: d.gstNet >= 0 ? 'GST payable (ledger balance)' : 'GST input credit (ledger balance)', value: A(Math.abs(d.gstNet)), lines: [], go: () => Reports.gstr3b ? Reports.gstr3b() : null } : null,
      (b.tdsOn() || b.tcsOn()) ? { title: 'TDS/TCS payable', value: A(d.tdsPayable), lines: [], go: () => Reports.tdsPayable() } : null,
      d.stock !== null ? { title: 'Closing stock', value: A(d.stock), lines: d.lowStock ? [['Items below reorder level', String(d.lowStock)]] : [], go: () => Reports.stockSummary(fy) } : null,
      { title: 'Top overdue debtors', value: d.topOverdue.length ? A(d.topOverdue.reduce((s, x) => s + x.overdue, 0)) : 'None', lines: d.topOverdue.map(x => [x.name, A(x.overdue) + ' · ' + x.oldest + 'd']), go: () => Reports.reminders() },
      { title: 'Today', value: d.vouchersToday + ' voucher' + (d.vouchersToday === 1 ? '' : 's'), lines: [], go: () => Reports.dayBook({ from: d.asOf, to: d.asOf }) }
    ].filter(Boolean);
    void f; return t;
  }
  render() {
    const b = App.books; this.root.innerHTML = '';
    let d; try { d = b.dashboard(this.asOf); } catch (e) { this.root.appendChild(h('div', { class: 'empty-note', text: e.message })); return; }
    this.list = this.tiles(d); if (this.sel >= this.list.length) this.sel = 0;
    this.root.appendChild(h('div', { class: 'dash-head' }, h('b', { text: b.company.name }), ' · as on ' + LK.fmtDate(this.asOf) + '  ·  arrows move · Enter opens · F2 date · F5 refresh'));
    const grid = h('div', { class: 'dash-grid', role: 'grid' });
    this.list.forEach((t, i) => {
      const max = t.chart ? Math.max(1, ...t.chart.map(Math.abs)) : 1;
      grid.appendChild(h('div', { class: 'dash-tile' + (i === this.sel ? ' sel' : ''), role: 'gridcell', tabindex: '-1', 'aria-selected': i === this.sel ? 'true' : 'false', onclick: () => { this.sel = i; this.open(); } },
        h('div', { class: 'dt-title', text: t.title }), h('div', { class: 'dt-value', text: t.value }),
        t.chart ? h('div', { class: 'dt-chart', 'aria-hidden': 'true' }, t.chart.map((x, j) => h('span', { style: 'height:' + Math.round(Math.abs(x) * 100 / max) + '%', title: d.months[j].month + ': ' + LK.fmtAmount(x) }))) : null,
        h('div', { class: 'dt-lines' }, t.lines.map(([k, x]) => h('div', null, h('span', { text: k }), h('span', { text: x }))))));
    });
    this.root.appendChild(grid);
  }
  open() { const t = this.list[this.sel]; if (!t || !t.go) return; const s = t.go(); if (s) App.push(s); }
  cols() { const g = this.root.querySelector('.dash-grid'); if (!g) return 3; return Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').length); }
  buttons() { return [{ key: 'F2', label: 'Date', run: async () => { const d = await Dialog.date('Dashboard as on', this.asOf); if (d) { this.asOf = d; this.render(); } } }, { key: 'F5', label: 'Refresh', run: () => this.render() }]; }
  onKey(k) {
    const n = this.list ? this.list.length : 0; const c = this.cols();
    const mv = d => { this.sel = Math.max(0, Math.min(n - 1, this.sel + d)); this.render(); return true; };
    if (k === 'ArrowRight') return mv(1); if (k === 'ArrowLeft') return mv(-1); if (k === 'ArrowDown') return mv(c); if (k === 'ArrowUp') return mv(-c);
    if (k === 'Enter') { this.open(); return true; }
    return false;
  }
}

/* ---------------------------------------------------------------- SmartFind (Alt+F) */
const SmartFind = {
  open() {
    if (!Actions.needCompany()) return;
    const b = App.books;
    const inp = h('input', { class: 'sf-in', type: 'text', placeholder: 'Ledger, item, group, voucher no., reference, amount, narration, GSTIN or a report', 'aria-label': 'SmartFind search' });
    const list = h('div', { class: 'sf-list', role: 'listbox' });
    let res = [], sel = 0;
    const reports = GoTo.items().filter(x => !x.off && x.run);
    const run = () => {
      const q = inp.value.trim(); sel = 0;
      res = q ? b.smartFind(q, 25) : [];
      if (q) for (const r of reports) { const sc = LK.fuzzyScore(q, r.label); if (sc > 300) res.push({ kind: 'report', label: r.label, sub: r.sectName || 'Report', score: sc - 50, item: r }); }
      res.sort((a, c) => c.score - a.score); res = res.slice(0, 25);
      paint();
    };
    const KIND = { ledger: 'Ledger', group: 'Group', item: 'Stock Item', vtype: 'Voucher Type', voucher: 'Voucher', report: 'Go To' };
    const paint = () => {
      list.innerHTML = '';
      if (!res.length) { list.appendChild(h('div', { class: 'sf-empty', text: inp.value.trim() ? 'No matches' : 'Start typing. Initials work too: "sd" finds Sundry Debtors.' })); return; }
      res.forEach((r, i) => list.appendChild(h('div', { class: 'sf-row' + (i === sel ? ' sel' : ''), role: 'option', 'aria-selected': i === sel ? 'true' : 'false', onclick: () => { sel = i; go(); } },
        h('span', { class: 'sf-k', text: KIND[r.kind] || r.kind }), h('span', { class: 'sf-l', text: r.label }), h('span', { class: 'sf-s', text: r.sub || '' }))));
      const el = list.children[sel]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    };
    const go = async () => {
      const r = res[sel]; if (!r) return;
      Overlay.pop(o);
      if (r.kind === 'ledger') App.push(Reports.ledger(r.id));
      else if (r.kind === 'group') App.push(Reports.groupSummary(r.id));
      else if (r.kind === 'item') App.push(Reports.itemVouchers(r.id, App.period()));
      else if (r.kind === 'voucher') App.push(new VoucherScreen({ id: r.id }));
      else if (r.kind === 'vtype') { const t = b.vtype(r.id); App.push(Reports.register(t.base === t.name ? t.base : t.base, App.period())); }
      else if (r.kind === 'report') { if (r.item.action) return r.item.run(); const s = await r.item.run(); if (s) App.push(s); }
    };
    inp.addEventListener('input', run);
    const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog sf', role: 'dialog', 'aria-label': 'SmartFind' }, h('div', { class: 'd-title', text: 'SmartFind' }), inp, list,
        h('div', { class: 'd-keys' }, h('span', null, h('b', null, '↑↓'), ' Move'), h('span', null, h('b', null, 'Enter'), ' Open'), h('span', null, h('b', null, 'Esc'), ' Close')))),
      focus: () => inp.focus(),
      onKey: k => {
        if (k === 'Escape') { Overlay.pop(o); return true; }
        if (k === 'ArrowDown') { if (res.length) { sel = (sel + 1) % res.length; paint(); } return true; }
        if (k === 'ArrowUp') { if (res.length) { sel = (sel - 1 + res.length) % res.length; paint(); } return true; }
        if (k === 'Enter') { go(); return true; }
        return false;
      } };
    Overlay.push(o); paint();
  }
};

/* ---------------------------------------------------------------- POS billing */
class PosScreen extends Screen {
  constructor() {
    super('POS Billing');
    const b = App.books;
    this.lines = []; this.sel = -1; this.customer = null; this.date = App.date();
    const sl = b.d.ledgers.filter(l => l.groupId && b.isUnder(l.groupId, 'Sales Accounts'));
    this.salesId = (App.settings.posSales && b.ledger(App.settings.posSales)) ? App.settings.posSales : (sl[0] && sl[0].id);
    const banks = b.bankLedgers(); this.bankId = (App.settings.posBank && b.ledger(App.settings.posBank)) ? App.settings.posBank : (banks[0] && banks[0].id);
  }
  get b() { return App.books; }
  mount() {
    this.inp = h('input', { class: 'pos-in', type: 'text', placeholder: 'Scan a barcode or type an item (3*name for quantity 3)', 'aria-label': 'Item or barcode' });
    this.body = h('div', { class: 'pos-body' });
    this.el.appendChild(h('div', { class: 'pos' }, h('div', { class: 'pos-bar' }, this.inp), this.body));
  }
  show() { this.render(); App.chrome(); this.focus(); }
  focus() { if (this.inp) this.inp.focus(); }
  printInfo() { return { title: 'POS Billing', sub: '' }; }
  preview() {
    if (!this.lines.length || !this.salesId) return null;
    try { return this.b.posSale({ date: this.date, items: this.lines.map(l => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, discBp: l.discBp })), payments: [], customerId: this.customer, salesLedgerId: this.salesId, roundOff: true }, { preview: true }); }
    catch (e) { return { error: e.message }; }
  }
  render() {
    const b = this.b; this.body.innerHTML = '';
    const p = this.preview();
    const unit = id => { const it = b.item(id); const u = it && b.unit(it.unitId); return u ? u.symbol : ''; };
    const tbl = h('table', { class: 'rt pos-lines' }, h('thead', null, h('tr', null, ['#', 'Item', 'Qty', 'Rate', 'Disc %', 'Amount'].map((x, i) => h('th', { class: i > 1 ? 'amt' : '', text: x })))),
      h('tbody', null, this.lines.map((l, i) => { const it = b.item(l.itemId); const amt = p && p.items ? p.items[i].amount : 0;
        return h('tr', { class: i === this.sel ? 'sel' : '' }, h('td', { text: String(i + 1) }), h('td', { text: it.name }), h('td', { class: 'amt', text: b.fmtQty(l.qty, it.unitId) + ' ' + unit(l.itemId) }),
          h('td', { class: 'amt', text: LK.fmtAmount(l.rate) }), h('td', { class: 'amt', text: l.discBp ? (l.discBp / 100) + '%' : '' }), h('td', { class: 'amt', text: LK.fmtAmount(amt) })); })));
    const tot = h('div', { class: 'pos-tot' },
      h('div', null, h('span', { text: 'Items' }), h('b', { text: p && p.items ? LK.fmtAmount(p.itemTotal) : '0.00' })),
      h('div', null, h('span', { text: 'Tax' }), h('b', { text: p && p.items ? LK.fmtAmount(p.tax) : '0.00' })),
      p && p.roundOff ? h('div', null, h('span', { text: 'Round off' }), h('b', { text: LK.fmtAmount(p.roundOff) })) : null,
      h('div', { class: 'pos-grand' }, h('span', { text: 'Total' }), h('b', { text: p && p.items ? LK.fmtAmount(p.total) : '0.00' })),
      p && p.error ? h('div', { class: 'neg', text: p.error }) : null,
      h('div', { class: 'muted', text: 'Sales: ' + (this.salesId ? b.ledger(this.salesId).name : '— (Alt+L)') + ' · Card/UPI to: ' + (this.bankId ? b.ledger(this.bankId).name : '— (Alt+B)') + (this.customer ? ' · Customer: ' + b.ledger(this.customer).name : '') }));
    this.body.appendChild(h('div', { class: 'pos-grid' }, h('div', null, tbl, !this.lines.length ? h('div', { class: 'empty-note', text: 'No items yet. Scan or type an item name and press Enter.' }) : null), tot));
  }
  async addFromInput() {
    const b = this.b; let q = this.inp.value.trim(); if (!q) { if (this.lines.length) this.pay(); return; }
    let qty = 1; const m = /^(\d+(?:\.\d+)?)\s*[*x]\s*(.+)$/i.exec(q); if (m) { qty = parseFloat(m[1]); q = m[2].trim(); }
    let it = b.itemByName(q) || b.d.items.find(x => x.partNo && x.partNo === q);
    if (!it) {
      const cands = b.d.items.map(x => ({ x, s: Math.max(LK.fuzzyScore(q, x.name), x.alias ? LK.fuzzyScore(q, x.alias) : 0) })).filter(c => c.s > 0).sort((a, c) => c.s - a.s);
      if (!cands.length) { Toast.show('No item matches "' + q + '"', true); return; }
      if (cands.length === 1 || cands[0].s >= 800) it = cands[0].x;
      else { const r = await pick({ title: 'Select Item', mode: 'filter', items: cands.slice(0, 50).map(c => ({ label: c.x.name, value: c.x, hint: c.x.stdPrice ? LK.fmtAmount(c.x.stdPrice) : '' })) }); if (!r) { this.focus(); return; } it = r.value; }
    }
    const rate = (this.customer && b.ledger(this.customer).priceLevel && b.priceFor(it.id, b.ledger(this.customer).priceLevel, this.date, qty * LK.QTY_UNIT) || {}).rate || it.stdPrice || 0;
    const ex = this.lines.find(l => l.itemId === it.id && l.rate === rate && !l.discBp);
    if (ex) ex.qty += Math.round(qty * LK.QTY_UNIT); else this.lines.push({ itemId: it.id, qty: Math.round(qty * LK.QTY_UNIT), rate, discBp: 0 });
    this.sel = ex ? this.lines.indexOf(ex) : this.lines.length - 1;
    if (!rate) Toast.show(it.name + ' has no selling price: Alt+R sets the rate', true);
    this.inp.value = ''; this.render(); this.focus();
  }
  async editLine(what) {
    const l = this.lines[this.sel]; if (!l) { Toast.show('Select a line with the arrow keys', true); return; }
    const b = this.b; const it = b.item(l.itemId);
    const lab = { qty: 'Quantity', rate: 'Rate', disc: 'Discount %' }[what];
    const cur = what === 'qty' ? b.fmtQty(l.qty, it.unitId) : what === 'rate' ? LK.fmtAmount(l.rate) : String(l.discBp / 100);
    const r = await Dialog.prompt(lab + ': ' + it.name, [{ key: 'x', label: lab, value: cur, required: true }]); this.focus(); if (!r) return;
    const n = parseFloat(String(r.x).replace(/,/g, '')); if (!(n >= 0)) { Toast.show('Enter a number', true); return; }
    if (what === 'qty') { if (!n) this.lines.splice(this.sel, 1); else l.qty = Math.round(n * LK.QTY_UNIT); }
    if (what === 'rate') l.rate = Math.round(n * 100);
    if (what === 'disc') l.discBp = Math.min(10000, Math.round(n * 100));
    this.sel = Math.min(this.sel, this.lines.length - 1); this.render();
  }
  async pay() {
    const b = this.b; const p = this.preview();
    if (!p || p.error) { Toast.show(p ? p.error : 'Add items first', true); return; }
    const r = await Dialog.prompt('Payment: ' + LK.fmtAmount(p.total), [
      { key: 'cash', label: 'Cash received (tendered)', value: LK.fmtAmount(p.total) }, { key: 'card', label: 'Card' }, { key: 'upi', label: 'UPI' }],
      { note: 'Total ' + LK.fmtAmount(p.total) + '. Change is worked out from the cash tendered.' + (this.customer ? ' Any balance goes to ' + b.ledger(this.customer).name + '.' : '') });
    this.focus(); if (!r) return;
    const amt = x => LK.parseAmount(String(x || '0')) || 0;
    const card = amt(r.card), upi = amt(r.upi), tendered = amt(r.cash);
    if ((card || upi) && !this.bankId) { Toast.show('Choose the bank account for card/UPI (Alt+B)', true); return; }
    const cashPart = Math.max(0, Math.min(tendered, p.total - card - upi));
    const change = tendered - cashPart;
    const cash = b.d.ledgers.find(l => l.groupId && b.isUnder(l.groupId, 'Cash-in-Hand'));
    const payments = [cashPart ? { ledgerId: cash.id, amount: cashPart } : null, card ? { ledgerId: this.bankId, amount: card } : null, upi ? { ledgerId: this.bankId, amount: upi } : null].filter(Boolean);
    let res; try {
      res = b.posSale({ date: this.date, items: this.lines.map(l => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, discBp: l.discBp })), payments, customerId: this.customer, salesLedgerId: this.salesId, roundOff: true, tendered });
    } catch (e) { Toast.show(e.message, true); return; }
    await App.persist();
    App.settings.posSales = this.salesId; App.settings.posBank = this.bankId; Store.setSettings(App.settings);
    const label = b.voucherLabel(res.voucher);
    this.lines = []; this.sel = -1; this.customer = null; this.render();
    Toast.show('Saved: ' + label + (change > 0 ? '  ·  Change to return: ' + LK.fmtAmount(change) : ''));
    if (await Dialog.confirm('Print the receipt?' + (change > 0 ? '\nChange to return: ' + LK.fmtAmount(change) : ''), label)) App.push(new ThermalReceiptScreen(res.voucher.id, change));
    else this.focus();
  }
  buttons() {
    return [
      { key: 'Ctrl+A', label: 'Payment', run: () => this.pay() },
      { key: 'Alt+Q', label: 'Quantity', run: () => this.editLine('qty') }, { key: 'Alt+R', label: 'Rate', run: () => this.editLine('rate') }, { key: 'Alt+D', label: 'Discount %', run: () => this.editLine('disc') },
      { key: 'Ctrl+D', label: 'Remove Line', run: () => { if (this.sel >= 0) { this.lines.splice(this.sel, 1); this.sel = Math.min(this.sel, this.lines.length - 1); this.render(); } } },
      { key: 'Alt+C', label: 'Customer', run: async () => { const b = this.b; const it = await pick({ title: 'Customer (credit sale)', mode: 'filter', items: [{ label: 'Walk-in (no customer)', value: null }].concat(b.sundryDebtors().map(l => ({ label: l.name, value: l.id }))) }); if (it) { this.customer = it.value; this.render(); } this.focus(); } },
      { key: 'Alt+L', label: 'Sales Ledger', run: async () => { const b = this.b; const it = await pick({ title: 'Sales Ledger', items: b.d.ledgers.filter(l => l.groupId && b.isUnder(l.groupId, 'Sales Accounts')).map(l => ({ label: l.name, value: l.id })) }); if (it) { this.salesId = it.value; this.render(); } this.focus(); } },
      { key: 'Alt+B', label: 'Card/UPI Bank', run: async () => { const l = await BankUI.chooseBank('Card/UPI Account'); if (l) { this.bankId = l.id; this.render(); } this.focus(); } },
      { key: 'F2', label: 'Date', run: async () => { const d = await Dialog.date('Bill date', this.date); if (d) { this.date = d; this.render(); } this.focus(); } }];
  }
  onKey(k) {
    if (k === 'Enter') { this.addFromInput(); return true; }
    if (k === 'ArrowDown') { if (this.lines.length) { this.sel = Math.min(this.lines.length - 1, this.sel + 1); this.render(); } return true; }
    if (k === 'ArrowUp') { if (this.lines.length) { this.sel = Math.max(0, this.sel - 1); this.render(); } return true; }
    if (k === 'Escape') { if (this.lines.length) { Dialog.confirm('Discard this bill?', 'POS').then(y => { if (y) App.pop(); else this.focus(); }); return true; } App.pop(); return true; }
    return false;
  }
}
class ThermalReceiptScreen extends Screen {
  constructor(vid, change) { super('POS Receipt'); this.vid = vid; this.change = change || 0; }
  mount() { this.root = h('div', { class: 'inv-wrap' }); this.el.appendChild(this.root); }
  show() { this.render(); App.chrome(); }
  printInfo() { return { title: 'POS Receipt', sub: '' }; }
  buttons() { return [{ key: 'Ctrl+P', label: 'Print', run: () => this.print() }]; }
  onKey(k) { if (k === 'Enter' || k === 'Y') { this.print(); return true; } return false; }
  async print() { $('#print-head').innerHTML = ''; document.body.classList.add('print-thermal'); try { await Store.print(); } finally { document.body.classList.remove('print-thermal'); } }
  render() {
    const b = App.books; const v = b.voucher(this.vid); const c = b.printConfig(); const co = b.company; const cg = b.companyGst ? b.companyGst() : {};
    this.root.innerHTML = ''; if (!v) return;
    const g = b.gstOn() ? b.gstInfo(v) : null;
    const line = (k, x, cls) => h('div', { class: 'th-row ' + (cls || '') }, h('span', { text: k }), h('span', { text: x }));
    const items = (v.items || []).map(x => { const it = b.item(x.itemId); return h('div', { class: 'th-item' }, h('div', { text: it ? it.name : '?' }), line('  ' + b.fmtQty(x.qty, it && it.unitId) + ' x ' + LK.fmtAmount(x.rate) + (x.discBp ? ' -' + x.discBp / 100 + '%' : ''), LK.fmtAmount(x.amount))); });
    const taxes = v.entries.filter(e => b.taxHead && b.taxHead(e.ledgerId)).map(e => line(b.ledger(e.ledgerId).name, LK.fmtAmount(-e.amount)));
    const ro = v.entries.find(e => (b.ledger(e.ledgerId) || {}).name === 'Round Off');
    const total = v.entries.filter(e => e.amount > 0).reduce((t, e) => t + e.amount, 0);
    const pays = (v.posPay ? v.posPay.payments : []).map(p => line(b.isCash(p.ledgerId) ? 'Cash' : (b.ledger(p.ledgerId) || {}).name, LK.fmtAmount(p.amount)));
    const upi = b.bankSettings && b.bankSettings().upiOnInvoices && v.partyId && !b.isCashBank(v.partyId) ? b.upiForVoucher(v) : null;
    this.root.appendChild(h('div', { class: 'th-sheet w' + c.thermalWidth, 'data-notr': true },
      h('div', { class: 'th-c th-b', text: cg.tradeName || co.mailingName || co.name }), co.address ? h('div', { class: 'th-c', text: co.address }) : null,
      cg.gstin ? h('div', { class: 'th-c', text: 'GSTIN ' + cg.gstin }) : null, co.phone || co.mobile ? h('div', { class: 'th-c', text: 'Ph ' + (co.phone || co.mobile) }) : null,
      h('div', { class: 'th-c th-b', text: g && g.status !== 'none' ? 'TAX INVOICE' : 'BILL' }), h('hr'),
      line('Bill ' + (b.gstDocNo ? b.gstDocNo(v) : v.number), LK.fmtDate(v.date)), h('hr'), ...items, h('hr'),
      ...taxes, ro ? line('Round off', LK.fmtAmount(-ro.amount)) : null, line('TOTAL', LK.fmtAmount(total), 'th-b th-big'), h('hr'), ...pays,
      v.posPay && v.posPay.tendered ? line('Tendered', LK.fmtAmount(v.posPay.tendered)) : null, this.change > 0 ? line('Change', LK.fmtAmount(this.change)) : null,
      upi ? h('div', { class: 'th-c' }, qrSvg(upi.uri, 110), h('div', { text: 'Scan to pay by UPI' })) : null,
      h('hr'), h('div', { class: 'th-c', text: c.posFooter || '' })));
  }
}

/* ---------------------------------------------------------------- menus, keys, Go To */
Menus['Alt+M'] = () => [
  { label: 'E-mail', mn: 'E', hint: 'Ctrl+M', run: () => Share.email() }, { label: 'WhatsApp', mn: 'W', hint: 'Ctrl+Alt+W', run: () => Share.whatsapp() },
  { label: 'Payment Reminders', mn: 'R', off: !App.co, run: () => App.push(Reports.reminders()) }, { label: 'Share Log', mn: 'L', off: !App.co, run: () => App.push(Reports.shareLog()) },
  { label: 'E-mail Settings', mn: 'S', run: () => Actions.emailSettings() }];
Object.assign(Actions, {
  share() { return Share.email(); },
  async emailSettings() { const m = await Store.mailGet(); App.push(emailSettingsForm(m)); },
  dashboard() { if (this.needCompany()) App.push(new DashboardScreen()); },
  pos() { if (!this.needCompany()) return; if (!App.books.d.features.maintainInventory) { Toast.show('Turn on inventory (F11) to use POS billing', true); return; } App.push(new PosScreen()); },
  invoiceTemplate() { if (this.needCompany()) App.push(invoiceTemplateForm()); }
});
GLOBAL_KEYS['Ctrl+Alt+W'] = () => Share.whatsapp();
GLOBAL_KEYS['Alt+F'] = () => SmartFind.open();
(function extendGoTo() {
  const go = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const off = !App.co;
    const R_ = (label, fn, kw, sect) => ({ label, sectName: sect || 'Utilities', keywords: kw, off, action: true, run: fn });
    return go().concat([
      R_('Dashboard', () => Actions.dashboard(), 'tiles summary home'), R_('POS Billing', () => Actions.pos(), 'point of sale counter retail barcode'),
      R_('Payment Reminders', () => App.push(Reports.reminders()), 'overdue debtors collection whatsapp email'), R_('Share Log', () => App.push(Reports.shareLog()), 'email whatsapp sent'),
      R_('E-mail Settings', () => Actions.emailSettings(), 'smtp gmail outlook mail'), R_('Invoice Template', () => Actions.invoiceTemplate(), 'logo signature watermark print'),
      R_('SmartFind', () => SmartFind.open(), 'search find')]);
  };
})();
