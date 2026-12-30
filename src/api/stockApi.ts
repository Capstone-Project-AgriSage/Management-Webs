import { api, apiBlob } from './client'
import type { Paged, Uuid } from './types'
import type { DisplayPackaging } from '@/utils/packagingHierarchy'

export interface StockPackagingSummary {
  confirmed: boolean; wholePackageCount: number | null; availableWholePackageCount: number | null
  looseBaseQuantity: number | null; availableLooseBaseQuantity: number | null; unverifiedBaseQuantity: number
  reservedWholePackageCount?: number | null; reservedLooseBaseQuantity?: number | null
  unreservedWholePackageCount?: number | null; unreservedLooseBaseQuantity?: number | null
}

/** Stock overview, alerts, lots and manual adjustments (flow L4, F4.1 / F4.2). Quantities are in BASE units of the product. */

export type LotStatus = 'ACTIVE' | 'QUARANTINED' | 'EXPIRED' | 'BLOCKED' | 'DEPLETED'

export interface StockSummaryItem {
  storeProductId: Uuid
  sku: string
  productName: string
  /** Unit code of the base unit: KG, BAG, BOTTLE, PACK ... (see utils/units). */
  baseUnit: string
  displayPackaging?: DisplayPackaging | null
  imageUrl?: string | null
  description?: string | null
  replenishmentMethod?: 'MIN_MAX' | 'DEMAND_BASED' | null
  packaging?: StockPackagingSummary | null
  onHandBaseQuantity: number
  reservedBaseQuantity: number
  availableBaseQuantity: number
  /** Only ACTIVE, not expired lots: what can still be sold. */
  sellableAvailableBaseQuantity: number
  stockValue: number
  minStockLevelBase: number | null
  maxStockLevelBase?: number | null
  isLowStock: boolean
  nearestExpiryDate: string | null
  lotCount: number
}

export type AlertType = 'EXPIRING' | 'EXPIRED' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'OVERSTOCK'

export interface InventoryAlertItem {
  baseUnit: string
  displayPackaging?: StockSummaryItem['displayPackaging']
  packaging?: StockPackagingSummary | null
  maxStockLevelBase?: number | null
  type: AlertType
  storeProductId: Uuid
  sku: string
  productName: string
  inventoryLotId: Uuid | null
  lotNumber: string | null
  expiryDate: string | null
  daysToExpiry: number | null
  lotStatus: LotStatus | null
  onHandBaseQuantity: number
  reservedBaseQuantity: number
  minStockLevelBase: number | null
}

export interface StockLot {
  displayPackaging?: DisplayPackaging | null
  id: Uuid
  storeProductId: Uuid
  productId: Uuid
  sku: string
  productName: string
  lotNumber: string | null
  manufacturingDate: string | null
  expiryDate: string | null
  isExpired: boolean
  status: LotStatus
  quantityOnHand: number
  quantityReserved: number
  quantityAvailable: number
  sellableQuantity?: number
  averageUnitCost: number | null
  totalCostValue: number
  packaging?: {
    confirmed: boolean; packagingId: Uuid; unitCode: string; baseUnit: string; conversionToBase: number
    wholePackageCount: number | null; looseBaseQuantity: number | null; availableWholePackageCount: number | null
    availableLooseBaseQuantity: number | null; wholeReservedBaseQuantity: number; looseReservedBaseQuantity: number
    version: number; costPerPackage: number | null; costPerBaseUnit: number | null
  } | null
}

/** Where a lot came from and who has it now (FLOW_4 section 3.1). Base units. */
export interface LotTrace {
  lot: StockLot
  baseUnit: string
  totals: {
    received: number; issued: number; restocked: number; writtenOffReturns: number; inDelivery: number
    withCustomers: number; adjusted: number; unrecorded: number; onHand: number; orderCount: number; holdingOrderCount: number
  }
  receipts: { receiptId: Uuid; receiptNumber: string; status: string; receivedAt: string; supplierInvoiceNumber: string | null
    supplierId: Uuid; supplierName: string; supplierPhone: string | null; quantity: number }[]
  orders: Paged<{ orderId: Uuid; orderNumber: string; orderStatus: string; customerType: string; farmerProfileId: Uuid | null
    customerName: string; customerPhone: string | null; lastIssuedAt: string
    issued: number; returned: number; inDelivery: number; withCustomer: number }>
}

export type AdjustmentReason = 'DAMAGED' | 'EXPIRED' | 'LOST' | 'SHRINKAGE' | 'MANUAL_CORRECTION' | 'OTHER'

export interface StockAdjustmentRequest {
  evidenceImageUrl?: string | null
  reasonCode: AdjustmentReason
  note: string
  lines: { inventoryLotId: Uuid; quantityDeltaBase: number; unitCost?: number | null; wholePackageCount?: number | null; looseBaseQuantity?: number | null; expectedQuantity?: number; expectedVersion?: number }[]
}

export interface StockMovementItem {
  displayPackaging?: DisplayPackaging | null
  id: Uuid
  inventoryLotId: Uuid
  lotNumber: string | null
  expiryDate: string | null
  sku: string
  productName: string
  quantityDeltaBase: number
  unitCostSnapshot: number
  totalCostSnapshot: number
  quantityOnHandAfter: number | null
  totalCostValueAfter: number | null
  note: string | null
  baseUnit?: string | null
  quantityOnHandBefore?: number | null
}

export interface StockMovement {
  id: Uuid
  movementNumber: string
  movementType: string
  status: string
  occurredAt: string
  goodsReceiptId: Uuid | null
  orderId: Uuid | null
  deliveryId: Uuid | null
  stocktakeId: Uuid | null
  reversalOfMovementId: Uuid | null
  reasonCode: string | null
  reason: string | null
  createdBy: Uuid
  postedAt: string | null
  postedBy: Uuid | null
  items: StockMovementItem[]
  reference?: StockMovementReference | null
  operatorName?: string | null
}

