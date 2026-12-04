import { addDays, addMonths, addWeeks, addYears, differenceInCalendarDays, differenceInCalendarMonths, differenceInCalendarYears, parseISO } from 'date-fns'
import type { RecurringRule } from './model'
import { today } from './dates'

export const occurrenceId = (ruleId: string, date: string) => 'rec-' + ruleId + '-' + date
export function pendingOccurrences(rule: RecurringRule, on = today(), limit = Infinity) {
  const dates: string[] = []
  if (!rule.active || (rule.endDate && rule.endDate < rule.startDate)) return dates
  const start = parseISO(rule.startDate)
  const cursor = parseISO(rule.lastGeneratedOn ?? rule.startDate)
  const days = differenceInCalendarDays(cursor, start)
  const steps = {
    daily: [days, addDays],
    weekly: [Math.floor(days / 7), addWeeks],
    monthly: [differenceInCalendarMonths(cursor, start), addMonths],
    yearly: [differenceInCalendarYears(cursor, start), addYears],
  } as const
  const [approximateIndex, step] = steps[rule.frequency]
  const end = parseISO(rule.endDate && rule.endDate < on ? rule.endDate : on)
  for (let i = Math.max(0, approximateIndex); dates.length < limit; i++) {
    const occurrence = step(start, i)
    if (occurrence > end) break
    const date = today(occurrence)
    if (!rule.lastGeneratedOn || date > rule.lastGeneratedOn) dates.push(date)
  }
  return dates
}
