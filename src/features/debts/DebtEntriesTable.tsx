import EmptyTableRow from '@/components/ui/EmptyTableRow'
import StatusBadge from '@/components/ui/StatusBadge'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import type { DebtEntryListItem, DebtEntryListSummary, DebtExtensionRequest, DebtEntrySortBy } from '@/api/debtApi'
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarClock, MessageSquareWarning } from 'lucide-react'
import { formatVnd } from '@/utils/money'
import { debtStatusLabel, DEBT_SOURCE_LABEL, formatDay, label } from '@/utils/creditLabels'
import { DueStateBadge, EntryFlags, OriginalDue, SeasonPair } from './DebtSeasonBits'
import { LastFollowUp } from './DebtFollowUps'
import { reducedOf } from './debtFigures'
import { chargedInterest, entryPlanText } from '@/utils/creditPlans'

interface DebtEntriesTableProps {
  entries: DebtEntryListItem[]
  loading: boolean
  /** Hide the customer column on a single customer's page. */
  showCustomer?: boolean
  /** F3.23: the customer's latest reminder, under the customer ("Cần quyết định"). */
  showLastFollowUp?: boolean
  compact?: boolean
  /** Open requests from the farmers to extend an entry, by entry id: the entry gets a tag. */
  extensionRequests?: Record<string, DebtExtensionRequest>
  /** A2: totals of every entry the filters select, shown as the "Tổng theo bộ lọc" row. */
  summary?: DebtEntryListSummary | null
  /** The list is limited to debts still owed, so an empty list says how to see the settled ones. */
  owedOnly?: boolean
  sort?: { sortBy: DebtEntrySortBy; descending: boolean; onChange: (sortBy: 'DueDate' | 'OutstandingAmount' | 'CreatedAt') => void }
  onOpen: (entry: DebtEntryListItem) => void
}

/** The farmer disputed this entry and the store has not settled it yet. It is easy to miss as a plain status word. */
function DisputeTag({ entry }: { entry: DebtEntryListItem }) {
  if (entry.status !== 'DISPUTED') return null
  return (
    <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-950">
      <MessageSquareWarning size={11} aria-hidden="true" />
      Khách khiếu nại · cần xử lý
    </span>
  )
}

/** The farmer asked for more time on this entry and the store has not answered yet. */
function ExtensionTag({ request }: { request?: DebtExtensionRequest }) {
  if (!request) return null
  return (
    <span
      className="mt-1 inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900"
      title={`Khách xin gia hạn ngày ${formatDay(request.requestedAt)}: ${request.note}`}
    >
      <CalendarClock size={11} aria-hidden="true" />
      Xin gia hạn · chờ trả lời
    </span>
  )
}

