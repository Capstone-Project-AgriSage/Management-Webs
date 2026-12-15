import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import DateFilter from '@/components/ui/DateFilter'
import { ORDER_SOURCE_OPTIONS, ORDER_STATUS_OPTIONS } from '@/features/orders/orderFilterOptions'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import { useState, useEffect, useCallback, useRef } from 'react';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

import { Banknote, Link2 } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import DetailModal from '@/components/ui/DetailModal'
import Pagination from '@/components/ui/Pagination'

import StatusBadge from '@/components/ui/StatusBadge'
import { formatVnd } from '@/utils/money';

import BusinessReportCards from '@/features/agent/reports/BusinessReportCards'
import { ordersApi } from '@/api/ordersApi';
import { paymentsApi } from '@/api/paymentsApi';
import type { OrderResponse, OrderStatus } from '@/api/types';
import type { OrderPaymentsSummary } from '@/api/paymentsApi';
import type { PayOsPaymentResponse } from '@/api/paymentsApi'
import { usePermission } from '@/context/PermissionContext'
import { describeApiError } from '@/utils/apiError'
import PaymentDetailModal from './PaymentDetailModal'
import { paymentLink } from './paymentLink'
import PaymentsLedger from './PaymentsLedger'
import CodReconciliation from './CodReconciliation'
import { vnDateTime } from '@/utils/date'

type PaymentStatusLabel = 'Chưa thanh toán' | 'Thanh toán 1 phần' | 'Đã thanh toán đủ' | 'Đang tải...' | 'Chưa tải được'

const STATUS_VISUALS: Record<PaymentStatusLabel, { className: string; color: string }> = {
  'Chưa thanh toán': { className: 'bg-rose-100 text-rose-800 border-rose-300', color: 'text-rose-600' },
  'Thanh toán 1 phần': { className: 'bg-amber-100 text-amber-800 border-amber-300', color: 'text-amber-600' },
  'Đã thanh toán đủ': { className: 'bg-emerald-100 text-emerald-800 border-emerald-300', color: 'text-emerald-600' },
  'Chưa tải được': { className: 'bg-amber-50 text-amber-800 border-amber-200', color: 'text-amber-700' },
  'Đang tải...': { className: 'bg-slate-100 text-slate-800 border-slate-300', color: 'text-slate-500' },
}

// A missing summary must never look like a zero balance or enable collection.
function validSummary(summary: OrderPaymentsSummary) {
  return Number.isFinite(summary?.orderTotal) && Number.isFinite(summary.paidAmount)
    && Number.isFinite(summary.remainingToPay) && Array.isArray(summary.payments)
}

