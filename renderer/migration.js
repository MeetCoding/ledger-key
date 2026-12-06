/* LedgerKey migration check (v1.0). After importing a Tally XML export, compare LedgerKey's Trial Balance and Stock Summary
   with the same reports exported from Tally (XML from Display > Trial Balance / Stock Summary > Alt+E, or CSV/Excel saved as CSV).
   No DOM. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, norm } = LK;
  const B = LK.Books.prototype;
  const num = s => { const t = String(s == null ? '' : s).trim(); if (!t) return 0; const neg = /^\(.*\)$/.test(t) || /-/.test(t.replace(/^[^\d-]*/, '').slice(0, 1)); const v = parseFloat(t.replace(/[^0-9.]/g, '')); return isNaN(v) ? 0 : Math.round((neg ? -v : v) * 100); };

  /** Parses a Tally report export. kind: 'tb' (Trial Balance) or 'stock' (Stock Summary). Returns { kind, rows: [{ name, amount (+Dr/−Cr) | qty, value }] } */
  function parseTallyReport(text) {
    const t = String(text || '').replace(/^﻿/, '');
    if (/<ENVELOPE|<DSPACCNAME/i.test(t)) {
      const doc = LK.parseXml(t);
      const env = doc.children.find(c => c.name === 'ENVELOPE') || doc;
      const rows = []; let kind = null; let cur = null;
      const text1 = (n, path) => { let x = n; for (const p of path) { x = x && x.children.find(c => c.name === p); } return x ? x.text.trim() : ''; };
      for (const c of env.children) {
        if (c.name === 'DSPACCNAME') { cur = { name: text1(c, ['DSPDISPNAME']) }; continue; }
        if (!cur) continue;
        if (c.name === 'DSPACCINFO') {
          kind = kind || 'tb';
          // Tally writes debits as negative numbers
          const dr = num(text1(c, ['DSPCLDRAMT', 'DSPCLDRAMTA'])), cr = num(text1(c, ['DSPCLCRAMT', 'DSPCLCRAMTA']));
          rows.push({ name: cur.name, amount: -dr - cr }); cur = null;
        } else if (c.name === 'DSPSTKINFO') {
          kind = kind || 'stock';
          const cl = c.children.find(x => x.name === 'DSPSTKCL') || c;
          const q = text1(cl, ['DSPCLQTY']); const qty = parseFloat(String(q).replace(/[^0-9.\-]/g, '')) || 0;
          rows.push({ name: cur.name, qty: Math.round(qty * LK.QTY_UNIT), unit: (String(q).match(/[A-Za-z]+/) || [''])[0], value: Math.abs(num(text1(cl, ['DSPCLAMTA']))) }); cur = null;
        }
      }
      if (!rows.length) throw new LedgerError('No report lines found. Export Trial Balance or Stock Summary from Tally as XML (Alt+E > Export > Format XML).');
      return { kind, rows };
    }
    // CSV (Tally Excel export saved as CSV, or typed)
    const lines = t.split(/\r?\n/).map(l => { const out = []; let cell = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cell.trim()); cell = ''; } else cell += ch; } out.push(cell.trim()); return out; }).filter(r => r.some(Boolean));
    const hi = lines.findIndex(r => r.some(c => /particulars|name|ledger|item/i.test(c)) && r.some(c => /debit|credit|closing|value|quantity|balance/i.test(c)));
    if (hi < 0) throw new LedgerError('Could not find the headings (Particulars, Debit, Credit, or Quantity, Value)');
    const h = lines[hi].map(c => c.toLowerCase());
    const col = re => h.findIndex(c => re.test(c));
    const iName = col(/particulars|name|ledger|item/), iDr = col(/debit/), iCr = col(/credit/), iBal = col(/closing|balance/), iQty = col(/quantity|qty/), iVal = col(/value|amount/);
    const rows = []; const stock = iQty >= 0;
    for (const r of lines.slice(hi + 1)) {
      const name = r[iName]; if (!name || /^grand total|^total$/i.test(name)) continue;
      if (stock) rows.push({ name, qty: Math.round((parseFloat(String(r[iQty]).replace(/[^0-9.\-]/g, '')) || 0) * LK.QTY_UNIT), value: Math.abs(num(r[iVal])) });
      else if (iDr >= 0 || iCr >= 0) rows.push({ name, amount: Math.abs(num(r[iDr])) - Math.abs(num(r[iCr])) });
      else { const s = String(r[iBal] || ''); rows.push({ name, amount: /cr/i.test(s) ? -Math.abs(num(s)) : Math.abs(num(s)) }); }
    }
    return { kind: stock ? 'stock' : 'tb', rows };
  }

  /** Trial balance check: each Tally line (a ledger or a group) against LedgerKey's closing balance on asOf. */
  B.migrationCompareTb = function (rows, asOf) {
    const from = this.fyStart(asOf);
    const bal = this.balances(from, asOf); const tot = this.groupTotals(bal, this.stockIntegrated() ? this.stockAt(asOf) : 0);
    const pl = this.profitLoss(from, asOf);
    const out = []; let tallyDr = 0, tallyCr = 0, diffs = 0;
    for (const r of rows) {
      let lk = null, kind = '';
      const l = this.ledgerByName(r.name); const g = !l && this.groupByName(r.name);
      if (l) { const b = bal.get(l.id); lk = b ? (b.rev ? b.closing : b.closing) : 0; kind = 'Ledger'; }
      else if (g) { lk = tot.get(g.id).closing; kind = 'Group'; }
      else if (/profit\s*&?\s*loss/i.test(r.name)) { const p = this.d.ledgers.find(x => x.isPnL); lk = p ? bal.get(p.id).closing : 0; kind = 'Ledger'; }
      if (r.amount > 0) tallyDr += r.amount; else tallyCr -= r.amount;
      const diff = lk === null ? null : lk - r.amount;
      if (diff === null || diff) diffs++;
      out.push({ name: r.name, kind: kind || 'Not found', tally: r.amount, ledgerkey: lk, diff, status: lk === null ? 'Missing in LedgerKey' : diff ? 'Differs' : 'Matched' });
    }
    void pl;
    return { asOf, rows: out, matched: out.filter(x => x.status === 'Matched').length, differences: diffs, tallyDr, tallyCr, ok: diffs === 0 && out.length > 0 };
  };
  B.migrationCompareStock = function (rows, asOf) {
    const from = this.fyStart(asOf);
    if (!this.stockSummary) throw new LedgerError('Inventory is not available');
    const S = this.stockSummary(from, asOf); const GT = this.stockGroupTotals(S);
    const out = []; let diffs = 0;
    for (const r of rows) {
      const it = this.itemByName(r.name); const sg = !it && this.stockGroupByName(r.name);
      let qty = null, value = null, kind = 'Not found';
      if (it) { const s = S.get(it.id) || { qty: 0, value: 0 }; qty = s.qty; value = s.value; kind = 'Item'; }
      else if (sg) { const t = GT.get(sg.id); kind = 'Stock Group'; value = t.value; qty = t.qtyAddable ? t.qty : null; }
      const dq = qty === null || !r.qty ? 0 : qty - r.qty; const dv = value === null ? null : value - r.value;
      const status = kind === 'Not found' ? 'Missing in LedgerKey' : (dq || Math.abs(dv) > 100) ? 'Differs' : 'Matched'; // values within Re 1 (rounding of rates)
      if (status !== 'Matched') diffs++;
      out.push({ name: r.name, kind, tallyQty: r.qty, tallyValue: r.value, qty, value, diffQty: dq, diffValue: dv, status });
    }
    return { asOf, rows: out, matched: out.filter(x => x.status === 'Matched').length, differences: diffs, ok: diffs === 0 && out.length > 0 };
  };

  Object.assign(LK, { parseTallyReport });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof window !== 'undefined' ? window : globalThis);
