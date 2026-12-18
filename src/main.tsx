import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/glass-theme.css'
import App from '@/App'
import { installLookupCacheInvalidation } from './api/lookupCache'
import { installChunkReload } from './utils/chunkReload'

const disposeLookupCache = installLookupCacheInvalidation()
import.meta.hot?.dispose(disposeLookupCache)
// A tab opened before a deploy reloads once instead of failing on a removed chunk.
const disposeChunkReload = installChunkReload()
import.meta.hot?.dispose(disposeChunkReload)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
