import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import SectionTabs from '@/components/ui/SectionTabs'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import DateFilter from '@/components/ui/DateFilter'
import FilterSelect from '@/components/ui/FilterSelect'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import { usePermission } from '@/context/PermissionContext';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, RefreshCw, Settings, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext'
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { debtApi, type DebtAccountListItem, type DebtAccountListSummary, type DebtAccountQuery, type DebtDashboard, type DebtEntryListItem, type DebtEntryListSummary, type DebtEntryQuery, type DebtEntrySortBy } from '@/api/debtApi';
import { DebtListReport, ReceiptReport } from './DebtListReports'
import { receiptSummary, type ReceiptSummary } from './receiptSummary'
import { paymentsApi } from '@/api/paymentsApi';
import type { PaymentListItem } from '@/api/customersApi';
import type { PagedResult } from '@/api/types';

import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ServerPagination from '@/components/ui/ServerPagination'
import PromptModal from '@/components/ui/PromptModal'
import { formatVnd } from '@/utils/money';
import { DEBT_ENTRY_STATUS_LABEL, PAYMENT_METHOD_LABEL, formatDay, label, useCanManage, useRoleBase } from '@/utils/creditLabels';
import DebtCollectionPicker from './DebtCollectionPicker'
import { customerGroupsApi, type CustomerGroupResponse } from '@/api/customerGroupsApi'
import DebtWorkList from './DebtWorkList'
import StatusBadge from '@/components/ui/StatusBadge'
import DebtEntriesTable from './DebtEntriesTable'
import { usePendingExtensions } from './usePendingExtensions'
import { useDisputedEntries } from './useDisputedEntries'
import DebtEntryModal from './DebtEntryModal'
import DebtSeasonPanels from './DebtSeasonPanels'
import DebtSeasonTotals from './DebtSeasonTotals'
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi'
import type { DueState } from '@/api/debtApi'
import { DebtPolicyPanel } from './DebtPolicyPage'
import { canViewDebtTab, debtSections, debtTabs, type DebtTab } from './debtNavigation'
import PaymentsLedger, { type ConfirmedRange } from '@/features/payments/PaymentsLedger'
import { todayIsoVn, vnDateTime } from '@/utils/date'
import { NO_SEASON } from './debtFigures'
import PaymentDetailModal from '@/features/payments/PaymentDetailModal'
import { DebtSummaryCards, type DebtFigureTarget } from './DebtSummary'

const DebtReports = lazy(() => import('@/features/agent/debts/DebtReportsPage').then(module => ({ default: module.DebtReports })))

type Tab = DebtTab
const PAGE_SIZE = LIST_PAGE_SIZE
const actionStyle = 'inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50'

const narrowScreen = '(max-width: 1319px)'
function subscribeToWidth(notify: () => void) {
  const media = window.matchMedia(narrowScreen)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}

const ENTRY_SORTS: { value: string; label: string; sortBy: DebtEntrySortBy; descending: boolean }[] = [
  { value: 'due', label: 'Hạn trả gần nhất', sortBy: 'DueDate', descending: false },
  { value: 'overdue', label: 'Quá hạn lâu nhất', sortBy: 'DaysOverdue', descending: true },
  { value: 'amount', label: 'Còn nợ nhiều nhất', sortBy: 'OutstandingAmount', descending: true },
  { value: 'due-desc', label: 'Hạn trả xa nhất', sortBy: 'DueDate', descending: true },
  { value: 'amount-asc', label: 'Còn nợ ít nhất', sortBy: 'OutstandingAmount', descending: false },
  { value: 'oldest', label: 'Phát sinh cũ nhất', sortBy: 'CreatedAt', descending: false },
  { value: 'newest', label: 'Mới phát sinh', sortBy: 'CreatedAt', descending: true },
]

function accountDueLabel(account: DebtAccountListItem) {
  if (account.overdueAmount <= 0) return 'Trong hạn'
  const days = account.oldestDueDate ? (Date.parse(todayIsoVn()) - Date.parse(account.oldestDueDate)) / 86400000 : 0
  return days > 0 ? `Quá hạn ${Math.floor(days)} ngày` : 'Có nợ quá hạn'
}

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback)

