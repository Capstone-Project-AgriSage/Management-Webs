import { useEffect, useState } from 'react'
import { debtApi, type DebtEntryListItem } from '@/api/debtApi'
import type { PagedResult } from '@/api/types'
import { describeApiError } from '@/utils/apiError'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import ServerPagination from '@/components/ui/ServerPagination'
import DebtEntriesTable from './DebtEntriesTable'

/** Server-paged entries with rollover history, including paid entries; their detail contains each event and reason. */
export default function DebtRolloverHistory({ farmerProfileId, revision, onOpen }: { farmerProfileId: string; revision: number; onOpen: (id: string) => void }) {
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [snapshot, setSnapshot] = useState<{ key: string; data: PagedResult<DebtEntryListItem> | null; error: string }>()
  const key = JSON.stringify([farmerProfileId, page, revision, retry])
  const loading = snapshot?.key !== key
  const data = loading ? null : snapshot.data
  useEffect(() => {
    let active = true
    debtApi.getEntries({ farmerProfileId, extendedOnly: true, sortBy: 'CreatedAt', descending: true, page, pageSize: LIST_PAGE_SIZE })
      .then(data => {
        if (!active) return
        if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages))
        else setSnapshot({ key, data, error: '' })
      }).catch(error => { if (active) setSnapshot({ key, data: null, error: describeApiError(error, 'Không tải được lịch sử gia hạn') }) })
    return () => { active = false }
  }, [farmerProfileId, page, key])
  return <section aria-label="Lịch sử gia hạn" className="space-y-3">
    <div className="px-4 pt-4"><h3 className="text-sm font-semibold text-slate-900">Các khoản nợ đã gia hạn</h3>
      <p className="mt-1 text-xs text-slate-500">{data ? `${data.totalCount} khoản · ` : ''}Gồm đổi hạn, giãn lịch trả góp và chuyển vụ, kể cả khoản đã tất toán. Mở khoản nợ để xem từng lần gia hạn, lý do và người thực hiện.</p></div>
    {!loading && snapshot?.error ? <p role="alert" className="mx-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{snapshot.error} <button type="button" onClick={() => setRetry(value => value + 1)} className="font-semibold underline">Thử lại</button></p>
      : <DebtEntriesTable compact entries={data?.items ?? []} loading={loading} showCustomer={false} onOpen={entry => onOpen(entry.id)} />}
    {data && <ServerPagination page={page} pageSize={LIST_PAGE_SIZE} totalCount={data.totalCount} totalPages={data.totalPages} unitLabel="khoản đã gia hạn" onPageChange={setPage} />}
  </section>
}
