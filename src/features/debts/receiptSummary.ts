import { paymentsApi, type PaymentListQuery, type PaymentListSummary } from '@/api/paymentsApi'
import { todayIsoVn } from '@/utils/date'

export type ReceiptSummary = PaymentListSummary & { today?: number }

// Intersect the selected period with today. Pending transfers have no confirmation date.
export async function receiptSummary(query: PaymentListQuery, pending: boolean, signal?: AbortSignal): Promise<ReceiptSummary> {
  const today = todayIsoVn()
  const from = pending ? query.fromDate : query.confirmedFrom
  const to = pending ? query.toDate : query.confirmedTo
  const outside = (from && from > today) || (to && to < today)
  const dates = pending ? { fromDate: today, toDate: today } : { confirmedFrom: today, confirmedTo: today }
  const total = paymentsApi.getPaymentsSummary(query, signal)
  const daily = outside ? 0 : from === today && to === today ? total.then(s => s.count)
    : paymentsApi.getPaymentsSummary({ ...query, ...dates }, signal).then(s => s.count).catch(() => undefined)
  const [summary, todayCount] = await Promise.all([total, daily])
  return { ...summary, today: todayCount }
}

