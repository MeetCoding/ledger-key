/* Inventory screens: masters (units, stock groups, categories, godowns, stock items, BoM, price levels, price lists), stock reports, Stock Query. */
'use strict';

const QU = () => LK.QTY_UNIT;
const invOff = () => !(App.books && App.books.d.features.maintainInventory);
const INV_OFF_MSG = 'Turn on "Maintain inventory" in Company Features (F11)';

/* ---------------------------------------------------------------- master forms */
function unitForm(id, opts) {
  opts = opts || {};
  const b = App.books; const u = id ? b.unit(id) : null;
  const simpleUnits = () => ({ title: 'List of Units', items: b.d.units.filter(x => !x.compound).map(x => ({ label: x.symbol, sub: x.formalName })) });
  return new FormScreen(u ? 'Unit Alteration' : 'Unit Creation', {
    heading: u ? 'Unit Alteration' : 'Unit Creation', kind: 'unit',
    values: u ? { type: u.compound ? 'Compound' : 'Simple', symbol: u.symbol, formalName: u.formalName, uqc: u.uqc || '', decimals: u.decimals || 0,
      first: u.compound ? b.unit(u.firstId).symbol : '', conv: u.conv || 0, second: u.compound ? b.unit(u.secondId).symbol : '' } : { type: 'Simple', symbol: opts.name || '', decimals: 0 },
    fields: [
      { key: 'type', label: 'Type', type: 'select', required: true, readonly: !!u, list: () => ({ title: 'Types of Units', items: [{ label: 'Simple' }, { label: 'Compound' }] }) },
      { key: 'symbol', label: 'Symbol', type: 'text', required: true, visible: v => v.type !== 'Compound' },
      { key: 'formalName', label: 'Formal name', type: 'text', visible: v => v.type !== 'Compound' },
      { key: 'uqc', label: 'Unit Quantity Code (UQC)', type: 'select', visible: v => v.type !== 'Compound', help: 'Reported in the GSTR-1 HSN summary',
        list: () => ({ title: 'Unit Quantity Codes', items: [{ label: 'Not Applicable' }].concat(LK.GST_UQC.map(x => ({ label: x }))) }) },
      { key: 'decimals', label: 'Number of decimal places', type: 'number', cls: 'tiny', visible: v => v.type !== 'Compound', showZero: true },
      { key: 'first', label: 'First unit', type: 'select', required: true, readonly: !!u, list: simpleUnits, visible: v => v.type === 'Compound' },
      { key: 'conv', label: 'Conversion', type: 'number', readonly: !!u, visible: v => v.type === 'Compound' },
      { key: 'second', label: 'Second unit', type: 'select', required: true, readonly: !!u, list: simpleUnits, visible: v => v.type === 'Compound' }
    ],
    onAccept: v => {
      let res;
      if (v.uqc === 'Not Applicable') v.uqc = '';
      if (u) res = b.alterUnit(u.id, { symbol: v.symbol, formalName: v.formalName, decimals: v.decimals, uqc: v.uqc });
      else if (v.type === 'Compound') res = b.createUnit({ compound: true, firstId: (b.unitBySymbol(v.first) || {}).id, secondId: (b.unitBySymbol(v.second) || {}).id, conv: v.conv });
      else res = b.createUnit({ symbol: v.symbol, formalName: v.formalName, decimals: v.decimals, uqc: v.uqc });
      App.persist(); Toast.show((u ? 'Unit altered: ' : 'Unit created: ') + res.symbol); return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: u ? () => { b.deleteUnit(u.id); App.persist(); } : null
  });
}

function stockGroupForm(id, opts) {
  opts = opts || {};
  const b = App.books; const g = id ? b.stockGroup(id) : null;
  const exclude = g ? b.stockGroupsUnder(g.id) : new Set();
  return new FormScreen(g ? 'Stock Group Alteration' : 'Stock Group Creation', {
    heading: g ? 'Stock Group Alteration' : 'Stock Group Creation', kind: 'stock group', labelWidth: '250px',
    values: g ? { name: g.name, alias: g.alias, under: g.parentId ? b.stockGroup(g.parentId).name : 'Primary', addQty: g.addQty !== false ? 'Yes' : 'No' } : { name: opts.name || '', under: 'Primary', addQty: 'Yes' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'under', label: 'Under', type: 'select', required: true, list: () => ({ title: 'List of Stock Groups', items: [{ label: 'Primary' }].concat(b.d.stockGroups.filter(x => !exclude.has(x.id)).map(x => ({ label: x.name }))) }) },
      { key: 'addQty', label: 'Should quantities of items be added', type: 'yesno' }
    ],
    onAccept: v => {
      const parent = v.under === 'Primary' ? null : b.stockGroupByName(v.under);
      const f = { name: v.name, alias: v.alias, parentId: parent ? parent.id : null, addQty: v.addQty };
      const res = g ? b.alterStockGroup(g.id, f) : b.createStockGroup(f);
      App.persist(); Toast.show((g ? 'Stock group altered: ' : 'Stock group created: ') + res.name); return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: g ? () => { b.deleteStockGroup(g.id); App.persist(); } : null
  });
}

function stockCategoryForm(id, opts) {
  opts = opts || {};
  const b = App.books; const c = id ? b.stockCategory(id) : null;
  return new FormScreen(c ? 'Stock Category Alteration' : 'Stock Category Creation', {
    heading: c ? 'Stock Category Alteration' : 'Stock Category Creation', kind: 'stock category',
    values: c ? { name: c.name, alias: c.alias, under: c.parentId ? b.stockCategory(c.parentId).name : 'Primary' } : { name: opts.name || '', under: 'Primary' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'under', label: 'Under', type: 'select', required: true, list: () => ({ title: 'List of Stock Categories', items: [{ label: 'Primary' }].concat(b.d.stockCategories.filter(x => !c || x.id !== c.id).map(x => ({ label: x.name }))) }) }
    ],
    onAccept: v => {
      const parent = v.under === 'Primary' ? null : b.categoryByName(v.under);
      const f = { name: v.name, alias: v.alias, parentId: parent ? parent.id : null };
      const res = c ? b.alterStockCategory(c.id, f) : b.createStockCategory(f);
      App.persist(); Toast.show((c ? 'Stock category altered: ' : 'Stock category created: ') + res.name); return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: c ? () => { b.deleteStockCategory(c.id); App.persist(); } : null
  });
}

function godownForm(id, opts) {
  opts = opts || {};
  const b = App.books; const g = id ? b.godown(id) : null;
  const exclude = g ? b.godownsUnder(g.id) : new Set();
  return new FormScreen(g ? 'Godown Alteration' : 'Godown Creation', {
    heading: g ? 'Godown Alteration' : 'Godown Creation', kind: 'godown',
    values: g ? { name: g.name, alias: g.alias, under: g.parentId ? b.godown(g.parentId).name : 'Primary', thirdParty: g.thirdParty || 'No' } : { name: opts.name || '', under: 'Primary', thirdParty: 'No' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'under', label: 'Under', type: 'select', required: true, readonly: g && g.predefined, list: () => ({ title: 'List of Godowns', items: [{ label: 'Primary' }].concat(b.d.godowns.filter(x => !exclude.has(x.id)).map(x => ({ label: x.name }))) }) },
      { key: 'thirdParty', label: 'Third-party stock', type: 'select', list: () => ({ title: 'Third-party stock', items: ['No', 'Our stock with third party', 'Third party stock with us'].map(x => ({ label: x })) }) }
    ],
    onAccept: v => {
      const parent = v.under === 'Primary' ? null : b.godownByName(v.under);
      const f = { name: v.name, alias: v.alias, parentId: parent ? parent.id : null, thirdParty: v.thirdParty || 'No' };
      const res = g ? b.alterGodown(g.id, f) : b.createGodown(f);
      App.persist(); Toast.show((g ? 'Godown altered: ' : 'Godown created: ') + res.name); return res;
    },
    after: res => { if (opts.onCreated) opts.onCreated(res); App.pop(); },
    onDelete: g && !g.predefined ? () => { b.deleteGodown(g.id); App.persist(); } : null
  });
}

