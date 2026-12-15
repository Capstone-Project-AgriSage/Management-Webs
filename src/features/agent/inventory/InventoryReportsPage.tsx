import { usePagination } from '@/hooks/usePagination'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import Pagination from '@/components/ui/Pagination'
import ListToolbar from '@/components/ui/ListToolbar'
import { Link } from 'react-router-dom'
import { replenishmentApi } from '@/api/replenishmentApi'
import SectionTabs from '@/components/ui/SectionTabs'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useEffect, useRef, useState } from 'react';

import KpiCard from '@/components/ui/KpiCard'
import { useToast } from '@/context/ToastContext';
import { describeError } from '@/api/client';
import { catalogApi } from '@/api/catalogApi';
import type { CatalogCategory } from '@/api/types'
import { inventoryReportsApi, type InventoryMovementAmount, type InventoryMovementReport, type InventoryValuationReport } from '@/api/inventoryReportsApi';
import FilterSelect from '@/components/ui/FilterSelect'
import DateFilter from '@/components/ui/DateFilter'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import type { DisplayPackaging } from '@/utils/quantityDisplay'
import { stockPhysical } from './stockDisplay'

import { formatVnd, formatUnitCost } from '@/utils/money';
import { monthStartInput, rangeDays, todayInput, unitLabel } from '@/utils/units';

type Tab = 'movement' | 'valuation'

const MAX_DAYS = 366
const flattenCategories = (rows: CatalogCategory[]): CatalogCategory[] => rows.flatMap(row => [row, ...flattenCategories(row.children ?? [])])

/** Quantity over value, signed the way the report returns them (sales and write-offs are negative). */
// An incomplete aggregate must not turn into a zero balance or crash the report.
function formatTotal(value: number | undefined | null) {
  return value != null && Number.isFinite(value) ? formatVnd(value) : '—'
}

function Amount({ amount, baseUnit, packaging }: { amount: InventoryMovementAmount; baseUnit: string; packaging?: DisplayPackaging | null }) {
  if (amount.quantity === 0 && amount.value === 0) return <span className="text-slate-300">-</span>
  return (
    <div className="text-right tabular-nums">
      <div className={amount.quantity < 0 ? 'text-amber-700' : amount.quantity > 0 ? 'text-emerald-700' : ''}>
        <QuantityDisplay value={amount.quantity} baseUnit={baseUnit} packaging={packaging} intent="equivalent" signed />
      </div>
      <div className="text-[11px] text-slate-500 whitespace-nowrap">{formatVnd(amount.value)}</div>
    </div>
  )
}

