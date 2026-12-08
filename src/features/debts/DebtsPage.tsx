import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import BusinessReportCards from '@/features/agent/reports/BusinessReportCards'
import { usePermission } from '@/context/PermissionContext';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext'
import KpiCard from '@/components/ui/KpiCard'
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { debtApi, type DebtAccountListItem, type DebtDashboard, type DebtEntryListItem, type DebtEntrySortBy } from '@/api/debtApi';
import { paymentsApi } from '@/api/paymentsApi';
import type { PaymentListItem } from '@/api/customersApi';
import type { PagedResult } from '@/api/types';

import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ServerPagination from '@/components/ui/ServerPagination'
import PromptModal from '@/components/ui/PromptModal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { formatVnd } from '@/utils/money';
import { DUE_STATE_OPTIONS, DEBT_ENTRY_STATUS_LABEL, PAYMENT_METHOD_LABEL, formatDay, formatDayTime, label, useCanManage, useRoleBase } from '@/utils/creditLabels';
import DebtEntriesTable from './DebtEntriesTable'
import DebtEntryModal from './DebtEntryModal'
import DebtSeasonPanels from './DebtSeasonPanels'
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi'
import type { DueState } from '@/api/debtApi'

type Tab = 'accounts' | 'entries' | 'transfers'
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
  const canOpenReports = currentRole === 'agent' || currentRole === 'admin'

  const [tab, setTab] = useState<Tab>('accounts')
  const [dashboard, setDashboard] = useState<DebtDashboard | null>(null)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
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

  const [accounts, setAccounts] = useState<PagedResult<DebtAccountListItem> | null>(null)
  const [entries, setEntries] = useState<PagedResult<DebtEntryListItem> | null>(null)
  const [transfers, setTransfers] = useState<PagedResult<PaymentListItem> | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<PaymentListItem | null>(null)
  const [rejecting, setRejecting] = useState<PaymentListItem | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    let active = true
    cropSeasonsApi.getSeasons({ pageSize: 100 }).then(result => { if (active) setSeasons(result.items) }).catch(() => { if (active) setSeasons([]) })
    return () => { active = false }
  }, [])

  const loadDashboard = (silent = false) => {
    if (canReadDashboard) debtApi.getDashboard().then(setDashboard).catch(() => { if (!silent) setDashboard(null) })
    else setDashboard(null)
  }

  const load = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      if (tab === 'accounts') {
        setAccounts(await debtApi.getDebtAccounts({ search: debounced || undefined, hasOutstanding: true, overdueOnly: overdueOnly || undefined, page, pageSize: PAGE_SIZE }))
      } else if (tab === 'entries') {
        const s = ENTRY_SORTS.find((o) => o.value === entrySort) ?? ENTRY_SORTS[0]
        setEntries(
          await debtApi.getEntries({
            search: debounced || undefined,
            status: entryStatus || undefined,
            overdueOnly: overdueOnly || undefined,
            originSeasonId: originSeason || undefined,
            collectionSeasonId: collectionSeason || undefined,
            dueState: (dueState || undefined) as DueState | undefined,
            rolledOverOnly: rolledOverOnly || undefined,
            needsDecision: needsDecision || undefined,
            sortBy: s.sortBy,
            descending: s.descending,
            page,
            pageSize: PAGE_SIZE,
          }),
        )
      } else {
        setTransfers(await paymentsApi.getPayments({ paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'BANK_TRANSFER', status: 'PENDING', search: debounced || undefined, page, pageSize: PAGE_SIZE }))
      }
    } catch (err) {
      if (!silent) showToast(errorText(err, 'Không tải được dữ liệu công nợ'), 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => loadDashboard(), [canReadDashboard])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, debounced, overdueOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision, page])

  useEffect(() => setPage(1), [tab, debounced, overdueOnly, entryStatus, entrySort, originSeason, collectionSeason, dueState, rolledOverOnly, needsDecision])

  const refresh = () => {
    loadDashboard()
    load()
  }

  useBusinessDataRefresh(refresh)
  useAutoRefresh(() => {
    loadDashboard(true)
    return load(true)
  })

  const confirmTransfer = async () => {
    if (!confirming) return
    setBusyId(confirming.id)
    try {
      await paymentsApi.confirmPayment(confirming.id)
      showToast('Đã xác nhận chuyển khoản và trừ nợ', 'success')
      setConfirming(null)
      refresh()
    } catch (err) {
      showToast(errorText(err, 'Xác nhận thất bại'), 'error')
    } finally {
      setBusyId(null)
    }
  }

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

  const paged = tab === 'accounts' ? accounts : tab === 'entries' ? entries : transfers

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">
      {canReadDashboard ? (
        <div className="agrisage-summary-grid grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <KpiCard title="Tổng dư nợ" value={dashboard ? formatVnd(dashboard.totalOutstandingDebt) : '—'} subtitle={dashboard ? `${dashboard.customersWithDebt} khách đang nợ` : 'Chưa có số liệu tổng hợp'} />
          <KpiCard title="Nợ quá hạn" value={dashboard ? formatVnd(dashboard.totalOverdueDebt) : '—'} subtitle={dashboard ? `${dashboard.customersWithOverdueDebt} khách quá hạn` : 'Chưa có số liệu tổng hợp'} valueClassName={dashboard && dashboard.totalOverdueDebt > 0 ? 'text-rose-600' : undefined} />
          <KpiCard title="Thu nợ hôm nay" value={dashboard ? formatVnd(dashboard.collectedToday) : '—'} subtitle="Khoản thu đã xác nhận hôm nay" />
          <KpiCard title="Thu nợ tháng này" value={dashboard ? formatVnd(dashboard.collectedThisMonth) : '—'} subtitle="Khoản thu đã xác nhận trong tháng" />
        </div>
      ) : <BusinessReportCards kind="debt" />}
      {canReadDashboard && dashboard && <DebtSeasonPanels dashboard={dashboard} onOpenEntry={setSelectedEntryId} onShowAllDecisions={() => { setTab('entries'); setNeedsDecision(true) }} />}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 flex flex-col">
        <div className="px-4 pt-4">
          <SectionTabs<Tab> label="Xem công nợ" active={tab} onChange={setTab}
            items={[
              { id: 'accounts', label: 'Theo khách hàng' },
              { id: 'entries', label: 'Khoản nợ' },
              { id: 'transfers', label: 'Chuyển khoản chờ duyệt' },
            ]}
          />
        </div>

        <ListToolbar search={{ value: search, onChange: value => { setSearch(value); setPage(1) }, placeholder: tab === 'entries' ? 'Tìm tên, SĐT, mã khoản nợ, mã đơn...' : 'Tìm tên hoặc số điện thoại...' }} onClear={() => { setSearch(''); setOverdueOnly(false); setEntryStatus(''); setEntrySort('due'); setOriginSeason(''); setCollectionSeason(''); setDueState(''); setRolledOverOnly(false); setNeedsDecision(false); setPage(1) }} actions={<><button type="button" className="h-9 px-3 rounded-lg text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5" onClick={refresh}>
              <RefreshCw size={14} /> Làm mới
            </button>{canOpenReports && <button type="button" className="h-9 px-3 rounded-lg text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5" onClick={() => navigate('/agent/debts/reports')}>
              <BarChart3 size={14} /> Báo cáo công nợ
            </button>}</>}>
{tab !== 'transfers' && (
              <FilterSelect label="Tình trạng quá hạn" value={overdueOnly ? 'overdue' : 'all'} onChange={value => { setOverdueOnly(value === 'overdue'); setPage(1) }} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'overdue', label: 'Chỉ quá hạn' }]} />
            )}
{tab === 'entries' && (
              <>
                <FilterSelect label="Trạng thái khoản nợ" value={entryStatus} onChange={value => { setEntryStatus(value); setPage(1) }} options={[{ value: '', label: 'Mọi trạng thái' }, ...Object.entries(DEBT_ENTRY_STATUS_LABEL).map(([value, text]) => ({ value, label: text }))]} />
                <FilterSelect label="Vụ phát sinh" value={originSeason} onChange={setOriginSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name }))]} />
                <FilterSelect label="Vụ đang thu" value={collectionSeason} onChange={setCollectionSeason} options={[{ value: '', label: 'Mọi vụ' }, ...seasons.map(season => ({ value: season.id, label: season.name }))]} />
                <FilterSelect label="Hạn trả" value={dueState} onChange={setDueState} options={[{ value: '', label: 'Mọi tình trạng' }, ...DUE_STATE_OPTIONS]} />
                <FilterSelect label="Gia hạn" value={rolledOverOnly ? 'rolled' : 'all'} onChange={value => setRolledOverOnly(value === 'rolled')} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'rolled', label: 'Chỉ khoản đã gia hạn' }]} />
                <FilterSelect label="Cần quyết định" value={needsDecision ? 'yes' : 'all'} onChange={value => setNeedsDecision(value === 'yes')} options={[{ value: 'all', label: 'Tất cả khoản nợ' }, { value: 'yes', label: 'Chỉ khoản cần quyết định' }]} />
                <FilterSelect label="Sắp xếp" value={entrySort} onChange={value => { setEntrySort(value); setPage(1) }} options={ENTRY_SORTS} />
              </>
            )}
      </ListToolbar>

        {tab === 'accounts' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-3">Nhóm</th>
                  <th className="py-3 px-3 text-right">Dư nợ</th>
                  <th className="py-3 px-3 text-right">Quá hạn</th>
                  <th className="py-3 px-4">Hạn trả sớm nhất</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-sm">
                {loading && !accounts ? (
                  <EmptyTableRow colSpan={5} message="Đang tải dữ liệu..." />
                ) : (accounts?.items ?? []).length === 0 ? (
                  <EmptyTableRow colSpan={5} message="Không có khách hàng nào đang nợ." />
                ) : (
                  accounts!.items.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => navigate(`${base}/debts/${a.farmerProfileId}`)}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{a.fullName ?? '--'}</div>
                        <div className="text-xs text-slate-500">{a.phoneNumber ?? ''}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-700">{a.customerGroup?.name ?? 'Nhóm mặc định'}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatVnd(a.currentBalance)}</td>
                      <td className={`py-3 px-3 text-right tabular-nums ${a.overdueAmount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>{formatVnd(a.overdueAmount)}</td>
                      <td className="py-3 px-4">{formatDay(a.oldestDueDate)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'entries' && <DebtEntriesTable entries={entries?.items ?? []} loading={loading} showLastFollowUp={needsDecision} onOpen={(e) => setSelectedEntryId(e.id)} />}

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
                      <td className="py-3 px-4 text-right"><RowActionsMenu disabled={busyId === p.id} triggerLabel={`Thao tác thanh toán ${p.paymentNumber}`} actions={!canManage || p.paymentMethod !== 'BANK_TRANSFER' ? [] : [
                          { label: 'Xác nhận đã nhận', icon: 'check_circle', permissionCodes: ['BANK_PAYMENTS.CONFIRM'], onClick: () => setConfirming(p) },
                          { label: 'Từ chối', icon: 'cancel', tone: 'danger', permissionCodes: ['BANK_PAYMENTS.REJECT'], onClick: () => setRejecting(p) },
                        ]} /></td>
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
      </div>

      <DebtEntryModal entryId={selectedEntryId} onClose={() => setSelectedEntryId(null)} onChanged={refresh} />

      {confirming && (
        <PermissionAction codes={["BANK_PAYMENTS.CONFIRM"]}><ConfirmModal
          open
          title="Xác nhận đã nhận chuyển khoản"
          message="Chỉ xác nhận khi đã thấy khoản tiền này trong sao kê ngân hàng. Khoản nợ đến hạn trước sẽ được trừ trước."
          confirmLabel="Xác nhận đã nhận"
          cancelLabel="Quay lại"
          busy={busyId === confirming.id}
          onClose={() => setConfirming(null)}
          onConfirm={() => void confirmTransfer()}
        >
          <dl className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Khách hàng</dt><dd className="text-right font-semibold text-slate-900">{confirming.payerName ?? 'Khách'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Mã phiếu</dt><dd className="text-right text-slate-900">{confirming.paymentNumber}</dd></div>
            <div className="flex justify-between items-baseline gap-4 border-t border-slate-200 pt-2"><dt className="text-slate-500">Số tiền</dt><dd className="text-right text-xl font-bold tabular-nums text-slate-900">{formatVnd(confirming.amount)}</dd></div>
          </dl>
        </ConfirmModal></PermissionAction>
      )}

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
import SectionTabs from '@/components/ui/SectionTabs'
