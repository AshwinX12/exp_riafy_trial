import Dexie, { type EntityTable } from 'dexie'
import type { Base, Entry, Ledger, LedgerTable } from '../domain/model'
import { localTimestamp } from '../domain/dates'

export const indexes = {
  transactions: 'id, type, occurredAt, categoryId, subcategoryId, accountId, toAccountId, recurringRuleId',
  categories: 'id, kind, &[kind+name]',
  subcategories: 'id, categoryId, &[categoryId+name]',
  accounts: 'id',
  budgets: 'id, &categoryId',
  recurring: 'id',
  goals: 'id',
  goalContributions: 'id, goalId, accountId',
  attachments: 'id, transactionId',
  people: 'id, &nameLower',
  loans: 'id, personId, direction, accountId, dueDate',
  loanPayments: 'id, loanId, accountId',
  splitShares: 'id, transactionId, personId',
}
export const ledgerTables = Object.keys(indexes) as LedgerTable[]
type Tables = { [K in LedgerTable]: EntityTable<Ledger[K][number], 'id'> }
export interface Meta { key: string; value: unknown }
export function openLedger(name = 'expense-manager-web') {
  const database = new Dexie(name) as Dexie & Tables & { meta: EntityTable<Meta, 'key'> }
  database.version(1).stores({ ...indexes, meta: 'key' })
  return database
}
export const db = openLedger()

export function record<T extends Base>(fields: Entry<T>, previous?: Base, id = crypto.randomUUID() as string): T {
  const timestamp = localTimestamp()
  const updatedAt = previous && previous.updatedAt >= timestamp
    ? localTimestamp(new Date(new Date(previous.updatedAt).getTime() + 1))
    : timestamp
  return { ...fields, id: previous?.id ?? id, createdAt: previous?.createdAt ?? updatedAt, updatedAt } as T
}
export async function getMeta<T>(key: string) {
  return (await db.meta.get(key))?.value as T | undefined
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}
