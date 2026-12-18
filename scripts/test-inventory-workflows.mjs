import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const stamp = '2026-12-02T01:00:00Z'
const emptyPage = { items: [], totalCount: 0, totalPages: 0, page: 1, pageSize: 10 }

async function fixture(role, permissions) {
  const context = await browser.newContext()
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'inventory-browser-test'))
  const requests = []
  let line = { id: 'line-1', baseUnit: 'KG', inventoryLotId: 'lot-101', sku: 'SKU-1', productName: 'Sản phẩm kiểm thử', lotNumber: 'LO-101',
    expiryDate: null, systemQuantitySnapshot: 0, snapshotAt: stamp, countedQuantity: 4, differenceQuantity: 4,
    unitCostSnapshot: 10000, differenceCostValue: 40000, reasonCode: 'OTHER', note: null,
    countedBy: 'test-user', countedAt: stamp, isStale: false }
  let blind = false
  const sheet = () => ({ id: 'test-sheet', stocktakeNumber: 'ST-TEST', status: 'IN_PROGRESS', createdBy: 'test-user', countsHidden: blind,
    createdAt: stamp, startedBy: 'test-user', startedAt: stamp, completedBy: null, completedAt: null,
    totals: { lines: 1, counted: line.countedQuantity === null ? 0 : 1, withDifference: blind ? 0 : 1, differenceCostValue: blind ? 0 : line.differenceCostValue }, movements: [], items: [line] })
  const lot = { id: 'lot-101', storeProductId: 'sp-1', productId: 'p-1', sku: 'SKU-1', productName: 'Sản phẩm kiểm thử',
    lotNumber: 'LO-101', baseUnit: 'KG', expiryDate: '2026-11-30', status: 'EXPIRED', isExpired: true,
    quantityOnHand: 3, quantityReserved: 0, quantityAvailable: 3, averageUnitCost: 10000, totalCostValue: 30000 }
  const stock = { storeProductId: lot.storeProductId, sku: lot.sku, productName: lot.productName, baseUnit: 'BOTTLE',
    onHandBaseQuantity: 3, reservedBaseQuantity: 0, sellableAvailableBaseQuantity: 0, stockValue: 30000, lotCount: 101 }
  await context.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    requests.push(path)
    const json = data => route.fulfill({ json: data }).catch(() => {})
    if (path === '/api/realtime/negotiate') return route.abort()
    if (path === '/api/auth/me') return json({ id: 'test-user', fullName: 'Người kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, storeId: 'test-store', permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/catalog/categories') return json([{ id: 'cat-1', name: 'Phân bón', children: [] }])
    if (path === '/api/stocktakes' && request.method() === 'POST') {
      blind = request.postDataJSON().blindCounting
      line = { ...line, countedQuantity: null, differenceQuantity: null, unitCostSnapshot: null, differenceCostValue: null, reasonCode: null }
      return json(sheet())
    }
    if (path === '/api/stocktakes/test-sheet') return json(sheet())
    if (path === '/api/stocktakes/test-sheet/counts') {
      const [count] = request.postDataJSON().counts
      blind = false
      line = { ...line, countedQuantity: count.countedQuantity, note: count.note, unitCostSnapshot: count.unitCost, differenceCostValue: count.unitCost * count.countedQuantity }
      return json(sheet())
    }
    if (path === '/api/inventory/lots/lot-101') return json(lot)
    if (path === '/api/inventory/lots') return json({ ...emptyPage, pageSize: 100, totalCount: 101, totalPages: 2,
      items: Array.from({ length: 100 }, (_, index) => ({ ...lot, id: `earlier-${index}` })) })
    if (path === '/api/inventory/alerts') return json({ ...emptyPage, totalCount: 1, totalPages: 1, items: [{
      type: 'EXPIRED', baseUnit: 'KG', inventoryLotId: lot.id, lotNumber: lot.lotNumber, storeProductId: lot.storeProductId, sku: lot.sku,
      productName: lot.productName, expiryDate: lot.expiryDate, daysToExpiry: -2, lotStatus: lot.status,
      onHandBaseQuantity: 3, reservedBaseQuantity: 0, minStockLevelBase: null,
    }] })
    if (path === '/api/inventory/stock-summary') return json({ ...emptyPage, totalCount: 1, totalPages: 1, items: [stock] })
    return json(emptyPage)
  })
  return { context, page: await context.newPage(), requests }
}

