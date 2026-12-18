import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { returnPickupsApi } from '@/api/returnPickupsApi'
import { usePageHeader } from '@/context/PageHeaderContext'
import { useReportData } from '@/features/agent/reports/useReportData'
import ListToolbar from '@/components/ui/ListToolbar'
import Select from '@/components/ui/Select'
import ServerPagination from '@/components/ui/ServerPagination'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { PICKUP_STATUS_LABEL, PICKUP_STATUS_BADGE_CLASS } from '@/features/agent/returns/returnLabels'
import { formatDateTime } from '@/utils/units'

export default function ReturnPickupsPage() {
  usePageHeader({ title: 'Lấy hàng trả/đổi', subtitle: 'Các lượt thu hồi được cửa hàng phân công cho bạn' })
  const navigate = useNavigate()
  const [status, setStatus] = useState('ASSIGNED'), [page, setPage] = useState(1)
  const report = useReportData(useCallback((signal: AbortSignal) => returnPickupsApi.list({ status, page, pageSize: 20 }, signal), [status, page]))
  return <div className="mx-auto flex max-w-7xl flex-col gap-4">
    <ListToolbar onClear={() => { setStatus('ASSIGNED'); setPage(1) }} actions={<button type="button" onClick={report.refresh} className="px-3 py-2 text-sm">Làm mới</button>}>
      <label className="text-sm">Trạng thái<Select aria-label="Trạng thái lấy hàng" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>
        <option value="">Tất cả</option>{Object.entries(PICKUP_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select></label>
    </ListToolbar>
    {report.error && <p role="alert" className="text-rose-700">{report.error}</p>}
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><table className="w-full text-left text-sm">
      <thead className="bg-slate-50"><tr>{['Phiếu / đơn gốc', 'Người giao hàng trả', 'Địa chỉ lấy hàng', 'Lịch hẹn', 'Trạng thái', 'Thao tác'].map(h => <th key={h} className="p-4">{h}</th>)}</tr></thead>
      <tbody>{report.loading ? <tr><td colSpan={6} className="p-5" role="status">Đang tải lượt lấy hàng...</td></tr> : !report.data?.items.length ? <tr><td colSpan={6} className="p-5 text-center text-slate-500">Không có lượt lấy hàng trong bộ lọc này.</td></tr> : report.data.items.map(p => <tr key={p.id} className="border-t border-slate-100">
        <td className="p-4"><Link className="font-semibold text-emerald-700" to={`/delivery/pickups/${p.id}`}>{p.returnNumber}</Link><p className="text-xs text-slate-500">{p.kind === 'EXCHANGE' ? 'Đổi hàng' : 'Trả hàng'} · Đơn {p.orderNumber} · {p.itemCount} dòng</p></td>
        <td className="p-4">{p.contactName}<p><a className="text-emerald-700" href={`tel:${p.contactPhone}`}>{p.contactPhone}</a></p></td>
        <td className="max-w-xs p-4">{[p.addressLine, p.ward, p.district, p.province].filter(Boolean).join(', ')}</td>
        <td className="p-4">{p.scheduledAt ? formatDateTime(p.scheduledAt) : 'Chưa hẹn giờ'}</td>
        <td className="p-4"><span className={`rounded-full px-2 py-1 text-xs ${PICKUP_STATUS_BADGE_CLASS[p.status]}`}>{PICKUP_STATUS_LABEL[p.status]}</span></td>
        <td className="p-4 text-right"><RowActionsMenu triggerLabel={`Thao tác ${p.returnNumber}`} actions={[{ label: 'Xem lượt lấy hàng', onClick: () => navigate(`/delivery/pickups/${p.id}`) }]} /></td>
      </tr>)}</tbody>
    </table></div>
    {report.data && <ServerPagination page={page} pageSize={20} totalCount={report.data.totalCount} totalPages={report.data.totalPages} unitLabel="lượt lấy" onPageChange={setPage} />}
  </div>
}
