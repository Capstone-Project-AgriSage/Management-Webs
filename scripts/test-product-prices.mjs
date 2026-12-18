import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Exercise the built app with isolated API fixtures; no real catalog writes.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = 'http://product-prices.test'
const dist = path.resolve(process.env.UI_TEST_DIST || 'dist')
const permissions = ['PRODUCTS.READ', 'PRODUCTS.UPDATE', 'STORE_PRODUCTS.READ', 'CATEGORIES.READ', 'BRANDS.READ', 'UNITS.READ', 'PRICING.READ']
const product = {
  id: 'acrobat', sku: 'ACROBATMZ-90600WP-100', name: 'Acrobat MZ 90/600WP - trị thối thân xì mủ',
  categoryId: 'category', categoryName: 'Thuốc trừ bệnh', brandId: null, brandName: null, imageUrl: null,
  description: 'Thuốc bảo vệ thực vật', usageInstructions: null, requiresLotTracking: true, requiresExpiryDate: true,
  status: 'ACTIVE', ingredients: [], store: { storeProductId: 'store-product', isActive: true, isSellable: true },
  packagings: [
    { id: 'packet', unitId: 'unit-packet', unitCode: 'PACK', unitName: 'Gói', packagingName: 'Gói 100 g', conversionToBase: 1, isBaseUnit: true, isSaleUnit: true, isPurchaseUnit: false, barcode: null, status: 'ACTIVE' },
    { id: 'box', unitId: 'unit-box', unitCode: 'BOX', unitName: 'Hộp', packagingName: 'Hộp 20 gói', conversionToBase: 20, isBaseUnit: false, isSaleUnit: false, isPurchaseUnit: true, barcode: null, status: 'ACTIVE' },
  ],
}
const list = { id: 'retail', name: 'Bảng giá niêm yết', status: 'ACTIVE', isWalkInDefault: true, effectiveFrom: '2020-01-01T00:00:00Z', effectiveTo: null }
const item = { id: 'price', storeProductId: 'store-product', productPackagingId: 'packet', sellingPrice: 45000 }
const paged = (items, page = 1, totalPages = 1) => ({ items, page, pageSize: 100, totalCount: items.length, totalPages })
let checks = 0
const pass = name => { checks++; console.log(`PASS ${name}`) }

