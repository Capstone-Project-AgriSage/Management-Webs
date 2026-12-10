import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { replenishmentApi, type PlanningView, type ReplenishmentItem } from '@/api/replenishmentApi'
import { catalogApi } from '@/api/catalogApi'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import ServerPagination from '@/components/ui/ServerPagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import KpiCard from '@/components/ui/KpiCard'
import SectionTabs from '@/components/ui/SectionTabs'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { useReportData } from '@/features/agent/reports/useReportData'
import { formatDate, formatQtyUnit, unitLabel } from '@/utils/units'
import PlanningSettingsModal from './PlanningSettingsModal'
import { replenishmentPriorityLabels as priorityLabels } from './replenishmentPriority'
import { vnDateTime } from '@/utils/date'
import ConfirmPurchasePlansModal from './ConfirmPurchasePlansModal'
import { usePermission } from '@/context/PermissionContext'
import { formatVnd } from '@/utils/money'
import { stockPhysical } from './stockDisplay'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import type { QuantityIntent } from '@/utils/quantityDisplay'
import { planningPackaging } from './replenishmentDisplay'
import ReplenishmentDetailModal from './ReplenishmentDetailModal'
import { roundPurchasePrice } from './purchasePrice'
import { pendingPurchasePlansPath } from './inventoryPlanningNavigation'

function PlanningQuantity({ value, row, highlight = false, intent = 'demand' }: { value: number | null; row: ReplenishmentItem; highlight?: boolean; intent?: QuantityIntent }) {
  return <QuantityDisplay value={value} baseUnit={row.baseUnit} intent={intent}
    packaging={intent === 'physical' ? row.displayPackaging : planningPackaging(row)}
    physical={intent === 'physical' ? stockPhysical(row, 'sellable') : null}
    className={`font-semibold ${highlight ? 'text-emerald-600' : ''}`} />
}

const views: { value: PlanningView; label: string }[] = [
  { value: 'suggestions', label: 'Đề xuất nhập' }, { value: 'stockout', label: 'Dự kiến hết hàng' },
  { value: 'forecast', label: 'Dự báo bán' }, { value: 'seasonal', label: 'Theo mùa vụ' },
]
const reasonLabels: Record<string, string> = { OUT_OF_STOCK: 'Hết hàng để bán', LOW_STOCK: 'Dưới ngưỡng tối thiểu',
  LEAD_TIME_RISK: 'Nguy cơ thiếu khi chờ nhập', SEASONAL: 'Mùa vụ', NEEDS_CONFIGURATION: 'Cần cấu hình' }
const dataLabels: Record<string, string> = { SUFFICIENT: 'Đủ dữ liệu', INSUFFICIENT_HISTORY: 'Chưa đủ lịch sử', NO_DEMAND: 'Nhu cầu ròng bằng 0' }
const priorityClass = { HIGH: 'bg-rose-100 text-rose-700', MEDIUM: 'bg-amber-100 text-amber-800', LOW: 'bg-slate-100 text-slate-600' }

