// Electron main process: window, company files on disk, file dialogs, printing.
const { app, BrowserWindow, Menu, ipcMain, dialog, shell, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');

const os = require('os');
const DEFAULT_DATA_DIR = path.join(app.getPath('documents'), 'LedgerKey', 'Data');
const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) { return {}; } }
function writeSettings(obj) { ensureDir(path.dirname(SETTINGS)); writeAtomic(SETTINGS, JSON.stringify(obj)); }
let DATA_DIR = process.env.LEDGERKEY_DATA_DIR || readSettings().dataDir || DEFAULT_DATA_DIR;
let win;
let server = null; // LAN server when this computer runs as the server

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
function companyFile(id) {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('Invalid company id');
  return path.join(DATA_DIR, id + '.lkc');
}
// Crash-safe write: the new content goes to a temp file that is flushed to disk, the previous file is kept as .bak,
// then the temp file replaces it. A power cut leaves either the old file, the new file, or the .bak to recover from.
function writeAtomic(file, content, opts) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, content, null, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (opts && opts.backup && fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* keep going */ } }
  fs.renameSync(tmp, file);
}
/** Reads a company file; if it is damaged (power cut, disk error) falls back to the .bak copy and says so. */
function readCompany(file) {
  const ok = t => { try { JSON.parse(t); return true; } catch (e) { return false; } };
  let text = null; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { text = null; }
  if (text !== null && ok(text)) return { text, recovered: false };
  for (const alt of [file + '.bak', file + '.tmp']) {
    try { const t = fs.readFileSync(alt, 'utf8'); if (ok(t)) { if (text !== null) fs.copyFileSync(file, file + '.damaged-' + Date.now()); fs.writeFileSync(file, t, 'utf8'); return { text: t, recovered: alt.endsWith('.bak') ? 'backup' : 'temp' }; } } catch (e) { /* next */ }
  }
  if (text === null) throw new Error('Company file not found');
  throw new Error('The company file is damaged and no backup copy could be read. Restore it from a backup (Alt+Y > Restore).');
}
function readText(file) {
  const buf = fs.readFileSync(file);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');       // Tally exports UTF-16 LE
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  return buf.toString('utf8');
}

function createWindow() {
  Menu.setApplicationMenu(null); // frees Ctrl+W, Ctrl+N, F5, F11, F12 etc. for the app's own shortcuts
  win = new BrowserWindow({
    width: 1366, height: 768, minWidth: 1024, minHeight: 640,
    title: 'LedgerKey', backgroundColor: '#fbfbf7', show: false, icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
}

const argv = process.argv.slice(1);
const argOf = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
if (argv.includes('--server')) {
  // Headless LAN server: LedgerKey.exe --server [--data <folder>] [--port 9050] [--name "Office"]
  app.whenReady().then(async () => {
    const { LKServer } = require('./server/lk-server.js');
    const s = new LKServer({ dataDir: argOf('--data') || DATA_DIR, port: Number(argOf('--port') || 9050), name: argOf('--name') || os.hostname(), log: m => console.log(m) });
    try { await s.start(); } catch (e) { console.error(e.message); app.exit(1); }
  });
  app.on('window-all-closed', e => e.preventDefault());
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    ensureDir(DATA_DIR); createWindow(); scheduleBackups();
    const st = readSettings();
    if (st.server && st.server.autoStart) { try { const { LKServer } = require('./server/lk-server.js'); server = new LKServer({ dataDir: DATA_DIR, port: st.server.port, name: st.server.name }); await server.start(); } catch (e) { server = null; } }
  });
  app.on('before-quit', () => { if (server) server.stop(); });
  app.on('window-all-closed', () => app.quit());
}

