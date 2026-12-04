import { db, ledgerTables, record } from './db'
import { fallbackNames } from './seed'
import type { Account, Attachment, Category, Entry, Goal, GoalContribution, Loan, LoanPayment, Person, RecurringRule, SplitShare, Subcategory, Transaction } from '../domain/model'
import { goalSaved } from '../domain/goals'
import { loanState } from '../domain/loans'
import { accountBalances } from '../domain/balances'
import { readLedger } from './queries'
import { isDate, isMinute, localTimestamp } from '../domain/dates'
import { isMoney, maxPaise } from '../domain/money'
import { othersTotal } from '../domain/splits'
import { formatName, formatTitle } from '../domain/text'

export function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
export function write<T>(operation: () => Promise<T>) {
  return db.transaction('rw', ledgerTables.map((name) => db[name]), operation)
}

export async function saveAccount(fields: Entry<Account>, id?: string, approveArchive = false) {
  return write(async () => {
    const old = id ? await db.accounts.get(id) : undefined
    requireValue(!id || old, 'This account was removed.')
    requireValue(fields.name.trim() && isMoney(fields.openingBalance, -maxPaise), 'Enter an account name and valid opening balance.')
    requireValue(!fields.archived || !old?.isDefault, 'Make another account the default before archiving this account.')
    if (old && !old.archived && fields.archived && !approveArchive) {
      requireValue(!accountBalances(await readLedger()).get(old.id), 'Confirm archiving the account with a nonzero balance.')
    }
    const currentDefault = (await db.accounts.toArray()).filter((account) => account.isDefault && !account.archived)
    requireValue(!old?.isDefault || fields.isDefault, 'Make another account the default first.')
    const isDefault = !fields.archived && (fields.isDefault || currentDefault.length === 0)
    const account = record<Account>({ ...fields, name: formatName(fields.name, old?.name), isDefault }, old)
    if (isDefault) {
      await db.accounts.bulkPut(currentDefault.filter((item) => item.id !== id).map((item) =>
        record<Account>({ ...item, isDefault: false }, item)))
    }
    await db.accounts.put(account)
    return account
  })
}
export async function deleteAccount(id: string) {
  await write(async () => {
    const account = await db.accounts.get(id)
    if (!account) return
    requireValue(!account.isDefault, 'Make another account the default first.')
    const ledger = await readLedger()
    const referenced = ledger.transactions.some((tx) => tx.accountId === id || tx.toAccountId === id) ||
      ledger.goalContributions.some((movement) => movement.accountId === id) ||
      ledger.loans.some((loan) => loan.accountId === id) ||
      ledger.loanPayments.some((payment) => payment.accountId === id) ||
      ledger.splitShares.some((share) => share.settledAccountId === id) ||
      ledger.recurring.some((rule) => rule.accountId === id)
    requireValue(!referenced, 'This account has related records. Archive it to keep its history.')
    await db.accounts.delete(id)
  })
}
export async function saveCategory(fields: Entry<Category>, id?: string) {
  return write(async () => {
    const old = id ? await db.categories.get(id) : undefined
    requireValue(!id || old, 'This category was removed.')
    requireValue(fields.name.trim(), 'Enter a category name.')
    requireValue(!old || old.kind === fields.kind, 'The category type is fixed.')
    requireValue(!old || old.name !== fallbackNames[old.kind] || old.name === fields.name, 'The fallback category name is fixed.')
    const name = formatName(fields.name, old?.name)
    if (name !== old?.name) {
      const duplicate = await db.categories.where('kind').equals(fields.kind)
        .filter((item) => item.id !== id && item.name.localeCompare(name, 'en-IN', { sensitivity: 'accent' }) === 0).first()
      requireValue(!duplicate, 'A category with that name already exists.')
    }
    const category = record<Category>({ ...fields, name }, old)
    await db.categories.put(category)
    return category
  })
}
export async function saveSubcategory(fields: Entry<Subcategory>, id?: string) {
  const { categoryId } = fields
  return write(async () => {
    requireValue(fields.name.trim(), 'Enter a subcategory name.')
    requireValue(await db.categories.get(categoryId), 'This category was removed.')
    const current = id ? await db.subcategories.get(id) : undefined
    requireValue(!id || current, 'This subcategory was removed.')
    requireValue(!current || current.categoryId === categoryId, 'The parent category is fixed.')
    const name = formatName(fields.name, current?.name)
    if (name !== current?.name) {
      const duplicate = await db.subcategories.where('categoryId').equals(categoryId)
        .filter((item) => item.id !== id && item.name.localeCompare(name, 'en-IN', { sensitivity: 'accent' }) === 0).first()
      requireValue(!duplicate, 'A subcategory with this name already exists.')
    }
    const subcategory = record<Subcategory>({ name, categoryId }, current)
    await db.subcategories.put(subcategory)
    return subcategory
  })
}
export async function deleteCategory(id: string) {
  await write(async () => {
    const category = await db.categories.get(id)
    if (!category) return
    const fallback = await db.categories.where('[kind+name]').equals([category.kind, fallbackNames[category.kind]]).first()
    requireValue(fallback && fallback.id !== id, 'This fallback category is required.')
    const transactions = await db.transactions.where('categoryId').equals(id).toArray()
    const recurring = (await db.recurring.toArray()).filter((item) => item.categoryId === id)
    await db.transactions.bulkPut(transactions.map((item) => record<Transaction>({ ...item, categoryId: fallback.id, subcategoryId: undefined }, item)))
    await db.recurring.bulkPut(recurring.map((item) => record<RecurringRule>({ ...item, categoryId: fallback.id, subcategoryId: undefined }, item)))
    await db.subcategories.where('categoryId').equals(id).delete()
    await db.budgets.where('categoryId').equals(id).delete()
    await db.categories.delete(id)
  })
}
export async function deleteSubcategory(id: string) {
  await write(async () => {
    const transactions = await db.transactions.where('subcategoryId').equals(id).toArray()
    const recurring = (await db.recurring.toArray()).filter((item) => item.subcategoryId === id)
    await db.transactions.bulkPut(transactions.map((item) => record<Transaction>({ ...item, subcategoryId: undefined }, item)))
    await db.recurring.bulkPut(recurring.map((item) => record<RecurringRule>({ ...item, subcategoryId: undefined }, item)))
    await db.subcategories.delete(id)
  })
}
export async function validateEntry(fields: Entry<Transaction>) {
  requireValue(fields.title.trim().length > 0 && fields.title.length <= 80, 'Enter a title of 1–80 characters.')
  requireValue(isMoney(fields.amount), 'Enter an amount greater than zero with at most two decimal places.')
  requireValue(isMinute(fields.occurredAt), 'Enter a valid date and time.')
  requireValue((fields.note?.length ?? 0) <= 2000, 'Notes can contain up to 2,000 characters.')
  requireValue(await db.accounts.get(fields.accountId), 'Choose an account.')
  if (fields.type === 'transfer') {
    requireValue(fields.toAccountId && fields.toAccountId !== fields.accountId && await db.accounts.get(fields.toAccountId),
      'Choose a different destination account.')
    requireValue(!fields.categoryId && !fields.subcategoryId && !fields.paymentMethod, 'Transfers have no category or payment method.')
    return
  }
  requireValue(!fields.toAccountId, 'Only transfers have a destination account.')
  const category = fields.categoryId ? await db.categories.get(fields.categoryId) : undefined
  requireValue(category?.kind === fields.type, 'Choose a category for this type.')
  if (fields.subcategoryId) {
    const subcategory = await db.subcategories.get(fields.subcategoryId)
    requireValue(subcategory?.categoryId === category.id, 'Choose a subcategory for this category.')
  }
}

