import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import ServerPagination from '@/components/ui/ServerPagination'
import { usePermission } from '@/context/PermissionContext'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { debtApi, type DebtAccountListItem } from '@/api/debtApi'
import type { PagedResult } from '@/api/types'
import { formatVnd } from '@/utils/money'
import { formatDay } from '@/utils/creditLabels'

interface Props {
  onClose: () => void
  onPick: (id: string, method: 'cash' | 'bank') => void
}

export default function DebtCollectionPicker({ onClose, onPick }: Props) {
  const { has } = usePermission()
  const [search, setSearch] = useState('')
  const keyword = useDebouncedValue(search.trim())
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const key = JSON.stringify([keyword, page, retry])
  const [response, setResponse] = useState<{ key: string; result?: PagedResult<DebtAccountListItem> }>()
  useEffect(() => {
    let active = true
    debtApi.getDebtAccounts({ search: keyword || undefined, page, pageSize: 6, hasOutstanding: true, sortBy: 'DueDate', descending: false })
      .then(result => { if (active) setResponse({ key, result }) })
      .catch(() => { if (active) setResponse({ key }) })
    return () => { active = false }
  }, [key, page, keyword])
  const data = response?.key === key && keyword === search.trim() ? response : null
  return <Modal open title="Thu nợ" onClose={onClose} widthClassName="max-w-2xl" description="Kiểm tra tên và số điện thoại của khách trước khi chọn cách thu.">
    <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 focus-within:border-emerald-600">
      <Search size={18} className="text-slate-500" aria-hidden />
      <input autoFocus type="search" aria-label="Tìm khách đang nợ" maxLength={100} placeholder="Tên, mã khách hoặc số điện thoại" className="h-11 min-w-0 flex-1 text-sm outline-none" value={search}
        onChange={e => { setSearch(e.target.value); setPage(1) }} />
    </label>
    {!data ? <p role="status">Đang tìm khách hàng…</p> : !data.result
      ? <p role="alert">Không tải được sổ nợ. <button type="button" className="text-emerald-800 underline" onClick={() => setRetry(retry + 1)}>Thử lại</button></p>
      : !data.result.items.length ? <p role="status">Không tìm thấy khách đang nợ phù hợp.</p> : <>
        <ul className="divide-y divide-slate-100">{data.result.items.map(a => <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div className="min-w-0 break-words">
            <strong className="text-base">{a.fullName}</strong>
            <p className="mt-0.5 text-slate-600">{[a.phoneNumber, a.customerCode].filter(Boolean).join(' · ')}</p>
            <p className="mt-1">Còn nợ <strong>{formatVnd(a.currentBalance)}</strong></p>
            {a.overdueAmount > 0 && <p className="text-rose-700">Trong đó quá hạn {formatVnd(a.overdueAmount)}</p>}
            {a.oldestDueDate && <p className="text-slate-600">Hạn gần nhất {formatDay(a.oldestDueDate)}</p>}
          </div>
          <div role="group" aria-label={`Thu nợ của ${a.fullName} ${a.phoneNumber ?? ''}`} className="flex w-full gap-2 sm:w-auto [&>button]:min-h-11 [&>button]:flex-1 sm:[&>button]:flex-none">
            {has('PAYMENTS.RECEIVE_CASH') && <button type="button" className="min-h-10 rounded-lg bg-emerald-700 px-3 font-medium text-white" onClick={() => onPick(a.farmerProfileId, 'cash')}>Tiền mặt</button>}
            {has('BANK_PAYMENTS.RECORD') && <button type="button" className="min-h-10 rounded-lg border border-emerald-700 px-3 font-medium text-emerald-800" onClick={() => onPick(a.farmerProfileId, 'bank')}>Chuyển khoản</button>}
          </div>
        </li>)}</ul>
        {data.result.totalPages > 1 && <ServerPagination page={page} pageSize={6} totalCount={data.result.totalCount} totalPages={data.result.totalPages} unitLabel="khách hàng" onPageChange={setPage} />}
      </>}
  </Modal>
}
