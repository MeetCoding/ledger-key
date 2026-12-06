# LedgerKey 1.0.1

Keyboard-first accounting with Tally-style screens and shortcuts. Version 1.0 covers PLAN.md v0.1–v1.0: companies, accounting masters, vouchers and reports, inventory, Sales/Purchase Orders and GST (GSTR-1, GSTR-3B, JSON export, tax invoices), and now multi-user server mode, users and roles, period lock, company encryption, the Edit Log, split and group companies, scheduled backups and Hindi, and online GST compliance: e-invoices, e-way bills, return upload and filing status, GSTR-2B reconciliation with IMS, GSTR-9, MSME payables and notifications; TDS/TCS, banking (statement import, reconciliation, cheques, e-payments, UPI QR), e-mail and WhatsApp sharing, payment reminders, an invoice template designer, POS billing, a dashboard and SmartFind; and for 1.0 a performance pass, crash-safe saving, a Tally migration check, eight regional display languages, dark mode, a rebindable keymap, per-screen help and an update check.

Planning documents: [PLAN.md](docs/PLAN.md) and [TASKS.md](docs/TASKS.md). Notes for contributors and AI sessions: [CLAUDE.md](CLAUDE.md).

## Run on Windows

1. Double-click `LedgerKey-1.0.1-portable.exe`. Nothing is installed. The first start takes a few seconds while the app unpacks itself.
2. The exe is not code-signed, so Windows SmartScreen may warn you. Choose **More info → Run anyway**.
3. Company data is saved in `Documents\LedgerKey\Data` (one `.lkc` file per company). Change it with **Alt+Y → D**; back up with **Alt+Y → B** or schedule backups with **Alt+Y → K**.

## First steps

| Step | Keys |
| --- | --- |
| Create a company | `C` on the start screen, type the name, `Ctrl+A` |
| Set the current date | `F2` at the Gateway, e.g. `1-4` |
| Create ledgers | `C` → `L`; type part of a group name in **Under**; `Ctrl+A` saves |
| Enter vouchers | `V`, then `F4` Contra · `F5` Payment · `F6` Receipt · `F7` Journal · `F8` Sales · `F9` Purchase · `Alt+F5` Debit Note · `Alt+F6` Credit Note |
| Reports | `B` Balance Sheet · `P` Profit & Loss · `K` Day Book · `D` → `T` Trial Balance · `Alt+G` Go To anything |
| Inventory | `F11` → Maintain inventory; units, stock items and godowns from `C`; `Alt+F7` Stock Journal · `Alt+S` Stock Query · `S` Stock Summary |
| Orders and GST | `F11` → order processing / GST; `Ctrl+F8` Sales Order · `Ctrl+F9` Purchase Order; `Ctrl+O` Tax Analysis; `Alt+G` → GSTR-1 / GSTR-3B, `Ctrl+E` JSON |
| Printing | `Alt+P` in voucher alteration opens the tax invoice; `F12` copies, logo, declaration |
| Help | `Ctrl+F1` help for the screen you are on; `F1` → `K` every shortcut, `C` printable cheat sheet, `M` keymap |

## Fixed in 1.0.1 (full test pass)

- **Server mode saved only the first change** of an unencrypted company to disk; later changes stayed in memory and were lost when the server stopped. Every change is now written (and flushed to disk).
- **Copy and paste in text fields** (`Ctrl+C`, `Ctrl+V`, `Ctrl+X`, `Ctrl+Z`) were blocked by the shortcut handler; they now work as in any program.
- **Sales returns** (Credit Note, Rejection In) brought goods back at the selling price, which raised the stock's average cost. They now come back at cost and show as reduced outwards, like TallyPrime's default.
- **Physical stock** in the Stock Item Vouchers report compared the count with the item's total in every godown instead of the godown counted, so the running quantity was wrong when stock sat in more than one godown.
- **Bank statement lines** stayed matched to a voucher after it was deleted, cancelled, made optional or changed to a different amount, so the BRS missed them. They are now released and can be matched again.
- `Ctrl+Enter` on a ledger or item list in voucher entry alters the highlighted entry (it needed the full name typed before). Units refuse more than 3 decimals when altered too; stock categories cannot be placed under themselves; a voucher type cannot be renamed to blank; GSTR-3B warns composition dealers (they file CMP-08 and GSTR-4).
- New keys: `Ctrl+Alt+I` inverts the selected lines in a report, `Shift+Enter` expands or collapses a line, `Alt+4` / `Ctrl+4` types the currency symbol.

