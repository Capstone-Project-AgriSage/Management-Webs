import { Navigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import FinancialExport from '@/features/agent/reports/FinancialExport'
import { usePagination } from '@/hooks/usePagination'
import Pagination from '@/components/ui/Pagination'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import { useState, useCallback, useMemo } from 'react';
import SectionTabs from '@/components/ui/SectionTabs'
import { useReportData } from '@/features/agent/reports/useReportData'
import './debtReports.css'
import DebtBySeasonSection from './DebtBySeasonSection'
import DebtReportSummary, { type DebtReportMetric } from './DebtReportSummary'
import { businessReportsApi, type CreditExposureReport } from '@/api/businessReportsApi'
import { RefreshCw } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { usePageHeader } from '@/context/PageHeaderContext';
import { reportsApi, type DebtAgingReport, type DebtCollectionReport, type DebtByGroupReport } from '@/api/reportsApi';
import { formatVnd, formatVndShort } from '@/utils/money';
import { formatDay, todayVn } from '@/utils/creditLabels';
import DateInput from '@/components/ui/DateInput'

// Chart chrome per the data-viz spec: one series → one hue (validated), thin bars with a 4px data-end,
// hairline solid grid, axis text in muted ink, hover tooltip; every chart has a table beside it.
const SERIES = '#2a78d6'
const GRID = '#e7e5e4'
const AXIS_TEXT = '#6b6a66'
const BAR_SIZE = 24

const AGING_BUCKETS: { key: 'notDue' | 'days1To30' | 'days31To60' | 'days61To90' | 'over90'; label: string }[] = [
  { key: 'notDue', label: 'Trong hạn' },
  { key: 'days1To30', label: '1–30 ngày' },
  { key: 'days31To60', label: '31–60 ngày' },
  { key: 'days61To90', label: '61–90 ngày' },
  { key: 'over90', label: 'Trên 90 ngày' },
]

const GROUP_BY_OPTIONS = [
  { value: 'DAY', label: 'Theo ngày' },
  { value: 'METHOD', label: 'Theo phương thức' },
  { value: 'STAFF', label: 'Theo nhân viên' },
] as const

const METHOD_LABEL: Record<string, string> = { CASH: 'Tiền mặt', PAYOS: 'payOS', BANK_TRANSFER: 'Chuyển khoản' }

const firstOfMonth = () => `${todayVn().slice(0, 8)}01`

function MoneyTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number; payload: { count?: number } }[]; label?: string }) {
  if (!active || !payload?.length) return null
  const p = payload[0]
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
      <div className="font-semibold text-slate-900">{label}</div>
      <div className="text-slate-700 tabular-nums mt-0.5">{formatVnd(p.value)}</div>
      {p.payload.count != null && <div className="text-slate-500">{p.payload.count} lần thu</div>}
    </div>
  )
}