// FLOW_3 §6–§7: debt accounts, debt entries and pending bank-transfer repayments.
export default function DebtsPage() {
  const compact = useSyncExternalStore(subscribeToWidth, () => window.matchMedia(narrowScreen).matches, () => false)
  const { has } = usePermission()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const canManage = useCanManage(["DEBT.ADJUST", "DEBT.CANCEL", "BANK_PAYMENTS.CONFIRM", "BANK_PAYMENTS.REJECT"])
  const canReadDashboard = has('DEBT.READ_DASHBOARD')
  const base = useRoleBase()
  // The debt report endpoints are for the store owner and admin only (ApiRoles.Manage); Sales would only get errors there.
  const { currentRole } = useAuth()
  const canOpenReports = (currentRole === 'agent' || currentRole === 'admin') && has('REPORTS.READ')

  const [searchParams, setSearchParams] = useSearchParams()
  const availableTabs = debtTabs.filter(item => canViewDebtTab(item, has) && (item.id !== 'reports' || canOpenReports))
  const listTabs = availableTabs.filter(item => item.id !== 'policy')
  const requestedTab = canOpenReports && searchParams.get('reports') === 'open' ? 'reports' : searchParams.get('tab')
  const tab: Tab = listTabs.length === 0 ? 'policy' : listTabs.find(item => item.id === requestedTab)?.id ?? listTabs[0].id
  usePageHeader({ title: 'Công nợ', subtitle: 'Sổ nợ khách hàng, khoản nợ và thu hồi công nợ' })
  const sections = debtSections.filter(section => listTabs.some(item => item.id === section.id))
  const section = sections.find(group => group.views.some(view => view === tab))
  const active = section?.id ?? 'policy'
  const policyOpen = has('DEBT_POLICY.READ') && (searchParams.get('policy') === 'open' || searchParams.get('tab') === 'policy')
  const setPolicyOpen = (open: boolean) => setSearchParams(previous => {
    const params = new URLSearchParams(previous)
    if (open) params.set('policy', 'open')
    else { params.delete('policy'); if (params.get('tab') === 'policy') params.delete('tab') }
    return params
  })
  const [collecting, setCollecting] = useState(false)
  const canCollect = has('DEBT.READ') && (has('PAYMENTS.RECEIVE_CASH') || has('BANK_PAYMENTS.RECORD'))
  const [accountSort, setAccountSort] = useState('amount')
  const [groupId, setGroupId] = useState('')
  const [planType, setPlanType] = useState('')
  const [groups, setGroups] = useState<CustomerGroupResponse[]>([])
  const [filterError, setFilterError] = useState(false)
  const [transferSummary, setTransferSummary] = useState<ReceiptSummary | null>(null)
  const isListTab = tab === 'accounts' || tab === 'entries' || tab === 'transfers'
  const setTab = (next: Tab, work?: 'extension' | 'dispute' | 'day' | 'overdue' | 'promised' | 'broken' | 'week') => {
    setPage(1)
    setSearchParams(previous => {
      const params = new URLSearchParams(previous)
      params.set('tab', next)
      params.delete('show')
      params.delete('reports')
      params.delete('detail')
      if (work) params.set('work', work)
      else params.delete('work')
      return params
    })
  }
  const [policyOpened, setPolicyOpened] = useState(false)
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [dashboard, setDashboard] = useState<DebtDashboard | null>(null)
  const [dashboardError, setDashboardError] = useState(false)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  // The debt list opens on what is still owed; paid and cancelled debts are one choice away.
  const [owedOnly, setOwedOnly] = useState(true)
  const [confirmedRange, setConfirmedRange] = useState<ConfirmedRange | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [entryStatus, setEntryStatus] = useState('')
  const [entrySort, setEntrySort] = useState('due')
  const [originSeason, setOriginSeason] = useState('')
  const [collectionSeason, setCollectionSeason] = useState('')
  const [dueState, setDueState] = useState('')
  const [customDueRange, setCustomDueRange] = useState(false)
  const [rolledOverOnly, setRolledOverOnly] = useState(false)
  const [needsDecision, setNeedsDecision] = useState(false)
  const [decisionCount, setDecisionCount] = useState<number | null>(null)
  const [seasons, setSeasons] = useState<CropSeason[]>([])
  const [page, setPage] = useState(1)
  const [listError, setListError] = useState(false)
  const [loading, setLoading] = useState(true)
  const loadRequest = useRef(0)

  const [accounts, setAccounts] = useState<PagedResult<DebtAccountListItem> | null>(null)
  const [entries, setEntries] = useState<PagedResult<DebtEntryListItem> | null>(null)
  const [entrySummary, setEntrySummary] = useState<DebtEntryListSummary | null>(null)
  const [accountSummary, setAccountSummary] = useState<DebtAccountListSummary | null>(null)
  const extensionRequests = usePendingExtensions(tab === 'overview' ? historyRevision : entries, has('DEBT.READ') && (tab === 'overview' || tab === 'entries'))
  const pendingExtensionCount = Object.keys(extensionRequests).length
  const disputed = useDisputedEntries(historyRevision, has('DEBT.READ') && tab === 'overview')
  const [transfers, setTransfers] = useState<PagedResult<PaymentListItem> | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<PaymentListItem | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    if (policyOpen) setPolicyOpened(true)
  }, [policyOpen])

  useEffect(() => {
    if (tab !== 'entries' && tab !== 'accounts') return
    let active = true
    const loadFilters = async () => {
      setFilterError(false)
      if (tab === 'entries' && has('CROP_SEASONS.READ')) {
        const seasons = await cropSeasonsApi.getAllSeasons()
        if (active) setSeasons(seasons)
      }
      if (!has('CUSTOMER_GROUPS.READ')) return
      const all: CustomerGroupResponse[] = []
      for (let page = 1; active; page++) {
        const data = await customerGroupsApi.getCustomerGroups({ page, pageSize: 100 })
        all.push(...data.items)
        if (page >= data.totalPages) break
      }
      if (active) setGroups(all)
    }
    loadFilters().catch(() => { if (active) setFilterError(true) })
    return () => { active = false }
  }, [tab, has, historyRevision])

  useEffect(() => {
    if (tab !== 'entries' && tab !== 'accounts') return
    let active = true
    setDecisionCount(null)
    debtApi.getEntriesSummary({ needsDecision: true, hasOutstanding: true })
      .then(summary => { if (active) setDecisionCount(summary.count) })
      .catch(() => { if (active) setDecisionCount(null) })
    return () => { active = false }
  }, [tab, historyRevision])

  const dashboardRequest = useRef(0)
  const loadDashboard = useCallback((silent = false) => {
    const request = ++dashboardRequest.current
    if (tab !== 'overview') return
    if (!silent) setDashboardError(false)
    if (canReadDashboard) debtApi.getDashboard().then(data => {
      if (request === dashboardRequest.current) { setDashboard(data); setDashboardError(false) }
    }).catch(() => {
      if (request === dashboardRequest.current) { if (!silent) setDashboard(null); setDashboardError(true) }
    })
    else setDashboard(null)
  }, [tab, canReadDashboard])

  const invalidDueRange = tab === 'entries' && !!fromDate && !!toDate && fromDate > toDate
  const load = async (silent = false) => {
    const request = ++loadRequest.current
    if (!isListTab) return
    if (invalidDueRange) { setEntries(null); setEntrySummary(null); setLoading(false); return }
    if (!silent) setLoading(true)
    try {
      if (tab === 'accounts') {
        const query: DebtAccountQuery = {
          sortBy: accountSort.startsWith('due') ? 'DueDate' : 'OutstandingAmount',
          descending: accountSort === 'amount' || accountSort === 'due-desc', customerGroupId: groupId || undefined, search: debounced || undefined, hasOutstanding: true, overdueOnly: overdueOnly || undefined }
        // A2: the page and the totals of the whole filtered list, read together so they agree.
        const [result, summary] = await Promise.all([debtApi.getDebtAccounts({ ...query, page, pageSize: PAGE_SIZE }), debtApi.getDebtAccountsSummary(query).catch(() => null)])
        if (request === loadRequest.current) { setAccounts(result); setAccountSummary(summary) }
      } else if (tab === 'entries') {
        const s = ENTRY_SORTS.find((o) => o.value === entrySort) ?? ENTRY_SORTS[0]
        const query: DebtEntryQuery = {
            search: debounced || undefined,
            planType: planType || undefined, customerGroupId: groupId || undefined,
            dueFrom: fromDate || undefined,
            dueTo: toDate || undefined,
            status: entryStatus || undefined,
            overdueOnly: overdueOnly || undefined,
            hasOutstanding: owedOnly || undefined,
            originSeasonId: originSeason || undefined,
            collectionSeasonId: collectionSeason && collectionSeason !== NO_SEASON ? collectionSeason : undefined,
            withoutCollectionSeason: collectionSeason === NO_SEASON || undefined,
            dueState: (dueState || undefined) as DueState | undefined,
            extendedOnly: rolledOverOnly || undefined,
            needsDecision: needsDecision || undefined,
          }
        const [result, summary] = await Promise.all([
          debtApi.getEntries({ ...query, sortBy: s.sortBy, descending: s.descending, page, pageSize: PAGE_SIZE }),
          debtApi.getEntriesSummary(query).catch(() => null),
        ])
        if (request === loadRequest.current) { setEntries(result); setEntrySummary(summary) }
      } else if (tab === 'transfers') {
        const query = { paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'BANK_TRANSFER', status: 'PENDING', fromDate: fromDate || undefined, toDate: toDate || undefined, search: debounced || undefined } as const
        const [result, summary] = await Promise.all([
          paymentsApi.getPayments({ ...query, page, pageSize: PAGE_SIZE }),
          receiptSummary(query, true).catch(() => null),
        ])
        if (request === loadRequest.current) { setTransfers(result); setTransferSummary(summary) }
      }
      if (request === loadRequest.current) setListError(false)
    } catch (err) {
      if (!silent && request === loadRequest.current) setListError(true)
      if (!silent && request === loadRequest.current) showToast(errorText(err, 'Không tải được dữ liệu công nợ'), 'error')
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => loadDashboard(), [loadDashboard])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, accountSort, groupId, planType, debounced, fromDate, toDate, overdueOnly, owedOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision, page])

  useEffect(() => setPage(1), [tab, accountSort, groupId, planType, debounced, fromDate, toDate, overdueOnly, owedOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision])

  const clearFilters = () => { setAccountSort('amount'); setGroupId(''); setPlanType(''); setFromDate(''); setToDate(''); setCustomDueRange(false); setExpanded(false); setSearch(''); setDebounced(''); setOverdueOnly(false); setOwedOnly(true); setEntryStatus(''); setOriginSeason(''); setCollectionSeason(''); setDueState(''); setRolledOverOnly(false); setNeedsDecision(false); setPage(1) }

  // A4: every figure of the overview opens the list behind it, with only that filter on, so the list's total is the figure.
  const showFigure = (target: DebtFigureTarget) => {
    clearFilters()
    setOwedOnly(false)
    if (target === 'customers') { setTab('accounts'); return }
    if (target === 'collectedToday' || target === 'collectedMonth') {
      const today = todayIsoVn()
      setConfirmedRange(target === 'collectedToday' ? { from: today, to: today, label: 'hôm nay' } : { from: `${today.slice(0, 8)}01`, to: today, label: 'trong tháng này' })
      setTab('history')
      return
    }
    if (target === 'outstanding') setOwedOnly(true)
    else if (target === 'overdue') setOverdueOnly(true)
    else if (target === 'dueSoon') setDueState('DUE_SOON')
    else if (target === 'needsDecision') setNeedsDecision(true)
    else if (target === 'currentSeason' && dashboard?.currentSeason) { setCollectionSeason(dashboard.currentSeason.id); setOwedOnly(true) }
    setTab('entries')
  }

  // ?show=<figure> (from the main dashboard's tiles) opens that figure's list once.
  const showParam = searchParams.get('show')
  useEffect(() => {
    if (!showParam || !['customers', 'outstanding', 'overdue', 'dueSoon', 'needsDecision', 'collectedToday', 'collectedMonth'].includes(showParam)) return
    showFigure(showParam as DebtFigureTarget)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showParam])

  const refresh = () => {
    loadDashboard()
    load()
    setHistoryRevision(value => value + 1)
  }

  useBusinessDataRefresh(refresh)
  useAutoRefresh(() => {
    loadDashboard(true)
    return load(true)
  })

  // Always review the bank identity before approving, including legacy receipts without a code.
  const confirmTransfer = (p: PaymentListItem) => setPaymentId(p.id)

  const rejectTransfer = async (reason: string) => {
    if (!rejecting) return
    setBusyId(rejecting.id)
    try {
      await paymentsApi.rejectPayment(rejecting.id, reason)
      showToast('Đã từ chối khoản chuyển khoản', 'success')
      setRejecting(null)
      refresh()
    } catch (err) {
      showToast(errorText(err, 'Từ chối thất bại'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  const changeView = (next: Tab) => {
    if (next === tab) return
    clearFilters()
    setConfirmedRange(null)
    setTab(next)
  }
  const viewPicker = section && (active === 'accounts' || active === 'transfers') && (
    <FilterSelect label={active === 'accounts' ? 'Xem theo' : 'Xem thu nợ'} value={tab}
      options={listTabs.filter(item => section.views.some(view => view === item.id)).map(item => ({ value: item.id, label: item.label }))}
      onChange={value => changeView(value as Tab)} />
  )
  const extraCount = [originSeason, rolledOverOnly, planType, groupId].filter(Boolean).length
  const clearDue = () => { setDueState(''); setOverdueOnly(false); setFromDate(''); setToDate(''); setCustomDueRange(false) }
  const dueChoice = customDueRange ? 'custom' : overdueOnly ? 'OVERDUE' : dueState
  const statusChoice = entryStatus || (owedOnly ? 'owed' : 'all')
  const changeStatus = (value: string) => {
    setEntryStatus(value === 'all' || value === 'owed' ? '' : value)
    setOwedOnly(value === 'owed')
    if (value === 'PAID' || value === 'CANCELLED') {
      setNeedsDecision(false)
      setOverdueOnly(false)
      setDueState('')
    }
    setPage(1)
  }
  const seasonName = (id: string) => id === NO_SEASON ? 'Ngoài vụ mùa' : seasons.find(season => season.id === id)?.name ?? id
  const filterChips: { label: string; remove: () => void }[] = !expanded && tab === 'entries' ? [
    ...(planType ? [{ label: ({ END_OF_MONTH: 'Cuối tháng', INSTALLMENTS: 'Trả góp', SEASON_END: 'Cuối vụ' } as Record<string, string>)[planType], remove: () => setPlanType('') }] : []),
    ...(groupId ? [{ label: groups.find(group => group.id === groupId)?.name ?? 'Nhóm khách', remove: () => setGroupId('') }] : []),
    ...(originSeason ? [{ label: `Vụ phát sinh: ${seasonName(originSeason)}`, remove: () => setOriginSeason('') }] : []),
    ...(rolledOverOnly ? [{ label: 'Đã gia hạn', remove: () => setRolledOverOnly(false) }] : []),
  ] : []
  const changedFilters = !!search.trim() || !!planType || !!groupId || accountSort !== 'amount' || (tab === 'accounts' ? overdueOnly : statusChoice !== 'owed' || !!collectionSeason || !!dueChoice || !!originSeason || rolledOverOnly || needsDecision)
  const activeEntrySort = ENTRY_SORTS.find(option => option.value === entrySort) ?? ENTRY_SORTS[0]
  const changeEntrySort = (sortBy: 'DueDate' | 'OutstandingAmount' | 'CreatedAt') => {
    const descending = activeEntrySort.sortBy === sortBy ? !activeEntrySort.descending : sortBy !== 'DueDate'
    const option = ENTRY_SORTS.find(item => item.sortBy === sortBy && item.descending === descending)
    if (option) { setEntrySort(option.value); setPage(1) }
  }
  const dateFilters = (label: string) => <>
    <DateFilter label={`${label} từ`} value={fromDate} max={toDate || undefined} onChange={e => setFromDate(e.target.value)} />
    <DateFilter label={`${label} đến`} value={toDate} min={fromDate || undefined} onChange={e => setToDate(e.target.value)} />
  </>
  const groupFilter = groups.length > 0 && <FilterSelect labelPlacement="hidden" label="Nhóm khách hàng" value={groupId} onChange={setGroupId}
    options={[{ value: '', label: 'Mọi nhóm khách' }, ...groups.map(g => ({ value: g.id, label: g.name }))]} />
  const amount = tab === 'accounts' ? accountSummary?.currentBalance : entrySummary?.outstandingAmount
  const overdue = tab === 'accounts' ? accountSummary?.overdueAmount : tab === 'entries' ? entrySummary?.overdueAmount : undefined
  const paged = tab === 'accounts' ? accounts : tab === 'entries' ? entries : tab === 'transfers' ? transfers : null

  return (
    <div className={`${tab === 'overview' ? 'debt-overview-page ' : ''}debt-workspace max-w-[1600px] mx-auto flex min-w-0 flex-col gap-space-md p-space-md`}>
      <div className="debt-nav flex flex-wrap items-center justify-between gap-3">
        {listTabs.length > 0 && <SectionTabs<Tab> label="Xem công nợ" active={active} onChange={next => { if (next !== active) changeView(next) }}
          items={sections.map(item => ({ id: item.id, label: item.label, triggerId: `debt-tab-${item.id}`, panelId: `debt-panel-${item.id}` }))}
        />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canCollect && <button type="button" className="debt-collect-primary inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800" onClick={() => setCollecting(true)}>+ Thu nợ</button>}
          {listTabs.length > 0 && <button type="button" onClick={refresh} className={actionStyle} title="Làm mới" aria-label="Làm mới"><RefreshCw size={15} /><span>Làm mới</span></button>}
          {has('DEBT_POLICY.READ') && <button type="button" onClick={() => setPolicyOpen(true)} aria-haspopup="dialog" className={actionStyle} title="Cấu hình công nợ" aria-label="Cấu hình công nợ"><Settings size={15} /><span>Cấu hình công nợ</span></button>}
        </div>
      </div>
      <div role={tab === 'policy' ? undefined : 'tabpanel'} id={`debt-panel-${active}`} aria-labelledby={tab === 'policy' ? undefined : `debt-tab-${active}`} className="min-w-0 space-y-3">
      {tab === 'overview' && canReadDashboard && <>
        <DebtSummaryCards dashboard={dashboard} onShow={showFigure} unavailable={listTabs.some(item => item.id === 'history') ? [] : ['collectedToday', 'collectedMonth']} />
        {dashboardError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">Không tải được số liệu tổng hợp. <button type="button" onClick={() => loadDashboard()} className="font-semibold underline">Thử lại</button></p>}
      </>}
      {tab === 'overview' && <>
      <div className="debt-queue-actions" role="group" aria-label="Công việc hôm nay">
        <button type="button" onClick={() => setTab('schedule', 'day')}>Đến hạn hôm nay{dashboard?.dueTodayCount != null && ` (${dashboard.dueTodayCount}) · ${formatVnd(dashboard.dueTodayAmount ?? 0)}`}</button>
        <button type="button" onClick={() => setTab('review', 'overdue')}>Nợ quá hạn</button>
        <button type="button" onClick={() => setTab('schedule', 'promised')}>Hẹn hôm nay</button>
        {!!dashboard?.followUp?.brokenPromiseCount && <button type="button" onClick={() => setTab('schedule', 'broken')}>Quá hẹn ({dashboard.followUp.brokenPromiseCount})</button>}
      </div>
      {(disputed.total > 0 || pendingExtensionCount > 0) && <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {disputed.total > 0 && <button type="button" onClick={() => setTab('review', 'dispute')}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 hover:bg-amber-100">
          {disputed.total} khoản bị khiếu nại · Đã tạm dừng nhắc nợ <ArrowRight size={14} />
        </button>}
        {pendingExtensionCount > 0 && <button type="button" onClick={() => setTab('review', 'extension')}
          className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900 hover:bg-sky-100">
          {pendingExtensionCount} yêu cầu gia hạn chờ duyệt <ArrowRight size={14} />
        </button>}
      </div>}
      {!canReadDashboard && !canOpenReports && <p className="rounded-xl border border-slate-200 p-4 text-sm text-slate-600">Chọn Sổ nợ để tra cứu khách hàng hoặc Theo dõi nợ để xem các khoản cần xử lý.</p>}
      {canReadDashboard && !!dashboard?.followUp?.duePromises?.length && <section className="rounded-xl border border-amber-200 bg-white p-4">
        <h2 className="font-semibold text-slate-900">Khách đến hẹn cần theo dõi ({dashboard.followUp.duePromises.length})</h2>
        <div className="mt-3 divide-y divide-slate-100">{dashboard.followUp.duePromises.map(p => <div key={p.farmerProfileId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div><button type="button" className="font-medium text-emerald-700 hover:underline" onClick={() => navigate(`${base}/debts/${p.farmerProfileId}?detail=followUps`)}>{p.fullName || 'Khách hàng'}</button><p className="text-slate-600">Hẹn {formatDay(p.promisedDate)} · Còn hẹn trả {formatVnd(p.promisedAmount)} · Dư nợ {formatVnd(p.currentBalance)}</p>{p.phoneNumber && <a className="text-emerald-700 underline" href={`tel:${p.phoneNumber.replace(/[^+0-9]/g, '')}`}>{p.phoneNumber} · Gọi khách</a>}</div>
        </div>)}</div>
      </section>}
      {canReadDashboard && dashboard && <DebtSeasonPanels dashboard={dashboard} onOpenEntry={setSelectedEntryId} onShowAllDecisions={() => showFigure('needsDecision')} />}
      {canReadDashboard && canOpenReports && dashboard && <DebtSeasonTotals totalOutstanding={dashboard.totalOutstandingDebt} revision={dashboard} onShowEntries={seasonId => { clearFilters(); setTab('entries'); setCollectionSeason(seasonId); setOwedOnly(true) }} />}
      </>}
      {tab === 'reports' && canOpenReports && <Suspense fallback={<p role="status">Đang tải báo cáo…</p>}><DebtReports embedded revision={historyRevision} /></Suspense>}
      {(tab === 'review' || tab === 'schedule') && <DebtWorkList schedule={tab === 'schedule'} revision={historyRevision}
        onOpen={setSelectedEntryId} onCustomer={(id, history, action) => navigate(`${base}/debts/${id}?${searchParams}${history ? '&detail=followUps' : ''}${action ? '&action=' + action : ''}`)} />}
      {isListTab && <div className="space-y-3">
        {tab === 'transfers'
          ? <ReceiptReport pending count={paged?.totalCount} summary={transferSummary} loading={loading || search.trim() !== debounced} error={listError} />
          : <DebtListReport title={tab === 'accounts' ? 'Tổng hợp công nợ khách hàng' : 'Tổng hợp khoản nợ'}
              unit={tab === 'accounts' ? 'khách hàng' : 'khoản nợ'} count={paged?.totalCount}
              loading={loading || search.trim() !== debounced} error={listError} amount={amount} overdue={overdue}
              paid={tab === 'entries' ? entrySummary?.totalPaid : undefined} />}
        {(tab === 'accounts' || tab === 'entries') && <div className="debt-ledger-view flex min-h-10 flex-wrap items-center justify-between gap-3" role="group" aria-label="Cách xem sổ nợ">
          <SectionTabs<Tab> label="Xem theo" active={tab} onChange={changeView} pressed items={[
            { id: 'accounts', label: 'Khách hàng' }, { id: 'entries', label: 'Khoản nợ' },
          ].filter(item => listTabs.some(available => available.id === item.id)) as { id: Tab; label: string }[]} />
          <button type="button" aria-pressed={tab === 'entries' && needsDecision} title="Tất cả khoản nợ cần quyết định của cửa hàng" onClick={() => {
            if (tab === 'accounts') { clearFilters(); setTab('entries'); setNeedsDecision(true) }
            else {
              if (!needsDecision && (entryStatus === 'PAID' || entryStatus === 'CANCELLED')) changeStatus('owed')
              setNeedsDecision(!needsDecision); setPage(1)
            }
          }} className={`debt-ledger-decision inline-flex h-10 items-center whitespace-nowrap rounded-lg border px-3 text-sm font-medium ${tab === 'entries' && needsDecision ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>Cần quyết định ({decisionCount === null ? '—' : decisionCount.toLocaleString('vi-VN')})</button>
        </div>}
        {filterError && <p role="alert">Không tải đủ bộ lọc. <button type="button" className="underline" onClick={refresh}>Thử lại</button></p>}
        <div className={tab === 'entries' || tab === 'accounts' ? 'debt-ledger-controls' : undefined}>
        <ListToolbar search={{ value: search, onChange: value => { setSearch(value.slice(0, 100)); setPage(1) }, placeholder: tab === 'entries' ? 'Tìm tên, SĐT, mã khoản nợ, mã đơn...' : tab === 'transfers' ? 'Tìm mã phiếu...' : 'Tìm tên, mã khách hoặc SĐT...' }} onClear={clearFilters} layout="compact" showClear={tab === 'transfers' || changedFilters} clearStyle={tab === 'transfers' ? 'button' : 'text'}
          footer={tab === 'entries' && (expanded || customDueRange) && <div className="space-y-3">
            {customDueRange && <div role="group" aria-label="Khoảng ngày hạn trả" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {dateFilters('Hạn trả')}
              {fromDate && toDate && fromDate > toDate && <p role="alert" className="text-xs text-rose-600 sm:col-span-2">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>}
            </div>}
            {expanded && <div id="debt-more" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FilterSelect labelPlacement="hidden" label="Hình thức trả nợ" value={planType} onChange={setPlanType} options={[{ value: '', label: 'Mọi cách trả' }, { value: 'END_OF_MONTH', label: 'Trả cuối tháng' }, { value: 'INSTALLMENTS', label: 'Trả góp' }, { value: 'SEASON_END', label: 'Trả cuối vụ' }]} />
              {groupFilter}
              <FilterSelect labelPlacement="hidden" label="Vụ phát sinh" value={originSeason} onChange={setOriginSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name }))]} />
              <FilterSelect labelPlacement="hidden" label="Gia hạn" value={rolledOverOnly ? 'rolled' : 'all'} onChange={value => setRolledOverOnly(value === 'rolled')} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'rolled', label: 'Chỉ khoản đã gia hạn' }]} />
            </div>}
          </div>}
          actions={tab === 'entries' && <button type="button" aria-expanded={expanded} aria-controls="debt-more" onClick={() => setExpanded(!expanded)}
            className={`debt-ledger-more inline-flex items-center gap-2 border text-sm font-medium ${expanded || extraCount ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            <SlidersHorizontal size={16} />{expanded ? 'Thu gọn' : 'Lọc thêm'}{!expanded && extraCount > 0 && ` (${extraCount})`}
          </button>}>
          {tab === 'transfers' && <>{viewPicker}{dateFilters('Ngày tạo')}</>}
          {tab === 'accounts' && groupFilter}
          {tab === 'accounts' && <FilterSelect labelPlacement="hidden" label="Sắp xếp khách hàng" value={accountSort} onChange={setAccountSort} options={ENTRY_SORTS.filter(item => ['amount', 'amount-asc', 'due', 'due-desc'].includes(item.value))} />}
          {tab === 'entries' && compact && <FilterSelect labelPlacement="hidden" label="Sắp xếp khoản nợ" value={entrySort} onChange={setEntrySort} options={ENTRY_SORTS} />}
          {tab === 'accounts' && <FilterSelect labelPlacement="hidden" label="Tình trạng quá hạn" className={overdueOnly ? 'is-active' : ''} value={overdueOnly ? 'overdue' : 'all'} onChange={value => { setOverdueOnly(value === 'overdue'); setPage(1) }} options={[{ value: 'all', label: 'Tất cả khách đang nợ' }, { value: 'overdue', label: 'Chỉ khách có nợ quá hạn' }]} />}
          {tab === 'entries' && <>
            <FilterSelect labelPlacement="hidden" label="Trạng thái" className={statusChoice !== 'owed' ? 'is-active' : ''} value={statusChoice} onChange={changeStatus} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'owed', label: 'Còn nợ' }, ...Object.entries(DEBT_ENTRY_STATUS_LABEL).map(([value, text]) => ({ value, label: text }))]} />
            <FilterSelect labelPlacement="hidden" label="Vụ đang thu" className={collectionSeason ? 'is-active' : ''} value={collectionSeason} onChange={setCollectionSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name })), { value: NO_SEASON, label: 'Ngoài vụ mùa' }]} />
            <FilterSelect labelPlacement="hidden" label="Hạn trả" className={dueChoice ? 'is-active' : ''} value={dueChoice} onChange={value => { clearDue(); if (value === 'custom') setCustomDueRange(true); else setDueState(value); setPage(1) }} options={[{ value: '', label: 'Mọi hạn trả' }, { value: 'OVERDUE', label: 'Quá hạn' }, { value: 'DUE_SOON', label: 'Hôm nay và 7 ngày tới' }, { value: 'NOT_DUE', label: 'Chưa đến hạn' }, { value: 'custom', label: 'Tùy chọn khoảng ngày' }]} />
          </>}
        </ListToolbar>
        </div>
        {(tab === 'entries' || tab === 'accounts') && filterChips.length > 0 && <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap gap-2">
          {filterChips.map(chip => <button key={chip.label} type="button" onClick={() => { chip.remove(); setPage(1) }} aria-label={`Bỏ lọc ${chip.label}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800 hover:bg-emerald-100">
            <span className="break-words">{chip.label}</span><X size={13} className="shrink-0" aria-hidden="true" />
          </button>)}
        </div>}
        {listError && <p role="alert" className="text-sm text-rose-700">Chưa tải được dữ liệu mới. <button type="button" className="underline" onClick={refresh}>Thử lại</button></p>}
        {!listError && <div className="min-w-0 rounded-xl border border-slate-200 bg-white">
        {tab === 'accounts' && (
          <div className="overflow-x-auto">
            <table aria-label="Danh sách khách hàng đang nợ" className="debt-responsive debt-accounts agrisage-flat-table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-3 text-right">Gốc còn nợ</th>
                  <th className="py-3 px-3 text-right">Lãi còn nợ</th>
                  <th className="py-3 px-3 text-right">Còn phải thu</th>
                  <th className="py-3 px-3 text-right">Quá hạn</th>
                  <th className="py-3 px-4">Hạn trả sớm nhất</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-sm">
                {loading && !accounts ? (
                  <EmptyTableRow colSpan={7} message="Đang tải dữ liệu..." />
                ) : (accounts?.items ?? []).length === 0 ? (
                  <EmptyTableRow colSpan={7} message="Không có khách hàng nào đang nợ." />
                ) : (
                  accounts!.items.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => navigate(`${base}/debts/${a.farmerProfileId}?${searchParams}`)}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{a.fullName ?? '--'}</div>
                        <div className="text-xs text-slate-500">{[a.customerCode, a.phoneNumber, a.customerGroup?.name ?? 'Nhóm mặc định'].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums">{a.principalOutstanding == null ? '—' : formatVnd(a.principalOutstanding)}</td>
                      <td className="py-3 px-3 text-right tabular-nums">{a.interestOutstanding == null || a.overdueInterestOutstanding == null ? '—' : formatVnd(a.interestOutstanding + a.overdueInterestOutstanding)}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatVnd(a.currentBalance)}</td>
                      <td className={`py-3 px-3 text-right tabular-nums ${a.overdueAmount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>{formatVnd(a.overdueAmount)}</td>
                      <td className="py-3 px-4"><div>{formatDay(a.oldestDueDate)}</div>{a.oldestDueDate && <p className={`mt-1 text-xs ${a.overdueAmount > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{accountDueLabel(a)}</p>}</td>
                      <td className="py-3 px-4 text-right"><RowActionsMenu triggerLabel={`Thao tác công nợ ${a.fullName ?? a.farmerProfileId}`} actions={[{ label: 'Xem chi tiết công nợ', icon: 'visibility', onClick: () => navigate(`${base}/debts/${a.farmerProfileId}?${searchParams}`) }]} /></td>
                    </tr>
                  ))
                )}
              </tbody>
              {accountSummary && accountSummary.count > 0 && <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900" data-testid="accounts-filter-total">
                  <th scope="row" colSpan={3} className="py-3 px-4 text-left">Tổng theo bộ lọc <span className="font-normal text-slate-500">({accountSummary.count.toLocaleString('vi-VN')} khách)</span></th>
                  <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(accountSummary.currentBalance)}</td>
                  <td className={`py-3 px-3 text-right tabular-nums whitespace-nowrap ${accountSummary.overdueAmount > 0 ? 'text-rose-600' : ''}`}>{formatVnd(accountSummary.overdueAmount)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>}
            </table>
          </div>
        )}

        {tab === 'entries' && (
          <>
            <DebtEntriesTable compact={compact} entries={entries?.items ?? []} loading={loading} showLastFollowUp={needsDecision} extensionRequests={extensionRequests} sort={{ sortBy: activeEntrySort.sortBy, descending: activeEntrySort.descending, onChange: changeEntrySort }} summary={entrySummary} owedOnly={owedOnly && !overdueOnly} onOpen={(e) => setSelectedEntryId(e.id)} />
          </>
        )}

        {tab === 'transfers' && (
          <div className="overflow-x-auto">
            <table className="debt-responsive debt-transfers agrisage-flat-table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                  <th className="py-3 px-4">Phiếu</th>
                  <th className="py-3 px-3">Khách hàng</th>
                  <th className="py-3 px-3 text-right">Số tiền</th>
                  <th className="py-3 px-3">Thời điểm tạo</th>
                  <th className="py-3 px-3">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-sm">
                {loading && !transfers ? (
                  <EmptyTableRow colSpan={6} message="Đang tải dữ liệu..." />
                ) : (transfers?.items ?? []).length === 0 ? (
                  <EmptyTableRow colSpan={6} message="Không có phiếu chuyển khoản chờ duyệt phù hợp." />
                ) : (
                  transfers!.items.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold">{p.paymentNumber}</div>
                        <div className="text-xs text-slate-500">{label(PAYMENT_METHOD_LABEL, p.paymentMethod)}</div>
                      </td>
                      <td className="py-3 px-3">{p.payerName ?? '--'}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatVnd(p.amount)}</td>
                      <td className="py-3 px-3">{vnDateTime(p.initiatedAt)}</td>
                      <td className="py-3 px-3"><StatusBadge label="Chờ duyệt" /></td>
                      <td className="py-3 px-4 text-right"><RowActionsMenu disabled={busyId === p.id} triggerLabel={`Thao tác thanh toán ${p.paymentNumber}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', permissionCodes: ['PAYMENTS.READ'], onClick: () => setPaymentId(p.id) }, ...(canManage && p.paymentMethod === 'BANK_TRANSFER' ? [
                          { label: 'Xác nhận đã nhận', icon: 'check_circle', permissionCodes: ['BANK_PAYMENTS.CONFIRM'], onClick: () => { void confirmTransfer(p) } },
                          { label: 'Từ chối', icon: 'cancel', tone: 'danger' as const, permissionCodes: ['BANK_PAYMENTS.REJECT'], onClick: () => setRejecting(p) },
                        ] : [])]} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {paged && paged.totalCount > 0 && (
          <ServerPagination
            page={page}
            pageSize={PAGE_SIZE}
            totalCount={paged.totalCount}
            totalPages={paged.totalPages}
            unitLabel={tab === 'accounts' ? 'khách hàng' : tab === 'entries' ? 'khoản nợ' : 'phiếu'}
            onPageChange={setPage}
          />
        )}
        </div>}
      </div>}

      {tab === 'history' && <section aria-label="Lịch sử thu nợ" className="space-y-3">
        <PaymentsLedger revision={historyRevision} paymentContext="DEBT_REPAYMENT" initialStatus="PAID" onSelect={setPaymentId} viewPicker={viewPicker} confirmedRange={confirmedRange} onClearConfirmedRange={() => setConfirmedRange(null)} />
      </section>}

      </div>

      {collecting && canCollect && <DebtCollectionPicker onClose={() => setCollecting(false)} onPick={(customer, method) => {
        setCollecting(false)
        navigate(`${base}/debts/${customer}?${searchParams}&action=${method}`)
      }} />}
      {has('DEBT_POLICY.READ') && (policyOpened || policyOpen) && <DebtPolicyPanel popup={{ open: policyOpen, onClose: () => setPolicyOpen(false) }} />}

      <DebtEntryModal entryId={selectedEntryId} onClose={() => setSelectedEntryId(null)} onChanged={refresh} />
      {paymentId && has('PAYMENTS.READ') && <PaymentDetailModal key={paymentId} paymentId={paymentId} onClose={() => setPaymentId(null)} onChanged={refresh} />}

      {rejecting && (
        <PermissionAction codes={["BANK_PAYMENTS.REJECT"]}><PromptModal
          open
          danger
          loading={busyId === rejecting.id}
          title={`Từ chối ${rejecting.paymentNumber}`}
          description={`Không tìm thấy ${formatVnd(rejecting.amount)} trong sao kê? Khoản này sẽ bị đánh dấu thất bại và không trừ nợ.`}
          fields={[{ key: 'reason', label: 'Lý do', type: 'textarea', required: true }]}
          submitLabel="Từ chối"
          onClose={() => setRejecting(null)}
          onSubmit={(v) => rejectTransfer(v.reason.trim())}
        /></PermissionAction>
      )}
    </div>
  )
}
