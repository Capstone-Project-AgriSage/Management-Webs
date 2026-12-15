import { useEffect, useState } from 'react'
import { debtApi, type DebtEntryListItem } from '@/api/debtApi'

/**
 * The debts a farmer disputed that the store has not settled yet (status DISPUTED): how many there are and the first few,
 * so the debt page can say it on every tab. `reloadOn` is whatever the page reloads with; a failure leaves the notice out,
 * it is a hint and nothing depends on it.
 */
export function useDisputedEntries(reloadOn: unknown, enabled = true): { total: number; items: DebtEntryListItem[] } {
  const [state, setState] = useState<{ total: number; items: DebtEntryListItem[] }>({ total: 0, items: [] })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    debtApi
      .getEntries({ status: 'DISPUTED', pageSize: 6, sortBy: 'CreatedAt', descending: true })
      .then((page) => !cancelled && setState({ total: page.totalCount, items: page.items }))
      .catch(() => !cancelled && setState({ total: 0, items: [] }))
    return () => {
      cancelled = true
    }
  }, [reloadOn, enabled])
  return enabled ? state : { total: 0, items: [] }
}
