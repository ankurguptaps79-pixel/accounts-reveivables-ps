'use strict';
/* ============================================================
   PS-AR — Pradeep Sales · Accounts Receivable ledger
   Standalone, manual ledger. No order system, no login.
   Bills and payments per party; payments adjust bills FIFO.
   ============================================================ */

/* ---------------- helpers ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthStartISO = () => todayISO().slice(0, 8) + '01';
const fmtDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; };
const daysBetween = (fromISO, toISO) => Math.floor((new Date(toISO) - new Date(fromISO)) / 86400000);
const addDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const readForm = (formEl) => { const o = {}; new FormData(formEl).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; };
const byId = (id) => document.getElementById(id);
function downloadFile(name, text, type) {
  const blob = new Blob(['\ufeff' + text], { type: type || 'text/plain' }); // BOM so Excel opens ₹ correctly
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function toCSV(headers, rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [headers.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n');
}

/* ---------------- storage ---------------- */
const Store = {
  KEY: 'ps_ar_db_v1',
  mem: null,
  persistent: true,
  load() {
    let raw = null;
    try { raw = localStorage.getItem(this.KEY); } catch (e) { this.persistent = false; }
    this.mem = raw ? JSON.parse(raw) : null;
    if (!this.mem) { this.mem = seedDb(); this.save(); }
    // heal sequence counters so ids can never collide after restores/merges
    const s = this.mem.meta.seq;
    s.party = Math.max(s.party || 0, this.mem.parties.reduce((m, x) => Math.max(m, x.id || 0), 0));
    s.entry = Math.max(s.entry || 0, this.mem.entries.reduce((m, x) => Math.max(m, x.id || 0), 0));
    return this.mem;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.mem)); } catch (e) { this.persistent = false; } },
  replace(obj) { this.mem = obj; this.save(); },
};
const db = () => Store.mem;
function uidify() {
  const d = db();
  d.parties.forEach((p) => { if (!p.uid) p.uid = uid(); });
  d.entries.forEach((e) => { if (!e.uid) e.uid = uid(); });
}
const save = () => { uidify(); Store.save(); if (typeof window !== 'undefined' && window.__psarPush) window.__psarPush(); };
function nextSeq(name) { const m = db().meta.seq; m[name] = (m[name] || 0) + 1; save(); return m[name]; }
function seedDb() {
  return {
    app: 'PS-AR', version: 1,
    meta: { seq: {}, createdAt: new Date().toISOString() },
    settings: { businessName: 'Pradeep Sales', defaultCreditDays: 30 },
    parties: [],   // {id, code, name, phone, city, creditDays, active}
    entries: [],   // {id, partyId, type:'bill'|'payment', date, amount, ref, note}
  };
}

const party = (id) => db().parties.find((p) => p.id === Number(id));
const partyName = (id) => { const p = party(id); return p ? p.name : '—'; };
const creditDaysFor = (p) => (p && p.creditDays > 0 ? p.creditDays : db().settings.defaultCreditDays);
const LOGO = 'data:image/jpeg;base64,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';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const maxId = (arr) => arr.reduce((m, x) => Math.max(m, x.id || 0), 0);

/* Merge entries/parties from another device (mobile quick-entry export
   or a full backup). Parties match by name (case-insensitive); entries
   dedupe by uid, or by party+type+date+amount+ref when uid is absent. */
function mergeData(obj) {
  const d = db();
  let addedP = 0, addedE = 0, skipped = 0;
  const nameMap = {};
  d.parties.forEach((p) => { nameMap[p.name.toLowerCase()] = p.id; });
  const idMap = {};
  (obj.parties || []).forEach((p) => {
    const key = (p.name || '').toLowerCase();
    if (!key) return;
    if (nameMap[key] != null) { idMap[p.id] = nameMap[key]; return; }
    const np = { id: maxId(d.parties) + 1, uid: uid(), code: 'P' + String(nextSeq('partyCode')).padStart(4, '0'), name: p.name, city: p.city || '', phone: p.phone || '', creditDays: Number(p.creditDays || 0), active: true };
    d.parties.push(np); nameMap[key] = np.id; idMap[p.id] = np.id; addedP++;
  });
  const uids = new Set(d.entries.map((e) => e.uid).filter(Boolean));
  const fp = (e) => [e.partyId, e.type, e.date, Number(e.amount).toFixed(2), e.ref || ''].join('|');
  const fps = new Set(d.entries.map(fp));
  (obj.entries || []).forEach((e) => {
    const pid = idMap[e.partyId] != null ? idMap[e.partyId] : e.partyId;
    if (!party(pid) || !(Number(e.amount) > 0) || (e.type !== 'bill' && e.type !== 'payment')) { skipped++; return; }
    const cand = { id: maxId(d.entries) + 1, uid: e.uid || undefined, partyId: Number(pid), type: e.type, date: e.date || todayISO(), amount: Math.round(Number(e.amount) * 100) / 100, ref: e.ref || '' };
    if (cand.uid && uids.has(cand.uid)) { skipped++; return; }
    if (!cand.uid && fps.has(fp(cand))) { skipped++; return; }
    d.entries.push(cand);
    if (cand.uid) uids.add(cand.uid);
    fps.add(fp(cand));
    addedE++;
  });
  save();
  return { addedP, addedE, skipped };
}

/* ============================================================
   CORE LEDGER MATH — FIFO adjustment
   Payments for a party are pooled in date order and consumed by
   bills in date order (oldest bill first). Everything downstream
   (receivables, aging, forecast, outstanding) derives from this.
   ============================================================ */
const byDateId = (a, b) => (a.date === b.date ? a.id - b.id : a.date.localeCompare(b.date));

