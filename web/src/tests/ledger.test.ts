import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, ledgerTables, record } from '../db/db'
import { seed } from '../db/seed'
import { readLedger } from '../db/queries'
import {
  deleteAccount, deleteCategory, deleteGoal, deleteGoalMovement, deleteLoan, deleteLoanPayment, deleteSubcategory, deleteTransaction, goalMovement,
  saveAccount, saveCategory, saveGoal, saveLoan, savePayment, savePerson, saveSubcategory, saveTransaction, settleShares, writeOff,
} from '../db/integrity'
import { generateRecurring, saveRule } from '../db/recurring'
import type { Attachment, Budget, Entry, Ledger, RecurringRule, Transaction } from '../domain/model'
import { maxPaise, money, parseMoney } from '../domain/money'
import { equalShare, myShare } from '../domain/splits'
import { accountBalances, netWorth } from '../domain/balances'
import { monthDays, summarize } from '../domain/summary'
import { personBalances } from '../domain/people'
import { loanState } from '../domain/loans'
import { goalSaved } from '../domain/goals'
import { occurrenceId, pendingOccurrences } from '../domain/recurrence'
import { filterActivity, filterTransactions } from '../domain/filters'
import { cashFlow, moneyMovements } from '../domain/activity'
import { attachmentProblem, quotaStatus } from '../domain/attachments'
import { fullBackup, importBackup, makeManifest, openBackup, prepareImport } from '../backup/exportImport'
import { transactionsCsv } from '../backup/csv'

const date = '2026-12-04'
async function reset() {
  await db.transaction('rw', [...ledgerTables.map((name) => db[name]), db.meta], async () => {
    for (const name of ledgerTables) await db[name].clear()
    await db.meta.clear()
  })
  await seed()
}
beforeEach(reset)

async function fixtures() {
  const ledger = await readLedger()
  const cash = ledger.accounts.find(({ name }) => name === 'Cash')!
  const bank = ledger.accounts.find(({ name }) => name === 'Bank')!
  const food = ledger.categories.find(({ name }) => name === 'Food')!
  const coffee = ledger.subcategories.find(({ name }) => name === 'Coffee')!
  const salary = ledger.categories.find(({ name }) => name === 'Salary')!
  const expense: Entry<Transaction> = {
    type: 'expense', title: 'Coffee at Starbucks', amount: 25_000, accountId: cash.id, occurredAt: date + 'T09:00',
    categoryId: food.id, subcategoryId: coffee.id, paymentMethod: 'upi', note: 'With colleagues',
  }
  const income: Entry<Transaction> = {
    type: 'income', title: 'Salary', amount: 500_000, accountId: bank.id, occurredAt: date + 'T08:00', categoryId: salary.id,
  }
  const transfer: Entry<Transaction> = {
    type: 'transfer', title: 'Cash withdrawal', amount: 100_000, accountId: bank.id, toAccountId: cash.id, occurredAt: date + 'T10:00',
  }
  return { ledger, cash, bank, food, coffee, expense, income, transfer }
}
function add(fields: Entry<Transaction>) { return saveTransaction(fields, undefined, [], [], []) }
function sampleFile() {
  const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' })
  return record<Attachment>({ name: 'receipt.pdf', mimeType: blob.type, size: blob.size, transactionId: '', blob })
}

describe('money and attachments', () => {
  it('parses whole paise and signed opening balances, and enforces scale and limits', () => {
    expect(parseMoney('1,25,000.50')).toBe(12_500_050)
    expect(parseMoney('0.1')).toBe(10)
    expect(parseMoney('0.01')).toBe(1)
    expect(parseMoney('99,99,99,999.99')).toBe(maxPaise)
    expect(parseMoney('1,00,00,00,000.00')).toBeUndefined()
    for (const invalid of ['1.001', '1e3', '1,2,3', '-5', 'NaN', '']) expect(parseMoney(invalid)).toBeUndefined()
    expect(parseMoney('-12.25', true)).toBe(-1225)
    expect(money(12_500_050)).toBe('₹1,25,000.50')
  })
  it('enforces attachment MIME, size, count and quota boundaries', () => {
    expect(attachmentProblem('picture.heic', '', 100, 4)).toBeUndefined()
    expect(attachmentProblem('picture.jpg', 'text/html', 100, 0)).toMatch(/Choose/)
    expect(attachmentProblem('picture.jpg', 'image/jpeg', 10 * 1024 * 1024 + 1, 0)).toMatch(/10 MB/)
    expect(attachmentProblem('file.pdf', 'application/pdf', 100, 5)).toMatch(/five/)
    expect(quotaStatus(79, 100)).toBe('ok')
    expect(quotaStatus(80, 100)).toBe('warn')
    expect(quotaStatus(90, 100, 5)).toBe('block')
  })
})

