import StatusBadge from '@/components/ui/StatusBadge'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useEffect, useState, type ReactNode } from 'react'
import { paymentsApi } from '@/api/paymentsApi'
import { ReceiptReport } from '@/features/debts/DebtListReports'
import { receiptSummary, type ReceiptSummary } from '@/features/debts/receiptSummary'
import type { PaymentListQuery } from '@/api/paymentsApi'
import { X } from 'lucide-react'
import type { PaymentListItem } from '@/api/customersApi'
import type { PagedResult } from '@/api/types'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { describeApiError } from '@/utils/apiError'
import { formatVnd } from '@/utils/money'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import ListToolbar from '@/components/ui/ListToolbar'
import DateFilter from '@/components/ui/DateFilter'
import FilterSelect from '@/components/ui/FilterSelect'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ServerPagination from '@/components/ui/ServerPagination'
import { vnDateTime } from '@/utils/date'

const statuses = [{ value: '', label: 'Mọi trạng thái' }, { value: 'PENDING', label: 'Chờ thanh toán' }, { value: 'PAID', label: 'Đã thanh toán' }, { value: 'FAILED', label: 'Thất bại' }, { value: 'CANCELLED', label: 'Đã hủy' }, { value: 'PARTIALLY_REFUNDED', label: 'Đã hoàn một phần' }, { value: 'REFUNDED', label: 'Đã hoàn tiền' }]
const methods = [{ value: '', label: 'Mọi phương thức' }, { value: 'CASH', label: 'Tiền mặt' }, { value: 'PAYOS', label: 'payOS' }, { value: 'BANK_TRANSFER', label: 'Chuyển khoản' }, { value: 'EXCHANGE_CREDIT', label: 'Bù trừ đổi hàng' }]

/** A4: payments confirmed within these days (the debt dashboard's "Thu nợ hôm nay / tháng này"). */
export interface ConfirmedRange { from: string; to: string; label: string }

