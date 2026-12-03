import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import ServerPagination from '@/components/ui/ServerPagination'
import ListToolbar from '@/components/ui/ListToolbar'
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Layers, RefreshCw } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { describeError, saveBlob } from '@/api/client';
import { stockApi, type StockCard, type StockLot } from '@/api/stockApi';
import FilterSelect from '@/components/ui/FilterSelect'
import DateInput from '@/components/ui/DateInput'
import { reportInputClass } from '@/features/agent/reports/reportFilters'
import EmptyTableRow from '@/components/ui/EmptyTableRow'

import { formatVnd } from '@/utils/money';
import { formatDateTime, formatQty, formatQtyUnit, monthStartInput, rangeDays, todayInput, unitLabel } from '@/utils/units';
import ProductPicker, { type PickedProduct } from './ProductPicker';
import { MOVEMENT_TYPE_BADGE_CLASS, MOVEMENT_TYPE_LABEL, movementReasonLabel } from './stockLabels';
import StockMovementDetail from './StockMovementDetail'
import StockMovementReferenceLink from './StockMovementReferenceLink'
import StockHistorySummary from './StockHistorySummary'

const MAX_DAYS = 366

export default function StockCardPage({ navigation }: { navigation: ReactNode }) {
  const { showToast } = useToast()
  const [params, setParams] = useSearchParams()

  const productId = params.get('storeProductId')
  const [product, setProduct] = useState<PickedProduct | null>(null)
  const lotId = params.get('inventoryLotId') ?? ''
  const [lots, setLots] = useState<StockLot[]>([])
  const [lotSearch, setLotSearch] = useState('')
  const lotTerm = useDebouncedValue(lotSearch)
  const [from, setFrom] = useState(monthStartInput())
  const [to, setTo] = useState(todayInput())
  const [card, setCard] = useState<StockCard | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [revision, setRevision] = useState(0)
  useBusinessDataRefresh(() => setRevision(value => value + 1), ['inventory'])

  const days = rangeDays(from, to)
  const rangeProblem = !from || !to ? 'Chọn đủ ngày bắt đầu và ngày kết thúc.' : days <= 0 ? 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' : days > MAX_DAYS ? `Khoảng thời gian tối đa ${MAX_DAYS} ngày.` : null

  const pick = (p: PickedProduct | null) => {
    setPage(1)
    setProduct(p)
    setLots([])
    setLotSearch('')
    setCard(null)
    const next = new URLSearchParams(params)
    next.delete('inventoryLotId')
    if (p) next.set('storeProductId', p.storeProductId)
    else next.delete('storeProductId')
    setParams(next, { replace: true })
  }
  const selectLot = (id: string) => {
    setPage(1)
    const next = new URLSearchParams(params)
    if (id) next.set('inventoryLotId', id)
    else next.delete('inventoryLotId')
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (!productId) return
    let cancelled = false
    async function loadLots() {
      const result = await stockApi.getLots({ storeProductId: productId!, search: lotTerm || undefined, page: 1, pageSize: 25 })
      const selected = lotId && !result.items.some(lot => lot.id === lotId) ? await stockApi.getLot(lotId) : null
      if (!cancelled) setLots(selected?.storeProductId === productId ? [selected, ...result.items] : result.items)
    }
    void loadLots().catch(error => { if (!cancelled) showToast(describeError(error, 'Không tải được danh sách lô.'), 'error') })
    return () => {
      cancelled = true
    }
  }, [productId, lotId, lotTerm, revision, showToast])

  useEffect(() => {
    if (!productId || rangeProblem) { setCard(null); setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    setCard(null)
    stockApi
      .getStockCard({ storeProductId: productId, inventoryLotId: lotId || undefined, fromDate: from, toDate: to,
        page, pageSize: 10 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        setCard(res)
        setProduct({ storeProductId: res.storeProductId, sku: res.sku, productName: res.productName, baseUnit: res.baseUnit })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setCard(null)
        showToast(describeError(err, 'Không tải được thẻ kho'), 'error')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [productId, lotId, from, to, rangeProblem, showToast, revision, page])

  const inQty = card?.totalInBaseQuantity ?? 0
  const outQty = card?.totalOutBaseQuantity ?? 0
  const exportCard = async () => {
    if (!productId || rangeProblem || exporting) return
    setExporting(true)
    try {
      const { blob, fileName } = await stockApi.exportStockCard({ storeProductId: productId,
        inventoryLotId: lotId || undefined, fromDate: from, toDate: to })
      saveBlob(blob, fileName ?? 'the-kho.xlsx')
    } catch (error) {
      showToast(describeError(error, 'Không xuất được thẻ kho.'), 'error')
    } finally { setExporting(false) }
  }

  const unit = card?.baseUnit ?? product?.baseUnit


  return (
    <div className="flex min-w-0 flex-col gap-space-md">
      <StockHistorySummary label="Số liệu thẻ kho" loading={loading} unit={unitLabel(unit)} metrics={[
        { title: 'Tồn đầu kỳ', value: card?.openingBaseQuantity, note: 'Trước ngày bắt đầu' },
        { title: 'Tổng nhập', value: card?.totalInBaseQuantity, note: 'Toàn kỳ theo bộ lọc' },
        { title: 'Tổng xuất', value: card?.totalOutBaseQuantity, note: 'Toàn kỳ theo bộ lọc' },
        { title: 'Tồn cuối kỳ', value: card?.closingBaseQuantity, note: 'Đến hết ngày kết thúc' },
      ]} />
      {navigation}
      <section aria-label="Tổng hợp thẻ kho" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Tổng hợp thẻ kho</h2>
          <div className="flex flex-wrap items-center gap-2">
            <DateInput id="sc-from" aria-label="Tổng hợp thẻ kho: từ ngày" className={reportInputClass} value={from} max={to || undefined}
              onChange={(event) => { setPage(1); setFrom(event.target.value) }} />
            <span className="text-slate-400">→</span>
            <DateInput id="sc-to" aria-label="Tổng hợp thẻ kho: đến ngày" className={reportInputClass} value={to} min={from || undefined}
              onChange={(event) => { setPage(1); setTo(event.target.value) }} />
            <button type="button" aria-label="Làm mới tổng hợp thẻ kho" onClick={() => setRevision(value => value + 1)} disabled={loading || !productId || !!rangeProblem} className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-600 disabled:opacity-50">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Làm mới
            </button>
          </div>
        </div>
        {card && <p className="text-xs text-slate-500">Kết quả theo bộ lọc: <strong className="font-medium">{card.totalCount ?? card.lines.length} dòng phát sinh</strong></p>}
        <p className="text-xs text-slate-500">{productId ? 'Số liệu của sản phẩm và lô đã chọn trong kỳ, gồm tất cả các trang. Tồn đầu kỳ + tổng nhập − tổng xuất = tồn cuối kỳ.' : 'Chọn sản phẩm bên dưới để xem tổng hợp và chi tiết thẻ kho.'}</p>
        {rangeProblem && <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">{rangeProblem}</p>}
      </section>

      <ListToolbar onClear={() => { pick(null); setFrom(monthStartInput()); setTo(todayInput()) }}
        actions={<button type="button" onClick={() => void exportCard()} disabled={!card || loading || exporting || !!rangeProblem}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-primary disabled:opacity-50">
          <Download size={16} />{exporting ? 'Đang xuất…' : 'Xuất Excel'}
        </button>}>
        <ProductPicker label="Sản phẩm" value={product?.storeProductId === productId ? product : null} onChange={pick} pendingLabel={productId && !product ? 'Đang tải sản phẩm...' : null} />
        {productId && <input type="search" aria-label="Tìm số lô" placeholder="Tìm số lô…" className={reportInputClass}
          value={lotSearch} onChange={event => setLotSearch(event.target.value)} />}
        <div>
          <FilterSelect
            label="Lô hàng"
            value={lotId}
            onChange={selectLot}
            className="relative min-w-[180px]"
            options={[
              { value: '', label: 'Tất cả các lô' },
              ...lots.map((l) => ({ value: l.id, label: l.lotNumber ?? 'Không có số lô' })),
            ]}
          />
        </div>
      </ListToolbar>

      {!productId ? (
        <div className="rounded-xl bg-surface-container-lowest border border-outline-variant shadow-sm py-16 flex flex-col items-center text-center gap-2">
          <Layers size={36} className="text-outline" />
          <p className="font-semibold text-on-surface">Chọn một sản phẩm để xem thẻ kho</p>
          <p className="text-sm text-on-surface-variant max-w-md">
            Thẻ kho liệt kê từng phiếu kho đã ghi sổ của sản phẩm trong khoảng ngày bạn chọn. Cũng có thể mở từ danh sách lô ở trang{' '}
            <Link to="/agent/inventory" className="text-emerald-700 font-medium hover:underline">
              Tồn kho
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
                  <tr>
                    <th className="py-3 px-4 font-medium">Thời điểm</th>
                    <th className="py-3 px-3 font-medium">Phiếu kho</th>
                    <th className="py-3 px-3 font-medium">Loại</th>
                    <th className="py-3 px-3 font-medium">Chứng từ gốc</th>
                    <th className="py-3 px-3 font-medium">Lô</th>
                    <th className="py-3 px-3 font-medium text-right">Nhập</th>
                    <th className="py-3 px-3 font-medium text-right">Xuất</th>
                    <th className="py-3 px-3 font-medium text-right">Tồn</th>
                    <th className="py-3 px-4 font-medium text-right">Giá vốn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50 text-sm">
                  {card ? (
                    <tr className="bg-slate-50 text-slate-600">
                      <td className="py-2.5 px-4" colSpan={7}>
                        Tồn đầu kỳ (trước {from.split('-').reverse().join('/')})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatQtyUnit(card.openingBaseQuantity, card.baseUnit)}</td>
                      <td />
                    </tr>
                  ) : null}
                  {loading && !card ? (
                    <EmptyTableRow colSpan={9} message="Đang tải thẻ kho..." className="text-slate-500 animate-pulse" />
                  ) : card && card.lines.length === 0 ? (
                    <EmptyTableRow colSpan={9} message="Không có phát sinh trong khoảng ngày này." />
                  ) : (
                    (card?.lines ?? []).map((l, i) => (
                      <tr key={`${l.movementId}-${i}`} className="hover:bg-surface-container-low transition-colors">
                        <td className="py-2.5 px-4 whitespace-nowrap">{formatDateTime(l.postedAt)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs"><button type="button" className="font-medium text-primary hover:underline" onClick={() => setDetailId(l.movementId)}>{l.movementNumber}</button></td>
                        <td className="py-2.5 px-3">
                          <span className={`text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide whitespace-nowrap ${MOVEMENT_TYPE_BADGE_CLASS[l.movementType] ?? 'bg-slate-100 text-slate-700'}`}>
                            {MOVEMENT_TYPE_LABEL[l.movementType] ?? l.movementType}
                          </span>
                          {l.reasonCode && <p className="mt-1 text-xs text-on-surface-variant">{movementReasonLabel(l.reasonCode)}</p>}
                        </td>
                        <td className="py-2.5 px-3"><StockMovementReferenceLink reference={l.reference} onMovement={setDetailId} /></td>
                        <td className="py-2.5 px-3 font-mono text-xs">{l.lotNumber ?? '-'}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">{l.inBaseQuantity ? `+${formatQty(l.inBaseQuantity)}` : ''}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">{l.outBaseQuantity ? `-${formatQty(l.outBaseQuantity)}` : ''}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatQty(l.balanceBaseQuantity)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">{formatVnd(l.unitCost)}</td>
                      </tr>
                    ))
                  )}
                  {card ? (
                    <tr className="bg-slate-50 font-semibold">
                      <td className="py-2.5 px-4" colSpan={5}>
                        Cộng phát sinh / tồn cuối kỳ
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">+{formatQty(inQty)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">-{formatQty(outQty)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatQtyUnit(card.closingBaseQuantity, card.baseUnit)}</td>
                      <td />
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          <ServerPagination page={page} pageSize={10} totalCount={card?.totalCount ?? card?.lines.length ?? 0}
            totalPages={card?.totalPages ?? 1} onPageChange={setPage} unitLabel="dòng phát sinh" />
          </div>
        </>
      )}
      {detailId && <StockMovementDetail id={detailId} onClose={() => setDetailId(null)} onMovement={setDetailId} />}
    </div>
  )
}
