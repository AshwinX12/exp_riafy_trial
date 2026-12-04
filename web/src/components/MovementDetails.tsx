import { useState } from 'react'
import { Link } from 'react-router-dom'
import { deleteGoalMovement, deleteLoan, deleteLoanPayment, settleShares } from '../db/integrity'
import type { MoneyMovement } from '../domain/activity'
import { readableDate } from '../domain/dates'
import { money } from '../domain/money'
import { ConfirmDialog, Dialog, useFeedback } from './ui'

const deletion = {
  goalContributions: {
    title: 'Delete goal movement?',
    detail: 'This will reverse the movement in the account and update the amount saved toward the goal.',
    action: deleteGoalMovement,
  },
  loans: {
    title: 'Delete loan?',
    detail: 'This will remove the loan and its repayments and reverse their effects on account balances.',
    action: deleteLoan,
  },
  loanPayments: {
    title: 'Delete repayment?',
    detail: 'This will reverse the repayment in its account and increase the amount outstanding on the loan.',
    action: deleteLoanPayment,
  },
  splitShares: {
    title: 'Delete settlement?',
    detail: 'This will mark the share as unsettled again and reverse the payment in the receiving account.',
    action: (id: string) => settleShares([id]),
  },
}

export function MovementDetails({ movement, account, expenseUrl, close }: {
  movement: MoneyMovement; account?: string; expenseUrl: string; close: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const feedback = useFeedback()
  const removal = deletion[movement.recordTable]
  const source = {
    goal: { label: 'View goals', to: '/goals' },
    loan: { label: 'View loans', to: '/loans' },
    settlement: { label: 'View split expense', to: expenseUrl },
  }[movement.type]
  return <Dialog title={movement.title} onClose={close}>
    <dl className="form-body card-data">
      <div><dt>Type</dt><dd>{movement.movementLabel}</dd></div>
      <div><dt>{movement.direction === 'in' ? 'Money in' : 'Money out'}</dt><dd>{money(movement.amount)}</dd></div>
      <div><dt>Account</dt><dd>{account}</dd></div>
      <div><dt>Date</dt><dd>{readableDate(movement.occurredAt)}</dd></div>
      {movement.note && <div><dt>{movement.type === 'settlement' ? 'Expense' : 'Note'}</dt><dd>{movement.note}</dd></div>}
    </dl>
    <div className="dialog-actions movement-actions"><button type="button" className="text-button danger-text" onClick={() => setConfirming(true)}>Delete transaction</button>
      <Link className="button secondary" to={source.to}>{source.label}</Link>
      <button type="button" className="button primary" onClick={close}>Done</button>
    </div>
    {confirming && <ConfirmDialog title={removal.title} detail={removal.detail} onClose={() => setConfirming(false)} onConfirm={async () => {
      await removal.action(movement.recordId)
      close()
      feedback({ text: 'Transaction deleted.' })
    }} />}
  </Dialog>
}
