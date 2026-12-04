import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { replenishmentApi, type ReplenishmentItem, type SeasonalRule } from '@/api/replenishmentApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import StatusBadge from '@/components/ui/StatusBadge'
import { usePermission } from '@/context/PermissionContext'
import { formatDate } from '@/utils/units'
import { replenishmentPriorityLabels } from './replenishmentPriority'
import { planningPackaging } from './replenishmentDisplay'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import { stockPhysical } from './stockDisplay'
import type { QuantityIntent } from '@/utils/quantityDisplay'
import { inventoryPlanningPath } from './inventoryPlanningNavigation'
import { seasonalRuleTiming } from './seasonalRuleDisplay'

const suggestionsPath = inventoryPlanningPath + '?section=suggestions'

function Quantity({ value, row, baseUnit, intent = 'demand' }: { value: number | null; row?: ReplenishmentItem; baseUnit: string; intent?: QuantityIntent }) {
  if (value === null) return <dd className="mt-1 text-sm text-on-surface-variant">Chưa xác định</dd>
  const packaging = row ? planningPackaging(row) : null
  return <dd className="mt-1 space-y-1 tabular-nums">
    <QuantityDisplay className="font-semibold" value={value} baseUnit={baseUnit}
      packaging={intent === 'physical' ? row?.displayPackaging : packaging} intent={intent}
      physical={row && intent === 'physical' ? stockPhysical(row, 'sellable') : null} />
  </dd>
}

