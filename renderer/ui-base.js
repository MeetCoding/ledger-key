/* UI foundation: DOM helpers, keymap, overlays (dialogs, pickers), list panel, calculator, top menu, chrome, App. */
'use strict';

// ------------------------------------------------------------------ helpers
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $ = sel => document.querySelector(sel);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Label with its mnemonic letter highlighted. */
function mnLabel(label, mn) {
  const tx = typeof I18n !== 'undefined' && I18n.lang !== 'en' ? I18n.tr(label) : label;
  if (tx !== label) return h('span', null, tx, mn ? h('span', { class: 'mn-key', 'data-notr': true }, mn) : null); // translated: show the key letter after the label
  if (!mn) return document.createTextNode(label);
  const i = label.toLowerCase().indexOf(mn.toLowerCase());
  if (i < 0) return document.createTextNode(label);
  return h('span', null, label.slice(0, i), h('u', null, label[i]), label.slice(i + 1));
}
const fmtA = (p, blankZero) => LK.fmtAmount(p, { blankZero: blankZero !== false });

/** Normalised key name: "Ctrl+Alt+F1", "Alt+K", "F2", "Enter", "Shift+Tab", "Y" */
function keyName(e) {
  let k = e.key;
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code) && (e.ctrlKey || e.altKey)) k = e.code.slice(5);
  else if (k === ' ') k = 'Space';
  else if (k && k.length === 1) k = k.toUpperCase();
  if (k === 'Esc') k = 'Escape';
  const mods = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey && (k.length > 1 || e.ctrlKey || e.altKey)) mods.push('Shift');
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(k)) return k;
  return mods.concat(k).join('+');
}

// ------------------------------------------------------------------ toast
const Toast = {
  t: null,
  show(msg, err) {
    const el = $('#toast');
    el.textContent = msg; el.className = err ? 'err' : '';
    clearTimeout(this.t); this.t = setTimeout(() => el.classList.add('hidden'), err ? 4200 : 2600);
  }
};

// ------------------------------------------------------------------ overlays
const Overlay = {
  stack: [],
  top() { return this.stack[this.stack.length - 1]; },
  push(o) { this.stack.push(o); $('#overlays').appendChild(o.el); if (o.focus) o.focus(); },
  pop(o) {
    const i = this.stack.lastIndexOf(o || this.top()); if (i < 0) return;
    const [x] = this.stack.splice(i, 1); x.el.remove();
    if (!this.stack.length) App.focusTop(); else if (this.top().focus) this.top().focus();
  }
};

