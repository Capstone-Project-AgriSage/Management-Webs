import { financialWrite } from './financialWrite'
import { api, toQuery } from './client'
import type { PaymentResponse, Money, Uuid, RefundResponse, PagedResult } from './types'
import type { PaymentListItem } from './customersApi'

export interface CashPaymentRequest {
  expectedVersion?: number
  paymentContext: 'ORDER_PAYMENT' | 'DEBT_REPAYMENT'
  amount: Money
  /** ORDER_PAYMENT only. */
  orderId?: Uuid | null
  /** DEBT_REPAYMENT only: the payer. */
  farmerProfileId?: Uuid | null
  /** DEBT_REPAYMENT: explicit entries; null = oldest due date first. */
  debtAllocations?: { debtEntryId: Uuid; amount: Money }[] | null
  note?: string
}

export interface BankDebtPaymentRequest {
  expectedVersion: number
  proofFileUrl?: string | null;
  farmerProfileId: Uuid
  amount: Money
  /** yyyy-MM-dd */
  paymentDate?: string | null
  note?: string | null
  reference?: string | null
  bankTransactionCode?: string | null
}

export interface OrderPaymentsSummary {
  canCollectExchangeDifference?: boolean
  orderId: Uuid
  orderTotal: Money
  paidAmount: Money
  availablePrepayment: Money
  consumedPrepayment: Money
  remainingToPay: Money
  payments: PaymentListItem[]
  refunds: RefundResponse[]
}

export interface PayOsPaymentRequest {
  paymentContext: 'ORDER_PAYMENT' | 'DEBT_REPAYMENT'
  orderId?: Uuid | null
  amount?: Money | null
  farmerProfileId?: Uuid | null
}
export interface PayOsPaymentResponse {
  paymentId: Uuid
  paymentNumber: string
  amount: Money
  checkoutUrl: string
  qrCode: string | null
  providerOrderCode: number
  expiresAt: string | null
  status: string
}

export interface PaymentListQuery {
  paymentContext?: 'ORDER_PAYMENT' | 'DEBT_REPAYMENT'
  paymentMethod?: string
  status?: string
  orderId?: string
  farmerProfileId?: string
  fromDate?: string
  toDate?: string
  /** By the day the money was confirmed (the debt dashboard counts collections that way). */
  confirmedFrom?: string
  confirmedTo?: string
  search?: string
  page?: number
  pageSize?: number
}

/** Count and amount of every payment the filters select, not only the page shown. */
export interface PaymentListSummary { count: number; amount: number }

const paymentQuery = (q: PaymentListQuery) => ({
  PaymentContext: q.paymentContext,
  PaymentMethod: q.paymentMethod,
  Status: q.status,
  OrderId: q.orderId,
  FarmerProfileId: q.farmerProfileId,
  FromDate: q.fromDate,
  ToDate: q.toDate,
  ConfirmedFrom: q.confirmedFrom,
  ConfirmedTo: q.confirmedTo,
  Search: q.search,
})

export interface DebtReversalPreview {
  paymentId: string
  accountVersion: number
  before: number
  after: number
  lines: { entryNumber: string; principal: number; interest: number; overdueInterest: number }[]
  blockedReason: string | null
}

export const paymentsApi = {
  previewReversal: (id: Uuid) => api<DebtReversalPreview>('/api/payments/' + id + '/debt-reversal-preview'),
  reverseReceipt: (id: Uuid, reason: string, accountVersion: number) =>
    financialWrite<PaymentResponse>('/api/payments/' + id + '/debt-reversals', { reason, accountVersion }),
  uploadBankProof: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return api<{ url: string }>('/api/files/delivery-proofs', { method: 'POST', body })
  },
  createPayOsPayment: (body: PayOsPaymentRequest) => api<PayOsPaymentResponse>('/api/payments/payos', { method: 'POST', body: JSON.stringify(body) }),
  syncPayment: (id: Uuid) => api<PaymentResponse>(`/api/payments/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
  cancelPayment: (id: Uuid, reason?: string) => api<PaymentResponse>(`/api/payments/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason?.trim() || null }) }),
  /** Staff-recorded cash (FLOW_1); also debt repayments at the counter (FLOW_3 §7). */
  createCashPayment: (data: CashPaymentRequest) => {
    return financialWrite<PaymentResponse>('/api/payments/cash', data)
  },

  getOrderPayments: (orderId: Uuid, signal?: AbortSignal) => {
    return api<OrderPaymentsSummary>(`/api/orders/${orderId}/payments`, { signal })
  },

  getPayments: (q: PaymentListQuery = {}, signal?: AbortSignal) =>
    api<PagedResult<PaymentListItem>>(
      `/api/payments${toQuery({ ...paymentQuery(q), Page: q.page, PageSize: q.pageSize })}`, { signal },
    ),
  getPaymentsSummary: (q: PaymentListQuery = {}, signal?: AbortSignal) =>
    api<PaymentListSummary>(`/api/payments/summary${toQuery(paymentQuery(q))}`, { signal }),

  getPayment: (id: Uuid, signal?: AbortSignal) => api<PaymentResponse>(`/api/payments/${encodeURIComponent(id)}`, { signal }),

  /** Operate: records a bank transfer as a PENDING debt repayment; nothing is allocated until confirmed. */
  createBankDebtPayment: (data: BankDebtPaymentRequest) =>
    financialWrite<PaymentResponse>('/api/payments/bank-transfer', { ...data, bankTransactionCode: data.bankTransactionCode?.trim().toUpperCase() }),

  /** Manage: allocates oldest due first; confirming twice returns the same PAID receipt. */
  confirmPayment: (id: Uuid, bankTransactionCode?: string, expectedVersion?: number) => api<PaymentResponse>(`/api/payments/${id}/confirm${toQuery({ bankTransactionCode, expectedVersion })}`, { method: 'POST' }),

  /** Manage: maps to FAILED; a reason is required. */
  rejectPayment: (id: Uuid, reason: string) =>
    api<PaymentResponse>(`/api/payments/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
}
