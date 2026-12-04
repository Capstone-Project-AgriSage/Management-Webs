import { useState } from 'react'
import { stockApi, type StockLot } from '@/api/stockApi'
import { ApiError, describeError } from '@/api/client'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatQtyUnit, unitLabel } from '@/utils/units'

export default function LotPackagingModal({ lot, mode, onClose, onSaved }: {
  lot: StockLot; mode: 'confirm' | 'open'; onClose: () => void; onSaved: () => void
}) {
  const packing = lot.packaging!
  const [whole, setWhole] = useState(packing.wholePackageCount == null ? '' : String(packing.wholePackageCount))
  const [loose, setLoose] = useState(packing.looseBaseQuantity == null ? '' : String(packing.looseBaseQuantity))
  const [count, setCount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [operationKey] = useState(() => crypto.randomUUID())
  const [submitted, setSubmitted] = useState(false)
  const valid = (s: string) => s.trim() !== '' && Number.isSafeInteger(Number(s)) && Number(s) >= 0
  const matched = valid(whole) && valid(loose) && Number(whole) * packing.conversionToBase + Number(loose) === lot.quantityOnHand
  const ready = reason.trim() && (mode === 'confirm' ? matched && lot.quantityReserved === 0
    : valid(count) && Number(count) > 0 && Number(count) <= (packing.availableWholePackageCount ?? 0))
  const save = async () => {
    if (!ready || busy || stale) return
    setBusy(true); setSubmitted(true); setError(null)
    try {
      const common = { reason: reason.trim(), operationKey, expectedVersion: packing.version }
      if (mode === 'confirm') await stockApi.confirmPackaging(lot.id, { ...common, packagingId: packing.packagingId,
        wholePackageCount: Number(whole), looseBaseQuantity: Number(loose) })
      else await stockApi.openPackages(lot.id, { ...common, packageCount: Number(count) })
      onSaved()
    } catch (e) {
      setError(describeError(e, 'Không cập nhật được đóng gói.'))
      if (e instanceof ApiError && e.status === 409) setStale(true)
    } finally { setBusy(false) }
  }
  const unit = unitLabel(packing.unitCode)
  const title = mode === 'confirm' ? 'Xác nhận đóng gói thực tế' : `Xác nhận mở ${unit}`
  const inputClass = 'w-full rounded-lg border border-outline-variant px-3 py-2'
  return <DetailModal open onClose={onClose} busy={busy}><ModalLayout header={<h3 className="text-lg font-semibold">{title}</h3>}>
    <div className="space-y-4">
      <p>Lô <strong>{lot.lotNumber ?? lot.sku}</strong> có tổng {formatQtyUnit(lot.quantityOnHand, packing.baseUnit)}.
        Một {unitLabel(packing.unitCode)} = {formatQtyUnit(packing.conversionToBase, packing.baseUnit)}.</p>
      {mode === 'confirm' ? <>
        <p className="text-sm text-on-surface-variant">Nhập số đã đếm ngoài thực tế. Hàng lẻ có thể lớn hơn một quy cách; hệ thống không tự đóng lại thành hàng nguyên quy cách.</p>
        {lot.quantityReserved > 0 && <p role="alert">Cần giải phóng giữ chỗ trước khi đối chiếu lại đóng gói.</p>}
        <label className="block space-y-1">Số {unit} nguyên ({unit})
          <input className={inputClass} type="number" min={0} step={1} value={whole} disabled={busy || submitted} onChange={e => setWhole(e.target.value)} /></label>
        <label className="block space-y-1">Hàng lẻ ({unitLabel(packing.baseUnit)})
          <input className={inputClass} type="number" min={0} step={1} value={loose} disabled={busy || submitted} onChange={e => setLoose(e.target.value)} /></label>
        {whole !== '' && loose !== '' && !matched && <p role="alert">Hàng nguyên quy cách và hàng lẻ chưa khớp tổng tồn.</p>}
      </> : <>
        <p>Còn {formatQtyUnit(packing.availableWholePackageCount ?? 0, packing.unitCode)} nguyên chưa giữ chỗ có thể mở.</p>
        <label className="block space-y-1">Số {unit} cần mở
          <input className={inputClass} type="number" min={1} step={1} value={count} disabled={busy || submitted} onChange={e => setCount(e.target.value)} /></label>
        <p className="text-sm text-on-surface-variant">Thao tác chuyển hàng nguyên quy cách thành hàng lẻ. Tổng tồn, giá trị tồn và giá vốn giữ nguyên.</p>
      </>}
      <label className="block space-y-1">Lý do xác nhận
        <textarea className={inputClass} maxLength={1000} value={reason} disabled={busy || submitted} onChange={e => setReason(e.target.value)} /></label>
      {error && <p role="alert" className="text-rose-700">{error}{stale && ' Đóng hộp thoại và tải lại lô để kiểm tra số mới.'}</p>}
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} className="rounded-lg border px-4 py-2" onClick={onClose}>Đóng</button>
        <button type="button" disabled={!ready || busy || stale} className="rounded-lg bg-primary px-4 py-2 text-on-primary disabled:opacity-50" onClick={() => void save()}>{busy ? 'Đang xử lý…' : 'Xác nhận'}</button></div>
    </div>
  </ModalLayout></DetailModal>
}
