/* LedgerKey v1.0 experience: migration check from Tally, per-screen help (Ctrl+F1) and migration guide, rebindable keymap
   with reset to the TallyPrime-parity default, printable cheat sheet, dark mode and high contrast, accessibility labels,
   update check, opt-in error log, preferences. */
'use strict';

/* ---------------------------------------------------------------- preferences: theme, error log, update check */
const Prefs = {
  apply() {
    const s = App.settings || {};
    document.body.classList.toggle('dark', s.theme === 'dark');
    document.body.classList.toggle('hc', !!s.highContrast);
    document.body.classList.toggle('big-focus', !!s.bigFocus);
  },
  async set(k, v) { App.settings[k] = v; await Store.setSettings(App.settings); this.apply(); },
  async toggleDark() { await this.set('theme', App.settings.theme === 'dark' ? 'light' : 'dark'); Toast.show(App.settings.theme === 'dark' ? 'Dark mode on (Ctrl+Alt+D)' : 'Dark mode off'); }
};
function preferencesForm() {
  const s = App.settings; const yn = x => x ? 'Yes' : 'No';
  return new FormScreen('Preferences', {
    heading: 'Preferences', subtitle: 'Saved on this computer', labelWidth: '320px', kind: 'preferences',
    values: { dark: yn(s.theme === 'dark'), hc: yn(s.highContrast), focus: yn(s.bigFocus), errorLog: yn(s.errorLog), updates: yn(s.checkUpdates) },
    fields: [
      { key: 'dark', label: 'Dark mode (Ctrl+Alt+D)', type: 'yesno', sect: 'Display' },
      { key: 'hc', label: 'High contrast', type: 'yesno' },
      { key: 'focus', label: 'Thick focus outline', type: 'yesno' },
      { key: 'errorLog', label: 'Keep an error log on this computer', type: 'yesno', sect: 'Privacy', help: 'Errors are written to a local file only. Nothing is sent anywhere. F1 > Error Log shows it.' },
      { key: 'updates', label: 'Check for a new version when LedgerKey starts', type: 'yesno', help: 'Asks GitHub for the latest release number; nothing is downloaded or installed' }
    ],
    onAccept: async v => { Object.assign(App.settings, { theme: v.dark ? 'dark' : 'light', highContrast: v.hc, bigFocus: v.focus, errorLog: v.errorLog, checkUpdates: v.updates }); await Store.setSettings(App.settings); Prefs.apply(); Toast.show('Preferences saved'); return true; },
    after: () => App.pop()
  });
}
const Updates = {
  async check(quiet) {
    let r; try { r = await Store.checkUpdate(); } catch (e) { if (!quiet) Toast.show('Could not check for updates: ' + e.message, true); return; }
    if (!r.newer) { if (!quiet) Toast.show('LedgerKey ' + r.current + ' is the latest version' + (r.note ? ' (' + r.note + ')' : '')); return; }
    if (await Dialog.confirm('LedgerKey ' + r.latest + ' is available (you have ' + r.current + ').' + (r.notes ? '\n\n' + r.notes.slice(0, 600) : '') + '\n\nOpen the download page? Back up your data (Alt+Y) before installing. Your current version keeps working if you go back to it.', 'Update Available')) {
      try { await Store.openShare(r.url); } catch (e) { Toast.show(e.message, true); }
    }
  }
};
window.addEventListener('error', e => { try { Store.logError({ kind: 'renderer', message: e.message, stack: e.error && e.error.stack }); } catch (err) { /* ignore */ } });
window.addEventListener('unhandledrejection', e => { try { Store.logError({ kind: 'promise', message: String(e.reason && e.reason.message || e.reason), stack: e.reason && e.reason.stack }); } catch (err) { /* ignore */ } });

