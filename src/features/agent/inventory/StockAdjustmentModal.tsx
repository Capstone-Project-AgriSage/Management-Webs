import { useState } from 'react'
import Select from '@/components/ui/Select'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import DetailModal from '@/components/ui/DetailModal'
import { describeError } from '@/api/client'
import { stockApi, type AdjustmentReason, type StockLot } from '@/api/stockApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import { useToast } from '@/context/ToastContext'
import { formatQty, formatDate, unitLabel } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import { ADJUSTMENT_REASONS } from './stockLabels'
import DisposalCreateModal from './DisposalCreateModal'
import { stockAdjustmentsApi } from '@/api/stockAdjustmentsApi'

export interface AdjustmentTarget {
  lotId: string; sku: string; productName: string; lotNumber: string | null
  baseUnit: string; onHand: number; reserved: number; averageUnitCost: number | null
  expiryDate?: string | null; packaging?: StockLot['packaging']
}
interface Props {
  target: AdjustmentTarget | null; defaultReason?: AdjustmentReason; writeOff?: boolean
  onClose: () => void; onDone: () => void
}
const inputClass = 'w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface disabled:opacity-60'
const panelClass = 'rounded-xl border border-outline-variant bg-surface-container-low p-3 space-y-2'

export default function StockAdjustmentModal(props: Props) {
  if (!props.target) return null
  if (props.writeOff) return <DisposalCreateModal key={props.target.lotId} target={props.target} onClose={props.onClose} onDone={props.onDone} />
  return <AdjustmentForm key={props.target.lotId} {...props} target={props.target} />
}

