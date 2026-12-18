import KpiCard from '@/components/ui/KpiCard'
import type { CustomerResponse } from '@/api/customersApi'
import type { DebtAccount, DebtDashboard, SeasonRef } from '@/api/debtApi'
import { formatDay, formatDayTime } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { ArrowRight, CalendarDays, Clock3, Sprout } from 'lucide-react'
import './debts.css'

const money = (value: number | null | undefined) => value == null ? '—' : formatVnd(value)

/** A4: the list behind each figure of the debt overview; its "Tổng theo bộ lọc" equals the figure. */
export type DebtFigureTarget = 'customers' | 'outstanding' | 'overdue' | 'collectedToday' | 'collectedMonth' | 'currentSeason' | 'dueSoon' | 'needsDecision'

function ShowList({ label, onClick }: { label: string; onClick?: () => void }) {
  if (!onClick) return null
  return <button type="button" onClick={onClick} aria-label={label} className="mt-2 inline-flex items-center gap-1 self-start text-xs font-semibold text-emerald-800 hover:underline">Xem danh sách<ArrowRight size={13} aria-hidden="true" /></button>
}

export function DebtSummaryCards({ dashboard, overview = false, onShow, unavailable = [] }: { dashboard: DebtDashboard | null; overview?: boolean; onShow?: (target: DebtFigureTarget) => void; unavailable?: DebtFigureTarget[] }) {
  const show = (target: DebtFigureTarget) => dashboard && onShow && !unavailable.includes(target) ? () => onShow(target) : undefined
  return <section aria-label="Tổng hợp công nợ" className="space-y-2">
    <p className="text-xs text-slate-500">Số liệu toàn cửa hàng · độc lập với tìm kiếm và phân trang</p>
    <div className={`debt-stats grid grid-cols-1 gap-3 sm:grid-cols-2 ${overview ? 'xl:grid-cols-5' : 'xl:grid-cols-3'}`}>
      <KpiCard title="Khách đang nợ" value={dashboard?.customersWithDebt ?? '—'} subtitle={dashboard ? `${dashboard.customersWithOverdueDebt} khách có nợ quá hạn` : 'Chưa có số liệu tổng hợp'}><ShowList label="Xem danh sách khách đang nợ" onClick={show('customers')} /></KpiCard>
      <KpiCard title="Tổng dư nợ" value={money(dashboard?.totalOutstandingDebt)} subtitle={dashboard && ((dashboard.interestOutstanding ?? 0) > 0 || (dashboard.overdueInterestOutstanding ?? 0) > 0)
        ? `Còn nợ gồm tiền hàng ${money(dashboard.principalOutstanding)} · lãi ${money(dashboard.interestOutstanding)} · lãi trễ ${money(dashboard.overdueInterestOutstanding)}`
        : 'Dư nợ còn phải thu'}><ShowList label="Xem các khoản còn nợ" onClick={show('outstanding')} /></KpiCard>
      <KpiCard title="Nợ quá hạn" value={money(dashboard?.totalOverdueDebt)} valueClassName={dashboard && dashboard.totalOverdueDebt > 0 ? 'text-rose-600' : 'text-emerald-700'} subtitle="Các khoản đã qua hạn trả"><ShowList label="Xem các khoản nợ quá hạn" onClick={show('overdue')} /></KpiCard>
      {overview && <>
        <KpiCard title="Thu nợ hôm nay" value={money(dashboard?.collectedToday)} subtitle="Khoản thu đã xác nhận"><ShowList label="Xem các phiếu thu nợ xác nhận hôm nay" onClick={show('collectedToday')} /></KpiCard>
        <KpiCard title="Thu nợ tháng này" value={money(dashboard?.collectedThisMonth)} subtitle="Khoản thu đã xác nhận trong tháng"><ShowList label="Xem các phiếu thu nợ xác nhận tháng này" onClick={show('collectedMonth')} /></KpiCard>
      </>}
    </div>
  </section>
}

