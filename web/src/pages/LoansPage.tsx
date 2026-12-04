import { useState } from 'react'
import type { Ledger, Loan, LoanPayment } from '../domain/model'
import { deleteLoan, deleteLoanPayment, writeOff } from '../db/integrity'
import { label, readableDate } from '../domain/dates'
import { loanState } from '../domain/loans'
import { money } from '../domain/money'
import { LoanForm, RepaymentForm } from '../components/LoanForm'
import { ConfirmDialog, Empty, Icon, PageHeading } from '../components/ui'

export function LoansPage({ ledger }: { ledger: Ledger }) {
  const [tab, setTab] = useState<Loan['direction']>('lent')
  const [edit, setEdit] = useState<Loan | null>()
  const [repayment, setRepayment] = useState<{ loan: Loan; payment?: LoanPayment; full?: boolean }>()
  const [confirm, setConfirm] = useState<{ kind: 'loan' | 'repayment' | 'writeOff'; id: string }>()
  const overdue = ledger.loans.filter((loan) => loanState(loan, ledger.loanPayments).overdue).length
  const loans = ledger.loans.filter(({ direction }) => direction === tab).sort((a, b) => b.date.localeCompare(a.date))
  const definitions = {
    loan: { title: 'Delete loan?', detail: 'The loan and its repayments will be removed, reversing their effects on account balances.', action: deleteLoan },
    repayment: { title: 'Delete repayment?', detail: 'The outstanding amount will increase and the movement in the repayment account will be reversed.', action: deleteLoanPayment },
    writeOff: { title: 'Write off remaining balance?', detail: 'The outstanding amount will be forgiven. Account balances stay the same.', action: writeOff },
  }
  return <>
    <PageHeading title="Loans" detail="Track money you’ve lent or borrowed, and keep up with repayments."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Add loan</button>} />
    {overdue > 0 && <p className="banner" role="status">{overdue} overdue {overdue === 1 ? 'loan' : 'loans'}</p>}
    <div className="segmented page-tabs"><button aria-pressed={tab === 'lent'} onClick={() => setTab('lent')}>I lent</button>
      <button aria-pressed={tab === 'borrowed'} onClick={() => setTab('borrowed')}>I borrowed</button></div>
    {!loans.length ? <div className="panel"><Empty title={tab === 'lent' ? 'No money lent yet' : 'No money borrowed yet'} icon="loans">
      <button className="button secondary" onClick={() => setEdit(null)}>Add a loan</button></Empty></div>
      : <div className="cards">{loans.map((loan) => {
        const state = loanState(loan, ledger.loanPayments)
        const payments = ledger.loanPayments.filter(({ loanId }) => loanId === loan.id).sort((a, b) => b.date.localeCompare(a.date))
        return <article className="panel item-card" key={loan.id}>
          <div className="section-line"><h2>{ledger.people.find(({ id }) => id === loan.personId)?.name}</h2>
            <div className="status-pair"><span className={'badge ' + (state.status === 'settled' ? 'active' : '')}>{label(state.status)}</span>
              {state.overdue && <span className="badge alert">Overdue</span>}</div></div>
          <strong className="card-amount">{money(state.outstanding)} <small>outstanding</small></strong>
          <dl className="card-data"><div><dt>Amount</dt><dd>{money(loan.amount)}</dd></div><div><dt>Repaid</dt><dd>{money(state.repaid)}</dd></div>
            {loan.writtenOff > 0 && <div><dt>Written off</dt><dd>{money(loan.writtenOff)}</dd></div>}
            <div><dt>Loan date</dt><dd>{readableDate(loan.date)}</dd></div>{loan.dueDate && <div><dt>Due</dt><dd>{readableDate(loan.dueDate)}</dd></div>}</dl>
          {loan.note && <p className="record-note">{loan.note}</p>}
          {state.outstanding > 0 && <div className="item-actions"><button className="button secondary" onClick={() => setRepayment({ loan })}>Record repayment</button>
            <button className="button secondary" onClick={() => setRepayment({ loan, full: true })}>Settle in full</button></div>}
          {payments.length > 0 && <details className="record-details"><summary>Repayments ({payments.length})</summary>{payments.map((payment) =>
            <div className="subrecord" key={payment.id}><b>{money(payment.amount)}</b><small>{readableDate(payment.date)} · {ledger.accounts.find(({ id }) => id === payment.accountId)?.name}</small>
              {payment.note && <small>{payment.note}</small>}
              <div className="item-actions"><button className="text-button" onClick={() => setRepayment({ loan, payment })}>Edit repayment</button>
                <button className="text-button danger-text" onClick={() => setConfirm({ kind: 'repayment', id: payment.id })}>Delete repayment</button></div></div>)}</details>}
          <div className="item-actions"><button className="text-button" onClick={() => setEdit(loan)}>Edit loan</button>
            {state.outstanding > 0 && <button className="text-button" onClick={() => setConfirm({ kind: 'writeOff', id: loan.id })}>Write off remaining</button>}
            <button className="text-button danger-text" onClick={() => setConfirm({ kind: 'loan', id: loan.id })}>Delete loan</button></div>
        </article>
      })}</div>}
    {edit !== undefined && <LoanForm ledger={ledger} loan={edit ?? undefined} direction={tab} close={() => setEdit(undefined)} />}
    {repayment && <RepaymentForm ledger={ledger} {...repayment} close={() => setRepayment(undefined)} />}
    {confirm && <ConfirmDialog title={definitions[confirm.kind].title} detail={definitions[confirm.kind].detail}
      confirmText={confirm.kind === 'writeOff' ? 'Write off' : 'Delete'} onClose={() => setConfirm(undefined)}
      onConfirm={async () => { await definitions[confirm.kind].action(confirm.id); setConfirm(undefined) }} />}
  </>
}
