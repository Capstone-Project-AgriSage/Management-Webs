import { todayIsoVn, vnDate } from '@/utils/date'
import KpiCard from '@/components/ui/KpiCard'
import type { CustomerResponse } from '@/api/customersApi'
import type { DebtAccount, DebtDashboard, SeasonRef } from '@/api/debtApi'
import { formatDay, formatDayTime } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { ArrowRight, Sprout } from 'lucide-react'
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
  const today = todayIsoVn()
  const end = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10)
  const breakdown = dashboard && ((dashboard.interestOutstanding ?? 0) > 0 || (dashboard.overdueInterestOutstanding ?? 0) > 0)
    ? `Hàng ${money(dashboard.principalOutstanding)} · Lãi ${money(dashboard.interestOutstanding)} · Lãi trễ ${money(dashboard.overdueInterestOutstanding)}`
    : 'Còn phải thu'
  return <section aria-label="Tổng hợp công nợ" className="debt-stats debt-overview grid grid-cols-2 gap-3 xl:grid-cols-5">
    {card('outstanding', 'Xem các khoản còn nợ', 'Tổng còn phải thu', money(dashboard?.totalOutstandingDebt), breakdown)}
    {card('overdue', 'Xem các khoản nợ quá hạn', 'Nợ quá hạn', money(dashboard?.totalOverdueDebt), dashboard ? `${dashboard.customersWithOverdueDebt} khách quá hạn` : '—', dashboard?.totalOverdueDebt ? 'text-rose-600' : undefined)}
    {card('dueSoon', 'Xem các khoản đến hạn trong 7 ngày tới', 'Hôm nay và 7 ngày tới', money(dashboard?.dueSoonAmount), `${vnDate(today)} – ${vnDate(end)}`, 'text-amber-700')}
    {card('customers', 'Xem danh sách khách đang nợ', 'Khách đang nợ', dashboard?.customersWithDebt ?? '—', 'Toàn cửa hàng')}
    {card('collectedMonth', 'Xem các phiếu thu nợ xác nhận tháng này', 'Đã thu trong tháng', money(dashboard?.collectedThisMonth), `Hôm nay: ${money(dashboard?.collectedToday)}`, 'text-emerald-700')}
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
      <KpiCard title="Hạn mức khả dụng" value={money(customer?.availableCredit)} valueClassName={customer && customer.availableCredit > 0 ? 'text-emerald-700' : 'text-slate-900'} subtitle={account?.capacity ? `Đã dùng ${money(account.capacity.usedCredit)} · Được mua chịu ${money(account.capacity.purchasableCredit)}${account.capacity.blockReason ? ' · ' + account.capacity.blockReason : ''}` : customer ? customer.allowCreditPurchase ? 'Khách được phép mua chịu' : 'Khách chưa được phép mua chịu' : 'Chưa có thông tin tín dụng'} />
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
