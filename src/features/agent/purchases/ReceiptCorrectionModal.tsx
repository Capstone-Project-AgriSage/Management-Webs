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
import ProductThumb from '@/components/ui/ProductThumb'
import { useAuth } from '@/context/AuthContext'
import { formatVnd } from '@/utils/money'
import { formatDate, formatQtyUnit, unitLabel } from '@/utils/units'
import { RECEIPT_STATUS_LABEL } from './receiptLabels'
import './receiptCorrection.css'

const returnReasons = ['Hàng lỗi, không đạt chất lượng', 'Giao sai sản phẩm hoặc quy cách', 'Hàng cận hoặc hết hạn', 'Giao thừa số lượng', 'Lý do khác']
const maxNoteLength = 1000 - Math.max(...returnReasons.map(reason => reason.length)) - ' · '.length
const resolutions = [
  { value: 'REFUND', label: 'Hoàn tiền / giảm công nợ', description: 'Không yêu cầu nhà cung cấp giao bù hàng.' },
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

function ReturnProduct({ line, amount, invalid, stockPlaceholder, onChange }: {
  line: PreviewItem; amount: string; invalid: boolean; stockPlaceholder: string; onChange: (value: string) => void
}) {
  const { item, lot, remaining, unit } = line
  const limit = lot ? Math.min(remaining, lot.quantityAvailable) : remaining
  const inputId = 'receipt-return-' + item.id
  return <div className="receipt-correction-card space-y-2">
    <div className="flex items-center gap-3 border-b border-(--receipt-border) pb-2.5">
      <div aria-hidden><ProductThumb src={line.imageUrl} alt="" className="receipt-correction-image" iconSize={23} /></div>
      <div className="min-w-0 break-words">
        <p className="font-semibold" id={inputId + '-product'}>{item.productName}</p>
        <p className="receipt-correction-muted">{item.sku} · {item.supplierLotNumber ? 'Lô ' + item.supplierLotNumber : 'Không có số lô'}</p>
      </div>
    </div>
    <dl className="receipt-correction-grid">
      <Field label="Số lượng đã nhập">{formatQtyUnit(item.baseQuantity, unit)}</Field>
      <Field label="Số lượng có thể trả">{lot ? formatQtyUnit(limit, unit) : stockPlaceholder}</Field>
      <Field label="Giá vốn bình quân">{lot?.averageUnitCost == null ? (lot ? '—' : stockPlaceholder) : formatVnd(lot.averageUnitCost) + '/' + unit}</Field>
      <Field label="Hạn sử dụng">{formatDate(lot?.expiryDate ?? item.expiryDate)}</Field>
    </dl>
    <div className="space-y-1">
      <label id={inputId + '-label'} htmlFor={inputId}>Số lượng trả ({unit})</label>
      <input id={inputId} type="number" min={0} max={limit} step={1} value={amount} placeholder="0"
        className="receipt-correction-control"
        aria-invalid={invalid} aria-labelledby={inputId + '-label ' + inputId + '-product'}
        aria-describedby={invalid ? inputId + '-error' : undefined}
        onChange={event => onChange(event.target.value)} />
      {invalid && <p id={inputId + '-error'} className="receipt-correction-error">
        Nhập số nguyên từ 0 đến {formatQtyUnit(limit, unit)}.
      </p>}
    </div>
  </div>
}

function ReturnSummary({ selected, impact, value, resolution, valid }: {
  selected: PreviewItem[]; impact: LotImpact[]; value: number | null; resolution: Resolution | ''; valid: boolean
}) {
  const quantities = new Map<string, number>()
  for (const line of selected) quantities.set(line.unit, (quantities.get(line.unit) ?? 0) + line.quantity)
  const total = valid ? [...quantities].map(([unit, quantity]) => formatQtyUnit(quantity, unit)).join(' + ') || '0' : '—'
  return <section className="receipt-correction-card space-y-2">
    <h4 className="font-semibold">Tổng kết trả hàng</h4>
    <dl className="space-y-1.5">
      <SummaryRow label="Số lượng trả">{total}</SummaryRow>
    </dl>
    {impact.map(({ line, quantity }) => <div key={line.item.id}>
      {impact.length > 1 && <p className="mb-1 font-semibold">
        {line.item.productName}{line.item.supplierLotNumber && ' · Lô ' + line.item.supplierLotNumber}
      </p>}
      <dl className="space-y-1.5">
        <SummaryRow label="Tồn khả dụng trước khi trả">{line.lot ? formatQtyUnit(line.lot.quantityAvailable, line.unit) : '—'}</SummaryRow>
        <SummaryRow label="Tồn khả dụng sau khi trả">
          {line.lot && valid ? formatQtyUnit(line.lot.quantityAvailable - quantity, line.unit) : '—'}
        </SummaryRow>
      </dl>
    </div>)}
    <dl className="space-y-1.5 border-t border-(--receipt-border) pt-2">
      <SummaryRow label="Giá trị xuất kho dự kiến"><span className="text-base">{value == null ? '—' : formatVnd(value)}</span></SummaryRow>
      {resolution && <SummaryRow label="Số lượng cần giao bù">{resolution === 'REPLACEMENT' ? total : '0'}</SummaryRow>}
    </dl>
  </section>
}

function Check({ state, children }: { state: 'pass' | 'fail' | 'pending'; children: ReactNode }) {
  const Icon = state === 'pass' ? CircleCheck : state === 'fail' ? CircleX : CircleHelp
  return <li className="flex items-start gap-2">
    <Icon size={15} className={'mt-0.5 shrink-0 receipt-correction-' + state} aria-hidden />
    {children}
  </li>
}

function ReversePreview({ receipt, items, impact, enoughStock, creator, value, children }: {
  receipt: GoodsReceipt; items: PreviewItem[]; impact: LotImpact[]; enoughStock: boolean | null
  creator: string; value: number
  children: ReactNode
}) {
  const hasOriginal = receipt.status === 'CONFIRMED' && !!receipt.stockMovementId && !!items.length
  const hasCorrections = !!receipt.corrections?.length || items.some(line => line.remaining < line.item.baseQuantity)
  return <div className="receipt-correction-columns">
    <div className="min-w-0 space-y-2.5">
      <div className="space-y-1">
        <p className="receipt-correction-warning flex items-center gap-2 font-semibold">
          <TriangleAlert size={17} className="shrink-0" aria-hidden /> Thao tác ảnh hưởng trực tiếp đến tồn kho
        </p>
        <p className="receipt-correction-muted pl-[25px]">Hệ thống tạo giao dịch đảo và giữ nguyên lịch sử phiếu nhập gốc.</p>
      </div>
      <dl className="receipt-correction-metadata receipt-correction-grid">
        <Field label="Phiếu nhập gốc">{receipt.receiptNumber}</Field>
        <Field label="Ngày nhập">{formatDate(receipt.receivedAt)}</Field>
        <Field label="Người tạo phiếu">{creator || '—'}</Field>
        <Field label="Nhà cung cấp">{receipt.supplierName}</Field>
      </dl>
      <section className="space-y-2">
        <h4 className="font-semibold">Sản phẩm bị ảnh hưởng</h4>
        <table className="receipt-correction-table">
          <thead><tr><th scope="col">Sản phẩm / Lô</th><th scope="col">SL nhập</th><th scope="col">SL đảo</th></tr></thead>
          <tbody>
            {items.map(({ item, unit }) => <tr key={item.id}>
              <td><div className="font-semibold">{item.productName}</div><div className="receipt-correction-muted">{item.supplierLotNumber ?? 'Không có số lô'}</div></td>
              <td>{formatQtyUnit(item.baseQuantity, unit)}</td>
              <td className="receipt-correction-error">{formatQtyUnit(-item.baseQuantity, unit)}</td>
            </tr>)}
          </tbody>
        </table>
      </section>
    </div>
    <div className="min-w-0 space-y-2.5">
      <section className="space-y-2">
        <h4 className="font-semibold">Kiểm tra điều kiện đảo phiếu</h4>
        <div className="receipt-correction-card space-y-2">
          <ul className="space-y-1.5">
            <Check state={hasOriginal ? 'pass' : 'fail'}>{hasOriginal ? 'Phiếu đã nhập kho và chưa từng được đảo' : 'Không có giao dịch nhập kho hợp lệ'}</Check>
            <Check state={hasCorrections ? 'fail' : 'pass'}>{hasCorrections ? 'Phiếu đã có giao dịch điều chỉnh' : 'Phiếu chưa có giao dịch điều chỉnh'}</Check>
            <Check state={enoughStock === null ? 'pending' : enoughStock ? 'pass' : 'fail'}>
              {enoughStock === null ? 'Chờ kiểm tra số lượng khả dụng' : enoughStock ? 'Lô hàng đủ số lượng để hoàn tác và giữ nguyên lượng đã giữ' : 'Lô hàng không đủ tồn khả dụng để hoàn tác'}
            </Check>
            <Check state="pending">Hệ thống kiểm tra các giao dịch phát sinh sau khi nhập lúc xác nhận.</Check>
          </ul>
          {(!hasOriginal || hasCorrections || enoughStock === false) &&
            <p className="receipt-correction-error border-t border-(--receipt-border) pt-2 font-semibold">Chưa đủ điều kiện đảo phiếu</p>}
        </div>
      </section>
      <section className="space-y-2">
        <h4 className="font-semibold">Ảnh hưởng sau khi đảo</h4>
        {impact.map(({ line, quantity }) => <div key={line.item.id}>
          {impact.length > 1 && <p className="mb-1 font-semibold">
            {line.item.productName}{line.item.supplierLotNumber && ' · Lô ' + line.item.supplierLotNumber}
          </p>}
          <dl className="receipt-correction-grid">
            <div className="receipt-correction-card"><Field label="Tồn kho hiện tại" className="text-base">{line.lot ? formatQtyUnit(line.lot.quantityOnHand, line.unit) : '—'}</Field></div>
            <div className="receipt-correction-card"><Field label="Tồn kho sau khi đảo" className="text-base">
              {line.lot && line.lot.quantityAvailable >= quantity ? formatQtyUnit(line.lot.quantityOnHand - quantity, line.unit) : '—'}
            </Field></div>
          </dl>
        </div>)}
        <dl>
          <SummaryRow label="Giá trị nhập kho được hoàn tác"><span className="receipt-correction-error">{formatVnd(-value)}</span></SummaryRow>
        </dl>
      </section>
      {children}
    </div>
  </div>
}

export default function ReceiptCorrectionModal({ receipt, reverse, onClose, onSaved }: {
  receipt: GoodsReceipt; reverse: boolean; onClose: () => void; onSaved: (number: string) => void
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [resolution, setResolution] = useState<Resolution | ''>('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { lots, products, creator, loading } = useReceiptContext(receipt, reverse)
  const operation = useWriteOperation()

  const items: PreviewItem[] = receipt.items.map(item => {
    const lot = item.inventoryLotId ? lots[item.inventoryLotId] : undefined
    const product = lot && products[lot.productId]
    const baseUnit = product?.packagings?.find(packaging => packaging.isBaseUnit)
    return {
      item, lot,
      unit: unitLabel(baseUnit?.unitCode) || (item.conversionToBaseSnapshot === 1 ? item.unitName : 'đơn vị cơ sở'),
      imageUrl: product?.imageUrl,
      quantity: reverse ? item.baseQuantity : Number(amounts[item.id] || 0),
      remaining: item.baseQuantity - (item.returnedBaseQuantity ?? 0),
    }
  })
  const eligible = items.filter(line => line.remaining > 0)
  const selected = reverse ? items : eligible.filter(line => line.quantity !== 0)
  const invalidLines = new Set(selected.filter(({ quantity, remaining, lot }) =>
    !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > remaining || (!!lot && quantity > lot.quantityAvailable)
  ).map(line => line.item.id))
  const impacts = new Map<string, LotImpact>()
  const impactLines = !reverse && selected.length === 0 ? eligible : selected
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
      !receipt.corrections?.length && items.every(line => line.remaining === line.item.baseQuantity) && !overAvailable
    : !!resolution && selected.length > 0 && selected.length <= 500 && quantitiesValid &&
      (reason !== 'Lý do khác' || !!note.trim()))
  const stockPlaceholder = loading ? 'Đang tải…' : '—'
  const title = reverse ? 'Đảo phiếu nhập kho' : 'Trả hàng nhà cung cấp'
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
      }))
      onSaved(result.movementNumber)
    } catch (problem) {
      setError(describeError(problem, 'Không ghi được biến động kho'))
    } finally {
      setBusy(false)
    }
  }

  return <DetailModal open onClose={onClose} busy={busy} title={title} panelClassName="receipt-correction font-sans text-sm" initialFocus="panel">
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
              <label className="block space-y-1">
                <span>Lý do đảo phiếu *</span>
                <textarea className="receipt-correction-control receipt-correction-reason" required placeholder="Nhập lý do cần hoàn tác phiếu nhập kho…"
                  value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
              </label>
              <label className="receipt-correction-choice">
                <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
                <span>Tôi đã kiểm tra thông tin và xác nhận đảo toàn bộ phiếu nhập.</span>
              </label>
            </ReversePreview>
          ) : <div className="receipt-correction-columns">
            <div className="min-w-0 space-y-2.5">
              <section className="space-y-2">
                <h4 className="font-semibold">Thông tin phiếu nhập</h4>
                <dl className="receipt-correction-metadata receipt-correction-grid">
                  <Field label="Mã phiếu nhập">{receipt.receiptNumber}</Field>
                  <Field label="Nhà cung cấp">{receipt.supplierName}</Field>
                  <Field label="Ngày nhập">{formatDate(receipt.receivedAt)}</Field>
                  <Field label="Trạng thái" className="receipt-correction-pass">{RECEIPT_STATUS_LABEL[receipt.status]}</Field>
                </dl>
              </section>
              <section className="space-y-2">
                <h4 className="font-semibold">Danh sách sản phẩm trả</h4>
                {eligible.length === 0 && <p className="receipt-correction-muted">Phiếu đã hết số lượng có thể trả.</p>}
                <div className="receipt-correction-products">
                  {eligible.map(line => <ReturnProduct key={line.item.id} line={line} amount={amounts[line.item.id] ?? ''}
                    invalid={invalidLines.has(line.item.id)} stockPlaceholder={stockPlaceholder}
                    onChange={value => setAmounts(previous => ({ ...previous, [line.item.id]: value }))} />)}
                </div>
                {overAvailable && !invalidLines.size && <p role="alert" className="receipt-correction-error">Tổng số lượng trả của cùng lô vượt tồn khả dụng.</p>}
                {selected.length > 500 && <p role="alert" className="receipt-correction-error">Mỗi lần trả tối đa 500 dòng sản phẩm.</p>}
              </section>
            </div>
            <div className="min-w-0 space-y-2.5">
              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 font-semibold">Phương án xử lý</legend>
                {resolutions.map(option => <label key={option.value} className="receipt-correction-choice">
                  <input type="radio" name="return-resolution" checked={resolution === option.value} onChange={() => setResolution(option.value)} />
                  <span><strong>{option.label}</strong> <span className="receipt-correction-muted">{option.description}</span></span>
                </label>)}
              </fieldset>
              <label className="block space-y-1">
                <span>Lý do trả hàng *</span>
                <select className="receipt-correction-control" required value={reason} onChange={event => setReason(event.target.value)}>
                  <option value="">Chọn lý do trả hàng</option>
                  {returnReasons.map(option => <option key={option}>{option}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span>Ghi chú chi tiết{reason === 'Lý do khác' ? ' *' : ''}</span>
                <textarea className="receipt-correction-control" placeholder="Mô tả tình trạng hàng hóa…" value={note}
                  required={reason === 'Lý do khác'} maxLength={maxNoteLength}
                  onChange={event => setNote(event.target.value)} />
              </label>
              <ReturnSummary selected={selected} impact={impact} value={returnValue} resolution={resolution} valid={quantitiesValid} />
              <p className="receipt-correction-muted flex items-start gap-2"><Info size={15} className="mt-0.5 shrink-0" aria-hidden />
                Phiếu trả hàng sẽ làm giảm tồn kho sau khi được xác nhận hợp lệ.
              </p>
            </div>
          </div>}
          {error && <p role="alert" className="receipt-correction-card receipt-correction-error">{error}</p>}
        </fieldset>
      </form>
    </ModalLayout>
  </DetailModal>
}
