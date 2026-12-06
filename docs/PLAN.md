# LedgerKey — Release Plan

> LedgerKey is a placeholder name for a keyboard-first accounting, inventory and GST app with TallyPrime 7.1 parity.
> This plan breaks the PRD into versioned releases. Each version lists its goal, features, shortcuts delivered, and exit criteria.
> Status: v0.1–v1.0 are built (current build 1.0.1; task-level status in `docs/TASKS.md`). Features that v0.1–v1.0 only partly deliver, and features not yet started, are mapped to versions v1.5–v1.9 in section 5a.
> Timeline is in months from kickoff and assumes a team of about six engineers. Re-plan after v0.4.

---

## 1. Versioning and release rules

| Item | Rule |
| --- | --- |
| Scheme | Semantic versioning `MAJOR.MINOR.PATCH`. `0.x` = pre-launch, `1.0` = public launch (GA) |
| Channels | `alpha` (internal + 10 friendly users), `beta` (pilot businesses), `stable` |
| Cadence | Minor release every 4–6 weeks before GA, every 6–8 weeks after. Patch releases as needed |
| Compliance rules pack | Versioned separately (`rules-YYYY.MM`), shipped monthly, so GST/TDS rate or schema changes never wait for an app release |
| Data format | Every release that changes the company file ships an automatic, reversible migration. A backup is taken before migrating |
| Keymap | The default keymap is locked to TallyPrime parity. Every shortcut has an automated test and cannot be changed without a parity review |
| Definition of done | Feature works keyboard-only, has unit + end-to-end tests, appears in F12/F11 where relevant, is logged in Edit Log (from v0.7), and is documented |

---

## 2. Version overview

| Version | Name | Months | Channel | Gate |
| --- | --- | --- | --- | --- |
| v0.1 | Shell and company | 1–2 | internal | — |
| v0.2 | Accounting masters | 2–3 | internal | — |
| v0.3 | Accounting vouchers | 3–4 | internal | — |
| v0.4 | Accounting reports | 4–5 | alpha | **Gate 1: Keystroke parity** |
| v0.5 | Inventory | 6–7 | alpha | — |
| v0.6 | Orders and GST | 7–8 | alpha | — |
| v0.7 | Multi-user, security, audit | 8–9 | beta | **Gate 2: Books match Tally** |
| v0.8 | Online GST compliance | 10–11 | beta | — |
| v0.9 | TDS/TCS, banking, sharing | 11–12 | beta | **Gate 3: Compliance live** |
| **v1.0** | **Public launch (GA)** | 12 | stable | Launch checklist |
| v1.1 | Payroll | 13–14 | stable | — |
| v1.2 | Cloud backup and sync | 14–15 | stable | — |
| v1.3 | Connected banking and payments | 15 | stable | — |
| v1.4 | AI document entry and Schedule III | 16 | stable | — |
| v1.5 | Accounting depth: bill-wise, cost centres, currencies, budgets | 17–18 | stable | — |
| v1.6 | Report depth: statements, outstandings, toolkit, Excel | 19–20 | stable | — |
| v1.7 | Inventory and GST depth: godowns, job work, returns, GSTR-9 | 21–22 | stable | — |
| v1.8 | Statutory and banking depth: FVU, statements, cheques, sharing | 23 | stable | — |
| v1.9 | Launch hardening: installers, parity sign-off, support | 24 | stable | Launch checklist (re-run) |
| v2.0 | Platform: browser GA, plugin API, international | 17+ | stable | — |

---

## 3. Pre-launch versions

### v0.1 — Shell and company (Months 1–2)

**Goal:** the app opens, looks and moves like TallyPrime, and can create and load companies.

