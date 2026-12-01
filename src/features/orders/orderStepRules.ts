import type { OrderResponse } from '@/api/types'
import type { OrderPaymentsSummary } from '@/api/paymentsApi'

/**
 * The steps of an order, walked in this order on the management web (FE_GUIDE_FLOW_1 M5, 2026-11-30):
 * pay (paid-in-full orders) → confirm → start preparing → ready → hand over (counter pickup or delivery notes) → done.
 * The API also accepts skipping "preparing" and "ready"; this screen does not, so a step is only offered when its turn
 * comes and the order detail shows one main button: the next step.
 */
export type OrderStepKey = 'PAY' | 'CONFIRM' | 'PREPARE' | 'READY' | 'HANDOVER' | 'DONE'

export type OrderStepAction =
  | 'PAY' // take the cash at the counter
  | 'WAIT_PAYMENT' // an online order waits for the Farmer's payOS payment: no button
  | 'CONFIRM'
  | 'START_PREPARING'
  | 'MARK_READY'
  | 'PICKUP'
  | 'CREATE_DELIVERY'
  | 'NONE'

export interface OrderStep {
  key: OrderStepKey
  label: string
}

export interface OrderStepState {
  steps: OrderStep[]
  /** The step being done now; steps.length once everything is done; -1 for a cancelled order or while loading. */
  current: number
  cancelled: boolean
  action: OrderStepAction
  /** One sentence under the steps: what to do next, or why there is nothing to press. */
  hint: string | null
}

export interface OrderStepContext {
  /** The order was made at the counter: its cash is taken here (an online order is paid through payOS). */
  counter: boolean
  /** Packs still free to put on a new delivery note; null while not known yet. */
  plannable: number | null
}

export function orderSteps(
  order: Pick<OrderResponse, 'status' | 'settlementType' | 'fulfillmentType'>,
  payment: Pick<OrderPaymentsSummary, 'remainingToPay'> | null,
  context: OrderStepContext,
): OrderStepState {
  const paidInFull = order.settlementType === 'FULL_PAYMENT'
  const delivery = order.fulfillmentType === 'DELIVERY'
  const steps: OrderStep[] = [
    ...(paidInFull ? [{ key: 'PAY' as const, label: 'Thanh toán' }] : []),
    { key: 'CONFIRM', label: 'Xác nhận' },
    { key: 'PREPARE', label: 'Chuẩn bị' },
    { key: 'READY', label: 'Sẵn sàng' },
    { key: 'HANDOVER', label: delivery ? 'Giao hàng' : 'Nhận tại quầy' },
    { key: 'DONE', label: 'Hoàn tất' },
  ]
  const at = (key: OrderStepKey) => steps.findIndex((s) => s.key === key)
  const state = (current: number, action: OrderStepAction, hint: string | null): OrderStepState => ({
    steps, current, cancelled: false, action, hint,
  })

  switch (order.status) {
    case 'CANCELLED':
      return { steps, current: -1, cancelled: true, action: 'NONE', hint: 'Đơn đã hủy, không còn bước nào.' }
    case 'PARTIALLY_CANCELLED':
      return { steps, current: -1, cancelled: true, action: 'NONE', hint: 'Đơn đã giao một phần, phần còn lại đã hủy.' }
    case 'COMPLETED':
      return state(steps.length, 'NONE', null)
    case 'PENDING_CONFIRMATION':
      if (paidInFull && !payment) return state(at('PAY'), 'NONE', null) // the payments are still loading
      if (paidInFull && payment!.remainingToPay > 0) {
        return context.counter
          ? state(at('PAY'), 'PAY', 'Bước tiếp theo: thu đủ tiền, rồi xác nhận đơn.')
          : state(at('PAY'), 'WAIT_PAYMENT', 'Chờ khách thanh toán đủ qua payOS, rồi mới xác nhận đơn.')
      }
      return state(at('CONFIRM'), 'CONFIRM', 'Bước tiếp theo: xác nhận đơn để giữ hàng.')
    case 'CONFIRMED':
      return state(at('PREPARE'), 'START_PREPARING', 'Bước tiếp theo: bắt đầu chuẩn bị hàng.')
    case 'PREPARING':
      return state(at('READY'), 'MARK_READY', 'Bước tiếp theo: báo hàng đã sẵn sàng.')
    case 'READY_FOR_FULFILLMENT':
    case 'PARTIALLY_FULFILLED': {
      const more = order.status === 'PARTIALLY_FULFILLED'
      if (!delivery) {
        return state(at('HANDOVER'), 'PICKUP', more ? 'Bước tiếp theo: giao tiếp phần còn lại tại quầy.' : 'Bước tiếp theo: giao hàng cho khách tại quầy.')
      }
      if (context.plannable === 0) {
        return state(at('HANDOVER'), 'NONE', 'Đã lập phiếu cho toàn bộ hàng, theo dõi ở các phiếu giao bên dưới.')
      }
      return state(at('HANDOVER'), 'CREATE_DELIVERY', more ? 'Bước tiếp theo: lập phiếu giao cho phần còn lại.' : 'Bước tiếp theo: lập phiếu giao hàng.')
    }
    default:
      return state(-1, 'NONE', null)
  }
}
