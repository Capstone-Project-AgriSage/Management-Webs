import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const { INVENTORY_E2E_URL, FARMER_E2E_URL, INVENTORY_E2E_EMAIL, INVENTORY_E2E_PASSWORD, INVENTORY_E2E_FIXTURE } = process.env
for (const value of [INVENTORY_E2E_URL, FARMER_E2E_URL, INVENTORY_E2E_EMAIL, INVENTORY_E2E_PASSWORD, INVENTORY_E2E_FIXTURE]) assert.ok(value)
for (const url of [INVENTORY_E2E_URL, FARMER_E2E_URL]) assert.equal(new URL(url).hostname, '127.0.0.1')
const fixture = JSON.parse(await readFile(INVENTORY_E2E_FIXTURE, 'utf8'))
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
try {
  const context = await browser.newContext({ baseURL: INVENTORY_E2E_URL, viewport: { width: 1440, height: 1000 } })
  let token
  async function api(path, method = 'GET', data) {
    const response = await context.request.fetch(path, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${await response.text()}`)
    return response.status() === 204 ? null : response.json()
  }
  token = (await api('/api/auth/login', 'POST', { identifier: INVENTORY_E2E_EMAIL, password: INVENTORY_E2E_PASSWORD })).accessToken
  await context.addInitScript(value => localStorage.setItem('agrisage_token', value), token)
  let list = (await api('/api/price-lists?isWalkInDefault=true')).items.find(item => item.status === 'ACTIVE')
  if (!list) {
    list = await api('/api/price-lists', 'POST', { code: 'E2E-' + fixture.sku, name: 'Giá E2E',
      effectiveFrom: new Date(Date.now() - 3600000).toISOString(), isWalkInDefault: true })
    await api(`/api/price-lists/${list.id}/activate`, 'POST')
  }
  await api(`/api/price-lists/${list.id}/items`, 'PUT', { items: [{ storeProductId: fixture.productId,
    productPackagingId: fixture.packagingId, sellingPrice: 2000 }] })
  const farmer = await context.newPage()
  await farmer.goto(`${FARMER_E2E_URL}/products/${fixture.productId}`)
  await farmer.getByText(fixture.productName, { exact: true }).first().waitFor()
  assert.equal((await api(`/api/catalog/products/${fixture.productId}`)).id, fixture.productId)
  console.log('PASS Farmer Web hiển thị sản phẩm từ lần nhập kho qua API thật')

  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  await page.goto('/agent/counter-sales')
  await page.getByPlaceholder('Tìm theo tên hoặc mã sản phẩm...').fill(fixture.sku)
  await page.locator('.agrisage-counter-product').filter({ hasText: fixture.productName }).click()
  await page.getByLabel(`Số lượng ${fixture.productName}`, { exact: true }).fill('1')
  await page.getByRole('button', { name: 'Thanh toán & bán hàng', exact: true }).click()
  await page.getByRole('heading', { name: 'Thanh toán đơn hàng', exact: true }).waitFor()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Thu tiền & hoàn tất bán hàng', exact: true }).click()
  await page.getByRole('heading', { name: 'Đã hoàn tất bán hàng', exact: true }).waitFor()
  const overview = (await api(`/api/inventory/stock-summary?storeProductId=${fixture.productId}`)).items
    .find(item => item.storeProductId === fixture.productId)
  assert.equal(overview.onHandBaseQuantity, 2)
  assert.equal(overview.reservedBaseQuantity, 0)
  const suggestion = (await api(`/api/inventory/replenishment/suggestions?storeProductId=${fixture.productId}`)).items[0]
  assert.equal(suggestion.pendingBaseQuantity, 9)
  await farmer.reload()
  await farmer.getByText(fixture.productName, { exact: true }).first().waitFor()
  console.log('PASS POS bán một đơn vị; tồn 2, giữ chỗ 0, chờ nhập 9; Farmer Web vẫn đọc cùng sản phẩm')
  await writeFile(INVENTORY_E2E_FIXTURE, JSON.stringify({ ...fixture, expectedOnHand: 2, expectedPending: 9 }))
} finally {
  await browser.close()
}