function fifoState(partyId) {
  const p = party(partyId);
  const es = db().entries.filter((e) => e.partyId === Number(partyId));
  const bills = es.filter((e) => e.type === 'bill').slice().sort(byDateId);
  const pays = es.filter((e) => e.type === 'payment').slice().sort(byDateId);
  let pool = pays.reduce((s, x) => s + x.amount, 0);
  const today = todayISO();
  const out = bills.map((b) => {
    const paid = Math.min(b.amount, pool);
    pool = Math.round((pool - paid) * 100) / 100;
    const outstanding = Math.round((b.amount - paid) * 100) / 100;
    const dueDate = addDays(b.date, creditDaysFor(p));
    return {
      ...b, paid, outstanding, dueDate,
      age: daysBetween(b.date, today),          // days since bill date
      overdueDays: daysBetween(dueDate, today), // +ve overdue, -ve due in N days
    };
  });
  return { bills: out, advance: pool, paysTotal: pays.reduce((s, x) => s + x.amount, 0) };
}

function partyBalance(partyId) {
  const es = db().entries.filter((e) => e.partyId === Number(partyId));
  const b = es.filter((e) => e.type === 'bill').reduce((s, x) => s + x.amount, 0);
  const p = es.filter((e) => e.type === 'payment').reduce((s, x) => s + x.amount, 0);
  return Math.round((b - p) * 100) / 100; // +ve receivable, -ve advance
}

const AGE_BUCKETS = [[0, 30, '0–30'], [31, 60, '31–60'], [61, 90, '61–90'], [91, 180, '91–180'], [181, Infinity, '180+']];
function agingForParty(partyId) {
  const st = fifoState(partyId);
  const b = [0, 0, 0, 0, 0, 0];
  st.bills.forEach((bill) => {
    if (bill.outstanding <= 0.005) return;
    const ix = AGE_BUCKETS.findIndex(([lo, hi]) => bill.age >= lo && bill.age <= hi);
    b[ix === -1 ? 4 : ix] += bill.outstanding;
    b[5] += bill.outstanding;
  });
  return b;
}

const FC_BUCKETS = [
  { key: 'overdue', label: 'Already overdue', test: (d) => d > 0 },
  { key: 'w1', label: 'Due in 0–7 days', test: (d) => d <= 0 && d >= -7 },
  { key: 'w2', label: 'Due in 8–15 days', test: (d) => d < -7 && d >= -15 },
  { key: 'w3', label: 'Due in 16–30 days', test: (d) => d < -15 && d >= -30 },
  { key: 'w4', label: 'Due in 31–60 days', test: (d) => d < -30 && d >= -60 },
  { key: 'w5', label: 'Due after 60 days', test: (d) => d < -60 },
];
function forecast() {
  // per party per window: amount; plus totals and party counts
  const rows = {};   // partyId -> [6 amounts]
  const totals = new Array(FC_BUCKETS.length).fill(0);
  db().parties.forEach((p) => {
    const st = fifoState(p.id);
    st.bills.forEach((b) => {
      if (b.outstanding <= 0.005) return;
      const ix = FC_BUCKETS.findIndex((w) => w.test(b.overdueDays));
      if (ix === -1) return;
      if (!rows[p.id]) rows[p.id] = new Array(FC_BUCKETS.length).fill(0);
      rows[p.id][ix] += b.outstanding;
      totals[ix] += b.outstanding;
    });
  });
  const counts = FC_BUCKETS.map((_, ix) => Object.values(rows).filter((r) => r[ix] > 0.005).length);
  return { rows, totals, counts };
}

/* ---------------- shell / router ---------------- */
const PS = { nav(h) { location.hash = h; }, _csv: null, ledgerParty: 0 };

const NAV = [
  ['#/dashboard', 'DSH', 'Dashboard'],
  ['#/ledger', 'LGR', 'Ledger / Entry'],
  ['#/receivables', 'RCV', 'Receivables'],
  ['#/aging', 'AGE', 'Aging Report'],
  ['#/forecast', 'FCT', 'Collection Forecast'],
  ['#/outstanding', 'OUT', 'Outstanding Summary'],
  ['#/parties', 'PTY', 'Parties'],
  ['#/backup', 'BKP', 'Backup & Settings'],
];

function pageHead(crumb, title, actions) {
  return '<div class="page-head"><div><div class="crumb">' + esc(crumb) + '</div><h1>' + esc(title) + '</h1></div><div class="head-actions">' + (actions || '') + '</div></div>';
}
function exportButtons() {
  return '<button class="btn btn-ghost no-print" onclick="PS.exportCSV()">Download CSV (Excel)</button>' +
    '<button class="btn btn-ghost no-print" onclick="window.print()">Download PDF (Print)</button>';
}
PS.exportCSV = function () {
  if (!PS._csv) { alert('Nothing to export on this screen.'); return; }
  const rows = PS._csv.rows.map((r) => r.map((c) => (typeof c === 'number' ? c.toFixed(2) : c)));
  downloadFile(PS._csv.name + '-' + todayISO() + '.csv', toCSV(PS._csv.headers, rows), 'text/csv');
};

