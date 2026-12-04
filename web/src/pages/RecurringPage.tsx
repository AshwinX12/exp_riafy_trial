import { useState } from 'react'
import type { Category, Ledger, PaymentMethod, RecurringRule } from '../domain/model'
import { entryTypes, frequencies, paymentMethods } from '../domain/model'
import { label, readableDate, today } from '../domain/dates'
import { money, moneyInput, parseMoney } from '../domain/money'
import { deleteRule, saveRule } from '../db/recurring'
import { AccountOptions, ActionForm, AmountField, ConfirmDialog, Dialog, Empty, Field, Icon, PageHeading, defaultAccount, formOptional, formText, message, useFeedback } from '../components/ui'

function RuleEditor({ ledger, rule, onClose, run }: { ledger: Ledger; rule: RecurringRule | null; onClose: () => void; run: () => void }) {
  const [type, setType] = useState<Category['kind']>(rule?.type ?? 'expense')
  const [category, setCategory] = useState(rule?.categoryId ?? '')
  const [sub, setSub] = useState(rule?.subcategoryId ?? '')
  return <Dialog title={rule ? 'Edit recurring rule' : 'Add recurring rule'} onClose={onClose} wide>
    <ActionForm onCancel={onClose} onSave={async (data) => {
      await saveRule({
        type, categoryId: category, subcategoryId: sub || undefined,
        title: formText(data, 'title'), amount: parseMoney(formText(data, 'amount')) ?? 0,
        accountId: formText(data, 'account'), paymentMethod: formOptional(data, 'payment') as PaymentMethod | undefined,
        note: formOptional(data, 'note'), frequency: formText(data, 'frequency') as RecurringRule['frequency'],
        startDate: formText(data, 'start'), endDate: formOptional(data, 'end'), active: rule?.active ?? true,
      }, rule?.id)
      onClose()
      run()
    }}>
      <div className="form-grid"><Field label="Type"><select value={type} onChange={(event) => {
        setType(event.target.value as Category['kind']); setCategory(''); setSub('')
      }}>{entryTypes.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></Field>
        <Field label="Frequency"><select name="frequency" defaultValue={rule?.frequency ?? 'monthly'}>
          {frequencies.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></Field></div>
      <div className="form-grid title-amount"><Field label="Title"><input name="title" autoFocus required maxLength={80} defaultValue={rule?.title} /></Field>
        <AmountField defaultValue={rule ? moneyInput(rule.amount) : undefined} /></div>
      <div className="form-grid"><Field label="Category"><select required value={category} onChange={(event) => { setCategory(event.target.value); setSub('') }}>
        <option value="">Choose category</option>{ledger.categories.filter(({ kind }) => kind === type).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Subcategory"><select value={sub} onChange={(event) => setSub(event.target.value)}><option value="">None</option>
          {ledger.subcategories.filter(({ categoryId }) => categoryId === category).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field></div>
      <div className="form-grid"><Field label="Account"><select name="account" defaultValue={rule?.accountId ?? defaultAccount(ledger.accounts)} required>
        <AccountOptions accounts={ledger.accounts} include={rule?.accountId} /></select></Field>
        <Field label="Payment method"><select name="payment" defaultValue={rule?.paymentMethod ?? ''}><option value="">None</option>
          {paymentMethods.map((item) => <option value={item} key={item}>{label(item)}</option>)}</select></Field></div>
      <div className="form-grid"><Field label="Start date"><input name="start" type="date" defaultValue={rule?.startDate ?? today()} required /></Field>
        <Field label="End date"><input name="end" type="date" defaultValue={rule?.endDate} /></Field></div>
      <Field label="Note"><textarea name="note" rows={2} defaultValue={rule?.note} maxLength={2000} /></Field>
    </ActionForm>
  </Dialog>
}
export function RecurringPage({ ledger, run }: { ledger: Ledger; run: () => void }) {
  const [edit, setEdit] = useState<RecurringRule | null>()
  const [remove, setRemove] = useState<RecurringRule>()
  const feedback = useFeedback()
  return <>
    <PageHeading title="Recurring" detail="Schedule regular expenses and income. Missed entries are added when you open the app."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Add rule</button>} />
    {!ledger.recurring.length ? <div className="panel"><Empty title="No recurring rules yet" icon="repeat">
      <button className="button secondary" onClick={() => setEdit(null)}>Create a rule</button>
    </Empty></div> : <div className="cards">{ledger.recurring.map((rule) => <article className="panel item-card" key={rule.id}>
      <div className="section-line"><span className="account-symbol"><Icon name="repeat" /></span><span className={'badge ' + (rule.active ? 'active' : '')}>{rule.active ? 'Active' : 'Paused'}</span></div>
      <h2>{rule.title}</h2><strong className="card-amount">{money(rule.amount)}</strong>
      <small>{label(rule.type)} · {label(rule.frequency)} · {ledger.accounts.find(({ id }) => id === rule.accountId)?.name}</small>
      <small>Starts {readableDate(rule.startDate)}{rule.endDate && ' · Ends ' + readableDate(rule.endDate)}</small>
      {rule.lastGeneratedOn && <small>Last generated {readableDate(rule.lastGeneratedOn)}</small>}
      <div className="item-actions"><button className="text-button" onClick={() => setEdit(rule)}>Edit</button>
        <button className="text-button" onClick={async () => {
          try {
            await saveRule({ ...rule, active: !rule.active }, rule.id)
            if (!rule.active) run()
          } catch (error) { feedback({ text: message(error), error: true }) }
        }}>{rule.active ? 'Pause' : 'Resume'}</button>
        <button className="text-button danger-text" onClick={() => setRemove(rule)}>Delete</button></div>
    </article>)}</div>}
    {edit !== undefined && <RuleEditor ledger={ledger} rule={edit} onClose={() => setEdit(undefined)} run={run} />}
    {remove && <ConfirmDialog title="Delete recurring rule?" detail="Previously generated transactions will stay in your history."
      onClose={() => setRemove(undefined)} onConfirm={async () => { await deleteRule(remove.id); setRemove(undefined) }} />}
  </>
}
