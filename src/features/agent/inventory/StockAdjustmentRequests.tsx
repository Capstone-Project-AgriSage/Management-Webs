import { useEffect, useState, type ReactNode } from 'react'
import { stockAdjustmentsApi, type AdjustmentView, type AdjustmentPage } from '@/api/stockAdjustmentsApi'
import { describeError } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import FilterSelect from '@/components/ui/FilterSelect'
import ListToolbar from '@/components/ui/ListToolbar'
import StatusBadge from '@/components/ui/StatusBadge'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { RefreshCw } from 'lucide-react'
import { formatQty, formatDateTime, unitLabel } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import { movementReasonLabel } from './stockLabels'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import StockHistorySummary from './StockHistorySummary'

const labels = { PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối' }
const statusClasses = { PENDING_APPROVAL: 'text-amber-700', APPROVED: 'text-emerald-600', REJECTED: 'text-rose-600' }
export default function StockAdjustmentRequests({ lotId, onChanged, navigation }: { lotId?: string; onChanged?: () => void; navigation?: ReactNode }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const [status, setStatus] = useState('')
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<AdjustmentPage | null>(null)
  const [selected, setSelected] = useState<AdjustmentView | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useBusinessDataRefresh(() => setRevision(r => r + 1), ['inventory'])
  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true); setError('')
      try {
        const result = await stockAdjustmentsApi.list({ page, inventoryLotId: lotId, search: term || undefined, status: status || undefined })
        if (!active) return
        if (page > Math.max(1, result.totalPages)) { setPage(Math.max(1, result.totalPages)); return }
        setData(result)
      } catch (e) { if (active) setError(describeError(e, 'Không tải được yêu cầu điều chỉnh.')) }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [page, lotId, revision, term, status])
  return <section aria-label="Yêu cầu điều chỉnh kho" className="flex min-w-0 flex-col gap-space-md">
    <StockHistorySummary label="Tổng hợp yêu cầu điều chỉnh kho" loading={loading} unit="yêu cầu" metrics={[
      { title: 'Tổng yêu cầu', value: error ? undefined : data?.totalCount },
      { title: 'Chờ duyệt', value: error ? undefined : data?.summary?.pendingApproval },
      { title: 'Đã duyệt', value: error ? undefined : data?.summary?.approved },
      { title: 'Đã từ chối', value: error ? undefined : data?.summary?.rejected },
    ]} />
    {navigation}
    <ListToolbar search={{ value: search, onChange: value => { setSearch(value.slice(0, 150)); setPage(1) }, placeholder: 'Tìm mã yêu cầu, sản phẩm, số lô hoặc người tạo…' }}
      onClear={() => { setSearch(''); setStatus(''); setPage(1) }}
      actions={<button type="button" disabled={loading} onClick={() => setRevision(r => r + 1)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-outline-variant px-3 text-sm font-medium text-on-surface-variant hover:bg-surface-container disabled:opacity-50"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />Làm mới</button>}>
      <FilterSelect label="Trạng thái" value={status} onChange={value => { setStatus(value); setPage(1) }} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(labels).map(([value, label]) => ({ value, label }))]} />
    </ListToolbar>
    <p className="text-sm text-on-surface-variant">Yêu cầu chờ duyệt chưa làm thay đổi tồn kho. Chủ cửa hàng phê duyệt sau khi đối chiếu số lượng thực tế.</p>
    {error && <p role="alert" className="text-sm text-error">{error} <button type="button" onClick={() => setRevision(r => r + 1)} className="underline">Thử lại</button></p>}
    <div className="flex flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm">
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm" aria-label="Danh sách yêu cầu điều chỉnh kho">
        <thead className="border-b border-outline-variant bg-surface-container-low text-xs uppercase tracking-wider text-on-surface-variant"><tr>{['Mã yêu cầu', 'Sản phẩm / Lô', 'Lý do điều chỉnh', 'Người tạo / Ngày tạo', 'Trạng thái', 'Thao tác'].map((h, index) => <th key={h} scope="col" className={`whitespace-nowrap px-4 py-3 font-medium ${index === 5 ? 'w-16 text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-outline-variant/50">{loading ? <EmptyTableRow colSpan={6} message="Đang tải yêu cầu điều chỉnh…" />
          : error ? <EmptyTableRow colSpan={6} message="Chưa tải được dữ liệu." />
          : !data?.items.length ? <EmptyTableRow colSpan={6} message={term || status ? 'Không có yêu cầu phù hợp với bộ lọc.' : 'Chưa có yêu cầu điều chỉnh kho.'} />
          : data.items.map(r => <tr key={r.id} className="hover:bg-surface-container-low">
            <td className="whitespace-nowrap px-4 py-3"><button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSelected(r)}>{r.number}</button></td>
            <td className="min-w-52 px-4 py-3"><div className="space-y-2">{r.lines.map(line => <div key={line.inventoryLotId}><p className="font-semibold">{line.productName}</p><p className="text-xs text-on-surface-variant">Lô {line.lotNumber ?? 'Không có số lô'}</p></div>)}</div></td>
            <td className="min-w-44 px-4 py-3">{movementReasonLabel(r.reasonCode)}</td>
            <td className="whitespace-nowrap px-4 py-3"><p>{r.createdByName || '—'}</p><p className="mt-1 text-xs text-on-surface-variant">{formatDateTime(r.createdAt)}</p></td>
            <td className="whitespace-nowrap px-4 py-3"><StatusBadge label={labels[r.status]} className={statusClasses[r.status]} /></td>
            <td className="px-4 py-3 text-right"><RowActionsMenu triggerLabel={`Thao tác yêu cầu ${r.number}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(r) }]} /></td>
          </tr>)}</tbody>
      </table></div>
      <ServerPagination page={page} pageSize={10} totalCount={error ? 0 : data?.totalCount ?? 0} totalPages={error ? 1 : Math.max(1, data?.totalPages ?? 1)} unitLabel="yêu cầu" onPageChange={setPage} />
    </div>
    {selected && <AdjustmentReview request={selected} onClose={() => setSelected(null)} onDone={() => { setSelected(null); setRevision(r => r + 1); onChanged?.() }} />}
  </section>
}