/* ---------------------------------------------------------------- keymap: rebind, reset, cheat sheet */
const Keymap = {
  /** custom: { pressedKey: defaultKey } — the user's key performs the default key's action. */
  get custom() { return (App.settings && App.settings.keymap) || {}; },
  translate(k) { const m = this.custom; return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : k; },
  /** key the user now presses for a default key */
  keyFor(def) { const m = this.custom; for (const [u, d] of Object.entries(m)) if (d === def && u !== def) return u; return Object.prototype.hasOwnProperty.call(m, def) ? null : def; },
  rebindable(k) { return /^(Ctrl\+|Alt\+|F\d)/.test(k) && !['Ctrl+A', 'Alt+F4'].includes(k); },
  async bind(def, user) {
    if (!this.rebindable(user)) throw new Error('Use a key with Ctrl or Alt, or a function key (Ctrl+A and Alt+F4 are fixed)');
    const m = Object.assign({}, this.custom); const has = k => Object.prototype.hasOwnProperty.call(m, k);
    for (const [u, d] of Object.entries(m)) if (d === def) delete m[u];   // the action's old key
    const before = has(user) ? m[user] : user;                            // what the new key did until now
    m[user] = def;
    if (!has(def)) m[def] = before;                                       // swap, so no action is lost
    for (const [u, d] of Object.entries(m)) if (u === d) delete m[u];
    App.settings.keymap = m; await Store.setSettings(App.settings);
  },
  async reset() { App.settings.keymap = {}; await Store.setSettings(App.settings); },
  capture(title) {
    return new Promise(res => {
      const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog', role: 'dialog' }, h('div', { class: 'd-title', text: title }), h('div', { class: 'd-body' }, h('div', { class: 'd-note', text: 'Press the new key (with Ctrl or Alt, or a function key). Esc cancels.' })))),
        onKey: k => { if (k === 'Escape') { Overlay.pop(o); res(null); return true; } if (k === 'Enter' || !/\+|^F\d/.test(k)) return true; Overlay.pop(o); res(k); return true; } };
      Overlay.push(o);
    });
  }
};
Object.assign(Reports, {
  keymap() {
    const keys = () => { const out = []; for (const s of SHORTCUTS) if (s.length > 1) for (const k of String(s[0]).split(' / ')) if (Keymap.rebindable(k.trim()) && /^[A-Za-z0-9+]+$/.test(k.trim())) out.push({ key: k.trim(), what: s[1], where: s[2] }); return out.filter((x, i, a) => a.findIndex(y => y.key === x.key) === i); };
    return new ReportScreen('Keymap', {
      periodMode: 'none', detailable: false, sub: () => 'Enter rebinds the selected shortcut · Alt+R resets everything to the TallyPrime-parity default · Ctrl+P prints the cheat sheet',
      buttons: s => [{ key: 'Alt+R', label: 'Reset to Default', run: async () => { if (await Dialog.confirm('Reset all shortcuts to the default (TallyPrime parity)?', 'Keymap')) { await Keymap.reset(); s.rebuild(); Toast.show('Keymap reset'); } } }],
      build: s => ({ type: 'table', columns: [{ label: 'Default', w: '130px' }, { label: 'Your Key', w: '130px' }, { label: 'Action' }, { label: 'Where', w: '200px' }],
        rows: keys().map(x => { const now = Keymap.keyFor(x.key); return { key: x.key, cls: now !== x.key ? 'bold' : '', cells: [x.key, now === null ? '(none)' : now, x.what, x.where],
          drill: async () => { const u = await Keymap.capture('New key for: ' + x.what); if (!u) return; try { await Keymap.bind(x.key, u); s.rebuild(); Toast.show(u + ' now does what ' + x.key + ' did'); } catch (e) { Toast.show(e.message, true); } } }; }) })
    });
  },
  cheatSheet() {
    return new ReportScreen('Keyboard Cheat Sheet', {
      periodMode: 'none', detailable: false, sub: () => 'Ctrl+P prints this sheet' + (Object.keys(Keymap.custom).length ? ' · your own key bindings are shown' : ''),
      build: () => ({ type: 'table', columns: [{ label: 'Key', w: '170px' }, { label: 'Action' }, { label: 'Where', w: '200px' }],
        rows: SHORTCUTS.map((s, i) => s.length === 1 ? { key: 's' + i, cells: [s[0], '', ''], cls: 'bold', nosel: true } : { key: 's' + i, cells: [String(s[0]).split(' / ').map(k => { const n = Keymap.keyFor(k.trim()); return n && n !== k.trim() ? n + ' (was ' + k.trim() + ')' : k; }).join(' / '), s[1], s[2]] }) })
    });
  }
});

