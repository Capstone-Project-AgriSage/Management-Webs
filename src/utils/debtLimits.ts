import { formatCurrency } from './money'
import { todayVn } from './creditLabels'

/**
 * Practical ceilings of the debt inputs (`DebtLimits` in the API). The API refuses more; the forms check first, so a
 * mistyped number or year is caught while typing.
 */
export const MAX_TERM_DAYS = 365
export const MAX_HORIZON_DAYS = 1095
export const MAX_COUNT = 10
export const MAX_HARVEST_DAYS = 365

/** A Vietnam day (yyyy-MM-dd) moved by whole days. */
const shift = (day: string, days: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** The latest due date or harvest end a form accepts: three years from today. */
export const latestDebtDay = () => shift(todayVn(), MAX_HORIZON_DAYS)

/** Why a typed new due date cannot be sent, or null. An empty value is left to the field's own rule. */
export function dueDateProblem(value: string): string | null {
  if (!value) return null
  if (value < todayVn()) return 'Hạn trả không được là ngày trong quá khứ.'
  if (value > latestDebtDay()) return 'Hạn trả không quá 3 năm kể từ hôm nay.'
  return null
}

/** Why a typed credit term (days) cannot be sent, or null. */
export function termDaysProblem(value: string): string | null {
  const text = value.trim()
  if (!text) return null
  const days = Number(text)
  return Number.isInteger(days) && days >= 0 && days <= MAX_TERM_DAYS ? null : `Số ngày nguyên từ 0 đến ${MAX_TERM_DAYS}.`
}

/** The most one manual debt or repayment amount may be: the same ceiling the API puts on a credit limit. */
export const MAX_DEBT_AMOUNT = 500_000_000

/** Why a typed debt amount cannot be sent (positive, at most two decimals, within the ceiling), or null. An empty value is left to the field's own rule. */
export function debtAmountProblem(value: string, max = MAX_DEBT_AMOUNT): string | null {
  const text = value.trim()
  if (!text) return null
  const amount = Number(text)
  if (!Number.isFinite(amount) || amount <= 0) return 'Số tiền phải lớn hơn 0.'
  if (Math.round(amount * 100) !== amount * 100 && Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) return 'Số tiền tối đa hai chữ số thập phân.'
  if (amount > max) return `Số tiền không quá ${formatCurrency(max)}.`
  return null
}