describe('ledger calculations and integrity', () => {
  it('preserves a split share revision when only its transaction note changes', async () => {
    const { expense } = await fixtures()
    const person = await savePerson('Alex')
    const shares = [{ personId: person.id, share: 3000 }]
    const tx = await saveTransaction(expense, undefined, shares, [], [])
    const [before] = await db.splitShares.toArray()
    await saveTransaction({ ...expense, note: 'Edited note' }, tx.id, shares, [], [])
    expect(await db.splitShares.get(before.id)).toEqual(before)
  })

  it('formats names and titles on save while retaining intentional casing and notes', async () => {
    const { expense, cash } = await fixtures()
    const category = await saveCategory({ name: 'vehicle', kind: 'expense', color: '#225544' })
    expect(category.name).toBe('Vehicle')
    await expect(saveCategory({ ...category, name: 'VEHICLE' })).rejects.toThrow(/already exists/)
    const child = await saveSubcategory({ categoryId: category.id, name: 'fuel   and UPI' })
    expect(child.name).toBe('Fuel And UPI')
    const fallback = (await db.categories.where('[kind+name]').equals(['income', 'Other income']).first())!
    expect((await saveCategory({ ...fallback, color: '#123456' }, fallback.id)).name).toBe('Other income')
    expect((await saveAccount({ ...cash, name: 'travel wallet' }, cash.id)).name).toBe('Travel Wallet')
    expect(await savePerson('anita kumar')).toMatchObject({ name: 'Anita Kumar', nameLower: 'anita kumar' })
    expect((await saveGoal({ name: 'new iPhone', targetAmount: 100_000, color: '#225544', archived: false })).name).toBe('New iPhone')
    const transaction = await add({ ...expense, title: 'coffee after work', note: 'with colleagues' })
    expect(transaction).toMatchObject({ title: 'Coffee after work', note: 'with colleagues' })
    const rule = await saveRule({ ...expense, type: 'expense', categoryId: expense.categoryId!, title: 'monthly rent',
      frequency: 'monthly', startDate: date, active: true })
    expect(rule.title).toBe('Monthly rent')
  })

  it('preserves net worth across transfers and keeps other movements out of income and spending', async () => {
    const { expense, income, transfer, cash, bank, food } = await fixtures()
    await add(income)
    const before = netWorth(await readLedger())
    await add(transfer)
    expect(netWorth(await readLedger())).toBe(before)
    const alex = await savePerson('Alex')
    const sam = await savePerson('Sam')
    const splitTx = await saveTransaction({ ...expense, title: 'Shared dinner', amount: 90_001 }, undefined,
      [{ personId: alex.id, share: 30_000 }, { personId: sam.id, share: 30_000 }], [], [])
    const goal = await saveGoal({ name: 'Emergency fund', targetAmount: 1_000_000, color: '#225544', archived: false })
    await goalMovement({ goalId: goal.id, amount: 250_000, accountId: bank.id, date, kind: 'add' })
    await saveLoan({ personId: alex.id, direction: 'lent', amount: 100_000, date, accountId: bank.id, writtenOff: 0 })
    const ledger = await readLedger()
    const alexShare = ledger.splitShares.find(({ personId }) => personId === alex.id)!
    await settleShares([alexShare.id], cash.id, date)
    const settled = await readLedger()
    const balances = accountBalances(settled)
    expect(balances.get(cash.id)).toBe(39_999)
    expect(balances.get(bank.id)).toBe(50_000)
    expect(netWorth({ ...settled, accounts: settled.accounts.map((a) => ({ ...a, archived: a.id === bank.id })) }, balances)).toBe(39_999)
    const summary = summarize(settled.transactions, settled.splitShares)
    expect(summary).toMatchObject({ income: 500_000, expense: 30_001, unsettled: 30_000, net: 469_999, count: 1 })
    expect(summary.expenseCategories.get(food.id)).toBe(30_001)
    expect(summary.days.get(date)).toBe(30_001)
    expect(myShare(splitTx, settled.splitShares)).toBe(30_001)
    expect(equalShare(90_001, 2)).toBe(30_000)
    expect(personBalances(settled).get(alex.id)).toBe(100_000)
    expect(personBalances(settled).get(sam.id)).toBe(30_000)
    expect(monthDays('2026-12', date)).toBe(4)
    expect(monthDays('2024-02', date)).toBe(29)
    await expect(saveTransaction({ ...splitTx, amount: 40_000 }, splitTx.id,
      [{ personId: alex.id, share: 30_000 }, { personId: sam.id, share: 30_000 }], [], [])).rejects.toThrow(/fit/)
    await expect(saveTransaction(income, splitTx.id, [], [], [])).rejects.toThrow(/split/)
    await settleShares([alexShare.id])
    expect(accountBalances(await readLedger()).get(cash.id)).toBe(9_999)
  })

  it('composes inclusive date, category, split, text and account filters and sorts amounts and titles', async () => {
    const { expense, income, transfer, food, coffee, cash } = await fixtures()
    const sam = await savePerson('Samantha')
    const tx = await saveTransaction({ ...expense, amount: 125_000, occurredAt: date + 'T23:59' }, undefined,
      [{ personId: sam.id, share: 50_000 }], [], [])
    await add({ ...expense, title: 'Bakery', note: undefined, occurredAt: '2026-12-02T10:00' })
    await add(income)
    await add(transfer)
    const ledger = await readLedger()
    for (const q of ['COF', 'with colleagues', 'saman', 'Cash', '1,250', '250', 'coffee']) {
      const params = new URLSearchParams({ category: food.id, subcategory: coffee.id, range: 'custom', from: date, to: date, q, payment: 'upi', split: 'unsettled' })
      expect(filterTransactions(ledger, params).map(({ id }) => id)).toEqual([tx.id])
    }
    expect(filterTransactions(ledger, new URLSearchParams({ account: cash.id, type: 'transfer' }))).toHaveLength(1)
    expect(filterTransactions(ledger, new URLSearchParams({ sort: 'high' })).map(({ amount }) => amount)).toEqual([500_000, 125_000, 100_000, 25_000])
    expect(filterTransactions(ledger, new URLSearchParams({ sort: 'title' })).map(({ title }) => title)).toEqual(['Bakery', 'Cash withdrawal', 'Coffee at Starbucks', 'Salary'])
  })

  it('lists goal movements, loans, repayments and settlements with their account cash flow', async () => {
    const { expense, cash, bank } = await fixtures()
    const person = await savePerson('Alex')
    const goal = await saveGoal({ name: 'Manali', targetAmount: 100_000, color: '#225544', archived: false })
    await goalMovement({ goalId: goal.id, accountId: bank.id, amount: 40_000, date, kind: 'add' })
    await goalMovement({ goalId: goal.id, accountId: cash.id, amount: 10_000, date, kind: 'withdraw' })
    await saveLoan({ personId: person.id, direction: 'lent', amount: 20_000, date, accountId: bank.id, writtenOff: 0 })
    await saveLoan({ personId: person.id, direction: 'borrowed', amount: 30_000, date, accountId: cash.id, writtenOff: 0 })
    for (const loan of await db.loans.toArray()) {
      await savePayment({ loanId: loan.id, amount: 5_000, date, accountId: loan.accountId })
    }
    const expenseWithSplit = await saveTransaction(expense, undefined, [{ personId: person.id, share: 3_000 }], [], [])
    const [share] = await db.splitShares.toArray()
    await settleShares([share.id], cash.id, date)
    const ledger = await readLedger()
    const entries = moneyMovements(ledger)
    expect(entries).toHaveLength(7)
    expect(entries.map((entry) => [entry.movementLabel, cashFlow(entry)])).toEqual(expect.arrayContaining([
      ['Goal contribution', -40_000], ['Goal withdrawal', 10_000],
      ...ledger.loans.map((loan) => loan.direction === 'lent' ? ['Money lent', -20_000] : ['Money borrowed', 30_000]),
      ...ledger.loanPayments.map((payment) => payment.accountId === bank.id
        ? ['Loan repayment received', 5_000] : ['Loan repayment paid', -5_000]),
      ['Split settlement', 3_000],
    ]))
    expect(filterActivity(ledger, new URLSearchParams({ type: 'goal', q: 'Manali', account: bank.id })))
      .toMatchObject([{ title: 'Added to Manali', accountId: bank.id }])
    expect(filterActivity(ledger, new URLSearchParams({ type: 'settlement', q: 'Starbucks' })))
      .toMatchObject([{ title: 'Settlement from Alex', sourceId: expenseWithSplit.id }])
    expect(transactionsCsv(ledger)).toContain('"Goal contribution","Added to Manali","400.00"')
    expect(summarize(ledger.transactions, ledger.splitShares)).toMatchObject({ income: 0, expense: 22_000 })
    await settleShares([share.id])
    expect(moneyMovements(await readLedger()).some((item) => item.type === 'settlement')).toBe(false)
  })

  it('reassigns category data and cascades transaction deletes with complete undo', async () => {
    const { expense, food, cash, coffee } = await fixtures()
    const person = await savePerson('Taylor')
    const file = sampleFile()
    const tx = await saveTransaction(expense, undefined, [{ personId: person.id, share: 1000 }], [file], [])
    const share = (await db.splitShares.toArray())[0]
    await settleShares([share.id], cash.id, date)
    const rule = await saveRule({ ...expense, type: 'expense', categoryId: food.id, startDate: date, frequency: 'monthly', active: true })
    await db.budgets.add(record<Budget>({ categoryId: food.id, limit: 50_000 }))
    await deleteSubcategory(coffee.id)
    expect((await db.transactions.get(tx.id))?.subcategoryId).toBeUndefined()
    expect((await db.recurring.get(rule.id))?.subcategoryId).toBeUndefined()
    await deleteCategory(food.id)
    const fallback = (await db.categories.toArray()).find(({ name }) => name === 'Other')!
    expect((await db.transactions.get(tx.id))?.categoryId).toBe(fallback.id)
    expect((await db.recurring.get(rule.id))?.categoryId).toBe(fallback.id)
    expect(await db.budgets.count()).toBe(0)
    await expect(deleteCategory(fallback.id)).rejects.toThrow(/fallback/)
    const undo = await deleteTransaction(tx.id)
    expect(await db.transactions.count()).toBe(0)
    expect(await db.attachments.count()).toBe(0)
    expect(await db.splitShares.count()).toBe(0)
    expect(accountBalances(await readLedger()).get(cash.id)).toBe(0)
    await undo()
    expect(await db.attachments.get(file.id)).toMatchObject({ transactionId: tx.id, size: file.size })
    expect(await db.splitShares.get(share.id)).toMatchObject({ settledAccountId: cash.id })
    expect(accountBalances(await readLedger()).get(cash.id)).toBe(-24_000)
  })

  it('enforces default, archive and account reference constraints', async () => {
    const { expense, cash, bank } = await fixtures()
    await add(expense)
    await expect(saveAccount({ ...cash, archived: true }, cash.id)).rejects.toThrow(/default/)
    await saveAccount({ ...bank, isDefault: true }, bank.id)
    await expect(saveAccount({ ...cash, archived: true }, cash.id)).rejects.toThrow(/nonzero/)
    await saveAccount({ ...cash, archived: true }, cash.id, true)
    expect(netWorth(await readLedger())).toBe(0)
    await expect(deleteAccount(cash.id)).rejects.toThrow(/related records/)
  })

  it('handles goal withdrawals, automatic completion and reversal on deletion', async () => {
    const { bank } = await fixtures()
    const goal = await saveGoal({ name: 'Travel', targetAmount: 1_000_000, color: '#225544', archived: false })
    const base = { goalId: goal.id, accountId: bank.id, date }
    await goalMovement({ ...base, amount: 250_000, kind: 'add' })
    expect(goalSaved((await readLedger()).goalContributions, goal.id)).toBe(250_000)
    await expect(goalMovement({ ...base, amount: 300_000, kind: 'withdraw' })).rejects.toThrow(/exceeds/)
    await goalMovement({ ...base, amount: 50_000, kind: 'withdraw' })
    expect(accountBalances(await readLedger()).get(bank.id)).toBe(-200_000)
    await goalMovement({ ...base, amount: 800_000, kind: 'add' })
    expect((await db.goals.get(goal.id))?.completedAt).toBeDefined()
    await goalMovement({ ...base, amount: 1, kind: 'withdraw' })
    expect((await db.goals.get(goal.id))?.completedAt).toBeUndefined()
    await deleteGoal(goal.id)
    expect(accountBalances(await readLedger()).get(bank.id)).toBe(0)
  })

  it('reverses deleted goal movements and recalculates completion without invalidating withdrawals', async () => {
    const { bank } = await fixtures()
    const goal = await saveGoal({ name: 'Manali', targetAmount: 100_000, color: '#225544', archived: false })
    const base = { goalId: goal.id, accountId: bank.id, date }
    await goalMovement({ ...base, amount: 100_000, kind: 'add' })
    await goalMovement({ ...base, amount: 25_000, kind: 'withdraw' })
    const movements = moneyMovements(await readLedger())
    const contribution = movements.find((item) => item.direction === 'out')!
    const withdrawal = movements.find((item) => item.direction === 'in')!
    await expect(deleteGoalMovement(contribution.recordId)).rejects.toThrow(/withdrawals for this goal first/)
    expect(accountBalances(await readLedger()).get(bank.id)).toBe(-75_000)
    await deleteGoalMovement(withdrawal.recordId)
    expect((await db.goals.get(goal.id))?.completedAt).toBeDefined()
    await deleteGoalMovement(contribution.recordId)
    const ledger = await readLedger()
    expect(ledger.goals[0].completedAt).toBeUndefined()
    expect(ledger.goalContributions).toHaveLength(0)
    expect(accountBalances(ledger).get(bank.id)).toBe(0)
  })

  it('validates partial and full loan payments, write-off and overdue status', async () => {
    const { bank, cash } = await fixtures()
    const person = await savePerson('Jamie')
    await expect(savePerson('jamie')).rejects.toThrow(/exists/)
    const fields = { personId: person.id, direction: 'lent', amount: 500_000, date, dueDate: '2026-12-05', accountId: bank.id, writtenOff: 0 } as const
    await saveLoan(fields)
    const loan = (await db.loans.toArray())[0]
    expect(loanState(loan, [], '2026-12-06')).toMatchObject({ outstanding: 500_000, overdue: true, status: 'pending' })
    const repayment = { loanId: loan.id, amount: 200_000, date, accountId: bank.id }
    await savePayment(repayment)
    expect(loanState(loan, await db.loanPayments.toArray())).toMatchObject({ outstanding: 300_000, status: 'partial' })
    const [paid] = await db.loanPayments.toArray()
    await deleteLoanPayment(paid.id)
    expect(loanState(loan, await db.loanPayments.toArray())).toMatchObject({ outstanding: 500_000, status: 'pending' })
    await savePayment(repayment)
    await expect(savePayment({ ...repayment, amount: 300_001 })).rejects.toThrow(/exceeds/)
    await expect(saveLoan({ ...fields, amount: 199_999 }, loan.id)).rejects.toThrow(/cover/)
    const before = accountBalances(await readLedger())
    await writeOff(loan.id)
    expect(loanState((await db.loans.get(loan.id))!, await db.loanPayments.toArray()).status).toBe('settled')
    expect(accountBalances(await readLedger())).toEqual(before)
    await deleteLoan(loan.id)
    expect(accountBalances(await readLedger()).get(bank.id)).toBe(0)
    await saveLoan({ ...fields, direction: 'borrowed', amount: 100_000, accountId: cash.id })
    const borrowed = (await db.loans.toArray())[0]
    expect(accountBalances(await readLedger()).get(cash.id)).toBe(100_000)
    await savePayment({ ...repayment, loanId: borrowed.id, accountId: cash.id }, undefined, true)
    expect(accountBalances(await readLedger()).get(cash.id)).toBe(0)
  })
})

