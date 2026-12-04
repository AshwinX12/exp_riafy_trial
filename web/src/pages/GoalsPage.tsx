import { useState } from 'react'
import { differenceInCalendarMonths, parseISO } from 'date-fns'
import type { Goal, GoalContribution, Ledger } from '../domain/model'
import { label, readableDate, today } from '../domain/dates'
import { goalSaved } from '../domain/goals'
import { money, moneyInput, parseMoney } from '../domain/money'
import { deleteGoal, goalMovement, requireValue, saveGoal } from '../db/integrity'
import { palette } from '../db/seed'
import { AccountOptions, ActionForm, AmountField, ConfirmDialog, Dialog, Empty, Field, Icon, PageHeading, Progress, defaultAccount, formOptional, formText, message, useFeedback } from '../components/ui'

export function GoalsPage({ ledger }: { ledger: Ledger }) {
  const [edit, setEdit] = useState<Goal | null>()
  const [remove, setRemove] = useState<Goal>()
  const [movement, setMovement] = useState<{ goal: Goal; kind: GoalContribution['kind'] }>()
  const feedback = useFeedback()
  return <>
    <PageHeading title="Goals" detail="Set money aside for the things you’re working toward."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Add goal</button>} />
    {!ledger.goals.length ? <div className="panel"><Empty title="No goals yet" icon="goals"><button className="button secondary" onClick={() => setEdit(null)}>Create a goal</button></Empty></div> :
      <div className="cards">{ledger.goals.map((goal) => {
        const saved = goalSaved(ledger.goalContributions, goal.id)
        const ratio = saved / goal.targetAmount
        const months = goal.targetDate ? Math.max(1, differenceInCalendarMonths(parseISO(goal.targetDate), new Date()) + 1) : 0
        return <article className="panel item-card" key={goal.id}>
          <div className="section-line"><span className="account-symbol" style={{ color: goal.color, backgroundColor: goal.color + '18' }}><Icon name="goals" /></span>
            {goal.archived ? <span className="badge">Archived</span> : goal.completedAt && <span className="badge active">Complete</span>}</div>
          <h2>{goal.name}</h2>
          <div className="section-line"><b className="card-amount">{money(saved)}</b><small>{Math.round(ratio * 100)}%</small></div>
          <Progress value={ratio} />
          <small>Target {money(goal.targetAmount)}{goal.targetDate && ' · ' + readableDate(goal.targetDate)}</small>
          {months > 0 && saved < goal.targetAmount && <small>{money(Math.ceil((goal.targetAmount - saved) / months))} needed per month</small>}
          <div className="item-actions">
            <button className="button secondary" onClick={() => setMovement({ goal, kind: 'add' })}>Add money</button>
            <button className="button secondary" disabled={!saved} onClick={() => setMovement({ goal, kind: 'withdraw' })}>Withdraw</button>
          </div>
          <div className="item-actions"><button className="text-button" onClick={() => setEdit(goal)}>Edit</button>
            <button className="text-button" onClick={() => void saveGoal({ ...goal, archived: !goal.archived }, goal.id)
              .catch((error) => feedback({ text: message(error), error: true }))}>{goal.archived ? 'Unarchive' : 'Archive'}</button>
            <button className="text-button danger-text" onClick={() => setRemove(goal)}>Delete</button></div>
        </article>
      })}</div>}
    {edit !== undefined && <Dialog title={edit ? 'Edit goal' : 'Add goal'} onClose={() => setEdit(undefined)}>
      <ActionForm onCancel={() => setEdit(undefined)} onSave={async (data) => {
        const targetAmount = parseMoney(formText(data, 'amount'))
        requireValue(targetAmount && targetAmount > 0, 'Enter a positive goal target.')
        await saveGoal({ name: formText(data, 'name'), targetAmount, targetDate: formOptional(data, 'targetDate'),
          color: formText(data, 'color'), archived: edit?.archived ?? false }, edit?.id)
        setEdit(undefined)
      }}><Field label="Name"><input name="name" autoFocus required defaultValue={edit?.name} /></Field>
        <AmountField label="Target amount" defaultValue={edit ? moneyInput(edit.targetAmount) : undefined} />
        <div className="form-grid"><Field label="Target date"><input name="targetDate" type="date" defaultValue={edit?.targetDate} /></Field>
          <Field label="Color"><input type="color" name="color" defaultValue={edit?.color ?? palette[1]} /></Field></div>
      </ActionForm>
    </Dialog>}
    {movement && <Dialog title={(movement.kind === 'add' ? 'Add to ' : 'Withdraw from ') + movement.goal.name} onClose={() => setMovement(undefined)}>
      <ActionForm label={label(movement.kind)} onCancel={() => setMovement(undefined)} onSave={async (data) => {
        await goalMovement({
          goalId: movement.goal.id, kind: movement.kind, amount: parseMoney(formText(data, 'amount')) ?? 0,
          accountId: formText(data, 'account'), date: formText(data, 'date'), note: formOptional(data, 'note'),
        })
        setMovement(undefined)
      }}><AmountField /><Field label="Account"><select name="account" defaultValue={defaultAccount(ledger.accounts)} required><AccountOptions accounts={ledger.accounts} /></select></Field>
        <Field label="Date"><input name="date" type="date" defaultValue={today()} required /></Field>
        <Field label="Note"><textarea name="note" rows={2} maxLength={2000} /></Field></ActionForm>
    </Dialog>}
    {remove && <ConfirmDialog title="Delete goal?" detail="Contributions and withdrawals will be removed, reversing their effects on account balances."
      onClose={() => setRemove(undefined)} onConfirm={async () => { await deleteGoal(remove.id); setRemove(undefined) }} />}
  </>
}
