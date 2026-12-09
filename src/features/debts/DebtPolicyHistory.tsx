import { useEffect, useState } from 'react'
import { ChevronDown, History } from 'lucide-react'
import { auditLogsApi, type AuditLogResponse } from '@/api/auditLogsApi'
import type { PagedResult } from '@/api/types'
import ServerPagination from '@/components/ui/ServerPagination'
import { changeRows, valueLabel } from '@/features/admin/system/auditLogPresentation'
import { describeApiError } from '@/utils/apiError'
import { formatDayTime } from '@/utils/creditLabels'

export default function DebtPolicyHistory({ revision }: { revision: number }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<PagedResult<AuditLogResponse> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const load = async () => {
      if (controller.signal.aborted) return
      setLoading(true); setError('')
      await auditLogsApi.list({ action: 'DEBT_POLICY_CHANGED', entityType: 'STORE_DEBT_POLICY', page, pageSize: 10 }, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult(data) })
      .catch(err => { if (!controller.signal.aborted) setError(describeApiError(err, 'Không tải được lịch sử cấu hình')) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }
    void Promise.resolve().then(load)
    return () => controller.abort()
  }, [open, page, revision, retry])
  return <div className="border-t border-slate-200">
    <button type="button" className="flex w-full items-center gap-2 py-4 text-left text-xs font-medium text-slate-600" aria-expanded={open} aria-controls="debt-policy-history" onClick={() => setOpen(value => !value)}>
      <History size={15} aria-hidden="true" />Lịch sử thay đổi cấu hình<ChevronDown size={16} aria-hidden="true" className={`ml-auto transition-transform ${open ? 'rotate-180' : '-rotate-90'}`} />
    </button>
    {open && <div id="debt-policy-history" className="pb-4">
      {loading ? <p role="status" className="text-sm text-slate-500">Đang tải lịch sử…</p>
        : error ? <p role="alert" className="text-sm text-rose-600">{error} <button type="button" onClick={() => setRetry(value => value + 1)} className="underline">Thử lại</button></p>
          : result && <>
            {result.items.length === 0 ? <p className="text-sm text-slate-500">Chưa có thay đổi cấu hình.</p> : <ol className="space-y-3">{result.items.map(log => <li key={log.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <p className="font-semibold text-slate-700">{formatDayTime(log.occurredAt)} · {log.actorName || 'Chủ cửa hàng'}</p>
              {log.reason && <p className="mt-1 break-words text-slate-500">Lý do: {log.reason}</p>}
              <dl className="mt-2 space-y-1">{changeRows(log).filter(row => row.changed).map(row => <div key={row.path} className="flex flex-wrap justify-between gap-x-3 gap-y-1"><dt className="text-slate-500">{row.label}</dt><dd className="break-words text-slate-700">{valueLabel(row.before)} → {valueLabel(row.after)}</dd></div>)}</dl>
            </li>)}</ol>}
            {result.totalPages > 1 && <ServerPagination page={page} pageSize={10} totalCount={result.totalCount} totalPages={result.totalPages} unitLabel="thay đổi" onPageChange={setPage} />}
          </>}
    </div>}
  </div>
}