function AdjustmentForm({ target, defaultReason, onClose, onDone }: Props & { target: AdjustmentTarget }) {
  const { showToast } = useToast()
  const operation = useWriteOperation()
  const p = target.packaging?.confirmed ? target.packaging : null
  const [whole, setWhole] = useState(String(p?.wholePackageCount ?? ''))
  const [loose, setLoose] = useState(String(p?.looseBaseQuantity ?? ''))
  const [counted, setCounted] = useState(String(target.onHand))
  const [reason, setReason] = useState<AdjustmentReason>(defaultReason ?? 'SHRINKAGE')
  const [evidence, setEvidence] = useState<File | null>(null)
  const [uploadedEvidence, setUploadedEvidence] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [cost, setCost] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const validCount = (s: string) => s.trim() !== '' && Number.isSafeInteger(Number(s)) && Number(s) >= 0
  const countValid = p ? validCount(whole) && validCount(loose) : validCount(counted)
  const after = p ? Number(whole) * p.conversionToBase + Number(loose) : Number(counted)
  const delta = after - target.onHand
  const needsCost = delta > 0 && target.averageUnitCost == null
  const costValue = cost.trim() ? Number(cost) : target.averageUnitCost
  const value = delta * (delta > 0 ? costValue ?? 0 : target.averageUnitCost ?? 0)
  const physicalReserved = p && (Number(whole) * p.conversionToBase < p.wholeReservedBaseQuantity || Number(loose) < p.looseReservedBaseQuantity)
  const problem = !countValid || !Number.isSafeInteger(after) ? 'Nhập số đếm là số nguyên không âm.'
    : after < target.reserved || physicalReserved ? 'Số đếm không được thấp hơn hàng đang giữ cho đơn.'
    : delta === 0 ? 'Số đếm chưa có chênh lệch so với tồn hệ thống.'
    : needsCost && !cost.trim() || costValue !== null && (!Number.isFinite(costValue) || costValue < 0) ? 'Nhập giá vốn hợp lệ cho số lượng tăng thêm.' : null
  const submit = async () => {
    if (busy || problem || !note.trim()) return
    setBusy(true); setError('')
    try {
      const image = evidence ? uploadedEvidence ?? (await stockAdjustmentsApi.uploadEvidence(evidence)).url : null
      setUploadedEvidence(image)
      const request = await stockApi.createAdjustment(operation.keyed({ reasonCode: reason, note: note.trim(), evidenceImageUrl: image, lines: [{
        inventoryLotId: target.lotId, quantityDeltaBase: delta, expectedQuantity: target.onHand,
        expectedVersion: target.packaging?.version,
        unitCost: needsCost ? costValue : null,
        ...(p ? { wholePackageCount: Number(whole), looseBaseQuantity: Number(loose) } : {}),
      }] }))
      operation.clear()
      showToast(`Đã gửi yêu cầu ${request.movementNumber} chờ chủ cửa hàng duyệt`, 'success')
      onDone()
    } catch (e) { setError(describeError(e, 'Không gửi được yêu cầu điều chỉnh.')) }
    finally { setBusy(false) }
  }
  return <DetailModal open title="Điều chỉnh kho" busy={busy} onClose={onClose} widthClassName="max-w-xl">
    <ModalLayout header={<div><h3 className="text-lg font-bold">Điều chỉnh kho</h3><p className="text-sm text-on-surface-variant">Tạo yêu cầu điều chỉnh tồn kho theo lô</p></div>}
      footer={<div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-outline-variant px-4 py-2">Hủy</button>
        <PermissionAction codes={['STOCK_ADJUSTMENTS.CREATE']}><button type="button" disabled={busy || !!problem || !note.trim()} onClick={() => void submit()} className="rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-50">{busy ? 'Đang gửi…' : 'Gửi duyệt'}</button></PermissionAction></div>}
      bodyClassName="space-y-4">
      <section className={panelClass}><h4 className="font-semibold">{target.productName}</h4>
        <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-on-surface-variant">Số lô</dt><dd>{target.lotNumber ?? 'Không có số lô'}</dd></div>
          <div><dt className="text-on-surface-variant">Hạn sử dụng</dt><dd>{target.expiryDate ? formatDate(target.expiryDate) : 'Không có hạn'}</dd></div>
          <div><dt className="text-on-surface-variant">Quy cách</dt><dd>{p ? `1 ${unitLabel(p.unitCode)} = ${formatQty(p.conversionToBase)} ${unitLabel(target.baseUnit)}` : unitLabel(target.baseUnit)}</dd></div>
          <div><dt className="text-on-surface-variant">Giữ cho đơn</dt><dd>{formatQty(target.reserved)} {unitLabel(target.baseUnit)}</dd></div></dl>
      </section>
      <h4 className="font-semibold">Số lượng điều chỉnh</h4>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className={panelClass}><p className="text-sm text-on-surface-variant">Tồn trên hệ thống</p>
          <p className="font-semibold">{p ? `${formatQty(p.wholePackageCount ?? 0)} ${unitLabel(p.unitCode)} + ${formatQty(p.looseBaseQuantity ?? 0)} ${unitLabel(target.baseUnit)} lẻ` : `${formatQty(target.onHand)} ${unitLabel(target.baseUnit)}`}</p>
          <p className="text-xs">Tổng {formatQty(target.onHand)} {unitLabel(target.baseUnit)}</p></section>
        <section className={panelClass}><p className="text-sm text-on-surface-variant">Tồn thực tế sau đối chiếu</p>
          <div className="grid grid-cols-2 gap-2">{p ? <>
            <label className="text-xs">{unitLabel(p.unitCode)} nguyên<input aria-label="Số bao nguyên sau đối chiếu" className={inputClass} type="number" min={0} step={1} value={whole} disabled={busy} onChange={e => setWhole(e.target.value)} /></label>
            <label className="text-xs">{unitLabel(target.baseUnit)} lẻ<input aria-label="Hàng lẻ sau đối chiếu" className={inputClass} type="number" min={0} step={1} value={loose} disabled={busy} onChange={e => setLoose(e.target.value)} /></label>
          </> : <label className="col-span-2 text-xs">Số lượng ({unitLabel(target.baseUnit)})<input className={inputClass} type="number" min={0} step={1} value={counted} disabled={busy} onChange={e => setCounted(e.target.value)} /></label>}</div>
          <p className="text-xs">Tổng {countValid && Number.isSafeInteger(after) ? formatQty(after) : '—'} {unitLabel(target.baseUnit)}</p>
        </section>
      </div>
      <section className={`${panelClass} flex justify-between text-sm`}><div>Chênh lệch tồn kho<p className={delta < 0 ? 'text-error' : 'text-primary'}>{countValid ? `${delta > 0 ? '+' : ''}${formatQty(delta)} ${unitLabel(target.baseUnit)}` : '—'}</p></div>
        <div className="text-right">Giá trị điều chỉnh dự kiến<p>{countValid ? formatVnd(value) : '—'}</p></div></section>
      {needsCost && <label className="block text-sm">Giá vốn mỗi {unitLabel(target.baseUnit)}<input className={inputClass} type="number" min={0} value={cost} disabled={busy} onChange={e => setCost(e.target.value)} /></label>}
      <label className="block space-y-1 text-sm">Lý do điều chỉnh *<Select className={inputClass} value={reason} disabled={busy} onChange={e => setReason(e.target.value as AdjustmentReason)}>{ADJUSTMENT_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></label>
      <label className="block space-y-1 text-sm">Ghi chú *<textarea className={inputClass} rows={3} maxLength={1000} value={note} disabled={busy} onChange={e => setNote(e.target.value)} /></label>
      <label className="block space-y-1 text-sm">Minh chứng (không bắt buộc)<input className={inputClass} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
        const file = e.target.files?.[0] ?? null
        if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) {
          setError('Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.'); e.target.value = ''; setEvidence(null); setUploadedEvidence(null); return
        }
        setEvidence(file); setUploadedEvidence(null); setError('')
      }} /><span className="text-xs text-on-surface-variant">Ảnh JPEG, PNG hoặc WebP, tối đa 5 MB.</span></label>
      {problem && <p className="text-sm text-on-surface-variant">{problem}</p>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <p className="text-xs text-on-surface-variant">Tồn kho chỉ được cập nhật sau khi chủ cửa hàng phê duyệt yêu cầu điều chỉnh.</p>
    </ModalLayout>
  </DetailModal>
}
