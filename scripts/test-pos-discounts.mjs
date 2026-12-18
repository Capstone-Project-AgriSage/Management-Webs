import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL, fileURLToPath } from 'node:url'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5189'
const output = new URL('../../output/pos-discounts/', import.meta.url)
await mkdir(output, { recursive: true })
let limit = 5
let saves = 0
const product = { id: 'sp-1', sku: 'ACTARA', name: 'Actara 25WG – thuốc trừ rầy nâu', imageUrl: null, fromPrice: 5500 }
async function fixture(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'discount-test'))
  const sent = []
  let details = 0
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = data => route.fulfill({ json: data }).catch(() => {})
    if (path.includes('realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: role, role, fullName: 'POS Test', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, permissions: ['COUNTER_SALES.SELL', 'COUNTER_SALES.PREVIEW', 'INVENTORY.READ', 'STORE.UPDATE'] })
    if (path.endsWith('unread-count')) return json({ count: 0 })
    if (path.includes('counter-sales-today')) return json({ date: '2026-12-10', paidSalesRevenue: 0, completedOrderCount: 0, receivedAmount: 0, creditSalesAmount: 0 })
    if (path === '/api/catalog/categories') return json([])
    if (path === '/api/catalog/products') return json({ items: [product], totalCount: 1, totalPages: 1, page: 1, pageSize: 12 })
    if (path === '/api/counter-sales/products/sp-1') {
      details++
      await new Promise(resolve => setTimeout(resolve, 150))
      return json({ product: { ...product, packagings: [{ id: 'pack', unitName: 'Gói', packagingName: 'Gói 1 g', isBaseUnit: true, conversionToBase: 1, price: 5500 }], ingredients: [] }, stock: [{ productPackagingId: 'pack', availableQuantity: 100, hasUnconfirmedLots: false }] })
    }
    if (path === '/api/counter-sales/discount-policy') {
      if (request.method() === 'PUT') { assert.equal(role, 'STORE_OWNER'); limit = request.postDataJSON().staffMaxDiscountPercent; saves++ }
      return json({ staffMaxDiscountPercent: limit, updatedAt: `2026-12-10T12:00:0${saves}Z` })
    }
    if (path === '/api/counter-sales/preview') {
      const data = request.postDataJSON(); sent.push(data)
      const items = data.items.map(i => {
        assert.equal(i.unitPrice, undefined); assert.equal(i.overrideReason, undefined)
        const amount = i.discount ? i.discount.type === 'PERCENT' ? Math.floor(5500 * i.discount.value) / 100 : i.discount.value : 0
        const unitPrice = 5500 - amount
        return { ...i, productName: product.name, suggestedUnitPrice: 5500, unitPrice, lineTotalAmount: unitPrice * i.quantity, shortageBaseQuantity: 0, lots: [] }
      })
      return json({ items, totalAmount: items.reduce((s, i) => s + i.lineTotalAmount, 0) })
    }
    return json({ items: [], totalCount: 0, totalPages: 0, page: 1, pageSize: 10 })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`${base}/${role === 'STORE_OWNER' ? 'agent' : 'sales'}/counter-sales`)
  await page.getByTitle(product.name, { exact: true }).dblclick()
  await page.getByText('Thành tiền', { exact: false }).waitFor()
  assert.equal(details, 1, 'repeated clicks while loading must resolve the product once')
  await page.getByRole('button', { name: 'Giảm giá', exact: true }).click()
  await page.getByRole('region', { name: 'Giảm giá sản phẩm', exact: true }).waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.getByText('Giới hạn giảm giá của nhân viên:', { exact: false }).waitFor()
  return { context, page, sent, errors }
}
try {
  const staff = await fixture('SALES_STAFF')
  assert.equal(await staff.page.getByRole('region', { name: 'Cấu hình giới hạn giảm giá nhân viên' }).count(), 0)
  assert.equal(await staff.page.getByLabel('Giá mới', { exact: true }).count(), 0)
  await staff.page.getByRole('spinbutton', { name: 'Mức giảm giá' }).fill('5')
  assert.equal(await staff.page.getByRole('button', { name: 'Áp dụng giảm giá', exact: true }).isDisabled(), true)
  await staff.page.getByRole('radio', { name: 'Giữ chân khách hàng', exact: true }).check()
  await staff.page.screenshot({ path: fileURLToPath(new URL('staff-panel.png', output)), fullPage: true })
  await staff.page.getByRole('button', { name: 'Áp dụng giảm giá', exact: true }).click()
  await staff.page.getByRole('button', { name: 'Chỉnh sửa giảm giá', exact: true }).waitFor()
  await staff.page.getByRole('button', { name: 'Chỉnh sửa giảm giá', exact: true }).click()
  await staff.page.getByRole('button', { name: 'Số tiền (đ)', exact: true }).click()
  await staff.page.getByRole('spinbutton', { name: 'Mức giảm giá' }).fill('276')
  await staff.page.getByRole('alert').filter({ hasText: 'vượt giới hạn 5%' }).waitFor()
  assert.equal(await staff.page.getByRole('button', { name: 'Áp dụng giảm giá', exact: true }).isDisabled(), true)
  await staff.page.getByRole('spinbutton', { name: 'Mức giảm giá' }).fill('275')
  const applied = staff.page.waitForResponse(r => new URL(r.url()).pathname === '/api/counter-sales/preview')
  await staff.page.getByRole('button', { name: 'Áp dụng giảm giá', exact: true }).click()
  await applied
  assert.deepEqual(staff.sent.at(-1).items[0].discount, { type: 'AMOUNT', value: 275, reason: 'Giữ chân khách hàng' })
  await staff.page.screenshot({ path: fileURLToPath(new URL('discounted-cart.png', output)), fullPage: true })
  await staff.page.getByRole('button', { name: 'Xóa giảm giá', exact: true }).click()
  await staff.page.getByRole('button', { name: 'Giảm giá', exact: true }).waitFor()
  assert.deepEqual(staff.errors, [])
  await staff.context.close()
  console.log('PASS Staff cannot edit listed price or policy, reason is required, percent/amount limits apply, and discounts can be edited/removed')
  const owner = await fixture('STORE_OWNER')
  await owner.page.getByRole('spinbutton', { name: 'Giới hạn giảm giá tối đa của nhân viên' }).fill('10')
  const saved = owner.page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/counter-sales/discount-policy')
  await owner.page.getByRole('button', { name: 'Lưu giới hạn', exact: true }).click()
  await saved
  await owner.page.getByText('Đã lưu giới hạn giảm giá của nhân viên.', { exact: true }).waitFor()
  assert.equal(await owner.page.getByRole('dialog').count(), 0)
  assert.equal(limit, 10)
  assert.equal(saves, 1)
  await owner.page.getByRole('spinbutton', { name: 'Mức giảm giá' }).fill('20')
  await owner.page.getByRole('radio', { name: 'Lý do khác', exact: true }).check()
  await owner.page.getByRole('textbox', { name: 'Lý do giảm giá khác' }).fill('Chủ cửa hàng duyệt ưu đãi')
  await owner.page.screenshot({ path: fileURLToPath(new URL('owner-inline-policy.png', output)), fullPage: true })
  await owner.page.getByRole('button', { name: 'Áp dụng giảm giá', exact: true }).click()
  assert.deepEqual(owner.errors, [])
  await owner.context.close()
  console.log('PASS Owner configures staff ceiling inside the same panel without a second popup and may apply a larger discount')
} finally { await browser.close() }
