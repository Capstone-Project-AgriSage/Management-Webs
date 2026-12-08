import type { ApprovalEvent } from './purchasePlansApi'
import { api, apiBlob, toQuery } from './client'
import { buildQuery } from './stockApi'
import type { Paged, Uuid } from './types'
import type { DisplayPackaging } from '@/utils/packagingHierarchy'

/** Goods receipts and the Excel import (flow L4, F4.3). Draft operations are available to Admin, Store Owner and Sales. */

export type ReceiptStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'REJECTED' | 'CONFIRMED' | 'CANCELLED' | 'REVERSED'

export interface GoodsReceiptListItem {
  id: Uuid
  receiptNumber: string
  supplierId: Uuid
  supplierName: string
  supplierInvoiceNumber: string | null
  receivedAt: string
  status: ReceiptStatus
  totalAmount: number
  itemCount: number
  pendingRejected?: {unitCode: string; quantity: number}[]
  replacementStatus?: ReturnProgress | null
  replacementRemaining?: {unitCode: string; quantity: number}[]
}

export type ReturnProgress = 'WAITING' | 'PARTIAL' | 'COMPLETED' | 'RETURNED'
export interface ReceiptReturnLine {
  receiptItemId: string; storeProductId: string; productName: string; lotNumber: string | null
  unitCode: string; conversionToBase: number; returnedBaseQuantity: number
  requestedBaseQuantity: number; deliveredBaseQuantity: number; remainingBaseQuantity: number
}
export interface ReceiptReturn {
  id: string; returnNumber: string; receiptId: string; receiptNumber: string; supplierId: string; supplierName: string
  source: 'REJECTED_GOODS' | 'STOCK'; resolution: string; status: ReturnProgress; returnedAt: string
  expectedOn: string | null; reason: string | null; lines: ReceiptReturnLine[]
  deliveries: {receiptId: string; receiptNumber: string}[]
}
export interface ReceiptReturnsPage {
  data: Paged<ReceiptReturn>
  summary: {waiting: number; partial: number; completed: number}
}

export interface GoodsReceiptItem {
  replacementAllocatedBaseQuantity?: number
  returnedRejectedQuantity?: number
  replacementRequestedQuantity?: number
  pendingRejectedQuantity?: number
  rejectedQuantity?: number
  acceptedQuantity?: number
  qualityNote?: string | null
  displayPackaging?: DisplayPackaging | null
  baseUnit?: string
  unitCode?: string
  returnedBaseQuantity?: number
  id: Uuid
  storeProductId: Uuid
  sku: string
  productName: string
  productPackagingId: Uuid
  unitName: string
  packagingName: string | null
  receivedQuantity: number
  conversionToBaseSnapshot: number
  baseQuantity: number
  purchaseUnitCost: number
  baseUnitCost: number
  lineTotalAmount: number
  supplierLotNumber: string | null
  manufacturingDate: string | null
  expiryDate: string | null
  /** Set when the receipt is confirmed: the lot the stock went into. */
  inventoryLotId: Uuid | null
  note: string | null
}

export interface PlannedReceiptItem {
  storeProductId: Uuid
  productId: Uuid
  productPackagingId: Uuid
  productName: string
  sku: string
  purchaseUnit: string
  baseUnit: string
  remainingBaseQuantity: number
  suggestedPurchaseQuantity: number
  estimatedUnitCost: number | null
}

export interface GoodsReceipt {
  replacementReturnId?: string | null
  originalReceiptId?: string | null
  originalReceiptNumber?: string | null
  corrections?: { id: string; movementNumber: string; reasonCode: string; postedAt: string }[]
  supplierDeliveryReference?: string | null
  approvalHistory?: ApprovalEvent[]
  createdBy?: string | null
  purchasePlanId?: string | null
  id: Uuid
  receiptNumber: string
  supplierId: Uuid
  supplierName: string
  supplierInvoiceNumber: string | null
  supplierInvoiceDate: string | null
  receivedAt: string
  receivedBy: Uuid
  /** MANUAL or EXCEL_TEMPLATE. */
  sourceType: string
  status: ReceiptStatus
  subtotalAmount: number
  totalAmount: number
  note: string | null
  confirmedAt: string | null
  confirmedBy: Uuid | null
  cancelledAt: string | null
  cancelledBy: Uuid | null
  cancelReason: string | null
  rejectionReason?: string | null
  stockMovementId: Uuid | null
  items: GoodsReceiptItem[]
  plannedItems?: PlannedReceiptItem[]
}

