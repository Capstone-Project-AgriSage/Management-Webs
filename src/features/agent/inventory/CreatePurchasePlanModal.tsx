import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { describeError } from '@/api/client'
import { purchasePlansApi, type PurchasePlan, type PurchasePlanInput } from '@/api/purchasePlansApi'
import type { ReplenishmentItem } from '@/api/replenishmentApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import DateInput from '@/components/ui/DateInput'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import SupplierSelect from '@/features/agent/purchases/SupplierSelect'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { todayIsoVn, vnDate } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import { planningPackaging } from './replenishmentDisplay'
import { stockPhysical } from './stockDisplay'
import { roundPurchasePrice } from './purchasePrice'

const fieldClass = 'w-full min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface'
const panelClass = 'space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4'
const actionClass = 'agrisage-button rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50'

interface PlanFormRow {
  storeProductId: string
  productPackagingId: string
  productName: string
  sku: string
  purchaseUnit: string
  quantity: string
  price: string
  proposal?: ReplenishmentItem
}

function newRows(items: ReplenishmentItem[]): PlanFormRow[] {
  return items.flatMap(item => item.purchasePackagingId ? [{
    storeProductId: item.storeProductId, productPackagingId: item.purchasePackagingId,
    productName: item.productName, sku: item.sku, purchaseUnit: item.purchaseUnit ?? '',
    quantity: String(item.suggestedPurchaseQuantity ?? ''), price: item.estimatedPurchaseUnitCost == null ? '' : String(roundPurchasePrice(item.estimatedPurchaseUnitCost)), proposal: item,
  }] : [])
}

function preferredSupplier(items: ReplenishmentItem[]) {
  const first = items[0]?.preferredSupplierId
  return first && items.every(item => item.preferredSupplierId === first) ? first : ''
}

function lineAmount(row: PlanFormRow) {
  const quantity = Number(row.quantity)
  const price = Number(row.price)
  return row.price.trim() && Number.isFinite(price) && Number.isSafeInteger(quantity) ? quantity * roundPurchasePrice(price) : null
}

