import type { ApprovalEvent } from '@/api/purchasePlansApi'
import { receiptApprovalReasonLabel } from './receiptLabels'
import { vnDateTime } from '@/utils/date'

const labels: Record<string, string> = {
  PURCHASE_PLAN_SUBMITTED: 'Gửi duyệt',
  PURCHASE_PLAN_APPROVED: 'Duyệt kế hoạch',
  PURCHASE_PLAN_REJECTED: 'Từ chối kế hoạch',
  PURCHASE_PLAN_CLOSED_SHORT: 'Kết thúc thiếu hàng',
  PURCHASE_PLAN_CANCELLED: 'Hủy kế hoạch',
  GOODS_RECEIPT_SUBMITTED: 'Gửi phiếu chờ duyệt',
  GOODS_RECEIPT_CONFIRMED: 'Xác nhận ghi kho',
  GOODS_RECEIPT_REJECTED: 'Từ chối phiếu',
}

export default function ApprovalHistory({ events }: { events?: ApprovalEvent[] }) {
  if (!events?.length) return null
  return <section className="space-y-2 rounded-xl border border-outline-variant p-4">
    <h4 className="font-semibold">Lịch sử phê duyệt</h4>
    <ol className="divide-y divide-outline-variant text-sm">
      {events.map((event, index) => <li key={event.action + index} className="space-y-1 py-2">
        <p><strong>{labels[event.action] ?? event.action}</strong> · {event.actorName ?? '—'} · {vnDateTime(event.occurredAt)}</p>
        {event.reason && <p className="whitespace-pre-wrap">{event.action === 'GOODS_RECEIPT_SUBMITTED'
          ? event.reason.split(',').map(receiptApprovalReasonLabel).join(' · ') : event.reason}</p>}
      </li>)}
    </ol>
  </section>
}
