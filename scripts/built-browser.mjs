// Serve the built UI through Playwright request interception, without starting FE/BE servers.
import { readFile } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
const source = process.env.REAL_PLAYWRIGHT_MODULE
if (!source) throw new Error('Set REAL_PLAYWRIGHT_MODULE to the installed Playwright module')
const real = await import(pathToFileURL(source).href)
const root = fileURLToPath(new URL('../dist/', import.meta.url))
export const chromium = {
 async launch(options) {
  const browser = await real.chromium.launch(options)
  const create = browser.newContext.bind(browser)
  browser.newContext = async options => {
   const context = await create(options)
   await context.route(/^https?:\/\/agrisage\.test\//, async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname)
    if (pathname.startsWith('/api/')) return route.abort()
    const asset = /\.[a-z0-9]+$/i.test(pathname)
    const path = resolve(root, asset ? '.' + pathname : 'index.html')
    if (!path.startsWith(resolve(root) + sep)) return route.abort()
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }
    try { await route.fulfill({ body: await readFile(path), contentType: types[extname(path)] || 'application/octet-stream' }) }
    catch { await route.fulfill({ status: 404, body: '' }) }
   })
   return context
  }
  return browser
 }
}
