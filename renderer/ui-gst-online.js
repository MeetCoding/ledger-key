/* v0.8 screens: GST online settings, e-Invoice and e-Way Bill (voucher keys Alt+I / Alt+W, reports with bulk actions,
   files to and from the portals, test portal), QR and IRN on printed invoices, GSTR-1/3B upload and filing status,
   Alt+V GST portal, GSTR-2B reconciliation with IMS actions, MSME payables, GSTR-9, online log and notifications (Ctrl+Alt+N). */
'use strict';

const PORTAL = { gst: 'https://services.gst.gov.in/services/login', einv: 'https://einvoice1.gst.gov.in/', ewb: 'https://ewaybillgst.gov.in/', udyam: 'https://udyamregistration.gov.in/' };
const onlineOff = () => !(App.books && App.books.gstOn() && App.books.companyGst().gstin);
const ONLINE_OFF_MSG = 'Turn on GST (F11) and enter the company GSTIN first';
const dt2 = iso => { if (!iso) return ''; const d = new Date(Date.parse(String(iso).replace(' ', 'T') + (/[zZ+]/.test(String(iso).slice(10)) || /T\d\d:\d\d:\d\d[+-]/.test(iso) ? '' : '+05:30'))); if (isNaN(d)) return String(iso); const p = n => String(n).padStart(2, '0'); return LK.fmtDate(d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };

/* ---------------------------------------------------------------- gateway per company */
const GstOnline = {
  gw: new Map(),
  provider() { return App.books.gstOnlineSettings().provider; },
  /** The gateway for the current company, or null in "files" mode. */
  gateway() {
    const e = App.co; if (!e) return null;
    if (this.provider() !== 'test') return null;
    let g = this.gw.get(e);
    if (!g) {
      const key = 'testPortal:' + e.id;
      const state = (App.settings.testPortals || {})[key];
      const portal = new LK.TestPortal({ state: state ? JSON.parse(JSON.stringify(state)) : undefined,
        save: st => { App.settings.testPortals = App.settings.testPortals || {}; App.settings.testPortals[key] = st; App.saveSettings(); } });
      if (window.__portalOffline) portal.offline = true; // e2e hook
      g = new LK.GstGateway(e.books, portal, { after: () => App.persist(e) });
      this.gw.set(e, g);
    }
    return g;
  },
  need() {
    if (onlineOff()) { Toast.show(ONLINE_OFF_MSG, true); return false; }
    if (!App.books.can('alter', 'action', 'GST Online')) { Toast.show('Access denied: your role cannot use GST online actions', true); return false; }
    return true;
  },
  async act(fn, okMsg) {
    try { const r = await fn(); if (okMsg) Toast.show(typeof okMsg === 'function' ? okMsg(r) : okMsg); this.refresh(); return r; }
    catch (e) { Toast.show(e.queued ? 'No connection: the request is queued and will be retried automatically' : e.message, !e.queued); this.refresh(); return null; }
  },
  refresh() { const t = App.top(); if (t && t.rebuild && !(t instanceof VoucherScreen)) t.rebuild(); Notifications.update(); },
  async openPortal(which) { try { await Store.openUrl(PORTAL[which]); Toast.show('Opening ' + PORTAL[which]); } catch (e) { Toast.show(e.message, true); } },
  async saveJson(name, obj) {
    const p = await Store.saveFile({ defaultName: name, content: JSON.stringify(obj, null, 1), filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (p) Toast.show('Saved: ' + p);
    return p;
  }
};
setInterval(async () => { // send queued online actions in the background
  for (const [e, g] of GstOnline.gw) { const o = e.books.d.gstOnline; if (o && o.queue && o.queue.some(j => j.status !== 'failed')) { try { await g.retryQueue(); GstOnline.refresh(); } catch (err) { /* keep queued */ } } }
}, window.__queueTick || 60000);

/* ---------------------------------------------------------------- settings */
function gstOnlineSettingsForm() {
  const b = App.books; const s = b.gstOnlineSettings();
  const PROV = { files: 'Files (upload JSON on the government portals)', test: 'Test portal (practice only: not legally valid)' };
  return new FormScreen('GST Online Settings', {
    heading: 'GST Online Settings', subtitle: b.company.name + '  ·  ' + (b.companyGst().gstin || 'GSTIN not set'), labelWidth: '330px',
    values: { provider: PROV[s.provider], einvoice: s.einvoice ? 'Yes' : 'No', einvoiceFrom: s.einvoiceFrom || b.company.booksFrom, aato10cr: s.aato10cr ? 'Yes' : 'No',
      promptAfterSave: s.promptAfterSave ? 'Yes' : 'No', ewb: s.ewb ? 'Yes' : 'No', ewbIntraThreshold: s.ewbIntraThreshold === '' ? 0 : s.ewbIntraThreshold },
    fields: [
      { key: 'provider', label: 'Connect through', type: 'select', list: () => ({ title: 'Connection', items: Object.values(PROV).map(label => ({ label })) }) },
      { key: 'note', label: 'Direct connection (GSP)', type: 'text', readonly: true, default: 'Needs a GST Suvidha Provider account: not available yet' },
      { key: 'einvoice', label: 'e-Invoicing applicable', type: 'yesno', sect: 'e-Invoice' },
      { key: 'einvoiceFrom', label: 'Applicable from', type: 'date', visible: v => v.einvoice === 'Yes' },
      { key: 'aato10cr', label: 'Turnover Rs 10 crore or more (30-day limit)', type: 'yesno', visible: v => v.einvoice === 'Yes' },
      { key: 'promptAfterSave', label: 'Ask to generate after saving an invoice', type: 'yesno', visible: v => v.einvoice === 'Yes' },
      { key: 'ewb', label: 'e-Way bills applicable', type: 'yesno', sect: 'e-Way Bill' },
      { key: 'ewbIntraThreshold', label: 'Intra-state limit (blank or 0: state rule)', type: 'amount', visible: v => v.ewb === 'Yes' }
    ],
    onAccept: async v => {
      b.setGstOnline({ provider: v.provider === PROV.test ? 'test' : 'files', einvoice: v.einvoice, einvoiceFrom: v.einvoice ? v.einvoiceFrom : '', aato10cr: v.aato10cr,
        promptAfterSave: v.promptAfterSave, ewb: v.ewb, ewbIntraThreshold: v.ewbIntraThreshold ? v.ewbIntraThreshold : '' });
      GstOnline.gw.delete(App.co);
      await App.persist(); Toast.show('GST online settings saved'); Notifications.update();
    }
  });
}

/* ---------------------------------------------------------------- dialogs for one voucher */
const EInv = {
  async menu(vid) {
    if (!GstOnline.need()) return;
    const b = App.books; const v = b.voucher(vid); const st = b.einvStatus(v); const e = v.einv;
    const test = GstOnline.provider() === 'test'; const active = e && e.status === 'Generated';
    const it = await pick({ title: 'e-Invoice: ' + b.voucherLabel(v), items: [
      { label: 'Generate e-Invoice', mn: 'G', value: 'gen', off: !st.applicable || active || !test, hint: !test ? 'test portal only' : '' },
      { label: 'Generate e-Invoice with e-Way Bill', mn: 'W', value: 'genw', off: !st.applicable || active || !test || !(v.transport && v.transport.distance !== undefined) },
      { label: 'Export e-Invoice JSON (upload on the IRP)', mn: 'E', value: 'json', off: !st.applicable || active },
      { label: 'Cancel e-Invoice', mn: 'C', value: 'cancel', off: !active || !test },
      { label: 'e-Invoice Details', mn: 'D', value: 'view', off: !e && !v.einvError },
      { label: 'Open the e-invoice portal', mn: 'P', value: 'portal' }] });
    if (!it) return;
    if (!st.applicable && ['gen', 'genw', 'json'].includes(it.value)) { Toast.show(st.reason, true); return; }
    const gw = GstOnline.gateway();
    if (it.value === 'gen' || it.value === 'genw') return GstOnline.act(() => gw.generateIrn(vid, { withEwb: it.value === 'genw' }), () => 'e-Invoice generated: IRN ' + b.voucher(vid).einv.irn.slice(0, 16) + '…');
    if (it.value === 'json') { try { const j = b.einvJson(v); const bad = LK.einvCheck(j, { aato10cr: b.gstOnlineSettings().aato10cr }); if (bad.length) { Toast.show(bad[0], true); return; } return GstOnline.saveJson('e-Invoice ' + j.DocDtls.No.replace(/\//g, '-') + '.json', [j]); } catch (err) { Toast.show(err.message, true); return; } }
    if (it.value === 'cancel') return this.cancel(vid);
    if (it.value === 'view') return App.push(this.details(vid));
    if (it.value === 'portal') return GstOnline.openPortal('einv');
  },
  async cancel(vid) {
    const b = App.books; const c = b.einvCanCancel(b.voucher(vid), new Date().toISOString()); if (!c.ok) { Toast.show(c.why, true); return; }
    const r = await pick({ title: 'Reason for cancelling', items: Object.entries(LK.EINV_CANCEL_REASONS).map(([k, label]) => ({ label, value: Number(k), mn: k })) });
    if (!r) return;
    const rem = await Dialog.prompt('Cancel e-Invoice', [{ key: 'remark', label: 'Remark', required: true }], { note: 'The IRN is cancelled on the IRP. The voucher stays; cancel or delete it afterwards if needed.' });
    if (!rem) return;
    return GstOnline.act(() => GstOnline.gateway().cancelIrn(vid, r.value, rem.remark), 'e-Invoice cancelled');
  },
  details(vid) {
    return new ReportScreen('e-Invoice Details', {
      periodMode: 'none', detailable: false, sub: () => App.books.voucherLabel(App.books.voucher(vid)),
      build: () => {
        const b = App.books; const v = b.voucher(vid); const e = v.einv || {}; const er = v.einvError;
        const rows = [['Status', e.status || (er ? 'Rejected' : 'Not generated')], ['IRN', e.irn || ''], ['Ack No.', e.ackNo || ''], ['Ack Date', e.ackDt || ''], ['Schema / supply type', [e.schema, e.supTyp].filter(Boolean).join(' / ')],
          ['Generated through', e.provider === 'test' ? 'Test portal (not legally valid)' : e.provider || ''], ['Cancelled on', e.cancelDt || ''], ['Cancel reason', [e.cancelReason, e.cancelRemark].filter(Boolean).join(': ')],
          ['Last error', er ? (er.code ? er.code + ': ' : '') + er.msg : '']].filter(r => r[1]);
        const qr = e.signedQr ? LK.decodeSigned(e.signedQr) : null;
        if (qr) Object.entries(qr).forEach(([k, x]) => rows.push(['QR: ' + k, String(x)]));
        return { type: 'table', columns: [{ label: 'Particulars', w: '220px' }, { label: 'Details' }], rows: rows.map((r, i) => ({ key: 'r' + i, cells: r })) };
      }
    });
  }
};

const Ewb = {
  async transportForm(vid) {
    const b = App.books; const v = b.voucher(vid); const t = v.transport || {};
    const modes = LK.TRANS_MODES;
    return new Promise(res => {
      App.push(new FormScreen('Transport Details', {
        heading: 'Transport Details (e-Way Bill)', subtitle: b.voucherLabel(v), labelWidth: '260px',
        values: { distance: t.distance || 0, transMode: modes[t.transMode || b.gstOnlineSettings().defaultTransMode] || 'Road', vehicleNo: t.vehicleNo || '', odc: t.odc ? 'Yes' : 'No',
          transporterId: t.transporterId || '', transporterName: t.transporterName || '', transDocNo: t.transDocNo || '', transDocDate: t.transDocDate || v.date },
        fields: [
          { key: 'distance', label: 'Approximate distance (km)', type: 'number', showZero: true, required: true },
          { key: 'transMode', label: 'Mode', type: 'select', list: () => ({ title: 'Mode of transport', items: Object.values(modes).map(label => ({ label })) }) },
          { key: 'vehicleNo', label: 'Vehicle number (Part-B)', type: 'text', cls: 'short' },
          { key: 'odc', label: 'Over-dimensional cargo', type: 'yesno' },
          { key: 'transporterId', label: 'Transporter ID (GSTIN/TRANSIN)', type: 'text', cls: 'short', sect: 'Transporter' },
          { key: 'transporterName', label: 'Transporter name', type: 'text' },
          { key: 'transDocNo', label: 'LR / RR / airway bill no.', type: 'text', cls: 'short' },
          { key: 'transDocDate', label: 'Document date', type: 'date', cls: 'short' }
        ],
        onAccept: async x => {
          const mode = Object.keys(modes).find(k => modes[k] === x.transMode) || '1';
          b.setTransport(vid, { distance: x.distance, transMode: mode, vehicleNo: x.vehicleNo, odc: x.odc, transporterId: x.transporterId, transporterName: x.transporterName, transDocNo: x.transDocNo, transDocDate: x.transDocNo ? x.transDocDate : '' });
          await App.persist(); Toast.show('Transport details saved'); return true;
        },
        after: r => { App.pop(); res(r); }
      }));
    });
  },
  async menu(vid) {
    if (!GstOnline.need()) return;
    const b = App.books; const v = b.voucher(vid); const st = b.ewbStatus(v); const e = v.ewb;
    const test = GstOnline.provider() === 'test'; const active = e && e.status === 'Generated';
    const it = await pick({ title: 'e-Way Bill: ' + b.voucherLabel(v) + (st.required ? '' : '  ·  ' + st.reason), items: [
      { label: 'Transport Details', mn: 'T', value: 'tr', off: active },
      { label: 'Generate e-Way Bill', mn: 'G', value: 'gen', off: active || !test, hint: !test ? 'test portal only' : '' },
      { label: 'Update Part-B (vehicle)', mn: 'B', value: 'pb', off: !active || !test },
      { label: 'Extend Validity', mn: 'X', value: 'ext', off: !active || !test },
      { label: 'Cancel e-Way Bill', mn: 'C', value: 'cancel', off: !active || !test },
      { label: 'Export e-Way Bill JSON (bulk upload)', mn: 'E', value: 'json', off: active },
      { label: 'Open the e-way bill portal', mn: 'P', value: 'portal' }] });
    if (!it) return;
    const gw = GstOnline.gateway();
    if (it.value === 'tr') return this.transportForm(vid);
    if (it.value === 'gen') {
      if (!v.transport || v.transport.distance === undefined) { if (!(await this.transportForm(vid))) return; }
      return GstOnline.act(() => gw.generateEwb(vid), () => { const w = b.voucher(vid).ewb; return 'e-Way bill ' + w.no + (w.validUpto ? ' valid till ' + dt2(w.validUpto) : ' (enter Part-B before the goods move)'); });
    }
    if (it.value === 'pb') {
      const r = await Dialog.prompt('Update Part-B', [{ key: 'veh', label: 'Vehicle number', required: true, value: e.vehicleNo || '' }, { key: 'place', label: 'From place', value: '' }]); if (!r) return;
      const rs = await pick({ title: 'Reason', items: Object.entries(LK.PARTB_REASONS).map(([k, label]) => ({ label, value: Number(k), mn: k })) }); if (!rs) return;
      return GstOnline.act(() => gw.updatePartB(vid, { vehicleNo: r.veh, fromPlace: r.place, reasonCode: rs.value }), 'Part-B updated');
    }
    if (it.value === 'ext') {
      const r = await Dialog.prompt('Extend e-Way Bill', [{ key: 'km', label: 'Remaining distance (km)', required: true }, { key: 'place', label: 'Current place', value: '' }],
        { note: 'Allowed from 8 hours before to 8 hours after expiry, up to 360 days from generation. Valid till ' + dt2(e.validUpto) + '.' }); if (!r) return;
      const rs = await pick({ title: 'Reason', items: Object.entries(LK.EWB_EXTEND_REASONS).map(([k, label]) => ({ label, value: Number(k) })) }); if (!rs) return;
      return GstOnline.act(() => gw.extendEwb(vid, { remainingDistance: Number(r.km), fromPlace: r.place, reasonCode: rs.value }), () => 'Extended till ' + dt2(b.voucher(vid).ewb.validUpto));
    }
    if (it.value === 'cancel') {
      const rs = await pick({ title: 'Reason for cancelling', items: Object.entries(LK.EWB_CANCEL_REASONS).map(([k, label]) => ({ label, value: Number(k), mn: k })) }); if (!rs) return;
      return GstOnline.act(() => gw.cancelEwb(vid, rs.value, rs.label), 'e-Way bill cancelled');
    }
    if (it.value === 'json') {
      try {
        if (!v.transport || v.transport.distance === undefined) { if (!(await this.transportForm(vid))) return; }
        const bill = b.ewbJson(b.voucher(vid)); const bad = LK.ewbCheck(bill); if (bad.length) { Toast.show(bad[0], true); return; }
        return GstOnline.saveJson('e-Way Bill ' + bill.docNo.replace(/\//g, '-') + '.json', LK.ewbBulk([bill]));
      } catch (err) { Toast.show(err.message, true); }
    }
    if (it.value === 'portal') return GstOnline.openPortal('ewb');
  }
};

/* ---------------------------------------------------------------- reports */
const statusOf = (b, v) => { void b;
  const e = v.einv;
  if (e && e.status === 'Generated') return 'Generated';
  if (e && e.status === 'Cancelled') return 'Cancelled';
  if (v.einvError) return 'Rejected';
  return 'Pending';
};
Object.assign(Reports, {
  einvoice(period) {
    return new ReportScreen('e-Invoice', {
      periodMode: 'period', period: period || App.period(), detailable: false,
      sub: () => { const s = App.books.gstOnlineSettings(); return (s.einvoice ? 'Applicable' + (s.einvoiceFrom ? ' from ' + LK.fmtDate(s.einvoiceFrom) : '') : 'e-Invoicing is off (Alt+O: settings)') + '  ·  ' + (s.provider === 'test' ? 'Test portal (not legally valid)' : 'Files: export JSON, upload on the IRP, import the response') + (s.aato10cr ? '  ·  30-day limit applies' : ''); },
      buttons: rs => {
        const test = GstOnline.provider() === 'test'; const cur = () => { const r = rs.curRow(); return r && r.voucherId; };
        return [
          { key: 'Alt+G', label: 'Generate All Pending', off: !test, run: () => this.einvBulk(rs) },
          { key: 'Alt+I', label: 'e-Invoice Actions', run: () => { const id = cur(); if (id) EInv.menu(id); else Toast.show('Select a voucher'); } },
          { key: 'Ctrl+E', label: 'Export Pending JSON', run: () => this.einvExport(rs) },
          { key: 'Alt+M', label: 'Import IRN File', run: () => this.einvImport(rs) },
          { key: 'Alt+O', label: 'Settings', run: () => App.push(gstOnlineSettingsForm()) },
          { key: 'Alt+V', label: 'e-Invoice Portal', run: () => GstOnline.openPortal('einv') }];
      },
      build: s => {
        const b = App.books; const { from, to } = s.period; const groups = { Pending: [], Rejected: [], Generated: [], Cancelled: [] };
        const today = LK.todayISO(); const lim = b.gstOnlineSettings().aato10cr;
        for (const v of b.sortedVouchers()) {
          if (v.date < from || v.date > to) continue;
          const st = b.einvStatus(v);
          if (!st.applicable && !v.einv) continue;
          groups[statusOf(b, v)].push(v);
        }
        const rows = []; s.pending = groups.Pending.concat(groups.Rejected).map(v => v.id);
        for (const [name, list] of Object.entries(groups)) {
          rows.push({ key: 'h' + name, cls: 'head', cells: [name + ' (' + list.length + ')', '', '', '', ''] });
          for (const v of list) {
            const g = b.gstInfo(v); const e = v.einv; const age = LK.addDays ? Math.round((Date.parse(today) - Date.parse(v.date)) / 86400000) : 0;
            const info = name === 'Generated' ? 'IRN ' + e.irn.slice(0, 20) + '…  Ack ' + e.ackNo : name === 'Cancelled' ? 'Cancelled ' + (e.cancelDt || '') + ' · ' + (e.cancelReason || '')
              : name === 'Rejected' ? (v.einvError.code ? v.einvError.code + ': ' : '') + v.einvError.msg : (lim ? (age > 30 ? 'Older than 30 days: IRP will refuse' : (30 - age) + ' day(s) left to report') : '');
            rows.push({ key: 'v' + v.id, ind: 1, voucherId: v.id, cls: name === 'Rejected' || (lim && name === 'Pending' && age > 30) ? 'neg' : '', drill: () => App.push(new VoucherScreen({ id: v.id })),
              cells: [LK.fmtDate(v.date), b.voucherLabel(v).replace(/ dated .*/, ''), g ? g.party : '', R.amt(g ? g.value : 0), info] });
          }
        }
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Voucher', w: '150px' }, { label: 'Party' }, { label: 'Invoice Value', cls: 'amt', w: '120px' }, { label: 'IRN / Status' }], rows };
      }
    });
  },
  async einvBulk(rs) {
    if (!GstOnline.need()) return;
    const ids = rs.pending || []; if (!ids.length) { Toast.show('Nothing pending'); return; }
    if (!(await Dialog.confirm('Generate e-invoices for ' + ids.length + ' voucher(s)?', 'Bulk e-Invoice'))) return;
    const gw = GstOnline.gateway(); let ok = 0; const errs = [];
    for (const id of ids) { try { await gw.generateIrn(id); ok++; } catch (e) { errs.push(App.books.voucherLabel(App.books.voucher(id)) + ': ' + e.message); if (e.queued) break; } }
    rs.rebuild(); Notifications.update();
    await Dialog.alert('Generated: ' + ok + (errs.length ? '\nNot generated: ' + errs.length + '\n\n' + errs.slice(0, 8).join('\n') : ''), 'Bulk e-Invoice');
  },
  async einvExport(rs) {
    if (!GstOnline.need()) return;
    const b = App.books; const out = []; const errs = [];
    for (const id of rs.pending || []) { try { const j = b.einvJson(b.voucher(id)); const bad = LK.einvCheck(j, { aato10cr: b.gstOnlineSettings().aato10cr }); if (bad.length) errs.push(b.gstDocNo(b.voucher(id)) + ': ' + bad[0]); else out.push(j); } catch (e) { errs.push(b.voucherLabel(b.voucher(id)) + ': ' + e.message); } }
    if (!out.length) { Toast.show(errs[0] || 'Nothing to export', true); return; }
    await GstOnline.saveJson('e-Invoices ' + rs.period.from + ' to ' + rs.period.to + '.json', out);
    if (errs.length) await Dialog.alert('Exported ' + out.length + '. Left out (correct them first):\n' + errs.slice(0, 10).join('\n'), 'e-Invoice JSON');
  },
  async einvImport(rs) {
    if (!GstOnline.need()) return;
    const f = await Store.openFile({ filters: [{ name: 'IRP response (JSON)', extensions: ['json'] }] }); if (!f) return;
    try { const r = LK.importIrnResponse(App.books, f.content); await App.persist(); rs.rebuild();
      await Dialog.alert('IRNs recorded: ' + r.recorded + (r.cancelled ? '\nCancelled: ' + r.cancelled : '') + (r.notFound.length ? '\nNot found in the books: ' + r.notFound.slice(0, 10).join(', ') : '') + (r.errors.length ? '\nErrors in the file: ' + r.errors.length : ''), 'Import IRN');
    } catch (e) { Toast.show(e.message, true); }
  },

  ewaybill(period) {
    return new ReportScreen('e-Way Bill', {
      periodMode: 'period', period: period || App.period(), detailable: false,
      sub: () => { const s = App.books.gstOnlineSettings(); return (s.ewb ? 'Applicable' : 'e-Way bills are off (Alt+O: settings)') + '  ·  ' + (s.provider === 'test' ? 'Test portal (not legally valid)' : 'Files: export JSON for bulk upload, import the numbers'); },
      buttons: rs => {
        const cur = () => { const r = rs.curRow(); return r && r.voucherId; };
        return [{ key: 'Alt+W', label: 'e-Way Bill Actions', run: () => { const id = cur(); if (id) Ewb.menu(id); else Toast.show('Select a voucher'); } },
          { key: 'Alt+T', label: 'Transport Details', run: async () => { const id = cur(); if (id) { await Ewb.transportForm(id); rs.rebuild(); } } },
          { key: 'Ctrl+E', label: 'Export Pending JSON', run: () => this.ewbExport(rs) },
          { key: 'Alt+M', label: 'Import EWB Numbers', run: () => this.ewbImport(rs) },
          { key: 'Alt+O', label: 'Settings', run: () => App.push(gstOnlineSettingsForm()) },
          { key: 'Alt+V', label: 'e-Way Bill Portal', run: () => GstOnline.openPortal('ewb') }];
      },
      build: s => {
        const b = App.books; const { from, to } = s.period; const now = new Date().toISOString();
        const groups = { 'Needed, not generated': [], Active: [], Expired: [], Cancelled: [] };
        for (const v of b.sortedVouchers()) {
          if (v.date < from || v.date > to) continue;
          const e = v.ewb;
          if (e && e.status === 'Cancelled') groups.Cancelled.push(v);
          else if (e && e.validUpto && e.validUpto < now) groups.Expired.push(v);
          else if (e) groups.Active.push(v);
          else if (b.ewbStatus(v).required) groups['Needed, not generated'].push(v);
        }
        s.pending = groups['Needed, not generated'].map(v => v.id);
        const rows = [];
        for (const [name, list] of Object.entries(groups)) {
          rows.push({ key: 'h' + name, cls: 'head', cells: [name + ' (' + list.length + ')', '', '', '', ''] });
          for (const v of list) {
            const g = b.gstInfo(v); const e = v.ewb; const t = v.transport || {};
            const hrs = e && e.validUpto ? (Date.parse(e.validUpto) - Date.now()) / 3600000 : null;
            const info = e ? 'EWB ' + e.no + (e.validUpto ? ' · valid till ' + dt2(e.validUpto) : ' · Part-B pending') + (e.vehicleNo ? ' · ' + e.vehicleNo : '') : (t.distance !== undefined ? t.distance + ' km' + (t.vehicleNo ? ' · ' + t.vehicleNo : '') : 'Transport details not entered (Alt+T)');
            rows.push({ key: 'v' + v.id, ind: 1, voucherId: v.id, cls: hrs !== null && hrs < 12 && name === 'Active' ? 'neg' : '', drill: () => App.push(new VoucherScreen({ id: v.id })),
              cells: [LK.fmtDate(v.date), b.voucherLabel(v).replace(/ dated .*/, ''), g ? g.party : '', R.amt(g ? g.value : 0), info] });
          }
        }
        return { type: 'table', columns: [{ label: 'Date', w: '90px' }, { label: 'Voucher', w: '150px' }, { label: 'Party' }, { label: 'Value', cls: 'amt', w: '120px' }, { label: 'e-Way Bill' }], rows };
      }
    });
  },
  async ewbExport(rs) {
    if (!GstOnline.need()) return;
    const b = App.books; const bills = []; const errs = [];
    for (const id of rs.pending || []) { try { const bill = b.ewbJson(b.voucher(id)); const bad = LK.ewbCheck(bill); if (bad.length) errs.push(bill.docNo + ': ' + bad[0]); else bills.push(bill); } catch (e) { errs.push(b.voucherLabel(b.voucher(id)) + ': ' + e.message); } }
    if (!bills.length) { Toast.show(errs[0] || 'Nothing to export', true); return; }
    await GstOnline.saveJson('e-Way Bills ' + rs.period.from + ' to ' + rs.period.to + '.json', LK.ewbBulk(bills));
    if (errs.length) await Dialog.alert('Exported ' + bills.length + '. Left out:\n' + errs.slice(0, 10).join('\n'), 'e-Way Bill JSON');
  },
  async ewbImport(rs) {
    if (!GstOnline.need()) return;
    const f = await Store.openFile({ filters: [{ name: 'e-Way bill list (JSON or CSV)', extensions: ['json', 'csv', 'txt'] }] }); if (!f) return;
    try { const r = LK.importEwbList(App.books, f.content); await App.persist(); rs.rebuild(); await Dialog.alert('e-Way bills recorded: ' + r.recorded + (r.notFound.length ? '\nNot matched: ' + r.notFound.slice(0, 10).join(', ') : ''), 'Import e-Way Bills'); }
    catch (e) { Toast.show(e.message, true); }
  },

  gst2b(period) {
    const b = App.books;
    const p0 = period || (() => { const d = LK.addDays(App.date().slice(0, 8) + '01', -1); return { from: d.slice(0, 8) + '01', to: d }; })();
    const rs = new ReportScreen('GSTR-2B Reconciliation', {
      periodMode: 'period', period: p0, detailable: false,
      sub: s => { const r = s.recon; if (!r) return 'GSTR-2B for ' + LK.gstPeriodCode(s.period.from) + ' is not imported (Alt+M: import the JSON from the portal' + (GstOnline.provider() === 'test' ? ', Alt+D: download' : '') + ')';
        const m = r.summary; return 'Matched ' + m.matched + ' · Mismatch ' + m.mismatch + ' · Probable ' + m.probable + ' · In 2B only ' + m.only2b + ' · In books only ' + m.onlyBooks + '  ·  A / R / P: IMS Accept / Reject / Pending'; },
      buttons: s => [
        { key: 'Alt+M', label: 'Import GSTR-2B', run: async () => { const f = await Store.openFile({ filters: [{ name: 'GSTR-2B JSON', extensions: ['json'] }] }); if (!f) return;
          try { const n = App.books.import2B(LK.parseGstr2b(f.content)); await App.persist(); Toast.show(n + ' documents imported'); s.rebuild(); } catch (e) { Toast.show(e.message, true); } } },
        { key: 'Alt+D', label: 'Download (test portal)', off: GstOnline.provider() !== 'test', run: () => GstOnline.act(() => GstOnline.gateway().download2b(LK.gstPeriodCode(s.period.from)), 'GSTR-2B downloaded') },
        { key: 'Ctrl+E', label: 'Export IMS Actions', run: () => GstOnline.saveJson('IMS actions ' + LK.gstPeriodCode(s.period.from) + '.json', App.books.imsExport()) },
        { key: 'Alt+V', label: 'GST Portal', run: () => GstOnline.openPortal('gst') }],
      build: s => {
        const b = App.books; const per = LK.gstPeriodCode(s.period.from);
        const r = b.reconcile2B(per); s.recon = r;
        if (!r) return { type: 'table', columns: [{ label: 'Status' }], rows: [], empty: 'No GSTR-2B for ' + per + '. Download the JSON from the GST portal (Returns > GSTR-2B > Download) and import it with Alt+M.' };
        const order = ['Mismatch', 'Probable', 'In 2B only', 'In books only', 'Matched'];
        const rows = [];
        for (const st of order) {
          const list = r.rows.filter(x => x.status === st); if (!list.length) continue;
          rows.push({ key: 'h' + st, cls: 'head', cells: [st + ' (' + list.length + ')', '', '', '', '', '', ''] });
          list.forEach((x, i) => {
            const d = x.doc; const v = x.v;
            const supplier = d ? (d.trdnm || d.ctin) : (b.gstInfo(v) || {}).party;
            const tax2b = d ? d.igst + d.cgst + d.sgst + d.cess : null;
            rows.push({ key: st + i + (d ? d.inum : v.id), ind: 1, imsKey: x.key, voucherId: v ? v.id : null, cls: st === 'Mismatch' || st === 'In 2B only' ? 'neg' : '',
              drill: v ? () => App.push(new VoucherScreen({ id: v.id })) : null,
              cells: [supplier, d ? d.inum : (v.ref || ''), d ? LK.fmtDate(d.dt) : LK.fmtDate(v.date), d ? R.amt(d.txval) : R.amt(x.book.txval), d ? R.amt(tax2b) : '', v ? b.voucherLabel(v).replace(/ dated .*/, '') + (x.diffs.length ? ' · ' + x.diffs.join('; ') : '') : '', x.ims ? x.ims.action : (d ? 'No action' : '')] });
          });
        }
        return { type: 'table', columns: [{ label: 'Supplier' }, { label: 'Invoice No.', w: '110px' }, { label: 'Date', w: '90px' }, { label: 'Taxable (2B)', cls: 'amt', w: '110px' }, { label: 'Tax (2B)', cls: 'amt', w: '100px' }, { label: 'In the books' }, { label: 'IMS', w: '90px' }], rows };
      }
    });
    rs.onKey = function (k) {
      const map = { A: 'Accepted', R: 'Rejected', P: 'Pending' };
      if (map[k] && !this.dirty) { const r = this.curRow(); if (r && r.imsKey) { App.books.setImsAction(r.imsKey, map[k]); App.persist(); this.rebuild(); Toast.show('IMS: ' + map[k]); } else Toast.show('Select a document from GSTR-2B'); return true; }
      return ReportScreen.prototype.onKey.call(this, k);
    };
    return rs;
  },

  msme(asOn) {
    return new ReportScreen('MSME Payables', {
      periodMode: 'asOn', period: { from: App.period().from, to: asOn || App.date() }, detailable: false, opts: { openOnly: true },
      sub: s => LK.msmeSection(App.books.fyStart(s.period.to)) + '  ·  micro and small suppliers (not traders): pay within 15 days, or the agreed period up to 45 days  ·  ' + (s.opts.openOnly ? 'Unpaid bills' : 'All bills'),
      buttons: s => [{ key: 'F5', label: s.opts.openOnly ? 'All Bills' : 'Unpaid Only', run: () => { s.opts.openOnly = !s.opts.openOnly; s.rebuild(); } },
        { key: 'Alt+Y', label: 'Year-end Check', run: () => App.push(Reports.msmeYearEnd(App.books.fyStart(s.period.to))) },
        { key: 'Alt+V', label: 'Udyam Portal', run: () => GstOnline.openPortal('udyam') }],
      build: s => {
        const b = App.books; const r = b.msmeReport(s.period.to, { openOnly: s.opts.openOnly }); const rows = [];
        if (!b.msmeSuppliers().length) return { type: 'table', columns: [{ label: 'Particulars' }], rows: [], empty: 'No micro or small suppliers. Set "MSME (Udyam) type" in the supplier ledgers (Sundry Creditors).' };
        for (const sp of r.suppliers) {
          rows.push({ key: 's' + sp.ledgerId, cls: 'bold', cells: [sp.name, sp.type + (sp.udyam ? ' · ' + sp.udyam : ''), sp.creditDays + ' days', '', R.amt(sp.open), sp.overdue ? 'Overdue ' + LK.fmtAmount(sp.overdue) : ''], drill: () => Actions.alterLedger(sp.ledgerId) });
          for (const bl of sp.bills) rows.push({ key: 'b' + sp.ledgerId + bl.date + bl.label, ind: 1, cls: bl.open && bl.overdueDays ? 'neg' : '', drill: bl.vid ? () => App.push(new VoucherScreen({ id: bl.vid })) : null,
            cells: [LK.fmtDate(bl.date) + '  ' + bl.label, R.amt(bl.amount), LK.fmtDate(bl.due), bl.paidOn ? LK.fmtDate(bl.paidOn) : '', bl.open ? R.amt(bl.open) : '', bl.status] });
        }
        rows.push({ key: 'tot', cls: 'total', cells: ['Total unpaid', '', '', '', R.amt(r.totals.open), 'Overdue ' + LK.fmtAmount(r.totals.overdue) + ' · due within 7 days ' + LK.fmtAmount(r.totals.dueSoon)] });
        return { type: 'table', columns: [{ label: 'Supplier / Bill' }, { label: 'Amount', cls: 'amt', w: '150px' }, { label: 'Due Date', w: '100px' }, { label: 'Paid On', w: '100px' }, { label: 'Unpaid', cls: 'amt', w: '120px' }, { label: 'Status', w: '200px' }], rows };
      }
    });
  },
  msmeYearEnd(fyStart) {
    return new ReportScreen('MSME Year-end Check', {
      periodMode: 'none', detailable: false,
      sub: () => { const y = App.books.msmeYearEnd(fyStart); return y.section + '  ·  FY ' + LK.fmtDate(y.fyStart) + ' to ' + LK.fmtDate(y.fyEnd) + '  ·  unpaid at year end after the due date: deductible only in the year of payment'; },
      build: () => {
        const y = App.books.msmeYearEnd(fyStart);
        const rows = y.rows.map((r, i) => ({ key: 'r' + i, cells: [r.supplier, LK.fmtDate(r.date) + '  ' + r.label, LK.fmtDate(r.due), R.amt(r.open)] }));
        rows.push({ key: 't', cls: 'total', cells: ['Total', '', '', R.amt(y.total)] });
        return { type: 'table', columns: [{ label: 'Supplier' }, { label: 'Bill' }, { label: 'Due Date', w: '100px' }, { label: 'Unpaid at Year End', cls: 'amt', w: '160px' }], rows, empty: 'Nothing unpaid beyond the due date at year end.' };
      }
    });
  },

  gstr9(fyStart) {
    const b = App.books; const fy = fyStart || b.fyStart(App.date());
    return new ReportScreen('GSTR-9', {
      periodMode: 'none', detailable: false,
      sub: () => 'Annual return · FY ' + LK.fmtDate(fy) + ' to ' + LK.fmtDate(b.fyEnd(fy)) + '  ·  draft from the books: check every table on the portal or the offline tool',
      buttons: () => [{ key: 'Ctrl+E', label: 'Export Draft JSON', run: () => GstOnline.saveJson('GSTR9_' + b.companyGst().gstin + '_' + b.fyEnd(fy).slice(0, 4) + '.json', App.books.gstr9Json(fy)) },
        { key: 'F2', label: 'Change Year', run: async () => { const d = await Dialog.date('Financial year containing', fy); if (d) App.replace(Reports.gstr9(App.books.fyStart(d))); } }],
      build: () => {
        const g = App.books.gstr9(fy); const rows = [];
        const T = (label, t, key) => rows.push({ key: key || label, ind: 1, cells: [label, R.amt(t.txval), R.amt(t.iamt), R.amt(t.camt), R.amt(t.samt), R.amt(t.csamt)] });
        const H = label => rows.push({ key: 'h' + label, cls: 'head', cells: [label, '', '', '', '', ''] });
        H('4. Outward supplies on which tax is payable');
        T('4A Supplies to unregistered persons (B2C)', g.t4.b2c); T('4B Supplies to registered persons (B2B)', g.t4.b2b); T('4C Exports with payment of tax', g.t4.exp); T('4D Supplies to SEZ with payment', g.t4.sez);
        T('4G Inward supplies on reverse charge', g.t4.rchrg); T('4I Credit notes', g.t4.cr_nt); T('4J Debit notes', g.t4.dr_nt); T('4N Total', g.t4.total, '4N');
        H('5. Outward supplies on which tax is not payable');
        T('5A Exports without payment (LUT)', g.t5.zero_rtd); T('5B Supplies to SEZ without payment', g.t5.sez); T('5D Exempted', g.t5.exmt); T('5E Nil rated', g.t5.nil); T('5F Non-GST supply', g.t5.non_gst); T('5H Credit notes', g.t5.cr_nt);
        H('6. Input tax credit availed');
        T('6B Inputs', g.t6.inputs); T('6B Capital goods', g.t6.capital); T('6B Input services', g.t6.services); T('6C Reverse charge: unregistered', g.t6.rcm_unreg); T('6D Reverse charge: registered', g.t6.rcm_reg);
        T('6E Import of goods', g.t6.imp_goods); T('6F Import of services', g.t6.imp_svc);
        H('7. ITC reversed / ineligible'); T('7 Ineligible (section 17(5))', g.t7.inelig);
        H('8. Other ITC information'); T('8A ITC as per GSTR-2B (' + g.t8.have2b + ' month(s) imported)', g.t8.a); T('8B ITC in 6B', g.t8.b); T('8D Difference (8A - 8B)', g.t8.d);
        return { type: 'table', columns: [{ label: 'Table' }, { label: 'Taxable Value', cls: 'amt', w: '140px' }, { label: 'IGST', cls: 'amt', w: '110px' }, { label: 'CGST', cls: 'amt', w: '110px' }, { label: sgstLabel(), cls: 'amt', w: '110px' }, { label: 'Cess', cls: 'amt', w: '90px' }], rows };
      }
    });
  },

  gstOnlineLog() {
    return new ReportScreen('GST Online Log', {
      periodMode: 'none', detailable: false, sub: () => { const o = App.books.d.gstOnline || {}; return 'Every call to the GST systems' + ((o.queue || []).length ? '  ·  ' + o.queue.length + ' waiting in the queue' : ''); },
      buttons: rs => [{ key: 'Alt+R', label: 'Retry Queue Now', run: async () => { const g = GstOnline.gateway(); if (!g) { Toast.show('Queue is used with an online connection'); return; } const r = await g.retryQueue(true); Toast.show('Sent ' + r.sent + ', waiting ' + r.waiting + ', failed ' + r.failed); rs.rebuild(); } },
        { key: 'Alt+D', label: 'Remove Failed', run: async () => { const o = App.books.d.gstOnline || {}; for (const j of (o.queue || []).filter(x => x.status === 'failed')) App.books.updateGstJob(j.id, { done: true }); await App.persist(); rs.rebuild(); } }],
      build: () => {
        const o = App.books.d.gstOnline || {}; const rows = [];
        for (const j of o.queue || []) rows.push({ key: 'q' + j.id, cls: j.status === 'failed' ? 'neg' : 'bold', cells: [dt2(j.at), j.kind, (j.meta && j.meta.ref) || '', j.status === 'failed' ? 'Failed' : 'Waiting (try ' + j.attempts + ', next ' + dt2(j.nextAt) + ')', j.error] });
        for (const c of (o.calls || []).slice().reverse().slice(0, 1000)) rows.push({ key: 'c' + c.at + c.kind + c.ref, cls: c.ok ? '' : 'neg', cells: [dt2(c.at), c.kind, c.ref, c.ok ? 'OK (' + c.ms + ' ms)' : 'Error ' + (c.code || ''), c.ok ? c.result : c.error] });
        return { type: 'table', columns: [{ label: 'Time', w: '130px' }, { label: 'Action', w: '110px' }, { label: 'Document', w: '220px' }, { label: 'Result', w: '170px' }, { label: 'Details' }], rows, empty: 'No online calls yet.' };
      }
    });
  },

  notifications() {
    return new ReportScreen('Notifications', {
      periodMode: 'none', detailable: false, sub: () => 'As on ' + LK.fmtDateLong(App.date()) + '  ·  due dates follow the standing rules; check the GST portal for extensions',
      build: () => {
        const list = Notifications.list();
        const go = n => n.kind === 'return' ? () => App.push(n.ref.form === 'GSTR-3B' ? Reports.gstr3b({ from: n.ref.from, to: n.ref.to }) : n.ref.form === 'GSTR-9' ? Reports.gstr9(App.books.fyStart(n.ref.from)) : Reports.gstr1({ from: n.ref.from, to: n.ref.to }))
          : n.kind === 'einv' ? () => App.push(Reports.einvoice()) : n.kind === 'ewb' ? () => App.push(Reports.ewaybill()) : n.kind === 'queue' ? () => App.push(Reports.gstOnlineLog()) : n.kind === 'msme' ? () => App.push(Reports.msme()) : n.kind === 'tds' ? () => App.push(n.ref && n.ref.form && n.ref.form.endsWith('-PAY') ? Reports.tdsPayable() : n.ref ? Reports.tdsReturn(n.ref.period, n.ref.form === 'TDS-NR' ? 'NR' : n.ref.form) : Reports.tdsDeductions('', true)) : null;
        const rows = list.map((n, i) => ({ key: 'n' + i, cls: n.level === 'error' ? 'neg' : n.level === 'warn' ? 'bold' : '', drill: go(n), cells: [n.level === 'error' ? 'Overdue / error' : n.level === 'warn' ? 'Attention' : 'Information', n.title, n.detail] }));
        return { type: 'table', columns: [{ label: 'Type', w: '130px' }, { label: 'Notification' }, { label: 'Details' }], rows, empty: 'No notifications.' };
      }
    });
  }
});

/* ---------------------------------------------------------------- notification centre (Ctrl+Alt+N) and title-bar badge */
const Notifications = {
  cache: null,
  list() { const b = App.books; if (!b) return []; try { return b.gstNotifications(App.date(), new Date().toISOString()); } catch (e) { console.warn(e); return []; } },
  update() {
    const el = document.getElementById('tb-notif'); if (!el) return;
    const n = App.books ? this.list().filter(x => x.level !== 'info').length : 0;
    el.textContent = n ? '● ' + n : ''; el.title = n ? n + ' notification(s): Ctrl+Alt+N' : '';
  },
  open() { if (!App.co) { Toast.show('No company open'); return; } App.push(Reports.notifications()); }
};
GLOBAL_KEYS['Ctrl+Alt+N'] = () => Notifications.open();
(function badge() {
  const host = document.querySelector('.tb-right');
  if (host && !document.getElementById('tb-notif')) host.insertBefore(h('span', { id: 'tb-notif', class: 'tb-notif', onmousedown: e => { e.preventDefault(); Notifications.open(); } }), host.firstChild);
  const chrome = App.chrome.bind(App);
  let last = 0;
  App.chrome = function () { chrome(); if (Date.now() - last > 3000) { last = Date.now(); setTimeout(() => Notifications.update(), 0); } };
  setInterval(() => Notifications.update(), 60000);
})();

/* ---------------------------------------------------------------- GSTR-1 / GSTR-3B: portal, upload, filing status */
function filingButtons(form) {
  return s => {
    const per = LK.gstPeriodCode(s.period.to);
    const test = GstOnline.provider() === 'test';
    return [{ key: 'Alt+V', label: 'GST Portal', run: () => GstOnline.openPortal('gst') },
      { key: 'Alt+J', label: 'Upload to Portal', off: !test, offMsg: 'Upload needs an online connection (test portal); otherwise use Ctrl+E and upload the JSON', run: async () => {
        if (!GstOnline.need()) return;
        const b = App.books; const json = form === 'GSTR-1' ? b.gstr1Json(b.gstr1(s.period.from, s.period.to)) : b.gstr3bJson(b.gstr3b(s.period.from, s.period.to));
        await GstOnline.act(() => GstOnline.gateway().uploadReturn(form, per, json), form + ' uploaded'); s.rebuild(); } },
      { key: 'Alt+F', label: test ? 'File Return' : 'Mark as Filed', run: async () => {
        if (!GstOnline.need()) return;
        if (test) { const r = await Dialog.prompt('File ' + form + ' ' + per, [{ key: 'otp', label: 'EVC OTP', type: 'password', required: true }], { note: 'Test portal: the OTP is 123456.' }); if (!r) return; await GstOnline.act(() => GstOnline.gateway().fileReturn(form, per, r.otp), r2 => form + ' filed. ARN ' + (r2 && r2.arn)); }
        else { const r = await Dialog.prompt('Mark ' + form + ' ' + per + ' as filed', [{ key: 'arn', label: 'ARN', required: true }, { key: 'date', label: 'Filed on', type: 'date', value: App.date() }]); if (!r) return;
          try { App.books.recordFiling({ form, period: per, status: 'Filed', arn: r.arn.trim().toUpperCase(), filedOn: r.date }); await App.persist(); Toast.show(form + ' ' + per + ' marked as filed'); } catch (e) { Toast.show(e.message, true); } }
        s.rebuild(); Notifications.update(); } }];
  };
}
function filingSub(form, s) {
  const per = LK.gstPeriodCode(s.period.to); const f = App.books.filing(form, per);
  return f ? '  ·  ' + form + ' ' + per + ': ' + f.status + (f.arn ? ' (ARN ' + f.arn + ')' : '') : '  ·  ' + form + ' ' + per + ': not filed';
}
(function extendReturns() {
  for (const [name, form] of [['gstr1', 'GSTR-1'], ['gstr3b', 'GSTR-3B']]) {
    const orig = Reports[name];
    Reports[name] = function (...a) {
      const rs = orig.apply(this, a);
      const ob = rs.cfg.buttons, os = rs.cfg.sub;
      rs.cfg.buttons = s => (ob ? ob(s) : []).concat(filingButtons(form)(s));
      rs.cfg.sub = s => (os ? os(s) : '') + filingSub(form, s) + (form === 'GSTR-3B' ? '  ·  Table 3 is locked to GSTR-1/1A on the portal' : '');
      return rs;
    };
  }
})();

/* ---------------------------------------------------------------- printed invoice: IRN, Ack, QR, e-way bill */
function qrSvg(text, px) {
  if (typeof qrcode !== 'function' || !text) return null;
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); const size = px || 132; const cell = size / (n + 8);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + ((c + 4) * cell).toFixed(2) + ' ' + ((r + 4) * cell).toFixed(2) + 'h' + cell.toFixed(2) + 'v' + cell.toFixed(2) + 'h-' + cell.toFixed(2) + 'z';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.setAttribute('class', 'inv-qr');
  const bg = document.createElementNS(ns, 'rect'); bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#fff'); svg.appendChild(bg);
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#000'); svg.appendChild(p);
  svg.dataset.modules = n;
  return svg;
}
(function extendPrint() {
  const sheet = InvoicePrintScreen.prototype.sheet;
  InvoicePrintScreen.prototype.sheet = function (v, copyLabel) {
    const el = sheet.call(this, v, copyLabel);
    const e = v.einv; const w = v.ewb;
    const active = e && e.status === 'Generated';
    if (!active && !(w && w.status === 'Generated')) return el;
    const lines = [];
    if (active) lines.push(['IRN', e.irn], ['Ack No.', e.ackNo], ['Ack Date', e.ackDt]);
    if (w && w.status === 'Generated') lines.push(['e-Way Bill No.', w.no + (w.validUpto ? '  (valid till ' + dt2(w.validUpto) + ')' : '')]);
    const box = h('div', { class: 'inv-einv', 'data-notr': true },
      h('div', { class: 'inv-einv-txt' }, active ? h('div', { class: 'inv-einv-h', text: 'e-Invoice' + (e.provider === 'test' ? '  (TEST PORTAL: NOT LEGALLY VALID)' : '') }) : null,
        h('table', null, h('tbody', null, lines.map(([k, x]) => h('tr', null, h('td', { class: 'k', text: k }), h('td', { class: 'v', text: x })))))),
      active && e.signedQr ? qrSvg(e.signedQr, 132) : null);
    const anchor = el.querySelector('.inv-grid') || el.firstChild;
    el.insertBefore(box, anchor);
    return el;
  };
})();

/* ---------------------------------------------------------------- voucher screen: Alt+I, Alt+W, prompt after saving */
(function extendVoucher() {
  const buttons = VoucherScreen.prototype.buttons;
  VoucherScreen.prototype.buttons = function () {
    const b = buttons.call(this);
    if (this.alterId && App.books.gstOn() && this.isGstBase && this.isGstBase()) {
      b.push({ key: 'Alt+I', label: 'e-Invoice', run: () => EInv.menu(this.alterId) }, { key: 'Alt+W', label: 'e-Way Bill', run: () => Ewb.menu(this.alterId) });
    }
    return b;
  };
  const save = VoucherScreen.prototype.save;
  VoucherScreen.prototype.save = async function () {
    const b = App.books; const before = b.d.vouchers.length; const alter = this.alterId;
    await save.call(this);
    if (alter && App.top() === this) return; // not saved
    const v = alter ? b.voucher(alter) : (b.d.vouchers.length > before ? b.d.vouchers[b.d.vouchers.length - 1] : null);
    if (!v || (v.einv && v.einv.status === 'Generated')) return;
    const s = b.gstOnlineSettings(); if (!s.einvoice || !s.promptAfterSave) return;
    const st = b.einvStatus(v); if (!st.applicable) return;
    if (s.provider === 'test') {
      if (await Dialog.confirm('Generate the e-invoice for ' + b.voucherLabel(v) + ' now?', 'e-Invoice')) await GstOnline.act(() => GstOnline.gateway().generateIrn(v.id), () => 'e-Invoice generated: IRN ' + b.voucher(v.id).einv.irn.slice(0, 16) + '…');
      App.focusTop();
    } else Toast.show('e-Invoice pending for ' + b.voucherLabel(v) + ': Alt+G > e-Invoice to export the JSON');
  };
})();

/* ---------------------------------------------------------------- menus and Go To */
(function extendMenus() {
  const z = Menus['Alt+Z'];
  Menus['Alt+Z'] = () => [
    { label: 'e-Invoice', mn: 'I', run: () => App.push(Reports.einvoice()), off: onlineOff(), offMsg: ONLINE_OFF_MSG },
    { label: 'e-Way Bill', mn: 'W', run: () => App.push(Reports.ewaybill()), off: onlineOff(), offMsg: ONLINE_OFF_MSG },
    { label: 'GSTR-2B Reconciliation (IMS)', mn: 'R', run: () => App.push(Reports.gst2b()), off: onlineOff(), offMsg: ONLINE_OFF_MSG },
    { label: 'GST Online Settings', mn: 'O', run: () => App.push(gstOnlineSettingsForm()), off: onlineOff(), offMsg: ONLINE_OFF_MSG },
    { label: 'GST Online Log', mn: 'G', run: () => App.push(Reports.gstOnlineLog()), off: !App.co },
    { label: 'Open GST Portal', mn: 'P', hint: 'Alt+V in GSTR-1', run: () => GstOnline.openPortal('gst') }
  ].concat(z().filter(x => !/^GST: Upload|^e-Invoice \/ e-Way/.test(x.label)));
  const base = gstReportsMenu;
  gstReportsMenu = function () {
    const m = base();
    const sec = m.cfg.sections;
    m.cfg.sections = () => sec().concat([{ header: 'Online', items: [
      { label: 'e-Invoice', mn: 'I', run: () => App.push(Reports.einvoice()) }, { label: 'e-Way Bill', mn: 'W', run: () => App.push(Reports.ewaybill()) },
      { label: 'GSTR-2B Reconciliation (IMS)', mn: 'R', run: () => App.push(Reports.gst2b()) }, { label: 'GSTR-9 Annual Return', mn: '9', run: () => App.push(Reports.gstr9()) },
      { label: 'MSME Payables (15/45 days)', mn: 'M', run: () => App.push(Reports.msme()) }, { label: 'Notifications', mn: 'O', hint: 'Ctrl+Alt+N', run: () => Notifications.open() },
      { label: 'GST Online Settings', mn: 'S', run: () => App.push(gstOnlineSettingsForm()) }] }]);
    return m;
  };
  const go = GoTo.items.bind(GoTo);
  GoTo.items = function () {
    const off = onlineOff(); const co = !!App.co;
    const R_ = (label, fn, kw, o) => ({ label, sectName: 'GST', keywords: kw, off: o === undefined ? off : o, run: fn });
    return go().concat([
      R_('e-Invoice', () => Reports.einvoice(), 'irn einvoice irp'), R_('e-Way Bill', () => Reports.ewaybill(), 'ewb eway transport'),
      R_('GSTR-2B Reconciliation', () => Reports.gst2b(), 'ims 2b purchase match itc'), R_('GSTR-9', () => Reports.gstr9(), 'annual return'),
      R_('MSME Payables', () => Reports.msme(), '43b 45 days udyam micro small', !co), R_('Notifications', () => Reports.notifications(), 'due dates reminders', !co),
      R_('GST Online Log', () => Reports.gstOnlineLog(), 'queue calls audit', !co),
      Object.assign(R_('GST Online Settings', () => App.push(gstOnlineSettingsForm()), 'einvoice ewaybill gsp connect'), { action: true }),
      Object.assign(R_('Open GST Portal', () => GstOnline.openPortal('gst'), 'gst.gov.in'), { action: true, off: false })]);
  };
})();
