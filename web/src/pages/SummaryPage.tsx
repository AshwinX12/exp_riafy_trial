import { useState } from 'react'
import { addMonths, format, getDaysInMonth, parseISO } from 'date-fns'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Ledger } from '../domain/model'
import { monthDays, summarize } from '../domain/summary'
import { money } from '../domain/money'
import { BudgetProgress } from '../components/BudgetProgress'
import { Empty, Icon, Metric, PageHeading } from '../components/ui'

function comparison(current: number, previous: number) {
  if (!previous) return '— vs previous month'
  const change = ((current - previous) / Math.abs(previous)) * 100
  return (change > 0 ? '+' : '') + change.toFixed(1) + '% vs previous month'
}
const monthString = (date: Date) => format(date, 'yyyy-MM')
const firstMonth = '0001-01'
const lastMonth = '9999-12'

export function SummaryPage({ ledger }: { ledger: Ledger }) {
  const [month, setMonth] = useState(() => monthString(new Date()))
  const [drill, setDrill] = useState('')
  const date = parseISO(month + '-01')
  const previous = month > firstMonth ? monthString(addMonths(date, -1)) : null
  const current = summarize(ledger.transactions.filter(({ occurredAt }) => occurredAt.startsWith(month)), ledger.splitShares)
  const prior = summarize(previous ? ledger.transactions.filter(({ occurredAt }) => occurredAt.startsWith(previous)) : [], ledger.splitShares)
  const categories = new Map(ledger.categories.map((category) => [category.id, category]))
  const subcategories = new Map(ledger.subcategories.map(({ id, name }) => [id, name]))
  const breakdown = [...current.expenseCategories].map(([id, amount]) => ({
    id, amount, name: categories.get(id)?.name ?? 'Other', color: categories.get(id)?.color ?? '#316665',
  })).sort((a, b) => b.amount - a.amount)
  const days = Array.from({ length: getDaysInMonth(date) }, (_, index) => {
    const day = index + 1
    return { day, amount: current.days.get(month + '-' + String(day).padStart(2, '0')) ?? 0 }
  })
  const elapsed = monthDays(month)
  const step = (direction: number) => { setMonth(monthString(addMonths(date, direction))); setDrill('') }
  return <>
    <PageHeading title="Monthly summary" detail="See how your spending, income, and budgets change month to month."
      actions={<div className="month-picker"><button className="icon-button" aria-label="Previous month" disabled={month === firstMonth} onClick={() => step(-1)}><Icon name="left" /></button>
        <label><span className="sr-only">Month</span><input type="month" min={firstMonth} max={lastMonth} value={month} onChange={(event) => {
          if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value) && !event.target.value.startsWith('0000')) {
            setMonth(event.target.value); setDrill('')
          }
        }} /></label>
        <button className="icon-button" aria-label="Next month" disabled={month === lastMonth} onClick={() => step(1)}><Icon name="right" /></button>
      </div>} />
    <div className="metrics">
      <Metric title="Income" amount={current.income} tone="income" detail={comparison(current.income, prior.income)} />
      <Metric title="Your spending" amount={current.expense} tone="expense" detail={comparison(current.expense, prior.expense)} />
      <Metric title="Net flow" amount={current.net} detail={comparison(current.net, prior.net)} />
    </div>
    <div className="minor-metrics panel">
      <div><span>Expense count</span><b>{current.count}</b></div>
      <div><span>Daily average</span><b>{elapsed ? money(Math.round(current.expense / elapsed)) : '—'}</b></div>
      <div><span>Paid for others (unsettled)</span><b>{money(current.unsettled)}</b></div>
    </div>
    <div className="summary-grid">
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Spending by category</h2><p>{format(date, 'MMMM yyyy')}</p></div></div>
        {breakdown.length ? <>
          {!!current.expense && <div className="donut-chart" aria-label="Spending by category chart" role="img">
            <ResponsiveContainer width="100%" height={200}><PieChart>
              <Pie data={breakdown} dataKey="amount" nameKey="name" innerRadius={57} outerRadius={87} paddingAngle={2} stroke="none">
                {breakdown.map((item) => <Cell key={item.id} fill={item.color} />)}
              </Pie><Tooltip formatter={(value) => money(Number(value))} />
            </PieChart></ResponsiveContainer>
            <div className="donut-label"><small>Total</small><b>{money(current.expense)}</b></div>
          </div>}
          <div className="breakdown-table">{breakdown.map((item) => <div key={item.id}>
            <button className="breakdown-row" aria-expanded={drill === item.id} onClick={() => setDrill(drill === item.id ? '' : item.id)}>
              <span><i style={{ background: item.color }} />{item.name}</span><b>{money(item.amount)}</b>
              <small>{current.expense ? Math.round(item.amount / current.expense * 100) : 0}%</small><Icon name="right" size={14} />
            </button>
            {drill === item.id && <div className="breakdown-children">{[...(current.subcategories.get(item.id) ?? [])].map(([id, amount]) =>
              <div key={id}><span>{subcategories.get(id) ?? 'No subcategory'}</span><b>{money(amount)}</b></div>)}</div>}
          </div>)}</div>
        </> : <Empty title="No expenses this month" icon="chart" />}
      </section>
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Daily spending</h2><p>Your share of expenses</p></div></div>
        <div className="bar-chart" role="img" aria-label="Bar chart showing daily spending">
          {!!current.expense ? <ResponsiveContainer width="100%" height={256}><BarChart data={days} margin={{ top: 12, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#e9e6df" /><XAxis dataKey="day" tick={{ fontSize: 11 }} minTickGap={12} tickLine={false} />
            <YAxis width={72} tickFormatter={(value: number) => '₹' + (value / 100).toLocaleString('en-IN')} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
            <Tooltip labelFormatter={(day) => format(date, 'MMM') + ' ' + day} formatter={(value) => [money(Number(value)), 'Spending']} />
            <Bar dataKey="amount" fill="#4b786b" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer> : <Empty title="No spending to chart" icon="chart" />}
        </div>
      </section>
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Budget progress</h2></div><Link className="text-button" to="/budgets">Manage budgets <Icon name="arrow" size={14} /></Link></div>
        {ledger.budgets.length ? <BudgetProgress ledger={ledger} spending={current.expense} byCategory={current.expenseCategories} /> :
          <Empty title="No monthly budgets" icon="budget"><Link className="button secondary" to="/budgets">Set a budget</Link></Empty>}
      </section>
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Income by category</h2></div></div>
        {current.incomeCategories.size ? <div className="breakdown-children">{[...current.incomeCategories].map(([id, amount]) =>
          <div key={id}><span>{categories.get(id)?.name ?? 'Other income'}</span><b>{money(amount)}</b></div>)}</div>
          : <Empty title="No income this month" icon="down" />}
      </section>
    </div>
  </>
}
