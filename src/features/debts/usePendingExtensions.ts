import { useEffect, useState } from 'react'
import { debtApi, type DebtExtensionRequest } from '@/api/debtApi'

/**
 * The farmers' open requests to extend a debt, by debt entry id, so a list can mark the entries that wait for an answer.
 * `reloadOn` is whatever the page reloads with (its list of entries): a new list asks again. A failure leaves the list
 * unmarked: the tag is a hint, never needed to work.
 */
export function usePendingExtensions(reloadOn: unknown, enabled = true): Record<string, DebtExtensionRequest> {
  const [byEntry, setByEntry] = useState<Record<string, DebtExtensionRequest>>({})
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    debtApi
      .getExtensionRequests({ status: 'PENDING' })
      .then((list) => {
        if (cancelled) return
        const map: Record<string, DebtExtensionRequest> = {}
        for (const r of list) map[r.debtEntryId] = r
        setByEntry(map)
      })
      .catch(() => !cancelled && setByEntry({}))
    return () => {
      cancelled = true
    }
  }, [reloadOn, enabled])
  return enabled ? byEntry : {}
}
