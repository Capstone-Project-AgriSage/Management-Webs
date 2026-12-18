import { api, ApiError } from './client'
import type { Uuid, Paged } from './types'

export interface DeliveryLotRequest {
  inventoryLotId: Uuid
  baseQuantity: number
}

export interface DeliveryItemRequest {
  orderItemId: Uuid
  plannedQuantity: number
  lots?: { inventoryLotId: string; baseQuantity: number }[]
}

export interface CreateDeliveryRequest {
  orderId: Uuid
  assignedToUserId?: Uuid
  operationKey?: string
  items: DeliveryItemRequest[]
  /** null = the order's own address. */
  deliveryAddress?: DeliveryAddressResponse | null
  scheduledAt?: string | null
  note?: string | null
}

// Shapes follow docs/FE_GUIDE_FLOW_2.md §10 (docs/swagger.json does not list the delivery schemas yet).
export type DeliveryStatus = 'DRAFT' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'PARTIALLY_DELIVERED' | 'RETRY_PENDING' | 'DELIVERED' | 'CANCELLED'
export type AttemptStatus = 'IN_PROGRESS' | 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' | 'CANCELLED'
export type FailureReason = 'CUSTOMER_ABSENT' | 'UNREACHABLE' | 'CUSTOMER_REFUSED' | 'DAMAGED' | 'WEATHER' | 'VEHICLE_ISSUE' | 'ADDRESS_ISSUE' | 'OTHER'
export type IncidentType = FailureReason
export type ResolutionType = 'RETRY_DELIVERY' | 'REPLACE_GOODS' | 'RETURN_TO_STORE' | 'WRITE_OFF' | 'CANCEL_REMAINDER' | 'NO_ACTION' | 'OTHER'

export interface StaffRef {
  userId: Uuid
  fullName: string
  phoneNumber: string | null
}

export interface DeliveryAddressResponse {
  recipientName: string | null
  recipientPhone: string | null
  addressLine: string | null
  ward: string | null
  district: string | null
  province: string | null
  latitude: number | null
  longitude: number | null
}

export interface DeliveryAllocation {
  id: Uuid
  inventoryLotId: Uuid
  lotNumber: string | null
  expiryDate: string | null
  allocatedBaseQuantity: number
  deliveredBaseQuantity: number
  releasedBaseQuantity: number
  status: 'ALLOCATED' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'RELEASED' | 'CANCELLED'
}

export interface DeliveryItem {
  id: Uuid
  orderItemId: Uuid
  sku: string
  productName: string
  packagingName: string
  plannedQuantity: number
  plannedBaseQuantity: number
  deliveredBaseQuantity: number
  cancelledBaseQuantity: number
  remainingBaseQuantity: number
  status: 'PENDING' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'CANCELLED' | 'PARTIALLY_CANCELLED'
  allocations: DeliveryAllocation[]
}

export interface DeliveryAttemptItem {
  allocationId: Uuid
  inventoryLotId: Uuid
  lotNumber: string | null
  attemptedBaseQuantity: number
  deliveredBaseQuantity: number
  failedBaseQuantity: number
}

export interface DeliveryAttempt {
  id: Uuid
  attemptNumber: number
  status: AttemptStatus
  attemptedBy: StaffRef
  startedAt: string
  completedAt: string | null
  receiverName: string | null
  proofImageUrl: string | null
  failureReasonCode: FailureReason | 'EXCHANGE_REFUSED' | null
  note: string | null
  saleStockMovementId: string | null
  items: DeliveryAttemptItem[]
}

/** GET /api/deliveries/{id} — the full delivery with lines, lots and attempts. */
export interface DeliveryResponse {
  issueStockMovementId?: string | null
  stockReturnedAt?: string | null
  payment?: { settlementType: 'FULL_PAYMENT' | 'CREDIT' | 'COD'; orderTotal: number; paidAmount: number; deliveryValue: number; amountToCollect: number; cashCollected: number; cashRemitted: number } | null
  id: Uuid
  deliveryNumber: string
  orderId: Uuid
  orderNumber: string
  status: DeliveryStatus
  assignedTo: StaffRef | null
  deliveryAddress: DeliveryAddressResponse
  scheduledAt: string | null
  dispatchedAt: string | null
  completedAt: string | null
  note: string | null
  createdBy: Uuid
  createdAt: string
  cancelledBy: Uuid | null
  cancelledAt: string | null
  cancelReason: string | null
  items: DeliveryItem[]
  attempts: DeliveryAttempt[]
  /** Cash the driver hands over with the replacement of an exchange at home (EXCHANGES.md). */
  cashRefund?: { refundId: Uuid; refundNumber: string; amount: number; status: string } | null
  /** One-trip exchange at home (EXCHANGES.md, 2026-12-07): the old goods to take back, cash due and who can decide. */
  exchange?: DeliveryExchange | null
}

