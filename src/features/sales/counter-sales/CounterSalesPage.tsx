import PermissionAction from '@/components/auth/PermissionAction'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShoppingCart, Sprout, Trash2 } from 'lucide-react'
import { usePageHeader } from '@/context/PageHeaderContext'
import { useToast } from '@/context/ToastContext'
import { counterSalesApi } from '@/api/counterSalesApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import type { CounterSalePreviewResponse, OrderResponse } from '@/api/types'
import type { DeliveryResponse } from '@/api/deliveriesApi'
import { formatVnd } from '@/utils/money'
import { describeApiError, rowErrors } from '@/utils/apiError'
import { useRoleBase } from '@/utils/creditLabels'
import ProductSearchPanel from './ProductSearchPanel'
import CounterAdvisoryModal from './CounterAdvisoryModal'
import CustomerSection from './CustomerSection'
import CounterSalesReportCards from './CounterSalesReportCards'
import CartLines from './CartLines'
import DiscountPanel from './DiscountPanel'
import OrderOptions from './OrderOptions'
import CheckoutPaymentPanel from './CheckoutPaymentPanel'
import PreparationModal from '@/features/orders/PreparationModal'
import SaleResult from './SaleResult'
import { MAX_LINES, creditRefusal, customerFields, discountedUnitPrice, newDraft, toCreateRequest, toItemRequests, validateDraft, type CartItem, type OrderDraft } from './orderDraft'

