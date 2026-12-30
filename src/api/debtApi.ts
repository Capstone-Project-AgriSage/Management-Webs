import { financialWrite } from './financialWrite'
import { api, toQuery } from './client'
import type { PagedResult } from './types'
import type { CustomerReference, PaymentListItem } from './customersApi'

// FLOW_3 §6–§7 — debt ledger and actions. Money only enters through payments (paymentsApi), decision B-D6.
// Debt by crop season (FE_GUIDE_FLOW_3 §4.3, §10): every entry has an origin season (never changes) and a collection
// season (changes when the entry is rolled over). Reports read the origin season, collecting screens the other one.

export type DueState = 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE'
export type DueRule = 'SEASON' | 'CAPPED' | 'TERM_DAYS' | 'MANUAL' | 'NONE'
export interface SeasonRef { id: string; code: string; name: string }

/** Season, due date and state of a group of entries collected together (customer debt page, farmer debt). */
export interface DebtCollectionGroup {
  collectionSeason: SeasonRef | null
  dueDate: string
  outstandingAmount: number
  entryCount: number
  dueState: DueState
}

/** Season fields every staff-facing entry now carries. */
export interface DebtEntrySeasonFields {
  originSeason: SeasonRef | null
  collectionSeason: SeasonRef | null
  /** The due date when the entry was created; total extension time counts from it. */
  originalDueDate: string
  rolloverCount: number
  isRolledOver: boolean
  /** null once the entry is fully paid. */
  dueState: DueState | null
  /** Owner decides: still owed, not disputed, and past the N5 milestone or rolled over often enough. */
  needsDecision: boolean
}

export interface DebtAccountListItem {
  principalOutstanding?: number
  interestOutstanding?: number
  overdueInterestOutstanding?: number
  customerCode?: string | null
  id: string
  farmerProfileId: string
  fullName: string | null
  phoneNumber: string | null
  customerGroup: CustomerReference | null
  currentBalance: number
  overdueAmount: number
  oldestDueDate: string | null
}

export interface DebtAccount {
  capacity?: { usedCredit: number; purchasableCredit: number; blockReason?: string | null }
  id: string
  farmerProfileId: string
  status: string
  currentBalance: number
  overdueAmount: number
  openEntryCount: number
  oldestDueDate: string | null
  lastTransactionAt: string | null
  version: number
  /** Open debt grouped by (collection season, due date). A null season means the due date follows the credit tier. */
  groups?: DebtCollectionGroup[]
}

export type DebtEntryStatus = 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'DISPUTED' | 'ADJUSTED' | 'CANCELLED' | string

export interface DebtPrepayPreview {
  entryId: string
  amount: number
  toInterest: number
  toPrincipal: number
  upcomingInterestBefore: number
  upcomingInterestAfter: number
  interestSaved: number
}

/** Interest and plan of a debt. The three outstanding parts add up to outstandingAmount. planType null: no interest. */
export interface DebtInterestInfo {
  planType: 'END_OF_MONTH' | 'INSTALLMENTS' | 'SEASON_END' | null
  installmentNumber: number
  installmentCount: number
  principalOutstanding: number
  interestOutstanding: number
  overdueInterestOutstanding: number
  /** All interest added so far, paid or not. */
  interestAmount: number
  overdueInterestAmount: number
  /** Not owed yet: what this payment still gets by its due date when paid on time. */
  upcomingInterest?: number
}

export interface DebtEntryListItem extends DebtEntrySeasonFields {
  interest?: DebtInterestInfo | null
  id: string
  entryNumber: string
  farmerProfileId: string
  fullName: string | null
  phoneNumber: string | null
  sourceType: 'DELIVERY' | 'PICKUP' | 'MANUAL_ADJUSTMENT' | string
  orderNumber: string | null
  originalAmount: number
  totalPaid: number
  /** Returns, reductions and write-offs: originalAmount + interest = totalPaid + reducedAmount + outstandingAmount (absent on an older server). */
  reducedAmount?: number
  outstandingAmount: number
  dueDate: string
  isOverdue: boolean
  overdueDays: number
  status: DebtEntryStatus
  createdAt: string
  /** F3.23: the customer's latest reminder (staff lists only; null on the Farmer's own list or an older server). */
  lastFollowUp?: DebtFollowUpSummary | null
}

