import { formatQtyUnit, unitLabel } from './units.ts'

export interface PackagingLevel { unitCode: string; conversionToBase: number; packagingName?: string | null }
export interface DisplayPackaging {
  unitCode: string; conversionToBase: number
  levels?: PackagingLevel[] | null; basePackagingName?: string | null
  isHistoricalSnapshot?: boolean
}
export const isMeasuredUnit = (code: string) => ['KG', 'GRAM', 'LITER', 'ML'].includes(code.toUpperCase())

/** A configured packaging name may explicitly call a custom BOX a "thùng". Keep that catalog label. */
export function packagingUnitLabel(level: PackagingLevel): string {
  return level.packagingName?.trim().match(/^(bao|thùng|hộp|gói|chai|can|phuy|cái)\b/iu)?.[1].toLocaleLowerCase('vi-VN') ?? unitLabel(level.unitCode)
}

export function displayPackagingUnit(packaging: DisplayPackaging | null | undefined): string {
  if (!packaging) return ''
  const level = packaging.levels?.find(p => p.conversionToBase === packaging.conversionToBase && p.unitCode === packaging.unitCode)
    ?? packaging.levels?.find(p => p.conversionToBase === packaging.conversionToBase)
  return level ? packagingUnitLabel(level) : unitLabel(packaging.unitCode)
}

export function packagingLevels(packaging: DisplayPackaging | null | undefined): PackagingLevel[] {
  const levels = (packaging?.levels ?? []).filter(p => Number.isSafeInteger(p.conversionToBase) && p.conversionToBase > 0)
    .sort((a, b) => b.conversionToBase - a.conversionToBase)
  return levels.filter((p, i) => levels.findIndex(other => other.conversionToBase === p.conversionToBase) === i)
}

export function packagingContent(packaging: DisplayPackaging | null | undefined): string | null {
  // Read only explicit nominal content, never concentrations like 25WG or 325SC in product names.
  const match = packaging?.basePackagingName?.match(/(\d+(?:[.,]\d+)?)\s*(kg|gram|g|ml|lít|l)\b/iu)
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return null
  const unit = match[2].toLocaleLowerCase('vi-VN')
  return `${value.toLocaleString('vi-VN')} ${unit === 'gram' ? 'g' : unit === 'l' ? 'lít' : unit}`
}

export function packagingDescription(packaging: DisplayPackaging | null | undefined, baseUnit: string): string | null {
  const levels = packagingLevels(packaging)
  const relations = levels.filter(p => p.conversionToBase > 1).map(parent => {
    const child = levels.find(p => p.conversionToBase < parent.conversionToBase && parent.conversionToBase % p.conversionToBase === 0)
    return child ? `1 ${packagingUnitLabel(parent)} = ${formatQtyUnit(parent.conversionToBase / child.conversionToBase, packagingUnitLabel(child))}`
      : `1 ${packagingUnitLabel(parent)} = ${formatQtyUnit(parent.conversionToBase, baseUnit)}`
  })
  const content = packagingContent(packaging)
  if (content && !isMeasuredUnit(baseUnit)) relations.push(`1 ${unitLabel(baseUnit)} = ${content}`)
  return relations.length ? relations.join(' · ') + (packaging?.isHistoricalSnapshot ? ' (quy cách chứng từ)' : '') : null
}

/** Arithmetic equivalents of count units; this does not assert unopened carton/box counts. */
export function countPackagingEquivalent(value: number, baseUnit: string, packaging: DisplayPackaging | null | undefined): string | null {
  if (isMeasuredUnit(baseUnit) || !Number.isSafeInteger(value) || value === 0) return null
  const levels = packagingLevels(packaging).filter(p => p.conversionToBase > 1)
  // Ambiguous non-nested levels must not double-count the same base units.
  const nested: PackagingLevel[] = []
  for (const level of levels) if (!nested.length || nested[nested.length - 1].conversionToBase % level.conversionToBase === 0) nested.push(level)
  if (!nested.length) return null
  let remainder = Math.abs(value)
  const parts: string[] = []
  for (const level of nested) {
    const quantity = Math.floor(remainder / level.conversionToBase)
    if (quantity) parts.push(formatQtyUnit(quantity, packagingUnitLabel(level)))
    remainder %= level.conversionToBase
  }
  if (!parts.length) return null
  if (remainder) parts.push(formatQtyUnit(remainder, baseUnit))
  return value < 0 ? `-(${parts.join(' + ')})` : parts.join(' + ')
}