/* ---------------------------------------------------------------- per-screen help (Ctrl+F1) and the migration guide */
const HELP = [
  [/^Gateway/, 'The Gateway is the home screen. Press the underlined letter of a menu item (for example V for Vouchers, D for Display More Reports). Alt+G finds any report or master by name; Alt+F searches ledgers, items and vouchers.'],
  [/Voucher (Creation|Alteration)|Accounting Voucher/, 'Choose the voucher type with F4-F10 (Ctrl+F8/F9 for notes). Enter moves to the next field; Ctrl+A saves. Ctrl+H changes the entry mode (single, double, item invoice). Alt+C opens the calculator in an amount field. Alt+B records cheque or transfer details, Alt+T fills TDS/TCS, Alt+I and Alt+W handle e-invoice and e-way bill.'],
  [/Ledger (Creation|Alteration)/, 'Under: pick the group (Alt+C creates one). Opening balance is for the first day of the books. GST, MSME, TDS/TCS and bank details appear for the groups they apply to. Ctrl+A saves; Alt+D deletes when the ledger has no vouchers.'],
  [/^Balance Sheet|^Profit|^Trial Balance|Group Summary/, 'Enter drills into a group or ledger; Esc comes back. F2 changes the period, Alt+F1 shows details, Ctrl+E exports to Excel (CSV), Ctrl+P prints.'],
  [/^Ledger/, 'Ledger vouchers for the period. Enter opens a voucher; Ctrl+Enter alters it. F2 changes the period.'],
  [/Bank Reconciliation/, 'Import the bank statement (Alt+I: CSV or MT940), then Alt+M matches it with your entries by amount, date, cheque number and name. Enter on an entry sets its bank date; Enter on a statement line matches it by hand or creates the voucher (bank charges, interest). The difference line should read "Reconciled".'],
  [/TDS|TCS/, 'Mark parties "Is TDS deductable" and set the nature of payment on expense ledgers (or the party). In vouchers, Alt+T fills the deduction. Pay with a Payment voucher (Alt+T > Fill pending TDS) and enter the challan. The Quarterly Statement exports the data for the return preparation utility (Ctrl+E).'],
  [/GST|GSTR/, 'GST reports read the GST details saved with each voucher. Alt+R recomputes after you change masters. Export the JSON (Ctrl+E) for the GST portal, or upload through the online services (Alt+J) when a GSP is connected.'],
  [/POS/, 'Scan a barcode or type an item and press Enter (3*name sells 3). Arrow keys select a line; Alt+Q/Alt+R/Alt+D change quantity, rate and discount. Ctrl+A takes the payment (cash, card, UPI).'],
  [/Dashboard/, 'Arrow keys move between tiles; Enter opens the report behind a tile. F2 changes the date.'],
  [/Payment Reminders/, 'Space selects parties, Alt+E e-mails the reminder to each selected party, Alt+W opens WhatsApp for the party on the line. Set up e-mail with Alt+M > E-mail Settings.'],
  [/Migration/, 'See the migration guide (F1 > Migration Guide).']
];
const MIGRATION_GUIDE = [
  'Moving from Tally to LedgerKey',
  '1. In Tally, open the company and export masters and vouchers: Alt+E (Export) > Masters (and Transactions) > Format: XML. One file can carry both.',
  '2. In LedgerKey, create the company with the same financial year and state (Alt+K > Create), then Alt+O > Tally XML to import the file.',
  '3. In Tally, display the Trial Balance as on the last date you imported, then Alt+E > Current > Format: XML (or Excel). Do the same for the Stock Summary if you keep inventory.',
  '4. In LedgerKey, open Migration Check (Alt+G > Migration Check) and load both files. Every line should read "Matched". Lines that differ usually point to vouchers that were skipped (see the import summary) or masters that need a fix.',
  '5. Keep Tally read-only for a month while you work in LedgerKey, then compare once more.'
].join('\n\n');
const ScreenHelp = {
  text() {
    const s = App.top(); const title = s ? s.title || '' : '';
    const hit = HELP.find(([re]) => re.test(title));
    const keys = s ? [...(s.buttons ? s.buttons() : []), ...(s.bottom ? s.bottom() : [])].filter(b => b && b.key && b.label && !b.hidden && !b.off).map(b => (Keymap.keyFor(b.key) || b.key) + '  ' + b.label) : [];
    return { title: 'Help: ' + (title || 'LedgerKey'), body: (hit ? hit[1] : 'Enter accepts, Esc goes back, and the bar on the right lists the keys for this screen. Alt+G goes anywhere; Alt+F searches.') +
      (keys.length ? '\n\nKeys on this screen:\n' + keys.slice(0, 20).join('\n') : '') + '\n\nF1 menu: all shortcuts, printable cheat sheet, keymap, migration guide.' };
  },
  open() { const t = this.text(); return Dialog.alert(t.body, t.title); }
};
/* ---------------------------------------------------------------- migration check */
const Migration = { tb: null, stock: null };
function migrationMenu() {
  return new MenuScreen('Migration Check', { menuTitle: 'Migration from Tally', sections: () => [
    { header: 'Steps', items: [
      { label: '1. Import Tally XML (masters and vouchers)', mn: '1', run: () => Actions.importTally() },
      { label: '2. Load Tally Trial Balance export', mn: '2', hint: Migration.tb ? Migration.tb.rows.length + ' lines loaded' : '', run: () => Migration.load('tb') },
      { label: '3. Load Tally Stock Summary export', mn: '3', hint: Migration.stock ? Migration.stock.rows.length + ' lines loaded' : 'optional', run: () => Migration.load('stock') },
      { label: '4. Compare Trial Balance', mn: '4', off: !Migration.tb, offMsg: 'Load the Tally Trial Balance first (step 2)', run: () => App.push(Reports.migrationTb()) },
      { label: '5. Compare Stock Summary', mn: '5', off: !Migration.stock, offMsg: 'Load the Tally Stock Summary first (step 3)', run: () => App.push(Reports.migrationStock()) }] },
    { header: 'Help', items: [{ label: 'Migration guide', mn: 'G', run: () => Dialog.alert(MIGRATION_GUIDE, 'Migration Guide') }] }] });
}
Migration.load = async function (kind) {
  const f = await Store.openFile({ filters: [{ name: 'Tally report export (XML or CSV)', extensions: ['xml', 'csv', 'txt'] }] }); if (!f) return;
  let p; try { p = LK.parseTallyReport(f.content); } catch (e) { Toast.show(e.message, true); return; }
  if (p.kind !== kind) { Toast.show('This file looks like a ' + (p.kind === 'tb' ? 'Trial Balance' : 'Stock Summary') + ' export', true); return; }
  const asOf = await Dialog.date('Figures in the Tally export are as on', App.period().to); if (!asOf) return;
  Migration[kind] = Object.assign(p, { asOf, file: f.name });
  Toast.show(p.rows.length + ' lines loaded from ' + f.name);
  App.push(kind === 'tb' ? Reports.migrationTb() : Reports.migrationStock());
};
Object.assign(Reports, {
  migrationTb() {
    return new ReportScreen('Migration Check: Trial Balance', { periodMode: 'none', detailable: false,
      sub: () => { const m = Migration.tb; const c = App.books.migrationCompareTb(m.rows, m.asOf); return m.file + ' · as on ' + LK.fmtDate(m.asOf) + ' · ' + c.matched + ' of ' + c.rows.length + ' lines match' + (c.ok ? ' · ALL MATCHED' : ''); },
      build: () => { const m = Migration.tb; const c = App.books.migrationCompareTb(m.rows, m.asOf);
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Kind', w: '90px' }, { label: 'As per Tally', cls: 'amt', w: '150px' }, { label: 'As per LedgerKey', cls: 'amt', w: '150px' }, { label: 'Difference', cls: 'amt', w: '130px' }, { label: 'Status', w: '170px' }],
          rows: c.rows.map((r, i) => ({ key: 'r' + i, cls: r.status === 'Matched' ? '' : 'neg', cells: [r.name, r.kind, R.drcr(r.tally), r.ledgerkey === null ? '' : R.drcr(r.ledgerkey), r.diff ? R.drcr(r.diff) : '', r.status],
            drill: () => { const l = App.books.ledgerByName(r.name); const g = !l && App.books.groupByName(r.name); if (l) App.push(Reports.ledger(l.id)); else if (g) App.push(Reports.groupSummary(g.id)); } })) }; } });
  },
  migrationStock() {
    return new ReportScreen('Migration Check: Stock Summary', { periodMode: 'none', detailable: false,
      sub: () => { const m = Migration.stock; const c = App.books.migrationCompareStock(m.rows, m.asOf); return m.file + ' · as on ' + LK.fmtDate(m.asOf) + ' · ' + c.matched + ' of ' + c.rows.length + ' lines match' + (c.ok ? ' · ALL MATCHED' : ''); },
      build: () => { const m = Migration.stock; const b = App.books; const c = b.migrationCompareStock(m.rows, m.asOf); const q = x => x === null || x === undefined ? '' : (x / LK.QTY_UNIT).toLocaleString('en-IN');
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Kind', w: '100px' }, { label: 'Tally Qty', cls: 'amt', w: '90px' }, { label: 'LedgerKey Qty', cls: 'amt', w: '110px' }, { label: 'Tally Value', cls: 'amt', w: '120px' }, { label: 'LedgerKey Value', cls: 'amt', w: '130px' }, { label: 'Status', w: '170px' }],
          rows: c.rows.map((r, i) => ({ key: 'r' + i, cls: r.status === 'Matched' ? '' : 'neg', cells: [r.name, r.kind, q(r.tallyQty), q(r.qty), R.amt(r.tallyValue), r.value === null ? '' : R.amt(r.value), r.status] })) }; } });
  }
});

