import { api, apiBlob, toQuery } from './client'
import type { Paged } from './types'
import type { DisplayPackaging } from '@/utils/packagingHierarchy'

export interface ApprovalEvent {
  action: string
  occurredAt: string
  actorName: string | null
  reason: string | null
}

export type PurchasePlanStatus = 'DRAFT' | 'COMMITTED' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'COMPLETED' | 'CANCELLED' | 'PENDING_APPROVAL' | 'REJECTED' | 'CLOSED_SHORT'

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
    displayPackaging?: DisplayPackaging | null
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
  approvalHistory?: ApprovalEvent[]
  receipts: { id: string; receiptNumber: string; status: string; receivedAt: string; confirmedAt?: string | null; lines: { storeProductId: string; baseQuantity: number; productName?: string; baseUnit?: string; replacementBaseQuantity?: number }[] }[]
}

export interface PurchasePlanInput {
  supplierId: string
  expectedOn: string
  note: string | null
  lines: PurchasePlanLineInput[]
  commit: boolean
}

type PlanQuery = { page: number; pageSize?: number; search?: string; status?: PurchasePlanStatus; supplierId?: string; fromDate?: string; toDate?: string; storeProductId?: string; pendingOnly?: boolean }
type PlanPage = Paged<PurchasePlanListItem> & {
  summary: {
    draft: number
    committed: number
    pendingApproval?: number
    awaitingReceipt: number
    completed: number
    remainingEstimatedTotal?: number
    draftsMissingUnitCost?: number
  }
}
const path = '/api/inventory/purchase-plans'
export const purchasePlansApi = {
  downloadOrder: (id: string) => apiBlob(`${path}/${id}/order-excel`),
  list: (query: PlanQuery, signal?: AbortSignal) => api<PlanPage>(path + toQuery({ pageSize: 10, ...query }), { signal }),
  get: (id: string, signal?: AbortSignal) => api<PurchasePlan>(`${path}/${id}`, { signal }),
  create: (body: PurchasePlanInput & { operationKey: string }) =>
    api<PurchasePlan>(path, { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: PurchasePlanInput) => api<PurchasePlan>(
    `${path}/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  submit: (id: string) => api<PurchasePlan>(`${path}/${id}/submit`, { method: 'POST' }),
  reject: (id: string, reason: string) => api<PurchasePlan>(`${path}/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  closeShort: (id: string, reason: string) => api<PurchasePlan>(`${path}/${id}/close-short`, { method: 'POST', body: JSON.stringify({ reason }) }),
  commit: (id: string) => api<PurchasePlan>(`${path}/${id}/commit`, { method: 'POST' }),
  order: (id: string, expectedOn: string) =>
    api<PurchasePlan>(`${path}/${id}/order`, { method: 'POST', body: JSON.stringify({ expectedOn }) }),
  cancel: (id: string, reason: string) => api<PurchasePlan>(`${path}/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
}


export const receivingPlanStatuses = ['ORDERED', 'PARTIALLY_RECEIVED'] as const

export async function loadReceivingPlans(signal: AbortSignal) {
  const groups = await Promise.all(receivingPlanStatuses.map(async status => {
    const plans: PurchasePlanListItem[] = []
    let page = 1
    while (!signal.aborted) {
      const result = await purchasePlansApi.list({ page, pageSize: 100, status }, signal)
      plans.push(...result.items.filter(candidate => candidate.status === status))
      if (page >= result.totalPages) break
      page++
    }
    return plans
  }))
  return groups.flat().sort((a, b) => a.expectedOn.localeCompare(b.expectedOn) || a.planNumber.localeCompare(b.planNumber))
}