**Features**
- Desktop shell (Tauri) for Windows, macOS, Linux; installer and auto-update stub.
- Screen frame: title bar, top menu bar, breadcrumb, work area, right button bar, bottom bar, calculator panel.
- Keymap engine with global, screen and field scopes; hidden keys; mnemonic letters highlighted in every menu; Ctrl+/ cheat-sheet overlay.
- Gateway screen: company info pane (Current Period, Current Date, Name of Company, Date of Last Entry) and Gateway menu (items shown, most disabled until later versions).
- Company: create, alter, select, shut, delete; data folder per company; multiple companies loaded at once.
- Company Features (F11): accounting switches only (bill-wise, cost centres, interest, multi-currency).
- Core engine skeleton in Rust: integer-paise money type, fixed-point quantities, SQLite company file (WAL).
- Standard interaction rules: Enter advances, Esc backs out with discard prompt, "Accept?" Y/N, Ctrl+A accept.

**Shortcuts delivered:** Alt+K, F1, F2, Alt+F2, F3, Alt+F3, F11, F12 (frame only), Ctrl+N, Ctrl+A, Esc, Ctrl+Q, Alt+F4, Tab/Shift+Tab, arrows, Home/End, PgUp/PgDn.

**Exit criteria:** create a company, set features, quit and reopen with no mouse use; keystroke latency < 16 ms.

---

### v0.2 — Accounting masters (Months 2–3)

**Goal:** a full chart of accounts can be set up the Tally way.

**Features**
- Groups: 28 predefined (15 primary + 13 sub-groups) plus user groups with all group behaviours.
- Ledgers: default Cash and Profit & Loss A/c; all ledger fields (bill-by-bill, credit period, cost centres, interest, mailing, bank, GSTIN, PAN, opening balance with bill-wise breakup). GST/TDS fields present but inactive until v0.6/v0.9.
- Voucher types: all base types seeded; custom voucher types with numbering methods (Automatic, Manual, Multi-user auto, None), prefix/suffix, restart, prevent duplicates, print title.
- Currency master with exchange rates by date.
- Cost categories and cost centres; budgets and scenarios.
- Multi-create grid for every master; alter; delete when unused; aliases.
- Chart of Accounts tree view.
- List-and-type selection panel for every master field; create-on-the-fly.
- Go To palette (Alt+G) and Switch To (Ctrl+G) over all screens built so far.

**Shortcuts delivered:** Alt+G, Ctrl+G, Alt+C (create master on the fly), Ctrl+I, Ctrl+Enter (alter master from a field), Alt+4/Ctrl+4.

**Exit criteria:** a CA can recreate a real client's chart of accounts with opening balances, keyboard only, and the opening Trial Balance tallies.

---

### v0.3 — Accounting vouchers (Months 3–4)

**Goal:** all accounting transactions can be entered at Tally speed.

**Features**
- Vouchers: Contra, Payment, Receipt, Journal, Sales, Purchase, Credit Note, Debit Note, Reversing Journal, Memorandum.
- Voucher screen: header (type, number, date, weekday, reference), party with live balance, body, narration, totals.
- Modes via Ctrl+H: Accounting Invoice, As Voucher, single/double entry (Item Invoice arrives in v0.5).
- Sub-forms: party details, bill-wise allocation (New Ref, Agst Ref, Advance, On Account) with due dates, cost-centre allocation, bank allocation (transaction type, instrument no./date).
- Voucher states: Optional, Post-dated, Cancelled (number kept), Deleted.
- Duplicate, insert-before, add-after; previous/next voucher with PgUp/PgDn.
- Smart defaults: last ledger used, narration recall.
- Warnings (configurable): negative cash, credit limit/days exceeded, duplicate reference, back-dated entry.
- Multi-currency entries with forex gain/loss on settlement.
- Gap-free numbering per series.

**Shortcuts delivered:** F4, F5, F6, F7, F8, F9, Alt+F5, Alt+F6, F10 (other vouchers), Ctrl+H, Ctrl+T, Ctrl+L, Alt+D, Alt+X, Ctrl+D, Alt+2, Alt+I, Alt+A, Alt+R, Ctrl+R, Alt+C (calculator from amount), Ctrl+C/Ctrl+V and Ctrl+Alt+C/Ctrl+Alt+V.

**Exit criteria:** an experienced Tally user enters 50 mixed vouchers using Tally key sequences without help; voucher save p95 < 100 ms at 1 lakh vouchers.

