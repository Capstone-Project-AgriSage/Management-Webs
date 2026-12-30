import { useCallback, useEffect, useState } from 'react'
import { Sprout } from 'lucide-react'
import FilterSelect from '@/components/ui/FilterSelect'
import StatusBadge from '@/components/ui/StatusBadge'
import type { DebtDashboard } from '@/api/debtApi'
import { reportsApi, type DebtBySeasonItem } from '@/api/reportsApi'
import { describeApiError } from '@/utils/apiError'
import { formatDay } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { SEASON_STATUS } from '@/features/crop-seasons/seasonRules'
import { NO_SEASON } from './debtFigures'

const ALL = ''

interface Props {
  /** Everything the store is owed (dashboard). What no season accounts for is debt with a term in days. */
  totalOutstanding: number
  /** Changes whenever the dashboard is read again, so both sets of figures stay of the same moment. */
  revision: DebtDashboard
  /** Opens the entries collected in that season; 'none' = the entries outside any season. */
  onShowEntries?: (seasonId: string) => void
}

interface Row { id: string; name: string; dueDate: string | null; status: DebtBySeasonItem['status'] | null; entryCount: number | null; amount: number; overdue?: number }

/** Splits the total debt over the seasons it is being COLLECTED in (a rolled-over debt counts in the later season), so the rows add up to "Tổng dư nợ". */
export default function DebtSeasonTotals({ totalOutstanding, revision, onShowEntries }: Props) {
  const [selected, setSelected] = useState(ALL)
  const [items, setItems] = useState<DebtBySeasonItem[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await reportsApi.getDebtBySeason({ page: 1, pageSize: 100 }, signal)
      const all = [...result.items]
      for (let page = 2; page <= Math.ceil(result.totalCount / result.pageSize); page++) {
        const next = await reportsApi.getDebtBySeason({ page, pageSize: result.pageSize }, signal)
        all.push(...next.items)
      }
      if (new Set(all.map(item => item.season.id)).size !== all.length || all.length < result.totalCount)
        throw new Error('Danh sách vụ đã thay đổi. Vui lòng tải lại.')
      if (!signal?.aborted) { setItems(all); setError('') }
    } catch (err) {
      if (!signal?.aborted) { setItems(null); setError(describeApiError(err, 'Không tải được nợ theo vụ mùa.')) }
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(() => load(controller.signal))
    return () => controller.abort()
  }, [load, revision])

  // A season closes only once nothing is left to collect in it: its frozen figures are history, not debt of today.
  const seasonRows: Row[] = [...(items ?? [])]
    .sort((a, b) => a.paymentDueDate.localeCompare(b.paymentDueDate))
    .map(item => ({
      id: item.season.id, name: item.season.name, dueDate: item.paymentDueDate, status: item.status,
      entryCount: item.isFrozen ? 0 : item.collection.openEntryCount,
      amount: item.isFrozen ? 0 : item.collection.toCollectAmount,
    }))
  const outside = Math.max(0, totalOutstanding - seasonRows.reduce((sum, row) => sum + row.amount, 0))
  const balances = revision.seasonBalances
  const byId = new Map(balances?.map(row => [row.seasonId ?? NO_SEASON, row]))
  const rows: Row[] = balances ? seasonRows.map(row => {
    const live = byId.get(row.id)
    byId.delete(row.id)
    return { ...row, amount: live?.amount ?? 0, entryCount: live?.entryCount ?? 0, overdue: live?.overdue ?? 0 }
  }).concat(Array.from(byId.values(), row => ({ ...row, id: row.seasonId ?? NO_SEASON, status: null }))) : [...seasonRows, { id: NO_SEASON, name: 'Ngoài vụ mùa', dueDate: null, status: null, entryCount: null, amount: outside }]
  const current = rows.find(row => row.id === selected)
  const origin = items?.find(item => item.season.id === selected)?.origin
  const shown = current ? [current] : rows.filter(row => row.amount > 0)

  return (
    <section aria-label="Tổng nợ theo vụ mùa" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Sprout size={16} className="text-emerald-700" aria-hidden="true" />Tổng nợ theo vụ mùa</h3>
          <p className="mt-1 text-xs text-slate-500">Nợ còn phải thu, tính theo vụ đang thu. Khoản đã gia hạn nằm ở vụ được dời sang.</p>
        </div>
        <FilterSelect label="Vụ mùa" className="w-full sm:w-72" value={current ? selected : ALL} onChange={setSelected} disabled={!items}
          options={[{ value: ALL, label: 'Tất cả các vụ' }, ...rows.map(row => ({ value: row.id, label: row.name }))]} />
      </div>

      {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={() => void load()} className="font-semibold underline">Thử lại</button></p>}
      {!error && !items && <p role="status" className="py-6 text-center text-sm text-slate-500">Đang tải...</p>}

      {items && <>
        {current && onShowEntries && <div className="mt-3 flex justify-end">
          <button type="button" onClick={() => onShowEntries(current.id)} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">{current.id === NO_SEASON ? 'Xem các khoản nợ ngoài vụ mùa' : 'Xem các khoản nợ của vụ'}</button>
        </div>}

        {shown.length > 0 && <div className="mt-3 overflow-x-auto">
          <table aria-label="Nợ còn phải thu theo vụ" className="agrisage-flat-table debt-season-table w-full sm:min-w-[560px] border-collapse text-left text-sm">
            <thead><tr className="border-b border-slate-100 text-[13px] font-bold text-slate-900">
              <th scope="col" className="py-2 pr-3">Vụ mùa</th><th scope="col" className="hidden px-3 py-2 sm:table-cell">Hạn trả</th><th scope="col" className="hidden px-3 py-2 text-right sm:table-cell">Số khoản</th>
              <th scope="col" className="hidden px-3 py-2 text-right md:table-cell">Quá hạn</th><th scope="col" className="px-3 py-2 text-right">Còn phải thu</th><th scope="col" className="py-2 pl-3 text-right">Tỷ lệ</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-50">{shown.map(row => (
              <tr key={row.id}>
                <td className="py-2.5 pr-3">{onShowEntries ? <button type="button" onClick={() => onShowEntries(row.id)} title="Xem các khoản nợ" className="font-medium text-slate-900 hover:text-emerald-800 hover:underline">{row.name}</button> : <span className="font-medium text-slate-900">{row.name}</span>}{row.status && <StatusBadge label={SEASON_STATUS[row.status]?.label ?? row.status} className={`sm:ml-2 ${SEASON_STATUS[row.status]?.className ?? ''}`} />}</td>
                <td className="hidden px-3 py-2.5 text-slate-700 sm:table-cell">{row.dueDate ? formatDay(row.dueDate) : 'Theo từng khoản'}</td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-700 sm:table-cell">{row.entryCount ?? '—'}</td>
                <td className="hidden px-3 text-right tabular-nums md:table-cell">{row.overdue == null ? '—' : formatVnd(row.overdue)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatVnd(row.amount)}</td>
                <td className="py-2.5 pl-3 text-right tabular-nums text-slate-500">{totalOutstanding > 0 ? `${(row.amount / totalOutstanding * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>}

        {origin && <dl className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-5">
          <div><dt className="text-slate-500">Nợ phát sinh trong vụ</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatVnd(origin.originatedAmount)}</dd></div>
          <div><dt className="text-slate-500">Lãi đã cộng</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatVnd(origin.interestAmount ?? 0)}</dd></div>
          <div><dt className="text-slate-500">Đã thu</dt><dd className="mt-1 font-semibold tabular-nums text-emerald-700">{formatVnd(origin.collectedAmount)}</dd></div>
          <div><dt className="text-slate-500">Trả hàng, giảm, xóa</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatVnd(origin.returnedAmount + origin.reducedAmount + origin.cancelledAmount)}</dd></div>
          <div><dt className="text-slate-500">Đã gia hạn sang vụ sau</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatVnd(origin.carriedOverAmount)}</dd></div>
        </dl>}
        {current?.id === NO_SEASON && <p className="mt-3 text-xs text-slate-500">Các khoản có hạn trả tính theo số ngày, không gắn với vụ nào.</p>}
      </>}
    </section>
  )
}
