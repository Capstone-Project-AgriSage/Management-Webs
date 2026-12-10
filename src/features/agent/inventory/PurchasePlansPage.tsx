import { useCallback, useState } from 'react'
import { ChevronDown, Download, MoreHorizontal, Pencil, Plus, Sheet } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { describeError, saveBlob } from '@/api/client'
import { purchasePlansApi, type PurchasePlan, type PurchasePlanStatus } from '@/api/purchasePlansApi'
import PermissionAction from '@/components/auth/PermissionAction'
import DateFilter from '@/components/ui/DateFilter'
import DateInput from '@/components/ui/DateInput'
import DetailModal from '@/components/ui/DetailModal'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import FilterSelect from '@/components/ui/FilterSelect'
import KpiCard from '@/components/ui/KpiCard'
import ListToolbar from '@/components/ui/ListToolbar'
import ModalLayout from '@/components/ui/ModalLayout'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import StatusBadge from '@/components/ui/StatusBadge'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import CreateReceiptModal from '@/features/agent/purchases/CreateReceiptModal'
import ApprovalHistory from '@/features/agent/purchases/ApprovalHistory'
import SupplierSelect from '@/features/agent/purchases/SupplierSelect'
import { RECEIPTS_BASE } from '@/features/agent/purchases/receiptLabels'
import { useReportData } from '@/features/agent/reports/useReportData'
import { todayIsoVn, vnDate } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import CreatePurchasePlanModal from './CreatePurchasePlanModal'
import PurchasePlanReceiving from './PurchasePlanReceiving'
import PurchasePlanDecisionModal, { type PlanDecision } from './PurchasePlanDecisionModal'

const statusLabels: Record<PurchasePlanStatus, string> = {
  DRAFT: 'Bản nháp', PENDING_APPROVAL: 'Chờ duyệt', REJECTED: 'Từ chối', COMMITTED: 'Đã duyệt', ORDERED: 'Chờ nhận hàng', PARTIALLY_RECEIVED: 'Đã nhận một phần',
  COMPLETED: 'Hoàn thành', CLOSED_SHORT: 'Kết thúc thiếu hàng', CANCELLED: 'Đã hủy',
}
const panel = 'rounded-xl border border-outline-variant bg-surface-container-lowest p-4'
const secondary = 'agrisage-button rounded-lg border border-outline-variant px-3 py-2 text-sm font-semibold disabled:opacity-50'
const primary = 'agrisage-button rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary disabled:opacity-50'
const receivingStatus = (status: PurchasePlanStatus) => status === 'ORDERED' || status === 'PARTIALLY_RECEIVED'

function Status({ status }: { status: PurchasePlanStatus }) {
  return <StatusBadge label={statusLabels[status]} className={status === 'COMMITTED' ? 'border-blue-200 bg-blue-50 text-blue-800' : ''} />
}

function Estimate({ amount }: { amount: number | null | undefined }) {
  if (amount === undefined) return '—'
  return amount === null ? <span className="text-amber-700">Chưa đủ đơn giá</span> : formatVnd(amount)
}

