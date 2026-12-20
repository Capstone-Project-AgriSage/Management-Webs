import type { CatalogProductDetail, OrderItemRequest } from '@/api/types'
import type { CustomerResponse, AddressResponse } from '@/api/customersApi'
import type { CreditSummary } from '@/api/customerCreditApi'
import type { CreateOrderRequest, DeliveryAddressRequest } from '@/api/ordersApi'
import { ApiError } from '@/api/client'
import type { CreditPlanChoice } from '@/api/creditPlansApi'

// The order being put together at the counter (FE_GUIDE_FLOW_1 §M3/§M7, FLOW_3 §5).

export interface CartItem {
  product: CatalogProductDetail
  packagingId: string
  packagingName: string
  /** Base units in one pack (lots and stock are counted in base units). */
  conversionToBase: number
  quantity: number
  /** Walk-in catalogue price, shown until the server preview answers. */
  price: number
  discount?: { type: 'PERCENT' | 'AMOUNT'; value: number; reason: string }
}

export type DraftCustomer =
  | { kind: 'WALK_IN'; name: string; phone: string }
  /** customer is null until the staff picks someone. */
  | { kind: 'REGISTERED'; customer: CustomerResponse | null; credit: CreditSummary | null; addresses: AddressResponse[] }

export interface DraftAddress {
  /** A saved address of the registered customer, or null to type one. */
  addressId: string | null
  recipientName: string
  recipientPhone: string
  addressLine: string
  ward: string
  district: string
  province: string
}

/** The plan chosen for a credit sale, remembered with what it was quoted for. */
export type DraftPlan = CreditPlanChoice & { farmerProfileId: string; amount: number }

export interface OrderDraft {
  creditPlan: DraftPlan | null
  /** The owner's reason to sell on credit although the customer has overdue debt; blank otherwise. */
  overdueReason: string
  customer: DraftCustomer
  settlementType: 'FULL_PAYMENT' | 'CREDIT'
  paymentTiming: 'PREPAID' | 'COD'
  fulfillmentType: 'PICKUP' | 'DELIVERY'
  address: DraftAddress
  note: string
}

export const EMPTY_ADDRESS: DraftAddress = { addressId: null, recipientName: '', recipientPhone: '', addressLine: '', ward: '', district: '', province: '' }

export const newDraft = (): OrderDraft => ({
  customer: { kind: 'WALK_IN', name: '', phone: '' },
  settlementType: 'FULL_PAYMENT',
  paymentTiming: 'PREPAID',
  fulfillmentType: 'PICKUP',
  address: EMPTY_ADDRESS,
  note: '',
  creditPlan: null,
  overdueReason: '',
})

export const MAX_LINES = 100
export const MAX_NOTE = 1000

export function toItemRequests(items: CartItem[]): OrderItemRequest[] {
  return items.map((i) => ({
    storeProductId: i.product.id,
    productPackagingId: i.packagingId,
    quantity: i.quantity,
    ...(i.discount ? { discount: i.discount } : {}),
  }))
}

export function discountedUnitPrice(listed: number, discount?: CartItem['discount']) {
  if (!discount) return listed
  const amount = discount.type === 'PERCENT' ? Math.floor(listed * discount.value / 100 + 1e-7) : discount.value
  return listed - amount
}

/** Customer fields shared by the preview, the quick sale and the order. */
export function customerFields(customer: DraftCustomer) {
  return customer.kind === 'REGISTERED'
    ? { customerType: 'REGISTERED' as const, farmerProfileId: customer.customer?.id ?? null }
    : { customerType: 'WALK_IN' as const, customerName: customer.name.trim() || null, customerPhone: customer.phone.trim() || null }
}

/** Credit can be offered only to a registered customer whose credit profile is active. */
export function creditUsable(customer: DraftCustomer): boolean {
  return customer.kind === 'REGISTERED' && customer.credit?.status === 'ACTIVE'
}

