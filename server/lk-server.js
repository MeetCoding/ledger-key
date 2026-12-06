/* LedgerKey server mode: the same accounting engine as a LAN service.
   - WebSocket API (JSON). Every change is a call of an engine method; the server runs changes one at a time per company,
     numbers them (rev), saves the company and sends the change to every other user, who replays it.
   - Permissions, back-dated limits and the period lock are checked here with the user's own session.
   - Row-level locks: a voucher being altered by one user cannot be changed by another.
   - Discovery: answers UDP broadcasts on port 9051 so clients can find the server.
   Run inside the app (Alt+Y > Server) or headless:  node server/lk-server.js --data <folder> [--port 9050] [--name "Office"]
                                                 or  LedgerKey.exe --server [--data <folder>] [--port 9050] */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const dgram = require('dgram');
const os = require('os');
const { WebSocketServer } = require('ws');
const LK = require('../renderer/core.js');
require('../renderer/inventory.js');
require('../renderer/gst.js');
require('../renderer/gst-online.js');
require('../renderer/tds.js');
require('../renderer/banking.js');
require('../renderer/share.js');
require('../renderer/security.js');

const DEFAULT_PORT = 9050;
const DISCOVERY_PORT = 9051;
const DISCOVER_MSG = 'LEDGERKEY_DISCOVER';
const MAX_CLIENTS = 50;
const SERVER_ONLY = new Set(['enableSecurity', 'disableSecurity', 'saveUser', 'deleteUser', 'saveRole', 'deleteRole', 'setPolicy', 'setPeriodLock', 'changePassword', 'recordLogin']);
const VERSION = require('../package.json').version;

class ServerError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

