import { Link } from 'react-router-dom'
import type { ExpiryRiskItem } from '@/api/replenishmentApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatDate, formatQtyUnit } from '@/utils/units'
import { formatVnd } from '@/utils/money'

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4"><dt className="text-xs text-on-surface-variant">{label}</dt><dd className="mt-2 text-xl font-semibold tabular-nums text-on-surface">{value}</dd></div>
}
const riskLabels: Record<string, string> = { EXPIRED: 'Đã hết hạn', HELD_STOCK: 'Lô đang giữ / khóa', INSUFFICIENT_HISTORY: 'Chưa đủ lịch sử', ESTIMATED: 'Ước tính theo FEFO' }
const lotLabels: Record<string, string> = { ACTIVE: 'Đang sử dụng', BLOCKED: 'Đã khóa', QUARANTINED: 'Cách ly', EXPIRED: 'Hết hạn' }
export default function InventoryAnalysisDetail({ item, historyDays, onClose }: { item: ExpiryRiskItem; historyDays: number; onClose: () => void }) {
  const status = riskLabels[item.dataStatus] ?? 'Chưa xác định'
  return <DetailModal open onClose={onClose} title={`Phân tích ${item.productName}`} widthClassName="max-w-3xl"><ModalLayout header={<div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wider text-primary">Phân tích rủi ro hạn dùng</p><h3 className="text-xl font-semibold text-on-surface">{item.productName}</h3><p className="text-sm text-on-surface-variant">SKU: {item.sku} · Đơn vị: {item.baseUnit}</p></div>} footer={<div className="flex flex-wrap items-center justify-between gap-3"><Link className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white" to={`/agent/inventory/stock-card?storeProductId=${item.storeProductId}`}>Xem thẻ kho sản phẩm</Link><button className="rounded-lg border border-outline-variant px-4 py-2 text-sm" onClick={onClose}>Đóng</button></div>} bodyClassName="space-y-5">
    <div className={`rounded-xl border p-4 ${item.atRiskBaseQuantity !== null && item.atRiskBaseQuantity > 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}><p className="font-semibold">{status}</p><p className="mt-1 text-sm">{item.dataStatus === 'EXPIRED' ? 'Lô đã hết hạn. Kiểm tra và xử lý lượng tồn theo quy trình kho.' : item.dataStatus === 'INSUFFICIENT_HISTORY' ? 'Chưa đủ dữ liệu để dự báo lượng không bán hết trước hạn.' : 'Đối chiếu lượng hàng thực tế, hạn dùng và lịch sử bán trước khi quyết định xử lý.'}</p></div>
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Metric label="Tồn thực tế" value={formatQtyUnit(item.onHandBaseQuantity, item.baseUnit)} /><Metric label="Đã giữ cho đơn" value={formatQtyUnit(item.reservedBaseQuantity, item.baseUnit)} /><Metric label="Lượng có rủi ro" value={item.atRiskBaseQuantity === null ? 'Chưa xác định' : formatQtyUnit(item.atRiskBaseQuantity, item.baseUnit)} /><Metric label="Giá trị có rủi ro" value={item.atRiskValue === null ? 'Chưa xác định' : formatVnd(item.atRiskValue)} />
    </dl>
    <section className="space-y-3 rounded-xl border border-outline-variant p-4"><h4 className="font-semibold">Cơ sở phân tích</h4><dl className="grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-on-surface-variant">Số lô</dt><dd className="mt-1 font-medium">{item.lotNumber ?? 'Không số lô'}</dd></div><div><dt className="text-on-surface-variant">Hạn sử dụng</dt><dd className="mt-1 font-medium">{formatDate(item.expiryDate)}</dd></div><div><dt className="text-on-surface-variant">Trạng thái lô</dt><dd className="mt-1 font-medium">{lotLabels[item.lotStatus] ?? item.lotStatus}</dd></div></dl><p className="text-sm text-on-surface-variant">Dự báo theo {historyDays} ngày lịch sử bán và nguyên tắc xuất hàng hết hạn trước (FEFO). Chưa xét hệ số mùa vụ. Lô hết hạn, lô cách ly và lô khóa tính toàn bộ lượng còn tồn. Với lô đủ điều kiện bán, dự báo áp dụng cho phần chưa giữ cho đơn.</p></section>
  </ModalLayout></DetailModal>
}
