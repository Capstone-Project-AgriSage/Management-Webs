import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
// The store's return policy on the staff return form (FLOW_4 §6, 2026-12-03): whole selling units per product over
// its lots, the deadline per lot, the store's reason when the 30 days are over. Mocked API.
const { chromium } = await import(process.env.RETURNS_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.RETURNS_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.RETURNS_BROWSER_CHANNEL || 'msedge' })
const base = process.env.RETURNS_TEST_URL || 'http://127.0.0.1:5177'
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const orderId = id(1), itemId = id(2), productId = id(3)
const closedReason = 'Đã quá 30 ngày kể từ ngày nhận hàng nên đơn này không còn đổi hoặc trả được (chính sách đổi trả của cửa hàng).'
const source = (n, qty, extra = {}) => ({ deliveryItemId: null, deliveryItemLotAllocationId: null, originalStockMovementItemId: id(40 + n), inventoryLotId: id(20 + n), lotNumber: `LOT-${n}`, expiryDate: null,
  fulfilledBaseQuantity: qty, alreadyReturnedBaseQuantity: 0, returnableBaseQuantity: qty, unitPrice: 250000, conversionToBase: 25, originalCogsUnitCost: 9000, returnDeadline: '2026-12-31', ...extra })
const returnable = { orderId, orderNumber: 'DH-01', fulfillmentType: 'PICKUP', items: [{ orderItemId: itemId, sku: 'NPK', productName: 'Phân NPK', fulfilledBaseQuantity: 50, alreadyReturnedBaseQuantity: 0, returnableBaseQuantity: 50, unitPrice: 250000, conversionToBase: 25, returnDeadline: '2026-12-31', sources: [source(1, 30), source(2, 20)] }] }
const order = { id: orderId, orderNumber: 'DH-01', customerName: 'Nông dân', status: 'COMPLETED', createdAt: '2026-12-01T03:00:00Z', totalAmount: 500000, items: [{ id: itemId, storeProductId: productId, productName: 'Phân NPK', sku: 'NPK', packagingName: 'Bao 25 kg', conversionToBase: 25, quantity: 2 }] }
let checks = 0
const pass = name => { checks++; console.log('PASS ' + name) }

async function fixture(answer = returnable) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'return.policy.test.token'))
  const state = { posts: [], errors: [] }
  await context.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = (body, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === '/api/auth/me') return json({ id: id(9), fullName: 'Kiểm thử', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: ['RETURNS.READ', 'RETURNS.CREATE', 'ORDERS.READ'] })
    if (path === `/api/orders/${orderId}/returnable`) return json(answer)
    if (path === `/api/orders/${orderId}`) return json(order)
    if (path === '/api/returns' && req.method() === 'POST') {
      const body = req.postDataJSON(); state.posts.push(body)
      return json({ id: id(70), returnNumber: 'RT-POLICY-1', status: 'REQUESTED' }, 201)
    }
    return json({ items: [], totalCount: 0, totalPages: 0, page: 1, pageSize: 20 })
  })
  const page = await context.newPage(); page.on('pageerror', e => state.errors.push(e.message))
  await page.goto(`${base}/agent/returns/new?orderId=${orderId}`)
  await page.getByText('Chính sách cửa hàng: trả trong 30 ngày', { exact: false }).waitFor({ timeout: 15000 })
  return { context, page, state }
}
const qty = (page, n) => page.getByRole('row').filter({ hasText: `LOT-${n}` }).getByRole('spinbutton')
const reason = (page, n) => page.getByRole('row').filter({ hasText: `LOT-${n}` }).locator('select')
const submit = page => page.getByRole('button', { name: 'Gửi yêu cầu trả hàng', exact: true })

try {
  {
    const f = await fixture(), { page, state } = f
    await page.getByText('Trả đến hết 31/12/2026').first().waitFor()
    await qty(page, 1).fill('10'); await reason(page, 1).selectOption('DAMAGED_PRODUCT')
    await page.getByTestId('return-unit-problem').filter({ hasText: 'Phân NPK: tổng phải là bội của 25 (nguyên Bao 25 kg); đang nhập 10.' }).waitFor()
    assert.equal(await submit(page).isDisabled(), true)
    pass('part of a bag is flagged and cannot be sent')

    // A bag split over two lots is whole: 10 + 15 = 25.
    await qty(page, 2).fill('15'); await reason(page, 2).selectOption('DAMAGED_PRODUCT')
    assert.equal(await page.getByTestId('return-unit-problem').count(), 0)
    await submit(page).click()
    await page.waitForURL(/\/agent\/returns\/00000000-0000-4000-8000-000000000070/)
    assert.deepEqual(state.posts[0].items.map(i => i.returnedBaseQuantity), [10, 15])
    pass('a bag split over two lots is accepted and sent')
    assert.deepEqual(state.errors, []); await f.context.close()
  }
  {
    const closed = { ...returnable, returnBlockedReason: closedReason, items: returnable.items.map(i => ({ ...i, returnableBaseQuantity: 0, returnDeadline: '2026-11-01', sources: i.sources.map(s => ({ ...s, returnableBaseQuantity: 0, returnDeadline: '2026-11-01' })) })) }
    const f = await fixture(closed)
    await f.page.getByTestId('return-blocked').filter({ hasText: closedReason }).waitFor()
    await f.page.getByText('Hết hạn trả 01/11/2026').first().waitFor()
    pass('past 30 days: the store reason and the passed deadline are shown')
    await f.context.close()
  }
  console.log(`Passed ${checks} return policy checks.`)
} finally { await browser.close() }