/* ---------------------------------------------------------------- accessibility */
const A11y = {
  patch(root) {
    root = root || document.body;
    for (const inp of root.querySelectorAll('input:not([aria-label])')) {
      const row = inp.closest('.frow, .f-row, .field, tr, label'); let lab = row && row.querySelector('label, .flabel, .f-label, td');
      if (lab && lab !== inp && lab.textContent.trim()) inp.setAttribute('aria-label', lab.textContent.trim().replace(/\s*:\s*$/, ''));
    }
    for (const t of root.querySelectorAll('table.rt:not([role])')) t.setAttribute('role', 'grid');
    for (const d of root.querySelectorAll('.dialog:not([role]), .picker:not([role])')) { d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); }
    for (const r of root.querySelectorAll('table.rt tr')) { const sel = r.classList.contains('sel'); if ((r.getAttribute('aria-selected') === 'true') !== sel) r.setAttribute('aria-selected', sel ? 'true' : 'false'); }
  },
  start() {
    const toast = $('#toast'); if (toast) { toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite'); }
    const rb = $('#rightbar'); if (rb) rb.setAttribute('aria-label', 'Keys for this screen');
    const tm = $('#topmenu'); if (tm) { tm.setAttribute('role', 'menubar'); tm.setAttribute('aria-label', 'Top menu'); }
    let pending = false;
    new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; try { this.patch(); } catch (e) { /* ignore */ } }); })
      .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    this.patch();
  }
};

