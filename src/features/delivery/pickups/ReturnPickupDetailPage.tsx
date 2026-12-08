import { useCallback, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { returnPickupsApi, type ReturnPickupDetail } from '@/api/returnPickupsApi'
import { refundsApi } from '@/api/refundsApi'
import { describeError } from '@/api/client'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { useReportData } from '@/features/agent/reports/useReportData'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import { usePageHeader } from '@/context/PageHeaderContext'
import { PICKUP_STATUS_LABEL } from '@/features/agent/returns/returnLabels'
import { formatDateTime } from '@/utils/units'

export default function ReturnPickupDetailPage() {
  const { id = '' } = useParams(), { has } = usePermission(), { showToast } = useToast()
  const report = useReportData(useCallback((signal: AbortSignal) => returnPickupsApi.get(id, signal), [id]))
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false)
  const [proof, setProof] = useState(''), [reason, setReason] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  usePageHeader({ title: report.data ? `Lấy hàng ${report.data.returnNumber}` : 'Lấy hàng trả/đổi', subtitle: 'Thu hồi hàng được cửa hàng phân công' })
  useDetailBusy(busy || uploading)
  const mutate = async (call: () => Promise<ReturnPickupDetail>) => {
    setBusy(true)
    try { await call(); report.refresh(); showToast('Đã ghi nhận lượt lấy hàng', 'success') }
    catch (error) { showToast(describeError(error, 'Không cập nhật được lượt lấy hàng'), 'error') }
    finally { setBusy(false) }
  }
  const upload = async (file?: File) => {
    if (!file) return
    setProof('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) { showToast('Chọn ảnh JPG, PNG hoặc WEBP tối đa 3 MB', 'warning'); return }
    setUploading(true)
    try { setProof((await refundsApi.uploadProof(file)).url) }
    catch (error) { showToast(describeError(error, 'Không tải được ảnh lấy hàng'), 'error') }
    finally { setUploading(false) }
  }
  const p = report.data
  if (!p) return <div className="p-5"><p role={report.error ? 'alert' : 'status'}>{report.error || 'Đang tải lượt lấy hàng...'}</p><button onClick={report.refresh}>Thử tải lại</button></div>
  const actionable = p.status === 'ASSIGNED' && p.returnStatus === 'APPROVED' && has('RETURN_PICKUPS.COMPLETE')
  const goods = new Map<string, typeof p.items[number]>()
  for (const item of p.items) {
    const key = `${item.sku}|${item.packagingName}|${item.conversionToBase}`
    const current = goods.get(key)
    goods.set(key, { ...item, returnedBaseQuantity: item.returnedBaseQuantity + (current?.returnedBaseQuantity ?? 0) })
  }
  return <div className="mx-auto max-w-4xl space-y-5 p-4">
    <Link to="/delivery/pickups" className="text-sm text-emerald-700">← Danh sách lấy hàng trả/đổi</Link>
    <h2 className="text-xl font-semibold">Lấy hàng {p.returnNumber}</h2>
    <p className="text-sm text-slate-500">{p.kind === 'EXCHANGE' ? 'Hàng đổi' : 'Hàng trả'} · Đơn gốc {p.orderNumber} · {PICKUP_STATUS_LABEL[p.status]}</p>
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">Thông tin đi lấy hàng</h3><p>{p.contactName}</p><p><a href={`tel:${p.contactPhone}`} className="text-emerald-700">{p.contactPhone}</a></p>
      <p>{[p.addressLine, p.ward, p.district, p.province].filter(Boolean).join(', ')}</p>
      <p>Lịch hẹn: {p.scheduledAt ? formatDateTime(p.scheduledAt) : 'Chưa hẹn giờ'}</p>{p.note && <p>{p.note}</p>}
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 font-semibold">Hàng cần thu hồi</h3>{[...goods.values()].map((item, index) => <div key={`${item.sku}-${index}`} className="border-t border-slate-100 py-3"><p className="font-medium">{item.productName}</p><p className="text-sm text-slate-500">{item.sku} · {item.returnedBaseQuantity / item.conversionToBase} {item.packagingName}</p></div>)}</section>
    {p.failureReason && <p className="rounded-xl bg-rose-50 p-4 text-rose-700">{p.failureReason}</p>}
    {p.proofImageUrl && <a className="text-emerald-700 underline" href={p.proofImageUrl} target="_blank" rel="noreferrer">Xem ảnh đã lấy hàng</a>}
    {actionable && <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <div className="space-y-2"><label htmlFor="pickup-proof" className="block font-medium">Ảnh lấy hàng</label><input ref={fileInput} id="pickup-proof" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy || uploading} onChange={e => void upload(e.target.files?.[0])} className="sr-only" />
        <button type="button" disabled={busy || uploading} onClick={() => fileInput.current?.click()} className="rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50">Chọn ảnh lấy hàng</button>
        <p role="status" className="text-sm text-slate-500">{uploading ? 'Đang tải ảnh...' : proof ? 'Đã tải ảnh lấy hàng' : 'Chụp ảnh hàng đã nhận từ khách trước khi xác nhận.'}</p>
        <button type="button" disabled={busy || uploading || !proof} onClick={() => void mutate(() => returnPickupsApi.pickedUp(id, proof))} className="rounded-lg bg-emerald-600 px-4 py-2 text-white disabled:opacity-50">Xác nhận đã lấy hàng</button></div>
      <div className="space-y-2 border-t border-slate-100 pt-4"><label htmlFor="pickup-failure" className="block text-sm font-medium">Lý do không lấy được hàng</label><textarea id="pickup-failure" value={reason} maxLength={1000} disabled={busy || uploading} onChange={e => setReason(e.target.value)} className="w-full rounded-lg border border-slate-200 p-3 text-sm" />
        <button type="button" disabled={busy || uploading || !reason.trim()} onClick={() => void mutate(() => returnPickupsApi.fail(id, reason.trim()))} className="rounded-lg border border-rose-200 px-4 py-2 text-rose-700 disabled:opacity-50">Báo lấy hàng thất bại</button></div>
    </section>}
  </div>
}