const Dialog = {
  confirm(message, title, opts) {
    opts = opts || {};
    return new Promise(res => {
      const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog' }, h('div', { class: 'd-title', text: title || 'Accept?' }),
        h('div', { class: 'd-body', text: message }),
        h('div', { class: 'd-keys' }, h('span', null, h('b', null, 'Y'), opts.yes || 'Yes'), h('span', null, h('b', null, 'N'), opts.no || 'No')))) };
      o.onKey = k => {
        if (k === 'Y' || k === 'Enter' || k === 'Ctrl+A') { Overlay.pop(o); res(true); return true; }
        if (k === 'N' || k === 'Escape') { Overlay.pop(o); res(false); return true; }
        return true;
      };
      o.el.addEventListener('mousedown', e => { if (e.target === o.el) { Overlay.pop(o); res(false); } });
      Overlay.push(o);
    });
  },
  alert(message, title) {
    return new Promise(res => {
      const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog' }, h('div', { class: 'd-title', text: title || 'Information' }),
        h('div', { class: 'd-body', text: message }), h('div', { class: 'd-keys' }, h('span', null, h('b', null, 'Enter'), ' OK')))) };
      o.onKey = k => { if (k === 'Enter' || k === 'Escape' || k === 'Space') { Overlay.pop(o); res(); } return true; };
      o.el.addEventListener('mousedown', () => { Overlay.pop(o); res(); });
      Overlay.push(o);
    });
  },
  /** Small form: fields [{key,label,type:'date'|'text',value}]. Resolves values (dates parsed to ISO) or null. */
  prompt(title, fields, opts) {
    opts = opts || {};
    return new Promise(res => {
      const inputs = fields.map(f => h('input', { class: 'finput', type: f.type === 'password' ? 'password' : 'text', value: f.type === 'date' ? LK.fmtDateLong(f.value) : (f.value || ''), autocomplete: 'off', spellcheck: 'false', dataset: { key: f.key } }));
      const body = h('div', { class: 'd-body' }, opts.note ? h('div', { class: 'd-note', text: opts.note }) : null,
        fields.map((f, i) => h('div', { class: 'frow' }, h('label', { text: f.label }), h('div', { class: 'fval' }, inputs[i]))));
      const o = { el: h('div', { class: 'ov dim' }, h('div', { class: 'dialog' }, h('div', { class: 'd-title', text: title }), body,
        h('div', { class: 'd-keys' }, h('span', null, h('b', null, 'Enter'), ' Accept'), h('span', null, h('b', null, 'Esc'), ' Cancel')))) };
      let idx = 0;
      const parse = i => {
        const f = fields[i]; const v = inputs[i].value;
        if (f.type === 'date') {
          if (!v.trim() && f.optional) return '';
          const d = LK.parseDate(v, f.value || App.date(), App.books ? { start: App.books.fyStart(f.value || App.date()) } : null);
          if (!d) { Toast.show('Invalid date: ' + v, true); return undefined; }
          inputs[i].value = LK.fmtDateLong(d); return d;
        }
        if (f.required && !v.trim()) { Toast.show(f.label + ' cannot be empty', true); return undefined; }
        return v;
      };
      o.focus = () => { inputs[idx].focus(); inputs[idx].select(); };
      o.onKey = k => {
        if (k === 'Escape') { Overlay.pop(o); res(null); return true; }
        if (k === 'Enter' || k === 'Tab') {
          if (parse(idx) === undefined) return true;
          if (idx < fields.length - 1) { idx++; o.focus(); return true; }
          const out = {};
          for (let i = 0; i < fields.length; i++) { const v = parse(i); if (v === undefined) { idx = i; o.focus(); return true; } out[fields[i].key] = v; }
          Overlay.pop(o); res(out); return true;
        }
        if (k === 'Shift+Tab' && idx > 0) { idx--; o.focus(); return true; }
        return false;
      };
      Overlay.push(o);
    });
  },
  date(title, value) { return this.prompt(title || 'Change Date', [{ key: 'date', label: 'Date', type: 'date', value }]).then(r => r && r.date); },
  period(from, to) {
    return this.prompt('Change Period', [{ key: 'from', label: 'From', type: 'date', value: from }, { key: 'to', label: 'To', type: 'date', value: to }])
      .then(r => { if (r && r.from > r.to) { Toast.show('"From" date is after "To" date', true); return null; } return r; });
  }
};

