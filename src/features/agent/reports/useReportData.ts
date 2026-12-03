import { useCallback, useEffect, useRef, useState } from 'react'
import { describeError } from '@/api/client'

/** The caller memoizes load. Cancel superseded requests and hide results from the previous filters. */
export function useReportData<T>(load: (signal: AbortSignal) => Promise<T>, problem: string | null = null, backgroundRefresh = false) {
  const [revision, setRevision] = useState(0)
  const refreshTimer = useRef<number | undefined>(undefined)
  const refresh = useCallback(() => {
    if (!backgroundRefresh) {
      setRevision(value => value + 1)
      return
    }
    // A local write, a realtime event and a tab resync can arrive together.
    if (refreshTimer.current !== undefined) return
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = undefined
      setRevision(value => value + 1)
    }, 250)
  }, [backgroundRefresh])
  useEffect(() => {
    window.addEventListener('agrisage-business-data-changed', refresh)
    return () => {
      window.removeEventListener('agrisage-business-data-changed', refresh)
      window.clearTimeout(refreshTimer.current)
      refreshTimer.current = undefined
    }
  }, [refresh])
  const [result, setResult] = useState<{ load: typeof load; revision: number; data: T | null; error: string | null } | null>(null)
  useEffect(() => {
    if (problem) return
    const controller = new AbortController()
    // Skip the discarded StrictMode effect before starting a network request.
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      return load(controller.signal)
    }).then(data => {
      if (!controller.signal.aborted) setResult({ load, revision, data, error: null })
    }).catch(err => {
      if (!controller.signal.aborted) setResult({ load, revision, data: null, error: describeError(err, 'Không tải được báo cáo.') })
    })
    return () => controller.abort()
  }, [load, problem, revision])
  const matching = !problem && result?.load === load ? result : null
  const current = matching?.revision === revision ? matching : null
  return {
    data: (backgroundRefresh ? matching : current)?.data ?? null,
    loading: !problem && !current,
    error: current?.error ?? null,
    refresh,
  }
}
