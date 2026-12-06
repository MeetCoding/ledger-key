// Electron main process: window, company files on disk, file dialogs, printing.
const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(app.getPath('documents'), 'LedgerKey', 'Data');
const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
let win;

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
function companyFile(id) {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('Invalid company id');
  return path.join(DATA_DIR, id + '.lkc');
}
function writeAtomic(file, content) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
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

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { ensureDir(DATA_DIR); createWindow(); });
  app.on('window-all-closed', () => app.quit());
}

ipcMain.handle('store:list', () => {
  ensureDir(DATA_DIR);
  const out = [];
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (!f.endsWith('.lkc')) continue;
    try {
      const d = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      out.push({ id: f.slice(0, -4), name: d.company.name, fyStart: d.company.fyStart, modified: fs.statSync(path.join(DATA_DIR, f)).mtime.toISOString() });
    } catch (e) { out.push({ id: f.slice(0, -4), name: f + ' (unreadable)', broken: true }); }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
});
ipcMain.handle('store:load', (e, id) => fs.readFileSync(companyFile(id), 'utf8'));
ipcMain.handle('store:save', (e, id, json) => { ensureDir(DATA_DIR); writeAtomic(companyFile(id), json); return true; });
ipcMain.handle('store:remove', (e, id) => {
  const trash = path.join(DATA_DIR, 'Deleted'); ensureDir(trash);
  fs.renameSync(companyFile(id), path.join(trash, id + '-' + Date.now() + '.lkc'));
  return true;
});
ipcMain.handle('store:dataDir', () => DATA_DIR);
ipcMain.handle('settings:get', () => { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) { return {}; } });
ipcMain.handle('settings:set', (e, obj) => { ensureDir(path.dirname(SETTINGS)); writeAtomic(SETTINGS, JSON.stringify(obj)); return true; });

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
ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch, dataDir: DATA_DIR }));
