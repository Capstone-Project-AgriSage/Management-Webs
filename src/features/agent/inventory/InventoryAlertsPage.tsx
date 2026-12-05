import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { catalogApi } from '@/api/catalogApi'
import { describeError } from '@/api/client'
import { replenishmentApi, type ExpiryRiskItem } from '@/api/replenishmentApi'
import { stockApi, type AlertType, type InventoryAlertItem } from '@/api/stockApi'
import type { Paged } from '@/api/types'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import FilterSelect from '@/components/ui/FilterSelect'
import ListToolbar from '@/components/ui/ListToolbar'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import ServerPagination from '@/components/ui/ServerPagination'
import SectionTabs from '@/components/ui/SectionTabs'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { useReportData } from '@/features/agent/reports/useReportData'
import { formatDate, formatQtyUnit } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import { quantityDisplay } from '@/utils/quantityDisplay'
import ExpiryRiskDetailModal from './ExpiryRiskDetailModal'
import StockAdjustmentModal, { type AdjustmentTarget } from './StockAdjustmentModal'
import { expiryRiskDeadline, expiryRiskDays, expiryRiskStatus, isExpiredRisk } from './expiryRiskDisplay'
import { inventoryPlanningPath } from './inventoryPlanningNavigation'
import { ALERT_LABEL, expiryLabel } from './stockLabels'
import { stockPhysical } from './stockDisplay'
import StockDisposalsPage from './StockDisposalsPage'

type WarningRow = InventoryAlertItem & { risk?: ExpiryRiskItem }
export type InventoryAlertFilter = '' | AlertType | 'RISK' | 'DISPOSALS'

async function allPages<T>(fetchPage: (page: number) => Promise<Paged<T>>, signal: AbortSignal) {
  const first = await fetchPage(1)
  const items = [...first.items]
  for (let page = 2; page <= first.totalPages; page++) {
    signal.throwIfAborted()
    items.push(...(await fetchPage(page)).items)
  }
  return items
}

function riskAlert(risk: ExpiryRiskItem): WarningRow {
  return { type: isExpiredRisk(risk) ? 'EXPIRED' : 'EXPIRING', storeProductId: risk.storeProductId,
    sku: risk.sku, productName: risk.productName, inventoryLotId: risk.inventoryLotId,
    lotNumber: risk.lotNumber, expiryDate: risk.expiryDate, daysToExpiry: expiryRiskDays(risk),
    lotStatus: risk.lotStatus as InventoryAlertItem['lotStatus'], onHandBaseQuantity: risk.onHandBaseQuantity,
    reservedBaseQuantity: risk.reservedBaseQuantity, minStockLevelBase: null, baseUnit: risk.baseUnit, risk }
}

