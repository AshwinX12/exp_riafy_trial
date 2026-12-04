import { useState } from 'react'
import type { Ledger, Loan, LoanPayment } from '../domain/model'
import { today } from '../domain/dates'
import { money, moneyInput, parseMoney } from '../domain/money'
import { saveLoan, savePayment } from '../db/integrity'
import { loanState } from '../domain/loans'
import { PersonPicker } from './PersonPicker'
import { AccountOptions, ActionForm, AmountField, Dialog, Field, defaultAccount, formOptional, formText } from './ui'

export function LoanForm({ ledger, loan, direction, close }: { ledger: Ledger; loan?: Loan; direction: Loan['direction']; close: () => void }) {
  const [personId, setPersonId] = useState(loan?.personId ?? '')
  return <Dialog title={loan ? 'Edit loan' : 'Add loan'} onClose={close}>
    <ActionForm onCancel={close} disabled={!personId} onSave={async (data) => {
      await saveLoan({
        personId, direction: formText(data, 'direction') as Loan['direction'],
        amount: parseMoney(formText(data, 'amount')) ?? 0, accountId: formText(data, 'account'),
        date: formText(data, 'date'), dueDate: formOptional(data, 'due'), note: formOptional(data, 'note'), writtenOff: loan?.writtenOff ?? 0,
      }, loan?.id)
      close()
    }}>
      <PersonPicker people={ledger.people} value={personId} onChange={setPersonId} />
      <div className="form-grid"><Field label="Direction"><select name="direction" defaultValue={loan?.direction ?? direction}><option value="lent">I lent</option><option value="borrowed">I borrowed</option></select></Field>
        <AmountField defaultValue={loan ? moneyInput(loan.amount) : undefined} /></div>
      <Field label="Account"><select name="account" defaultValue={loan?.accountId ?? defaultAccount(ledger.accounts)} required>
        <AccountOptions accounts={ledger.accounts} include={loan?.accountId} /></select></Field>
      <div className="form-grid"><Field label="Date"><input name="date" type="date" required defaultValue={loan?.date ?? today()} /></Field>
        <Field label="Due date"><input name="due" type="date" defaultValue={loan?.dueDate} /></Field></div>
      <Field label="Note"><textarea name="note" rows={2} maxLength={2000} defaultValue={loan?.note} /></Field>
    </ActionForm>
  </Dialog>
}

export function RepaymentForm({ ledger, loan, payment, full, close }: { ledger: Ledger; loan: Loan; payment?: LoanPayment; full?: boolean; close: () => void }) {
  const { outstanding } = loanState(loan, ledger.loanPayments.filter(({ id }) => id !== payment?.id))
  return <Dialog title={payment ? 'Edit repayment' : full ? 'Settle loan in full' : 'Record repayment'} onClose={close}>
    <ActionForm onCancel={close} label={payment ? 'Save changes' : 'Record repayment'} onSave={async (data) => {
      await savePayment({ loanId: loan.id, amount: parseMoney(formText(data, 'amount')) ?? 0, date: formText(data, 'date'),
        accountId: formText(data, 'account'), note: formOptional(data, 'note') }, payment?.id, full)
      close()
    }}>
      <p>{full ? 'Settling' : 'Available to repay'} {money(outstanding)}.</p>
      {!full && <AmountField defaultValue={payment ? moneyInput(payment.amount) : undefined} />}
      <Field label={loan.direction === 'lent' ? 'Receiving account' : 'Paying account'}>
        <select name="account" defaultValue={payment?.accountId ?? defaultAccount(ledger.accounts)} required>
          <AccountOptions accounts={ledger.accounts} include={payment?.accountId} /></select></Field>
      <Field label="Date"><input name="date" type="date" required defaultValue={payment?.date ?? today()} /></Field>
      <Field label="Note"><textarea name="note" rows={2} maxLength={2000} defaultValue={payment?.note} /></Field>
    </ActionForm>
  </Dialog>
}