function render() {
  const root = byId('root');
  const hash = location.hash || '#/dashboard';
  const seg = hash.replace(/^#\//, '').split('/');
  PS._csv = null;
  let main;
  try { main = route(seg); } catch (e) { main = '<div class="alert alert-error">Error: ' + esc(e.message) + '</div>'; console.error(e); }
  const nav = NAV.map(([h, code, label]) =>
    '<a href="' + h + '"' + (('#/' + seg[0]) === h ? ' class="active"' : '') + '><span class="code">' + code + '</span>' + label + '</a>').join('');
  root.innerHTML =
    '<div class="shell"><aside class="sidebar no-print">' +
    '<div class="brand"><img class="logo" src="' + LOGO + '" alt="PS"><div><div class="name">PS-AR</div><div class="sub">' + esc(db().settings.businessName.toUpperCase()) + ' · RECEIVABLES</div></div></div>' +
    '<nav class="nav">' + nav + '</nav>' +
    '<div class="foot"><span class="muted">' + db().parties.length + ' parties · ' + db().entries.length + ' entries</span><div id="syncStatus" class="muted" style="margin-top:5px;font-size:11.5px">' + esc(window.__psarSyncText || 'Cloud sync off — local data only') + '</div></div>' +
    '</aside><main class="main">' +
    (Store.persistent ? '' : '<div class="alert alert-error no-print">Browser storage unavailable here — data will NOT save. Download the file and open it directly in Chrome/Edge/Firefox.</div>') +
    main + '</main></div>';
  const f = window.__afterRender; window.__afterRender = null; if (f) f();
}
function route(seg) {
  switch (seg[0]) {
    case 'ledger': return Ledger.view(seg[1] ? Number(seg[1]) : PS.ledgerParty);
    case 'receivables': return Recv.view();
    case 'aging': return Aging.view();
    case 'forecast': return Forecast.view();
    case 'outstanding': return Outstanding.view();
    case 'parties': return Parties.view(seg[1] ? Number(seg[1]) : 0);
    case 'backup': return Backup.view();
    default: return Dash.view();
  }
}

/* ============================================================
   PARTIES
   ============================================================ */
const Parties = {
  view(editId) {
    const e = editId ? party(editId) : null;
    const rows = db().parties.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
      const bal = partyBalance(p.id);
      return '<tr><td class="mono">' + esc(p.code) + '</td><td><strong>' + esc(p.name) + '</strong>' + (p.active ? '' : ' <span class="badge badge-red">inactive</span>') + '</td><td>' + esc(p.city || '—') + '</td><td class="mono">' + esc(p.phone || '—') + '</td><td class="right mono">' + creditDaysFor(p) + 'd</td><td class="right mono">' + (bal >= 0 ? fmt(bal) : fmt(-bal) + ' Adv') + '</td>' +
        '<td class="no-print"><a class="btn btn-ghost btn-sm" href="#/parties/' + p.id + '">Edit</a> <a class="btn btn-ghost btn-sm" href="#/ledger/' + p.id + '">Ledger</a></td></tr>';
    }).join('');
    const v = (k, d) => esc(e ? (e[k] ?? '') : (d || ''));
    return pageHead('PTY', 'Parties') + '<div id="msg"></div>' +
      '<form class="card no-print" style="margin-bottom:14px" onsubmit="return Parties.save(event,' + (editId || 'null') + ')"><div class="card-body">' +
      '<h2 class="sub-h" style="margin-top:0">' + (e ? 'Edit party — ' + esc(e.name) : 'Add a party') + '</h2><div class="form-grid">' +
      '<div class="field span2"><label>Name *</label><input name="name" required value="' + v('name') + '" placeholder="Sharma Auto Parts"></div>' +
      '<div class="field"><label>City</label><input name="city" value="' + v('city') + '"></div>' +
      '<div class="field"><label>Phone</label><input name="phone" value="' + v('phone') + '"></div>' +
      '<div class="field"><label>Credit days</label><input class="mono" name="creditDays" type="number" min="0" value="' + v('creditDays') + '" placeholder="' + db().settings.defaultCreditDays + ' (default)"></div>' +
      (e ? '<div class="field"><label>Status</label><label class="chk"><input type="checkbox" name="active"' + (e.active ? ' checked' : '') + '> Active</label></div>' : '') +
      '</div><div class="form-actions"><button class="btn btn-primary">' + (e ? 'Save changes' : 'Add party') + '</button>' +
      (e ? '<a class="btn btn-ghost" href="#/parties">Cancel</a>' : '') + '</div></div></form>' +
      '<div class="table-wrap"><table><thead><tr><th>Code</th><th>Name</th><th>City</th><th>Phone</th><th class="right">Credit</th><th class="right">Balance</th><th class="no-print"></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="empty">No parties yet — add your first retailer above.</td></tr>') + '</tbody></table></div>';
  },
  save(ev, editId) {
    ev.preventDefault();
    const f = readForm(ev.target);
    if (editId) {
      const p = party(editId);
      Object.assign(p, { name: f.name, city: f.city, phone: f.phone, creditDays: Number(f.creditDays || 0), active: !!f.active });
      save(); PS.nav('#/parties');
    } else {
      const p = { id: nextSeq('party'), uid: uid(), code: 'P' + String(nextSeq('partyCode')).padStart(4, '0'), name: f.name, city: f.city, phone: f.phone, creditDays: Number(f.creditDays || 0), active: true };
      db().parties.push(p); save();
      byId('msg').innerHTML = '<div class="alert alert-ok">Added ' + esc(p.name) + ' (' + esc(p.code) + '). Now record their bills in the Ledger.</div>';
      ev.target.reset();
    }
    render();
    return false;
  },
};

/* ============================================================
   LEDGER — the entry screen. Built for speed:
   party stays selected after save, cursor returns to Amount.
   ============================================================ */