export interface ReceiptHeaderInput {
  replacementReturnId?: string
  supplierId: Uuid
  receivedAt?: string | null
  supplierInvoiceNumber?: string | null
  supplierDeliveryReference?: string | null
  purchasePlanId?: string
  supplierInvoiceDate?: string | null
  note?: string | null
}

export interface ReceiptItemInput {
  rejectedQuantity?: number
  qualityNote?: string | null
  receivedQuantity: number
  purchaseUnitCost: number
  supplierLotNumber?: string | null
  manufacturingDate?: string | null
  expiryDate?: string | null
  note?: string | null
}

export interface ReceiptImportRow {
  rejectedQuantity?: number | null
  acceptedQuantity?: number | null
  qualityNote?: string | null
  rowNumber: number
  sku: string | null
  packaging: string | null
  storeProductId: Uuid | null
  productPackagingId: Uuid | null
  productName: string | null
  quantity: number | null
  unitCost: number | null
  lotNumber: string | null
  expiryDate: string | null
  manufactureDate: string | null
  lineTotalAmount: number | null
  errors: { column: string; message: string }[]
  approvalReasons?: string[]
}

export interface ReceiptImportHeader extends ReceiptHeaderInput {
  idempotencyKey?: string
  overrideDeliveryReference?: boolean
  confirmNewDelivery?: boolean
  newDeliveryReason?: string | null
}
export interface ReceiptImportPreviousReceipt {
  id: string
  receiptNumber: string
  status: ReceiptStatus
  receivedAt: string
  lines: { productName: string; receivedQuantity: number; acceptedQuantity: number; unitName: string }[]
}

export interface ReceiptImportPreview {
  replacementReturnNumber?: string | null
  originalReceiptNumber?: string | null
  supplierName?: string | null
  planNumber?: string | null
  header?: ReceiptImportHeader
  fileName: string | null
  rowCount: number
  validRowCount: number
  subtotalAmount: number
  rows: ReceiptImportRow[]
  duplicateInvoiceReceiptNumber?: string | null
  duplicateDeliveryReceipt?: ReceiptImportPreviousReceipt | null
  similarContentReceipt?: ReceiptImportPreviousReceipt | null
}

function importForm(header: ReceiptImportHeader, file: File): FormData {
  const form = new FormData()
  form.append('file', file)
  if (header.idempotencyKey) form.append('idempotencyKey', header.idempotencyKey)
  if (header.overrideDeliveryReference) form.append('overrideDeliveryReference', 'true')
  if (header.confirmNewDelivery) form.append('confirmNewDelivery', 'true')
  if (header.newDeliveryReason) form.append('newDeliveryReason', header.newDeliveryReason)
  if (header.supplierId) form.append('supplierId', header.supplierId)
  if (header.receivedAt) form.append('receivedAt', header.receivedAt)
  if (header.supplierInvoiceNumber) form.append('supplierInvoiceNumber', header.supplierInvoiceNumber)
  if (header.supplierDeliveryReference) form.append('supplierDeliveryReference', header.supplierDeliveryReference)
  if (header.purchasePlanId) form.append('purchasePlanId', header.purchasePlanId)
  if (header.replacementReturnId) form.append('replacementReturnId', header.replacementReturnId)
  if (header.supplierInvoiceDate) form.append('supplierInvoiceDate', header.supplierInvoiceDate)
  if (header.note) form.append('note', header.note)
  return form
}

