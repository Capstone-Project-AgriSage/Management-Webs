import { useEffect, useState } from 'react'
import { debtApi } from '@/api/debtApi'

// The overview only needs the count. The review queue fetches the matching records.
export function useDisputedEntries(reloadOn: unknown, enabled = true) {
  const [total, setTotal] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    debtApi
      .getEntries({ status: 'DISPUTED', pageSize: 1 })
      .then((page) => !cancelled && setTotal(page.totalCount))
      .catch(() => !cancelled && setTotal(0))
    return () => {
      cancelled = true
    }
  }, [reloadOn, enabled])
  return { total: enabled ? total : 0 }
}
