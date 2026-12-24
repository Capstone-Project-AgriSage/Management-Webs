import { useCallback, useState } from 'react'
import { describeError } from '@/api/client'
import { stockDisposalsApi, type StockDisposal } from '@/api/stockDisposalsApi'
import ConfirmModal from '@/components/ui/ConfirmModal'
import DetailModal from '@/components/ui/DetailModal'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import FilterSelect from '@/components/ui/FilterSelect'
import ListToolbar from '@/components/ui/ListToolbar'
import ModalLayout from '@/components/ui/ModalLayout'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import StatusBadge from '@/components/ui/StatusBadge'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { useReportData } from '@/features/agent/reports/useReportData'
import { formatDate, formatQtyUnit } from '@/utils/units'
import { vnDate } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import { DISPOSAL_STATUS, disposalPackages, disposalReasonLabel } from './disposalLabels'

const quantityText = (row: StockDisposal) => {
  const packages = disposalPackages(row)
  return formatQtyUnit(row.quantityBase, row.baseUnit) + (packages ? ` (${packages})` : '')
}

export default function StockDisposalsPage({ onChanged }: { onChanged: () => void }) {
  const { has } = usePermission()
  const { user, currentRole } = useAuth()
  const { showToast } = useToast()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<StockDisposal | null>(null)
  const [decision, setDecision] = useState<{ row: StockDisposal; action: 'confirm' | 'cancel' } | null>(null)
  const [busy, setBusy] = useState(false)
  const manager = currentRole === 'agent' || currentRole === 'admin'
  const canWrite = has('STOCK_ADJUSTMENTS.CREATE')
  const canSubmit = has('STOCK_DISPOSALS.CREATE')
  const canRead = has('INVENTORY.READ')
  const load = useCallback((signal: AbortSignal) => canRead
    ? stockDisposalsApi.list({ search: term.trim() || undefined, status: status || undefined, page, pageSize: 10 }, signal)
    : Promise.resolve({ items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 1 }), [term, status, page, canRead])
  const { data, loading, error, refresh } = useReportData(load)
  useRealtimeRefresh(['inventory'], refresh)
  async function decide() {
    if (!decision || busy || !canWrite || (decision.action === 'confirm' && !manager)) return
    setBusy(true)
    try {
      const result = await stockDisposalsApi[decision.action](decision.row.id)
      showToast(result.status === 'COMPLETED' ? 'Đã xác nhận xuất hủy và ghi giảm tồn kho' : 'Đã hủy phiếu, tồn kho giữ nguyên', 'success')
      setDecision(null); setSelected(null); setPage(1); refresh(); onChanged()
    } catch (err) { showToast(describeError(err, 'Không cập nhật được phiếu xuất hủy.'), 'error'); refresh() }
    finally { setBusy(false) }
  }
  if (!has('INVENTORY.READ')) return <p role="alert">Bạn cần quyền xem tồn kho để xem phiếu xuất hủy.</p>
  return <div className="space-y-4">
    <p className="text-sm text-on-surface-variant">Phiếu chờ xác nhận chưa làm giảm tồn. Chủ cửa hàng xác nhận sau khi hàng đã được xuất hủy thực tế.</p>
    <ListToolbar search={{ value: search, onChange: value => { setSearch(value); setPage(1) }, placeholder: 'Tìm mã phiếu, sản phẩm hoặc số lô...' }} onClear={() => { setSearch(''); setStatus(''); setPage(1) }}>
      <FilterSelect label="Trạng thái phiếu" value={status} onChange={value => { setStatus(value); setPage(1) }} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(DISPOSAL_STATUS).map(([value, label]) => ({ value, label }))]} />
    </ListToolbar>
    {error && <p role="alert" className="text-sm text-rose-600">{error} <button type="button" className="underline" onClick={refresh}>Thử lại</button></p>}
    <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest"><div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="bg-surface-container-low text-xs uppercase text-on-surface-variant"><tr>{['Mã phiếu', 'Sản phẩm / Lô', 'Số lượng xuất hủy', 'Lý do', 'Giá trị xuất hủy', 'Người lập / Ngày lập', 'Trạng thái', 'Thao tác'].map(h => <th key={h} className="whitespace-nowrap px-4 py-3">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-outline-variant/50">{loading ? <EmptyTableRow colSpan={8} message="Đang tải phiếu xuất hủy..." /> : !data?.items.length ? <EmptyTableRow colSpan={8} message={error ? 'Chưa tải được dữ liệu.' : 'Chưa có phiếu xuất hủy phù hợp.'} /> : data.items.map(row => <tr key={row.id} className="hover:bg-surface-container-low">
        <td className="whitespace-nowrap px-4 py-3"><button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSelected(row)}>{row.number}</button></td>
        <td className="min-w-52 px-4 py-3"><strong>{row.productName}</strong><p className="text-xs text-on-surface-variant">{row.sku} · Lô {row.lotNumber ?? 'Không số lô'}</p></td>
        <td className="whitespace-nowrap px-4 py-3 font-semibold">{formatQtyUnit(row.quantityBase, row.baseUnit)}{disposalPackages(row) && <p className="text-xs font-normal text-on-surface-variant">{disposalPackages(row)}</p>}</td>
        <td className="px-4 py-3">{disposalReasonLabel(row.reasonCode)}</td>
        <td className="whitespace-nowrap px-4 py-3">{formatVnd(row.value)}{row.status === 'PENDING_CONFIRMATION' && <p className="text-xs text-on-surface-variant">Ước tính</p>}</td>
        <td className="whitespace-nowrap px-4 py-3">{row.createdByName}<p className="text-xs text-on-surface-variant">{vnDate(row.createdAt)}</p></td>
        <td className="whitespace-nowrap px-4 py-3"><StatusBadge label={DISPOSAL_STATUS[row.status]} className={row.status === 'COMPLETED' ? 'text-emerald-600' : row.status === 'PENDING_CONFIRMATION' ? 'text-amber-700' : 'text-on-surface-variant'} /></td>
        <td className="px-4 py-3 text-right"><RowActionsMenu triggerLabel={`Thao tác phiếu xuất hủy ${row.number}`} actions={[
          { label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(row) },
          ...(row.status === 'PENDING_CONFIRMATION' && manager && canWrite ? [{ label: 'Xác nhận đã xuất hủy', icon: 'check_circle', onClick: () => setDecision({ row, action: 'confirm' }) }] : []),
          ...(row.status === 'PENDING_CONFIRMATION' && canSubmit && (manager || row.createdBy === user?.id) ? [{ label: 'Hủy phiếu', icon: 'cancel', tone: 'danger' as const, onClick: () => setDecision({ row, action: 'cancel' }) }] : []),
        ]} /></td>
      </tr>)}</tbody>
    </table></div><ServerPagination page={page} pageSize={10} totalCount={data?.totalCount ?? 0} totalPages={data?.totalPages ?? 1} unitLabel="phiếu xuất hủy" onPageChange={setPage} /></div>
    {selected && <DetailModal open title="Chi tiết phiếu xuất hủy" onClose={() => setSelected(null)} widthClassName="max-w-xl"><ModalLayout header={<div className="space-y-1 pr-8"><h3 className="text-lg font-semibold">Phiếu xuất hủy {selected.number}</h3><p className="text-sm">{selected.productName} · Lô {selected.lotNumber ?? 'Không số lô'}</p></div>} footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" className="rounded-lg border border-outline-variant px-3 py-2 text-sm" onClick={() => setSelected(null)}>Đóng</button>{selected.status === 'PENDING_CONFIRMATION' && manager && canWrite && <button type="button" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary" onClick={() => setDecision({ row: selected, action: 'confirm' })}>Xác nhận đã xuất hủy</button>}</div>}>
      <StatusBadge label={DISPOSAL_STATUS[selected.status]} />
      <dl className="grid grid-cols-2 gap-4 text-sm">{[
        ['Hạn sử dụng', formatDate(selected.expiryDate)], ['Số lượng xuất hủy', quantityText(selected)],
        ['Lý do', disposalReasonLabel(selected.reasonCode)], ['Giá trị xuất hủy', formatVnd(selected.value)],
        ['Người lập', selected.createdByName], ['Ngày lập', vnDate(selected.createdAt)],
        ...(selected.confirmedAt ? [['Người xác nhận', selected.confirmedByName ?? '—'], ['Ngày xác nhận', vnDate(selected.confirmedAt)]] : []),
      ].map(([label, value]) => <div key={label}><dt className="text-on-surface-variant">{label}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}</dl>
      <p className="text-sm"><span className="text-on-surface-variant">Ghi chú: </span>{selected.note || 'Không có'}</p>
      {selected.status === 'PENDING_CONFIRMATION' && <p className="text-xs text-on-surface-variant">Tồn kho chưa giảm. Giá trị là ước tính; số lượng chưa giữ cho đơn và giá vốn sẽ được kiểm tra lại khi xác nhận.</p>}
    </ModalLayout></DetailModal>}
    <ConfirmModal open={decision !== null} busy={busy} title={decision?.action === 'confirm' ? 'Xác nhận xuất hủy thực tế' : 'Hủy phiếu xuất hủy'} confirmLabel={decision?.action === 'confirm' ? 'Xác nhận đã xuất hủy' : 'Hủy phiếu'} onClose={() => { if (!busy) setDecision(null) }} onConfirm={() => void decide()} message={decision?.action === 'confirm'
      ? `Xác nhận ${quantityText(decision.row)} ${decision.row.productName} đã được xuất hủy thực tế? Hệ thống sẽ ghi giảm tồn kho và hoàn thành phiếu. Thao tác này chỉ ghi sổ một lần.`
      : 'Hủy yêu cầu đang chờ xác nhận. Tồn kho giữ nguyên.'} />
  </div>
}
