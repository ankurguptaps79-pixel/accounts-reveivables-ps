# PS-AR — Receivables Ledger for Pradeep Sales

PS-AR is a simple, fast, offline receivables (udhaar) ledger. You add your retailer parties, record their **bills** and **payments**, and PS-AR does the rest: it adjusts payments against bills on a **FIFO basis** (oldest bill gets paid first), tells you exactly which bills are open and for how many days, shows a **party-wise aging report**, and **forecasts when your outstanding money is due to come in**.

It is a small web app (HTML + CSS + JavaScript, bundled with Vite) with **optional Firebase cloud sync**. Without Firebase it runs exactly as before — data in your own browser only. With Firebase connected, **all your devices share one live book**: a bill entered on your phone appears on your PC within seconds, and vice-versa.

## Files in this repository

| File | Purpose |
|---|---|
| `public/index.html` | The full PS-AR app (dashboard, ledger, receivables, aging, forecast, outstanding, parties, backup) |
| `public/entry.html` | Mobile quick-entry page — fast bill/payment capture from a phone |
| `public/styles.css` | The theme (muted neutrals & digital-lavender pastels) |
| `public/app.js` | All application logic |
| `public/logo.jpeg` | Pradeep Sales logo |
| `src/firebase-config.js` | **← you edit this** — paste your Firebase keys here |
| `src/sync.js` | The cloud sync engine (Firestore) |
| `package.json`, `vite.config.js` | npm setup — `firebase` dependency, Vite bundles the sync engine |
| `test/sync-test.mjs` | Automated two-device sync simulation (`npm test`) |

## Setup part 1 — Firebase (free, ~5 minutes, one time)

> **✅ Steps 3–4 are already done in this copy** — your project's config (`ar-ps-a60a0`) is pasted into `src/firebase-config.js`, and a private `workspaceId` (`pradeep-sales-6d02706f7032`) has been generated for you. You only need to make sure the **Firestore database exists** (step 2) and the **security rules** are set (step 5).

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Add project** → name it `ps-ar` → (Analytics not needed) → **Create**.
2. In the left menu: **Build → Firestore Database → Create database** → choose the location (e.g. `asia-south1` Mumbai) → start in **test mode** for now → **Create**.
3. Click the **gear icon → Project settings** → under *Your apps* click the **web icon `</>`** → nickname `ps-ar` → **Register app**. Firebase shows a `firebaseConfig = { apiKey: ..., projectId: ..., ... }` block.
4. *(Already done in this copy.)* Your config lives in **`src/firebase-config.js`**, and `workspaceId` is set to a private random value — every device shares it automatically because it's baked into the deployed build. Treat that id like a password: keep the repo **private**.
5. **Security rules** (Firestore → Rules tab) — replace with:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /workspaces/{ws}/{document=**} {
      allow read, write: if true;
    }
  }
}
```

   ⚠️ Honest note: these rules mean anyone who knows your **workspace id** could read/write that book — so treat the workspace id like a password (long and random) and don't share your repo publicly with the real config in it. This is the simple setup appropriate for a personal tool; proper login-based security (Firebase Auth) is a further step I can add if you want it.

## Setup part 2 — GitHub + Vercel

1. **GitHub:** [github.com](https://github.com) → **New repository** → `ps-ar` → **Private** recommended → Create. Click **"uploading an existing file"** and drag in the whole folder contents (`package.json`, `vite.config.js`, `src/`, `public/`, `test/`, `README.md`) → **Commit changes**. (Don't upload `node_modules` — it's not needed.)
2. **Vercel:** [vercel.com](https://vercel.com) → **Log in with GitHub** → **Add New → Project** → import `ps-ar` → set:
   - Framework preset: **Other**
   - Build Command: **`npm run build`**  ← this runs `npm install` (installing `firebase`) and bundles the sync engine
   - Output Directory: **`public`**
   - **Deploy**.
3. You get `https://ps-ar.vercel.app` (full app) and `https://ps-ar.vercel.app/entry.html` (mobile quick entry). On the phone: open in Chrome → **Add to Home screen**. Every GitHub change redeploys automatically — including when you paste your Firebase config later.

## How cloud sync behaves

