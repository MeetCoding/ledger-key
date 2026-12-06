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
      this.values[f.key] = p; inp.value = p ? LK.fmtAmount(p) : ''; return true;
    }
    if (f.type === 'date') {
      const d = LK.parseDate(raw, this.values[f.key] && /^\d{4}-/.test(this.values[f.key]) ? this.values[f.key] : LK.todayISO());
      if (!d) { Toast.show('Invalid date', true); return false; }
      this.values[f.key] = d; inp.value = LK.fmtDateLong(d); if (f.onChange) f.onChange(this); return true;
    }
    if (f.required && !raw.trim()) { Toast.show(f.label + ' cannot be empty', true); return false; }
    if (f.type === 'text') this.values[f.key] = raw;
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
      else if (typeof v === 'string') v = v.trim();
      out[f.key] = this.visible(f) ? v : (f.type === 'amount' ? 0 : v);
    }
    return out;
  }
  async accept() {
    const cur = this.current(); if (cur && !this.commit(cur)) return;
    for (const f of this.visFields()) {
      if (f.required && !String(this.values[f.key] || '').trim()) { Toast.show(f.label + ' cannot be empty', true); this.focusIdx(this.visFields().indexOf(f)); return; }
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
