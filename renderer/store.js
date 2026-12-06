/* Storage: Electron host (files in Documents/LedgerKey/Data) or browser localStorage fallback (used by tests). */
(function () {
  'use strict';
  const host = window.lkHost;

  const browserStore = {
    kind: 'browser',
    async list() {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k.startsWith('lk:company:')) continue;
        try {
          const d = JSON.parse(localStorage.getItem(k));
          if (d.format === 'ledgerkey-encrypted') out.push({ id: k.slice(11), name: d.name, fyStart: d.fyStart, encrypted: true });
          else if (d.format === 'ledgerkey-group') out.push({ id: k.slice(11), name: d.name, group: true, members: d.members });
          else out.push({ id: k.slice(11), name: d.company.name, fyStart: d.company.fyStart, security: !!(d.security && d.security.enabled) });
        } catch (e) { /* skip */ }
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
    async load(id) { const s = localStorage.getItem('lk:company:' + id); if (!s) throw new Error('Company not found'); return s; },
    async save(id, json) { localStorage.setItem('lk:company:' + id, json); return true; },
    async remove(id) { localStorage.removeItem('lk:company:' + id); return true; },
    async dataDir() { return 'Browser storage'; },
    async getSettings() { try { return JSON.parse(localStorage.getItem('lk:settings') || '{}'); } catch (e) { return {}; } },
    async setSettings(o) { localStorage.setItem('lk:settings', JSON.stringify(o)); return true; },
    async saveFile(opts) {
      const blob = new Blob([opts.content], { type: 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = opts.defaultName; a.click();
      window.__lastSaved = opts; // inspected by e2e tests
      return opts.defaultName;
    },
    async saveToFolder(opts) { return this.saveFile({ defaultName: opts.fileName, content: opts.content }); },
    async openFile(opts) {
      if (window.__nextOpenFile) { const f = window.__nextOpenFile; window.__nextOpenFile = null; return f; } // e2e hook
      return new Promise(res => {
        const inp = document.createElement('input'); inp.type = 'file';
        if (opts.filters && opts.filters[0]) inp.accept = opts.filters[0].extensions.map(e => '.' + e).join(',');
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return res(null); res({ name: f.name, content: await f.text() }); };
        inp.click();
      });
    },
    async openImage() {
      if (window.__nextImage) { const f = window.__nextImage; window.__nextImage = null; return f; } // e2e hook
      return new Promise(res => {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res({ name: f.name, dataUrl: r.result }); r.readAsDataURL(f); };
        inp.click();
      });
    },
    async printPdf() { window.print(); return 'print'; },
    async print() { window.print(); return true; },
    async quit() { window.__quit = true; return true; },
    async zoom(d) { const z = Math.min(2, Math.max(0.6, (parseFloat(document.body.style.zoom) || 1) + d)); document.body.style.zoom = d === 0 ? 1 : z; return z; },
    async openPath() { return ''; },
    async openUrl(u) { window.__openedUrl = u; try { window.open(u, '_blank', 'noopener'); } catch (e) { /* ignore */ } return true; },
    async openShare(u) { window.__openedShare = u; return true; },
    async mailGet() { const m = JSON.parse(localStorage.getItem('lk.mail') || '{}'); return { host: m.host || '', port: m.port || 587, secure: !!m.secure, user: m.user || '', from: m.from || '', hasPassword: !!m.pass, osEncrypted: false }; },
    async mailSet(cfg) { if (!String(cfg.host || '').trim()) throw new Error('Enter the SMTP server (e.g. smtp.gmail.com)'); const m = JSON.parse(localStorage.getItem('lk.mail') || '{}'); localStorage.setItem('lk.mail', JSON.stringify(Object.assign({}, cfg, { pass: cfg.pass ? 'set' : m.pass }))); return { ok: true, osEncrypted: false }; },
    async mailTest() { if (!JSON.parse(localStorage.getItem('lk.mail') || '{}').host) throw new Error('Set up e-mail first (Alt+M > E-mail Settings)'); return true; },
    async mailSend(msg) { if (!JSON.parse(localStorage.getItem('lk.mail') || '{}').host) throw new Error('Set up e-mail first (Alt+M > E-mail Settings)'); (window.__sentMail = window.__sentMail || []).push(msg); return { messageId: '<test-' + window.__sentMail.length + '@ledgerkey>', accepted: [msg.to] }; },
    async checkUpdate() { return window.__updateInfo || { current: '1.0.1', latest: null, newer: false, note: 'Browser build: no update check' }; },
    async logError(x) { (window.__errorLog = window.__errorLog || []).push(x); return true; },
    async errorLog(act) { if (act === 'clear') window.__errorLog = []; return (window.__errorLog || []).map(x => x.kind + '  ' + x.message).join('\n'); },
    async info() { return { version: '1.0.1', electron: '-', chrome: navigator.userAgent, platform: navigator.platform, arch: '', dataDir: 'Browser storage', machine: window.__machine || 'Browser' }; }
  };

  function desktopStore() {
    const s = { kind: 'desktop' };
    ['list', 'load', 'save', 'remove', 'dataDir', 'getSettings', 'setSettings', 'saveFile', 'openFile', 'openImage', 'saveToFolder', 'printPdf', 'print', 'quit', 'zoom', 'openPath', 'info',
      'chooseDataDir', 'resetDataDir', 'backupGet', 'backupSet', 'backupChooseFolder', 'backupRunNow', 'serverStart', 'serverStop', 'serverStatus', 'serverDiscover', 'openUrl',
      'openShare', 'mailGet', 'mailSet', 'mailTest', 'mailSend', 'checkUpdate', 'logError', 'errorLog']
      .forEach(k => { s[k] = (...a) => Promise.resolve(host[k](...a)).catch(e => { throw new Error(String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }); });
    return s;
  }
  window.Store = host ? desktopStore() : browserStore;
})();
