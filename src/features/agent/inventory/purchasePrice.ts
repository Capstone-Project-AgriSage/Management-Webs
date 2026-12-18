/** Keep estimated VND purchase prices consistent with the backend's rounding rule. */
export function roundPurchasePrice(value: number): number {
  return value <= 0 ? 0 : Math.max(1000, Math.round(value / 1000) * 1000)
}