export default function SeasonalRuleDetail({ rule, onClose, onEdit }: { rule: SeasonalRule; onClose: () => void; onEdit?: () => void }) {
  const { has } = usePermission()
  const canReadPlanning = has('REPLENISHMENT.READ')
  const [planning, setPlanning] = useState<{ ruleId: string; rows: Record<string, ReplenishmentItem>; failed: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!canReadPlanning) return
    const controller = new AbortController()
    // Forecast includes products with enough stock; suggestions omits those rows.
    void Promise.allSettled(rule.items.map(item => replenishmentApi.list('forecast', {
      storeProductId: item.storeProductId, page: 1, pageSize: 1,
    }, controller.signal))).then(results => {
      if (controller.signal.aborted) return
      const rows: Record<string, ReplenishmentItem> = {}
      let failed = false
      results.forEach((result, index) => {
        const row = result.status === 'fulfilled' ? result.value.items.find(item => item.storeProductId === rule.items[index].storeProductId) : undefined
        if (row) rows[row.storeProductId] = row
        else failed = true
      })
      setPlanning({ ruleId: rule.id, rows, failed })
    })
    return () => controller.abort()
  }, [rule, canReadPlanning, attempt])
  const loaded = canReadPlanning && planning?.ruleId === rule.id ? planning : null
  const timing = seasonalRuleTiming(rule)
  const targets = rule.items.map(item => {
    const row = loaded?.rows[item.storeProductId]
    const target = item.targetStockLevelBase ?? row?.targetBaseQuantity ?? null
    return { item, row, target, covered: row && target !== null ? row.sellableBaseQuantity >= target : null }
  })
  const complete = loaded && !loaded.failed && targets.every(item => item.covered !== null)
  const needsKnown = loaded && !loaded.failed && targets.every(item => item.row?.suggestedBaseQuantity != null)
  const needs = targets.filter(item => (item.row?.suggestedBaseQuantity ?? 0) > 0).length
  const covered = targets.filter(item => item.covered === true).length
  return <DetailModal open title={'Quy tắc ' + rule.name} onClose={onClose} widthClassName="max-w-3xl">
    <ModalLayout header={<div className="space-y-2 pr-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Quy tắc nhập hàng theo mùa vụ</p>
      <h3 className="text-xl font-semibold">{rule.name}</h3>
      <p className="text-sm text-on-surface-variant">{rule.cropType === 'RICE' ? 'Lúa' : rule.cropType} · {rule.region || 'Khu vực phục vụ của cửa hàng'}</p>
    </div>} footer={<div className="flex flex-wrap justify-end gap-3">
      <button className="rounded-lg border border-outline-variant px-4 py-2 text-sm" onClick={onClose}>Đóng</button>
      {onEdit && <button className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold" onClick={onEdit}>Sửa quy tắc</button>}
      {canReadPlanning && <Link className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white" to={suggestionsPath}>Xem đề xuất nhập</Link>}
    </div>} bodyClassName="space-y-5">
      <div className="flex items-center justify-between gap-3"><StatusBadge label={rule.isActive ? 'Đang bật' : 'Ngừng áp dụng'} className={rule.isActive ? 'text-emerald-700' : ''} /><StatusBadge label={timing.phase} /></div>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3">{[
        ['Sản phẩm áp dụng', rule.items.length, ''],
        ['Cần nhập hàng', needsKnown ? needs : '—', 'text-amber-600'],
        ['Đủ tồn mục tiêu', complete ? covered : '—', 'text-emerald-600'],
      ].map(([label, value, color]) => <div key={label} className="rounded-xl bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant sm:text-sm">{label}</dt><dd className={'mt-2 text-2xl font-semibold ' + color}>{value}</dd></div>)}</dl>
      <section className="space-y-3"><h4 className="font-semibold">Thời gian áp dụng</h4>
        <div className="space-y-5 rounded-xl border border-outline-variant p-4">
          <div className="pt-2" aria-label={'Hôm nay ' + formatDate(timing.today) + '. ' + timing.phase}>
            <p className="mb-3 text-center text-sm font-semibold text-amber-600">Hôm nay · {formatDate(timing.today)}</p>
            <div className="relative mx-2 h-3 rounded-full bg-emerald-600/70" aria-hidden="true">
              <div className="h-full rounded-l-full bg-amber-500" style={{ width: timing.preparationPercent + '%' }} />
              {timing.todayInRange && <span className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-amber-500 shadow" style={{ left: timing.todayPosition + '%' }} />}
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">{[
              ['Chuẩn bị', timing.preparationDate], ['Bắt đầu vụ', rule.startsOn], ['Kết thúc vụ', rule.endsOn],
            ].map(([label, date]) => <div key={label} className="rounded-lg bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{formatDate(date)}</dd></div>)}</dl>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Thời gian chuẩn bị</dt><dd className="font-semibold">{rule.prepareDays} ngày</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">{timing.phase === 'Đã kết thúc' ? 'Trạng thái mùa vụ' : timing.daysUntilStart > 0 ? 'Còn đến mùa vụ' : 'Còn đến kết thúc vụ'}</dt><dd className="font-semibold">{timing.phase === 'Đã kết thúc' ? timing.phase : (timing.daysUntilStart > 0 ? timing.daysUntilStart : timing.daysUntilEnd) + ' ngày'}</dd></div>
          </dl>
        </div>
      </section>
      <section className="space-y-3 border-t border-outline-variant pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Sản phẩm ưu tiên nhập hàng ({rule.items.length})</h4>{canReadPlanning && <Link className="text-sm font-semibold text-primary hover:underline" to={suggestionsPath}>Xem đề xuất nhập →</Link>}</div>
        {canReadPlanning && !loaded && <p role="status" className="text-sm text-on-surface-variant">Đang tải tồn kho và đề xuất nhập...</p>}
        {loaded?.failed && <p role="alert" className="text-sm text-amber-700">Không tải được đầy đủ dữ liệu kế hoạch. <button className="underline" onClick={() => { setPlanning(null); setAttempt(value => value + 1) }}>Thử lại</button></p>}
        {!canReadPlanning && <p className="text-sm text-on-surface-variant">Bạn chưa có quyền xem tồn kho và đề xuất nhập trong kế hoạch.</p>}
        {targets.map(({ item, row, target, covered: enough }) => {
          const percent = row && target !== null && target > 0 ? Math.max(0, row.sellableBaseQuantity / target * 100) : enough ? 100 : null
          const quantities: [string, number | null][] = [
            ['Tồn có thể bán', row?.sellableBaseQuantity ?? null], ['Tồn mục tiêu cơ sở', target],
            ['Hàng dự kiến về kịp', row?.incomingInTimeBaseQuantity ?? null], ['Đề xuất nhập bổ sung', row?.suggestedBaseQuantity ?? null],
          ]
          return <article key={item.storeProductId} className="space-y-4 rounded-xl border border-outline-variant p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="font-semibold">{item.productName}</h5><p className="mt-1 text-xs text-on-surface-variant">{item.sku}{row?.purchaseUnit ? ' · ' + row.purchaseUnit : ''}</p></div><span className={'text-xs font-semibold ' + (item.priority === 'HIGH' ? 'text-amber-600' : 'text-on-surface-variant')}>Ưu tiên {replenishmentPriorityLabels[item.priority ?? 'MEDIUM'].toLocaleLowerCase('vi-VN')}</span></div>
            <dl className="grid grid-cols-2 gap-4 border-t border-outline-variant pt-4 text-sm">{quantities.map(([label, value]) => <div key={label}><dt className="text-xs text-on-surface-variant">{label}</dt><Quantity value={value} row={row} baseUnit={item.baseUnit}
              intent={label === 'Có thể bán' ? 'physical' : label === 'Tồn mục tiêu cơ sở' ? 'demand' : 'purchase'} /></div>)}</dl>
            {item.targetStockLevelBase === null && <p className="text-xs text-on-surface-variant">Dùng tồn mục tiêu theo kế hoạch nhập hàng hiện tại.</p>}
            {percent !== null && <div className="space-y-2 border-t border-outline-variant pt-3">
              <div className="flex justify-between gap-3 text-xs"><span>Tồn có thể bán so với mục tiêu</span><strong>{percent.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%</strong></div>
              <div role="progressbar" aria-label={'Mức tồn ' + item.productName} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} className="h-1.5 overflow-hidden rounded-full bg-surface-container-high"><div className={'h-full ' + (enough ? 'bg-emerald-600' : 'bg-amber-500')} style={{ width: Math.min(100, percent) + '%' }} /></div>
              <p className={'text-xs ' + (enough ? 'text-emerald-600' : 'text-amber-600')}>{enough ? 'Đã đủ tồn mục tiêu' : 'Tồn kho chưa đáp ứng mục tiêu'}</p>
            </div>}
          </article>
        })}
        {!rule.items.length && <p className="text-sm text-on-surface-variant">Chưa có sản phẩm trong quy tắc.</p>}
      </section>
      <aside className="space-y-2 rounded-xl bg-surface-container-low p-4 text-sm">
        <h4 className="font-semibold">Cách quy tắc hoạt động</h4>
        <p>Trong thời gian chuẩn bị và mùa vụ, hệ thống ưu tiên các sản phẩm thiếu tồn trong danh sách đề xuất nhập hàng.</p>
        <p>Nếu nhiều quy tắc cùng áp dụng, hệ thống dùng mức tồn mục tiêu cao nhất, không cộng trùng nhu cầu nhập.</p>
        <p>Chỉ số cần nhập hàng và lượng đề xuất theo kế hoạch hiện tại, đã xét hàng chờ nhập và cấu hình sản phẩm. Tồn mục tiêu cơ sở và tỷ lệ tồn thể hiện mục tiêu của quy tắc này.</p>
        <p>Quy tắc không tự động tạo kế hoạch nhập hoặc thay đổi tồn kho.</p>
        {!rule.isActive && <p className="font-semibold">Quy tắc đang ngừng áp dụng nên không tác động đến đề xuất hiện tại.</p>}
      </aside>
    </ModalLayout>
  </DetailModal>
}