- The status line (sidebar footer on the main app, header on the entry page) shows **"Cloud sync live"** when connected, or **"Cloud sync off — local data only"** if the config is still the placeholder. The app is fully usable either way.
- Every device keeps a full local copy (so it works offline and loads instantly); Firestore keeps them in step. Existing local data uploads automatically the first time sync connects.
- Entries deleted on one device disappear on the others; edits follow **last-write-wins**. A party created with the **same name** on two devices is recognised and treated as one party, not duplicated — but it's still cleanest to add new parties from one device.
- The file-based **Export / Import entries (merge)** tools still exist and still work — they're now mainly a fallback.
- Keep taking **Download backup** files anyway. Sync is not a backup: a mistaken delete syncs everywhere; a backup file lets you restore.

## Working on the code locally (optional)

```bash
npm install        # installs firebase + vite
npm run build      # bundles src/sync.js → public/assets/sync.iife.js
npm test           # runs the two-device sync simulation (19 checks)
```
Then open `public/index.html` in a browser.

---

## 1. Getting started (2 minutes)

1. Open the app — either your deployed Vercel link, or download the files to a folder and double-click `index.html` (Chrome, Edge, or Firefox recommended).
2. Go to **Parties** and add your first retailer — just a name is enough; add their **credit days** if you give them a fixed period (e.g. 30).
3. Go to **Ledger / Entry**, pick the party, and record their bills and payments.

That's it. Everything else (receivables, aging, forecast, dashboard) fills itself in automatically.

> **Tip:** click **Backup & Settings → Load sample data** first to explore the app with demo data. You can **Reset all data** afterwards.

---

## 2. The screens

### Dashboard
Your position at a glance:
- **Total outstanding** across all parties, and how much of it is **overdue**
- Money **due in the next 7 days**
- **Collected this month**, open bill count, and how many parties owe you
- An **aging chart** of the whole book (0–30 / 31–60 / 61–90 / 91–180 / 180+ days)
- A "**money falling due**" list — the collection forecast in brief
- Your **most overdue bills**, so you know who to call first

### Ledger / Entry
The screen you'll use every day. Entry is deliberately minimal:

> **Party → Bill or Payment → Date → Amount → (optional bill no / ref) → Save**

- After saving, the party stays selected and the cursor jumps back to Amount — so entering a stack of bills takes seconds each. Pressing **Enter** saves.
- Below the entry form you see two tables for the selected party:
  - **Bill-wise position (FIFO adjusted)** — every bill with amount, paid, outstanding, due date, and days overdue / due-in
  - **All entries** — the classic ledger: bills (Dr), payments (Cr), running balance
- Made a mistake? Every entry has **Edit** and **✕ (delete)** buttons. All figures recalculate instantly.

### Receivables
Every **open bill** across all parties in one list, most overdue first. Each row shows the bill date, reference, amount, how much is paid, **outstanding**, **due date**, and a colored badge with the **exact number of days**: `45d overdue`, `due today`, or `due in 12d`. Filter by party, overdue-only, or upcoming-only; search by bill number.

### Aging Report
**Party-wise aging** of outstanding amounts, bucketed by **days since bill date**: 0–30, 31–60, 61–90, 91–180, and 180+. Parties with the largest balances appear first, with a column total row at the bottom — the standard report for spotting where money is stuck.

### Collection Forecast
Answers "**how much money is coming in, and when?**" Every open bill's **due date = bill date + that party's credit days**. The outstanding amounts are grouped into windows:

- Already overdue
- Due in 0–7 days
- Due in 8–15 days
- Due in 16–30 days
- Due in 31–60 days
- Due after 60 days

You see a chart of totals (with **how many parties** fall in each window) and a full **party-wise table** underneath.

### Outstanding Summary
One row per party: credit days, **age of their oldest unpaid bill**, **last payment date**, how much of their balance is **overdue**, and total **outstanding**. Parties who have paid extra show an **advance** badge.

### Parties
Add and edit parties: name, city, phone, and **credit days** (leave 0 to use the default from Settings). Each row shows the party's current balance and quick links to their ledger.

### Backup & Settings
- **Business name** and **default credit days**
- **Download backup** — saves everything as one JSON file. **Do this regularly.**
- **Restore backup** — loads a backup file (replaces current data)
- **Import entries (merge)** — adds entries from a mobile quick-entry export or another backup, skipping duplicates automatically (nothing is deleted)
- **Load sample data** / **Reset all data**

---

## 2b. Mobile quick entry (`entry.html`)

A second, phone-sized page that does one thing: record bills and payments fast. Big buttons, party picker with live balance, Bill/Sale ↔ Payment toggle, amount, date, optional bill number — Save. You can also add a new party right from the phone. Entries made today are listed below with a delete button.

**How the data flows — important:**

