import { useEffect, useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { describeError } from '@/api/client'
import { goodsReceiptsApi } from '@/api/goodsReceiptsApi'
import { loadReceivingPlans, purchasePlansApi, receivingPlanStatuses, type PurchasePlan, type PurchasePlanListItem } from '@/api/purchasePlansApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import PermissionAction from '@/components/auth/PermissionAction'
import DateInput from '@/components/ui/DateInput'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Select from '@/components/ui/Select'
import StatusBadge from '@/components/ui/StatusBadge'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { vnDate } from '@/utils/date'
import { localInputToIso, nowLocalInput } from './receiptLabels'
import SupplierSelect from './SupplierSelect'

const fieldClass = 'w-full min-w-0 rounded-lg border border-outline-variant px-3 py-2 text-sm'
const labelClass = 'block text-sm font-medium text-on-surface'
const secondary = 'rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50'

interface CreateReceiptModalProps {
  onClose: () => void
  onCreated: (id: string) => void
  plan?: PurchasePlan
}

export default function CreateReceiptModal({ onClose, onCreated, plan }: CreateReceiptModalProps) {
  const { showToast } = useToast()
  const { has } = usePermission()
  const mayChoosePlan = has('REPLENISHMENT.READ')
  const [source, setSource] = useState<'plan' | 'unplanned'>('plan')
  const mode = plan || (mayChoosePlan && source === 'plan') ? 'plan' : 'unplanned'
  const [plans, setPlans] = useState<PurchasePlanListItem[] | null>(null)
  const [listError, setListError] = useState('')
  const [planId, setPlanId] = useState('')
  const [selected, setSelected] = useState<PurchasePlan | null>(null)
  const [planError, setPlanError] = useState('')
  const [manualSupplier, setManualSupplier] = useState('')
  const [received, setReceived] = useState(() => {
    const [date, time] = nowLocalInput().split('T')
    return { date, time }
  })
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
  const [deliveryReference, setDeliveryReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useWriteOperation()

  useEffect(() => {
    if (plan || mode !== 'plan' || !mayChoosePlan) return
    const controller = new AbortController()
    loadReceivingPlans(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setPlans(result)
        setListError('')
      }
    }).catch(error => {
      if (!controller.signal.aborted) setListError(describeError(error, 'Không tải được kế hoạch nhập hàng'))
    })
    return () => controller.abort()
  }, [mode, plan, mayChoosePlan])

  useEffect(() => {
    if (plan || mode !== 'plan' || !planId || !mayChoosePlan) return
    const controller = new AbortController()
    purchasePlansApi.get(planId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (!receivingPlanStatuses.some(status => status === result.status)) {
        setPlanError('Kế hoạch này đã ngừng nhận hàng. Hãy chọn kế hoạch khác.')
        return
      }
      setSelected(result)
      setPlanError('')
    }).catch(error => {
      if (!controller.signal.aborted) setPlanError(describeError(error, 'Không tải được chi tiết kế hoạch'))
    })
    return () => controller.abort()
  }, [mode, plan, planId, mayChoosePlan])

  const linkedPlan = mode === 'plan' ? plan ?? (mayChoosePlan && selected?.id === planId ? selected : null) : null
  const supplierId = mode === 'plan' ? linkedPlan?.supplierId : manualSupplier
  const receivedAt = received.date && received.time ? localInputToIso(received.date + 'T' + received.time) : undefined
  const futureReceipt = !!receivedAt && Date.parse(receivedAt) > Date.now()
  const needsInvoice = !!deliveryReference.trim() && !invoiceNumber.trim()
  const canSubmit = !busy && has('GOODS_RECEIPTS.CREATE') && !!supplierId && !!receivedAt && !futureReceipt && !needsInvoice

  async function submit() {
    if (!canSubmit || !supplierId) return
    setBusy(true)
    try {
      const created = await goodsReceiptsApi.create(operation.keyed({
        supplierId, receivedAt, purchasePlanId: linkedPlan?.id,
        supplierInvoiceNumber: invoiceNumber.trim() || null,
        supplierInvoiceDate: invoiceDate || null,
        supplierDeliveryReference: deliveryReference.trim() || null,
        note: note.trim() || null,
      }))
      operation.clear()
      showToast(`Đã tạo phiếu nháp ${created.receiptNumber}`, 'success')
      onCreated(created.id)
    } catch (error) {
      showToast(describeError(error, 'Không tạo được phiếu nhập'), 'error')
      setBusy(false)
    }
  }

  return (
    <DetailModal open title="Tạo phiếu nhập hàng" busy={busy} onClose={onClose} panelClassName="receipt-create-panel">
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        <ModalLayout header={<div>
          <h3>Tạo phiếu nhập hàng</h3>
          <p className="mt-1 text-sm text-on-surface-variant">Chọn nguồn nhập hàng và điền thông tin nhận hàng.</p>
        </div>} footer={<div>
          <button type="button" className={secondary} disabled={busy} onClick={onClose}>Hủy</button>
          <PermissionAction codes={['GOODS_RECEIPTS.CREATE']}>
            <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" disabled={!canSubmit}>
              {busy ? 'Đang tạo…' : 'Tạo phiếu nhập'}
            </button>
          </PermissionAction>
        </div>} bodyClassName="space-y-3">
          <fieldset className="space-y-1.5" disabled={busy}>
            <legend className={labelClass + ' mb-1.5'}>Hình thức nhập hàng *</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="receipt-source" className="accent-primary" checked={mode === 'plan'}
                disabled={!!plan || !mayChoosePlan} onChange={() => setSource('plan')} />
              Nhập theo kế hoạch
            </label>
            {!plan && <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="receipt-source" className="accent-primary" checked={mode === 'unplanned'}
                onChange={() => setSource('unplanned')} />
              Nhập đột xuất (không có kế hoạch)
            </label>}
          </fieldset>
          {mode === 'plan' && <div className="space-y-2">
            <label className={labelClass} htmlFor="gr-plan">Kế hoạch nhập hàng *</label>
            <Select id="gr-plan" className={fieldClass} value={plan?.id ?? planId} disabled={busy || !!plan || !plans?.length}
              onChange={event => {
                setPlanId(event.target.value)
                setSelected(null)
                setPlanError('')
              }}>
              {plan ? <option value={plan.id}>{plan.planNumber} · {plan.supplierName}</option> : <>
                <option value="">{listError ? 'Không tải được kế hoạch' : !plans ? 'Đang tải…' : plans.length ? 'Chọn kế hoạch nhập hàng' : 'Không có kế hoạch đang nhận hàng'}</option>
                {plans?.map(option => <option key={option.id} value={option.id}>{option.planNumber} · {option.supplierName}</option>)}
              </>}
            </Select>
            {(listError || planError) && <p role="alert" className="text-sm text-error">{planError || listError}</p>}
            {!linkedPlan && planId && !planError && <p role="status" className="text-sm text-on-surface-variant">Đang tải chi tiết kế hoạch…</p>}
            {linkedPlan && <div className="space-y-2 rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{linkedPlan.planNumber}</strong>
                <StatusBadge label={linkedPlan.status === 'ORDERED' ? 'Đang chờ nhận' : 'Đã nhận một phần'} size="xs" />
              </div>
              <dl className="space-y-1">
                <div className="flex justify-between gap-4"><dt>Ngày dự kiến nhận</dt><dd>{vnDate(linkedPlan.expectedOn)}</dd></div>
                <div className="flex justify-between gap-4"><dt>Sản phẩm còn chờ nhận</dt><dd>{linkedPlan.lines.filter(line => line.remainingBaseQuantity > 0).length} sản phẩm</dd></div>
              </dl>
            </div>}
          </div>}
          <div className="space-y-1">
            <label className={labelClass} htmlFor="gr-supplier">Nhà cung cấp *</label>
            {mode === 'plan' ? <>
              <div className="relative">
                <input id="gr-supplier" className={fieldClass + ' bg-surface-container-low pr-9'} readOnly
                  value={linkedPlan?.supplierName ?? ''} placeholder="Theo kế hoạch nhập hàng" />
                <LockKeyhole className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant" size={15} aria-hidden="true" />
              </div>
              <p className="text-xs text-on-surface-variant">Nhà cung cấp được lấy từ kế hoạch đã chọn.</p>
            </> : <SupplierSelect id="gr-supplier" value={manualSupplier} onChange={setManualSupplier} disabled={busy} />}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className={labelClass} htmlFor="gr-received-date">Ngày nhận hàng *</label>
              <DateInput id="gr-received-date" className={fieldClass} required disabled={busy} value={received.date}
                max={nowLocalInput().slice(0, 10)} onChange={event => setReceived({ ...received, date: event.target.value })} />
            </div>
            <div className="min-w-0 space-y-1">
              <label className={labelClass} htmlFor="gr-received-time">Giờ nhận hàng *</label>
              <input id="gr-received-time" type="time" required disabled={busy} className={fieldClass} value={received.time}
                aria-invalid={futureReceipt} onChange={event => setReceived({ ...received, time: event.target.value })} />
            </div>
            {futureReceipt && <p className="text-sm text-error sm:col-span-2" role="alert">Thời điểm nhận hàng không được ở tương lai.</p>}
            <div className="min-w-0 space-y-1">
              <label className={labelClass} htmlFor="gr-inv">Số hóa đơn của nhà cung cấp</label>
              <input id="gr-inv" className={fieldClass} disabled={busy} maxLength={100} value={invoiceNumber}
                placeholder="Nhập số hóa đơn" onChange={event => setInvoiceNumber(event.target.value)} />
            </div>
            <div className="min-w-0 space-y-1">
              <label className={labelClass} htmlFor="gr-invdate">Ngày hóa đơn</label>
              <DateInput id="gr-invdate" className={fieldClass} disabled={busy} value={invoiceDate}
                onChange={event => setInvoiceDate(event.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass} htmlFor="gr-delivery">Mã chứng từ giao hàng</label>
            <input id="gr-delivery" className={fieldClass} disabled={busy} maxLength={100} value={deliveryReference}
              placeholder="Nhập mã chứng từ" onChange={event => setDeliveryReference(event.target.value)} />
            {needsInvoice && <p className="text-xs text-error">Nhập số hóa đơn để lưu mã chứng từ giao hàng.</p>}
          </div>
          <div className="space-y-1">
            <label className={labelClass} htmlFor="gr-note">Ghi chú</label>
            <textarea id="gr-note" className={fieldClass + ' resize-y'} disabled={busy} maxLength={1000} value={note}
              placeholder="Nhập nội dung..." onChange={event => setNote(event.target.value)} />
          </div>
        </ModalLayout>
      </form>
    </DetailModal>
  )
}