export default function PurchasePlansPage() {
  const [params, setParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [status, setStatus] = useState<'' | PurchasePlanStatus>('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [receivingId, setReceivingId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState<PurchasePlan | null>(null)
  const navigate = useNavigate()
  const id = params.get('plan')
  const storeProductId = params.get('storeProductId') || undefined
  const pendingOnly = params.get('pendingOnly') === 'true'
  const productName = params.get('productName') || 'Sản phẩm đã chọn'
  const term = useDebouncedValue(search)
  const problem = fromDate && toDate && fromDate > toDate ? 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' : null
  const loadList = useCallback((signal: AbortSignal) => purchasePlansApi.list({
    page, search: term.trim() || undefined, status: status || undefined, supplierId: supplierId || undefined,
    fromDate: fromDate || undefined, toDate: toDate || undefined,
    storeProductId, pendingOnly: pendingOnly || undefined,
  }, signal), [page, term, status, supplierId, fromDate, toDate, storeProductId, pendingOnly])
  const loadDetail = useCallback((signal: AbortSignal) => id ? purchasePlansApi.get(id, signal) : Promise.resolve(null), [id])
  const list = useReportData(loadList, problem, true)
  const detail = useReportData(loadDetail, null, true)
  useRealtimeRefresh(['inventory', 'notifications'], () => {
    list.refresh()
    if (id) detail.refresh()
  })
  const { has } = usePermission()

  function select(planId: string | null) {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (planId) next.set('plan', planId)
      else next.delete('plan')
      return next
    })
  }

  function clearProductFilter() {
    setPage(1)
    setParams(previous => {
      const next = new URLSearchParams(previous)
      for (const key of ['storeProductId', 'productName', 'pendingOnly']) next.delete(key)
      return next
    })
  }

  const selected = detail.data?.id === id ? detail.data : null
  const summary = list.data?.summary
  const receiving = selected && receivingId === selected.id
  const editing = editingDraft?.id === id ? editingDraft : null
  const changeFilter = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1) }
  return <div className="flex min-w-0 flex-col gap-space-md">
    <section aria-label="Tổng hợp kế hoạch nhập" className="agrisage-summary-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <KpiCard title="Bản nháp" value={summary?.draft ?? '—'} />
      <KpiCard title="Chờ duyệt" value={summary?.pendingApproval ?? '—'} />
      <KpiCard title="Đã duyệt, chưa đặt" value={summary?.committed ?? '—'} />
      <KpiCard title="Chờ nhận hàng" value={summary?.awaitingReceipt ?? '—'} />
      <KpiCard title="Hoàn thành" value={summary?.completed ?? '—'} />
      <KpiCard title="Chi phí nhập dự kiến còn lại đã có đơn giá" className="col-span-full border-slate-200 lg:col-span-1"
        value={summary?.remainingEstimatedTotal == null ? '—' : formatVnd(summary.remainingEstimatedTotal)}
        subtitle={summary?.draftsMissingUnitCost ? `${summary.draftsMissingUnitCost} bản nháp chưa đủ đơn giá, không tính vào tổng` : undefined} />
    </section>
    <ListToolbar search={{ value: search, onChange: changeFilter(setSearch), label: 'Tìm kiếm kế hoạch', placeholder: 'Tìm mã kế hoạch, nhà cung cấp, mã hoặc tên sản phẩm…' }}
      onClear={() => { setSearch(''); setSupplierId(''); setStatus(''); setFromDate(''); setToDate(''); clearProductFilter() }}>
      <FilterSelect label="Trạng thái" value={status} onChange={value => changeFilter(setStatus)(value as '' | PurchasePlanStatus)}
        options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]} />
      <div className="agrisage-filter relative" data-label-placement="inside">
        <label htmlFor="filter-plan-supplier" className="agrisage-filter-caption">Nhà cung cấp</label>
        <SupplierSelect id="filter-plan-supplier" value={supplierId} activeOnly={false} emptyLabel="Tất cả nhà cung cấp"
          className="appearance-none pr-9" onChange={changeFilter(setSupplierId)} />
      </div>
      <DateFilter label="Ngày nhận từ" value={fromDate} max={toDate || undefined}
        onChange={event => changeFilter(setFromDate)(event.target.value)} />
      <DateFilter label="Ngày nhận đến" value={toDate} min={fromDate || undefined}
        onChange={event => changeFilter(setToDate)(event.target.value)} />
    </ListToolbar>
    {storeProductId && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3 text-sm">
      <span>{pendingOnly ? 'Kế hoạch còn chờ nhập' : 'Kế hoạch nhập'}: <strong>{productName}</strong></span>
      <button type="button" onClick={clearProductFilter} className="font-semibold text-primary underline">Bỏ lọc sản phẩm</button>
    </div>}
    {problem && <p role="alert" className="text-rose-700">{problem}</p>}
    {list.error && <p role="alert" className="text-rose-700">{list.error} <button className="underline" onClick={list.refresh}>Thử lại</button></p>}
    {list.data && !summary && <p role="status" className="text-sm text-on-surface-variant">API đang chạy chưa cung cấp số liệu tổng hợp và mã kế hoạch.</p>}
    <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
        <h2 className="text-sm font-semibold text-on-surface">Danh sách kế hoạch</h2>
        {list.data && <span className="text-sm tabular-nums text-on-surface-variant">{list.data.totalCount.toLocaleString('vi-VN')} kế hoạch</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left" aria-label="Danh sách kế hoạch nhập">
          <thead className="border-b border-outline-variant bg-surface-container-low text-xs uppercase tracking-wider text-on-surface-variant">
            <tr>
              <th scope="col" className="w-[36%] px-4 py-3 font-medium">Mã KH / Nhà cung cấp</th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 text-center font-medium">Mặt hàng</th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Giá trị dự kiến</th>
              <th scope="col" className="whitespace-nowrap px-3 py-3 font-medium">Ngày nhận</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-center font-medium">Trạng thái</th>
              <th scope="col" className="w-16 whitespace-nowrap px-4 py-3 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant/50 text-sm">
            {!list.data?.items.length ? <EmptyTableRow colSpan={6} message={list.loading ? 'Đang tải kế hoạch…' : list.error || problem ? 'Chưa thể hiển thị kế hoạch.' : 'Chưa có kế hoạch phù hợp.'} />
              : list.data.items.map(plan => <tr key={plan.id} className="transition-colors hover:bg-surface-container-low">
                <td className="px-4 py-3">
                  <button type="button" className="text-left font-mono text-xs font-semibold text-primary hover:underline" onClick={() => select(plan.id)}>
                    {plan.planNumber || plan.supplierName}
                  </button>
                  {plan.planNumber && <p className="mt-0.5 text-on-surface">{plan.supplierName}</p>}
                  {plan.createdByName && <p className="mt-0.5 text-xs text-on-surface-variant">Người lập {plan.createdByName}</p>}
                </td>
                <td className="px-3 py-3 text-center tabular-nums">{plan.itemCount ?? '—'}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums"><Estimate amount={plan.estimatedTotal} /></td>
                <td className="whitespace-nowrap px-3 py-3 tabular-nums">{vnDate(plan.expectedOn)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-center">
                  <Status status={plan.status} />
                  {(receivingStatus(plan.status) || plan.status === 'COMPLETED') && (plan.progressPercent ?? 0) >= 1 &&
                    <p className="mt-0.5 text-xs text-on-surface-variant">Đã nhận {Math.floor(plan.progressPercent)}%</p>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <RowActionsMenu triggerLabel={'Thao tác kế hoạch ' + (plan.planNumber || plan.supplierName)} actions={[
                    { label: 'Xem chi tiết', icon: 'visibility', onClick: () => select(plan.id) },
                    ...(receivingStatus(plan.status) && has('GOODS_RECEIPTS.CREATE') ? [{ label: 'Tạo phiếu nhập', icon: 'add',
                      onClick: () => { setReceivingId(plan.id); select(plan.id) } }] : []),
                  ]} />
                </td>
              </tr>)}
          </tbody>
        </table>
      </div>
      {list.data && <ServerPagination page={page} pageSize={list.data.pageSize} totalCount={list.data.totalCount}
        totalPages={list.data.totalPages} unitLabel="kế hoạch" onPageChange={setPage} />}
    </div>
    {id && !receiving && !editing && (selected
      ? <PlanDetail key={selected.id + ':' + selected.status + ':' + selected.expectedOn} plan={selected}
        onClose={() => { setReceivingId(null); setEditingDraft(null); select(null) }}
        onReceive={() => setReceivingId(selected.id)} onEdit={() => setEditingDraft(selected)}
        onChanged={() => { list.refresh(); detail.refresh() }} />
      : <DetailModal open title="Kế hoạch nhập" onClose={() => { setReceivingId(null); setEditingDraft(null); select(null) }}>
        <ModalLayout header={<h3>Kế hoạch nhập</h3>}>
          {detail.error ? <p role="alert">{detail.error} <button onClick={detail.refresh}>Thử lại</button></p> : <p role="status">Đang tải kế hoạch…</p>}
        </ModalLayout>
      </DetailModal>)}
    {selected && receiving && receivingStatus(selected.status) && <CreateReceiptModal plan={selected} onClose={() => setReceivingId(null)}
      onCreated={receiptId => navigate(RECEIPTS_BASE + '/' + receiptId)} />}
    {selected && receiving && !receivingStatus(selected.status) && <DetailModal open onClose={() => setReceivingId(null)}>
      <ModalLayout header={<h3>Kế hoạch nhập</h3>}><p>Kế hoạch này hiện không nhận thêm hàng.</p></ModalLayout>
    </DetailModal>}
    {editing && <CreatePurchasePlanModal draft={editing} onClose={() => setEditingDraft(null)} onCreated={() => setEditingDraft(null)} />}
  </div>
}

function PlanDetail({ plan, onClose, onReceive, onEdit, onChanged }: {
  plan: PurchasePlan; onClose: () => void; onReceive: () => void; onEdit: () => void; onChanged: () => void
}) {
  const { currentRole, user } = useAuth()
  const [date, setDate] = useState(plan.expectedOn)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editingDate, setEditingDate] = useState(false)
  const { has } = usePermission()
  const open = receivingStatus(plan.status)
  const canOrder = plan.status === 'COMMITTED' || open
  const canDownload = ['COMMITTED', 'ORDERED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CLOSED_SHORT'].includes(plan.status)
  const owner = currentRole === 'agent'
  const [decision, setDecision] = useState<PlanDecision | null>(null)
  const [reason, setReason] = useState('')
  const editable = plan.status === 'DRAFT' || plan.status === 'REJECTED'
  const pending = plan.status === 'PENDING_APPROVAL'
  const creator = plan.createdBy === user?.id
  const today = todayIsoVn()

  async function downloadOrder() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { blob, fileName } = await purchasePlansApi.downloadOrder(plan.id)
      saveBlob(blob, fileName ?? `Don-dat-hang-${plan.planNumber}.xlsx`)
    } catch (problem) {
      setError(describeError(problem, 'Không tải được đơn đặt hàng'))
    } finally {
      setBusy(false)
    }
  }

  async function change(action: 'commit' | 'order' | 'cancel' | 'submit' | 'reject' | 'closeShort') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'cancel') await purchasePlansApi.cancel(plan.id, reason.trim())
      else if (action === 'commit') await purchasePlansApi.commit(plan.id)
      else if (action === 'submit') await purchasePlansApi.submit(plan.id)
      else if (action === 'reject') await purchasePlansApi.reject(plan.id, reason.trim())
      else if (action === 'closeShort') await purchasePlansApi.closeShort(plan.id, reason.trim())
      else await purchasePlansApi.order(plan.id, date)
      setDecision(null)
      setReason('')
      onChanged()
      setEditingDate(false)
    } catch (problem) {
      setError(describeError(problem, 'Không cập nhật được kế hoạch'))
    } finally {
      setBusy(false)
    }
  }

  function askDecision(value: PlanDecision) {
    setError('')
    setReason('')
    setDecision(value)
  }

  return <>
    <DetailModal open={!decision} title={'Kế hoạch ' + (plan.planNumber || plan.supplierName)} busy={busy} onClose={onClose} panelClassName="purchase-plan-detail-panel" initialFocus="panel">
      <ModalLayout header={<div className="space-y-1">
        <h3 className="text-lg font-semibold">{plan.planNumber || 'Kế hoạch nhập hàng'}</h3>
        <p className="text-sm font-medium">{plan.supplierName}</p>
        <Status status={plan.status} />
      </div>} footer={<div>
        {owner && <RowActionsMenu triggerLabel="Thao tác khác" disabled={busy}
          triggerContent={<><MoreHorizontal size={16} aria-hidden="true" />Thao tác khác<ChevronDown size={14} aria-hidden="true" /></>}
          actions={[
            ...(open ? [{ label: 'Kết thúc thiếu hàng', icon: 'inventory_2', permissionCodes: ['GOODS_RECEIPTS.CANCEL'], onClick: () => askDecision('closeShort') }] : []),
            ...(canOrder || editable || pending ? [{ label: 'Hủy kế hoạch', icon: 'cancel', tone: 'danger' as const, permissionCodes: ['GOODS_RECEIPTS.CANCEL'], onClick: () => askDecision('cancel') }] : []),
          ]} />}
        {editable && (owner || creator) && <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}>
          <button type="button" className={secondary} disabled={busy} onClick={onEdit}>Chỉnh sửa</button>
        </PermissionAction>}
        {owner && pending && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
          <button type="button" className={secondary} disabled={busy} onClick={() => askDecision('reject')}>Từ chối</button>
        </PermissionAction>}
        {open && <PermissionAction codes={['GOODS_RECEIPTS.IMPORT', 'GOODS_RECEIPTS.PREVIEW_IMPORT']}>
          <Link className={secondary + ' inline-flex items-center gap-2'} aria-disabled={busy}
            onClick={event => { if (busy) event.preventDefault() }}
            to={RECEIPTS_BASE + '/import?' + new URLSearchParams({ plan: plan.id })}><Sheet size={16} aria-hidden="true" />Nhận từ Excel</Link>
        </PermissionAction>}
        {open && <PermissionAction codes={['GOODS_RECEIPTS.CREATE']}>
          <button type="button" className={primary + ' inline-flex items-center gap-2'} disabled={busy} onClick={onReceive}><Plus size={16} aria-hidden="true" />Lập phiếu nhận</button>
        </PermissionAction>}
        {editable && creator && !owner && <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}>
          <button type="button" className={primary} disabled={busy || plan.expectedOn < today} onClick={() => void change('submit')}>
            {plan.status === 'REJECTED' ? 'Gửi duyệt lại' : 'Gửi duyệt'}
          </button>
        </PermissionAction>}
        {owner && (pending || (editable && creator)) && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
          <button type="button" className={primary} disabled={busy || plan.expectedOn < today} onClick={() => void change('commit')}>Duyệt kế hoạch</button>
        </PermissionAction>}
        {owner && plan.status === 'COMMITTED' && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
          <button type="button" className={primary} disabled={busy || !date || date < today} onClick={() => void change('order')}>Xác nhận đã đặt hàng</button>
        </PermissionAction>}
      </div>}>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <section className={panel + ' space-y-4'}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="font-semibold">Thông tin kế hoạch</h4>
            {canDownload && <PermissionAction codes={['REPLENISHMENT.READ']}>
              <button type="button" className={secondary + ' inline-flex items-center gap-2 text-primary'} disabled={busy} onClick={() => void downloadOrder()}><Download size={16} aria-hidden="true" />{plan.status === 'PARTIALLY_RECEIVED' ? 'Tải Excel đợt tiếp theo' : 'Tải đơn đặt hàng'}</button>
            </PermissionAction>}
          </div>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
            <div><dt className="text-on-surface-variant">Ngày lập</dt><dd className="mt-1">{plan.createdAt ? vnDate(plan.createdAt) : '—'}</dd></div>
            <div><dt className="text-on-surface-variant">Người lập</dt><dd className="mt-1">{plan.createdByName ?? '—'}</dd></div>
            <div><dt className="text-on-surface-variant">Tổng dự kiến</dt><dd className="mt-1 font-semibold"><Estimate amount={plan.estimatedTotal} /></dd></div>
            <div className="sm:col-span-2">
              <dt className="text-on-surface-variant">Ngày dự kiến nhận</dt>
              <dd className="mt-1">
                {editingDate ? <div className="flex flex-wrap items-center gap-2">
                  <DateInput id="plan-detail-date" aria-label="Ngày dự kiến nhận" value={date} min={today} disabled={busy}
                    className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm"
                    onChange={event => setDate(event.target.value)} />
                  {open && <button type="button" className={primary} disabled={busy || !date || date < today || date === plan.expectedOn} onClick={() => void change('order')}>Lưu ngày dự kiến</button>}
                  <button type="button" className={secondary} disabled={busy} onClick={() => { setDate(plan.expectedOn); setEditingDate(false) }}>Quay lại</button>
                </div> : <div className="flex items-center gap-2">
                  <span className="font-semibold">{vnDate(plan.expectedOn)}</span>
                  {owner && canOrder && has('GOODS_RECEIPTS.CONFIRM') && <button type="button" disabled={busy} className="rounded p-1 text-on-surface-variant hover:text-primary" aria-label="Sửa ngày dự kiến nhận" onClick={() => setEditingDate(true)}><Pencil size={15} aria-hidden="true" /></button>}
                </div>}
              </dd>
            </div>
            <div><dt className="text-on-surface-variant">Ngày duyệt</dt><dd className="mt-1">{plan.committedAt ? vnDate(plan.committedAt) : '—'}</dd></div>
          </dl>
          {plan.note && <p className="whitespace-pre-wrap text-sm"><strong>Ghi chú</strong><br />{plan.note}</p>}
        </section>
        <PurchasePlanReceiving plan={plan} />
        <ApprovalHistory events={plan.approvalHistory} />
      </ModalLayout>
    </DetailModal>
    {decision && <PurchasePlanDecisionModal plan={plan} decision={decision} reason={reason} onReasonChange={setReason}
      busy={busy} error={error} onClose={() => { setDecision(null); setError('') }} onConfirm={() => void change(decision)} />}
  </>
}
