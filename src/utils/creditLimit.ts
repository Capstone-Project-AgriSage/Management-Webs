import { formatVnd } from './money'

/**
 * The most credit a store may grant one farmer, and the most a credit tier may give by default (decision 2026-12-01,
 * `FarmerCreditProfile.MaxCreditLimit` in the API). The API refuses more; the forms check it first, so a few mistyped
 * zeros are caught while typing instead of being saved.
 */
export const MAX_CREDIT_LIMIT = 500_000_000

// Money as the API takes it: a non-negative amount with at most two decimals.
const MONEY = /^\d+(\.\d{1,2})?$/

/** Why a typed credit limit cannot be sent, or null when it can. An empty value is left to the field's own rule. */
export function creditLimitProblem(value: string): string | null {
  const text = value.trim()
  if (!text) return null
  if (!MONEY.test(text)) return 'Hạn mức là số tiền không âm, tối đa 2 chữ số thập phân.'
  if (Number(text) > MAX_CREDIT_LIMIT) return `Hạn mức tối đa ${formatVnd(MAX_CREDIT_LIMIT)}.`
  return null
}

/** The typed amount written out ("= 50.000.000 đ"), so an extra zero shows at once; null when there is nothing to show. */
export function creditLimitPreview(value: string): string | null {
  const text = value.trim()
  return text && MONEY.test(text) ? `= ${formatVnd(Number(text))}` : null
}