ipcMain.handle('store:list', () => {
  ensureDir(DATA_DIR);
  const out = [];
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (!f.endsWith('.lkc')) continue;
    try {
      const text = fs.readFileSync(path.join(DATA_DIR, f), 'utf8');
      const modified = fs.statSync(path.join(DATA_DIR, f)).mtime.toISOString();
      const d = JSON.parse(text);
      if (d.format === 'ledgerkey-encrypted') out.push({ id: f.slice(0, -4), name: d.name, fyStart: d.fyStart, encrypted: true, modified });
      else if (d.format === 'ledgerkey-group') out.push({ id: f.slice(0, -4), name: d.name, group: true, members: d.members, modified });
      else out.push({ id: f.slice(0, -4), name: d.company.name, fyStart: d.company.fyStart, security: !!(d.security && d.security.enabled), modified });
    } catch (e) { out.push({ id: f.slice(0, -4), name: f + ' (unreadable)', broken: true }); }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
});
ipcMain.handle('store:load', (e, id) => { const r = readCompany(companyFile(id)); if (r.recovered) logError({ kind: 'recovery', message: 'Company ' + id + ' recovered from its ' + r.recovered + ' copy' }, true); return r.text; });
ipcMain.handle('store:recovered', (e, id) => { try { readCompany(companyFile(id)); return false; } catch (err) { return err.message; } });
ipcMain.handle('store:save', (e, id, json) => { ensureDir(DATA_DIR); writeAtomic(companyFile(id), json, { backup: true }); return true; });
ipcMain.handle('store:remove', (e, id) => {
  const trash = path.join(DATA_DIR, 'Deleted'); ensureDir(trash);
  fs.renameSync(companyFile(id), path.join(trash, id + '-' + Date.now() + '.lkc'));
  return true;
});
ipcMain.handle('store:dataDir', () => DATA_DIR);
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (e, obj) => { const cur = readSettings(); writeSettings(Object.assign({}, obj, { dataDir: cur.dataDir, backup: cur.backup, server: cur.server })); return true; });

