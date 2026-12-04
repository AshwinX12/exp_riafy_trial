# Expense Manager — Web Build Spec (v1, final)

A local-first web version of the Android Expense Manager. Runs on this machine with `npm run dev`; no backend, no database server, no Docker. Data lives in the browser's IndexedDB, protected by automatic folder backups and export/import.

## 1. Decisions (confirmed)

| Topic | Decision |
|---|---|
| Stack | Vite + React + TypeScript, IndexedDB via Dexie |
| Scope | Your core 5 features (add, list, edit/delete, monthly summary, filters) **plus** income & account transfers, accounts & payment method, subcategories, full-field search, sorting, budgets, recurring, goals, attachments, lending/borrowing, split expenses |
| Data safety | `persist()` + automatic backup to a chosen folder (File System Access API) + manual export/import (Replace/Merge) |
| Android data | Fresh start. No import from the Android app. Separate app. |
| Currency | INR (₹) only, formatted with `Intl.NumberFormat('en-IN')` |
| Location | `web/` folder at the repo root, sibling to `exp trial/` (the Android project, untouched) |

## 2. Android audit (why this is a new build, not a port)

The existing app is native Android (Kotlin, Compose, Room + SQLCipher, Hilt, WorkManager). None of it runs in a browser, so the web app is a rewrite that reuses the *behaviour*, not the code.

