import { useState } from 'react'
import { api } from '@/api/client'
import type { Exchange, ExchangeRequest } from '@/api/exchangesApi'
import Select from '@/components/ui/Select'
import { formatVnd } from '@/utils/money'
import { exchangeField, exchangeSecondary } from './exchangeStyles'

type Packaging = { id: string; packagingName: string | null; unitName: string; price: number | null; availableQuantity?: number }
type Product = { id: string; name: string; packagings: Packaging[] }
export default function CounterReplacementPicker({ exchange, busy, save }: {
  exchange: Exchange; busy: boolean; save: (lines: ExchangeRequest['replacements']) => Promise<boolean>
}) {
  const [search, setSearch] = useState('')
  const [products, setProducts] = useState<{ id: string; name: string }[]>([])
  const [product, setProduct] = useState<Product | null>(null)
  const [packagingId, setPackagingId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const selected = product?.packagings.find(p => p.id === packagingId)
  const selectedOld = new Set(exchange.return.items.map(i => i.orderItemId))
  const excluded = new Set(exchange.originalItems.filter(i => selectedOld.has(i.orderItemId)).map(i => i.storeProductId))
  const lines = exchange.replacements.map(({ storeProductId, productPackagingId, quantity }) => ({ storeProductId, productPackagingId, quantity }))
  const find = async () => {
    setLoading(true); setError('')
    try { setProducts((await api<{ items: { id: string; name: string }[] }>(`/api/catalog/products?search=${encodeURIComponent(search)}&pageSize=30`)).items) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không tìm được sản phẩm.') }
    finally { setLoading(false) }
  }
  const choose = async (id: string) => {
    setLoading(true); setError(''); setProduct(null)
    try {
      const detail = await api<Product>(`/api/catalog/products/${id}`)
      setProduct(detail); setPackagingId(detail.packagings.find(p => p.price != null)?.id ?? ''); setQuantity(1)
    } catch (e) { setError(e instanceof Error ? e.message : 'Không tải được quy cách.') }
    finally { setLoading(false) }
  }
  const add = async () => {
    if (!product || !selected || !Number.isSafeInteger(quantity) || quantity <= 0) { setError('Nhập số lượng nguyên lớn hơn 0.'); return }
    const existing = lines.find(l => l.storeProductId === product.id && l.productPackagingId === selected.id)
    const total = (existing?.quantity ?? 0) + quantity
    if (selected.availableQuantity != null && total > selected.availableQuantity) { setError(`Chỉ còn ${selected.availableQuantity} ${selected.packagingName ?? selected.unitName} có thể đổi.`); return }
    const next = existing ? lines.map(l => l === existing ? { ...l, quantity: total } : l)
      : [...lines, { storeProductId: product.id, productPackagingId: selected.id, quantity }]
    if (await save(next)) { setQuantity(1); setError('') }
  }
  return <fieldset disabled={busy || loading} className="space-y-4" aria-label="Chọn sản phẩm đổi">
    <p className="text-sm text-on-surface-variant">Hàng cũ đã kiểm tra. Chọn hàng mới; hệ thống kiểm tra tồn trước khi thêm.</p>
    <div className="flex gap-2"><input aria-label="Tìm hàng mới" className={exchangeField} value={search} onChange={e => setSearch(e.target.value)} placeholder="Tên sản phẩm mới..." /><button type="button" className={exchangeSecondary} onClick={() => void find()}>Tìm kiếm</button></div>
    <Select aria-label="Sản phẩm đổi mới" className={exchangeField} value={product?.id ?? ''} onChange={e => { if (e.target.value) void choose(e.target.value); else setProduct(null) }}><option value="">Chọn sản phẩm</option>{products.filter(p => !excluded.has(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
    {product && <div className="grid gap-3 sm:grid-cols-[1fr_120px_auto]">
      <Select aria-label="Quy cách hàng mới" className={exchangeField} value={packagingId} onChange={e => { setPackagingId(e.target.value); setQuantity(1) }}>{product.packagings.filter(p => p.price != null).map(p => <option key={p.id} value={p.id}>{p.packagingName ?? p.unitName} · {formatVnd(p.price!)}{p.availableQuantity != null ? ` · còn ${p.availableQuantity}` : ''}</option>)}</Select>
      <input aria-label="Số lượng hàng mới" className={exchangeField} type="number" min="1" max={selected?.availableQuantity} step="1" value={quantity} onChange={e => setQuantity(Number(e.target.value))} />
      <button type="button" className={exchangeSecondary} disabled={!selected || selected.availableQuantity === 0} onClick={() => void add()}>Thêm</button>
    </div>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {exchange.replacements.map(line => <div key={line.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span>{line.productName} · {line.packagingName} × {line.quantity} · {formatVnd(line.lineTotal)}</span><button type="button" className="text-rose-700" onClick={() => void save(lines.filter(l => l.storeProductId !== line.storeProductId || l.productPackagingId !== line.productPackagingId))}>Bỏ dòng</button></div>)}
  </fieldset>
}
