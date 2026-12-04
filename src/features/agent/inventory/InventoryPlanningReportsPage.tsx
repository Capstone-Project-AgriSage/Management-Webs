import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { replenishmentApi, type ExpiryRiskItem } from '@/api/replenishmentApi'
import { catalogApi } from '@/api/catalogApi'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import ServerPagination from '@/components/ui/ServerPagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import KpiCard from '@/components/ui/KpiCard'
import SectionTabs from '@/components/ui/SectionTabs'
import ExpiryRiskDetailModal from './ExpiryRiskDetailModal'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { useReportData } from '@/features/agent/reports/useReportData'
import { formatDate, formatQtyUnit } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import { expiryRiskDeadline, expiryRiskStatus, isExpiredRisk } from './expiryRiskDisplay'

export default function InventoryPlanningReportsPage() {
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search)
  const [category, setCategory] = useState('')
  const [history, setHistory] = useState('90')
  const [within, setWithin] = useState('30')
  const [page, setPage] = useState(1)
  const [riskTab, setRiskTab] = useState<'all' | 'expired' | 'risk'>('all')
  const [selected, setSelected] = useState<ExpiryRiskItem | null>(null)
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([])
  useEffect(() => { let active = true; catalogApi.getCategories().then(rows => {
    const flatten = (items: typeof rows): { value: string; label: string }[] => items.flatMap(c => [{ value: c.id, label: c.name }, ...flatten(c.children ?? [])])
    if (active) setCategories(flatten(rows))
  }).catch(() => {}); return () => { active = false } }, [])
  const load = useCallback(async (signal: AbortSignal) => {
    const query = { search: term || undefined, categoryId: category || undefined, historyDays: Number(history), pageSize: 100, withinDays: Number(within) }
    const first = await replenishmentApi.expiryRisk({ ...query, page: 1 }, signal)
    const items = [...first.items]
    // Tabs and counts cover every matching lot, including subsequent API pages.
    for (let next = 2; next <= first.totalPages; next++) {
      const result = await replenishmentApi.expiryRisk({ ...query, page: next }, signal)
      items.push(...result.items)
    }
    return { ...first, items: [...new Map(items.map(item => [item.inventoryLotId, item])).values()] }
  }, [term, category, history, within])
  const { data, loading, error, refresh } = useReportData(load)
  useRealtimeRefresh(['inventory'], refresh)
  const filter = (setter: (value: string) => void) => (value: string) => { setter(value); setPage(1) }
  const allRows = data?.items ?? []
  const expiredRows = allRows.filter(isExpiredRisk)
  const riskRows = allRows.filter(item => !isExpiredRisk(item) && (item.atRiskBaseQuantity ?? 0) > 0)
  const filteredRows = riskTab === 'expired' ? expiredRows : riskTab === 'risk' ? riskRows : allRows
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / 10))
  const currentPage = Math.min(page, totalPages)
  const rows = filteredRows.slice((currentPage - 1) * 10, currentPage * 10)
  const metrics = [
    ['Lô theo bộ lọc', data?.summary.lots],
    ['Lô có rủi ro xác định', data?.summary.knownRiskLots],
    ['Chưa xác định rủi ro', data?.summary.unknownRiskLots],
    ['Giá trị rủi ro đã tính', data && formatVnd(data.summary.knownRiskValue)],
  ] as const
  return <div className="flex min-w-0 flex-col gap-space-md">
    <section className="agrisage-summary-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" aria-label="Tổng hợp phân tích kho">{metrics.map(([title, value]) => <KpiCard key={title} title={title} value={value ?? '—'} subtitle="Toàn bộ kết quả theo bộ lọc" />)}</section>
    <div className="flex justify-end">
      <Link
        className="inline-flex min-h-9 items-center rounded-lg border border-primary/40 px-3 py-2 text-sm font-medium text-primary-dark transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        to="/agent/inventory/reports"
      >
        Báo cáo nhập–xuất–tồn / Excel
      </Link>
    </div>
    <ListToolbar search={{ value: search, onChange: filter(setSearch), placeholder: 'Tìm SKU hoặc tên sản phẩm...' }} onClear={() => { setSearch(''); setCategory(''); setHistory('90'); setWithin('30'); setRiskTab('all'); setPage(1) }}>
      <FilterSelect label="Nhóm hàng" value={category} onChange={filter(setCategory)} options={[{ value: '', label: 'Tất cả nhóm hàng' }, ...categories]} />
      <FilterSelect label="Lịch sử bán" value={history} onChange={filter(setHistory)} options={['30', '90', '180', '365'].map(value => ({ value, label: `${value} ngày` }))} />
      <FilterSelect label="Khoảng hạn dùng" value={within} onChange={filter(setWithin)} options={['7', '30', '60', '90', '180', '365'].map(value => ({ value, label: `Hết hạn / đến ${value} ngày tới` }))} />
    </ListToolbar>
    <p className="text-xs text-slate-500">Ước tính theo lịch sử bán và FEFO, chưa xét hệ số mùa vụ. Lô hết hạn hoặc bị giữ tính toàn bộ tồn. Với lô có thể bán, dự báo phần chưa giữ cho đơn. Thiếu lịch sử hiển thị chưa xác định.</p>
    {error && <p role="alert" className="text-rose-700">{error} <button className="underline" onClick={refresh}>Thử lại</button></p>}
    <SectionTabs label="Phân loại rủi ro hạn dùng" active={riskTab} onChange={value => { setRiskTab(value); setPage(1) }} items={[
      { id: 'all', label: `Tất cả (${loading ? '…' : allRows.length})` },
      { id: 'expired', label: `Hết hạn (${loading ? '…' : expiredRows.length})` },
      { id: 'risk', label: `Có rủi ro (${loading ? '…' : riskRows.length})` },
    ]} />
    <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="bg-surface-container-low text-xs uppercase text-on-surface-variant"><tr>{['Sản phẩm / Lô', 'Hạn dùng', 'Tồn thực tế', 'Đã giữ', 'Lượng rủi ro', 'Giá trị rủi ro', 'Thao tác'].map(h => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-outline-variant/50">{loading ? <EmptyTableRow colSpan={7} message="Đang phân tích tồn kho..." /> : !rows.length ? <EmptyTableRow colSpan={7} message={error ? 'Chưa tải được dữ liệu.' : 'Không có kết quả phù hợp.'} /> : rows.map(r => <tr key={r.inventoryLotId} className="hover:bg-surface-container-low">
        <td className="px-4 py-3"><strong>{r.productName}</strong><p className="text-xs text-slate-500">{r.sku}</p><p className="text-xs text-slate-500">Lô: {r.lotNumber ?? 'Không số lô'}</p></td>
        <td className="px-4 py-3 whitespace-nowrap">{formatDate(r.expiryDate)}<p className={`text-xs font-medium ${isExpiredRisk(r) ? 'text-rose-600' : 'text-amber-700'}`}>{expiryRiskDeadline(r)}</p></td>
        <td className="px-4 py-3 whitespace-nowrap">{formatQtyUnit(r.onHandBaseQuantity, r.baseUnit)}</td>
        <td className="px-4 py-3 whitespace-nowrap">{formatQtyUnit(r.reservedBaseQuantity, r.baseUnit)}</td>
        <td className={`px-4 py-3 whitespace-nowrap font-semibold ${r.atRiskBaseQuantity == null ? 'text-on-surface-variant' : isExpiredRisk(r) ? 'text-rose-600' : r.atRiskBaseQuantity > 0 ? 'text-amber-700' : 'text-on-surface'}`} title={expiryRiskStatus(r)}>{r.atRiskBaseQuantity === null ? 'Chưa xác định' : formatQtyUnit(r.atRiskBaseQuantity, r.baseUnit)}</td>
        <td className="px-4 py-3 whitespace-nowrap font-semibold">{r.atRiskValue === null ? 'Chưa xác định' : formatVnd(r.atRiskValue)}</td>
        <td className="px-4 py-3 text-right"><RowActionsMenu triggerLabel={`Thao tác lô ${r.lotNumber ?? r.productName}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(r) }]} /></td>
      </tr>)}</tbody>
    </table></div><ServerPagination page={currentPage} pageSize={10} totalCount={filteredRows.length} totalPages={totalPages} unitLabel="lô" onPageChange={setPage} /></div>
    {selected && <ExpiryRiskDetailModal key={selected.inventoryLotId} item={selected} historyDays={Number(history)} onClose={() => setSelected(null)} />}
  </div>
}
