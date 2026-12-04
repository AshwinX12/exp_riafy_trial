import type { Loan, LoanPayment } from './model'
import { today } from './dates'

export function loanState(loan: Loan, payments: LoanPayment[], on = today()) {
  const repaid = payments.reduce((sum, payment) => sum + (payment.loanId === loan.id ? payment.amount : 0), 0)
  const outstanding = loan.amount - repaid - loan.writtenOff
  return {
    repaid, outstanding, status: outstanding <= 0 ? 'settled' : repaid > 0 ? 'partial' : 'pending',
    overdue: Boolean(loan.dueDate && loan.dueDate < on && outstanding > 0),
  }
}
