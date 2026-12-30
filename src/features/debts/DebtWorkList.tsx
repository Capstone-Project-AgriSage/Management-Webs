import { usePermission } from '@/context/PermissionContext'
import { useEffect, useState } from 'react'
import { debtApi, type DebtEntryListItem, type DebtEntryQuery, type DebtExtensionRequest } from '@/api/debtApi'
import { DebtListReport } from './DebtListReports'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import { useSearchParams } from 'react-router-dom'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import DateFilter from '@/components/ui/DateFilter'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import { formatVnd } from '@/utils/money'
import { todayIsoVn, vnDate, vnDateTime } from '@/utils/date'
import { DEBT_REASON_CODE_LABEL, label } from '@/utils/creditLabels'
import { LastFollowUp } from './DebtFollowUps'

const queues = [
  { id: 'decision', label: 'Cần quyết định' },
  { id: 'extension', label: 'Xin gia hạn' },
  { id: 'dispute', label: 'Khiếu nại' },
  { id: 'overdue', label: 'Đã quá hạn' },
] as const
const agenda = [
  { id: 'week', label: '7 ngày tới' },
  { id: 'day', label: 'Theo ngày' },
  { id: 'promised', label: 'Hẹn hôm nay' },
  { id: 'waiting', label: 'Hẹn sắp tới' },
  { id: 'broken', label: 'Quá hẹn' },
] as const
type View = (typeof queues | typeof agenda)[number]['id']
type Item = {
  customer: string
  name: string
  phone?: string | null
  entry?: DebtEntryListItem
  request?: DebtExtensionRequest
  balance: number
  overdue?: number
  date: string
  paidSinceContact?: number
  remainingPromise?: number
  contact?: DebtEntryListItem['lastFollowUp']
}
type Result = { rows: Item[]; total: number; amount?: number; overdue?: number }
const size = LIST_PAGE_SIZE
const slicePage = (items: Item[], page: number) => ({ rows: items.slice((page - 1) * size, page * size), total: items.length, amount: items.reduce((sum, row) => sum + row.balance, 0), overdue: items.reduce((sum, row) => sum + (row.overdue ?? 0), 0) })
const isPromise = (view: View) => view === 'promised' || view === 'broken' || view === 'waiting'

async function loadEntries(view: View, day: string, page: number, search: string): Promise<Result> {
  const query: DebtEntryQuery = { page, pageSize: size, sortBy: 'DueDate', descending: false, search: search || undefined }
  if (view === 'dispute') query.status = 'DISPUTED'
  else if (view === 'decision') query.needsDecision = true
  else if (view === 'overdue') query.overdueOnly = true
  else if (view === 'week') query.dueState = 'DUE_SOON'
  else {
    query.hasOutstanding = true
    query.dueFrom = day
    query.dueTo = day
  }
  const [data, summary] = await Promise.all([
    debtApi.getEntries(query), debtApi.getEntriesSummary(query).catch(() => null),
  ])
  return {
    total: data.totalCount, amount: summary?.outstandingAmount, overdue: summary?.overdueAmount,
    rows: data.items.map(e => ({
      customer: e.farmerProfileId, name: e.fullName ?? '—', phone: e.phoneNumber,
      date: e.dueDate, balance: e.outstandingAmount, contact: e.lastFollowUp, entry: e,
    })),
  }
}

interface Props {
  schedule: boolean
  revision: number
  onOpen: (id: string) => void
  onCustomer: (id: string, history: boolean, action?: 'cash' | 'bank' | 'followUp') => void
}

