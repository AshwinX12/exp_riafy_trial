import { useState } from 'react'
import type { Budget, Ledger } from '../domain/model'
import { today } from '../domain/dates'
import { money, moneyInput, parseMoney } from '../domain/money'
import { summarize } from '../domain/summary'
import { db, record } from '../db/db'
import { requireValue, write } from '../db/integrity'
import { BudgetProgress } from '../components/BudgetProgress'
import { ActionForm, AmountField, ConfirmDialog, Dialog, Empty, Field, Icon, PageHeading, formText } from '../components/ui'

export function BudgetsPage({ ledger }: { ledger: Ledger }) {
  const [edit, setEdit] = useState<Budget | null>()
  const [remove, setRemove] = useState<Budget>()
  const options = [{ id: 'overall', name: 'Overall budget' }, ...ledger.categories.filter(({ kind }) => kind === 'expense')]
  const month = today().slice(0, 7)
  const spending = summarize(ledger.transactions.filter(({ occurredAt }) => occurredAt.startsWith(month)), ledger.splitShares)
  return <>
    <PageHeading title="Budgets" detail="Set monthly limits for your overall spending and individual categories."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Set budget</button>} />
    <section className="panel section-panel">
      <div className="section-header"><div><h2>This month’s progress</h2><p>Based on your share of expenses</p></div></div>
      {ledger.budgets.length ? <BudgetProgress ledger={ledger} spending={spending.expense} byCategory={spending.expenseCategories} /> :
        <Empty title="No budgets yet" icon="budget"><button className="button secondary" onClick={() => setEdit(null)}>Set your first budget</button></Empty>}
    </section>
    {ledger.budgets.length > 0 && <section className="panel section-panel stacked">
      <div className="section-header"><h2>Monthly limits</h2></div>
      {ledger.budgets.map((budget) => <div className="manage-row" key={budget.id}><b>{options.find(({ id }) => id === budget.categoryId)?.name}</b>
        <span>{money(budget.limit)}</span><div className="item-actions"><button className="text-button" onClick={() => setEdit(budget)}>Edit</button>
          <button className="text-button danger-text" onClick={() => setRemove(budget)}>Delete</button></div></div>)}
    </section>}
    {edit !== undefined && <Dialog title={edit ? 'Edit budget' : 'Set budget'} onClose={() => setEdit(undefined)}>
      <ActionForm onCancel={() => setEdit(undefined)} onSave={async (data) => {
        const limit = parseMoney(formText(data, 'amount'))
        const categoryId = formText(data, 'category')
        requireValue(limit && limit > 0, 'Enter a positive monthly limit.')
        await write(async () => {
          requireValue(categoryId === 'overall' || (await db.categories.get(categoryId))?.kind === 'expense', 'Choose an expense category.')
          const existing = await db.budgets.where('categoryId').equals(categoryId).first()
          const prior = edit ? await db.budgets.get(edit.id) : undefined
          requireValue(!edit || prior, 'This budget was removed.')
          requireValue(!existing || existing.id === prior?.id, 'A budget already exists for this category.')
          await db.budgets.put(record<Budget>({ categoryId, limit }, prior))
        })
        setEdit(undefined)
      }}><Field label="Budget for"><select name="category" required defaultValue={edit?.categoryId ?? ''}><option value="">Choose a category</option>
        {options.filter(({ id }) => id === edit?.categoryId || !ledger.budgets.some(({ categoryId }) => categoryId === id))
          .map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></Field>
        <AmountField label="Monthly limit" defaultValue={edit ? moneyInput(edit.limit) : undefined} /></ActionForm>
    </Dialog>}
    {remove && <ConfirmDialog title="Delete budget?" detail="This removes the monthly limit." onClose={() => setRemove(undefined)}
      onConfirm={async () => { await db.budgets.delete(remove.id); setRemove(undefined) }} />}
  </>
}