describe('recurrence', () => {
  it('stops at the last supported calendar date', async () => {
    const { expense } = await fixtures()
    const rule = await saveRule({
      ...expense, type: 'expense', categoryId: expense.categoryId!, frequency: 'daily',
      active: true, startDate: '9999-12-31',
    })
    expect(pendingOccurrences(rule, '9999-12-31', 3)).toEqual(['9999-12-31'])
  })

  it('clamps months and leap days and generates deterministic entries once across parallel runs', async () => {
    const { income } = await fixtures()
    const base = { ...income, type: 'income', categoryId: income.categoryId!, active: true } as const
    const rule = await saveRule({ ...base, startDate: '2024-01-31', frequency: 'monthly' })
    expect(pendingOccurrences(rule, '2024-04-30')).toEqual(['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30'])
    const leap = record<RecurringRule>({ ...base, startDate: '2024-02-29', frequency: 'yearly' })
    expect(pendingOccurrences(leap, '2028-02-29')).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'])
    await Promise.all([generateRecurring(() => false, '2024-04-30'), generateRecurring(() => false, '2024-04-30')])
    expect(await db.transactions.count()).toBe(4)
    expect(await db.transactions.get(occurrenceId(rule.id, '2024-02-29'))).toMatchObject({ type: 'income', occurredAt: '2024-02-29T09:00' })
    expect(await generateRecurring(() => false, '2024-04-30')).toBe(0)
  })
  it('asks before generating more than 366 entries and respects the end date', async () => {
    const { expense } = await fixtures()
    await saveRule({ ...expense, type: 'expense', categoryId: expense.categoryId!, active: true, frequency: 'daily', startDate: '2024-01-01', endDate: '2025-01-01' })
    const no = vi.fn(() => false)
    expect(await generateRecurring(no, date)).toBe(0)
    expect(no).toHaveBeenCalledOnce()
    expect(await generateRecurring(() => true, date)).toBe(367)
    expect(await generateRecurring(() => false, date)).toBe(0)
  })
})

