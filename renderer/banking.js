/* LedgerKey banking (v0.9). Extends LK.Books. No DOM: runs in the app, the LAN server and Node tests.
   - Bank reconciliation: bank dates on voucher entries, statement import (CSV exported from Excel or net banking, MT940),
     automatic matching by amount, date window, cheque number and party name, BRS (balance as per bank vs books)
   - Instruments (cheque, DD, NEFT, RTGS, IMPS, UPI) on vouchers: cheque register, post-dated cheques, deposit slips
   - Payment advice, e-payment (bulk NEFT/RTGS) file, cheque printing data (CTS-2010 layout), UPI payment request links */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, addDays, norm } = LK;
  const B = LK.Books.prototype;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/, UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const pad2 = n => String(n).padStart(2, '0');
  const RULES = { matchDaysBefore: 5, matchDaysAfter: 45, chequeValidMonths: 3 };

  // ---------------------------------------------------------------- parsing
  /** Date from a bank statement cell: 05/12/2026, 05-12-26, 05-Dec-2026, 2026-12-05, 05 Dec 2026, 20261205. */
  function parseStmtDate(s) {
    s = String(s || '').trim(); if (!s) return null;
    let m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
    if ((m = /^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{2,4})/.exec(s))) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (+m[2] > 12 || +m[1] > 31) return null; return y + '-' + pad2(m[2]) + '-' + pad2(m[1]); }
    if ((m = /^(\d{1,2})[\/\-. ]([A-Za-z]{3})[A-Za-z]*[\/\-., ]+(\d{2,4})/.exec(s))) { const mo = MONTHS[m[2].toLowerCase()]; if (!mo) return null; const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return y + '-' + pad2(mo) + '-' + pad2(m[1]); }
    return null;
  }
  /** Amount in paise from "1,23,456.78", "(500.00)", "500.00 Dr", "-500". Null when empty. */
  function parseStmtAmount(s) {
    s = String(s === undefined || s === null ? '' : s).trim(); if (!s || s === '-') return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/\bdr\.?$/i.test(s)) { neg = true; s = s.replace(/\s*dr\.?$/i, ''); } else s = s.replace(/\s*cr\.?$/i, '');
    s = s.replace(/[₹,\s]|INR|Rs\.?/gi, '');
    if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
    if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
    const p = Math.round(parseFloat(s) * 100);
    return neg ? -p : p;
  }
  function splitCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    const sep = (() => { const first = text.split(/\r?\n/).slice(0, 15).join('\n'); const c = (first.match(/,/g) || []).length, t = (first.match(/\t/g) || []).length, s = (first.match(/;/g) || []).length; return t > c && t >= s ? '\t' : s > c ? ';' : ','; })();
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c));
  }
  const COLS = {
    date: /^(txn|tran(saction)?|value|posting|book)?\.? ?date$|^date$/i,
    desc: /narration|description|particulars|details|remarks/i,
    ref: /(chq|cheque|check|ref)(\.|erence)?\s*(no|number|#)?|instrument|utr/i,
    debit: /withdrawal|debit|dr\.?\s*amount|^dr$|paid out/i,
    credit: /deposit|credit|cr\.?\s*amount|^cr$|paid in/i,
    amount: /^(txn\s*)?amount(\s*\(inr\))?$/i,
    drcr: /^(dr\s*\/\s*cr|cr\s*\/\s*dr|type|d\/c)$/i,
    balance: /balance/i
  };
  /** CSV/TSV bank statement (as exported by net banking or saved from Excel). */
  function parseBankCsv(text) {
    const rows = splitCsv(String(text || '').replace(/^﻿/, ''));
    let hi = -1, map = null;
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const m = {};
      rows[i].forEach((c, j) => {
        if (/\bdate\b|^date|\bdt\.?$/i.test(c) && !/balance/i.test(c)) { if (m.date === undefined || (/value/i.test(rows[i][m.date]) && !/value/i.test(c))) m.date = j; return; }
        for (const k of ['balance', 'debit', 'credit', 'drcr', 'amount', 'ref', 'desc']) if (m[k] === undefined && COLS[k].test(c)) { m[k] = j; break; }
      });
      if (m.date !== undefined && (m.amount !== undefined || m.debit !== undefined || m.credit !== undefined)) { hi = i; map = m; break; }
    }
    if (hi < 0) throw new LedgerError('Could not find the column headings (Date, Narration, Withdrawal/Debit, Deposit/Credit or Amount, Balance)');
    const lines = [], errors = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i]; const date = parseStmtDate(r[map.date]);
      if (!date) { if (r.join('').trim() && !/opening|closing|total|statement|generated/i.test(r.join(' '))) errors.push('Row ' + (i + 1) + ': no date'); continue; }
      let amount = null;
      if (map.amount !== undefined) {
        amount = parseStmtAmount(r[map.amount]);
        if (amount !== null && amount !== undefined && map.drcr !== undefined) { const t = String(r[map.drcr] || '').toLowerCase(); if (/^d|dr|debit|withdraw/.test(t)) amount = -Math.abs(amount); else if (/^c|cr|credit|deposit/.test(t)) amount = Math.abs(amount); }
      } else {
        const d = map.debit !== undefined ? parseStmtAmount(r[map.debit]) : null; const c = map.credit !== undefined ? parseStmtAmount(r[map.credit]) : null;
        if (d === undefined || c === undefined) { errors.push('Row ' + (i + 1) + ': amount not understood'); continue; }
        amount = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
      }
      if (amount === undefined) { errors.push('Row ' + (i + 1) + ': amount not understood'); continue; }
      if (!amount) continue;
      const bal = map.balance !== undefined ? parseStmtAmount(r[map.balance]) : null;
      lines.push({ date, desc: map.desc !== undefined ? r[map.desc] || '' : '', ref: map.ref !== undefined ? String(r[map.ref] || '').replace(/^0+(?=\d{6}$)/, '') : '', amount, balance: bal === undefined ? null : bal });
    }
    return { format: 'CSV', lines, errors };
  }
  /** SWIFT MT940 statement. */
  function parseMt940(text) {
    const src = String(text || '').replace(/\r/g, '');
    const tags = []; let cur = null;
    for (const line of src.split('\n')) {
      const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(line);
      if (m) { cur = { tag: m[1], val: m[2] }; tags.push(cur); } else if (cur && line.trim() && line.trim() !== '-}' && line.trim() !== '-') cur.val += '\n' + line;
    }
    if (!tags.some(t => t.tag === '61')) throw new LedgerError('No statement lines (:61:) found in the MT940 file');
    const bal = v => { const m = /^([CD])(\d{6})([A-Z]{3})([\d,]+)/.exec(v); if (!m) return null; const a = Math.round(parseFloat(m[4].replace(',', '.')) * 100); return { date: '20' + m[2].slice(0, 2) + '-' + m[2].slice(2, 4) + '-' + m[2].slice(4, 6), amount: m[1] === 'D' ? -a : a, currency: m[3] }; };
    const out = { format: 'MT940', lines: [], errors: [], account: '', opening: null, closing: null };
    let last = null;
    for (const t of tags) {
      if (t.tag === '25') out.account = t.val.trim();
      else if (t.tag === '60F' || t.tag === '60M') { if (!out.opening) out.opening = bal(t.val); }
      else if (t.tag === '62F' || t.tag === '62M') out.closing = bal(t.val);
      else if (t.tag === '61') {
        const first = t.val.split('\n')[0];
        const m = /^(\d{6})(\d{4})?(R?[CD])([A-Z])?([\d,]+)([A-Z]\w{3})?([^/\n]*)(?:\/\/(.*))?$/.exec(first);
        if (!m) { out.errors.push('Line not understood: ' + first); last = null; continue; }
        let amount = Math.round(parseFloat(m[5].replace(',', '.')) * 100);
        if (m[3] === 'D' || m[3] === 'RC') amount = -amount;
        last = { date: '20' + m[1].slice(0, 2) + '-' + m[1].slice(2, 4) + '-' + m[1].slice(4, 6), desc: (t.val.split('\n')[1] || '').trim(), ref: (m[7] || '').trim() === 'NONREF' ? '' : (m[7] || '').trim(), amount, balance: null };
        out.lines.push(last);
      } else if (t.tag === '86' && last) last.desc = (last.desc ? last.desc + ' ' : '') + t.val.replace(/\n/g, ' ').replace(/\?\d\d/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (out.opening && out.lines.length) { let b = out.opening.amount; for (const l of out.lines) { b += l.amount; l.balance = b; } }
    return out;
  }
  function parseBankStatement(text, fileName) {
    const t = String(text || '');
    if (/^:20:|\n:20:|:61:\d{6}/.test(t) || /\.(sta|mt940|940)$/i.test(fileName || '')) return parseMt940(t);
    if (/^%PDF/.test(t)) throw new LedgerError('PDF statements cannot be read yet. Download the statement as Excel or CSV from net banking (save Excel files as CSV), or MT940.');
    if (/^PK\u0003\u0004/.test(t)) throw new LedgerError('Excel files (.xlsx) cannot be read directly yet. Open the file in Excel and save it as CSV, then import the CSV.');
    return parseBankCsv(t);
  }

  // ---------------------------------------------------------------- settings
  function store(d) { d.banking = d.banking || {}; d.banking.statements = d.banking.statements || {}; d.banking.settings = d.banking.settings || {}; return d.banking; }
  B.bankSettings = function () { return Object.assign({ upiId: '', upiName: '', upiOnInvoices: false }, (this.d.banking && this.d.banking.settings) || {}); };
  B.setBankSettings = function (f) {
    const s = this.bankSettings();
    if (f.upiId !== undefined) { const u = String(f.upiId || '').trim(); if (u && !UPI_RE.test(u)) throw new LedgerError('UPI ID looks like name@bank'); s.upiId = u; }
    if (f.upiName !== undefined) s.upiName = String(f.upiName || '').trim().slice(0, 50);
    if (f.upiOnInvoices !== undefined) s.upiOnInvoices = !!f.upiOnInvoices;
    if (s.upiOnInvoices && !s.upiId) throw new LedgerError('Enter the UPI ID to print payment QR codes');
    store(this.d).settings = s;
    this.log('Altered', 'Company', '', 'Banking settings');
    return s;
  };
  B.bankLedgers = function () { return this.d.ledgers.filter(l => this.isUnder(l.groupId, 'Bank Accounts') || this.isUnder(l.groupId, 'Bank OD A/c')); };

  // ---------------------------------------------------------------- bank dates and entries
  B.bankDate = function (v, ledgerId) { return (v.bankDates && v.bankDates[ledgerId]) || ''; };
  function demandVoucher(b, v) { if (b.demand && !b._trusted) { const t = b.vtype(v.typeId); b.demand('alter', 'voucher', t ? [t.name, t.base] : []); } if (b.d.readOnly) throw new LedgerError('This company is open read-only'); }
  /** Set or clear the date the bank cleared this voucher's entry on a bank ledger. */
  B.setBankDate = function (vid, ledgerId, date) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    if (!v.entries.some(e => e.ledgerId === ledgerId)) throw new LedgerError('The voucher has no entry for this bank');
    if (date && !ISO.test(date)) throw new LedgerError('Invalid bank date');
    if (date && date < addDays(v.date, -RULES.matchDaysAfter)) throw new LedgerError('Bank date is far before the voucher date');
    demandVoucher(this, v);
    v.bankDates = Object.assign({}, v.bankDates || {});
    if (date) v.bankDates[ledgerId] = date; else delete v.bankDates[ledgerId];
    if (!Object.keys(v.bankDates).length) delete v.bankDates;
    if (!date) { const st = this.d.banking && this.d.banking.statements[ledgerId]; if (st) for (const l of st) if (l.vid === vid) l.vid = null; }
    this.log('Altered', 'Voucher', vid, this.voucherLabel(v) + ': bank date ' + (date ? LK.fmtDate(date) : 'cleared') + ' (' + (this.ledger(ledgerId) || {}).name + ')');
    return v;
  };
  /** Entries on a bank ledger: { vid, date, amount (+ deposit / − withdrawal), label, party, instrument, bankDate }. */
  B.bankEntries = function (ledgerId, from, to) {
    const out = [];
    for (const v of this.d.vouchers) {
      if (v.cancelled || v.optional || (from && v.date < from) || (to && v.date > to)) continue;
      const amt = v.entries.filter(e => e.ledgerId === ledgerId).reduce((t, e) => t + e.amount, 0);
      if (!amt) continue;
      const other = v.entries.filter(e => e.ledgerId !== ledgerId && Math.sign(e.amount) === -Math.sign(amt)).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
      out.push({ vid: v.id, date: v.date, amount: amt, label: this.voucherLabel(v), type: (this.vtype(v.typeId) || {}).base, party: other ? (this.ledger(other.ledgerId) || {}).name || '' : '', partyId: other ? other.ledgerId : null,
        instrument: v.instrument || null, ref: v.ref || '', narration: v.narration || '', bankDate: this.bankDate(v, ledgerId), seq: v.seq });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  };

  // ---------------------------------------------------------------- statements and matching
  B.bankStatement = function (ledgerId) { return ((this.d.banking && this.d.banking.statements[ledgerId]) || []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.n - b.n); };
  /** Adds statement lines to a bank ledger, skipping lines already imported. */
  B.importBankStatement = function (ledgerId, lines, meta) {
    const l = this.ledger(ledgerId); if (!l) throw new LedgerError('Bank ledger not found');
    if (!this.bankLedgers().some(x => x.id === ledgerId)) throw new LedgerError(l.name + ' is not a bank account');
    const st = store(this.d); const list = st.statements[ledgerId] = st.statements[ledgerId] || [];
    const key = x => [x.date, x.amount, norm(x.ref || ''), norm(x.desc || '').slice(0, 60)].join('|');
    const have = new Map(); for (const x of list) have.set(key(x), (have.get(key(x)) || 0) + 1);
    const seen = new Map(); let added = 0, dup = 0;
    for (const x of lines || []) {
      if (!x || !ISO.test(x.date) || !Number.isInteger(x.amount) || !x.amount) continue;
      const k = key(x); const n = (seen.get(k) || 0) + 1; seen.set(k, n);
      if (n <= (have.get(k) || 0)) { dup++; continue; } // same line twice in one file is allowed (two equal payments)
      list.push({ id: this.nextId('bs'), n: list.length, date: x.date, desc: String(x.desc || '').slice(0, 200), ref: String(x.ref || '').slice(0, 40), amount: x.amount, balance: Number.isInteger(x.balance) ? x.balance : null, vid: null, source: (meta && meta.source) || '' });
      added++;
    }
    this.log('Altered', 'Ledger', ledgerId, l.name + ': bank statement imported (' + added + ' lines' + (dup ? ', ' + dup + ' already there' : '') + ')');
    return { added, duplicates: dup };
  };
  B.deleteBankStatement = function (ledgerId, ids) {
    const st = store(this.d); const list = st.statements[ledgerId] || [];
    const kill = new Set(ids && ids.length ? ids : list.map(x => x.id));
    st.statements[ledgerId] = list.filter(x => !kill.has(x.id));
    this.log('Altered', 'Ledger', ledgerId, (this.ledger(ledgerId) || {}).name + ': ' + kill.size + ' statement line(s) removed');
    return list.length - st.statements[ledgerId].length;
  };
  const words = s => norm(s || '').split(/[^a-z0-9]+/).filter(w => w.length > 2);
  /** Proposed matches between unmatched statement lines and unreconciled entries. Does not change data. */
  B.bankAutoMatch = function (ledgerId, opts) {
    opts = opts || {};
    const lines = this.bankStatement(ledgerId).filter(x => !x.vid);
    const used = new Set(this.bankStatement(ledgerId).filter(x => x.vid).map(x => x.vid));
    const entries = this.bankEntries(ledgerId).filter(e => !e.bankDate && !used.has(e.vid));
    const cands = [];
    for (const ln of lines) {
      for (const e of entries) {
        if (e.amount !== ln.amount) continue;
        const gap = Math.round((Date.parse(ln.date) - Date.parse(e.date)) / 864e5);
        if (gap < -(opts.before || RULES.matchDaysBefore) || gap > (opts.after || RULES.matchDaysAfter)) continue;
        let score = 100 - Math.abs(gap);
        const no = e.instrument && e.instrument.no;
        const hay = norm(ln.ref + ' ' + ln.desc);
        if (no && hay.includes(norm(no))) score += 200;
        if (e.ref && e.ref.length > 3 && hay.includes(norm(e.ref))) score += 80;
        const pw = words(e.party); if (pw.some(w => hay.includes(w))) score += 50;
        cands.push({ lineId: ln.id, vid: e.vid, score, gap, line: ln, entry: e, why: [no && hay.includes(norm(no)) ? 'cheque no.' : '', pw.some(w => hay.includes(w)) ? 'name' : '', 'amount', gap ? gap + ' day(s)' : 'same day'].filter(Boolean).join(', ') });
      }
    }
    cands.sort((a, b) => b.score - a.score || a.gap - b.gap);
    const takenL = new Set(), takenV = new Set(), out = [];
    for (const c of cands) { if (takenL.has(c.lineId) || takenV.has(c.vid)) continue; takenL.add(c.lineId); takenV.add(c.vid); out.push(c); }
    return out;
  };
  /** Records matches: the voucher's bank date becomes the statement date. pairs: [{ lineId, vid }] */
  B.applyBankMatches = function (ledgerId, pairs) {
    const list = (this.d.banking && this.d.banking.statements[ledgerId]) || [];
    let n = 0;
    for (const p of pairs || []) {
      const ln = list.find(x => x.id === p.lineId); const v = this.voucher(p.vid);
      if (!ln || !v || ln.vid) continue;
      const amt = v.entries.filter(e => e.ledgerId === ledgerId).reduce((t, e) => t + e.amount, 0);
      if (amt !== ln.amount) throw new LedgerError('Amounts differ: ' + this.voucherLabel(v));
      demandVoucher(this, v);
      ln.vid = v.id; v.bankDates = Object.assign({}, v.bankDates || {}, { [ledgerId]: ln.date }); n++;
    }
    if (n) this.log('Altered', 'Ledger', ledgerId, (this.ledger(ledgerId) || {}).name + ': ' + n + ' entr' + (n === 1 ? 'y' : 'ies') + ' reconciled with the statement');
    return n;
  };
  B.unmatchBankLine = function (ledgerId, lineId) {
    const list = (this.d.banking && this.d.banking.statements[ledgerId]) || [];
    const ln = list.find(x => x.id === lineId); if (!ln || !ln.vid) return false;
    const v = this.voucher(ln.vid); ln.vid = null;
    if (v && v.bankDates) { delete v.bankDates[ledgerId]; if (!Object.keys(v.bankDates).length) delete v.bankDates; }
    this.log('Altered', 'Ledger', ledgerId, 'Statement line of ' + LK.fmtDate(ln.date) + ' unmatched');
    return true;
  };
  /** Bank reconciliation statement as on a date. */
  B.brs = function (ledgerId, asOf) {
    const l = this.ledger(ledgerId); if (!l) throw new LedgerError('Bank ledger not found');
    const entries = this.bankEntries(ledgerId, null, asOf);
    const books = (l.opening || 0) + entries.reduce((t, e) => t + e.amount, 0);
    const pending = entries.filter(e => !e.bankDate || e.bankDate > asOf);
    const deposits = pending.filter(e => e.amount > 0), payments = pending.filter(e => e.amount < 0);
    const bank = books - pending.reduce((t, e) => t + e.amount, 0);
    const stmt = this.bankStatement(ledgerId).filter(x => x.date <= asOf);
    const notInBooks = stmt.filter(x => !x.vid);
    const lastBal = stmt.slice().reverse().find(x => x.balance !== null && x.balance !== undefined);
    const stmtBalance = lastBal ? lastBal.balance : null;
    return { ledgerId, name: l.name, asOf, books, bank, deposits, payments, notInBooks, notInBooksTotal: notInBooks.reduce((t, x) => t + x.amount, 0),
      statementBalance: stmtBalance, statementDate: lastBal ? lastBal.date : null,
      difference: stmtBalance === null ? null : stmtBalance - (bank + notInBooks.reduce((t, x) => t + x.amount, 0)), reconciledCount: entries.length - pending.length };
  };

  // ---------------------------------------------------------------- instruments
  function chequeStatus(b, v, ledgerId, asOf) {
    const bd = b.bankDate(v, ledgerId); const i = v.instrument || {};
    if (v.cancelled) return 'Cancelled';
    if (bd && bd <= asOf) return 'Cleared';
    if (i.date && i.date > asOf) return 'Post-dated';
    if (i.date && LK.addYears && addDays(addMonths(i.date, RULES.chequeValidMonths), -1) < asOf) return 'Stale';
    return 'Pending';
  }
  function addMonths(iso, n) { const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 + n, d = +iso.slice(8, 10); const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12 + 1; const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate(); return yy + '-' + pad2(mm) + '-' + pad2(Math.min(d, last)); }
  /** Cheques and other instruments on bank ledgers. kind: 'issued' (payments) | 'received' | '' */
  B.chequeRegister = function (from, to, opts) {
    opts = opts || {}; const asOf = opts.asOf || to;
    const banks = opts.ledgerId ? [this.ledger(opts.ledgerId)] : this.bankLedgers();
    const out = [];
    for (const bl of banks) {
      for (const v of this.d.vouchers) {
        if (!v.instrument || (from && v.date < from) || (to && v.date > to)) continue;
        if (opts.kind && opts.kind !== 'All' && v.instrument.kind !== opts.kind) continue;
        const amt = v.entries.filter(e => e.ledgerId === bl.id).reduce((t, e) => t + e.amount, 0); if (!amt) continue;
        const other = v.entries.filter(e => e.ledgerId !== bl.id && Math.sign(e.amount) === -Math.sign(amt)).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
        out.push({ vid: v.id, bank: bl.name, ledgerId: bl.id, date: v.date, label: this.voucherLabel(v), dir: amt < 0 ? 'Issued' : 'Received', amount: Math.abs(amt), kind: v.instrument.kind, no: v.instrument.no,
          instDate: v.instrument.date || v.date, party: other ? (this.ledger(other.ledgerId) || {}).name : '', favouring: v.instrument.favouring || '', bankDate: this.bankDate(v, bl.id), status: chequeStatus(this, v, bl.id, asOf) });
      }
    }
    return out.sort((a, b) => a.instDate.localeCompare(b.instDate) || String(a.no).localeCompare(String(b.no)));
  };
  B.pdcSummary = function (asOf) { return this.chequeRegister(null, null, { asOf }).filter(c => c.status === 'Post-dated'); };
  /** Cheques/DDs received and not yet cleared, for a deposit slip. */
  B.depositSlip = function (ledgerId, upto) {
    const rows = this.chequeRegister(null, upto, { ledgerId, asOf: upto }).filter(c => c.dir === 'Received' && ['Cheque', 'DD'].includes(c.kind) && c.status === 'Pending');
    return { bank: this.ledger(ledgerId), date: upto, rows, total: rows.reduce((t, r) => t + r.amount, 0) };
  };
  B.paymentAdvice = function (vid) {
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const bank = v.entries.map(e => this.ledger(e.ledgerId)).find(l => l && this.bankLedgers().some(x => x.id === l.id));
    const party = v.entries.filter(e => e.amount > 0).map(e => this.ledger(e.ledgerId)).find(l => l && !(l.tds && l.tds.duty) && !this.bankLedgers().some(x => x.id === l.id));
    if (!party) throw new LedgerError('No party in this voucher');
    const paid = bank ? -v.entries.filter(e => e.ledgerId === bank.id).reduce((t, e) => t + e.amount, 0) : v.entries.filter(e => e.amount < 0).reduce((t, e) => t - e.amount, 0);
    const tdsAmt = v.tds && v.tds.lines ? v.tds.lines.reduce((t, x) => t + x.actual, 0) : 0;
    return { voucher: v, label: this.voucherLabel(v), party, bank, amount: paid, gross: v.entries.filter(e => e.ledgerId === party.id).reduce((t, e) => t + e.amount, 0), tds: tdsAmt,
      instrument: v.instrument, narration: v.narration || '', company: this.company, words: LK.amountInWords ? LK.amountInWords(paid) : '' };
  };
  /** Bulk payment file (generic CSV that most banks' bulk upload accepts after mapping). */
  B.ePaymentFile = function (vids, opts) {
    opts = opts || {};
    const rows = [], errors = [];
    for (const id of vids) {
      let a; try { a = this.paymentAdvice(id); } catch (e) { errors.push(e.message); continue; }
      const p = a.party; const ifsc = String(p.ifsc || '').toUpperCase(); const acc = String(p.accountNo || '').replace(/\s/g, '');
      const bad = [];
      if (!acc || !/^\d{6,18}$/.test(acc)) bad.push('account number'); if (!IFSC_RE.test(ifsc)) bad.push('IFSC');
      if (bad.length) { errors.push(p.name + ': ' + bad.join(' and ') + ' missing or wrong (ledger > Bank details)'); continue; }
      const mode = (a.instrument && ['NEFT', 'RTGS', 'IMPS'].includes(a.instrument.kind)) ? a.instrument.kind : a.amount >= 20000000 ? 'RTGS' : 'NEFT';
      rows.push({ vid: id, mode, name: (p.beneficiaryName || p.mailingName || p.name).slice(0, 35), account: acc, ifsc, amount: a.amount, date: a.voucher.date, ref: (a.voucher.ref || ('V' + a.voucher.number)).slice(0, 16), email: p.email || '', narration: (a.narration || 'Payment').slice(0, 30) });
    }
    const esc = s => { s = String(s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = ['Payment Mode,Beneficiary Name,Beneficiary Account No,IFSC,Amount,Value Date,Customer Reference,Beneficiary Email,Remarks']
      .concat(rows.map(r => [r.mode, r.name, r.account, r.ifsc, (r.amount / 100).toFixed(2), r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + '/' + r.date.slice(0, 4), r.ref, r.email, r.narration].map(esc).join(','))).join('\r\n') + '\r\n';
    return { rows, errors, csv, total: rows.reduce((t, r) => t + r.amount, 0) };
  };
  /** Cheque print data. CTS-2010 cheques are 202 x 92 mm. Positions in mm from the top-left of the cheque. */
  const CHEQUE_LAYOUTS = {
    'CTS-2010': { w: 202, h: 92, date: { x: 158, y: 9, boxed: true, gap: 4.4 }, payee: { x: 24, y: 22, w: 140 }, words1: { x: 32, y: 30, w: 135 }, words2: { x: 10, y: 38, w: 120 }, amount: { x: 152, y: 37, w: 42 }, acPayee: { x: 12, y: 6 }, sign: { x: 150, y: 62 } }
  };
  B.chequeData = function (vid, opts) {
    opts = opts || {};
    const v = this.voucher(vid); if (!v) throw new LedgerError('Voucher not found');
    const a = this.paymentAdvice(vid);
    const i = v.instrument || {};
    const date = i.date || v.date;
    const layoutName = (a.bank && a.bank.chequeLayout && CHEQUE_LAYOUTS[a.bank.chequeLayout]) ? a.bank.chequeLayout : 'CTS-2010';
    const words = LK.amountInWords ? LK.amountInWords(a.amount, 'Rupees') : '';
    return { vid, layout: Object.assign({ name: layoutName }, CHEQUE_LAYOUTS[layoutName]), payee: i.favouring || a.party.beneficiaryName || a.party.mailingName || a.party.name, date, ddmmyyyy: date.slice(8, 10) + date.slice(5, 7) + date.slice(0, 4),
      amount: a.amount, amountText: '**' + LK.fmtAmount(a.amount) + '/-', words, acPayee: opts.acPayee !== false, no: i.no || '', bank: a.bank ? a.bank.name : '' };
  };
  /** UPI payment request URI (NPCI deep-link format). amount in paise. */
  function upiUri(o) {
    const q = ['pa=' + encodeURIComponent(o.pa), 'pn=' + encodeURIComponent(o.pn || '')];
    if (o.am) q.push('am=' + (o.am / 100).toFixed(2));
    q.push('cu=INR'); if (o.tn) q.push('tn=' + encodeURIComponent(String(o.tn).slice(0, 50))); if (o.tr) q.push('tr=' + encodeURIComponent(String(o.tr).slice(0, 35)));
    return 'upi://pay?' + q.join('&');
  }
  /** UPI request for the amount a sales voucher is due, if UPI is set up. */
  B.upiForVoucher = function (v) {
    const s = this.bankSettings(); if (!s.upiId) return null;
    const party = v.partyId ? v.entries.find(e => e.ledgerId === v.partyId) : v.entries.find(e => e.amount > 0);
    const am = party ? Math.abs(party.amount) : 0; if (!am) return null;
    const t = this.vtype(v.typeId); const no = (t && t.abbr ? t.abbr + '/' : '') + v.number;
    return { uri: upiUri({ pa: s.upiId, pn: s.upiName || this.company.mailingName || this.company.name, am, tn: 'Invoice ' + no, tr: no }), amount: am, upiId: s.upiId };
  };

  // ---------------------------------------------------------------- keep statement matches in step with the vouchers
  // A statement line matched to a voucher that is deleted, cancelled, made optional, or altered so that it no longer
  // carries that amount on that bank is released, so it shows again under "not in books" and can be matched afresh.
  function releaseLines(b, vid) {
    const S = b.d.banking && b.d.banking.statements; if (!S) return;
    const v = b.voucher(vid); const live = v && !v.cancelled && !v.optional;
    for (const lid of Object.keys(S)) {
      const amt = live ? v.entries.filter(e => e.ledgerId === lid).reduce((t, e) => t + e.amount, 0) : 0;
      for (const l of S[lid]) if (l.vid === vid && (!live || amt !== l.amount)) {
        l.vid = null;
        if (v && v.bankDates) { delete v.bankDates[lid]; if (!Object.keys(v.bankDates).length) delete v.bankDates; }
      }
    }
    if (live && v.bankDates) { for (const lid of Object.keys(v.bankDates)) if (!v.entries.some(e => e.ledgerId === lid)) delete v.bankDates[lid]; if (!Object.keys(v.bankDates).length) delete v.bankDates; }
  }
  const saveV = B.saveVoucher, delV = B.deleteVoucher, cancelV = B.cancelVoucher;
  B.saveVoucher = function (v) { const r = saveV.apply(this, arguments); if (v && v.id && r) releaseLines(this, r.id); return r; };
  B.deleteVoucher = function (id) { const r = delV.apply(this, arguments); releaseLines(this, id); return r; };
  B.cancelVoucher = function (id) { const r = cancelV.apply(this, arguments); releaseLines(this, id); return r; };

  Object.assign(LK, { BANK_RULES: RULES, CHEQUE_LAYOUTS, IFSC_RE, UPI_RE, parseBankCsv, parseMt940, parseBankStatement, parseStmtDate, parseStmtAmount, upiUri, addMonths });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof window !== 'undefined' ? window : globalThis);
