import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const items = [
  { storeProductId: 'product-1', productName: 'Thuốc hộp', preferredSupplierId: 'supplier-1', preferredSupplierName: 'Nhà cung cấp Một', estimatedPurchaseUnitCost: 12500 },
  { storeProductId: 'product-2', productName: 'Phân bao', preferredSupplierId: 'supplier-2', preferredSupplierName: 'Nhà cung cấp Hai', estimatedPurchaseUnitCost: 2499 },
  { storeProductId: 'product-3', productName: 'Hạt giống', preferredSupplierId: null, preferredSupplierName: null, estimatedPurchaseUnitCost: null },
].map((item, index) => ({ ...item, sku: `SKU-${index}`, baseUnit: 'PACK', purchaseUnit: 'BOX',
  purchasePackagingId: `package-${index}`, suggestedPurchaseQuantity: 2, suggestedBaseQuantity: 20,
  sellableBaseQuantity: 0, targetBaseQuantity: 20, priority: 'HIGH', reasonCodes: ['OUT_OF_STOCK'], dataStatus: 'SUFFICIENT' }))

try {
  for (const closePartial of [false, true]) {
    const context = await browser.newContext({ viewport: { width: closePartial ? 390 : 1440, height: 900 } })
    await context.addInitScript(() => localStorage.setItem('agrisage_token', 'grouped-plan-test'))
    const requests = []
    const saved = new Map()
    let secondFailed = false
    await context.route('**/api/**', async route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (!path.startsWith('/api/')) return route.continue()
      const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
      if (path === '/api/realtime/negotiate') return route.abort()
      if (path === '/api/auth/me') return json({ id: 'staff', fullName: 'Nhân viên', role: 'SALES_STAFF', status: 'ACTIVE' })
      if (path === '/api/me/permissions') return json({ permissions: ['INVENTORY.READ', 'REPLENISHMENT.READ', 'GOODS_RECEIPTS.READ', 'GOODS_RECEIPTS.CREATE'] })
      if (path === '/api/suppliers') return json(paged([
        { id: 'supplier-1', name: 'Nhà cung cấp Một', isActive: true },
        { id: 'supplier-2', name: 'Nhà cung cấp Hai', isActive: true },
      ]))
      if (path === '/api/inventory/replenishment/suggestions') return json({ ...paged(items), summary: {}, generatedAt: new Date().toISOString() })
      if (path === '/api/inventory/purchase-plans' && request.method() === 'POST') {
        const body = request.postDataJSON()
        requests.push(body)
        // Simulate a committed write whose HTTP response never reaches the client.
        if (!saved.has(body.operationKey)) saved.set(body.operationKey, { id: `plan-${saved.size + 1}`, ...body })
        if (body.supplierId === 'supplier-2' && !secondFailed) {
          secondFailed = true
          return route.abort()
        }
        return json(saved.get(body.operationKey), 201)
      }
      return json(path.endsWith('/unread-count') ? { count: 0 } : { ...paged([]), summary: {} })
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + '/agent/inventory/replenishment')
    await page.getByRole('columnheader', { name: 'Nhà cung cấp', exact: true }).waitFor({ timeout: 15000 }).catch(async error => {
      console.error(page.url(), await page.locator('body').innerText(), errors)
      throw error
    })
    await page.getByRole('checkbox', { name: 'Chọn tất cả sản phẩm trên trang' }).check()
    await page.getByRole('button', { name: 'Lập kế hoạch nhập', exact: true }).click()
    const modal = page.getByRole('dialog', { name: 'Xác nhận lập kế hoạch nhập hàng' })
    assert.equal(await modal.getByRole('button', { name: 'Tạo 3 kế hoạch', exact: true }).isEnabled(), false)
    assert.equal(await modal.getByRole('button', { name: /Tạo và duyệt/ }).count(), 0)
    const supplier = modal.getByRole('combobox', { name: /Nhà cung cấp cho sản phẩm/ })
    await supplier.click()
    await page.getByRole('listbox', { name: /Nhà cung cấp cho sản phẩm/ }).getByRole('option', { name: 'Nhà cung cấp Một', exact: true }).click()
    await modal.getByText('Chưa đủ đơn giá', { exact: true }).waitFor()
    await modal.getByText('13.000 đ', { exact: true }).waitFor()
    await modal.getByText('2.000 đ', { exact: true }).waitFor()
    await modal.getByLabel('Ghi chú chung').fill('Giao đúng nhà cung cấp')
    assert.equal(await modal.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true)
    await modal.getByRole('button', { name: 'Tạo 2 kế hoạch', exact: true }).click()
    await modal.getByRole('alert').waitFor({ timeout: 10000 }).catch(async error => {
      console.error(JSON.stringify(requests), page.url(), await page.locator('body').innerText(), errors)
      throw error
    })
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[0].lines.map(line => line.storeProductId), ['product-1', 'product-3'])
    assert.equal(requests[0].lines[0].estimatedUnitCost, 13000)
    assert.equal(requests[0].lines[1].estimatedUnitCost, null)
    assert.equal(requests[1].lines[0].estimatedUnitCost, 2000)
    assert.equal(await modal.getByLabel('Ghi chú chung').isDisabled(), true)
    if (closePartial) {
      await modal.getByRole('button', { name: 'Đóng', exact: true }).last().click()
      await page.getByText('Đã chọn 1 sản phẩm', { exact: true }).waitFor()
      assert.equal(requests.length, 2)
    } else {
      await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
      await page.waitForURL('**/planning?section=purchase-plans')
      assert.equal(requests.length, 3)
      assert.deepEqual(requests[1], requests[2])
      assert.equal(saved.size, 2)
    }
    assert.deepEqual(errors, [])
    await context.close()
  }
  console.log('PASS grouped suppliers, missing supplier, rounded prices, partial retry without duplicates, and mobile partial close')
} finally {
  await browser.close()
}
