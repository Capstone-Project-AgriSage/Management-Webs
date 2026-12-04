import type { StockSummaryItem } from '@/api/stockApi'
import { formatQtyUnit } from '@/utils/units'
import { quantityDisplay, type PhysicalQuantity } from '@/utils/quantityDisplay'

export function stockDisplayUnit(item: Pick<StockSummaryItem, 'baseUnit' | 'displayPackaging'>) {
  const packaging = item.displayPackaging
  return packaging && Number.isSafeInteger(packaging.conversionToBase) && packaging.conversionToBase > 0
    ? packaging : { unitCode: item.baseUnit, conversionToBase: 1 }
}

export function formatStockQuantity(quantity: number, item: Pick<StockSummaryItem, 'baseUnit' | 'displayPackaging'>): string {
  const packaging = stockDisplayUnit(item)
  if (packaging.conversionToBase === 1) return formatQtyUnit(quantity, packaging.unitCode)

  return quantityDisplay({ value: quantity, baseUnit: item.baseUnit, packaging, intent: 'equivalent' }).primary
}

export function stockPhysical(item: Pick<StockSummaryItem, 'packaging'>, bucket: 'onHand' | 'reserved' | 'unreserved' | 'sellable'): PhysicalQuantity | null {
  const p = item.packaging
  if (!p) return null
  const counts = bucket === 'onHand' ? [p.wholePackageCount, p.looseBaseQuantity]
    : bucket === 'reserved' ? [p.reservedWholePackageCount, p.reservedLooseBaseQuantity]
    : bucket === 'unreserved' ? [p.unreservedWholePackageCount, p.unreservedLooseBaseQuantity]
    : [p.availableWholePackageCount, p.availableLooseBaseQuantity]
  return { confirmed: p.confirmed, whole: counts[0] ?? null, loose: counts[1] ?? null }
}
