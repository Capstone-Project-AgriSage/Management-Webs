import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Plus, Settings, Sprout } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { replenishmentApi, type ReplenishmentItem, type StorePlanningProduct } from '@/api/replenishmentApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatDate, formatQtyUnit, unitLabel } from '@/utils/units'
import { replenishmentPriorityLabels } from './replenishmentPriority'
import { planningBaseLabel, planningPackaging, planningQuantityLabel } from './replenishmentDisplay'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { stockPhysical } from './stockDisplay'
import { pendingPurchasePlansPath } from './inventoryPlanningNavigation'

interface Props {
  row: ReplenishmentItem
  onClose: () => void
  onConfigure?: () => void
  onCreatePlan?: () => void
}

function DetailLine({ label, children, highlight = false }: { label: string; children: ReactNode; highlight?: boolean }) {
  return <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
    <dt className="text-on-surface-variant">{label}</dt>
    <dd className={`text-right font-semibold ${highlight ? 'text-emerald-600' : 'text-on-surface'}`}>{children}</dd>
  </div>
}

export default function ReplenishmentDetailModal({ row, onClose, onConfigure, onCreatePlan }: Props) {
  const [product, setProduct] = useState<StorePlanningProduct | null>(null)
  const [configStatus, setConfigStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  useEffect(() => {
    const controller = new AbortController()
    replenishmentApi.product(row.storeProductId, controller.signal).then(result => {
      if (!controller.signal.aborted) { setProduct(result); setConfigStatus('loaded') }
    }).catch(() => { if (!controller.signal.aborted) setConfigStatus('failed') })
    return () => controller.abort()
  }, [row.storeProductId])

  const packaging = planningPackaging(row)
  const base = (value: number | null | undefined) => planningBaseLabel(value, row)
  const packages = (value: number | null | undefined) => planningQuantityLabel(value, row)
  const method = product?.replenishment.method ?? row.method
  const methodLabel = method === 'DEMAND_BASED' ? 'Theo tốc độ bán hàng' : method === 'MIN_MAX' ? 'Mức tồn kho cố định' : 'Chưa xác định'
  const priorityClass = row.priority === 'HIGH' ? 'bg-rose-100 text-rose-700' : row.priority === 'MEDIUM' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
  const reasons: Record<string, string> = { OUT_OF_STOCK: 'Hết hàng để bán', LOW_STOCK: 'Dưới ngưỡng tối thiểu', LEAD_TIME_RISK: 'Nguy cơ thiếu khi chờ nhập', SEASONAL: 'Mùa vụ', NEEDS_CONFIGURATION: 'Cần cấu hình' }
  const pending = row.pendingBaseQuantity ?? 0
  const unrounded = row.targetBaseQuantity == null ? null : Math.max(0, row.targetBaseQuantity - row.sellableBaseQuantity - pending)
  const rounded = unrounded != null && row.suggestedBaseQuantity != null && row.suggestedBaseQuantity > unrounded

  return <DetailModal open onClose={onClose} title="Chi tiết đề xuất nhập hàng" widthClassName="max-w-2xl">
    <ModalLayout header={<div className="space-y-1 pr-8">
      <h3 className="text-lg font-semibold">Chi tiết đề xuất nhập hàng</h3>
      <p className="font-semibold text-sm">{row.productName}</p>
      <PackagingDescription packaging={row.displayPackaging} baseUnit={row.baseUnit} />
      <p className="text-xs text-on-surface-variant">{row.sku}{packaging && ` · ${formatQtyUnit(packaging.conversionToBase, row.baseUnit)}/${unitLabel(packaging.unitCode)}`}</p>
    </div>} footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" onClick={onClose} className="rounded-lg border border-outline-variant px-4 py-2.5 text-sm font-medium">Đóng</button>
      {onCreatePlan && <button type="button" onClick={onCreatePlan} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary"><Plus size={16} />Lập kế hoạch nhập</button>}
    </div>} bodyClassName="space-y-5">
      <section aria-label="Lượng đề xuất nhập" className="rounded-xl bg-surface-container-low p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-medium text-on-surface-variant">Đề xuất nhập hàng</h4>
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${priorityClass}`}>Ưu tiên {replenishmentPriorityLabels[row.priority].toLowerCase()}</span></div>
        <p className="text-2xl font-bold text-emerald-600"><QuantityDisplay value={row.suggestedBaseQuantity} baseUnit={row.baseUnit} packaging={packaging} intent="purchase" /></p>
        <p className="text-sm">{row.reasonCodes.map(reason => reasons[reason] ?? reason).join(' · ') || 'Theo dõi'}</p>
      </section>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          { label: 'Có thể bán', value: <QuantityDisplay value={row.sellableBaseQuantity} baseUnit={row.baseUnit} packaging={row.displayPackaging} intent="physical" physical={stockPhysical(row, 'sellable')} />, note: null },
          { label: 'Tồn mục tiêu', value: <QuantityDisplay value={row.targetBaseQuantity} baseUnit={row.baseUnit} packaging={packaging} intent="demand" />, note: null },
          { label: 'Chờ nhập', value: pending > 0 ? <Link to={pendingPurchasePlansPath(row.storeProductId, row.productName)}
            aria-label={`Xem kế hoạch chờ nhập ${row.productName}`} className="text-primary underline decoration-dotted underline-offset-4">
            <QuantityDisplay value={pending} baseUnit={row.baseUnit} packaging={packaging} intent="purchase" /></Link>
            : <QuantityDisplay value={0} baseUnit={row.baseUnit} packaging={packaging} intent="purchase" />, note: null },
        ].map(item => <section key={item.label} aria-label={item.label} className="rounded-lg border border-outline-variant p-3 space-y-1">
          <h4 className="text-xs text-on-surface-variant">{item.label}</h4><p className="font-semibold">{item.value}</p>
          {item.note && <p className="text-xs text-on-surface-variant">{item.note}</p>}
        </section>)}
      </div>

      <section aria-label="Cơ sở tính đề xuất" className="space-y-2">
        <h4 className="text-sm font-semibold">Cơ sở tính đề xuất</h4>
        <dl className="rounded-xl bg-surface-container-low p-3">
          <DetailLine label="Tồn mục tiêu">{base(row.targetBaseQuantity)}</DetailLine>
          <DetailLine label="Tồn có thể bán">−{base(row.sellableBaseQuantity)}</DetailLine>
          <DetailLine label={pending === row.incomingInTimeBaseQuantity ? 'Hàng dự kiến về kịp' : 'Hàng chờ nhập'}>−{base(pending)}</DetailLine>
          <div className="mt-2 border-t border-outline-variant pt-2"><DetailLine label="Cần nhập bổ sung" highlight>{base(row.suggestedBaseQuantity)}{packaging && row.suggestedBaseQuantity != null && ` (${packages(row.suggestedBaseQuantity)})`}</DetailLine></div>
          {rounded && <p className="text-xs text-on-surface-variant">Lượng thiếu {base(unrounded)} được làm tròn lên theo quy cách mua.</p>}
        </dl>
        {row.explanation && <p className="text-xs text-on-surface-variant">{row.explanation}</p>}
      </section>

      <section aria-label="Thông tin nhập hàng" className="space-y-2">
        <h4 className="text-sm font-semibold">Thông tin nhập hàng</h4>
        <dl><DetailLine label="Nhà cung cấp ưu tiên">{row.preferredSupplierName || 'Chưa cấu hình'}</DetailLine>
          <DetailLine label="Thời gian chờ nhập">{row.leadTimeDays} ngày</DetailLine>
          {row.nextExpectedReceiptOn && <DetailLine label="Ngày dự kiến nhận sớm nhất">{formatDate(row.nextExpectedReceiptOn)}</DetailLine>}
          {row.suggestedOrderDate && <DetailLine label="Ngày nên đặt">{formatDate(row.suggestedOrderDate)}</DetailLine>}
        </dl>
      </section>

      <section aria-label="Cấu hình nhập hàng hiện tại" className="space-y-2 border-t border-outline-variant pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Cấu hình nhập hàng hiện tại</h4>
          {onConfigure && <button type="button" onClick={onConfigure} className="inline-flex items-center gap-1 text-xs font-medium text-primary"><Settings size={14} />Chỉnh sửa</button>}</div>
        <dl><DetailLine label="Phương pháp">{methodLabel}</DetailLine>
          {configStatus === 'loading' ? <p className="text-xs text-on-surface-variant" role="status">Đang tải cấu hình…</p> : configStatus === 'failed' ? <p className="text-xs text-amber-700">Không tải được cấu hình hiện tại.</p> : product && (method === 'DEMAND_BASED' ? <>
            <DetailLine label="Tồn an toàn">{product.replenishment.autoSafetyStock ? 'Tự động theo lịch sử bán hàng' : `${packages(product.replenishment.safetyStockBase)} (${base(product.replenishment.safetyStockBase)})`}</DetailLine>
            <DetailLine label="Dự trữ thêm">{product.replenishment.targetCoverageDays} ngày</DetailLine>
            <DetailLine label="Tồn tối thiểu dự phòng">{packages(product.replenishment.fallbackMinStockLevelBase)}</DetailLine>
          </> : <DetailLine label="Tồn mục tiêu">{packages(product.replenishment.targetStockLevelBase)}{product.replenishment.targetStockLevelBase != null && packaging && ` (${base(product.replenishment.targetStockLevelBase)})`}</DetailLine>)}
        </dl>
      </section>

      {row.seasons.length > 0 && <section aria-label="Quy tắc mùa vụ" className="space-y-3 border-t border-outline-variant pt-4">
        <h4 className="text-sm font-semibold">Quy tắc mùa vụ</h4>
        {row.seasons.map(season => <div key={season.id} className="rounded-lg bg-surface-container-low p-3 text-xs space-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold"><Sprout size={15} className="shrink-0 text-emerald-600" />{season.name}</p>
          <p className="text-on-surface-variant">{season.cropType}{season.region && ` · ${season.region}`}</p>
          <p className="text-on-surface-variant">{formatDate(season.startsOn)} – {formatDate(season.endsOn)}</p>
          <p className="text-on-surface-variant">Chuẩn bị trước {season.prepareDays} ngày · Ưu tiên {replenishmentPriorityLabels[season.priority ?? 'MEDIUM'].toLowerCase()}</p>
        </div>)}
      </section>}

      {row.dataStatus === 'INSUFFICIENT_HISTORY' && <div className="flex gap-2 text-sm"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /><div>
        <p className="font-medium text-amber-700">Chưa đủ dữ liệu dự báo</p>
        <p className="mt-1 text-xs text-on-surface-variant">{method === 'MIN_MAX' ? 'Đề xuất hiện tại dựa trên mức tồn kho cố định.' : method === 'DEMAND_BASED' ? 'Đề xuất hiện tại sử dụng mức tồn dự phòng và quy tắc mùa vụ nếu đã cấu hình.' : 'Kiểm tra cấu hình nhập hàng để xác định cơ sở đề xuất.'}</p>
      </div></div>}
      {row.warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs text-amber-800">{row.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}

      {row.forecast.length > 0 && <section className="space-y-3 border-t border-outline-variant pt-4">
        <h4 className="text-sm font-semibold">Nhu cầu dự báo mỗi ngày ({unitLabel(row.baseUnit)})</h4>
        <dl><DetailLine label="Bình quân/ngày">{base(row.averageDailySales)}</DetailLine><DetailLine label="Lượng bán ròng">{base(row.soldBaseQuantity)}</DetailLine>
          <DetailLine label="Theo dõi">{row.observedDays} ngày, {row.saleDays} ngày bán</DetailLine></dl>
        <div className="h-56 w-full"><ResponsiveContainer width="100%" height="100%"><LineChart data={row.forecast}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" tickFormatter={value => String(value).slice(5)} /><YAxis /><Tooltip /><Line type="stepAfter" dataKey="expectedBaseQuantity" name="Nhu cầu" stroke="#059669" dot={false} /></LineChart></ResponsiveContainer></div>
      </section>}
    </ModalLayout>
  </DetailModal>
}
