import Select from '@/components/ui/Select'
import { Plus, Search, Trash2 } from 'lucide-react'
import { exchangeField as input, exchangeSecondary, exchangeSection } from './exchangeStyles'
import { RETURN_WINDOW_DAYS, dayText, partialUnits, policyMessage } from '@/features/agent/returns/returnPolicy'
import { useEffect, useRef, useState } from 'react'
import { exchangesApi, exchangeMethod, exchangeRefundMethod, type Exchange, type Exchangeable, type ExchangeMethod, type ExchangeRefundMethod, type ExchangeRequest, type RefundBank } from '@/api/exchangesApi'
import type { PickupAddressInput } from '@/api/returnsApi'
import { api } from '@/api/client'

const emptyAddress: PickupAddressInput = { recipientName: '', recipientPhone: '', addressLine: '', province: '', district: '', ward: '' }
const vnPhone = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/

type Product = { id: string; name: string }
type Packaging = { id: string; packagingName: string | null; unitName: string | null; conversionToBase: number; price: number | null }
type Replacement = { storeProductId: string; productPackagingId: string; quantity: number; name: string }
export interface ExchangeFormState { busy: boolean; canSubmit: boolean }
export default function ExchangeRequestForm({ orderId, formId, onCreated, onStateChange }: {
 orderId: string
 formId: string
 onCreated: (exchange: Exchange) => void
 onStateChange: (state: ExchangeFormState) => void
}) {
 const [source, setSource] = useState<Exchangeable | null>(null)
 const [quantities, setQuantities] = useState<Record<string, number>>({})
 const [reason, setReason] = useState('')
 const [reasonTouched, setReasonTouched] = useState(false)
 const [search, setSearch] = useState('')
 const [products, setProducts] = useState<Product[]>([])
 const [product, setProduct] = useState<Product | null>(null)
 const [packagings, setPackagings] = useState<Packaging[]>([])
 const [packaging, setPackaging] = useState('')
 const [quantity, setQuantity] = useState(1)
 const [replacements, setReplacements] = useState<Replacement[]>([])
 const [replacementError, setReplacementError] = useState('')
 const [adding, setAdding] = useState(false)
 const [error, setError] = useState('')
 const [revision, setRevision] = useState(0)
 const [busy, setBusy] = useState(false)
 const [searchBusy, setSearchBusy] = useState(false)
 const selectionRevision = useRef(0)
 const excludedFor = (next: Record<string, number>) => new Set((source?.items ?? [])
  .filter(item => item.sources.some((_, index) => (next[`${item.orderItemId}:${index}`] ?? 0) > 0))
  .flatMap(item => item.storeProductId ? [item.storeProductId] : []))
 const excludedProductIds = excludedFor(quantities)
 const changeQuantities = (next: Record<string, number>) => {
  selectionRevision.current++
  const excluded = excludedFor(next)
  setQuantities(next)
  setReplacements(current => current.filter(item => !excluded.has(item.storeProductId)))
  if (product && excluded.has(product.id)) { setProduct(null); setPackagings([]); setPackaging('') }
 }
 // Exchange at home (EXCHANGES.md): a driver collects the old goods at this address and the replacement is delivered.
 const [method, setMethod] = useState<ExchangeMethod>('IN_STORE')
 const [address, setAddress] = useState<PickupAddressInput>(emptyAddress)
 const [refundMethod, setRefundMethod] = useState<ExchangeRefundMethod>('CASH_ON_DELIVERY')
 const [bank, setBank] = useState<RefundBank>({ bankName: '', accountNumber: '', accountHolder: '' })
 const atHome = method === 'AT_HOME'
 const addressReady = [address.recipientName, address.addressLine, address.province].every(v => v.trim()) && vnPhone.test(address.recipientPhone.trim().replace(/\s/g, ''))
 const bankReady = refundMethod !== 'BANK_TRANSFER' || (bank.bankName.trim() !== '' && /^[0-9]{6,30}$/.test(bank.accountNumber) && bank.accountHolder.trim() !== '')
 const methodReady = !atHome || (addressReady && bankReady)
 useEffect(() => {
  let active = true
  exchangesApi.exchangeable(orderId).then(r => { if (active) setSource(r) }).catch(e => { if (active) setError(e.message) })
  return () => { active = false }
 }, [orderId, revision])
 // Store policy: each product comes back in whole selling units over its lots.
 const unitProblems = partialUnits((source?.items ?? []).flatMap(item => item.sources.map((_, index) => ({ orderItemId: item.orderItemId, productName: item.productName, conversionToBase: item.conversionToBase, quantity: quantities[`${item.orderItemId}:${index}`] ?? 0 }))), () => undefined)
 const canSubmit = Object.keys(unitProblems).length === 0 && !replacements.some(item => excludedProductIds.has(item.storeProductId)) && Boolean(source && !source.exchangeBlockedReason && source.items.some(item => item.returnableBaseQuantity > 0 && item.sources.some(s => s.returnableBaseQuantity > 0)) && reason.trim() && (!atHome || replacements.length > 0) && Object.values(quantities).some(value => value > 0) && methodReady)
 useEffect(() => { onStateChange({ busy: busy || adding, canSubmit }) }, [busy, adding, canSubmit, onStateChange])
 const searchProducts = async () => {
  setSearchBusy(true); setError('')
  try { const r = await api<{ items: Product[] }>(`/api/catalog/products?search=${encodeURIComponent(search)}&pageSize=20`); setProducts(r.items) }
  catch(e) { setError(e instanceof Error ? e.message : 'Không tải được sản phẩm') }
  finally { setSearchBusy(false) }
 }
 const choose = async (id: string) => {
  if (excludedProductIds.has(id)) return
  const selection = selectionRevision.current
  setProduct(null); setPackagings([]); setPackaging(''); setSearchBusy(true)
  try { const p = await api<Product & { packagings: Packaging[] }>(`/api/catalog/products/${id}`); if (selection !== selectionRevision.current) return; setProduct(p); setPackagings(p.packagings); setPackaging(p.packagings[0]?.id ?? '') }
  catch(e) { setError(e instanceof Error ? e.message : 'Không tải được quy cách') }
  finally { setSearchBusy(false) }
 }
 const addReplacement = async () => {
  if (!product || adding || busy || excludedProductIds.has(product.id)) return
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000000) {
   setReplacementError('Số lượng phải là số nguyên từ 1 đến 100.000.000.'); return
  }
  const selected = packagings.find(item => item.id === packaging)
  if (!selected) return
  const existing = replacements.find(item => item.storeProductId === product.id && item.productPackagingId === packaging)
  const candidate = existing ? replacements.map(item => item === existing ? { ...item, quantity: item.quantity + quantity } : item) : [...replacements, { storeProductId: product.id, productPackagingId: packaging, quantity, name: product.name + ' — ' + (selected.packagingName ?? selected.unitName) }]
  if (candidate.some(item => item.quantity > 100000000)) { setReplacementError('Tổng số lượng của một quy cách không được vượt 100.000.000.'); return }
  const selection = selectionRevision.current
  setAdding(true); setReplacementError('')
  try {
   await exchangesApi.checkReplacements(orderId, candidate.map(({ storeProductId, productPackagingId, quantity }) => ({ storeProductId, productPackagingId, quantity })))
   if (selection !== selectionRevision.current) return
   setReplacements(candidate)
  } catch { setReplacementError('Không thể thêm: kho không đủ hàng thay thế hoặc sản phẩm không còn bán. Vui lòng giảm số lượng hoặc chọn lại sản phẩm.') }
  finally { setAdding(false) }
 }
 const submit = async () => {
  if (!source || busy || adding || source.exchangeBlockedReason) return
  const items: ExchangeRequest['items'] = []
  source.items.forEach(i => i.sources.forEach((s, index) => {
   const q = quantities[`${i.orderItemId}:${index}`] ?? 0
   if (q > 0) items.push({ orderItemId: i.orderItemId, returnedBaseQuantity: q, reasonCode: 'OTHER', deliveryItemLotAllocationId: s.deliveryItemLotAllocationId, originalStockMovementItemId: s.originalStockMovementItemId })
  }))
  if (!items.length || (atHome && !replacements.length) || !reason.trim()) { setError('Chọn hàng thu hồi và nhập lý do đổi; đổi tại nhà cần chọn cả hàng thay thế.'); return }
  if (replacements.some(item => excludedProductIds.has(item.storeProductId))) { setError('Hàng thay thế phải khác sản phẩm đang đem đổi.'); return }
  if (source.items.some(i => i.sources.reduce((sum, _, index) => sum + (quantities[`${i.orderItemId}:${index}`] ?? 0), 0) > i.returnableBaseQuantity)) { setError('Tổng số lượng đổi vượt quá số lượng còn được đổi.'); return }
  setBusy(true); setError('')
  if (!methodReady) { setError('Nhập đủ địa chỉ lấy hàng (số điện thoại hợp lệ) và thông tin hoàn tiền.'); setBusy(false); return }
  const data: Omit<ExchangeRequest, 'requestKey'> = { orderId, reason: reason.trim(), items, replacements: atHome ? replacements.map(({ storeProductId, productPackagingId, quantity: q }) => ({ storeProductId, productPackagingId, quantity: q })) : [],
   ...(atHome ? {
    method, refundMethod,
    pickupAddress: { recipientName: address.recipientName.trim(), recipientPhone: address.recipientPhone.trim().replace(/\s/g, ''), addressLine: address.addressLine.trim(), province: address.province.trim(), district: address.district?.trim() || null, ward: address.ward?.trim() || null },
    refundBank: refundMethod === 'BANK_TRANSFER' ? { bankName: bank.bankName.trim(), accountNumber: bank.accountNumber.trim(), accountHolder: bank.accountHolder.trim() } : null,
   } : {}) }
  const json = JSON.stringify(data)
  const storageKey = `exchange-request:${orderId}`
  try {
   let attempt: { json: string; key: string } | null = null
   try { attempt = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') } catch { /* a new attempt */ }
   if (attempt?.json !== json) attempt = { json, key: crypto.randomUUID() }
   sessionStorage.setItem(storageKey, JSON.stringify(attempt))
   const result = await exchangesApi.create({ ...data, requestKey: attempt!.key })
   sessionStorage.removeItem(storageKey); onCreated(result)
  } catch(e) { setError(policyMessage(e, 'đổi') ?? (e instanceof Error ? e.message : 'Không tạo được yêu cầu đổi hàng')) }
  finally { setBusy(false) }
 }
 return <form id={formId} className="space-y-5 text-on-surface" onSubmit={event => { event.preventDefault(); void submit() }}>
  {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  {!source ? error ? <button type="button" className={exchangeSecondary} onClick={() => { setError(''); setRevision(revision + 1) }}>Tải lại điều kiện đổi hàng</button> : <p role="status" className="py-6 text-sm text-on-surface-variant">Đang tải điều kiện đổi hàng...</p> : source.exchangeBlockedReason || !source.items.some(item => item.returnableBaseQuantity > 0 && item.sources.some(s => s.returnableBaseQuantity > 0)) ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{source.exchangeBlockedReason || 'Đơn hàng không còn số lượng đủ điều kiện đổi.'}</p> : <>
   <section className={exchangeSection}>
    <div><h2 className="font-semibold">Hàng thu hồi từ {source.orderNumber}</h2><p className="mt-1 text-xs text-on-surface-variant">Chính sách cửa hàng: đổi trong {RETURN_WINDOW_DAYS} ngày kể từ ngày khách nhận hàng, nguyên quy cách bán (tổng mỗi sản phẩm là bội của quy cách).</p>{Object.values(unitProblems).map(m => <p key={m} role="alert" data-testid="exchange-unit-problem" className="mt-1 text-sm font-medium text-rose-700">{m}</p>)}<p className="mt-1 text-sm text-on-surface-variant">Nhập số lượng theo đơn vị cơ sở. Hàng đã trả hoặc đang xử lý trả/đổi đã được trừ khỏi số còn lại.</p></div>
    {source.items.map(item => <fieldset key={item.orderItemId} disabled={busy || adding} className="space-y-3 rounded-lg border border-outline-variant p-4">
     <legend className="px-2 text-sm font-semibold">{item.productName}</legend>
     {dayText(item.returnDeadline) && <p className="text-xs text-on-surface-variant">{item.returnableBaseQuantity > 0 ? 'Đổi đến hết ngày' : 'Hết hạn đổi ngày'} {dayText(item.returnDeadline)} · quy cách {item.conversionToBase} đơn vị cơ sở</p>}
     <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-on-surface-variant"><span>Đã mua: <strong className="text-on-surface">{item.fulfilledBaseQuantity}</strong></span><span>Đã trả/đang trả đổi: {item.alreadyReturnedBaseQuantity}</span><span>Còn được đổi: <strong className="text-primary">{item.returnableBaseQuantity}</strong></span></div>
     {!item.sources.some(source => source.returnableBaseQuantity > 0) && <p className="text-sm text-on-surface-variant">Không còn số lượng đủ điều kiện đổi.</p>}
     {item.sources.map((source, index) => source.returnableBaseQuantity > 0 && <label key={`${source.inventoryLotId}:${index}`} className="grid items-center gap-2 text-sm sm:grid-cols-[1fr_160px]">
      <span>Lô {source.lotNumber ?? 'không mã'} <span className="text-on-surface-variant">· Tối đa {Math.min(source.returnableBaseQuantity, item.returnableBaseQuantity)}</span></span>
      <input aria-label={`Số lượng đổi ${item.productName}, lô ${source.lotNumber ?? index + 1}`} className={`${input} text-right tabular-nums`} type="number" min="0" max={Math.min(source.returnableBaseQuantity, item.returnableBaseQuantity)} step="1" value={quantities[`${item.orderItemId}:${index}`] ?? 0} onChange={event => changeQuantities({ ...quantities, [`${item.orderItemId}:${index}`]: Math.max(0, Math.floor(Number(event.target.value))) })} />
     </label>)}
    </fieldset>)}
   </section>
   {atHome && (   <section className={exchangeSection}>
    <h2 className="font-semibold">Sản phẩm thay thế</h2>
    <div className="flex gap-2"><input className={input} aria-label="Tên sản phẩm thay thế" placeholder="Tìm tên sản phẩm" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!searchBusy && !busy) void searchProducts() } }} disabled={busy || adding} /><button type="button" className={`${exchangeSecondary} shrink-0`} disabled={searchBusy || busy || adding} onClick={searchProducts}><Search size={16} aria-hidden="true" /> Tìm kiếm</button></div>
    <label className="block space-y-1.5 text-sm font-medium">Sản phẩm<Select aria-label="Sản phẩm thay thế" className={input} value={product && !excludedProductIds.has(product.id) ? product.id : ''} disabled={searchBusy || busy || adding} onChange={event => { if (event.target.value) void choose(event.target.value) }}><option value="">Chọn sản phẩm</option>{products.filter(product => !excludedProductIds.has(product.id)).map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</Select></label>
    <p className="text-xs text-on-surface-variant">Hàng thay thế phải khác sản phẩm đang chọn đem đổi, kể cả quy cách khác.</p>
    {product && !excludedProductIds.has(product.id) && <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
     <label className="space-y-1.5 text-sm font-medium">Quy cách<Select aria-label="Quy cách thay thế" className={input} value={packaging} onChange={event => setPackaging(event.target.value)} disabled={busy || adding}>{packagings.map(packaging => <option key={packaging.id} value={packaging.id}>{packaging.packagingName ?? packaging.unitName} ({packaging.conversionToBase} đơn vị cơ sở)</option>)}</Select></label>
     <label className="space-y-1.5 text-sm font-medium">Số lượng<input className={input} type="number" min="1" step="1" value={quantity} disabled={busy || adding} onChange={event => setQuantity(Number(event.target.value))} /></label>
     <button type="button" className={exchangeSecondary} disabled={busy || adding || !packaging} onClick={() => void addReplacement()}><Plus size={16} aria-hidden="true" /> {adding ? 'Đang kiểm tra...' : 'Thêm'}</button>
    </div>}
   {replacementError && <p role="alert" className="text-sm text-rose-700">{replacementError}</p>}
    {replacements.length > 0 ? <div className="overflow-x-auto rounded-lg border border-outline-variant"><table className="w-full text-left text-sm"><thead className="bg-surface-container-low text-on-surface-variant"><tr><th className="px-3 py-2 font-medium">Sản phẩm / Quy cách</th><th className="px-3 py-2 text-right font-medium">Số lượng</th><th className="px-3 py-2 text-right font-medium">Thao tác</th></tr></thead><tbody className="divide-y divide-outline-variant">{replacements.map((item, index) => <tr key={`${item.storeProductId}:${item.productPackagingId}`}><td className="px-3 py-3">{item.name}</td><td className="px-3 py-3 text-right tabular-nums">{item.quantity}</td><td className="px-3 py-3 text-right"><button type="button" aria-label={`Bỏ ${item.name}`} disabled={busy || adding} onClick={() => setReplacements(replacements.filter((_, position) => position !== index))} className="inline-flex items-center gap-1.5 text-rose-700 hover:underline disabled:opacity-50"><Trash2 size={15} aria-hidden="true" /> Bỏ dòng</button></td></tr>)}</tbody></table></div> : <p className="rounded-lg bg-surface-container-low p-3 text-sm text-on-surface-variant">Chưa chọn sản phẩm thay thế.</p>}
   </section>)}
   <section className={exchangeSection}>
    <label className="block space-y-1.5 text-sm font-medium">Lý do đổi hàng<textarea className={input} required aria-invalid={reasonTouched && !reason.trim()} aria-describedby={reasonTouched && !reason.trim() ? `${formId}-reason-error` : undefined} maxLength={1000} rows={3} value={reason} disabled={busy || adding} onChange={event => setReason(event.target.value)} onBlur={() => setReasonTouched(true)} placeholder="Mô tả lý do khách hàng muốn đổi sản phẩm" /></label>
    {reasonTouched && !reason.trim() && <p id={`${formId}-reason-error`} role="alert" className="text-sm text-rose-700">Vui lòng nhập lý do đổi hàng.</p>}
    <p className="text-sm text-on-surface-variant">Tại quầy: tạo yêu cầu, kiểm tra hàng cũ rồi mới chọn sản phẩm đổi. Phần thu thêm hoặc hoàn khách được ghi nhận riêng sau đó.</p>
   </section>
   <section className={exchangeSection} aria-label="Cách đổi hàng">
    <h2 className="font-semibold">Cách đổi hàng</h2>
    <div className="flex flex-wrap gap-4 text-sm">{(Object.keys(exchangeMethod) as ExchangeMethod[]).map(value => <label key={value} className="inline-flex items-center gap-2"><input type="radio" name={`${formId}-method`} value={value} checked={method === value} disabled={busy || adding} onChange={() => setMethod(value)} />{exchangeMethod[value]}</label>)}</div>
    {atHome ? <>
     <p className="text-sm text-on-surface-variant">Tài xế đến lấy hàng cũ tại địa chỉ dưới đây; cửa hàng kiểm tra rồi giao hàng mới tới cùng địa chỉ. Chỉ áp dụng cho khách có tài khoản.</p>
     <div className="grid gap-3 sm:grid-cols-2">
      {([['recipientName', 'Người giao hàng đổi *', 150], ['recipientPhone', 'Số điện thoại *', 20], ['addressLine', 'Số nhà, đường, ấp *', 500], ['province', 'Tỉnh/thành phố *', 150], ['district', 'Quận/huyện', 150], ['ward', 'Phường/xã', 150]] as const).map(([key, label, max]) =>
       <label key={key} className="block space-y-1.5 text-sm font-medium">{label}<input aria-label={label.replace(' *', '')} className={input} maxLength={max} disabled={busy || adding} value={address[key] ?? ''} onChange={event => setAddress(prev => ({ ...prev, [key]: event.target.value }))} /></label>)}
     </div>
     <label className="block space-y-1.5 text-sm font-medium">Nếu cửa hàng phải hoàn tiền<Select aria-label="Cách hoàn tiền" className={input} value={refundMethod} disabled={busy || adding} onChange={event => setRefundMethod(event.target.value as ExchangeRefundMethod)}>{(Object.keys(exchangeRefundMethod) as ExchangeRefundMethod[]).map(value => <option key={value} value={value}>{exchangeRefundMethod[value]}</option>)}</Select></label>
     {refundMethod === 'BANK_TRANSFER' && <div className="grid gap-3 sm:grid-cols-3">
      <label className="block space-y-1.5 text-sm font-medium">Ngân hàng<input aria-label="Ngân hàng" className={input} maxLength={100} disabled={busy || adding} value={bank.bankName} onChange={event => setBank({ ...bank, bankName: event.target.value })} /></label>
      <label className="block space-y-1.5 text-sm font-medium">Số tài khoản<input aria-label="Số tài khoản" className={input} inputMode="numeric" maxLength={30} disabled={busy || adding} value={bank.accountNumber} onChange={event => setBank({ ...bank, accountNumber: event.target.value.replace(/\D/g, '') })} /></label>
      <label className="block space-y-1.5 text-sm font-medium">Chủ tài khoản<input aria-label="Chủ tài khoản" className={input} maxLength={150} disabled={busy || adding} value={bank.accountHolder} onChange={event => setBank({ ...bank, accountHolder: event.target.value })} /></label>
     </div>}
     <p className="text-sm text-on-surface-variant">Nếu hàng mới đắt hơn, khách thanh toán phần chênh lệch qua payOS trong đơn thay thế.</p>
    </> : <p className="text-sm text-on-surface-variant">Khách mang hàng đến cửa hàng; cửa hàng kiểm tra và giao hàng mới tại quầy.</p>}
   </section>
  </>}
 </form>
}
