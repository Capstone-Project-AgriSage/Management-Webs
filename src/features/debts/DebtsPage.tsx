import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import SectionTabs from '@/components/ui/SectionTabs'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import BusinessReportCards from '@/features/agent/reports/BusinessReportCards'
import { usePermission } from '@/context/PermissionContext';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BarChart3, RefreshCw, Settings } from 'lucide-react';
import { useAuth } from '@/context/AuthContext'
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { debtApi, type DebtAccountListItem, type DebtAccountListSummary, type DebtAccountQuery, type DebtDashboard, type DebtEntryListItem, type DebtEntryListSummary, type DebtEntryQuery, type DebtEntrySortBy } from '@/api/debtApi';
import { paymentsApi } from '@/api/paymentsApi';
import type { PaymentListItem } from '@/api/customersApi';
import type { PagedResult } from '@/api/types';

import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ServerPagination from '@/components/ui/ServerPagination'
import PromptModal from '@/components/ui/PromptModal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { formatVnd } from '@/utils/money';
import { DUE_STATE_OPTIONS, DEBT_ENTRY_STATUS_LABEL, PAYMENT_METHOD_LABEL, formatDay, label, useCanManage, useRoleBase } from '@/utils/creditLabels';
import DebtEntriesTable from './DebtEntriesTable'
import { usePendingExtensions } from './usePendingExtensions'
import { useDisputedEntries } from './useDisputedEntries'
import DebtEntryModal from './DebtEntryModal'
import DebtSeasonPanels from './DebtSeasonPanels'
import DebtSeasonTotals from './DebtSeasonTotals'
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi'
import type { DueState } from '@/api/debtApi'
import { DebtPolicyPanel } from './DebtPolicyPage'
import { canViewDebtTab, debtTabs, type DebtTab } from './debtNavigation'
import PaymentsLedger, { type ConfirmedRange } from '@/features/payments/PaymentsLedger'
import { todayIsoVn } from '@/utils/date'
import { NO_SEASON } from './debtFigures'
import PaymentDetailModal from '@/features/payments/PaymentDetailModal'
import { DebtSeasonSummary, DebtSummaryCards, type DebtFigureTarget } from './DebtSummary'

type Tab = DebtTab
const PAGE_SIZE = LIST_PAGE_SIZE

const ENTRY_SORTS: { value: string; label: string; sortBy: DebtEntrySortBy; descending: boolean }[] = [
  { value: 'due', label: 'Hạn trả gần nhất', sortBy: 'DueDate', descending: false },
  { value: 'overdue', label: 'Quá hạn lâu nhất', sortBy: 'DaysOverdue', descending: true },
  { value: 'amount', label: 'Còn nợ nhiều nhất', sortBy: 'OutstandingAmount', descending: true },
  { value: 'newest', label: 'Mới phát sinh', sortBy: 'CreatedAt', descending: true },
]

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback)

