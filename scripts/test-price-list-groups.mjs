import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Isolated built-app fixtures: no requests reach a real store backend.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = 'http://price-list-groups.test'
const dist = path.resolve(process.env.UI_TEST_DIST || 'dist')
const list = { id: 'retail', code: 'BG-NIEM-YET', name: 'Bảng giá niêm yết', status: 'ACTIVE', effectiveFrom: '2026-01-01T00:00:00Z', effectiveTo: null, isWalkInDefault: true, itemCount: 11, groups: [] }
const productName = 'Actara 25WG – Thuốc trừ rầy nâu'
const line = (id, product, name, packaging, price, cost) => ({ id, storeProductId: product, productPackagingId: id, productName: name, sku: `DEMO-${product.toUpperCase()}`, packagingName: packaging, sellingPrice: price, averageCost: cost, defaultSellingPrice: price })
const initial = [
  line('packet', 'actara', productName, 'Gói 1 g', 5500, 3528),
  line('box', 'actara', productName, 'Hộp 20 gói', 95000, 70563),
  line('carton', 'actara', productName, 'Thùng 10 hộp', 900000, 705626),
  line('acrobat', 'acrobat', 'Acrobat MZ 90/600WP', 'Gói 100 g', 45000, null),
  ...Array.from({ length: 6 }, (_, i) => line(`aliette-${i}`, 'aliette', 'Aliette 800WG', `Gói ${i + 1}00 g`, 80000, 50000)),
  line('second-page', 'other', 'Sản phẩm trang hai', 'Chai 1 lít', 120000, 90000),
]
const paged = (items, page = 1, totalCount = items.length, pageSize = 10) => ({ items, page, totalCount, pageSize, totalPages: Math.ceil(totalCount / pageSize) })

