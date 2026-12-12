/** A1: what returns, reductions and write-offs took off a debt, so original = paid + reduced + outstanding. An older server
 * sends no field: what payments do not explain is that. */
export const reducedOf = (e: { originalAmount: number; totalPaid: number; outstandingAmount: number; reducedAmount?: number }) =>
  e.reducedAmount ?? Math.max(0, e.originalAmount - e.totalPaid - e.outstandingAmount)

/** The "Ngoài vụ mùa" choice of a season filter: entries collected outside any season. */
export const NO_SEASON = 'none'