type ShareInput = Pick<SplitShare, 'personId' | 'share'>
export async function saveTransaction(
  fields: Entry<Transaction>, id: string | undefined, shareInputs: ShareInput[],
  files: Attachment[], originalFileIds: string[],
) {
  return write(async () => {
    const old = id ? await db.transactions.get(id) : undefined
    requireValue(!id || old, 'This transaction was removed in another tab.')
    const tx = record<Transaction>({ ...fields, title: formatTitle(fields.title, old?.title) }, old)
    await validateEntry(tx)
    const prior = await db.splitShares.where('transactionId').equals(tx.id).toArray()
    const priorByPerson = new Map(prior.map((item) => [item.personId, item]))
    const participants = new Set(shareInputs.map(({ personId }) => personId))
    requireValue(tx.type === 'expense' || (!prior.length && !shareInputs.length), 'Remove the split before changing the transaction type.')
    requireValue(participants.size === shareInputs.length, 'Choose each person only once.')
    requireValue(shareInputs.every(({ share }) => isMoney(share)) && othersTotal(shareInputs) <= tx.amount, 'Split shares must fit within the expense amount.')
    for (const settled of prior.filter(({ settledAt }) => settledAt)) {
      requireValue(shareInputs.some((item) => item.personId === settled.personId && item.share === settled.share),
        'Undo a settled share before changing or removing it.')
    }
    const changedShares = shareInputs.filter(({ personId, share }) => priorByPerson.get(personId)?.share !== share)
    const shares = await Promise.all(changedShares.map(async (input) => {
      requireValue(await db.people.get(input.personId), 'A split participant no longer exists.')
      return record<SplitShare>({ transactionId: tx.id, ...input }, priorByPerson.get(input.personId))
    }))
    const currentFiles = await db.attachments.where('transactionId').equals(tx.id).toArray()
    const fileIds = new Set(files.map(({ id: fileId }) => fileId))
    const removed = currentFiles.filter((file) => originalFileIds.includes(file.id) && !fileIds.has(file.id))
    const added = files.filter((file) => !originalFileIds.includes(file.id))
    requireValue(currentFiles.length - removed.length + added.length <= 5, 'A transaction can have up to five attachments.')
    await db.transactions.put(tx)
    await db.splitShares.bulkDelete(prior.filter((item) => !participants.has(item.personId)).map((item) => item.id))
    await db.splitShares.bulkPut(shares)
    await db.attachments.bulkDelete(removed.map((file) => file.id))
    await db.attachments.bulkAdd(added.map((file) => ({ ...file, transactionId: tx.id })))
    return tx
  })
}
export async function deleteTransaction(id: string) {
  return write(async () => {
    const transaction = await db.transactions.get(id)
    requireValue(transaction, 'This transaction was already removed.')
    const attachments = await db.attachments.where('transactionId').equals(id).toArray()
    const shares = await db.splitShares.where('transactionId').equals(id).toArray()
    await db.attachments.bulkDelete(attachments.map((item) => item.id))
    await db.splitShares.bulkDelete(shares.map((item) => item.id))
    await db.transactions.delete(id)
    return async () => write(async () => {
      await validateEntry(transaction)
      requireValue(!transaction.recurringRuleId || await db.recurring.get(transaction.recurringRuleId), 'The recurring rule no longer exists.')
      for (const share of shares) {
        requireValue(await db.people.get(share.personId), 'A split participant no longer exists.')
        requireValue(!share.settledAccountId || await db.accounts.get(share.settledAccountId), 'A settlement account no longer exists.')
      }
      await db.transactions.add(transaction)
      await db.attachments.bulkAdd(attachments)
      await db.splitShares.bulkAdd(shares)
    })
  })
}
export async function savePerson(input: string, id?: string, archived = false) {
  return write(async () => {
    const old = id ? await db.people.get(id) : undefined
    requireValue(!id || old, 'This person was removed.')
    const name = formatName(input, old?.name)
    const nameLower = name.toLocaleLowerCase('en-IN')
    requireValue(name, 'Enter a person’s name.')
    const duplicate = await db.people.where('nameLower').equals(nameLower).first()
    requireValue(!duplicate || duplicate.id === id, 'That person already exists.')
    const person = record<Person>({ name, nameLower, archived }, old)
    await db.people.put(person)
    return person
  })
}
export async function deletePerson(id: string) {
  await write(async () => {
    requireValue(!(await db.loans.where('personId').equals(id).count()) && !(await db.splitShares.where('personId').equals(id).count()),
      'This person has loans or split shares. Archive them to keep their history.')
    await db.people.delete(id)
  })
}
export async function saveGoal(fields: Entry<Goal>, id?: string) {
  return write(async () => {
    const old = id ? await db.goals.get(id) : undefined
    requireValue(!id || old, 'This goal was removed.')
    requireValue(fields.name.trim() && isMoney(fields.targetAmount), 'Enter a goal name and a positive target.')
    requireValue(!fields.targetDate || isDate(fields.targetDate), 'Enter a valid target date.')
    const saved = id ? goalSaved(await db.goalContributions.where('goalId').equals(id).toArray()) : 0
    const goal = record<Goal>({
      ...fields, name: formatName(fields.name, old?.name),
      completedAt: saved >= fields.targetAmount ? old?.completedAt ?? localTimestamp() : undefined,
    }, old)
    await db.goals.put(goal)
    return goal
  })
}
function updateGoalCompletion(goal: Goal, saved: number) {
  return db.goals.put(record<Goal>({
    ...goal, completedAt: saved >= goal.targetAmount ? goal.completedAt ?? localTimestamp() : undefined,
  }, goal))
}