function itemForm(id, opts) {
  opts = opts || {};
  const b = App.books; const it = id ? b.item(id) : null; const F = b.d.features;
  const op = it && it.opening && it.opening.length ? it.opening : [];
  const multiAlloc = op.length > 1;
  const unitSym = uid => (b.unit(uid) || {}).symbol || '';
  const values = it ? {
    name: it.name, alias: it.alias, group: it.groupId ? b.stockGroup(it.groupId).name : 'Primary', category: it.categoryId ? b.stockCategory(it.categoryId).name : 'Not Applicable',
    unit: unitSym(it.unitId), altUnit: it.altUnitId ? unitSym(it.altUnitId) : 'Not Applicable', altBase: it.altConv ? it.altConv.base : 0, altAlt: it.altConv ? it.altConv.alt : 0,
    partNo: it.partNo, hsn: it.hsn, costing: it.costing, batchWise: it.batchWise ? 'Yes' : 'No', trackMfg: it.trackMfg ? 'Yes' : 'No', useExpiry: it.useExpiry ? 'Yes' : 'No',
    stdCost: it.stdCost, stdPrice: it.stdPrice, reorderLevel: it.reorderLevel / QU(), setBom: 'No',
    openQty: op.reduce((s, o) => s + o.qty, 0) / QU(), openRate: op.length === 1 ? op[0].rate : (op.length ? Math.round(op.reduce((s, o) => s + o.value, 0) / (op.reduce((s, o) => s + o.qty, 0) / QU())) : 0),
    openValue: op.reduce((s, o) => s + o.value, 0), openGodown: op[0] ? (b.godown(op[0].godownId) || b.mainGodown()).name : b.mainGodown().name, openBatch: op[0] ? op[0].batch : '', openExpiry: op[0] ? op[0].expiry : ''
  } : { name: opts.name || '', group: 'Primary', category: 'Not Applicable', unit: b.d.units[0] ? b.d.units[0].symbol : '', altUnit: 'Not Applicable', costing: 'Avg. Cost',
    batchWise: 'No', trackMfg: 'No', useExpiry: 'No', setBom: 'No', openGodown: b.mainGodown().name };
  const units = () => ({ title: 'List of Units', items: b.d.units.map(u => ({ label: u.symbol, sub: u.formalName })) });
  const gi = (it && it.gst) || {}; const hist = gi.history || []; const cur = hist.length ? hist[hist.length - 1] : null;
  Object.assign(values, { gstClass: gi.classId && b.gstClass(gi.classId) ? b.gstClass(gi.classId).name : 'Not Applicable', gstTaxability: cur ? cur.taxability : 'Not Applicable',
    gstRate: cur ? cur.rate / 100 : 0, gstCess: cur ? cur.cessRate / 100 : 0, gstFrom: cur ? (cur.from || b.company.booksFrom) : b.company.booksFrom, gstType: gi.type || 'Goods' });
  const gstOn = () => b.gstOn();
  const ownRate = v => gstOn() && (!v.gstClass || v.gstClass === 'Not Applicable');
  const form = new FormScreen(it ? 'Stock Item Alteration' : 'Stock Item Creation', {
    heading: it ? 'Stock Item Alteration' : 'Stock Item Creation', kind: 'stock item', labelWidth: '210px', values,
    subtitle: multiAlloc ? 'Opening stock has ' + op.length + ' godown/batch allocations (imported) and is shown as a total.' : '',
    keys: { 'Alt+B': () => { if (it) App.push(bomScreen(it.id)); else Toast.show('Save the item first, then press Alt+B in alteration'); } },
    buttons: [{ key: 'Alt+B', label: 'Bill of Materials', run: () => { if (it) App.push(bomScreen(it.id)); else Toast.show('Save the item first, then press Alt+B in alteration'); }, off: !it || !F.bom }],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'alias', label: '(alias)', type: 'text' },
      { key: 'group', label: 'Under', type: 'select', required: true, list: () => ({ title: 'List of Stock Groups', items: [{ label: 'Primary' }].concat(b.d.stockGroups.map(g => ({ label: g.name }))),
        onCreate: typed => Actions.createStockGroup({ name: typed, onCreated: g => { form.pendingSelect = { key: 'group', label: g.name }; } }), createLabel: 'Stock Group' }) },
      { key: 'category', label: 'Category', type: 'select', visible: () => b.d.stockCategories.length > 0, list: () => ({ title: 'List of Categories', items: [{ label: 'Not Applicable' }].concat(b.d.stockCategories.map(c => ({ label: c.name }))) }) },
      { key: 'unit', label: 'Units', type: 'select', required: true, readonly: !!(it && b.itemInVouchers(it.id)), list: () => Object.assign(units(), { onCreate: typed => Actions.createUnit({ name: typed, onCreated: u => { form.pendingSelect = { key: 'unit', label: u.symbol }; } }), createLabel: 'Unit' }) },
      { key: 'altUnit', label: 'Alternate units', type: 'select', list: () => ({ title: 'List of Units', items: [{ label: 'Not Applicable' }].concat(units().items) }) },
      { key: 'altBase', label: 'Conversion: where', type: 'number', cls: 'short', visible: v => v.altUnit && v.altUnit !== 'Not Applicable', help: 'units of the main unit…' },
      { key: 'altAlt', label: '= alternate units', type: 'number', cls: 'short', visible: v => v.altUnit && v.altUnit !== 'Not Applicable' },
      { key: 'partNo', label: 'Part number', type: 'text', cls: 'short' },
      { key: 'hsn', label: 'HSN/SAC', type: 'text', cls: 'short', help: 'Printed on invoices and reported in the GSTR-1 HSN summary' },
      { key: 'gstClass', label: 'GST classification', type: 'select', col: 'right', sect: 'GST Details', visible: gstOn,
        list: () => ({ title: 'GST Classifications', items: [{ label: 'Not Applicable' }].concat(b.d.gstClasses.map(c => ({ label: c.name, sub: (c.hsn || '') + ' ' + (c.taxability === 'Taxable' ? c.rate / 100 + '%' : c.taxability) }))),
          onCreate: typed => Actions.createGstClass({ name: typed, onCreated: c => { form.pendingSelect = { key: 'gstClass', label: c.name }; } }), createLabel: 'GST Classification' }) },
      { key: 'gstTaxability', label: 'Taxability', type: 'select', col: 'right', visible: ownRate, list: () => ({ title: 'Taxability', items: ['Not Applicable'].concat(LK.GST_TAXABILITY).map(x => ({ label: x })) }) },
      { key: 'gstRate', label: 'GST rate (%)', type: 'number', col: 'right', cls: 'short', showZero: true, visible: v => ownRate(v) && v.gstTaxability === 'Taxable' },
      { key: 'gstCess', label: 'Cess (%)', type: 'number', col: 'right', cls: 'short', visible: v => ownRate(v) && v.gstTaxability === 'Taxable' },
      { key: 'gstFrom', label: 'Applicable from', type: 'date', col: 'right', cls: 'short', visible: v => ownRate(v) && v.gstTaxability !== 'Not Applicable',
        help: (hist.length ? 'History: ' + gstHistoryText(hist) + '. ' : '') + 'A new date adds a rate change; the same date corrects the rate' },
      { key: 'gstType', label: 'Type of supply', type: 'select', col: 'right', visible: gstOn, list: () => ({ title: 'Type of Supply', items: [{ label: 'Goods' }, { label: 'Services' }] }) },
      { key: 'batchWise', label: 'Maintain in batches', type: 'yesno', col: 'right', sect: 'Behaviour', visible: () => F.batches },
      { key: 'trackMfg', label: 'Track date of manufacture', type: 'yesno', col: 'right', visible: v => F.batches && v.batchWise === 'Yes' },
      { key: 'useExpiry', label: 'Use expiry dates', type: 'yesno', col: 'right', visible: v => F.batches && v.batchWise === 'Yes' },
      { key: 'costing', label: 'Costing method', type: 'select', col: 'right', required: true, list: () => ({ title: 'Costing Methods', items: LK.COSTING.map(c => ({ label: c })) }) },
      { key: 'stdCost', label: 'Standard cost (rate)', type: 'amount', col: 'right', cls: 'short' },
      { key: 'stdPrice', label: 'Standard selling price', type: 'amount', col: 'right', cls: 'short' },
      { key: 'reorderLevel', label: 'Reorder level (quantity)', type: 'number', col: 'right', cls: 'short' },
      { key: 'setBom', label: 'Set components (BoM) after saving', type: 'yesno', col: 'right', visible: () => F.bom && !it },
      { key: 'openQty', label: 'Opening Balance: Quantity', type: 'number', col: 'bottom', cls: 'short', readonly: multiAlloc,
        onChange: f => { const q = f.values.openQty || 0, r = f.values.openRate || 0; if (q && r) { f.values.openValue = Math.round(q * r); f.inputs.openValue.value = LK.fmtAmount(f.values.openValue); } } },
      { key: 'openRate', label: 'Rate', type: 'amount', col: 'bottom', cls: 'short', readonly: multiAlloc,
        onChange: f => { const q = f.values.openQty || 0, r = f.values.openRate || 0; f.values.openValue = Math.round(q * r); f.inputs.openValue.value = f.values.openValue ? LK.fmtAmount(f.values.openValue) : ''; } },
      { key: 'openValue', label: 'Value', type: 'amount', col: 'bottom', cls: 'short', readonly: multiAlloc },
      { key: 'openGodown', label: 'Godown', type: 'select', col: 'bottom', readonly: multiAlloc, visible: v => F.multiGodowns && v.openQty > 0, list: () => ({ title: 'List of Godowns', items: b.d.godowns.map(g => ({ label: g.name })) }) },
      { key: 'openBatch', label: 'Batch', type: 'text', col: 'bottom', cls: 'short', readonly: multiAlloc, visible: v => F.batches && v.batchWise === 'Yes' && v.openQty > 0 },
      { key: 'openExpiry', label: 'Expiry date', type: 'date', col: 'bottom', cls: 'short', readonly: multiAlloc, visible: v => F.batches && v.batchWise === 'Yes' && v.useExpiry === 'Yes' && v.openQty > 0 }
    ],
    onAccept: v => {
      const unit = b.unitBySymbol(v.unit); if (!unit) throw new Error('Select the unit of measure');
      const alt = v.altUnit && v.altUnit !== 'Not Applicable' ? b.unitBySymbol(v.altUnit) : null;
      const grp = v.group === 'Primary' ? null : b.stockGroupByName(v.group);
      const cat = v.category && v.category !== 'Not Applicable' ? b.categoryByName(v.category) : null;
      const f = { name: v.name, alias: v.alias, unitId: unit.id, groupId: grp ? grp.id : null, categoryId: cat ? cat.id : null, altUnitId: alt ? alt.id : null,
        altConv: alt ? { base: v.altBase, alt: v.altAlt } : null, partNo: v.partNo, hsn: v.hsn, costing: v.costing,
        batchWise: F.batches && v.batchWise, trackMfg: F.batches && v.batchWise && v.trackMfg, useExpiry: F.batches && v.batchWise && v.useExpiry,
        stdCost: v.stdCost, stdPrice: v.stdPrice, reorderLevel: Math.round((v.reorderLevel || 0) * QU()) };
      if (b.gstOn()) {
        const cls = v.gstClass && v.gstClass !== 'Not Applicable' ? b.gstClassByName(v.gstClass) : null;
        let history = hist.map(x => Object.assign({}, x));
        if (!cls) {
          if (v.gstTaxability && v.gstTaxability !== 'Not Applicable') {
            const from = v.gstFrom || b.company.booksFrom;
            const entry = { from, taxability: v.gstTaxability, rate: Math.round((v.gstRate || 0) * 100), cessRate: Math.round((v.gstCess || 0) * 100) };
            const curFrom = cur ? (cur.from || b.company.booksFrom) : null;
            let i = history.findIndex(x => x.from === from);
            if (i < 0 && cur && from === curFrom) i = history.length - 1;
            if (i >= 0) history[i] = Object.assign(entry, { from: history[i].from || from }); else history.push(entry);
            if (entry.taxability === 'Taxable') { const rc = LK.gstRateCheck(entry.rate, from > App.date() ? from : App.date()); if (rc.warn) Toast.show(rc.warn); }
          } else history = [];
        }
        f.gst = cls || history.length || v.gstType === 'Services' ? { classId: cls ? cls.id : null, type: v.gstType, history } : null;
      }
      if (!multiAlloc) {
        const qty = Math.round((v.openQty || 0) * QU());
        const g = F.multiGodowns && v.openGodown ? b.godownByName(v.openGodown) : b.mainGodown();
        f.opening = qty ? [{ godownId: (g || b.mainGodown()).id, batch: v.openBatch, qty, rate: v.openRate, value: v.openValue || Math.round((v.openQty || 0) * (v.openRate || 0)), expiry: v.openExpiry }] : [];
      }
      const res = it ? b.alterItem(it.id, f) : b.createItem(f);
      App.persist(); Toast.show((it ? 'Stock item altered: ' : 'Stock item created: ') + res.name);
      res._openBom = v.setBom && F.bom && !it;
      return res;
    },
    after: res => {
      if (opts.onCreated) { opts.onCreated(res); App.pop(); return; }
      if (it) { App.pop(); return; }
      App.replace(itemForm(null, {}));
      if (res._openBom) App.push(bomScreen(res.id));
    },
    onDelete: it ? () => { b.deleteItem(it.id); App.persist(); } : null
  });
  return form;
}

