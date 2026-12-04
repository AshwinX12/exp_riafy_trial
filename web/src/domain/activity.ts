import type { Ledger, Transaction } from './model'

export const movementLabels = {
  goal: 'Goal movements',
  loan: 'Loans and repayments',
  settlement: 'Split settlements',
}

export interface MoneyMovement extends Omit<Transaction, 'type' | 'recurringRuleId'> {
  type: keyof typeof movementLabels
  movementLabel: string
  direction: 'in' | 'out'
  sourceId: string
  recordId: string
  recordTable: 'goalContributions' | 'loans' | 'loanPayments' | 'splitShares'
}

export type ActivityEntry = Transaction | MoneyMovement

export function isMoneyMovement(entry: ActivityEntry): entry is MoneyMovement {
  return 'movementLabel' in entry
}

export function moneyMovements(ledger: Ledger): MoneyMovement[] {
  const goals = new Map(ledger.goals.map(({ id, name }) => [id, name]))
  const people = new Map(ledger.people.map(({ id, name }) => [id, name]))
  const loans = new Map(ledger.loans.map((loan) => [loan.id, loan]))
  const expenses = new Map(ledger.transactions.map(({ id, title }) => [id, title]))
  const movements: MoneyMovement[] = []
  for (const item of ledger.goalContributions) {
    const adding = item.kind === 'add'
    movements.push({
      ...item, id: 'goal:' + item.id, sourceId: item.goalId, type: 'goal', occurredAt: item.date,
      recordId: item.id, recordTable: 'goalContributions',
      title: (adding ? 'Added to ' : 'Withdrew from ') + (goals.get(item.goalId) ?? 'goal'),
      movementLabel: adding ? 'Goal contribution' : 'Goal withdrawal', direction: adding ? 'out' : 'in',
    })
  }
  for (const loan of ledger.loans) {
    const lent = loan.direction === 'lent'
    movements.push({
      ...loan, id: 'loan:' + loan.id, sourceId: loan.id, type: 'loan', occurredAt: loan.date,
      recordId: loan.id, recordTable: 'loans',
      title: (lent ? 'Lent to ' : 'Borrowed from ') + (people.get(loan.personId) ?? 'person'),
      movementLabel: lent ? 'Money lent' : 'Money borrowed', direction: lent ? 'out' : 'in',
    })
  }
  for (const payment of ledger.loanPayments) {
    const loan = loans.get(payment.loanId)
    if (!loan) continue
    const received = loan.direction === 'lent'
    movements.push({
      ...payment, id: 'repayment:' + payment.id, sourceId: loan.id, type: 'loan', occurredAt: payment.date,
      recordId: payment.id, recordTable: 'loanPayments',
      title: (received ? 'Repayment from ' : 'Repayment to ') + (people.get(loan.personId) ?? 'person'),
      movementLabel: received ? 'Loan repayment received' : 'Loan repayment paid', direction: received ? 'in' : 'out',
    })
  }
  for (const share of ledger.splitShares) {
    if (!share.settledAt || !share.settledAccountId) continue
    movements.push({
      ...share, id: 'settlement:' + share.id, sourceId: share.transactionId, type: 'settlement',
      recordId: share.id, recordTable: 'splitShares',
      occurredAt: share.settledAt, title: 'Settlement from ' + (people.get(share.personId) ?? 'participant'),
      movementLabel: 'Split settlement', accountId: share.settledAccountId, amount: share.share,
      note: expenses.get(share.transactionId), direction: 'in',
    })
  }
  return movements
}

export function activityEntries(ledger: Ledger): ActivityEntry[] {
  return [...ledger.transactions, ...moneyMovements(ledger)]
}

export function cashFlow(entry: ActivityEntry, accountId?: string) {
  if (entry.type === 'transfer') {
    if (!accountId) return 0
    if (entry.toAccountId === accountId) return entry.amount
  }
  if (accountId && entry.accountId !== accountId) return 0
  if (isMoneyMovement(entry)) return entry.direction === 'in' ? entry.amount : -entry.amount
  return entry.type === 'income' ? entry.amount : -entry.amount
}
