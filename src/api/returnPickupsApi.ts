import { api } from './client'
import { buildQuery } from './stockApi'
import type { Paged } from './types'
import type { ReturnPickupStatus } from './returnsApi'

export interface ReturnPickupWork {
  id: string; salesReturnId: string; returnNumber: string; orderNumber: string; status: ReturnPickupStatus
  customerName: string; contactName: string; contactPhone: string; addressLine: string; ward: string | null
  district: string | null; province: string; scheduledAt: string | null; itemCount: number; assignedToName: string
  createdAt: string; kind: 'RETURN' | 'EXCHANGE'
}
export interface ReturnPickupDetail extends ReturnPickupWork {
  note: string | null; pickedUpAt: string | null; proofImageUrl: string | null; failedAt: string | null
  failureReason: string | null; returnStatus: string
  items: { productName: string; sku: string; packagingName: string; returnedBaseQuantity: number; conversionToBase: number }[]
}
export const returnPickupsApi = {
  list: (params: { status?: string; page?: number; pageSize?: number }, signal?: AbortSignal) =>
    api<Paged<ReturnPickupWork>>(`/api/return-pickups${buildQuery(params)}`, { signal }),
  get: (id: string, signal?: AbortSignal) => api<ReturnPickupDetail>(`/api/return-pickups/${id}`, { signal }),
  pickedUp: (id: string, proofImageUrl: string) => api<ReturnPickupDetail>(`/api/return-pickups/${id}/picked-up`, { method: 'POST', body: JSON.stringify({ proofImageUrl }) }),
  fail: (id: string, reason: string) => api<ReturnPickupDetail>(`/api/return-pickups/${id}/fail`, { method: 'POST', body: JSON.stringify({ reason }) }),
}
