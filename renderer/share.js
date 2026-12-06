/* LedgerKey sharing, dashboard, SmartFind and POS (v0.9). Extends LK.Books. No DOM.
   - Invoice template v2 settings (logos, signature, watermark, custom fields, terms, thermal width)
   - Receivables ageing (first-in first-out), overdue debtors, reminder texts, WhatsApp links, a share log
   - Dashboard figures, SmartFind fuzzy search across masters and vouchers, POS sales with split payments */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, addDays, norm, fmtAmount, fmtDate } = LK;
  const B = LK.Books.prototype;
  const pad2 = n => String(n).padStart(2, '0');
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // ---------------------------------------------------------------- invoice template v2
  const PRINT_DEFAULTS = { copies: 1, declaration: 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    logos: [], signature: '', signatory: 'Authorised Signatory', watermark: { text: '', image: '', opacity: 8 }, customFields: [], header: '', footer: '', terms: '', showBankDetails: false, thermalWidth: 80, posFooter: 'Thank you! Visit again.' };
  const DATA_URL = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
  B.printConfig = function () { return Object.assign({}, PRINT_DEFAULTS, this.d.printCfg || {}, { watermark: Object.assign({}, PRINT_DEFAULTS.watermark, (this.d.printCfg && this.d.printCfg.watermark) || {}) }); };
  B.setPrintConfig = function (f) {
    const c = this.printConfig();
    if (f.copies !== undefined) { const n = Math.round(Number(f.copies)); if (!(n >= 1 && n <= 3)) throw new LedgerError('Copies must be 1, 2 or 3'); c.copies = n; }
    for (const k of ['declaration', 'header', 'footer', 'terms', 'signatory', 'posFooter']) if (f[k] !== undefined) c[k] = String(f[k] || '').slice(0, 1000);
    if (f.logos !== undefined) {
      const l = (f.logos || []).filter(Boolean); if (l.length > 3) throw new LedgerError('Up to 3 logos');
      for (const x of l) { if (!DATA_URL.test(x)) throw new LedgerError('Logo must be a PNG, JPG, GIF, WebP or SVG image'); if (x.length > 700000) throw new LedgerError('Logo image is too large (keep it under 500 KB)'); }
      c.logos = l;
    }
    if (f.signature !== undefined) { const s = f.signature || ''; if (s && !DATA_URL.test(s)) throw new LedgerError('Signature must be an image'); if (s.length > 700000) throw new LedgerError('Signature image is too large'); c.signature = s; }
    if (f.watermark !== undefined) {
      const w = Object.assign({}, c.watermark, f.watermark || {});
      if (w.image && !DATA_URL.test(w.image)) throw new LedgerError('Watermark must be an image');
      w.text = String(w.text || '').slice(0, 40); w.opacity = Math.max(3, Math.min(40, Math.round(Number(w.opacity) || 8)));
      c.watermark = w;
    }
    if (f.customFields !== undefined) {
      const cf = (f.customFields || []).filter(x => x && String(x.label || '').trim()).map(x => ({ label: String(x.label).trim().slice(0, 40), value: String(x.value || '').trim().slice(0, 120) }));
      if (cf.length > 8) throw new LedgerError('Up to 8 custom fields'); c.customFields = cf;
    }
    if (f.companyLogo !== undefined) { const s = f.companyLogo || ''; if (s && !DATA_URL.test(s)) throw new LedgerError('Logo must be an image'); if (s.length > 700000) throw new LedgerError('Logo image is too large'); this.company.logo = s; }
    if (f.showBankDetails !== undefined) c.showBankDetails = !!f.showBankDetails;
    if (f.thermalWidth !== undefined) { const w = +f.thermalWidth; if (![58, 80].includes(w)) throw new LedgerError('Thermal paper width is 58 or 80 mm'); c.thermalWidth = w; }
    this.d.printCfg = c;
    this.log('Altered', 'Company', '', 'Invoice template');
    return c;
  };
  /** The bank account printed on invoices: the first bank ledger with an account number and IFSC. */
  B.invoiceBank = function () { return this.d.ledgers.find(l => (this.isUnder(l.groupId, 'Bank Accounts') || this.isUnder(l.groupId, 'Bank OD A/c')) && l.accountNo && l.ifsc) || null; };

  // ---------------------------------------------------------------- receivables ageing and reminders
  /** Open bills of parties as on a date, by first-in first-out, in one pass over the vouchers. Map ledgerId -> { bills, balance, advance, overdueAmount, oldest } */
  B.ageingOf = function (ids, asOf) {
    const st = new Map();
    for (const id of ids) {
      const l = this.ledger(id); if (!l) continue;
      const s = { ledger: l, credit: Math.max(0, Math.round(Number(l.creditDays || l.msmeCreditDays || 0))), open: [], head: 0, advance: 0 };
      if ((l.opening || 0) > 0) s.open.push({ vid: null, label: 'Opening balance', date: this.company.booksFrom, due: this.company.booksFrom, amount: l.opening });
      else if ((l.opening || 0) < 0) s.advance = -l.opening;
      st.set(id, s);
    }
    for (const v of this.sortedVouchers()) {
      if (v.date > asOf || !this.counts(v)) continue;
      let sums = null;
      for (const e of v.entries) if (st.has(e.ledgerId)) { sums = sums || new Map(); sums.set(e.ledgerId, (sums.get(e.ledgerId) || 0) + e.amount); }
      if (!sums) continue;
      for (const [id, amt] of sums) {
        if (!amt) continue; const s = st.get(id);
        if (amt > 0) {
          let left = amt; if (s.advance) { const u = Math.min(s.advance, left); s.advance -= u; left -= u; }
          if (left) s.open.push({ vid: v.id, label: this.voucherLabel(v), date: v.date, due: v.dueDate || addDays(v.date, s.credit), amount: left });
        } else {
          let left = -amt;
          while (left && s.head < s.open.length) { const b = s.open[s.head]; const u = Math.min(b.amount, left); b.amount -= u; left -= u; if (!b.amount) s.head++; }
          s.advance += left;
        }
      }
    }
    const out = new Map();
    for (const [id, s] of st) {
      const bills = s.open.slice(s.head).filter(b => b.amount > 0).map(b => Object.assign(b, { days: daysBetween(b.date, asOf), overdue: Math.max(0, daysBetween(b.due, asOf)) }));
      const od = bills.filter(b => b.overdue > 0);
      out.set(id, { ledger: s.ledger, bills, balance: bills.reduce((t, b) => t + b.amount, 0) - s.advance, advance: s.advance, overdueAmount: od.reduce((t, b) => t + b.amount, 0), oldest: od.length ? Math.max(...od.map(b => b.overdue)) : 0 });
    }
    return out;
  };
  B.partyAgeing = function (ledgerId, asOf) {
    if (!this.ledger(ledgerId)) throw new LedgerError('Ledger not found');
    return this.ageingOf([ledgerId], asOf).get(ledgerId);
  };
  B.sundryDebtors = function () { return this.d.ledgers.filter(l => l.groupId && this.isUnder(l.groupId, 'Sundry Debtors')); };
  /** Debtors with bills overdue by more than minDays as on a date, largest first. */
  B.overdueDebtors = function (asOf, minDays, ageing) {
    const out = [];
    const all = ageing || this.ageingOf(this.sundryDebtors().map(l => l.id), asOf);
    for (const [id, a] of all) {
      const l = a.ledger;
      const od = a.bills.filter(b => b.overdue > (minDays || 0));
      if (!od.length || a.balance <= 0) continue;
      out.push({ ledgerId: id, name: l.name, email: l.email || '', phone: l.whatsapp || l.mobile || l.phone || '', balance: a.balance, overdue: od.reduce((t, b) => t + b.amount, 0), oldest: Math.max(...od.map(b => b.overdue)), bills: od, lastReminder: this.lastShare(id) });
    }
    return out.sort((a, b) => b.overdue - a.overdue);
  };
  /** Ageing buckets for all debtors (0-30, 31-60, 61-90, over 90 days past the bill date). */
  B.receivablesAgeing = function (asOf, ageing) {
    const buckets = [0, 0, 0, 0]; let total = 0, overdue = 0;
    const all = ageing || this.ageingOf(this.sundryDebtors().map(l => l.id), asOf);
    for (const a of all.values()) {
      for (const b of a.bills) { const i = b.days <= 30 ? 0 : b.days <= 60 ? 1 : b.days <= 90 ? 2 : 3; buckets[i] += b.amount; total += b.amount; if (b.overdue > 0) overdue += b.amount; }
    }
    return { buckets, total, overdue };
  };
  B.reminderText = function (ledgerId, asOf) {
    const a = this.partyAgeing(ledgerId, asOf); const co = this.company;
    const od = a.bills.filter(b => b.overdue > 0);
    const lines = (od.length ? od : a.bills).slice(0, 10).map(b => '• ' + b.label.replace(/ dated .*/, '') + ' of ' + fmtDate(b.date) + ': ' + fmtAmount(b.amount) + (b.overdue ? ' (' + b.overdue + ' days overdue)' : ''));
    const upi = this.bankSettings ? this.bankSettings() : {};
    const bank = this.invoiceBank();
    return {
      subject: 'Payment reminder from ' + (co.mailingName || co.name) + ': ' + fmtAmount(od.reduce((t, b) => t + b.amount, 0) || a.balance) + ' due',
      body: 'Dear ' + (a.ledger.mailingName || a.ledger.name) + ',\n\nThis is a friendly reminder that the following amount' + (lines.length > 1 ? 's are' : ' is') + ' due as on ' + fmtDate(asOf) + ':\n' + lines.join('\n') +
        '\n\nTotal outstanding: ' + fmtAmount(a.balance) + '\n' + (bank ? '\nBank: ' + (bank.bankName || bank.name) + ', A/c ' + bank.accountNo + ', IFSC ' + bank.ifsc : '') + (upi.upiId ? '\nUPI: ' + upi.upiId : '') +
        '\n\nPlease ignore this message if you have already paid.\n\nRegards,\n' + (co.mailingName || co.name) + (co.phone || co.mobile ? '\n' + (co.phone || co.mobile) : '')
    };
  };
  /** Short text for sharing a voucher (WhatsApp / e-mail body). */
  B.voucherShareText = function (vid) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const t = this.vtype(v.typeId); const co = this.company;
    const isParty = l => l && l.groupId && (this.isUnder(l.groupId, 'Sundry Debtors') || this.isUnder(l.groupId, 'Sundry Creditors'));
    const party = v.partyId ? this.ledger(v.partyId) : (v.entries.map(e => this.ledger(e.ledgerId)).find(isParty) || null);
    const pe = party ? v.entries.find(e => e.ledgerId === party.id) : v.entries.slice().sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
    const amt = pe ? Math.abs(pe.amount) : 0;
    const upi = t && t.base === 'Sales' && this.upiForVoucher ? this.upiForVoucher(v) : null;
    const name = (t ? (t.base === 'Sales' ? 'Invoice' : t.name) : 'Voucher') + ' ' + (this.gstDocNo ? this.gstDocNo(v) : v.number);
    return { subject: name + ' dated ' + fmtDate(v.date) + ' from ' + (co.mailingName || co.name), party,
      text: 'Dear ' + (party ? party.mailingName || party.name : 'Sir/Madam') + ',\n\n' + name + ' dated ' + fmtDate(v.date) + ' for ' + fmtAmount(amt) + (v.dueDate ? ', due on ' + fmtDate(v.dueDate) : '') + '.' +
        (upi ? '\nPay by UPI: ' + upi.uri : '') + '\n\nRegards,\n' + (co.mailingName || co.name) };
  };
  /** wa.me link: Indian 10-digit numbers get the 91 prefix. */
  function waLink(phone, text) {
    let p = String(phone || '').replace(/[^\d]/g, '');
    if (p.length === 11 && p.startsWith('0')) p = p.slice(1);
    if (p.length === 10) p = '91' + p;
    if (p.length < 11 || p.length > 15) throw new LedgerError('Enter a mobile number with country code (e.g. 98xxxxxxxx or 9198xxxxxxxx)');
    return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text || '');
  }
  function checkEmails(list) {
    const out = String(list || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
    if (!out.length) throw new LedgerError('Enter an e-mail address');
    for (const e of out) if (!EMAIL_RE.test(e)) throw new LedgerError('E-mail address looks wrong: ' + e);
    return out;
  }
  B.recordShare = function (f) {
    if (!['email', 'whatsapp'].includes(f.kind)) throw new LedgerError('Invalid share kind');
    const s = this.d.share = this.d.share || { log: [] };
    const rec = { id: this.nextId('sh'), at: this.nowISO(), kind: f.kind, to: String(f.to || '').slice(0, 200), subject: String(f.subject || '').slice(0, 200), ledgerId: f.ledgerId || null, vid: f.vid || null, purpose: f.purpose || 'document', by: (this.session && this.session.user) || '' };
    s.log.push(rec); if (s.log.length > 2000) s.log.splice(0, s.log.length - 2000);
    return rec;
  };
  B.shareLog = function () { return ((this.d.share && this.d.share.log) || []).slice().reverse(); };
  B.lastShare = function (ledgerId) { const l = (this.d.share && this.d.share.log) || []; for (let i = l.length - 1; i >= 0; i--) if (l[i].ledgerId === ledgerId && l[i].purpose === 'reminder') return l[i]; return null; };

  // ---------------------------------------------------------------- dashboard
  B.dashboard = function (asOf) {
    const fy = this.fyStart(asOf); const mFrom = asOf.slice(0, 8) + '01';
    const pm = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7) - 2, 1)); const pFrom = pm.toISOString().slice(0, 10); const pTo = addDays(mFrom, -1);
    const bal = this.balances(fy, asOf);
    const under = (l, g) => l.groupId && this.isUnder(l.groupId, g);
    const cash = [], bank = [];
    let receivable = 0, payable = 0, gstOut = 0, gstIn = 0, tdsPay = 0;
    for (const b of bal.values()) {
      const l = b.ledger;
      if (under(l, 'Cash-in-Hand')) cash.push({ id: l.id, name: l.name, amount: b.closing });
      else if (under(l, 'Bank Accounts') || under(l, 'Bank OD A/c')) bank.push({ id: l.id, name: l.name, amount: b.closing });
      else if (under(l, 'Sundry Debtors')) receivable += b.closing;
      else if (under(l, 'Sundry Creditors')) payable -= b.closing;
      if (l.gst && l.gst.head) { if (b.closing < 0) gstOut -= b.closing; else gstIn += b.closing; }
      if (l.tds && l.tds.duty) tdsPay -= b.closing;
    }
    const turnover = (from, to, base) => {
      let s = 0;
      for (const v of this.d.vouchers) {
        if (!this.counts(v) || v.date < from || v.date > to) continue;
        const t = this.vtype(v.typeId); if (!t || t.base !== base) continue;
        for (const e of v.entries) { const l = this.ledger(e.ledgerId); if (l && l.groupId && this.isUnder(l.groupId, base === 'Sales' ? 'Sales Accounts' : 'Purchase Accounts')) s += base === 'Sales' ? -e.amount : e.amount; }
      }
      return s;
    };
    const months = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7) - 1 - i, 1)); months.push({ month: d.toISOString().slice(0, 7), sales: 0, purchase: 0 }); }
    const m0 = months[0].month + '-01';
    const isS = new Map(), isP = new Map();
    for (const l of this.d.ledgers) { if (l.groupId && this.isUnder(l.groupId, 'Sales Accounts')) isS.set(l.id, 1); if (l.groupId && this.isUnder(l.groupId, 'Purchase Accounts')) isP.set(l.id, 1); }
    for (const v of this.d.vouchers) {
      if (v.date < m0 || v.date > asOf || !this.counts(v)) continue;
      const t = this.vtype(v.typeId); if (!t || (t.base !== 'Sales' && t.base !== 'Purchase')) continue;
      const m = months.find(x => x.month === v.date.slice(0, 7)); if (!m) continue;
      for (const e of v.entries) { if (t.base === 'Sales' && isS.has(e.ledgerId)) m.sales -= e.amount; else if (t.base === 'Purchase' && isP.has(e.ledgerId)) m.purchase += e.amount; }
    }
    let pl = null; try { pl = this.profitLoss(fy, asOf); } catch (e) { /* ignore */ }
    const aged = this.ageingOf(this.sundryDebtors().map(l => l.id), asOf);
    const ageing = this.receivablesAgeing(asOf, aged);
    const today = this.d.vouchers.filter(v => v.date === asOf && !v.cancelled).length;
    let stock = null; if (this.d.features.maintainInventory && this.stockAt && this.d.items.length) { try { stock = this.stockAt(asOf); } catch (e) { stock = null; } }
    let lowStock = 0; if (stock !== null && this.reorderStatus) { try { lowStock = this.reorderStatus(asOf).filter(r => r.short > 0).length; } catch (e) { lowStock = 0; } }
    return { asOf, fyFrom: fy, cash, bank, cashTotal: cash.reduce((t, x) => t + x.amount, 0), bankTotal: bank.reduce((t, x) => t + x.amount, 0), receivable, payable,
      salesMonth: turnover(mFrom, asOf, 'Sales'), salesPrevMonth: turnover(pFrom, pTo, 'Sales'), purchaseMonth: turnover(mFrom, asOf, 'Purchase'), salesYear: turnover(fy, asOf, 'Sales'),
      netProfit: pl ? pl.netProfit : 0, grossProfit: pl ? pl.grossProfit : 0, gstNet: gstOut - gstIn, tdsPayable: tdsPay, ageing, topOverdue: this.overdueDebtors(asOf, 0, aged).slice(0, 5),
      months, vouchersToday: today, stock, lowStock };
  };

  // ---------------------------------------------------------------- SmartFind
  /** Fuzzy score of query q against text s (higher is better; 0 = no match). */
  function fuzzy(q, s) {
    q = norm(q); s = norm(s); if (!q || !s) return 0;
    if (s === q) return 1000;
    if (s.startsWith(q)) return 800 - s.length;
    const wi = s.indexOf(' ' + q); if (wi >= 0) return 650 - wi;
    const i = s.indexOf(q); if (i >= 0) return 500 - i;
    // initials: "sd" -> "Sundry Debtors"
    const ini = s.split(/[\s\-&/().]+/).filter(Boolean).map(w => w[0]).join('');
    if (ini.startsWith(q.replace(/\s/g, ''))) return 450;
    let p = 0, gaps = 0, last = -1;
    for (const ch of q) { if (ch === ' ') continue; const j = s.indexOf(ch, p); if (j < 0) return 0; if (last >= 0) gaps += j - last - 1; last = j; p = j + 1; }
    return Math.max(1, 300 - gaps * 8 - s.length);
  }
  B.smartFind = function (q, limit) {
    q = String(q || '').trim(); if (!q) return [];
    limit = limit || 30;
    const out = [];
    const add = (kind, id, label, sub, score) => { if (score > 0) out.push({ kind, id, label, sub, score }); };
    for (const l of this.d.ledgers) add('ledger', l.id, l.name, 'Ledger · ' + (l.isPnL ? 'Primary' : this.group(l.groupId).name), Math.max(fuzzy(q, l.name), l.alias ? fuzzy(q, l.alias) - 5 : 0, l.gstin && norm(l.gstin).includes(norm(q)) ? 700 : 0, l.pan && norm(l.pan) === norm(q) ? 700 : 0));
    for (const g of this.d.groups) add('group', g.id, g.name, 'Group', fuzzy(q, g.name) - 20);
    for (const it of this.d.items || []) add('item', it.id, it.name, 'Stock Item' + (it.partNo ? ' · ' + it.partNo : ''), Math.max(fuzzy(q, it.name), it.alias ? fuzzy(q, it.alias) : 0, it.partNo && norm(it.partNo) === norm(q) ? 900 : 0));
    for (const t of this.d.voucherTypes) add('vtype', t.id, t.name, 'Voucher Type', fuzzy(q, t.name) - 40);
    // vouchers: number, reference, narration, amount
    const amt = /^\d[\d,]*(\.\d{1,2})?$/.test(q) ? LK.parseAmount(q) : null;
    const qn = norm(q);
    for (const v of this.d.vouchers) {
      let s = 0; let why = '';
      if (String(v.number) === q || (this.gstDocNo && norm(this.gstDocNo(v)) === qn)) { s = 750; why = 'number'; }
      else if (v.ref && norm(v.ref).includes(qn) && qn.length > 1) { s = 600; why = 'ref ' + v.ref; }
      else if (amt && v.entries.some(e => Math.abs(e.amount) === amt)) { s = 550; why = 'amount'; }
      else if (qn.length > 2 && v.narration && norm(v.narration).includes(qn)) { s = 400; why = 'narration'; }
      else if (v.instrument && v.instrument.no && v.instrument.no === q) { s = 700; why = v.instrument.kind + ' ' + v.instrument.no; }
      if (s) add('voucher', v.id, this.voucherLabel(v), 'Voucher · ' + why + (v.narration ? ' · ' + v.narration.slice(0, 40) : ''), s - (v.cancelled ? 100 : 0));
    }
    return out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit);
  };

  // ---------------------------------------------------------------- POS
  B.ensurePosType = function () {
    const t = this.d.voucherTypes.find(x => x.pos) || this.vtypeByName('POS Invoice');
    if (t) { if (!t.pos) t.pos = true; return t; }
    const n = this.createVoucherType({ name: 'POS Invoice', base: 'Sales', abbr: 'POS' }); n.pos = true; return n;
  };
  /** Builds (and saves unless opts.preview) a POS sale. f: { date, items: [{ itemId, qty (milli), rate, discBp }], payments: [{ ledgerId, amount }], customerId?, salesLedgerId, godownId?, narration } */
  B.posSale = function (f, opts) {
    opts = opts || {};
    if (!this.d.features.maintainInventory) throw new LedgerError('Turn on inventory (F11) to use POS');
    if (!f.items || !f.items.length) throw new LedgerError('Add at least one item');
    const sales = this.ledger(f.salesLedgerId); if (!sales) throw new LedgerError('Select the sales ledger');
    const gd = f.godownId || this.mainGodown().id;
    const items = f.items.map(x => {
      const it = this.item(x.itemId); if (!it) throw new LedgerError('Stock item not found');
      const qty = Math.round(x.qty); if (!(qty > 0)) throw new LedgerError('Enter a quantity for ' + it.name);
      const rate = Math.round(x.rate || 0); const disc = Math.max(0, Math.min(10000, Math.round(x.discBp || 0)));
      const gross = Math.round(qty * rate / LK.QTY_UNIT); const amount = gross - Math.round(gross * disc / 10000);
      return { itemId: it.id, godownId: gd, qty, rate, discBp: disc || undefined, amount, dir: 'out' };
    });
    const itemTotal = items.reduce((t, x) => t + x.amount, 0);
    const type = opts.typeId ? this.vtype(opts.typeId) : (opts.preview ? (this.d.voucherTypes.find(x => x.pos) || this.vtypeByName('Sales')) : this.ensurePosType());
    const payments = (f.payments || []).filter(p => p && p.amount);
    const customer = f.customerId ? this.ledger(f.customerId) : null;
    const party = customer || (payments[0] && this.ledger(payments[0].ledgerId)) || this.d.ledgers.find(l => l.groupId && this.isUnder(l.groupId, 'Cash-in-Hand'));
    if (!party) throw new LedgerError('Enter the payment');
    const draft = { typeId: type.id, date: f.date, mode: 'item', partyId: party.id, allocLedgerId: sales.id, narration: f.narration || '', items,
      entries: [{ ledgerId: party.id, amount: itemTotal }, { ledgerId: sales.id, amount: -itemTotal }] };
    let tax = 0; const taxEntries = [];
    if (this.gstOn && this.gstOn()) {
      const g = this.gstAutoTax(draft); const led = this.gstTaxLedgers();
      if (g) for (const h of ['IGST', 'CGST', 'SGST', 'Cess']) { const a = g.amounts[h] || 0; if (!a) continue; if (!led[h]) throw new LedgerError(h + ' ledger missing (F11: GST Details creates it)'); taxEntries.push({ ledgerId: led[h], amount: -a }); tax += a; }
    }
    let total = itemTotal + tax;
    const roundOff = f.roundOff ? Math.round(total / 100) * 100 - total : 0;
    let roundLedger = null;
    if (roundOff) { roundLedger = this.ledgerByName('Round Off') || (opts.preview ? { id: 'ro' } : this.createLedger({ name: 'Round Off', groupId: this.groupByName('Indirect Expenses').id })); total += roundOff; }
    const paid = payments.reduce((t, p) => t + p.amount, 0);
    const res = { items, itemTotal, tax, roundOff, total, paid, due: total - paid, typeId: type.id, partyId: party.id };
    if (opts.preview) return res;
    if (paid > total) throw new LedgerError('Payments are more than the bill (' + fmtAmount(total) + '). Enter the change in cash only up to the bill amount.');
    if (paid < total && !customer) throw new LedgerError('Payment is short by ' + fmtAmount(total - paid) + '. Select a customer to sell on credit.');
    const entries = [];
    for (const p of payments) { if (!this.ledger(p.ledgerId)) throw new LedgerError('Payment ledger not found'); entries.push({ ledgerId: p.ledgerId, amount: p.amount }); }
    if (customer && total - paid) entries.push({ ledgerId: customer.id, amount: total - paid });
    entries.push({ ledgerId: sales.id, amount: -itemTotal }, ...taxEntries);
    if (roundOff) entries.push({ ledgerId: roundLedger.id, amount: -roundOff });
    // merge duplicate payment ledgers
    const merged = []; for (const e of entries) { const m = merged.find(x => x.ledgerId === e.ledgerId && Math.sign(x.amount) === Math.sign(e.amount)); if (m) m.amount += e.amount; else merged.push(Object.assign({}, e)); }
    const v = this.saveVoucher(Object.assign({}, draft, { entries: merged, partyId: party.id, posPay: { payments: payments.map(p => ({ ledgerId: p.ledgerId, amount: p.amount })), tendered: Math.max(0, Math.round(f.tendered || 0)) } }));
    return Object.assign(res, { voucher: v });
  };

  Object.assign(LK, { PRINT_DEFAULTS, fuzzyScore: fuzzy, waLink, checkEmails, EMAIL_RE });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof window !== 'undefined' ? window : globalThis);
