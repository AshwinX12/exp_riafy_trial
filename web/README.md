# Expense Manager

A local-first expense ledger for INR. It runs in your browser with IndexedDB and starts with Cash, Bank, and editable categories.

See the [project README](../README.md) for the feature overview and guidance on keeping ledger data out of Git.

## Run on Windows

From this folder, using Node.js 24:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open **http://127.0.0.1:5173**. Vite binds to IPv4 loopback on the fixed port 5173. Keep using this address so the browser opens the same ledger. On the build machine, another service responds to `localhost:5173` over IPv6.

## Back up and restore

- In **Settings**, export a full ZIP to include attachments. JSON restores records without attachment files. CSV exports transaction rows for spreadsheets.
- In Chrome or Edge, choose a dedicated backup folder in **Settings**. The app writes the latest backup and up to five dated copies. It keeps attachments for dated copies in `attachment-history/` when they are no longer in the current ledger.
- To restore after clearing browser data, choose **Restore from a backup** on the empty Dashboard. Pick a ZIP or the backup folder, then choose Merge or Replace. After a folder restore, link the folder again to resume automatic backups.
- Merge keeps the newest record by ID and checks unique names and all resulting references. Replace downloads a safety ZIP first.

## Verify

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

The production bundle is written to `dist/`. When hosting it, route app URLs to `index.html` so direct links open correctly.

For browser acceptance checks, leave Vite running and run the following in another terminal:

```powershell
node node_modules/playwright-core/cli.js install firefox
node tests/browser.mjs
```

The browser script uses Chrome at its standard Windows install path. Set `CHROME_PATH` if Chrome is installed elsewhere. It runs in isolated profiles and substitutes an origin-private test directory for the native backup-folder picker.
