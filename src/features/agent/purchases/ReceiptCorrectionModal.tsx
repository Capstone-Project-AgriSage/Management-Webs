import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { CircleCheck, CircleHelp, CircleX, Info, PackageMinus, TriangleAlert, Undo2 } from 'lucide-react'
import { goodsReceiptsApi, type GoodsReceipt, type GoodsReceiptItem } from '@/api/goodsReceiptsApi'
import { describeError } from '@/api/client'
import { productsApi, type ProductResponse } from '@/api/productsApi'
import { staffApi } from '@/api/staffApi'
import { stockApi, type StockLot } from '@/api/stockApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import Button from '@/components/ui/Button'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import DateInput from '@/components/ui/DateInput'
import { useAuth } from '@/context/AuthContext'
import { formatVnd } from '@/utils/money'
import { formatDate, formatQtyUnit, todayInput, unitLabel } from '@/utils/units'
import { RECEIPT_STATUS_LABEL } from './receiptLabels'
import './receiptCorrection.css'

const returnReasons = ['Hàng lỗi, không đạt chất lượng', 'Giao sai sản phẩm hoặc quy cách', 'Hàng cận hoặc hết hạn', 'Giao thừa số lượng', 'Lý do khác']
const maxNoteLength = 1000 - Math.max(...returnReasons.map(reason => reason.length)) - ' · '.length
const resolutions = [
  { value: 'REFUND', label: 'Hoàn tiền / Giảm công nợ', description: 'Không yêu cầu giao hàng thay thế.' },
  { value: 'REPLACEMENT', label: 'Yêu cầu giao bù', description: 'Theo dõi số lượng nhà cung cấp còn phải giao.' },
] as const

type Resolution = typeof resolutions[number]['value']
type PreviewItem = {
  item: GoodsReceiptItem
  lot?: StockLot
  unit: string
  imageUrl?: string | null
  quantity: number
  remaining: number
}
type LotImpact = { line: PreviewItem; quantity: number }

function useReceiptContext(receipt: GoodsReceipt, reverse: boolean) {
  const { user } = useAuth()
  const [lots, setLots] = useState<Record<string, StockLot>>({})
  const [products, setProducts] = useState<Record<string, ProductResponse>>({})
  const [staffName, setStaffName] = useState('')
  const [loading, setLoading] = useState(true)
  const currentUserName = user?.id === receipt.receivedBy ? user.fullName as string : ''

  useEffect(() => {
    let active = true
    const lotIds = [...new Set(receipt.items.flatMap(item => item.inventoryLotId ? [item.inventoryLotId] : []))]
    void Promise.allSettled(lotIds.map(id => stockApi.getLot(id))).then(results => {
      if (!active) return
      const loadedLots = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      setLots(Object.fromEntries(loadedLots.map(lot => [lot.id, lot])))
      setLoading(false)
      const productIds = [...new Set(loadedLots.map(lot => lot.productId).filter(Boolean))]
      void Promise.allSettled(productIds.map(id => productsApi.get(id))).then(details => {
        if (active) setProducts(Object.fromEntries(details.flatMap(result =>
          result.status === 'fulfilled' ? [[result.value.id, result.value]] : [])))
      })
    })
    return () => { active = false }
  }, [receipt.items])

  useEffect(() => {
    if (!reverse || currentUserName || !receipt.receivedBy) return
    const controller = new AbortController()
    void staffApi.get(receipt.receivedBy, controller.signal).then(person => setStaffName(person.fullName)).catch(() => {})
    return () => controller.abort()
  }, [currentUserName, receipt.receivedBy, reverse])

  return { lots, products, creator: currentUserName || staffName, loading }
}

function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <div className="min-w-0">
    <dt className="receipt-correction-muted">{label}</dt>
    <dd className={'mt-0.5 break-words font-semibold ' + className}>{children}</dd>
  </div>
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-baseline justify-between gap-3">
    <dt className="receipt-correction-muted">{label}</dt>
    <dd className="min-w-0 text-right font-semibold tabular-nums">{children}</dd>
  </div>
}