---

### v0.4 — Accounting reports (Months 4–5) · alpha · Gate 1

**Goal:** every accounting report a Tally user opens daily exists, drills down to the voucher and supports the full report toolkit.

**Features**
- Financial statements: Balance Sheet, Profit & Loss A/c, Trial Balance, Cash Flow, Funds Flow, Ratio Analysis.
- Books: Day Book, Cash/Bank Book, Ledger, Group Summary, Group Vouchers, Sales/Purchase/Journal/Note registers.
- Statements of accounts: Outstandings (receivables, payables, ledger, group) with ageing, Interest calculations, Cost-centre reports, Statistics.
- Exception reports: negative ledgers, overdue receivables/payables, optional, post-dated, memorandum, reversing journals.
- Report toolkit: period change, detailed/condensed, basis of values, change view, exceptions, filter with recalculation, add/alter/delete/auto-repeat columns, F12 configure, saved views.
- Drill-down with breadcrumb; Esc returns to the same line; alter from report and refresh.
- Line hide/unhide, selection and multi-select, expand/collapse, next/previous period.
- Export (Excel, PDF, CSV), print with preview — basic layouts.
- Data: manual backup and restore, repair (Ctrl+Alt+R), verify.
- Import: masters and vouchers from Tally XML export, plus Excel templates with column mapping.
- Gateway Reports menu fully live.

**Shortcuts delivered:** Enter, Ctrl+Enter, Alt+F1/Alt+F5, Ctrl+B, Ctrl+H, Ctrl+J, Ctrl+F (+F7 inside), Alt+C/Alt+A/Alt+D/Alt+N (columns), Alt+I/Alt+A/Alt+2/Alt+D/Alt+X from reports, Ctrl+R, Ctrl+U, Alt+U, Space, Shift+Space, Shift+Up/Down, Ctrl+Shift+Home/End, Ctrl+Alt+I, Shift+Enter, + / -, Alt+Y, Alt+O, Alt+E, Alt+P, Ctrl+E, Ctrl+P, Ctrl+Alt+R, Ctrl+Alt+B.

**Gate 1 — Keystroke parity:** 10 experienced Tally users complete scripted company setup, 50 vouchers and 5 reports with Tally key sequences and no help. Report first paint p95 < 300 ms.

---

### v0.5 — Inventory (Months 6–7)

**Goal:** trading and manufacturing businesses can run stock in the app.

**Features**
- F11 inventory switches: maintain inventory, integrate accounts with inventory, multiple godowns, batches with mfg/expiry, BOM, actual vs billed quantity, discount column, price levels, rejection notes, tracking numbers.
- Masters: stock groups, stock categories, stock items (units, alternate units, costing method Avg/FIFO/LIFO/standard, market valuation, reorder levels, opening stock by godown and batch), simple and compound units, godowns (incl. third-party stock), price lists by level, slab and date.
- Item Invoice mode in Sales/Purchase/Notes with godown and batch allocation.
- Inventory vouchers: Delivery Note, Receipt Note, Rejection In/Out, Stock Journal, Manufacturing Journal, Physical Stock, Material In/Out.
- Stock Query (Alt+S); closing stock shown in item list; last rate per party/item; price-level rates.
- Negative stock warning.
- Reports: Stock Summary, Stock Item and Batch vouchers, Godown summary, Movement analysis, Ageing analysis, Stock transfers, Physical stock register, Reorder status, negative stock exception.
- Inventory valuation feeds Balance Sheet and P&L closing stock.

**Shortcuts delivered:** Alt+F7, Ctrl+F7, Alt+F8, Alt+F9, Ctrl+F5, Ctrl+F6, Alt+S, Alt+V (manufacturing journal from quantity field).

**Exit criteria:** Stock Summary for 3 real trading companies matches Tally's closing stock value under each costing method.

---

### v0.6 — Orders and GST (Months 7–8)

**Goal:** a GST-registered business can bill compliantly and prepare returns offline.

