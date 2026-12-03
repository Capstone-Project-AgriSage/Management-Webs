// The store's return and exchange policy (FLOW_4 §6, 2026-12-03): goods come back within 30 days of receipt and in
// whole selling units per product (the lines may split a unit across lots). The server enforces it; staff forms say it
// up front.

export const RETURN_WINDOW_DAYS = 30

/** "yyyy-MM-dd" → "dd/mm/yyyy". */
export const dayText = (iso?: string | null) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : null)

/** The products whose entered quantity is not a whole number of selling units, with what is wrong. */
export function partialUnits(
  entries: { orderItemId: string; productName: string; conversionToBase: number; quantity: number }[],
  packagingOf: (orderItemId: string) => string | undefined,
): Record<string, string> {
  const totals = new Map<string, { name: string; conversion: number; sum: number }>()
  for (const e of entries) {
    const t = totals.get(e.orderItemId) ?? { name: e.productName, conversion: e.conversionToBase, sum: 0 }
    t.sum += e.quantity
    totals.set(e.orderItemId, t)
  }
  const problems: Record<string, string> = {}
  for (const [id, t] of totals) {
    if (t.conversion > 1 && t.sum > 0 && t.sum % t.conversion !== 0)
      problems[id] = `${t.name}: tổng phải là bội của ${t.conversion} (nguyên ${packagingOf(id) ?? 'quy cách bán'}); đang nhập ${t.sum}.`
  }
  return problems
}

/** The server's refusals of the policy, in Vietnamese; null for any other error. */
export function policyMessage(err: unknown, verb: 'trả' | 'đổi'): string | null {
  const text = err instanceof Error ? `${err.message} ${(err as { detail?: string }).detail ?? ''}` : ''
  if (text.includes('return window')) return `Đã quá ${RETURN_WINDOW_DAYS} ngày kể từ ngày khách nhận hàng nên không còn ${verb} được (chính sách cửa hàng).`
  if (text.includes('whole selling units')) return `Chỉ nhận ${verb} nguyên quy cách bán (nguyên bao, chai…): tổng số lượng của mỗi sản phẩm phải là bội của quy cách.`
  return null
}