export default function PaymentsLedger({ revision, onSelect, onCountChange, viewPicker, paymentContext, farmerProfileId, initialStatus = '', confirmedRange, onClearConfirmedRange }: {
  revision: number
  onSelect: (id: string) => void
  onCountChange?: (total: number) => void
  viewPicker?: ReactNode
  paymentContext?: PaymentListQuery['paymentContext']
  farmerProfileId?: string
  initialStatus?: string
  confirmedRange?: ConfirmedRange | null
  onClearConfirmedRange?: () => void
}) {
  const [datesOpen, setDatesOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const start = confirmedRange?.from ?? (from || undefined)
  const end = confirmedRange?.to ?? (to || undefined)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState(initialStatus)
  const [method, setMethod] = useState('')
  const [context, setContext] = useState('')
  const effectiveContext = paymentContext ?? context
  const [page, setPage] = useState(1)
  const [snapshot, setSnapshot] = useState<{ key: string; data: PagedResult<PaymentListItem> | null; error: string }>({ key: '', data: null, error: '' })
  const keyword = useDebouncedValue(search.trim())
  const key = [farmerProfileId, page, keyword, status, method, effectiveContext, revision, start, end].join(':')
  const [summary, setSummary] = useState<{ key: string; value: ReceiptSummary | null }>({ key: '', value: null })
  const showReport = !!viewPicker
  const loading = snapshot.key !== key
  const data = snapshot.data
  const error = loading ? '' : snapshot.error
  useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const query: PaymentListQuery = { farmerProfileId, search: keyword || undefined, status: status || undefined, paymentMethod: method || undefined, paymentContext: effectiveContext as PaymentListQuery['paymentContext'] || undefined, confirmedFrom: start, confirmedTo: end }
      // A2: the total of every payment the filters select, beside the page shown.
      const totals = showReport ? receiptSummary(query, false, controller.signal) : paymentsApi.getPaymentsSummary(query, controller.signal)
      totals.then(value => { if (!controller.signal.aborted) setSummary({ key, value }) }).catch(() => { if (!controller.signal.aborted) setSummary({ key, value: null }) })
      return paymentsApi.getPayments({ ...query, page, pageSize: LIST_PAGE_SIZE }, controller.signal)
    })
      .then(result => {
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.totalPages)
        if (page > lastPage) { setPage(lastPage); return }
        setSnapshot({ key, data: result, error: '' }); onCountChange?.(result.totalCount)
      }).catch(err => { if (!controller.signal.aborted) { setSnapshot({ key, data: null, error: describeApiError(err, 'Không tải được danh sách phiếu thanh toán') }); onCountChange?.(0) } })
    return () => controller.abort()
  }, [farmerProfileId, page, keyword, status, method, effectiveContext, revision, onCountChange, key, start, end, showReport])
  const total = summary.key === key && summary.value?.amount != null ? summary.value : null
  const totals = (confirmedRange || total) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {confirmedRange ? <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-900">Xác nhận {confirmedRange.label}{onClearConfirmedRange && <button type="button" onClick={() => { onClearConfirmedRange(); setPage(1) }} aria-label="Bỏ lọc theo ngày xác nhận" className="rounded-full p-0.5 hover:bg-emerald-100"><X size={12} aria-hidden="true" /></button>}</span> : <span />}
      {!viewPicker && total && <p className="text-slate-600" data-testid="payments-filter-total">Tổng theo bộ lọc: <strong className="tabular-nums text-slate-900">{formatVnd(total.amount)}</strong> <span className="text-slate-500">({total.count.toLocaleString('vi-VN')} phiếu)</span></p>}
    </div>

  return <>
    {viewPicker && <ReceiptReport count={data?.totalCount} summary={total} loading={loading || keyword !== search.trim() || summary.key !== key && !error} error={!!error} />}
    <ListToolbar
      actions={viewPicker && !confirmedRange && <button type="button" aria-expanded={datesOpen} onClick={() => setDatesOpen(!datesOpen)}
        className="border border-emerald-200 bg-emerald-50 text-sm font-medium text-emerald-800">{datesOpen ? 'Thu gọn' : from || to ? 'Đang lọc ngày' : 'Lọc ngày'}</button>}
      footer={viewPicker && (datesOpen || confirmedRange) && <>
        {datesOpen && !confirmedRange && <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <DateFilter label="Xác nhận từ" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setPage(1) }} />
          <DateFilter label="Xác nhận đến" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setPage(1) }} />
        </div>}
        {confirmedRange && totals}
      </>}
      layout={paymentContext === 'DEBT_REPAYMENT' ? 'compact' : 'split'} search={{ value: search, onChange: value => { setSearch(value.slice(0, 100)); setPage(1) }, placeholder: 'Tìm theo mã phiếu thanh toán...' }} onClear={() => { setDatesOpen(false); setFrom(''); setTo(''); setSearch(''); setStatus(initialStatus); setMethod(''); setContext(''); onClearConfirmedRange?.(); setPage(1) }}>
      {viewPicker}
      <FilterSelect label="Trạng thái" value={status} onChange={value => { setStatus(value); setPage(1) }} options={statuses} />
      <FilterSelect label="Phương thức" value={method} onChange={value => { setMethod(value); setPage(1) }} options={methods} />
      {!paymentContext && <FilterSelect label="Mục đích thanh toán" value={context} onChange={value => { setContext(value); setPage(1) }} options={[{ value: '', label: 'Mọi mục đích' }, { value: 'ORDER_PAYMENT', label: 'Thanh toán đơn hàng' }, { value: 'DEBT_REPAYMENT', label: 'Trả công nợ' }]} />}
    </ListToolbar>
    {!viewPicker && totals}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" aria-label="Danh sách phiếu thanh toán">
      <div className="overflow-x-auto"><table aria-busy={loading} className={`w-full min-w-[800px] text-left text-sm ${paymentContext === 'DEBT_REPAYMENT' ? 'agrisage-flat-table debt-responsive debt-history' : ''}`}><thead className="bg-slate-50 text-xs text-slate-500"><tr>{[paymentContext === 'DEBT_REPAYMENT' ? 'Phiếu thu · Ngày thu' : 'Phiếu thanh toán', 'Người thanh toán', paymentContext === 'DEBT_REPAYMENT' ? 'Người xác nhận' : 'Mục đích', 'Phương thức', 'Số tiền', 'Trạng thái', 'Thao tác'].map(label => <th key={label} className={label === 'Số tiền' || label === 'Thao tác' ? 'p-3 text-right' : 'p-3'} scope="col">{label}</th>)}</tr></thead><tbody>
        {loading && !data ? <EmptyTableRow colSpan={7} message="Đang tải phiếu thanh toán..." /> : data?.items.map(payment => <tr key={payment.id} className="border-t border-slate-100 hover:bg-slate-50"><td className="p-3"><div className="font-mono font-semibold">{payment.paymentNumber}</div><div className="mt-1 text-xs text-slate-500">{paymentContext === 'DEBT_REPAYMENT' && payment.confirmedAt ? `Xác nhận ${vnDateTime(payment.confirmedAt)}` : vnDateTime(payment.initiatedAt)}</div></td><td className="p-3">{payment.payerName ?? 'Khách lẻ'}</td><td className="p-3">{paymentContext === 'DEBT_REPAYMENT' ? payment.confirmedByName ?? '—' : payment.paymentContext === 'DEBT_REPAYMENT' ? 'Trả công nợ' : 'Đơn hàng'}</td><td className="p-3">{methods.find(item => item.value === payment.paymentMethod)?.label ?? payment.paymentMethod}</td><td className="p-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatVnd(payment.amount)}</td><td className="p-3">{paymentContext === 'DEBT_REPAYMENT' ? <StatusBadge label={statuses.find(item => item.value === payment.status)?.label ?? payment.status} /> : statuses.find(item => item.value === payment.status)?.label ?? payment.status}</td><td className="p-3 text-right"><RowActionsMenu triggerLabel={`Thao tác phiếu ${payment.paymentNumber}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => onSelect(payment.id) }]} /></td></tr>)}
        {!loading && !data?.items.length && <EmptyTableRow colSpan={7} message={error ? 'Không tải được dữ liệu.' : 'Không có phiếu phù hợp với bộ lọc.'} />}
      </tbody></table></div>
      <ServerPagination page={page} pageSize={LIST_PAGE_SIZE} totalCount={data?.totalCount ?? 0} totalPages={data?.totalPages ?? 1} unitLabel="phiếu thanh toán" onPageChange={setPage} />
    </section>
  </>
}
