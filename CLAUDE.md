# CLAUDE.md — LedgerKey

Keyboard-first accounting app that copies TallyPrime's screens and shortcuts. Electron desktop app, plain JavaScript, no build step for the UI. Current build: **1.0.1** (PLAN.md v0.1–v1.0 plus the full test pass; business items such as licensing, signing, pilots and legal review are open). The roadmap is `docs/PLAN.md`; task status (256 tasks, done / partial / not started) is `docs/TASKS.md`. Update TASKS.md whenever a task changes state.

## Map

```
main.js            Electron main: window, company files (.lkc) in the data path (crash-safe: fsync + .bak, recovery on open),
                   dialogs, PDF, scheduled backups, data path, run-as-server, discovery, headless mode (--server),
                   SMTP e-mail via nodemailer (password in safeStorage), share links (wa.me/mailto), update check, opt-in error log
preload.js         window.lkHost bridge (every IPC call the renderer may make)
server/lk-server.js  LAN server: same engine, WebSocket change log, voucher locks, UDP discovery (9051), CLI
renderer/          everything the user sees; classic <script>s sharing one global scope, ORDER MATTERS (index.html):
  core.js          engine: Books class, groups/ledgers/voucher types/vouchers, balances, reports, Tally XML import
  inventory.js     extends Books.prototype: units, stock groups, godowns, items, costing, stock reports, orders
  gst.js           extends Books.prototype: GST rules, tax computation, GSTR-1/3B, JSON, invoice data
  gst-online.js    extends Books.prototype: e-invoice (INV-01) and e-way bill JSON/rules, IRN/EWB records and voucher guards,
                   GstGateway (call log, offline queue, retries), TestPortal (practice IRP/EWB/GST portal), filings, due dates,
                   notifications, GSTR-2B reconciliation + IMS, MSME payables, GSTR-9. RULES at the top: dated, researched rules
  tds.js           extends Books.prototype: TDS/TCS natures (1961 sections + 2025 payment codes, switch 1-Apr-2026), ledger fields,
                   tdsCompute/tdsSnapshot (thresholds, catch-up, no-PAN, LDC), tdsAutoFill, challans, payable, quarterly statement CSV
  banking.js       extends Books.prototype: bank dates, statement parsing (CSV, MT940), import, auto-match, BRS, cheque register,
                   PDC, deposit slip, payment advice, bulk payment CSV, cheque data (CTS-2010), UPI links
  share.js         extends Books.prototype: invoice template settings (printConfig), FIFO ageing (ageingOf), reminders, share log,
                   dashboard figures, smartFind, POS sales (posSale)
  migration.js     parseTallyReport (Tally Trial Balance / Stock Summary XML or CSV), migrationCompareTb/Stock
  security.js      extends Books.prototype: users/roles/rules, period lock, passwords, encryption, Edit Log
                   (wraps every data-changing method), split company, consolidation (group companies)
  remote.js        RemoteClient: server-mode client (also used by Node tests)
  i18n.js          Hindi dictionary, DOM translation observer, phonetic transliteration (Ctrl+K / Ctrl+W)
  i18n-regional.js 8 regional languages for the main screens (KEYS array + one array per language, same order)
  store.js         Store: desktop bridge or browser localStorage fallback (used by browser tests)
  ui-base.js       h() DOM helper, keys, Toast, Dialog, pick(), Calc, TopMenu, App (stack of screens), global keys
  ui-forms.js      MenuScreen, FormScreen, GridScreen
  ui-reports.js    ReportScreen + Reports.* + shortcut list (SHORTCUTS)
  ui-voucher.js    VoucherScreen
  ui-screens.js    Start/Gateway, masters forms, menus (Menus['Alt+K'] …), Go To, Actions, boot()
  ui-inventory.js, ui-gst.js, ui-security.js, ui-gst-online.js, ui-tds.js, ui-banking.js, ui-share.js, ui-v1.js
                   feature screens; they extend menus, Go To, Actions, GLOBAL_KEYS, VoucherScreen (Alt+L, Alt+I, Alt+W, Alt+T,
                   Alt+B, Ctrl+T, Ctrl+F), InvoicePrintScreen (IRN + QR, UPI QR, template v2) and ReportScreen (Space/Ctrl+F in ui-v1).
                   ui-v1.js: Keymap (translate() runs first in the keydown handler), Prefs (dark mode), ScreenHelp (Ctrl+F1),
                   Migration Check, A11y, Updates
  vendor/qrcode.js qrcode-generator 1.4.4 (MIT, Kazuhiko Arase) for the e-invoice QR code
test/              node --test unit tests; Playwright e2e (*.mjs); electron-smoke.mjs
build/build-win.mjs  Windows portable exe (electron-builder dir → resedit icon/version → portable)
```

