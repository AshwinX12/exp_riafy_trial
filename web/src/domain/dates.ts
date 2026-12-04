import { format, isValid, parseISO } from 'date-fns'

export const today = (date = new Date()) => format(date, 'yyyy-MM-dd')
export const localMinute = (date = new Date()) => format(date, "yyyy-MM-dd'T'HH:mm")
export const localTimestamp = (date = new Date()) => format(date, "yyyy-MM-dd'T'HH:mm:ss.SSS")
export const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && value.slice(0, 4) !== '0000' &&
  isValid(parseISO(value)) && today(parseISO(value)) === value
export const isMinute = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && isDate(value.slice(0, 10))
export const isTimestamp = (value: string) =>
  /^(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(value) &&
  isMinute(value.slice(0, 16))
export const readableDate = (value: string) => format(parseISO(value), 'd MMM yyyy')
export const label = (value: string) =>
  ({ upi: 'UPI', netbanking: 'Net banking', debit_card: 'Debit card', credit_card: 'Credit card' })[value] ??
  value.charAt(0).toUpperCase() + value.slice(1)
