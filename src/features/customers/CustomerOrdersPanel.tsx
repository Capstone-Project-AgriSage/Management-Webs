import { Fragment, useCallback, useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { describeError } from '@/api/client'
import { customersApi, type CustomerOrder } from '@/api/customersApi'
import { ordersApi } from '@/api/ordersApi'
import type { OrderResponse } from '@/api/types'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ServerPagination from '@/components/ui/ServerPagination'
import StatusBadge from '@/components/ui/StatusBadge'
import { usePermission } from '@/context/PermissionContext'
import { useServerList } from '@/hooks/useServerList'
import { ORDER_PAYMENT_STATUS_LABEL, PAYMENT_METHOD_LABEL, formatDay, label } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { formatQty } from '@/utils/units'

const PAGE_SIZE = 10
const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_CONFIRMATION: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PREPARING: 'Đang chuẩn bị',
  READY_FOR_FULFILLMENT: 'Sẵn sàng giao',
  PARTIALLY_FULFILLED: 'Giao một phần',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
  PARTIALLY_CANCELLED: 'Hủy một phần',
}

function PurchasedItems({ order, customerId, regionId }: { order: CustomerOrder; customerId: string; regionId: string }) {
  const [detail, setDetail] = useState<OrderResponse | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    ordersApi.getById(order.orderId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.id !== order.orderId || result.farmerProfileId !== customerId) {
        setError('Không tìm thấy đơn hàng của khách này.')
        return
      }
      setDetail(result)
    }).catch(err => {
      if (!controller.signal.aborted) setError(describeError(err, 'Không tải được chi tiết đơn hàng.'))
    })
    return () => controller.abort()
  }, [customerId, order.orderId, retry])

  return <section id={regionId} aria-label={`Chi tiết sản phẩm đơn ${order.orderNumber}`}
    className="space-y-3 rounded-lg border border-outline-variant bg-surface-container-low p-3 sm:p-4">
    <h4 className="font-semibold text-on-surface">Chi tiết sản phẩm</h4>
    {error ? <p role="alert" className="text-sm text-rose-700">{error}{' '}
      <button type="button" className="font-medium underline" onClick={() => { setError(''); setRetry(n => n + 1) }}>Thử lại</button>
    </p> : !detail ? <p role="status" className="text-sm text-on-surface-variant">Đang tải sản phẩm…</p> : <>
      <table className="w-full text-sm">
        <thead className="border-b border-outline-variant text-xs text-on-surface-variant">
          <tr>
            <th scope="col" className="py-2 pr-3 text-left font-medium">Sản phẩm</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">SL</th>
            <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">Đơn giá</th>
            <th scope="col" className="whitespace-nowrap py-2 pl-2 text-right font-medium">Thành tiền</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/60">
          {detail.items.length === 0 ? <EmptyTableRow colSpan={4} message="Đơn hàng chưa có mặt hàng." /> : detail.items.map(item => <tr key={item.id}>
            <td className="py-2 pr-3">
              <p className="font-medium text-on-surface">{item.productName}</p>
              {item.packagingName && <p className="text-xs text-on-surface-variant">{item.packagingName}</p>}
              {item.status === 'CANCELLED' && <span className="text-xs text-rose-700">Đã hủy</span>}
              {item.status === 'PARTIALLY_CANCELLED' && <span className="text-xs text-rose-700">Hủy một phần</span>}
            </td>
            <td className="px-2 py-2 text-right tabular-nums">{formatQty(item.quantity)}</td>
            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatVnd(item.unitPrice)}</td>
            <td className="whitespace-nowrap py-2 pl-2 text-right font-medium tabular-nums">{formatVnd(item.lineTotalAmount)}</td>
          </tr>)}
        </tbody>
      </table>
      <dl className="space-y-2 border-t border-outline-variant pt-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
          <dt>Tổng tiền</dt><dd className="tabular-nums">{formatVnd(detail.totalAmount)}</dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt>Thanh toán</dt><dd className="flex flex-wrap items-center gap-2">
            {order.paymentMethods.length > 0 && <span className="text-xs text-on-surface-variant">{order.paymentMethods.map(method => label(PAYMENT_METHOD_LABEL, method)).join(', ')}</span>}
            <StatusBadge size="xs" label={ORDER_PAYMENT_STATUS_LABEL[order.paymentStatus]} />
          </dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt>Trạng thái đơn</dt><dd><StatusBadge size="xs" label={ORDER_STATUS_LABEL[detail.status]} /></dd>
        </div>
      </dl>
    </>}
  </section>
}