const Ledger = {
  view(partyId) {
    PS.ledgerParty = partyId || 0;
    const parties = db().parties.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
    if (parties.length === 0) return pageHead('LGR', 'Ledger / Entry') + '<div class="alert alert-error">Add a party first (Parties → Add a party).</div>';
    const sel = parties.map((p) => '<option value="' + p.id + '"' + (p.id === partyId ? ' selected' : '') + '>' + esc(p.code + ' — ' + p.name) + '</option>').join('');
    const editing = PS._editEntry ? db().entries.find((x) => x.id === PS._editEntry) : null;
    const form =
      '<form class="card no-print entry-card" onsubmit="return Ledger.save(event)"><div class="card-body">' +
      '<h2 class="sub-h" style="margin-top:0">' + (editing ? 'Edit entry #' + editing.id : 'Quick entry') + '</h2>' +
      '<div class="entry-row">' +
      '<div class="field grow"><label>Party</label><select name="partyId" id="entParty" onchange="PS.nav(\'#/ledger/\'+this.value)">' + sel + '</select></div>' +
      '<div class="field"><label>Type</label><div class="seg"><label><input type="radio" name="type" value="bill"' + (!editing || editing.type === 'bill' ? ' checked' : '') + '> Bill</label><label><input type="radio" name="type" value="payment"' + (editing && editing.type === 'payment' ? ' checked' : '') + '> Payment</label></div></div>' +
      '<div class="field"><label>Date</label><input type="date" name="date" value="' + (editing ? editing.date : todayISO()) + '"></div>' +
      '<div class="field"><label>Amount ₹ *</label><input class="mono right" id="entAmount" name="amount" type="number" min="0.01" step="0.01" required value="' + (editing ? editing.amount : '') + '"></div>' +
      '<div class="field grow"><label>Bill no / ref (optional)</label><input class="mono" name="ref" value="' + esc(editing ? editing.ref || '' : '') + '" placeholder="INV-101 / UTR…"></div>' +
      '<div class="field"><label>&nbsp;</label><button class="btn btn-primary">' + (editing ? 'Update' : 'Save (Enter)') + '</button></div>' +
      (editing ? '<div class="field"><label>&nbsp;</label><button type="button" class="btn btn-ghost" onclick="PS._editEntry=null;render()">Cancel</button></div>' : '') +
      '</div></div></form>';

    if (!partyId) {
      window.__afterRender = () => { const s = byId('entParty'); if (s && s.value) PS.nav('#/ledger/' + s.value); };
      return pageHead('LGR', 'Ledger / Entry') + '<div id="msg"></div>' + form + '<div class="empty">Select a party to see their ledger.</div>';
    }
    const p = party(partyId);
    const st = fifoState(partyId);
    const bal = partyBalance(partyId);
    // ledger rows: bills (Dr) and payments (Cr) with running balance
    const es = db().entries.filter((e) => e.partyId === partyId).slice().sort(byDateId);
    let run = 0;
    const rows = es.map((e) => {
      run += e.type === 'bill' ? e.amount : -e.amount;
      return '<tr><td class="mono">' + fmtDate(e.date) + '</td><td>' + (e.type === 'bill' ? '<span class="badge badge-amber">BILL</span>' : '<span class="badge badge-green">PAYMENT</span>') + '</td><td class="mono">' + esc(e.ref || '—') + '</td>' +
        '<td class="right mono">' + (e.type === 'bill' ? fmt(e.amount) : '—') + '</td><td class="right mono">' + (e.type === 'payment' ? fmt(e.amount) : '—') + '</td>' +
        '<td class="right mono"><strong>' + (run >= 0 ? fmt(run) : fmt(-run) + ' Adv') + '</strong></td>' +
        '<td class="no-print"><button class="btn btn-ghost btn-sm" onclick="Ledger.edit(' + e.id + ')">Edit</button> <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Ledger.del(' + e.id + ')">✕</button></td></tr>';
    }).join('');
    // FIFO status of this party's bills
    const billRows = st.bills.map((b) => this.billRow(b, false)).join('');
    PS._csv = { name: 'ps-ar-ledger-' + p.code, headers: ['Date', 'Type', 'Ref', 'Bill', 'Payment'], rows: es.map((e) => [fmtDate(e.date), e.type, e.ref || '', e.type === 'bill' ? e.amount : '', e.type === 'payment' ? e.amount : '']) };
    window.__afterRender = () => { const a = byId('entAmount'); if (a) a.focus(); };
    return pageHead('LGR', 'Ledger — ' + p.name, exportButtons()) + '<div id="msg"></div>' + form +
      '<div class="meta-row"><span>Balance <strong class="mono">' + (bal >= 0 ? fmt(bal) : fmt(-bal) + ' advance') + '</strong></span>' +
      '<span>Credit days <strong class="mono">' + creditDaysFor(p) + '</strong></span>' +
      (st.advance > 0.005 ? '<span>Unadjusted payment on account <strong class="mono">' + fmt(st.advance) + '</strong></span>' : '') + '</div>' +
      '<h2 class="sub-h">Bill-wise position (FIFO adjusted)</h2>' +
      '<div class="table-wrap"><table><thead>' + this.billHead() + '</thead><tbody>' + (billRows || '<tr><td colspan="8" class="empty">No bills yet.</td></tr>') + '</tbody></table></div>' +
      '<h2 class="sub-h">All entries</h2>' +
      '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Ref</th><th class="right">Bill (Dr)</th><th class="right">Payment (Cr)</th><th class="right">Balance</th><th class="no-print"></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="empty">No entries — record the first bill above.</td></tr>') + '</tbody></table></div>';
  },
  billHead(withParty) {
    return '<tr>' + (withParty ? '<th>Party</th>' : '') + '<th>Bill date</th><th>Ref</th><th class="right">Amount</th><th class="right">Paid</th><th class="right">Outstanding</th><th>Due date</th><th class="right">Days</th><th>Status</th></tr>';
  },
  billRow(b, withParty) {
    if (b.outstanding <= 0.005 && !withParty) {
      return '<tr class="paid-row">' + '<td class="mono">' + fmtDate(b.date) + '</td><td class="mono">' + esc(b.ref || '—') + '</td><td class="right mono">' + fmt(b.amount) + '</td><td class="right mono">' + fmt(b.paid) + '</td><td class="right mono">—</td><td class="mono">' + fmtDate(b.dueDate) + '</td><td class="right mono">—</td><td><span class="badge badge-green">paid</span></td></tr>';
    }
    const od = b.overdueDays;
    const daysTxt = od > 0 ? '<span class="badge badge-red">' + od + 'd overdue</span>' : od === 0 ? '<span class="badge badge-amber">due today</span>' : '<span class="badge badge-teal">due in ' + (-od) + 'd</span>';
    const status = b.paid > 0.005 ? '<span class="badge badge-blue">part-paid</span>' : '<span class="badge badge-grey">open</span>';
    return '<tr>' + (withParty ? '<td><strong>' + esc(partyName(b.partyId)) + '</strong></td>' : '') +
      '<td class="mono">' + fmtDate(b.date) + '</td><td class="mono">' + esc(b.ref || '—') + '</td><td class="right mono">' + fmt(b.amount) + '</td><td class="right mono">' + (b.paid ? fmt(b.paid) : '—') + '</td><td class="right mono"><strong>' + fmt(b.outstanding) + '</strong></td><td class="mono">' + fmtDate(b.dueDate) + '</td><td class="right">' + daysTxt + '</td><td>' + status + '</td></tr>';
  },
  save(ev) {
    ev.preventDefault();
    const f = readForm(ev.target);
    const amount = Math.round(Number(f.amount) * 100) / 100;
    if (!(amount > 0)) return false;
    if (PS._editEntry) {
      const e = db().entries.find((x) => x.id === PS._editEntry);
      Object.assign(e, { partyId: Number(f.partyId), type: f.type, date: f.date || todayISO(), amount, ref: f.ref || '' });
      PS._editEntry = null;
    } else {
      db().entries.push({ id: nextSeq('entry'), uid: uid(), partyId: Number(f.partyId), type: f.type, date: f.date || todayISO(), amount, ref: f.ref || '' });
    }
    save(); PS.ledgerParty = Number(f.partyId); render();
    byId('msg').innerHTML = '<div class="alert alert-ok">Saved ' + (f.type === 'bill' ? 'bill' : 'payment') + ' of ' + esc(fmt(amount)) + ' for ' + esc(partyName(f.partyId)) + '.</div>';
    return false;
  },
  edit(id) { PS._editEntry = id; render(); },
  del(id) {
    const e = db().entries.find((x) => x.id === id);
    if (!confirm('Delete this ' + e.type + ' of ' + fmt(e.amount) + ' dated ' + fmtDate(e.date) + '?')) return;
    db().entries = db().entries.filter((x) => x.id !== id); save(); render();
  },
};

