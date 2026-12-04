# Expense Manager

Expense Manager is a local-first personal finance app for INR. It uses React, TypeScript, Vite, and IndexedDB. The ledger runs in the browser without a backend or a sign-in.

## Features

| Area | What you can do |
| --- | --- |
| Dashboard and transaction history | See income, your spending, and the total balance across active accounts. Browse recent activity or open **All transactions** for a full history. Search, sort, and filter by date, type, category, account, payment method, or split status where available. |
| Transactions and accounts | Record expenses, income, and transfers. Create categories and subcategories from the transaction form. Manage opening balances, set a default account, archive accounts, and attach receipts. |
| Monthly summary and budgets | Compare monthly totals, review category and daily spending charts, and track overall and category budgets. Split expenses count your own share toward spending and budgets. |
| Goals and recurring entries | Set savings targets, contribute or withdraw funds, and add to a goal directly from **Add transaction**. Schedule recurring income and expenses daily, weekly, monthly, or yearly. Missed entries are generated when the app runs. |
| People, loans, and splits | Track money lent and borrowed, repayments, and overdue amounts. Split expenses and record settlements. Goal movements, loans, repayments, and settlements also appear in transaction history. Deleting an entry updates its related balance or progress. |
| Backups and exports | Export a full ZIP with receipts, a JSON backup with the ledger records, or a CSV of transaction history. Restore by merging or replacing. Browsers with folder access can maintain an automatic backup and up to five dated copies. |

## Run locally

Install Node.js 24, then run these commands from the repository root on Windows:

```powershell
cd web
npm.cmd ci
npm.cmd run dev
```

Open [Expense Manager](http://127.0.0.1:5173). Keep using the same address and browser profile to access the same ledger.

## Keep financial data out of Git

The live ledger and its attachments are stored in IndexedDB inside your browser profile, outside the checkout during normal use. Backups and exports are separate files that can contain financial records and receipts.

- Choose a backup folder outside the checkout, or use the ignored `.local-data/` directory for private files stored inside it. Keep renamed JSON backups, receipts, and copied browser profiles in that directory or outside the checkout.
- The root `.gitignore` excludes the app's generated backup names and folders, ZIP and CSV exports, local database files, and common browser-storage directories.
- Review staged files with `git diff --cached --name-only` before committing. Ignore rules apply to untracked files. Any private files already tracked or committed require separate removal.

## Test and build

Run from `web/`:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

The production build goes to `web/dist/`. See the [web development guide](web/README.md) for browser acceptance checks and restore instructions.