/** Field errors of the order options; empty when the draft can be sent. */
export function validateDraft(draft: OrderDraft, total: number): Record<string, string> {
  const e: Record<string, string> = {}
  if (draft.customer.kind === 'REGISTERED' && !draft.customer.customer) e.customer = 'Chọn khách quen.'
  if (draft.settlementType === 'CREDIT' && !creditUsable(draft.customer)) e.settlementType = 'Khách này chưa được mua chịu.'
  if (draft.settlementType === 'CREDIT' && !e.settlementType) {
    const plan = draft.creditPlan
    const current = plan && plan.amount === total && draft.customer.kind === 'REGISTERED' && plan.farmerProfileId === draft.customer.customer?.id
    if (!current) e.creditPlan = 'Chọn cách trả cho đơn mua chịu.'
    else if (!plan.termsAccepted) e.creditPlan = 'Đọc lịch trả và điều khoản cho khách rồi đánh dấu đồng ý.'
  }
  if (draft.fulfillmentType === 'DELIVERY' && draft.customer.kind === 'WALK_IN') e.fulfillmentType = 'Khách lẻ chỉ nhận hàng tại quầy.'
  if (draft.note.length > MAX_NOTE) e.note = `Ghi chú tối đa ${MAX_NOTE} ký tự.`
  if (draft.fulfillmentType === 'DELIVERY' && !draft.address.addressId) {
    const a = draft.address
    if (!a.recipientName.trim()) e.recipientName = 'Nhập tên người nhận.'
    if (!a.recipientPhone.trim()) e.recipientPhone = 'Nhập số điện thoại người nhận.'
    if (!a.addressLine.trim()) e.addressLine = 'Nhập địa chỉ.'
    if (!a.province.trim()) e.province = 'Nhập tỉnh/thành phố.'
  }
  return e
}

export function toCreateRequest(draft: OrderDraft, items: CartItem[]): CreateOrderRequest {
  const delivery = draft.fulfillmentType === 'DELIVERY'
  const a = draft.address
  const typed: DeliveryAddressRequest = {
    recipientName: a.recipientName.trim(),
    recipientPhone: a.recipientPhone.trim(),
    addressLine: a.addressLine.trim(),
    ward: a.ward.trim() || null,
    district: a.district.trim() || null,
    province: a.province.trim(),
  }
  return {
    ...customerFields(draft.customer),
    settlementType: delivery && draft.settlementType === 'FULL_PAYMENT' && draft.paymentTiming === 'COD' ? 'COD' : draft.settlementType,
    fulfillmentType: draft.fulfillmentType,
    note: draft.note.trim() || null,
    ...(delivery ? (a.addressId ? { addressId: a.addressId } : { deliveryAddress: typed }) : {}),
    items: toItemRequests(items),
    ...(draft.settlementType === 'CREDIT' && draft.creditPlan ? { creditPlan: toChoice(draft.creditPlan) } : {}),
    ...(draft.settlementType === 'CREDIT' && draft.overdueReason.trim() ? { overdueCreditReason: draft.overdueReason.trim() } : {}),
  }
}

const toChoice = ({ plan, installments, termsAccepted, termsKey }: DraftPlan): CreditPlanChoice => ({ plan, installments, termsAccepted, termsKey })

export const CREDIT_REASON: Record<string, string> = {
  INSUFFICIENT_CREDIT: 'Vượt hạn mức mua chịu còn lại của khách.',
  CREDIT_DISABLED: 'Khách chưa được mở mua chịu, hoặc tín dụng đang tạm dừng / bị khoá.',
  NO_CREDIT_LIMIT: 'Hạn mức mua chịu của khách đang là 0.',
  NO_CREDIT_TERM: 'Khách chưa có hạng tín dụng (kỳ hạn trả).',
  OVERDUE_DEBT: 'Khách có khoản quá hạn vượt ngưỡng. Thu khoản này hoặc chủ cửa hàng ghi lý do để cho mua chịu đơn này.',
  TERMS_CHANGED: 'Điều khoản mua chịu vừa đổi. Đọc lại lịch trả cho khách rồi đánh dấu đồng ý lại.',
  AMOUNT_TOO_SMALL: 'Đơn quá nhỏ cho số kỳ đã chọn. Chọn lại cách trả.',
  NO_OPEN_SEASON: 'Không còn vụ đang nhận đơn. Chọn cách trả khác.',
}

/** A readable reason for a refused credit order ("Credit refused: INSUFFICIENT_CREDIT"), or null for other errors. */
export function creditRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null
  const code = err.errors?.creditPlan?.[0] ?? err.errors?.credit?.[0] ?? /Credit refused: (\w+)/.exec(err.detail ?? '')?.[1]
  return code ? CREDIT_REASON[code] ?? `Không được mua chịu (${code}).` : null
}
