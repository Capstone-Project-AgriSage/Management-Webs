import { useEffect, useState } from 'react'
import { Calculator, CheckCircle2 } from 'lucide-react'
import { describeError } from '@/api/client'
import { replenishmentApi, type ReplenishmentPreview, type ReplenishmentPreviewRequest } from '@/api/replenishmentApi'
import { formatQtyUnit } from '@/utils/units'
import { displayPackagingUnit, type DisplayPackaging } from '@/utils/packagingHierarchy'

export default function DemandPlanningPreview({ id, request, packaging, enabled }: {
  id: string; request: ReplenishmentPreviewRequest | null; packaging: DisplayPackaging; enabled: boolean
}) {
  const key = JSON.stringify([id, request])
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: ReplenishmentPreview; error?: string } | null>(null)
  useEffect(() => {
    const [productId, input] = JSON.parse(key) as [string, ReplenishmentPreviewRequest | null]
    if (!input) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      replenishmentApi.preview(productId, input, controller.signal).then(data => {
        if (!controller.signal.aborted) setResult({ key, data })
      }).catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: describeError(error, 'Không tải được kết quả xem trước.') })
      })
    }, 350)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [key, retry])
  const current = result?.key === key ? result : null
  const data = current?.data
  const item = data?.item
  const fixed = request?.method === 'MIN_MAX'
  const quantity = (value: number | null | undefined, suffix = '') => {
    if (!item || value == null) return 'Chưa xác định'
    const conversion = packaging.conversionToBase
    const validPackaging = Number.isSafeInteger(conversion) && conversion > 0
    return formatQtyUnit(value / (validPackaging ? conversion : 1), validPackaging ? displayPackagingUnit(packaging) : item.baseUnit) + suffix
  }
  const line = (label: string, value: string, highlight = false) => <div className="flex items-baseline justify-between gap-4">
    <dt className={highlight ? 'font-semibold' : 'text-on-surface-variant'}>{label}</dt>
    <dd className={`text-right font-semibold tabular-nums ${highlight ? 'text-emerald-600' : ''}`}>{value}</dd>
  </div>
  return <section aria-label="Xem trước kết quả tính toán" className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 text-sm">
    <div className="flex items-center justify-between gap-3">
      <h4 className="flex items-center gap-2 font-semibold"><Calculator size={15} className="text-emerald-600" />Kết quả tính toán</h4>
      <span className="text-xs text-on-surface-variant">{fixed ? 'Thủ công' : 'Tự động'}</span>
    </div>
    {!request ? <p role="status" className="text-xs text-on-surface-variant">{fixed
      ? 'Nhập mức tồn hợp lệ; tồn mục tiêu phải lớn hơn hoặc bằng tồn tối thiểu.'
      : 'Nhập thời gian chờ từ 0–365 ngày, dự trữ thêm từ 1–90 ngày và mức tồn dự phòng hợp lệ.'}</p>
      : current?.error ? <div role="alert" className="text-sm text-rose-700">{current.error}<button type="button" className="ml-2 underline" onClick={() => { setResult(null); setRetry(v => v + 1) }}>Thử lại</button></div>
      : !item || !data ? <p role="status" className="text-xs text-on-surface-variant">Đang tính kết quả xem trước…</p>
      : <>
        {!fixed && <p className={`flex items-center gap-2 text-xs ${item.dataStatus === 'INSUFFICIENT_HISTORY' ? 'text-amber-700' : 'text-emerald-700'}`}>
          <CheckCircle2 size={13} className="shrink-0" />{item.dataStatus === 'INSUFFICIENT_HISTORY' ? 'Chưa đủ dữ liệu lịch sử bán hàng' : `Đủ dữ liệu lịch sử bán hàng trong ${item.observedDays} ngày`}
        </p>}
        <dl className="space-y-3">
          {!fixed && <>
            {line('Tốc độ bán trung bình', item.averageDailySales == null ? 'Chưa đủ lịch sử bán' : quantity(item.averageDailySales, '/ngày'))}
            {line('Tồn an toàn', quantity(item.averageDailySales == null && request.autoSafetyStock ? null : data.effectiveSafetyStockBase ?? request.safetyStockBase))}
          </>}
          {line('Ngưỡng cần nhập', quantity(data.orderThresholdBaseQuantity))}
          {line('Tồn mục tiêu', quantity(item.targetBaseQuantity))}
          <div className="space-y-3 border-t border-outline-variant pt-3">
            {line('Tồn có thể bán', quantity(item.sellableBaseQuantity))}
            {line('Đang chờ nhập', quantity(item.pendingBaseQuantity ?? 0))}
            {line('Đề xuất nhập hàng', item.purchasePackagingId ? quantity(item.suggestedBaseQuantity) : 'Chưa có quy cách mua', true)}
          </div>
        </dl>
        {item.suggestedBaseQuantity === 0 && <p className="text-xs text-on-surface-variant">Chưa cần nhập thêm hàng.</p>}
        {!fixed && item.dataStatus === 'INSUFFICIENT_HISTORY' && <p className="text-xs text-amber-700">Cần ít nhất 14 ngày theo dõi và 3 ngày có xuất bán. {request.fallbackMinStockLevelBase != null ? 'Đang dùng tồn tối thiểu dự phòng.' : 'Chỉ có thể đề xuất nếu có mục tiêu mùa vụ phù hợp.'}</p>}
        {!fixed && item.dataStatus === 'NO_DEMAND' && <p className="text-xs text-on-surface-variant">Lượng bán ròng bằng 0 trong lịch sử hiện tại.</p>}
        {item.seasons.length > 0 && <p className="text-xs text-on-surface-variant">Đã xét mùa vụ: {item.seasons.map(s => s.name).join(', ')}. Dùng mức mục tiêu cao nhất, không cộng trùng.</p>}
        {(item.pendingBaseQuantity ?? 0) > (item.incomingInTimeBaseQuantity ?? 0) && <p className="text-xs text-amber-700">Có hàng chờ nhập dự kiến về muộn; kiểm tra tiến độ giao hàng.</p>}
        {!enabled && <p className="text-xs text-amber-700">Đây là kết quả mô phỏng. Bật đề xuất nhập hàng và lưu cấu hình để áp dụng.</p>}
      </>}
  </section>
}