export function DebtSeasonSummary({ dashboard, onShow }: { dashboard: DebtDashboard; onShow?: (target: DebtFigureTarget) => void }) {
  if (dashboard.currentSeason === undefined && dashboard.dueSoonAmount === undefined && dashboard.needsDecisionCount === undefined) return null
  const show = (target: DebtFigureTarget) => onShow ? () => onShow(target) : undefined
  return <section aria-label="Tình hình công nợ theo vụ" className="grid grid-cols-1 gap-3 lg:grid-cols-[1.4fr_1fr_1fr]">
    <div className="debt-season-current rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-emerald-800"><Sprout size={16} aria-hidden="true" />Vụ hiện tại</p>
      <h3 className="mt-2 text-sm font-semibold text-slate-900">{dashboard.currentSeason === undefined ? 'Chưa có thông tin vụ mùa' : dashboard.currentSeason?.name ?? 'Chưa có vụ đang nhận đơn'}</h3>
      <p className="mt-1 text-xs text-slate-600">{dashboard.currentSeason ? <>Nợ đang thu trong vụ: <strong className="tabular-nums text-emerald-800">{money(dashboard.currentSeasonOutstanding)}</strong></> : 'Theo dõi nợ theo kỳ hạn tín dụng khi chưa có vụ phù hợp.'}</p>
      {dashboard.currentSeason && <ShowList label={`Xem các khoản nợ đang thu trong ${dashboard.currentSeason.name}`} onClick={show('currentSeason')} />}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-slate-500"><CalendarDays size={16} aria-hidden="true" />Đến hạn trong 7 ngày tới</p>
      <p className="mt-2 text-lg font-semibold tabular-nums text-amber-700">{money(dashboard.dueSoonAmount)}</p>
      <p className="mt-1 text-xs text-slate-500">Gồm cả khoản đến hạn hôm nay</p>
      <ShowList label="Xem các khoản đến hạn trong 7 ngày tới" onClick={show('dueSoon')} />
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-slate-500"><Clock3 size={16} aria-hidden="true" />Khoản nợ cần quyết định</p>
      <p className="mt-2 text-lg font-semibold tabular-nums text-slate-900">{dashboard.needsDecisionCount ?? '—'}</p>
      <p className="mt-1 text-xs text-slate-500">Quá hạn lâu hoặc đã gia hạn nhiều lần</p>
      <ShowList label="Xem các khoản nợ cần quyết định" onClick={show('needsDecision')} />
    </div>
  </section>
}

export function CustomerDebtSummary({ customer, account, currentSeason }: { customer: CustomerResponse | null; account: DebtAccount | null; currentSeason: SeasonRef | null | undefined }) {
  const groups = account?.groups
  const currentGroups = currentSeason && groups ? groups.filter(group => group.collectionSeason?.id === currentSeason.id) : null
  const currentAmount = currentGroups?.reduce((total, group) => total + group.outstandingAmount, 0)
  const nextDate = currentGroups?.map(group => group.dueDate).sort()[0]
  return <div className="space-y-3">
    <section aria-label="Tổng hợp công nợ khách hàng" className="debt-stats grid grid-cols-1 gap-3 sm:grid-cols-2">
      <KpiCard title="Tổng dư nợ" value={money(account?.currentBalance)} subtitle={account ? `${account.openEntryCount} khoản nợ đang mở` : 'Đang tải sổ nợ'} />
      <KpiCard title="Nợ quá hạn" value={money(account?.overdueAmount)} valueClassName={account && account.overdueAmount > 0 ? 'text-rose-600' : 'text-emerald-700'} subtitle={account ? account.overdueAmount > 0 ? 'Ưu tiên liên hệ và thu nợ' : 'Không có khoản nợ quá hạn' : 'Chưa có số liệu'} />
      <KpiCard title="Hạn mức tín dụng" value={money(customer?.creditLimit)} subtitle={customer ? `Đang giữ cho đơn hàng: ${money(customer.reservedCredit)}` : 'Chưa có thông tin tín dụng'} />
      <KpiCard title="Hạn mức khả dụng" value={money(customer?.availableCredit)} valueClassName={customer && customer.availableCredit > 0 ? 'text-emerald-700' : 'text-slate-900'} subtitle={customer ? customer.allowCreditPurchase ? 'Khách được phép mua chịu' : 'Khách chưa được phép mua chịu' : 'Chưa có thông tin tín dụng'} />
    </section>
    <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs sm:grid-cols-2">
      <div><dt className="text-slate-500">Hạn trả sớm nhất</dt><dd className="mt-1 font-semibold text-slate-800">{formatDay(account?.oldestDueDate)}</dd></div>
      <div><dt className="text-slate-500">Giao dịch công nợ gần nhất</dt><dd className="mt-1 font-semibold text-slate-800">{!account ? '—' : account.lastTransactionAt ? formatDayTime(account.lastTransactionAt) : 'Chưa có giao dịch'}</dd></div>
    </dl>
    {currentSeason && <section aria-label="Công nợ của khách trong vụ hiện tại" className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-emerald-800"><Sprout size={15} aria-hidden="true" />Vụ hiện tại</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{currentSeason.name}</h3>
        <p className="text-sm text-slate-600">Nợ của khách trong vụ: <strong className="tabular-nums text-emerald-800">{money(currentAmount)}</strong></p>
      </div>
      {currentGroups && <p className="mt-1 text-xs text-slate-500">{currentGroups.reduce((total, group) => total + group.entryCount, 0)} khoản đang thu{nextDate ? ` · Hạn trả sớm nhất ${formatDay(nextDate)}` : ''}</p>}
    </section>}
  </div>
}
