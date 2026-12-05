import { formatQtyUnit, unitLabel } from './units.ts'
import { countPackagingEquivalent, displayPackagingUnit, isMeasuredUnit, type DisplayPackaging } from './packagingHierarchy.ts'
export type { DisplayPackaging } from './packagingHierarchy.ts'

export interface PhysicalQuantity { confirmed: boolean; whole: number | null; loose: number | null }
export type QuantityIntent = 'physical' | 'base' | 'equivalent' | 'demand' | 'purchase' | 'threshold'
export interface QuantityOptions {
  value: number | null | undefined; baseUnit: string; packaging?: DisplayPackaging | null
  intent?: QuantityIntent; physical?: PhysicalQuantity | null; signed?: boolean
}
export function quantityDisplay({ value, baseUnit, packaging, intent = 'base', physical, signed }: QuantityOptions) {
  if (value == null || !Number.isFinite(value)) return { primary: 'Chưa xác định', secondary: null }
  const base = formatQtyUnit(value, baseUnit)
  const pack = packaging && Number.isSafeInteger(packaging.conversionToBase) && packaging.conversionToBase > 0 ? packaging : null
  const converted = pack && (pack.conversionToBase !== 1 || unitLabel(pack.unitCode) !== unitLabel(baseUnit))
  const prefix = signed && value > 0 ? '+' : ''
  const countedEquivalent = countPackagingEquivalent(value, baseUnit, pack)
  if (!isMeasuredUnit(baseUnit) && pack?.levels?.length) {
    if (intent === 'threshold') return countedEquivalent ? { primary: countedEquivalent, secondary: `Tổng ${base}` } : { primary: base, secondary: null }
    if (intent === 'physical' || intent === 'equivalent')
      return countedEquivalent ? { primary: `≈ ${prefix}${countedEquivalent}`, secondary: `Tổng ${base}` } : { primary: prefix + base, secondary: null }
    if (intent === 'demand') return { primary: base, secondary: countedEquivalent ? `Tương đương ${countedEquivalent}` : null }
    if (intent === 'purchase' && !converted) return { primary: prefix + base, secondary: countedEquivalent ? `Tương đương ${countedEquivalent}` : null }
  }
  if (!converted) return { primary: prefix + formatQtyUnit(value, pack?.unitCode || baseUnit), secondary: null }
  const equivalent = `${(value / pack.conversionToBase).toLocaleString('vi-VN', { maximumFractionDigits: 6 })} ${unitLabel(pack.unitCode)}`
  if (intent === 'threshold') return { primary: formatQtyUnit(value / pack.conversionToBase, displayPackagingUnit(pack)), secondary: `Tổng ${base}` }
  if (intent === 'physical') {
    const known = physical?.confirmed && physical.whole != null && physical.loose != null
      && physical.whole >= 0 && physical.loose >= 0 && Number.isSafeInteger(physical.whole)
      && physical.whole * pack.conversionToBase + physical.loose === value
    if (!known) return { primary: base, secondary: 'Chưa xác nhận đóng gói' }
    return { primary: `${formatQtyUnit(physical.whole!, pack.unitCode)}${physical.loose ? ` + ${formatQtyUnit(physical.loose, baseUnit)} lẻ` : ''}`, secondary: `Tổng ${base}` }
  }
  if (intent === 'demand') return { primary: base, secondary: `Tương đương ${equivalent}` }
  if (intent === 'purchase') {
    const count = value / pack.conversionToBase
    return Number.isSafeInteger(count)
      ? { primary: prefix + formatQtyUnit(count, displayPackagingUnit(pack)), secondary: base }
      : { primary: prefix + base, secondary: `Tương đương ${equivalent} · chưa tròn quy cách nhập` }
  }
  if (intent === 'equivalent') return { primary: `${prefix}≈ ${equivalent} quy đổi`, secondary: base }
  return { primary: prefix + base, secondary: null }
}