| Capability | Android today | Web build |
|---|---|---|
| Title field | **Missing.** Only optional "Merchant / Payee" | Required `title` field |
| Amount in ₹ | Yes | Yes |
| Category / subcategory | Yes | Yes |
| Date + time, default now | Yes | Yes |
| Optional long note | Yes | Yes |
| Income | Yes | Yes |
| Account-to-account transfer | **No** (its "transfers" are to goals and debts only) | **New** |
| Accounts + payment method | Yes | Yes |
| List, edit, delete, sort | Yes | Yes (+ sort by title) |
| Monthly summary | Home totals + Reports | Summary page (income, expense, net) |
| Filter by category / date range | Yes | Yes (+ type, account, payment method, split status) |
| Search | note/merchant/category/amount, **not title** | title, note, category, subcategory, account, people, amount |
| Budgets | Weekly or monthly | **Monthly only** |
| Recurring | Daily/weekly/monthly/yearly/custom | Daily/weekly/monthly/yearly (no custom) |
| Goals | Contributions come out of an account | Same (account balance drops; withdrawals return it) |
| Attachments | Yes | Yes (stored in IndexedDB) |
| Lending / borrowing | Person, amount, lent/borrowed, partial repayments | Yes, plus due dates, write-off, People page |
| Split expenses | Per-person shares + settled flag (not used in Android's totals) | Yes, equal/custom, settle into an account, counted in summary as *my share* |

Deliberately left out of v1: reminders/notifications, tags, saved filters, quick-add shortcuts, a standalone Reports page, widget, app lock, PDF export, multi-currency, weekly/custom budgets and custom recurrence, splits on recurring rules.

## 3. Setup (this machine: Node 24)

```powershell
cd C:\Users\ashwi\OneDrive\Desktop\exp_trial_fixed
npm create vite@latest web -- --template react-ts
cd web
npm install
npm install dexie dexie-react-hooks react-router-dom date-fns recharts fflate
npm install -D vitest fake-indexeddb @testing-library/react @testing-library/jest-dom jsdom
npm run dev -- --port 5173 --strictPort   # http://localhost:5173
```
Add to `package.json` scripts: `"test": "vitest run"`, `"typecheck": "tsc -b --noEmit"`.

## 4. Data model (Dexie)

**Conventions**
- **Money is stored as integer paise** (`₹250.00` → `25000`), never floats. Parse user input from the string (not via `parseFloat`), accept Indian grouping (`1,25,000.50`), at most 2 decimals, and cap at ₹99,99,99,999.99. `amount` fields are always positive; the record type decides the direction.
- **Every record has a client-generated UUID string `id`** (`crypto.randomUUID()`), `createdAt` and `updatedAt`. There are no auto-increment ids; this is what makes Merge imports and backups safe across databases.
- Dates and times are ISO local strings with **no timezone conversion** (`"2026-12-04T14:30"`, dates `"2026-12-04"`).
- IndexedDB cannot index booleans or `null`, so no boolean field is indexed (small tables are filtered in memory) and "no category" is represented by a string.

```ts
interface Base { id: string; createdAt: string; updatedAt: string; }

type TxType = 'expense' | 'income' | 'transfer';
type PaymentMethod = 'cash' | 'upi' | 'debit_card' | 'credit_card' | 'netbanking' | 'wallet' | 'cheque' | 'other';

interface Transaction extends Base {
  type: TxType;
  title: string;               // required, 1-80 chars, e.g. "Coffee at Starbucks"
  amount: number;              // paise, > 0
  occurredAt: string;          // "2026-12-04T14:30"; defaults to now
  categoryId?: string;         // required for expense/income, absent for transfer
  subcategoryId?: string;      // optional, must belong to categoryId
  accountId: string;           // account money leaves (expense/transfer) or enters (income)
  toAccountId?: string;        // transfers only, must differ from accountId
  paymentMethod?: PaymentMethod; // expense/income only
  note?: string;               // optional, up to 2000 chars
  recurringRuleId?: string;
}

interface Category extends Base { name: string; color: string; kind: 'expense' | 'income'; }
interface Subcategory extends Base { categoryId: string; name: string; }

interface Account extends Base {
  name: string;
  kind: 'cash' | 'bank' | 'credit_card' | 'wallet' | 'upi' | 'other';
  openingBalance: number;      // paise, may be negative (e.g. credit card)
  color: string;
  isDefault: boolean;
  archived: boolean;
}

interface Budget extends Base {
  categoryId: string;          // category id, or the literal 'overall' for the overall budget
  limit: number;               // paise per calendar month; one budget per categoryId
}

interface RecurringRule extends Base {
  type: 'expense' | 'income';
  title: string; amount: number;
  categoryId: string; subcategoryId?: string; accountId: string;
  paymentMethod?: PaymentMethod; note?: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  startDate: string; endDate?: string;
  lastGeneratedOn?: string;
  active: boolean;
}

interface Goal extends Base {
  name: string; targetAmount: number;   // paise
  targetDate?: string; color: string;
  completedAt?: string; archived: boolean;
}
interface GoalContribution extends Base {
  goalId: string;
  accountId: string;           // the account the money leaves (add) or returns to (withdraw)
  amount: number;              // paise, > 0
  kind: 'add' | 'withdraw';
  date: string; note?: string;
}

interface Attachment extends Base {
  transactionId: string;
  name: string; mimeType: string; size: number;
  blob: Blob;                  // stored directly in IndexedDB
}

// People are shared by loans and splits so one person has one running balance.
interface Person extends Base { name: string; nameLower: string; archived: boolean; }  // nameLower is unique

interface Loan extends Base {
  personId: string;
  direction: 'lent' | 'borrowed';   // lent = I gave money; borrowed = I received money
  amount: number;                   // paise, > 0
  date: string;                     // date the money moved
  dueDate?: string;
  accountId: string;                // account the money left (lent) or entered (borrowed)
  writtenOff: number;               // paise forgiven without money moving; default 0
  note?: string;
}
interface LoanPayment extends Base {
  loanId: string;
  amount: number;                   // paise, > 0, <= outstanding
  date: string;
  accountId: string;                // lent: money comes in here; borrowed: money goes out from here
  note?: string;
}

// A split lives on an expense transaction. Others' shares only; my share is derived.
interface SplitShare extends Base {
  transactionId: string; personId: string;
  share: number;                    // paise, > 0
  settledAt?: string;               // set when the person has paid me back
  settledAccountId?: string;        // account that received the money
}
```

**Dexie schema** (primary key first; booleans and nulls are not indexed):
```
transactions:      'id, type, occurredAt, categoryId, subcategoryId, accountId, toAccountId, recurringRuleId'
categories:        'id, kind, &[kind+name]'
subcategories:     'id, categoryId, &[categoryId+name]'
accounts:          'id'
budgets:           'id, &categoryId'
recurring:         'id'
goals:             'id'
goalContributions: 'id, goalId, accountId'
attachments:       'id, transactionId'
people:            'id, &nameLower'
loans:             'id, personId, direction, accountId, dueDate'
loanPayments:      'id, loanId, accountId'
splitShares:       'id, transactionId, personId'
meta:              'key'            // settings and the backup-folder handle; never exported
```
Filtering, searching and totals run **in memory over the loaded transactions** (comfortable up to tens of thousands of rows); indexes serve date-range and per-account queries.

**Derived values (never stored)**
- **Account balance** = `openingBalance`
  + income − expense + transfers in − transfers out
  − goal contributions added + goal withdrawals
  − loans lent + loans borrowed + repayments received (lent loans) − repayments paid (borrowed loans)
  + split settlements received.
  Goal contributions, loans, repayments and settlements move balances **without creating income or expense**, so they never distort spending or income totals.
- **Net worth** = sum of non-archived account balances. The Accounts page also shows *Saved in goals* and *Owed to me / I owe* separately.
- **Goal saved** = adds − withdrawals; progress = saved ÷ `targetAmount`.
- **Loan outstanding** = `amount` − repayments − `writtenOff`; status `pending` (nothing repaid), `partial`, or `settled` (outstanding 0); `overdue` = past `dueDate` with outstanding > 0.
- **My share of a split** = transaction `amount` − sum of others' shares (never negative).
- **Per-person net** = outstanding lent + unsettled split shares − outstanding borrowed (positive = they owe me).

**Seeds on first run**
- Expense categories: Food, Transport, Shopping, Bills, Health, Entertainment, Groceries, Other. Income categories: Salary, Freelance, Interest, Gifts, Other income.
- Accounts: "Cash" (default), "Bank".
- Example subcategories (Food → Restaurants, Coffee; Transport → Fuel, Cab), all editable.
- "Other" and "Other income" cannot be deleted (they receive reassigned transactions).

**Deletion and integrity rules** (all run inside a single Dexie transaction)
- **Category:** its transactions and recurring rules move to "Other" (same kind); its subcategories are deleted and affected `subcategoryId`s cleared; its budget is deleted.
- **Subcategory:** its transactions keep the category, `subcategoryId` is cleared.
- **Account:** cannot be deleted if anything references it (transactions, goal contributions, loans, repayments, settlements); **archive instead**. Archived accounts are hidden from pickers but keep history. Archiving shows a warning if the balance ≠ 0. The default account cannot be archived until another is made default; there is always at least one active account.
- **Transaction:** its attachments and split shares are deleted with it; if any shares were settled, the confirmation warns that those receipts leave the account balance too.
- **Goal:** deleting removes its contributions (balances return to the accounts, as the confirmation states).
- **Person:** cannot be deleted while referenced by a loan or split share; archive instead (hidden from pickers). Renaming is allowed; names are unique ignoring case.
- **Loan:** deleting removes its payments (the confirmation states the balance effect).
- Deletes are **not propagated by Merge imports** (Merge only adds and updates).

## 5. Features and acceptance criteria

### 1. Add transaction
- A segmented control picks **Expense | Income | Transfer** (default Expense).
- Fields: **Title** (required), **Amount** (₹ prefix, up to 2 decimals, > 0), **Category** (filtered by kind, "add new" inline), **Subcategory** (optional), **Account** (default preselected), **Payment method** (expense/income), **Date & time** (`datetime-local`, defaults to now), **Note** (textarea, optional), **Attachments** (feature 10), and for expenses a **Split** toggle (feature 12).
- Transfer shows **From account** and **To account** instead of category and payment method; they must differ.
- Inline validation; Save disabled until valid; double-submit protected.
- Accept: add "Coffee at Starbucks / ₹250 / Food → Coffee / Cash / UPI": it appears at the top of the list as `₹250.00` and Cash drops by ₹250.

### 2. List all transactions
- Grouped by day with a day net subtotal when sorted by date; flat otherwise. Row: title, category (+ subcategory) chip, account, time, signed amount (expense red, income green, transfer neutral), truncated note, paperclip if attachments. Split expenses show the full amount with a "your share ₹X · N unsettled" badge.
- **Sorting:** Date (newest/oldest), Amount (high/low), Category (A-Z), Title (A-Z). Default newest first; persisted in the URL.
- Empty state with an "Add transaction" prompt.
- Accept: 500 seeded rows scroll smoothly (virtualize if needed).

### 3. Edit / delete
- Row click opens the same form pre-filled; saving updates `updatedAt`. Changing the type clears fields that no longer apply.
- Delete asks for confirmation, then shows an **Undo** toast for 5 seconds; undo restores the transaction, its attachments, and its split shares.
- Accept: edits and deletes immediately update the list, balances, summary, and budgets.

### 4. Monthly summary
- Month picker (prev/next, default current month).
- Shows: **income, expenses, net**, expense count, **daily average** (expenses ÷ days elapsed in the month, or ÷ days in the month for past months), comparison with the previous month (% change, "—" when the previous month is 0), expense category breakdown (donut + table with % share, drill into subcategories), spend-per-day bar chart, income by category, and budget progress (feature 7).
- Transfers, goal contributions, loans, repayments and split settlements are excluded from income and expense totals.
- **Split expenses count only my share** in spending totals, charts, and budgets (the account still pays the full amount). The summary labels this "Your spending" and shows a "Paid for others (unsettled)" line.
- Accept: totals equal the sums of the list filtered to that month and type, using my share for split expenses.

### 5. Filters and search (list page)
- **Type** (multi-select), **Category** (multi-select with subcategory refinement), **Account**, **Payment method**, **Split** (all / has unsettled shares / fully settled / not split).
- **Date range:** presets (Today, This week, This month, Last month, All time) + custom from/to (inclusive of the whole end day).
- **Search box:** case-insensitive partial match across **title, note, category, subcategory, account name, split participants' names, and amount** (typing `250` matches ₹250.00 and ₹1,250.00); 150 ms debounce.
- Filters combine with AND, show a result count and totals (income / expense / net, using my share for splits) of the filtered set, have "Clear all", and persist in the URL query string.
- Accept: `category=Food & last month & "cof"` returns only matching rows; searching a word from a note finds that row.

### 6. Accounts
- List with live balance, add / edit / archive, set default. Top of page: **Net worth**, *Saved in goals*, *Owed to me*, *I owe*.
- Tapping an account opens the list pre-filtered to it.
- Accept: a transfer of ₹1,000 from Bank to Cash lowers Bank and raises Cash by ₹1,000 and leaves net worth unchanged.

### 7. Budgets
- One overall monthly budget and optional per-category budgets (expenses only; a category budget includes its subcategories).
- Progress bar per budget on the Summary page; amber at ≥80%, red at >100%. Counts my share of split expenses.
- Accept: adding an expense moves the bar immediately; income, transfers, goals and loans don't.

### 8. Recurring transactions
- Rules for expenses or income (daily/weekly/monthly/yearly, start, optional end, pause/resume).
- No background worker exists on the web, so rules run **on app load and hourly while a tab is open**. For each active rule, generate every missed occurrence after `lastGeneratedOn` up to today (generated at 09:00 local), then update `lastGeneratedOn`.
- **Idempotent and multi-tab safe:** generated transactions use a deterministic id (`rec-<ruleId>-<date>`), and processing runs under `navigator.locks` so two tabs can't double-generate.
- Monthly on day 31 clamps to the month's last day. If more than 366 occurrences are pending for one rule, ask for confirmation before generating.
- Accept: a monthly rule started 3 months ago creates exactly 3-4 transactions on first load and none on the second, even with two tabs open.

### 9. Goals
- Goal cards: name, target, saved so far, % progress bar, optional target date with a "needed per month" hint.
- **Add / withdraw** (account, amount, date, note). Adding moves money **out of the chosen account's balance** into the goal (matching Android); withdrawing returns it. Withdrawing more than saved is rejected; adding is allowed even beyond the target.
- Auto-mark completed when saved ≥ target (`completedAt`), cleared if it drops below; allow archive, edit, delete.
- Accept: a ₹10,000 goal with ₹2,500 added from Bank shows 25% and Bank is ₹2,500 lower; withdrawing ₹500 shows 20% and Bank rises ₹500; reaching ₹10,000 marks it complete.

### 10. Attachments
- On the transaction form: "Add file" (picker, camera capture on mobile, drag-and-drop). Types: JPEG, PNG, WebP, HEIC (converted if the browser can, otherwise rejected with a message), PDF.
- Limits: 5 files per transaction, 10 MB each. Images are downscaled client-side to at most 1600 px on the long side (JPEG quality ~0.8); PDFs are stored as is.
- Stored as `Blob`s in `attachments`, linked by `transactionId`.
- View: thumbnails in the edit form and a lightbox / PDF preview in a new tab; download and remove. The main list shows only a paperclip.
- Storage guard: `navigator.storage.estimate()`; warn at 80% of quota, block new attachments at 95%. Attachment storage used is shown in Settings.
- Orphans: on app load, delete attachments whose transaction no longer exists.
- Accept: attach a 4 MB photo, reload, it still shows (smaller stored size); deleting the transaction removes the file; the 6th file is rejected with a message.

### 11. Lending and borrowing (People & Loans)
- **Loans page** with tabs *I lent* / *I borrowed*: person, amount, repaid, outstanding, due date, status chip (pending / partial / settled; red **overdue**).
- **Add loan:** person (autocomplete from People or create new), direction, amount, date, due date (optional), account, note.
- **Record repayment:** amount (≤ outstanding), date, account, note; **Settle in full** shortcut. Status updates automatically.
- **Write off remaining:** forgives the outstanding amount with no money movement (`writtenOff`).
- Edit and delete a loan or repayment. Reducing a loan's amount below what has been repaid is rejected.
- **People page:** each person's net (they owe me / I owe them), expandable to their loans and unsettled split shares, with **Settle up** for splits (feature 12). Totals: *Total owed to me*, *Total I owe*.
- No notifications on the web: overdue loans show a nav badge and a banner on the Loans page.
- Accept: lend ₹5,000 from Bank → Bank drops ₹5,000 and Summary expenses are unchanged; record a ₹2,000 repayment → Bank rises ₹2,000, status "partial", outstanding ₹3,000; settle the rest → "settled". Borrow ₹1,000 into Cash → Cash rises ₹1,000.

### 12. Split expenses
- On an **expense** only, the form has a **Split** toggle. The full amount is paid from the chosen account; the split records who owes you part of it.
- Participants: pick people (autocomplete, create inline). **I am always included implicitly**; my share is the remainder.
- **Modes:** *Equal* (amount ÷ (people + me); leftover paise go to my share) or *Custom amounts*. A live line shows "Your share ₹X" and turns red if others' shares exceed the amount.
- Validation: each share > 0; others' total ≤ amount; at least one other person.
- **Settle:** on a transaction or the People page, mark a share paid by choosing the receiving account and date; that account's balance increases by the share. Undo from the same place.
- **Settle up** (People page): settles all of one person's unsettled shares into a chosen account in one step.
- Editing the amount re-validates the shares (adjust them first if they no longer fit). Changing an expense to income/transfer is blocked while it has shares.
- Accept: ₹900 dinner split equally with two friends → each friend owes ₹300, your share ₹300, Cash drops ₹900, Summary counts ₹300, the Food budget moves ₹300; settle one friend's ₹300 into Cash → Cash rises ₹300 and People shows only the other friend owing ₹300.

### 13. Data safety: backup, export, import
Browser storage can be wiped (cleared site data, reinstall, eviction), so data is protected in three layers.

**Layer 1: persistent storage.** On first load call `navigator.storage.persist()` so the browser won't evict data under disk pressure. Settings shows "Persistent: yes/no".

**Layer 2: automatic folder backup (Chrome/Edge).**
- Settings → "Choose backup folder" (`showDirectoryPicker()`); the handle is kept in `meta` (not exported).
- After any data change, a debounced (2 s) write replaces `expense-manager-backup.json`. Write `…backup.tmp.json` first, then swap, so a crash can't leave a half-written backup. Keep the last 5 dated copies (`backup-YYYY-MM-DD.json`, at most one per day).
- **Attachments are separate files** in `attachments/` (`<id>-<name>`), written only when new, and removed from the folder when the attachment is deleted. The JSON references them and doesn't embed bytes.
- Writes run under `navigator.locks` so two tabs can't clobber each other.
- Recommended folder: inside OneDrive, so it also syncs to the cloud.
- After a browser restart permission may lapse: show a persistent banner "Backup paused, click to resume" (`handle.requestPermission()`).
- Show "Last backed up: <time>" and any failure in Settings and the app header.
- Firefox/Safari: hide this layer and rely on manual export, with a reminder after 7 days without an export.

**Layer 3: manual export / import (every browser).**
- **Export:** *Full backup (.zip)* — `backup.json` + `attachments/` (via `fflate`), the default; *Data only (.json)* — no attachment files; *CSV* — transactions only (type, title, amount, category, subcategory, account, payment method, date, time, note), UTF-8 with BOM so ₹ opens correctly in Excel, and cells starting with `= + - @` are prefixed with `'` to prevent formula injection. CSV is not a restorable backup.
- **Import** accepts `.zip` or `.json`:
  - **Replace** wipes current data (typed confirmation) and imports everything.
  - **Merge** adds records by `id`; if a record exists in both, the one with the newer `updatedAt` wins. Deletions are not merged.
  - A `.json` import has no attachment files: in Replace there will be none; in Merge existing ones are kept. The dialog says so.
- **Restoring after a wipe:** clearing site data also deletes the stored folder handle, so the app cannot find the backup by itself. When the app opens with no user data, the empty state shows **"Restore from a backup"** with two choices: *pick the backup folder* (loads the latest file and its `attachments/`) or *pick a backup file*. Re-link the folder afterwards to resume automatic backups.

**Backup file format** (`backup.json`, shared by the auto-backup and manual export):
```json
{
  "app": "expense-manager-web",
  "schemaVersion": 1,
  "exportedAt": "2026-12-04T14:30:00",
  "counts": { "transactions": 120, "categories": 13, "subcategories": 6, "accounts": 2,
              "budgets": 2, "recurring": 1, "goals": 1, "goalContributions": 3, "attachments": 4,
              "people": 3, "loans": 2, "loanPayments": 1, "splitShares": 4 },
  "transactions": [], "categories": [], "subcategories": [], "accounts": [],
  "budgets": [], "recurring": [], "goals": [], "goalContributions": [],
  "people": [], "loans": [], "loanPayments": [], "splitShares": [],
  "attachments": [ { "id": "…", "transactionId": "…", "name": "bill.jpg", "mimeType": "image/jpeg",
                     "size": 183422, "createdAt": "…", "updatedAt": "…", "file": "attachments/<id>-bill.jpg" } ]
}
```
Future format changes bump `schemaVersion` and add a migration step; a file with a newer version than the app supports is rejected.

**Import validation** (reject with a clear error and change nothing if any check fails):
- `app` matches; `schemaVersion` is supported.
- Every record passes the same validation as the forms (title present, amount an integer > 0, valid ISO dates, transfer accounts differ).
- All references resolve against the imported data plus (for Merge) existing data: `categoryId`, `subcategoryId` (belongs to the category), `accountId`, `toAccountId`, `goalId`, `transactionId`, `recurringRuleId`, `personId`, `loanId`, `settledAccountId`.
- Loan payments never exceed their loan's amount; split shares belong to expense transactions and total ≤ the transaction amount; budgets have unique `categoryId`; `nameLower` values are unique.
- `counts` match the arrays and every attachment `file` exists in the zip with the declared `size` (detects truncation).
- The whole import runs in one Dexie transaction, so a failure rolls back completely. Before a **Replace**, a safety copy of current data is downloaded automatically.

**Acceptance**
- Export a full backup, clear site data, restore via the empty-state button with Replace: list, balances, summary, budgets, recurring rules, goals, loans, splits and attachments are identical.
- Import the same file twice with Merge: no duplicates. Merge a backup from a different database: both sets of data are present and nothing is overwritten except records with the same `id` and an older `updatedAt`.
- Corrupt or truncated file (including a zip missing an attachment, or a dangling reference): rejected, existing data untouched.
- Edit a transaction with a folder linked: the backup's `exportedAt` updates within a few seconds; adding an attachment writes the file into `attachments/`.
- Clear site data, reopen, pick the linked folder from the empty state: everything returns.

## 6. Structure

```
web/src/
  db/            db.ts (Dexie), seed.ts, queries.ts, integrity.ts (deletion/reassignment rules)
  backup/        schema.ts (format + validation + migrations), exportImport.ts, csv.ts,
                 folderBackup.ts, persist.ts
  domain/        money.ts (parse/format paise), recurrence.ts, filters.ts (filter + search + sort),
                 summary.ts, balances.ts, goals.ts, attachments.ts (validate, downscale, quota),
                 loans.ts, splits.ts, people.ts
  pages/         TransactionsPage, SummaryPage, AccountsPage, BudgetsPage, RecurringPage, GoalsPage,
                 LoansPage, PeoplePage, CategoriesPage (with subcategories), SettingsPage
  components/    TransactionForm, TransactionRow, FilterBar, SortMenu, MonthPicker, AttachmentPicker,
                 AttachmentViewer, SplitEditor, PersonPicker, LoanForm, RepaymentForm,
                 ConfirmDialog, Toast
  App.tsx        router + layout (sidebar on desktop, bottom nav on mobile)
```
Keep `domain/*` as pure functions (no Dexie or DOM access) so they are unit-testable without a browser.

## 7. Build order

1. Scaffold, Dexie schema, seeds, `money.ts` with tests.
2. Accounts + categories/subcategories management (needed by the form), with `integrity.ts`.
3. Add-transaction form (expense/income/transfer) + list page with sorting (features 1-2).
4. Edit / delete with undo (3).
5. Filters + full-field search + URL persistence (5).
6. Monthly summary + charts (4) and account balances (6).
7. Budgets (7).
8. Recurring (8).
9. Goals (9).
10. Attachments (10), including quota guard and orphan cleanup.
11. People + lending/borrowing (11).
12. Split expenses (12), including settlement and "my share" in summary and budgets.
13. Data safety (13): `persist()`, export/import with validation (zip + json + CSV), then automatic folder backup and the empty-state restore.
14. Responsive polish, keyboard/label accessibility, empty/error states.

## 8. Testing and definition of done

- **Unit (Vitest + `fake-indexeddb`):** money parsing/rounding/limits; balance calculation (transfers, goals, loans, settlements, archived accounts); filter + search + sort combinations (amount, subcategory, account, people); summary totals (non-spending movements excluded, my share for splits); recurrence (month-end clamping, leap years, idempotency, deterministic ids, income rules, 366-occurrence guard); goal add/withdraw/auto-complete; loan outstanding/status/overdue, partial repayment, over-repayment rejection, write-off; equal-split rounding, custom split validation, settlement effects, per-person net; deletion/reassignment rules; attachment validation (type, size, count, quota); backup round-trip with attachments; Merge by `id`/`updatedAt` and idempotency; rejection of corrupt, truncated, dangling-reference, duplicate-name, or newer-schema files; CSV escaping and formula-injection guard.
- **Component:** form validation for each type, delete + undo (including shares/attachments), attachment add/remove.
- **Manual:** walk through every *Accept* case above on `npm run dev` in Chrome, plus a smoke test of export/import in Firefox.
- **Done when:** all acceptance cases pass, `npm test`, `npm run typecheck` and `npm run build` are clean, and the backup round-trip test passes.

## 9. Caveats

- IndexedDB data is per-browser and per-origin: clearing site data deletes it, and `localhost:5173` differs from any deployed URL. Feature 13 mitigates this; the fixed port (`--strictPort`) keeps the origin stable between runs.
- Folder auto-backup needs a Chromium browser and a secure context (`localhost` qualifies); other browsers use manual export.
- Attachments can use a lot of space; the quota guard and downscaling limit this, and the zip export can get large.
- **No encryption and no app lock** (Android has both). Anyone with access to this browser profile or the backup folder can read the data. If needed later, add a passcode screen and passphrase-encrypted backups (Web Crypto).
- **Deliberate differences from Android:** account-to-account transfers are new; loans, repayments and settlements live in their own tables (Android stores them as extra transactions); split expenses count only *my share* in spending (Android ignores splits in totals); budgets are monthly only; recurrence has no custom option.
- No sync with the Android app (by decision). If wanted later, the paise-based model and ISO dates map onto the Android `TransactionEntity`.

## 10. Run and build

```powershell
cd web
npm run dev -- --port 5173 --strictPort   # local development
npm test                                  # unit tests
npm run typecheck                         # TypeScript check
npm run build                             # static output in web/dist, deployable to any static host later
npm run preview                           # serve the production build locally
```
