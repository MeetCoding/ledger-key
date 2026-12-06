/* Menu screens (Gateway style) and keyboard-driven form screens (masters, company, features). */
'use strict';

class MenuScreen extends Screen {
  /** cfg: { menuTitle, sections: () => [{header, items:[{label, mn, run, off, hint}]}], info: () => Node, full } */
  constructor(title, cfg) { super(title); this.cfg = cfg; this.sel = 0; this.items = []; }
  mount() {
    this.menuBox = h('div', { class: 'menu-box' });
    this.wrap = h('div', { class: 'menu-wrap' + (this.cfg.info ? '' : ' full') }, this.menuBox);
    this.infoPane = this.cfg.info ? h('div', { class: 'info-pane' }) : null;
    this.el.appendChild(h('div', { class: 'menu-layout' }, this.infoPane, this.wrap));
  }
  show() {
    const prevLabel = this.items[this.sel] && this.items[this.sel].label;
    this.sections = this.cfg.sections();
    this.items = [];
    this.sections.forEach(s => s.items.forEach(it => this.items.push(it)));
    const i = this.items.findIndex(it => it.label === prevLabel);
    this.sel = i >= 0 ? i : Math.max(0, this.items.findIndex(it => !it.off));
    if (this.infoPane) { this.infoPane.innerHTML = ''; this.infoPane.appendChild(this.cfg.info()); }
    this.render();
  }
  render() {
    const box = this.menuBox; box.innerHTML = '';
    box.appendChild(h('div', { class: 'menu-title', text: this.cfg.menuTitle || this.title }));
    let idx = 0;
    for (const s of this.sections) {
      if (s.header) box.appendChild(h('div', { class: 'menu-sect', text: s.header }));
      else if (s.gap) box.appendChild(h('div', { class: 'menu-gap' }));
      for (const it of s.items) {
        const my = idx++;
        box.appendChild(h('div', { class: 'menu-item' + (my === this.sel ? ' sel' : '') + (it.off ? ' disabled' : ''), title: it.offMsg || '',
          onmousedown: e => { e.preventDefault(); this.sel = my; this.render(); this.activate(it); } },
        h('span', null, mnLabel(it.label, it.mn)), it.hint ? h('span', { class: 'hint', text: it.hint }) : null));
      }
    }
    box.appendChild(h('div', { class: 'menu-gap' }));
  }
  activate(it) {
    if (!it) return;
    if (it.off) { Toast.show(it.offMsg || 'Not available in this version'); return; }
    it.run();
  }
  move(d) {
    const n = this.items.length; if (!n) return;
    let i = this.sel;
    for (let g = 0; g < n; g++) { i = (i + d + n) % n; if (!this.items[i].off) break; }
    this.sel = i; this.render();
  }
  onKey(k) {
    if (k === 'ArrowDown') { this.move(1); return true; }
    if (k === 'ArrowUp') { this.move(-1); return true; }
    if (k === 'Home') { this.sel = 0; this.move(0); this.render(); return true; }
    if (k === 'End') { this.sel = this.items.length - 1; this.render(); return true; }
    if (k === 'Enter') { this.activate(this.items[this.sel]); return true; }
    if (k.length === 1 && /[A-Z0-9]/.test(k)) {
      const i = this.items.findIndex(it => it.mn && it.mn.toUpperCase() === k);
      if (i >= 0) { this.sel = i; this.render(); this.activate(this.items[i]); }
      return true;
    }
    return false;
  }
}

