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

export function DebtSummaryCards({ dashboard, onShow, unavailable = [] }: { dashboard: DebtDashboard | null; onShow: (target: DebtFigureTarget) => void; unavailable?: DebtFigureTarget[] }) {
  const card = (target: DebtFigureTarget, label: string, title: string, value: string | number, subtitle: string, color?: string) => {
    const content = <KpiCard title={title} value={value} subtitle={subtitle} valueClassName={color} />
    if (!dashboard || unavailable.includes(target)) return content
    return <button type="button" aria-label={label} onClick={() => onShow(target)}
      className="group relative min-w-0 rounded-xl text-left hover:ring-1 hover:ring-emerald-400">
      {content}
      <ArrowRight size={15} className="absolute right-3 top-4 text-emerald-700 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </button>
  }
  const breakdown = dashboard && ((dashboard.interestOutstanding ?? 0) > 0 || (dashboard.overdueInterestOutstanding ?? 0) > 0)
    ? `Hàng ${money(dashboard.principalOutstanding)} · Lãi ${money(dashboard.interestOutstanding)} · Lãi trễ ${money(dashboard.overdueInterestOutstanding)}`
    : 'Còn phải thu'
  return <section aria-label="Tổng hợp công nợ" className="debt-stats debt-overview grid grid-cols-2 gap-3 xl:grid-cols-5">
    {card('outstanding', 'Xem các khoản còn nợ', 'Tổng dư nợ', money(dashboard?.totalOutstandingDebt), breakdown)}
    {card('overdue', 'Xem các khoản nợ quá hạn', 'Nợ quá hạn', money(dashboard?.totalOverdueDebt), dashboard ? `${dashboard.customersWithOverdueDebt} khách quá hạn` : '—', dashboard?.totalOverdueDebt ? 'text-rose-600' : undefined)}
    {card('customers', 'Xem danh sách khách đang nợ', 'Khách đang nợ', dashboard?.customersWithDebt ?? '—', 'Toàn cửa hàng')}
    {card('collectedToday', 'Xem các phiếu thu nợ xác nhận hôm nay', 'Thu nợ hôm nay', money(dashboard?.collectedToday), 'Đã xác nhận', 'text-emerald-700')}
    {card('collectedMonth', 'Xem các phiếu thu nợ xác nhận tháng này', 'Thu nợ tháng này', money(dashboard?.collectedThisMonth), 'Đã xác nhận', 'text-emerald-700')}
  </section>
}

export function DebtSeasonSummary({ dashboard, onShow }: { dashboard: DebtDashboard; onShow: (target: DebtFigureTarget) => void }) {
  const { currentSeason, dueSoonAmount, needsDecisionCount } = dashboard
  if (currentSeason === undefined && dueSoonAmount === undefined && needsDecisionCount === undefined) return null
  const action = 'flex min-w-0 items-center gap-3 px-4 py-3 text-left text-sm text-slate-600 enabled:hover:bg-emerald-50 disabled:cursor-default'
  return <section aria-label="Tình hình công nợ theo vụ" className="grid divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-[1.25fr_1fr_1fr] lg:divide-x lg:divide-y-0">
    <button type="button" className={action} disabled={!currentSeason} onClick={() => onShow('currentSeason')} aria-label={currentSeason ? `Xem các khoản nợ đang thu trong ${currentSeason.name}` : undefined}>
      <Sprout size={18} className="shrink-0 text-emerald-700" />
      <span className="flex-1"><span>{currentSeason?.name ?? 'Chưa có vụ đang nhận đơn'}</span>
        {currentSeason && <strong className="block tabular-nums text-slate-900">{money(dashboard.currentSeasonOutstanding)}</strong>}</span>
      {currentSeason && <ArrowRight size={15} />}
    </button>
    <button type="button" className={action} onClick={() => onShow('dueSoon')} aria-label="Xem các khoản đến hạn trong 7 ngày tới">
      <CalendarDays size={18} className="shrink-0 text-amber-700" />
      <span className="flex-1">Đến hạn trong 7 ngày tới<strong className="block tabular-nums text-slate-900">{money(dueSoonAmount)}</strong></span>
      <ArrowRight size={15} />
    </button>
    <button type="button" className={action} onClick={() => onShow('needsDecision')} aria-label="Xem các khoản nợ cần quyết định">
      <Clock3 size={18} className="shrink-0 text-slate-500" />
      <span className="flex-1">Cần quyết định<strong className="block text-slate-900">{needsDecisionCount ?? '—'} khoản nợ</strong></span>
      <ArrowRight size={15} />
    </button>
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