function bomScreen(itemId) {
  const b = App.books; const it = b.item(itemId); const u = b.unit(it.unitId);
  const bom = it.bom || { qty: QU(), components: [] };
  return new GridScreen('Bill of Materials', {
    heading: 'Bill of Materials: ' + it.name, sub: 'Components used to make the quantity below',
    header: [{ key: 'qty', label: 'Quantity produced (' + (u ? u.symbol : '') + ')', type: 'number', required: true }],
    values: { qty: bom.qty / QU() },
    rows: bom.components.map(c => ({ item: b.item(c.itemId).name, godown: (b.godown(c.godownId) || b.mainGodown()).name, qty: c.qty / QU() })),
    columns: [
      { key: 'item', label: 'Name of Item', type: 'select', list: () => ({ title: 'List of Stock Items', items: b.d.items.filter(x => x.id !== itemId).map(x => ({ label: x.name, sub: (b.unit(x.unitId) || {}).symbol })) }),
        onSet: r => { if (!r.godown) r.godown = b.mainGodown().name; } },
      { key: 'godown', label: 'Godown', type: 'select', w: '200px', visible: () => b.d.features.multiGodowns, list: () => ({ title: 'List of Godowns', items: b.d.godowns.map(g => ({ label: g.name })) }) },
      { key: 'qty', label: 'Quantity', type: 'number', w: '140px' }
    ],
    onAccept: (v, rows) => {
      b.setBom(itemId, { qty: Math.round(v.qty * QU()), components: rows.map(r => ({ itemId: b.itemByName(r.item).id, godownId: (b.godownByName(r.godown) || b.mainGodown()).id, qty: Math.round((r.qty || 0) * QU()) })) });
      App.persist(); Toast.show('Bill of materials saved for ' + it.name);
    }
  });
}

