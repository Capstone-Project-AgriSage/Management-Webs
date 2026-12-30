export type Money = number
export type Uuid = string

export interface Paged<T> { 
  items: T[]; 
  page: number; 
  pageSize: number; 
  totalCount: number; 
  totalPages: number
}

export type PagedResult<T> = Paged<T>

export type OrderStatus =
  | 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'PREPARING' | 'READY_FOR_FULFILLMENT'
  | 'OUT_FOR_DELIVERY' | 'PARTIALLY_FULFILLED' | 'COMPLETED' | 'CANCELLED' | 'PARTIALLY_CANCELLED'

export interface OrderItemResponse {
  id: Uuid; storeProductId: Uuid; productPackagingId: Uuid; sku: string; productName: string; packagingName: string
  quantity: number; conversionToBase: number; baseQuantity: number
  suggestedUnitPrice: Money; unitPrice: Money; lineTotalAmount: Money
  priceOverridden: boolean; overrideReason: string | null; overriddenBy: Uuid | null
  fulfilledBaseQuantity: number; cancelledBaseQuantity: number; remainingBaseQuantity: number
  status: 'PENDING' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED' | 'PARTIALLY_CANCELLED'
}

export interface OrderResponse {
  products?: { productName: string; packagingName: string; quantity: number }[]
  id: Uuid; orderNumber: string; source: 'COUNTER' | 'FARMER_WEB' | 'FARMER_MOBILE'
  customerType: 'REGISTERED' | 'WALK_IN'; farmerProfileId: Uuid | null; customerName: string; customerPhone: string | null
  customerGroupId: Uuid | null; priceListId: Uuid | null
  settlementType: 'FULL_PAYMENT' | 'CREDIT' | 'COD'; creditTermDays: number | null
  fulfillmentType: 'PICKUP' | 'DELIVERY'
  deliveryAddress: { recipientName: string; recipientPhone: string; addressLine: string; ward: string | null; district: string | null
                     province: string; latitude: number | null; longitude: number | null } | null
  status: OrderStatus; subtotalAmount: Money; totalAmount: Money; note: string | null
  createdBy: Uuid; createdAt: string; confirmedBy: Uuid | null; confirmedAt: string | null
  pickupCompletedBy: Uuid | null; pickupCompletedAt: string | null; completedAt: string | null
  cancelledBy: Uuid | null; cancelledAt: string | null; cancelReason: string | null
  version: number; items: OrderItemResponse[]
  /** Credit order: the season it belongs to (by confirmation day) and the due date it would get. Only an estimate until delivery. */
  originSeason?: { id: Uuid; code: string; name: string } | null; expectedDueDate?: string | null
  creditPlan?: import('./creditPlansApi').OrderCreditPlan | null
}

export interface OrderItemRequest {
  storeProductId: Uuid; productPackagingId: Uuid; quantity: number; unitPrice?: Money | null; overrideReason?: string | null
  discount?: { type: 'PERCENT' | 'AMOUNT'; value: number; reason: string } | null
}

export interface FefoLotSuggestion { 
  inventoryLotId: Uuid; 
  lotNumber: string | null; 
  expiryDate: string | null; 
  availableBaseQuantity: number; 
  suggestedBaseQuantity: number 
}

