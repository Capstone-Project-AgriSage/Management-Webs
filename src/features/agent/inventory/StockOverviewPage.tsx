import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import PermissionAction from '@/components/auth/PermissionAction'
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/context/PermissionContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { describeError, saveBlob } from '@/api/client';
import { stockApi, type AdjustmentReason, type AlertType, type StockLot, type StockSummaryItem } from '@/api/stockApi';
import { inventoryReportsApi } from '@/api/inventoryReportsApi';
import type { Paged } from '@/api/types';
import KpiCard from '@/components/ui/KpiCard'

import FilterSelect from '@/components/ui/FilterSelect'
import Pagination from '@/components/ui/Pagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { formatVnd } from '@/utils/money';
import { formatDate, unitLabel } from '@/utils/units';
import StockAdjustmentModal, { type AdjustmentTarget } from './StockAdjustmentModal';
import PlanningSettingsModal from './PlanningSettingsModal';
import { catalogApi } from '@/api/catalogApi';
import { daysUntil, expiryLabel } from './stockLabels';
import InventorySectionNav from './InventorySectionNav'
import InventoryAlertsPage, { type InventoryAlertFilter } from './InventoryAlertsPage'
import StockHistoryPage from './StockHistoryPage'
import InventoryReportsPage from './InventoryReportsPage'
import StockProductDetailModal, { type StockDetailLots } from './StockProductDetailModal'
import { stockPhysical } from './stockDisplay'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'

const PAGE_SIZE = 10
const EXPIRING_DAYS_DEFAULT = 30

interface Kpis {
  stockValue: number | null
  expiredValue: number | null
  expiring: number | null
  expired: number | null
  lowStock: number | null
  outOfStock: number | null
}