## New in 1.0

| What | Keys |
| --- | --- |
| Migration from Tally | `Alt+G` → Migration Check: (1) import the Tally XML, (2) load Tally's Trial Balance export, (3) its Stock Summary export (XML or CSV). Each line shows Tally's figure next to LedgerKey's, with the difference. `F1` → `G` is the step-by-step guide |
| Languages | `Ctrl+K`: English, Hindi (full), and Gujarati, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi for the main screens (other text stays in English; translations need review by native speakers) |
| Dark mode, contrast | `Ctrl+Alt+D` dark mode; `F1` → `P` Preferences: high contrast, thick focus outline, error log, update check |
| Keymap | `F1` → `M`: `Enter` on a shortcut and press the new key; the old key takes the displaced action. `Alt+R` resets to the TallyPrime-parity default. `F1` → `C` prints the cheat sheet with your keys |
| Help | `Ctrl+F1` explains the current screen and lists its keys |
| Reports | `Ctrl+F` filters lines; `Space` selects a line, `Shift+Space` all, `Shift+↑/↓` extend, `Ctrl+Shift+Home/End` to the top/end, `Ctrl+Alt+I` inverts; `Ctrl+E` then exports only the selected lines. `Shift+Enter` expands or collapses a line. `Ctrl+J` exception reports |
| Vouchers | `Ctrl+I` more details (bank, TDS, e-invoice…); `Ctrl+T` marks a voucher post-dated; `Ctrl+Alt+C` / `Ctrl+Alt+V` copy and paste a field; `Ctrl+C` / `Ctrl+V` work in any text field; `Alt+4` / `Ctrl+4` types ₹ |
| Updates | `F1` → `U` asks GitHub for the latest release and opens the download page. Nothing is downloaded or installed by itself; back up first |
| Safety | Every save is flushed to disk and the previous version is kept as `.bak`; a file damaged by a power cut is restored from it when the company opens (the damaged copy is kept aside). Opt-in error log stays on your computer |

Performance (Node, `node test/perf.mjs`): at 1 lakh vouchers the company opens in 0.3 s, Trial Balance takes 27 ms, the dashboard 0.23 s and saving a voucher 21 ms (heap 207 MB). At 10 lakh vouchers (a 312 MB file) opening takes 4 s and the dashboard 2.1 s, so very large companies should be split by year (`Alt+Y` → `T`).

## New in 0.9

| What | Keys |
| --- | --- |
| TDS / TCS | `F11` → enable TDS or TCS, enter the TAN and the responsible person. In party ledgers: Is TDS deductable, deductee type, default nature of payment, lower-deduction certificate, PAN inoperative, non-resident. In expense ledgers: nature of payment. In vouchers `Alt+T` (or `Ctrl+F`) fills the deduction; in a Payment voucher `Alt+T` → Fill pending TDS, then the challan (BSR code, serial, date). `Alt+G` → TDS/TCS Deductions, Payable, Challans, Quarterly Statement (`F2` quarter, `F5` statement, `Ctrl+E` CSV for the return preparation utility, `Alt+F` mark filed), Nature of Payment, Short Deduction |
| Banking | Gateway → `N`: Bank Reconciliation (`Alt+I` import a CSV or MT940 statement, `Alt+M` auto match, `Enter` sets a bank date or matches/creates from a statement line), Cheque Register (`Alt+C` prints a cheque, CTS-2010 layout), Post-dated Cheques, Deposit Slip, e-Payments (`Space` select, `Alt+E` bulk NEFT/RTGS file, `Alt+A` payment advice), Banking Settings (UPI ID, QR on invoices). `Alt+B` in Payment/Receipt/Contra records cheque/DD/NEFT details |
| Sharing | `Ctrl+M` e-mails the current invoice or report as a PDF (set up SMTP in `Alt+M` → `S`; Gmail and Outlook need an app password); `Ctrl+Alt+W` opens WhatsApp with the invoice text and UPI link; `Alt+M` → Payment Reminders e-mails overdue debtors in bulk or opens WhatsApp per party; Share Log |
| Invoice template | `F12` on a printed invoice: header, terms, footer, signatory, up to 4 custom fields, extra logos (`Alt+L`), signature image (`Alt+S`), watermark text or image, company bank details |
| POS | Gateway → `O` (needs inventory): scan a barcode (item alias) or type an item, `3*name` for quantity; `Alt+Q`/`Alt+R`/`Alt+D` quantity, rate, discount; `Ctrl+A` payment split across cash, card and UPI with change; thermal receipt (80 or 58 mm) |
| Dashboard | Gateway → `G`: cash and bank, receivables ageing, payables, sales and purchases with a 6-month trend, profit, GST and TDS payable, stock, top overdue debtors; arrows and `Enter` drill down |
| SmartFind | `Alt+F`: ledgers, groups, items (name, alias, part no.), vouchers by number, reference, amount, cheque number or narration, GSTIN/PAN, and reports |

