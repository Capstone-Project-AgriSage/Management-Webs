import { useAutoRefresh } from '@/hooks/useAutoRefresh'


import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import { useEffect, useState, useRef } from 'react';
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi';
import { useParams, useSearchParams } from 'react-router-dom';
import { Banknote, FileText, Landmark, FilePlus2, MessageSquarePlus } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/context/PermissionContext';
import { ApiError, describeError } from '@/api/client';
import { customersApi, type CustomerResponse } from '@/api/customersApi';
import { debtApi, type DebtAccount, type DebtEntryListItem, type DebtFollowUp, type DebtTransaction, type SeasonRef } from '@/api/debtApi';
import { paymentsApi } from '@/api/paymentsApi';
import type { PagedResult } from '@/api/types';
import ManualDebtModal from './ManualDebtModal'
import ServerPagination from '@/components/ui/ServerPagination'
import { formatVnd } from '@/utils/money';
import { CUSTOMER_STATUS_LABEL, DEBT_TRANSACTION_LABEL, formatDayTime, label } from '@/utils/creditLabels';
import DebtEntriesTable from './DebtEntriesTable'
import { usePendingExtensions } from './usePendingExtensions'
import { DebtGroupCards } from './DebtSeasonBits'
import DebtEntryModal from './DebtEntryModal'
import CollectCashModal from './CollectCashModal'
import BankDebtPaymentModal from './BankDebtPaymentModal'
import { DebtFollowUpList, DebtFollowUpModal } from './DebtFollowUps'
import SectionTabs from '@/components/ui/SectionTabs'
import StatusBadge from '@/components/ui/StatusBadge'
import { CustomerDebtSummary } from './DebtSummary'
import DebtStatementModal from './DebtStatementModal'
import DebtRolloverHistory from './DebtRolloverHistory'
import PaymentsLedger from '@/features/payments/PaymentsLedger'
import PaymentDetailModal from '@/features/payments/PaymentDetailModal'

const PAGE_SIZE = LIST_PAGE_SIZE
type Tab = 'entries' | 'payments' | 'rollovers' | 'ledger' | 'followUps'
const TAB_LABEL: Record<Tab, string> = { entries: 'Khoản nợ', payments: 'Lịch sử thanh toán', rollovers: 'Lịch sử gia hạn', ledger: 'Sổ cái', followUps: 'Nhắc nợ' }

const errorText = (err: unknown, fallback: string) => describeError(err, fallback)

