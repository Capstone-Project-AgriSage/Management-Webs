import { AlertTriangle, Info } from 'lucide-react'
import type { PurchasePlan } from '@/api/purchasePlansApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatQtyUnit } from '@/utils/units'

export type PlanDecision = 'reject' | 'closeShort' | 'cancel'

export default function PurchasePlanDecisionModal({ plan, decision, reason, onReasonChange, busy, error, onClose, onConfirm }: {
  plan: PurchasePlan; decision: PlanDecision; reason: string; onReasonChange: (value: string) => void
  busy: boolean; error: string; onClose: () => void; onConfirm: () => void
}) {
  const cancel = decision === 'cancel'
  const reject = decision === 'reject'
  const title = cancel ? 'Hủy kế hoạch nhập hàng' : reject ? 'Từ chối kế hoạch' : 'Kết thúc thiếu hàng'
  const label = cancel ? 'Lý do hủy' : reject ? 'Lý do từ chối' : 'Lý do kết thúc'
  return <DetailModal open title={title} busy={busy} onClose={onClose} panelClassName="purchase-plan-decision-panel">
    <ModalLayout header={<h3 className="flex items-center gap-3">
      <AlertTriangle size={22} aria-hidden="true" className={cancel ? 'text-rose-600' : 'text-amber-600'} />{title}
    </h3>} footer={<div>
      <button type="button" disabled={busy} className="agrisage-button rounded-lg border border-outline-variant px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={onClose}>Quay lại</button>
      <button type="button" disabled={busy || !reason.trim()} onClick={onConfirm}
        className={'agrisage-button rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 ' + (cancel ? 'bg-rose-600' : 'bg-primary')}>
        {busy ? 'Đang xử lý…' : cancel ? 'Xác nhận hủy' : reject ? 'Xác nhận từ chối' : 'Xác nhận kết thúc'}
      </button>
    </div>}>
      <p className="text-sm">{cancel ? 'Bạn có chắc chắn muốn hủy kế hoạch nhập hàng này không?'
        : reject ? 'Bạn có chắc chắn muốn từ chối kế hoạch này không?' : 'Bạn có chắc chắn muốn kết thúc kế hoạch khi chưa nhận đủ hàng?'}</p>
      {!reject && <section className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm">
        {cancel && <dl className="space-y-2 border-b border-outline-variant pb-3">
          <div><dt className="text-on-surface-variant">Mã kế hoạch</dt><dd className="mt-1 font-semibold">{plan.planNumber || '—'}</dd></div>
          <div><dt className="text-on-surface-variant">Nhà cung cấp</dt><dd className="mt-1 font-semibold">{plan.supplierName}</dd></div>
        </dl>}
        {plan.lines.map(line => <div key={line.storeProductId} className="space-y-2">
          {plan.lines.length > 1 && <p className="font-medium">{line.productName}</p>}
          <dl className="grid grid-cols-3 gap-3">
            {[['Đã đặt', line.orderedBaseQuantity], ['Đã nhận', line.receivedBaseQuantity], [cancel ? 'Chưa nhận' : 'Còn thiếu', line.remainingBaseQuantity]].map(([name, value], index) =>
              <div key={name}><dt className="text-xs text-on-surface-variant">{name}</dt><dd className={'mt-1 font-semibold ' + (!cancel && index === 2 ? 'text-rose-600' : '')}>
                {formatQtyUnit(Number(value) / line.conversionToBase, line.purchaseUnit)}
              </dd></div>)}
          </dl>
        </div>)}
      </section>}
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="plan-decision-reason">{label} <span className="text-rose-600">*</span></label>
        <textarea id="plan-decision-reason" required disabled={busy} maxLength={1000} value={reason} onChange={event => onReasonChange(event.target.value)}
          placeholder={cancel ? 'Nhập lý do hủy kế hoạch…' : reject ? 'Nhập lý do từ chối…' : 'Nhập lý do không tiếp tục nhận hàng…'}
          className="w-full rounded-lg border border-outline-variant bg-surface p-3 text-sm" />
      </div>
      {!reject && <p className="flex items-start gap-2 text-xs text-on-surface-variant"><Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        {cancel ? 'Sau khi hủy, kế hoạch không thể tiếp tục nhận hàng. Thông tin vẫn được lưu trong lịch sử.' : 'Số lượng hàng còn thiếu sẽ không tiếp tục được nhận theo kế hoạch này.'}
      </p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </ModalLayout>
  </DetailModal>
}
