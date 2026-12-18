/** Parse whole-dong text without stripping a minus sign, decimal fraction or invalid characters. */
export function moneyInputDigits(value: string): string | null {
  const text = value.trim().replace(/\s*đ$/u, '').trim()
  if (!text) return ''
  if (!/^\d+$/.test(text) && !/^\d{1,3}(?:\.\d{3})+$/.test(text)) return null
  const digits = text.replace(/\./g, '').replace(/^0+(?=\d)/, '')
  return Number.isSafeInteger(Number(digits)) ? digits : null
}

/** While typing, existing grouping dots move as digits are inserted or deleted. Pasted text stays strict. */
export function moneyEditDigits(text: string, kind = '', inserted: string | null = null): string | null {
  const digitEdit = kind.startsWith('delete') ||
    (['insertText', 'insertCompositionText', 'insertReplacementText'].includes(kind) && inserted != null && /^\d+$/.test(inserted))
  return digitEdit && /^[\d.]*$/.test(text)
    ? moneyInputDigits(text.replace(/\./g, ''))
    : moneyInputDigits(text)
}

/** Invalid input stays invalid; callers must validate it before submitting. */
export function parseVnd(value: string): number {
  const digits = moneyInputDigits(value)
  return digits === null ? Number.NaN : digits ? Number(digits) : 0
}

/** Display only: round to one dong, half away from zero. Never parse this back for costing. */
const vnd = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })

export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return `${vnd.format(Math.abs(value) < 0.5 ? 0 : value)} đ`
}

// Keep existing callers on the same display policy, including WAC and report axes.
export const formatVnd = formatCurrency
export const formatUnitCost = formatCurrency
export const formatVndShort = formatCurrency
