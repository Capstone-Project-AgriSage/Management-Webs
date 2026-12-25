import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const paged = items => ({ items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 10 })
let disposal
let activePage
// 5 boxes of 20 and 13 loose packets; one box and three packets are reserved for an order. The API reports nothing available to sell in an expired lot.
const lot = { id: 'boxed', storeProductId: 'acrobat', sku: 'ACRO-100', productName: 'Acrobat MZ', baseUnit: 'PACK', lotNumber: 'ACRO-HH', expiryDate: '2026-12-01', status: 'EXPIRED', isExpired: true,
  quantityOnHand: 113, quantityReserved: 23, quantityAvailable: 90, averageUnitCost: 1000, totalCostValue: 113000,
  packaging: { confirmed: true, packagingId: 'box', unitCode: 'BOX', baseUnit: 'PACK', conversionToBase: 20, wholePackageCount: 5, looseBaseQuantity: 13, availableWholePackageCount: 0, availableLooseBaseQuantity: 0, wholeReservedBaseQuantity: 20, looseReservedBaseQuantity: 3, version: 1, costPerPackage: 20000, costPerBaseUnit: 1000 } }
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'disposal-packages-test'))
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = data => route.fulfill({ json: data })
    if (path.includes('/realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'owner', role: 'STORE_OWNER', status: 'ACTIVE', fullName: 'Kiểm thử' })
    if (path === '/api/me/permissions') return json({ permissions: ['INVENTORY.READ', 'STOCK_DISPOSALS.CREATE', 'STOCK_ADJUSTMENTS.CREATE'] })
    if (path === '/api/catalog/categories') return json([])
    if (path === '/api/inventory/alerts') return json(paged([{ type: 'EXPIRED', inventoryLotId: lot.id, storeProductId: lot.storeProductId, sku: lot.sku, productName: lot.productName, lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, daysToExpiry: -10, lotStatus: lot.status, baseUnit: 'PACK', onHandBaseQuantity: 113, reservedBaseQuantity: 23 }]))
    if (path === '/api/inventory/lots/boxed') return json(lot)
    if (path === '/api/inventory/disposals' && request.method() === 'POST') {
      const { inventoryLotId, quantityBase, wholePackageCount, looseBaseQuantity } = request.postDataJSON()
      assert.deepEqual({ inventoryLotId, quantityBase, wholePackageCount, looseBaseQuantity }, { inventoryLotId: 'boxed', quantityBase: 43, wholePackageCount: 2, looseBaseQuantity: 3 })
      disposal = { ...lot, id: 'disposal', number: 'SM-BOX', status: 'PENDING_CONFIRMATION', inventoryLotId: lot.id, quantityBase, wholePackageCount, looseBaseQuantity, packageUnit: 'BOX', reasonCode: 'EXPIRED', value: 43000, createdBy: 'owner', createdByName: 'Kiểm thử', createdAt: '2026-12-25T02:00:00Z' }
      return json(disposal)
    }
    if (path === '/api/inventory/disposals') return json(paged(disposal ? [disposal] : []))
    return json(path.endsWith('/unread-count') ? { count: 0 } : paged([]))
  })
  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(15000)
  await page.goto(base + '/agent/inventory?section=alerts')
  await page.getByRole('button', { name: 'Thao tác lô ACRO-HH', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Lập phiếu xuất hủy', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Lập phiếu xuất hủy', exact: true })
  const whole = modal.locator('#disposal-whole'), loose = modal.locator('#disposal-loose')
  const send = modal.getByRole('button', { name: 'Gửi xác nhận', exact: true })
  await whole.waitFor()
  assert.deepEqual([await whole.inputValue(), await loose.inputValue()], ['4', '10'], 'everything not reserved is proposed')
  assert.equal(await modal.locator('#disposal-quantity').count(), 0)
  await whole.fill('5'); await loose.fill('0')
  await modal.getByRole('alert').waitFor()
  assert.equal(await send.isDisabled(), true, 'a reserved box cannot be thrown away')
  await whole.fill('0'); assert.equal(await send.isDisabled(), true, 'nothing to throw away')
  await whole.fill('2'); await loose.fill('3')
  assert.match(await modal.innerText(), /Tổng xuất hủy 43/)
  if (process.env.UI_SHOT) await page.screenshot({ path: process.env.UI_SHOT })
  await send.click()
  await modal.waitFor({ state: 'detached' })
  await page.getByText('SM-BOX', { exact: true }).waitFor()
  assert.match(await page.locator('tr', { hasText: 'SM-BOX' }).innerText(), /43[\s\S]*2 .+ \+ 3 .+ lẻ/)
  await page.getByRole('button', { name: 'Thao tác phiếu xuất hủy SM-BOX', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Xác nhận đã xuất hủy', exact: true }).click()
  await page.getByText(/Xác nhận 43 .+\(2 .+ \+ 3 .+ lẻ\)/).waitFor()
  console.log('PASS a disposal of a counted lot names whole packages and loose units, refuses reserved ones and shows them to the owner')
} catch (error) { console.error('UI', await activePage?.locator('body').innerText()); throw error }
finally { await browser.close() }
