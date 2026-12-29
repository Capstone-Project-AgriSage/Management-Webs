import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { describeError } from '@/api/client'
import { stockApi, type StockCard, type StockLot, type StockSummaryItem } from '@/api/stockApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ProductThumb from '@/components/ui/ProductThumb'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import SectionTabs from '@/components/ui/SectionTabs'
import ServerPagination from '@/components/ui/ServerPagination'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import { formatVnd, formatUnitCost } from '@/utils/money'
import LotPackagingModal from './LotPackagingModal'
import LotTraceModal from './LotTraceModal'
import StockAdjustmentRequests from './StockAdjustmentRequests'
import { formatDate, formatDateTime, formatQtyUnit, monthStartInput, todayInput, unitLabel } from '@/utils/units'
import { formatStockQuantity, stockPhysical } from './stockDisplay'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import { displayPackagingUnit, packagingDescription } from '@/utils/packagingHierarchy'
import './stockProductDetail.css'
import { LOT_STATUS_BADGE_CLASS, LOT_STATUS_LABEL, MOVEMENT_TYPE_LABEL, daysUntil, expiryLabel } from './stockLabels'

export interface StockDetailLots {
  loading: boolean
  items: StockLot[]
  error: string | null
  page: number
  totalCount: number
  totalPages: number
}

interface Props {
  item: StockSummaryItem
  lots?: StockDetailLots
  pageSize: number
  onClose: () => void
  onLotPage: (page: number) => void
  onAdjustment: (lot: StockLot) => void
  onLotStatus: (lot: StockLot, next: 'ACTIVE' | 'BLOCKED') => void
  onConfigure?: () => void
  onPackagingChanged?: () => void
}

type DetailTab = 'lots' | 'card' | 'settings'
const borderedPanel = 'rounded-xl border border-outline-variant bg-surface-container-low p-3 sm:p-4'
const secondaryAction = 'agrisage-button inline-flex min-h-9 items-center rounded-lg border border-outline-variant px-3 py-1.5 text-sm font-semibold text-primary hover:bg-surface-container-high'