export interface PaymentResponse {
  id: Uuid; paymentNumber: string; paymentContext: 'ORDER_PAYMENT' | 'DEBT_REPAYMENT'; paymentMethod: 'CASH' | 'PAYOS' | 'BANK_TRANSFER' | 'EXCHANGE_CREDIT'
  amount: Money; status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'
  payerName: string | null; confirmedAt: string | null; initiatedAt: string
  reference?: string | null; bankTransactionCode?: string | null; proofFileUrl?: string | null
  /** A debt repayment the owner took back (F3.24). */
  reversedAt?: string | null; reversalReason?: string | null; reversedBy?: string | null
  /** What the customer still owed right after this repayment, from the ledger. */
  debtBalanceAfter?: Money | null
  currency: string; payerFarmerProfileId: Uuid | null; confirmationSource: 'STAFF' | 'PAYOS_WEBHOOK' | null
  confirmedBy: Uuid | null; checkoutUrl: string | null; providerOrderCode: number | null
  failedAt: string | null; cancelledAt: string | null; note: string | null; unallocatedAmount: Money
  allocations: { id: Uuid; allocationType: 'ORDER' | 'DEBT'; orderId: Uuid | null; orderNumber: string | null
                 debtEntryId: Uuid | null; entryNumber: string | null; allocatedAmount: Money
                 prepaymentConsumedAmount: Money; status: 'ACTIVE' | 'REVERSED'; allocatedAt: string }[]
}

/** A refund owed to the customer (refunds[] of GET /api/orders/{id}/payments). PENDING until staff pay it back (flow 4). */
export interface RefundResponse {
  id: Uuid
  refundNumber: string
  source: string
  orderId: Uuid | null
  originalPaymentId: Uuid | null
  refundMethod: 'CASH' | 'BANK_TRANSFER' | string
  amount: Money
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED' | string
  completedAt: string | null
}

/** refunds[] of POST /api/orders/{id}/cancel. */
export interface OrderCancellationRefund {
  refundId: Uuid
  refundNumber: string
  paymentId: Uuid
  refundMethod: string
  amount: Money
}

/** Quick sale (FE_GUIDE_FLOW_1 §M7): always paid in full in cash and picked up now; `lots` are ignored by preview. */
export interface CounterSaleRequest {
  customerType: 'WALK_IN' | 'REGISTERED'; farmerProfileId?: Uuid | null
  customerName?: string | null; customerPhone?: string | null; note?: string | null
  items: (OrderItemRequest & { lots?: { inventoryLotId: Uuid; baseQuantity: number }[] })[]
}

export interface CounterSalePreviewResponse {
  customerGroupId: Uuid | null; priceListId: Uuid | null; totalAmount: Money
  items: { storeProductId: Uuid; productPackagingId: Uuid; sku: string; productName: string; packagingName: string | null
           quantity: number; conversionToBase: number; baseQuantity: number; suggestedUnitPrice: Money; unitPrice: Money
           lineTotalAmount: Money; lots: FefoLotSuggestion[]; shortageBaseQuantity: number }[]
}

export interface CounterSaleResponse { 
  order: OrderResponse; 
  payment: PaymentResponse 
}

export interface CatalogCategory {
  id: Uuid
  name: string
  code: string
  displayOrder: number
  isActive: boolean
  children: CatalogCategory[]
}

export interface CatalogProduct {
  id: string // storeProductId
  sku: string
  name: string
  imageUrl: string | null
  categoryId: string
  categoryName: string
  brandName: string | null
  fromPrice: number | null
}

export interface CatalogProductDetail extends Omit<CatalogProduct, 'fromPrice'> {
  description: string | null
  usageInstructions: string | null
  brandId: string | null
  packagings: CatalogPackaging[]
  ingredients: { name: string; concentration: string | null }[]
}

export interface CatalogPackaging {
  id: string // productPackagingId
  unitName: string | null
  symbol: string | null
  packagingName: string | null // null for the base unit ("Kilogram", "Chai"…): show unitName instead
  conversionToBase: number
  isBaseUnit: boolean
  barcode: string | null
  price: number | null // walk-in price; null = no price yet, cannot be sold (422)
}

export interface InventoryLot {
  id: Uuid
  storeProductId: Uuid
  sku: string
  productName: string
  lotNumber: string | null
  manufacturingDate?: string | null
  expiryDate: string | null
  isExpired: boolean
  status: 'ACTIVE' | 'QUARANTINED' | 'BLOCKED' | 'DEPLETED'
  quantityOnHand: number
  quantityReserved: number
  quantityAvailable: number
  averageUnitCost: Money | null
}