export type DebtReasonCode = 'MAT_MUA' | 'THIEN_TAI' | 'KHO_KHAN' | 'TRI_AN' | 'SAI_SOT' | 'KHONG_THU_HOI' | 'KHAC'

/** Rollover accepts only the four hardship codes; the other three are for reduce, write-off and due-date changes. */
export type RolloverReasonCode = 'MAT_MUA' | 'THIEN_TAI' | 'KHO_KHAN' | 'KHAC'

export interface DebtExtensionQuote {
  asOf: string
  oldDueDate: string
  newDueDate: string
  outstanding: number
  accruedInterest: number
  upcomingBefore: number
  upcomingAfter: number
  changedCount: number
  chargeInterest: boolean
  targetCropSeasonId?: string | null
}

export interface RolloverRequest {
  chargeInterest: boolean
  review: DebtExtensionQuote
  reasonCode: RolloverReasonCode
  /** Required. */
  note: string
  /** Omit to let the server pick the next open season whose due date is later than the entry's. */
  targetCropSeasonId?: string
  /** Owner only: go past the policy's total extension limit. */
  overrideExtensionLimit?: boolean
}

export interface DebtAction {
  id: string
  actionType: 'DISPUTE' | 'KEEP' | 'CHANGE_DUE_DATE' | 'ADJUST' | 'CANCEL' | string
  reason: string | null
  adjustmentAmount: number | null
  oldDueDate: string | null
  newDueDate: string | null
  createdBy: string
  createdAt: string
  /** null on actions taken before the policy existed (isPrePolicy). */
  reasonCode?: DebtReasonCode | null
  isPrePolicy?: boolean
  oldCropSeasonId?: string | null
  newCropSeasonId?: string | null
  actorName?: string | null
  actorRole?: string | null
}

export interface DebtStatementBalance { principal: number; interest: number; overdueInterest: number; total: number }
export type DebtStatementKind = 'PURCHASE' | 'MANUAL_DEBT' | 'INTEREST' | 'OVERDUE_INTEREST' | 'PAYMENT' | 'RETURN' | 'REDUCTION'
/** Opening balance, movements and closing balance of one customer over a period (F3.25). */
export interface DebtStatement {
  farmerProfileId: string
  fromDate: string
  toDate: string
  generatedAt: string
  store: { name: string; phoneNumber: string | null; address: string | null }
  customer: { name: string; phoneNumber: string | null; address: string | null }
  opening: DebtStatementBalance
  lines: { date: string; kind: DebtStatementKind; reference: string | null; detail: string | null; increase: number; decrease: number; balance: number }[]
  totals: { purchases: number; interest: number; overdueInterest: number; payments: number; returns: number; reductions: number }
  closing: DebtStatementBalance
  openEntries: { debtEntryId: string; entryNumber: string; orderNumber: string | null; incurredOn: string; dueDate: string; overdueDays: number; principal: number; interest: number; overdueInterest: number; total: number }[]
  overdueAmount: number
}

export interface DebtTransaction {
  id: string
  debtEntryId: string | null
  transactionType: 'CREDIT_SALE' | 'PAYMENT' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'RETURN' | string
  amountDelta: number
  balanceBefore: number
  balanceAfter: number
  occurredAt: string
  status: string
  paymentAllocationId: string | null
  salesReturnId: string | null
  debtEntryActionId: string | null
  note: string | null
  createdBy: string | null
}

export interface DebtEntry extends DebtEntrySeasonFields {
  manualMonthlyInterestRate?: number | null
  interestStartsOn?: string | null
  incurredOn?: string | null
  isOpeningDebt?: boolean
  proofFileUrl?: string | null
  interest?: DebtInterestInfo | null
  id: string
  entryNumber: string
  sourceType: string
  orderId: string | null
  orderNumber: string | null
  deliveryId: string | null
  fulfillmentValue: number
  prepaymentAppliedAmount: number
  originalAmount: number
  totalPaid: number
  /** Returns, reductions and write-offs (absent on an older server). */
  reducedAmount?: number
  outstandingAmount: number
  dueDate: string
  isOverdue: boolean
  overdueDays: number
  status: DebtEntryStatus
  customer: { id: string; fullName: string | null; phoneNumber: string | null; creditLimit: number; currentOutstandingDebt: number; reservedCredit: number; availableCredit: number } | null
  order: { id: string; orderNumber: string; items?: { id: string; productName: string; packagingName: string; quantity: number; lineTotalAmount: number }[] } | null
  actions: DebtAction[]
  transactions: DebtTransaction[]
  payments: { id: string; paymentNumber: string; paymentMethod: string; amount: number; status: string; confirmedAt: string | null; initiatedAt: string }[]
  createdAt: string
}