**Features**
- Orders: Sales Order, Purchase Order, Job Work In/Out orders; order tracking into delivery/receipt notes and invoices; order books and order outstandings; delivery/receipt note registers; job work reports.
- GST setup: one or many GSTINs per company, registration types (regular, composition, unregistered, SEZ, deemed export), state and place of supply.
- GST calculation: CGST/SGST vs IGST by place of supply, cess, slab rates by value, reverse charge, ITC eligibility and reversal; tobacco cess rules as per 7.1.
- HSN/SAC master with search by code or description.
- Invoices: bill-to/ship-to with consignee GSTIN, export with/without LUT, advance receipts, amendments.
- GST in ledgers and stock items; auto tax ledgers by item rate.
- Statutory adjustments (Alt+J) and autofill in stat vouchers (Ctrl+F).
- Returns offline: GSTR-1 (Nature View and Return View, F5 toggles; HSN summary with B2B/B2C breakup), GSTR-3B; JSON export for portal upload.
- Invoice print templates v1: logo, signature, amount in words, e-invoice QR placeholder, copies (original/duplicate/triplicate).
- Compliance rules pack v1 shipped separately.

**Shortcuts delivered:** Ctrl+F8, Ctrl+F9, Alt+J, Ctrl+F (stat autofill), F5 (GSTR-1 view toggle).

**Exit criteria:** GSTR-1 and GSTR-3B JSON for 5 real companies validates on the GST offline tool and matches Tally's figures.

---

### v0.7 — Multi-user, security and audit (Months 8–9) · beta · Gate 2

**Goal:** offices with several accountants and audited companies can use it.

**Features**
- Server mode: same core engine as a LAN service, WebSocket API, row-level locks per voucher, live refresh of open reports; up to 25 concurrent users.
- Users and roles: allow/deny per voucher type, report, master and action (create, alter, delete, print, export); back-dated entry limits.
- Period lock with named admin override.
- Company data encryption with password (no recovery, stated at setup); password policy; idle auto-logout; login history.
- Edit Log: every create/alter/cancel/delete with user, timestamp, machine and field-level diff; cannot be turned off once on; per-voucher and company-wide views.
- Split company by financial year; change data path; scheduled local backups.
- Group companies (consolidated statements).
- Display and data-entry language switching (Ctrl+K, Ctrl+W): English and Hindi first.

**Shortcuts delivered:** Ctrl+K, Ctrl+W, Alt+Z (exchange menu frame).

**Gate 2 — Books match Tally:** imported Tally data for 20 real companies produces identical Trial Balance, Stock Summary and GSTR-1, to the paisa.

---

### v0.8 — Online GST compliance (Months 10–11)

**Goal:** GST filing work happens inside the app, not on portals.

**Features**
- GSP/ASP integration through the compliance gateway service.
- e-Invoice: generate IRN and signed QR from the voucher (online or JSON), cancel within the window, bulk generation, e-invoice reports.
- e-Way Bill: generate, update Part-B, extend, cancel; state rules (e.g. Kerala gold e-way bills).
- Returns: upload GSTR-1 directly, file GSTR-3B, GSTR-9 annual return, mismatch alerts.
- Reconciliation: download GSTR-2A/2B and IMS; accept/reject/pending; match against purchase vouchers.
- MSME supplier tracking and payables past 45 days (Sec 43B(h)) report.
- Open GST portal from GSTR-1.
- Compliance due-date notifications.

**Shortcuts delivered:** Alt+V (GSTR-1 → GST portal), Ctrl+Alt+N (notifications).

**Exit criteria:** 5 pilot businesses generate all e-invoices and e-way bills from the app for a full month.

---

### v0.9 — TDS/TCS, banking and sharing (Months 11–12) · Gate 3

**Goal:** close the remaining daily-use gaps before launch.

