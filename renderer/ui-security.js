/* v0.7 screens: opening secured/encrypted/group/server companies, security control (users, roles, policy, period lock,
   encryption, login history), Edit Log views, split company, group companies, data path, scheduled backups,
   server mode (run, find, connect) and languages (Ctrl+K, Ctrl+W). */
'use strict';

const yn = x => (x ? 'Yes' : 'No');
function localDateTime(iso) { const d = new Date(iso); const p = n => String(n).padStart(2, '0'); return LK.fmtDate(d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())) + ' ' + d.toTimeString().slice(0, 8); }
function newCompanyId(name) { return (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'company') + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
const desktopOnly = what => { Toast.show(what + ' is available in the desktop app', true); };

/* ---------------------------------------------------------------- opening companies, login */
const Security = {
  /** Report names used by role rules for a report screen title. */
  reportTargets(title) {
    const t = String(title || '');
    const map = [[/^TDS|TCS/, 'TDS Reports'], [/^Bank |^Cheque|^e-Payments|^Deposit Slip|^Payment Advice|^Post-dated/, 'Banking'], [/^Balance Sheet/, 'Balance Sheet'], [/^Profit & Loss/, 'Profit & Loss'], [/^Trial Balance/, 'Trial Balance'], [/^Day Book/, 'Day Book'],
      [/^Ledger/, 'Ledger'], [/^Group Summary|Receivables|Payables/, 'Group Summary'], [/Cash|Bank Book/, 'Cash/Bank Book'], [/Register|Order Book/, 'Registers'],
      [/^Ratio/, 'Ratio Analysis'], [/Outstanding/, 'Outstanding'], [/^Stock Summary/, 'Stock Summary'], [/GST|GSTR|HSN|Uncertain|Tax Analysis/, 'GST Reports'],
      [/^Edit Log|Deleted Vouchers|Login History/, 'Edit Log'], [/Negative|Exception/, 'Exception Reports'], [/Chart of|List of/, 'Chart of Accounts'],
      [/Godown|Batch|Movement|Ageing|Reorder|Stock|Item/, 'Inventory Reports']];
    const hit = map.find(([re]) => re.test(t));
    return hit ? [hit[1], t] : [t];
  },
  async askVaultPassword(name) {
    const r = await Dialog.prompt('Encrypted Company', [{ key: 'pw', label: 'Password', type: 'password', required: true }], { note: '"' + name + '" is encrypted. Enter its password.' });
    return r ? r.pw : null;
  },
  async openLocal(id, opts) {
    const text = await Store.load(id);
    let json = text, vk = null;
    if (LK.isEncrypted(text)) {
      if (opts.noPrompt) return null;
      const info = LK.encryptedInfo(text);
      for (;;) {
        const pw = await this.askVaultPassword(info.name); if (pw === null) return null;
        try { const r = await LK.decryptCompany(text, pw); json = r.json; vk = r.vk; break; } catch (e) { Toast.show(e.message, true); }
      }
    }
    const data = JSON.parse(json);
    if (data.format === 'ledgerkey-group') return this.openGroup(id, data, opts);
    if (data.format !== 'ledgerkey-company') throw new Error('Not a LedgerKey company file');
    if (opts.noPrompt && data.security && data.security.enabled) return null;
    return { id, books: new LK.Books(data), vk };
  },
  async openGroup(id, def, opts) {
    const members = [];
    for (const mid of def.members) {
      let e;
      try { e = await this.openLocal(mid, opts); } catch (err) { throw new Error('Member company could not be opened (' + mid + '): ' + err.message); }
      if (!e) return null;
      if (e.group) throw new Error('A group company cannot contain another group company');
      if (e.books.security()) { // members with security: the user must be allowed to see their statements
        const tmp = { id: mid, books: e.books, vk: e.vk };
        if (!(await this.loginLocal(tmp, opts))) return null;
        if (!e.books.can('view', 'report', ['Balance Sheet'])) throw new Error('Your role in ' + e.books.company.name + ' cannot view its statements');
      }
      members.push(e.books.d);
    }
    const r = LK.consolidate(def.name, members);
    if (r.warnings.length) setTimeout(() => Toast.show(r.warnings[0] + (r.warnings.length > 1 ? ' (+' + (r.warnings.length - 1) + ' more)' : '')), 400);
    return { id, books: new LK.Books(r.data), group: def, warnings: r.warnings };
  },
  async openRemote(id, opts) {
    const client = App.remote; const creds = {};
    for (;;) {
      try {
        const c = await client.open(id, creds);
        const entry = { id, books: c.books, remote: c };
        if (c.mustChange && !(await this.changePasswordFlow(entry, creds.userPassword))) { await client.closeCompany(id); return null; }
        return entry;
      } catch (e) {
        if (opts.noPrompt) return null;
        if (e.code === 'password') { const pw = await this.askVaultPassword(id); if (pw === null) return null; creds.password = pw; continue; }
        if (e.code === 'login' || (creds.user && /Invalid user name|locked/.test(e.message))) {
          if (creds.user) Toast.show(e.message, true);
          const r = await this.askLogin(id); if (!r) return null;
          creds.user = r.user; creds.userPassword = r.pw; continue;
        }
        throw e;
      }
    }
  },
  async askLogin(name, note) {
    const r = await Dialog.prompt('Login', [{ key: 'user', label: 'User name', required: true, value: App.settings.lastUser || '' }, { key: 'pw', label: 'Password', type: 'password' }],
      { note: note || (name + ' has security control. Enter your user name and password.') });
    if (r) { App.settings.lastUser = r.user; App.saveSettings(); }
    return r;
  },
  async loginLocal(entry, opts) {
    if (opts && opts.noPrompt) return false;
    const b = entry.books;
    for (;;) {
      const r = await this.askLogin(b.company.name, opts && opts.note); if (!r) return false;
      try {
        const res = await b.login(r.user, r.pw, App.machine);
        await App.persist(entry);
        if (res.mustChange) {
          await Dialog.alert(res.expired ? 'Your password has expired. Set a new password to continue.' : 'Set a new password before you continue.', 'Change Password');
          if (!(await this.changePasswordFlow(entry, r.pw))) { b.logout(); await App.persist(entry); return false; }
        }
        return true;
      } catch (e) { await App.persist(entry); Toast.show(e.message, true); }
    }
  },
  async loginAgain(entry, note) {
    if (entry.remote) {
      for (;;) {
        const r = await this.askLogin(entry.books.company.name, note); if (!r) return false;
        try { const res = await entry.books.login(r.user, r.pw); if (res.mustChange && !(await this.changePasswordFlow(entry, r.pw))) return false; return true; } catch (e) { Toast.show(e.message, true); }
      }
    }
    return this.loginLocal(entry, { note });
  },
  async changePasswordFlow(entry, current) {
    const b = entry.books;
    const pol = (b.security() || {}).policy || LK.DEFAULT_POLICY;
    const note = 'Password needs at least ' + pol.minLength + ' characters' + (pol.letters ? ', a letter' : '') + (pol.digits ? ', a digit' : '') + (pol.symbols ? ', a symbol' : '') + '.';
    for (;;) {
      const fields = [];
      if (current === undefined) fields.push({ key: 'old', label: 'Current password', type: 'password' });
      fields.push({ key: 'pw', label: 'New password', type: 'password', required: true }, { key: 'pw2', label: 'Repeat new password', type: 'password', required: true });
      const r = await Dialog.prompt('Change Password', fields, { note }); if (!r) return false;
      if (r.pw !== r.pw2) { Toast.show('The new passwords do not match', true); continue; }
      try { await b.changePassword(current === undefined ? r.old : current, r.pw); await App.persist(entry); Toast.show('Password changed'); return true; }
      catch (e) { Toast.show(e.message, true); }
    }
  },
  /** Called every 20 s: logs out after the policy's idle minutes. */
  async idleCheck() {
    const e = App.co; if (!e || this.idleBusy) return;
    const sec = e.books.security(); if (!sec || !(e.books.session && e.books.session.userId)) return;
    const mins = window.__idleMinutes !== undefined ? window.__idleMinutes : sec.policy.idleMinutes;
    if (!mins || Date.now() - App.lastActivity < mins * 60000) return;
    this.idleBusy = true;
    try {
      e.books.logout('idle'); await App.persist(e);
      while (Overlay.top()) Overlay.pop();
      App.reset(new StartScreen());
      const ok = await this.loginAgain(e, 'Logged out after ' + mins + ' minute' + (mins === 1 ? '' : 's') + ' without activity. Log in again to continue.');
      App.lastActivity = Date.now();
      if (ok) { App.setCompany(e); App.reset(new GatewayScreen()); } else { App.setCompany(e); App.shutCompany(); }
    } finally { this.idleBusy = false; }
  },
  async changeUser() {
    const e = App.co; if (!e) return;
    if (!e.books.security()) { Toast.show('Security control is off for this company', true); return; }
    e.books.logout(); await App.persist(e);
    if (await this.loginAgain(e)) { App.reset(new GatewayScreen()); Toast.show('Logged in as ' + e.books.session.user); } else App.shutCompany();
  },

  /* ---------------------------------------------------------------- Security Control menu */
  menu() {
    if (!Actions.needCompany()) return;
    if (App.co.group) { Toast.show('Security is set in each member company', true); return; }
    App.push(new MenuScreen('Security Control', {
      menuTitle: 'Security Control',
      info: () => {
        const b = App.books; const sec = b.security(); const lock = b.periodLock();
        return h('div', { class: 'info-card' }, h('div', { class: 'ic-title', text: b.company.name }),
          h('div', null, 'Security control: ' + (sec ? 'On' : 'Off')),
          sec ? h('div', null, 'Logged in as: ' + (b.session && b.session.user ? b.session.user + ' (' + (b.currentRole() || {}).name + ')' : '—')) : null,
          sec ? h('div', null, 'Users: ' + sec.users.length + ' · Roles: ' + sec.roles.length) : null,
          h('div', null, 'Period lock: ' + (lock ? 'up to ' + LK.fmtDateLong(lock.upto) + ' (by ' + lock.by + ')' : 'None')),
          h('div', null, 'Encryption: ' + (App.co.vk ? 'On (AES-256)' : App.co.remote ? 'Set on the server computer' : 'Off')),
          h('div', null, 'Edit Log: ' + (b.d.features.editLog ? 'On since ' + localDateTime(b.d.editLogSince || b.company.createdAt) : 'Off (F11 to switch on)')));
      },
      sections: () => {
        const b = App.books; const sec = b.security(); const admin = b.isAdmin(); const noAdmin = 'Only an administrator can do this';
        const S = (label, mn, run, off, hint) => ({ label, mn, run, off: !!off, offMsg: off === true ? noAdmin : off || '', hint });
        if (!sec) return [
          { header: 'Users and Passwords', items: [S('Enable Security Control', 'E', () => this.enable())] },
          { header: 'Data', items: [S(App.co.vk ? 'Change Encryption Password' : 'Encrypt Company Data', 'N', () => this.encrypt(), App.co.remote ? 'Encryption is set on the server computer' : ''),
            S('Remove Encryption', 'R', () => this.decrypt(), !App.co.vk ? 'The company is not encrypted' : ''), S('Verify Edit Log', 'V', () => EditLogUI.verify())] }];
        return [
          { header: 'Users and Passwords', items: [S('Users and Passwords', 'U', () => App.push(this.usersScreen()), !admin), S('Types of Security (Roles)', 'T', () => App.push(this.rolesScreen()), !admin),
            S('Password Policy', 'P', () => App.push(this.policyForm()), !admin), S('Change Password', 'C', () => this.changePasswordFlow(App.co)), S('Change User', 'G', () => this.changeUser()),
            S('Login History', 'L', () => App.push(this.loginHistory()), !admin && !b.can('view', 'report', 'Edit Log') ? 'Your role cannot view the login history' : '')] },
          { header: 'Period Lock', items: [S('Period Lock', 'K', () => this.periodLock(), !admin), S('Override Period Lock', 'O', () => this.override(), !b.periodLock() ? 'No period is locked' : '')] },
          { header: 'Data', items: [S(App.co.vk ? 'Change Encryption Password' : 'Encrypt Company Data', 'N', () => this.encrypt(), App.co.remote ? 'Encryption is set on the server computer' : !admin),
            S('Remove Encryption', 'R', () => this.decrypt(), !App.co.vk ? 'The company is not encrypted' : !admin), S('Verify Edit Log', 'V', () => EditLogUI.verify()),
            S('Disable Security Control', 'D', () => this.disable(), !admin)] }];
      }
    }));
  },
  async enable() {
    const b = App.books;
    const r = await Dialog.prompt('Enable Security Control', [{ key: 'name', label: 'Administrator name', required: true, value: 'admin' },
      { key: 'pw', label: 'Password', type: 'password', required: true }, { key: 'pw2', label: 'Repeat password', type: 'password', required: true }],
    { note: 'The administrator can create users, set roles, lock periods and override the period lock. Password: at least 8 characters with a letter and a digit.' });
    if (!r) return;
    if (r.pw !== r.pw2) { Toast.show('The passwords do not match', true); return; }
    try { await b.enableSecurity({ name: r.name, password: r.pw }); await App.persist(); Toast.show('Security control is on. Logged in as ' + r.name); App.top().show(); App.chrome(); }
    catch (e) { Toast.show(e.message, true); }
  },
  async disable() {
    if (!(await Dialog.confirm('Switch off security control? All users and roles are removed and anyone can open the company.', 'Disable Security'))) return;
    try { await App.books.disableSecurity(); await App.persist(); Toast.show('Security control switched off'); App.top().show(); App.chrome(); } catch (e) { Toast.show(e.message, true); }
  },
  usersScreen() {
    return new ReportScreen('Users and Passwords', {
      periodMode: 'none', detailable: false, sub: () => App.books.company.name,
      buttons: () => [{ key: 'Alt+C', label: 'Create User', run: () => App.push(this.userForm(null)) }],
      build: () => {
        const b = App.books; const sec = b.security(); const now = new Date().toISOString();
        const rows = (sec ? sec.users : []).map(u => ({ key: u.id, drill: () => App.push(this.userForm(u.id)),
          cells: [u.name, (b.secRole(u.roleId) || {}).name || '?', u.disabled ? 'Disabled' : u.lockedUntil && u.lockedUntil > now ? 'Locked until ' + new Date(u.lockedUntil).toLocaleTimeString() : u.mustChange ? 'Must change password' : 'Active',
            u.lastLogin ? localDateTime(u.lastLogin) : '—'] }));
        return { type: 'table', columns: [{ label: 'User' }, { label: 'Role', w: '200px' }, { label: 'Status', w: '220px' }, { label: 'Last Login', w: '180px' }], rows, empty: 'No users.' };
      }
    });
  },
  userForm(id) {
    const b = App.books; const u = id ? b.secUser(id) : null;
    const roles = () => b.security().roles.map(r => ({ label: r.name, sub: r.admin ? 'Full access' : r.defaultAllow ? 'Allowed unless denied' : 'Denied unless allowed' }));
    return new FormScreen(u ? 'User Alteration' : 'User Creation', {
      heading: u ? 'User Alteration' : 'User Creation', kind: 'user', labelWidth: '220px',
      values: u ? { name: u.name, role: (b.secRole(u.roleId) || {}).name, mustChange: yn(u.mustChange), disabled: yn(u.disabled) } : { role: 'Data Entry', mustChange: 'Yes', disabled: 'No' },
      fields: [
        { key: 'name', label: 'User name', type: 'text', required: true },
        { key: 'role', label: 'Role', type: 'select', required: true, list: () => ({ title: 'Types of Security', items: roles() }) },
        { key: 'password', label: u ? 'New password (blank: keep)' : 'Password', type: 'password', required: !u },
        { key: 'password2', label: 'Repeat password', type: 'password' },
        { key: 'mustChange', label: 'Must change password at next login', type: 'yesno' },
        { key: 'disabled', label: 'Disabled', type: 'yesno' }
      ],
      onAccept: async v => {
        if ((v.password || '') !== (v.password2 || '')) throw new Error('The passwords do not match');
        const role = b.security().roles.find(r => r.name === v.role); if (!role) throw new Error('Select a role');
        await b.saveUser({ id: u ? u.id : null, name: v.name, roleId: role.id, password: v.password || '', mustChange: v.mustChange, disabled: v.disabled });
        await App.persist(); Toast.show((u ? 'User altered: ' : 'User created: ') + v.name);
      },
      onDelete: u ? async () => { await b.deleteUser(u.id); await App.persist(); Toast.show('User deleted'); } : null
    });
  },
  rolesScreen() {
    return new ReportScreen('Types of Security', {
      periodMode: 'none', detailable: false, sub: () => 'Roles: what each type of user may do',
      buttons: () => [{ key: 'Alt+C', label: 'Create Role', run: () => App.push(this.roleForm(null)) }],
      build: () => {
        const b = App.books; const sec = b.security();
        const rows = (sec ? sec.roles : []).map(r => ({ key: r.id, drill: () => r.admin ? Toast.show('The Owner role always has full access') : App.push(this.roleForm(r.id)),
          cells: [r.name, r.admin ? 'Full access' : r.defaultAllow ? 'Allowed unless denied' : 'Denied unless allowed', r.backDays === null || r.backDays === undefined ? 'No limit' : r.backDays + ' day(s)',
            String((r.rules || []).length), String(sec.users.filter(u => u.roleId === r.id).length)] }));
        return { type: 'table', columns: [{ label: 'Role' }, { label: 'Default', w: '190px' }, { label: 'Back-dated Entries', w: '150px' }, { label: 'Rules', w: '70px', cls: 'amt' }, { label: 'Users', w: '70px', cls: 'amt' }], rows };
      }
    });
  },
  roleForm(id) {
    const b = App.books; const r = id ? b.secRole(id) : null;
    const OBJ = { voucher: 'Vouchers', master: 'Masters', report: 'Reports', action: 'Actions', '*': 'All' };
    const OBJ_R = Object.fromEntries(Object.entries(OBJ).map(([k, v]) => [v, k]));
    const ACT = { '*': 'All', create: 'Create', alter: 'Alter', delete: 'Delete', view: 'Display', print: 'Print', export: 'Export' };
    const ACT_R = Object.fromEntries(Object.entries(ACT).map(([k, v]) => [v, k]));
    const targetsFor = obj => {
      const k = OBJ_R[obj] || 'voucher';
      const list = k === 'voucher' ? b.d.voucherTypes.map(t => t.name) : k === 'master' ? LK.MASTER_KINDS : k === 'report' ? LK.REPORT_NAMES : k === 'action' ? LK.SPECIAL_ACTIONS : [];
      return ['All'].concat(list);
    };
    const scr = new GridScreen(r ? 'Role Alteration' : 'Role Creation', {
      heading: r ? 'Role: ' + r.name : 'Role Creation', sub: 'Each rule allows or denies an action. The most specific rule wins; at equal detail Deny wins.',
      header: [
        { key: 'name', label: 'Name of role', type: 'text', required: true },
        { key: 'def', label: 'Anything not listed is', type: 'select', required: true, list: () => ({ title: 'Default', items: [{ label: 'Allowed' }, { label: 'Denied' }] }) },
        { key: 'back', label: 'Back-dated entries allowed for (days, blank = no limit)', type: 'text' }
      ],
      values: r ? { name: r.name, def: r.defaultAllow ? 'Allowed' : 'Denied', back: r.backDays === null || r.backDays === undefined ? '' : String(r.backDays) } : { def: 'Denied', back: '' },
      rows: (r ? r.rules : []).map(x => ({ effect: x.effect === 'deny' ? 'Deny' : 'Allow', action: ACT[x.action] || x.action, object: OBJ[x.object] || x.object, target: x.target === '*' ? 'All' : x.target })),
      columns: [
        { key: 'effect', label: 'Allow / Deny', type: 'select', w: '130px', list: () => ({ title: 'Allow or Deny', items: [{ label: 'Allow' }, { label: 'Deny' }] }) },
        { key: 'action', label: 'Action', type: 'select', w: '130px', list: () => ({ title: 'Actions', items: Object.values(ACT).map(label => ({ label })) }) },
        { key: 'object', label: 'Of', type: 'select', w: '130px', list: () => ({ title: 'Objects', items: Object.values(OBJ).map(label => ({ label })) }) },
        { key: 'target', label: 'Which', type: 'select', list: s => { const m = /^r(\d+)/.exec(s.cur || ''); const row = m ? s.rows[+m[1]] : null; return { title: 'Which', items: targetsFor(row && row.object).map(label => ({ label })) }; } }
      ],
      onAccept: async (v, rows) => {
        const back = String(v.back || '').trim();
        if (back && !/^\d+$/.test(back)) throw new Error('Back-dated days must be a whole number');
        const rules = rows.filter(x => x.effect).map(x => ({ effect: x.effect === 'Deny' ? 'deny' : 'allow', action: ACT_R[x.action] || '*', object: OBJ_R[x.object] || '*', target: !x.target || x.target === 'All' ? '*' : x.target }));
        await b.saveRole({ id: r ? r.id : null, name: v.name, defaultAllow: v.def === 'Allowed', backDays: back === '' ? null : Number(back), rules });
        await App.persist(); Toast.show('Role saved: ' + v.name);
      }
    });
    return scr;
  },
  policyForm() {
    const b = App.books; const p = Object.assign({}, LK.DEFAULT_POLICY, b.security().policy);
    return new FormScreen('Password Policy', {
      heading: 'Password Policy', subtitle: b.company.name, labelWidth: '330px',
      values: { minLength: p.minLength, letters: yn(p.letters), digits: yn(p.digits), symbols: yn(p.symbols), expiryDays: p.expiryDays, idleMinutes: p.idleMinutes, maxAttempts: p.maxAttempts, lockMinutes: p.lockMinutes },
      fields: [
        { key: 'minLength', label: 'Minimum length', type: 'number', required: true, showZero: true },
        { key: 'letters', label: 'Must contain a letter', type: 'yesno' }, { key: 'digits', label: 'Must contain a digit', type: 'yesno' },
        { key: 'symbols', label: 'Must contain a symbol', type: 'yesno' },
        { key: 'expiryDays', label: 'Password expires after (days, 0 = never)', type: 'number', showZero: true, sect: 'Expiry and lock-out' },
        { key: 'maxAttempts', label: 'Lock user after failed attempts (0 = never)', type: 'number', showZero: true },
        { key: 'lockMinutes', label: 'Lock for (minutes)', type: 'number', showZero: true },
        { key: 'idleMinutes', label: 'Log out after idle minutes (0 = never)', type: 'number', showZero: true, sect: 'Idle logout' }
      ],
      onAccept: async v => { await b.setPolicy(v); await App.persist(); Toast.show('Password policy saved'); }
    });
  },
  loginHistory() {
    return new ReportScreen('Login History', {
      periodMode: 'none', detailable: false, sub: () => App.books.company.name,
      build: () => {
        const list = ((App.books.d.security || {}).logins || []).slice().reverse();
        return { type: 'table', columns: [{ label: 'Date & Time', w: '180px' }, { label: 'User', w: '160px' }, { label: 'Machine', w: '160px' }, { label: 'Result', w: '100px' }, { label: 'Note' }],
          rows: list.map((x, i) => ({ key: 'h' + i, cls: x.ok ? '' : 'neg', cells: [localDateTime(x.at), x.user, x.machine || '', x.ok ? 'Success' : 'Failed', x.note || ''] })), empty: 'No logins recorded.' };
      }
    });
  },
  async periodLock() {
    const b = App.books; const cur = b.periodLock();
    const def = cur ? cur.upto : LK.addDays(b.fyStart(App.date()), -1);
    const r = await Dialog.prompt('Period Lock', [{ key: 'upto', label: 'Lock vouchers up to', type: 'date', value: def, optional: true }],
      { note: 'Vouchers dated on or before this date cannot be entered, altered, cancelled or deleted unless an administrator overrides the lock. Clear the date to remove the lock.' });
    if (!r) return;
    try { await b.setPeriodLock(r.upto || null); await App.persist(); Toast.show(r.upto ? 'Period locked up to ' + LK.fmtDateLong(r.upto) : 'Period lock removed'); App.top().show(); } catch (e) { Toast.show(e.message, true); }
  },
  async override() {
    const b = App.books; const lock = b.periodLock(); if (!lock) { Toast.show('No period is locked'); return; }
    const r = await Dialog.prompt('Override Period Lock', [{ key: 'admin', label: 'Administrator', required: true }, { key: 'pw', label: 'Password', type: 'password', required: true },
      { key: 'reason', label: 'Reason', required: true }], { note: 'Unlocks vouchers up to ' + LK.fmtDateLong(lock.upto) + ' for 15 minutes on this computer. The override and every change are recorded in the Edit Log.' });
    if (!r) return;
    try { const o = await b.overridePeriodLock(r.admin, r.pw, r.reason); await App.persist(); Toast.show('Period lock overridden by ' + o.by + ' until ' + new Date(o.until).toLocaleTimeString()); App.top().show(); }
    catch (e) { await App.persist(); Toast.show(e.message, true); }
  },
  async encrypt() {
    const e = App.co;
    if (e.remote) { Toast.show('Encryption is set on the server computer', true); return; }
    if (e.group) { Toast.show('Encrypt the member companies instead', true); return; }
    if (!e.books.can('alter', 'action', 'Encryption')) { Toast.show('Access denied: your role cannot change encryption', true); return; }
    const r = await Dialog.prompt(e.vk ? 'Change Encryption Password' : 'Encrypt Company Data', [{ key: 'pw', label: 'Encryption password', type: 'password', required: true }, { key: 'pw2', label: 'Repeat password', type: 'password', required: true }],
      { note: 'The company file is encrypted with AES-256. THERE IS NO WAY TO RECOVER THE DATA IF THIS PASSWORD IS LOST. Use at least 8 characters. Keep a copy of the password in a safe place.' });
    if (!r) return;
    if (r.pw !== r.pw2) { Toast.show('The passwords do not match', true); return; }
    if (r.pw.length < 8) { Toast.show('Use at least 8 characters', true); return; }
    if (!(await Dialog.confirm('If you forget this password the company cannot be opened by anyone, including LedgerKey support.\n\nEncrypt now?', 'No recovery'))) return;
    e.vk = await LK.vaultKey(r.pw);
    e.books.log('Altered', 'Company', '', e.books.d.encryptedSince ? 'Encryption password changed' : 'Company data encrypted');
    e.books.d.encryptedSince = e.books.d.encryptedSince || e.books.nowISO();
    await App.persist(); Toast.show('Company data encrypted'); App.top().show(); App.chrome();
  },
  async decrypt() {
    const e = App.co; if (!e.vk) return;
    if (!e.books.can('alter', 'action', 'Encryption')) { Toast.show('Access denied: your role cannot change encryption', true); return; }
    const r = await Dialog.prompt('Remove Encryption', [{ key: 'pw', label: 'Encryption password', type: 'password', required: true }], { note: 'The company file will be saved without encryption.' });
    if (!r) return;
    try { await LK.decryptCompany(await Store.load(e.id), r.pw); } catch (err) { Toast.show(err.message, true); return; }
    e.vk = null; delete e.books.d.encryptedSince; e.books.log('Altered', 'Company', '', 'Encryption removed');
    await App.persist(); Toast.show('Encryption removed'); App.top().show(); App.chrome();
  }
};

/* ---------------------------------------------------------------- Edit Log */
const EditLogUI = {
  list(q, title) {
    q = Object.assign({}, q || {});
    return new ReportScreen(title || 'Edit Log', {
      periodMode: 'none', detailable: false,
      sub: () => {
        const b = App.books; const parts = [];
        if (q.id) parts.push('One ' + (q.kindLabel || 'record'));
        if (q.deletedOnly) parts.push('Deleted vouchers');
        if (q.from || q.to) parts.push((q.from ? LK.fmtDate(q.from) : '…') + ' to ' + (q.to ? LK.fmtDate(q.to) : '…'));
        for (const k of ['kind', 'action', 'user', 'text']) if (q[k]) parts.push(k[0].toUpperCase() + k.slice(1) + ': ' + q[k]);
        return (b.d.features.editLog ? 'Edit Log on' : 'Edit Log off: only a summary of changes is kept (F11 to switch on)') + (parts.length ? '  ·  ' + parts.join(' · ') : '');
      },
      buttons: rs => q.id ? [] : [
        { key: 'Alt+F', label: 'Filter', run: async () => { await this.filter(q); rs.rebuild(); } },
        { key: 'Ctrl+D', label: q.deletedOnly ? 'All Entries' : 'Deleted Vouchers', run: () => { q.deletedOnly = !q.deletedOnly; rs.rebuild(); } },
        { key: 'Alt+V', label: 'Verify', run: () => this.verify() }],
      build: () => {
        const b = App.books;
        const all = q.id ? b.editLogFor(q.id).map((e, i) => Object.assign({ index: i }, e)).reverse() : b.editLogQuery(q);
        const list = all.slice(0, 5000);
        const rows = list.map(e => ({ key: 'e' + e.index + e.at, drill: () => App.push(this.detail(e)),
          cells: [localDateTime(e.at), e.user, e.machine || '', e.action + (e.override ? ' (override: ' + e.override + ')' : ''), e.kind,
            e.summary + (e.changes ? '  [' + e.changes.length + ' change' + (e.changes.length === 1 ? '' : 's') + ']' : '')] }));
        return { type: 'table', columns: [{ label: 'Date & Time', w: '160px' }, { label: 'User', w: '110px' }, { label: 'Machine', w: '110px' }, { label: 'Action', w: '110px' }, { label: 'Master / Voucher', w: '130px' }, { label: 'Details' }],
          rows, empty: 'No changes recorded.', footer: all.length > list.length ? 'Showing the latest 5000 of ' + all.length : '' };
      }
    });
  },
  async filter(q) {
    const r = await Dialog.prompt('Filter Edit Log', [
      { key: 'from', label: 'From', type: 'date', value: q.from || '', optional: true }, { key: 'to', label: 'To', type: 'date', value: q.to || '', optional: true },
      { key: 'kind', label: 'Master / Voucher (e.g. Voucher, Ledger)', value: q.kind || '' }, { key: 'action', label: 'Action (Created, Altered, Deleted, Cancelled)', value: q.action || '' },
      { key: 'user', label: 'User', value: q.user || '' }, { key: 'text', label: 'Containing', value: q.text || '' }], { note: 'Leave a field blank to include everything.' });
    if (!r) return;
    const cap = s => (s || '').trim() ? s.trim()[0].toUpperCase() + s.trim().slice(1).toLowerCase() : '';
    Object.assign(q, { from: r.from || '', to: r.to || '', kind: r.kind.trim() ? (LK.MASTER_KINDS.concat(['Voucher', 'User', 'Role', 'Order']).find(k => LK.norm(k) === LK.norm(r.kind)) || r.kind.trim()) : '',
      action: cap(r.action), user: r.user.trim(), text: r.text.trim() });
  },
  detail(e) {
    const b = App.books;
    return new ReportScreen('Edit Log: ' + e.action + ' ' + e.kind, {
      periodMode: 'none', detailable: false,
      sub: () => e.summary + '  ·  ' + localDateTime(e.at) + ' by ' + e.user + (e.machine ? ' on ' + e.machine : '') + (e.override ? '  ·  period lock overridden by ' + e.override : ''),
      buttons: () => e.kind === 'Voucher' && e.id ? [{ key: 'Alt+L', label: 'Voucher History', run: () => App.push(this.list({ id: e.id, kindLabel: 'voucher' }, 'Edit Log: ' + e.summary)) }] : [],
      build: () => {
        const rows = [];
        if (e.changes && e.changes.length) {
          e.changes.forEach((c, i) => { const d = b.describeChange(e.kind, c); rows.push({ key: 'c' + i, cells: [d.field, d.from, d.to] }); });
          if (e.snapshot && e.kind === 'Voucher') { rows.push({ key: 'gap', cells: ['', '', ''] }); rows.push({ key: 'h', cls: 'bold', cells: ['Voucher after the change', '', ''] }); this.snapshotRows(b, e.kind, e.snapshot).forEach((r, i) => rows.push({ key: 's' + i, cells: [r[0], '', r[1]] })); }
          return { type: 'table', columns: [{ label: 'Field', w: '260px' }, { label: 'Old Value' }, { label: 'New Value' }], rows };
        }
        if (e.snapshot) {
          this.snapshotRows(b, e.kind, e.snapshot).forEach((r, i) => rows.push({ key: 's' + i, cells: r }));
          return { type: 'table', columns: [{ label: e.action === 'Deleted' ? 'As it was before deletion' : 'As entered', w: '260px' }, { label: 'Value' }], rows };
        }
        return { type: 'table', columns: [{ label: 'Details' }], rows: [{ key: 'x', cells: [e.summary + (b.d.features.editLog ? '' : ' (field details are kept when the Edit Log is on)')] }] };
      }
    });
  },
  snapshotRows(b, kind, s) {
    const out = [];
    if (kind === 'Voucher') {
      const t = b.vtype(s.typeId);
      out.push(['Voucher Type', t ? t.name : '?'], ['Voucher No.', String(s.number || '')], ['Date', LK.fmtDateLong(s.date)]);
      if (s.ref) out.push(['Reference', s.ref]);
      if (s.cancelled) out.push(['Cancelled', 'Yes']);
      (s.entries || []).forEach(x => { const l = b.ledger(x.ledgerId); out.push(['  ' + (l ? l.name : x.ledgerId + ' (deleted)'), LK.fmtDrCr(x.amount)]); });
      (s.items || []).forEach(x => { const it = b.item && b.item(x.itemId); out.push(['  ' + (it ? it.name : 'Item ' + x.itemId), (x.qty / 1000) + ' @ ' + LK.fmtAmount(x.rate) + ' = ' + LK.fmtAmount(x.amount)]); });
      if (s.narration) out.push(['Narration', s.narration]);
      return out;
    }
    for (const c of LK.diff({}, s)) { const d = b.describeChange(kind, c); out.push([d.field, d.to]); }
    return out;
  },
  async verify() {
    const r = App.books.verifyEditLog();
    await Dialog.alert(r.issues.length ? 'The Edit Log has problems:\n\n' + r.issues.slice(0, 12).join('\n') + (r.issues.length > 12 ? '\n… and ' + (r.issues.length - 12) + ' more' : '')
      : (r.sealed ? 'The Edit Log is intact: ' + r.sealed + ' sealed entries, none changed or removed.' : 'No sealed entries yet. Switch on the Edit Log (F11) to record changes with tamper detection.'), 'Verify Edit Log');
  }
};
Reports.editLog = () => EditLogUI.list({});

/* ---------------------------------------------------------------- data: split, group companies, data path, backups */
const DataUI = {
  async split() {
    if (!Actions.needCompany()) return;
    const e = App.co;
    if (e.remote) { Toast.show('Split the company on the server computer', true); return; }
    if (e.group) { Toast.show('A group company cannot be split', true); return; }
    if (!e.books.can('alter', 'action', 'Split Company')) { Toast.show('Access denied: your role cannot split companies', true); return; }
    const b = e.books; const last = b.lastEntryDate() || App.date();
    const r = await Dialog.prompt('Split Company Data', [{ key: 'date', label: 'Split from', type: 'date', value: b.fyStart(last) > b.company.booksFrom ? b.fyStart(last) : LK.addYears(b.fyStart(last), 1) }],
      { note: 'Creates two new companies. The first keeps the vouchers before this date. The second starts on this date with closing balances, profit and closing stock carried forward. "' + b.company.name + '" itself is not changed.' });
    if (!r) return;
    let res; try { res = LK.splitCompany(b.d, r.date); } catch (err) { Toast.show(err.message, true); return; }
    if (!(await Dialog.confirm('Create:\n  ' + res.first.company.name + '  (' + res.first.vouchers.length + ' vouchers)\n  ' + res.second.company.name + '  (' + res.second.vouchers.length + ' vouchers)' +
      (res.warnings.length ? '\n\nNote:\n' + res.warnings.slice(0, 6).join('\n') : ''), 'Split Company Data'))) return;
    const save = async d => { const id = newCompanyId(d.company.name); const json = JSON.stringify(d); await Store.save(id, e.vk ? await LK.encryptCompany(json, e.vk) : json); return id; };
    const id1 = await save(res.first); const id2 = await save(res.second);
    b.log('Altered', 'Company', '', 'Split on ' + LK.fmtDate(r.date) + ' into "' + res.first.company.name + '" and "' + res.second.company.name + '"'); await App.persist();
    if (await Dialog.confirm('Both companies were created' + (e.vk ? ' (encrypted with the same password)' : '') + '.\n\nOpen "' + res.second.company.name + '" now?', 'Split Company Data')) await App.openCompany(id2);
    return { id1, id2 };
  },
  async createGroup() {
    if (App.remote) { Toast.show('Group companies are created on each computer (not over the server)', true); return; }
    const list = (await Store.list()).filter(c => !c.group && !c.broken);
    if (list.length < 2) { Toast.show('Create at least two companies first', true); return; }
    const fields = [{ key: 'name', label: 'Name of group company', type: 'text', required: true }].concat(list.map((c, i) => ({ key: 'm' + i, label: c.name + (c.encrypted ? ' (encrypted)' : ''), type: 'yesno', sect: i === 0 ? 'Member companies' : undefined })));
    const values = { name: '' }; list.forEach((c, i) => { values['m' + i] = 'No'; });
    App.push(new FormScreen('Group Company Creation', {
      heading: 'Group Company Creation', labelWidth: '300px', values, fields,
      onAccept: async v => {
        const members = list.filter((c, i) => v['m' + i]).map(c => c.id);
        if (members.length < 2) throw new Error('Select at least two member companies');
        const all = await Store.list();
        if (all.some(x => LK.norm(x.name) === LK.norm(v.name))) throw new Error('Duplicate entry: a company named "' + v.name + '" already exists');
        const id = newCompanyId(v.name);
        await Store.save(id, JSON.stringify({ format: 'ledgerkey-group', version: 1, name: v.name.trim(), members, createdAt: new Date().toISOString() }));
        return id;
      },
      after: async id => { App.pop(); try { await App.openCompany(id); Toast.show('Group company created. Reports show the members together; it is read-only.'); } catch (err) { Toast.show(err.message, true); } }
    }));
  },
  async dataPath() {
    const cur = await Store.dataDir();
    if (!Store.chooseDataDir) { await Dialog.alert('Company data is stored in:\n' + cur, 'Data Path'); return; }
    const it = await pick({ title: 'Data Path: ' + cur, items: [
      { label: 'Change data path and copy companies there', mn: 'C', value: 'copy' },
      { label: 'Change data path (use the companies already in the folder)', mn: 'U', value: 'use' },
      { label: 'Reset to the default folder', mn: 'R', value: 'reset' }, { label: 'Open the data folder', mn: 'O', value: 'open' }] });
    if (!it) return;
    if (it.value === 'open') { Store.openPath(cur); return; }
    if (App.loaded.some(x => !x.remote) && !(await Dialog.confirm('Open companies will be shut first. Continue?', 'Data Path'))) return;
    try {
      const r = it.value === 'reset' ? await Store.resetDataDir() : await Store.chooseDataDir({ copy: it.value === 'copy' });
      if (!r) return;
      App.loaded = App.loaded.filter(x => x.remote); App.setCompany(App.loaded[0] || null); App.reset(App.co ? new GatewayScreen() : new StartScreen());
      await Dialog.alert('Data path: ' + r.dataDir + (r.copied && r.copied.length ? '\n\nCopied ' + r.copied.length + ' compan' + (r.copied.length === 1 ? 'y' : 'ies') + '.' : ''), 'Data Path');
    } catch (e) { Toast.show(e.message, true); }
  },
  async scheduledBackup() {
    if (!Store.backupGet) { desktopOnly('Scheduled backup'); return; }
    const cfg = await Store.backupGet();
    const scr = new FormScreen('Scheduled Backup', {
      heading: 'Scheduled Backup', labelWidth: '300px',
      values: { enabled: yn(cfg.enabled), folder: cfg.folder, everyHours: cfg.everyHours, keep: cfg.keep, last: cfg.last ? localDateTime(cfg.last) + ' · ' + cfg.lastResult : 'Not yet' },
      fields: [
        { key: 'enabled', label: 'Back up automatically', type: 'yesno' },
        { key: 'folder', label: 'Backup folder (Alt+F to choose)', type: 'text', required: true },
        { key: 'everyHours', label: 'Every (hours)', type: 'number', showZero: true },
        { key: 'keep', label: 'Keep the latest (backups)', type: 'number', showZero: true },
        { key: 'last', label: 'Last backup', type: 'text', readonly: true }
      ],
      buttons: [{ key: 'Alt+F', label: 'Choose Folder', run: async () => { const f = await Store.backupChooseFolder(); if (f) { scr.values.folder = f; scr.inputs.folder.value = f; scr.dirty = true; } } },
        { key: 'Alt+B', label: 'Back Up Now', run: async () => { try { await Store.backupSet(scr.parsed()); const r = await Store.backupRunNow(); Toast.show('Backup done: ' + r.lastResult); } catch (e) { Toast.show(e.message, true); } } }],
      onAccept: async v => { await Store.backupSet(v); Toast.show(v.enabled ? 'Scheduled backup is on (every ' + v.everyHours + ' h, keeps ' + v.keep + ')' : 'Scheduled backup is off'); }
    });
    App.push(scr);
  }
};

/* ---------------------------------------------------------------- server mode */
const ServerUI = {
  menu() {
    App.push(new MenuScreen('Server (LAN)', {
      menuTitle: 'Server (LAN)',
      info: () => {
        const st = this.status;
        return h('div', { class: 'info-card' }, h('div', { class: 'ic-title', text: 'Multi-user over the office network' }),
          h('div', null, App.remote ? 'Connected to: ' + (App.remote.server ? App.remote.server.name : '') + ' (' + App.remote.url + ')' : 'Not connected to a server'),
          st ? h('div', null, 'This computer is the server on port ' + st.port + (st.addresses && st.addresses.length ? ' · ' + st.addresses.join(', ') : '')) : h('div', null, 'This computer is not running as a server'),
          st ? h('div', null, 'Users connected: ' + st.clients.length) : null,
          h('div', { class: 'muted' }, 'One computer runs as the server and keeps the data. Others connect to it; changes appear on every screen at once. Up to 25 users.'));
      },
      sections: () => [
        { header: 'This computer', items: [
          { label: this.status ? 'Stop Server' : 'Run as Server', mn: 'R', run: () => (this.status ? this.stop() : this.start()) },
          { label: 'Server Status', mn: 'S', off: !this.status, offMsg: 'Not running as a server', run: () => App.push(this.statusScreen()) }] },
        { header: 'Connect', items: [
          { label: 'Find Servers on the Network', mn: 'F', run: () => this.find() },
          { label: 'Connect by Address', mn: 'A', run: () => this.connectPrompt() },
          { label: 'Disconnect', mn: 'D', off: !App.remote, offMsg: 'Not connected', run: () => this.disconnect() }] }]
    }));
    this.refresh();
  },
  status: null,
  async refresh() { if (Store.serverStatus) { this.status = await Store.serverStatus(); const t = App.top(); if (t instanceof MenuScreen && t.title === 'Server (LAN)') t.show(); } },
  async start() {
    if (!Store.serverStart) { desktopOnly('Running as a server'); return; }
    const r = await Dialog.prompt('Run as Server', [{ key: 'name', label: 'Server name', value: App.machine, required: true }, { key: 'port', label: 'Port', value: '9050', required: true }],
      { note: 'Companies in ' + (await Store.dataDir()) + ' are shared with other computers on the network. Allow LedgerKey through the firewall when Windows asks.' });
    if (!r) return;
    if (App.loaded.some(x => !x.remote) && !(await Dialog.confirm('Companies open on this computer will be reopened through the server. Continue?', 'Run as Server'))) return;
    for (const e of App.loaded.filter(x => !x.remote)) await App.persist(e);
    try {
      this.status = await Store.serverStart({ name: r.name, port: Number(r.port), autoStart: true });
      App.loaded = App.loaded.filter(x => x.remote); App.setCompany(App.loaded[0] || null);
      await this.connect('ws://127.0.0.1:' + this.status.port, true);
      Toast.show('Server running on port ' + this.status.port + (this.status.addresses.length ? ' (' + this.status.addresses.join(', ') + ')' : ''));
    } catch (e) { Toast.show(e.message, true); }
  },
  async stop() {
    if (!(await Dialog.confirm('Stop the server? Other users will be disconnected.', 'Stop Server'))) return;
    this.disconnect(true);
    await Store.serverStop(); this.status = null; Toast.show('Server stopped'); this.refresh();
  },
  async find() {
    if (!Store.serverDiscover) { desktopOnly('Finding servers'); return; }
    Toast.show('Looking for servers…');
    const list = await Store.serverDiscover();
    if (!list.length) { Toast.show('No LedgerKey server found. Use Connect by Address.', true); return; }
    const it = await pick({ title: 'LedgerKey Servers', items: list.map(s => ({ label: s.name, hint: s.address + ':' + s.port + ' · v' + s.version, value: s })) });
    if (it) await this.connect('ws://' + it.value.address + ':' + it.value.port);
  },
  async connectPrompt() {
    const r = await Dialog.prompt('Connect to Server', [{ key: 'addr', label: 'Server address', value: App.settings.lastServer || '', required: true }], { note: 'Computer name or IP address, with the port if it is not 9050. Example: 192.168.1.20 or office-pc:9050' });
    if (!r) return;
    let a = r.addr.trim().replace(/^wss?:\/\//, '');
    if (!/:\d+$/.test(a)) a += ':9050';
    await this.connect('ws://' + a);
  },
  async connect(url, local) {
    if (App.remote) this.disconnect(true);
    const client = new RemoteClient({ url, machine: App.machine, onEvent: e => this.onEvent(e) });
    try { await client.connect(); } catch (e) { Toast.show(e.message, true); return false; }
    App.remote = client;
    if (!local) { App.settings.lastServer = url.replace('ws://', ''); App.saveSettings(); }
    for (const e of App.loaded.filter(x => !x.remote)) await App.persist(e);
    App.loaded = []; App.setCompany(null);
    App.reset(new StartScreen()); App.chrome();
    Toast.show('Connected to ' + (client.server ? client.server.name : url));
    if (!local) await Actions.selectCompany();
    return true;
  },
  disconnect(quiet) {
    const c = App.remote; if (!c) return;
    App.remote = null; c.onEvent = () => {}; c.close();
    App.loaded = App.loaded.filter(x => !x.remote); App.setCompany(App.loaded[0] || null);
    App.reset(App.co ? new GatewayScreen() : new StartScreen());
    if (!quiet) Toast.show('Disconnected from the server');
  },
  onEvent(e) {
    if (e.event === 'disconnected') {
      if (!App.remote) return;
      App.remote = null; App.loaded = App.loaded.filter(x => !x.remote); App.setCompany(App.loaded[0] || null);
      App.reset(App.co ? new GatewayScreen() : new StartScreen());
      Toast.show('The connection to the server was lost. Reconnect with Alt+Y > Server.', true);
      return;
    }
    if (e.event === 'rejected') { Toast.show('Not saved on the server: ' + e.error, true); App.onRemoteChange({ company: e.company, event: 'resynced' }); return; }
    if (e.event === 'op' || e.event === 'resynced') App.onRemoteChange(e);
  },
  statusScreen() {
    return new ReportScreen('Server Status', {
      periodMode: 'none', detailable: false, sub: () => this.status ? this.status.name + ' · port ' + this.status.port + ' · ' + (this.status.addresses || []).join(', ') : 'Not running',
      buttons: rs => [{ key: 'F5', label: 'Refresh', run: async () => { await this.refresh(); rs.rebuild(); } }],
      build: () => {
        const st = this.status || { clients: [], companies: [] };
        const rows = st.clients.map((c, i) => ({ key: 'c' + i, cells: [c.machine, c.ip, c.companies.map(x => x.user ? x.user + '@' + x.id : x.id).join(', ') || '—', localDateTime(c.since)] }));
        st.companies.forEach((co, i) => rows.push({ key: 'o' + i, cls: 'sub', cells: ['Company: ' + co.name, '', co.users + ' user(s) · ' + co.locks + ' voucher(s) being altered', 'Change no. ' + co.rev] }));
        return { type: 'table', columns: [{ label: 'Machine / Company' }, { label: 'Address', w: '140px' }, { label: 'Companies (user@company)' }, { label: 'Since', w: '170px' }], rows, empty: 'No users connected.' };
      }
    });
  }
};

/* ---------------------------------------------------------------- languages */
const Languages = {
  init() { I18n.setLang(App.settings.lang || 'en'); I18n.setEntryLang(App.settings.entryLang || 'en'); },
  items(cur) { return I18n.LANGS.map((l, i) => ({ label: l.name + (l.native !== l.name ? '  ' + l.native : ''), value: l.code, mn: i < 9 ? String(i + 1) : '0', hint: (l.code === cur ? 'current' : '') + (l.partial ? (l.code === cur ? ' · ' : '') + 'main screens' : '') })); },
  async chooseDisplay() {
    const it = await pick({ title: 'Display Language (Ctrl+K)', items: this.items(I18n.lang) });
    if (!it) return;
    I18n.setLang(it.value); App.settings.lang = it.value; App.saveSettings();
    const t = App.top(); if (t instanceof MenuScreen) t.show(); else if (t && t.rebuild) t.rebuild(); App.chrome();
    const L = I18n.LANGS.find(l => l.code === it.value) || {}; Toast.show(it.value === 'en' ? 'Display language: English' : it.value === 'hi' ? 'प्रदर्शन भाषा: हिन्दी (Display language: Hindi)' : 'Display language: ' + L.name + ' (' + L.native + ') for the main screens; other text stays in English');
  },
  async chooseEntry() {
    const it = await pick({ title: 'Data Entry Language (Ctrl+W)', items: this.items(I18n.entryLang) });
    if (!it) return;
    I18n.setEntryLang(it.value); App.settings.entryLang = it.value; App.saveSettings();
    Toast.show(it.value === 'en' ? 'Data entry language: English' : 'Data entry: Hindi. Type phonetically in names and narrations, e.g. "raam" → राम, "bhaarat" → भारत.');
  }
};

/* ---------------------------------------------------------------- menus and Go To */
(function extendMenus() {
  const baseK = Menus['Alt+K'];
  Menus['Alt+K'] = () => baseK().concat([
    { label: 'Create Group Company', mn: 'G', run: () => DataUI.createGroup() },
    { label: 'Security Control', mn: 'U', run: () => Security.menu(), off: !App.co },
    { label: 'Change User', mn: 'R', run: () => Security.changeUser(), off: !(App.co && App.co.books.security()) },
    { label: 'Language (Ctrl+K / Ctrl+W)', mn: 'L', run: () => Languages.chooseDisplay() }]);
  const baseY = Menus['Alt+Y'];
  Menus['Alt+Y'] = () => baseY().concat([
    { label: 'Split Company Data', mn: 'T', run: () => DataUI.split(), off: !App.co },
    { label: 'Scheduled Backup', mn: 'K', run: () => DataUI.scheduledBackup() },
    { label: 'Server (LAN)', mn: 'V', run: () => ServerUI.menu() }]);
  Menus['Alt+Z'] = () => [
    { label: 'Server (LAN): run, find, connect', mn: 'L', run: () => ServerUI.menu() },
    { label: 'Synchronisation', mn: 'S', off: true, hint: 'v1.2' }, { label: 'GST: Upload Returns', mn: 'G', off: true, hint: 'v0.8' },
    { label: 'e-Invoice / e-Way Bill', mn: 'E', off: true, hint: 'v0.8' }, { label: 'Connected Banking', mn: 'B', off: true, hint: 'v1.3' }];
  const baseGo = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const co = !!App.co;
    const A = (label, sectName, run, kw, off) => ({ label, sectName, run, keywords: kw, off: !!off, action: true });
    return baseGo().concat([
      { label: 'Deleted Vouchers', sectName: 'Reports', keywords: 'audit edit log removed', off: !co, run: () => EditLogUI.list({ deletedOnly: true }) },
      { label: 'Login History', sectName: 'Security', keywords: 'audit users', off: !(co && App.books.security()), run: () => Security.loginHistory() },
      A('Security Control', 'Security', () => Security.menu(), 'users passwords roles', !co), A('Users and Passwords', 'Security', () => App.push(Security.usersScreen()), 'security', !(co && App.books.security())),
      A('Period Lock', 'Security', () => Security.periodLock(), 'lock close books', !(co && App.books.security())), A('Change User', 'Security', () => Security.changeUser(), 'login logout', !(co && App.books.security())),
      A('Encrypt Company Data', 'Security', () => Security.encrypt(), 'vault password encryption', !co),
      A('Split Company Data', 'Data', () => DataUI.split(), 'financial year new year', !co), A('Create Group Company', 'Company', () => DataUI.createGroup(), 'consolidate consolidated'),
      A('Scheduled Backup', 'Data', () => DataUI.scheduledBackup(), 'automatic'), A('Change Data Path', 'Data', () => DataUI.dataPath(), 'folder location'),
      A('Server (LAN)', 'Data', () => ServerUI.menu(), 'multi-user network connect'), A('Display Language', 'Help', () => Languages.chooseDisplay(), 'hindi ctrl+k'),
      A('Data Entry Language', 'Help', () => Languages.chooseEntry(), 'hindi transliteration ctrl+w')]);
  };
  Actions.dataPath = () => DataUI.dataPath();
  // remote companies are listed from the server; locked/encrypted companies are marked
  Actions.selectCompany = async function () {
    let list;
    try { list = App.remote ? await App.remote.list() : await Store.list(); } catch (e) { Toast.show(e.message, true); return; }
    if (!list.length) { Toast.show(App.remote ? 'No companies on the server' : 'No companies in the data folder yet. Create one with Alt+K > Create.'); return; }
    const tag = c => [c.group ? 'Group' : '', c.encrypted ? 'Encrypted' : '', c.security ? 'Security' : '', c.fyStart ? 'FY from ' + LK.fmtDate(c.fyStart) : ''].filter(Boolean).join(' · ');
    const it = await pick({ title: App.remote ? 'Companies on ' + (App.remote.server ? App.remote.server.name : 'the server') : 'List of Companies', mode: 'filter', items: list.map(c => ({ label: c.name, value: c.id, hint: tag(c), off: c.broken })) });
    if (it) { try { await App.openCompany(it.value); } catch (e) { Toast.show('Could not open company: ' + e.message, true); } }
  };
  // permission checks for whole-screen actions
  const guard = (name, target, verb) => { const f = Actions[name]; if (!f) return; Actions[name] = function (...a) { if (App.books && !App.books.can(verb || 'alter', 'action', target)) { Toast.show('Access denied: your role cannot use ' + target, true); return; } return f.apply(this, a); }; };
  guard('backup', 'Backup'); guard('restore', 'Restore'); guard('importTally', 'Import'); guard('repair', 'Repair'); guard('features', 'Features');
  const exp = Actions.exportCurrent; Actions.exportCurrent = function (kind) { const t = App.top(); if (App.books && t && !App.books.can('export', 'report', Security.reportTargets(t.title))) { Toast.show('Access denied: your role cannot export ' + t.title, true); return; } return exp.call(this, kind); };
  const prn = Actions.printCurrent; Actions.printCurrent = function () { const t = App.top(); if (App.books && t && !App.books.can('print', t instanceof VoucherScreen ? 'voucher' : 'report', Security.reportTargets(t.title))) { Toast.show('Access denied: your role cannot print ' + t.title, true); return; } return prn.call(this); };
})();

/* ---------------------------------------------------------------- voucher screen: locks (server mode), Edit Log (Alt+L), read-only group company */
(function extendVoucher() {
  const mount = VoucherScreen.prototype.mount;
  VoucherScreen.prototype.mount = function () {
    mount.call(this);
    const e = App.co;
    if (e && e.group && !this.alterId) { setTimeout(() => { Toast.show('A group company is read-only. Enter vouchers in the member company.', true); App.pop(); }, 0); return; }
    if (e && e.remote && this.alterId) {
      const vid = this.alterId; this._lock = { client: e.remote.client, company: e.remote.id, vid };
      e.remote.client.lock(e.remote.id, vid).catch(err => {
        this._lock = null;
        if (App.top() === this) { App.pop(); Dialog.alert(err.message + '\n\nTry again when they have finished.', 'Voucher in use'); }
      });
    }
  };
  const destroy = VoucherScreen.prototype.destroy;
  VoucherScreen.prototype.destroy = function () { if (destroy) destroy.call(this); if (this._lock) { this._lock.client.unlock(this._lock.company, this._lock.vid); this._lock = null; } };
  const buttons = VoucherScreen.prototype.buttons;
  VoucherScreen.prototype.buttons = function () {
    const b = buttons.call(this);
    if (this.alterId) b.push({ key: 'Alt+L', label: 'Edit Log', run: () => App.push(EditLogUI.list({ id: this.alterId, kindLabel: 'voucher' }, 'Edit Log: ' + App.books.voucherLabel(App.books.voucher(this.alterId) || { typeId: '', date: App.date() }))) });
    return b;
  };
})();

/* ---------------------------------------------------------------- boot additions */
(function bootExtras() {
  setInterval(() => { Security.idleCheck(); }, window.__idleTick || 20000);
})();
/** Called by boot() after settings load. Returns true when the app is working through the local server. */
async function bootV07() {
  try { const i = await Store.info(); App.machine = i.machine || 'This computer'; } catch (e) { /* keep default */ }
  Languages.init();
  // when this computer runs the server, always work through it so that there is one writer
  if (Store.serverStatus) {
    const st = await Store.serverStatus();
    if (st) { ServerUI.status = st; await ServerUI.connect('ws://127.0.0.1:' + st.port, true); return true; }
  }
  return false;
}