function AdjustmentReview({ request, onClose, onDone }: { request: AdjustmentView; onClose: () => void; onDone: () => void }) {
  const { currentRole } = useAuth()
  const canReview = (currentRole === 'agent' || currentRole === 'admin') && request.status === 'PENDING_APPROVAL'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const decide = async (approve: boolean) => {
    if (busy || !canReview) return
    if (!approve && !note.trim()) { setError('Nhập lý do từ chối.'); return }
    setBusy(true); setError('')
    try { await stockAdjustmentsApi.decide(request.id, approve, note); onDone() }
    catch (e) { setError(describeError(e, 'Không xử lý được yêu cầu.')) }
    finally { setBusy(false) }
  }
  return <DetailModal open title="Chi tiết yêu cầu điều chỉnh kho" busy={busy} onClose={onClose} widthClassName="max-w-2xl">
    <ModalLayout header={<div><h3 className="text-lg font-bold">Chi tiết yêu cầu điều chỉnh kho</h3><div className="mt-2 flex items-center justify-between gap-3 text-sm"><span>{request.number}</span><StatusBadge label={labels[request.status]} className={statusClasses[request.status]} /></div></div>}
      footer={canReview ? <div className="flex justify-end gap-3"><button type="button" className="rounded-lg border border-error px-4 py-2 text-error" disabled={busy} onClick={() => void decide(false)}>Từ chối</button><button type="button" className="rounded-lg bg-primary px-4 py-2 text-on-primary" disabled={busy} onClick={() => void decide(true)}>{busy ? 'Đang xử lý…' : 'Phê duyệt'}</button></div> : <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2">Đóng</button>}
      bodyClassName="space-y-4">
      <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-on-surface-variant">Người tạo</dt><dd>{request.createdByName}</dd></div><div><dt className="text-on-surface-variant">Ngày tạo</dt><dd>{formatDateTime(request.createdAt)}</dd></div></dl>
      {request.lines.map(line => {
        const s = line.snapshot
        const rows: [string, number, number][] = [
          ...(s.whole != null && s.countedWhole != null ? [[`${unitLabel(line.packageUnit ?? 'BAG')} nguyên`, s.whole, s.countedWhole] as [string, number, number]] : []),
          ...(s.loose != null && s.countedLoose != null ? [[`${unitLabel(line.baseUnit)} lẻ`, s.loose, s.countedLoose] as [string, number, number]] : []),
          [`Tổng tồn (${unitLabel(line.baseUnit)})`, s.quantity, s.quantity + line.delta],
        ]
        return <section key={line.inventoryLotId} className="space-y-3 border-t border-outline-variant pt-3"><div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-on-surface-variant">Sản phẩm</p><strong>{line.productName}</strong></div><div><p className="text-on-surface-variant">Số lô</p><strong>{line.lotNumber ?? 'Không có số lô'}</strong></div></div>
          <h4 className="font-semibold">Chi tiết điều chỉnh</h4><table className="w-full text-sm"><thead><tr><th className="py-2 text-left">Đơn vị</th><th className="text-right">Trước</th><th className="text-right">Sau</th><th className="text-right">Chênh lệch</th></tr></thead><tbody>{rows.map(([label, before, after]) => <tr key={label} className="border-t border-outline-variant"><td className="py-2">{label}</td><td className="text-right">{formatQty(before)}</td><td className="text-right">{formatQty(after)}</td><td className={`text-right ${after < before ? 'text-error' : ''}`}>{after > before ? '+' : ''}{formatQty(after - before)}</td></tr>)}</tbody></table>
          <p className="flex justify-between text-sm"><span>{request.status === 'APPROVED' ? 'Giá trị điều chỉnh' : 'Giá trị điều chỉnh dự kiến'}</span><strong>{formatVnd(line.estimatedValue * Math.sign(line.delta))}</strong></p>
          {s.reviewedAt && <p className="text-sm">Ghi chú chủ cửa hàng: {s.reviewNote || 'Không có'} · {formatDateTime(s.reviewedAt)}</p>}
        </section>
      })}
      <section className="rounded-lg bg-surface-container-low p-3 text-sm"><h4 className="font-semibold">{movementReasonLabel(request.reasonCode)}</h4><p className="mt-1 whitespace-pre-wrap">{request.note}</p></section>
      {request.evidenceImageUrl && <a href={request.evidenceImageUrl} target="_blank" rel="noreferrer" className="block text-sm text-primary underline">Xem hình ảnh minh chứng</a>}
      {canReview && <label className="block space-y-1 text-sm">Ghi chú của chủ cửa hàng<textarea rows={3} maxLength={150} disabled={busy} value={note} onChange={e => setNote(e.target.value)} placeholder="Nhập ghi chú hoặc lý do từ chối…" className="w-full rounded-lg border border-outline-variant bg-surface p-3" /></label>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
    </ModalLayout>
  </DetailModal>
}
