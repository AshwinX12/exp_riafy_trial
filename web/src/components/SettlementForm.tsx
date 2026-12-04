import type { Account, SplitShare } from '../domain/model'
import { settleShares } from '../db/integrity'
import { today } from '../domain/dates'
import { money } from '../domain/money'
import { othersTotal } from '../domain/splits'
import { AccountOptions, ActionForm, Dialog, Field, defaultAccount, formText } from './ui'

export function SettlementForm({ shares, accounts, onClose }: { shares: SplitShare[]; accounts: Account[]; onClose: () => void }) {
  return <Dialog title={shares.length > 1 ? 'Settle up' : 'Settle share'} onClose={onClose}>
    <ActionForm label="Record settlement" onCancel={onClose} onSave={async (data) => {
      await settleShares(shares.map(({ id }) => id), formText(data, 'account'), formText(data, 'date'))
      onClose()
    }}>
      <p>Record {money(othersTotal(shares))} received.</p>
      <Field label="Receiving account"><select name="account" defaultValue={defaultAccount(accounts)} required><AccountOptions accounts={accounts} /></select></Field>
      <Field label="Settlement date"><input type="date" name="date" defaultValue={today()} required /></Field>
    </ActionForm>
  </Dialog>
}
