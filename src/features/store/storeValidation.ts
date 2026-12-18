import type { StoreInput } from '@/api/storeApi'

export type StoreField = keyof StoreInput
export type StoreErrors = Partial<Record<StoreField, string>>

// Same rules as the API validator (STORE.md): three required fields; optional fields are checked only when they have a value.
export function validateStore(input: StoreInput): StoreErrors {
  const errors: StoreErrors = {}
  const name = input.name.trim(), address = input.addressLine.trim(), province = input.province.trim()
  if (!name) errors.name = 'Nhập tên cửa hàng.'
  else if (name.length > 200) errors.name = 'Tên cửa hàng tối đa 200 ký tự.'
  if (!address) errors.addressLine = 'Nhập địa chỉ.'
  else if (address.length > 500) errors.addressLine = 'Địa chỉ tối đa 500 ký tự.'
  if (!province) errors.province = 'Nhập tỉnh/thành.'
  else if (province.length > 150) errors.province = 'Tỉnh/thành tối đa 150 ký tự.'
  if (input.ward.trim().length > 150) errors.ward = 'Phường/xã tối đa 150 ký tự.'
  if (input.district.trim().length > 150) errors.district = 'Quận/huyện tối đa 150 ký tự.'
  const phone = input.phoneNumber.trim()
  if (phone && (phone.length < 8 || phone.length > 20 || !/^[0-9+().\- ]+$/.test(phone) || [...phone].filter(c => c >= '0' && c <= '9').length < 8))
    errors.phoneNumber = 'Số điện thoại chỉ gồm số, khoảng trắng và + - . ( ), từ 8 đến 20 ký tự.'
  const email = input.email.trim()
  if (email && email.length > 255) errors.email = 'Email tối đa 255 ký tự.'
  else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Email không hợp lệ.'
  const tax = input.taxCode.trim()
  if (tax && !/^[0-9][0-9-]{8,12}[0-9]$/.test(tax)) errors.taxCode = 'Mã số thuế chỉ gồm số và dấu gạch ngang, từ 10 đến 14 ký tự.'
  return errors
}

export const emptyStoreInput: StoreInput = { name: '', addressLine: '', province: '', ward: '', district: '', phoneNumber: '', email: '', taxCode: '' }
