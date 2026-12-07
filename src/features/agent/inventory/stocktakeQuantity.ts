import { countPackagingEquivalent, displayPackagingUnit, isMeasuredUnit, packagingDescription, type DisplayPackaging } from '@/utils/packagingHierarchy'
import { formatQtyUnit } from '@/utils/units'

/** An arithmetic equivalent, never a claim about physically unopened bags. */
export function stocktakeEquivalent(value: number, baseUnit: string, packaging?: DisplayPackaging | null): string | null {
  if (!Number.isFinite(value) || !packaging) return null
  if (!isMeasuredUnit(baseUnit)) {
    const converted = countPackagingEquivalent(value, baseUnit, packaging)
    return converted ? `≈ ${converted}` : null
  }
  const conversion = packaging.conversionToBase
  if (!Number.isSafeInteger(conversion) || conversion <= 1 || packaging.unitCode.toUpperCase() === baseUnit.toUpperCase()) return null
  const quantity = Math.abs(value)
  const whole = Math.floor(quantity / conversion)
  const remainder = quantity % conversion
  const parts = [whole ? formatQtyUnit(whole, displayPackagingUnit(packaging)) : '', remainder ? formatQtyUnit(remainder, baseUnit) : ''].filter(Boolean)
  if (!parts.length) return null
  return `≈ ${value < 0 ? '−(' : ''}${parts.join(' + ')}${value < 0 ? ')' : ''}`
}

export function stocktakePackaging(baseUnit: string, packaging?: DisplayPackaging | null): string | null {
  return packagingDescription(packaging, baseUnit) ?? (packaging && Number.isSafeInteger(packaging.conversionToBase) && packaging.conversionToBase > 1
    ? `1 ${displayPackagingUnit(packaging)} = ${formatQtyUnit(packaging.conversionToBase, baseUnit)}` : null)
}