function ColumnChart({ data, ariaLabel }: { data: { name: string; value: number; count?: number }[]; ariaLabel: string }) {
  return (
    <div className="h-[190px]" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS_TEXT, fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickFormatter={(v: number) => formatVndShort(v)} width={90} />
          <Tooltip cursor={{ fill: '#f1f5f9' }} content={<MoneyTooltip />} />
          <Bar isAnimationActive={false} dataKey="value" fill={SERIES} maxBarSize={BAR_SIZE} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// FLOW_3 §8 (Manage): debt aging, collections and debt by customer group.
export default function DebtReportsPage() {
  const { currentRole } = useAuth()
  const { has } = usePermission()
  if (currentRole === 'agent' && has('DEBT.READ') && has('REPORTS.READ')) {
    return <Navigate replace to="/agent/debts?tab=reports" />
  }
  return <StandaloneReport />
}

function StandaloneReport() {
  usePageHeader({ title: 'Báo cáo công nợ', subtitle: 'Tuổi nợ, thu hồi nợ và nợ theo nhóm khách' })
  return <DebtReports />
}

export function DebtReports({ embedded = false, revision = 0 }: { embedded?: boolean; revision?: number }) {
  const { has } = usePermission()
  const [report, setReport] = useState<'aging' | 'collections' | 'groups' | 'seasons'>('aging')
  const [bucket, setBucket] = useState<typeof AGING_BUCKETS[number]['key'] | null>(null)

  const [asOf, setAsOf] = useState(todayVn())
  const [fromDate, setFromDate] = useState(firstOfMonth())
  const [toDate, setToDate] = useState(todayVn())
  const [groupBy, setGroupBy] = useState<'DAY' | 'METHOD' | 'STAFF'>('DAY')
  const today = todayVn()
  const problem = report === 'aging' && !asOf ? 'Chọn ngày xem tuổi nợ.'
    : report === 'collections' && (!fromDate || !toDate || fromDate > toDate) ? 'Chọn kỳ thu nợ hợp lệ: ngày bắt đầu không sau ngày kết thúc.' : null
  const load = useCallback(async (signal: AbortSignal): Promise<{ aging?: DebtAgingReport; collections?: DebtCollectionReport; todayCollections?: DebtCollectionReport; byGroup?: DebtByGroupReport; credit?: CreditExposureReport }> => {
    void revision
    if (report === 'aging') return { aging: await reportsApi.getDebtAging({ asOf }, signal) }
    if (report === 'collections') {
      const [collections, todayCollections] = await Promise.all([
        reportsApi.getDebtCollections({ fromDate, toDate, groupBy }, signal),
        reportsApi.getDebtCollections({ fromDate: today, toDate: today, groupBy: 'DAY' }, signal),
      ])
      return { collections, todayCollections }
    }
    if (report === 'groups') {
      const [byGroup, credit] = await Promise.all([reportsApi.getDebtByGroup(signal), businessReportsApi.creditExposure(signal)])
      return { byGroup, credit }
    }
    return {}
  }, [report, asOf, fromDate, toDate, groupBy, revision, today])
  const { data, loading, error: loadError, refresh: fetchData } = useReportData(load, problem)
  const aging = data?.aging
  const collections = data?.collections
  const byGroup = data?.byGroup

  const totals = aging?.totals
  const overdue = totals ? totals.total - totals.notDue : 0
  const collectionChart = (collections?.rows ?? []).map((r) => ({
    name: groupBy === 'DAY' ? formatDay(r.key).slice(0, 5) : groupBy === 'METHOD' ? (METHOD_LABEL[r.key ?? ''] ?? r.label ?? r.key ?? '--') : (r.label ?? r.key ?? '--'),
    value: r.collectedAmount,
    count: r.paymentCount,
  }))

  const inputClassName = 'h-9 px-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'
  const th = 'py-2.5 px-3 text-[12px] font-bold text-slate-900'

  const collectionPages = usePagination(collectionChart, 10, [fromDate, toDate, groupBy].join('|'))
  const agingRows = useMemo(() => (aging?.rows ?? [])
    .filter(row => bucket === null || row[bucket] > 0)
    .slice().sort((a, b) => {
      const overdueA = a.total - a.notDue
      const overdueB = b.total - b.notDue
      return Number(overdueB > 0) - Number(overdueA > 0) || overdueB - overdueA || b.total - a.total
    }), [aging, bucket])
  const agingPages = usePagination(agingRows, 10, `${asOf}|${bucket}`)
  const groupPages = usePagination(byGroup?.rows ?? [], 10)
  const moneySummary = (value: number | undefined) => loading ? '…' : loadError || problem || value == null ? '—' : formatVnd(value)
  const percent = (value: number) => `${value.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
  const groupTotals = (byGroup?.rows ?? []).reduce((sum, row) => ({ customers: sum.customers + row.customersWithDebt, limit: sum.limit + row.totalCreditLimit, outstanding: sum.outstanding + row.outstanding }), { customers: 0, limit: 0, outstanding: 0 })
  const period = `${formatDay(fromDate)} – ${formatDay(toDate)}`
  const metrics: DebtReportMetric[] = report === 'aging' ? [
    { title: 'Tổng dư nợ', value: formatVnd(totals?.total ?? 0), subtitle: `Tại ngày ${formatDay(asOf)}` },
    { title: 'Nợ quá hạn', value: formatVnd(overdue), subtitle: `Tại ngày ${formatDay(asOf)}` },
    { title: 'Tỷ lệ quá hạn', value: percent(totals?.total ? overdue / totals.total * 100 : 0), subtitle: 'Nợ quá hạn / tổng dư nợ' },
    { title: 'Khách quá hạn', value: (aging?.rows.filter(row => row.total > row.notDue).length ?? 0).toLocaleString('vi-VN'), subtitle: `Tại ngày ${formatDay(asOf)}` },
  ] : report === 'collections' ? [
    { title: 'Đã thu trong kỳ', value: formatVnd(collections?.totals.collectedAmount ?? 0), subtitle: period },
    { title: 'Số lần thu', value: (collections?.totals.paymentCount ?? 0).toLocaleString('vi-VN'), subtitle: period },
    { title: 'Trung bình mỗi lần', value: formatVnd(collections?.totals.paymentCount ? collections.totals.collectedAmount / collections.totals.paymentCount : 0), subtitle: 'Đã thu trong kỳ / số lần thu' },
    { title: 'Thu hôm nay', value: formatVnd(data?.todayCollections?.totals.collectedAmount ?? 0), subtitle: `${formatDay(today)} · toàn bộ ngày hôm nay` },
  ] : [
    { title: 'Khách đang nợ', value: groupTotals.customers.toLocaleString('vi-VN'), subtitle: 'Tổng khách đang nợ của các nhóm hiện tại' },
    { title: 'Tổng hạn mức', value: formatVnd(groupTotals.limit), subtitle: 'Hạn mức các nhóm hiện tại' },
    { title: 'Đã dùng hạn mức', value: groupTotals.limit ? percent(groupTotals.outstanding / groupTotals.limit * 100) : '—', subtitle: 'Dư nợ / tổng hạn mức các nhóm' },
    { title: 'Khách gần hết hạn mức', value: (data?.credit?.rows.filter(row => row.status === 'ACTIVE' && row.creditLimit > 0 && row.exposure >= row.creditLimit * 0.9).length ?? 0).toLocaleString('vi-VN'), subtitle: 'Từ 90% · gồm tín dụng đang giữ · hiện tại' },
  ]

  const reportNavigation = (
    <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTabs label="Chọn báo cáo công nợ" active={report} onChange={setReport} items={[
          { id: 'aging', label: 'Tuổi nợ' }, { id: 'collections', label: 'Thu hồi nợ' }, { id: 'groups', label: 'Nhóm khách' },
          ...(has('DEBT.READ_DASHBOARD') ? [{ id: 'seasons' as const, label: 'Vụ mùa' }] : []),
        ]} pressed />
        <FinancialExport kind="debt" fromDate={fromDate} toDate={toDate} compact />
      </div>
  )

  return (
    <div className={`debt-report-workspace ${embedded ? 'min-w-0 space-y-3' : 'max-w-[1400px] mx-auto flex flex-col gap-space-md p-space-md'}`}>
      {report !== 'seasons' && <>
        <DebtReportSummary metrics={metrics} loading={loading} unavailable={!!problem || !!loadError} />
        {reportNavigation}
      </>}
      {(problem || loadError) && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{problem || loadError} {loadError && <button type="button" onClick={fetchData} className="underline">Thử lại</button>}</p>}
      {/* Aging */}
      {report === 'aging' && <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Tuổi nợ</h3>
          </div>
        </div>
        <ListToolbar onClear={() => { setAsOf(todayVn()); setBucket(null) }} actions={
            <button type="button" className="h-10 px-3 rounded-lg text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5" onClick={fetchData} disabled={loading}>
              <RefreshCw size={14} /> Làm mới
            </button>
        }>
            <label className="text-sm text-slate-600 flex items-center gap-2">
              Tại ngày
              <DateInput className={inputClassName} value={asOf} max={todayVn()} onChange={(e) => setAsOf(e.target.value)} />
            </label>
        </ListToolbar>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5" aria-label="Lọc theo tuổi nợ">
          {AGING_BUCKETS.map(item => <button key={item.key} type="button" aria-pressed={bucket === item.key} onClick={() => setBucket(previous => previous === item.key ? null : item.key)}
            className={`rounded-lg border p-3 text-left ${bucket === item.key ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
            <span className="block text-xs text-slate-500">{item.label}</span><strong className="mt-1 block text-sm tabular-nums text-slate-900">{moneySummary(totals?.[item.key])}</strong>
          </button>)}
        </div>
        <p className="text-xs text-slate-500">{bucket ? `Đang lọc: ${AGING_BUCKETS.find(item => item.key === bucket)?.label}. Bấm lại ô để xem tất cả.` : 'Bấm một nhóm ngày để lọc khách hàng. Khách có nợ quá hạn được xếp trước.'}</p>
        <div className="overflow-x-auto border-t border-slate-100 pt-3">
          <table className="agrisage-flat-table agrisage-flat-table--dense w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left border-b border-slate-100">
                <th className={th}>Khách hàng</th>
                {AGING_BUCKETS.map((b) => (
                  <th key={b.key} className={`${th} text-right`}>{b.label}</th>
                ))}
                <th className={`${th} text-right`}>Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {agingRows.length === 0 ? (
                <tr><td colSpan={7} className="py-6 text-center text-slate-500">{loading ? 'Đang tải...' : bucket ? 'Không có khách hàng trong nhóm tuổi nợ này.' : 'Không có dư nợ tại ngày này.'}</td></tr>
              ) : (
                agingPages.paginated.map((r) => (
                  <tr key={r.farmerProfileId}>
                    <td className="py-2 px-3">
                      <div className="font-medium">{r.fullName ?? '--'}</div>
                      <div className="text-xs text-slate-500">{r.customerGroup?.name ?? ''}</div>
                    </td>
                    {AGING_BUCKETS.map((b) => (
                      <td key={b.key} className={`py-2 px-3 text-right tabular-nums ${r[b.key] > 0 ? (b.key === 'notDue' ? 'text-slate-900' : 'text-rose-600 font-medium') : 'text-slate-300'}`}>
                        {r[b.key] > 0 ? formatVnd(r[b.key]) : '–'}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">{formatVnd(r.total)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
          <Pagination {...agingPages} unitLabel="khách hàng" />
      </section>}

      {/* Collections */}
      {report === 'collections' && <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Thu hồi nợ</h3>
          </div>
        </div>
        <ListToolbar onClear={() => { setFromDate(firstOfMonth()); setToDate(todayVn()); setGroupBy('DAY') }}>
            <label className="space-y-1 text-xs text-slate-600">Từ ngày<DateInput className={inputClassName} value={fromDate} max={toDate} onChange={(e) => setFromDate(e.target.value)} /></label>
            <label className="space-y-1 text-xs text-slate-600">Đến ngày<DateInput className={inputClassName} value={toDate} min={fromDate} max={todayVn()} onChange={(e) => setToDate(e.target.value)} /></label>
            <FilterSelect label="Gộp báo cáo thu nợ theo" value={groupBy} onChange={value => setGroupBy(value as 'DAY' | 'METHOD' | 'STAFF')} options={[...GROUP_BY_OPTIONS]} />
        </ListToolbar>
        <div>
          {collectionChart.length === 0 ? (
            <div className="h-[190px] flex items-center justify-center text-sm text-slate-500">{loading ? 'Đang tải...' : 'Chưa thu được khoản nợ nào trong kỳ.'}</div>
          ) : (
            <ColumnChart data={collectionChart} ariaLabel="Biểu đồ tiền thu nợ" />
          )}
        </div>
        {collectionChart.length > 0 && (
          <div className="overflow-x-auto text-sm">
            <table className="agrisage-flat-table agrisage-flat-table--dense w-full mt-2">
              <thead><tr className="border-b border-slate-200 text-left"><th className={th}>Nhóm thu nợ</th><th className={`${th} text-right`}>Lần thu</th><th className={`${th} text-right`}>Đã thu</th></tr></thead>
              <tbody className="divide-y divide-slate-50">
                {collectionPages.paginated.map((r, i) => (
                  <tr key={i}>
                    <td className="py-1.5 px-3">{r.name}</td>
                    <td className="py-1.5 px-3 text-right text-slate-500">{r.count} lần</td>
                    <td className="py-1.5 px-3 text-right tabular-nums font-medium">{formatVnd(r.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination {...collectionPages} unitLabel="nhóm" />
          </div>
        )}
      </section>}

      {/* By group */}
      {report === 'groups' && <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">Nợ theo nhóm khách</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="agrisage-flat-table agrisage-flat-table--dense w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left border-b border-slate-100">
                <th className={th}>Nhóm</th>
                <th className={`${th} text-right`}>Khách đang nợ</th>
                <th className={`${th} text-right`}>Dư nợ</th>
                <th className={`${th} text-right`}>Quá hạn</th>
                <th className={`${th} text-right`}>Tổng hạn mức</th>
                <th className={`${th} w-56`}>Mức sử dụng hạn mức</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {(byGroup?.rows ?? []).length === 0 ? (
                <tr><td colSpan={6} className="py-6 text-center text-slate-500">{loading ? 'Đang tải...' : 'Chưa có dữ liệu.'}</td></tr>
              ) : (
                groupPages.paginated.map((r, i) => {
                  const pct = r.utilization == null ? null : Math.round(r.utilization * 100)
                  return (
                    <tr key={r.customerGroup?.id ?? i}>
                      <td className="py-2 px-3 font-medium">{r.customerGroup?.name ?? 'Nhóm mặc định'}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{r.customersWithDebt}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatVnd(r.outstanding)}</td>
                      <td className={`py-2 px-3 text-right tabular-nums ${r.overdueAmount > 0 ? 'text-rose-600 font-medium' : 'text-slate-400'}`}>{formatVnd(r.overdueAmount)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatVnd(r.totalCreditLimit)}</td>
                      <td className="py-2 px-3">
                        {pct == null ? (
                          <span className="text-xs text-slate-400">Chưa có hạn mức</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Mức sử dụng hạn mức">
                              <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: SERIES }} />
                            </div>
                            <span className="text-xs tabular-nums text-slate-700 w-10 text-right">{pct}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
          <Pagination {...groupPages} unitLabel="nhóm khách" />
      </section>}
      {report === 'seasons' && has('DEBT.READ_DASHBOARD') && <DebtBySeasonSection revision={revision} navigation={reportNavigation} />}
    </div>
  )
}
