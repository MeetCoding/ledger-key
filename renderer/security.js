/* LedgerKey security and audit. Extends LK.Books with:
   - users, roles and allow/deny rules per voucher type, report, master and action
   - back-dated entry limits and period lock with a named administrator override
   - password hashing (PBKDF2-SHA256), password policy, lock-out and login history
   - company data encryption (AES-256-GCM, key from the password; there is no recovery)
   - Edit Log: user, time, machine and field-level changes for every create/alter/cancel/delete,
     hash-chained so tampering is detectable, and impossible to switch off once on
   - split company by financial year, and group companies (consolidated, read-only).
   No DOM access: runs in the app, in the LAN server and in Node tests. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, norm, fmtAmount, fmtDate, addDays } = LK;
  const B = LK.Books.prototype;
  const webcrypto = (root.crypto && root.crypto.subtle) ? root.crypto : (typeof require !== 'undefined' ? require('crypto').webcrypto : null);

  // ---------------------------------------------------------------- small crypto helpers
  /** SHA-256 of a UTF-8 string, synchronous (used for the Edit Log hash chain). */
  function sha256(str) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
      0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
      0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
      0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = utf8(str);
    const l = bytes.length;
    const withPad = ((l + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(withPad); m.set(bytes); m[l] = 0x80;
    const bits = l * 8; const dv = new DataView(m.buffer);
    dv.setUint32(withPad - 4, bits >>> 0); dv.setUint32(withPad - 8, Math.floor(bits / 0x100000000));
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < withPad; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25); const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
  }
  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return Uint8Array.from(Buffer.from(str, 'utf8'));
  }
  function fromUtf8(bytes) { return new TextDecoder().decode(bytes); }
  function toB64(bytes) {
    let s = ''; const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return typeof btoa !== 'undefined' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
  }
  function fromB64(b64) {
    const s = typeof atob !== 'undefined' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out;
  }
  function randomBytes(n) { const a = new Uint8Array(n); webcrypto.getRandomValues(a); return a; }
  function hex(bytes) { return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); }
  function canon(o) { // stable JSON: keys sorted, so hashes do not depend on property order
    if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
    if (o && typeof o === 'object') return '{' + Object.keys(o).sort().filter(k => o[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
    return JSON.stringify(o === undefined ? null : o);
  }
  const clone = o => (o === undefined || o === null) ? null : JSON.parse(JSON.stringify(o));

  const PW_ITER = 100000;      // user passwords
  const VAULT_ITER = 310000;   // company encryption key
  async function pbkdf2Bits(password, salt, iter) {
    const base = await webcrypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
    return new Uint8Array(await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256));
  }
  async function hashPassword(password, saltHex, iter) {
    const salt = saltHex ? Uint8Array.from(saltHex.match(/../g).map(h => parseInt(h, 16))) : randomBytes(16);
    iter = iter || PW_ITER;
    return { salt: hex(salt), iter, hash: hex(await pbkdf2Bits(password, salt, iter)) };
  }
  function sameHex(a, b) { if (!a || !b || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
  async function verifyPassword(password, rec) { if (!rec || !rec.hash) return false; const h = await hashPassword(password, rec.salt, rec.iter); return sameHex(h.hash, rec.hash); }

  // ---------------------------------------------------------------- company encryption
  const ENC_FORMAT = 'ledgerkey-encrypted';
  function isEncrypted(text) { return typeof text === 'string' && text.slice(0, 200).indexOf('"' + ENC_FORMAT + '"') >= 0; }
  /** Derive a reusable key for a company file. Keep the result in memory only. */
  async function vaultKey(password, saltB64, iter) {
    if (!password) throw new LedgerError('Enter the password');
    const salt = saltB64 ? fromB64(saltB64) : randomBytes(16); iter = iter || VAULT_ITER;
    const base = await webcrypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
    const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { key, salt: toB64(salt), iter };
  }
  /** Encrypt company JSON. The company name and financial year stay readable so the company list can show it. */
  async function encryptCompany(json, vk) {
    const iv = randomBytes(12);
    let meta = {}; try { const d = JSON.parse(json); meta = { name: d.company.name, fyStart: d.company.fyStart, group: !!d.groupOf }; } catch (e) { /* keep empty */ }
    const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, vk.key, utf8(json)));
    return JSON.stringify({ format: ENC_FORMAT, version: 1, kdf: 'PBKDF2-SHA256', iter: vk.iter, salt: vk.salt, cipher: 'AES-256-GCM', iv: toB64(iv),
      name: meta.name || '', fyStart: meta.fyStart || '', data: toB64(ct) });
  }
  /** Decrypt a company file. Returns { json, vk } so the caller can save again without asking for the password. */
  async function decryptCompany(text, password, vk) {
    const env = JSON.parse(text);
    if (env.format !== ENC_FORMAT) throw new LedgerError('Not an encrypted company file');
    vk = vk || await vaultKey(password, env.salt, env.iter);
    try {
      const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, vk.key, fromB64(env.data));
      return { json: fromUtf8(new Uint8Array(pt)), vk };
    } catch (e) { throw new LedgerError('Incorrect password'); }
  }
  function encryptedInfo(text) { try { const e = JSON.parse(text); return e.format === ENC_FORMAT ? { name: e.name, fyStart: e.fyStart, encrypted: true } : null; } catch (e) { return null; } }

  // ---------------------------------------------------------------- roles and rules
  const ACTIONS = ['create', 'alter', 'delete', 'view', 'print', 'export'];
  const OBJECTS = ['voucher', 'master', 'report', 'action'];
  const MASTER_KINDS = ['Company', 'Group', 'Ledger', 'Voucher Type', 'Unit', 'Stock Group', 'Stock Category', 'Godown', 'Stock Item', 'Price List', 'GST Classification'];
  const REPORTS = ['Balance Sheet', 'Profit & Loss', 'Trial Balance', 'Day Book', 'Ledger', 'Group Summary', 'Cash/Bank Book', 'Registers', 'Ratio Analysis',
    'Outstanding', 'Stock Summary', 'Inventory Reports', 'Orders Outstanding', 'GST Reports', 'TDS Reports', 'Banking', 'Edit Log', 'Exception Reports', 'Chart of Accounts'];
  const SPECIAL = ['Security', 'Period Lock', 'Features', 'Backup', 'Restore', 'Import', 'Split Company', 'Repair', 'Encryption', 'GST Online'];
  const R = (effect, action, object, target) => ({ effect, action, object, target: target || '*' });
  function defaultRoles() {
    return [
      { id: 'role-owner', name: 'Owner', predefined: true, admin: true, defaultAllow: true, backDays: null, rules: [] },
      { id: 'role-accountant', name: 'Accountant', predefined: true, admin: false, defaultAllow: true, backDays: null,
        rules: [R('deny', '*', 'action', 'Security'), R('deny', '*', 'action', 'Period Lock'), R('deny', '*', 'action', 'Restore'),
          R('deny', '*', 'action', 'Split Company'), R('deny', '*', 'action', 'Encryption'), R('deny', 'alter', 'master', 'Company')] },
      { id: 'role-dataentry', name: 'Data Entry', predefined: true, admin: false, defaultAllow: false, backDays: 3,
        rules: [R('allow', 'create', 'voucher'), R('allow', 'view', 'voucher'), R('allow', 'print', 'voucher'), R('allow', 'create', 'master', 'Ledger'),
          R('allow', 'create', 'master', 'Stock Item'), R('allow', 'view', 'report', 'Day Book'), R('allow', 'view', 'report', 'Stock Summary')] },
      { id: 'role-auditor', name: 'Auditor', predefined: true, admin: false, defaultAllow: false, backDays: null,
        rules: [R('allow', 'view', '*'), R('allow', 'print', '*'), R('allow', 'export', '*'), R('allow', 'view', 'report', 'Edit Log')] }
    ];
  }
  const DEFAULT_POLICY = { minLength: 8, letters: true, digits: true, symbols: false, expiryDays: 0, idleMinutes: 15, maxAttempts: 5, lockMinutes: 15 };
  function checkPassword(pw, policy) {
    const p = Object.assign({}, DEFAULT_POLICY, policy || {}); const bad = [];
    pw = String(pw || '');
    if (pw.length < p.minLength) bad.push('at least ' + p.minLength + ' characters');
    if (p.letters && !/[A-Za-z]/.test(pw)) bad.push('a letter');
    if (p.digits && !/\d/.test(pw)) bad.push('a digit');
    if (p.symbols && !/[^A-Za-z0-9]/.test(pw)) bad.push('a symbol');
    return bad;
  }
  function ruleMatches(r, action, object, targets) {
    return (r.action === '*' || r.action === action) && (r.object === '*' || r.object === object) && (r.target === '*' || targets.some(t => norm(t) === norm(r.target)));
  }
  /** Most specific matching rule wins (target, then action, then object); at equal specificity deny wins. */
  function evalRole(role, action, object, targets) {
    if (!role) return false;
    if (role.admin) return true;
    let best = null, bestScore = -1;
    for (const r of role.rules || []) {
      if (!ruleMatches(r, action, object, targets)) continue;
      const score = (r.target !== '*' ? 4 : 0) + (r.action !== '*' ? 2 : 0) + (r.object !== '*' ? 1 : 0);
      if (score > bestScore || (score === bestScore && r.effect === 'deny')) { best = r; bestScore = score; }
    }
    return best ? best.effect === 'allow' : !!role.defaultAllow;
  }
  function cleanRule(r) {
    const effect = r.effect === 'deny' ? 'deny' : 'allow';
    const action = r.action === '*' || ACTIONS.includes(r.action) ? r.action : null;
    const object = r.object === '*' || OBJECTS.includes(r.object) ? r.object : null;
    if (!action || !object) throw new LedgerError('Invalid rule: choose an action and an object');
    return { effect, action, object, target: String(r.target || '*').trim() || '*' };
  }

  // ---------------------------------------------------------------- security on the company
  B.security = function () { return this.d.security && this.d.security.enabled ? this.d.security : null; };
  B.secUser = function (id) { const s = this.d.security; return s ? s.users.find(u => u.id === id) : null; };
  B.secUserByName = function (name) { const s = this.d.security; return s ? s.users.find(u => norm(u.name) === norm(name)) : null; };
  B.secRole = function (id) { const s = this.d.security; return s ? s.roles.find(r => r.id === id) : null; };
  B.currentRole = function () {
    const s = this.security(); if (!s) return null;
    const u = this.session && this.secUser(this.session.userId); return u ? this.secRole(u.roleId) : null;
  };
  B.isAdmin = function () { if (!this.security()) return true; const r = this.currentRole(); return !!(r && r.admin); };
  /** Can the logged-in user do `action` on `object` (voucher type name, master kind, report or special action)? */
  B.can = function (action, object, target) {
    if (!this.security() || this._trusted) return true;
    if (!this.session || !this.session.userId) return false;
    const targets = [].concat(target || []).filter(Boolean);
    return evalRole(this.currentRole(), action, object, targets.length ? targets : ['*']);
  };
  B.demand = function (action, object, target) {
    if (this.can(action, object, target)) return;
    if (this.security() && !(this.session && this.session.userId)) throw new LedgerError('Log in to this company first');
    const what = [].concat(target || [])[0] || object;
    throw new LedgerError('Access denied: your role cannot ' + action + ' ' + (object === 'voucher' ? what + ' vouchers' : what));
  };
  B.demandAdmin = function (what) {
    if (this._trusted) return;
    if (!this.isAdmin()) throw new LedgerError('Only an administrator can ' + (what || 'do this'));
  };

  /** Switch security on: creates the Owner role set and the first administrator. */
  B.enableSecurity = async function (f) {
    if (this.security()) throw new LedgerError('Security is already on');
    const name = String(f.name || '').trim(); if (!name) throw new LedgerError('Enter the administrator name');
    const policy = Object.assign({}, DEFAULT_POLICY, f.policy || {});
    const bad = checkPassword(f.password, policy); if (bad.length) throw new LedgerError('Password needs ' + bad.join(', '));
    const pw = await hashPassword(f.password);
    const prev = this.d.security || {};
    const sec = { enabled: true, roles: prev.roles && prev.roles.length ? prev.roles : defaultRoles(), users: [], policy, periodLock: prev.periodLock || null, logins: prev.logins || [] };
    const now = this.nowISO();
    sec.users.push({ id: 'u' + (++this.d.seq), name, roleId: 'role-owner', salt: pw.salt, iter: pw.iter, hash: pw.hash, changedAt: now, createdAt: now, mustChange: false, disabled: false, failed: 0, lockedUntil: null });
    this.d.security = sec;
    this.session = Object.assign({}, this.session || {}, { user: name, userId: sec.users[0].id, at: now });
    this.log('Altered', 'Company', '', 'Security control switched on (administrator ' + name + ')');
    return sec.users[0];
  };
  B.disableSecurity = function () {
    this.demandAdmin('switch off security');
    if (this.d.security) { this.d.security.enabled = false; this.d.security.users = []; this.d.security.periodLock = null; }
    this.log('Altered', 'Company', '', 'Security control switched off');
    this.session = Object.assign({}, this.session, { userId: null });
  };
  B.recordLogin = function (name, ok, machine, note) {
    const sec = this.d.security; if (!sec) return;
    sec.logins = sec.logins || [];
    sec.logins.push({ at: this.nowISO(), user: name, machine: machine || '', ok: !!ok, note: note || '' });
    if (sec.logins.length > 1000) sec.logins.splice(0, sec.logins.length - 1000);
  };
  /** Check a user's password and start a session. Returns { user, mustChange, expired }. */
  B.login = async function (name, password, machine) {
    const sec = this.security(); if (!sec) { this.session = { user: name || 'Owner', machine: machine || '' }; return { user: null }; }
    const u = this.secUserByName(name);
    const now = this.nowISO();
    if (!u || u.disabled) { this.recordLogin(name, false, machine, 'unknown or disabled user'); throw new LedgerError('Invalid user name or password'); }
    if (u.lockedUntil && u.lockedUntil > now) { this.recordLogin(name, false, machine, 'locked out'); throw new LedgerError('This user is locked after repeated failed attempts. Try again after ' + new Date(u.lockedUntil).toLocaleTimeString()); }
    if (!(await verifyPassword(password, u))) {
      u.failed = (u.failed || 0) + 1;
      const max = sec.policy.maxAttempts || 0;
      if (max && u.failed >= max) { u.lockedUntil = new Date(Date.parse(now) + (sec.policy.lockMinutes || 15) * 60000).toISOString(); u.failed = 0; }
      this.recordLogin(name, false, machine, 'wrong password');
      throw new LedgerError('Invalid user name or password');
    }
    u.failed = 0; u.lockedUntil = null; u.lastLogin = now;
    const expiry = sec.policy.expiryDays || 0;
    const expired = !!(expiry && u.changedAt && (Date.parse(now) - Date.parse(u.changedAt)) / 86400000 > expiry);
    this.session = { user: u.name, userId: u.id, machine: machine || '', at: now };
    this.recordLogin(u.name, true, machine);
    return { user: u, mustChange: !!u.mustChange || expired, expired };
  };
  B.logout = function (reason) {
    if (this.session && this.session.userId) this.recordLogin(this.session.user, true, this.session.machine, 'logged out' + (reason ? ' (' + reason + ')' : ''));
    this.session = this.session ? { machine: this.session.machine } : null;
  };
  B.changePassword = async function (oldPw, newPw) {
    const sec = this.security(); if (!sec) throw new LedgerError('Security is off');
    const u = this.session && this.secUser(this.session.userId); if (!u) throw new LedgerError('Log in first');
    if (!(await verifyPassword(oldPw, u))) throw new LedgerError('The current password is not correct');
    const bad = checkPassword(newPw, sec.policy); if (bad.length) throw new LedgerError('Password needs ' + bad.join(', '));
    if (await verifyPassword(newPw, u)) throw new LedgerError('Choose a password different from the current one');
    Object.assign(u, await hashPassword(newPw), { changedAt: this.nowISO(), mustChange: false });
    this.log('Altered', 'User', u.id, 'Password changed for ' + u.name);
  };
  B.saveUser = async function (f) {
    this.demandAdmin('manage users');
    const sec = this.security(); if (!sec) throw new LedgerError('Switch on security first');
    const name = String(f.name || '').trim(); if (!name) throw new LedgerError('Enter the user name');
    const other = this.secUserByName(name); if (other && other.id !== f.id) throw new LedgerError('A user named "' + name + '" already exists');
    if (!this.secRole(f.roleId)) throw new LedgerError('Select a role');
    let u = f.id ? this.secUser(f.id) : null;
    const isNew = !u;
    if (isNew && !f.password) throw new LedgerError('Enter a password for the new user');
    if (f.password) { const bad = checkPassword(f.password, sec.policy); if (bad.length) throw new LedgerError('Password needs ' + bad.join(', ')); }
    if (u && u.roleId === 'role-owner' && f.roleId !== 'role-owner' && sec.users.filter(x => x.roleId === 'role-owner' && !x.disabled).length === 1) throw new LedgerError('Keep at least one administrator');
    if (u && f.disabled && u.id === (this.session && this.session.userId)) throw new LedgerError('You cannot disable the user you are logged in as');
    const now = this.nowISO();
    if (isNew) { u = { id: 'u' + (++this.d.seq), createdAt: now, failed: 0, lockedUntil: null }; sec.users.push(u); }
    Object.assign(u, { name, roleId: f.roleId, disabled: !!f.disabled, mustChange: f.mustChange !== undefined ? !!f.mustChange : (isNew ? true : !!u.mustChange) });
    if (f.password) Object.assign(u, await hashPassword(f.password), { changedAt: now, failed: 0, lockedUntil: null });
    this.log(isNew ? 'Created' : 'Altered', 'User', u.id, u.name + ' (' + this.secRole(u.roleId).name + ')');
    return u;
  };
  B.deleteUser = function (id) {
    this.demandAdmin('manage users');
    const sec = this.security(); const u = this.secUser(id); if (!u) throw new LedgerError('User not found');
    if (u.id === (this.session && this.session.userId)) throw new LedgerError('You cannot delete the user you are logged in as');
    if (u.roleId === 'role-owner' && sec.users.filter(x => x.roleId === 'role-owner').length === 1) throw new LedgerError('Keep at least one administrator');
    sec.users = sec.users.filter(x => x.id !== id);
    this.log('Deleted', 'User', id, u.name);
  };
  B.saveRole = function (f) {
    this.demandAdmin('manage roles');
    const sec = this.security(); if (!sec) throw new LedgerError('Switch on security first');
    const name = String(f.name || '').trim(); if (!name) throw new LedgerError('Enter the role name');
    if (sec.roles.some(r => norm(r.name) === norm(name) && r.id !== f.id)) throw new LedgerError('A role named "' + name + '" already exists');
    let r = f.id ? this.secRole(f.id) : null;
    if (r && r.id === 'role-owner') throw new LedgerError('The Owner role always has full access');
    const isNew = !r;
    if (isNew) { r = { id: 'role' + (++this.d.seq), predefined: false, admin: false }; sec.roles.push(r); }
    const back = f.backDays === '' || f.backDays === null || f.backDays === undefined ? null : Math.max(0, Math.round(Number(f.backDays)));
    Object.assign(r, { name, defaultAllow: !!f.defaultAllow, backDays: isNaN(back) ? null : back, rules: (f.rules || []).map(cleanRule) });
    this.log(isNew ? 'Created' : 'Altered', 'Role', r.id, r.name);
    return r;
  };
  B.deleteRole = function (id) {
    this.demandAdmin('manage roles');
    const sec = this.security(); const r = this.secRole(id); if (!r) throw new LedgerError('Role not found');
    if (r.predefined) throw new LedgerError('Predefined roles cannot be deleted');
    if (sec.users.some(u => u.roleId === id)) throw new LedgerError('The role is assigned to users');
    sec.roles = sec.roles.filter(x => x.id !== id); this.log('Deleted', 'Role', id, r.name);
  };
  B.setPolicy = function (p) {
    this.demandAdmin('change the password policy');
    const sec = this.security(); if (!sec) throw new LedgerError('Switch on security first');
    const n = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
    sec.policy = { minLength: n(p.minLength, 4, 64), letters: !!p.letters, digits: !!p.digits, symbols: !!p.symbols, expiryDays: n(p.expiryDays, 0, 3650),
      idleMinutes: n(p.idleMinutes, 0, 480), maxAttempts: n(p.maxAttempts, 0, 20), lockMinutes: n(p.lockMinutes, 1, 1440) };
    this.log('Altered', 'Company', '', 'Password policy');
    return sec.policy;
  };

  // ---------------------------------------------------------------- period lock and back-dated limits
  B.periodLock = function () { const s = this.security(); return s && s.periodLock ? s.periodLock : null; };
  B.setPeriodLock = function (upto) {
    this.demandAdmin('lock periods');
    const sec = this.security(); if (!sec) throw new LedgerError('Period lock needs security control, so that overrides are tied to a named administrator');
    if (upto && !/^\d{4}-\d{2}-\d{2}$/.test(upto)) throw new LedgerError('Invalid date');
    sec.periodLock = upto ? { upto, by: this.session.user, at: this.nowISO() } : null;
    this.log('Altered', 'Company', '', upto ? 'Period locked up to ' + fmtDate(upto) : 'Period lock removed');
    return sec.periodLock;
  };
  /** A named administrator unlocks the locked period for this session (for `minutes`, default 15). */
  B.overridePeriodLock = async function (adminName, password, reason, minutes) {
    const sec = this.security(); if (!sec || !sec.periodLock) throw new LedgerError('No period is locked');
    const u = this.secUserByName(adminName);
    const role = u && this.secRole(u.roleId);
    if (!u || u.disabled || !role || !role.admin || !(await verifyPassword(password, u))) { this.recordLogin(adminName, false, this.session && this.session.machine, 'period lock override refused'); throw new LedgerError('Only an administrator can unlock the period (name or password not correct)'); }
    if (!String(reason || '').trim()) throw new LedgerError('Enter the reason for the override');
    const until = new Date(Date.parse(this.nowISO()) + (minutes || 15) * 60000).toISOString();
    this.session = Object.assign({}, this.session, { override: { by: u.name, reason: String(reason).trim(), until } });
    this.log('Altered', 'Company', '', 'Period lock override by ' + u.name + ': ' + String(reason).trim());
    return this.session.override;
  };
  B.overrideActive = function () { const o = this.session && this.session.override; return !!(o && o.until > this.nowISO()); };
  B.todayForLimits = function () { return this.clock ? this.clock().slice(0, 10) : LK.todayISO(); };
  /** Throws when a voucher dated `date` may not be entered or changed by the current user. */
  B.checkVoucherDate = function (date, what) {
    if (this._trusted || !this.security() || !date) return;
    const lock = this.periodLock();
    if (lock && date <= lock.upto && !this.overrideActive()) throw new LedgerError('The period up to ' + fmtDate(lock.upto) + ' is locked. An administrator must override the lock to ' + (what || 'change') + ' this voucher.');
    const role = this.currentRole();
    if (role && !role.admin && role.backDays !== null && role.backDays !== undefined) {
      const min = addDays(this.todayForLimits(), -role.backDays);
      if (date < min) throw new LedgerError('Your role can enter or change vouchers dated ' + fmtDate(min) + ' or later (back-dated limit ' + role.backDays + ' day' + (role.backDays === 1 ? '' : 's') + ')');
    }
  };

  // ---------------------------------------------------------------- company-level engine methods (audited)
  B.setFeatures = function (obj) {
    const f = this.d.features;
    if (f.editLog && obj.editLog === false) throw new LedgerError('The Edit Log cannot be switched off once it is on');
    const turnedOn = !f.editLog && obj.editLog === true;
    for (const k of Object.keys(obj)) f[k] = !!obj[k];
    this._invCache = new Map();
    this.log('Altered', 'Company', '', 'Features');
    if (turnedOn) { this.d.editLogSince = this.nowISO(); this.log('Altered', 'Company', '', 'Edit Log switched on (cannot be switched off)'); }
    return f;
  };
  B.alterCompany = function (fields) {
    const c = this.company;
    const keys = ['name', 'mailingName', 'address', 'state', 'country', 'pincode', 'phone', 'mobile', 'email', 'website', 'currencySymbol', 'currencyName', 'fyStart', 'booksFrom'];
    for (const k of keys) if (fields[k] !== undefined) c[k] = String(fields[k]).trim();
    if (!c.name) throw new LedgerError('Enter the company name');
    this.log('Altered', 'Company', '', c.name);
    return c;
  };

  // ---------------------------------------------------------------- Edit Log: field-level changes and hash chain
  const IGNORE = new Set(['updatedAt', 'createdAt', 'seq', 'gst', 'hash', 'prev']);
  function diffInto(a, b, path, out) {
    if (out.length > 400) return;
    const plain = x => x && typeof x === 'object' && !Array.isArray(x);
    if (plain(a) || plain(b)) {
      const A = plain(a) ? a : {}, Bo = plain(b) ? b : {};
      const keys = Array.from(new Set(Object.keys(A).concat(Object.keys(Bo))));
      if (!plain(a) && a !== null && a !== undefined) { out.push({ path, from: a, to: b }); return; }
      for (const k of keys) { if (IGNORE.has(k)) continue; diffInto(A[k], Bo[k], path ? path + '.' + k : k, out); }
      return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
      const A = Array.isArray(a) ? a : [], Bo = Array.isArray(b) ? b : [];
      for (let i = 0; i < Math.max(A.length, Bo.length); i++) diffInto(A[i], Bo[i], path + '[' + i + ']', out);
      return;
    }
    const norm0 = x => (x === undefined || x === '' ? null : x);
    if (canon(norm0(a)) !== canon(norm0(b))) out.push({ path, from: norm0(a), to: norm0(b) });
  }
  function diff(a, b) { const out = []; diffInto(a, b, '', out); return out; }

  const FIELD_LABELS = { name: 'Name', alias: 'Alias', groupId: 'Under', parentId: 'Under', opening: 'Opening Balance', date: 'Date', ref: 'Reference',
    narration: 'Narration', typeId: 'Voucher Type', entries: 'Entry', ledgerId: 'Ledger', amount: 'Amount', items: 'Item', itemId: 'Stock Item',
    godownId: 'Godown', qty: 'Quantity', rate: 'Rate', batch: 'Batch', partyId: 'Party', cancelled: 'Cancelled', optional: 'Optional', number: 'Voucher No.',
    unitId: 'Unit', altUnitId: 'Alternate Unit', categoryId: 'Category', costing: 'Costing Method', mode: 'Entry Mode', dir: 'Direction', discBp: 'Discount',
    value: 'Value', dueDate: 'Due Date', pos: 'Place of Supply', abbr: 'Abbreviation', base: 'Type of Voucher', hsn: 'HSN/SAC', orderClosed: 'Order Closed',
    allocLedgerId: 'Accounting Ledger', priceLevel: 'Price Level', orderIds: 'Orders', mfg: 'Mfg. Date', expiry: 'Expiry Date', reorderLevel: 'Reorder Level' };
  const humanize = k => FIELD_LABELS[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
  /** Readable field label and values for one change of an entity of `kind`. */
  B.describeChange = function (kind, ch) {
    const parts = ch.path.split('.');
    const label = parts.map(p => { const m = /^(\w+)\[(\d+)\]$/.exec(p); return m ? humanize(m[1]) + ' ' + (Number(m[2]) + 1) : humanize(p); }).join(' › ');
    const key = (parts[parts.length - 1] || '').replace(/\[\d+\]$/, '');
    const inEntries = /^entries\[/.test(ch.path);
    const fmt = v => {
      if (v === null || v === undefined) return '—';
      if (typeof v === 'boolean') return v ? 'Yes' : 'No';
      if (typeof v === 'object') { const s = JSON.stringify(v); return s.length > 80 ? s.slice(0, 77) + '…' : s; }
      if (/^(ledgerId|partyId|allocLedgerId)$/.test(key)) { const l = this.ledger(v); return l ? l.name : String(v) + ' (deleted)'; }
      if (key === 'groupId' || key === 'parentId') {
        if (/^Stock/.test(kind) && this.stockGroup) { const g = this.stockGroup(v); if (g) return g.name; }
        if (kind === 'Godown' && this.godown) { const g = this.godown(v); if (g) return g.name; }
        const g = this.group(v); return g ? g.name : String(v);
      }
      if (key === 'itemId' && this.item) { const it = this.item(v); return it ? it.name : String(v); }
      if (key === 'godownId' && this.godown) { const g = this.godown(v); return g ? g.name : String(v); }
      if ((key === 'unitId' || key === 'altUnitId') && this.unit) { const u = this.unit(v); return u ? u.symbol : String(v); }
      if (key === 'categoryId' && this.stockCategory) { const c = this.stockCategory(v); return c ? c.name : String(v); }
      if (key === 'typeId') { const t = this.vtype(v); return t ? t.name : String(v); }
      if ((key === 'amount' && inEntries) || (key === 'opening' && typeof v === 'number' && (kind === 'Ledger'))) return LK.fmtDrCr ? LK.fmtDrCr(v) : fmtAmount(v);
      if (/^(amount|value|rate|stdCost|stdPrice)$/.test(key) && typeof v === 'number') return fmtAmount(v);
      if (key === 'qty' && typeof v === 'number') return String(v / 1000);
      if (key === 'discBp' && typeof v === 'number') return (v / 100) + '%';
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(v);
      return String(v);
    };
    return { field: label, from: fmt(ch.from), to: fmt(ch.to) };
  };

  const ENTITY = {
    'Group': (b, id) => b.group(id), 'Ledger': (b, id) => b.ledger(id), 'Voucher Type': (b, id) => b.vtype(id), 'Voucher': (b, id) => b.voucher(id),
    'Unit': (b, id) => b.unit && b.unit(id), 'Stock Group': (b, id) => b.stockGroup && b.stockGroup(id), 'Stock Category': (b, id) => b.stockCategory && b.stockCategory(id),
    'Godown': (b, id) => b.godown && b.godown(id), 'Stock Item': (b, id) => b.item && b.item(id), 'GST Classification': (b, id) => b.gstClass && b.gstClass(id),
    'Company': b => ({ company: b.company, features: b.d.features })
  };
  // method name -> [action, kind, index of id argument (or null for create), permission object]
  const AUDITED = {
    createGroup: ['create', 'Group'], alterGroup: ['alter', 'Group', 0], deleteGroup: ['delete', 'Group', 0],
    createLedger: ['create', 'Ledger'], alterLedger: ['alter', 'Ledger', 0], deleteLedger: ['delete', 'Ledger', 0],
    createVoucherType: ['create', 'Voucher Type'], alterVoucherType: ['alter', 'Voucher Type', 0], deleteVoucherType: ['delete', 'Voucher Type', 0],
    createUnit: ['create', 'Unit'], alterUnit: ['alter', 'Unit', 0], deleteUnit: ['delete', 'Unit', 0],
    createStockGroup: ['create', 'Stock Group'], alterStockGroup: ['alter', 'Stock Group', 0], deleteStockGroup: ['delete', 'Stock Group', 0],
    createStockCategory: ['create', 'Stock Category'], alterStockCategory: ['alter', 'Stock Category', 0], deleteStockCategory: ['delete', 'Stock Category', 0],
    createGodown: ['create', 'Godown'], alterGodown: ['alter', 'Godown', 0], deleteGodown: ['delete', 'Godown', 0],
    createItem: ['create', 'Stock Item'], alterItem: ['alter', 'Stock Item', 0], deleteItem: ['delete', 'Stock Item', 0], setBom: ['alter', 'Stock Item', 0],
    setPriceLevels: ['alter', 'Price List'], savePriceList: ['alter', 'Price List'],
    createGstClass: ['create', 'GST Classification'], alterGstClass: ['alter', 'GST Classification', 0], deleteGstClass: ['delete', 'GST Classification', 0],
    setCompanyGst: ['alter', 'Company'], setFeatures: ['alter', 'Company'], alterCompany: ['alter', 'Company'],
    saveVoucher: ['save', 'Voucher'], deleteVoucher: ['delete', 'Voucher', 0], cancelVoucher: ['cancel', 'Voucher', 0], closeOrder: ['alter', 'Voucher', 0],
    // v0.8 online GST
    setGstOnline: ['alter', 'Company'], recordFiling: ['alter', 'Company'], import2B: ['alter', 'Company'], setImsAction: ['alter', 'Company'],
    recordEInvoice: ['alter', 'Voucher', 0], recordEwayBill: ['alter', 'Voucher', 0], setTransport: ['alter', 'Voucher', 0],
    // v0.9 TDS/TCS
    setTds: ['alter', 'Company'], saveTdsNature: ['alter', 'Company'], deleteTdsNature: ['alter', 'Company'], setBankSettings: ['alter', 'Company'], setPrintConfig: ['alter', 'Company']
  };
  /** Methods that change data. Server mode forwards exactly these to the server. */
  const MUTATORS = Object.keys(AUDITED).concat(['enableSecurity', 'disableSecurity', 'saveUser', 'deleteUser', 'saveRole', 'deleteRole', 'setPolicy',
    'setPeriodLock', 'changePassword', 'refreshGst', 'ensureGstLedgers', 'repair', 'renumber', 'recordLogin', 'logGstCall', 'queueGstJob', 'updateGstJob', 'refreshTds', 'ensureTdsLedger', 'setBankDate', 'importBankStatement', 'deleteBankStatement', 'applyBankMatches', 'unmatchBankLine', 'recordShare', 'ensurePosType', 'posSale']);

  function voucherTargets(b, typeId) { const t = b.vtype(typeId); return t ? [t.name, t.base] : []; }
  function checkVoucher(b, act, id, v) {
    if (b._trusted) return;
    if (act === 'save') {
      const old = v.id ? b.voucher(v.id) : null;
      b.demand(old ? 'alter' : 'create', 'voucher', voucherTargets(b, v.typeId));
      if (old && old.typeId !== v.typeId) b.demand('alter', 'voucher', voucherTargets(b, old.typeId));
      if (old) b.checkVoucherDate(old.date, 'alter');
      b.checkVoucherDate(v.date, old ? 'alter' : 'enter');
    } else {
      const old = b.voucher(id); if (!old) return;
      b.demand(act === 'alter' ? 'alter' : 'delete', 'voucher', voucherTargets(b, old.typeId));
      b.checkVoucherDate(old.date, act === 'alter' ? 'alter' : act);
    }
    if (b.voucherLocked && b.voucherLocked(act === 'save' ? v.id : id)) throw new LedgerError(b.voucherLocked(act === 'save' ? v.id : id));
  }
  function wrap(name, spec) {
    const orig = B[name]; if (typeof orig !== 'function' || orig.__audited) return;
    const [act, kind, idArg] = spec;
    const fn = function (...args) {
      if (this.d.readOnly) throw new LedgerError(this.d.groupOf ? 'A group company is read-only. Change the member company instead.' : 'This company is open read-only');
      if (kind === 'Voucher') checkVoucher(this, act, idArg === 0 ? args[0] : null, args[0]);
      else if (!this._trusted) this.demand(act, 'master', kind);
      const full = !!this.d.features.editLog;
      const id = idArg === 0 ? args[0] : (act === 'save' && args[0] && args[0].id && this.voucher(args[0].id) ? args[0].id : null);
      const get = ENTITY[kind];
      const before = full && get && (id || kind === 'Company') ? clone(get(this, id)) : null;
      const mark = this.d.editLog.length;
      this._auditDepth = (this._auditDepth || 0) + 1;
      let res;
      try { res = orig.apply(this, args); } finally { this._auditDepth--; }
      if (full) {
        const rid = id || (res && res.id) || null;
        const after = get && act !== 'delete' && (rid || kind === 'Company') ? clone(get(this, rid)) : null;
        const fresh = this.d.editLog.slice(mark);
        const e = fresh.filter(x => !rid || x.id === rid || kind === 'Company').pop() || fresh[fresh.length - 1];
        if (e && !e.changes && !e.snapshot) {
          if (e.action === 'Created') e.snapshot = after;
          else if (e.action === 'Deleted') e.snapshot = before;
          else { e.changes = diff(before, after); if (e.action === 'Cancelled' || kind === 'Voucher') e.snapshot = after; }
          if (this.overrideActive && this.overrideActive() && kind === 'Voucher' && this.periodLock()) e.override = this.session.override.by;
        }
      }
      if (!this._auditDepth) this.sealLog();
      return res;
    };
    fn.__audited = true; fn.__orig = orig;
    B[name] = fn;
  }
  for (const [name, spec] of Object.entries(AUDITED)) wrap(name, spec);

  /** Hash-chain every Edit Log entry written since the Edit Log was switched on. */
  B.sealLog = function () {
    if (!this.d.features.editLog) return;
    const log = this.d.editLog; let prev = '';
    let i = log.length - 1; while (i >= 0 && !log[i].hash) i--;
    if (i >= 0) prev = log[i].hash;
    const since = this.d.editLogSince || '';
    for (let j = i + 1; j < log.length; j++) {
      const e = log[j]; if (e.at < since) continue;
      e.prev = prev; e.hash = sha256(prev + canon(Object.assign({}, e, { hash: undefined, prev: undefined })));
      prev = e.hash;
    }
  };
  /** Check the Edit Log: chain intact, and the feature still on. */
  B.verifyEditLog = function () {
    const issues = [];
    const log = this.d.editLog; let prev = '', n = 0;
    for (let j = 0; j < log.length; j++) {
      const e = log[j]; if (!e.hash) { if (n) issues.push('Entry ' + (j + 1) + ' (' + e.action + ' ' + e.kind + ') is not sealed'); continue; }
      n++;
      if (e.prev !== prev) issues.push('Entry ' + (j + 1) + ' does not follow the previous entry (entries removed or reordered)');
      const h = sha256(e.prev + canon(Object.assign({}, e, { hash: undefined, prev: undefined })));
      if (h !== e.hash) issues.push('Entry ' + (j + 1) + ' (' + e.action + ' ' + e.kind + ' ' + (e.summary || '') + ') was changed after it was recorded');
      prev = e.hash;
    }
    if (this.d.editLogSince && !this.d.features.editLog) issues.push('The Edit Log was switched off outside LedgerKey');
    return { sealed: n, issues };
  };
  /** Entries for one voucher or master, oldest first. */
  B.editLogFor = function (id) { return this.d.editLog.filter(e => e.id === id); };
  /** Company-wide Edit Log with filters { from, to, kind, action, user, text, deletedOnly }. Newest first. */
  B.editLogQuery = function (q) {
    q = q || {};
    const text = norm(q.text || '');
    return this.d.editLog.map((e, i) => Object.assign({ index: i }, e)).filter(e => {
      const day = e.at.slice(0, 10);
      if (q.from && day < q.from) return false;
      if (q.to && day > q.to) return false;
      if (q.kind && q.kind !== e.kind) return false;
      if (q.action && q.action !== e.action) return false;
      if (q.user && norm(q.user) !== norm(e.user)) return false;
      if (q.deletedOnly && e.action !== 'Deleted') return false;
      if (text && norm(e.summary + ' ' + e.user + ' ' + e.kind).indexOf(text) < 0) return false;
      return true;
    }).reverse();
  };
  /** Vouchers that were deleted, recovered from the Edit Log (they stay visible for audit). */
  B.deletedVouchers = function () { return this.d.editLog.filter(e => e.kind === 'Voucher' && e.action === 'Deleted' && e.snapshot).map(e => ({ at: e.at, user: e.user, voucher: e.snapshot })); };

  // ---------------------------------------------------------------- split company by financial year
  /** Split into two companies at `splitDate` (a financial-year start). The source is not changed.
      Second company: closing balances and closing stock carried forward as opening, profit into Profit & Loss A/c. */
  function splitCompany(data, splitDate) {
    const src = new LK.Books(clone(data));
    const c = src.company;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(splitDate || '')) throw new LedgerError('Enter the split date');
    if (src.fyStart(splitDate) !== splitDate) throw new LedgerError('Split from the first day of a financial year (' + fmtDate(src.fyStart(splitDate)) + ')');
    if (splitDate <= c.booksFrom) throw new LedgerError('The split date must be after the books beginning date (' + fmtDate(c.booksFrom) + ')');
    const last = addDays(splitDate, -1);
    const label = (from, to) => c.name + ' (' + fmtDate(from) + (to ? ' to ' + fmtDate(to) : ' onwards') + ')';
    const stamp = src.nowISO();
    const note = (d, text) => { d.editLog = d.editLog || []; d.editLog.push({ at: stamp, user: (src.session && src.session.user) || 'Owner', machine: '', action: 'Created', kind: 'Company', id: '', summary: text }); };

    const first = clone(data);
    first.vouchers = first.vouchers.filter(v => v.date < splitDate);
    first.company.name = label(c.booksFrom, last); first.company.splitTo = splitDate;
    note(first, 'Split from ' + c.name + ': vouchers up to ' + fmtDate(last));

    const second = clone(data);
    second.vouchers = second.vouchers.filter(v => v.date >= splitDate);
    second.company.name = label(splitDate); second.company.booksFrom = splitDate; second.company.splitFrom = c.booksFrom;
    // orders entered before the split that are still pending are carried as vouchers dated on the split date
    const warnings = [];
    if (src.orderStatus) {
      for (const v of src.d.vouchers) {
        if (v.date >= splitDate || !src.orderSide || !src.orderSide(v)) continue;
        const st = (() => { try { return src.orderStatus(v, last); } catch (e) { return ''; } })();
        if (st === 'Pending' || st === 'Partly fulfilled') warnings.push('Pending order ' + src.voucherLabel(v) + ' stays in the first company');
      }
    }
    const bal = src.balances(c.booksFrom, last);
    let sum = 0; let pnlId = null;
    for (const l of second.ledgers) {
      if (l.isPnL) { pnlId = l.id; continue; }
      const b = bal.get(l.id);
      l.opening = b && !b.rev ? b.closing : 0;
      sum += l.opening;
    }
    let stockValue = 0;
    if (src.stockState && second.items && second.items.length) {
      const st = src.stockState(last);
      for (const it of second.items) {
        const s = st.get(it.id); if (!s) { it.opening = []; continue; }
        const lines = Array.from(s.batches.values()).filter(x => x.qty > 0);
        if (Array.from(s.batches.values()).some(x => x.qty < 0)) warnings.push('Negative stock of ' + it.name + ' on ' + fmtDate(last) + ' is not carried forward');
        const rate = s.rate || 0; let left = s.value > 0 ? s.value : 0; const total = lines.reduce((t, x) => t + x.qty, 0);
        it.opening = lines.map((x, i) => {
          const value = i === lines.length - 1 ? left : Math.round(s.value * x.qty / total); left -= value;
          return { godownId: x.godownId, batch: x.batch, qty: x.qty, rate, value, mfg: x.mfg || '', expiry: x.expiry || '' };
        });
        stockValue += it.opening.reduce((t, o) => t + o.value, 0);
      }
    }
    if (pnlId) {
      const integrated = src.stockIntegrated();
      const p = second.ledgers.find(l => l.id === pnlId);
      p.opening = -(sum + (integrated ? stockValue : 0)); // accumulated profit (credit) or loss (debit) balances the opening
    }
    note(second, 'Split from ' + c.name + ': closing balances on ' + fmtDate(last) + ' carried forward');
    delete second.editLogSince; for (const e of second.editLog) { delete e.hash; delete e.prev; }
    if (second.features.editLog) second.editLogSince = stamp;
    return { first, second, warnings };
  }

  // ---------------------------------------------------------------- group companies (consolidation)
  /** Build a read-only consolidated company from member company data. Masters are merged by name. */
  function consolidate(name, members) {
    if (!members || members.length < 2) throw new LedgerError('Select at least two member companies');
    const fy = members[0].company.fyStart.slice(5);
    if (members.some(m => m.company.fyStart.slice(5) !== fy)) throw new LedgerError('All member companies must use the same financial year start');
    const first = members[0].company;
    const out = LK.newCompanyData({ name, fyStart: first.fyStart, booksFrom: members.map(m => m.company.booksFrom).sort()[0], state: first.state, address: first.address });
    out.groupOf = members.map(m => m.company.name); out.company.gst = first.gst ? clone(first.gst) : undefined;
    for (const m of members) for (const k of Object.keys(m.features || {})) if (m.features[k]) out.features[k] = true;
    out.features.editLog = false;
    const b = new LK.Books(out); b._trusted = true;
    const warn = [];
    for (const m of members) {
      const src = new LK.Books(clone(m));
      const map = { g: new Map(), l: new Map(), t: new Map(), u: new Map(), sg: new Map(), sc: new Map(), w: new Map(), i: new Map() };
      // account groups (parents first)
      const order = []; const seen = new Set();
      const visit = g => { if (seen.has(g.id)) return; seen.add(g.id); if (g.parentId) visit(src.group(g.parentId)); order.push(g); };
      src.d.groups.forEach(visit);
      for (const g of order) {
        let t = b.groupByName(g.name);
        if (!t) t = b.createGroup({ name: g.name, parentId: g.parentId ? map.g.get(g.parentId) : null, nature: g.nature, affectsGP: g.affectsGP });
        map.g.set(g.id, t.id);
      }
      for (const l of src.d.ledgers) {
        let t = l.isPnL ? b.d.ledgers.find(x => x.isPnL) : b.ledgerByName(l.name);
        if (!t) { t = b.createLedger({ name: l.name, groupId: map.g.get(l.groupId), opening: 0 }); if (l.gst) t.gst = clone(l.gst); }
        else if (!l.isPnL && t.groupId !== map.g.get(l.groupId)) warn.push('Ledger "' + l.name + '" is under different groups in member companies; ' + m.company.name + "'s balance is shown under " + b.group(t.groupId).name);
        t.opening = (t.opening || 0) + (src.isRevenueLedger(l) ? 0 : (l.opening || 0));
        map.l.set(l.id, t.id);
      }
      for (const vt of src.d.voucherTypes) { let t = b.vtypeByName(vt.name); if (!t) t = b.createVoucherType({ name: vt.name, base: vt.base, abbr: vt.abbr }); map.t.set(vt.id, t.id); }
      if (b.createUnit) {
        for (const u of src.d.units.filter(u => !u.compound)) { let t = b.unitBySymbol(u.symbol); if (!t) t = b.createUnit({ symbol: u.symbol, formalName: u.formalName, decimals: u.decimals, uqc: u.uqc }); map.u.set(u.id, t.id); }
        for (const u of src.d.units.filter(u => u.compound)) { let t = b.unitBySymbol(u.symbol); if (!t) t = b.createUnit({ compound: true, firstId: map.u.get(u.firstId), secondId: map.u.get(u.secondId), conv: u.conv }); map.u.set(u.id, t.id); }
        const sgOrder = []; const sgSeen = new Set();
        const sgVisit = g => { if (!g || sgSeen.has(g.id)) return; sgSeen.add(g.id); if (g.parentId) sgVisit(src.stockGroup(g.parentId)); sgOrder.push(g); };
        src.d.stockGroups.forEach(sgVisit);
        for (const g of sgOrder) { let t = b.stockGroupByName(g.name); if (!t) t = b.createStockGroup({ name: g.name, parentId: g.parentId ? map.sg.get(g.parentId) : null }); map.sg.set(g.id, t.id); }
        for (const c of src.d.stockCategories) { let t = b.categoryByName(c.name); if (!t) t = b.createStockCategory({ name: c.name }); map.sc.set(c.id, t.id); }
        for (const g of src.d.godowns) {
          let t = g.predefined ? b.mainGodown() : b.godownByName(g.name);
          if (!t) t = b.createGodown({ name: g.name, parentId: g.parentId ? map.w.get(g.parentId) : null });
          map.w.set(g.id, t.id);
        }
        for (const it of src.d.items) {
          let t = b.itemByName(it.name);
          const opening = (it.opening || []).map(o => Object.assign({}, o, { godownId: map.w.get(o.godownId) }));
          if (!t) t = b.createItem({ name: it.name, unitId: map.u.get(it.unitId), groupId: it.groupId ? map.sg.get(it.groupId) : null, costing: it.costing, batchWise: it.batchWise, opening, hsn: it.hsn, gst: it.gst || null });
          else { t.opening = (t.opening || []).concat(opening); if (t.costing !== it.costing) warn.push('Stock item "' + it.name + '" uses different costing methods; the group company uses ' + t.costing); }
          map.i.set(it.id, t.id);
        }
      }
      for (const v of src.d.vouchers) {
        const nv = clone(v);
        nv.id = 'v' + (++b.d.seq); nv.typeId = map.t.get(v.typeId); nv.seq = b.d.seq; nv.member = m.company.name;
        nv.entries = v.entries.map(e => ({ ledgerId: map.l.get(e.ledgerId), amount: e.amount }));
        nv.items = (v.items || []).map(x => Object.assign({}, x, { itemId: map.i.get(x.itemId), godownId: map.w.get(x.godownId) }));
        if (v.partyId) nv.partyId = map.l.get(v.partyId); if (v.allocLedgerId) nv.allocLedgerId = map.l.get(v.allocLedgerId);
        nv.orderIds = []; nv.ref = (v.ref ? v.ref + ' · ' : '') + m.company.name;
        b.d.vouchers.push(nv);
      }
    }
    b.reindex();
    b.d.editLog = [];
    b.d.readOnly = true;
    delete b._trusted;
    return { data: b.d, warnings: Array.from(new Set(warn)) };
  }

  Object.assign(LK, {
    sha256, canon, hashPassword, verifyPassword, checkPassword, DEFAULT_POLICY, defaultRoles, evalRole,
    isEncrypted, vaultKey, encryptCompany, decryptCompany, encryptedInfo, ENC_FORMAT,
    SEC_ACTIONS: ACTIONS, SEC_OBJECTS: OBJECTS, MASTER_KINDS, REPORT_NAMES: REPORTS, SPECIAL_ACTIONS: SPECIAL, MUTATORS,
    diff, splitCompany, consolidate
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