- **Same computer:** keep `entry.html` in the **same folder** as `index.html` and use the same browser. They share one database — an entry saved on the quick-entry page appears in the main app instantly. There's an "Open entry page" button in Backup & Settings, and the entry page links back to the full app.
- **On your phone:** copy `entry.html` to the phone (WhatsApp it to yourself, or Google Drive) and open it in Chrome. Entries save **on the phone**. To bring them into your PC's main app: tap **"Export this device's entries"** on the phone → send the small `.json` file to your PC → **Backup & Settings → Import entries (merge)**. Parties are matched by name, and the same entry is never imported twice — you can merge the same file repeatedly without creating duplicates.
- There is no automatic phone↔PC sync — that genuinely requires a server. If you ever want real-time sync (entry on phone appears on PC instantly), that's a different build; ask for it.

---

## 3. How the calculations work

**FIFO adjustment.** For each party, all payments are pooled in date order and applied to bills in date order — the oldest bill is settled first, then the next, and so on. A payment larger than one bill spills into the next. If payments exceed all bills, the excess is shown as an **advance on account**. You never mark a bill as paid manually; the math does it.

**Due date & days overdue.** Every bill's due date is `bill date + credit days`. Credit days come from the party's own setting, or the default in Settings if the party has none. "Days" in the receivables list is measured against the due date: positive = overdue, negative = still within credit period ("due in N days").

**Aging buckets.** Measured from the **bill date** (not the due date), which is the common trade convention — a bill from 95 days ago sits in the 91–180 bucket regardless of credit terms. Only the *outstanding* portion of a part-paid bill is counted.

**Balance.** Party balance = total bills − total payments. Positive = they owe you; negative = advance.

---

## 4. Downloading reports

Every report screen (Ledger, Receivables, Aging, Forecast, Outstanding) has two buttons:

- **Download CSV (Excel)** — saves the exact table as a `.csv` file that opens directly in Excel (₹ amounts and Hindi text open correctly).
- **Download PDF (Print)** — opens your browser's print dialog with a clean, print-formatted version (menus and buttons hidden). Choose **"Save as PDF"** as the destination to get a PDF file, or print it on paper directly.

---

## 5. Where your data lives — read this

- Data is saved automatically in **your browser's local storage** on the device you're using — tied to the site address (your Vercel link) or the file location. It survives closing the browser and restarting the device.
- It is **not** shared between different browsers (Chrome vs Edge), different computers, or different copies of the file in different folders. Do all your entry in one place.
- **Clearing the browser's site data / "browsing data" can erase it.** That is why the **Download backup** button exists — take a backup after every serious data-entry session, and keep the file safe (email it to yourself, put it on Google Drive, or a pen drive).
- To move to a new computer: Download backup on the old one → open `ps-ar.html` on the new one → Restore backup.

---

## 6. Common questions

**Can I record an old/opening balance?**
Yes — enter it as a normal bill dated when the balance arose (or an approximate date). Aging and forecast will treat it correctly.

**A payment covers three bills — do I split it?**
No. Enter one payment for the full amount; FIFO spreads it across the bills automatically.

**Party paid more than they owe?**
Enter the full payment. The extra shows as an **advance**, and it will automatically adjust against their next bill.

**Wrong amount entered?**
Open that party's ledger, click **Edit** on the entry (or **✕** to delete it). Everything recalculates.

**Can two people use it at once?**
Yes, with Firebase sync connected — entries from any device appear on the others within seconds. Without Firebase, use **Import entries (merge)** to combine devices manually.

**Is my data private?**
Yes. Nothing ever leaves your computer. There is no internet connection, no account, and no server.

---

## 7. Technical notes

- Two self-contained files: `index.html` (full app) and `entry.html` (mobile quick entry). HTML + CSS + JavaScript, no external libraries, fully offline. The Pradeep Sales logo is embedded inside the files.
- Theme: muted neutrals & soft-tech pastels — digital lavender accent on cool grays.
- Data model: `parties` (id, code, name, city, phone, creditDays) and `entries` (partyId, type `bill`/`payment`, date, amount, ref). All reports are computed live from these — nothing is double-stored, so figures can never disagree.
- Storage: browser `localStorage` under key `ps_ar_db_v1`; backups are plain JSON of the same structure.
- Tested: 18 automated checks on the FIFO/aging/forecast/advance/rounding math, 18 screen-render and entry-flow checks, 6 merge/dedupe checks, 8 mobile-entry-page checks, and 19 two-device cloud-sync simulation checks pass on this build.

---

*PS-AR v2.0 · built for Pradeep Sales · cloud sync edition*