/* ============================================================
   RECEIVABLES — every open bill with days due / overdue
   ============================================================ */
const Recv = {
  view() {
    window.__afterRender = () => Recv.run();
    const parties = db().parties.slice().sort((a, b) => a.name.localeCompare(b.name));
    return pageHead('RCV', 'Receivables — open bills (FIFO adjusted)', exportButtons()) +
      '<div class="toolbar no-print">' +
      '<select id="rvParty" onchange="Recv.run()"><option value="">All parties</option>' + parties.map((p) => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('') + '</select>' +
      '<select id="rvFilter" onchange="Recv.run()"><option value="">All open bills</option><option value="overdue">Overdue only</option><option value="upcoming">Not yet due</option></select>' +
      '<input type="search" id="rvSearch" placeholder="Search ref, party…" oninput="Recv.run()">' +
      '<div class="spacer"></div><span class="muted mono" id="rvCount"></span></div>' +
      '<div class="table-wrap"><table><thead>' + Ledger.billHead(true) + '</thead><tbody id="rvBody"></tbody><tfoot id="rvFoot"></tfoot></table></div>';
  },
  bills() {
    const all = [];
    db().parties.forEach((p) => fifoState(p.id).bills.forEach((b) => { if (b.outstanding > 0.005) all.push({ ...b, partyId: p.id }); }));
    return all.sort((a, b) => b.overdueDays - a.overdueDays); // most overdue first
  },
  run() {
    const pid = Number(byId('rvParty').value || 0);
    const flt = byId('rvFilter').value;
    const q = (byId('rvSearch').value || '').toLowerCase();
    const rows = this.bills().filter((b) =>
      (!pid || b.partyId === pid) &&
      (flt !== 'overdue' || b.overdueDays > 0) && (flt !== 'upcoming' || b.overdueDays <= 0) &&
      (!q || ((b.ref || '') + ' ' + partyName(b.partyId)).toLowerCase().includes(q)));
    const total = rows.reduce((s, b) => s + b.outstanding, 0);
    byId('rvCount').textContent = rows.length + ' bills · ' + fmt(total);
    byId('rvBody').innerHTML = rows.length === 0 ? '<tr><td colspan="9" class="empty">No open bills for these filters.</td></tr>' : rows.map((b) => Ledger.billRow(b, true)).join('');
    byId('rvFoot').innerHTML = '<tr><td colspan="5" class="right"><strong>Total outstanding</strong></td><td class="right mono"><strong>' + fmt(total) + '</strong></td><td colspan="3"></td></tr>';
    PS._csv = { name: 'ps-ar-receivables', headers: ['Party', 'Bill date', 'Ref', 'Amount', 'Paid', 'Outstanding', 'Due date', 'Days overdue (-ve = due in)'], rows: rows.map((b) => [partyName(b.partyId), fmtDate(b.date), b.ref || '', b.amount, b.paid, b.outstanding, fmtDate(b.dueDate), b.overdueDays]) };
  },
};

/* ============================================================
   AGING — party-wise buckets by bill age
   ============================================================ */
const Aging = {
  view() {
    const totals = [0, 0, 0, 0, 0, 0];
    const rows = db().parties.map((p) => ({ p, b: agingForParty(p.id) }))
      .filter((x) => x.b[5] > 0.005)
      .sort((a, b) => b.b[5] - a.b[5])
      .map((x) => {
        x.b.forEach((v, i) => { totals[i] += v; });
        return '<tr><td><strong>' + esc(x.p.name) + '</strong></td><td>' + esc(x.p.city || '—') + '</td>' +
          x.b.slice(0, 5).map((v) => '<td class="right mono">' + (v > 0.005 ? fmt(v) : '—') + '</td>').join('') +
          '<td class="right mono"><strong>' + fmt(x.b[5]) + '</strong></td>' +
          '<td class="no-print"><a class="btn btn-ghost btn-sm" href="#/ledger/' + x.p.id + '">Ledger</a></td></tr>';
      }).join('');
    PS._csv = {
      name: 'ps-ar-aging',
      headers: ['Party', 'City', '0-30', '31-60', '61-90', '91-180', '180+', 'Total'],
      rows: db().parties.map((p) => ({ p, b: agingForParty(p.id) })).filter((x) => x.b[5] > 0.005).map((x) => [x.p.name, x.p.city || '', ...x.b]),
    };
    return pageHead('AGE', 'Aging Report — party wise (as of ' + fmtDate(todayISO()) + ')', exportButtons()) +
      '<p class="muted" style="margin-top:0">Buckets by days since bill date, on FIFO-adjusted outstanding.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Party</th><th>City</th>' + AGE_BUCKETS.map((b) => '<th class="right">' + b[2] + 'd</th>').join('') + '<th class="right">Total</th><th class="no-print"></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="9" class="empty">Nothing outstanding — all clear.</td></tr>') +
      '</tbody><tfoot><tr><td colspan="2"><strong>Total</strong></td>' + totals.slice(0, 5).map((v) => '<td class="right mono">' + fmt(v) + '</td>').join('') + '<td class="right mono"><strong>' + fmt(totals[5]) + '</strong></td><td></td></tr></tfoot></table></div>';
  },
};

