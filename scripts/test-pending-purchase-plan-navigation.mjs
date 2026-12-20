import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const productId = '01a105d5-7c52-7042-b412-45a8e27ea44b'
const name = 'Phân hữu cơ vi sinh cải tạo đất (bao 20 kg)'
const packaging = { unitCode: 'BAG', conversionToBase: 20 }
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const row = { storeProductId: productId, sku: 'PB-HUUCO-20', productName: name, baseUnit: 'KG',
  displayPackaging: packaging, sellableBaseQuantity: 0, targetBaseQuantity: 400, suggestedBaseQuantity: 0,
  suggestedPurchaseQuantity: 0, purchasePackagingId: 'bag', purchaseUnit: 'Bao 20 kg', purchaseConversionToBase: 20,
  pendingBaseQuantity: 480, incomingInTimeBaseQuantity: 480, daysOfStock: 0, leadTimeDays: 7,
  priority: 'HIGH', dataStatus: 'INSUFFICIENT_HISTORY', reasonCodes: ['OUT_OF_STOCK'], warnings: [], seasons: [], forecast: [] }
const plan = { id: 'pending-plan', planNumber: 'KH-20261206-0004', supplierId: 'supplier', supplierName: 'An Phú',
  status: 'ORDERED', expectedOn: '2026-12-12', createdBy: 'owner', createdAt: '2026-12-06', itemCount: 1,
  estimatedTotal: 2472000, progressPercent: 0, approvalHistory: [], receipts: [],
  lines: [{ storeProductId: productId, productPackagingId: 'bag', productName: name, sku: row.sku,
    purchaseQuantity: 24, conversionToBase: 20, orderedBaseQuantity: 480, receivedBaseQuantity: 0,
    remainingBaseQuantity: 480, purchaseUnit: 'Bao 20 kg', baseUnit: 'KG', estimatedUnitCost: 103000 }] }
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({ viewport: { width: mobile ? 390 : 1440, height: 900 } })
    await context.addInitScript(() => localStorage.setItem('agrisage_token', 'pending-plan-test'))
    const queries = []
    await context.route('**/api/**', async route => {
      const url = new URL(route.request().url()), path = url.pathname
      if (!path.startsWith('/api/')) return route.continue()
      const json = data => route.fulfill({ json: data })
      if (path.includes('/realtime/')) return route.abort()
      if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Owner', role: 'STORE_OWNER', status: 'ACTIVE' })
      if (path === '/api/me/permissions') return json({ permissions: ['INVENTORY.READ', 'REPLENISHMENT.READ', 'GOODS_RECEIPTS.READ'] })
      if (path === '/api/inventory/replenishment/suggestions') return json({ ...paged([row]), summary: {} })
      if (path === `/api/store-products/${productId}`) return json({ id: productId, replenishment: { method: 'MIN_MAX' } })
      if (path === '/api/inventory/purchase-plans') {
        const query = Object.fromEntries(url.searchParams); queries.push(query)
        return json({ ...paged(query.storeProductId || query.search ? [plan] : [plan, { ...plan, id: 'completed-plan', planNumber: 'KH-COMPLETED', status: 'COMPLETED' }]), summary: {} })
      }
      if (path === '/api/inventory/purchase-plans/pending-plan') return json(plan)
      return json(path.endsWith('/unread-count') ? { count: 0 } : paged([]))
    })
    const page = await context.newPage(), errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + '/agent/inventory/replenishment')
    const incoming = page.getByRole('link', { name: `Xem kế hoạch chờ nhập ${name}`, exact: true })
    await incoming.getByText('24 bao', { exact: true }).waitFor().catch(async error => {
      console.error('Pending-plan diagnostic:', page.url(), await page.locator('body').innerText(), errors)
      throw error
    })
    await page.getByRole('button', { name: `Thao tác kế hoạch ${name}` }).click()
    await page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
    const detail = page.getByRole('dialog', { name: 'Chi tiết đề xuất nhập hàng' })
    await detail.getByRole('link', { name: `Xem kế hoạch chờ nhập ${name}`, exact: true }).click()
    await page.waitForURL(url => url.searchParams.get('storeProductId') === productId && url.searchParams.get('pendingOnly') === 'true')
    await page.getByRole('button', { name: plan.planNumber, exact: true }).waitFor()
    assert.equal(queries.at(-1).storeProductId, productId)
    assert.equal(queries.at(-1).pendingOnly, 'true')
    assert.equal(queries.at(-1).page, '1')
    assert.equal(await page.getByText('KH-COMPLETED', { exact: true }).count(), 0)
    await page.getByRole('button', { name: plan.planNumber, exact: true }).click()
    const planDetail = page.getByRole('dialog', { name: 'Kế hoạch ' + plan.planNumber })
    await planDetail.getByText(name, { exact: true }).first().waitFor()
    await planDetail.getByRole('button', { name: 'Đóng', exact: true }).last().click()
    await page.getByRole('button', { name: 'Bỏ lọc sản phẩm' }).click()
    await page.getByText('KH-COMPLETED', { exact: true }).waitFor()
    const searched = page.waitForResponse(response => response.url().includes('/api/inventory/purchase-plans?')
      && new URL(response.url()).searchParams.get('search') === row.sku)
    await page.getByRole('textbox', { name: 'Tìm kiếm kế hoạch' }).fill(row.sku)
    await searched
    assert.equal(queries.at(-1).storeProductId, undefined)
    assert.equal(queries.at(-1).pendingOnly, undefined)
    await page.goto(base + '/agent/inventory/replenishment')
    await incoming.click()
    await page.getByRole('button', { name: plan.planNumber, exact: true }).waitFor()
    assert.equal(queries.at(-1).storeProductId, productId)
    assert.deepEqual(errors, [])
    console.log(`PASS ${mobile ? 'mobile' : 'desktop'}: pending quantity and detail open matching plans, detail loads, product search reaches API and filters clear`)
    await context.close()
  }
} finally { await browser.close() }
