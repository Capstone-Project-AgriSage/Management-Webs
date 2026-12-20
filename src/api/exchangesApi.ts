import { api } from './client'
import type { PickupAddressInput, SalesReturn } from './returnsApi'
export type ExchangeStatus = 'REQUESTED' | 'APPROVED' | 'RECEIVED' | 'READY_TO_COMPLETE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'
export const exchangeStatus: Record<ExchangeStatus, string> = { REQUESTED: 'Chờ duyệt', APPROVED: 'Đã duyệt', RECEIVED: 'Đang kiểm tra', READY_TO_COMPLETE: 'Chờ quyết toán', COMPLETED: 'Hoàn thành', REJECTED: 'Bị từ chối', CANCELLED: 'Đã hủy' }
// Exchange at home (EXCHANGES.md): IN_STORE at the counter, AT_HOME collected by a driver and delivered.
export type ExchangeMethod = 'IN_STORE' | 'AT_HOME'
export const exchangeMethod: Record<ExchangeMethod, string> = { IN_STORE: 'Tại cửa hàng', AT_HOME: 'Đổi tại nhà' }
export type ExchangeRefundMethod = 'CASH_ON_DELIVERY' | 'BANK_TRANSFER'
export const exchangeRefundMethod: Record<ExchangeRefundMethod, string> = { CASH_ON_DELIVERY: 'Tiền mặt qua tài xế', BANK_TRANSFER: 'Chuyển khoản' }
export interface RefundBank { bankName: string; accountNumber: string; accountHolder: string }
export interface ReturnSource { deliveryItemLotAllocationId: string | null; originalStockMovementItemId: string | null; inventoryLotId: string; lotNumber: string | null; returnableBaseQuantity: number; returnDeadline?: string | null }
export interface Exchangeable { exchangeBlockedReason?: string | null; returnBlockedReason?: string | null; orderNumber: string; items: { orderItemId: string; storeProductId?: string | null; productName: string; returnableBaseQuantity: number; alreadyReturnedBaseQuantity: number; fulfilledBaseQuantity: number; unitPrice: number; conversionToBase: number; returnDeadline?: string | null; sources: ReturnSource[] }[] }
export interface ExchangeReturnLine { id: string; orderItemId: string; returnedBaseQuantity: number; returnValue: number; conditionStatus: string; inspectionNote: string | null; inventoryDisposition: string }
export interface ExchangeListItem { counterOutstanding?: number | null; id: string; orderId: string; orderNumber: string; returnNumber: string; customerName: string; status: ExchangeStatus; replacementAmount: number; difference: number | null; createdAt: string }
export interface ReplacementLine { id: string; storeProductId: string; productPackagingId: string; productName: string; packagingName: string; quantity: number; baseQuantity: number; unitPrice: number; lineTotal: number }
export interface ExchangeReplacement { orderId: string; orderNumber: string; orderStatus: string; fulfillmentType: 'PICKUP' | 'DELIVERY'; remainingToPay: number }
// One-trip exchange at home (EXCHANGES.md, 2026-12-07): money follows how the original order was settled.
export type ExchangeOriginalSettlement = 'CREDIT' | 'ONLINE' | 'CASH'
export const exchangeOriginal: Record<ExchangeOriginalSettlement, string> = { CREDIT: 'Mua ghi nợ', ONLINE: 'Đã trả qua payOS', CASH: 'Trả tiền mặt' }
export interface ExchangeSettlement {
 oneTrip: boolean; originalSettlement: ExchangeOriginalSettlement | null; paymentDueAt: string | null
 doorDecidedByName: string | null; doorFailureReason: string | null; doorProofUrl: string | null
 transferDue: number; cashAtDoor: number
}
export interface Exchange {
 counterInspectionPending?: boolean
 deferredCounterSettlement?: boolean
 counterOutstanding?: number | null
 id: string; orderId: string; orderNumber: string; status: ExchangeStatus; reason: string; replacementAmount: number; difference: number | null
 replacementOrderId: string | null; replacementOrderNumber: string | null; settlementReference: string | null; createdAt: string; completedAt: string | null
 replacements: ReplacementLine[]; originalItems: { orderItemId: string; productName: string; packagingName: string; storeProductId?: string }[]
 history: { action: string; occurredAt: string; reason: string | null; actorName?: string | null }[]
 return: { evidenceImageUrl?: string | null; id: string; returnNumber: string; customerName: string; status: string; totalReturnAmount: number; totalDebtAdjustment: number; totalRefundAmount: number; items: ExchangeReturnLine[]; refunds: { id: string; refundNumber: string; amount: number; refundMethod: string; status: string; proofFileUrl?: string | null; externalReference?: string | null }[]; collection?: SalesReturn['collection'] }
 method?: ExchangeMethod; refundMethod?: ExchangeRefundMethod | null; refundBank?: RefundBank | null; replacement?: ExchangeReplacement | null
 settlement?: ExchangeSettlement | null
}
export interface ExchangeRequest {
 orderId: string; requestKey: string; reason: string
 items: { orderItemId: string; returnedBaseQuantity: number; reasonCode: string; deliveryItemLotAllocationId?: string | null; originalStockMovementItemId?: string | null }[]
 replacements: { storeProductId: string; productPackagingId: string; quantity: number }[]
 method?: ExchangeMethod; pickupAddressId?: string | null; pickupAddress?: PickupAddressInput | null; refundMethod?: ExchangeRefundMethod | null; refundBank?: RefundBank | null
}
export interface ExchangeMethodChange { method: ExchangeMethod; pickupAddress?: PickupAddressInput | null; refundMethod?: ExchangeRefundMethod | null; refundBank?: RefundBank | null }
export interface ExchangeCompletion { confirmedDifference: number; settlementReference?: string | null; lots?: { replacementItemId: string; inventoryLotId: string; baseQuantity: number }[] | null; refundProofUrl?: string | null }
export interface ExchangeSummary { receivedAmount: number; refundedAmount: number; netReceivedAmount: number }
export interface ExchangePage { items: ExchangeListItem[]; totalCount: number; totalPages: number; page: number; pageSize: number; summary: ExchangeSummary }
const base = '/api/exchanges'
const post = <T,>(url: string, data?: unknown) => api<T>(url, { method: 'POST', ...(data === undefined ? {} : { body: JSON.stringify(data) }) })
export const exchangesApi = {
 list: (params: { page?: number; orderId?: string; status?: string; search?: string } = {}) => api<ExchangePage>(`${base}?${new URLSearchParams(Object.entries(params).filter(([,v]) => v !== undefined && v !== '').map(([k,v]) => [k, String(v)]))}`),
 get: (id: string) => api<Exchange>(`${base}/${id}`),
 setCounterReplacements: (id: string, replacements: ExchangeRequest['replacements']) => api<Exchange>(`${base}/${id}/replacements`, { method: 'PUT', body: JSON.stringify({ replacements }) }),
 exchangeable: (id: string) => api<Exchangeable>(`/api/orders/${id}/exchangeable`),
 checkReplacements: (orderId: string, replacements: ExchangeRequest['replacements']) => post<void>(`${base}/check-replacements`, { orderId, replacements }),
 create: (data: ExchangeRequest) => post<Exchange>(base, data),
 action: (id: string, action: string, reason?: string) => post<Exchange>(`${base}/${id}/${action}`, reason ? { reason } : undefined),
 inspect: (id: string, itemId: string, conditionStatus: string, inspectionNote: string) => api<Exchange>(`${base}/${id}/items/${itemId}/inspection`, { method: 'PUT', body: JSON.stringify({ conditionStatus, inspectionNote }) }),
 complete: (id: string, data: ExchangeCompletion) => post<Exchange>(`${base}/${id}/complete`, data),
 assignPickup: (id: string, storeMemberId: string, extra: { scheduledAt: string | null; note: string | null }) => post<Exchange>(`${base}/${id}/assign-pickup`, { storeMemberId, ...extra }),
 cancelPickup: (id: string, reason: string) => post<Exchange>(`${base}/${id}/cancel-pickup`, { reason }),
 changeMethod: (id: string, data: ExchangeMethodChange) => post<Exchange>(`${base}/${id}/method`, data),
 // One trip: the store's bank transfer of the refund, with its reference and screenshot.
 completeRefund: (id: string, data: { settlementReference?: string | null; refundProofUrl: string }) => post<Exchange>(`${base}/${id}/complete-refund`, data),
}
export const isOneTrip = (e: Exchange) => e.settlement?.oneTrip === true
// A CREDIT original: what the replacement order still lacks becomes debt when it is delivered, nothing is paid by payOS.
export const isCreditOriginal = (e: Exchange) => e.settlement?.originalSettlement === 'CREDIT'
export const payOsDue = (e: Exchange) => (isCreditOriginal(e) ? 0 : e.replacement?.remainingToPay ?? 0)
// The label of a COMPLETED exchange at home follows its replacement order (EXCHANGES.md: derived, no extra status).
export function exchangeProgress(e: Exchange): string {
 if (isOneTrip(e)) {
  if (e.status === 'APPROVED' && e.replacement) return payOsDue(e) > 0 ? 'Chờ khách thanh toán chênh lệch' : 'Chờ giao đổi tại nhà'
  if (e.status === 'REJECTED' && e.settlement?.doorFailureReason) return 'Không đổi được tại nhà'
  if (e.status === 'COMPLETED' && (e.settlement?.transferDue ?? 0) > 0) return 'Hoàn thành – chờ chuyển khoản hoàn'
  return exchangeStatus[e.status]
 }
 if (e.status !== 'COMPLETED' || e.method !== 'AT_HOME' || !e.replacement) return exchangeStatus[e.status]
 if (payOsDue(e) > 0) return 'Chờ khách thanh toán chênh lệch'
 if (e.replacement.orderStatus !== 'COMPLETED') return 'Đã quyết toán – đang giao hàng mới'
 return exchangeStatus.COMPLETED
}