export interface AllocationPreview {
  accountVersion: number
  principalBefore: number
  interestBefore: number
  overdueInterestBefore: number
  toOverdueInterest: number
  toPrincipal?: number
  toInterest?: number
  interestSaved?: number
  amount: number
  allocations: { debtEntryId: string; entryNumber: string; dueDate: string; outstandingAmount: number; allocatedAmount: number }[]
  unallocatedAmount: number
}

// F3.23 (FLOW_3 §8j): reminders the store made outside the system, logged afterwards. Internal: never on the Farmer apps.
export type DebtFollowUpChannel = 'PHONE_CALL' | 'VISIT' | 'AT_STORE' | 'MESSAGE' | 'OTHER'
export type DebtFollowUpOutcome = 'PROMISED' | 'ASKED_MORE_TIME' | 'NO_ANSWER' | 'REFUSED' | 'OTHER'
/** Derived by the server from the payments since the contact; only a label. KEPT = paid by the promised day, LATE = paid
 * after it, CLEARED = nothing owed any more without that payment (return, reduction, write-off). */
export type DebtPromiseStatus = 'WAITING' | 'KEPT' | 'LATE' | 'CLEARED' | 'BROKEN'
export interface DebtFollowUp {
  id: string
  contactedAt: string
  channel: DebtFollowUpChannel
  outcome: DebtFollowUpOutcome
  note: string | null
  promisedDate: string | null
  promisedAmount: number | null
  promiseStatus: DebtPromiseStatus | null
  paidSinceContact: number
  /** The customer's balance and overdue amount when the reminder was recorded. */
  outstandingAmount: number
  overdueAmount: number
  createdBy: { id: string; name: string | null; role: string | null }
  createdAt: string
  /** A later reminder of the same customer exists: this one is no longer the latest word (absent on an older server). */
  hasLaterContact?: boolean
}
export interface DebtFollowUpSummary {
  contactedAt: string
  channel: DebtFollowUpChannel
  outcome: DebtFollowUpOutcome
  promisedDate: string | null
  promiseStatus: DebtPromiseStatus | null
  byName: string | null
}
export interface DebtFollowUpRequest {
  channel: DebtFollowUpChannel
  outcome: DebtFollowUpOutcome
  note?: string | null
  /** ISO time of the contact; up to 30 days back, never ahead. */
  contactedAt?: string | null
  promisedDate?: string | null
  promisedAmount?: number | null
}
export interface DebtFollowUpDashboard { windowDays: number; overdueCustomerCount: number; notContactedCount: number; brokenPromiseCount: number; duePromises?: { farmerProfileId: string; fullName: string | null; phoneNumber: string | null; promisedDate: string; promisedAmount: number; currentBalance: number }[] }

export interface DebtDashboard {
  asOf?: string
  seasonBalances?: { seasonId: string | null; name: string; dueDate: string | null; entryCount: number; amount: number; overdue: number }[]
  /** The parts of totalOutstandingDebt. */
  principalOutstanding?: number
  interestOutstanding?: number
  overdueInterestOutstanding?: number
  totalOutstandingDebt: number
  totalOverdueDebt: number
  collectedToday: number
  collectedThisMonth: number
  customersWithDebt: number
  customersWithOverdueDebt: number
  topDebtors: DebtAccountListItem[]
  recentDebtPayments: PaymentListItem[]
  overdueDebts: DebtEntryListItem[]
  /** Season dashboard additions; absent on a server that predates them. */
  currentSeason?: SeasonRef | null
  currentSeasonOutstanding?: number
  dueSoonAmount?: number
  dueTodayAmount?: number
  dueTodayCount?: number
  needsDecisionCount?: number
  needsDecision?: DebtEntryListItem[]
  creditLimitAlertCount?: number
  creditLimitAlerts?: CreditLimitAlert[]
  /** F3.23: overdue customers, those not reminded within windowDays, broken promises; absent on an older server. */
  followUp?: DebtFollowUpDashboard | null
}

