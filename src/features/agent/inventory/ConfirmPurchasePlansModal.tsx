import { useRef, useState } from 'react'
import { describeError } from '@/api/client'
import { purchasePlansApi, type PurchasePlanInput } from '@/api/purchasePlansApi'
import type { ReplenishmentItem } from '@/api/replenishmentApi'
import DateInput from '@/components/ui/DateInput'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import SupplierSelect from '@/features/agent/purchases/SupplierSelect'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { todayIsoVn } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import { formatQtyUnit } from '@/utils/units'
import { roundPurchasePrice } from './purchasePrice'

const buttonClass = 'agrisage-button rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50'
const fieldClass = 'w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm'

export default function ConfirmPurchasePlansModal({ items, onClose, onCreated }: {
  items: ReplenishmentItem[]
  onClose: (createdProductIds: string[]) => void
  onCreated: (ids: string[]) => void
}) {
  const { currentRole } = useAuth()
  const { has } = usePermission()
  const canCommit = currentRole === 'agent' && has('GOODS_RECEIPTS.CONFIRM')
  const [missingSupplierId, setMissingSupplierId] = useState('')
  const [expectedOn, setExpectedOn] = useState(todayIsoVn)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(0)
  // Keep the same payload and operation keys when retrying a partially completed batch.
  const submission = useRef<{ body: PurchasePlanInput; operationKey: string; id?: string }[] | null>(null)
  const saving = useRef(false)
  const [locked, setLocked] = useState(false)
  const groups = new Map<string, { name: string; items: ReplenishmentItem[] }>()
  for (const item of items) {
    const id = item.preferredSupplierId || missingSupplierId
    const group = groups.get(id) ?? { name: item.preferredSupplierName || 'Nhà cung cấp đã chọn', items: [] }
    group.items.push(item)
    if (item.preferredSupplierName) group.name = item.preferredSupplierName
    groups.set(id, group)
  }
  const needsSupplier = items.some(item => !item.preferredSupplierId)
  const valid = items.length > 0 && items.length <= 100 && !groups.has('') && expectedOn >= todayIsoVn()
    && items.every(item => item.purchasePackagingId && Number.isSafeInteger(item.suggestedPurchaseQuantity) && item.suggestedPurchaseQuantity! > 0)
  const createdProductIds = () => submission.current?.filter(entry => entry.id).flatMap(entry => entry.body.lines.map(line => line.storeProductId)) ?? []
  const cost = (item: ReplenishmentItem) => item.estimatedPurchaseUnitCost == null ? null
    : roundPurchasePrice(item.estimatedPurchaseUnitCost)

  async function save(commit: boolean) {
    if (!valid || saving.current || (commit && !canCommit)) return
    saving.current = true
    setBusy(true)
    setError('')
    if (!submission.current) {
      submission.current = Array.from(groups, ([supplierId, group]) => ({
        operationKey: crypto.randomUUID(),
        body: { supplierId, expectedOn, note: note.trim() || null, commit,
          lines: group.items.map(item => ({ storeProductId: item.storeProductId,
            productPackagingId: item.purchasePackagingId!, purchaseQuantity: item.suggestedPurchaseQuantity!, estimatedUnitCost: cost(item) })) },
      }))
      setLocked(true)
    }
    try {
      for (const entry of submission.current) {
        if (entry.id) continue
        const saved = await purchasePlansApi.create({ ...entry.body, operationKey: entry.operationKey })
        entry.id = saved.id
        setProgress(submission.current.filter(candidate => candidate.id).length)
      }
      onCreated(submission.current.map(entry => entry.id!))
    } catch (problem) {
      setError(describeError(problem, 'Không tạo được kế hoạch nhập hàng') + ' Bấm “Thử lại” để tiếp tục các kế hoạch còn lại.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <DetailModal open title="Xác nhận lập kế hoạch nhập hàng" busy={busy}
    onClose={() => onClose(createdProductIds())} widthClassName="max-w-3xl">
    <ModalLayout header={<h3 className="text-lg font-semibold">Xác nhận lập kế hoạch nhập hàng</h3>}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass} disabled={busy} onClick={() => onClose(createdProductIds())}>{progress ? 'Đóng' : 'Hủy'}</button>
        {locked ? <button type="button" className={buttonClass + ' bg-primary text-on-primary'} disabled={busy}
          onClick={() => void save(submission.current![0].body.commit)}>{busy ? `Đang tạo ${progress}/${groups.size} kế hoạch…` : 'Thử lại'}</button>
          : <>
            <button type="button" className={buttonClass + ' bg-primary text-on-primary'} disabled={!valid || busy}
              onClick={() => void save(false)}>Tạo {groups.size} kế hoạch</button>
            {canCommit && <button type="button" className={buttonClass} disabled={!valid || busy}
              onClick={() => void save(true)}>Tạo và duyệt {groups.size} kế hoạch</button>}
          </>}
      </div>}>
      <p className="text-sm text-on-surface-variant">Hệ thống tự động chia {items.length} sản phẩm theo nhà cung cấp. Mỗi nhà cung cấp được tạo một kế hoạch nhập hàng riêng.</p>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {locked && <p role="status" className="text-sm">Đã tạo {progress}/{groups.size} kế hoạch. Các kế hoạch đã tạo được giữ lại khi thử lại.</p>}
      <div className="space-y-3">
        {needsSupplier && <div className="space-y-1">
          <label htmlFor="missing-plan-supplier" className="text-sm font-medium">Nhà cung cấp cho sản phẩm chưa được cấu hình *</label>
          <SupplierSelect id="missing-plan-supplier" value={missingSupplierId} onChange={setMissingSupplierId} disabled={locked || busy} />
        </div>}
        <div className="space-y-1"><label htmlFor="grouped-plan-arrival" className="text-sm font-medium">Ngày dự kiến nhận *</label>
          <DateInput id="grouped-plan-arrival" className={fieldClass} value={expectedOn} min={todayIsoVn()}
            disabled={locked || busy} onChange={event => setExpectedOn(event.target.value)} /></div>
      </div>
      {Array.from(groups, ([id, group]) => {
        const amounts = group.items.map(item => cost(item) == null ? null : cost(item)! * item.suggestedPurchaseQuantity!)
        const total = amounts.every(amount => amount != null) ? amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) : null
        return <section key={id} className="overflow-hidden rounded-xl border border-outline-variant">
          <h4 className="bg-surface-container-low px-4 py-3 font-semibold">{id ? group.name : 'Chưa có nhà cung cấp'} · {group.items.length} sản phẩm</h4>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr>{['Sản phẩm', 'Số lượng nhập', 'Đơn giá dự kiến'].map(label => <th scope="col" key={label} className="px-4 py-2 font-medium">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-outline-variant">{group.items.map(item => <tr key={item.storeProductId}>
              <td className="px-4 py-3">{item.productName}<div className="text-xs text-on-surface-variant">{item.sku}</div></td>
              <td className="px-4 py-3">{formatQtyUnit(item.suggestedPurchaseQuantity ?? 0, item.purchaseUnit)}</td>
              <td className="px-4 py-3">{cost(item) == null ? 'Chưa có đơn giá' : formatVnd(cost(item)!)}</td>
            </tr>)}</tbody>
          </table></div>
          <p className="flex justify-between gap-3 border-t border-outline-variant px-4 py-3 text-sm"><span>Chi phí dự kiến</span><strong>{total == null ? 'Chưa đủ đơn giá' : formatVnd(total)}</strong></p>
        </section>
      })}
      <div className="space-y-1"><label htmlFor="grouped-plan-note" className="text-sm font-medium">Ghi chú chung</label>
        <textarea id="grouped-plan-note" className={fieldClass} rows={2} maxLength={1000} value={note}
          disabled={locked || busy} onChange={event => setNote(event.target.value)} /></div>
      <p className="text-xs text-on-surface-variant">Kế hoạch được lưu nháp khi bấm “Tạo {groups.size} kế hoạch”. Giá nhập dự kiến làm tròn đến 1.000 đồng. Tồn kho tăng khi phiếu nhập được ghi sổ.</p>
    </ModalLayout>
  </DetailModal>
}
