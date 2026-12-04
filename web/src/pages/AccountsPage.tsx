import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Account, Ledger } from '../domain/model'
import { accountKinds } from '../domain/model'
import { accountBalances, netWorth } from '../domain/balances'
import { goalSaved } from '../domain/goals'
import { peopleTotals, personBalances } from '../domain/people'
import { label } from '../domain/dates'
import { money, moneyInput, parseMoney } from '../domain/money'
import { deleteAccount, requireValue, saveAccount } from '../db/integrity'
import { palette } from '../db/seed'
import { ActionForm, ConfirmDialog, Dialog, Empty, Field, Icon, Metric, PageHeading, formText, message, useFeedback } from '../components/ui'

export function AccountsPage({ ledger }: { ledger: Ledger }) {
  const [edit, setEdit] = useState<Account | null>()
  const [confirm, setConfirm] = useState<{ action: 'archive' | 'delete'; account: Account }>()
  const balances = accountBalances(ledger)
  const { owed, owing } = peopleTotals(personBalances(ledger))
  const feedback = useFeedback()
  async function update(account: Account, change: Partial<Account>, archive = false) {
    try { await saveAccount({ ...account, ...change }, account.id, archive) }
    catch (error) { feedback({ text: message(error), error: true }) }
  }
  return <>
    <PageHeading title="Accounts" detail="See the balances of your cash, bank accounts, and cards."
      actions={<button className="button primary" onClick={() => setEdit(null)}><Icon name="plus" /> Add account</button>} />
    <div className="metrics four">
      <Metric title="Net worth" amount={netWorth(ledger, balances)} />
      <Metric title="Saved in goals" amount={goalSaved(ledger.goalContributions)} />
      <Metric title="Owed to me" amount={owed} tone="income" />
      <Metric title="I owe" amount={owing} tone="expense" />
    </div>
    <div className="cards">{ledger.accounts.map((account) => <article className="panel item-card account-card" key={account.id}>
      <div className="section-line">
        <span className="account-symbol" style={{ color: account.color, backgroundColor: account.color + '18' }}><Icon name="accounts" size={22} /></span>
        {account.isDefault && <span className="badge active">Default</span>}{account.archived && <span className="badge">Archived</span>}
      </div>
      <Link className="card-title" to={'/transactions?account=' + encodeURIComponent(account.id)}>{account.name}<Icon name="arrow" size={15} /></Link>
      <small>{label(account.kind)}</small>
      <strong className="card-amount">{money(balances.get(account.id) ?? 0)}</strong>
      <div className="item-actions">
        <button className="text-button" onClick={() => setEdit(account)}>Edit</button>
        {!account.isDefault && !account.archived && <button className="text-button" onClick={() => void update(account, { isDefault: true })}>Make default</button>}
        {!account.isDefault && <button className="text-button" onClick={() => {
          if (!account.archived && balances.get(account.id)) setConfirm({ action: 'archive', account })
          else void update(account, { archived: !account.archived })
        }}>{account.archived ? 'Unarchive' : 'Archive'}</button>}
        {!account.isDefault && <button className="text-button danger-text" onClick={() => setConfirm({ action: 'delete', account })}>Delete</button>}
      </div>
    </article>)}</div>
    {!ledger.accounts.length && <Empty title="No accounts" icon="accounts" />}
    {edit !== undefined && <Dialog title={edit ? 'Edit account' : 'Add account'} onClose={() => setEdit(undefined)}>
      <ActionForm onCancel={() => setEdit(undefined)} onSave={async (data) => {
        const opening = parseMoney(formText(data, 'opening'), true)
        requireValue(opening !== undefined, 'Enter a valid opening balance.')
        await saveAccount({
          name: formText(data, 'name'), kind: formText(data, 'kind') as Account['kind'], openingBalance: opening,
          color: formText(data, 'color'), archived: edit?.archived ?? false, isDefault: edit?.isDefault || data.has('default'),
        }, edit?.id)
        setEdit(undefined)
      }}>
        <Field label="Name"><input name="name" required autoFocus defaultValue={edit?.name} /></Field>
        <Field label="Account type"><select name="kind" defaultValue={edit?.kind ?? 'bank'}>{accountKinds.map((kind) =>
          <option value={kind} key={kind}>{label(kind)}</option>)}</select></Field>
        <div className="form-grid"><Field label="Opening balance (₹)"><input name="opening" inputMode="decimal" required defaultValue={moneyInput(edit?.openingBalance ?? 0)} /></Field>
          <Field label="Color"><input name="color" type="color" defaultValue={edit?.color ?? palette[1]} /></Field></div>
        {!edit?.isDefault && !edit?.archived && <label className="check-line"><input type="checkbox" name="default" /> Make this my default account</label>}
      </ActionForm>
    </Dialog>}
    {confirm && <ConfirmDialog title={confirm.action === 'delete' ? 'Delete account?' : 'Archive account?'}
      detail={confirm.action === 'delete' ? 'Only accounts without related records can be deleted.' :
        'This account has a balance of ' + money(balances.get(confirm.account.id) ?? 0) + '. Archiving excludes it from net worth and keeps its history.'}
      confirmText={label(confirm.action)} onClose={() => setConfirm(undefined)} onConfirm={async () => {
        if (confirm.action === 'delete') await deleteAccount(confirm.account.id)
        else await saveAccount({ ...confirm.account, archived: true }, confirm.account.id, true)
        setConfirm(undefined)
      }} />}
  </>
}