class LKServer {
  constructor(o) {
    this.dataDir = o.dataDir; this.port = o.port === undefined ? DEFAULT_PORT : o.port; this.name = o.name || os.hostname();
    this.discovery = o.discovery !== false; this.log = o.log || (() => {});
    this.cos = new Map(); this.conns = new Set(); this.started = null;
  }
  async start() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.http = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(this.status())); });
    this.wss = new WebSocketServer({ server: this.http, maxPayload: 256 * 1024 * 1024 });
    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
    await new Promise((resolve, reject) => { this.http.once('error', reject); this.http.listen(this.port, '0.0.0.0', () => { this.http.off('error', reject); resolve(); }); });
    this.port = this.http.address().port;
    if (this.discovery) {
      this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.udp.on('message', (msg, rinfo) => {
        if (String(msg).trim() !== DISCOVER_MSG) return;
        const reply = Buffer.from(JSON.stringify({ app: 'LedgerKey', name: this.name, port: this.port, version: VERSION, host: os.hostname() }));
        this.udp.send(reply, rinfo.port, rinfo.address);
      });
      this.udp.on('error', e => this.log('discovery off: ' + e.message));
      await new Promise(r => { this.udp.bind(DISCOVERY_PORT, () => r()); this.udp.once('error', () => r()); });
    }
    this.started = new Date().toISOString();
    this.log('LedgerKey server "' + this.name + '" on port ' + this.port + ', data in ' + this.dataDir);
    return this;
  }
  async stop() {
    for (const c of this.conns) try { c.ws.close(1001, 'Server stopped'); } catch (e) { /* ignore */ }
    if (this.udp) try { this.udp.close(); } catch (e) { /* ignore */ }
    if (this.wss) await new Promise(r => this.wss.close(() => r()));
    if (this.http) await new Promise(r => this.http.close(() => r()));
    for (const co of this.cos.values()) await this.flush(co);
    this.started = null;
  }
  status() {
    return { app: 'LedgerKey', name: this.name, version: VERSION, port: this.port, started: this.started, addresses: lanAddresses(),
      clients: Array.from(this.conns).map(c => ({ machine: c.machine, ip: c.ip, since: c.since, companies: Array.from(c.sessions.entries()).map(([id, s]) => ({ id, user: s.user || '' })) })),
      companies: Array.from(this.cos.values()).map(co => ({ id: co.id, name: co.books.company.name, rev: co.rev, users: co.clients.size, locks: co.locks.size })) };
  }

  // ---------------------------------------------------------------- connections and messages
  onConnection(ws, req) {
    if (this.conns.size >= MAX_CLIENTS) { ws.close(1013, 'Too many users'); return; }
    const conn = { ws, machine: 'unknown', ip: (req.socket.remoteAddress || '').replace('::ffff:', ''), sessions: new Map(), since: new Date().toISOString() };
    this.conns.add(conn);
    ws.on('message', async raw => {
      let m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
      try {
        const result = await this.handle(conn, m);
        this.send(conn, { rid: m.rid, ok: true, result });
      } catch (e) {
        this.send(conn, { rid: m.rid, ok: false, error: e.message || String(e), code: e.code || '' });
      }
    });
    ws.on('close', () => this.drop(conn));
    ws.on('error', () => this.drop(conn));
  }
  drop(conn) {
    if (!this.conns.has(conn)) return;
    this.conns.delete(conn);
    for (const co of this.cos.values()) {
      co.clients.delete(conn);
      for (const [vid, l] of co.locks) if (l.conn === conn) co.locks.delete(vid);
    }
  }
  send(conn, obj) { if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(obj)); }
  broadcast(co, obj, except) { const s = JSON.stringify(obj); for (const c of co.clients) if (c !== except && c.ws.readyState === 1) c.ws.send(s); }

  async handle(conn, m) {
    switch (m.type) {
      case 'hello': conn.machine = String(m.machine || conn.ip).slice(0, 60); return { name: this.name, version: VERSION, port: this.port };
      case 'ping': return { at: new Date().toISOString() };
      case 'status': return this.status();
      case 'list': return this.list();
      case 'open': return this.open(conn, m);
      case 'close': { const co = this.cos.get(m.id); if (co) { co.clients.delete(conn); for (const [vid, l] of co.locks) if (l.conn === conn) co.locks.delete(vid); } conn.sessions.delete(m.id); return true; }
      case 'snapshot': { const co = this.company(conn, m.id); return { data: JSON.stringify(co.books.d), rev: co.rev, session: publicSession(conn.sessions.get(m.id)) }; }
      case 'op': return this.op(conn, m);
      case 'lock': return this.lock(conn, m);
      case 'unlock': { const co = this.company(conn, m.id); const l = co.locks.get(m.voucherId); if (l && l.conn === conn) co.locks.delete(m.voucherId); return true; }
      case 'login': return this.login(conn, m);
      case 'logout': return this.logout(conn, m);
      case 'override': return this.override(conn, m);
      default: throw new ServerError('Unknown request ' + m.type);
    }
  }
  company(conn, id) {
    const co = this.cos.get(id);
    if (!co || !conn.sessions.has(id)) throw new ServerError('Open the company first', 'closed');
    return co;
  }
  fileOf(id) { if (!/^[a-z0-9_-]+$/i.test(id || '')) throw new ServerError('Invalid company id'); return path.join(this.dataDir, id + '.lkc'); }
  list() {
    const out = [];
    for (const f of fs.readdirSync(this.dataDir)) {
      if (!f.endsWith('.lkc')) continue;
      const id = f.slice(0, -4);
      try {
        const text = fs.readFileSync(path.join(this.dataDir, f), 'utf8');
        const enc = LK.encryptedInfo(text);
        if (enc) { out.push({ id, name: enc.name, fyStart: enc.fyStart, encrypted: true }); continue; }
        const d = JSON.parse(text);
        if (d.format !== 'ledgerkey-company') continue; // group companies are opened on each computer
        out.push({ id, name: d.company.name, fyStart: d.company.fyStart, security: !!(d.security && d.security.enabled) });
      } catch (e) { out.push({ id, name: f + ' (unreadable)', broken: true }); }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------------------------------------------------------------- companies
  async load(id, password) {
    let co = this.cos.get(id);
    if (co) {
      if (co.vaultHash && !(await LK.verifyPassword(password || '', co.vaultHash))) throw new ServerError('Incorrect password', 'password');
      return co;
    }
    const file = this.fileOf(id);
    if (!fs.existsSync(file)) throw new ServerError('Company not found');
    let text = fs.readFileSync(file, 'utf8'); let vk = null, vaultHash = null;
    if (LK.isEncrypted(text)) {
      if (!password) throw new ServerError('This company is encrypted. Enter its password.', 'password');
      const r = await LK.decryptCompany(text, password); text = r.json; vk = r.vk; vaultHash = await LK.hashPassword(password);
    }
    const data = JSON.parse(text);
    if (data.format !== 'ledgerkey-company') throw new ServerError('Not a LedgerKey company file');
    if (this.cos.has(id)) return this.cos.get(id); // loaded by another request meanwhile
    co = { id, file, books: new LK.Books(data), rev: 0, queue: Promise.resolve(), locks: new Map(), clients: new Set(), vk, vaultHash, dirty: false, writing: null };
    co.books.session = null;
    this.cos.set(id, co);
    return co;
  }
  /** Run changes to one company strictly one after another. */
  enqueue(co, fn) { const p = co.queue.then(fn); co.queue = p.catch(() => null); return p; }
  /** Save the company after a change. Changes that arrive while a write is running are coalesced into the next write. */
  persist(co) {
    co.dirty = true;
    if (!co.writing) co.writing = this.writeLoop(co);
    return co.writing;
  }
  async writeLoop(co) {
    await null; // always yield first, so co.writing is set before the loop can finish (it used to finish synchronously and stay set)
    try {
      while (co.dirty) {
        co.dirty = false;
        let text = JSON.stringify(co.books.d);
        if (co.vk) text = await LK.encryptCompany(text, co.vk);
        const tmp = co.file + '.tmp';
        const fd = fs.openSync(tmp, 'w');
        try { fs.writeSync(fd, text, null, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        fs.renameSync(tmp, co.file);
        co.saveError = null;
      }
    } catch (e) {
      co.saveError = e.message; co.dirty = true; // keep the change marked unsaved; the next change or flush tries again
      this.log && this.log('Could not save ' + co.id + ': ' + e.message);
    } finally { co.writing = null; }
  }
  async flush(co) {
    await co.queue;
    for (let i = 0; i < 3 && (co.writing || co.dirty); i++) { if (co.writing) await co.writing; else if (co.dirty) await this.persist(co); }
    if (co.saveError) throw new Error('Could not save ' + co.id + ': ' + co.saveError);
  }
  /** A change made by the server itself (logins, overrides): saved and every client reloads. */
  serverChange(co, fn) {
    return this.enqueue(co, async () => {
      const value = await fn();
      co.rev++; this.persist(co);
      this.broadcast(co, { event: 'resync', company: co.id, rev: co.rev });
      return value;
    });
  }
  async verifyUser(co, conn, user, password) {
    const b = co.books;
    return this.enqueue(co, async () => {
      b.session = null; b.clock = null;
      try { const r = await b.login(user, password, conn.machine); return { session: Object.assign({}, b.session), mustChange: r.mustChange }; }
      finally { b.session = null; co.rev++; this.persist(co); this.broadcast(co, { event: 'resync', company: co.id, rev: co.rev }); } // failed attempts and history are recorded too
    });
  }
  async open(conn, m) {
    const co = await this.load(m.id, m.password);
    let session = { user: m.user || 'Owner', machine: conn.machine };
    let mustChange = false;
    if (co.books.security()) {
      if (!m.user) throw new ServerError('This company has security control. Enter your user name and password.', 'login');
      const r = await this.verifyUser(co, conn, m.user, m.userPassword || '');
      session = r.session; mustChange = r.mustChange;
    }
    conn.sessions.set(co.id, session); co.clients.add(conn);
    await co.queue;
    return { data: JSON.stringify(co.books.d), rev: co.rev, session: publicSession(session), mustChange, server: this.name };
  }
  async login(conn, m) {
    const co = this.company(conn, m.id);
    if (!co.books.security()) { const s = { user: m.user || 'Owner', machine: conn.machine }; conn.sessions.set(co.id, s); return { session: s }; }
    const r = await this.verifyUser(co, conn, m.user, m.password || '');
    conn.sessions.set(co.id, r.session);
    return { session: publicSession(r.session), mustChange: r.mustChange };
  }
  async logout(conn, m) {
    const co = this.company(conn, m.id); const s = conn.sessions.get(co.id);
    if (co.books.security() && s && s.userId) await this.serverChange(co, () => co.books.recordLogin(s.user, true, conn.machine, 'logged out'));
    conn.sessions.set(co.id, { machine: conn.machine });
    for (const [vid, l] of co.locks) if (l.conn === conn) co.locks.delete(vid);
    return true;
  }
  async override(conn, m) {
    const co = this.company(conn, m.id); const s = conn.sessions.get(co.id);
    return this.serverChange(co, async () => {
      const b = co.books; b.session = s;
      try { const o = await b.overridePeriodLock(m.admin, m.password, m.reason, m.minutes); s.override = o; return o; }
      finally { b.session = null; }
    });
  }
  lock(conn, m) {
    const co = this.company(conn, m.id);
    const l = co.locks.get(m.voucherId);
    if (l && l.conn !== conn && this.conns.has(l.conn)) throw new ServerError('This voucher is being altered by ' + l.user + ' on ' + l.machine + ' (since ' + new Date(l.at).toLocaleTimeString() + ')', 'locked');
    const s = conn.sessions.get(co.id) || {};
    co.locks.set(m.voucherId, { conn, user: s.user || conn.machine, machine: conn.machine, at: new Date().toISOString() });
    return true;
  }
  op(conn, m) {
    const co = this.company(conn, m.id);
    const session = conn.sessions.get(co.id);
    if (!LK.MUTATORS.includes(m.method) || typeof LK.Books.prototype[m.method] !== 'function') throw new ServerError('Not allowed: ' + m.method);
    if (co.books.security() && !session.userId && m.method !== 'enableSecurity') throw new ServerError('Log in to this company first', 'login');
    return this.enqueue(co, async () => {
      const b = co.books;
      const base = co.rev;
      const serverNow = Date.now(); const t = Date.parse(m.now);
      const now = isNaN(t) || Math.abs(t - serverNow) > 10 * 60000 ? new Date(serverNow).toISOString() : m.now; // keep the client's time unless its clock is far off
      b.session = session; b.clock = () => now;
      b.voucherLocked = vid => { const l = vid && co.locks.get(vid); return l && l.conn !== conn && this.conns.has(l.conn) ? 'This voucher is being altered by ' + l.user + ' on ' + l.machine : null; };
      let value;
      try { value = await LK.Books.prototype[m.method].apply(b, m.args || []); }
      finally { b.clock = null; b.voucherLocked = null; if (b.session && b.session.override) session.override = b.session.override; b.session = null; }
      co.rev++;
      if (SERVER_ONLY.has(m.method)) this.broadcast(co, { event: 'resync', company: co.id, rev: co.rev }, conn);
      else this.broadcast(co, { event: 'op', company: co.id, rev: co.rev, method: m.method, args: m.args || [], now, session: publicSession(session) }, conn);
      this.persist(co);
      return { rev: co.rev, resync: base !== m.baseRev || now !== m.now, value: SERVER_ONLY.has(m.method) ? null : (value && value.id ? { id: value.id } : null) };
    });
  }
}
function publicSession(s) { if (!s) return null; const o = { user: s.user || '', userId: s.userId || null, machine: s.machine || '' }; if (s.override) o.override = s.override; return o; }
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
/** Find LedgerKey servers on the local network. Resolves to [{ name, host, address, port, version }]. */
function discover(timeoutMs) {
  return new Promise(resolve => {
    const found = new Map();
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('message', (msg, rinfo) => {
      try { const r = JSON.parse(String(msg)); if (r.app === 'LedgerKey') found.set(rinfo.address + ':' + r.port, Object.assign(r, { address: rinfo.address })); } catch (e) { /* ignore */ }
    });
    sock.on('error', () => { try { sock.close(); } catch (e) { /* ignore */ } resolve([]); });
    sock.bind(0, () => {
      try { sock.setBroadcast(true); } catch (e) { /* ignore */ }
      const msg = Buffer.from(DISCOVER_MSG);
      for (const addr of ['255.255.255.255', '127.0.0.1']) sock.send(msg, DISCOVERY_PORT, addr, () => {});
      for (const a of lanAddresses()) { const p = a.split('.'); p[3] = '255'; sock.send(msg, DISCOVERY_PORT, p.join('.'), () => {}); }
    });
    setTimeout(() => { try { sock.close(); } catch (e) { /* ignore */ } resolve(Array.from(found.values())); }, timeoutMs || 1500);
  });
}

module.exports = { LKServer, discover, DEFAULT_PORT, DISCOVERY_PORT };

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const dataDir = arg('--data') || path.join(os.homedir(), 'Documents', 'LedgerKey', 'Data');
  const s = new LKServer({ dataDir, port: Number(arg('--port') || DEFAULT_PORT), name: arg('--name') || undefined, log: m => console.log(m) });
  s.start().then(() => { console.log('Addresses: ' + lanAddresses().map(a => 'ws://' + a + ':' + s.port).join('  ')); }, e => { console.error(e.message); process.exit(1); });
  const bye = async () => { await s.stop(); process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}