async function fixture(width, readOnly = false) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'price-list-ui-test'))
  const state = { items: structuredClone(initial), writes: [], errors: [] }
  await context.route(`${base}/**`, async route => {
    const pathname = new URL(route.request().url()).pathname
    const file = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html'
    await route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html', body: await readFile(path.join(dist, file)) })
  })
  await context.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url())
    const json = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
    if (url.pathname === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (url.pathname === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: readOnly ? ['PRICING.READ'] : ['PRICING.READ', 'PRICING.UPDATE', 'PRICING.DELETE', 'PRICING.CREATE'] })
    if (url.pathname.endsWith('/unread-count')) return json({ count: 0 })
    if (url.pathname === '/api/price-lists') return json({ ...paged([list]), summary: { draft: 0, active: 1, inactive: 0 } })
    if (url.pathname === '/api/price-lists/retail/items') {
      if (req.method() === 'PUT') {
        const body = req.postDataJSON()
        state.writes.push(body.items)
        for (const item of body.items) Object.assign(state.items.find(row => row.productPackagingId === item.productPackagingId), { sellingPrice: item.sellingPrice })
        return json({ created: 0, updated: body.items.length })
      }
      const search = (url.searchParams.get('search') || '').toLowerCase()
      const items = state.items.filter(item => `${item.productName} ${item.sku}`.toLowerCase().includes(search))
      const page = Number(url.searchParams.get('page') || 1)
      return json(paged(items.slice((page - 1) * 10, page * 10), page, items.length))
    }
    return json(paged([]))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => state.errors.push(error.message))
  await page.goto(`${base}/agent/price-lists`)
  await page.getByText(list.name, { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Chi tiết bảng giá', exact: true })
  await dialog.getByRole('button', { name: new RegExp(`^${productName}`) }).waitFor()
  return { page, context, dialog, state }
}

try {
  for (const width of [1440, 390]) {
    const { page, context, dialog, state } = await fixture(width)
    const group = dialog.getByRole('button', { name: new RegExp(`^${productName}`) })
    assert.equal(await group.getAttribute('aria-expanded'), 'true')
    assert.equal(await dialog.getByRole('textbox', { name: new RegExp(`^Giá ${productName}`) }).count(), 3)
    await group.click()
    assert.equal(await dialog.getByRole('textbox', { name: new RegExp(`^Giá ${productName}`) }).count(), 0)
    await group.focus()
    await page.keyboard.press('Enter')
    const input = dialog.getByRole('textbox', { name: `Giá ${productName} Gói 1 g`, exact: true })
    await input.fill('6000')
    assert.match(await dialog.getByRole('row').filter({ hasText: 'Gói 1 g' }).innerText(), /2\.472/)
    await dialog.getByRole('combobox', { name: 'Lọc quy cách trên trang' }).selectOption('Hộp 20 gói')
    assert.equal(await dialog.getByRole('textbox', { name: new RegExp(`^Giá ${productName}`) }).count(), 1)
    await dialog.getByRole('button', { name: 'Xóa bộ lọc' }).click()
    assert.equal(await input.inputValue(), '6.000')
    await dialog.getByRole('button', { name: 'Trang 2', exact: true }).click()
    await dialog.getByRole('button', { name: /^Sản phẩm trang hai/ }).waitFor()
    await dialog.getByRole('button', { name: 'Trang 1', exact: true }).click()
    await input.waitFor()
    assert.equal(await input.inputValue(), '6.000', 'Draft survives pagination')
    await input.fill('3000')
    await dialog.getByRole('combobox', { name: 'Cảnh báo giá trên trang' }).selectOption('below-cost')
    assert.equal(await dialog.getByRole('textbox', { name: new RegExp('^Giá ') }).count(), 1)
    await dialog.getByRole('button', { name: 'Xóa bộ lọc' }).click()
    await dialog.getByRole('button', { name: 'Lưu thay đổi (1)', exact: true }).click()
    const confirm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Xác nhận bán dưới giá vốn', exact: true }) })
    await confirm.waitFor()
    assert.equal(state.writes.length, 0)
    await confirm.getByRole('button', { name: 'Xác nhận và lưu', exact: true }).click()
    await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).waitFor()
    assert.equal(state.writes[0][0].sellingPrice, 3000)
    assert.equal(state.writes[0][0].confirmBelowCost, true)
    await input.fill('0')
    await group.click()
    await dialog.getByRole('button', { name: 'Lưu thay đổi (1)', exact: true }).click()
    await dialog.getByRole('alert').filter({ hasText: 'Nhập giá hợp lệ' }).waitFor()
    assert.equal(await group.getAttribute('aria-expanded'), 'true')
    assert.equal(state.writes.length, 1)
    await input.fill('5500')
    const dimensions = await dialog.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth, footer: el.querySelector('.modal-footer').getBoundingClientRect().bottom, viewport: innerHeight }))
    assert.ok(dimensions.scroll <= dimensions.width + 1, 'Dialog must not overflow horizontally')
    assert.ok(dimensions.footer <= dimensions.viewport, 'Save button stays inside viewport')
    const filters = await dialog.locator('.price-list-filters select').evaluateAll(elements => elements.map(el => { const r = el.getBoundingClientRect(); return { top: r.top, width: r.width, height: r.height } }))
    assert.equal(filters.length, 3)
    assert.ok(filters.every(rect => Math.abs(rect.top - filters[0].top) < 1), 'All three filters share one row')
    assert.ok(filters.every(rect => rect.height === 36 && rect.width <= 160), 'Filters stay compact')
    if (process.env.UI_SCREENSHOT_DIR) {
      await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/price-list-groups-${width}.png` })
    }
    assert.deepEqual(state.errors, [])
    await context.close()
    console.log(`PASS grouping, keyboard toggle, live profit, filters, draft retention, loss confirmation, validation and layout at ${width}px`)
  }
  const f = await fixture(1024, true)
  assert.equal(await f.dialog.getByRole('textbox', { name: /^Giá / }).count(), 0)
  assert.equal(await f.dialog.getByRole('button', { name: /Lưu thay đổi/ }).count(), 0)
  assert.equal(await f.dialog.getByRole('columnheader', { name: 'Giá vốn', exact: true }).count(), 0)
  await f.dialog.getByRole('combobox', { name: 'Lọc sản phẩm trên trang' }).selectOption('acrobat')
  const acrobat = f.dialog.getByRole('button', { name: /Acrobat MZ/ })
  if (await acrobat.getAttribute('aria-expanded') !== 'true') await acrobat.click()
  assert.match(await f.dialog.getByRole('table').innerText(), /45\.000/)
  assert.deepEqual(f.state.writes, [])
  assert.deepEqual(f.state.errors, [])
  await f.context.close()
  console.log('PASS read-only permissions and product filtering')
} finally {
  await browser.close()
}