export default function DebtEntriesTable({ entries, loading, showCustomer = true, showLastFollowUp = false, compact = false, extensionRequests, summary, owedOnly = false, sort, onOpen }: DebtEntriesTableProps) {
  const emptyMessage = owedOnly ? 'Không có khoản còn nợ nào phù hợp. Chọn “Tất cả khoản nợ” để xem cả khoản đã trả.' : 'Không có khoản nợ nào.'
  const sortOrder = (key: DebtEntrySortBy) => sort?.sortBy === key ? sort.descending ? 'descending' as const : 'ascending' as const : undefined
  const sortHeading = (key: 'DueDate' | 'OutstandingAmount' | 'CreatedAt', text: string) => {
    if (!sort) return text
    const Icon = sort.sortBy !== key ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp
    return <button type="button" onClick={() => sort.onChange(key)} className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap hover:text-emerald-800 ${sort.sortBy === key ? 'text-emerald-800' : ''}`} aria-label={`Sắp xếp theo ${text.toLocaleLowerCase('vi-VN')}`}>
      {text}<Icon size={13} aria-hidden="true" />
    </button>
  }
  if (compact) return <div className="debt-entries-list px-4">
    {sort && <div role="group" aria-label="Sắp xếp khoản nợ" className="flex flex-wrap items-center gap-4 border-b border-slate-100 py-2 text-xs text-slate-600">
      {sortHeading('DueDate', 'Hạn trả')}{sortHeading('OutstandingAmount', 'Số tiền')}{sortHeading('CreatedAt', 'Ngày phát sinh')}
    </div>}
    {loading && !entries.length ? <p role="status" className="py-6 text-center text-sm text-slate-500">Đang tải khoản nợ…</p>
      : !entries.length ? <p className="py-6 text-center text-sm text-slate-500">{emptyMessage}</p>
      : <ul className="divide-y divide-slate-100" aria-label="Khoản nợ của khách hàng">{entries.map(entry => <li key={entry.id} className="py-3">
        {showCustomer && <div className="mb-2 text-sm font-semibold">
          {entry.fullName ?? '—'} <span className="text-xs font-normal text-slate-500">{entry.phoneNumber}</span>
          {showLastFollowUp && <LastFollowUp summary={entry.lastFollowUp} compact />}
        </div>}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><button type="button" onClick={() => onOpen(entry)} className="break-all text-left text-sm font-semibold text-emerald-800 hover:underline">{entry.entryNumber}</button>
            <p className="mt-1 text-xs text-slate-500">{formatDay(entry.createdAt)} · {label(DEBT_SOURCE_LABEL, entry.sourceType)}{entry.orderNumber && ` · ${entry.orderNumber}`}</p>
            {entryPlanText(entry.interest) && <p className="mt-0.5 text-xs font-medium text-slate-700">{entryPlanText(entry.interest)}</p>}</div>
          <div className="flex shrink-0 items-start gap-2">
            <div className="text-right"><p className="text-sm font-semibold tabular-nums">{formatVnd(entry.outstandingAmount)}</p><div className="mt-1"><DueStateBadge state={entry.dueState} /></div></div>
            <RowActionsMenu triggerLabel={`Thao tác khoản nợ ${entry.entryNumber}`} actions={[{ label: 'Xem chi tiết và xử lý', icon: 'visibility', onClick: () => onOpen(entry) }]} />
          </div>
        </div>
        <div className="mt-2 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2">
          <SeasonPair entry={entry} />
          <div className="sm:text-right"><p>Hạn trả <strong className="text-slate-800">{formatDay(entry.dueDate)}</strong></p><OriginalDue originalDueDate={entry.originalDueDate} dueDate={entry.dueDate} /></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Tiền hàng <span className="tabular-nums">{formatVnd(entry.originalAmount)}</span>{chargedInterest(entry) > 0 && <> · Lãi <span className="tabular-nums">{formatVnd(chargedInterest(entry))}</span></>} · Đã trả <span className="tabular-nums">{formatVnd(entry.totalPaid)}</span>{reducedOf(entry) > 0 && <> · Đã giảm <span className="tabular-nums">{formatVnd(reducedOf(entry))}</span></>} · {debtStatusLabel(entry)}</p>
        {showCustomer && entry.isOverdue && <p className="mt-1 text-xs font-semibold text-rose-600">Quá hạn {entry.overdueDays} ngày</p>}
        <EntryFlags entry={entry} />
        <DisputeTag entry={entry} />
        <ExtensionTag request={extensionRequests?.[entry.id]} />
      </li>)}</ul>}
    {summary && summary.count > 0 && <div className="border-t border-slate-200 py-3 text-xs text-slate-600" data-testid="entries-filter-total">
      <p className="text-sm font-semibold text-slate-900">Tổng theo bộ lọc ({summary.count} khoản) · {formatVnd(summary.outstandingAmount)}</p>
      <p className="mt-1">Tiền hàng {formatVnd(summary.originalAmount)} · Lãi {formatVnd((summary.interestAmount ?? 0) + (summary.overdueInterestAmount ?? 0))} · Đã trả {formatVnd(summary.totalPaid)} · Đã giảm {formatVnd(summary.reducedAmount)}</p>
      {summary.overdueAmount > 0 && <p className="mt-1 text-rose-600">Quá hạn {formatVnd(summary.overdueAmount)}</p>}
    </div>}
  </div>
  const cols = showCustomer ? 11 : 10
  return (
    <div className="overflow-x-auto">
      <table className="agrisage-flat-table w-full text-left border-collapse min-w-[1024px] debt-entry-breakdown">
        <thead>
          <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
            <th className="py-3 px-4" scope="col" aria-sort={sortOrder('CreatedAt')}>{sortHeading('CreatedAt', 'Khoản nợ')}</th>
            {showCustomer && <th className="py-3 px-3" scope="col">Khách hàng</th>}
            <th className="py-3 px-3" scope="col">Vụ</th>
            <th className="py-3 px-3 text-right" scope="col">Tiền hàng</th>
            <th className="py-3 px-3 text-right" scope="col" title="Lãi trong kỳ và lãi trả trễ đã cộng">Lãi đã tính</th>
            <th className="py-3 px-3 text-right" scope="col">Đã trả</th>
            <th className="py-3 px-3 text-right" scope="col" title="Trả hàng, giảm nợ hoặc xóa nợ">Đã giảm</th>
            <th className="py-3 px-3 text-right" scope="col" title="Số tiền còn nợ" aria-sort={sortOrder('OutstandingAmount')}>{sortHeading('OutstandingAmount', 'Còn phải thu')}</th>
            <th className="py-3 px-3" scope="col" aria-sort={sortOrder('DueDate')}>{sortHeading('DueDate', 'Hạn trả')}</th>
            <th className="py-3 px-3 text-center" scope="col">Trạng thái</th>
            <th className="py-3 px-3 text-right" scope="col">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50 text-sm text-slate-900">
          {loading && entries.length === 0 ? (
            <EmptyTableRow colSpan={cols} message="Đang tải dữ liệu..." />
          ) : entries.length === 0 ? (
            <EmptyTableRow colSpan={cols} message={emptyMessage} />
          ) : (
            entries.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => onOpen(e)}>
                <td className="py-3 px-4">
                  <div className="font-mono font-semibold text-emerald-700">{e.entryNumber}</div>
                  <div className="text-xs text-slate-500">
                    {formatDay(e.createdAt)} · {label(DEBT_SOURCE_LABEL, e.sourceType)}
                    {e.orderNumber ? ` · ${e.orderNumber}` : ''}
                  </div>
                  {entryPlanText(e.interest) && <div className="text-xs font-medium text-slate-700">{entryPlanText(e.interest)}</div>}
                </td>
                {showCustomer && (
                  <td className="py-3 px-3">
                    <div className="font-medium">{e.fullName ?? '--'}</div>
                    <div className="text-xs text-slate-500">{e.phoneNumber ?? ''}</div>
                    {showLastFollowUp && <LastFollowUp summary={e.lastFollowUp} compact />}
                  </td>
                )}
                <td className="py-3 px-3"><SeasonPair entry={e} /></td>
                <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(e.originalAmount)}</td>
                <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-slate-600">{formatVnd(chargedInterest(e))}</td>
                <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-slate-600">{formatVnd(e.totalPaid)}</td>
                <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-slate-600">{formatVnd(reducedOf(e))}</td>
                <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap font-semibold">{formatVnd(e.outstandingAmount)}</td>
                <td className="py-3 px-3">
                  <div>{formatDay(e.dueDate)}</div>
                  <OriginalDue originalDueDate={e.originalDueDate} dueDate={e.dueDate} />
                  <div className="mt-1"><DueStateBadge state={e.dueState} /></div>
                  {e.isOverdue && <div className="text-xs font-semibold text-rose-600">{e.dueState === 'OVERDUE' ? `Trễ ${e.overdueDays} ngày` : `Quá hạn ${e.overdueDays} ngày`}</div>}
                  <EntryFlags entry={e} />
                  <DisputeTag entry={e} />
                  <ExtensionTag request={extensionRequests?.[e.id]} />
                </td>
                <td className="py-3 px-3 text-center">
                  <StatusBadge label={debtStatusLabel(e)} />
                </td>
                <td className="py-3 px-3 text-right"><RowActionsMenu triggerLabel={`Thao tác khoản nợ ${e.entryNumber}`} actions={[{ label: 'Xem chi tiết và xử lý', icon: 'visibility', onClick: () => onOpen(e) }]} /></td>
              </tr>
            ))
          )}
        </tbody>
        {summary && summary.count > 0 && (
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900" data-testid="entries-filter-total">
              <th scope="row" colSpan={showCustomer ? 3 : 2} className="py-3 px-4 text-left">Tổng theo bộ lọc <span className="font-normal text-slate-500">({summary.count.toLocaleString('vi-VN')} khoản)</span></th>
              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(summary.originalAmount)}</td>
              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd((summary.interestAmount ?? 0) + (summary.overdueInterestAmount ?? 0))}</td>
              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(summary.totalPaid)}</td>
              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(summary.reducedAmount)}</td>
              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(summary.outstandingAmount)}
                {/* The same parts as the "Tổng dư nợ" card: what is still owed, not the interest added so far (column Lãi). */}
                {((summary.interestOutstanding ?? 0) > 0 || (summary.overdueInterestOutstanding ?? 0) > 0) && <div data-testid="debt-outstanding-parts" className="mt-0.5 min-w-[9rem] whitespace-normal text-xs font-normal text-slate-500">gồm tiền hàng {formatVnd(summary.principalOutstanding ?? 0)} · lãi {formatVnd(summary.interestOutstanding ?? 0)} · lãi trễ {formatVnd(summary.overdueInterestOutstanding ?? 0)}</div>}
              </td>
              <td colSpan={3} className="py-3 px-3 text-xs font-normal text-slate-500">{summary.overdueAmount > 0 ? <>Trong đó quá hạn <strong className="tabular-nums text-rose-600">{formatVnd(summary.overdueAmount)}</strong></> : 'Không có khoản quá hạn'}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