TDS/TCS rules used (checked 6 Dec 2026; confirm with your tax adviser): from 1 Apr 2026 the Income-tax Act 2025 applies (TDS s.393, TCS s.394, statements Form 140/143/144 instead of 26Q/27EQ/27Q, payment codes such as 1023/1024 contractors, 1027 professional fees); deposit by the 7th of the next month (March: 30 April); quarterly statements by 31 Jul / 31 Oct / 31 Jan / 31 May (TCS: the 15th); no PAN: the higher of the rate or 20% (5% for purchase of goods), TCS twice the rate or 5%, at most 20%; TCS on scrap, liquor and minerals 2% from 1 Apr 2026. LedgerKey prepares the statement data; the FVU file must be made with the government's utilities. Salary TDS (Form 138/24Q) needs payroll, which is not in this version.

## New in 0.8: online GST

No GST Suvidha Provider (GSP) is connected yet, so nothing goes to the real government systems. Choose how to work in **Alt+Z → O** (GST Online Settings):

- **Files:** export the JSON, upload it on the IRP / e-way bill portal / GST portal, then import the portal's response (IRNs, e-way bill numbers) or mark the return as filed with its ARN.
- **Test portal:** practise the whole flow inside the app. Its IRNs, QR codes and e-way bills are **not legally valid** and are marked so when printed.

| What | Keys |
| --- | --- |
| e-Invoice | `Alt+I` in voucher alteration; `Alt+Z` → `I` for the e-Invoice report (`Alt+G` all pending, `Ctrl+E` JSON, `Alt+M` import the IRP response). With the test portal the app offers to generate after saving. IRN, Ack No. and QR print on the invoice |
| e-Way Bill | `Alt+W` in voucher alteration; `Alt+Z` → `W` (`Alt+T` transport details, `Ctrl+E` bulk JSON, `Alt+M` import numbers) |
| Returns | In GSTR-1/GSTR-3B: `Alt+V` opens the GST portal, `Alt+J` uploads, `Alt+F` files (or marks as filed with the ARN) |
| GSTR-2B and IMS | `Alt+Z` → `R`: import the GSTR-2B JSON (`Alt+M`); rows show matched, mismatched, probable, only in 2B, only in books; `A` / `R` / `P` accept, reject or keep pending |
| MSME | In supplier ledgers: MSME type, Udyam no., activity, agreed credit days. `Alt+G` → MSME Payables (15 days, or the agreed period up to 45), `Alt+Y` year-end check |
| GSTR-9 | `Alt+G` → GSTR-9: tables 4–8, 17, 18 from the books; `Ctrl+E` draft JSON |
| Notifications | `Ctrl+Alt+N`: overdue and upcoming returns, pending e-invoices, expiring e-way bills, queued calls, MSME dues |

Rules used (checked 6 Dec 2026; confirm with your tax adviser): e-invoices older than 30 days are refused for AATO of ₹10 crore or more (from 1 Apr 2025); IRN cancellation within 24 hours; schema 1.2 with RCMDOM/RCMIMP self-invoices from 1 Jan 2027; e-way bill above ₹50,000 (intra-state limits differ by state, e.g. Bihar and Madhya Pradesh ₹1 lakh; Kerala gold ₹10 lakh intra-state from 20 Jan 2025); validity 200 km a day (20 km for over-dimensional cargo), extension from 8 hours before to 8 hours after expiry, capped at 360 days; documents older than 180 days refused; GSTR-3B Table 3 locked to GSTR-1/1A since July 2025; MSME payments within 15 days or the agreed period up to 45 days (s.43B(h) IT Act 1961 up to FY 2025-26, s.37(2)(g) IT Act 2025 from tax year 2026-27). Due dates can be extended by notification.

## New in 0.7