export const goodsReceiptsApi = {
  downloadReplacementExcel: (returnId: string) => apiBlob(`/api/goods-receipts/returns/${returnId}/order-excel`),
  createReplacement: (returnId: string, body: {operationKey: string}) =>
    api<GoodsReceipt>(`/api/goods-receipts/returns/${returnId}/receipts`, {method: 'POST', body: JSON.stringify(body)}),
  returns: (params: {status?: ReturnProgress; supplierId?: string; search?: string; page?: number; pageSize?: number}) =>
    api<ReceiptReturnsPage>(`/api/goods-receipts/returns${buildQuery(params)}`),
  linkReplacement: (returnId: string, body: {receiptId: string; operationKey: string;
    lines: {returnReceiptItemId: string; receiptItemId: string; baseQuantity: number}[]}) =>
    api<ReceiptReturn>(`/api/goods-receipts/returns/${returnId}/link-receipt`, {method: 'POST', body: JSON.stringify(body)}),
  list: (params: { status?: ReceiptStatus; supplierId?: Uuid; fromDate?: string; toDate?: string; search?: string; page?: number; pageSize?: number }) =>
    api<Paged<GoodsReceiptListItem>>(`/api/goods-receipts${buildQuery(params)}`),

  get: (id: Uuid) => api<GoodsReceipt>(`/api/goods-receipts/${id}`),

  /** An empty DRAFT with its header; lines are added afterwards. */
  create: (header: ReceiptHeaderInput & { operationKey?: string }) =>
    api<GoodsReceipt>('/api/goods-receipts', { method: 'POST', body: JSON.stringify({ ...header, items: [] }) }),

  updateHeader: (id: Uuid, header: ReceiptHeaderInput & { receivedAt: string }) =>
    api<GoodsReceipt>(`/api/goods-receipts/${id}`, { method: 'PUT', body: JSON.stringify(header) }),

  addItem: (id: Uuid, item: ReceiptItemInput & { storeProductId: Uuid; productPackagingId: Uuid }) =>
    api<GoodsReceipt>(`/api/goods-receipts/${id}/items`, { method: 'POST', body: JSON.stringify(item) }),

  updateItem: (id: Uuid, itemId: Uuid, item: ReceiptItemInput) =>
    api<GoodsReceipt>(`/api/goods-receipts/${id}/items/${itemId}`, { method: 'PUT', body: JSON.stringify(item) }),

  removeItem: (id: Uuid, itemId: Uuid) => api<GoodsReceipt>(`/api/goods-receipts/${id}/items/${itemId}`, { method: 'DELETE' }),

  submit: (id: Uuid) => api<GoodsReceipt>(`/api/goods-receipts/${id}/submit`, { method: 'POST' }),

  reject: (id: Uuid, reason: string) =>
    api<GoodsReceipt>(`/api/goods-receipts/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),

  /** Store Owner approval posts the pending receipt to inventory. */
  confirm: (id: Uuid) => api<GoodsReceipt>(`/api/goods-receipts/${id}/confirm`, { method: 'POST' }),
  correct: (id: Uuid, reverse: boolean, body: { reason: string; operationKey: string;
    resolution?: 'REFUND' | 'REPLACEMENT'; expectedOn?: string;
    lines?: { receiptItemId: string; baseQuantity: number }[] }) =>
    api<{ id: Uuid; movementNumber: string }>(`/api/goods-receipts/${id}/${reverse ? 'reverse' : 'supplier-returns'}`,
      { method: 'POST', body: JSON.stringify(body) }),

  returnRejected: (id: Uuid, body: { reason: string; operationKey: string; resolution: 'RETURN' | 'REPLACEMENT'; expectedOn?: string;
    lines: { receiptItemId: string; quantity: number }[] }) =>
    api<GoodsReceipt>(`/api/goods-receipts/${id}/rejected-returns`, { method: 'POST', body: JSON.stringify(body) }),

  /** Cancel an editable receipt. */
  cancel: (id: Uuid, reason?: string) => api<GoodsReceipt>(`/api/goods-receipts/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason || null }) }),

  /** Soft delete an editable receipt. */
  remove: (id: Uuid) => api<void>(`/api/goods-receipts/${id}`, { method: 'DELETE' }),

  downloadTemplate: (params?: Omit<ReceiptHeaderInput, 'supplierId'> & { supplierId?: string }) =>
    apiBlob('/api/goods-receipts/import-template' + toQuery(params)),

  /** Nothing is saved: every row is checked like manual entry. */
  previewImport: (header: ReceiptImportHeader, file: File, signal?: AbortSignal) =>
    api<ReceiptImportPreview>('/api/goods-receipts/import/preview', { method: 'POST', body: importForm(header, file), signal }),

  /** Creates one DRAFT receipt (source EXCEL_TEMPLATE) when every row is valid; 422 with per-row errors otherwise. */
  importFile: (header: ReceiptImportHeader & { idempotencyKey: string }, file: File) =>
    api<GoodsReceipt>('/api/goods-receipts/import', { method: 'POST', body: importForm(header, file) }),
}