**Features**
- TDS/TCS: nature-of-payment master, deductee/collectee types, auto-deduction in vouchers, challans and challan reconciliation, Forms 24Q, 26Q, 27Q, 27EQ in FVU-ready format.
- Banking (Gateway > Banking): bank reconciliation with statement import (Excel, CSV, PDF, MT940) and auto-match; cheque printing with bank layouts; cheque register; post-dated cheque summary; deposit slips; payment advice; e-payment file export; payment request with UPI QR on invoices.
- Sharing: email any voucher or report with OAuth for Gmail and Microsoft; WhatsApp share; bulk payment reminders to overdue debtors.
- Invoice template designer v2: multiple logos, signatures, watermarks, custom images and custom fields.
- Dashboard: tiles for cash/bank, receivables, payables, sales trend, GST liability, top items and parties.
- SmartFind (Alt+F): find masters and vouchers by partial or approximate name across all loaded companies.
- POS mode for retail sales.

**Shortcuts delivered:** Alt+M, Ctrl+M, Ctrl+Alt+W, Alt+F (SmartFind).

**Gate 3 — Compliance live:** e-Invoice, e-Way Bill and GSTR-1/3B filed from the app for 5 pilot businesses for two consecutive months.

---

## 4. v1.0 — Public launch (Month 12)

**Goal:** a stable, supported product that a Tally user can switch to in one sitting.

**Contents**
- Everything in v0.1–v0.9, hardened.
- One-click migration wizard from Tally (XML export) with a side-by-side Trial Balance and Stock Summary check.
- Performance targets met: voucher save p95 < 100 ms (1 lakh vouchers), report first paint p95 < 300 ms, Balance Sheet at 10 lakh vouchers < 2 s, install < 80 MB, RAM < 300 MB.
- Localisation: English, Hindi and 8 regional display languages; Indian number grouping.
- Accessibility pass: every action keyboard-reachable; screen-reader labels on fields.
- Dark mode, zoom (Ctrl + / Ctrl -), rebindable keymap with printable cheat sheet.
- Signed installers, auto-update, crash reporting (opt-in).
- Help: per-screen help (Ctrl+F1), shortcut reference, migration guide.
- Licensing and activation.

**Launch checklist**
- [ ] All three gates passed and re-run on the release build
- [ ] 100% of core shortcuts and ≥ 90% of all published TallyPrime shortcuts covered by passing tests
- [ ] Data migration tested on 50+ real company files
- [ ] Legal review of branding, shortcut and screen-flow parity, and comparative marketing
- [ ] Support process and compliance-rules update process live

---

## 5. Post-launch versions

### v1.1 — Payroll (Months 13–14)
- F11 payroll switches; employee groups, employees, pay heads (earnings, deductions, statutory), salary structures, attendance and production types.
- Attendance and Payroll vouchers with auto-fill for all employees (Ctrl+F4).
- PF, ESI, Professional Tax, income tax (new and old regime, slabs per current Finance Act), gratuity.
- Payslips (print, email, WhatsApp), pay sheet, statutory challans and returns.
- **Shortcuts delivered:** Ctrl+F4.

### v1.2 — Cloud backup and sync (Months 14–15)
- Automatic background backup to cloud and local folder; version history; restore any version; backup status on Gateway.
- Branch-to-head-office synchronisation over the internet (one-way or two-way) with conflict log.
- Each cloud feature behind its own consent toggle; data encrypted before upload.

### v1.3 — Connected banking and payments (Month 15)
- Bank aggregator integration: live balances, statement fetch, auto voucher creation from statement lines, auto-reconciliation.
- Vendor payments from inside the app with UTR status and automatic reconciliation.

### v1.4 — AI document entry and Schedule III (Month 16)
- Drop a PDF or photo of a purchase bill, bank statement or expense receipt; the app drafts a voucher (party, items, GST, ledgers); the user reviews in the normal voucher screen and saves with Ctrl+A. Nothing posts without approval.
- Schedule III (Div I) financial statements for corporate and non-corporate entities, with MSME and inventory classification and previous-year comparison.
- Marketplace import templates (e.g. Amazon B2B/B2C sales, returns, settlements).

### v1.5 — Accounting depth (Months 17–18)
**Goal:** close the accounting gaps a CA or business owner hits in the first month of real use.

