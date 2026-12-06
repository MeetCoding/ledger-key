/* LedgerKey inventory: units, stock groups/categories, godowns, stock items, price lists, valuation and stock reports.
   Quantities are integer milli-units (1 unit = 1000). Rates are paise per base unit. Extends LK.Books. */
(function (root) {
  'use strict';
  const LK = root.LK || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { LedgerError, norm, fmtAmount } = LK;
  const B = LK.Books.prototype;
  const OPEN_DATE = '0000-00-00';
  const COSTING = ['Avg. Cost', 'FIFO', 'LIFO', 'Std. Cost', 'Last Purchase Cost', 'At Zero Cost'];
  const Q = 1000; // milli-units per unit

  // ---------------------------------------------------------------- quantity helpers
  function unitDecimals(u) { return u ? Math.max(0, Math.min(3, u.decimals || 0)) : 0; }
  /** Format a quantity in milli-units with the unit symbol, e.g. "12 Nos", "2.500 Kg", "2 Box 5 Nos" for compound units. */
  B.fmtQty = function (milli, unitId, opts) {
    if (milli === null || milli === undefined) return '';
    const u = this.unit(unitId);
    if (u && u.compound) {
      const second = this.unit(u.secondId), first = this.unit(u.firstId);
      const per = Math.round(u.conv * Q);
      const neg = milli < 0; const a = Math.abs(milli);
      const whole = Math.floor(a / per), rest = a - whole * per;
      const txt = (whole ? whole + ' ' + (first ? first.symbol : '') : '') + (rest ? (whole ? ' ' : '') + trimNum(rest / Q, unitDecimals(second)) + ' ' + (second ? second.symbol : '') : '');
      return (neg ? '-' : '') + (txt || '0 ' + (first ? first.symbol : ''));
    }
    const n = trimNum(milli / Q, unitDecimals(u));
    return (opts && opts.bare) ? n : n + (u ? ' ' + u.symbol : '');
  };
  function trimNum(n, dec) {
    const s = Math.abs(n).toFixed(dec);
    const [i, f] = s.split('.');
    const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : '') + grouped + (f ? '.' + f : '');
  }
  /** Parse "10", "2.5", "3 box" (alternate unit), "2-5" (compound: 2 first + 5 second) into milli base units. */
  B.parseQty = function (str, itemId) {
    const it = this.item(itemId); const u = it ? this.unit(it.unitId) : null;
    let s = String(str || '').trim().toLowerCase().replace(/,/g, '');
    if (!s) return null;
    if (u && u.compound) {
      const m = /^(\d+(?:\.\d+)?)\s*(?:-|\s+\D*\s*)\s*(\d+(?:\.\d+)?)?/.exec(s);
      const a = parseFloat(s); if (isNaN(a)) return null;
      const per = u.conv;
      if (m && m[2] !== undefined) return Math.round((parseFloat(m[1]) * per + parseFloat(m[2])) * Q);
      return Math.round(a * per * Q);
    }
    const m = /^(-?\d*\.?\d+)\s*([a-z.%]*)$/.exec(s);
    if (!m) { const v = LK.evalExpr(s); return v === null ? null : Math.round(v * Q); }
    let q = parseFloat(m[1]);
    if (m[2] && it && it.altUnitId) {
      const au = this.unit(it.altUnitId);
      if (au && au.symbol.toLowerCase().startsWith(m[2])) q = q * (it.altConv.base / it.altConv.alt); // alt -> base
    }
    return Math.round(q * Q);
  };
  B.qtyText = function (milli, itemId) { const it = this.item(itemId); return this.fmtQty(milli, it ? it.unitId : null); };
  /** Amount for qty (milli) x rate (paise per unit) less discount (basis points). */
  function lineAmount(qty, rate, discBp) { return Math.round(qty / Q * rate * (1 - (discBp || 0) / 10000)); }

  // ---------------------------------------------------------------- indexes
  B.reindexInv = function () {
    const d = this.d;
    for (const k of ['units', 'stockGroups', 'stockCategories', 'godowns', 'items', 'priceLevels', 'priceLists']) d[k] = d[k] || [];
    this.uById = new Map(d.units.map(x => [x.id, x]));
    this.sgById = new Map(d.stockGroups.map(x => [x.id, x]));
    this.scById = new Map(d.stockCategories.map(x => [x.id, x]));
    this.wById = new Map(d.godowns.map(x => [x.id, x]));
    this.iById = new Map(d.items.map(x => [x.id, x]));
    this.invNames = new Map();
    const put = (n, kind, id) => { if (n) this.invNames.set(kind + ':' + norm(n), id); };
    d.units.forEach(x => put(x.symbol, 'unit', x.id));
    d.stockGroups.forEach(x => { put(x.name, 'stock', x.id); put(x.alias, 'stock', x.id); });
    d.items.forEach(x => { put(x.name, 'stock', x.id); put(x.alias, 'stock', x.id); });
    d.stockCategories.forEach(x => { put(x.name, 'cat', x.id); put(x.alias, 'cat', x.id); });
    d.godowns.forEach(x => { put(x.name, 'godown', x.id); put(x.alias, 'godown', x.id); });
    this._invCache = new Map();
  };
  B.unit = function (id) { return this.uById && this.uById.get(id); };
  B.stockGroup = function (id) { return this.sgById.get(id); };
  B.stockCategory = function (id) { return this.scById.get(id); };
  B.godown = function (id) { return this.wById.get(id); };
  B.item = function (id) { return this.iById && this.iById.get(id); };
  B.unitBySymbol = function (s) { const id = this.invNames.get('unit:' + norm(s)); return id ? this.unit(id) : null; };
  B.itemByName = function (n) { const id = this.invNames.get('stock:' + norm(n)); return id && this.item(id) ? this.item(id) : null; };
  B.stockGroupByName = function (n) { const id = this.invNames.get('stock:' + norm(n)); return id && this.stockGroup(id) ? this.stockGroup(id) : null; };
  B.categoryByName = function (n) { const id = this.invNames.get('cat:' + norm(n)); return id ? this.stockCategory(id) : null; };
  B.godownByName = function (n) { const id = this.invNames.get('godown:' + norm(n)); return id ? this.godown(id) : null; };
  B.mainGodown = function () { return this.d.godowns.find(g => g.predefined) || this.d.godowns[0]; };
  B.stockGroupChildren = function (pid) { return this.d.stockGroups.filter(g => (g.parentId || null) === (pid || null)).sort((a, b) => a.name.localeCompare(b.name)); };
  B.itemsUnderStockGroup = function (gid) { return this.d.items.filter(i => (i.groupId || null) === (gid || null)).sort((a, b) => a.name.localeCompare(b.name)); };
  B.godownChildren = function (pid) { return this.d.godowns.filter(g => (g.parentId || null) === (pid || null)).sort((a, b) => a.name.localeCompare(b.name)); };
  B.stockGroupsUnder = function (gid) {
    const out = new Set([gid]); const stack = [gid];
    while (stack.length) { const g = stack.pop(); for (const c of this.d.stockGroups) if (c.parentId === g && !out.has(c.id)) { out.add(c.id); stack.push(c.id); } }
    return out;
  };
  B.godownsUnder = function (gid) {
    const out = new Set([gid]); const stack = [gid];
    while (stack.length) { const g = stack.pop(); for (const c of this.d.godowns) if (c.parentId === g && !out.has(c.id)) { out.add(c.id); stack.push(c.id); } }
    return out;
  };

  // ---------------------------------------------------------------- masters
  function invFree(books, kind, name, selfId) {
    const n = norm(name); if (!n) throw new LedgerError('Name cannot be empty');
    const id = books.invNames.get(kind + ':' + n);
    if (id && id !== selfId) throw new LedgerError('Duplicate entry: "' + String(name).trim() + '" already exists');
  }
  function changed(books, action, kind, id, name) { books.reindex(); books.log(action, kind, id, name); }

  B.createUnit = function (f) {
    if (f.compound) {
      const a = this.unit(f.firstId), b = this.unit(f.secondId);
      if (!a || !b || a.compound || b.compound) throw new LedgerError('Select two simple units for a compound unit');
      if (!(f.conv > 0)) throw new LedgerError('Enter the conversion factor');
      const symbol = a.symbol + ' of ' + f.conv + ' ' + b.symbol;
      invFree(this, 'unit', symbol);
      const u = { id: this.nextId('u'), symbol, formalName: symbol, decimals: 0, compound: true, firstId: a.id, secondId: b.id, conv: f.conv };
      this.d.units.push(u); changed(this, 'Created', 'Unit', u.id, u.symbol); return u;
    }
    invFree(this, 'unit', f.symbol);
    const dec = Number(f.decimals || 0); if (!(dec >= 0 && dec <= 3)) throw new LedgerError('Decimal places must be 0 to 3');
    const u = { id: this.nextId('u'), symbol: f.symbol.trim(), formalName: (f.formalName || f.symbol).trim(), decimals: dec, uqc: f.uqc || '', compound: false };
    this.d.units.push(u); changed(this, 'Created', 'Unit', u.id, u.symbol); return u;
  };
  B.alterUnit = function (id, f) {
    const u = this.unit(id); if (!u) throw new LedgerError('Unit not found');
    if (!u.compound) { if (f.symbol !== undefined) { invFree(this, 'unit', f.symbol, id); u.symbol = f.symbol.trim(); } if (f.formalName !== undefined) u.formalName = f.formalName.trim(); if (f.decimals !== undefined) { const dec = Number(f.decimals || 0); if (!(dec >= 0 && dec <= 3)) throw new LedgerError('Decimal places must be 0 to 3'); u.decimals = dec; } if (f.uqc !== undefined) u.uqc = f.uqc; }
    changed(this, 'Altered', 'Unit', id, u.symbol); return u;
  };
  B.unitInUse = function (id) { return this.d.items.some(i => i.unitId === id || i.altUnitId === id) || this.d.units.some(u => u.firstId === id || u.secondId === id); };
  B.deleteUnit = function (id) {
    const u = this.unit(id); if (!u) throw new LedgerError('Unit not found');
    if (this.unitInUse(id)) throw new LedgerError('Unit is in use and cannot be deleted');
    this.d.units = this.d.units.filter(x => x.id !== id); changed(this, 'Deleted', 'Unit', id, u.symbol);
  };

  B.createStockGroup = function (f) {
    invFree(this, 'stock', f.name); if (f.alias) invFree(this, 'stock', f.alias);
    if (f.parentId && !this.stockGroup(f.parentId)) throw new LedgerError('Parent stock group not found');
    const g = { id: this.nextId('sg'), name: f.name.trim(), alias: (f.alias || '').trim(), parentId: f.parentId || null, addQty: f.addQty !== false };
    this.d.stockGroups.push(g); changed(this, 'Created', 'Stock Group', g.id, g.name); return g;
  };
  B.alterStockGroup = function (id, f) {
    const g = this.stockGroup(id); if (!g) throw new LedgerError('Stock group not found');
    if (f.name !== undefined) invFree(this, 'stock', f.name, id); if (f.alias) invFree(this, 'stock', f.alias, id);
    if (f.parentId !== undefined && f.parentId !== g.parentId) { if (f.parentId && this.stockGroupsUnder(id).has(f.parentId)) throw new LedgerError('A group cannot be placed under itself'); g.parentId = f.parentId || null; }
    if (f.name !== undefined) g.name = f.name.trim(); if (f.alias !== undefined) g.alias = (f.alias || '').trim(); if (f.addQty !== undefined) g.addQty = !!f.addQty;
    changed(this, 'Altered', 'Stock Group', id, g.name); return g;
  };
  B.deleteStockGroup = function (id) {
    const g = this.stockGroup(id); if (!g) throw new LedgerError('Stock group not found');
    if (this.d.stockGroups.some(x => x.parentId === id) || this.d.items.some(i => i.groupId === id)) throw new LedgerError('Stock group has sub-groups or items and cannot be deleted');
    this.d.stockGroups = this.d.stockGroups.filter(x => x.id !== id); changed(this, 'Deleted', 'Stock Group', id, g.name);
  };
  B.createStockCategory = function (f) {
    invFree(this, 'cat', f.name); if (f.alias) invFree(this, 'cat', f.alias);
    if (f.parentId && !this.stockCategory(f.parentId)) throw new LedgerError('Parent stock category not found');
    const c = { id: this.nextId('sc'), name: f.name.trim(), alias: (f.alias || '').trim(), parentId: f.parentId || null };
    this.d.stockCategories.push(c); changed(this, 'Created', 'Stock Category', c.id, c.name); return c;
  };
  B.alterStockCategory = function (id, f) {
    const c = this.stockCategory(id); if (!c) throw new LedgerError('Stock category not found');
    if (f.name !== undefined) { invFree(this, 'cat', f.name, id); c.name = f.name.trim(); }
    if (f.alias !== undefined) c.alias = (f.alias || '').trim();
    if (f.parentId !== undefined && f.parentId !== c.parentId) {
      if (f.parentId) {
        if (!this.stockCategory(f.parentId)) throw new LedgerError('Parent stock category not found');
        for (let p = f.parentId, n = 0; p && n < 10000; p = (this.stockCategory(p) || {}).parentId, n++) if (p === id) throw new LedgerError('A category cannot be placed under itself');
      }
      c.parentId = f.parentId || null;
    }
    changed(this, 'Altered', 'Stock Category', id, c.name); return c;
  };
  B.deleteStockCategory = function (id) {
    const c = this.stockCategory(id); if (!c) throw new LedgerError('Stock category not found');
    if (this.d.items.some(i => i.categoryId === id) || this.d.stockCategories.some(x => x.parentId === id)) throw new LedgerError('Stock category is in use and cannot be deleted');
    this.d.stockCategories = this.d.stockCategories.filter(x => x.id !== id); changed(this, 'Deleted', 'Stock Category', id, c.name);
  };
  B.createGodown = function (f) {
    invFree(this, 'godown', f.name); if (f.alias) invFree(this, 'godown', f.alias);
    const g = { id: this.nextId('w'), name: f.name.trim(), alias: (f.alias || '').trim(), parentId: f.parentId || null, thirdParty: f.thirdParty || 'No', predefined: false };
    this.d.godowns.push(g); changed(this, 'Created', 'Godown', g.id, g.name); return g;
  };
  B.alterGodown = function (id, f) {
    const g = this.godown(id); if (!g) throw new LedgerError('Godown not found');
    if (f.name !== undefined) { invFree(this, 'godown', f.name, id); g.name = f.name.trim(); }
    if (f.alias !== undefined) g.alias = (f.alias || '').trim();
    if (f.parentId !== undefined && !g.predefined) { if (f.parentId && this.godownsUnder(id).has(f.parentId)) throw new LedgerError('A godown cannot be placed under itself'); g.parentId = f.parentId || null; }
    if (f.thirdParty !== undefined) g.thirdParty = f.thirdParty;
    changed(this, 'Altered', 'Godown', id, g.name); return g;
  };
  B.godownInUse = function (id) {
    return this.d.vouchers.some(v => (v.items || []).some(x => x.godownId === id)) || this.d.items.some(i => (i.opening || []).some(o => o.godownId === id)) || this.d.godowns.some(g => g.parentId === id);
  };
  B.deleteGodown = function (id) {
    const g = this.godown(id); if (!g) throw new LedgerError('Godown not found');
    if (g.predefined) throw new LedgerError('Main Location cannot be deleted');
    if (this.godownInUse(id)) throw new LedgerError('Godown is in use and cannot be deleted');
    this.d.godowns = this.d.godowns.filter(x => x.id !== id); changed(this, 'Deleted', 'Godown', id, g.name);
  };

  function cleanOpening(books, list, item) {
    return (list || []).filter(o => o && o.qty).map(o => {
      const godownId = o.godownId && books.godown(o.godownId) ? o.godownId : books.mainGodown().id;
      const qty = Math.round(o.qty); const rate = Math.round(o.rate || 0);
      const value = o.value !== undefined && o.value !== null && o.value !== '' ? Math.round(o.value) : lineAmount(qty, rate, 0);
      if (qty < 0) throw new LedgerError('Opening quantity cannot be negative');
      if (item.batchWise && !o.batch) throw new LedgerError('Enter the batch for the opening stock of ' + item.name);
      return { godownId, batch: (o.batch || '').trim(), qty, rate: rate || (qty ? Math.round(value / (qty / Q)) : 0), value, mfg: o.mfg || '', expiry: o.expiry || '' };
    });
  }
  function itemFields(books, f, item) {
    if (f.unitId !== undefined) { if (!books.unit(f.unitId)) throw new LedgerError('Select the unit of measure'); item.unitId = f.unitId; }
    if (f.groupId !== undefined) { if (f.groupId && !books.stockGroup(f.groupId)) throw new LedgerError('Stock group not found'); item.groupId = f.groupId || null; }
    if (f.categoryId !== undefined) item.categoryId = f.categoryId || null;
    if (f.altUnitId !== undefined) {
      if (f.altUnitId) {
        if (!books.unit(f.altUnitId) || f.altUnitId === item.unitId) throw new LedgerError('Select a different alternate unit');
        if (!(f.altConv && f.altConv.base > 0 && f.altConv.alt > 0)) throw new LedgerError('Enter the conversion between the units');
        item.altUnitId = f.altUnitId; item.altConv = { base: Number(f.altConv.base), alt: Number(f.altConv.alt) };
      } else { item.altUnitId = null; item.altConv = null; }
    }
    if (f.costing !== undefined) { if (!COSTING.includes(f.costing)) throw new LedgerError('Select a costing method'); item.costing = f.costing; }
    for (const k of ['partNo', 'hsn', 'description']) if (f[k] !== undefined) item[k] = String(f[k] || '').trim();
    for (const k of ['batchWise', 'trackMfg', 'useExpiry']) if (f[k] !== undefined) item[k] = !!f[k];
    for (const k of ['reorderLevel', 'stdCost', 'stdPrice', 'minOrder']) if (f[k] !== undefined) item[k] = Math.max(0, Math.round(f[k] || 0));
    if (f.opening !== undefined) item.opening = cleanOpening(books, f.opening, item);
    if (f.gst !== undefined) item.gst = f.gst ? (books.cleanItemGst ? books.cleanItemGst(f.gst) : JSON.parse(JSON.stringify(f.gst))) : null;
  }
  B.createItem = function (f) {
    invFree(this, 'stock', f.name); if (f.alias) invFree(this, 'stock', f.alias);
    const item = { id: this.nextId('i'), name: f.name.trim(), alias: (f.alias || '').trim(), groupId: null, categoryId: null, unitId: null, altUnitId: null, altConv: null,
      costing: 'Avg. Cost', batchWise: false, trackMfg: false, useExpiry: false, reorderLevel: 0, stdCost: 0, stdPrice: 0, partNo: '', hsn: '', opening: [], bom: null };
    itemFields(this, Object.assign({ costing: 'Avg. Cost' }, f), item);
    if (!item.unitId) throw new LedgerError('Select the unit of measure');
    this.d.items.push(item); changed(this, 'Created', 'Stock Item', item.id, item.name); return item;
  };
  B.alterItem = function (id, f) {
    const item = this.item(id); if (!item) throw new LedgerError('Stock item not found');
    if (f.name !== undefined) invFree(this, 'stock', f.name, id); if (f.alias) invFree(this, 'stock', f.alias, id);
    if (f.unitId !== undefined && f.unitId !== item.unitId && this.itemInVouchers(id)) throw new LedgerError('The unit cannot be changed after vouchers are entered');
    itemFields(this, f, item);
    if (f.name !== undefined) item.name = f.name.trim(); if (f.alias !== undefined) item.alias = (f.alias || '').trim();
    changed(this, 'Altered', 'Stock Item', id, item.name); return item;
  };
  B.itemInVouchers = function (id) { return this.d.vouchers.some(v => (v.items || []).some(x => x.itemId === id)); };
  B.deleteItem = function (id) {
    const item = this.item(id); if (!item) throw new LedgerError('Stock item not found');
    if (this.itemInVouchers(id)) throw new LedgerError('Stock item has vouchers and cannot be deleted');
    if (this.d.items.some(i => i.bom && i.bom.components.some(c => c.itemId === id))) throw new LedgerError('Stock item is a component of a bill of materials');
    this.d.items = this.d.items.filter(x => x.id !== id);
    for (const pl of this.d.priceLists) pl.rows = pl.rows.filter(r => r.itemId !== id);
    changed(this, 'Deleted', 'Stock Item', id, item.name);
  };
  B.setBom = function (id, bom) {
    const item = this.item(id); if (!item) throw new LedgerError('Stock item not found');
    if (!bom || !bom.components || !bom.components.length) { item.bom = null; changed(this, 'Altered', 'Bill of Materials', id, item.name); return null; }
    if (!(bom.qty > 0)) throw new LedgerError('Enter the quantity the components produce');
    const comps = bom.components.filter(c => c.itemId && c.qty).map(c => {
      if (c.itemId === id) throw new LedgerError('An item cannot be its own component');
      if (!this.item(c.itemId)) throw new LedgerError('Component item not found');
      return { itemId: c.itemId, godownId: c.godownId && this.godown(c.godownId) ? c.godownId : this.mainGodown().id, qty: Math.round(c.qty) };
    });
    item.bom = { qty: Math.round(bom.qty), components: comps };
    changed(this, 'Altered', 'Bill of Materials', id, item.name); return item.bom;
  };

  B.setPriceLevels = function (names) {
    const clean = [...new Set((names || []).map(n => String(n).trim()).filter(Boolean))];
    this.d.priceLevels = clean; this.log('Altered', 'Price Levels', '', clean.join(', ')); return clean;
  };
  B.savePriceList = function (pl) {
    if (!this.d.priceLevels.includes(pl.level)) throw new LedgerError('Select a price level');
    if (!pl.from) throw new LedgerError('Enter the applicable date');
    const rows = (pl.rows || []).filter(r => r.itemId && r.rate !== undefined).map(r => {
      if (!this.item(r.itemId)) throw new LedgerError('Stock item not found');
      return { itemId: r.itemId, fromQty: Math.max(0, Math.round(r.fromQty || 0)), rate: Math.max(0, Math.round(r.rate || 0)), discBp: Math.max(0, Math.min(10000, Math.round(r.discBp || 0))) };
    });
    let rec = this.d.priceLists.find(x => x.level === pl.level && x.from === pl.from);
    if (rec) rec.rows = rows; else { rec = { id: this.nextId('pl'), level: pl.level, from: pl.from, rows }; this.d.priceLists.push(rec); }
    this.log('Altered', 'Price List', rec.id, pl.level + ' from ' + LK.fmtDate(pl.from)); this._invCache = new Map();
    return rec;
  };
  /** Price-list rate for an item at a level on a date for a quantity: { rate, discBp } or null. */
  B.priceFor = function (itemId, level, date, qty) {
    if (!level) return null;
    const lists = this.d.priceLists.filter(p => p.level === level && p.from <= date).sort((a, b) => b.from.localeCompare(a.from));
    for (const pl of lists) {
      const rows = pl.rows.filter(r => r.itemId === itemId && r.fromQty <= (qty || 0)).sort((a, b) => b.fromQty - a.fromQty);
      if (rows.length) return { rate: rows[0].rate, discBp: rows[0].discBp, listFrom: pl.from };
    }
    return null;
  };

  // ---------------------------------------------------------------- voucher items
  B.validateItems = function (v, base) {
    const f = this.d.features;
    const items = v.items || [];
    for (const x of items) {
      const it = this.item(x.itemId); if (!it) throw new LedgerError('Stock item not found');
      if (!this.godown(x.godownId)) throw new LedgerError('Godown not found for ' + it.name);
      if (!Number.isInteger(x.qty) || x.qty < 0 || (x.qty === 0 && x.dir !== 'phys')) throw new LedgerError('Enter a quantity for ' + it.name);
      if (x.amount < 0 || x.rate < 0) throw new LedgerError('Rate and amount cannot be negative (' + it.name + ')');
      if (it.batchWise && f.batches && !x.batch) throw new LedgerError('Enter the batch for ' + it.name);
      if (!['in', 'out', 'phys', 'order'].includes(x.dir)) throw new LedgerError('Invalid stock direction');
      if ((x.dir === 'order') !== !!(base && base.order)) throw new LedgerError('Order lines are only allowed in order vouchers');
    }
    if (v.orderIds && v.orderIds.length) {
      const side = ['Sales', 'Delivery Note'].includes(base && base.name) ? 'sale' : ['Purchase', 'Receipt Note'].includes(base && base.name) ? 'purchase' : null;
      if (!side) throw new LedgerError('Orders can only be linked to sales, delivery notes, purchases and receipt notes');
      for (const id of v.orderIds) {
        const o = this.voucher(id);
        if (!o || this.orderSide(o) !== side) throw new LedgerError('Linked order not found');
        if (o.partyId && v.partyId && o.partyId !== v.partyId) throw new LedgerError('Order ' + (o.ref || o.number) + ' belongs to another party');
      }
    }
    if (base && base.special === 'sj') {
      if (!items.some(x => x.dir === 'out') && !items.some(x => x.dir === 'in')) throw new LedgerError('Enter source or destination items');
    }
  };
  B.inventoryLine = function (v) {
    const first = v.items[0]; const party = v.partyId && this.ledger(v.partyId);
    const side = this.orderSide ? this.orderSide(v) : null;
    const inQ = v.items.filter(x => x.dir === 'in' || x.dir === 'phys' || (side === 'purchase' && x.dir === 'order')), outQ = v.items.filter(x => x.dir === 'out' || (side === 'sale' && x.dir === 'order'));
    const sumTxt = list => {
      if (!list.length) return '';
      const units = new Set(list.map(x => (this.item(x.itemId) || {}).unitId));
      if (units.size === 1) return this.fmtQty(list.reduce((s, x) => s + x.qty, 0), [...units][0]);
      return list.length + ' items';
    };
    return { particulars: party ? party.name : (first ? (this.item(first.itemId) || {}).name || '' : ''), qtyIn: v.cancelled ? '' : sumTxt(inQ), qtyOut: v.cancelled ? '' : sumTxt(outQ) };
  };
  B.voucherMovesStock = function (v) { return !v.cancelled && !v.optional && !(this.d.features.trackingNumbers && v.trackRef && v.entries.length); };

  // ---------------------------------------------------------------- valuation engine
  /** Stock movements for every item up to `asOf` (inclusive), opening balances first. */
  B.stockEvents = function (asOf, itemId) {
    const ev = new Map();
    const add = (iid, e) => { if (!ev.has(iid)) ev.set(iid, []); ev.get(iid).push(e); };
    for (const it of this.d.items) {
      if (itemId && it.id !== itemId) continue;
      if (!ev.has(it.id)) ev.set(it.id, []);
      (it.opening || []).forEach((o, i) => add(it.id, { date: OPEN_DATE, seq: -1000 + i, dir: 'in', qty: o.qty, value: o.value, godownId: o.godownId, batch: o.batch, mfg: o.mfg, expiry: o.expiry, opening: true, purchase: true }));
    }
    for (const v of this.d.vouchers) {
      if (v.date > asOf || !v.items || !v.items.length || !this.voucherMovesStock(v)) continue;
      const t = this.vtype(v.typeId); const base = t ? t.base : '';
      if (LK.BASE_BY_NAME[base] && LK.BASE_BY_NAME[base].order) continue; // orders do not move stock
      const purchase = base === 'Purchase' || base === 'Receipt Note' || base === 'Material In' || base === 'Stock Journal';
      // a stock journal that moves the same quantity of an item out of one godown/batch and into another is a transfer: it moves stock, not cost
      const transfer = new Set();
      if (base === 'Stock Journal') {
        const net = new Map();
        for (const x of v.items) { const n = net.get(x.itemId) || { in: 0, out: 0 }; if (x.dir === 'in') n.in += x.qty; if (x.dir === 'out') n.out += x.qty; net.set(x.itemId, n); }
        for (const [iid, n] of net) if (n.in && n.in === n.out) transfer.add(iid);
      }
      v.items.forEach((x, i) => {
        if (itemId && x.itemId !== itemId) return;
        add(x.itemId, { date: v.date, seq: v.seq * 100 + i, dir: x.dir, qty: x.qty, value: x.amount, godownId: x.godownId, batch: x.batch, mfg: x.mfg, expiry: x.expiry,
          voucherId: v.id, partyId: v.partyId || (v.entries[0] && v.entries[0].ledgerId) || null, purchase, base, transfer: transfer.has(x.itemId) });
      });
    }
    for (const list of ev.values()) list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq);
    return ev;
  };

  /** Runs one item's movements and returns its state at the end; `range` collects inward/outward totals within [from, to].
      Rates are paise per unit, quantities milli-units, values paise. */
  B.runItem = function (item, events, range) {
    const method = item.costing || 'Avg. Cost';
    const layered = method === 'FIFO' || method === 'LIFO';
    const st = { qty: 0, godowns: new Map(), batches: new Map(), layers: [], deficit: 0, deficitRate: 0, lastRate: 0, lastPurchaseRate: 0, inQty: 0, inVal: 0, outQty: 0, outVal: 0 };
    let A = { fy: 'open', openQty: 0, openVal: 0, inQty: 0, inVal: 0, rate: 0 };
    const avgRate = () => { const q = A.openQty + A.inQty; return q > 0 ? (A.openVal + A.inVal) / (q / Q) : A.rate; };
    const bkey = (g, b) => g + '|' + (b || '');
    const move = (e, sign, q) => {
      st.qty += sign * q;
      st.godowns.set(e.godownId, (st.godowns.get(e.godownId) || 0) + sign * q);
      const k = bkey(e.godownId, e.batch);
      const b = st.batches.get(k) || { godownId: e.godownId, batch: e.batch || '', qty: 0, mfg: '', expiry: '', firstDate: e.date };
      b.qty += sign * q; if (sign > 0 && e.mfg) b.mfg = e.mfg; if (sign > 0 && e.expiry) b.expiry = e.expiry;
      st.batches.set(k, b);
    };
    const curRate = () => {
      if (method === 'Avg. Cost') return avgRate() || st.lastRate;
      if (method === 'Std. Cost') return item.stdCost || 0;
      if (layered && st.layers.length) return st.layers[st.layers.length - 1].rate;
      return st.lastRate;
    };
    const addLayer = (q, rate, date) => {
      if (st.deficit > 0) { const use = Math.min(q, st.deficit); st.deficit -= use; q -= use; }
      if (q > 0) st.layers.push({ qty: q, rate, date });
    };
    const takeLayers = q => {
      while (q > 0 && st.layers.length) {
        const L = method === 'LIFO' ? st.layers[st.layers.length - 1] : st.layers[0];
        const use = Math.min(q, L.qty); L.qty -= use; q -= use; st.deficitRate = L.rate;
        if (L.qty <= 0) { if (method === 'LIFO') st.layers.pop(); else st.layers.shift(); }
      }
      if (q > 0) st.deficit += q;
    };
    for (const e of events) {
      if (method === 'Avg. Cost' && e.date !== OPEN_DATE) {
        const fy = this.fyStart(e.date);
        if (A.fy !== fy) { const r = avgRate() || st.lastRate; A = { fy, openQty: st.qty, openVal: st.qty / Q * r, inQty: 0, inVal: 0, rate: r }; }
      }
      const inRange = range && e.date >= range.from && e.date <= range.to;
      if (e.transfer) { move(e, e.dir === 'in' ? 1 : -1, e.qty); continue; } // godown/batch transfer: quantity moves, cost does not
      if (e.dir === 'in' && (e.base === 'Credit Note' || e.base === 'Rejection In')) {
        // sales return (Tally's default, "treat sales returns as inwards: No"): the goods come back at their current cost,
        // the selling price does not change the cost of stock, and the quantity shows as reduced outwards
        const r = curRate(); move(e, 1, e.qty); if (layered) addLayer(e.qty, r, e.date);
        if (inRange) { st.outQty -= e.qty; st.outVal -= e.value; }
        continue;
      }
      if (e.dir === 'in') {
        const rate = e.qty ? e.value / (e.qty / Q) : 0;
        move(e, 1, e.qty);
        A.inQty += e.qty; A.inVal += e.value;
        if (layered) addLayer(e.qty, rate, e.date);
        if (rate > 0) { st.lastRate = rate; if (e.purchase) st.lastPurchaseRate = rate; }
        if (inRange) { st.inQty += e.qty; st.inVal += e.value; }
      } else if (e.dir === 'out') {
        move(e, -1, e.qty);
        if (layered) takeLayers(e.qty);
        if (inRange) { st.outQty += e.qty; st.outVal += e.value; }
      } else if (e.dir === 'phys') {
        const have = (st.batches.get(bkey(e.godownId, e.batch)) || { qty: 0 }).qty;
        const diff = e.qty - have; const r = curRate();
        if (diff > 0) { move(e, 1, diff); if (layered) addLayer(diff, r, e.date); if (inRange) { st.inQty += diff; st.inVal += diff / Q * r; } }
        else if (diff < 0) { move(e, -1, -diff); if (layered) takeLayers(-diff); if (inRange) st.outQty += -diff; }
      }
    }
    let value, rate;
    if (method === 'Avg. Cost') { rate = (A.openQty + A.inQty) > 0 ? avgRate() : (A.rate || st.lastRate); value = st.qty / Q * rate; }
    else if (layered) {
      value = st.layers.reduce((s, L) => s + L.qty / Q * L.rate, 0) - st.deficit / Q * (st.deficitRate || st.lastRate);
      rate = st.layers.length ? st.layers[st.layers.length - 1].rate : st.lastRate;
    }
    else if (method === 'Std. Cost') { rate = item.stdCost || 0; value = st.qty / Q * rate; }
    else if (method === 'Last Purchase Cost') { rate = st.lastPurchaseRate || st.lastRate; value = st.qty / Q * rate; }
    else { rate = 0; value = 0; }
    st.value = Math.round(value);
    st.rate = st.qty ? Math.round(st.value / (st.qty / Q)) : Math.round(rate || 0);
    return st;
  };

  /** State of every item at the end of `asOf`. Cached until the data changes. */
  B.stockState = function (asOf, opts) {
    opts = opts || {};
    const key = asOf + '|' + (opts.itemId || '') + '|' + (opts.range ? opts.range.from + '>' + opts.range.to : '') + '|' + this.d.editLog.length + '|' + this.d.vouchers.length;
    if (!this._invCache) this._invCache = new Map();
    if (this._invCache.has(key)) return this._invCache.get(key);
    const ev = this.stockEvents(asOf, opts.itemId);
    const out = new Map();
    for (const it of this.d.items) {
      if (opts.itemId && it.id !== opts.itemId) continue;
      out.set(it.id, this.runItem(it, ev.get(it.id) || [], opts.range));
    }
    if (this._invCache.size > 60) this._invCache.clear();
    this._invCache.set(key, out);
    return out;
  };
  /** Total stock value at the end of `date` (before the books begin: opening stock from item masters). */
  B.stockAt = function (date) {
    if (!this.d.items || !this.d.items.length) return 0;
    let s = 0; for (const st of this.stockState(date).values()) s += st.value; return s;
  };
  B.itemRateAt = function (itemId, date) { const st = this.stockState(date, { itemId }).get(itemId); return st ? st.rate : 0; };
  B.itemQtyAt = function (itemId, date, godownId) {
    const st = this.stockState(date, { itemId }).get(itemId); if (!st) return 0;
    return godownId ? (st.godowns.get(godownId) || 0) : st.qty;
  };

  /** Stock Summary rows for [from, to]: opening, inwards, outwards, closing per item. */
  B.stockSummary = function (from, to) {
    const open = this.stockState(LK.addDaysISO(from, -1));
    const close = this.stockState(to, { range: { from, to } });
    const rows = new Map();
    for (const it of this.d.items) {
      const o = open.get(it.id), c = close.get(it.id);
      rows.set(it.id, { item: it, openQty: o.qty, openValue: o.value, openRate: o.rate, inQty: c.inQty, inValue: Math.round(c.inVal), outQty: c.outQty, outValue: Math.round(c.outVal),
        qty: c.qty, value: c.value, rate: c.rate, godowns: c.godowns, batches: c.batches });
    }
    return rows;
  };
  B.stockGroupTotals = function (rows) {
    const tot = new Map(this.d.stockGroups.map(g => [g.id, { openQty: 0, openValue: 0, inQty: 0, inValue: 0, outQty: 0, outValue: 0, qty: 0, value: 0, units: new Set() }]));
    for (const r of rows.values()) {
      let gid = r.item.groupId, guard = 0;
      while (gid && guard++ < 100) {
        const t = tot.get(gid); for (const k of ['openQty', 'openValue', 'inQty', 'inValue', 'outQty', 'outValue', 'qty', 'value']) t[k] += r[k];
        t.units.add(r.item.unitId);
        gid = this.stockGroup(gid).parentId;
      }
    }
    for (const [gid, t] of tot) { const g = this.stockGroup(gid); t.qtyAddable = g.addQty !== false && t.units.size <= 1; t.unitId = [...t.units][0]; }
    return tot;
  };

  /** Stock item vouchers with running quantity. */
  B.itemVouchers = function (itemId, from, to, godownId) {
    const it = this.item(itemId);
    const open = this.stockState(LK.addDaysISO(from, -1), { itemId }).get(itemId);
    const close = this.stockState(to, { itemId, range: { from, to } }).get(itemId);
    const openingQty = godownId ? (open.godowns.get(godownId) || 0) : open.qty;
    const rows = []; let run = openingQty;
    const bk = (g, b) => g + '|' + (b || ''); const held = new Map(); // quantity per godown and batch, for physical stock differences
    for (const [k, b] of open.batches) held.set(k, b.qty);
    for (const v of this.sortedVouchers()) {
      if (v.date < from || v.date > to || !v.items) continue;
      const all = v.items.filter(x => x.itemId === itemId && x.dir !== 'order');
      const lines = all.filter(x => !godownId || x.godownId === godownId);
      const moves = this.voucherMovesStock(v);
      const diffs = new Map(); // physical stock line -> quantity difference at its godown and batch
      for (const x of all) {
        const k = bk(x.godownId, x.batch), have = held.get(k) || 0;
        const d = x.dir === 'in' ? x.qty : x.dir === 'out' ? -x.qty : x.qty - have;
        if (x.dir === 'phys') diffs.set(x, d);
        if (moves) held.set(k, have + d);
      }
      if (!lines.length) continue;
      const t = this.vtype(v.typeId);
      const party = v.partyId ? this.ledger(v.partyId) : (v.entries[0] ? this.ledger(v.entries[0].ledgerId) : null);
      let inQ = 0, inV = 0, outQ = 0, outV = 0;
      for (const x of lines) {
        if (x.dir === 'in') { inQ += x.qty; inV += x.amount; } else if (x.dir === 'out') { outQ += x.qty; outV += x.amount; }
        else { const d = diffs.get(x) || 0; if (d > 0) inQ += d; else outQ -= d; }
      }
      if (moves) run += inQ - outQ;
      rows.push({ voucherId: v.id, date: v.date, particulars: party ? party.name : (t.base === 'Stock Journal' ? (lines.some(x => x.dir === 'in') ? 'Production / Transfer in' : 'Consumption / Transfer out') : t.name),
        type: t.name, number: v.number, inQty: inQ, inValue: inV, outQty: outQ, outValue: outV, closingQty: run, cancelled: v.cancelled, optional: v.optional, noStock: !moves });
    }
    return { item: it, openingQty, openingValue: open.value, closingQty: godownId ? (close.godowns.get(godownId) || 0) : close.qty, closingValue: close.value, rows };
  };

  /** Month-wise inward/outward/closing for one item. */
  B.itemMonthly = function (itemId, from, to) {
    const months = this.register('__none__', from, to);
    return months.map(m => {
      const st = this.stockState(m.to, { itemId, range: { from: m.from, to: m.to } }).get(itemId);
      return { key: m.key, label: m.label, from: m.from, to: m.to, inQty: st.inQty, inValue: Math.round(st.inVal), outQty: st.outQty, outValue: Math.round(st.outVal), qty: st.qty, value: st.value };
    });
  };

  B.godownSummary = function (godownId, to) {
    const ids = godownId ? this.godownsUnder(godownId) : null;
    const st = this.stockState(to);
    const rows = [];
    for (const it of this.d.items) {
      const s = st.get(it.id); let q = 0;
      for (const [g, v] of s.godowns) if (!ids || ids.has(g)) q += v;
      if (q) rows.push({ item: it, qty: q, rate: s.rate, value: Math.round(q / Q * s.rate) });
    }
    return rows.sort((a, b) => a.item.name.localeCompare(b.item.name));
  };
  B.batchSummary = function (to, itemId) {
    const st = this.stockState(to, itemId ? { itemId } : undefined);
    const rows = [];
    for (const it of this.d.items) {
      if (itemId && it.id !== itemId) continue;
      const s = st.get(it.id); if (!s) continue;
      for (const b of s.batches.values()) if (b.qty && (b.batch || it.batchWise)) rows.push({ item: it, batch: b.batch || 'Primary Batch', godownId: b.godownId, qty: b.qty, mfg: b.mfg, expiry: b.expiry, value: Math.round(b.qty / Q * s.rate) });
    }
    return rows.sort((a, b) => a.item.name.localeCompare(b.item.name) || (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  };
  B.reorderStatus = function (to) {
    const st = this.stockState(to);
    return this.d.items.filter(i => i.reorderLevel > 0).map(i => ({ item: i, qty: st.get(i.id).qty, level: i.reorderLevel, short: i.reorderLevel - st.get(i.id).qty }))
      .filter(r => r.short > 0).sort((a, b) => a.item.name.localeCompare(b.item.name));
  };
  B.negativeStock = function (to) {
    const st = this.stockState(to);
    return this.d.items.map(i => ({ item: i, qty: st.get(i.id).qty, value: st.get(i.id).value })).filter(r => r.qty < 0);
  };
  /** Party-wise inward and outward quantities and values for the period. */
  B.movementAnalysis = function (from, to) {
    const ev = this.stockEvents(to);
    const out = new Map();
    for (const it of this.d.items) {
      const m = { item: it, inQty: 0, inValue: 0, outQty: 0, outValue: 0, parties: new Map() };
      for (const e of ev.get(it.id) || []) {
        if (e.date < from || e.date > to || e.dir === 'phys' || e.transfer) continue;
        const k = e.partyId || (e.base === 'Stock Journal' ? '__sj' : '__other');
        const p = m.parties.get(k) || { inQty: 0, inValue: 0, outQty: 0, outValue: 0 };
        if (e.dir === 'in') { m.inQty += e.qty; m.inValue += e.value; p.inQty += e.qty; p.inValue += e.value; }
        else { m.outQty += e.qty; m.outValue += e.value; p.outQty += e.qty; p.outValue += e.value; }
        m.parties.set(k, p);
      }
      out.set(it.id, m);
    }
    return out;
  };
  /** Ageing of closing stock by inward date (first in, first out), in day buckets. */
  B.ageing = function (to, buckets) {
    buckets = buckets || [30, 60, 90, 180];
    const ev = this.stockEvents(to); const st = this.stockState(to);
    const toMs = Date.parse(to);
    const rows = [];
    for (const it of this.d.items) {
      const layers = []; let deficit = 0;
      for (const e of ev.get(it.id) || []) {
        if (e.transfer) continue;
        if (e.dir === 'in') { let q = e.qty; if (deficit) { const u = Math.min(q, deficit); deficit -= u; q -= u; } if (q) layers.push({ qty: q, date: e.date === OPEN_DATE ? this.company.booksFrom : e.date }); }
        else if (e.dir === 'out') { let q = e.qty; while (q > 0 && layers.length) { const u = Math.min(q, layers[0].qty); layers[0].qty -= u; q -= u; if (!layers[0].qty) layers.shift(); } deficit += q; }
      }
      const b = new Array(buckets.length + 1).fill(0);
      for (const L of layers) {
        const days = Math.floor((toMs - Date.parse(L.date)) / 864e5);
        let i = buckets.findIndex(x => days <= x); if (i < 0) i = buckets.length;
        b[i] += L.qty;
      }
      const s = st.get(it.id);
      if (s.qty) rows.push({ item: it, qty: s.qty, value: s.value, rate: s.rate, buckets: b });
    }
    return { buckets, rows };
  };
  /** Last rate this party was charged (sale) or paid (purchase) for an item. */
  B.lastRate = function (itemId, partyId, side) {
    const list = this.sortedVouchers();
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i]; if (v.cancelled || !v.items) continue;
      const t = this.vtype(v.typeId); const b = LK.BASE_BY_NAME[t.base];
      if (!b || b.priceSide !== side || (partyId && v.partyId !== partyId)) continue;
      const x = v.items.find(y => y.itemId === itemId && y.rate);
      if (x) return { rate: x.rate, date: v.date, voucher: t.name + ' No. ' + v.number };
    }
    return null;
  };
  /** Everything the Stock Query (Alt+S) screen shows for an item. */
  B.stockQuery = function (itemId, date) {
    const it = this.item(itemId); const st = this.stockState(date, { itemId }).get(itemId);
    const godowns = [...st.godowns].filter(([, q]) => q).map(([g, q]) => ({ godown: (this.godown(g) || {}).name, qty: q }));
    const batches = [...st.batches.values()].filter(b => b.qty && b.batch).map(b => ({ batch: b.batch, godown: (this.godown(b.godownId) || {}).name, qty: b.qty, expiry: b.expiry }));
    const lp = this.lastRate(itemId, null, 'purchase'), ls = this.lastRate(itemId, null, 'sale');
    const prices = this.d.priceLevels.map(l => ({ level: l, price: this.priceFor(itemId, l, date, 0) })).filter(x => x.price);
    return { item: it, qty: st.qty, value: st.value, rate: st.rate, godowns, batches, lastPurchase: lp, lastSale: ls, prices };
  };

  // ---------------------------------------------------------------- Tally XML: inventory masters and voucher items
  function xmlQty(s) { const m = /-?\d[\d,]*\.?\d*/.exec(String(s || '')); return m ? Math.round(parseFloat(m[0].replace(/,/g, '')) * Q) : 0; }
  function xmlRate(s) { const m = /-?\d[\d,]*\.?\d*/.exec(String(s || '')); return m ? Math.round(parseFloat(m[0].replace(/,/g, '')) * 100) : 0; }
  const TALLY_COSTING = { 'avg. cost': 'Avg. Cost', 'average cost': 'Avg. Cost', 'fifo': 'FIFO', 'fifo perpetual': 'FIFO', 'lifo annual': 'LIFO', 'lifo perpetual': 'LIFO', 'lifo': 'LIFO',
    'std. cost': 'Std. Cost', 'standard cost': 'Std. Cost', 'last purchase cost': 'Last Purchase Cost', 'at zero cost': 'At Zero Cost', 'zero cost': 'At Zero Cost' };
  LK.HOOKS.xmlMasters = function (books, doc, sum, X) {
    sum.units = 0; sum.stockGroups = 0; sum.stockItems = 0; sum.godowns = 0; sum.categories = 0;
    for (const n of X.xmlFindAll(doc, 'UNIT')) {
      const name = X.nameOf(n); if (!name || books.unitBySymbol(name)) continue;
      if (X.yes(X.xmlText(n, 'ISSIMPLEUNIT')) || !X.xmlText(n, 'BASEUNITS')) {
        try { books.createUnit({ symbol: name, formalName: X.xmlText(n, 'ORIGINALNAME') || name, decimals: parseInt(X.xmlText(n, 'DECIMALPLACES') || '0', 10) || 0 }); sum.units++; } catch (e) { sum.skipped.push('Unit "' + name + '": ' + e.message); }
      }
    }
    for (const n of X.xmlFindAll(doc, 'UNIT')) {
      const name = X.nameOf(n); if (!name || books.unitBySymbol(name) || X.yes(X.xmlText(n, 'ISSIMPLEUNIT'))) continue;
      const a = books.unitBySymbol(X.xmlText(n, 'BASEUNITS')), b = books.unitBySymbol(X.xmlText(n, 'ADDITIONALUNITS'));
      if (a && b) { try { books.createUnit({ compound: true, firstId: a.id, secondId: b.id, conv: X.xmlNum(X.xmlText(n, 'CONVERSION')) }); sum.units++; } catch (e) { sum.skipped.push('Unit "' + name + '": ' + e.message); } }
    }
    const multiPass = (tag, exists, create, label, counter) => {
      let pending = X.xmlFindAll(doc, tag).filter(n => X.nameOf(n));
      for (let pass = 0; pass < 20 && pending.length; pass++) {
        const next = [];
        for (const n of pending) {
          const name = X.nameOf(n); if (exists(name)) continue;
          const parent = X.xmlText(n, 'PARENT');
          if (parent && parent.toLowerCase() !== 'primary' && !exists(parent)) { next.push(n); continue; }
          try { create(n, name, parent); sum[counter]++; } catch (e) { sum.skipped.push(label + ' "' + name + '": ' + e.message); }
        }
        if (next.length === pending.length) { next.forEach(n => sum.skipped.push(label + ' "' + X.nameOf(n) + '": parent not found')); break; }
        pending = next;
      }
    };
    multiPass('STOCKGROUP', nm => !!books.stockGroupByName(nm), (n, name, parent) => books.createStockGroup({ name, parentId: parent && books.stockGroupByName(parent) ? books.stockGroupByName(parent).id : null, addQty: X.xmlText(n, 'ISADDABLE') ? X.yes(X.xmlText(n, 'ISADDABLE')) : true }), 'Stock group', 'stockGroups');
    multiPass('STOCKCATEGORY', nm => !!books.categoryByName(nm), (n, name, parent) => books.createStockCategory({ name, parentId: parent && books.categoryByName(parent) ? books.categoryByName(parent).id : null }), 'Stock category', 'categories');
    multiPass('GODOWN', nm => !!books.godownByName(nm), (n, name, parent) => books.createGodown({ name, parentId: parent && books.godownByName(parent) ? books.godownByName(parent).id : null }), 'Godown', 'godowns');
    if (sum.godowns) books.d.features.multiGodowns = true;
    for (const n of X.xmlFindAll(doc, 'STOCKITEM')) {
      const name = X.nameOf(n); if (!name || books.itemByName(name)) continue;
      const unitName = X.xmlText(n, 'BASEUNITS');
      let u = books.unitBySymbol(unitName);
      if (!u && unitName) { u = books.createUnit({ symbol: unitName, decimals: 0 }); sum.units++; }
      if (!u) { sum.skipped.push('Stock item "' + name + '": no unit'); continue; }
      const parent = books.stockGroupByName(X.xmlText(n, 'PARENT')); const cat = books.categoryByName(X.xmlText(n, 'CATEGORY'));
      const opening = [];
      const allocs = X.xmlFindAll(n, 'BATCHALLOCATIONS.LIST').filter(a => xmlQty(X.xmlText(a, 'OPENINGBALANCE')));
      if (allocs.length) for (const a of allocs) {
        const g = books.godownByName(X.xmlText(a, 'GODOWNNAME')) || books.mainGodown(); const bn = X.xmlText(a, 'BATCHNAME');
        opening.push({ godownId: g.id, batch: /^primary batch$/i.test(bn) ? '' : bn, qty: xmlQty(X.xmlText(a, 'OPENINGBALANCE')), value: Math.round(Math.abs(X.xmlNum(X.xmlText(a, 'OPENINGVALUE'))) * 100), rate: xmlRate(X.xmlText(a, 'OPENINGRATE')) });
      } else if (xmlQty(X.xmlText(n, 'OPENINGBALANCE'))) {
        opening.push({ godownId: books.mainGodown().id, qty: xmlQty(X.xmlText(n, 'OPENINGBALANCE')), value: Math.round(Math.abs(X.xmlNum(X.xmlText(n, 'OPENINGVALUE'))) * 100), rate: xmlRate(X.xmlText(n, 'OPENINGRATE')) });
      }
      const batchWise = opening.some(o => o.batch);
      try {
        books.createItem({ name, unitId: u.id, groupId: parent ? parent.id : null, categoryId: cat ? cat.id : null, costing: TALLY_COSTING[(X.xmlText(n, 'COSTINGMETHOD') || '').toLowerCase()] || 'Avg. Cost',
          batchWise, opening });
        sum.stockItems++;
        if (batchWise) books.d.features.batches = true;
      } catch (e) { sum.skipped.push('Stock item "' + name + '": ' + e.message); }
    }
    if (sum.stockItems) books.d.features.maintainInventory = true;
  };
  LK.HOOKS.xmlVoucherItems = function (books, n, t, X) {
    const base = LK.BASE_BY_NAME[t.base] || {};
    const items = [];
    const listTags = ['ALLINVENTORYENTRIES.LIST', 'INVENTORYENTRIES.LIST', 'INVENTORYENTRIESIN.LIST', 'INVENTORYENTRIESOUT.LIST'];
    for (const c of n.children) {
      if (!listTags.includes(c.name)) continue;
      const iname = X.xmlText(c, 'STOCKITEMNAME'); if (!iname) continue;
      const it = books.itemByName(iname); if (!it) throw new LedgerError('stock item "' + iname + '" not found');
      let dir;
      if (c.name === 'INVENTORYENTRIESIN.LIST') dir = 'in'; else if (c.name === 'INVENTORYENTRIESOUT.LIST') dir = 'out';
      else if (base.inv === 'phys') dir = 'phys';
      else if (base.inv === 'in' || base.inv === 'out') dir = base.inv;
      else dir = X.yes(X.xmlText(c, 'ISDEEMEDPOSITIVE')) ? 'in' : 'out';
      const rate = xmlRate(X.xmlText(c, 'RATE'));
      const allocs = X.xmlFindAll(c, 'BATCHALLOCATIONS.LIST').filter(a => X.xmlText(a, 'ACTUALQTY') || X.xmlText(a, 'BILLEDQTY'));
      const push = (godownName, batchName, qtyStr, amtStr) => {
        const g = books.godownByName(godownName) || books.mainGodown();
        const qty = Math.abs(xmlQty(qtyStr));
        const amount = Math.round(Math.abs(X.xmlNum(amtStr)) * 100) || (rate ? lineAmount(qty, rate, 0) : 0);
        items.push({ itemId: it.id, godownId: g.id, batch: /^primary batch$/i.test(batchName || '') ? '' : (batchName || ''), qty, rate: rate || (qty ? Math.round(amount / (qty / Q)) : 0), discBp: 0, amount, dir });
      };
      if (allocs.length) allocs.forEach(a => push(X.xmlText(a, 'GODOWNNAME'), X.xmlText(a, 'BATCHNAME'), X.xmlText(a, 'ACTUALQTY') || X.xmlText(a, 'BILLEDQTY'), X.xmlText(a, 'AMOUNT')));
      else push('', '', X.xmlText(c, 'ACTUALQTY') || X.xmlText(c, 'BILLEDQTY'), X.xmlText(c, 'AMOUNT'));
    }
    if (!items.length) return null;
    const partyName = X.xmlText(n, 'PARTYLEDGERNAME');
    const party = partyName ? books.ledgerByName(partyName) : null;
    let alloc = null;
    const acc = X.xmlFindAll(n, 'ACCOUNTINGALLOCATIONS.LIST')[0];
    if (acc) alloc = books.ledgerByName(X.xmlText(acc, 'LEDGERNAME'));
    return { items, partyId: party ? party.id : null, allocLedgerId: alloc ? alloc.id : null };
  };

  // ---------------------------------------------------------------- order processing
  const FULFIL = { sale: ['Sales', 'Delivery Note'], purchase: ['Purchase', 'Receipt Note'] };
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  /** 'sale' or 'purchase' for Sales/Purchase Order vouchers, otherwise null. */
  B.orderSide = function (v) { const t = v && this.vtype(v.typeId); const b = t && LK.BASE_BY_NAME[t.base]; return b && b.order ? b.order : null; };
  B.orderNo = function (o) { return o.ref || String(o.number); };
  /** Ordered and fulfilled quantities per order and item. Fulfilment comes from linked vouchers that move stock
      (a tracked invoice counts through its delivery or receipt note). A voucher linked to several orders fills the oldest first. */
  B.orderTracking = function (asOf) {
    const map = new Map();
    for (const o of this.sortedVouchers()) {
      const side = this.orderSide(o);
      if (!side || o.cancelled || o.optional || (asOf && o.date > asOf)) continue;
      const lines = new Map();
      for (const x of o.items || []) {
        const l = lines.get(x.itemId) || { itemId: x.itemId, ordered: 0, fulfilled: 0, amount: 0, rate: x.rate, discBp: x.discBp || 0, godownId: x.godownId, due: o.dueDate || '' };
        l.ordered += x.qty; l.amount += x.amount; lines.set(x.itemId, l);
      }
      map.set(o.id, { order: o, side, lines, links: [] });
    }
    for (const v of this.sortedVouchers()) {
      if (!v.orderIds || !v.orderIds.length || !v.items || !this.voucherMovesStock(v) || (asOf && v.date > asOf)) continue;
      const t = this.vtype(v.typeId);
      const side = FULFIL.sale.includes(t.base) ? 'sale' : FULFIL.purchase.includes(t.base) ? 'purchase' : null;
      if (!side) continue;
      const dir = side === 'sale' ? 'out' : 'in';
      const targets = v.orderIds.map(id => map.get(id)).filter(o => o && o.side === side);
      const qty = new Map();
      for (const x of v.items) if (x.dir === dir) qty.set(x.itemId, (qty.get(x.itemId) || 0) + x.qty);
      for (const [itemId, q0] of qty) {
        let q = q0;
        const withItem = targets.filter(o => o.lines.has(itemId));
        withItem.forEach((o, i) => {
          const l = o.lines.get(itemId);
          const take = i === withItem.length - 1 ? q : Math.min(q, Math.max(0, l.ordered - l.fulfilled));
          if (take > 0) { l.fulfilled += take; o.links.push({ voucherId: v.id, date: v.date, itemId, qty: take }); q -= take; }
        });
      }
    }
    return map;
  };
  /** Pending order lines (Sales/Purchase Orders Outstanding). */
  B.ordersOutstanding = function (side, asOf, opts) {
    opts = opts || {};
    const rows = [];
    for (const o of this.orderTracking(asOf).values()) {
      if (o.side !== side || (o.order.orderClosed && !opts.includeClosed)) continue;
      if (opts.partyId && o.order.partyId !== opts.partyId) continue;
      for (const l of o.lines.values()) {
        const pending = l.ordered - l.fulfilled;
        if (pending <= 0 || (opts.itemId && l.itemId !== opts.itemId)) continue;
        const due = l.due || o.order.date;
        rows.push({ orderId: o.order.id, orderNo: this.orderNo(o.order), date: o.order.date, partyId: o.order.partyId, itemId: l.itemId, godownId: l.godownId,
          ordered: l.ordered, fulfilled: l.fulfilled, pending, rate: l.rate, discBp: l.discBp, value: lineAmount(pending, l.rate, l.discBp),
          due, overdue: asOf && asOf > due ? daysBetween(due, asOf) : 0 });
      }
    }
    return rows.sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : a.date < b.date ? -1 : 1);
  };
  /** Orders of a party that still have pending quantities (for the Order No(s) list during entry). */
  B.pendingOrders = function (side, partyId, asOf, exceptVoucherId) {
    const track = this.orderTracking(asOf);
    if (exceptVoucherId) { // re-opening a voucher: its own fulfilment is still pending for it
      const v = this.voucher(exceptVoucherId);
      if (v) for (const o of track.values()) for (const k of o.links.filter(x => x.voucherId === v.id)) { const l = o.lines.get(k.itemId); if (l) l.fulfilled -= k.qty; }
    }
    const out = [];
    for (const o of track.values()) {
      if (o.side !== side || o.order.orderClosed || (partyId && o.order.partyId !== partyId)) continue;
      const lines = [...o.lines.values()].filter(l => l.ordered > l.fulfilled).map(l => Object.assign({}, l, { pending: l.ordered - l.fulfilled }));
      if (lines.length) out.push({ order: o.order, orderNo: this.orderNo(o.order), lines });
    }
    return out;
  };
  B.orderStatus = function (o, asOf) {
    if (o.cancelled) return 'Cancelled';
    if (o.orderClosed) return 'Closed';
    const tr = this.orderTracking(asOf).get(o.id); if (!tr) return '';
    const ls = [...tr.lines.values()];
    if (ls.every(l => l.fulfilled >= l.ordered)) return 'Fulfilled';
    return ls.some(l => l.fulfilled > 0) ? 'Partly fulfilled' : 'Pending';
  };
  B.closeOrder = function (id, closed) {
    const o = this.voucher(id); if (!o || !this.orderSide(o)) throw new LedgerError('Order not found');
    o.orderClosed = closed !== false; o.updatedAt = this.nowISO();
    this.log(o.orderClosed ? 'Closed' : 'Reopened', 'Order', o.id, this.voucherLabel(o));
  };

  Object.assign(LK, { COSTING, QTY_UNIT: Q, lineAmount, OPEN_DATE });
  if (typeof module !== 'undefined' && module.exports) module.exports = LK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