export async function goalMovement(fields: Entry<GoalContribution>) {
  await write(async () => {
    const goal = await db.goals.get(fields.goalId)
    requireValue(goal, 'This goal no longer exists.')
    requireValue(await db.accounts.get(fields.accountId), 'Choose an account.')
    requireValue(isMoney(fields.amount) && isDate(fields.date), 'Enter a positive amount and a valid date.')
    const saved = goalSaved(await db.goalContributions.where('goalId').equals(goal.id).toArray())
    const nextSaved = saved + (fields.kind === 'withdraw' ? -fields.amount : fields.amount)
    requireValue(nextSaved >= 0, 'The withdrawal exceeds the amount saved in this goal.')
    await db.goalContributions.add(record<GoalContribution>(fields))
    await updateGoalCompletion(goal, nextSaved)
  })
}
export async function deleteGoalMovement(id: string) {
  await write(async () => {
    const movement = await db.goalContributions.get(id)
    if (!movement) return
    const goal = await db.goals.get(movement.goalId)
    requireValue(goal, 'This goal no longer exists.')
    const remaining = (await db.goalContributions.where('goalId').equals(goal.id).toArray())
      .filter((item) => item.id !== id)
    const saved = goalSaved(remaining)
    requireValue(saved >= 0, 'Delete enough withdrawals for this goal first. Removing this contribution would leave its savings negative.')
    await db.goalContributions.delete(id)
    await updateGoalCompletion(goal, saved)
  })
}
export async function deleteGoal(id: string) {
  await write(async () => {
    await db.goalContributions.where('goalId').equals(id).delete()
    await db.goals.delete(id)
  })
}
export async function saveLoan(fields: Entry<Loan>, id?: string) {
  await write(async () => {
    const old = id ? await db.loans.get(id) : undefined
    requireValue(!id || old, 'This loan was removed.')
    requireValue(await db.people.get(fields.personId), 'Choose a person.')
    requireValue(await db.accounts.get(fields.accountId), 'Choose an account.')
    requireValue(isMoney(fields.amount) && isDate(fields.date) && (!fields.dueDate || isDate(fields.dueDate)),
      'Enter a positive amount and valid dates.')
    const loan = record<Loan>({ ...fields, writtenOff: old?.writtenOff ?? 0 }, old)
    const payments = old ? await db.loanPayments.where('loanId').equals(old.id).toArray() : []
    requireValue(loanState(loan, payments).outstanding >= 0, 'The amount must cover repayments and any write-off.')
    await db.loans.put(loan)
  })
}
export async function savePayment(fields: Entry<LoanPayment>, id?: string, settleFull = false) {
  await write(async () => {
    const loan = await db.loans.get(fields.loanId)
    const old = id ? await db.loanPayments.get(id) : undefined
    requireValue(loan && (!id || old?.loanId === loan.id), 'This loan or repayment was removed.')
    requireValue(await db.accounts.get(fields.accountId), 'Choose an account.')
    const payments = (await db.loanPayments.where('loanId').equals(loan.id).toArray()).filter((item) => item.id !== id)
    const available = loanState(loan, payments).outstanding
    const amount = settleFull ? available : fields.amount
    requireValue(isMoney(amount) && isDate(fields.date), 'Enter a positive amount and a valid date.')
    requireValue(amount <= available, 'The repayment exceeds the outstanding amount.')
    await db.loanPayments.put(record<LoanPayment>({ ...fields, amount }, old))
  })
}
export async function writeOff(id: string) {
  await write(async () => {
    const loan = await db.loans.get(id)
    if (!loan) return
    const { outstanding } = loanState(loan, await db.loanPayments.where('loanId').equals(id).toArray())
    if (outstanding > 0) await db.loans.put(record<Loan>({ ...loan, writtenOff: loan.writtenOff + outstanding }, loan))
  })
}
export async function deleteLoan(id: string) {
  await write(async () => {
    await db.loanPayments.where('loanId').equals(id).delete()
    await db.loans.delete(id)
  })
}
export function deleteLoanPayment(id: string) {
  return db.loanPayments.delete(id)
}
export async function settleShares(ids: string[], accountId?: string, date?: string) {
  await write(async () => {
    if (accountId) {
      requireValue(date && isDate(date), 'Choose a valid settlement date.')
      requireValue(await db.accounts.get(accountId), 'Choose a receiving account.')
    }
    const shares = (await db.splitShares.bulkGet(ids)).filter((item) => item !== undefined)
    await db.splitShares.bulkPut(shares.filter((share) => accountId ? !share.settledAt : share.settledAt).map((share) =>
      record<SplitShare>({ ...share, settledAccountId: accountId, settledAt: accountId ? date : undefined }, share)))
  })
}