**Features**
- Bill-wise allocation completed: New Ref, Agst Ref, Advance, On Account, due dates; bill-wise opening balances (T-203, T-305).
- Cost categories and cost centres: allocation in vouchers and cost-centre reports (T-206, T-306).
- Currency master with dated exchange rates; multi-currency vouchers and forex gain/loss on settlement (T-205, T-308).
- Budgets and scenarios (T-207).
- Reversing journal and memorandum vouchers excluded from books (T-309).
- Warning rules: credit limit/days, duplicate reference, back-dated entry, alongside the existing negative-cash warning (T-310).
- Voucher type numbering: multi-user auto numbering mode, gap-free across users (T-304, T-204).
- Bank allocation sub-form: transaction type, instrument number and date, favouring (T-307).
- Sub-form host that opens in place and closes on last-field Enter; bill-wise, cost-centre, bank and party-details sub-forms (T-324 to T-326).
- Multi-create and multi-alter grid for every master (T-215, T-521, T-214).
- Voucher-type form and Currency, cost category, cost centre, budget and scenario forms (T-213, T-214).
- Append-only change log table feeding Edit Log, sync and backup (T-105).

**Exit criteria:** a CA recreates a client's books with bill-wise opening balances and a foreign-currency purchase, and the Trial Balance tallies.

### v1.6 — Report depth (Months 19–20)
**Goal:** every statement and register a Tally user opens daily is complete, including the toolkit options that are missing today.

**Features**
- Cash Flow and Funds Flow statements (T-426); Balance Sheet vertical view (T-424); Ratio Analysis check.
- Outstandings with ageing for receivables, payables, ledger and group (T-429); Group Vouchers (T-422).
- Interest calculations (T-430); cost-centre reports and Statistics (T-431).
- Exception reports: overdue, post-dated, memorandum and reversing journals (T-432); Ctrl+J exception view.
- Toolkit: basis of values (Ctrl+B) and change view (T-404); condition-based filter with F7 recalculation (T-405); add, alter, delete and auto-repeat columns by month, quarter, company or cost centre (Alt+N, T-406); saved views per user (T-407).
- Breadcrumb trail for drill-down (T-409); +/- next and previous period in every report (T-410).
- Native .xlsx export with Ctrl+E and Alt+E (T-440); Excel import templates with column mapping and error report (Alt+O, T-446).
- Ctrl+B and Alt+N are listed in the v0.4 shortcut list but are not built in 1.0.1; they ship here.

**Exit criteria:** the five most-used Tally reports open with the same figures in LedgerKey, and each toolkit key is covered by an e2e test.

### v1.7 — Inventory and GST depth (Months 21–22)
**Goal:** complete the stock and GST cases that trading and service businesses hit after the first quarter.

**Features**
- Inventory: godown and batch allocation sub-form with several allocations per line (T-523, T-508); actual versus billed quantity; multi-create for inventory masters (T-521).
- Job work In/Out orders and job work reports (T-601, T-603).
- GST: multiple GSTINs per company (T-611); CGST/SGST vs IGST cases are complete; ITC reversal rules 42 and 43 and the special tobacco cess (T-613); advances and invoice amendments (T-615).
- Statutory adjustments with Alt+J (T-616).
- GSTR-1 and GSTR-3B JSON checked in the government offline tool and matched to Tally for 5 real companies (T-619, T-690).
- GSTR-9 tables 9 to 16 computed, with JSON checked in the offline tool (T-807).
- GSTR-2A download and IMS push-to-portal, once a GSP partner is signed (T-808, T-801).
- Invoice template: signature image, international amount words and QR placeholder (T-620); per-voucher-type print-after-save (T-621).

**Exit criteria:** GSTR-1, GSTR-3B and GSTR-9 JSON for 5 real companies validate in the offline tool and match Tally to the paisa.

### v1.8 — Statutory and banking depth (Month 23)
**Goal:** finish the TDS, banking and sharing work that is partly built.

