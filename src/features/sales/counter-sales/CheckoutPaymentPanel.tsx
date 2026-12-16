import { useEffect, useRef, useState } from 'react'
import type { OrderResponse, CounterSalePreviewResponse } from '@/api/types'
import { counterSalesApi } from '@/api/counterSalesApi'
import { paymentsApi, type PayOsPaymentResponse } from '@/api/paymentsApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import { formatVnd } from '@/utils/money'
import { describeApiError } from '@/utils/apiError'
import { paymentLink } from '@/features/payments/paymentLink'
import { planLabel } from '@/utils/creditPlans'
import { creditRefusal, toCreateRequest, type CartItem, type OrderDraft } from './orderDraft'

export default function CheckoutPaymentPanel({ draft, items, preview, onBack, onDone }: {
  draft: OrderDraft; items: CartItem[]; preview: CounterSalePreviewResponse; onBack: (pending?: OrderResponse) => void; onDone: (order: OrderResponse) => void
}) {
  const [method, setMethod] = useState<'CASH' | 'PAYOS'>('CASH')
  const [handover, setHandover] = useState(false)
  const [order, setOrder] = useState<OrderResponse | null>(null)
  const [link, setLink] = useState<PayOsPaymentResponse | null>(null)
  const [verified, setVerified] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cashReceived, setCashReceived] = useState(String(preview.totalAmount))
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const [error, setError] = useState('')
  const lock = useRef(false)
  const operation = useWriteOperation()
  const pickup = draft.fulfillmentType === 'PICKUP'
  const credit = draft.settlementType === 'CREDIT'
  const short = preview.items.some(i => i.shortageBaseQuantity > 0)
  const tendered = Number(cashReceived)
  const cashShort = !credit && method === 'CASH' && (!Number.isFinite(tendered) || tendered < preview.totalAmount)
  const disabled = busy || short || cashShort || pickup && !handover && (credit || method === 'CASH' || verified) || !!link && !verified
  useEffect(() => {
    if (!link || verified) return
    let active = true
    let polling = false
    const poll = async () => {
      if (polling) return
      polling = true
      try {
        const result = await paymentsApi.syncPayment(link.paymentId)
        if (active && result.status === 'PAID') setVerified(true)
        if (active && ['FAILED', 'CANCELLED'].includes(result.status)) setError('Liên kết thanh toán đã đóng. Mở lại đơn để xử lý thanh toán.')
      } catch (e) { if (active) setError(describeApiError(e)) } finally { polling = false }
    }
    void poll()
    const timer = setInterval(poll, 4000)
    return () => { active = false; clearInterval(timer) }
  }, [link, verified])
  // Verified delivery prepayment goes directly to preparation. Pickup still requires the physical handover checkbox.
  useEffect(() => {
    if (verified && order && !pickup && !lock.current) void finishVerified(order)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified, order, pickup])
  async function finishVerified(target: OrderResponse) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { onDone(await counterSalesApi.finish(target.id, { handOver: pickup && handover })) }
    catch (e) { setError(`Đã nhận thanh toán. ${describeApiError(e)} Có thể thử xử lý lại trên đơn này.`) }
    finally { lock.current = false; setBusy(false) }
  }
  async function submit() {
    if (lock.current || cashShort || short || pickup && !handover && (credit || method === 'CASH' || verified)) return
    if (verified && order) { await finishVerified(order); return }
    lock.current = true; setBusy(true); setError('')
    try {
      if (method === 'PAYOS' && !credit) {
        const target = order ?? await counterSalesApi.checkout(operation.keyed({ order: toCreateRequest(draft, items), defer: true }))
        setOrder(target)
        setLink(await paymentsApi.createPayOsPayment({ paymentContext: 'ORDER_PAYMENT', orderId: target.id }))
      } else {
        const target = order
          ? await counterSalesApi.finish(order.id, { collectCash: !credit, handOver: pickup && handover })
          : await counterSalesApi.checkout(operation.keyed({ order: toCreateRequest(draft, items), collectCash: !credit, handOver: pickup && handover }))
        onDone(target)
      }
    } catch (e) { setError(creditRefusal(e) ?? describeApiError(e)) } finally { lock.current = false; setBusy(false) }
  }
  const url = paymentLink(link?.checkoutUrl)
  return <section aria-labelledby="pos-payment-heading" aria-busy={busy} className="flex flex-col flex-1 min-h-0 xl:max-h-[calc(100dvh-220px)]">
    <div className="px-5 py-4 shrink-0 border-b border-outline-variant">
      <h2 id="pos-payment-heading" ref={heading} tabIndex={-1} className="font-bold outline-none">{credit ? 'Xác nhận bán chịu' : 'Thanh toán đơn hàng'}</h2>
    </div>
    <div className="p-4 space-y-4 xl:flex-1 xl:min-h-0 xl:overflow-y-auto">
    <div className="rounded-xl bg-primary/5 border border-primary/10 p-5 text-center space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">{credit ? 'Giá trị bán chịu' : 'Số tiền cần thanh toán'}</p>
      <p className="text-3xl font-bold text-primary">{formatVnd(preview.totalAmount)}</p>
      <p className="text-xs text-on-surface-variant">{items.length} sản phẩm · {pickup ? 'Nhận tại quầy' : 'Giao tận nơi'}</p>
      {credit && draft.creditPlan && <p className="text-xs font-semibold">{planLabel(draft.creditPlan.plan, draft.creditPlan.installments ?? 1)} · khách đã đồng ý điều khoản</p>}
    </div>
    {!credit && !link && <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Phương thức thu tiền">
      {(['CASH', 'PAYOS'] as const).map(m => <label key={m} className={`relative cursor-pointer rounded-full px-4 py-2 text-sm font-semibold border focus-within:ring-2 focus-within:ring-primary/40 ${method === m ? 'bg-primary/10 text-primary border-primary/30' : 'border-transparent text-on-surface-variant hover:bg-surface-container'}`}>
        <input className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" type="radio" checked={method === m} disabled={busy} onChange={() => setMethod(m)} name="pos-payment" /> {m === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản payOS'}</label>)}
    </div>}
    {!credit && method === 'CASH' && !verified && <div className="space-y-3">
      <label className="block text-sm font-semibold">Tiền khách đưa<input aria-label="Tiền khách đưa" type="number" inputMode="numeric" min={0} step={1} value={cashReceived} onChange={e => setCashReceived(e.target.value)} disabled={busy}
        className="mt-2 w-full rounded-xl border border-outline-variant bg-surface px-4 py-3 text-lg tabular-nums" /></label>
      <div className="grid grid-cols-4 gap-2" aria-label="Mệnh giá nhanh">
        {[preview.totalAmount, 50_000, 100_000, 200_000].map((amount, index) => <button key={index} type="button" disabled={busy} onClick={() => setCashReceived(String(amount))}
          className="rounded-lg border border-outline-variant px-2 py-2 text-sm hover:border-primary hover:text-primary">{index === 0 ? 'Vừa đủ' : formatVnd(amount)}</button>)}
      </div>
      <div className="flex justify-between items-center rounded-lg bg-surface-container-low px-3 py-3 text-sm"><span>Tiền thừa trả khách</span><strong className="text-lg text-primary tabular-nums" data-testid="cash-change">{formatVnd(Math.max(0, (Number.isFinite(tendered) ? tendered : 0) - preview.totalAmount))}</strong></div>
      {cashShort && <p role="alert" className="text-sm text-amber-700">Tiền khách đưa chưa đủ số cần thanh toán.</p>}
    </div>}
    {short && <p role="alert" className="text-rose-600">Không đủ tồn kho hợp lệ. Điều chỉnh đơn trước khi thanh toán.</p>}
    <details className="rounded-lg border border-outline-variant p-3 text-sm"><summary className="cursor-pointer font-semibold">Hàng hóa & lô FEFO</summary>
      <div className="mt-3 space-y-3">{preview.items.map(i => <div key={`${i.storeProductId}:${i.productPackagingId}`} className="flex justify-between gap-4">
        <div className="min-w-0 break-words"><strong>{i.productName}</strong><div className="text-xs text-on-surface-variant">{i.quantity} {i.packagingName} · Lô {i.lots.map(l => l.lotNumber ?? l.inventoryLotId).join(', ')}</div></div><span className="whitespace-nowrap">{formatVnd(i.lineTotalAmount)}</span></div>)}</div>
    </details>
    {pickup && <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={handover} disabled={busy} onChange={e => setHandover(e.target.checked)} />
      Tôi đã kiểm tra lô và bàn giao hàng thực tế cho khách.</label>}
    {link && <div className="rounded-lg bg-primary/5 p-3 text-sm space-y-2">
      <p>{verified ? 'Đã xác minh thanh toán từ hệ thống.' : 'Đang chờ hệ thống xác minh giao dịch…'}</p>
      {url && !verified && <a className="font-bold text-primary underline" href={url} target="_blank" rel="noreferrer">Mở thanh toán payOS</a>}
      <p className="text-xs">{order?.orderNumber} · {link.paymentNumber}</p>
    </div>}
    {error && <p role="alert" className="text-rose-600 text-sm">{error}</p>}
    </div>
    <div className="p-4 shrink-0 border-t border-outline-variant bg-surface-container-lowest space-y-2">
      <button disabled={disabled} onClick={submit} type="button" className="w-full px-4 py-3 rounded-xl bg-primary text-on-primary font-bold disabled:opacity-50">
        {busy ? 'Đang xử lý…' : verified ? 'Tiếp tục xử lý đơn' : credit ? 'Xác nhận bán chịu & bàn giao' : method === 'PAYOS' ? 'Tạo thanh toán payOS' : pickup ? 'Thu tiền & hoàn tất bán hàng' : 'Thu tiền & xác nhận đơn'}
      </button>
      <button disabled={busy} type="button" onClick={() => onBack(order ?? undefined)} className="w-full px-4 py-2 rounded-lg border border-outline-variant text-sm font-semibold disabled:opacity-50">{order ? 'Xử lý sau' : 'Quay lại'}</button>
    </div>
  </section>
}
