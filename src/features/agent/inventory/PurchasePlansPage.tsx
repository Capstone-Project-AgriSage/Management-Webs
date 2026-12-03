import { useCallback, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { describeError } from '@/api/client'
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
import { CreateReceiptModal } from '@/features/agent/purchases/GoodsReceiptsPage'
import SupplierSelect from '@/features/agent/purchases/SupplierSelect'
import { RECEIPTS_BASE, RECEIPT_STATUS_LABEL } from '@/features/agent/purchases/receiptLabels'
import type { ReceiptStatus } from '@/api/goodsReceiptsApi'
import { useReportData } from '@/features/agent/reports/useReportData'
import { todayIsoVn, vnDate } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import { formatQty, formatQtyUnit } from '@/utils/units'
import CreatePurchasePlanModal from './CreatePurchasePlanModal'

const statusLabels: Record<PurchasePlanStatus, string> = {
  DRAFT: 'Nháp', COMMITTED: 'Đã chốt', ORDERED: 'Chờ nhận hàng', PARTIALLY_RECEIVED: 'Đã nhận một phần',
  COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy',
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

function quantity(line: PurchasePlan['lines'][number], baseQuantity: number) {
  if (!line.purchaseUnit) return formatQtyUnit(baseQuantity, line.baseUnit)
  const packSize = line.conversionToBase
  const packs = Math.floor(baseQuantity / packSize)
  const remainder = baseQuantity % packSize
  return formatQty(packs) + ' ' + line.purchaseUnit + (remainder ? ' + ' + formatQtyUnit(remainder, line.baseUnit) : '')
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
  const term = useDebouncedValue(search)
  const problem = fromDate && toDate && fromDate > toDate ? 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' : null
  const loadList = useCallback((signal: AbortSignal) => purchasePlansApi.list({
    page, search: term.trim() || undefined, status: status || undefined, supplierId: supplierId || undefined,
    fromDate: fromDate || undefined, toDate: toDate || undefined,
  }, signal), [page, term, status, supplierId, fromDate, toDate])
  const loadDetail = useCallback((signal: AbortSignal) => id ? purchasePlansApi.get(id, signal) : Promise.resolve(null), [id])
  const list = useReportData(loadList, problem, true)
  const detail = useReportData(loadDetail, null, true)
  useRealtimeRefresh(['inventory'], () => {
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

  const selected = detail.data?.id === id ? detail.data : null
  const summary = list.data?.summary
  const receiving = selected && receivingId === selected.id
  const editing = editingDraft?.id === id ? editingDraft : null
  const changeFilter = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1) }
  return <div className="flex min-w-0 flex-col gap-space-md">
    <section aria-label="Tổng hợp kế hoạch nhập" className="agrisage-summary-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <KpiCard title="Bản nháp" value={summary?.draft ?? '—'} />
      <KpiCard title="Đã chốt, chưa đặt" value={summary?.committed ?? '—'} />
      <KpiCard title="Chờ nhận hàng" value={summary?.awaitingReceipt ?? '—'} />
      <KpiCard title="Hoàn thành" value={summary?.completed ?? '—'} />
      <KpiCard title="Chi phí nhập dự kiến còn lại đã có đơn giá" className="col-span-full border-slate-200 lg:col-span-1"
        value={summary?.remainingEstimatedTotal == null ? '—' : formatVnd(summary.remainingEstimatedTotal)}
        subtitle={summary?.draftsMissingUnitCost ? `${summary.draftsMissingUnitCost} bản nháp chưa đủ đơn giá, không tính vào tổng` : undefined} />
    </section>
    <ListToolbar search={{ value: search, onChange: changeFilter(setSearch), label: 'Tìm kiếm kế hoạch', placeholder: 'Tìm theo mã kế hoạch hoặc nhà cung cấp…' }}
      onClear={() => { setSearch(''); setSupplierId(''); setStatus(''); setFromDate(''); setToDate(''); setPage(1) }}>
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
        onReceive={() => setReceivingId(selected.id)} onEdit={() => setEditingDraft(selected)} />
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

function PlanDetail({ plan, onClose, onReceive, onEdit }: {
  plan: PurchasePlan; onClose: () => void; onReceive: () => void; onEdit: () => void
}) {
  const { currentRole, user } = useAuth()
  const [date, setDate] = useState(plan.expectedOn)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const open = receivingStatus(plan.status)
  const canOrder = plan.status === 'COMMITTED' || open
  const owner = currentRole === 'agent'
  const draft = plan.status === 'DRAFT'
  const title = plan.planNumber ? plan.planNumber + ' · ' + plan.supplierName : plan.supplierName
  const linesByProduct = new Map(plan.lines.map(line => [line.storeProductId, line]))
  const today = todayIsoVn()

  async function change(action: 'commit' | 'order' | 'cancel') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'cancel') await purchasePlansApi.cancel(plan.id)
      else if (action === 'commit') await purchasePlansApi.commit(plan.id)
      else await purchasePlansApi.order(plan.id, date)
      setConfirmCancel(false)
    } catch (problem) {
      setError(describeError(problem, 'Không cập nhật được kế hoạch'))
    } finally {
      setBusy(false)
    }
  }

  return <DetailModal open title={'Kế hoạch ' + (plan.planNumber || plan.supplierName)} busy={busy} onClose={onClose} widthClassName="max-w-4xl">
    <ModalLayout header={<div className="space-y-1">
      <h3 className="text-lg font-semibold">{title}</h3><Status status={plan.status} />
    </div>} footer={<div className="flex flex-wrap justify-end gap-2">
      {open && <PermissionAction codes={['GOODS_RECEIPTS.CREATE']}>
        <button type="button" className={primary} disabled={busy} onClick={onReceive}>Lập phiếu nhận đợt này</button>
      </PermissionAction>}
      {open && <PermissionAction codes={['GOODS_RECEIPTS.IMPORT', 'GOODS_RECEIPTS.PREVIEW_IMPORT']}>
        <Link className={secondary} to={RECEIPTS_BASE + '/import?' + new URLSearchParams({ plan: plan.id, supplier: plan.supplierId })}>Nhận hàng từ Excel</Link>
      </PermissionAction>}
      {draft && (owner || plan.createdBy === user?.id) && <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}>
        <button type="button" className={secondary} disabled={busy} onClick={onEdit}>Chỉnh sửa nháp</button>
      </PermissionAction>}
      {owner && draft && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
        <button type="button" className={primary} disabled={busy || plan.expectedOn < today} onClick={() => void change('commit')}>Chốt kế hoạch</button>
      </PermissionAction>}
      {owner && canOrder && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
        <button type="button" className={plan.status === 'COMMITTED' ? primary : secondary} disabled={busy || !date || date < today || (open && date === plan.expectedOn)}
          onClick={() => void change('order')}>{plan.status === 'COMMITTED' ? 'Xác nhận đã đặt hàng' : 'Lưu ngày dự kiến'}</button>
      </PermissionAction>}
      {owner && (canOrder || draft) && <PermissionAction codes={['GOODS_RECEIPTS.CANCEL']}>
        <button type="button" disabled={busy} className={secondary + ' text-rose-700'}
          onClick={() => confirmCancel ? void change('cancel') : setConfirmCancel(true)}>{confirmCancel ? 'Xác nhận hủy kế hoạch' : 'Hủy kế hoạch'}</button>
      </PermissionAction>}
    </div>}>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {confirmCancel && <p role="status">Sau khi hủy, phần còn thiếu sẽ được đưa trở lại vào đề xuất nhập. <button className="underline" onClick={() => setConfirmCancel(false)}>Quay lại</button></p>}
      <section className={panel + ' space-y-3'}>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-on-surface-variant">Ngày lập</dt><dd>{plan.createdAt ? vnDate(plan.createdAt) : '—'}</dd></div>
          <div><dt className="text-on-surface-variant">Người lập</dt><dd>{plan.createdByName ?? '—'}</dd></div>
          <div><dt className="text-on-surface-variant">Tổng dự kiến</dt><dd className="font-semibold"><Estimate amount={plan.estimatedTotal} /></dd></div>
        </dl>
        <div className="grid w-full max-w-56 gap-1.5">
          <label className="text-sm font-medium text-on-surface" htmlFor="plan-detail-date">Ngày dự kiến nhận</label>
          <DateInput id="plan-detail-date" value={date} min={today} disabled={busy || !owner || !canOrder}
            className="w-full min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface disabled:bg-surface-container-low"
            onChange={event => setDate(event.target.value)} />
        </div>
        {plan.note && <p className="whitespace-pre-wrap text-sm"><strong>Ghi chú</strong><br />{plan.note}</p>}
      </section>
      <section className={panel + ' space-y-3'}>
        <h4 className="font-semibold">Tiến độ theo sản phẩm</h4>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
          <thead className="text-on-surface-variant"><tr>{['Sản phẩm', 'Số lượng đặt', 'Đã ghi sổ', 'Còn thiếu', 'Đơn giá dự kiến'].map(label => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
          <tbody>{plan.lines.map(line => <tr key={line.storeProductId} className="border-t border-outline-variant">
            <td className="p-2">{line.productName}<span className="block text-xs text-on-surface-variant">{line.sku}</span></td>
            <td className="p-2">{quantity(line, line.orderedBaseQuantity)}</td>
            <td className="p-2 text-primary">{quantity(line, line.receivedBaseQuantity)}</td>
            <td className="p-2">{quantity(line, line.remainingBaseQuantity ?? (line.orderedBaseQuantity - line.receivedBaseQuantity))}</td>
            <td className="p-2">{line.estimatedUnitCost == null ? '—' : formatVnd(line.estimatedUnitCost) + '/' + line.purchaseUnit}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <section className={panel + ' space-y-2'}>
        <h4 className="font-semibold">Các đợt nhận hàng</h4>
        {plan.receipts.length ? <ul className="divide-y divide-outline-variant">{plan.receipts.map(receipt => <li key={receipt.id} className="py-2 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <Link className="font-medium text-primary underline" to={RECEIPTS_BASE + '/' + receipt.id}>{receipt.receiptNumber}</Link>
            <span>{vnDate(receipt.receivedAt)} · {RECEIPT_STATUS_LABEL[receipt.status as ReceiptStatus] ?? receipt.status}</span>
          </div>
          {receipt.lines?.map((received, index) => {
            const line = linesByProduct.get(received.storeProductId)
            return line && <p key={received.storeProductId + ':' + index} className="text-xs text-on-surface-variant">{line.productName} · {quantity(line, received.baseQuantity)}</p>
          })}
        </li>)}</ul> : <p className="text-sm text-on-surface-variant">Chưa có phiếu nhận.</p>}
        {open && <p className="text-xs text-on-surface-variant">Tiến độ cập nhật khi phiếu nhập được ghi sổ.</p>}
      </section>
    </ModalLayout>
  </DetailModal>
}