export default function InventoryAlertsPage({ type, onTypeChange, onChanged }: {
  type: InventoryAlertFilter; onTypeChange: (type: InventoryAlertFilter) => void; onChanged: () => void
}) {
  const { has } = usePermission()
  const { showToast } = useToast()
  const canReadInventory = has('INVENTORY.READ')
  const canReadReports = has('REPORTS.READ')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search)
  const [category, setCategory] = useState('')
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([])
  const [within, setWithin] = useState('30')
  const [history, setHistory] = useState('90')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ExpiryRiskItem | null>(null)
  const [adjustment, setAdjustment] = useState<AdjustmentTarget | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    catalogApi.getCategories().then(rows => {
      const flatten = (items: typeof rows): typeof categories => items.flatMap(c => [{ value: c.id, label: c.name }, ...flatten(c.children ?? [])])
      if (active) setCategories(flatten(rows))
    }).catch(() => {})
    return () => { active = false }
  }, [])
  const load = useCallback(async (signal: AbortSignal) => {
    const query = { search: term.trim() || undefined, categoryId: category || undefined, withinDays: Number(within), pageSize: 100 }
    const [alerts, risks] = await Promise.allSettled([
      canReadInventory ? allPages(p => stockApi.getAlerts({ ...query, page: p }), signal) : Promise.resolve([] as InventoryAlertItem[]),
      canReadReports ? allPages(p => replenishmentApi.expiryRisk({ ...query, historyDays: Number(history), page: p }, signal), signal) : Promise.resolve([] as ExpiryRiskItem[]),
    ])
    signal.throwIfAborted()
    if ((!canReadInventory || alerts.status === 'rejected') && (!canReadReports || risks.status === 'rejected')) {
      throw new Error('Không tải được cảnh báo tồn kho. Vui lòng thử lại.')
    }
    const riskItems = risks.status === 'fulfilled' ? [...new Map(risks.value.map(r => [r.inventoryLotId, r])).values()] : []
    const byLot = new Map(riskItems.map(r => [r.inventoryLotId, r]))
    const rows: WarningRow[] = alerts.status === 'fulfilled' ? alerts.value.map(a => ({ ...a, risk: a.inventoryLotId ? byLot.get(a.inventoryLotId) : undefined })) : []
    const existingLots = new Set(rows.map(r => r.inventoryLotId).filter(Boolean))
    for (const risk of riskItems) if (!existingLots.has(risk.inventoryLotId)) { rows.push(riskAlert(risk)); existingLots.add(risk.inventoryLotId) }
    const unique = [...new Map(rows.map(r => [`${r.type}:${r.inventoryLotId ?? r.storeProductId}`, r])).values()]
    const priority: Record<AlertType, number> = { EXPIRED: 0, OUT_OF_STOCK: 1, LOW_STOCK: 2, EXPIRING: 3, OVERSTOCK: 4 }
    unique.sort((a, b) => priority[a.type] - priority[b.type] || (a.expiryDate ?? '').localeCompare(b.expiryDate ?? '') || a.productName.localeCompare(b.productName, 'vi'))
    return { rows: unique, riskItems, riskLoaded: canReadReports && risks.status === 'fulfilled', warnings: [
      alerts.status === 'rejected' ? 'Chưa tải được cảnh báo số lượng; đang hiển thị dữ liệu hạn dùng.' : '',
      risks.status === 'rejected' ? 'Chưa tải được phân tích hạn dùng; cảnh báo tồn kho vẫn được hiển thị.' : '',
    ].filter(Boolean) }
  }, [term, category, within, history, canReadInventory, canReadReports])
  const { data, loading, error, refresh } = useReportData(load)
  useRealtimeRefresh(['inventory'], refresh)
  const filtered = (data?.rows ?? []).filter(row => type === 'RISK' ? (row.risk?.atRiskBaseQuantity ?? 0) > 0 : !type || row.type === type)
  const totalPages = Math.max(1, Math.ceil(filtered.length / 10))
  const currentPage = Math.min(page, totalPages)
  const rows = filtered.slice((currentPage - 1) * 10, currentPage * 10)
  const changed = () => { refresh(); onChanged() }
  const disposalCreated = () => { changed(); onTypeChange('DISPOSALS') }
  const tabs = <SectionTabs label="Phân loại cảnh báo tồn kho" active={type === 'LOW_STOCK' || type === 'EXPIRING' || type === 'EXPIRED' || type === 'DISPOSALS' ? type : 'all'} onChange={value => { onTypeChange(value === 'all' ? '' : value as InventoryAlertFilter); setPage(1) }} items={[
    { id: 'all', label: 'Tất cả' }, ...(canReadInventory ? [{ id: 'LOW_STOCK', label: 'Sắp hết hàng' }] : []),
    { id: 'EXPIRING', label: 'Sắp hết hạn' }, { id: 'EXPIRED', label: 'Đã hết hạn' },
    ...(canReadInventory ? [{ id: 'DISPOSALS', label: 'Phiếu xuất hủy' }] : []),
  ]} />

  async function open(row: WarningRow, writeOff = false) {
    if (!row.inventoryLotId || opening) return
    if (!writeOff && row.risk) { setSelected(row.risk); return }
    setOpening(row.inventoryLotId)
    try {
      const lot = await stockApi.getLot(row.inventoryLotId)
      if (writeOff) setAdjustment({ lotId: lot.id, sku: lot.sku, productName: lot.productName,
        lotNumber: lot.lotNumber, baseUnit: row.baseUnit, onHand: lot.quantityOnHand,
        reserved: lot.quantityReserved, averageUnitCost: lot.averageUnitCost })
      else setSelected({ inventoryLotId: lot.id, storeProductId: lot.storeProductId, sku: lot.sku,
        productName: lot.productName, baseUnit: row.baseUnit, lotNumber: lot.lotNumber,
        expiryDate: lot.expiryDate ?? row.expiryDate!, lotStatus: lot.status,
        onHandBaseQuantity: lot.quantityOnHand, reservedBaseQuantity: lot.quantityReserved,
        atRiskBaseQuantity: lot.isExpired ? lot.quantityOnHand : null,
        atRiskValue: lot.isExpired ? lot.totalCostValue : null,
        dataStatus: lot.isExpired ? 'EXPIRED' : 'INSUFFICIENT_HISTORY' })
    } catch (err) { showToast(describeError(err, 'Không tải được thông tin lô hàng.'), 'error') }
    finally { setOpening(null) }
  }

  return <section aria-label="Cảnh Báo Tồn Kho" className="space-y-4">
    {tabs}
    {type === 'DISPOSALS' ? <StockDisposalsPage onChanged={changed} /> : <>
    <ListToolbar search={{ value: search, onChange: v => { setSearch(v); setPage(1) }, placeholder: 'Tìm theo mã hoặc tên sản phẩm...' }} onClear={() => { setSearch(''); setCategory(''); setWithin('30'); setHistory('90'); onTypeChange(''); setPage(1) }}>
      <FilterSelect label="Nhóm hàng" value={category} onChange={v => { setCategory(v); setPage(1) }} options={[{ value: '', label: 'Tất cả nhóm hàng' }, ...categories]} />
      <FilterSelect label="Loại cảnh báo" value={type} onChange={v => { onTypeChange(v as InventoryAlertFilter); setPage(1) }} options={[
        { value: '', label: 'Tất cả cảnh báo' },
        ...(canReadInventory ? (['LOW_STOCK', 'OUT_OF_STOCK', 'OVERSTOCK'] as const).map(value => ({ value, label: ALERT_LABEL[value] })) : []),
        { value: 'EXPIRING', label: 'Sắp hết hạn' }, { value: 'EXPIRED', label: 'Đã hết hạn' },
        ...(canReadReports ? [{ value: 'RISK', label: 'Có rủi ro hạn dùng' }] : []),
      ]} />
      <FilterSelect label="Khoảng hạn dùng" value={within} onChange={v => { setWithin(v); setPage(1) }} options={['7', '15', '30', '60', '90', '180', '365'].map(value => ({ value, label: `Hết hạn / đến ${value} ngày tới` }))} />
      {canReadReports && <FilterSelect label="Lịch sử bán" value={history} onChange={v => { setHistory(v); setPage(1) }} options={['30', '90', '180', '365'].map(value => ({ value, label: `${value} ngày` }))} />}
    </ListToolbar>
    {canReadReports && data?.riskLoaded && <p className="text-xs text-on-surface-variant">Theo bộ lọc tìm kiếm, nhóm hàng và khoảng hạn dùng: {data.riskItems.length} lô · Giá trị tồn rủi ro đã tính: <strong>{formatVnd(data.riskItems.reduce((sum, r) => sum + (r.atRiskValue ?? 0), 0))}</strong> · {data.riskItems.filter(r => r.atRiskBaseQuantity == null).length} lô chưa xác định. Dự báo theo lịch sử bán và FEFO, chưa xét mùa vụ.</p>}
    {error && <p role="alert" className="text-sm text-rose-600">{error} <button className="underline" onClick={refresh}>Thử lại</button></p>}
    {data?.warnings.map(w => <p key={w} role="alert" className="text-sm text-amber-700">{w} <button className="underline" onClick={refresh}>Thử lại</button></p>)}
    <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="border-b border-outline-variant bg-surface-container-low text-xs uppercase text-on-surface-variant"><tr>
          {['Sản phẩm / Lô', 'Hạn dùng', 'Tồn thực tế', 'Đã giữ', ...(canReadReports ? ['Lượng rủi ro', 'Giá trị rủi ro'] : []), 'Cảnh báo', 'Thao tác'].map(h => <th key={h} className="whitespace-nowrap px-4 py-3">{h}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-outline-variant/50">
          {loading ? <EmptyTableRow colSpan={canReadReports ? 8 : 6} message="Đang tải cảnh báo tồn kho..." /> : !rows.length ? <EmptyTableRow colSpan={canReadReports ? 8 : 6} message={error ? 'Chưa tải được dữ liệu.' : 'Không có cảnh báo phù hợp.'} /> : rows.map(row => {
            const expiry = row.type === 'EXPIRING' || row.type === 'EXPIRED'
            const expired = row.type === 'EXPIRED'
            const shortage = row.type === 'LOW_STOCK' || row.type === 'OUT_OF_STOCK'
            const canDetail = expiry && (!!row.risk || canReadInventory)
            const canWriteOff = expired && canReadInventory && has('STOCK_ADJUSTMENTS.CREATE')
            return <tr key={`${row.type}:${row.inventoryLotId ?? row.storeProductId}`} className="hover:bg-surface-container-low">
              <td className="min-w-56 px-4 py-3">{canDetail ? <button type="button" className="text-left font-semibold hover:text-primary hover:underline" disabled={opening !== null} onClick={() => void open(row)}>{row.productName}</button> : <strong>{row.productName}</strong>}<p className="text-xs text-on-surface-variant">{row.sku}</p><p className="text-xs text-on-surface-variant">{row.inventoryLotId ? `Lô ${row.lotNumber ?? 'không số lô'}` : 'Tổng sản phẩm'}</p></td>
              <td className="whitespace-nowrap px-4 py-3">{row.expiryDate ? formatDate(row.expiryDate) : '—'}</td>
              <td className="whitespace-nowrap px-4 py-3 font-semibold"><QuantityDisplay value={row.onHandBaseQuantity} baseUnit={row.baseUnit} packaging={row.displayPackaging} intent="physical" physical={stockPhysical(row, 'onHand')} /></td>
              <td className="whitespace-nowrap px-4 py-3"><QuantityDisplay value={row.reservedBaseQuantity} baseUnit={row.baseUnit} packaging={row.displayPackaging} intent={row.reservedBaseQuantity === 0 ? 'base' : 'physical'} physical={stockPhysical(row, 'reserved')} /></td>
              {canReadReports && <><td className={`whitespace-nowrap px-4 py-3 font-semibold ${expired ? 'text-rose-600' : expiry ? 'text-amber-700' : ''}`}>{!expiry ? '—' : row.risk?.atRiskBaseQuantity == null ? 'Chưa xác định' : formatQtyUnit(row.risk.atRiskBaseQuantity, row.baseUnit)}</td><td className="whitespace-nowrap px-4 py-3">{!expiry ? '—' : row.risk?.atRiskValue == null ? 'Chưa xác định' : formatVnd(row.risk.atRiskValue)}</td></>}
              <td className="min-w-36 px-4 py-3"><p className={`font-semibold ${expired || row.type === 'OUT_OF_STOCK' ? 'text-rose-600' : 'text-amber-700'}`}>{ALERT_LABEL[row.type]}</p><div className="text-xs text-on-surface-variant">
                {expiry && row.expiryDate ? (row.risk ? expiryRiskDeadline(row.risk) : expiryLabel(row.daysToExpiry).replace(/^./, c => c.toUpperCase())) : row.type === 'LOW_STOCK' || row.type === 'OVERSTOCK' ? <>{row.type === 'LOW_STOCK' ? 'Tối thiểu ' : 'Tối đa '}{quantityDisplay({ value: row.type === 'LOW_STOCK' ? row.minStockLevelBase : row.maxStockLevelBase, baseUnit: row.baseUnit, packaging: row.displayPackaging, intent: 'threshold' }).primary}</> : 'Không còn hàng có thể bán'}
                {row.risk && (row.risk.dataStatus === 'HELD_STOCK' || row.risk.dataStatus === 'PACKAGING_UNVERIFIED') && <p>{expiryRiskStatus(row.risk)}</p>}
              </div></td>
              <td className="px-4 py-3 text-right"><div className="flex justify-end gap-2">
                {canWriteOff ? <button type="button" disabled={opening !== null} className="whitespace-nowrap rounded-lg border border-rose-500/60 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50" onClick={() => void open(row, true)}>Lập phiếu xuất hủy</button>
                  : canDetail ? <button type="button" disabled={opening !== null} className="whitespace-nowrap rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-50" onClick={() => void open(row)}>Xem chi tiết</button>
                    : shortage && has('REPLENISHMENT.READ') ? <Link className="whitespace-nowrap rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5" to={`${inventoryPlanningPath}?section=suggestions&tab=suggestions&search=${encodeURIComponent(row.sku)}`}>Lập kế hoạch nhập</Link>
                      : row.type === 'OVERSTOCK' && has('REPLENISHMENT.READ') ? <Link className="whitespace-nowrap text-xs font-semibold text-primary underline" to={`${inventoryPlanningPath}?section=purchase-plans`}>Xem kế hoạch nhập</Link> : <span className="text-on-surface-variant">—</span>}
              </div></td>
            </tr>
          })}
        </tbody>
      </table></div>
      <ServerPagination page={currentPage} pageSize={10} totalCount={filtered.length} totalPages={totalPages} unitLabel="cảnh báo" onPageChange={setPage} />
    </div>
    </>}
    {selected && <ExpiryRiskDetailModal key={selected.inventoryLotId} item={selected} historyDays={Number(history)} onClose={() => setSelected(null)} onChanged={disposalCreated} />}
    <StockAdjustmentModal target={adjustment} defaultReason="EXPIRED" writeOff onClose={() => setAdjustment(null)} onDone={() => { setAdjustment(null); disposalCreated() }} />
  </section>
}
