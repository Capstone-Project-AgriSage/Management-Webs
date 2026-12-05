import type { ReplenishmentItem } from '@/api/replenishmentApi'
import { formatQtyUnit } from '@/utils/units'
import { formatStockQuantity } from './stockDisplay'

export function planningPackaging(row: ReplenishmentItem) {
  const conversion = row.purchaseConversionToBase
  if (!row.purchaseUnit || !Number.isSafeInteger(conversion) || conversion <= 0) return null
  return { ...row.displayPackaging, unitCode: row.purchaseUnit.trim().replace(/\s+\d.*$/, ''), conversionToBase: conversion }
}

export function planningQuantityLabel(value: number | null | undefined, row: ReplenishmentItem) {
  return value == null ? 'Chưa xác định' : formatStockQuantity(value, { baseUnit: row.baseUnit, displayPackaging: planningPackaging(row) })
}

export function planningBaseLabel(value: number | null | undefined, row: ReplenishmentItem) {
  return value == null ? 'Chưa xác định' : formatQtyUnit(value, row.baseUnit)
}