/* ---------------------------------------------------------------- menus, keys, boot */
Menus['F1'] = () => [
  { label: 'Help for this screen', mn: 'H', hint: 'Ctrl+F1', run: () => ScreenHelp.open() }, { label: 'Keyboard Shortcuts', mn: 'K', run: () => Actions.help() },
  { label: 'Cheat Sheet (printable)', mn: 'C', run: () => App.push(Reports.cheatSheet()) }, { label: 'Keymap (rebind keys)', mn: 'M', run: () => App.push(Reports.keymap()) },
  { label: 'Migration Guide', mn: 'G', run: () => Dialog.alert(MIGRATION_GUIDE, 'Migration Guide') }, { label: 'Preferences (dark mode, error log)', mn: 'P', run: () => App.push(preferencesForm()) },
  { label: 'Check for Updates', mn: 'U', run: () => Updates.check() }, { label: 'Error Log', mn: 'E', run: async () => { const t = await Store.errorLog(); const r = await Dialog.confirm((t || (App.settings.errorLog ? 'No errors logged.' : 'The error log is off (F1 > Preferences).')).slice(-3000) + '\n\nClear the log?', 'Error Log'); if (r) { await Store.errorLog('clear'); Toast.show('Error log cleared'); } } },
  { label: 'Data Path', mn: 'D', run: () => Actions.dataPath() }, { label: 'About LedgerKey', mn: 'A', hint: 'Ctrl+Alt+B', run: () => Actions.about() }];