// One customer's debt (FLOW_3 §6–§7): entries + actions, ledger, cash collection, bank transfer, manual entry, and the
// reminders the store made outside the system (F3.23, §8j).
export default function CustomerDebtPage() {
  const { id = '' } = useParams()
  const { showToast } = useToast()
  const { has } = usePermission()
  const canReadCustomer = has('CUSTOMERS.READ')

  const [customer, setCustomer] = useState<CustomerResponse | null>(null)
  const [currentSeason, setCurrentSeason] = useState<SeasonRef | null>()
  const [historyRevision, setHistoryRevision] = useState(0)
  const [paymentCount, setPaymentCount] = useState(0)
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [account, setAccount] = useState<DebtAccount | null>(null)
  const [noAccount, setNoAccount] = useState(false)
  const [query, setQuery] = useSearchParams()
  const [tab, setTab] = useState<Tab>(query.get('detail') === 'followUps' ? 'followUps' : 'entries')
  // Seasons a manual debt can be put in (not closed); only loaded when the owner opens the manual-entry dialog.
  const [seasons, setSeasons] = useState<CropSeason[]>([])
  const [entries, setEntries] = useState<PagedResult<DebtEntryListItem> | null>(null)
  const extensionRequests = usePendingExtensions(entries)
  const [openEntries, setOpenEntries] = useState<DebtEntryListItem[]>([])
  const [ledger, setLedger] = useState<PagedResult<DebtTransaction> | null>(null)
  const [entriesPage, setEntriesPage] = useState(1)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [followUps, setFollowUps] = useState<PagedResult<DebtFollowUp> | null>(null)
  const [followUpsPage, setFollowUpsPage] = useState(1)
  const [followUpsLoading, setFollowUpsLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [modal, setModal] = useState<'cash' | 'bank' | 'manual' | 'followUp' | null>(null)
  const [statementOpen, setStatementOpen] = useState(false)
  const [submittedVersion, setSubmittedVersion] = useState<number>()
  const openReceipt = (kind: 'cash' | 'bank') => {
    setSubmittedVersion(account?.version)
    setModal(kind)
  }

  // Dashboard shortcuts open the existing workflows only after this customer's balance is loaded.
  const requestedAction = query.get('action')
  useEffect(() => {
    if (loading || (!account && !noAccount) || !requestedAction || !['cash', 'bank', 'followUp'].includes(requestedAction)) return
    const permission = requestedAction === 'cash' ? 'PAYMENTS.RECEIVE_CASH' : requestedAction === 'bank' ? 'BANK_PAYMENTS.RECORD' : 'DEBT.FOLLOW_UP'
    if (account?.farmerProfileId === id && account.currentBalance > 0 && has(permission)) {
      setSubmittedVersion(account.version)
      setModal(requestedAction as 'cash' | 'bank' | 'followUp')
    }
    setQuery(previous => { const next = new URLSearchParams(previous); next.delete('action'); return next }, { replace: true })
  }, [loading, account, noAccount, requestedAction, has, setQuery, id])
  // Bank transfers recorded but not yet confirmed: they have not reduced the balance, so they are easy to record twice.
  const [pending, setPending] = useState<{ count: number; total: number }>({ count: 0, total: 0 })
  const canReadPayments = has('PAYMENTS.READ')

  useEffect(() => {
    if (!has('DEBT.READ_DASHBOARD')) { setCurrentSeason(undefined); return }
    const controller = new AbortController()
    debtApi.getDashboard(controller.signal).then(data => { if (!controller.signal.aborted) setCurrentSeason(data.currentSeason) }).catch(() => { if (!controller.signal.aborted) setCurrentSeason(undefined) })
    return () => controller.abort()
  }, [has])

  // Never allow a new transfer while the previous count is being refreshed.
  const pendingSequence = useRef(0)
  const [verifiedFor, setVerifiedFor] = useState<string | null>()
  const pendingReady = canReadPayments && verifiedFor === id && account?.farmerProfileId === id
  const loadPending = async () => {
    const seq = ++pendingSequence.current
    setVerifiedFor(undefined)
    if (!canReadPayments) return setVerifiedFor(null)
    try {
      let total = 0
      const seen = new Set<string>()
      let expected: number | undefined
      for (let page = 1; ; page++) {
        const result = await paymentsApi.getPayments({ paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'BANK_TRANSFER', status: 'PENDING', farmerProfileId: id, page, pageSize: 100 })
        if (seq !== pendingSequence.current) return
        expected ??= result.totalCount
        if (result.page !== page || expected !== result.totalCount || !Number.isSafeInteger(expected)
          || !Number.isSafeInteger(result.totalPages) || result.totalPages < 0
          || (page < result.totalPages && !result.items.length)) throw new Error('Invalid payment page')
        for (const payment of result.items) {
          if (!payment.id || seen.has(payment.id) || !Number.isSafeInteger(payment.amount) || payment.amount <= 0)
            throw new Error('Invalid pending transfer')
          seen.add(payment.id)
          total += payment.amount
        }
        if (seen.size > expected || !Number.isSafeInteger(total)) throw new Error('Invalid payment total')
        if (page >= result.totalPages) {
          if (seen.size !== expected) throw new Error('Incomplete payment list')
          setPending({ count: expected, total })
          setVerifiedFor(id)
          break
        }
      }
    } catch {
      if (seq === pendingSequence.current) setVerifiedFor(null)
    }
  }

  useEffect(() => {
    loadPending()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, canReadPayments])

  useEffect(() => {
    const permission = modal === 'cash' ? 'PAYMENTS.RECEIVE_CASH' : modal === 'bank' ? 'BANK_PAYMENTS.RECORD' : modal === 'followUp' ? 'DEBT.FOLLOW_UP' : 'DEBT.MANUAL'
    if (modal && !has(permission)) setModal(null)
  }, [has, modal])

  useEffect(() => {
    if (modal !== 'manual') return
    let active = true
    cropSeasonsApi.getAllSeasons().then((r) => { if (active) setSeasons(r.filter((s) => s.status !== 'CLOSED')) }).catch(() => { if (active) setSeasons([]) })
    return () => { active = false }
  }, [modal])

  usePageHeader({ title: 'Chi tiết công nợ', subtitle: 'Khoản nợ, thanh toán, gia hạn và liên hệ khách hàng' })

  const loadHeader = async (silent = false) => {
    try {
      if (!canReadCustomer) setCustomer(null)
      else setCustomer(await customersApi.getCustomer(id))
    } catch (err) {
      if (!silent) showToast(errorText(err, 'Không tải được khách hàng'), 'error')
    }
    try {
      setAccount(await debtApi.getCustomerDebt(id))
      setNoAccount(false)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNoAccount(true)
      else if (!silent) showToast(errorText(err, 'Không tải được sổ nợ'), 'error')
    }
  }

  const loadEntries = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [page, open] = await Promise.all([
        debtApi.getEntries({ farmerProfileId: id, sortBy: 'DueDate', page: entriesPage, pageSize: PAGE_SIZE }),
        // Open entries for the "choose entries" cash collection.
        debtApi.getOpenEntries(id),
      ])
      setEntries(page)
      setOpenEntries(open)
    } catch (err) {
      if (!silent) showToast(errorText(err, 'Không tải được khoản nợ'), 'error')
    } finally {
      setLoading(false)
    }
  }

  const loadLedger = async (silent = false) => {
    try {
      setLedger(await debtApi.getTransactions(id, { page: ledgerPage, pageSize: PAGE_SIZE }))
    } catch {
      if (!silent) setLedger(null)
    }
  }

  const loadFollowUps = async (silent = false) => {
    if (!silent) setFollowUpsLoading(true)
    try {
      setFollowUps(await debtApi.getFollowUps(id, { page: followUpsPage, pageSize: PAGE_SIZE }))
    } catch {
      if (!silent) setFollowUps(null)
    } finally {
      setFollowUpsLoading(false)
    }
  }

  const refreshAll = (silent = false) => {
    if (!silent) setHistoryRevision(value => value + 1)
    return Promise.all([
      loadHeader(silent),
      loadPending(),
      loadEntries(silent),
      tab === 'ledger' ? loadLedger(silent) : undefined,
      tab === 'followUps' ? loadFollowUps(silent) : undefined,
    ])
  }

  useAutoRefresh(() => refreshAll(true))

  useEffect(() => {
    loadHeader()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, canReadCustomer])

  useEffect(() => {
    loadEntries()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, entriesPage])

  useEffect(() => {
    if (tab === 'ledger') loadLedger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tab, ledgerPage])

  useEffect(() => {
    if (tab === 'followUps') loadFollowUps()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tab, followUpsPage])

  const name = customer?.fullName ?? ''
  const balance = account?.currentBalance ?? 0
  const overdue = (account?.overdueAmount ?? 0) > 0

  return (
    <div className="customer-debt-page mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col">
      <div className="customer-debt-scroll space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="debt-identity">
          <span aria-hidden="true" className="debt-avatar">{name ? name.trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase() : 'KH'}</span>
          <div><div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-slate-900">{name || 'Khách hàng'}</h2>{customer?.status && <StatusBadge label={label(CUSTOMER_STATUS_LABEL, customer.status)} />}</div>
          <p className="text-sm text-slate-500 mt-0.5">
            {customer?.phoneNumber ?? ''}
            {customer?.customerGroup ? ` · ${customer.customerGroup.name}` : ''}
            {customer?.customerCode && ` · ${customer.customerCode}`}
          </p>
          </div>
        </div>
        {!noAccount && account && <button type="button" onClick={() => setStatementOpen(true)}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <FileText size={16} /> Đối chiếu công nợ
        </button>}
      </div>

      {canReadPayments && verifiedFor === undefined && <p role="status">Đang kiểm tra phiếu chuyển khoản chờ xác nhận…</p>}
      {(!canReadPayments || verifiedFor === null) && has('BANK_PAYMENTS.RECORD') && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        Chưa xác minh được phiếu chờ. Tạm khóa ghi chuyển khoản.
        {canReadPayments ? <button className="ml-2 underline" onClick={() => void loadPending()}>Thử lại</button> : ' Cần quyền xem phiếu thanh toán.'}
      </div>}
      {pendingReady && pending.count > 0 && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Có <strong>{pending.count} phiếu chuyển khoản chờ xác nhận</strong>, tổng <strong>{formatVnd(pending.total)}</strong>. Các phiếu này chưa trừ vào dư nợ.
          {pending.total > balance && ' Tổng đang lớn hơn dư nợ: kiểm tra phiếu ghi trùng.'}
        </p>
      )}

      {noAccount ? (
        <div className="p-6 rounded-xl border border-dashed border-slate-300 bg-white text-sm text-slate-600 text-center">
          Khách chưa có sổ nợ. Sổ nợ được tạo khi mở tín dụng cho khách (trang Khách hàng → Tín dụng).
        </div>
      ) : (
        <CustomerDebtSummary customer={customer} account={account} currentSeason={currentSeason} />
      )}

      {!noAccount && account?.groups && account.groups.length > 0 && <details className="rounded-xl border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">Phân bổ dư nợ theo vụ và hạn trả ({account.groups.length} nhóm)</summary>
        <div className="mt-3"><DebtGroupCards groups={account.groups} /></div>
      </details>}

      <div className="bg-white rounded-xl shadow-sm border border-slate-100 flex flex-col">
        <div className="px-4 py-3">
          <SectionTabs<Tab> label="Chi tiết công nợ" active={tab} onChange={setTab}
            items={(['entries', ...(canReadPayments ? ['payments' as const] : []), 'rollovers', 'followUps', 'ledger'] as const).map(id => ({ id, label: TAB_LABEL[id] }))}
          />
        </div>

        {tab === 'entries' ? (
          <>
            <DebtEntriesTable compact entries={entries?.items ?? []} loading={loading} showCustomer={false} extensionRequests={extensionRequests} onOpen={(e) => setSelectedEntryId(e.id)} />
            {entries && (
              <ServerPagination page={entriesPage} pageSize={PAGE_SIZE} totalCount={entries.totalCount} totalPages={entries.totalPages} unitLabel="khoản nợ" onPageChange={setEntriesPage} />
            )}
          </>
        ) : tab === 'payments' && canReadPayments ? (
          <section aria-label="Lịch sử thanh toán của khách" className="space-y-2 px-3 pb-3">
            <p className="px-1 text-xs text-slate-500">{paymentCount} phiếu theo bộ lọc · Chỉ các phiếu trả công nợ của khách này.</p>
            <PaymentsLedger farmerProfileId={id} paymentContext="DEBT_REPAYMENT" initialStatus="PAID" revision={historyRevision} onCountChange={setPaymentCount} onSelect={setPaymentId} />
          </section>
        ) : tab === 'rollovers' ? (
          <DebtRolloverHistory farmerProfileId={id} revision={historyRevision} onOpen={setSelectedEntryId} />
        ) : tab === 'followUps' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
              <div><h3 className="text-sm font-semibold text-slate-900">Lịch sử liên hệ nhắc nợ</h3>
                <p className="mt-1 text-xs text-slate-500">Các lần cửa hàng đã gọi điện, gặp hoặc nhắn tin cho khách. SMS tự động được xử lý riêng.</p></div>
              <PermissionAction codes={["DEBT.FOLLOW_UP"]}><button type="button" disabled={noAccount || balance <= 0}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                onClick={() => setModal('followUp')}><MessageSquarePlus size={16} /> Ghi nhận liên hệ</button></PermissionAction>
            </div>
            {!followUps && !followUpsLoading && <button type="button" onClick={() => void loadFollowUps()} className="mx-4 mt-3 w-fit text-sm font-medium text-emerald-700 hover:underline">Thử tải lại</button>}
            <DebtFollowUpList items={followUps?.items ?? null} loading={followUpsLoading} />
            {followUps && followUps.totalCount > 0 && (
              <ServerPagination page={followUpsPage} pageSize={PAGE_SIZE} totalCount={followUps.totalCount} totalPages={followUps.totalPages} unitLabel="lần nhắc" onPageChange={setFollowUpsPage} />
            )}
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold text-left">
                    <th className="py-3 px-4">Thời gian</th>
                    <th className="py-3 px-3">Loại</th>
                    <th className="py-3 px-3">Ghi chú</th>
                    <th className="py-3 px-3 text-right">Phát sinh</th>
                    <th className="py-3 px-4 text-right">Dư nợ sau</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {!ledger ? (
                    <tr><td colSpan={5} className="py-6 text-center text-slate-500">Đang tải...</td></tr>
                  ) : ledger.items.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-slate-500">Chưa có bút toán.</td></tr>
                  ) : (
                    ledger.items.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-4 whitespace-nowrap">{formatDayTime(t.occurredAt)}</td>
                        <td className="py-2.5 px-3">{label(DEBT_TRANSACTION_LABEL, t.transactionType)}</td>
                        <td className="py-2.5 px-3 text-slate-600">{t.note ?? '--'}</td>
                        <td className={`py-2.5 px-3 text-right tabular-nums font-semibold ${t.amountDelta < 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {t.amountDelta > 0 ? '+' : ''}
                          {formatVnd(t.amountDelta)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">{formatVnd(t.balanceAfter)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {ledger && (
              <ServerPagination page={ledgerPage} pageSize={PAGE_SIZE} totalCount={ledger.totalCount} totalPages={ledger.totalPages} unitLabel="bút toán" onPageChange={setLedgerPage} />
            )}
          </>
        )}
      </div>

      </div>
      {['PAYMENTS.RECEIVE_CASH', 'BANK_PAYMENTS.RECORD', 'DEBT.FOLLOW_UP', 'DEBT.MANUAL'].some(has) && (
        <div className="customer-debt-actions flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <PermissionAction codes={["PAYMENTS.RECEIVE_CASH"]}><button
            type="button"
            disabled={noAccount || balance <= 0}
            className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5"
            onClick={() => openReceipt('cash')}
          >
            <Banknote size={16} /> Thu tiền mặt
          </button></PermissionAction>
          <PermissionAction codes={["BANK_PAYMENTS.RECORD"]}><button
            type="button"
            disabled={!pendingReady || noAccount || balance <= 0}
            className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5"
            onClick={() => openReceipt('bank')}
          >
            <Landmark size={16} /> Ghi nhận chuyển khoản
          </button></PermissionAction>
          <PermissionAction codes={["DEBT.FOLLOW_UP"]}><button
            type="button"
            disabled={noAccount || balance <= 0}
            title={overdue ? 'Khách đang quá hạn: ghi lại lần cửa hàng đã nhắc' : 'Ghi lại lần cửa hàng đã nhắc khách'}
            className={`h-9 px-4 rounded-lg text-sm font-medium disabled:opacity-50 flex items-center gap-1.5 ${overdue ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100' : 'border border-slate-200 bg-white hover:bg-slate-50'}`}
            onClick={() => setModal('followUp')}
          >
            <MessageSquarePlus size={16} /> Ghi nhận nhắc nợ
          </button></PermissionAction>
          <PermissionAction codes={["DEBT.MANUAL"]}>
            <button
              type="button"
              disabled={noAccount}
              className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5"
              onClick={() => setModal('manual')}
            >
              <FilePlus2 size={16} /> Ghi nợ thủ công
            </button>
          </PermissionAction>
        </div>
      )}

      {statementOpen && <DebtStatementModal farmerProfileId={id} onClose={() => setStatementOpen(false)} />}
      <DebtEntryModal entryId={selectedEntryId} onClose={() => setSelectedEntryId(null)} onChanged={refreshAll} />
      {paymentId && canReadPayments && <PaymentDetailModal key={paymentId} paymentId={paymentId} onClose={() => setPaymentId(null)} onChanged={refreshAll} />}

      <PermissionAction codes={["DEBT.FOLLOW_UP"]}><DebtFollowUpModal
        open={modal === 'followUp'}
        farmerProfileId={id}
        customerName={name}
        outstanding={balance}
        overdueAmount={account?.overdueAmount ?? 0}
        phoneNumber={customer?.phoneNumber}
        onClose={() => setModal(null)}
        onRecorded={() => {
          setModal(null)
          showToast('Đã ghi nhận lần nhắc nợ', 'success')
          if (tab === 'followUps' && followUpsPage === 1) loadFollowUps()
          else { setFollowUpsPage(1); setTab('followUps') }
        }}
      /></PermissionAction>

      <PermissionAction codes={["PAYMENTS.RECEIVE_CASH"]}><CollectCashModal
        open={modal === 'cash' && account?.farmerProfileId === id}
        expectedVersion={submittedVersion === account?.version ? submittedVersion : undefined}
        farmerProfileId={id}
        customerName={name}
        outstanding={balance}
        openEntries={openEntries}
        onClose={() => setModal(null)}
        onCollected={() => {
          refreshAll()
        }}
      /></PermissionAction>

      {modal === 'bank' && pendingReady && account && <PermissionAction codes={['BANK_PAYMENTS.RECORD']}>
        <BankDebtPaymentModal expectedVersion={submittedVersion === account.version ? account.version : undefined} farmerProfileId={id} customerName={name} outstanding={balance} pending={pending}
          onConflict={message => { setModal(null); showToast(message, 'error'); refreshAll() }}
          onClose={() => setModal(null)} onRecorded={() => { setModal(null); showToast('Đã gửi chuyển khoản chờ chủ cửa hàng xác nhận', 'success'); refreshAll() }} />
      </PermissionAction>}

      {modal === 'manual' && <PermissionAction codes={['DEBT.MANUAL']}>
        <ManualDebtModal farmerProfileId={id} customerName={name} outstanding={balance} availableCredit={customer?.availableCredit}
          seasons={seasons} onClose={() => setModal(null)} onRecorded={() => { setModal(null); showToast('Đã ghi khoản nợ thủ công', 'success'); void refreshAll() }} />
      </PermissionAction>}

    </div>
  )
}
