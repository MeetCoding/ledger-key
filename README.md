# LedgerKey 0.6.0 (preview)

Keyboard-first accounting with Tally-style screens and shortcuts. This preview covers the core of PLAN.md v0.1–v0.6: companies, accounting masters, vouchers and reports, inventory (stock items, godowns, batches, price lists, bill of materials, inventory vouchers, costing and stock reports), Sales/Purchase Orders and GST (tax on invoices, GSTR-1, GSTR-3B, JSON export, tax invoice printing).

Download the Windows exe from the [Releases](../../releases) page. Planning documents: [PLAN.md](docs/PLAN.md) and [TASKS.md](docs/TASKS.md).

## Run on Windows

1. Double-click `LedgerKey-0.6.0-portable.exe`. Nothing is installed. The first start takes a few seconds while the app unpacks itself.
2. The exe is not code-signed, so Windows SmartScreen may warn you. Choose **More info → Run anyway**.
3. Company data is saved in `Documents\LedgerKey\Data` (one `.lkc` file per company). Back up with **Alt+Y → B**.

## First steps

| Step | Keys |
| --- | --- |
| Create a company | `C` on the start screen, type the name, `Ctrl+A` |
| Set the current date | `F2` at the Gateway, e.g. `1-4` |
| Create ledgers | `C` → `L`; type part of a group name in **Under**; `Ctrl+A` saves |
| Enter vouchers | `V`, then `F4` Contra · `F5` Payment · `F6` Receipt · `F7` Journal · `F8` Sales · `F9` Purchase · `Alt+F5` Debit Note · `Alt+F6` Credit Note |
| Reports | `B` Balance Sheet · `P` Profit & Loss · `K` Day Book · `D` → `T` Trial Balance · `Alt+G` Go To anything |
| Inventory | `F11` → Maintain inventory (on for new companies); create units, stock items and godowns from `C`; Sales/Purchase open as Item Invoice once items exist |
| Inventory vouchers | `Alt+F7` Stock Journal · `Ctrl+F7` Physical Stock · `Alt+F8` Delivery Note · `Alt+F9` Receipt Note · `Ctrl+F5`/`Ctrl+F6` Rejections · `Alt+S` Stock Query |
| Stock reports | `S` Stock Summary at the Gateway; `D` → `I` Inventory Books, `D` → `Y` Statements of Inventory |
| Orders | `F11` → Enable order processing; `Ctrl+F8` Sales Order · `Ctrl+F9` Purchase Order; pick them in **Order No(s).** on invoices and notes; `D` → `Y` → Orders Outstanding |
| GST | `F11` → Enable GST opens **GST Details** (GSTIN, LUT, tax ledgers); set rates on stock items, GST Classifications (`C` → `C`) or sales ledgers; tax lines fill themselves in invoices; `Ctrl+O` Tax Analysis |
| GST returns | `Alt+G` → GSTR-1 / GSTR-3B; `F5` Nature View; `Ctrl+E` saves the JSON; `Alt+R` recomputes after master changes |
| Printing | `Alt+P` in voucher alteration opens the tax invoice; `F12` copies, logo, declaration; `Ctrl+E` PDF; F11 "Print voucher after saving" |
| Help | `F1` → `K` lists every shortcut |

Amount fields accept arithmetic (`1200*3+500`). Date fields accept `1`, `1-4`, `1/4/26` or `1-Apr-2026`. In any list, type part of a name, use ↑ ↓ and press `Enter`; `Alt+C` creates a new master without leaving the screen.

## Develop

```
npm install
npm start                 # run the desktop app
npm test                  # engine, inventory and GST unit tests
node test/e2e.mjs URL     # keyboard-only UI test in Chrome (serve renderer/ over http first)
npm run dist:win          # Windows portable exe in dist/
```

## Not in this preview

TDS, payroll, e-invoice and e-way bill, GST advances and amendments, job work orders, bill-wise details, cost centres, multiple currencies, report filters and extra columns, Cash/Funds Flow, several godown/batch allocations on one voucher line, e-mail/WhatsApp sharing, online services, multi-user server mode. See docs/TASKS.md for the full status. The GST JSON follows the GST offline tool layout but has not yet been validated in that tool; check it there before filing.

Companies created with 0.4 open in 0.5 with inventory switched off; press `F11` and set "Maintain inventory" to Yes to use it.

Companies from 0.5 open in 0.6 with GST and order processing off; turn them on in `F11`.