| What | Keys |
| --- | --- |
| Users and roles | `Alt+K` → `U` Security Control → Enable. Create users (`U`, then `Alt+C`) with a role: Owner, Accountant, Data Entry, Auditor or your own with allow/deny rules and a back-dated limit (`T`) |
| Log in / change user | Asked when a secured company opens; `Alt+K` → `R` changes user. Idle users are logged out (Password Policy) |
| Period lock | Security Control → `K`; an administrator overrides it with `O` (name, password, reason; 15 minutes) |
| Encryption | Security Control → `N`. AES-256. **There is no way to recover the data if the password is lost.** |
| Edit Log | `F11` → Enable Edit Log (it cannot be switched off). `Alt+G` → Edit Log: `Enter` shows old and new values, `Alt+F` filter, `Ctrl+D` deleted vouchers, `Alt+V` verify. `Alt+L` in voucher alteration shows that voucher's history |
| Split company | `Alt+Y` → `T`: two new companies at a financial-year start, balances and stock carried forward |
| Group company | `Alt+K` → `G`: pick member companies; reports show them together (read-only) |
| Server mode (LAN) | On the computer that keeps the data: `Alt+Y` → `V` → Run as Server. On the others: `Alt+Y` → `V` → Find Servers or Connect by Address. A voucher being altered by one user is locked for the others; reports refresh by themselves |
| Headless server | `LedgerKey-1.0.1-portable.exe --server --data "D:\LedgerKey\Data" --port 9050` |
| Hindi | `Ctrl+K` display language; `Ctrl+W` data-entry language (type phonetically: `raam` → राम, `bhaarat` → भारत) |

Amount fields accept arithmetic (`1200*3+500`). Date fields accept `1`, `1-4`, `1/4/26` or `1-Apr-2026`. In any list, type part of a name, use ↑ ↓ and press `Enter`; `Alt+C` creates a new master without leaving the screen.

## Develop

```
npm install
npm start                       # run the desktop app
npm test                        # 137 engine, inventory, GST, online GST, TDS, banking, sharing, migration, security, language, server and whole-year workflow tests (incl. 25-user load test)
npm run server -- --data DIR    # headless LAN server with Node
node test/e2e-v1.mjs URL        # keyboard-only UI tests in Chrome (serve renderer/ over http first); also e2e, e2e-extra, e2e-inventory, e2e-gst, e2e-security, e2e-gst-online, e2e-tds, e2e-banking, e2e-share, e2e-shortcuts
node test/e2e-crawl.mjs         # opens every screen, menu item and voucher type with a year of data, in English, dark mode, Hindi and Gujarati (~7 min)
node test/perf.mjs 100000       # performance at 1 lakh vouchers
node test/shortcut-coverage.mjs # writes docs/SHORTCUT-COVERAGE.md
xvfb-run node test/electron-smoke.mjs
npm run dist:win                # Windows portable exe in dist/
```

## Known limits

- **Not legally reviewed or certified.** No GST Suvidha Provider is connected, so e-invoices, e-way bills and returns go through files or the practice portal (not legally valid). TDS statements need the government's FVU utility.
- **Business items are open:** licensing and activation, code signing (the exe is unsigned), the website and support desk, pilots with real companies (Gate 2/3), the comparison with 50 real Tally files, and the legal sign-off on shortcut and screen parity.
- E-mail uses SMTP with a password or app password; Gmail/Microsoft sign-in (OAuth) needs an app registration that does not exist yet. On Windows the password is encrypted with the system key store. WhatsApp links carry text only (no attachments).
- Bank statements: CSV and MT940. Excel files must be saved as CSV first; PDF statements cannot be read.
- Shortcut coverage (docs/SHORTCUT-COVERAGE.md): 93% of the core list and 94% of all listed keys are implemented; Alt+4/Ctrl+4, Ctrl+B (basis of values), Alt+N (auto column), Ctrl+Alt+I and Shift+Enter (explode line) are not.
- The install is about 110 MB (the plan's target was under 80 MB; Electron alone is most of it). At 10 lakh vouchers opening takes about 4 s.
- Regional languages cover the main screens only; messages stay in English. Translations need review by native speakers.
- Not in this version: payroll (salary TDS), cost centres, multiple currencies, bill-wise allocation, GST advances and amendments, job work, automatic installing of updates, auto-update rollback, macOS/Linux installers.
- Server mode has been tested on one machine, not yet on a real office network; traffic between computers is not encrypted, so use it only on a trusted network.

Companies from earlier versions open in 1.0 unchanged: new features (security, Edit Log, TDS/TCS, banking) stay off until you switch them on.
