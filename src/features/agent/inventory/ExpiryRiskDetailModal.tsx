import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import type { ExpiryRiskItem } from '@/api/replenishmentApi'
import { stockApi, type StockLot } from '@/api/stockApi'
import { describeError } from '@/api/client'
import { usePermission } from '@/context/PermissionContext'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatDate, formatQty, formatQtyUnit, unitLabel } from '@/utils/units'
import { formatUnitCost, formatVnd } from '@/utils/money'
import { expiryRiskAnalysis, expiryRiskDeadline, expiryRiskStatus } from './expiryRiskDisplay'
import { LOT_STATUS_LABEL } from './stockLabels'

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant">{label}</dt><dd className="mt-1 font-semibold tabular-nums text-on-surface">{value}</dd></div>
}

export default function ExpiryRiskDetailModal({ item, historyDays, onClose }: { item: ExpiryRiskItem; historyDays: number; onClose: () => void }) {
  const { has } = usePermission()
  const [showOptions, setShowOptions] = useState(false)
  const [showLot, setShowLot] = useState(false)
  const [lot, setLot] = useState<StockLot | null>(null)
  const [lotError, setLotError] = useState<string | null>(null)
  const [lotLoading, setLotLoading] = useState(false)
  const treatment = useRef<HTMLElement>(null)
  const { expired, unavailable, available, ratio, expectedSales, cost } = expiryRiskAnalysis(item)
  const quantity = (value: number | null) => value == null ? 'Chưa xác định' : formatQtyUnit(value, item.baseUnit)
  const risk = item.atRiskBaseQuantity
  const riskColor = expired ? 'text-rose-600' : risk == null ? 'text-on-surface-variant' : risk > 0 ? 'text-amber-700' : 'text-emerald-600'
  const suggestions = expired ? [
    'Ngừng xuất bán lô đã hết hạn, tách riêng và kiểm tra lượng tồn thực tế.',
    'Liên hệ nhà cung cấp để xem xét trả hàng hoặc xử lý theo quy trình kho.',
    'Rà soát đơn đang giữ hàng và bố trí lô thay thế còn hạn.',
  ] : unavailable ? [
    'Kiểm tra nguyên nhân giữ / khóa lô hoặc xác nhận đóng gói trước khi xem xét xuất bán.',
    'Đối chiếu chất lượng, hạn dùng và điều kiện kinh doanh của lô.',
    'Liên hệ nhà cung cấp để xem xét đổi trả hàng khi cần.',
  ] : risk == null ? [
    'Kiểm tra lịch sử bán và số lượng tồn thực tế để bổ sung cơ sở dự báo.',
    'Theo dõi hạn dùng và ưu tiên xuất theo FEFO khi lô đủ điều kiện bán.',
    'Đối chiếu nhu cầu thực tế trước khi quyết định thay đổi kế hoạch nhập.',
  ] : risk === 0 ? [
    'Tiếp tục xuất hàng theo FEFO khi lô đủ điều kiện bán.',
    'Theo dõi nhu cầu và lượng tồn để cập nhật dự báo trước hạn dùng.',
  ] : [
    'Ưu tiên xuất bán lô này khi còn đủ điều kiện kinh doanh và sử dụng an toàn.',
    'Xem xét giảm hoặc tạm hoãn kế hoạch nhập thêm sản phẩm.',
    'Liên hệ nhà cung cấp để xem xét đổi trả hàng.',
  ]

  async function loadLot() {
    setShowLot(true)
    setLotLoading(true)
    setLotError(null)
    try { setLot(await stockApi.getLot(item.inventoryLotId)) }
    catch (error) { setLotError(describeError(error, 'Không tải được thông tin lô hàng.')) }
    finally { setLotLoading(false) }
  }

  return <>
    <DetailModal open onClose={onClose} title="Chi tiết rủi ro hạn dùng" widthClassName="max-w-2xl">
      <ModalLayout header={<div className="space-y-1 pr-8">
        <h3 className="text-lg font-semibold">Chi tiết rủi ro hạn dùng</h3>
        <p className="text-sm font-semibold">{item.productName}</p>
        <p className="text-xs text-on-surface-variant">{item.sku} · Lô {item.lotNumber ?? 'Không số lô'}</p>
      </div>} footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="rounded-lg border border-outline-variant px-3 py-2 text-sm" onClick={onClose}>Đóng</button>
        {has('INVENTORY.READ') && <button type="button" className="rounded-lg border border-outline-variant px-3 py-2 text-sm" onClick={() => void loadLot()}>Xem lô hàng</button>}
        <button type="button" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary" onClick={() => {
          setShowOptions(true)
          treatment.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
          treatment.current?.focus({ preventScroll: true })
        }}>Xem phương án xử lý</button>
      </div>} bodyClassName="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${expired ? 'bg-rose-50 text-rose-700' : risk == null ? 'bg-slate-100 text-slate-600' : risk > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>{expiryRiskStatus(item)}</span>
          <span className={`text-sm font-semibold ${expired ? 'text-rose-600' : 'text-amber-700'}`}>{expiryRiskDeadline(item)}</span>
        </div>
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Metric label="Hạn sử dụng" value={formatDate(item.expiryDate)} />
          <Metric label="Tồn thực tế" value={quantity(item.onHandBaseQuantity)} />
          <Metric label="Đã giữ" value={quantity(item.reservedBaseQuantity)} />
          <Metric label="Có thể bán" value={quantity(available)} />
          <Metric label="Dự kiến tiêu thụ" value={quantity(expectedSales)} />
          <Metric label={unavailable ? 'Lượng tồn cần xử lý' : 'Dự kiến tồn khi hết hạn'} value={quantity(risk)} />
        </dl>

        <section aria-label="Phân tích lượng tồn rủi ro" className="space-y-3">
          <h4 className="text-sm font-semibold">Phân tích lượng tồn rủi ro</h4>
          <div className="flex items-center justify-between gap-2 text-sm"><span className="text-on-surface-variant">{unavailable ? 'Tỷ lệ tồn rủi ro' : 'Tỷ lệ tồn có thể bán rủi ro'}</span>
            <strong className={riskColor}>{ratio == null ? 'Chưa xác định' : `${formatQty(Math.round(ratio * 10) / 10)}%`}</strong></div>
          {ratio == null ? <div className="h-5 rounded-md bg-surface-container-high" aria-label="Chưa xác định tỷ lệ rủi ro" /> : <div className="flex h-5 overflow-hidden rounded-md bg-emerald-500" role="meter" aria-label="Tỷ lệ tồn rủi ro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio}>
            <div style={{ width: `${100 - ratio}%` }} />
            <div className={expired ? 'bg-rose-500' : 'bg-amber-500'} style={{ width: `${ratio}%` }} />
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
            <span><span className="text-emerald-600">●</span> Dự kiến bán: {quantity(expectedSales)}</span>
            <span><span className={riskColor}>●</span> Rủi ro: {quantity(risk)}</span>
          </div>
          {!unavailable && item.reservedBaseQuantity > 0 && <p className="text-xs text-on-surface-variant">Tỷ lệ được tính trên phần tồn chưa giữ cho đơn.</p>}
        </section>

        <section aria-label="Giá trị hàng có rủi ro" className="space-y-3 border-t border-outline-variant pt-4">
          <h4 className="text-sm font-semibold">Giá trị hàng có rủi ro</h4>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Giá vốn bình quân</dt><dd className="text-right font-semibold">{cost == null ? 'Chưa xác định' : `${formatUnitCost(cost)}/${unitLabel(item.baseUnit)}`}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Số lượng rủi ro</dt><dd className="text-right font-semibold">{quantity(risk)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Giá trị rủi ro ước tính</dt><dd className={`text-right text-lg font-bold ${riskColor}`}>{item.atRiskValue == null ? 'Chưa xác định' : formatVnd(item.atRiskValue)}</dd></div>
          </dl>
        </section>

        <section aria-label="Cơ sở dự báo" className="space-y-3 border-t border-outline-variant pt-4">
          <h4 className="text-sm font-semibold">Cơ sở dự báo</h4>
          <div className="space-y-1 rounded-lg bg-surface-container-low p-3 text-xs text-on-surface-variant">
            <p>{expired ? 'Lô đã hết hạn: toàn bộ tồn thực tế được tính là lượng có rủi ro, không đưa vào dự báo bán.' : item.dataStatus === 'HELD_STOCK' ? 'Lô đang giữ / khóa: toàn bộ tồn thực tế được tính là lượng có rủi ro.' : 'Ước tính theo FEFO, ưu tiên xuất bán các lô có hạn sử dụng gần nhất và dựa trên nhu cầu bán dự báo.'}</p>
            <p>Lịch sử bán {historyDays} ngày; chưa xét hệ số mùa vụ. Với lô đủ điều kiện bán, dự báo áp dụng cho phần chưa giữ cho đơn.</p>
            <p>Kết quả chỉ mang tính ước tính, không phải số lượng hàng chắc chắn sẽ hết hạn.</p>
          </div>
          {risk == null && <p className="flex items-start gap-2 text-xs text-amber-700"><AlertTriangle size={15} className="shrink-0" />{item.dataStatus === 'PACKAGING_UNVERIFIED' ? 'Cần xác nhận đóng gói và điều kiện bán trước khi dự báo.' : 'Chưa đủ lịch sử để xác định lượng tiêu thụ và lượng rủi ro.'}</p>}
        </section>

        <section ref={treatment} tabIndex={-1} aria-label="Đề xuất xử lý" className="space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-primary">
          <h4 className="text-sm font-semibold">Đề xuất xử lý</h4>
          <ul className="space-y-3 text-xs">{suggestions.map(text => <li key={text} className="flex items-start gap-2"><CheckCircle2 size={15} className="shrink-0 text-emerald-600" /><span>{text}</span></li>)}</ul>
          {showOptions && <div className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-3 text-xs">
            <p className="font-semibold">Phương án xử lý lô {item.lotNumber ?? item.inventoryLotId}</p>
            <p>{expired || unavailable ? 'Đối chiếu tồn thực tế, các đơn đang giữ hàng và tình trạng chất lượng. Ghi nhận kết quả kiểm tra trước khi thực hiện trả hàng hoặc điều chỉnh kho theo quy trình.' : 'Kiểm tra nhu cầu và các lô còn hạn để ưu tiên xuất theo FEFO. Trao đổi với nhà cung cấp về điều kiện đổi trả, đồng thời rà soát các kế hoạch nhập chưa thực hiện.'}</p>
            <div className="flex flex-wrap gap-3">
              {has('INVENTORY.READ') && <Link className="font-semibold text-primary underline" to={`/agent/inventory/stock-card?storeProductId=${encodeURIComponent(item.storeProductId)}&inventoryLotId=${encodeURIComponent(item.inventoryLotId)}`}>Xem lịch sử lô hàng</Link>}
              {has('REPLENISHMENT.READ') && <Link className="font-semibold text-primary underline" to="/agent/inventory/planning?section=purchase-plans">Rà soát kế hoạch nhập</Link>}
            </div>
          </div>}
        </section>
      </ModalLayout>
    </DetailModal>

    {showLot && <DetailModal open title="Chi tiết lô hàng" onClose={() => setShowLot(false)} widthClassName="max-w-xl"><ModalLayout header={<div className="pr-8"><h3 className="text-lg font-semibold">Chi tiết lô hàng</h3><p className="mt-1 text-sm">{item.productName} · {item.lotNumber ?? 'Không số lô'}</p></div>} footer={<button type="button" className="rounded-lg border border-outline-variant px-4 py-2 text-sm" onClick={() => setShowLot(false)}>Đóng</button>}>
      {lotLoading ? <p role="status" className="text-sm text-on-surface-variant">Đang tải lô hàng…</p> : lotError ? <p role="alert" className="text-sm text-rose-700">{lotError} <button type="button" className="underline" onClick={() => void loadLot()}>Thử lại</button></p> : lot && <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Metric label="Số lô" value={lot.lotNumber ?? 'Không số lô'} /><Metric label="Trạng thái" value={LOT_STATUS_LABEL[lot.status] ?? lot.status} />
        <Metric label="Ngày sản xuất" value={formatDate(lot.manufacturingDate)} /><Metric label="Hạn sử dụng" value={formatDate(lot.expiryDate)} />
        <Metric label="Tồn thực tế" value={formatQtyUnit(lot.quantityOnHand, item.baseUnit)} /><Metric label="Đã giữ" value={formatQtyUnit(lot.quantityReserved, item.baseUnit)} />
      </dl>}
    </ModalLayout></DetailModal>}
  </>
}
