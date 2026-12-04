import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Account } from '../domain/model'
import { money } from '../domain/money'

export const icons = {
  ledger: 'M4 5h16v14H4z M8 5v14 M11 10h6m-6 4h6',
  chart: 'M4 19h16M6 15v-4m6 4V5m6 10V8',
  accounts: 'M4 7h14a2 2 0 0 1 2 2v10H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h13m3 6h-5l-2 2 2 2h5',
  budget: 'M12 3a9 9 0 1 0 9 9h-9z m3 0v6h6a7 7 0 0 0-6-6z',
  repeat: 'M5 7h14l-3-3m3 3-3 3M19 17H5l3 3m-3-3 3-3M5 7v5m14 5v-5',
  goals: 'M21 12a9 9 0 1 1-9-9m6 9a6 6 0 1 1-6-6m0 6 8-8m-5 0h5v5',
  loans: 'M3 8h18m-14-4-4 4 4 4m14 4H3m14-4 4 4-4 4',
  people: 'M16 19v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16 0v-2a4 4 0 0 0-3-4M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0m3-3a3 3 0 0 1 0 6',
  tags: 'M3 4h8l9 9-7 7-10-10z M7 8h.01',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  plus: 'M12 5v14M5 12h14',
  search: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm5 11 5 5',
  filter: 'M4 6h16M7 12h10m-7 6h4 M8 4v4m8 2v4m-4 2v4',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  close: 'm6 6 12 12M18 6 6 18',
  clip: 'm8 12 5-5a3 3 0 0 1 4 4l-7 7a5 5 0 0 1-7-7l8-8m-6 13 7-7',
  shield: 'm12 2 8 4v6c0 4-4 8-8 10-4-2-8-6-8-10V6z m-4 10 3 3 5-6',
  down: 'M12 4v15m-5-5 5 5 5-5',
  up: 'M12 20V5m-5 5 5-5 5 5',
  more: 'M5 12h.01m7 0h.01m7 0h.01',
  calendar: 'M4 6h16v14H4zM8 3v5m8-5v5M4 10h16',
} as const

export function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}
type LabeledChild = { children?: ReactNode; 'aria-labelledby'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  const id = useId()
  const description = [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined
  function labelChildren(nodes: ReactNode): ReactNode {
    return Children.map(nodes, (node) => {
      if (!isValidElement<LabeledChild>(node)) return node
      if (['input', 'select', 'textarea', 'output'].some((tag) => node.type === tag)) {
        return cloneElement(node, { 'aria-labelledby': id, 'aria-describedby': description, 'aria-invalid': Boolean(error) || undefined })
      }
      return node.props.children ? cloneElement(node, {}, labelChildren(node.props.children)) : node
    })
  }
  return <label className="field"><span id={id}>{label}</span>{labelChildren(children)}
    {hint && <small id={id + '-hint'}>{hint}</small>}{error && <small id={id + '-error'} className="error">{error}</small>}</label>
}
export function AmountField({ defaultValue, required = true, label = 'Amount' }: { defaultValue?: string; required?: boolean; label?: string }) {
  return <Field label={label}><span className="currency-input"><span>₹</span><input name="amount" required={required} inputMode="decimal" placeholder="0.00" defaultValue={defaultValue} /></span></Field>
}
export function AccountOptions({ accounts, include }: { accounts: Account[]; include?: string }) {
  return <>{accounts.filter((account) => !account.archived || account.id === include)
    .map((account) => <option value={account.id} key={account.id}>{account.name}{account.archived ? ' (archived)' : ''}</option>)}</>
}
export const defaultAccount = (accounts: Account[]) => accounts.find((account) => account.isDefault)?.id ?? ''
export const formText = (data: FormData, name: string) => String(data.get(name) ?? '').trim()
export const formOptional = (data: FormData, name: string) => formText(data, name) || undefined
export const message = (error: unknown) => error instanceof Error ? error.message : String(error)

type Notice = { text: string; undo?: () => Promise<unknown>; error?: boolean }
const Feedback = createContext<(notice: Notice) => void>(() => {})
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), notice.undo ? 5000 : 6000)
    return () => clearTimeout(timeout)
  }, [notice])
  return <Feedback.Provider value={setNotice}>{children}{notice && <div className={'toast' + (notice.error ? ' toast-error' : '')} role="status">
    {notice.text}
    {notice.undo && <button disabled={busy} onClick={async () => {
      setBusy(true)
      try { await notice.undo?.(); setNotice({ text: 'Transaction restored.' }) }
      catch (error) { setNotice({ text: message(error), error: true }) }
      finally { setBusy(false) }
    }}>Undo</button>}
    <button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice(undefined)}><Icon name="close" size={16} /></button>
  </div>}</Feedback.Provider>
}
export const useFeedback = () => useContext(Feedback)

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return createPortal(<dialog ref={dialog} className={wide ? 'dialog wide' : 'dialog'} onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose() }} aria-label={title}>
    <div className="dialog-header"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" type="button" onClick={onClose}><Icon name="close" /></button></div>
    {children}
  </dialog>, document.body)
}

export function ConfirmDialog({ title, detail, onClose, onConfirm, confirmText = 'Delete' }: {
  title: string; detail: string; onClose: () => void; onConfirm: () => Promise<void>; confirmText?: string
}) {
  return <Dialog title={title} onClose={onClose}>
    <ActionForm label={confirmText} onCancel={onClose} onSave={onConfirm} danger>
      <p>{detail}</p>
    </ActionForm>
  </Dialog>
}

export function ActionForm({ children, label: submitLabel = 'Save', onSave, onCancel, danger, disabled }: {
  children: ReactNode; label?: string; onSave: (data: FormData) => Promise<unknown>; onCancel?: () => void
  danger?: boolean; disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (saving.current || disabled) return
    const values = new FormData(event.currentTarget)
    saving.current = true
    setBusy(true)
    setError('')
    try { await onSave(values) }
    catch (reason) { setError(message(reason)) }
    finally { saving.current = false; setBusy(false) }
  }
  return <form onSubmit={(event) => void submit(event)} className="action-form">
    <div className="form-body">{children}{error && <p role="alert" className="form-error">{error}</p>}</div>
    <div className="dialog-actions">
      {onCancel && <button className="button secondary" type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
      <button className={'button ' + (danger ? 'danger' : 'primary')} disabled={busy || disabled}>{busy ? 'Saving…' : submitLabel}</button>
    </div>
  </form>
}
export function Empty({ title, children, icon = 'ledger' }: { title: string; children?: ReactNode; icon?: keyof typeof icons }) {
  return <div className="empty"><span className="empty-icon"><Icon name={icon} size={24} /></span><h3>{title}</h3>{children}</div>
}
export function PageHeading({ title, detail, actions }: { title: string; detail?: ReactNode; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>
}
export function Metric({ title, amount, tone, detail }: { title: string; amount: number; tone?: string; detail?: ReactNode }) {
  const metricIcon = tone === 'income' ? 'down' : tone === 'expense' ? 'up' : 'accounts'
  return <div className={'metric ' + (tone ?? '')}><span className="metric-label">{title}<span className="metric-icon"><Icon name={metricIcon} size={14} /></span></span><strong>{money(amount)}</strong>{detail && <small>{detail}</small>}</div>
}
export function Progress({ value, warning }: { value: number; warning?: boolean }) {
  return <progress className={warning ? value > 1 ? 'over' : value >= 0.8 ? 'near' : '' : ''} value={Math.min(1, Math.max(0, value))} aria-label={'Progress ' + Math.round(value * 100) + '%'} />
}