export default function StockProductDetailModal({ item, lots, pageSize, onClose, onLotPage, onAdjustment, onLotStatus, onConfigure, onPackagingChanged }: Props) {
  const [tab, setTab] = useState<DetailTab>('lots')
  const navigate = useNavigate()
  const [tracedLot, setTracedLot] = useState<StockLot | null>(null)
  const [requestsLot, setRequestsLot] = useState<StockLot | null>(null)
  const [packagingAction, setPackagingAction] = useState<{ lot: StockLot; mode: 'confirm' | 'open' } | null>(null)
  const tabId = useId()
  const tabs = [
    { id: 'lots', label: `Lô hàng (${lots?.totalCount ?? item.lotCount})` },
    { id: 'card', label: 'Thẻ kho' },
    { id: 'settings', label: 'Cấu hình' },
  ] as const
  const packaging = item.displayPackaging
  const displayUnit = displayPackagingUnit(packaging) || unitLabel(item.baseUnit) || 'đơn vị cơ sở'
  const ratio = packaging?.conversionToBase ?? 1
  const quantity = (value: number) => formatStockQuantity(value, item)
  const averageCost = item.onHandBaseQuantity > 0 ? formatUnitCost(item.stockValue / item.onHandBaseQuantity * ratio) : '—'
  const packagingText = packagingDescription(packaging, item.baseUnit) ?? (packaging ? `${formatQtyUnit(ratio, item.baseUnit)}/${displayUnit}` : 'Theo đơn vị cơ sở')
  const status = item.packaging && !item.packaging.confirmed ? 'Chưa xác nhận đóng gói' : item.sellableAvailableBaseQuantity <= 0 ? 'Hết hàng để bán' : item.isLowStock ? 'Tổng tồn bán được thấp' : 'Còn hàng'
  const statusColor = item.sellableAvailableBaseQuantity <= 0 ? 'text-on-surface-variant' : item.isLowStock ? 'text-amber-700' : 'text-primary'
  const minimum = item.minStockLevelBase == null ? 'Chưa thiết lập' : quantity(item.minStockLevelBase)
  const maximum = item.maxStockLevelBase == null ? 'Chưa thiết lập' : quantity(item.maxStockLevelBase)

  return (
    <DetailModal open title={`Tồn kho — ${item.productName}`} onClose={onClose} panelClassName="stock-product-detail">
      <ModalLayout header={<div className="flex items-center gap-3 pr-5">
        <ProductThumb src={item.imageUrl} alt={item.productName} className="size-14 rounded-xl sm:size-16" />
        <div className="min-w-0">
          <h2 className="wrap-break-word text-base font-bold text-on-surface">{item.productName}</h2>
          {item.description && <p className="line-clamp-1 text-sm text-on-surface-variant">{item.description}</p>}
          <p className="wrap-break-word text-xs text-on-surface-variant">SKU {item.sku}</p>
          <p className={`mt-1 text-xs font-semibold ${statusColor}`}>{status}</p>
        </div>
      </div>}>
        <dl aria-label="Tổng hợp tồn kho" className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-[repeat(2,minmax(0,1fr))] sm:gap-3 lg:grid-cols-4">
          <Metric label="Tồn kho" value={<QuantityDisplay value={item.onHandBaseQuantity} baseUnit={item.baseUnit} packaging={packaging} intent="physical" physical={stockPhysical(item, 'onHand')} />}
            detail={packaging && `Quy cách: ${packagingText}`} />
          <Metric label="Có thể bán" value={<QuantityDisplay value={item.sellableAvailableBaseQuantity} baseUnit={item.baseUnit} packaging={packaging} intent="physical" physical={stockPhysical(item, 'sellable')} />}
            detail={`Giữ cho đơn ${item.packaging ? formatQtyUnit(item.reservedBaseQuantity, item.baseUnit) : quantity(item.reservedBaseQuantity)}`} accent />
          <Metric label="Giá vốn bình quân" value={averageCost} detail={`Trên mỗi ${displayUnit}`} />
          <Metric label="Giá trị tồn kho" value={formatVnd(item.stockValue)} />
        </dl>

        <SectionTabs<DetailTab> label="Chi tiết tồn kho" active={tab} onChange={setTab}
          items={tabs.map(entry => ({ ...entry, triggerId: `${tabId}-${entry.id}`, panelId: `${tabId}-panel` }))} />
        <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${tab}`}>
          {tab === 'lots' && <div className="space-y-3">
            {lots?.error ? <p role="alert" className={borderedPanel}>{lots.error}</p>
              : !lots || (lots.loading && lots.items.length === 0) ? <p aria-live="polite" className={borderedPanel}>Đang tải các lô...</p>
              : lots.items.length === 0 ? <p className={borderedPanel}>Sản phẩm này không có lô còn tồn kho.</p>
              : <div className="overflow-x-auto rounded-xl border border-outline-variant"><table className="stock-detail-lots w-full min-w-[1040px] text-left text-sm" aria-label="Danh sách lô hàng">
                <thead className="bg-surface-container-low text-xs text-on-surface-variant"><tr>{['Số lô', 'Trạng thái', 'Tồn kho', 'Giữ cho đơn', 'Có thể bán', 'Hạn sử dụng', 'Giá vốn', 'Giá trị tồn', 'Thao tác'].map(label => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-outline-variant">{lots.items.map(lot => {
                const expiryDays = daysUntil(lot.expiryDate)
                const expired = lot.isExpired || lot.status === 'EXPIRED' || (expiryDays !== null && expiryDays < 0)
                const p = lot.packaging
                const lotPackaging = p ? { ...packaging, unitCode: p.unitCode, conversionToBase: p.conversionToBase } : lot.displayPackaging ?? packaging
                const wholeReserved = p ? p.wholeReservedBaseQuantity / p.conversionToBase : null
                const lotQuantity = (value: number | undefined, whole: number | null, loose: number | null) => <QuantityDisplay
                  value={value} baseUnit={item.baseUnit} packaging={lotPackaging} intent="physical"
                  physical={p ? { confirmed: p.confirmed, whole, loose } : null} />
                return <tr key={lot.id}>
                  <td className="px-3 py-3 align-top"><p className="font-semibold">{lot.lotNumber ?? 'Không có số lô'}</p>
                    {lot.packaging && !lot.packaging.confirmed && <p className="mt-1 max-w-48 text-xs text-amber-800">Cần đối chiếu hàng nguyên quy cách và hàng lẻ trước khi bán.</p>}
                  </td>
                  <td className="px-3 py-3 align-top"><span className={`inline-flex whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${expired ? LOT_STATUS_BADGE_CLASS.EXPIRED : lot.packaging && !lot.packaging.confirmed ? 'bg-amber-50 text-amber-800' : LOT_STATUS_BADGE_CLASS[lot.status]}`}>{expired ? LOT_STATUS_LABEL.EXPIRED : lot.packaging && !lot.packaging.confirmed ? 'Chờ đối chiếu đóng gói' : LOT_STATUS_LABEL[lot.status]}</span></td>
                  <td className="px-3 py-3 align-top font-semibold tabular-nums">{lotQuantity(lot.quantityOnHand, p?.wholePackageCount ?? null, p?.looseBaseQuantity ?? null)}</td>
                  <td className="px-3 py-3 align-top font-semibold tabular-nums">{lotQuantity(lot.quantityReserved, wholeReserved, p?.looseReservedBaseQuantity ?? null)}</td>
                  <td className="px-3 py-3 align-top font-semibold tabular-nums">{lotQuantity(lot.sellableQuantity,
                    lot.status === 'ACTIVE' && !lot.isExpired ? p?.availableWholePackageCount ?? null : 0,
                    lot.status === 'ACTIVE' && !lot.isExpired ? p?.availableLooseBaseQuantity ?? null : 0)}</td>
                  <td className="whitespace-nowrap px-3 py-3 align-top">{lot.expiryDate ? formatDate(lot.expiryDate) : 'Không có hạn'}
                    {expiryDays !== null && expiryDays <= 30 && <span className="block text-xs font-medium text-amber-700">{expiryLabel(expiryDays)}</span>}</td>
                  <td className="whitespace-nowrap px-3 py-3 align-top font-semibold tabular-nums">{lot.averageUnitCost == null ? '—' : <>
                    {formatUnitCost(lot.averageUnitCost * ratio)}/{displayUnit}
                    {ratio !== 1 && <span className="block text-xs font-normal text-on-surface-variant">{formatUnitCost(lot.averageUnitCost)}/{unitLabel(item.baseUnit)}</span>}
                  </>}</td>
                  <td className="whitespace-nowrap px-3 py-3 align-top font-semibold tabular-nums">{formatVnd(lot.totalCostValue)}</td>
                  <td className="px-3 py-3 text-right align-top">
                      <RowActionsMenu triggerLabel={`Thao tác lô ${lot.lotNumber ?? item.productName}`} actions={[
                        { label: 'Xem lịch sử lô', icon: 'history', onClick: () => { onClose(); navigate(`/agent/inventory?section=history&tab=card&storeProductId=${item.storeProductId}&inventoryLotId=${lot.id}`) } },
                        { label: 'Truy xuất lô', icon: 'travel_explore', permissionCodes: ['INVENTORY.READ', 'ORDERS.READ'], onClick: () => setTracedLot(lot) },
                        ...(lot.packaging ? [{ label: 'Xác nhận đóng gói thực tế', icon: 'fact_check', permissionCodes: ['INVENTORY.CONFIRM_PACKAGING'], onClick: () => setPackagingAction({ lot, mode: 'confirm' }) }] : []),
                        ...(lot.quantityOnHand > 0 ? [{ label: 'Điều chỉnh kho', icon: 'inventory_2', permissionCodes: ['STOCK_ADJUSTMENTS.CREATE'], onClick: () => onAdjustment(lot) }] : []),
                        { label: 'Yêu cầu điều chỉnh', icon: 'fact_check', permissionCodes: ['INVENTORY.READ'], onClick: () => setRequestsLot(lot) },
                        ...(lot.quantityOnHand > 0 && lot.status === 'ACTIVE' && !expired ? [{ label: 'Khóa lô', icon: 'lock', tone: 'danger' as const, permissionCodes: ['INVENTORY.CHANGE_LOT_STATUS'], onClick: () => onLotStatus(lot, 'BLOCKED') }] : []),
                        ...(!expired && (lot.status === 'BLOCKED' || lot.status === 'QUARANTINED') ? [{ label: 'Mở khóa lô', icon: 'lock_open', permissionCodes: ['INVENTORY.CHANGE_LOT_STATUS'], onClick: () => onLotStatus(lot, 'ACTIVE') }] : []),
                      ]} />
                  </td>
                </tr>
              })}</tbody></table></div>}
            {lots && !lots.loading && !lots.error && <ServerPagination page={lots.page} pageSize={pageSize}
              totalCount={lots.totalCount} totalPages={lots.totalPages} unitLabel="lô hàng" onPageChange={onLotPage} />}
          </div>}

          {tab === 'card' && <StockCardPreview item={item} onClose={onClose} />}

          {tab === 'settings' && <section className={borderedPanel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Cấu hình tồn kho và nhập hàng</h3>
              {onConfigure && <button type="button" className={secondaryAction} onClick={onConfigure}>Chỉnh sửa cấu hình</button>}
            </div>
            <dl className="mt-2 divide-y divide-outline-variant text-sm">
              {[
                ['Đơn vị hiển thị', displayUnit],
                ['Quy cách đóng gói', packagingText],
                ['Tồn kho tối thiểu', minimum],
                ['Tồn kho tối đa', maximum],
                ['Điểm đặt hàng lại', item.replenishmentMethod === 'DEMAND_BASED' ? 'Theo nhu cầu bán' : minimum],
                ['Ưu tiên xuất kho', 'FEFO · Hạn gần xuất trước'],
              ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2.5">
                <dt className="text-on-surface-variant">{label}</dt><dd className="text-right font-semibold">{value}</dd>
              </div>)}
            </dl>
          </section>}
        </div>
      </ModalLayout>
      {packagingAction && <LotPackagingModal lot={packagingAction.lot} mode={packagingAction.mode}
        onClose={() => { setPackagingAction(null); onPackagingChanged?.() }} onSaved={() => { setPackagingAction(null); onPackagingChanged?.() }} />}
      {tracedLot && <LotTraceModal lot={tracedLot} onClose={() => setTracedLot(null)} onLeave={onClose} />}
      {requestsLot && <DetailModal open title={`Yêu cầu điều chỉnh — ${requestsLot.lotNumber ?? item.productName}`} onClose={() => setRequestsLot(null)}>
        <ModalLayout header={<h3 className="font-bold">Yêu cầu điều chỉnh — {requestsLot.lotNumber ?? item.productName}</h3>}>
          <StockAdjustmentRequests key={requestsLot.id} lotId={requestsLot.id} onChanged={onPackagingChanged} />
        </ModalLayout>
      </DetailModal>}
    </DetailModal>
  )
}

function Metric({ label, value, detail, accent = false }: { label: string; value: ReactNode; detail?: string | null; accent?: boolean }) {
  return <div className={borderedPanel}>
    <dt className="text-xs font-medium text-on-surface-variant">{label}</dt>
    <dd className={`mt-1 wrap-break-word text-base font-bold tabular-nums sm:text-lg ${accent ? 'text-primary' : 'text-on-surface'}`}>{value}</dd>
    {detail && <dd className="mt-1 text-xs text-on-surface-variant">{detail}</dd>}
  </div>
}

function StockCardPreview({ item, onClose }: { item: StockSummaryItem; onClose: () => void }) {
  const [card, setCard] = useState<StockCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const { storeProductId } = item
  const fromDate = monthStartInput()
  const toDate = todayInput()
  useBusinessDataRefresh(() => setRevision(value => value + 1), ['inventory'])

  useEffect(() => {
    const controller = new AbortController()
    stockApi.getStockCard({ storeProductId, fromDate, toDate, pageSize: 10 }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setCard(result); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(describeError(err, 'Không tải được thẻ kho.')) })
    return () => controller.abort()
  }, [storeProductId, fromDate, toDate, revision])

  return <section className={borderedPanel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="text-sm font-semibold">Thẻ kho sản phẩm</h3>
        <p className="mt-1 text-xs text-on-surface-variant">{formatDate(fromDate)} – {formatDate(toDate)}</p>
      </div>
      <Link className={secondaryAction} onClick={onClose}
        to={`/agent/inventory/history?tab=card&storeProductId=${storeProductId}`}>Mở thẻ kho đầy đủ</Link>
    </div>
    {error ? <p role="alert" className="mt-3 text-sm text-on-surface-variant">{error}</p>
      : !card ? <p className="mt-3 text-sm text-on-surface-variant" aria-live="polite">Đang tải thẻ kho...</p>
      : card.lines.length === 0 ? <p className="mt-3 text-sm text-on-surface-variant">Chưa có biến động kho trong kỳ này.</p>
      : <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[500px] text-left text-xs">
          <thead className="border-b border-outline-variant text-on-surface-variant"><tr>
            <th scope="col" className="py-2 pr-3">Giao dịch</th><th scope="col" className="pr-3">Nhập</th>
            <th scope="col" className="pr-3">Xuất</th><th scope="col" className="pr-3">Tồn sau</th><th scope="col">Người thực hiện</th>
          </tr></thead>
          <tbody className="divide-y divide-outline-variant">{card.lines.map((line, index) => <tr key={`${line.movementId}-${index}`}>
            <td className="py-2 pr-3">
              <p className="font-semibold">{line.movementNumber} · {MOVEMENT_TYPE_LABEL[line.movementType] ?? line.movementType}</p>
              <p className="text-on-surface-variant">{formatDateTime(line.postedAt)}</p>
            </td>
            <td className="pr-3">{line.inBaseQuantity ? <QuantityDisplay value={line.inBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="equivalent" signed /> : '—'}</td>
            <td className="pr-3">{line.outBaseQuantity ? <QuantityDisplay value={-line.outBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="equivalent" /> : '—'}</td>
            <td className="pr-3"><QuantityDisplay value={line.balanceBaseQuantity} baseUnit={item.baseUnit} packaging={item.displayPackaging} intent="equivalent" /></td>
            <td>{line.operatorName ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>
}