export default function PaymentsPage() {
  usePageHeader({ title: 'Thanh toán', subtitle: 'Theo dõi dòng tiền theo đơn hàng' })
  const { showToast } = useToast()
  const { has } = usePermission()
  const [preferredView, setView] = useState<'orders' | 'payments' | 'cod'>('orders')
  const view = preferredView === 'cod' && has('PAYMENTS.READ') ? 'cod' : preferredView === 'orders' && has('ORDERS.READ') ? 'orders' : 'payments'
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [ledgerRevision, setLedgerRevision] = useState(0)
  const [ledgerCount, setLedgerCount] = useState(0)
  const [paymentMode, setPaymentMode] = useState<'cash' | 'payos'>('cash')
  const [createdLinks, setCreatedLinks] = useState<Record<string, PayOsPaymentResponse>>({})

  const [orders, setOrders] = useState<OrderResponse[]>([])
  const [paymentSummaries, setPaymentSummaries] = useState<Record<string, OrderPaymentsSummary | null>>({})
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<OrderStatus | ''>('')
  const [source, setSource] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const debouncedSearch = useDebouncedValue(search)
  const listRequest = useRef<AbortController | null>(null)

  const [selectedOrder, setSelectedOrder] = useState<OrderResponse | null>(null)

  // A live refresh can move the selected order off the current page. No list request
  // will supply its summary then, so offer a retry instead of an endless spinner.
  const offPage = selectedOrder && !orders.some(order => order.id === selectedOrder.id)
  const selectedSummary = selectedOrder
    ? paymentSummaries[selectedOrder.id] ?? (offPage ? null : undefined)
    : undefined
  const paying = useRef(false)
  const summaryRequest = useRef<{ orderId: string; controller: AbortController } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => () => summaryRequest.current?.controller.abort(), [])

  // Payment action state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [isPaying, setIsPaying] = useState(false)

  const fetchOrdersAndPayments = useCallback(async (silent = false) => {
    listRequest.current?.abort()
    const refreshAtStart = summaryRequest.current
    const controller = new AbortController()
    listRequest.current = controller
    if (!silent) setIsLoading(true)
    try {
      const res = await ordersApi.getOrders({ page, pageSize: 10, search: debouncedSearch, status: status || undefined, source: source || undefined, fromDate: fromDate || undefined, toDate: toDate || undefined }, controller.signal)
      if (controller.signal.aborted) return
      setOrders(res.items)
      if (!silent) setPaymentSummaries({})
      // The open dialog follows its order too: a delivery can complete it meanwhile.
      setSelectedOrder((previous) => (previous ? res.items.find((o) => o.id === previous.id) ?? previous : previous))
      setTotalCount(res.totalCount)
      setTotalPages(res.totalPages)
      // Show the list while its per-order payment summaries load in parallel.
      setIsLoading(false)

      // Fetch payment summaries in parallel
      const summariesPromises = res.items.map(async (order) => {
        try {
          const summary = await paymentsApi.getOrderPayments(order.id, controller.signal)
          return { id: order.id, summary: validSummary(summary) ? summary : null }
        } catch {
          return { id: order.id, summary: null }
        }
      })
      const results = await Promise.all(summariesPromises)
      const newSummaries: Record<string, OrderPaymentsSummary | null> = {}
      results.forEach(r => {
        newSummaries[r.id] = r.summary
      })
      if (controller.signal.aborted) return
      // A foreground retry or payment takes priority over a background read started earlier.
      const latest = summaryRequest.current
      if (latest && latest !== refreshAtStart) {
        setPaymentSummaries(previous => ({ ...newSummaries, [latest.orderId]: previous[latest.orderId] }))
      } else {
        setPaymentSummaries(newSummaries)
      }

    } catch (err: any) {
      if (!controller.signal.aborted && !silent) showToast(err.detail || 'Lỗi tải danh sách', 'error')
    } finally {
      if (!controller.signal.aborted) setIsLoading(false)
    }
  }, [page, debouncedSearch, status, source, fromDate, toDate, showToast])

  useEffect(() => {
    if (view !== 'orders' || !has('ORDERS.READ') || !has('PAYMENTS.READ')) { listRequest.current?.abort(); return }
    if (search !== debouncedSearch) { listRequest.current?.abort(); return }
    let active = true
    void Promise.resolve().then(() => { if (active) void fetchOrdersAndPayments() })
    return () => { active = false; listRequest.current?.abort() }
  }, [fetchOrdersAndPayments, search, debouncedSearch, view, has])

  useAutoRefresh(() => (view === 'orders' && has('ORDERS.READ') && has('PAYMENTS.READ') && !isPaying && !refreshing && search === debouncedSearch ? fetchOrdersAndPayments(true) : undefined))

  const getPaymentStatus = (summary?: OrderPaymentsSummary | null): PaymentStatusLabel => {
    if (summary === null) return 'Chưa tải được'
    if (!summary) return 'Đang tải...'
    if (summary.paidAmount === 0) return 'Chưa thanh toán'
    if (summary.paidAmount >= summary.orderTotal) return 'Đã thanh toán đủ'
    return 'Thanh toán 1 phần'
  }

  const refreshSummary = async (orderId: string, failureMessage: string) => {
    const request = new AbortController()
    summaryRequest.current?.controller.abort()
    summaryRequest.current = { orderId, controller: request }
    setRefreshing(true)
    setPaymentSummaries(previous => ({ ...previous, [orderId]: null }))
    try {
      const updated = await paymentsApi.getOrderPayments(orderId, request.signal)
      if (!validSummary(updated)) throw new Error(failureMessage)
      if (!request.signal.aborted) setPaymentSummaries(previous => ({ ...previous, [orderId]: updated }))
    } catch (err) {
      if (!request.signal.aborted) showToast(describeApiError(err, failureMessage), 'error')
    } finally {
      if (!request.signal.aborted) setRefreshing(false)
    }
  }

  const handleProcessPayment = async () => {
    if (!selectedOrder || paying.current) return
    const summary = selectedSummary
    if (!summary) return

    const amount = Number(paymentAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Vui lòng nhập số tiền hợp lệ', 'error')
      return
    }
    if (amount > summary.remainingToPay) {
      showToast('Số tiền thu không được vượt quá số còn lại', 'error')
      return
    }
    if (paymentMode === 'payos' && !Number.isInteger(amount)) {
      showToast('payOS chỉ nhận số tiền nguyên đồng. Phần lẻ cần thu bằng tiền mặt.', 'error')
      return
    }

    paying.current = true
    setIsPaying(true)
    try {
      if (paymentMode === 'payos') {
        const link = await paymentsApi.createPayOsPayment({ paymentContext: 'ORDER_PAYMENT', orderId: selectedOrder.id, amount })
        setCreatedLinks(previous => ({ ...previous, [selectedOrder.id]: link }))
        showToast('Đã tạo liên kết payOS. Chờ khách thanh toán.', 'success')
      } else {
        await paymentsApi.createCashPayment({ paymentContext: 'ORDER_PAYMENT', orderId: selectedOrder.id, amount })
        showToast('Thu tiền thành công!', 'success')
      }
      setIsPaymentModalOpen(false)
      setPaymentAmount('')
      await refreshSummary(selectedOrder.id, 'Thao tác đã thành công nhưng chưa tải lại được tổng hợp thanh toán. Vui lòng tải lại dữ liệu.')
      setLedgerRevision(previous => previous + 1)
    } catch (err) {
      showToast(describeApiError(err, paymentMode === 'payos' ? 'Không tạo được liên kết payOS' : 'Lỗi thu tiền'), 'error')
    } finally {
      paying.current = false
      setIsPaying(false)
    }
  }

  const paymentChanged = () => {
    setLedgerRevision(previous => previous + 1)
    if (selectedOrder) setCreatedLinks(previous => { const next = { ...previous }; delete next[selectedOrder.id]; return next })
    if (selectedOrder) void refreshSummary(selectedOrder.id, 'Không tải lại được tổng hợp thanh toán')
  }

  const startPayment = (mode: 'cash' | 'payos') => {
    setPaymentMode(mode)
    setPaymentAmount(selectedOrder ? String(selectedSummary?.remainingToPay ?? '') : '')
    setIsPaymentModalOpen(true)
  }

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">

      <BusinessReportCards kind="payments" searchResult={{ count: view === 'orders' ? totalCount : ledgerCount, unit: view === 'orders' ? 'đơn hàng' : 'phiếu thanh toán' }} />
      <SectionTabs<'orders' | 'payments' | 'cod'> label="Xem thanh toán" active={view} onChange={setView}
        items={[
          ...(has('ORDERS.READ') && has('PAYMENTS.READ') ? [{ id: 'orders' as const, label: 'Theo đơn hàng' }] : []),
          ...(has('PAYMENTS.READ') ? [{ id: 'payments' as const, label: 'Phiếu thanh toán' }, { id: 'cod' as const, label: 'Đối soát COD' }] : []),
        ]}
      />
      {view === 'cod' ? <CodReconciliation /> : view === 'payments' ? has('PAYMENTS.READ') ? <PaymentsLedger revision={ledgerRevision} onSelect={setPaymentId} onCountChange={setLedgerCount} /> : <p className="text-sm text-slate-500">Bạn chưa được cấp quyền xem thanh toán.</p> : <>

      <ListToolbar search={{ value: search, onChange: (val) => { setSearch(val); setPage(1) }, placeholder: "Tìm theo mã đơn, SĐT..." }} onClear={() => { setSearch(''); setStatus(''); setSource(''); setFromDate(''); setToDate(''); setPage(1) }}>
        <FilterSelect label="Trạng thái đơn hàng" labelPlacement="inside" value={status} onChange={value => { setStatus(value as OrderStatus | ''); setPage(1) }} options={ORDER_STATUS_OPTIONS} />
        <FilterSelect label="Nguồn đơn hàng" labelPlacement="inside" value={source} onChange={value => { setSource(value); setPage(1) }} options={ORDER_SOURCE_OPTIONS} />
        <DateFilter label="Từ ngày" value={fromDate} max={toDate || undefined} onChange={event => { setFromDate(event.target.value); setPage(1) }} />
        <DateFilter label="Đến ngày" value={toDate} min={fromDate || undefined} onChange={event => { setToDate(event.target.value); setPage(1) }} />
      </ListToolbar>

      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col mt-4">
        <div className="overflow-x-auto">
          <table aria-busy={isLoading} className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-outline-variant text-on-surface text-label-md font-bold bg-surface-container-low">
                <th className="py-4 pl-4 px-3 w-[200px]">Đơn hàng</th>
                <th className="py-4 px-3 w-[220px]">Khách hàng</th>
                <th className="py-4 px-3 text-right">Tổng đơn</th>
                <th className="py-4 px-3 text-right">Đã thu</th>
                <th className="py-4 px-3 text-right text-rose-600">Còn lại</th>
                <th className="py-4 px-3 text-center">Trạng thái</th>
                <th className="py-4 pr-4 pl-3 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 text-sm text-on-surface">
              {isLoading && orders.length === 0 ? (
                <EmptyTableRow colSpan={7} message="Đang tải dữ liệu..." />
              ) : !isLoading && orders.length === 0 ? (
                <EmptyTableRow colSpan={7} message="Không tìm thấy dữ liệu." />
              ) : null}
              {orders.map((order) => {
                const summary = paymentSummaries[order.id]
                const status = getPaymentStatus(summary)
                return (
                  <tr
                    key={order.id}
                    onClick={() => setSelectedOrder(order)}
                    className="transition-colors cursor-pointer group hover:bg-surface-container-low"
                  >
                    <td className="py-4.5 pl-4 px-3">
                      <div className="font-mono font-bold text-sm text-primary">{order.orderNumber}</div>
                      <div className="text-xs text-on-surface-variant mt-1">{vnDateTime(order.createdAt)}</div>
                    </td>
                    <td className="py-4.5 px-3">
                      <div className="font-bold text-sm text-on-surface">{order.customerName}</div>
                      <div className="text-xs text-on-surface-variant font-mono mt-1">{order.customerPhone || ''}</div>
                    </td>
                    <td className="py-4.5 px-3 text-right font-mono font-bold text-on-surface">
                      {summary ? formatVnd(summary.orderTotal) : '—'}
                    </td>
                    <td className="py-4.5 px-3 text-right font-mono font-bold text-emerald-600">
                      {summary ? formatVnd(summary.paidAmount) : '—'}
                    </td>
                    <td className="py-4.5 px-3 text-right font-mono font-bold text-rose-600">
                      {summary ? formatVnd(summary.remainingToPay) : '—'}
                    </td>
                    <td className="py-4.5 px-3 text-center">
                      <StatusBadge label={status} className={STATUS_VISUALS[status]?.className} />
                    </td>
                    <td className="py-4.5 pr-4 pl-3 text-center">
                      <RowActionsMenu
                        triggerLabel={`Thao tác đơn ${order.orderNumber}`}
                        actions={[{ label: 'Chi tiết thanh toán', icon: 'visibility', onClick: () => setSelectedOrder(order) }]}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          totalPages={totalPages}
          startIndex={(page - 1) * 10}
          endIndex={Math.min(page * 10, totalCount)}
          totalCount={totalCount}
          unitLabel="đơn"
          goPrev={() => setPage(p => Math.max(1, p - 1))}
          goNext={() => setPage(p => Math.min(totalPages, p + 1))}
          setPage={setPage}
        />
      </div>
      </>}

      <DetailModal open={selectedOrder !== null} onClose={() => setSelectedOrder(null)} busy={isPaying}>
        {selectedOrder ? (
          <ModalLayout header={<div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-lg text-on-surface">#{selectedOrder.orderNumber}</span>
            </div>
          </div>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
            <PermissionAction codes={['PAYMENTS.RECEIVE_CASH']}><button
              className="flex-1 h-11 bg-primary text-on-primary hover:bg-primary/90 rounded-lg font-bold flex items-center justify-center transition-colors disabled:opacity-50"
              disabled={!selectedSummary || selectedSummary.remainingToPay <= 0 || (['CANCELLED', 'PARTIALLY_CANCELLED'].includes(selectedOrder.status) || (selectedOrder.status === 'COMPLETED' && !selectedSummary?.canCollectExchangeDifference))}
              onClick={() => startPayment('cash')}
            >
              <Banknote size={18} className="mr-2" />
              Thu tiền mặt
            </button></PermissionAction>
            <PermissionAction codes={['PAYMENTS.CREATE']}><button type="button" disabled={!selectedSummary || selectedSummary.remainingToPay <= 0 || (['CANCELLED', 'PARTIALLY_CANCELLED'].includes(selectedOrder.status) || (selectedOrder.status === 'COMPLETED' && !selectedSummary?.canCollectExchangeDifference))} onClick={() => startPayment('payos')} className="flex-1 min-h-[42px] rounded-[10px] border border-primary bg-white px-4 text-primary font-semibold flex items-center justify-center disabled:opacity-50"><Link2 size={18} className="mr-2" /> Tạo liên kết payOS</button></PermissionAction>
          </div>} bodyClassName="space-y-4">
            {createdLinks[selectedOrder.id] && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2 text-sm text-emerald-900"><p>Đã tạo phiếu {createdLinks[selectedOrder.id].paymentNumber} · {formatVnd(createdLinks[selectedOrder.id].amount)}. Chờ payOS xác nhận thanh toán.</p>{paymentLink(createdLinks[selectedOrder.id].checkoutUrl) && <a href={paymentLink(createdLinks[selectedOrder.id].checkoutUrl)!} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Mở liên kết thanh toán payOS</a>}<button type="button" onClick={() => setPaymentId(createdLinks[selectedOrder.id].paymentId)} className="block text-primary font-semibold">Xem trạng thái phiếu payOS</button></div>}
            <div className="p-4 bg-surface-container-lowest">
              <div className="grid grid-cols-3 gap-4 mb-6">
                <div className="p-3 border border-outline-variant rounded-xl bg-surface">
                  <div className="text-xs font-bold text-on-surface-variant uppercase mb-1">Tổng đơn</div>
                  <div className="font-mono text-lg font-bold text-on-surface">{selectedSummary ? formatVnd(selectedSummary.orderTotal) : '—'}</div>
                </div>
                <div className="p-3 border border-emerald-200 rounded-xl bg-emerald-50 text-emerald-900">
                  <div className="text-xs font-bold text-emerald-700 uppercase mb-1">Đã thu</div>
                  <div className="font-mono text-lg font-bold">{selectedSummary ? formatVnd(selectedSummary.paidAmount) : '—'}</div>
                </div>
                <div className="p-3 border border-rose-200 rounded-xl bg-rose-50 text-rose-900">
                  <div className="text-xs font-bold text-rose-700 uppercase mb-1">Còn lại</div>
                  <div className="font-mono text-lg font-bold">{selectedSummary ? formatVnd(selectedSummary.remainingToPay) : '—'}</div>
                </div>
              </div>

              <div className="mb-4">
                <h4 className="font-bold text-on-surface mb-3 uppercase text-sm tracking-wider">Lịch sử thu tiền</h4>
                <div className="space-y-3">
                  {selectedSummary === null ? (
                    <div role="alert" className="text-sm text-amber-800">
                      {refreshing ? 'Đang tải thông tin thanh toán…' : 'Chưa tải được thông tin thanh toán.'}
                      <button type="button" disabled={refreshing} className="ml-2 min-h-10 font-semibold underline"
                        onClick={() => void refreshSummary(selectedOrder.id, 'Không tải lại được tổng hợp thanh toán')}>Thử lại</button>
                    </div>
                  ) : !selectedSummary ? (
                    <div className="text-sm text-on-surface-variant italic">Đang tải...</div>
                  ) : selectedSummary.payments.length === 0 ? (
                    <div className="text-sm text-on-surface-variant italic">Chưa có khoản thu nào.</div>
                  ) : (
                    selectedSummary.payments.map(p => (
                      <div key={p.id} className="flex justify-between items-center p-3 border border-outline-variant rounded-lg bg-surface">
                        <div>
                          <div className="font-bold text-on-surface">{formatVnd(p.amount)} <span className="text-xs font-normal text-on-surface-variant">({p.paymentMethod})</span></div>
                          <div className="text-xs text-on-surface-variant mt-1">{vnDateTime(p.initiatedAt)} - Trạng thái: {p.status}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-mono text-on-surface-variant">{p.paymentNumber}</div>
                          <button type="button" onClick={() => setPaymentId(p.id)} className="mt-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5">Chi tiết phiếu</button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {selectedSummary && selectedSummary.refunds?.length > 0 && (
                <div className="mb-4">
                  <h4 className="font-bold text-rose-700 mb-3 uppercase text-sm tracking-wider">Lịch sử khoản hoàn tiền</h4>
                  <div className="space-y-3">
                    {selectedSummary.refunds.map(rf => (
                      <div key={rf.id} className="flex justify-between items-center p-3 border border-rose-200 rounded-lg bg-rose-50">
                        <div>
                          <div className="font-bold text-rose-800">{formatVnd(rf.amount)} <span className="text-xs font-normal text-rose-600">({rf.refundMethod})</span></div>
                          <div className="text-xs text-rose-700 mt-1">{rf.status === 'PENDING' ? 'Chờ trả lại khách' : rf.status === 'COMPLETED' ? 'Đã trả lại khách' : 'Đã huỷ'}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-mono text-rose-600">{rf.refundNumber}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </ModalLayout>
        ) : null}
      </DetailModal>

      {/* Payment Form Modal */}
      {isPaymentModalOpen && selectedOrder && selectedSummary && (
        <DetailModal open onClose={() => setIsPaymentModalOpen(false)} busy={isPaying}>
          <ModalLayout header={<div className="space-y-1"><h3 className="font-bold text-lg text-on-surface">{paymentMode === 'payos' ? 'Tạo liên kết payOS' : 'Thu tiền mặt'} · #{selectedOrder.orderNumber}</h3></div>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
            <button
              className="px-6 py-2 bg-surface-container-high hover:bg-surface-container-highest font-bold rounded-xl transition-colors text-on-surface"
              onClick={() => setIsPaymentModalOpen(false)}
              disabled={isPaying}
            >
              HỦY
            </button>
            <PermissionAction codes={[paymentMode === 'payos' ? 'PAYMENTS.CREATE' : 'PAYMENTS.RECEIVE_CASH']}><button
              className="px-6 py-2 bg-primary text-on-primary hover:bg-primary/90 font-bold rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2 shadow-sm"
              onClick={handleProcessPayment}
              disabled={isPaying || !paymentAmount}
            >
              {isPaying ? 'ĐANG XỬ LÝ...' : paymentMode === 'payos' ? 'TẠO LIÊN KẾT' : 'XÁC NHẬN THU TIỀN'}
            </button></PermissionAction>
          </div>}>
            <div className="flex justify-between items-center bg-surface-container-lowest p-3 rounded-lg border border-outline-variant">
              <span className="text-sm font-medium text-on-surface-variant">Còn phải thu:</span>
              <span className="text-xl font-bold text-rose-600">{formatVnd(selectedSummary.remainingToPay)}</span>
            </div><div>
              <label className="block text-sm font-bold text-on-surface mb-2">Số tiền thu (VNĐ)</label>
              <input
                type="number"
                min="0.01"
                step={paymentMode === 'payos' ? '1' : '0.01'}
                max={selectedSummary.remainingToPay}
                disabled={isPaying}
                className="w-full h-12 px-4 rounded-xl border border-outline-variant bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 text-lg font-mono font-bold"
                placeholder="Nhập số tiền..."
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
              />
              {Number(paymentAmount) > 0 && <p aria-live="polite" className="mt-1 text-sm font-medium tabular-nums text-on-surface-variant">= {formatVnd(Number(paymentAmount))}</p>}
            </div><div className="flex gap-2">
              <button
                className="flex-1 py-2 bg-surface-container-high hover:bg-surface-container-highest text-sm font-bold rounded-lg border border-outline-variant transition-colors text-on-surface"
                onClick={() => setPaymentAmount(selectedSummary.remainingToPay.toString())}
              >
                Thu hết số còn lại
              </button>
            </div>
            {paymentMode === 'payos' && <p className="mt-3 text-xs text-slate-500">Liên kết mới sẽ thay thế liên kết payOS đang chờ của đơn này. Số tiền phải là số nguyên đồng; trạng thái thu tiền chờ xác nhận từ payOS.</p>}
          </ModalLayout>
        </DetailModal>
      )}
      {paymentId && <PaymentDetailModal key={paymentId} paymentId={paymentId} onClose={() => setPaymentId(null)} onChanged={paymentChanged} />}
    </div>
  )
}
import SectionTabs from '@/components/ui/SectionTabs'
