import { returnsApi, type PickupAddressInput, type SalesReturn } from '@/api/returnsApi'
import { COLLECTION_METHOD_LABEL } from './returnLabels'

/** The words of ReturnCollectionPanel: a sales return's, or an exchange's (exchange at home). */
export interface CollectionText {
  region: string
  title: string
  methodLabel: Record<'STORE_DROP_OFF' | 'STAFF_PICKUP', string>
  dropOff: string
  dropOffConfirm: string
  dropOffDone: string
  toPickup: string
  toPickupTitle: string
  toPickupDone: string
  receiveButton: string
}

/** The calls and permission codes behind ReturnCollectionPanel: a sales return's own, or an exchange's (exchange at home). */
export interface CollectionActions<T> {
  assignPickup: (storeMemberId: string, extra: { scheduledAt: string | null; note: string | null }) => Promise<T>
  cancelPickup: (reason: string) => Promise<T>
  toDropOff: () => Promise<T>
  toPickup: (address: PickupAddressInput) => Promise<T>
  assignCode: string
  changeCode: string
  text: CollectionText
}

export function returnCollectionActions(ret: SalesReturn): CollectionActions<SalesReturn> {
  return {
    assignPickup: (member, extra) => returnsApi.assignPickup(ret.id, member, extra),
    cancelPickup: (reason) => returnsApi.cancelPickup(ret.id, reason),
    toDropOff: () => returnsApi.changeCollectionMethod(ret.id, { collectionMethod: 'STORE_DROP_OFF' }),
    toPickup: (pickupAddress) => returnsApi.changeCollectionMethod(ret.id, { collectionMethod: 'STAFF_PICKUP', pickupAddress }),
    assignCode: 'RETURNS.APPROVE',
    changeCode: 'RETURNS.RECEIVE',
    text: {
      region: 'Lấy hàng trả',
      title: 'Cách nhận hàng trả',
      methodLabel: COLLECTION_METHOD_LABEL,
      dropOff: 'Khách tự mang hàng đến',
      dropOffConfirm: 'Chuyển sang khách mang đến',
      dropOffDone: 'Đã chuyển sang khách tự mang hàng đến',
      toPickup: 'Cử nhân viên đến lấy',
      toPickupTitle: 'Cử nhân viên đến lấy hàng',
      toPickupDone: 'Đã chuyển sang nhân viên đến lấy',
      receiveButton: 'Đã nhận hàng trả về',
    },
  }
}
