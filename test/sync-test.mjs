// Simulates two devices syncing through a fake Firestore (plain object).
import { computeDiff, applyRemoteParties, applyRemoteEntries, fp, partyRemote, entryRemote } from '../src/sync.js';

let fails = 0;
const A = (c, m) => { if (!c) { fails++; console.error('FAIL: ' + m); } else console.log('ok  : ' + m); };

const mkDb = () => ({ settings: { businessName: 'Pradeep Sales', defaultCreditDays: 30 }, parties: [], entries: [] });
const mkPushed = () => ({ parties: {}, entries: {}, settings: null });

// --- Device A: a party and two entries ---
const A_db = mkDb();
A_db.parties.push({ id: 1, uid: 'pu-sharma', code: 'P0001', name: 'Sharma Auto Parts', city: 'Prayagraj', phone: '', creditDays: 30, active: true });
A_db.entries.push({ id: 1, uid: 'eu-1', partyId: 1, type: 'bill', date: '2026-06-01', amount: 5000, ref: 'INV-1' });
A_db.entries.push({ id: 2, uid: 'eu-2', partyId: 1, type: 'payment', date: '2026-06-20', amount: 2000, ref: 'UPI' });
const A_pushed = mkPushed();

const cloud = { parties: {}, entries: {} }; // fake Firestore
function pushTo(cloudStore, diff, pushed) {
  diff.upserts.forEach((u) => { cloudStore[u.kind][u.uid] = u.rec; pushed[u.kind][u.uid] = fp({ ...u.rec, uid: u.uid }); });
  diff.removals.forEach((r) => { delete cloudStore[r.kind][r.uid]; delete pushed[r.kind][r.uid]; });
  if (diff.settingsChanged) pushed.settings = fp(diff.settingsRec);
}
const asDocs = (store, kind, type = 'added') => Object.entries(store[kind]).map(([uidKey, rec]) => ({ type, uid: uidKey, rec }));

let diff = computeDiff(A_db, A_pushed);
A(diff.upserts.length === 3, 'device A first push uploads 1 party + 2 entries');
A(diff.upserts.find((u) => u.kind === 'entries').rec.partyUid === 'pu-sharma', 'entries uploaded with partyUid, not local id');
pushTo(cloud, diff, A_pushed);
diff = computeDiff(A_db, A_pushed);
A(diff.upserts.length === 0 && diff.removals.length === 0, 'nothing re-pushed when unchanged (echo suppression)');

// --- Device B: fresh phone, has its own local id numbering ---
const B_db = mkDb();
B_db.parties.push({ id: 1, uid: 'pu-verma', code: 'P0001', name: 'Verma Automobiles', city: 'Pratapgarh', phone: '', creditDays: 21, active: true });
const B_pushed = mkPushed();
const B_alias = {};

// entries can arrive before parties — must go pending, then resolve
let resE = applyRemoteEntries(B_db, asDocs(cloud, 'entries'), B_pushed, B_alias);
A(resE.pending.length === 2 && resE.changed === false, 'entries for unknown party held as pending');
applyRemoteParties(B_db, asDocs(cloud, 'parties'), B_pushed, B_alias);
const sharmaOnB = B_db.parties.find((p) => p.uid === 'pu-sharma');
A(!!sharmaOnB && sharmaOnB.id === 2, 'remote party gets a fresh non-colliding local id on device B');
resE = applyRemoteEntries(B_db, resE.pending, B_pushed, B_alias);
A(resE.pending.length === 0 && resE.changed === true, 'pending entries resolve once the party arrives');
const billOnB = B_db.entries.find((e) => e.uid === 'eu-1');
A(billOnB.partyId === sharmaOnB.id, 'partyUid translated to device B local id');

// B pushes its own party; A receives it
diff = computeDiff(B_db, B_pushed);
A(diff.upserts.length === 1 && diff.upserts[0].uid === 'pu-verma', 'device B pushes only its own new party (received docs not echoed)');
pushTo(cloud, diff, B_pushed);
const A_alias = {};
applyRemoteParties(A_db, [{ type: 'added', uid: 'pu-verma', rec: cloud.parties['pu-verma'] }], A_pushed, A_alias);
A(A_db.parties.some((p) => p.uid === 'pu-verma'), 'device A receives device B party');

// --- name-twin dedupe: B independently created "Sharma Auto Parts" ---
const C_db = mkDb();
C_db.parties.push({ id: 1, uid: 'pu-localsharma', code: 'P0001', name: 'sharma auto parts', city: '', phone: '', creditDays: 0, active: true });
const C_pushed = mkPushed(); const C_alias = {};
applyRemoteParties(C_db, asDocs(cloud, 'parties'), C_pushed, C_alias);
A(C_db.parties.filter((p) => p.name.toLowerCase() === 'sharma auto parts').length === 1, 'same-name party from cloud aliased, not duplicated');
A(C_alias['pu-sharma'] === 1, 'alias maps remote uid to local twin');
const resC = applyRemoteEntries(C_db, asDocs(cloud, 'entries'), C_pushed, C_alias);
A(resC.changed && C_db.entries.every((e) => e.partyId === 1), 'entries of aliased party land on the local twin');

// --- edit propagates as modified ---
A_db.entries.find((e) => e.uid === 'eu-2').amount = 2500;
diff = computeDiff(A_db, A_pushed);
A(diff.upserts.length === 1 && diff.upserts[0].uid === 'eu-2', 'edited entry detected as the only change');
pushTo(cloud, diff, A_pushed);
const resMod = applyRemoteEntries(B_db, [{ type: 'modified', uid: 'eu-2', rec: cloud.entries['eu-2'] }], B_pushed, B_alias);
A(resMod.changed && B_db.entries.find((e) => e.uid === 'eu-2').amount === 2500, 'modification applies on the other device');

// --- delete propagates both directions ---
A_db.entries = A_db.entries.filter((e) => e.uid !== 'eu-1');
diff = computeDiff(A_db, A_pushed);
A(diff.removals.length === 1 && diff.removals[0].uid === 'eu-1', 'local delete becomes a cloud removal');
pushTo(cloud, diff, A_pushed);
const resDel = applyRemoteEntries(B_db, [{ type: 'removed', uid: 'eu-1', rec: {} }], B_pushed, B_alias);
A(resDel.changed && !B_db.entries.some((e) => e.uid === 'eu-1'), 'remote removal deletes locally');

// --- settings: already pushed in device A's first push; an edit re-pushes ---
A(computeDiff(A_db, A_pushed).settingsChanged === false, 'settings not re-pushed when unchanged');
A_db.settings.businessName = 'Pradeep Sales Group';
diff = computeDiff(A_db, A_pushed);
A(diff.settingsChanged === true && diff.settingsRec.businessName === 'Pradeep Sales Group', 'settings edit detected and pushed');
pushTo(cloud, diff, A_pushed);
A(computeDiff(A_db, A_pushed).settingsChanged === false, 'settings quiet again after push');

console.log(fails ? 'SYNC TESTS FAILED' : 'sync tests complete — all passing');
process.exitCode = fails ? 1 : 0;