/* ============================================================
   FORECAST — when outstanding money falls due
   ============================================================ */
const Forecast = {
  view() {
    const fc = forecast();
    const max = Math.max(1, ...fc.totals);
    const chart = '<svg viewBox="0 0 560 ' + (FC_BUCKETS.length * 36 + 4) + '" style="width:100%;max-width:600px">' +
      FC_BUCKETS.map((w, i) => {
        const v = fc.totals[i]; const wpx = Math.round((v / max) * 300);
        return '<text x="0" y="' + (i * 36 + 20) + '" font-size="12" fill="#5d6172">' + w.label + '</text>' +
          '<rect x="150" y="' + (i * 36 + 8) + '" width="' + Math.max(wpx, 2) + '" height="17" rx="2" fill="' + (i === 0 ? '#b95e6c' : i <= 2 ? '#bd8a45' : '#7b72d9') + '"></rect>' +
          '<text x="' + (156 + Math.max(wpx, 2)) + '" y="' + (i * 36 + 21) + '" font-size="11.5" font-family="monospace" fill="#34374a">' + fmt(v) + ' · ' + fc.counts[i] + ' parties</text>';
      }).join('') + '</svg>';
    const partyRows = Object.entries(fc.rows).map(([pid, r]) => ({ pid: Number(pid), r, total: r.reduce((s, v) => s + v, 0) }))
      .sort((a, b) => b.total - a.total)
      .map((x) => '<tr><td><strong>' + esc(partyName(x.pid)) + '</strong></td>' + x.r.map((v) => '<td class="right mono">' + (v > 0.005 ? fmt(v) : '—') + '</td>').join('') + '<td class="right mono"><strong>' + fmt(x.total) + '</strong></td></tr>').join('');
    PS._csv = {
      name: 'ps-ar-forecast',
      headers: ['Party', ...FC_BUCKETS.map((w) => w.label), 'Total'],
      rows: Object.entries(fc.rows).map(([pid, r]) => [partyName(pid), ...r, r.reduce((s, v) => s + v, 0)]),
    };
    return pageHead('FCT', 'Collection Forecast (due dates = bill date + credit days)', exportButtons()) +
      '<div class="card" style="margin-bottom:16px"><div class="card-body">' + chart + '</div></div>' +
      '<h2 class="sub-h">Party wise</h2>' +
      '<div class="table-wrap"><table><thead><tr><th>Party</th>' + FC_BUCKETS.map((w) => '<th class="right">' + w.label.replace('Due in ', '').replace('Already ', '') + '</th>').join('') + '<th class="right">Total</th></tr></thead><tbody>' +
      (partyRows || '<tr><td colspan="8" class="empty">Nothing outstanding to forecast.</td></tr>') +
      '</tbody><tfoot><tr><td><strong>Total</strong></td>' + fc.totals.map((v) => '<td class="right mono">' + fmt(v) + '</td>').join('') + '<td class="right mono"><strong>' + fmt(fc.totals.reduce((s, v) => s + v, 0)) + '</strong></td></tr></tfoot></table></div>';
  },
};

/* ============================================================
   OUTSTANDING SUMMARY — party-wise position
   ============================================================ */
const Outstanding = {
  view() {
    const today = todayISO();
    const data = db().parties.map((p) => {
      const st = fifoState(p.id);
      const out = st.bills.reduce((s, b) => s + b.outstanding, 0);
      const overdue = st.bills.reduce((s, b) => s + (b.overdueDays > 0 ? b.outstanding : 0), 0);
      const oldest = st.bills.find((b) => b.outstanding > 0.005);
      const lastPay = db().entries.filter((e) => e.partyId === p.id && e.type === 'payment').sort(byDateId).pop();
      return { p, out, overdue, advance: st.advance, oldestDays: oldest ? oldest.age : 0, lastPay: lastPay ? lastPay.date : null };
    }).filter((x) => x.out > 0.005 || x.advance > 0.005).sort((a, b) => b.out - a.out);
    const totOut = data.reduce((s, x) => s + x.out, 0), totOver = data.reduce((s, x) => s + x.overdue, 0);
    const rows = data.map((x) =>
      '<tr><td class="mono">' + esc(x.p.code) + '</td><td><strong>' + esc(x.p.name) + '</strong>' + (x.advance > 0.005 ? ' <span class="badge badge-teal">adv ' + fmt(x.advance) + '</span>' : '') + '</td><td>' + esc(x.p.city || '—') + '</td>' +
      '<td class="right mono">' + creditDaysFor(x.p) + 'd</td><td class="right mono">' + (x.oldestDays ? x.oldestDays + 'd' : '—') + '</td><td class="mono">' + (x.lastPay ? fmtDate(x.lastPay) : 'never') + '</td>' +
      '<td class="right mono">' + (x.overdue > 0.005 ? '<span style="color:var(--red)">' + fmt(x.overdue) + '</span>' : '—') + '</td>' +
      '<td class="right mono"><strong>' + fmt(x.out) + '</strong></td>' +
      '<td class="no-print"><a class="btn btn-ghost btn-sm" href="#/ledger/' + x.p.id + '">Ledger</a></td></tr>').join('');
    PS._csv = { name: 'ps-ar-outstanding', headers: ['Code', 'Party', 'City', 'Credit days', 'Oldest bill age (d)', 'Last payment', 'Overdue', 'Outstanding'], rows: data.map((x) => [x.p.code, x.p.name, x.p.city || '', creditDaysFor(x.p), x.oldestDays, x.lastPay ? fmtDate(x.lastPay) : '', x.overdue, x.out]) };
    return pageHead('OUT', 'Outstanding Summary (as of ' + fmtDate(today) + ')', exportButtons()) +
      '<div class="meta-row"><span>Total outstanding <strong class="mono">' + fmt(totOut) + '</strong></span><span>Of which overdue <strong class="mono" style="color:var(--red)">' + fmt(totOver) + '</strong></span><span>Parties with balance <strong class="mono">' + data.length + '</strong></span></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Code</th><th>Party</th><th>City</th><th class="right">Credit</th><th class="right">Oldest bill</th><th>Last payment</th><th class="right">Overdue</th><th class="right">Outstanding</th><th class="no-print"></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="9" class="empty">No balances — all settled.</td></tr>') +
      '</tbody><tfoot><tr><td colspan="6" class="right"><strong>Total</strong></td><td class="right mono"><strong>' + fmt(totOver) + '</strong></td><td class="right mono"><strong>' + fmt(totOut) + '</strong></td><td></td></tr></tfoot></table></div>';
  },
};

