import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Ledger } from '../domain/model'
import { activityEntries, cashFlow, isMoneyMovement, type ActivityEntry } from '../domain/activity'
import { filterActivity } from '../domain/filters'
import { netWorth } from '../domain/balances'
import { summarize } from '../domain/summary'
import { indexShares } from '../domain/splits'
import { readableDate } from '../domain/dates'
import { money } from '../domain/money'
import { FilterBar } from '../components/FilterBar'
import { TransactionRow } from '../components/TransactionRow'
import { TransactionForm } from '../components/TransactionForm'
import { MovementDetails } from '../components/MovementDetails'
import { Empty, Icon, Metric, PageHeading } from '../components/ui'

export function TransactionsPage({ ledger, allTime = false }: { ledger: Ledger; allTime?: boolean }) {
  const [urlParams, setParams] = useSearchParams()
  const params = useMemo(() => {
    if (!allTime) return urlParams
    const allDates = new URLSearchParams(urlParams)
    for (const key of ['range', 'from', 'to']) allDates.delete(key)
    return allDates
  }, [allTime, urlParams])
  const search = params.size ? '?' + params.toString() : ''
  const basePath = allTime ? '/all-transactions' : '/transactions'
  const { transactionId } = useParams()
  const navigate = useNavigate()
  const currentParams = useRef(params)
  const activity = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    currentParams.current = params
    if (activity.current) activity.current.scrollTop = 0
    if (activity.current?.parentElement) activity.current.parentElement.scrollTop = 0
  }, [params, basePath])
  const clear = () => {
    currentParams.current = new URLSearchParams()
    setParams(currentParams.current)
  }
  const apply = useCallback((key: string, values: string[], replace = false) => {
    const next = new URLSearchParams(currentParams.current)
    next.delete(key)
    for (const value of values) next.append(key, value)
    if (key === 'range' && values[0] !== 'custom') { next.delete('from'); next.delete('to') }
    if (key === 'category') next.delete('subcategory')
    currentParams.current = next
    setParams(next, { replace })
  }, [setParams])
  const entries = useMemo(() => activityEntries(ledger), [ledger])
  const matched = useMemo(() => filterActivity(ledger, params, entries), [ledger, params, entries])
  const totals = useMemo(() => summarize(matched.filter((entry) => !isMoneyMovement(entry)), ledger.splitShares), [matched, ledger.splitShares])
  const totalBalance = useMemo(() => netWorth(ledger), [ledger])
  const shares = useMemo(() => indexShares(ledger.splitShares), [ledger.splitShares])
  const groupByDay = !params.has('sort') || ['oldest', 'newest'].includes(params.get('sort') ?? '')
  const groups = new Map<string, ActivityEntry[]>()
  for (const tx of matched) {
    const groupKey = groupByDay ? tx.occurredAt.slice(0, 10) : ''
    const group = groups.get(groupKey)
    if (group) group.push(tx)
    else groups.set(groupKey, [tx])
  }
  const attached = new Set(ledger.attachments.map(({ transactionId: id }) => id))
  const categories = new Map(ledger.categories.map((item) => [item.id, item]))
  const subcategories = new Map(ledger.subcategories.map((item) => [item.id, item.name]))
  const accounts = new Map(ledger.accounts.map((item) => [item.id, item.name]))
  const add = { pathname: basePath + '/new', search }
  const close = () => void navigate({ pathname: basePath, search }, { replace: true })
  const open = entries.find((tx) => tx.id === transactionId)
  const movement = open && isMoneyMovement(open) ? open : undefined
  const transaction = open && !isMoneyMovement(open) ? open : undefined
  const accountFilter = params.get('account') ?? undefined
  const fresh = !ledger.transactions.length && !ledger.loans.length && !ledger.goals.length && !ledger.people.length && !ledger.recurring.length && !ledger.budgets.length
  return <>
    <PageHeading title={allTime ? 'All transactions' : 'Dashboard'}
      actions={<Link className="button primary" to={add}><Icon name="plus" /> Add transaction</Link>} />
    {!allTime && <div className="metrics">
      <Metric title="Income" amount={totals.income} tone="income" />
      <Metric title="Your spending" amount={totals.expense} tone="expense" />
      <Metric title="Total balance" amount={totalBalance} detail="Across all active accounts" />
    </div>}
    <section className="panel ledger-panel" aria-label="Transaction history">
      <div className="section-header"><h2>{allTime ? 'History' : 'Activity'}</h2>
        <div className="activity-heading-meta">
          <p aria-live="polite">{matched.length} {matched.length === 1 ? 'transaction' : 'transactions'}</p>
          {!allTime && <Link className="text-button" to="/all-transactions">View all <Icon name="arrow" size={14} /></Link>}
        </div>
      </div>
      <FilterBar key={basePath} ledger={ledger} params={params} apply={apply} clear={clear} allTime={allTime} />
      <div ref={activity} className="activity-scroll" role="region" aria-label="Activity results" tabIndex={0}>
        {groups.size ? <div className="transaction-list">
          {[...groups].map(([day, items]) => {
            const net = day ? items.reduce((sum, item) => sum + cashFlow(item, accountFilter), 0) : 0
            return <section className="transaction-group" key={day}>
              {day && <header><b>{readableDate(day)}</b><small>Day cash flow <strong>{money(net)}</strong></small></header>}
              {items.map((tx) => {
                const category = categories.get(tx.categoryId ?? '')
                const from = accounts.get(tx.accountId)
                const account = tx.toAccountId ? from + ' → ' + accounts.get(tx.toAccountId) : from
                return <TransactionRow key={tx.id} tx={tx} category={category?.name} color={category?.color}
                  subcategory={subcategories.get(tx.subcategoryId ?? '')} account={account} shares={shares.get(tx.id) ?? []}
                  attached={attached.has(tx.id)} search={search} basePath={basePath} showDate={!groupByDay} accountFilter={accountFilter} />
              })}
            </section>
          })}
        </div> : <Empty title={entries.length ? 'No matching transactions' : 'No transactions yet'}>
          <p>{entries.length ? 'Adjust your search or filters to see more results.' : 'Add your first expense, income, or account transfer.'}</p>
          {entries.length
            ? <button className="button secondary" onClick={clear}>Clear filters</button>
            : <Link className="button secondary" to={add}><Icon name="plus" size={16} /> Add transaction</Link>}
          {fresh && <Link className="text-button" to="/settings?restore=1">Restore from a backup <Icon name="arrow" size={14} /></Link>}
        </Empty>}
      </div>
    </section>
    {(transactionId === 'new' || transaction) && <TransactionForm key={transactionId} tx={transaction} ledger={ledger} close={close} />}
    {movement && <MovementDetails key={movement.id} movement={movement} account={accounts.get(movement.accountId)}
      expenseUrl={basePath + '/' + movement.sourceId + search} close={close} />}
    {transactionId && transactionId !== 'new' && !open && <p className="banner" role="status">Transaction unavailable. <Link to={{ pathname: basePath, search }}>Back to transactions</Link></p>}
  </>
}
