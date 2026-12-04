import { z } from 'zod'
import { ledgerTables } from '../db/db'
import { accountKinds, entryTypes, frequencies, paymentMethods, transactionTypes } from '../domain/model'
import type { Ledger } from '../domain/model'
import { isDate, isMinute, isTimestamp } from '../domain/dates'
import { maxPaise } from '../domain/money'
import { maxAttachmentBytes, storedAttachmentTypes } from '../domain/attachments'
import { goalSaved } from '../domain/goals'
import { loanState } from '../domain/loans'
import { indexShares, othersTotal } from '../domain/splits'
import { requireValue } from '../db/integrity'
import { fallbackNames } from '../db/seed'

const id = z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/)
const isoDate = z.string().refine(isDate, 'Enter a valid ISO date.')
const timestamp = z.string().refine(isTimestamp, 'Enter a valid local timestamp.')
const base = z.object({ id, createdAt: timestamp, updatedAt: timestamp })
const name = z.string().trim().min(1)
const title = z.string().trim().min(1).max(80)
const amount = z.number().int().min(1).max(maxPaise)
const note = z.string().max(2000).optional()
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const entryFields = {
  title, amount, categoryId: id.optional(), subcategoryId: id.optional(), accountId: id,
  paymentMethod: z.enum(paymentMethods).optional(), note,
}

const schemas = {
  transactions: base.extend({
    ...entryFields, type: z.enum(transactionTypes), occurredAt: z.string().refine(isMinute),
    toAccountId: id.optional(), recurringRuleId: id.optional(),
  }),
  categories: base.extend({ name, color, kind: z.enum(entryTypes) }),
  subcategories: base.extend({ categoryId: id, name }),
  accounts: base.extend({
    name, color, kind: z.enum(accountKinds), openingBalance: z.number().int().min(-maxPaise).max(maxPaise),
    isDefault: z.boolean(), archived: z.boolean(),
  }),
  budgets: base.extend({ categoryId: id, limit: amount }),
  recurring: base.extend({
    ...entryFields, type: z.enum(entryTypes), categoryId: id, frequency: z.enum(frequencies),
    startDate: isoDate, endDate: isoDate.optional(), lastGeneratedOn: isoDate.optional(), active: z.boolean(),
  }),
  goals: base.extend({ name, targetAmount: amount, targetDate: isoDate.optional(), color, completedAt: timestamp.optional(), archived: z.boolean() }),
  goalContributions: base.extend({
    goalId: id, accountId: id, amount, kind: z.enum(['add', 'withdraw']), date: isoDate, note,
  }),
  attachments: base.extend({
    transactionId: id, name, mimeType: z.enum(storedAttachmentTypes), size: z.number().int().min(1).max(maxAttachmentBytes), file: z.string(),
  }),
  people: base.extend({ name, nameLower: name, archived: z.boolean() }),
  loans: base.extend({
    personId: id, direction: z.enum(['lent', 'borrowed']), amount, date: isoDate, dueDate: isoDate.optional(),
    accountId: id, writtenOff: z.number().int().min(0).max(maxPaise), note,
  }),
  loanPayments: base.extend({ loanId: id, amount, date: isoDate, accountId: id, note }),
  splitShares: base.extend({ transactionId: id, personId: id, share: amount, settledAt: isoDate.optional(), settledAccountId: id.optional() }),
}
const manifest = z.object({
  app: z.literal('expense-manager-web'), schemaVersion: z.literal(1), exportedAt: timestamp,
  counts: z.record(z.string(), z.number().int().nonnegative()),
  transactions: schemas.transactions.array(), categories: schemas.categories.array(), subcategories: schemas.subcategories.array(),
  accounts: schemas.accounts.array(), budgets: schemas.budgets.array(), recurring: schemas.recurring.array(),
  goals: schemas.goals.array(), goalContributions: schemas.goalContributions.array(), attachments: schemas.attachments.array(),
  people: schemas.people.array(), loans: schemas.loans.array(), loanPayments: schemas.loanPayments.array(),
  splitShares: schemas.splitShares.array(),
})
export type Manifest = z.infer<typeof manifest>
export type AttachmentEntry = Manifest['attachments'][number]

