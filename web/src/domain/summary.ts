import { getDaysInMonth, parseISO } from 'date-fns'
import type { SplitShare, Transaction } from './model'
import { indexShares, othersTotal } from './splits'
import { today } from './dates'

export function summarize(transactions: Transaction[], shares: SplitShare[]) {
  const result = {
    income: 0, expense: 0, net: 0, count: 0, unsettled: 0,
    expenseCategories: new Map<string, number>(), incomeCategories: new Map<string, number>(),
    subcategories: new Map<string, Map<string, number>>(), days: new Map<string, number>(),
  }
  const indexed = indexShares(shares)
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value)
  for (const tx of transactions) {
    if (tx.type === 'income') {
      result.income += tx.amount
      add(result.incomeCategories, tx.categoryId ?? '', tx.amount)
    }
    if (tx.type === 'expense') {
      const splits = indexed.get(tx.id) ?? []
      const amount = tx.amount - othersTotal(splits)
      result.expense += amount
      result.count++
      result.unsettled += othersTotal(splits.filter(({ settledAt }) => !settledAt))
      const categoryId = tx.categoryId ?? ''
      add(result.expenseCategories, categoryId, amount)
      const subcategories = result.subcategories.get(categoryId) ?? new Map<string, number>()
      add(subcategories, tx.subcategoryId ?? '', amount)
      result.subcategories.set(categoryId, subcategories)
      add(result.days, tx.occurredAt.slice(0, 10), amount)
    }
  }
  result.net = result.income - result.expense
  return result
}

export function monthDays(month: string, on = today()) {
  const last = getDaysInMonth(parseISO(month + '-01'))
  return month === on.slice(0, 7) ? Number(on.slice(-2)) : month < on.slice(0, 7) ? last : 0
}
