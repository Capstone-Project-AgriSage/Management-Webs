import { useEffect, useRef, useState } from 'react'
import { describeError } from '@/api/client'
import { replenishmentApi, type ReplenishmentPreview, type ReplenishmentPreviewRequest } from '@/api/replenishmentApi'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import { formatDate, formatQtyUnit } from '@/utils/units'
import { displayPackagingUnit, type DisplayPackaging } from '@/utils/packagingHierarchy'
import { planningPackaging } from './replenishmentDisplay'

export default function DemandPlanningPreview({ id, request, packaging, enabled, onResult }: {
  id: string; request: ReplenishmentPreviewRequest | null; packaging: DisplayPackaging; enabled: boolean
  onResult?: (result: { requestKey: string; data: ReplenishmentPreview }) => void
}) {
  const resultCallback = useRef(onResult)
  useEffect(() => { resultCallback.current = onResult }, [onResult])
  const key = JSON.stringify([id, request])
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: ReplenishmentPreview; error?: string } | null>(null)
  useEffect(() => {
    const [productId, input] = JSON.parse(key) as [string, ReplenishmentPreviewRequest | null]
    if (!input) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      replenishmentApi.preview(productId, input, controller.signal).then(data => {
        if (!controller.signal.aborted) { setResult({ key, data }); resultCallback.current?.({ requestKey: JSON.stringify(input), data }) }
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
    const unit = validPackaging ? displayPackagingUnit(packaging) : item.baseUnit
    const converted = validPackaging && (conversion !== 1 || packaging.unitCode !== item.baseUnit)
    return <span className="inline-block tabular-nums">
      <span className="block whitespace-nowrap">{formatQtyUnit(value / (validPackaging ? conversion : 1), unit)}{suffix}</span>
      {converted && <span className="mt-0.5 block text-xs font-normal text-on-surface-variant">{formatQtyUnit(value, item.baseUnit)}{suffix}</span>}
    </span>
  }
  return <section aria-label="Xem trước kết quả tính toán" className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 space-y-3">
    <div className="flex items-center justify-between gap-3"><h4 className="font-semibold text-on-surface">Kết quả tính toán</h4><span className="text-xs text-on-surface-variant">Tự động</span></div>
    {!request ? <p role="status" className="text-sm text-slate-500">Nhập thời gian chờ từ 0–365 ngày, dự trữ thêm từ 1–90 ngày và số lượng tồn hợp lệ để xem kết quả.</p>
      : current?.error ? <div role="alert" className="text-sm text-rose-700">{current.error}<button type="button" className="ml-2 underline" onClick={() => { setResult(null); setRetry(v => v + 1) }}>Thử lại</button></div>
      : !item || !data ? <p role="status" className="text-sm text-slate-500">Đang tính kết quả xem trước…</p>
      : <>
        <p className={`text-sm ${item.dataStatus === 'INSUFFICIENT_HISTORY' ? 'text-amber-700' : 'text-emerald-700'}`}>{item.dataStatus === 'INSUFFICIENT_HISTORY' ? 'Chưa đủ dữ liệu lịch sử bán hàng' : `Đủ dữ liệu lịch sử bán hàng trong ${item.observedDays} ngày`}</p>
        <p className="text-xs text-slate-500">Lịch sử {formatDate(data.fromDate)} – {formatDate(data.toDate)}: {item.observedDays} ngày theo dõi, {item.saleDays} ngày có xuất bán. Chưa lưu cấu hình.</p>
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-4"><dt>Phương pháp đang xem</dt><dd className="text-right font-semibold">{fixed ? 'Theo tồn kho cố định' : 'Theo tốc độ bán hàng'}</dd></div>
          <div className="flex justify-between gap-4"><dt>Tốc độ bán trung bình</dt><dd className="text-right font-semibold">{item.averageDailySales == null ? 'Chưa đủ lịch sử bán' : quantity(item.averageDailySales, '/ngày')}</dd></div>
          {!fixed && <div className="flex justify-between gap-4"><dt>Tồn an toàn</dt><dd className="text-right font-semibold">{quantity(item.averageDailySales == null && request.autoSafetyStock ? null : data.effectiveSafetyStockBase ?? request.safetyStockBase)}</dd></div>}
          <div className="flex justify-between gap-4"><dt>Ngưỡng cần nhập</dt><dd className="text-right font-semibold">{quantity(data.orderThresholdBaseQuantity)}</dd></div>
          <div className="flex justify-between gap-4"><dt>Tồn mục tiêu</dt><dd className="text-right font-semibold">{quantity(item.targetBaseQuantity)}</dd></div>
          <div className="flex justify-between gap-4"><dt>Tồn có thể bán</dt><dd className="text-right font-semibold">{quantity(item.sellableBaseQuantity)}</dd></div>
          <div className="flex justify-between gap-4"><dt>Đang chờ nhập</dt><dd className="text-right font-semibold">{quantity(item.pendingBaseQuantity ?? 0)}</dd></div>
          <div className="flex justify-between gap-4"><dt>Ngày dự kiến hết hàng</dt><dd className="text-right font-semibold">{item.estimatedStockoutDate ? formatDate(item.estimatedStockoutDate) : 'Chưa xác định'}</dd></div>
          <div className="flex justify-between gap-4 border-t border-emerald-200 pt-3"><dt className="font-semibold">Đề xuất nhập hàng</dt><dd className="text-right font-bold text-emerald-700">{item.purchasePackagingId
            ? <QuantityDisplay value={item.suggestedBaseQuantity} baseUnit={item.baseUnit} packaging={planningPackaging(item)} intent="purchase" />
            : 'Chưa có quy cách mua'}</dd></div>
        </dl>
        {item.dataStatus === 'INSUFFICIENT_HISTORY' && <p className="text-sm text-amber-800">Cần ít nhất 14 ngày theo dõi và 3 ngày có xuất bán để tính tốc độ bán. {fixed ? 'Đang dùng mức tồn kho cố định.' : request.fallbackMinStockLevelBase != null ? 'Đang dùng tồn tối thiểu dự phòng.' : 'Chưa có mức dự phòng; chỉ có thể đề xuất nếu có mục tiêu mùa vụ phù hợp.'}</p>}
        {item.dataStatus === 'NO_DEMAND' && <p className="text-sm text-slate-600">Lịch sử hiện tại có lượng bán ròng bằng 0; tốc độ bán được tính là 0.</p>}
        {item.seasons.length > 0 && <p className="text-sm text-slate-600">Đã xét mùa vụ: {item.seasons.map(s => s.name).join(', ')}. Dùng mức mục tiêu cao nhất, không cộng trùng.</p>}
        {item.suggestedBaseQuantity === 0 && <p className="text-sm text-slate-600">Chưa cần nhập thêm theo cấu hình đang xem và lượng hàng chờ nhập hiện tại.</p>}
        {(item.pendingBaseQuantity ?? 0) > (item.incomingInTimeBaseQuantity ?? 0) && <p className="text-sm text-amber-800">Có hàng chờ nhập chưa dự kiến về kịp thời gian cung ứng. Kiểm tra tiến độ giao hàng.</p>}
        {!enabled && <p className="text-sm text-amber-800">Đây là kết quả mô phỏng. Sản phẩm chỉ xuất hiện trong đề xuất khi bật “Bật đề xuất nhập hàng” và lưu cấu hình.</p>}
        <details className="border-t border-outline-variant pt-3 text-sm text-slate-600">
          <summary className="cursor-pointer">Cách hệ thống tính toán</summary>
          <div className="mt-3 space-y-2">
            <p>Tốc độ bán trung bình = lượng bán ròng ÷ số ngày theo dõi trong tối đa 90 ngày đã kết thúc. Đã trừ khách trả hàng và xét phiếu đảo.</p>
            {fixed ? <p>Ngưỡng cần nhập là tồn tối thiểu đã cấu hình; mục tiêu là mức cố định hoặc tồn tối thiểu nếu chưa đặt mục tiêu. Mùa vụ áp dụng mức cao hơn.</p> : <>
              <p>Tồn an toàn = tốc độ bán × thời gian chờ nhập, làm tròn lên đơn vị gốc.</p>
              <p>Ngưỡng cần nhập = tốc độ bán × thời gian chờ nhập + tồn an toàn.</p>
              <p>Tồn mục tiêu = tốc độ bán × (thời gian chờ nhập + số ngày dự trữ thêm) + tồn an toàn, làm tròn lên đơn vị gốc. Dùng mục tiêu mùa vụ nếu cao hơn.</p>
            </>}
            <p>Khi cần nhập: lấy tồn mục tiêu trừ tồn có thể bán và hàng đang chờ nhập, rồi làm tròn lên theo quy cách mua. Cần ít nhất 14 ngày theo dõi và 3 ngày có xuất bán; nếu thiếu, dùng mức dự phòng đã cấu hình.</p>
          </div>
        </details>
        <p className="text-xs text-on-surface-variant">Lượng nhập chính thức do người lập kế hoạch và người duyệt xác nhận.</p>
        <p className="text-xs text-slate-500">Kết quả dựa trên tồn và chứng từ hiện tại, có thể thay đổi khi phát sinh giao dịch.</p>
      </>}
  </section>
}
