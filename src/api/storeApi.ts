import { api } from './client'

/** The active store's details (STORE.md): read STORE.READ (Admin, Store Owner, Sales Staff), update STORE.UPDATE (Admin, Store Owner). */
export interface StoreInfo {
  id: string
  code: string
  name: string
  addressLine: string
  ward: string | null
  district: string | null
  province: string
  phoneNumber: string | null
  email: string | null
  taxCode: string | null
  status: string
  updatedAt: string
}

/** Optional fields are sent as empty text to clear them; the API stores them as empty. */
export interface StoreInput {
  name: string
  addressLine: string
  province: string
  ward: string
  district: string
  phoneNumber: string
  email: string
  taxCode: string
}

export const storeApi = {
  get: (signal?: AbortSignal) => api<StoreInfo>('/api/store', { signal }),
  update: (input: StoreInput) => api<StoreInfo>('/api/store', { method: 'PUT', body: JSON.stringify(input) }),
}
