import type { CreditPlanType } from '@/api/creditPlansApi'
import type { DebtInterestInfo } from '@/api/debtApi'

export const planLabel = (plan: CreditPlanType, installments: number) =>
  plan === 'END_OF_MONTH' ? 'Trả cuối tháng' : plan === 'SEASON_END' ? 'Trả cuối vụ' : installments > 1 ? `Trả góp ${installments} kỳ` : 'Trả một lần sau 1 tháng'

/** "1,5%": rates are percent per month. */
export const formatRate = (rate: number) => `${rate.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`

/** "Trả góp 6 kỳ · Kỳ 2/6"; empty for a debt that has no plan (manual, or from before the plans). */
export const entryPlanText = (interest?: DebtInterestInfo | null) =>
  !interest?.planType ? ''
    : planLabel(interest.planType, interest.installmentCount) + (interest.installmentCount > 1 ? ` · Kỳ ${interest.installmentNumber}/${interest.installmentCount}` : '')

/** Only a season-end debt, or one without a plan, can be extended to another season. */
export const canExtend = (interest?: DebtInterestInfo | null) => !interest?.planType || interest.planType === 'SEASON_END'

/** All interest added to a debt so far: in the term and for being late. */
export const chargedInterest = (entry: { interest?: DebtInterestInfo | null }) =>
  (entry.interest?.interestAmount ?? 0) + (entry.interest?.overdueInterestAmount ?? 0)
