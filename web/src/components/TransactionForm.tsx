import { useState } from 'react'
import type { Attachment, Category, Ledger, PaymentMethod, SplitShare, Subcategory, Transaction, TxType } from '../domain/model'
import { paymentMethods, transactionTypes } from '../domain/model'
import { isDate, isMinute, label, localMinute } from '../domain/dates'
import { moneyInput, parseMoney } from '../domain/money'
import { deleteTransaction, goalMovement, saveCategory, saveTransaction } from '../db/integrity'
import { palette } from '../db/seed'
import { AttachmentPicker } from './AttachmentPicker'
import { SettlementForm } from './SettlementForm'
import { SplitEditor, splitValues, type SplitDraft } from './SplitEditor'
import { SubcategoryForm } from './SubcategoryForm'
import { AccountOptions, ActionForm, ConfirmDialog, Dialog, Field, Icon, defaultAccount, formText, useFeedback } from './ui'

export function TransactionForm({ ledger, tx, close }: { ledger: Ledger; tx?: Transaction; close: () => void }) {
  const originalShares = tx ? ledger.splitShares.filter((share) => share.transactionId === tx.id) : []
  const [type, setType] = useState<TxType>(tx?.type ?? 'expense')
  const [title, setTitle] = useState(tx?.title ?? '')
  const [amount, setAmount] = useState(tx ? moneyInput(tx.amount) : '')
  const [category, setCategory] = useState(tx?.categoryId ?? '')
  const [createdCategory, setCreatedCategory] = useState<Category>()
  const [subcategory, setSubcategory] = useState(tx?.subcategoryId ?? '')
  const [createdSubcategory, setCreatedSubcategory] = useState<Subcategory>()
  const [source, setSource] = useState(tx?.accountId ?? defaultAccount(ledger.accounts))
  const [destination, setDestination] = useState(tx?.toAccountId ?? '')
  const [method, setMethod] = useState(tx?.paymentMethod ?? '')
  const [date, setDate] = useState(tx?.occurredAt ?? localMinute())
  const [note, setNote] = useState(tx?.note ?? '')
  const [files, setFiles] = useState<Attachment[]>(() => tx ? ledger.attachments.filter((item) => item.transactionId === tx.id) : [])
  const [originalFiles] = useState(() => files.map(({ id }) => id))
  const [attachmentsBusy, setAttachmentsBusy] = useState(false)
  const [enabled, setEnabled] = useState(originalShares.length > 0)
  const [participants, setParticipants] = useState<SplitDraft[]>(() => originalShares.map((part, key) =>
    ({ key, personId: part.personId, amount: moneyInput(part.share) })))
  const [mode, setMode] = useState<'equal' | 'custom'>(originalShares.length ? 'custom' : 'equal')
  const [adding, setAdding] = useState(false)
  const [addingSubcategory, setAddingSubcategory] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [settlement, setSettlement] = useState<SplitShare>()
  const feedback = useFeedback()
  const paise = parseMoney(amount) ?? 0
  const shareInputs = enabled && type === 'expense' ? splitValues(paise, participants, mode) : []
  const splitValid = !enabled || (shareInputs.length > 0 && shareInputs.every((item) => item.personId && item.share > 0) &&
    shareInputs.reduce((sum, item) => sum + item.share, 0) <= paise)
  const settledChanged = originalShares.some((old) => old.settledAt && !shareInputs.some((item) => item.personId === old.personId && item.share === old.share))
  const categories = ledger.categories.filter((item) => item.kind === type)
  if (createdCategory?.kind === type && !categories.some((item) => item.id === createdCategory.id)) categories.push(createdCategory)
  const selectedCategory = categories.find((item) => item.id === category)
  const goals = !tx && type === 'expense' ? ledger.goals.filter((goal) => !goal.archived) : []
  const selectedGoal = goals.find((goal) => 'goal:' + goal.id === category)
  const subcategories = ledger.subcategories.filter((item) => item.categoryId === category)
  if (createdSubcategory?.categoryId === category && !subcategories.some((item) => item.id === createdSubcategory.id)) {
    subcategories.push(createdSubcategory)
  }
  const valid = Boolean(paise > 0 && source && note.length <= 2000 && (selectedGoal
    ? isDate(date.slice(0, 10))
    : title.trim() && isMinute(date) && splitValid && !settledChanged &&
      (type === 'transfer' ? destination && destination !== source : selectedCategory)))
  const changeType = (next: TxType) => {
    if (type === next) return
    if (next !== 'expense' && originalShares.length) return feedback({ text: 'Save the expense without its split before changing type.', error: true })
    setType(next)
    setCategory('')
    setSubcategory('')
    if (next === 'transfer') setMethod('')
    else setDestination('')
    if (next !== 'expense') setEnabled(false)
  }
  return <Dialog title={tx ? 'Edit transaction' : 'Add transaction'} onClose={close} wide>
    <ActionForm label={selectedGoal ? 'Add to goal' : tx ? 'Save changes' : 'Add transaction'} disabled={!valid || attachmentsBusy} onCancel={close} onSave={async () => {
      const details = note.trim() || undefined
      if (selectedGoal) {
        await goalMovement({
          goalId: selectedGoal.id, accountId: source, amount: paise, kind: 'add', date: date.slice(0, 10), note: details,
        })
        feedback({ text: 'Contribution added to ' + selectedGoal.name + '.' })
        close()
        return
      }
      await saveTransaction({
        type, title: title.trim(), amount: paise, occurredAt: date, accountId: source,
        categoryId: type === 'transfer' ? undefined : category, subcategoryId: type === 'transfer' ? undefined : subcategory || undefined,
        toAccountId: type === 'transfer' ? destination : undefined, paymentMethod: type === 'transfer' ? undefined : (method || undefined) as PaymentMethod | undefined,
        note: details, recurringRuleId: tx?.recurringRuleId,
      }, tx?.id, shareInputs, files, originalFiles)
      feedback({ text: tx ? 'Transaction updated.' : 'Transaction added.' })
      close()
    }}>
      <div className="segmented transaction-types" aria-label="Transaction type">{transactionTypes.map((item) =>
        <button key={item} type="button" aria-pressed={type === item} onClick={() => changeType(item)}>{label(item)}</button>)}</div>
      <div className={selectedGoal ? undefined : 'form-grid title-amount'}>
        {!selectedGoal && <Field label="Title"><input autoFocus required maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Coffee at Starbucks" /></Field>}
        <Field label="Amount" error={amount && paise <= 0 ? 'Enter a positive amount with up to two decimals.' : undefined}>
          <span className="currency-input"><span>₹</span><input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" /></span>
        </Field>
      </div>
      {type !== 'transfer' && <div className={selectedGoal ? undefined : 'form-grid'}>
        <div className="picker-line">
          <Field label="Category"><select value={category} onChange={(event) => { setCategory(event.target.value); setSubcategory('') }} required>
            <option value="">Choose category</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            {goals.length > 0 && <optgroup label="Goals">{goals.map((goal) =>
              <option key={goal.id} value={'goal:' + goal.id}>{goal.name} (Goal)</option>)}</optgroup>}
          </select></Field>
          <button type="button" className="button secondary" onClick={() => setAdding(true)} aria-label="Add new category"><Icon name="plus" size={17} /></button>
        </div>
        {!selectedGoal && <div className="picker-line">
          <Field label="Subcategory"><select value={subcategory} disabled={!selectedCategory} onChange={(event) => setSubcategory(event.target.value)}>
            <option value="">None</option>{subcategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <button type="button" className="button secondary" disabled={!selectedCategory} onClick={() => setAddingSubcategory(true)}
            aria-label="Add new subcategory" title="Add new subcategory"><Icon name="plus" size={17} /></button>
        </div>}
      </div>}
      <div className="form-grid">
        <Field label={type === 'transfer' || selectedGoal ? 'From account' : 'Account'}><select value={source} onChange={(event) => setSource(event.target.value)} required>
          <option value="">Choose account</option><AccountOptions accounts={ledger.accounts} include={tx?.accountId} /></select></Field>
        {selectedGoal
          ? <Field label="Date"><input type="date" value={date.slice(0, 10)} required onChange={(event) => {
            const day = event.target.value
            setDate(day ? day + 'T' + (date.slice(11) || localMinute().slice(11)) : '')
          }} /></Field>
          : type === 'transfer'
          ? <Field label="To account" error={destination && source === destination ? 'Choose a different account.' : undefined}>
            <select value={destination} onChange={(event) => setDestination(event.target.value)} required><option value="">Choose destination</option><AccountOptions accounts={ledger.accounts} include={tx?.toAccountId} /></select>
          </Field>
          : <Field label="Payment method"><select value={method} onChange={(event) => setMethod(event.target.value)}><option value="">None</option>
            {paymentMethods.map((item) => <option value={item} key={item}>{label(item)}</option>)}</select></Field>}
      </div>
      {!selectedGoal && <Field label="Date & time"><input type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} required /></Field>}
      <Field label="Note"><textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={2} placeholder="Optional details" /></Field>
      {!selectedGoal && <>
        {type === 'expense' && <SplitEditor enabled={enabled} onToggle={setEnabled} mode={mode} onMode={setMode} people={ledger.people}
          participants={participants} onChange={setParticipants} amount={paise} ledger={ledger} saved={originalShares} onSettle={setSettlement} />}
        {enabled && !splitValid && participants.length > 0 && <p className="form-error">Choose a person and positive amount for each share. Their shares must fit within the expense amount.</p>}
        {settledChanged && <p className="form-error">Undo settlement before removing or changing a paid share.</p>}
        {settledChanged && !enabled && <button className="text-button" type="button" onClick={() => setEnabled(true)}>Show split shares</button>}
        <AttachmentPicker files={files} originals={originalFiles} onChange={setFiles} onBusy={setAttachmentsBusy} />
      </>}
      {tx && <button type="button" className="text-button danger-text" onClick={() => setRemoving(true)}>Delete transaction</button>}
    </ActionForm>
    {adding && type !== 'transfer' && <Dialog title="Add category" onClose={() => setAdding(false)}><ActionForm onCancel={() => setAdding(false)} onSave={async (data) => {
      const item = await saveCategory({ name: formText(data, 'name'), kind: type, color: formText(data, 'color') })
      setCreatedCategory(item)
      setCategory(item.id)
      setSubcategory('')
      setAdding(false)
    }}><Field label="Name"><input name="name" required autoFocus /></Field><Field label="Color"><input name="color" type="color" defaultValue={palette[0]} /></Field></ActionForm></Dialog>}
    {addingSubcategory && selectedCategory && <SubcategoryForm category={selectedCategory} onClose={() => setAddingSubcategory(false)}
      onSaved={(item) => {
        setCreatedSubcategory(item)
        setSubcategory(item.id)
        setAddingSubcategory(false)
      }} />}
    {settlement && <SettlementForm accounts={ledger.accounts} shares={[settlement]} onClose={() => setSettlement(undefined)} />}
    {removing && tx && <ConfirmDialog title="Delete transaction?" detail={'This removes the transaction, its attachments and split shares.' +
      (originalShares.some((item) => item.settledAt) ? ' Any settled receipts will also be removed from the receiving account balances.' : '')}
      onClose={() => setRemoving(false)} onConfirm={async () => {
        const undo = await deleteTransaction(tx.id)
        close()
        feedback({ text: 'Transaction deleted.', undo })
      }} />}
  </Dialog>
}
