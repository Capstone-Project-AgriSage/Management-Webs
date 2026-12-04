/** Convert decimal management quantities without rounding stock to a different whole base quantity. */
export function planningQuantityToBase(value: string, conversion: number): number | null {
  const text = value.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || !Number.isSafeInteger(conversion) || conversion < 1) return null
  const [whole, fraction = ''] = text.split('.')
  const numerator = BigInt((whole || '0') + fraction) * BigInt(conversion)
  const denominator = 10n ** BigInt(fraction.length)
  if (numerator % denominator !== 0n || numerator / denominator > BigInt(Number.MAX_SAFE_INTEGER)) return null
  return Number(numerator / denominator)
}

export function planningQuantityInput(base: number | null | undefined, conversion: number): string {
  return base == null ? '' : String(base / conversion)
}