function purchaseUnit(line: PreviewItem) { return unitLabel(line.item.unitCode || line.item.unitName) || 'quy cách' }
function packages(line: PreviewItem, base: number) { return formatQtyUnit(base / line.item.conversionToBaseSnapshot, purchaseUnit(line)) }
function grouped(items: PreviewItem[]) {
  const groups = new Map<string, PreviewItem[]>()
  for (const line of items) {
    const key = line.item.storeProductId + '|' + line.item.productPackagingId
    groups.set(key, [...(groups.get(key) ?? []), line])
  }
  return [...groups.values()]
}
function totalPackages(lines: PreviewItem[], select: (line: PreviewItem) => number) {
  const totals = new Map<string, number>()
  for (const line of lines) totals.set(purchaseUnit(line), (totals.get(purchaseUnit(line)) ?? 0) + select(line) / line.item.conversionToBaseSnapshot)
  return [...totals].map(([unit, quantity]) => formatQtyUnit(quantity, unit)).join(' + ') || '0'
}
function totalBase(lines: PreviewItem[]) {
  const totals = new Map<string, number>()
  for (const line of lines) totals.set(line.unit, (totals.get(line.unit) ?? 0) + line.quantity)
  return [...totals].map(([unit, quantity]) => formatQtyUnit(quantity, unit)).join(' + ')
}
function ReturnProducts({ lines, amounts, invalidLines, onChange }: {
  lines: PreviewItem[]; amounts: Record<string, string>; invalidLines: Set<string>; onChange: (id: string, value: string) => void
}) {
  return <section className="space-y-3"><h4 className="font-semibold">Danh sách sản phẩm trả</h4>
    {!lines.length && <p className="receipt-correction-muted">Phiếu đã hết số lượng có thể trả.</p>}
    {grouped(lines).map(group => <div key={group[0].item.id} className="space-y-2">
      <p className="font-semibold">{group[0].item.productName}</p>
      <p className="receipt-correction-muted text-xs">{group[0].item.sku} · {group[0].item.packagingName || group[0].item.unitName}</p>
      <div className="receipt-correction-table-scroll"><table className="receipt-correction-table receipt-return-table">
        <thead><tr><th>Mã lô / HSD</th><th>Đã nhập</th><th>Có thể trả</th><th>SL trả ({purchaseUnit(group[0])})</th><th>Tồn sau trả</th></tr></thead>
        <tbody>{group.map(line => {
          const limit = line.lot ? Math.max(0, Math.floor(Math.min(line.remaining, line.lot.quantityAvailable) / line.item.conversionToBaseSnapshot)) : 0
          const lotQuantity = lines.filter(other => other.item.inventoryLotId === line.item.inventoryLotId).reduce((sum, other) => sum + other.quantity, 0)
          return <tr key={line.item.id}>
            <td><p className="font-semibold">{line.item.supplierLotNumber || 'Không có số lô'}</p><p className="receipt-correction-muted text-xs">{formatDate(line.item.expiryDate)}</p></td>
            <td>{packages(line, line.item.baseQuantity)}</td>
            <td>{line.lot ? packages(line, Math.min(line.remaining, line.lot.quantityAvailable)) : '—'}</td>
            <td><input type="number" min={0} max={limit} step={1} value={amounts[line.item.id] ?? ''} placeholder="0"
              aria-label={`Số lượng trả lô ${line.item.supplierLotNumber || line.item.id} (${purchaseUnit(line)})`}
              aria-invalid={invalidLines.has(line.item.id)} className="receipt-correction-control"
              onChange={event => onChange(line.item.id, event.target.value)} />
              {invalidLines.has(line.item.id) && <p className="receipt-correction-error text-xs">Nhập số nguyên từ 0 đến {limit}.</p>}
            </td>
            <td>{line.lot && !invalidLines.has(line.item.id) && lotQuantity <= line.lot.quantityAvailable ? packages(line, line.lot.quantityOnHand - lotQuantity) : '—'}</td>
          </tr>
        })}</tbody>
      </table></div>
    </div>)}
  </section>
}
function ReturnSummary({ selected, impact, value, resolution, valid }: {
  selected: PreviewItem[]; impact: LotImpact[]; value: number | null; resolution: Resolution | ''; valid: boolean
}) {
  const lines = impact.map(entry => entry.line)
  const quantities = new Map<string, number>()
  for (const line of selected) quantities.set(line.unit, (quantities.get(line.unit) ?? 0) + line.quantity)
  const total = valid ? totalPackages(selected, line => line.quantity) : '—'
  return <section className="receipt-correction-card receipt-return-summary space-y-3">
    <h4 className="font-semibold">Tổng kết trả hàng</h4>
    <dl className="space-y-2">
      <SummaryRow label="Số lượng trả">{total}</SummaryRow>
      <SummaryRow label="Khối lượng quy đổi">{valid ? [...quantities].map(([unit, quantity]) => formatQtyUnit(quantity, unit)).join(' + ') || '0' : '—'}</SummaryRow>
      <SummaryRow label="Tồn trước khi trả">{lines.every(line => line.lot) ? totalPackages(lines, line => line.lot!.quantityOnHand) : '—'}</SummaryRow>
      <SummaryRow label="Tồn sau khi trả"><span className="receipt-correction-pass">{valid && lines.every(line => line.lot) ? totalPackages(lines, line => line.lot!.quantityOnHand - line.quantity) : '—'}</span></SummaryRow>
      <SummaryRow label="Yêu cầu giao bù"><span className="text-amber-700">{resolution === 'REPLACEMENT' ? total : 'Không yêu cầu'}</span></SummaryRow>
    </dl>
    <dl className="border-t border-(--receipt-border) pt-3"><SummaryRow label="Giá trị xuất kho dự kiến"><span className="text-base">{value == null ? '—' : formatVnd(value)}</span></SummaryRow></dl>
  </section>
}

