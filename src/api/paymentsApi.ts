import { financialWrite } from './financialWrite'
import { api, toQuery } from './client'
import type { PaymentResponse, Money, Uuid, RefundResponse, PagedResult } from './types'
import type { PaymentListItem } from './customersApi'

export interface CashPaymentRequest {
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
  search?: string
  page?: number
  pageSize?: number
}

export const paymentsApi = {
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
      `/api/payments${toQuery({
        PaymentContext: q.paymentContext,
        PaymentMethod: q.paymentMethod,
        Status: q.status,
        OrderId: q.orderId,
        FarmerProfileId: q.farmerProfileId,
        FromDate: q.fromDate,
        ToDate: q.toDate,
        Search: q.search,
        Page: q.page,
        PageSize: q.pageSize,
      })}`, { signal },
    ),

  getPayment: (id: Uuid, signal?: AbortSignal) => api<PaymentResponse>(`/api/payments/${encodeURIComponent(id)}`, { signal }),

  /** Operate: records a bank transfer as a PENDING debt repayment; nothing is allocated until confirmed. */
  createBankDebtPayment: (data: BankDebtPaymentRequest) =>
    financialWrite<PaymentResponse>('/api/payments/bank-transfer', { ...data, bankTransactionCode: data.bankTransactionCode?.trim().toUpperCase() }),

  /** Manage: allocates oldest due first; confirming twice returns the same PAID receipt. */
  confirmPayment: (id: Uuid, bankTransactionCode?: string) => api<PaymentResponse>(`/api/payments/${id}/confirm${toQuery({ bankTransactionCode })}`, { method: 'POST' }),

  /** Manage: maps to FAILED; a reason is required. */
  rejectPayment: (id: Uuid, reason: string) =>
    api<PaymentResponse>(`/api/payments/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
}
