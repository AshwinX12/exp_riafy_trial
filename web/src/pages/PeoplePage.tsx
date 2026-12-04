import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Ledger, Person, SplitShare } from '../domain/model'
import { deletePerson, savePerson, settleShares } from '../db/integrity'
import { loanState } from '../domain/loans'
import { peopleTotals, personBalances } from '../domain/people'
import { money } from '../domain/money'
import { readableDate } from '../domain/dates'
import { SettlementForm } from '../components/SettlementForm'
import { ActionForm, ConfirmDialog, Dialog, Empty, Field, Icon, Metric, PageHeading, formText, message, useFeedback } from '../components/ui'

export function PeoplePage({ ledger }: { ledger: Ledger }) {
  const [edit, setEdit] = useState<Person | null>()
  const [confirm, setConfirm] = useState<Person>()
  const [settlement, setSettlement] = useState<SplitShare[]>()
  const balances = personBalances(ledger)
  const totals = peopleTotals(balances)
  const feedback = useFeedback()
  const tx = new Map(ledger.transactions.map((item) => [item.id, item]))
  return <>
    <PageHeading title="People" detail="See who owes you money and what you owe others across loans and shared expenses."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Add person</button>} />
    <div className="metrics two"><Metric title="Total owed to me" amount={totals.owed} tone="income" />
      <Metric title="Total I owe" amount={totals.owing} tone="expense" /></div>
    {!ledger.people.length ? <div className="panel"><Empty title="No people yet" icon="people"><button className="button secondary" onClick={() => setEdit(null)}>Add a person</button></Empty></div>
      : <div className="cards">{[...ledger.people].sort((a, b) => a.name.localeCompare(b.name)).map((person) => {
        const net = balances.get(person.id) ?? 0
        const loans = ledger.loans.filter((loan) => loan.personId === person.id)
        const shares = ledger.splitShares.filter((share) => share.personId === person.id)
        const open = shares.filter(({ settledAt }) => !settledAt)
        return <article className="panel item-card" key={person.id}>
          <div className="section-line"><h2>{person.name}</h2>{person.archived && <span className="badge">Archived</span>}</div>
          <strong className="card-amount">{money(Math.abs(net))}</strong><small>{net > 0 ? 'They owe me' : net < 0 ? 'I owe them' : 'Balanced'}</small>
          {open.length > 0 && <div className="item-actions"><button className="button secondary" onClick={() => setSettlement(open)}>Settle up</button></div>}
          {(loans.length > 0 || shares.length > 0) && <details className="record-details">
            <summary>{loans.length} {loans.length === 1 ? 'loan' : 'loans'} · {open.length} unsettled {open.length === 1 ? 'share' : 'shares'}</summary>
            {loans.map((loan) => <div className="subrecord" key={loan.id}><Link to="/loans">{loan.direction === 'lent' ? 'Lent' : 'Borrowed'} · {readableDate(loan.date)}</Link>
              <small>{money(loanState(loan, ledger.loanPayments).outstanding)} outstanding</small></div>)}
            {shares.map((share) => <div className="subrecord" key={share.id}><Link to={'/transactions/' + share.transactionId}>{tx.get(share.transactionId)?.title}</Link>
              <small>{money(share.share)} · {share.settledAt ? 'Paid ' + readableDate(share.settledAt) : 'Unsettled'}</small>
              <div className="item-actions">{share.settledAt ? <button className="text-button" onClick={() => {
                void settleShares([share.id]).catch((error) => feedback({ text: message(error), error: true }))
              }}>Undo settlement</button> : <button className="text-button" onClick={() => setSettlement([share])}>Settle share</button>}</div>
            </div>)}
          </details>}
          <div className="item-actions"><button className="text-button" onClick={() => setEdit(person)}>Rename</button>
            <button className="text-button" onClick={() => void savePerson(person.name, person.id, !person.archived)
              .catch((error) => feedback({ text: message(error), error: true }))}>{person.archived ? 'Unarchive' : 'Archive'}</button>
            <button className="text-button danger-text" onClick={() => setConfirm(person)}>Delete</button></div>
        </article>
      })}</div>}
    {edit !== undefined && <Dialog title={edit ? 'Rename person' : 'Add person'} onClose={() => setEdit(undefined)}>
      <ActionForm onCancel={() => setEdit(undefined)} onSave={async (data) => {
        await savePerson(formText(data, 'name'), edit?.id, edit?.archived)
        setEdit(undefined)
      }}><Field label="Name"><input name="name" autoFocus required defaultValue={edit?.name} /></Field></ActionForm></Dialog>}
    {confirm && <ConfirmDialog title={'Delete ' + confirm.name + '?'} detail="People with a loan or split history can be archived."
      onClose={() => setConfirm(undefined)} onConfirm={async () => { await deletePerson(confirm.id); setConfirm(undefined) }} />}
    {settlement && <SettlementForm shares={settlement} accounts={ledger.accounts} onClose={() => setSettlement(undefined)} />}
  </>
}
