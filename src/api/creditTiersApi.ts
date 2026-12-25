import { api } from './client'
import type { PagedResult } from './types'

import type { CustomerReference } from './customersApi'

export type { CustomerReference }

interface TierRestrictions {
  months: number[] | null
  staffExtensions: number | null
  useStoreFreeMonths: boolean
}

export interface CreditTierResponse {
  restrictions?: TierRestrictions
  id: string
  code: string
  name: string
  description?: string
  defaultCreditLimit: number
  defaultPaymentTermDays: number
  isActive: boolean
  profileCount: number
  /** First months of a credit order without interest (1 to 3). */
  interestFreeMonths: number
  /** The tier's own rates in percent a month; null = the store's rates. 0 = no interest of that kind. */
  monthlyInterestRate?: number | null
  overdueMonthlyRate?: number | null
  groups?: CustomerReference[]
}

/** A null rate uses the store's. Omitted on update keeps the saved rates. */
export interface CreditTierInterestRates {
  monthlyInterestRate: number | null
  overdueMonthlyRate: number | null
}

export interface CreditTierRequest {
  restrictions?: TierRestrictions
  reason?: string
  code?: string
  name: string
  description?: string
  defaultCreditLimit: number
  defaultPaymentTermDays: number
  interestFreeMonths?: number
  interestRates?: CreditTierInterestRates
}

export const creditTiersApi = {
  getCreditTiers: (params?: { page?: number; pageSize?: number; search?: string; isActive?: boolean }) => {
    const searchParams = new URLSearchParams()
    if (params?.page) searchParams.append('Page', params.page.toString())
    if (params?.pageSize) searchParams.append('PageSize', params.pageSize.toString())
    if (params?.search) searchParams.append('Search', params.search)
    if (params?.isActive !== undefined) searchParams.append('IsActive', params.isActive.toString())
    
    return api<PagedResult<CreditTierResponse>>(`/api/credit-tiers?${searchParams.toString()}`)
  },
  
  getCreditTierById: (id: string) => {
    return api<CreditTierResponse>(`/api/credit-tiers/${id}`)
  },
  
  createCreditTier: (data: CreditTierRequest) => {
    return api<CreditTierResponse>('/api/credit-tiers', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },
  
  /** Code is immutable; changing a tier never changes existing profiles or confirmed orders (FLOW_3 §4.1). */
  updateCreditTier: (id: string, data: Omit<CreditTierRequest, 'code'>) => {
    return api<CreditTierResponse>(`/api/credit-tiers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    })
  },
  
  activateCreditTier: (id: string) => {
    return api<CreditTierResponse>(`/api/credit-tiers/${id}/activate`, { method: 'POST' })
  },
  
  deactivateCreditTier: (id: string) => {
    return api<CreditTierResponse>(`/api/credit-tiers/${id}/deactivate`, { method: 'POST' })
  }
}