function priceLevelsScreen() {
  const b = App.books;
  return new GridScreen('Price Levels', {
    heading: 'Price Levels', sub: 'Names of the price levels used in price lists and on party ledgers',
    rows: b.d.priceLevels.map(l => ({ name: l })),
    columns: [{ key: 'name', label: 'Price Level', type: 'text' }],
    onAccept: (v, rows) => { b.setPriceLevels(rows.map(r => r.name)); App.persist(); Toast.show('Price levels saved'); }
  });
}

function priceListScreen() {
  const b = App.books;
  if (!b.d.priceLevels.length) { Toast.show('Create price levels first (Create > Price Levels)', true); return null; }
  const scr = new GridScreen('Price List', {
    heading: 'Price List', sub: 'Rates by price level, applicable from a date; add rows with a higher "From qty" for quantity slabs',
    header: [{ key: 'level', label: 'Price level', type: 'select', required: true, list: () => ({ title: 'Price Levels', items: b.d.priceLevels.map(l => ({ label: l })) }) },
      { key: 'from', label: 'Applicable from', type: 'date', required: true }],
    values: { level: b.d.priceLevels[0], from: App.period().from },
    info: s => { const ex = b.d.priceLists.filter(p => p.level === s.values.level).map(p => LK.fmtDate(p.from)); return ex.length ? 'Existing lists for ' + s.values.level + ': ' + ex.join(', ') : ''; },
    onHeaderDone: s => {
      const pl = b.d.priceLists.find(p => p.level === s.values.level && p.from === s.values.from);
      s.rows = pl ? pl.rows.map(r => ({ item: b.item(r.itemId).name, fromQty: r.fromQty / QU(), rate: r.rate, disc: r.discBp / 100 })) : [];
      if (pl) Toast.show('Loaded the existing list from ' + LK.fmtDate(pl.from));
    },
    columns: [
      { key: 'item', label: 'Name of Item', type: 'select', list: () => ({ title: 'List of Stock Items', items: b.d.items.map(x => ({ label: x.name, sub: (b.unit(x.unitId) || {}).symbol })) }) },
      { key: 'fromQty', label: 'From quantity', type: 'number', w: '130px' },
      { key: 'rate', label: 'Rate', type: 'amount', w: '140px' },
      { key: 'disc', label: 'Disc %', type: 'number', w: '90px' }
    ],
    onAccept: (v, rows) => {
      b.savePriceList({ level: v.level, from: v.from, rows: rows.map(r => ({ itemId: b.itemByName(r.item).id, fromQty: Math.round((r.fromQty || 0) * QU()), rate: r.rate || 0, discBp: Math.round((r.disc || 0) * 100) })) });
      App.persist(); Toast.show('Price list saved: ' + v.level + ' from ' + LK.fmtDate(v.from));
    }
  });
  return scr;
}

/* ---------------------------------------------------------------- reports */
const IR = {
  q: (milli, unitId) => milli ? App.books.fmtQty(milli, unitId) : '',
  v: p => p ? LK.fmtAmount(p) : '',
  rate: (value, milli) => milli ? LK.fmtAmount(Math.round(value / (milli / QU()))) : ''
};

