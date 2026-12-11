import { api } from './client'
import { mergePagedLists } from '@/utils/mergePagedLists'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import { buildQuery } from './stockApi'
import type { Paged, Uuid } from './types'
import type { RequestCache } from '@/utils/requestCache'

/** Refunds of a sales return and of a cancelled order (flow L4, F4.5). Every refund route needs Manage; there is no automatic payOS refund. */

export type RefundStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
export type RefundMethod = 'CASH' | 'BANK_TRANSFER' | 'OTHER_EXTERNAL' | 'EXCHANGE_CREDIT'

export interface Refund {
  id: Uuid
  refundNumber: string
  /** SALES_RETURN or ORDER. */
  source: string
  salesReturnId: Uuid | null
  orderId: Uuid | null
  originalPaymentId: Uuid | null
  refundMethod: RefundMethod
  amount: number
  status: RefundStatus
  externalReference: string | null
  proofFileUrl: string | null
  requestedBy: Uuid
  requestedAt: string
  completedBy: Uuid | null
  completedAt: string | null
  cancelledBy: Uuid | null
  cancelledAt: string | null
  cancelReason: string | null
  note: string | null
}

export interface RefundRequestInput {
  refundMethod: RefundMethod
  amount: number
  originalPaymentId?: Uuid | null
  externalReference?: string | null
  note?: string | null
}

export interface RefundCompleteInput {
  externalReference?: string | null
  proofFileUrl?: string | null
  note?: string | null
}
export interface ReturnRefundPayment {
  paymentId: string; paymentNumber: string; paymentMethod: string; availableAmount: number; refundMethod: RefundMethod
}

export interface ProofUpload {
  url: string
  storageKey: string
  sizeBytes: number
}

export interface CancelledOrderRow {
  id: Uuid
  orderNumber: string
  status: string
  customerName: string
  totalAmount: number
  createdAt: string
}

export const refundsApi = {
  returnPayments: (returnId: Uuid) => api<ReturnRefundPayment[]>(`/api/returns/${returnId}/refund-payments`),
  /** An image (jpg, png, webp, up to 5 MB) of the bank transfer or the signed receipt; its url goes into `proofFileUrl`. */
  uploadProof: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api<ProofUpload>('/api/files/delivery-proofs', { method: 'POST', body: form })
  },

  /** The newest cancelled and partly cancelled orders: the ones that can have refunds to pay back. */
  getCancelledOrders: (page: number, search?: string, status?: 'CANCELLED' | 'PARTIALLY_CANCELLED', options: { signal?: AbortSignal; cache?: RequestCache } = {}) =>
    mergePagedLists<CancelledOrderRow>(
      (status ? [status] : ['CANCELLED', 'PARTIALLY_CANCELLED']).map(status => sourcePage => {
        const path = `/api/orders${buildQuery({ status, search, page: sourcePage, pageSize: LIST_PAGE_SIZE })}`
        const load = () => api<Paged<CancelledOrderRow>>(path, { signal: options.signal })
        return options.cache ? options.cache.get(path, load, options.signal) : load()
      }),
      page,
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.orderNumber.localeCompare(a.orderNumber),
    ),
  listCancelledOrders: async (pageSize = 30): Promise<CancelledOrderRow[]> => {
    const [cancelled, partly] = await Promise.all(
      ['CANCELLED', 'PARTIALLY_CANCELLED'].map((status) => api<Paged<CancelledOrderRow>>(`/api/orders${buildQuery({ status, pageSize })}`)),
    )
    return [...cancelled.items, ...partly.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, pageSize)
  },

  // ---- refunds of a sales return ----
  requestForReturn: (returnId: Uuid, data: RefundRequestInput) =>
    api<Refund>(`/api/returns/${returnId}/refunds`, { method: 'POST', body: JSON.stringify(data) }),

  completeForReturn: (returnId: Uuid, refundId: Uuid, data: RefundCompleteInput) =>
    api<Refund>(`/api/returns/${returnId}/refunds/${refundId}/complete`, { method: 'POST', body: JSON.stringify(data) }),

  failForReturn: (returnId: Uuid, refundId: Uuid, note?: string) =>
    api<Refund>(`/api/returns/${returnId}/refunds/${refundId}/fail`, { method: 'POST', body: JSON.stringify({ note: note || null }) }),

  cancelForReturn: (returnId: Uuid, refundId: Uuid, reason: string) =>
    api<Refund>(`/api/returns/${returnId}/refunds/${refundId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),

  // ---- refunds of a cancelled order ----
  listForOrder: (orderId: Uuid, signal?: AbortSignal) => api<Refund[]>(`/api/orders/${orderId}/refunds`, { signal }),

  requestForOrder: (orderId: Uuid, data: RefundRequestInput & { originalPaymentId: Uuid }) =>
    api<Refund>(`/api/orders/${orderId}/refunds`, { method: 'POST', body: JSON.stringify(data) }),

  completeForOrder: (orderId: Uuid, refundId: Uuid, data: RefundCompleteInput) =>
    api<Refund>(`/api/orders/${orderId}/refunds/${refundId}/complete`, { method: 'POST', body: JSON.stringify(data) }),

  failForOrder: (orderId: Uuid, refundId: Uuid, note?: string) =>
    api<Refund>(`/api/orders/${orderId}/refunds/${refundId}/fail`, { method: 'POST', body: JSON.stringify({ note: note || null }) }),

  cancelForOrder: (orderId: Uuid, refundId: Uuid, reason: string) =>
    api<Refund>(`/api/orders/${orderId}/refunds/${refundId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
}
