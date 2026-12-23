import { AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, Gauge } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { usePermission } from '@/context/PermissionContext'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import type { CreditLimitAlert, DebtDashboard, DebtEntryListItem } from '@/api/debtApi'
import { formatDay, useRoleBase } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { DueStateBadge } from './DebtSeasonBits'
import { LastFollowUp } from './DebtFollowUps'

// FE_GUIDE_FLOW_3 §3.1 mục 6 and 10: the season part of the debt dashboard. The server decides what needs a decision and
// who is near the credit limit; this only shows it.

const panel = 'debt-alert-panel min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm'

function Heading({ title, count, hint, limit = false }: { title: string; count: number; hint: string; limit?: boolean }) {
  const Icon = limit ? Gauge : CircleAlert
  return (
    <div className="flex shrink-0 items-start gap-2.5 border-b border-slate-100 px-4 py-3">
      <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${limit ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}><Icon size={16} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold text-slate-900">{title}</h2><span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${count > 0 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>{count}</span></div>
        <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{hint}</p>
      </div>
    </div>
  )
}

function DecisionRow({ entry, onOpen }: { entry: DebtEntryListItem; onOpen: (id: string) => void }) {
  const navigate = useNavigate(), base = useRoleBase()
  const { has } = usePermission()
  return (
    <li className="debt-decision-row px-4 py-2.5 transition-colors hover:bg-slate-50/70">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <button type="button" title={entry.entryNumber} onClick={() => onOpen(entry.id)} className="max-w-full truncate text-left text-[13px] font-semibold text-slate-900 hover:text-emerald-800 hover:underline">{entry.fullName ?? 'Khách hàng'}</button>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-[13px] font-semibold tabular-nums text-slate-900">{formatVnd(entry.outstandingAmount)}</span>
        <RowActionsMenu triggerLabel={`Thao tác khoản nợ ${entry.entryNumber}`} actions={[
          { label: 'Xử lý khoản nợ (gia hạn, giảm, xóa…)', icon: 'edit_note', onClick: () => onOpen(entry.id) },
          { label: 'Xem công nợ và ghi nhận nhắc nợ', icon: 'person', onClick: () => navigate(`${base}/debts/${entry.farmerProfileId}`) },
        ]} />
        </div>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
        <span className="text-slate-500" title={entry.entryNumber}>{entry.entryNumber}</span>
        <span className="text-slate-500">· Hạn {formatDay(entry.dueDate)}</span>
        {entry.isOverdue ? <span className="font-medium text-rose-600">Quá hạn {entry.overdueDays} ngày</span> : <DueStateBadge state={entry.dueState} />}
      </div>
      <div className="debt-decision-context mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        {entry.collectionSeason && <span>{entry.collectionSeason.name}</span>}
        {entry.isRolledOver && <span>Gia hạn {entry.rolloverCount} lần</span>}
        <LastFollowUp summary={entry.lastFollowUp} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {has('DEBT.FOLLOW_UP') && <button type="button" title="Ghi nhận lần cửa hàng đã nhắc khách" aria-label={`Nhắc nợ ${entry.fullName ?? entry.entryNumber}`} onClick={() => navigate(`${base}/debts/${entry.farmerProfileId}?detail=followUps&action=followUp`)} className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Nhắc nợ</button>}
        {(has('PAYMENTS.RECEIVE_CASH') || has('BANK_PAYMENTS.RECORD')) && <button type="button" aria-label={`Thu nợ ${entry.fullName ?? entry.entryNumber}`} onClick={() => navigate(`${base}/debts/${entry.farmerProfileId}?action=${has('PAYMENTS.RECEIVE_CASH') ? 'cash' : 'bank'}`)} className="inline-flex h-9 items-center rounded-lg bg-emerald-600 px-3 text-[13px] font-medium text-white hover:bg-emerald-700">Thu nợ</button>}
      </div>
    </li>
  )
}

