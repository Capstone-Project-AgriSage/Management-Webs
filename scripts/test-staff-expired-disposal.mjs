import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const paged = items => ({ items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 10 })
let disposal
let activePage
const lot = { id: 'expired', storeProductId: 'organic', sku: 'PB-HUUCO-20', productName: 'Phân hữu cơ vi sinh', baseUnit: 'KG', lotNumber: 'HUUCO-HH', expiryDate: '2026-12-01', status: 'EXPIRED', isExpired: true, quantityOnHand: 400, quantityReserved: 0, quantityAvailable: 400, averageUnitCost: 5000, totalCostValue: 2000000 }
try {
  for (const [role, granted] of [['SALES_STAFF', true], ['STORE_OWNER', true], ['SALES_STAFF', false]]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    await context.addInitScript(() => localStorage.setItem('agrisage_token', 'staff-disposal-test'))
    await context.route('**/api/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname
      if (!path.startsWith('/api/')) return route.continue()
      const json = data => route.fulfill({ json: data })
      if (path.includes('/realtime')) return route.abort()
      if (path === '/api/auth/me') return json({ id: role === 'SALES_STAFF' ? 'staff' : 'owner', role, status: 'ACTIVE', fullName: 'Kiểm thử' })
      if (path === '/api/me/permissions') return json({ permissions: ['INVENTORY.READ', ...(granted ? ['STOCK_DISPOSALS.CREATE'] : []), ...(role === 'STORE_OWNER' ? ['STOCK_ADJUSTMENTS.CREATE'] : [])] })
      if (path === '/api/catalog/categories') return json([])
      if (path === '/api/inventory/alerts') return json(paged([{ type: 'EXPIRED', inventoryLotId: lot.id, storeProductId: lot.storeProductId, sku: lot.sku, productName: lot.productName, lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, daysToExpiry: -10, lotStatus: lot.status, baseUnit: 'KG', onHandBaseQuantity: 400, reservedBaseQuantity: 0 }]))
      if (path === '/api/inventory/lots/expired') return json(lot)
      if (path === '/api/inventory/disposals' && request.method() === 'POST') {
        const payload = request.postDataJSON()
        assert.equal(payload.inventoryLotId, 'expired'); assert.equal(payload.quantityBase, 400); assert.equal(payload.reasonCode, 'EXPIRED')
        disposal = { ...lot, id: 'disposal', number: 'SM-STAFF', status: 'PENDING_CONFIRMATION', inventoryLotId: lot.id, quantityBase: 400, reasonCode: 'EXPIRED', value: 2000000, createdBy: 'staff', createdByName: 'Nhân viên', createdAt: '2026-12-11T02:00:00Z' }
        return json(disposal)
      }
      if (path === '/api/inventory/disposals') return json(paged(disposal ? [disposal] : []))
      return json(path.endsWith('/unread-count') ? { count: 0 } : paged([]))
    })
    const page = await context.newPage()
    activePage = page
    page.setDefaultTimeout(15000)
    await page.goto(base + '/agent/inventory?section=alerts')
    if (role === 'SALES_STAFF') {
      await page.getByRole('button', { name: 'Thao tác lô HUUCO-HH', exact: true }).click()
      const create = page.getByRole('menuitem', { name: 'Lập phiếu xuất hủy', exact: true })
      if (granted) {
        await create.click()
        const modal = page.getByRole('dialog', { name: 'Lập phiếu xuất hủy', exact: true })
        await modal.getByRole('button', { name: 'Gửi xác nhận', exact: true }).click()
        await modal.waitFor({ state: 'detached' })
        await page.getByText('SM-STAFF', { exact: true }).waitFor()
      } else { assert.equal(await create.count(), 0); await page.keyboard.press('Escape') }
    }
    if (role === 'STORE_OWNER') {
      await page.getByRole('tab', { name: 'Phiếu xuất hủy', exact: true }).click()
      await page.getByText('SM-STAFF', { exact: true }).waitFor()
    }
    if (granted) {
      await page.getByRole('button', { name: 'Thao tác phiếu xuất hủy SM-STAFF', exact: true }).click()
      assert.equal(await page.getByRole('menuitem', { name: 'Xác nhận đã xuất hủy', exact: true }).count(), role === 'STORE_OWNER' ? 1 : 0)
    }
    await context.close()
  }
  console.log('PASS staff sends expired-lot disposal without stock-adjustment permission; owner sees approval; staff cannot approve; revoking submission hides action')
} catch (error) { console.error('UI', await activePage?.locator('body').innerText()); throw error }
finally { await browser.close() }