export default function ReplenishmentPage() {
  const { has } = usePermission()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const view = views.some(v => v.value === params.get('tab')) ? params.get('tab') as PlanningView : 'suggestions'
  const [search, setSearch] = useState(() => params.get('search') ?? '')
  const term = useDebouncedValue(search)
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [reason, setReason] = useState('')
  const [dataStatus, setDataStatus] = useState('')
  const [history, setHistory] = useState('90')
  const [horizon, setHorizon] = useState('30')
  const [sortBy, setSortBy] = useState('priority')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ReplenishmentItem | null>(null)
  const [settings, setSettings] = useState<string | null>(null)
  const [planItems, setPlanItems] = useState<ReplenishmentItem[] | null>(null)
  const [checked, setChecked] = useState<Record<string, ReplenishmentItem>>({})
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([])
  useEffect(() => {
    let active = true
    catalogApi.getCategories().then(rows => {
      const flatten = (items: typeof rows): { value: string; label: string }[] => items.flatMap(c => [{ value: c.id, label: c.name }, ...flatten(c.children ?? [])])
      if (active) setCategories(flatten(rows))
    }).catch(() => {})
    return () => { active = false }
  }, [])
  const load = useCallback(async (signal: AbortSignal) => {
    const result = await replenishmentApi.list(view, {
    search: term.trim() || undefined, categoryId: category || undefined, priority: priority || undefined,
    reason: reason || undefined, dataStatus: dataStatus || undefined, historyDays: Number(history),
    horizonDays: Number(horizon), page, pageSize: 10, sortBy,
    }, signal)
    const lastPage = Math.max(1, result.totalPages)
    // A configuration or realtime change may remove the last row of the current page.
    if (!signal.aborted && page > lastPage) setPage(lastPage)
    return result
  }, [view, term, category, priority, reason, dataStatus, history, horizon, page, sortBy])
  const { data, loading, error, refresh } = useReportData(load)
  useRealtimeRefresh(['inventory', 'orders'], refresh)
  const filter = (setter: (value: string) => void) => (value: string) => { setter(value); setPage(1); setSelected(null) }
  const cards = data?.summary
  const showTarget = view === 'suggestions' || view === 'seasonal'
  const canSelect = view === 'suggestions' && has('GOODS_RECEIPTS.CREATE')
  const eligible = (row: ReplenishmentItem) => !!row.purchasePackagingId && (row.suggestedPurchaseQuantity ?? 0) > 0
  const eligibleRows = (data?.items ?? []).filter(eligible)
  const checkedRows = Object.values(checked)
  const allChecked = eligibleRows.length > 0 && eligibleRows.every(row => !!checked[row.storeProductId])
  const estimatedSelection = checkedRows.every(row => row.estimatedPurchaseUnitCost != null)
    ? checkedRows.reduce((sum, row) => sum + roundPurchasePrice(row.estimatedPurchaseUnitCost ?? 0) * (row.suggestedPurchaseQuantity ?? 0), 0) : null
  const colSpan = (showTarget ? 10 : 9) + (canSelect ? 1 : 0)

  function toggleRows(rows: ReplenishmentItem[], remove: boolean) {
    setChecked(previous => {
      const next = { ...previous }
      for (const row of rows) {
        if (remove) delete next[row.storeProductId]
        else if (Object.keys(next).length < 100) next[row.storeProductId] = row
      }
      return next
    })
  }
  return <div className="flex min-w-0 flex-col gap-space-md">
    <section className="agrisage-summary-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" aria-label="Tổng hợp kế hoạch theo bộ lọc">
      <KpiCard title="Sản phẩm theo bộ lọc" value={cards?.totalProducts ?? '—'} subtitle="Toàn bộ kết quả, không chỉ trang hiện tại" />
      <KpiCard title="Hết hàng để bán" value={cards?.outOfStock ?? '—'} subtitle="Không còn lượng hợp lệ chưa giữ cho đơn" />
      <KpiCard title="Ưu tiên cao" value={cards?.highPriority ?? '—'} subtitle="Cần xem xét đặt nhập sớm" />
      <KpiCard title="Chưa đủ lịch sử" value={cards?.insufficientHistory ?? '—'} subtitle="Có thể dùng mức tồn cấu hình" />
    </section>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <SectionTabs
        label="Phạm vi đề xuất nhập hàng"
        active={view}
        items={views.map(({ value, label }) => ({ id: value, label }))}
        onChange={value => {
          const next = new URLSearchParams(params)
          next.set('tab', value)
          setParams(next)
          setPage(1)
          setSelected(null)
        }}
      />
      <button type="button" onClick={refresh} className="px-3 py-2 text-sm font-medium text-primary-dark">Tải lại</button>
    </div>
    <ListToolbar layout="grid" search={{ value: search, onChange: filter(setSearch), label: 'Tìm kiếm sản phẩm', placeholder: 'Tìm theo SKU hoặc tên sản phẩm...' }}
      onClear={() => { setSearch(''); setCategory(''); setPriority(''); setReason(''); setDataStatus(''); setHistory('90'); setHorizon('30'); setSortBy('priority'); setPage(1) }}>
      <FilterSelect label="Nhóm hàng" value={category} onChange={filter(setCategory)} options={[{ value: '', label: 'Tất cả nhóm hàng' }, ...categories]} />
      <FilterSelect label="Ưu tiên" value={priority} onChange={filter(setPriority)} options={[{ value: '', label: 'Tất cả mức ưu tiên' }, ...Object.entries(priorityLabels).map(([value, label]) => ({ value, label }))]} />
      <FilterSelect label="Lý do" value={reason} onChange={filter(setReason)} options={[{ value: '', label: 'Tất cả lý do' }, ...Object.entries(reasonLabels).map(([value, label]) => ({ value, label }))]} />
      <FilterSelect label="Dữ liệu" value={dataStatus} onChange={filter(setDataStatus)} options={[{ value: '', label: 'Tất cả tình trạng dữ liệu' }, ...Object.entries(dataLabels).map(([value, label]) => ({ value, label }))]} />
      <FilterSelect label="Lịch sử bán" value={history} onChange={filter(setHistory)} options={['30', '90', '180', '365'].map(value => ({ value, label: `${value} ngày đã hoàn tất` }))} />
      <FilterSelect label="Kỳ dự báo" value={horizon} onChange={filter(setHorizon)} options={['7', '14', '30', '60', '90'].map(value => ({ value, label: `${value} ngày tới` }))} />
      <FilterSelect label="Sắp xếp" value={sortBy} onChange={filter(setSortBy)} options={[{ value: 'priority', label: view === 'suggestions' ? 'Mùa vụ trước, rồi theo ưu tiên' : 'Ưu tiên cao trước' }, { value: 'name', label: 'Tên sản phẩm' }, { value: 'stockout', label: 'Ngày tồn còn lại tăng dần' }, { value: 'quantity', label: 'Lượng nhập tăng dần' }]} />
    </ListToolbar>
    {error && <div role="alert" className="p-4 rounded-lg bg-rose-50 text-rose-700">{error} <button onClick={refresh} className="underline">Thử lại</button></div>}
    <p className="text-xs text-slate-500">{data ? `Dữ liệu bán: ${formatDate(data.fromDate)} – ${formatDate(data.toDate)}. Tính lúc ${vnDateTime(data.generatedAt)}.` : 'Đang chuẩn bị số liệu.'} Đề xuất cần người phụ trách xem xét, không tự thay đổi tồn kho.</p>
    {canSelect && checkedRows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
      <div><p className="font-semibold" aria-live="polite">Đã chọn {checkedRows.length} sản phẩm</p>
        <p className="text-xs text-on-surface-variant">Chi phí dự kiến {estimatedSelection == null ? 'chưa đủ đơn giá' : formatVnd(estimatedSelection)}</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="agrisage-button rounded-lg border border-outline-variant px-3 py-2 text-sm font-semibold" onClick={() => setChecked({})}>Bỏ chọn</button>
        <button type="button" className="agrisage-button rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary" onClick={() => setPlanItems(checkedRows)}>Lập kế hoạch nhập</button>
      </div>
    </div>}
    <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase border-b border-outline-variant"><tr>
        {canSelect && <th scope="col" className="px-4 py-3"><input type="checkbox" className="size-4 accent-primary"
          aria-label="Chọn tất cả sản phẩm trên trang" checked={allChecked} disabled={loading || eligibleRows.length === 0 || (!allChecked && checkedRows.length >= 100)}
          onChange={() => toggleRows(eligibleRows, allChecked)} /></th>}
        {['Sản phẩm', 'Nhà cung cấp', 'Tồn có thể bán', ...(showTarget ? ['Tồn mục tiêu'] : []), view === 'forecast' ? 'Nhu cầu dự báo' : 'Đề xuất nhập', 'Chờ nhập / Đủ bán', 'Dự kiến hết hàng', 'Lý do / Dữ liệu', 'Ưu tiên', 'Thao tác'].map(h => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
      </tr></thead><tbody className="divide-y divide-outline-variant/50">
        {loading ? <EmptyTableRow colSpan={colSpan} message="Đang tính kế hoạch nhập hàng..." /> : !data?.items.length ? <EmptyTableRow colSpan={colSpan} message={error ? 'Chưa tải được dữ liệu.' : 'Không có sản phẩm phù hợp với bộ lọc.'} /> : data.items.map(row => <tr key={row.storeProductId} className="hover:bg-surface-container-low">
          {canSelect && <td className="px-4 py-3"><input type="checkbox" className="size-4 accent-primary"
            aria-label={'Chọn ' + row.productName} checked={!!checked[row.storeProductId]}
            disabled={!checked[row.storeProductId] && (!eligible(row) || checkedRows.length >= 100)}
            onChange={() => toggleRows([row], !!checked[row.storeProductId])} /></td>}
          <td className="px-4 py-3"><div className="font-medium">{row.productName}</div><div className="text-xs text-slate-500 font-mono">{row.sku}</div>
            <PackagingDescription packaging={row.displayPackaging} baseUnit={row.baseUnit} />
            {planningPackaging(row) && <div className="text-xs text-slate-500">{formatQtyUnit(row.purchaseConversionToBase, row.baseUnit)}/{unitLabel(planningPackaging(row)!.unitCode)}</div>}</td>
          <td className="px-4 py-3">{row.preferredSupplierName || 'Chưa có nhà cung cấp'}</td>
          <td className="px-4 py-3"><PlanningQuantity value={row.sellableBaseQuantity} row={row} intent="physical" /></td>
          {showTarget && <td className="px-4 py-3"><PlanningQuantity value={row.targetBaseQuantity} row={row} /></td>}
          <td className="px-4 py-3"><PlanningQuantity value={view === 'forecast' ? row.expectedDemandBaseQuantity : row.suggestedBaseQuantity} row={row} intent={view === 'forecast' ? 'demand' : 'purchase'} highlight /></td>
          <td className="px-4 py-3">{(row.pendingBaseQuantity ?? 0) > 0 ? <Link to={pendingPurchasePlansPath(row.storeProductId, row.productName)}
            aria-label={`Xem kế hoạch chờ nhập ${row.productName}`} className="text-primary underline decoration-dotted underline-offset-4">
            <PlanningQuantity value={row.pendingBaseQuantity ?? 0} row={row} intent="purchase" />
          </Link> : <PlanningQuantity value={0} row={row} intent="purchase" />}
            {row.daysOfStock != null && <div className="text-xs text-slate-500">Đủ bán {row.daysOfStock} ngày</div>}</td>
          <td className="px-4 py-3 whitespace-nowrap">{row.estimatedStockoutDate ? formatDate(row.estimatedStockoutDate) : 'Chưa xác định'}</td>
          <td className="px-4 py-3"><div>{row.reasonCodes.map(r => reasonLabels[r] ?? r).join(' · ') || 'Theo dõi'}</div><span className="text-xs text-slate-500">{dataLabels[row.dataStatus] ?? row.dataStatus}</span></td>
          <td className="px-4 py-3 whitespace-nowrap"><span className={`inline-flex items-center whitespace-nowrap px-2 py-1 rounded text-xs font-semibold ${priorityClass[row.priority]}`}>{priorityLabels[row.priority]}</span></td>
          <td className="px-4 py-3 text-right whitespace-nowrap"><RowActionsMenu triggerLabel={`Thao tác kế hoạch ${row.productName}`} actions={[
            { label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(row) },
            ...((row.pendingBaseQuantity ?? 0) > 0 ? [{ label: 'Xem kế hoạch chờ nhập', icon: 'receipt_long',
              onClick: () => navigate(pendingPurchasePlansPath(row.storeProductId, row.productName)) }] : []),
            ...(showTarget && eligible(row)
              ? [{ label: 'Lập kế hoạch nhập', icon: 'add', permissionCodes: ['GOODS_RECEIPTS.CREATE'], onClick: () => setPlanItems([row]) }]
              : []),
            { label: 'Cấu hình nhập hàng', icon: 'settings', permissionCodes: ['STORE_PRODUCTS.UPDATE'], onClick: () => setSettings(row.storeProductId) },
          ]} /></td>
        </tr>)}
      </tbody></table></div>
      <ServerPagination page={page} pageSize={10} totalCount={data?.totalCount ?? 0} totalPages={data?.totalPages ?? 0} unitLabel="sản phẩm" onPageChange={setPage} />
    </div>
    {selected && <ReplenishmentDetailModal key={selected.storeProductId} row={selected} onClose={() => setSelected(null)}
      onConfigure={has('STORE_PRODUCTS.UPDATE') ? () => { setSettings(selected.storeProductId); setSelected(null) } : undefined}
      onCreatePlan={showTarget && eligible(selected) && has('GOODS_RECEIPTS.CREATE') ? () => { setPlanItems([selected]); setSelected(null) } : undefined} />}
    {settings && <PlanningSettingsModal id={settings} onClose={() => setSettings(null)} onSaved={() => { setSettings(null); setSelected(null); refresh() }} />}
    {planItems && <ConfirmPurchasePlansModal items={planItems} onClose={createdProductIds => {
      toggleRows(planItems.filter(item => createdProductIds.includes(item.storeProductId)), true)
      setPlanItems(null)
      if (createdProductIds.length) refresh()
    }} onCreated={ids => {
      toggleRows(planItems, true)
      setPlanItems(null)
      setParams(ids.length === 1 ? { section: 'purchase-plans', plan: ids[0] } : { section: 'purchase-plans' })
    }} />}
  </div>
}
