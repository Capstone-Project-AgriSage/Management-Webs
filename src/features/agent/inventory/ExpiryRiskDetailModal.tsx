import { useState } from 'react'
import { Info, ShieldAlert, AlertTriangle } from 'lucide-react'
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
import StockAdjustmentModal, { type AdjustmentTarget } from './StockAdjustmentModal'

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg bg-surface-container-low p-3"><dt className="text-xs text-on-surface-variant">{label}</dt><dd className="mt-1 font-semibold tabular-nums text-on-surface">{value}</dd></div>
}

export default function ExpiryRiskDetailModal({ item, historyDays, onClose, onChanged }: { item: ExpiryRiskItem; historyDays: number; onClose: () => void; onChanged: () => void }) {
  const { has } = usePermission()
  const [showLot, setShowLot] = useState(false)
  const [lot, setLot] = useState<StockLot | null>(null)
  const [lotError, setLotError] = useState<string | null>(null)
  const [lotLoading, setLotLoading] = useState(false)
  const [adjustment, setAdjustment] = useState<AdjustmentTarget | null>(null)
  const [preparingWriteOff, setPreparingWriteOff] = useState(false)
  const [writeOffError, setWriteOffError] = useState<string | null>(null)
  const { expired, unavailable, available, ratio, expectedSales, cost } = expiryRiskAnalysis(item)
  const quantity = (value: number | null) => value == null ? 'Chưa xác định' : formatQtyUnit(value, item.baseUnit)
  const risk = item.atRiskBaseQuantity
  const riskColor = expired ? 'text-rose-600' : risk == null ? 'text-on-surface-variant' : risk > 0 ? 'text-amber-700' : 'text-emerald-600'
  const canWriteOff = expired && item.onHandBaseQuantity > 0 && has('INVENTORY.READ') && has('STOCK_ADJUSTMENTS.CREATE')

  async function prepareWriteOff() {
    if (!canWriteOff || preparingWriteOff) return
    setPreparingWriteOff(true)
    setWriteOffError(null)
    try {
      const current = await stockApi.getLot(item.inventoryLotId)
      setAdjustment({ lotId: current.id, sku: current.sku, productName: current.productName,
        lotNumber: current.lotNumber, baseUnit: item.baseUnit, onHand: current.quantityOnHand,
        reserved: current.quantityReserved, averageUnitCost: current.averageUnitCost })
    } catch (error) {
      setWriteOffError(describeError(error, 'Không tải được số dư lô hàng để lập phiếu xuất hủy.'))
    } finally { setPreparingWriteOff(false) }
  }

  async function loadLot() {
    setShowLot(true)
    setLotLoading(true)
    setLotError(null)
    try { setLot(await stockApi.getLot(item.inventoryLotId)) }
    catch (error) { setLotError(describeError(error, 'Không tải được thông tin lô hàng.')) }
    finally { setLotLoading(false) }
  }

  return <>
    <DetailModal open onClose={onClose} busy={preparingWriteOff} title="Chi tiết rủi ro hạn dùng" widthClassName="max-w-2xl">
      <ModalLayout header={<div className="space-y-2 pr-8">
        <h3 className="text-lg font-semibold">Chi tiết rủi ro hạn dùng</h3>
        <p className="text-sm font-semibold">{item.productName}</p>
        <p className="text-xs text-on-surface-variant">{item.sku} · Lô {item.lotNumber ?? 'Không số lô'}</p>
      </div>} footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={preparingWriteOff} className="rounded-lg border border-outline-variant px-3 py-2 text-sm disabled:opacity-50" onClick={onClose}>Đóng</button>
        {has('INVENTORY.READ') && <button type="button" disabled={preparingWriteOff} className={`rounded-lg px-3 py-2 text-sm disabled:opacity-50 ${expired ? 'border border-outline-variant' : 'bg-primary font-semibold text-on-primary'}`} onClick={() => void loadLot()}>Xem lô hàng</button>}
        {canWriteOff && <button type="button" disabled={preparingWriteOff} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary disabled:opacity-50" onClick={() => void prepareWriteOff()}>{preparingWriteOff ? 'Đang tải…' : 'Lập phiếu xuất hủy'}</button>}
      </div>} bodyClassName="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${expired ? 'bg-rose-500/15 text-rose-600' : unavailable || risk == null ? 'bg-surface-container-high text-on-surface-variant' : 'bg-amber-500/15 text-amber-700'}`}>{expired ? 'Đã hết hạn' : unavailable ? expiryRiskStatus(item) : 'Sắp hết hạn'}</span>
          <span className={`text-sm font-semibold ${expired ? 'text-rose-600' : 'text-amber-700'}`}>{expiryRiskDeadline(item)}</span>
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <Metric label="Hạn sử dụng" value={formatDate(item.expiryDate)} />
          <Metric label="Tồn thực tế" value={quantity(item.onHandBaseQuantity)} />
          <Metric label="Đã giữ" value={quantity(item.reservedBaseQuantity)} />
          <Metric label="Có thể bán" value={quantity(available)} />
          <Metric label="Dự kiến tiêu thụ" value={quantity(expectedSales)} />
          <Metric label={unavailable ? 'Lượng tồn cần xử lý' : 'Lượng tồn rủi ro'} value={quantity(risk)} />
        </dl>

        <section aria-label="Phân tích lượng tồn rủi ro" className="space-y-3">
          <h4 className="text-sm font-semibold">Phân tích lượng tồn rủi ro</h4>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-on-surface-variant">Tỷ lệ tồn rủi ro</span>
            <strong className={riskColor}>{ratio == null ? 'Chưa xác định' : `${formatQty(Math.round(ratio * 10) / 10)}%`}</strong>
          </div>
          {ratio == null ? <div className="h-2 rounded-full bg-surface-container-high" aria-label="Chưa xác định tỷ lệ rủi ro" /> : <div className="flex h-2 overflow-hidden rounded-full bg-emerald-500" role="meter" aria-label="Tỷ lệ tồn rủi ro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio}>
            <div style={{ width: `${100 - ratio}%` }} />
            <div className={expired ? 'bg-rose-500' : 'bg-amber-400'} style={{ width: `${ratio}%` }} />
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
            <span>Dự kiến bán: {quantity(expectedSales)}</span><span>Rủi ro: {quantity(risk)}</span>
          </div>
          {!unavailable && item.reservedBaseQuantity > 0 && <p className="text-xs text-on-surface-variant">Tỷ lệ được tính trên phần tồn chưa giữ cho đơn.</p>}
          <dl className={`text-sm ${expired ? 'flex flex-wrap items-center justify-between gap-2' : 'space-y-1'}`}>
            <dt className="text-on-surface-variant">{unavailable ? 'Giá trị hàng cần xử lý' : 'Giá trị tồn rủi ro'}</dt>
            <dd className={`font-bold tabular-nums ${expired ? 'text-base text-rose-600' : 'text-on-surface'}`}>{item.atRiskValue == null ? 'Chưa xác định' : formatVnd(item.atRiskValue)}</dd>
          </dl>
        </section>

        <section aria-label={expired ? 'Lô hàng đã bị chặn bán' : unavailable ? 'Lô chưa đủ điều kiện bán' : 'Đang áp dụng FEFO'} className="border-t border-outline-variant pt-4">
          <div className="flex items-start gap-2">
            {expired ? <ShieldAlert size={16} className="mt-0.5 shrink-0 text-rose-600" /> : unavailable ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700" /> : <Info size={16} className="mt-0.5 shrink-0 text-on-surface-variant" />}
            <div className="space-y-1">
              <h4 className="text-sm font-semibold">{expired ? 'Lô hàng đã bị chặn bán' : unavailable ? 'Lô chưa đủ điều kiện bán' : 'Đang áp dụng FEFO'}</h4>
              <p className="text-xs leading-relaxed text-on-surface-variant">{expired
                ? 'Hàng đã hết hạn sử dụng. Cần đối chiếu tồn thực tế và lập phiếu xuất hủy để xử lý hàng còn trong kho. Phần đang giữ cho đơn cần được xử lý trước khi xuất hủy.'
                : unavailable ? 'Kiểm tra trạng thái lô và xác nhận đóng gói trước khi xuất bán. Đối chiếu chất lượng và lượng tồn thực tế để có phương án xử lý phù hợp.'
                : 'Hệ thống gợi ý xuất lô có hạn sử dụng gần nhất trong các lô đủ điều kiện bán; nhân viên xác nhận lô thực giao. Khi hết hạn, lô không được phép bán.'}</p>
            </div>
          </div>
        </section>
        <details className="border-t border-outline-variant pt-3 text-xs text-on-surface-variant">
          <summary className="cursor-pointer font-medium">Cơ sở tính toán</summary>
          <div className="mt-2 space-y-1 leading-relaxed">
            <p>{expired ? 'Toàn bộ tồn thực tế của lô hết hạn được tính là lượng cần xử lý; dự kiến tiêu thụ bằng 0.' : unavailable ? 'Lô chưa đủ điều kiện bán không được đưa vào dự báo tiêu thụ.' : `Ước tính theo lịch sử bán ${historyDays} ngày và FEFO, áp dụng cho phần chưa giữ cho đơn; chưa xét hệ số mùa vụ.`}</p>
            <p>Giá vốn bình quân: {cost == null ? 'Chưa xác định' : `${formatUnitCost(cost)}/${unitLabel(item.baseUnit)}`}.</p>
            {!unavailable && <p>Kết quả dự báo mang tính ước tính, không phải số lượng chắc chắn sẽ bán được trước hạn dùng.</p>}
          </div>
        </details>
        {risk == null && <p className="flex items-start gap-2 text-xs text-amber-700"><AlertTriangle size={15} className="shrink-0" />{item.dataStatus === 'PACKAGING_UNVERIFIED' ? 'Cần xác nhận đóng gói và điều kiện bán trước khi dự báo.' : 'Chưa đủ dữ liệu để xác định lượng rủi ro.'}</p>}
        {writeOffError && <p role="alert" className="text-sm text-rose-600">{writeOffError}</p>}
      </ModalLayout>
    </DetailModal>
    <StockAdjustmentModal target={adjustment} defaultReason="EXPIRED" writeOff onClose={() => setAdjustment(null)} onDone={() => { setAdjustment(null); onChanged(); onClose() }} />

    {showLot && <DetailModal open title="Chi tiết lô hàng" onClose={() => setShowLot(false)} widthClassName="max-w-xl"><ModalLayout header={<div className="pr-8"><h3 className="text-lg font-semibold">Chi tiết lô hàng</h3><p className="mt-1 text-sm">{item.productName} · {item.lotNumber ?? 'Không số lô'}</p></div>} footer={<button type="button" className="rounded-lg border border-outline-variant px-4 py-2 text-sm" onClick={() => setShowLot(false)}>Đóng</button>}>
      {lotLoading ? <p role="status" className="text-sm text-on-surface-variant">Đang tải lô hàng…</p> : lotError ? <p role="alert" className="text-sm text-rose-700">{lotError} <button type="button" className="underline" onClick={() => void loadLot()}>Thử lại</button></p> : lot && <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Metric label="Số lô" value={lot.lotNumber ?? 'Không số lô'} /><Metric label="Trạng thái" value={LOT_STATUS_LABEL[lot.status] ?? lot.status} />
        <Metric label="Ngày sản xuất" value={formatDate(lot.manufacturingDate)} /><Metric label="Hạn sử dụng" value={formatDate(lot.expiryDate)} />
        <Metric label="Tồn thực tế" value={formatQtyUnit(lot.quantityOnHand, item.baseUnit)} /><Metric label="Đã giữ" value={formatQtyUnit(lot.quantityReserved, item.baseUnit)} />
      </dl>}
    </ModalLayout></DetailModal>}
  </>
}
