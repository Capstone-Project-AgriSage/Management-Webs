import { useEffect, useState } from 'react'
import { exchangesApi } from '@/api/exchangesApi'

/** Eligibility is rechecked by the server under the order lock when creating. */
export function useExchangeEligibility(orderIds: string[], enabled: boolean) {
  const [states, setStates] = useState<Record<string, { allowed: boolean; reason: string }>>({})
  const key = orderIds.join(',')
  useEffect(() => {
    if (!enabled || !key) return
    let active = true
    Promise.all(key.split(',').map(async id => {
      try {
        const result = await exchangesApi.exchangeable(id)
        const reason = result.exchangeBlockedReason || (!result.items.some(i => i.returnableBaseQuantity > 0 && i.sources.some(s => s.returnableBaseQuantity > 0)) ? 'Không còn số lượng đủ điều kiện đổi.' : '')
        return [id, { allowed: !reason, reason }] as const
      } catch { return [id, { allowed: false, reason: 'Chưa kiểm tra được điều kiện đổi hàng.' }] as const }
    })).then(rows => { if (active) setStates(Object.fromEntries(rows)) })
    return () => { active = false }
  }, [key, enabled])
  return states
}