/** Picker: a list overlay. mode 'menu' (mnemonic letters act immediately) or 'filter' (type to filter). */
function pick(opts) {
  return new Promise(res => {
    const items = opts.items;
    const filterMode = opts.mode === 'filter';
    let filter = '', vis = [], sel = 0;
    const input = filterMode ? h('input', { class: 'p-filter', placeholder: opts.placeholder || 'Type to search', autocomplete: 'off', spellcheck: 'false' }) : null;
    const list = h('div', { class: 'p-items' });
    const box = h('div', { class: 'picker' + (opts.anchor ? '' : ' center') }, h('div', { class: 'p-title' }, h('span', { text: opts.title }), opts.titleRight ? h('span', { text: opts.titleRight }) : null), input, list);
    if (opts.width) box.style.width = opts.width + 'px';
    if (opts.anchor) { const r = opts.anchor.getBoundingClientRect(); box.style.left = r.left + 'px'; box.style.top = r.bottom + 'px'; }
    const o = { el: h('div', { class: 'ov' + (opts.anchor ? '' : ' dim') }, box) };
    const selectable = it => !it.sect && !it.off;
    function compute() {
      const f = LK.norm(filter);
      if (!f) vis = items.slice();
      else {
        const starts = [], contains = [];
        for (const it of items) {
          if (it.sect) continue;
          const l = LK.norm(it.label + ' ' + (it.keywords || ''));
          if (l.startsWith(f) || l.split(/[\s(/&-]+/).some(w => w.startsWith(f))) starts.push(it); else if (l.includes(f)) contains.push(it);
        }
        vis = starts.concat(contains);
      }
      sel = vis.findIndex(selectable);
      if (opts.selected !== undefined && !filter) { const i = vis.findIndex(it => it.value === opts.selected); if (i >= 0) sel = i; }
    }
    function render() {
      list.innerHTML = '';
      if (!vis.some(selectable)) list.appendChild(h('div', { class: 'p-empty', text: opts.emptyText || 'No matching items' }));
      vis.forEach((it, i) => {
        if (it.sect) { list.appendChild(h('div', { class: 'p-sect', text: it.sect })); return; }
        const row = h('div', { class: 'p-item' + (i === sel ? ' sel' : '') + (it.off ? ' disabled' : ''), onmousedown: e => { e.preventDefault(); if (!it.off) { sel = i; done(); } } },
          h('span', null, mnLabel(it.label, filterMode ? null : it.mn)), it.hint ? h('span', { class: 'hint', text: it.hint }) : null);
        list.appendChild(row);
      });
      const s = list.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
    }
    function move(d) {
      if (!vis.length) return;
      let i = sel, guard = 0;
      do { i = (i + d + vis.length) % vis.length; guard++; } while (!selectable(vis[i]) && guard <= vis.length);
      if (selectable(vis[i])) sel = i; render();
    }
    function done() { const it = vis[sel]; if (!it || !selectable(it)) return; Overlay.pop(o); res(it); }
    o.focus = () => { if (input) input.focus(); };
    o.onKey = (k, e) => {
      if (k === 'Escape') { Overlay.pop(o); res(null); return true; }
      if (k === 'ArrowDown' || k === 'Tab') { move(1); return true; }
      if (k === 'ArrowUp' || k === 'Shift+Tab') { move(-1); return true; }
      if (k === 'PageDown') { move(10); return true; }
      if (k === 'PageUp') { move(-10); return true; }
      if (k === 'Enter') { done(); return true; }
      if (!filterMode && k.length === 1) {
        const it = items.find(x => !x.sect && !x.off && x.mn && x.mn.toUpperCase() === k);
        if (it) { Overlay.pop(o); res(it); }
        return true;
      }
      if (opts.extraKeys && opts.extraKeys[k]) { Overlay.pop(o); res({ extra: k }); return true; }
      return false;
    };
    if (input) input.addEventListener('input', () => { filter = input.value; compute(); render(); });
    o.el.addEventListener('mousedown', e => { if (e.target === o.el) { Overlay.pop(o); res(null); } });
    compute(); render();
    Overlay.push(o);
  });
}

// ------------------------------------------------------------------ list panel used during entry
class ListPanel {
  constructor() {
    this.el = h('div', { class: 'listpanel hidden' });
    this.items = []; this.vis = []; this.sel = 0; this.open = false;
  }
  show(cfg) {
    this.cfg = cfg; this.items = cfg.items; this.open = true;
    this.el.classList.remove('hidden');
    this.setFilter(cfg.filter || '', cfg.selectLabel);
  }
  hide() { this.open = false; this.el.classList.add('hidden'); }
  setFilter(text, selectLabel) {
    const f = LK.norm(text);
    if (!f) this.vis = this.items.slice();
    else {
      const starts = [], contains = [];
      for (const it of this.items) {
        if (it.eol || it.sect) continue;
        const l = LK.norm(it.label + (it.alias ? ' ' + it.alias : ''));
        if (l.startsWith(f) || l.split(/[\s(/&.-]+/).some(w => w.startsWith(f))) starts.push(it); else if (l.includes(f)) contains.push(it);
      }
      this.vis = starts.concat(contains);
    }
    this.sel = this.vis.findIndex(it => !it.sect);
    if (selectLabel) { const i = this.vis.findIndex(it => !it.sect && LK.norm(it.label) === LK.norm(selectLabel)); if (i >= 0) this.sel = i; }
    this.render();
  }
  render() {
    const c = this.cfg;
    this.el.innerHTML = '';
    this.el.appendChild(h('div', { class: 'lp-title', text: c.title }));
    if (c.onCreate) this.el.appendChild(h('div', { class: 'lp-create' }, h('b', null, 'Alt+C'), ' Create ', c.createLabel || ''));
    const box = h('div', { class: 'lp-items' });
    if (!this.vis.some(it => !it.sect)) box.appendChild(h('div', { class: 'lp-empty', text: 'No match. ' + (c.onCreate ? 'Press Alt+C to create.' : '') }));
    this.vis.forEach((it, i) => {
      if (it.sect) { box.appendChild(h('div', { class: 'lp-sect', text: it.sect })); return; }
      box.appendChild(h('div', { class: 'lp-item' + (i === this.sel ? ' sel' : '') + (it.eol ? ' eol' : ''), onmousedown: e => { e.preventDefault(); this.sel = i; if (c.onClickPick) c.onClickPick(it); } },
        h('span', { text: it.label }), it.sub ? h('span', { class: 'sub', text: it.sub }) : null));
    });
    this.el.appendChild(box);
    const s = box.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
  }
  move(d) {
    if (!this.vis.length) return;
    let i = this.sel, g = 0;
    do { i = Math.min(this.vis.length - 1, Math.max(0, i + d)); g++; if (!this.vis[i].sect) break; if (i === 0 || i === this.vis.length - 1) d = -d; } while (g < 50);
    if (!this.vis[i].sect) this.sel = i;
    this.render();
  }
  current() { return this.vis[this.sel] && !this.vis[this.sel].sect ? this.vis[this.sel] : null; }
  /** Resolve what Enter should pick for the typed text. */
  resolve(text) {
    const n = LK.norm(text);
    if (n) { const exact = this.items.find(it => !it.sect && !it.eol && (LK.norm(it.label) === n || (it.alias && LK.norm(it.alias) === n))); if (exact) return exact; }
    return this.current();
  }
}

// ------------------------------------------------------------------ calculator panel (Ctrl+N)
const Calc = {
  lines: [],
  isOpen() { return !$('#calc').classList.contains('hidden'); },
  isFocused() { return document.activeElement === $('#calc-input'); },
  toggle() { if (this.isOpen() && this.isFocused()) this.close(); else this.open(); },
  open() { $('#calc').classList.remove('hidden'); $('#calc-input').focus(); },
  close() { $('#calc').classList.add('hidden'); App.focusTop(); },
  onKey(k) {
    const inp = $('#calc-input');
    if (k === 'Enter') {
      const expr = inp.value.trim(); if (!expr) return true;
      const v = LK.evalExpr(expr);
      this.lines.push(expr + ' = ' + (v === null ? 'invalid' : LK.fmtAmount(Math.round(v * 100))));
      this.lines = this.lines.slice(-5);
      $('#calc-history').textContent = this.lines.join('\n');
      inp.value = v === null ? expr : String(Math.round(v * 100) / 100);
      inp.select();
      return true;
    }
    if (k === 'Escape' || k === 'Ctrl+N') { this.close(); return true; }
    return false;
  }
};

// ------------------------------------------------------------------ top menu
const TopMenu = {
  defs: [
    { mn: 'K', label: 'Company', key: 'Alt+K' }, { mn: 'Y', label: 'Data', key: 'Alt+Y' }, { mn: 'Z', label: 'Exchange', key: 'Alt+Z' },
    { mn: 'G', label: 'Go To', key: 'Alt+G' }, { mn: 'O', label: 'Import', key: 'Alt+O' }, { mn: 'E', label: 'Export', key: 'Alt+E' },
    { mn: 'M', label: 'Share', key: 'Alt+M' }, { mn: 'P', label: 'Print', key: 'Alt+P' }, { mn: 'F1', label: 'Help', key: 'F1' }
  ],
  render() {
    const bar = $('#topmenu'); bar.innerHTML = '';
    for (const d of this.defs) {
      const el = h('div', { class: 'tm-item', dataset: { key: d.key }, onmousedown: e => { e.preventDefault(); this.open(d.key); } }, h('b', null, d.mn + ':'), d.label);
      bar.appendChild(el);
    }
  },
  async open(key) {
    if (key === 'Alt+G') return GoTo.open(false);
    const items = Menus[key] ? Menus[key]() : [];
    const anchor = document.querySelector('.tm-item[data-key="' + key + '"]');
    anchor && anchor.classList.add('open');
    const d = this.defs.find(x => x.key === key);
    const it = await pick({ title: d.label, items, anchor, width: 300 });
    anchor && anchor.classList.remove('open');
    if (it && it.run) it.run();
  }
};
const Menus = {}; // filled in ui-screens.js

// ------------------------------------------------------------------ base screen
class Screen {
  constructor(title) { this.title = title; this.el = h('div', { class: 'screen' }); this.mounted = false; }
  mount() {}
  show() {}
  focus() {}
  onKey() { return false; }
  buttons() { return []; }
  bottom() { return []; }
  configure() { return null; }   // F12 handler, if any
  escape() { App.pop(); }
  printInfo() { return { title: this.title, sub: '' }; }
}

// ------------------------------------------------------------------ App
const App = {
  stack: [], loaded: [], co: null, settings: { recent: [], lastCompanies: [] },
  get books() { return this.co ? this.co.books : null; },
  date() { return this.co ? this.co.date : LK.todayISO(); },
  period() { return this.co ? this.co.period : { from: LK.todayISO(), to: LK.todayISO() }; },

  top() { return this.stack[this.stack.length - 1]; },
  push(s) {
    if (s && s instanceof ReportScreen && this.books && !this.books.can('view', 'report', Security.reportTargets(s.title))) { Toast.show('Access denied: your role cannot view ' + s.title, true); return; }
    const prev = this.top(); if (prev) prev.el.remove();
    this.stack.push(s); this.showTop();
  },
  pop() {
    if (this.stack.length <= 1) { this.quitPrompt(); return; }
    const s = this.stack.pop(); s.el.remove(); if (s.destroy) s.destroy();
    this.showTop();
  },
  replace(s) { const old = this.stack.pop(); if (old) { old.el.remove(); if (old.destroy) old.destroy(); } this.stack.push(s); this.showTop(); },
  reset(s) { for (const x of this.stack) { x.el.remove(); if (x.destroy) x.destroy(); } this.stack = [s]; this.showTop(); },
  popTo(pred) { while (this.stack.length > 1 && !pred(this.top())) { const s = this.stack.pop(); s.el.remove(); if (s.destroy) s.destroy(); } this.showTop(); },
  showTop() {
    const s = this.top(); if (!s) return;
    $('#work').appendChild(s.el);
    if (!s.mounted) { s.mounted = true; s.mount(); }
    s.show();
    this.chrome();
    s.focus();
  },
  focusTop() { const s = this.top(); if (s) s.focus(); },
  async quitPrompt() {
    if (await Dialog.confirm('Quit LedgerKey?', 'Quit?')) Store.quit();
  },

  // ----- chrome (title bar, crumb, right bar, bottom bar)
  globalButtons() {
    const co = !!this.co;
    return [
      { key: 'F3', label: 'Company', run: () => Actions.switchCompany(), off: !co },
      { key: 'F11', label: 'Features', run: () => Actions.features(), off: !co },
      { key: 'F12', label: 'Configure', run: () => { const s = this.top(); const c = s && s.configure(); if (c) c(); else Toast.show('Nothing to configure on this screen'); }, off: !(this.top() && this.top().configure()) }
    ];
  },
  allButtons() {
    const s = this.top();
    const own = s ? s.buttons() : [];
    const g = this.globalButtons().filter(b => !own.some(o => o.key === b.key));
    return own.concat(g);
  },
  chrome() {
    const s = this.top();
    $('#crumb-title').textContent = s ? s.title : '';
    $('#crumb-company').textContent = this.co ? this.co.books.company.name : '';
    const sess = this.co && this.co.books.session;
    const who = this.co ? [this.co.group ? 'Group company' : '', this.co.vk ? 'Encrypted' : '', sess && sess.userId ? 'User: ' + sess.user : '',
      this.co.remote ? 'Server: ' + (this.remote && this.remote.server ? this.remote.server.name : '?') : ''].filter(Boolean).join(' · ') : (this.remote ? 'Server: ' + (this.remote.server ? this.remote.server.name : '') : '');
    $('#tb-company').textContent = (this.co ? this.co.books.company.name : 'No company loaded') + (who ? '  ·  ' + who : '');
    $('#tb-date').textContent = this.co ? 'Current Date: ' + LK.weekday(this.co.date) + ', ' + LK.fmtDateLong(this.co.date) : '';
    // right bar: fixed F-key slots like Tally, then other keys, then F11/F12
    const btns = this.allButtons();
    const rb = $('#rightbar'); rb.innerHTML = '';
    const mk = b => h('div', { class: 'rb-btn' + (b.off ? ' off' : ''), title: b.title || '', onmousedown: e => { e.preventDefault(); if (!b.off) b.run(); } }, h('b', null, b.key + ':'), b.label || '');
    const used = new Set();
    for (const slot of ['F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10']) {
      const b = btns.find(x => x.key === slot);
      if (b) { rb.appendChild(mk(b)); used.add(b); } else rb.appendChild(mk({ key: slot, label: '', off: true }));
    }
    for (const b of btns) if (!used.has(b) && b.key !== 'F11' && b.key !== 'F12' && !b.hidden) { rb.appendChild(mk(b)); used.add(b); }
    rb.appendChild(h('div', { class: 'rb-gap' }));
    for (const slot of ['F11', 'F12']) { const b = btns.find(x => x.key === slot); rb.appendChild(mk(b || { key: slot, label: '', off: true })); }
    // bottom bar
    const bb = $('#bottombar'); bb.innerHTML = '';
    const bottom = [{ key: 'Q', label: 'Quit', run: () => { const t = this.top(); if (t) t.escape(); } }].concat(s ? s.bottom() : []);
    for (const b of bottom) bb.appendChild(h('div', { class: 'bb-btn' + (b.off ? ' off' : ''), onmousedown: e => { e.preventDefault(); if (!b.off) b.run(); } }, h('b', null, b.key + ':'), b.label));
  },
  findKey(k) {
    const s = this.top();
    const all = this.allButtons().concat(s ? s.bottom().filter(b => b.key.length > 1) : []);
    return all.find(b => b.key === k);
  },

  // ----- company runtime
  async loadSettings() { this.settings = Object.assign({ recent: [], lastCompanies: [] }, await Store.getSettings()); },
  saveSettings() { Store.setSettings(this.settings); },
  setCompany(entry) {
    this.co = entry;
    this.settings.lastCompanies = this.loaded.map(x => x.id);
    this.settings.current = entry ? entry.id : null;
    this.saveSettings();
  },
  /** Open a company: local file (plain or encrypted), group company, or a company on the LAN server. Asks for passwords as needed. */
  async openCompany(id, opts) {
    opts = opts || {};
    let entry = this.loaded.find(x => x.id === id);
    if (!entry) {
      entry = this.remote ? await Security.openRemote(id, opts) : await Security.openLocal(id, opts);
      if (!entry) return null;
      const books = entry.books;
      books.session = Object.assign({ machine: this.machine }, books.session || {});
      const today = LK.todayISO();
      entry.date = today >= books.company.booksFrom ? today : books.company.booksFrom;
      entry.period = this.fyPeriod(books, entry.date); entry.lastType = null;
      this.loaded.push(entry);
      if (!entry.remote && !entry.group && books.security()) { const ok = await Security.loginLocal(entry, opts); if (!ok) { this.loaded = this.loaded.filter(x => x !== entry); return null; } }
    }
    this.setCompany(entry);
    if (!opts.keepStack) this.reset(new GatewayScreen());
    else this.chrome();
    return entry;
  },
  fyPeriod(books, date) {
    let from = books.fyStart(date); if (from < books.company.booksFrom) from = books.company.booksFrom;
    return { from, to: books.fyEnd(date) };
  },
  shutCompany() {
    if (!this.co) return;
    const name = this.co.books.company.name;
    if (this.co.remote) this.co.remote.client.closeCompany(this.co.remote.id);
    else if (this.co.books.security() && !this.co.group) { this.co.books.logout(); this.persist(); }
    this.loaded = this.loaded.filter(x => x !== this.co);
    this.setCompany(this.loaded[0] || null);
    if (this.co) this.reset(new GatewayScreen()); else this.reset(new StartScreen());
    Toast.show('Company shut: ' + name);
  },
  setDate(d) { if (!this.co) return; this.co.date = d; this.chrome(); },
  setPeriod(p) { if (!this.co) return; this.co.period = p; },
  saving: Promise.resolve(),
  persist(entry) {
    entry = entry || this.co;
    if (!entry) return;
    if (entry.remote) { const c = entry.remote; return c.client.settle(c).catch(() => null); } // the server saves
    if (entry.group) return Promise.resolve();                                                   // consolidated view: nothing to save
    const { id, books } = entry;
    // Saves are queued one after another; requests that arrive while a save is waiting share it, so a burst of
    // changes on a large company is written once (the snapshot is taken when the write starts, not when asked).
    entry._dirty = true;
    if (entry._pending) return entry._pending;
    entry._pending = this.saving = this.saving.then(async () => {
      entry._pending = null;
      if (!entry._dirty) return;
      entry._dirty = false;
      books.sealLog();
      const json = JSON.stringify(books.d);
      await Store.save(id, entry.vk ? await LK.encryptCompany(json, entry.vk) : json);
    }).catch(e => Toast.show('Could not save data: ' + e.message, true));
    return entry._pending;
  },
  /** A change arrived from another user (server mode): refresh what is on screen. */
  onRemoteChange(e) {
    const entry = this.loaded.find(x => x.remote && x.remote.id === e.company);
    if (!entry) return;
    if (entry === this.co) {
      const s = this.top();
      if (s && !s.dirty && (s instanceof ReportScreen || s instanceof MenuScreen)) { try { if (s.rebuild) s.rebuild(); else s.show(); } catch (err) { console.warn(err); } }
      this.chrome();
      const me = entry.books.session || {};
      if (e.event === 'op' && e.session && (e.session.user !== me.user || e.session.machine !== this.machine)) Toast.show('Updated by ' + e.session.user + (e.session.machine ? ' on ' + e.session.machine : ''));
    }
  },
  machine: 'This computer', lastActivity: Date.now(),
  addRecent(label) {
    this.settings.recent = [label].concat((this.settings.recent || []).filter(x => x !== label)).slice(0, 8);
    this.saveSettings();
  }
};

// ------------------------------------------------------------------ global key handling
const GLOBAL_KEYS = {
  'Alt+K': () => TopMenu.open('Alt+K'), 'Alt+Y': () => TopMenu.open('Alt+Y'), 'Alt+Z': () => TopMenu.open('Alt+Z'),
  'Alt+O': () => TopMenu.open('Alt+O'), 'Alt+E': () => TopMenu.open('Alt+E'), 'Alt+M': () => TopMenu.open('Alt+M'),
  'Alt+P': () => TopMenu.open('Alt+P'), 'F1': () => TopMenu.open('F1'),
  'Alt+G': () => GoTo.open(false), 'Ctrl+G': () => GoTo.open(true),
  'Ctrl+N': () => Calc.toggle(), 'Ctrl+Q': () => { const t = App.top(); if (t) t.escape(); },
  'Ctrl+E': () => Actions.exportCurrent('csv'), 'Ctrl+P': () => Actions.printCurrent(), 'Ctrl+M': () => Actions.share(),
  'Ctrl+Alt+W': () => Actions.share(), 'Alt+F3': () => Actions.selectCompany(), 'Ctrl+F3': () => Actions.shutCompany(),
  'Ctrl+Alt+R': () => Actions.repair(), 'Ctrl+Alt+B': () => Actions.about(), 'Ctrl+F1': () => Actions.help(), 'Ctrl+/': () => Actions.help(),
  'Ctrl+=': () => Store.zoom(0.1), 'Ctrl++': () => Store.zoom(0.1), 'Ctrl+Shift++': () => Store.zoom(0.1), 'Ctrl+-': () => Store.zoom(-0.1), 'Ctrl+0': () => Store.zoom(0),
  'Ctrl+K': () => Languages.chooseDisplay(),
  'Ctrl+W': () => Languages.chooseEntry(),
  'Ctrl+Alt+N': () => Toast.show('No notifications')
};
// browser defaults we must always suppress so the keys behave like Tally
function isReserved(k) {
  return /^(Ctrl\+)?(Alt\+)?(Shift\+)?F\d{1,2}$/.test(k) || /^Ctrl\+(Alt\+)?(Shift\+)?[A-Z0-9]$/.test(k) || /^Alt\+(Shift\+)?[A-Z0-9]$/.test(k) || k === 'Alt' || k === 'Ctrl+Tab';
}

document.addEventListener('mousedown', () => { App.lastActivity = Date.now(); }, true);
document.addEventListener('keydown', e => {
  App.lastActivity = Date.now();
  const k = typeof Keymap !== 'undefined' ? Keymap.translate(keyName(e)) : keyName(e);
  if (k === 'Alt' || k === 'Control' || k === 'Shift' || k === 'Meta') { if (k === 'Alt') e.preventDefault(); return; }
  // native text editing in a field: copy, cut, paste, undo, redo are left to the browser (TallyPrime: Ctrl+C / Ctrl+V in input fields)
  const ae = document.activeElement;
  if (/^Ctrl\+(C|V|X|Z|Y|Shift\+Z)$/.test(k) && ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !ae.readOnly) return;
  try {
    const o = Overlay.top();
    if (o) { if (o.onKey(k, e) || isReserved(k)) e.preventDefault(); return; }
    if (Calc.isFocused()) {
      if (Calc.onKey(k)) { e.preventDefault(); return; }
      if (!GLOBAL_KEYS[k]) { if (isReserved(k)) e.preventDefault(); return; }
    }
    const s = App.top();
    if (s && s.onKey(k, e)) { e.preventDefault(); return; }
    const b = App.findKey(k);
    if (b) { e.preventDefault(); if (!b.off) b.run(); else if (b.offMsg) Toast.show(b.offMsg); return; }
    if (GLOBAL_KEYS[k]) { e.preventDefault(); GLOBAL_KEYS[k](); return; }
    if (k === 'Escape') { e.preventDefault(); if (s) s.escape(); return; }
    if (isReserved(k)) e.preventDefault();
  } catch (err) {
    console.error(err);
    Toast.show(err.message || String(err), true);
  }
}, true);
window.addEventListener('error', e => { Toast.show('Error: ' + (e.message || e), true); });
window.addEventListener('unhandledrejection', e => { Toast.show('Error: ' + ((e.reason && e.reason.message) || e.reason), true); });
document.addEventListener('mousedown', e => { if (e.target.id === 'crumb-close') { e.preventDefault(); const t = App.top(); if (t) t.escape(); } });
