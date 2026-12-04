import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { SplitShare } from '../domain/model'
import { cashFlow, isMoneyMovement, type ActivityEntry } from '../domain/activity'
import { readableDate } from '../domain/dates'
import { money } from '../domain/money'
import { othersTotal } from '../domain/splits'
import { Icon } from './ui'

export function TransactionRow({ tx, category, subcategory, account, color, shares, attached, search, basePath, showDate, accountFilter }: {
  tx: ActivityEntry; category?: string; subcategory?: string; account?: string; color?: string; shares: SplitShare[]
  attached: boolean; search: string; basePath: string; showDate: boolean; accountFilter?: string
}) {
  const flow = cashFlow(tx, accountFilter)
  const sign = flow < 0 ? '−' : flow > 0 ? '+' : ''
  const tone = flow < 0 ? 'expense' : flow > 0 ? 'income' : 'transfer'
  const icon = tx.type === 'goal' ? 'goals' : tx.type === 'settlement' ? 'people' :
    tx.type === 'loan' || tx.type === 'transfer' ? 'loans' : tx.type === 'income' ? 'down' : 'up'
  const categoryLabel = isMoneyMovement(tx) ? tx.movementLabel : category ?? 'Transfer'
  const description = [account, showDate ? readableDate(tx.occurredAt.slice(0, 10)) : '', tx.occurredAt.slice(11), tx.note].filter(Boolean).join(' · ')
  return <Link className="transaction-row" to={{ pathname: basePath + '/' + tx.id, search }}>
    <span className={'transaction-icon ' + tone}><Icon name={icon} size={17} /></span>
    <span className="transaction-main"><strong>{tx.title}{attached && <span className="paperclip" title="Has attachments"><Icon name="clip" size={14} /></span>}</strong>
      <small>{description}</small></span>
    <span className="transaction-category"><span className="category-chip" style={{ '--category-color': color ?? '#646f70' } as CSSProperties}>
      <i />{categoryLabel}{subcategory && ' / ' + subcategory}</span></span>
    <span className="transaction-value"><strong className={tone}>{sign}{money(tx.amount)}</strong>{shares.length > 0 &&
      <small>Your share {money(tx.amount - othersTotal(shares))} · {shares.filter(({ settledAt }) => !settledAt).length} unsettled</small>}</span>
    <Icon name="right" size={15} />
  </Link>
}
