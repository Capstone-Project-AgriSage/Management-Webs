import { useEffect, useState } from 'react'
import { stockAdjustmentsApi, type AdjustmentView } from '@/api/stockAdjustmentsApi'
import { describeError } from '@/api/client'
import type { Paged } from '@/api/types'
import { useAuth } from '@/context/AuthContext'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import { formatQty, formatDateTime, unitLabel } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import { movementReasonLabel } from './stockLabels'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'

const labels = { PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối' }
export default function StockAdjustmentRequests({ lotId, onChanged }: { lotId?: string; onChanged?: () => void }) {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<Paged<AdjustmentView> | null>(null)
  const [selected, setSelected] = useState<AdjustmentView | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useBusinessDataRefresh(() => setRevision(r => r + 1), ['inventory'])
  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true); setError('')
      try {
        const result = await stockAdjustmentsApi.list(page, lotId)
        if (!active) return
        if (page > Math.max(1, result.totalPages)) { setPage(Math.max(1, result.totalPages)); return }
        setData(result)
      } catch (e) { if (active) setError(describeError(e, 'Không tải được yêu cầu điều chỉnh.')) }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [page, lotId, revision])
  return <section className="space-y-3"><h3 className="font-semibold">Yêu cầu điều chỉnh kho</h3>
    {error ? <p role="alert" className="text-error">{error}</p> : loading ? <p aria-live="polite">Đang tải yêu cầu…</p>
      : !data?.items.length ? <p className="text-sm text-on-surface-variant">Chưa có yêu cầu điều chỉnh kho.</p>
      : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Mã yêu cầu', 'Người tạo', 'Ngày tạo', 'Trạng thái', 'Thao tác'].map(h => <th key={h} className="p-3">{h}</th>)}</tr></thead>
        <tbody>{data.items.map(r => <tr key={r.id} className="border-t border-outline-variant"><td className="p-3">{r.number}</td><td className="p-3">{r.createdByName}</td><td className="p-3">{formatDateTime(r.createdAt)}</td><td className="p-3">{labels[r.status]}</td>
          <td className="p-3 text-right"><RowActionsMenu triggerLabel={`Thao tác yêu cầu ${r.number}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(r) }]} /></td></tr>)}</tbody></table></div>}
    {data && !loading && !error && <ServerPagination page={page} pageSize={10} totalCount={data.totalCount} totalPages={data.totalPages} unitLabel="yêu cầu" onPageChange={setPage} />}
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
    <ModalLayout header={<div><h3 className="text-lg font-bold">Chi tiết yêu cầu điều chỉnh kho</h3><div className="mt-2 flex justify-between text-sm"><span>{request.number}</span><span className="rounded-lg bg-surface-container-high px-2 py-1">{labels[request.status]}</span></div></div>}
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