GLOBAL_KEYS['Ctrl+F1'] = () => ScreenHelp.open();
GLOBAL_KEYS['Ctrl+Alt+D'] = () => Prefs.toggleDark();
Object.assign(Actions, { migration() { if (this.needCompany()) App.push(migrationMenu()); }, preferences() { App.push(preferencesForm()); } });
(function extendGoTo() {
  const go = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const off = !App.co;
    return go().concat([
      { label: 'Migration Check', sectName: 'Data', keywords: 'tally compare trial balance stock summary', off, action: true, run: () => Actions.migration() },
      { label: 'Keymap', sectName: 'Help', keywords: 'shortcuts rebind keys', action: true, run: () => App.push(Reports.keymap()) },
      { label: 'Cheat Sheet', sectName: 'Help', keywords: 'shortcuts print', action: true, run: () => App.push(Reports.cheatSheet()) },
      { label: 'Preferences', sectName: 'Help', keywords: 'dark mode theme contrast error log update', action: true, run: () => App.push(preferencesForm()) },
      { label: 'Check for Updates', sectName: 'Help', keywords: 'version update', action: true, run: () => Updates.check() }]);
  };
})();
(function () {
  const ls = App.loadSettings;
  App.loadSettings = async function () { const r = await ls.apply(this, arguments); try { Prefs.apply(); } catch (e) { /* ignore */ } if (this.settings && this.settings.checkUpdates && !this._updChecked) { this._updChecked = true; setTimeout(() => Updates.check(true), 1500); } return r; };
})();
document.addEventListener('DOMContentLoaded', () => { A11y.start(); });

/* ---------------------------------------------------------------- report toolkit: select lines (Space, Shift+Space, Shift+Up/Down,
   Ctrl+Shift+Home/End), filter (Ctrl+F), exception reports (Ctrl+J); Ctrl+E exports only the selected lines when there are any */
