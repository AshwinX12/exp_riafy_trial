export const maxPaise = 99_99_99_999_99

export function parseMoney(input: string, signed = false): number | undefined {
  const value = input.trim()
  const parts = /^(-?)(\d+|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value)
  if (!parts || (parts[1] && !signed)) return
  const whole = Number(parts[2].replaceAll(',', ''))
  const paise = whole * 100 + Number((parts[3] ?? '').padEnd(2, '0'))
  if (!Number.isSafeInteger(paise) || paise > maxPaise) return
  return parts[1] && paise ? -paise : paise
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
export const money = (paise: number) => currency.format(paise / 100)
export const moneyInput = (paise: number) => (paise / 100).toFixed(2)
export function isMoney(value: number, minimum = 1, maximum = maxPaise) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum
}