export default function CounterSalesPage() {
  usePageHeader({ title: 'Bán tại quầy', subtitle: 'Bán hàng, thanh toán và chuẩn bị giao hàng' })
  const { showToast } = useToast()
  const navigate = useNavigate()
  const base = useRoleBase()
  const [items, setItems] = useState<CartItem[]>([])
  const [discounting, setDiscounting] = useState<{ productId: string; packagingId: string } | null>(null)
  const [stockRevision, setStockRevision] = useState(0)
  const [draft, setDraft] = useState<OrderDraft>(newDraft)
  const [preview, setPreview] = useState<CounterSalePreviewResponse | null>(null)
  const [review, setReview] = useState<CounterSalePreviewResponse | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState('')
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const [advising, setAdvising] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<OrderResponse | null>(null)
  const [delivery, setDelivery] = useState<DeliveryResponse | null>(null)
  const operation = useWriteOperation()
  const [quoteVersion, setQuoteVersion] = useState(0)
  const locked = useRef(false)
  const ready = draft.customer.kind === 'WALK_IN' || !!draft.customer.customer
  useEffect(() => {
    setPreview(null)
    if (!items.length || !ready) {
      setPreviewing(false)
      setLineErrors({})
      setError('')
      return
    }
    let alive = true
    setPreviewing(true)
    const timer = setTimeout(() => {
      counterSalesApi.preview({ ...customerFields(draft.customer), items: toItemRequests(items) })
        .then(p => { if (alive) { setPreview(p); setLineErrors({}); setError('') } })
        .catch(e => { if (alive) { setLineErrors(rowErrors(e)); setError(describeApiError(e)) } })
        .finally(() => { if (alive) setPreviewing(false) })
    }, 400)
    return () => { alive = false; clearTimeout(timer) }
  }, [items, draft.customer, ready, stockRevision])
  const addItem = useCallback((item: CartItem) => {
    setItems(prev => {
      const index = prev.findIndex(x => x.product.id === item.product.id && x.packagingId === item.packagingId)
      if (index >= 0) return prev.map((x, i) => i === index ? { ...x, quantity: Math.min(100_000_000, x.quantity + item.quantity) } : x)
      if (prev.length >= MAX_LINES) { showToast(`Một đơn tối đa ${MAX_LINES} dòng hàng`, 'warning'); return prev }
      return [...prev, item]
    })
  }, [showToast])
  function reset() {
    setDiscounting(null)
    operation.clear(); setItems([]); setDraft(newDraft()); setResult(null); setReview(null); setDelivery(null); setPreparing(false)
    setError(''); setLineErrors({}); setFieldErrors({})
  }
  const deliveryMode = draft.fulfillmentType === 'DELIVERY'
  const cod = deliveryMode && draft.settlementType === 'FULL_PAYMENT' && draft.paymentTiming === 'COD'
  const credit = draft.settlementType === 'CREDIT'
  const total = preview?.totalAmount ?? items.reduce((sum, i) => sum + discountedUnitPrice(i.price, i.discount) * i.quantity, 0)
  const label = credit ? deliveryMode ? 'Xác nhận đơn mua chịu' : 'Xác nhận bán chịu'
    : cod ? 'Tạo đơn & xác nhận' : deliveryMode ? 'Thanh toán & tạo đơn' : 'Thanh toán & bán hàng'
  function showOrder(order: OrderResponse) {
    setResult(order)
    if (order.fulfillmentType === 'DELIVERY' && !['PENDING_CONFIRMATION', 'CANCELLED', 'COMPLETED'].includes(order.status)) setPreparing(true)
  }
  async function submit(defer: boolean) {
    if (locked.current || adding || !items.length) return
    const validation = validateDraft(draft, total)
    setFieldErrors(validation)
    if (Object.keys(validation).length) { setError(validation.customer ?? Object.values(validation)[0]); return }
    locked.current = true; setBusy(true); setError('')
    try {
      const current = await counterSalesApi.preview({ ...customerFields(draft.customer), items: toItemRequests(items) })
      setPreview(current)
      if (draft.settlementType === 'CREDIT' && current.totalAmount !== draft.creditPlan?.amount) throw new Error('Giá vừa đổi nên lịch trả cũng đổi. Chọn lại cách trả.')
      if (!defer && current.items.some(i => i.shortageBaseQuantity > 0)) throw new Error('Không đủ tồn kho theo quy cách. Điều chỉnh số lượng trước khi xác nhận.')
      if (!defer && (!deliveryMode || !credit && !cod)) { setReview(current); return }
      const order = await counterSalesApi.checkout(operation.keyed({ order: toCreateRequest(draft, items), defer }))
      showOrder(order)
    } catch (e) {
      setLineErrors(rowErrors(e)); setError(creditRefusal(e) ?? describeApiError(e))
      // Terms, season or debt changed since the quote: show the new one and ask the customer again.
      if (draft.settlementType === 'CREDIT') { setDraft(d => ({ ...d, creditPlan: null })); setQuoteVersion(v => v + 1) }
    }
    finally { locked.current = false; setBusy(false) }
  }
  const discountItem = discounting ? items.find(i => i.product.id === discounting.productId && i.packagingId === discounting.packagingId) : undefined
  const right = discountItem
    ? <DiscountPanel key={`${discountItem.product.id}-${discountItem.packagingId}`} item={discountItem}
        listed={preview?.items.find(i => i.storeProductId === discountItem.product.id && i.productPackagingId === discountItem.packagingId)?.suggestedUnitPrice ?? discountItem.price}
        onClose={() => setDiscounting(null)} onApply={discount => {
          setItems(prev => prev.map(i => i.product.id === discountItem.product.id && i.packagingId === discountItem.packagingId ? { ...i, discount } : i))
          setDiscounting(null)
        }} />
    : review
    ? <CheckoutPaymentPanel draft={draft} items={items} preview={review}
        onBack={pending => { setReview(null); if (pending) setResult(pending) }}
        onDone={order => { setReview(null); showOrder(order) }} />
    : result && deliveryMode && result.status !== 'PENDING_CONFIRMATION'
    ? <section className="p-5 space-y-4" aria-label="Đơn giao hàng đang xử lý">
        <div><h2 className="font-bold">{result.orderNumber}</h2><p className="text-sm text-on-surface-variant">{delivery ? `Phiếu giao ${delivery.deliveryNumber}` : 'Đơn đã xác nhận, chờ chuẩn bị và phân công.'}</p></div>
        <div className="flex justify-between text-sm"><span>{result.customerName || result.deliveryAddress?.recipientName}</span><strong>{formatVnd(result.totalAmount)}</strong></div>
        <button type="button" onClick={() => setPreparing(true)} className="w-full rounded-xl border border-primary text-primary py-3 font-bold">Chuẩn bị & giao hàng</button>
        <button type="button" className="w-full rounded-xl bg-primary text-on-primary py-3 font-bold" onClick={reset}>Soạn đơn mới</button>
      </section>
    : result ? <SaleResult result={{ kind: 'ORDER', order: result }} printOnComplete={false} onNew={reset} onOpenOrder={id => navigate(`${base}/orders?open=${id}`)} />
      : <div className="flex flex-col min-h-0 xl:h-full">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-bold flex gap-2 items-center"><ShoppingCart size={20} /> Đơn đang soạn <span className="text-xs">{items.length} sản phẩm</span></h2>
            {!!items.length && <button type="button" disabled={adding} className="grid size-10 place-items-center rounded-lg hover:bg-rose-50 disabled:opacity-40" aria-label="Xóa đơn đang soạn" onClick={reset}><Trash2 size={18} /></button>}
          </div>
          <div className="xl:flex-1 xl:min-h-0 xl:overflow-y-auto p-4 space-y-4">
            <CustomerSection value={draft.customer} onChange={customer => setDraft(d => ({ ...newDraft(), customer, note: d.note }))} />
            {!items.length ? <p className="py-8 text-center text-sm text-on-surface-variant">Chọn sản phẩm và quy cách để thêm vào đơn.</p>
              : <CartLines items={items} preview={preview} errors={lineErrors}
                onStockChanged={() => setStockRevision(r => r + 1)}
                onQuantity={(index, quantity) => setItems(prev => prev.map((i, k) => k === index ? { ...i, quantity } : i))}
                onDiscount={(index, discount) => setItems(prev => prev.map((i, k) => k === index ? { ...i, discount } : i))}
                onEditDiscount={index => setDiscounting({ productId: items[index].product.id, packagingId: items[index].packagingId })}
                onRemove={index => setItems(prev => prev.filter((_, k) => k !== index))} />}
            {!!items.length && <OrderOptions draft={draft} total={total} errors={fieldErrors} quoteVersion={quoteVersion} onChange={next => {
              // Choosing or agreeing answers the complaint about the plan.
              if (next.creditPlan !== draft.creditPlan) { setError(''); setFieldErrors({}) }
              setDraft(next)
            }} />}
          </div>
          <div className="p-4 shrink-0 border-t border-outline-variant space-y-3">
            {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
            <div className="flex justify-between items-center"><span className="text-xs font-bold">TỔNG CỘNG {previewing && '…'}</span><strong className="text-2xl text-primary">{formatVnd(total)}</strong></div>
            {cod && <div className="text-sm space-y-1"><div className="flex justify-between"><span>Thu trước</span><span>0 đ</span></div><div className="flex justify-between font-bold"><span>Tài xế cần thu</span><span>{formatVnd(total)}</span></div></div>}
            <PermissionAction codes={['COUNTER_SALES.SELL']}><button type="button" onClick={() => void submit(false)} disabled={busy || adding || !items.length || previewing || !preview}
              className="w-full py-3 rounded-xl bg-primary text-on-primary font-bold disabled:opacity-50">{busy ? 'Đang xử lý…' : label}</button></PermissionAction>
            <PermissionAction codes={['ORDERS.CREATE']}><button type="button" onClick={() => void submit(true)} disabled={busy || adding || !items.length} className="w-full py-2 text-sm">Lưu đơn chờ xử lý</button></PermissionAction>
          </div>
        </div>
  return <div className="min-h-0 flex flex-col gap-5"><CounterSalesReportCards />
    <div className="agrisage-counter-sales min-h-0 flex flex-col xl:flex-row bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm">
      <div className="flex-1 min-w-0 min-h-0 border-b xl:border-r border-outline-variant"><div inert={busy || !!result || !!review}>
        <PermissionAction codes={['COUNTER_SALES.PREVIEW']}><div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
          <p className="text-sm text-on-surface-variant">Khách hỏi về sâu bệnh? Chọn vấn đề và diện tích để có sản phẩm, số lượng cần mua.</p>
          <button type="button" disabled={adding} onClick={() => setAdvising(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary px-4 py-2 text-sm font-bold text-primary hover:bg-primary/5 disabled:opacity-50"><Sprout size={18} aria-hidden="true" /> Tư vấn vật tư</button>
        </div></PermissionAction>
        <ProductSearchPanel onPendingChange={setAdding} onAddToCart={addItem} /></div></div>
      <div inert={busy} aria-busy={busy} className="w-full xl:w-[460px] 2xl:w-[520px] min-w-0 shrink-0 flex flex-col">{right}
      </div>
    </div>
    {advising && <CounterAdvisoryModal customer={draft.customer} onClose={() => setAdvising(false)} onAddToCart={addItem} />}
    <PreparationModal order={preparing ? result : null} delivery={delivery} onClose={() => setPreparing(false)}
      onCancelled={() => { setPreparing(false); navigate(`${base}/orders?open=${result!.id}`) }}
      onAssigned={setDelivery} />
  </div>
}