try {
  const { context, page, requests } = await fixture('ADMIN', [
    'INVENTORY.READ', 'STOCK_ADJUSTMENTS.CREATE', 'STOCK_DISPOSALS.CREATE', 'STOCKTAKES.READ', 'STOCKTAKES.UPDATE', 'GOODS_RECEIPTS.READ',
  ])
  await page.goto(`${base}/agent/inventory/stocktake/test-sheet`)
  await page.getByRole('spinbutton', { name: 'Giá vốn cho số lượng tăng thêm' }).waitFor()
  assert.equal(await page.getByRole('spinbutton', { name: 'Giá vốn cho số lượng tăng thêm' }).inputValue(), '10000')
  await page.getByRole('textbox', { name: 'Ghi chú', exact: true }).fill('Đã đối chiếu số đếm')
  const save = page.waitForRequest(r => r.method() === 'PUT' && new URL(r.url()).pathname === '/api/stocktakes/test-sheet/counts')
  await page.getByRole('button', { name: /Lưu số đếm/ }).click()
  assert.equal((await save).postDataJSON().counts[0].unitCost, 10000)
  console.log('PASS Admin can open stocktake detail and editing the note preserves the saved cost')

  await page.goto(`${base}/agent/inventory?section=alerts`)
  const lotLookup = page.waitForResponse(r => new URL(r.url()).pathname === '/api/inventory/lots/lot-101')
  await page.getByRole('button', { name: 'Thao tác lô LO-101' }).click()
  await page.getByText('Lập phiếu xuất hủy', { exact: true }).click()
  await lotLookup
  await page.getByRole('dialog').getByText('LO-101', { exact: false }).first().waitFor()
  assert(!requests.includes('/api/inventory/lots'))
  console.log('PASS Write-off opens the selected lot directly, even beyond the first page')

  await page.goto(`${base}/agent/purchases/receipts`)
  await page.getByText('Chưa có phiếu nhập nào.').waitFor()
  assert(requests.includes('/api/goods-receipts'))
  await page.locator('aside a[href="/agent/inventory/stocktake"]').waitFor()

  const setup = await fixture('STORE_OWNER', ['INVENTORY.READ', 'STOCKTAKES.READ', 'STOCKTAKES.CREATE', 'STOCKTAKES.UPDATE'])
  await setup.page.setViewportSize({ width: 390, height: 844 })
  await setup.page.goto(`${base}/agent/inventory/stocktake`)
  await setup.page.getByRole('button', { name: /Tạo phiếu/ }).click()
  const modal = setup.page.getByRole('dialog')
  await modal.getByRole('radio', { name: /Theo danh mục/ }).check()
  await modal.getByRole('combobox', { name: 'Danh mục kiểm kê' }).selectOption('cat-1')
  const create = setup.page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/stocktakes')
  await modal.getByRole('button', { name: 'Tạo phiếu', exact: true }).click()
  assert.deepEqual((await create).postDataJSON(), {
    categoryId: 'cat-1', assignedTo: 'test-user', reason: 'Kiểm kê định kỳ',
    blindCounting: true, includeEmptyLots: false, note: null,
  })
  await setup.page.getByRole('progressbar', { name: 'Tiến độ kiểm kê' }).waitFor()
  assert.equal(await setup.page.getByRole('columnheader', { name: 'Sổ sách' }).count(), 0)
  const saveZero = setup.page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/counts'))
  await setup.page.getByRole('spinbutton', { name: /Số đếm lô/ }).fill('0')
  await setup.page.getByRole('button', { name: /Lưu số đếm/ }).click()
  assert.equal((await saveZero).postDataJSON().counts[0].countedQuantity, 0)
  await setup.page.getByRole('columnheader', { name: 'Sổ sách' }).waitFor()
  await setup.context.close()
  console.log('PASS Mobile setup submits category and blind settings, and saves zero before revealing book quantities')
  await page.locator('aside a[href="/agent/purchases/receipts"]').waitFor()
  await context.close()

  const limited = await fixture('ADMIN', ['INVENTORY.READ'])
  for (const path of ['/agent/inventory/stocktake', '/agent/purchases/receipts']) {
    await limited.page.goto(base + path)
    await limited.page.getByRole('alert').filter({ hasText: 'Không có quyền truy cập chức năng này' }).waitFor()
  }
  assert(!limited.requests.includes('/api/stocktakes') && !limited.requests.includes('/api/goods-receipts'))
  await limited.context.close()
  console.log('PASS Admin can open receipts and both pages still require their READ permission')
} finally {
  await browser.close()
}
