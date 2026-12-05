import { api } from './client'
import { buildQuery } from './stockApi'
import type { Paged, Uuid } from './types'
import type { DisplayPackaging } from '@/utils/packagingHierarchy'

/** Counts are submitted for owner/admin approval before any stock adjustment is posted. */

export type StocktakeStatus = 'DRAFT' | 'IN_PROGRESS' | 'PENDING_APPROVAL' | 'RECOUNT_REQUIRED' | 'APPROVED' | 'CANCELLED'

export type StocktakeReason = 'DAMAGED' | 'EXPIRED' | 'LOST' | 'STOCKTAKE_DIFFERENCE' | 'MANUAL_CORRECTION' | 'OTHER'

export interface StocktakeListItem {
  id: Uuid
  stocktakeNumber: string
  status: StocktakeStatus
  lineCount: number
  countedCount: number
  differenceCount: number
  createdBy: Uuid
  createdAt: string
  completedAt: string | null
}

export interface StocktakeItem {
  displayPackaging?: DisplayPackaging | null
  id: Uuid
  inventoryLotId: Uuid
  sku: string
  baseUnit?: string | null
  productName: string
  lotNumber: string | null
  expiryDate: string | null
  systemQuantitySnapshot: number
  snapshotAt: string
  countedQuantity: number | null
  differenceQuantity: number | null
  /** Average cost when the snapshot was taken; null when the lot was empty. */
  unitCostSnapshot: number | null
  differenceCostValue: number | null
  reasonCode: StocktakeReason | null
  note: string | null
  countedBy: Uuid | null
  countedAt: string | null
  /** A posted movement touched this lot around the count: the line must be refreshed and recounted. */
  isStale: boolean
}

export interface Stocktake {
  recountReason?: string | null
  reason?: string | null
  assignedTo?: Uuid | null
  assignedName?: string | null
  countsHidden?: boolean
  blindCounting?: boolean
  id: Uuid
  stocktakeNumber: string
  status: StocktakeStatus
  note: string | null
  createdBy: Uuid
  createdAt: string
  startedBy: Uuid | null
  startedAt: string | null
  completedBy: Uuid | null
  completedAt: string | null
  totals: { lines: number; counted: number; withDifference: number; differenceCostValue: number }
  /** The ADJUSTMENT_IN / ADJUSTMENT_OUT documents created when the stocktake was completed. */
  movements: { id: Uuid; movementNumber: string; movementType: string }[]
  items: StocktakeItem[]
}

export interface StocktakeCount {
  itemId: Uuid
  countedQuantity: number
  unitCost?: number | null
  reasonCode?: StocktakeReason | null
  note?: string | null
}

export const stocktakeApi = {
  history: (id: Uuid, page: number, signal?: AbortSignal) =>
    api<Paged<StocktakeHistoryEntry>>(`/api/stocktakes/${id}/history${buildQuery({ page, pageSize: 10 })}`, { signal }),
  list: (params: { status?: StocktakeStatus; fromDate?: string; toDate?: string; search?: string; page?: number; pageSize?: number }) =>
    api<Paged<StocktakeListItem>>(`/api/stocktakes${buildQuery(params)}`),

  get: (id: Uuid) => api<Stocktake>(`/api/stocktakes/${id}`),

  /** No `storeProductIds` = every store product. One line per lot in scope. */
  create: (data: { storeProductIds?: Uuid[]; categoryId?: Uuid; includeEmptyLots: boolean; note?: string | null; reason?: string; assignedTo?: Uuid; blindCounting?: boolean }) =>
    api<Stocktake>('/api/stocktakes', { method: 'POST', body: JSON.stringify(data) }),

  start: (id: Uuid) => api<Stocktake>(`/api/stocktakes/${id}/start`, { method: 'POST' }),
  addLot: (id: Uuid, body: StocktakeLotInput) =>
    api<Stocktake>(`/api/stocktakes/${id}/items`, { method: 'POST', body: JSON.stringify(body) }),
  submit: (id: Uuid) => api<Stocktake>(`/api/stocktakes/${id}/submit`, { method: 'POST' }),
  requestRecount: (id: Uuid, reason: string) => api<Stocktake>(`/api/stocktakes/${id}/request-recount`, { method: 'POST', body: JSON.stringify({ reason }) }),

  saveCounts: (id: Uuid, counts: StocktakeCount[]) =>
    api<Stocktake>(`/api/stocktakes/${id}/counts`, { method: 'PUT', body: JSON.stringify({ counts }) }),

  /** Re-snapshots only the stale lines and clears their counts. */
  refreshStale: (id: Uuid) => api<Stocktake>(`/api/stocktakes/${id}/refresh-stale`, { method: 'POST' }),

  /** Manage. Posts one ADJUSTMENT_IN and one ADJUSTMENT_OUT movement for the differences. */
  complete: (id: Uuid) => api<Stocktake>(`/api/stocktakes/${id}/complete`, { method: 'POST' }),

  cancel: (id: Uuid, reason?: string) => api<Stocktake>(`/api/stocktakes/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason || null }) }),

  /** DRAFT only. */
  remove: (id: Uuid) => api<void>(`/api/stocktakes/${id}`, { method: 'DELETE' }),
}
export type StocktakeLotInput = { inventoryLotId: string } | { includeMissing: true } | {
  discoveredLot: { storeProductId: string; lotNumber: string; manufacturingDate: string | null; expiryDate: string | null }
}
export interface StocktakeHistoryEntry {
  id: string; action: string; occurredAt: string; actor: string | null; reason: string | null; before: string | null; after: string | null
}
