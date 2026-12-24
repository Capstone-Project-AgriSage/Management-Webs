import { formatQtyUnit } from '@/utils/units'
import type { StockDisposal } from '@/api/stockDisposalsApi'

export const DISPOSAL_REASONS = [
  { value: 'EXPIRED', label: 'Hết hạn sử dụng' }, { value: 'DAMAGED', label: 'Hư hỏng' },
  { value: 'LOST', label: 'Mất / thất thoát' }, { value: 'OTHER', label: 'Khác' },
] as const
export const DISPOSAL_STATUS = {
  PENDING_CONFIRMATION: 'Chờ xác nhận', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy',
} as const
export const disposalReasonLabel = (code: string) => DISPOSAL_REASONS.find(r => r.value === code)?.label ?? code

/** "2 thùng + 3 gói lẻ" when the request names packages; null when the total says it all. */
export function disposalPackages(row: StockDisposal): string | null {
  if (row.wholePackageCount == null || row.looseBaseQuantity == null || !row.packageUnit) return null
  return [row.wholePackageCount ? formatQtyUnit(row.wholePackageCount, row.packageUnit) : '',
    row.looseBaseQuantity ? `${formatQtyUnit(row.looseBaseQuantity, row.baseUnit)} lẻ` : ''].filter(Boolean).join(' + ')
}