// ---------------------------------------------------------------- data path
ipcMain.handle('store:chooseDataDir', async (e, opts) => {
  const r = await dlg().showOpenDialog(win, { title: 'Choose the folder for company data', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return null;
  return setDataDir(r.filePaths[0], !!(opts && opts.copy));
});
function setDataDir(dir, copy) {
  if (server) throw new Error('Stop the server before changing the data path');
  ensureDir(dir);
  const copied = [];
  if (copy && path.resolve(dir) !== path.resolve(DATA_DIR) && fs.existsSync(DATA_DIR)) {
    for (const f of fs.readdirSync(DATA_DIR)) {
      if (!f.endsWith('.lkc')) continue;
      const to = path.join(dir, f);
      if (fs.existsSync(to)) continue; // never overwrite a company already in the new folder
      fs.copyFileSync(path.join(DATA_DIR, f), to); copied.push(f);
    }
  }
  DATA_DIR = dir;
  const st = readSettings(); st.dataDir = dir; writeSettings(st);
  return { dataDir: DATA_DIR, copied };
}
ipcMain.handle('store:resetDataDir', () => setDataDir(DEFAULT_DATA_DIR, false));

// ---------------------------------------------------------------- scheduled backups
function backupCfg() { return Object.assign({ enabled: false, folder: '', everyHours: 24, keep: 10, last: null, lastResult: '' }, readSettings().backup || {}); }
function stamp(d) { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()); }
function runBackup(cfg) {
  if (!cfg.folder) throw new Error('Choose the backup folder');
  const dest = path.join(cfg.folder, 'LedgerKey-Backup-' + stamp(new Date()));
  ensureDir(dest);
  let n = 0;
  for (const f of fs.readdirSync(DATA_DIR)) if (f.endsWith('.lkc')) { fs.copyFileSync(path.join(DATA_DIR, f), path.join(dest, f)); n++; } // encrypted companies stay encrypted
  const old = fs.readdirSync(cfg.folder).filter(f => /^LedgerKey-Backup-\d{8}-\d{4}/.test(f)).sort();
  while (old.length > Math.max(1, cfg.keep || 10)) { const f = old.shift(); fs.rmSync(path.join(cfg.folder, f), { recursive: true, force: true }); }
  const st = readSettings(); st.backup = Object.assign(backupCfg(), { last: new Date().toISOString(), lastResult: n + ' compan' + (n === 1 ? 'y' : 'ies') + ' to ' + dest });
  writeSettings(st);
  return st.backup;
}
let backupTimer = null;
function scheduleBackups() {
  if (backupTimer) clearInterval(backupTimer);
  backupTimer = setInterval(() => {
    const cfg = backupCfg();
    if (!cfg.enabled || !cfg.folder) return;
    if (cfg.last && Date.now() - Date.parse(cfg.last) < cfg.everyHours * 3600000) return;
    try { runBackup(cfg); } catch (e) { const st = readSettings(); st.backup = Object.assign(cfg, { lastResult: 'Failed: ' + e.message }); writeSettings(st); }
  }, 60000);
}
ipcMain.handle('backup:get', () => backupCfg());
ipcMain.handle('backup:set', (e, cfg) => {
  const cur = backupCfg();
  const next = Object.assign(cur, { enabled: !!cfg.enabled, folder: String(cfg.folder || cur.folder || ''), everyHours: Math.max(1, Math.min(720, Number(cfg.everyHours) || 24)), keep: Math.max(1, Math.min(365, Number(cfg.keep) || 10)) });
  const st = readSettings(); st.backup = next; writeSettings(st); scheduleBackups(); return next;
});
ipcMain.handle('backup:chooseFolder', async () => {
  const r = await dlg().showOpenDialog(win, { title: 'Folder for scheduled backups', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});
ipcMain.handle('backup:runNow', () => runBackup(backupCfg()));

// ---------------------------------------------------------------- server mode
ipcMain.handle('server:start', async (e, opts) => {
  if (server) return server.status();
  const { LKServer } = require('./server/lk-server.js');
  const st = readSettings();
  server = new LKServer({ dataDir: DATA_DIR, port: Number((opts && opts.port) || (st.server && st.server.port) || 9050), name: (opts && opts.name) || (st.server && st.server.name) || os.hostname() });
  try { await server.start(); } catch (err) { server = null; throw new Error(err.code === 'EADDRINUSE' ? 'The port is in use. Choose another port.' : err.message); }
  st.server = { port: server.port, name: server.name, autoStart: !!(opts && opts.autoStart) }; writeSettings(st);
  return server.status();
});
ipcMain.handle('server:stop', async () => { if (server) { await server.stop(); server = null; } const st = readSettings(); if (st.server) { st.server.autoStart = false; writeSettings(st); } return true; });
ipcMain.handle('server:status', () => (server ? server.status() : null));
ipcMain.handle('server:discover', async () => require('./server/lk-server.js').discover(1500));

// Automated tests set LEDGERKEY_E2E_DIR so save/open dialogs resolve without user input.
const E2E = process.env.LEDGERKEY_E2E_DIR;
const testDialog = { showSaveDialog: async (w, o) => ({ canceled: false, filePath: path.join(E2E, path.basename(o.defaultPath || 'out')) }),
  showOpenDialog: async (w, o) => ({ canceled: false, filePaths: [o.properties.includes('openDirectory') ? E2E : path.join(E2E, 'open-me' + (o.filters && o.filters[0] ? '.' + o.filters[0].extensions[0] : ''))] }) };
const dlg = () => (E2E ? testDialog : dialog);

ipcMain.handle('file:save', async (e, opts) => {
  const r = await dlg().showSaveDialog(win, { defaultPath: opts.defaultName, filters: opts.filters || [] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, opts.content, opts.encoding || 'utf8');
  return r.filePath;
});
ipcMain.handle('file:open', async (e, opts) => {
  const r = await dlg().showOpenDialog(win, { properties: ['openFile'], filters: opts.filters || [] });
  if (r.canceled || !r.filePaths.length) return null;
  return { name: path.basename(r.filePaths[0]), content: readText(r.filePaths[0]) };
});
ipcMain.handle('file:openImage', async (e, opts) => {
  const r = await dlg().showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'] }] });
  if (r.canceled || !r.filePaths.length) return null;
  const f = r.filePaths[0];
  const buf = fs.readFileSync(f);
  if (buf.length > 2 * 1024 * 1024) throw new Error('Image is larger than 2 MB');
  const ext = path.extname(f).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return { name: path.basename(f), dataUrl: 'data:image/' + ext + ';base64,' + buf.toString('base64') };
});
ipcMain.handle('file:saveToFolder', async (e, opts) => {
  const r = await dlg().showOpenDialog(win, { title: opts.title || 'Select folder', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return null;
  const p = path.join(r.filePaths[0], opts.fileName);
  fs.writeFileSync(p, opts.content, 'utf8');
  return p;
});
ipcMain.handle('print:pdf', async (e, opts) => {
  const r = await dlg().showSaveDialog(win, { defaultPath: opts.defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  const pdf = await win.webContents.printToPDF({ landscape: !!opts.landscape, printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
  fs.writeFileSync(r.filePath, pdf);
  return r.filePath;
});
ipcMain.handle('print:print', () => new Promise(res => win.webContents.print({ printBackground: true }, ok => res(ok))));
ipcMain.handle('app:quit', () => app.quit());
ipcMain.handle('app:zoom', (e, delta) => { const z = Math.min(2, Math.max(0.6, win.webContents.getZoomFactor() + delta)); win.webContents.setZoomFactor(delta === 0 ? 1 : z); return z; });
ipcMain.handle('app:openPath', (e, p) => shell.openPath(p));
// government portals only (GST, e-invoice, e-way bill, Udyam)
ipcMain.handle('app:openUrl', (e, url) => {
  let u; try { u = new URL(url); } catch (err) { throw new Error('Invalid address'); }
  if (u.protocol !== 'https:' || !/(^|\.)(gst\.gov\.in|ewaybillgst\.gov\.in|udyamregistration\.gov\.in|cbic\.gov\.in|incometax\.gov\.in|tdscpc\.gov\.in)$/.test(u.hostname)) throw new Error('Only government tax portals can be opened');
  return shell.openExternal(u.toString());
});
// sharing: WhatsApp links and the e-mail program
ipcMain.handle('app:openShare', (e, url) => {
  let u; try { u = new URL(url); } catch (err) { throw new Error('Invalid address'); }
  const ok = (u.protocol === 'https:' && /^(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)$/.test(u.hostname)) || u.protocol === 'mailto:' || (u.protocol === 'https:' && u.hostname === 'github.com' && u.pathname.startsWith('/MeetCoding/ledger-key'));
  if (!ok) throw new Error('Only WhatsApp, e-mail and LedgerKey release links can be opened');
  return shell.openExternal(u.toString());
});

// ---------------------------------------------------------------- e-mail (SMTP). The password is encrypted with the OS key store.
const MAIL = path.join(app.getPath('userData'), 'mail.json');
function readMail() { try { return JSON.parse(fs.readFileSync(MAIL, 'utf8')); } catch (e) { return {}; } }
function mailPassword(m) {
  if (!m.pass) return '';
  if (m.passEnc === 'os' && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(m.pass, 'base64'));
  return Buffer.from(m.pass, 'base64').toString('utf8');
}
ipcMain.handle('mail:get', () => { const m = readMail(); return { host: m.host || '', port: m.port || 587, secure: !!m.secure, user: m.user || '', from: m.from || '', hasPassword: !!m.pass, osEncrypted: m.passEnc === 'os' }; });
ipcMain.handle('mail:set', (e, cfg) => {
  const m = readMail();
  const out = { host: String(cfg.host || '').trim(), port: Math.round(+cfg.port || 587), secure: !!cfg.secure, user: String(cfg.user || '').trim(), from: String(cfg.from || '').trim() };
  if (!out.host) throw new Error('Enter the SMTP server (e.g. smtp.gmail.com)');
  if (cfg.pass !== undefined && cfg.pass !== null && cfg.pass !== '') {
    if (safeStorage.isEncryptionAvailable()) { out.pass = safeStorage.encryptString(String(cfg.pass)).toString('base64'); out.passEnc = 'os'; }
    else { out.pass = Buffer.from(String(cfg.pass)).toString('base64'); out.passEnc = 'plain'; }
  } else if (m.pass) { out.pass = m.pass; out.passEnc = m.passEnc; }
  ensureDir(path.dirname(MAIL)); writeAtomic(MAIL, JSON.stringify(out));
  return { ok: true, osEncrypted: out.passEnc === 'os' };
});
function transport() {
  const m = readMail(); if (!m.host) throw new Error('Set up e-mail first (Alt+M > E-mail Settings)');
  const nodemailer = require('nodemailer');
  return { t: nodemailer.createTransport({ host: m.host, port: m.port || 587, secure: !!m.secure, auth: m.user ? { user: m.user, pass: mailPassword(m) } : undefined, connectionTimeout: 15000 }), m };
}
ipcMain.handle('mail:test', async () => { const { t } = transport(); await t.verify(); return true; });
ipcMain.handle('mail:send', async (e, msg) => {
  const { t, m } = transport();
  const attachments = [];
  if (msg.attachPdf) {
    const pdf = await win.webContents.printToPDF({ landscape: !!msg.attachPdf.landscape, printBackground: true, pageSize: msg.attachPdf.pageSize || 'A4', margins: { marginType: 'default' } });
    attachments.push({ filename: String(msg.attachPdf.name || 'document.pdf').replace(/[\\/:*?"<>|]+/g, ' '), content: pdf, contentType: 'application/pdf' });
  }
  for (const a of msg.attachments || []) attachments.push({ filename: a.filename, content: Buffer.from(a.content, a.encoding || 'utf8') });
  const info = await t.sendMail({ from: m.from || m.user, to: msg.to, cc: msg.cc || undefined, subject: msg.subject, text: msg.text, attachments });
  return { messageId: info.messageId, accepted: info.accepted };
});

// ---------------------------------------------------------------- update check (GitHub releases); nothing is downloaded or installed
ipcMain.handle('app:checkUpdate', async () => {
  const r = await net.fetch('https://api.github.com/repos/MeetCoding/ledger-key/releases/latest', { headers: { 'User-Agent': 'LedgerKey/' + app.getVersion(), Accept: 'application/vnd.github+json' } });
  if (r.status === 404) return { current: app.getVersion(), latest: null, newer: false, note: 'No published release yet' };
  if (!r.ok) throw new Error('Update check failed (HTTP ' + r.status + ')');
  const j = await r.json(); const latest = String(j.tag_name || '').replace(/^v/, '');
  const cmp = (a, b) => { const x = a.split(/[.-]/).map(n => parseInt(n, 10) || 0), y = b.split(/[.-]/).map(n => parseInt(n, 10) || 0); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  return { current: app.getVersion(), latest, newer: !!latest && cmp(latest, app.getVersion()) > 0, url: j.html_url, notes: String(j.body || '').slice(0, 2000), published: j.published_at };
});

// ---------------------------------------------------------------- opt-in error log (stays on this computer)
const ERRLOG = path.join(app.getPath('userData'), 'error-log.txt');
function logError(x, force) {
  if (!force && !readSettings().errorLog) return false;
  try { ensureDir(path.dirname(ERRLOG)); fs.appendFileSync(ERRLOG, new Date().toISOString() + '  ' + app.getVersion() + '  ' + (x.kind || 'error') + '  ' + String(x.message || '').slice(0, 500) + (x.stack ? '\n    ' + String(x.stack).split('\n').slice(0, 6).join('\n    ') : '') + '\n'); } catch (e) { return false; }
  return true;
}
process.on('uncaughtException', err => { logError({ kind: 'main', message: err.message, stack: err.stack }); });
ipcMain.handle('app:logError', (e, x) => logError(x || {}));
ipcMain.handle('app:errorLog', (e, act) => { if (act === 'clear') { try { fs.unlinkSync(ERRLOG); } catch (err) { /* none */ } return ''; } try { return fs.readFileSync(ERRLOG, 'utf8'); } catch (err) { return ''; } });

ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch, dataDir: DATA_DIR, machine: os.hostname(), osUser: os.userInfo().username }));
