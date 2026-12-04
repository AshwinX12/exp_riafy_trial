import { addMonths, endOfWeek, format, startOfWeek } from 'date-fns'
import type { Ledger } from './model'
import { activityEntries, isMoneyMovement, type ActivityEntry } from './activity'
import { today } from './dates'
import { money, moneyInput } from './money'
import { indexShares } from './splits'

export const sortOptions = {
  newest: 'Date · newest first', oldest: 'Date · oldest first', high: 'Amount · high to low',
  low: 'Amount · low to high', category: 'Category · A–Z', title: 'Title · A–Z',
}
export const datePresets = { all: 'All time', today: 'Today', week: 'This week', month: 'This month', last: 'Last month', custom: 'Custom range' }
export function filterTransactions(ledger: Ledger, params: URLSearchParams, now = new Date()) {
  return filterEntries(ledger.transactions, ledger, params, now)
}

export function filterActivity(ledger: Ledger, params: URLSearchParams, entries = activityEntries(ledger), now = new Date()) {
  return filterEntries(entries, ledger, params, now)
}

function filterEntries<T extends ActivityEntry>(entries: T[], ledger: Ledger, params: URLSearchParams, now: Date) {
  const names = <T extends { id: string; name: string }>(items: T[]) => new Map(items.map(({ id, name }) => [id, name]))
  const category = names(ledger.categories)
  const subcategory = names(ledger.subcategories)
  const account = names(ledger.accounts)
  const person = names(ledger.people)
  const shares = indexShares(ledger.splitShares)
  const types = params.getAll('type')
  const categories = params.getAll('category')
  const subcategories = params.getAll('subcategory')
  const accountId = params.get('account')
  const payment = params.get('payment')
  const split = params.get('split')
  const needle = params.get('q')?.trim().toLocaleLowerCase('en-IN') ?? ''
  let from = '', to = ''
  switch (params.get('range')) {
    case 'today': from = to = today(now); break
    case 'week':
      from = today(startOfWeek(now, { weekStartsOn: 1 }))
      to = today(endOfWeek(now, { weekStartsOn: 1 }))
      break
    case 'month': from = format(now, 'yyyy-MM'); to = from + '-31'; break
    case 'last': from = format(addMonths(now, -1), 'yyyy-MM'); to = from + '-31'; break
    case 'custom': from = params.get('from') ?? ''; to = params.get('to') ?? ''; break
  }
  const categoryName = (entry: ActivityEntry) => isMoneyMovement(entry)
    ? entry.movementLabel : category.get(entry.categoryId ?? '') ?? 'Transfer'
  const matches = entries.filter((tx) => {
    if (types.length && !types.includes(tx.type)) return false
    if (categories.length && !categories.includes(tx.categoryId ?? '')) return false
    if (subcategories.length && !subcategories.includes(tx.subcategoryId ?? '')) return false
    if (accountId && tx.accountId !== accountId && tx.toAccountId !== accountId) return false
    if (payment && tx.paymentMethod !== payment) return false
    const date = tx.occurredAt.slice(0, 10)
    if ((from && date < from) || (to && date > to)) return false
    const parts = shares.get(tx.id) ?? []
    const unsettled = parts.some((share) => !share.settledAt)
    if (split === 'unsettled' && !unsettled) return false
    if (split === 'settled' && (!parts.length || unsettled)) return false
    if (split === 'none' && parts.length) return false
    if (!needle) return true
    return [
      tx.title, tx.note, categoryName(tx), subcategory.get(tx.subcategoryId ?? ''),
      account.get(tx.accountId), account.get(tx.toAccountId ?? ''), money(tx.amount), moneyInput(tx.amount),
      ...parts.map((share) => person.get(share.personId)),
    ].some((field) => field?.toLocaleLowerCase('en-IN').includes(needle))
  })
  const sortTime = (entry: ActivityEntry) => isMoneyMovement(entry) && entry.updatedAt.startsWith(entry.occurredAt + 'T')
    ? entry.updatedAt.slice(0, 16) : entry.occurredAt
  const recent = (a: ActivityEntry, b: ActivityEntry) => sortTime(b).localeCompare(sortTime(a)) || b.createdAt.localeCompare(a.createdAt)
  switch (params.get('sort')) {
    case 'oldest': return matches.sort((a, b) => recent(b, a))
    case 'high': return matches.sort((a, b) => b.amount - a.amount || recent(a, b))
    case 'low': return matches.sort((a, b) => a.amount - b.amount || recent(a, b))
    case 'category': return matches.sort((a, b) => categoryName(a).localeCompare(categoryName(b), 'en-IN') || recent(a, b))
    case 'title': return matches.sort((a, b) => a.title.localeCompare(b.title, 'en-IN', { sensitivity: 'base' }) || recent(a, b))
    default: return matches.sort(recent)
  }
}
