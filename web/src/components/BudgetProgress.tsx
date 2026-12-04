import type { Ledger } from '../domain/model'
import { money } from '../domain/money'
import { Progress } from './ui'

export function BudgetProgress({ ledger, spending, byCategory }: { ledger: Ledger; spending: number; byCategory: Map<string, number> }) {
  return <div className="budget-progress-list">{ledger.budgets.map((budget) => {
    const name = budget.categoryId === 'overall' ? 'Overall budget' : ledger.categories.find((item) => item.id === budget.categoryId)?.name
    const used = budget.categoryId === 'overall' ? spending : byCategory.get(budget.categoryId) ?? 0
    const ratio = used / budget.limit
    return <div className="budget-progress" key={budget.id}>
      <div className="section-line"><b>{name}</b><span>{Math.round(ratio * 100)}%</span></div>
      <Progress value={ratio} warning />
      <small>{money(used)} of {money(budget.limit)} {used > budget.limit && <span className="error">· {money(used - budget.limit)} over</span>}</small>
    </div>
  })}</div>
}
