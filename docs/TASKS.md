# LedgerKey — Tasks to v1.0

> Every task needed to ship v1.0 (public launch), grouped by release from PLAN.md.
> IDs are stable so they can be copied into an issue tracker. `→` marks a dependency.
> Size: **S** ≤ 2 days · **M** 3–5 days · **L** 1–2 weeks · **XL** > 2 weeks (split before starting).

## Status — 6 Dec 2026 (build v1.0.1)

Builds: `LedgerKey-0.4.0` … `0.8.0` portable exes and now `LedgerKey-1.0.0-portable.exe` (v0.9 TDS/TCS, banking, sharing, POS, dashboard, SmartFind; v1.0 hardening and experience). The engine and interface are written in JavaScript on Electron rather than the planned Rust + Tauri + React stack; the LAN server is a Node module that runs the same engine.

| | Tasks |
| --- | --- |
| Done | 141 |
| Partly done | 65 |
| Not started | 50 |
| Total | 256 |

**v0.9 adds:** TDS/TCS under the Income-tax Act 1961 and 2025 (natures, thresholds, Alt+T autofill, challans, payable and interest, quarterly statement CSV); banking (CSV/MT940 statement import, auto-match BRS, instruments with Alt+B, cheque register and printing, PDC, deposit slip, payment advice, bulk NEFT/RTGS file, UPI QR); e-mail (SMTP) and WhatsApp sharing, payment reminders, invoice template settings, POS with thermal receipts, dashboard, SmartFind (Alt+F).

**v1.0 adds:** performance pass (1 lakh vouchers well inside targets), crash-safe saving with recovery, Tally migration check (Trial Balance and Stock Summary side by side), eight regional display languages (main screens), dark mode and high contrast, rebindable keymap and cheat sheet, per-screen help, report line selection and filter, update check, opt-in error log, shortcut coverage report.

**Checks run for 1.0.1 (full test pass):** 137 engine and server unit tests (new: exhaustive core, inventory and cross-module suites, and a whole business year entered by two users on a server and compared byte for byte), 514 keyboard-only UI checks in Chrome (11 suites, new: every untested shortcut), a crawl of every screen, menu item and voucher type with drill-down in English, dark mode, Hindi and Gujarati (1,414 checks), 35 checks on the real Electron app, performance at 1 lakh vouchers, shortcut coverage 98.1%.

**Fixed in 1.0.1:** server mode saved only the first change of an unencrypted company; Ctrl+C/V/X/Z blocked in text fields; sales returns valued at the selling price; physical stock difference in Stock Item Vouchers taken against all godowns; bank statement lines left matched to deleted/cancelled/altered vouchers; Ctrl+Enter in voucher lists needed the full name; unit decimals unchecked on alter; stock category cycles; blank voucher-type name; no GSTR-3B warning for composition dealers. Added Ctrl+Alt+I, Shift+Enter (T-408) and Alt+4/Ctrl+4.

**Not done (business and external):** GSP partner (T-801) and pilots (T-890, T-990), Gate 2 (T-790–T-792), 50-company migration test (T-1011), security review (T-1005), licensing (T-1033), website (T-1034), support (T-1035), code signing (T-1030), legal sign-off (T-1092). Product gaps: payroll, bill-wise details, cost centres, multi-currency, job work, Alt+4/Ctrl+4, Ctrl+B, Alt+N, Shift+Enter.

## 0. Project setup (Month 1, week 1–2)

### 0.1 Repository and tooling
- [x] **T-001** Create monorepo: `apps/desktop`, `apps/web` (stub), `crates/core`, `crates/server`, `packages/ui`, `packages/keymap`, `rules/` — S — single-package layout: `main.js`, `preload.js`, `renderer/`, `test/`, `build/`
- [ ] **T-002** Rust toolchain, `cargo fmt`, `clippy` (deny warnings) — S
- [ ] **T-003** TypeScript, React, Vite, ESLint, Prettier, strict TS config — S
- [ ] **T-004** Tauri shell for Windows, macOS, Linux; dev build runs on all three — M — **partial:** Electron shell used instead of Tauri; runs on Windows/Linux, macOS build not made
- [ ] **T-005** CI: build, lint, unit tests on all three OSes for every PR — M
- [x] **T-006** End-to-end test harness that drives the app by keystrokes only (Playwright + Tauri driver) — M — Playwright drives Chrome and Electron by keystrokes only (`test/e2e.mjs`, `test/e2e-extra.mjs`, `test/electron-smoke.mjs`)
- [ ] **T-007** Test-data generator: companies with 1k / 1 lakh / 10 lakh vouchers — M — **partial:** 1 lakh-voucher benchmark generator only
- [ ] **T-008** Benchmark job in CI (voucher save, report open) with regression alerts — M
- [ ] **T-009** Release pipeline: signed installers, version stamping, changelog — M → T-004 — **partial:** unsigned Windows portable exe with icon and version info; no installer, no signing, no changelog