export default function CreatePurchasePlanModal({ items = [], draft, onClose, onCreated }: {
  items?: ReplenishmentItem[]
  draft?: PurchasePlan
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const { currentRole, user } = useAuth()
  const { has } = usePermission()
  const canCommit = currentRole === 'agent' && (!draft || draft.createdBy === user?.id) && has('GOODS_RECEIPTS.CONFIRM')
  const [supplierId, setSupplierId] = useState(draft?.supplierId ?? preferredSupplier(items))
  const [expectedOn, setExpectedOn] = useState(draft?.expectedOn ?? todayIsoVn())
  const [note, setNote] = useState(draft?.note ?? '')
  const [rows, setRows] = useState<PlanFormRow[]>(() => draft ? draft.lines.map(line => ({
    ...line, quantity: String(line.purchaseQuantity), price: line.estimatedUnitCost == null ? '' : String(roundPurchasePrice(line.estimatedUnitCost)),
  })) : newRows(items))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const operation = useWriteOperation()
  const today = todayIsoVn()
  const validRows = rows.length > 0 && rows.length <= 100 && rows.every(row => {
    const qty = Number(row.quantity)
    const cost = Number(row.price)
    return Number.isSafeInteger(qty) && qty > 0 && (
      !row.price.trim() || /^\d+(\.\d{1,2})?$/.test(row.price.trim()) && Number.isFinite(cost) && qty * cost < 1e16
    )
  })
  const canSave = !!supplierId && expectedOn >= today && validRows
  const amounts = rows.map(lineAmount)
  const total = amounts.every(amount => amount !== null) ? amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) : null

  function setLineValue(id: string, field: 'price' | 'quantity', value: string) {
    setRows(previous => previous.map(row => row.storeProductId === id ? { ...row, [field]: value } : row))
  }

  async function save(commit: boolean) {
    if (!canSave || busy || (commit && !canCommit)) return
    setBusy(true)
    setError('')
    const body: PurchasePlanInput = {
      supplierId, expectedOn, note: note.trim() || null, commit,
      lines: rows.map(row => ({
        storeProductId: row.storeProductId, productPackagingId: row.productPackagingId,
        purchaseQuantity: Number(row.quantity), estimatedUnitCost: row.price.trim() ? roundPurchasePrice(Number(row.price)) : null,
      })),
    }
    try {
      const saved = draft ? await purchasePlansApi.update(draft.id, body) : await purchasePlansApi.create(operation.keyed(body))
      onCreated(saved.id)
    } catch (problem) {
      setError(describeError(problem, 'Không lưu được kế hoạch nhập'))
    } finally {
      setBusy(false)
    }
  }

  return <DetailModal open title="Lập kế hoạch nhập hàng" busy={busy} onClose={onClose} widthClassName="max-w-3xl">
    <ModalLayout header={<div className="flex items-center gap-3">
      <ClipboardList size={22} className="shrink-0 text-primary" />
      <h3 className="text-lg font-semibold">{draft ? 'Chỉnh sửa kế hoạch nhập' : 'Lập kế hoạch nhập hàng'}</h3>
    </div>} footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={actionClass} onClick={onClose} disabled={busy}>Hủy</button>
      <button type="button" className={actionClass} onClick={() => void save(false)} disabled={!canSave || busy}>Lưu nháp</button>
      {canCommit && <button type="button" className={actionClass + ' border-primary bg-primary text-on-primary'}
        onClick={() => void save(true)} disabled={!canSave || busy}>Lưu và duyệt</button>}
    </div>}>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <section className={panelClass}>
        <h4 className="font-semibold">Thông tin chung</h4>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-on-surface-variant">Mã kế hoạch</dt><dd className="font-medium">{draft?.planNumber ?? 'Tự sinh khi lưu'}</dd></div>
          <div><dt className="text-on-surface-variant">Ngày lập</dt><dd className="font-medium">{vnDate(draft?.createdAt ?? today)}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><label className="text-sm font-medium" htmlFor="plan-supplier">Nhà cung cấp *</label>
            <SupplierSelect id="plan-supplier" value={supplierId} onChange={setSupplierId} disabled={busy} /></div>
          <div className="space-y-1"><label className="text-sm font-medium" htmlFor="plan-arrival">Ngày dự kiến nhận *</label>
            <DateInput id="plan-arrival" className={fieldClass} value={expectedOn} min={today} disabled={busy} onChange={e => setExpectedOn(e.target.value)} /></div>
        </div>
      </section>
      <section className="space-y-3">
        <h4 className="font-semibold">Danh sách sản phẩm nhập</h4>
        {rows.map((row, index) => <article className={panelClass} key={row.storeProductId}>
          <div className="flex items-start justify-between gap-3">
            <div><h5 className="text-sm font-semibold">{row.productName}</h5><p className="text-xs text-on-surface-variant">{row.sku}</p></div>
            {rows.length > 1 && <button type="button" disabled={busy} className="text-sm font-medium text-rose-700"
              aria-label={'Bỏ ' + row.productName} onClick={() => setRows(previous => previous.filter(item => item.storeProductId !== row.storeProductId))}>Bỏ dòng</button>}
          </div>
          {row.proposal && <dl className="grid grid-cols-3 gap-2 border-b border-outline-variant pb-3 text-sm">
            <div><dt className="text-xs text-on-surface-variant">Tồn thực tế</dt><dd><QuantityDisplay value={row.proposal.onHandBaseQuantity} baseUnit={row.proposal.baseUnit} packaging={row.proposal.displayPackaging} intent="physical" physical={stockPhysical(row.proposal, 'onHand')} /></dd>
              <dt className="text-xs text-on-surface-variant">Có thể bán</dt><dd><QuantityDisplay value={row.proposal.sellableBaseQuantity} baseUnit={row.proposal.baseUnit} packaging={row.proposal.displayPackaging} intent="physical" physical={stockPhysical(row.proposal, 'sellable')} /></dd></div>
            <div><dt className="text-xs text-on-surface-variant">Tồn mục tiêu</dt><dd><QuantityDisplay value={row.proposal.targetBaseQuantity} baseUnit={row.proposal.baseUnit} packaging={planningPackaging(row.proposal)} intent="demand" /></dd></div>
            <div><dt className="text-xs text-on-surface-variant">Đề xuất nhập</dt><dd className="font-semibold text-primary"><QuantityDisplay value={row.proposal.suggestedBaseQuantity} baseUnit={row.proposal.baseUnit} packaging={planningPackaging(row.proposal)} intent="purchase" /></dd></div>
          </dl>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><label className="text-sm font-medium" htmlFor={'plan-quantity-' + index}>Số lượng đặt ({row.purchaseUnit})</label>
              <input id={'plan-quantity-' + index} type="number" min={1} step={1} className={fieldClass} value={row.quantity}
                disabled={busy} onChange={e => setLineValue(row.storeProductId, 'quantity', e.target.value)} /></div>
            <div className="space-y-1"><label className="text-sm font-medium" htmlFor={'plan-price-' + index}>Giá nhập dự kiến (đ/{row.purchaseUnit})</label>
              <input id={'plan-price-' + index} type="number" min={0} step="1000" className={fieldClass} value={row.price}
                disabled={busy} onChange={e => setLineValue(row.storeProductId, 'price', e.target.value)}
                onBlur={() => { if (row.price.trim() && Number.isFinite(Number(row.price)) && Number(row.price) >= 0) setLineValue(row.storeProductId, 'price', String(roundPurchasePrice(Number(row.price)))) }} /></div>
          </div>
          <p className="flex justify-between gap-3 text-sm"><span>Thành tiền</span><strong>{amounts[index] == null ? 'Chưa có đơn giá' : formatVnd(amounts[index]!)}</strong></p>
        </article>)}
      </section>
      <div className="space-y-1"><label className="text-sm font-medium" htmlFor="plan-note">Ghi chú kế hoạch</label>
        <textarea id="plan-note" className={fieldClass} rows={3} maxLength={1000} disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></div>
      {!validRows && <p role="status" className="text-sm text-amber-700">Số lượng đặt phải là số nguyên dương. Giá nhập dự kiến phải không âm; hệ thống làm tròn đến 1.000 đồng.</p>}
      {expectedOn && expectedOn < today && <p role="status" className="text-sm text-amber-700">Ngày dự kiến nhận phải từ hôm nay trở đi.</p>}
      <p className="text-xs text-on-surface-variant">Giá nhập dự kiến được làm tròn đến 1.000 đồng gần nhất.</p>
      <section className={panelClass}>
        <h4 className="font-semibold">Tổng kết kế hoạch</h4>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt>Số mặt hàng</dt><dd>{rows.length}</dd></div>
          <div className="flex justify-between gap-3"><dt>Ngày dự kiến nhận</dt><dd>{expectedOn ? vnDate(expectedOn) : '—'}</dd></div>
          <div className="flex justify-between gap-3 border-t border-outline-variant pt-3"><dt>Tổng chi phí dự kiến</dt>
            <dd className="font-bold text-primary">{total == null ? 'Chưa đủ đơn giá' : formatVnd(total)}</dd></div>
        </dl>
      </section>
      <p className="text-xs text-on-surface-variant">Tồn kho tăng khi phiếu nhập được ghi sổ. Duyệt kế hoạch không ghi nhận công nợ.</p>
    </ModalLayout>
  </DetailModal>
}