/* ---------------------------------------------------------------- form screen */
class FormScreen extends Screen {
  /** cfg: { fields:[...], values:{}, onAccept(vals) -> result, after(result), onDelete(), heading, buttons:[], subtitle } */
  constructor(title, cfg) {
    super(title); this.cfg = cfg; this.values = Object.assign({}, cfg.values || {}); this.inputs = {}; this.rows = {};
    this.idx = 0; this.dirty = false; this.lp = new ListPanel();
  }
  get fields() { return this.cfg.fields; }
  visible(f) { return !f.visible || f.visible(this.values); }
  visFields() { return this.fields.filter(f => this.visible(f) && !f.readonly); }
  mount() {
    const cols = { left: h('div', { class: 'form-col' }), right: h('div', { class: 'form-col' }) };
    const bottom = h('div', { class: 'form-bottom' });
    let lastRow = null;
    for (const f of this.fields) {
      const col = f.col === 'right' ? cols.right : f.col === 'bottom' ? bottom : cols.left;
      if (f.sect) { const se = h('div', { class: 'form-sect', text: f.sect }); col.appendChild(se); this.sects = this.sects || {}; this.sects[f.key] = se; }
      const inp = h('input', { class: 'finput' + (f.type === 'amount' ? ' amt' : '') + (f.cls ? ' ' + f.cls : ''), autocomplete: 'off', spellcheck: 'false',
        type: f.type === 'password' ? 'password' : 'text', 'data-tl': f.type === 'text' && /^(name|alias|mailingName|address|description|narration|formalName|tradeName)$/.test(f.key),
        readonly: f.type === 'yesno' || f.type === 'drcr' || f.readonly, dataset: { key: f.key } });
      inp.value = this.display(f, this.values[f.key]);
      inp.addEventListener('input', () => { this.values[f.key] = inp.value; this.dirty = true; if (f.type === 'select' && this.lp.open) this.lp.setFilter(inp.value); if (f.onInput) f.onInput(this); });
      inp.addEventListener('mousedown', () => { const i = this.visFields().indexOf(f); if (i >= 0) setTimeout(() => this.focusIdx(i), 0); });
      this.inputs[f.key] = inp;
      if (f.inline && lastRow) { lastRow.querySelector('.fval').appendChild(inp); this.rows[f.key] = lastRow; continue; }
      const row = h('div', { class: 'frow' }, h('label', { text: f.label }), h('div', { class: 'fval' }, inp));
      if (f.help) row.appendChild(h('div', { class: 'fhelp', text: f.help }));
      col.appendChild(row); this.rows[f.key] = row; lastRow = row;
    }
    const head = this.cfg.heading ? h('div', { class: 'form-head' }, h('div', { class: 'rep-title', text: this.cfg.heading }), h('div', { class: 'muted', text: this.cfg.subtitle || '' })) : null;
    const body = h('div', { class: 'screen-body' }, h('div', { class: 'form', style: this.cfg.labelWidth ? { '--lw': this.cfg.labelWidth } : null }, head, h('div', { class: 'form-cols' }, cols.left, cols.right), bottom.childNodes.length ? bottom : null));
    this.el.appendChild(body); this.el.appendChild(this.lp.el);
  }
  display(f, v) {
    if (v === undefined || v === null) v = f.default !== undefined ? f.default : '';
    if (f.type === 'yesno') return v === true || v === 'Yes' ? 'Yes' : 'No';
    if (f.type === 'drcr') return v === 'Cr' ? 'Cr' : 'Dr';
    if (f.type === 'amount' && typeof v === 'number') return v ? LK.fmtAmount(v) : '';
    if (f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return LK.fmtDateLong(v);
    if (f.type === 'number' && typeof v === 'number') return v ? String(+v.toFixed(3)) : (f.showZero ? '0' : '');
    return String(v);
  }
  show() {
    for (const f of this.fields) {
      const r = this.rows[f.key]; if (r && !f.inline) r.classList.toggle('hidden', !this.visible(f));
      if (f.inline) this.inputs[f.key].classList.toggle('hidden', !this.visible(f));
      if (this.sects && this.sects[f.key]) this.sects[f.key].classList.toggle('hidden', !this.visible(f));
    }
    if (this.pendingSelect) { const { key, label } = this.pendingSelect; this.pendingSelect = null; this.setValue(key, label); this.next(); }
  }
  focus() { this.focusIdx(this.idx); }
  focusIdx(i) {
    const fs = this.visFields(); if (!fs.length) return;
    this.idx = Math.max(0, Math.min(fs.length - 1, i));
    const f = fs[this.idx]; const inp = this.inputs[f.key];
    inp.focus(); inp.select();
    if (f.type === 'select') {
      const L = f.list(this.values, this);
      this.lp.show(Object.assign({}, L, { filter: '', selectLabel: inp.value, onClickPick: it => { this.setValue(f.key, it.label); this.next(); },
        onCreate: L.onCreate ? () => L.onCreate(inp.value) : null }));
    } else this.lp.hide();
  }
  current() { return this.visFields()[this.idx]; }
  setValue(key, v) {
    const f = this.fields.find(x => x.key === key);
    this.values[key] = v; this.inputs[key].value = this.display(f, v); this.dirty = true;
    if (f.onChange) f.onChange(this);
    this.show();
  }
  /** Validate the current field. Returns false if it must stay. */
  commit(f) {
    const inp = this.inputs[f.key]; const raw = inp.value;
    if (f.type === 'select') {
      if (!raw.trim() && !f.required) { this.values[f.key] = ''; if (f.onChange) f.onChange(this); return true; }
      const it = this.lp.resolve(raw);
      if (!it) { Toast.show('Select an item from the list' + (this.lp.cfg && this.lp.cfg.onCreate ? ' or press Alt+C to create' : ''), true); return false; }
      this.values[f.key] = it.label; inp.value = it.label; if (f.onChange) f.onChange(this); this.show();
      return true;
    }
    if (f.type === 'amount') {
      if (!raw.trim()) { this.values[f.key] = 0; return true; }
      const p = LK.parseAmount(raw); if (p === null) { Toast.show('Invalid amount', true); return false; }
      if (p < 0 && !f.allowNegative) { Toast.show('Enter a positive amount', true); return false; }
      this.values[f.key] = p; inp.value = p ? LK.fmtAmount(p) : ''; if (f.onChange) f.onChange(this); return true;
    }
    if (f.type === 'number') {
      if (!raw.trim()) { if (f.required) { Toast.show(f.label + ' cannot be empty', true); return false; } this.values[f.key] = 0; return true; }
      const v = LK.evalExpr(raw); if (v === null || v < 0) { Toast.show('Enter a valid number', true); return false; }
      this.values[f.key] = v; inp.value = String(+v.toFixed(3)); if (f.onChange) f.onChange(this); return true;
    }
    if (f.type === 'date') {
      const d = LK.parseDate(raw, this.values[f.key] && /^\d{4}-/.test(this.values[f.key]) ? this.values[f.key] : LK.todayISO());
      if (!d) { Toast.show('Invalid date', true); return false; }
      this.values[f.key] = d; inp.value = LK.fmtDateLong(d); if (f.onChange) f.onChange(this); return true;
    }
    if (f.required && !raw.trim()) { Toast.show(f.label + ' cannot be empty', true); return false; }
    if (f.type === 'text' || f.type === 'password') this.values[f.key] = raw;
    return true;
  }
  next() {
    const fs = this.visFields(); const f = fs[this.idx];
    if (f && !this.commit(f)) return;
    const fs2 = this.visFields(); const i = fs2.indexOf(f);
    if (i >= fs2.length - 1) { this.askAccept(); return; }
    this.focusIdx(i + 1);
  }
  prev() { if (this.idx > 0) this.focusIdx(this.idx - 1); }
  async askAccept() { if (await Dialog.confirm('Accept?', 'Accept?')) this.accept(); else this.focus(); }
  parsed() {
    const out = {};
    for (const f of this.fields) {
      let v = this.values[f.key];
      if (f.type === 'yesno') v = v === true || v === 'Yes';
      else if (f.type === 'drcr') v = v === 'Cr' ? 'Cr' : 'Dr';
      else if (f.type === 'amount') v = typeof v === 'number' ? v : (LK.parseAmount(v || '0') || 0);
      else if (f.type === 'number') v = typeof v === 'number' ? v : (LK.evalExpr(v || '0') || 0);
      else if (typeof v === 'string') v = v.trim();
      out[f.key] = this.visible(f) ? v : (f.type === 'amount' ? 0 : v);
    }
    return out;
  }
  async accept() {
    const cur = this.current(); if (cur && !this.commit(cur)) return;
    for (const f of this.visFields()) {
      if (f.required && f.type !== 'number' && !String(this.values[f.key] || '').trim()) { Toast.show(f.label + ' cannot be empty', true); this.focusIdx(this.visFields().indexOf(f)); return; }
    }
    try {
      const r = await this.cfg.onAccept(this.parsed());
      this.dirty = false;
      if (this.cfg.after) this.cfg.after(r); else App.pop();
    } catch (e) {
      Toast.show(e.message, true);
      const nameIdx = this.visFields().findIndex(f => f.key === 'name');
      if (/Duplicate|Name/.test(e.message) && nameIdx >= 0) this.focusIdx(nameIdx); else this.focus();
    }
  }
  async escape() {
    if (this.dirty && !(await Dialog.confirm('Quit without saving?', 'Quit?'))) { this.focus(); return; }
    App.pop();
  }
  buttons() {
    const b = [{ key: 'Ctrl+A', label: 'Accept', run: () => this.accept() }];
    if (this.cfg.onDelete) b.push({ key: 'Alt+D', label: 'Delete', run: () => this.del() });
    return b.concat(this.cfg.buttons || []);
  }
  bottom() {
    const b = [{ key: 'A', label: 'Accept (Ctrl+A)', run: () => this.accept() }];
    if (this.cfg.onDelete) b.push({ key: 'D', label: 'Delete (Alt+D)', run: () => this.del() });
    return b;
  }
  async del() {
    if (!(await Dialog.confirm('Delete this ' + (this.cfg.kind || 'master') + '?', 'Delete?'))) { this.focus(); return; }
    try { await this.cfg.onDelete(); this.dirty = false; App.pop(); } catch (e) { Toast.show(e.message, true); this.focus(); }
  }
  onKey(k, e) {
    const f = this.current(); if (!f) return false;
    const inp = this.inputs[f.key];
    if (this.cfg.keys && this.cfg.keys[k]) { this.cfg.keys[k](this); return true; }
    if (k === 'Enter') { this.next(); return true; }
    if (k === 'Tab') { if (this.commit(f)) this.focusIdx(this.idx + 1); return true; }
    if (k === 'Shift+Tab') { this.prev(); return true; }
    if (k === 'Escape') { this.escape(); return true; }
    if (f.type === 'select') {
      if (k === 'ArrowDown') { this.lp.move(1); return true; }
      if (k === 'ArrowUp') { this.lp.move(-1); return true; }
      if (k === 'PageDown') { this.lp.move(10); return true; }
      if (k === 'PageUp') { this.lp.move(-10); return true; }
      if (k === 'Alt+C' && this.lp.cfg && this.lp.cfg.onCreate) { this.lp.cfg.onCreate(); return true; }
    } else {
      if (k === 'ArrowDown') { if (this.commit(f)) this.focusIdx(this.idx + 1); return true; }
      if (k === 'ArrowUp') { this.prev(); return true; }
    }
    if (f.type === 'yesno') {
      if (k === 'Y') { this.setValue(f.key, 'Yes'); return true; }
      if (k === 'N') { this.setValue(f.key, 'No'); return true; }
      if (k === 'Space') { this.setValue(f.key, inp.value === 'Yes' ? 'No' : 'Yes'); return true; }
      if (k.length === 1) return true;
    }
    if (f.type === 'drcr') {
      if (k === 'D') { this.setValue(f.key, 'Dr'); return true; }
      if (k === 'C') { this.setValue(f.key, 'Cr'); return true; }
      if (k === 'Space') { this.setValue(f.key, inp.value === 'Dr' ? 'Cr' : 'Dr'); return true; }
      if (k.length === 1) return true;
    }
    if (k === 'Backspace' && !inp.value && this.idx > 0) { this.prev(); return true; }
    return false;
  }
}

/* ---------------------------------------------------------------- grid screen (bill of materials, price lists, price levels) */
class GridScreen extends Screen {
  /** cfg: { heading, sub, header:[{key,label,type:'select'|'date'|'number'|'text',list,required}], columns:[{key,label,type:'select'|'number'|'amount'|'text',list,w,cls,visible}],
            values, rows, onHeaderDone(screen), onAccept(values, rows), info } */
  constructor(title, cfg) {
    super(title); this.cfg = cfg; this.values = Object.assign({}, cfg.values || {}); this.rows = (cfg.rows || []).map(r => Object.assign({}, r));
    this.lp = new ListPanel(); this.cur = null; this.dirty = false;
  }
  cols() { return this.cfg.columns.filter(c => !c.visible || c.visible(this)); }
  blank() { const r = {}; for (const c of this.cfg.columns) r[c.key] = c.type === 'amount' || c.type === 'number' ? null : ''; return r; }
  normalize() {
    const k = this.cfg.columns[0].key;
    for (let i = this.rows.length - 2; i >= 0; i--) if (!this.rows[i][k]) this.rows.splice(i, 1);
    if (!this.rows.length || this.rows[this.rows.length - 1][k]) this.rows.push(this.blank());
  }
  order() {
    const o = (this.cfg.header || []).map(f => 'h.' + f.key);
    const k = this.cfg.columns[0].key;
    this.rows.forEach((r, n) => { o.push('r' + n + '.' + k); if (r[k]) for (const c of this.cols().slice(1)) o.push('r' + n + '.' + c.key); });
    return o;
  }
  parse(fid) { if (fid.startsWith('h.')) return { h: true, key: fid.slice(2), def: this.cfg.header.find(f => f.key === fid.slice(2)) }; const m = /^r(\d+)\.(\w+)$/.exec(fid); return { n: +m[1], key: m[2], def: this.cfg.columns.find(c => c.key === m[2]) }; }
  fmt(def, v) {
    if (v === null || v === undefined || v === '') return '';
    if (def.type === 'amount') return LK.fmtAmount(v);
    if (def.type === 'number') return String(+Number(v).toFixed(3));
    if (def.type === 'date') return LK.fmtDateLong(v);
    return String(v);
  }
  mount() { this.root = h('div', { class: 'screen-body' }); this.el.appendChild(this.root); this.el.appendChild(this.lp.el); }
  show() { this.render(); }
  render() {
    this.normalize();
    const inp = (fid, def, v) => h('input', { class: 'finput' + (def.type === 'amount' || def.type === 'number' ? ' amt' : '') + (def.cls ? ' ' + def.cls : ''), value: this.fmt(def, v), dataset: { fid }, autocomplete: 'off', spellcheck: 'false',
      oninput: e => { this.dirty = true; if (def.type === 'select' && this.lp.open) this.lp.setFilter(e.target.value); }, onmousedown: () => setTimeout(() => this.focus(fid), 0) });
    const form = h('div', { class: 'form' }, h('div', { class: 'form-head' }, h('div', { class: 'rep-title', text: this.cfg.heading || this.title }), h('div', { class: 'muted', text: this.cfg.sub || '' })));
    for (const f of this.cfg.header || []) form.appendChild(h('div', { class: 'frow' }, h('label', { text: f.label }), h('div', { class: 'fval' }, inp('h.' + f.key, f, this.values[f.key]))));
    if (this.cfg.info) form.appendChild(h('div', { class: 'muted', style: { margin: '6px 0' }, text: this.cfg.info(this) }));
    const cols = this.cols();
    const tb = h('tbody');
    this.rows.forEach((r, n) => tb.appendChild(h('tr', null, cols.map((c, i) => h('td', { class: c.type === 'amount' || c.type === 'number' ? 'amt' : '' }, i === 0 || r[cols[0].key] ? inp('r' + n + '.' + c.key, c, r[c.key]) : null)))));
    form.appendChild(h('table', { class: 'vtable', style: { marginTop: '10px' } }, h('thead', null, h('tr', null, cols.map(c => h('th', { class: c.type === 'amount' || c.type === 'number' ? 'amt' : '', style: c.w ? { width: c.w } : null, text: c.label })))), tb));
    this.root.innerHTML = ''; this.root.appendChild(form);
    App.chrome();
  }
  input(fid) { return this.root.querySelector('[data-fid="' + fid + '"]'); }
  focus(fid) {
    const o = this.order(); fid = fid || this.cur || o[0]; if (!o.includes(fid)) fid = o[0];
    const el = this.input(fid); if (!el) return;
    this.cur = fid; el.focus(); el.select();
    const p = this.parse(fid);
    if (p.def.type === 'select') {
      const L = p.def.list(this);
      const items = (!p.h && p.key === this.cfg.columns[0].key) ? [{ label: 'End of List', eol: true }].concat(L.items) : L.items;
      this.lp.show({ title: L.title, items, filter: '', selectLabel: el.value || (!p.h && this.rows.some(r => r[this.cfg.columns[0].key]) ? 'End of List' : ''), onClickPick: it => { el.value = it.label; this.enter(); } });
    } else this.lp.hide();
  }
  async enter() {
    const fid = this.cur; const el = this.input(fid); const p = this.parse(fid); const raw = el.value.trim();
    let v;
    if (p.def.type === 'select') {
      const it = raw ? this.lp.resolve(raw) : this.lp.current();
      if (!p.h && p.key === this.cfg.columns[0].key && (!raw ? (!it || it.eol) : (it && it.eol))) {
        if (raw === '' && this.rows[p.n][p.key] && p.n < this.rows.length - 1) { this.focus(this.next(fid)); return; }
        if (it && it.eol && this.rows[p.n][p.key]) this.rows.splice(p.n, 1);
        this.render(); return this.askAccept();
      }
      if (!it || it.eol) { if (!raw && p.h && !p.def.required) v = ''; else { Toast.show('Select from the list', true); return; } } else v = it.label;
    } else if (p.def.type === 'amount') { v = raw ? LK.parseAmount(raw) : 0; if (v === null || v < 0) { Toast.show('Enter a valid amount', true); return; } }
    else if (p.def.type === 'number') { v = raw ? LK.evalExpr(raw) : 0; if (v === null || v < 0) { Toast.show('Enter a valid number', true); return; } if (p.def.required && !v) { Toast.show(p.def.label + ' cannot be zero', true); return; } }
    else if (p.def.type === 'date') { v = LK.parseDate(raw, this.values[p.key] || App.date()); if (!v) { Toast.show('Invalid date', true); return; } }
    else {
      v = raw;
      if (!p.h && p.key === this.cfg.columns[0].key && !raw) { if (this.rows[p.n][p.key] && p.n < this.rows.length - 1) { this.focus(this.next(fid)); return; } return this.askAccept(); }
      if (p.def.required && !raw) { Toast.show(p.def.label + ' cannot be empty', true); return; }
    }
    this.dirty = true;
    if (p.h) {
      this.values[p.key] = v;
      const lastHeader = fid === 'h.' + this.cfg.header[this.cfg.header.length - 1].key;
      if (lastHeader && this.cfg.onHeaderDone) this.cfg.onHeaderDone(this);
    } else {
      this.rows[p.n][p.key] = v;
      if (p.def.onSet) p.def.onSet(this.rows[p.n], this);
    }
    this.render();
    this.focus(this.next(fid));
  }
  next(fid) { const o = this.order(); return o[Math.min(o.length - 1, o.indexOf(fid) + 1)]; }
  prev(fid) { const o = this.order(); return o[Math.max(0, o.indexOf(fid) - 1)]; }
  async askAccept() { if (await Dialog.confirm('Accept?', 'Accept?')) this.accept(); else this.focus(); }
  async accept() {
    try {
      const rows = this.rows.filter(r => r[this.cfg.columns[0].key]);
      await this.cfg.onAccept(this.values, rows);
      this.dirty = false; App.pop();
    } catch (e) { Toast.show(e.message, true); this.focus(); }
  }
  async escape() { if (this.dirty && !(await Dialog.confirm('Quit without saving?', 'Quit?'))) { this.focus(); return; } App.pop(); }
  buttons() { return [{ key: 'Ctrl+A', label: 'Accept', run: () => this.accept() }, { key: 'Ctrl+D', label: 'Remove Line', run: () => { const p = this.cur && this.parse(this.cur); if (p && !p.h) { this.rows.splice(p.n, 1); this.dirty = true; this.render(); this.focus(); } } }]; }
  bottom() { return [{ key: 'A', label: 'Accept (Ctrl+A)', run: () => this.accept() }]; }
  onKey(k) {
    const fid = this.cur; if (!fid) return false;
    const p = this.parse(fid);
    const isList = p.def.type === 'select' && this.lp.open;
    if (k === 'Enter' || k === 'Tab') { this.enter(); return true; }
    if (k === 'Escape') { this.escape(); return true; }
    if (isList && k === 'ArrowDown') { this.lp.move(1); return true; }
    if (isList && k === 'ArrowUp') { this.lp.move(-1); return true; }
    if (k === 'Shift+Tab' || k === 'ArrowUp') { this.focus(this.prev(fid)); return true; }
    if (k === 'Backspace') { const el = this.input(fid); if (el && !el.value && fid !== this.order()[0]) { this.focus(this.prev(fid)); return true; } }
    return false;
  }
}
