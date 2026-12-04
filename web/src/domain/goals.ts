import type { GoalContribution } from './model'
export function goalSaved(contributions: GoalContribution[], goalId?: string) {
  return contributions.reduce((sum, item) =>
    sum + (goalId && item.goalId !== goalId ? 0 : item.kind === 'add' ? item.amount : -item.amount), 0)
}
