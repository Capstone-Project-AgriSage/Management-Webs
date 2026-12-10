import { api } from './client'
import type { Paged } from './types'

export interface AdjustmentSnapshot {
  quantity: number; version: number; whole: number | null; loose: number | null
  countedWhole: number | null; countedLoose: number | null
  reviewer: string | null; reviewedAt: string | null; reviewNote: string | null
}
export interface AdjustmentView {
  id: string; number: string; status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
  reasonCode: string; note: string | null; createdBy: string; createdByName: string; createdAt: string
  evidenceImageUrl?: string | null
  lines: { inventoryLotId: string; productName: string; lotNumber: string | null; baseUnit: string
    conversion: number | null; packageUnit: string | null; delta: number; estimatedValue: number; snapshot: AdjustmentSnapshot }[]
}
export const stockAdjustmentsApi = {
  uploadEvidence: (file: File) => {
    const form = new FormData(); form.append('file', file)
    return api<{ url: string }>('/api/files/stock-adjustment-proofs', { method: 'POST', body: form })
  },
  list: (page: number, inventoryLotId?: string) => api<Paged<AdjustmentView>>(`/api/inventory/adjustments?${new URLSearchParams({ page: String(page), pageSize: '10', ...(inventoryLotId ? { inventoryLotId } : {}) })}`),
  decide: (id: string, approve: boolean, note: string) => api<AdjustmentView>(`/api/inventory/adjustments/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ note: note.trim() || null }) }),
}

export interface LotOpeningPlan {
  storeProductId: string; quantityBase: number; wholeQuantityBase: number; baseUnit: string; packageUnit: string
  conversion: number; availableLoose: number; shortage: number
  lines: { lotId: string; lotNumber: string | null; expiryDate: string | null; packageCount: number; version: number }[]
}
export const lotOpeningApi = {
  preview: (storeProductId: string, quantityBase: number, wholeQuantityBase: number) => api<LotOpeningPlan>(`/api/inventory/packaging/open-plan?${new URLSearchParams({ storeProductId, quantityBase: String(quantityBase), wholeQuantityBase: String(wholeQuantityBase) })}`),
  execute: (plan: LotOpeningPlan, operationKey: string) => api<LotOpeningPlan>('/api/inventory/packaging/open-plan', { method: 'POST', body: JSON.stringify({ storeProductId: plan.storeProductId, quantityBase: plan.quantityBase, wholeQuantityBase: plan.wholeQuantityBase, lines: plan.lines, operationKey, reason: 'Mở bao theo đề xuất để bán lẻ tại quầy' }) }),
}
