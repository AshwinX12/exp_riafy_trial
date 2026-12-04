import type { Ledger } from './model'
export function personBalances(ledger: Ledger) {
  const result = new Map(ledger.people.map(({ id }) => [id, 0]))
  const repaid = new Map<string, number>()
  for (const payment of ledger.loanPayments) repaid.set(payment.loanId, (repaid.get(payment.loanId) ?? 0) + payment.amount)
  for (const loan of ledger.loans) {
    const outstanding = loan.amount - loan.writtenOff - (repaid.get(loan.id) ?? 0)
    result.set(loan.personId, (result.get(loan.personId) ?? 0) + (loan.direction === 'lent' ? outstanding : -outstanding))
  }
  for (const share of ledger.splitShares) {
    if (!share.settledAt) result.set(share.personId, (result.get(share.personId) ?? 0) + share.share)
  }
  return result
}

export function peopleTotals(balances: Map<string, number>) {
  const net = [...balances.values()]
  return {
    owed: net.reduce((sum, value) => sum + Math.max(0, value), 0),
    owing: net.reduce((sum, value) => sum + Math.max(0, -value), 0),
  }
}