export function attachmentPath(attachment: { id: string; name: string }, revision?: string) {
  const prefix = attachment.id + '-' + (revision ? revision.replace(/\D/g, '') + '-' : '')
  const nameLength = revision ? Math.min(80, 240 - prefix.length) : 80
  const cleanName = [...attachment.name].slice(0, nameLength).join('').replace(/[^a-zA-Z0-9._-]/g, '_') || 'file'
  return 'attachments/' + prefix + cleanName
}
export function parseManifest(input: unknown): Manifest {
  const header = z.object({ app: z.literal('expense-manager-web'), schemaVersion: z.number().int() }).safeParse(input)
  requireValue(header.success, 'This file is not an Expense Manager backup.')
  requireValue(header.data.schemaVersion === 1, 'This backup uses an unsupported schema version.')
  const output = manifest.safeParse(input)
  if (!output.success) {
    const issue = output.error.issues[0]
    throw new Error('Invalid backup field ' + issue.path.join('.') + '. ' + issue.message)
  }
  for (const table of ledgerTables) {
    const entries = output.data[table]
    requireValue(entries.length === output.data.counts[table], 'Record count mismatch for ' + table + '.')
    unique(entries.map(({ id: recordId }) => recordId), 'record IDs in ' + table)
  }
  for (const item of output.data.attachments) {
    requireValue(item.file === attachmentPath(item) || item.file === attachmentPath(item, item.updatedAt),
      'Invalid attachment path for ' + item.name + '.')
  }
  return output.data
}
function unique(keys: string[], description: string) {
  requireValue(new Set(keys).size === keys.length, 'Duplicate ' + description + '.')
}
export function validateLedger(data: Ledger, imported?: Manifest) {
  const ids = <T extends { id: string }>(entries: T[]) => new Map(entries.map((item) => [item.id, item]))
  const account = ids(data.accounts)
  const category = ids(data.categories)
  const subcategory = ids(data.subcategories)
  const rule = ids(data.recurring)
  const transaction = ids(data.transactions)
  const goal = ids(data.goals)
  const loan = ids(data.loans)
  const person = ids(data.people)
  const shares = indexShares(data.splitShares)
  const defaults = data.accounts.filter((item) => item.isDefault)
  requireValue(defaults.length === 1 && !defaults[0].archived, 'Choose one active default account.')
  for (const source of imported ? [data, imported] : [data]) {
    unique(source.categories.map((item) => JSON.stringify([item.kind, item.name])), 'category names')
    unique(source.subcategories.map((item) => JSON.stringify([item.categoryId, item.name])), 'subcategory names')
    unique(source.people.map((item) => item.nameLower), 'person names')
    unique(source.budgets.map((item) => item.categoryId), 'budget categories')
    unique(source.splitShares.map((item) => JSON.stringify([item.transactionId, item.personId])), 'participants on an expense')
  }
  for (const kind of entryTypes) requireValue(data.categories.some((item) => item.kind === kind && item.name === fallbackNames[kind]),
    'The ' + fallbackNames[kind] + ' fallback category is missing.')
  const entries = <K extends keyof Ledger>(name: K) => [...data[name], ...(imported?.[name] ?? [])] as
    (Ledger[K][number] | Manifest[K][number])[]
  for (const item of entries('people')) requireValue(item.name.toLocaleLowerCase('en-IN') === item.nameLower, 'Inconsistent person name.')
  for (const item of entries('subcategories')) requireValue(category.has(item.categoryId), 'A subcategory refers to a missing category.')
  for (const item of [...entries('transactions'), ...entries('recurring')]) {
    requireValue(account.has(item.accountId), 'An entry refers to a missing account.')
    if (item.type === 'transfer') {
      requireValue('toAccountId' in item && item.toAccountId && account.has(item.toAccountId) && item.accountId !== item.toAccountId,
        'A transfer needs two different accounts.')
      requireValue(!item.categoryId && !item.subcategoryId && !item.paymentMethod, 'A transfer contains a category or payment method.')
    } else {
      requireValue(item.categoryId && category.get(item.categoryId)?.kind === item.type, 'An entry has a missing or incompatible category.')
      requireValue(!item.subcategoryId || subcategory.get(item.subcategoryId)?.categoryId === item.categoryId, 'An entry has an incompatible subcategory.')
      requireValue(!('toAccountId' in item) || !item.toAccountId, 'Only transfers can have a destination account.')
    }
  }
  for (const item of entries('transactions')) requireValue(!item.recurringRuleId || rule.has(item.recurringRuleId), 'A generated transaction refers to a missing rule.')
  for (const item of entries('recurring')) requireValue(!item.endDate || item.endDate >= item.startDate, 'A recurring rule has an invalid date range.')
  for (const item of entries('budgets')) requireValue(item.categoryId === 'overall' || category.get(item.categoryId)?.kind === 'expense', 'A budget refers to an invalid expense category.')
  for (const item of entries('goalContributions')) requireValue(goal.has(item.goalId) && account.has(item.accountId), 'A contribution refers to a missing goal or account.')
  for (const item of data.goals) requireValue(goalSaved(data.goalContributions, item.id) >= 0, 'Withdrawals exceed a goal’s contributions.')
  for (const item of entries('loans')) {
    requireValue(person.has(item.personId) && account.has(item.accountId), 'A loan refers to a missing person or account.')
    requireValue(item.writtenOff <= item.amount, 'A write-off exceeds the loan amount.')
  }
  for (const item of data.loans) {
    requireValue(loanState(item, data.loanPayments).outstanding >= 0, 'Repayments and write-offs exceed a loan’s amount.')
  }
  for (const item of entries('loanPayments')) requireValue(loan.has(item.loanId) && account.has(item.accountId), 'A repayment refers to a missing loan or account.')
  for (const item of entries('splitShares')) {
    requireValue(transaction.get(item.transactionId)?.type === 'expense' && person.has(item.personId), 'A split refers to a missing expense or person.')
    requireValue(Boolean(item.settledAt) === Boolean(item.settledAccountId) &&
      (!item.settledAccountId || account.has(item.settledAccountId)), 'A split has an invalid settlement.')
  }
  for (const [txId, group] of shares) requireValue(othersTotal(group) <= transaction.get(txId)!.amount, 'Split shares exceed the expense amount.')
  for (const source of imported ? [data, imported] : [data]) {
    const fileCounts = new Map<string, number>()
    for (const item of source.attachments) {
      requireValue(transaction.has(item.transactionId), 'An attachment refers to a missing transaction.')
      const count = (fileCounts.get(item.transactionId) ?? 0) + 1
      requireValue(count <= 5, 'A transaction has more than five attachments.')
      fileCounts.set(item.transactionId, count)
    }
  }
}