(function extendReports() {
  const P = ReportScreen.prototype;
  const onKey = P.onKey, rowsOf = P.rowsOf, paintSel = P.paintSel, exportRows = P.exportRows, sub = P.rebuild;
  const marks = s => (s._marks = s._marks || new Set());
  const markRow = (s, tr, on) => { if (!tr || !s.selectable(tr._row)) return; const m = marks(s); const k = tr._row.key; if (on === undefined ? !m.has(k) : on) m.add(k); else m.delete(k); };
  P.paintSel = function () { paintSel.call(this); const m = this._marks; for (const list of this.rowEls) for (const tr of list) tr.classList.toggle('marked', !!(m && m.has(tr._row.key))); };
  P.rowsOf = function (side) {
    let rows = rowsOf.call(this, side);
    if (this._collapsed && this._collapsed.size) { // Shift+Enter: lines under a collapsed line (deeper indent) are not shown
      const out = []; let skipBelow = null;
      for (const r of rows) {
        const d = r.ind || 0;
        if (skipBelow !== null) { if (d > skipBelow) continue; skipBelow = null; }
        out.push(r); if (r.key && this._collapsed.has(r.key)) skipBelow = d;
      }
      rows = out;
    }
    if (!this._filter) return rows; const q = this._filter.toLowerCase(); return rows.filter(r => /total/.test(r.cls || '') || [r.label, ...(r.cells || [])].some(c => String(c || '').toLowerCase().includes(q)));
  };
  /** Rows of the current model on one side, unfiltered, and whether a row has lines under it. */
  const modelRows = (s, side) => { const m = s.model; return m.type === 'tshape' ? (side === 0 ? m.left.rows : m.right.rows) : m.rows; };
  const hasChildren = (rows, i) => i + 1 < rows.length && (rows[i + 1].ind || 0) > (rows[i].ind || 0);
  P.rebuild = function () { sub.call(this); if (this._filter) this.subEl.textContent += '  ·  Filter: "' + this._filter + '" (Ctrl+F to change)'; if (this._marks && this._marks.size) this.subEl.textContent += '  ·  ' + this._marks.size + ' selected'; };
  P.exportRows = function () {
    const out = exportRows.call(this); const m = this._marks;
    if (!m || !m.size || this.model.type === 'tshape') return out;
    const keep = new Set(this.model.rows.filter(r => m.has(r.key)).map(r => r.cells.join('\u0001')));
    return out.filter((r, i) => i < 5 || keep.has(r.join('\u0001').replace(/^\s+/, '')) || keep.has(r.join('\u0001')));
  };
  P.onKey = function (k) {
    if (this.cfg.onKey && this.cfg.onKey(this, k)) return true;
    const list = this.rowEls ? this.rowEls[this.sel.side] : [];
    const refresh = () => { this.paintSel(); this.rebuild(); };
    if (k === 'Space') { markRow(this, list[this.sel.i]); this.move(1); refresh(); return true; }
    if (k === 'Shift+Space') { const all = list.filter(tr => this.selectable(tr._row)); const on = all.some(tr => !marks(this).has(tr._row.key)); all.forEach(tr => markRow(this, tr, on)); refresh(); return true; }
    if (k === 'Shift+ArrowDown' || k === 'Shift+ArrowUp') { markRow(this, list[this.sel.i], true); this.move(k === 'Shift+ArrowDown' ? 1 : -1); markRow(this, list[this.sel.i], true); refresh(); return true; }
    if (k === 'Ctrl+Alt+I') { list.forEach(tr => markRow(this, tr)); refresh(); return true; } // invert the selection
    if (k === 'Shift+Enter') { // expand or collapse the line under the cursor
      const tr = list[this.sel.i]; const row = tr && tr._row; if (!row || !row.key) return true;
      const c = this._collapsed = this._collapsed || new Set();
      const rows = modelRows(this, this.sel.side); const i = rows.indexOf(row);
      if (hasChildren(rows, i)) { if (c.has(row.key)) c.delete(row.key); else c.add(row.key); this.render(); return true; }
      if (!this.detailed && this.cfg.detailable !== false) {
        // condensed view: open only this line - show details and keep every other line that has details collapsed
        this.detailed = true; this.selKey = row.key; this.rebuild();
        for (const side of [0, 1]) { if (side === 1 && this.model.type !== 'tshape') break; const rs = modelRows(this, side); rs.forEach((r, j) => { if (r.key && r.key !== row.key && hasChildren(rs, j)) c.add(r.key); }); }
        c.delete(row.key); this.render(); return true;
      }
      Toast.show('This line has no details to expand'); return true;
    }
    if (k === 'Ctrl+Shift+Home' || k === 'Ctrl+Shift+End') { const a = k.endsWith('Home') ? 0 : this.sel.i, z = k.endsWith('Home') ? this.sel.i : list.length - 1; for (let i = a; i <= z; i++) markRow(this, list[i], true); refresh(); return true; }
    if (k === 'Ctrl+F') {
      Dialog.prompt('Filter', [{ key: 'q', label: 'Show lines containing (blank shows all)', value: this._filter || '' }]).then(r => { if (!r) return; this._filter = r.q.trim(); this.rebuild(); });
      return true;
    }
    return onKey.call(this, k);
  };
})();

