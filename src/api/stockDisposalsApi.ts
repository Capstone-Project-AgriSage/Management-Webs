import { api } from './client'
import type { Paged } from './types'

export type DisposalStatus = 'PENDING_CONFIRMATION' | 'COMPLETED' | 'CANCELLED'
export type DisposalReason = 'EXPIRED' | 'DAMAGED' | 'LOST' | 'OTHER'
export interface StockDisposal {
  id: string; number: string; status: DisposalStatus; inventoryLotId: string; storeProductId: string
  sku: string; productName: string; lotNumber: string | null; baseUnit: string; expiryDate: string | null
  quantityBase: number; onHandBaseQuantity: number; reservedBaseQuantity: number; value: number
  reasonCode: DisposalReason; note: string | null; createdBy: string; createdByName: string; createdAt: string
  confirmedBy: string | null; confirmedByName: string | null; confirmedAt: string | null
  /** What is thrown away of a counted lot; null for older requests and lots never counted. */
  wholePackageCount?: number | null; looseBaseQuantity?: number | null; packageUnit?: string | null
}
export const stockDisposalsApi = {
  list: (query: { search?: string; status?: string; page?: number; pageSize?: number }, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value != null && value !== '') params.set(key, String(value))
    return api<Paged<StockDisposal>>(`/api/inventory/disposals?${params}`, { signal })
  },
  get: (id: string) => api<StockDisposal>(`/api/inventory/disposals/${id}`),
  create: (data: { inventoryLotId: string; quantityBase: number; reasonCode: DisposalReason; note: string | null; operationKey: string; wholePackageCount?: number; looseBaseQuantity?: number }) =>
    api<StockDisposal>('/api/inventory/disposals', { method: 'POST', body: JSON.stringify(data) }),
  confirm: (id: string) => api<StockDisposal>(`/api/inventory/disposals/${id}/confirm`, { method: 'POST' }),
  cancel: (id: string) => api<StockDisposal>(`/api/inventory/disposals/${id}/cancel`, { method: 'POST' }),
}
