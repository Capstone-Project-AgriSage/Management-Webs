import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { stockApi, type StockLot } from '@/api/stockApi'
import { stockDisposalsApi, type DisposalReason } from '@/api/stockDisposalsApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import { describeError } from '@/api/client'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Select from '@/components/ui/Select'
import { useToast } from '@/context/ToastContext'
import { usePermission } from '@/context/PermissionContext'
import { formatDate, formatQtyUnit, unitLabel } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import type { AdjustmentTarget } from './StockAdjustmentModal'
import { DISPOSAL_REASONS } from './disposalLabels'

const field = 'w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface disabled:opacity-50'

// Not the available* counts: those are what can be sold, so they are 0 for an expired or blocked lot.
const unreservedPackages = (p: StockLot['packaging']) => p ? Math.max(0, (p.wholePackageCount ?? 0) - p.wholeReservedBaseQuantity / p.conversionToBase) : 0
const unreservedLoose = (p: StockLot['packaging']) => p ? Math.max(0, (p.looseBaseQuantity ?? 0) - p.looseReservedBaseQuantity) : 0

export default function DisposalCreateModal({ target, onClose, onDone }: {
  target: AdjustmentTarget; onClose: () => void; onDone: () => void
}) {
  const { showToast } = useToast()
  const { has } = usePermission()
  const [lot, setLot] = useState<StockLot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [quantity, setQuantity] = useState('')
  const [whole, setWhole] = useState('')
  const [loose, setLoose] = useState('')
  const [reason, setReason] = useState<DisposalReason>('EXPIRED')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const operation = useWriteOperation()
  useEffect(() => {
    let active = true
    stockApi.getLot(target.lotId).then(current => {
      if (!active) return
      setLot(current); setLoadError(null)
      const free = Math.max(0, current.quantityOnHand - current.quantityReserved)
      setQuantity(free ? String(free) : '')
      setWhole(String(unreservedPackages(current.packaging)))
      setLoose(String(unreservedLoose(current.packaging)))
      setReason(current.isExpired ? 'EXPIRED' : 'DAMAGED')
    }).catch(err => { if (active) setLoadError(describeError(err, 'Không tải được số dư lô hàng.')) })
    return () => { active = false }
  }, [target.lotId, retry])
  // A counted lot: name the sealed packages and the loose units, so its counts stay right after the disposal.
  const pack = lot?.packaging?.confirmed ? lot.packaging : null
  const freeWhole = unreservedPackages(pack)
  const isCount = (value: string) => value.trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0
  const entered = pack ? whole.trim() !== '' && loose.trim() !== '' : quantity !== ''
  const qty = pack ? isCount(whole) && isCount(loose) ? Number(whole) * pack.conversionToBase + Number(loose) : NaN : Number(quantity)
  const free = lot ? Math.max(0, lot.quantityOnHand - lot.quantityReserved) : 0
  const valid = Number.isSafeInteger(qty) && qty > 0 && qty <= free && (!pack || Number(whole) <= freeWhole)
  const value = lot && valid ? qty === lot.quantityOnHand ? lot.totalCostValue : Math.min(lot.totalCostValue, qty * (lot.averageUnitCost ?? 0)) : null
  const remaining = lot && valid ? lot.quantityOnHand - qty : null
  const quantityError = !lot || !entered || valid ? null
    : pack && isCount(whole) && Number(whole) > freeWhole ? `Lô chỉ còn ${formatQtyUnit(freeWhole, pack.unitCode)} nguyên chưa giữ cho đơn.`
    : `Nhập số nguyên từ 1 đến ${formatQtyUnit(free, target.baseUnit)} chưa giữ cho đơn.`
  const canSubmit = !!lot && valid && !busy && has('STOCK_DISPOSALS.CREATE') && (reason !== 'EXPIRED' || lot.isExpired)
  async function submit() {
    if (!canSubmit) return
    setBusy(true); setError(null)
    try {
      const saved = await stockDisposalsApi.create(operation.keyed({ inventoryLotId: target.lotId, quantityBase: qty, reasonCode: reason, note: note.trim() || null,
        ...(pack ? { wholePackageCount: Number(whole), looseBaseQuantity: Number(loose) } : {}) }))
      operation.clear()
      showToast(`Đã gửi phiếu ${saved.number}, chờ chủ cửa hàng xác nhận`, 'success')
      onDone()
    } catch (err) { setError(describeError(err, 'Không gửi được phiếu xuất hủy.')); setBusy(false) }
  }
  return <DetailModal open title="Lập phiếu xuất hủy" busy={busy} onClose={onClose} widthClassName="max-w-xl">
    <ModalLayout header={<div className="space-y-2 pr-8"><h3 className="text-lg font-semibold">Lập phiếu xuất hủy</h3><p className="text-sm font-semibold">{target.productName}</p><p className="text-xs text-on-surface-variant">{target.sku} · Lô {target.lotNumber ?? 'Không số lô'}</p></div>}
      footer={<div className="flex justify-end gap-2"><button type="button" className="rounded-lg border border-outline-variant px-4 py-2 text-sm" disabled={busy} onClick={onClose}>Hủy</button><button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" disabled={!canSubmit} onClick={() => void submit()}>{busy ? 'Đang gửi…' : 'Gửi xác nhận'}</button></div>}>
      {loadError ? <p role="alert" className="text-sm text-rose-600">{loadError} <button type="button" className="underline" onClick={() => { setLoadError(null); setRetry(v => v + 1) }}>Thử lại</button></p> : !lot ? <p role="status" className="text-sm text-on-surface-variant">Đang tải số dư lô hàng…</p> : <>
        <dl className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant">Tồn kho</dt><dd className="mt-1 font-semibold">{formatQtyUnit(lot.quantityOnHand, target.baseUnit)}</dd>{lot.quantityReserved > 0 && <p className="mt-1 text-xs text-on-surface-variant">Giữ cho đơn {formatQtyUnit(lot.quantityReserved, target.baseUnit)}</p>}</div><div className="rounded-lg bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant">Hạn sử dụng</dt><dd className={`mt-1 font-semibold ${lot.isExpired ? 'text-rose-600' : ''}`}>{formatDate(lot.expiryDate)}</dd><p className="mt-1 text-xs text-on-surface-variant">{lot.isExpired ? 'Đã hết hạn' : 'Còn hạn sử dụng'}</p></div></dl>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{pack ? <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><label htmlFor="disposal-whole" className="text-sm font-medium">{unitLabel(pack.unitCode)} nguyên *</label><input id="disposal-whole" type="number" min={0} max={freeWhole} step={1} className={field} value={whole} disabled={busy} onChange={e => setWhole(e.target.value)} /></div>
            <div className="space-y-1"><label htmlFor="disposal-loose" className="text-sm font-medium">{unitLabel(target.baseUnit)} lẻ *</label><input id="disposal-loose" type="number" min={0} step={1} className={field} value={loose} disabled={busy} onChange={e => setLoose(e.target.value)} /></div>
          </div> : <div className="space-y-1"><label htmlFor="disposal-quantity" className="text-sm font-medium">Số lượng xuất hủy ({unitLabel(target.baseUnit)}) *</label><input id="disposal-quantity" type="number" min={1} max={free} step={1} className={field} value={quantity} disabled={busy} onChange={e => setQuantity(e.target.value)} /></div>}<div className="space-y-1"><label htmlFor="disposal-reason" className="text-sm font-medium">Lý do xuất hủy *</label><Select id="disposal-reason" className={field} value={reason} disabled={busy} onChange={e => setReason(e.target.value as DisposalReason)}>{DISPOSAL_REASONS.map(r => <option key={r.value} value={r.value} disabled={r.value === 'EXPIRED' && !lot.isExpired}>{r.label}</option>)}</Select></div></div>
        {pack && <p className="text-xs text-on-surface-variant">1 {unitLabel(pack.unitCode)} = {formatQtyUnit(pack.conversionToBase, target.baseUnit)} · Tổng xuất hủy {Number.isSafeInteger(qty) ? formatQtyUnit(qty, target.baseUnit) : '—'}</p>}
        {quantityError && <p role="alert" className="text-sm text-rose-600">{quantityError}</p>}
        <div className="space-y-1"><label htmlFor="disposal-note" className="text-sm font-medium">Ghi chú (không bắt buộc)</label><textarea id="disposal-note" rows={3} maxLength={1000} placeholder="Nhập ghi chú xuất hủy..." className={field} disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></div>
        <dl className="space-y-2 rounded-lg bg-surface-container-low p-3 text-sm"><div className="flex justify-between gap-3"><dt>Tồn sau xuất hủy</dt><dd className="font-semibold">{remaining == null ? '—' : formatQtyUnit(remaining, target.baseUnit)}</dd></div><div className="flex justify-between gap-3"><dt>Giá trị xuất hủy</dt><dd className="font-semibold text-rose-600">{value == null ? '—' : formatVnd(value)}</dd></div></dl>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-on-surface-variant"><Info size={15} className="shrink-0" />Tồn kho chỉ giảm khi chủ cửa hàng xác nhận hàng đã được xuất hủy thực tế. Giá trị hiện tại là ước tính theo giá vốn của lô.</p>
      </>}
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    </ModalLayout>
  </DetailModal>
}