Object.assign(Reports, {
  stockSummary(period, groupId) {
    return new ReportScreen('Stock Summary', {
      periodMode: 'period', period, opts: { tx: false, groupId: groupId || null },
      sub: rs => rs.opts.groupId ? 'Stock group: ' + App.books.stockGroup(rs.opts.groupId).name : (invOff() ? INV_OFF_MSG : ''),
      configure: rs => pick({ title: 'Configure', items: [{ label: 'Show opening, inwards and outwards: ' + (rs.opts.tx ? 'Yes' : 'No'), mn: 'O', value: 'tx' }] }).then(it => { if (it) { rs.opts.tx = !rs.opts.tx; rs.rebuild(); } }),
      buttons: rs => [{ key: 'F4', label: 'Stock Group', run: async () => { const g = await Actions.chooseStockGroup('Select Stock Group'); if (g !== undefined) { rs.opts.groupId = g ? g.id : null; rs.rebuild(); } } }],
      build: rs => {
        const b = App.books; const { from, to } = rs.period;
        const S = b.stockSummary(from, to); const G = b.stockGroupTotals(S); const tx = rs.opts.tx;
        const cells = (label, x, unitId, addable) => {
          const q = m => addable === false ? '' : IR.q(m, unitId);
          return tx ? [label, q(x.openQty), IR.v(x.openValue), q(x.inQty), IR.v(x.inValue), q(x.outQty), IR.v(x.outValue), q(x.qty), IR.v(x.value)]
            : [label, q(x.qty), addable === false ? '' : IR.rate(x.value, x.qty), IR.v(x.value)];
        };
        const rows = [];
        const walk = (gid, depth) => {
          for (const g of b.stockGroupChildren(gid)) {
            const t = G.get(g.id);
            rows.push({ key: 'g' + g.id, cells: cells(g.name, t, t.unitId, t.qtyAddable), ind: depth, cls: 'bold', drill: () => App.push(Reports.stockSummary(rs.period, g.id)), alter: () => Actions.alterStockGroup(g.id) });
            if (rs.detailed) walk(g.id, depth + 1);
          }
          for (const it of b.itemsUnderStockGroup(gid)) {
            const r = S.get(it.id);
            rows.push({ key: 'i' + it.id, cells: cells(it.name, r, it.unitId), ind: depth, cls: depth ? 'sub' : '', drill: () => App.push(Reports.itemMonthly(it.id, rs.period)), alter: () => Actions.alterItem(it.id) });
          }
        };
        walk(rs.opts.groupId, 0);
        const ids = rs.opts.groupId ? b.stockGroupsUnder(rs.opts.groupId) : null;
        const tot = { openQty: 0, openValue: 0, inQty: 0, inValue: 0, outQty: 0, outValue: 0, qty: 0, value: 0 };
        for (const r of S.values()) if (!ids || ids.has(r.item.groupId)) for (const k of Object.keys(tot)) tot[k] += r[k];
        const columns = tx
          ? [{ label: 'Particulars' }, { label: 'Opening Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }, { label: 'Inwards Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' },
            { label: 'Outwards Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }, { label: 'Closing Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }]
          : [{ label: 'Particulars' }, { label: 'Closing Quantity', cls: 'amt', w: '150px' }, { label: 'Rate', cls: 'amt', w: '120px' }, { label: 'Value', cls: 'amt', w: '150px' }];
        const foot = tx ? ['Grand Total', '', IR.v(tot.openValue), '', IR.v(tot.inValue), '', IR.v(tot.outValue), '', IR.v(tot.value)] : ['Grand Total', '', '', IR.v(tot.value)];
        return { type: 'table', title: 'Stock Summary', columns, rows, foot: [{ cells: foot }], empty: invOff() ? INV_OFF_MSG : 'No stock items yet. Create them with Alt+K… or Gateway > Create > Stock Item.' };
      }
    });
  },
  itemMonthly(itemId, period) {
    return new ReportScreen('Stock Item Monthly Summary', {
      periodMode: 'period', period, detailable: false, opts: { itemId },
      sub: rs => { const it = App.books.item(rs.opts.itemId); return 'Stock item: ' + it.name + '  ·  Costing: ' + it.costing; },
      buttons: rs => [{ key: 'F4', label: 'Stock Item', run: async () => { const it = await Actions.chooseItem('Select Stock Item'); if (it) { rs.opts.itemId = it.id; rs.rebuild(); } } }, { key: 'Alt+S', label: 'Stock Query', run: () => Actions.stockQuery(App.books.item(rs.opts.itemId), rs.period.to) }],
      build: rs => {
        const b = App.books; const it = b.item(rs.opts.itemId); const u = it.unitId;
        const open = b.stockState(LK.addDays(rs.period.from, -1), { itemId: it.id }).get(it.id);
        const months = b.itemMonthly(it.id, rs.period.from, rs.period.to);
        const rows = [{ key: 'open', cells: ['Opening Balance', '', '', '', '', IR.q(open.qty, u), IR.v(open.value)], cls: 'sub', nosel: true }];
        let iq = 0, iv = 0, oq = 0, ov = 0;
        for (const m of months) {
          iq += m.inQty; iv += m.inValue; oq += m.outQty; ov += m.outValue;
          rows.push({ key: m.key, cells: [m.label + ' ' + m.key.slice(0, 4), IR.q(m.inQty, u), IR.v(m.inValue), IR.q(m.outQty, u), IR.v(m.outValue), IR.q(m.qty, u), IR.v(m.value)],
            drill: () => App.push(Reports.itemVouchers(it.id, { from: m.from, to: m.to })) });
        }
        const last = months[months.length - 1] || { qty: open.qty, value: open.value };
        return { type: 'table', title: 'Stock Item Monthly Summary', columns: [{ label: 'Particulars' }, { label: 'Inwards Qty', cls: 'amt', w: '110px' }, { label: 'Value', cls: 'amt', w: '120px' },
          { label: 'Outwards Qty', cls: 'amt', w: '110px' }, { label: 'Value', cls: 'amt', w: '120px' }, { label: 'Closing Qty', cls: 'amt', w: '110px' }, { label: 'Value', cls: 'amt', w: '120px' }],
          rows, foot: [{ cells: ['Grand Total', IR.q(iq, u), IR.v(iv), IR.q(oq, u), IR.v(ov), IR.q(last.qty, u), IR.v(last.value)] }] };
      }
    });
  },
  itemVouchers(itemId, period, godownId) {
    return new ReportScreen('Stock Vouchers', {
      periodMode: 'period', period, voucherRows: true, detailable: false, opts: { itemId, godownId },
      sub: rs => { const b = App.books; return 'Stock item: ' + b.item(rs.opts.itemId).name + (rs.opts.godownId ? '  ·  Godown: ' + b.godown(rs.opts.godownId).name : ''); },
      buttons: rs => [{ key: 'F4', label: 'Stock Item', run: async () => { const it = await Actions.chooseItem('Select Stock Item'); if (it) { rs.opts.itemId = it.id; rs.rebuild(); } } }, { key: 'Alt+S', label: 'Stock Query', run: () => Actions.stockQuery(App.books.item(rs.opts.itemId), rs.period.to) }],
      build: rs => {
        const b = App.books; const it = b.item(rs.opts.itemId); const u = it.unitId;
        const X = b.itemVouchers(it.id, rs.period.from, rs.period.to, rs.opts.godownId);
        const rows = X.rows.map(r => ({ key: 'v' + r.voucherId, voucherId: r.voucherId, cls: r.cancelled ? 'cancelled' : (r.optional || r.noStock ? 'sub' : ''),
          cells: [LK.fmtDate(r.date), r.particulars + (r.cancelled ? '  (cancelled)' : r.noStock ? '  (tracked, no stock effect)' : ''), r.type + (r.optional ? ' (Optional)' : ''), String(r.number), IR.q(r.inQty, u), IR.v(r.inValue), IR.q(r.outQty, u), IR.v(r.outValue), IR.q(r.closingQty, u)] }));
        return { type: 'table', columns: [{ label: 'Date', w: '84px' }, { label: 'Particulars' }, { label: 'Vch Type', w: '120px' }, { label: 'Vch No.', cls: 'num', w: '64px' },
          { label: 'Inwards Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }, { label: 'Outwards Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }, { label: 'Closing Qty', cls: 'amt', w: '100px' }],
          rows, foot: [{ cells: ['', 'Opening Balance', '', '', '', '', '', '', IR.q(X.openingQty, u)] }, { cells: ['', 'Closing Balance', '', '', '', '', '', '', IR.q(X.closingQty, u)] }] };
      }
    });
  },
  godownSummary(godownId, period) {
    return new ReportScreen('Godown Summary', {
      periodMode: 'asOn', period, detailable: false, opts: { godownId: godownId || null },
      sub: rs => rs.opts.godownId ? 'Godown: ' + App.books.godown(rs.opts.godownId).name : 'All godowns',
      buttons: rs => [{ key: 'F4', label: 'Godown', run: async () => { const g = await Actions.chooseGodown(); if (g) { rs.opts.godownId = g.id; rs.rebuild(); } } }],
      build: rs => {
        const b = App.books; const to = rs.period.to;
        if (!rs.opts.godownId) {
          const rows = b.d.godowns.map(g => { const list = b.godownSummary(g.id, to); return { key: 'w' + g.id, cells: [g.name + (g.thirdParty && g.thirdParty !== 'No' ? '  (' + g.thirdParty + ')' : ''), String(list.length), IR.v(list.reduce((s, r) => s + r.value, 0))], drill: () => App.push(Reports.godownSummary(g.id, rs.period)), alter: () => Actions.alterGodown(g.id) }; });
          return { type: 'table', title: 'Godown Summary', columns: [{ label: 'Godown' }, { label: 'Items in stock', cls: 'num', w: '140px' }, { label: 'Closing Value', cls: 'amt', w: '160px' }], rows };
        }
        const list = b.godownSummary(rs.opts.godownId, to);
        const rows = list.map(r => ({ key: 'i' + r.item.id, cells: [r.item.name, IR.q(r.qty, r.item.unitId), LK.fmtAmount(r.rate), IR.v(r.value)], drill: () => App.push(Reports.itemVouchers(r.item.id, App.period(), rs.opts.godownId)) }));
        return { type: 'table', title: 'Godown Summary', columns: [{ label: 'Particulars' }, { label: 'Quantity', cls: 'amt', w: '150px' }, { label: 'Rate', cls: 'amt', w: '120px' }, { label: 'Value', cls: 'amt', w: '150px' }],
          rows, foot: [{ cells: ['Grand Total', '', '', IR.v(list.reduce((s, r) => s + r.value, 0))] }], empty: 'No stock in this godown.' };
      }
    });
  },
  batchSummary(itemId, period) {
    return new ReportScreen('Batch Summary', {
      periodMode: 'asOn', period, detailable: false, opts: { itemId: itemId || null },
      sub: rs => rs.opts.itemId ? 'Stock item: ' + App.books.item(rs.opts.itemId).name : 'All batch-wise items',
      build: rs => {
        const b = App.books; const to = rs.period.to;
        const list = b.batchSummary(to, rs.opts.itemId);
        const rows = list.map((r, i) => ({ key: 'b' + i, cls: r.expiry && r.expiry < to ? 'expired' : '', cells: [r.item.name, r.batch, (b.godown(r.godownId) || {}).name || '', IR.q(r.qty, r.item.unitId), r.mfg ? LK.fmtDate(r.mfg) : '', r.expiry ? LK.fmtDate(r.expiry) + (r.expiry < to ? ' (expired)' : '') : '', IR.v(r.value)],
          drill: () => App.push(Reports.itemVouchers(r.item.id, App.period())) }));
        return { type: 'table', title: 'Batch Summary', columns: [{ label: 'Stock Item' }, { label: 'Batch', w: '130px' }, { label: 'Godown', w: '140px' }, { label: 'Quantity', cls: 'amt', w: '110px' }, { label: 'Mfg. Date', w: '90px' }, { label: 'Expiry', w: '130px' }, { label: 'Value', cls: 'amt', w: '120px' }],
          rows, empty: 'No batch-wise stock. Turn on batches in F11 and mark items "Maintain in batches".' };
      }
    });
  },
  movement(period) {
    return new ReportScreen('Movement Analysis', {
      periodMode: 'period', period, detailable: false,
      build: rs => {
        const b = App.books; const M = b.movementAnalysis(rs.period.from, rs.period.to);
        const rows = [];
        for (const m of M.values()) {
          if (!m.inQty && !m.outQty) continue;
          const u = m.item.unitId;
          rows.push({ key: 'i' + m.item.id, cells: [m.item.name, IR.q(m.inQty, u), IR.rate(m.inValue, m.inQty), IR.v(m.inValue), IR.q(m.outQty, u), IR.rate(m.outValue, m.outQty), IR.v(m.outValue)],
            drill: () => App.push(Reports.movementItem(m.item.id, rs.period)) });
        }
        return { type: 'table', title: 'Movement Analysis', columns: [{ label: 'Stock Item' }, { label: 'Inwards Qty', cls: 'amt', w: '110px' }, { label: 'Eff. Rate', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '120px' },
          { label: 'Outwards Qty', cls: 'amt', w: '110px' }, { label: 'Eff. Rate', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '120px' }], rows, empty: 'No stock movement in this period.' };
      }
    });
  },
  movementItem(itemId, period) {
    return new ReportScreen('Item Movement by Party', {
      periodMode: 'period', period, detailable: false, sub: () => 'Stock item: ' + App.books.item(itemId).name,
      build: rs => {
        const b = App.books; const m = b.movementAnalysis(rs.period.from, rs.period.to).get(itemId); const u = m.item.unitId;
        const rows = [...m.parties].map(([pid, p]) => ({ key: 'p' + pid, cells: [pid === '__sj' ? 'Stock Journal (production / transfer)' : pid === '__other' ? 'Other' : (b.ledger(pid) || {}).name || '?',
          IR.q(p.inQty, u), IR.v(p.inValue), IR.q(p.outQty, u), IR.v(p.outValue)], drill: () => { if (b.ledger(pid)) App.push(Reports.ledger(pid, rs.period)); } }));
        return { type: 'table', columns: [{ label: 'Party' }, { label: 'Inwards Qty', cls: 'amt', w: '120px' }, { label: 'Value', cls: 'amt', w: '130px' }, { label: 'Outwards Qty', cls: 'amt', w: '120px' }, { label: 'Value', cls: 'amt', w: '130px' }], rows };
      }
    });
  },
  ageing(period) {
    return new ReportScreen('Ageing Analysis', {
      periodMode: 'asOn', period, detailable: false, sub: () => 'Closing stock by age (first in, first out)',
      build: rs => {
        const b = App.books; const A = b.ageing(rs.period.to);
        const labels = ['0-30 days', '31-60 days', '61-90 days', '91-180 days', '> 180 days'];
        const rows = A.rows.map(r => ({ key: 'i' + r.item.id, cells: [r.item.name, IR.q(r.qty, r.item.unitId), IR.v(r.value)].concat(r.buckets.map(x => IR.q(x, r.item.unitId))), drill: () => App.push(Reports.itemVouchers(r.item.id, App.period())) }));
        return { type: 'table', title: 'Ageing Analysis', columns: [{ label: 'Stock Item' }, { label: 'Closing Qty', cls: 'amt', w: '100px' }, { label: 'Value', cls: 'amt', w: '110px' }].concat(labels.map(l => ({ label: l, cls: 'amt', w: '96px' }))), rows, empty: 'No closing stock.' };
      }
    });
  },
  reorder(period) {
    return new ReportScreen('Reorder Status', {
      periodMode: 'asOn', period, detailable: false, sub: () => 'Items below their reorder level',
      build: rs => {
        const b = App.books;
        const rows = b.reorderStatus(rs.period.to).map(r => ({ key: 'i' + r.item.id, cells: [r.item.name, IR.q(r.qty, r.item.unitId) || '0', IR.q(r.level, r.item.unitId), IR.q(r.short, r.item.unitId)], drill: () => Actions.alterItem(r.item.id) }));
        return { type: 'table', title: 'Reorder Status', columns: [{ label: 'Stock Item' }, { label: 'Closing Qty', cls: 'amt', w: '130px' }, { label: 'Reorder Level', cls: 'amt', w: '130px' }, { label: 'Shortfall', cls: 'amt', w: '130px' }], rows, empty: 'All items are at or above their reorder level.' };
      }
    });
  },
  negativeStock(period) {
    return new ReportScreen('Negative Stock', {
      periodMode: 'asOn', period, detailable: false,
      build: rs => {
        const b = App.books;
        const rows = b.negativeStock(rs.period.to).map(r => ({ key: 'i' + r.item.id, cells: [r.item.name, IR.q(r.qty, r.item.unitId), IR.v(r.value)], drill: () => App.push(Reports.itemVouchers(r.item.id, App.period())) }));
        return { type: 'table', title: 'Negative Stock', columns: [{ label: 'Stock Item' }, { label: 'Closing Qty', cls: 'amt', w: '140px' }, { label: 'Value', cls: 'amt', w: '140px' }], rows, empty: 'No items with negative stock.' };
      }
    });
  },
  chartItems() {
    return new ReportScreen('Stock Items', {
      periodMode: 'none', detailable: false, sub: () => 'Stock groups and items',
      buttons: () => [{ key: 'Alt+C', label: 'Create Item', run: () => Actions.createItem() }],
      build: () => {
        const b = App.books; const rows = [];
        const walk = (gid, depth) => {
          for (const g of b.stockGroupChildren(gid)) { rows.push({ key: 'g' + g.id, cells: [g.name, 'Stock Group', '', ''], ind: depth, cls: 'bold', drill: () => Actions.alterStockGroup(g.id) }); walk(g.id, depth + 1); }
          for (const it of b.itemsUnderStockGroup(gid)) rows.push({ key: 'i' + it.id, cells: [it.name, (b.unit(it.unitId) || {}).symbol || '', it.costing, it.bom ? 'BoM: ' + it.bom.components.length + ' components' : ''], ind: depth, cls: 'sub', drill: () => Actions.alterItem(it.id) });
        };
        walk(null, 0);
        return { type: 'table', columns: [{ label: 'Particulars' }, { label: 'Unit', w: '120px' }, { label: 'Costing', w: '160px' }, { label: 'Notes', w: '200px' }], rows, empty: 'No stock items yet.' };
      }
    });
  }
});

/* ---------------------------------------------------------------- Stock Query (Alt+S) */
class StockQueryScreen extends Screen {
  constructor(itemId, date) { super('Stock Query'); this.itemId = itemId; this.date = date; }
  mount() { this.box = h('div', { class: 'screen-body' }); this.el.appendChild(this.box); }
  show() {
    const b = App.books; const it = b.item(this.itemId); if (!it) { App.pop(); return; }
    const q = b.stockQuery(it.id, this.date); const u = it.unitId;
    const t = (rows) => h('table', null, rows.map(r => h('tr', null, h('td', { text: r[0] }), h('td', { class: 'amt', text: r[1] }))));
    this.box.innerHTML = '';
    this.box.appendChild(h('div', { class: 'rep-head' }, h('div', null, h('div', { class: 'rep-title', text: it.name }), h('div', { class: 'rep-sub', text: 'Stock group: ' + (it.groupId ? b.stockGroup(it.groupId).name : 'Primary') + '  ·  Unit: ' + ((b.unit(u) || {}).symbol || '') + '  ·  Costing: ' + it.costing })),
      h('div', { class: 'rep-period', text: 'as at ' + LK.fmtDateLong(this.date) })));
    const left = h('div', null,
      h('h3', { text: 'Closing balance' }), t([['Quantity', b.fmtQty(q.qty, u)], ['Rate (cost)', LK.fmtAmount(q.rate)], ['Value', LK.fmtAmount(q.value)], ['Reorder level', it.reorderLevel ? b.fmtQty(it.reorderLevel, u) : 'Not set']]),
      h('h3', { text: 'Godown-wise' }), q.godowns.length ? t(q.godowns.map(g => [g.godown, b.fmtQty(g.qty, u)])) : h('div', { class: 'muted', text: 'No stock' }),
      q.batches.length ? h('h3', { text: 'Batches' }) : null, q.batches.length ? t(q.batches.map(x => [x.batch + ' (' + x.godown + ')' + (x.expiry ? ' · exp ' + LK.fmtDate(x.expiry) : ''), b.fmtQty(x.qty, u)])) : null);
    const right = h('div', null,
      h('h3', { text: 'Rates' }), t([['Standard cost', it.stdCost ? LK.fmtAmount(it.stdCost) : '-'], ['Standard selling price', it.stdPrice ? LK.fmtAmount(it.stdPrice) : '-'],
        ['Last purchase', q.lastPurchase ? LK.fmtAmount(q.lastPurchase.rate) + '  (' + q.lastPurchase.voucher + ', ' + LK.fmtDate(q.lastPurchase.date) + ')' : '-'],
        ['Last sale', q.lastSale ? LK.fmtAmount(q.lastSale.rate) + '  (' + q.lastSale.voucher + ', ' + LK.fmtDate(q.lastSale.date) + ')' : '-']]),
      q.prices.length ? h('h3', { text: 'Price levels' }) : null, q.prices.length ? t(q.prices.map(p => [p.level, LK.fmtAmount(p.price.rate) + (p.price.discBp ? ' less ' + p.price.discBp / 100 + '%' : '')])) : null,
      it.bom ? h('h3', { text: 'Bill of materials (per ' + b.fmtQty(it.bom.qty, u) + ')' }) : null, it.bom ? t(it.bom.components.map(c => [b.item(c.itemId).name, b.fmtQty(c.qty, b.item(c.itemId).unitId)])) : null);
    this.box.appendChild(h('div', { class: 'sq-grid' }, left, right));
  }
  buttons() { return [{ key: 'F2', label: 'Date', run: async () => { const d = await Dialog.date('Stock as at', this.date); if (d) { this.date = d; this.show(); } } },
    { key: 'F4', label: 'Stock Item', run: async () => { const it = await Actions.chooseItem('Stock Query'); if (it) { this.itemId = it.id; this.show(); } } },
    { key: 'Ctrl+Enter', label: 'Alter Item', run: () => Actions.alterItem(this.itemId) }]; }
  bottom() { return [{ key: 'Enter', label: 'Stock Vouchers', run: () => App.push(Reports.itemVouchers(this.itemId, App.period())) }]; }
  onKey(k) { if (k === 'Enter') { App.push(Reports.itemVouchers(this.itemId, App.period())); return true; } return false; }
}

/* ---------------------------------------------------------------- actions */
Object.assign(Actions, {
  needInventory() { if (!this.needCompany()) return false; if (invOff()) { Toast.show(INV_OFF_MSG, true); return false; } return true; },
  createUnit(opts) { if (this.needInventory()) App.push(unitForm(null, opts)); },
  alterUnit(id) { App.push(unitForm(id)); },
  createStockGroup(opts) { if (this.needInventory()) App.push(stockGroupForm(null, opts)); },
  alterStockGroup(id) { App.push(stockGroupForm(id)); },
  createStockCategory(opts) { if (this.needInventory()) App.push(stockCategoryForm(null, opts)); },
  alterStockCategory(id) { App.push(stockCategoryForm(id)); },
  createGodown(opts) { if (this.needInventory()) App.push(godownForm(null, opts)); },
  alterGodown(id) { App.push(godownForm(id)); },
  createItem(opts) {
    if (!this.needInventory()) return;
    if (!App.books.d.units.length) { Toast.show('Create a unit of measure first (e.g. Nos)'); App.push(unitForm(null, { onCreated: () => {} })); return; }
    App.push(itemForm(null, opts));
  },
  alterItem(id) { App.push(itemForm(id)); },
  priceLevels() { if (this.needInventory()) App.push(priceLevelsScreen()); },
  priceList() { if (!this.needInventory()) return; const s = priceListScreen(); if (s) App.push(s); },
  bom(itemId) { App.push(bomScreen(itemId)); },
  async chooseItem(title) {
    if (!this.needCompany()) return null; const b = App.books;
    if (!b.d.items.length) { Toast.show('No stock items yet'); return null; }
    const it = await pick({ title: title || 'List of Stock Items', mode: 'filter', items: b.d.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(x => ({ label: x.name, value: x, hint: x.groupId ? b.stockGroup(x.groupId).name : 'Primary', keywords: x.alias })) });
    return it ? it.value : null;
  },
  async chooseStockGroup(title) {
    const b = App.books;
    const it = await pick({ title: title || 'List of Stock Groups', mode: 'filter', items: [{ label: 'Primary (all items)', value: null }].concat(b.d.stockGroups.map(g => ({ label: g.name, value: g }))) });
    return it ? it.value : undefined;
  },
  async chooseGodown() {
    const it = await pick({ title: 'List of Godowns', mode: 'filter', items: App.books.d.godowns.map(g => ({ label: g.name, value: g })) });
    return it ? it.value : null;
  },
  async chooseUnit() { const it = await pick({ title: 'List of Units', mode: 'filter', items: App.books.d.units.map(u => ({ label: u.symbol, value: u, hint: u.formalName })) }); return it ? it.value : null; },
  async chooseCategory() { const it = await pick({ title: 'List of Stock Categories', mode: 'filter', items: App.books.d.stockCategories.map(c => ({ label: c.name, value: c })) }); return it ? it.value : null; },
  async stockQuery(item, date) {
    if (!this.needInventory()) return;
    const it = item || await this.chooseItem('Stock Query');
    if (it) App.push(new StockQueryScreen(it.id, date || App.date()));
  }
});

function inventoryBooksMenu() {
  const reg = (label, mn, base) => ({ label, mn, run: () => App.push(Reports.register(base)) });
  return new MenuScreen('Inventory Books', { menuTitle: 'Inventory Books', sections: () => [{ items: [
    { label: 'Stock Item', mn: 'I', run: () => Actions.chooseItem('Select Stock Item').then(it => it && App.push(Reports.itemMonthly(it.id))) },
    { label: 'Batch', mn: 'B', run: () => App.push(Reports.batchSummary()) },
    { label: 'Group Summary', mn: 'G', run: () => App.push(Reports.stockSummary()) },
    reg('Stock Transfers (Stock Journal)', 'T', 'Stock Journal'), reg('Physical Stock Register', 'P', 'Physical Stock'),
    reg('Delivery Note Register', 'D', 'Delivery Note'), reg('Receipt Note Register', 'R', 'Receipt Note'),
    reg('Rejections In Register', 'J', 'Rejection In'), reg('Rejections Out Register', 'O', 'Rejection Out'),
    reg('Material In Register', 'M', 'Material In'), reg('Material Out Register', 'U', 'Material Out'),
    Object.assign(reg('Sales Order Book', 'S', 'Sales Order'), { off: ordersOff(), offMsg: ORD_OFF_MSG }), Object.assign(reg('Purchase Order Book', 'E', 'Purchase Order'), { off: ordersOff(), offMsg: ORD_OFF_MSG })] }] });
}
function inventoryStatementsMenu() {
  return new MenuScreen('Statements of Inventory', { menuTitle: 'Statements of Inventory', sections: () => [{ items: [
    { label: 'Stock Query', mn: 'Q', run: () => Actions.stockQuery() },
    { label: 'Godown Summary', mn: 'G', run: () => App.push(Reports.godownSummary()) },
    { label: 'Movement Analysis', mn: 'M', run: () => App.push(Reports.movement()) },
    { label: 'Ageing Analysis', mn: 'A', run: () => App.push(Reports.ageing()) },
    { label: 'Reorder Status', mn: 'R', run: () => App.push(Reports.reorder()) },
    { label: 'Negative Stock', mn: 'N', run: () => App.push(Reports.negativeStock()) },
    { label: 'Sales Orders Outstanding', mn: 'S', off: ordersOff(), offMsg: ORD_OFF_MSG, run: () => App.push(Reports.ordersOutstanding('sale')) },
    { label: 'Purchase Orders Outstanding', mn: 'P', off: ordersOff(), offMsg: ORD_OFF_MSG, run: () => App.push(Reports.ordersOutstanding('purchase')) }] }] });
}