Engine files (`core`, `inventory`, `gst`, `gst-online`, `security`, `remote`, `i18n`) have no DOM access and load in Node with `require`. UI files are browser-only.

## Rules that keep the app correct

- **Money is integer paise**, signed: + Debit, − Credit. **Quantities are milli-units** (`LK.QTY_UNIT = 1000`). **GST rates are basis points** (1800 = 18%). Dates are ISO strings `YYYY-MM-DD`.
- **Change data only through Books methods**, never by assigning to `books.d…` from UI code. Every data-changing method must be listed in `AUDITED` (security.js) or `MUTATORS`. Otherwise it is missing from the Edit Log, skips permission checks, and **does not replicate in server mode**.
- **Changes must be deterministic.** Use `this.nowISO()` (never `new Date()`) and `this.nextId()`. In server mode each client replays the same call with the same clock and user and must get byte-identical data (the tests compare SHA-256 of the whole company). Anything random (password salts) belongs in `SERVER_ONLY` in remote.js and lk-server.js.
- Throw `LedgerError` with a message a user can act on; the UI shows it as is.
- New company fields need a migration in `migrate()` (core.js) and a bump of `data.version` (now 3).
- After a change, UI code calls `App.persist()`. It handles encryption (`entry.vk`), group companies (no save) and server mode (waits for the server).
- Keyboard: `Ctrl+A` = Accept everywhere (never use it to select text). Dispatch order: overlay → calculator → screen.onKey → right-bar/bottom buttons → GLOBAL_KEYS → Escape. Check the key is free on that screen before adding it (`grep "key: '"`).
- Report screens are permission-checked in `App.push` via `Security.reportTargets(title)`; give new reports a title that maps there.
- New interface text: add the Hindi string to `HI` in i18n.js. Text inside `[data-notr]` is never translated; inputs are never translated.
- GST rules change by notification. Put limits and dates in a dated `RULES` object (gst.js, gst-online.js), not inline, and search for the current rule before changing one. Online actions go through `GstGateway` so every call is logged and network failures are queued; providers implement `call(kind, payload, ctx)`. A real GSP adapter would be a new provider; until one exists, say plainly that the test portal is not legally valid.
- A voucher with an active IRN or e-way bill only accepts narration changes, and cannot be deleted or cancelled until the IRN / e-way bill is cancelled (`gst-online.js` guards).
- Anything that walks every voucher per party/ledger must do it in one pass (see `ageingOf`, `dashboard`): `perf.mjs` catches O(parties × vouchers) code.
- TDS/TCS: snapshots (`v.tds`) are stored at save and refreshed for the party's later vouchers (yearly limits); rules live in `RULES`/`NATURES` in tds.js.
- `pos` on a voucher is the GST place of supply; POS payments are `posPay`.
- Main-process file writes go through `writeAtomic(file, text, { backup: true })`; reads of company files through `readCompany()`. The LAN server saves through `persist(co)` → `writeLoop` (coalesced, fsync); never set `co.writing` from code that may finish synchronously.
- Stock: sales returns (Credit Note, Rejection In) come back at the current cost and count as reduced outwards; godown transfers move quantity, not cost.
- Banking: statement lines are released when their voucher is deleted, cancelled, made optional or no longer carries that amount (wrappers at the end of banking.js).
- The keydown handler leaves Ctrl+C/V/X/Z/Y to the browser when the focus is in an editable field; don't bind those keys on screens with inputs.
- The Edit Log, once on, cannot be switched off (`setFeatures` throws). Entries are hash-chained: `sealLog()` before saving, `verifyEditLog()` to check.

