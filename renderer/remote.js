/* LedgerKey server-mode client. Same code runs in the app and in Node (load tests).
   Model: the server keeps the authoritative company and an ordered log of changes (rev 1, 2, 3 …).
   A client applies its own change at once (so the screen stays instant), sends it, and replays other users'
   changes in order with the same clock and user, which gives identical data on every machine.
   If anything arrives out of order the client simply reloads the company from the server. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  // methods whose results are not reproducible on another machine (random salts, password checks): run on the server only
  const SERVER_ONLY = new Set(['enableSecurity', 'disableSecurity', 'saveUser', 'deleteUser', 'saveRole', 'deleteRole', 'setPolicy', 'setPeriodLock', 'changePassword', 'recordLogin']);

  class RemoteClient {
    constructor(opts) {
      this.url = opts.url; this.machine = opts.machine || 'client';
      this.WS = opts.WebSocket || root.WebSocket;
      this.onEvent = opts.onEvent || (() => {});
      this.rid = 0; this.pending = new Map(); this.companies = new Map(); this.connected = false; this.server = null;
    }
    connect(timeoutMs) {
      return new Promise((resolve, reject) => {
        let done = false;
        const ws = new this.WS(this.url);
        this.ws = ws;
        const t = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch (e) { /* ignore */ } reject(new Error('Could not reach the server at ' + this.url)); } }, timeoutMs || 5000);
        ws.onopen = async () => {
          this.connected = true;
          try { this.server = await this.request('hello', { machine: this.machine, client: 'LedgerKey ' + (LK.APP_VERSION || '') }); done = true; clearTimeout(t); resolve(this.server); }
          catch (e) { done = true; clearTimeout(t); reject(e); }
        };
        ws.onerror = () => { if (!done) { done = true; clearTimeout(t); reject(new Error('Could not reach the server at ' + this.url)); } };
        ws.onclose = () => {
          this.connected = false;
          for (const p of this.pending.values()) p.reject(new Error('Connection to the server was lost'));
          this.pending.clear();
          this.onEvent({ event: 'disconnected' });
        };
        ws.onmessage = ev => this.receive(typeof ev.data === 'string' ? ev.data : String(ev.data));
      });
    }
    close() { if (this.ws) this.ws.close(); }
    request(type, payload) {
      if (!this.connected) return Promise.reject(new Error('Not connected to the server'));
      const rid = ++this.rid;
      return new Promise((resolve, reject) => {
        this.pending.set(rid, { resolve, reject });
        this.ws.send(JSON.stringify(Object.assign({ rid, type }, payload || {})));
      });
    }
    receive(text) {
      let m; try { m = JSON.parse(text); } catch (e) { return; }
      if (m.rid) {
        const p = this.pending.get(m.rid); if (!p) return; this.pending.delete(m.rid);
        if (m.ok) p.resolve(m.result); else { const e = new Error(m.error || 'Server error'); e.code = m.code; p.reject(e); }
        return;
      }
      if (m.event === 'op') this.applyRemote(m);
      else if (m.event === 'resync') { const c = this.companies.get(m.company); if (c) this.resync(c); }
      this.onEvent(m);
    }

    list() { return this.request('list'); }
    /** Open a company on the server. creds: { password (encryption), user, userPassword }. Returns the client-side company handle. */
    async open(id, creds) {
      const r = await this.request('open', Object.assign({ id }, creds || {}));
      const books = new LK.Books(JSON.parse(r.data));
      books.session = r.session;
      const c = { id, books, rev: r.rev, inflight: 0, stale: false, client: this, readOnly: !!r.readOnly, mustChange: !!r.mustChange };
      this.instrument(c); this.instrumentSession(c);
      this.companies.set(id, c);
      return c;
    }
    async closeCompany(id) { this.companies.delete(id); try { await this.request('close', { id }); } catch (e) { /* ignore */ } }

    /** Route every data-changing method of this company's books through the server. */
    instrument(c) {
      const b = c.books; const proto = LK.Books.prototype; const self = this;
      for (const m of LK.MUTATORS || []) {
        if (typeof proto[m] !== 'function') continue;
        if (SERVER_ONLY.has(m)) {
          b[m] = async function (...args) {
            const r = await self.request('op', { id: c.id, method: m, args, now: new Date().toISOString(), baseRev: c.rev });
            await self.resync(c);
            return r.value;
          };
          continue;
        }
        b[m] = function (...args) {
          if (this._remoteDepth) return proto[m].apply(this, args); // nested call inside another change: the server runs it too
          const now = new Date().toISOString();
          this._remoteDepth = 1; this.clock = () => now;
          let res;
          try { res = proto[m].apply(this, args); } finally { this._remoteDepth = 0; this.clock = null; }
          self.sendOp(c, m, JSON.parse(JSON.stringify(args)), now);
          return res;
        };
      }
    }
    // session changes are verified by the server; it records them in the company as its own changes
    instrumentSession(c) {
      const b = c.books; const self = this;
      b.login = async function (name, password) { const r = await self.request('login', { id: c.id, user: name, password }); b.session = r.session; return r; };
      b.logout = function () { self.request('logout', { id: c.id }).catch(() => null); b.session = { machine: self.machine }; };
      b.overridePeriodLock = async function (admin, password, reason, minutes) { const r = await self.request('override', { id: c.id, admin, password, reason, minutes }); b.session = Object.assign({}, b.session, { override: r }); return r; };
    }
    sendOp(c, method, args, now) {
      c.inflight++;
      const base = c.rev;
      const p = this.request('op', { id: c.id, method, args, now, baseRev: base }).then(r => {
        c.inflight--;
        if (r.rev === c.rev + 1 && !r.resync) c.rev = r.rev; else c.stale = true;
        if (c.inflight === 0 && c.stale) return this.resync(c);
      }, e => {
        c.inflight--; c.stale = true;
        this.onEvent({ event: 'rejected', company: c.id, method, error: e.message });
        if (c.inflight === 0) return this.resync(c);
      });
      c.last = p;
      return p;
    }
    /** Replay another user's change with their clock and user, exactly as the server ran it. */
    applyRemote(m) {
      const c = this.companies.get(m.company); if (!c) return;
      if (c.inflight > 0 || m.rev !== c.rev + 1) { c.stale = true; if (c.inflight === 0) this.resync(c); return; }
      const b = c.books; const keep = b.session;
      b._trusted = true; b._remoteDepth = 1; b.session = m.session; b.clock = () => m.now;
      try { LK.Books.prototype[m.method].apply(b, m.args); c.rev = m.rev; }
      catch (e) { c.stale = true; }
      finally { b._trusted = false; b._remoteDepth = 0; b.session = keep; b.clock = null; }
      if (c.stale) this.resync(c);
    }
    /** Reload the whole company from the server, keeping the same Books object (screens hold references to it). */
    async resync(c) {
      if (c.resyncing) return c.resyncing;
      c.resyncing = (async () => {
        try {
          const r = await this.request('snapshot', { id: c.id });
          const b = c.books;
          b.d = LK.migrate(JSON.parse(r.data)); b.d.editLog = b.d.editLog || []; b.reindex(); b._invCache = new Map();
          if (r.session) b.session = Object.assign({}, b.session, r.session);
          c.rev = r.rev; c.stale = false;
          this.onEvent({ event: 'resynced', company: c.id, rev: c.rev });
        } finally { c.resyncing = null; }
      })();
      return c.resyncing;
    }
    /** Wait until every change sent so far is confirmed (used by tests and before closing). */
    async settle(c) { while (c.inflight > 0 || c.resyncing) { await (c.resyncing || c.last); await new Promise(r => setTimeout(r, 5)); } }
    lock(id, voucherId) { return this.request('lock', { id, voucherId }); }
    unlock(id, voucherId) { return this.request('unlock', { id, voucherId }).catch(() => null); }
    login(id, user, password) { return this.request('login', { id, user, password }); }
  }

  root.RemoteClient = RemoteClient;
  if (LK) LK.RemoteClient = RemoteClient;
  if (typeof module !== 'undefined' && module.exports) module.exports = RemoteClient;
})(typeof globalThis !== 'undefined' ? globalThis : this);