/* ============================================================
   DASHBOARD
   ============================================================ */
const Dash = {
  view() {
    const fc = forecast();
    const totOut = fc.totals.reduce((s, v) => s + v, 0);
    const overdue = fc.totals[0];
    const monthCollected = db().entries.filter((e) => e.type === 'payment' && e.date >= monthStartISO()).reduce((s, e) => s + e.amount, 0);
    const agingTotals = [0, 0, 0, 0, 0];
    db().parties.forEach((p) => agingForParty(p.id).slice(0, 5).forEach((v, i) => { agingTotals[i] += v; }));
    const openBills = Recv.bills();
    const kpis = [
      ['Total outstanding', fmt(totOut)],
      ['Overdue', fmt(overdue)],
      ['Due in next 7 days', fmt(fc.totals[1])],
      ['Collected this month', fmt(monthCollected)],
      ['Open bills', openBills.length],
      ['Parties with balance', Object.keys(fc.rows).length],
    ].map((k) => '<div class="tile"><div class="kpi mono">' + k[1] + '</div><div class="t-sub">' + k[0] + '</div></div>').join('');
    const maxA = Math.max(1, ...agingTotals);
    const agingChart = '<svg viewBox="0 0 520 ' + (5 * 34 + 4) + '" style="width:100%;max-width:560px">' + AGE_BUCKETS.map((b, i) => {
      const v = agingTotals[i]; const w = Math.round((v / maxA) * 300);
      return '<text x="0" y="' + (i * 34 + 20) + '" font-size="12" fill="#5d6172">' + b[2] + ' days</text>' +
        '<rect x="110" y="' + (i * 34 + 8) + '" width="' + Math.max(w, 2) + '" height="16" rx="2" fill="' + (i >= 3 ? '#b95e6c' : i >= 1 ? '#bd8a45' : '#7b72d9') + '"></rect>' +
        '<text x="' + (116 + Math.max(w, 2)) + '" y="' + (i * 34 + 21) + '" font-size="11.5" font-family="monospace" fill="#34374a">' + fmt(v) + '</text>';
    }).join('') + '</svg>';
    const top = openBills.slice(0, 8).map((b) => Ledger.billRow(b, true)).join('');
    return pageHead('DSH', 'Dashboard — ' + fmtDate(todayISO()),
      '<a class="btn btn-primary no-print" href="#/ledger">Quick entry</a>') +
      '<div class="tile-grid" style="margin-bottom:16px">' + kpis + '</div>' +
      '<div class="two-col"><div><h2 class="sub-h">Aging (total book)</h2><div class="card"><div class="card-body">' + agingChart + '</div></div>' +
      '<h2 class="sub-h">Money falling due</h2><div class="card"><div class="card-body">' +
      FC_BUCKETS.map((w, i) => '<div class="tl-row"><span style="display:inline-block;min-width:150px">' + w.label + '</span> <strong class="mono">' + fmt(fc.totals[i]) + '</strong> <span class="muted">· ' + fc.counts[i] + ' parties</span></div>').join('') +
      '</div></div></div>' +
      '<div><h2 class="sub-h">Most overdue bills</h2><div class="table-wrap"><table><thead>' + Ledger.billHead(true) + '</thead><tbody>' +
      (top || '<tr><td colspan="9" class="empty">No open bills. Add parties, then record bills in the Ledger.</td></tr>') + '</tbody></table></div></div></div>';
  },
};

/* ============================================================
   BACKUP & SETTINGS
   ============================================================ */
