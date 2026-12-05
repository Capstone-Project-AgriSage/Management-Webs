import type { ExpiryRiskItem } from '@/api/replenishmentApi'
import { todayIsoVn } from '@/utils/date'

export function expiryRiskDays(item: ExpiryRiskItem, today = todayIsoVn()) {
  return Math.round((Date.parse(item.expiryDate.slice(0, 10)) - Date.parse(today)) / 86_400_000)
}

export function isExpiredRisk(item: ExpiryRiskItem) {
  return item.dataStatus === 'EXPIRED' || expiryRiskDays(item) < 0
}

export function expiryRiskDeadline(item: ExpiryRiskItem) {
  const days = expiryRiskDays(item)
  return days < 0 ? `Quá hạn ${Math.abs(days)} ngày` : days === 0 ? 'Hết hạn hôm nay' : `Còn ${days} ngày`
}

export function expiryRiskStatus(item: ExpiryRiskItem) {
  if (isExpiredRisk(item)) return 'Đã hết hạn'
  if (item.dataStatus === 'HELD_STOCK') return 'Lô đang giữ / khóa'
  if (item.dataStatus === 'PACKAGING_UNVERIFIED') return 'Chưa xác nhận đóng gói'
  if (item.atRiskBaseQuantity == null) return 'Chưa đủ dữ liệu dự báo'
  return item.atRiskBaseQuantity > 0 ? 'Có nguy cơ tồn dư' : 'Dự kiến tiêu thụ hết'
}

export function expiryRiskAnalysis(item: ExpiryRiskItem) {
  const expired = isExpiredRisk(item)
  const unavailable = expired || item.lotStatus !== 'ACTIVE' || item.dataStatus === 'HELD_STOCK' || item.dataStatus === 'PACKAGING_UNVERIFIED'
  const available = unavailable ? 0 : Math.max(0, item.onHandBaseQuantity - item.reservedBaseQuantity)
  const risk = item.atRiskBaseQuantity
  const denominator = unavailable ? item.onHandBaseQuantity : available
  const ratio = risk == null || denominator <= 0 ? null : Math.min(100, Math.max(0, risk / denominator * 100))
  const expectedSales = risk == null ? null : unavailable ? 0 : Math.max(0, available - risk)
  const cost = risk != null && risk > 0 && item.atRiskValue != null ? item.atRiskValue / risk : null
  return { expired, unavailable, available, ratio, expectedSales, cost }
}
