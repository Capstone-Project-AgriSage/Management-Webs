// After a deploy the old JS chunks are gone (the host answers index.html for them), so a tab opened before the
// deploy fails the first time it lazy-loads a page or chart: "Failed to fetch dynamically imported module".
// Reloading once picks up the new build. A short guard stops a reload loop when the chunk is missing for another reason.

const RELOAD_KEY = 'agrisage.chunk-reload-at'
const GUARD_MS = 30_000

// Messages of a failed dynamic import in Chromium, Firefox and Safari, and Vite's CSS preload error.
const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  return CHUNK_ERROR.test(message)
}

function readLastReload(): number {
  try {
    return Number(sessionStorage.getItem(RELOAD_KEY)) || 0
  } catch {
    return 0
  }
}

/** Reloads the page unless it already did so in the last 30 seconds. Returns whether a reload was started. */
export function reloadOnce(now: number = Date.now()): boolean {
  if (now - readLastReload() < GUARD_MS) return false
  try {
    sessionStorage.setItem(RELOAD_KEY, String(now))
  } catch {
    // Storage blocked (private mode): reload anyway; the guard just cannot remember it.
  }
  window.location.reload()
  return true
}

/** Vite fires `vite:preloadError` when a lazy chunk (or its CSS) cannot load: reload instead of crashing the page. */
export function installChunkReload(): () => void {
  const onPreloadError = (event: Event) => {
    if (reloadOnce()) event.preventDefault()
  }
  window.addEventListener('vite:preloadError', onPreloadError)
  return () => window.removeEventListener('vite:preloadError', onPreloadError)
}
