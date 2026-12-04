import type { Ledger } from './model'
import { cashFlow, moneyMovements } from './activity'
export function accountBalances(ledger: Ledger) {
  const balances = new Map(ledger.accounts.map(({ id, openingBalance }) => [id, openingBalance]))
  function move(id: string, amount: number) {
    balances.set(id, (balances.get(id) ?? 0) + amount)
  }
  for (const tx of ledger.transactions) {
    move(tx.accountId, cashFlow(tx, tx.accountId))
    if (tx.type === 'transfer' && tx.toAccountId) move(tx.toAccountId, tx.amount)
  }
  for (const movement of moneyMovements(ledger)) move(movement.accountId, cashFlow(movement))
  return balances
}

export function netWorth(ledger: Ledger, balances = accountBalances(ledger)) {
  return ledger.accounts.reduce((total, account) => total + (account.archived ? 0 : balances.get(account.id) ?? 0), 0)
}
