/** Parses a Vietnamese-formatted money string like "14.200.000 đ" into a plain number (14200000). */
export function parseVnd(value: string): number {
  const digits = value.replace(/[^0-9]/g, '')
  return digits ? Number(digits) : 0
}

/** Display only: round to one dong, half away from zero. Never parse this back for costing. */
const vnd = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })

export function formatCurrency(value: number): string {
  return `${vnd.format(Math.abs(value) < 0.5 ? 0 : value)} đ`
}

// Keep existing callers on the same display policy, including WAC and report axes.
export const formatVnd = formatCurrency
export const formatUnitCost = formatCurrency
export const formatVndShort = formatCurrency