### 0.2 Product and design foundations
- [ ] **T-010** Write keystroke-parity scripts for top 30 Tally flows (screen-by-screen key sequences) — L
- [ ] **T-011** Recruit 10 experienced Tally users for alpha and parity tests — M
- [ ] **T-012** Collect 20+ real (anonymised) Tally company exports for migration tests — M
- [ ] **T-013** Design system: palette (own, not Tally's), type scale, tabular figures, field/selection highlight, error colours, dark mode tokens — M — **partial:** CSS tokens for colours, highlight and type; no dark mode
- [ ] **T-014** Brand: product name, logo, icons (no Tally marks) — M — **partial:** placeholder name and icon; no logo or trademark search
- [ ] **T-015** Legal kick-off: trademark search for product name, parity review scope — S

---

## v0.1 — Shell and company (Months 1–2)

### Core engine
- [x] **T-101** `Money` type in integer paise with checked arithmetic and rounding rules — M
- [ ] **T-102** `Quantity` fixed-point type with unit-aware decimals — S
- [x] **T-103** Date and financial-year utilities (Indian FY, books-beginning date, period math) — S
- [ ] **T-104** Company file format: SQLite (WAL), schema versioning, migration runner — L — **partial:** JSON company file with atomic writes and a format version; no SQLite, no migration runner
- [ ] **T-105** Append-only change log table (used later by Edit Log, sync, backup) — M → T-104 — **partial:** edit log stored in the company file, not an append-only table
- [x] **T-106** Company CRUD API: create, alter, load, shut, delete — M → T-104 — create, alter, select, shut, delete
- [x] **T-107** Company Features store (F11 switches) with dependency rules — M
- [x] **T-108** Multi-company session: several companies loaded, one active — M
- [x] **T-109** Core ↔ UI bridge (Tauri commands, typed bindings generated from Rust) — M — Electron preload bridge instead of Tauri commands

### Keymap engine
- [x] **T-110** Key event capture normalised across OSes (Ctrl/Alt/Cmd mapping on macOS) — M — Cmd maps to Ctrl on macOS
- [x] **T-111** Scope resolution: global → screen → field, with precedence tests — M — overlay → screen → right-bar → global
- [x] **T-112** Hidden keys (work without visible buttons) — S
- [ ] **T-113** Default keymap file locked to TallyPrime parity, one test per binding — M — **partial:** default keymap matches TallyPrime for implemented screens; `test/e2e-shortcuts.mjs` and the other e2e suites press 106 of the 108 published keys (98.1%); Ctrl+B and Alt+N wait for T-404/T-406
- [x] **T-114** Mnemonic-letter highlighting and letter-press activation in menus — S
- [x] **T-115** Ctrl+/ shortcut cheat-sheet overlay generated from keymap — S — Ctrl+/ and F1 > Keyboard Shortcuts

### UI frame
- [x] **T-120** App frame layout: title bar, top menu, breadcrumb, work area, right button bar, bottom bar — L
- [x] **T-121** Top menu drop-downs (Alt+letter) — M
- [x] **T-122** Right button bar driven by current screen's key registry; greyed but visible when unavailable — M
- [x] **T-123** Bottom bar component — S
- [x] **T-124** Calculator panel (Ctrl+N) with expression parser and history — M
- [x] **T-125** Form engine: field types (text, number, amount, date, Yes/No, list), Enter-advance, Esc-back, "Accept?" Y/N, Ctrl+A — L
- [x] **T-126** List-and-type selection panel (filter as you type, Enter picks) — M
- [x] **T-127** Screen stack navigation with discard-changes prompt — M
- [x] **T-128** Date entry parser (Tally-style short forms: `1-4`, `1/4/26`, `1`) — S

### Screens
- [x] **T-130** Startup: company list, recent companies, data-path browse — M
- [x] **T-131** Gateway screen: company info pane + Gateway menu — M
- [x] **T-132** Company create/alter form (all PRD fields) — M → T-106
- [x] **T-133** Company menu (Alt+K): create, alter, select, shut — S
- [x] **T-134** F3 switch company; Alt+F3 open another company — S
- [x] **T-135** F2 change date; Alt+F2 change period — S
- [x] **T-136** F11 Company Features screen (accounting switches) with "Show more" — M → T-107
- [x] **T-137** F12 Configure framework (per-screen settings persisted per user) — M — used by Group Summary and Ledger Vouchers

### Exit
- [x] **T-190** E2E test: create company, set features, quit, reopen — keyboard only — S
- [ ] **T-191** Measure keystroke-to-paint latency < 16 ms — S — **partial:** not measured with instrumentation
- [x] **T-192** Tag v0.1 — S — v0.4.0 preview

---

## v0.2 — Accounting masters (Months 2–3)

### Core engine
- [x] **T-201** Group model with nature, behaviours, hierarchy; seed 28 predefined groups — M
- [ ] **T-202** Ledger model with all fields; seed Cash and Profit & Loss A/c — L — **partial:** name, alias, group, mailing, bank, PAN, GSTIN, opening balance; no interest, credit period or cost-centre flags
- [ ] **T-203** Opening balances incl. bill-wise breakup; opening Trial Balance difference shown — M — **partial:** no bill-wise breakup
- [ ] **T-204** Voucher type model: base types seeded, custom types, numbering methods, prefix/suffix, restart, prevent duplicates — L — **partial:** all 8 base types and custom types; automatic numbering only
- [ ] **T-205** Currency master and dated exchange rates — M
- [ ] **T-206** Cost categories and cost centres — M
- [ ] **T-207** Budgets and scenarios — M
- [x] **T-208** Alias index and unique-name rules across masters — S
- [x] **T-209** Delete-when-unused check for every master — S

### UI
- [x] **T-210** Generic master screen template (create / alter / display) — M
- [x] **T-211** Group form — S → T-210
- [x] **T-212** Ledger form with conditional sections (bank, GST, TDS placeholders) — M → T-210
- [ ] **T-213** Voucher type form — M → T-210 — **partial:** numbering method fixed to Automatic
- [ ] **T-214** Currency, cost category, cost centre, budget, scenario forms — M → T-210
- [ ] **T-215** Multi-create / multi-alter grid for every master — L
- [x] **T-216** Chart of Accounts tree with counts; Ctrl+G to switch master type — M
- [x] **T-217** Gateway > Create / Alter menus — S
- [x] **T-218** Alt+C create-on-the-fly from any master field; Ctrl+Enter alter from field — M
- [x] **T-219** Ctrl+I "more details" pattern — S — Ctrl+I lists the screen's extra details

### Go To
- [x] **T-220** Screen registry (every report, master, voucher screen with keywords) — M
- [x] **T-221** Alt+G Go To palette with recent items first; Ctrl+G Switch To — M → T-220 — recent items first

### Exit
- [ ] **T-290** CA recreates a real client chart of accounts with opening balances; TB tallies — S
- [x] **T-291** Tag v0.2 — S

---

## v0.3 — Accounting vouchers (Months 3–4)

### Core engine
- [x] **T-301** Voucher model: header, ledger lines, Dr/Cr, narration, state (regular, optional, post-dated, cancelled, deleted) — L
- [x] **T-302** Posting engine: balanced-entry validation, balance updates, transaction log — L → T-301
- [ ] **T-303** Live balance queries (ledger, party, cash/bank) under 5 ms — M — **partial:** about 10 ms at 1 lakh vouchers
- [ ] **T-304** Gap-free numbering per series incl. multi-user auto; cancelled keeps number — M — **partial:** automatic gap-free numbering by date; no multi-user mode
- [ ] **T-305** Bill-wise allocation: New Ref, Agst Ref, Advance, On Account; due dates — L
- [ ] **T-306** Cost-centre allocation — M
- [ ] **T-307** Bank allocation (transaction type, instrument no./date, favouring) — M
- [ ] **T-308** Multi-currency vouchers and forex gain/loss on settlement — L
- [ ] **T-309** Reversing journal and memorandum behaviour (excluded from books) — S
- [ ] **T-310** Warning rules: negative cash, credit limit/days, duplicate reference, back-dated — M — **partial:** negative cash warning only
- [x] **T-311** Narration recall (same party / same voucher type) — S

### UI
- [x] **T-320** Voucher screen layout: header, party with live balance, body, narration, totals — L
- [x] **T-321** Accounting Invoice mode — M — single-entry mode
- [x] **T-322** As Voucher mode (single and double entry) — M
- [x] **T-323** Ctrl+H mode switcher — S
- [ ] **T-324** Sub-form host (opens in place, closes on last-field Enter) — M
- [ ] **T-325** Bill-wise, cost-centre, bank allocation sub-forms — L → T-324
- [ ] **T-326** Party details sub-form — S → T-324
- [x] **T-327** F4–F9, Alt+F5, Alt+F6, F10 voucher openers — S
- [x] **T-328** Ctrl+T, Ctrl+L, Alt+D, Alt+X, Ctrl+D — S — Ctrl+T marks post-dated
- [x] **T-329** Alt+2 duplicate, Alt+I insert, Alt+A add; PgUp/PgDn previous/next voucher — M
- [x] **T-330** Alt+C calculator from amount field; Ctrl+C/V, Ctrl+Alt+C/V field copy-paste — S
- [x] **T-331** Warning prompts non-blocking, per voucher type config — S

### Exit
- [x] **T-390** Benchmark: voucher save p95 < 100 ms at 1 lakh vouchers — S — 13.9 ms at 1 lakh vouchers
- [ ] **T-391** 3 Tally users enter 50 mixed vouchers by parity script — S
- [x] **T-392** Tag v0.3 — S

---

## v0.4 — Accounting reports (Months 4–5) · Gate 1

### Report engine
- [x] **T-401** Report query layer over posted vouchers (period, grouping, running balance) — XL → split: T-401a ledger/group balances, T-401b period aggregation, T-401c running balances — engine written in JavaScript
- [ ] **T-402** Streaming rows: first screen < 300 ms, rest progressive — M
- [x] **T-403** Report framework: definition, columns, drill-down target per row — L
- [ ] **T-404** Toolkit: detailed/condensed, basis of values, change view, exceptions — L — **partial:** detailed/condensed (Alt+F1), exception reports (Ctrl+J, v1.0), filter (Ctrl+F); basis of values (Ctrl+B) and change view in reports not yet
- [ ] **T-405** Filter by conditions (Ctrl+F) with recalculation (F7) — L — **partial:** Ctrl+F filters report lines by text; no condition builder or F7 recalculation
- [ ] **T-406** Columns: add, alter, delete, auto-repeat (by month/quarter/company/cost centre) — L
- [ ] **T-407** Saved views per user — M
- [x] **T-408** Line hide/unhide, selection, multi-select, invert, expand/collapse — M — Ctrl+R/Ctrl+U/Alt+U hide and unhide; Space, Shift+Space, Shift+Up/Down, Ctrl+Shift+Home/End select; Ctrl+Alt+I inverts; Shift+Enter expands or collapses a line (in the condensed view it opens only that line)
- [ ] **T-409** Breadcrumb drill-down; Esc returns to same line; Ctrl+Enter alter and refresh — M — **partial:** Esc returns to the same line, Ctrl+Enter alters; no breadcrumb trail
- [ ] **T-410** +/- next/previous period or report in sequence — S — **partial:** +/- in Day Book only

### Reports
- [x] **T-420** Day Book — M
- [x] **T-421** Ledger, Cash/Bank Book — M
- [ ] **T-422** Group Summary, Group Vouchers — M — **partial:** Group Summary done; Group Vouchers not yet
- [x] **T-423** Trial Balance — M
- [ ] **T-424** Balance Sheet (horizontal and vertical views) — M — **partial:** horizontal layout only
- [x] **T-425** Profit & Loss A/c — M
- [ ] **T-426** Cash Flow, Funds Flow — M
- [x] **T-427** Ratio Analysis — M
- [x] **T-428** Sales/Purchase/Journal/Note registers — M
- [ ] **T-429** Outstandings (receivables, payables, ledger, group) with ageing — L — **partial:** Receivables/Payables as group summaries; no ageing
- [ ] **T-430** Interest calculations — M
- [ ] **T-431** Cost-centre reports, Statistics — M
- [ ] **T-432** Exception reports (negative ledgers, overdue, optional, post-dated, memorandum, reversing) — M — **partial:** Optional Vouchers and Negative Ledgers
- [x] **T-433** Gateway Reports menu and Display More Reports — S

### Data, import, export
- [ ] **T-440** Export engine: Excel, PDF, CSV for any report or voucher (Ctrl+E, Alt+E) — L — **partial:** CSV (opens in Excel) and PDF; no native .xlsx
- [x] **T-441** Print engine with preview, page setup (Ctrl+P, Alt+P) — L — print preview via the system dialog; PDF via Alt+E
- [x] **T-442** Backup and restore (manual) — M
- [x] **T-443** Repair (Ctrl+Alt+R) and Verify data — M
- [x] **T-444** Tally XML import: masters — L — basic: groups, ledgers, opening balances, voucher types
- [x] **T-445** Tally XML import: accounting vouchers — L → T-444 — basic: ledger entries incl. accounting allocations of item invoices
- [ ] **T-446** Excel import templates with column mapping and error report (Alt+O) — L
- [x] **T-447** Data menu (Alt+Y); build info (Ctrl+Alt+B) — S

### Gate 1
- [ ] **T-490** Run keystroke-parity test with 10 Tally users; log every deviation — M
- [ ] **T-491** Fix parity deviations found in T-490 — L
- [x] **T-492** Benchmark: report first paint p95 < 300 ms at 1 lakh vouchers — S — Balance Sheet 20 ms, Trial Balance 6 ms at 1 lakh vouchers
- [ ] **T-493** Ship v0.4 to alpha channel — S

---

## v0.5 — Inventory (Months 6–7)

### Core engine
- [x] **T-501** Stock group, stock category, stock item models — L
- [x] **T-502** Units: simple and compound, alternate units with conversion — M — simple, compound and alternate units with conversion
- [x] **T-503** Godowns with hierarchy and third-party stock — M — hierarchy and third-party flag
- [x] **T-504** Batches with mfg/expiry dates — M
- [x] **T-505** Costing engine: Average, FIFO, LIFO, standard; market valuation — XL → split per method — Avg. Cost (periodic by financial year), FIFO, LIFO (perpetual), Std. Cost, Last Purchase Cost, At Zero Cost
- [x] **T-506** Price lists by level, quantity slab, date, discount — M
- [x] **T-507** Bill of materials and manufacturing journal posting — L — BoM on stock items; Stock Journal fills components and values production at consumption cost
- [ ] **T-508** Inventory posting: godown/batch allocation, actual vs billed qty — L — **partial:** one godown and batch per line; no separate actual and billed quantity
- [x] **T-509** Closing stock valuation feeding Balance Sheet and P&L — M
- [x] **T-510** Negative stock warning; reorder levels — S

### UI
- [x] **T-520** F11 inventory switches — S
- [ ] **T-521** Stock item, group, category, unit, godown, price list forms + multi-create — L — **partial:** all inventory master forms done; no multi-create grid
- [x] **T-522** Item Invoice mode (Item, Qty, Rate, per, Disc, Amount) — L
- [ ] **T-523** Godown/batch allocation sub-form — M — **partial:** godown and batch are inline columns (one allocation per line); no multi-allocation sub-form
- [x] **T-524** Delivery Note, Receipt Note, Rejection In/Out, Stock Journal, Physical Stock, Material In/Out vouchers — L — Delivery Note, Receipt Note, Rejection In/Out, Stock Journal (incl. manufacture), Physical Stock, Material In/Out
- [x] **T-525** Alt+F7, Ctrl+F7, Alt+F8, Alt+F9, Ctrl+F5, Ctrl+F6 openers — S
- [x] **T-526** Stock Query (Alt+S); closing qty in item list; last rate per party/item — M — Alt+S Stock Query; closing quantity shown in the item list; last rate per party and item
- [x] **T-527** Alt+V manufacturing journal from quantity field — S

### Reports
- [x] **T-530** Stock Summary — M — opening, inwards, outwards, closing via F12
- [x] **T-531** Stock item and batch vouchers, Godown summary — M — monthly summary, stock vouchers, batch summary, godown summary
- [x] **T-532** Movement analysis, Ageing analysis — M
- [x] **T-533** Stock transfers, Physical stock register, Reorder status, Negative stock — M

### Import and exit
- [x] **T-540** Tally XML import: inventory masters and vouchers — L — basic: units, stock groups, categories, godowns, items with opening allocations, item lines in vouchers
- [ ] **T-590** Stock Summary matches Tally for 3 real companies under each costing method — M
- [x] **T-591** Tag v0.5 — S — v0.5.0 preview

---

## v0.6 — Orders and GST (Months 7–8)

### Orders
- [ ] **T-601** Sales Order, Purchase Order, Job Work In/Out order models and screens — L — **partial:** Sales and Purchase Orders done (due date, close/reopen); job work not started
- [x] **T-602** Order tracking into notes and invoices; pending quantities — L — Order No(s). field fills pending lines; tracked invoices count through their notes
- [ ] **T-603** Order books, order outstandings, note registers, job work reports — M — **partial:** order books and Sales/Purchase Orders Outstanding (order- and item-wise, overdue days); no job work reports
- [x] **T-604** Ctrl+F8, Ctrl+F9 openers — S

### GST
- [ ] **T-610** Compliance rules pack format, loader, signature check, separate versioning — L — **partial:** versioned built-in pack `rules-2026.12` (GST 2.0 slabs with dates, B2CL limit, UT list); no external loader or signature
- [ ] **T-611** GST registrations (multiple GSTINs), registration types, state/place of supply — M — **partial:** one GSTIN per company with check-digit validation; Regular/Composition; party types incl. Overseas and SEZ; place of supply per voucher
- [x] **T-612** GST fields on ledgers and stock items; HSN/SAC master with search — M — GST Classification master, dated item rate history, ledger rates, UQC on units
- [ ] **T-613** Tax engine: CGST/SGST vs IGST, cess, slab rates, reverse charge, ITC eligibility/reversal, tobacco cess — XL → split — **partial:** done except ITC reversal rules 42/43 and special tobacco cess
- [x] **T-614** Auto tax ledgers by item rate in invoices — M — tax lines added and kept in step; Ctrl+O Tax Analysis; mismatch → uncertain
- [ ] **T-615** Bill-to/ship-to with consignee GSTIN; export with/without LUT; advance receipts; amendments — L — **partial:** ship-to and LUT exports done; no advances or amendments
- [ ] **T-616** Alt+J statutory adjustments; Ctrl+F autofill in stat vouchers — M — **partial:** Ctrl+F autofills TDS/TCS in vouchers; Alt+J statutory adjustments not yet
- [x] **T-617** GSTR-1: Nature View and Return View (F5), HSN summary with B2B/B2C breakup — L
- [x] **T-618** GSTR-3B — L — tables 3.1, 3.2, 4, 5 and 6.1 with Rule 88A set-off
- [ ] **T-619** GST JSON export for portal upload; validate against GST offline tool — M — **partial:** GSTR-1 and GSTR-3B JSON in the offline-tool layout; not yet validated in the offline tool

### Printing
- [ ] **T-620** Invoice template v1: logo, signature, amount in words (Indian/international), copies, QR placeholder — L — **partial:** logo, Indian words, 1–3 copies, PDF; no signature image, international words or QR
- [ ] **T-621** Print-after-save per voucher type — S — **partial:** company-wide switch in F11

### Exit
- [ ] **T-690** GSTR-1/3B JSON for 5 real companies validates and matches Tally — M
- [ ] **T-691** Tag v0.6 — S

---

## v0.7 — Multi-user, security, audit (Months 8–9) · Gate 2

### Server mode
- [x] **T-701** Run core engine as a service (`crates/server`) — L — Node module `server/lk-server.js` runs the same engine as the app (not a Rust crate); runs inside the app (Alt+Y > Server) or headless (`LedgerKey.exe --server`)
- [x] **T-702** WebSocket API mirroring the in-process bridge — L → T-701 — JSON over WebSocket: every change is an engine method call with a revision number; other users replay it with the same clock and user; out-of-order clients reload from the server
- [x] **T-703** Row-level locks per voucher; conflict messages — M — a voucher open for alteration is locked; others get "being altered by <user> on <machine>"; the server refuses changes to locked vouchers; locks free on close or disconnect
- [x] **T-704** Live refresh of open reports on remote changes — M — open reports and menus rebuild when another user changes data, with an "Updated by" note
- [x] **T-705** Server discovery on LAN and connection screen — M — UDP discovery on port 9051 (Find Servers), Connect by Address, Server Status screen with users and companies
- [x] **T-706** Load test: 25 concurrent users — M — `test/server.test.js`: 25 clients enter 1,000 vouchers at once; every copy identical to the server, numbering continuous, p95 < 0.5 s per save — on one machine, not yet on a real LAN

### Security
- [x] **T-710** Users, roles, allow/deny per voucher type, report, master, action — L — users and roles (Owner, Accountant, Data Entry, Auditor + custom); allow/deny rules by action (create/alter/delete/display/print/export) on voucher types, masters, reports and special actions; most specific rule wins; enforced by the engine and the server
- [x] **T-711** Back-dated entry limits; period lock with admin override — M — back-dated limit per role; period lock by an administrator; override by a named administrator with reason, 15 minutes, recorded in the Edit Log
- [x] **T-712** Company data encryption with password (no-recovery warning) — L — AES-256-GCM, key from the password (PBKDF2-SHA256, 310k iterations); no-recovery warning and confirmation; backups and split companies stay encrypted
- [x] **T-713** Password policy, idle logout, login history — M — policy: length, letters, digits, symbols, expiry, lock-out after failed attempts, idle logout; first login forces a new password; login history with machine

### Audit
- [x] **T-720** Edit Log capture: user, time, machine, field-level diff for every voucher/master change — L → T-105 — every create/alter/cancel/delete of vouchers and masters (and security changes) with user, time, machine and field-level old/new values
- [x] **T-721** Edit Log cannot be disabled once on; deleted vouchers stay visible — S — F11 switch cannot be turned off; deleted vouchers kept in full; entries are hash-chained, and Verify reports edited, removed or reordered entries (removal of the newest entries needs an outside copy to detect)
- [x] **T-722** Per-voucher Edit Log view and company-wide Edit Log report with filters — M — Alt+L in voucher alteration; company-wide Edit Log with filters (dates, kind, action, user, text), deleted vouchers (Ctrl+D), drill-down to old/new values

### Data
- [x] **T-730** Split company by financial year with carried-forward balances — L — split at a financial-year start into two new companies; balances, profit and closing stock (by godown and batch) carried forward; source unchanged — pending orders stay in the first company
- [x] **T-731** Change data path; scheduled local backups — M — change data path (copy or use existing), reset; scheduled backups (every N hours, keep latest N) run by the app
- [ ] **T-732** Group companies and consolidated statements — L — **partial:** group company of local companies, consolidated read-only reports; masters merged by name; members with security need a login — not available over the server; no inter-company eliminations

### Languages
- [x] **T-740** i18n framework; Ctrl+K display language, Ctrl+W data-entry language — M — dictionary translation applied to the screen as it renders (data never translated); Ctrl+K display and Ctrl+W data-entry language; phonetic Hindi transliteration in name and narration fields
- [ ] **T-741** Hindi translation — M — **partial:** Hindi for 516 of 547 interface strings (menus, forms, reports, keys); messages and errors are still English; needs review by a native speaker

### Gate 2
- [ ] **T-790** Import 20 real Tally companies; compare TB, Stock Summary, GSTR-1 to the paisa — L
- [ ] **T-791** Fix all mismatches from T-790 — L
- [ ] **T-792** Legal parity review sign-off before external beta — S → T-015
- [ ] **T-793** Ship v0.7 to beta channel — S — **partial:** `LedgerKey-0.7.0-portable.exe` built; no beta channel or update server yet

---

## v0.8 — Online GST compliance (Months 10–11)

- [ ] **T-801** Select GSP/ASP partner; sign agreement; sandbox access — M (start in Month 8) — **blocked:** needs a business decision and an agreement with a GST Suvidha Provider; nothing online can go live without it
- [ ] **T-802** Compliance gateway service (auth, token storage, retries, audit of every call) — L — **partial:** gateway with provider interface, audit of every call, offline queue with back-off retries; providers: test portal and files (JSON out, portal response in); no GSP adapter or token storage yet
- [ ] **T-803** e-Invoice: generate IRN + signed QR (online and JSON), cancel, bulk generate — L — **partial:** INV-01 JSON (schema 1.1, 1.2 with RCMDOM/RCMIMP from 1-Jan-2027), IRP-style checks, IRN + signed QR + cancel (24 h) + bulk through the test portal, JSON export and IRN import for the real IRP; 30-day limit; voucher locked once an IRN exists — live IRP needs T-801
- [x] **T-804** e-Invoice reports and print QR on invoices — M — e-Invoice report (pending, rejected, generated, cancelled; 30-day countdown) and IRN, Ack No., Ack date and QR code on printed invoices
- [ ] **T-805** e-Way Bill: generate, update Part-B, extend, cancel; state-specific rules — L — **partial:** transport details, bulk-upload JSON, validity by distance (200 km/day, ODC 20 km/day), Part-B, extension (8-hour window, 360-day cap), cancel (24 h), 180-day document age, Kerala gold (Rs 10 lakh intra-state), Bihar/MP intra-state limits with an override — live e-way bill system needs T-801
- [ ] **T-806** GSTR-1 direct upload; GSTR-3B filing flow — L — **partial:** upload and file (OTP) through the test portal; with files: JSON export plus "mark as filed" with ARN; filing status on GSTR-1/3B — live filing needs T-801
- [ ] **T-807** GSTR-9 annual return — L — **partial:** tables 4, 5, 6, 7, 8 (8A from imported GSTR-2B), 17 and 18 from the books with a draft JSON; tables 9–16 not computed; JSON not yet checked in the offline tool
- [ ] **T-808** GSTR-2A/2B download and IMS accept/reject/pending — L — **partial:** GSTR-2B JSON import (portal download) and test-portal download; IMS accept/reject/pending kept per document and exported; GSTR-2A and pushing IMS actions to the portal need T-801
- [x] **T-809** Purchase reconciliation against 2B/IMS with match rules — L — match by supplier GSTIN and invoice number, probable matches by amount and date (±5 days), mismatch reasons (taxable, tax, IGST vs CGST/SGST, date), in-2B-only and in-books-only lists
- [x] **T-810** MSME supplier tagging and 45-day payables report (Sec 43B(h)) — M — MSME type, Udyam no., activity and agreed credit days on supplier ledgers; FIFO payables with 15/45-day due dates, year-end check; s.43B(h) IT Act 1961 / s.37(2)(g) IT Act 2025 by year; traders excluded
- [x] **T-811** Alt+V open GST portal from GSTR-1 — S — Alt+V on GSTR-1, GSTR-3B and 2B opens the GST portal in the browser (government addresses only)
- [x] **T-812** Notifications centre (Ctrl+Alt+N): due dates, failed calls — M — Ctrl+Alt+N: overdue and upcoming returns (monthly, QRMP 22nd/24th by state, GSTR-9, CMP-08, GSTR-4), pending/expiring e-invoices, expiring e-way bills, queued or failed calls, MSME dues; count in the title bar
- [x] **T-813** Offline queue and retry for all online actions — M — failed network calls are queued in the company and retried with back-off (1 min to 24 h); GST Online Log with retry and remove
- [ ] **T-890** 5 pilot businesses run all e-invoices and e-way bills from the app for a month — L
- [ ] **T-891** Tag v0.8 — S

---

## v0.9 — TDS/TCS, banking, sharing (Months 11–12) · Gate 3

### TDS/TCS
- [x] **T-901** Nature-of-payment master, deductee/collectee types, sections, thresholds — M — 33 natures of payment/goods with 1961 and 2025 Act sections and payment codes, own natures, deductee types from PAN
- [x] **T-902** Auto-deduction in purchase, journal, payment; TCS on sales — L — Alt+T (or Ctrl+F) in journal, purchase, payment and sales; thresholds, catch-up, no-PAN rates, lower-deduction certificates
- [x] **T-903** Challans and challan reconciliation — M — challans on payment vouchers (BSR, serial, date); month-wise payable with oldest-first allocation, due dates and interest estimates
- [ ] **T-904** Forms 24Q, 26Q, 27Q, 27EQ in FVU-ready format — L — **partial:** quarterly statement data and CSV for the RPU (Form 140/143/144 from 1-Apr-2026, 26Q/27EQ/27Q before); FVU file not generated; salary (24Q/138) needs payroll

### Banking
- [ ] **T-910** Statement import: Excel, CSV, PDF, MT940 — L — **partial:** CSV (any bank export) and MT940; Excel must be saved as CSV; PDF not read
- [x] **T-911** Bank reconciliation screen with auto-match and manual match — L — auto match by amount, date window, cheque no. and name; manual match; create voucher from a statement line
- [ ] **T-912** Cheque printing with bank layouts; cheque register; PDC summary — L — **partial:** cheque register, PDC summary, cheque printing in the CTS-2010 layout; no per-bank layout designer
- [x] **T-913** Deposit slips, payment advice, e-payment file export — M — deposit slip, payment advice, generic bulk NEFT/RTGS CSV
- [x] **T-914** Payment request with UPI QR on invoices — M — UPI ID in Banking Settings; QR on sales invoices and POS receipts; UPI link in WhatsApp texts
- [x] **T-915** Gateway > Banking menu — S

### Sharing and printing
- [ ] **T-920** Email with OAuth (Gmail, Microsoft); Ctrl+M — L — **partial:** SMTP e-mail with PDF attachment (Ctrl+M), password in the OS key store; Gmail/Microsoft OAuth needs an app registration
- [x] **T-921** WhatsApp share (Ctrl+Alt+W); Share menu (Alt+M) — M — Ctrl+Alt+W wa.me links (text and UPI link; no attachments); Alt+M Share menu
- [x] **T-922** Bulk payment reminders to overdue debtors — M — overdue debtors by FIFO ageing; bulk e-mail, WhatsApp per party; last reminder shown
- [ ] **T-923** Invoice template designer v2: multiple logos, signatures, watermarks, images, custom fields — XL → split — **partial:** template settings: up to 3 extra logos, signature image, watermark text/image, 4 custom fields, header, terms, footer, bank details; no drag-and-drop designer
- [x] **T-924** POS mode and thermal print layouts — L — POS billing with barcode (alias) scan, split payment, change, round off, 80/58 mm thermal receipt

### Productivity
- [x] **T-930** Dashboard with drill-down tiles — L
- [ ] **T-931** SmartFind (Alt+F): fuzzy search across loaded companies — L — **partial:** Alt+F fuzzy search across masters, vouchers (number, ref, amount, cheque, narration) and reports of the current company; not across several loaded companies

### Gate 3
- [ ] **T-990** Pilots file e-Invoice, e-Way Bill, GSTR-1/3B from the app for 2 consecutive months — L
- [ ] **T-991** Tag v0.9 — S — **partial:** built as part of 1.0.0; tags cannot be pushed from these sessions (HTTP 403)

---

## v1.0 — Public launch (Month 12)

### Hardening
- [ ] **T-1001** Bug bash across all modules; zero P0/P1 open — L — **partial:** all automated suites green (101 unit, 475 keyboard UI, 35 Electron checks); no external bug bash yet
- [ ] **T-1002** Performance pass: all NFR targets green in CI at 1 lakh and 10 lakh vouchers — L — **partial:** test/perf.mjs: all targets met at 1 lakh vouchers; at 10 lakh opening takes 4 s and the dashboard 2.1 s; not wired into CI
- [ ] **T-1003** Install < 80 MB, RAM < 300 MB at 1 lakh vouchers — M — **partial:** install about 110 MB (Electron); heap 207 MB at 1 lakh vouchers in Node
- [x] **T-1004** Crash-safety: power-loss tests on company file; auto-recovery — M — fsync + .bak on every save; damaged file restored from .bak on open (Electron smoke test simulates a power cut); queued saves coalesce
- [ ] **T-1005** Security review and penetration test (local file, server mode, gateway) — L

### Migration
- [x] **T-1010** One-click Tally migration wizard with side-by-side TB and Stock Summary check — L → T-444, T-540 — Migration Check: import Tally XML, load Tally Trial Balance and Stock Summary exports (XML or CSV), side-by-side comparison with differences
- [ ] **T-1011** Migration tested on 50+ real company files — L

### Experience
- [ ] **T-1020** 8 regional display languages + Indian number grouping — L — **partial:** Gujarati, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi for the main screens (88 strings each); Indian number grouping done; translations need native review
- [ ] **T-1021** Accessibility pass: screen-reader labels, focus order, contrast — M — **partial:** ARIA roles and labels, live toast, visible focus, high contrast and thick focus options; no screen-reader audit yet
- [x] **T-1022** Dark mode, zoom (Ctrl + / Ctrl -) — M — Ctrl+Alt+D dark mode; zoom
- [x] **T-1023** Rebindable keymap UI with reset to parity default; printable cheat sheet — M — F1 > Keymap: rebind with swap, reset to parity default; printable cheat sheet with your keys
- [x] **T-1024** Per-screen help (Ctrl+F1), shortcut reference, migration guide — L — Ctrl+F1 per-screen help with the screen's keys; shortcut reference; migration guide (F1 > G)

### Distribution and business
- [ ] **T-1030** Signed installers for Windows, macOS (notarised), Linux (deb, rpm, AppImage) — M — **partial:** Windows portable exe only, unsigned
- [ ] **T-1031** Auto-update with rollback — M — **partial:** F1 > Check for Updates (GitHub releases) opens the download page; no automatic install or rollback
- [ ] **T-1032** Opt-in crash reporting and anonymous usage metrics — M — **partial:** opt-in error log kept on the computer (F1 > Error Log); no crash upload or usage metrics
- [ ] **T-1033** Licensing and activation (decision on pricing model required) — L
- [ ] **T-1034** Website, download page, pricing page (legal-reviewed comparative claims) — M
- [ ] **T-1035** Support desk, compliance-rules update process, status page — M

### Launch checklist
- [ ] **T-1090** Re-run Gates 1–3 on the release build — M — **partial:** automated gates re-run on the 1.0.0 build; pilot gates not
- [ ] **T-1091** Shortcut coverage report: 100% core, ≥ 90% overall — S — **partial:** docs/SHORTCUT-COVERAGE.md: 97.7% of core and 98.1% of all listed keys implemented and pressed in e2e tests (target 100% / 90%); missing Ctrl+B (basis of values, T-404) and Alt+N (auto-repeat columns, T-406)
- [ ] **T-1092** Final legal sign-off — S
- [ ] **T-1093** Tag and publish v1.0 to stable channel — S — **partial:** LedgerKey-1.0.0-portable.exe built; tagging/publishing a release is blocked from these sessions (HTTP 403)

---

## Decisions needed (blockers)

| ID | Decision | Needed by | Blocks |
| --- | --- | --- | --- |
| D-1 | Product name and trademark clearance | Month 1 | T-014, T-1034 |
| D-2 | Pricing: one-time licence vs subscription | Month 9 | T-1033, T-1034 |
| D-3 | GSP/ASP partner for GST APIs | Month 8 | T-801 onward |
| D-4 | Desktop-first vs browser-first launch | Month 6 | Scope of `apps/web` |
| D-5 | TDL compatibility: fund or drop | Month 12 | Post-v1 roadmap |

---

*Derived from PLAN.md (versions v0.1–v1.0) and the companion PRD.*