function Check({ state, children }: { state: 'pass' | 'fail' | 'pending'; children: ReactNode }) {
  const Icon = state === 'pass' ? CircleCheck : state === 'fail' ? CircleX : CircleHelp
  return <li className="flex items-start gap-2">
    <Icon size={15} className={'mt-0.5 shrink-0 receipt-correction-' + state} aria-hidden />
    {children}
  </li>
}

function ReversePreview({ receipt, items, impact, enoughStock, value, children }: {
  receipt: GoodsReceipt; items: PreviewItem[]; impact: LotImpact[]; enoughStock: boolean | null; creator: string; value: number; children: ReactNode
}) {
  const hasOriginal = receipt.status === 'CONFIRMED' && !!receipt.stockMovementId && !!items.length
  const hasCorrections = !!receipt.corrections?.length || items.some(line => line.remaining < line.item.baseQuantity || (line.item.returnedRejectedQuantity ?? 0) > 0 || (line.item.replacementAllocatedBaseQuantity ?? 0) > 0)
  const localReady = hasOriginal && !hasCorrections && enoughStock === true
  return <div className="space-y-4">
    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">
      <p className="flex items-center gap-2 font-semibold"><TriangleAlert size={16} /> Thao tác ảnh hưởng trực tiếp đến tồn kho</p>
      <p className="mt-1 text-xs">Hệ thống tạo chứng từ đảo và giữ nguyên lịch sử phiếu nhập gốc. Không dùng thao tác này để trả hàng cho nhà cung cấp.</p>
    </div>
    <dl className="receipt-correction-metadata receipt-correction-grid">
      <Field label="Phiếu nhập gốc">{receipt.receiptNumber}</Field><Field label="Ngày nhập">{formatDate(receipt.receivedAt)}</Field>
      <Field label="Nhà cung cấp">{receipt.supplierName}</Field><Field label="Trạng thái" className="receipt-correction-pass">{RECEIPT_STATUS_LABEL[receipt.status]}</Field>
    </dl>
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Điều kiện đảo phiếu</h4><span className={localReady ? 'text-emerald-700 text-xs' : 'text-rose-700 text-xs'}>{localReady ? 'Có thể gửi xác nhận' : 'Chưa đủ điều kiện'}</span></div>
      <ul className="receipt-correction-card space-y-2">
        <Check state={hasOriginal ? 'pass' : 'fail'}>{hasOriginal ? 'Phiếu đã nhập kho và chưa từng được đảo' : 'Không có giao dịch nhập kho hợp lệ'}</Check>
        <Check state={hasCorrections ? 'fail' : 'pass'}>{hasCorrections ? 'Phiếu đã có giao dịch trả hàng hoặc xử lý hàng lỗi' : 'Không có giao dịch trả hàng hoặc điều chỉnh liên quan'}</Check>
        <Check state={enoughStock === null ? 'pending' : enoughStock ? 'pass' : 'fail'}>{enoughStock === null ? 'Đang kiểm tra tồn khả dụng' : enoughStock ? 'Số lượng tồn khả dụng đủ để hoàn tác' : 'Không đủ tồn khả dụng để hoàn tác'}</Check>
        <Check state="pending">Chứng từ phụ thuộc được hệ thống kiểm tra lại khi xác nhận.</Check>
      </ul>
    </section>
    <section className="space-y-3"><h4 className="font-semibold">Ảnh hưởng đến tồn kho</h4>
      {grouped(items).map(group => <div key={group[0].item.id}>
        <p className="mb-2 receipt-correction-muted">{group[0].item.productName} · {group[0].item.packagingName || group[0].item.unitName}</p>
        <div className="receipt-correction-table-scroll"><table className="receipt-correction-table receipt-reverse-table">
          <thead><tr><th>Mã lô</th><th>Tồn hiện tại</th><th>SL đảo</th><th>Tồn sau đảo</th></tr></thead>
          <tbody>{group.map(line => {
            const amount = impact.find(entry => entry.line.item.inventoryLotId === line.item.inventoryLotId)?.quantity ?? line.quantity
            return <tr key={line.item.id}><td className="font-semibold">{line.item.supplierLotNumber || 'Không có số lô'}</td>
              <td>{line.lot ? packages(line, line.lot.quantityOnHand) : '—'}</td><td className="receipt-correction-error">{packages(line, -line.quantity)}</td>
              <td>{line.lot && line.lot.quantityAvailable >= amount ? packages(line, line.lot.quantityOnHand - amount) : '—'}</td></tr>
          })}</tbody>
        </table></div>
      </div>)}
    </section>
    <div className="receipt-correction-metadata receipt-correction-grid">
      <div><p className="receipt-correction-muted">Tổng số lượng hoàn tác</p><p className="receipt-correction-error mt-1 font-semibold">{totalPackages(items, line => -line.quantity)}</p>
        <p className="receipt-correction-muted mt-1 text-xs">{totalBase(items)}</p></div>
      <div><p className="receipt-correction-muted">Giá trị nhập kho hoàn tác</p><p className="receipt-correction-error mt-1 font-semibold">{formatVnd(-value)}</p></div>
    </div>
    {children}
  </div>
}

