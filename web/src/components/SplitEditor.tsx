import type { Ledger, SplitShare } from '../domain/model'
import { equalShare } from '../domain/splits'
import { money, parseMoney } from '../domain/money'
import { readableDate } from '../domain/dates'
import { settleShares } from '../db/integrity'
import { PersonPicker } from './PersonPicker'
import { Field, Icon, message, useFeedback } from './ui'

export interface SplitDraft { key: number; personId: string; amount: string }
export function splitValues(amount: number, participants: SplitDraft[], mode: 'equal' | 'custom') {
  return participants.map(({ personId, amount: entered }) => ({
    personId, share: mode === 'equal' ? equalShare(amount, participants.length) : parseMoney(entered) ?? 0,
  }))
}
export function SplitEditor({ enabled, onToggle, people, participants, onChange, mode, onMode, amount, ledger, saved, onSettle }: {
  enabled: boolean; onToggle: (enabled: boolean) => void; people: Ledger['people']; participants: SplitDraft[]
  onChange: (rows: SplitDraft[]) => void; mode: 'equal' | 'custom'; onMode: (mode: 'equal' | 'custom') => void
  amount: number; ledger: Ledger; saved: SplitShare[]; onSettle: (share: SplitShare) => void
}) {
  const feedback = useFeedback()
  const values = splitValues(amount, participants, mode)
  const mine = amount - values.reduce((sum, { share }) => sum + share, 0)
  const update = (index: number, value: Partial<SplitDraft>) => onChange(participants.map((row, i) => i === index ? { ...row, ...value } : row))
  return <section className="form-section">
    <label className="check-line"><input type="checkbox" checked={enabled} onChange={(event) => onToggle(event.target.checked)} /> Split this expense</label>
    {enabled && <>
      <div className="segmented"><button type="button" aria-pressed={mode === 'equal'} onClick={() => onMode('equal')}>Equal</button>
        <button type="button" aria-pressed={mode === 'custom'} onClick={() => onMode('custom')}>Custom amounts</button></div>
      {participants.map((row, index) => {
        const existing = saved.find((share) => share.personId === row.personId)
        const accountName = ledger.accounts.find((account) => account.id === existing?.settledAccountId)?.name
        return <div className="split-row" key={row.key}>
          <div className="split-fields">
            <PersonPicker people={people} value={row.personId} onChange={(personId) => update(index, { personId })}
              caption={'Participant ' + (index + 1)} excluded={participants.filter((_, i) => i !== index).map(({ personId }) => personId)} />
            <Field label="Share">{mode === 'equal'
              ? <output className="share-output">{money(values[index].share)}</output>
              : <input inputMode="decimal" value={row.amount} placeholder="0.00" onChange={(event) => update(index, { amount: event.target.value })} />}</Field>
            <button type="button" className="icon-button" aria-label={'Remove participant ' + (index + 1)} disabled={Boolean(existing?.settledAt)}
              onClick={() => onChange(participants.filter((_, i) => i !== index))}><Icon name="close" size={16} /></button>
          </div>
          {existing && <div className="settle-line">{existing.settledAt ? <>
            <small>Paid {money(existing.share)} into {accountName} · {readableDate(existing.settledAt)}</small>
            <button type="button" className="text-button" onClick={() => {
              void settleShares([existing.id]).catch((error) => feedback({ text: message(error), error: true }))
            }}>Undo settlement</button>
          </> : <button type="button" className="text-button" onClick={() => onSettle(existing)}>Settle {money(existing.share)}</button>}</div>}
        </div>
      })}
      <button className="text-button" type="button" onClick={() => onChange([...participants, {
        key: Math.max(0, ...participants.map(({ key }) => key)) + 1, personId: '', amount: '',
      }])}><Icon name="plus" size={15} /> Add participant</button>
      <div className={'split-total' + (mine < 0 ? ' error' : '')}>Your share <strong>{money(mine)}</strong></div>
    </>}
  </section>
}
