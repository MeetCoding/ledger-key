# LedgerKey 0.5.0 (preview)

Keyboard-first accounting with Tally-style screens and shortcuts. This preview covers the core of PLAN.md v0.1–v0.5: companies, accounting masters, accounting vouchers and reports, and inventory (stock items, godowns, batches, price lists, bill of materials, inventory vouchers, costing and stock reports).

## Run on Windows

1. Double-click `LedgerKey-0.5.0-portable.exe`. Nothing is installed. The first start takes a few seconds while the app unpacks itself.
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
| Help | `F1` → `K` lists every shortcut |

Amount fields accept arithmetic (`1200*3+500`). Date fields accept `1`, `1-4`, `1/4/26` or `1-Apr-2026`. In any list, type part of a name, use ↑ ↓ and press `Enter`; `Alt+C` creates a new master without leaving the screen.

## Develop

```
npm install
npm start                 # run the desktop app
npm test                  # engine and inventory unit tests
node test/e2e.mjs URL     # keyboard-only UI test in Chrome (serve renderer/ over http first)
npm run dist:win          # Windows portable exe in dist/
```

## Not in this preview

GST, TDS, payroll, bill-wise details, cost centres, multiple currencies, report filters and extra columns, Cash/Funds Flow, several godown/batch allocations on one voucher line, e-mail/WhatsApp sharing, online services, multi-user server mode. See TASKS.md for the full status.

Companies created with 0.4 open in 0.5 with inventory switched off; press `F11` and set "Maintain inventory" to Yes to use it.