describe('backups', () => {
  it('round-trips an entire ledger and attachment bytes, and calls the safety copy for Replace', async () => {
    const { expense, bank, food } = await fixtures()
    const person = await savePerson('Taylor')
    const file = sampleFile()
    const goal = await saveGoal({ name: 'Emergency fund', targetAmount: 100_000, color: '#225544', archived: false })
    await goalMovement({ goalId: goal.id, kind: 'add', amount: 1000, date, accountId: bank.id })
    await saveLoan({ personId: person.id, direction: 'borrowed', amount: 5000, date, accountId: bank.id, writtenOff: 0 })
    await db.budgets.add(record<Budget>({ categoryId: food.id, limit: 50_000 }))
    await saveRule({ ...expense, type: 'expense', categoryId: food.id, startDate: date, frequency: 'monthly', active: false })
    await saveTransaction(expense, undefined, [{ personId: person.id, share: 100 }], [file], [])
    const prior = await readLedger()
    const zip = new File([await fullBackup(prior)], 'backup.zip')
    const prepared = await openBackup(zip)
    await reset()
    const safety = vi.fn(async (_data: Ledger) => {})
    await importBackup(prepared, 'replace', safety)
    expect(safety).toHaveBeenCalledOnce()
    const after = await readLedger()
    const ignoreExportTime = ({ exportedAt: _time, ...rest }: ReturnType<typeof makeManifest>) => JSON.parse(JSON.stringify(rest)) as unknown
    expect(ignoreExportTime(makeManifest(after))).toEqual(ignoreExportTime(makeManifest(prior)))
    expect(await after.attachments[0].blob.text()).toBe('%PDF-1.7')
    await importBackup(prepared, 'merge')
    expect(await db.transactions.count()).toBe(1)
    const dataOnly = await prepareImport(JSON.stringify(makeManifest(after)))
    await importBackup(dataOnly, 'merge')
    expect(await db.attachments.count()).toBe(1)
    await importBackup(dataOnly, 'replace')
    expect(await db.attachments.count()).toBe(0)
  })

  it('merges unrelated data and the newest update by ID while preserving local deletions semantics', async () => {
    const { expense } = await fixtures()
    const item = await add(expense)
    const first = await readLedger()
    const replacement = { ...item, title: 'Updated coffee', updatedAt: '2099-12-01T10:00' }
    const different = record<Transaction>({ ...expense, title: 'Another transaction' })
    const file = await prepareImport(JSON.stringify(makeManifest({ ...first, transactions: [replacement, different] })))
    await importBackup(file, 'merge')
    await importBackup(file, 'merge')
    expect((await db.transactions.get(item.id))?.title).toBe('Updated coffee')
    expect(await db.transactions.count()).toBe(2)
    const earlier = await prepareImport(JSON.stringify(makeManifest(first)))
    await importBackup(earlier, 'merge')
    expect(await db.transactions.count()).toBe(2)
    expect((await db.transactions.get(item.id))?.title).toBe('Updated coffee')
  })

  it('rejects malformed data, wrong versions, broken references, duplicates and missing file bytes without modifying data', async () => {
    const { expense } = await fixtures()
    const item = await add(expense)
    const prior = await readLedger()
    const valid = makeManifest(prior)
    await expect(prepareImport('{"app":')).rejects.toThrow(/truncated/)
    await expect(prepareImport(JSON.stringify({ ...valid, schemaVersion: 2 }))).rejects.toThrow(/schema version/)
    await expect(prepareImport(JSON.stringify({ ...valid, counts: { ...valid.counts, transactions: 7 } }))).rejects.toThrow(/count mismatch/)
    const dangling = await prepareImport(JSON.stringify({ ...valid, transactions: [{ ...item, accountId: 'missing' }] }))
    await expect(importBackup(dangling, 'replace')).rejects.toThrow(/missing account/)
    const cloned = { ...prior, people: [record({ name: 'Kim', nameLower: 'kim', archived: false }), record({ name: 'kim', nameLower: 'kim', archived: false })] } as Ledger
    const duplicate = await prepareImport(JSON.stringify(makeManifest(cloned)))
    await expect(importBackup(duplicate, 'merge')).rejects.toThrow(/Duplicate person/)
    const attachment = { ...sampleFile(), transactionId: item.id }
    const withAttachment = makeManifest({ ...prior, attachments: [attachment] })
    await expect(prepareImport(JSON.stringify(withAttachment), async () => new Blob(['a']))).rejects.toThrow(/truncated attachment/)
    const danglingAttachment = await prepareImport(JSON.stringify({ ...withAttachment,
      attachments: [{ ...withAttachment.attachments[0], transactionId: 'missing' }],
    }))
    await expect(importBackup(danglingAttachment, 'replace')).rejects.toThrow(/attachment refers to a missing transaction/)
    expect(await db.transactions.get(item.id)).toEqual(item)
    expect(await db.people.count()).toBe(0)
  })

  it('produces BOM-prefixed CSV and escapes formulas, quotes, commas and line breaks', async () => {
    const { expense } = await fixtures()
    await add({ ...expense, title: '=1+1', note: 'a, "quote"\nnext line' })
    for (const title of ['+1', '-1', '@test']) await add({ ...expense, title })
    const csv = transactionsCsv(await readLedger())
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('Amount (₹)')
    for (const formula of ['=1+1', '+1', '-1', '@test']) expect(csv).toContain('"\'' + formula + '"')
    expect(csv).toContain('"a, ""quote""\nnext line"')
  })

  it('rejects an attachment whose bytes were changed without changing its size', async () => {
    const { expense } = await fixtures()
    await saveTransaction(expense, undefined, [], [sampleFile()], [])
    const zip = new Uint8Array(await (await fullBackup(await readLedger())).arrayBuffer())
    const signature = new TextEncoder().encode('%PDF-1.7')
    const location = zip.findIndex((_, index) => signature.every((byte, offset) => zip[index + offset] === byte))
    expect(location).toBeGreaterThan(0)
    zip[location] ^= 1
    await expect(openBackup(new File([zip], 'backup.zip'))).rejects.toThrow(/corrupt file/)
  })
})