export interface CreditLimitAlert {
  farmerProfileId: string
  fullName: string
  phoneNumber: string | null
  creditLimit: number
  usedCredit: number
  availableCredit: number
  state: 'NEAR_LIMIT' | 'AT_LIMIT'
}

export type DebtEntrySortBy = 'CreatedAt' | 'DueDate' | 'OutstandingAmount' | 'DaysOverdue'

export interface DebtEntryQuery {
  planType?: string
  customerGroupId?: string
  farmerProfileId?: string
  orderId?: string
  status?: string
  search?: string
  overdueOnly?: boolean
  originSeasonId?: string
  collectionSeasonId?: string
  dueState?: DueState
  extendedOnly?: boolean
  rolledOverOnly?: boolean
  needsDecision?: boolean
  /** Only entries with money still owed. */
  hasOutstanding?: boolean
  /** Only entries collected outside any season ("Ngoài vụ mùa"); not with collectionSeasonId. */
  withoutCollectionSeason?: boolean
  dueFrom?: string
  dueTo?: string
  sortBy?: DebtEntrySortBy
  descending?: boolean
  page?: number
  pageSize?: number
}

export type DebtAccountQuery = { sortBy?: 'DueDate' | 'OutstandingAmount'; descending?: boolean; customerGroupId?: string; search?: string; hasOutstanding?: boolean; overdueOnly?: boolean; page?: number; pageSize?: number }

/** Totals of every entry the filters select (paging ignored): originalAmount = totalPaid + reducedAmount + outstandingAmount. */
export interface DebtEntryListSummary {
  count: number
  originalAmount: number
  totalPaid: number
  reducedAmount: number
  outstandingAmount: number
  overdueAmount: number
  interestAmount?: number
  overdueInterestAmount?: number
  principalOutstanding?: number
  interestOutstanding?: number
  overdueInterestOutstanding?: number
}

export interface DebtAccountListSummary { count: number; currentBalance: number; overdueAmount: number }

const entryQuery = (q: DebtEntryQuery) => ({
  PlanType: q.planType,
  CustomerGroupId: q.customerGroupId,
  FarmerProfileId: q.farmerProfileId,
  OrderId: q.orderId,
  Status: q.status,
  Search: q.search,
  OverdueOnly: q.overdueOnly,
  OriginSeasonId: q.originSeasonId,
  CollectionSeasonId: q.collectionSeasonId,
  DueState: q.dueState,
  ExtendedOnly: q.extendedOnly,
  RolledOverOnly: q.rolledOverOnly,
  NeedsDecision: q.needsDecision,
  HasOutstanding: q.hasOutstanding,
  WithoutCollectionSeason: q.withoutCollectionSeason,
  DueFrom: q.dueFrom,
  DueTo: q.dueTo,
})
const accountQuery = (q: DebtAccountQuery) => ({ SortBy: q.sortBy, Descending: q.descending, CustomerGroupId: q.customerGroupId, Search: q.search, HasOutstanding: q.hasOutstanding, OverdueOnly: q.overdueOnly })

/** A farmer's request to extend one debt entry. Answering yes is the rollover (or a new due date) itself; no is rejectExtension. */
export interface DebtExtensionRequest {
  id: string
  debtEntryId: string
  entryNumber: string
  farmerProfileId: string
  farmerName: string
  outstandingAmount: number
  dueDate: string
  reasonCode: string
  note: string
  /** CLOSED: nothing was owed any more (paid, returned, reduced or written off), so the request closed by itself. */
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CLOSED'
  requestedAt: string
  decidedAt: string | null
  decisionNote: string | null
}

const entry = (id: string) => `/api/debt-entries/${id}`
const post = <T>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })

