import { useState, type FormEvent } from 'react'
import { Info, PackageMinus } from 'lucide-react'
import { goodsReceiptsApi, type GoodsReceipt } from '@/api/goodsReceiptsApi'
import { describeError } from '@/api/client'
import { useWriteOperation } from '@/api/useWriteOperation'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Button from '@/components/ui/Button'
import DateInput from '@/components/ui/DateInput'
import { formatQty, todayInput, unitLabel } from '@/utils/units'
import './rejectedGoods.css'

export default function RejectedGoodsModal({ receipt, initialItemId, onClose, onSaved }: {
  receipt: GoodsReceipt; initialItemId?: string; onClose: () => void; onSaved: (receipt: GoodsReceipt) => void
}) {
  const pending = receipt.items.filter(item => (item.rejectedQuantity ?? 0) - (item.returnedRejectedQuantity ?? 0) > 0)
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(pending.map(item =>
    [item.id, String(!initialItemId || initialItemId === item.id ? (item.rejectedQuantity ?? 0) - (item.returnedRejectedQuantity ?? 0) : 0)])))
  const [resolution, setResolution] = useState<'RETURN' | 'REPLACEMENT'>('REPLACEMENT')
  const [expectedOn, setExpectedOn] = useState('')
  const [reason, setReason] = useState('Hàng lỗi, không đạt chất lượng.')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const operation = useWriteOperation()
  const remaining = (item: typeof pending[number]) => (item.rejectedQuantity ?? 0) - (item.returnedRejectedQuantity ?? 0)
  const unit = (item: typeof pending[number]) => (unitLabel(item.unitCode || item.unitName) || item.unitName || 'quy cách').toLocaleLowerCase('vi-VN')
  const selected = pending.filter(item => Number(amounts[item.id]) > 0)
  const invalid = new Set(pending.filter(item => !amounts[item.id]?.trim() || !Number.isSafeInteger(Number(amounts[item.id])) ||
    Number(amounts[item.id]) < 0 || Number(amounts[item.id]) > remaining(item)).map(item => item.id))
  const dateValid = resolution === 'RETURN' || !expectedOn || expectedOn >= todayInput()
  const valid = selected.length > 0 && invalid.size === 0 && !!reason.trim() && dateValid
  const totals = new Map<string, number>()
  for (const item of selected) totals.set(unit(item), (totals.get(unit(item)) ?? 0) + Number(amounts[item.id]))
  const total = invalid.size ? '—' : [...totals].map(([label, quantity]) => `${formatQty(quantity)} ${label}`).join(' + ') || '0'
  const groups = new Map<string, typeof pending>()
  for (const item of pending) {
    const key = item.storeProductId + '|' + item.productPackagingId
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || busy) return
    if (event.currentTarget.querySelector('[aria-invalid="true"]')) { setError('Kiểm tra lại số lượng và ngày dự kiến giao bù.'); return }
    setBusy(true); setError('')
    try {
      onSaved(await goodsReceiptsApi.returnRejected(receipt.id, operation.keyed({
        resolution, reason: reason.trim(), expectedOn: resolution === 'REPLACEMENT' && expectedOn ? expectedOn : undefined,
        lines: selected.map(item => ({ receiptItemId: item.id, quantity: Number(amounts[item.id]) })),
      })))
    } catch (problem) { setError(describeError(problem, 'Không ghi nhận được xử lý hàng lỗi.')) }
    finally { setBusy(false) }
  }
  return <DetailModal open title="Xử lý hàng lỗi" busy={busy} onClose={onClose} panelClassName="rejected-goods text-sm" initialFocus="panel">
    <ModalLayout header={<div><h3 className="flex items-center gap-2"><PackageMinus size={20} /> Xử lý hàng lỗi</h3><p className="mt-1 text-sm text-on-surface-variant">{receipt.receiptNumber} · {receipt.supplierName}</p></div>}
      footer={<div><Button variant="outlined" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="rejected-goods-form" disabled={!valid || busy}>{busy ? 'Đang ghi nhận…' : 'Xác nhận xử lý'}</Button></div>}
      bodyClassName="">
      <form id="rejected-goods-form" onSubmit={submit} noValidate>
        <fieldset disabled={busy} className="space-y-4">
          <section aria-labelledby="rejected-list-title" className="space-y-3">
            <h4 id="rejected-list-title" className="font-semibold">Danh sách hàng lỗi</h4>
            {[...groups].map(([key, items]) => <div key={key}>
              <p className="mb-2 text-xs text-on-surface-variant">{items[0].productName} · {items[0].packagingName || items[0].unitName}</p>
              <table className="rejected-goods-table">
                <thead><tr><th scope="col">Mã lô</th><th scope="col">Còn lỗi</th><th scope="col">Số lượng xử lý</th></tr></thead>
                <tbody>{items.map(item => <tr key={item.id}>
                  <td><p className="font-semibold break-words">{item.supplierLotNumber || 'Không có số lô'}</p>{item.qualityNote && <p className="mt-0.5 break-words text-xs text-on-surface-variant">{item.qualityNote}</p>}</td>
                  <td className="whitespace-nowrap">{formatQty(remaining(item))} {unit(item)}</td>
                  <td><input type="number" min={0} max={remaining(item)} step={1} value={amounts[item.id] ?? ''}
                    aria-label={`Số lượng xử lý lô ${item.supplierLotNumber || item.productName} (${unit(item)})`}
                    aria-invalid={invalid.has(item.id)} className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface"
                    onChange={event => {setAmounts(current => ({...current, [item.id]: event.target.value})); setError('')}} />
                    {invalid.has(item.id) && <p className="mt-1 text-xs text-rose-600">Từ 0 đến {formatQty(remaining(item))} {unit(item)}.</p>}
                  </td>
                </tr>)}</tbody>
              </table>
            </div>)}
            {!pending.length && <p className="text-on-surface-variant">Không còn hàng lỗi chờ xử lý.</p>}
          </section>
          <fieldset className="space-y-2"><legend className="mb-2 font-semibold">Phương án xử lý</legend>
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="rejected-resolution" value="REPLACEMENT" checked={resolution === 'REPLACEMENT'} onChange={() => setResolution('REPLACEMENT')} className="mt-0.5 accent-emerald-600" /><span><span className="font-semibold">Trả hàng và yêu cầu giao bù</span><span className="ml-2 text-xs text-on-surface-variant">Nhà cung cấp giao hàng thay thế.</span></span></label>
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="rejected-resolution" value="RETURN" checked={resolution === 'RETURN'} onChange={() => {setResolution('RETURN'); setError('')}} className="mt-0.5 accent-emerald-600" /><span><span className="font-semibold">Trả hàng, không giao bù</span><span className="ml-2 text-xs text-on-surface-variant">Điều chỉnh nghĩa vụ thanh toán nếu có.</span></span></label>
          </fieldset>
          {resolution === 'REPLACEMENT' && <div className="space-y-1.5"><label htmlFor="rejected-expected-on" className="text-xs text-on-surface-variant">Ngày dự kiến giao bù</label>
            <DateInput id="rejected-expected-on" value={expectedOn} onChange={event => setExpectedOn(event.target.value)} min={todayInput()} placeholder="Chọn ngày dự kiến" className="w-full rounded-lg border border-outline-variant bg-transparent px-3 py-2 text-sm" />
            {!dateValid && <p role="alert" className="text-xs text-rose-600">Ngày dự kiến không được trước hôm nay.</p>}
          </div>}
          <div className="space-y-1.5"><label htmlFor="rejected-goods-reason" className="text-sm font-medium">Lý do xử lý *</label><textarea id="rejected-goods-reason" value={reason} onChange={event => setReason(event.target.value)} maxLength={1000} className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface" /></div>
          <section className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4" aria-label="Tổng kết xử lý hàng lỗi">
            <dl className="space-y-2"><div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Tổng số lượng trả</dt><dd className="font-semibold tabular-nums">{total}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Yêu cầu giao bù</dt><dd className="font-semibold tabular-nums text-emerald-600">{resolution === 'REPLACEMENT' ? total : 'Không yêu cầu'}</dd></div></dl>
            <p className="flex items-start gap-1.5 border-t border-outline-variant pt-2.5 text-xs text-on-surface-variant"><Info size={13} className="mt-0.5 shrink-0" />Hàng lỗi chưa được nhập kho nên không làm thay đổi tồn kho hiện tại.</p>
          </section>
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        </fieldset>
      </form>
    </ModalLayout>
  </DetailModal>
}