const Backup = {
  view() {
    return pageHead('BKP', 'Backup & Settings') + '<div id="msg"></div>' +
      '<form class="card" style="max-width:640px;margin-bottom:14px" onsubmit="return Backup.saveSettings(event)"><div class="card-body"><div class="form-grid">' +
      '<div class="field span2"><label>Business name</label><input name="businessName" value="' + esc(db().settings.businessName) + '"></div>' +
      '<div class="field"><label>Default credit days</label><input class="mono" name="defaultCreditDays" type="number" min="0" value="' + db().settings.defaultCreditDays + '"></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary">Save settings</button></div></div></form>' +
      '<div class="tile-grid">' +
      '<div class="tile"><div class="t-title">Export backup</div><div class="t-sub">All data as a JSON file. Do this regularly — it is your safety net.</div><button class="btn btn-primary" style="margin-top:10px" onclick="Backup.exportBackup()">Download backup</button></div>' +
      '<div class="tile"><div class="t-title">Restore backup</div><div class="t-sub">Replaces ALL current data with the file.</div><input type="file" id="restoreFile" accept=".json" style="margin-top:10px"><button class="btn btn-ghost" style="margin-top:8px" onclick="Backup.importBackup()">Restore</button></div>' +
      '<div class="tile"><div class="t-title">Import entries (merge)</div><div class="t-sub">Adds entries from a mobile quick-entry export or another backup — no duplicates, nothing deleted.</div><input type="file" id="mergeFile" accept=".json" style="margin-top:10px"><button class="btn btn-ghost" style="margin-top:8px" onclick="Backup.mergeImport()">Merge</button></div>' +
      '<div class="tile"><div class="t-title">Mobile quick entry</div><div class="t-sub">Keep <span class="mono">ps-ar-entry.html</span> beside this file (or on your phone) for fast bill/payment capture. Its export merges here.</div><a class="btn btn-ghost" style="margin-top:10px" href="ps-ar-entry.html" target="_blank">Open entry page</a></div>' +
      '<div class="tile"><div class="t-title">Load sample data</div><div class="t-sub">Demo parties and bills to explore with.</div><button class="btn btn-ghost" style="margin-top:10px" onclick="Backup.sample()">Load sample data</button></div>' +
      '<div class="tile"><div class="t-title">Reset everything</div><div class="t-sub">Deletes all data.</div><button class="btn btn-ghost" style="margin-top:10px;color:var(--red)" onclick="Backup.reset()">Reset all data</button></div>' +
      '</div>';
  },
  saveSettings(ev) {
    ev.preventDefault(); const f = readForm(ev.target);
    db().settings.businessName = f.businessName || 'Pradeep Sales';
    db().settings.defaultCreditDays = Number(f.defaultCreditDays || 30);
    save(); byId('msg').innerHTML = '<div class="alert alert-ok">Settings saved.</div>'; render();
    return false;
  },
  exportBackup() { downloadFile('ps-ar-backup-' + todayISO() + '.json', JSON.stringify(db(), null, 1), 'application/json'); },
  importBackup() {
    const f = byId('restoreFile').files[0];
    if (!f) { byId('msg').innerHTML = '<div class="alert alert-error">Choose a backup file first.</div>'; return; }
    if (!confirm('Replace ALL current data with this backup?')) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const obj = JSON.parse(r.result);
        if (obj.app !== 'PS-AR' || !obj.entries) throw new Error('Not a valid PS-AR backup file');
        Store.replace(obj); location.hash = '#/dashboard'; render();
      } catch (e) { byId('msg').innerHTML = '<div class="alert alert-error">Restore failed: ' + esc(e.message) + '</div>'; }
    };
    r.readAsText(f);
  },
  mergeImport() {
    const f = byId('mergeFile').files[0];
    if (!f) { byId('msg').innerHTML = '<div class="alert alert-error">Choose an entries/backup file first.</div>'; return; }
    const r = new FileReader();
    r.onload = () => {
      try {
        const obj = JSON.parse(r.result);
        if (!obj.entries) throw new Error('No entries found in this file');
        const res = mergeData(obj);
        render();
        byId('msg').innerHTML = '<div class="alert alert-ok">Merged: ' + res.addedE + ' entries and ' + res.addedP + ' new parties added; ' + res.skipped + ' duplicates/invalid skipped.</div>';
      } catch (e) { byId('msg').innerHTML = '<div class="alert alert-error">Merge failed: ' + esc(e.message) + '</div>'; }
    };
    r.readAsText(f);
  },
  reset() { if (!confirm('Delete ALL data? Export a backup first if unsure.')) return; Store.replace(seedDb()); location.hash = '#/dashboard'; render(); },
  sample() {
    const d = db();
    if (d.parties.length && !confirm('Add sample data on top of existing data?')) return;
    const P = (name, city, cd) => { const p = { id: nextSeq('party'), code: 'P' + String(nextSeq('partyCode')).padStart(4, '0'), name, city, phone: '', creditDays: cd, active: true }; d.parties.push(p); return p; };
    const E = (p, type, daysAgo, amount, ref) => d.entries.push({ id: nextSeq('entry'), partyId: p.id, type, date: addDays(todayISO(), -daysAgo), amount, ref });
    const a = P('Sharma Auto Parts', 'Prayagraj', 30);
    const b = P('Verma Automobiles', 'Pratapgarh', 21);
    const c = P('KK Auto Sales', 'Varanasi', 45);
    E(a, 'bill', 95, 42000, 'INV-101'); E(a, 'bill', 40, 28500, 'INV-149'); E(a, 'bill', 8, 15200, 'INV-201'); E(a, 'payment', 35, 42000, 'UTR-8811'); E(a, 'payment', 5, 10000, 'CASH');
    E(b, 'bill', 70, 18700, 'INV-118'); E(b, 'bill', 12, 22100, 'INV-190'); E(b, 'payment', 20, 8700, 'CHQ-002211');
    E(c, 'bill', 200, 9800, 'INV-052'); E(c, 'bill', 25, 31400, 'INV-176');
    save(); render();
  },
};

/* ---------------- boot ---------------- */
function boot() {
  Store.load();
  window.PS = PS;
  window.PSAR = {
    getDb: db,
    uidify,
    saveLocal: () => Store.save(),   // remote applies must not re-trigger push
    rerender: render,
    setStatus: (text, live) => {
      window.__psarSyncText = text;
      const el = byId('syncStatus');
      if (el) { el.textContent = text; el.style.color = live ? 'var(--sage)' : 'var(--muted)'; }
    },
  };
  window.Parties = Parties; window.Ledger = Ledger; window.Recv = Recv;
  window.Aging = Aging; window.Forecast = Forecast; window.Outstanding = Outstanding;
  window.Dash = Dash; window.Backup = Backup;
  window.addEventListener('hashchange', render);
  render();
}
if (typeof document !== 'undefined' && document.getElementById) {
  if (document.readyState !== 'loading') boot();
  else document.addEventListener('DOMContentLoaded', boot);
}