/* ---------------------------------------------------------------- Ctrl+I more details, Ctrl+J exceptions, field copy/paste */
const MoreDetails = {
  open() {
    const s = App.top(); if (!s || !s.buttons) return;
    const items = (s.buttons() || []).filter(b => b && b.key && /^(Alt|Ctrl)\+/.test(b.key) && !b.hidden && b.label && !['Ctrl+A', 'Ctrl+I'].includes(b.key))
      .map(b => ({ label: b.label, hint: Keymap.keyFor(b.key) || b.key, off: b.off, value: b }));
    if (!items.length) { Toast.show('No more details on this screen'); return; }
    pick({ title: 'More Details (Ctrl+I)', items }).then(it => { if (it && it.value && !it.value.off) it.value.run(); });
  }
};
let fieldClip = '';
GLOBAL_KEYS['Ctrl+I'] = () => MoreDetails.open();
GLOBAL_KEYS['Ctrl+J'] = async () => {
  if (!Actions.needCompany()) return;
  const list = GoTo.items().filter(x => /Exception|Negative|Uncertain|Short Deduction|Reminders|Reorder|Post-dated/i.test(x.label) && !x.off);
  const it = await pick({ title: 'Exception Reports (Ctrl+J)', items: list.map(x => ({ label: x.label, value: x })) }); if (!it) return;
  const x = it.value; if (x.action) return x.run(); const sc = await x.run(); if (sc) App.push(sc);
};
GLOBAL_KEYS['Ctrl+Alt+C'] = () => { const a = document.activeElement; if (a && a.tagName === 'INPUT') { fieldClip = a.value; try { navigator.clipboard && navigator.clipboard.writeText(a.value); } catch (e) { /* ignore */ } Toast.show('Copied: ' + (a.value.length > 40 ? a.value.slice(0, 40) + '…' : a.value)); } };
/** Alt+4 / Ctrl+4: type the company's currency symbol at the cursor (TallyPrime parity). */
GLOBAL_KEYS['Alt+4'] = GLOBAL_KEYS['Ctrl+4'] = () => {
  const a = document.activeElement; if (!a || (a.tagName !== 'INPUT' && a.tagName !== 'TEXTAREA') || a.readOnly) return;
  const sym = (App.books && App.books.company.currencySymbol) || '\u20B9';
  const at = a.selectionStart != null ? a.selectionStart : a.value.length, end = a.selectionEnd != null ? a.selectionEnd : at;
  a.value = a.value.slice(0, at) + sym + a.value.slice(end); try { a.setSelectionRange(at + sym.length, at + sym.length); } catch (e) { /* number inputs */ }
  a.dispatchEvent(new Event('input', { bubbles: true }));
};
GLOBAL_KEYS['Ctrl+Alt+V'] = () => { const a = document.activeElement; if (a && a.tagName === 'INPUT' && !a.readOnly && fieldClip) { a.value = fieldClip; a.dispatchEvent(new Event('input', { bubbles: true })); } };

/* ---------------------------------------------------------------- vouchers: Ctrl+T post-dated, Ctrl+F stat autofill */
(function extendVoucher() {
  const buttons = VoucherScreen.prototype.buttons;
  VoucherScreen.prototype.buttons = function () {
    const btns = buttons.call(this);
    btns.push({ key: 'Ctrl+T', label: this.st && this.st.postDated ? 'Post-Dated ✓' : 'Post-Dated', run: () => { if (this.readOnly) return; this.st.postDated = !this.st.postDated; this.dirty = true; this.render(); this.focus(); Toast.show(this.st.postDated ? 'Marked post-dated: it counts from its date' : 'Not post-dated'); } });
    const b = App.books;
    if (b && (b.tdsOn() || b.tcsOn())) btns.push({ key: 'Ctrl+F', label: 'Stat Autofill', hidden: true, run: () => TdsUI.voucherKey(this) });
    return btns;
  };
})();
