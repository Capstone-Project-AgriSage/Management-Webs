import assert from 'node:assert/strict'
import { chromium } from './built-browser.mjs'

const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const blocked = 'Đơn thay thế từ đổi hàng không được trả hoặc đổi tiếp.'
const now = '2026-12-10T03:00:00Z'
const order = id => ({ id, orderNumber: id === 'replacement' ? 'OD-REPLACEMENT' : 'OD-NORMAL', customerName: 'Khách test', status: 'COMPLETED', source: 'COUNTER', settlementType: 'FULL_PAYMENT', fulfillmentType: 'PICKUP', totalAmount: 100, createdAt: now, items: [{ id: 'line', storeProductId: 'product', productPackagingId: 'pack', productName: 'Sản phẩm', packagingName: 'Chai', conversionToBase: 1, quantity: 1, unitPrice: 100, lineTotalAmount: 100, fulfilledBaseQuantity: 1, remainingBaseQuantity: 0 }] })
try {
 for (const role of ['STORE_OWNER', 'SALES_STAFF']) {
  const context = await browser.newContext()
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'replacement.test'))
  const requests = [], writes = [], errors = []
  await context.route('**/api/**', async route => {
   const req = route.request(), url = new URL(req.url()), path = url.pathname
   requests.push(url)
   if (!['GET', 'HEAD'].includes(req.method()) && /^\/api\/(returns|exchanges)(\/|$)/.test(path)) writes.push(path)
   const json = body => route.fulfill({ json: body })
   const page = items => ({ items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 100 })
   if (path === '/api/auth/me') return json({ id: 'actor', fullName: 'Người kiểm thử', role, status: 'ACTIVE' })
   if (path === '/api/me/permissions') return json({ role, permissions: ['ORDERS.READ', 'EXCHANGES.READ', 'EXCHANGES.CREATE', 'RETURNS.READ', 'RETURNS.CREATE'] })
   if (path === '/api/orders') return json(page(url.searchParams.get('excludeExchangeReplacements') === 'true' ? [order('normal')] : [order('replacement'), order('normal')]))
   if (path.endsWith('/returnable') || path.endsWith('/exchangeable')) {
    const isReplacement = path.includes('/replacement/')
    return json({ orderId: isReplacement ? 'replacement' : 'normal', orderNumber: isReplacement ? 'OD-REPLACEMENT' : 'OD-NORMAL', returnBlockedReason: isReplacement ? blocked : null, exchangeBlockedReason: isReplacement ? blocked : null,
     // Positive quantities deliberately ensure the explicit block reason controls the form.
     items: [{ orderItemId: 'line', productName: 'Sản phẩm', storeProductId: 'product', fulfilledBaseQuantity: 1, returnableBaseQuantity: 1, alreadyReturnedBaseQuantity: 0, conversionToBase: 1, unitPrice: 100,
      sources: [{ inventoryLotId: 'lot', lotNumber: 'LOT', originalStockMovementItemId: 'movement', returnableBaseQuantity: 1, conversionToBase: 1, unitPrice: 100 }] }] })
   }
   if (path === '/api/orders/replacement' || path === '/api/orders/normal') return json(order(path.split('/').at(-1)))
   if (path.endsWith('/payments')) return json({ orderTotal: 100, paidAmount: 100, remainingToPay: 0, payments: [], refunds: [] })
   return json(page([]))
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  const base = role === 'STORE_OWNER' ? '/agent' : '/sales'
  await page.goto('https://agrisage.test' + base + '/exchanges/new')
  await page.getByRole('combobox', { name: 'Đơn hàng gốc' }).locator('option[value="normal"]').waitFor({ state: 'attached' })
  assert.equal(await page.getByRole('combobox', { name: 'Đơn hàng gốc' }).locator('option[value="replacement"]').count(), 0)
  assert(requests.some(url => url.pathname === '/api/orders' && url.searchParams.get('excludeExchangeReplacements') === 'true'))
  await page.getByRole('combobox', { name: 'Đơn hàng gốc' }).selectOption('normal')
  await page.getByRole('textbox', { name: 'Lý do đổi hàng' }).waitFor()
  await page.goto('https://agrisage.test' + base + '/returns/new')
  await page.getByText('OD-NORMAL', { exact: true }).waitFor()
  assert.equal(await page.getByText('OD-REPLACEMENT', { exact: true }).count(), 0)
  await page.goto('https://agrisage.test' + base + '/returns/new?orderId=replacement')
  await page.getByTestId('return-blocked').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Gửi yêu cầu trả hàng' }).isDisabled(), true)
  assert.equal(await page.getByRole('spinbutton').count(), 0)
  await page.goto('https://agrisage.test' + base + '/exchanges/new?orderId=replacement')
  await page.getByRole('status').filter({ hasText: blocked }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Gửi yêu cầu đổi hàng' }).isDisabled(), true)
  assert.equal(await page.getByRole('textbox', { name: 'Lý do đổi hàng' }).count(), 0)
  await page.goto('https://agrisage.test' + base + '/orders?open=replacement')
  const detail = page.getByRole('dialog')
  await detail.getByRole('status').filter({ hasText: blocked }).waitFor()
  assert.equal(await detail.getByRole('button', { name: 'Đổi hàng', exact: true }).count(), 0)
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
  await context.close()
  console.log(`PASS ${role}: replacements excluded from both pickers; direct return/exchange links cannot submit`)
 }
} finally { await browser.close() }