export interface DeliveryExchange {
  exchangeId: Uuid
  returnNumber: string
  oldItems: { productName: string; packagingName: string; quantity: number }[]
  cashAtDoor: number
  deciders: { userId: Uuid; fullName: string; role: 'STORE_OWNER' | 'SALES_STAFF' }[]
}

/** Row of GET /api/deliveries — summary only; open the detail for lines and address. */
export interface DeliveryListItem {
  id: Uuid
  deliveryNumber: string
  orderId: Uuid
  orderNumber: string
  status: DeliveryStatus
  assignedTo: StaffRef | null
  recipientName: string
  province: string
  scheduledAt: string | null
  dispatchedAt: string | null
  completedAt: string | null
  itemCount: number
  createdAt: string
}

export interface DeliveryIncident {
  id: Uuid
  deliveryId: Uuid
  deliveryAttemptId: Uuid | null
  allocationId: Uuid | null
  incidentType: IncidentType
  affectedBaseQuantity: number | null
  description: string
  status: 'OPEN' | 'RESOLVED'
  resolutionType: ResolutionType | null
  resolutionNote: string | null
  evidenceImageUrl: string | null
  relatedStockMovementId: string | null
  reportedBy: string
  reportedAt: string
  resolvedBy: string | null
  resolvedAt: string | null
}

export interface CompleteAttemptRequest {
  codCashCollected?: number
  items?: { allocationId: string; deliveredBaseQuantity: number }[]
  receiverName?: string | null
  proofImageUrl?: string | null
  failureReasonCode?: FailureReason | 'EXCHANGE_REFUSED' | null
  note?: string | null
  /** Required while the delivery carries a PENDING cash refund and goods are handed over. */
  cashHandedOver?: boolean | null
  signatureImageUrl?: string | null
  /** One-trip exchange: the store owner or sales staff member who checked the old goods on the video call. */
  exchangeDecidedBy?: string | null
}

export interface CreateIncidentRequest {
  incidentType: IncidentType
  description: string
  deliveryAttemptId?: string
  allocationId?: string
  affectedBaseQuantity?: number
  evidenceImageUrl?: string
}

/** One position of the driver's phone (FLOW_2 §9a). */
export interface LocationPoint {
  latitude: number
  longitude: number
  accuracyMeters: number | null
  recordedAt: string
}

export interface GeoPoint {
  latitude: number
  longitude: number
}

/** One delivery attempt running now, for the store's map (GET /api/deliveries/live). */
export interface LiveDelivery {
  deliveryId: Uuid
  deliveryNumber: string
  orderId: Uuid
  orderNumber: string
  recipientName: string
  addressLine: string
  /** The delivery address; null when it has no coordinates. */
  destination: GeoPoint | null
  attemptId: Uuid
  attemptNumber: number
  startedAt: string
  driver: StaffRef | null
  /** null until the driver's phone has sent a first position. */
  lastPoint: LocationPoint | null
}

export interface ResolveIncidentRequest {
  resolutionType: ResolutionType
  resolutionNote?: string
  relatedStockMovementId?: string | null
}

/**
 * Damaged goods of an incident leave stock in one step (FLOW_2 §8, POST .../write-off). Lot and quantity come from the
 * incident; send them only when it has none. replacementLotId = another lot takes the damaged quantity on the delivery;
 * without it the same lot's free stock replaces the goods when it can, else the delivery is short.
 */
export interface WriteOffIncidentRequest {
  allocationId?: string | null
  baseQuantity?: number | null
  replacementLotId?: string | null
  note?: string | null
}