async function fixture(options = {}) {
  const context = await browser.newContext({ viewport: { width: options.width || 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'product-prices-test'))
  const state = { fail: options.fail, priceRequests: [], writes: [], price: 45000 }
  let releaseDetail
  let releasePrices
  let listStarted
  let itemsStarted
  const detailGate = new Promise(resolve => { releaseDetail = resolve })
  const priceGate = new Promise(resolve => { releasePrices = resolve })
  const firstList = new Promise(resolve => { listStarted = resolve })
  const firstItems = new Promise(resolve => { itemsStarted = resolve })
  const errors = []
  await context.route(`${base}/**`, async route => {
    const pathname = new URL(route.request().url()).pathname
    const file = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html'
    await route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html', body: await readFile(path.join(dist, file)) })
  })
  await context.route('**/api/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    if (req.method() !== 'GET' && !url.pathname.startsWith('/api/realtime/')) state.writes.push(url.pathname)
    if (url.pathname === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (url.pathname === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: options.noPermission ? permissions.filter(code => code !== 'PRICING.READ') : permissions })
    if (url.pathname.endsWith('/unread-count')) return json({ count: 0 })
    if (url.pathname === '/api/products') return json(paged([product]))
    if (url.pathname === '/api/products/acrobat') {
      if (options.checkLoading) await detailGate
      return json({ ...product, ...(options.noStore ? { store: null } : {}) })
    }
    if (url.pathname === '/api/store-products') return json(paged(options.noStore || options.unknownStore ? [] : [{ ...product, id: 'store-product', productId: 'acrobat', isActive: true, isSellable: true }]))
    if (url.pathname === '/api/categories') return json(paged([{ id: 'category', name: 'Thuốc trừ bệnh', isActive: true }]))
    if (url.pathname.startsWith('/api/price-lists')) {
      state.priceRequests.push(url.pathname + url.search)
      if (state.fail) return json({ detail: 'Không tải được giá bán.' }, 503)
      const page = Number(url.searchParams.get('page') || 1)
      if (url.pathname === '/api/price-lists') {
        listStarted()
        assert.equal(url.searchParams.get('status'), 'ACTIVE')
        assert.equal(url.searchParams.get('isWalkInDefault'), 'true')
        // An expired or future default must never supply the current price.
        if (options.noList) return json(paged([{ ...list, id: 'expired', effectiveTo: '2021-01-01T00:00:00Z' }, { ...list, id: 'future', effectiveFrom: '2099-01-01T00:00:00Z' }]))
        if (page === 1) return json(paged([{ ...list, id: 'future', effectiveFrom: '2099-01-01T00:00:00Z' }], 1, 2))
        return json(paged([list], 2, 2))
      }
      assert.equal(url.pathname, '/api/price-lists/retail/items')
      itemsStarted()
      if (options.checkLoading) await priceGate
      assert.equal(url.searchParams.get('search'), product.sku)
      if (options.missing) return json(paged([]))
      if (page === 1) return json(paged([{ ...item, storeProductId: 'another-store-product', sellingPrice: 999999 }], 1, 2))
      return json(paged([{ ...item, sellingPrice: options.zero ? 0 : state.price }], 2, 2))
    }
    return json(paged([]))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/agent/products`)
  if (options.checkLoading) await page.getByRole('cell', { name: 'Đang bán', exact: true }).waitFor()
  await page.getByText(product.name, { exact: true }).click()
  const table = page.getByRole('table', { name: 'Quy cách và giá bán sản phẩm' })
  if (options.checkLoading) {
    // A blocked detail request must not block the independent price-list request.
    await Promise.race([firstList, new Promise((_, reject) => setTimeout(() => reject(new Error('Price-list request waited for product details')), 5000))])
    assert.equal(await table.count(), 0)
    await page.getByRole('status').filter({ hasText: 'Đang tải thông tin và giá bán...' }).waitFor()
    releaseDetail()
    await firstItems
    assert.equal(await table.count(), 0, 'Do not open the dialog with an empty price column')
    releasePrices()
  }
  await table.waitFor()
  if (!options.fail && !options.missing && !options.noList && !options.noPermission && !options.noStore) {
    assert.match(await table.innerText(), options.zero ? /0 đ/ : /45\.000 đ/, 'Price must already be present when the table appears')
    assert.equal(await table.getByRole('cell', { name: 'Đang tải...', exact: true }).count(), 0)
  }
  return { context, page, table, state, errors }
}

try {
  for (const width of [1440, 390]) {
    const f = await fixture({ width })
    await f.table.getByRole('cell', { name: '45.000 đ', exact: true }).waitFor()
    await f.table.getByRole('cell', { name: 'Không dùng để bán', exact: true }).waitFor()
    assert.equal(await f.table.getByText('999.999 đ', { exact: true }).count(), 0)
    assert.equal(f.state.priceRequests.length, 4)
    assert.deepEqual(f.errors, [])
    assert.deepEqual(f.state.writes, [])
    if (process.env.UI_SCREENSHOT_DIR) {
      await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true })
      await f.table.scrollIntoViewIfNeeded()
      await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/product-prices-${width}.png` })
    }
    await f.context.close()
    pass(`current default price, exact store/packaging match, pagination, purchase-only packaging at ${width}px`)
  }
  const loaded = await fixture({ checkLoading: true })
  assert.equal(loaded.state.priceRequests.length, 4, 'Mounting the table must not fetch the prices again')
  await loaded.page.getByRole('button', { name: 'Hủy', exact: true }).click()
  loaded.state.price = 47000
  await loaded.page.getByText(product.name, { exact: true }).click()
  await loaded.table.waitFor()
  assert.match(await loaded.table.innerText(), /47\.000 đ/, 'Reopening must read the latest price')
  assert.equal(loaded.state.priceRequests.length, 8)
  assert.deepEqual(loaded.errors, [])
  await loaded.context.close()
  pass('parallel requests, dialog and prices appear together, no duplicate fetch, fresh price on reopen')
  const unknown = await fixture({ unknownStore: true })
  assert.equal(unknown.state.priceRequests.length, 4)
  await unknown.context.close()
  pass('fresh product store info still loads prices when the store list is unavailable')
  for (const [options, expected] of [
    [{ missing: true }, 'Chưa có giá'], [{ noList: true }, 'Chưa có bảng giá hiệu lực'],
    [{ noPermission: true }, 'Không có quyền xem giá'], [{ noStore: true }, 'Chưa thêm vào cửa hàng'], [{ zero: true }, '0 đ'],
  ]) {
    const f = await fixture(options)
    await f.table.getByRole('cell', { name: expected, exact: true }).waitFor()
    if (options.noPermission || options.noStore) assert.equal(f.state.priceRequests.length, 0)
    assert.deepEqual(f.errors, [])
    await f.context.close()
    pass(expected)
  }
  const f = await fixture({ fail: true })
  await f.table.getByRole('cell', { name: 'Không tải được giá', exact: true }).waitFor()
  assert.equal(await f.table.getByText('Chưa có giá', { exact: true }).count(), 0)
  f.state.fail = false
  await f.page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await f.table.getByRole('cell', { name: '45.000 đ', exact: true }).waitFor()
  assert.deepEqual(f.errors, [])
  await f.context.close()
  pass('failed request is distinct from missing price; retry restores the price')
  console.log(`Passed ${checks} product price checks`)
} finally {
  await browser.close()
}
