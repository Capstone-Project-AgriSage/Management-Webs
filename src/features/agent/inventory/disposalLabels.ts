export const DISPOSAL_REASONS = [
  { value: 'EXPIRED', label: 'Hết hạn sử dụng' }, { value: 'DAMAGED', label: 'Hư hỏng' },
  { value: 'LOST', label: 'Mất / thất thoát' }, { value: 'OTHER', label: 'Khác' },
] as const
export const DISPOSAL_STATUS = {
  PENDING_CONFIRMATION: 'Chờ xác nhận', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy',
} as const
export const disposalReasonLabel = (code: string) => DISPOSAL_REASONS.find(r => r.value === code)?.label ?? code
