import type { CollectionMethod, ReturnCondition, ReturnPickupStatus, ReturnReason, ReturnStatus } from '@/api/returnsApi'
import type { RefundMethod, RefundStatus } from '@/api/refundsApi'

export function requiresCompensationReview(item: { conditionStatus: string; inventoryDisposition: string }): boolean {
  return item.inventoryDisposition === 'WRITE_OFF' && ['DAMAGED', 'EXPIRED', 'UNUSABLE'].includes(item.conditionStatus)
}

export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  REQUESTED: 'Chờ duyệt',
  APPROVED: 'Đã duyệt, chờ nhận hàng',
  REJECTED: 'Đã từ chối',
  RECEIVED: 'Đã nhận hàng, chờ kiểm tra',
  INSPECTED: 'Đã kiểm tra',
  // After the inspection is closed the stock (and debt) side is settled; this status then waits for the refunds.
  PARTIALLY_RESOLVED: 'Chờ hoàn tiền',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
}

export const RETURN_STATUS_BADGE_CLASS: Record<ReturnStatus, string> = {
  REQUESTED: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-sky-100 text-sky-800',
  REJECTED: 'bg-rose-100 text-rose-700',
  RECEIVED: 'bg-indigo-100 text-indigo-800',
  INSPECTED: 'bg-violet-100 text-violet-800',
  PARTIALLY_RESOLVED: 'bg-teal-100 text-teal-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-slate-200 text-slate-600',
}

export const RETURN_REASONS: { value: ReturnReason; label: string }[] = [
  { value: 'WRONG_PRODUCT', label: 'Giao nhầm sản phẩm' },
  { value: 'DAMAGED_PRODUCT', label: 'Sản phẩm hư hỏng' },
  { value: 'QUALITY_ISSUE', label: 'Lỗi chất lượng' },
  { value: 'EXPIRED_PRODUCT', label: 'Hết hạn dùng' },
  { value: 'DELIVERY_DAMAGE', label: 'Hỏng khi vận chuyển' },
  { value: 'CUSTOMER_REJECTION', label: 'Khách không muốn lấy nữa' },
  { value: 'OTHER', label: 'Lý do khác' },
]

export const RETURN_CONDITIONS: { value: Exclude<ReturnCondition, 'PENDING_INSPECTION'>; label: string; hint: string }[] = [
  { value: 'RESELLABLE', label: 'Còn bán được', hint: 'nhập lại vào đúng lô cũ' },
  { value: 'STORE_FAULT', label: 'Không bán được — lỗi cửa hàng', hint: 'được bù trừ/hoàn tiền, không nhập kho' },
  { value: 'DAMAGED', label: 'Hư hỏng do khách', hint: 'không nhận trả/đổi, không hoàn tiền' },
  { value: 'EXPIRED', label: 'Hết hạn, không do cửa hàng', hint: 'không nhận trả/đổi, không hoàn tiền' },
  { value: 'UNUSABLE', label: 'Không dùng được, không do cửa hàng', hint: 'không nhận trả/đổi, không hoàn tiền' },
]

export const CONDITION_LABEL: Record<ReturnCondition, string> = {
  PENDING_INSPECTION: 'Chưa kiểm tra',
  RESELLABLE: 'Còn bán được',
  STORE_FAULT: 'Không bán được — lỗi cửa hàng',
  DAMAGED: 'Hư hỏng',
  EXPIRED: 'Hết hạn',
  UNUSABLE: 'Không dùng được',
}

export const DISPOSITION_LABEL: Record<string, string> = {
  NONE: '-',
  RESTOCK: 'Nhập lại kho',
  WRITE_OFF: 'Không nhập lại (hủy)',
}

export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  PENDING: 'Chờ hoàn tiền',
  COMPLETED: 'Đã hoàn tiền',
  FAILED: 'Hoàn thất bại',
  CANCELLED: 'Đã hủy',
}

export const REFUND_STATUS_BADGE_CLASS: Record<RefundStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-rose-100 text-rose-700',
  CANCELLED: 'bg-slate-200 text-slate-600',
}

export const REFUND_METHOD_LABEL: Record<RefundMethod, string> = {
  EXCHANGE_CREDIT: 'Bù trừ đổi hàng',
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  OTHER_EXTERNAL: 'Hình thức khác',
}

export const COLLECTION_METHOD_LABEL: Record<CollectionMethod, string> = {
  STORE_DROP_OFF: 'Khách mang đến',
  STAFF_PICKUP: 'Nhân viên đến lấy',
}

/** One pickup attempt (FLOW_4 §6 pickup attempts). */
export const PICKUP_STATUS_LABEL: Record<ReturnPickupStatus, string> = {
  ASSIGNED: 'Đã phân công',
  PICKED_UP: 'Đã lấy hàng',
  FAILED: 'Không lấy được',
  CANCELLED: 'Đã hủy',
}

export const PICKUP_STATUS_BADGE_CLASS: Record<ReturnPickupStatus, string> = {
  ASSIGNED: 'bg-sky-100 text-sky-800',
  PICKED_UP: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-rose-100 text-rose-700',
  CANCELLED: 'bg-slate-200 text-slate-600',
}

/** Status text of a return: while waiting for refunds it says whether some refund is already paid. */
export function returnStatusText(status: ReturnStatus, refunds: { status: RefundStatus }[] = []): string {
  if (status === 'PARTIALLY_RESOLVED' && refunds.some((r) => r.status === 'COMPLETED')) return 'Đã hoàn tiền một phần'
  return RETURN_STATUS_LABEL[status]
}
