/* ============================================================
   PS-AR cloud sync (Firebase Firestore)
   Bundled by Vite into public/assets/sync.iife.js and loaded as a
   plain <script> after app.js / the entry page script.

   Design:
   - localStorage stays the source the UI reads; Firestore mirrors it.
   - Records are identified by `uid` across devices (local numeric
     ids stay device-local). Entries reference parties by partyUid
     in the cloud and are translated back to local partyId on apply.
   - Pushed-fingerprint map suppresses echo loops: our own writes
     come back via onSnapshot with an identical fingerprint → skipped.
   - A party arriving with the same NAME as an existing local party
     (case-insensitive) is aliased to it instead of duplicated.
   - Deleting an entry locally deletes its cloud doc; remote deletes
     remove it locally. Parties are never deleted (only deactivated).
   - Last write wins on conflicting edits to the same record.
   ============================================================ */
import { initializeApp } from 'firebase/app';
import {
  getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot,
} from 'firebase/firestore';
import { firebaseConfig, workspaceId } from './firebase-config.js';

/* ---------- pure helpers (exported for tests) ---------- */

// Canonical cloud form of a party (no local id).
export function partyRemote(p) {
  return { uid: p.uid, code: p.code || '', name: p.name, city: p.city || '', phone: p.phone || '', creditDays: Number(p.creditDays || 0), active: p.active !== false };
}
// Canonical cloud form of an entry (partyUid instead of local partyId).
export function entryRemote(e, partyUidById) {
  return { uid: e.uid, partyUid: partyUidById[e.partyId] || null, type: e.type, date: e.date, amount: Number(e.amount), ref: e.ref || '' };
}
export const fp = (r) => JSON.stringify(r, Object.keys(r).sort());
const maxId = (arr) => arr.reduce((m, x) => Math.max(m, x.id || 0), 0);

// Diff local state vs what we've already pushed → what to write/delete.
export function computeDiff(data, pushed) {
  const partyUidById = {};
  data.parties.forEach((p) => { if (p.uid) partyUidById[p.id] = p.uid; });
  const upserts = [];
  const removals = [];
  const seen = { parties: new Set(), entries: new Set() };
  data.parties.forEach((p) => {
    if (!p.uid) return;
    seen.parties.add(p.uid);
    const rec = partyRemote(p);
    if (pushed.parties[p.uid] !== fp(rec)) upserts.push({ kind: 'parties', uid: p.uid, rec });
  });
  data.entries.forEach((e) => {
    if (!e.uid) return;
    seen.entries.add(e.uid);
    const rec = entryRemote(e, partyUidById);
    if (!rec.partyUid) return; // party not yet uid-ed; next pass
    if (pushed.entries[e.uid] !== fp(rec)) upserts.push({ kind: 'entries', uid: e.uid, rec });
  });
  Object.keys(pushed.entries).forEach((u) => { if (!seen.entries.has(u)) removals.push({ kind: 'entries', uid: u }); });
  // parties are never deleted; ignore missing party uids in pushed map
  const settingsRec = { businessName: data.settings.businessName, defaultCreditDays: Number(data.settings.defaultCreditDays || 30) };
  const settingsChanged = pushed.settings !== fp(settingsRec);
  return { upserts, removals, settingsRec, settingsChanged };
}

// Apply remote party docs into local data. Returns true if anything changed.
export function applyRemoteParties(data, docs, pushed, aliases) {
  let changed = false;
  const byUid = {}; const byName = {};
  data.parties.forEach((p) => { if (p.uid) byUid[p.uid] = p; byName[p.name.toLowerCase()] = p; });
  docs.forEach(({ type, uid, rec }) => {
    if (type === 'removed') return; // parties are never deleted
    pushed.parties[uid] = fp({ ...rec, uid });
    const local = byUid[uid];
    if (local) {
      const merged = { ...local, name: rec.name, city: rec.city, phone: rec.phone, creditDays: rec.creditDays, active: rec.active, code: rec.code || local.code };
      if (fp(partyRemote(merged)) !== fp(partyRemote(local))) { Object.assign(local, merged); changed = true; }
      return;
    }
    const twin = byName[(rec.name || '').toLowerCase()];
    if (twin) { aliases[uid] = twin.id; return; } // same name from another device → alias, don't duplicate
    const np = { id: maxId(data.parties) + 1, uid, code: rec.code || '', name: rec.name, city: rec.city || '', phone: rec.phone || '', creditDays: Number(rec.creditDays || 0), active: rec.active !== false };
    data.parties.push(np); byUid[uid] = np; byName[np.name.toLowerCase()] = np; changed = true;
  });
  return changed;
}

// Apply remote entry docs. Entries whose party is unknown are returned as pending.
export function applyRemoteEntries(data, docs, pushed, aliases) {
  let changed = false;
  const pending = [];
  const partyByUid = {};
  data.parties.forEach((p) => { if (p.uid) partyByUid[p.uid] = p.id; });
  const entryByUid = {};
  data.entries.forEach((e) => { if (e.uid) entryByUid[e.uid] = e; });
  docs.forEach(({ type, uid, rec }) => {
    if (type === 'removed') {
      delete pushed.entries[uid];
      if (entryByUid[uid]) { data.entries = data.entries.filter((e) => e.uid !== uid); changed = true; }
      return;
    }
    const localPartyId = partyByUid[rec.partyUid] != null ? partyByUid[rec.partyUid] : aliases[rec.partyUid];
    if (localPartyId == null) { pending.push({ type, uid, rec }); return; }
    pushed.entries[uid] = fp({ ...rec, uid });
    const local = entryByUid[uid];
    const fields = { partyId: localPartyId, type: rec.type, date: rec.date, amount: Math.round(Number(rec.amount) * 100) / 100, ref: rec.ref || '' };
    if (local) {
      const before = fp({ p: local.partyId, t: local.type, d: local.date, a: local.amount, r: local.ref || '' });
      const after = fp({ p: fields.partyId, t: fields.type, d: fields.date, a: fields.amount, r: fields.ref });
      if (before !== after) { Object.assign(local, fields); changed = true; }
    } else {
      const ne = { id: maxId(data.entries) + 1, uid, ...fields };
      data.entries.push(ne); entryByUid[uid] = ne; changed = true;
    }
  });
  return { changed, pending };
}