## Tests (run all before a build)

```
npm test                                   # 137 unit tests incl. 25-user server load test and a whole business year
                                           # entered by two users on a server, compared byte for byte (~27 s)
cd renderer && python3 -m http.server 8765 &   # then, from the root:
for f in e2e e2e-extra e2e-inventory e2e-gst e2e-security e2e-gst-online e2e-tds e2e-banking e2e-share e2e-v1 e2e-shortcuts; do node test/$f.mjs; done   # 514 keyboard-only checks
node test/e2e-crawl.mjs                    # ~1,400 checks: every Go To entry, menu item and voucher type, drill-down, in English/dark/Hindi/Gujarati (~7 min)
xvfb-run -a node test/electron-smoke.mjs   # 35 checks against the real Electron app (incl. power-cut recovery, mail settings)
node test/perf.mjs 100000                  # timings at 1 lakh vouchers (exit 1 if a target is missed); 1000000 needs --max-old-space-size=12000
node test/shortcut-coverage.mjs            # writes docs/SHORTCUT-COVERAGE.md from PLAN.md's "Shortcuts delivered" lists
```

`test/fixtures/year.js` is a whole business year (inventory, orders, GST, TDS, banking, POS) as steps that look everything up by name; `workflow.test.js` runs it locally and through the server, the crawl and `e2e-shortcuts.mjs` load it into the browser with `page.evaluate` (the page's CSP blocks `addScriptTag`). The `*-full.test.js` files are the exhaustive per-module suites; add a case there when you fix a bug.

e2e tests import Playwright from `/opt/npm-tools/node_modules/playwright` and use Chrome at `/usr/bin/google-chrome` (adjust on another machine). They clear localStorage and drive the app by keys. Screenshots go to `/tmp/lk-shots`. `test/core.test.js` expects core-only Tally import behaviour, so run it on its own (that is what `npm test` does).

## Build and release

`node build/build-win.mjs` → `dist/LedgerKey-<version>-portable.exe` (~110 MB, unsigned, portable only; NSIS needs Wine). Runtime dependencies: `ws`, `nodemailer` (main process only). Bump the version in `package.json`, `LK.APP_VERSION` (core.js), `store.js` browser `info()` and the title bar in `index.html`. The exe is over GitHub's 100 MB file limit: never commit it. Attach it to a GitHub Release from the website, or use Git LFS.

## Git and GitHub

Repo: `MeetCoding/ledger-key`, branch `main`. `.gitignore` covers `node_modules/`, `dist/`, `*.7z`. Claude sessions so far could push branches but not tags or releases (HTTP 403); don't work around that, tell the user. `releases/` on GitHub holds the 0.6.0 exe in Git LFS (the user's request); don't add more exes without asking, since each uses ~110 MB of the free 1 GB LFS quota.

## Graphify (code graph)

The Graphify connector indexes `MeetCoding/ledger-key` (enabled at app.graphify.com → Repositories; pushes to `main` re-index it) and answers structural questions: definitions, callers, change impact, tests. Use `graphify_find`, `graphify_callers`, `graphify_impact` before wide refactors (for example, changing a Books method used by the server and the UI), and check the result's `commitSha` against `git rev-parse HEAD`. If the repo is not indexed yet, use grep.

## Adding the next version (checklist)

1. Read the version's section in `docs/PLAN.md` and its tasks in `docs/TASKS.md`.
2. Engine first, in a new `renderer/<feature>.js` extending `LK.Books.prototype`, with `test/<feature>.test.js`; add it to `npm test`, `index.html` (after its dependencies) and `server/lk-server.js` requires.
3. Register data-changing methods in `AUDITED`/`MUTATORS`; keep them deterministic.
4. Screens in `renderer/ui-<feature>.js`; menus via `Menus[...]`, `GoTo.items`; shortcuts in `SHORTCUTS`; Hindi strings in i18n.js.
5. Keyboard e2e test `test/e2e-<feature>.mjs`; extend `electron-smoke.mjs` for anything touching main.js.
6. Run every test, build the exe, update README, TASKS.md status table and this file.
