import { api } from './client'
import type { CounterSaleRequest, CounterSalePreviewResponse, CounterSaleResponse } from './types'

import type { CreateOrderRequest } from './ordersApi'
import type { OrderResponse } from './types'
export const counterSalesApi = {
  checkout: (data: { order: CreateOrderRequest; operationKey: string; collectCash?: boolean; handOver?: boolean; defer?: boolean }) =>
    api<OrderResponse>('/api/counter-sales/checkout', { method: 'POST', body: JSON.stringify(data) }),
  finish: (id: string, data: { collectCash?: boolean; handOver?: boolean }) =>
    api<OrderResponse>(`/api/counter-sales/${id}/finish`, { method: 'POST', body: JSON.stringify(data) }),
  preview: (data: CounterSaleRequest) => {
    return api<CounterSalePreviewResponse>('/api/counter-sales/preview', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
  
  sell: (data: CounterSaleRequest & { operationKey?: string }) => {
    return api<CounterSaleResponse>('/api/counter-sales', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  }
}