**Features**
- TDS: FVU-ready file for Forms 24Q, 26Q, 27Q and 27EQ, not only quarterly CSV (T-904). Salary in 24Q waits for payroll (v1.1).
- Statement import: Excel and PDF read directly, not only CSV and MT940 (T-910).
- Cheque printing: per-bank layout designer (T-912).
- Email with OAuth for Gmail and Microsoft (T-920).
- SmartFind across all loaded companies (T-931).
- Invoice template designer v2 items still missing: multiple logos per invoice and custom images (T-923).

**Exit criteria:** one month of TDS and bank reconciliation for a pilot business with no CSV conversion step.

### v1.9 — Launch hardening (Month 24)
**Goal:** the items the launch checklist in section 4 still lists as open.

**Features**
- Signed installers for Windows, notarised macOS and Linux deb, rpm and AppImage (T-1030); tagged releases and changelog (T-009).
- Auto-update with install and rollback (T-1031); opt-in crash upload and anonymous usage metrics (T-1032).
- Performance targets in CI at 1 lakh and 10 lakh vouchers; install under 80 MB and heap under 300 MB (T-1002, T-1003, T-008).
- Parity: keystroke-parity run with 10 experienced Tally users, deviations fixed (T-490, T-491); 20 real companies compared to the paisa (T-790, T-791).
- Migration tested on 50+ real company files (T-1011).
- Localisation: all messages and errors in Hindi and the 8 regional languages, native-speaker review; Indian number grouping kept (T-741, T-1020).
- Accessibility: screen-reader audit (T-1021).
- Security review and penetration test covering local file, server mode and gateway (T-1005).
- Licensing and activation, once the pricing decision is made (T-1033).
- Website, download page and legal-reviewed comparative claims (T-1034); support desk and compliance-rules update process (T-1035).
- Final legal sign-off on parity and branding (T-792, T-1092).

**Exit criteria:** every item in the launch checklist in section 4 is ticked, and the release build passes all gates.

### v2.0 — Platform (Month 17+)
- Browser client GA using the same UI and keymap.
- Public plugin API (JavaScript) and REST API with webhooks; plugin marketplace.
- International packs: UAE/GCC VAT, Saudi e-invoicing, Kenya eTIMS, bilingual invoices.
- Server scaling beyond 25 concurrent users.
- Decision point: TDL add-on compatibility layer (see open questions).

---

## 5a. Parity gap register (open after 1.0.1)

Each gap is tied to its TASKS.md ID. The target version is a proposal; re-plan with the owner before it is committed.

