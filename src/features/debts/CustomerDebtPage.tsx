import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { debtAmountProblem, dueDateProblem, latestDebtDay, MAX_DEBT_AMOUNT } from '@/utils/debtLimits';
import { useDetailBusy } from '@/hooks/useDetailBusy'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import { useEffect, useState } from 'react';
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi';
import { useParams } from 'react-router-dom';
import { Banknote, Landmark, FilePlus2, MessageSquarePlus } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/context/PermissionContext';
import { ApiError, describeError } from '@/api/client';
import { customersApi, type CustomerResponse } from '@/api/customersApi';
import { debtApi, type DebtAccount, type DebtEntryListItem, type DebtFollowUp, type DebtTransaction, type SeasonRef } from '@/api/debtApi';
import { paymentsApi } from '@/api/paymentsApi';
import type { PagedResult } from '@/api/types';
import PromptModal from '@/components/ui/PromptModal'
import ServerPagination from '@/components/ui/ServerPagination'
import { formatVnd } from '@/utils/money';
import { CUSTOMER_STATUS_LABEL, DEBT_TRANSACTION_LABEL, formatDay, formatDayTime, label, todayVn } from '@/utils/creditLabels';
import DebtEntriesTable from './DebtEntriesTable'
import { usePendingExtensions } from './usePendingExtensions'
import { DebtGroupCards } from './DebtSeasonBits'
import DebtEntryModal from './DebtEntryModal'
import CollectCashModal from './CollectCashModal'
import { DebtFollowUpList, DebtFollowUpModal } from './DebtFollowUps'
import SectionTabs from '@/components/ui/SectionTabs'
import StatusBadge from '@/components/ui/StatusBadge'
import { CustomerDebtSummary } from './DebtSummary'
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
  const [tab, setTab] = useState<Tab>('entries')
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
  const [busy, setBusy] = useState(false)
  useDetailBusy(busy)
  // Bank transfers recorded but not yet confirmed: they have not reduced the balance, so they are easy to record twice.
  const [pending, setPending] = useState<{ count: number; total: number }>({ count: 0, total: 0 })
  const canReadPayments = has('PAYMENTS.READ')

  useEffect(() => {
    if (!has('DEBT.READ_DASHBOARD')) { setCurrentSeason(undefined); return }
    const controller = new AbortController()
    debtApi.getDashboard(controller.signal).then(data => { if (!controller.signal.aborted) setCurrentSeason(data.currentSeason) }).catch(() => { if (!controller.signal.aborted) setCurrentSeason(undefined) })
    return () => controller.abort()
  }, [has])

  // silent = a background reload: keep what is on screen and say nothing if it fails.
  const loadPending = async (silent = false) => {
    if (!canReadPayments) return setPending({ count: 0, total: 0 })
    try {
      let total = 0
      for (let page = 1; ; page++) {
        const result = await paymentsApi.getPayments({ paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'BANK_TRANSFER', status: 'PENDING', farmerProfileId: id, page, pageSize: 100 })
        total += result.items.reduce((sum, payment) => sum + payment.amount, 0)
        if (page >= result.totalPages) { setPending({ count: result.totalCount, total }); break }
      }
    } catch {
      if (!silent) setPending({ count: 0, total: 0 })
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
    cropSeasonsApi.getSeasons({ pageSize: 100 }).then((r) => { if (active) setSeasons(r.items.filter((s) => s.status !== 'CLOSED')) }).catch(() => { if (active) setSeasons([]) })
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
        debtApi.getEntries({ farmerProfileId: id, sortBy: 'DueDate', pageSize: 100 }),
      ])
      setEntries(page)
      setOpenEntries(open.items.filter((e) => e.outstandingAmount > 0 && e.status !== 'CANCELLED'))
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
      loadPending(silent),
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

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true)
    try {
      await action()
      showToast(success, 'success')
      setModal(null)
      refreshAll()
    } catch (err) {
      showToast(errorText(err, 'Thao tác thất bại'), 'error')
    } finally {
      setBusy(false)
    }
  }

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

      </div>

      {pending.count > 0 && (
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
            onClick={() => setModal('cash')}
          >
            <Banknote size={16} /> Thu tiền mặt
          </button></PermissionAction>
          <PermissionAction codes={["BANK_PAYMENTS.RECORD"]}><button
            type="button"
            disabled={noAccount || balance <= 0}
            className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5"
            onClick={() => setModal('bank')}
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

      <DebtEntryModal entryId={selectedEntryId} onClose={() => setSelectedEntryId(null)} onChanged={refreshAll} />
      {paymentId && canReadPayments && <PaymentDetailModal key={paymentId} paymentId={paymentId} onClose={() => setPaymentId(null)} onChanged={refreshAll} />}

      <PermissionAction codes={["DEBT.FOLLOW_UP"]}><DebtFollowUpModal
        open={modal === 'followUp'}
        farmerProfileId={id}
        customerName={name}
        outstanding={balance}
        onClose={() => setModal(null)}
        onRecorded={() => {
          setModal(null)
          showToast('Đã ghi nhận lần nhắc nợ', 'success')
          if (tab === 'followUps' && followUpsPage === 1) loadFollowUps()
          else { setFollowUpsPage(1); setTab('followUps') }
        }}
      /></PermissionAction>

      <PermissionAction codes={["PAYMENTS.RECEIVE_CASH"]}><CollectCashModal
        open={modal === 'cash'}
        farmerProfileId={id}
        customerName={name}
        outstanding={balance}
        openEntries={openEntries}
        onClose={() => setModal(null)}
        onCollected={() => {
          setModal(null)
          refreshAll()
        }}
      /></PermissionAction>

      {modal === 'bank' && (
        <PermissionAction codes={["BANK_PAYMENTS.RECORD"]}><PromptModal
          open
          loading={busy}
          title={`Ghi nhận chuyển khoản — ${name}`}
          description="Khoản trả nợ ở trạng thái Chờ xác nhận; chủ cửa hàng đối soát sao kê rồi xác nhận mới trừ nợ (khoản đến hạn trước được trừ trước)."
          fields={[
            { key: 'amount', label: 'Số tiền (đ)', type: 'money', required: true, min: '1', max: String(MAX_DEBT_AMOUNT), check: (v) => debtAmountProblem(v),
              preview: (v) => Number(v) + pending.total > balance
                ? `${pending.count > 0 ? `Đã có phiếu chờ xác nhận ${formatVnd(pending.total)}. Cộng khoản này sẽ` : 'Khoản này'} lớn hơn dư nợ ${formatVnd(balance)}. Kiểm tra tránh ghi trùng; chủ cửa hàng không xác nhận được phần vượt.`
                : pending.count > 0 ? `Đang có ${pending.count} phiếu chờ xác nhận (${formatVnd(pending.total)}). Chắc chắn đây không phải cùng một lần chuyển.` : null },
            { key: 'paymentDate', label: 'Ngày chuyển', type: 'date' },
            { key: 'bankTransactionCode', label: 'Mã giao dịch ngân hàng (duy nhất)', required: true },
            { key: 'reference', label: 'Nội dung chuyển khoản' },
            { key: 'note', label: 'Ghi chú', type: 'textarea' },
          ]}
          initialValues={{ paymentDate: todayVn() }}
          submitLabel="Ghi nhận"
          onClose={() => setModal(null)}
          onSubmit={(v) =>
            run(
              () =>
                paymentsApi.createBankDebtPayment({
                  farmerProfileId: id,
                  amount: Number(v.amount),
                  paymentDate: v.paymentDate || null,
                  reference: v.reference.trim() || null,
                  bankTransactionCode: v.bankTransactionCode.trim(),
                  note: v.note.trim() || null,
                }),
              'Đã ghi nhận chuyển khoản, chờ chủ cửa hàng xác nhận',
            )
          }
        /></PermissionAction>
      )}

      {modal === 'manual' && (
        <PermissionAction codes={["DEBT.MANUAL"]}><PromptModal
          open
          loading={busy}
          title={`Ghi nợ thủ công — ${name}`}
          description="Cách duy nhất để tăng nợ bằng tay (ví dụ nợ cũ chuyển sang hệ thống). Được ghi vào nhật ký."
          fields={[
            { key: 'amount', label: 'Số tiền (đ)', type: 'money', required: true, min: '1', max: String(MAX_DEBT_AMOUNT), check: (v) => debtAmountProblem(v),
              preview: (v) => customer && Number(v) > customer.availableCredit ? `Vượt hạn mức mua chịu còn lại (${formatVnd(customer.availableCredit)}). Vẫn ghi được, nhưng dư nợ sẽ vượt hạn mức.` : null },
            { key: 'cropSeasonId', label: 'Vụ mùa (không bắt buộc)', type: 'select', options: seasons.map((s) => ({ value: s.id, label: `${s.name} — hạn trả ${formatDay(s.paymentDueDate)}` })), hint: 'Chọn vụ thì khoản nợ thuộc vụ đó và có thể bỏ trống hạn trả (lấy hạn của vụ).' },
            { key: 'dueDate', label: 'Hạn trả', type: 'date', min: todayVn(), max: latestDebtDay(), check: dueDateProblem, hint: 'Bắt buộc nếu không chọn vụ.' },
            { key: 'reason', label: 'Lý do', type: 'textarea', required: true },
          ]}
          submitLabel="Ghi nợ"
          onClose={() => setModal(null)}
          onSubmit={(v) => {
            if (!v.cropSeasonId && !v.dueDate) return showToast('Chọn vụ mùa hoặc nhập hạn trả.', 'error')
            return run(() => debtApi.createManualEntry(id, { amount: Number(v.amount), reason: v.reason.trim(), ...(v.cropSeasonId ? { cropSeasonId: v.cropSeasonId } : {}), ...(v.dueDate ? { dueDate: v.dueDate } : {}) }), 'Đã ghi khoản nợ thủ công')
          }}
        /></PermissionAction>
      )}
    </div>
  )
}
