import { counterSalesApi, type CounterSaleProductResponse } from '@/api/counterSalesApi'
import PackagingStockOptions from './PackagingStockOptions'
import { useState, useEffect, useRef } from 'react'
import Modal from '@/components/ui/Modal'
import { packagingLabel } from '@/utils/packaging'
import type { CartItem } from './orderDraft'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import ServerPagination from '@/components/ui/ServerPagination'
import { catalogApi, flattenCatalogCategories } from '@/api/catalogApi'
import type { CatalogProduct, CatalogCategory, CatalogProductDetail, CatalogPackaging } from '@/api/types'
import { formatVnd } from '@/utils/money'
import { useToast } from '@/context/ToastContext'
import ProductThumb from '@/components/ui/ProductThumb'
import './counter-sales.css'

const COUNTER_PRODUCT_PAGE_SIZE = 8

interface ProductSearchPanelProps {
  onPendingChange: (pending: boolean) => void
  onAddToCart: (item: CartItem) => void
}

export default function ProductSearchPanel({ onAddToCart, onPendingChange }: ProductSearchPanelProps) {
  const pending = useRef(false)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => () => { pending.current = false }, [])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [categoryId, setCategoryId] = useState<string>('')
  const [categories, setCategories] = useState<CatalogCategory[]>([])

  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [loading, setLoading] = useState(false)
  const [catsLoading, setCatsLoading] = useState(false)
  const { showToast } = useToast()
  // Product whose selling packaging the staff must pick (bao, hộp, chai…): price and quantity always belong to a packaging.
  const [choosing, setChoosing] = useState<CounterSaleProductResponse | null>(null)

  useEffect(() => {
    const fetchCats = async () => {
      setCatsLoading(true)
      try {
        const res = await catalogApi.getCategories()
        setCategories(flattenCatalogCategories(res))
      } catch (err) {
        console.warn("Lỗi tải danh mục:", err)
      } finally {
        setCatsLoading(false)
      }
    }
    fetchCats()
  }, [])

  useEffect(() => {
    let active = true
    const fetchProducts = async () => {
      setLoading(true)
      setLoadFailed(false)
      try {
        const params = { search, page, pageSize: COUNTER_PRODUCT_PAGE_SIZE, categoryId: categoryId || undefined }


        const res = await catalogApi.getProducts(params)
        if (!active) return
        if (page > Math.max(1, res.totalPages)) { setPage(Math.max(1, res.totalPages)); return }
        setProducts(res.items)
        setTotalCount(res.totalCount); setTotalPages(Math.max(1, res.totalPages))
      } catch {
        if (active) { setProducts([]); setTotalCount(0); setTotalPages(1); setLoadFailed(true) }
      } finally {
        if (active) setLoading(false)
      }
    }
    const timer = setTimeout(fetchProducts, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [search, categoryId, page, retry])

  const handleSelectProduct = async (product: CatalogProduct) => {
    if (pending.current) return
    pending.current = true
    setPendingId(product.id)
    onPendingChange(true)
    try {
      const response = await counterSalesApi.getProduct(product.id)
      const detail = response.product
      if (!pending.current) return
      if (!detail.packagings || detail.packagings.length === 0) {
        showToast('Sản phẩm chưa có quy cách bán', 'warning')
        return
      }

      const priced = detail.packagings.filter(p => p.price !== null)
      if (priced.length === 0) {
        showToast('Sản phẩm chưa có giá bán lẻ nên chưa bán được', 'warning')
        return
      }
      if (detail.packagings.length === 1) addPackaging(detail, priced[0])
      else setChoosing(response)
    } catch {
      if (pending.current) showToast('Không tải được quy cách và tồn kho của sản phẩm. Vui lòng thử lại.', 'error')
    } finally {
      if (pending.current) {
        pending.current = false
        setPendingId(null)
        onPendingChange(false)
      }
    }
  }

  const addPackaging = (detail: CatalogProductDetail, pack: CatalogPackaging) => {
    onAddToCart({
      product: detail,
      packagingId: pack.id,
      packagingName: packagingLabel(pack),
      conversionToBase: pack.conversionToBase,
      quantity: 1,
      price: pack.price ?? 0,
    })
    setChoosing(null)
    showToast(`Đã thêm ${detail.name} · ${packagingLabel(pack)}`, 'success')
  }

  return (
    <div className="agrisage-counter-catalog flex flex-col h-full">
      <ListToolbar search={{ value: search, onChange: value => { setSearch(value); setPage(1) }, placeholder: 'Tìm theo tên hoặc mã sản phẩm...' }} onClear={() => { setSearch(''); setCategoryId(''); setPage(1) }}>
        <FilterSelect label="Lọc danh mục" disabled={catsLoading} value={categoryId} onChange={value => { setCategoryId(value); setPage(1) }} options={[{ value: '', label: 'Mọi danh mục' }, ...categories.map(category => ({ value: category.id, label: category.name }))]} />
      </ListToolbar>

      <div className="flex-1 p-4">
        {loading ? (
          <div className="pos-products grid gap-3">
            {Array.from({ length: COUNTER_PRODUCT_PAGE_SIZE }, (_, i) => (
              <div key={i} className="animate-pulse bg-surface-container border border-outline-variant/30 rounded-xl h-[260px]"></div>
            ))}
          </div>
        ) : loadFailed ? (
          <div role="alert" className="py-6 text-center">
            Không tải được danh sách sản phẩm.
            <button type="button" className="ml-2 min-h-10 font-semibold text-primary" onClick={() => setRetry(n => n + 1)}>Thử lại</button>
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-on-surface-variant/70 space-y-3">
            <span className="material-symbols-outlined text-5xl opacity-20">search_off</span>
            <p className="font-medium">Không tìm thấy sản phẩm</p>
          </div>
        ) : (
          <div className="pos-products grid gap-3">
            {products.map(p => (
              <button
                key={p.id}
                type="button"
                aria-busy={pendingId === p.id}
                disabled={pendingId !== null}
                className="agrisage-counter-product text-left focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-wait min-h-[260px] border border-outline-variant/50 rounded-xl p-3 cursor-pointer hover:border-primary/60 hover:shadow-md transition-all duration-200 flex flex-col group overflow-hidden relative"
                onClick={() => handleSelectProduct(p)}
              >
                <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-primary/5 to-transparent rounded-bl-full -z-10 transition-transform group-hover:scale-125"></div>
                <ProductThumb src={p.imageUrl} alt={p.name} className="agrisage-counter-product-image w-full rounded-lg mb-2 border border-outline-variant/30" iconSize={28} />
                <div title={p.name} className="min-h-15 font-semibold text-sm leading-5 mb-1 text-on-surface line-clamp-3 group-hover:text-primary transition-colors">{p.name}</div>
                <div title={p.sku} className="text-xs text-on-surface-variant mb-2 font-mono truncate">{p.sku}</div>
                <div className="mt-auto font-bold text-primary text-base tabular-nums break-words">
                  {pendingId === p.id && <span role="status" className="block text-xs">Đang tải…</span>}
                  {p.fromPrice ? formatVnd(p.fromPrice) : <span className="text-on-surface-variant font-medium text-xs">Chưa có giá</span>}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <ServerPagination page={page} pageSize={COUNTER_PRODUCT_PAGE_SIZE} totalCount={totalCount} totalPages={totalPages} unitLabel="sản phẩm" onPageChange={setPage} />
      <Modal open={choosing !== null} onClose={() => setChoosing(null)} title="Chọn quy cách bán">
        {choosing && <PackagingStockOptions key={choosing.product.id} product={choosing.product} stock={choosing.stock} onSelect={pack => addPackaging(choosing.product, pack)} />}
      </Modal>
    </div>
  )
}
