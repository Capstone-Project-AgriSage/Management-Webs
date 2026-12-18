import { useEffect, useEffectEvent } from 'react'

const INTERVAL_MS = 8000

/**
 * Keeps a page current while someone else (another role, the driver app) changes its data: reloads when the tab is shown again and
 * every few seconds while it is visible. The reload must be silent (no skeleton, no error banner), so nothing jumps.
 */
export function useAutoRefresh(reload: () => unknown) {
  const refresh = useEffectEvent(() => reload())

  useEffect(() => {
    let running = false
    const run = async () => {
      if (document.hidden || running) return
      running = true
      try {
        await refresh()
      } finally {
        running = false
      }
    }
    const timer = setInterval(run, INTERVAL_MS)
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [])
}
