import type { OrderResponse } from '@/api/types'
import type { OrderPaymentsSummary } from '@/api/paymentsApi'

export type OrderStepKey = 'PAY' | 'CONFIRM' | 'PREPARE' | 'READY' | 'HANDOVER' | 'DONE'
export type OrderStepAction = 'PAY' | 'WAIT_PAYMENT' | 'CONFIRM' | 'START_PREPARING' | 'MARK_READY' | 'PICKUP' | 'CREATE_DELIVERY' | 'NONE'
export interface OrderStep { key: OrderStepKey; label: string }
export interface OrderStepState { steps: OrderStep[]; current: number; cancelled: boolean; action: OrderStepAction; hint: string | null }
export interface OrderStepContext { counter: boolean; plannable: number | null; fulfilledAll?: boolean }

// Payment, delivery notes and COD custody each have their own state; they do not add steps to the order progress bar.
export function orderSteps(order: Pick<OrderResponse, 'status' | 'settlementType' | 'fulfillmentType'>,
  payment: Pick<OrderPaymentsSummary, 'remainingToPay'> | null, context: OrderStepContext): OrderStepState {
  const delivery = order.fulfillmentType === 'DELIVERY'
  const steps: OrderStep[] = [ { key: 'CONFIRM', label: 'Xác nhận' },
    ...(delivery ? [{ key: 'PREPARE' as const, label: 'Chuẩn bị' }] : []),
    { key: 'HANDOVER', label: delivery ? 'Giao hàng' : 'Bàn giao' }, { key: 'DONE', label: 'Hoàn tất' } ]
  const at = (key: OrderStepKey) => steps.findIndex(s => s.key === key)
  const state = (key: OrderStepKey, action: OrderStepAction, hint: string | null): OrderStepState => ({ steps, current: at(key), cancelled: false, action, hint })
  if (['CANCELLED', 'PARTIALLY_CANCELLED'].includes(order.status)) return { steps, current: -1, cancelled: true, action: 'NONE', hint: order.status === 'CANCELLED' ? 'Đơn đã hủy.' : 'Phần hàng chưa giao đã hủy.' }
  if (order.status === 'COMPLETED') return { steps, current: steps.length, cancelled: false, action: 'NONE', hint: null }
  if (order.status === 'PENDING_CONFIRMATION') {
    if (order.settlementType === 'FULL_PAYMENT') {
      if (!payment) return state('CONFIRM', 'NONE', null)
      if (payment.remainingToPay > 0) return state('CONFIRM', context.counter ? 'PAY' : 'WAIT_PAYMENT', 'Chờ thanh toán được hệ thống xác minh để giữ hàng.')
    }
    return state('CONFIRM', 'CONFIRM', 'Xác nhận để giữ hàng và hạn mức mua chịu nếu có.')
  }
  if (order.settlementType === 'COD' && context.fulfilledAll && payment && payment.remainingToPay > 0)
    return state('HANDOVER', 'PAY', 'Hàng đã giao đủ. Nhân viên có quyền thu tiền xử lý phần COD còn thiếu; không chuyển thành mua chịu.')
  if (!delivery) return state('HANDOVER', 'PICKUP', 'Kiểm tra lô và bàn giao hàng thực tế cho khách.')
  if (context.plannable === null) return state('PREPARE', 'NONE', 'Đang tải kế hoạch giao hàng…')
  if (context.plannable > 0) return state('PREPARE', 'CREATE_DELIVERY', 'Chuẩn bị hàng và phân công tài xế trong một bước.')
  return state('HANDOVER', 'NONE', order.settlementType === 'COD' && payment && payment.remainingToPay > 0
    ? 'Theo dõi giao hàng và thu đủ COD; đơn tự hoàn tất khi đủ điều kiện.'
    : 'Theo dõi các phiếu giao bên dưới; đơn tự hoàn tất khi giao đủ hàng.')
}
