import { useState } from 'react'
import { ReceiptReport } from './DebtListReports'
import Modal from '@/components/ui/Modal'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import StatusBadge from '@/components/ui/StatusBadge'
import ListToolbar from '@/components/ui/ListToolbar'
import { formatVnd } from '@/utils/money'
import { vnDateTime } from '@/utils/date'

const samples = [
  { code: 'MAU-CK-001', name: 'Trần Minh Khoa', amount: 2500000, minutes: 12, reference: 'DEMO-10245' },
  { code: 'MAU-CK-002', name: 'Lê Thị Ngọc', amount: 850000, minutes: 48, reference: 'DEMO-10239' },
  { code: 'MAU-CK-003', name: 'Nguyễn Văn Hùng', amount: 1320000, minutes: 155, reference: '' },
  { code: 'MAU-CK-004', name: 'Phạm Thanh Hải', amount: 4650000, minutes: 1480, reference: 'DEMO-10188' },
  { code: 'MAU-CK-005', name: 'Võ Thị Mai', amount: 600000, minutes: 2980, reference: 'DEMO-10162' },
]

// Preview records deliberately have no payment IDs or access to real approval handlers.
export default function SampleTransfers({ onExit }: { onExit: () => void }) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<typeof samples[number] | null>(null)
  const [now] = useState(Date.now)
  const visible = samples.filter(row => row.code.includes(search.trim().toUpperCase()))
  const created = (minutes: number) => vnDateTime(new Date(now - minutes * 60000).toISOString())
  return <section className="space-y-3" aria-label="Chuyển khoản mẫu">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p><strong>Dữ liệu mẫu</strong> · Chỉ xem thử, không ghi nhận tiền hoặc thay đổi công nợ.</p>
      <button type="button" className="rounded-lg border border-amber-300 bg-white px-3 py-2 font-medium" onClick={onExit}>Về phiếu thật</button>
    </div>
    <ReceiptReport pending sample loading={false} count={visible.length} summary={{
      count: visible.length, amount: visible.reduce((sum, row) => sum + row.amount, 0),
      today: visible.filter(row => created(row.minutes).slice(0, 10) === created(0).slice(0, 10)).length,
    }} />
    <ListToolbar layout="compact" search={{ value: search, onChange: setSearch, placeholder: 'Tìm theo mã phiếu mẫu...' }} onClear={() => setSearch('')} />
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="agrisage-flat-table w-full min-w-[760px] text-left text-sm">
        <thead><tr>{['Phiếu', 'Khách hàng', 'Số tiền', 'Thời điểm tạo', 'Trạng thái', 'Thao tác'].map((title, index) =>
          <th key={title} className={index === 2 || index === 5 ? 'px-3 text-right' : 'px-3'}>{title}</th>)}</tr></thead>
        <tbody>{visible.map(row => <tr key={row.code}>
          <td className="px-3 font-semibold">{row.code}</td><td className="px-3">{row.name}</td>
          <td className="px-3 text-right font-semibold tabular-nums">{formatVnd(row.amount)}</td>
          <td className="px-3">{created(row.minutes)}</td><td className="px-3"><StatusBadge label="Chờ duyệt" /></td>
          <td className="px-3 text-right"><RowActionsMenu triggerLabel={`Thao tác phiếu mẫu ${row.code}`} actions={[
            { label: 'Xem chi tiết mẫu', icon: 'visibility', onClick: () => setSelected(row) },
          ]} /></td>
        </tr>)}</tbody>
      </table>
      {!visible.length && <p className="py-8 text-center text-sm">Không tìm thấy phiếu mẫu.</p>}
    </div>
    {selected && <Modal open onClose={() => setSelected(null)} title={`Phiếu mẫu ${selected.code}`} widthClassName="max-w-md">
      <p className="text-sm text-amber-800">Dữ liệu minh họa · Không thể duyệt hoặc từ chối.</p>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <dt>Khách hàng</dt><dd>{selected.name}</dd>
        <dt>Số tiền</dt><dd className="font-semibold">{formatVnd(selected.amount)}</dd>
        <dt>Thời điểm tạo</dt><dd>{created(selected.minutes)}</dd>
        <dt>Mã giao dịch</dt><dd>{selected.reference || 'Chưa cung cấp'}</dd>
      </dl>
    </Modal>}
  </section>
}