export default function DebtWorkList({ schedule, revision, onOpen, onCustomer }: Props) {
  const { has } = usePermission()
  const today = todayIsoVn()
  const [params, setParams] = useSearchParams()
  const view = (schedule ? agenda : queues).find(item => item.id === params.get('work'))?.id ?? (schedule ? 'week' : 'decision')
  const [day, setDay] = useState(today)
  const [search, setSearch] = useState('')
  const keyword = useDebouncedValue(search.trim())
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const promise = isPromise(view)
  const local = view === 'extension'
  const source = view
  const term = local ? '' : keyword
  const serverPage = local ? 1 : page
  const key = JSON.stringify([source, term, serverPage, day, today, revision, retry])
  const [snapshot, setSnapshot] = useState<{ key: string; result?: Result; error?: string }>()
  useEffect(() => {
    let cancelled = false
    async function load(): Promise<Result> {
      if (isPromise(source)) {
        const data = await debtApi.getPromises(source, serverPage, size, term || undefined)
        return {
          rows: data.items.map(customer => ({
            customer: customer.farmerProfileId, name: customer.fullName ?? '—', phone: customer.phoneNumber,
            balance: customer.currentBalance, overdue: customer.overdueAmount, contact: customer.lastFollowUp,
            date: customer.lastFollowUp.promisedDate!, paidSinceContact: customer.paidSinceContact, remainingPromise: customer.remainingPromise,
          })),
          total: data.totalCount, amount: data.currentBalance, overdue: data.overdueAmount,
        }
      }
      if (source === 'extension') {
        const requests = await debtApi.getExtensionRequests({ status: 'PENDING' })
        const rows = requests.map(r => ({
          customer: r.farmerProfileId, name: r.farmerName, date: r.dueDate, balance: r.outstandingAmount, overdue: r.dueDate < today ? r.outstandingAmount : 0, request: r,
        })).sort((a, b) => a.request.requestedAt.localeCompare(b.request.requestedAt))
        return { rows, total: rows.length }
      }
      return loadEntries(source, day, serverPage, term)
    }
    load().then(result => {
      if (cancelled) return
      if (serverPage > 1 && (serverPage - 1) * size >= result.total) {
        setPage(Math.max(1, Math.ceil(result.total / size)))
        return
      }
      setSnapshot({ key, result })
    }).catch(() => {
      if (!cancelled) setSnapshot({ key, error: 'Không tải được danh sách công nợ.' })
    })
    return () => { cancelled = true }
  }, [source, term, serverPage, day, today, key])

  const data = snapshot?.key === key ? snapshot : null
  const result = local && data?.result ? slicePage(data.result.rows.filter(row => {
    return [row.name, row.phone, row.request?.entryNumber].some(value => value?.toLowerCase().includes(keyword.toLowerCase()))
  }), page) : data?.result
  const reset = () => { setSearch(''); setPage(1); setDay(today) }
  const choose = (next: string) => {
    reset()
    setParams(previous => {
      const nextParams = new URLSearchParams(previous)
      nextParams.set('tab', agenda.some(option => option.id === next) ? 'schedule' : 'review')
      nextParams.set('work', next)
      return nextParams
    })
  }
  const unit = promise ? 'khách hàng' : view === 'extension' ? 'yêu cầu' : 'khoản nợ'
  return <section className="space-y-3" aria-label={schedule ? 'Lịch thu nợ' : 'Công nợ cần xử lý'}>
    <DebtListReport title={schedule ? 'Tổng hợp lịch thu nợ' : 'Tổng hợp công nợ cần xử lý'} unit={unit}
      loading={!data || keyword !== search.trim()} error={!!data?.error} count={result?.total} amount={result?.amount} overdue={result?.overdue} />
    <div className="debt-queue-actions" role="group" aria-label="Việc thường làm">
      {[
        { id: 'day', label: 'Đến hạn hôm nay' }, { id: 'week', label: 'Sắp đến hạn' },
        { id: 'overdue', label: 'Quá hạn' }, { id: 'promised', label: 'Hẹn hôm nay' },
        { id: 'broken', label: 'Quá hẹn' }, { id: 'extension', label: 'Xin gia hạn' },
      ].map(item => <button key={item.id} type="button" aria-pressed={item.id === view && (view !== 'day' || day === today)}
        onClick={() => choose(item.id)}>{item.label}</button>)}
    </div>
    <ListToolbar layout="compact" search={{ value: search, onChange: v => { setSearch(v.slice(0, 100)); setPage(1) },
      placeholder: promise ? 'Tìm tên hoặc số điện thoại...' : view === 'extension' ? 'Tìm tên hoặc mã khoản nợ...' : 'Tìm tên, SĐT, mã khoản nợ...' }}
      onClear={reset}
      footer={(promise || view === 'week') && <div className="text-xs text-slate-600">
        {promise && <span>Theo lần liên hệ gần nhất. Dư nợ có thể khác số tiền hẹn trả.</span>}
        {view === 'week' && <span>Từ {vnDate(today)} đến {vnDate(new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10))}</span>}
      </div>}>
      <FilterSelect label="Việc cần theo dõi" value={view} onChange={choose}
        options={[...queues, ...agenda].map(item => ({ value: item.id, label: item.id === 'week' ? 'Hôm nay và 7 ngày tới' : item.id === 'day' ? 'Đến hạn theo ngày' : item.label }))} />
      {view === 'day' && <DateFilter label="Ngày đến hạn" value={day} onChange={e => { setDay(e.target.value || today); setPage(1) }} />}
    </ListToolbar>
    {data?.error && <p role="alert" className="text-sm text-rose-700">{data.error} <button type="button" className="underline" onClick={() => setRetry(retry + 1)}>Thử lại</button></p>}
    {!data && <p role="status" className="p-6 text-center text-sm">Đang tải…</p>}
    {result && <div className="rounded-xl border border-slate-200 bg-white">
      <div className="debt-work-row hidden border-b border-slate-100 text-xs font-medium text-slate-600 lg:grid">
        <span>Khách hàng</span><span>{promise ? 'Ngày hẹn' : 'Hạn trả'}</span><span className="text-right">{promise ? 'Tổng dư nợ' : 'Còn nợ'}</span>
        <span>{view === 'extension' ? 'Yêu cầu gia hạn' : 'Liên hệ gần nhất'}</span><span className="text-right">Thao tác</span>
      </div>
      {!result.rows.length && <p className="py-10 text-center text-sm text-slate-500">Không có {unit} phù hợp.</p>}
      <ul className="divide-y divide-slate-100">{result.rows.map(row => {
        const entryId = row.request?.debtEntryId ?? row.entry?.id
        const number = row.request?.entryNumber ?? row.entry?.entryNumber
        return <li key={entryId ?? row.customer} className="debt-work-row grid grid-cols-[1fr_auto] text-sm hover:bg-slate-50">
          <div><button type="button" className="text-left font-semibold text-emerald-800 hover:underline" onClick={() => onCustomer(row.customer, false)}>{row.name}</button><p className="text-xs text-slate-500">{[row.phone, number].filter(Boolean).join(' · ')}</p></div>
          <div><span className="lg:hidden">{promise ? 'Hẹn ' : 'Hạn '}</span>{vnDate(row.date)}
            {row.entry?.isOverdue && <p className="text-xs text-rose-600">Quá hạn {row.entry.overdueDays} ngày</p>}
            {row.entry && row.entry.rolloverCount > 0 && <p className="text-xs text-amber-700">Đã gia hạn {row.entry.rolloverCount} lần</p>}
            {row.entry?.collectionSeason && <p className="text-xs text-slate-500">{row.entry.collectionSeason.name}</p>}
          </div>
          <strong className="text-right tabular-nums max-lg:col-start-2 max-lg:row-start-1">{formatVnd(row.balance)}</strong>
          <div className="break-words text-xs text-slate-600 max-lg:col-span-2">
            {row.request ? <><p>{label(DEBT_REASON_CODE_LABEL, row.request.reasonCode)} · {vnDateTime(row.request.requestedAt)}</p><p>{row.request.note}</p></>
              : <><LastFollowUp summary={row.contact ?? null} compact />
                {row.remainingPromise != null && <p className="mt-1 text-xs">Đã thu từ lần hẹn {formatVnd(row.paidSinceContact ?? 0)} · Còn theo hẹn {formatVnd(row.remainingPromise)}</p>}{row.contact?.byName && <p className="mt-1">{row.contact.byName}</p>}</>}
          </div>
          <div className="text-right max-lg:col-start-2 max-lg:row-start-2"><RowActionsMenu triggerLabel={`Thao tác ${number ?? row.name}`} actions={[
            ...(entryId ? [{ label: 'Xem chi tiết và xử lý', icon: 'visibility', onClick: () => onOpen(entryId) }] : []),
            ...(has('DEBT.FOLLOW_UP') && row.entry?.status !== 'DISPUTED' ? [{ label: 'Ghi liên hệ hoặc hẹn trả', icon: 'call', onClick: () => onCustomer(row.customer, true, 'followUp') }] : []),
            ...(has('PAYMENTS.RECEIVE_CASH') ? [{ label: 'Thu tiền mặt', icon: 'payments', onClick: () => onCustomer(row.customer, false, 'cash') }] : []),
            ...(has('BANK_PAYMENTS.RECORD') ? [{ label: 'Ghi nhận chuyển khoản', icon: 'account_balance', onClick: () => onCustomer(row.customer, false, 'bank') }] : []),
            { label: 'Xem công nợ khách hàng', icon: 'person', onClick: () => onCustomer(row.customer, false) },
            { label: 'Lịch sử nhắc nợ', icon: 'history', onClick: () => onCustomer(row.customer, true) },
          ]} /></div>
        </li>
      })}</ul>
      {result.total > size && <ServerPagination page={page} pageSize={size} totalPages={Math.ceil(result.total / size)} totalCount={result.total} unitLabel={unit} onPageChange={setPage} />}
    </div>}
  </section>
}