// FLOW_3 §6–§7: debt accounts, debt entries and pending bank-transfer repayments.
export default function DebtsPage() {
  const { has } = usePermission()
  usePageHeader({ title: 'Công nợ', subtitle: 'Sổ nợ khách hàng, khoản nợ và thu hồi công nợ' })
  const { showToast } = useToast()
  const navigate = useNavigate()
  const canManage = useCanManage(["DEBT.ADJUST", "DEBT.CANCEL", "BANK_PAYMENTS.CONFIRM", "BANK_PAYMENTS.REJECT"])
  const canReadDashboard = has('DEBT.READ_DASHBOARD')
  const base = useRoleBase()
  // The debt report endpoints are for the store owner and admin only (ApiRoles.Manage); Sales would only get errors there.
  const { currentRole } = useAuth()
  const canOpenReports = (currentRole === 'agent' || currentRole === 'admin') && has('REPORTS.READ')

  const [searchParams, setSearchParams] = useSearchParams()
  const availableTabs = debtTabs.filter(item => canViewDebtTab(item, has))
  const listTabs = availableTabs.filter(item => item.id !== 'policy')
  const tab: Tab = listTabs.length === 0 ? 'policy' : listTabs.find(item => item.id === searchParams.get('tab'))?.id ?? listTabs[0].id
  const policyOpen = has('DEBT_POLICY.READ') && (searchParams.get('policy') === 'open' || searchParams.get('tab') === 'policy')
  const setPolicyOpen = (open: boolean) => setSearchParams(previous => {
    const params = new URLSearchParams(previous)
    if (open) params.set('policy', 'open')
    else { params.delete('policy'); if (params.get('tab') === 'policy') params.delete('tab') }
    return params
  })
  const isListTab = tab === 'accounts' || tab === 'entries' || tab === 'transfers'
  const setTab = (next: Tab) => {
    setPage(1)
    setSearchParams(previous => { const params = new URLSearchParams(previous); params.set('tab', next); params.delete('show'); return params })
  }
  const [policyOpened, setPolicyOpened] = useState(false)
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [historyCount, setHistoryCount] = useState(0)
  const [dashboard, setDashboard] = useState<DebtDashboard | null>(null)
  const [dashboardError, setDashboardError] = useState(false)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [owedOnly, setOwedOnly] = useState(false)
  const [confirmedRange, setConfirmedRange] = useState<ConfirmedRange | null>(null)
  const [entryStatus, setEntryStatus] = useState('')
  const [entrySort, setEntrySort] = useState('due')
  const [originSeason, setOriginSeason] = useState('')
  const [collectionSeason, setCollectionSeason] = useState('')
  const [dueState, setDueState] = useState('')
  const [rolledOverOnly, setRolledOverOnly] = useState(false)
  const [needsDecision, setNeedsDecision] = useState(false)
  const [seasons, setSeasons] = useState<CropSeason[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const loadRequest = useRef(0)

  const [accounts, setAccounts] = useState<PagedResult<DebtAccountListItem> | null>(null)
  const [entries, setEntries] = useState<PagedResult<DebtEntryListItem> | null>(null)
  const [entrySummary, setEntrySummary] = useState<DebtEntryListSummary | null>(null)
  const [accountSummary, setAccountSummary] = useState<DebtAccountListSummary | null>(null)
  const extensionRequests = usePendingExtensions(entries, has('DEBT.READ'))
  const pendingExtensionCount = Object.keys(extensionRequests).length
  const disputed = useDisputedEntries(entries, has('DEBT.READ'))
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
    if (tab !== 'entries' || !has('CROP_SEASONS.READ')) return
    let active = true
    cropSeasonsApi.getSeasons({ pageSize: 100 }).then(result => { if (active) setSeasons(result.items) }).catch(() => { if (active) setSeasons([]) })
    return () => { active = false }
  }, [tab, has])

  const loadDashboard = (silent = false) => {
    if (tab !== 'overview' && tab !== 'accounts' && tab !== 'entries') return
    if (!silent) setDashboardError(false)
    if (canReadDashboard) debtApi.getDashboard().then(data => { setDashboard(data); setDashboardError(false) }).catch(() => { if (!silent) { setDashboard(null); setDashboardError(true) } })
    else setDashboard(null)
  }

  const load = async (silent = false) => {
    const request = ++loadRequest.current
    if (!isListTab) return
    if (!silent) setLoading(true)
    try {
      if (tab === 'accounts') {
        const query: DebtAccountQuery = { search: debounced || undefined, hasOutstanding: true, overdueOnly: overdueOnly || undefined }
        // A2: the page and the totals of the whole filtered list, read together so they agree.
        const [result, summary] = await Promise.all([debtApi.getDebtAccounts({ ...query, page, pageSize: PAGE_SIZE }), debtApi.getDebtAccountsSummary(query).catch(() => null)])
        if (request === loadRequest.current) { setAccounts(result); setAccountSummary(summary) }
      } else if (tab === 'entries') {
        const s = ENTRY_SORTS.find((o) => o.value === entrySort) ?? ENTRY_SORTS[0]
        const query: DebtEntryQuery = {
            search: debounced || undefined,
            status: entryStatus || undefined,
            overdueOnly: overdueOnly || undefined,
            hasOutstanding: owedOnly || undefined,
            originSeasonId: originSeason || undefined,
            collectionSeasonId: collectionSeason && collectionSeason !== NO_SEASON ? collectionSeason : undefined,
            withoutCollectionSeason: collectionSeason === NO_SEASON || undefined,
            dueState: (dueState || undefined) as DueState | undefined,
            rolledOverOnly: rolledOverOnly || undefined,
            needsDecision: needsDecision || undefined,
          }
        const [result, summary] = await Promise.all([
          debtApi.getEntries({ ...query, sortBy: s.sortBy, descending: s.descending, page, pageSize: PAGE_SIZE }),
          debtApi.getEntriesSummary(query).catch(() => null),
        ])
        if (request === loadRequest.current) { setEntries(result); setEntrySummary(summary) }
      } else if (tab === 'transfers') {
        const result = await paymentsApi.getPayments({ paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'BANK_TRANSFER', status: 'PENDING', search: debounced || undefined, page, pageSize: PAGE_SIZE })
        if (request === loadRequest.current) setTransfers(result)
      }
    } catch (err) {
      if (!silent && request === loadRequest.current) showToast(errorText(err, 'Không tải được dữ liệu công nợ'), 'error')
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => loadDashboard(), [canReadDashboard, tab])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, debounced, overdueOnly, owedOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision, page])

  useEffect(() => setPage(1), [tab, debounced, overdueOnly, owedOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision])

  const clearFilters = () => { setSearch(''); setOverdueOnly(false); setOwedOnly(false); setEntryStatus(''); setEntrySort('due'); setOriginSeason(''); setCollectionSeason(''); setDueState(''); setRolledOverOnly(false); setNeedsDecision(false); setPage(1) }

  // A4: every figure of the overview opens the list behind it, with only that filter on, so the list's total is the figure.
  const showFigure = (target: DebtFigureTarget) => {
    clearFilters()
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

  const paged = tab === 'accounts' ? accounts : tab === 'entries' ? entries : tab === 'transfers' ? transfers : null

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {listTabs.length > 0 && <SectionTabs<Tab> label="Xem công nợ" active={tab} onChange={next => { setConfirmedRange(null); setTab(next) }}
          items={listTabs.map(item => ({ id: item.id, label: item.label, triggerId: `debt-tab-${item.id}`, panelId: `debt-panel-${item.id}` }))}
        />}
        {has('DEBT_POLICY.READ') && <button type="button" onClick={() => setPolicyOpen(true)} aria-haspopup="dialog" className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"><Settings size={15} aria-hidden="true" />Cấu hình công nợ</button>}
      </div>
      {disputed.total > 0 && (
        <div role="status" className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p>
            Có <strong>{disputed.total} khoản nợ đang bị khiếu nại</strong>, chờ cửa hàng xử lý. Trong lúc đó máy ngừng nhắc nợ các khoản này. Mở khoản nợ để xem lý do rồi Giữ nguyên hoặc Điều chỉnh.
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-2">
            {disputed.items.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setSelectedEntryId(d.id)}
                  className="rounded-full border border-amber-400 bg-white px-3 py-1 text-xs font-medium text-amber-950 hover:bg-amber-100"
                >
                  {d.fullName ?? 'Khách'} · {d.entryNumber}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pendingExtensionCount > 0 && (
        <div role="status" className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <p>
            Có <strong>{pendingExtensionCount} yêu cầu xin gia hạn</strong> đang chờ trả lời. Mở khoản nợ để đồng ý (nút Gia hạn) hoặc từ chối.
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-2">
            {Object.values(extensionRequests).slice(0, 6).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setSelectedEntryId(r.debtEntryId)}
                  className="rounded-full border border-sky-300 bg-white px-3 py-1 text-xs font-medium text-sky-900 hover:bg-sky-100"
                >
                  {r.farmerName} · {r.entryNumber}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div role={tab === 'policy' ? undefined : 'tabpanel'} id={`debt-panel-${tab}`} aria-labelledby={tab === 'policy' ? undefined : `debt-tab-${tab}`} className="space-y-4">
      {(tab === 'overview' || tab === 'accounts' || tab === 'entries') && canReadDashboard && <>
        <DebtSummaryCards dashboard={dashboard} overview={tab === 'overview'} onShow={showFigure} unavailable={listTabs.some(item => item.id === 'history') ? [] : ['collectedToday', 'collectedMonth']} />
        {dashboardError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">Không tải được số liệu tổng hợp. <button type="button" onClick={() => loadDashboard()} className="font-semibold underline">Thử lại</button></p>}
        {dashboard && <DebtSeasonSummary dashboard={dashboard} onShow={showFigure} />}
      </>}
      {tab === 'overview' && <>
      {canReadDashboard && canOpenReports && dashboard && <DebtSeasonTotals totalOutstanding={dashboard.totalOutstandingDebt} revision={dashboard} onShowEntries={seasonId => { clearFilters(); setTab('entries'); setCollectionSeason(seasonId); setOwedOnly(true) }} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={refresh} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant bg-white px-3 text-sm font-medium text-slate-600"><RefreshCw size={14} /> Làm mới</button>
        {canOpenReports && <button type="button" onClick={() => navigate('/agent/debts/reports')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant bg-white px-3 text-sm font-medium text-slate-600"><BarChart3 size={14} /> Báo cáo công nợ</button>}
      </div>
      {!canReadDashboard && <BusinessReportCards kind="debt" />}
      {canReadDashboard && dashboard && <DebtSeasonPanels dashboard={dashboard} onOpenEntry={setSelectedEntryId} onShowAllDecisions={() => { setTab('entries'); setNeedsDecision(true) }} />}
      </>}
      {isListTab && <div className="bg-white rounded-xl shadow-sm border border-slate-100 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div><h2 className="text-sm font-semibold text-slate-900">{tab === 'accounts' ? 'Danh sách khách hàng' : tab === 'entries' ? 'Danh sách khoản nợ' : 'Chuyển khoản chờ duyệt'}</h2>
            <p className="mt-1 text-xs text-slate-500">{loading ? 'Đang tải kết quả…' : `${paged?.totalCount ?? 0} ${tab === 'accounts' ? 'khách hàng đang có dư nợ' : tab === 'entries' ? 'khoản nợ' : 'phiếu chờ xác nhận'} theo bộ lọc`}</p></div>
        </div>

        <ListToolbar search={{ value: search, onChange: value => { setSearch(value); setPage(1) }, placeholder: tab === 'entries' ? 'Tìm tên, SĐT, mã khoản nợ, mã đơn...' : 'Tìm tên hoặc số điện thoại...' }} onClear={clearFilters} actions={<><button type="button" className="h-9 px-3 rounded-lg text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5" onClick={refresh}>
              <RefreshCw size={14} /> Làm mới
            </button>{canOpenReports && <button type="button" className="h-9 px-3 rounded-lg text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5" onClick={() => navigate('/agent/debts/reports')}>
              <BarChart3 size={14} /> Báo cáo công nợ
            </button>}</>}>
{tab === 'accounts' && (
              <FilterSelect label="Tình trạng quá hạn" value={overdueOnly ? 'overdue' : 'all'} onChange={value => { setOverdueOnly(value === 'overdue'); setPage(1) }} options={[{ value: 'all', label: 'Tất cả khách đang nợ' }, { value: 'overdue', label: 'Chỉ khách có nợ quá hạn' }]} />
            )}
{tab === 'entries' && (
              <FilterSelect label="Còn nợ" value={overdueOnly ? 'overdue' : owedOnly ? 'owed' : 'all'} onChange={value => { setOverdueOnly(value === 'overdue'); setOwedOnly(value === 'owed'); setPage(1) }} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'owed', label: 'Chỉ khoản còn nợ' }, { value: 'overdue', label: 'Chỉ quá hạn' }]} />
            )}
{tab === 'entries' && (
              <>
                <FilterSelect label="Trạng thái khoản nợ" value={entryStatus} onChange={value => { setEntryStatus(value); setPage(1) }} options={[{ value: '', label: 'Mọi trạng thái' }, ...Object.entries(DEBT_ENTRY_STATUS_LABEL).map(([value, text]) => ({ value, label: text }))]} />
                <FilterSelect label="Vụ phát sinh" value={originSeason} onChange={setOriginSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name }))]} />
                <FilterSelect label="Vụ đang thu" value={collectionSeason} onChange={setCollectionSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name })), { value: NO_SEASON, label: 'Ngoài vụ mùa' }]} />
                <FilterSelect label="Hạn trả" value={dueState} onChange={setDueState} options={[{ value: '', label: 'Mọi tình trạng' }, ...DUE_STATE_OPTIONS]} />
                <FilterSelect label="Gia hạn" value={rolledOverOnly ? 'rolled' : 'all'} onChange={value => setRolledOverOnly(value === 'rolled')} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'rolled', label: 'Chỉ khoản đã gia hạn' }]} />
                <FilterSelect label="Cần quyết định" value={needsDecision ? 'yes' : 'all'} onChange={value => setNeedsDecision(value === 'yes')} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'yes', label: 'Chỉ khoản cần quyết định' }]} />
                <FilterSelect label="Sắp xếp" value={entrySort} onChange={value => { setEntrySort(value); setPage(1) }} options={ENTRY_SORTS} />
              </>
            )}
      </ListToolbar>

        {tab === 'accounts' && (
          <div className="overflow-x-auto">
            <table aria-label="Danh sách khách hàng đang nợ" className="agrisage-flat-table w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-3">Nhóm</th>
                  <th className="py-3 px-3 text-right">Dư nợ</th>
                  <th className="py-3 px-3 text-right">Quá hạn</th>
                  <th className="py-3 px-4">Hạn trả sớm nhất</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-sm">
                {loading && !accounts ? (
                  <EmptyTableRow colSpan={6} message="Đang tải dữ liệu..." />
                ) : (accounts?.items ?? []).length === 0 ? (
                  <EmptyTableRow colSpan={6} message="Không có khách hàng nào đang nợ." />
                ) : (
                  accounts!.items.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => navigate(`${base}/debts/${a.farmerProfileId}?${searchParams}`)}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{a.fullName ?? '--'}</div>
                        <div className="text-xs text-slate-500">{a.phoneNumber ?? ''}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-700">{a.customerGroup?.name ?? 'Nhóm mặc định'}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatVnd(a.currentBalance)}</td>
                      <td className={`py-3 px-3 text-right tabular-nums ${a.overdueAmount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>{formatVnd(a.overdueAmount)}</td>
                      <td className="py-3 px-4"><div>{formatDay(a.oldestDueDate)}</div>{a.oldestDueDate && <p className={`mt-1 text-xs ${a.overdueAmount > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{a.overdueAmount > 0 ? 'Có nợ quá hạn' : 'Trong hạn'}</p>}</td>
                      <td className="py-3 px-4 text-right"><RowActionsMenu triggerLabel={`Thao tác công nợ ${a.fullName ?? a.farmerProfileId}`} actions={[{ label: 'Xem chi tiết công nợ', icon: 'visibility', onClick: () => navigate(`${base}/debts/${a.farmerProfileId}?${searchParams}`) }]} /></td>
                    </tr>
                  ))
                )}
              </tbody>
              {accountSummary && accountSummary.count > 0 && <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900" data-testid="accounts-filter-total">
                  <th scope="row" colSpan={2} className="py-3 px-4 text-left">Tổng theo bộ lọc <span className="font-normal text-slate-500">({accountSummary.count.toLocaleString('vi-VN')} khách)</span></th>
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
            <DebtEntriesTable entries={entries?.items ?? []} loading={loading} showLastFollowUp={needsDecision} extensionRequests={extensionRequests} summary={entrySummary} onOpen={(e) => setSelectedEntryId(e.id)} />
          </>
        )}

        {tab === 'transfers' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                  <th className="py-3 px-4">Phiếu</th>
                  <th className="py-3 px-3">Khách hàng</th>
                  <th className="py-3 px-3 text-right">Số tiền</th>
                  <th className="py-3 px-3">Ngày chuyển</th>
                  <th className="py-3 px-4 text-right">{canManage ? 'Xử lý' : ''}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-sm">
                {loading && !transfers ? (
                  <EmptyTableRow colSpan={5} message="Đang tải dữ liệu..." />
                ) : (transfers?.items ?? []).length === 0 ? (
                  <EmptyTableRow colSpan={5} message="Không có khoản chuyển khoản nào chờ duyệt." />
                ) : (
                  transfers!.items.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold">{p.paymentNumber}</div>
                        <div className="text-xs text-slate-500">{label(PAYMENT_METHOD_LABEL, p.paymentMethod)}</div>
                      </td>
                      <td className="py-3 px-3">{p.payerName ?? '--'}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatVnd(p.amount)}</td>
                      <td className="py-3 px-3">{formatDay(p.initiatedAt)}</td>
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

        {paged && (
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

      {tab === 'history' && <section aria-label="Lịch sử thu nợ" className="space-y-3 rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="text-sm font-semibold">Lịch sử thu nợ</h2><p className="mt-1 text-xs text-slate-500">{historyCount} phiếu theo bộ lọc · Mặc định hiển thị các khoản thu nợ đã thanh toán.</p></div>
          <button type="button" onClick={refresh} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant px-3 text-sm font-medium text-slate-600"><RefreshCw size={14} /> Làm mới</button>
        </div>
        <PaymentsLedger revision={historyRevision} paymentContext="DEBT_REPAYMENT" initialStatus="PAID" onSelect={setPaymentId} onCountChange={setHistoryCount} confirmedRange={confirmedRange} onClearConfirmedRange={() => setConfirmedRange(null)} />
      </section>}

      </div>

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