export default function ReceiptCorrectionModal({ receipt, reverse, onClose, onSaved }: {
  receipt: GoodsReceipt; reverse: boolean; onClose: () => void; onSaved: (number: string) => void
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [resolution, setResolution] = useState<Resolution | ''>('')
  const [expectedOn, setExpectedOn] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { lots, products, creator, loading } = useReceiptContext(receipt, reverse)
  const operation = useWriteOperation()

  const items: PreviewItem[] = receipt.items.filter(item => item.baseQuantity > 0).map(item => {
    const lot = item.inventoryLotId ? lots[item.inventoryLotId] : undefined
    const product = lot && products[lot.productId]
    const baseUnit = product?.packagings?.find(packaging => packaging.isBaseUnit)
    return {
      item, lot,
      unit: unitLabel(baseUnit?.unitCode) || (item.conversionToBaseSnapshot === 1 ? item.unitName : 'đơn vị cơ sở'),
      imageUrl: product?.imageUrl,
      quantity: reverse ? item.baseQuantity : Number(amounts[item.id] || 0) * item.conversionToBaseSnapshot,
      remaining: item.baseQuantity - (item.returnedBaseQuantity ?? 0) - (item.replacementAllocatedBaseQuantity ?? 0),
    }
  })
  const eligible = items.filter(line => line.remaining > 0)
  const selected = reverse ? items : eligible.filter(line => line.quantity !== 0)
  const invalidLines = new Set(selected.filter(({ item, quantity, remaining, lot }) =>
    !Number.isSafeInteger(quantity) || (!reverse && !Number.isSafeInteger(quantity / item.conversionToBaseSnapshot)) || quantity <= 0 || quantity > remaining || (!!lot && quantity > lot.quantityAvailable)
  ).map(line => line.item.id))
  const impacts = new Map<string, LotImpact>()
  const impactLines = reverse ? selected : eligible
  for (const line of impactLines) {
    const key = line.item.inventoryLotId ?? line.item.id
    const current = impacts.get(key)
    impacts.set(key, { line: current?.line ?? line, quantity: (current?.quantity ?? 0) + line.quantity })
  }
  const impact = [...impacts.values()]
  const overAvailable = impact.some(({ line, quantity }) => line.lot && quantity > line.lot.quantityAvailable)
  const enoughStock = overAvailable ? false : impact.length && impact.every(({ line }) => line.lot) ? true : null
  const quantitiesValid = !invalidLines.size && !overAvailable
  const returnValue = selected.length === 0 ? 0 : quantitiesValid && enoughStock ? impact.reduce((sum, { line, quantity }) => {
    const lot = line.lot!
    return sum + (quantity === lot.quantityOnHand ? lot.totalCostValue : quantity * (lot.averageUnitCost ?? 0))
  }, 0) : null
  const reversalValue = items.reduce((sum, { item }) => sum + item.baseQuantity * item.baseUnitCost, 0)
  const fullReason = reverse ? reason.trim() : [reason, note.trim()].filter(Boolean).join(' · ')
  const valid = !!reason.trim() && (reverse
    ? confirmed && receipt.status === 'CONFIRMED' && !!receipt.stockMovementId && items.length > 0 &&
      !receipt.corrections?.length && items.every(line => line.remaining === line.item.baseQuantity && !(line.item.returnedRejectedQuantity ?? 0)) && enoughStock === true
    : !!resolution && selected.length > 0 && selected.length <= 500 && quantitiesValid && enoughStock === true &&
      (reason !== 'Lý do khác' || !!note.trim()) && (!expectedOn || resolution !== 'REPLACEMENT' || expectedOn >= todayInput()))
  const title = reverse ? 'Đảo phiếu nhập kho' : 'Trả hàng đã nhập kho'
  const TitleIcon = reverse ? Undo2 : PackageMinus
  const formId = 'receipt-correction-form'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy || loading) return
    setBusy(true)
    setError('')
    try {
      const result = await goodsReceiptsApi.correct(receipt.id, reverse, operation.keyed({
        reason: fullReason,
        lines: reverse ? undefined : selected.map(({ item, quantity }) => ({ receiptItemId: item.id, baseQuantity: quantity })),
        resolution: reverse ? undefined : resolution || undefined,
        expectedOn: !reverse && resolution === 'REPLACEMENT' && expectedOn ? expectedOn : undefined,
      }))
      onSaved(result.movementNumber)
    } catch (problem) {
      setError(describeError(problem, 'Không ghi được biến động kho'))
    } finally {
      setBusy(false)
    }
  }

  return <DetailModal open onClose={onClose} busy={busy} title={title} panelClassName={'receipt-correction font-sans text-sm' + (reverse ? ' receipt-reversal-panel' : '')} initialFocus="panel">
    <ModalLayout header={<div className="flex items-center gap-2.5">
      <TitleIcon size={22} className="shrink-0" aria-hidden />
      <div><h3>{title}</h3><p className="receipt-correction-muted">{reverse ? 'Hoàn tác toàn bộ giao dịch nhập kho' : 'Tạo phiếu trả hàng từ phiếu nhập gốc'}</p></div>
    </div>} footer={<div>
      <Button variant="outlined" disabled={busy} onClick={onClose}>Hủy</Button>
      <Button variant={reverse ? 'danger' : 'primary'} type="submit" form={formId} disabled={!valid || busy || loading}>
        {busy ? 'Đang ghi sổ…' : reverse ? 'Xác nhận đảo phiếu' : 'Xác nhận trả hàng'}
      </Button>
    </div>} bodyClassName="">
      <form id={formId} onSubmit={submit} noValidate>
        <fieldset disabled={busy} className="min-w-0 space-y-2.5">
          {reverse ? (
            <ReversePreview receipt={receipt} items={items} impact={impact} enoughStock={enoughStock} creator={creator} value={reversalValue}>
              <label htmlFor="receipt-reversal-reason" className="block space-y-1">
                <span>Lý do đảo phiếu *</span>
                <textarea id="receipt-reversal-reason" className="receipt-correction-control receipt-correction-reason" required placeholder="Nhập lý do cần hoàn tác phiếu nhập kho…"
                  value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
              </label>
              <label className="receipt-correction-choice">
                <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
                <span>Tôi đã kiểm tra thông tin và xác nhận đảo toàn bộ phiếu nhập.</span>
              </label>
            </ReversePreview>
          ) : <div className="space-y-4">
            <dl className="receipt-correction-metadata receipt-correction-grid">
              <Field label="Phiếu nhập gốc">{receipt.receiptNumber}</Field><Field label="Nhà cung cấp">{receipt.supplierName}</Field>
              <Field label="Ngày nhập">{formatDate(receipt.receivedAt)}</Field><Field label="Trạng thái" className="receipt-correction-pass">{RECEIPT_STATUS_LABEL[receipt.status]}</Field>
            </dl>
            <ReturnProducts lines={eligible} amounts={amounts} invalidLines={invalidLines} onChange={(id, value) => setAmounts(previous => ({...previous, [id]: value}))} />
            {overAvailable && <p role="alert" className="receipt-correction-error">Tổng số lượng trả của cùng lô vượt tồn khả dụng.</p>}
            {selected.length > 500 && <p role="alert" className="receipt-correction-error">Mỗi lần trả tối đa 500 dòng sản phẩm.</p>}
            <div className="receipt-correction-columns">
            <div className="min-w-0 space-y-3">
              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 font-semibold">Phương án xử lý</legend>
                {resolutions.map(option => <label key={option.value} className="receipt-correction-choice">
                  <input type="radio" name="return-resolution" checked={resolution === option.value} onChange={() => setResolution(option.value)} />
                  <span><strong>{option.label}</strong> <span className="receipt-correction-muted">{option.description}</span></span>
                </label>)}
              </fieldset>
              {resolution === 'REPLACEMENT' && <div className="space-y-1"><label className="block" htmlFor="stock-return-expected">Ngày dự kiến giao bù</label>
                <DateInput id="stock-return-expected" value={expectedOn} onChange={event => setExpectedOn(event.target.value)} min={todayInput()} placeholder="Chọn ngày" className="receipt-correction-control w-full" />
                {expectedOn && expectedOn < todayInput() && <p role="alert" className="receipt-correction-error">Ngày dự kiến không được trước hôm nay.</p>}
              </div>}
              <div className="block space-y-1">
                <label htmlFor="stock-return-reason">Lý do trả hàng *</label>
                <select id="stock-return-reason" className="receipt-correction-control" required value={reason} onChange={event => setReason(event.target.value)}>
                  <option value="">Chọn lý do trả hàng</option>
                  {returnReasons.map(option => <option key={option}>{option}</option>)}
                </select>
              </div>
              <label className="block space-y-1">
                <span>Ghi chú chi tiết{reason === 'Lý do khác' ? ' *' : ''}</span>
                <textarea className="receipt-correction-control" placeholder="Mô tả tình trạng hàng hóa…" value={note}
                  required={reason === 'Lý do khác'} maxLength={maxNoteLength}
                  onChange={event => setNote(event.target.value)} />
              </label>
            </div><div className="min-w-0">
              <ReturnSummary selected={selected} impact={impact} value={returnValue} resolution={resolution} valid={quantitiesValid} />
              <p className="receipt-correction-muted flex items-start gap-2"><Info size={15} className="mt-0.5 shrink-0" aria-hidden />
                Phiếu trả hàng sẽ làm giảm tồn kho sau khi được xác nhận hợp lệ.
              </p>
            </div>
            </div>
          </div>}
          {error && <p role="alert" className="receipt-correction-card receipt-correction-error">{error}</p>}
        </fieldset>
      </form>
    </ModalLayout>
  </DetailModal>
}
