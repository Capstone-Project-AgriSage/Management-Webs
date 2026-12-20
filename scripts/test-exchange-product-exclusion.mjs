import assert from 'node:assert/strict'
import { chromium } from './built-browser.mjs'
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
  const context = await browser.newContext()
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'exchange.test.token'))
  const products = ['A', 'B', 'C'].map(id => ({ id, name: `Sản phẩm ${id}` }))
  const posts = [], errors = []
  let holdB = false, releaseB, requestedB
  const detailRequested = new Promise(resolve => { requestedB = resolve })
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const json = body => route.fulfill({ json: body })
    if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Owner', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: ['EXCHANGES.CREATE', 'EXCHANGES.READ', 'ORDERS.READ'] })
    if (path.endsWith('/exchangeable')) return json({ orderNumber: 'OD-TEST', items: products.map(p => ({ orderItemId: `item-${p.id}`, storeProductId: p.id, productName: p.name, returnableBaseQuantity: 3, conversionToBase: 1, unitPrice: 100, sources: [{ lotNumber: p.id, returnableBaseQuantity: 3, originalStockMovementItemId: `sale-${p.id}` }] })) })
    if (path === '/api/exchanges/check-replacements') {
      const body = route.request().postDataJSON()
      return body.replacements.some(p => p.quantity > 5) ? route.fulfill({ status: 422, json: { detail: 'Not enough sellable replacement stock.' } }) : route.fulfill({ status: 204 })
    }
    if (path === '/api/catalog/products') return json({ items: products })
    if (path.startsWith('/api/catalog/products/')) { const p = products.find(p => path.endsWith(`/${p.id}`)); if (p.id === 'B' && holdB) { requestedB(); await new Promise(resolve => { releaseB = resolve }) }; return json({ ...p, packagings: [{ id: `pack-${p.id}`, packagingName: 'Chai', price: 100 }] }) }
    if (path === '/api/exchanges' && route.request().method() === 'POST') { posts.push(route.request().postDataJSON()); return json({ id: 'created' }) }
    if (path === '/api/exchanges/created') return json({ id: 'created', orderId: 'order', orderNumber: 'OD-TEST', status: 'REQUESTED', reason: 'Chỉ đổi A', createdAt: '2026-12-08T00:00:00Z', replacementAmount: 100, originalItems: [], replacements: [], history: [], return: { id: 'return', returnNumber: 'RT-TEST', customerName: 'Test', status: 'REQUESTED', totalReturnAmount: 100, totalDebtAdjustment: 0, totalRefundAmount: 0, items: [], refunds: [] } })
    return json({ items: [], totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('https://agrisage.test/agent/exchanges/new?orderId=order')
  const qty = id => page.getByRole('spinbutton', { name: `Số lượng đổi Sản phẩm ${id}, lô ${id}`, exact: true })
  const picker = page.getByRole('combobox', { name: 'Sản phẩm thay thế', exact: true })
  await qty('A').fill('1')
  // Replacement selection happens before collection for an at-home exchange.
  // Counter exchanges select replacements only after inspecting the returned goods.
  await page.getByRole('radio', { name: 'Đổi tại nhà', exact: true }).check()
  for (const [label, value] of [['Người giao hàng đổi', 'Khách kiểm thử'], ['Số điện thoại', '0900000001'], ['Số nhà, đường, ấp', 'Ấp Local'], ['Tỉnh/thành phố', 'Cần Thơ']]) {
    await page.getByRole('textbox', { name: label, exact: true }).fill(value)
  }
  await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click()
  await picker.locator('option[value="B"]').waitFor({ state: 'attached' })
  assert.equal(await picker.locator('option[value="A"]').count(), 0)
  assert.equal(await picker.locator('option[value="C"]').count(), 1)
  holdB = true
  await picker.selectOption('B')
  await detailRequested
  await qty('B').fill('1')
  holdB = false; releaseB()
  await page.waitForFunction(() => !document.querySelector('select[aria-label="Sản phẩm thay thế"]').disabled)
  assert.equal(await page.getByRole('combobox', { name: 'Quy cách thay thế', exact: true }).count(), 0)
  await qty('B').fill('0')
  await picker.selectOption('B')
  await page.getByRole('button', { name: 'Thêm', exact: true }).click()
  await qty('B').fill('1')
  assert.equal(await picker.locator('option[value="B"]').count(), 0)
  assert.equal(await page.getByRole('button', { name: /Bỏ Sản phẩm B/ }).count(), 0)
  await qty('B').fill('0')
  await picker.selectOption('C')
  await page.getByRole('button', { name: 'Thêm', exact: true }).click()
  await page.getByRole('button', { name: /Bỏ Sản phẩm C/ }).waitFor()
  const replacementQty = page.getByRole('spinbutton', { name: 'Số lượng', exact: true })
  await replacementQty.fill('1111111111')
  await page.getByRole('button', { name: 'Thêm', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Số lượng phải' }).waitFor()
  assert.equal(await page.getByRole('button', { name: /Bỏ Sản phẩm C/ }).count(), 1)
  await replacementQty.fill('5')
  await page.getByRole('button', { name: 'Thêm', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'kho không đủ' }).waitFor()
  await replacementQty.fill('2')
  await page.getByRole('button', { name: 'Thêm', exact: true }).click()
  await page.getByRole('cell', { name: '3', exact: true }).waitFor()
  await page.getByLabel('Lý do đổi hàng', { exact: true }).fill('Chỉ đổi A, giữ B và C')
  await page.getByRole('button', { name: 'Gửi yêu cầu đổi hàng', exact: true }).click()
  await page.waitForURL('**/agent/exchanges/created', { waitUntil: 'commit' })
  assert.equal(posts.length, 1)
  assert.deepEqual(posts[0].items.map(i => i.orderItemId), ['item-A'])
  assert.deepEqual(posts[0].replacements.map(i => i.storeProductId), ['C'])
  assert.equal(posts[0].replacements[0].quantity, 3)
  assert.deepEqual(errors, [])
  console.log('PASS partial exchange excludes only selected original products and removes replacements invalidated by selection changes')
  await context.close()
} finally { await browser.close() }