| Area | Gap in 1.0.1 | Target | Task IDs |
| --- | --- | --- | --- |
| Accounting | Bill-wise allocation and bill-wise opening balances | v1.5 | T-203, T-305 |
| Accounting | Cost centres: allocation and reports | v1.5 | T-206, T-306, T-431 |
| Accounting | Multi-currency, currency master, forex gain/loss | v1.5 | T-205, T-308 |
| Accounting | Budgets and scenarios | v1.5 | T-207 |
| Accounting | Reversing journal and memorandum behaviour | v1.5 | T-309 |
| Accounting | Warnings: credit limit, duplicate reference, back-dated | v1.5 | T-310 |
| Accounting | Multi-user auto numbering | v1.5 | T-304 |
| Accounting | Sub-forms and multi-create/alter grids | v1.5 | T-214, T-215, T-324–T-326, T-521 |
| Accounting | Append-only change log table | v1.5 | T-105 |
| Reports | Cash Flow, Funds Flow, Balance Sheet vertical view | v1.6 | T-424, T-426 |
| Reports | Outstandings ageing; Group Vouchers; interest; statistics | v1.6 | T-422, T-429, T-430, T-431 |
| Reports | Exception views (overdue, post-dated, memorandum, reversing) | v1.6 | T-432 |
| Reports | Basis of values (Ctrl+B), change view, F7 recalculation | v1.6 | T-404, T-405 |
| Reports | Column add, alter, delete, auto-repeat (Alt+N); saved views | v1.6 | T-406, T-407 |
| Reports | Breadcrumb trail; +/- period in all reports | v1.6 | T-409, T-410 |
| Export | Native .xlsx export; Excel import templates (Alt+O) | v1.6 | T-440, T-446 |
| Inventory | Multi-godown and batch allocation; actual vs billed quantity | v1.7 | T-508, T-523 |
| Inventory | Job work orders and reports | v1.7 | T-601, T-603 |
| GST | Multiple GSTINs; ITC reversal rules 42/43; tobacco cess | v1.7 | T-611, T-613 |
| GST | Advances and amendments; Alt+J statutory adjustments | v1.7 | T-615, T-616 |
| GST | Offline-tool validation of GSTR-1/3B JSON | v1.7 | T-619, T-690 |
| GST | GSTR-9 tables 9–16; GSTR-2A; IMS push | v1.7 | T-807, T-808 |
| GST | Live filing, e-Invoice, e-Way Bill on the government portal | Blocked | T-801 (GSP partner decision) |
| Invoice | Signature image, international words, QR; per-type print-after-save | v1.7 | T-620, T-621 |
| TDS | FVU file for 24Q, 26Q, 27Q, 27EQ; 24Q salary | v1.8 (24Q salary after v1.1) | T-904 |
| Banking | Statement import from Excel and PDF | v1.8 | T-910 |
| Banking | Per-bank cheque layout designer | v1.8 | T-912 |
| Sharing | OAuth email; invoice template v2 logos and custom images | v1.8 | T-920, T-923 |
| Search | SmartFind across all loaded companies | v1.8 | T-931 |
| Platform | Signed installers, macOS and Linux builds, auto-update rollback | v1.9 | T-1030, T-1031, T-009 |
| Platform | Crash upload, usage metrics, CI performance gates | v1.9 | T-1032, T-1002, T-1003, T-008 |
| Quality | Keystroke parity with 10 users; 20 real companies to the paisa | v1.9 | T-490, T-491, T-790, T-791 |
| Quality | Migration on 50+ files; penetration test | v1.9 | T-1011, T-1005 |
| Localisation | Hindi messages and errors; 8 regional languages reviewed | v1.9 | T-741, T-1020 |
| Accessibility | Screen-reader audit | v1.9 | T-1021 |
| Business | Licensing, website, support desk, legal sign-off | v1.9 | T-1033, T-1034, T-1035, T-792, T-1092 |

Shortcuts listed for v0.4 but not built in 1.0.1: Ctrl+B and Alt+N. Both move to v1.6.

---

## 6. Shortcut coverage by version

| Version | Shortcut groups completed |
| --- | --- |
| v0.1 | Navigation, company switching, date/period, F11/F12 frame, calculator, accept/quit |
| v0.2 | Go To / Switch To, create-on-the-fly, more details, alter from field |
| v0.3 | All accounting voucher keys (F4–F10, Alt+F5/F6), voucher modes and states, line and narration keys |
| v0.4 | All report keys, selection keys, menus Alt+Y/O/E/P, export/print, repair |
| v0.5 | Inventory voucher keys (Alt+F7–F9, Ctrl+F5–F7), Stock Query, manufacturing journal |
| v0.6 | Order keys (Ctrl+F8/F9), statutory adjustments and autofill, GSTR-1 view toggle |
| v0.7 | Language keys, exchange menu |
| v0.8 | GST portal, notifications |
| v0.9 | Share menu, email, WhatsApp, SmartFind |
| v1.1 | Payroll voucher (Ctrl+F4) — full parity reached |

---

## 7. Open questions that affect this plan

- [ ] Pricing model (one-time licence vs subscription) — decides whether v1.2–v1.4 cloud features are bundled.
- [ ] TDL add-on compatibility — fund in v2.0 or never?
- [ ] Which GSP/ASP partner for GSTN, IRP and e-Way Bill APIs — needed before v0.8 starts.
- [ ] Desktop-first or browser-first launch — browser client could move from v2.0 to v1.x.
- [ ] Legal review of parity — must finish before v0.7 beta goes outside the team.

---

*Source of requirements: the companion PRD "Keyboard-First Accounting App (TallyPrime 7.1 Parity)". Parity references: TallyPrime 7.1 (June 2026) and 7.0 (December 2025) release notes and Tally's published keyboard-shortcut list.*