function LimitRow({ alert }: { alert: CreditLimitAlert }) {
  const navigate = useNavigate(), base = useRoleBase()
  const atLimit = alert.state === 'AT_LIMIT'
  const percent = alert.creditLimit > 0 ? Math.min(100, Math.round((alert.usedCredit / alert.creditLimit) * 100)) : 100
  return (
    <li className="px-4 py-4">
      <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{alert.fullName}</p>
        {alert.phoneNumber && <p className="mt-0.5 text-xs text-slate-500">{alert.phoneNumber}</p>}
        <span className={`mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${atLimit ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
          {atLimit ? <AlertTriangle size={12} aria-hidden /> : <Gauge size={12} aria-hidden />}{atLimit ? 'Hết hạn mức' : 'Sắp hết hạn mức'}
        </span>
      </div>
        <RowActionsMenu triggerLabel={`Thao tác hạn mức ${alert.fullName}`} actions={[
          { label: 'Xem công nợ để thu một phần hoặc xử lý', icon: 'payments', onClick: () => navigate(`${base}/debts/${alert.farmerProfileId}`) },
          { label: 'Mở hồ sơ để nâng hạn mức', icon: 'credit_score', permissionCodes: ['CREDIT.UPDATE'], onClick: () => navigate(`${base}/farmers?customer=${alert.farmerProfileId}`) },
        ]} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500"><span>Đã sử dụng hạn mức</span><strong className={atLimit ? 'text-rose-600' : 'text-amber-700'}>{percent}%</strong></div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Đã dùng ${percent}% hạn mức`}><div className={`h-full rounded-full ${atLimit ? 'bg-rose-500' : 'bg-amber-500'}`} style={{ width: `${percent}%` }} /></div>
      <p className="mt-2 text-xs text-slate-500">Đã dùng <strong className="font-medium tabular-nums text-slate-700">{formatVnd(alert.usedCredit)}</strong> / {formatVnd(alert.creditLimit)}</p>
      <p className="mt-1 text-xs text-slate-500">Còn khả dụng <strong className={`tabular-nums ${atLimit ? 'text-rose-600' : 'text-slate-800'}`}>{formatVnd(alert.availableCredit)}</strong></p>
    </li>
  )
}

interface Props {
  dashboard: DebtDashboard
  onOpenEntry: (id: string) => void
  onShowAllDecisions: () => void
}

export default function DebtSeasonPanels({ dashboard, onOpenEntry, onShowAllDecisions }: Props) {
  const decisions = dashboard.needsDecision ?? [], alerts = dashboard.creditLimitAlerts ?? []
  const decisionCount = dashboard.needsDecisionCount ?? decisions.length, alertCount = dashboard.creditLimitAlertCount ?? alerts.length
  // A server that predates the season dashboard sends none of these fields: show nothing rather than a row of zeros.
  if (dashboard.currentSeason === undefined && dashboard.dueSoonAmount === undefined && dashboard.needsDecision === undefined && dashboard.creditLimitAlerts === undefined) return null
  return (
    <div className="flex flex-col gap-4">
      <div className={`debt-alert-panels grid grid-cols-1 items-start gap-4 ${alertCount > 0 ? 'xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]' : ''}`}>
        <section className={panel} aria-label="Cần quyết định">
          <Heading title="Cần quyết định" count={decisionCount} hint="Quá hạn lâu hoặc đã gia hạn nhiều lần" />
          {decisions.length === 0
            ? <div className="debt-alert-empty px-5 py-6 text-center"><CheckCircle2 size={24} aria-hidden="true" className="mx-auto text-emerald-600" /><p className="mt-3 text-sm font-medium text-slate-700">Không có khoản nợ nào cần quyết định.</p><p className="mt-1 text-xs leading-5 text-slate-500">Các khoản cần xử lý sẽ được cập nhật tại đây.</p></div>
            : <ul aria-label="Khoản nợ cần quyết định" tabIndex={0} className="debt-alert-body divide-y divide-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600">{decisions.map(entry => <DecisionRow key={entry.id} entry={entry} onOpen={onOpenEntry} />)}</ul>}
          {decisionCount > 0 && <div className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5"><button type="button" className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 hover:underline" onClick={onShowAllDecisions}>Xem tất cả {decisionCount} khoản<ArrowRight size={14} aria-hidden="true" /></button></div>}
        </section>
        {alertCount > 0 && <section className={`${panel} debt-limit-panel`} aria-label="Khách sắp hết hạn mức">
          <Heading title="Cảnh báo hạn mức" count={alertCount} hint="Khách đã dùng từ 90% hạn mức tín dụng" limit />
          {alerts.length === 0
            ? <div className="debt-alert-empty px-6 py-6 text-center"><span className="mx-auto flex size-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 size={22} aria-hidden="true" /></span><p className="mt-3 text-sm font-semibold text-slate-700">Chưa có khách nào gần hết hạn mức.</p><p className="mt-1 max-w-72 text-xs leading-5 text-slate-500">Khách sử dụng từ 90% hạn mức sẽ được cảnh báo tại đây.</p></div>
            : <ul aria-label="Khách được cảnh báo hạn mức" tabIndex={0} className="debt-alert-body divide-y divide-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600">{alerts.map(alert => <LimitRow key={alert.farmerProfileId} alert={alert} />)}</ul>}
          {alertCount > alerts.length && <p className="shrink-0 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Còn {alertCount - alerts.length} khách khác, xem ở tab "Theo khách hàng".</p>}
        </section>}
      </div>
      {alertCount === 0 && <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800"><CheckCircle2 size={16} aria-hidden="true" className="shrink-0" />Không có khách gần hết hạn mức.</p>}
    </div>
  )
}
