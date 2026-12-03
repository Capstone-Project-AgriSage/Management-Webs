import { api, toQuery } from './client'
import type { Paged } from './types'

export type PurchasePlanStatus = 'DRAFT' | 'COMMITTED' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'COMPLETED' | 'CANCELLED'

export interface PurchasePlanListItem {
  id: string
  supplierId: string
  supplierName: string
  status: PurchasePlanStatus
  expectedOn: string
  planNumber: string
  itemCount: number
  estimatedTotal: number | null
  progressPercent: number
  createdByName: string | null
}

export interface PurchasePlanLineInput {
  storeProductId: string
  productPackagingId: string
  purchaseQuantity: number
  estimatedUnitCost: number | null
}

export interface PurchasePlan extends Omit<PurchasePlanListItem, 'itemCount'> {
  createdAt: string
  createdBy: string
  committedAt: string | null
  orderedAt: string | null
  note: string | null
  lines: (PurchasePlanLineInput & {
    productName: string
    conversionToBase: number
    orderedBaseQuantity: number
    receivedBaseQuantity: number
    remainingBaseQuantity: number
    purchaseUnit: string
    baseUnit: string
    sku: string
    estimatedAmount: number | null
  })[]
  receipts: { id: string; receiptNumber: string; status: string; receivedAt: string; lines: { storeProductId: string; baseQuantity: number }[] }[]
}

export interface PurchasePlanInput {
  supplierId: string
  expectedOn: string
  note: string | null
  lines: PurchasePlanLineInput[]
  commit: boolean
}

type PlanQuery = { page: number; search?: string; status?: PurchasePlanStatus; supplierId?: string; fromDate?: string; toDate?: string }
type PlanPage = Paged<PurchasePlanListItem> & {
  summary: {
    draft: number
    committed: number
    awaitingReceipt: number
    completed: number
    remainingEstimatedTotal?: number
    draftsMissingUnitCost?: number
  }
}
const path = '/api/inventory/purchase-plans'
export const purchasePlansApi = {
  list: (query: PlanQuery, signal?: AbortSignal) => api<PlanPage>(path + toQuery({ ...query, pageSize: 10 }), { signal }),
  get: (id: string, signal?: AbortSignal) => api<PurchasePlan>(`${path}/${id}`, { signal }),
  create: (body: PurchasePlanInput & { operationKey: string }) =>
    api<PurchasePlan>(path, { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: PurchasePlanInput) => api<PurchasePlan>(
    `${path}/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  commit: (id: string) => api<PurchasePlan>(`${path}/${id}/commit`, { method: 'POST' }),
  order: (id: string, expectedOn: string) =>
    api<PurchasePlan>(`${path}/${id}/order`, { method: 'POST', body: JSON.stringify({ expectedOn }) }),
  cancel: (id: string) => api<PurchasePlan>(`${path}/${id}/cancel`, { method: 'POST' }),
}