export default function CustomerOrdersPanel({ customerId }: { customerId: string }) {
  const { has } = usePermission()
  const canReadOrders = has('ORDERS.READ')
  const [expanded, setExpanded] = useState<string | null>(null)
  const load = useCallback((page: number, signal: AbortSignal) =>
    customersApi.getOrders(customerId, { page, pageSize: PAGE_SIZE }, signal), [customerId])
  const orders = useServerList(load)

  return <div className="space-y-2">
    {!canReadOrders && <p className="text-xs text-on-surface-variant">Cần quyền xem đơn hàng để mở chi tiết sản phẩm.</p>}
    <div className="overflow-hidden rounded-xl border border-outline-variant">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-container-low text-xs text-on-surface-variant">
            <tr>
              <th scope="col" className="px-3 py-3 text-left font-medium">Mã đơn</th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Mặt hàng</th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Tổng tiền</th>
              <th scope="col" className="w-12"><span className="sr-only">Chi tiết sản phẩm</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant/60">
            {orders.loading ? <EmptyTableRow colSpan={4} message="Đang tải đơn hàng…" />
              : orders.error ? <tr><td colSpan={4} className="p-4 text-center text-rose-700">
                <span role="alert">{orders.error}</span>{' '}
                <button type="button" className="underline" onClick={orders.reload}>Thử lại</button>
              </td></tr>
              : !orders.items.length ? <EmptyTableRow colSpan={4} message="Khách chưa có đơn hàng." />
              : orders.items.map(order => {
                const open = canReadOrders && expanded === order.orderId
                const regionId = `customer-order-items-${order.orderId}`
                return <Fragment key={order.orderId}>
                  <tr className={open ? 'bg-surface-container-low/60' : 'hover:bg-surface-container-low/60'}>
                    <td className="px-3 py-3">
                      <span className="whitespace-nowrap font-medium text-on-surface">{order.orderNumber}</span>
                      <p className="text-xs text-on-surface-variant">{formatDay(order.orderDate)}</p>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{order.itemCount ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{formatVnd(order.totalAmount)}</td>
                    <td className="px-2 py-2 text-center">
                      {canReadOrders && <button type="button"
                        aria-label={`${open ? 'Thu gọn' : 'Xem'} sản phẩm đơn ${order.orderNumber}`}
                        aria-expanded={open} aria-controls={open ? regionId : undefined}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-primary hover:bg-primary/10"
                        onClick={() => setExpanded(open ? null : order.orderId)}>
                        <ChevronDown size={17} aria-hidden="true" className={open ? 'rotate-180' : ''} />
                      </button>}
                    </td>
                  </tr>
                  {open && <tr><td colSpan={4} className="px-3 py-3">
                    <PurchasedItems order={order} customerId={customerId} regionId={regionId} />
                  </td></tr>}
                </Fragment>
              })}
          </tbody>
        </table>
      </div>
      {!orders.error && orders.totalCount > PAGE_SIZE && <ServerPagination page={orders.page} pageSize={PAGE_SIZE}
        totalCount={orders.totalCount} totalPages={orders.totalPages} unitLabel="đơn"
        onPageChange={page => { setExpanded(null); orders.setPage(page) }} />}
    </div>
  </div>
}
