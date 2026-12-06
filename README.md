# LedgerKey 0.8.0 (beta)

Keyboard-first accounting with Tally-style screens and shortcuts. This beta covers PLAN.md v0.1–v0.8: companies, accounting masters, vouchers and reports, inventory, Sales/Purchase Orders and GST (GSTR-1, GSTR-3B, JSON export, tax invoices), and now multi-user server mode, users and roles, period lock, company encryption, the Edit Log, split and group companies, scheduled backups and Hindi, and online GST compliance: e-invoices, e-way bills, return upload and filing status, GSTR-2B reconciliation with IMS, GSTR-9, MSME payables and notifications.

Planning documents: [PLAN.md](docs/PLAN.md) and [TASKS.md](docs/TASKS.md). Notes for contributors and AI sessions: [CLAUDE.md](CLAUDE.md).

## Run on Windows

1. Double-click `LedgerKey-0.8.0-portable.exe`. Nothing is installed. The first start takes a few seconds while the app unpacks itself.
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
| Help | `F1` → `K` lists every shortcut |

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
| Headless server | `LedgerKey-0.8.0-portable.exe --server --data "D:\LedgerKey\Data" --port 9050` |
| Hindi | `Ctrl+K` display language; `Ctrl+W` data-entry language (type phonetically: `raam` → राम, `bhaarat` → भारत) |

Amount fields accept arithmetic (`1200*3+500`). Date fields accept `1`, `1-4`, `1/4/26` or `1-Apr-2026`. In any list, type part of a name, use ↑ ↓ and press `Enter`; `Alt+C` creates a new master without leaving the screen.

## Develop

```
npm install
npm start                       # run the desktop app
npm test                        # engine, inventory, GST, online GST, security, language and server tests (incl. 25-user load test)
npm run server -- --data DIR    # headless LAN server with Node
node test/e2e-gst-online.mjs URL  # keyboard-only UI tests in Chrome (serve renderer/ over http first); also e2e, e2e-extra, e2e-inventory, e2e-gst, e2e-security
xvfb-run node test/electron-smoke.mjs
npm run dist:win                # Windows portable exe in dist/
```

## Not in this beta

Gate 2 (comparing 20 real Tally companies to the paisa), the legal parity review and a GSP connection for live e-invoicing are not done. Also missing: TDS, payroll, GST advances and amendments, job work orders, bill-wise details, cost centres, multiple currencies, e-mail/WhatsApp sharing and online services. Server mode has been tested on one machine, not yet on a real office network; traffic between computers is not encrypted, so use it only on a trusted network. Messages and error texts are still in English when Hindi is selected. See docs/TASKS.md for the full status.

Older companies open in 0.7 unchanged: security, encryption and the Edit Log stay off until you switch them on.
