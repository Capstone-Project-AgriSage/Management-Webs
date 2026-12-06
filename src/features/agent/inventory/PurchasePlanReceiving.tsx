import { Package } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ReceiptStatus } from '@/api/goodsReceiptsApi'
import type { PurchasePlan } from '@/api/purchasePlansApi'
import PermissionAction from '@/components/auth/PermissionAction'
import StatusBadge from '@/components/ui/StatusBadge'
import { RECEIPTS_BASE, RECEIPT_STATUS_LABEL } from '@/features/agent/purchases/receiptLabels'
import { vnDate } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import { formatQtyUnit } from '@/utils/units'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'

type PlanLine = PurchasePlan['lines'][number]
const panel = 'space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4'

function quantity(line: PlanLine, baseQuantity: number) {
  return <QuantityDisplay value={baseQuantity} baseUnit={line.baseUnit}
    packaging={line.purchaseUnit ? { ...line.displayPackaging, unitCode: line.purchaseUnit, conversionToBase: line.conversionToBase } : null} intent="purchase" />
}

function receiptProgress(plan: PurchasePlan) {
  const totals = new Map<string, number>()
  const snapshots = new Map<string, Map<string, number>>()
  const posted = plan.receipts.filter(receipt => receipt.status === 'CONFIRMED').sort((a, b) =>
    (a.confirmedAt ?? a.receivedAt).localeCompare(b.confirmedAt ?? b.receivedAt) || a.id.localeCompare(b.id))
  for (const receipt of posted) {
    for (const line of receipt.lines ?? []) {
      const net = Math.max(0, line.baseQuantity - (line.replacementBaseQuantity ?? 0))
      totals.set(line.storeProductId, (totals.get(line.storeProductId) ?? 0) + net)
    }
    snapshots.set(receipt.id, new Map(totals))
  }
  return snapshots
}

export default function PurchasePlanReceiving({ plan }: { plan: PurchasePlan }) {
  const lines = new Map(plan.lines.map(line => [line.storeProductId, line]))
  const progress = receiptProgress(plan)

  return <>
    <section className={panel}>
      <h4 className="font-semibold">Tiến độ nhận hàng</h4>
      <ul className="divide-y divide-outline-variant">
        {plan.lines.map(line => <li key={line.storeProductId} className="space-y-2 py-3 first:pt-0 last:pb-0">
          <div><p className="font-medium">{line.productName}</p><p className="text-xs text-on-surface-variant">{line.sku}</p><PackagingDescription packaging={line.displayPackaging} baseUnit={line.baseUnit} /></div>
          <dl className="grid grid-cols-3 gap-2 rounded-lg bg-surface-container-low p-3 text-sm">
            <div><dt className="text-on-surface-variant">Số lượng đặt</dt><dd className="font-semibold">{quantity(line, line.orderedBaseQuantity)}</dd></div>
            <div><dt className="text-on-surface-variant">Đã nhập</dt><dd className="font-semibold text-primary">{quantity(line, line.receivedBaseQuantity)}</dd></div>
            <div><dt className="text-on-surface-variant">Còn lại</dt><dd className="font-semibold">{quantity(line, Math.max(0, line.orderedBaseQuantity - line.receivedBaseQuantity))}</dd></div>
          </dl>
          <p className="text-xs text-on-surface-variant">Đơn giá dự kiến {line.estimatedUnitCost == null ? '—' : formatVnd(line.estimatedUnitCost) + '/' + line.purchaseUnit}</p>
        </li>)}
      </ul>
    </section>
    <section className={panel}>
      <h4 className="font-semibold">Các đợt nhận hàng</h4>
      {plan.receipts.length === 0 ? <p className="flex items-center justify-center gap-2 py-3 text-sm text-on-surface-variant"><Package size={16} aria-hidden="true" />Chưa có đợt nhận hàng</p> :
        <ol className="space-y-3">
          {plan.receipts.map((receipt, index) => {
            const cumulative = progress.get(receipt.id)
            return <li key={receipt.id} className="rounded-lg border border-outline-variant p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Package size={18} className="mt-0.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Lần {index + 1} · Phiếu nhập {receipt.receiptNumber}</p>
                    <p className="text-on-surface-variant">{vnDate(receipt.receivedAt)}</p>
                  </div>
                </div>
                <StatusBadge label={RECEIPT_STATUS_LABEL[receipt.status as ReceiptStatus] ?? receipt.status} size="xs" />
              </div>
              {(receipt.lines ?? []).map((received, lineIndex) => {
                const line = lines.get(received.storeProductId)
                const amount = line ? quantity(line, received.baseQuantity) : formatQtyUnit(received.baseQuantity, received.baseUnit ?? '')
                return <div key={received.storeProductId + ':' + lineIndex} className="mt-2 flex flex-wrap justify-between gap-2">
                  <span>{line?.productName ?? received.productName ?? 'Sản phẩm ngoài kế hoạch'}</span>
                  <span className={cumulative ? 'font-semibold text-primary' : 'font-medium'}>
                    {cumulative ? '+' : ''}{amount}
                  </span>
                </div>
              })}
              {cumulative && <div className="mt-3 space-y-2 rounded-lg bg-surface-container-low p-3">
                {plan.lines.map(line => {
                  const received = cumulative.get(line.storeProductId) ?? 0
                  const remaining = Math.max(0, line.orderedBaseQuantity - received)
                  return <div key={line.storeProductId} className="space-y-1">
                    {plan.lines.length > 1 && <p className="font-medium">{line.productName}</p>}
                    <p className="flex flex-wrap items-center justify-between gap-2">
                      <span>Đã nhập {quantity(line, received)} / {quantity(line, line.orderedBaseQuantity)}</span>
                      <StatusBadge label={remaining === 0 ? 'Đã nhận đủ' : received > 0 ? 'Nhận một phần' : 'Chờ nhận'} size="xs" />
                    </p>
                    <p className="flex justify-between gap-2"><span>Còn chờ nhận</span><strong>{quantity(line, remaining)}</strong></p>
                  </div>
                })}
              </div>}
              {receipt.status === 'DRAFT' && <p className="mt-2 text-on-surface-variant">Tiến độ cập nhật khi phiếu được ghi sổ.</p>}
              <PermissionAction codes={['GOODS_RECEIPTS.READ']}>
                <Link className="mt-2 inline-block font-medium text-primary underline" to={RECEIPTS_BASE + '/' + receipt.id}
                  aria-label={`Xem phiếu nhập ${receipt.receiptNumber}`}>Xem phiếu nhập</Link>
              </PermissionAction>
            </li>
          })}
        </ol>}
    </section>
  </>
}
