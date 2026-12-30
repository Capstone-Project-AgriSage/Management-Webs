import type { AllocationPreview } from '@/api/debtApi'

export function completePreview(p: AllocationPreview | null | undefined, amount: number): p is AllocationPreview {
  if (!p || !Number.isSafeInteger(amount) || amount <= 0 || !Array.isArray(p.allocations) || !p.allocations.length) return false
  const ids = new Set<string>()
  let applied = 0
  for (const line of p.allocations) {
    if (!line?.debtEntryId || ids.has(line.debtEntryId) || !Number.isSafeInteger(line.allocatedAmount)
      || !Number.isSafeInteger(line.outstandingAmount) || line.allocatedAmount <= 0 || line.allocatedAmount > line.outstandingAmount) return false
    ids.add(line.debtEntryId)
    applied += line.allocatedAmount
  }
  return applied === amount && p.amount === amount && p.unallocatedAmount === 0 && Number.isSafeInteger(p.accountVersion)
    && [p.principalBefore, p.interestBefore, p.overdueInterestBefore, p.toOverdueInterest, p.toInterest, p.toPrincipal]
      .every(n => n != null && Number.isSafeInteger(n) && n >= 0)
    && p.toInterest! + p.toPrincipal! === amount && p.toInterest! >= p.toOverdueInterest
    && p.toPrincipal! <= p.principalBefore && p.toOverdueInterest <= p.overdueInterestBefore
    && p.toInterest! - p.toOverdueInterest <= p.interestBefore
}
