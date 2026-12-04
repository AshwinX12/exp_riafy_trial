import type { Ledger } from '../domain/model'
import { label } from '../domain/dates'
import { moneyInput } from '../domain/money'
import { activityEntries, isMoneyMovement } from '../domain/activity'

function cell(value = '') {
  const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function transactionsCsv(ledger: Ledger) {
  const categories = new Map(ledger.categories.map(({ id, name }) => [id, name]))
  const subcategories = new Map(ledger.subcategories.map(({ id, name }) => [id, name]))
  const accounts = new Map(ledger.accounts.map(({ id, name }) => [id, name]))
  const rows = activityEntries(ledger).map((tx) => [
    isMoneyMovement(tx) ? tx.movementLabel : tx.type, tx.title, moneyInput(tx.amount), categories.get(tx.categoryId ?? ''), subcategories.get(tx.subcategoryId ?? ''),
    tx.toAccountId ? (accounts.get(tx.accountId) ?? '') + ' → ' + (accounts.get(tx.toAccountId) ?? '') : accounts.get(tx.accountId),
    tx.paymentMethod ? label(tx.paymentMethod) : '', tx.occurredAt.slice(0, 10), tx.occurredAt.slice(11), tx.note,
  ])
  return '\uFEFF' + [
    'Type,Title,Amount (₹),Category,Subcategory,Account,Payment method,Date,Time,Note',
    ...rows.map((row) => row.map(cell).join(',')),
  ].join('\r\n') + '\r\n'
}
