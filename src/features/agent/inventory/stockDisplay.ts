import type { StockSummaryItem } from '@/api/stockApi'
import { formatQtyUnit } from '@/utils/units'

export function formatStockQuantity(quantity: number, item: Pick<StockSummaryItem, 'baseUnit' | 'displayPackaging'>): string {
  const packaging = item.displayPackaging
  if (!packaging || packaging.conversionToBase <= 0) return formatQtyUnit(quantity, item.baseUnit)

  const amount = Math.abs(quantity)
  const packages = Math.floor(amount / packaging.conversionToBase)
  const remainder = amount % packaging.conversionToBase
  const packaged = formatQtyUnit(packages, packaging.unitCode)
  const loose = remainder ? ` ${quantity < 0 ? '−' : '+'} ${formatQtyUnit(remainder, item.baseUnit)}` : ''
  return `${quantity < 0 ? '−' : ''}${packaged}${loose}`
}