export default function InventoryReportsPage() {
  const { showToast } = useToast()

  const [tab, setTab] = useState<Tab>('movement')
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [categoryId, setCategoryId] = useState('')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [from, setFrom] = useState(monthStartInput())
  const [to, setTo] = useState(todayInput())

  const [movement, setMovement] = useState<InventoryMovementReport | null>(null)
  const [valuation, setValuation] = useState<InventoryValuationReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [exporting, setExporting] = useState(false)
  const request = useRef(0)
  const [revision, setRevision] = useState(0)
  useRealtimeRefresh(['inventory'], () => setRevision(value => value + 1))

  const days = rangeDays(from, to)
  const rangeProblem =
    tab !== 'movement' ? null : !from || !to ? 'Chọn đủ ngày bắt đầu và ngày kết thúc.' : days <= 0 ? 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' : days > MAX_DAYS ? `Khoảng thời gian tối đa ${MAX_DAYS} ngày.` : null

  useEffect(() => {
    catalogApi
      .getCategories()
      .then(rows => setCategories(flattenCategories(rows)))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    const id = ++request.current
    if (rangeProblem) { setLoading(false); return }
    setLoading(true)
    setLoadError(false)
    const run =
      tab === 'movement'
        ? inventoryReportsApi.getMovement({ fromDate: from, toDate: to, categoryId: categoryId || undefined, search: debouncedSearch.trim() || undefined }).then((r) => {
            if (id === request.current) setMovement(r)
          })
        : inventoryReportsApi.getValuation({ categoryId: categoryId || undefined, search: debouncedSearch.trim() || undefined }).then((r) => {
            if (id === request.current) setValuation(r)
          })
    run
      .catch((err) => {
        if (id === request.current) { setLoadError(true); showToast(describeError(err, 'Không tải được báo cáo'), 'error') }
      })
      .finally(() => {
        if (id === request.current) setLoading(false)
      })
  }, [tab, from, to, categoryId, debouncedSearch, rangeProblem, showToast, revision])

  const movementPages = usePagination(movement?.rows ?? [], 10, [from, to, categoryId, debouncedSearch].join('|'))
  const valuationPages = usePagination(valuation?.rows ?? [], 10, [categoryId, debouncedSearch].join('|'))
  const summaryMetrics = tab === 'movement' ? [
    { title: 'Tồn đầu kỳ', value: movement?.totals.openingValue, money: true },
    { title: 'Nhập kho trong kỳ', value: movement?.totals.stockIn, money: true },
    { title: 'Xuất bán trong kỳ', value: movement?.totals.sale, money: true },
    { title: 'Tồn cuối kỳ', value: movement?.totals.closingValue, money: true },
  ] : [
    { title: 'Giá trị tồn hiện tại', value: valuation?.totals.stockValue, money: true },
    { title: 'Giá trị hàng hết hạn', value: valuation?.totals.expiredValue, money: true },
    { title: 'Sản phẩm trong báo cáo', value: valuation?.rows.length, money: false },
    { title: 'Nhóm danh mục', value: valuation?.byCategory.length, money: false },
  ]

  return (
    <div className="flex min-w-0 flex-col gap-space-md">
      <section aria-label="Tổng hợp báo cáo kho" aria-busy={loading} className="agrisage-summary-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summaryMetrics.map(metric => <KpiCard key={metric.title} title={metric.title} value={loading ? '…' : loadError || rangeProblem || metric.value == null ? '—' : metric.money ? formatVnd(metric.value) : metric.value.toLocaleString('vi-VN')} subtitle={tab === 'movement' ? 'Theo kỳ và danh mục đã chọn' : 'Toàn bộ kết quả theo danh mục đã chọn'} />)}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTabs label="Loại báo cáo kho" active={tab} onChange={setTab}
          items={[{ id: 'movement', label: 'Xuất - nhập - tồn' }, { id: 'valuation', label: 'Định giá kho' }]}
        />
        <div className="flex flex-wrap gap-2 text-sm">
          <Link className="px-3 py-2 border rounded-lg text-emerald-700" to="/agent/inventory?section=alerts">Cảnh Báo Tồn Kho</Link>
          {tab === 'movement' && <button disabled={exporting || !!rangeProblem} className="px-3 py-2 rounded-lg bg-emerald-600 text-white disabled:opacity-50" onClick={async () => {
            setExporting(true)
            try {
              await replenishmentApi.exportMovement({ fromDate: from, toDate: to, categoryId: categoryId || undefined, search: search.trim() || undefined })
              showToast('Đã tải báo cáo Excel.', 'success')
            } catch (err) {
              showToast(describeError(err, 'Không xuất được Excel.'), 'error')
            } finally {
              setExporting(false)
            }
          }}>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>}
        </div>
      </div>

      <ListToolbar search={{ value: search, onChange: setSearch, placeholder: 'Tìm mã hoặc tên sản phẩm...' }} onClear={() => { setSearch(''); setCategoryId(''); setFrom(monthStartInput()); setTo(todayInput()) }}>
{tab === 'movement' ? (
          <>
            <DateFilter id="rp-from" label="Từ ngày" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            <DateFilter id="rp-to" label="Đến ngày" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </>
        ) : null}
<div>
          <FilterSelect
            label="Danh mục sản phẩm"
            value={categoryId}
            onChange={setCategoryId}
            className="relative min-w-[220px]"
            options={[{ value: '', label: 'Tất cả danh mục' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </div>
      </ListToolbar>
      {tab === 'movement' && <p className="text-sm text-slate-600">File Excel gồm báo cáo và trang Hướng dẫn. Số lượng theo đơn vị cơ sở, giá trị bằng đồng (VND), kỳ báo cáo theo ngày/tháng/năm. File xuất toàn bộ kết quả theo bộ lọc, không chỉ trang đang xem.</p>}

      {rangeProblem ? (
        <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">
          {rangeProblem}
        </p>
      ) : null}

      {tab === 'movement' ? (
        <section aria-label="Xuất nhập tồn" className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
                <tr>
                  <th className="py-3 px-4 font-medium">Sản phẩm</th>
                  <th className="py-3 px-3 font-medium text-right">Tồn đầu</th>
                  <th className="py-3 px-3 font-medium text-right">Nhập kho</th>
                  <th className="py-3 px-3 font-medium text-right">Khách trả</th>
                  <th className="py-3 px-3 font-medium text-right">Điều chỉnh +</th>
                  <th className="py-3 px-3 font-medium text-right">Bán</th>
                  <th className="py-3 px-3 font-medium text-right">Điều chỉnh -</th>
                  <th className="py-3 px-3 font-medium text-right">Đảo phiếu</th>
                  <th className="py-3 px-4 font-medium text-right">Tồn cuối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50 text-sm">
                {loading && !movement ? (
                  <EmptyTableRow colSpan={9} message="Đang tải báo cáo..." className="text-slate-500 animate-pulse" />
                ) : !movement || movement.rows.length === 0 ? (
                  <EmptyTableRow colSpan={9} message="Không có dữ liệu trong kỳ này." />
                ) : (
                  <>
                    {movementPages.paginated.map((r) => (
                      <tr key={r.storeProductId} className="hover:bg-surface-container-low transition-colors">
                        <td className="py-2.5 px-4">
                          <div className="font-medium">{r.productName}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {r.sku} · {unitLabel(r.baseUnit)}
                          </div>
                          <PackagingDescription packaging={r.displayPackaging} baseUnit={r.baseUnit} />
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <QuantityDisplay value={r.openingQuantity} baseUnit={r.baseUnit} packaging={r.displayPackaging} intent="equivalent" />
                          <div className="text-[11px] text-slate-500 whitespace-nowrap">{formatVnd(r.openingValue)}</div>
                        </td>
                        <td className="py-2.5 px-3"><Amount amount={r.stockIn} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-3"><Amount amount={r.returnIn} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-3"><Amount amount={r.adjustmentIn} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-3"><Amount amount={r.sale} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-3"><Amount amount={r.adjustmentOut} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-3"><Amount amount={r.reversal} baseUnit={r.baseUnit} packaging={r.displayPackaging} /></td>
                        <td className="py-2.5 px-4 text-right tabular-nums font-semibold">
                          <QuantityDisplay value={r.closingQuantity} baseUnit={r.baseUnit} packaging={r.displayPackaging} intent="equivalent" />
                          <div className="text-[11px] font-normal text-slate-500 whitespace-nowrap">{formatVnd(r.closingValue)}</div>
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 font-semibold">
                      <td className="py-2.5 px-4">Tổng giá trị</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.openingValue)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.stockIn)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.returnIn)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.adjustmentIn)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.sale)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.adjustmentOut)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.reversal)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">{formatTotal(movement.totals?.closingValue)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
          <Pagination {...movementPages} unitLabel="sản phẩm" />
        </section>
      ) : (
        <section aria-label="Định giá kho" className="flex flex-col gap-4">
          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
                  <tr>
                    <th className="py-3 px-4 font-medium">Sản phẩm</th>
                    <th className="py-3 px-3 font-medium">Danh mục</th>
                    <th className="py-3 px-3 font-medium text-right">Tồn</th>
                    <th className="py-3 px-3 font-medium text-right">Giá vốn BQ</th>
                    <th className="py-3 px-3 font-medium text-right">Giá trị tồn</th>
                    <th className="py-3 px-4 font-medium text-right">Trong đó hết hạn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50 text-sm">
                  {loading && !valuation ? (
                    <EmptyTableRow colSpan={6} message="Đang tải báo cáo..." className="text-slate-500 animate-pulse" />
                  ) : !valuation || valuation.rows.length === 0 ? (
                    <EmptyTableRow colSpan={6} message="Không có sản phẩm nào." />
                  ) : (
                    <>
                      {valuationPages.paginated.map((r) => (
                        <tr key={r.storeProductId} className="hover:bg-surface-container-low transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="font-medium">{r.productName}</div>
                            <div className="font-mono text-xs text-slate-500">{r.sku}</div>
                            <PackagingDescription packaging={r.displayPackaging} baseUnit={r.baseUnit} />
                          </td>
                          <td className="py-2.5 px-3">{r.category ?? '-'}</td>
                          <td className="py-2.5 px-3 text-right"><QuantityDisplay value={r.onHandBaseQuantity} baseUnit={r.baseUnit} packaging={r.displayPackaging} intent="physical" physical={stockPhysical(r, 'onHand')} /></td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{r.averageUnitCost === null ? '-' : `${formatUnitCost(r.averageUnitCost)}/${unitLabel(r.baseUnit)}`}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap font-semibold">{formatVnd(r.stockValue)}</td>
                          <td className={`py-2.5 px-4 text-right tabular-nums whitespace-nowrap ${r.expiredValue > 0 ? 'text-rose-600 font-medium' : 'text-slate-400'}`}>{formatVnd(r.expiredValue)}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-semibold">
                        <td className="py-2.5 px-4" colSpan={4}>
                          Tổng cộng
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatTotal(valuation.totals?.stockValue)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">{formatTotal(valuation.totals?.expiredValue)}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          <Pagination {...valuationPages} unitLabel="lô hàng" />
          </div>
        </section>
      )}
    </div>
  )
}