export const deliveriesApi = {
  getDrivers: () => api<StaffRef[]>('/api/deliveries/drivers'),
  updateSchedule: (id: string, data: { scheduledAt?: string | null; note?: string | null }) => api<DeliveryResponse>(`/api/deliveries/${id}/schedule`, { method: 'PUT', body: JSON.stringify(data) }),
  receiveRemainder: (id: string, reason: string) => api<DeliveryResponse>(`/api/deliveries/${id}/receive-remainder`, { method: 'POST', body: JSON.stringify({ reason, receivedAll: true }) }),
  createCodPayment: (id: string) => api<import('./paymentsApi').PayOsPaymentResponse>(`/api/deliveries/${id}/cod-payment`, { method: 'POST' }),
  create: (data: CreateDeliveryRequest) => {
    return api<DeliveryResponse>('/api/deliveries', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  getDeliveries: (params?: { page?: number; pageSize?: number; status?: string; orderId?: string; assignedToUserId?: string; fromDate?: string; toDate?: string; search?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams()
    if (params?.page) searchParams.append('page', params.page.toString())
    if (params?.pageSize) searchParams.append('pageSize', params.pageSize.toString())
    if (params?.status) searchParams.append('status', params.status)
    if (params?.orderId) searchParams.append('orderId', params.orderId)
    if (params?.assignedToUserId) searchParams.append('assignedToUserId', params.assignedToUserId)
    if (params?.fromDate) searchParams.append('fromDate', params.fromDate)
    if (params?.toDate) searchParams.append('toDate', params.toDate)
    if (params?.search) searchParams.append('search', params.search)
    const qs = searchParams.toString()
    return api<Paged<DeliveryListItem>>(`/api/deliveries${qs ? `?${qs}` : ''}`, { signal })
  },

  /** Q2: summaries of the deliveries of an order (no lines — open the detail for those). */
  getOrderDeliveries: (orderId: string) => {
    return api<DeliveryListItem[]>(`/api/orders/${orderId}/deliveries`)
  },

  getDeliveryDetail: (id: string) => {
    return api<DeliveryResponse>(`/api/deliveries/${id}`)
  },

  /** F2.8: every delivery attempt running now, with the driver's last position (polled every 15 s by the map). */
  getLiveDeliveries: (signal?: AbortSignal) => {
    return api<LiveDelivery[]>('/api/deliveries/live', { signal })
  },

  /** F2.8: the route of one attempt, oldest point first (at most the latest 2000). */
  getAttemptLocations: (deliveryId: string, attemptId: string, signal?: AbortSignal) => {
    return api<LocationPoint[]>(`/api/deliveries/${deliveryId}/attempts/${attemptId}/locations`, { signal })
  },

  cancelDelivery: (id: string, data: { reason: string }) => {
    return api<DeliveryResponse>(`/api/deliveries/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  cancelAttempt: (id: string, attemptId: string, data: { reason: string }) => {
    return api<DeliveryResponse>(`/api/deliveries/${id}/attempts/${attemptId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  assignDriver: (id: string, data: { assignedToUserId: string }) => {
    return api<DeliveryResponse>(`/api/deliveries/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  updateDeliveryLots: (deliveryId: string, itemId: string, lots: { inventoryLotId: string; baseQuantity: number }[]) => {
    return api<DeliveryResponse>(`/api/deliveries/${deliveryId}/items/${itemId}/lots`, {
      method: 'PUT',
      body: JSON.stringify({ lots }),
    })
  },

  dispatchDelivery: (id: string) => {
    return api<DeliveryResponse>(`/api/deliveries/${id}/dispatch`, {
      method: 'POST',
      body: '{}',
    })
  },

  // ── Attempt lifecycle (tài xế) ─────────────────────────────────────────────
  /** D2: Bắt đầu chuyến giao → tạo Attempt mới, trạng thái chuyển OUT_FOR_DELIVERY */
  startAttempt: (deliveryId: string) => {
    return api<DeliveryAttempt>(`/api/deliveries/${deliveryId}/attempts`, {
      method: 'POST',
      body: '{}',
    })
  },

  /** D2: Hoàn tất attempt — outcome: DELIVERED | PARTIAL | FAILED */
  completeAttempt: (deliveryId: string, attemptId: string, data: CompleteAttemptRequest) => {
    return api<DeliveryResponse>(`/api/deliveries/${deliveryId}/attempts/${attemptId}/complete`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  // ── Incidents ──────────────────────────────────────────────────────────────
  getIncidents: (id: string) => {
    return api<DeliveryIncident[]>(`/api/deliveries/${id}/incidents`)
  },

  /** D3: Tài xế báo sự cố trên đường (rách bao, tai nạn, khách từ chối...) */
  reportIncident: (deliveryId: string, data: CreateIncidentRequest) => {
    return api<DeliveryIncident>(`/api/deliveries/${deliveryId}/incidents`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  /** Agent: xử lý sự cố (RETRY_DELIVERY | RETURN_TO_STORE | CANCEL) */
  resolveIncident: (id: string, incidentId: string, resolution: ResolveIncidentRequest) => {
    return api<DeliveryIncident>(`/api/deliveries/${id}/incidents/${incidentId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(resolution),
    })
  },

  /** Agent: xuất hủy hàng hỏng của sự cố (tạo phiếu điều chỉnh kho DAMAGED và đóng sự cố trong một bước). */
  writeOffIncident: (id: string, incidentId: string, data: WriteOffIncidentRequest) => {
    return api<DeliveryIncident>(`/api/deliveries/${id}/incidents/${incidentId}/write-off`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  // ── File upload ────────────────────────────────────────────────────────────
  /** Upload ảnh bằng chứng giao hàng (multipart, tối đa 5 MB) */
  uploadProofPhoto: async (file: File): Promise<string> => {
    const token = localStorage.getItem('agrisage_token')
    const baseUrl = import.meta.env.VITE_API_URL || ''
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${baseUrl}/api/files/delivery-proofs`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      const message = res.status === 503 ? 'Kho ảnh tạm gián đoạn, vui lòng thử lại sau.' : (err.detail ?? err.title ?? 'Upload ảnh thất bại')
      throw new ApiError(res.status, err.title ?? res.statusText, message, err.errors, err.traceId)
    }
    // 201 { url, storageKey, sizeBytes } — only `url` is sent back in proofImageUrl / evidenceImageUrl.
    const json = await res.json()
    return json.url as string
  },
}
