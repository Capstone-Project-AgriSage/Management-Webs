import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
// Lot trace (FLOW_4 section 3.1), API faked: stock detail -> lot menu -> where the lot came from and who still has it.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const shots = process.env.UI_SCREENSHOT_DIR
if (shots) await mkdir(shots, { recursive: true })
const paged = (items, page = 1, totalCount = items.length) => ({ items, page, pageSize: 10, totalCount, totalPages: Math.max(1, Math.ceil(totalCount / 10)) })
const lot = { id: 'lot', storeProductId: 'sp', productId: 'p', sku: 'ANV', productName: 'Anvil 5SC', lotNumber: 'TR-01', status: 'ACTIVE', expiryDate: '2028-06-30', isExpired: false, quantityOnHand: 186, quantityReserved: 0, quantityAvailable: 186, sellableQuantity: 186, averageUnitCost: 100000, totalCostValue: 18600000 }
const stock = { storeProductId: 'sp', productName: 'Anvil 5SC', sku: 'ANV', baseUnit: 'BOTTLE', onHandBaseQuantity: 186, reservedBaseQuantity: 0, availableBaseQuantity: 186, sellableAvailableBaseQuantity: 186, minStockLevelBase: 10, isLowStock: false, stockValue: 18600000, lotCount: 1, nearestExpiryDate: '2028-06-30' }
const order = (n, extra) => ({ orderId: `o${n}`, orderNumber: `OD-${n}`, orderStatus: 'COMPLETED', customerType: 'REGISTERED', farmerProfileId: 'f', customerName: `Khách ${n}`, customerPhone: '0912 345 678', lastIssuedAt: '2026-12-20T03:00:00Z', issued: 8, returned: 3, inDelivery: 0, withCustomer: 5, ...extra })
const holding = Array.from({ length: 12 }, (_, i) => order(i + 1, i === 0 ? { customerName: 'Khách lẻ', customerPhone: null } : {}))
const onTruck = order(99, { returned: 0, issued: 4, inDelivery: 4, withCustomer: 0 })
let checks = 0
const pass = message => { checks++; console.log('PASS ' + message) }

async function open(width, permissions = ['INVENTORY.READ', 'ORDERS.READ']) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'lot-trace-test'))
  const state = { traces: [], fail: false, empty: false, errors: [] }
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = data => route.fulfill({ json: data })
    if (path.includes('/realtime/')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Owner', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/catalog/categories') return json([])
    if (path === '/api/inventory/stock-summary') return json(paged([stock]))
    if (path === '/api/inventory/lots') return json(paged([lot]))
    if (path === '/api/inventory/lots/lot/trace') {
      const query = Object.fromEntries(url.searchParams); state.traces.push(query)
      if (state.fail) return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
      const all = state.empty ? [] : query.holdingOnly === 'true' ? holding : [...holding, onTruck]
      const page = Number(query.page)
      return json({ lot, baseUnit: 'BOTTLE',
        totals: state.empty ? { received: 0, issued: 0, restocked: 0, writtenOffReturns: 0, inDelivery: 0, withCustomers: 0, adjusted: 10, unrecorded: 176, onHand: 186, orderCount: 0, holdingOrderCount: 0 }
          : { received: 250, issued: 100, restocked: 36, writtenOffReturns: 0, inDelivery: 4, withCustomers: 60, adjusted: 0, unrecorded: 0, onHand: 186, orderCount: 13, holdingOrderCount: 12 },
        receipts: state.empty ? [] : [{ receiptId: 'r1', receiptNumber: 'GR-1', status: 'CONFIRMED', receivedAt: '2026-12-01T03:00:00Z', supplierInvoiceNumber: 'HD-778', supplierId: 's', supplierName: 'Công ty Vật tư Miền Tây', supplierPhone: '0292 382 000', quantity: 250 }],
        orders: paged(all.slice((page - 1) * 10, page * 10), page, all.length) })
    }
    return json(paged([]))
  })
  const page = await context.newPage()
  page.on('pageerror', e => state.errors.push(e.message))
  await page.goto(`${base}/agent/inventory`)
  await page.getByRole('button', { name: 'Thao tác tồn kho Anvil 5SC' }).click()
  await page.getByText('Xem chi tiết', { exact: true }).click()
  await page.getByRole('button', { name: 'Thao tác lô TR-01' }).click()
  await page.getByRole('menuitem', { name: 'Xem lịch sử lô' }).waitFor()
  return { context, page, state }
}
const start = async page => { await page.getByRole('menuitem', { name: 'Truy xuất lô' }).click(); return page.getByRole('dialog').last() }

try {
  for (const width of [1440, 390]) {
    const { context, page, state } = await open(width)
    const dialog = await start(page)
    const customers = dialog.getByRole('table', { name: 'Khách đã nhận hàng của lô' })
    await customers.waitFor()
    assert.deepEqual(state.traces[0], { holdingOnly: 'true', page: '1', pageSize: '10' })
    const text = await dialog.innerText()
    for (const part of ['Công ty Vật tư Miền Tây', 'HD-778', '250 chai', '186 chai', '60 chai', '12 trên 13 đơn', 'Đã xuất theo đơn: 100 chai', 'Khách trả, nhập lại kho: 36 chai', 'Chưa có số điện thoại']) assert.ok(text.includes(part), part)
    assert.ok(!text.includes('Tồn không có phiếu nhập'))
    assert.equal(await dialog.getByRole('link', { name: '0292 382 000' }).getAttribute('href'), 'tel:0292382000')
    if (shots) await page.screenshot({ path: `${shots}/lot-trace-${width}.png` })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page does not scroll sideways')
    pass(`${width}px: supplier, totals and customers who hold the lot`)

    await dialog.getByRole('button', { name: /^(Trang )?2$/ }).first().click()
    await customers.getByText('OD-12', { exact: true }).waitFor()
    await dialog.getByLabel('Chỉ khách đang giữ hàng').uncheck()
    await customers.getByText('OD-1', { exact: true }).waitFor()
    assert.deepEqual(state.traces.at(-1), { holdingOnly: 'false', page: '1', pageSize: '10' })
    pass(`${width}px: paging; showing every order starts at page 1 again`)

    await customers.getByRole('link', { name: 'OD-2', exact: true }).click()
    await page.waitForURL('**/agent/orders?open=o2')
    assert.deepEqual(state.errors, [])
    pass(`${width}px: an order opens and the dialogs close`)
    await context.close()
  }
  {
    const { context, page, state } = await open(1440)
    state.fail = true
    const dialog = await start(page)
    await dialog.getByRole('alert').waitFor()
    state.fail = false; state.empty = true
    await dialog.getByRole('button', { name: 'Thử lại' }).click()
    await dialog.getByText('Không có khách nào đang giữ hàng của lô này.').waitFor()
    assert.ok((await dialog.innerText()).includes('Điều chỉnh, xuất hủy: +10 chai · Tồn không có phiếu nhập: 176 chai'))
    pass('a failed load can be retried; a lot without receipts or orders says so')
    await context.close()
  }
  {
    const { context, page } = await open(1440, ['INVENTORY.READ'])
    assert.equal(await page.getByRole('menuitem', { name: 'Truy xuất lô' }).count(), 0)
    pass('hidden without permission to read orders')
    await context.close()
  }
  console.log(`${checks} checks passed`)
} finally { await browser.close() }