export type MovementType = 'STOCK_IN' | 'SALE' | 'RETURN_IN' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'REVERSAL'

export interface StockMovementListItem {
  postedAt?: string | null
  id: Uuid
  movementNumber: string
  movementType: MovementType
  status: string
  occurredAt: string
  goodsReceiptId: Uuid | null
  itemCount: number
  reference?: StockMovementReference | null
  operatorName?: string | null
  reasonCode?: string | null
}

export interface StockMovementPage extends Paged<StockMovementListItem> {
  summary: { posted: number; reversed: number; unposted: number }
}

/** The document a stock card line comes from; null for a manual adjustment. */
export type StockCardReferenceType = 'ORDER' | 'GOODS_RECEIPT' | 'SALES_RETURN' | 'STOCKTAKE' | 'DELIVERY' | 'STOCK_MOVEMENT'
export interface StockMovementReference { type: StockCardReferenceType; id: Uuid; number: string | null }
type StockCardQuery = { storeProductId: Uuid; inventoryLotId?: Uuid; fromDate: string; toDate: string; page?: number; pageSize?: number }

export interface StockCardLine {
  postedAt: string
  movementId: Uuid
  movementNumber: string
  movementType: MovementType
  reference: StockMovementReference | null
  lotNumber: string | null
  inBaseQuantity: number
  outBaseQuantity: number
  balanceBaseQuantity: number
  unitCost: number
  reasonCode?: string | null
  operatorName?: string | null
}

export interface StockCard {
  displayPackaging?: StockSummaryItem['displayPackaging']
  totalCount?: number
  totalPages?: number
  storeProductId: Uuid
  sku: string
  productName: string
  baseUnit: string
  fromDate: string
  toDate: string
  openingBaseQuantity: number
  lines: StockCardLine[]
  closingBaseQuantity: number
  totalInBaseQuantity: number
  totalOutBaseQuantity: number
}

function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') sp.append(key, String(value))
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

export const stockApi = {
  exportSummary: (params: { search?: string; categoryId?: string; hasStock?: boolean; hasSellableStock?: boolean }) =>
    apiBlob(`/api/inventory/stock-summary/export${query(params)}`),
  getSummary: (params: { search?: string; categoryId?: string; lowStockOnly?: boolean; hasStock?: boolean; hasSellableStock?: boolean; page?: number; pageSize?: number }) =>
    api<Paged<StockSummaryItem>>(`/api/inventory/stock-summary${query(params)}`),

  getAlerts: (params: { search?: string; categoryId?: string; type?: AlertType; withinDays?: number; page?: number; pageSize?: number }) =>
    api<Paged<InventoryAlertItem>>(`/api/inventory/alerts${query(params)}`),

  getLots: (params: { storeProductId?: Uuid; status?: LotStatus; hasStock?: boolean; search?: string; page?: number; pageSize?: number }) =>
    api<Paged<StockLot>>(`/api/inventory/lots${query(params)}`),

  getMovements: (params: { type?: MovementType; fromDate?: string; toDate?: string; movementNumber?: string; goodsReceiptId?: Uuid; page?: number; pageSize?: number }) =>
    api<StockMovementPage>(`/api/inventory/stock-movements${query(params)}`),

  getMovement: (id: Uuid, signal?: AbortSignal) => api<StockMovement>(`/api/inventory/stock-movements/${id}`, { signal }),

  /** Opening + every POSTED movement of the period = closing. `inventoryLotId` narrows it to one lot; at most 366 days. */
  getStockCard: (params: StockCardQuery, signal?: AbortSignal) =>
    api<StockCard>(`/api/inventory/stock-card${query(params)}`, { signal }),

  exportStockCard: (params: StockCardQuery) => apiBlob(`/api/inventory/stock-card/export${query(params)}`),

  /** Also needs ORDERS.READ: the answer names customers. */
  getLotTrace: (lotId: Uuid, params: { holdingOnly?: boolean; page?: number; pageSize?: number }, signal?: AbortSignal) =>
    api<LotTrace>(`/api/inventory/lots/${lotId}/trace${query(params)}`, { signal }),

  getLot: (lotId: Uuid) => api<StockLot>(`/api/inventory/lots/${lotId}`),
  confirmPackaging: (lotId: Uuid, data: { packagingId: Uuid; wholePackageCount: number; looseBaseQuantity: number;
    expectedVersion: number; operationKey: Uuid; reason: string }) =>
    api<StockLot>(`/api/inventory/lots/${lotId}/packaging/confirm`, { method: 'POST', body: JSON.stringify(data) }),
  openPackages: (lotId: Uuid, data: { packageCount: number; expectedVersion: number; operationKey: Uuid; reason: string }) =>
    api<StockLot>(`/api/inventory/lots/${lotId}/packaging/open`, { method: 'POST', body: JSON.stringify(data) }),

  /** Manage. An expired lot cannot be set back to ACTIVE; DEPLETED is derived. */
  changeLotStatus: (lotId: Uuid, status: 'ACTIVE' | 'QUARANTINED' | 'BLOCKED' | 'EXPIRED') =>
    api<StockLot>(`/api/inventory/lots/${lotId}/status`, { method: 'POST', body: JSON.stringify({ status }) }),

  /** Manage. All deltas positive = ADJUSTMENT_IN, all negative = ADJUSTMENT_OUT. */
  createAdjustment: (data: StockAdjustmentRequest & { operationKey?: string }) =>
    api<StockMovement>('/api/inventory/adjustments', { method: 'POST', body: JSON.stringify(data) }),
}

export { query as buildQuery }
