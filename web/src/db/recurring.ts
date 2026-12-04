import type { Entry, RecurringRule, Transaction } from '../domain/model'
import { today } from '../domain/dates'
import { isDate } from '../domain/dates'
import { occurrenceId, pendingOccurrences } from '../domain/recurrence'
import { formatTitle } from '../domain/text'
import { db, record } from './db'
import { requireValue, validateEntry, write } from './integrity'

export function withLock<T>(name: string, operation: () => Promise<T>): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(name, async () => await operation())
    : operation()
}

export async function saveRule(fields: Entry<RecurringRule>, id?: string) {
  return write(async () => {
    const previous = id ? await db.recurring.get(id) : undefined
    requireValue(!id || previous, 'This rule was removed.')
    requireValue(isDate(fields.startDate) && (!fields.endDate || (isDate(fields.endDate) && fields.endDate >= fields.startDate)),
      'Choose a valid start date and an end date on or after it.')
    const title = formatTitle(fields.title, previous?.title)
    await validateEntry({ ...fields, title, occurredAt: fields.startDate + 'T09:00' })
    const rule = record<RecurringRule>({
      type: fields.type, title, amount: fields.amount, categoryId: fields.categoryId,
      subcategoryId: fields.subcategoryId, accountId: fields.accountId, paymentMethod: fields.paymentMethod,
      note: fields.note, frequency: fields.frequency, startDate: fields.startDate, endDate: fields.endDate,
      lastGeneratedOn: previous?.lastGeneratedOn, active: fields.active,
    }, previous)
    await db.recurring.put(rule)
    return rule
  })
}

export async function deleteRule(id: string) {
  await write(async () => {
    const transactions = await db.transactions.where('recurringRuleId').equals(id).toArray()
    await db.transactions.bulkPut(transactions.map((tx) => record<Transaction>({ ...tx, recurringRuleId: undefined }, tx)))
    await db.recurring.delete(id)
  })
}

export async function generateRecurring(confirmBacklog: (rule: RecurringRule) => boolean, on = today()) {
  return withLock('expense-manager-recurring', async () => {
    let generated = 0
    for (const candidate of await db.recurring.toArray()) {
      const approvedBacklog = pendingOccurrences(candidate, on, 367).length > 366 && confirmBacklog(candidate)
      generated += await write(async () => {
        const rule = await db.recurring.get(candidate.id)
        if (!rule) return 0
        let dates = pendingOccurrences(rule, on, 367)
        if (dates.length > 366) {
          if (!approvedBacklog) return 0
          dates = pendingOccurrences(rule, on)
        }
        if (!dates.length) return 0
        const ids = dates.map((date) => occurrenceId(rule.id, date))
        const existing = await db.transactions.bulkGet(ids)
        const transactions = dates.flatMap((date, index) => existing[index] ? [] : [record<Transaction>({
          type: rule.type, title: rule.title, amount: rule.amount, categoryId: rule.categoryId,
          subcategoryId: rule.subcategoryId, accountId: rule.accountId, paymentMethod: rule.paymentMethod,
          note: rule.note, occurredAt: date + 'T09:00', recurringRuleId: rule.id,
        }, undefined, ids[index])])
        await db.transactions.bulkAdd(transactions)
        await db.recurring.put(record<RecurringRule>({ ...rule, lastGeneratedOn: dates.at(-1) }, rule))
        return transactions.length
      })
    }
    return generated
  })
}