/* ---------- live wiring ---------- */
function isConfigured() {
  return firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId &&
    !String(firebaseConfig.apiKey).includes('PASTE') && !String(firebaseConfig.projectId).includes('PASTE');
}

export function attachSync(hooks) {
  // hooks: { getDb, saveLocal, rerender, setStatus, uidify }
  if (!isConfigured()) {
    hooks.setStatus('Cloud sync off — local data only', false);
    return { enabled: false };
  }
  let fs;
  try {
    const app = initializeApp(firebaseConfig);
    fs = getFirestore(app);
  } catch (e) {
    hooks.setStatus('Cloud sync failed to start — local only', false);
    console.error('PS-AR sync init failed', e);
    return { enabled: false };
  }
  const pushed = { parties: {}, entries: {}, settings: null };
  const aliases = {};           // remote party uid -> local party id (name twins)
  let pendingEntries = [];
  let pushTimer = null;
  let pushing = false;
  let ready = { parties: false, entries: false };
  hooks.setStatus('Cloud sync — connecting…', false);

  const col = (name) => collection(fs, 'workspaces', workspaceId, name);
  const settingsDoc = () => doc(fs, 'workspaces', workspaceId, 'meta', 'app');

  function afterRemoteApply(changed) {
    if (changed) { hooks.saveLocal(); hooks.rerender(); }
    if (ready.parties && ready.entries) hooks.setStatus('Cloud sync live · ' + workspaceId, true);
  }
  function retryPending() {
    if (!pendingEntries.length) return;
    const docs = pendingEntries; pendingEntries = [];
    const res = applyRemoteEntries(hooks.getDb(), docs, pushed, aliases);
    pendingEntries = res.pending;
    afterRemoteApply(res.changed);
  }

  onSnapshot(col('parties'), (snap) => {
    const docs = snap.docChanges().map((c) => ({ type: c.type, uid: c.doc.id, rec: c.doc.data() }));
    const changed = applyRemoteParties(hooks.getDb(), docs, pushed, aliases);
    ready.parties = true;
    afterRemoteApply(changed);
    retryPending();
    schedulePush(); // push anything local-only up
  }, (err) => { console.error(err); hooks.setStatus('Cloud sync error — retrying…', false); });

  onSnapshot(col('entries'), (snap) => {
    const docs = snap.docChanges().map((c) => ({ type: c.type, uid: c.doc.id, rec: c.doc.data() }));
    const res = applyRemoteEntries(hooks.getDb(), docs, pushed, aliases);
    pendingEntries = pendingEntries.concat(res.pending);
    ready.entries = true;
    afterRemoteApply(res.changed);
    schedulePush();
  }, (err) => { console.error(err); hooks.setStatus('Cloud sync error — retrying…', false); });

  onSnapshot(settingsDoc(), (snap) => {
    if (!snap.exists()) return;
    const rec = snap.data();
    pushed.settings = fp({ businessName: rec.businessName, defaultCreditDays: Number(rec.defaultCreditDays || 30) });
    const s = hooks.getDb().settings;
    if (s.businessName !== rec.businessName || Number(s.defaultCreditDays) !== Number(rec.defaultCreditDays)) {
      s.businessName = rec.businessName; s.defaultCreditDays = Number(rec.defaultCreditDays || 30);
      afterRemoteApply(true);
    }
  }, () => {});

  async function pushNow() {
    if (pushing) { schedulePush(); return; }
    pushing = true;
    try {
      hooks.uidify();
      const diff = computeDiff(hooks.getDb(), pushed);
      for (const u of diff.upserts) {
        await setDoc(doc(fs, 'workspaces', workspaceId, u.kind, u.uid), u.rec);
        pushed[u.kind][u.uid] = fp({ ...u.rec, uid: u.uid });
      }
      for (const r of diff.removals) {
        await deleteDoc(doc(fs, 'workspaces', workspaceId, r.kind, r.uid));
        delete pushed[r.kind][r.uid];
      }
      if (diff.settingsChanged) {
        await setDoc(settingsDoc(), diff.settingsRec);
        pushed.settings = fp(diff.settingsRec);
      }
      if (ready.parties && ready.entries) hooks.setStatus('Cloud sync live · ' + workspaceId, true);
    } catch (e) {
      console.error('PS-AR push failed', e);
      hooks.setStatus('Cloud sync error — will retry', false);
      setTimeout(schedulePush, 5000);
    } finally {
      pushing = false;
    }
  }
  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushNow, 500);
  }

  window.__psarPush = schedulePush;
  return { enabled: true, schedulePush };
}

/* auto-attach in the browser once the page script has exposed hooks */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const tryAttach = () => { if (window.PSAR && !window.__psarAttached) { window.__psarAttached = true; attachSync(window.PSAR); } };
  if (document.readyState !== 'loading') tryAttach();
  else document.addEventListener('DOMContentLoaded', tryAttach);
}
