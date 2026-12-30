import { api, toQuery } from './client'

export interface DeliveryReportRow {
  key: string
  label: string
  deliveries: number
  attempts: number
  successful: number
  partial: number
  failed: number
  successRate: number
}

export interface FailureReasonStat {
  code: string
  count: number
}

export interface IncidentStat {
  incidentType: string
  open: number
  resolved: number
}

export interface DeliveryReportResponse {
  fromDate: string
  toDate: string
  groupBy: 'STAFF' | 'DAY'
  rows: DeliveryReportRow[]
  failureReasons: FailureReasonStat[]
  incidents: IncidentStat[]
  totals: {
    deliveries: number
    attempts: number
    successful: number
    partial: number
    failed: number
    successRate: number
  }
}

/** Debt by season (FE_GUIDE_FLOW_3 §4.7). origin = debt born in the season; collection = debt collected in it now. */
export interface DebtBySeasonItem {
  season: { id: string; code: string; name: string }
  harvestStart: string
  paymentDueDate: string
  status: 'PLANNED' | 'OPEN' | 'HARVESTING' | 'COLLECTING' | 'CLOSED'
  closedAt: string | null
  /** A closed season shows the figures recorded when it closed. */
  isFrozen: boolean
  /** originated - collected - returned - reduced - cancelled = outstanding; carriedOver is the part now collected in a later season. */
  origin: { originatedAmount: number; interestAmount?: number; collectedAmount: number; returnedAmount: number; reducedAmount: number; cancelledAmount: number; carriedOverAmount: number; outstandingAmount: number; entryCount: number; customerCount: number }
  collection: { carriedInAmount: number; toCollectAmount: number; openEntryCount: number }
}

export const reportsApi = {
  getDeliveryReports: (params: { fromDate: string; toDate: string; groupBy?: 'STAFF' | 'DAY' }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams()
    searchParams.append('fromDate', params.fromDate)
    searchParams.append('toDate', params.toDate)
    if (params.groupBy) searchParams.append('groupBy', params.groupBy)

    return api<DeliveryReportResponse>(`/api/reports/deliveries?${searchParams.toString()}`, { signal })
  },

  /** FLOW_3 §8 (Manage): asOf = Vietnam day, default today. */
  getDebtBySeason: (params: { year?: number; page?: number; pageSize?: number } = {}, signal?: AbortSignal) =>
    api<{ items: DebtBySeasonItem[]; page: number; pageSize: number; totalCount: number; totalPages: number }>(`/api/reports/debt-by-season${toQuery(params)}`, { signal }),
  getDebtAging: (params: { asOf?: string; customerGroupId?: string } = {}, signal?: AbortSignal) =>
    api<DebtAgingReport>(`/api/reports/debt-aging${toQuery({ asOf: params.asOf, customerGroupId: params.customerGroupId })}`, { signal }),

  /** ≤ 366 days; groupBy DAY (default) | METHOD | STAFF. */
  getDebtCollections: (params: { fromDate: string; toDate: string; groupBy?: 'DAY' | 'METHOD' | 'STAFF' }, signal?: AbortSignal) =>
    api<DebtCollectionReport>(`/api/reports/debt-collections${toQuery({ fromDate: params.fromDate, toDate: params.toDate, groupBy: params.groupBy })}`, { signal }),

  getDebtByGroup: (signal?: AbortSignal) => api<DebtByGroupReport>('/api/reports/debt-by-customer-group', { signal }),
}

export interface AgingBuckets {
  notDue: number
  days1To30: number
  days31To60: number
  days61To90: number
  over90: number
  total: number
}

export interface DebtAgingReport {
  asOf: string
  rows: (AgingBuckets & { farmerProfileId: string; fullName: string | null; phoneNumber: string | null; customerGroup: { id: string; code: string | null; name: string | null } | null })[]
  totals: AgingBuckets
}

export interface DebtCollectionRow {
  key: string | null
  label: string | null
  paymentCount: number
  collectedAmount: number
}

export interface Receipt {
  paymentNumber: string
  day: string
  farmerProfileId: string
  fullName: string
  customerGroup: { id: string; name: string } | null
  method: string
  staffId: string | null
  staffName: string
  amount: number
}

export interface DebtCollectionReport {
  receipts?: Receipt[]
  fromDate: string
  toDate: string
  groupBy: string
  rows: DebtCollectionRow[]
  totals: DebtCollectionRow
}

export interface DebtByGroupReport {
  rows: {
    customerGroup: { id: string; code: string | null; name: string | null } | null
    members?: {
      farmerProfileId: string
      fullName: string
      creditTier: { id: string; name: string } | null
      usedCredit?: number
      availableCredit?: number
      outstanding: number
      overdueAmount: number
      creditLimit: number
    }[]
    customersWithDebt: number
    outstanding: number
    overdueAmount: number
    totalCreditLimit: number
    /** used credit ÷ total limit; null when the limit total is 0. */
    utilization: number | null
  }[]
}