export default function StockOverviewPage({ reportEntry = false }: { reportEntry?: boolean }) {
  const lotsRequest = useRef<Record<string, number>>({})
  const { showToast } = useToast()
  const { has } = usePermission()
  const canReadReports = has('REPORTS.READ')

  const [searchParams, setSearchParams] = useSearchParams()
  const requestedSection = reportEntry ? 'reports' : searchParams.get('section') ?? searchParams.get('tab')
  const section = requestedSection === 'history' || requestedSection === 'reports' || requestedSection === 'alerts'
    ? requestedSection
    : 'stock'
  usePageHeader({ title: section === 'alerts' ? 'Cảnh báo tồn kho' : 'Quản lý tồn kho', subtitle: 'Theo dõi, kiểm soát và báo cáo tình hình hàng hóa trong kho' })
  const canReadInventory = has('INVENTORY.READ')
  const [kpis, setKpis] = useState<Kpis>({ stockValue: null, expiredValue: null, expiring: null, expired: null, lowStock: null, outOfStock: null })
  const [planningSettings, setPlanningSettings] = useState<string | null>(null)
  const [category, setCategory] = useState('')
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([])
  useEffect(() => {
    let active = true
    catalogApi.getCategories().then(rows => {
      const flatten = (items: typeof rows): { value: string; label: string }[] => items.flatMap(c => [{ value: c.id, label: c.name }, ...flatten(c.children ?? [])])
      if (active) setCategories(flatten(rows))
    }).catch(() => {})
    return () => { active = false }
  }, [])

  // ---- stock overview (one row per product) ----
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [stockFilter, setStockFilter] = useState('')
  const [page, setPage] = useState(1)
  const [summary, setSummary] = useState<Paged<StockSummaryItem> | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [exportingStock, setExportingStock] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<StockSummaryItem | null>(null)
  const [lotsByProduct, setLotsByProduct] = useState<Record<string, StockDetailLots>>({})

  const [alertType, setAlertType] = useState<InventoryAlertFilter>('')

  // ---- dialogs ----
  const [adjustment, setAdjustment] = useState<{ target: AdjustmentTarget; reason?: AdjustmentReason } | null>(null)
  const [lotToToggle, setLotToToggle] = useState<{ lot: StockLot; next: 'ACTIVE' | 'BLOCKED' } | null>(null)
  const [toggleBusy, setToggleBusy] = useState(false)

  const summaryRequest = useRef(0)

  const loadKpis = useCallback(async () => {
    const [valuation, expiring, expired, low, out] = await Promise.allSettled([
      canReadReports ? inventoryReportsApi.getValuation() : Promise.reject(new Error('Report permission required')),
      stockApi.getAlerts({ type: 'EXPIRING', withinDays: EXPIRING_DAYS_DEFAULT, pageSize: 1 }),
      stockApi.getAlerts({ type: 'EXPIRED', pageSize: 1 }),
      stockApi.getAlerts({ type: 'LOW_STOCK', pageSize: 1 }),
      stockApi.getAlerts({ type: 'OUT_OF_STOCK', pageSize: 1 }),
    ])
    setKpis({
      stockValue: valuation.status === 'fulfilled' ? valuation.value.totals.stockValue : null,
      expiredValue: valuation.status === 'fulfilled' ? valuation.value.totals.expiredValue : null,
      expiring: expiring.status === 'fulfilled' ? expiring.value.totalCount : null,
      expired: expired.status === 'fulfilled' ? expired.value.totalCount : null,
      lowStock: low.status === 'fulfilled' ? low.value.totalCount : null,
      outOfStock: out.status === 'fulfilled' ? out.value.totalCount : null,
    })
  }, [canReadReports])

  const loadSummary = useCallback(async () => {
    const id = ++summaryRequest.current
    setSummaryLoading(true)
    try {
      const res = await stockApi.getSummary({
        search: debouncedSearch.trim() || undefined,
        categoryId: category || undefined,
        hasSellableStock: stockFilter === 'sellable' ? true : stockFilter === 'unsellable' ? false : undefined,
        hasStock: stockFilter === 'physical' ? true : stockFilter === 'empty' ? false : undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      if (id === summaryRequest.current) setSummary(res)
    } catch (err) {
      if (id === summaryRequest.current) showToast(describeError(err, 'Không tải được tồn kho'), 'error')
    } finally {
      if (id === summaryRequest.current) setSummaryLoading(false)
    }
  }, [debouncedSearch, stockFilter, page, category, showToast])

  const exportStock = async () => {
    if (exportingStock) return
    setExportingStock(true)
    try {
      const file = await stockApi.exportSummary({
        search: debouncedSearch.trim() || undefined, categoryId: category || undefined,
        hasStock: stockFilter === 'physical' ? true : stockFilter === 'empty' ? false : undefined,
        hasSellableStock: stockFilter === 'sellable' ? true : stockFilter === 'unsellable' ? false : undefined,
      })
      saveBlob(file.blob, file.fileName ?? 'ton-kho.xlsx')
    } catch (error) {
      showToast(describeError(error, 'Không xuất được tồn kho'), 'error')
    } finally {
      setExportingStock(false)
    }
  }

  const loadLots = useCallback(
    async (storeProductId: string, page = 1) => {
      const request = (lotsRequest.current[storeProductId] ?? 0) + 1
      lotsRequest.current[storeProductId] = request
      setLotsByProduct((prev) => ({ ...prev, [storeProductId]: { loading: true, items: prev[storeProductId]?.items ?? [], error: null, page, totalCount: prev[storeProductId]?.totalCount ?? 0, totalPages: prev[storeProductId]?.totalPages ?? 1 } }))
      try {
        let res = await stockApi.getLots({ storeProductId, hasStock: true, page, pageSize: PAGE_SIZE })
        if (page > Math.max(1, res.totalPages)) res = await stockApi.getLots({ storeProductId, hasStock: true, page: Math.max(1, res.totalPages), pageSize: PAGE_SIZE })
        if (lotsRequest.current[storeProductId] !== request) return
        setLotsByProduct((prev) => ({ ...prev, [storeProductId]: { loading: false, items: res.items, error: null, page: res.page, totalCount: res.totalCount, totalPages: Math.max(1, res.totalPages) } }))
      } catch (err) {
        if (lotsRequest.current[storeProductId] !== request) return
        setLotsByProduct((prev) => ({
          ...prev,
          [storeProductId]: { loading: false, items: [], error: describeError(err, 'Không tải được các lô'), page, totalCount: 0, totalPages: 1 },
        }))
      }
    },
    [],
  )

  useEffect(() => {
    if (canReadInventory) loadKpis()
  }, [canReadInventory, loadKpis])

  useEffect(() => {
    if (section === 'stock') loadSummary()
  }, [section, loadSummary])

  const refreshAll = useCallback(() => {
    if (canReadInventory) loadKpis()
    if (canReadInventory && section === 'stock') loadSummary()
    if (selectedProduct) loadLots(selectedProduct.storeProductId, lotsByProduct[selectedProduct.storeProductId]?.page ?? 1)
  }, [canReadInventory, loadKpis, loadSummary, loadLots, section, selectedProduct, lotsByProduct])

  useRealtimeRefresh(['inventory'], refreshAll)

  const openProduct = (item: StockSummaryItem) => {
    setSelectedProduct(item)
    void loadLots(item.storeProductId)
  }

  const openAdjustmentForLot = (item: StockSummaryItem, lot: StockLot) => {
    setAdjustment({
      target: {
        lotId: lot.id,
        sku: item.sku,
        productName: item.productName,
        lotNumber: lot.lotNumber,
        baseUnit: item.baseUnit,
        onHand: lot.quantityOnHand,
        reserved: lot.quantityReserved,
        averageUnitCost: lot.averageUnitCost,
        expiryDate: lot.expiryDate,
        packaging: lot.packaging,
      },
      reason: lot.isExpired || lot.status === 'EXPIRED' ? 'EXPIRED' : undefined,
    })
  }

  const confirmToggleLot = async () => {
    if (!lotToToggle) return
    setToggleBusy(true)
    try {
      await stockApi.changeLotStatus(lotToToggle.lot.id, lotToToggle.next)
      showToast(lotToToggle.next === 'BLOCKED' ? 'Đã khóa lô, lô này không được bán' : 'Đã mở khóa lô', 'success')
      setLotToToggle(null)
      refreshAll()
    } catch (err) {
      showToast(describeError(err, 'Không đổi được trạng thái lô'), 'error')
    } finally {
      setToggleBusy(false)
    }
  }

  const goToAlerts = (type: '' | AlertType) => {
    setAlertType(type)
    setSearchParams({ section: 'alerts' })
  }

  const summaryItems = summary?.items ?? []

  const stockContent = (
    <>
      {/* KPIs */}
      {canReadInventory && <section aria-label="Tổng hợp tồn kho" className="agrisage-summary-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <button type="button" className="text-left" onClick={() => goToAlerts('OUT_OF_STOCK')}><KpiCard title="Hết hàng để bán" value={kpis.outOfStock ?? '—'} subtitle="Không còn hàng hợp lệ chưa giữ cho đơn" /></button>
        <KpiCard
          title="Giá trị tồn kho"
          value={kpis.stockValue === null ? '—' : formatVnd(kpis.stockValue)}
          subtitle={canReadReports ? 'Theo giá vốn bình quân' : 'Cần quyền xem báo cáo'}
        />
        <button type="button" className="text-left" onClick={() => goToAlerts('EXPIRING')}>
          <KpiCard
            title={`Sắp hết hạn (${EXPIRING_DAYS_DEFAULT} ngày)`}
            value={kpis.expiring ?? '—'}
            valueSuffix={<span className="text-sm text-slate-500">lô</span>}
            subtitle="Bấm để xem danh sách"
            className="border-slate-200 hover:border-amber-300 transition-colors"
          />
        </button>
        <button type="button" className="text-left" onClick={() => goToAlerts('EXPIRED')}>
          <KpiCard
            title="Hết hạn còn tồn"
            value={kpis.expired ?? '—'}
            valueClassName={kpis.expired ? 'text-rose-600' : 'text-slate-900'}
            valueSuffix={<span className="text-sm text-slate-500">lô</span>}
            subtitle={kpis.expired === null ? 'Chưa có số liệu cảnh báo' : kpis.expired === 0 ? 'Không có hàng hết hạn' : kpis.expiredValue !== null ? `Giá trị ${formatVnd(kpis.expiredValue)}, cần xuất hủy` : 'Cần kiểm tra lô và xuất hủy'}
            className="border-slate-200 hover:border-rose-300 transition-colors"
          />
        </button>
        <button type="button" className="text-left" onClick={() => goToAlerts('LOW_STOCK')}>
          <KpiCard
            title="Sắp hết hàng"
            value={kpis.lowStock ?? '—'}
            valueSuffix={<span className="text-sm text-slate-500">sản phẩm</span>}
            subtitle="Dưới mức tồn tối thiểu"
            className="border-slate-200 hover:border-orange-300 transition-colors"
          />
        </button>
      </section>}

      {section === 'stock' ? (
        <section aria-label="Tồn theo sản phẩm">
          <div className="mb-2 flex justify-end"><button type="button" disabled={exportingStock}
            onClick={() => void exportStock()} className="rounded-lg border border-outline-variant px-3 py-2 text-sm">
            {exportingStock ? 'Đang xuất…' : 'Xuất Excel tồn kho'}
          </button></div>
          <ListToolbar search={{ value: search, onChange: (v) => {
                setSearch(v)
                setPage(1)
              }, placeholder: "Tìm theo mã hoặc tên sản phẩm..." }} onClear={() => { setSearch(''); setStockFilter(''); setCategory(''); setPage(1) }}>
<FilterSelect label="Nhóm hàng" value={category} onChange={v => { setCategory(v); setPage(1) }} options={[{ value: '', label: 'Tất cả nhóm hàng' }, ...categories]} />
<FilterSelect
              label="Tình trạng tồn kho"
              value={stockFilter}
              onChange={(v) => {
                setStockFilter(v)
                setPage(1)
              }}
              options={[
                { value: '', label: 'Tất cả tồn kho' },
                { value: 'sellable', label: 'Còn hàng để bán' },
                { value: 'unsellable', label: 'Hết hàng để bán' },
                { value: 'physical', label: 'Còn tồn thực tế' },
                { value: 'empty', label: 'Không còn tồn thực tế' },
              ]}
            />
      </ListToolbar>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col mt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
                  <tr>

                    <th className="min-w-60 py-3 px-3 font-medium">Sản phẩm</th>
                    <th className="py-3 px-3 font-medium text-right"><span title="Tổng số đang có trong kho, kể cả lô hết hạn hoặc bị khóa" className="cursor-help underline decoration-dotted underline-offset-4">Tồn kho</span></th>
                    <th className="py-3 px-3 font-medium text-right"><span title="Đã giữ cho các đơn đã xác nhận nhưng chưa giao hoặc chưa lấy" className="cursor-help underline decoration-dotted underline-offset-4">Giữ cho đơn</span></th>
                    <th className="py-3 px-3 font-medium text-right"><span title="Hàng còn hạn, đang hoạt động và chưa giữ cho đơn nào" className="cursor-help underline decoration-dotted underline-offset-4">Khả dụng</span></th>
                    <th className="py-3 px-3 font-medium text-right">Giá trị</th>
                    <th className="py-3 px-3 font-medium text-center">Hạn gần nhất</th>
                    <th className="py-3 px-3 font-medium text-center">Số lô</th>
                    <th className="py-3 px-4 font-medium text-center">Trạng thái</th>
                  <th scope="col" className="py-3 px-4 w-16 text-right font-medium">Thao tác</th>
                </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50 text-sm">
                  {summaryLoading && summaryItems.length === 0 ? (
                    <EmptyTableRow colSpan={9} message="Đang tải tồn kho..." className="text-slate-500 animate-pulse" />
                  ) : summaryItems.length === 0 ? (
                    <EmptyTableRow colSpan={9} message="Không có sản phẩm nào phù hợp." />
                  ) : (
                    summaryItems.map((item) => {
                      const nearest = daysUntil(item.nearestExpiryDate)
                      return (

                          <tr
                            key={item.storeProductId}
                            className="hover:bg-surface-container-low transition-colors cursor-pointer"
                            onClick={() => openProduct(item)}
                          >

                            <td className="py-3 px-3">
                              <div className="font-medium text-on-surface">{item.productName}</div>
                              <div className="font-mono text-xs text-on-surface-variant">{item.sku}</div>
                              <PackagingDescription packaging={item.displayPackaging} baseUnit={item.baseUnit} />
                            </td>
                            <td className="py-3 px-3 text-right font-semibold"><QuantityDisplay value={item.onHandBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="physical" physical={stockPhysical(item, 'onHand')} /></td>
                            <td className="py-3 px-3 text-right text-amber-700"><QuantityDisplay value={item.reservedBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="physical" physical={stockPhysical(item, 'reserved')} /></td>
                            <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-bold">
                              <QuantityDisplay value={item.sellableAvailableBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="physical" physical={stockPhysical(item, 'sellable')} />
                              {item.availableBaseQuantity !== item.sellableAvailableBaseQuantity && (
                                <div className="mt-1 text-xs font-normal text-on-surface-variant">
                                  <span>Tồn chưa giữ (gồm hàng chưa đủ điều kiện bán): </span>
                                  <QuantityDisplay value={item.availableBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="physical" physical={stockPhysical(item, 'unreserved')} />
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(item.stockValue)}</td>
                            <td className="py-3 px-3 text-center">
                              {item.nearestExpiryDate ? (
                                <div>
                                  <div>{formatDate(item.nearestExpiryDate)}</div>
                                  {nearest !== null && nearest <= EXPIRING_DAYS_DEFAULT ? (
                                    <div className="text-[11px] font-medium text-amber-700">{expiryLabel(nearest)}</div>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-slate-400">Không có hạn</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center tabular-nums">{item.lotCount}</td>
                            <td className="py-3 px-4 text-center">
                              {item.packaging && !item.packaging.confirmed ? (
                                <span className="text-xs font-semibold text-amber-800">Chưa xác nhận đóng gói</span>
                              ) : item.sellableAvailableBaseQuantity <= 0 ? (
                                <span className="bg-slate-100 text-slate-600 text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide whitespace-nowrap">Hết hàng</span>
                              ) : item.isLowStock ? (
                                <span className="inline-block min-w-44 max-w-56 bg-orange-100 text-orange-800 text-[11px] font-bold px-2 py-1 rounded">
                                  <span className="block">Sắp hết hàng</span>
                                  <span className="mt-1 block font-normal">Tối thiểu</span>
                                  <QuantityDisplay value={item.minStockLevelBase ?? 0} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="threshold" />
                                </span>
                              ) : (
                                <span className="bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide whitespace-nowrap">Còn hàng</span>
                              )}
                              {item.packaging?.confirmed && item.packaging.availableWholePackageCount === 0 && <p className="mt-1 text-xs text-amber-800">Không còn {unitLabel(item.displayPackaging?.unitCode) || 'quy cách'} nguyên để bán</p>}
                            </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap"><RowActionsMenu triggerLabel={`Thao tác tồn kho ${item.productName}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => openProduct(item) }, { label: 'Cấu hình nhập hàng', icon: 'settings', permissionCodes: ['STORE_PRODUCTS.UPDATE'], onClick: () => { setSelectedProduct(null); setPlanningSettings(item.storeProductId) } }]} /></td>
                </tr>

                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              totalPages={summary?.totalPages ?? 1}
              startIndex={(page - 1) * PAGE_SIZE}
              endIndex={Math.min(page * PAGE_SIZE, summary?.totalCount ?? 0)}
              totalCount={summary?.totalCount ?? 0}
              unitLabel="sản phẩm"
              goPrev={() => setPage((p) => Math.max(1, p - 1))}
              goNext={() => setPage((p) => Math.min(summary?.totalPages ?? 1, p + 1))}
              setPage={setPage}
            />
          </div>
        </section>
      ) : (
        <InventoryAlertsPage type={alertType} onTypeChange={setAlertType} onChanged={refreshAll} />
      )}

      {selectedProduct && (() => {
        const item = summaryItems.find(row => row.storeProductId === selectedProduct.storeProductId) ?? selectedProduct
        return <StockProductDetailModal key={item.storeProductId} item={item}
          lots={lotsByProduct[item.storeProductId]} pageSize={PAGE_SIZE}
          onClose={() => setSelectedProduct(null)}
          onLotPage={page => void loadLots(item.storeProductId, page)}
          onPackagingChanged={() => refreshAll()}
          onAdjustment={lot => openAdjustmentForLot(item, lot)}
          onLotStatus={(lot, next) => setLotToToggle({ lot, next })}
          onConfigure={has('STORE_PRODUCTS.UPDATE') ? () => {
            setSelectedProduct(null)
            setPlanningSettings(item.storeProductId)
          } : undefined} />
      })()}

      <StockAdjustmentModal
        target={adjustment?.target ?? null}
        defaultReason={adjustment?.reason}
        onClose={() => setAdjustment(null)}
        onDone={() => {
          setAdjustment(null)
          refreshAll()
        }}
      />

      <PermissionAction codes={["INVENTORY.CHANGE_LOT_STATUS"]}><ConfirmModal
        open={lotToToggle !== null}
        title={lotToToggle?.next === 'BLOCKED' ? 'Khóa lô hàng' : 'Mở khóa lô hàng'}
        message={
          lotToToggle?.next === 'BLOCKED'
            ? `Lô ${lotToToggle.lot.lotNumber ?? ''} sẽ không được giữ hàng hay bán cho đến khi mở khóa.`
            : `Lô ${lotToToggle?.lot.lotNumber ?? ''} sẽ được bán trở lại (nếu chưa hết hạn).`
        }
        confirmLabel={lotToToggle?.next === 'BLOCKED' ? 'Khóa lô' : 'Mở khóa'}
        tone={lotToToggle?.next === 'BLOCKED' ? 'danger' : 'primary'}
        busy={toggleBusy}
        onConfirm={confirmToggleLot}
        onClose={() => setLotToToggle(null)}
      /></PermissionAction>
      {planningSettings && <PlanningSettingsModal id={planningSettings} onClose={() => setPlanningSettings(null)} onSaved={() => { setPlanningSettings(null); refreshAll() }} />}
    </>
  )

  return (
    <div className="max-w-[1600px] mx-auto flex min-w-0 flex-col gap-space-md p-space-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <InventorySectionNav
          active={section}
          canReadInventory={canReadInventory}
          canReadReports={canReadReports}
        />
        {(section === 'stock' || section === 'alerts') && (
          <div className="flex flex-wrap items-center gap-2">
            {has('REPLENISHMENT.READ') && <Link to="/agent/inventory/replenishment" className="px-3 py-2 rounded-lg border border-emerald-200 text-emerald-700 bg-white text-sm font-medium">Kế hoạch nhập hàng</Link>}

          </div>
        )}
      </div>
      {section === 'history' ? <StockHistoryPage />
        : section === 'reports' ? (canReadReports ? <InventoryReportsPage /> : <p role="alert">Bạn chưa có quyền xem báo cáo kho.</p>)
        : stockContent}
    </div>
  )
}
