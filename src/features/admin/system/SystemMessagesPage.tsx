import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, describeError } from '@/api/client'
import type { PagedResult } from '@/api/types'
import { systemMessagesApi, type SystemMessageResponse } from '@/api/systemMessagesApi'
import ListToolbar from '@/components/ui/ListToolbar'
import ServerPagination from '@/components/ui/ServerPagination'
import { usePageHeader } from '@/context/PageHeaderContext'
import { useToast } from '@/context/ToastContext'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import { vnDateTime } from '@/utils/date'

const REFRESH_MS = 5000
const buttonClass =
  'flex items-center justify-center gap-1.5 px-3 py-2 border border-outline-variant rounded bg-white hover:bg-surface-container-low text-on-surface font-medium text-sm shadow-sm disabled:opacity-40 disabled:cursor-not-allowed'

/** What each message is for, as the Admin reads it. */
export const purposeLabels: Record<string, string> = {
  PhoneVerification: 'Xác minh số điện thoại',
  PasswordReset: 'Đặt lại mật khẩu',
  DebtReminder: 'Nhắc nợ',
}

function loadError(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return 'Chỉ Quản trị viên được xem tin nhắn hệ thống.'
  return describeError(error, 'Không tải được tin nhắn. Vui lòng thử lại.')
}

/**
 * "Tin nhắn hệ thống" (Admin): every SMS the system sent while SMS is simulated (a demo server without real SMS), newest
 * first, with the code a farmer needs to confirm a phone or reset a password. Refreshes itself every 5 seconds.
 */
export default function SystemMessagesPage() {
  usePageHeader({ title: 'Tin nhắn hệ thống', subtitle: 'Mã xác nhận và tin nhắn hệ thống đã gửi' })
  const { showToast } = useToast()

  const [draftPhone, setDraftPhone] = useState('')
  const [phone, setPhone] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<PagedResult<SystemMessageResponse> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    systemMessagesApi
      .list({ page, pageSize: LIST_PAGE_SIZE, phone: phone || undefined }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setResult(data)
        setError('')
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(loadError(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [page, phone, tick])

  // New codes show up by themselves on the first page; other pages stay still while the Admin reads them.
  useEffect(() => {
    if (!autoRefresh || page !== 1) return
    const timer = window.setInterval(() => setTick((value) => value + 1), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [autoRefresh, page])

  const reload = useCallback(() => setTick((value) => value + 1), [])

  const applyFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setPage(1)
    setPhone(draftPhone.replace(/\D/g, ''))
  }

  const clearFilter = () => {
    setLoading(true)
    setDraftPhone('')
    setPage(1)
    setPhone('')
  }

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      showToast(`Đã sao chép mã ${code}`, 'success')
    } catch {
      showToast('Không sao chép được, hãy chép tay mã này.', 'error')
    }
  }

  return (
    <div className="w-full min-w-0 max-w-[1600px] mx-auto flex flex-col gap-space-lg">
      <div className="flex flex-wrap items-start justify-between gap-3 mt-2">
        <div className="flex flex-col gap-1.5 min-w-0">
          <h1 className="text-3xl font-semibold text-on-surface">Tin nhắn hệ thống</h1>
          <p className="text-sm text-on-surface-variant max-w-3xl" data-testid="simulated-note">
            Chế độ giả lập: tin nhắn không được gửi tới điện thoại thật. Mã xác minh số điện thoại, mã đặt lại mật khẩu và tin nhắc nợ
            hệ thống &quot;đã gửi&quot; đều hiện ở đây, mới nhất ở trên.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-on-surface">
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
            Tự làm mới (5 giây)
          </label>
          <button type="button" onClick={reload} className={buttonClass}>
            Tải lại
          </button>
        </div>
      </div>

      <form onSubmit={applyFilter}>
        <ListToolbar
          search={{
            value: draftPhone,
            onChange: (value) => setDraftPhone(value.slice(0, 20)),
            placeholder: 'Lọc theo số điện thoại...',
            label: 'Số điện thoại',
          }}
          onClear={clearFilter}
          actions={
            <button type="submit" className={buttonClass + ' !bg-primary-dark !text-white'}>
              Lọc
            </button>
          }
        />
      </form>

      <div className="min-w-0 max-w-full border border-outline-variant/60 rounded-xl overflow-hidden bg-white shadow-sm flex flex-col" aria-busy={loading}>
        <div className="relative min-w-0 w-full overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr className="bg-surface-container border-b border-outline-variant/60 text-xs text-on-surface-variant uppercase tracking-wider">
                <th className="py-2.5 px-4 border-r border-outline-variant/40">Thời gian (UTC+7)</th>
                <th className="py-2.5 px-4 border-r border-outline-variant/40">Số điện thoại</th>
                <th className="py-2.5 px-4 border-r border-outline-variant/40">Loại</th>
                <th className="py-2.5 px-4 border-r border-outline-variant/40">Mã</th>
                <th className="py-2.5 px-4">Nội dung</th>
              </tr>
            </thead>
            <tbody className="text-[13px] divide-y divide-outline-variant/40">
              {loading && !result ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-on-surface-variant">
                    <p role="status">Đang tải tin nhắn...</p>
                  </td>
                </tr>
              ) : error && !result ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center">
                    <div role="alert" className="space-y-3">
                      <p className="text-error">{error}</p>
                      <button type="button" onClick={reload} className={buttonClass + ' mx-auto'}>
                        Thử lại
                      </button>
                    </div>
                  </td>
                </tr>
              ) : !result?.items.length ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-on-surface-variant">
                    <p role="status">{phone ? 'Không có tin nhắn nào tới số này.' : 'Chưa có tin nhắn nào.'}</p>
                  </td>
                </tr>
              ) : (
                result.items.map((message) => (
                  <tr key={message.id} data-message-id={message.id} className="transition-colors hover:bg-surface-container-low">
                    <td className="py-3 px-4 border-r border-outline-variant/40 text-on-surface-variant whitespace-nowrap">
                      <time dateTime={message.sentAt}>{vnDateTime(message.sentAt, true)}</time>
                    </td>
                    <td className="py-3 px-4 border-r border-outline-variant/40 font-mono text-on-surface whitespace-nowrap">{message.destination}</td>
                    <td className="py-3 px-4 border-r border-outline-variant/40">
                      <span className="px-2 py-0.5 rounded text-xs bg-surface-container text-primary whitespace-nowrap">
                        {purposeLabels[message.purpose] ?? message.purpose}
                      </span>
                    </td>
                    <td className="py-3 px-4 border-r border-outline-variant/40">
                      {message.code ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xl font-bold tracking-[0.2em] text-primary" data-testid="message-code">
                            {message.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyCode(message.code!)}
                            className="material-symbols-outlined rounded p-1 text-[18px] text-on-surface-variant hover:bg-surface-container"
                            aria-label={`Sao chép mã ${message.code}`}
                            title="Sao chép mã"
                          >
                            content_copy
                          </button>
                        </div>
                      ) : (
                        <span className="text-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-on-surface break-words max-w-xl">{message.text}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {error && result && (
          <p role="alert" className="px-4 py-2 text-sm text-error border-t border-outline-variant/40">
            {error}
          </p>
        )}
        {result && (
          <ServerPagination
            page={result.page}
            pageSize={result.pageSize}
            totalCount={result.totalCount}
            totalPages={result.totalPages}
            unitLabel="tin nhắn"
            onPageChange={(next) => {
              if (next === page) return
              setLoading(true)
              setPage(next)
            }}
          />
        )}
      </div>
    </div>
  )
}
