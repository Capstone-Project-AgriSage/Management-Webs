import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { describeError } from '@/api/client'
import { stockApi, type StockCard, type StockLot, type StockSummaryItem } from '@/api/stockApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ProductThumb from '@/components/ui/ProductThumb'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import SectionTabs from '@/components/ui/SectionTabs'
import ServerPagination from '@/components/ui/ServerPagination'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import { formatVnd } from '@/utils/money'
import { formatDate, formatDateTime, formatQtyUnit, monthStartInput, todayInput, unitLabel } from '@/utils/units'
import { formatStockQuantity } from './stockDisplay'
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
}

type DetailTab = 'lots' | 'card' | 'settings'
const borderedPanel = 'rounded-xl border border-outline-variant bg-surface-container-low p-3 sm:p-4'
const secondaryAction = 'agrisage-button inline-flex min-h-9 items-center rounded-lg border border-outline-variant px-3 py-1.5 text-sm font-semibold text-primary hover:bg-surface-container-high'

export default function StockProductDetailModal({ item, lots, pageSize, onClose, onLotPage, onAdjustment, onLotStatus, onConfigure }: Props) {
  const [tab, setTab] = useState<DetailTab>('lots')
  const tabId = useId()
  const tabs = [
    { id: 'lots', label: `Lô hàng (${lots?.totalCount ?? item.lotCount})` },
    { id: 'card', label: 'Thẻ kho' },
    { id: 'settings', label: 'Cấu hình' },
  ] as const
  const packaging = item.displayPackaging
  const displayUnit = unitLabel(packaging?.unitCode ?? item.baseUnit) || 'đơn vị cơ sở'
  const ratio = packaging?.conversionToBase ?? 1
  const quantity = (value: number) => formatStockQuantity(value, item)
  const averageCost = item.onHandBaseQuantity > 0 ? formatVnd(item.stockValue / item.onHandBaseQuantity * ratio) : '—'
  const packagingText = packaging ? `${formatQtyUnit(ratio, item.baseUnit)}/${displayUnit}` : 'Theo đơn vị cơ sở'
  const status = item.sellableAvailableBaseQuantity <= 0 ? 'Hết hàng để bán' : item.isLowStock ? 'Sắp hết hàng' : 'Còn hàng'
  const statusColor = item.sellableAvailableBaseQuantity <= 0 ? 'text-on-surface-variant' : item.isLowStock ? 'text-amber-700' : 'text-primary'
  const minimum = item.minStockLevelBase == null ? 'Chưa thiết lập' : quantity(item.minStockLevelBase)
  const maximum = item.maxStockLevelBase == null ? 'Chưa thiết lập' : quantity(item.maxStockLevelBase)

  return (
    <DetailModal open title={`Tồn kho — ${item.productName}`} onClose={onClose} widthClassName="max-w-2xl">
      <ModalLayout header={<div className="flex items-center gap-3 pr-5">
        <ProductThumb src={item.imageUrl} alt={item.productName} className="size-14 rounded-xl sm:size-16" />
        <div className="min-w-0">
          <h2 className="wrap-break-word text-base font-bold text-on-surface">{item.productName}</h2>
          {item.description && <p className="line-clamp-1 text-sm text-on-surface-variant">{item.description}</p>}
          <p className="wrap-break-word text-xs text-on-surface-variant">SKU {item.sku}</p>
          <p className={`mt-1 text-xs font-semibold ${statusColor}`}>{status}</p>
        </div>
      </div>}>
        <dl aria-label="Tổng hợp tồn kho" className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-[repeat(2,minmax(0,1fr))] sm:gap-3">
          <Metric label="Tồn thực tế" value={quantity(item.onHandBaseQuantity)}
            detail={packaging && `${formatQtyUnit(item.onHandBaseQuantity, item.baseUnit)} · ${packagingText}`} />
          <Metric label="Có thể bán" value={quantity(item.sellableAvailableBaseQuantity)}
            detail={`Đã giữ ${quantity(item.reservedBaseQuantity)}`} accent />
          <Metric label="Giá vốn bình quân" value={averageCost} detail={`Trên mỗi ${displayUnit}`} />
          <Metric label="Giá trị tồn kho" value={formatVnd(item.stockValue)} />
        </dl>

        <SectionTabs<DetailTab> label="Chi tiết tồn kho" active={tab} onChange={setTab}
          items={tabs.map(entry => ({ ...entry, triggerId: `${tabId}-${entry.id}`, panelId: `${tabId}-panel` }))} />
        <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${tab}`}>
          {tab === 'lots' && <div className="space-y-3">
            {lots?.error ? <p role="alert" className={borderedPanel}>{lots.error}</p>
              : !lots || (lots.loading && lots.items.length === 0) ? <p aria-live="polite" className={borderedPanel}>Đang tải các lô...</p>
              : lots.items.length === 0 ? <p className={borderedPanel}>Sản phẩm này chưa có lô nào.</p>
              : lots.items.map(lot => {
                const expiryDays = daysUntil(lot.expiryDate)
                return <article key={lot.id} className={borderedPanel}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
                    <div>
                      <p className="text-xs text-on-surface-variant">Số lô</p>
                      <h3 className="text-sm font-semibold">{lot.lotNumber ?? 'Không có số lô'}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-md px-2 py-1 text-xs font-semibold ${LOT_STATUS_BADGE_CLASS[lot.status]}`}>{LOT_STATUS_LABEL[lot.status]}</span>
                      <RowActionsMenu triggerLabel={`Thao tác lô ${lot.lotNumber ?? item.productName}`} actions={[
                        { label: 'Điều chỉnh kho', icon: 'inventory_2', permissionCodes: ['STOCK_ADJUSTMENTS.CREATE'], onClick: () => onAdjustment(lot) },
                        ...(lot.status === 'ACTIVE' ? [{ label: 'Khóa lô', icon: 'lock', permissionCodes: ['INVENTORY.CHANGE_LOT_STATUS'], onClick: () => onLotStatus(lot, 'BLOCKED') }] : []),
                        ...(lot.status === 'BLOCKED' || lot.status === 'QUARANTINED' ? [{ label: 'Mở khóa lô', icon: 'lock_open', permissionCodes: ['INVENTORY.CHANGE_LOT_STATUS'], onClick: () => onLotStatus(lot, 'ACTIVE') }] : []),
                      ]} />
                    </div>
                  </div>
                  <dl className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-[repeat(2,minmax(0,1fr))] sm:grid-cols-3">
                    <Field label="Tồn thực tế" value={quantity(lot.quantityOnHand)} />
                    <Field label="Đã giữ" value={quantity(lot.quantityReserved)} />
                    <Field label="Có thể bán" value={lot.sellableQuantity == null ? '—' : quantity(lot.sellableQuantity)} />
                    <Field label="Hạn sử dụng" value={<>{lot.expiryDate ? formatDate(lot.expiryDate) : 'Không có hạn'}
                      {expiryDays !== null && expiryDays <= 30 && <span className="block text-xs font-medium text-amber-700">{expiryLabel(expiryDays)}</span>}</>} />
                    <Field label={`Giá vốn BQ/${displayUnit}`} value={lot.averageUnitCost == null ? '—' : formatVnd(lot.averageUnitCost * ratio)} />
                    <Field label="Giá trị" value={formatVnd(lot.totalCostValue)} />
                  </dl>
                </article>
              })}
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
    </DetailModal>
  )
}

function Metric({ label, value, detail, accent = false }: { label: string; value: string; detail?: string | null; accent?: boolean }) {
  return <div className={borderedPanel}>
    <dt className="text-xs font-medium text-on-surface-variant">{label}</dt>
    <dd className={`mt-1 wrap-break-word text-base font-bold tabular-nums sm:text-lg ${accent ? 'text-primary' : 'text-on-surface'}`}>{value}</dd>
    {detail && <dd className="mt-1 text-xs text-on-surface-variant">{detail}</dd>}
  </div>
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0">
    <dt className="text-xs text-on-surface-variant">{label}</dt>
    <dd className="mt-0.5 wrap-break-word text-sm font-semibold tabular-nums">{value}</dd>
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
            <td className="pr-3">{line.inBaseQuantity ? formatStockQuantity(line.inBaseQuantity, item) : '—'}</td>
            <td className="pr-3">{line.outBaseQuantity ? formatStockQuantity(line.outBaseQuantity, item) : '—'}</td>
            <td className="pr-3">{formatStockQuantity(line.balanceBaseQuantity, item)}</td>
            <td>{line.operatorName ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>
}