export const debtApi = {
  getPromises: (view: string, page: number, pageSize: number, search?: string) =>
    api<{ items: (Pick<DebtAccountListItem, 'farmerProfileId' | 'fullName' | 'phoneNumber' | 'currentBalance' | 'overdueAmount'> & { lastFollowUp: DebtFollowUpSummary; paidSinceContact?: number; remainingPromise?: number })[]
      totalCount: number; currentBalance: number; overdueAmount: number }>(
      `/api/debt-accounts/promises${toQuery({ view, page, pageSize, search })}`),

  getDebtAccounts: (q: DebtAccountQuery = {}) =>
    api<PagedResult<DebtAccountListItem>>(`/api/debt-accounts${toQuery({ ...accountQuery(q), Page: q.page, PageSize: q.pageSize })}`),
  /** Totals of the whole filtered customer list ("Tổng theo bộ lọc"). */
  getDebtAccountsSummary: (q: DebtAccountQuery = {}) =>
    api<DebtAccountListSummary>(`/api/debt-accounts/summary${toQuery(accountQuery(q))}`),

  getCustomerDebt: (farmerProfileId: string) => api<DebtAccount>(`/api/customers/${farmerProfileId}/debt`),

  getTransactions: (farmerProfileId: string, q: { fromDate?: string; toDate?: string; page?: number; pageSize?: number } = {}) =>
    api<PagedResult<DebtTransaction>>(
      `/api/customers/${farmerProfileId}/debt/transactions${toQuery({ FromDate: q.fromDate, ToDate: q.toDate, Page: q.page, PageSize: q.pageSize })}`,
    ),

  getStatement: (farmerProfileId: string, fromDate: string, toDate: string, signal?: AbortSignal) =>
    api<DebtStatement>(`/api/customers/${farmerProfileId}/debt/statement${toQuery({ FromDate: fromDate, ToDate: toDate })}`, { signal }),

  getEntries: (q: DebtEntryQuery = {}) =>
    api<PagedResult<DebtEntryListItem>>(
      `/api/debt-entries${toQuery({ ...entryQuery(q), SortBy: q.sortBy, Descending: q.descending, Page: q.page, PageSize: q.pageSize })}`,
    ),
  /** Manual collection must include debts beyond the first server page. */
  getOpenEntries: async (farmerProfileId: string): Promise<DebtEntryListItem[]> => {
    const entries = new Map<string, DebtEntryListItem>()
    for (let page = 1; ; page++) {
      const result = await debtApi.getEntries({ farmerProfileId, sortBy: 'DueDate', pageSize: 100, page })
      for (const entry of result.items) {
        if (entry.outstandingAmount > 0 && entry.status !== 'CANCELLED') entries.set(entry.id, entry)
      }
      if (page >= result.totalPages) return [...entries.values()]
      if (result.items.length === 0) throw new Error('Không tải đủ danh sách khoản nợ. Vui lòng thử lại.')
    }
  },
  /** Totals of the whole filtered entry list ("Tổng theo bộ lọc"). */
  getEntriesSummary: (q: DebtEntryQuery = {}) =>
    api<DebtEntryListSummary>(`/api/debt-entries/summary${toQuery(entryQuery(q))}`),

  getEntry: (id: string) => api<DebtEntry>(entry(id)),
  getEntryPayments: (id: string) => api<PaymentListItem[]>(`${entry(id)}/payments`),
  getEntryLedger: (id: string) => api<DebtTransaction[]>(`${entry(id)}/ledger`),

  /** Oldest due date first (rule 27) — preview before collecting cash. */
  prepayPreview: (id: string, amount: number) =>
    api<{ toPrincipal: number; toInterest: number; remainingPrincipal: number; remainingInterest: number;
      remainingTotal: number; upcomingInterestAfter: number; interestSaved: number }>(
      `${entry(id)}/prepay-preview${toQuery({ amount })}`),
  getAllocationPreview: (farmerProfileId: string, amount: number, allocations?: { debtEntryId: string; amount: number }[]) => {
    const params = new URLSearchParams({ amount: String(amount) })
    for (const part of allocations ?? []) {
      params.append('entryIds', part.debtEntryId)
      params.append('parts', String(part.amount))
    }
    return api<AllocationPreview>(`/api/customers/${farmerProfileId}/debt/allocation-preview?${params}`)
  },

  /** Operate: DISPUTE does not block payments; KEEP / ADJUST / CANCEL resolve it. */
  dispute: (id: string, reason: string) => post<DebtEntry>(`${entry(id)}/dispute`, { reason }),
  keep: (id: string, reason: string) => post<DebtEntry>(`${entry(id)}/keep`, { reason }),
  /** The new date cannot be in the past. */
  /** reasonCode is required (one of the 7 codes), as for adjust and cancel. */
  previewExtension: (id: string, data: { newDueDate?: string; months?: number; chargeInterest: boolean; rollover?: boolean; targetCropSeasonId?: string }) =>
    post<DebtExtensionQuote>(`${entry(id)}/extension-preview`, data),
  changeDueDate: (id: string, newDueDate: string, reason: string, reasonCode: DebtReasonCode, review: DebtExtensionQuote) =>
    post<DebtEntry>(`${entry(id)}/change-due-date`, { newDueDate, reason, reasonCode, chargeInterest: review.chargeInterest, review }),
  /** Staff once (DEBT.ROLLOVER), the owner without limit. 403 = staff out of rollovers, 422 = rule broken (e.g. total extension). */
  rollover: (id: string, data: RolloverRequest) => post<DebtEntry>(`${entry(id)}/rollover`, data),

  /** DEBT.READ: requests to extend a debt, newest first (at most 200). */
  getExtensionRequests: (params: { status?: 'PENDING' | 'APPROVED' | 'REJECTED'; debtEntryId?: string } = {}) =>
    api<DebtExtensionRequest[]>(`/api/debt/extension-requests${toQuery(params)}`),
  /** DEBT.ROLLOVER: says no to a request; the note is the reason the farmer reads. */
  rejectExtension: (requestId: string, note: string) =>
    post<DebtExtensionRequest>(`/api/debt/extension-requests/${requestId}/reject`, { note }),

  /** Manage: amount > 0 is the amount to REDUCE (≤ outstanding). */
  adjust: (id: string, amount: number, reason: string, reasonCode: DebtReasonCode) =>
    financialWrite<DebtEntry>(`${entry(id)}/adjust`, { amount, reason, reasonCode }),
  /** Owner: takes off interest only, at most the interest and late interest still owed (422 MORE_THAN_INTEREST). */
  waiveInterest: (id: string, amount: number, reason: string, reasonCode: DebtReasonCode) =>
    financialWrite<DebtEntry>(`${entry(id)}/waive-interest`, { amount, reason, reasonCode }),
  /** Owner: moves every unpaid payment of an instalment purchase 1–3 months later; hardship reason codes only.
   * chargeInterest false = no monthly interest for the added months. */
  reschedule: (id: string, data: { months: number; chargeInterest: boolean; reason: string; reasonCode: DebtReasonCode; review: DebtExtensionQuote }) =>
    financialWrite<DebtEntry>(`${entry(id)}/reschedule`, data),
  /** What paying `amount` on this debt today does: interest first, then principal, and the upcoming interest it saves. */
  getPrepayPreview: (id: string, amount: number) => api<DebtPrepayPreview>(`${entry(id)}/prepay-preview${toQuery({ amount })}`),
  /** Manage: writes off the full outstanding. */
  cancel: (id: string, reason: string, reasonCode: DebtReasonCode) => post<DebtEntry>(`${entry(id)}/cancel`, { reason, reasonCode }),
  /** Manage: the only way to increase receivable by hand. */
  /** With cropSeasonId the debt belongs to that season and dueDate may be left out (it takes the season's due date); without a season dueDate is required. */
  uploadManualProof: (file: File) => {
    const body = new FormData(); body.append('file', file)
    return api<{ url: string }>('/api/files/delivery-proofs', { method: 'POST', body })
  },
  createManualEntry: (farmerProfileId: string, data: { amount: number; dueDate?: string; reason: string; cropSeasonId?: string; incurredOn: string; isOpeningDebt: boolean; proofFileUrl?: string; chargeInterest: boolean; interestStartsOn?: string; monthlyInterestRate: number; expectedBalance: number }) =>
    financialWrite<DebtEntry>(`/api/customers/${farmerProfileId}/debt/manual-entries`, data),

  /** Manage. */
  getDashboard: (signal?: AbortSignal) => api<DebtDashboard>('/api/debt-entries/dashboard', { signal }),

  /** F3.23, DEBT.READ: reminders made outside the system, latest contact first. */
  getFollowUps: (farmerProfileId: string, params: { page?: number; pageSize?: number } = {}) =>
    api<PagedResult<DebtFollowUp>>(`/api/customers/${farmerProfileId}/debt/follow-ups${toQuery(params)}`),
  /** F3.23, DEBT.FOLLOW_UP: only logs; sends nothing and changes no debt. */
  recordFollowUp: (farmerProfileId: string, data: DebtFollowUpRequest) =>
    post<DebtFollowUp>(`/api/customers/${farmerProfileId}/debt/follow-ups`, data),
}
