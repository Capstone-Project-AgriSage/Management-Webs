import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { describeError } from '@/api/client'
import { stockApi, type LotTrace, type StockLot } from '@/api/stockApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ServerPagination from '@/components/ui/ServerPagination'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import { formatDate, formatDateTime, formatQtyUnit } from '@/utils/units'
import { RECEIPT_STATUS_LABEL } from '@/features/agent/purchases/receiptLabels'
import type { ReceiptStatus } from '@/api/goodsReceiptsApi'
import { LOT_STATUS_LABEL } from './stockLabels'

const PAGE_SIZE = 10
// Both directions share this label, so the sign must show: stock found is not stock destroyed.
const ADJUSTED = 'Điều chỉnh, xuất hủy'
const cell = 'px-3 py-2.5 align-top'
const linkClass = 'font-medium text-primary hover:underline'

function Phone({ value }: { value: string | null }) {
  return value ? <a className="whitespace-nowrap text-primary underline" href={`tel:${value.replace(/[^+0-9]/g, '')}`}>{value}</a>
    : <span className="text-on-surface-variant">Chưa có số điện thoại</span>
}

function Table({ label, head, children, minWidth }: { label: string; head: string[]; children: ReactNode; minWidth: string }) {
  return <div className="overflow-x-auto rounded-xl border border-outline-variant">
    <table aria-label={label} className={`w-full text-left text-sm ${minWidth}`}>
      <thead className="bg-surface-container-low text-xs text-on-surface-variant"><tr>
        {head.map(title => <th key={title} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-outline-variant/50">{children}</tbody>
    </table>
  </div>
}

/** Where a lot came from and which customers still have it, for when a supplier or a customer reports a bad lot. */
export default function LotTraceModal({ lot, onClose, onLeave }: { lot: StockLot; onClose: () => void; onLeave: () => void }) {
  const [trace, setTrace] = useState<LotTrace | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [holdingOnly, setHoldingOnly] = useState(true)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  useBusinessDataRefresh(() => setRevision(value => value + 1), ['inventory'])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    stockApi.getLotTrace(lot.id, { holdingOnly, page, pageSize: PAGE_SIZE }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setTrace(result); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(describeError(err, 'Không truy xuất được lô hàng.')) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [lot.id, holdingOnly, page, revision])

  const quantity = (value: number) => formatQtyUnit(value, trace?.baseUnit ?? '')
  const leave = () => { onClose(); onLeave() }
  const totals = trace?.totals
  const summary: [string, number, string?][] = totals ? [
    ['Đã nhập', totals.received],
    ['Còn trong kho', totals.onHand],
    ['Khách đang giữ', totals.withCustomers, `${totals.holdingOrderCount} trên ${totals.orderCount} đơn`],
    ['Đang trên đường giao', totals.inDelivery],
  ] : []
  // Only the flows that happened; together they explain the stock left.
  const others: [string, number][] = totals ? ([
    ['Đã xuất theo đơn', totals.issued], ['Khách trả, nhập lại kho', totals.restocked],
    ['Khách trả, không nhập lại', totals.writtenOffReturns], [ADJUSTED, totals.adjusted],
    ['Tồn không có phiếu nhập', totals.unrecorded],
  ] as [string, number][]).filter(([, value]) => value !== 0) : []

  return <DetailModal open title={`Truy xuất lô ${lot.lotNumber ?? ''}`} onClose={onClose} widthClassName="max-w-5xl">
    <ModalLayout header={<div className="pr-8">
      <h3 className="text-lg font-semibold">Truy xuất lô {lot.lotNumber ?? 'không có số lô'}</h3>
      <p className="text-sm text-on-surface-variant">{lot.productName} · {lot.expiryDate ? `HSD ${formatDate(lot.expiryDate)}` : 'Không có hạn'} · {LOT_STATUS_LABEL[trace?.lot.status ?? lot.status]}</p>
    </div>}>
      {error ? <p role="alert" className="text-sm text-rose-700">{error}{' '}
        <button type="button" className="underline" onClick={() => setRevision(value => value + 1)}>Thử lại</button></p>
        : !trace ? <p role="status" className="text-sm text-on-surface-variant">Đang truy xuất lô hàng…</p> : <>
        <dl aria-label="Tổng hợp lô hàng" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {summary.map(([label, value, note]) => <div key={label} className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">{label}</dt>
            <dd className="mt-1 font-bold tabular-nums">{quantity(value)}</dd>
            {note && <dd className="text-xs text-on-surface-variant">{note}</dd>}
          </div>)}
        </dl>
        {others.length > 0 && <p className="text-sm text-on-surface-variant">{others.map(([label, value]) => `${label}: ${value > 0 && label === ADJUSTED ? '+' : ''}${quantity(value)}`).join(' · ')}</p>}

        <section className="space-y-2">
          <h4 className="font-semibold">Nguồn nhập</h4>
          {trace.receipts.length === 0 ? <p className="text-sm text-on-surface-variant">Lô này không có phiếu nhập trên hệ thống nên không xác định được nhà cung cấp.</p>
            : <Table label="Nguồn nhập của lô" minWidth="min-w-[640px]" head={['Phiếu nhập', 'Nhà cung cấp', 'Điện thoại', 'Số hóa đơn', 'Số lượng']}>
              {trace.receipts.map(receipt => <tr key={receipt.receiptId}>
                <td className={cell}><Link className={linkClass} to={`/agent/purchases/receipts/${receipt.receiptId}`} onClick={leave}>{receipt.receiptNumber}</Link>
                  <p className="text-xs text-on-surface-variant">{formatDateTime(receipt.receivedAt)}
                    {receipt.status !== 'CONFIRMED' && ` · ${RECEIPT_STATUS_LABEL[receipt.status as ReceiptStatus] ?? receipt.status}`}</p></td>
                <td className={cell}>{receipt.supplierName}</td>
                <td className={cell}><Phone value={receipt.supplierPhone} /></td>
                <td className={cell}>{receipt.supplierInvoiceNumber ?? '—'}</td>
                <td className={`${cell} whitespace-nowrap font-semibold tabular-nums`}>{quantity(receipt.quantity)}</td>
              </tr>)}
            </Table>}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Khách đã nhận hàng của lô</h4>
            <label className="inline-flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={holdingOnly} onChange={event => { setPage(1); setHoldingOnly(event.target.checked) }} />
              Chỉ khách đang giữ hàng
            </label>
          </div>
          {trace.orders.items.length === 0 ? <p className="text-sm text-on-surface-variant">
              {holdingOnly ? 'Không có khách nào đang giữ hàng của lô này.' : 'Lô này chưa xuất cho đơn hàng nào.'}</p>
            : <div className={loading ? 'opacity-60' : undefined}><Table label="Khách đã nhận hàng của lô" minWidth="min-w-[600px]"
              head={['Khách hàng', 'Khách giữ', 'Đơn hàng', 'Đã xuất', 'Đã trả', 'Đang giao']}>
              {trace.orders.items.map(order => <tr key={order.orderId}>
                <td className={cell}><p className="font-medium">{order.customerName}</p><p className="text-xs"><Phone value={order.customerPhone} /></p></td>
                <td className={`${cell} whitespace-nowrap font-semibold tabular-nums`}>{quantity(order.withCustomer)}</td>
                <td className={cell}><Link className={linkClass} to={`/agent/orders?open=${order.orderId}`} onClick={leave}>{order.orderNumber}</Link>
                  <p className="text-xs text-on-surface-variant">{formatDateTime(order.lastIssuedAt)}</p></td>
                <td className={`${cell} whitespace-nowrap tabular-nums`}>{quantity(order.issued)}</td>
                <td className={`${cell} whitespace-nowrap tabular-nums`}>{order.returned ? quantity(order.returned) : '—'}</td>
                <td className={`${cell} whitespace-nowrap tabular-nums`}>{order.inDelivery ? quantity(order.inDelivery) : '—'}</td>
              </tr>)}
            </Table></div>}
          {trace.orders.totalCount > PAGE_SIZE && <ServerPagination page={trace.orders.page} pageSize={PAGE_SIZE}
            totalCount={trace.orders.totalCount} totalPages={trace.orders.totalPages} unitLabel="đơn hàng" onPageChange={setPage} />}
        </section>
      </>}
    </ModalLayout>
  </DetailModal>
}
