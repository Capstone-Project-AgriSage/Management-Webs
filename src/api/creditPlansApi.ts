import { api } from './client'

// How a credit order is paid (backend FLOW_3 "Credit plans and interest"). Rates are percent per month.

export type CreditPlanType = 'END_OF_MONTH' | 'INSTALLMENTS' | 'SEASON_END'

export interface CreditPayment { number: number; dueDate: string; principal: number; interest: number; total: number }

export interface CreditPlanOption {
  plan: CreditPlanType
  installments: number
  available: boolean
  unavailableReason: 'AMOUNT_TOO_SMALL' | 'NO_OPEN_SEASON' | null
  totalInterest: number
  totalAmount: number
  payments: CreditPayment[]
  season?: { id: string; code: string; name: string } | null
}

/** Payments as if the goods were received today and everything is paid on time. */
export interface CreditPlanQuote {
  interestFreeMonths: number
  monthlyInterestRate: number
  overdueMonthlyRate: number
  minInstallmentPrincipal: number
  termsKey: string
  eligible: boolean
  reasonCode: string
  availableCredit: number
  overdueAmount: number
  /** New credit is refused once a debt is more than this many days overdue. */
  cutoffDay?: number
  overdueCreditBlockDays?: number
  plans: CreditPlanOption[]
}

/** The plan an order was accepted with. `payments` is empty once goods were received: the debts are the schedule then. */
export interface OrderCreditPlan { plan: CreditPlanType; installments: number; payments: CreditPayment[] }

export interface CreditPlanChoice {
  plan: CreditPlanType
  installments?: number
  termsAccepted: boolean
  /** Of the quote shown; the server answers TERMS_CHANGED when the store's terms are no longer these. */
  termsKey: string
}

export const creditPlansApi = {
  quote: (farmerProfileId: string, amount: number) =>
    api<CreditPlanQuote>(`/api/customers/${farmerProfileId}/credit-plans/quote`, { method: 'POST', body: JSON.stringify({ amount }) }),
}
