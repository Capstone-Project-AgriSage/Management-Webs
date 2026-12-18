import { api } from './client'
export interface CounterDiscountPolicy { staffMaxDiscountPercent: number; updatedAt: string }
export const counterDiscountPolicyApi = {
  get: () => api<CounterDiscountPolicy>('/api/counter-sales/discount-policy'),
  update: (staffMaxDiscountPercent: number, expectedUpdatedAt: string) => api<CounterDiscountPolicy>('/api/counter-sales/discount-policy', {
    method: 'PUT', body: JSON.stringify({ staffMaxDiscountPercent, expectedUpdatedAt }),
  }),
}
